import { HULLS } from '../sim/fleet.ts';
import type { Stage } from '../render/stage.ts';
import { GUN_CEILING, MAX_AGL, MIN_AGL, type Aim, type Entity, type Key, type World } from '../sim/world.ts';
import { WEAPONS, isAir } from '../sim/data.ts';
import { clamp, dist3 } from '../sim/math.ts';
import { DECK_Y, glide, ON_PATH } from '../sim/deck.ts';
import { CHAIN, times } from '../sim/arcade.ts';
import { KEYS, type Names } from '../input.ts';

const G = '#a5f7bd', DIM = 'rgba(190,240,205,0.78)', FAINT = 'rgba(165,247,189,0.24)', AMBER = '#ffc261', RED = '#ff6450', BLUE = '#8fd6ff', WHITE = '#f3fff6';
const PANEL = 'rgba(8,16,15,0.62)';
const pt = { x: 0, y: 0, behind: false };
/** Seconds before a launch at which the big countdown appears, and the colour of a number of seconds. */
const SOON = 10, hurry = (s: number) => s <= SOON / 2 ? RED : s <= SOON ? AMBER : WHITE;

/** Signature as a 0 to 1 stealth score; radar range follows the fourth root, so this runs on a log scale. */
export const stealth = (sigma: number) => clamp(1 - (Math.log10(sigma) + 2.5) / 2.65, 0.02, 1);

/** Helmet-display symbology, drawn on one canvas over the scene. */
export class Hud {
  private c: CanvasRenderingContext2D; private el: HTMLCanvasElement; private stage: Stage;
  private w = 0; private h = 0; private k = 1;
  private msgs: { text: string; tone: string; t: number }[] = [];
  private flash = 0; private denied: Record<Key, number> = { air: 0, ground: 0 }; private gauge = 0; private lastAgl = -1;
  /** Seconds until the next bomber launches, while the big countdown is up; otherwise 0. */
  private due = 0;
  hint = '';
  constructor(el: HTMLCanvasElement, stage: Stage) { this.el = el; this.c = el.getContext('2d')!; this.stage = stage; }

  resize(w: number, h: number) {
    const d = Math.min(devicePixelRatio || 1, 2); this.w = w; this.h = h; this.k = clamp(Math.min(w / 1360, h / 780), 0.72, 1.5);
    this.el.width = w * d; this.el.height = h * d; this.c.setTransform(d, 0, 0, d, 0, 0);
  }
  reset() { this.gauge = 0; this.lastAgl = -1; this.msgs.length = 0; this.pops.length = 0; this.shown = 0; this.flash = 0; this.hint = ''; }
  message(text: string, tone: string) { this.msgs.push({ text, tone, t: 0 }); if (this.msgs.length > 3) this.msgs.shift(); }
  hit() { this.flash = 1; }
  /** Points rising from what was just destroyed. */
  pop(e: Entity, n: number) { this.pops.push({ e, n, t: 0 }); if (this.pops.length > 14) this.pops.shift(); }
  private pops: { e: Entity; n: number; t: number }[] = []; private shown = 0;
  deny(key: Key) { this.denied[key] = 0.4; }
  clear() { this.c.clearRect(0, 0, this.w, this.h); }

  private text(s: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign = 'left', bold = false, face = '"B612 Mono", monospace') {
    const c = this.c; c.font = `${bold ? 700 : 400} ${size * this.k}px ${face}`; c.textAlign = align; c.fillStyle = col;
    c.lineWidth = 3 * this.k; c.lineJoin = 'round'; c.strokeStyle = 'rgba(4,14,11,0.72)'; c.strokeText(s, x, y); c.fillText(s, x, y);
  }
  private panel(x: number, y: number, w: number, h: number) { const c = this.c; c.fillStyle = PANEL; c.beginPath(); c.roundRect(x, y, w, h, 5 * this.k); c.fill(); }

  draw(w: World, dt: number) {
    const c = this.c, k = this.k, p = w.player; this.clear();
    this.flash = Math.max(0, this.flash - dt * 2.2); for (const q of ['air', 'ground'] as Key[]) this.denied[q] = Math.max(0, this.denied[q] - dt);
    if (this.flash > 0) { const g = c.createRadialGradient(this.w / 2, this.h / 2, this.h * 0.35, this.w / 2, this.h / 2, this.h * 0.85); g.addColorStop(0, 'rgba(255,60,30,0)'); g.addColorStop(1, `rgba(255,60,30,${0.5 * this.flash})`); c.fillStyle = g; c.fillRect(0, 0, this.w, this.h); }
    const { n, first } = w.mission.launches ? w.launchers() : w.bombers(); this.due = n && first <= SOON && p.alive && w.phase === 'flying' ? Math.max(0.01, first) : 0;
    if (p.alive) { if (w.mission.kind === 'defend' || w.mission.kind === 'escort') this.convoy(w); this.targets(w); this.threats(w); this.around(w); if (!w.deck) this.height(w, dt); this.tanker(w); this.turnCue(w); if (w.deck?.state === 'approach') this.ball(w, w.deck); }
    this.tactical(w, 16 * k, this.h - 306 * k, 208 * k, 290 * k);
    this.weapons(w); this.state(w); this.picture(w); this.top(w, dt); if (w.mission.arcade) this.score(w, dt);
  }

  /** Arcade: the points, how far the chain multiplies them, and the time left to add to it. */
  private score(w: World, dt: number) {
    const c = this.c, k = this.k, t = w.tally, x = 16 * k, y = 42 * k, m = times(t.chain), wide = '"B612", sans-serif';
    this.shown = Math.abs(t.score - this.shown) < 30 ? t.score : this.shown + (t.score - this.shown) * Math.min(1, dt * 9);
    this.text(Math.round(this.shown).toLocaleString('en-US'), x, y, 32, WHITE, 'left', true, wide);
    if (t.chain > 1) {
      this.text(m > 1 ? `×${m}  ${t.chain} in a row` : `${t.chain} in a row`, x, y + 23 * k, 15, m > 1 ? AMBER : G, 'left', true, wide);
      const W = 150 * k; c.fillStyle = FAINT; c.fillRect(x, y + 32 * k, W, 4 * k); c.fillStyle = m > 1 ? AMBER : G; c.fillRect(x, y + 32 * k, W * clamp(t.chainFor / CHAIN, 0, 1), 4 * k);
    }
    for (const q of this.pops) {
      q.t += dt; this.stage.project(q.e.x, q.e.y + 6, q.e.z, pt); if (pt.behind) continue;
      c.globalAlpha = clamp((1.3 - q.t) / 0.4, 0, 1); this.text(`+${q.n.toLocaleString('en-US')}`, pt.x, pt.y - (22 + q.t * 34) * k, 14, q.n >= 1000 ? AMBER : WHITE, 'center', true, wide); c.globalAlpha = 1;
    }
    this.pops = this.pops.filter((q) => q.t < 1.3);
  }

  // ---------------------------------------------------------------- in the world

  private keyFor(key: Key) { return this.keys[key]; }

  /** The height at which arrows to things beyond the top of the screen are drawn: under the countdown where it stands. */
  private roof(x: number) { return (this.due && Math.abs(x - this.w / 2) < 170 * this.k ? 118 : 74) * this.k; }

  /** A small tick over something there are too many of for a box each. */
  private mark(x: number, y: number, z: number) {
    const c = this.c, k = this.k; this.stage.project(x, y, z, pt); if (pt.behind || pt.y < 74 * k || pt.x < 0 || pt.x > this.w) return;
    c.fillStyle = AMBER; c.beginPath(); c.moveTo(pt.x, pt.y - 3 * k); c.lineTo(pt.x - 5 * k, pt.y - 11 * k); c.lineTo(pt.x + 5 * k, pt.y - 11 * k); c.fill();
  }

  private targets(w: World) {
    const c = this.c, p = w.player, k = this.k, row: number[] = [];
    if (w.mission.launches) for (const t of w.tankers) if (!t.leaving) { this.stage.project(t.x, t.y, t.z, pt); if (!pt.behind && pt.y < 74 * k) row.push(clamp(pt.x, 60 * k, this.w - 60 * k)); }
    // What is aimed at first: along the top edge there is only room for one name in a place.
    const rank = (e: Entity) => (e.id === p.air.target || e.id === p.surface.target ? 0 : 1);
    for (const e of w.mission.launches ? [...w.entities].sort((a, b) => rank(a) - rank(b)) : w.entities) {
      if (e.dead) continue;
      const aim: Aim | null = e.id === p.air.target ? p.air : e.id === p.surface.target ? p.surface : null;
      const hits = e.raider && e.state === 'fight';
      const gone = !!e.slot && e.state !== 'run' && !e.hunts, asm = e.kind === 'asm';
      if (e.kind === 'shahed' && !aim) { if (!gone) this.mark(e.x, e.y + 5, e.z); continue; }
      if (e.friend || (!aim && (!e.primary || gone) && !hits && !asm && e.kind !== 'flanker' && !e.hunts)) continue;
      this.stage.project(e.x, e.y + (e.air ? 0 : 4), e.z, pt); if (pt.behind || pt.y > this.h - 20) continue;
      const x = clamp(pt.x, 30 * k, this.w - 30 * k), roof = this.roof(x), off = pt.y < roof, y = off ? roof : pt.y, locked = !!aim && aim.lock >= 1;
      const s = (e.def.radius > 11 ? 21 : 16) * k, col = aim ? (locked ? WHITE : G) : asm ? ((w.time * 7) % 1 > 0.4 ? RED : WHITE) : (e.primary && !e.hunts) || hits ? AMBER : 'rgba(255,130,110,0.9)';
      c.strokeStyle = col; c.lineWidth = (aim ? 1.9 : 1.3) * k;
      if (off) { c.beginPath(); c.moveTo(x - 8 * k, y + 5 * k); c.lineTo(x, y - 5 * k); c.lineTo(x + 8 * k, y + 5 * k); c.stroke(); }
      else if (e.primary && !aim && !e.air) { c.beginPath(); c.moveTo(x, y - s); c.lineTo(x + s, y + s * 0.8); c.lineTo(x - s, y + s * 0.8); c.closePath(); c.stroke(); }
      else { c.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(x + a * s, y + b * s * 0.45); c.lineTo(x + a * s, y + b * s); c.lineTo(x + a * s * 0.45, y + b * s); } c.stroke(); }
      const tx = x + s + 7 * k, full = off && row.some((q) => Math.abs(q - x) < 92 * k); if (off && !full) row.push(x);
      // How long until this one can launch.
      const secs = e.slot && e.slot.launch < 99 && !gone && !e.hunts ? Math.max(0, e.slot.launch - e.timer) : -1; if (secs >= 0 && !off) this.text(`${Math.ceil(secs)}`, x, y - s - 7 * k, 14, hurry(secs), 'center', true);
      // The big ones take several hits, so show how far along they are.
      if ((e.slot || e.ship) && !off && e.def.hp >= 200 && e.hp < w.full(e)) { const W = 34 * k; c.fillStyle = 'rgba(6,14,18,0.6)'; c.fillRect(x - W / 2 - k, y + s + 4 * k, W + 2 * k, 6 * k); c.fillStyle = AMBER; c.fillRect(x - W / 2, y + s + 5 * k, W * clamp(e.hp / w.full(e), 0, 1), 4 * k); }
      // A ship that is about to launch at our fleet.
      if (e.ship && e.ship.launch <= 30 && !off) this.text(`LAUNCH ${Math.ceil(Math.max(0, e.ship.launch))}`, clamp(x, 40 * k, this.w - 40 * k), y - s - 7 * k, 12, hurry(e.ship.launch), 'center', true);
      if (!aim) { if ((off && !full) || (!off && e.primary) || asm) this.text(e.def.short, tx, y + 4 * k, 10, col); continue; }
      if (aim.lock > 0 && !off) { c.save(); c.translate(x, y); c.rotate(Math.PI / 4); const q = s * (1.9 - aim.lock * 0.95); c.strokeStyle = locked ? WHITE : DIM; c.strokeRect(-q / 2, -q / 2, q, q); c.restore(); }
      this.text(e.def.short, tx, y - 5 * k, 11, col, 'left', true);
      // The key to press, right at the target, with the weapon it will send.
      if (locked) { this.key(this.keyFor(aim === p.air ? 'air' : 'ground'), tx + 19 * k, y + 9 * k, true); this.text(WEAPONS[aim.weapon].short, tx + 25 * k, y + 13 * k, 10.5, WHITE); }
      else this.text(aim.inRange ? 'LOCKING' : 'TOO FAR', tx, y + 9 * k, 10.5, aim.inRange ? G : AMBER);
    }
  }

  /** Our own vehicles: a bar over each, and an arrow at the edge of the screen when they are out of view. */
  private convoy(w: World) {
    const c = this.c, k = this.k, p = w.player; let n = 0, x = 0, y = 0, z = 0;
    for (const e of w.entities) {
      if (!e.friend || e.dead) continue; n++; x += e.x; y += e.y; z += e.z;
      this.stage.project(e.x, e.y + (e.air ? 15 : 9), e.z, pt); if (pt.behind || pt.x < 0 || pt.x > this.w || pt.y < 60 * k || pt.y > this.h - 124 * k) continue;
      const f = e.hp / e.def.hp, W = 26 * k; c.fillStyle = 'rgba(6,14,18,0.6)'; c.fillRect(pt.x - W / 2 - k, pt.y - k, W + 2 * k, 6 * k); c.fillStyle = f > 0.5 ? BLUE : f > 0.25 ? AMBER : RED; c.fillRect(pt.x - W / 2, pt.y, W * f, 4 * k);
    }
    if (!n) return; x /= n; y /= n; z /= n;
    this.stage.project(x, w.mission.bombers ? y : 20, z, pt); if (!pt.behind && pt.x > 40 && pt.x < this.w - 40 && pt.y > 60 * k && pt.y < this.h - 20) return;
    // Which way to look for them, on an oval around the jet.
    const a = Math.atan2(x - p.x, p.z - z), rx = this.w / 2 - 70 * k, ry = this.h / 2 - 130 * k, ey = this.h / 2 - 30 * k - Math.cos(a) * ry, low = ey > this.h - 390 * k;
    // Clear of the panels in the bottom corners.
    const ex = clamp(this.w / 2 + Math.sin(a) * rx, low ? 262 * k : 0, this.w - (low ? 226 * k : 0));
    c.save(); c.translate(ex, ey); c.rotate(a); c.fillStyle = BLUE; c.beginPath(); c.moveTo(0, -17 * k); c.lineTo(8.5 * k, 8 * k); c.lineTo(0, 3 * k); c.lineTo(-8.5 * k, 8 * k); c.closePath(); c.fill(); c.restore();
    this.text(w.mission.bombers ? 'BOMBERS' : 'CONVOY', ex, ey + 22 * k, 11, BLUE, 'center', true);
  }

  private threats(w: World) {
    const c = this.c, p = w.player, k = this.k;
    for (const m of w.missiles) {
      if (m.own) continue;
      this.stage.project(m.x, m.y, m.z, pt);
      const col = m.lock ? RED : 'rgba(255,190,150,0.55)', d = dist3(m, p);
      const inside = !pt.behind && pt.x > 12 && pt.x < this.w - 12 && pt.y > 40 && pt.y < this.h - 12;
      c.strokeStyle = c.fillStyle = col; c.lineWidth = 2 * k;
      // Four ticks around it while it is far off. Closer by you can see the missile itself, so they leave it alone.
      const R = (13 + clamp(d / 60, 0, 6)) * k; c.globalAlpha = clamp((d - 70) / 90, 0.15, 1);
      if (inside) { c.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; c.moveTo(pt.x + Math.cos(a) * R, pt.y + Math.sin(a) * R); c.lineTo(pt.x + Math.cos(a) * (R + 5 * k), pt.y + Math.sin(a) * (R + 5 * k)); } c.stroke(); }
      c.globalAlpha = 1;
      if (m.lock) {
        // Bearing arrow around the jet, nearer and brighter as it closes.
        const a = Math.atan2(m.x - p.x, p.z - m.z); this.stage.project(p.x, p.y, p.z, pt);
        const r = (54 + clamp(d / 9, 0, 34)) * k, x = pt.x + Math.sin(a) * r, y = pt.y - Math.cos(a) * r;
        c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(0, -9 * k); c.lineTo(6 * k, 5 * k); c.lineTo(-6 * k, 5 * k); c.closePath(); c.fill(); c.restore();
      }
    }
  }

  /** The moment to throw the stick over. */
  private turnCue(w: World) {
    const p = w.player, k = this.k, c = this.c;
    if (!w.breakNow) return;
    this.stage.project(p.x, p.y, p.z, pt);
    const y = pt.y - 78 * k, on = (w.time * 9) % 1 > 0.4;
    c.fillStyle = on ? 'rgba(255,70,45,0.94)' : 'rgba(120,20,10,0.9)'; c.beginPath(); c.roundRect(pt.x - 62 * k, y - 19 * k, 124 * k, 32 * k, 5 * k); c.fill();
    c.fillStyle = WHITE; c.font = `700 ${21 * k}px "B612", sans-serif`; c.textAlign = 'center'; c.fillText('TURN', pt.x, y + 5 * k);
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(pt.x + s * 55 * k, y - 3 * k); c.lineTo(pt.x + s * 43 * k, y - 11 * k); c.lineTo(pt.x + s * 43 * k, y + 5 * k); c.fill(); }
  }

  /**
   * Landing. Seen from above nobody can tell how high the jet is, so three things say it: gates to fly through,
   * a box beside the jet where the dot is the jet, and in words what is wrong with the key that puts it right.
   */
  private ball(w: World, d: NonNullable<World['deck']>) {
    const c = this.c, k = this.k, p = w.player, X = ON_PATH.x, Y = ON_PATH.y, ok = Math.abs(d.dx) < X && Math.abs(d.dy) < Y, col = ok ? G : AMBER;
    for (let i = 5; i >= 0; i--) {
      const r = (Math.floor(d.run / 95) - i) * 95; if (r < 0) continue;
      const g = glide(d.ship, r), a = Math.cos(g.h) * X, b = Math.sin(g.h) * X, low = Math.max(DECK_Y + 1, g.y - Y); let seen = true;
      c.beginPath(); for (const [s, y] of [[-1, low], [1, low], [1, g.y + Y], [-1, g.y + Y]]) { this.stage.project(g.x + a * s, y, g.z + b * s, pt); if (pt.behind) seen = false; c.lineTo(pt.x, pt.y); } c.closePath();
      if (!seen) continue; c.strokeStyle = col; c.globalAlpha = i ? 0.5 - 0.07 * i : 0.95; c.lineWidth = (i ? 1.6 : 2.6) * k; c.stroke();
    }
    c.globalAlpha = 1; this.stage.project(p.x, p.y, p.z, pt); const jx = pt.x, jy = pt.y;
    // The box, with a line from the dot to where it will be in a second.
    const S = 176 * k, x = clamp(jx - S - 128 * k, 12 * k, this.w - S), y = clamp(jy - S * 0.62, 90 * k, this.h - S - 190 * k), mx = x + S / 2, my = y + S / 2, u = (S / 2 - 14 * k) / 32, v = (S / 2 - 14 * k) / 22, put = (n: number, m: number): [number, number] => [clamp(mx + n * u, x + 9 * k, x + S - 9 * k), clamp(my - m * v, y + 9 * k, y + S - 9 * k)];
    this.panel(x, y, S, S + 26 * k); c.strokeStyle = FAINT; c.lineWidth = k; c.beginPath(); c.moveTo(mx, y + 20 * k); c.lineTo(mx, y + S - 20 * k); c.moveTo(x + 8 * k, my); c.lineTo(x + S - 8 * k, my); c.stroke();
    this.text('HIGH', mx, y + 15 * k, 11, d.dy > Y ? AMBER : DIM, 'center', true); this.text('LOW', mx, y + S - 7 * k, 11, d.dy < -Y ? AMBER : DIM, 'center', true);
    c.fillStyle = ok ? 'rgba(120,255,150,0.13)' : 'rgba(255,190,80,0.1)'; c.fillRect(mx - X * u, my - Y * v, X * 2 * u, Y * 2 * v); c.strokeStyle = col; c.lineWidth = 2.2 * k; c.strokeRect(mx - X * u, my - Y * v, X * 2 * u, Y * 2 * v);
    const at = put(d.dx, d.dy); c.beginPath(); c.moveTo(...at); c.lineTo(...put(d.dx + d.vx, d.dy + d.vy)); c.stroke();
    c.fillStyle = ok ? WHITE : AMBER; c.beginPath(); c.arc(...at, 7 * k, 0, 7); c.fill(); this.text(`DECK ${Math.max(0, d.run).toFixed(0)} m`, mx, y + S + 16 * k, 12, col, 'center', true);
    // Only the worst of the two, so there is one thing to do.
    const side = Math.abs(d.dx) / X, up = Math.abs(d.dy) / Y, n = this.keys, [say, key] = Math.max(side, up) < 0.7 ? ['ON PATH', ''] : up >= side ? (d.dy > 0 ? ['TOO HIGH', n.down] : ['TOO LOW', n.up]) : d.dx > 0 ? ['TOO FAR RIGHT', n.left] : ['TOO FAR LEFT', n.right];
    c.font = `700 ${19 * k}px "B612", sans-serif`; const tw = c.measureText(say).width, W = tw + (key ? 62 : 28) * k, ty = jy - 92 * k, tx = jx - W / 2;
    c.fillStyle = key ? 'rgba(255,184,64,0.95)' : 'rgba(18,60,34,0.8)'; c.beginPath(); c.roundRect(tx, ty - 21 * k, W, 33 * k, 5 * k); c.fill();
    c.fillStyle = key ? '#1b1405' : WHITE; c.textAlign = 'left'; c.fillText(say, tx + 14 * k, ty + 2 * k);
    if (key) { c.fillStyle = '#1b1405'; c.beginPath(); c.roundRect(tx + W - 38 * k, ty - 17 * k, 28 * k, 25 * k, 4 * k); c.fill(); c.fillStyle = WHITE; c.textAlign = 'center'; c.fillText(key, tx + W - 24 * k, ty + 2 * k); }
  }

  /** Arc beside the jet: how close any radar is to a full track. */
  private around(w: World) {
    const c = this.c, p = w.player, k = this.k;
    let tr = 0; for (const e of w.entities) if (!e.dead && e.def.radar) tr = Math.max(tr, e.track);
    this.stage.project(p.x, p.y, p.z, pt);
    if (tr > 0.02) {
      c.lineWidth = 3 * k; c.lineCap = 'round'; c.strokeStyle = 'rgba(10,20,16,0.4)'; c.beginPath(); c.arc(pt.x, pt.y, 45 * k, 0.72 * Math.PI, 0.28 * Math.PI, true); c.stroke();
      c.strokeStyle = tr >= 1 ? RED : AMBER; c.beginPath(); c.arc(pt.x, pt.y, 45 * k, 0.72 * Math.PI, (0.72 - 0.44 * tr) * Math.PI, true); c.stroke(); c.lineCap = 'butt';
    }
    if (p.spin > 0 && p.rounds < w.jet.gunRounds * 0.3) this.text(`${p.rounds}`, pt.x + 38 * k, pt.y + 26 * k, 12, p.rounds < 25 ? RED : AMBER, 'left', true);
  }

  private tanker(w: World) {
    const c = this.c, k = this.k;
    for (const t of w.tankers) {
      if (t.leaving) continue;
      this.stage.project(t.x, t.y, t.z, pt); if (pt.behind || pt.y > this.h - 20) continue;
      const x = clamp(pt.x, 60 * k, this.w - 60 * k), roof = this.roof(x), off = pt.y < roof, y = off ? roof : pt.y;
      c.strokeStyle = BLUE; c.lineWidth = 2.4 * k; c.beginPath();
      if (off) { c.moveTo(x - 9 * k, y + 6 * k); c.lineTo(x, y - 6 * k); c.lineTo(x + 9 * k, y + 6 * k); c.stroke(); this.text('TANKER', x + 15 * k, y + 4 * k, 12, BLUE, 'left', true); }
      else { c.arc(x, y, 46 * k, 0, 7); c.stroke(); }
    }
  }

  /** Height scale beside the jet while it climbs or dives, with the reach of the guns marked in red. */
  private height(w: World, dt: number) {
    const c = this.c, k = this.k, p = w.player, moving = this.lastAgl >= 0 && Math.abs(p.agl - this.lastAgl) > 0.02;
    this.lastAgl = p.agl; this.gauge = moving ? 1.5 : Math.max(0, this.gauge - dt);
    const a = clamp(this.gauge / 0.5, 0, 1); if (a <= 0) return;
    this.stage.project(p.x, p.y, p.z, pt);
    const H = 104 * k, x = pt.x + 74 * k, y0 = pt.y + H / 2, at = (v: number) => y0 - (H * clamp((v - MIN_AGL) / (MAX_AGL - MIN_AGL), 0, 1));
    c.globalAlpha = a; this.panel(x - 9 * k, y0 - H - 10 * k, 84 * k, H + 20 * k);
    c.fillStyle = 'rgba(255,100,80,0.75)'; c.fillRect(x, at(GUN_CEILING), 5 * k, y0 - at(GUN_CEILING));
    c.fillStyle = G; c.fillRect(x, y0 - H, 5 * k, at(GUN_CEILING) - (y0 - H));
    const y = at(p.agl); c.fillStyle = WHITE; c.beginPath(); c.moveTo(x + 6 * k, y); c.lineTo(x + 14 * k, y - 5 * k); c.lineTo(x + 14 * k, y + 5 * k); c.fill();
    const low = p.agl < GUN_CEILING; this.text(low ? 'guns' : 'above', x + 19 * k, y - 1 * k, 10.5, low ? '#ff9a88' : G, 'left', true); this.text(low ? 'reach' : 'guns', x + 19 * k, y + 10 * k, 10.5, low ? '#ff9a88' : G, 'left', true);
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- panels

  private tactical(w: World, X: number, Y: number, W: number, H: number) {
    const c = this.c, k = this.k, p = w.player; this.panel(X, Y, W, H);
    c.save(); c.beginPath(); c.roundRect(X, Y, W, H, 5 * k); c.clip();
    // Over the convoy the fight is all around, so the display reaches further and looks back too.
    const wide = w.mission.kind === 'defend' || w.mission.kind === 'ships', cx = X + W / 2, cy = Y + H * (wide ? 0.62 : 0.8), sc = (H * 0.8) / (wide ? 1250 : 900);
    const at = (x: number, z: number): [number, number] => [cx + (x - p.x) * sc, cy + (z - p.z) * sc];
    // High ground, so ridges to hide behind can be planned for.
    const step = 9 * k;
    for (let y = Y + step / 2; y < Y + H; y += step) for (let x = X + step / 2; x < X + W; x += step) {
      const wx = p.x + (x - cx) / sc, s = -p.z - (y - cy) / sc, h = w.terrain.height(Math.round(wx / 24) * 24, Math.round(s / 24) * 24);
      const over = h - p.y; if (h < 0) { c.fillStyle = 'rgba(70,130,150,0.2)'; c.fillRect(x - step / 2, y - step / 2, step, step); }
      else if (h > 24) { c.fillStyle = over > 0 ? 'rgba(200,160,90,0.36)' : `rgba(165,247,189,${clamp(h / 700, 0, 0.16)})`; c.fillRect(x - step / 2, y - step / 2, step, step); }
    }
    // North, on the edge of the outer ring.
    { const r = 600 * sc, nx = cx - Math.sin(w.frame.h) * r, ny = cy - Math.cos(w.frame.h) * r; this.text('N', clamp(nx, X + 9 * k, X + W - 9 * k), clamp(ny, Y + 12 * k, Y + H - 6 * k) + 4 * k, 11, WHITE, 'center', true); }
    c.lineWidth = 1; c.strokeStyle = FAINT; for (const r of [300, 600]) { c.beginPath(); c.arc(cx, cy, r * sc, 0, 7); c.stroke(); }
    // Radar coverage against the jet as it is right now.
    for (const e of w.entities) {
      if (e.dead || !e.def.radar || e.kind === 'flanker' || (e.kind === 'zsu' && e.raider && e.track < 0.02 && e.range < 1)) continue;
      const [x, y] = at(e.x, e.z), r = e.range * sc, on = e.track >= 1, some = e.track > 0.02;
      c.fillStyle = on ? 'rgba(255,90,70,0.2)' : some ? 'rgba(255,190,90,0.17)' : 'rgba(255,150,110,0.08)'; c.strokeStyle = on ? RED : some ? AMBER : 'rgba(255,160,130,0.5)';
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.stroke();
    }
    // Attackers beyond the edge show on it, so there is always a direction to look in.
    const hold = (e: Entity): [number, number] => { const [x, y] = at(e.x, e.z); return wide && (e.raider || e.friend || e.ship) ? [clamp(x, X + 6 * k, X + W - 6 * k), clamp(y, Y + 6 * k, Y + H - 6 * k)] : [x, y]; };
    for (const e of w.entities) this.symbol(e, hold(e), p.air.target === e.id || p.surface.target === e.id);
    for (const t of w.tankers) { const [x, y] = at(t.x, t.z); c.fillStyle = BLUE; c.beginPath(); c.moveTo(x, y - 6 * k); c.lineTo(x + 5 * k, y + 5 * k); c.lineTo(x, y + 2 * k); c.lineTo(x - 5 * k, y + 5 * k); c.fill(); }
    for (const m of w.missiles) { const [x, y] = at(m.x, m.z); c.fillStyle = m.own ? G : RED; c.fillRect(x - 1.6 * k, y - 1.6 * k, 3.2 * k, 3.2 * k); }
    if (p.surface.target >= 0) { c.strokeStyle = DIM; c.setLineDash([3, 4]); c.beginPath(); c.arc(cx, cy, p.surface.range * sc, -Math.PI / 2 - 1, -Math.PI / 2 + 1); c.stroke(); c.setLineDash([]); }
    c.strokeStyle = WHITE; c.lineWidth = 1.7 * k; c.beginPath(); c.moveTo(cx, cy - 8 * k); c.lineTo(cx, cy + 7 * k); c.moveTo(cx - 6 * k, cy + 2 * k); c.lineTo(cx + 6 * k, cy + 2 * k); c.stroke();
    c.restore();
    const lab = ['UNSEEN', 'SEARCHED', 'TRACKED', 'MISSILE'][w.threat], col = [G, AMBER, RED, RED][w.threat];
    const blink = w.threat === 3 && (w.time * 6) % 1 > 0.5;
    const top = Y - 48 * k; this.panel(X, top, W, 42 * k); if (blink) { c.fillStyle = 'rgba(255,80,60,0.5)'; c.fillRect(X, top, W, 42 * k); }
    this.text(lab, X + 10 * k, top + 17 * k, 13, blink ? WHITE : col, 'left', true);
    this.text(p.bay > 0.3 ? 'BAY OPEN' : 'STEALTH', X + W - 10 * k, top + 17 * k, 11, p.bay > 0.3 ? AMBER : DIM, 'right');
    // Stealth: full when radar can hardly find the jet, empty with the wings loaded.
    const f = stealth(p.sigma), bw = W - 20 * k; c.fillStyle = FAINT; c.fillRect(X + 10 * k, top + 27 * k, bw, 6 * k); c.fillStyle = f > 0.66 ? G : f > 0.33 ? AMBER : RED; c.fillRect(X + 10 * k, top + 27 * k, bw * f, 6 * k);
  }

  /** Frame, cross and countdown around the targeting camera's picture. */
  private picture(w: World) {
    const c = this.c, k = this.k, W = 232 * k, H = 174 * k, x = 16 * k, y = this.h - 366 * k - H, s = this.stage.pod.shot;
    this.stage.pod.rect.value.set(x / this.w, y / this.h, W / this.w, H / this.h); if (!s) return;
    const mx = x + W / 2, my = y + H / 2, small = s.after > 0;
    c.strokeStyle = 'rgba(165,247,189,0.55)'; c.lineWidth = 1.5 * k; c.strokeRect(x, y, W, H);
    c.strokeStyle = 'rgba(243,255,246,0.9)'; c.lineWidth = 1.2 * k; c.beginPath();
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(mx + a * 9 * k, my + b * 9 * k); c.lineTo(mx + a * 34 * k, my + b * 34 * k); }
    const q = 22 * k; for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.moveTo(mx + a * q, my + b * (q - 7 * k)); c.lineTo(mx + a * q, my + b * q); c.lineTo(mx + a * (q - 7 * k), my + b * q); } c.stroke();
    this.text(s.weapon, x + 8 * k, y + 17 * k, 11.5, WHITE, 'left', true); this.text(s.name, x + W - 8 * k, y + 17 * k, 11.5, WHITE, 'right', true);
    if (small) this.text(s.hit ? 'DESTROYED' : 'IMPACT', mx, y + H - 11 * k, 13, s.hit ? G : AMBER, 'center', true); else this.text(`IMPACT IN ${Math.max(0, s.left).toFixed(0)}`, x + 8 * k, y + H - 10 * k, 11.5, WHITE);
  }

  private symbol(e: Entity, [x, y]: [number, number], sel: boolean) {
    const c = this.c, k = this.k; if (e.dead) return;
    c.lineWidth = 1.4 * k;
    if (e.kind === 'carrier' || e.kind === 'destroyer') { const q = e.kind === 'carrier' ? 1 : 0.55; c.fillStyle = BLUE; c.fillRect(x - 5 * q * k, y - 18 * q * k, 10 * q * k, 36 * q * k); return; }
    if (e.ship) { const H = HULLS[e.kind]!, L = Math.max(9, H.length * 0.075) * k, B = Math.max(2.6, H.beam * 0.13) * k; c.save(); c.translate(x, y); c.rotate(e.heading); c.beginPath(); c.moveTo(0, -L); c.lineTo(B, -L * 0.45); c.lineTo(B, L); c.lineTo(-B, L); c.lineTo(-B, -L * 0.45); c.closePath(); c.fillStyle = e.ship.launch < Infinity ? AMBER : 'rgba(255,194,97,0.4)'; c.fill(); c.strokeStyle = sel ? WHITE : AMBER; c.lineWidth = (sel ? 2.2 : 1.4) * k; c.stroke(); c.restore(); return; }
    if (e.friend && e.air) { c.save(); c.translate(x, y); c.rotate(e.heading); c.fillStyle = BLUE; c.beginPath(); c.moveTo(0, -8 * k); c.lineTo(8 * k, 3 * k); c.lineTo(1.6 * k, 1 * k); c.lineTo(1.4 * k, 8 * k); c.lineTo(-1.4 * k, 8 * k); c.lineTo(-1.6 * k, 1 * k); c.lineTo(-8 * k, 3 * k); c.fill(); c.restore(); return; }
    if (e.friend) { c.fillStyle = BLUE; c.fillRect(x - 2.4 * k, y - 2.4 * k, 4.8 * k, 4.8 * k); return; }
    if (e.raider && !e.air) { c.fillStyle = e.state === 'fight' ? AMBER : RED; c.beginPath(); c.arc(x, y, 3 * k, 0, 7); c.fill(); if (sel) { c.strokeStyle = WHITE; c.strokeRect(x - 6 * k, y - 6 * k, 12 * k, 12 * k); } return; }
    if (e.air) {
      c.save(); c.translate(x, y); c.rotate(e.heading); if (e.kind === 'shahed') c.scale(0.7, 0.7); else if (e.slot) c.scale(1.45, 1.45); c.fillStyle = e.kind === 'flanker' || e.kind === 'asm' ? RED : AMBER; c.beginPath(); c.moveTo(0, -5 * k); c.lineTo(4 * k, 4 * k); c.lineTo(-4 * k, 4 * k); c.fill(); c.restore();
    } else if (e.primary) { c.strokeStyle = AMBER; c.fillStyle = 'rgba(255,194,97,0.35)'; c.beginPath(); c.moveTo(x, y - 6 * k); c.lineTo(x + 6 * k, y + 4 * k); c.lineTo(x - 6 * k, y + 4 * k); c.closePath(); c.fill(); c.stroke(); }
    else if (e.def.radar) { c.fillStyle = e.track >= 1 ? RED : 'rgba(255,170,140,0.95)'; c.fillRect(x - 2.6 * k, y - 2.6 * k, 5.2 * k, 5.2 * k); }
    else { c.fillStyle = 'rgba(210,225,215,0.55)'; c.fillRect(x - 1.4 * k, y - 1.4 * k, 2.8 * k, 2.8 * k); }
    if (sel) { c.strokeStyle = WHITE; c.strokeRect(x - 6 * k, y - 6 * k, 12 * k, 12 * k); }
  }

  private weapons(w: World) {
    const c = this.c, k = this.k, p = w.player, all = Object.keys(w.loadout.stores);
    const air = all.filter(isAir), ground = all.filter((q) => !isAir(q)), rows = Math.max(1, air.length, ground.length);
    const H = (32 + rows * 18) * k, y = this.h - H - 16 * k, gap = 6 * k, wide = 152 * k, slim = 122 * k, total = wide * 2 + slim * 2 + gap * 3;
    let x = Math.max((this.w - total) / 2, 236 * k);
    const group = (title: string, ids: string[], key: Key, aim: Aim) => {
      const ready = aim.lock >= 1, empty = !ids.some((q) => p.stores[q] > 0);
      this.panel(x, y, wide, H);
      if (ready || this.denied[key] > 0) { c.strokeStyle = this.denied[key] > 0 ? AMBER : WHITE; c.lineWidth = 2 * k; c.beginPath(); c.roundRect(x, y, wide, H, 5 * k); c.stroke(); }
      this.text(title, x + 9 * k, y + 18 * k, 11.5, empty ? AMBER : DIM); if (!empty) this.key(this.keyFor(key), x + wide - 7 * k, y + 14 * k, ready);
      ids.forEach((q, i) => {
        const n = p.stores[q], next = q === aim.weapon && n > 0, col = !n ? 'rgba(165,247,189,0.3)' : next ? WHITE : G, yy = y + (39 + i * 18) * k;
        this.text(WEAPONS[q].short, x + 9 * k, yy, 12.5, col, 'left', next); this.text(String(n), x + wide - 10 * k, yy, 13.5, col, 'right', true);
      });
      x += wide + gap;
    };
    const single = (title: string, count: number, low: number, key: string) => {
      this.panel(x, y, slim, H); this.text(title, x + 9 * k, y + 18 * k, 11.5, DIM); this.text(String(count), x + 9 * k, y + 41 * k, 17, count < low ? AMBER : G, 'left', true); this.key(key, x + slim - 7 * k, y + 35 * k, false);
      x += slim + gap;
    };
    group('AIR', air, 'air', p.air); group('GROUND', ground, 'ground', p.surface);
    single('CANNON', p.rounds, w.jet.gunRounds * 0.2, this.keys.gun); single('FLARE CHAFF', p.counters, 3, this.keys.counter);
    if (this.hint) {
      c.font = `400 ${15 * k}px "B612", sans-serif`; const tw = c.measureText(this.hint).width;
      this.panel(this.w / 2 - tw / 2 - 14 * k, y - 44 * k, tw + 28 * k, 30 * k); c.textAlign = 'center'; c.fillStyle = WHITE; c.fillText(this.hint, this.w / 2, y - 24 * k);
    }
  }
  /** A key cap, right-aligned at x. Filled for the key that fires. */
  private key(s: string, x: number, y: number, strong: boolean) {
    const c = this.c, k = this.k; c.font = `700 ${11 * k}px "B612 Mono", monospace`;
    const w = Math.max(19 * k, c.measureText(s).width + 10 * k), h = 19 * k;
    c.beginPath(); c.roundRect(x - w, y - h / 2, w, h, 3 * k);
    if (strong) { c.fillStyle = G; c.fill(); } else { c.strokeStyle = DIM; c.lineWidth = 1.2 * k; c.stroke(); }
    c.fillStyle = strong ? '#0b1a14' : WHITE; c.textAlign = 'center'; c.fillText(s, x - w / 2, y + 4 * k);
  }
  /** Show keyboard keys, or gamepad buttons when one is in use. */
  keys: Names = KEYS;

  private state(w: World) {
    const c = this.c, k = this.k, p = w.player, W = 172 * k, H = 172 * k, x = this.w - W - 16 * k;
    // In a narrow window it stands on top of the weapons instead of over them.
    const y = this.h - H - (Math.max(this.w / 2 - 283 * k, 236 * k) + 572 * k > x ? 108 : 16) * k; this.panel(x, y, W, H);
    const row = (i: number, name: string, v: number, val: string, low = 0.3, mid = 0.6) => {
      const yy = y + (24 + i * 25) * k, col = v < low ? RED : v < mid ? AMBER : G; this.text(name, x + 11 * k, yy, 11, DIM); this.text(val, x + W - 11 * k, yy, 11.5, col, 'right', true);
      c.fillStyle = FAINT; c.fillRect(x + 11 * k, yy + 5 * k, W - 22 * k, 3 * k); c.fillStyle = col; c.fillRect(x + 11 * k, yy + 5 * k, (W - 22 * k) * clamp(v, 0, 1), 3 * k);
    };
    row(0, 'HULL', p.hull / w.jet.hull, `${Math.ceil((p.hull / w.jet.hull) * 100)}%`); row(1, 'FUEL', p.fuel / w.jet.fuel, `${Math.ceil((p.fuel / w.jet.fuel) * 100)}%`, 0.12, 0.28);
    row(2, 'ENGINE', p.systems.engine, p.out ? `${p.weak ? 'LEFT' : 'RIGHT'} OUT` : p.systems.engine > 0.95 ? 'OK' : `${Math.round(p.systems.engine * 100)}%`); row(3, 'RADAR', p.systems.radar, p.systems.radar > 0.95 ? 'OK' : `${Math.round(p.systems.radar * 100)}%`); row(4, 'CONTROLS', p.systems.controls, p.systems.controls > 0.95 ? 'OK' : `${Math.round(p.systems.controls * 100)}%`);
    const agl = Math.round((p.y - p.ground) * 10); this.text('HEIGHT', x + 11 * k, y + 155 * k, 11, DIM); this.text(`${agl} ft`, x + W - 11 * k, y + 156 * k, 14, agl < 450 ? G : WHITE, 'right', true);
  }

  private top(w: World, dt: number) {
    const c = this.c, k = this.k, W = 360 * k, x = (this.w - W - 100 * k) / 2, y = 22 * k, f = clamp(w.anchor / w.mission.length, 0, 1);
    if (w.mission.kind === 'defend') { this.watch(w, y); this.messages(dt); return; }
    if (w.mission.kind === 'intercept') { this.fleet(w, y); this.messages(dt); return; }
    if (w.mission.kind === 'escort') { this.buffs(w, y); this.messages(dt); return; }
    if (w.mission.kind === 'ships') { this.hunt(w, y); this.messages(dt); return; }
    // Progress line with the targets marked on it.
    this.panel(x - 14 * k, y - 11 * k, W + 128 * k, 26 * k); c.fillStyle = 'rgba(165,247,189,0.2)'; c.fillRect(x, y, W, 4 * k); c.fillStyle = G; c.fillRect(x, y, W * f, 4 * k);
    let last = -1e9;
    for (const s of w.mission.spawns) { if (!s.primary || s.wreck || s.s - last < 300) continue; last = s.s; c.fillStyle = w.tally.primaries >= w.tally.primariesTotal ? G : w.anchor > s.s + 60 ? FAINT : AMBER; const tx = x + (W * s.s) / w.mission.length; c.beginPath(); c.moveTo(tx, y - 4 * k); c.lineTo(tx + 7 * k, y + 8 * k); c.lineTo(tx - 7 * k, y + 8 * k); c.fill(); }
    this.text(`${w.mission.goal.hud} ${w.tally.primaries}/${w.tally.primariesTotal}`, x + W + 14 * k, y + 7 * k, 11, w.tally.primaries >= w.tally.primariesTotal ? G : AMBER);
    this.messages(dt);
  }

  /** For an intercept: which raid, the seconds until a launch, and how many hits the fleet can still take. */
  private fleet(w: World, y: number) {
    const c = this.c, k = this.k, n = w.mission.raids!.length, { n: left, first, drones } = w.bombers(), W = 470 * k, x = (this.w - W) / 2, due = this.due; this.panel(x, y - 13 * k, W, 32 * k);
    this.text(`RAID ${w.wave}/${n}`, x + 14 * k, y + 8 * k, 12.5, G, 'left', true);
    const inbound = w.entities.some((e) => e.kind === 'asm' && !e.dead);
    this.text(inbound ? 'MISSILE AWAY' : left ? `${left} ${drones ? 'DRONES ' : ''}LEFT${due || first > 98 ? '' : `, LAUNCH IN ${Math.ceil(first)}`}` : 'CLEAR', x + 104 * k, y + 8 * k, 12.5, inbound ? RED : left ? AMBER : G);
    this.text('FLEET', x + 312 * k, y + 8 * k, 12.5, DIM);
    for (let i = 0; i < w.tally.convoy; i++) { const bx = x + (364 + i * 23) * k; c.fillStyle = i < w.tally.saved ? BLUE : FAINT; c.fillRect(bx, y - 1 * k, 18 * k, 9 * k); }
    this.soon(y);
  }
  private soon(y: number) {
    const c = this.c, k = this.k, due = this.due; if (!due) return;
    // The last seconds, too big to miss. Each second lands with a small bump.
    const col = hurry(due), Q = 216 * k, qx = (this.w - Q) / 2, qy = y + 24 * k, wide = '"B612", sans-serif', bump = clamp((due % 1) * 5 - 4, 0, 1);
    this.panel(qx, qy, Q, 50 * k); this.text('LAUNCH IN', qx + 16 * k, qy + 30 * k, 16, col, 'left', true, wide); this.text(`${Math.ceil(due)}`, qx + Q - 38 * k, qy + (37 + bump * 1.5) * k, 34 + bump * 5, col, 'center', true, wide);
    c.fillStyle = FAINT; c.fillRect(qx, qy + 46 * k, Q, 4 * k); c.fillStyle = col; c.fillRect(qx, qy + 46 * k, Q * clamp(due / SOON, 0, 1), 4 * k);
  }

  /** For an attack on ships: how whole each of them still is, the time to the next launch, and how many hits our own fleet can still take. */
  private hunt(w: World, y: number) {
    const c = this.c, k = this.k, own = w.entities.filter((e) => e.ship), gone = Math.max(0, w.tally.primariesTotal - own.length), all = Math.max(own.length, w.tally.primariesTotal), { n, first } = w.launchers(), bars = all * 34 + 34, W = (436 + bars) * k, x = (this.w - W) / 2, q = x + (80 + bars) * k; this.panel(x, y - 13 * k, W, 32 * k);
    // The ships in the order they have to go, and the ones that count now brighter than the rest.
    const R = w.rounds, stages = w.mission.spawns.filter((s) => s.primary && !s.wreck).map((s) => s.stage ?? 0);
    this.text(R ? `STAGE ${R.lap + 1}/${R.laps.length}` : 'SHIPS', x + 12 * k, y + 8 * k, 12.5, G, 'left', true);
    // Out at the start of the list when something has already left it.
    for (let i = 0; i < all; i++) {
      const e = own[i - gone], f = e && !e.dead ? clamp(e.hp / w.full(e), 0, 1) : 0, st = e?.stage ?? stages[i] ?? 0, bx = x + (94 + i * 34 + st * 7) * k; c.fillStyle = FAINT; c.fillRect(bx, y - 1 * k, 28 * k, 9 * k);
      if (f) { c.globalAlpha = R && st > R.lap ? 0.5 : 1; c.fillStyle = AMBER; c.fillRect(bx, y - 1 * k, 28 * k * f, 9 * k); c.globalAlpha = 1; }
      else { c.strokeStyle = G; c.lineWidth = 2 * k; c.beginPath(); c.moveTo(bx + 9 * k, y + 3 * k); c.lineTo(bx + 13 * k, y + 7 * k); c.lineTo(bx + 20 * k, y); c.stroke(); }
    }
    const inbound = w.entities.some((e) => e.kind === 'asm' && !e.dead);
    this.text(inbound ? 'MISSILE AWAY' : !n ? 'NO LAUNCHERS LEFT' : first < 60 ? `LAUNCH IN ${Math.ceil(first)}` : `${n} LAUNCHER${n > 1 ? 'S' : ''} LEFT`, q + 8 * k, y + 8 * k, 12.5, inbound ? RED : n ? hurry(first) : G, 'left', n > 0);
    this.text('FLEET', q + 176 * k, y + 8 * k, 12.5, DIM);
    for (let i = 0; i < w.tally.convoy; i++) { c.fillStyle = i < w.tally.saved ? BLUE : FAINT; c.fillRect(q + (226 + i * 23) * k, y - 1 * k, 18 * k, 9 * k); }
    this.soon(y);
  }

  /** For an escort: the way to the target, the fighters behind the bombers, and the state of each bomber. */
  private buffs(w: World, y: number) {
    const c = this.c, k = this.k, n = w.stalkers(), W = 520 * k, x = (this.w - W) / 2, L = 128 * k, bx = x + 74 * k, left = w.mission.drop! - w.anchor; this.panel(x, y - 13 * k, W, 32 * k);
    this.text('TARGET', x + 12 * k, y + 8 * k, 12.5, DIM); c.fillStyle = FAINT; c.fillRect(bx, y + 1 * k, L, 5 * k); c.fillStyle = G; c.fillRect(bx, y + 1 * k, L * clamp(w.anchor / w.mission.drop!, 0, 1), 5 * k);
    this.text(w.dropped ? 'BOMBS AWAY' : n ? `${n} BEHIND THEM` : `${(Math.max(0, left) / 1000).toFixed(1)} KM`, bx + L + 12 * k, y + 8 * k, 12.5, n && !w.dropped ? (w.time * 4) % 1 > 0.4 ? RED : AMBER : G, 'left', true);
    this.text('B-52s', x + 338 * k, y + 8 * k, 12.5, DIM);
    const own = this.crew(w); for (let i = 0; i < w.tally.convoy; i++) { const f = own[i] ?? 0, qx = x + (386 + i * 31) * k; c.fillStyle = FAINT; c.fillRect(qx, y - 1 * k, 25 * k, 9 * k); c.fillStyle = f > 0.5 ? BLUE : f > 0.25 ? AMBER : RED; if (f) c.fillRect(qx, y - 1 * k, 25 * k * f, 9 * k); else { c.strokeStyle = RED; c.lineWidth = 1.6 * k; c.strokeRect(qx, y - 1 * k, 25 * k, 9 * k); } }
  }
  /** What is left of each bomber. They leave the list once shot down or on their way home, so this remembers. */
  private left = new Map<number, number>(); private leftOf: World | null = null;
  private crew(w: World) { if (this.leftOf !== w) { this.leftOf = w; this.left.clear(); } for (const e of w.entities) if (e.kind === 'b52') this.left.set(e.id, e.dead ? 0 : e.hp / e.def.hp); return [...this.left.values()]; }

  /** For a defence: the wave, what is left of it, and the state of every vehicle. */
  private watch(w: World, y: number) {
    const c = this.c, k = this.k, n = w.mission.waves!.length, left = w.attackers(), W = 420 * k, x = (this.w - W) / 2; this.panel(x, y - 13 * k, W, 32 * k);
    this.text(`WAVE ${w.wave}/${n}`, x + 14 * k, y + 8 * k, 12.5, G, 'left', true); this.text(left ? `${left} LEFT` : 'CLEAR', x + 104 * k, y + 8 * k, 12.5, left ? AMBER : G);
    this.text('CONVOY', x + 196 * k, y + 8 * k, 12.5, DIM);
    const own = w.entities.filter((e) => e.friend); for (let i = 0; i < w.tally.convoy; i++) { const e = own[i], f = e && !e.dead ? e.hp / e.def.hp : 0, bx = x + (258 + i * 30) * k; c.fillStyle = FAINT; c.fillRect(bx, y - 1 * k, 24 * k, 9 * k); c.fillStyle = f > 0.5 ? BLUE : f > 0.25 ? AMBER : RED; if (f) c.fillRect(bx, y - 1 * k, 24 * k * f, 9 * k); else { c.strokeStyle = RED; c.lineWidth = 1.6 * k; c.beginPath(); c.moveTo(bx + 8 * k, y - 1 * k); c.lineTo(bx + 16 * k, y + 8 * k); c.moveTo(bx + 16 * k, y - 1 * k); c.lineTo(bx + 8 * k, y + 8 * k); c.stroke(); } }
  }

  private messages(dt: number) {
    const c = this.c, k = this.k;
    let yy = 40 * k; const rx = this.w - 16 * k;
    for (const m of this.msgs) {
      m.t += dt; const a = clamp(m.t / 0.15, 0, 1) * clamp((5.2 - m.t) / 0.7, 0, 1); if (a <= 0) continue; c.globalAlpha = a;
      c.font = `400 ${14 * k}px "B612", sans-serif`; const tw = c.measureText(m.text).width; c.fillStyle = PANEL; c.beginPath(); c.roundRect(rx - tw - 26 * k, yy - 18 * k, tw + 26 * k, 28 * k, 5 * k); c.fill();
      c.textAlign = 'right'; c.fillStyle = m.tone === 'bad' ? '#ff9a88' : m.tone === 'good' ? '#c9ffd8' : WHITE; c.fillText(m.text, rx - 13 * k, yy + 1 * k); c.globalAlpha = 1; yy += 34 * k;
    }
    this.msgs = this.msgs.filter((m) => m.t < 5.2);
  }
}
