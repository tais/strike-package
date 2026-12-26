import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { EnemyKind } from '../sim/data.ts';
import type { Bomb, Entity, Missile, SimEvent, World } from '../sim/world.ts';
import { clamp, damp } from '../sim/math.ts';
import { makeSky } from './env.ts';
import { lampsReady, setLamp, setSky, useSun } from './light.ts';
import { Landscape } from './landscape.ts';
import { LOOKS, type Look } from './looks.ts';
import { Particles, type P } from './particles.ts';
import { canvasTexture, release } from './models/kit.ts';
import { makePlayerJet, type PlayerJet } from './models/jets.ts';
import { FLANKER_NOZZLES, makeMunition, type UnitModel } from './models/enemies.ts';
import { JET_SCALE, makeUnit } from './models/index.ts';
import { makeTanker } from './models/tanker.ts';
import { HOT, Pod } from './pod.ts';
import { BACKFIRE_NOZZLES } from './models/bombers.ts';
import { Debris } from './debris.ts';

const T = TSLns as any;
const SHARP = 'strike-package-sharpness';
const TILT = (51 * Math.PI) / 180, DIST = 276;
const V = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface UnitView { e: Entity; u: UnitModel; smoke: number; aim: number; wrecked: boolean }

/** Draws the world. Reads the simulation, never changes it. */
export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly camera = new THREE.PerspectiveCamera(40, 1, 20, 1600);
  readonly scene = new THREE.Scene();
  readonly particles = new Particles();
  readonly pod = new Pod();
  private debris = new Debris();
  /** Bending of the air: along the exhaust, and at the edge of a big blast. Screen positions, 0 to 1. */
  private air = { a: T.uniform(new THREE.Vector2()), b: T.uniform(new THREE.Vector2()), hot: T.uniform(0), time: T.uniform(0), ring: T.uniform(new THREE.Vector4(0, 0, 0, 0)), aspect: T.uniform(1.6) };
  private ring = { at: new THREE.Vector3(), age: 9, size: 1 };
  /** Where each wingtip has been, for the vortex it leaves. */
  private trails: number[][][] = [[], []]; private sheets: THREE.Mesh[] = []; private mist: THREE.MeshBasicNodeMaterial | null = null;
  private pipeline!: THREE.RenderPipeline;
  private sun = new THREE.DirectionalLight(0xffe9cb, 3.5);
  /** Holds everything that moves, in the jet's own axes. It turns over the map as the route bends. */
  private rig = new THREE.Group();
  private fog = { near: T.uniform(404), far: T.uniform(1294), color: T.uniform(new THREE.Color(0xb7c0c2)) };
  private decoys: THREE.Object3D[] = []; private lean = 0;
  private jet: PlayerJet | null = null;
  private land: Landscape | null = null;
  private world: World | null = null;
  private units = new Map<number, UnitView>();
  private shots = new Map<number, THREE.Mesh>();
  private tankers = new Map<number, THREE.Group>();
  private look: Look = LOOKS.day;
  private grade = { saturation: T.uniform(1.14), haze: T.uniform(0.8) }; private glow: any;
  /** Short-lived light: explosions, and flares that burn a little longer. */
  private flashes: { l: THREE.PointLight; v: number; fade: number }[] = [];
  /** Light thrown by the jet's own afterburner. */
  private flame = new THREE.PointLight(0xffa866, 0, 190, 1.5);
  private decals: THREE.Mesh[] = []; private decalNext = 0;
  private clouds: P[] = [];
  private cloudAt = -900;
  private ease = 0; private swing = 0;
  private camX = 0; private camY = 60; private shake = 0; private boost = 0;
  /** Frame time: smoothed, the best this screen does, and for how long the current sharpness has been fine. */
  private slow = 0.016; private best = 1; private frames = 0; private easy = 0; private ratio = 0; private tried = false;
  /** Seconds since the jet was lost, for the falling wreck's smoke. */
  private wreckT = 0;

  constructor(canvas: HTMLCanvasElement, forceWebGL = false) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  async init() {
    await this.renderer.init();
    const { scene } = this;
    useSun(this.sun);
    scene.background = new THREE.Color(0xa9b7bf);
    scene.fogNode = T.fog(this.fog.color, T.rangeFogFactor(this.fog.near, this.fog.far).mul(this.grade.haze));
    this.sun.castShadow = true;
    const sc = this.sun.shadow; sc.mapSize.set(2048, 2048); sc.bias = -0.0011; sc.normalBias = 0.9;
    Object.assign(sc.camera, { left: -400, right: 400, top: 400, bottom: -400, near: 10, far: 1300 });
    scene.add(this.rig, this.sun, this.sun.target, this.particles.group, this.debris.group);
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffa54a, 0, 170, 1.6); scene.add(l); this.flashes.push({ l, v: 0, fade: 4.5 }); }
    this.rig.add(this.flame);
    const scorch = new THREE.MeshBasicNodeMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    for (let i = 0; i < 36; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), scorch); m.visible = false; scene.add(m); this.decals.push(m); }

    this.pipeline = new THREE.RenderPipeline(this.renderer);
    const pass = (this.pass = T.pass(scene, this.camera)), raw = pass.getTextureNode('output'), col = raw.sample(this.bend());
    const glow = (this.glow = bloom(raw, 0.42, 0.5, 1.0) as any);
    const uv = T.screenUV, d = uv.sub(0.5).length();
    const lit = col.add(glow).mul(T.smoothstep(0.95, 0.32, d).mul(0.3).add(0.72));
    this.pipeline.outputNode = T.vec4(this.pod.output(T.saturation(lit.rgb, this.grade.saturation).mul(1.04)), 1);
  }

  /** Screen position nudged by hot air behind the engines and by the front of a blast. */
  private bend() {
    const { a, b, hot, time, ring, aspect } = this.air, uv = T.uv(), k = T.vec2(aspect, 1), p = uv.mul(k), A = a.mul(k), D = b.mul(k).sub(A);
    const h = T.clamp(T.dot(p.sub(A), D).div(T.max(T.dot(D, D), 1e-5)), 0, 1), d = p.sub(A).sub(D.mul(h)).length();
    const m = T.smoothstep(h.mul(0.016).add(0.012), 0, d).mul(h.oneMinus()).mul(T.smoothstep(0.05, 0.4, h)).mul(hot);
    const n = (sx: number, sy: number, st: number) => T.sin(p.x.mul(sx).add(p.y.mul(sy)).add(time.mul(st))), wob = T.vec2(n(173, 389, -47).add(n(-311, 227, -31)).add(n(521, -143, 39)), n(431, 97, 29).add(n(-127, 353, -43)).add(n(89, -499, 35))).mul(0.5);
    const c = p.sub(ring.xy.mul(k)), r = c.length(), w = T.smoothstep(0.03, 0, r.sub(ring.z).abs()).mul(ring.w);
    return uv.add(wob.mul(m).mul(0.0013)).sub(c.div(T.max(r, 1e-4)).div(k).mul(w).mul(0.016));
  }

  get backend() { return (this.renderer.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'; }

  load(world: World) {
    this.unload();
    this.world = world; this.particles.frame = world.frame; this.lean = this.ease = this.swing = 0;
    const L = (this.look = LOOKS[world.mission.look]); this.fog.color.value.set(L.fog); (this.scene.background as THREE.Color).set(L.back);
    const sky = makeSky(this.renderer, L.sky); this.scene.environment = sky.env; this.scene.environmentIntensity = L.skyPower; setSky(sky.terms, L.skyPower, sky.flat); this.sun.color.set(L.sunColor); this.sun.intensity = L.sunPower;
    this.renderer.toneMappingExposure = L.exposure; this.grade.saturation.value = L.saturation; this.grade.haze.value = L.haze; this.glow.strength.value = L.bloom; this.glow.threshold.value = L.bloomFrom;
    this.particles.air = L.air; for (const f of this.flashes) { f.v = 0; f.l.distance = 170 + 190 * L.dark; }
    this.pod.reset(L.gain, L.exposure);
    this.land = new Landscape(world, L.dark); this.scene.add(this.land.group);
    this.land.update(0, 0, true);
    this.camX = 0; this.camY = world.player.y; this.shake = this.boost = this.wreckT = 0; this.cloudAt = -300; this.clouds.length = 0;
    this.jet?.root.removeFromParent();
    const kind = [world.jetId, world.loadout.id, ...world.extras].join('/'); let j = this.jets.get(kind);
    if (!j) { const jet = makePlayerJet(world.jetId, world.loadout.id, world.extras); jet.root.scale.setScalar(JET_SCALE); this.jets.set(kind, (j = { jet, sheets: this.dressWings(jet) })); }
    this.jet = j.jet; this.sheets = j.sheets; this.rig.add(this.jet.root);
    this.debris.ground = (x, z) => world.map.land.height(x, z); this.trails = [[], []]; this.ring.age = 9;
    this.decoys.forEach(release); this.decoys = Array.from({ length: world.fx.decoys ? 1 : 0 }, () => { const d = makeMunition('decoy'); d.scale.setScalar(2.4); this.rig.add(d); return d; });
    this.place();
  }

  /**
   * Get the graphics card ready for everything this mission can show. It prepares a program the first
   * time it meets a new kind of thing, and that would otherwise be a hitch in the middle of the fight.
   * The page stays alive meanwhile, and the programs are made side by side.
   */
  async ready() {
    const put = this.lay(this.world!);
    const all = (async () => { await this.pass.compileAsync(this.renderer); await this.pod.compile(this.renderer, this.scene, this.camera); })();
    // Should a driver never answer, take off anyway.
    try { await Promise.race([all, new Promise((go) => setTimeout(go, 12000))]); } catch (e) { console.warn(e); }
    this.show(put);
  }
  /** The same in one go, for the tests. */
  warm() { this.show(this.lay(this.world!)); }
  private show(put: () => void) { this.pod.warm(this.renderer, this.scene, this.sun, this.camera); this.pipeline.render(); put(); }

  /** Bury one of everything under the ground, in view of the camera. Returns what clears it away again. */
  private lay(w: World): () => void {
    const m = w.mission, kinds = new Set<EnemyKind>(['flanker']), box = new THREE.Group(), add = (o: THREE.Object3D, hot = true) => { o.traverse((q) => { if (hot) q.layers.enable(HOT); q.frustumCulled = false; }); box.add(o); };
    for (const s of m.spawns) kinds.add(s.kind); for (const s of m.scramble) kinds.add(s.kind); for (const s of m.interceptors) kinds.add(s.kind);
    for (const v of m.waves ?? []) for (const u of v.units) kinds.add(u.kind); for (const r of m.raids ?? []) { for (const b of r.bombers) kinds.add(b.kind); kinds.add('asm'); }
    for (const k of kinds) if (!this.warmed.has(k)) { this.warmed.add(k); add(makeUnit(k).root); }
    if (!this.warmed.has('rest')) { this.warmed.add('rest'); for (const k of ['aim120', 'agm65', 'gbu31', 'gbu39', 'agm88', 'sam', 'decoy']) add(makeMunition(k)); add(makeTanker(JET_SCALE)); add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), wreckMaterial())); }
    const scraps = `${m.look} ground`; if (!this.warmed.has(scraps)) { this.warmed.add(scraps); for (const o of this.land!.samples()) add(o, false); }
    const p = w.player; this.update(0.0001, true); const look = V.set(this.camX, 0, -(w.anchor + 42)); box.position.set(look.x, w.terrain.surface(look.x, -look.z) - 190, look.z); this.rig.add(box);
    const shown: THREE.Object3D[] = [], parts: THREE.Object3D[] = []; this.jet!.root.traverse((o) => parts.push(o)); for (const o of [...this.decals.slice(0, 1), ...parts, ...this.debris.idle()]) if (!o.visible) { o.visible = true; shown.push(o); }
    this.particles.add({ x: p.x, y: -200, z: p.z, life: 0.01, size: 1, r: 0, g: 0, b: 0, a: 0.02, add: true }); this.particles.add({ x: p.x, y: -200, z: p.z, life: 0.01, size: 1, r: 0, g: 0, b: 0, a: 0.02 }); this.particles.update(0.002, this.camera);
    box.updateMatrixWorld(true);
    // Taken away but not released: its programs stay ready for the whole session.
    return () => { box.removeFromParent(); for (const o of shown) o.visible = false; this.particles.clear(); };
  }
  private warmed = new Set<string>(); private pass: any;

  /** A sheet of vapour over each wing, faded in when the jet pulls hard. */
  private jets = new Map<string, { jet: PlayerJet; sheets: THREE.Mesh[] }>();
  private dressWings(j: PlayerJet) {
    const out: THREE.Mesh[] = [], m = (this.mist ??= new THREE.MeshBasicNodeMaterial({ map: vapourTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, opacity: 0 }));
    for (const s of [-1, 1]) for (const [y, k] of [[0.55, 1], [0.95, 0.8]]) { const span = (j.wing[1] - j.wing[0]) * 1.2 + 0.6, q = new THREE.Mesh(new THREE.PlaneGeometry(span, span * 1.1).rotateX(-Math.PI / 2), m); q.position.set(s * (j.wing[0] + span / 2 - 0.5), y, j.tip[2] - 0.6 + (1 - k)); q.scale.set(s * k, 1, k); q.visible = false; j.root.add(q); out.push(q); }
    return out;
  }

  /** Puts the jet's axes where they belong on the map. */
  private place() {
    const f = this.world!.frame;
    this.rig.position.set(f.x - f.q * f.s, 0, f.z + f.c * f.s); this.rig.rotation.y = -f.h; this.rig.updateMatrixWorld();
  }

  private unload() {
    if (this.land) { this.scene.remove(this.land.group); this.land.dispose(); this.land = null; }
    for (const u of this.units.values()) release(u.u.root);
    for (const s of this.shots.values()) release(s);
    for (const t of this.tankers.values()) release(t);
    this.units.clear(); this.shots.clear(); this.tankers.clear(); this.particles.clear();
    this.decals.forEach((d) => (d.visible = false)); this.debris.clear();
  }

  resize(w: number, h: number) {
    const top = Math.min(window.devicePixelRatio || 1, 2);
    // Start where the last flight on this screen ended up, so the first seconds do not stutter.
    if (!this.ratio) { let last = 0; try { last = Number(localStorage.getItem(SHARP)) || 0; } catch { /* not saved */ } this.ratio = last ? Math.max(0.75, last) : Math.min(top, 1.6); }
    this.ratio = Math.min(this.ratio, top);
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.air.aspect.value = w / h;
    this.camera.updateProjectionMatrix();
  }
  /** Give up some sharpness when frames come late, and try for more when there has been time to spare. */
  private pace(dt: number) {
    if (document.hidden || dt > 0.055) return;
    this.slow = this.slow * 0.97 + dt * 0.03; if (dt < this.best) this.best += (dt - this.best) * 0.2;
    if (++this.frames < 120) return;
    // Late means under 54 a second, on a screen that has shown it can do better.
    const late = this.slow > 1 / 54 && this.slow > this.best * 1.12, top = Math.min(window.devicePixelRatio || 1, 2);
    if (late && this.ratio > 0.75) { if (this.easy < 0) this.tried = true; this.sharpen(Math.max(0.75, this.ratio * 0.84)); }
    else if (!late && this.slow < 1 / 57 && this.ratio < top && !this.tried && (this.easy += dt) > 25) { this.sharpen(Math.min(top, this.ratio / 0.84)); this.easy = -12; }
  }
  private sharpen(to: number) { this.ratio = to; this.frames = 0; this.slow = Math.min(this.slow, 0.016); this.easy = 0; this.renderer.setPixelRatio(to); try { localStorage.setItem(SHARP, to.toFixed(2)); } catch { /* not saved */ } }

  // ------------------------------------------------------------------ frame

  update(dt: number, paused = false) {
    const w = this.world; if (!w || !this.land) return;
    const p = w.player, t = w.time;
    if (!paused) this.pace(dt);
    this.land.update(w.anchor, t);

    // Camera: chase from above and behind, easing sideways with the jet.
    const wide = clamp(1.55 / this.camera.aspect, 1, 1.75);
    this.camX = damp(this.camX, p.x * 0.8, 0.22, dt);
    this.camY = damp(this.camY, p.y * 0.72 + 17, 0.4, dt);
    this.boost = damp(this.boost, p.burn, 0.5, dt);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const sh = this.shake * this.shake * 5, D = (DIST + this.boost * 16) * wide;
    const cz = -(w.anchor + 42), f = w.frame; this.place();
    // Out of the jet's axes and onto the map, leaning a little into a bend.
    const put = (v: THREE.Vector3, x: number, y: number, z: number) => v.set(f.mapX(x, z), y, f.mapZ(x, z));
    this.lean = damp(this.lean, clamp(w.turning * 0.42, -0.1, 0.1), 0.7, dt);
    // The view starts and stops turning gently: at the edge of a bend it trails the jet by a degree or two and then catches up.
    if (!paused) { this.ease = damp(this.ease, w.turning, 0.5, dt); this.swing = damp(this.swing + (this.ease - w.turning) * dt, 0, 1.1, dt); }
    const back = Math.cos(TILT) * D;
    put(this.camera.position, this.camX - Math.sin(this.swing) * back + rnd(-sh, sh), this.camY + Math.sin(TILT) * D + rnd(-sh, sh), cz + Math.cos(this.swing) * back);
    this.camera.lookAt(put(V, this.camX + rnd(-sh, sh) * 0.3, this.camY, cz)); this.camera.rotateZ(-this.lean);
    this.camera.updateMatrixWorld();
    this.fog.near.value = 404 + (D - DIST) * 1.1; this.fog.far.value = 1294 + (D - DIST) * 1.1;
    const snap = 6; put(V, this.camX, 0, cz - 72); const sx = Math.round(V.x / snap) * snap, sz = Math.round(V.z / snap) * snap;
    const S = this.look.sun; this.sun.target.position.set(sx, 20, sz); this.sun.position.set(sx + S.x * 620, 20 + S.y * 620, sz + S.z * 620);

    this.fires.length = 0;
    this.drawPlayer(dt, t);
    this.syncUnits(dt, t); this.debris.update(paused ? 0 : dt, this.particles);
    this.syncShots();
    this.syncTankers(t);
    this.drawBullets();
    this.drawClouds(dt, w.anchor);
    for (const f of this.flashes) {
      f.v = Math.max(0, f.v - dt * f.fade); f.l.intensity = f.v * f.v * 2600; const q = f.v * f.v * 0.9;
      // A light with nothing to do shows the biggest fire nearby.
      if (f.v < 0.05) { const fire = this.fires.shift(); if (fire) { f.l.color.setRGB(1, 0.44, 0.13); f.l.position.set(fire[0], fire[1], fire[2]); f.l.intensity = fire[3]; } }
      if (f.v > 0.03) this.particles.lamps.push([f.l.position.x, f.l.position.y, f.l.position.z, 70 + 90 * this.look.dark, f.l.color.r * q, f.l.color.g * q, f.l.color.b * q]);
    }
    this.flashes.forEach((q, i) => setLamp(i, q.l.position.x, q.l.position.y, q.l.position.z, q.l.distance, q.l.color, q.l.intensity));
    { const q = this.flame, x = q.position.x, z = q.position.z; setLamp(3, f.mapX(x, z), q.position.y, f.mapZ(x, z), q.distance, q.color, q.intensity * 1.4); } lampsReady();
    this.particles.update(paused ? 0 : dt, this.camera);
    this.pod.update(w, paused ? 0 : dt);
    // Blast front: a ring of bent air that runs outward and fades.
    const R = this.ring; R.age += paused ? 0 : dt; this.air.time.value = t % 100;
    if (R.age < 0.55) { V.copy(R.at).project(this.camera); this.air.ring.value.set(V.x * 0.5 + 0.5, 0.5 - V.y * 0.5, R.age * 0.62 * R.size, (1 - R.age / 0.55) * R.size); } else this.air.ring.value.w = 0;
  }
  render() { this.pod.render(this.renderer, this.scene, this.sun, this.jet?.root); this.pipeline.render(); }

  private drawPlayer(dt: number, t: number) {
    const w = this.world!, p = w.player, j = this.jet!, P = this.particles;
    j.root.position.set(p.x, p.y, p.z);
    j.root.rotation.set(p.pitch, -p.yaw, -p.roll, 'YXZ');
    j.setBay(p.bay); j.setBurner(p.burn, t);
    const seen: Record<string, number> = {};
    for (const h of j.hung) { const n = (seen[h.kind] = (seen[h.kind] ?? 0) + 1); h.mesh.visible = n <= w.externalLeft(h.kind); }
    this.flame.intensity = 0; this.air.hot.value = 0;
    if (!p.alive) {
      this.wreckT += dt;
      if (p.y > p.ground + 2) { for (let i = 0; i < 2; i++) this.smokePuff(p.x, p.y, p.z, 5, 14, 0.12, 0.85, 2.4); P.add({ x: p.x, y: p.y, z: p.z, life: 0.4, size: 7, r: 5, g: 2, b: 0.6, a: 0.9, add: true, tile: 2 }); }
      else j.root.visible = false;
      return;
    }
    j.root.updateMatrix();
    for (const d of this.decoys) {
      d.visible = p.decoys > 0 && w.threat >= 2;
      if (d.visible) { const sway = Math.sin(t * 2.1) * 1.6, x = p.x - p.vx * 0.16 + sway, y = p.y - 3.4, z = p.z + 40; d.position.set(x, y, z); d.rotation.set(0, 0, 0); P.streak(p.x, p.y - 1, p.z + 9, x, y, z - 2, 0.1, 0.5, 0.52, 0.5, 0.8); }
    }
    // Exhaust: heat haze when dry, a long flame with shock diamonds when lit.
    const back = V.set(0, 0, 1).applyQuaternion(j.root.quaternion).clone();
    const nozzles = j.nozzles.map((n) => ({ at: new THREE.Vector3(...n.at).applyMatrix4(j.root.matrix), r: n.r / 0.5 })), noz = nozzles[0].at;
    // Where the hot air trails, on the screen.
    { const L = 30 + 26 * p.burn, g = w.frame, put = (x: number, y: number, z: number) => V.set(g.mapX(x, z), y, g.mapZ(x, z)).project(this.camera); let v = put(noz.x * 0.5 + nozzles[nozzles.length - 1].at.x * 0.5, noz.y, noz.z + 2); this.air.a.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5); v = put(noz.x + back.x * L, noz.y + back.y * L, noz.z + back.z * L); this.air.b.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5); this.air.hot.value = 0.55 + 0.75 * p.burn; }
    const f = w.jet.afterburning ? p.burn : 0;
    if (f > 0.04) { this.flame.position.set(noz.x + back.x * 12, noz.y + back.y * 12, noz.z + back.z * 12); this.flame.intensity = f * 900 * (0.9 + Math.random() * 0.2) * (0.35 + 0.65 * this.look.dark); P.lamp(noz.x, noz.y, noz.z + 10, 60, 0.5 * f, 0.3 * f, 0.16 * f); }
    if (f > 0.04) for (const { at: q0, r } of nozzles) {
      const L = 27 * f * (w.extras.includes('engine') ? 1.2 : 1) * (0.88 + Math.random() * 0.24) * (nozzles.length > 1 ? 0.92 : 1);
      P.streak(q0.x, q0.y, q0.z, q0.x + back.x * L, q0.y + back.y * L, q0.z + back.z * L, 1.7 * f * r, 2.6, 1.0, 0.42, 0.85);
      P.streak(q0.x, q0.y, q0.z, q0.x + back.x * L * 0.55, q0.y + back.y * L * 0.55, q0.z + back.z * L * 0.55, 0.95 * f * r, 3.6, 2.6, 2.4, 1);
      for (let i = 0; i < 5; i++) { const q = 2.4 + i * 3.5 * f, k = (1 - i / 5.5) * f; P.streak(q0.x + back.x * (q - 1.2), q0.y + back.y * (q - 1.2), q0.z + back.z * (q - 1.2), q0.x + back.x * (q + 1.2), q0.y + back.y * (q + 1.2), q0.z + back.z * (q + 1.2), r, 4.2 * k, 3.0 * k, 3.4 * k, 1); }
    }
    // Vapour off the wings in a hard turn, and vortices from the tips.
    const pull = clamp((p.g - 3.2) / 4, 0, 1);
    const [aR, aG, aB] = this.look.air, sheet = pull * pull * (0.42 + 0.2 * Math.random()); this.sheets.forEach((q) => { q.visible = sheet > 0.03; const m = q.material as THREE.MeshBasicNodeMaterial; m.opacity = sheet; m.color.setRGB(aR, aG, aB); });
    if (pull > 0.4) for (const s of [-1, 1]) if (Math.random() < pull * 0.7) { const q = V.set(s * rnd(j.wing[0], j.wing[1]), 0.7, j.tip[2] + rnd(0, 1.6)).applyMatrix4(j.root.matrix); P.add({ x: q.x, y: q.y, z: q.z, vz: p.vz * 0.55, vx: p.vx * 0.55, life: 0.2, size: 2.4, grow: 3, r: 1, g: 1, b: 1, a: 0.24 * pull }); }
    // Vortices: a thin white line from each tip that hangs in the air and spreads.
    this.trails.forEach((list, i) => {
      const s = i ? 1 : -1, tip = V.set(s * j.tip[0], j.tip[1], j.tip[2]).applyMatrix4(j.root.matrix), fr = w.frame;
      for (const q of list) q[3] -= dt * 1.5; while (list.length && list[0][3] <= 0) list.shift();
      list.push([fr.mapX(tip.x, tip.z), tip.y, fr.mapZ(tip.x, tip.z), clamp(0.12 + pull * 1.1, 0, 1), pull]); if (list.length > 90) list.shift();
      for (let n = 1; n < list.length; n++) { const a = list[n - 1], b = list[n], va = a[3] * a[4], vb = b[3] * b[4]; if (va + vb > 0.02) P.ribbon(a[0], a[1], a[2], b[0], b[1], b[2], 0.45 + (1 - a[3]) * 1.3, 0.45 + (1 - b[3]) * 1.3, 0.96 * aR, 0.98 * aG, aB, va * 0.75, vb * 0.75); }
    });
    const hurt = p.hull / w.jet.hull; if (hurt < 0.62) { const k = 1 - hurt / 0.62; if (Math.random() < 0.35 + k) this.smokePuff(noz.x, noz.y, noz.z, 1.6, 5 + k * 5, 0.24 - k * 0.12, 0.3 + k * 0.4, 1.5); }
  }

  private syncUnits(dt: number, t: number) {
    const w = this.world!, live = new Set<number>(), marker = w.entities.find((e) => e.friend && !e.dead)?.id ?? -1;
    for (const e of w.entities) {
      live.add(e.id);
      let v = this.units.get(e.id);
      if (!v) { v = { e, u: makeUnit(e.kind), smoke: 0, aim: 0, wrecked: false }; this.units.set(e.id, v); this.rig.add(v.u.root); v.u.root.traverse((o) => o.layers.enable(HOT)); }
      const r = v.u.root;
      r.position.set(e.x, e.y, e.z);
      if (e.air) r.rotation.set(e.pitch, -e.heading, -e.roll, 'YXZ');
      else if (e.kind === 'carrier' || e.kind === 'destroyer') r.rotation.set(Math.sin(t * 0.5 + e.seed) * 0.006, -e.heading, Math.sin(t * 0.4 + e.seed) * 0.01, 'YXZ');
      else if (e.kind === 'boat' || e.kind === 'corvette') r.rotation.set(Math.sin(t * 1.1 + e.seed) * 0.025, -e.heading, Math.sin(t * 0.8 + e.seed) * 0.04, 'YXZ');
      else if (e.raider || e.friend) {
        // Vehicles sit along the slope; the gun follows what they are shooting at.
        r.rotation.set(0, -e.heading, 0);
        const g = w.terrain, L = 5, fx = Math.sin(e.heading) * L, fz = -Math.cos(e.heading) * L;
        r.rotation.set(Math.atan2(g.surface(e.x + fx, -e.z - fz) - g.surface(e.x - fx, -e.z + fz), 2 * L), -e.heading, 0, 'YXZ');
        const to = e.heading - (e.state === 'fight' || e.friend || e.kind === 'zsu' ? (e.kind === 'zsu' ? Math.atan2(w.player.x - e.x, -(w.player.z - e.z)) : e.aim) : e.heading);
        v.aim += clamp(Math.atan2(Math.sin(to - v.aim), Math.cos(to - v.aim)), -dt * 1.6, dt * 1.6);
      }
      else if (e.kind === 'zsu' || e.kind === 'samr' || e.kind === 'manpad') {
        // The hull stays put; the turret or antenna turns toward what it is watching.
        const base = e.kind === 'manpad' ? 0 : (e.seed % 6.28);
        r.rotation.y = base;
        const p = w.player, want = Math.atan2(p.x - e.x, -(p.z - e.z));
        const on = e.track > 0.15;
        v.aim = on ? -want - base : v.aim + dt * (e.kind === 'samr' ? 0.5 : 0.25);
      } else r.rotation.y = -e.heading;
      if (!e.dead) v.u.update?.(t + e.seed, v.aim);
      const P = this.particles, dark = this.look.dark; if (dark && !e.dead) this.lamps(e, t);
      if (e.dead) {
        if (!v.wrecked) { v.wrecked = true; if (e.deadFor < 1e5) this.shatter(e, v.u); else { const g = w.frame; if (v.u.top) v.u.top.visible = false; this.debris.crater(g.mapX(e.x + 3, e.z), g.mapZ(e.x + 3, e.z), 9 + e.def.radius * 0.5); } if (!e.air) { r.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = wreckMaterial(); }); r.scale.y = e.kind === 'shelter' || e.kind === 'bunker' ? 0.42 : e.kind === 'fuel' ? 0.35 : 0.66; } }
        const falling = e.air && e.y > w.terrain.surface(e.x, -e.z) + 2; if (e.slot && falling && Math.random() < dt * 5) P.add({ x: e.x + rnd(-8, 8), y: e.y + rnd(-3, 5), z: e.z + rnd(-14, 14), vx: e.vx * 0.8, vy: e.vy, vz: e.vz * 0.8, life: 0.4, size: 9, r: 3.6, g: 1.7, b: 0.6, a: 0.9, add: true, tile: 2 });
        if (e.air && !falling) r.visible = false;
        if ((e.kind === 'boat' || e.kind === 'corvette')) { r.position.y = -Math.min(9, e.deadFor * 1.3); r.rotation.z = Math.min(0.5, e.deadFor * 0.09); }
        v.smoke -= dt;
        if (v.smoke <= 0 && e.deadFor < 24) {
          const big = { shelter: 1.9, bunker: 1.9, fuel: 2.2, corvette: 2, ewr: 1.2, manpad: 0.3 }[e.kind as string] ?? 1;
          v.smoke = falling ? 0.02 : 0.11;
          const g = falling ? 0.1 : 0.09;
          P.add({ x: e.x + rnd(-2, 2) * big, y: e.y + 3, z: e.z + rnd(-2, 2) * big, vx: falling ? 0 : 5, vy: falling ? 0 : rnd(8, 14), vz: falling ? 0 : -2, life: falling ? 1.6 : rnd(2.4, 3.6), size: 2.4 * big, grow: 10 * big, r: g, g, b: g * 1.05, a: 0.62, spin: rnd(-0.5, 0.5) });
          if (e.deadFor < (dark ? 20 : 9) || falling) P.add({ x: e.x + rnd(-2, 2) * big, y: e.y + 2, z: e.z + rnd(-2, 2) * big, vx: falling ? e.vx * 0.7 : 1, vy: falling ? e.vy * 0.7 : 9, vz: falling ? e.vz * 0.7 : 0, life: 0.45, size: 3.1 * big, r: 3.4, g: 1.25, b: 0.35, a: 0.6, add: true, tile: 2, spin: 1 });
        }
        // Burning wrecks light the ground and their own smoke.
        if (dark && e.deadFor < 24 && !(e.air && !falling && r.visible === false)) {
          const big = { shelter: 1.9, bunker: 1.9, fuel: 2.4, ewr: 1.4, manpad: 0.4 }[e.kind as string] ?? 1, q = (1 - e.deadFor / 26) * (0.8 + 0.25 * Math.sin(t * 17 + e.seed) + 0.15 * Math.sin(t * 41 + e.seed * 3)) * dark;
          if (!falling) { P.spot(e.x, e.y + 1.4, e.z, 13 * Math.sqrt(big), 0.6 * q, 0.25 * q, 0.07 * q, 1, true); const g = w.frame, d = Math.hypot(e.x - w.player.x, e.z - w.player.z); if (d < 420) this.fires.push([g.mapX(e.x, e.z), e.y + 11, g.mapZ(e.x, e.z), 950 * big * q, d]); }
          P.lamp(e.x, e.y + 7, e.z, 42 * Math.sqrt(big), 1.5 * q, 0.66 * q, 0.22 * q);
        }
      } else if (e.kind === 'flanker') {
        r.updateMatrix();
        const hot = e.state === 'extend' || e.state === 'ingress' ? 1 : 0.35;
        for (const n of FLANKER_NOZZLES) {
          const a = V.set(...n).multiplyScalar(1.5).applyMatrix4(r.matrix).clone(), b = V.set(0, 0, 1).applyQuaternion(r.quaternion), L = 13 * hot * rnd(0.85, 1.1);
          P.streak(a.x, a.y, a.z, a.x + b.x * L, a.y + b.y * L, a.z + b.z * L, 1.1, 2.4, 1.0, 0.45, 0.8);
        }
      } else if (e.slot) {
        // Bombers: a glow in the nozzles, and smoke once they are hurt.
        r.updateMatrix(); const back = V.set(0, 0, 1).applyQuaternion(r.quaternion).clone();
        if (e.kind === 'backfire') for (const n of BACKFIRE_NOZZLES) { const a = V.set(...n).multiplyScalar(1.25).applyMatrix4(r.matrix), L = 15 * rnd(0.85, 1.1); P.streak(a.x, a.y, a.z, a.x + back.x * L, a.y + back.y * L, a.z + back.z * L, 1.5, 2.2, 0.95, 0.42, 0.75); }
        const hurt = 1 - e.hp / e.def.hp; if (hurt > 0.3 && Math.random() < 0.3 + hurt) this.smokePuff(e.x + 3, e.y, e.z + 12, 2.4, 9 + hurt * 7, 0.2 - hurt * 0.1, 0.35 + hurt * 0.4, 1.7);
        if (hurt > 0.62) P.add({ x: e.x + 3, y: e.y, z: e.z + 8, vx: e.vx * 0.8, vz: e.vz * 0.8, life: 0.3, size: 3.2, r: 3.6, g: 1.4, b: 0.4, a: 0.7, add: true, tile: 2 });
      } else if (e.kind === 'asm') {
        if (e.state === 'go') { P.streak(e.x, e.y, e.z + 9, e.x, e.y, e.z + 40, 2.2, 5, 2.6, 1.1, 1); P.spot(e.x, e.y, e.z + 11, 6, 3.4, 1.9, 0.9, 0.8); P.lamp(e.x, e.y, e.z + 14, 50, 0.9, 0.5, 0.25); for (let i = 0; i < 3; i++) P.add({ x: e.x + rnd(-1, 1), y: e.y + rnd(-1, 1), z: e.z + 12 + rnd(0, 7), vy: 1.5, life: rnd(2, 3.2), size: 1.8, grow: 7, r: 0.9, g: 0.9, b: 0.92, a: 0.5, spin: rnd(-0.5, 0.5) }); }
      } else if (e.kind === 'carrier' || e.kind === 'destroyer') {
        v.smoke -= dt; const big = e.kind === 'carrier', L = big ? 158 : 66;
        if (v.smoke <= 0) {
          v.smoke = 0.1; for (const s of [-1, 1]) { P.add({ x: e.x + s * (big ? 9 : 4), y: 0.7, z: e.z - L * 0.9 + rnd(0, 20), vx: s * 5, life: 4, size: 3, grow: 9, r: 0.9, g: 0.94, b: 0.96, a: 0.15, flat: true }); P.add({ x: e.x + s * rnd(0, big ? 13 : 5), y: 0.6, z: e.z + L, life: 10, size: big ? 6 : 3.5, grow: big ? 15 : 9, r: 0.82, g: 0.9, b: 0.93, a: 0.085, flat: true }); }
          if (e.hp < e.def.hp * 0.6) { this.smokePuff(e.x + rnd(-4, 4), e.y + 20, e.z + 20, 5, 24, 0.1, 0.7, 4.5); P.add({ x: e.x, y: e.y + 19, z: e.z + 20, vy: 9, life: 0.5, size: 5, r: 3.4, g: 1.3, b: 0.35, a: 0.6, add: true, tile: 2, spin: 1 }); }
        }
      } else if (e.kind === 'boat' || e.kind === 'corvette') {
        v.smoke -= dt;
        if (v.smoke <= 0) { v.smoke = 0.12; const L = e.kind === 'boat' ? 12 : 25; P.add({ x: e.x - Math.sin(e.heading) * L, y: 0.6, z: e.z + Math.cos(e.heading) * L, life: 3.4, size: 2.2, grow: 7, r: 0.86, g: 0.92, b: 0.94, a: 0.34, flat: true }); }
      } else if ((e.moving || e.raider) && Math.hypot(e.vx, e.vz) > 3 && Math.random() < dt * (e.raider ? 16 : 7)) P.add({ x: e.x, y: e.y + 1, z: e.z, vy: 2, life: 1.8, size: 1.6, grow: 5, r: 0.55, g: 0.48, b: 0.36, a: 0.25 });
      // Green smoke marks our own people.
      else if (e.friend && e.id === marker && Math.random() < dt * 11) P.add({ x: e.x + 9, y: e.y + 1, z: e.z, vx: 4.5, vy: rnd(5, 8), vz: -1.5, life: rnd(3.4, 4.8), size: 1.5, grow: 13, r: 0.16, g: 0.62, b: 0.24, a: 0.5, spin: rnd(-0.5, 0.5) });
    }
    this.fires.sort((a, b) => a[4] - b[4]);
    for (const [id, v] of this.units) if (!live.has(id)) { release(v.u.root); this.units.delete(id); }
  }

  /** Throw out what the thing was made of. */
  private shatter(e: Entity, u: UnitModel) {
    const f = this.world!.frame, x = f.mapX(e.x, e.z), z = f.mapZ(e.x, e.z), D = this.debris, army = [0x3c4030, 0x2a2b24, 0x17181a], conc = [0x8d8a80, 0x6e6b62, 0x4a4843, 0x2b2a27];
    const vx = f.c * e.vx - f.q * e.vz, vz = f.q * e.vx + f.c * e.vz;
    if (e.kind === 'shelter' || e.kind === 'bunker') D.burst(x, e.y, z, 46, 2.1, conc);
    else if (e.kind === 'fuel') D.burst(x, e.y, z, 16, 1.5, [0x9a988c, 0x55534c, 0x222120]);
    else if (e.slot) D.burst(x, e.y, z, 30, 1.9, [0x8d9ba1, 0x55626a, 0x1c1f21], vx * 0.7, vz * 0.7);
    else if (e.air || e.kind === 'parked') D.burst(x, e.y, z, 12, 1.25, [0x64737e, 0x3e474d, 0x1c1f21], vx * 0.6, vz * 0.6);
    else if (e.kind === 'manpad') D.burst(x, e.y, z, 4, 0.7, army);
    else if (e.kind === 'boat' || e.kind === 'corvette') D.burst(x, e.y + 4, z, e.kind === 'boat' ? 10 : 26, e.kind === 'boat' ? 1 : 1.7, [0x7f8a90, 0x4d565b, 0x1d2022]);
    else D.burst(x, e.y, z, e.kind === 'ewr' ? 22 : 12, 1.15, army);
    if (u.top) { u.top.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = wreckMaterial(); }); D.toss(u.top, rnd(34, 58)); u.top = undefined; }
  }

  /** What a unit shows after dark. Sites on guard keep theirs off; the rest is a gift to a pilot. */
  private fires: number[][] = [];
  private lamps(e: Entity, t: number) {
    const P = this.particles, fx = Math.sin(e.heading), fz = -Math.cos(e.heading), k = this.look.dark;
    const pool = (x: number, z: number, s: number, r: number, g: number, b: number) => P.spot(x, this.world!.terrain.surface(x, -z) + 1.3, z, s, r * k, g * k, b * k, 1, true);
    if (e.moving || (e.raider && e.state !== 'fight')) {
      for (const s of [-1, 1]) P.spot(e.x + fx * 7.4 + fz * s * 1.7, e.y + 2.4, e.z + fz * 7.4 - fx * s * 1.7, 1.1, 3.4, 2.9, 2.0);
      pool(e.x + fx * 19, e.z + fz * 19, 15, 0.42, 0.36, 0.25); pool(e.x + fx * 31, e.z + fz * 31, 21, 0.2, 0.17, 0.12);
      P.spot(e.x - fx * 6.6, e.y + 2.4, e.z - fz * 6.6, 0.9, 2.6, 0.2, 0.1);
    } else if (e.kind === 'bunker' || e.kind === 'ewr' || e.kind === 'shelter') {
      const R = e.kind === 'ewr' ? 11 : 20;
      for (const [a, b] of [[-1, 0.6], [1, 0.7], [0.1, -1]]) { P.spot(e.x + a * R, e.y + 8, e.z + b * R, 1.5, 3.2, 2.9, 2.2); pool(e.x + a * R, e.z + b * R, e.kind === 'ewr' ? 13 : 20, 0.5, 0.44, 0.31); }
      // Obstruction light on the mast.
      if ((t * 0.7) % 1 < 0.5) P.spot(e.x - (e.kind === 'bunker' ? 7 : 0), e.y + (e.kind === 'ewr' ? 24 : 19), e.z, 1.3, 4.2, 0.35, 0.2);
    } else if (e.kind === 'parked' || e.kind === 'fuel') pool(e.x + 9, e.z + 7, 17, 0.26, 0.21, 0.13);
    else if (e.kind === 'corvette' || e.kind === 'boat') P.spot(e.x, e.y + (e.kind === 'boat' ? 9 : 19), e.z, 1, 2.4, 2.4, 2.2);
  }

  private syncShots() {
    const w = this.world!, live = new Set<number>(), P = this.particles, f = w.frame;
    const place = (o: { id: number; x: number; y: number; z: number }, kind: string, dx: number, dy: number, dz: number, scale: number) => {
      live.add(o.id);
      let m = this.shots.get(o.id);
      if (!m) { m = makeMunition(kind); m.scale.setScalar(scale); this.shots.set(o.id, m); this.rig.add(m); m.userData.px = f.mapX(o.x, o.z); m.userData.py = o.y; m.userData.pz = f.mapZ(o.x, o.z); }
      m.position.set(o.x, o.y, o.z);
      M.lookAt(V.set(0, 0, 0), new THREE.Vector3(dx, dy, dz), new THREE.Vector3(0, 1, 0)); m.quaternion.copy(Q.setFromRotationMatrix(M));
      return m;
    };
    for (const m of w.missiles as Missile[]) {
      const o = place(m, m.own ? m.weapon : m.weapon, m.dir.x, m.dir.y, m.dir.z, m.seeker === 'command' ? 1.9 : 2.3), u = o.userData;
      const L = m.seeker === 'command' ? 5.5 : 3.8, tx = m.x - m.dir.x * L, ty = m.y - m.dir.y * L, tz = m.z - m.dir.z * L;
      if (m.age < m.burn) {
        const s = m.own ? 1 : 1.25;
        P.streak(tx, ty, tz, tx - m.dir.x * 13 * s, ty - m.dir.y * 13 * s, tz - m.dir.z * 13 * s, 1.35 * s, 5, 2.5, 0.9, 1);
        P.add({ x: tx, y: ty, z: tz, life: 0.06, size: 3.4 * s, r: 4, g: 2.3, b: 1, a: 0.6, add: true, tile: 1 });
        if (this.look.dark) { const q = this.look.dark; P.lamp(tx, ty, tz, 46, 1.5 * q, 0.95 * q, 0.5 * q); const g = w.terrain.surface(tx, -tz); if (ty - g < 70) P.spot(tx, g + 1.6, tz, 26, 0.8 * q * (1 - (ty - g) / 70), 0.42 * q * (1 - (ty - g) / 70), 0.16 * q * (1 - (ty - g) / 70), 1, true); }
        // Lay smoke evenly along the path whatever the frame rate.
        const lx = f.localX(u.px, u.pz), lz = f.localZ(u.px, u.pz), dx = tx - lx, dy = ty - u.py, dz = tz - lz, d = Math.hypot(dx, dy, dz), n = Math.min(24, Math.floor(d / 1.9));
        for (let i = 1; i <= n; i++) { const k = i / n; P.add({ x: lx + dx * k, y: u.py + dy * k, z: lz + dz * k, vx: rnd(-1, 1), vy: rnd(-1, 1.4), vz: rnd(-1, 1), life: rnd(1.3, 2), size: 1.05 * s, grow: 3.4 * s, r: 0.95, g: 0.95, b: 0.96, a: 0.42, spin: rnd(-0.6, 0.6), fadeIn: 0.01 }); }
        if (n) { u.px = f.mapX(tx, tz); u.py = ty; u.pz = f.mapZ(tx, tz); }
      }
    }
    for (const b of w.bombs as Bomb[]) place(b, b.weapon, b.vx, b.vy, b.vz, 2.1);
    for (const [id, m] of this.shots) if (!live.has(id)) { release(m); this.shots.delete(id); }
  }

  private syncTankers(t: number) {
    const live = new Set<number>();
    for (const q of this.world!.tankers) {
      live.add(q.id);
      let m = this.tankers.get(q.id);
      if (!m) { m = makeTanker(JET_SCALE); this.tankers.set(q.id, m); this.rig.add(m); }
      m.position.set(q.x, q.y + Math.sin(t * 0.9 + q.id) * 0.35, q.z);
      m.rotation.set(q.leaving ? 0.2 : 0, -q.vx / 260, -q.roll - clamp(this.world!.turning * 2.6, -0.5, 0.5), 'YXZ');
      // Red on the left, green on the right, white behind, and a strobe: easy to find after dark.
      if (this.look.dark) { m.updateMatrix(); const P = this.particles; for (const [x, y, z, r, g, b, s] of [[-11.2, 0.6, 1.5, 4, 0.25, 0.15, 1.5], [11.2, 0.6, 1.5, 0.2, 3.6, 0.7, 1.5], [0, 1.4, 6.4, 2.6, 2.6, 2.8, 1.2]]) { const a = V.set(x * JET_SCALE, y * JET_SCALE, z * JET_SCALE).applyMatrix4(m.matrix); P.spot(a.x, a.y, a.z, s, r, g, b); } if ((t * 1.1) % 1 < 0.09) P.spot(q.x, m.position.y + 3, q.z, 5, 4, 4.2, 5); }
    }
    for (const [id, m] of this.tankers) if (!live.has(id)) { release(m); this.tankers.delete(id); }
  }

  private drawBullets() {
    const w = this.world!;
    for (const b of w.bullets) {
      const k = b.own ? 0.021 : 0.03;
      const a = Math.abs((b.x * 7.3 + b.life * 311) % 1);
      if (b.own && a > 0.55 && b.life < 0.55) continue;
      if (b.own) this.particles.streak(b.x, b.y, b.z, b.x - b.vx * k, b.y - b.vy * k, b.z - b.vz * k, 0.42, 4.6, 2.9, 1.3, 1);
      else if (b.at !== undefined) { const q = b.heavy ? 0.03 : 0.018, c = b.own ? 1 : 0; this.particles.streak(b.x, b.y, b.z, b.x - b.vx * q, b.y - b.vy * q, b.z - b.vz * q, b.heavy ? 0.9 : 0.42, c ? 1.4 : 4.6, c ? 4.2 : 2.2, c ? 1.5 : 0.8, 1); }
      else { this.particles.streak(b.x, b.y, b.z, b.x - b.vx * k, b.y - b.vy * k, b.z - b.vz * k, 0.85, 1.2, 4.6, 1.5, 1); this.particles.streak(b.x + b.vx * 0.004, b.y, b.z + b.vz * 0.004, b.x - b.vx * 0.006, b.y, b.z - b.vz * 0.006, 1.5, 1.6, 4, 1.8, 0.7); }
    }
  }

  /** Thin broken cloud, some of it below the jet when it flies high. */
  private drawClouds(dt: number, anchor: number) {
    const f = this.world!.frame, p = this.world!.player, dry = this.world!.map.land.dry, high = this.world!.map.land.snow ? 46 : 0;
    while (this.cloudAt < anchor + 760) {
      this.cloudAt += rnd(130, 300) * (dry ? 1.9 : 1);
      // Ahead along the route; a puff keeps its place on the map from here on.
      const x = rnd(-420, 420), n = 5 + Math.floor(Math.random() * 6), y = rnd(72, 100) + high, at = this.world!.map.route.toMap(x, this.cloudAt), lx = f.localX(at.x, at.z), lz = f.localZ(at.x, at.z);
      for (let i = 0; i < n; i++) {
        const c = this.particles.add({ x: lx + rnd(-52, 52), y: y + rnd(-7, 7), z: lz + rnd(-26, 26), life: 1e9, size: rnd(16, 31), r: 1.5, g: 1.48, b: 1.44, a: 0, fadeIn: 0 });
        if (c) this.clouds.push(c);
      }
    }
    this.clouds = this.clouds.filter((c) => { if (-f.localZ(c.x, c.z) > anchor - 420 && Math.hypot(c.x - f.x, c.z - f.z) < 1500) return true; c.age = c.life; return false; });
    // Keep cloud faint around the jet so it never hides the fight.
    const px = f.mapX(p.x, p.z), pz = f.mapZ(p.x, p.z);
    for (const c of this.clouds) { c.x += dt * 2; c.a = this.look.cloud * clamp((Math.hypot(c.x - px, c.z - pz) - 30) / 70, 0.2, 1); }
  }

  private smokePuff(x: number, y: number, z: number, size: number, grow: number, shade: number, a: number, life: number) {
    this.particles.add({ x, y, z, vx: rnd(-2, 2), vy: rnd(-1, 3), vz: rnd(-2, 2), life: life * rnd(0.7, 1.2), size, grow, r: shade, g: shade, b: shade * 1.05, a, spin: rnd(-0.8, 0.8) });
  }

  // ------------------------------------------------------------------ events

  handle(ev: SimEvent) {
    const P = this.particles, w = this.world!;
    switch (ev.type) {
      case 'explosion': {
        const { x, y, z, size: s } = ev;
        const f = this.flashes.reduce((a, b) => (a.v < b.v ? a : b)); f.v = Math.min(1.7, 0.75 + s * 0.3); f.fade = this.look.dark ? 3.2 : 4.5; f.l.color.setRGB(1, 0.42, 0.11); f.l.position.set(w.frame.mapX(x, z), y + 8 + s * 3, w.frame.mapZ(x, z));
        this.shake = Math.min(1.1, this.shake + s * 0.13 * clamp(1.4 - Math.hypot(x - w.player.x, z - w.player.z) / 300, 0.2, 1));
        P.add({ x, y: y + 1, z, life: 0.12, size: 7 + 6 * s, r: 3.4, g: 2.5, b: 1.4, a: 0.9, add: true, tile: 1, fadeIn: 0 });
        if (this.look.dark && ev.ground) P.add({ x, y: y + 2, z, life: 0.6, size: 18 * Math.sqrt(s), r: 1.2, g: 0.6, b: 0.22, a: 0.8, add: true, tile: 1, flat: true, fadeIn: 0 });
        if (s >= 1.5) { this.ring.at.set(w.frame.mapX(x, z), y + 3, w.frame.mapZ(x, z)); this.ring.age = 0; this.ring.size = Math.min(1.1, 0.35 + s * 0.22); }
        for (let i = 0; i < 7 + s * 5; i++) { const a = rnd(0, 6.28), v = rnd(4, 22) * s; P.add({ x, y: y + rnd(0, 3) * s, z, vx: Math.cos(a) * v, vy: rnd(ev.ground ? 6 : -10, 22) * s * 0.7, vz: Math.sin(a) * v, drag: 2.6, life: rnd(0.35, 0.8) * (0.8 + s * 0.2), size: rnd(2, 3.8) * s, grow: 4 * s, r: 2.3, g: 0.95, b: 0.27, a: 0.72, add: true, tile: 2, spin: rnd(-3, 3) }); }
        // Water goes up as a column of spray and falls back; earth and smoke billow and hang.
        if (ev.water) { for (let i = 0; i < 10 + s * 9; i++) { const a = rnd(0, 6.28), v = rnd(1, 9) * s; P.add({ x, y: 1, z, vx: Math.cos(a) * v, vy: rnd(14, 40) * (0.6 + s * 0.35), vz: Math.sin(a) * v, lift: -52, drag: 0.5, life: rnd(1, 1.9) * (0.7 + s * 0.2), size: rnd(1.2, 2.4) * s, grow: rnd(3, 6) * s, r: 0.88, g: 0.92, b: 0.95, a: 0.34 }); } P.add({ x, y: 0.8, z, life: 3.2, size: 6 * s, grow: 16 * s, r: 0.9, g: 0.94, b: 0.96, a: 0.4, tile: 0, flat: true, fadeIn: 0 }); }
        else for (let i = 0; i < 9 + s * 9; i++) { const a = rnd(0, 6.28), v = rnd(2, 17) * s, g = rnd(0.09, 0.24); P.add({ x, y: y + rnd(0, 4) * s, z, vx: Math.cos(a) * v, vy: rnd(3, 19) * s * 0.75, vz: Math.sin(a) * v, drag: 1.7, life: rnd(1.3, 2.9) * (0.7 + s * 0.3), size: rnd(2.4, 4.6) * s, grow: rnd(6, 11) * s, r: g * (ev.ground ? 1.15 : 1), g, b: g * 0.92, a: 0.66, spin: rnd(-0.7, 0.7), fadeIn: 0.09 }); }
        for (let i = 0; i < 8 * s; i++) { const a = rnd(0, 6.28), v = rnd(25, 78); P.add({ x, y: y + 2, z, vx: Math.cos(a) * v, vy: rnd(18, 66), vz: Math.sin(a) * v, lift: -82, drag: 0.4, life: rnd(0.5, 1.2), size: rnd(0.4, 0.9), r: 4.5, g: 2.1, b: 0.7, a: 1, add: true, tile: 1 }); }
        if (s > 2) { P.add({ x, y: y + 1.5, z, life: 0.5, size: 6, grow: 58, r: 0.95, g: 0.93, b: 0.88, a: 0.32, tile: 3, flat: true, fadeIn: 0 }); for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.28; P.add({ x: x + Math.cos(a) * 6, y: y + 1, z: z + Math.sin(a) * 6, vx: Math.cos(a) * 58, vy: 3, vz: Math.sin(a) * 58, drag: 2.4, life: rnd(1.2, 2), size: 3.4, grow: 8, r: 0.52, g: 0.46, b: 0.36, a: 0.42 }); } }
        if (ev.ground && !ev.water && s >= 0.6) {
          const d = this.decals[this.decalNext++ % this.decals.length]; d.visible = true;
          if (s >= 1.4) this.debris.crater(w.frame.mapX(x, z), w.frame.mapZ(x, z), 4.2 + 2.6 * s);
          d.position.set(w.frame.mapX(x, z), w.terrain.height(x, -z) + 0.5, w.frame.mapZ(x, z)); d.scale.setScalar(17 * Math.sqrt(s) + 5); d.rotation.y = rnd(0, 6);
        }
        break;
      }
      case 'hit':
        if (ev.metal) { for (let i = 0; i < 4; i++) P.add({ x: ev.x, y: ev.y, z: ev.z, vx: rnd(-34, 34), vy: rnd(0, 34), vz: rnd(-34, 34), lift: -60, life: 0.26, size: 0.55, r: 5, g: 3.2, b: 1.4, a: 1, add: true, tile: 1 }); P.add({ x: ev.x, y: ev.y, z: ev.z, life: 0.09, size: 2.6, r: 4, g: 2.6, b: 1.2, a: 0.9, add: true, tile: 1 }); }
        else { const c = ev.water ? [0.9, 0.95, 0.97] : [0.5, 0.43, 0.33]; P.add({ x: ev.x, y: ev.y + 1, z: ev.z, vy: ev.water ? 15 : 8, lift: -14, life: 0.7, size: 1, grow: 3.4, r: c[0], g: c[1], b: c[2], a: 0.62 }); }
        break;
      case 'launch':
        for (let i = 0; i < (ev.own ? 5 : 12); i++) P.add({ x: ev.x, y: ev.y, z: ev.z, vx: rnd(-9, 9), vy: rnd(-3, 7), vz: rnd(-9, 9) + (ev.own ? w.player.vz * 0.7 : 0), drag: 1.8, life: rnd(1, 2), size: 1.7, grow: 7, r: 0.88, g: 0.87, b: 0.85, a: 0.5 });
        break;
      case 'flares':
        if (this.look.dark) { const f = this.flashes.reduce((a, b) => (a.v < b.v ? a : b)); f.v = 1.15; f.fade = 0.75; f.l.color.setRGB(1, 0.8, 0.62); f.l.position.set(w.frame.mapX(ev.x, ev.z + 14), ev.y - 4, w.frame.mapZ(ev.x, ev.z + 14)); }
        for (let i = 0; i < 6; i++) {
          const s = i % 2 ? 1 : -1, vx = ev.vx * 0.6 + s * rnd(16, 34), vz = ev.vz * 0.62 + rnd(-6, 12);
          P.add({ x: ev.x, y: ev.y - 2, z: ev.z + 6, vx, vy: rnd(-6, 8), vz, lift: -26, drag: 0.8, life: rnd(1.1, 1.7), size: 1.5, r: 7, g: 5.6, b: 3.6, a: 1, add: true, tile: 1, fadeIn: 0 });
          for (let k = 0; k < 4; k++) P.add({ x: ev.x, y: ev.y - 2, z: ev.z + 6, vx: vx * (1 - k * 0.12), vy: rnd(-6, 2), vz: vz * (1 - k * 0.05), lift: -12, drag: 1.1, life: rnd(1, 1.9), size: 0.7, grow: 2.6, r: 0.92, g: 0.92, b: 0.93, a: 0.34 });
        }
        // Chaff: two bursts of foil that open into a glittering cloud and hang there.
        for (const s of [-1, 1]) {
          const bx = ev.x + s * 5, bz = ev.z + 4, vx = ev.vx * 0.4 + s * 20, vz = ev.vz * 0.86;
          for (let i = 0; i < 46; i++) P.add({ x: bx, y: ev.y - 1, z: bz, vx: vx + rnd(-26, 26), vy: rnd(-15, 17), vz: vz + rnd(-26, 26), drag: 1.15, lift: -2.5, life: rnd(1.3, 2.6), size: rnd(0.45, 0.85), r: 3.6, g: 3.9, b: 4.4, a: 1, add: true, tile: 1, twinkle: true, fadeIn: 0 });
          for (let i = 0; i < 5; i++) P.add({ x: bx, y: ev.y - 1, z: bz, vx: vx + rnd(-9, 9), vy: rnd(-4, 5), vz: vz + rnd(-9, 9), drag: 1.15, life: rnd(1.4, 2.3), size: 3, grow: 9, r: 0.88, g: 0.92, b: 0.98, a: 0.26 });
        }
        break;
      case 'gun': {
        const g = this.jet!.gun, m = V.set(g[0], g[1], g[2] - 0.8).applyMatrix4(this.jet!.root.matrix), a = ev.own ? { x: m.x, y: m.y, z: m.z } : ev;
        P.add({ x: a.x, y: a.y, z: a.z, vx: ev.own ? w.player.vx : 0, vz: ev.own ? w.player.vz : 0, life: 0.045, size: ev.own ? rnd(1.8, 3) : 2.2, r: 4.5, g: ev.own ? 3 : 4, b: 1.4, a: 0.9, add: true, tile: 1, fadeIn: 0 });
        break;
      }
      case 'damage': this.shake = Math.min(1.3, this.shake + 0.08 + ev.amount * 0.018); break;
    }
  }

  /** Project a world point to CSS pixels. */
  project(x: number, y: number, z: number, out: { x: number; y: number; behind: boolean }) {
    const f = this.world!.frame; V.set(f.mapX(x, z), y, f.mapZ(x, z)).project(this.camera);
    const s = this.renderer.domElement;
    out.x = (V.x * 0.5 + 0.5) * s.clientWidth; out.y = (-V.y * 0.5 + 0.5) * s.clientHeight; out.behind = V.z > 1;
    return out;
  }
}

let wreck: THREE.Material | null = null;
const wreckMaterial = () => (wreck ??= new THREE.MeshStandardNodeMaterial({ color: 0x17140f, roughness: 1 }));

/** Condensation: dense near the leading edge, torn into streaks behind. */
function vapourTexture() {
  return canvasTexture(256, 256, (c) => {
    let r = 5; const q = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 150; i++) { const x = 24 + q() * 208, y = 26 + Math.pow(q(), 1.5) * 150, l = 24 + q() * 62, w = 5 + q() * 15, e = Math.min(1, Math.min(x - 14, 242 - x) / 84); c.save(); c.translate(x, y); c.scale(w / 30, l / 30); const g = c.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, `rgba(255,255,255,${0.2 * e * (1 - y / 260)})`); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(-30, -30, 60, 60); c.restore(); }
  });
}
function scorchTexture() {
  return canvasTexture(256, 256, (c) => {
    let r = 9; const rnd2 = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) { const a = rnd2() * 6.28, d = Math.pow(rnd2(), 1.4) * 88, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, q = 10 + rnd2() * 30 * (1 - d / 130); const g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, 'rgba(14,11,8,0.32)'); g.addColorStop(1, 'rgba(14,11,8,0)'); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }
  });
}
