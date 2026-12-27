import * as THREE from 'three/webgpu';
import { both, box, canvasTexture, cyl, loft, merge, numbers, outward, surface, tube, weather, type SurfaceDef, type UvFrame } from './kit.ts';

type Mats = Record<string, THREE.Material>;
const cache = new Map<string, any>();
const once = <T>(k: string, f: () => T): T => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as T; };

export interface UnitModel {
  root: THREE.Group;
  /** Per-frame animation: rotors, antennas, turrets. */
  update?(t: number, aim: number): void;
  /** The part an explosion throws clear: a turret, an antenna. */
  top?: THREE.Object3D;
}

const mats = () => once('mats', (): Mats => {
  const paint = (base: string, blotches: string[], seed: number) => canvasTexture(512, 512, (c) => {
    c.fillStyle = base; c.fillRect(0, 0, 512, 512);
    let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    blotches.forEach((b) => { c.fillStyle = b; for (let i = 0; i < 9; i++) { c.beginPath(); const x = rnd() * 512, y = rnd() * 512; for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.28, q = 30 + rnd() * 70; c.lineTo(x + Math.cos(a) * q * 1.5, y + Math.sin(a) * q); } c.fill(); } });
    weather(c, 512, 512, 1.2, seed);
  });
  return {
    army: new THREE.MeshStandardNodeMaterial({ map: paint('#59603f', ['#6b6a48', '#3e4630'], 11), roughness: 0.85 }),
    ours: new THREE.MeshStandardNodeMaterial({ map: paint('#b59d74', ['#a98f66', '#c0aa84'], 17), roughness: 0.9 }),
    panel: new THREE.MeshStandardNodeMaterial({ color: 0xe0571c, roughness: 0.8 }),
    dark: new THREE.MeshStandardNodeMaterial({ color: 0x17191a, roughness: 0.8 }),
    metal: new THREE.MeshStandardNodeMaterial({ color: 0x5d615f, roughness: 0.45, metalness: 0.7 }),
    navy: new THREE.MeshStandardNodeMaterial({ map: paint('#7f8a90', ['#76828a'], 5), roughness: 0.6, metalness: 0.15 }),
    deck: new THREE.MeshStandardNodeMaterial({ color: 0x5c4a42, roughness: 0.9 }),
    glass: new THREE.MeshStandardNodeMaterial({ color: 0x0c1418, roughness: 0.12, metalness: 0.7 }),
    concrete: new THREE.MeshStandardNodeMaterial({ map: paint('#8d8a80', ['#97948a', '#7e7b72'], 21), roughness: 0.95 }),
    earth: new THREE.MeshStandardNodeMaterial({ map: paint('#5a5240', ['#6a6350', '#474334'], 27), roughness: 1 }),
    tank: new THREE.MeshStandardNodeMaterial({ color: 0xb9b6a8, roughness: 0.55, metalness: 0.25 }),
    heli: new THREE.MeshStandardNodeMaterial({ map: paint('#6b6a4c', ['#4a5138', '#7d7656'], 33), roughness: 0.75 }),
    nozzle: new THREE.MeshStandardNodeMaterial({ color: 0x5a4d44, roughness: 0.4, metalness: 0.85, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 2.1, 0.9), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    disc: new THREE.MeshBasicNodeMaterial({ color: 0x11140f, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide }),
  };
});

function assemble(parts: [THREE.BufferGeometry, THREE.Material, boolean?][]): THREE.Group {
  const g = new THREE.Group();
  for (const [geo, mat, shadow] of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow !== false; m.receiveShadow = shadow !== false; g.add(m); }
  return g;
}

// ------------------------------------------------------------------ Su-35: 21.9 m long, 14.7 m span

const SF: UvFrame = { length: 21.9, halfWidth: 7.8 }, SC = 12;
function flankerParts() {
  return once('flanker', () => {
    const body = loft([
      { X: 0, w: 0.02, y: -0.55, top: 0.02, bot: 0.02 }, { X: 0.8, w: 0.38, y: -0.5, top: 0.36, bot: 0.34 }, { X: 2.2, w: 0.72, y: -0.35, top: 0.66, bot: 0.64 },
      { X: 3.8, w: 0.86, y: -0.15, top: 0.74, bot: 0.78 }, { X: 5.6, w: 0.88, y: 0.02, top: 0.78, bot: 0.8 }, { X: 7.6, w: 1.0, y: 0.12, top: 0.86, bot: 0.55, nt: 1.9 },
      { X: 10, w: 1.3, y: 0.14, top: 0.78, bot: 0.4, nt: 1.8 }, { X: 13, w: 1.4, y: 0.14, top: 0.56, bot: 0.4, nt: 1.8 }, { X: 16.5, w: 1.0, y: 0.12, top: 0.42, bot: 0.4 },
      { X: 18.6, w: 0.42, y: 0.08, top: 0.32, bot: 0.32 }, { X: 21.2, w: 0.2, y: 0.08, top: 0.18, bot: 0.18 }, { X: 21.9, w: 0.04, y: 0.08, top: 0.04, bot: 0.04 },
    ], SF, 32);
    const nacelle = loft([
      { X: 8.1, x: 1.55, w: 0.62, y: -0.55, top: 0.52, bot: 0.72, nt: 5, nb: 4 }, { X: 10, x: 1.55, w: 0.66, y: -0.5, top: 0.56, bot: 0.76, nt: 4, nb: 3.4 },
      { X: 13, x: 1.5, w: 0.72, y: -0.32, top: 0.66, bot: 0.76, nt: 2.6, nb: 2.4 }, { X: 16.4, x: 1.42, w: 0.74, y: -0.12, top: 0.72, bot: 0.74 }, { X: 18.2, x: 1.38, w: 0.66, y: -0.08, top: 0.66, bot: 0.66 },
    ], SF, 24, { capFront: false });
    // The ogival root extension that gives the Flanker its cobra-hood outline.
    const hood: [number, number][] = [[0.6, 4.3], [0.95, 5.3], [1.25, 6.4], [1.6, 7.3], [2.05, 8.1], [2.4, 8.7]];
    const strakes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < hood.length - 1; i++) {
      const [x0, X0] = hood[i], [x1, X1] = hood[i + 1];
      strakes.push(...both(surface({ rootLE: [x0, 0.16, X0], tipLE: [x1, 0.13, X1], tipTE: [x1, 0.13, 14], rootTE: [x0, 0.16, 14], thick: 0.22, tipThick: 0.14 }, SF)));
    }
    const wing: SurfaceDef = { rootLE: [2.3, 0.12, 8.6], tipLE: [7.25, 0.05, 12.75], tipTE: [7.25, 0.05, 14.35], rootTE: [2.3, 0.12, 14.9], thick: 0.3, tipThick: 0.08 };
    const stab: SurfaceDef = { rootLE: [2.15, -0.05, 16.4], tipLE: [4.9, -0.05, 18.9], tipTE: [4.9, -0.05, 20.0], rootTE: [2.15, -0.05, 19.7], thick: 0.16 };
    const fin: SurfaceDef = { rootLE: [2.12, 0.4, 14.5], tipLE: [2.2, 3.5, 17.3], tipTE: [2.2, 3.5, 18.7], rootTE: [2.12, 0.4, 18.3], thick: 0.2, side: true };
    const finG = surface(fin, SF); finG.userData.side = true;
    const boom = tube(0.16, 0.12, 3.6, 2.1, 0.02, 17.6);
    const rail = tube(0.07, 0.07, 2.6, 7.3, 0.05, 13.4, 8);
    const skin = merge([outward(body), ...both(outward(nacelle, 1.5, -0.3)), ...strakes, ...both(surface(wing, SF)), ...both(surface(stab, SF)), ...both(boom), ...both(rail)], SC);
    const canopy = loft([{ X: 3.3, w: 0.03, y: 0.35, top: 0.02, bot: 0.02 }, { X: 4.0, w: 0.34, y: 0.42, top: 0.42, bot: 0.1 }, { X: 4.9, w: 0.42, y: 0.52, top: 0.56, bot: 0.1 }, { X: 6.0, w: 0.36, y: 0.62, top: 0.4, bot: 0.1 }, { X: 6.9, w: 0.1, y: 0.72, top: 0.16, bot: 0.05 }], SF, 20);
    const noz = tube(0.64, 0.5, 1.1, 1.38, -0.08, 18.7, 22, true);
    const glow = new THREE.CircleGeometry(0.46, 18); glow.translate(1.38, -0.08, 19.1 - SC);
    const glow2 = glow.clone(); glow2.translate(-2.76, 0, 0);
    const duct = tube(0.5, 0.4, 0.8, 1.55, -0.62, 8.9, 14);
    const tex = canvasTexture(1024, 1024, (c) => {
      c.fillStyle = '#7f929e'; c.fillRect(0, 0, 1024, 1024);
      const poly = (col: string, p: number[]) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i] * 1024, p[i + 1] * 1024); c.fill(); };
      for (const m of [0, 1]) {
        const f = (p: number[]) => p.map((v, i) => (i % 2 ? v : m ? 1 - v : v));
        poly('#5d7282', f([0.02, 0.6, 0.16, 0.46, 0.24, 0.55, 0.15, 0.7, 0.04, 0.72])); poly('#94a5ae', f([0.26, 0.42, 0.36, 0.36, 0.4, 0.56, 0.3, 0.62]));
        poly('#5d7282', f([0.33, 0.62, 0.45, 0.58, 0.46, 0.78, 0.36, 0.8])); poly('#5d7282', f([0.17, 0.84, 0.3, 0.78, 0.28, 0.93]));
      }
      for (const m of [-1, 1]) for (const [col, r] of [['#e4e6e3', 0.74], ['#b3231f', 0.6]] as const) poly(col, Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.2832, d = i % 2 ? r * 0.4 : r; return [0.5 + (m * 5.1 + Math.sin(a) * d) / 15.6, (12.7 - Math.cos(a) * d) / 21.9]; }).flat());
      poly('#5d7282', [0.45, 0.08, 0.55, 0.1, 0.56, 0.24, 0.44, 0.2]);
      poly('#4a545a', [0.485, 0, 0.515, 0, 0.53, 0.035, 0.47, 0.035]);
      weather(c, 1024, 1024, 1.5, 8);
      c.strokeStyle = 'rgba(34,42,48,0.55)'; c.lineWidth = 1.6;
      for (const m of [1, -1]) for (const l of [[2.4, 13.6, 7.2, 13.5], [2.3, 9.6, 7.2, 13.2], [4.6, 11, 4.6, 14.2], [1.0, 7, 1.0, 16], [0, 7.4, 1.6, 7.6], [0, 12.6, 2.2, 12.8]]) {
        c.beginPath(); c.moveTo((0.5 + (m * l[0]) / 15.6) * 1024, (l[1] / 21.9) * 1024); c.lineTo((0.5 + (m * l[2]) / 15.6) * 1024, (l[3] / 21.9) * 1024); c.stroke();
      }
    });
    const mat = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.55, metalness: 0.25 });
    return {
      no: numbers(outward(body), SC, ['07', '24', '51', '68'], '#c22a22', 5.9, 0.4, 0.36, 0.3), skin, fins: merge(both(finG), SC), canopy: merge([outward(canopy, 0, 0.6)], SC), noz: merge(both(noz), SC), duct: merge(both(duct), SC), glow: merge([glow, glow2]), mat,
      finMat: new THREE.MeshStandardNodeMaterial({ color: 0x66798a, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide }),
    };
  });
}
export const FLANKER_NOZZLES: [number, number, number][] = [[-1.38, -0.08, 19.3 - SC], [1.38, -0.08, 19.3 - SC]];
export const FLANKER_TIP: [number, number, number] = [7.3, 0.05, 14 - SC];

export function makeFlanker(parked = false): UnitModel {
  const p = flankerParts(), m = mats();
  const parts: [THREE.BufferGeometry, THREE.Material, boolean?][] = [[p.skin, p.mat], p.no(), [p.fins, p.finMat], [p.canopy, m.glass], [p.noz, m.nozzle], [p.duct, m.dark]];
  if (!parked) parts.push([p.glow, m.glow, false]);
  const root = assemble(parts);
  if (parked) root.children.forEach((c) => c.position.set(0, 1.9, 0));
  return { root };
}

// ------------------------------------------------------------------ Mi-24: 17.5 m fuselage, 17.3 m rotor

export function makeHind(): UnitModel {
  const m = mats(), f: UvFrame = { length: 17.5, halfWidth: 4 }, c = 6.4;
  const g = once('hind', () => {
    const body = loft([
      { X: 0, w: 0.2, y: -0.5, top: 0.25, bot: 0.3 }, { X: 0.9, w: 0.62, y: -0.4, top: 0.7, bot: 0.6, nb: 2.6 }, { X: 2.2, w: 0.74, y: -0.2, top: 0.9, bot: 0.85, nb: 2.8 },
      { X: 4, w: 0.85, y: 0, top: 1.05, bot: 1.05, nt: 2.6, nb: 3 }, { X: 7, w: 0.88, y: 0.05, top: 1.1, bot: 1.05, nt: 2.6, nb: 3 }, { X: 9, w: 0.6, y: 0.35, top: 0.75, bot: 0.8 },
      { X: 11, w: 0.32, y: 0.6, top: 0.38, bot: 0.4 }, { X: 15.6, w: 0.17, y: 0.8, top: 0.25, bot: 0.25 },
    ], f, 24);
    const engines = loft([{ X: 3.6, x: 0.42, w: 0.3, y: 1.2, top: 0.32, bot: 0.3 }, { X: 5, x: 0.44, w: 0.36, y: 1.22, top: 0.38, bot: 0.3 }, { X: 7.6, x: 0.36, w: 0.3, y: 1.15, top: 0.32, bot: 0.3 }], f, 14);
    const wing: SurfaceDef = { rootLE: [0.7, 0.2, 5.2], tipLE: [3.3, -0.45, 5.8], tipTE: [3.3, -0.45, 6.9], rootTE: [0.7, 0.2, 7.1], thick: 0.24 };
    const fin = surface({ rootLE: [0, 0.8, 14.4], tipLE: [0.12, 3.2, 16.6], tipTE: [0.12, 3.2, 17.4], rootTE: [0, 0.8, 16.2], thick: 0.2 }, f);
    const stab: SurfaceDef = { rootLE: [0.1, 0.8, 14.2], tipLE: [1.6, 0.8, 14.7], tipTE: [1.6, 0.8, 15.4], rootTE: [0.1, 0.8, 15.4], thick: 0.1 };
    const pods = [...both(tube(0.24, 0.24, 1.9, 1.7, -0.45, 6.2, 12)), ...both(tube(0.24, 0.24, 1.9, 2.6, -0.66, 6.2, 12))];
    const bubble = (X: number, y: number, r: number) => { const s = new THREE.SphereGeometry(r, 16, 10); s.scale(0.95, 0.9, 1.25); s.translate(0, y, X); return s; };
    const blade = (i: number, n: number, l: number) => { const b = box(0.3, 0.05, l, 0, 0, l / 2 + 0.3); b.rotateY((i / n) * Math.PI * 2); return b; };
    return {
      body: merge([outward(body), ...both(outward(engines, 0.42, 1.2)), ...both(surface(wing, f)), fin, ...both(surface(stab, f))], c),
      dark: merge([...pods, box(0.12, 0.12, 1.2, 0, -1.0, 0.8)], c), glass: merge([bubble(1.5, 0.1, 0.55), bubble(2.75, 0.62, 0.6)], c),
      rotor: merge([...[0, 1, 2, 3, 4].map((i): THREE.BufferGeometry => blade(i, 5, 8.2)), cyl(0.35, 0.35, 0.4)]), disc: new THREE.CircleGeometry(8.5, 40).rotateX(-Math.PI / 2),
    };
  });
  const root = assemble([[g.body, m.heli], [g.dark, m.dark], [g.glass, m.glass]]);
  const rotor = new THREE.Mesh(g.rotor, m.dark); rotor.position.set(0, 1.95, 5.4 - c); rotor.castShadow = true; root.add(rotor);
  const disc = new THREE.Mesh(g.disc, m.disc); disc.position.copy(rotor.position); root.add(disc);
  return { root, update: (t) => { rotor.rotation.y = -t * 26; } };
}

// ------------------------------------------------------------------ vehicles

const wheels = (n: number, len: number, w: number, r = 0.55) => {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const g = cyl(r, r, 0.42, 12); g.rotateZ(Math.PI / 2); g.translate((s * w) / 2, r, -len / 2 + 0.9 + (i * (len - 1.8)) / (n - 1)); out.push(g); }
  return out;
};
const truckBase = (len: number, w: number, axles: number) => ({
  army: [box(w, 0.35, len, 0, 1.05, 0), box(w, 1.5, 1.9, 0, 1.95, -len / 2 + 1.0)],
  dark: [...wheels(axles, len, w - 0.35)], glass: [box(w * 0.9, 0.62, 0.12, 0, 2.25, -len / 2 + 0.02)],
});

export function makeTruck(): UnitModel {
  const m = mats();
  const g = once('truck', () => { const b = truckBase(7.4, 2.5, 3); const cover = cyl(1.25, 1.25, 4.6, 12); cover.rotateX(Math.PI / 2); cover.scale(1, 0.8, 1); cover.translate(0, 1.9, 1.3); return { a: merge([...b.army, box(2.5, 1.0, 4.6, 0, 1.6, 1.3), cover]), d: merge(b.dark), g: merge(b.glass) }; });
  return { root: assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]) };
}

export function makeTel(): UnitModel {
  const m = mats();
  const g = once('tel', () => {
    const b = truckBase(12.6, 3.1, 4);
    const tubes = [-0.62, 0.62].flatMap((x) => [-0.62, 0.62].map((z) => { const t = cyl(0.52, 0.52, 7.6, 14); t.translate(x, 5.1, 4.9 + z * 1.05); return t; }));
    const caps = [-0.62, 0.62].flatMap((x) => [-0.62, 0.62].map((z) => { const t = cyl(0.54, 0.54, 0.25, 14); t.translate(x, 8.95, 4.9 + z * 1.05); return t; }));
    return { a: merge([...b.army, box(2.6, 0.9, 4, 0, 1.6, -1.6), ...tubes, box(2.8, 0.5, 3, 0, 1.5, 4.8)]), d: merge([...b.dark, ...caps]), g: merge(b.glass) };
  });
  return { root: assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]) };
}

export function makeSamRadar(): UnitModel {
  const m = mats();
  const g = once('samr', () => {
    const b = truckBase(11, 3.1, 4);
    return {
      a: merge([...b.army, box(2.9, 1.9, 3.6, 0, 2.2, -1.2)]), d: merge(b.dark), g: merge(b.glass),
      head: merge([box(3.6, 4.4, 0.55, 0, 3.0, 0, 0, -0.42), box(1.8, 1.2, 1.8, 0, 0.5, 0.4)]), face: merge([box(3.2, 4.0, 0.12, 0, 3.12, -0.3, 0, -0.42)]),
    };
  });
  const root = assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]);
  const head = assemble([[g.head, m.army], [g.face, m.metal]]); head.position.set(0, 1.6, 3.2); root.add(head);
  return { root, top: head, update: (_t, aim) => { head.rotation.y = aim; } };
}

export function makeEwr(): UnitModel {
  const m = mats();
  const g = once('ewr', () => {
    const b = truckBase(11, 3.1, 4), bars: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) bars.push(box(12, 0.12, 0.12, 0, 0.4 + i * 0.85, 0));
    for (let i = 0; i < 13; i++) bars.push(box(0.1, 5.4, 0.1, -6 + i, 2.95, 0));
    return { a: merge([...b.army, box(2.9, 1.6, 6, 0, 2.0, 1.6)]), d: merge(b.dark), g: merge(b.glass), mast: merge([(() => { const c = cyl(0.3, 0.45, 5, 10); c.translate(0, 5.2, 0); return c; })()]), dish: merge([...bars, box(11.8, 5.2, 0.05, 0, 2.95, 0.12), box(1.2, 0.8, 1.4, 0, 0.2, 0.6)]) };
  });
  const root = assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass], [g.mast, m.metal]]);
  const dish = assemble([[g.dish, m.metal]]); dish.position.y = 7.4; dish.rotation.x = -0.12; root.add(dish);
  return { root, top: dish, update: (t) => { dish.rotation.y = t * 1.15; } };
}

export function makeZsu(): UnitModel {
  const m = mats();
  const g = once('zsu', () => {
    const tracks = [-1, 1].map((s) => box(0.6, 0.95, 6.4, s * 1.25, 0.5, 0));
    const barrels = [-0.55, -0.35, 0.35, 0.55].map((x) => { const b = cyl(0.055, 0.075, 2.8, 8); b.rotateX(-Math.PI / 2 + 0.62); b.translate(x, 0.95, -2.2); return b; });
    const dish = cyl(0.75, 0.2, 0.32, 16); dish.rotateX(-Math.PI / 2 + 0.4); dish.translate(0, 1.9, 0.9);
    return { a: merge([box(2.2, 0.85, 6.5, 0, 1.1, 0), box(2.6, 0.3, 6.3, 0, 1.25, 0)]), d: merge(tracks), t: merge([box(2.5, 0.95, 2.9, 0, 0.5, 0.2), box(1.6, 0.55, 0.9, 0, 0.75, -1.3)]), b: merge([...barrels, dish]) };
  });
  const root = assemble([[g.a, m.army], [g.d, m.dark]]);
  const turret = assemble([[g.t, m.army], [g.b, m.metal]]); turret.position.y = 1.5; root.add(turret);
  return { root, top: turret, update: (_t, aim) => { turret.rotation.y = aim; } };
}

/** Hull plus a turret that follows the target. */
function turreted(hull: [THREE.BufferGeometry, THREE.Material][], turret: [THREE.BufferGeometry, THREE.Material][], y: number, z: number): UnitModel {
  const root = assemble(hull), top = assemble(turret); top.position.set(0, y, z); root.add(top);
  return { root, top, update: (_t, aim) => { top.rotation.y = aim; } };
}
const tracks = (len: number, w: number, n: number, r: number) => {
  const out: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) { out.push(box(0.56, r * 1.7, len * 0.86, s * w, r, 0.1), box(0.5, 0.3, len, s * w, r * 1.7, 0)); for (let i = 0; i < n; i++) { const c = cyl(r, r, 0.62, 14); c.rotateZ(Math.PI / 2); c.translate(s * w, r, -len * 0.4 + (i * len * 0.8) / (n - 1)); out.push(c); } }
  return out;
};

/** T-72: low hull, round turret, very long gun. */
export function makeTank(): UnitModel {
  const m = mats();
  const g = once('tank', () => {
    const nose = box(3.0, 0.75, 1.5, 0, 1.15, -3.0, 0, 0.42), dome = new THREE.SphereGeometry(1.32, 22, 10, 0, 6.283, 0, 1.5708); dome.scale(1, 0.6, 1.12); dome.translate(0, 0.05, 0.1);
    const bricks: THREE.BufferGeometry[] = []; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) bricks.push(box(0.5, 0.3, 0.36, s * (0.42 + i * 0.24), 0.34, -1.24 + i * 0.26, s * -0.55));
    const gun = tube(0.075, 0.1, 5.2, 0, 0.36, -3.7, 10), sleeve = tube(0.13, 0.13, 0.9, 0, 0.36, -3.3, 10);
    const drums = [-0.75, 0.75].map((x) => { const c = cyl(0.3, 0.3, 1.2, 12); c.rotateZ(Math.PI / 2); c.translate(x, 1.6, 3.45); return c; });
    return {
      a: merge([box(2.3, 0.75, 6.3, 0, 1.15, 0.2), nose, box(3.5, 0.12, 6.4, 0, 1.52, 0.1), ...[-1, 1].map((s) => box(0.07, 0.55, 5.6, s * 1.76, 1.2, 0.1)), ...drums]),
      d: merge([...tracks(6.6, 1.42, 6, 0.42), box(1.9, 0.06, 1.6, 0, 1.62, 2.1)]), t: merge([dome, ...bricks, box(0.9, 0.5, 0.6, 0, 0.35, 1.5), sleeve]), b: merge([gun, (() => { const c = cyl(0.34, 0.34, 0.2, 12); c.translate(-0.5, 0.86, 0.2); return c; })(), tube(0.05, 0.05, 1.3, 0.5, 1.12, -0.2, 6)]),
    };
  });
  return turreted([[g.a, m.army], [g.d, m.dark]], [[g.t, m.army], [g.b, m.dark]], 1.55, 0);
}

/** BMP-2: sharp nose, small turret with a thin 30 mm gun, missile tube on top. */
export function makeBmp(): UnitModel {
  const m = mats();
  const g = once('bmp', () => {
    const hull = new THREE.BufferGeometry(), W = 1.5, v = [[-W, 0.75, -3.3], [W, 0.75, -3.3], [-W, 1.75, -1.0], [W, 1.75, -1.0], [-W, 1.85, 3.2], [W, 1.85, 3.2], [-W, 0.55, 3.2], [W, 0.55, 3.2], [-W, 0.45, -2.5], [W, 0.45, -2.5]];
    const f = [[0, 2, 3], [0, 3, 1], [2, 4, 5], [2, 5, 3], [4, 6, 7], [4, 7, 5], [0, 1, 9], [0, 9, 8], [0, 8, 6], [0, 6, 4], [0, 4, 2], [1, 3, 5], [1, 5, 7], [1, 7, 9], [8, 9, 7], [8, 7, 6]];
    hull.setAttribute('position', new THREE.Float32BufferAttribute(f.flat().flatMap((i) => v[i]), 3)); hull.setAttribute('uv', new THREE.Float32BufferAttribute(f.flat().flatMap((i) => [v[i][0] / 4 + 0.5, v[i][2] / 7 + 0.5]), 2)); hull.computeVertexNormals();
    const cone = cyl(0.78, 1.12, 0.62, 20); cone.translate(0, 0.3, 0);
    return { a: merge([hull, ...[-1, 1].map((s) => box(0.06, 0.5, 5.6, s * 1.6, 1.35, 0.2))]), d: merge([...tracks(6.2, 1.28, 6, 0.36), box(1.1, 0.05, 1.3, -0.4, 1.86, 2.2)]), t: merge([cone]), b: merge([tube(0.05, 0.06, 2.5, 0, 0.4, -2, 8), tube(0.09, 0.09, 1.2, 0, 0.82, 0, 8)]) };
  });
  return turreted([[g.a, m.army], [g.d, m.dark]], [[g.t, m.army], [g.b, m.dark]], 1.8, 0.2);
}

/** Pickup with a heavy machine gun on the bed. */
export function makeTechnical(): UnitModel {
  const m = mats();
  const g = once('technical', () => ({
    a: merge([box(1.85, 0.62, 5.2, 0, 0.85, 0), box(1.7, 0.62, 1.7, 0, 1.45, -0.45), ...[-1, 1].map((s) => box(0.08, 0.42, 2.1, s * 0.88, 1.35, 1.5)), box(1.8, 0.42, 0.08, 0, 1.35, 2.55)]),
    d: merge([...wheels(2, 4.9, 1.65, 0.42), box(1.72, 0.4, 1.3, 0, 1.52, -0.45)]),
    t: merge([box(0.42, 0.85, 0.3, 0, 0.75, 0.55), (() => { const s = new THREE.SphereGeometry(0.17, 8, 6); s.translate(0, 1.34, 0.55); return s; })()]), b: merge([box(0.12, 0.9, 0.12, 0, 0.45, 0), tube(0.045, 0.05, 2.2, 0, 1.0, -0.8, 8), box(0.24, 0.24, 0.9, 0, 1.0, 0.05), box(0.8, 0.6, 0.06, 0, 1.0, -0.35)]),
  }));
  return turreted([[g.a, m.tank], [g.d, m.dark]], [[g.t, m.army], [g.b, m.dark]], 1.15, 1.35);
}

/** M-ATV: our armoured truck, with an orange recognition panel on the roof. */
export function makeMrap(): UnitModel {
  const m = mats();
  const g = once('mrap', () => ({
    a: merge([box(2.3, 1.35, 3.0, 0, 2.0, 0.1), box(2.1, 0.8, 1.6, 0, 1.6, -2.1), box(2.2, 0.75, 1.5, 0, 1.6, 2.3), box(1.5, 0.35, 5.8, 0, 0.95, 0)]),
    d: merge([...wheels(2, 5.6, 2.1, 0.62), box(1.9, 0.5, 0.08, 0, 2.3, -1.42), ...[-1, 1].map((s) => box(0.06, 0.45, 1.9, s * 1.16, 2.3, 0.1))]), p: merge([box(1.5, 0.05, 0.9, 0, 2.0, 2.4)]),
    t: merge([box(1.15, 0.5, 0.08, 0, 0.35, -0.5), box(0.08, 0.5, 1, 0.55, 0.35, 0), box(0.08, 0.5, 1, -0.55, 0.35, 0)]), b: merge([tube(0.04, 0.05, 1.7, 0, 0.5, -1.0, 8), box(0.35, 0.5, 0.3, 0, 0.35, 0.2)]),
  }));
  return turreted([[g.a, m.ours], [g.d, m.dark], [g.p, m.panel]], [[g.t, m.ours], [g.b, m.dark]], 2.7, 0.1);
}

/** Eight-wheeled supply truck with crates on the bed. */
export function makeHauler(): UnitModel {
  const m = mats();
  const g = once('hauler', () => ({
    a: merge([box(2.4, 1.5, 1.9, 0, 2.05, -3.9), box(2.4, 0.3, 9.4, 0, 1.3, 0.2), box(2.1, 1.2, 2.1, 0, 2.1, -1.0), box(2.1, 1.3, 2.4, 0, 2.15, 1.6), box(2.0, 0.9, 1.5, 0, 1.95, 3.9)]),
    d: merge([...wheels(2, 4.2, 2.2, 0.66).map((w) => w.translate(0, 0, -3)), ...wheels(2, 3.6, 2.2, 0.66).map((w) => w.translate(0, 0, 3)), box(2.1, 0.7, 0.1, 0, 2.35, -4.86)]), p: merge([box(1.4, 0.05, 0.9, 0, 2.83, 1.6)]),
  }));
  return { root: assemble([[g.a, m.ours], [g.d, m.dark], [g.p, m.panel]]) };
}

export function makeManpad(): UnitModel {
  const m = mats();
  const g = once('manpad', () => {
    const man = (x: number, z: number, h = 1.8) => [box(0.42, h * 0.45, 0.3, x, h * 0.62, z), box(0.36, h * 0.42, 0.28, x, h * 0.21, z), (() => { const s = new THREE.SphereGeometry(0.17, 8, 6); s.translate(x, h * 0.93, z); return s; })()];
    const launcher = cyl(0.08, 0.08, 1.7, 8); launcher.rotateX(-0.75); launcher.translate(0.2, 1.9, -0.25);
    const jeep = [box(1.9, 0.7, 4.2, 3, 0.95, 1), box(1.7, 0.7, 1.7, 3, 1.6, 0.8), ...wheels(2, 4.2, 1.7, 0.42).map((w) => w.translate(3, 0, 1))];
    return { a: merge([...man(0, 0), ...man(1.1, 0.8, 1.4), ...jeep]), d: merge([launcher]) };
  });
  return { root: assemble([[g.a, m.army], [g.d, m.dark]]) };
}

export function makeFuel(): UnitModel {
  const m = mats();
  const g = once('fuel', () => { const t = cyl(4.6, 4.6, 5.4, 32); t.translate(0, 2.7, 0); const roof = new THREE.ConeGeometry(4.65, 0.8, 32); roof.translate(0, 5.8, 0); return { t: merge([t, roof]), d: merge([box(0.5, 5.6, 0.12, 0, 2.8, 4.65), box(12.4, 0.8, 0.25, 0, 0.4, 6.2), box(12.4, 0.8, 0.25, 0, 0.4, -6.2), box(0.25, 0.8, 12.4, 6.2, 0.4, 0), box(0.25, 0.8, 12.4, -6.2, 0.4, 0)]) }; });
  return { root: assemble([[g.t, m.tank], [g.d, m.concrete]]) };
}

export function makeShelter(): UnitModel {
  const m = mats();
  const g = once('shelter', () => {
    const arch = new THREE.CylinderGeometry(7.2, 7.8, 17, 24, 1, false, Math.PI / 2, Math.PI); arch.rotateX(Math.PI / 2); arch.scale(1, 0.82, 1);
    const ends = [box(11, 4.6, 0.8, 0, 2.3, 8.6), box(11, 4.6, 0.8, 0, 2.3, -8.6)];
    return { c: merge([arch, ...ends, box(17.5, 1.1, 18, 0, 0.55, 0), box(1.2, 5.8, 1.6, 6.2, 2.9, 9), box(1.2, 5.8, 1.6, -6.2, 2.9, 9)]), d: merge([box(9.4, 4.4, 0.3, 0, 2.2, 9.1), box(0.8, 0.8, 1.2, 3, 6.3, 3), box(0.8, 0.8, 1.2, -3, 6.3, -3)]) };
  });
  return { root: assemble([[g.c, m.concrete], [g.d, m.dark]]) };
}

/** Command bunker: a concrete block dug into an earth bank, with a blast door, vents, masts and a dish. */
export function makeBunker(): UnitModel {
  const m = mats();
  const g = once('bunker', () => {
    const bank = new THREE.CylinderGeometry(9.2, 14.2, 3.4, 4, 1); bank.rotateY(Math.PI / 4); bank.scale(1.15, 1, 0.95); bank.translate(0, 1.7, -1);
    const pole = (x: number, z: number, h: number) => { const c = cyl(0.09, 0.16, h, 6); c.translate(x, 4.4 + h / 2, z); return c; };
    const bowl = new THREE.SphereGeometry(1.5, 18, 6, 0, 6.283, 0, 0.85); bowl.rotateX(2.2); bowl.translate(4.6, 7.4, -3.2);
    return {
      e: merge([bank]), c: merge([box(12.5, 2.2, 10.5, 0, 4.1, -1.4), box(13.4, 0.5, 11.4, 0, 5.4, -1.4), box(6.4, 4.4, 7.2, 0, 2.2, 7), box(7.2, 0.6, 7.6, 0, 4.6, 7), ...[-1, 1].map((s) => box(1.0, 3.4, 6, s * 4.6, 1.7, 10.4, s * 0.28))]),
      d: merge([box(3.9, 3.3, 0.3, 0, 1.65, 10.7), box(1.6, 1.2, 1.6, -4, 6.2, -4), box(1.6, 1.2, 1.6, -1.4, 6.2, -4), box(12.7, 0.36, 0.2, 0, 4.3, 3.9)]),
      m: merge([pole(-5.2, 1.6, 9), pole(5.2, 1.8, 7), pole(4.6, -3.2, 2.4), box(2.2, 0.07, 0.07, -5.2, 12.6, 1.6), box(1.4, 0.07, 0.07, -5.2, 11.4, 1.6), bowl]),
    };
  });
  return { root: assemble([[g.e, m.earth], [g.c, m.concrete], [g.d, m.dark], [g.m, m.metal]]) };
}

const hull = (len: number, beam: number, free: number, f: UvFrame) => outward(loft([
  { X: 0, w: 0.05, y: free * 1.25, top: 0.05, bot: free * 0.7, nt: 6, nb: 1.6 }, { X: len * 0.12, w: beam * 0.26, y: free * 1.12, top: 0.06, bot: free * 1.3, nt: 8, nb: 1.7 },
  { X: len * 0.32, w: beam * 0.46, y: free, top: 0.06, bot: free * 1.5, nt: 8, nb: 2.2 }, { X: len * 0.7, w: beam * 0.5, y: free * 0.92, top: 0.06, bot: free * 1.5, nt: 8, nb: 2.6 }, { X: len, w: beam * 0.44, y: free * 0.9, top: 0.06, bot: free * 1.4, nt: 8, nb: 2.8 },
], f, 24), 0, 0);

export function makeBoat(): UnitModel {
  const m = mats();
  const g = once('boat', () => {
    const L = 19, f = { length: L, halfWidth: 4 };
    return { h: merge([hull(L, 5, 1.7, f).translate(0, 0, -L / 2), box(3.2, 1.9, 5, 0, 2.6, 0.6), box(2.4, 1.2, 2.6, 0, 4.0, 0.9)]), d: merge([box(3.24, 0.6, 3, 0, 3.0, -0.6), (() => { const c = cyl(0.07, 0.1, 3.4, 6); c.translate(0, 6.2, 1.4); return c; })(), box(2.4, 0.14, 0.3, 0, 7, 1.4), box(1.3, 1, 1.4, 0, 2.2, -4.6), box(0.12, 0.12, 2, 0.25, 2.6, -6), box(0.12, 0.12, 2, -0.25, 2.6, -6)]) };
  });
  return { root: assemble([[g.h, m.navy], [g.d, m.dark]]) };
}

export function makeCorvette(): UnitModel {
  const m = mats();
  const g = once('corvette', () => {
    const L = 52, f = { length: L, halfWidth: 9 };
    const mast = cyl(0.3, 1.2, 9, 8); mast.translate(0, 13, 0);
    const dome = new THREE.SphereGeometry(1.7, 16, 12); dome.translate(0, 14.6, 6);
    return {
      h: merge([hull(L, 10, 3.2, f).translate(0, 0, -L / 2), box(7.4, 3.2, 20, 0, 4.7, 1), box(6.4, 3, 8, 0, 7.7, -3), box(5, 2, 4.5, 0, 10, -2), box(4.6, 3, 6, 0, 7.5, 7), mast, dome, box(4, 1.4, 4, 0, 4.2, -15)]),
      deck: merge([box(8.4, 0.2, 12, 0, 3.1, 18)]), d: merge([box(6.5, 0.7, 6, 0, 8.6, -4.1), box(0.35, 0.35, 5, 0, 4.7, -18.6), box(3.4, 0.9, 3.4, 0, 6.6, 12), ...[-1.2, 0, 1.2].map((x) => tube(0.45, 0.45, 5, x, 7.6, 12, 10))]),
      dish: merge([box(5.6, 1.7, 0.3, 0, 0, 0)]),
    };
  });
  const root = assemble([[g.h, m.navy], [g.deck, m.deck], [g.d, m.dark]]);
  const dish = assemble([[g.dish, m.metal]]); dish.position.set(0, 18.2, 0); root.add(dish);
  return { root, update: (t) => { dish.rotation.y = t * 1.6; } };
}

// ------------------------------------------------------------------ munitions

export function makeMunition(kind: string): THREE.Mesh {
  const g = once('mun-' + kind, () => {
    const fins = (r: number, z: number, l: number, n = 4) => Array.from({ length: n }, (_, i) => { const b = box(0.02, r, l, 0, r / 2 + 0.05, z); b.rotateZ((i / n) * Math.PI * 2 + Math.PI / 4); return b; });
    const dart = (len: number, r: number, mid: number, tail: number) => [tube(r, r, len * 0.86, 0, 0, len * 0.07, 12), tube(0.01, r, len * 0.14, 0, 0, -len * 0.43, 12), ...fins(mid, 0, len * 0.09), ...fins(tail, len * 0.42, len * 0.08)];
    switch (kind) {
      case 'aim120': return merge(dart(3.66, 0.09, 0.2, 0.24));
      case 'aim9x': return merge(dart(3.0, 0.065, 0.1, 0.2));
      case 'aim54': return merge([tube(0.19, 0.19, 3.3, 0, 0, 0.35, 18), tube(0.01, 0.19, 0.75, 0, 0, -1.67, 18), ...fins(0.27, 0.72, 1.2), ...fins(0.3, 1.78, 0.34)]);
      case 'aim7': return merge(dart(3.66, 0.1, 0.42, 0.3));
      case 'gbu12': return merge([tube(0.137, 0.137, 1.9, 0, 0, 0.1, 14), tube(0.06, 0.137, 0.4, 0, 0, -1.05, 14), tube(0.055, 0.055, 0.5, 0, 0, -1.4, 10), ...fins(0.17, -1.22, 0.26), tube(0.137, 0.09, 0.5, 0, 0, 1.3, 14), ...fins(0.4, 1.32, 0.5)]);
      case 'aim9m': return merge(dart(2.87, 0.065, 0.24, 0.26));
      case 'agm88': return merge([...dart(4.17, 0.127, 0.42, 0.26)]);
      case 'agm65': return merge([tube(0.15, 0.15, 2.2, 0, 0, 0.15, 14), (() => { const g = new THREE.SphereGeometry(0.15, 12, 8); g.translate(0, 0, -0.95); return g; })(), ...fins(0.24, 0.85, 0.9)]);
      case 'agr20': return merge([tube(0.035, 0.035, 1.6, 0, 0, 0.1, 8), tube(0.005, 0.035, 0.22, 0, 0, -0.8, 8), ...fins(0.12, -0.45, 0.12), ...fins(0.1, 0.85, 0.12)]);
      case 'gbu39': return merge([tube(0.09, 0.09, 1.5, 0, 0, 0.1, 10), tube(0.01, 0.09, 0.3, 0, 0, -0.8, 10), box(1.4, 0.02, 0.12, 0, 0.1, 0.05), ...fins(0.18, 0.75, 0.2)]);
      case 'gbu53': return merge([tube(0.09, 0.09, 1.35, 0, 0, 0.12, 12), (() => { const g = new THREE.SphereGeometry(0.09, 12, 8); g.translate(0, 0, -0.56); return g; })(), box(1.66, 0.02, 0.11, 0, 0.09, -0.05), ...fins(0.17, 0.75, 0.2)]);
      case 'gbu24': return merge([tube(0.23, 0.23, 2.3, 0, 0, 0.1, 16), tube(0.12, 0.23, 0.5, 0, 0, -1.3, 16), tube(0.09, 0.09, 0.45, 0, 0, -1.75, 12), ...fins(0.3, -1.55, 0.36), tube(0.23, 0.15, 0.6, 0, 0, 1.55, 16), ...fins(0.62, 1.6, 0.6)]);
      case 'gbu31': return merge([tube(0.18, 0.23, 0.8, 0, 0, -1.2, 14), tube(0.23, 0.23, 1.4, 0, 0, -0.1, 14), tube(0.23, 0.14, 1.1, 0, 0, 1.15, 14), tube(0.02, 0.18, 0.35, 0, 0, -1.75, 14), ...fins(0.34, 1.5, 0.45), box(0.75, 0.03, 1.3, 0, 0, 0)]);
      case 'mk82': return merge([tube(0.13, 0.14, 0.9, 0, 0, -0.1, 12), tube(0.01, 0.13, 0.5, 0, 0, -0.8, 12), tube(0.14, 0.05, 0.6, 0, 0, 0.65, 12), ...fins(0.22, 0.85, 0.3)]);
      case 'decoy': return merge([tube(0.02, 0.08, 0.3, 0, 0, -0.5, 10), tube(0.08, 0.08, 0.7, 0, 0, 0, 10), ...fins(0.2, 0.3, 0.22)]);
      default: return merge(dart(kind === 'command' ? 6 : 3.4, kind === 'command' ? 0.24 : 0.09, 0.25, 0.4));
    }
  });
  const tone = ({ gbu31: 0x565c4c, agm65: 0x6d7156, gbu39: 0x8f979a, gbu53: 0x9aa2a4 } as Record<string, number>)[kind] ?? 0xc4c8c8;
  const mat = once('munmat-' + tone, () => new THREE.MeshStandardNodeMaterial({ color: tone, roughness: 0.5, metalness: 0.2 }));
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}
