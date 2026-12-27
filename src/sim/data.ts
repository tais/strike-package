import weaponsJson from '../../data/weapons.json' with { type: 'json' };
import jetsJson from '../../data/jets.json' with { type: 'json' };
import enemiesJson from '../../data/enemies.json' with { type: 'json' };
import extrasJson from '../../data/extras.json' with { type: 'json' };
import depot from '../../data/missions/depot-raid.json' with { type: 'json' };
import escort from '../../data/missions/b52-escort.json' with { type: 'json' };
import convoy from '../../data/missions/convoy.json' with { type: 'json' };
import belt from '../../data/missions/radar-belt.json' with { type: 'json' };
import bombers from '../../data/missions/bomber-intercept.json' with { type: 'json' };
import fleet from '../../data/missions/fleet-attack.json' with { type: 'json' };
import type { TerrainShape } from './terrain.ts';
import type { Lap, Turn } from './route.ts';

export interface WeaponDef {
  name: string; short: string; label: string;
  /** Cannon, air-to-air missile, air-to-ground missile or guided bomb. */
  kind: 'gun' | 'aam' | 'agm' | 'bomb'; costK: number;
  seeker?: 'radar' | 'ir'; radarOnly?: boolean;
  range?: number; cone?: number; lockTime?: number; speed: number; burn?: number; turn?: number; life?: number;
  damage: number; fuse?: number;
  rangeBase?: number; rangePerAlt?: number; splash?: number; hardened?: number;
  rate?: number; spinUp?: number; burst?: number; rest?: number;
  /** A bomb that stays on a moving vehicle without a targeting pod, and a weapon that follows a laser all the way. */
  tracks?: boolean; laser?: boolean;
}
/** What a load leans toward: aircraft, a bit of both, or the ground. */
export type Mix = 'air' | 'even' | 'ground';
/** One size of load, with what hangs there for each mix. Some jets have no use for all three. */
export interface LoadDef extends Omit<Loadout, 'stores' | 'internal' | 'mix'> { mixes: Partial<Record<Mix, { stores: Record<string, number>; internal: Record<string, number>; signature?: number; empty?: number }>> }
export interface Loadout {
  mix: Mix;
  /** One line about the load in general, and one for each mission where it matters differently. */
  id: string; name: string; note: string; on: Record<string, string>; drag: number;
  /** Radar signature with everything aboard, and once the outside weapons are gone. */
  signature: number; empty: number;
  stores: Record<string, number>;
  /** The part of the load carried in bays; the rest hangs outside. */
  internal: Record<string, number>;
  /** How many tanker drones meet this load: the lighter it is, the more there are. */
  tankers: number;
}
export type JetId = 'f35a' | 'f16v' | 'f15ex' | 'fa18e' | 'f14d' | 'a10c';
export interface JetDef {
  name: string; role: string; style: string; lengthM: number; spanM: number; engines: number; afterburning: boolean;
  cruise: number; afterburner: number; lateral: number; forward: number; climb: number; response: number;
  fuel: number; burnCruise: number; burnAfterburner: number; hull: number; countermeasures: number; gun: string; gunRounds: number;
  /** Jamming stretches the time a radar needs to track you; reach stretches your own missiles' range. */
  jamming: number; reach: number;
  /** Extra fighters that come looking for a jet this visible. */
  interceptors: number;
  /** Built for the deck: it starts from the carrier when a level begins at sea, and can land on it. */
  carrier?: boolean;
  bayOpen: number; gunDoor: number;
  /** What it takes to unlock it in the campaign, and what a lost one costs the taxpayer. */
  priceK: number; costK: number;
  /** Extras this jet has from the factory. */
  builtIn: ExtraId[]; builtInNote: string;
  loadouts: LoadDef[];
}
/** Pilot levels, from easy to hard. */
export type Level = 'training' | 'combat' | 'veteran' | 'ace';
/** Pods, tanks and engines: free to fit, except in the campaign, where they come out of the budget. */
export type ExtraId = 'sniper' | 'ewpod' | 'legion' | 'decoy' | 'tanks' | 'sidekick' | 'engine';
export interface ExtraDef {
  kind: 'pod' | 'tank' | 'inside' | 'engine'; priceK: number; note: string; signature: number; drag: number;
  /** One pod serves every jet that can carry it; the rest is bought per jet. */
  shared?: boolean; fits: Partial<Record<JetId, { name: string }>>;
}
/** How a vehicle fights the convoy: road speed, where it stops, and what it fires. */
export interface AttackDef { speed: number; hold: number; reload: number; rounds: number; damage: number; shell: number; heavy?: boolean; flak?: boolean }
export interface EnemyDef {
  name: string; short: string; hp: number; radius: number; rewardK: number;
  radar?: number; emits?: 'search' | 'track' | 'gun' | 'air'; hardened?: boolean;
  attack?: AttackDef; friend?: boolean;
  /** Share of cannon damage that counts, for airframes too big to stop with a few shells. */
  gunShare?: number;
  /** For bombers: a gun in the tail, how much longer a radar missile needs to lock, and how many times it drops flares and chaff. */
  tail?: boolean; jam?: number; flares?: number;
}
export type EnemyKind = keyof typeof enemiesJson;
export interface Spawn { kind: EnemyKind; x: number; s: number; alt?: number; group?: string; moving?: boolean; primary?: boolean;
  /** Number in the mission file, and whether it was already destroyed on an earlier day of the campaign. */
  n?: number; wreck?: boolean;
  /** Which stage of the attack it belongs to, from 0. */
  stage?: number }
/** Attackers that set out at a given time, or as soon as the last wave is beaten. `from` is a compass bearing from the convoy. */
export interface Wave { at: number; text: string; /** `more` of them are there because of the pilot level; arcade mode doesn't double those. */
  units: { kind: EnemyKind; n: number; more?: number; from: number; dist: number }[] }
/** Bombers met `s` along the route. They hold formation ahead of the jet and launch after `launch` seconds. */
export interface Raid { s: number; text: string; launch: number; bombers: { kind: EnemyKind; x: number; ahead: number; alt: number }[]; /** Drones, on top of the bombers. */
  swarm?: number; fighters: { x: number; alt: number;
  /** Stays beside the biggest bomber until it finds you. */
  close?: boolean }[] }
export interface MissionDef {
  id: string; name: string; seed: number; briefing: string; suits: string; bonusK: number;
  /** The mix a jet leaves with unless the player picks another. */
  mix: Mix;
  /** Destroy marked targets on the way through, keep friendly vehicles alive, stop bombers before they launch, see our own bombers to their target, or sink a fleet while circling over it. */
  kind: 'strike' | 'defend' | 'intercept' | 'escort' | 'ships';
  /** Light and weather. At night guns and shoulder missiles have to find the jet without seeing it. */
  look: 'day' | 'dawn' | 'desert' | 'night' | 'dusk' | 'north';
  /** Where and when, in a few words. */
  setting: string;
  /** What the marked targets are called: on the display, when one falls, and when the last one does. */
  goal: { hud: string; one: string; all: string; missed: string; won: string; tip: string };
  /** Whether x and s in this file follow the route, or are plain map positions (s is north). */
  placed: 'route' | 'map';
  length: number; route: { turns: Turn[]; loop?: { from: number; to: number }; /** An attack in stages around `center`, which lies `start` metres ahead. The route stays in a stage until its ships have sunk. */ laps?: Lap[]; start?: number };
  center?: { x: number; s: number }; waves?: Wave[];
  /** On a route that circles: who waits in each bend for the jet itself, one group after the other and then from the start again. */
  hunters?: { hind: number; flanker: number; text: string }[];
  /** For an attack on ships: the cruiser and the submarine launch at our own fleet as you come in on them, with at least so many seconds in between, */
  launches?: { every: number };
  /** how often the carrier sends up a fighter and how many are in the air at once, and how much more the ships can take than usual. */
  flights?: { every: number; most: number }; tough?: number;
  /** For an intercept: the raids, and how many hits the fleet can take. */
  raids?: Raid[]; fleet?: number;
  /** For an escort: our bombers and their places in the formation, how many have to make it, where they drop, and the fighters that come for them. `x` is only the side they come from. */
  bombers?: { x: number; ahead: number; alt: number }[]; need?: number; drop?: number;
  /** From here on the bombers close up into pairs, one behind the other, over these two lines. */
  train?: { s: number; left: number; right: number };
  attacks?: { s: number; text: string; fighters: { x: number; alt: number }[] }[];
  /** Extra defences that are only there in the campaign, until the mission named here has been won. */
  guard?: (Spawn & { until: string })[];
  /** Tells versions of the same mission apart as the campaign changes it. */
  variant?: string;
  /** At Veteran and Ace: how much sooner crews react (below 1 is sooner), and fighters on top of what the jet attracts. */
  quick?: number; moreFighters?: number;
  /** How much harder every hit on our B-52s counts. Their own strength stays the same, or the display would show them damaged from the start. */
  frail?: number;
  /** What a kill pays here. Below 1 where there is far more to shoot down than elsewhere, or nobody would replay the rest. */
  pay?: number;
  /** Played for points: more enemies, more weapons, and a chain that multiplies what a kill is worth. */
  arcade?: boolean;
  /** Tankers on top of what the load already gets. */
  moreTankers?: number;
  /** A tanker also comes when the missiles are gone and no more than this share of the shells is left, at least `rest` seconds after the last one. */
  onCall?: { shells: number; rest: number };
  labels: { text: string; x: number; s: number; target?: boolean }[];
  terrain: TerrainShape; spawns: Spawn[]; scramble: { kind: EnemyKind; x: number; alt: number }[]; interceptors: Spawn[];
  tankers: { x: number; s: number; y: number }[];
  airfield?: { x: number; from: number; to: number };
  roads: number[][][]; towns: { x: number; s: number; r: number; n: number }[];
}

const strip = (o: Record<string, number | undefined>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Record<string, number>;

export const WEAPONS = weaponsJson as unknown as Record<string, WeaponDef>;
export const JETS = Object.fromEntries(
  Object.entries(jetsJson).map(([k, j]) => [k, { ...j, loadouts: j.loadouts.map((l) => ({ ...l, mixes: Object.fromEntries(Object.entries(l.mixes).map(([m, q]) => [m, { ...q, stores: strip(q.stores), internal: strip((q as { internal?: Record<string, number> }).internal ?? {}) }])) })) }]),
) as unknown as Record<JetId, JetDef>;
export const ENEMIES = enemiesJson as unknown as Record<EnemyKind, EnemyDef>;
export const EXTRAS = extrasJson as unknown as Record<ExtraId, ExtraDef>;
export const MISSIONS = Object.fromEntries([belt, bombers, convoy, fleet, escort, depot].map((m) => [m.id, m as unknown as MissionDef])) as Record<string, MissionDef>;
export const AIR_KINDS = new Set<EnemyKind>(['flanker', 'hind', 'backfire', 'bear', 'fullback', 'blackjack', 'asm', 'shahed', 'b52', 'helix']);

/** The meeting points used for a load. With fewer tankers, a raid keeps the ones nearest the target and a defence the ones in the middle. */
export function tankerSpots(m: MissionDef, l: Loadout) {
  const n = Math.min(l.tankers + (m.moreTankers ?? 0), m.tankers.length), step = m.tankers.length / n;
  return Array.from({ length: n }, (_, i) => m.tankers[m.kind !== 'strike' ? Math.floor((i + 0.4) * step) : Math.round((i + 1) * step) - 1]);
}

export const extrasFor = (jet: JetId) => (Object.keys(EXTRAS) as ExtraId[]).filter((k) => EXTRAS[k].fits[jet]);
export const MIXES: Mix[] = ['air', 'even', 'ground'];
/** The hardened targets a mission is about, and how many of them a set of weapons can break when none are wasted. */
export const hardTargets = (m: MissionDef) => (m.arcade ? 0 : m.spawns.filter((s) => s.primary && !s.wreck && ENEMIES[s.kind].hardened).length);
export const breaks = (stores: Record<string, number>) => Object.entries(stores).reduce((n, [k, c]) => { const w = WEAPONS[k], hit = w.damage * (w.hardened ?? 0); return hit ? n + Math.floor(c / Math.ceil(ENEMIES.shelter.hp / hit)) : n; }, 0);
/** The mixes a load comes in, and the nearest one to what was asked for that carries enough for the mission's hardened targets, and something for the ground if there is anything down there. */
export const mixesOf = (l: LoadDef) => MIXES.filter((m) => l.mixes[m]);
/** Whether a set of weapons has anything for the ground. Only on Bomber intercept can a jet go without. */
export const bombs = (stores: Record<string, number>) => Object.keys(stores).some((k) => WEAPONS[k].kind !== 'aam');
export function nearest(l: LoadDef, want: Mix, m?: MissionDef): Mix {
  const order: Mix[] = want === 'air' ? ['air', 'even', 'ground'] : want === 'even' ? ['even', 'ground', 'air'] : ['ground', 'even', 'air'], have = order.filter((x) => l.mixes[x]), need = m ? hardTargets(m) : 0;
  return have.find((x) => breaks(l.mixes[x]!.stores) >= need && (!m || m.kind === 'intercept' || bombs(l.mixes[x]!.stores))) ?? have[0];
}
/** A size of load with one mix hung on it. */
export function loaded(l: LoadDef, want: Mix, m?: MissionDef): Loadout { const { mixes, ...rest } = l, mix = nearest(l, want, m); return { ...rest, ...mixes[mix]!, mix }; }
/** Under which name a purchase is remembered. */
export const ownKey = (id: ExtraId, jet: JetId) => (EXTRAS[id].shared ? id : `${id}:${jet}`);

/** What the fitted extras change beyond plain numbers on the jet. */
export interface Fitted { laser: boolean; jam: boolean; heat: boolean; decoys: number }
/** A jet and its load with the chosen extras worked in. */
export function fit(id: JetId, load: Loadout, extras: ExtraId[]): { jet: JetDef; load: Loadout; fx: Fitted } {
  const j = { ...JETS[id] }, l = { ...load, stores: { ...load.stores }, internal: { ...load.internal } }, on = new Set<ExtraId>([...extras.filter((k) => EXTRAS[k].fits[id]), ...j.builtIn]);
  for (const k of on) if (!j.builtIn.includes(k)) { l.signature += EXTRAS[k].signature; l.empty += EXTRAS[k].signature; l.drag += EXTRAS[k].drag; }
  if (on.has('engine')) { j.cruise *= 1.08; j.afterburner *= 1.12; j.climb *= 1.2; }
  if (on.has('tanks')) j.fuel *= 1.6;
  if (on.has('ewpod')) j.jamming *= 1.7;
  if (on.has('sidekick') && l.stores.aim120) { l.stores.aim120 += 2; l.internal.aim120 = (l.internal.aim120 ?? 0) + 2; }
  return { jet: j, load: l, fx: { laser: on.has('sniper'), jam: on.has('ewpod'), heat: on.has('legion'), decoys: on.has('decoy') ? 2 : 0 } };
}

/** The two weapon keys: one for aircraft, one for the ground. */
export const isAir = (id: string) => WEAPONS[id].kind === 'aam';

/** What a full load costs if every weapon is used. */
export const loadoutCostK = (l: Loadout) => Object.entries(l.stores).reduce((a, [k, n]) => a + WEAPONS[k].costK * n, 0);
