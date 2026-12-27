import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Small modelling kit. Aircraft are described the way a three-view drawing
 * describes them: `X` is metres back from the nose, `x` is metres right of the
 * centreline, `y` is up. The nose ends up pointing along -z.
 */

export interface Section {
  X: number; w: number;
  /** Height of the chine (widest line), then how far the skin rises above and drops below it. */
  y: number; top: number; bot: number;
  /** Superellipse exponents: 2 is round, below 2 is diamond-like, above 2 is boxy. */
  nt?: number; nb?: number; x?: number;
}

const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

export interface UvFrame { length: number; halfWidth: number }
const planar = (f: UvFrame, x: number, X: number): [number, number] => [0.5 + x / (2 * f.halfWidth), 1 - X / f.length];

/** Skin a body through a list of cross-sections. */
export function loft(sections: Section[], frame: UvFrame, seg = 28, opts: { smooth?: number; capFront?: boolean; capBack?: boolean } = {}): THREE.BufferGeometry {
  const list = opts.smooth === 0 ? sections : resample(sections, opts.smooth ?? 4);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const s of list) {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a), si = Math.sin(a), up = si >= 0;
      const e = 2 / (up ? s.nt ?? 2 : s.nb ?? 2);
      const x = (s.x ?? 0) + s.w * spow(c, e), y = s.y + (up ? s.top : s.bot) * spow(si, e);
      pos.push(x, y, s.X); uv.push(...planar(frame, x, s.X));
    }
  }
  const n = seg + 1;
  for (let j = 0; j < list.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const cap = (j: number, flip: boolean) => {
    const s = list[j], o = pos.length / 3;
    pos.push(s.x ?? 0, s.y, s.X); uv.push(...planar(frame, s.x ?? 0, s.X));
    for (let i = 0; i < seg; i++) flip ? idx.push(o, j * n + i, j * n + i + 1) : idx.push(o, j * n + i + 1, j * n + i);
  };
  if (opts.capFront !== false) cap(0, false);
  if (opts.capBack !== false) cap(list.length - 1, true);
  return finish(pos, uv, idx);
}

/** Catmull-Rom between sections so a dozen stations give a smooth skin. */
function resample(s: Section[], k: number): Section[] {
  const out: Section[] = [];
  const get = (i: number) => s[Math.max(0, Math.min(s.length - 1, i))];
  const cr = (a: number, b: number, c: number, d: number, t: number) => {
    // Clamped tangents: no overshoot, so flat stretches stay flat.
    const m1 = (b - a) * (c - b) > 0 ? (c - a) / 2 : 0, m2 = (c - b) * (d - c) > 0 ? (d - b) / 2 : 0;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c + (t3 - t2) * m2;
  };
  const keys = ['w', 'y', 'top', 'bot'] as const;
  for (let i = 0; i < s.length - 1; i++) for (let j = 0; j < k; j++) {
    const t = j / k, a = get(i - 1), b = get(i), c = get(i + 1), d = get(i + 2);
    const o = { X: b.X + (c.X - b.X) * t } as Section;
    for (const q of keys) o[q] = cr(a[q], b[q], c[q], d[q], t);
    o.x = cr(a.x ?? 0, b.x ?? 0, c.x ?? 0, d.x ?? 0, t);
    o.nt = cr(a.nt ?? 2, b.nt ?? 2, c.nt ?? 2, d.nt ?? 2, t);
    o.nb = cr(a.nb ?? 2, b.nb ?? 2, c.nb ?? 2, d.nb ?? 2, t);
    out.push(o);
  }
  out.push(s[s.length - 1]);
  return out;
}

export type P3 = [x: number, y: number, X: number];
export interface SurfaceDef { rootLE: P3; tipLE: P3; tipTE: P3; rootTE: P3; thick: number; tipThick?: number; mirror?: boolean; side?: boolean }

/** A wing, tail or fin with a thin biconvex section and sharp edges. */
export function surface(d: SurfaceDef, frame: UvFrame): THREE.BufferGeometry {
  const span = 6, chord = [0, 0.05, 0.18, 0.42, 0.7, 0.9, 1];
  const prof = (t: number) => Math.pow(Math.max(0, 4 * t * (1 - t)), 0.72);
  const L = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // Thickness direction: perpendicular to the span and chord.
  const sv = new THREE.Vector3(d.tipLE[0] - d.rootLE[0], d.tipLE[1] - d.rootLE[1], d.tipLE[2] - d.rootLE[2]);
  const cv = new THREE.Vector3(d.rootTE[0] - d.rootLE[0], d.rootTE[1] - d.rootLE[1], d.rootTE[2] - d.rootLE[2]);
  const nrm = new THREE.Vector3().crossVectors(cv, sv).normalize();
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const n = chord.length;
  for (const face of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= span; j++) {
      const v = j / span, le = L(d.rootLE, d.tipLE, v), te = L(d.rootTE, d.tipTE, v);
      const th = (d.thick * (1 - v) + (d.tipThick ?? d.thick * 0.35) * v) * 0.5;
      for (const t of chord) {
        const p = L(le, te, t), h = th * prof(t) * face;
        pos.push(p[0] + nrm.x * h, p[1] + nrm.y * h, p[2] + nrm.z * h);
        if (d.side) uv.push(t, v); else uv.push(...planar(frame, p[0], p[2]));
      }
    }
    for (let j = 0; j < span; j++) for (let i = 0; i < n - 1; i++) {
      const a = base + j * n + i, b = a + 1, c = a + n, e = c + 1;
      face > 0 ? idx.push(a, b, c, b, e, c) : idx.push(a, c, b, b, c, e);
    }
    // Close the tip.
    const tip = base + span * n, o = pos.length / 3;
    const mid = L(d.tipLE, d.tipTE, 0.5);
    pos.push(...mid); uv.push(...(d.side ? [0.5, 1] : planar(frame, mid[0], mid[2])));
    for (let i = 0; i < n - 1; i++) face > 0 ? idx.push(o, tip + i, tip + i + 1) : idx.push(o, tip + i + 1, tip + i);
  }
  return finish(pos, uv, idx);
}

/** One chordwise cut through a wing. */
export interface Cut { x: number; y: number; le: number; te: number; th: number }
/** A wing through any number of cuts, for tips that curve. */
export function wing(cuts: Cut[], frame: UvFrame): THREE.BufferGeometry {
  const chord = [0, 0.02, 0.07, 0.18, 0.35, 0.6, 0.85, 1], n = chord.length, last = cuts.length - 1;
  const prof = (t: number) => 2.6 * Math.sqrt(t) * (1 - t) ** 0.9 * 0.5 + 0.02;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const face of [1, -1]) {
    const base = pos.length / 3;
    cuts.forEach((c, j) => {
      const a = cuts[Math.max(0, j - 1)], b = cuts[Math.min(last, j + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
      for (const t of chord) { const z = c.le + (c.te - c.le) * t, h = c.th * 0.5 * prof(t) * face * 1.05; pos.push(c.x + nx * h, c.y + ny * h, z); uv.push(...planar(frame, c.x + nx * h, z)); }
    });
    for (let j = 0; j < last; j++) for (let i = 0; i < n - 1; i++) {
      const a = base + j * n + i, b = a + 1, c = a + n, e = c + 1;
      face > 0 ? idx.push(a, b, c, b, e, c) : idx.push(a, c, b, b, c, e);
    }
  }
  return finish(pos, uv, idx);
}

function finish(pos: number[], uv: number[], idx: number[]) {
  // World z runs opposite to the drawing's X, with the origin moved later by `centre`.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Mirror a part across the centreline, keeping its faces the right way out. */
export function mirrored(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const m = g.clone();
  const p = m.getAttribute('position') as THREE.BufferAttribute, u = m.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); if (!m.userData.side) u.setX(i, 1 - u.getX(i)); }
  const ix = m.getIndex()!;
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  m.computeVertexNormals();
  return m;
}

export const both = (g: THREE.BufferGeometry) => [g, mirrored(g)];

/** Make sure every triangle faces away from the part's own middle line; hand-ordered parts can come out inside-out. */
export function outward(g: THREE.BufferGeometry, cx = 0, cy = 0): THREE.BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  let sum = 0;
  for (let i = 0; i < p.count; i++) sum += (p.getX(i) - cx) * n.getX(i) + (p.getY(i) - cy) * n.getY(i);
  if (sum < 0) {
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
    g.computeVertexNormals();
  }
  return g;
}

export function merge(parts: THREE.BufferGeometry[], centre = 0, scale = 1): THREE.BufferGeometry {
  const clean = parts.map((g) => {
    const q = g.index ? g : g.clone();
    if (!q.index) q.setIndex([...Array(q.getAttribute('position').count).keys()]);
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    return q;
  });
  const g = mergeGeometries(clean, false)!;
  g.translate(0, 0, -centre); g.scale(scale, scale, scale);
  return g;
}

export const box = (w: number, h: number, l: number, x = 0, y = 0, z = 0, ry = 0, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, l);
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry);
  g.translate(x, y, z); return g;
};
export const cyl = (r1: number, r2: number, l: number, seg = 14) => new THREE.CylinderGeometry(r1, r2, l, seg);
/** Cylinder lying along z, narrow or wide end first. */
export const tube = (rFront: number, rBack: number, l: number, x: number, y: number, z: number, seg = 16, open = false) => {
  const g = new THREE.CylinderGeometry(rBack, rFront, l, seg, 1, open);
  g.rotateX(Math.PI / 2); g.translate(x, y, z); return g;
};

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Cheap streaky weathering for painted metal. */
export function weather(c: CanvasRenderingContext2D, w: number, h: number, amount: number, seed = 3) {
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900 * amount; i++) {
    const x = rnd() * w, y = rnd() * h, l = 10 + rnd() * h * 0.07, d = rnd() > 0.5;
    c.fillStyle = d ? `rgba(20,24,28,${0.02 + rnd() * 0.035})` : `rgba(230,236,240,${0.015 + rnd() * 0.025})`;
    c.fillRect(x, y, 1 + rnd() * 3.5, l);
  }
  for (let i = 0; i < 120 * amount; i++) {
    const x = rnd() * w, y = rnd() * h, q = 14 + rnd() * 70;
    const g = c.createRadialGradient(x, y, 0, x, y, q);
    g.addColorStop(0, rnd() > 0.5 ? 'rgba(18,22,26,0.06)' : 'rgba(220,226,232,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2);
  }
}

/** Take a model out of the picture for good, so the renderer lets go of what it kept for it. Shared shapes and materials stay. */
export function release(root: THREE.Object3D) { root.removeFromParent(); root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as any).dispose(); }); }

const seen = new THREE.Raycaster();
/** A patch laid over a body on both sides, for a number painted on it: middle at `X` and `y`, `h` high, looking down at it by `tilt`. */
function patch(body: THREE.BufferGeometry, centre: number, X: number, y: number, h: number, tilt: number, cell: number): THREE.BufferGeometry {
  const mesh = new THREE.Mesh(body, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], nu = 8, nv = 5, w = h * 1.4, d = new THREE.Vector3(), o = new THREE.Vector3();
  for (const s of [-1, 1]) {
    const base = pos.length / 3; d.set(s * Math.cos(tilt), Math.sin(tilt), 0);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      // Read from outside: on the left side the nose is to the left, on the right side to the right.
      const u = i / nu, v = j / nv, up = (v - 0.5) * h; o.set(-s * Math.sin(tilt) * up, y + Math.cos(tilt) * up, X + (u - 0.5) * w * -s).addScaledVector(d, 9);
      seen.set(o, d.clone().negate()); const hit = seen.intersectObject(mesh)[0], n = hit?.normal ?? d; if (n.dot(d) < 0) n.negate();
      const p = hit?.point ?? o.addScaledVector(d, -8); pos.push(p.x + n.x * 0.025, p.y + n.y * 0.025, p.z + n.z * 0.025 - centre); nor.push(n.x, n.y, n.z); uv.push((cell + u) / 4, v);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1; idx.push(a, b, c, b, c + 1, c); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
/** The two-digit side numbers of Russian aircraft, outlined in white. Four of them, handed out in turn. */
export function numbers(body: THREE.BufferGeometry, centre: number, list: string[], col: string, X: number, y: number, h: number, tilt = 0.7): () => [THREE.BufferGeometry, THREE.Material, boolean] {
  const map = canvasTexture(1024, 184, (c) => {
    c.font = '800 176px "Arial Narrow", "Helvetica Neue", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 16; c.strokeStyle = '#e6e8e6'; c.fillStyle = col;
    list.forEach((s, i) => { c.strokeText(s, 128 + i * 256, 100, 226); c.fillText(s, 128 + i * 256, 100, 226); });
  });
  const mat = new THREE.MeshStandardNodeMaterial({ map, transparent: true, depthWrite: false, roughness: 0.6, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), geos = list.map((_, i) => patch(body, centre, X, y, h, tilt, i)); let n = 0;
  return () => [geos[n++ % geos.length], mat, false];
}
