import * as THREE from 'three/webgpu';
import { both, box, canvasTexture, cyl, loft, merge, outward, painted, rod, slab, surface, tube, weather, type Section, type SurfaceDef, type UvFrame } from './kit.ts';
import { makeParkedFlanker, type UnitModel } from './enemies.ts';
import { HULLS, rampY } from '../../sim/fleet.ts';

type G = THREE.BufferGeometry;
type P3 = [number, number, number];
const cache = new Map<string, any>();
const once = <T>(k: string, f: () => T): T => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as T; };
const std = (o: THREE.MeshStandardNodeMaterialParameters) => new THREE.MeshStandardNodeMaterial(o);
const mats = () => once('mats', () => {
  const worn = (col: string, seed: number, n = 2) => { const t = canvasTexture(512, 512, (c) => { c.fillStyle = col; c.fillRect(0, 0, 512, 512); weather(c, 512, 512, n, seed); }); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  return {
    grey: std({ map: worn('#87929a', 5), roughness: 0.65, metalness: 0.15 }), pale: std({ color: 0xaab3b8, roughness: 0.6, metalness: 0.1 }), dark: std({ color: 0x1a1e21, roughness: 0.7 }),
    // The red-brown paint the Northern Fleet puts on its decks.
    deck: std({ map: worn('#74402f', 9, 3), roughness: 0.92 }), hatch: std({ color: 0x8d4a35, roughness: 0.85 }), line: std({ color: 0xd2d5d0, roughness: 0.9 }),
    boat: std({ color: 0xc9561f, roughness: 0.7 }), rubber: std({ map: worn('#1c2022', 21, 3), roughness: 0.5, metalness: 0.05 }), lid: std({ color: 0x272c2f, roughness: 0.55 }), white: std({ color: 0xe4e6e4, roughness: 0.7 }), red: std({ color: 0xb02a22, roughness: 0.7 }),
  };
});
function assemble(parts: [G, THREE.Material][]) { const g = new THREE.Group(); for (const [geo, mat] of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); } return g; }

const pole = (r: number, h: number, x: number, y: number, z: number) => cyl(r * 0.55, r, h, 8).translate(x, y + h / 2, z);
const ball = (r: number, x: number, y: number, z: number, squash = 1) => new THREE.SphereGeometry(r, 16, 11).scale(1, squash, 1).translate(x, y, z);
/** A tower that gets narrower: corners at the foot, corners at the top. Both as [half width, front, back, height]. */
const tower = (a: [number, number, number, number], b: [number, number, number, number], x = 0): G => {
  const g = new THREE.BoxGeometry(2, 1, 1), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const q = p.getY(i) < 0 ? a : b; p.setXYZ(i, x + p.getX(i) * q[0], q[3], p.getZ(i) < 0 ? q[1] : q[2]); }
  g.computeVertexNormals(); return g;
};
/** A lattice mast: four legs that lean in, with cross braces between them. */
const lattice = (w0: number, w1: number, y0: number, y1: number, z: number, t = 0.35, n = 4): G[] => {
  const out: G[] = [], at = (k: number) => w0 + (w1 - w0) * k, c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [a, b] of c) out.push(rod([a * w0, y0, z + b * w0], [a * w1, y1, z + b * w1], t));
  for (let i = 0; i < n; i++) { const k = i / n, l = (i + 1) / n, a = at(k), b = at(l), ya = y0 + (y1 - y0) * k, yb = y0 + (y1 - y0) * l; c.forEach(([px, pz], j) => { const [qx, qz] = c[(j + 1) % 4]; out.push(rod([px * a, ya, z + pz * a], [qx * b, yb, z + qz * b], t * 0.6), rod([px * b, yb, z + pz * b], [qx * b, yb, z + qz * b], t * 0.6)); }); }
  return out;
};
/** The open mesh of an air search radar, facing -z. */
const mesh = (w: number, h: number, y = 0, z = 0, n = 6): G[] => [...Array.from({ length: n + 1 }, (_, i) => box(0.16, h, 0.16, -w / 2 + (i * w) / n, y, z + ((i / n - 0.5) ** 2) * w * 0.25)), ...[0, 1, 2, 3, 4].map((i) => box(w, 0.14, 0.14, 0, y - h / 2 + (i * h) / 4, z + 0.12)), box(w * 0.7, h * 0.8, 0.05, 0, y, z + 0.18), box(0.6, 0.9, 1.6, 0, y - h * 0.35, z + 1)];
/** A close-in gun mount: a drum with two short barrels, its radar dish and its missiles. */
const kashtan = (x: number, y: number, z: number, aft = false): { h: G[]; d: G[] } => { const s = aft ? 1 : -1; return { h: [cyl(1.5, 1.8, 1.2, 14).translate(x, y - 0.6, z), box(2.6, 1.7, 2.4, x, y + 0.8, z), ball(0.75, x, y + 2.3, z + s * 0.4), ...[-1.8, 1.8].map((o) => box(0.8, 1.1, 2.6, x + o, y + 1.3, z))], d: [-0.75, 0.75].map((o) => rod([x + o, y + 0.7, z + s * 1.1], [x + o, y + 0.95, z + s * 3.6], 0.34)) }; };
/** Rings painted on a deck. */
const ring = (r: number, x: number, y: number, z: number, w = 0.35, n = 28) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return box(w, 0.05, (6.4 * r) / n, x + Math.sin(a) * r, y, z + Math.cos(a) * r, a + Math.PI / 2); });

/** Half the width of a body at X, read from its sections. */
const widthAt = (s: Section[], X: number) => { for (let i = 0; i < s.length - 1; i++) if (X <= s[i + 1].X) { const k = Math.max(0, (X - s[i].X) / (s[i + 1].X - s[i].X)); return s[i].w + (s[i + 1].w - s[i].w) * k; } return s[s.length - 1].w; };
/** A deck laid over a hull, just inside its edge. */
function planks(s: Section[], from: number, to: number, y: (z: number) => number, edge = 0.94, n = 24): G {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) { const z = from + ((to - from) * i) / n, w = widthAt(s, z) * edge; for (const q of [-1, 1]) { pos.push(q * w, y(z), z); uv.push((q * w) / 60, z / 60); } if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Paint on the sides of a hull, laid on from the side: a number near the bow, portholes, rust and the black band at the water. The left half of the picture row is one side of the ship, the right half the other. */
function sides(g: G, L: number, H: number, no: string, at: number, y: number, h: number, col = '#75818a', seed = 7): THREE.Material {
  const p = g.getAttribute('position'), uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) / L, (p.getX(i) < 0 ? 0.5 : 0) + Math.min(0.999, Math.max(0.001, p.getY(i) / H)) * 0.499);
  const W = 2048, R = 256, tex = canvasTexture(W, R * 2, (c) => {
    c.fillStyle = col; c.fillRect(0, 0, W, R * 2); weather(c, W, R * 2, 3, seed); let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (const row of [0, 1]) {
      const Y = (m: number) => (row + 1) * R - (m / H) * R, X = (m: number) => (m / L) * W;
      c.fillStyle = 'rgba(30,34,37,0.5)'; for (const q of [0.42, 0.6]) for (let x = L * 0.14; x < L * 0.92; x += 4.4) if (rnd() > 0.35) { c.beginPath(); c.arc(X(x), Y(H * q), 1.5, 0, 7); c.fill(); }
      for (let i = 0; i < 42; i++) { const x = rnd() * W, t = Y(H * (0.35 + rnd() * 0.6)), l = 10 + rnd() * 60, k = c.createLinearGradient(0, t, 0, t + l); k.addColorStop(0, 'rgba(112,62,34,0.34)'); k.addColorStop(1, 'rgba(112,62,34,0)'); c.fillStyle = k; c.fillRect(x, t, 1.5 + rnd() * 3, l); }
      c.strokeStyle = 'rgba(40,46,50,0.35)'; c.lineWidth = 1; for (let x = 0; x < L; x += L / 26) { c.beginPath(); c.moveTo(X(x), Y(H)); c.lineTo(X(x), Y(0)); c.stroke(); }
      c.fillStyle = '#17191b'; c.fillRect(0, Y(1.1), W, R); if (row) c.clearRect(0, 0, 0, 0);
      c.fillStyle = '#5b2a24'; c.fillRect(0, Y(0.25), W, (0.25 / H) * R);
      if (no) { c.save(); c.translate(X(at), Y(y)); c.scale(row ? -1 : 1, 1); const px = (h / H) * R; c.font = `700 ${px}px "Arial Narrow", Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.scale(((W / L) * H) / R, 1); c.fillStyle = 'rgba(20,24,26,0.55)'; c.fillText(no, 1.2, 1.6); c.fillStyle = '#eceeec'; c.fillText(no, 0, 0); c.restore(); }
    }
  });
  return std({ map: tex, roughness: 0.62, metalness: 0.15 });
}
/** Only the triangles whose middle passes the test. */
function cut(g: G, keep: (x: number, y: number, z: number) => boolean): G {
  const p = g.getAttribute('position'), ix = g.getIndex()!, out: number[] = []; for (let i = 0; i < ix.count; i += 3) { const t = [0, 1, 2].map((k) => ix.getX(i + k)), at = (f: 'getX' | 'getY' | 'getZ') => t.reduce((n, v) => n + p[f](v), 0) / 3; if (keep(at('getX'), at('getY'), at('getZ'))) out.push(...t); }
  g.setIndex(out); return g;
}
/** Turns with the seconds: an antenna on its mast. */
/** A turning radar. The shape is made once, or every flight would leave another one behind. */
function spinner(id: string, parts: () => G[], mat: THREE.Material, at: P3, L: number, rate: number): { m: THREE.Mesh; turn(t: number): void } { const m = new THREE.Mesh(once(id, () => merge(parts())), mat); m.position.set(at[0], at[1], at[2] - L / 2); m.castShadow = true; return { m, turn: (t) => { m.rotation.y = t * rate; } }; }

// ------------------------------------------------------------------ Admiral Kuznetsov: 306 m, ski jump, angled deck

/** The edges of the flight deck, [z back from the bow, x to starboard], measured from its plan. */
const LEFT: [number, number][] = [[0, -10], [1.8, -11.7], [94.8, -18.4], [105.9, -40.7], [132.7, -42], [150, -38.5], [258.8, -40], [266.3, -34], [267, -25.3], [306, -21.9]];
const RIGHT: [number, number][] = [[0, 10], [1.3, 11.7], [94.8, 18.1], [96, 23.6], [103.8, 28.3], [140.5, 30.3], [228, 29.5], [266.8, 26.6], [267.4, 21.6], [289.6, 21.6], [292.4, 18.9], [306, 18.9]];
const edge = (e: [number, number][], z: number) => { for (let i = 0; i < e.length - 1; i++) if (z <= e[i + 1][0]) { const k = (z - e[i][0]) / (e[i + 1][0] - e[i][0] || 1); return e[i][1] + (e[i + 1][1] - e[i][1]) * k; } return e[e.length - 1][1]; };
const KD = HULLS.kuznetsov!.deck, deckY = (z: number) => KD + rampY(z);

function flatTop(): { top: G; skirt: G } {
  const zs = [...new Set([...LEFT, ...RIGHT].map((q) => q[0]).concat(Array.from({ length: 13 }, (_, i) => i * 5)))].sort((a, b) => a - b), n = zs.length;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], sp: number[] = [], si: number[] = [];
  zs.forEach((z, i) => { const y = deckY(z); for (const x of [edge(LEFT, z), 0, edge(RIGHT, z)]) { pos.push(x, y, z); uv.push(0.5 + x / 90, 1 - z / 310); } if (i < n - 1) for (const k of [0, 1]) { const a = i * 3 + k; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } });
  // The sides of the deck, 3 metres deep, and its underside.
  const quad = (a: P3, b: P3, c: P3, d: P3) => { const k = sp.length / 3; sp.push(...a, ...b, ...c, ...d); si.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  for (let i = 0; i < n - 1; i++) {
    const [z, w] = [zs[i], zs[i + 1]], y = deckY(z), v = deckY(w), D = 3, l = edge(LEFT, z), m = edge(LEFT, w), r = edge(RIGHT, z), q = edge(RIGHT, w);
    quad([l, y, z], [l, y - D, z], [m, v - D, w], [m, v, w]); quad([r, y, z], [q, v, w], [q, v - D, w], [r, y - D, z]); quad([l, y - D, z], [r, y - D, z], [q, v - D, w], [m, v - D, w]);
  }
  quad([edge(LEFT, 0), deckY(0), 0], [edge(RIGHT, 0), deckY(0), 0], [edge(RIGHT, 0), deckY(0) - 3, 0], [edge(LEFT, 0), deckY(0) - 3, 0]); quad([-21.9, KD, 306], [-21.9, KD - 3, 306], [18.9, KD - 3, 306], [18.9, KD, 306]);
  const make = (p: number[], ix: number[], u?: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u ?? Array.from({ length: (p.length / 3) * 2 }, (_, i) => (i % 2 ? p[Math.floor(i / 2) * 3 + 1] : p[Math.floor(i / 2) * 3 + 2]) / 60), 2)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  return { top: make(pos, idx, uv), skirt: make(sp, si) };
}
function flightDeck() {
  return canvasTexture(1024, 2048, (c) => {
    const X = (x: number) => 512 + (x / 90) * 1024, Z = (z: number) => (z / 310) * 2048; c.fillStyle = '#33383a'; c.fillRect(0, 0, 1024, 2048); weather(c, 1024, 2048, 3, 23);
    const line = (p: number[][], w: number, col: string, dash: number[] = []) => { c.strokeStyle = col; c.lineWidth = w; c.setLineDash(dash); c.beginPath(); p.forEach(([x, z], i) => (i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z)))); c.stroke(); c.setLineDash([]); }, Y = 'rgba(214,190,84,0.92)', W = 'rgba(222,224,218,0.85)';
    // The landing area runs from the stern to the port side; its edges are yellow.
    line([[-4, 296], [-28, 130]], 110, 'rgba(14,15,15,0.35)'); line([[-18, 300], [-40.5, 106]], 6, Y, [60, 14]); line([[9, 300], [-11.6, 126]], 6, Y, [60, 14]); line([[-4.6, 300], [-28.6, 104]], 4, W, [26, 16]);
    for (const z of [262, 250, 238, 226]) { const s = 300 - z, m = -4.6 - s * 0.1224; line([[m - 14, z - 1.7], [m + 14, z + 1.7]], 3, 'rgba(8,8,8,0.9)'); }
    // Three starting places, each with its line to the ski jump. The marks get longer toward the bow.
    for (const [x, z] of [[13.4, 118], [-12, 118], [-21.5, 208]]) { line([[x, z - 4], [0, 4]], 11, Y, [15, 13]); line([[x - 5.5, z + 1], [x + 5.5, z + 1]], 15, 'rgba(110,114,116,0.95)'); }
    c.strokeStyle = W; c.lineWidth = 3; for (const [x, z, r] of [[-26, 238, 4.6], [-10.6, 288, 4.6], [-11.6, 268, 4.6], [-6, 279, 6.2], [-27.4, 184, 4.6], [-27.6, 163, 4.6], [-29.4, 137, 4.6], [-31, 113, 4.6], [-9.5, 95, 4.6], [-8.8, 69, 4.6]]) { c.beginPath(); c.arc(X(x), Z(z), (r / 90) * 1024, 0, 7); c.stroke(); }
    // Lifts on the starboard side, ahead of and behind the island, and the lids of the big missiles between the lines.
    c.strokeStyle = 'rgba(190,194,190,0.6)'; for (const [z, l] of [[128, 20], [232, 20]]) c.strokeRect(X(17), Z(z), (12 / 90) * 1024, (l / 310) * 2048);
    c.strokeStyle = 'rgba(8,10,10,0.75)'; c.lineWidth = 2; for (let i = 0; i < 12; i++) c.strokeRect(X(-4.4 + (i % 3) * 3.1), Z(40 + Math.floor(i / 3) * 9), (2.6 / 90) * 1024, (7.4 / 310) * 2048);
  });
}

export function makeKuznetsov(): UnitModel {
  const m = mats(), L = 306, k = once('kuznetsov', () => {
    const f: UvFrame = { length: L, halfWidth: 42 };
    const hull = outward(loft([{ X: 3, w: 6.4, y: 19.6, top: 1.2, bot: 5, nt: 8, nb: 1.5 }, { X: 16, w: 9, y: 17.6, top: 1.2, bot: 15, nt: 8, nb: 1.4 }, { X: 34, w: 11, y: 16, top: 1.2, bot: 18, nt: 9, nb: 1.6 }, { X: 80, w: 16, y: 14, top: 1, bot: 17, nt: 9, nb: 2.4 }, { X: 130, w: 18.6, y: 13.4, top: 1, bot: 17, nt: 9, nb: 3 }, { X: 250, w: 18.6, y: 13.4, top: 1, bot: 17, nt: 9, nb: 3.2 }, { X: 304, w: 16, y: 13.4, top: 1, bot: 13, nt: 9, nb: 3 }], f, 30));
    const { top, skirt } = flatTop(), I = 25.2, D = KD;
    // The island: a long house, a bridge that hangs out at the front, a tower with flat radar faces, a slanted funnel and a drum on top.
    const house = [tower([5, 153, 221, D], [5, 153, 221, D + 8.5], I), tower([5.3, 151, 176, D + 8.5], [6.3, 149, 177, D + 13.4], I), tower([4.7, 176, 216, D + 8.5], [4.4, 177, 212, D + 15], I), tower([4.7, 157, 190, D + 13.4], [4.4, 159, 188, D + 19], I), tower([4.6, 163, 184, D + 19], [3.7, 165, 182, D + 31], I),
      tower([4.2, 193, 211, D + 15], [3.6, 197, 211, D + 25], I + 0.8), cyl(3.9, 3.9, 7.4, 26).translate(I, D + 38.4, 173), cyl(4.3, 4.3, 0.7, 26).translate(I, D + 42.4, 173), cyl(2.6, 3.4, 3.6, 18).translate(I, D + 32.8, 173), pole(0.7, 9, I, D + 42, 173), box(3.4, 3, 0.7, I, D + 50, 173), box(11, 0.35, 0.5, I, D + 31.4, 168), box(13, 0.35, 0.5, I, D + 27.5, 181), pole(0.5, 13, I, D + 25, 194),
      ...[[I - 4.6, D + 21.4, 160], [I + 4.4, D + 21.4, 160], [I - 4.4, D + 17, 182], [I + 4.6, D + 17, 186], [I, D + 27.2, 199]].map(([x, y, z]) => ball(1.5, x, y, z)), ...[156, 206].flatMap((z) => [box(3, 1.2, 5, I - 5.8, D + 2.2, z)])];
    const faces = [box(0.3, 7, 8.6, I - 4.35, D + 24.6, 173.5), box(0.3, 7, 8.6, I + 4.35, D + 24.6, 173.5), box(6.4, 7, 0.3, I, D + 24.6, 163.6), box(6.4, 7, 0.3, I, D + 24.6, 183.4)];
    const panes = [box(12.4, 1.2, 0.3, I, D + 11.9, 149.2), ...[-1, 1].map((s) => box(0.3, 1.2, 24, I + s * 6.05, D + 11.9, 162.6)), box(7, 1, 3.6, I + 0.8, D + 25.2, 204), ...[D + 3, D + 5.8].map((y) => box(10.2, 0.5, 60, I, y, 187)), box(9.2, 0.6, 27, I, D + 16.6, 173.6)];
    // Galleries under the edge of the deck, with the guns and the rafts.
    const rail = [...[-1, 1].flatMap((s) => [box(3.2, 1.6, 74, s * 16.4, D - 4.2, 56), box(3, 2, 110, s * 28, D - 4.8, 184)]), box(9, 1.4, 14, -37, D - 1.6, 262), box(8, 1.4, 14, 25, D - 1.6, 262), box(6, 1.4, 12, -40, D - 1.6, 110), box(6, 1.4, 12, 29, D - 1.6, 108)];
    const guns = HULLS.kuznetsov!.mounts.filter((q) => q.kind === 'gun').map((q) => kashtan(q.x, q.y, q.z, q.z > 200)), lids = HULLS.kuznetsov!.mounts.filter((q) => q.kind === 'sam').flatMap((q) => [box(4.6, 1.3, 9, q.x, D - 0.5, q.z), ...[-3, 0, 3].map((o) => cyl(1.1, 1.1, 0.5, 12).translate(q.x, D + 0.3, q.z + o))]);
    return {
      mat: sides(hull, L, 21, '063', 34, 8.8, 4.8, '#707c85', 11), hull: merge([hull], L / 2), top: merge([top], L / 2), tex: std({ map: flightDeck(), roughness: 0.93 }),
      h: merge([skirt, ...house, ...rail, ...lids, ...guns.flatMap((q) => q.h)], L / 2), p: merge(faces, L / 2), d: merge([...panes, ...guns.flatMap((q) => q.d), box(4, 2.6, 7, 14.5, D + 1.3, 196)], L / 2),
      b: merge([...[150, 158].map((z) => box(2, 1.4, 5.2, 31.4, D - 2, z)), box(2, 1.4, 5.2, -40.6, D - 2, 200), box(2.2, 1.6, 4, 15, D + 0.8, 150)], L / 2),
    };
  });
  const root = assemble([[k.hull, k.mat], [k.top, k.tex], [k.h, m.grey], [k.p, m.pale], [k.d, m.dark], [k.b, m.boat]]);
  // Its air group: along the island and on the port quarter.
  for (const [x, z, r] of [[15, 146, 1.2], [14, 214, 1.9], [13.5, 232, 1.9], [12, 250, 1.9], [-33, 246, -1.9], [-33.5, 226, -1.9]] as const) { const j = makeParkedFlanker(); j.position.set(x, KD, z - L / 2); j.scale.setScalar(1.12); j.rotation.y = r; root.add(j); }
  return { root };
}

// ------------------------------------------------------------------ Kirov class: 252 m, the last battlecruiser

export function makeKirov(): UnitModel {
  const m = mats(), L = 252, k = once('kirov', () => {
    const f: UvFrame = { length: L, halfWidth: 15 }, S: Section[] = [{ X: 1, w: 0.4, y: 12.6, top: 0.4, bot: 4, nt: 6, nb: 1.4 }, { X: 14, w: 5.2, y: 11.8, top: 0.4, bot: 11, nt: 8, nb: 1.35 }, { X: 36, w: 9.6, y: 10.9, top: 0.4, bot: 13, nt: 9, nb: 1.7 }, { X: 74, w: 13, y: 10, top: 0.4, bot: 13, nt: 9, nb: 2.3 }, { X: 125, w: 14.2, y: 9.6, top: 0.4, bot: 13, nt: 9, nb: 3 }, { X: 200, w: 13.6, y: 9.4, top: 0.4, bot: 12, nt: 9, nb: 3.2 }, { X: 224, w: 12.6, y: 9.4, top: 0.4, bot: 11, nt: 9, nb: 3 }];
    const Q: Section[] = [{ X: 222, w: 12.6, y: 6, top: 0.4, bot: 9, nt: 9, nb: 3 }, { X: 240, w: 11.6, y: 5.9, top: 0.4, bot: 8, nt: 9, nb: 3 }, { X: 252, w: 10.2, y: 5.8, top: 0.4, bot: 7, nt: 9, nb: 2.8 }];
    const hull = merge([outward(loft(S, f, 28)), outward(loft(Q, f, 24))]), y0 = (z: number) => { const a = S.findIndex((q) => q.X >= z), i = Math.max(1, a < 0 ? S.length - 1 : a), t = (z - S[i - 1].X) / (S[i].X - S[i - 1].X); return S[i - 1].y + (S[i].y - S[i - 1].y) * t + 0.47 + 0.5 * Math.max(0, 1 - z / 26); };
    const guns = HULLS.kirov!.mounts.filter((q) => q.kind === 'gun').map((q) => kashtan(q.x, q.y, q.z, q.z > 150)), F = HULLS.kirov!.mounts.find((q) => q.kind === 'flak')!;
    const dome = (y: number, z: number, s: number): G[] => [cyl(1.8, 2.3, 2.2, 16).translate(0, y, z), cyl(2.9, 2.9, 1.6, 20).rotateX(Math.PI / 2).translate(0, y + 3, z + s * 0.4), ball(2.75, 0, y + 3, z + s * 1.4), ...[-2.4, 2.4].map((x) => ball(1, x, y + 1.4, z + s * 1.6))];
    const h = [
      // From the bow: breakwater, rocket launchers, the block with the big missiles, and gun decks on both sides of it.
      ...[-1, 1].map((s) => box(9.4, 1.5, 0.35, s * 4.5, 12, 35.6, s * -0.42)), box(3, 1, 3.4, 0, 12, 43), ...[-1, 1].map((s) => tower([1.9, 90, 106, 9.8], [1.7, 91, 105, 13.6], s * 10.4)),
      // The house: three steps up to the bridge, then the pyramid with the main mast.
      tower([10.4, 111, 214, 9.8], [10, 113, 213, 14.4]), tower([8.8, 113, 142, 14.4], [8.3, 115, 141, 19.6]), tower([7.8, 117, 139, 19.6], [7.4, 119, 138, 24.6]), box(18.4, 0.9, 4.6, 0, 20.4, 121), tower([5.4, 124, 148, 24.6], [3.4, 130, 143, 37]), tower([3.4, 130, 143, 37], [2, 133, 140, 47]), cyl(1, 1.7, 7, 12).translate(0, 50, 136.6),
      tower([7.4, 142, 178, 14.4], [6.8, 143, 177, 20]), tower([5.6, 156, 175, 20], [4.2, 160, 173, 33.5]), ...lattice(1.9, 0.9, 33, 42, 167, 0.35, 3), tower([7, 178, 196, 14.4], [6, 179, 195, 21]), tower([8.4, 178, 191, 14], [8, 179, 190, 17]),
      ...dome(25.6, 121, -1), ...dome(22.2, 187, 1), ...[-1, 1].flatMap((s) => [ball(1.9, s * 6.6, 26.5, 129), ball(1.5, s * 5.4, 33, 134), ball(1.4, s * 6.4, 22.6, 151), ball(1.7, s * 8, 17, 146), box(3.4, 0.5, 3.4, s * 5.2, 31.2, 134), box(2.2, 0.5, 3, s * 6.2, 25, 129), rod([s * 1, 41, 135], [s * 8.4, 42.4, 135], 0.4), rod([s * 1, 36.5, 139], [s * 10, 37.6, 139], 0.4), box(1.9, 1.7, 7.5, s * 10.2, 15.2, 160)]),
      // The twin gun turret behind it all, and the roof over the lift of the helicopter deck.
      tower([3.2, F.z - 4.4, F.z + 3.6, 14.4], [2.4, F.z - 3.6, F.z + 2, 18.6]), cyl(3.4, 3.4, 0.6, 20).translate(0, 14.6, F.z), ...guns.flatMap((q) => q.h), ...[14, 20].map((z) => cyl(0.7, 0.8, 1.1, 10).translate(0, 12.8, z)), ...[-1, 1].flatMap((s) => [9, 17, 25].map((z) => box(0.5, 0.6, 1, s * widthAt(S, z) * 0.7, 12.7, z))), rod([0, 12.6, 3.4], [0, 17.6, 2], 0.18),
    ];
    const lid: G[] = [], drums: G[] = [];
    for (let i = 0; i < 12; i++) { const x = i % 2 ? 3 : -3, z = 48 + Math.floor(i / 2) * 4.6; drums.push(cyl(1.75, 1.75, 0.4, 16).translate(x, y0(z) + 0.3, z)); }
    for (let i = 0; i < 20; i++) lid.push(box(2.7, 0.4, 3.9, -4.9 + (i % 4) * 3.25, 11.3, 82 + Math.floor(i / 4) * 5));
    const wins = [box(15.2, 1.1, 0.3, 0, 23.2, 118.4), ...[-1, 1].map((s) => box(0.3, 1.1, 17, s * 7.6, 23.2, 128)), box(7.4, 1, 8.4, 0, 33.8, 166.6), ...[16.2, 18].map((y) => box(17.4, 0.5, 26, 0, y, 128)), box(15, 0.5, 33, 0, 17.6, 160), rod([-0.9, 16.8, F.z + 3], [-0.9, 18.4, F.z + 11.5], 0.42), rod([0.9, 16.8, F.z + 3], [0.9, 18.4, F.z + 11.5], 0.42), ...guns.flatMap((q) => q.d), box(0.3, 1.8, 2.4, 0, 9, 1.6), ...[-1, 1].map((s) => box(1.2, 1.7, 0.4, s * 2.7, 9.6, 8.4, s * -0.5))];
    return {
      mat: sides(hull, L, 13.6, '099', 40, 6.2, 4.2, '#6d7982', 5), hull: merge([hull], L / 2), h: merge(h, L / 2), d: merge(wins, L / 2),
      deck: merge([planks(S, 3, 223.6, y0), planks(Q, 223, 251, () => 6.47), box(13.4, 1, 26.4, 0, 10.7, 92.4)], L / 2), hatch: merge([...lid, ...drums], L / 2),
      w: merge([...ring(6.4, 0, 6.52, 238), box(0.5, 0.05, 6, -1.8, 6.52, 238), box(0.5, 0.05, 6, 1.8, 6.52, 238), box(3.4, 0.05, 0.5, 0, 6.52, 238)], L / 2), b: merge([-1, 1].flatMap((s) => [box(1.8, 1.1, 7, s * 10.2, 16.6, 160), box(1.4, 1, 4.4, s * 9.4, 15.2, 172)]), L / 2),
    };
  });
  const root = assemble([[k.hull, k.mat], [k.h, m.grey], [k.deck, m.deck], [k.hatch, m.hatch], [k.d, m.dark], [k.w, m.line], [k.b, m.boat]]);
  const a = spinner('kirov a', () => [...mesh(8.6, 5.4, 0, -0.9, 8), ...mesh(6.4, 3.6, 0.4, -0.7, 6).map((g) => g.rotateY(Math.PI))], m.grey, [0, 55.6, 136.6], L, 0.9), b = spinner('kirov b', () => mesh(5, 3, 0, -0.4), m.grey, [0, 43.8, 167], L, -1.3); root.add(a.m, b.m);
  return { root, update: (t) => { a.turn(t); b.turn(t); } };
}

// ------------------------------------------------------------------ Udaloy class destroyer: 163 m, two turrets ahead, two pairs of funnels

export function makeUdaloy(): UnitModel {
  const m = mats(), L = 163, k = once('udaloy', () => {
    const f: UvFrame = { length: L, halfWidth: 10 }, S: Section[] = [{ X: 0.5, w: 0.3, y: 10.8, top: 0.3, bot: 5, nt: 6, nb: 1.4 }, { X: 12, w: 3.9, y: 9.8, top: 0.3, bot: 9, nt: 8, nb: 1.4 }, { X: 32, w: 7, y: 8.4, top: 0.3, bot: 10, nt: 9, nb: 1.8 }, { X: 60, w: 9.2, y: 7.2, top: 0.3, bot: 10, nt: 9, nb: 2.6 }, { X: 100, w: 9.6, y: 6.7, top: 0.3, bot: 9, nt: 9, nb: 3 }, { X: 126, w: 9.2, y: 6.6, top: 0.3, bot: 9, nt: 9, nb: 3 }];
    const Q: Section[] = [{ X: 124, w: 9.2, y: 4.5, top: 0.3, bot: 7, nt: 9, nb: 3 }, { X: 146, w: 8.8, y: 4.4, top: 0.3, bot: 7, nt: 9, nb: 3 }, { X: 163, w: 7.8, y: 4.3, top: 0.3, bot: 5, nt: 9, nb: 2.8 }];
    const hull = merge([outward(loft(S, f, 26)), outward(loft(Q, f, 22))]), y0 = (z: number) => { const a = S.findIndex((q) => q.X >= z), i = Math.max(1, a < 0 ? S.length - 1 : a), t = (z - S[i - 1].X) / (S[i].X - S[i - 1].X); return S[i - 1].y + (S[i].y - S[i - 1].y) * t + 0.36 + 0.6 * Math.max(0, 1 - z / 26); };
    const turret = (y: number, z: number) => [tower([1.9, z - 2.8, z + 2.8, y], [1.35, z - 1.6, z + 2.3, y + 2.7]), cyl(2.2, 2.2, 0.5, 16).translate(0, y, z)], barrel = (y: number, z: number) => rod([0, y + 1.5, z - 2], [0, y + 2.5, z - 8.6], 0.36);
    const stack = (z: number) => [-1, 1].flatMap((s) => [tower([2.1, z - 4.6, z + 4.4, 11], [1.8, z - 2.6, z + 3.4, 19.6], s * 3.3)]), guns = HULLS.udaloy!.mounts.filter((q) => q.kind === 'gun').map((q) => kashtan(q.x, q.y, q.z));
    const h = [
      ...turret(8.9, 27), tower([2.9, 32.6, 45, 7.6], [2.7, 33, 45, 10.8]), ...turret(10.8, 37),
      // Four big tubes on each side under the bridge.
      ...[-1, 1].flatMap((s) => [box(3.8, 2.9, 9.6, s * 8.2, 11.4, 51, 0, 0.16)]),
      tower([8.4, 45, 66, 7.2], [7.8, 46.5, 66, 14.6]), tower([7.8, 46.5, 64, 14.6], [7.2, 48.5, 63.4, 19.6]), box(18.6, 0.7, 3.6, 0, 15.4, 49.6), tower([3.6, 52, 62, 19.6], [2.6, 54, 61, 24]), ball(1.6, 0, 25.6, 54.6), ball(1.4, -4.6, 21, 57), ball(1.4, 4.6, 21, 57),
      ...lattice(2.6, 0.9, 19.6, 38, 63.5, 0.42, 5), box(11, 0.35, 0.45, 0, 31, 63.5), box(8, 0.3, 0.4, 0, 35, 63.5), pole(0.35, 5, 0, 38, 63.5), box(5, 0.4, 5, 0, 27.4, 63.5),
      tower([7.6, 66, 124, 6.8], [7.2, 66, 123, 11.6]), ...stack(80), ...stack(105), tower([3.6, 88, 97, 11.6], [3.2, 89, 96, 13.6]), ...lattice(2.4, 1, 13.6, 32, 97.6, 0.4, 5), box(9, 0.35, 0.45, 0, 26, 97.6), tower([2, 111.5, 117, 11.6], [1.7, 112, 116.4, 15.4]), ball(1.5, 0, 16.6, 114.2),
      // The hangar for two helicopters, and a crane beside the after funnels.
      tower([7.8, 123, 141, 4.6], [7.3, 123, 140, 11.8]), rod([-6.2, 11.6, 95], [-6.6, 19.4, 88], 0.45), rod([6.2, 11.6, 95], [6.6, 19.4, 88], 0.45), ...guns.flatMap((q) => q.h), ...[-1, 1].flatMap((s) => [box(1.9, 1.5, 8.4, s * 8.1, 8.2, 116)]), box(6, 1.1, 0.3, 0, 10.4, 20.6), rod([0, 11, 2], [0, 15.4, 1], 0.15),
    ];
    const d = [barrel(8.9, 27), barrel(10.8, 37), box(14.8, 1, 0.3, 0, 18.3, 47.9), ...[-1, 1].map((s) => box(0.3, 1, 13, s * 7.42, 18.3, 55)), ...[80, 105].flatMap((z) => [-1, 1].map((s) => box(3, 0.7, 5.2, s * 3.3, 19.6, z + 0.4))), ...[-1, 1].map((s) => box(5.6, 5.4, 0.3, s * 3.6, 7.9, 140.6)), ...[-1, 1].flatMap((s) => [-0.9, 0.9].flatMap((x) => [-0.65, 0.75].map((y) => cyl(0.62, 0.62, 0.3, 12).rotateX(Math.PI / 2 + 0.16).translate(s * 8.2 + x, 12.2 + y, 46.1)))), box(14.9, 0.45, 48, 0, 9.6, 95), ...guns.flatMap((q) => q.d), ...[-1, 1].map((s) => box(0.9, 1.4, 0.3, s * 1.9, 8, 6.6, s * -0.5))];
    const lids = [[13, 9.9], [16, 9.7], [19, 9.5]].flatMap(([z, y]) => (z === 16 ? [-2.2, 2.2] : [0]).map((x) => cyl(1.05, 1.05, 0.5, 14).translate(x, y + 0.2, z))).concat([-1.7, 1.7].flatMap((x) => [90.6, 94].map((z) => cyl(1.05, 1.05, 0.4, 14).translate(x, 13.8, z))));
    return {
      mat: sides(hull, L, 11.6, '605', 30, 5.4, 3.2, '#75818a', 13), hull: merge([hull], L / 2), h: merge(h, L / 2), d: merge(d, L / 2), hatch: merge(lids, L / 2), deck: merge([planks(S, 2, 125.6, y0), planks(Q, 125, 162.4, () => 4.86)], L / 2),
      w: merge([...ring(5.6, 0, 4.92, 151), box(12, 0.05, 0.35, 0, 4.92, 143), box(0.35, 0.05, 16, 0, 4.92, 152)], L / 2), b: merge([-1, 1].flatMap((s) => [box(1.7, 1.3, 6.6, s * 8.3, 9.4, 70), box(1, 0.9, 7, s * 7, 12.4, 122)]), L / 2),
    };
  });
  const root = assemble([[k.hull, k.mat], [k.h, m.grey], [k.deck, m.deck], [k.hatch, m.hatch], [k.d, m.dark], [k.w, m.line], [k.b, m.boat]]);
  const a = spinner('udaloy a', () => [...mesh(5.6, 2.2, 0, -0.5), ...mesh(5.6, 2.2, 0, -0.5).map((g) => g.rotateY(Math.PI))], m.grey, [0, 41.2, 63.5], L, 1.5), b = spinner('udaloy b', () => mesh(6, 3.6, 0, -0.4), m.grey, [0, 34.2, 97.6], L, -1.1); root.add(a.m, b.m);
  return { root, update: (t) => { a.turn(t); b.turn(t); } };
}

// ------------------------------------------------------------------ Oscar II class: 154 m, caught on the surface

export function makeOscar(): UnitModel {
  const m = mats(), L = 154, k = once('oscar', () => {
    const f: UvFrame = { length: L, halfWidth: 10 }, S: Section[] = [{ X: 0, w: 0.3, y: -2.8, top: 0.3, bot: 0.3 }, { X: 0.5, w: 2.3, y: -2.8, top: 2.2, bot: 2.2 }, { X: 1.8, w: 4.2, y: -2.8, top: 4, bot: 4 }, { X: 5, w: 6.5, y: -2.8, top: 6.3, bot: 5.4 }, { X: 11, w: 8.1, y: -2.9, top: 7.9, bot: 6 }, { X: 24, w: 9, y: -3, top: 8.8, bot: 6 }, { X: 104, w: 9.1, y: -3, top: 8.9, bot: 6 }, { X: 124, w: 7.2, y: -3, top: 7.2, bot: 5 }, { X: 140, w: 4, y: -3.2, top: 4.4, bot: 4 }, { X: 154, w: 0.6, y: -3.4, top: 0.8, bot: 0.8 }];
    const hull = outward(loft(S, f, 32), 0, -3);
    // A long low casing along the top, and the sail: rounded at the front, tapering at the back.
    const casing = outward(loft([{ X: 9, w: 0.4, y: 4, top: 0.5, bot: 2 }, { X: 18, w: 3.4, y: 4.6, top: 1.5, bot: 3, nt: 3.4 }, { X: 104, w: 3.6, y: 4.8, top: 1.6, bot: 3, nt: 3.4 }, { X: 124, w: 1.8, y: 3.4, top: 1, bot: 3 }, { X: 132, w: 0.2, y: 1.6, top: 0.3, bot: 2 }], f, 20), 0, 3);
    const sail = outward(loft([{ X: 29.4, w: 0.15, y: 8, top: 4.6, bot: 3, nt: 5, nb: 5 }, { X: 29.9, w: 1.1, y: 8.2, top: 5.3, bot: 4, nt: 5, nb: 6 }, { X: 31.2, w: 1.95, y: 8.5, top: 5.9, bot: 4, nt: 5, nb: 6 }, { X: 33.6, w: 2.55, y: 8.7, top: 6.3, bot: 4, nt: 5, nb: 6 }, { X: 38, w: 2.9, y: 8.8, top: 6.6, bot: 4, nt: 5, nb: 6 }, { X: 50, w: 2.7, y: 8.8, top: 6.5, bot: 4, nt: 5, nb: 6 }, { X: 58, w: 1.5, y: 8.4, top: 5.6, bot: 4, nt: 4, nb: 6 }, { X: 62, w: 0.2, y: 7.6, top: 3.4, bot: 3, nt: 4, nb: 6 }], f, 22), 0, 9);
    const fin = slab([[139, -2], [143, 8.4], [149.4, 8.4], [151, -2]], 0.55), t = box(5.6, 0.5, 3.6, 0, 8.4, 146.4), plane: SurfaceDef = { rootLE: [3, -1.6, 137], tipLE: [9.6, -1.6, 142], tipTE: [9.6, -1.6, 146], rootTE: [2, -1.6, 147], thick: 0.7 };
    // The lids over the big missiles: six on each side, lying along the round of the hull.
    const lids: G[] = []; for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const a = 0.72, z = 50 + i * 9.4, q = box(4.4, 0.16, 7.6, 0, 9.02, 0); q.rotateZ(-s * a); q.translate(0, -3, z); lids.push(q); }
    const rim: G[] = []; for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const a = 0.72, z = 50 + i * 9.4, q = box(5, 0.1, 8.4, 0, 8.96, 0); q.rotateZ(-s * a); q.translate(0, -3, z); rim.push(q); }
    const masts = [rod([0, 15, 41], [0, 21.4, 41], 0.55), rod([0.5, 15, 44.6], [0.5, 20, 44.6], 0.42), rod([-0.6, 15, 47.4], [-0.6, 23, 47.4], 0.3), rod([0.2, 15, 50.4], [0.2, 18.4, 50.4], 0.8)];
    const crew = [-0.8, 0.7].map((x, i) => cyl(0.32, 0.36, 1.8, 8).translate(x, 16.2, 35.6 + i * 1.2));
    const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2, r = i % 2 ? 0.42 : 1.05; return new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r); }));
    return {
      b: merge([hull, casing, sail, fin, t, ...both(surface(plane, f)), ...masts], L / 2), d: merge([...rim, ...crew, box(4.6, 0.8, 0.4, 0, 13.4, 31.6)], L / 2), l: merge(lids, L / 2), r: merge([-1, 1].map((s) => new THREE.ShapeGeometry(star).rotateY((s * Math.PI) / 2).translate(s * 3, 11.4, 41)), L / 2),
      w: merge([...[-1, 1].flatMap((s) => [0, 1, 2, 3, 4].map((i) => box(0.1, 0.25, 0.8, s * 2.96, 7 + i * 1.2, 34.6))), box(0.4, 0.06, 7, 0, 6.45, 72), box(3, 0.06, 0.4, 0, 6.45, 72)], L / 2),
    };
  });
  return { root: assemble([[k.b, m.rubber], [k.d, m.dark], [k.l, m.lid], [k.w, m.white], [k.r, m.red]]) };
}

// ------------------------------------------------------------------ Ka-29: 11.3 m, two rotors turning against each other, no tail rotor

/** Where the exhausts are, on both sides of the engine house. */
export const HELIX_EXHAUSTS: [number, number, number][] = [[-1.0, 1.55, 1.2], [1.0, 1.55, 1.2]];
export function makeHelix(): UnitModel {
  const m = mats(), k = once('helix', () => {
    const f: UvFrame = { length: 11.3, halfWidth: 3 }, c = 4.5, L = 11.3;
    const nose: Section[] = [{ X: 0, w: 0.5, y: -0.5, top: 0.34, bot: 0.4, nt: 3, nb: 3 }, { X: 0.35, w: 1.0, y: -0.42, top: 0.66, bot: 0.72, nt: 3, nb: 3.4 }, { X: 1.2, w: 1.2, y: -0.2, top: 1.0, bot: 1.06, nt: 3.2, nb: 4 }, { X: 2.4, w: 1.25, y: -0.1, top: 1.12, bot: 1.2, nt: 4, nb: 4.6 }, { X: 6.4, w: 1.25, y: -0.1, top: 1.12, bot: 1.2, nt: 4, nb: 4.6 }, { X: 7.8, w: 0.92, y: 0.1, top: 0.86, bot: 1.04, nt: 3.4, nb: 3.6 }, { X: 9.4, w: 0.42, y: 0.3, top: 0.42, bot: 0.52, nt: 2.8, nb: 2.8 }, { X: L, w: 0.24, y: 0.36, top: 0.24, bot: 0.28 }], body = loft(nose, f, 26);
    // The windows are the skin of the nose itself, a little further out, with the posts between them left open.
    const panes = cut(outward(loft(nose.slice(0, 4).map((q) => ({ ...q, w: q.w + 0.025, top: q.top + 0.025, bot: q.bot + 0.025 })), f, 72, { smooth: 14 })), (x, y, X) => X > 0.13 && X < 1.95 && y > -0.42 + X * 0.3 && y < 0.02 + X * 0.62 && y < 0.74 && Math.abs(x) > 0.045 && Math.abs(Math.abs(x) - 0.62 - X * 0.12) > 0.05 && Math.abs(X - 1.28) > 0.05 || (X > 0.05 && X < 0.34 && y < -0.42 && y > -0.82 && Math.abs(x) > 0.18 && Math.abs(x) < 0.7));
    const engine = loft([{ X: 1.7, w: 0.9, y: 1.2, top: 0.4, bot: 0.4, nt: 3, nb: 5 }, { X: 2.4, w: 1.0, y: 1.2, top: 0.62, bot: 0.5, nt: 3, nb: 5 }, { X: 5.4, w: 0.98, y: 1.2, top: 0.62, bot: 0.5, nt: 3, nb: 5 }, { X: 7.2, w: 0.7, y: 1.1, top: 0.34, bot: 0.5, nt: 3, nb: 4 }, { X: 7.9, w: 0.3, y: 0.96, top: 0.1, bot: 0.4 }], f, 20);
    const fin: SurfaceDef = { rootLE: [1.75, -0.62, 9.55], tipLE: [1.92, 1.42, 9.75], tipTE: [1.92, 1.36, 11.1], rootTE: [1.75, -0.62, 11.2], thick: 0.16, tipThick: 0.12 }, stab = box(3.6, 0.12, 0.95, 0, 0.34, 10.4);
    const wheel = (r: number, x: number, y: number, z: number) => tube(r, r, 0.26, 0, 0, 0, 14).rotateY(Math.PI / 2).translate(x, y, z), pod = (x: number, z: number) => [tube(0.27, 0.27, 1.6, x, -0.55, z, 14), tube(0.12, 0.27, 0.22, x, -0.55, z - 0.9, 14)];
    const legs = [-1, 1].flatMap((s) => [rod([s * 1.0, -0.9, 1.7], [s * 0.95, -1.75, 1.7], 0.12), rod([s * 1.2, 0.4, 5.6], [s * 1.7, -1.55, 5.7], 0.12), rod([s * 1.2, -0.7, 4.6], [s * 1.7, -1.5, 5.6], 0.1), rod([s * 1.2, 0.9, 3.9], [s * 2.2, -0.2, 4.6], 0.09), box(1.3, 0.12, 1.5, s * 1.8, -0.2, 4.7)]);
    const blade = (i: number, turn: number) => { const b = box(0.46, 0.05, 7.6, 0, 0, 4.15); b.rotateY((i / 3) * Math.PI * 2 + turn); return b; };
    const paint = canvasTexture(512, 512, (x) => { x.fillStyle = '#7f96a6'; x.fillRect(0, 0, 512, 512); let r = 61; const q = () => ((r = (r * 16807) % 2147483647) / 2147483647); for (const col of ['#46586a', '#5d7183', '#46586a']) { x.fillStyle = col; for (let i = 0; i < 7; i++) { x.beginPath(); const a = q() * 512, b = q() * 512; for (let j = 0; j < 9; j++) { const w = (j / 9) * 6.28, e = 26 + q() * 52; x.lineTo(a + Math.cos(w) * e * 1.5, b + Math.sin(w) * e); } x.fill(); } } weather(x, 512, 512, 1.2, 61); });
    return {
      body: painted(merge([outward(body), outward(engine, 0, 1.2), ...both(surface(fin, f)), stab, ...legs, cyl(0.14, 0.22, 2.0, 12).translate(0, 2.4, 4.35), cyl(0.3, 0.4, 0.3, 12).translate(0, 1.95, 4.35), box(0.2, 0.5, 0.3, 0, 1.6, 6.6), tube(0.42, 0.42, 0.5, 0, -1.36, 1.4, 14)], c), 8.5),
      d: merge([...[-1, 1].flatMap((s) => [...pod(s * 2.1, 4.7), wheel(0.32, s * 0.95, -1.85, 1.7), wheel(0.44, s * 1.75, -1.7, 5.7), tube(0.34, 0.3, 0.2, s * 0.46, 1.42, 1.66, 16), tube(0.24, 0.26, 0.5, s * 0.98, 1.5, 5.5, 12).rotateY(0)]), rod([0.7, -0.7, -0.3], [0.7, -0.7, 0.6], 0.1)], c),
      g: merge([panes], c),
      rotor: merge([...[0, 1, 2].map((i) => blade(i, 0)), cyl(0.3, 0.34, 0.24, 12)]), other: merge([...[0, 1, 2].map((i) => blade(i, 0.5)), cyl(0.3, 0.34, 0.24, 12)]), disc: new THREE.CircleGeometry(7.95, 40).rotateX(-Math.PI / 2), paint: std({ map: paint, roughness: 0.7 }), glass: std({ color: 0x0c1418, roughness: 0.12, metalness: 0.7 }),
      haze: new THREE.MeshBasicNodeMaterial({ color: 0x11140f, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    };
  });
  const root = assemble([[k.body, k.paint], [k.d, m.dark], [k.g, k.glass]]), up = new THREE.Mesh(k.rotor, m.dark), low = new THREE.Mesh(k.other, m.dark); up.position.set(0, 3.35, -0.15); low.position.set(0, 2.05, -0.15); up.castShadow = low.castShadow = true;
  const haze = [3.35, 2.05].map((y) => { const d = new THREE.Mesh(k.disc, k.haze); d.position.set(0, y, -0.15); return d; }); root.add(up, low, ...haze);
  return { root, update: (t) => { up.rotation.y = t * 28; low.rotation.y = -t * 28; } };
}
