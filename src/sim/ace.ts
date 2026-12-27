import type { MissionDef, Spawn } from './data.ts';

/**
 * Ace: the hardest way to fly a level. More fighters, every missile site they can spare, and quicker crews.
 * Not a crowd: that is what arcade mode is for. In the campaign `guard` waits for `orders()`, which knows what has been won.
 */
export const ace = (m: MissionDef, war = false): MissionDef => ({
  ...m, variant: 'ace', quick: 0.7, moreFighters: 2,
  // At the end of the list, so the numbers the campaign remembers stay the same.
  spawns: war ? m.spawns : [...m.spawns, ...(m.guard ?? []).map(({ until: _, ...s }): Spawn => s)],
  waves: m.waves?.map((w) => ({ ...w, at: Math.round(w.at * 0.9), units: w.units.map((u) => ({ ...u, n: u.n + (u.kind === 'tank' || u.kind === 'technical' ? 1 : 0) })) })),
  attacks: m.attacks?.map((a, i) => ({ ...a, fighters: [...a.fighters, { x: i % 2 ? 1 : -1, alt: 116 }] })),
  raids: m.raids?.map((r, i) => ({ ...r, launch: r.launch * 0.9, swarm: r.swarm && r.swarm + 6, fighters: i ? [...r.fighters, { x: i % 2 ? 140 : -140, alt: 114 }] : r.fighters })),
});
