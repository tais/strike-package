import { clamp, wrapAngle } from './math.ts';

/** A bend in the route: where it starts, how far it turns (degrees, right is positive) and its radius. */
export interface Turn { s: number; angle: number; r: number }
export interface Spot { x: number; z: number; h: number }
/** Metres a tight turn takes to build up, and in how many steps. */
export const EASE = 240; const STEPS = 8;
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
    // The tight turns of a route that circles build up and ease out. The wide bends on the way to a target are gentle enough.
    for (const t of turns) { const a = (t.angle * Math.PI) / 180, q = loop ? EASE : 0; this.draw(t.s - q / 2 - this.pen.s, 0); this.turn(a, t.r, q); }
    this.draw(end - this.pen.s, 0);
  }
  /** Where the line has got to. */
  protected pen = { s: 0, x: 0, z: 0, h: 0 };
  protected draw(d: number, k: number) { if (d < 1e-6) return; const leg = { s0: this.pen.s, s1: this.pen.s + d, x: this.pen.x, z: this.pen.z, h: this.pen.h, k }; this.legs.push(leg); this.pen = { s: leg.s1, ...along(leg, leg.s1) }; }
  /** A turn of so many radians. Over the first and the last `q` metres it tightens and opens up in small steps, as a jet that rolls in and out. */
  protected turn(a: number, r: number, q = 0) {
    const k = Math.sign(a) / r, L = Math.abs(a) * r; q = Math.min(q, L * 0.8);
    if (q) for (let i = 0; i < STEPS; i++) this.draw(q / STEPS, (k * (i + 0.5)) / STEPS);
    this.draw(L - q, k);
    if (q) for (let i = STEPS; i--; ) this.draw(q / STEPS, (k * (i + 0.5)) / STEPS);
  }

  /** Distance along the drawn line, with laps folded back onto the loop. */
  fold(s: number) { const l = this.loop; return l && s > l.to ? l.from + ((s - l.from) % (l.to - l.from)) : s; }
  private leg(s: number) { for (const l of this.legs) if (s < l.s1) return l; return this.legs[this.legs.length - 1]; }
  at(s: number): Spot { const f = this.fold(s); return along(this.leg(f), f); }
  /** How sharply the route bends here, as heading change per metre. */
  bend(s: number) { const f = this.fold(s); return this.leg(f).k; }
  /** Whether the jet hurries here: with nothing to shoot at in a tight turn, it opens the throttle and sweeps around. */
  fast(s: number) { return !!this.loop && this.bend(s + 110) !== 0; }
  /** Whether it bends here because there is nothing to attack: the place for fighters and helicopters to come for the jet itself. */
  turning(s: number) { return this.bend(s) !== 0; }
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

/** One stage of an attack: the radius of its turns, how far the jet flies on behind a target before it turns, and what the radio says when the stage begins. */
export interface Lap { r: number; out: number; text?: string }
/** Something to attack: its stage, and where on the map it will be in so many seconds. */
export interface Aim { id: number; stage: number; at(t: number): [number, number] }
/** One attack run: a straight that starts at `s` and passes over its target at `over`. The turn to the next run begins at `out`. */
interface Run { s: number; over: number; out: number; aim: number; lap: number; /** It goes straight on from the last run, without a turnaround. */ on: boolean; /** The turn behind it has been settled, and how sharp that is. */ set: boolean; k: number }

/** How long a run at a target has to be at least, how far it keeps from ships whose turn has not come, and how soon behind a target it can bend to the next. */
const RUN_IN = 520, CLEAR = 560, PAST = 110;
/** A pair is two ships that lie in line, at most so far off and so far apart, so that one pass covers both. */
const LINE = 0.5, PAIR = [400, 1300];

/**
 * A route of attack runs: straight over a target, on to the next one if that lies ahead, and otherwise around and back. The turn
 * is only settled once the target has been passed, or has sunk, so every run leads to something that is still afloat.
 */
export class Rounds extends Route {
  readonly laps: Lap[]; readonly runs: Run[] = []; aims: Aim[] = [];
  /** The stage it is flying: the first one that has targets left. */
  lap = 0;
  /** Speed of the jet, to meet a moving target. */
  pace = 90;
  /** A slow jet turns tighter, or it would be on its way for ever. */
  tight = 1;
  constructor(laps: Lap[], start: number) {
    super([], 0); this.laps = laps; this.runs.push({ s: 0, over: start, out: start + PAST, aim: -1, lap: 0, on: false, set: false, k: 0 }); this.draw(this.runs[0].out, 0);
  }
  /** Which run a point of the line belongs to; the turn behind a run still counts as that run. */
  run(s: number) { let i = this.runs.length - 1; while (i && this.runs[i].s > s) i--; return i; }
  /** The runs that begin behind a turnaround. */
  passes() { return this.runs.filter((h) => !h.on); }

  /** From just behind the last ship of a pass until the next pass begins. */
  fast(s: number) { const i = this.run(s), n = this.runs[i + 1]; return s > this.runs[i].over + 160 && (!n || (!n.on && s < n.s - 100)); }
  turning(s: number) { const i = this.run(s), n = this.runs[i + 1]; return !!n && !n.on && s > this.runs[i].out; }

  /** Plans on from distance `s`, with what is still afloat. */
  plan(s: number, aims: Aim[]) {
    this.aims = aims; if (!aims.length) return;
    this.lap = Math.min(...aims.map((a) => a.stage)); if (this.runs[0].aim < 0) this.runs[0].aim = this.first();
    const i = this.run(s), h = this.runs[i], n = this.runs[i + 1], afloat = (id: number) => aims.some((a) => a.id === id);
    // Halfway around, with the next target gone already: the turn goes on to another one.
    if (s > h.out) { if (n && !afloat(n.aim)) this.redo(i, s, s + 40, true); }
    // Nothing left to fly over on this run, so it goes for the next one as soon as that gives a good run.
    else if (!afloat(h.aim)) { if (!(h.set && n && afloat(n.aim)) && s + 60 < h.out) this.redo(i, s, Math.max(s + 60, 700), false, 0); }
    else if (s > h.over && !h.set) this.redo(i, s, h.over + PAST, false);
    while (this.runs.length - this.run(s) < 4) this.add(s);
  }
  /** The target straight ahead at the start, if there is one. */
  private first() { const near = [...this.aims].sort((a, b) => Math.abs(a.at(18)[0]) - Math.abs(b.at(18)[0]) || b.at(18)[1] - a.at(18)[1])[0]; return near.stage === this.lap && Math.abs(near.at(18)[0]) < 150 ? near.id : -1; }

  /** Takes the line away from `from` on and draws it again. A turn that has begun goes on, only longer or shorter. */
  private redo(i: number, s: number, from: number, turning: boolean, rest?: number) {
    const l = this.legs.findIndex((g) => from < g.s1 + 1e-6), g = this.legs[l]; if (!g || (turning && (!this.runs[i].k || Math.abs(g.k) < this.runs[i].k * 0.99))) return;
    this.runs.length = i + 1; this.legs.length = l + 1; g.s1 = from; this.pen = { s: from, ...along(g, from) }; this.runs[i].set = true; this.add(s, rest, turning ? Math.sign(g.k) : 0, 1 / Math.abs(g.k || 1));
  }

  /** The best way on from the end of the last run: straight to another target, or around, at least `rest` metres further. */
  private add(s: number, rest?: number, side = 0, r0 = 0) {
    const h = this.runs[this.runs.length - 1], L = this.laps[this.lap], stage = this.aims.filter((a) => a.stage === this.lap), later = this.aims.filter((a) => a.stage > this.lap), p = { ...this.pen }, kept = this.legs.length;
    rest ??= this.laps[h.lap].out - PAST;
    // Tries a turn on the drawing itself: into it already or from the straight, and out again.
    const swing = (on: number, k: number, turn: number, r: number) => {
      this.legs.length = kept; this.pen = { ...p }; this.draw(on, 0);
      if (!r) { if (turn > 1e-5) this.turn(k * turn, Math.max(L.r, 150 / turn), 120); }
      else if (!side) this.turn(k * turn, r, EASE); else { const q = Math.min(EASE, turn * r * 1.6); this.draw(turn * r - q / 2, k / r); for (let i = STEPS; i--; ) this.draw(q / STEPS, (k * (i + 0.5)) / STEPS / r); }
      return this.pen;
    };
    let best: { cost: number; on: number; k: number; turn: number; r: number; far: number; aim: number } | null = null;
    // Straight on, or a turn: right away or a little later, tight or wide.
    const ways = side ? [[0, r0]] : [[0, 0], ...[0, 150, 300, 450].flatMap((d) => [1, 1.2, 1.4].map((w) => [rest + d, L.r * this.tight * w]))];
    for (const [on, r] of ways) for (const k of side ? [side] : [1, -1]) for (const aim of stage) {
      if (!r && aim.id === h.aim) continue;
      let turn = r ? Math.PI : 0.02, far = 1200, off = 1, e = p;
      // A few times over, because where the target will be depends on how long it takes to get there.
      for (let n = 0; n < 14 && Math.abs(off) > 1e-4; n++) {
        e = swing(on, k, turn, r); const [tx, tz] = aim.at((p.s - s + on + far + (turn * r) / 1.5) / this.pace); far = Math.hypot(tx - e.x, tz - e.z); off = k * wrapAngle(Math.atan2(tx - e.x, e.z - tz) - e.h); turn += off;
        if (!r) turn = clamp(turn, 0, LINE); else { if (turn < 0.5) turn += Math.PI * 2; if (turn > 6.6) turn -= Math.PI * 2; }
      }
      if (Math.abs(off) > 0.01 || (r ? turn < 0.5 : far < 150)) continue;
      let cost = e.s - p.s + far + Math.max(0, (r ? RUN_IN : 300) - far) * 5 + (aim.id === h.aim ? 1500 : 0);
      // Best of all is a way in that has another one right behind it.
      const [ax, az] = aim.at(0); if (stage.some((q) => { const [x, z] = q.at(0), d = Math.hypot(x - ax, z - az); return q !== aim && d > PAIR[0] && d < PAIR[1] && Math.abs(wrapAngle(Math.atan2(x - ax, az - z) - e.h)) < LINE * 0.4; })) cost -= 1500;
      for (const q of later) {
        const [qx, qz] = q.at(0), away = (x: number, z: number) => { cost += Math.max(0, CLEAR - Math.hypot(x - qx, z - qz)) * 0.6; };
        for (let i = kept; i < this.legs.length; i++) for (let l = this.legs[i], d = l.s0; d < l.s1; d += 60) { const c = along(l, d); away(c.x, c.z); }
        for (let d = 0; d < far + L.out; d += 60) away(e.x + Math.sin(e.h) * d, e.z - Math.cos(e.h) * d);
      }
      if (!best || cost < best.cost) best = { cost, on, k, turn, r, far, aim: aim.id };
    }
    if (!best) best = { cost: 0, on: side ? 0 : 600, k: side || 1, turn: Math.PI, r: r0 || L.r * this.tight, far: 1500, aim: stage[0].id };
    swing(best.on, best.k, best.turn, best.r); if (!side) { h.out = p.s + best.on; h.k = best.r && 1 / best.r; }
    const at = this.pen.s; this.runs.push({ s: at, over: at + best.far, out: at + best.far + PAST, aim: best.aim, lap: this.lap, on: !best.r, set: false, k: 0 }); this.draw(best.far + PAST, 0);
  }

  /** The whole attack as it would go if every run sank its target, for the map in the briefing: every target once, and then the last ones again. */
  static nominal(laps: Lap[], start: number, aims: Aim[], runs: number) {
    const R = new Rounds(laps, start); R.aims = aims; R.runs[0].aim = R.first(); let left = aims;
    while (R.runs.length < runs) { const h = R.runs[R.runs.length - 1], rest = left.filter((a) => a.id !== h.aim); if (rest.length) left = rest; R.aims = left; R.lap = Math.min(...left.map((a) => a.stage)); R.add(h.s); }
    return R;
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
