import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { World } from '../sim/world.ts';
import { Frame } from '../sim/route.ts';
import { clamp, makeRng, smooth } from '../sim/math.ts';
import { PADS } from '../sim/map.ts';
import { makeNoiseTexture } from './noiseTex.ts';
import { canvasTexture, release, weather } from './models/kit.ts';
import { matte, wet } from './light.ts';

const T = TSLns as any;
const SIZE = 240, CELL = 8, N = SIZE / CELL;
/** Tiles kept in memory; on a looping route the same ones come round again. */
const KEEP = 190;

/** Milliseconds a frame may spend on new country, and how near a tile may come before it is finished whatever that costs. */
const BUDGET = 1.6, URGENT = 520;

interface Tile { key: string; x: number; z: number; group: THREE.Group; own: THREE.BufferGeometry[]; used: number }

/** Everything a kind of country is drawn with. Made once and kept, so a second flight starts at once and nothing piles up in memory. */
interface Kit {
  ground: THREE.Material; water: THREE.Material; road: THREE.Material; pave: THREE.Material; apron: THREE.Material; runway: THREE.Material; taxi: THREE.Material; lawn: THREE.Material; leaf: THREE.Material; house: THREE.Material;
  plants: THREE.BufferGeometry[]; houses: THREE.BufferGeometry[]; tower: THREE.BufferGeometry; hangar: THREE.BufferGeometry;
}
/** After dark: lit windows, and the light that falls out of them. */
interface Lit { pane: THREE.Material; pool: THREE.Material; small: THREE.BufferGeometry; big: THREE.BufferGeometry; flat: THREE.BufferGeometry }
/** The two triangles of every cell; the same for all tiles. */
const GRID = (() => { const a = new Uint16Array(N * N * 6); let o = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = j * (N + 1) + i, q = p + N + 1; a.set([p, q, p + 1, p + 1, q, q + 1], o); o += 6; } return new THREE.BufferAttribute(a, 1); })();
const clock = T.uniform(0), kits = new Map<string, Kit>();
let grain: ReturnType<typeof makeNoiseTexture> | null = null, lamps: Lit | null = null, shared: Pick<Kit, 'runway' | 'pave' | 'taxi' | 'lawn' | 'tower' | 'hangar'> | null = null;

function kit(kind: 'green' | 'dry' | 'snow'): Kit {
  const have = kits.get(kind); if (have) return have;
  const { noise, waves } = (grain ??= makeNoiseTexture()), dry = kind === 'dry', snow = kind === 'snow';
  const over = (n: number) => ({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
  shared ??= {
    runway: matte({ map: runwayTexture(), ...over(4) }), pave: matte({ map: slabTexture(), ...over(3) }), taxi: matte({ map: taxiTexture(), ...over(3) }),
    lawn: matte({ map: lawnTexture(), transparent: true, depthWrite: false, ...over(2) }), tower: controlTower(), hangar: hangar(),
  };
  const k: Kit = {
    ground: dry ? desertMaterial(noise, clock) : snow ? snowMaterial(noise, clock) : groundMaterial(noise, clock), water: waterMaterial(noise, waves, clock, snow ? 0x14323c : 0x2f7f7c, snow ? 1 : 0), ...shared,
    road: roadMaterial(noise, kind),
    apron: matte({ map: apronTexture(), color: snow ? 0xaab4c4 : 0xffffff, transparent: true, depthWrite: false, ...over(2) }),
    leaf: leafMaterial(noise, kind), house: houseMaterial(noise),
    plants: dry ? [palm(), scrub()] : [broadleaf(), conifer()], houses: dry ? [mudHouse(), compound()] : [houseGeometry(), shedGeometry()],
  };
  kits.set(kind, k); return k;
}
const nightKit = (): Lit => (lamps ??= {
  pane: new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3.2, 1.9, 0.85) }), pool: new THREE.MeshBasicNodeMaterial({ map: poolTexture(), color: new THREE.Color(0.5, 0.31, 0.14), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  small: panes(10, 14, 4.6, 5), big: panes(17, 30, 6, 7), flat: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
});

/** Streams the country past the camera in square tiles that lie fixed on the map. */
export class Landscape {
  readonly group = new THREE.Group();
  readonly time = clock;
  private world: World;
  private tiles = new Map<string, Tile>();
  private kit: Kit; private lit: Lit | null;
  /** The tile being built, a slice each frame. */
  private job: { tile: Tile; steps: Generator<void, void> } | null = null;
  private roadIndex: [number, number, number, number][] = [];
  private spot = new Frame(); private stamp = 0;

  constructor(world: World, dark = 0) {
    this.world = world;
    const L = world.map.land; this.kit = kit(L.dry ? 'dry' : L.snow ? 'snow' : 'green'); this.lit = dark > 0 ? nightKit() : null;
    for (const r of world.map.roads) for (let i = 0; i < r.length - 1; i++) this.roadIndex.push([r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]]);
  }

  private roadDistance(x: number, z: number) {
    let best = 1e9;
    for (const [ax, az, bx, bz] of this.roadIndex) {
      if (Math.abs(ax - x) > 100 || Math.abs(az - z) > 100) continue;
      const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  }

  /** `all` builds everything in view at once, for the first frame. */
  update(anchor: number, time: number, all = false) {
    this.time.value = time; this.stamp++;
    const route = this.world.map.route, want: { i: number; j: number; d: number }[] = [], seen = new Set<string>();
    // What the camera sees now, and what it will see shortly: in a bend the view swings sideways.
    for (const ahead of [0, 130]) {
      const f = this.spot.set(route, anchor + ahead), reach = 1330, mx = f.x + f.q * 330, mz = f.z - f.c * 330;
      for (let i = Math.floor((mx - reach) / SIZE); i <= Math.floor((mx + reach) / SIZE); i++) for (let j = Math.floor((mz - reach) / SIZE); j <= Math.floor((mz + reach) / SIZE); j++) {
        const key = i + ',' + j; if (seen.has(key)) continue;
        const cx = (i + 0.5) * SIZE, cz = (j + 0.5) * SIZE, x = Math.abs(f.localX(cx, cz)), fwd = -f.localZ(cx, cz) - f.s;
        if (fwd < -400 || fwd > 910 || x > 620 + 0.52 * (fwd + 260)) continue;
        seen.add(key); want.push({ i, j, d: Math.hypot(x, fwd - 150) + ahead });
      }
    }
    want.sort((a, b) => a.d - b.d);
    const t0 = performance.now(), go = (whole: boolean) => { const j = this.job!; while (!j.steps.next().done) if (!whole && performance.now() - t0 > BUDGET) return false; this.job = null; return true; };
    // Carry on with the one in hand, then start on the nearest that is missing.
    let spare = !this.job || go(all);
    for (const w of want) {
      const key = w.i + ',' + w.j; let t = this.tiles.get(key);
      if (!t && (all || w.d < URGENT || (spare && performance.now() - t0 < BUDGET))) { if (this.job) go(true); t = this.start(w.i, w.j, key); spare = go(all || w.d < URGENT); }
      if (t) t.used = this.stamp;
    }
    for (const t of this.tiles.values()) t.group.visible = t.used === this.stamp;
    if (this.tiles.size > KEEP) for (const t of [...this.tiles.values()].sort((a, b) => a.used - b.used).slice(0, 4)) if (t.used !== this.stamp && t !== this.job?.tile) this.drop(t);
  }

  private drop(t: Tile) {
    release(t.group); t.own.forEach((g) => g.dispose());
    this.tiles.delete(t.key);
  }
  dispose() { this.job = null; for (const t of [...this.tiles.values()]) this.drop(t); }

  /** A scrap of every kind of ground, plant, house and road, so the graphics card can prepare for all of them before takeoff. */
  samples(): THREE.Object3D[] {
    const k = this.kit, out: THREE.Object3D[] = [], M = new THREE.Matrix4();
    const scrap = (mat: THREE.Material, uv: boolean, extra?: [string, number], cast = false) => { const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); if (!uv) g.deleteAttribute('uv'); if (extra) g.setAttribute(extra[0], new THREE.BufferAttribute(new Float32Array(4 * extra[1]).fill(extra[1] > 1 ? 0.3 : -4), extra[1])); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = cast; out.push(m); };
    const one = (g: THREE.BufferGeometry, mat: THREE.Material, solid: boolean) => { const m = new THREE.InstancedMesh(g, mat, 1); m.setMatrixAt(0, M); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.castShadow = m.receiveShadow = solid; out.push(m); };
    scrap(k.ground, false, ['bio', 3], true); scrap(k.water, false, ['depth', 1]); scrap(k.road, true); for (const m of [k.pave, k.taxi, k.lawn, k.apron, k.runway]) scrap(m, true);
    one(k.plants[0], k.leaf, true); one(k.houses[0], k.house, true); if (this.lit) { one(this.lit.small, this.lit.pane, false); one(this.lit.flat, this.lit.pool, false); }
    return out;
  }

  private start(ti: number, tj: number, key: string): Tile {
    const tile: Tile = { key, x: ti * SIZE, z: tj * SIZE, group: new THREE.Group(), own: [], used: this.stamp };
    tile.group.matrixAutoUpdate = false; this.group.add(tile.group); this.tiles.set(key, tile); this.job = { tile, steps: this.build(tile, ti, tj) }; return tile;
  }

  /** Pauses at every `yield`, so the work can be spread over several frames. */
  private *build(tile: Tile, ti: number, tj: number): Generator<void, void> {
    const t = this.world.map.land, x0 = tile.x, z0 = tile.z;
    // Heights with a one-cell border so normals match across tiles.
    const W = N + 3, H = new Float32Array(W * W);
    let sea = false, land = false, lo = 1e9, hi = -1e9;
    for (let j = 0; j < W; j++) { if (j % 6 === 5) yield; for (let i = 0; i < W; i++) {
      const h = t.height(x0 + (i - 1) * CELL, z0 + (j - 1) * CELL);
      H[j * W + i] = h; if (h < 0.4) sea = true; if (h > -8) land = true; if (h < lo) lo = h; if (h > hi) hi = h;
    } }
    yield;
    const n = (N + 1) * (N + 1), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), bio = new Float32Array(n * 3), depth = new Float32Array(n);
    const flat = new Float32Array(n * 3), up = new Float32Array(n * 3);
    let k = 0;
    for (let j = 0; j <= N; j++) { if (j % 8 === 7) yield; for (let i = 0; i <= N; i++, k++) {
      const x = x0 + i * CELL, z = z0 + j * CELL, q = (j + 1) * W + i + 1, h = H[q];
      pos.set([x, h, z], k * 3); flat.set([x, 0, z], k * 3); up.set([0, 1, 0], k * 3); depth[k] = h;
      const nx = H[q - 1] - H[q + 1], nz = H[q - W] - H[q + W], l = Math.hypot(nx, 2 * CELL, nz);
      nor.set([nx / l, (2 * CELL) / l, nz / l], k * 3);
      if (h > -1) bio.set([t.farm(x, z, h), clamp(t.wood(x, z), 0, 1), t.hill(x, z)], k * 3);
    } }
    yield;
    const plane = (p: Float32Array, nn: Float32Array, extra: Record<string, [Float32Array, number]>) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
      for (const e in extra) g.setAttribute(e, new THREE.BufferAttribute(extra[e][0], extra[e][1]));
      g.setIndex(GRID); tile.own.push(g); return g;
    };
    if (land) { const m = new THREE.Mesh(plane(pos, nor, { bio: [bio, 3] }), this.kit.ground); m.receiveShadow = true; m.castShadow = hi - Math.max(lo, 0) > 7; tile.group.add(m); }
    if (sea) { const m = new THREE.Mesh(plane(flat, up, { depth: [depth, 1] }), this.kit.water); m.receiveShadow = true; m.renderOrder = 1; tile.group.add(m); }
    if (land && hi > 1) { yield; yield* this.plant(tile, makeRng(ti * 9176 + tj * 7411 + 13)); yield; this.towns(tile); yield; this.roads(tile); this.sites(tile); }
    for (const m of tile.group.children) { m.matrixAutoUpdate = false; m.updateMatrix(); }
  }

  private instances(tile: Tile, geo: THREE.BufferGeometry, mat: THREE.Material, list: [THREE.Matrix4, THREE.Color][], shadow = true) {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([mm, c], i) => { m.setMatrixAt(i, mm); m.setColorAt(i, c); });
    m.castShadow = m.receiveShadow = shadow; if (!shadow) m.renderOrder = 2; m.computeBoundingSphere(); tile.group.add(m);
  }

  private *plant(tile: Tile, rng: () => number): Generator<void, void> {
    const t = this.world.map.land, towns = this.world.map.towns, dry = t.dry, snow = t.snow, a: [THREE.Matrix4, THREE.Color][] = [], b: [THREE.Matrix4, THREE.Color][] = [];
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const tone = (base: number) => { const c = new THREE.Color(base), f = 0.75 + rng() * 0.5; c.r *= f * (0.9 + rng() * 0.35); c.g *= f; c.b *= f * 0.95; return c; };
    const most = dry ? 190 : 270, air = this.world.map.airfield, ac = air ? Math.cos(air.h) : 0, aq = air ? Math.sin(air.h) : 0;
    // Nothing grows where the hangars and the tower stand.
    const built = (x: number, z: number) => { if (!air) return false; const dx = x - air.x, dz = z - air.z, side = dx * ac + dz * aq; return side > -108 && side < -58 && Math.abs(dx * aq - dz * ac) < air.length / 2; };
    for (let i = 0; i < 800 && a.length + b.length < most; i++) {
      if (i % 90 === 89) yield;
      const x = tile.x + rng() * SIZE, z = tile.z + rng() * SIZE, roll = rng();
      const hill = t.hill(x, z), wood = t.wood(x, z), scrubby = dry ? 0.17 * (1 - hill * 0.8) : snow ? 0.12 * smooth(0, 0.3, hill) * (1 - smooth(0.6, 1, hill)) : hill > 0.3 ? 0.05 : 0.018;
      if (roll > Math.max(scrubby, smooth(0.12, 0.5, wood))) continue;
      const h = t.height(x, z); if (h < 2.8 || h > (dry ? 70 : snow ? 74 : 104) + rng() * 20) continue;
      if (built(x, z) || this.roadDistance(x, z) < 9 || t.pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 1.15 + 5)) continue;
      if (towns.some((w) => Math.hypot(w.x - x, w.z - z) < w.r * 0.8) && rng() > (dry ? 0.35 : 0.12)) continue;
      const size = 0.75 + rng() * 0.75, second = dry ? wood < 0.16 : snow ? true : hill > 0.4 && rng() < smooth(18, 70, h);
      q.setFromAxisAngle(up, rng() * 6.28);
      const m = new THREE.Matrix4().compose(v.set(x, h - 0.4, z), q, sc.set(size, size * (0.85 + rng() * 0.4), size));
      if (second) b.push([m, tone(dry ? 0x7c7a4c : snow ? 0x34443a : 0x3b4c30)]); else a.push([m, tone(dry ? 0x5f7038 : snow ? 0x5a5548 : 0x5c6b34)]);
    }
    this.instances(tile, this.kit.plants[0], this.kit.leaf, a); this.instances(tile, this.kit.plants[1], this.kit.leaf, b);
  }

  private towns(tile: Tile) {
    const t = this.world.map.land;
    this.world.map.towns.forEach((town, ti) => {
      if (town.x + town.r * 1.5 < tile.x || town.x - town.r * 1.5 > tile.x + SIZE || town.z + town.r * 1.5 < tile.z || town.z - town.r * 1.5 > tile.z + SIZE) return;
      const windows: [THREE.Matrix4, THREE.Color][] = [], halls: [THREE.Matrix4, THREE.Color][] = [], pools: [THREE.Matrix4, THREE.Color][] = [], night = makeRng(ti * 97 + 3);
      const rng = makeRng(ti * 331 + 5), small: [THREE.Matrix4, THREE.Color][] = [], big: [THREE.Matrix4, THREE.Color][] = [], placed: [number, number][] = [];
      const grid = t.dry ? 17 : 21, ang = ti * 0.37;
      for (let i = 0; i < town.n * 6 && placed.length < town.n; i++) {
        const gx = Math.round(((rng() + rng() - 1) * town.r) / grid) * grid, gz = Math.round(((rng() + rng() - 1) * town.r) / grid) * grid;
        if (placed.some(([a, b]) => a === gx && b === gz)) continue;
        placed.push([gx, gz]);
        const x = town.x + gx * Math.cos(ang) - gz * Math.sin(ang) + (rng() - 0.5) * 4, z = town.z + gx * Math.sin(ang) + gz * Math.cos(ang) + (rng() - 0.5) * 4;
        const large = rng() < 0.14, w = 0.85 + rng() * 0.5, l = 0.85 + rng() * 0.7, hh = 0.8 + rng() * 0.6, r = -ang + (rng() < 0.5 ? 0 : Math.PI / 2), pick = rng();
        if (x < tile.x || x >= tile.x + SIZE || z < tile.z || z >= tile.z + SIZE) continue;
        const h = t.height(x, z);
        if (h < 1.6 || this.roadDistance(x, z) < 14 || t.pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 12)) continue;
        const m = new THREE.Matrix4().makeRotationY(r).scale(new THREE.Vector3(w, hh, l)); m.setPosition(x, h - 0.6, z);
        (large ? big : small).push([m, new THREE.Color().setHSL(0.07 + pick * 0.05, 0.12, 0.78 + pick * 0.2)]);
        // Two in three are still up.
        if (this.lit && night() < 0.66) {
          const warm = 0.55 + night() * 0.6, c = new THREE.Color(warm, warm * (0.85 + night() * 0.3), warm * (0.7 + night() * 0.9));
          (large ? halls : windows).push([m, c]); pools.push([new THREE.Matrix4().makeScale(13 * l, 1, 13 * l).setPosition(x + (night() - 0.5) * 8, h + 0.8, z + 6), c]);
        }
      }
      if (this.lit) { this.instances(tile, this.lit.small, this.lit.pane, windows, false); this.instances(tile, this.lit.big, this.lit.pane, halls, false); this.instances(tile, this.lit.flat, this.lit.pool, pools, false); }
      this.instances(tile, this.kit.houses[0], this.kit.house, small); this.instances(tile, this.kit.houses[1], this.kit.house, big);
    });
  }

  private roads(tile: Tile) {
    const t = this.world.map.land, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], across = [-4.4, -1.5, 1.5, 4.4];
    const near = (x: number, z: number, m: number) => x > tile.x - m && x < tile.x + SIZE + m && z > tile.z - m && z < tile.z + SIZE + m;
    for (const r of this.world.map.roads) {
      let prev = -1, run = 0;
      for (let i = 0; i < r.length - 1; i++) {
        const [ax, az] = r[i], [bx, bz] = r[i + 1];
        const l = Math.hypot(bx - ax, bz - az), from = run; run += l;
        if (!near(ax, az, 60) && !near(bx, bz, 60)) { prev = -1; continue; }
        const steps = Math.max(1, Math.round(l / 7)), nx = -(bz - az) / l, nz = (bx - ax) / l;
        for (let j = 0; j <= steps; j++) {
          const x = ax + ((bx - ax) * j) / steps, z = az + ((bz - az) * j) / steps;
          if (!near(x, z, 8) || t.height(x, z) < 1.5) { prev = -1; continue; }
          const o = pos.length / 3;
          for (const a of across) { const px = x + nx * a, pz = z + nz * a; pos.push(px, t.height(px, pz) + 0.35, pz); nor.push(0, 1, 0); uv.push(a, from + (l * j) / steps); }
          if (prev >= 0) for (let q = 0; q < 3; q++) idx.push(prev + q, prev + q + 1, o + q, prev + q + 1, o + q + 1, o + q);
          prev = o;
        }
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, this.kit.road); m.receiveShadow = true; tile.group.add(m); tile.own.push(g);
  }

  private sites(tile: Tile) {
    const t = this.world.map.land, air = this.world.map.airfield, here = (x: number, z: number) => x >= tile.x && x < tile.x + SIZE && z >= tile.z && z < tile.z + SIZE;
    const quad = (w: number, l: number, x: number, y: number, z: number, mat: THREE.Material, rot: number, u = 1, v = 1) => {
      const g = new THREE.PlaneGeometry(w, l), uv = g.getAttribute('uv'); for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v); g.rotateX(-Math.PI / 2); g.rotateY(rot); g.translate(x, y, z); tile.own.push(g);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; tile.group.add(m);
    };
    for (const p of t.pads) if (here(p.x, p.z) && !(air && p.r === 58)) quad(p.r * 2.7, p.r * 2.7, p.x, p.h + 0.22, p.z, this.kit.apron, p.x * 7);
    if (air && here(air.x, air.z)) {
      const h = t.height(air.x, air.z), c = Math.cos(air.h), q = Math.sin(air.h);
      // Offsets to the right of the runway and along it.
      const X = (side: number, along: number) => air.x + c * side + q * along, Z = (side: number, along: number) => air.z + q * side - c * along;
      const lay = (w: number, l: number, side: number, along: number, up: number, mat: THREE.Material, u = 1, v = 1, rot = 0) => quad(w, l, X(side, along), h + up, Z(side, along), mat, rot - air.h, u, v);
      const half = air.length / 2, M = 24, { runway, taxi, pave, lawn } = this.kit;
      lay(124, air.length + 90, -16, 0, 0.1, lawn); lay(30, air.length + 10, 0, 0, 0.2, runway);
      // A taxiway beside the runway with four ways on and off, and the concrete the jets are parked on.
      lay(13, air.length - 16, -28.5, 0, 0.17, taxi, 1, (air.length - 16) / M); lay(28, air.length - 70, -49, 0, 0.16, pave, 28 / M, (air.length - 70) / M);
      for (const k of [-half + 14.6, -half / 3, half / 3, half - 14.6]) lay(13, 8, -18.6, k, 0.18, taxi, 1, 8 / M, Math.PI / 2);
      for (const p of t.pads) {
        const dx = p.x - air.x, dz = p.z - air.z, side = dx * c + dz * q, along = dx * q - dz * c;
        if (p.r === PADS.shelter && side > 25 && side < 75 && Math.abs(along) < half) lay(12, side - 27, side / 2 + 1.5, along, 0.17, taxi, 1, (side - 27) / M, Math.PI / 2);
      }
      const stand = (g: THREE.BufferGeometry, list: [number, number][]) => this.instances(tile, g, this.kit.house, list.map(([side, along]) => { const x = X(side, along), z = Z(side, along); return [new THREE.Matrix4().makeRotationY(-air.h).setPosition(x, t.height(x, z) - 0.4, z), new THREE.Color(1, 1, 1)]; }));
      stand(this.kit.tower, [[-78, -40]]); stand(this.kit.hangar, [[-84, -half * 0.5], [-84, -half * 0.5 - 30]]);
    }
  }
}

// ------------------------------------------------------------------ materials

function groundMaterial(noise: THREE.Texture, time: any): THREE.Material {
  const m = matte();
  const wp = T.positionWorld, xz = wp.xz, bio = T.attribute('bio', 'vec3');
  const n1 = T.texture(noise, xz.mul(1 / 74)), n2 = T.texture(noise, xz.mul(1 / 410).add(0.37)), n3 = T.texture(noise, xz.mul(1 / 17));
  const col = (hex: number) => T.vec3(...new THREE.Color(hex).toArray());
  const hash = (p: any) => T.fract(T.sin(T.dot(p, T.vec2(127.1, 311.7))).mul(43758.5453));

  // Open grass, drier on the high spots.
  let c = T.mix(col(0x5a6133), col(0x7e7446), T.smoothstep(0.3, 0.75, n2.g.mul(0.7).add(n1.r.mul(0.3))));
  // Heather on the high ground, tussocks everywhere, and stones where nothing much grows.
  c = T.mix(c, col(0x574a35), T.smoothstep(0.5, 0.68, n1.b.mul(0.45).add(n2.r.mul(0.55))).mul(bio.z.mul(0.5).add(0.12)));
  c = c.mul(n3.b.mul(0.62).add(0.68)).mul(T.smoothstep(0.62, 0.74, n3.g.mul(0.5).add(n1.b.mul(0.5))).mul(-0.3).add(1));
  const stones = T.smoothstep(0.76, 0.84, n3.b.mul(0.7).add(n1.r.mul(0.3))).mul(bio.z.mul(0.7).add(0.1));

  // Farmland: strips of crop with hedges between them.
  const a = 0.33, q0 = T.vec2(xz.x.mul(Math.cos(a)).sub(xz.y.mul(Math.sin(a))), xz.x.mul(Math.sin(a)).add(xz.y.mul(Math.cos(a)))).add(n2.rg.mul(16));
  const row = T.floor(q0.y.div(46)), qx = q0.x.add(hash(T.vec2(row, 3.7)).mul(90)), cellX = T.floor(qx.div(78));
  const id = hash(T.vec2(cellX, row)), id2 = hash(T.vec2(cellX.add(9.2), row.mul(1.7)));
  let crop = T.mix(col(0x6f7a34), col(0xa8914e), T.step(0.3, id));
  crop = T.mix(crop, col(0x6a5238), T.step(0.56, id)); crop = T.mix(crop, col(0x4c6229), T.step(0.74, id)); crop = T.mix(crop, col(0xb9a465), T.step(0.9, id));
  const along = T.mix(q0.y, qx, T.step(0.5, id2));
  crop = crop.mul(T.sin(along.mul(1.55)).mul(0.055).add(1)).mul(n1.g.mul(0.3).add(0.84)).mul(n3.r.mul(0.16).add(0.92));
  // The pairs of wheel tracks a sprayer leaves.
  const tram = T.fract(along.div(19)).sub(0.5).mul(19).abs().sub(0.95).abs();
  crop = crop.mul(T.smoothstep(0.2, 0.6, tram).mul(0.2).add(0.8)).mul(id2.mul(0.22).add(0.89));
  const fx = T.fract(qx.div(78)), fy = T.fract(q0.y.div(46));
  const ed = T.min(T.min(fx, fx.oneMinus()).mul(78), T.min(fy, fy.oneMinus()).mul(46));
  crop = T.mix(col(0x3c4825).mul(n3.r.mul(0.7).add(0.6)), crop, T.smoothstep(1.0, 3.0, ed.add(n3.g.mul(1.4))));
  c = T.mix(c, crop, T.smoothstep(0.35, 0.62, bio.x));

  // Woods floor, hills, rock on steep faces, sand by the water.
  c = T.mix(c, col(0x39421f).mul(n1.r.mul(0.5).add(0.7)), T.smoothstep(0.15, 0.5, bio.y).mul(0.75));
  c = T.mix(c, T.mix(col(0x59592f), col(0x766b46), n1.g).mul(n3.r.mul(0.4).add(n3.b.mul(0.5)).add(0.54)), bio.z.mul(0.5));
  c = T.mix(c, col(0x9a9384), stones);
  const slope = T.normalWorldGeometry.y.oneMinus();
  const strata = T.sin(wp.y.mul(0.55).add(n1.g.mul(9))).mul(0.07).add(1);
  const rock = T.mix(col(0x6b6558), col(0x958a75), n1.r.mul(0.6).add(n2.r.mul(0.4))).mul(n3.r.mul(0.42).add(n3.b.mul(0.42)).add(0.53)).mul(strata);
  c = T.mix(c, rock, T.smoothstep(0.2, 0.42, slope.add(n1.r.sub(0.5).mul(0.34))).mul(T.smoothstep(6, 24, wp.y)));
  const sand = T.mix(col(0xb8a47c), col(0xa08a62), n1.r);
  c = T.mix(c, sand, T.smoothstep(3.0, 1.7, wp.y.add(n1.r.sub(0.5).mul(1.6))));
  c = T.mix(c, sand.mul(0.55), T.smoothstep(0.9, 0.1, wp.y));

  // Drifting cloud shadows.
  const cs = T.texture(noise, xz.mul(1 / 900).add(T.vec2(time.mul(0.0035), time.mul(0.0012)))).a;
  c = c.mul(T.mix(1, 0.62, T.smoothstep(0.56, 0.72, cs)));
  m.colorNode = c;
  m.normalNode = T.bumpMap(n3.r.mul(0.35).add(n3.b.mul(0.16)).add(n1.r.mul(1.7)), T.float(1.5));
  return m;
}

/** Snow over dark rock: deep on the flat ground up high, blown off the steep faces, patchy on the valley floor. */
function snowMaterial(noise: THREE.Texture, time: any): THREE.Material {
  const m = matte();
  const wp = T.positionWorld, xz = wp.xz, bio = T.attribute('bio', 'vec3');
  const n1 = T.texture(noise, xz.mul(1 / 74)), n2 = T.texture(noise, xz.mul(1 / 410).add(0.37)), n3 = T.texture(noise, xz.mul(1 / 17));
  const col = (hex: number) => T.vec3(...new THREE.Color(hex).toArray());
  const hash = (p: any) => T.fract(T.sin(T.dot(p, T.vec2(127.1, 311.7))).mul(43758.5453));
  const snow = T.mix(col(0xd3dbe6), col(0xeef2f7), n1.g).mul(n3.r.mul(0.12).add(0.92));
  // Winter grass and gravel showing through on the floor.
  let c = T.mix(col(0x4d4a3a), col(0x5f5a4a), n1.r).mul(n3.b.mul(0.4).add(0.78));
  const patch = T.smoothstep(0.36, 0.6, n2.g.mul(0.5).add(n1.r.mul(0.35)).add(n3.r.mul(0.15)));
  c = T.mix(c, snow, patch.mul(0.86));
  // Fields: snow lying between the furrows, with hedges round them.
  const a = 0.33, q0 = T.vec2(xz.x.mul(Math.cos(a)).sub(xz.y.mul(Math.sin(a))), xz.x.mul(Math.sin(a)).add(xz.y.mul(Math.cos(a)))).add(n2.rg.mul(16));
  const row = T.floor(q0.y.div(46)), qx = q0.x.add(hash(T.vec2(row, 3.7)).mul(90)), id = hash(T.vec2(T.floor(qx.div(78)), row));
  const along = T.mix(q0.y, qx, T.step(0.5, hash(T.vec2(T.floor(qx.div(78)).add(9.2), row.mul(1.7)))));
  let field = T.mix(col(0x6a5c48), snow, T.clamp(T.sin(along.mul(1.5)).mul(0.07).add(id.mul(0.75)).add(n1.r.mul(0.5)), 0, 1));
  const fx = T.fract(qx.div(78)), fy = T.fract(q0.y.div(46)), ed = T.min(T.min(fx, fx.oneMinus()).mul(78), T.min(fy, fy.oneMinus()).mul(46));
  field = T.mix(col(0x2b3026), field, T.smoothstep(1.0, 3.0, ed.add(n3.g.mul(1.4))));
  c = T.mix(c, field, T.smoothstep(0.35, 0.62, bio.x));
  c = T.mix(c, col(0x22281f).mul(n1.r.mul(0.5).add(0.8)), T.smoothstep(0.2, 0.6, bio.y).mul(0.6).mul(T.smoothstep(84, 60, wp.y)));
  // Rock wherever it is too steep to hold snow.
  const slope = T.normalWorldGeometry.y.oneMinus(), strata = T.sin(wp.y.mul(0.5).add(n1.g.mul(9))).mul(0.1).add(1);
  const rock = T.mix(col(0x3f4046), col(0x64625f), n1.r.mul(0.6).add(n2.r.mul(0.4))).mul(n3.r.mul(0.4).add(0.76)).mul(strata);
  const high = T.smoothstep(20, 52, wp.y.add(n1.r.sub(0.5).mul(26))), steep = T.smoothstep(0.2, 0.37, slope.add(n1.g.sub(0.5).mul(0.26)).add(n3.r.sub(0.5).mul(0.1)));
  c = T.mix(c, T.mix(snow, rock, steep), T.max(high, T.smoothstep(0.16, 0.3, slope).mul(T.smoothstep(10, 22, wp.y))));
  const shore = T.mix(col(0x4a463e), col(0x6d6a64), n1.r);
  c = T.mix(c, shore, T.smoothstep(2.6, 1.2, wp.y.add(n1.r.sub(0.5).mul(1.4))));
  const cs = T.texture(noise, xz.mul(1 / 900).add(T.vec2(time.mul(0.0035), time.mul(0.0012)))).a;
  m.colorNode = c.mul(T.mix(1, 0.66, T.smoothstep(0.58, 0.76, cs)));
  m.normalNode = T.bumpMap(n3.r.mul(0.32).add(n1.r.mul(1.6)), T.float(1.4));
  return m;
}

/** Gravel plain, pale tracks of old water, layered brown ridges, and green only where the river still helps. */
function desertMaterial(noise: THREE.Texture, time: any): THREE.Material {
  const m = matte();
  const wp = T.positionWorld, xz = wp.xz, bio = T.attribute('bio', 'vec3');
  const n1 = T.texture(noise, xz.mul(1 / 74)), n2 = T.texture(noise, xz.mul(1 / 410).add(0.37)), n3 = T.texture(noise, xz.mul(1 / 17));
  const col = (hex: number) => T.vec3(...new THREE.Color(hex).toArray());
  const hash = (p: any) => T.fract(T.sin(T.dot(p, T.vec2(127.1, 311.7))).mul(43758.5453));
  let c = T.mix(col(0xa58a64), col(0x8c7350), T.smoothstep(0.3, 0.72, n2.g.mul(0.65).add(n1.r.mul(0.35))));
  c = T.mix(c, col(0xb9a27c), T.smoothstep(0.55, 0.8, n2.r).mul(0.6));
  // Runnels left by the last rain.
  const run = T.texture(noise, T.vec2(xz.x.mul(0.86).add(xz.y.mul(0.5)).mul(1 / 46), xz.y.mul(0.86).sub(xz.x.mul(0.5)).mul(1 / 260)).add(n2.rg.mul(0.22))).r;
  c = c.mul(T.mix(0.8, 1.05, T.smoothstep(0.36, 0.52, run)));
  c = c.mul(n3.b.mul(0.56).add(0.71));
  c = T.mix(c, col(0x5d4c3a), T.smoothstep(0.72, 0.8, n3.b.mul(0.65).add(n1.b.mul(0.35))).mul(0.55));
  // Stony patches.
  c = T.mix(c, col(0x6f5d47).mul(n3.r.mul(0.5).add(0.72)), T.smoothstep(0.58, 0.78, n1.g).mul(0.45));

  // Small irrigated plots with mud walls along the river.
  const a = 0.5, q0 = T.vec2(xz.x.mul(Math.cos(a)).sub(xz.y.mul(Math.sin(a))), xz.x.mul(Math.sin(a)).add(xz.y.mul(Math.cos(a)))).add(n2.rg.mul(10));
  const row = T.floor(q0.y.div(27)), qx = q0.x.add(hash(T.vec2(row, 3.7)).mul(60)), cx = T.floor(qx.div(41)), id = hash(T.vec2(cx, row));
  let crop = T.mix(col(0x5c6a33), col(0x7f7b42), T.step(0.4, id)); crop = T.mix(crop, col(0x8c7350), T.step(0.72, id));
  crop = crop.mul(T.sin(q0.y.mul(1.7)).mul(0.06).add(1)).mul(n1.g.mul(0.3).add(0.84));
  const fx = T.fract(qx.div(41)), fy = T.fract(q0.y.div(27)), ed = T.min(T.min(fx, fx.oneMinus()).mul(41), T.min(fy, fy.oneMinus()).mul(27));
  crop = T.mix(col(0x9a8159), crop, T.smoothstep(0.8, 1.9, ed));
  c = T.mix(c, crop, T.smoothstep(0.35, 0.6, bio.x));
  c = T.mix(c, col(0x5d5a35).mul(n1.r.mul(0.5).add(0.7)), T.smoothstep(0.2, 0.55, bio.y).mul(0.55));

  // Ridges: banded rock, darker and bare.
  const slope = T.normalWorldGeometry.y.oneMinus(), band = T.sin(wp.y.mul(0.42).add(n1.g.mul(7)).add(n2.r.mul(5)));
  const rock = T.mix(T.mix(col(0x6e5843), col(0x927656), n1.r), col(0x57473a), T.smoothstep(0.2, 0.9, band).mul(0.55)).mul(n3.r.mul(0.34).add(0.78));
  c = T.mix(c, rock, T.clamp(bio.z.mul(0.55).add(T.smoothstep(0.12, 0.34, slope.add(n1.r.sub(0.5).mul(0.28))).mul(T.smoothstep(14, 32, wp.y))), 0, 1));
  // The dry river bed.
  c = T.mix(c, T.mix(col(0xc2ae88), col(0xa8946f), n1.r).mul(n3.g.mul(0.24).add(0.86)), T.smoothstep(12.5, 9.5, wp.y.add(n1.r.sub(0.5).mul(2.4))));
  const cs = T.texture(noise, xz.mul(1 / 900).add(T.vec2(time.mul(0.0035), time.mul(0.0012)))).a;
  m.colorNode = c.mul(T.mix(1, 0.74, T.smoothstep(0.62, 0.78, cs)));
  m.normalNode = T.bumpMap(n3.r.mul(0.4).add(n1.r.mul(1.4)), T.float(1.4));
  return m;
}

/**
 * Open sea: three trains of waves that cross, so crests are short and come in groups. Foam sits on the highest ones,
 * sharp in front and torn behind, and breakers roll in where the bottom comes up. `calm` is for a sheltered valley.
 */
function waterMaterial(noise: THREE.Texture, waves: THREE.Texture, time: any, shallow: number, calm = 0): THREE.Material {
  const xz = T.positionWorld.xz, depth = T.attribute('depth', 'float'), col = (hex: number) => T.vec3(...new THREE.Color(hex).toArray());
  const w1 = T.texture(waves, xz.mul(1 / 62).add(T.vec2(time.mul(0.012), time.mul(0.019)))).xyz.sub(0.5);
  const w2s = T.texture(waves, xz.mul(1 / 23).add(T.vec2(time.mul(-0.026), time.mul(0.017)))), w2 = w2s.xyz.sub(0.5);
  // One slow, wide pattern does three jobs: cloud shadow, the tint of the deep, and where the wind blows hardest.
  const wide = T.texture(noise, xz.mul(1 / 900).add(T.vec2(time.mul(0.0035), time.mul(0.0012))));
  const gust = T.texture(noise, xz.mul(1 / 230).add(T.vec2(time.mul(0.004), time.mul(0.009)))), big = wide.g;
  const live = T.smoothstep(-0.5, -5, depth).mul(1 - 0.72 * calm);
  let h: any = T.float(0), tilt: any = T.vec2(0, 0);
  for (const [dx, dz, len, amp, bend] of [[0.42, 0.91, 27, 0.9, 9], [-0.34, 0.94, 17, 0.7, -12], [0.86, 0.5, 11, 0.5, 14]]) {
    const k = 6.2832 / len, ph = T.dot(xz, T.vec2(dx, dz)).mul(k).sub(time.mul(Math.sqrt(9.8 * k))).add(gust.r.sub(0.5).add(gust.g.sub(0.5).mul(0.6)).mul(bend));
    h = h.add(T.sin(ph).mul(amp)); tilt = tilt.add(T.vec2(dx, dz).mul(T.cos(ph).mul(-amp * Math.sqrt(k))));
  }
  const slope = w1.xy.mul(0.62).add(w2.xy.mul(0.5)).add(tilt.mul(0.2).mul(live));
  const nrm = T.normalize(T.vec3(slope.x.mul(0.62), 1, slope.y.mul(0.62)));
  let c = T.mix(col(0x08263a), col(0x0f3d50), big.mul(0.6).add(gust.b.mul(0.4)));
  // Light shines through the tops, and the troughs are dark.
  c = T.mix(c, col(0x1d6a78), T.smoothstep(0.3, 2.1, h).mul(live).mul(0.3)).mul(h.mul(live).mul(0.065).add(w2s.a.mul(0.22)).add(w1.y.mul(0.4)).add(0.88));
  c = T.mix(c, col(shallow), T.smoothstep(-9, -1.5, depth).mul(0.8));
  const lace = T.texture(noise, xz.mul(1 / 21).add(T.vec2(time.mul(0.01), time.mul(-0.014)))), torn = lace.r.mul(0.6).add(lace.b.mul(0.4));
  // Whitecaps on the highest crests, where the wind is up. What an older one left behind it stretches out in streaks.
  const wind = T.smoothstep(0.3, 0.75, gust.b.mul(0.35).add(wide.r.mul(0.65))), top = h.add(wind.mul(0.42)).add(torn.sub(0.5).mul(1.5));
  const caps = T.smoothstep(2.15, 2.75, top).mul(0.62).add(T.smoothstep(1.35, 2.5, top).mul(T.smoothstep(0.5, 0.8, lace.b)).mul(0.2)).mul(live).mul(1 - 0.75 * calm);
  // Breakers: lines that follow the beach and roll toward it.
  const roll = T.fract(depth.mul(0.62).sub(time.mul(0.16)).add(gust.g.mul(2.2))), near = T.smoothstep(-4.6, -0.9, depth);
  const surf = T.smoothstep(0.45, 0.93, roll).mul(T.smoothstep(1, 0.95, roll)).mul(near).mul(T.smoothstep(0.22, 0.6, torn.add(near.mul(0.16)))).mul(1 - calm).add(T.smoothstep(-1.1, -0.15, depth.add(T.sin(time.mul(0.9).add(big.mul(20))).mul(0.25))).mul(T.smoothstep(0.3, 0.7, torn.add(0.12))));
  const foam = T.clamp(surf.mul(0.85).add(caps), 0, 1);
  const m = wet({ metalness: 0, transparent: true }, T.mix(T.float(0.16), T.float(0.85), foam)); m.normalNode = T.transformNormalToView(nrm);
  m.colorNode = T.mix(c, col(0xdfe8ea), foam).mul(T.mix(1, 0.7, T.smoothstep(0.56, 0.72, wide.a)));
  m.opacityNode = T.clamp(T.smoothstep(0.35, -3.2, depth).mul(0.5).add(T.smoothstep(0.2, -0.4, depth).mul(0.5)).add(foam.mul(0.3)), 0, 1);
  return m;
}

/** Leaves: the crown is a handful of clumps, and the noise breaks each of them up into foliage. In the snow the tops are white. */
function leafMaterial(noise: THREE.Texture, kind: 'green' | 'dry' | 'snow'): THREE.Material {
  const m = matte({ vertexColors: true, side: kind === 'dry' ? THREE.DoubleSide : THREE.FrontSide }), wp = T.positionWorld;
  const n = T.texture(noise, wp.xz.add(T.vec2(wp.y.mul(0.8), wp.y.mul(-0.6))).mul(1 / 15)), leaf = n.b.mul(0.65).add(n.r.mul(0.35));
  let c = T.mix(T.vec3(0.5, 0.56, 0.6), T.vec3(1.5, 1.42, 1.15), leaf);
  if (kind === 'snow') c = T.mix(c, T.vec3(11, 7.4, 10.5), T.smoothstep(0.5, 0.85, T.normalWorldGeometry.y.mul(0.75).add(n.r.mul(0.5))).mul(0.7));
  // Leaning the surface by the same noise is as good as real relief here, and reads the texture once instead of three times.
  m.colorNode = c; m.normalNode = T.normalWorldGeometry.add(T.vec3(n.r.sub(0.5), 0, n.g.sub(0.5)).mul(1.1)).normalize().transformDirection(T.cameraViewMatrix); return m;
}
/** Plaster and roof tiles that have seen some weather. */
function houseMaterial(noise: THREE.Texture): THREE.Material {
  const m = matte({ shadowSide: THREE.DoubleSide, vertexColors: true }), wp = T.positionWorld, n = T.texture(noise, wp.xz.add(wp.y.mul(0.5)).mul(1 / 21));
  m.colorNode = T.vec3(n.r.mul(0.3).add(n.b.mul(0.26)).add(0.72)); return m;
}
/** `uv` holds metres: across from the middle, and along. Tarmac with markings, a rutted track, or ploughed snow. */
function roadMaterial(noise: THREE.Texture, kind: 'green' | 'dry' | 'snow'): THREE.Material {
  const m = matte({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), uv = T.uv(), side = uv.x.abs();
  const n = T.texture(noise, T.positionWorld.xz.mul(1 / 24)), col = (hex: number) => T.vec3(...new THREE.Color(hex).toArray());
  // Where the wheels go, in either lane.
  const wheel = kind === 'green' ? T.smoothstep(0.55, 0.1, side.sub(2.1).abs().sub(0.8).abs()) : T.smoothstep(1.5, 0.4, side.sub(1.9).abs().add(n.r.sub(0.5).mul(0.9))), edge = side.add(n.r.sub(0.5).mul(1.5));
  if (kind === 'dry') {
    const c = T.mix(col(0x86755b), col(0x9c8a6b), n.r).mul(n.b.mul(0.24).add(0.88));
    m.colorNode = T.mix(c, col(0x6f5f49), wheel.mul(0.5)).mul(T.smoothstep(4.6, 3.4, edge).mul(0.12).add(0.92));
  } else {
    const c = col(kind === 'snow' ? 0x35373c : 0x4d4c49).mul(n.r.mul(0.3).add(n.b.mul(0.2)).add(0.76)).mul(wheel.mul(-0.16).add(1));
    const line = T.max(T.smoothstep(0.2, 0.09, side).mul(T.step(T.fract(uv.y.div(13)), 0.42)), T.smoothstep(0.17, 0.07, side.sub(3.75).abs())).mul(n.b.mul(0.5).add(0.45));
    const verge = T.smoothstep(3.9, 4.4, edge);
    if (kind === 'snow') m.colorNode = T.mix(T.mix(c, col(0x9aa3b2), wheel.oneMinus().mul(0.3)), col(0xc4ccd8), verge);
    else m.colorNode = T.mix(T.mix(c, col(0xc9c6b8), line), col(0x6d6448), verge.mul(0.75));
  }
  return m;
}

function poolTexture() {
  return canvasTexture(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 63); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.42)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
}
function apronTexture() {
  return canvasTexture(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 30, 128, 128, 126);
    g.addColorStop(0, 'rgba(142,126,98,0.95)'); g.addColorStop(0.6, 'rgba(136,120,92,0.85)'); g.addColorStop(1, 'rgba(120,108,80,0)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    c.globalCompositeOperation = 'source-atop'; weather(c, 256, 256, 1.2, 4);
    c.strokeStyle = 'rgba(84,74,56,0.5)'; c.lineWidth = 5; for (const r of [44, 58, 84]) { c.beginPath(); c.arc(128 + r * 0.1, 128, r, r, r + 4.4); c.stroke(); }
  });
}
/** Concrete in slabs of six metres, 24 metres to a tile, with oil where jets have stood. */
function slabTexture() {
  const t = canvasTexture(512, 512, (c) => {
    const rnd = makeRng(41); c.fillStyle = '#8b887f'; c.fillRect(0, 0, 512, 512);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = rnd() - 0.5; c.fillStyle = v > 0 ? `rgba(255,250,236,${v * 0.22})` : `rgba(30,30,28,${-v * 0.26})`; c.fillRect(i * 128, j * 128, 128, 128); }
    weather(c, 512, 512, 1.4, 5);
    for (let i = 0; i < 9; i++) { const x = 60 + rnd() * 390, y = 60 + rnd() * 390, q = 12 + rnd() * 34, g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, 'rgba(24,22,20,0.4)'); g.addColorStop(1, 'rgba(24,22,20,0)'); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }
    c.fillStyle = 'rgba(36,35,32,0.75)'; for (let i = 0; i < 4; i++) { c.fillRect(i * 128, 0, 5, 512); c.fillRect(0, i * 128, 512, 5); }
  }); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function taxiTexture() {
  const t = canvasTexture(256, 512, (c) => {
    c.fillStyle = '#5b5a56'; c.fillRect(0, 0, 256, 512); weather(c, 256, 512, 1.6, 8);
    c.fillStyle = 'rgba(18,18,18,0.2)'; c.fillRect(74, 0, 30, 512); c.fillRect(152, 0, 30, 512);
    c.fillStyle = 'rgba(214,168,44,0.9)'; c.fillRect(124, 0, 8, 512); for (const x of [10, 22, 230, 242]) c.fillRect(x, 0, 4, 512);
    c.fillStyle = 'rgba(30,30,28,0.5)'; c.fillRect(0, 0, 256, 3); c.fillRect(0, 256, 256, 3);
  }); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/** Mown grass around the runway, ragged where the fields begin. */
function lawnTexture() {
  return canvasTexture(512, 1024, (c) => {
    const rnd = makeRng(17); for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#5f6b35' : '#6d783f'; c.fillRect(i * 32, 0, 32, 1024); }
    weather(c, 512, 1024, 2, 9); for (let i = 0; i < 2600; i++) { c.fillStyle = rnd() > 0.5 ? 'rgba(160,150,86,0.16)' : 'rgba(40,52,22,0.2)'; c.fillRect(rnd() * 512, rnd() * 1024, 2 + rnd() * 5, 3 + rnd() * 10); }
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 620; i++) { const e = i % 4, k = rnd(), d = rnd() * 26, q = 14 + rnd() * 26, x = e === 0 ? d : e === 1 ? 512 - d : k * 512, y = e === 2 ? d : e === 3 ? 1024 - d : k * 1024, g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }
  });
}
function runwayTexture() {
  return canvasTexture(256, 2048, (c) => {
    c.fillStyle = '#504f4c'; c.fillRect(0, 0, 256, 2048); weather(c, 256, 2048, 3, 6);
    c.fillStyle = 'rgba(20,20,20,0.28)'; c.fillRect(70, 120, 40, 700); c.fillRect(146, 120, 40, 700); c.fillRect(70, 1300, 40, 600); c.fillRect(146, 1300, 40, 600);
    c.fillStyle = 'rgba(225,225,215,0.85)'; c.fillRect(14, 0, 5, 2048); c.fillRect(237, 0, 5, 2048);
    for (let y = 260; y < 1800; y += 90) c.fillRect(124, y, 8, 50);
    for (const y of [30, 1920]) for (let i = 0; i < 8; i++) c.fillRect(34 + i * 25 + (i > 3 ? 8 : 0), y, 12, 96);
    c.font = '700 64px sans-serif'; c.textAlign = 'center'; c.fillText('36', 128, 1880);
    c.save(); c.translate(128, 170); c.rotate(Math.PI); c.fillText('18', 0, 0); c.restore();
  });
}

// ------------------------------------------------------------------ small geometry

function coloured(g: THREE.BufferGeometry, f: (x: number, y: number, z: number, ny: number) => [number, number, number]) {
  const q = g.index ? g.toNonIndexed() : g; q.computeVertexNormals();
  const p = q.getAttribute('position'), n = q.getAttribute('normal'), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(f(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)), i * 3);
  q.setAttribute('color', new THREE.BufferAttribute(c, 3)); q.deleteAttribute('uv'); return q;
}
function join(list: THREE.BufferGeometry[]) {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const arrs = list.map((g) => g.getAttribute(k).array as Float32Array), len = arrs.reduce((a, b) => a + b.length, 0), a = new Float32Array(len);
    let o = 0; for (const x of arrs) { a.set(x, o); o += x.length; }
    out.setAttribute(k, new THREE.BufferAttribute(a, 3));
  }
  // Corners shared between triangles are stored once.
  return mergeVertices(out, 1e-4);
}
/** A round crown of leaf clumps. Faces inside another clump, or underneath where the camera never looks, are left out. */
function broadleaf() {
  const rng = makeRng(5), clumps: [number, number, number, number][] = [[0, 5, 0, 2.9]], parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) { const a = i * 0.9 + rng() * 0.3, d = i < 6 ? 2.1 + rng() * 0.7 : 0.4; clumps.push([Math.cos(a) * d, i < 6 ? 3.9 + rng() * 1.5 : 6.7, Math.sin(a) * d, 1.45 + rng() * 0.6]); }
  for (const [x, y, z, r] of clumps) {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.getAttribute('position'), seen = new Map<string, number>(), shade = 0.86 + rng() * 0.26, pos: number[] = [], nor: number[] = [], col: number[] = [];
    const at = (i: number) => { const v = [p.getX(i), p.getY(i), p.getZ(i)], k = v.map((q) => q.toFixed(2)).join(); if (!seen.has(k)) seen.set(k, 0.82 + rng() * 0.36); const f = seen.get(k)!; return [v[0] * f + x, v[1] * f * 0.9 + y, v[2] * f + z]; };
    for (let i = 0; i < p.count; i += 3) {
      const tri = [at(i), at(i + 1), at(i + 2)], mid = [0, 1, 2].map((n) => (tri[0][n] + tri[1][n] + tri[2][n]) / 3);
      if (mid[1] - y < -r * 0.45 || clumps.some((q) => q[3] !== r && Math.hypot(mid[0] - q[0], mid[1] - q[1], mid[2] - q[2]) < q[3] * 0.8)) continue;
      for (const [vx, vy, vz] of tri) {
        // Rounded over the clump and over the whole crown, so it shades like foliage instead of a cut gem.
        const n = [(vx - x) / r + vx * 0.16, (vy - y) / r + (vy - 3.4) * 0.16, (vz - z) / r + vz * 0.16], l = Math.hypot(n[0], n[1], n[2]), v = (0.42 + clamp((vy - 2.2) / 5.5, 0, 1) * 0.68) * shade;
        pos.push(vx, vy, vz); nor.push(n[0] / l, n[1] / l, n[2] / l); col.push(v, v, v);
      }
    }
    const b = new THREE.BufferGeometry(); for (const [k, q] of [['position', pos], ['normal', nor], ['color', col]] as const) b.setAttribute(k, new THREE.BufferAttribute(new Float32Array(q), 3)); parts.push(b);
  }
  return join(parts);
}
function conifer() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [y, r, h] of [[2.7, 3, 3.8], [4.7, 2.5, 3.6], [6.7, 1.85, 3.4], [8.7, 1.15, 3.2]]) {
    const g = new THREE.ConeGeometry(r, h, 14, 1, true), e = g.getAttribute('position');
    // Boughs: every other point of the rim sits further in and higher up.
    for (let i = 0; i < e.count; i++) if (e.getY(i) < 0) { const k = Math.round((Math.atan2(e.getZ(i), e.getX(i)) / 6.2832) * 14 + 14) % 2 ? 0.66 : 1.06; e.setXYZ(i, e.getX(i) * k, e.getY(i) + (1 - k) * 1.5, e.getZ(i) * k); }
    g.rotateY(y); g.translate(0, y, 0);
    const b = coloured(g, (x, _y, z) => { const v = 0.42 + Math.hypot(x, z) * 0.22; return [v, v, v]; });
    const q = b.getAttribute('position'), n = b.getAttribute('normal');
    for (let i = 0; i < q.count; i++) { const l = Math.hypot(q.getX(i), 1.3, q.getZ(i)); n.setXYZ(i, q.getX(i) / l, 1.3 / l, q.getZ(i) / l); }
    parts.push(b);
  }
  return join(parts);
}
/** Windows on all four walls of a box of this width, length and height. */
function panes(w: number, l: number, h: number, step: number) {
  const pos: number[] = [], y0 = h * 0.36, y1 = h * 0.72, p = 1.1, o = 0.12;
  const add = (ax: number, az: number, bx: number, bz: number) => pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
  for (const s of [-1, 1]) {
    for (let z = -l / 2 + step * 0.6; z < l / 2 - 1; z += step) s > 0 ? add(w / 2 + o, z + p, w / 2 + o, z - p) : add(-w / 2 - o, z - p, -w / 2 - o, z + p);
    for (let x = -w / 2 + step * 0.5; x < w / 2 - 1; x += step) s > 0 ? add(x - p, l / 2 + o, x + p, l / 2 + o) : add(x + p, -l / 2 - o, x - p, -l / 2 - o);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
function houseGeometry() {
  const w = 5, h = 4.6, l = 7, wall = new THREE.BoxGeometry(w * 2, h, l * 2); wall.translate(0, h / 2, 0);
  const roof = new THREE.BufferGeometry(), o = 0.7, y0 = h - 0.2, y1 = h + 3.4, W2 = w + o, L2 = l + o;
  const v = [[-W2, y0, -L2], [W2, y0, -L2], [0, y1, -L2], [-W2, y0, L2], [W2, y0, L2], [0, y1, L2]];
  const f = [[0, 5, 2], [0, 3, 5], [1, 5, 4], [1, 2, 5], [0, 2, 1], [3, 4, 5]];
  roof.setAttribute('position', new THREE.Float32BufferAttribute(f.flat().flatMap((i) => v[i]), 3));
  return join([coloured(wall, () => [0.86, 0.82, 0.74]), coloured(roof, (_x, y) => { const k = 0.85 + (y - h) * 0.05; return [0.5 * k, 0.25 * k, 0.17 * k]; })]);
}
function shedGeometry() {
  const wall = new THREE.BoxGeometry(17, 6, 30); wall.translate(0, 3, 0); const top = new THREE.BoxGeometry(17.6, 0.7, 30.6); top.translate(0, 6.2, 0);
  return join([coloured(wall, () => [0.6, 0.62, 0.62]), coloured(top, () => [0.42, 0.45, 0.47])]);
}
function controlTower() {
  const parts: THREE.BufferGeometry[] = [], add = (w: number, h: number, l: number, x: number, y: number, z: number, k: [number, number, number]) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); parts.push(coloured(g, () => k)); };
  const wall: [number, number, number] = [0.78, 0.76, 0.7], roof: [number, number, number] = [0.4, 0.42, 0.42];
  add(11, 5, 22, -4, 2.5, 0, wall); add(11.6, 0.6, 22.6, -4, 5.2, 0, roof); add(5.4, 16, 5.4, 4, 8, -4, wall); add(8, 0.6, 8, 4, 16.1, -4, roof); add(6.8, 3, 6.8, 4, 17.8, -4, [0.09, 0.12, 0.14]); add(8.2, 0.6, 8.2, 4, 19.5, -4, [0.7, 0.24, 0.18]); add(0.3, 6, 0.3, 4, 22.5, -4, [0.6, 0.6, 0.6]);
  return join(parts);
}
/** A round-roofed hangar with its doors toward the parked jets. */
function hangar() {
  const R = 11, L = 30, g = new THREE.CylinderGeometry(R, R, L, 18, 1, false, 0, Math.PI); g.rotateZ(Math.PI / 2); g.scale(1, 0.8, 1);
  const door = new THREE.BoxGeometry(0.4, 6, 15); door.translate(L / 2 + 0.1, 3, 0);
  return join([coloured(g, (x, y) => { const k = (Math.floor((x + 100) / 1.5) % 2 ? 0.96 : 1.04) * (0.82 + y * 0.02); return [0.5 * k, 0.53 * k, 0.5 * k]; }), coloured(door, () => [0.2, 0.22, 0.23])]);
}
/** Date palm: a leaning trunk with a crown of drooping fronds. */
function palm() {
  const trunk = new THREE.CylinderGeometry(0.22, 0.42, 7.4, 6); trunk.translate(0, 3.7, 0); const parts = [coloured(trunk, () => [0.62, 0.42, 0.42])];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.283 + (i % 2) * 0.2, up = i % 2 ? 1.1 : 0.2, v: number[] = [];
    const at = (r: number, y: number, w: number) => [[Math.cos(a) * r - Math.sin(a) * w, y, Math.sin(a) * r + Math.cos(a) * w], [Math.cos(a) * r + Math.sin(a) * w, y, Math.sin(a) * r - Math.cos(a) * w]];
    const rows = [at(0.1, 7.3, 0.2), at(1.7, 8 + up * 0.7, 0.62), at(3.3, 7.4 + up * 0.5, 0.5), at(4.4, 5.9 + up * 0.4, 0.08)];
    for (let k = 0; k < 3; k++) { const [p, q] = rows[k], [r, t] = rows[k + 1]; v.push(...p, ...r, ...q, ...q, ...r, ...t); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    const b = coloured(g, (x, _y, z) => { const k = 0.72 + Math.hypot(x, z) * 0.09; return [k, k, k]; }), n = b.getAttribute('normal');
    for (let q = 0; q < n.count; q++) n.setXYZ(q, Math.cos(a) * 0.35, 0.93, Math.sin(a) * 0.35);
    parts.push(b);
  }
  return join(parts);
}
function scrub() {
  const rng = makeRng(9), g = new THREE.IcosahedronGeometry(1.25, 1), p = g.getAttribute('position'), seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join(); if (!seen.has(k)) seen.set(k, 0.7 + rng() * 0.6); const f = seen.get(k)!; p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.62 + 0.9, p.getZ(i) * f); }
  return join([coloured(g, (_x, y) => { const v = 0.55 + y * 0.28; return [v, v, v]; })]);
}
/** Flat-roofed mud-brick house with a parapet. */
function mudHouse() {
  const wall: [number, number, number] = [0.74, 0.6, 0.43], parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, l: number, x: number, y: number, z: number, c: [number, number, number]) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); parts.push(coloured(g, () => c)); };
  add(9, 4.6, 10, 0, 2.3, 0, wall); add(8.2, 0.12, 9.2, 0, 4.64, 0, [0.6, 0.5, 0.37]);
  for (const s of [-1, 1]) { add(0.5, 0.8, 10, s * 4.25, 4.95, 0, wall); add(9, 0.8, 0.5, 0, 4.95, s * 4.75, wall); }
  add(4.4, 2.8, 4, -1.8, 6, 2.4, [0.7, 0.57, 0.41]); add(1.3, 2.4, 0.2, 1.4, 1.5, -5.02, [0.2, 0.15, 0.11]); for (const x of [-2.6, 3]) add(0.9, 0.9, 0.2, x, 2.9, -5.02, [0.16, 0.13, 0.1]);
  return join(parts);
}
/** A walled yard with a house in one corner. */
function compound() {
  const c: [number, number, number] = [0.72, 0.58, 0.42], parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, l: number, x: number, y: number, z: number, k: [number, number, number] = c) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); parts.push(coloured(g, () => k)); };
  for (const s of [-1, 1]) { add(0.8, 2.8, 24, s * 11, 1.4, 0); add(22, 2.8, 0.8, 0, 1.4, s * 12); }
  add(10, 5, 9, -5.4, 2.5, -6.8); add(9.2, 0.12, 8.2, -5.4, 5.05, -6.8, [0.6, 0.5, 0.37]); add(6, 3.6, 7, 7, 1.8, 7, [0.68, 0.55, 0.4]);
  return join(parts);
}
