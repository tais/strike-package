import * as THREE from 'three/webgpu';
import { both, box, canvasTexture, loft, merge, outward, surface, tube, weather, type SurfaceDef, type UvFrame } from './kit.ts';
import type { UnitModel } from './enemies.ts';

const cache = new Map<string, any>();
const once = <T>(k: string, f: () => T): T => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as T; };
const std = (o: THREE.MeshStandardNodeMaterialParameters) => new THREE.MeshStandardNodeMaterial(o);
const glass = () => once('glass', () => std({ color: 0x0b1216, roughness: 0.12, metalness: 0.7 }));
const dark = () => once('dark', () => std({ color: 0x191b1c, roughness: 0.75, side: THREE.DoubleSide }));
const hot = () => once('hot', () => new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 2.0, 0.8), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));

function assemble(parts: [THREE.BufferGeometry, THREE.Material, boolean?][]) {
  const g = new THREE.Group(); for (const [geo, mat, shadow] of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = shadow !== false; g.add(m); } return g;
}
/** Paint seen from above, drawn in metres: x from the centreline, X back from the nose. Lines are mirrored. */
function skin(f: UvFrame, base: string, draw: (poly: (col: string, p: number[][]) => void, line: (p: number[][], w?: number) => void) => void) {
  return canvasTexture(1024, 1024, (c) => {
    c.fillStyle = base; c.fillRect(0, 0, 1024, 1024); const u = (x: number) => (0.5 + x / (2 * f.halfWidth)) * 1024, v = (X: number) => (X / f.length) * 1024;
    const path = (p: number[][], s: number) => { c.beginPath(); p.forEach(([x, X], i) => (i ? c.lineTo(u(x * s), v(X)) : c.moveTo(u(x * s), v(X)))); };
    draw((col, p) => { c.fillStyle = col; for (const s of [-1, 1]) { path(p, s); c.fill(); } }, () => {});
    weather(c, 1024, 1024, 1.8, 12); c.strokeStyle = 'rgba(36,42,46,0.5)';
    draw(() => {}, (p, w = 1.6) => { c.lineWidth = w; for (const s of [-1, 1]) { path(p, s); c.stroke(); } });
  });
}
const PROP = (n: number, r: number) => merge(Array.from({ length: n }, (_, i) => { const b = box(0.36, r, 0.09, 0, r / 2, 0); b.rotateZ((i / n) * 6.2832); return b; }));

// ------------------------------------------------------------------ Tu-22M3: 42.5 m long, wings half swept

const BF: UvFrame = { length: 42.5, halfWidth: 15.5 }, BC = 23;
export const BACKFIRE_NOZZLES: [number, number, number][] = [[-1.16, 0.05, 42.4 - BC], [1.16, 0.05, 42.4 - BC]];
export function makeBackfire(): UnitModel {
  const p = once('backfire', () => {
    const F = BF;
    const body = loft([
      { X: 0, w: 0.04, y: -0.35, top: 0.04, bot: 0.04 }, { X: 1.4, w: 0.5, y: -0.25, top: 0.48, bot: 0.48 }, { X: 4, w: 0.92, y: -0.05, top: 0.95, bot: 0.9 }, { X: 6.6, w: 1.1, y: 0.05, top: 1.3, bot: 1.05 },
      { X: 9, w: 1.16, y: 0.05, top: 1.35, bot: 1.12 }, { X: 14, w: 1.25, y: 0.02, top: 1.2, bot: 1.2 }, { X: 20, w: 1.4, y: 0, top: 1.2, bot: 1.25, nt: 2.4 }, { X: 28, w: 1.5, y: 0, top: 1.25, bot: 1.25, nt: 2.4 },
      { X: 36, w: 1.3, y: 0.1, top: 1.15, bot: 1.05 }, { X: 41, w: 0.7, y: 0.3, top: 0.8, bot: 0.55 }, { X: 42.4, w: 0.36, y: 0.6, top: 0.4, bot: 0.4 },
    ], F, 34);
    // Big flat-sided intakes on the shoulders, running all the way back to the nozzles.
    const trunk = loft([
      { X: 13.6, x: 2.02, w: 0.74, y: 0.1, top: 1.02, bot: 0.86, nt: 9, nb: 9 }, { X: 14.6, x: 2.04, w: 0.84, y: 0.05, top: 1.05, bot: 1.0, nt: 9, nb: 9 }, { X: 19, x: 1.9, w: 1.0, y: 0, top: 1.12, bot: 1.1, nt: 5, nb: 5 },
      { X: 27, x: 1.6, w: 1.2, y: 0, top: 1.2, bot: 1.2, nt: 3.4, nb: 3.4 }, { X: 35, x: 1.3, w: 1.16, y: 0.04, top: 1.16, bot: 1.12 }, { X: 40.6, x: 1.16, w: 0.98, y: 0.05, top: 0.98, bot: 0.98 },
    ], F, 26, { capFront: false });
    const glove: SurfaceDef = { rootLE: [2.2, -0.3, 15.8], tipLE: [6.1, -0.35, 23.2], tipTE: [6.1, -0.35, 29.4], rootTE: [2.2, -0.3, 30.4], thick: 0.6, tipThick: 0.36 };
    const outer: SurfaceDef = { rootLE: [5.6, -0.35, 22.8], tipLE: [14.9, -0.3, 32.4], tipTE: [14.6, -0.3, 35.0], rootTE: [5.6, -0.35, 28.9], thick: 0.34, tipThick: 0.1 };
    const stab: SurfaceDef = { rootLE: [1.9, -0.1, 34.6], tipLE: [5.7, -0.2, 39.8], tipTE: [5.7, -0.2, 42.0], rootTE: [1.9, -0.1, 40.4], thick: 0.24, tipThick: 0.1 };
    const fin = surface({ rootLE: [0, 1.0, 31.4], tipLE: [0, 7.9, 39.0], tipTE: [0, 7.9, 41.9], rootTE: [0, 1.0, 40.6], thick: 0.42, tipThick: 0.14, side: true }, F); fin.userData.side = true;
    const spine = surface({ rootLE: [0, 0.9, 21], tipLE: [0, 2.7, 33.4], tipTE: [0, 2.7, 37], rootTE: [0, 0.9, 37], thick: 0.5, tipThick: 0.3, side: true }, F); spine.userData.side = true;
    const canopy = loft([{ X: 5.6, w: 0.1, y: 1.0, top: 0.05, bot: 0.05 }, { X: 6.5, w: 0.82, y: 1.02, top: 0.42, bot: 0.1 }, { X: 7.6, w: 0.9, y: 1.12, top: 0.4, bot: 0.1 }, { X: 8.8, w: 0.8, y: 1.24, top: 0.16, bot: 0.1 }], F, 20);
    const map = skin(F, '#8d9ba1', (poly, line) => {
      poly('#74858d', [[6, 23], [14.9, 32.4], [14.8, 33.2], [6, 24.4]]); poly('#7c8b92', [[0, 0], [0.6, 0], [1.2, 6], [0, 6]]); poly('#5c676c', [[0.3, 38], [2.4, 38], [2.4, 42.5], [0.3, 42.5]]); poly('#97a4a9', [[1.6, 16], [2.8, 16], [2.6, 34], [1.6, 34]]);
      line([[5.6, 22.8], [5.6, 29]], 2.4); line([[6, 27.2], [14.4, 34.2]]); line([[9.8, 27], [9.8, 31.5]]); line([[2.4, 28.4], [5.6, 28]]); line([[1.0, 12], [1.0, 34]]); line([[0, 12], [1.2, 12]]); line([[0, 20], [2.8, 20]]); line([[0, 28], [2.8, 28]]); line([[2, 39.2], [5.6, 41.2]]); line([[1.3, 14.8], [2.8, 14.8]], 2.2);
    });
    const missile = [tube(0.46, 0.46, 9.4, 0, -1.62, 25.5, 18), tube(0.03, 0.46, 2.1, 0, -1.62, 19.8, 18)];
    return {
      skin: merge([outward(body), ...both(outward(trunk, 1.6, 0)), ...both(surface(glove, F)), ...both(surface(outer, F)), ...both(surface(stab, F))], BC), fins: merge([fin, spine], BC), canopy: merge([outward(canopy, 0, 1)], BC),
      dark: merge([...both(box(1.5, 1.9, 0.2, 2.02, 0.12, 13.9)), ...both(tube(1.0, 0.86, 1.5, 1.16, 0.05, 41.4, 24, true)), tube(0.09, 0.09, 1.2, 0, 0.75, 42.8, 8)], BC), store: merge(missile, BC),
      glow: merge(both((() => { const g = new THREE.CircleGeometry(0.8, 22); g.translate(1.16, 0.05, 41.6 - BC); return g; })())), mat: std({ map, roughness: 0.58, metalness: 0.2 }), fin: std({ color: 0x7b8a92, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide }), white: std({ color: 0xc9ccc8, roughness: 0.5 }),
    };
  });
  return { root: assemble([[p.skin, p.mat], [p.fins, p.fin], [p.canopy, glass()], [p.dark, dark()], [p.store, p.white], [p.glow, hot(), false]]) };
}

// ------------------------------------------------------------------ Tu-95: 46 m long, 50 m span, eight-bladed contra-rotating propellers

const TF: UvFrame = { length: 47, halfWidth: 26 }, TC = 22;
export function makeBear(): UnitModel {
  const engines: [number, number][] = [[6.3, 14.2], [12.9, 19.0]];
  const p = once('bear', () => {
    const F = TF;
    const body = loft([
      { X: 0, w: 0.5, y: -0.25, top: 0.5, bot: 0.55 }, { X: 1.4, w: 1.05, y: -0.1, top: 1.1, bot: 1.1 }, { X: 3.6, w: 1.36, y: 0, top: 1.55, bot: 1.4 }, { X: 7, w: 1.45, y: 0, top: 1.45, bot: 1.45 }, { X: 32, w: 1.45, y: 0, top: 1.45, bot: 1.45 },
      { X: 39, w: 1.15, y: 0.2, top: 1.2, bot: 1.1 }, { X: 44.4, w: 0.72, y: 0.45, top: 0.75, bot: 0.65 }, { X: 46.2, w: 0.5, y: 0.5, top: 0.5, bot: 0.5 },
    ], F, 34);
    const wing: SurfaceDef = { rootLE: [1.1, 0.35, 13.9], tipLE: [25, 0.1, 31.0], tipTE: [25, 0.1, 34.0], rootTE: [1.1, 0.35, 22.6], thick: 1.0, tipThick: 0.3 };
    const stab: SurfaceDef = { rootLE: [0.7, 0.75, 38.4], tipLE: [7.3, 0.95, 43.2], tipTE: [7.3, 0.95, 45.0], rootTE: [0.7, 0.75, 42.9], thick: 0.4, tipThick: 0.16 };
    const fin = surface({ rootLE: [0, 1.0, 34.8], tipLE: [0, 8.6, 41.8], tipTE: [0, 8.6, 44.8], rootTE: [0, 1.0, 43.4], thick: 0.55, tipThick: 0.2, side: true }, F); fin.userData.side = true;
    const pods = engines.flatMap(([x, X]) => both(outward(loft([{ X, x, w: 0.42, y: 0.2, top: 0.42, bot: 0.42 }, { X: X + 1.3, x, w: 0.74, y: 0.2, top: 0.74, bot: 0.76 }, { X: X + 5, x, w: 0.78, y: 0.15, top: 0.78, bot: 0.85 }, { X: X + (x < 8 ? 15.5 : 9), x, w: 0.08, y: 0.1, top: 0.1, bot: 0.1 }], F, 20), x, 0.15)));
    const spinner = engines.flatMap(([x, X]) => both(tube(0.08, 0.42, 1.3, x, 0.2, X - 0.5, 16)));
    const map = skin(F, '#a3abad', (poly, line) => {
      poly('#8b9598', [[1.2, 13.8], [25, 31], [25, 31.8], [1.2, 15.6]]); poly('#7e878a', [[5.6, 19], [7, 19], [7, 29], [5.6, 29]]); poly('#7e878a', [[12.3, 24], [13.5, 24], [13.5, 32], [12.3, 32]]); poly('#b2b9ba', [[0, 8], [0.8, 8], [0.8, 34], [0, 34]]);
      line([[1.4, 20.4], [24.6, 33.2]]); line([[9.6, 20.4], [9.6, 26.6]]); line([[17, 25.8], [17, 30.6]]); line([[1.0, 7], [1.0, 36]]); for (const X of [7, 13, 23, 31, 37]) line([[0, X], [1.4, X]]); line([[1, 42.2], [7.2, 44.5]]);
    });
    const canopy = loft([{ X: 2.4, w: 0.7, y: 1.0, top: 0.2, bot: 0.1 }, { X: 3.2, w: 0.95, y: 1.15, top: 0.5, bot: 0.1 }, { X: 4.4, w: 0.9, y: 1.25, top: 0.42, bot: 0.1 }, { X: 5.2, w: 0.7, y: 1.3, top: 0.1, bot: 0.1 }], F, 18);
    const nose = new THREE.SphereGeometry(0.62, 18, 12); nose.translate(0, -0.3, 0.35);
    const stores = both(box(1.0, 1.0, 7.6, 3.6, -1.0, 18.5)).concat(both(tube(0.03, 0.5, 1.2, 3.6, -1.0, 14.1, 12)));
    return {
      skin: merge([outward(body), ...both(surface(wing, F)), ...both(surface(stab, F)), ...pods], TC), fin: merge([fin], TC), dark: merge([...spinner, tube(0.09, 0.09, 1.6, 0, 0.5, 46.8, 8), tube(0.12, 0.08, 3.6, 0, 1.15, -0.8, 8)], TC), glass: merge([outward(canopy, 0, 1.1), nose], TC), store: merge(stores, TC),
      prop: PROP(4, 2.8), disc: new THREE.CircleGeometry(2.85, 36), mat: std({ map, roughness: 0.42, metalness: 0.45 }), finMat: std({ color: 0x9aa3a5, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide }), white: std({ color: 0xbfc3c0, roughness: 0.55 }),
      blur: new THREE.MeshBasicNodeMaterial({ color: 0x23282b, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    };
  });
  const root = assemble([[p.skin, p.mat], [p.fin, p.finMat], [p.dark, dark()], [p.glass, glass()], [p.store, p.white]]), props: [THREE.Mesh, number][] = [];
  for (const [x, X] of engines) for (const s of [-1, 1]) for (const k of [0, 1]) { const m = new THREE.Mesh(p.prop, dark()); m.position.set(s * x, 0.2, X - 0.55 + k * 0.5 - TC); root.add(m); props.push([m, k ? -1 : 1]); if (!k) { const d = new THREE.Mesh(p.disc, p.blur); d.position.copy(m.position); root.add(d); } }
  return { root, update: (t) => { for (const [m, s] of props) m.rotation.z = s * t * 38; } };
}

/** Kh-22 class anti-ship missile: 11.6 m long, delta wings, rocket motor. */
export function makeAsm(): UnitModel {
  const g = once('asm', () => { const F: UvFrame = { length: 11.6, halfWidth: 2 }, w: SurfaceDef = { rootLE: [0.4, 0, 4.6], tipLE: [1.5, 0, 8.6], tipTE: [1.5, 0, 9.3], rootTE: [0.4, 0, 9.3], thick: 0.1 };
    return { b: merge([tube(0.46, 0.46, 9, 0, 0, 7, 18), tube(0.02, 0.46, 2.6, 0, 0, 1.3, 18), ...both(surface(w, F)), box(0.07, 1.5, 1.4, 0, 0.8, 10.4), box(0.07, 0.9, 1.1, 0, -0.75, 10.5), box(2.6, 0.07, 1.2, 0, 0, 10.5)], 6), m: std({ color: 0xcfd1cd, roughness: 0.5, metalness: 0.1 }) }; });
  return { root: assemble([[g.b, g.m]]) };
}
