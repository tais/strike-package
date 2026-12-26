import '@fontsource/b612/400.css';
import '@fontsource/b612/700.css';
import '@fontsource/b612-mono/400.css';
import '@fontsource/b612-mono/700.css';
import './style.css';
import { EXTRAS, JETS, MISSIONS, ownKey, type ExtraId, type JetId } from './sim/data.ts';
import { DODGE_EARLY, World, idleInput, settle, type PlayerInput } from './sim/world.ts';
import { Stage } from './render/stage.ts';
import { Input } from './input.ts';
import { Sound } from './audio.ts';
import { Radio } from './radio.ts';
import { Hud } from './ui/hud.ts';
import { RouteChart } from './ui/chart.ts';
import { DAYS, campaignMissions, endDay, firstJet, flyable, newWar, orders, type Report, type War } from './campaign.ts';
import { briefing, clearScreen, debrief, notice, pause, type Choice } from './ui/screens.ts';

const START_BUDGET = 10000;
const KEY = 'strike-package', OLD_KEY = 'f35-prototype';
interface Save { budgetK: number; mission: string; jet: JetId; loads: Partial<Record<JetId, string>>; owned: string[]; fitted: Partial<Record<JetId, ExtraId[]>>; level: Choice['level']; flown: number; quiet?: boolean;
  /** Playing the campaign, and how it stands. */
  campaign?: boolean; war?: War | null }
const save: Save = { budgetK: START_BUDGET, mission: 'depot-raid', jet: 'f35a', loads: {}, owned: [], fitted: {}, level: 'training', flown: 0 };
try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY) ?? '{}')); } catch { /* private window: play without saving */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* same */ } };

const params = new URLSearchParams(location.search);
const view = document.getElementById('view') as HTMLCanvasElement, hudEl = document.getElementById('hud') as HTMLCanvasElement;
const myMission = () => MISSIONS[save.mission] ?? MISSIONS['depot-raid'];
/** The chosen jet and load, whatever an older save says. */
const myJet = () => JETS[save.jet] ?? JETS.f35a;
const myLoad = () => myJet().loadouts.find((l) => l.id === save.loads[save.jet]) ?? myJet().loadouts[0];
/** Extras on the chosen jet that have really been paid for. */
const myExtras = () => (save.fitted[save.jet] ?? []).filter((k) => EXTRAS[k]?.fits[save.jet] && save.owned.includes(ownKey(k, save.jet)));
const input = new Input(), sound = new Sound(), radio = new Radio();
radio.on = !save.quiet; radio.onAir = (who, on) => sound.talk(who !== 'jet', on);
let stage: Stage, hud: Hud, chart: RouteChart;
let world: World | null = null;
let mode: 'briefing' | 'loading' | 'flying' | 'paused' | 'debrief' = 'briefing';
let last = 0, runs = 0, cued = false;
/** Replaced by a test pilot in development. */
let pilot: ((w: World) => PlayerInput) | null = null;

function resize() { stage.resize(innerWidth, innerHeight); hud.resize(innerWidth, innerHeight); }

function toBriefing() {
  mode = 'briefing'; radio.stop(); input.capture = false; document.body.classList.remove('flying'); hud.clear();
  if (!JETS[save.jet]) save.jet = 'f35a';
  const war = save.campaign ? (save.war ??= newWar()) : null;
  if (war) {
    if (!flyable(war, save.jet)) save.jet = firstJet(war);
    if (war.done.includes(myMission().id)) save.mission = campaignMissions().find((m) => !war.done.includes(m.id))!.id;
  }
  const keep = (c: Choice) => { save.mission = c.mission; save.jet = c.jet; save.loads[c.jet] = c.load; save.level = c.level; store(); };
  briefing({
    war, onMode(on) { sound.start(); sound.click(); save.campaign = on; store(); toBriefing(); },
    chart, save, choice: { mission: myMission().id, jet: save.jet, load: myLoad().id, level: save.level }, pad: input.padActive,
    onExtras() { store(); sound.start(); sound.click(); },
    onChange(c) { sound.start(); sound.click(); keep(c); },
    onFly(c) { keep(c); void fly(); },
  });
}

/** Put the chosen jet over the chosen country. */
function setUp() {
  world = new World(save.campaign && save.war ? orders(myMission(), save.war) : myMission(), save.jet, myLoad(), params.has('seed') ? Number(params.get('seed')) : Date.now() % 100000 + runs++, save.level === 'training' ? 0.25 : 1, myExtras());
  sound.fit(world.jetId, world.jet.gun, world.map.land.snow); radio.reset(world);
  stage.load(world);
}
async function fly() {
  if (mode === 'loading') return; sound.start(); mode = 'loading'; const page = document.getElementById('screen')!; page.inert = true;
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
  const war = save.campaign ? save.war : null; if (!war) return null;
  today = war.day; const r = endDay(war, w); save.budgetK += r.prizeK; if (r.over) save.war = null; return r;
}
function finish() {
  const w = world!; mode = 'debrief'; radio.stop(); input.capture = false; document.body.classList.remove('flying');
  save.budgetK = Math.max(0, save.budgetK + settle(w).net); save.flown++;
  const report = closeDay(w); store();
  debrief({ world: w, budgetK: save.budgetK, report, day: today, onAgain() { void fly(); }, onPlan: toBriefing });
}

function setPaused(on: boolean) {
  if (on && mode === 'flying') { mode = 'paused'; radio.stop(); input.capture = false; document.body.classList.remove('flying'); pause({ pad: input.padActive, campaign: !!save.campaign, onResume: () => setPaused(false), onQuit: () => { if (save.campaign && save.war) { if (save.war.day >= DAYS) { finish(); return; } closeDay(world!); store(); } toBriefing(); } }); }
  else if (!on && mode === 'paused') { mode = 'flying'; input.capture = true; clearScreen(); input.flush(); document.body.classList.add('flying'); }
}

/** One tip at a time over the empty sea, then only when it matters. */
function hint(w: World) {
  if (save.level !== 'training' || w.phase !== 'flying') return '';
  const k = !input.padActive, t = w.time, p = w.player;
  const T = w.mission.terrain, defend = w.mission.kind === 'defend';
  if (t > 1 && t < 5) return k ? 'Arrow keys: left and right turn, up climbs, down dives' : 'Left stick to turn, climb and dive';
  if (defend) {
    if (t >= 5 && t < 10) return 'The route circles the convoy by itself. You move left and right of it';
    if (t >= 10 && t < 15) return k ? 'G fires at the vehicle in the box. T picks the next one' : 'X fires at the vehicle in the box. Y picks the next one';
    if (t >= 15 && t < 20) return 'Green smoke marks the convoy. Stay high over gun trucks and flak';
  } else if (w.mission.kind === 'intercept') {
    if (t >= 5 && t < 9) return 'The number over a bomber is the seconds until it launches at the fleet';
    if (t >= 9 && t < 14) return k ? 'F fires at the bomber in the box. Line up behind one to use the cannon' : 'A fires at the bomber in the box. Line up behind one to use the cannon';
    if (w.entities.some((e) => e.kind === 'asm' && !e.dead)) return k ? 'Missile away: shoot it down with F before it gets clear' : 'Missile away: shoot it down with A before it gets clear';
    if (!w.jet.afterburning && w.bombers().n && t < 60) return 'They are faster than you: hold full throttle to keep up';
  } else if (t >= 5 && t < 10) return 'Low hides you from radar. High keeps you above the guns and gives bombs range';
  else if (w.mission.kind === 'strike' && t >= 10 && t < 15) return k ? 'F fires at aircraft, G at the ground. The jet picks the weapon' : 'A fires at aircraft, X at the ground. The jet picks the weapon';
  const g = w.entity(p.surface.target), a = w.entity(p.air.target), tk = w.tankers.find((q) => !q.leaving);
  if (w.threat === 3) return k ? 'On TURN, throw it hard left or right. C drops flares and chaff' : 'On TURN, throw it hard left or right. B drops flares and chaff';
  if (tk && p.z - tk.z < 340) return 'Tanker: fly into it to restock and repair';
  const hills = T.kind === 'coast' ? T.hills : T.kind === 'mountain' ? T.from + 500 : 1e9;
  if (w.anchor > hills - 100 && w.anchor < hills + 330) return 'On the display, amber is ground above you. Keep it between you and the red rings';
  if (g?.primary && p.surface.lock >= 1) return k ? 'Target in range: press G' : 'Target in range: press X';
  if (g?.primary && !p.surface.inRange && p.agl < 90) return 'Climb to reach the target';
  if (a?.kind === 'flanker' && p.air.lock >= 1 && !w.covered(a)) return k ? 'Fighter locked: press F' : 'Fighter locked: press A';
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
      case 'explosion': sound.boom(e.size, Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z)); break;
      case 'launch': sound.launch(e.own); break;
      case 'release': sound.release(); break;
      case 'flares': if (e.own) sound.flares(); break;
      case 'gun': if (e.own) sound.fire(); break;
      case 'restock': sound.restock(); break;
      case 'decoy': sound.release(); break;
      case 'damage': sound.hit(); hud.hit(); break;
      case 'warn': if (e.what === 'lock') sound.lock(); else if (e.what === 'track') sound.tracked(); else if (e.what === 'deny' || e.what === 'empty') { sound.deny(); if (e.key) hud.deny(e.key); } break;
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
  if (!world || mode === 'briefing' || mode === 'loading') { sound.frame(null, false); return; }
  const w = world;
  if (mode === 'flying') {
    step(w, dt, pilot ? pilot(w) : inp);
    dispatch(w); radio.update(w, dt);
    const cue = w.missiles.some((m) => !m.own && m.lock && w.timeToHit(m) < DODGE_EARLY);
    if (cue && !cued) sound.turn(); cued = cue;
    if (w.phase !== 'flying' && w.phaseFor > (w.phase === 'down' ? 3.2 : 1.6)) finish();
  } else if (mode === 'debrief' && w.phase !== 'down') { step(w, dt, idleInput()); w.events.length = 0; }
  sound.frame(w, mode === 'flying');
  stage.update(mode === 'paused' ? 0.0001 : dt, mode === 'paused');
  hud.keys = !input.padActive; hud.hint = hint(w);
  if (mode === 'flying' || mode === 'paused') hud.draw(w, mode === 'paused' ? 0 : dt); else hud.clear();
}
function draw() { if (world && mode !== 'briefing' && mode !== 'loading') stage.render(); }

async function boot() {
  document.getElementById('screen')!.innerHTML = '<div class="loading">Preparing the briefing…</div>';
  try {
    stage = new Stage(view, params.has('webgl')); await stage.init();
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
