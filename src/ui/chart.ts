import type { Loadout, MissionDef } from '../sim/data.ts';
import { ENEMIES, tankerSpots } from '../sim/data.ts';
import { missionMap, type MissionMap } from '../sim/map.ts';
import { clamp, smooth } from '../sim/math.ts';
import { MountainTerrain, StripTerrain } from '../sim/terrain.ts';

const W = 1840, H = 500;

/**
 * The route from above, drawn from the real terrain. The threat rings are the
 * same radar equation the mission uses, for the chosen load.
 */
export class RouteChart {
  readonly el = document.createElement('canvas');
  private m!: MissionDef; private map!: MissionMap;
  private bases = new Map<string, HTMLCanvasElement>();
  /** Map to paper: the route runs left to right. */
  private c = 1; private q = 0; private k = 1; private ox = 0; private oy = 0;
  constructor() { this.el.width = W; this.el.height = H; this.el.setAttribute('role', 'img'); }

  private X(x: number, z: number) { return this.ox + this.k * (this.c * x + this.q * z); }
  private Y(x: number, z: number) { return this.oy + this.k * (this.c * z - this.q * x); }

  private setMission(m: MissionDef) {
    this.m = m; this.map = missionMap(m);
    const { route } = this.map, end = m.length, a = route.at(0), b = route.at(end), t = m.terrain;
    // The bearing that points right on the paper.
    const loop = m.placed === 'map', right = t.kind === 'valley' ? (t.heading * Math.PI) / 180 : m.route.laps ? 0 : loop ? (-24 * Math.PI) / 180 : Math.atan2(b.x - a.x, -(b.z - a.z)), turn = right - Math.PI / 2;
    this.c = Math.cos(turn); this.q = Math.sin(turn); this.k = 1; this.ox = this.oy = 0;
    const edge = m.route.laps ? 240 : loop ? 420 : 600; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let s = 0; s <= end; s += 60) { const p = route.at(s), x = this.X(p.x, p.z), y = this.Y(p.x, p.z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y - edge); y1 = Math.max(y1, y + edge); }
    if (loop) { x0 -= edge; x1 += edge; }
    this.k = Math.min(W / (x1 - x0), H / (y1 - y0)); this.ox = W / 2 - (this.k * (x0 + x1)) / 2; this.oy = H / 2 - (this.k * (y0 + y1)) / 2;
  }

  private paintBase() {
    const w = W / 2, h = H / 2, { land, route } = this.map, k = this.k / 2, ox = this.ox / 2, oy = this.oy / 2, strip = this.m.placed === 'route', dry = land.dry;
    const lo = document.createElement('canvas'); lo.width = w; lo.height = h; const g0 = lo.getContext('2d')!, d = g0.createImageData(w, h);
    const hs = new Float32Array((w + 1) * (h + 1)), al = new Float32Array((w + 1) * (h + 1)).fill(1);
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const a = (i - ox) / k, b = (j - oy) / k, x = this.c * a - this.q * b, z = this.q * a + this.c * b, o = j * (w + 1) + i;
      if (strip) { const u = Math.abs(route.near(x, z)[0]); al[o] = 1 - smooth(500, 610, u + 26 * land.noise(x / 210, z / 210)); if (al[o] <= 0) continue; }
      hs[o] = land.height(x, z);
    }
    const green: [number, number, number][] = [[226, 228, 200], [233, 225, 188], [226, 207, 163], [214, 184, 138], [199, 162, 117]], sand: [number, number, number][] = [[233, 224, 194], [230, 214, 176], [219, 192, 148], [203, 168, 122], [184, 143, 101]];
    // Snow country: green valley floors, grey slopes, white tops.
    const alp: [number, number, number][] = [[214, 222, 196], [203, 205, 188], [188, 190, 184], [206, 210, 212], [236, 240, 242]], high = land.snow;
    const tint = (v: number) => (high ? alp[v < 16 ? 0 : v < 36 ? 1 : v < 70 ? 2 : v < 112 ? 3 : 4] : (dry ? sand : green)[v < 14 ? 0 : v < 34 ? 1 : v < 62 ? 2 : v < 92 ? 3 : 4]);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const q = j * (w + 1) + i, v = hs[q], r = hs[q + 1], b = hs[q + w + 1], o = (j * w + i) * 4; if (al[q] <= 0) continue;
      let col: [number, number, number];
      if (v < 0) col = v < -9 ? [178, 206, 211] : [200, 221, 222];
      else {
        const sh = 1 + clamp((r - v + (v - b)) * (high ? 0.012 : 0.01), high ? -0.34 : -0.17, high ? 0.2 : 0.14); col = tint(v).map((c) => Math.min(255, c * sh)) as [number, number, number];
        const lev = (z: number) => Math.floor(z / 22); if (!high && v > 20 && (lev(v) !== lev(r) || lev(v) !== lev(b))) col = [176, 138, 98];
      }
      if ((v < 0) !== (r < 0) || (v < 0) !== (b < 0)) col = [58, 92, 104];
      d.data.set([...col, 255 * al[q]], o);
    }
    g0.putImageData(d, 0, 0);
    const out = document.createElement('canvas'); out.width = W; out.height = H; const g = out.getContext('2d')!;
    g.imageSmoothingQuality = 'high'; g.drawImage(lo, 0, 0, W, H);
    g.strokeStyle = '#8c4a35'; g.lineWidth = 3; g.lineJoin = 'round';
    for (const r of this.map.roads) { g.beginPath(); r.forEach(([x, z], i) => (i ? g.lineTo(this.X(x, z), this.Y(x, z)) : g.moveTo(this.X(x, z), this.Y(x, z)))); g.stroke(); }
    g.fillStyle = '#d9b44a'; g.strokeStyle = '#6d5520'; g.lineWidth = 1.5; for (const w2 of this.map.towns) { g.beginPath(); g.ellipse(this.X(w2.x, w2.z), this.Y(w2.x, w2.z), Math.max(6, w2.r * this.k * 0.75), Math.max(5, w2.r * this.k * 0.62), 0.4, 0, 7); g.fill(); g.stroke(); }
    const f = this.map.airfield; if (f) { g.save(); g.translate(this.X(f.x, f.z), this.Y(f.x, f.z)); g.rotate(f.h - Math.atan2(this.q, this.c)); g.fillStyle = '#4b5560'; g.fillRect(-4, (-f.length / 2) * this.k, 8, f.length * this.k); g.restore(); }
    // Paper by a dim lamp: only the map itself goes darker, what is drawn over it stays clear.
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(16,26,25,0.36)'; g.fillRect(0, 0, W, H);
    return out;
  }

  draw(m: MissionDef, load: Loadout) {
    this.setMission(m); if (!this.bases.has(m.id)) this.bases.set(m.id, this.paintBase());
    const c = this.el.getContext('2d')!, { place, route, land } = this.map, X = (x: number, z: number) => this.X(x, z), Y = (x: number, z: number) => this.Y(x, z), RED = '#b3261e', INK = '#141b1a', PALE = '#ece7d6', MARK = '#f58fb9';
    c.clearRect(0, 0, W, H); c.drawImage(this.bases.get(m.id)!, 0, 0);
    // Threat rings.
    const f = Math.pow(load.signature, 0.25);
    for (const pass of [0, 1]) for (const s of m.spawns) {
      const d = ENEMIES[s.kind]; if (s.wreck || !d.radar || !(d.emits === 'search' || d.emits === 'track')) continue;
      const p = place(s.x, s.s), x = X(p.x, p.z), y = Y(p.x, p.z); c.beginPath(); c.arc(x, y, d.radar * f * this.k, 0, 7);
      if (!pass) { c.fillStyle = 'rgba(190,40,30,0.13)'; c.fill(); } else { c.strokeStyle = RED; c.lineWidth = 2.6; c.stroke(); c.fillStyle = RED; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
    }
    // Where each wave comes from.
    const arrow = (x0: number, y0: number, x1: number, y1: number, col: string, w: number) => {
      const a = Math.atan2(y1 - y0, x1 - x0), h = w * 2.4; c.strokeStyle = c.fillStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1 - Math.cos(a) * h, y1 - Math.sin(a) * h); c.stroke();
      c.beginPath(); c.moveTo(x1, y1); for (const s of [-1, 1]) c.lineTo(x1 - Math.cos(a) * h * 1.5 + s * Math.sin(a) * h, y1 - Math.sin(a) * h * 1.5 - s * Math.cos(a) * h); c.fill();
    };
    if (m.center) {
      const from = new Set((m.waves ?? []).flatMap((w) => w.units.filter((u) => u.dist > 900).map((u) => Math.round(u.from / 12) * 12)));
      for (const b of from) { const h = (b * Math.PI) / 180, p = (d: number): [number, number] => { const q = place(m.center!.x + Math.sin(h) * d, m.center!.s + Math.cos(h) * d); return [X(q.x, q.z), Y(q.x, q.z)]; }; arrow(...p(1180), ...p(420), RED, 9); }
    }
    // Raids: where they are met, and which way they fly.
    for (const r of m.raids ?? []) { const a = route.at(r.s + 700), b = route.at(r.s + 1250); arrow(X(a.x, a.z), Y(a.x, a.z), X(b.x, b.z), Y(b.x, b.z), RED, 10); }
    // Fighters that come for our bombers, and from which side.
    for (const a of m.attacks ?? []) for (const side of new Set(a.fighters.map((f) => Math.sign(f.x)))) { const p = route.toMap(side * 480, a.s + 260), q = route.toMap(side * 120, a.s + 330); arrow(X(p.x, p.z), Y(p.x, p.z), X(q.x, q.z), Y(q.x, q.z), RED, 8); }
    // Grease-pencil route.
    c.strokeStyle = INK; c.lineWidth = 3.2; c.setLineDash([16, 10]); c.beginPath();
    for (let s = 0; s <= m.length; s += 60) { const u = land instanceof StripTerrain && land.inHills(s) ? land.valley(s)[land instanceof MountainTerrain ? 0 : 1] : 0, p = route.toMap(u, s); if (s) c.lineTo(X(p.x, p.z), Y(p.x, p.z)); else c.moveTo(X(p.x, p.z), Y(p.x, p.z)); }
    c.stroke(); c.setLineDash([]);
    if (m.route.loop || m.route.laps) for (const t of route.legs) { if (Math.abs(t.k * (t.s1 - t.s0)) < 1.2 || t.s1 > m.length) continue; const s = (t.s0 + t.s1) / 2, a = route.at(s - 40), b = route.at(s + 40); arrow(X(a.x, a.z), Y(a.x, a.z), X(b.x, b.z), Y(b.x, b.z), INK, 5); }
    // Tanker meeting points for this load.
    for (const q of tankerSpots(m, load)) {
      // In an attack in stages only the first passes are drawn, so only the tankers on those.
      if (m.route.laps && q.s > m.length) continue;
      const p = route.toMap(q.x, q.s), a = p.h - Math.atan2(this.q, this.c); c.save(); c.translate(X(p.x, p.z), Y(p.x, p.z)); c.rotate(a - Math.PI / 2);
      c.strokeStyle = '#f0ead6'; c.lineWidth = 8; c.fillStyle = '#1d5fa8'; c.beginPath(); c.moveTo(16, 0); c.lineTo(-9, -13); c.lineTo(-3, 0); c.lineTo(-9, 13); c.closePath(); c.stroke(); c.fill(); c.restore();
    }
    const lab = (t: string, x: number, y: number, col: string, al: CanvasTextAlign = 'center') => { c.font = '700 25px "B612", sans-serif'; const w = c.measureText(t).width, l = al === 'center' ? w / 2 : al === 'right' ? w : 0, px = clamp(x, l + 12, W - 12 - (w - l)), py = clamp(y, 32, H - 14); c.textAlign = al; c.lineWidth = 7; c.strokeStyle = 'rgba(20,29,28,0.86)'; c.lineJoin = 'round'; c.strokeText(t, px, py); c.fillStyle = col; c.fillText(t, px, py); };
    // A triangle on every target; two side by side share one.
    const tg = m.spawns.filter((s) => s.primary && !s.wreck), spots: [number, number][] = [];
    for (const s of tg) { const p = place(s.x, s.s), x = X(p.x, p.z), y = Y(p.x, p.z), near = spots.find((q) => Math.hypot(q[0] - x, q[1] - y) < 34); if (near) { near[0] = (near[0] + x) / 2; near[1] = (near[1] + y) / 2; } else spots.push([x, y]); }
    if (!spots.length) { const home = m.center ?? m.labels.find((l) => l.target) ?? { x: 0, s: m.length }, p = place(home.x, home.s); spots.push([X(p.x, p.z), Y(p.x, p.z)]); }
    const [tx, ty] = spots[spots.length - 1];
    const raid = m.kind === 'strike' || m.kind === 'escort' || m.kind === 'ships';
    if (raid) for (const [x, y] of spots) { c.beginPath(); c.moveTo(x, y - 19); c.lineTo(x + 18, y + 13); c.lineTo(x - 18, y + 13); c.closePath(); c.strokeStyle = INK; c.lineWidth = 10; c.stroke(); c.strokeStyle = MARK; c.lineWidth = 5; c.stroke(); }
    else { c.fillStyle = m.kind === 'intercept' ? '#1d5fa8' : '#2f6b45'; c.strokeStyle = '#f0ead6'; c.lineWidth = 5; c.beginPath(); c.arc(tx, ty, 14, 0, 7); c.stroke(); c.fill(); }
    for (const l of m.labels) { const p = place(l.x, l.s); if (m.kind === 'ships') { const d = Math.sign(l.s - m.center!.s); lab(l.text, X(p.x, p.z) + d * 28, Y(p.x, p.z) + (d ? 10 : -30), MARK, d > 0 ? 'left' : d < 0 ? 'right' : 'center'); } else if (l.target) lab(l.text, tx, ty - 32, raid ? MARK : m.kind === 'intercept' ? '#a9cdf0' : '#a3dab6'); else lab(l.text, X(p.x, p.z), Y(p.x, p.z), '#ecd0a4'); }
    const s0 = route.at(0), s1 = route.at(m.length); lab('Start', X(s0.x, s0.z) + 10, Y(s0.x, s0.z) - 16, PALE, 'left'); if (!m.route.loop && !m.route.laps && raid) lab('Exit', X(s1.x, s1.z) - 10, Y(s1.x, s1.z) - 16, PALE, 'right');
    // North.
    const nx = W - 82, ny = 76, dx = -this.q, dy = -this.c; arrow(nx - dx * 26, ny - dy * 26, nx + dx * 26, ny + dy * 26, PALE, 4); lab('N', nx + dx * 40, ny + dy * 40 + 9, PALE);
    const rings = `With ${load.name.toLowerCase()}, enemy radar rings are ${load.signature > 0.1 ? 'large' : 'small, with gaps between them'}.`;
    this.el.setAttribute('aria-label', `Map of ${m.name}. ${m.kind === 'intercept' ? `${m.briefing} Red arrows show the seven raids.` : m.kind === 'ships' ? `${m.briefing} The route is a series of attack runs, each straight over one or two ships, with wide turns in between.` : raid ? `${m.briefing}${m.attacks ? ' Red arrows show where fighters come for them.' : ''} ${rings}` : 'The route flies a figure of eight over the convoy, and red arrows show where the enemy comes from.'} ${tankerSpots(m, load).length} tanker drones on the way.`);
  }
}
