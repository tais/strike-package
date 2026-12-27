import * as THREE from 'three/webgpu';
import { HULLS, SINKING, aboard } from '../sim/fleet.ts';
import * as TSLns from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { EnemyKind } from '../sim/data.ts';
import { WEAPONS } from '../sim/data.ts';
import type { Bomb, Entity, Missile, SimEvent, World } from '../sim/world.ts';
import { clamp, damp, smooth } from '../sim/math.ts';
import { CAT, DECK_Y, landing, onShip } from '../sim/deck.ts';
import { reheat, wear } from '../sim/engines.ts';
import { makeSky } from './env.ts';
import { lampsReady, setLamp, setSky, useSun } from './light.ts';
import { Landscape } from './landscape.ts';
import { LOOKS, type Look } from './looks.ts';
import { Particles, type P } from './particles.ts';
import { canvasTexture, release } from './models/kit.ts';
import { makePlayerJet, type PlayerJet } from './models/jets.ts';
import { FOE_MISSILES, makeMunition, missileSize, type UnitModel } from './models/enemies.ts';
import { ENGINES, JET_SCALE, makeUnit } from './models/index.ts';
import { makeTanker } from './models/tanker.ts';
import { HOT, Pod } from './pod.ts';
import { Debris } from './debris.ts';

const T = TSLns as any;
const SHARP = 'strike-package-sharpness';
/** Metres the jet hangs to the inside of the picture, for every radian a second of turning. */
const HANG = 75;
const TILT = (51 * Math.PI) / 180, DIST = 368;
/** Half the width of the square that has shadows, and two directions across it. */
const SHADE = 470, RIGHT = new THREE.Vector3(), UP = new THREE.Vector3();
const V = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface UnitView { e: Entity; u: UnitModel; smoke: number; aim: number; wrecked: boolean; out: boolean }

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
  private fog = { near: T.uniform(505), far: T.uniform(1395), color: T.uniform(new THREE.Color(0xb7c0c2)) };
  private decoys: THREE.Object3D[] = []; private lean = 0;
  private jet: PlayerJet | null = null;
  private land: Landscape | null = null;
  private world: World | null = null;
  private units = new Map<number, UnitView>();
  private shots = new Map<number, THREE.Mesh>();
  private tankers = new Map<number, THREE.Group>();
  private look: Look = LOOKS.day;
  private grade = { contrast: T.uniform(1), saturation: T.uniform(1.14), haze: T.uniform(0.8), goggles: T.uniform(0) }; private glow: any;
  /** Short-lived light: explosions, and flares that burn a little longer. */
  private flashes: { l: THREE.PointLight; v: number; fade: number }[] = [];
  /** Light thrown by the jet's own afterburner. */
  private flame = new THREE.PointLight(0xffa866, 0, 190, 1.5);
  private decals: THREE.Mesh[] = []; private decalNext = 0;
  private clouds: P[] = [];
  private cloudAt = -900;
  private ease = 0; private swing = 0;
  /** How far the wings are swept back, for the one jet that can. */
  private sweep = 0; private out = false;
  private camX = 0; private camY = 60; private shake = 0; private boost = 0; private near = 0;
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
    const sc = this.sun.shadow; sc.bias = -0.00035; sc.normalBias = 0.35; sc.radius = 1.5; this.shade();
    Object.assign(sc.camera, { left: -SHADE, right: SHADE, top: SHADE, bottom: -SHADE, near: 10, far: 1300 });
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
    // Contrast around middle grey, with cooler shadows and warmer light.
    const pic = T.pow(T.max(T.saturation(lit.rgb, this.grade.saturation), 0).div(0.18), this.grade.contrast).mul(0.18), tone = T.smoothstep(0.02, 0.5, T.luminance(pic));
    const graded = pic.mul(T.mix(T.vec3(0.97, 1.01, 1.08), T.vec3(1.07, 1.04, 0.99), tone));
    // Night vision goggles: faint light turned up and washed blue-green, with grain in the dark parts. Whatever is bright keeps its own colour.
    const cell = T.floor(T.screenCoordinate.div(T.max(1, T.round(T.screenSize.y.div(700))))), shot = T.floor(this.air.time.mul(20)).mul(3.17), g0 = T.fract(T.vec3(cell.x, cell.y, cell.x).add(shot).mul(0.1031)).toVar(), g1 = g0.add(T.dot(g0, g0.yzx.add(33.33))).toVar(), grain = T.fract(g1.x.add(g1.y).mul(g1.z)).sub(0.5);
    const seen = T.luminance(graded), own = T.smoothstep(0.2, 0.9, seen).mul(0.85).add(0.15), tube = T.vec3(0.4, 1.0, 0.84).mul(T.pow(seen.add(0.0006), 1.12).mul(0.72)).mul(grain.mul(0.42).add(1)).add(T.vec3(0.004, 0.009, 0.0085).mul(grain.add(0.5)));
    this.pipeline.outputNode = T.vec4(this.pod.output(T.mix(graded, T.mix(tube, graded.mul(1.25), own).mul(T.smoothstep(0.86, 0.3, d).mul(0.6).add(0.4)), this.grade.goggles)), 1);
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
    this.renderer.toneMappingExposure = L.exposure; this.grade.contrast.value = L.contrast; this.grade.saturation.value = L.saturation; this.grade.haze.value = L.haze; this.grade.goggles.value = L.goggles ?? 0; this.glow.strength.value = L.bloom; this.glow.threshold.value = L.bloomFrom;
    this.particles.air = L.air; this.particles.sun.copy(L.sun); this.particles.shadow = 0.34 - 0.16 * L.dark; for (const f of this.flashes) { f.v = 0; f.l.distance = 170 + 190 * L.dark; }
    this.pod.reset(L.gain, L.exposure);
    this.land = new Landscape(world, L.dark); this.scene.add(this.land.group);
    this.land.update(0, 0, true);
    this.camX = 0; this.camY = world.player.y; this.shake = this.boost = this.wreckT = 0; this.out = false; this.near = world.deck ? 1 : 0; this.cloudAt = -300; this.clouds.length = 0;
    this.jet?.root.removeFromParent();
    const pods = !!world.mission.arcade, kind = [world.jetId, world.loadout.id, world.loadout.mix, ...world.extras, pods].join('/'); let j = this.jets.get(kind);
    if (!j) { const jet = makePlayerJet(world.jetId, world.loadout, world.extras, pods); jet.root.scale.setScalar(JET_SCALE); this.jets.set(kind, (j = { jet, sheets: this.dressWings(jet) })); }
    this.jet = j.jet; this.sheets = j.sheets; this.rig.add(this.jet.root);
    this.debris.ground = (x, z) => world.map.land.height(x, z); this.trails = [[], []]; this.ring.age = 9; this.later = [];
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
    this.show(put); await this.settle();
  }
  /**
   * The card may still be busy with the first pictures when it says it is ready, and Firefox then freezes for up to
   * half a second. So draw the opening view behind the loading screen until frames come on time.
   */
  private async settle() {
    // A page in the background gets no frames, so don't wait for them for ever.
    const next = () => new Promise<number>((go) => { const late = setTimeout(() => go(performance.now()), 700); requestAnimationFrame(() => { clearTimeout(late); go(performance.now()); }); });
    const t0 = await next(); let last = t0;
    for (let calm = 0; calm < 4 && last - t0 < 2500;) { this.update(0.0001, true); this.render(); const now = await next(); calm = now - last < 34 ? calm + 1 : 0; last = now; }
  }
  /** The same in one go, for the tests. */
  warm() { this.show(this.lay(this.world!)); }
  private show(put: () => void) { this.pod.warm(this.renderer, this.scene, this.sun, this.camera); this.pipeline.render(); put(); }

  /** Bury one of everything under the ground, in view of the camera. Returns what clears it away again. */
  private lay(w: World): () => void {
    const m = w.mission, kinds = new Set<EnemyKind>(['flanker']), box = new THREE.Group(), add = (o: THREE.Object3D, hot = true) => { o.traverse((q) => { if (hot) q.layers.enable(HOT); q.frustumCulled = false; }); box.add(o); };
    for (const s of m.spawns) kinds.add(s.kind); for (const s of m.scramble) kinds.add(s.kind); for (const s of m.interceptors) kinds.add(s.kind);
    for (const v of m.waves ?? []) for (const u of v.units) kinds.add(u.kind); for (const r of m.raids ?? []) { for (const b of r.bombers) kinds.add(b.kind); kinds.add('asm'); if (r.swarm) kinds.add('shahed'); }
    if (m.bombers) kinds.add('b52'); if (m.hunters) kinds.add(m.kind === 'ships' ? 'helix' : 'hind'); if (m.launches) kinds.add('asm');
    if (w.deck) { kinds.add('carrier'); kinds.add('destroyer'); }
    for (const k of kinds) if (!this.warmed.has(k)) { this.warmed.add(k); add(makeUnit(k).root); }
    if (!this.warmed.has('rest')) { this.warmed.add('rest'); for (const k of ['aim120', 'agm65', 'agr20', 'gbu31', 'gbu39', 'gbu53', 'agm88', 'aim54', 'aim7', 'gbu12', 'gbu24', 'mk82', 'decoy', ...FOE_MISSILES]) add(makeMunition(k)); add(makeTanker(JET_SCALE)); add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), wreckMaterial())); }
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
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false); this.shade();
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
  /** Shadows at 20 cm a dot, or 40 on a computer that needs the help. */
  private shade() { this.sun.shadow.mapSize.setScalar(this.ratio < Math.min(window.devicePixelRatio || 1, 2) * 0.8 ? 2048 : 4096); }
  private sharpen(to: number) { this.ratio = to; this.frames = 0; this.slow = Math.min(this.slow, 0.016); this.easy = 0; this.renderer.setPixelRatio(to); this.shade(); try { localStorage.setItem(SHARP, to.toFixed(2)); } catch { /* not saved */ } }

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
    const heat = Math.max(p.burn, p.rush * 0.7); this.boost = damp(this.boost, heat, 0.5, dt);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    // Closer in while there is a deck to look at.
    const deck = w.deck?.state, aboard = deck === 'hold' || deck === 'stroke' || deck === 'trap'; this.near = damp(this.near, aboard ? 1 : deck === 'approach' ? clamp(1.25 - w.deck!.run / 700, 0, 1) : 0, aboard ? 0.7 : 1.1, dt);
    const sh = this.shake * this.shake * 5, D = (DIST + this.boost * 16) * wide * (1 - 0.34 * this.near);
    const cz = -(w.anchor + 42), f = w.frame; this.place();
    // Out of the jet's axes and onto the map, leaning a little into a bend.
    const put = (v: THREE.Vector3, x: number, y: number, z: number) => v.set(f.mapX(x, z), y, f.mapZ(x, z));
    this.lean = damp(this.lean, clamp(w.turning * 0.16, -0.035, 0.035), 0.7, dt);
    // It stays behind the jet, and only smooths over the moment a bend begins.
    if (!paused) { this.ease = damp(this.ease, w.turning, 0.22, dt); this.swing = damp(this.swing + (this.ease - w.turning) * dt, 0, 0.6, dt); }
    // In a tight turn the jet hangs a little to the inside of the picture.
    const hang = this.ease * HANG;
    const back = Math.cos(TILT) * D;
    put(this.camera.position, this.camX - hang - Math.sin(this.swing) * back + rnd(-sh, sh), this.camY + Math.sin(TILT) * D + rnd(-sh, sh), cz + Math.cos(this.swing) * back);
    this.camera.lookAt(put(V, this.camX - hang + rnd(-sh, sh) * 0.3, this.camY, cz)); this.camera.rotateZ(-this.lean);
    this.camera.updateMatrixWorld();
    this.fog.near.value = 505 + (D - DIST) * 1.1; this.fog.far.value = 1395 + (D - DIST) * 1.1;
    // The square of shadows moves in whole dots, as the sun sees it. Otherwise every edge would crawl.
    const S = this.look.sun, dot = (2 * SHADE) / this.sun.shadow.mapSize.x, at = put(this.sun.target.position, this.camX, 20, cz - 72);
    const right = RIGHT.set(0, 1, 0).cross(S).normalize(), up = UP.crossVectors(S, right), r = at.dot(right), u = at.dot(up);
    at.addScaledVector(right, Math.round(r / dot) * dot - r).addScaledVector(up, Math.round(u / dot) * dot - u); this.sun.position.copy(at).addScaledVector(S, 620);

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
    if (!paused && this.world) this.later = this.later.filter((b) => { if ((b.t -= dt) > 0) return true; const f = this.world!.frame, lx = f.localX(b.x, b.z), lz = f.localZ(b.x, b.z); this.blast(lx, b.y, lz, b.size, b.ground, false, true); return false; });
    const R = this.ring; R.age += paused ? 0 : dt; this.air.time.value = t % 100;
    if (R.age < 0.55) { V.copy(R.at).project(this.camera); this.air.ring.value.set(V.x * 0.5 + 0.5, 0.5 - V.y * 0.5, R.age * 0.62 * R.size, (1 - R.age / 0.55) * R.size); } else this.air.ring.value.w = 0;
  }
  render() { this.pod.render(this.renderer, this.scene, this.sun, this.jet?.root); this.pipeline.render(); }

  private drawPlayer(dt: number, t: number) {
    const w = this.world!, p = w.player, j = this.jet!, P = this.particles;
    j.root.position.set(p.x, p.y, p.z);
    j.root.rotation.set(p.pitch, -p.yaw, -p.roll, 'YXZ');
    // An engine that gave out stays cold, and a single one on its last legs sputters.
    const W = wear(p.hull / w.jet.hull, j.nozzles.length), lost = p.out ? p.weak : -1, cough = W.rough && Math.sin(t * 19) + Math.sin(t * 31.7) > 0.7 ? 0.3 : 1;
    j.setOut(lost); j.setBay(p.bay); const heat = Math.max(p.burn, p.rush * 0.7); j.setBurner(heat * cough, t); j.setGear(p.gear, p.hook); this.sweep = damp(this.sweep, p.gear > 0.05 ? 0 : 0.12 + 0.88 * p.burn, 0.45, dt); j.setSweep(this.sweep); if (w.deck) this.drawDeck(w.deck, dt);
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
    // After dark the strips along the wing tips glow faintly, as on the real ones.
    if (this.look.dark === 1) for (const s of [-1, 1]) { V.set(j.tip[0] * s, j.tip[1], j.tip[2]).applyMatrix4(j.root.matrix); P.spot(V.x, V.y, V.z, 1.5, 0.35, 1.5, 0.6, 0.8); }
    // Exhaust: heat haze when dry, a long flame with shock diamonds when lit.
    const back = V.set(0, 0, 1).applyQuaternion(j.root.quaternion).clone();
    const all = j.nozzles.map((n) => ({ at: new THREE.Vector3(...n.at).applyMatrix4(j.root.matrix), r: n.r / 0.5 })), nozzles = all.filter((_, i) => i !== lost), noz = nozzles[0].at;
    // Where the hot air trails, on the screen.
    { const L = 30 + 26 * p.burn, g = w.frame, put = (x: number, y: number, z: number) => V.set(g.mapX(x, z), y, g.mapZ(x, z)).project(this.camera); let v = put(noz.x * 0.5 + nozzles[nozzles.length - 1].at.x * 0.5, noz.y, noz.z + 2); this.air.a.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5); v = put(noz.x + back.x * L, noz.y + back.y * L, noz.z + back.z * L); this.air.b.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5); this.air.hot.value = 0.55 + 0.75 * p.burn; }
    const n = all.length, share = reheat(p.hull / w.jet.hull, n), f = w.jet.afterburning && share ? heat * cough : 0, burning = share < 1 && n > 1 ? all.filter((_, i) => i !== p.weak) : nozzles;
    if (f > 0.04) { this.flame.position.set(noz.x + back.x * 12, noz.y + back.y * 12, noz.z + back.z * 12); this.flame.intensity = f * 900 * (0.9 + Math.random() * 0.2) * (0.35 + 0.65 * this.look.dark); P.lamp(noz.x, noz.y, noz.z + 10, 60, 0.5 * f, 0.3 * f, 0.16 * f); }
    if (f > 0.04) for (const { at: q0, r } of burning) {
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
    const bad = all[Math.min(p.weak, all.length - 1)].at; if (p.out && !this.out) this.flameout(bad, p); this.out = p.out;
    if (W.first) this.smoking(bad, p, W.first, p.hull < w.jet.hull * 0.25, 1, t, dt); if (W.second) this.smoking(noz, p, W.second, false, 1, t, dt);
  }

  /** Steam off the catapult, and the plate that keeps the exhaust off the jets behind. */
  private drawDeck(d: NonNullable<World['deck']>, dt: number) {
    const P = this.particles, on = d.state === 'hold' || d.state === 'stroke' || (d.state === 'away' && d.t < 1.2), plate = this.units.get(d.ship.id)?.u.root.getObjectByName('shield'); if (plate) plate.visible = d.state === 'hold' || d.state === 'stroke';
    if (!on || dt <= 0.0001) return;
    for (let i = 0; i < 2; i++) { const k = d.state === 'hold' ? Math.random() * 0.25 : Math.random(), [x, z] = onShip(d.ship, CAT.x0 + (CAT.x1 - CAT.x0) * k, CAT.z0 + (CAT.z1 - CAT.z0) * k); P.add({ x: x + rnd(-1, 1), y: DECK_Y + 1, z, vx: rnd(-3, 3), vy: rnd(2, 5), vz: 9, life: rnd(0.9, 1.7), size: 1.6, grow: 6, r: 0.93, g: 0.95, b: 0.97, a: 0.3, spin: rnd(-0.5, 0.5) }); }
  }

  private syncUnits(dt: number, t: number) {
    const w = this.world!, live = new Set<number>(), marker = w.entities.find((e) => e.friend && !e.dead)?.id ?? -1;
    for (const e of w.entities) {
      live.add(e.id);
      let v = this.units.get(e.id);
      if (!v) { v = { e, u: makeUnit(e.kind), smoke: 0, aim: 0, wrecked: false, out: false }; this.units.set(e.id, v); this.rig.add(v.u.root); v.u.root.traverse((o) => o.layers.enable(HOT)); }
      const r = v.u.root;
      r.position.set(e.x, e.y, e.z);
      if (e.air) r.rotation.set(e.pitch, -e.heading, -e.roll, 'YXZ');
      else if (e.ship) this.drawShip(e, v, t, dt);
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
      if (e.dead && !e.ship) {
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
        this.engines(v, e.state === 'extend' || e.state === 'ingress' || e.hop ? 1 : 0.35, t, dt);
      } else if (e.kind === 'shahed') {
        // A thin trail of two-stroke smoke.
        if (Math.random() < dt * 9) P.add({ x: e.x, y: e.y, z: e.z + 5, life: 1.1, size: 0.7, grow: 2.2, r: 0.62, g: 0.64, b: 0.68, a: 0.2 });
      } else if (e.slot) {
        this.engines(v, 1, t, dt);
      } else if (e.kind === 'hind' || e.kind === 'helix') {
        this.engines(v, 0, t, dt);
      } else if (e.kind === 'asm' && w.mission.launches) {
        // Off a ship it stands on its flame first, so everything points away from its tail.
        const c = Math.cos(e.pitch), q = [-Math.sin(e.heading) * c, -Math.sin(e.pitch), Math.cos(e.heading) * c], a = (d: number) => [e.x + q[0] * d, e.y + q[1] * d, e.z + q[2] * d] as const, [ax, ay, az] = a(9), [bx, by, bz] = a(e.state === 'up' ? 30 : 42);
        P.streak(ax, ay, az, bx, by, bz, 2.6, 5, 2.6, 1.1, 1); const s = a(11); P.spot(s[0], s[1], s[2], 7, 3.4, 1.9, 0.9, 0.8);
        for (let i = 0; i < (e.state === 'up' ? 4 : 2); i++) { const g = a(12 + rnd(0, 9)); P.add({ x: g[0] + rnd(-1, 1), y: Math.max(1.5, g[1]), z: g[2] + rnd(-1, 1), vx: q[0] * 9 + rnd(-6, 6), vy: g[1] < 14 ? 1.5 : q[1] * 7, vz: q[2] * 9 + rnd(-6, 6), drag: 0.9, life: rnd(2.6, 4), size: 2.4, grow: 8, r: 0.93, g: 0.92, b: 0.91, a: 0.55, spin: rnd(-0.5, 0.5) }); }
      } else if (e.kind === 'asm') {
        if (e.state === 'go') { P.streak(e.x, e.y, e.z + 9, e.x, e.y, e.z + 40, 2.2, 5, 2.6, 1.1, 1); P.spot(e.x, e.y, e.z + 11, 6, 3.4, 1.9, 0.9, 0.8); P.lamp(e.x, e.y, e.z + 14, 50, 0.9, 0.5, 0.25); for (let i = 0; i < 3; i++) P.add({ x: e.x + rnd(-1, 1), y: e.y + rnd(-1, 1), z: e.z + 12 + rnd(0, 7), vy: 1.5, life: rnd(2, 3.2), size: 1.8, grow: 7, r: 0.9, g: 0.9, b: 0.92, a: 0.5, spin: rnd(-0.5, 0.5) }); }
      } else if (e.kind === 'carrier' || e.kind === 'destroyer') {
        v.smoke -= dt; const big = e.kind === 'carrier', L = big ? 158 : 66;
        if (v.smoke <= 0) {
          v.smoke = 0.1; for (const s of [-1, 1]) { P.add({ x: e.x + s * (big ? 9 : 4), y: 0.7, z: e.z - L * 0.9 + rnd(0, 20), vx: s * 6, life: 4.5, size: 4, grow: 8, r: 0.9, g: 0.94, b: 0.96, a: 0.4, tile: 7, flat: true }); P.add({ x: e.x + s * rnd(0, big ? 13 : 5), y: 0.6, z: e.z + L, life: 10, size: big ? 8 : 4.5, grow: big ? 15 : 9, r: 0.82, g: 0.9, b: 0.93, a: 0.2, tile: 7, flat: true }); }
          if (e.hp < e.def.hp * 0.6) { this.smokePuff(e.x + rnd(-4, 4), e.y + 20, e.z + 20, 5, 24, 0.1, 0.7, 4.5); P.add({ x: e.x, y: e.y + 19, z: e.z + 20, vy: 9, life: 0.5, size: 5, r: 3.4, g: 1.3, b: 0.35, a: 0.6, add: true, tile: 2, spin: 1 }); }
        }
      } else if (e.kind === 'boat' || e.kind === 'corvette') {
        v.smoke -= dt;
        if (v.smoke <= 0) {
          // Churned water behind the screws, and a bow wave that opens into a V.
          v.smoke = 0.1; const small = e.kind === 'boat', L = small ? 12 : 25, q = Math.sin(e.heading), c = Math.cos(e.heading), k = small ? 1 : 1.5;
          P.add({ x: e.x - q * L, y: 0.6, z: e.z + c * L, life: 5.5, size: 2.6 * k, grow: 5 * k, r: 0.86, g: 0.92, b: 0.94, a: 0.6, tile: 7, flat: true });
          for (const s of [-1, 1]) P.add({ x: e.x + q * L * 0.6 + c * s * 2 * k, y: 0.6, z: e.z - c * L * 0.6 + q * s * 2 * k, vx: c * s * 4.4, vz: q * s * 4.4, life: 3.6, size: 1.7 * k, grow: 3 * k, r: 0.9, g: 0.95, b: 0.97, a: 0.5, tile: 7, flat: true });
        }
      } else if ((e.moving || e.raider) && Math.hypot(e.vx, e.vz) > 3 && Math.random() < dt * (e.raider ? 16 : 7)) P.add({ x: e.x, y: e.y + 1, z: e.z, vy: 2, life: 1.8, size: 1.6, grow: 5, r: 0.55, g: 0.48, b: 0.36, a: 0.25 });
      // Green smoke marks our own people.
      else if (e.friend && e.id === marker && Math.random() < dt * 11) P.add({ x: e.x + 9, y: e.y + 1, z: e.z, vx: 4.5, vy: rnd(5, 8), vz: -1.5, life: rnd(3.4, 4.8), size: 1.5, grow: 13, r: 0.16, g: 0.62, b: 0.24, a: 0.5, spin: rnd(-0.5, 0.5) });
    }
    this.fires.sort((a, b) => a[4] - b[4]);
    for (const [id, v] of this.units) if (!live.has(id)) { release(v.u.root); this.units.delete(id); }
  }

  /**
   * A ship of their fleet, in its own metres (see `sim/fleet.ts`): the water it pushes aside, a fire at every hit that took something out,
   * and its end. It burns from end to end, rolls over and goes down by the bow or the stern, which takes more than a lap.
   */
  private drawShip(e: Entity, v: UnitView, t: number, dt: number) {
    const H = HULLS[e.kind]!, S = e.ship!, P = this.particles, r = v.u.root, k = e.deadFor, m = H.scale, small = e.kind === 'oscar', ahead = this.world!.player.z - e.z, near = ahead < 1300 && ahead > -420; let drop = 0;
    if (!e.dead) r.rotation.set(Math.sin(t * 0.5 + e.seed) * 0.005, -e.heading, Math.sin(t * 0.4 + e.seed) * 0.01 + 0.015, 'YXZ');
    else {
      if (!v.wrecked) { v.wrecked = true; this.shatter(e, v.u); }
      const go = clamp((k - 2) / (SINKING - 4), 0, 1), side = e.id % 2 ? 1 : -1, end = (e.id >> 1) % 2 ? 1 : -1; drop = go ** 3.2 * (H.tower[4] + (small ? 8 : 20)) * m;
      r.rotation.set(end * (small ? 0.3 : 0.17) * go, -e.heading, side * 0.5 * smooth(0.1, 0.9, go), 'YXZ'); r.position.y = e.y - drop; r.visible = go < 1;
    }
    if (!near || dt <= 0.0001) return;
    const at = (x: number, z: number) => aboard(e, x, z), chance = (n: number) => Math.random() < dt * n, half = H.beam / 2;
    if (!e.dead) {
      if (chance(6)) { const [x, z] = at(rnd(-half, half) * 0.5, H.length - 3); P.add({ x, y: 0.6, z, life: 9, size: half * 0.45, grow: half * 0.7, r: 0.84, g: 0.91, b: 0.94, a: 0.3, tile: 7, flat: true }); }
      if (chance(12)) for (const s of [-1, 1]) { const [x, z] = at(s * Math.min(half, 6) * 0.5, 7), [ax, az] = at(s * 60, 30), d = Math.hypot(ax - x, az - z); P.add({ x, y: 0.7, z, vx: ((ax - x) / d) * 5, vz: ((az - z) / d) * 5, life: 4.4, size: 3, grow: 6, r: 0.9, g: 0.95, b: 0.97, a: 0.45, tile: 7, flat: true }); }
    }
    // Smoke from the fires, thicker with every one; while it sinks, in three great columns and then from burning oil on the water.
    const n = S.fires.length, sunk = k > SINKING, rate = e.dead ? (sunk ? Math.max(0, 9 - (k - SINKING) * 0.25) : k < 30 ? 34 : 26) : n ? 8 + 4 * Math.min(n, 4) : 0; if (!rate) return;
    if (chance(rate)) {
      const f = !e.dead ? S.fires[Math.floor(Math.random() * Math.min(n, 4))] : { x: rnd(-3, 3), y: H.deck, z: H.length * ([0.24, 0.5, 0.74][Math.floor(Math.random() * 3)] + rnd(-0.03, 0.03)) }, [x, z] = at(f.x, f.z), y = Math.max(1, f.y * m - drop), big = (small ? 0.75 : 1) * (e.dead ? 1.35 : 1);
      P.add({ x: x + rnd(-2, 2), y: y + 2, z: z + rnd(-2, 2), vx: rnd(4, 9), vy: rnd(9, 16), vz: rnd(-4, 1), life: rnd(3, 4.6), size: 4.6 * big, grow: 13 * big, r: 0.05, g: 0.05, b: 0.055, a: 0.85, spin: rnd(-0.5, 0.5) });
      if (!sunk || k < SINKING + 10) P.add({ x: x + rnd(-2, 2), y: y + 2, z: z + rnd(-2, 2), vx: 1, vy: 8, life: rnd(0.35, 0.7), size: rnd(2.6, 4.6) * big, grow: 2, r: 4.2, g: 1.35, b: 0.26, a: 0.6, add: true, tile: 2, spin: rnd(-2, 2) });
    }
    // Water boiling up around the hull as it goes under.
    if (e.dead && k > 6 && k < SINKING + 12 && chance(26)) { const [x, z] = at(rnd(-1, 1) * (half + 4), H.length * rnd(0, 1)); P.add({ x, y: 0.7, z, life: 4.5, size: 2.6, grow: 2.6, r: 0.9, g: 0.95, b: 0.97, a: 0.4, tile: 7, flat: true }); if (Math.random() < 0.3) P.add({ x, y: 1, z, vy: rnd(8, 15), lift: -14, life: 1.4, size: 2.4, grow: 4, r: 0.92, g: 0.96, b: 0.98, a: 0.5 }); }
  }

  /** Throw out what the thing was made of. */
  private shatter(e: Entity, u: UnitModel) {
    const f = this.world!.frame, x = f.mapX(e.x, e.z), z = f.mapZ(e.x, e.z), D = this.debris, army = [0x3c4030, 0x2a2b24, 0x17181a], conc = [0x8d8a80, 0x6e6b62, 0x4a4843, 0x2b2a27];
    const vx = f.c * e.vx - f.q * e.vz, vz = f.q * e.vx + f.c * e.vz;
    if (e.ship) { const H = HULLS[e.kind]!; for (const q of [0.25, 0.5, 0.75]) { const [a, b] = aboard(e, 0, H.length * q); D.burst(f.mapX(a, b), H.deck * H.scale, f.mapZ(a, b), 16, 2, [0x7f8a90, 0x4d565b, 0x1d2022]); } }
    else if (e.kind === 'shelter' || e.kind === 'bunker') D.burst(x, e.y, z, 46, 2.1, conc);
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
      const o = place(m, m.weapon, m.dir.x, m.dir.y, m.dir.z, missileSize(m.weapon)), u = o.userData;
      const L = m.weapon === 's300' ? 6.6 : m.weapon === 'tor' ? 4.4 : 3.8, tx = m.x - m.dir.x * L, ty = m.y - m.dir.y * L, tz = m.z - m.dir.z * L;
      // Popped out of its tube: only a wisp of gas behind it, and the trail starts where the motor lights.
      if (m.cold) { P.add({ x: tx, y: ty, z: tz, vx: rnd(-2, 2), vy: rnd(-7, -1), vz: rnd(-2, 2), drag: 1.5, life: rnd(0.5, 0.9), size: 1.3, grow: 4.5, r: 0.86, g: 0.86, b: 0.85, a: 0.3 }); u.px = f.mapX(tx, tz); u.py = ty; u.pz = f.mapZ(tx, tz); continue; }
      // Burnt out, it coasts on with a thin white thread of vapour.
      if (m.age >= m.burn && !m.own) P.streak(tx, ty, tz, tx - m.dir.x * 20, ty - m.dir.y * 20, tz - m.dir.z * 20, 0.5, 0.7, 0.75, 0.8, 0.3);
      if (m.age < m.burn) {
        const s = m.own ? 1 : m.weapon === 's300' ? 1.7 : 1.25;
        P.streak(tx, ty, tz, tx - m.dir.x * 13 * s, ty - m.dir.y * 13 * s, tz - m.dir.z * 13 * s, 1.35 * s, 5, 2.5, 0.9, 1);
        P.add({ x: tx, y: ty, z: tz, life: 0.06, size: 3.4 * s, r: 4, g: 2.3, b: 1, a: 0.6, add: true, tile: 1 });
        if (this.look.dark) { const q = this.look.dark; P.lamp(tx, ty, tz, 46, 1.5 * q, 0.95 * q, 0.5 * q); const g = w.terrain.surface(tx, -tz); if (ty - g < 70) P.spot(tx, g + 1.6, tz, 26, 0.8 * q * (1 - (ty - g) / 70), 0.42 * q * (1 - (ty - g) / 70), 0.16 * q * (1 - (ty - g) / 70), 1, true); }
        // Lay smoke evenly along the path whatever the frame rate.
        const lx = f.localX(u.px, u.pz), lz = f.localZ(u.px, u.pz), dx = tx - lx, dy = ty - u.py, dz = tz - lz, d = Math.hypot(dx, dy, dz), n = Math.min(24, Math.floor(d / 1.9));
        for (let i = 1; i <= n; i++) { const k = i / n; P.add({ x: lx + dx * k, y: u.py + dy * k, z: lz + dz * k, vx: rnd(-1, 1), vy: rnd(-1, 1.4), vz: rnd(-1, 1), life: rnd(1.3, 2), size: 1.05 * s, grow: 3.4 * s, r: 0.95, g: 0.95, b: 0.96, a: 0.42, spin: rnd(-0.6, 0.6), fadeIn: 0.01 }); }
        if (n) { u.px = f.mapX(tx, tz); u.py = ty; u.pz = f.mapZ(tx, tz); }
      }
    }
    this.lasers();
    for (const b of w.bombs as Bomb[]) place(b, b.weapon, b.vx, b.vy, b.vz, 2.1);
    for (const [id, m] of this.shots) if (!live.has(id)) { release(m); this.shots.delete(id); }
  }

  /** The laser that guides rockets and some bombs. Nobody sees the real one without night vision, so it is only a hint: a hair-thin beam and a spot that flickers. */
  private lasers() {
    const w = this.world!, p = w.player, P = this.particles, on = new Map<string, { x: number; y: number; z: number }>(), dark = this.look.dark; if (!p.alive) return;
    for (const m of w.missiles) if (m.own && m.lock && WEAPONS[m.weapon].laser) { const e = w.entity(m.target); if (e && !e.dead) on.set(`e${e.id}`, { x: e.x, y: e.y + (e.air ? 0 : 2.5), z: e.z }); }
    for (const b of w.bombs) if (WEAPONS[b.weapon].laser) { const e = b.follow >= 0 ? w.entity(b.follow) : undefined; on.set(e ? `e${e.id}` : `${Math.round(b.to.x)}:${Math.round(b.to.z)}`, e ? { x: e.x, y: e.y + 2.5, z: e.z } : { x: b.to.x, y: b.to.y + 2.5, z: b.to.z }); }
    for (const q of on.values()) {
      const f = 0.7 + Math.random() * 0.3, a = (0.75 + 0.15 * dark) * f; for (const [w, k] of [[0.5, 0.16], [0.13, 1]]) P.streak(q.x, q.y, q.z, p.x + 1.2, p.y - 1.8, p.z - 5, w, 4.4, 0.3, 0.2, a * k);
      P.spot(q.x, q.y, q.z, 2.2 + Math.random() * 1.4, 6, 0.8, 0.5, (0.7 + 0.3 * dark) * f); P.spot(q.x, q.y, q.z, 8 + 3 * dark, 1.6, 0.12, 0.08, (0.35 + 0.25 * dark) * f);
    }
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
      const k = 0.021;
      const a = Math.abs((b.x * 7.3 + b.life * 311) % 1);
      if (b.own && a > 0.55 && b.life < 0.55) continue;
      if (b.own) this.particles.streak(b.x, b.y, b.z, b.x - b.vx * k, b.y - b.vy * k, b.z - b.vz * k, 0.42, 4.6, 2.9, 1.3, 1);
      else if (b.at !== undefined) { const q = b.heavy ? 0.03 : 0.018, c = b.own ? 1 : 0; this.particles.streak(b.x, b.y, b.z, b.x - b.vx * q, b.y - b.vy * q, b.z - b.vz * q, b.heavy ? 0.9 : 0.42, c ? 1.4 : 4.6, c ? 4.2 : 2.2, c ? 1.5 : 0.8, 1); }
      else {
        // Shot at you: green, as Russian tracers are. Long and thin with a white-hot front. A short, thick one with a glow on its nose looked like a little missile.
        this.particles.streak(b.x, b.y, b.z, b.x - b.vx * 0.055, b.y - b.vy * 0.055, b.z - b.vz * 0.055, 0.42, 0.9, 3.8, 1.2, 0.8); this.particles.streak(b.x + b.vx * 0.003, b.y + b.vy * 0.003, b.z + b.vz * 0.003, b.x - b.vx * 0.02, b.y - b.vy * 0.02, b.z - b.vz * 0.02, 0.56, 3.4, 5.6, 2.8, 1);
      }
    }
  }

  /** Thin broken cloud, some of it below the jet when it flies high. */
  private drawClouds(dt: number, anchor: number) {
    const f = this.world!.frame, p = this.world!.player, dry = this.world!.map.land.dry, high = this.world!.map.land.snow ? 46 : 0;
    while (this.cloudAt < anchor + 760) {
      this.cloudAt += rnd(130, 300) * (dry ? 1.9 : 1);
      // Ahead along the route; a puff keeps its place on the map from here on.
      const x = rnd(-420, 420), n = 3 + Math.floor(Math.random() * 4), y = rnd(72, 100) + high, at = this.world!.map.route.toMap(x, this.cloudAt), lx = f.localX(at.x, at.z), lz = f.localZ(at.x, at.z);
      // Never over a ship you have to find.
      if (this.world!.entities.some((e) => e.ship && Math.hypot(e.x - lx, e.z - lz) < 330)) continue;
      for (let i = 0; i < n; i++) {
        const c = this.particles.add({ x: lx + rnd(-78, 78), y: y + rnd(-7, 7), z: lz + rnd(-34, 34), life: 1e9, size: rnd(26, 52), r: 1.75, g: 1.74, b: 1.72, a: 0, tile: 6, fadeIn: 0 });
        if (c) { c.spin = 0; c.twist = rnd(-0.5, 0.5); this.clouds.push(c); }
      }
    }
    this.clouds = this.clouds.filter((c) => { if (-f.localZ(c.x, c.z) > anchor - 420 && Math.hypot(c.x - f.x, c.z - f.z) < 1500) return true; c.age = c.life; return false; });
    // Keep cloud faint around the jet so it never hides the fight.
    const px = f.mapX(p.x, p.z), pz = f.mapZ(p.x, p.z);
    // Its lit side faces the sun, whichever way the camera looks.
    const e = this.camera.matrixWorld.elements, S = this.look.sun, lit = Math.atan2(S.x * e[4] + S.y * e[5] + S.z * e[6], S.x * e[0] + S.y * e[1] + S.z * e[2]);
    for (const c of this.clouds) { c.x += dt * 2; c.rot = lit + c.twist; c.a = Math.min(1, this.look.cloud * 1.6) * clamp((Math.hypot(c.x - px, c.z - pz) - 34) / 80, 0.12, 1); }
  }

  /** Flames and damage of another aircraft's engines: they smoke, and one goes out for good. */
  private engines(v: UnitView, power: number, t: number, dt: number) {
    const e = v.e, r = v.u.root, E = ENGINES[e.kind]!, n = E.at.length, W = wear(e.hp / e.def.hp, n), bad = e.id % n, F = E.flame, P = this.particles;
    if (Math.abs(e.z - this.world!.player.z) > 900) return;
    r.updateMatrix(); const put = (i: number) => new THREE.Vector3(...E.at[i]).applyMatrix4(r.matrix);
    if (W.out && !v.out) { v.out = true; v.u.stop?.(bad); this.flameout(put(bad), e); }
    if (F && power) { const back = V.set(0, 0, 1).applyQuaternion(r.quaternion).clone(); for (let i = 0; i < n; i++) if (!W.out || i !== bad) { const a = put(i), L = F[0] * power * rnd(0.85, 1.1); P.streak(a.x, a.y, a.z, a.x + back.x * L, a.y + back.y * L, a.z + back.z * L, F[1], F[2], F[3], F[4], F[5]); } }
    // Eight old engines leave four thin trails of smoke.
    if (e.kind === 'b52') for (let i = 0; i < n; i++) if ((!W.first || i !== bad) && Math.random() < dt * 9) { const a = put(i); P.add({ x: a.x, y: a.y, z: a.z + 4, life: 1.7, size: 1.1, grow: 2.4, r: 0.2, g: 0.2, b: 0.21, a: 0.17 }); }
    const size = e.kind === 'hind' ? 0.9 : e.slot && e.kind !== 'fullback' ? 1.5 : 1.1;
    if (W.first) this.smoking(put(bad), e, W.first, W.second > 0, size, t, dt, 0.45); if (W.second) this.smoking(put(n - 1 - bad), e, W.second, false, size, t, dt, 0.45);
  }

  /** Smoke from a hurt engine, `k` from a thin grey haze to thick black. The puffs come evenly in time, so the trail has no gaps and is the same at any frame rate. Fewer of them (`share`) for the others, who can be many. */
  private smoking(at: THREE.Vector3, v: { vx: number; vy: number; vz: number }, k: number, fire: boolean, size: number, t: number, dt: number, share = 1) {
    const rate = (30 + 12 * k) * share, shade = 0.4 - k * 0.33, wide = size * (share < 1 ? 1.25 : 1);
    for (let q = Math.floor(t * rate); q > (t - dt) * rate; q--) {
      const b = t - q / rate; this.particles.add({ x: at.x - v.vx * b, y: at.y - v.vy * b, z: at.z - v.vz * b + 0.8, vx: rnd(-1.4, 1.4), vy: rnd(-0.6, 2.4), vz: rnd(-1, 1), life: (0.8 + k) * (share < 1 ? 0.7 : 1) * rnd(0.8, 1.2), size: (1 + k * 1.1) * wide, grow: (3.6 + k * 7) * wide, r: shade, g: shade, b: shade * 1.05, a: 0.16 + k * 0.52, spin: rnd(-0.8, 0.8), fadeIn: 0.02 });
    }
    if (fire && Math.random() < dt * 26) this.particles.add({ x: at.x, y: at.y, z: at.z + 1, vx: v.vx * 0.85, vy: v.vy * 0.85, vz: v.vz * 0.85, life: 0.24, size: 1.35 * size, r: 3.6, g: 1.4, b: 0.4, a: 0.7, add: true, tile: 2, spin: rnd(-2, 2) });
  }

  /** An engine gives out: a lick of flame, sparks and a clot of black smoke. */
  private flameout(at: THREE.Vector3, v: { vx: number; vy: number; vz: number }) {
    const P = this.particles, { x, y, z } = at; P.add({ x, y, z: z + 1, vx: v.vx * 0.8, vy: v.vy, vz: v.vz * 0.8, life: 0.35, size: 3.2, grow: 9, r: 5, g: 2.2, b: 0.7, a: 0.9, add: true, tile: 2, spin: 2 });
    for (let i = 0; i < 14; i++) P.add({ x, y, z, vx: v.vx * 0.6 + rnd(-16, 16), vy: rnd(-8, 18), vz: v.vz * 0.6 + rnd(-6, 26), lift: -50, drag: 0.7, life: rnd(0.3, 0.8), size: rnd(0.12, 0.26), r: 5, g: 2.4, b: 0.8, a: 1, add: true, line: rnd(0.03, 0.06), fadeIn: 0 });
    for (let i = 0; i < 6; i++) this.smokePuff(x + rnd(-1, 1), y + rnd(-1, 1), z + rnd(0, 4), 2, 11, 0.06, 0.6, 1.8);
  }

  private smokePuff(x: number, y: number, z: number, size: number, grow: number, shade: number, a: number, life: number) {
    this.particles.add({ x, y, z, vx: rnd(-2, 2), vy: rnd(-1, 3), vz: rnd(-2, 2), life: life * rnd(0.7, 1.2), size, grow, r: shade, g: shade, b: shade * 1.05, a, spin: rnd(-0.8, 0.8) });
  }

  // ------------------------------------------------------------------ events

  /** Smaller bangs that follow a big one. Only to look at: with a sound of their own, one explosion was heard as two or more. */
  private later: { t: number; x: number; y: number; z: number; size: number; ground: boolean }[] = [];

  /** Flash, then fire that rolls outward and cools into smoke, with whatever was hit thrown out in fingers. `s` runs from 0.5 for a man to about 4 for a Tu-160. */
  private blast(x: number, y: number, z: number, s: number, ground: boolean, water: boolean, after = false) {
    const P = this.particles, w = this.world!, mx = w.frame.mapX(x, z), mz = w.frame.mapZ(x, z), q = Math.sqrt(s), big = s >= 2.4, earth = ground && !water, thick = () => (Math.random() < 0.5 ? 4 : 5);
    const f = this.flashes.reduce((a, b) => (a.v < b.v ? a : b)); f.v = Math.min(2.3, 0.75 + s * 0.36); f.fade = (this.look.dark ? 3.2 : 4.5) / (big ? 1.4 : 1); f.l.color.setRGB(1, 0.42, 0.11); f.l.position.set(mx, y + 8 + s * 3, mz);
    this.shake = Math.min(1.25, this.shake + s * (big ? 0.19 : 0.13) * clamp(1.4 - Math.hypot(x - w.player.x, z - w.player.z) / 300, 0.2, 1));
    // The flash: white and gone at once, with a wider orange glow that lasts a little longer.
    P.add({ x, y: y + 1, z, life: 0.07, size: 6 + 5 * s, r: 4.4, g: 3.6, b: 2.5, a: 1, add: true, tile: 1, fadeIn: 0 });
    P.add({ x, y: y + 1, z, life: 0.16 + 0.05 * s, size: 8 + 9 * s, r: 1.5, g: 0.66, b: 0.2, a: 0.55, add: true, tile: 1, fadeIn: 0 });
    if (this.look.dark && ground) P.add({ x, y: y + 2, z, life: 0.6 + 0.12 * s, size: 18 * q, r: 1.2, g: 0.6, b: 0.22, a: 0.8, add: true, tile: 1, flat: true, fadeIn: 0 });
    if (s >= 1.5) { this.ring.at.set(mx, y + 3, mz); this.ring.age = 0; this.ring.size = Math.min(1.35, 0.35 + s * 0.26); }
    for (let i = 0; i < 3 + s * 1.2; i++) { const a = rnd(0, 6.28), v = rnd(4, 20) * s; P.add({ x, y: y + rnd(0, 3) * s, z, vx: Math.cos(a) * v, vy: rnd(ground ? 6 : -10, 20) * s * 0.7, vz: Math.sin(a) * v, drag: 2.8, life: rnd(0.16, 0.34) * (0.8 + s * 0.15), size: rnd(1.6, 2.8) * s, grow: 4 * s, r: 1.7, g: 0.7, b: 0.2, a: 0.5, add: true, tile: 2, spin: rnd(-3, 3) }); }
    // The fireball itself has body: it starts white hot, goes orange, then red, and ends as black smoke.
    if (!water) for (let i = 0; i < 6 + s * 5; i++) { const a = rnd(0, 6.28), v = rnd(2, 27) * s, g = rnd(0.04, 0.1); P.add({ x, y: y + rnd(0, 3) * s, z, vx: Math.cos(a) * v, vy: rnd(ground ? 6 : -12, 26) * s * 0.75, vz: Math.sin(a) * v, drag: 3.2, lift: 3 * q, life: rnd(1.1, 2) * (0.7 + s * 0.24), size: rnd(1.3, 2.7) * s, grow: rnd(3, 6) * s, r: g * 1.1, g, b: g * 0.95, a: 0.92, heat: rnd(0.35, 1.55), tile: thick(), spin: rnd(-1, 1), fadeIn: 0 }); }
    // Water goes up as a column of spray and falls back; earth and smoke billow and hang.
    if (water) {
      // Jets of water at a few steep angles, each with pieces at different speeds, so the column has spikes and comes down in curtains.
      for (let i = 0; i < 9 + s * 5; i++) { const a = rnd(0, 6.28), out = rnd(2, 13) * q, up = rnd(34, 64) * q; for (let k = 1; k <= 5; k++) { const e = k / 5; P.add({ x, y: 1, z, vx: Math.cos(a) * out * e, vy: up * e, vz: Math.sin(a) * out * e, lift: -58, drag: 0.35, life: (up * e) / 33 + 0.12, size: (2.1 - 1.3 * e) * q, grow: (4.6 - 1.6 * e) * q, r: 1.16, g: 1.21, b: 1.25, a: 0.8, tile: k > 1 ? 6 : thick(), spin: rnd(-0.6, 0.6), fadeIn: 0 }); } }
      // The collar of spray around its foot, and drops that fly on.
      for (let i = 0; i < 12 + s * 5; i++) { const a = rnd(0, 6.28), v = rnd(12, 26) * q; P.add({ x: x + Math.cos(a) * 2 * q, y: 1, z: z + Math.sin(a) * 2 * q, vx: Math.cos(a) * v, vy: rnd(7, 15) * q, vz: Math.sin(a) * v, lift: -14, drag: 1.7, life: rnd(0.9, 1.3) * (0.7 + 0.2 * s), size: 1.8 * q, grow: 5 * q, r: 1.05, g: 1.1, b: 1.14, a: 0.42, tile: i % 2 ? 6 : 0, fadeIn: 0 }); }
      for (let i = 0; i < 12 * s; i++) { const a = rnd(0, 6.28), v = rnd(10, 44) * q; P.add({ x, y: 2, z, vx: Math.cos(a) * v, vy: rnd(24, 70), vz: Math.sin(a) * v, lift: -82, drag: 0.6, life: rnd(0.6, 1.4), size: rnd(0.12, 0.26), r: 0.9, g: 1, b: 1.06, a: 0.8, add: true, line: rnd(0.03, 0.05), fadeIn: 0 }); }
      P.add({ x, y: 0.8, z, life: 4.5, size: 5 * s, grow: 11 * s, r: 0.9, g: 0.94, b: 0.96, a: 0.7, tile: 7, flat: true, fadeIn: 0 });
    }
    else for (let i = 0; i < 5 + s * 5; i++) { const a = rnd(0, 6.28), v = rnd(2, 16) * s, g = rnd(0.09, 0.22); P.add({ x, y: y + rnd(0, 4) * s, z, vx: Math.cos(a) * v, vy: rnd(3, 19) * s * 0.75, vz: Math.sin(a) * v, drag: 1.7, life: rnd(1.4, 2.9) * (0.7 + s * 0.28), size: rnd(2, 3.8) * s, grow: rnd(5, 9) * s, r: g * (ground ? 1.15 : 1), g, b: g * 0.92, a: 0.6, tile: i % 3 ? thick() : 0, spin: rnd(-0.7, 0.7), fadeIn: 0.12 }); }
    // Fingers: a few directions, each with pieces at different speeds, so they draw out into spikes. Earth on the ground, burning fuel in the air.
    if (s >= 1 && !water) for (let i = 0; i < 4 + s * 2.4; i++) {
      const a = rnd(0, 6.28), up = ground ? rnd(24, 52) : rnd(-26, 34), v = rnd(24, 46) * q;
      for (let k = 1; k <= 4; k++) { const e = k / 4; P.add({ x, y: y + 1, z, vx: Math.cos(a) * v * e, vy: up * q * e, vz: Math.sin(a) * v * e, lift: ground ? -42 : -18, drag: 0.9, life: rnd(0.9, 1.3) * (0.7 + 0.22 * s), size: (1.9 - e) * q, grow: (3.4 - 1.6 * e) * q, r: earth ? 0.3 : 0.13, g: earth ? 0.24 : 0.12, b: earth ? 0.17 : 0.115, a: 0.8, heat: earth ? 0.25 : 1.1, tile: thick(), fadeIn: 0 }); }
    }
    for (let i = 0; i < 9 * s; i++) { const a = rnd(0, 6.28), v = rnd(30, 95) * (0.8 + s * 0.1); P.add({ x, y: y + 2, z, vx: Math.cos(a) * v, vy: rnd(10, 74), vz: Math.sin(a) * v, lift: -82, drag: 0.7, life: rnd(0.4, 1.15), size: rnd(0.16, 0.36), r: 5, g: 2.4, b: 0.8, a: 1, add: true, line: rnd(0.03, 0.06), fadeIn: 0 }); }
    if (s > 2) { P.add({ x, y: y + 1.5, z, life: 0.45, size: 6, grow: 62, r: 0.95, g: 0.93, b: 0.88, a: 0.34, tile: 3, flat: true, fadeIn: 0 }); if (earth) for (let i = 0; i < 28; i++) { const a = (i / 28) * 6.28; P.add({ x: x + Math.cos(a) * 6, y: y + 1, z: z + Math.sin(a) * 6, vx: Math.cos(a) * 62, vy: 3, vz: Math.sin(a) * 62, drag: 2.3, life: rnd(1.3, 2.2), size: 3, grow: 9, r: 0.5, g: 0.44, b: 0.35, a: 0.42 }); } }
    // Fuel and ammunition: a stalk of fire that climbs, and a few smaller bangs as the rest goes up.
    if (big && earth) for (let i = 0; i < 13; i++) { const k = i / 13, g = rnd(0.06, 0.13); P.add({ x: x + rnd(-2, 2) * s, y: y + 2, z: z + rnd(-2, 2) * s, vx: rnd(-3, 3), vy: (12 + 44 * k) * (0.6 + s * 0.13), vz: rnd(-3, 3), drag: 0.9, lift: 5, life: rnd(2.4, 3.6), size: (1.5 + k) * s, grow: (2.5 + 3.4 * k) * s, r: g * 1.12, g, b: g * 0.94, a: 0.72, heat: 0.7 + 0.6 * k, tile: thick(), spin: rnd(-0.5, 0.5), fadeIn: 0.02 }); }
    if (s >= 2.5 && !after && !water) for (const d of [0.26, 0.58, 0.98]) this.later.push({ t: d + rnd(0, 0.1), x: mx + rnd(-4, 4) * s, y: y + (ground ? 0 : rnd(-6, 2)), z: mz + rnd(-4, 4) * s, size: s * rnd(0.3, 0.42), ground });
    if (earth && s >= 0.6 && !after) {
      const d = this.decals[this.decalNext++ % this.decals.length]; d.visible = true;
      if (s >= 1.4) this.debris.crater(mx, mz, 4.2 + 2.6 * s);
      d.position.set(mx, w.terrain.height(x, -z) + 0.5, mz); d.scale.setScalar(17 * q + 5); d.rotation.y = rnd(0, 6);
    }
  }

  handle(ev: SimEvent) {
    const P = this.particles, w = this.world!;
    switch (ev.type) {
      case 'cat': this.shake = 0.7; break;
      case 'trap': { this.shake = 0.9; const d = w.deck!; for (let i = 0; i < 16; i++) { const [x, z] = onShip(d.ship, ...landing(52 + rnd(0, 10), rnd(-3, 3))); P.add({ x, y: DECK_Y + 0.8, z, vx: rnd(-5, 5), vy: rnd(1, 4), vz: -20, life: rnd(0.6, 1.2), size: 1.4, grow: 6, r: 0.75, g: 0.75, b: 0.76, a: 0.35 }); } break; }
      case 'explosion': this.blast(ev.x, ev.y, ev.z, ev.size, ev.ground, ev.water); break;
      case 'hit':
        if (ev.metal) { for (let i = 0; i < 4; i++) P.add({ x: ev.x, y: ev.y, z: ev.z, vx: rnd(-34, 34), vy: rnd(0, 34), vz: rnd(-34, 34), lift: -60, life: 0.26, size: 0.55, r: 5, g: 3.2, b: 1.4, a: 1, add: true, tile: 1 }); P.add({ x: ev.x, y: ev.y, z: ev.z, life: 0.09, size: 2.6, r: 4, g: 2.6, b: 1.2, a: 0.9, add: true, tile: 1 }); }
        else { const c = ev.water ? [0.9, 0.95, 0.97] : [0.5, 0.43, 0.33]; P.add({ x: ev.x, y: ev.y + 1, z: ev.z, vy: ev.water ? 15 : 8, lift: -14, life: 0.7, size: 1, grow: 3.4, r: c[0], g: c[1], b: c[2], a: 0.62 }); }
        break;
      case 'flak':
        // A black puff with a spark in it, hanging where the shell burst.
        P.add({ x: ev.x, y: ev.y, z: ev.z, life: 0.09, size: 9, r: 5, g: 3.2, b: 1.6, a: 0.95, add: true, tile: 1, fadeIn: 0 });
        for (let i = 0; i < 7; i++) P.add({ x: ev.x, y: ev.y, z: ev.z, vx: rnd(-15, 15), vy: rnd(-12, 12), vz: rnd(-15, 15), drag: 3, life: rnd(1.4, 2.8), size: 2.6, grow: 4.6, r: 0.07, g: 0.07, b: 0.075, a: 0.72, spin: rnd(-0.5, 0.5), fadeIn: 0 });
        for (let i = 0; i < 6; i++) P.add({ x: ev.x, y: ev.y, z: ev.z, vx: rnd(-70, 70), vy: rnd(-50, 50), vz: rnd(-70, 70), drag: 2, life: 0.3, size: 0.6, r: 5, g: 3, b: 1.2, a: 1, add: true, tile: 1, fadeIn: 0 });
        break;
      case 'ignite':
        // The motor lights in mid-air: a flash, and a ball of smoke that is blown back.
        P.add({ x: ev.x, y: ev.y, z: ev.z, life: 0.12, size: 15, r: 4.4, g: 3, b: 1.6, a: 0.9, add: true, tile: 1, fadeIn: 0 });
        for (let i = 0; i < 16; i++) P.add({ x: ev.x, y: ev.y, z: ev.z, vx: rnd(-16, 16), vy: rnd(-16, 9), vz: rnd(-16, 16), drag: 2.2, life: rnd(0.9, 1.9), size: 2, grow: 9, r: 0.92, g: 0.91, b: 0.9, a: 0.5, spin: rnd(-0.6, 0.6) });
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
