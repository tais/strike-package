import * as THREE from 'three/webgpu';
import { bend, both, box, canvasTexture, foil, glows, loft, merge, numbers, outward, surface, tube, weather, type SurfaceDef, type UvFrame } from './kit.ts';
import { GLOWS, type UnitModel } from './enemies.ts';

const cache = new Map<string, any>();
const once = <T>(k: string, f: () => T): T => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as T; };
const std = (o: THREE.MeshStandardNodeMaterialParameters) => new THREE.MeshStandardNodeMaterial(o);
const glass = () => once('glass', () => std({ color: 0x0b1216, roughness: 0.12, metalness: 0.7 }));
const dark = () => once('dark', () => std({ color: 0x191b1c, roughness: 0.75, side: THREE.DoubleSide }));
const hot = () => once('hot', () => new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 2.0, 0.8), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));

function assemble(parts: [THREE.BufferGeometry, THREE.Material, boolean?][]) {
  const g = new THREE.Group(); for (const [geo, mat, shadow] of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = shadow !== false; g.add(m); } return g;
}
/** Puts the glow in the nozzles. */
function lit(root: THREE.Group, key: string, at: [number, number, number][], r: number, inset: number): UnitModel { const g = glows(GLOWS, key, at, r, inset, hot()); root.add(g.mesh); return { root, stop: g.stop }; }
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
export const BACKFIRE_NOZZLES: [number, number, number][] = [[-0.9, 0.35, 40.4 - BC], [0.9, 0.35, 40.4 - BC]];
export function makeBackfire(): UnitModel {
  const p = once('backfire', () => {
    const F = BF;
    // Measured from a three-view drawing: a drooping nose, square trunks as deep as the body, wings set well back.
    const body = loft([
      { X: 0, w: 0.04, y: -0.78, top: 0.04, bot: 0.04 }, { X: 0.8, w: 0.3, y: -0.74, top: 0.28, bot: 0.28 }, { X: 2.2, w: 0.62, y: -0.66, top: 0.62, bot: 0.6 }, { X: 4.2, w: 0.88, y: -0.58, top: 0.92, bot: 0.92 }, { X: 6, w: 0.96, y: -0.42, top: 1.06, bot: 1.14 },
      { X: 8.4, w: 1.0, y: -0.2, top: 1.6, bot: 1.4 }, { X: 12, w: 1.02, y: -0.1, top: 1.6, bot: 1.5 }, { X: 16, w: 1.1, y: -0.05, top: 1.6, bot: 1.55 }, { X: 26, w: 1.2, y: 0, top: 1.56, bot: 1.6, nt: 2.4, nb: 2.6 }, { X: 33, w: 1.2, y: 0, top: 1.56, bot: 1.5, nt: 2.4 },
      { X: 38, w: 0.9, y: 0.35, top: 1.15, bot: 0.95 }, { X: 40.4, w: 0.45, y: 0.95, top: 0.55, bot: 0.5 }, { X: 41, w: 0.24, y: 1.1, top: 0.3, bot: 0.3 },
    ], F, 34);
    // Big flat-sided intakes on the shoulders, running all the way back to the nozzles.
    const trunk = loft([
      { X: 13.7, x: 1.64, w: 0.72, y: -0.05, top: 1.36, bot: 1.4, nt: 9, nb: 9 }, { X: 15.5, x: 1.63, w: 0.82, y: -0.02, top: 1.5, bot: 1.5, nt: 8, nb: 8 }, { X: 19, x: 1.55, w: 0.9, y: 0, top: 1.55, bot: 1.55, nt: 6, nb: 6 }, { X: 30, x: 1.45, w: 1.0, y: 0, top: 1.55, bot: 1.52, nt: 4.5, nb: 4.5 },
      { X: 33.5, x: 1.32, w: 1.02, y: 0.06, top: 1.42, bot: 1.4, nt: 3.4, nb: 3.4 }, { X: 37, x: 1.04, w: 0.98, y: 0.25, top: 1.08, bot: 1.1 }, { X: 39, x: 0.92, w: 0.86, y: 0.35, top: 0.86, bot: 0.86 },
    ], F, 28, { capFront: false });
    const glove = foil(F, [[1.8, 0.42, 18.4, 30.2, 0.62], [2.48, 0.38, 19.4, 30.1, 0.6], [5.3, 0.12, 23.8, 30.7, 0.46], [6.6, 0, 25.7, 30.6, 0.38]]);
    const outer = foil(F, [[5.6, 0.08, 24.7, 30.5, 0.36], [14.5, -0.52, 33.15, 36.15, 0.13], [15.0, -0.55, 34, 36.2, 0.05]]);
    const stab = foil(F, [[1.3, -0.05, 32.4, 39.2, 0.3], [2.4, -0.1, 33.8, 39.7, 0.26], [6.0, -0.2, 39.1, 41.9, 0.12], [6.35, -0.2, 40.2, 42.1, 0.05]]);
    const fin = surface({ rootLE: [0, 1.3, 30.4], tipLE: [0, 7.55, 39.0], tipTE: [0, 7.6, 41.2], rootTE: [0, 1.3, 39.6], thick: 0.46, tipThick: 0.14, side: true }, F); fin.userData.side = true;
    const spine = surface({ rootLE: [0, 1.3, 22.6], tipLE: [0, 3.0, 33], tipTE: [0, 3.0, 38], rootTE: [0, 1.3, 38], thick: 0.5, tipThick: 0.3, side: true }, F); spine.userData.side = true;
    // The gun's radar sits in a pod at the foot of the fin.
    const eye = loft([{ X: 36, w: 0.05, y: 2.4, top: 0.05, bot: 0.05 }, { X: 37, w: 0.4, y: 2.4, top: 0.42, bot: 0.42 }, { X: 40, w: 0.4, y: 2.4, top: 0.42, bot: 0.42 }, { X: 40.8, w: 0.1, y: 2.4, top: 0.1, bot: 0.1 }], F, 14);
    const canopy = loft([{ X: 5.9, w: 0.1, y: 0.58, top: 0.05, bot: 0.05 }, { X: 6.7, w: 0.76, y: 0.72, top: 0.46, bot: 0.1 }, { X: 7.8, w: 0.84, y: 0.98, top: 0.5, bot: 0.1 }, { X: 8.9, w: 0.74, y: 1.24, top: 0.2, bot: 0.1 }], F, 20);
    const map = skin(F, '#8d9ba1', (poly, line) => {
      poly('#74858d', [[6, 25], [15, 33.5], [15, 34.4], [6, 26.3]]); poly('#7c8b92', [[0, 0], [1.2, 0], [1.2, 3.9], [0, 3.9]]); poly('#5c676c', [[0.3, 37.2], [2.02, 37.2], [2.02, 39.2], [0.3, 39.2]]); poly('#97a4a9', [[1.6, 16], [2.8, 16], [2.6, 34], [1.6, 34]]);
      star(poly, 11.2, 31.9, 0.85); line([[6.1, 25], [5.6, 30.8]], 2.4); line([[6, 29.4], [14.6, 35.4]]); line([[9.8, 28.7], [9.8, 33.1]]); line([[2.5, 28.8], [5.6, 29.2]]); line([[1.0, 12], [1.0, 34]]); line([[0, 12], [1.2, 12]]); line([[0, 20], [2.8, 20]]); line([[0, 28], [2.8, 28]]); line([[2.4, 38.6], [6, 41]]); line([[1.0, 15.2], [2.5, 15.2]], 2.2);
    });
    const missile = [tube(0.46, 0.46, 9.4, 0, -1.98, 26.5, 18), tube(0.03, 0.46, 2.1, 0, -1.98, 20.8, 18)];
    return {
      no: numbers(outward(body), BC, ['33', '45', '12', '57'], '#c22a22', 7.6, -0.3, 0.7, 0.15),
      skin: merge([outward(body), outward(eye, 0, 2.4), ...both(outward(trunk, 1.5, 0)), ...both(glove), ...both(outer), ...both(stab)], BC), fins: merge([fin, spine], BC), canopy: merge([outward(canopy, 0, 1)], BC),
      dark: merge([...both(box(1.36, 2.6, 0.2, 1.64, -0.07, 13.95)), ...both(tube(0.86, 0.74, 1.4, 0.92, 0.35, 39.4, 24, true)), tube(0.08, 0.08, 1.3, 0, 1.1, 41.4, 8)], BC), store: merge(missile, BC),
      mat: std({ map, roughness: 0.58, metalness: 0.2 }), fin: std({ color: 0x7b8a92, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide }), white: std({ color: 0xc9ccc8, roughness: 0.5 }),
    };
  });
  return lit(assemble([[p.skin, p.mat], p.no(), [p.fins, p.fin], [p.canopy, glass()], [p.dark, dark()], [p.store, p.white]]), 'backfire', BACKFIRE_NOZZLES, 0.7, 0.7);
}

// ------------------------------------------------------------------ Tu-95: 46 m long, 50 m span, eight-bladed contra-rotating propellers

const TF: UvFrame = { length: 47, halfWidth: 26 }, TC = 20;
/** Where the exhaust leaves the four engines, at the back edge of the wing. */
export const BEAR_ENGINES: [number, number, number][] = [[-6.37, -0.3, 21.6 - TC], [6.37, -0.3, 21.6 - TC], [-12.25, -0.3, 23 - TC], [12.25, -0.3, 23 - TC]];
export function makeBear(): UnitModel {
  const engines: [number, number][] = [[6.37, 10.4], [12.25, 13.7]];
  const p = once('bear', () => {
    const F = TF;
    // Measured from a three-view drawing: the radar under a blunt nose, narrow wings swept 35 degrees, and long pods behind the inner engines for the wheels.
    const body = loft([
      { X: 0, w: 0.3, y: -0.6, top: 0.3, bot: 0.35 }, { X: 0.5, w: 0.76, y: -0.52, top: 0.68, bot: 0.74 }, { X: 1.6, w: 1.1, y: -0.35, top: 0.98, bot: 1.02 }, { X: 3.2, w: 1.32, y: -0.14, top: 1.12, bot: 1.26 }, { X: 4.6, w: 1.42, y: 0, top: 1.42, bot: 1.42 }, { X: 7, w: 1.45, y: 0, top: 1.45, bot: 1.45 }, { X: 28, w: 1.45, y: 0, top: 1.45, bot: 1.45 },
      { X: 34, w: 1.2, y: 0.18, top: 1.26, bot: 1.26 }, { X: 40, w: 0.88, y: 0.42, top: 0.98, bot: 1.05 }, { X: 44.5, w: 0.6, y: 0.45, top: 0.68, bot: 0.7 }, { X: 45.7, w: 0.38, y: 0.45, top: 0.42, bot: 0.42 },
    ], F, 34);
    const wing = foil(F, [[0.9, 0.42, 10.6, 19.1, 1.0], [6.4, 0.24, 14.4, 21.0, 0.86], [12.2, 0.06, 18.4, 23.6, 0.66], [24.8, -0.34, 27.05, 29.8, 0.28], [25.1, -0.35, 27.7, 29.7, 0.1]]);
    const stab = foil(F, [[0.2, 1.3, 38.2, 43.5, 0.42], [7.2, 1.45, 44.3, 46.65, 0.16], [7.45, 1.45, 44.9, 46.5, 0.06]]);
    const fin = surface({ rootLE: [0, 1.0, 36.8], tipLE: [0, 8.8, 43.95], tipTE: [0, 8.8, 46.7], rootTE: [0, 1.0, 44.4], thick: 0.55, tipThick: 0.2, side: true }, F); fin.userData.side = true;
    const fillet = surface({ rootLE: [0, 1.0, 33], tipLE: [0, 2.6, 38.2], tipTE: [0, 2.6, 41], rootTE: [0, 1.0, 41], thick: 0.4, tipThick: 0.3, side: true }, F); fillet.userData.side = true;
    const pods = engines.flatMap(([x, X]) => both(outward(loft([{ X, x, w: 0.56, y: -0.2, top: 0.56, bot: 0.56 }, { X: X + 1.2, x, w: 0.84, y: -0.2, top: 0.8, bot: 0.88 }, { X: X + 5, x, w: 0.92, y: -0.15, top: 0.86, bot: 0.96 }, ...(x < 8 ? [{ X: X + 9.5, x, w: 0.76, y: -0.1, top: 0.78, bot: 0.84 }, { X: X + 12.6, x, w: 0.7, y: 0, top: 0.66, bot: 0.7 }, { X: X + 15.4, x, w: 0.1, y: 0.05, top: 0.1, bot: 0.1 }] : [{ X: X + 8.6, x, w: 0.3, y: -0.1, top: 0.4, bot: 0.4 }])], F, 20), x, -0.15)));
    const spinner = engines.flatMap(([x, X]) => both(tube(0.05, 0.52, 2.0, x, -0.2, X - 0.98, 16)));
    const map = skin(F, '#a3abad', (poly, line) => {
      poly('#8b9598', [[1.5, 11], [25.1, 27.2], [25.1, 28], [1.5, 12.8]]); poly('#7e878a', [[5.8, 17], [6.9, 17], [6.9, 26], [5.8, 26]]); poly('#7e878a', [[11.8, 21], [12.7, 21], [12.7, 25], [11.8, 25]]); poly('#c3c8c6', [[0, 0], [1.6, 0], [1.6, 2.2], [0, 2.2]]); poly('#b2b9ba', [[0, 8], [0.8, 8], [0.8, 34], [0, 34]]);
      star(poly, 19, 25.2, 1.0); line([[1.5, 17.4], [9, 20.6], [24.8, 28.9]]); line([[9.6, 17], [9.6, 22]]); line([[17, 22], [17, 25.8]]); line([[1.0, 7], [1.0, 36]]); for (const X of [7, 13, 23, 31, 37]) line([[0, X], [1.4, X]]); line([[0.8, 42.6], [7.2, 46]]); line([[0, 2.2], [1.4, 2.2]]);
    });
    const canopy = loft([{ X: 2.9, w: 0.6, y: 0.72, top: 0.16, bot: 0.1 }, { X: 3.7, w: 0.96, y: 0.95, top: 0.56, bot: 0.1 }, { X: 4.7, w: 0.94, y: 1.2, top: 0.42, bot: 0.1 }, { X: 5.5, w: 0.7, y: 1.34, top: 0.12, bot: 0.1 }], F, 18);
    const stores = both(box(0.9, 0.9, 6.6, 3.6, -0.8, 16.3)).concat(both(tube(0.03, 0.45, 1.2, 3.6, -0.8, 12.4, 12)));
    return {
      no: numbers(outward(body), TC, ['20', '59', '14', '62'], '#c22a22', 6.4, 0.2, 0.8, 0.15),
      skin: merge([outward(body), ...both(wing), ...both(stab), ...pods], TC), fin: merge([fin, fillet, tube(0.2, 0.2, 1.8, 0, 8.8, 46.2, 10)], TC), dark: merge([...spinner, tube(0.09, 0.09, 1.4, 0, 0.45, 46.2, 8), tube(0.08, 0.12, 5, 0, 0.86, 0.6, 8)], TC), glass: merge([outward(canopy, 0, 1.0)], TC), store: merge(stores, TC),
      prop: PROP(4, 2.8), disc: new THREE.CircleGeometry(2.85, 36), mat: std({ map, roughness: 0.42, metalness: 0.45 }), finMat: std({ color: 0x9aa3a5, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide }), white: std({ color: 0xbfc3c0, roughness: 0.55 }),
      blur: new THREE.MeshBasicNodeMaterial({ color: 0x23282b, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    };
  });
  const root = assemble([[p.skin, p.mat], p.no(), [p.fin, p.finMat], [p.dark, dark()], [p.glass, glass()], [p.store, p.white]]), props: [THREE.Mesh, number][] = [], blurs: THREE.Mesh[] = []; let dead = -1;
  for (const [x, X] of engines) for (const s of [-1, 1]) for (const k of [0, 1]) { const m = new THREE.Mesh(p.prop, dark()); m.position.set(s * x, -0.2, X - 1.1 + k * 0.8 - TC); root.add(m); props.push([m, k ? -1 : 1]); if (!k) { const d = new THREE.Mesh(p.disc, p.blur); d.position.copy(m.position); root.add(d); blurs.push(d); } }
  // Two propellers to an engine, in the order of BEAR_ENGINES. Those of a dead one stand still.
  return { root, stop(i) { dead = i; blurs[i].visible = false; }, update: (t) => { props.forEach(([m, s], i) => { if (i >> 1 !== dead) m.rotation.z = s * t * 38; }); } };
}

// ------------------------------------------------------------------ Su-34: 23.3 m long, two side by side behind a flat nose

const UF: UvFrame = { length: 23.3, halfWidth: 7.7 }, UC = 13.6;
export const FULLBACK_NOZZLES: [number, number, number][] = [[-1.22, -0.08, 20.1 - UC], [1.22, -0.08, 20.1 - UC]];
export function makeFullback(): UnitModel {
  const p = once('fullback', () => {
    const F = UF;
    const body = loft([
      // The nose: wider than it is tall, rounded at the tip, and big because of the two seats behind it.
      { X: 0, w: 0.05, y: -0.4, top: 0.04, bot: 0.04, nt: 1.9, nb: 1.9 }, { X: 0.12, w: 0.27, y: -0.39, top: 0.17, bot: 0.16, nt: 1.85, nb: 1.9 }, { X: 0.45, w: 0.52, y: -0.37, top: 0.37, bot: 0.35, nt: 1.85, nb: 1.9 }, { X: 1.1, w: 0.697, y: -0.32, top: 0.61, bot: 0.56, nt: 1.85, nb: 1.9 }, { X: 2.1, w: 0.926, y: -0.23, top: 0.85, bot: 0.78, nt: 1.85, nb: 1.9 },
      { X: 3.4, w: 1.156, y: -0.12, top: 1.06, bot: 0.9, nt: 1.85, nb: 1.9 }, { X: 5.2, w: 1.3, y: 0, top: 1.2, bot: 0.94, nt: 1.9, nb: 1.95 }, { X: 7.6, w: 1.275, y: 0.08, top: 1.14, bot: 0.78, nt: 1.9 }, { X: 10.4, w: 1.45, y: 0.14, top: 0.9, bot: 0.42, nt: 1.8 }, { X: 13.8, w: 1.45, y: 0.14, top: 0.62, bot: 0.4, nt: 1.8 },
      { X: 17.2, w: 1.05, y: 0.12, top: 0.48, bot: 0.4 }, { X: 19.4, w: 0.52, y: 0.1, top: 0.42, bot: 0.4 }, { X: 22.5, w: 0.38, y: 0.12, top: 0.36, bot: 0.34 }, { X: 23.3, w: 0.08, y: 0.12, top: 0.08, bot: 0.08 },
    ], F, 32);
    // Measured from a three-view drawing: wings, canards and tailplanes all sweep back on both edges.
    const rake = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x, y, X + Math.max(0, 1 - (X - 9.4) / 2.6) * (0 - y) * 1.15]);
    const nacelle = rake(loft([
      { X: 9.4, x: 1.27, w: 0.56, y: -0.55, top: 0.54, bot: 0.72, nt: 7, nb: 6 }, { X: 11.2, x: 1.29, w: 0.62, y: -0.5, top: 0.56, bot: 0.74, nt: 4, nb: 4 }, { X: 14, x: 1.3, w: 0.7, y: -0.32, top: 0.66, bot: 0.74, nt: 2.6, nb: 2.4 },
      { X: 17.2, x: 1.26, w: 0.7, y: -0.12, top: 0.7, bot: 0.7 }, { X: 19.2, x: 1.22, w: 0.62, y: -0.08, top: 0.62, bot: 0.62 },
    ], F, 26, { capFront: false }));
    const duct = rake(loft([{ X: 9.5, x: 1.27, w: 0.52, y: -0.55, top: 0.5, bot: 0.68, nt: 7, nb: 6 }, { X: 11, x: 1.25, w: 0.4, y: -0.5, top: 0.4, bot: 0.5 }], F, 20, { smooth: 0 }));
    const hood = foil(F, [[0.95, -0.2, 2.6, 16, 0.2], [1.16, -0.12, 4.6, 16, 0.24], [1.34, 0, 6.4, 16, 0.28], [1.56, 0.08, 7.9, 16, 0.3], [1.79, 0.11, 9.26, 16, 0.32], [2.1, 0.13, 10.2, 16, 0.34], [2.4, 0.13, 10.9, 15.95, 0.36]]);
    const wing = foil(F, [[1.7, 0.13, 10.2, 15.75, 0.5], [2.4, 0.13, 10.9, 15.95, 0.46], [7.24, 0.05, 15.3, 17.28, 0.14]]);
    const canard = foil(F, [[1.2, 0.3, 7.4, 9.6, 0.2], [3.25, 0.32, 10.0, 10.52, 0.08]]);
    const stab = foil(F, [[1.9, -0.04, 16.7, 20.0, 0.28], [4.3, -0.05, 18.92, 20.3, 0.13], [4.83, -0.05, 19.42, 19.85, 0.05]]);
    const boom = loft([{ X: 14.8, x: 2.1, w: 0.2, y: 0.08, top: 0.18, bot: 0.24, nt: 3, nb: 3 }, { X: 18.2, x: 2.1, w: 0.17, y: 0, top: 0.16, bot: 0.2, nt: 3, nb: 3 }, { X: 19.1, x: 2.08, w: 0.05, y: 0, top: 0.05, bot: 0.05 }], F, 14);
    const fin = surface({ rootLE: [2.16, 0.1, 15.2], tipLE: [2.24, 3.4, 17.75], tipTE: [2.24, 3.2, 18.65], rootTE: [2.16, 0.1, 18.3], thick: 0.2, side: true }, F); fin.userData.side = true;
    // The cockpit: one smooth hump, glass over its front 60% with a narrow strip of roof along the top, solid behind. Windscreen and side windows share the glass 70 to 30. It is painted on, by angle around the hump and distance from the nose.
    const seg = 40, X0 = 2.9, X1 = 8.7, cab = loft([
      { X: X0, w: 0.51, y: 0.48, top: 0.2, bot: 0.1 }, { X: 3.3, w: 0.833, y: 0.52, top: 0.46, bot: 0.15, nt: 2.3 }, { X: 3.75, w: 0.977, y: 0.56, top: 0.66, bot: 0.15, nt: 2.5 }, { X: 4.3, w: 1.054, y: 0.6, top: 0.8, bot: 0.15, nt: 2.5 }, { X: 5, w: 1.079, y: 0.63, top: 0.83, bot: 0.15, nt: 2.5 },
      { X: 5.8, w: 1.062, y: 0.67, top: 0.78, bot: 0.15, nt: 2.5 }, { X: 6.6, w: 0.952, y: 0.75, top: 0.62, bot: 0.15, nt: 2.3 }, { X: 7.6, w: 0.722, y: 0.88, top: 0.38, bot: 0.1 }, { X: X1, w: 0.4, y: 1.0, top: 0.08, bot: 0.05 },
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
      poly('#d3d6d2', [[0, 0], [1.3, 0], [1.3, 2.1], [0, 2.1]]); poly('#3b7482', [[0, 2.1], [1.1, 2.1], [1.36, 3.6], [1.36, 7], [0.8, 8.8], [0, 8.8]]); poly('#3b7482', [[2.4, 10.8], [5.2, 13.3], [5, 16.8], [2.4, 16]]); poly('#2c3236', [[0, 2.15], [0.4, 2.2], [0.85, 2.75], [1.2, 3.45], [1.34, 4.15], [0, 4.15]]); poly('#7db3be', [[0, 8.5], [1.4, 9], [1.4, 15], [0, 15]]); poly('#3b7482', [[1, 15.5], [1.88, 15.7], [1.88, 19], [1, 19]]); poly('#4b5357', [[0.6, 19], [1.86, 19], [1.86, 20.6], [0.6, 20.6]]);
      star(poly, 5.2, 15.4, 0.6); line([[0, 2.1], [1.2, 2.1]]); line([[2.4, 14.8], [5.2, 15.7], [5.2, 16.6]]); line([[2.5, 11.6], [7.2, 15.8]]); line([[2.42, 11], [2.42, 15.9]]); line([[1.05, 7.4], [1.05, 17]]); line([[0, 7.6], [1.8, 7.8]]); line([[0, 13], [2.2, 13.2]]); line([[2.3, 19.0], [4.6, 19.8]]);
    });
    const stores = [...both(tube(0.21, 0.21, 3.4, 3.5, -0.62, 13.9, 14)), ...both(tube(0.02, 0.21, 0.7, 3.5, -0.62, 11.9, 14)), ...both(box(0.12, 0.5, 1.4, 3.5, -0.25, 14.1)), ...both(tube(0.09, 0.09, 3.3, 7.32, 0.05, 15.7, 8))];
    return {
      no: numbers(outward(body), UC, ['03', '21', '36', '48'], '#c22a22', 6.08, 0.32, 0.46, 0.12),
      skin: merge([outward(body), ...both(outward(nacelle, 1.27, -0.3)), ...both(hood), ...both(wing), ...both(canard), ...both(stab), ...both(outward(boom, 2.1, 0))], UC), fins: merge(both(fin), UC), canopy: merge([outward(cab, 0, 0.8)], UC), cab: std({ map: glaze('#3b7482', '#0a1114', true), roughnessMap: look, metalnessMap: look, roughness: 1, metalness: 1 }),
      dark: merge([...both(tube(0.62, 0.48, 1.1, 1.22, -0.08, 19.65, 22, true)), ...both(outward(duct, 1.27, -0.5))], UC), store: merge(stores, UC),
      mat: std({ map, roughness: 0.55, metalness: 0.22 }), fin: std({ color: 0x477f8d, roughness: 0.55, metalness: 0.22, side: THREE.DoubleSide }), white: std({ color: 0xc9ccc8, roughness: 0.5 }),
    };
  });
  return lit(assemble([[p.skin, p.mat], p.no(), [p.fins, p.fin], [p.canopy, p.cab], [p.dark, dark()], [p.store, p.white]]), 'fullback', FULLBACK_NOZZLES, 0.46, 0.2);
}

// ------------------------------------------------------------------ Tu-160: 54.1 m long, white, wings half swept

const JF: UvFrame = { length: 54.1, halfWidth: 22 }, JC = 30;
export const BLACKJACK_NOZZLES: [number, number, number][] = [[-5.9, -1.5, 38.6 - JC], [-4.1, -1.5, 38.6 - JC], [4.1, -1.5, 38.6 - JC], [5.9, -1.5, 38.6 - JC]];
export function makeBlackjack(): UnitModel {
  const p = once('blackjack', () => {
    const F = JF;
    // Measured from a three-view drawing: a slim nose, engines under the wing and not behind it, and a long tail with a high tailplane.
    const body = loft([
      { X: 0, w: 0.05, y: -0.5, top: 0.04, bot: 0.04 }, { X: 1.8, w: 0.44, y: -0.42, top: 0.42, bot: 0.42 }, { X: 4.6, w: 0.92, y: -0.25, top: 0.85, bot: 0.8 }, { X: 7.2, w: 1.12, y: -0.05, top: 1.16, bot: 1.1 }, { X: 8.8, w: 1.16, y: 0.05, top: 1.45, bot: 1.22 }, { X: 12, w: 1.28, y: 0.05, top: 1.42, bot: 1.28 },
      { X: 20, w: 1.72, y: 0, top: 1.36, bot: 1.25, nt: 2.1 }, { X: 28, w: 2.1, y: 0, top: 1.3, bot: 1.2, nt: 2.1 }, { X: 36, w: 2.2, y: 0.03, top: 1.2, bot: 1.2, nt: 2.1 }, { X: 45, w: 1.45, y: 0.1, top: 1.05, bot: 1.0 }, { X: 50, w: 0.82, y: 0.35, top: 0.75, bot: 0.66 }, { X: 53.6, w: 0.32, y: 0.66, top: 0.34, bot: 0.32 }, { X: 54.1, w: 0.18, y: 0.7, top: 0.18, bot: 0.18 },
    ], F, 36);
    // The body widens into the wing along one long curve.
    const glove = foil(F, [[0.9, -0.08, 9.8, 34, 1.5], [1.5, -0.12, 12.1, 34, 1.45], [2.2, -0.16, 13.9, 34, 1.36], [3.0, -0.2, 15.4, 33.9, 1.25], [5.2, -0.28, 19.5, 33.4, 1.0], [6.9, -0.33, 22.5, 33, 0.84], [8.8, -0.36, 25.9, 32, 0.66]]);
    const outer = foil(F, [[8.0, -0.36, 25.4, 33.2, 0.6], [20.9, -0.25, 36.2, 38.95, 0.18], [21.3, -0.25, 37, 38.9, 0.06]]);
    // Two engines in each box, with a wedge between the intakes.
    const wedge = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x, y, X + Math.max(0, 1 - (X - 23.3) / 4) * Math.abs(x - 5) * 0.95]);
    const pod = wedge(loft([
      { X: 23.3, x: 5, w: 1.62, y: -1.5, top: 0.74, bot: 0.8, nt: 9, nb: 9 }, { X: 25.4, x: 5, w: 1.74, y: -1.5, top: 0.86, bot: 0.92, nt: 8, nb: 8 }, { X: 31, x: 5, w: 1.82, y: -1.5, top: 0.94, bot: 0.96, nt: 6, nb: 5 }, { X: 35, x: 5, w: 1.76, y: -1.5, top: 0.86, bot: 0.88, nt: 4, nb: 4 }, { X: 36.8, x: 5, w: 1.68, y: -1.5, top: 0.8, bot: 0.8, nt: 3.4, nb: 3.4 },
    ], F, 28, { capFront: false }));
    const mouth = wedge(loft([{ X: 23.4, x: 5, w: 1.56, y: -1.5, top: 0.68, bot: 0.74, nt: 9, nb: 9 }, { X: 25, x: 5, w: 1.3, y: -1.5, top: 0.5, bot: 0.55, nt: 6, nb: 6 }], F, 24, { smooth: 0 }));
    const fin = surface({ rootLE: [0, 0.9, 41.5], tipLE: [0, 8.3, 48.7], tipTE: [0, 8.3, 50.6], rootTE: [0, 0.9, 50.4], thick: 0.62, tipThick: 0.2, side: true }, F); fin.userData.side = true;
    const fillet = surface({ rootLE: [0, 0.95, 33.6], tipLE: [0, 2.8, 42.8], tipTE: [0, 2.8, 47], rootTE: [0, 0.95, 47], thick: 0.5, tipThick: 0.4, side: true }, F); fillet.userData.side = true;
    const stab = foil(F, [[0.1, 3.1, 44.1, 50.1, 0.34], [6.4, 3.1, 49.9, 52.3, 0.13], [6.65, 3.1, 50.6, 52.2, 0.05]]);
    const canopy = loft([{ X: 6.2, w: 0.5, y: 0.55, top: 0.05, bot: 0.05 }, { X: 7.1, w: 0.88, y: 0.72, top: 0.52, bot: 0.1 }, { X: 8.1, w: 0.94, y: 0.98, top: 0.54, bot: 0.1 }, { X: 8.8, w: 0.82, y: 1.22, top: 0.32, bot: 0.05 }], F, 20);
    const map = skin(F, '#d9dcda', (poly, line) => {
      poly('#c5cac9', [[8.4, 25.7], [21.3, 36.6], [21.3, 37.4], [8.4, 27.2]]); poly('#e4e7e5', [[0, 9], [1.2, 11], [1.8, 40], [0, 44]]); poly('#8f9698', [[3, 35.4], [6.9, 35.4], [6.9, 37], [3, 37]]); poly('#aab0b1', [[3.1, 34], [6.9, 34], [6.9, 35.4], [3.1, 35.4]]); poly('#b9bfbf', [[0, 0], [0.4, 0], [0.7, 2.4], [0, 2.4]]);
      star(poly, 15.2, 33.9, 1.05); line([[8.7, 26], [8.2, 33.1]], 2.6); line([[8.6, 31.4], [20.9, 38.2]]); line([[12.6, 29.4], [12.6, 34.6]]); line([[17, 33.1], [17, 36.7]]); line([[2.8, 16], [2.8, 33.8]]); line([[0.3, 48.6], [6.5, 51.6]]); line([[1.5, 12], [1.5, 42]]); for (const X of [12, 18, 24, 34, 41]) line([[0, X], [2.2, X]]); line([[0, 25], [1.2, 25]], 2.4); line([[0, 31], [1.2, 31]], 2.4);
    });
    const ring = (x: number) => both(tube(0.8, 0.66, 1.9, x, -1.5, 37.5, 22, true));
    return {
      no: numbers(outward(body), JC, ['02', '08', '11', '15'], '#c22a22', 9.6, 0.1, 0.8, 0.15),
      skin: merge([outward(body), ...both(glove), ...both(outward(pod, 5, -1.5)), ...both(outer), ...both(stab)], JC), fins: merge([fin, fillet], JC), canopy: merge([outward(canopy, 0, 0.8)], JC),
      dark: merge([...ring(4.1), ...ring(5.9), ...both(outward(mouth, 5, -1.5))], JC),
      mat: std({ map, roughness: 0.4, metalness: 0.08 }), fin: std({ color: 0xd3d7d5, roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide }),
    };
  });
  return lit(assemble([[p.skin, p.mat], p.no(), [p.fins, p.fin], [p.canopy, glass()], [p.dark, dark()]]), 'blackjack', BLACKJACK_NOZZLES, 0.62, 0.6);
}

/** Shahed-136: a 3.5 m flying wing with fins at the tips and a small propeller at the back. */
export function makeShahed(): UnitModel {
  const p = once('shahed', () => {
    const F: UvFrame = { length: 3.6, halfWidth: 1.4 }, C = 2;
    const body = loft([{ X: 0, w: 0.03, y: 0, top: 0.03, bot: 0.03 }, { X: 0.16, w: 0.13, y: 0, top: 0.13, bot: 0.13 }, { X: 0.5, w: 0.2, y: 0, top: 0.21, bot: 0.2 }, { X: 1.2, w: 0.26, y: 0, top: 0.24, bot: 0.2 }, { X: 2.5, w: 0.27, y: 0, top: 0.22, bot: 0.18 }, { X: 3.1, w: 0.2, y: 0.02, top: 0.16, bot: 0.14 }], F, 18);
    const wing: SurfaceDef = { rootLE: [0.1, 0, 0.82], tipLE: [1.24, 0, 2.58], tipTE: [1.24, 0, 3.12], rootTE: [0.1, 0, 3.12], thick: 0.09, tipThick: 0.07 };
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

const HF: UvFrame = { length: 49, halfWidth: 29 }, HC = 21;
/** Each pair of engines: how far out, how high, and where the pod starts. */
const HPODS: [number, number, number][] = [[10.25, -0.7, 13.5], [18.0, -0.2, 19.5]];
export const B52_PODS: [number, number, number][] = HPODS.flatMap(([x, y, X]): [number, number, number][] => [[x, y, X + 5.4 - HC], [-x, y, X + 5.4 - HC]]);
export function makeB52(): UnitModel {
  const p = once('b52', () => {
    const F = HF;
    // Flat sides, a round back and belly, and a nose that droops over the two sensor blisters.
    const body = loft([
      { X: 0, w: 0.1, y: -0.4, top: 0.1, bot: 0.12 }, { X: 0.5, w: 0.56, y: -0.38, top: 0.52, bot: 0.56 }, { X: 1.5, w: 1.0, y: -0.32, top: 1.0, bot: 1.0 }, { X: 2.6, w: 1.26, y: -0.2, top: 1.36, bot: 1.42 }, { X: 4, w: 1.44, y: -0.05, top: 1.92, bot: 1.78, nt: 2.4, nb: 2.8 }, { X: 5.2, w: 1.52, y: 0, top: 2.14, bot: 1.9, nt: 2.6, nb: 3.2 },
      { X: 9, w: 1.55, y: 0, top: 2.12, bot: 1.94, nt: 2.8, nb: 3.4 }, { X: 31, w: 1.55, y: 0, top: 2.1, bot: 1.94, nt: 2.8, nb: 3.4 }, { X: 38, w: 1.15, y: 0.2, top: 1.8, bot: 1.84, nt: 2.6, nb: 3 }, { X: 44, w: 0.78, y: 0.5, top: 1.4, bot: 1.4, nt: 2.4, nb: 2.6 }, { X: 48.4, w: 0.5, y: 0.6, top: 1.05, bot: 1.05 },
    ], F, 36);
    // Measured from a three-view drawing: both edges of the wing are straight from root to tip. In the air the tips bend well up above the root.
    const wings = foil(F, [[1.0, 1.35, 11.2, 21.2, 1.35], [10.2, 1.08, 18.25, 26.15, 0.95], [18, 1.2, 24.2, 30.35, 0.66], [27.9, 1.95, 31.8, 35.65, 0.3], [28.2, 1.98, 32.6, 35.7, 0.1]]);
    const stab = foil(F, [[0.4, 1.0, 37.8, 45.8, 0.5], [7.6, 1.15, 44.2, 46.45, 0.22], [7.9, 1.15, 44.9, 46.5, 0.08]]);
    const fin = surface({ rootLE: [0, 1.6, 37], tipLE: [0, 8.85, 43.4], tipTE: [0, 8.85, 46.6], rootTE: [0, 1.6, 45.5], thick: 0.62, tipThick: 0.26, side: true }, F); fin.userData.side = true;
    const pods: THREE.BufferGeometry[] = [], pits: THREE.BufferGeometry[] = [], arms: THREE.BufferGeometry[] = [];
    for (const [x, y, X] of HPODS) {
      for (const d of [-0.68, 0.68]) {
        pods.push(...both(outward(loft([{ X, x: x + d, w: 0.6, y, top: 0.6, bot: 0.6 }, { X: X + 0.5, x: x + d, w: 0.7, y, top: 0.7, bot: 0.72 }, { X: X + 1.9, x: x + d, w: 0.7, y, top: 0.7, bot: 0.74 }, { X: X + 2.1, x: x + d, w: 0.58, y, top: 0.6, bot: 0.62 }, { X: X + 5.0, x: x + d, w: 0.42, y, top: 0.42, bot: 0.42 }], F, 20), x + d, y)));
        pits.push(...both(tube(0.52, 0.52, 0.12, x + d, y, X + 0.02, 18)), ...both(tube(0.36, 0.3, 0.5, x + d, y, X + 5.1, 14)));
      }
      pods.push(...both(box(1.1, 0.8, 3.2, x, y, X + 2.4)));
      const arm = surface({ rootLE: [x, y + 0.3, X + 0.6], tipLE: [x, x < 14 ? 1.05 : 1.15, X + 4.4], tipTE: [x, x < 14 ? 1.05 : 1.15, X + 8.6], rootTE: [x, y + 0.3, X + 5.6], thick: 0.34, side: true }, F); arms.push(arm, arm.clone().scale(-1, 1, 1));
    }
    const tanks = both(outward(loft([{ X: 25.8, x: 23.2, w: 0.05, y: 0.8, top: 0.05, bot: 0.05 }, { X: 27, x: 23.2, w: 0.4, y: 0.8, top: 0.4, bot: 0.4 }, { X: 30.4, x: 23.2, w: 0.42, y: 0.8, top: 0.42, bot: 0.42 }, { X: 33, x: 23.2, w: 0.06, y: 0.8, top: 0.06, bot: 0.06 }], F, 16), 23.2, 0.8));
    const map = skin(F, '#565c5e', (poly, line) => {
      poly('#4b5153', [[1.5, 11.5], [28.2, 31.9], [28.2, 32.8], [1.5, 13.3]]); poly('#4e5456', [[4, 19.6], [16, 27], [16, 29], [4, 22.6]]);
      poly('#3e4446', [[0, 0], [1.6, 0], [1.6, 2.3], [0, 2.3]]); poly('#62686a', [[0, 9], [0.7, 9], [0.7, 36], [0, 36]]);
      // Low-visibility star and bars, one wing only on the real one; the mirror is the price of a shared texture.
      poly('#3c4244', [[18.9, 27.9], [23.3, 27.9], [23.3, 28.7], [18.9, 28.7]]); poly('#686e70', Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.2832, d = i % 2 ? 0.42 : 1.05; return [21.1 + Math.sin(a) * d, 28.3 - Math.cos(a) * d]; }));
      line([[1.5, 14.2], [28, 33.2]]); line([[1.5, 19.2], [28, 34.8]]); for (const x of [6, 10.2, 14.4, 18, 23.2]) line([[x, 10.5 + x * 0.765], [x, 20.7 + x * 0.536]]); for (const X of [5, 9, 13, 24.6, 31, 38, 42]) line([[0, X], [1.5, X]]); line([[0.8, 44], [7.7, 45.8]]);
    });
    // Two rows of cockpit glass, wrapped round the top of the nose.
    const panes: THREE.BufferGeometry[] = []; for (const [a, w] of [[0, 0.52], [0.46, 0.42], [0.86, 0.34]]) for (const s of a ? [-1, 1] : [1]) { const g = new THREE.BoxGeometry(w, 0.05, 0.86); g.rotateX(0.5); g.translate(0, 1.38, 0); g.rotateZ(-s * a); g.translate(0, 0.14, 3.32 + a * 0.4); panes.push(g); }
    return {
      skin: merge([outward(body), ...both(wings), ...both(stab), ...pods, ...tanks], HC), fins: merge([fin, ...arms], HC), glass: merge(panes, HC),
      dark: merge([...pits, ...both(tube(0.3, 0.36, 1.0, 0.52, -1.5, 2.9, 14)), tube(0.5, 0.42, 0.35, 0, 0.6, 48.5, 18), box(1.7, 0.06, 8.4, 0, -1.95, 18.6)], HC),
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
