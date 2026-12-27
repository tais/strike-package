import { JETS, MISSIONS, type JetId, type Level, type MissionDef, type Spawn } from './sim/data.ts';
import { harder } from './sim/ace.ts';
import { HULLS } from './sim/fleet.ts';
import type { World } from './sim/world.ts';

/**
 * The campaign: six missions on one map, seven days. Every flight takes a day.
 * What you destroy stays destroyed, jets you lose are gone, and each mission you
 * win makes the others easier. Destroying the depot ends the war.
 * A mission you have won can be flown again for money. That takes no day and changes nothing in the war.
 */
export interface War { day: number; jets: Record<JetId, number>; done: string[]; dead: Record<string, number[]>; over?: 'won' | 'lost';
  /** The hardest level each mission was won at, as its place in `ORDER`. */
  beat?: Record<string, number> }
export const DAYS = 7, LAST = 'depot-raid', PRIZE_K = 10000;
/** The jet everyone starts the campaign with, and the money. The rest has to be earned. */
export const BASIC: JetId = 'f16v', START_K = 5000;
/** Airframes of each type for one war. There are more of the first, because it may be all you have. */
const EACH = 2, FIRST = 3;
export const newWar = (): War => ({ day: 1, jets: Object.fromEntries(Object.keys(JETS).map((id) => [id, id === BASIC ? FIRST : EACH])) as War['jets'], done: [], dead: {} });

export type { Level };
export const ORDER: Level[] = ['training', 'combat', 'veteran', 'ace'];
/** How hard hits land, and how well the campaign pays. */
export const LEVELS: Record<Level, { name: string; damage: number; pay: number }> = { training: { name: 'Training', damage: 0.25, pay: 1 }, combat: { name: 'Combat', damage: 1, pay: 1.5 }, veteran: { name: 'Veteran', damage: 1, pay: 2 }, ace: { name: 'Ace', damage: 1.25, pay: 2.5 } };
/** Won before: flying it again is for money only. */
export const again = (war: War, id: string) => war.done.includes(id);
/** Already won at this level or a harder one. */
export const stale = (war: War, id: string, level: Level) => (war.beat?.[id] ?? -1) >= ORDER.indexOf(level);
export const rate = (war: War, id: string, level: Level) => LEVELS[level].pay * (stale(war, id, level) ? 0.5 : 1);

/** What a mission does for the rest of the war. */
export const GAIN: Record<string, { before: string; after: string }> = {
  'radar-belt': { before: 'Blinds them: no early warning and half the fighters on every other mission.', after: 'Their radars are down: no early warning, half the fighters.' },
  'bomber-intercept': { before: 'Keeps the carrier close: one more tanker on every other mission.', after: 'The carrier is safe: one more tanker for you.' },
  'fleet-attack': { before: 'Clears the sea: no enemy ships on the way to the depot.', after: 'Their fleet is gone: a clear sea on the way to the depot.' },
  'convoy': { before: 'Gets our artillery within reach of the depot: it takes out two missile sites there.', after: 'Our artillery has silenced two missile sites at the depot.' },
  'b52-escort': { before: 'Flattens their airfield: no fighters and no attack helicopters on the way to the depot.', after: 'Their airfield is gone: no fighters or helicopters on the way to the depot.' },
  'depot-raid': { before: 'Ends the war. Every other mission you win first strips away part of its defences.', after: 'The missiles are gone.' },
};
const has = again;

/** The mission as it will be flown, at this level and on this day of the war, if there is one. */
export function sortie(m: MissionDef, war: War | null, level: Level): MissionDef {
  const live = war && !again(war, m.id), n = harder(m, level, !!live); return live ? orders(n, war) : n;
}
/** The mission as it stands today: what is already wrecked, who is missing, and who has been added. */
export function orders(m: MissionDef, war: War): MissionDef {
  const dead = new Set(war.dead[m.id] ?? []), blind = has(war, 'radar-belt') && m.id !== 'radar-belt';
  let spawns: Spawn[] = m.spawns.map((s, n) => ({ ...s, n, wreck: dead.has(n) }));
  spawns.push(...(m.guard ?? []).map((s, i): Spawn => ({ ...s, n: 1000 + i, wreck: dead.has(1000 + i) || has(war, s.until) })).filter((s) => !(s.wreck && s.kind === 'flanker')));
  // With their airfield gone, nothing takes off to defend the depot.
  const empty = m.id === LAST && has(war, 'b52-escort'); if (empty) spawns = spawns.filter((s) => s.kind !== 'flanker' && s.kind !== 'hind');
  let odd = 0;
  if (blind) spawns = spawns.filter((s) => !(s.kind === 'flanker' && odd++ % 2 === 0)).map((s) => (s.kind === 'ewr' ? { ...s, wreck: true } : s));
  // A ship that went down is simply not there any more.
  spawns = spawns.filter((s) => !(s.wreck && (s.kind === 'boat' || s.kind === 'corvette' || HULLS[s.kind]))).sort((a, b) => a.s - b.s);
  return {
    ...m, spawns, variant: `${m.variant ?? ''}${war.day}:${war.done.length}:${dead.size}`,
    scramble: blind || empty ? [] : m.scramble, moreFighters: empty ? 0 : m.moreFighters, interceptors: empty ? [] : blind ? m.interceptors.filter((_, i) => i % 2) : m.interceptors,
    raids: blind ? m.raids?.map((r) => ({ ...r, fighters: r.fighters.slice(1) })) : m.raids,
    flights: blind && m.flights ? { ...m.flights, most: Math.ceil(m.flights.most / 2) } : m.flights,
    attacks: blind ? m.attacks?.map((a) => ({ ...a, fighters: a.fighters.slice(0, Math.ceil(a.fighters.length / 2)) })) : m.attacks,
    moreTankers: (m.moreTankers ?? 0) + (has(war, 'bomber-intercept') && m.id !== 'bomber-intercept' ? 1 : 0),
  };
}

export interface Report { lines: string[]; over?: 'won' | 'lost'; prizeK: number; /** The mission had been won before, so no day went by. */ extra?: boolean }
/** Close the day after a flight. `ready` says which jets are unlocked, or could be with the money there is now. */
export function endDay(war: War, w: World, level: Level, ready: (id: JetId) => boolean): Report {
  const id = w.mission.id, lines: string[] = [], extra = again(war, id);
  if (w.phase === 'down') { war.jets[w.jetId]--; lines.push(war.jets[w.jetId] ? `One ${w.jet.name} lost. ${war.jets[w.jetId]} left.` : `That was the last ${w.jet.name}.`); }
  const none = () => (Object.keys(war.jets) as JetId[]).every((j) => war.jets[j] <= 0 || !ready(j));
  if (w.phase === 'success') (war.beat ??= {})[id] = Math.max(war.beat[id] ?? -1, ORDER.indexOf(level));
  if (extra) { if (none()) { war.over = 'lost'; lines.push('There are no jets left to fly.'); } return { lines, over: war.over, prizeK: 0, extra }; }
  const kept = new Set(war.dead[id] ?? []), before = kept.size; for (const n of w.tally.wrecked) kept.add(n); war.dead[id] = [...kept];
  if (w.phase === 'success') { if (!has(war, id)) war.done.push(id); lines.push(GAIN[id].after); }
  else if (kept.size > before) lines.push(`${kept.size - before} ${kept.size - before === 1 ? 'target stays' : 'targets stay'} destroyed for the next try.`);
  war.day++;
  if (w.phase === 'success' && id === LAST) war.over = 'won';
  else if (none()) { war.over = 'lost'; lines.push('There are no jets left to fly.'); }
  else if (war.day > DAYS) { war.over = 'lost'; lines.push('Their missiles are ready, and we are out of time.'); }
  else { const left = DAYS - war.day + 1; lines.push(left === 1 ? 'One day left.' : `${left} days left.`); }
  return { lines, over: war.over, prizeK: war.over === 'won' ? PRIZE_K : 0 };
}
export const flyable = (war: War | null, id: JetId) => !war || war.jets[id] > 0;
export const campaignMissions = () => ['radar-belt', 'bomber-intercept', 'convoy', 'fleet-attack', 'b52-escort', 'depot-raid'].map((id) => MISSIONS[id]);
export const firstJet = (war: War, mine: JetId[]) => mine.find((j) => war.jets[j] > 0) ?? (Object.keys(JETS) as JetId[]).find((j) => war.jets[j] > 0) ?? BASIC;
