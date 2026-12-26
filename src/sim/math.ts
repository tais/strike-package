export interface V3 { x: number; y: number; z: number }

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Exponential approach that behaves the same at any frame rate. */
export const damp = (v: number, target: number, tau: number, dt: number) =>
  target + (v - target) * Math.exp(-dt / tau);
export const dist3 = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const dist2 = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.z - b.z);
export const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export type Rng = () => number;
export function makeRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotate unit vector `d` toward unit vector `t` by at most `maxAngle`; returns the angle turned. */
export function turnToward(d: V3, t: V3, maxAngle: number): number {
  const dot = clamp(d.x * t.x + d.y * t.y + d.z * t.z, -1, 1);
  const ang = Math.acos(dot);
  if (ang < 1e-5) return 0;
  const a = Math.min(ang, maxAngle);
  let ox = t.x - d.x * dot, oy = t.y - d.y * dot, oz = t.z - d.z * dot;
  let ol = Math.hypot(ox, oy, oz);
  if (ol < 1e-6) { ox = 0; oy = 1; oz = 0; ol = 1; }
  const c = Math.cos(a), s = Math.sin(a) / ol;
  d.x = d.x * c + ox * s; d.y = d.y * c + oy * s; d.z = d.z * c + oz * s;
  const n = Math.hypot(d.x, d.y, d.z);
  d.x /= n; d.y /= n; d.z /= n;
  return a;
}
