import * as THREE from 'three/webgpu';
import { both, canvasTexture, fine, hoop, loft, merge, outward, surface, tube, weather, wing, type Cut, type Section, type SurfaceDef, type UvFrame } from './kit.ts';

/**
 * F-35A Lightning II, laid out from its published dimensions:
 * 15.7 m long, 10.7 m span, 42.7 m² wing, 6.9 m tailplane span. The places of
 * the wing, fins, intakes and canopy are measured from a three-view drawing.
 */
const LEN = 15.7, F: UvFrame = { length: LEN, halfWidth: 5.6 };
const CENTRE = 8.6;

/** The wing flows out of the shoulder in one curve; the body is widest just behind the intakes. */
const WING: Cut[] = [{ x: 1.3, y: 0.02, le: 5.9, te: 12.55, th: 0.5 }, { x: 1.72, y: 0.02, le: 6.75, te: 12.44, th: 0.46 }, { x: 1.9, y: 0.01, le: 7.4, te: 12.4, th: 0.44 }, { x: 2.08, y: 0, le: 7.8, te: 12.35, th: 0.42 }, { x: 2.35, y: 0, le: 8.06, te: 12.28, th: 0.4 }, { x: 5.28, y: -0.04, le: 9.97, te: 11.52, th: 0.14 }, { x: 5.34, y: -0.04, le: 10.05, te: 11.48, th: 0.04 }];
const STAB: Cut[] = [{ x: 1.0, y: -0.04, le: 12.4, te: 15.68, th: 0.28 }, { x: 3.4, y: -0.08, le: 14.02, te: 15.08, th: 0.1 }, { x: 3.45, y: -0.08, le: 14.08, te: 15.04, th: 0.04 }];
const FIN: SurfaceDef = { rootLE: [1.38, 0.2, 11.35], tipLE: [2.24, 2.36, 13.52], tipTE: [2.24, 2.36, 14.9], rootTE: [1.38, 0.2, 13.95], thick: 0.2, tipThick: 0.07, side: true };

/** The canopy: short, wide and all one piece, hinged at the front. */
const LID: Section[] = [{ X: 1.8, w: 0.04, y: 0.24, top: 0.03, bot: 0.05 }, { X: 2.2, w: 0.36, y: 0.26, top: 0.34, bot: 0.2 }, { X: 2.8, w: 0.52, y: 0.32, top: 0.62, bot: 0.2 }, { X: 3.4, w: 0.56, y: 0.38, top: 0.7, bot: 0.2 }, { X: 4.0, w: 0.5, y: 0.44, top: 0.6, bot: 0.2 }, { X: 4.6, w: 0.3, y: 0.5, top: 0.43, bot: 0.1 }];

let cache: { geo: Record<string, THREE.BufferGeometry>; mat: Record<string, THREE.Material> } | null = null;

function build() {
  // Forward fuselage with its sharp shoulder line, deep and boxy over the weapon bays.
  const body = loft([
    { X: 0.0, w: 0.015, y: -0.3, top: 0.015, bot: 0.015, nt: 1.7, nb: 1.8 },
    { X: 0.35, w: 0.2, y: -0.3, top: 0.16, bot: 0.14, nt: 1.7, nb: 1.8 },
    { X: 1.0, w: 0.43, y: -0.28, top: 0.36, bot: 0.3, nt: 1.7, nb: 1.8 },
    { X: 1.9, w: 0.61, y: -0.24, top: 0.57, bot: 0.44, nt: 1.7, nb: 1.9 },
    { X: 3.0, w: 0.76, y: -0.2, top: 0.7, bot: 0.58, nt: 1.7, nb: 2.1 },
    { X: 4.2, w: 0.94, y: -0.17, top: 0.8, bot: 0.74, nt: 1.7, nb: 2.4 },
    { X: 5.6, w: 1.18, y: -0.14, top: 0.84, bot: 0.9, nt: 1.8, nb: 3.0 },
    { X: 7.0, w: 1.36, y: -0.12, top: 0.84, bot: 0.98, nt: 1.9, nb: 3.6 },
    { X: 9.0, w: 1.42, y: -0.1, top: 0.82, bot: 0.98, nt: 2.0, nb: 3.6 },
    { X: 10.8, w: 1.32, y: -0.06, top: 0.78, bot: 0.9, nt: 2.0, nb: 2.8 },
    { X: 12.2, w: 1.1, y: 0, top: 0.72, bot: 0.78, nt: 2.0, nb: 2.2 },
    { X: 13.3, w: 0.76, y: 0.02, top: 0.71, bot: 0.71, nt: 2.0, nb: 2.0 },
  ], F, 40, { smooth: 5 });

  // Raised spine behind the cockpit, fading out ahead of the engine.
  const spine = loft([
    { X: 4.0, w: 0.44, y: 0.42, top: 0.5, bot: 0.3, nt: 2.0 },
    { X: 4.7, w: 0.56, y: 0.43, top: 0.55, bot: 0.3, nt: 2.0 },
    { X: 6.4, w: 0.7, y: 0.42, top: 0.52, bot: 0.3, nt: 2.0 },
    { X: 8.2, w: 0.78, y: 0.38, top: 0.48, bot: 0.3, nt: 2.0 },
    { X: 10.4, w: 0.78, y: 0.32, top: 0.46, bot: 0.3, nt: 2.0 },
    { X: 12.6, w: 0.68, y: 0.24, top: 0.46, bot: 0.3, nt: 2.0 },
  ], F, 28);

  // Broad shoulders: the intakes start beside the canopy, sloping in above and square below.
  const trunk = loft([
    { X: 4.45, x: 1.2, w: 0.44, y: -0.2, top: 0.4, bot: 0.74, nt: 1.7, nb: 5 },
    { X: 5.3, x: 1.22, w: 0.52, y: -0.2, top: 0.5, bot: 0.8, nt: 1.6, nb: 4.4 },
    { X: 6.6, x: 1.22, w: 0.6, y: -0.18, top: 0.56, bot: 0.84, nt: 1.6, nb: 3.8 },
    { X: 8.6, x: 1.2, w: 0.64, y: -0.18, top: 0.6, bot: 0.82, nt: 1.8, nb: 3.2 },
    { X: 10.8, x: 1.15, w: 0.62, y: -0.12, top: 0.52, bot: 0.74, nt: 1.9, nb: 2.8 },
    { X: 12.6, x: 1.12, w: 0.52, y: -0.06, top: 0.4, bot: 0.54, nt: 2.2, nb: 2.6 },
    { X: 13.8, x: 1.12, w: 0.3, y: -0.05, top: 0.2, bot: 0.24, nt: 2.4, nb: 2.6 },
  ], F, 30, { capFront: false });
  rake(trunk, 4.45, 6.4);
  // The F-35A alone carries the gun in a blister over the left intake.
  const blister = loft([
    { X: 5.4, x: -1.4, w: 0.04, y: 0.16, top: 0.05, bot: 0.05 },
    { X: 6.0, x: -1.4, w: 0.2, y: 0.18, top: 0.2, bot: 0.1 },
    { X: 7.2, x: -1.36, w: 0.23, y: 0.22, top: 0.24, bot: 0.1 },
    { X: 9.0, x: -1.26, w: 0.05, y: 0.26, top: 0.1, bot: 0.05 },
  ], F, 14);

  // Tail booms that carry the fins and tailplanes past the nozzle.
  const boom = loft([
    { X: 11.0, x: 1.18, w: 0.5, y: -0.04, top: 0.36, bot: 0.5, nt: 2.4, nb: 2.8 },
    { X: 12.8, x: 1.18, w: 0.44, y: -0.04, top: 0.34, bot: 0.42, nt: 2.6, nb: 2.8 },
    { X: 14.4, x: 1.12, w: 0.3, y: -0.05, top: 0.2, bot: 0.24, nt: 2.4, nb: 2.6 },
    { X: 15.5, x: 1.06, w: 0.12, y: -0.05, top: 0.06, bot: 0.08 },
  ], F, 18);

  const sill = outward(loft(LID.map((q) => ({ ...q, w: q.w + 0.03, top: Math.min(q.top, 0.07), nt: 5 })), F, 26), 0, 0.35);
  const skin = merge([
    outward(body), outward(spine, 0, 0.44), ...both(outward(trunk, 1.22, -0.05)), outward(blister, -1.36, 0.2), ...both(outward(boom, 1.15)),
    ...both(wing(WING, F)), ...both(wing(STAB, F)), sill,
  ], CENTRE);

  const finGeo = surface(FIN, F); finGeo.userData.side = true;
  const fins = merge(both(finGeo), CENTRE);

  const glass = merge([outward(loft(LID, F, 28), 0, 0.5)], CENTRE);

  // The frame inside the canopy, intake ducts, electro-optical window, nozzle bore.
  const bow = outward(hoop(LID, 2.72, 2.8, F, 0.006), 0, 0.5);
  const duct = loft([
    { X: 4.47, x: 1.2, w: 0.438, y: -0.2, top: 0.398, bot: 0.738, nt: 1.7, nb: 5 },
    { X: 5.7, x: 1.1, w: 0.3, y: -0.2, top: 0.3, bot: 0.5, nt: 2.4, nb: 2.4 },
  ], F, 22, { smooth: 0 });
  rake(duct, 4.45, 6.4);
  const eots = new THREE.OctahedronGeometry(0.2, 0); eots.scale(1, 0.75, 1.5); eots.translate(0, -0.64, 2.1);
  const bore = tube(0.5, 0.52, 0.5, 0, 0.02, 13.85, 24, true);
  const dark = merge([bow, ...both(outward(duct, 1.18, -0.1)), eots, bore], CENTRE);

  // Axisymmetric nozzle with fifteen flaps and a saw-tooth edge.
  const N = 15, np: number[] = [], nu: number[] = [], ni: number[] = [];
  const ringN = N * 4;
  const stations = [[13.1, 0.7], [13.45, 0.685], [13.8, 0.645], [14.15, 0.59]];
  stations.forEach(([X, r], j) => {
    for (let i = 0; i <= ringN; i++) {
      const a = (i / ringN) * Math.PI * 2, tooth = Math.abs(((i % 4) / 4) - 0.5) * 2;
      const ridge = 1 - 0.018 * (i % 4 === 0 ? 1 : 0);
      np.push(Math.cos(a) * r * ridge, Math.sin(a) * r * ridge + 0.02, X + (j === 3 ? 0.26 * (1 - tooth) : 0)); nu.push(i / 4, j / 3);
    }
  });
  for (let j = 0; j < 3; j++) for (let i = 0; i < ringN; i++) {
    const a = j * (ringN + 1) + i, c = a + ringN + 1; ni.push(a, a + 1, c, a + 1, c + 1, c);
  }
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', new THREE.Float32BufferAttribute(np, 3)); ng.setAttribute('uv', new THREE.Float32BufferAttribute(nu, 2)); ng.setIndex(ni); ng.computeVertexNormals();
  const nozzle = merge([outward(ng)], CENTRE);

  const glow = new THREE.CircleGeometry(0.5, 24); glow.translate(0, 0.02, 13.95 - CENTRE);

  // Weapon bay doors: hinged panels on the belly, closed flush.
  const door = new THREE.BoxGeometry(0.46, 0.035, 3.9); door.translate(0.23, 0, 0);

  const map = skinTexture();
  const rough = canvasTexture(512, 512, (c) => { c.fillStyle = '#9a9a9a'; c.fillRect(0, 0, 512, 512); weather(c, 512, 512, 1.4, 9); }, false);
  const mat = {
    skin: new THREE.MeshStandardNodeMaterial({ map, roughnessMap: rough, roughness: 0.86, metalness: 0.32 }),
    fins: new THREE.MeshStandardNodeMaterial({ map: finTexture(), roughness: 0.55, metalness: 0.32, side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalNodeMaterial({ color: 0x4a3714, roughness: 0.07, metalness: 0.85, clearcoat: 1, clearcoatRoughness: 0.04 }),
    dark: new THREE.MeshStandardNodeMaterial({ color: 0x0b0c0e, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }),
    nozzle: new THREE.MeshStandardNodeMaterial({ color: 0x4c4a48, roughness: 0.42, metalness: 0.85, side: THREE.DoubleSide }),
    door: new THREE.MeshStandardNodeMaterial({ color: 0xd9dcdc, roughness: 0.6, metalness: 0.1 }),
  };
  return { geo: { skin, fins, glass, dark, nozzle, glow, door }, mat };
}

/** Sweep the intake lip to a point: the outer top corner reaches forward beside the canopy, the bottom starts more than a metre further back. */
function rake(g: THREE.BufferGeometry, X0: number, X1: number) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const X = p.getZ(i); if (X > X1) continue;
    const f = 1 - (X - X0) / (X1 - X0);
    p.setZ(i, X + f * ((0.2 - p.getY(i)) * 0.95 - (1.5 - Math.abs(p.getX(i) - 1.45)) * 0.75 + 0.95));
  }
  g.computeVertexNormals();
}

function skinTexture() {
  const W = 1536, H = 2048;
  return canvasTexture(W, H, (c) => {
    const px = (x: number) => (0.5 + x / (2 * F.halfWidth)) * W, py = (X: number) => (X / LEN) * H;
    c.fillStyle = '#595f64'; c.fillRect(0, 0, W, H);
    weather(c, W, H, 1.6);
    const poly = (pts: [number, number][], mx = 1) => {
      c.beginPath();
      pts.forEach((p, i) => { const x = px(p[0] * mx), y = py(p[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    };
    // Radar-absorbent edge treatment: a paler band along every leading and trailing edge.
    const edge = '#6e7478', seam = 'rgba(32,36,40,0.62)', tape = 'rgba(122,129,133,0.42)';
    for (const m of [1, -1]) {
      for (const [s, w] of [[WING.slice(2), 22], [STAB, 16]] as [Cut[], number][]) {
        const round: [number, number][] = [...s.map((q): [number, number] => [q.x, q.le]), ...s.map((q): [number, number] => [q.x, q.te]).reverse()];
        c.strokeStyle = edge; c.lineWidth = w * 2; c.lineJoin = 'miter'; c.save(); poly(round, m); c.clip(); poly(round, m); c.stroke(); c.restore();
      }
      const line = (pts: [number, number][], style = seam, w = 2.2) => { c.strokeStyle = style; c.lineWidth = w; poly(pts, m); c.stroke(); };
      // Leading-edge flap, flaperon and wing panel joints.
      line([[2.3, 8.45], [5.3, 10.42]]); line([[1.8, 11.6], [4.7, 10.95], [4.7, 11.7]]); line([[2.95, 8.7], [2.95, 11.3]], tape, 5);
      line([[1.75, 9.6], [2.4, 10.1], [3.6, 10.1], [5.2, 10.7]], tape, 5); line([[3.7, 9.2], [3.7, 11.1]]);
      // Fuselage shoulder panels with saw-tooth seams.
      const saw = (X: number, a: number, b: number, n: number, h: number) => {
        const pts: [number, number][] = [];
        for (let i = 0; i <= n; i++) pts.push([a + ((b - a) * i) / n, X + (i % 2 ? h : 0)]);
        line(pts, tape, 6); line(pts, seam, 1.6);
      };
      saw(1.72, 0, 0.66, 4, 0.14); saw(5.75, 0.1, 1.6, 6, 0.2); saw(7.9, 0, 1.65, 6, 0.22); saw(10.3, 0, 1.6, 6, 0.22); saw(12.35, 0, 1.3, 6, 0.18);
      line([[0.95, 5.9], [0.95, 12.3]], tape, 5); line([[0.45, 8.0], [0.45, 10.3]]); line([[1.45, 6.0], [1.5, 11.5]]);
      line([[0.28, 1.9], [0.62, 4.6]], seam, 1.6); line([[1.05, 13.9], [3.3, 15.0]], tape, 4);
      // Formation-light strips.
      c.fillStyle = 'rgba(164,170,140,0.8)'; c.fillRect(px(m * 3.0) - 5, py(9.35), 10, 58); c.fillRect(px(m * 0.68) - 4, py(3.3), 8, 40);
      // Low-visibility national star replaced by a plain grey disc: the squadron is fictional.
      c.strokeStyle = 'rgba(72,78,82,0.9)'; c.lineWidth = 7; c.beginPath(); c.arc(px(m * 4.2), py(10.35), 40, 0, 7); c.stroke();
      c.fillStyle = 'rgba(72,78,82,0.9)'; c.beginPath(); c.arc(px(m * 4.2), py(10.35), 15, 0, 7); c.fill();
    }
    // Refuelling receptacle and dorsal markings.
    c.strokeStyle = 'rgba(200,205,205,0.75)'; c.lineWidth = 3; c.strokeRect(px(-0.2), py(6.5), px(0.2) - px(-0.2), 78);
    c.beginPath(); c.moveTo(px(-0.2), py(6.5)); c.lineTo(px(0), py(6.2)); c.lineTo(px(0.2), py(6.5)); c.stroke();
    // Heat staining ahead of the nozzle.
    const g = c.createLinearGradient(0, py(12.2), 0, py(13.3)); g.addColorStop(0, 'rgba(40,34,30,0)'); g.addColorStop(1, 'rgba(40,34,30,0.5)');
    c.fillStyle = g; c.fillRect(px(-0.95), py(12.2), px(0.95) - px(-0.95), py(13.3) - py(12.2));
  });
}

function finTexture() {
  return canvasTexture(256, 256, (c) => {
    c.fillStyle = '#595f64'; c.fillRect(0, 0, 256, 256); weather(c, 256, 256, 0.5);
    c.fillStyle = '#6e7478'; c.fillRect(0, 0, 24, 256); c.fillRect(236, 0, 20, 256); c.fillRect(0, 0, 256, 12);
    c.strokeStyle = 'rgba(42,47,51,0.6)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(180, 20); c.lineTo(180, 230); c.moveTo(24, 150); c.lineTo(180, 150); c.stroke();
    c.fillStyle = 'rgba(66,72,76,0.95)'; c.font = '700 44px sans-serif'; c.fillText('F35', 60, 120); c.font = '700 24px sans-serif'; c.fillText('501', 78, 190);
  });
}

export interface JetModel { root: THREE.Group; setBay(open: number): void; setBurner(v: number, t: number): void; stores: THREE.Group; glow: THREE.Mesh }

export function makeF35(): JetModel {
  cache ??= fine(build);
  const { geo, mat } = cache;
  const root = new THREE.Group();
  for (const k of ['skin', 'fins', 'glass', 'dark', 'nozzle'] as const) {
    const m = new THREE.Mesh(geo[k], mat[k]); m.castShadow = true; m.receiveShadow = k !== 'glass'; root.add(m);
  }
  const glowMat = new THREE.MeshBasicNodeMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.Mesh(geo.glow, glowMat); root.add(glow);
  const doors: { m: THREE.Group; side: number }[] = [];
  for (const cx of [-0.82, 0.82]) for (const side of [-1, 1]) {
    const h = new THREE.Group(); h.position.set(cx + side * 0.46, -1.02, 8.1 - CENTRE);
    const d = new THREE.Mesh(geo.door, mat.door); d.scale.x = -side; h.add(d); h.visible = false; root.add(h); doors.push({ m: h, side });
  }
  const stores = new THREE.Group(); root.add(stores);
  return {
    root, stores, glow,
    setBay(open) { for (const d of doors) { d.m.visible = open > 0.02; d.m.rotation.z = d.side * -open * 1.55; } },
    setBurner(v, t) { const f = 0.92 + 0.08 * Math.sin(t * 90); glowMat.opacity = (0.35 + 0.65 * v) * f; glowMat.color.setRGB(1.2 + v * 3, 0.42 + v * 1.7, 0.14 + v * 1.0); },
  };
}

/** Pylon positions for external stores, inner pair first. */
export const F35_PYLONS: [number, number, number][] = [[-2.5, -0.64, 10.2 - CENTRE], [2.5, -0.64, 10.2 - CENTRE], [-3.6, -0.6, 10.6 - CENTRE], [3.6, -0.6, 10.6 - CENTRE], [-4.65, -0.44, 10.9 - CENTRE], [4.65, -0.44, 10.9 - CENTRE]];
export const F35_NOZZLE = 14.2 - CENTRE;
export const F35_TIP: [number, number, number] = [5.3, -0.04, 11.0 - CENTRE];
