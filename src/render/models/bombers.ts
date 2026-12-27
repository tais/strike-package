import * as THREE from 'three/webgpu';
import { both, box, canvasTexture, loft, merge, numbers, outward, surface, tube, weather, type SurfaceDef, type UvFrame } from './kit.ts';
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
/** The red star with a white edge, point forward. */
function star(poly: (col: string, p: number[][]) => void, x: number, X: number, r: number) {
  const at = (q: number) => Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.2832, d = i % 2 ? q * 0.4 : q; return [x + Math.sin(a) * d, X - Math.cos(a) * d]; }); poly('#e4e6e3', at(r * 1.22)); poly('#b3231f', at(r));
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
      star(poly, 11.2, 30.7, 0.85); line([[5.6, 22.8], [5.6, 29]], 2.4); line([[6, 27.2], [14.4, 34.2]]); line([[9.8, 27], [9.8, 31.5]]); line([[2.4, 28.4], [5.6, 28]]); line([[1.0, 12], [1.0, 34]]); line([[0, 12], [1.2, 12]]); line([[0, 20], [2.8, 20]]); line([[0, 28], [2.8, 28]]); line([[2, 39.2], [5.6, 41.2]]); line([[1.3, 14.8], [2.8, 14.8]], 2.2);
    });
    const missile = [tube(0.46, 0.46, 9.4, 0, -1.62, 25.5, 18), tube(0.03, 0.46, 2.1, 0, -1.62, 19.8, 18)];
    return {
      no: numbers(outward(body), BC, ['33', '45', '12', '57'], '#c22a22', 7.6, 0.25, 0.7, 0.15),
      skin: merge([outward(body), ...both(outward(trunk, 1.6, 0)), ...both(surface(glove, F)), ...both(surface(outer, F)), ...both(surface(stab, F))], BC), fins: merge([fin, spine], BC), canopy: merge([outward(canopy, 0, 1)], BC),
      dark: merge([...both(box(1.5, 1.9, 0.2, 2.02, 0.12, 13.9)), ...both(tube(1.0, 0.86, 1.5, 1.16, 0.05, 41.4, 24, true)), tube(0.09, 0.09, 1.2, 0, 0.75, 42.8, 8)], BC), store: merge(missile, BC),
      glow: merge(both((() => { const g = new THREE.CircleGeometry(0.8, 22); g.translate(1.16, 0.05, 41.6 - BC); return g; })())), mat: std({ map, roughness: 0.58, metalness: 0.2 }), fin: std({ color: 0x7b8a92, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide }), white: std({ color: 0xc9ccc8, roughness: 0.5 }),
    };
  });
  return { root: assemble([[p.skin, p.mat], p.no(), [p.fins, p.fin], [p.canopy, glass()], [p.dark, dark()], [p.store, p.white], [p.glow, hot(), false]]) };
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
      star(poly, 19, 29, 1.05); line([[1.4, 20.4], [24.6, 33.2]]); line([[9.6, 20.4], [9.6, 26.6]]); line([[17, 25.8], [17, 30.6]]); line([[1.0, 7], [1.0, 36]]); for (const X of [7, 13, 23, 31, 37]) line([[0, X], [1.4, X]]); line([[1, 42.2], [7.2, 44.5]]);
    });
    const canopy = loft([{ X: 2.4, w: 0.7, y: 1.0, top: 0.2, bot: 0.1 }, { X: 3.2, w: 0.95, y: 1.15, top: 0.5, bot: 0.1 }, { X: 4.4, w: 0.9, y: 1.25, top: 0.42, bot: 0.1 }, { X: 5.2, w: 0.7, y: 1.3, top: 0.1, bot: 0.1 }], F, 18);
    const nose = new THREE.SphereGeometry(0.62, 18, 12); nose.translate(0, -0.3, 0.35);
    const stores = both(box(1.0, 1.0, 7.6, 3.6, -1.0, 18.5)).concat(both(tube(0.03, 0.5, 1.2, 3.6, -1.0, 14.1, 12)));
    return {
      no: numbers(outward(body), TC, ['20', '59', '14', '62'], '#c22a22', 5.6, 0.3, 0.8, 0.15),
      skin: merge([outward(body), ...both(surface(wing, F)), ...both(surface(stab, F)), ...pods], TC), fin: merge([fin], TC), dark: merge([...spinner, tube(0.09, 0.09, 1.6, 0, 0.5, 46.8, 8), tube(0.12, 0.08, 3.6, 0, 1.15, -0.8, 8)], TC), glass: merge([outward(canopy, 0, 1.1), nose], TC), store: merge(stores, TC),
      prop: PROP(4, 2.8), disc: new THREE.CircleGeometry(2.85, 36), mat: std({ map, roughness: 0.42, metalness: 0.45 }), finMat: std({ color: 0x9aa3a5, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide }), white: std({ color: 0xbfc3c0, roughness: 0.55 }),
      blur: new THREE.MeshBasicNodeMaterial({ color: 0x23282b, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    };
  });
  const root = assemble([[p.skin, p.mat], p.no(), [p.fin, p.finMat], [p.dark, dark()], [p.glass, glass()], [p.store, p.white]]), props: [THREE.Mesh, number][] = [];
  for (const [x, X] of engines) for (const s of [-1, 1]) for (const k of [0, 1]) { const m = new THREE.Mesh(p.prop, dark()); m.position.set(s * x, 0.2, X - 0.55 + k * 0.5 - TC); root.add(m); props.push([m, k ? -1 : 1]); if (!k) { const d = new THREE.Mesh(p.disc, p.blur); d.position.copy(m.position); root.add(d); } }
  return { root, update: (t) => { for (const [m, s] of props) m.rotation.z = s * t * 38; } };
}

// ------------------------------------------------------------------ Su-34: 23.3 m long, two side by side behind a flat nose

const UF: UvFrame = { length: 23.3, halfWidth: 7.7 }, UC = 13;
export const FULLBACK_NOZZLES: [number, number, number][] = [[-1.42, -0.08, 20.2 - UC], [1.42, -0.08, 20.2 - UC]];
export function makeFullback(): UnitModel {
  const p = once('fullback', () => {
    const F = UF;
    const body = loft([
      // The nose: wider than it is tall, rounded at the tip, and big because of the two seats behind it.
      { X: 0, w: 0.05, y: -0.4, top: 0.04, bot: 0.04, nt: 1.9, nb: 1.9 }, { X: 0.12, w: 0.27, y: -0.39, top: 0.17, bot: 0.16, nt: 1.85, nb: 1.9 }, { X: 0.45, w: 0.52, y: -0.37, top: 0.37, bot: 0.35, nt: 1.85, nb: 1.9 }, { X: 1.1, w: 0.82, y: -0.32, top: 0.61, bot: 0.56, nt: 1.85, nb: 1.9 }, { X: 2.1, w: 1.09, y: -0.23, top: 0.85, bot: 0.78, nt: 1.85, nb: 1.9 },
      { X: 3.4, w: 1.36, y: -0.12, top: 1.06, bot: 0.9, nt: 1.85, nb: 1.9 }, { X: 5.2, w: 1.53, y: 0, top: 1.2, bot: 0.94, nt: 1.9, nb: 1.95 }, { X: 7.6, w: 1.5, y: 0.08, top: 1.14, bot: 0.78, nt: 1.9 }, { X: 10.4, w: 1.45, y: 0.14, top: 0.9, bot: 0.42, nt: 1.8 }, { X: 13.8, w: 1.45, y: 0.14, top: 0.62, bot: 0.4, nt: 1.8 },
      { X: 17.2, w: 1.05, y: 0.12, top: 0.48, bot: 0.4 }, { X: 19.4, w: 0.52, y: 0.1, top: 0.42, bot: 0.4 }, { X: 22.5, w: 0.38, y: 0.12, top: 0.36, bot: 0.34 }, { X: 23.3, w: 0.08, y: 0.12, top: 0.08, bot: 0.08 },
    ], F, 32);
    const nacelle = loft([
      { X: 9, x: 1.62, w: 0.62, y: -0.55, top: 0.52, bot: 0.72, nt: 5, nb: 4 }, { X: 11, x: 1.6, w: 0.67, y: -0.5, top: 0.56, bot: 0.76, nt: 4, nb: 3.4 }, { X: 14, x: 1.54, w: 0.73, y: -0.32, top: 0.66, bot: 0.76, nt: 2.6, nb: 2.4 },
      { X: 17.4, x: 1.46, w: 0.75, y: -0.12, top: 0.72, bot: 0.74 }, { X: 19.3, x: 1.42, w: 0.66, y: -0.08, top: 0.66, bot: 0.66 },
    ], F, 24, { capFront: false });
    const edge: [number, number][] = [[1.12, 2.5], [1.5, 4.2], [1.76, 6], [2.0, 7.5], [2.24, 8.6], [2.5, 9.4]], strakes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < edge.length - 1; i++) { const [x0, X0] = edge[i], [x1, X1] = edge[i + 1]; strakes.push(...both(surface({ rootLE: [x0, -0.24 + i * 0.075, X0], tipLE: [x1, -0.165 + i * 0.075, X1], tipTE: [x1, 0.13, 15], rootTE: [x0, 0.15, 15], thick: 0.2, tipThick: 0.14 }, F))); }
    const wing: SurfaceDef = { rootLE: [2.35, 0.12, 9.4], tipLE: [7.3, 0.05, 13.6], tipTE: [7.3, 0.05, 15.2], rootTE: [2.35, 0.12, 15.8], thick: 0.3, tipThick: 0.08 };
    const canard: SurfaceDef = { rootLE: [1.5, 0.3, 6.6], tipLE: [3.4, 0.3, 8.2], tipTE: [3.4, 0.3, 8.9], rootTE: [1.5, 0.3, 8.6], thick: 0.12 };
    const stab: SurfaceDef = { rootLE: [2.2, -0.05, 17.4], tipLE: [4.95, -0.05, 19.9], tipTE: [4.95, -0.05, 21.0], rootTE: [2.2, -0.05, 20.7], thick: 0.16 };
    const fin = surface({ rootLE: [2.16, 0.4, 15.6], tipLE: [2.24, 3.4, 18.3], tipTE: [2.24, 3.4, 19.7], rootTE: [2.16, 0.4, 19.3], thick: 0.2, side: true }, F); fin.userData.side = true;
    // The cockpit: one smooth hump, glass over its front 60% with a narrow strip of roof along the top, solid behind. Windscreen and side windows share the glass 70 to 30. It is painted on, by angle around the hump and distance from the nose.
    const seg = 40, X0 = 2.9, X1 = 8.7, cab = loft([
      { X: X0, w: 0.6, y: 0.48, top: 0.2, bot: 0.1 }, { X: 3.3, w: 0.98, y: 0.52, top: 0.46, bot: 0.15, nt: 2.3 }, { X: 3.75, w: 1.15, y: 0.56, top: 0.66, bot: 0.15, nt: 2.5 }, { X: 4.3, w: 1.24, y: 0.6, top: 0.8, bot: 0.15, nt: 2.5 }, { X: 5, w: 1.27, y: 0.63, top: 0.83, bot: 0.15, nt: 2.5 },
      { X: 5.8, w: 1.25, y: 0.67, top: 0.78, bot: 0.15, nt: 2.5 }, { X: 6.6, w: 1.12, y: 0.75, top: 0.62, bot: 0.15, nt: 2.3 }, { X: 7.6, w: 0.85, y: 0.88, top: 0.38, bot: 0.1 }, { X: X1, w: 0.4, y: 1.0, top: 0.08, bot: 0.05 },
    ], F, seg), at = cab.getAttribute('position'), uv = cab.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) uv.setXY(i, (i % (seg + 1)) / seg, 1 - (at.getZ(i) - X0) / (X1 - X0));
    const panes = [[[0.242, 3.08], [0.236, 3.6], [0.225, 4.3], [0.219, 5.0], [0.15, 4.99], [0.07, 4.94], [0.024, 4.88], [0.024, 3.9], [0.045, 3.5], [0.12, 3.2]], [[0.024, 5.03], [0.07, 5.09], [0.15, 5.14], [0.218, 5.15], [0.217, 5.5], [0.2, 5.7], [0.14, 5.82], [0.07, 5.84], [0.024, 5.8]]];
    const glaze = (paint: string, pane: string, wear: boolean) => canvasTexture(1024, 1024, (c) => {
      c.fillStyle = paint; c.fillRect(0, 0, 1024, 1024); if (wear) weather(c, 1024, 1024, 0.8, 5);
      c.lineJoin = 'round';
      // Dark grey against glare around the front of the windscreen; it runs on over the nose.
      if (wear) { const px = (X: number) => ((X - X0) / (X1 - X0)) * 1024; c.save(); c.beginPath(); c.rect(0, 0, 1024, px(4.15)); c.clip(); c.fillStyle = c.strokeStyle = '#2c3236'; c.lineWidth = 64; c.fillRect(0, 0, 1024, px(3.3)); for (const s of [0, 1]) { c.beginPath(); for (const [k, X] of panes[0]) c.lineTo((s ? 0.5 - k : k) * 1024, px(X)); c.closePath(); c.stroke(); } c.restore(); }
      c.fillStyle = c.strokeStyle = pane; c.lineWidth = 7;
      for (const s of [0, 1]) for (const q of panes) { c.beginPath(); for (const [k, X] of q) c.lineTo((s ? 0.5 - k : k) * 1024, ((X - X0) / (X1 - X0)) * 1024); c.closePath(); c.fill(); c.stroke(); }
    }, wear), look = glaze('rgb(255,140,50)', 'rgb(255,30,190)', false);
    const map = skin(F, '#5c9aa8', (poly, line) => {
      poly('#d3d6d2', [[0, 0], [1.3, 0], [1.3, 2.1], [0, 2.1]]); poly('#3b7482', [[0, 2.1], [1.1, 2.1], [1.36, 3.6], [1.36, 7], [0.8, 8.8], [0, 8.8]]); poly('#3b7482', [[2.4, 10], [5.2, 12], [5, 15.6], [2.4, 15.4]]); poly('#2c3236', [[0, 2.15], [0.4, 2.2], [0.85, 2.75], [1.2, 3.45], [1.34, 4.15], [0, 4.15]]); poly('#7db3be', [[0, 8.5], [1.4, 9], [1.4, 15], [0, 15]]); poly('#3b7482', [[1, 15.5], [2.6, 16], [2.6, 19], [1, 19]]); poly('#4b5357', [[0.8, 19], [2.1, 19], [2.1, 20.6], [0.8, 20.6]]);
      star(poly, 5.2, 13.7, 0.62); line([[0, 2.1], [1.2, 2.1]]); line([[2.4, 14.4], [7.2, 14.6]]); line([[2.5, 10.3], [7.2, 14.1]]); line([[4.7, 11.8], [4.7, 15.3]]); line([[1.05, 7.4], [1.05, 17]]); line([[0, 7.6], [1.8, 7.8]]); line([[0, 13], [2.2, 13.2]]); line([[2.3, 19.4], [4.9, 20.4]]);
    });
    const stores = [...both(tube(0.21, 0.21, 3.4, 3.5, -0.62, 12.6, 14)), ...both(tube(0.02, 0.21, 0.7, 3.5, -0.62, 10.6, 14)), ...both(box(0.12, 0.5, 1.4, 3.5, -0.25, 12.8)), ...both(tube(0.09, 0.09, 2.8, 7.35, 0.05, 14, 8))];
    return {
      no: numbers(outward(body), UC, ['03', '21', '36', '48'], '#c22a22', 6.08, 0.32, 0.46, 0.12),
      skin: merge([outward(body), ...both(outward(nacelle, 1.55, -0.3)), ...strakes, ...both(surface(wing, F)), ...both(surface(canard, F)), ...both(surface(stab, F))], UC), fins: merge(both(fin), UC), canopy: merge([outward(cab, 0, 0.8)], UC), cab: std({ map: glaze('#3b7482', '#0a1114', true), roughnessMap: look, metalnessMap: look, roughness: 1, metalness: 1 }),
      dark: merge([...both(tube(0.65, 0.5, 1.1, 1.42, -0.08, 19.8, 22, true)), ...both(tube(0.5, 0.4, 0.8, 1.62, -0.62, 9.8, 14))], UC), store: merge(stores, UC),
      glow: merge(both((() => { const g = new THREE.CircleGeometry(0.46, 18); g.translate(1.42, -0.08, 20 - UC); return g; })())), mat: std({ map, roughness: 0.55, metalness: 0.22 }), fin: std({ color: 0x477f8d, roughness: 0.55, metalness: 0.22, side: THREE.DoubleSide }), white: std({ color: 0xc9ccc8, roughness: 0.5 }),
    };
  });
  return { root: assemble([[p.skin, p.mat], p.no(), [p.fins, p.fin], [p.canopy, p.cab], [p.dark, dark()], [p.store, p.white], [p.glow, hot(), false]]) };
}

// ------------------------------------------------------------------ Tu-160: 54.1 m long, white, wings half swept

const JF: UvFrame = { length: 54.1, halfWidth: 22 }, JC = 30;
export const BLACKJACK_NOZZLES: [number, number, number][] = [[-5.7, -1.05, 46.2 - JC], [-3.85, -1.05, 46.2 - JC], [3.85, -1.05, 46.2 - JC], [5.7, -1.05, 46.2 - JC]];
export function makeBlackjack(): UnitModel {
  const p = once('blackjack', () => {
    const F = JF;
    const body = loft([
      { X: 0, w: 0.05, y: -0.75, top: 0.04, bot: 0.04 }, { X: 1.8, w: 0.5, y: -0.6, top: 0.46, bot: 0.42 }, { X: 4.6, w: 1.0, y: -0.35, top: 0.95, bot: 0.85 }, { X: 7.6, w: 1.3, y: -0.15, top: 1.4, bot: 1.15 }, { X: 12, w: 1.5, y: 0, top: 1.42, bot: 1.35 },
      { X: 20, w: 1.95, y: 0.05, top: 1.36, bot: 1.3, nt: 2.1 }, { X: 30, w: 2.2, y: 0.05, top: 1.32, bot: 1.2, nt: 2.1 }, { X: 40, w: 1.7, y: 0.1, top: 1.2, bot: 1.05 }, { X: 48, w: 0.95, y: 0.25, top: 0.95, bot: 0.75 }, { X: 53, w: 0.36, y: 0.4, top: 0.42, bot: 0.34 }, { X: 54.1, w: 0.05, y: 0.42, top: 0.05, bot: 0.05 },
    ], F, 34);
    // The body widens into the wing along one long curve.
    const root: [number, number][] = [[1.2, 11], [2.1, 15.4], [3.5, 19.8], [5.6, 23.8], [8.6, 27.6]], glove: THREE.BufferGeometry[] = [];
    for (let i = 0; i < root.length - 1; i++) { const [x0, X0] = root[i], [x1, X1] = root[i + 1]; glove.push(...both(surface({ rootLE: [x0, 0, X0], tipLE: [x1, -0.04, X1], tipTE: [x1, -0.04, 38.6 - i * 0.9], rootTE: [x0, 0, 39.5 - i * 0.9], thick: 1.5 - i * 0.24, tipThick: 1.26 - i * 0.24 }, F))); }
    const outer: SurfaceDef = { rootLE: [8.1, -0.04, 27.1], tipLE: [21.2, 0, 38.6], tipTE: [21.0, 0, 41.2], rootTE: [8.1, -0.04, 35.0], thick: 0.62, tipThick: 0.16 };
    const pod = loft([
      { X: 23.6, x: 4.78, w: 1.75, y: -1.05, top: 0.72, bot: 0.78, nt: 9, nb: 9 }, { X: 25.4, x: 4.78, w: 1.86, y: -1.05, top: 0.85, bot: 0.92, nt: 8, nb: 8 }, { X: 34, x: 4.78, w: 1.9, y: -1.05, top: 0.95, bot: 0.98, nt: 6, nb: 5 }, { X: 41, x: 4.78, w: 1.84, y: -1.05, top: 0.85, bot: 0.88, nt: 4, nb: 4 }, { X: 44.6, x: 4.78, w: 1.72, y: -1.05, top: 0.76, bot: 0.76, nt: 3.4, nb: 3.4 },
    ], F, 28, { capFront: false });
    const fin = surface({ rootLE: [0, 0.9, 38.6], tipLE: [0, 7.4, 47.6], tipTE: [0, 7.4, 51], rootTE: [0, 0.9, 50.2], thick: 0.62, tipThick: 0.2, side: true }, F); fin.userData.side = true;
    const stab: SurfaceDef = { rootLE: [0.15, 2.9, 42.6], tipLE: [6.7, 2.9, 48], tipTE: [6.7, 2.9, 50.2], rootTE: [0.15, 2.9, 49.6], thick: 0.32, tipThick: 0.12 };
    const canopy = loft([{ X: 5.2, w: 0.5, y: 0.52, top: 0.05, bot: 0.05 }, { X: 6.1, w: 0.92, y: 0.72, top: 0.36, bot: 0.1 }, { X: 7.3, w: 1.0, y: 0.94, top: 0.3, bot: 0.1 }, { X: 8, w: 0.85, y: 1.1, top: 0.12, bot: 0.05 }], F, 20);
    const map = skin(F, '#d9dcda', (poly, line) => {
      poly('#c5cac9', [[8.4, 27.4], [21.2, 38.6], [21.1, 39.4], [8.4, 28.8]]); poly('#e4e7e5', [[0, 9], [1.2, 11], [1.8, 40], [0, 44]]); poly('#8f9698', [[2.9, 40.5], [6.7, 40.5], [6.7, 46.4], [2.9, 46.4]]); poly('#aab0b1', [[3, 36.6], [6.6, 36.6], [6.6, 40.5], [3, 40.5]]); poly('#b9bfbf', [[0, 0], [0.4, 0], [0.7, 2.4], [0, 2.4]]);
      star(poly, 15.2, 35.9, 1.05); line([[8.1, 27.1], [8.1, 35.2]], 2.6); line([[8.6, 33.2], [20.8, 40.3]]); line([[12.6, 31.2], [12.6, 36.4]]); line([[17, 35], [17, 38.6]]); line([[2.8, 23.6], [2.8, 40]]); line([[1.5, 12], [1.5, 42]]); for (const X of [12, 18, 24, 34, 41]) line([[0, X], [2.2, X]]); line([[0, 25], [1.2, 25]], 2.4); line([[0, 31], [1.2, 31]], 2.4);
    });
    const ring = (x: number) => both(tube(0.82, 0.7, 1.8, x, -1.05, 45.4, 22, true)), disc = (x: number) => both((() => { const g = new THREE.CircleGeometry(0.66, 20); g.translate(x, -1.05, 45.9 - JC); return g; })());
    return {
      no: numbers(outward(body), JC, ['02', '08', '11', '15'], '#c22a22', 7.4, 0.1, 0.8, 0.15),
      skin: merge([outward(body), ...glove, ...both(outward(pod, 4.78, -1.05)), ...both(surface(outer, F)), ...both(surface(stab, F))], JC), fins: merge([fin], JC), canopy: merge([outward(canopy, 0, 0.8)], JC),
      dark: merge([...ring(3.85), ...ring(5.7), ...both(box(3.3, 1.45, 0.2, 4.78, -1.07, 23.9))], JC), glow: merge([...disc(3.85), ...disc(5.7)]),
      mat: std({ map, roughness: 0.4, metalness: 0.08 }), fin: std({ color: 0xd3d7d5, roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide }),
    };
  });
  return { root: assemble([[p.skin, p.mat], p.no(), [p.fins, p.fin], [p.canopy, glass()], [p.dark, dark()], [p.glow, hot(), false]]) };
}

/** Shahed-136: a 3.5 m flying wing with fins at the tips and a small propeller at the back. */
export function makeShahed(): UnitModel {
  const p = once('shahed', () => {
    const F: UvFrame = { length: 3.6, halfWidth: 1.4 }, C = 2;
    const body = loft([{ X: 0, w: 0.03, y: 0, top: 0.03, bot: 0.03 }, { X: 0.16, w: 0.13, y: 0, top: 0.13, bot: 0.13 }, { X: 0.5, w: 0.2, y: 0, top: 0.21, bot: 0.2 }, { X: 1.2, w: 0.26, y: 0, top: 0.24, bot: 0.2 }, { X: 2.5, w: 0.27, y: 0, top: 0.22, bot: 0.18 }, { X: 3.1, w: 0.2, y: 0.02, top: 0.16, bot: 0.14 }], F, 18);
    const wing: SurfaceDef = { rootLE: [0.1, 0, 0.5], tipLE: [1.24, 0, 2.62], tipTE: [1.24, 0, 3.12], rootTE: [0.1, 0, 3.12], thick: 0.09, tipThick: 0.07 };
    return {
      skin: merge([outward(body), ...both(surface(wing, F)), ...both(box(0.035, 0.82, 0.5, 1.25, 0.04, 2.9))], C),
      dark: merge([box(0.62, 0.13, 0.17, 0, 0.05, 3.18), tube(0.07, 0.05, 0.3, 0, 0.03, 3.28, 10), ...both(box(0.5, 0.012, 0.1, 0.72, 0.05, 3.05))], C),
      prop: PROP(2, 0.42), mat: std({ color: 0xc9cbc4, roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide }), disc: new THREE.CircleGeometry(0.42, 20), blur: new THREE.MeshBasicNodeMaterial({ color: 0x23282b, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    };
  });
  const root = assemble([[p.skin, p.mat], [p.dark, dark()], [p.disc, p.blur, false]]), prop = new THREE.Mesh(p.prop, dark()); prop.scale.set(0.35, 1, 0.5); prop.position.set(0, 0.03, 1.46); root.children[2].position.copy(prop.position); root.add(prop);
  return { root, update: (t) => { prop.rotation.z = t * 41; } };
}

// ------------------------------------------------------------------ B-52H: 48.5 m long, 56.4 m span, eight engines in four pods

const HF: UvFrame = { length: 49, halfWidth: 29 }, HC = 22;
/** Each pair of engines: how far out, how high, and where the pod starts. */
const HPODS: [number, number, number][] = [[10.2, -0.95, 15.2], [18.4, -0.5, 21.4]];
export const B52_PODS: [number, number, number][] = HPODS.flatMap(([x, y, X]): [number, number, number][] => [[x, y, X + 6 - HC], [-x, y, X + 6 - HC]]);
export function makeB52(): UnitModel {
  const p = once('b52', () => {
    const F = HF;
    // Flat sides, a round back and belly, and a nose that droops over the two sensor blisters.
    const body = loft([
      { X: 0, w: 0.12, y: -0.95, top: 0.12, bot: 0.14 }, { X: 0.8, w: 0.72, y: -0.8, top: 0.68, bot: 0.76 }, { X: 2.2, w: 1.18, y: -0.55, top: 1.3, bot: 1.2 }, { X: 3.7, w: 1.4, y: -0.2, top: 2.05, bot: 1.66, nt: 2.4, nb: 2.8 }, { X: 5.4, w: 1.5, y: 0, top: 2.18, bot: 1.9, nt: 2.6, nb: 3.2 },
      { X: 9, w: 1.52, y: 0, top: 2.12, bot: 1.94, nt: 2.8, nb: 3.4 }, { X: 31, w: 1.52, y: 0, top: 2.1, bot: 1.94, nt: 2.8, nb: 3.4 }, { X: 38, w: 1.36, y: 0.3, top: 1.72, bot: 1.76, nt: 2.6, nb: 3 }, { X: 44, w: 1.02, y: 0.7, top: 1.16, bot: 1.3, nt: 2.4, nb: 2.6 }, { X: 47.6, w: 0.76, y: 0.86, top: 0.86, bot: 0.98 },
    ], F, 34);
    // In the air the wing tips bend well up above the root.
    const inner: SurfaceDef = { rootLE: [1.2, 1.35, 12.6], tipLE: [14.4, 1.0, 23.0], tipTE: [14.4, 1.0, 29.2], rootTE: [1.2, 1.35, 24.4], thick: 1.35, tipThick: 0.72 };
    const outer: SurfaceDef = { rootLE: [14.4, 1.0, 23.0], tipLE: [28.2, 2.0, 33.9], tipTE: [28.2, 2.0, 36.9], rootTE: [14.4, 1.0, 29.2], thick: 0.72, tipThick: 0.24 };
    const stab: SurfaceDef = { rootLE: [0.8, 1.0, 40.2], tipLE: [8.5, 1.15, 45.6], tipTE: [8.5, 1.15, 48.0], rootTE: [0.8, 1.0, 46.6], thick: 0.46, tipThick: 0.2 };
    const fin = surface({ rootLE: [0, 1.6, 37.6], tipLE: [0, 9.0, 43.8], tipTE: [0, 9.0, 47.2], rootTE: [0, 1.6, 46.4], thick: 0.62, tipThick: 0.26, side: true }, F); fin.userData.side = true;
    const pods: THREE.BufferGeometry[] = [], pits: THREE.BufferGeometry[] = [], arms: THREE.BufferGeometry[] = [];
    for (const [x, y, X] of HPODS) {
      for (const d of [-0.86, 0.86]) {
        pods.push(...both(outward(loft([{ X, x: x + d, w: 0.72, y, top: 0.72, bot: 0.72 }, { X: X + 1.2, x: x + d, w: 0.86, y, top: 0.86, bot: 0.88 }, { X: X + 3.0, x: x + d, w: 0.8, y, top: 0.8, bot: 0.84 }, { X: X + 5.4, x: x + d, w: 0.5, y, top: 0.5, bot: 0.5 }], F, 20), x + d, y)));
        pits.push(...both(tube(0.62, 0.62, 0.12, x + d, y, X + 0.02, 18)), ...both(tube(0.42, 0.34, 0.5, x + d, y, X + 5.5, 14)));
      }
      pods.push(...both(box(1.5, 1.0, 3.2, x, y, X + 2.4)));
      const arm = surface({ rootLE: [x, y + 0.3, X + 1.6], tipLE: [x, y + 2.0, X + 3.6], tipTE: [x, y + 2.0, X + 9.0], rootTE: [x, y + 0.3, X + 6.6], thick: 0.34, side: true }, F); arms.push(arm, arm.clone().scale(-1, 1, 1));
    }
    const tanks = both(outward(loft([{ X: 25.6, x: 23.2, w: 0.05, y: 0.75, top: 0.05, bot: 0.05 }, { X: 27, x: 23.2, w: 0.46, y: 0.75, top: 0.46, bot: 0.46 }, { X: 31, x: 23.2, w: 0.5, y: 0.75, top: 0.5, bot: 0.5 }, { X: 34.2, x: 23.2, w: 0.06, y: 0.75, top: 0.06, bot: 0.06 }], F, 16), 23.2, 0.75));
    const map = skin(F, '#565c5e', (poly, line) => {
      poly('#4b5153', [[1.5, 12.8], [14.4, 23], [28.2, 33.9], [28.2, 34.6], [14.4, 24.2], [1.5, 14.6]]); poly('#4e5456', [[4, 21.4], [13.6, 26.4], [13.6, 28.6], [4, 24.6]]); poly('#4e5456', [[15.2, 27.0], [25, 33.6], [25, 35.2], [15.2, 29.4]]);
      poly('#3e4446', [[0, 0], [1.0, 0], [1.2, 3.0], [0, 3.0]]); poly('#62686a', [[0, 9], [0.7, 9], [0.7, 36], [0, 36]]);
      // Low-visibility star and bars, one wing only on the real one; the mirror is the price of a shared texture.
      poly('#3c4244', [[17.2, 28.4], [21.6, 28.4], [21.6, 29.2], [17.2, 29.2]]); poly('#686e70', Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.2832, d = i % 2 ? 0.42 : 1.05; return [19.4 + Math.sin(a) * d, 28.8 - Math.cos(a) * d]; }));
      line([[1.5, 16], [14.4, 25.2], [28, 35]]); line([[1.5, 21.6], [14.4, 27.6], [28, 36.3]]); for (const x of [6, 10.2, 14.4, 18.4, 23.2]) line([[x, 13 + x * 0.72], [x, 25 + x * 0.33]]); for (const X of [5, 9, 13, 24.6, 31, 38, 42]) line([[0, X], [1.5, X]]); line([[0.9, 44.8], [8.4, 47.2]]);
    });
    // Two rows of cockpit glass, wrapped round the top of the nose.
    const panes: THREE.BufferGeometry[] = []; for (const [a, w] of [[0, 0.52], [0.46, 0.42], [0.86, 0.34]]) for (const s of a ? [-1, 1] : [1]) { const g = new THREE.BoxGeometry(w, 0.05, 0.86); g.rotateX(0.62); g.translate(0, 1.42, 0); g.rotateZ(-s * a); g.translate(0, 0.08, 3.12 + a * 0.42); panes.push(g); }
    return {
      skin: merge([outward(body), ...both(surface(inner, F)), ...both(surface(outer, F)), ...both(surface(stab, F)), ...pods, ...tanks], HC), fins: merge([fin, ...arms], HC), glass: merge(panes, HC),
      dark: merge([...pits, ...both(tube(0.3, 0.34, 0.8, 0.52, -1.72, 2.5, 14)), tube(0.62, 0.5, 0.35, 0, 0.8, 47.7, 18), box(1.7, 0.06, 8.4, 0, -1.95, 18.6)], HC),
      mat: std({ map, roughness: 0.68, metalness: 0.12 }), fin: std({ color: 0x545a5c, roughness: 0.68, metalness: 0.12, side: THREE.DoubleSide }),
    };
  });
  return { root: assemble([[p.skin, p.mat], [p.fins, p.fin], [p.glass, glass()], [p.dark, dark()]]) };
}

/** Kh-22 class anti-ship missile: 11.6 m long, delta wings, rocket motor. */
export function makeAsm(): UnitModel {
  const g = once('asm', () => { const F: UvFrame = { length: 11.6, halfWidth: 2 }, w: SurfaceDef = { rootLE: [0.4, 0, 4.6], tipLE: [1.5, 0, 8.6], tipTE: [1.5, 0, 9.3], rootTE: [0.4, 0, 9.3], thick: 0.1 };
    return { b: merge([tube(0.46, 0.46, 9, 0, 0, 7, 18), tube(0.02, 0.46, 2.6, 0, 0, 1.3, 18), ...both(surface(w, F)), box(0.07, 1.5, 1.4, 0, 0.8, 10.4), box(0.07, 0.9, 1.1, 0, -0.75, 10.5), box(2.6, 0.07, 1.2, 0, 0, 10.5)], 6), m: std({ color: 0xcfd1cd, roughness: 0.5, metalness: 0.1 }) }; });
  return { root: assemble([[g.b, g.m]]) };
}
