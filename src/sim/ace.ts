import type { Level, MissionDef, Spawn } from './data.ts';

/** What the two hardest levels change. `quick` is how long crews and pilots need to react, `guard` which of the spare defences come out. */
const HARD = {
  veteran: { quick: 0.82, fighters: 1, guard: (until: string) => until === 'radar-belt', sooner: 0.95, tanks: ['tank'], swarm: 3, every: 2 },
  ace: { quick: 0.6, fighters: 2, guard: () => true, sooner: 0.9, tanks: ['tank', 'technical'], swarm: 6, every: 1 },
};
/**
 * Veteran and Ace: more fighters, more missile sites and quicker crews. Training and Combat fly the level as it is written.
 * Not a crowd: that is what arcade mode is for, and it can go on top. In the campaign `guard` waits for `orders()`, which knows what has been won.
 */
export function harder(m: MissionDef, level: Level, war = false): MissionDef {
  if (level !== 'veteran' && level !== 'ace') return m;
  const H = HARD[level];
  return {
    ...m, variant: level, quick: H.quick, moreFighters: H.fighters,
    // At the end of the list, so the numbers the campaign remembers stay the same.
    spawns: war ? m.spawns : [...m.spawns, ...(m.guard ?? []).filter((s) => H.guard(s.until)).map(({ until: _, ...s }): Spawn => s)],
    launches: m.launches && { first: m.launches.first * H.sooner, every: m.launches.every * H.sooner }, flights: m.flights && { every: m.flights.every * H.quick, most: m.flights.most + (H.every === 1 ? 1 : 0) },
    waves: m.waves?.map((w) => ({ ...w, at: Math.round(w.at * H.sooner), units: w.units.map((u) => (H.tanks.includes(u.kind) ? { ...u, n: u.n + 1, more: 1 } : u)) })),
    attacks: m.attacks?.map((a, i) => (i % H.every ? a : { ...a, fighters: [...a.fighters, { x: i % 4 < 2 ? 1 : -1, alt: 116 }] })),
    raids: m.raids?.map((r, i) => ({ ...r, launch: r.launch * H.sooner, swarm: r.swarm && r.swarm + H.swarm, fighters: i && !(i % H.every) ? [...r.fighters, { x: i % 4 < 2 ? 140 : -140, alt: 114 }] : r.fighters })),
  };
}
