import weaponsJson from '../../data/weapons.json' with { type: 'json' };
import jetsJson from '../../data/jets.json' with { type: 'json' };
import enemiesJson from '../../data/enemies.json' with { type: 'json' };
import extrasJson from '../../data/extras.json' with { type: 'json' };
import depot from '../../data/missions/depot-raid.json' with { type: 'json' };
import convoy from '../../data/missions/convoy.json' with { type: 'json' };
import belt from '../../data/missions/radar-belt.json' with { type: 'json' };
import bombers from '../../data/missions/bomber-intercept.json' with { type: 'json' };
import type { TerrainShape } from './terrain.ts';
import type { Turn } from './route.ts';

export interface WeaponDef {
  name: string; short: string; label: string;
  /** Cannon, air-to-air missile, air-to-ground missile or guided bomb. */
  kind: 'gun' | 'aam' | 'agm' | 'bomb'; costK: number;
  seeker?: 'radar' | 'ir'; radarOnly?: boolean;
  range?: number; cone?: number; lockTime?: number; speed: number; burn?: number; turn?: number; life?: number;
  damage: number; fuse?: number;
  rangeBase?: number; rangePerAlt?: number; splash?: number; hardened?: number;
  rate?: number; spinUp?: number; burst?: number; rest?: number;
}
export interface Loadout {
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
export type JetId = 'f35a' | 'f16c' | 'f15ex' | 'a10c';
export interface JetDef {
  name: string; role: string; style: string; lengthM: number; spanM: number; engines: number; afterburning: boolean;
  cruise: number; afterburner: number; lateral: number; forward: number; climb: number; response: number;
  fuel: number; burnCruise: number; burnAfterburner: number; hull: number; countermeasures: number; gun: string; gunRounds: number;
  /** Jamming stretches the time a radar needs to track you; reach stretches your own missiles' range. */
  jamming: number; reach: number;
  /** Extra fighters that come looking for a jet this visible. */
  interceptors: number;
  bayOpen: number; gunDoor: number;
  /** Extras this jet has from the factory. */
  builtIn: ExtraId[]; builtInNote: string;
  loadouts: Loadout[];
}
/** Pods, tanks and engines: bought once with the squadron budget, then fitted per jet. */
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
}
export type EnemyKind = keyof typeof enemiesJson;
export interface Spawn { kind: EnemyKind; x: number; s: number; alt?: number; group?: string; moving?: boolean; primary?: boolean;
  /** Number in the mission file, and whether it was already destroyed on an earlier day of the campaign. */
  n?: number; wreck?: boolean }
/** Attackers that set out at a given time, or as soon as the last wave is beaten. `from` is a compass bearing from the convoy. */
export interface Wave { at: number; text: string; units: { kind: EnemyKind; n: number; from: number; dist: number }[] }
/** Bombers met `s` along the route. They hold formation ahead of the jet and launch after `launch` seconds. */
export interface Raid { s: number; text: string; launch: number; bombers: { kind: EnemyKind; x: number; ahead: number; alt: number }[]; fighters: { x: number; alt: number }[] }
export interface MissionDef {
  id: string; name: string; seed: number; briefing: string; suits: string; bonusK: number;
  /** Destroy marked targets on the way through, keep friendly vehicles alive, or stop bombers before they launch. */
  kind: 'strike' | 'defend' | 'intercept';
  /** Light and weather. At night guns and shoulder missiles have to find the jet without seeing it. */
  look: 'day' | 'desert' | 'night' | 'dusk';
  /** Where and when, in a few words. */
  setting: string;
  /** What the marked targets are called: on the display, when one falls, and when the last one does. */
  goal: { hud: string; one: string; all: string; missed: string; won: string; tip: string };
  /** Whether x and s in this file follow the route, or are plain map positions (s is north). */
  placed: 'route' | 'map';
  length: number; route: { turns: Turn[]; loop?: { from: number; to: number } };
  center?: { x: number; s: number }; waves?: Wave[];
  /** For an intercept: the raids, and how many hits the fleet can take. */
  raids?: Raid[]; fleet?: number;
  /** Extra defences that are only there in the campaign, until the mission named here has been won. */
  guard?: (Spawn & { until: string })[];
  /** Tells versions of the same mission apart as the campaign changes it. */
  variant?: string;
  /** Tankers on top of what the load already gets. */
  moreTankers?: number;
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
  Object.entries(jetsJson).map(([k, j]) => [k, { ...j, loadouts: j.loadouts.map((l) => ({ ...l, stores: strip(l.stores), internal: strip(l.internal) })) }]),
) as unknown as Record<JetId, JetDef>;
export const ENEMIES = enemiesJson as unknown as Record<EnemyKind, EnemyDef>;
export const EXTRAS = extrasJson as unknown as Record<ExtraId, ExtraDef>;
export const MISSIONS = Object.fromEntries([belt, bombers, convoy, depot].map((m) => [m.id, m as unknown as MissionDef])) as Record<string, MissionDef>;
export const AIR_KINDS = new Set<EnemyKind>(['flanker', 'hind', 'backfire', 'bear', 'asm']);
export const isBomber = (k: EnemyKind) => k === 'backfire' || k === 'bear';

/** The meeting points used for a load. With fewer tankers, a raid keeps the ones nearest the target and a defence the ones in the middle. */
export function tankerSpots(m: MissionDef, l: Loadout) {
  const n = Math.min(l.tankers + (m.moreTankers ?? 0), m.tankers.length), step = m.tankers.length / n;
  return Array.from({ length: n }, (_, i) => m.tankers[m.kind !== 'strike' ? Math.floor((i + 0.4) * step) : Math.round((i + 1) * step) - 1]);
}

export const extrasFor = (jet: JetId) => (Object.keys(EXTRAS) as ExtraId[]).filter((k) => EXTRAS[k].fits[jet]);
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
