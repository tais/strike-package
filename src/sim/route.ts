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
    for (const t of turns) { this.draw(t.s - this.pen.s, 0); this.turn((t.angle * Math.PI) / 180, t.r); }
    this.draw(end - this.pen.s, 0);
  }
  /** Where the line has got to. */
  protected pen = { s: 0, x: 0, z: 0, h: 0 };
  protected draw(d: number, k: number) { if (d < 1e-6) return; const leg = { s0: this.pen.s, s1: this.pen.s + d, x: this.pen.x, z: this.pen.z, h: this.pen.h, k }; this.legs.push(leg); this.pen = { s: leg.s1, ...along(leg, leg.s1) }; }
  protected turn(a: number, r: number) { this.draw(Math.abs(a) * r, Math.sign(a) / r); }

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

/**
 * One stage of an attack that goes around a point. It passes the middle `c` metres to the side on both ways, flies on for `a`
 * metres and comes back in a turn with radius `r`. With `cross` it is a figure of eight straight over the middle, at that angle.
 */
export interface Lap { r: number; c?: number; a?: number; cross?: number; text?: string }
/** Half a lap: the straight past the middle and the turn after it. `from` is how far before the middle the straight begins. */
interface Half { s: number; from: number; lap: number; right: boolean; legs: number; pen: Spot & { s: number }; /** Where the straight ends and the turn begins. */ out: number }

/** A route in stages: around and around at one distance, until it is told to go on to the next. The line is only drawn a few turns ahead. */
export class Rounds extends Route {
  readonly laps: Lap[]; readonly halves: Half[] = [];
  /** The stage it is flying, or on its way to. */
  lap = 0;
  /** `plan` lists the stage of every half lap, for a drawing of the whole attack. */
  constructor(laps: Lap[], start: number, plan?: number[]) {
    super([], 0); this.laps = laps; this.halves.push({ s: 0, from: start, lap: 0, right: false, legs: 0, pen: { ...this.pen }, out: 0 });
    if (plan) for (const lap of plan.slice(1)) this.add(lap); else this.keep(0);
  }
  /** Which half lap a point of the line belongs to. */
  half(s: number) { let i = this.halves.length - 1; while (i && this.halves[i].s > s) i--; return i; }
  /** Draws on as the jet gets there. */
  keep(s: number) { while (this.halves.length - this.half(s) < 5) this.add(this.lap); }
  /** On to another stage, from the next turn that has not begun yet. */
  go(s: number, lap: number) {
    let i = this.half(s); if (s > this.halves[i].out - 1) i++;
    const h = this.halves[i]; this.halves.length = i + 1; this.legs.length = h.legs; this.pen = { ...h.pen }; this.lap = lap; this.keep(s);
  }
  /** Finishes the last half lap and turns into the next one. */
  private add(lap: number) {
    const h = this.halves[this.halves.length - 1], L = this.laps[h.lap], N = this.laps[lap], f = ((N.cross ?? 0) * Math.PI) / 180, side = h.right ? 1 : -1;
    let past: number, from: number, bend: () => void, right = false;
    if (N.cross && L.cross) { past = from = N.r / Math.tan(f); bend = () => this.turn(side * (Math.PI + 2 * f), N.r); right = !h.right; }
    else if (N.cross) { from = (N.r * (1 + Math.cos(f)) - L.c!) / Math.sin(f); past = N.r * Math.sin(f) + from * Math.cos(f); bend = () => this.turn(-Math.PI - f, N.r); right = true; }
    else {
      // Closer together than one turn is wide, so it swings out a little first.
      const gap = (L.c! + N.c!) / 2, r = Math.max(N.r, gap), out = Math.acos(gap / r); past = L.a!; from = past + 2 * r * Math.sin(out); bend = () => { this.turn(out, r); this.turn(-Math.PI - out, r); };
    }
    this.draw(h.from + past, 0); h.out = this.pen.s; bend();
    this.halves.push({ s: this.pen.s, from, lap, right, legs: this.legs.length, pen: { ...this.pen }, out: Infinity });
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
