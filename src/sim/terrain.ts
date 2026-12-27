import { clamp, lerp, smooth, makeRng } from './math.ts';
import type { Frame, Route } from './route.ts';

/** Coordinates here are map coordinates: x is east, z is south. */
export interface Pad { x: number; z: number; r: number; h: number }
/** Sea, plain, hills and a basin, laid out along the route however it bends. */
export interface CoastShape { kind: 'coast'; coast: number; hills: number; basin: number; end: number; islands: { x: number; s: number; r: number }[] }
/** A broad desert valley between ridges, with a dry river along it and a pass on each side. */
export interface ValleyShape { kind: 'valley'; x: number; z: number; heading: number; length: number; width: number }
/** A snowy range with one deep valley winding through it, a second one that splits off and joins again, and lakes on the floor. */
export interface MountainShape { kind: 'mountain'; from: number; to: number; forks: [number, number][]; lakes: [number, number][] }
/** Open sea, with a few islands where the file puts them. */
export interface SeaShape { kind: 'sea'; /** Islands at plain map positions, for a route that crosses itself. */ map?: boolean; islands: { x: number; s: number; r: number; h: number }[] }
export type TerrainShape = CoastShape | ValleyShape | MountainShape | SeaShape;

export const CORRIDOR = 235;

/**
 * The ground is a pure function of position, shared by the simulation (radar
 * line of sight, terrain following) and the renderer, so a ridge that looks
 * like it hides you really does.
 */
export abstract class Terrain {
  readonly pads: Pad[] = [];
  /** Desert colours and plants instead of green country. */
  readonly dry: boolean = false;
  /** Snow on the high ground, conifers below it. */
  readonly snow: boolean = false;
  private perm = new Uint8Array(512);

  constructor(seed: number) {
    const rng = makeRng(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  protected abstract raw(x: number, z: number): number;
  /** 1 in the hills, 0 on level ground. */
  abstract hill(x: number, z: number): number;
  /** Signed distance to the sea in metres; positive is land. */
  shore(_x: number, _z: number): number { return 1e4; }
  /** How far a spot is farmland, and how far it is wooded. */
  abstract farm(x: number, z: number, h: number): number;
  abstract wood(x: number, z: number): number;

  /** Gradient noise in roughly [-1, 1]. */
  noise(x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const X = xi & 255, Y = yi & 255, P = this.perm;
    const g = (h: number, a: number, b: number) => {
      switch (h & 7) {
        case 0: return a + b; case 1: return -a + b; case 2: return a - b; case 3: return -a - b;
        case 4: return a * 1.414; case 5: return -a * 1.414; case 6: return b * 1.414; default: return -b * 1.414;
      }
    };
    const aa = P[P[X] + Y], ab = P[P[X] + Y + 1], ba = P[P[X + 1] + Y], bb = P[P[X + 1] + Y + 1];
    return lerp(lerp(g(aa, xf, yf), g(ba, xf - 1, yf), u), lerp(g(ab, xf, yf - 1), g(bb, xf - 1, yf - 1), u), v) * 0.8;
  }

  fbm(x: number, y: number, oct: number): number {
    let a = 0.5, f = 1, sum = 0;
    for (let i = 0; i < oct; i++) { sum += a * this.noise(x * f + i * 17.3, y * f - i * 9.1); a *= 0.5; f *= 2.03; }
    return sum;
  }

  /** Level the ground for a site. Call before anything samples the height. */
  addPad(x: number, z: number, r: number, h = Math.max(this.raw(x, z), 2.2)) { this.pads.push({ x, z, r, h }); }

  height(x: number, z: number): number {
    let h = this.raw(x, z);
    for (const p of this.pads) {
      const dz = z - p.z, dx = x - p.x, reach = p.r * 2.4;
      if (dz > reach || dz < -reach || dx > reach || dx < -reach) continue;
      const d = Math.hypot(dx, dz);
      if (d < reach) h = lerp(p.h, h, smooth(p.r, reach, d));
    }
    return h;
  }

  /** Height with the sea surface as the floor. */
  surface(x: number, z: number): number { return Math.max(0, this.height(x, z)); }
}

/** Country laid out along the route: a bend in the route bends the coast, the hills and the valleys with it. */
export abstract class StripTerrain extends Terrain {
  private route: Route;
  private lx = NaN; private lz = NaN; private lu: [number, number] = [0, 0];
  constructor(route: Route, seed: number) { super(seed); this.route = route; }
  /** Offset from the route and distance along it. */
  protected along(X: number, Z: number): [number, number] {
    if (X !== this.lx || Z !== this.lz) { this.lx = X; this.lz = Z; this.lu = this.route.near(X, Z); }
    return this.lu;
  }
  /** Centre lines of the two valleys, as offsets from the route. */
  abstract valley(s: number): [number, number];
  /** Where there are hills to hide between. */
  abstract inHills(s: number): boolean;
}

/** Depot raid country. */
export class CoastTerrain extends StripTerrain {
  readonly shape: CoastShape;
  constructor(shape: CoastShape, route: Route, seed: number) { super(route, seed); this.shape = shape; }
  inHills(s: number) { return s > this.shape.hills - 100 && s < this.shape.basin && this.hilliness(s) > 0.4; }
  hill(x: number, z: number) { return this.hilliness(this.along(x, z)[1]); }
  shore(x: number, z: number) { const [u, s] = this.along(x, z); return this.coastline(u, s); }
  farm(X: number, Z: number, h: number) {
    const [x, s] = this.along(X, Z);
    return smooth(20, 150, this.coastline(x, s)) * (1 - smooth(0.1, 0.5, this.hilliness(s))) * smooth(-0.32, -0.05, this.noise(x / 420 + 40, s / 420)) * (1 - smooth(18, 34, h));
  }
  wood(X: number, Z: number) {
    const [x, s] = this.along(X, Z);
    return (this.noise(x / 130 - 20, s / 130 + 7) * 1.5 + this.hilliness(s) * 0.4 - 0.1) * smooth(20, 150, this.coastline(x, s));
  }

  /** Centre lines of the two valleys that cut through the hills. */
  valley(s: number): [number, number] {
    return [
      -132 + 46 * Math.sin(s / 410) + 18 * Math.sin(s / 173 + 1),
      130 + 40 * Math.sin(s / 460 + 2.1) + 16 * Math.sin(s / 151),
    ];
  }

  /** 1 inside the hill belt, 0 outside. */
  private hilliness(s: number): number {
    const { hills, basin, end } = this.shape;
    return Math.max(
      smooth(hills - 450, hills + 500, s) * (1 - smooth(basin - 450, basin + 150, s)),
      smooth(end - 1500, end - 500, s) * 0.55,
    );
  }

  /** Signed distance to the shore in metres; positive is land. */
  private coastline(x: number, s: number): number {
    const c = this.shape.coast;
    const line = c + 130 * this.noise(x / 330, 4.2) + 45 * this.noise(x / 95, 9.7) + 0.0004 * x * x;
    let d = s - line;
    // A few islands on the way in.
    const isl = (ix: number, is: number, r: number) => {
      const w = 1 + 0.35 * this.noise(x / 60 + ix, s / 60);
      d = Math.max(d, r * w - Math.hypot(x - ix, (s - is) * 0.8));
    };
    for (const i of this.shape.islands) if (Math.abs(s - i.s) < 320) isl(i.x, i.s, i.r);
    return d;
  }

  protected raw(X: number, Z: number): number {
    const [x, s] = this.along(X, Z), d = this.coastline(x, s);
    if (d < -140) return -14;
    const beach = d < 0 ? d * 0.11 : Math.min(d, 26) * 0.09;
    if (d < 0) return Math.max(beach, -14);
    const inland = smooth(10, 220, d);
    let h = beach + inland * (3.5 + 6.5 * this.fbm(x / 260, s / 260, 3) + 2.2 * this.noise(x / 60, s / 60));
    // Low rises across the plain give the odd bit of cover.
    h += inland * 20 * smooth(0.12, 0.62, this.noise(x / 210 + 5, s / 260));

    const hill = this.hilliness(s);
    if (hill > 0.001) {
      const n = this.fbm(x / 230 + 3, s / 230, 5);
      const ridge = 1 - Math.abs(this.noise(x / 170 - 8, s / 210)) * 1.5;
      let mass = 40 + 62 * n + 48 * clamp(ridge, 0, 1);
      const [a, b] = this.valley(s);
      const va = smooth(16, 88, Math.abs(x - a)), vb = smooth(16, 88, Math.abs(x - b));
      mass *= 0.05 + 0.95 * va * vb;
      const far = smooth(230, 460, Math.abs(x));
      mass += far * 48;
      h = lerp(h, 5 + Math.max(0, mass), hill);
    }
    return Math.max(h, 1.1);
  }
}

/** Bomber intercept country: water. */
export class SeaTerrain extends StripTerrain {
  readonly shape: SeaShape;
  constructor(shape: SeaShape, route: Route, seed: number) { super(route, seed); this.shape = shape; }
  protected along(X: number, Z: number): [number, number] { return this.shape.map ? [X, -Z] : super.along(X, Z); }
  valley(): [number, number] { return [0, 0]; }
  inHills() { return false; }
  farm() { return 0; }
  /** Distance inside the nearest island's shore, and how tall that island is. */
  private isle(x: number, s: number): [number, number] {
    let d = -400, h = 0;
    for (const i of this.shape.islands) {
      const dx = x - i.x, ds = s - i.s; if (Math.abs(ds) > i.r * 2 + 300) continue;
      const v = i.r * (1 + 0.38 * this.noise(x / 90 + i.x, s / 90) + 0.14 * this.noise(x / 31, s / 31 + i.s)) - Math.hypot(dx, ds * 0.82); if (v > d) { d = v; h = i.h; }
    }
    return [d, h];
  }
  shore(X: number, Z: number) { const [x, s] = this.along(X, Z); return this.isle(x, s)[0]; }
  hill(X: number, Z: number) { const [x, s] = this.along(X, Z), [d, h] = this.isle(x, s); return smooth(20, 90, d) * smooth(20, 70, h); }
  wood(X: number, Z: number) { const [x, s] = this.along(X, Z); return (this.noise(x / 70 - 20, s / 70 + 7) * 1.4 + 0.25) * smooth(14, 50, this.isle(x, s)[0]); }
  protected raw(X: number, Z: number): number {
    const [x, s] = this.along(X, Z), [d, h] = this.isle(x, s);
    if (d < 0) return Math.max(-14, d * 0.13);
    const crag = 1 - Math.abs(this.noise(x / 60 + 31, s / 60)) * 1.6;
    return Math.max(1.1, Math.min(d, 20) * 0.1 + smooth(12, 120, d) * h * (0.62 + 0.4 * this.fbm(x / 120, s / 120, 4) + 0.3 * crag));
  }
}

/** Radar belt country: a snowy range at night. */
export class MountainTerrain extends StripTerrain {
  readonly snow = true;
  readonly shape: MountainShape;
  constructor(shape: MountainShape, route: Route, seed: number) { super(route, seed); this.shape = shape; }

  private main(s: number) { return 108 * Math.sin(s / 560) + 44 * Math.sin(s / 231 + 1.3); }
  /** 0 where there is one valley, 1 where it has split into two with a ridge between them. */
  private split(s: number) { let v = 0; for (const [a, b] of this.shape.forks) v = Math.max(v, smooth(a, a + 520, s) * (1 - smooth(b - 520, b, s))); return v; }
  valley(s: number): [number, number] { const m = this.main(s), k = this.split(s), w = 24 * Math.sin(s / 300); return [lerp(m, w - 122, k), lerp(m, 122 - w * 0.6, k)]; }
  private belt(s: number) { return smooth(this.shape.from - 700, this.shape.from + 500, s) * (1 - smooth(this.shape.to - 500, this.shape.to + 500, s)); }
  inHills(s: number) { return this.belt(s) > 0.4; }
  private off(x: number, s: number) { const [a, b] = this.valley(s); return Math.min(Math.abs(x - a), Math.abs(x - b)); }
  hill(X: number, Z: number) { const [x, s] = this.along(X, Z); return this.belt(s) * smooth(44, 150, this.off(x, s)); }
  farm(X: number, Z: number, h: number) { const [x, s] = this.along(X, Z); return (1 - smooth(0.05, 0.4, this.belt(s) * smooth(30, 90, this.off(x, s)))) * smooth(0.02, 0.24, this.noise(x / 340 + 40, s / 340)) * (1 - smooth(20, 34, h)) * smooth(2.5, 5, h); }
  wood(X: number, Z: number) { const [x, s] = this.along(X, Z); return this.noise(x / 120 - 20, s / 120 + 7) * 1.5 + 0.12 + 0.4 * smooth(50, 110, this.off(x, s)); }

  protected raw(X: number, Z: number): number {
    const [x, s] = this.along(X, Z), belt = this.belt(s);
    let h = 9 + 7 * this.fbm(x / 260, s / 260, 3) + 1.6 * this.noise(x / 52, s / 52) + 24 * smooth(0.1, 0.6, this.noise(x / 230 + 5, s / 270)) * (1 - belt);
    if (belt > 0.001) {
      const d = this.off(x, s), wall = smooth(26, 158, d + 16 * this.noise(x / 70, s / 70));
      const ridge = 1 - Math.abs(this.noise(x / 190 - 8, s / 220)) * 1.7, crag = 1 - Math.abs(this.noise(x / 74 + 31, s / 74)) * 2;
      const mass = 74 + 58 * this.fbm(x / 240 + 3, s / 240, 5) + 62 * clamp(ridge, 0, 1) + 17 * crag * smooth(60, 140, d) + 78 * smooth(250, 520, Math.abs(x));
      h = lerp(h, 8 + 4 * this.noise(x / 60, s / 60) + Math.max(0, mass) * wall, belt);
      for (const [a, b] of this.shape.lakes) if (s > a - 160 && s < b + 160) {
        const w = smooth(a - 120, a + 120, s) * (1 - smooth(b - 120, b + 120, s)), near = Math.abs(x - this.main(s)) / Math.max(0.06, Math.sqrt(w));
        // Narrowing toward both ends.
        h = lerp(h, Math.min(h, -9 + 13 * smooth(20, 62, near + 12 * this.noise(x / 46, s / 46))), 1 - smooth(62, 92, near));
      }
    }
    return Math.max(h, -12);
  }
}

/** Convoy country: a dry valley. Everything here is placed on the map, so the route can cross it again and again. */
export class ValleyTerrain extends Terrain {
  readonly dry = true;
  private v: ValleyShape; private c: number; private q: number;
  constructor(v: ValleyShape, seed: number) { super(seed); this.v = v; const h = (v.heading * Math.PI) / 180; this.c = Math.cos(h); this.q = Math.sin(h); }

  /** Distance along the valley from its middle, and across it. */
  private local(x: number, z: number): [number, number] { const dx = x - this.v.x, dz = z - this.v.z; return [this.q * dx - this.c * dz, this.c * dx + this.q * dz]; }
  /** The dry river bed, as an offset across the valley. */
  private bed(a: number) { return 62 + 170 * Math.sin(a / 560) + 46 * Math.sin(a / 190 + 1); }
  hill(x: number, z: number) {
    const [a, w] = this.local(x, z), end = Math.max(0, Math.abs(a) - this.v.length), d = Math.hypot(end, w) + 150 * this.noise(x / 420, z / 420) + 40 * this.noise(x / 130 + 9, z / 130);
    return smooth(this.v.width, this.v.width + 430, d);
  }
  farm(x: number, z: number, h: number) {
    const [a, w] = this.local(x, z), d = Math.abs(w - this.bed(a));
    return smooth(210, 110, d) * smooth(34, 60, d) * smooth(-0.05, 0.16, this.noise(x / 330 + 11, z / 330)) * (1 - smooth(24, 34, h));
  }
  wood(x: number, z: number) {
    const [a, w] = this.local(x, z), d = Math.abs(w - this.bed(a));
    return smooth(150, 70, d) * (this.noise(x / 90 - 20, z / 90 + 7) * 1.9 - 0.15);
  }
  protected raw(x: number, z: number): number {
    const [a, w] = this.local(x, z), hill = this.hill(x, z);
    let h = 17 + 6 * this.fbm(x / 270, z / 270, 3) + 1.5 * this.noise(x / 48, z / 48);
    // Low rocky rises on the valley floor, kept clear of the road junction in the middle.
    h += 17 * smooth(0.24, 0.56, this.noise(x / 230 + 5, z / 230)) * smooth(260, 430, Math.hypot(a, w)) * (1 - hill);
    h -= 8.5 * smooth(44, 14, Math.abs(w - this.bed(a)));
    if (hill > 0.001) {
      const ridge = 1 - Math.abs(this.noise(x / 260 - 8, z / 260)) * 1.7;
      let mass = 58 + 62 * this.fbm(x / 250 + 3, z / 250, 5) + 66 * clamp(ridge, 0, 1);
      // The two passes the enemy uses to get in from the sides.
      mass *= 0.1 + 0.9 * smooth(46, 190, Math.abs(a + 55 * Math.sin(w / 260)));
      h = lerp(h, 14 + Math.max(0, mass), hill);
    }
    return Math.max(h, 1.6);
  }
}

/**
 * The same ground as seen from the jet: x to its right, s ahead along the
 * simulation's own axis. While the route bends this turns with it.
 */
export class LocalGround {
  private f: Frame;
  readonly map: Terrain;
  constructor(map: Terrain, f: Frame) { this.map = map; this.f = f; }
  height(x: number, s: number) { const f = this.f; return this.map.height(f.mapX(x, -s), f.mapZ(x, -s)); }
  surface(x: number, s: number) { return Math.max(0, this.height(x, s)); }
  shore(x: number, s: number) { const f = this.f; return this.map.shore(f.mapX(x, -s), f.mapZ(x, -s)); }
  hill(x: number, s: number) { const f = this.f; return this.map.hill(f.mapX(x, -s), f.mapZ(x, -s)); }

  /** True when no terrain blocks the straight line between two points. */
  lineOfSight(ax: number, ay: number, as: number, bx: number, by: number, bs: number): boolean {
    const n = clamp(Math.ceil(Math.hypot(ax - bx, as - bs) / 22), 4, 40);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.height(lerp(ax, bx, t), lerp(as, bs, t)) > lerp(ay, by, t)) return false;
    }
    return true;
  }
}
