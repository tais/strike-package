import { JETS, MISSIONS, type JetId, type MissionDef, type Spawn } from './sim/data.ts';
import type { World } from './sim/world.ts';

/**
 * The campaign: four missions on one map, seven days. Every flight takes a day.
 * What you destroy stays destroyed, jets you lose are gone, and each mission you
 * win makes the others easier. Destroying the depot ends the war.
 */
export interface War { day: number; jets: Record<JetId, number>; done: string[]; dead: Record<string, number[]>; over?: 'won' | 'lost' }
export const DAYS = 7, LAST = 'depot-raid', PRIZE_K = 10000;
export const newWar = (): War => ({ day: 1, jets: { f35a: 2, f16c: 2, f15ex: 2, a10c: 2 }, done: [], dead: {} });

/** What a mission does for the rest of the war. */
export const GAIN: Record<string, { before: string; after: string }> = {
  'radar-belt': { before: 'Blinds them: no early warning and half the fighters on every other mission.', after: 'Their radars are down: no early warning, half the fighters.' },
  'bomber-intercept': { before: 'Keeps the carrier close: one more tanker on every other mission, and no enemy ships on the way to the depot.', after: 'The carrier is safe: one more tanker for you, and a clear sea on the way to the depot.' },
  'convoy': { before: 'Gets our artillery within reach of the depot: it takes out two missile sites there.', after: 'Our artillery has silenced two missile sites at the depot.' },
  'depot-raid': { before: 'Ends the war. Every other mission you win first strips away part of its defences.', after: 'The missiles are gone.' },
};
const has = (war: War, id: string) => war.done.includes(id);

/** The mission as it stands today: what is already wrecked, who is missing, and who has been added. */
export function orders(m: MissionDef, war: War): MissionDef {
  const dead = new Set(war.dead[m.id] ?? []), blind = has(war, 'radar-belt') && m.id !== 'radar-belt';
  let spawns: Spawn[] = m.spawns.map((s, n) => ({ ...s, n, wreck: dead.has(n) }));
  spawns.push(...(m.guard ?? []).map((s, i): Spawn => ({ ...s, n: 1000 + i, wreck: dead.has(1000 + i) || has(war, s.until) })).filter((s) => !(s.wreck && s.kind === 'flanker')));
  let odd = 0;
  if (blind) spawns = spawns.filter((s) => !(s.kind === 'flanker' && odd++ % 2 === 0)).map((s) => (s.kind === 'ewr' ? { ...s, wreck: true } : s));
  // A ship that went down is simply not there any more.
  spawns = spawns.filter((s) => !(s.wreck && (s.kind === 'boat' || s.kind === 'corvette'))).sort((a, b) => a.s - b.s);
  return {
    ...m, spawns, variant: `${war.day}:${war.done.length}:${dead.size}`,
    scramble: blind ? [] : m.scramble, interceptors: blind ? m.interceptors.filter((_, i) => i % 2) : m.interceptors,
    raids: blind ? m.raids?.map((r) => ({ ...r, fighters: r.fighters.slice(1) })) : m.raids,
    moreTankers: (m.moreTankers ?? 0) + (has(war, 'bomber-intercept') && m.id !== 'bomber-intercept' ? 1 : 0),
  };
}

export interface Report { lines: string[]; over?: 'won' | 'lost'; prizeK: number }
/** Close the day after a flight. */
export function endDay(war: War, w: World): Report {
  const id = w.mission.id, lines: string[] = [];
  if (w.phase === 'down') { war.jets[w.jetId]--; lines.push(war.jets[w.jetId] ? `One ${w.jet.name} lost. ${war.jets[w.jetId]} left.` : `That was the last ${w.jet.name}.`); }
  const kept = new Set(war.dead[id] ?? []), before = kept.size; for (const n of w.tally.wrecked) kept.add(n); war.dead[id] = [...kept];
  if (w.phase === 'success') { if (!has(war, id)) war.done.push(id); lines.push(GAIN[id].after); }
  else if (kept.size > before) lines.push(`${kept.size - before} ${kept.size - before === 1 ? 'target stays' : 'targets stay'} destroyed for the next try.`);
  war.day++;
  if (w.phase === 'success' && id === LAST) war.over = 'won';
  else if (Object.values(war.jets).every((n) => n <= 0)) { war.over = 'lost'; lines.push('There are no jets left to fly.'); }
  else if (war.day > DAYS) { war.over = 'lost'; lines.push('Their missiles are ready, and we are out of time.'); }
  else { const left = DAYS - war.day + 1; lines.push(left === 1 ? 'One day left.' : `${left} days left.`); }
  return { lines, over: war.over, prizeK: war.over === 'won' ? PRIZE_K : 0 };
}
export const flyable = (war: War | null, id: JetId) => !war || war.jets[id] > 0;
export const campaignMissions = () => ['radar-belt', 'bomber-intercept', 'convoy', 'depot-raid'].map((id) => MISSIONS[id]);
export const firstJet = (war: War) => (Object.keys(JETS) as JetId[]).find((j) => war.jets[j] > 0) ?? 'f35a';
