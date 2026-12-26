import * as THREE from 'three/webgpu';
import type { ExtraId, JetId } from '../../sim/data.ts';
import { both, box, canvasTexture, loft, merge, outward, surface, tube, weather, wing, type SurfaceDef, type UvFrame } from './kit.ts';
import { F35_NOZZLE, F35_PYLONS, F35_TIP, makeF35 } from './f35.ts';
import { makeMunition } from './enemies.ts';

type V = [number, number, number];
export interface PlayerJet {
  root: THREE.Group;
  /** Engine nozzles (centre and radius), wingtip and gun muzzle, in the jet's own metres. */
  nozzles: { at: V; r: number }[]; tip: V; gun: V; wing: [number, number];
  setBay(open: number): void; setBurner(v: number, t: number): void;
  /** Weapons hanging outside, by kind. */
  hung: { kind: string; mesh: THREE.Object3D }[];
}
interface Shape { parts: [THREE.BufferGeometry, THREE.Material][]; nozzles: { at: V; r: number }[]; tip: V; gun: V; wing: [number, number] }
const cache = new Map<string, Shape>();

const fin = (d: SurfaceDef, f: UvFrame) => { const g = surface({ ...d, side: true }, f); g.userData.side = true; return g; };
const metal = (color: number, roughness = 0.42, metalness = 0.85) => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
const glass = (color: number) => new THREE.MeshPhysicalNodeMaterial({ color, roughness: 0.06, metalness: 0.8, clearcoat: 1, clearcoatRoughness: 0.04 });
const paint = (map: THREE.Texture, roughness = 0.62, metalness = 0.2) => new THREE.MeshStandardNodeMaterial({ map, roughness, metalness });
const dark = () => new THREE.MeshStandardNodeMaterial({ color: 0x0b0c0e, roughness: 0.65, metalness: 0.2, side: THREE.DoubleSide });

/** Paint a jet from above: base coat, a second tone, panel joints and markings, all in metres. */
function skin(f: UvFrame, base: string, draw: (p: { c: CanvasRenderingContext2D; x(v: number): number; y(v: number): number; poly(col: string, pts: V2[]): void; seam(pts: V2[], col?: string, w?: number): void }) => void) {
  const W = 1280, H = 1536;
  return canvasTexture(W, H, (c) => {
    const x = (v: number) => (0.5 + v / (2 * f.halfWidth)) * W, y = (v: number) => (v / f.length) * H;
    c.fillStyle = base; c.fillRect(0, 0, W, H);
    const path = (pts: V2[], m: number) => { c.beginPath(); pts.forEach(([a, b], i) => (i ? c.lineTo(x(a * m), y(b)) : c.moveTo(x(a * m), y(b)))); };
    draw({ c, x, y,
      poly(col, pts) { for (const m of [1, -1]) { c.fillStyle = col; path(pts, m); c.fill(); } },
      seam(pts, col = 'rgba(28,32,36,0.55)', w = 1.8) { for (const m of [1, -1]) { c.strokeStyle = col; c.lineWidth = w; path(pts, m); c.stroke(); } },
    });
    weather(c, W, H, 1.5, 12);
    for (const m of [1, -1]) { c.strokeStyle = 'rgba(40,45,50,0.75)'; c.lineWidth = 5; c.beginPath(); c.arc(x(m * f.halfWidth * 0.62), y(f.length * 0.6), 26, 0, 7); c.stroke(); }
  });
}
type V2 = [number, number];
const finPaint = (base: string, code: string) => canvasTexture(256, 256, (c) => {
  c.fillStyle = base; c.fillRect(0, 0, 256, 256); weather(c, 256, 256, 0.6, 4);
  c.strokeStyle = 'rgba(28,32,36,0.55)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(188, 10); c.lineTo(188, 236); c.moveTo(20, 170); c.lineTo(188, 170); c.stroke();
  c.fillStyle = 'rgba(25,29,32,0.85)'; c.font = '700 46px sans-serif'; c.fillText(code, 62, 120);
});

/** Convergent nozzle with petals. */
function nozzle(r0: number, r1: number, X0: number, X1: number, x: number, y: number): THREE.BufferGeometry {
  const g = tube(r0, r1, X1 - X0, x, y, (X0 + X1) / 2, 30, true), p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const k = i % 2 ? 0.965 : 1; p.setXY(i, x + (p.getX(i) - x) * k, y + (p.getY(i) - y) * k); }
  g.computeVertexNormals(); return g;
}

// ------------------------------------------------------------------ F-16C: 15.06 m long, 9.96 m span

function f16(): Shape {
  const F: UvFrame = { length: 15.06, halfWidth: 5.2 }, C = 8.4;
  const body = loft([
    { X: 0, w: 0.02, y: -0.06, top: 0.02, bot: 0.02 }, { X: 0.5, w: 0.05, y: -0.05, top: 0.05, bot: 0.05 }, { X: 0.62, w: 0.1, y: -0.05, top: 0.1, bot: 0.1 }, { X: 1.4, w: 0.34, y: -0.03, top: 0.3, bot: 0.3 }, { X: 2.4, w: 0.5, y: 0, top: 0.44, bot: 0.46 },
    { X: 3.6, w: 0.6, y: 0.04, top: 0.52, bot: 0.58 }, { X: 5, w: 0.74, y: 0.05, top: 0.56, bot: 0.72, nt: 2.1 }, { X: 6.8, w: 0.98, y: 0.05, top: 0.6, bot: 0.84, nt: 1.9, nb: 2.4 },
    { X: 9.2, w: 1.04, y: 0.05, top: 0.62, bot: 0.8, nt: 1.9, nb: 2.4 }, { X: 11.6, w: 0.92, y: 0.05, top: 0.64, bot: 0.72 }, { X: 13.2, w: 0.72, y: 0.05, top: 0.62, bot: 0.62 }, { X: 14.05, w: 0.62, y: 0.05, top: 0.57, bot: 0.57 },
  ], F, 34);
  const chin = loft([
    { X: 4.35, w: 0.62, y: -0.92, top: 0.3, bot: 0.42, nt: 3.4, nb: 2.1 }, { X: 5.6, w: 0.68, y: -0.86, top: 0.34, bot: 0.48, nt: 3, nb: 2.2 }, { X: 8, w: 0.7, y: -0.72, top: 0.34, bot: 0.5, nb: 2.4 }, { X: 10.6, w: 0.58, y: -0.5, top: 0.2, bot: 0.36 }, { X: 12, w: 0.3, y: -0.4, top: 0.1, bot: 0.18 },
  ], F, 24, { capFront: false });
  const spine = loft([{ X: 4.9, w: 0.34, y: 0.42, top: 0.62, bot: 0.2 }, { X: 6, w: 0.4, y: 0.45, top: 0.56, bot: 0.2 }, { X: 8.5, w: 0.36, y: 0.48, top: 0.42, bot: 0.2 }, { X: 10.4, w: 0.24, y: 0.52, top: 0.5, bot: 0.2 }, { X: 13.9, w: 0.16, y: 0.5, top: 0.4, bot: 0.2 }], F, 18);
  const strake: SurfaceDef = { rootLE: [0.5, 0.12, 3.7], tipLE: [1.2, 0.1, 6.45], tipTE: [1.2, 0.1, 9], rootTE: [0.5, 0.12, 9], thick: 0.16, tipThick: 0.12 };
  const wing: SurfaceDef = { rootLE: [0.95, 0.08, 6.15], tipLE: [4.72, 0.05, 9.35], tipTE: [4.72, 0.05, 10.45], rootTE: [0.95, 0.08, 10.6], thick: 0.2, tipThick: 0.07 };
  const shelf: SurfaceDef = { rootLE: [0.6, 0.02, 9.9], tipLE: [1.2, 0.02, 10.4], tipTE: [1.2, 0.02, 13.95], rootTE: [0.6, 0.02, 14.1], thick: 0.34, tipThick: 0.2 };
  const stab: SurfaceDef = { rootLE: [1.12, 0, 12.1], tipLE: [2.85, -0.3, 13.35], tipTE: [2.85, -0.3, 14.2], rootTE: [1.12, 0, 14.35], thick: 0.13 };
  const tail: SurfaceDef = { rootLE: [0, 0.86, 9.9], tipLE: [0, 3.35, 12.75], tipTE: [0, 3.35, 13.95], rootTE: [0, 0.86, 13.6], thick: 0.18 };
  const ventral: SurfaceDef = { rootLE: [0.5, -0.62, 10.6], tipLE: [0.82, -1.35, 11.3], tipTE: [0.82, -1.35, 12.2], rootTE: [0.5, -0.62, 12.3], thick: 0.07 };
  const canopy = loft([{ X: 2.2, w: 0.04, y: 0.3, top: 0.03, bot: 0.02 }, { X: 2.65, w: 0.3, y: 0.32, top: 0.34, bot: 0.1 }, { X: 3.4, w: 0.42, y: 0.38, top: 0.64, bot: 0.1 }, { X: 4.3, w: 0.42, y: 0.42, top: 0.7, bot: 0.1 }, { X: 5.2, w: 0.34, y: 0.44, top: 0.58, bot: 0.1 }], F, 24);
  const duct = loft([{ X: 4.5, w: 0.55, y: -0.92, top: 0.25, bot: 0.36, nt: 3.4, nb: 2.1 }, { X: 5.3, w: 0.4, y: -0.86, top: 0.2, bot: 0.26 }], F, 18, { smooth: 0 });
  const map = skin(F, '#7b848a', ({ poly, seam, c, x, y }) => {
    poly('#5d666c', [[0, 1.2], [0.62, 2.2], [0.8, 4.6], [1.3, 6.3], [4.98, 9.4], [4.98, 10.5], [1.1, 10.7], [1.1, 13.4], [0.5, 14.4], [0, 14.4]]);
    poly('#6b747a', [[0, 0.6], [0.2, 0.6], [0.42, 1.5], [0, 1.5]]);
    seam([[1.15, 6.9], [4.7, 9.75]]); seam([[1.15, 9.9], [4.7, 10.05]]); seam([[2.7, 8.3], [2.7, 10.4]]); seam([[3.8, 9], [3.8, 10.4]]); seam([[0.45, 5.4], [0.45, 13.2]]); seam([[0, 6.4], [1, 6.4]]); seam([[0, 8.6], [1, 8.6]]); seam([[0, 11.2], [1, 11.2]]); seam([[1.3, 13.2], [2.75, 13.7]]);
    c.strokeStyle = 'rgba(205,210,212,0.7)'; c.lineWidth = 3; c.strokeRect(x(-0.18), y(6.7), x(0.18) - x(-0.18), 60);
  });
  return {
    parts: [
      [merge([outward(body), outward(chin, 0, -0.85), outward(spine, 0, 0.45), ...both(surface(strake, F)), ...both(surface(wing, F)), ...both(surface(shelf, F)), ...both(surface(stab, F)), ...both(tube(0.05, 0.05, 2.5, 4.84, 0.05, 9.95, 8)), ...both(surface(ventral, F))], C), paint(map)],
      [merge([fin(tail, F)], C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#5d666c', 'WW'), roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })],
      [merge([outward(canopy, 0, 0.4)], C), glass(0x3d3018)],
      [merge([outward(duct, 0, -0.9), tube(0.46, 0.5, 0.5, 0, 0.05, 14.35, 20, true)], C), dark()],
      [merge([nozzle(0.62, 0.5, 13.95, 15.06, 0, 0.05)], C), metal(0x5a5550)],
    ],
    nozzles: [{ at: [0, 0.05, 14.75 - C], r: 0.46 }], tip: [4.84, 0.05, 10.4 - C], gun: [-0.8, 0.45, 5 - C], wing: [1.4, 3.6],
  };
}

// ------------------------------------------------------------------ F-15EX: 19.44 m long, 13.05 m span

function f15(): Shape {
  const F: UvFrame = { length: 19.44, halfWidth: 6.8 }, C = 10.8;
  const body = loft([
    { X: 0, w: 0.03, y: -0.2, top: 0.03, bot: 0.03 }, { X: 0.7, w: 0.38, y: -0.18, top: 0.36, bot: 0.36 }, { X: 2, w: 0.7, y: -0.12, top: 0.62, bot: 0.62 }, { X: 3.6, w: 0.82, y: -0.06, top: 0.74, bot: 0.78 }, { X: 6, w: 0.88, y: 0, top: 0.82, bot: 0.86, nt: 2.2, nb: 2.4 },
    { X: 8, w: 1.1, y: 0.1, top: 0.72, bot: 0.8, nt: 2.4, nb: 3 }, { X: 11, w: 1.15, y: 0.12, top: 0.6, bot: 0.7, nt: 2.6, nb: 3 }, { X: 14.4, w: 0.9, y: 0.12, top: 0.44, bot: 0.5, nt: 2.4 }, { X: 17.2, w: 0.3, y: 0.05, top: 0.3, bot: 0.34 }, { X: 18.2, w: 0.08, y: 0.05, top: 0.1, bot: 0.1 },
  ], F, 34);
  const trunk = loft([
    { X: 6.1, x: 1.42, w: 0.46, y: 0, top: 0.72, bot: 0.86, nt: 7, nb: 7 }, { X: 7.6, x: 1.45, w: 0.52, y: 0.02, top: 0.72, bot: 0.86, nt: 5, nb: 6 }, { X: 10.4, x: 1.3, w: 0.7, y: 0.02, top: 0.68, bot: 0.82, nt: 3.6, nb: 4 },
    { X: 13.4, x: 0.98, w: 0.84, y: 0, top: 0.7, bot: 0.78, nt: 2.5, nb: 2.6 }, { X: 16.4, x: 0.82, w: 0.76, y: 0, top: 0.72, bot: 0.74 }, { X: 17.4, x: 0.8, w: 0.7, y: 0, top: 0.68, bot: 0.68 },
  ], F, 26, { capFront: false });
  const lip = trunk.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < lip.count; i++) { const X = lip.getZ(i); if (X < 7.4) lip.setZ(i, X - (lip.getY(i) * 0.62 + 0.1) * (1 - (X - 6.1) / 1.3)); }
  trunk.computeVertexNormals();
  const cft = loft([{ X: 7, x: 1.9, w: 0.05, y: 0.1, top: 0.1, bot: 0.1 }, { X: 8.2, x: 2.0, w: 0.34, y: 0, top: 0.32, bot: 0.56, nb: 2.6 }, { X: 12.4, x: 1.98, w: 0.36, y: 0, top: 0.32, bot: 0.58, nb: 2.6 }, { X: 15.2, x: 1.8, w: 0.06, y: 0.05, top: 0.1, bot: 0.12 }], F, 18);
  const wing: SurfaceDef = { rootLE: [1.75, 0.36, 8.1], tipLE: [6.02, 0.2, 12.4], tipTE: [6.52, 0.18, 14.42], rootTE: [1.75, 0.36, 14.5], thick: 0.42, tipThick: 0.09 };
  const boom = loft([{ X: 13.4, x: 1.72, w: 0.3, y: 0.16, top: 0.28, bot: 0.3, nt: 3, nb: 3 }, { X: 16.4, x: 1.82, w: 0.26, y: 0.1, top: 0.26, bot: 0.26, nt: 3, nb: 3 }, { X: 18.6, x: 1.86, w: 0.12, y: 0.05, top: 0.14, bot: 0.14 }], F, 14);
  const stab: SurfaceDef = { rootLE: [1.95, 0.02, 16.0], tipLE: [4.28, 0.02, 18.3], tipTE: [4.28, 0.02, 19.44], rootTE: [1.95, 0.02, 18.9], thick: 0.16 };
  const tail: SurfaceDef = { rootLE: [1.78, 0.38, 13.7], tipLE: [1.88, 3.7, 16.9], tipTE: [1.88, 3.7, 18.0], rootTE: [1.78, 0.38, 17.5], thick: 0.2 };
  const canopy = loft([{ X: 2.7, w: 0.04, y: 0.42, top: 0.03, bot: 0.02 }, { X: 3.2, w: 0.36, y: 0.46, top: 0.44, bot: 0.1 }, { X: 4.2, w: 0.5, y: 0.52, top: 0.84, bot: 0.12 }, { X: 5.6, w: 0.5, y: 0.56, top: 0.92, bot: 0.12 }, { X: 6.8, w: 0.38, y: 0.62, top: 0.58, bot: 0.1 }, { X: 7.7, w: 0.12, y: 0.7, top: 0.16, bot: 0.05 }], F, 24);
  const duct = loft([{ X: 6.35, x: 1.42, w: 0.4, y: 0, top: 0.62, bot: 0.76, nt: 7, nb: 7 }, { X: 7.4, x: 1.4, w: 0.3, y: 0, top: 0.4, bot: 0.5 }], F, 18, { smooth: 0 });
  const map = skin(F, '#545b60', ({ poly, seam, c, x, y }) => {
    poly('#4a5156', [[0, 1.5], [0.7, 2], [0.9, 6], [2.3, 8.4], [2.3, 15], [1.2, 17.4], [0, 17.4]]);
    seam([[2.4, 9.4], [6.1, 13]]); seam([[2.4, 13.4], [6.4, 13.5]]); seam([[4.2, 10.9], [4.2, 14.4]]); seam([[2.35, 8.2], [2.35, 15]]); seam([[0.95, 6.4], [0.95, 17]]); seam([[0, 8.4], [2.2, 8.4]]); seam([[0, 11], [2.2, 11]]); seam([[0, 13.6], [1.7, 13.6]]); seam([[2.2, 17.9], [4.2, 18.7]]);
    c.fillStyle = 'rgba(120,112,100,0.35)'; for (const m of [1, -1]) c.fillRect(x(m * 0.8) - 42, y(15.4), 84, y(17.4) - y(15.4));
  });
  return {
    parts: [
      [merge([outward(body), ...both(outward(trunk, 1.2, 0)), ...both(outward(cft, 1.95, 0)), ...both(surface(wing, F)), ...both(outward(boom, 1.8, 0.1)), ...both(surface(stab, F))], C), paint(map, 0.6)],
      [merge(both(fin(tail, F)), C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#4f565b', 'EX'), roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })],
      [merge([outward(canopy, 0, 0.55)], C), glass(0x1c242a)],
      [merge([...both(outward(duct, 1.4, 0)), ...both(tube(0.5, 0.54, 0.6, 0.8, 0, 18, 18, true))], C), dark()],
      [merge([nozzle(0.68, 0.53, 17.35, 18.8, 0.8, 0), nozzle(0.68, 0.53, 17.35, 18.8, -0.8, 0)], C), metal(0x5d574f)],
    ],
    nozzles: [{ at: [0.8, 0, 18.4 - C], r: 0.5 }, { at: [-0.8, 0, 18.4 - C], r: 0.5 }], tip: [6.4, 0.2, 13.9 - C], gun: [1.9, 0.4, 8 - C], wing: [2.4, 5],
  };
}

// ------------------------------------------------------------------ A-10C: 16.16 m long, 17.42 m span

function a10(): Shape {
  const F: UvFrame = { length: 16.16, halfWidth: 8.9 }, C = 7.6;
  const body = loft([
    { X: 0.3, w: 0.16, y: -0.26, top: 0.16, bot: 0.18 }, { X: 0.8, w: 0.44, y: -0.2, top: 0.42, bot: 0.42 }, { X: 1.9, w: 0.6, y: -0.1, top: 0.62, bot: 0.64, nb: 2.4 }, { X: 3.8, w: 0.66, y: 0, top: 0.72, bot: 0.74, nb: 2.6 }, { X: 7, w: 0.66, y: 0, top: 0.74, bot: 0.74, nb: 2.6 },
    { X: 10, w: 0.62, y: 0.06, top: 0.66, bot: 0.62 }, { X: 13, w: 0.42, y: 0.2, top: 0.44, bot: 0.4 }, { X: 15.6, w: 0.18, y: 0.32, top: 0.2, bot: 0.2 }, { X: 16.0, w: 0.05, y: 0.32, top: 0.05, bot: 0.05 },
  ], F, 28);
  const inner: SurfaceDef = { rootLE: [0.4, -0.3, 5.85], tipLE: [3.05, -0.3, 5.85], tipTE: [3.05, -0.3, 8.85], rootTE: [0.4, -0.3, 8.85], thick: 0.5, tipThick: 0.5 };
  // The outer panel ends in a broad tip that rolls over and droops, with a round front corner and a nearly square back one.
  const outer = wing([
    { x: 3.05, y: -0.3, le: 5.85, te: 8.85, th: 0.5 }, { x: 5.7, y: 0.02, le: 6.07, te: 8.6, th: 0.4 }, { x: 8.1, y: 0.31, le: 6.27, te: 8.37, th: 0.3 }, { x: 8.34, y: 0.325, le: 6.31, te: 8.35, th: 0.29 },
    { x: 8.52, y: 0.29, le: 6.38, te: 8.34, th: 0.27 }, { x: 8.65, y: 0.2, le: 6.49, te: 8.33, th: 0.24 }, { x: 8.73, y: 0.08, le: 6.64, te: 8.31, th: 0.19 }, { x: 8.765, y: -0.06, le: 6.84, te: 8.27, th: 0.13 }, { x: 8.77, y: -0.17, le: 7.1, te: 8.2, th: 0.05 },
  ], F);
  const pod = loft([{ X: 4.7, x: 2.75, w: 0.1, y: -0.5, top: 0.1, bot: 0.12 }, { X: 5.4, x: 2.75, w: 0.3, y: -0.5, top: 0.3, bot: 0.42 }, { X: 7.8, x: 2.75, w: 0.3, y: -0.5, top: 0.3, bot: 0.42 }, { X: 9.5, x: 2.75, w: 0.08, y: -0.42, top: 0.1, bot: 0.1 }], F, 14);
  const nacelle = loft([{ X: 8.7, x: 1.52, w: 0.68, y: 1.28, top: 0.68, bot: 0.68 }, { X: 9.3, x: 1.52, w: 0.78, y: 1.28, top: 0.78, bot: 0.78 }, { X: 11, x: 1.52, w: 0.74, y: 1.26, top: 0.74, bot: 0.74 }, { X: 12.3, x: 1.52, w: 0.56, y: 1.24, top: 0.56, bot: 0.56 }], F, 24, { capFront: false, capBack: false });
  const strut = both(box(0.9, 0.42, 2.3, 0.75, 0.86, 10.5, 0, 0));
  const stab: SurfaceDef = { rootLE: [0.1, 0.34, 13.3], tipLE: [2.86, 0.34, 13.5], tipTE: [2.86, 0.34, 15.2], rootTE: [0.1, 0.34, 15.3], thick: 0.24, tipThick: 0.2 };
  const tail: SurfaceDef = { rootLE: [2.88, -0.35, 13.2], tipLE: [2.88, 2.5, 14.0], tipTE: [2.88, 2.5, 15.6], rootTE: [2.88, -0.35, 15.5], thick: 0.18, tipThick: 0.12 };
  const canopy = loft([{ X: 1.75, w: 0.05, y: 0.42, top: 0.03, bot: 0.02 }, { X: 2.2, w: 0.36, y: 0.46, top: 0.4, bot: 0.1 }, { X: 2.9, w: 0.46, y: 0.5, top: 0.72, bot: 0.1 }, { X: 3.7, w: 0.44, y: 0.54, top: 0.66, bot: 0.1 }, { X: 4.5, w: 0.2, y: 0.6, top: 0.24, bot: 0.08 }], F, 22);
  const barrels = Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * 6.283; return tube(0.05, 0.05, 1.1, -0.1 + Math.cos(a) * 0.12, -0.5 + Math.sin(a) * 0.12, 0.45, 8); });
  const map = skin(F, '#7d868a', ({ poly, seam }) => {
    poly('#5b646a', [[0, 0.6], [0.6, 1.2], [0.72, 5], [2.2, 5.6], [3.2, 7.4], [2.2, 9.2], [0.8, 9.4], [0.8, 12], [0.2, 16], [0, 16]]);
    poly('#646d72', [[5.4, 5.8], [8.8, 6.2], [8.8, 8.4], [6.3, 8.9]]);
    seam([[0.7, 8.1], [8.5, 7.85]]); seam([[3.05, 5.8], [3.05, 8.9]]); seam([[5.6, 6], [5.6, 8.6]]); seam([[5.8, 7.95], [5.8, 8.6]]); seam([[0.7, 6.4], [8.5, 6.75]]); seam([[0.4, 4.6], [0.4, 13]]); seam([[0, 5.2], [0.7, 5.2]]); seam([[0, 9.4], [0.7, 9.4]]); seam([[0.2, 14.7], [2.8, 14.7]]);
  });
  return {
    parts: [
      [merge([outward(body), ...both(surface(inner, F)), ...both(outer), ...both(outward(pod, 2.75, -0.5)), ...both(outward(nacelle, 1.52, 1.27)), ...strut, ...both(surface(stab, F))], C), paint(map, 0.72, 0.12)],
      [merge(both(fin(tail, F)), C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#6a7378', 'FT'), roughness: 0.7, metalness: 0.12, side: THREE.DoubleSide })],
      [merge([outward(canopy, 0, 0.5)], C), glass(0x20282c)],
      [merge([...barrels, ...both(tube(0.62, 0.55, 0.3, 1.52, 1.28, 9.1, 22)), ...both(tube(0.4, 0.44, 0.4, 1.52, 1.24, 12.2, 18))], C), dark()],
      [merge([...both(tube(0.58, 0.46, 0.7, 1.52, 1.24, 12.5, 22, true)), ...both(tube(0.05, 0.3, 0.6, 1.52, 1.28, 8.95, 14))], C), metal(0x6a655c, 0.5, 0.7)],
    ],
    nozzles: [{ at: [1.52, 1.24, 12.75 - C], r: 0.42 }, { at: [-1.52, 1.24, 12.75 - C], r: 0.42 }], tip: [8.74, 0.05, 7.9 - C], gun: [-0.1, -0.5, -0.2 - C], wing: [1.4, 6],
  };
}

// ------------------------------------------------------------------ what hangs where

type Hang = [kind: string, x: number, y: number, z: number];
const pair = (k: string, x: number, y: number, z: number): Hang[] => [[k, -x, y, z], [k, x, y, z]];
/** Four small bombs on one rack. */
const rack = (x: number, y: number, z: number): Hang[] => [-1, 1].flatMap((s): Hang[] => [['gbu39', s * x - 0.17, y, z - 0.95], ['gbu39', s * x + 0.17, y, z - 0.95], ['gbu39', s * x - 0.17, y, z + 0.95], ['gbu39', s * x + 0.17, y, z + 0.95]]);

const HANGS: Record<JetId, Record<string, Hang[]>> = {
  f35a: { strike: [], precision: [], beast: [...F35_PYLONS.slice(0, 4).map((p): Hang => ['gbu31', ...p]), ...F35_PYLONS.slice(4, 6).map((p): Hang => ['aim9x', ...p])] },
  f16c: {
    weasel: [...pair('aim120', 4.86, 0.05, 1.3), ...pair('agm88', 3.1, -0.5, 1.1), ...pair('gbu31', 1.95, -0.62, 0.7)],
    precision: [...pair('aim120', 4.86, 0.05, 1.3), ...rack(2.3, -0.5, 0.9)],
    beast: [...pair('aim120', 4.86, 0.05, 1.3), ...pair('aim9x', 4.05, -0.3, 1.5), ...pair('agm88', 3.1, -0.5, 1.1), ...rack(1.95, -0.6, 0.6)],
  },
  f15ex: {
    escort: [...pair('aim120', 2.2, -0.62, -1.5), ...pair('aim120', 2.15, -0.62, 2.4), ...pair('aim120', 5.35, -0.12, 2.2), ...pair('aim9x', 3.75, -0.25, 1.2), ...pair('gbu31', 3.35, -0.85, 1.2)],
    strike: [...pair('aim120', 3.02, -0.25, 1), ...pair('aim120', 3.72, -0.25, 1.2), ...pair('gbu31', 3.36, -0.9, 1.2), ...pair('gbu31', 2.2, -0.85, 0.3)],
    beast: [...pair('aim120', 3.0, -0.25, 1), ...pair('aim120', 3.74, -0.25, 1.2), ...pair('aim120', 5.05, -0.14, 2), ...pair('aim120', 5.6, -0.1, 2.4), ...pair('aim9x', 4.5, -0.2, 1.7), ...pair('aim9x', 6.1, 0.05, 2.8), ...pair('gbu31', 3.36, -0.95, 1.2), ...pair('gbu31', 2.2, -0.85, -1.4), ...pair('gbu31', 2.15, -0.85, 2.5)],
  },
  a10c: {
    tank: [...pair('aim9m', 7.1, -0.2, -0.1), ...pair('agm65', 4.45, -0.68, -0.2), ...pair('agm65', 4.95, -0.62, -0.2), ...pair('gbu31', 1.75, -0.95, -0.2)],
    precision: [...pair('aim9m', 7.1, -0.2, -0.1), ...rack(4.4, -0.7, -0.2)],
    beast: [...pair('aim9m', 7.1, -0.2, -0.1), ...pair('agm65', 5.65, -0.55, -0.2), ...pair('agm65', 6.1, -0.5, -0.2), ...pair('agm65', 5.88, -0.88, -0.2), ...rack(4.2, -0.72, -0.2), ...pair('gbu31', 1.75, -0.95, -0.2)],
  },
};

// ------------------------------------------------------------------ pods and tanks

const podPaint = (color: number) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.55, metalness: 0.15 });
/** Sniper pod: a slim body with a faceted glass nose. */
function sniperPod(): THREE.Group {
  const g = new THREE.Group(), nose = new THREE.CylinderGeometry(0.05, 0.17, 0.5, 4, 1); nose.rotateY(Math.PI / 4); nose.rotateX(-Math.PI / 2); nose.translate(0, 0, -1.2);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const q = new THREE.Mesh(geo, m); q.castShadow = true; g.add(q); };
  add(merge([tube(0.16, 0.16, 1.7, 0, 0, -0.1, 16), tube(0.16, 0.08, 0.35, 0, 0, 0.92, 16), box(0.09, 0.3, 0.9, 0, 0.27, 0)]), podPaint(0x8b9398)); add(nose, glass(0x2a1c10)); return g;
}
/** ALQ-184 and ALQ-131: a deep, flat-sided pod with rounded aerials front and back. */
function jammerPod(): THREE.Group {
  const g = new THREE.Group(), add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const q = new THREE.Mesh(geo, m); q.castShadow = true; g.add(q); };
  add(merge([box(0.27, 0.3, 3.0, 0, 0.06, 0), box(0.25, 0.26, 2.1, 0, -0.2, 0.1), box(0.1, 0.24, 1.0, 0, 0.3, 0)]), podPaint(0x596253));
  add(merge([tube(0.05, 0.15, 0.42, 0, 0.06, -1.7, 14), tube(0.15, 0.05, 0.42, 0, 0.06, 1.7, 14), tube(0.06, 0.13, 0.3, 0, -0.2, -1.1, 14), tube(0.13, 0.06, 0.3, 0, -0.2, 1.3, 14)]), podPaint(0xb9b8a8)); return g;
}
/** Legion pod: a fat tube with a round infrared window. */
function legionPod(): THREE.Group {
  const g = new THREE.Group(), eye = new THREE.SphereGeometry(0.17, 16, 12); eye.translate(0, 0, -1.28);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const q = new THREE.Mesh(geo, m); q.castShadow = true; g.add(q); };
  add(merge([tube(0.2, 0.2, 2.2, 0, 0, 0, 18), tube(0.15, 0.2, 0.3, 0, 0, -1.2, 18), tube(0.2, 0.08, 0.35, 0, 0, 1.25, 18), box(0.1, 0.3, 1.1, 0, 0.3, 0)]), podPaint(0x767e82)); add(eye, glass(0x351510)); return g;
}
function dropTank(length: number, r: number, color: number): THREE.Group {
  const g = new THREE.Group(), body = loft([{ X: 0, w: 0.03, y: 0, top: 0.03, bot: 0.03 }, { X: 0.12, w: 0.55, y: 0, top: 0.55, bot: 0.55 }, { X: 0.34, w: 1, y: 0, top: 1, bot: 1 }, { X: 0.62, w: 1, y: 0, top: 1, bot: 1 }, { X: 0.86, w: 0.6, y: 0, top: 0.6, bot: 0.6 }, { X: 1, w: 0.06, y: 0, top: 0.06, bot: 0.06 }].map((s) => ({ X: s.X * length, w: s.w * r, y: 0, top: s.top * r, bot: s.bot * r })), { length, halfWidth: r }, 22);
  const m = new THREE.Mesh(merge([outward(body), ...[0, 1, 2].map((i) => { const f = box(0.03, r * 1.5, 0.7, 0, r * 0.7, length * 0.92); f.rotateZ((i / 3) * 6.283 + Math.PI); return f; }), box(0.14, r * 0.9, 1.5, 0, r * 1.15, length * 0.45)], length / 2), podPaint(color)); m.castShadow = true; g.add(m); return g;
}
/** The F-16's conformal tanks: two long bulges over the wing roots. */
function shoulderTanks(): THREE.Group {
  const F: UvFrame = { length: 15.06, halfWidth: 5.2 }, g = new THREE.Group();
  const side = loft([{ X: 5.0, x: 0.52, w: 0.05, y: 0.55, top: 0.05, bot: 0.1 }, { X: 5.9, x: 0.6, w: 0.3, y: 0.55, top: 0.3, bot: 0.3, nt: 2.4 }, { X: 7.6, x: 0.68, w: 0.42, y: 0.52, top: 0.42, bot: 0.4, nt: 2.4 }, { X: 9.6, x: 0.66, w: 0.4, y: 0.5, top: 0.36, bot: 0.4, nt: 2.4 }, { X: 11.4, x: 0.5, w: 0.06, y: 0.55, top: 0.06, bot: 0.1 }], F, 20);
  const m = new THREE.Mesh(merge(both(outward(side, 0.62, 0.52)), 8.4), podPaint(0x687177)); m.castShadow = true; g.add(m); return g;
}
/** What each extra looks like on each jet, and where it hangs. The rest is out of sight inside. */
const FITTED: Record<JetId, Partial<Record<ExtraId, [() => THREE.Group, number, number, number]>>> = {
  f35a: {},
  f16c: { sniper: [sniperPod, 0.86, -1.5, -2.1], ewpod: [jammerPod, 0, -1.72, 0.3], tanks: [shoulderTanks, 0, 0, 0] },
  f15ex: { sniper: [sniperPod, 1.3, -1.3, -2.3], legion: [legionPod, -1.3, -1.34, -2.3], tanks: [() => dropTank(6.7, 0.42, 0x5a6166), 0, -1.42, 0.6] },
  a10c: { sniper: [sniperPod, 3.55, -0.98, -0.5], ewpod: [jammerPod, -3.55, -1.0, -0.3], tanks: [() => dropTank(6.9, 0.43, 0x7d868a), 0, -1.5, 0.2] },
};

const MAKERS: Partial<Record<JetId, () => Shape>> = { f16c: f16, f15ex: f15, a10c: a10 };

export function makePlayerJet(id: JetId, load: string, extras: ExtraId[] = []): PlayerJet {
  let jet: PlayerJet;
  if (id === 'f35a') {
    const m = makeF35();
    jet = { root: m.root, nozzles: [{ at: [0, 0.02, F35_NOZZLE + 0.1], r: 0.5 }], tip: F35_TIP, gun: [-1.2, 0.6, -2.4], wing: [1.4, 3.4], setBay: m.setBay, setBurner: m.setBurner, hung: [] };
  } else {
    if (!cache.has(id)) cache.set(id, MAKERS[id]!());
    const s = cache.get(id)!, root = new THREE.Group();
    for (const [g, m] of s.parts) { const q = new THREE.Mesh(g, m); q.castShadow = true; q.receiveShadow = true; root.add(q); }
    const hot = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const n of s.nozzles) { const q = new THREE.Mesh(new THREE.CircleGeometry(n.r * 0.92, 20), hot); q.position.set(n.at[0], n.at[1], n.at[2] - 0.28); root.add(q); }
    const cool = id === 'a10c' ? 0.25 : 1;
    jet = {
      root, nozzles: s.nozzles, tip: s.tip, gun: s.gun, wing: s.wing, hung: [], setBay() {},
      setBurner(v, t) { const f = 0.92 + 0.08 * Math.sin(t * 90); hot.opacity = (0.3 + 0.65 * v) * f * cool; hot.color.setRGB(1.2 + v * 3, 0.42 + v * 1.7, 0.14 + v); },
    };
  }
  for (const k of extras) { const f = FITTED[id][k]; if (f) { const g = f[0](); g.position.set(f[1], f[2], f[3]); jet.root.add(g); } }
  for (const [kind, x, y, z] of HANGS[id][load] ?? []) {
    const m = makeMunition(kind); m.position.set(x, y, z);
    jet.root.add(m); jet.hung.push({ kind, mesh: m });
  }
  return jet;
}
