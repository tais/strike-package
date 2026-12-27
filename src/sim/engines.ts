/** What damage does to the engines. `first` and `second` are how thick each of them smokes, from 0 to 1. */
export interface Wear { first: number; second: number; /** The first one has stopped. */ out: boolean; /** The only one runs, but badly. */ rough: boolean }
const FINE: Wear = { first: 0, second: 0, out: false, rough: false };

/**
 * How many of the afterburners still light, as a share. An engine loses its own once it is below half its health: with two of them
 * the first goes under 75% of the hull and the other under 25%, and an only engine loses it under 50%.
 */
export function reheat(left: number, n: number) { return n < 2 ? (left < 0.5 ? 0 : 1) : left < 0.25 ? 0 : left < 0.75 ? 0.5 : 1; }

/**
 * `left` is the share of the hull that is left, `n` the number of engines.
 * With two or more, one smokes under 75% and stops under 50%, and one on the other side smokes too under 25%.
 * An only engine keeps running, or there would be nothing left to fly. It smokes worse at every step.
 */
export function wear(left: number, n: number): Wear {
  if (left >= 0.75) return FINE;
  if (n < 2) return { first: left < 0.25 ? 1 : left < 0.5 ? 0.62 : 0.28, second: 0, out: false, rough: left < 0.25 };
  return { first: left < 0.5 ? 1 : 0.42, second: left < 0.25 ? 0.62 : 0, out: left < 0.5, rough: false };
}
