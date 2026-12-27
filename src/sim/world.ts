import { clamp, damp, dist2, dist3, lerp, makeRng, smooth, turnToward, wrapAngle, type Rng, type V3 } from './math.ts';
import { CORRIDOR, LocalGround } from './terrain.ts';
import { Frame, Rounds } from './route.ts';
import { missionMap, type MissionMap } from './map.ts';
import { CHAIN, points, times, toughen } from './arcade.ts';
import { reheat, wear } from './engines.ts';
import { HULLS, SINKING, aboard, alongside, rampY, roofOf, type Mount } from './fleet.ts';
import { CAT, DECK_Y, NOSE, ON_PATH, WHEELS, glide, onShip, wireFor, type Deck } from './deck.ts';
import {
  AIR_KINDS, ENEMIES, WEAPONS, fit,
  tankerSpots, hardTargets, breaks,
  type EnemyDef, type EnemyKind, type ExtraId, type Fitted, type JetDef, type JetId, type Loadout, type MissionDef, type Raid, type Spawn, type Wave,
} from './data.ts';

export interface PlayerInput {
  /** Turn left or right, and climb or dive, each from -1 to 1. */
  x: number; climb: number;
  gun: boolean; burner: boolean;
  /** Fire at the locked aircraft; hit the locked ground target. */
  missile: boolean; bomb: boolean;
  nextTarget: boolean; counter: boolean;
}
export const idleInput = (): PlayerInput => ({
  x: 0, climb: 0, gun: false, burner: false, missile: false, bomb: false, nextTarget: false, counter: false,
});

export type SimEvent =
  | { type: 'explosion'; x: number; y: number; z: number; size: number; ground: boolean; water: boolean; /** One of the bombs in a bomber's string. */ bomber?: boolean }
  | { type: 'hit'; x: number; y: number; z: number; water: boolean; metal: boolean }
  | { type: 'launch'; x: number; y: number; z: number; own: boolean; seeker: string; /** A real missile, and not a rocket or something small. */ big?: boolean }
  /** The motor of a missile that was popped straight up lights in the air. */
  | { type: 'ignite'; x: number; y: number; z: number }
  | { type: 'release'; weapon: string }
  | { type: 'flares'; x: number; y: number; z: number; vx: number; vz: number; own: boolean }
  | { type: 'gun'; own: boolean; x: number; y: number; z: number; /** What kind of enemy shoots, and only when it shoots at you. */ by?: string }
  | { type: 'kill'; id: number; kind: EnemyKind; points: number }
  | { type: 'damage'; amount: number }
  | { type: 'flameout'; left: boolean }
  | { type: 'warn'; what: 'launch' | 'deny' | 'empty'; key?: Key }
  | { type: 'restock' }
  | { type: 'cat' }
  | { type: 'trap'; wire: number }
  | { type: 'waveoff' }
  | { type: 'decoy'; x: number; y: number; z: number }
  /** A shell from a ship's big gun bursts in the air. */
  | { type: 'flak'; x: number; y: number; z: number; near: boolean }
  | { type: 'msg'; text: string; tone: 'info' | 'good' | 'bad' };

export interface Entity extends V3 {
  id: number; kind: EnemyKind; def: EnemyDef; hp: number; dead: boolean; deadFor: number;
  vx: number; vy: number; vz: number; heading: number; roll: number; pitch: number;
  group?: string; primary: boolean; moving: boolean; air: boolean;
  /** On our side: never a target, and what the convoy mission is about. */
  friend: boolean;
  /** Vehicles attacking the convoy: whether they have stopped to fight, and whom. */
  raider: boolean; foe: number; aim: number;
  /** Radar state: how complete its track on the player is, and its current detection range. */
  track: number; sees: boolean; range: number;
  cool: number; burst: number; ammo: number; state: string; timer: number; seed: number; alt: number;
  /** Out of the fight for good: removed without a trace. */
  gone?: boolean;
  /** Its number in the mission file, if it stands still. */
  n?: number;
  /** A bomber's place in the formation, and the seconds it needs before it can launch. */
  /** `next`, `side` and `row` are for the bombers we escort, once they close up for the bombing run. */
  slot?: { x: number; ahead: number; launch: number; next?: number; side?: number; row?: number };
  /** Seconds left of a head-on burst, or -1 when this pass has had one. */
  guns?: number; shells?: number;
  /** Seconds until a bomber drops flares and chaff again. */
  drop?: number;
  /** A strike jet that has turned on you, and until when it still knows where you are. */
  hunts?: number;
  /** The bomber an escort stays beside, and on which side. */
  ward?: number; side?: number; shy?: boolean;
  /** Shot down and on the ground, where it burns without falling any further. */
  down?: boolean;
  /** In an attack in stages: the one it belongs to. */
  stage?: number;
  /** An enemy ship: the middle of the circle it steams on the map, its weapons, where it burns (in its own metres), and where the last hit fell. */
  ship?: { home: [number, number]; mounts: (Mount & { cool: number; left: number; t: number; out: boolean })[]; fires: { x: number; y: number; z: number }[]; hit: [number, number];
    /** Whether it can launch at our fleet, the seconds until it does if that is on this run, and which hatch is next. */
    hatches: boolean; launch: number; hatch: number;
    /** For the carrier: seconds until the next fighter, and which of the two lines it takes. */
    air: number; line: number };
  /** Rolling down the deck of the carrier: which ship, on which line, how far and how fast. */
  hop?: { ship: number; x: number; u: number; v: number };
}

export interface Missile extends V3 {
  id: number; own: boolean; weapon: string; seeker: 'radar' | 'ir' | 'command';
  dir: V3; speed: number; peak: number; turn: number; burn: number; life: number; age: number;
  damage: number; fuse: number; target: number; guide: number; lock: boolean;
  /** Fired at one of our bombers, so none of the player's business. */
  other?: boolean;
  /** Time until another hard turn can be tried against this missile. */
  dodge: number; decoy: V3 | null; last: number; done: boolean;
  /** Flying time after which a jammer makes it lose the jet. */
  jammed?: number;
  /** The part of a ship it is meant for, in the ship's own metres. */
  spot?: [number, number];
  /** Popped straight up by gas: seconds until the motor lights, while it tips over toward its target. */
  cold?: number;
}
/** An unmanned tanker, met head-on in the route: fly into it to restock and repair. */
export interface Tanker extends V3 { id: number; vx: number; vz: number; roll: number; leaving: number; done: boolean; called?: boolean }
export interface Bomb extends V3 { id: number; weapon: string; from: V3; to: V3; t: number; time: number; vx: number; vy: number; vz: number; done: boolean;
  /** The vehicle a targeting laser keeps the bomb on. */
  follow: number 
  spot?: [number, number] }
export interface Bullet extends V3 { vx: number; vy: number; vz: number; life: number; own: boolean; damage: number; heavy: boolean;
  /** Fired on the ground, at this vehicle; it does its damage when it arrives. */
  at?: number 
  /** Bursts in the air at the end of its flight, and hurts what is near. */
  bursts?: boolean }

export type Key = 'air' | 'ground';
/** What one weapon key would do right now: which weapon, at which target. The jet chooses both. */
export interface Aim {
  weapon: string; target: number; lock: number; inRange: boolean; range: number;
  /** True when the pilot chose this target, so the computer leaves it alone. */
  picked: boolean;
  /** How many other targets there are to switch to. */
  others: number;
}
export interface Player extends V3 {
  vx: number; vy: number; vz: number; fwd: number; agl: number; ground: number;
  roll: number; pitch: number; yaw: number;
  hull: number; systems: { engine: number; radar: number; controls: number };
  /** The engine that gives out first, 0 for the right one and 1 for the left, and whether it has. */
  weak: number; out: boolean;
  fuel: number; counters: number; counterCool: number; rounds: number; /** 0 to 1: sweeping around at speed, between two runs. */ rush: number; spin: number; gunCarry: number;
  /** Rounds fired in the current burst, and the pause left before the next. */
  burst: number; burstRest: number;
  stores: Record<string, number>; bay: number; bayHold: number; pending: { key: Key; weapon: string; target: number; t: number }[]; fireCool: Record<Key, number>;
  air: Aim; surface: Aim;
  /** Which way the stick was last thrown, and how long that hard turn still counts. */
  stick: number; breakFor: number;
  burner: boolean; burn: number; sigma: number; alive: boolean; g: number;
  /** Towed decoys left. */
  decoys: number;
  /** Wheels: 1 is down. The hook only comes down to land on the carrier. */
  gear: number; hook: boolean;
}

export type Phase = 'flying' | 'success' | 'incomplete' | 'down';
export interface Tally {
  kills: Partial<Record<EnemyKind, number>>; used: Record<string, number>; rounds: number;
  damageTaken: number; dodged: number; unseen: number; tracked: number; launches: number; primaries: number; primariesTotal: number; time: number;
  /** Convoy vehicles still running. */
  saved: number; convoy: number;
  /** Numbers of the fixed targets destroyed, for the campaign. */
  wrecked: number[];
  /** The wire caught on the carrier, or 0. */
  wire: number;
  /** Arcade: points, kills in the running chain and the seconds it has left, and the longest one. */
  score: number; chain: number; chainFor: number; longest: number;
}

/** How long a missile hangs in the air between its tube and its own motor. */
const COLD = 1.05;
const PLAYER_ID = 0;
/** The window, in seconds before impact, where a hard turn makes a missile overshoot. */
export const DODGE_LATE = 0.16, DODGE_EARLY = 1.25;
/** How far to either side of the jet a tanker still counts as hit. */
const TANKER_REACH = 27;
/** How far ahead a tanker appears, and its speed as a share of the jet's. One that was called is met sooner. */
const LEAD = 640, PACE = 0.5, CALLED = 0.35;
/** How far the jet pulls ahead of the camera on full afterburner. */
const BURNER_LEAD = 38;
/** Share of a full hull that one tanker gives back. */
const REPAIR = 0.5;
export const MIN_AGL = 22, MAX_AGL = 150;
/** Height above a flak gun at which it can no longer reach you. */
export const GUN_CEILING = 92;
/** The circle a fleet under attack steams in: radius, where it begins, and radians a second. */
const STEAM: [number, number, number] = [90, -0.6, 0.052];
/** How far the guns, the flak and the missiles of a ship reach. A run at one is short, and out of it the jet is safe. */
const REACH = { gun: 220, flak: 430, sam: 520 };
/** How fast the jet may swing around in a turn, in radians a second. */
const SWEEP = 0.22, SWING = 0.33;
/** How far ahead of the jet a ship is when it launches at our fleet: on screen, and with time to shoot the missile down. */
const HATCH = 350;
/** Drone speed as a share of the jet's own cruise. */
const DRONE = 0.66;
/** Bombs in each B-52, and the metres between two craters. */
const STICK = 18, GAP = 14;

export class World {
  readonly mission: MissionDef;
  readonly jet: JetDef;
  readonly loadout: Loadout;
  readonly map: MissionMap;
  /** Where the jet's own axes sit on the map. They turn with the route. */
  readonly frame = new Frame();
  /** The ground in the jet's axes. */
  readonly terrain: LocalGround;
  readonly fx: Fitted;
  readonly jetId: JetId;
  readonly extras: ExtraId[];
  /** Radians a second that the route is bending right now; right is positive. */
  turning = 0;
  /** The same, eased and a little ahead of time, for how far the jet leans. */
  private bank = 0;
  /** Waves of attackers sent so far, in a defence. */
  wave = 0;
  player: Player;
  entities: Entity[] = [];
  missiles: Missile[] = [];
  bombs: Bomb[] = [];
  bullets: Bullet[] = [];
  tankers: Tanker[] = [];
  events: SimEvent[] = [];
  /** Distance flown into the mission. */
  anchor = 0;
  scroll: number;
  time = 0;
  alert = false;
  phase: Phase = 'flying';
  phaseFor = 0;
  /** Highest threat on the player right now: 0 quiet, 1 searched, 2 tracked, 3 missile inbound. */
  threat = 0;
  /** Set while a carrier jet is on its ship, or on the way down to it. */
  deck: Deck | null = null;
  /** When the flying started: later than 0 after a launch from the carrier. */
  since = 0;
  tally: Tally;
  readonly damageScale: number;
  /** After dark, anything that aims by eye finds the jet later, unless its afterburner shows the way. */
  readonly dark: boolean;
  private externalTotal = 0;
  private rng: Rng;
  private nextId = 1;
  /** Seconds the whole defence still knows roughly where the jet is after a missile site tracked it. */
  private exposed = 0;
  private queue: Spawn[];
  private raids: Raid[]; private fleetDue = false;
  private waves: Wave[];
  private waveCool = 0;
  private fewFor = 0;
  private interceptors: Spawn[] = [];
  private vf = 0;
  private dt = 0;
  private old = new Frame();
  /** Hardened targets still standing. */
  private hard = 0;
  private tankerQueue: { x: number; s: number; y: number; /** In stages: so far from the start of which pass. */ run?: number; off?: number }[];
  private nextCall = 0;
  /** The route of an attack in stages, which this flight draws as it goes, and the last attack run that was announced. */
  rounds: Rounds | null = null; private runAt = 0;
  private groupCool = new Map<string, number>();
  private said = new Set<string>();

  constructor(mission: MissionDef, jetId: JetId, load: Loadout, seed = 1, damageScale = 1, extras: ExtraId[] = []) {
    const set = fit(jetId, load, extras), jet = mission.arcade ? toughen(set.jet) : set.jet, { load: loadout, fx } = set;
    this.damageScale = damageScale; this.dark = mission.look === 'night';
    this.mission = mission; this.jetId = jetId; this.jet = jet; this.loadout = loadout; this.fx = fx; this.extras = extras;
    this.rng = makeRng(seed * 7919 + mission.seed);
    this.map = missionMap(mission);
    if (mission.route.laps) this.map = { ...this.map, route: (this.rounds = new Rounds(mission.route.laps, mission.route.start!)) };
    this.frame.set(this.map.route, 0);
    this.terrain = new LocalGround(this.map.land, this.frame);
    const extra = mission.interceptors.slice(0, mission.arcade ? 10 : jet.interceptors + (mission.moreFighters ?? 0));
    // A slow jet needs longer for a lap around the convoy, so the attackers give it that time.
    this.waves = (mission.waves ?? []).map((w) => ({ ...w, at: w.at * Math.max(1, 90 / jet.cruise) }));
    // On the way to a target everything waits along the route. In a defence it is all there, or comes to you.
    this.raids = [...(mission.raids ?? [])]; this.fleetDue = this.raids.length > 0; this.finish = mission.length;
    const circling = mission.kind === 'defend' || mission.kind === 'ships';
    this.queue = !circling ? [...mission.spawns.filter((q) => !ENEMIES[q.kind].friend), ...(mission.kind === 'strike' ? extra : [])].sort((a, b) => a.s - b.s) : [];
    if (mission.kind !== 'strike') this.interceptors = extra;
    this.tankerQueue = tankerSpots(mission, loadout); if (this.rounds) { const R = (missionMap(mission).route as Rounds).passes(); this.tankerQueue = this.tankerQueue.map((q) => { const run = R.filter((h) => h.s < q.s + 600).length - 1; return { ...q, run, off: q.s - R[run].s }; }); this.rounds.pace = jet.cruise; this.rounds.tight = clamp(jet.cruise / 90, 0.75, 1); }
    if (mission.kind === 'ships') { const load = Object.entries(loadout.stores).reduce((a, [k, n]) => a + (WEAPONS[k].kind === 'aam' ? 0 : n * WEAPONS[k].damage!), 0); this.heavy = mission.arcade ? (load / 7000) ** 0.85 : clamp((load / 1700) ** 0.5, 0.75, 1.2); } this.hard = hardTargets(mission);
    this.scroll = jet.cruise;
    this.externalTotal = Object.entries(loadout.stores).reduce((a, [k, n]) => a + n - (loadout.internal[k] ?? 0), 0);
    const aim = (): Aim => ({ weapon: '', target: -1, lock: 0, inRange: false, range: 0, picked: false, others: 0 });
    this.player = {
      x: 0, y: 70, z: 0, vx: 0, vy: 0, vz: -jet.cruise, fwd: 0, agl: 70, ground: 0,
      roll: 0, pitch: 0, yaw: 0, hull: jet.hull, systems: { engine: 1, radar: 1, controls: 1 }, weak: seed & 1, out: false,
      fuel: jet.fuel, counters: jet.countermeasures, counterCool: 0, rounds: jet.gunRounds, rush: 0, spin: 0, gunCarry: 0, burst: 0, burstRest: 0,
      stores: { ...loadout.stores }, bay: 0, bayHold: 0, pending: [], fireCool: { air: 0, ground: 0 }, air: aim(), surface: aim(), stick: 0, breakFor: 0,
      burner: false, burn: 0, sigma: loadout.signature, alive: true, g: 1, decoys: fx.decoys, gear: 0, hook: false,
    };
    this.tally = {
      kills: {}, used: {}, rounds: 0, damageTaken: 0, dodged: 0, unseen: 0, tracked: 0, launches: 0, time: 0,
      primaries: 0, primariesTotal: mission.spawns.filter((s) => s.primary && !s.wreck).length + this.raids.reduce((a, r) => a + r.bombers.length, 0), saved: mission.fleet ?? 0, convoy: mission.fleet ?? 0, wrecked: [], wire: 0, score: 0, chain: 0, chainFor: 0, longest: 0,
    };
    for (const b of mission.bombers ?? []) {
      const e = this.spawnLocal({ kind: 'b52', x: b.x, s: b.ahead, alt: b.alt }); e.heading = 0; e.state = 'run'; e.vz = -jet.cruise; e.slot = { x: b.x, ahead: b.ahead, launch: Infinity }; e.ammo = 3; this.tally.saved = ++this.tally.convoy;
    }
    this.attacks = [...(mission.attacks ?? [])];
    if (circling) for (const sp of mission.spawns) if (this.spawn(sp).friend) this.tally.saved = ++this.tally.convoy;
    if (mission.kind === 'intercept' || mission.kind === 'escort') this.hand = 'air';
    if (jet.carrier && mission.kind === 'strike' && mission.terrain.kind === 'coast') this.boardShip();
  }

  // ------------------------------------------------------------------ main step

  step(dt: number, input: PlayerInput) {
    this.time += dt; this.dt = dt;
    if (this.phase === 'flying') this.tally.time += dt; else this.phaseFor += dt;
    if (this.tally.chain && (this.tally.chainFor -= dt) <= 0) this.tally.chain = 0;
    this.spawnAhead(); this.stepStages();
    if (this.jet.carrier && !this.deck && this.raids.length === 0 && this.mission.raids && !this.fleetDue) this.findShip();
    if (!this.deck || !this.stepDeck(dt, input)) this.stepPlayer(dt, input);
    this.stepTankers(dt);
    this.stepRadars(dt);
    for (const e of this.entities) this.stepEntity(e, dt);
    this.stepMissiles(dt);
    this.stepBombs(dt); this.stepFuses();
    this.stepBullets(dt);
    this.cleanUp();
    if (this.phase !== 'flying') return;
    if (this.deck?.state === 'trap') { if (this.deck.speed <= 0 && this.deck.t > 1.1) this.phase = 'success'; return; }
    if (this.mission.kind === 'strike') {
      if (this.anchor >= this.mission.length) this.phase = this.tally.primaries >= this.tally.primariesTotal ? 'success' : 'incomplete';
    } else if (this.mission.kind === 'intercept') {
      if (!this.tally.saved) { this.phase = 'incomplete'; this.say('The fleet is burning. Mission failed.', 'bad'); }
      else if (!this.fleetDue && this.anchor >= this.finish) this.phase = 'success';
    } else if (this.mission.kind === 'escort') {
      if (!this.dropped && this.tally.saved < this.mission.need!) { this.phase = 'incomplete'; this.say('Too few bombers left. They are turning back.', 'bad'); }
      else if (this.anchor >= this.mission.length) this.phase = 'success';
    } else if (this.mission.kind === 'ships') {
      if (!this.tally.saved) { this.phase = 'incomplete'; this.say('Our fleet is burning. Mission failed.', 'bad'); }
      // A moment to watch the last one go.
      else if (this.tally.primaries >= this.tally.primariesTotal && (this.fewFor += dt) > 5) this.phase = 'success';
    } else if (!this.tally.saved) {
      this.phase = 'incomplete'; this.say('The convoy is lost.', 'bad');
    } else if (!this.waves.length && ((this.fewFor = this.attackers() <= 2 ? this.fewFor + dt : 0) > 26 || !this.attackers())) {
      // Nobody has to hunt down the last straggler.
      this.phase = 'success'; this.say('They are pulling back. The convoy is moving.', 'good');
    }
  }

  entity(id: number) { return this.entities.find((e) => e.id === id); }
  private say(text: string, tone: 'info' | 'good' | 'bad', once?: string) {
    if (once) { if (this.said.has(once)) return; this.said.add(once); }
    this.events.push({ type: 'msg', text, tone });
  }

  /** Vehicles and helicopters still coming for the convoy. */
  attackers() { let n = 0; for (const e of this.entities) if (e.raider && !e.dead) n++; return n; }

  /** Bombers still on their way to launch, and the seconds the first of them needs. */
  bombers() { let n = 0, first = 99; for (const e of this.entities) if (e.slot && !e.dead && e.state === 'run') { n++; first = Math.min(first, e.slot.launch - e.timer); } return { n, first, drones: this.entities.some((e) => e.kind === 'shahed' && !e.dead && e.state === 'run') }; }
  /** Drones that got past. The ships shoot most of them down: a sixth of the swarm makes one hit. */
  leaks = 0; private leak = 4;

  /** Where an intercept ends. It moves closer once the last raid has been dealt with. */
  finish = 0;
  private lull = 0;
  private sendRaids() {
    const busy = this.entities.some((e) => !e.dead && !e.gone && (e.kind === 'asm' || (e.slot && e.state === 'run'))); this.lull = busy ? 0 : this.lull + this.dt;
    const r = this.raids[0]; if (this.phase !== 'flying') return;
    if (!r) {
      // The carrier group comes into view, in clear water.
      if (this.fleetDue && this.lull > 2.5) {
        this.fleetDue = false; let base = Math.min(this.mission.length, this.anchor + 2500); const ships = this.mission.spawns.filter((q) => ENEMIES[q.kind].friend), M = this.map;
        const dry = () => ships.some((q) => [-200, 0, 200].some((d) => { const c = M.place(q.x, q.s + base - this.mission.length + d); return M.land.shore(c.x, c.z) > -45; })); 
        // A jet that is going to land there needs the last stretch straight.
        const bent = () => this.jet.carrier && [-1300, -1100, -900, -700, -500, -300, -100, 100].some((d) => M.route.bend(ships.find((q) => q.kind === 'carrier')!.s + base - this.mission.length + d) !== 0);
        while ((dry() || bent()) && base < this.mission.length) base += 120;
        this.finish = base - 330; this.queue = this.queue.filter((q) => q.s < base - 1500); for (const q of ships) this.queue.push({ ...q, s: q.s + base - this.mission.length }); this.queue.sort((a, b) => a.s - b.s);
        this.say(this.tally.primaries >= this.tally.primariesTotal ? this.mission.goal.all : 'That was the last raid. Fleet ahead.', 'good');
      }
      return;
    }
    if (this.anchor < r.s && !(this.wave && this.lull > 5)) return;
    this.raids.shift(); this.wave++;
    for (const b of r.bombers) {
      const e = this.spawnLocal({ kind: b.kind, x: b.x * 1.5, s: this.anchor + 860 + b.ahead * 0.5, alt: b.alt });
      e.primary = true; e.heading = 0; e.state = 'run'; e.slot = { x: b.x, ahead: b.ahead, launch: r.launch * (this.damageScale < 1 ? 1.5 : 1) }; e.vz = -this.scroll; e.cool = 5 + this.rng() * 2;
    }
    // Packs of four, two packs side by side, one pair of packs behind the other.
    if (r.swarm) this.leak = Math.round(r.swarm / 6);
    for (let i = 0; i < (r.swarm ?? 0); i++) {
      const pack = i >> 2, [dx, dz] = [[0, 0], [-19, 21], [19, 21], [0, 42]][i % 4], x = (pack % 2 ? 1 : -1) * (62 + 34 * ((pack >> 1) % 3)) + dx;
      const e = this.spawnLocal({ kind: 'shahed', x, s: this.anchor + 640 + (pack >> 1) * 165 + (pack % 2) * 55 + dz, alt: 40 + (pack % 3) * 7 });
      e.heading = 0; e.state = 'run'; e.slot = { x, ahead: 0, launch: Infinity }; e.vz = -this.scroll;
    }
    const f = this.interceptors.shift();
    for (const q of [...r.fighters.filter((x) => !x.close), ...(f ? [{ x: f.x, alt: f.alt ?? 100 }] : [])]) this.spawnLocal({ kind: 'flanker', x: q.x, s: this.anchor + 1080, alt: q.alt });
    this.assign(r);
    this.say(r.text, 'info');
  }

  /** Fighters marked `close` fly beside the biggest bomber of the raid until they find you. */
  private assign(r: Raid) {
    const big = this.entities.filter((e) => e.slot && !e.dead && e.state === 'run').sort((a, b) => b.def.hp - a.def.hp)[0]; let k = 0;
    if (big) for (const q of r.fighters) if (q.close) { const s = k++ % 2 ? 1 : -1, e = this.spawnLocal({ kind: 'flanker', x: big.x + s * 62, s: -big.z - 30, alt: q.alt }); e.heading = 0; e.vz = big.vz; e.state = 'escort'; e.ward = big.id; e.side = s; }
  }

  /** Flies the run in formation ahead of the jet, shoots back from the tail, launches, and turns for home. */
  private stepBomber(e: Entity, dt: number) {
    const p = this.player, S = e.slot!, ahead = p.z - e.z, bear = e.kind === 'bear' || e.kind === 'blackjack', small = e.kind === 'fullback', hurt = 1 - e.hp / e.def.hp;
    // Too fast for a jet that does not keep its throttle open.
    const pace = this.scroll < 80 || !this.jet.afterburning ? 88 : this.scroll; let vx = 0, vf = pace;
    if (e.state === 'run') {
      // A strike jet weaves hard.
      const place = S.x + (small ? Math.sin(this.time * 0.95 + e.seed) * 38 : Math.sin(this.time * 0.42 + S.x) * 16) + Math.sin(this.time * 1.7 + e.seed) * 5 * hurt;
      vx = clamp((place - e.x) * (small ? 1.2 : 0.7), small ? -62 : -34, small ? 62 : 34); vf = pace + clamp((this.jet.afterburning ? 1 : 0.2) * (S.ahead + this.anchor + p.z - ahead) * 0.32, -118, 60);
      e.y = damp(e.y, this.terrain.surface(e.x, -e.z) * 0.6 + e.alt + Math.sin(this.time * 0.6 + e.seed) * 4, 1.2, dt);
      if (e.timer >= S.launch) {
        e.state = 'home'; e.timer = 0;
        const m = this.spawnLocal({ kind: 'asm', x: e.x, s: -e.z + 10, alt: 0 }); m.y = e.y - 6; m.vz = e.vz; m.vx = e.vx * 0.3; m.heading = 0; m.state = 'fall';
        this.events.push({ type: 'launch', x: m.x, y: m.y, z: m.z, own: false, seeker: 'ship', big: true }); this.say('Missile away, heading for the fleet!', 'bad');
        // With its load gone a strike jet is a fighter again, and it knows where you are.
        if (small && p.alive && p.air.target !== e.id) { e.hunts = this.time + 16; e.state = 'extend'; e.timer = 0; e.cool = 3; e.ammo = 2; }
      }
    } else {
      // Bank away and climb out of the picture.
      const side = S.x >= 0 ? 1 : -1; vx = side * Math.min(130, 20 + e.timer * 45); vf = this.scroll + 20 - e.timer * 12; e.y += 16 * dt;
      if (Math.abs(e.x) > 620 || ahead < -300) { e.gone = true; return; }
    }
    e.vx = damp(e.vx, vx, 0.7, dt); e.vz = damp(e.vz, -vf, 0.8, dt); e.x += e.vx * dt; e.z += e.vz * dt;
    e.roll = damp(e.roll, clamp(e.vx / (bear ? 95 : 70), -0.95, 0.95), 0.5, dt); e.heading = damp(e.heading, clamp(e.vx / 190, -0.6, 0.6), 0.4, dt); e.pitch = damp(e.pitch, e.state === 'home' ? 0.1 : 0, 0.6, dt);
    // The tail gun covers a cone behind.
    const d = dist2(e, p), off = Math.abs(Math.atan2(p.x - e.x, p.z - e.z));
    if (e.def.tail && e.burst > 0) { e.burst -= dt; e.track += dt * 11; while (e.track >= 1) { e.track--; this.shootAtPlayer(e, 300, 0.055, 1.3, 0); } }
    else if (e.def.tail && p.alive && ahead > 40 && d < 330 && off < 0.42 && e.cool <= 0) { e.burst = 0.5; e.cool = 2.6 + this.rng() * 2; }
    // Now and then a handful of flares and chaff, just in case. The bigger the jet, the more it has to spend.
    if (e.state === 'run' && (e.drop = (e.drop ?? 3 + this.rng() * 5) - dt) <= 0) {
      e.drop = (e.kind === 'blackjack' ? 2.5 : bear ? 4 : 5) + this.rng() * (e.kind === 'blackjack' ? 3 : 6);
      this.events.push({ type: 'flares', x: e.x, y: e.y, z: e.z, vx: e.vx, vz: e.vz, own: false });
      for (const q of this.missiles) if (q.own && q.lock && q.target === e.id && dist3(q, e) < 170 && this.rng() < (q.seeker === 'ir' ? 0.3 : 0.2)) { q.lock = false; q.decoy = { x: e.x + 10, y: e.y - 18, z: e.z + 22 }; }
    }
    // And a last try against a missile about to arrive.
    const m = this.missiles.find((q) => q.own && q.lock && q.target === e.id && dist3(q, e) < 120);
    if (m && e.ammo > 0) { e.ammo--; this.events.push({ type: 'flares', x: e.x, y: e.y, z: e.z, vx: e.vx, vz: e.vz, own: false }); if (this.rng() < 0.16) { m.lock = false; m.decoy = { x: e.x + 14, y: e.y - 20, z: e.z + 20 }; } }
  }

  /** Straight on, low and slower than any jet. What you fly past is on its way to the fleet. */
  private stepDrone(e: Entity, dt: number) {
    const S = e.slot!, ahead = this.player.z - e.z;
    e.vx = damp(e.vx, clamp((S.x + Math.sin(this.time * 0.5 + (S.x > 0 ? 2 : 0)) * 14 + Math.sin(this.time * 1.3 + e.seed) * 2.5 - e.x) * 0.6, -16, 16), 0.8, dt); e.vz = damp(e.vz, -this.jet.cruise * DRONE, 0.6, dt); e.x += e.vx * dt; e.z += e.vz * dt;
    e.y = damp(e.y, Math.max(this.terrain.surface(e.x, -e.z) + 24, e.alt) + Math.sin(this.time * 1.1 + e.seed) * 1.6, 0.8, dt);
    e.roll = damp(e.roll, clamp(e.vx / 40, -0.4, 0.4), 0.4, dt); e.heading = clamp(-e.vx / e.vz, -0.3, 0.3);
    if (ahead > -12 || e.state !== 'run' || this.phase !== 'flying') return;
    e.state = 'home';
    if (++this.leaks % this.leak === 0) { this.tally.saved = Math.max(0, this.tally.saved - 1); this.say(this.tally.saved ? `A drone hit the fleet. It can take ${this.tally.saved} more.` : 'The fleet is hit again.', 'bad'); }
    else this.say('Drones are getting past you!', 'bad', `leak${this.leaks >> 2}`);
  }

  /** Falls clear, lights its motor and runs for the fleet. There are a few seconds to shoot it down. */
  private stepAsm(e: Entity, dt: number) {
    if (this.mission.kind === 'ships') { this.stepCruise(e, dt); return; }
    const p = this.player, ahead = p.z - e.z, lit = e.timer > 0.55; if (lit && e.state === 'fall') { e.state = 'go'; }
    e.vz -= lit ? 46 * dt : -14 * dt; e.vx = damp(e.vx, clamp(-e.x * 0.12, -14, 14), 1, dt); e.x += e.vx * dt; e.z += e.vz * dt;
    const g = this.terrain.surface(e.x, -e.z), y0 = e.y; e.y = damp(e.y, Math.max(g + 26, 44), lit ? 1.4 : 0.9, dt); e.vy = (e.y - y0) / dt; e.pitch = clamp(e.vy / 130, -0.4, 0.3); e.heading = clamp(-e.vx / e.vz, -0.4, 0.4);
    if (ahead > 1080) { e.gone = true; if (this.phase === 'flying') { this.tally.saved = Math.max(0, this.tally.saved - 1); this.say(this.tally.saved ? `The fleet is hit. It can take ${this.tally.saved} more.` : 'The fleet is hit again.', 'bad'); } }
  }

  private sendWaves(dt: number) {
    this.waveCool = Math.max(0, this.waveCool - dt);
    const w = this.waves[0]; if (!w || this.phase !== 'flying') return;
    if (this.time < w.at && (this.attackers() > 0 || this.waveCool > 0 || !this.wave)) return;
    this.waves.shift(); this.wave++; this.waveCool = 7;
    const c = this.mission.center!;
    for (const u of w.units) for (let i = 0; i < u.n; i++) {
      // A loose column, nose to tail.
      const h = (u.from * Math.PI) / 180, d = u.dist + i * 26, side = (i % 2 ? 1 : -1) * (6 + 5 * this.rng());
      const e = this.spawn({ kind: u.kind, x: c.x + Math.sin(h) * d + Math.cos(h) * side, s: c.s + Math.cos(h) * d - Math.sin(h) * side, alt: 38 });
      if (!e.def.attack) continue;
      e.raider = true; e.heading = wrapAngle(h + Math.PI - this.frame.h);
    }
    for (const f of this.interceptors.splice(0, this.mission.arcade && this.wave % 2 ? 2 : 1)) this.spawnLocal({ ...f, s: this.anchor + 1100 });
    this.say(w.text, 'info');
  }

  /**
   * Bends are where there is nothing to bomb, so that is where helicopters and fighters come for the jet itself. They leave the convoy alone.
   * They wait on the bend, spread over its whole length, so there is always another one ahead.
   */
  private hunt = 0; private bending = false;
  private sendHunters() {
    const H = this.mission.hunters!, r = this.map.route, near = this.rounds ? 160 : 420, on = r.turning(this.anchor + near), first = on && !this.bending; this.bending = on;
    if (!first || this.phase !== 'flying' || !this.player.alive) return;
    const g = H[this.hunt++ % H.length], f = this.frame, sea = this.mission.kind === 'ships', guest = sea && this.interceptors.shift() ? 1 : 0, more = this.mission.arcade ? (sea ? 1 : 2) : 0, up = this.entities.filter((e) => e.kind === 'flanker' && !e.dead).length, jets = Math.max(0, Math.min(g.flanker + guest + (more >> 1), (more && !sea ? 6 : 3) - up));
    const put = (kind: EnemyKind, u: number, ahead: number, alt: number) => {
      const p = r.toMap(u, this.anchor + near + ahead), e = this.spawnLocal({ kind, x: f.localX(p.x, p.z), s: -f.localZ(p.x, p.z), alt }); e.heading = wrapAngle(p.h - f.h + Math.PI); return e;
    };
    for (let i = 0; i < g.hind + more; i++) put(sea ? 'helix' : 'hind', (i % 2 ? 1 : -1) * (25 + 45 * this.rng()), 330 + i * (more ? 380 : 620), 40 + 10 * this.rng());
    // Fighters know where the jet is, but lose a stealthy one sooner.
    for (let i = 0; i < jets; i++) put('flanker', (i % 2 ? 1 : -1) * 45, 1000 + i * 90, 96 + i * 6).hunts = this.time + (this.player.sigma < 0.1 ? 13 : 26);
    this.say(g.text, 'bad');
  }

  private spawnAhead() {
    while (this.queue.length && this.queue[0].s < this.anchor + 1150) {
      this.spawn(this.queue.shift()!);
    }
    if (this.waves.length) this.sendWaves(this.dt);
    if (this.mission.hunters) this.sendHunters();
    if (this.mission.raids) this.sendRaids();
    if (this.mission.attacks) this.sendFighters();
  }

  /** From the coordinates in the mission file. */
  private spawn(sp: Spawn) { const p = this.map.place(sp.x, sp.s), f = this.frame; return this.spawnLocal({ ...sp, x: f.localX(p.x, p.z), s: -f.localZ(p.x, p.z) }, wrapAngle(p.h - f.h)); }

  private spawnLocal(sp: Spawn, turned = 0): Entity {
    const def = ENEMIES[sp.kind];
    const air = AIR_KINDS.has(sp.kind);
    const ground = this.terrain.surface(sp.x, sp.s);
    const e: Entity = {
      id: this.nextId++, kind: sp.kind, def, hp: def.hp, dead: false, deadFor: 0,
      x: sp.x, y: air ? ground + (sp.alt ?? 60) : ground, z: -sp.s, vx: 0, vy: 0, vz: 0,
      heading: air || sp.kind === 'boat' || sp.kind === 'corvette' ? Math.PI : this.rng() * 6.28, roll: 0, pitch: 0,
      group: sp.group, primary: !!sp.primary, moving: !!sp.moving, air, friend: !!def.friend, raider: false, foe: -1, aim: 0, track: 0, sees: false, range: 0,
      cool: 1 + this.rng(), burst: 0, ammo: { tel: 3, corvette: 5, manpad: 1, flanker: 4 }[sp.kind as string] ?? def.flares ?? 0,
      state: 'patrol', timer: 0, seed: this.rng() * 100, alt: sp.alt ?? 0,
    };
    if (sp.kind === 'shelter' || sp.kind === 'bunker' || sp.kind === 'parked' || sp.kind === 'fuel') e.heading = sp.kind === 'parked' ? -Math.PI / 2 : 0;
    if (sp.kind === 'carrier' || sp.kind === 'destroyer') { e.heading = 0; if (sp.kind === 'destroyer' ? this.tally.saved < this.tally.convoy : this.tally.saved < this.tally.convoy - 2) e.hp *= 0.4; }
    else if (def.friend) e.heading = (this.rng() - 0.5) * 0.3 - 0.05;
    e.heading += turned;
    const hull = HULLS[sp.kind];
    if (hull) { e.stage = sp.stage; e.ship = { home: [this.frame.mapX(e.x, e.z), this.frame.mapZ(e.x, e.z)], mounts: hull.mounts.map((m) => ({ ...m, cool: 1 + this.rng() * 3, left: 0, t: 0, out: false })), fires: [], hit: [0, hull.length / 2], launch: Infinity, hatches: !!this.mission.launches && (e.kind === 'kirov' || e.kind === 'oscar'), hatch: 0, air: 6, line: 0 }; e.hp = this.full(e); }
    if (sp.n !== undefined && !air && !sp.moving) e.n = sp.n;
    if (sp.wreck) { e.dead = true; e.hp = 0; e.deadFor = 1e6; }
    this.entities.push(e);
    return e;
  }

  // ------------------------------------------------------------------ carrier

  /** Start on the port bow catapult, with a destroyer for company. */
  private boardShip() {
    const ship = this.spawnLocal({ kind: 'carrier', x: 0, s: 0 }), p = this.player, [x, z] = onShip(ship, CAT.x0, CAT.z0);
    ship.x -= x; ship.z -= z - NOSE; this.spawnLocal({ kind: 'destroyer', x: 175, s: 230 });
    this.deck = { state: 'hold', ship, t: 0, run: 0, speed: 0, dx: 0, dy: 0, vx: 0, vy: 0 };
    this.scroll = 11; p.vz = -11; p.y = DECK_Y + WHEELS; p.agl = p.y; p.gear = 1;
  }

  /** The raids are over and the ship is in reach: wheels and hook down, and follow the glide path. */
  private findShip() {
    const p = this.player, ship = this.entities.find((e) => e.kind === 'carrier'); if (!ship || !p.alive || this.phase !== 'flying') return;
    const g = glide(ship, 0), left = p.z - g.z; if (left > 780 || left < 500) return;
    const at = glide(ship, left / Math.cos(g.h));
    this.deck = { state: 'approach', ship, t: 0, run: left / Math.cos(g.h), speed: 0, dx: p.x - at.x, dy: p.y - at.y, vx: p.vx, vy: p.vy };
    // The fleet looks after what is still in the air.
    for (const e of this.entities) if (e.kind === 'flanker' && !e.dead) { e.ammo = 0; e.state = 'extend'; e.timer = 0; } for (const m of this.missiles) if (!m.own) m.lock = false;
    this.tankerQueue.length = 0; for (const t of this.tankers) t.leaving ||= 0.01;
    this.say('Cleared to land. Fly through the gates.', 'info');
  }

  /** Flies the jet while it is on the ship or coming down to it. False hands it back to the pilot. */
  private stepDeck(dt: number, input: PlayerInput): boolean {
    const d = this.deck!, p = this.player, j = this.jet, x0 = p.x, y0 = p.y; d.t += dt;
    if (d.state === 'away' || d.state === 'around') {
      // Off the ship: the pilot steers, and the jet climbs by itself until it is told otherwise.
      p.gear = Math.max(0, p.gear - dt / 1.6); p.hook = p.hook && p.gear > 0.5; if (!input.climb && d.t < 2.4 && p.agl < 74) p.agl += 24 * dt;
      if (p.gear <= 0 && d.t > 2.4 && d.state === 'away') this.deck = null; return false;
    }
    if (d.state === 'approach' && !p.alive) { d.state = 'around'; return false; }
    if (d.state === 'hold' || d.state === 'stroke') {
      p.burner = true; p.burn = damp(p.burn, 1, 0.45, dt);
      if (d.state === 'hold' && d.t > 1.1) { d.state = 'stroke'; d.t = 0; this.events.push({ type: 'cat' }); }
      const long = Math.hypot(CAT.x1 - CAT.x0, CAT.z1 - CAT.z0) * 1.25;
      if (d.state === 'stroke') { const end = j.cruise - 11; d.speed = Math.min(end, d.speed + (end * end) / (2 * long) * dt); d.run += d.speed * dt; }
      this.scroll = 11 + d.speed; this.anchor += this.scroll * dt; this.turnFrame(dt);
      const k = d.run / long, [x] = onShip(d.ship, CAT.x0 + (CAT.x1 - CAT.x0) * k, CAT.z0 + (CAT.z1 - CAT.z0) * k);
      p.x = x; p.y = DECK_Y + WHEELS; p.z = -this.anchor; p.pitch = damp(p.pitch, d.run > long * 0.8 ? 0.16 : 0, 0.2, dt);
      if (d.run >= long) { d.state = 'away'; d.t = 0; this.since = this.time; this.say('Airborne. You have control.', 'info'); p.agl = p.y - p.ground; this.vf = p.vx = 0; }
    } else {
      // Engines hold the approach speed by themselves; the stick only moves the jet across and up and down the path.
      const down = d.state === 'approach';
      p.burner = false; p.burn = damp(p.burn, 0, 0.2, dt); p.gear = Math.min(1, p.gear + dt / 1.8); p.hook = true;
      this.scroll = down ? damp(this.scroll, 68, 0.9, dt) : 11 + (d.speed = Math.max(0, d.speed - 20 * dt)); p.fwd = damp(p.fwd, 0, 0.3, dt);
      this.anchor += this.scroll * dt; this.turnFrame(dt); p.z = -(this.anchor + p.fwd);
      const g0 = glide(d.ship, 0); d.run = (p.z - g0.z) / Math.cos(g0.h);
      if (down) {
        const far = clamp((d.run - 330) / 200, 0, 1), sway = clamp(d.run / 300, 0, 1);
        d.vx = damp(d.vx, clamp(input.x, -1, 1) * 24 + Math.sin(this.time * 0.9) * 2.6 * sway, 0.22, dt); d.vy = damp(d.vy, clamp(input.climb, -1, 1) * 9 + Math.sin(this.time * 0.7 + 2) * 1.3 * sway, 0.2, dt);
        // The computer brings the jet near the path; the last bit is up to the pilot.
        d.dx += (d.vx - Math.sign(d.dx) * Math.max(0, Math.abs(d.dx) - 30) * 0.9 * far) * dt; d.dy += (d.vy - Math.sign(d.dy) * Math.max(0, Math.abs(d.dy) - 9) * 0.9 * far) * dt;
        d.dy = Math.max(d.dy, -0.052 * Math.max(0, d.run) - 4);
      } else { d.dx = damp(d.dx, 0, 0.5, dt); d.dy = 0; }
      const g = glide(d.ship, d.run); p.x = g.x + d.dx; p.y = Math.max(DECK_Y + WHEELS, g.y + d.dy);
      p.yaw = damp(p.yaw, g.h + (down ? d.vx / 210 : 0), 0.3, dt); p.roll = damp(p.roll, down ? clamp(d.vx / 60, -0.45, 0.45) : 0, 0.18, dt); p.pitch = damp(p.pitch, down ? 0.13 + d.vy / 160 : 0, 0.2, dt);
      const wide = Math.abs(d.dx) > ON_PATH.x || Math.abs(d.dy) > ON_PATH.y;
      if (down && ((d.run < 150 && (Math.abs(d.dx) > ON_PATH.x * 1.7 || Math.abs(d.dy) > ON_PATH.y * 1.7)) || (d.run <= 0 && wide))) {
        d.state = 'around'; d.t = 0; p.agl = p.y - p.ground; this.vf = 0; p.vx = d.vx; this.events.push({ type: 'waveoff' }); this.say(`Too ${Math.abs(d.dy) / ON_PATH.y > Math.abs(d.dx) / ON_PATH.x ? (d.dy > 0 ? 'high' : 'low') : d.dx > 0 ? 'far right' : 'far left'}. Go around and try again.`, 'info');
      } else if (down && d.run <= 0) {
        d.state = 'trap'; d.t = 0; d.speed = this.scroll - 11; this.tally.wire = wireFor(d.dy); this.events.push({ type: 'trap', wire: this.tally.wire }); this.say(`Wire ${this.tally.wire}. Welcome aboard.`, 'good');
      } else if (!down && d.speed > 0) d.t = 0;
    }
    p.ground = this.terrain.surface(p.x, -p.z); p.agl = p.y - p.ground; p.vx = dt > 0 ? (p.x - x0) / dt : 0; p.vy = dt > 0 ? (p.y - y0) / dt : 0; p.vz = -this.scroll; p.g = 1;
    if (this.phase === 'flying' && d.state === 'approach') p.fuel = Math.max(0, p.fuel - dt * j.burnCruise);
    this.stepWeapons(dt, idleInput()); this.stepSignature(); return true;
  }

  // ------------------------------------------------------------------ player

  private stepPlayer(dt: number, input: PlayerInput) {
    const p = this.player, j = this.jet;
    const inp = p.alive ? input : idleInput();
    const sluggish = 1 + (1 - p.systems.controls) * 1.3 + this.loadoutDrag();
    const agility = (1 - 0.35 * (1 - p.systems.engine)) / (1 + this.loadoutDrag() * 0.6);

    // Throttle. An engine that is badly hurt has no afterburner left, and one alone gives far less push than two.
    const left = p.hull / j.hull, lit = j.afterburning ? reheat(left, j.engines) : 1, push = lit === 1 ? 1 : 0.4;
    p.burner = p.alive && inp.burner && p.fuel > 0 && lit > 0;
    p.burn = damp(p.burn, p.burner ? 1 : 0, 0.18, dt);
    if (this.phase === 'flying') p.fuel = Math.max(0, p.fuel - dt * (p.burner ? lerp(j.burnCruise, j.burnAfterburner, lit) : j.burnCruise));
    const cruise = j.cruise * (0.8 + 0.2 * p.systems.engine);
    // With the target behind it, a jet that circles sweeps around in one wide, fast turn.
    const M = this.map.route, k = Math.max(Math.abs(M.bend(this.anchor)), Math.abs(M.bend(this.anchor + this.scroll))); p.rush = damp(p.rush, p.alive && this.phase === 'flying' && !this.deck && M.fast(this.anchor) ? 1 : 0, 0.5, dt);
    const boost = Math.max(p.burner ? push : 0, p.rush * push), top = k ? Math.max(cruise, (this.rounds ? SWING : SWEEP) / k) : 1e9;
    this.scroll = damp(this.scroll, p.alive ? Math.min(lerp(cruise, j.afterburner, boost), p.burner ? 1e9 : top) : cruise * 0.6, 0.7, dt);
    this.anchor += this.scroll * dt;
    this.turnFrame(dt);

    // Stick.
    const wantX = clamp(inp.x, -1, 1) * j.lateral * agility;
    const wantF = clamp((p.burn * push * BURNER_LEAD - p.fwd) * 1.1, -j.forward, j.forward);
    // Throwing the stick over, from level or from the other side, is a break turn.
    const stick = Math.abs(inp.x) > 0.55 ? Math.sign(inp.x) : 0;
    p.breakFor = stick && stick !== p.stick ? 0.3 : Math.max(0, p.breakFor - dt);
    p.stick = stick;
    const prevVx = p.vx;
    p.vx = damp(p.vx, wantX, j.response * sluggish, dt);
    const vf = (this.vf = damp(this.vf, wantF, j.response * sluggish, dt));
    p.x += p.vx * dt; p.fwd += vf * dt;
    if (p.x < -CORRIDOR) { p.x = -CORRIDOR; p.vx = Math.max(0, p.vx); }
    if (p.x > CORRIDOR) { p.x = CORRIDOR; p.vx = Math.min(0, p.vx); }
    // On the inside of a bend the jet covers less ground than on the outside.
    p.vz = -(this.scroll + vf - this.turning * p.x);
    const s = this.anchor + p.fwd;
    p.z = -s;

    // Altitude: the flight computer follows the ground, the pilot picks the clearance.
    const T = this.terrain;
    const look = p.vx * 0.5;
    // Over a ship it climbs like over a hill, or it would fly through the masts.
    let ship = 0; for (const e of this.entities) if (e.ship && e.deadFor < SINKING * 0.4 && Math.abs(e.z - p.z) < 330) for (const [x, z] of [[p.x, p.z], [p.x + look * 0.6, p.z - 30], [p.x + look, p.z - 62], [p.x + look, p.z - 95]]) ship = Math.max(ship, roofOf(e, x, z));
    const near = Math.max(
      ship, T.surface(p.x, s), T.surface(p.x + look * 0.5, s + 24), T.surface(p.x + look, s + 48),
      T.surface(p.x + look, s + 78), T.surface(p.x - 9, s + 20), T.surface(p.x + 9, s + 20),
    );
    p.ground = T.surface(p.x, s);
    if (p.alive) {
      p.agl = clamp(p.agl + inp.climb * j.climb * dt, MIN_AGL, MAX_AGL);
      const high = smooth(45, 130, p.agl);
      const want = Math.max(near + MIN_AGL, lerp(near, Math.min(near, 32), high) + p.agl);
      const y0 = p.y;
      p.y = damp(p.y, want, want > p.y ? 0.26 : 0.42, dt);
      if (p.y < p.ground + 10) p.y = p.ground + 10;
      p.vy = (p.y - y0) / dt;
    } else {
      p.vy -= 55 * dt; p.y = Math.max(p.ground + 1, p.y + p.vy * dt);
      p.roll += dt * 3.4;
    }

    // Attitude for the renderer, and load factor for vapour and sound.
    const lat = (p.vx - prevVx) / dt;
    p.g = damp(p.g, 1 + Math.min(8, Math.abs(lat) / 55 + Math.abs(vf - wantF) * 0.01), 0.08, dt);
    if (p.alive) {
      // The jet leans into a bend a moment before it starts, and less so when the stick already has it banked that way.
      this.bank = damp(this.bank, this.map.route.bend(this.anchor + this.scroll * 0.5) * this.scroll, 0.4, dt);
      const stickBank = clamp(p.vx / j.lateral * 0.62 + lat / 640, -1.25, 1.25), bend = clamp(this.bank * 5.8, -0.95, 0.95), room = stickBank * bend > 0 ? 1 - 0.75 * Math.min(1, Math.abs(stickBank) / 0.9) : 1;
      // Nothing snaps over faster than the real thing: about 320 degrees a second for the F-16, 200 for the A-10.
      const over = (j.lateral * j.cruise / 2000) * dt; p.roll += clamp(damp(p.roll, stickBank + bend * room, 0.09, dt) - p.roll, -over, over);
      // In a bend the nose leads a little into the turn.
      p.yaw = damp(p.yaw, Math.atan2(p.vx, this.scroll + vf) * 0.42 + this.bank * 0.6, 0.12, dt);
      p.pitch = damp(p.pitch, clamp(p.vy / 95, -0.5, 0.5) + vf / 620, 0.12, dt);
    }

    this.stepWeapons(dt, inp);
    this.stepSignature();
  }

  /**
   * Moves the jet's axes along the route. When the route bends the axes turn,
   * so everything that stays put on the map is worked out afresh in them.
   */
  private turnFrame(dt: number) {
    const o = this.old.copy(this.frame), n = this.frame.set(this.map.route, this.anchor), dh = wrapAngle(n.h - o.h);
    this.turning = dt > 0 ? dh / dt : 0;
    if (Math.abs(dh) < 1e-9) return;
    const c = Math.cos(dh), q = Math.sin(dh);
    const move = (v: { x: number; z: number }) => { const X = o.mapX(v.x, v.z), Z = o.mapZ(v.x, v.z); v.x = n.localX(X, Z); v.z = n.localZ(X, Z); };
    const spin = (v: { x: number; z: number }) => { const x = v.x; v.x = c * x + q * v.z; v.z = c * v.z - q * x; };
    const fly = (v: { vx: number; vz: number }) => { const x = v.vx; v.vx = c * x + q * v.vz; v.vz = c * v.vz - q * x; };
    for (const e of this.entities) { move(e); fly(e); e.heading = wrapAngle(e.heading - dh); }
    for (const m of this.missiles) { move(m); spin(m.dir); if (m.decoy) move(m.decoy); }
    for (const b of this.bombs) { move(b); move(b.from); move(b.to); fly(b); }
    for (const b of this.bullets) { move(b); fly(b); }
    // Tankers fly the route too, so they stay where they are in these axes.
  }

  private loadoutDrag() {
    return this.loadout.drag * (this.externalTotal ? 0.3 + 0.7 * (this.externalLeft() / this.externalTotal) : 1);
  }

  /** Weapons still hanging outside. Those go before the ones in the bays. */
  externalLeft(id?: string) {
    let n = 0;
    for (const [k, have] of Object.entries(this.player.stores)) if (!id || k === id) n += Math.max(0, have - (this.loadout.internal[k] ?? 0));
    return n;
  }

  /** A lit afterburner is a beacon for heat seekers. The A-10 has none. */
  private hot() { return this.player.burner && this.jet.afterburning; }

  private stepSignature() {
    const p = this.player, l = this.loadout;
    const full = this.externalTotal ? this.externalLeft() / this.externalTotal : 1;
    // Even one weapon outside spoils the shape, so the signature falls slowly at first.
    p.sigma = lerp(l.empty, l.signature, Math.sqrt(full)) + p.bay * this.jet.bayOpen + (p.spin > 0 ? this.jet.gunDoor : 0);
  }

  /** Which kind of target the pilot fired at last. */
  private hand: 'air' | 'surface' = 'surface'; private toldNone = 0;

  private stepWeapons(dt: number, inp: PlayerInput) {
    const p = this.player;
    // Cannon.
    const g = WEAPONS[this.jet.gun];
    if (inp.gun && p.rounds > 0) p.spin = Math.min(1, p.spin + dt / g.spinUp!);
    else { p.spin = Math.max(0, p.spin - dt * 5); p.gunCarry = inp.gun && p.gunCarry === -1 ? -1 : 0; p.burst = 0; p.burstRest = 0; }
    p.burstRest = Math.max(0, p.burstRest - dt);
    // Empty: say so once for each pull of the trigger. -1 remembers that it was said.
    if (inp.gun && p.rounds <= 0 && p.gunCarry === 0) { this.events.push({ type: 'warn', what: 'empty' }); p.gunCarry = -1; }
    if (inp.gun && p.spin >= 1 && p.rounds > 0 && p.burstRest <= 0) {
      p.gunCarry += dt * g.rate!;
      while (p.gunCarry >= 1 && p.rounds > 0) { p.gunCarry--; p.rounds--; p.burst++; this.tally.rounds++; this.shootGun(); }
      // The trigger is limited to short bursts, so holding it doesn't empty the gun in three seconds.
      if (p.burst >= g.burst!) { p.burst = 0; p.burstRest = g.rest! * (this.mission.arcade ? 0.3 : 1); p.gunCarry = 0; }
      this.events.push({ type: 'gun', own: true, x: p.x, y: p.y, z: p.z });
    }

    // Bay doors.
    p.bayHold = Math.max(0, p.bayHold - dt);
    p.bay = damp(p.bay, p.bayHold > 0 ? 1 : 0, 0.09, dt);
    if (p.bay < 0.01) p.bay = 0;

    // One key for the next target. It works on what was fired at last, or on the other kind when there is nothing else to choose there.
    const side = p[this.hand].others || !p[this.hand === 'air' ? 'surface' : 'air'].others ? this.hand : this.hand === 'air' ? 'surface' : 'air';
    if (inp.missile) this.hand = 'air'; else if (inp.bomb) this.hand = 'surface';
    // Say so when there is nothing to switch to, or the key seems broken. The words not on every press.
    if (inp.nextTarget && !p.air.others && !p.surface.others) { this.events.push({ type: 'warn', what: 'deny' }); if (this.time > this.toldNone) { this.toldNone = this.time + 4; this.say('No other target ahead.', 'info'); } }
    this.aimAir(dt, inp.nextTarget && side === 'air');
    this.aimSurface(dt, inp.nextTarget && side === 'surface');
    this.pull('air', inp.missile, dt);
    this.pull('ground', inp.bomb, dt);
    for (const q of p.pending) { q.t -= dt; if (q.t <= 0) this.release(q.key, q.weapon, q.target); }
    p.pending = p.pending.filter((q) => q.t > 0);

    // Countermeasures.
    p.counterCool = Math.max(0, p.counterCool - dt);
    if (inp.counter && p.counterCool <= 0) {
      if (p.counters <= 0) this.events.push({ type: 'warn', what: 'empty' });
      else { p.counters--; p.counterCool = 0.55; this.dispense(); }
    }
  }

  /** A press of one of the two weapon keys. */
  private pull(key: Key, pressed: boolean, dt: number) {
    const p = this.player, a = key === 'air' ? p.air : p.surface;
    p.fireCool[key] = Math.max(0, p.fireCool[key] - dt);
    if (!pressed || p.fireCool[key] > 0) return;
    if (!a.weapon) { this.events.push({ type: 'warn', what: 'empty', key }); return; }
    if (a.target < 0 || a.lock < 1) { this.events.push({ type: 'warn', what: 'deny', key }); return; }
    const inside = this.externalLeft(a.weapon) === 0 && this.jet.bayOpen > 0;
    if (inside) p.bayHold = 1.05;
    p.pending.push({ key, weapon: a.weapon, target: a.target, t: inside ? 0.28 : 0.04 });
    p.fireCool[key] = this.mission.arcade ? 0.15 : 0.34;
  }

  /** Reach of a weapon from the current height. */
  weaponRange(id: string) {
    const w = WEAPONS[id], p = this.player;
    const pod = this.fx.laser && w.kind !== 'aam' ? 1.2 : 1;
    if (w.kind === 'bomb') return (w.rangeBase! + w.rangePerAlt! * (p.y - p.ground)) * pod;
    return w.range! * (0.5 + 0.5 * p.systems.radar) * (w.kind === 'aam' && w.seeker === 'radar' ? this.jet.reach : 1) * (this.fx.heat && w.kind === 'aam' ? 1.2 : 1) * pod;
  }
  private aboard(kinds: string[]) { return Object.keys(this.player.stores).filter((k) => this.player.stores[k] > 0 && kinds.includes(WEAPONS[k].kind)); }

  /** Up close the heat seeker, further out a radar missile: the smallest one that gets there. */
  private pickAir(d: number, e?: Entity | null): string {
    // A guided rocket is plenty for a drone.
    if (e?.kind === 'shahed' && this.player.stores.agr20 > 0) return 'agr20';
    const have = this.aboard(['aam']);
    const near = have.find((k) => WEAPONS[k].seeker === 'ir');
    if (near && d < this.weaponRange(near) * 0.95) return near;
    const far = have.filter((k) => WEAPONS[k].seeker === 'radar').sort((x, y) => WEAPONS[x].range! - WEAPONS[y].range!);
    return far.find((k) => d < this.weaponRange(k) * 0.9) ?? far[far.length - 1] ?? near ?? '';
  }

  /** The right tool for a ground target, leaving the big bombs for the shelters when something else will do. */
  private pickSurface(e: Entity, d: number): string {
    const big = (e.def.radar ?? 0) >= 600;
    const order = e.ship ? ['agm88', 'gbu31', 'gbu24', 'agm65', 'gbu12', 'gbu39', 'gbu53', 'agr20'] : e.def.hardened ? ['gbu31', 'gbu24', 'gbu39', 'gbu53', 'agm65', 'gbu12', 'agr20'] : big ? ['agm88', 'agm65', 'gbu12', 'gbu39', 'gbu53', 'gbu31', 'gbu24', 'agr20'] : ['agr20', 'agm65', 'gbu12', 'gbu39', 'gbu53', 'agm88', 'gbu31', 'gbu24'];
    const have = order.filter((k) => this.player.stores[k] > 0 && (!WEAPONS[k].radarOnly || e.def.radar));
    return have.find((k) => d <= this.weaponRange(k)) ?? have[0] ?? '';
  }

  private bearing(e: Entity) { const p = this.player; return Math.abs(Math.atan2(e.x - p.x, p.z - e.z)); }

  private aimAir(dt: number, next: boolean) {
    const p = this.player, a = p.air, have = this.aboard(['aam']); if (p.stores.agr20 > 0 && this.entities.some((e) => e.kind === 'shahed' && !e.dead)) have.push('agr20');
    if (!have.length) { Object.assign(a, { weapon: '', target: -1, lock: 0, inRange: false, others: 0 }); return; }
    const reach = Math.max(...have.map((k) => this.weaponRange(k)));
    const cand: { e: Entity; score: number }[] = [];
    for (const e of this.entities) {
      if (e.dead || !e.air || e.friend || e.hop) continue;
      const d = dist2(p, e), w = this.pickAir(d, e), ang = this.bearing(e); if (!w) continue;
      if (d > reach * 1.4 || d < 14 || ang > (WEAPONS[w].cone! * Math.PI) / 180) continue;
      const score = ang * 1.3 + d / 420 + (e.kind === 'hind' ? 0.6 : e.kind === 'asm' ? -1.2 : e.state === 'stalk' ? -0.4 : e.slot && e.state !== 'run' ? 0.9 : 0) + (this.covered(e) ? 4 : 0) - (e.id === a.target ? 0.35 : 0);
      cand.push({ e, score });
    }
    cand.sort((x, y) => x.score - y.score);
    // The jet picks, until the pilot does. His choice stands until enough is on its way to it.
    const cur = cand.findIndex((c) => c.e.id === a.target); let best: Entity | null = cand[0]?.e ?? null;
    if (next && cand.length > 1) { best = cand[(cur + 1) % cand.length].e; a.picked = true; }
    else if (a.picked && cur >= 0 && !this.covered(cand[cur].e)) best = cand[cur].e;
    else a.picked = false;
    a.others = cand.length - (best ? 1 : 0);
    this.settleAim(a, best, best ? this.pickAir(dist2(p, best), best) : have[0], dt);
  }

  private aimSurface(dt: number, next: boolean) {
    const p = this.player, a = p.surface, have = this.aboard(['agm', 'bomb']);
    if (!have.length) { Object.assign(a, { weapon: '', target: -1, lock: 0, inRange: false, others: 0 }); return; }
    const reach = Math.max(...have.map((k) => this.weaponRange(k)));
    const cand: { e: Entity; score: number; w: string }[] = [], keep = this.tankerQueue.length || this.tankers.some((t) => !t.leaving && t.z < p.z) ? 0 : this.hard; let could = 0;
    for (const e of this.entities) {
      if (e.dead || e.air || e.friend) continue;
      const d = dist2(p, e), ang = this.bearing(e);
      if (d > reach * 1.35 || d < 16 || ang > 1.0) continue;
      const w = this.pickSurface(e, d); if (!w) continue; could++;
      const soft = (this.mission.kind === 'strike' || this.mission.kind === 'escort') && (e.kind === 'truck' || e.kind === 'manpad' || e.kind === 'parked' || e.kind === 'fuel' || (this.mission.arcade && !e.def.radar && !e.def.hardened));
      // Never spend a big bomb on a truck unless the pilot insists.
      if (soft && w === 'gbu31' && !next && a.target !== e.id) continue;
      // Past the last tanker, what the hardened targets need stays aboard, unless the pilot insists.
      if (keep && !(e.primary && e.def.hardened) && WEAPONS[w].hardened! > 0.5 && !next && a.target !== e.id && breaks({ ...p.stores, [w]: p.stores[w] - 1 }) < keep) continue;
      let score = ang * 1.5 + d / 420 + (d > this.weaponRange(w) ? 1 : 0) + (soft ? 0.7 : 0) + (this.covered(e) ? 4 : 0);
      // Whatever is already shooting at the convoy comes first.
      if (e.raider) score *= e.state === 'fight' ? 0.5 : 0.8;
      if (e.primary) score *= 0.3; else if ((e.def.radar ?? 0) >= 600) score *= 0.7;
      // Ships of a later stage can wait, unless the pilot insists.
      if (this.rounds && (e.stage ?? 0) > this.rounds.lap) score += 1.2;
      cand.push({ e, score, w });
    }
    cand.sort((x, y) => x.score - y.score);
    let cur = cand.find((c) => c.e.id === a.target);
    if (next && cand.length) { cur = cand[((cur ? cand.indexOf(cur) : -1) + 1) % cand.length]; a.picked = true; }
    else if (!cur || (!a.picked && (this.covered(cur.e) || (cand[0].e.primary && !cur.e.primary && dist2(p, cand[0].e) <= this.weaponRange(cand[0].w))))) { cur = cand[0]; a.picked = false; }
    a.others = could - (cur ? 1 : 0);
    this.settleAim(a, cur?.e ?? null, cur?.w ?? have[0], dt);
  }

  private settleAim(a: Aim, e: Entity | null, weapon: string, dt: number) {
    const p = this.player;
    if (!e) { Object.assign(a, { weapon, target: -1, lock: 0, inRange: false, range: this.weaponRange(weapon), picked: false }); return; }
    if (e.id !== a.target || weapon !== a.weapon) a.lock = e.id === a.target ? Math.min(a.lock, 0.6) : 0;
    a.target = e.id; a.weapon = weapon; a.range = this.weaponRange(weapon);
    const d = dist2(p, e); a.inRange = d <= a.range;
    const quick = e.air ? this.fx.heat : this.fx.laser;
    const time = (WEAPONS[weapon].lockTime ?? 0.3) * (1 + (1 - p.systems.radar) * 1.5) * (quick ? 0.45 : 1) * (this.mission.arcade ? 0.4 : 1) * (WEAPONS[weapon].seeker === 'radar' ? e.def.jam ?? 1 : 1);
    // A pod has the target sorted out before it comes into range.
    a.lock = a.inRange ? Math.min(1, a.lock + dt / time) : quick && d < a.range * 1.3 ? Math.min(0.9, a.lock + dt / time) : Math.max(0, a.lock - dt * 2);
  }

  /** True when what is already on its way to a target should be enough. */
  covered(e: Entity) {
    const against = (id: string) => WEAPONS[id].damage * (e.def.hardened ? WEAPONS[id].hardened ?? 0 : 1);
    let sum = 0;
    for (const m of this.missiles) if (m.own && m.lock && m.target === e.id) sum += against(m.weapon);
    for (const q of this.player.pending) if (q.target === e.id) sum += against(q.weapon);
    for (const b of this.bombs) {
      if (b.follow === e.id) { sum += against(b.weapon); continue; }
      if (e.ship) { if (this.offHull(e, b.to.x, b.to.z) < 1) sum += against(b.weapon); continue; }
      const off = Math.max(0, Math.hypot(b.to.x - e.x - e.vx * (b.time - b.t), b.to.z - e.z - e.vz * (b.time - b.t)) - e.def.radius * 0.6), wide = WEAPONS[b.weapon].splash!;
      if (off > (e.def.hardened ? 3 : wide * 0.8)) continue;
      sum += against(b.weapon) * (1 - (off / wide) * 0.75);
    }
    return sum >= e.hp;
  }

  private deckAhead(e: Entity, range: number): Entity | null {
    const H = HULLS[e.kind]!, p = this.player; let best: Entity | null = null, worst = 1e9;
    for (let i = 1; i < 8; i++) { const [x, z] = aboard(e, 0, (H.length * i) / 8), f = p.z - z, off = Math.abs(Math.atan2(x - p.x, f)); if (f > 40 && Math.hypot(x - p.x, f) < range && off < worst) { worst = off; best = { ...e, x, z, y: H.deck * H.scale }; } }
    return best;
  }

  private shootGun() {
    const p = this.player, g = WEAPONS[this.jet.gun];
    // Fire control: hold the nose on it roughly and the gun is laid for range and lead.
    let best: Entity | null = null, bestA = 0.11;
    for (const q of this.entities) {
      if (q.dead || q.friend) continue;
      // Along a ship, whichever part of the deck is closest to the nose.
      const e = q.ship ? this.deckAhead(q, g.range!) : q; if (!e) continue;
      const d = dist2(p, e);
      if (d > g.range! || p.z - e.z < 14) continue;
      const a = Math.abs(Math.atan2(e.x - p.x, p.z - e.z));
      const lim = Math.max(0.11, (e.def.radius * 1.6) / d);
      if (a < lim && a < bestA + 0.08) { best = e; bestA = a; }
    }
    const nose = { x: p.x, y: p.y - 0.6, z: p.z - 9 };
    let dx = 0, dy = -0.05, dz = -1;
    if (best) {
      const d = dist3(nose, best), t = d / g.speed;
      const aimY = best.air ? best.y : best.y + 2.5;
      dx = best.x + best.vx * t - nose.x; dy = aimY + best.vy * t - nose.y; dz = best.z + best.vz * t - nose.z;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      dx = clamp(dx, -0.2, 0.2);
    }
    const sp = 0.011;
    dx += (this.rng() - 0.5) * sp * 2; dy += (this.rng() - 0.5) * sp * 2;
    this.bullets.push({ ...nose, vx: dx * g.speed, vy: dy * g.speed, vz: dz * g.speed, life: g.life!, own: true, damage: g.damage, heavy: true });
  }

  private release(key: Key, id: string, target: number) {
    const p = this.player, w = WEAPONS[id], e = this.entity(target);
    if (!e || e.dead || !(p.stores[id] > 0)) return;
    p.stores[id]--;
    this.tally.used[id] = (this.tally.used[id] ?? 0) + 1;
    this.events.push({ type: 'release', weapon: id });
    if (w.kind === 'bomb') {
      const d = dist2(p, e), time = Math.max(1.0, d / Math.max(w.speed, this.scroll * 1.05));
      // Without a laser on it or a seeker of its own, a moving vehicle is not quite where the bomb was told it would be.
      const tracks = this.fx.laser || !!w.tracks, lead = tracks ? time : time * (0.45 + this.rng() * 0.9);
      const spot = this.pickSpot(e), at = spot ? aboard(e, ...spot) : [e.x, e.z], to = { x: at[0] + e.vx * lead, y: e.ship ? HULLS[e.kind]!.deck * HULLS[e.kind]!.scale : e.y + (e.def.hardened ? 4 : 0), z: at[1] + e.vz * lead };
      this.bombs.push({ id: this.nextId++, weapon: id, x: p.x, y: p.y - 2, z: p.z, from: { x: p.x, y: p.y - 2, z: p.z }, to, t: 0, time, vx: 0, vy: 0, vz: -1, done: false, follow: tracks && Math.hypot(e.vx, e.vz) > 1 ? e.id : -1, spot });
    } else {
      this.events.push({ type: 'launch', x: p.x, y: p.y, z: p.z, own: true, seeker: w.seeker!, big: id !== 'agr20' });
      this.missiles.push({
        id: this.nextId++, own: true, weapon: id, seeker: w.seeker!, x: p.x, y: p.y - 2.5, z: p.z,
        dir: { x: p.vx / 300, y: -0.05, z: -1 }, speed: this.scroll + 30, peak: w.speed, turn: w.turn!, burn: w.burn!, life: w.life!, age: 0,
        damage: w.damage * (e.def.hardened ? w.hardened ?? 1 : 1), fuse: w.fuse! + (e.air ? 0 : e.ship ? 5 : e.def.radius * 0.35), target: e.id, spot: this.pickSpot(e), guide: -1, lock: true, dodge: 0, decoy: null, last: 1e9, done: false,
      });
    }
    const a = key === 'air' ? p.air : p.surface;
    a.lock = 0.3; if (this.covered(e)) a.picked = false;
  }

  private dispense() {
    const p = this.player;
    this.events.push({ type: 'flares', x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, own: true });
    const v = Math.hypot(p.vx, p.vy, p.vz);
    for (const m of this.missiles) {
      if (m.own || m.other || !m.lock) continue;
      const d = dist3(m, p);
      if (d > 330) continue;
      const timing = this.timeToHit(m) > 0.25 && d < 230 ? 1 : 0.5;
      let chance: number;
      if (m.seeker === 'ir') chance = 0.78 * (this.hot() ? 0.55 : 1);
      else {
        // Radar missiles lose you best when you fly across them, or down in the clutter.
        const cos = Math.abs((m.dir.x * p.vx + m.dir.y * p.vy + m.dir.z * p.vz) / v);
        chance = 0.56 + 0.4 * (1 - cos) + (p.agl < 45 ? 0.1 : 0) + (this.fx.jam ? 0.15 : 0);
      }
      if (this.rng() < chance * timing) { m.lock = false; m.decoy = { x: p.x, y: p.y - 6, z: p.z + 4 }; }
    }
  }

  // ------------------------------------------------------------------ tankers

  private stepTankers(dt: number) {
    const p = this.player, T = this.terrain;
    if (this.rounds) { const R = this.rounds.passes(); for (const q of this.tankerQueue) { const h = R[q.run!]; q.s = h ? h.s + q.off! : 1e9; } }
    while (this.tankerQueue.length && this.anchor > this.tankerQueue[0].s - LEAD / (1 - PACE)) {
      const q = this.tankerQueue.shift()!;
      this.tankers.push({ id: this.nextId++, x: q.x, y: q.y, z: -(this.anchor + LEAD), vx: 0, vz: -this.scroll * PACE, roll: 0, leaving: 0, done: false });
    }
    this.callTanker();
    for (const t of this.tankers) {
      const ahead = p.z - t.z, dx = p.x - t.x, near = ahead < 340 && ahead > -20;
      if (!t.leaving && p.alive && ahead < 44 && ahead > -14 && Math.abs(dx) < TANKER_REACH) { this.restock(); t.leaving = 0.01; }
      if (t.leaving) t.leaving += dt;
      // Slower than the jet, so you run into it; once you have, it clears off upward.
      const pace = t.leaving ? -p.vz + 40 : this.scroll * (!t.called ? PACE : near ? CALLED : 0.1);
      t.vz = damp(t.vz, -pace, 0.5, dt);
      t.vx = damp(t.vx, t.leaving ? (t.x > 0 ? 46 : -46) : near ? clamp(dx * 0.3, -11, 11) : 0, 0.6, dt);
      t.x += t.vx * dt; t.z += t.vz * dt;
      // It comes to the jet's height, so there is only left and right to think about.
      const s = -t.z, g = Math.max(T.surface(t.x, s), T.surface(t.x, s + 40), T.surface(t.x, s + 80));
      const y = t.leaving ? t.y + 60 : near ? Math.max(p.y + 9, g + 20) : Math.max(t.y, g + 40);
      t.y = damp(t.y, y, near && !t.leaving ? 1.1 : 0.9, dt);
      t.roll = damp(t.roll, clamp(t.vx / 60, -0.6, 0.6), 0.3, dt);
      if (t.z > p.z + 120 || t.leaving > 5) t.done = true;
    }
    this.tankers = this.tankers.filter((t) => !t.done);
  }

  /** Hunting bombers there is no time to wait for the next meeting point, so a tanker comes to a jet that has little left to stop them with. */
  private callTanker() {
    const p = this.player, on = this.mission.onCall, next = this.tankerQueue[0];
    if (this.mission.kind === 'ships') { this.callForBombs(); return; }
    if (!on || this.deck || !p.alive || this.time < this.nextCall || p.rounds > this.jet.gunRounds * on.shells || this.aboard(['aam']).length) return;
    if (this.tankers.some((t) => !t.leaving) || (next && next.s - LEAD / (1 - PACE) - this.anchor < 200)) return;
    if (!this.raids.length && !this.entities.some((e) => !e.dead && (e.kind === 'asm' || (e.slot && e.state === 'run')))) return;
    this.tankers.push({ id: this.nextId++, x: clamp(p.x, -160, 160), y: p.y + 40, z: p.z - LEAD, vx: 0, vz: -this.scroll * 0.1, roll: 0, leaving: 0, done: false, called: true });
    this.nextCall = this.time + on.rest;
    this.say('Low on ammo. Tanker coming to you', 'info');
  }

  /** Over the enemy fleet a tanker comes as soon as there is nothing left that can hurt a ship. */
  private callForBombs() {
    const p = this.player; if (!p.alive || this.phase !== 'flying' || this.time < this.nextCall || this.tankers.some((t) => !t.leaving)) return;
    const left = this.entities.filter((e) => e.ship && !e.dead); if (!left.length || this.aboard(['agm', 'bomb']).some((k) => !WEAPONS[k].radarOnly || left.some((e) => e.def.radar))) return;
    this.tankers.push({ id: this.nextId++, x: clamp(p.x, -160, 160), y: p.y + 40, z: p.z - LEAD, vx: 0, vz: -this.scroll * 0.1, roll: 0, leaving: 0, done: false, called: true });
    this.nextCall = this.time + this.mission.onCall!.rest; this.say('Out of bombs. Tanker coming to you', 'info');
  }

  /** Back to a full load: weapons, cannon, flares and fuel. Broken systems work again and half the hull comes back. */
  private restock() {
    const p = this.player;
    p.stores = { ...this.loadout.stores }; p.rounds = this.jet.gunRounds; p.counters = this.jet.countermeasures; p.fuel = this.jet.fuel;
    p.burst = 0; p.burstRest = 0; this.nextCall = this.time + (this.mission.onCall?.rest ?? 0);
    const hurt = p.hull < this.jet.hull * 0.99 || Object.values(p.systems).some((v) => v < 0.99);
    p.hull = Math.min(this.jet.hull, p.hull + this.jet.hull * REPAIR); p.systems = { engine: 1, radar: 1, controls: 1 }; p.out = false; p.decoys = this.fx.decoys;
    this.events.push({ type: 'restock' });
    this.say(hurt ? 'Restocked and repaired' : 'Restocked', 'good');
  }

  // ------------------------------------------------------------------ radars

  /**
   * Radar range grows with the fourth root of the target's signature, which is
   * why opening the bay doors matters and a full external load is so costly.
   */
  radarRange(e: Entity, sigma = this.player.sigma) {
    const p = this.player;
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz) || 1, v = Math.hypot(p.vx, p.vz) || 1;
    const cos = (dx * p.vx + dz * p.vz) / (d * v);
    const aspect = cos > 0 ? lerp(2.4, 1, cos) : lerp(2.4, 1.7, -cos);
    const clutter = p.y - p.ground < 42 ? 0.86 : 1;
    return e.def.radar! * Math.pow(sigma * aspect, 0.25) * clutter;
  }

  private stepRadars(dt: number) {
    const p = this.player;
    let threat = 0, anyTrack = false;
    for (const e of this.entities) {
      if (e.dead || !e.def.radar) continue;
      e.range = this.radarRange(e);
      const d = dist3(e, p);
      let sees = p.alive && d < e.range;
      if (sees && e.kind === 'flanker') {
        const a = Math.abs(wrapAngle(Math.atan2(p.x - e.x, -(p.z - e.z)) - e.heading));
        sees = a < 1.05;
      }
      if (sees) sees = this.terrain.lineOfSight(e.x, e.y + (e.air ? 0 : 9), -e.z, p.x, p.y, -p.z);
      e.sees = sees;
      const acquire = (({ ewr: 1.6, samr: this.alert ? 1.5 : 2.6, corvette: 3.0, kuznetsov: 1.7, kirov: 1.4, udaloy: 1.6, zsu: 0.9, boat: 1.3, flanker: 1.6 } as Record<string, number>)[e.kind] ?? 2) * this.jet.jamming * (this.mission.quick ?? 1);
      e.track = clamp(e.track + (sees ? dt / acquire : -dt / 1.1), 0, 1);
      if (e.track > 0.02) threat = Math.max(threat, 1);
      if (e.track >= 1) {
        anyTrack = true; threat = Math.max(threat, 2);
        if (e.kind === 'ewr' && !this.alert) this.raiseAlert();
      }
    }
    this.exposed = this.entities.some((e) => !e.dead && (e.kind === 'samr' || e.kind === 'corvette' || e.ship) && e.track >= 1) ? 4 : Math.max(0, this.exposed - dt);
    if (anyTrack && this.phase === 'flying') this.tally.tracked += dt;
    if (this.missiles.some((m) => !m.own && !m.other && m.lock)) threat = 3;
    this.threat = threat;
  }

  private raiseAlert() {
    this.alert = true;
    this.say('Early-warning radar has you. Fighters scrambling.', 'bad');
    for (const f of this.mission.scramble) this.spawnLocal({ ...f, s: this.anchor + 1000 }).state = 'ingress';
    this.exposed = 8;
  }

  // ------------------------------------------------------------------ enemies

  private stepEntity(e: Entity, dt: number) {
    if (e.dead) {
      e.deadFor += dt;
      if (e.air) {
        const g = this.terrain.surface(e.x, -e.z);
        // It crashes once. The ground under a wreck shifts by a hair while the route bends, and without this it hit it again and again, up to sixty times a second.
        if (e.down) e.y = g + 1;
        else if (e.y > g + 1) {
          e.vy -= 42 * dt; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt; e.roll += dt * 3.1; e.pitch = damp(e.pitch, -0.9, 0.8, dt);
          if (e.y <= g + 1) { e.y = g + 1; e.down = true; this.boom(e.x, e.y, e.z, e.kind === 'shahed' ? 1 : e.slot ? 3 : 1.5); e.vx = e.vz = 0; }
        }
      }
      return;
    }
    e.cool -= dt; e.timer += dt;
    if (e.kind === 'carrier' || e.kind === 'destroyer') { e.vx = Math.sin(e.heading) * 11; e.vz = -Math.cos(e.heading) * 11; e.x += e.vx * dt; e.z += e.vz * dt; return; }
    if (e.kind === 'b52') { this.stepBuff(e, dt); return; }
    if (e.friend) { this.stepFriend(e); return; }
    if (e.raider) { this.stepRaider(e, dt); return; }
    if (e.ship) { this.stepWarship(e, dt); return; }
    switch (e.kind) {
      case 'samr': case 'corvette': this.stepSam(e, dt); break;
      case 'zsu': this.stepGun(e, dt, 235, 15, 0.034, 4.4); break;
      case 'boat': this.stepGun(e, dt, 215, 9, 0.042, 3.6); break;
      case 'manpad': this.stepManpad(e, dt); break;
      case 'flanker': this.stepFighter(e, dt); break;
      case 'hind': case 'helix': this.stepHeli(e, dt); break;
      case 'fullback': case 'backfire': case 'bear': case 'blackjack': if (e.hunts) this.stepFighter(e, dt); else this.stepBomber(e, dt); break;
      case 'asm': this.stepAsm(e, dt); break;
      case 'shahed': this.stepDrone(e, dt); break;
    }
    if (e.kind === 'boat' || e.kind === 'corvette') {
      this.stepShip(e, dt);
    }
    if (e.moving) {
      const road = this.roadHeading(e);
      e.vx = damp(e.vx, Math.sin(road) * 9, 0.6, dt); e.vz = damp(e.vz, -Math.cos(road) * 9, 0.6, dt);
      e.x += e.vx * dt; e.z += e.vz * dt; e.heading = Math.atan2(e.vx, -e.vz);
      e.y = this.terrain.surface(e.x, -e.z);
    }
  }

  // ------------------------------------------------------------------ the enemy's fleet

  /** Around the outer ships until they are gone, and only then closer to the middle. */
  private stepStages() {
    const R = this.rounds; if (!R || this.phase !== 'flying') return;
    this.reload -= this.dt; const was = R.lap, [r, from, turn] = STEAM;
    R.plan(this.anchor, this.entities.filter((e) => e.ship && !e.dead).map((e) => { const [x, z] = e.ship!.home; return { id: e.id, stage: e.stage ?? 0, at: (t) => { const a = from + (this.time + t) * turn; return [x + Math.cos(a) * r, z + Math.sin(a) * r]; } }; }));
    if (R.lap > was) this.say(R.laps[R.lap].text!, 'good');
    // Rolling out of a turn: what lies ahead.
    const i = R.run(this.anchor); if (i === this.runAt) return;
    this.runAt = i; const e = this.entity(R.runs[i].aim); if (e && !e.dead) this.say(R.runs[i].on ? `${e.def.name} next, straight ahead.` : R.runs[i - 1].aim === e.id ? 'Still afloat. Going in again.' : `${e.def.name} ahead. Start your run.`, 'info', `run${i}`);
  }

  /** At Training a ship needs fewer hits, or the last ones take forever. */
  private get tough() { return (this.mission.tough ?? 1) * (this.damageScale < 1 ? 0.7 : 1) * this.heavy; }
  /**
   * A ship is stronger against a heavier load. In arcade mode by a lot, or everything aboard dropped at once would sink any of them.
   * Otherwise a little, so a light load doesn't have to come back for ever.
   */
  private heavy = 1;
  /** What a thing could take when it was whole. */
  full(e: Entity) { return e.def.hp * (e.ship ? this.tough * (this.mission.arcade && e.def.hp > 1500 ? 1.35 : 1) : 1); }
  /** The ships that can still launch, and the seconds the first of them needs. */
  launchers() { let n = 0, first = Infinity; for (const e of this.entities) if (e.ship?.hatches && !e.dead) { n++; first = Math.min(first, e.ship.launch); } return { n, first }; }

  /** Around and around at the same spot on the map. */
  private circle(e: Entity, r: number, from: number, turn: number) {
    const f = this.frame, S = ((e as { spotAt?: [number, number] }).spotAt ??= e.ship?.home ?? [f.mapX(e.x, e.z), f.mapZ(e.x, e.z)]), a = from + this.time * turn, X = S[0] + Math.cos(a) * r, Z = S[1] + Math.sin(a) * r;
    e.x = f.localX(X, Z); e.z = f.localZ(X, Z); e.heading = wrapAngle(a + Math.PI - f.h); e.vx = Math.sin(e.heading) * r * turn; e.vz = -Math.cos(e.heading) * r * turn;
  }

  /** The whole fleet turns together, as ships under attack from the air do, so they keep their places and never meet. */
  private stepWarship(e: Entity, dt: number) {
    const S = e.ship!, H = HULLS[e.kind]!, p = this.player, quick = this.mission.quick ?? 1, easy = this.damageScale < 1 ? 1.4 : 1;
    this.circle(e, ...STEAM); if (this.phase !== 'flying') return;
    const d = dist2(e, p); if (d < 900) {
      const shooting = this.entities.reduce((n, q) => n + (q.ship && !q.dead ? q.ship.mounts.filter((m) => m.kind === 'gun' && m.left > 0).length : 0), 0);
      for (const m of S.mounts) {
        m.cool -= dt; if (m.out || !p.alive) continue;
        const [x, z] = aboard(e, m.x, m.z), o = { x, y: m.y * H.scale + 1.5, z }, r = dist3(o, p);
        if (m.kind === 'gun') {
          const on = r < REACH.gun && p.y - o.y < GUN_CEILING && (e.track >= 1 || r < 110);
          if (m.left > 0) { m.t += dt * 14; while (m.t >= 1 && m.left > 0) { m.t--; m.left--; if (on) this.shootAtPlayer(o, 310, 0.14, 3, 0); } if (!m.left) m.cool = (5.5 + this.rng() * 2.5) * quick * easy; }
          else if (on && m.cool <= 0 && shooting < 2) { m.left = 12; m.t = 0; }
        } else if (m.kind === 'flak') {
          // Big shells that burst near where the jet is going. They reach above the ceiling of the small guns, but only the radar can lay them.
          if (e.track < 1 || r > REACH.flak || r < 110 || m.cool > 0) continue;
          m.cool = (3 + this.rng() * 1.6) * quick * easy; const t = r / 430, off = () => (this.rng() - 0.5) * 2 * (15 + r * 0.035), to = { x: p.x + p.vx * t + off(), y: p.y + p.vy * t * 0.4 + off() * 0.7, z: p.z + p.vz * t + off() };
          this.bullets.push({ ...o, vx: (to.x - o.x) / t, vy: (to.y - o.y) / t, vz: (to.z - o.z) / t, life: t, own: false, damage: 8, heavy: true, bursts: true }); this.events.push({ type: 'gun', own: false, ...o });
        }
      }
      this.shipMissiles(e, dt);
    }
    if (S.hatches) this.launchWhenSeen(e, dt);
    if (e.kind === 'kuznetsov') this.stepFlightDeck(e, dt);
  }

  /** Straight up out of the deck, and one ship at a time: never more than two in the air. The submarine has only its crew, with shoulder missiles. */
  private shipMissiles(e: Entity, dt: number) {
    const S = e.ship!, p = this.player, H = HULLS[e.kind]!, tubes = S.mounts.filter((m) => m.kind === 'sam' && !m.out && m.cool <= 0); if (!tubes.length || !p.alive) return;
    const m = tubes[Math.floor(this.rng() * tubes.length)], [x, z] = aboard(e, m.x, m.z), y = m.y * H.scale, from = { ...e, x, y, z }, r = dist3(from, p), quick = this.mission.quick ?? 1;
    if (e.kind === 'oscar') {
      e.burst = r < (this.hot() ? 330 : 230) && p.y - y < 118 ? e.burst + dt : 0;
      if (e.burst > 0.8) { e.burst = 0; m.cool = 7 * quick; this.fireAtPlayer({ ...from, y: y - 4 }, { seeker: 'ir', guide: -1, peak: 190, turn: 1.7, burn: 1.1, life: 3.0, damage: 28, up: 0.35, look: 'igla' }); }
      return;
    }
    const wait = (this.groupCool.get('ships') ?? 0) - this.time; if (e.track < 1 || wait > 0 || r > REACH.sam || r < 150) return;
    if (this.missiles.filter((q) => !q.own && q.lock).length >= (quick < 0.7 || this.mission.arcade ? 2 : 1)) return;
    const big = e.kind === 'kirov'; m.cool = 3; this.groupCool.set('ships', this.time + 5.2 * quick * (this.damageScale < 1 ? 1.4 : 1));
    this.fireAtPlayer({ ...from, y: y - 5 }, { seeker: 'command', guide: e.id, peak: 215, turn: 1.35, burn: big ? 2.6 : 2.1, life: big ? 6.2 : 5, damage: big ? 55 : 42, up: 1, look: big ? 's300' : 'tor' });
  }

  /**
   * They launch at our fleet when you come in on them, before you can stop them, so there is always something to shoot down and
   * never a missile you could not have reached. One at a time: `reload` is how long the next one takes, whichever ship it is.
   */
  private reload = 0;
  private launchWhenSeen(e: Entity, dt: number) {
    const S = e.ship!, R = this.rounds!, i = R.run(this.anchor), h = R.runs.slice(i, i + 2).find((q) => q.aim === e.id && q.over - HATCH > this.anchor); S.launch = Infinity;
    if (!h || !this.player.alive) return;
    const left = h.over - HATCH - this.anchor, slow = Math.min(left, h.over - HATCH - h.s), t = Math.max(0, slow) / this.jet.cruise + Math.max(0, left - slow) / this.scroll;
    if (t < this.reload) return;
    S.launch = t; if (left <= this.scroll * dt * 1.5) this.launchAtFleet(e);
  }
  /** A cruise missile for our own fleet: out of its hatch on a pillar of fire, over on its side, and away. */
  private launchAtFleet(e: Entity) {
    const S = e.ship!, H = HULLS[e.kind]!, i = S.hatch++, sub = e.kind === 'oscar', side = i % 2 ? 1 : -1, [x, z] = sub ? aboard(e, side * 6, 50 + (i % 6) * 9.4) : aboard(e, side * (1.6 + (i % 4 > 1 ? 3.3 : 0)), 82 + (i % 5) * 5);
    S.launch = Infinity; this.reload = this.mission.launches!.every * (this.damageScale < 1 ? 1.5 : 1) * Math.max(1, 90 / this.jet.cruise);
    const m = this.spawnLocal({ kind: 'asm', x, s: -z, alt: 0 }); m.y = (H.deck + 1) * H.scale; m.state = 'up'; m.pitch = Math.PI / 2; m.vx = m.vz = 0; m.aim = this.time;
    // Our ships are to the south, but it sets out away from the attack, to the side where they are. So it stays ahead of you for a while.
    m.heading = clamp(wrapAngle(Math.PI - this.frame.h), -0.25, 0.25) + (this.rng() - 0.5) * 0.15; this.events.push({ type: 'launch', x, y: m.y, z, own: false, seeker: 'ship' }); this.events.push({ type: 'ignite', x, y: m.y + 4, z });
    this.say(`Missile from the ${sub ? 'submarine' : 'cruiser'}. Shoot it down!`, 'bad');
  }
  private stepCruise(e: Entity, dt: number) {
    const t = e.timer, up = Math.PI / 2, v = t < 1.5 ? 12 + 40 * t : Math.min(270, 72 + (t - 1.5) * 34);
    e.pitch = t < 1.5 ? up : damp(e.pitch, e.y > 58 ? -0.1 : 0.02, 0.5, dt); if (t >= 1.5) e.state = 'go';
    const c = Math.cos(e.pitch), g = this.terrain.surface(e.x, -e.z) + 30; e.vx = Math.sin(e.heading) * v * c; e.vz = -Math.cos(e.heading) * v * c; e.vy = v * Math.sin(e.pitch);
    e.x += e.vx * dt; e.z += e.vz * dt; e.y = Math.max(e.y + e.vy * dt, t > 1.5 ? g : 0);
    if (t < 9.5) return;
    e.gone = true; if (this.phase !== 'flying') return;
    this.tally.saved = Math.max(0, this.tally.saved - 1); if (this.tally.saved) this.say(`Our fleet is hit. It can take ${this.tally.saved} more.`, 'bad');
  }

  /** Fighters take off over the ski jump until the deck is wrecked. They wait for a moment when you can see it. */
  private stepFlightDeck(e: Entity, dt: number) {
    const F = this.mission.flights, S = e.ship!, p = this.player; if (!F) return;
    if (e.hp < this.full(e) * 0.5) { this.say('The carrier’s deck is wrecked. No more fighters from there.', 'good', 'deck'); return; }
    S.air -= dt; const d = dist2(e, p), up = this.entities.filter((q) => q.kind === 'flanker' && !q.dead).length;
    if (S.air > 0 || up >= F.most || !p.alive || ((d > 560 || d < 300 || p.z < e.z) && S.air > -26)) return;
    S.air = F.every * (this.damageScale < 1 ? 1.4 : 1); const line = S.line++ % 2 ? 13.4 : -12, q = this.spawnLocal({ kind: 'flanker', x: e.x, s: -e.z, alt: 0 }); q.hop = { ship: e.id, x: line, u: 0, v: 4 }; q.state = 'deck'; this.say('Fighter taking off from the carrier.', 'info', `up${S.line}`);
  }
  private stepTakeoff(e: Entity, dt: number): boolean {
    const h = e.hop!, q = this.entity(h.ship), L = 114; if (!q) { e.hop = undefined; return false; }
    const H = HULLS.kuznetsov!; h.v += 27 * dt; h.u += (h.v * dt) / H.scale;
    const k = Math.min(1, h.u / L), z = 118 - 114 * k, lean = Math.atan2(h.x, 114); [e.x, e.z] = aboard(q, h.x * (1 - k), z); const y0 = e.y; e.y = (H.deck + rampY(z)) * H.scale + 3.2; e.heading = wrapAngle(q.heading - lean); e.pitch = damp(e.pitch, z < 50 ? 0.24 : 0, 0.15, dt); e.roll = 0;
    e.vx = Math.sin(e.heading) * h.v; e.vz = -Math.cos(e.heading) * h.v; e.vy = (e.y - y0) / dt;
    if (k < 1) return true;
    // Off the end: it climbs away and comes around for you.
    e.hop = undefined; e.state = 'ingress'; e.timer = 0; e.alt = 96; e.hunts = this.time + (this.player.sigma < 0.1 ? 13 : 26); e.cool = 2.5; return true;
  }
  /** How far a spot is outside a ship's hull; 0 on board. */
  private offHull(e: Entity, x: number, z: number) { const H = HULLS[e.kind]!, [a, b] = alongside(e, x, z); return Math.hypot(Math.max(0, Math.abs(a) - (H.beam * H.scale) / 2), Math.max(0, Math.abs(b) - (H.length * H.scale) / 2)); }
  /** Where on a ship the next weapon goes: mostly for a gun or launcher that still works, otherwise somewhere along the deck. */
  private pickSpot(e: Entity): [number, number] | undefined {
    if (!e.ship) return; const H = HULLS[e.kind]!, on = e.ship.mounts.filter((m) => !m.out);
    if (on.length && this.rng() < 0.55) { const m = on[Math.floor(this.rng() * on.length)]; return [m.x * 0.8, m.z]; }
    return [(this.rng() - 0.5) * H.beam * 0.4, H.length * (0.16 + 0.68 * this.rng())];
  }
  /** What a hit does to a ship: its weapons go one by one, the nearest first, and each leaves a fire. */
  private wound(e: Entity) {
    const S = e.ship!, H = HULLS[e.kind]!, max = this.full(e), lost = Math.floor((1 - e.hp / max) * (S.mounts.length + 1)), burn = Math.floor((1 - e.hp / max) * 5);
    while (S.mounts.filter((m) => m.out).length < Math.min(lost, S.mounts.length)) {
      const m = S.mounts.filter((q) => !q.out).sort((a, b) => Math.hypot(a.x - S.hit[0], a.z - S.hit[1]) - Math.hypot(b.x - S.hit[0], b.z - S.hit[1]))[0]; m.out = true;
      const [x, z] = aboard(e, m.x, m.z); S.fires.push({ x: m.x, y: m.y, z: m.z }); this.boom(x, m.y * H.scale + 2, z, 1.2);
    }
    if (S.fires.length < burn) S.fires.push({ x: S.hit[0] * 0.6, y: H.deck, z: S.hit[1] });
  }
  /** Marks where a hit fell, so the right part of the ship suffers. */
  private struck(e: Entity, x: number, z: number) { if (!e.ship) return; const H = HULLS[e.kind]!, [a, b] = alongside(e, x, z); e.ship.hit = [clamp(a / H.scale, -H.beam / 2, H.beam / 2), clamp(b / H.scale + H.length / 2, 8, H.length - 8)]; }

  /** Ships patrol toward the player but keep to deep water, whatever the islands do. */
  private stepShip(e: Entity, dt: number) {
    if (this.mission.kind === 'ships') { this.circle(e, e.kind === 'corvette' ? 70 : 90, e.seed % 6.28, e.kind === 'corvette' ? 0.07 : 0.13); return; }
    const big = e.kind === 'corvette', v = big ? 6 : 13, margin = big ? 46 : 28;
    /** Nearest the course comes to land over the next stretch; negative is open water. */
    const land = (h: number) => {
      let worst = -1e9;
      for (const d of big ? [30, 70, 120] : [18, 45, 85]) worst = Math.max(worst, this.terrain.shore(e.x + Math.sin(h) * d, -e.z + Math.cos(h) * d));
      return worst;
    };
    let want = Math.PI + Math.sin(this.time * 0.14 + e.seed) * 0.7;
    if (land(want) > -margin) {
      let best = want, score = Infinity;
      for (let i = 0; i < 16; i++) {
        const h = (i / 16) * Math.PI * 2, s = Math.max(land(h), -margin) * 4 + Math.abs(wrapAngle(h - e.heading)) * 6;
        if (s < score) { score = s; best = h; }
      }
      want = best;
    }
    e.heading = wrapAngle(e.heading + clamp(wrapAngle(want - e.heading), -0.5 * dt, 0.5 * dt));
    // Slow right down while turning away from a shore that is already close.
    const speed = v * (land(e.heading) > -margin ? 0.25 : 1);
    e.vx = damp(e.vx, Math.sin(e.heading) * speed, 0.8, dt); e.vz = damp(e.vz, -Math.cos(e.heading) * speed, 0.8, dt);
    e.x += e.vx * dt; e.z += e.vz * dt;
  }

  /** Direction along the nearest stretch of the main road, steering back onto it if off to one side. */
  private roadHeading(e: Entity) {
    const f = this.frame, X = f.mapX(e.x, e.z), Z = f.mapZ(e.x, e.z), r = this.map.roads[0];
    let best = 1e9, want = 0;
    for (let i = 0; i < r.length - 1; i++) {
      const [ax, az] = r[i], dx = r[i + 1][0] - ax, dz = r[i + 1][1] - az, l = Math.hypot(dx, dz) || 1;
      if (Math.abs(ax - X) > 120 || Math.abs(az - Z) > 120) continue;
      const t = clamp(((X - ax) * dx + (Z - az) * dz) / (l * l), 0, 1), ox = ax + dx * t - X, oz = az + dz * t - Z, d = Math.hypot(ox, oz);
      // Which side of the road it is on: positive when the road lies to the right.
      if (d < best) { best = d; want = Math.atan2(dx, -dz) + clamp(((ox * -dz + oz * dx) / l) * 0.05, -0.6, 0.6); }
    }
    return want - f.h;
  }

  // ------------------------------------------------------------------ the fight on the ground

  /** Drives at the convoy, stops at its own fighting distance and opens fire. */
  private stepRaider(e: Entity, dt: number) {
    const a = e.def.attack!, p = this.player;
    let foe = this.entities.find((f) => f.id === e.foe && !f.dead);
    if (!foe) {
      let best = 1e9; for (const f of this.entities) if (f.friend && !f.dead) { const d = dist2(f, e); if (d < best) { best = d; foe = f; } }
      e.foe = foe?.id ?? -1;
    }
    if (e.air) { this.stepGunship(e, foe, dt); return; }
    let speed = 0, want = e.heading;
    // A gun truck swings its gun round at a jet that comes close and low.
    const atJet = !!a.flak && p.alive && dist3(e, p) < 175 && p.y - e.y < GUN_CEILING;
    if (foe) {
      const d = dist2(foe, e); want = Math.atan2(foe.x - e.x, -(foe.z - e.z)) + Math.sin(this.time * 0.3 + e.seed) * 0.12;
      // Keep a gap to the vehicle in front and beside.
      for (const o of this.entities) if (o !== e && o.raider && !o.dead && !o.air) { const g = dist2(o, e); if (g < 20 && g > 0.1) { e.x += ((e.x - o.x) / g) * (20 - g) * dt * 0.6; e.z += ((e.z - o.z) / g) * (20 - g) * dt * 0.6; } }
      const hold = a.hold * (0.88 + (e.seed % 1) * 0.24);
      if (e.state !== 'fight') { speed = a.speed; if (d < hold) { e.state = 'fight'; e.cool = 1 + this.rng() * 2; } }
      else if (d > hold * 1.35) e.state = 'patrol';
      if (atJet) { /* busy */ } else if (e.state === 'fight' && a.damage && e.burst <= 0 && e.cool <= 0 && this.phase === 'flying') { e.burst = Math.ceil(a.rounds / this.thin); e.alt = 0; e.cool = a.reload * (0.8 + this.rng() * 0.4); }
      if (!atJet && e.burst > 0) { e.alt -= dt; if (e.alt <= 0) { e.alt = 0.11; e.burst--; this.groundShot(e, foe, a.shell, (a.damage * a.rounds) / Math.ceil(a.rounds / this.thin), !!a.heavy); } }
      e.aim = Math.atan2(foe.x - e.x, -(foe.z - e.z));
    }
    e.heading = wrapAngle(e.heading + clamp(wrapAngle(want - e.heading), -0.7 * dt, 0.7 * dt));
    const v = damp(Math.hypot(e.vx, e.vz), speed, 0.9, dt); e.vx = Math.sin(e.heading) * v; e.vz = -Math.cos(e.heading) * v;
    e.x += e.vx * dt; e.z += e.vz * dt; e.y = this.terrain.surface(e.x, -e.z);
    if (e.kind === 'zsu') this.stepGun(e, dt, 235, 15, 0.034, 4.4);
    else if (atJet) { e.aim = Math.atan2(p.x - e.x, -(p.z - e.z)); e.burst = Math.min(e.burst, 0.75); this.stepGun(e, dt, 175, 6, 0.06, 1.2, 175); }
  }

  /** A round fired along the ground. It lands on or near its target. */
  /** In arcade mode there are so many of them that bursts are half as long, and every shell counts double. */
  private get thin() { return this.mission.arcade ? 2 : 1; }
  private groundShot(e: Entity, foe: Entity, speed: number, damage: number, heavy: boolean) {
    const o = { x: e.x, y: e.y + (e.air ? -2 : 3.6), z: e.z }, miss = this.rng() < 0.3 ? 9 : 2.2;
    const tx = foe.x + (this.rng() - 0.5) * miss * 2, ty = foe.y + 2.4, tz = foe.z + (this.rng() - 0.5) * miss * 2 + (foe.air && foe.friend ? foe.vz * 0.19 : 0), d = Math.hypot(tx - o.x, ty - o.y, tz - o.z) || 1;
    this.bullets.push({ ...o, vx: ((tx - o.x) / d) * speed, vy: ((ty - o.y) / d) * speed, vz: ((tz - o.z) / d) * speed, life: d / speed, own: foe.raider, damage: miss > 5 ? damage * 0.3 : damage, heavy, at: foe.id });
    this.events.push({ type: 'gun', own: false, ...o });
  }

  // ------------------------------------------------------------------ our bombers

  private attacks: NonNullable<MissionDef['attacks']> = [];
  /** Bombers that have let go of their bombs. */
  dropped = 0;
  private buffs() { return this.entities.filter((e) => e.kind === 'b52' && !e.dead && e.state === 'run'); }
  /** Fighters on the tail of a bomber right now. */
  stalkers() { let n = 0; for (const e of this.entities) if (e.state === 'stalk' && !e.dead) n++; return n; }

  private sendFighters() {
    const a = this.attacks[0]; if (!a || this.phase !== 'flying' || this.anchor < a.s || !this.buffs().length) return;
    this.attacks.shift(); this.wave++; const lead = Math.max(...this.buffs().map((b) => -b.z));
    a.fighters.forEach((q, i) => {
      // In from the side, out of the picture, and then round behind a bomber.
      const e = this.spawnLocal({ kind: 'flanker', x: Math.sign(q.x) * (330 + i * 34), s: lead + 30 + i * 45, alt: q.alt }); e.heading = -Math.sign(q.x) * 0.7; e.vx = -Math.sign(q.x) * 55; e.vz = -this.scroll; e.state = 'stalk'; e.side = Math.sign(q.x); e.y = q.alt; e.cool = 2;
    });
    const f = this.interceptors.shift(); if (f) this.spawnLocal({ ...f, s: this.anchor + 1100 });
    this.say(a.text, 'bad');
  }

  /** Holds its place ahead of the jet at its own pace: you can run ahead of it, and it catches up again. */
  private rows = 0;
  /** Close up for the bombing run: pairs, one behind the other, so the bombs walk along the runway. Whoever is left fills the front first. */
  private closeUp() {
    const T = this.mission.train!, all = this.buffs().sort((a, b) => b.slot!.ahead - a.slot!.ahead); this.rows = Math.ceil(all.length / 2); this.say('Bombers are closing up for the run.', 'info');
    for (let r = 0; r < this.rows; r++) all.slice(r * 2, r * 2 + 2).sort((a, b) => a.x - b.x).forEach((e, i, pair) => { const right = pair.length > 1 ? i > 0 : e.x > 0; Object.assign(e.slot!, { row: r, side: right ? 1 : -1, next: right ? T.right : T.left, ahead: 150 - r * 88 - (right ? 16 : 0) }); });
  }
  private stepBuff(e: Entity, dt: number) {
    if (!this.rows && this.mission.train && this.anchor > this.mission.train.s) this.closeUp();
    const S = e.slot!, T = this.terrain, s = -e.z, lag = S.ahead + this.anchor - s, cruise = this.jet.cruise, home = e.state !== 'run';
    // First drop back, then slide in, or they would fly through each other.
    if (S.next !== undefined && lag < 14 && lag > -14) { S.x = S.next; S.next = undefined; }
    // Never further behind than this, however long the throttle stays open.
    const vf = home ? cruise + 12 : lag > 430 ? Math.max(this.scroll, cruise) : cruise + clamp(lag * 0.3, -18, 30), place = home ? S.x + (S.side ?? Math.sign(S.x)) * e.timer * 26 : S.x + Math.sin(this.time * 0.31 + e.seed) * (S.side ? 3 : 7);
    e.vx = damp(e.vx, clamp((place - e.x) * 0.5, -34, 34), 1.1, dt); e.vz = damp(e.vz, -vf, 0.9, dt); e.x += e.vx * dt; e.z += e.vz * dt;
    const high = Math.max(T.surface(e.x, s), T.surface(e.x, s + 90), T.surface(e.x, s + 190)) + 36, y0 = e.y; e.y = damp(e.y, Math.max(high, e.alt) + (home ? e.timer * 9 : 0) + Math.sin(this.time * 0.5 + e.seed) * 2, 1.5, dt); e.vy = (e.y - y0) / dt;
    e.pitch = damp(e.pitch, clamp(e.vy / 110, -0.12, 0.14), 0.8, dt); e.roll = damp(e.roll, clamp(e.vx / 85, -0.45, 0.45), 0.9, dt); e.heading = damp(e.heading, clamp(e.vx / 170, -0.3, 0.3), 0.9, dt);
    // Chaff and jamming save it from some of the missiles.
    const m = this.missiles.find((q) => q.other && q.lock && q.target === e.id && dist3(q, e) < 130);
    if (m && e.cool <= 0 && e.ammo > 0) { e.ammo--; e.cool = 1.4; this.events.push({ type: 'flares', x: e.x, y: e.y, z: e.z, vx: e.vx, vz: e.vz, own: false }); if (this.rng() < 0.4) { m.lock = false; m.decoy = { x: e.x + 30, y: e.y - 34, z: e.z + 40 }; } }
    // Over the target: a long string of bombs, one after the other.
    const fall = 2.5, reach = cruise * fall * 0.92, from = this.mission.drop! + ((S.row ?? 0) - Math.max(1, this.rows) / 2) * STICK * GAP;
    if (home && !e.burst) { if (e.timer > 16) e.gone = true; return; }
    if (!e.burst && s + reach >= from) { e.burst = STICK; e.aim = 0; if (!this.dropped++) this.say('Bombs away!', 'good'); e.state = 'home'; e.timer = 0; }
    // Straight on until the last one is gone. They fall left and right in turn, from the bay and the wings.
    if (e.burst) e.timer = 0;
    if (e.burst) for (e.aim -= dt; e.aim <= 0 && e.burst > 0; e.aim += GAP / cruise) {
      e.burst--; const x = e.x + (e.burst % 2 ? 11 : -11) + (this.rng() - 0.5) * 8, z = e.z - reach + (this.rng() - 0.5) * 8, o = { x: e.x, y: e.y - 4, z: e.z };
      this.bombs.push({ id: this.nextId++, weapon: 'mk82', ...o, from: o, to: { x, y: Math.max(0, T.surface(x, -z)), z }, t: 0, time: fall, vx: 0, vy: 0, vz: -1, done: false, follow: -1 });
    }
  }

  /** A fighter behind one of our bombers, working on it with its cannon. Returns false once there is nothing left to hunt, and it comes for you. */
  private stepStalker(e: Entity, dt: number): boolean {
    let b = this.entity(e.foe);
    if (!b || b.dead || b.state !== 'run') { const all = this.buffs(); if (!all.length || e.timer > 40) { e.state = 'extend'; e.timer = 0; e.burst = 0; return false; } b = all[Math.floor(this.rng() * all.length)]; e.foe = b.id; }
    const inbound = this.missiles.find((m) => m.own && m.lock && m.target === e.id && dist3(m, e) < 210), side = e.side ?? 1, sway = Math.sin(this.time * 0.9 + e.seed);
    const tx = b.x + side * (inbound ? 95 : 15) + sway * 15, tz = b.z + 58 + (e.seed % 7) * 3, dx = tx - e.x, dz = tz - e.z;
    e.vx = damp(e.vx, clamp(dx * 0.85, -82, 82), 0.45, dt); e.vz = damp(e.vz, b.vz + clamp(dz * 0.7, -52, 58), 0.4, dt); e.x += e.vx * dt; e.z += e.vz * dt;
    const y0 = e.y; e.y = damp(e.y, Math.max(this.terrain.surface(e.x, -e.z) + 34, b.y - 3 + sway * 3), 0.9, dt); e.vy = (e.y - y0) / dt; e.pitch = damp(e.pitch, clamp(e.vy / 90, -0.3, 0.3), 0.3, dt);
    e.heading = damp(e.heading, clamp(Math.atan2(e.vx, -e.vz), -0.9, 0.9), 0.3, dt); e.roll = damp(e.roll, clamp(e.vx / 52, -1.2, 1.2), 0.25, dt);
    if (inbound && !e.shy && dist3(inbound, e) < 165) { e.shy = true; this.events.push({ type: 'flares', x: e.x, y: e.y, z: e.z, vx: e.vx, vz: e.vz, own: false }); if (this.rng() < 0.18) { inbound.lock = false; inbound.decoy = { x: e.x, y: e.y - 5, z: e.z }; } }
    else if (!inbound) e.shy = false;
    if (inbound || Math.abs(dx) > 26 || Math.abs(dz) > 34) { e.burst = 0; return true; }
    if (e.burst > 0) for (e.aim -= dt; e.aim <= 0 && e.burst > 0; e.aim += 0.075) { e.burst--; this.groundShot(e, b, 430, 2, false); }
    else if (e.cool <= 0) { e.burst = 7; e.aim = 0; e.cool = 2.3 * (this.mission.quick ?? 1); }
    return true;
  }

  /** A missile site that does not have you goes for the bombers. */
  private siteOnBuffs(e: Entity, dt: number) {
    const b = this.buffs().sort((x, y) => dist2(x, e) - dist2(y, e))[0], d = b ? dist2(b, e) : 1e9; e.burst = d < 410 ? e.burst + dt : 0;
    if (!b || e.burst < 3 * (this.mission.quick ?? 1)) return;
    const from = this.entities.filter((t) => t.kind === 'tel' && t.group === e.group && !t.dead && t.ammo > 0).sort((x, y) => y.ammo - x.ammo)[0]; if (!from) return;
    from.ammo--; e.burst = -2.2; this.fireAtPlayer(from, { seeker: 'radar', guide: -1, peak: 215, turn: 1.5, burn: 2.6, life: 6, damage: 50 * (0.2 + 0.8 * this.damageScale), up: 1, look: 's300' }, b); this.say('Missile at the bombers!', 'bad', `sam${e.id}`);
  }

  /** The convoy shoots back, but can't win this alone. */
  private stepFriend(e: Entity) {
    if (e.cool > 0 || e.kind !== 'mrap') return;
    let foe: Entity | null = null, best = 270;
    for (const q of this.entities) if (q.raider && !q.dead) { const d = dist2(q, e); if (d < best) { best = d; foe = q; } }
    e.cool = foe ? 0.16 : 0.8;
    if (!foe) return;
    if (++e.burst > 5 / this.thin) { e.burst = 0; e.cool = 2.2 + this.rng() * 1.4; return; }
    e.aim = Math.atan2(foe.x - e.x, -(foe.z - e.z));
    this.groundShot(e, foe, 430, 1.1 * (this.thin > 1 ? 2.5 : 1), false);
  }

  /** An attack helicopter working over the convoy. It turns on the jet when the jet comes at it. */
  private stepGunship(e: Entity, foe: Entity | undefined, dt: number) {
    const p = this.player, a = e.def.attack!, T = this.terrain, dp = dist2(e, p), toJet = Math.atan2(p.x - e.x, -(p.z - e.z));
    const mad = p.alive && dp < 260 && Math.abs(wrapAngle(toJet - e.heading)) < 1.2;
    let vx = 0, vz = 0, want = e.heading;
    if (foe) {
      const d = dist2(foe, e) || 1, b = Math.atan2(foe.x - e.x, -(foe.z - e.z)), side = e.seed % 2 > 1 ? 1 : -1;
      want = mad ? toJet : b;
      const close = clamp((d - a.hold) / 60, -0.6, 1) * a.speed, slip = d < a.hold * 1.5 ? 11 * side * Math.sin(this.time * 0.35 + e.seed) : 0;
      vx = Math.sin(b) * close + Math.cos(b) * slip; vz = -Math.cos(b) * close + Math.sin(b) * slip;
      e.state = d < a.hold * 1.25 ? 'fight' : 'patrol';
      const on = Math.abs(wrapAngle((mad ? toJet : b) - e.heading)) < 0.3;
      if (e.burst <= 0 && e.cool <= 0 && on && this.phase === 'flying' && (mad ? dp < 230 : d < a.hold * 1.3)) { e.burst = mad ? a.rounds : Math.ceil(a.rounds / this.thin); e.track = 0; e.cool = a.reload * (0.8 + this.rng() * 0.4); }
      if (e.burst > 0) { e.track -= dt; if (e.track <= 0) { e.track = 0.1; e.burst--; if (mad) this.shootAtPlayer(e, 290, 0.05, 3.2, -2); else this.groundShot(e, foe, a.shell, (a.damage * a.rounds) / Math.ceil(a.rounds / this.thin), false); } }
    }
    e.heading = wrapAngle(e.heading + clamp(wrapAngle(want - e.heading), -1.1 * dt, 1.1 * dt));
    e.vx = damp(e.vx, vx, 1.1, dt); e.vz = damp(e.vz, vz, 1.1, dt); e.x += e.vx * dt; e.z += e.vz * dt;
    const g = Math.max(T.surface(e.x, -e.z), T.surface(e.x + e.vx, -(e.z + e.vz))); e.y = damp(e.y, g + e.alt, 0.6, dt);
    const ahead = Math.sin(e.heading) * e.vx - Math.cos(e.heading) * e.vz, across = Math.cos(e.heading) * e.vx + Math.sin(e.heading) * e.vz;
    e.pitch = damp(e.pitch, clamp(-ahead / 130, -0.25, 0.15), 0.4, dt); e.roll = damp(e.roll, clamp(across / 60, -0.35, 0.35), 0.3, dt);
  }

  private stepSam(e: Entity, dt: number) {
    const key = e.group ?? String(e.id);
    const cool = (this.groupCool.get(key) ?? 0) - dt;
    this.groupCool.set(key, cool);
    if (this.mission.kind === 'escort' && e.kind === 'samr' && e.track < 1) this.siteOnBuffs(e, dt);
    if (e.track < 1 || cool > 0 || !this.player.alive) return;
    const p = this.player;
    const shooters = e.kind === 'corvette' ? [e]
      : this.entities.filter((t) => t.kind === 'tel' && t.group === e.group && !t.dead);
    const from = shooters.filter((t) => t.ammo > 0 && dist3(t, p) < 640 && dist3(t, p) > 60).sort((a, b) => b.ammo - a.ammo)[0];
    if (!from) return;
    from.ammo--;
    this.groupCool.set(key, (this.alert ? 3.0 : 3.8) * (this.mission.quick ?? 1));
    this.fireAtPlayer(from, { seeker: 'command', guide: e.id, peak: 215, turn: 1.35, burn: 2.6, life: 6.2, damage: 58, up: 1.0, look: from.kind === 'tel' ? 's300' : 'tor' });
  }

  private stepManpad(e: Entity, dt: number) {
    const p = this.player, d = dist3(e, p);
    const reach = this.hot() ? 330 : this.dark ? 150 : 205;
    const ok = p.alive && e.ammo > 0 && d < reach && p.y - e.y < 118 && this.terrain.lineOfSight(e.x, e.y + 3, -e.z, p.x, p.y, -p.z);
    e.burst = ok ? e.burst + dt : 0;
    e.heading = Math.atan2(p.x - e.x, -(p.z - e.z));
    if (e.burst > 0.75) { e.ammo--; e.burst = 0; this.fireAtPlayer(e, { seeker: 'ir', guide: -1, peak: 190, turn: 1.7, burn: 1.1, life: 3.0, damage: 30, up: 0.35, look: 'igla' }); }
  }

  private fireAtPlayer(e: Entity, o: { seeker: 'ir' | 'radar' | 'command'; guide: number; peak: number; turn: number; burn: number; life: number; damage: number; up: number; look: string }, at?: Entity) {
    const p = at ?? this.player;
    const l = dist3(e, p) || 1;
    let dir: V3 = { x: (p.x - e.x) / l, y: (p.y - e.y) / l + o.up, z: (p.z - e.z) / l };
    if (e.kind === 'flanker') dir = { x: Math.sin(e.heading), y: 0, z: -Math.cos(e.heading) };
    const n = Math.hypot(dir.x, dir.y, dir.z); dir.x /= n; dir.y /= n; dir.z /= n;
    // The S-300 and the ships' missiles leave their tube straight up; the rest is fired at you.
    const cold = o.look === 's300' || o.look === 'tor', t = e.kind === 'tel' ? 7.2 : 0; if (cold) dir = { x: 0, y: 1, z: 0 };
    this.missiles.push({
      id: this.nextId++, own: false, weapon: o.look, seeker: o.seeker, x: e.x - Math.sin(e.heading) * t, y: e.y + (e.air ? -2 : 5), z: e.z + Math.cos(e.heading) * t, dir, cold: cold ? COLD : undefined,
      speed: e.air ? Math.hypot(e.vx, e.vz) + 20 : 45, peak: o.peak, turn: o.turn, burn: o.burn, life: o.life, age: 0, damage: o.damage,
      fuse: at ? 11 : 7, target: at?.id ?? PLAYER_ID, other: !!at, guide: o.guide, lock: true, dodge: 0, decoy: null, last: 1e9, done: false,
    });
    // The jammer talks some radar missiles off the jet.
    if (!at && this.fx.jam && o.seeker !== 'ir' && this.rng() < 0.45) this.missiles[this.missiles.length - 1].jammed = 0.35 + this.rng() * 0.7;
    this.events.push({ type: 'launch', x: e.x, y: e.y + 3, z: e.z, own: false, seeker: o.seeker }); if (at) return;
    this.tally.launches++; this.events.push({ type: 'warn', what: 'launch' });
    
  }

  private stepGun(e: Entity, dt: number, range: number, rate: number, err: number, damage: number, eyes = 95) {
    const p = this.player, d = dist3(e, p);
    const ceiling = p.y - e.y < GUN_CEILING;
    const aware = e.track >= 1 || d < eyes * (this.dark && !this.hot() ? 0.6 : 1);
    const canFire = p.alive && ceiling && aware && d < range && this.terrain.lineOfSight(e.x, e.y + 4, -e.z, p.x, p.y, -p.z);
    if (aware) e.heading = e.kind === 'zsu' ? Math.atan2(p.x - e.x, -(p.z - e.z)) : e.heading;
    if (e.burst > 0 && canFire) {
      e.burst -= dt;
      e.timer += 0;
      e.alt += dt * rate;
      while (e.alt >= 1) { e.alt--; this.shootAtPlayer(e, 300, err, damage, 3.5); }
    } else if (canFire && e.cool <= 0) { e.burst = 0.75; e.cool = 1.75 + this.rng() * 0.6; }
    else if (!canFire) e.burst = 0;
  }

  private shootAtPlayer(e: V3, speed: number, err: number, damage: number, up: number) {
    const p = this.player, o = { x: e.x, y: e.y + up, z: e.z };
    let t = dist3(o, p) / speed;
    for (let i = 0; i < 2; i++) t = Math.hypot(p.x + p.vx * t - o.x, p.y + p.vy * t * 0.5 - o.y, p.z + p.vz * t - o.z) / speed;
    let dx = p.x + p.vx * t - o.x, dy = p.y + p.vy * t * 0.5 - o.y, dz = p.z + p.vz * t - o.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx = dx / l + (this.rng() - 0.5) * 2 * err; dy = dy / l + (this.rng() - 0.5) * 2 * err; dz = dz / l + (this.rng() - 0.5) * 2 * err;
    this.bullets.push({ ...o, vx: dx * speed, vy: dy * speed, vz: dz * speed, life: 1.15, own: false, damage, heavy: false });
    this.events.push({ type: 'gun', own: false, by: (e as Partial<Entity>).kind ?? 'ship', ...o });
  }

  private stepHeli(e: Entity, dt: number) {
    const p = this.player, d = dist2(e, p), ahead = p.z - e.z;
    const T = this.terrain, posted = !!this.mission.hunters;
    if (posted && d > 540) { e.vx = damp(e.vx, 0, 1, dt); e.vz = damp(e.vz, 0, 1, dt); }
    else if (ahead < 520 && ahead > -40) {
      const want = Math.atan2(p.x - e.x, -(p.z - e.z));
      e.heading += clamp(wrapAngle(want - e.heading), -1.1 * dt, 1.1 * dt);
      e.vx = damp(e.vx, clamp((p.x - e.x) * 0.25, -20, 20) + Math.sin(this.time * 0.8 + e.seed) * 9, 0.8, dt);
      e.vz = damp(e.vz, d > 150 ? 12 : -26, 0.9, dt);
    } else { e.vx = damp(e.vx, Math.sin(this.time * 0.5 + e.seed) * 8, 1, dt); e.vz = damp(e.vz, 4, 1, dt); }
    e.x += e.vx * dt + (posted ? 0 : (clamp(e.x, -260, 260) - e.x) * Math.min(1, dt * 1.5)); e.z += e.vz * dt;
    const g = Math.max(T.surface(e.x, -e.z), T.surface(e.x + e.vx, -e.z + 16));
    e.y = damp(e.y, g + e.alt, 0.6, dt);
    e.roll = damp(e.roll, clamp(-e.vx / 60, -0.4, 0.4), 0.3, dt);
    e.pitch = damp(e.pitch, -0.12, 0.4, dt);
    const facing = Math.abs(wrapAngle(Math.atan2(p.x - e.x, -(p.z - e.z)) - e.heading)) < 0.3;
    if (e.burst > 0) {
      e.burst -= dt; e.track += dt * 9;
      while (e.track >= 1) { e.track--; this.shootAtPlayer(e, 290, 0.05, e.kind === 'helix' ? 1.9 : 3.2, -2); }
    } else if (p.alive && facing && ahead > 20 && d < 230 && e.cool <= 0) { e.burst = 0.6; e.cool = 2.3 + this.rng(); }
  }

  /** Whether an enemy fighter knows where the jet is. */
  private knows(e: Entity) {
    if (!this.player.alive) return false;
    // The early-warning radar passes on what it sees for as long as it sees it.
    return e.track > 0.5 || (e.hunts ?? 0) > this.time || dist3(e, this.player) < (this.dark && !this.hot() ? 60 : 95) || this.entities.some((q) => q.kind === 'ewr' && !q.dead && q.track >= 1) || this.exposed > 0;
  }

  /** One short burst from the cannon on the way in. It is aimed where you are going, so a change of course beats it. */
  private headOn(e: Entity, d: number, ahead: number, dt: number) {
    const p = this.player;
    if (e.state === 'patrol' || e.state === 'extend') e.guns = 0;
    if ((e.guns ?? 0) > 0) { e.guns! -= dt; e.shells = (e.shells ?? 0) + dt * 15; while (e.shells >= 1) { e.shells--; this.shootAtPlayer(e, 330, 0.045, 3, 0); } if (e.guns! <= 0) e.guns = -1; return; }
    if (e.guns || e.state !== 'ingress' || !p.alive || ahead < 80 || d > 265 || Math.abs(e.y - p.y) > 60) return;
    if (Math.abs(wrapAngle(Math.atan2(p.x - e.x, -(p.z - e.z)) - e.heading)) < 0.22) e.guns = 0.5;
  }

  private stepFighter(e: Entity, dt: number) {
    if (e.hop && this.stepTakeoff(e, dt)) return;
    const p = this.player, T = this.terrain;
    const d = dist2(e, p), ahead = p.z - e.z;
    const toPlayer = Math.atan2(p.x - e.x, -(p.z - e.z));
    let want = e.heading, speed = 104, rate = 0.75;
    if (e.state === 'escort') {
      const b = this.entity(e.ward!);
      if (!b || b.dead || b.state !== 'run' || (e.timer > 4 && this.knows(e))) { e.state = 'ingress'; e.timer = 0; }
      else { e.vx = damp(e.vx, clamp((b.x + e.side! * 62 - e.x) * 0.9, -60, 60), 0.4, dt); e.vz = b.vz + clamp((b.z - 26 - e.z) * 0.8, -40, 40); e.x += e.vx * dt; e.z += e.vz * dt; e.y = damp(e.y, b.y + 10, 0.8, dt); e.heading = damp(e.heading, 0, 0.4, dt); e.roll = damp(e.roll, clamp(e.vx / 70, -0.7, 0.7), 0.3, dt); return; }
    }
    if (e.state === 'stalk' && this.stepStalker(e, dt)) return;
    this.headOn(e, d, ahead, dt);
    const inbound = this.missiles.find((m) => m.own && m.lock && m.target === e.id && dist3(m, e) < 230);

    switch (e.state) {
      case 'patrol': {
        // Has no idea where the jet is: flies its beat until its radar, its eyes or the early-warning net finds it.
        speed = 92; rate = 0.4;
        want = Math.PI + Math.sin(this.time * 0.35 + e.seed) * 0.35 - clamp(e.x * 0.002, -0.4, 0.4);
        if (this.knows(e)) { e.state = ahead > 40 ? 'ingress' : 'pass'; e.timer = 0; }
        break;
      }
      case 'ingress': {
        if (!this.knows(e) && e.timer > 2) { e.state = 'patrol'; break; }
        const lead = d / 170;
        want = Math.atan2(p.x + p.vx * lead * 0.6 + (d > 260 ? Math.sin(e.seed) * 40 : 0) - e.x, -(p.z + p.vz * lead * 0.35 - e.z));
        if (e.track >= 1 && d < 470 && d > 150 && e.cool <= 0 && e.ammo > 2) {
          e.ammo--; e.cool = 2.6 * (this.mission.quick ?? 1);
          this.fireAtPlayer(e, { seeker: 'radar', guide: -1, peak: 235, turn: 1.6, burn: 1.7, life: 4.2, damage: 46, up: 0, look: 'r77' });
        }
        if ((d < 150 && Math.abs(wrapAngle(toPlayer - e.heading)) > 0.3) || d < 75 || ahead < 30) { e.state = 'pass'; e.timer = 0; }
        break;
      }
      case 'pass':
        rate = 0.35; want = Math.PI + clamp((e.x - p.x) * 0.004, -0.5, 0.5);
        if (ahead < -300) { e.state = 'pursue'; e.timer = 0; if (ahead < -420) e.z = p.z + 420; }
        break;
      case 'pursue': {
        if (!this.knows(e) && e.timer > 1.5) { e.state = 'extend'; e.timer = 0; break; }
        rate = 1.5; speed = this.scroll + 48;
        const off = Math.abs(wrapAngle(e.heading)) > 1 ? 0 : clamp((p.x - e.x) * 0.012, -0.7, 0.7);
        want = off;
        const aim = Math.abs(wrapAngle(toPlayer - e.heading));
        if (ahead < -45 && d < 220 && aim < 0.4 && e.cool <= 0 && e.ammo > 0) {
          e.burst += dt;
          if (e.burst > (this.hot() ? 0.45 : 0.9) * (this.mission.quick ?? 1)) {
            e.burst = 0; e.ammo--; e.cool = 5 * (this.mission.quick ?? 1);
            this.fireAtPlayer(e, { seeker: 'ir', guide: -1, peak: 215, turn: 2.0, burn: 0.9, life: 3.2, damage: 36, up: 0, look: 'r73' });
          }
        }
        if (ahead > 95) { e.state = 'lead'; e.timer = 0; }
        break;
      }
      case 'lead':
        // He has overshot: this is the gun shot.
        speed = this.scroll + clamp((135 - ahead) * 0.6, -25, 30); rate = 1.7;
        want = Math.sin(this.time * 1.25 + e.seed) * 0.62 - clamp((e.x - p.x * 0.3) * 0.004, -0.5, 0.5);
        if (e.timer > 7.5) { e.state = 'extend'; e.timer = 0; }
        break;
      case 'extend':
        speed = this.scroll + 95; want = clamp(-e.x * 0.004, -0.3, 0.3); rate = 1.2;
        if (ahead > 720) { e.state = 'patrol'; e.timer = 0; e.ammo = Math.max(e.ammo, 3); }
        break;
    }
    if (this.mission.kind !== 'defend' && this.mission.kind !== 'ships' && this.anchor > (this.mission.kind === 'strike' ? this.mission.length - 700 : this.mission.kind === 'escort' ? this.mission.drop! + 200 : this.fleetDue ? 1e9 : this.finish - 2300) && e.state !== 'ingress') { want = e.x > 0 ? 1.2 : -1.2; }
    if (inbound && e.state !== 'patrol') {
      rate = 1.9;
      const side = e.seed % 2 > 1 ? 1 : -1;
      want = e.heading + side * 0.9;
      if (e.state !== 'patrol' && e.burst >= 0 && dist3(inbound, e) < 170) {
        e.burst = -1;
        this.events.push({ type: 'flares', x: e.x, y: e.y, z: e.z, vx: e.vx, vz: e.vz, own: false });
        if (this.rng() < (inbound.seeker === 'ir' ? 0.16 : 0.22)) { inbound.lock = false; inbound.decoy = { x: e.x, y: e.y - 5, z: e.z }; }
      }
    } else if (e.burst < 0) e.burst = 0;

    const turn = clamp(wrapAngle(want - e.heading), -rate * dt, rate * dt);
    e.heading = wrapAngle(e.heading + turn);
    e.roll = damp(e.roll, clamp((turn / dt) * 0.85, -1.3, 1.3), 0.16, dt);
    const v = damp(Math.hypot(e.vx, e.vz) || speed, speed, 0.5, dt);
    e.vx = Math.sin(e.heading) * v; e.vz = -Math.cos(e.heading) * v;
    e.x += e.vx * dt; e.z += e.vz * dt;
    e.x += (clamp(e.x, -330, 330) - e.x) * Math.min(1, dt * 1.5);
    const g = Math.max(T.surface(e.x, -e.z), T.surface(e.x + e.vx * 0.5, -(e.z + e.vz * 0.5)), T.surface(e.x + e.vx, -(e.z + e.vz)));
    const wantY = Math.max(g + 32, e.state === 'lead' || e.state === 'pursue' ? p.y + 3 : lerp(p.y, 40 + e.alt, 0.6));
    const y0 = e.y; e.y = damp(e.y, wantY, 0.75, dt); e.vy = (e.y - y0) / dt;
    e.pitch = damp(e.pitch, clamp(e.vy / 90, -0.4, 0.4), 0.2, dt);
  }

  // ------------------------------------------------------------------ projectiles

  /** Seconds until a missile reaches the jet at the present closing speed. */
  /** A missile is about to arrive: turn hard and drop flares now. */
  get breakNow() { return this.missiles.some((m) => !m.own && !m.other && m.lock && this.timeToHit(m) < DODGE_EARLY); }
  timeToHit(m: Missile) {
    if (m.cold) return 99;
    const p = this.player, dx = p.x - m.x, dy = p.y - m.y, dz = p.z - m.z, d = Math.hypot(dx, dy, dz) || 1;
    const closing = (dx * (m.dir.x * m.speed - p.vx) + dy * (m.dir.y * m.speed - p.vy) + dz * (m.dir.z * m.speed - p.vz)) / d;
    return closing > 5 ? d / closing : 99;
  }

  /** Straight up out of the tube without its motor, slower and slower, and over on its side toward the target. Then the motor lights. */
  private stepCold(m: Missile, dt: number) {
    const tgt = m.other ? this.entity(m.target) : this.player, k = 1 - m.cold! / COLD;
    m.y += (54 * (1 - k) ** 1.3 + 3) * dt; m.cold = Math.max(0, m.cold! - dt);
    if (tgt && k > 0.3) { const l = dist3(tgt, m) || 1, x = (tgt.x - m.x) / l, y = (tgt.y - m.y) / l + 0.16, z = (tgt.z - m.z) / l, n = Math.hypot(x, y, z) || 1; turnToward(m.dir, { x: x / n, y: y / n, z: z / n }, 3.6 * dt); }
    if (!m.cold) { m.speed = 45; this.events.push({ type: 'ignite', x: m.x, y: m.y, z: m.z }); }
  }

  /** What a missile steers for: the thing itself, or a part of a ship. */
  private partOf(e: Entity | undefined, spot?: [number, number]) {
    if (!e?.ship || !spot) return e ?? null;
    const [x, z] = aboard(e, ...spot); return { x, y: (HULLS[e.kind]!.deck + 2) * HULLS[e.kind]!.scale, z, vx: e.vx, vy: 0, vz: e.vz };
  }

  private stepMissiles(dt: number) {
    const p = this.player;
    for (const m of this.missiles) {
      if (m.cold) { this.stepCold(m, dt); continue; }
      m.age += dt; m.life -= dt;
      // Motor, then coast: a missile that has turned hard arrives slow.
      if (m.age < m.burn) m.speed = Math.min(m.peak, m.speed + (m.peak / 0.75) * dt);
      else m.speed -= m.speed * 0.17 * dt;

      const tgt: (V3 & { vx: number; vy: number; vz: number }) | null =
        m.own || m.other ? this.partOf(this.entities.find((e) => e.id === m.target && !e.dead), m.spot) : p.alive ? p : null;
      if (m.seeker === 'command' && m.lock) {
        const r = this.entity(m.guide);
        // Radar destroyed, or its view blocked by a ridge: the missile is blind.
        if (!r || r.dead || (!r.sees && r.track < 0.55)) m.lock = false;
      }
      if (m.jammed && m.lock && m.age > m.jammed) { m.lock = false; m.decoy = { x: m.x + m.dir.x * 300 + (this.rng() - 0.5) * 260, y: m.y + m.dir.y * 300 + 60, z: m.z + m.dir.z * 300 + (this.rng() - 0.5) * 260 }; }
      m.dodge = Math.max(0, m.dodge - dt);
      if (!m.own && !m.other && m.lock && p.alive && p.breakFor > 0 && m.dodge <= 0) {
        // Turned too early, it follows; too late, it is already there. In between it overshoots.
        const t = this.timeToHit(m);
        if (t < DODGE_EARLY * 1.4) {
          m.dodge = 0.5;
          if (this.rng() < (t > DODGE_LATE && t < DODGE_EARLY ? 0.93 : 0.3)) {
            m.lock = false; this.tally.dodged++;
            // It slides wide on the outside of the turn.
            m.decoy = { x: m.x + m.dir.x * 400 - p.stick * 170, y: m.y + m.dir.y * 400 + 20, z: m.z + m.dir.z * 400 };
          }
        }
      }
      let aim: V3 | null = null;
      if (m.lock && tgt) {
        const d = dist3(m, tgt), t = Math.min(1.6, d / Math.max(60, m.speed));
        const k = m.own ? 1 : 0.86;
        aim = { x: tgt.x + tgt.vx * t * k, y: tgt.y + tgt.vy * t * 0.5, z: tgt.z + tgt.vz * t * k };
        // Missiles for ground targets climb first, then dive, so ridges don't stop them.
        if (m.own && WEAPONS[m.weapon].kind === 'agm') aim.y += 3 + clamp((d - 60) * 0.42, 0, 95);
        // Seeker gimbal limit.
        const c = ((tgt.x - m.x) * m.dir.x + (tgt.y - m.y) * m.dir.y + (tgt.z - m.z) * m.dir.z) / (d || 1);
        if (m.age > 0.7 && c < 0.12 && d > 25) { m.lock = false; }
      } else if (m.decoy) aim = m.decoy;
      if (aim && m.age > 0.12) {
        const l = dist3(aim, m) || 1;
        const turned = turnToward(m.dir, { x: (aim.x - m.x) / l, y: (aim.y - m.y) / l, z: (aim.z - m.z) / l }, m.turn * dt * smooth(0.1, 0.5, m.age));
        m.speed -= m.speed * turned * 0.2;
        if (m.decoy && l < 12) { m.decoy = null; }
      }
      const ox = m.x, oy = m.y, oz = m.z;
      m.x += m.dir.x * m.speed * dt; m.y += m.dir.y * m.speed * dt; m.z += m.dir.z * m.speed * dt;

      if (tgt && m.age > 0.25) {
        const d = segDist(tgt, ox, oy, oz, m);
        const fuse = m.fuse + (m.own ? 2 : 0);
        if (!m.own && !m.other && m.lock && p.decoys > 0 && m.seeker !== 'ir' && d < 34) {
          // It goes for the decoy on its cable instead.
          p.decoys--; m.done = true; this.events.push({ type: 'decoy', x: p.x, y: p.y, z: p.z + 42 }); this.boom(p.x, p.y - 2, p.z + 42, 0.8);
          this.say(`Decoy took the missile. ${p.decoys} left.`, 'good');
          continue;
        }
        if (d < fuse && (m.lock || d < fuse * 0.6)) {
          m.done = true;
          this.boom(m.x, m.y, m.z, 0.8);
          if (m.own || m.other) { const e = this.entity(m.target)!; this.struck(e, m.x, m.z); this.hurt(e, m.damage); }
          else this.hurtPlayer(m.damage * (1 - 0.45 * (d / fuse)), true);
          continue;
        }
      }
      const g = this.terrain.surface(m.x, -m.z);
      if (m.y < g) { m.done = true; this.boom(m.x, g, m.z, 0.6); }
      else if (m.life <= 0 || (m.age > m.burn && m.speed < 70)) { m.done = true; this.events.push({ type: 'hit', x: m.x, y: m.y, z: m.z, water: false, metal: false }); }
    }
    this.missiles = this.missiles.filter((m) => !m.done);
  }

  private stepBombs(dt: number) {
    for (const b of this.bombs) {
      b.t += dt;
      if (b.follow >= 0) { const e = this.entity(b.follow); if (e && !e.dead) { const left = Math.max(0, b.time - b.t), [x, z] = b.spot ? aboard(e, ...b.spot) : [e.x, e.z]; b.to.x = x + e.vx * left; b.to.z = z + e.vz * left; } else b.follow = -1; }
      const k = Math.min(1, b.t / b.time), ox = b.x, oy = b.y, oz = b.z;
      b.x = lerp(b.from.x, b.to.x, k); b.z = lerp(b.from.z, b.to.z, k);
      b.y = b.from.y + (b.to.y - b.from.y) * Math.pow(k, 2.1);
      b.vx = (b.x - ox) / dt; b.vy = (b.y - oy) / dt; b.vz = (b.z - oz) / dt;
      if (k >= 1) {
        b.done = true;
        const w = WEAPONS[b.weapon];
        this.boom(b.to.x, b.to.y, b.to.z, w.splash! > 30 ? 3 : w.splash! > 20 ? 1.9 : 1.5, b.weapon === 'mk82');
        for (const e of [...this.entities]) {
          if (e.dead || e.friend || (e.air && e.y - b.to.y > 25)) continue;
          const d = e.ship ? this.offHull(e, b.to.x, b.to.z) : Math.max(0, dist2(e, b.to) - e.def.radius * 0.6);
          if (d < w.splash!) {
            const f = 1 - (d / w.splash!) * 0.75; this.struck(e, b.to.x, b.to.z);
            this.hurt(e, w.damage * f * (b.weapon === 'mk82' ? 1 : e.def.hardened ? (d < 5 ? w.hardened! : 0.12) : 1), b.weapon === 'mk82');
          }
        }
      }
    }
    this.bombs = this.bombs.filter((b) => !b.done);
  }

  private stepBullets(dt: number) {
    const p = this.player;
    let n = 0;
    for (const b of this.bullets) {
      const ox = b.x, oy = b.y, oz = b.z;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
      let gone = b.life <= 0;
      if (b.bursts) {
        if (!gone) { this.bullets[n++] = b; continue; }
        const d = dist3(b, p); this.events.push({ type: 'flak', x: b.x, y: b.y, z: b.z, near: d < 26 }); if (p.alive && d < 26) this.hurtPlayer(b.damage * (1.15 - d / 26), false); continue;
      }
      if (b.at !== undefined) {
        if (gone) {
          const e = this.entity(b.at);
          if (b.heavy) this.boom(b.x, b.y, b.z, 0.45); else this.events.push({ type: 'hit', x: b.x, y: b.y, z: b.z, water: false, metal: this.rng() < 0.5 });
          // Training goes easier on the convoy too, and so does the crowd of arcade mode when a slow jet has to hold it off.
          if (e) this.hurt(e, b.damage * (e.friend ? (0.2 + 0.8 * this.damageScale) * (this.mission.arcade ? 0.8 * (this.mission.waves ? Math.min(1, this.jet.cruise / 90) ** 2 : 1) : 1) : 1), true);
        } else this.bullets[n++] = b;
        continue;
      }
      if (!gone && b.own) {
        for (const e of this.entities) {
          if (e.ship && !e.dead) {
            if (b.y > (HULLS[e.kind]!.deck + 9) * HULLS[e.kind]!.scale || this.offHull(e, b.x, b.z) > 0) continue;
            this.events.push({ type: 'hit', x: b.x, y: b.y, z: b.z, water: false, metal: true }); this.struck(e, b.x, b.z); this.hurt(e, Math.min(b.damage, 27) * e.def.gunShare!); gone = true; break;
          }
          if (e.dead || e.friend || Math.abs(e.z - b.z) > 26) continue;
          const c = { x: e.x, y: e.y + (e.air ? 0 : 3), z: e.z };
          if (segDist(c, ox, oy, oz, b) < e.def.radius * 0.72) {
            this.events.push({ type: 'hit', x: b.x, y: b.y, z: b.z, water: false, metal: true });
            this.hurt(e, e.def.gunShare ? Math.min(b.damage, 27) * e.def.gunShare : b.damage * (e.def.hardened ? 0.08 : 1)); gone = true; break;
          }
        }
      } else if (!gone && p.alive && segDist(p, ox, oy, oz, b) < 5.2) {
        this.events.push({ type: 'hit', x: b.x, y: b.y, z: b.z, water: false, metal: true });
        this.hurtPlayer(b.damage, false); gone = true;
      }
      if (!gone && b.y < 160) {
        const g = this.terrain.height(b.x, -b.z);
        if (b.y < Math.max(0, g)) { this.events.push({ type: 'hit', x: b.x, y: Math.max(0, g) + 0.3, z: b.z, water: g < 0, metal: false }); gone = true; }
      }
      if (!gone) this.bullets[n++] = b;
    }
    this.bullets.length = n;
  }

  // ------------------------------------------------------------------ damage

  private boom(x: number, y: number, z: number, size: number, bomber = false) {
    const h = this.terrain.height(x, -z);
    this.events.push({ type: 'explosion', x, y, z, size, ground: y < Math.max(0, h) + 6, water: h < 0 && y < 6, bomber });
  }

  private hurt(e: Entity, amount: number, ground = false) {
    if (e.dead) return;
    // A bomber under fire calls its escort.
    if (e.slot && e.kind !== 'shahed') this.exposed = Math.max(this.exposed, 5);
    e.hp -= e.kind === 'b52' ? amount * (this.mission.frail ?? 1) : amount;
    if (e.ship) this.wound(e);
    if (e.hp > 0) return;
    if (e.n !== undefined && !e.friend) this.tally.wrecked.push(e.n);
    if (e.friend) {
      e.dead = true; this.tally.saved--; this.boom(e.x, e.y + 3, e.z, e.kind === 'b52' ? 3.4 : 1.6);
      if (e.kind === 'b52') { this.say(`We lost a B-52. ${this.tally.saved} left.`, 'bad'); return; }
      this.say(this.tally.saved ? `Convoy vehicle lost. ${this.tally.saved} left.` : 'The last vehicle is gone.', 'bad'); return;
    }
    // What the convoy or the bombers finish off themselves earns nothing.
    if (ground) { e.dead = true; e.track = 0; e.sees = false; this.boom(e.x, e.y + 3, e.z, 1.4); return; }
    if (this.threat === 0 && this.player.sigma < 0.1) this.tally.unseen += e.def.rewardK;
    e.dead = true; e.track = 0; e.sees = false;
    if (e.air) { e.vy = 0; e.pitch = 0; }
    this.tally.kills[e.kind] = (this.tally.kills[e.kind] ?? 0) + 1;
    const t = this.tally; let won = 0;
    if (this.mission.arcade) { t.chain++; t.chainFor = CHAIN; t.longest = Math.max(t.longest, t.chain); won = points(e.def.rewardK) * times(t.chain); t.score += won; }
    this.events.push({ type: 'kill', id: e.id, kind: e.kind, points: won });
    this.boom(e.x, e.y + (e.air ? 0 : 3), e.z, ({ fuel: 2.6, shelter: 3.4, bunker: 3.4, fullback: 2.0, backfire: 2.7, bear: 2.9, blackjack: 3.8, asm: 1.2, shahed: 1.4, corvette: 3, kuznetsov: 4, kirov: 4, udaloy: 3.4, oscar: 3.2, ewr: 1.8, tel: 2, samr: 1.7, truck: 1.1, manpad: 0.5 } as Record<string, number>)[e.kind] ?? 1.5);
    // Fuel and missiles go up a moment later and take what is beside them along.
    if (e.kind === 'fuel') for (const o of this.entities) { const d = dist2(o, e); if (!o.dead && o !== e && !o.air && !o.friend && !o.def.hardened && d < 62) this.fuses.push({ t: this.time + 0.12 + d / 95, id: o.id, amount: 130 * (1 - d / 90) }); }
    // A drone is a flying bomb, and often takes the one beside it along.
    else if (e.kind === 'shahed') { for (const o of this.entities) if (o.kind === 'shahed' && !o.dead && o !== e && dist3(o, e) < 32 && this.rng() < 0.35) this.fuses.push({ t: this.time + 0.12 + this.rng() * 0.15, id: o.id, amount: 40 }); }
    // A ship goes on blowing up along its whole length while it sinks.
    else if (e.ship) for (let i = 0; i < 7; i++) this.fuses.push({ t: this.time + 0.5 + i * 0.75 + this.rng() * 0.5, id: e.id, amount: 0 });
    else if (e.kind === 'tel' || e.kind === 'tank') this.fuses.push({ t: this.time + 0.35 + this.rng() * 0.7, id: e.id, amount: 0 });
    if (e.primary) {
      this.tally.primaries++; if (e.def.hardened) this.hard--;
      const left = this.tally.primariesTotal - this.tally.primaries;
      if (e.ship) this.say(left ? `${e.def.name} sunk. ${left} to go.` : this.mission.goal.all, 'good');
      else this.say(left || this.mission.raids ? `${this.mission.goal.one} ${left} to go.` : this.mission.goal.all, 'good');
    } else if (e.kind === 'samr' || e.kind === 'corvette') this.say('Fire-control radar destroyed. Its missiles are blind.', 'good');
    else if (e.kind === 'ewr') this.say(this.alert ? 'Early-warning radar destroyed.' : 'Early-warning radar destroyed before it saw you.', 'good');
  }

  private hurtPlayer(amount: number, blast: boolean) {
    const p = this.player;
    if (!p.alive || this.phase !== 'flying') return;
    amount *= this.damageScale;
    p.hull -= amount;
    this.tally.damageTaken += amount;
    this.events.push({ type: 'damage', amount });
    // Below half its health an engine loses its afterburner.
    const n = this.jet.engines, was = reheat((p.hull + amount) / this.jet.hull, n), now = reheat(p.hull / this.jet.hull, n);
    if (this.jet.afterburning && p.hull > 0 && now < was && (!now || !wear(p.hull / this.jet.hull, n).out)) this.say(now ? `${p.weak ? 'Left' : 'Right'} engine hit. Afterburner on one side only.` : 'No afterburner left.', 'bad', `heat${now}`);
    // Half the engines is half the push, until a tanker puts it right.
    if (!p.out && p.hull > 0 && wear(p.hull / this.jet.hull, this.jet.engines).out) {
      p.out = true; p.systems.engine = Math.min(p.systems.engine, 0.5); this.events.push({ type: 'flameout', left: p.weak === 1 }); this.say(`${p.weak ? 'Left' : 'Right'} engine out. Less speed.`, 'bad');
    }
    if (this.rng() < (blast ? 0.95 : 0.07)) {
      const keys = ['engine', 'radar', 'controls'] as const;
      const k = keys[Math.floor(this.rng() * 3)];
      const before = p.systems[k];
      const loss = blast ? 0.35 + this.rng() * 0.3 : 0.18;
      // With one engine gone already, that is the damage. The other one keeps its afterburner.
      if (k !== 'engine' || !p.out) p.systems[k] = Math.max(0, before - loss);
      if (before > 0.6 && p.systems[k] <= 0.6) {
        this.say({ engine: 'Engine damaged. Less speed.', radar: 'Radar damaged. Slower locks, shorter range.', controls: 'Flight controls damaged. Slower to turn.' }[k], 'bad');
      }
    }
    if (p.hull <= 0) {
      p.hull = 0; p.alive = false; p.vy = 8;
      this.phase = 'down';
      this.boom(p.x, p.y, p.z, 2);
      this.say('Aircraft lost. Pilot ejected.', 'bad');
    }
  }

  /** Blasts still to come, set off by an earlier one. */
  private fuses: { t: number; id: number; amount: number }[] = [];
  private chain = { n: 0, until: 0 };
  private stepFuses() {
    if (this.chain.n && this.time > this.chain.until) { if (this.chain.n > 2) this.say(`Chain reaction: ${this.chain.n} more destroyed.`, 'good'); this.chain.n = 0; }
    if (!this.fuses.length) return;
    const due = this.fuses.filter((f) => f.t <= this.time); if (!due.length) return;
    this.fuses = this.fuses.filter((f) => f.t > this.time);
    for (const f of due) {
      const e = this.entity(f.id); if (!e) continue;
      if (f.amount) { if (!e.dead) { this.hurt(e, f.amount); if (e.dead) { this.chain.n++; this.chain.until = this.time + 1.1; } } }
      else if (e.ship) { const H = HULLS[e.kind]!, [x, z] = aboard(e, (this.rng() - 0.5) * H.beam * 0.5, H.length * (0.12 + 0.76 * this.rng())); this.boom(x, H.deck * H.scale, z, 1.4 + this.rng() * 1.4); }
      else { this.boom(e.x, e.y + 4, e.z, 1.1); for (const o of this.entities) if (!o.dead && !o.air && !o.friend && !o.def.hardened && dist2(o, e) < 24) this.hurt(o, 40); }
    }
  }

  private cleanUp() {
    const back = this.anchor - 360;
    this.entities = this.entities.filter((e) => !e.gone && ((e.kind === 'b52' && !e.dead) || (e.kind === 'carrier' && -e.z > back - 160) || ((this.mission.kind === 'defend' || this.mission.kind === 'ships') && (!e.air || !e.dead || (this.mission.kind === 'defend' && e.kind !== 'flanker')) && (e.friend || e.deadFor < 90 || e.deadFor > 1e5)) || -e.z > back || (e.kind === 'flanker' && !e.dead && -e.z > back - 260)));
  }
}

function segDist(c: V3, ax: number, ay: number, az: number, b: V3) {
  const dx = b.x - ax, dy = b.y - ay, dz = b.z - az;
  const l2 = dx * dx + dy * dy + dz * dz || 1;
  const t = clamp(((c.x - ax) * dx + (c.y - ay) * dy + (c.z - az) * dz) / l2, 0, 1);
  return Math.hypot(ax + dx * t - c.x, ay + dy * t - c.y, az + dz * t - c.z);
}

/** What a flight earns in the campaign, and what it cost Uncle Sam, who pays for that himself. In thousands of dollars. */
export interface BillLine { label: string; k: number }
export function settle(w: World): { earned: BillLine[]; spent: BillLine[]; gain: number; cost: number } {
  const earned: BillLine[] = [], spent: BillLine[] = [], t = w.tally;
  if (w.phase === 'success') earned.push({ label: 'Mission complete', k: w.mission.bonusK });
  if (t.convoy && t.saved && w.phase === 'success') earned.push(w.mission.kind === 'intercept' ? { label: t.saved === t.convoy ? 'Fleet untouched' : `Hits the fleet was spared × ${t.saved}`, k: 500 * t.saved } : { label: `${w.mission.kind === 'escort' ? 'B-52s that made it' : 'Convoy vehicles saved'} × ${t.saved}`, k: (w.mission.kind === 'escort' ? 800 : 500) * t.saved });
  if (t.wire) earned.push({ label: `Carrier landing, wire ${t.wire}`, k: t.wire === 3 ? 1200 : 900 });
  if (w.phase === 'success' && w.mission.kind === 'strike' && t.tracked < 10) earned.push({ label: 'Barely seen: under 10 s on radar', k: 1500 });
  for (const [kind, n] of Object.entries(t.kills) as [EnemyKind, number][]) {
    const d = ENEMIES[kind];
    earned.push({ label: n > 1 ? `${d.name} × ${n}` : d.name, k: d.rewardK * n * (w.mission.pay ?? 1) });
  }
  if (t.unseen) earned.push({ label: 'Unseen bonus: they never knew', k: Math.round(t.unseen * 0.5 * (w.mission.pay ?? 1)) });
  earned.sort((a, b) => b.k - a.k);
  for (const [id, n] of Object.entries(t.used)) spent.push({ label: `${WEAPONS[id].name} × ${n}`, k: WEAPONS[id].costK * n });
  if (t.rounds) spent.push({ label: `Cannon rounds × ${t.rounds}`, k: Math.round(WEAPONS[w.jet.gun].costK * t.rounds) });
  spent.push({ label: 'Fuel and flight hours', k: Math.round(60 + (w.jet.fuel - w.player.fuel) * 1.2) });
  if (w.phase === 'down') spent.push({ label: `One ${w.jet.name}`, k: w.jet.costK });
  else if (t.damageTaken > 1) spent.push({ label: 'Repairs', k: Math.round(t.damageTaken * 34) });
  spent.sort((a, b) => b.k - a.k); const sum = (l: BillLine[]) => l.reduce((a, b) => a + b.k, 0);
  return { earned, spent, gain: sum(earned), cost: sum(spent) };
}
