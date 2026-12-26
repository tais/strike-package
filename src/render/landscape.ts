import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { World } from '../sim/world.ts';
import { Frame } from '../sim/route.ts';
import { clamp, makeRng, smooth } from '../sim/math.ts';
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
  ground: THREE.Material; water: THREE.Material; road: THREE.Material; apron: THREE.Material; runway: THREE.Material; leaf: THREE.Material; house: THREE.Material;
  plants: THREE.BufferGeometry[]; houses: THREE.BufferGeometry[];
}
/** After dark: lit windows, and the light that falls out of them. */
interface Lit { pane: THREE.Material; pool: THREE.Material; small: THREE.BufferGeometry; big: THREE.BufferGeometry; flat: THREE.BufferGeometry }
/** The two triangles of every cell; the same for all tiles. */
const GRID = (() => { const a = new Uint16Array(N * N * 6); let o = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = j * (N + 1) + i, q = p + N + 1; a.set([p, q, p + 1, p + 1, q, q + 1], o); o += 6; } return new THREE.BufferAttribute(a, 1); })();
const clock = T.uniform(0), kits = new Map<string, Kit>();
let grain: ReturnType<typeof makeNoiseTexture> | null = null, lamps: Lit | null = null, shared: { runway: THREE.Material } | null = null;

function kit(kind: 'green' | 'dry' | 'snow'): Kit {
  const have = kits.get(kind); if (have) return have;
  const { noise, waves } = (grain ??= makeNoiseTexture()), dry = kind === 'dry', snow = kind === 'snow';
  shared ??= { runway: matte({ map: runwayTexture(), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }) };
  const k: Kit = {
    ground: dry ? desertMaterial(noise, clock) : snow ? snowMaterial(noise, clock) : groundMaterial(noise, clock), water: waterMaterial(noise, waves, clock, snow ? 0x14323c : 0x2f7f7c), runway: shared.runway,
    road: matte({ color: dry ? 0x7d6d56 : snow ? 0x3b3d42 : 0x4b4a47, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    apron: matte({ map: apronTexture(), color: snow ? 0xaab4c4 : 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    leaf: matte({ vertexColors: true, side: dry ? THREE.DoubleSide : THREE.FrontSide }), house: matte({ vertexColors: true }),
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
    scrap(k.ground, false, ['bio', 3], true); scrap(k.water, false, ['depth', 1]); scrap(k.road, false); scrap(k.road, true); scrap(k.apron, true); scrap(k.runway, true);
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
    const most = dry ? 190 : 270;
    for (let i = 0; i < 800 && a.length + b.length < most; i++) {
      if (i % 90 === 89) yield;
      const x = tile.x + rng() * SIZE, z = tile.z + rng() * SIZE, roll = rng();
      const hill = t.hill(x, z), wood = t.wood(x, z), scrubby = dry ? 0.17 * (1 - hill * 0.8) : snow ? 0.12 * smooth(0, 0.3, hill) * (1 - smooth(0.6, 1, hill)) : hill > 0.3 ? 0.05 : 0.018;
      if (roll > Math.max(scrubby, smooth(0.12, 0.5, wood))) continue;
      const h = t.height(x, z); if (h < 2.8 || h > (dry ? 70 : snow ? 74 : 104) + rng() * 20) continue;
      if (this.roadDistance(x, z) < 9 || t.pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 1.15 + 5)) continue;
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
    const t = this.world.map.land, pos: number[] = [], nor: number[] = [], idx: number[] = [], across = [-4.4, -1.5, 1.5, 4.4];
    const near = (x: number, z: number, m: number) => x > tile.x - m && x < tile.x + SIZE + m && z > tile.z - m && z < tile.z + SIZE + m;
    for (const r of this.world.map.roads) {
      let prev = -1;
      for (let i = 0; i < r.length - 1; i++) {
        const [ax, az] = r[i], [bx, bz] = r[i + 1];
        if (!near(ax, az, 60) && !near(bx, bz, 60)) { prev = -1; continue; }
        const l = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.round(l / 7)), nx = -(bz - az) / l, nz = (bx - ax) / l;
        for (let j = 0; j <= steps; j++) {
          const x = ax + ((bx - ax) * j) / steps, z = az + ((bz - az) * j) / steps;
          if (!near(x, z, 8) || t.height(x, z) < 1.5) { prev = -1; continue; }
          const o = pos.length / 3;
          for (const a of across) { const px = x + nx * a, pz = z + nz * a; pos.push(px, t.height(px, pz) + 0.35, pz); nor.push(0, 1, 0); }
          if (prev >= 0) for (let q = 0; q < 3; q++) idx.push(prev + q, prev + q + 1, o + q, prev + q + 1, o + q + 1, o + q);
          prev = o;
        }
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, this.kit.road); m.receiveShadow = true; tile.group.add(m); tile.own.push(g);
  }

  private sites(tile: Tile) {
    const t = this.world.map.land, air = this.world.map.airfield, here = (x: number, z: number) => x >= tile.x && x < tile.x + SIZE && z >= tile.z && z < tile.z + SIZE;
    const quad = (w: number, l: number, x: number, y: number, z: number, mat: THREE.Material, rot: number) => {
      const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); g.rotateY(rot); g.translate(x, y, z); tile.own.push(g);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; tile.group.add(m);
    };
    for (const p of t.pads) if (here(p.x, p.z) && !(air && p.r === 58)) quad(p.r * 2.7, p.r * 2.7, p.x, p.h + 0.22, p.z, this.kit.apron, p.x * 7);
    if (air && here(air.x, air.z)) {
      const h = t.height(air.x, air.z), c = Math.cos(air.h), q = Math.sin(air.h);
      // Offsets to the right of the runway and along it.
      const lay = (w: number, l: number, side: number, along: number, up: number, mat: THREE.Material, rot = 0) => quad(w, l, air.x + c * side + q * along, h + up, air.z + q * side - c * along, mat, rot - air.h);
      const half = air.length / 2;
      lay(30, air.length + 10, 0, 0, 0.2, this.kit.runway);
      lay(34, 130, -38, 185 - half, 0.16, this.kit.road); lay(14, 60, -20, 130 - half, 0.17, this.kit.road, Math.PI / 2 - 0.0001);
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
  c = c.mul(n3.b.mul(0.35).add(0.83));

  // Farmland: strips of crop with hedges between them.
  const a = 0.33, q0 = T.vec2(xz.x.mul(Math.cos(a)).sub(xz.y.mul(Math.sin(a))), xz.x.mul(Math.sin(a)).add(xz.y.mul(Math.cos(a)))).add(n2.rg.mul(16));
  const row = T.floor(q0.y.div(46)), qx = q0.x.add(hash(T.vec2(row, 3.7)).mul(90)), cellX = T.floor(qx.div(78));
  const id = hash(T.vec2(cellX, row)), id2 = hash(T.vec2(cellX.add(9.2), row.mul(1.7)));
  let crop = T.mix(col(0x6f7a34), col(0xa8914e), T.step(0.3, id));
  crop = T.mix(crop, col(0x6a5238), T.step(0.56, id)); crop = T.mix(crop, col(0x4c6229), T.step(0.74, id)); crop = T.mix(crop, col(0xb9a465), T.step(0.9, id));
  const along = T.mix(q0.y, qx, T.step(0.5, id2));
  crop = crop.mul(T.sin(along.mul(1.55)).mul(0.055).add(1)).mul(n1.g.mul(0.3).add(0.84)).mul(n3.r.mul(0.16).add(0.92));
  const fx = T.fract(qx.div(78)), fy = T.fract(q0.y.div(46));
  const ed = T.min(T.min(fx, fx.oneMinus()).mul(78), T.min(fy, fy.oneMinus()).mul(46));
  crop = T.mix(col(0x3c4825).mul(n3.r.mul(0.7).add(0.6)), crop, T.smoothstep(1.0, 3.0, ed.add(n3.g.mul(1.4))));
  c = T.mix(c, crop, T.smoothstep(0.35, 0.62, bio.x));

  // Woods floor, hills, rock on steep faces, sand by the water.
  c = T.mix(c, col(0x39421f).mul(n1.r.mul(0.5).add(0.7)), T.smoothstep(0.15, 0.5, bio.y).mul(0.75));
  c = T.mix(c, T.mix(col(0x59592f), col(0x766b46), n1.g).mul(n3.r.mul(0.4).add(0.78)), bio.z.mul(0.75));
  const slope = T.normalWorldGeometry.y.oneMinus();
  const strata = T.sin(wp.y.mul(0.55).add(n1.g.mul(9))).mul(0.07).add(1);
  const rock = T.mix(col(0x6b6558), col(0x958a75), n1.r.mul(0.6).add(n2.r.mul(0.4))).mul(n3.r.mul(0.3).add(0.8)).mul(strata);
  c = T.mix(c, rock, T.smoothstep(0.2, 0.42, slope.add(n1.r.sub(0.5).mul(0.34))).mul(T.smoothstep(6, 24, wp.y)));
  const sand = T.mix(col(0xb8a47c), col(0xa08a62), n1.r);
  c = T.mix(c, sand, T.smoothstep(3.0, 1.7, wp.y.add(n1.r.sub(0.5).mul(1.6))));
  c = T.mix(c, sand.mul(0.55), T.smoothstep(0.9, 0.1, wp.y));

  // Drifting cloud shadows.
  const cs = T.texture(noise, xz.mul(1 / 900).add(T.vec2(time.mul(0.0035), time.mul(0.0012)))).a;
  c = c.mul(T.mix(1, 0.62, T.smoothstep(0.56, 0.72, cs)));
  m.colorNode = c;
  m.normalNode = T.bumpMap(n3.r.mul(0.35).add(n1.r.mul(1.7)), T.float(1.5));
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
  c = c.mul(n3.b.mul(0.34).add(0.83));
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

function waterMaterial(noise: THREE.Texture, waves: THREE.Texture, time: any, shallow: number): THREE.Material {
  const xz = T.positionWorld.xz, depth = T.attribute('depth', 'float');
  const w1 = T.texture(waves, xz.mul(1 / 62).add(T.vec2(time.mul(0.012), time.mul(0.019)))).xyz.sub(0.5);
  const w2s = T.texture(waves, xz.mul(1 / 23).add(T.vec2(time.mul(-0.026), time.mul(0.017)))), w2 = w2s.xyz.sub(0.5);
  // One slow, wide pattern does three jobs: cloud shadow, the tint of the deep, and bending the rows of whitecaps.
  const wide = T.texture(noise, xz.mul(1 / 900).add(T.vec2(time.mul(0.0035), time.mul(0.0012))));
  const w3 = T.texture(waves, xz.mul(1 / 210).add(T.vec2(time.mul(0.004), time.mul(-0.005)))).xyz.sub(0.5);
  const slope = w1.xy.mul(0.9).add(w2.xy.mul(0.6)).add(w3.xy.mul(0.8));
  const nrm = T.normalize(T.vec3(slope.x.mul(0.62), 1, slope.y.mul(0.62)));
  const col = (hex: number) => T.vec3(...new THREE.Color(hex).toArray());
  const big = wide.g;
  let c = T.mix(col(0x0b2c3a), col(0x123f4c), big);
  c = T.mix(c, col(shallow), T.smoothstep(-9, -1.5, depth).mul(0.8));
  const fo = T.texture(noise, xz.mul(1 / 30).add(T.vec2(time.mul(0.01), time.mul(-0.014)))).r;
  const surf = T.smoothstep(-2.3, -0.35, depth.add(T.sin(time.mul(0.9).add(big.mul(20))).mul(0.35))).mul(T.smoothstep(0.34, 0.85, fo.add(T.smoothstep(-1.1, -0.2, depth).mul(0.4))));
  // Sparse whitecaps. The lookup is bent by a slower pattern so rows never line up.
  const bend = wide.rg.sub(0.5).mul(300);
  const q = xz.add(bend);
  const ca = T.texture(noise, T.vec2(q.x.mul(0.94).add(q.y.mul(0.34)).mul(1 / 71), q.y.mul(0.94).sub(q.x.mul(0.34)).mul(1 / 29)).add(T.vec2(time.mul(0.005), time.mul(0.018)))).r;
  const cb = w2s.a.sub(0.24);
  const caps = T.smoothstep(0.86, 1.05, ca.mul(0.8).add(cb.mul(0.28))).mul(0.36);
  const foam = T.clamp(surf.mul(0.9).add(caps), 0, 1);
  const cs = wide.a;
  const m = wet({ metalness: 0, transparent: true }, T.mix(T.float(0.16), T.float(0.85), foam)); m.normalNode = T.transformNormalToView(nrm);
  m.colorNode = T.mix(c, col(0xe8eeee), foam).mul(T.mix(1, 0.7, T.smoothstep(0.56, 0.72, cs)));
  m.opacityNode = T.clamp(T.smoothstep(0.35, -3.2, depth).mul(0.5).add(T.smoothstep(0.2, -0.4, depth).mul(0.5)).add(foam.mul(0.3)), 0, 1);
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
function broadleaf() {
  const rng = makeRng(5), blobs: THREE.BufferGeometry[] = [];
  for (const [x, y, z, r] of [[0, 5.2, 0, 3.5], [1.9, 4.2, 0.9, 2.3], [-1.7, 4.4, -1.1, 2.4]]) {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.getAttribute('position'), seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join();
      if (!seen.has(k)) seen.set(k, 0.8 + rng() * 0.42); const f = seen.get(k)!;
      p.setXYZ(i, p.getX(i) * f + x, p.getY(i) * f * 0.86 + y, p.getZ(i) * f + z);
    }
    const b = coloured(g, (_x, yy) => { const v = 0.46 + clamp((yy - 2) / 7, 0, 1) * 0.66; return [v, v, v]; });
    // Round normals, so the crown shades like foliage instead of a cut gem.
    const q = b.getAttribute('position'), n = b.getAttribute('normal');
    for (let i = 0; i < q.count; i++) { const nx = q.getX(i) - x * 0.6, ny = (q.getY(i) - 3.2) * 1.1, nz = q.getZ(i) - z * 0.6, l = Math.hypot(nx, ny, nz); n.setXYZ(i, nx / l, ny / l, nz / l); }
    blobs.push(b);
  }
  return join(blobs);
}
function conifer() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [y, r, h] of [[3.2, 2.9, 4.6], [5.9, 2.2, 4.2], [8.4, 1.4, 3.8]]) {
    const g = new THREE.ConeGeometry(r, h, 8, 1, true); g.rotateY(y); g.translate(0, y, 0);
    const b = coloured(g, (x, _y, z) => { const v = 0.55 + Math.hypot(x, z) * 0.16; return [v, v, v]; });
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
