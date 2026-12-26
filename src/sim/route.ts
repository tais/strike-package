import { wrapAngle } from './math.ts';

/** A bend in the route: where it starts, how far it turns (degrees, right is positive) and its radius. */
export interface Turn { s: number; angle: number; r: number }
export interface Spot { x: number; z: number; h: number }
interface Leg { s0: number; s1: number; x: number; z: number; h: number; k: number }

/**
 * The line the camera flies along, on the map. Headings run clockwise from
 * north, and north is -z. A route can bend, and can end in a loop flown for ever.
 */
export class Route {
  readonly legs: Leg[] = [];
  readonly loop: { from: number; to: number } | null;

  constructor(turns: Turn[], end: number, loop: { from: number; to: number } | null = null) {
    this.loop = loop;
    let s = 0, x = 0, z = 0, h = 0;
    const push = (s1: number, k: number) => {
      if (s1 - s < 1e-6) return;
      const leg = { s0: s, s1, x, z, h, k }; this.legs.push(leg);
      const e = along(leg, s1); x = e.x; z = e.z; h = e.h; s = s1;
    };
    for (const t of turns) { push(t.s, 0); const a = (t.angle * Math.PI) / 180; push(t.s + Math.abs(a) * t.r, Math.sign(a) / t.r); }
    push(end, 0);
  }

  /** Distance along the drawn line, with laps folded back onto the loop. */
  fold(s: number) { const l = this.loop; return l && s > l.to ? l.from + ((s - l.from) % (l.to - l.from)) : s; }
  private leg(s: number) { for (const l of this.legs) if (s < l.s1) return l; return this.legs[this.legs.length - 1]; }
  at(s: number): Spot { const f = this.fold(s); return along(this.leg(f), f); }
  /** How sharply the route bends here, as heading change per metre. */
  bend(s: number) { const f = this.fold(s); return this.leg(f).k; }
  /** From distance and offset to the map. */
  toMap(u: number, s: number): Spot { const p = this.at(s); return { x: p.x + Math.cos(p.h) * u, z: p.z + Math.sin(p.h) * u, h: p.h }; }

  /** The nearest point of the route: offset to its right, and distance along it. */
  near(x: number, z: number): [number, number] {
    let bu = 1e9, bs = 0;
    const n = this.legs.length;
    for (let i = 0; i < n; i++) {
      const l = this.legs[i];
      let u: number, s: number;
      const c = Math.cos(l.h), q = Math.sin(l.h), dx = x - l.x, dz = z - l.z;
      if (!l.k) {
        const f = q * dx - c * dz; u = c * dx + q * dz; s = l.s0 + f;
        if ((s < l.s0 && i) || (s > l.s1 && i < n - 1)) continue;
      } else {
        // Centre of the bend lies to the right of the route for a right turn.
        const r = 1 / l.k, cx = l.x + c * r, cz = l.z + q * r, ex = x - cx, ez = z - cz, sg = Math.sign(l.k);
        const h = Math.atan2(-ez * sg, -ex * sg), a = wrapAngle(h - l.h) * sg, turn = (l.s1 - l.s0) * Math.abs(l.k);
        const b = a < -0.0001 ? a + Math.PI * 2 : a; if (b > turn) continue;
        u = sg * (Math.abs(r) - Math.hypot(ex, ez)); s = l.s0 + b / Math.abs(l.k);
      }
      if (Math.abs(u) < Math.abs(bu)) { bu = u; bs = s; }
    }
    return [bu, bs];
  }
}
function along(l: Leg, s: number): Spot {
  const d = s - l.s0;
  if (!l.k) return { x: l.x + Math.sin(l.h) * d, z: l.z - Math.cos(l.h) * d, h: l.h };
  const h = l.h + l.k * d;
  return { x: l.x + (Math.cos(l.h) - Math.cos(h)) / l.k, z: l.z + (Math.sin(l.h) - Math.sin(h)) / l.k, h };
}

/**
 * The simulation thinks in "ahead" and "to the side". This converts between that
 * and the map: x is right of the route, -z is ahead, and the point (0, -s) is
 * where the route is at distance s. While the route bends, the frame turns with it.
 */
export class Frame {
  s = 0; x = 0; z = 0; h = 0; c = 1; q = 0;
  set(route: Route, s: number) { const p = route.at(s); this.s = s; this.x = p.x; this.z = p.z; this.h = p.h; this.c = Math.cos(p.h); this.q = Math.sin(p.h); return this; }
  copy(f: Frame) { Object.assign(this, f); return this; }
  mapX(x: number, z: number) { return this.x + this.c * x - this.q * (z + this.s); }
  mapZ(x: number, z: number) { return this.z + this.q * x + this.c * (z + this.s); }
  localX(X: number, Z: number) { return this.c * (X - this.x) + this.q * (Z - this.z); }
  localZ(X: number, Z: number) { return -this.s - this.q * (X - this.x) + this.c * (Z - this.z); }
}
