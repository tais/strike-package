import { EXTRAS, JETS, ownKey, type ExtraId, type JetId, type Mix } from './sim/data.ts';

/** The part of the saved game the briefing reads, and the hangar changes. Only the campaign has a budget: everywhere else every jet and extra is free. */
export interface Hangar { loads: Partial<Record<JetId, string>>; mixes?: Record<string, Mix>;
  /** Ticked on each jet outside the campaign. */
  free: Partial<Record<JetId, ExtraId[]>>;
  budgetK: number;
  /** Jets unlocked in the campaign, for good. */
  jets: JetId[];
  /** Ticked in the campaign. Trying it costs nothing: the money goes at takeoff. */
  fitted: Partial<Record<JetId, ExtraId[]>>;
  /** Extras paid for, by `ownKey`. */
  owned: string[] }

/** The extras on this jet, whatever an older save says. */
export const ticked = (s: Hangar, jet: JetId, war: boolean) => ((war ? s.fitted : s.free)[jet] ?? []).filter((k) => EXTRAS[k]?.fits[jet]);
export const paid = (s: Hangar, k: ExtraId, jet: JetId) => s.owned.includes(ownKey(k, jet));
/** What still has to be paid to take off in this jet, and how much of that is missing. */
export function bill(s: Hangar, jet: JetId) {
  const own = s.jets.includes(jet) ? 0 : JETS[jet].priceK, extras = ticked(s, jet, true).reduce((a, k) => a + (paid(s, k, jet) ? 0 : EXTRAS[k].priceK), 0);
  return { jet: own, extras, short: Math.max(0, own + extras - s.budgetK) };
}
/** Takeoff: pay for whatever is new. Says no when the money isn't there. */
export function pay(s: Hangar, jet: JetId) {
  const b = bill(s, jet); if (b.short) return false;
  s.budgetK -= b.jet + b.extras; if (!s.jets.includes(jet)) s.jets.push(jet);
  for (const k of ticked(s, jet, true)) if (!paid(s, k, jet)) s.owned.push(ownKey(k, jet));
  return true;
}
export function tick(s: Hangar, jet: JetId, k: ExtraId, war: boolean) {
  const list = ticked(s, jet, war); (war ? s.fitted : s.free)[jet] = list.includes(k) ? list.filter((q) => q !== k) : [...list, k];
  if (war) handBack(s);
}
const worth = (key: string) => EXTRAS[key.split(':')[0] as ExtraId]?.priceK ?? 0;
/** What no jet carries any more goes back for the full price. A shared pod stays as long as one jet has it ticked. */
export function handBack(s: Hangar) {
  const used = new Set((Object.keys(s.fitted) as JetId[]).flatMap((j) => ticked(s, j, true).map((k) => ownKey(k, j))));
  s.owned = s.owned.filter((key) => { if (used.has(key)) return true; s.budgetK += worth(key); return false; });
}
/** Whether this jet can be flown today or bought today, if need be by handing in every extra. */
export const inReach = (s: Hangar, jet: JetId) => s.jets.includes(jet) || JETS[jet].priceK <= s.budgetK + s.owned.reduce((a, k) => a + worth(k), 0);
