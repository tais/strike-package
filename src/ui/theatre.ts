import { MISSIONS } from '../sim/data.ts';
import { missionMap } from '../sim/map.ts';
import { clamp, smooth } from '../sim/math.ts';
import { LAST, type War } from '../campaign.ts';

const W = 800, H = 560;
/** Where each mission lies on the campaign map, as shares of its width and height. */
export const PINS: Record<string, [number, number]> = { 'radar-belt': [0.68, 0.17], 'bomber-intercept': [0.2, 0.1], 'convoy': [0.79, 0.83], 'fleet-attack': [0.235, 0.31], 'b52-escort': [0.5, 0.79], 'depot-raid': [0.7, 0.51] };
export const HOME: [number, number] = [0.13, 0.66];
let base: HTMLCanvasElement | null = null;

/** The whole region: sea in the west, snowy mountains in the north, farmland around the depot, desert in the south-east. */
function paint() {
  const w = W / 2, h = H / 2, land = missionMap(MISSIONS[LAST]).land, lo = document.createElement('canvas'); lo.width = w; lo.height = h; const g = lo.getContext('2d')!, d = g.createImageData(w, h), hs = new Float32Array((w + 1) * (h + 1)), sand = new Float32Array(hs.length);
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
    const u = i / w, v = j / h, n = land.fbm(u * 5 + 3, v * 3.6 + 9, 5), coast = u - (0.36 + 0.05 * Math.sin(v * 5 + 0.6) + 0.09 * n), o = j * (w + 1) + i;
    const isle = Math.max(0.05 - Math.hypot(u - 0.27, (v - 0.44) * 0.7), 0.035 - Math.hypot(u - 0.09, (v - 0.4) * 0.7), 0.04 - Math.hypot(u - 0.25, (v - 0.86) * 0.7)) + 0.05 * n + 0.045 * land.fbm(u * 19 + 7, v * 13, 3), dist = Math.max(coast, isle);
    const alps = Math.exp(-(((v - 0.17 - 0.06 * Math.sin(u * 7)) / 0.13) ** 2)) * smooth(0.02, 0.2, coast), dry = smooth(0.55, 0.78, v + 0.18 * (u - 0.6) + 0.08 * n) * smooth(0.05, 0.2, coast);
    hs[o] = dist < 0 ? dist * 100 : 8 + 26 * Math.max(0, n) + alps * (70 + 90 * land.fbm(u * 14, v * 10, 4)) + dry * 34 * Math.max(0, land.fbm(u * 11 + 40, v * 8, 4) + 0.25); sand[o] = dry;
  }
  const green = [[226, 228, 200], [231, 224, 188], [222, 203, 160], [205, 184, 150]], alp = [[214, 222, 196], [200, 203, 190], [198, 202, 202], [238, 241, 243]], dune = [[233, 224, 194], [229, 212, 174], [217, 189, 146], [198, 162, 117]];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const q = j * (w + 1) + i, z = hs[q], r = hs[q + 1], b = hs[q + w + 1], o = (j * w + i) * 4; let c: number[];
    if (z < 0) c = z < -5 ? [178, 206, 211] : [200, 221, 222];
    else { const k = z < 16 ? 0 : z < 34 ? 1 : z < 66 ? 2 : 3, set = z > 40 && sand[q] < 0.4 ? alp : green, s = clamp(sand[q], 0, 1), sh = 1 + clamp((r - z + (z - b)) * 0.016, -0.26, 0.16); c = set[k].map((x, m) => Math.min(255, (x + (dune[k][m] - x) * s) * sh)); }
    if ((z < 0) !== (r < 0) || (z < 0) !== (b < 0)) c = [58, 92, 104];
    d.data.set([...c, 255], o);
  }
  g.putImageData(d, 0, 0); const out = document.createElement('canvas'); out.width = W; out.height = H; const x = out.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(lo, 0, 0, W, H); return out;
}

/** Draws the map with the way to each target, and what each finished mission does for the last one. */
export function drawTheatre(el: HTMLCanvasElement, war: War, chosen: string) {
  el.width = W; el.height = H; const c = el.getContext('2d')!; c.drawImage((base ??= paint()), 0, 0);
  const at = ([x, y]: [number, number]): [number, number] => [x * W, y * H], [hx, hy] = at(HOME), [lx, ly] = at(PINS[LAST]);
  c.lineCap = 'round';
  for (const id of Object.keys(PINS)) {
    const [x, y] = at(PINS[id]), on = id === chosen, done = war.done.includes(id);
    // The flight out, bent so the lines keep apart.
    c.strokeStyle = on ? '#1b2322' : 'rgba(27,35,34,0.35)'; c.lineWidth = on ? 4 : 2.4; c.setLineDash([11, 9]); c.beginPath(); c.moveTo(hx, hy); c.quadraticCurveTo((hx + x) / 2, (hy + y) / 2 - 34, x, y); c.stroke(); c.setLineDash([]);
    if (id === LAST) continue;
    // Its help for the last mission: an arrow that fills in once it is won.
    const a = Math.atan2(ly - y, lx - x), d = Math.hypot(lx - x, ly - y), x0 = x + Math.cos(a) * 46, y0 = y + Math.sin(a) * 46, x1 = x + Math.cos(a) * (d - 52), y1 = y + Math.sin(a) * (d - 52);
    c.strokeStyle = c.fillStyle = done ? '#2f6b45' : 'rgba(163,25,91,0.5)'; c.lineWidth = done ? 7 : 3; if (!done) c.setLineDash([3, 8]); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.moveTo(x1 + Math.cos(a) * 16, y1 + Math.sin(a) * 16); for (const s of [-1, 1]) c.lineTo(x1 + Math.cos(a + (s * Math.PI) / 2) * 10, y1 + Math.sin(a + (s * Math.PI) / 2) * 10); c.fill();
  }
  // The carrier.
  c.save(); c.translate(hx, hy); c.rotate(-0.5); c.fillStyle = '#1d4f8a'; c.strokeStyle = '#f0ead6'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, -24); c.lineTo(9, -12); c.lineTo(9, 22); c.lineTo(-7, 22); c.lineTo(-11, 2); c.lineTo(-7, -12); c.closePath(); c.stroke(); c.fill(); c.restore();
}
