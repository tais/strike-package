import '@fontsource/b612/400.css';
import '@fontsource/b612/700.css';
import '@fontsource/b612-mono/400.css';
import '@fontsource/b612-mono/700.css';
import './style.css';
import { JETS, MISSIONS, loaded, type JetId } from './sim/data.ts';
import { bill, inReach, pay, ticked, type Hangar } from './hangar.ts';
import { World, idleInput, settle, type Aim, type PlayerInput } from './sim/world.ts';
import { harder } from './sim/ace.ts';
import { arcade, arm } from './sim/arcade.ts';
import { Stage } from './render/stage.ts';
import { Input } from './input.ts';
import { Sound } from './audio.ts';
import { Radio } from './radio.ts';
import { Hud } from './ui/hud.ts';
import { RouteChart } from './ui/chart.ts';
import { BASIC, DAYS, LEVELS, START_K, again, campaignMissions, endDay, firstJet, flyable, newWar, rate, sortie, stale, type Level, type Report, type War } from './campaign.ts';
import { briefing, clearScreen, debrief, notice, pause, scores, type Choice } from './ui/screens.ts';

const KEY = 'strike-package';
/** `mixes` in the hangar: mostly air, mixed or mostly ground, for each level where the player picked one. */
interface Save extends Hangar { mission: string; jet: JetId; level: Level; flown: number; quiet?: boolean;
  /** Playing the campaign, and how it stands. */
  campaign?: boolean; war?: War | null;
  /** Playing for points, and the best score on each level. */
  arcade?: boolean; best?: Record<string, number> }
const save: Save = { budgetK: START_K, jets: [BASIC], mission: 'depot-raid', jet: 'f35a', loads: {}, owned: [], fitted: {}, free: {}, level: 'training', flown: 0 };
// A save from before the F-16V, or from before jets had to be unlocked, is left alone: that player starts fresh.
try { const old = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (old?.jets?.includes(BASIC)) Object.assign(save, old); } catch { /* private window: play without saving */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* same */ } };

const params = new URLSearchParams(location.search);
const view = document.getElementById('view') as HTMLCanvasElement, hudEl = document.getElementById('hud') as HTMLCanvasElement;
const myMission = () => MISSIONS[save.mission] ?? MISSIONS['depot-raid'];
/** The chosen jet and load, whatever an older save says. */
const myJet = () => JETS[save.jet] ?? JETS.f35a;
const myMix = () => save.mixes?.[myMission().id] ?? myMission().mix;
const myLoad = () => loaded(myJet().loadouts.find((l) => l.id === save.loads[save.jet]) ?? myJet().loadouts[0], myMix(), save.arcade ? undefined : myMission());
/** Arcade has its own crowd, so Ace is not for there. */
const myLevel = (): Level => save.level;
const atWar = () => (save.campaign ? save.war ?? null : null);
const input = new Input(), sound = new Sound(), radio = new Radio();
radio.on = !save.quiet; radio.onAir = (who, on) => sound.talk(who !== 'jet', on);
let stage: Stage, hud: Hud, chart: RouteChart;
let world: World | null = null;
let mode: 'briefing' | 'loading' | 'flying' | 'paused' | 'debrief' = 'briefing';
let last = 0, runs = 0, told: World | null = null;
/** Replaced by a test pilot in development. */
let pilot: ((w: World) => PlayerInput) | null = null;

function resize() { stage.resize(innerWidth, innerHeight); hud.resize(innerWidth, innerHeight); }

function toBriefing() {
  mode = 'briefing'; radio.stop(); input.capture = false; document.body.classList.remove('flying'); hud.clear();
  if (!JETS[save.jet]) save.jet = 'f35a';
  if (save.arcade) save.campaign = false;
  const war = save.campaign ? (save.war ??= newWar()) : null;
  if (war) {
    if (!flyable(war, save.jet) || (!save.jets.includes(save.jet) && bill(save, save.jet).short)) save.jet = firstJet(war, save.jets);
    if (again(war, myMission().id)) save.mission = campaignMissions().find((m) => !again(war, m.id))!.id;
  }
  const keep = (c: Choice) => { save.mission = c.mission; save.jet = c.jet; save.loads[c.jet] = c.load; save.level = c.level; if (c.mix) (save.mixes ??= {})[c.mission] = c.mix; store(); };
  briefing({
    war, best: save.arcade ? (save.best ??= {}) : null, onMode(m) { sound.start(); sound.click(); save.campaign = m === 'campaign'; save.arcade = m === 'arcade'; store(); toBriefing(); },
    chart, save, choice: { mission: myMission().id, jet: save.jet, load: myLoad().id, level: myLevel() }, pad: input.padActive,
    onExtras() { store(); sound.start(); sound.click(); },
    onReset() { sound.click(); Object.assign(save, { war: null, budgetK: START_K, jets: [BASIC], owned: [], fitted: {} }); store(); toBriefing(); },
    onChange(c) { sound.start(); sound.click(); keep(c); },
    onFly(c) { keep(c); void fly(); },
  });
}

/** Put the chosen jet over the chosen country. */
function setUp() {
  const m = myMission(), war = atWar();
  world = new World(save.arcade ? arcade(harder(m, myLevel()), myLevel()) : sortie(m, war, myLevel()), save.jet, save.arcade ? arm(save.jet, myLoad()) : myLoad(), params.has('seed') ? Number(params.get('seed')) : Date.now() % 100000 + runs++, LEVELS[myLevel()].damage, ticked(save, save.jet, !!war));
  sound.fit(world.jetId, world.jet.gun, world.map.land.snow); radio.reset(world);
  stage.load(world);
}
async function fly() {
  if (mode === 'loading') return; if (atWar()) { if (!pay(save, save.jet)) return; store(); } sound.start(); mode = 'loading'; const page = document.getElementById('screen')!; page.inert = true;
  // One frame first, so the button can say what is happening.
  await new Promise((go) => setTimeout(go, 30)); setUp(); await stage.ready(); page.inert = false; takeOff();
}
function takeOff() {
  hud.reset(); input.flush(); input.capture = true; last = performance.now();
  mode = 'flying'; clearScreen(); document.body.classList.add('flying'); (document.activeElement as HTMLElement | null)?.blur();
}

let today = 1;
/** In the campaign every flight uses up a day, whatever came of it. */
function closeDay(w: World): Report | null {
  const war = atWar(); if (!war) return null;
  today = war.day; const r = endDay(war, w, myLevel(), (j) => inReach(save, j)); save.budgetK += r.prizeK; if (r.over) save.war = null; return r;
}
function finish() {
  const w = world!; mode = 'debrief'; radio.stop(); input.capture = false; document.body.classList.remove('flying');
  save.flown++;
  if (w.mission.arcade) {
    // Points only: the budget stays as it was.
    const best = (save.best ??= {}), old = best[w.mission.id] ?? 0, total = w.tally.score + bonus(w).reduce((a, b) => a + b.n, 0); if (total > old) best[w.mission.id] = total; store();
    scores({ world: w, bonus: bonus(w), total, old, onAgain() { void fly(); }, onPlan: toBriefing }); return;
  }
  // The money first: it can be what buys the next jet, and then the war is not lost.
  const war = atWar(), id = w.mission.id, lv = myLevel(), wage = war ? { level: lv, rate: rate(war, id, lv), stale: stale(war, id, lv) } : null; if (wage) save.budgetK += Math.round(settle(w).gain * wage.rate);
  const report = closeDay(w); store();
  debrief({ world: w, wage, budgetK: save.budgetK, report, day: today, onAgain() { void fly(); }, onPlan: toBriefing });
}

/** What a finished arcade flight adds to the score. */
function bonus(w: World) {
  if (w.phase !== 'success') return [];
  const t = w.tally, out = [{ label: 'Mission complete', n: 10000 }, { label: 'Hull left', n: Math.round((w.player.hull / w.jet.hull) * 50) * 100 }];
  if (t.convoy) out.push({ label: w.mission.kind === 'intercept' || w.mission.kind === 'ships' ? 'Hits the fleet was spared' : w.mission.kind === 'escort' ? 'B-52s that made it' : 'Convoy vehicles saved', n: t.saved * 2000 });
  if (t.wire) out.push({ label: `Carrier landing, wire ${t.wire}`, n: t.wire === 3 ? 5000 : 4000 });
  return out;
}

function setPaused(on: boolean) {
  if (on && mode === 'flying') { mode = 'paused'; radio.stop(); input.capture = false; document.body.classList.remove('flying'); const war = atWar(), extra = !!war && again(war, world!.mission.id); pause({ pad: input.padActive, campaign: !!war && !extra, onResume: () => setPaused(false), onQuit: () => { if (war && !extra) { if (war.day >= DAYS) { finish(); return; } closeDay(world!); store(); } toBriefing(); } }); }
  else if (!on && mode === 'paused') { mode = 'flying'; input.capture = true; clearScreen(); input.flush(); document.body.classList.add('flying'); }
}

/** One tip at a time over the empty sea, then only when it matters. */
function hint(w: World) {
  const k = input.names, t = w.time - w.since, p = w.player, on = w.deck?.state;
  // Landing is rare and works differently, so everybody gets this one.
  if (on === 'approach' && w.phase === 'flying') return w.deck!.t < 7 ? 'The jet comes down by itself. Only steer it through the gates' : '';
  // The catapult has the jet for a few seconds. Say so, or it looks as if the keys don't work.
  if (on === 'hold' || on === 'stroke') return 'Catapult launch. You fly from the end of the deck';
  if (on === 'trap' || myLevel() !== 'training' || w.phase !== 'flying') return '';
  const T = w.mission.terrain, defend = w.mission.kind === 'defend';
  if (t > 1 && t < 5) return input.padActive ? 'Left stick to turn, climb and dive' : 'A and D turn, W climbs, S dives';
  if (w.mission.arcade && t >= 5 && t < 11) return `Hold ${k.air} or ${k.ground} to keep firing. Quick kills in a row multiply your score`;
  if (defend) {
    if (t >= 5 && t < 10) return 'The route circles the convoy by itself. You move left and right of it';
    if (t >= 10 && t < 15) return `${k.ground} fires at the vehicle in the box. ${k.next} picks the next one`;
    if (t >= 15 && t < 20) return 'Green smoke marks the convoy. Stay high over gun trucks and flak';
  } else if (w.mission.kind === 'intercept') {
    if (t >= 5 && t < 9) return 'The number over a bomber is the seconds until it launches at the fleet';
    if (t >= 9 && t < 14) return `${k.air} fires at the bomber in the box. ${k.next} picks the next one`;
    if (t >= 14 && t < 18) return 'Line up behind a bomber to use the cannon';
    if (w.entities.some((e) => e.kind === 'asm' && !e.dead)) return `Missile away: shoot it down with ${k.air} before it gets clear`;
    if (!w.jet.afterburning && w.bombers().n && t < 60) return 'They are faster than you: hold full throttle to keep up';
  } else if (w.mission.kind === 'ships') {
    if (t >= 5 && t < 10) return 'Every pass goes straight over the ships. Sink both destroyers to move in closer';
    if (t >= 10 && t < 15) return `${k.ground} drops on the ship in the box. ${k.next} picks another one`;
    if (t >= 15 && t < 20) return 'Every hit knocks out guns and launchers. Still afloat? You come around for another run';
    if (w.entities.some((e) => e.kind === 'asm' && !e.dead)) return `Missile on its way to our fleet: shoot it down with ${k.air}`;
  } else if (w.mission.kind === 'escort') {
    if (t >= 5 && t < 9) return 'Fly with the B-52s and shoot down whatever gets behind them';
    if (t >= 9 && t < 14) return `${k.air} fires at the fighter in the box, ${k.ground} at the missile sites`;
    if (t >= 14 && t < 18) return 'Missile sites fire at the bombers too. Hold full throttle to get there first';
    if (w.stalkers() && w.entity(p.air.target)?.state === 'stalk' && p.air.lock >= 1) return `Fighter behind a B-52: press ${k.air}, or line up and use the cannon`;
  } else if (t >= 5 && t < 10) return 'Low hides you from radar. High keeps you above the guns and gives bombs range';
  else if (w.mission.kind === 'strike' && t >= 10 && t < 15) return `${k.air} fires at aircraft, ${k.ground} at the ground. The jet picks the weapon`;
  const g = w.entity(p.surface.target), a = w.entity(p.air.target), tk = w.tankers.find((q) => !q.leaving);
  if (w.threat === 3) return `On TURN, throw it hard left or right. ${k.counter} drops flares and chaff`;
  if (tk && p.z - tk.z < 340) return 'Tanker: fly into it to restock and repair';
  const hills = T.kind === 'coast' ? T.hills : T.kind === 'mountain' ? T.from + 500 : 1e9;
  if (w.anchor > hills - 100 && w.anchor < hills + 330) return 'On the display, amber is ground above you. Keep it between you and the red rings';
  if (g?.primary && p.surface.lock >= 1) return `Target in range: press ${k.ground}`;
  if (g?.primary && !p.surface.inRange && p.agl < 90) return 'Climb to reach the target';
  if (a?.kind === 'flanker' && p.air.lock >= 1 && !w.covered(a)) return `Fighter locked: press ${k.air}`;
  return '';
}

function step(w: World, dt: number, inp: PlayerInput) {
  const n = Math.max(1, Math.ceil(dt / (1 / 50)));
  for (let i = 0; i < n; i++) w.step(dt / n, i ? { ...inp, missile: false, bomb: false, nextTarget: false, counter: false } : inp);
}

function dispatch(w: World) {
  const p = w.player;
  for (const e of w.events) {
    stage.handle(e); radio.event(e, w);
    switch (e.type) {
      case 'kill': if (e.points) { const q = w.entity(e.id); if (q) hud.pop(q, e.points); } break;
      case 'explosion': { const d = Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z); if (e.bomber) sound.bomb(d); else sound.boom(e.size, d); break; }
      case 'flak': { const d = Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z); if (d < 170) sound.boom(e.near ? 0.7 : 0.45, d * 1.6); break; }
      case 'ignite': sound.launch(false, Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) * 0.6); break;
      case 'launch': sound.launch(e.own, Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z)); break;
      case 'release': sound.release(); break;
      case 'flares': if (e.own) sound.flares(); break;
      case 'gun': if (e.own) sound.fire(); break;
      case 'restock': sound.restock(); break;
      case 'cat': sound.cat(); break;
      case 'trap': sound.trap(); break;
      case 'decoy': sound.release(); break;
      case 'damage': sound.hit(); hud.hit(); break;
      case 'flameout': sound.flameout(); break;
      case 'warn': if (e.what === 'deny' || e.what === 'empty') { sound.deny(); if (e.key) hud.deny(e.key); } break;
      case 'msg': hud.message(e.text, e.tone); break;
    }
  }
  w.events.length = 0;
}

function frame(now: number) {
  const dt = Math.min(0.06, Math.max(0.0005, (now - last) / 1000)); last = now;
  tick(dt); draw();
}

function tick(dt: number) {
  const inp = input.read();
  if (input.took('mute')) { radio.muted = sound.toggleMute(); if (radio.muted) radio.stop(); }
  if (input.took('voice')) { radio.on = !radio.on; if (!radio.on) radio.stop(); save.quiet = !radio.on; store(); if (mode === 'flying') hud.message(radio.on ? 'Radio on' : 'Radio off', 'info'); }
  if (input.took('pause')) { if (mode === 'flying') setPaused(true); else if (mode === 'paused') setPaused(false); }
  if (mode === 'flying') input.took('confirm');
  // Most games steer with the arrow keys, so say it once a flight when somebody tries.
  if (input.took('arrows') && mode === 'flying' && world !== told) { told = world; hud.message('Steer with W, A, S and D', 'info'); }
  if (!world || mode === 'briefing' || mode === 'loading') { sound.frame(null, false); return; }
  const w = world;
  if (mode === 'flying') {
    // In arcade mode a weapon key held down fires at one target after another.
    if (w.mission.arcade) {
      // A held key fires at each new target once, and again only if the first shot missed.
      const p = w.player, ripe = (a: Aim) => { const e = w.entity(a.target); return a.lock >= 1 && !!e && !w.covered(e); };
      inp.missile ||= input.holding('air') && ripe(p.air); inp.bomb ||= input.holding('ground') && ripe(p.surface);
    }
    step(w, dt, pilot ? pilot(w) : inp);
    dispatch(w); radio.update(w, dt);
    if (w.phase !== 'flying' && w.phaseFor > (w.phase === 'down' ? 3.2 : 1.6)) finish();
  } else if (mode === 'debrief' && w.phase !== 'down') { step(w, dt, idleInput()); w.events.length = 0; }
  sound.frame(w, mode === 'flying');
  stage.update(mode === 'paused' ? 0.0001 : dt, mode === 'paused');
  hud.keys = input.names; hud.hint = hint(w);
  if (mode === 'flying' || mode === 'paused') hud.draw(w, mode === 'paused' ? 0 : dt); else hud.clear();
}
function draw() { if (world && mode !== 'briefing' && mode !== 'loading') stage.render(); }

async function boot() {
  document.getElementById('screen')!.innerHTML = '<div class="loading">Preparing the briefing…</div>';
  try {
    stage = new Stage(view, params.has('webgl')); await stage.init();
    stage.cook = (x, y, z, size) => { const p = world?.player; if (p) sound.boom(size, Math.hypot(x - p.x, y - p.y, z - p.z)); };
  } catch (err) {
    console.error(err); notice('This browser can’t show 3D graphics', 'The game needs WebGPU or WebGL 2. Try an up-to-date Chrome, Edge, Firefox or Safari, and check that hardware acceleration is switched on.'); return;
  }
  hud = new Hud(hudEl, stage);
  await Promise.allSettled(['400 16px B612', '700 16px B612', '400 12px "B612 Mono"', '700 12px "B612 Mono"'].map((f) => document.fonts.load(f)));
  chart = new RouteChart();
  resize(); addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
  toBriefing();
  if (import.meta.env.DEV && params.has('test')) {
    const bots = await import('../tools/bots.ts');
    (window as any).game = { stage, fly() { sound.start(); setUp(); stage.warm(); takeOff(); }, takeoff: fly, tick, draw, save, toBriefing, finish, get world() { return world; }, get mode() { return mode; }, pilot(n: string) { pilot = n === 'veteran' ? bots.veteran() : n === 'novice' ? bots.novice(1) : null; }, setPilot(f: any) { pilot = f; } };
    document.title = 'ready'; return;
  }
  last = performance.now(); stage.renderer.setAnimationLoop(frame);
}
void boot();
