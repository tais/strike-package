import * as THREE from 'three/webgpu';
import { bend, both, box, canvasTexture, coarse, cyl, foil, framed, glows, loft, merge, numbers, outward, painted, rod, slab, surface, tube, weather, type Section, type SurfaceDef, type UvFrame } from './kit.ts';

type Mats = Record<string, THREE.Material>;
const cache = new Map<string, any>();
const once = <T>(k: string, f: () => T): T => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as T; };

export interface UnitModel {
  root: THREE.Group;
  /** Per-frame animation: rotors, antennas, turrets. */
  update?(t: number, aim: number): void;
  /** The part an explosion throws clear: a turret, an antenna. */
  top?: THREE.Object3D;
  /** Stops one engine for good: no more glow, or a propeller that stands still. */
  stop?(engine: number): void;
}
/** Glowing nozzles, with and without each engine. */
export const GLOWS = new Map<string, THREE.BufferGeometry>();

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

const SF: UvFrame = { length: 21.9, halfWidth: 7.8 }, SC = 12.6;
function flankerParts(key = 'flanker') {
  return once(key, () => {
    // Measured from a three-view drawing: a drooping nose, a hood that widens into the wings, and wings that sweep back on both edges.
    const body = loft([
      { X: 0, w: 0.02, y: -0.55, top: 0.02, bot: 0.02 }, { X: 0.4, w: 0.2, y: -0.52, top: 0.2, bot: 0.17 }, { X: 1.3, w: 0.44, y: -0.38, top: 0.46, bot: 0.41 }, { X: 2.7, w: 0.65, y: -0.16, top: 0.68, bot: 0.64 }, { X: 4.2, w: 0.78, y: 0, top: 0.76, bot: 0.7 },
      { X: 6, w: 0.87, y: 0.1, top: 0.86, bot: 0.68 }, { X: 8, w: 0.98, y: 0.17, top: 0.92, bot: 0.52, nt: 1.9 }, { X: 10.4, w: 1.2, y: 0.17, top: 0.8, bot: 0.42, nt: 1.8 }, { X: 13, w: 1.25, y: 0.16, top: 0.6, bot: 0.4, nt: 1.8 }, { X: 16, w: 0.95, y: 0.1, top: 0.42, bot: 0.4 },
      { X: 18.2, w: 0.56, y: 0.04, top: 0.38, bot: 0.38, nt: 2.4, nb: 2.4 }, { X: 20.6, w: 0.42, y: 0.02, top: 0.3, bot: 0.3, nt: 2.4, nb: 2.4 }, { X: 21.4, w: 0.27, y: 0, top: 0.2, bot: 0.2 }, { X: 21.9, w: 0.04, y: 0, top: 0.04, bot: 0.04 },
    ], SF, 36);
    // The intakes hang below the wing, their lower lip well behind the upper one.
    const rake = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x, y, X + Math.max(0, 1 - (X - 8.8) / 2.6) * (0 - y) * 1.15]);
    const nacelle = rake(loft([
      { X: 8.8, x: 1.25, w: 0.56, y: -0.55, top: 0.54, bot: 0.72, nt: 7, nb: 6 }, { X: 10.6, x: 1.27, w: 0.62, y: -0.5, top: 0.56, bot: 0.74, nt: 4, nb: 4 },
      { X: 13.4, x: 1.28, w: 0.7, y: -0.32, top: 0.66, bot: 0.74, nt: 2.6, nb: 2.4 }, { X: 16.8, x: 1.24, w: 0.7, y: -0.12, top: 0.7, bot: 0.7 }, { X: 18.9, x: 1.21, w: 0.62, y: -0.08, top: 0.62, bot: 0.62 },
    ], SF, 26, { capFront: false }));
    const duct = rake(loft([{ X: 8.9, x: 1.25, w: 0.52, y: -0.55, top: 0.5, bot: 0.68, nt: 7, nb: 6 }, { X: 10.4, x: 1.25, w: 0.4, y: -0.5, top: 0.4, bot: 0.5 }], SF, 20, { smooth: 0 }));
    // The curved root extension that gives the Flanker its cobra-hood outline.
    const hood = foil(SF, [[0.6, 0.08, 3.6, 16, 0.24], [0.84, 0.09, 4.9, 16, 0.26], [1.09, 0.1, 6.55, 16, 0.28], [1.34, 0.11, 7.7, 16, 0.3], [1.58, 0.12, 8.7, 16, 0.32], [1.82, 0.13, 9.55, 16, 0.34], [2.03, 0.13, 10.2, 16, 0.36], [2.2, 0.13, 10.6, 15.9, 0.38]]);
    const wing = foil(SF, [[1.6, 0.13, 10.05, 15.7, 0.5], [2.2, 0.13, 10.6, 15.85, 0.46], [7.24, 0.05, 15.16, 17.16, 0.14]]);
    const stab = foil(SF, [[1.9, -0.04, 16.25, 19.85, 0.28], [4.34, -0.05, 18.75, 20.2, 0.13], [4.88, -0.05, 19.3, 19.72, 0.05]]);
    const fin: SurfaceDef = { rootLE: [2.12, 0.1, 14.4], tipLE: [2.2, 3.45, 17.4], tipTE: [2.2, 3.3, 18.35], rootTE: [2.12, 0.1, 18.0], thick: 0.2, side: true };
    const ventral: SurfaceDef = { rootLE: [2.05, -0.1, 15.9], tipLE: [2.12, -1.0, 16.6], tipTE: [2.12, -0.8, 17.7], rootTE: [2.05, -0.1, 17.8], thick: 0.08 };
    const finG = surface(fin, SF); finG.userData.side = true;
    const boom = loft([{ X: 14.6, x: 2.05, w: 0.2, y: 0.08, top: 0.18, bot: 0.24, nt: 3, nb: 3 }, { X: 18, x: 2.08, w: 0.17, y: 0, top: 0.16, bot: 0.2, nt: 3, nb: 3 }, { X: 19, x: 2.06, w: 0.05, y: 0, top: 0.05, bot: 0.05 }], SF, 14);
    const rail = tube(0.07, 0.07, 3.3, 7.3, 0.05, 15.5, 8), probe = tube(0.015, 0.04, 0.8, 0, -0.55, -0.35, 6);
    const lid: Section[] = [{ X: 3.4, w: 0.04, y: 0.5, top: 0.03, bot: 0.05 }, { X: 4.0, w: 0.36, y: 0.58, top: 0.4, bot: 0.2 }, { X: 4.9, w: 0.47, y: 0.66, top: 0.62, bot: 0.2 }, { X: 5.8, w: 0.44, y: 0.72, top: 0.58, bot: 0.2 }, { X: 6.9, w: 0.28, y: 0.8, top: 0.38, bot: 0.2 }, { X: 7.7, w: 0.1, y: 0.86, top: 0.24, bot: 0.1 }];
    const skin = merge([outward(body), ...both(outward(nacelle, 1.25, -0.3)), ...both(hood), ...both(wing), ...both(stab), ...both(surface(ventral, SF)), ...both(outward(boom, 2.05, 0)), ...both(rail), probe, ...framed(lid, SF, [4.3], 0.12)], SC);
    const canopy = loft(lid, SF, 22);
    const noz = tube(0.62, 0.48, 1.15, 1.2, -0.08, 19.4, 22, true);
    const tex = canvasTexture(1024, 1024, (c) => {
      c.fillStyle = '#7f929e'; c.fillRect(0, 0, 1024, 1024);
      const poly = (col: string, p: number[]) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i] * 1024, p[i + 1] * 1024); c.fill(); };
      for (const m of [0, 1]) {
        const f = (p: number[]) => p.map((v, i) => (i % 2 ? v : m ? 1 - v : v));
        poly('#5d7282', f([0.02, 0.7, 0.16, 0.57, 0.24, 0.65, 0.17, 0.78, 0.02, 0.81])); poly('#94a5ae', f([0.27, 0.52, 0.36, 0.43, 0.4, 0.62, 0.3, 0.72]));
        poly('#5d7282', f([0.33, 0.62, 0.45, 0.58, 0.46, 0.78, 0.36, 0.8])); poly('#5d7282', f([0.17, 0.84, 0.3, 0.78, 0.28, 0.93]));
      }
      for (const m of [-1, 1]) for (const [col, r] of [['#e4e6e3', 0.74], ['#b3231f', 0.6]] as const) poly(col, Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.2832, d = i % 2 ? r * 0.4 : r; return [0.5 + (m * 5.1 + Math.sin(a) * d) / 15.6, (15.2 - Math.cos(a) * d) / 21.9]; }).flat());
      poly('#5d7282', [0.45, 0.08, 0.55, 0.1, 0.56, 0.24, 0.44, 0.2]);
      poly('#4a545a', [0.485, 0, 0.515, 0, 0.53, 0.035, 0.47, 0.035]);
      weather(c, 1024, 1024, 1.5, 8);
      c.strokeStyle = 'rgba(34,42,48,0.55)'; c.lineWidth = 1.6;
      for (const m of [1, -1]) for (const l of [[2.3, 14.7, 5.2, 15.4], [5.2, 15.4, 5.2, 16.5], [2.3, 11.3, 7.2, 15.6], [2.25, 10.8, 2.25, 15.8], [1.0, 7, 1.0, 17], [0, 7.4, 1.2, 7.6], [0, 12.6, 2.2, 12.8], [2.3, 18.7, 4.6, 19.5]]) {
        c.beginPath(); c.moveTo((0.5 + (m * l[0]) / 15.6) * 1024, (l[1] / 21.9) * 1024); c.lineTo((0.5 + (m * l[2]) / 15.6) * 1024, (l[3] / 21.9) * 1024); c.stroke();
      }
    });
    const mat = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.55, metalness: 0.25 });
    return {
      no: numbers(outward(body), SC, ['07', '24', '51', '68'], '#c22a22', 6.2, 0.38, 0.36, 0.3), skin, fins: merge(both(finG), SC), canopy: merge([outward(canopy, 0, 0.6)], SC), noz: merge(both(noz), SC), duct: merge(both(duct), SC), mat,
      finMat: new THREE.MeshStandardNodeMaterial({ color: 0x66798a, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide }),
    };
  });
}
export const FLANKER_NOZZLES: [number, number, number][] = [[-1.2, -0.08, 19.9 - SC], [1.2, -0.08, 19.9 - SC]];
/** Where the exhaust of the Mi-24 comes out, on both sides under the rotor. */
export const HIND_EXHAUSTS: [number, number, number][] = [[-0.62, 1.24, 1.3], [0.62, 1.24, 1.3]];
export const FLANKER_TIP: [number, number, number] = [7.3, 0.05, 16.9 - SC];

/** The same jet in half the detail and standing on its wheels, for the deck of the carrier. */
export function makeParkedFlanker(): THREE.Group {
  const p = coarse(() => flankerParts('flanker-deck')), m = mats(), root = assemble([[p.skin, p.mat], [p.fins, p.finMat], [p.canopy, m.glass], [p.noz, m.nozzle]]);
  root.children.forEach((c) => c.position.set(0, 1.9, 0)); const legs = assemble([[once('flanker-legs', () => merge([rod([0, 1.4, -6.6], [0, 0.3, -6.6], 0.2), ...[-1.9, 1.9].map((x) => rod([x, 1.6, 0.6], [x, 0.4, 0.6], 0.24)), ...[[0, -6.6, 0.34], [-1.9, 0.6, 0.5], [1.9, 0.6, 0.5]].map(([x, z, r]) => cyl(r, r, 0.3, 12).rotateZ(Math.PI / 2).translate(x, r, z))])), m.dark]]);
  root.add(...legs.children); return root;
}

export function makeFlanker(parked = false): UnitModel {
  const p = flankerParts(), m = mats();
  const parts: [THREE.BufferGeometry, THREE.Material, boolean?][] = [[p.skin, p.mat], p.no(), [p.fins, p.finMat], [p.canopy, m.glass], [p.noz, m.nozzle], [p.duct, m.dark]];
  const root = assemble(parts);
  if (parked) { root.children.forEach((c) => c.position.set(0, 1.9, 0)); return { root }; }
  const g = glows(GLOWS, 'flanker', FLANKER_NOZZLES, 0.46, 0.3, m.glow); root.add(g.mesh); return { root, stop: g.stop };
}

// ------------------------------------------------------------------ Mi-24: 17.5 m fuselage, 17.3 m rotor

export function makeHind(): UnitModel {
  const m = mats(), f: UvFrame = { length: 17.5, halfWidth: 4 }, c = 6.4;
  const g = once('hind', () => {
    const body = loft([
      { X: 0, w: 0.16, y: -0.62, top: 0.14, bot: 0.16 }, { X: 0.25, w: 0.42, y: -0.6, top: 0.3, bot: 0.3 }, { X: 1.0, w: 0.64, y: -0.5, top: 0.44, bot: 0.5, nb: 2.6 }, { X: 2.0, w: 0.76, y: -0.3, top: 0.7, bot: 0.75, nb: 2.8 }, { X: 3.1, w: 0.84, y: -0.05, top: 1.0, bot: 1.0, nt: 2.4, nb: 3 },
      { X: 4.4, w: 0.9, y: 0, top: 1.1, bot: 1.05, nt: 2.8, nb: 3 }, { X: 7.4, w: 0.9, y: 0.05, top: 1.12, bot: 1.05, nt: 2.6, nb: 3 }, { X: 9.2, w: 0.66, y: 0.35, top: 0.85, bot: 0.85 },
      { X: 11, w: 0.36, y: 0.62, top: 0.48, bot: 0.48 }, { X: 15.2, w: 0.2, y: 0.8, top: 0.26, bot: 0.3 }, { X: 16.4, w: 0.08, y: 0.86, top: 0.14, bot: 0.16 },
    ], f, 24);
    const engines = loft([{ X: 3.0, x: 0.42, w: 0.33, y: 1.28, top: 0.33, bot: 0.33 }, { X: 3.4, x: 0.43, w: 0.38, y: 1.28, top: 0.38, bot: 0.36 }, { X: 5, x: 0.44, w: 0.4, y: 1.26, top: 0.42, bot: 0.36 }, { X: 7.4, x: 0.36, w: 0.34, y: 1.2, top: 0.4, bot: 0.36 }, { X: 9.6, x: 0.12, w: 0.12, y: 1.1, top: 0.1, bot: 0.2 }], f, 18);
    const wing: SurfaceDef = { rootLE: [0.7, 0.45, 6.1], tipLE: [3.2, -0.25, 6.7], tipTE: [3.2, -0.25, 7.8], rootTE: [0.7, 0.45, 8.2], thick: 0.28, tipThick: 0.14 };
    const fin = surface({ rootLE: [0, 0.8, 14.5], tipLE: [0.12, 2.95, 16.75], tipTE: [0.12, 2.75, 17.5], rootTE: [0, 0.8, 16.2], thick: 0.26, tipThick: 0.14 }, f);
    const stab: SurfaceDef = { rootLE: [0.1, 0.8, 14.2], tipLE: [1.6, 0.8, 14.7], tipTE: [1.6, 0.8, 15.4], rootTE: [0.1, 0.8, 15.4], thick: 0.1 };
    const end = both(box(0.08, 0.75, 1.3, 3.22, -0.5, 7.2)), pods = [1.62, 2.36].flatMap((x) => both(merge([tube(0.12, 0.25, 0.3, x, -0.32, 6.15, 14), tube(0.25, 0.25, 1.5, x, -0.32, 7.05, 14), tube(0.25, 0.14, 0.4, x, -0.32, 8, 14)])));
    const tail = merge([0, 1, 2].map((i) => { const b = box(0.06, 1.75, 0.26, 0, 0.95, 0); b.rotateX((i / 3) * Math.PI * 2 + 0.4); return b; }).concat(box(0.4, 0.2, 0.2, 0.1, 0, 0)));
    const wheels = [...both(tube(0.4, 0.4, 0.2, 0, 0, 0, 16).rotateY(Math.PI / 2).translate(1.0, -1.15, 8.2)), tube(0.26, 0.26, 0.24, 0, 0, 0, 14).rotateY(Math.PI / 2).translate(0, -1.25, 2.9)];
    const bubble = (X: number, y: number, r: number) => { const s = new THREE.SphereGeometry(r, 16, 10); s.scale(1, 0.95, 1.4); s.rotateX(0.12); s.translate(0, y, X); return s; };
    const blade = (i: number, n: number, l: number) => { const b = box(0.3, 0.05, l, 0, 0, l / 2 + 0.3); b.rotateY((i / n) * Math.PI * 2); return b; };
    return {
      body: merge([outward(body), ...end, tube(0.3, 0.42, 0.7, 0, -1.02, 1.5, 14), cyl(0.2, 0.34, 0.6).translate(0, 1.75, 5.9), ...both(outward(engines, 0.42, 1.2)), ...both(surface(wing, f)), fin, ...both(surface(stab, f))], c),
      dark: merge([...pods, ...wheels, box(0.1, 0.1, 1.5, 0, -1.12, 0.5), ...both(tube(0.26, 0.24, 0.1, 0.42, 1.28, 2.98, 16)), ...both(tube(0.2, 0.22, 0.7, 0.62, 1.24, 7.2, 12))], c), glass: merge([bubble(1.02, -0.16, 0.58), bubble(2.32, 0.42, 0.62)], c), tail,
      rotor: merge([...[0, 1, 2, 3, 4].map((i): THREE.BufferGeometry => blade(i, 5, 8.2)), cyl(0.35, 0.35, 0.4)]), disc: new THREE.CircleGeometry(8.5, 40).rotateX(-Math.PI / 2),
    };
  });
  const root = assemble([[g.body, m.heli], [g.dark, m.dark], [g.glass, m.glass]]);
  const rotor = new THREE.Mesh(g.rotor, m.dark); rotor.position.set(0, 2.1, 5.9 - c); rotor.castShadow = true; root.add(rotor);
  const prop = new THREE.Mesh(g.tail, m.dark); prop.position.set(-0.28, 2.6, 16.7 - c); root.add(prop);
  const disc = new THREE.Mesh(g.disc, m.disc); disc.position.copy(rotor.position); root.add(disc);
  return { root, update: (t) => { rotor.rotation.y = -t * 26; prop.rotation.x = t * 40; } };
}

// ------------------------------------------------------------------ vehicles

/** Wheels on axles at these places: the tyres, and the painted hubs in them. */
const axles = (at: number[], w: number, r: number, wide = 0.42) => {
  const d: THREE.BufferGeometry[] = [], a: THREE.BufferGeometry[] = [];
  for (const z of at) for (const s of [-1, 1]) for (const [list, q, l, n] of [[d, r, wide, 16], [a, r * 0.52, wide + 0.05, 8]] as const) { const g = cyl(q, q, l, n); g.rotateZ(Math.PI / 2); g.translate(s * w, r, z); list.push(g); }
  return { d, a };
};
/** Tracks with a raised front and rear wheel, and the painted road wheels in them. */
const tracks = (len: number, w: number, n: number, r: number) => {
  const d: THREE.BufferGeometry[] = [], a: THREE.BufferGeometry[] = [], h = len / 2;
  for (const s of [-1, 1]) {
    d.push(slab([[-h, r * 1.5], [-h + 0.12, r * 2.05], [-h + 0.4, r * 2.3], [h - 0.4, r * 2.3], [h - 0.1, r * 2.05], [h, r * 1.45], [h * 0.8, 0], [-h * 0.8, 0]], 0.29, s * w));
    for (let i = 0; i < n; i++) { const c = cyl(r * 0.82, r * 0.82, 0.08, 12); c.rotateZ(Math.PI / 2); c.translate(s * (w + 0.29), r, h * (-0.74 + (1.48 * i) / (n - 1))); a.push(c); }
  }
  return { d, a };
};
/** Hull plus a turret that follows the target. */
function turreted(hull: [THREE.BufferGeometry, THREE.Material][], turret: [THREE.BufferGeometry, THREE.Material][], y: number, z: number): UnitModel {
  const root = assemble(hull), top = assemble(turret); top.position.set(0, y, z); root.add(top);
  return { root, top, update: (_t, aim) => { top.rotation.y = aim; } };
}
/** A cylinder that leans: `up` is its angle above level, pointing ahead from [x, y, z]. */
const barrel = (r0: number, r1: number, l: number, x: number, y: number, z: number, up = 0, seg = 8) => { const g = tube(r1, r0, l, 0, 0, -l / 2, seg); g.rotateX(up); g.translate(x, y, z); return g; };

/** MAZ-543: eight big wheels in two groups, and a small cab on each side of the engine. */
const maz = () => {
  const w = axles([-4.2, -2.1, 2.3, 4.4], 1.28, 0.74, 0.5), cab: [number, number][] = [[-6.25, 0.95], [-6.4, 1.7], [-6.6, 2.55], [-6.45, 2.72], [-4.9, 2.72], [-4.9, 0.95]];
  return {
    a: [...w.a, box(1.5, 0.45, 12.4, 0, 1.15, 0), ...[-1, 1].map((s) => slab(cab, 0.5, s * 1.03)), box(1.04, 1.05, 3.6, 0, 1.8, -4.4), ...[-1, 1].flatMap((s) => [box(0.62, 0.1, 4.0, s * 1.26, 1.6, -3), box(0.62, 0.1, 4.2, s * 1.26, 1.6, 3.4), box(0.5, 0.5, 1.3, s * 1.25, 1.1, 0.15)])],
    d: [...w.d, box(0.94, 0.7, 0.1, 0, 1.75, -6.2), box(0.8, 0.04, 1.4, 0, 2.34, -4.2), box(2.9, 0.3, 0.2, 0, 1.0, -6.35)],
    g: [...[-1, 1].flatMap((s) => [box(0.86, 0.56, 0.06, s * 1.03, 2.2, -6.55, 0, 0.23), box(0.06, 0.5, 0.8, s * 1.52, 2.25, -5.75)])],
  };
};

/** Ural-4320: a bonnet, a small cab and a canvas cover on bows. */
export function makeTruck(): UnitModel {
  const m = mats();
  const g = once('truck', () => {
    const w = axles([-2.45, 1.35, 2.75], 1.02, 0.6), cover = new THREE.CylinderGeometry(1.24, 1.24, 4.1, 14, 1, false, Math.PI / 2, Math.PI); cover.rotateX(Math.PI / 2); cover.scale(1, 0.62, 1); cover.translate(0, 2.35, 1.6);
    const bows = [-0.35, 1.0, 2.3, 3.6].map((z) => { const b = new THREE.CylinderGeometry(1.27, 1.27, 0.07, 14, 1, false, Math.PI / 2, Math.PI); b.rotateX(Math.PI / 2); b.scale(1, 0.62, 1); b.translate(0, 2.35, z); return b; });
    return {
      a: painted(merge([...w.a, box(0.9, 0.3, 7.2, 0, 0.95, 0), slab([[-3.6, 1.0], [-3.55, 1.72], [-2.0, 1.95], [-2.0, 1.0]], 0.62), ...[-1, 1].map((s) => slab([[-3.5, 1.15], [-3.2, 1.42], [-1.75, 1.42], [-1.35, 1.1]], 0.27, s * 0.95)), slab([[-2.0, 1.05], [-2.0, 1.95], [-1.65, 2.62], [-0.65, 2.68], [-0.6, 1.05]], 1.12, 0, 0.12, 1.95), box(2.48, 0.7, 4.2, 0, 1.65, 1.6), box(2.42, 0.4, 4.1, 0, 2.17, 1.6), cover, ...bows])),
      d: merge([...w.d, box(1.1, 0.55, 0.08, 0, 1.38, -3.6), box(2.3, 0.22, 0.2, 0, 0.85, -3.65), box(0.5, 0.9, 0.3, 0.95, 1.5, -0.45)]), g: merge([box(1.95, 0.55, 0.06, 0, 2.27, -1.86, 0, 0.48), ...[-1, 1].map((s) => box(0.05, 0.45, 0.75, s * 1.08, 2.22, -1.2))]),
    };
  });
  return { root: assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]) };
}

/** S-300 launcher: four tubes raised at the tail, legs down. */
export function makeTel(): UnitModel {
  const m = mats();
  const g = once('tel', () => {
    const b = maz(), at = [-0.6, 0.6].flatMap((x) => [4.35, 5.55].map((z) => [x, z]));
    const ring = (r: number, h: number, y: number) => at.map(([x, z]) => { const t = cyl(r, r, h, 18); t.translate(x, y, z); return t; });
    const legs = [-1, 1].flatMap((s) => [box(0.9, 0.22, 0.3, s * 1.5, 1.15, 0.9), box(0.22, 1.1, 0.22, s * 1.85, 0.6, 0.9), box(0.5, 0.1, 0.5, s * 1.85, 0.05, 0.9), box(0.22, 1.1, 0.22, s * 1.6, 0.6, 6.1), box(0.5, 0.1, 0.5, s * 1.6, 0.05, 6.1)]);
    return {
      a: painted(merge([...b.a, slab([[-2.45, 1.4], [-2.45, 2.75], [-2.3, 2.9], [-0.1, 2.9], [0.05, 2.75], [0.05, 1.4]], 1.45), ...ring(0.5, 7.6, 5.05), box(2.2, 0.3, 0.35, 0, 2.2, 4.95), box(0.3, 6.4, 0.3, 0, 4.5, 4.95), box(2.5, 0.5, 3.2, 0, 1.4, 4.4), ...legs, box(0.5, 0.35, 3.4, 0, 1.75, 2.2)]), 11),
      d: merge([...b.d, ...ring(0.54, 0.24, 8.85), ...ring(0.53, 0.1, 6.6), ...ring(0.53, 0.1, 3.2), box(1.6, 0.05, 1.1, 0, 2.92, -1.2)]), g: merge(b.g),
    };
  });
  return { root: assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]) };
}

/** Flap Lid, the fire control radar of the S-300: a tilted array on a cabin that turns. */
export function makeSamRadar(): UnitModel {
  const m = mats();
  const g = once('samr', () => {
    const b = maz(), plate = (w: number, h: number, c: number, t: number, z: number) => { const q = new THREE.ExtrudeGeometry(new THREE.Shape([[-w + c, -h], [w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: t, bevelEnabled: false }); q.clearGroups(); q.translate(0, 0, z); q.rotateX(-0.42); q.translate(0, 3.1, 0); return q; };
    return {
      a: painted(merge([...b.a, slab([[-2.45, 1.4], [-2.45, 2.95], [-2.3, 3.1], [0.5, 3.1], [0.65, 2.95], [0.65, 1.4]], 1.45), box(2.7, 0.3, 4.6, 0, 1.45, 3.6), ...[-1, 1].flatMap((s) => [1.2, 6.0].flatMap((z) => [box(0.7, 0.2, 0.25, s * 1.5, 1.15, z), box(0.2, 1.1, 0.2, s * 1.8, 0.6, z), box(0.5, 0.1, 0.5, s * 1.8, 0.05, z)]))]), 11), d: merge([...b.d, box(1.2, 0.05, 1.0, 0.5, 3.12, -0.6)]), g: merge(b.g),
      head: painted(merge([plate(1.8, 2.2, 0.45, 0.5, -0.1), slab([[-0.3, 0], [-0.3, 1.5], [1.2, 2.3], [1.7, 2.1], [1.7, 0]], 1.1), ...[-1, 1].map((s) => box(0.16, 0.16, 2.0, s * 1.3, 2.4, 0.9, 0, -0.75))]), 11), face: merge([plate(1.55, 1.95, 0.38, 0.06, -0.18)]), rim: merge([plate(1.66, 2.06, 0.42, 0.03, -0.13), box(0.7, 0.3, 0.12, 0, 4.9, -1.15, 0, -0.42)]),
    };
  });
  const root = assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]);
  const head = assemble([[g.head, m.army], [g.face, m.metal], [g.rim, m.dark]]); head.position.set(0, 1.6, 3.4); root.add(head);
  return { root, top: head, update: (_t, aim) => { head.rotation.y = aim; } };
}

/** Early warning radar: a wide curved reflector that turns on a mast. */
export function makeEwr(): UnitModel {
  const m = mats();
  const g = once('ewr', () => {
    const b = maz(), bars: THREE.BufferGeometry[] = [], N = 8, W = 12 / N, dip = (x: number) => -0.028 * x * x;
    for (let k = 0; k < N; k++) {
      const x = -6 + (k + 0.5) * W, turn = Math.atan((dip(x + W / 2) - dip(x - W / 2)) / W);
      bars.push(box(W * 1.02, 5.1, 0.04, x, 2.95, dip(x) + 0.14, -turn)); for (let i = 0; i < 7; i++) bars.push(box(W * 1.03, 0.11, 0.11, x, 0.4 + i * 0.85, dip(x), -turn));
    }
    for (let i = 0; i < 13; i++) bars.push(box(0.09, 5.4, 0.1, -6 + i, 2.95, dip(-6 + i)));
    const feed = [rod([0, 0.1, 0.4], [0, 0.6, -3.8], 0.18), box(2.4, 0.35, 0.35, 0, 0.7, -3.9), ...[-1, 1].flatMap((s) => [rod([s * 0.9, 0.7, -3.9], [s * 4.2, 0.4, dip(4.2)]), rod([s * 0.9, 0.7, -3.9], [s * 2.6, 5.5, dip(2.6)], 0.07)])];
    const mast = cyl(0.34, 0.55, 5, 12); mast.translate(0, 5.2, 0); const braces = [-1, 1].flatMap((s) => [-1.1, 1.1].map((z) => rod([s * 1.1, 2.8, z], [s * 0.3, 6.4, z * 0.25], 0.13)));
    return { a: painted(merge([...b.a, slab([[-1.5, 1.4], [-1.5, 2.65], [-1.35, 2.8], [4.9, 2.8], [5.05, 2.65], [5.05, 1.4]], 1.45), ...[-1, 1].flatMap((s) => [-2.2, 5.6].flatMap((z) => [box(1.7, 0.2, 0.25, s * 1.9, 1.1, z), box(0.2, 1.1, 0.2, s * 2.7, 0.6, z), box(0.55, 0.1, 0.55, s * 2.7, 0.05, z)]))]), 11), d: merge([...b.d, box(1.3, 0.05, 1.2, 0.5, 2.82, 3.4)]), g: merge(b.g), mast: merge([mast, ...braces]), dish: merge([...bars, ...feed, box(1.4, 0.9, 1.3, 0, 0.1, 0.8), box(0.3, 4.4, 0.5, 0, 2.6, 0.45)]) };
  });
  const root = assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass], [g.mast, m.metal]]);
  const dish = assemble([[g.dish, m.metal]]); dish.position.y = 7.4; dish.rotation.x = -0.12; root.add(dish);
  return { root, top: dish, update: (t) => { dish.rotation.y = t * 1.15; } };
}

/** ZSU-23-4 Shilka: a wide flat turret with four guns close together and a round radar at the back. */
export function makeZsu(): UnitModel {
  const m = mats();
  const g = once('zsu', () => {
    const t = tracks(6.3, 1.25, 6, 0.36), up = 0.62, dish = cyl(0.62, 0.18, 0.26, 20); dish.rotateX(-Math.PI / 2 + 0.35); dish.translate(0, 1.72, 1.15);
    const guns = [-0.17, 0.17].flatMap((x) => [0, 0.26].flatMap((y) => [barrel(0.075, 0.07, 1.5, x, 0.5 + y, -1.05, up), barrel(0.04, 0.035, 2.5, x, 0.5 + y, -1.05, up), barrel(0.06, 0.075, 0.22, x, 0.5 + y + Math.sin(up) * 2.4, -1.05 - Math.cos(up) * 2.4, up)]));
    return {
      a: painted(merge([...t.a, slab([[-3.25, 0.75], [-2.6, 1.35], [3.15, 1.38], [3.25, 0.7], [2.9, 0.42], [-2.7, 0.42]], 0.97), ...[-1, 1].map((s) => slab([[-3.2, 0.92], [-2.9, 1.02], [3.1, 1.02], [3.2, 0.92]], 0.33, s * 1.24)), ...[-1, 1].map((s) => box(0.4, 0.28, 1.7, s * 1.28, 1.16, 1.5))]), 8), d: merge([...t.d, box(1.5, 0.04, 1.2, 0, 1.39, 2.4)]),
      t: painted(merge([slab([[-1.5, 0], [-1.35, 0.55], [-0.85, 0.88], [1.55, 0.92], [1.85, 0.7], [1.85, 0]], 1.35, 0, 0.16, 0.15), box(0.75, 0.75, 0.5, 0, 0.6, -1.15, 0, -0.35), ...[-1, 1].map((s) => box(0.12, 0.75, 0.3, s * 0.42, 1.25, 1.3)), cyl(0.33, 0.36, 0.16, 14).translate(-0.72, 0.98, -0.1)]), 8), b: merge([...guns, dish, box(0.5, 0.3, 0.4, 0, 1.6, 1.45), cyl(0.24, 0.24, 0.05, 12).translate(-0.72, 1.08, -0.1), box(0.7, 0.04, 0.5, 0.65, 0.93, 0.3)]),
    };
  });
  return turreted([[g.a, m.army], [g.d, m.dark]], [[g.t, m.army], [g.b, m.metal]], 1.38, 0);
}

/** T-72B: low hull, round turret with bricks of reactive armour, very long gun. */
export function makeTank(): UnitModel {
  const m = mats();
  const g = once('tank', () => {
    const t = tracks(6.7, 1.42, 6, 0.4), dome = new THREE.SphereGeometry(1.32, 24, 8, 0, 6.283, 0, 1.5708); dome.scale(1, 0.56, 1.1); dome.translate(0, 0.02, 0.1);
    const bricks: THREE.BufferGeometry[] = []; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const a = 0.32 + i * 0.25; bricks.push(box(0.36, 0.34, 0.34, s * Math.sin(a) * 1.32, 0.3, 0.05 - Math.cos(a) * 1.42, -s * a, 0.18)); if (i < 4) bricks.push(box(0.3, 0.09, 0.3, s * (0.3 + i * 0.22), 0.62 - i * 0.05, -0.62 + i * 0.12, -s * a, 0.2)); }
    const drums = [-0.78, 0.78].map((x) => { const c = cyl(0.29, 0.29, 1.3, 14); c.rotateZ(Math.PI / 2); c.translate(x, 1.45, 3.62); return c; }), snorkel = cyl(0.15, 0.15, 1.9, 10); snorkel.rotateZ(Math.PI / 2); snorkel.translate(0, 0.45, 1.62);
    const smoke = [-1, 1].flatMap((s) => [0, 1, 2, 3].map((i) => barrel(0.055, 0.055, 0.32, s * (0.98 + i * 0.1), 0.42, -0.72 + i * 0.2, 0.5, 6)));
    return {
      a: painted(merge([...t.a, slab([[-3.45, 0.95], [-1.95, 1.48], [3.3, 1.5], [3.42, 0.9], [3.0, 0.42], [-2.7, 0.42]], 1.13), ...[-1, 1].flatMap((s) => [slab([[-3.3, 1.02], [-3.0, 1.2], [-2.6, 1.42], [3.2, 1.42], [3.35, 1.1], [3.1, 1.12], [-2.6, 1.12]], 0.33, s * 1.45), ...[0, 1, 2, 3].map((i) => box(0.05, 0.52, 1.2, s * 1.79, 1.12, -2.1 + i * 1.28)), box(0.5, 0.24, 1.5, s * 1.45, 1.52, 1.4)]), ...[-1, 1].map((s) => box(1.2, 0.12, 0.07, s * 0.5, 1.4, -2.35, s * -0.35)), ...Array.from({ length: 8 }, (_, i) => box(0.4, 0.09, 0.32, -0.78 + (i % 4) * 0.52, 1.2 + (i > 3 ? 0.17 : 0), -2.9 + (i > 3 ? 0.46 : 0), 0, 0.34)), ...drums]), 8),
      d: merge([...t.d, ...[0, 1, 2, 3].map((i) => box(1.9, 0.05, 0.2, 0, 1.52, 1.95 + i * 0.32)), box(0.6, 0.04, 0.3, 0, 1.5, -1.6)]),
      t: painted(merge([dome, ...bricks, slab([[0.9, 0.05], [0.9, 0.55], [1.55, 0.5], [1.6, 0.05]], 0.75), tube(0.14, 0.14, 0.7, 0, 0.33, -3.75, 10), ...[-1.75, -2.6, -4.6].map((z) => tube(0.105, 0.105, 0.72, 0, 0.33, z, 10)), cyl(0.36, 0.4, 0.2, 14).translate(0.48, 0.72, 0.2), box(0.42, 0.32, 0.3, -0.62, 0.72, -0.55)]), 8),
      b: merge([tube(0.075, 0.095, 5.4, 0, 0.33, -3.75, 10), snorkel, ...smoke, cyl(0.27, 0.27, 0.06, 12).translate(-0.5, 0.75, 0.2), cyl(0.27, 0.27, 0.06, 12).translate(0.48, 0.84, 0.2), box(0.12, 0.16, 0.7, 0.48, 1.08, 0.2), barrel(0.035, 0.03, 1.2, 0.48, 1.1, -0.1), cyl(0.015, 0.02, 2.2, 5).translate(-0.6, 1.5, 1.1)]),
    };
  });
  return turreted([[g.a, m.army], [g.d, m.dark]], [[g.t, m.army], [g.b, m.dark]], 1.48, 0);
}

/** BMP-2: sharp nose, small turret with a thin 30 mm gun, missile tube on top. */
export function makeBmp(): UnitModel {
  const m = mats();
  const g = once('bmp', () => {
    const t = tracks(6.2, 1.24, 6, 0.33);
    return {
      a: painted(merge([...t.a, slab([[-3.35, 1.12], [-1.15, 1.7], [3.2, 1.82], [3.3, 1.1], [-3.1, 1.02]], 1.55, 0, 0.12, 1.3), slab([[-3.3, 1.1], [3.28, 1.1], [3.1, 0.42], [-2.4, 0.42]], 0.95), ...[-1, 1].map((s) => box(0.05, 0.36, 5.7, s * 1.55, 0.96, 0.15)), ...[-1, 1].map((s) => slab([[3.2, 0.7], [3.2, 1.7], [3.42, 1.6], [3.46, 0.75]], 0.56, s * 0.6)), ...[0, 1, 2, 3].map((i) => box(1.9, 0.05, 0.1, 0, 1.27 + i * 0.1, -2.72 + i * 0.36, 0, 0.26))]), 8),
      d: merge([...t.d, ...[-1, 1].flatMap((s) => [box(0.86, 0.05, 0.62, s * 0.5, 1.8, 1.95), box(0.86, 0.05, 0.42, s * 0.5, 1.83, 2.65)]), box(0.9, 0.04, 0.9, 0.62, 1.68, -0.85, 0, 0.03), cyl(0.28, 0.28, 0.08, 12).translate(-0.72, 1.74, -0.9)]),
      t: painted(merge([cyl(0.82, 1.16, 0.5, 22).translate(0, 0.25, 0), cyl(0.3, 0.33, 0.14, 14).translate(0.42, 0.56, 0.12), box(0.4, 0.3, 0.42, 0, 0.36, -0.85), box(0.3, 0.2, 0.26, -0.45, 0.58, -0.4)]), 8),
      b: merge([barrel(0.05, 0.045, 2.4, 0, 0.36, -1.0, 0.05), barrel(0.075, 0.075, 0.25, 0, 0.47, -3.25, 0.05), barrel(0.1, 0.1, 1.25, 0, 0.82, 0.5, 0.06, 12), box(0.1, 0.3, 0.2, 0, 0.62, 0.05), cyl(0.27, 0.27, 0.05, 12).translate(-0.4, 0.53, 0.15), cyl(0.24, 0.24, 0.05, 12).translate(0.42, 0.65, 0.12), ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => barrel(0.05, 0.05, 0.28, s * (0.85 + i * 0.08), 0.32, -0.45 + i * 0.16, 0.6, 6)))]),
    };
  });
  return turreted([[g.a, m.army], [g.d, m.dark]], [[g.t, m.army], [g.b, m.dark]], 1.74, 0.2);
}

/** A light car seen from the side: body, windows all round and a roof. `bed` leaves the back open. */
const car = (x: number, z: number, bed: boolean) => {
  const w = axles([-1.62, 1.58], 0.8, 0.42, 0.28), end = bed ? 0.7 : 2.0, move = (g: THREE.BufferGeometry) => g.translate(x, 0, z);
  return {
    a: [...w.a, slab([[-2.6, 0.5], [-2.64, 0.92], [-2.45, 1.06], [-1.15, 1.16], [2.52, 1.16], [2.6, 0.5]], 0.92), slab([[-0.74, 1.66], [-0.6, 1.78], [end - 0.2, 1.8], [end - 0.12, 1.66]], 0.8), ...[-0.02, end - 0.16].flatMap((q) => [-1, 1].map((s) => box(0.05, 0.54, 0.1, s * 0.82, 1.4, q))), ...(bed ? [...[-1, 1].map((s) => box(0.07, 0.3, 1.8, s * 0.86, 1.28, 1.6)), box(1.75, 0.3, 0.07, 0, 1.28, 2.5)] : [])].map(move),
    d: [...w.d, box(1.86, 0.2, 0.16, 0, 0.62, -2.62), box(1.1, 0.24, 0.05, 0, 0.88, -2.63), ...(bed ? [box(1.6, 0.03, 1.7, 0, 1.18, 1.6)] : [])].map(move),
    g: [slab([[-1.22, 1.14], [-0.72, 1.67], [end - 0.15, 1.67], [end, 1.14]], 0.84, 0, 0.1, 1.2)].map(move),
  };
};

/** Pickup with a heavy machine gun on the bed. */
export function makeTechnical(): UnitModel {
  const m = mats();
  const g = once('technical', () => { const c = car(0, 0, true); return {
    a: painted(merge(c.a)), d: merge(c.d), g: merge(c.g),
    t: painted(merge([box(0.42, 0.62, 0.26, 0, 0.85, 0.6), ...[-1, 1].flatMap((s) => [box(0.13, 0.62, 0.15, s * 0.12, 0.28, 0.62), box(0.1, 0.12, 0.6, s * 0.22, 1.0, 0.3)]), new THREE.SphereGeometry(0.15, 10, 7).translate(0, 1.32, 0.58)])), b: merge([box(0.1, 0.9, 0.1, 0, 0.45, 0), ...[-1, 1].map((s) => box(0.06, 0.06, 0.9, s * 0.2, 0.1, 0.1, s * 0.5)), barrel(0.045, 0.03, 1.7, 0, 1.0, -0.2), barrel(0.06, 0.06, 0.2, 0, 1.0, -1.85), box(0.18, 0.22, 0.8, 0, 1.0, 0.05), box(0.24, 0.2, 0.3, 0.2, 1.0, 0), ...[-1, 1].map((s) => box(0.36, 0.55, 0.04, s * 0.27, 1.05, -0.4, s * -0.2))]),
  }; });
  return turreted([[g.a, m.tank], [g.d, m.dark], [g.g, m.glass]], [[g.t, m.army], [g.b, m.dark]], 1.18, 1.35);
}

/** M-ATV: our armoured truck, with an orange recognition panel at the back. */
export function makeMrap(): UnitModel {
  const m = mats();
  const g = once('mrap', () => { const w = axles([-2.0, 1.95], 1.05, 0.62, 0.42); return {
    a: painted(merge([...w.a, slab([[-2.7, 1.1], [2.8, 1.1], [2.5, 0.72], [-2.4, 0.72]], 0.62), slab([[-3.05, 1.05], [-3.0, 1.55], [-2.8, 1.72], [-1.5, 1.98], [-1.5, 1.05]], 0.82), slab([[-1.72, 0.95], [-1.72, 1.92], [-1.2, 2.66], [1.05, 2.72], [1.22, 2.1], [1.22, 0.95]], 1.2, 0, 0.2, 1.9), slab([[1.2, 1.05], [1.2, 1.78], [2.95, 1.74], [3.0, 1.05]], 1.1), ...[-1, 1].flatMap((s) => [slab([[-2.95, 1.2], [-2.7, 1.5], [-1.6, 1.52], [-1.2, 1.15]], 0.26, s * 1.02), box(0.3, 0.08, 1.7, s * 1.22, 0.8, -0.1), box(0.08, 0.3, 1.7, s * 1.06, 1.92, 2.1)]), box(0.9, 0.5, 0.5, 0, 2.0, 1.55)])),
    d: merge([...w.d, box(1.3, 0.42, 0.06, 0, 1.36, -3.03), box(2.1, 0.22, 0.2, 0, 0.98, -3.08), ...[-1, 1].map((s) => cyl(0.012, 0.02, 2, 5).translate(s * 0.95, 3.1, 1.0))]),
    g: merge([...[-1, 1].flatMap((s) => [box(0.92, 0.66, 0.05, s * 0.5, 2.28, -1.52, 0, 0.61), box(0.04, 0.42, 0.72, s * 1.13, 2.2, -0.62), box(0.04, 0.42, 0.72, s * 1.13, 2.2, 0.4)])]), p: merge([box(1.4, 0.05, 0.85, 0, 1.82, 2.4)]),
    t: painted(merge([...[-1, 1].flatMap((s) => [box(0.45, 0.55, 0.06, s * 0.36, 0.3, -0.62, s * -0.2), box(0.06, 0.5, 1.0, s * 0.6, 0.28, -0.05)]), box(1.1, 0.4, 0.06, 0, 0.22, 0.5), cyl(0.62, 0.66, 0.08, 18).translate(0, 0.02, 0)])), b: merge([barrel(0.045, 0.03, 1.6, 0, 0.5, -0.3), box(0.2, 0.22, 0.6, 0, 0.46, -0.1), cyl(0.42, 0.42, 0.05, 14).translate(0, 0.07, 0)]),
  }; });
  return turreted([[g.a, m.ours], [g.d, m.dark], [g.g, m.glass], [g.p, m.panel]], [[g.t, m.ours], [g.b, m.dark]], 2.72, 0.1);
}

/** HEMTT: eight wheels, a flat cab right at the front, and pallets on the bed. */
export function makeHauler(): UnitModel {
  const m = mats();
  const g = once('hauler', () => {
    const w = axles([-3.5, -2.0, 2.3, 3.8], 1.06, 0.65, 0.44), pallet = (z: number, l: number, h: number) => slab([[z - l / 2, 1.62], [z - l / 2 + 0.08, 1.62 + h], [z + l / 2 - 0.08, 1.62 + h], [z + l / 2, 1.62]], 1.02, 0, 0.06, 1.62);
    return {
      a: painted(merge([...w.a, box(0.9, 0.35, 9.4, 0, 1.05, 0.1), slab([[-4.75, 1.05], [-5.0, 1.45], [-4.95, 1.75], [-4.72, 2.72], [-4.55, 2.82], [-3.35, 2.82], [-3.3, 1.05]], 1.22), box(1.5, 1.1, 1.5, 0.2, 1.8, -2.45), box(0.5, 1.0, 1.0, -0.9, 1.8, -2.4), box(2.44, 0.22, 6.4, 0, 1.5, 1.75), ...[-1, 1].map((s) => box(0.06, 0.42, 6.4, s * 1.2, 1.8, 1.75)), box(2.4, 0.42, 0.06, 0, 1.8, 4.95), box(2.4, 1.1, 0.08, 0, 2.1, -1.45), pallet(-0.3, 1.9, 1.05), pallet(1.8, 1.9, 1.2), pallet(3.8, 1.7, 0.8), box(0.35, 1.1, 0.35, 0.8, 1.9, 5.1), ...[-1, 1].map((s) => box(0.5, 0.07, 1.9, s * 1.0, 1.42, -2.3))])),
      d: merge([...w.d, box(2.3, 0.28, 0.2, 0, 0.95, -4.95), box(1.0, 0.04, 0.9, 0.2, 2.37, -2.45), cyl(0.09, 0.09, 1.7, 8).translate(1.05, 2.2, -3.1), ...[-0.3, 1.8, 3.8].map((z, i) => box(2.0, 0.03, 0.08, 0, [2.69, 2.84, 2.44][i], z)), cyl(0.36, 0.36, 0.24, 12).rotateZ(Math.PI / 2).translate(0.05, 2.75, -2.9)]),
      g: merge([...[-1, 1].flatMap((s) => [box(1.06, 0.72, 0.05, s * 0.57, 2.28, -4.86, 0, 0.23), box(0.04, 0.6, 0.8, s * 1.23, 2.3, -4.1)])]), p: merge([box(1.4, 0.05, 0.85, 0, 2.86, 1.3)]),
    };
  });
  return { root: assemble([[g.a, m.ours], [g.d, m.dark], [g.g, m.glass], [g.p, m.panel]]) };
}

export function makeManpad(): UnitModel {
  const m = mats();
  const g = once('manpad', () => {
    const man = (x: number, z: number, h = 1.8) => [box(0.42, h * 0.36, 0.26, x, h * 0.64, z), box(0.36, h * 0.3, 0.16, x, h * 0.66, z + 0.2), ...[-1, 1].flatMap((s) => [box(0.15, h * 0.47, 0.18, x + s * 0.11, h * 0.235, z), box(0.11, 0.11, 0.5, x + s * 0.24, h * 0.74, z - 0.18, s * -0.2, 0.3)]), new THREE.SphereGeometry(0.15, 10, 7).translate(x, h * 0.92, z), box(0.34, 0.07, 0.36, x, h * 0.955, z)];
    const c = car(3, 1, false);
    return { a: painted(merge([...man(0, 0), ...man(1.1, 0.8, 1.4), ...c.a])), d: merge([...c.d, barrel(0.07, 0.07, 1.7, 0.2, 1.4, 0.35, 0.82, 10), box(0.08, 0.2, 0.2, 0.2, 1.75, -0.05), cyl(0.012, 0.02, 1.8, 5).translate(3.7, 2.0, 2.6)]), g: merge(c.g) };
  });
  return { root: assemble([[g.a, m.army], [g.d, m.dark], [g.g, m.glass]]) };
}

export function makeFuel(): UnitModel {
  const m = mats();
  const g = once('fuel', () => { const t = cyl(4.6, 4.6, 5.4, 32); t.translate(0, 2.7, 0); const roof = new THREE.ConeGeometry(4.65, 0.8, 32); roof.translate(0, 5.8, 0); const stair = Array.from({ length: 20 }, (_, i) => { const a = 0.5 + i * 0.075; return box(0.8, 0.07, 0.36, Math.sin(a) * 4.95, 0.3 + i * 0.27, Math.cos(a) * 4.95, a + Math.PI / 2); }), rings = [1.8, 3.6, 5.38].map((y) => cyl(4.64, 4.64, 0.09, 32).translate(0, y, 0)), pipe = [tube(0.2, 0.2, 2.4, 1.6, 0.6, 5.6, 10), tube(0.2, 0.2, 2.4, 2.3, 0.6, 5.6, 10), cyl(0.35, 0.35, 0.5, 12).translate(1.2, 6.2, 0.6)];
    return { t: merge([t, roof, ...rings]), d: merge([...stair, ...pipe, box(0.5, 5.6, 0.12, 0, 2.8, 4.65), box(12.4, 0.8, 0.25, 0, 0.4, 6.2), box(12.4, 0.8, 0.25, 0, 0.4, -6.2), box(0.25, 0.8, 12.4, 6.2, 0.4, 0), box(0.25, 0.8, 12.4, -6.2, 0.4, 0)]) }; });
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

/** Raptor class patrol boat: 17 m, sloped cabin, a gun on a remote mount and machine guns at the sides. */
export function makeBoat(): UnitModel {
  const m = mats();
  const g = once('boat', () => {
    const L = 19, f = { length: L, halfWidth: 4 };
    return {
      h: merge([hull(L, 5, 1.7, f).translate(0, 0, -L / 2), slab([[-4.6, 1.8], [-4.2, 2.45], [-2.6, 2.6], [-1.3, 4.0], [2.6, 4.1], [3.4, 2.8], [4.2, 2.7], [4.4, 1.7]], 1.95, 0, 0.17, 2.2), slab([[-0.5, 4.0], [-0.1, 4.7], [1.6, 4.7], [1.9, 4.0]], 1.0, 0, 0.2, 4), slab([[0.5, 4.6], [0.75, 6.1], [1.35, 6.1], [1.6, 4.6]], 0.4, 0, 0.3, 4.6), cyl(0.45, 0.6, 0.5, 14).translate(0, 2.0, -6), box(3.6, 0.5, 0.12, 0, 2.2, 8.6), ...[-1, 1].map((s) => box(0.1, 0.5, 4, s * 2.0, 2.2, 6.6))]),
      d: merge([box(2.7, 0.62, 0.1, 0, 3.32, -2.02, 0, 0.75), ...[-1, 1].map((s) => box(0.06, 0.5, 3, s * 1.62, 3.4, 0.4)), box(0.5, 0.45, 0.8, 0, 2.55, -6), barrel(0.06, 0.045, 1.7, 0, 2.6, -6.3, 0.08), box(2.0, 0.16, 0.26, 0, 6.3, 1.05), cyl(0.05, 0.08, 1.9, 6).translate(0, 7.1, 1.05), ...[-1, 1].flatMap((s) => [barrel(0.04, 0.035, 1.3, s * 1.9, 2.75, 5.2, 0.05), box(0.12, 0.7, 0.12, s * 1.9, 2.35, 5.3), cyl(0.015, 0.025, 2.4, 5).translate(s * 0.8, 5.8, 1.7)]), box(3.4, 0.04, 3.6, 0, 1.98, 6.6)]),
    };
  });
  return { root: assemble([[g.h, m.navy], [g.d, m.dark]]) };
}

/** Tarantul class corvette: 56 m, two pairs of big missile tubes along the bridge, a gun ahead and a round radar on the mast. */
export function makeCorvette(): UnitModel {
  const m = mats();
  const g = once('corvette', () => {
    const L = 52, f = { length: L, halfWidth: 9 }, tubes = [-1, 1].flatMap((s) => [0, 1.35].map((y) => barrel(0.62, 0.62, 8.6, s * 4.1, 4.4 + y, 3.4, 0.2, 14)));
    const dome = new THREE.SphereGeometry(1.7, 18, 12); dome.translate(0, 11.4, -4.6);
    return {
      h: merge([hull(L, 10, 3.2, f).translate(0, 0, -L / 2), slab([[-10.5, 3.2], [-9.6, 5.8], [-8.2, 6.2], [-7.2, 8.6], [-1.2, 8.8], [0.4, 6.4], [11, 6.2], [11.8, 3]], 3.3, 0, 0.06, 4), slab([[-6.4, 8.5], [-5.6, 9.9], [-3.2, 9.9], [-2.8, 8.5]], 1.9, 0, 0.12, 8.5), slab([[-2.6, 6.4], [-1.9, 15], [-0.9, 15], [1.2, 6.4]], 1.5, 0, 0.085, 6.4), dome, ...tubes, slab([[3.4, 6.2], [4, 8], [8.4, 8], [9.2, 6.2]], 2.0, 0, 0.12, 6.2), slab([[-17.4, 3.6], [-17, 5], [-15.8, 5.7], [-14.2, 5.6], [-13.4, 3.6]], 1.5, 0, 0.2, 4), ...[-1, 1].map((s) => cyl(0.8, 0.95, 1.4, 12).translate(s * 2.1, 6.9, 10.2)), box(7.5, 0.1, 0.1, 0, 4.4, -23.5)]),
      deck: merge([box(8.2, 0.2, 13, 0, 3.0, 18.6)]),
      d: merge([box(5.4, 0.75, 0.2, 0, 7.7, -7.75, 0, 0.4), ...[-1, 1].map((s) => box(0.1, 0.7, 4.6, s * 2.42, 7.9, -4.6)), barrel(0.16, 0.12, 5, 0, 4.9, -16.8, 0.12), box(3.0, 0.12, 3.4, 0, 8.05, 6.2), ...[-1, 1].flatMap((s) => [...[0, 1.35].map((y) => barrel(0.66, 0.66, 0.2, s * 4.1, 4.4 + y + Math.sin(0.2) * 8.5, 3.4 - Math.cos(0.2) * 8.5, 0.2, 14)), barrel(0.12, 0.1, 1.7, s * 2.1, 7.1, 10, 0.5)]), box(4.6, 0.18, 0.25, 0, 13.4, -1.4), cyl(0.06, 0.12, 4, 6).translate(0, 17, -1.4)]),
      dish: merge([box(5.6, 1.4, 0.3, 0, 0, 0), box(0.5, 0.8, 0.8, 0, -0.8, 0.3)]),
    };
  });
  const root = assemble([[g.h, m.navy], [g.deck, m.deck], [g.d, m.dark]]);
  const dish = assemble([[g.dish, m.metal]]); dish.position.set(0, 16.4, -1.4); root.add(dish);
  return { root, update: (t) => { dish.rotation.y = t * 1.6; } };
}

// ------------------------------------------------------------------ munitions

/**
 * What the enemy fires, each at its own shape with the nose toward -z: the light body, the dark parts, and how much larger than life it is drawn.
 * S-300 (48N6, 7.5 m): a plain tube with four small fins at the very back. Tor and its naval twin (9M330, 2.9 m): canards ahead, folding fins behind.
 * R-77 (3.6 m): long low wings and lattice fins. R-73 (2.9 m): two sets of small fins in the nose. Igla (1.6 m): a thin stick with a needle.
 */
const FOES: Record<string, { size: number; tone: number; make(): [THREE.BufferGeometry[], THREE.BufferGeometry[]] }> = {
  s300: { size: 1.7, tone: 0xc9ccc4, make: () => [[tube(0.26, 0.26, 5.9, 0, 0, 0.75, 20), tube(0.13, 0.26, 1.1, 0, 0, -2.75, 20), ...cross(0.42, 0.62, 3.3, 0.24, 0.05)], [tube(0.012, 0.13, 0.45, 0, 0, -3.52, 16), tube(0.266, 0.266, 0.16, 0, 0, -1.9, 20), tube(0.266, 0.266, 0.1, 0, 0, 1.2, 20), tube(0.2, 0.25, 0.2, 0, 0, 3.78, 18)]] },
  tor: { size: 2.9, tone: 0xb9beb6, make: () => [[tube(0.118, 0.118, 2.2, 0, 0, 0.3, 16), tube(0.05, 0.118, 0.45, 0, 0, -1.02, 16), ...cross(0.17, 0.2, -0.78, 0.1, 0.02), ...cross(0.27, 0.42, 1.1, 0.1, 0.025)], [tube(0.008, 0.05, 0.2, 0, 0, -1.35, 12), tube(0.122, 0.122, 0.07, 0, 0, -0.45, 16), tube(0.09, 0.112, 0.08, 0, 0, 1.43, 14)]] },
  r77: { size: 2.3, tone: 0xd3d6d2, make: () => [[tube(0.1, 0.1, 3.0, 0, 0, 0.3, 16), tube(0.055, 0.1, 0.34, 0, 0, -1.37, 16), ...cross(0.12, 1.15, 0.1, 0.09, 0.02)], [tube(0.008, 0.055, 0.3, 0, 0, -1.68, 12), ...[0, 1, 2, 3].flatMap((i) => [0.1, 0.26, 0.42].map((r) => turned(box(0.22, 0.03, 0.09, 0, r, 1.55), i)).concat([-0.1, 0, 0.1].map((x) => turned(box(0.022, 0.34, 0.09, x, 0.26, 1.55), i)))), tube(0.08, 0.095, 0.1, 0, 0, 1.83, 14)]] },
  r73: { size: 2.5, tone: 0xcfd2cd, make: () => [[tube(0.085, 0.085, 2.3, 0, 0, 0.25, 16), tube(0.06, 0.085, 0.3, 0, 0, -1.05, 16), ...cross(0.12, 0.14, -0.93, 0.07, 0.016), ...cross(0.17, 0.22, -0.6, 0.075, 0.016), ...cross(0.2, 0.5, 1.12, 0.075, 0.02)], [new THREE.SphereGeometry(0.062, 14, 10).translate(0, 0, -1.2), tube(0.088, 0.088, 0.06, 0, 0, -0.35, 16), tube(0.06, 0.08, 0.08, 0, 0, 1.43, 12)]] },
  igla: { size: 3.6, tone: 0x7c8268, make: () => [[tube(0.036, 0.036, 1.3, 0, 0, 0.1, 12), ...cross(0.09, 0.08, 0.72, 0.03, 0.01), ...cross(0.06, 0.06, -0.42, 0.03, 0.01)], [tube(0.022, 0.034, 0.12, 0, 0, -0.61, 12), rod([0, 0, -0.6], [0, 0, -0.82], 0.012), tube(0.025, 0.034, 0.05, 0, 0, 0.77, 10)]] },
};
const turned = (g: THREE.BufferGeometry, i: number) => g.rotateZ((i / 4) * Math.PI * 2 + Math.PI / 4);
/** Four swept fins: how far they stand out, their length, where they sit, the body under them and their thickness. */
const cross = (out: number, l: number, z: number, r: number, t: number) => [0, 1, 2, 3].map((i) => { const g = box(t, out, l, 0, r + out / 2, z), p = g.getAttribute('position'); for (let k = 0; k < p.count; k++) if (p.getY(k) > r + out / 2) { const q = p.getZ(k); p.setZ(k, q < z ? q + Math.min(l * 0.55, out * 0.8) : q); } g.computeVertexNormals(); return turned(g, i); });
/** Every kind of missile the other side fires. */
export const FOE_MISSILES = Object.keys(FOES);
export const missileSize = (kind: string) => FOES[kind]?.size ?? 2.3;

/** A missile or bomb. The enemy's come in two colours. */
export function makeMunition(kind: string): THREE.Mesh {
  const F = FOES[kind];
  if (F) {
    const g = once('foe-' + kind, () => { const [a, d] = F.make(); return { a: merge(a), d: merge(d), m: new THREE.MeshStandardNodeMaterial({ color: F.tone, roughness: 0.5, metalness: 0.15 }) }; });
    const m = new THREE.Mesh(g.a, g.m), d = new THREE.Mesh(g.d, mats().dark); m.castShadow = true; m.add(d); return m;
  }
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
      default: return merge(dart(3.4, 0.09, 0.25, 0.4));
    }
  });
  const tone = ({ gbu31: 0x565c4c, agm65: 0x6d7156, gbu39: 0x8f979a, gbu53: 0x9aa2a4 } as Record<string, number>)[kind] ?? 0xc4c8c8;
  const mat = once('munmat-' + tone, () => new THREE.MeshStandardNodeMaterial({ color: tone, roughness: 0.5, metalness: 0.2 }));
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}
