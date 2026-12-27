import * as THREE from 'three/webgpu';
import type { ExtraId, JetId, Loadout, Mix } from '../../sim/data.ts';
import { bend, both, box, canvasTexture, coarse, fine, foil, framed, loft, merge, outward, slab, surface, tube, weather, wing, type Section, type SurfaceDef, type UvFrame } from './kit.ts';
import { F35_NOZZLE, F35_PYLONS, F35_TIP, makeF35 } from './f35.ts';
import { makeMunition } from './enemies.ts';

type V = [number, number, number];
export interface PlayerJet {
  root: THREE.Group;
  /** Engine nozzles (centre and radius), wingtip and gun muzzle, in the jet's own metres. */
  nozzles: { at: V; r: number }[]; tip: V; gun: V; wing: [number, number];
  setBay(open: number): void; setBurner(v: number, t: number): void;
  /** Which nozzle has gone cold, or -1. */
  setOut(nozzle: number): void;
  /** Wheels down (1) or up (0), and the hook that catches the wire. Only the carrier jet has them. */
  setGear(down: number, hook: boolean): void;
  /** Wings forward (0) or swept back (1). Only the F-14 has them. */
  setSweep(k: number): void;
  /** Weapons hanging outside, by kind. */
  hung: { kind: string; mesh: THREE.Object3D }[];
}
/** `swing` is the right wing, drawn around its own hinge. */
interface Shape { swing?: { geo: [THREE.BufferGeometry, THREE.BufferGeometry]; mat: THREE.Material; hinge: V; angle: number }; gear?: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.Material]; parts: [THREE.BufferGeometry, THREE.Material][]; nozzles: { at: V; r: number }[]; tip: V; gun: V; wing: [number, number] }
const cache = new Map<string, Shape>();

const fin = (d: SurfaceDef, f: UvFrame) => { const g = surface({ ...d, side: true }, f); g.userData.side = true; return g; };
const metal = (color: number, roughness = 0.42, metalness = 0.85) => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
const glass = (color: number) => new THREE.MeshPhysicalNodeMaterial({ color, roughness: 0.06, metalness: 0.8, clearcoat: 1, clearcoatRoughness: 0.04 });
const paint = (map: THREE.Texture, roughness = 0.62, metalness = 0.2) => new THREE.MeshStandardNodeMaterial({ map, roughness, metalness });
const dark = () => new THREE.MeshStandardNodeMaterial({ color: 0x0b0c0e, roughness: 0.65, metalness: 0.2, side: THREE.DoubleSide });

/** Paint a jet from above: base coat, a second tone, panel joints and markings, all in metres. */
function skin(f: UvFrame, base: string, draw: (p: { c: CanvasRenderingContext2D; x(v: number): number; y(v: number): number; poly(col: string, pts: V2[]): void; seam(pts: V2[], col?: string, w?: number): void }) => void, badge: V2 = [f.halfWidth * 0.62, f.length * 0.6]) {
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
    for (const m of [1, -1]) { c.strokeStyle = 'rgba(40,45,50,0.75)'; c.lineWidth = 5; c.beginPath(); c.arc(x(m * badge[0]), y(badge[1]), 26, 0, 7); c.stroke(); }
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

// ------------------------------------------------------------------ F-16V, Block 70: 15.06 m long, 9.96 m span, with its long tanks over the wing roots

function f16(): Shape {
  // Measured from a three-view drawing, from the tip of the radome; the probe sticks out in front of it.
  const F: UvFrame = { length: 15.4, halfWidth: 5.2 }, C = 8.2;
  const body = loft([
    { X: 0, w: 0.02, y: -0.1, top: 0.02, bot: 0.02 }, { X: 0.3, w: 0.13, y: -0.08, top: 0.13, bot: 0.12 }, { X: 1, w: 0.33, y: -0.01, top: 0.3, bot: 0.27 }, { X: 2.04, w: 0.5, y: 0.08, top: 0.42, bot: 0.38 }, { X: 3, w: 0.58, y: 0.1, top: 0.5, bot: 0.42 },
    { X: 4.4, w: 0.68, y: 0.08, top: 0.56, bot: 0.45, nt: 1.9 }, { X: 6, w: 0.86, y: 0.07, top: 0.58, bot: 0.66, nt: 1.8, nb: 2.4 }, { X: 7.6, w: 1.02, y: 0.06, top: 0.6, bot: 0.76, nt: 1.7, nb: 2.6 },
    { X: 9.6, w: 1.04, y: 0.05, top: 0.62, bot: 0.78, nt: 1.8, nb: 2.6 }, { X: 11.6, w: 0.92, y: 0.05, top: 0.64, bot: 0.72 }, { X: 13, w: 0.75, y: 0.05, top: 0.65, bot: 0.65 }, { X: 13.6, w: 0.67, y: 0.05, top: 0.63, bot: 0.63 },
  ], F, 36);
  const probe = tube(0.015, 0.035, 0.95, 0, -0.1, -0.42, 8);
  // The wide smile of an intake under the cockpit, its lower lip a little behind the upper one.
  const smile = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x, y, X + Math.max(0, 1 - (X - 4.35) / 1.2) * (-0.3 - y) * 0.45]);
  const chin = smile(loft([
    { X: 4.35, w: 0.72, y: -0.56, top: 0.26, bot: 0.34, nt: 3.4, nb: 2.1 }, { X: 5.6, w: 0.76, y: -0.54, top: 0.3, bot: 0.36, nt: 3, nb: 2.2 }, { X: 8, w: 0.76, y: -0.5, top: 0.3, bot: 0.39, nb: 2.4 }, { X: 10.6, w: 0.6, y: -0.42, top: 0.2, bot: 0.36 }, { X: 12.4, w: 0.3, y: -0.36, top: 0.1, bot: 0.2 },
  ], F, 28, { capFront: false }));
  const duct = smile(loft([{ X: 4.42, w: 0.68, y: -0.56, top: 0.23, bot: 0.3, nt: 3.4, nb: 2.1 }, { X: 5.3, w: 0.45, y: -0.54, top: 0.2, bot: 0.24 }], F, 22, { smooth: 0 }));
  const spine = loft([{ X: 5.3, w: 0.33, y: 0.44, top: 0.58, bot: 0.2 }, { X: 6.2, w: 0.33, y: 0.44, top: 0.54, bot: 0.2 }, { X: 8, w: 0.3, y: 0.44, top: 0.42, bot: 0.2 }, { X: 9.6, w: 0.24, y: 0.44, top: 0.35, bot: 0.2 }, { X: 13.4, w: 0.18, y: 0.44, top: 0.32, bot: 0.2 }], F, 20);
  // The curve of the strakes runs from beside the canopy into the wing.
  const strake = foil(F, [[0.45, 0.09, 2.7, 11, 0.2], [0.62, 0.09, 2.96, 11, 0.2], [0.8, 0.085, 4.2, 11, 0.24], [0.99, 0.08, 5.33, 11, 0.28], [1.18, 0.075, 6.08, 11, 0.32], [1.34, 0.07, 6.7, 11, 0.34], [1.42, 0.07, 7.1, 11, 0.36]]);
  const wings = foil(F, [[0.9, 0.07, 6.67, 11.03, 0.42], [1.42, 0.07, 7.12, 11.03, 0.36], [4.5, 0.04, 9.78, 11.03, 0.14]]);
  // The box with the airbrakes beside the engine carries the tailplanes, which droop.
  const shelf = loft([{ X: 10.4, x: 0.88, w: 0.2, y: 0.04, top: 0.15, bot: 0.18, nt: 4, nb: 4 }, { X: 13.4, x: 0.88, w: 0.2, y: 0.04, top: 0.15, bot: 0.18, nt: 4, nb: 4 }, { X: 14.55, x: 0.88, w: 0.19, y: 0.04, top: 0.05, bot: 0.06, nt: 4, nb: 4 }], F, 16);
  const stab = foil(F, [[1.0, 0.02, 12.02, 14.68, 0.24], [2.72, -0.27, 13.58, 14.7, 0.1], [2.79, -0.28, 13.72, 14.6, 0.04]]);
  const tail: SurfaceDef = { rootLE: [0, 1.0, 11.65], tipLE: [0, 3.45, 14.12], tipTE: [0, 3.45, 15.28], rootTE: [0, 1.0, 14.3], thick: 0.18, tipThick: 0.08 };
  const root = loft([{ X: 9.2, w: 0.04, y: 0.62, top: 0.12, bot: 0.1 }, { X: 10.8, w: 0.11, y: 0.62, top: 0.28, bot: 0.1 }, { X: 11.9, w: 0.15, y: 0.62, top: 0.48, bot: 0.1 }, { X: 14.4, w: 0.13, y: 0.62, top: 0.52, bot: 0.06 }, { X: 14.7, w: 0.09, y: 0.72, top: 0.3, bot: 0.06 }], F, 16);
  const ventral: SurfaceDef = { rootLE: [0.5, -0.58, 10.7], tipLE: [0.8, -1.24, 11.15], tipTE: [0.8, -1.18, 12.25], rootTE: [0.5, -0.58, 12.3], thick: 0.07 };
  const lid: Section[] = [{ X: 2.55, w: 0.04, y: 0.48, top: 0.04, bot: 0.05 }, { X: 2.95, w: 0.27, y: 0.48, top: 0.3, bot: 0.2 }, { X: 3.6, w: 0.38, y: 0.48, top: 0.61, bot: 0.2 }, { X: 4.3, w: 0.41, y: 0.48, top: 0.76, bot: 0.2 }, { X: 5.1, w: 0.37, y: 0.48, top: 0.7, bot: 0.2 }, { X: 5.75, w: 0.28, y: 0.48, top: 0.57, bot: 0.2 }, { X: 6.15, w: 0.2, y: 0.48, top: 0.46, bot: 0.1 }];
  // The extra tanks hug the shoulders: flat and long, no higher than the spine.
  const tank = loft([{ X: 5.0, x: 0.5, w: 0.05, y: 0.42, top: 0.06, bot: 0.1 }, { X: 5.9, x: 0.6, w: 0.28, y: 0.38, top: 0.28, bot: 0.3, nt: 2.8 }, { X: 7.6, x: 0.7, w: 0.4, y: 0.32, top: 0.39, bot: 0.34, nt: 3 }, { X: 9.6, x: 0.68, w: 0.38, y: 0.32, top: 0.36, bot: 0.34, nt: 3 }, { X: 11.5, x: 0.52, w: 0.06, y: 0.42, top: 0.06, bot: 0.1 }], F, 24);
  const map = skin(F, '#7b848a', ({ poly, seam, c, x, y }) => {
    poly('#5d666c', [[0, 1.2], [0.62, 2.2], [0.8, 4.2], [1.42, 7.1], [4.98, 10.1], [4.98, 11.1], [1.1, 11.1], [1.1, 13.4], [0.5, 14.4], [0, 14.4]]);
    poly('#6b747a', [[0, -1], [0.3, -1], [0.55, 2.04], [0, 2.04]]);
    seam([[1.42, 7.75], [4.5, 10.2]]); seam([[1.15, 10.15], [4.1, 10.6], [4.1, 11]]); seam([[2.7, 8.4], [2.7, 10.4]]); seam([[1.42, 7.1], [1.42, 11]]); seam([[0.45, 5.4], [0.45, 13.2]]); seam([[0, 6.4], [1, 6.4]]); seam([[0, 8.6], [1, 8.6]]); seam([[0, 11.2], [1, 11.2]]); seam([[1.1, 12.2], [1.1, 14.6]]);
    c.strokeStyle = 'rgba(205,210,212,0.7)'; c.lineWidth = 3; c.strokeRect(x(-0.18), y(7.4), x(0.18) - x(-0.18), 60);
  }, [3.3, 9.7]);
  return {
    parts: [
      [merge([outward(body), outward(chin, 0, -0.55), outward(spine, 0, 0.45), probe, outward(root, 0, 0.8), ...both(outward(tank, 0.62, 0.35)), ...both(strake), ...both(wings), ...both(outward(shelf, 0.88, 0.04)), ...both(stab), ...both(tube(0.05, 0.05, 2.6, 4.6, 0.04, 9.98, 8)), ...framed(lid, F, [5.02], 0.14), ...both(surface(ventral, F))], C), paint(map)],
      [merge([fin(tail, F)], C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#5d666c', 'WW'), roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })],
      [merge([outward(loft(lid, F, 26), 0, 0.5)], C), glass(0x3d3018)],
      [merge([outward(duct, 0, -0.55), tube(0.45, 0.49, 0.5, 0, 0.05, 14.3, 20, true)], C), dark()],
      [merge([nozzle(0.64, 0.48, 13.45, 14.9, 0, 0.05)], C), metal(0x5a5550)],
    ],
    nozzles: [{ at: [0, 0.05, 14.6 - C], r: 0.46 }], tip: [4.62, 0.04, 10.8 - C], gun: [-0.8, 0.35, 5.2 - C], wing: [1.4, 3.6],
  };
}

// ------------------------------------------------------------------ F-15EX: 19.44 m long, 13.05 m span

function f15(): Shape {
  // Measured from a three-view drawing. Flat back, square raked intakes, wings and fins far aft.
  const F: UvFrame = { length: 19.44, halfWidth: 6.8 }, C = 10.8;
  const body = loft([
    { X: 0, w: 0.03, y: -0.2, top: 0.03, bot: 0.03 }, { X: 0.35, w: 0.2, y: -0.2, top: 0.18, bot: 0.18 }, { X: 0.95, w: 0.39, y: -0.17, top: 0.35, bot: 0.34 }, { X: 1.8, w: 0.54, y: -0.11, top: 0.52, bot: 0.47 }, { X: 2.6, w: 0.61, y: -0.05, top: 0.6, bot: 0.56 }, { X: 3.5, w: 0.66, y: 0, top: 0.63, bot: 0.62, nb: 2.2 },
    { X: 4.8, w: 0.7, y: 0.02, top: 0.61, bot: 0.65, nt: 2.4, nb: 2.8 }, { X: 6.2, w: 0.78, y: 0.02, top: 0.59, bot: 0.66, nt: 4, nb: 4 }, { X: 8.2, w: 1.0, y: 0.02, top: 0.59, bot: 0.66, nt: 8, nb: 6 }, { X: 12, w: 1.1, y: 0.02, top: 0.59, bot: 0.64, nt: 8, nb: 5 }, { X: 15.2, w: 0.95, y: 0.02, top: 0.56, bot: 0.56, nt: 6, nb: 4 }, { X: 17.3, w: 0.5, y: 0.02, top: 0.34, bot: 0.34, nt: 3 }, { X: 17.7, w: 0.2, y: 0.02, top: 0.16, bot: 0.16 },
  ], F, 40);
  // The top lip reaches nearly two metres further forward than the bottom one.
  const rake = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x, y, X + Math.max(0, 1 - (X - 5.7) / 2.4) * (0.6 - y) * 1.42]);
  const trunk = rake(loft([
    { X: 5.7, x: 1.12, w: 0.39, y: 0, top: 0.6, bot: 0.64, nt: 12, nb: 12 }, { X: 6.9, x: 1.13, w: 0.41, y: 0, top: 0.6, bot: 0.64, nt: 12, nb: 10 }, { X: 8.1, x: 1.13, w: 0.48, y: 0, top: 0.6, bot: 0.65, nt: 10, nb: 8 }, { X: 10, x: 1.1, w: 0.62, y: 0, top: 0.6, bot: 0.65, nt: 8, nb: 6 },
    { X: 13, x: 1.0, w: 0.74, y: 0, top: 0.6, bot: 0.65, nt: 5, nb: 3.4 }, { X: 15.4, x: 0.84, w: 0.7, y: 0, top: 0.61, bot: 0.64, nt: 3, nb: 2.4 }, { X: 17.3, x: 0.77, w: 0.64, y: 0, top: 0.63, bot: 0.63 },
  ], F, 40, { capFront: false }));
  const duct = rake(loft([{ X: 5.9, x: 1.12, w: 0.35, y: 0, top: 0.55, bot: 0.59, nt: 12, nb: 12 }, { X: 7.4, x: 1.1, w: 0.3, y: 0, top: 0.4, bot: 0.5 }], F, 24, { smooth: 0 }));
  // The shelf beside the engines: the wing grows out of it, and it carries the fins and the tailplanes.
  const shelf = loft([{ X: 7.75, x: 1.5, w: 0.08, y: 0.4, top: 0.18, bot: 0.16 }, { X: 8.0, x: 1.5, w: 0.27, y: 0.37, top: 0.24, bot: 0.28, nt: 5, nb: 3 }, { X: 9.5, x: 1.5, w: 0.4, y: 0.36, top: 0.25, bot: 0.3, nt: 5, nb: 3 }, { X: 13, x: 1.55, w: 0.5, y: 0.34, top: 0.26, bot: 0.4, nt: 5, nb: 3 }, { X: 15.3, x: 1.6, w: 0.5, y: 0.28, top: 0.3, bot: 0.44, nt: 5, nb: 4 }, { X: 16.9, x: 1.66, w: 0.33, y: 0.18, top: 0.34, bot: 0.4, nt: 5, nb: 4 }, { X: 18.3, x: 1.6, w: 0.16, y: 0.08, top: 0.2, bot: 0.22, nt: 3, nb: 3 }], F, 26);
  const cft = loft([{ X: 7.2, x: 1.62, w: 0.06, y: -0.1, top: 0.1, bot: 0.1 }, { X: 8.3, x: 1.76, w: 0.42, y: -0.1, top: 0.4, bot: 0.46, nb: 2.6 }, { X: 10.4, x: 1.8, w: 0.5, y: -0.1, top: 0.42, bot: 0.5, nb: 2.8 }, { X: 13.6, x: 1.78, w: 0.48, y: -0.1, top: 0.42, bot: 0.5, nb: 2.8 }, { X: 15.9, x: 1.6, w: 0.08, y: 0, top: 0.1, bot: 0.12 }], F, 20);
  // The tip is cut from the front corner in towards the body.
  const wings = foil(F, [[1.6, 0.34, 9.18, 15.23, 0.72], [2.1, 0.33, 9.68, 15.23, 0.66], [4.02, 0.24, 11.63, 15.23, 0.42], [5.89, 0.15, 13.53, 15.7, 0.24], [6.53, 0.12, 14.18, 14.6, 0.1]]);
  // The notch in the leading edge of the tailplane is how you tell an F-15.
  const stabs = [foil(F, [[1.6, 0, 16.0, 18.7, 0.3], [2.06, 0, 16.27, 19.02, 0.28], [2.86, -0.03, 17.24, 19.2, 0.2]]), foil(F, [[2.84, -0.03, 16.86, 19.2, 0.2], [4.0, -0.07, 18.33, 19.44, 0.13], [4.32, -0.08, 18.75, 18.95, 0.06]])];
  const tail: SurfaceDef = { rootLE: [1.64, 0.5, 15.68], tipLE: [1.68, 3.5, 17.95], tipTE: [1.68, 3.5, 18.85], rootTE: [1.64, 0.5, 18.55], thick: 0.2, tipThick: 0.09 };
  const pods = [1, -1].flatMap((m) => [tube(0.03, 0.085, 0.4, m * 1.68, 3.54, 17.95, 10), tube(0.085, 0.05, 0.85, m * 1.68, 3.54, 18.57, 10)]);
  const spine = loft([{ X: 7.0, w: 0.5, y: 0.5, top: 0.6, bot: 0.2 }, { X: 7.9, w: 0.52, y: 0.5, top: 0.6, bot: 0.2 }, { X: 9.3, w: 0.48, y: 0.5, top: 0.44, bot: 0.2 }, { X: 10.8, w: 0.38, y: 0.5, top: 0.28, bot: 0.2 }, { X: 12.4, w: 0.24, y: 0.5, top: 0.16, bot: 0.2 }, { X: 14, w: 0.06, y: 0.5, top: 0.1, bot: 0.1 }], F, 22);
  const lid: Section[] = [{ X: 3.2, w: 0.06, y: 0.48, top: 0.05, bot: 0.05 }, { X: 3.7, w: 0.36, y: 0.48, top: 0.42, bot: 0.25 }, { X: 4.7, w: 0.56, y: 0.48, top: 0.82, bot: 0.25 }, { X: 5.9, w: 0.62, y: 0.5, top: 0.98, bot: 0.25 }, { X: 7.0, w: 0.57, y: 0.52, top: 0.84, bot: 0.25 }, { X: 7.95, w: 0.4, y: 0.55, top: 0.52, bot: 0.2 }];
  const map = skin(F, '#4e555a', ({ poly, seam, c, x, y }) => {
    poly('#484f54', [[0, 0], [0.6, 0], [0.6, 2.35], [0, 2.35]]); poly('#33383b', [[0, 2.4], [0.3, 2.5], [0.34, 3.3], [0, 3.4]]);
    // Flap, aileron, leading edge, and the seams along the shelf and across the flat back.
    seam([[2.1, 10.2], [5.75, 13.85]]); seam([[2.1, 14.1], [4.0, 14.1], [5.8, 14.75]]); seam([[4.02, 11.8], [4.02, 15.2]]); seam([[5.89, 13.6], [5.89, 15.6]]); seam([[2.1, 9.7], [2.1, 15.2]]); seam([[1.52, 7.9], [1.52, 16.8]]); seam([[0.62, 8.2], [0.5, 16.8]]);
    for (const X of [8.4, 9.9, 11.4, 12.9, 14.4, 15.6]) seam([[0.1, X], [X < 9 ? 1.5 : 2.05, X]]);
    seam([[2.3, 17.1], [3.95, 18.9]]);
    // Bare metal round the engines, and soot behind it.
    for (const m of [1, -1]) { c.fillStyle = 'rgba(128,120,108,0.6)'; c.fillRect(Math.min(x(m * 0.16), x(m * 1.32)), y(15.9), Math.abs(x(1.32) - x(0.16)), y(17.4) - y(15.9)); c.fillStyle = 'rgba(38,34,30,0.35)'; c.fillRect(Math.min(x(m * 0.16), x(m * 1.32)), y(16.9), Math.abs(x(1.32) - x(0.16)), y(17.4) - y(16.9)); }
    seam([[0.16, 15.9], [1.34, 15.9]]); seam([[0.74, 15.9], [0.74, 17.4]]); seam([[0.16, 16.6], [1.34, 16.6]]);
  }, [4.55, 13.5]);
  return {
    parts: [
      [merge([outward(body), outward(spine, 0, 0.6), ...both(outward(trunk, 1.1, 0)), ...both(outward(shelf, 1.55, 0.3)), ...both(outward(cft, 1.75, -0.1)), ...both(wings), ...stabs.flatMap((q) => both(q)), ...pods, ...framed(lid, F, [4.62, 5.92])], C), paint(map, 0.62)],
      [merge(both(fin(tail, F)), C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#4a5156', 'EX'), roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })],
      [merge([outward(loft(lid, F, 26), 0, 0.6)], C), glass(0x1c242a)],
      [merge([...both(outward(duct, 1.12, 0)), ...both(tube(0.48, 0.52, 0.5, 0.77, 0, 17.6, 18, true))], C), dark()],
      [merge([nozzle(0.62, 0.5, 17.2, 18.2, 0.77, 0), nozzle(0.62, 0.5, 17.2, 18.2, -0.77, 0)], C), metal(0x5d574f)],
    ],
    nozzles: [{ at: [0.77, 0, 17.9 - C], r: 0.48 }, { at: [-0.77, 0, 17.9 - C], r: 0.48 }], tip: [6.5, 0.12, 14.5 - C], gun: [1.7, 0.4, 8.2 - C], wing: [2.4, 5],
  };
}

// ------------------------------------------------------------------ F/A-18E: 18.31 m long, 13.62 m span

/** `folded` is how it stands on a crowded deck: the outer wings point up. */
function f18(folded = false): Shape {
  const F: UvFrame = { length: 18.31, halfWidth: 6.9 }, C = 10.2;
  // Measured from a three-view drawing. A slim nose, wide root extensions, intakes far back.
  const body = loft([
    { X: 0, w: 0.02, y: -0.32, top: 0.02, bot: 0.02 }, { X: 0.35, w: 0.19, y: -0.31, top: 0.17, bot: 0.16 }, { X: 0.95, w: 0.37, y: -0.27, top: 0.33, bot: 0.29 }, { X: 1.8, w: 0.49, y: -0.19, top: 0.48, bot: 0.37 }, { X: 3, w: 0.56, y: -0.1, top: 0.63, bot: 0.46 }, { X: 4.4, w: 0.6, y: -0.02, top: 0.72, bot: 0.55, nb: 2.2 },
    { X: 6, w: 0.68, y: 0.02, top: 0.72, bot: 0.64, nt: 1.9, nb: 2.4 }, { X: 8, w: 0.84, y: 0.02, top: 0.7, bot: 0.72, nt: 1.8, nb: 2.8 }, { X: 9.8, w: 1.04, y: 0.02, top: 0.68, bot: 0.8, nt: 1.8, nb: 3 }, { X: 11.6, w: 1.14, y: 0.02, top: 0.66, bot: 0.82, nt: 1.9, nb: 3 }, { X: 14, w: 1.0, y: 0.02, top: 0.6, bot: 0.7, nt: 2.1, nb: 2.8 }, { X: 16.1, w: 0.5, y: 0.02, top: 0.44, bot: 0.46 }, { X: 17.2, w: 0.12, y: 0, top: 0.12, bot: 0.12 },
  ], F, 34);
  const spine = loft([{ X: 5.8, w: 0.42, y: 0.42, top: 0.62, bot: 0.3 }, { X: 7, w: 0.46, y: 0.44, top: 0.63, bot: 0.3 }, { X: 9.4, w: 0.46, y: 0.44, top: 0.55, bot: 0.3 }, { X: 12.4, w: 0.36, y: 0.4, top: 0.38, bot: 0.3 }, { X: 15.6, w: 0.16, y: 0.3, top: 0.22, bot: 0.2 }], F, 22);
  // The intakes lean outward at the top and are cut back at the bottom, like a parallelogram.
  const mouth = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x + (y + 0.4) * 0.42 * Math.min(1, Math.max(0, (11.6 - X) / 2.8)), y, X - Math.max(0, 1 - (X - 8.75) / 1.5) * (y + 0.4) * 1.02]);
  const trunk = mouth(loft([
    { X: 8.75, x: 1.24, w: 0.38, y: -0.4, top: 0.52, bot: 0.54, nt: 12, nb: 10 }, { X: 9.6, x: 1.24, w: 0.44, y: -0.38, top: 0.56, bot: 0.56, nt: 8, nb: 7 }, { X: 11, x: 1.12, w: 0.58, y: -0.26, top: 0.58, bot: 0.62, nt: 4, nb: 4 },
    { X: 13.4, x: 0.86, w: 0.7, y: -0.08, top: 0.62, bot: 0.68, nt: 2.4, nb: 2.5 }, { X: 15.6, x: 0.74, w: 0.66, y: -0.02, top: 0.62, bot: 0.64 }, { X: 16.6, x: 0.72, w: 0.6, y: 0, top: 0.58, bot: 0.58 },
  ], F, 28, { capFront: false }));
  const duct = mouth(loft([{ X: 8.9, x: 1.24, w: 0.34, y: -0.4, top: 0.47, bot: 0.49, nt: 12, nb: 10 }, { X: 9.8, x: 1.2, w: 0.28, y: -0.36, top: 0.3, bot: 0.36 }], F, 22, { smooth: 0 }));
  // One curve from the windscreen to the wing: the root extension that makes it a Super Hornet.
  const lex = foil(F, [[0.45, 0.36, 4.35, 10, 0.26], [0.72, 0.355, 4.92, 10, 0.24], [1.0, 0.35, 5.52, 10, 0.22], [1.3, 0.34, 6.18, 10, 0.2], [1.55, 0.33, 6.8, 10, 0.18], [1.76, 0.32, 7.45, 10, 0.16], [1.91, 0.31, 8.12, 10, 0.14], [2.01, 0.3, 8.8, 10, 0.12], [2.06, 0.3, 9.46, 10, 0.1]]);
  const inner: SurfaceDef = { rootLE: [1.1, 0.27, 8.93], tipLE: [4.6, 0.19, 10.86], tipTE: [4.6, 0.19, 13.75], rootTE: [1.1, 0.27, 14.1], thick: 0.3, tipThick: 0.18 };
  // The outer panel starts with a step in the leading edge, and folds there.
  const outer: SurfaceDef = folded
    ? { rootLE: [4.6, 0.19, 10.58], tipLE: [4.12, 2.05, 11.62], tipTE: [4.12, 2.05, 13.6], rootTE: [4.6, 0.19, 13.75], thick: 0.18, tipThick: 0.08 }
    : { rootLE: [4.6, 0.19, 10.58], tipLE: [6.46, 0.13, 11.62], tipTE: [6.46, 0.13, 13.6], rootTE: [4.6, 0.19, 13.75], thick: 0.18, tipThick: 0.08 };
  const rail = folded ? tube(0.06, 0.06, 2.6, 4.11, 2.09, 12.3, 8) : tube(0.06, 0.06, 2.6, 6.52, 0.13, 12.3, 8);
  const stab = foil(F, [[1.1, -0.06, 14.75, 17.35, 0.3], [3.0, -0.12, 16.72, 18.31, 0.16], [3.62, -0.14, 17.36, 18.1, 0.07]]);
  const boom = loft([{ X: 12.2, x: 1.22, w: 0.34, y: 0.14, top: 0.3, bot: 0.36, nt: 2.6, nb: 2.6 }, { X: 15, x: 1.18, w: 0.3, y: 0.08, top: 0.3, bot: 0.32, nt: 2.6, nb: 2.6 }, { X: 17.3, x: 1.12, w: 0.08, y: 0, top: 0.1, bot: 0.12 }], F, 16);
  // Fins between the wing and the tailplane, leaning out by twenty degrees.
  const tail: SurfaceDef = { rootLE: [1.08, 0.34, 12.72], tipLE: [1.94, 2.7, 15.02], tipTE: [1.94, 2.7, 16.3], rootTE: [1.08, 0.34, 15.85], thick: 0.19, tipThick: 0.08 };
  const lid: Section[] = [{ X: 3.3, w: 0.05, y: 0.5, top: 0.04, bot: 0.05 }, { X: 3.8, w: 0.33, y: 0.5, top: 0.37, bot: 0.2 }, { X: 4.5, w: 0.44, y: 0.5, top: 0.68, bot: 0.2 }, { X: 5.3, w: 0.47, y: 0.52, top: 0.82, bot: 0.2 }, { X: 6.2, w: 0.42, y: 0.56, top: 0.7, bot: 0.2 }, { X: 6.95, w: 0.28, y: 0.6, top: 0.47, bot: 0.1 }];
  const map = skin(F, '#8b949a', ({ poly, seam, c, x, y }) => {
    poly('#727c83', [[0, 1.9], [0.5, 2.4], [0.56, 4.3], [1.3, 6.1], [1.8, 7.5], [2.05, 9.3], [4.6, 10.7], [6.7, 11.8], [6.7, 13.4], [1.7, 14], [1.3, 16.4], [0, 16.9]]);
    poly('#7f888e', [[0, 0], [0.4, 0], [0.5, 1.75], [0, 1.75]]); poly('#3c4347', [[0, 2.0], [0.2, 2.1], [0.27, 3.3], [0, 3.4]]);
    seam([[2.05, 9.95], [4.6, 11.35], [6.4, 12.05]]); seam([[1.5, 13.2], [4.6, 13.0], [6.4, 13.0]]); seam([[4.6, 10.6], [4.6, 13.75]], 'rgba(24,28,32,0.8)', 3); seam([[3.1, 13.1], [3.1, 13.9]]); seam([[0.75, 5.2], [1.05, 7], [1.1, 16]]); seam([[0.4, 7], [0.4, 15.5]]); seam([[1.6, 9.2], [1.6, 13.9]]);
    seam([[0, 7.2], [1.5, 7.2]]); seam([[0, 9.7], [2.0, 9.7]]); seam([[0, 12.1], [1.5, 12.1]]); seam([[0, 14.4], [1.3, 14.4]]); seam([[1.4, 16.2], [3.4, 17.9]]);
    // Soot over the engines and round the gun in the nose, and the walkway on the root extensions.
    const g = c.createLinearGradient(0, y(14.6), 0, y(16.8)); g.addColorStop(0, 'rgba(38,34,30,0)'); g.addColorStop(1, 'rgba(38,34,30,0.5)'); c.fillStyle = g; c.fillRect(x(-1.35), y(14.6), x(1.35) - x(-1.35), y(16.8) - y(14.6));
    c.fillStyle = 'rgba(40,42,44,0.4)'; c.fillRect(x(-0.09), y(1.15), x(0.09) - x(-0.09), y(1.9) - y(1.15)); for (const m of [1, -1]) c.fillRect(x(m * 1.15) - 16, y(6.9), 32, y(9.2) - y(6.9));
    // The boundary layer slots over the intakes.
    for (const m of [1, -1]) { c.fillStyle = 'rgba(30,34,38,0.6)'; c.fillRect(x(m * 1.45) - 14, y(9.75), 28, 40); }
  }, [3.7, 12.2]);
  const wheel = (r: number, w: number, X: number, wx: number) => { const q = new THREE.CylinderGeometry(r, r, w, 16); q.rotateZ(Math.PI / 2); q.translate(wx, r - 2.3, X); return q; };
  const leg = (x0: number, y0: number, X0: number, x1: number, y1: number, X1: number, r: number) => { const a = new THREE.Vector3(x0, y0, X0), b = new THREE.Vector3(x1, y1, X1), g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (X0 + X1) / 2); return g; };
  const gear = merge([wheel(0.28, 0.16, 4.9, 0.2), wheel(0.28, 0.16, 4.9, -0.2), leg(0, -0.6, 5.1, 0, -2.02, 4.9, 0.09), leg(0, -1.5, 4.9, 0, -0.7, 6.1, 0.06), ...both(wheel(0.38, 0.28, 12, 1.62)), ...both(leg(1.05, -0.7, 11.5, 1.5, -1.92, 12, 0.1)), ...both(leg(1.0, -0.8, 12.6, 1.5, -1.7, 12.05, 0.06)), ...both(box(0.05, 0.6, 1.3, 1.05, -1.2, 11.4))], C);
  const hook = merge([leg(0, -0.55, 14, 0, -2.0, 17.1, 0.06), box(0.24, 0.1, 0.3, 0, -2.05, 17.15)], C);
  return {
    gear: [gear, hook, new THREE.MeshStandardNodeMaterial({ color: 0xb9bdbc, roughness: 0.6, metalness: 0.2 })],
    parts: [
      [merge([outward(body), outward(spine, 0, 0.45), ...both(outward(trunk, 1.1, -0.2)), ...both(lex), ...both(surface(inner, F)), ...both(surface(outer, F)), ...both(rail), ...both(outward(boom, 1.2, 0.05)), ...both(stab), ...framed(lid, F, [4.42], 0.15)], C), paint(map, 0.66, 0.15)],
      [merge(both(fin(tail, F)), C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#7a848b', 'SP'), roughness: 0.66, metalness: 0.15, side: THREE.DoubleSide })],
      [merge([outward(loft(lid, F, 24), 0, 0.6)], C), glass(0x33301f)],
      [merge([...both(outward(duct, 1.25, -0.4)), ...both(tube(0.45, 0.48, 0.5, 0.72, 0, 17.1, 18, true))], C), dark()],
      [merge([nozzle(0.59, 0.46, 16.5, 17.85, 0.72, 0), nozzle(0.59, 0.46, 16.5, 17.85, -0.72, 0)], C), metal(0x5f5a53)],
    ],
    nozzles: [{ at: [0.72, 0, 17.5 - C], r: 0.43 }, { at: [-0.72, 0, 17.5 - C], r: 0.43 }], tip: [6.55, 0.13, 13.2 - C], gun: [0, 0.3, 0.9 - C], wing: [1.7, 5.4],
  };
}

// ------------------------------------------------------------------ F-14D: 19.1 m long, 19.55 m span with the wings forward, 11.65 m swept

function f14(): Shape {
  const F: UvFrame = { length: 19.1, halfWidth: 9.9 }, C = 11;
  // Measured from a three-view drawing. A slim nose that flattens into the wide, thin deck between the engines.
  const body = loft([
    { X: 0, w: 0.03, y: -0.32, top: 0.03, bot: 0.03 }, { X: 0.8, w: 0.36, y: -0.3, top: 0.34, bot: 0.35 }, { X: 2.1, w: 0.64, y: -0.22, top: 0.58, bot: 0.62 }, { X: 3.5, w: 0.77, y: -0.12, top: 0.72, bot: 0.82, nb: 2.2 }, { X: 5.4, w: 0.84, y: 0, top: 0.82, bot: 0.9, nb: 2.4 },
    { X: 7.4, w: 0.94, y: 0.06, top: 0.78, bot: 0.76, nt: 2.1, nb: 2.8 }, { X: 9.4, w: 1.2, y: 0.1, top: 0.58, bot: 0.46, nt: 2.3, nb: 3.4 }, { X: 11.8, w: 1.4, y: 0.12, top: 0.42, bot: 0.34, nt: 2.8, nb: 4 }, { X: 14.6, w: 1.4, y: 0.1, top: 0.34, bot: 0.3, nt: 3, nb: 4 }, { X: 16.8, w: 1.15, y: 0.05, top: 0.24, bot: 0.24, nt: 3, nb: 3 }, { X: 17.9, w: 0.62, y: 0.02, top: 0.14, bot: 0.14, nt: 3, nb: 3 }, { X: 19.05, w: 0.36, y: 0.02, top: 0.06, bot: 0.06, nt: 3, nb: 3 },
  ], F, 36);
  // Square, raked intakes set well out from the body: the top lip two metres ahead of the bottom one.
  const rake = (g: THREE.BufferGeometry) => bend(g, (x, y, X) => [x, y, X + Math.max(0, 1 - (X - 6.3) / 3) * (0.2 - y) * 1.6]);
  const trunk = rake(loft([
    { X: 6.3, x: 1.24, w: 0.48, y: -0.5, top: 0.7, bot: 0.66, nt: 12, nb: 10 }, { X: 8.0, x: 1.36, w: 0.5, y: -0.48, top: 0.7, bot: 0.68, nt: 9, nb: 8 }, { X: 10.8, x: 1.54, w: 0.6, y: -0.36, top: 0.68, bot: 0.72, nt: 4, nb: 4 },
    { X: 13.6, x: 1.6, w: 0.68, y: -0.2, top: 0.66, bot: 0.7, nt: 2.5, nb: 2.6 }, { X: 16.1, x: 1.57, w: 0.68, y: -0.1, top: 0.66, bot: 0.66 }, { X: 17.2, x: 1.56, w: 0.63, y: -0.06, top: 0.61, bot: 0.61 },
  ], F, 32, { capFront: false }));
  const duct = rake(loft([{ X: 6.5, x: 1.25, w: 0.43, y: -0.5, top: 0.64, bot: 0.61, nt: 12, nb: 10 }, { X: 8.2, x: 1.4, w: 0.3, y: -0.46, top: 0.42, bot: 0.4 }], F, 24, { smooth: 0 }));
  // The fixed glove, and behind it the hump the wing slides under.
  const glove = foil(F, [[0.8, 0.24, 6.1, 14.8, 0.5], [1.7, 0.22, 6.6, 14.8, 0.46], [2.1, 0.21, 8.6, 14.4, 0.52], [2.6, 0.2, 9.42, 14.0, 0.56], [3.45, 0.19, 10.72, 12.9, 0.52]]);
  const hump = loft([{ X: 10.2, x: 2.1, w: 0.1, y: 0.28, top: 0.06, bot: 0.1 }, { X: 11.9, x: 2.02, w: 0.6, y: 0.24, top: 0.22, bot: 0.24, nt: 3 }, { X: 14.6, x: 1.98, w: 0.56, y: 0.18, top: 0.22, bot: 0.26, nt: 3 }, { X: 16.8, x: 1.94, w: 0.48, y: 0.06, top: 0.2, bot: 0.26, nt: 3 }, { X: 18.3, x: 1.9, w: 0.22, y: -0.04, top: 0.1, bot: 0.12 }], F, 22);
  const wing: [number, number, number, number, number][] = [[2.2, 0.2, 10.32, 13.86, 0.56], [9.4, 0.06, 12.66, 14.05, 0.18], [9.66, 0.06, 12.86, 14.06, 0.12], [9.77, 0.06, 13.2, 14.04, 0.04]];
  const stab = foil(F, [[1.9, -0.1, 14.6, 18.1, 0.3], [2.5, -0.12, 15.24, 18.4, 0.26], [4.9, -0.18, 17.76, 19.0, 0.13], [5.12, -0.19, 18.02, 18.6, 0.05]]);
  const tail: SurfaceDef = { rootLE: [1.6, 0.4, 15.0], tipLE: [1.84, 3.0, 17.75], tipTE: [1.84, 3.0, 18.75], rootTE: [1.6, 0.4, 18.1], thick: 0.2, tipThick: 0.08 };
  const ventral: SurfaceDef = { rootLE: [1.84, -0.66, 15.2], tipLE: [2.06, -1.26, 15.8], tipTE: [2.06, -1.26, 17.0], rootTE: [1.84, -0.66, 17.0], thick: 0.08 };
  // One long canopy over two seats.
  const lid: Section[] = [{ X: 3.5, w: 0.05, y: 0.46, top: 0.04, bot: 0.05 }, { X: 4.0, w: 0.36, y: 0.48, top: 0.42, bot: 0.2 }, { X: 4.8, w: 0.5, y: 0.52, top: 0.8, bot: 0.2 }, { X: 5.8, w: 0.53, y: 0.56, top: 0.88, bot: 0.2 }, { X: 7.0, w: 0.48, y: 0.6, top: 0.72, bot: 0.2 }, { X: 7.9, w: 0.34, y: 0.62, top: 0.46, bot: 0.2 }, { X: 8.5, w: 0.12, y: 0.62, top: 0.24, bot: 0.1 }];
  const pylon = surface({ rootLE: [2.72, 0.1, 9.7], tipLE: [2.98, -0.82, 9.9], tipTE: [2.98, -0.82, 11.9], rootTE: [2.72, 0.1, 12.1], thick: 0.16, side: true }, F);
  const map = skin(F, '#949da2', ({ poly, seam, c, x, y }) => {
    poly('#838d93', [[0, 1.8], [0.62, 2.4], [0.75, 6.2], [1.75, 6.6], [2.1, 8.6], [3.5, 10.7], [3.5, 12.9], [2.55, 14.2], [2.45, 18.2], [0, 19]]); poly('#7d878d', [[0, 0], [0.4, 0], [0.62, 1.9], [0, 1.9]]); poly('#33383b', [[0, 1.95], [0.26, 2.05], [0.34, 3.5], [0, 3.6]]);
    // Bare metal along the leading edges, and the dark strip that wears off where the wings slide in.
    poly('#a9afb1', [[3.5, 10.74], [9.45, 12.66], [9.45, 12.86], [3.5, 11.0]]); poly('#6e787e', [[2.9, 13.0], [4.7, 13.3], [4.7, 14.1], [2.9, 14.1]]);
    seam([[3.5, 11.3], [9.4, 13.1]]); seam([[3.0, 13.1], [9.6, 13.6]]); seam([[5.0, 11.4], [5.0, 14]]); seam([[7.3, 12.1], [7.3, 14]]); seam([[3.46, 10.8], [3.46, 12.8]], 'rgba(24,28,32,0.8)', 3); seam([[0.95, 6.6], [1.0, 17]]); seam([[1.7, 8.4], [1.7, 16.6]]);
    for (const X of [7.6, 9.6, 11.8, 14.2, 16.4]) seam([[0, X], [X < 9 ? 1.1 : 2.4, X]]); seam([[2.5, 17.3], [4.9, 18.5]]);
    const g = c.createLinearGradient(0, y(14.8), 0, y(17.4)); g.addColorStop(0, 'rgba(34,30,26,0)'); g.addColorStop(1, 'rgba(34,30,26,0.5)'); c.fillStyle = g; for (const m of [1, -1]) c.fillRect(x(m * 1.56) - 44, y(14.8), 88, y(17.4) - y(14.8));
    c.fillStyle = 'rgba(40,42,44,0.45)'; c.fillRect(x(-0.62) - 7, y(3.4), 14, y(5.2) - y(3.4));
  }, [6.6, 12.8]);
  const tailMap = canvasTexture(256, 256, (c) => { c.fillStyle = '#17191c'; c.fillRect(0, 0, 256, 256); weather(c, 256, 256, 0.4, 3); c.fillStyle = '#c99a2c'; c.fillRect(0, 214, 256, 20); c.fillStyle = 'rgba(226,228,226,0.9)'; c.font = '700 44px sans-serif'; c.fillText('AA', 70, 120); });
  const H: V = [2.72, 0.17, 11.7], [right, left] = both(foil(F, wing));
  const wheel = (r: number, w: number, X: number, wx: number) => { const q = new THREE.CylinderGeometry(r, r, w, 16); q.rotateZ(Math.PI / 2); q.translate(wx, r - 2.3, X); return q; };
  const leg = (x0: number, y0: number, X0: number, x1: number, y1: number, X1: number, r: number) => { const a = new THREE.Vector3(x0, y0, X0), b = new THREE.Vector3(x1, y1, X1), g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (X0 + X1) / 2); return g; };
  const gear = merge([wheel(0.28, 0.16, 5, 0.22), wheel(0.28, 0.16, 5, -0.22), leg(0, -0.7, 5.1, 0, -2.02, 5, 0.1), leg(0, -1.5, 5, 0, -0.7, 6.3, 0.06), ...both(wheel(0.46, 0.3, 12.2, 2.5)), ...both(leg(2.3, 0, 12.4, 2.35, -1.84, 12.2, 0.12)), ...both(leg(2.3, -1.4, 12.2, 1.9, -0.4, 10.6, 0.07))], C);
  const hook = merge([leg(0, -0.2, 15.6, 0, -2.0, 18.3, 0.06), box(0.24, 0.1, 0.3, 0, -2.05, 18.35)], C);
  return {
    swing: { geo: [right, left].map((g, i) => { g.translate(i ? H[0] : -H[0], -H[1], -H[2]); return g; }) as [THREE.BufferGeometry, THREE.BufferGeometry], mat: paint(map, 0.64, 0.15), hinge: [H[0], H[1], H[2] - C], angle: 0.84 },
    gear: [gear, hook, new THREE.MeshStandardNodeMaterial({ color: 0xd6d8d4, roughness: 0.6, metalness: 0.1 })],
    parts: [
      [merge([outward(body), ...both(outward(trunk, 1.55, -0.3)), ...both(glove), ...both(outward(hump, 2.0, 0.2)), ...both(stab), ...framed(lid, F, [4.72, 6.1], 0.1), ...both(surface(ventral, F)), ...both(pylon), ...both(tube(0.1, 0.12, 0.9, 0.14, -1.08, 3.1, 14))], C), paint(map, 0.64, 0.15)],
      [merge(both(fin(tail, F)), C), new THREE.MeshStandardNodeMaterial({ map: tailMap, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide })],
      [merge([outward(loft(lid, F, 26), 0, 0.6)], C), glass(0x2a2f2c)],
      [merge([...both(outward(duct, 1.3, -0.5)), ...both(tube(0.48, 0.52, 0.5, 1.56, -0.06, 17.7, 18, true)), ...both(tube(0.07, 0.07, 0.05, 0.14, -1.08, 2.63, 12))], C), dark()],
      [merge([nozzle(0.64, 0.5, 17.0, 18.6, 1.56, -0.06), nozzle(0.64, 0.5, 17.0, 18.6, -1.56, -0.06)], C), metal(0x57524b)],
    ],
    nozzles: [{ at: [1.56, -0.06, 18.2 - C], r: 0.47 }, { at: [-1.56, -0.06, 18.2 - C], r: 0.47 }], tip: [9.7, 0.06, 13.6 - C], gun: [-0.62, -0.1, 3.2 - C], wing: [2.6, 6.4],
  };
}

// ------------------------------------------------------------------ A-10C: 16.16 m long, 17.42 m span

function a10(): Shape {
  // Measured from a three-view drawing.
  const F: UvFrame = { length: 16.16, halfWidth: 8.9 }, C = 8.4;
  const body = loft([
    { X: 0.18, w: 0.12, y: -0.24, top: 0.12, bot: 0.14 }, { X: 0.32, w: 0.29, y: -0.23, top: 0.28, bot: 0.3 }, { X: 0.8, w: 0.48, y: -0.18, top: 0.46, bot: 0.46 }, { X: 1.7, w: 0.64, y: -0.08, top: 0.64, bot: 0.64, nb: 2.4 }, { X: 3.8, w: 0.66, y: 0, top: 0.72, bot: 0.74, nb: 2.6 }, { X: 7, w: 0.66, y: 0, top: 0.74, bot: 0.74, nb: 2.6 },
    { X: 10, w: 0.62, y: 0.06, top: 0.66, bot: 0.62 }, { X: 13, w: 0.42, y: 0.2, top: 0.44, bot: 0.4 }, { X: 15.6, w: 0.18, y: 0.32, top: 0.2, bot: 0.2 }, { X: 16.0, w: 0.05, y: 0.32, top: 0.05, bot: 0.05 },
  ], F, 28);
  const inner: SurfaceDef = { rootLE: [0.4, -0.3, 6.8], tipLE: [3.05, -0.3, 6.8], tipTE: [3.05, -0.3, 9.87], rootTE: [0.4, -0.3, 9.87], thick: 0.5, tipThick: 0.5 };
  // The outer panel ends in a broad tip that rolls over and droops, with a round front corner and a nearly square back one.
  const outer = wing([
    { x: 3.05, y: -0.3, le: 6.8, te: 9.87, th: 0.5 }, { x: 5.7, y: 0.02, le: 7.12, te: 9.71, th: 0.4 }, { x: 8.1, y: 0.31, le: 7.42, te: 9.57, th: 0.3 }, { x: 8.34, y: 0.325, le: 7.47, te: 9.55, th: 0.29 },
    { x: 8.52, y: 0.29, le: 7.55, te: 9.54, th: 0.27 }, { x: 8.65, y: 0.2, le: 7.67, te: 9.52, th: 0.24 }, { x: 8.73, y: 0.08, le: 7.83, te: 9.5, th: 0.19 }, { x: 8.765, y: -0.06, le: 8.03, te: 9.45, th: 0.13 }, { x: 8.77, y: -0.17, le: 8.3, te: 9.37, th: 0.05 },
  ], F);
  const pod = loft([{ X: 5.78, x: 2.78, w: 0.06, y: -0.5, top: 0.06, bot: 0.08 }, { X: 6.0, x: 2.78, w: 0.2, y: -0.5, top: 0.2, bot: 0.26 }, { X: 6.6, x: 2.78, w: 0.32, y: -0.5, top: 0.3, bot: 0.42 }, { X: 8.9, x: 2.78, w: 0.32, y: -0.5, top: 0.3, bot: 0.42 }, { X: 10.4, x: 2.78, w: 0.06, y: -0.42, top: 0.08, bot: 0.1 }], F, 18);
  const nacelle = loft([{ X: 9.55, x: 1.46, w: 0.67, y: 0.84, top: 0.67, bot: 0.67 }, { X: 9.95, x: 1.46, w: 0.76, y: 0.85, top: 0.76, bot: 0.76 }, { X: 11.6, x: 1.46, w: 0.74, y: 0.9, top: 0.74, bot: 0.74 }, { X: 12.9, x: 1.46, w: 0.57, y: 0.95, top: 0.57, bot: 0.57 }], F, 24, { capFront: false, capBack: false });
  const strut = [1, -1].map((m) => outward(loft([{ X: 9.9, x: m * 0.62, w: 0.3, y: 0.6, top: 0.1, bot: 0.2 }, { X: 10.8, x: m * 0.62, w: 0.55, y: 0.6, top: 0.26, bot: 0.4 }, { X: 12.4, x: m * 0.62, w: 0.5, y: 0.6, top: 0.24, bot: 0.4 }, { X: 13.6, x: m * 0.4, w: 0.1, y: 0.56, top: 0.06, bot: 0.1 }], F, 16), m * 0.62, 0.6));
  const stab: SurfaceDef = { rootLE: [0.1, 0.3, 13.95], tipLE: [2.94, 0.3, 14.05], tipTE: [2.94, 0.3, 15.85], rootTE: [0.1, 0.3, 15.9], thick: 0.24, tipThick: 0.2 };
  const tail: SurfaceDef = { rootLE: [2.96, -0.75, 13.85], tipLE: [2.96, 2.15, 14.2], tipTE: [2.96, 2.15, 15.4], rootTE: [2.96, -0.6, 15.95], thick: 0.18, tipThick: 0.12 };
  const lid: Section[] = [{ X: 1.55, w: 0.06, y: 0.5, top: 0.04, bot: 0.05 }, { X: 2.0, w: 0.36, y: 0.52, top: 0.4, bot: 0.2 }, { X: 2.7, w: 0.47, y: 0.54, top: 0.78, bot: 0.2 }, { X: 3.4, w: 0.47, y: 0.56, top: 0.8, bot: 0.2 }, { X: 4.2, w: 0.4, y: 0.6, top: 0.5, bot: 0.2 }, { X: 4.85, w: 0.26, y: 0.62, top: 0.2, bot: 0.1 }];
  const barrels = Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * 6.283; return tube(0.05, 0.05, 1.1, -0.1 + Math.cos(a) * 0.12, -0.5 + Math.sin(a) * 0.12, 0.45, 8); });
  const map = skin(F, '#7d868a', ({ poly, seam }) => {
    poly('#5b646a', [[0, 0], [0.8, 0], [0.72, 6], [2.2, 6.6], [3.2, 8.4], [2.2, 10.1], [0.8, 10.3], [0.8, 12.8], [0.2, 16.1], [0, 16.1]]);
    poly('#646d72', [[5.4, 6.9], [8.8, 7.3], [8.8, 9.6], [6.3, 9.9]]);
    seam([[0.7, 9.1], [8.5, 9.0]]); seam([[3.05, 6.8], [3.05, 9.9]]); seam([[5.6, 7.05], [5.6, 9.7]]); seam([[5.8, 9.05], [5.8, 9.7]]); seam([[0.7, 7.4], [8.5, 7.9]]); seam([[0.4, 4.6], [0.4, 13]]); seam([[0, 5.2], [0.7, 5.2]]); seam([[0, 10.4], [0.7, 10.4]]); seam([[0.2, 15.2], [2.9, 15.2]]);
  }, [6.4, 8.45]);
  return {
    parts: [
      [merge([outward(body), ...both(surface(inner, F)), ...both(outer), ...both(outward(pod, 2.78, -0.5)), ...both(outward(nacelle, 1.46, 0.89)), ...strut, ...both(surface(stab, F)), ...framed(lid, F, [2.6], 0.1)], C), paint(map, 0.72, 0.12)],
      [merge(both(fin(tail, F)), C), new THREE.MeshStandardNodeMaterial({ map: finPaint('#6a7378', 'FT'), roughness: 0.7, metalness: 0.12, side: THREE.DoubleSide })],
      [merge([outward(loft(lid, F, 24), 0, 0.6)], C), glass(0x20282c)],
      [merge([...barrels, ...both(tube(0.63, 0.56, 0.3, 1.46, 0.85, 9.95, 22)), ...both(tube(0.4, 0.44, 0.4, 1.46, 0.95, 12.8, 18))], C), dark()],
      [merge([...both(tube(0.57, 0.46, 0.55, 1.46, 0.95, 13.0, 22, true)), ...both(tube(0.05, 0.3, 0.5, 1.46, 0.85, 9.75, 14))], C), metal(0x6a655c, 0.5, 0.7)],
    ],
    nozzles: [{ at: [1.46, 0.95, 13.2 - C], r: 0.42 }, { at: [-1.46, 0.95, 13.2 - C], r: 0.42 }], tip: [8.74, 0.05, 9.0 - C], gun: [-0.1, -0.5, -0.2 - C], wing: [1.4, 6],
  };
}

// ------------------------------------------------------------------ what hangs where

type Hang = [kind: string, x: number, y: number, z: number];
const pair = (k: string, x: number, y: number, z: number): Hang[] => [[k, -x, y, z], [k, x, y, z]];
/** Up to four small bombs on one rack, under each wing. */
const rack = (x: number, y: number, z: number, kind = 'gbu39', n = 4): Hang[] => [-1, 1].flatMap((s): Hang[] => ([[kind, s * x - 0.17, y, z - 0.95], [kind, s * x + 0.17, y, z - 0.95], [kind, s * x - 0.17, y, z + 0.95], [kind, s * x + 0.17, y, z + 0.95]] as Hang[]).slice(0, n));
/** Two missiles side by side on one pylon, under each wing. */
const twin = (k: string, x: number, y: number, z: number): Hang[] => [...pair(k, x - 0.2, y, z), ...pair(k, x + 0.2, y, z)];
const [, IN, , MID, , OUT] = F35_PYLONS;

/** Per jet and load, what hangs outside for each mix. What is not listed here is inside a bay. */
const HANGS: Record<JetId, Record<string, Partial<Record<Mix, Hang[]>>>> = {
  f35a: {
    strike: {},
    precision: { air: pair('aim9x', ...OUT) },
    beast: {
      air: [...twin('aim120', ...IN), ...twin('aim120', ...MID), ...pair('aim9x', ...OUT)],
      even: [...pair('gbu31', ...IN), ...twin('aim120', ...MID), ...pair('aim9x', ...OUT)],
      ground: [...pair('gbu31', ...IN), ...pair('gbu31', ...MID), ...pair('aim9x', ...OUT)],
    },
  },
  f16v: {
    weasel: {
      air: [...pair('aim120', 4.72, 0.04, 1.75), ...pair('aim120', 4.05, -0.3, 2.2), ['agm88', -3.1, -0.5, 1.8], ['gbu31', 3.1, -0.58, 1.7]],
      even: [...pair('aim120', 4.72, 0.04, 1.75), ['aim120', 4.05, -0.3, 2.2], ['agm88', -3.1, -0.5, 1.8], ...pair('gbu31', 1.95, -0.62, 1.4)],
      ground: [...pair('aim120', 4.72, 0.04, 1.75), ...pair('agm88', 3.1, -0.5, 1.8), ...pair('gbu31', 1.95, -0.62, 1.4)],
    },
    precision: {
      air: [...pair('aim120', 4.72, 0.04, 1.75), ...pair('aim120', 4.05, -0.3, 2.2), ...rack(2.3, -0.5, 1.6, 'gbu39', 2)],
      even: [...pair('aim120', 4.72, 0.04, 1.75), ['aim120', 4.05, -0.3, 2.2], ...rack(2.3, -0.5, 1.6, 'gbu39', 3)],
      ground: [...pair('aim120', 4.72, 0.04, 1.75), ...rack(2.3, -0.5, 1.6)],
    },
    beast: {
      air: [...pair('aim120', 4.72, 0.04, 1.75), ...pair('aim9x', 4.05, -0.3, 2.2), ...pair('aim120', 3.1, -0.45, 1.9), ...rack(1.95, -0.6, 1.3, 'gbu39', 2)],
      even: [...pair('aim120', 4.72, 0.04, 1.75), ...pair('aim9x', 4.05, -0.3, 2.2), ['aim120', 3.1, -0.45, 1.9], ['agm88', -3.1, -0.5, 1.8], ...rack(1.95, -0.6, 1.3)],
      ground: [...pair('aim120', 4.72, 0.04, 1.75), ...pair('aim9x', 4.05, -0.3, 2.2), ...pair('agm88', 3.1, -0.5, 1.8), ...rack(1.95, -0.6, 1.3)],
    },
  },
  f15ex: {
    escort: {
      air: [...pair('aim120', 2.2, -0.62, -1.5), ...pair('aim120', 2.15, -0.62, 2.4), ...pair('aim120', 5.35, -0.12, 3.3), ...pair('aim9x', 3.75, -0.25, 2.3), ...pair('gbu31', 3.35, -0.85, 2.3)],
      even: [...pair('aim120', 3.0, -0.25, 2.1), ...pair('aim120', 5.35, -0.12, 3.3), ...pair('aim9x', 3.75, -0.25, 2.3), ...pair('gbu31', 3.35, -0.9, 2.3), ...pair('gbu31', 2.2, -0.85, 0.3)],
      ground: [...pair('aim120', 5.35, -0.12, 3.3), ...pair('aim9x', 3.75, -0.25, 2.3), ...pair('gbu31', 3.35, -0.9, 2.3), ...pair('gbu31', 2.2, -0.85, -1.4), ...pair('gbu31', 2.15, -0.85, 2.5)],
    },
    strike: {
      air: [...pair('aim120', 3.02, -0.25, 2.1), ...pair('aim120', 3.72, -0.25, 2.3), ...pair('aim120', 5.35, -0.12, 3.3), ...pair('gbu31', 3.36, -0.9, 2.3), ['gbu31', 2.2, -0.85, 0.3]],
      even: [...pair('aim120', 3.02, -0.25, 2.1), ...pair('aim120', 3.72, -0.25, 2.3), ...pair('gbu31', 3.36, -0.9, 2.3), ...pair('gbu31', 2.2, -0.85, 0.3)],
      ground: [...pair('aim120', 3.8, -0.25, 2.3), ...rack(3.36, -0.9, 2.3), ...pair('gbu31', 2.2, -0.85, 0.3)],
    },
    beast: {
      air: [...pair('aim120', 2.2, -0.62, -1.5), ...pair('aim120', 2.15, -0.62, 2.4), ...pair('aim120', 3.0, -0.25, 2.1), ...pair('aim120', 3.74, -0.25, 2.3), ...pair('aim120', 5.05, -0.14, 3.1), ...pair('aim120', 5.6, -0.1, 3.5), ...pair('aim9x', 4.5, -0.2, 2.8), ...pair('aim9x', 6.1, 0.05, 3.9), ...pair('gbu31', 3.36, -0.95, 2.3)],
      even: [...pair('aim120', 3.0, -0.25, 2.1), ...pair('aim120', 3.74, -0.25, 2.3), ...pair('aim120', 5.05, -0.14, 3.1), ...pair('aim120', 5.6, -0.1, 3.5), ...pair('aim9x', 4.5, -0.2, 2.8), ...pair('aim9x', 6.1, 0.05, 3.9), ...pair('gbu31', 3.36, -0.95, 2.3), ...pair('gbu31', 2.2, -0.85, -1.4), ...pair('gbu31', 2.15, -0.85, 2.5)],
      ground: [...pair('aim120', 3.8, -0.25, 2.3), ...pair('aim120', 5.35, -0.12, 3.3), ...pair('aim9x', 6.1, 0.05, 3.9), ...rack(3.36, -0.95, 2.3), ...pair('gbu31', 2.2, -0.85, -1.4), ...pair('gbu31', 2.15, -0.85, 2.5)],
    },
  },
  // Wingtips, the two cheeks of the fuselage, and three pylons under each wing. With mostly bombs aboard, the left cheek stays free for a pod.
  fa18e: {
    multi: {
      air: [...pair('aim120', 1.5, -0.92, 0.6), ...pair('aim120', 4.95, -0.3, 1.9), ...pair('aim9x', 6.62, 0.13, 1.7), ...pair('gbu31', 2.75, -0.62, 1.3)],
      even: [...pair('aim120', 1.5, -0.92, 0.6), ...pair('aim9x', 6.62, 0.13, 1.7), ...pair('gbu31', 2.75, -0.62, 1.3), ...pair('gbu31', 3.75, -0.58, 1.6)],
      ground: [['aim120', 1.5, -0.92, 0.6], ...pair('aim9x', 6.62, 0.13, 1.7), ...pair('gbu31', 2.75, -0.62, 1.3), ...pair('gbu31', 3.75, -0.58, 1.6), ...pair('agm65', 4.95, -0.45, 1.8)],
    },
    precision: {
      air: [...pair('aim120', 1.5, -0.92, 0.6), ...pair('aim120', 4.95, -0.3, 1.9), ...pair('aim9x', 6.62, 0.13, 1.7), ...rack(3.3, -0.5, 1.6, 'gbu53', 2)],
      even: [...pair('aim120', 1.5, -0.92, 0.6), ...pair('aim9x', 6.62, 0.13, 1.7), ...rack(3.3, -0.5, 1.6, 'gbu53')],
      ground: [['aim120', 1.5, -0.92, 0.6], ...pair('aim9x', 6.62, 0.13, 1.7), ...rack(2.75, -0.55, 1.4, 'gbu53'), ...rack(4.95, -0.45, 1.8, 'gbu53', 2)],
    },
    beast: {
      air: [...pair('aim120', 1.5, -0.92, 0.6), ...twin('aim120', 3.7, -0.5, 1.6), ...twin('aim120', 4.95, -0.42, 1.9), ...pair('aim9x', 6.62, 0.13, 1.7), ...pair('gbu31', 2.4, -0.66, 1.1)],
      even: [...pair('aim120', 1.5, -0.92, 0.6), ...twin('aim120', 4.95, -0.42, 1.9), ...pair('aim9x', 6.62, 0.13, 1.7), ...pair('gbu31', 2.4, -0.66, 1.1), ...rack(3.6, -0.5, 1.6, 'gbu53', 2)],
      ground: [...pair('aim120', 1.5, -0.92, 0.6), ...pair('aim9x', 6.62, 0.13, 1.7), ...pair('gbu31', 2.4, -0.66, 1.1), ...rack(3.6, -0.5, 1.6, 'gbu53'), ...pair('agm88', 4.95, -0.42, 1.9)],
    },
  },
  // Four stations in the tunnel between the engines, and on each wing root a pylon with a rail on its shoulder. Nothing hangs under the moving wings.
  f14d: {
    fleet: {
      air: [...pair('aim54', 0.42, -0.6, -1.95), ...pair('gbu31', 0.42, -0.62, 2.2), ...pair('aim7', 2.98, -1.02, -0.5), ...pair('aim9m', 3.36, -0.52, -0.7)],
      even: [...pair('gbu31', 0.42, -0.62, -1.9), ...pair('gbu12', 0.42, -0.56, 2.2), ...pair('aim7', 2.98, -1.02, -0.5), ...pair('aim9m', 3.36, -0.52, -0.7)],
    },
    precision: {
      air: [...pair('gbu24', 0.46, -0.64, -1.8), ...pair('gbu12', 0.42, -0.56, 2.2), ...pair('aim54', 2.98, -1.08, -0.4), ...pair('aim9m', 3.36, -0.52, -0.7)],
      even: [...pair('gbu24', 0.46, -0.64, -1.8), ...pair('gbu12', 0.26, -0.58, 2.2), ...pair('gbu12', 0.72, -0.58, 2.2), ...pair('aim7', 2.98, -1.02, -0.5), ...pair('aim9m', 3.36, -0.52, -0.7)],
    },
    beast: {
      air: [...pair('aim54', 0.42, -0.6, -1.95), ...pair('aim54', 0.42, -0.6, 2.25), ...pair('aim54', 2.98, -1.08, -0.4), ...pair('aim9m', 3.36, -0.52, -0.7)],
      even: [...pair('gbu31', 0.42, -0.62, -1.9), ...pair('gbu12', 0.18, -0.74, 2.2), ...pair('gbu12', 0.5, -0.52, 2.2), ...pair('gbu12', 0.82, -0.74, 2.2), ...pair('aim54', 2.98, -1.08, -0.4), ...pair('aim9m', 3.36, -0.52, -0.7)],
      ground: [...pair('gbu12', 0.26, -0.58, -1.7), ...pair('gbu12', 0.72, -0.58, -1.7), ...pair('gbu12', 0.18, -0.74, 2.2), ...pair('gbu12', 0.5, -0.52, 2.2), ...pair('gbu12', 0.82, -0.74, 2.2), ...pair('aim7', 2.98, -1.02, -0.5), ...pair('aim9m', 3.36, -0.52, -0.7)],
    },
  },
  a10c: {
    tank: {
      even: [...twin('aim9m', 7.0, -0.2, 0.1), ...pair('agm65', 4.7, -0.65, 0), ...pair('gbu31', 1.75, -0.95, 0)],
      ground: [...pair('aim9m', 7.1, -0.2, 0.1), ...pair('agm65', 4.45, -0.68, 0), ...pair('agm65', 4.95, -0.62, 0), ...pair('gbu31', 1.75, -0.95, 0)],
    },
    precision: {
      even: [...twin('aim9m', 7.0, -0.2, 0.1), ...rack(4.4, -0.7, 0, 'gbu39', 2)],
      ground: [...pair('aim9m', 7.1, -0.2, 0.1), ...rack(4.4, -0.7, 0)],
    },
    beast: {
      even: [...twin('aim9m', 7.0, -0.2, 0.1), ...pair('agm65', 5.65, -0.55, 0), ...pair('agm65', 6.1, -0.5, 0), ...rack(4.2, -0.72, 0, 'gbu39', 2), ...pair('gbu31', 1.75, -0.95, 0)],
      ground: [...pair('aim9m', 7.1, -0.2, 0.1), ...pair('agm65', 5.65, -0.55, 0), ...pair('agm65', 6.1, -0.5, 0), ...pair('agm65', 5.88, -0.88, 0), ...rack(4.2, -0.72, 0), ...pair('gbu31', 1.75, -0.95, 0)],
    },
  },
};
/** What hangs outside, to check against the numbers in the data. */
export const hangs = (id: JetId, load: string, mix: Mix) => HANGS[id][load]?.[mix] ?? [];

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
/** LAU-131: a tube of seven rockets on its pylon, for arcade mode. */
function rocketPod(): THREE.Group {
  const g = new THREE.Group(), holes = Array.from({ length: 7 }, (_, i) => { const a = (i / 6) * 6.283; return tube(0.034, 0.034, 0.06, i < 6 ? Math.cos(a) * 0.085 : 0, i < 6 ? Math.sin(a) * 0.085 : 0, -0.86, 8); });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const q = new THREE.Mesh(geo, m); q.castShadow = true; g.add(q); };
  add(merge([tube(0.15, 0.15, 1.65, 0, 0, 0, 16), tube(0.15, 0.1, 0.25, 0, 0, 0.95, 16), box(0.09, 0.36, 0.95, 0, 0.3, 0)]), podPaint(0x6f7a6c)); add(merge(holes), dark()); return g;
}
const PODS: Partial<Record<JetId, [number, number, number]>> = { f16v: [3.62, -0.6, 1.8], f15ex: [4.55, -0.66, 2.8], fa18e: [4.3, -0.62, 1.9], f14d: [1.46, -1.02, 2.5], a10c: [3.1, -0.92, 0] };
/** What each extra looks like on each jet, and where it hangs. The rest is out of sight inside. */
const FITTED: Record<JetId, Partial<Record<ExtraId, [() => THREE.Group, number, number, number]>>> = {
  f35a: {},
  f16v: { sniper: [sniperPod, 0.8, -1.16, -1.6], ewpod: [jammerPod, 0, -1.38, 0.6] },
  f15ex: { sniper: [sniperPod, 1.15, -1.06, -2.0], legion: [legionPod, -1.15, -1.1, -2.0], tanks: [() => dropTank(6.7, 0.42, 0x5a6166), 0, -1.2, 0.8] },
  fa18e: { sniper: [sniperPod, -1.42, -1.14, 0.1], tanks: [() => dropTank(5.7, 0.38, 0x868f95), 0, -1.35, 0.4] },
  f14d: { sniper: [sniperPod, 2.42, -1.42, -0.9], tanks: [() => { const g = new THREE.Group(); for (const s of [-1, 1]) { const t = dropTank(5.3, 0.33, 0x8d959a); t.position.x = s * 1.62; g.add(t); } return g; }, 0, -1.62, -1.2] },
  a10c: { sniper: [sniperPod, 3.55, -0.98, -0.5], ewpod: [jammerPod, -3.55, -1.0, -0.3], tanks: [() => dropTank(6.9, 0.43, 0x7d868a), 0, -1.5, 0.2] },
};

const MAKERS: Partial<Record<JetId, () => Shape>> = { f16v: f16, f15ex: f15, fa18e: f18, f14d: f14, a10c: a10 };

/** Half the thickness of the fat ones; the rest are slim missiles. */
const THICK: Record<string, number> = { gbu31: 0.23, gbu24: 0.23, mk82: 0.14, gbu12: 0.14, agm65: 0.15, agm88: 0.13, aim54: 0.19 };
/** Nothing hangs in thin air: measure how far the wing is above each weapon and fill the gap with a pylon. Neighbours share one, with a rack across. */
function pylons(jet: PlayerJet, skins: THREE.Object3D[], tops: [number, number, number][]): void {
  const ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0), parts: THREE.BufferGeometry[] = [], groups: (typeof tops)[] = [];
  for (const t of tops) { const g = groups.find(([q]) => Math.abs(q[0] - t[0]) < 0.6 && Math.abs(q[2] - t[2]) < 2); if (g) g.push(t); else groups.push([t]); }
  jet.root.updateMatrixWorld(true);
  for (const g of groups) {
    const y = Math.max(...g.map((t) => t[1])), xs = g.map((t) => t[0]), lo = Math.min(...xs), hi = Math.max(...xs), x = (lo + hi) / 2, z = g.reduce((a, t) => a + t[2], 0) / g.length;
    ray.set(new THREE.Vector3(x, y - 0.1, z), up); const gap = (ray.intersectObjects(skins, false)[0]?.distance ?? 9) - 0.1; if (gap < 0.03 || gap > 1.2) continue;
    parts.push(slab([[z - 0.72, y - 0.02], [z - 0.42, y + gap + 0.04], [z + 0.78, y + gap + 0.04], [z + 0.6, y - 0.02]], 0.05, x));
    if (hi - lo > 0.12) parts.push(box(hi - lo + 0.1, 0.08, 1.1, x, y + 0.02, z));
    for (const t of g) if (y - t[1] > 0.06) parts.push(box(0.08, y - t[1] + 0.02, 0.8, t[0], (y + t[1]) / 2, t[2]));
  }
  if (parts.length) { const q = new THREE.Mesh(merge(parts), podPaint(0x737b80)); q.castShadow = q.receiveShadow = true; jet.root.add(q); }
}

export function makePlayerJet(id: JetId, { id: load, mix }: Pick<Loadout, 'id' | 'mix'>, extras: ExtraId[] = [], rockets = false): PlayerJet {
  let jet: PlayerJet;
  if (id === 'f35a') {
    const m = makeF35();
    jet = { root: m.root, setSweep() {}, nozzles: [{ at: [0, 0.02, F35_NOZZLE + 0.1], r: 0.5 }], tip: F35_TIP, gun: [-1.2, 0.6, -2.4], wing: [1.4, 3.4], setBay: m.setBay, setBurner: m.setBurner, setOut() {}, setGear() {}, hung: [] };
  } else {
    if (!cache.has(id)) cache.set(id, fine(MAKERS[id]!));
    const s = cache.get(id)!, root = new THREE.Group();
    for (const [g, m] of s.parts) { const q = new THREE.Mesh(g, m); q.castShadow = true; q.receiveShadow = true; root.add(q); }
    const hot = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const discs = s.nozzles.map((n) => { const q = new THREE.Mesh(new THREE.CircleGeometry(n.r * 0.92, 20), hot); q.position.set(n.at[0], n.at[1], n.at[2] - 0.28); root.add(q); return q; });
    const cool = id === 'a10c' ? 0.25 : 1, W = s.swing, tip: V = [...s.tip];
    const wings = W?.geo.map((g, i) => { const q = new THREE.Mesh(g, W.mat); q.castShadow = q.receiveShadow = true; q.position.set(i ? -W.hinge[0] : W.hinge[0], W.hinge[1], W.hinge[2]); root.add(q); return q; });
    const legs = s.gear?.slice(0, 2).map((g) => { const q = new THREE.Mesh(g as THREE.BufferGeometry, s.gear![2]); q.castShadow = true; q.visible = false; root.add(q); return q; });
    jet = {
      // The wing tips move along, so the vapour still starts in the right place.
      setSweep(k) { if (!wings) return; const a = k * W!.angle, c = Math.cos(a), n = Math.sin(a), x = s.tip[0] - W!.hinge[0], z = s.tip[2] - W!.hinge[2]; wings[0].rotation.y = -a; wings[1].rotation.y = a; tip[0] = W!.hinge[0] + x * c - z * n; tip[2] = W!.hinge[2] + x * n + z * c; },
      root, nozzles: s.nozzles, tip, gun: s.gun, wing: s.wing, hung: [], setBay() {}, setOut(k) { discs.forEach((q, i) => { q.visible = i !== k; }); },
      // The wheels fold up into the belly.
      setGear(down, hook) { if (!legs) return; legs[0].visible = down > 0.02; legs[0].scale.y = down; legs[1].visible = hook; },
      setBurner(v, t) { const f = 0.92 + 0.08 * Math.sin(t * 90); hot.opacity = (0.3 + 0.65 * v) * f * cool; hot.color.setRGB(1.2 + v * 3, 0.42 + v * 1.7, 0.14 + v); },
    };
  }
  const skins = [...jet.root.children], tops: [number, number, number][] = [];
  for (const k of extras) { const f = FITTED[id][k]; if (f) { const g = f[0](); g.position.set(f[1], f[2], f[3]); jet.root.add(g); if (k !== 'tanks') tops.push([f[1], f[2] + 0.42, f[3]]); } }
  const pod = rockets && PODS[id]; if (pod) for (const s of [-1, 1]) { const g = rocketPod(); g.position.set(s * pod[0], pod[1], pod[2]); jet.root.add(g); tops.push([s * pod[0], pod[1] + 0.48, pod[2]]); }
  for (const [kind, x, y, z] of hangs(id, load, mix)) {
    const m = makeMunition(kind); m.position.set(x, y, z);
    // The Tomcat has its own pylons on the fixed part of the wing.
    jet.root.add(m); jet.hung.push({ kind, mesh: m }); if (id !== 'f14d') tops.push([x, y + (THICK[kind] ?? 0.08), z]);
  }
  pylons(jet, skins, tops);
  return jet;
}

/** A Super Hornet as it stands on the carrier: wheels down, wings folded, nothing under them. */
export function makeParkedHornet(): THREE.Group {
  if (!cache.has('parked')) cache.set('parked', coarse(() => f18(true)));
  const s = cache.get('parked')!, g = new THREE.Group();
  for (const [geo, m] of [...s.parts, [s.gear![0], s.gear![2]] as [THREE.BufferGeometry, THREE.Material]]) { const q = new THREE.Mesh(geo, m); q.castShadow = q.receiveShadow = true; g.add(q); }
  return g;
}
