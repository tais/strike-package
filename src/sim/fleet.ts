import type { EnemyKind } from './data.ts';

/** What stands on an enemy ship: a fast close-in gun, a big gun that fires shells that burst in the air, or tubes that throw missiles straight up. */
export interface Mount { kind: 'gun' | 'flak' | 'sam'; x: number; y: number; z: number }
/** An enemy ship in its own metres: x to starboard, y over the water, z back from the bow. Shared by the rules and the models. */
export interface Hull {
  length: number; beam: number;
  /** Height of the deck, and how much larger than life it is drawn. */
  deck: number; scale: number;
  mounts: Mount[];
  /** The superstructure, which a low jet has to climb over: from bow to stern, from port to starboard, and its height. */
  tower: [z0: number, z1: number, x0: number, x1: number, y: number];
}
/** Seconds a ship takes to go down: long enough to see it again on the next pass. */
export const SINKING = 170;
export const HULLS: Partial<Record<EnemyKind, Hull>> = {
  // Admiral Kuznetsov.
  kuznetsov: { length: 306, beam: 62, deck: 17, scale: 1.15, tower: [118, 196, 10, 36, 48], mounts: [
    { kind: 'gun', x: -39, y: 17, z: 112 }, { kind: 'gun', x: 29, y: 17, z: 108 }, { kind: 'gun', x: -36, y: 17, z: 262 }, { kind: 'gun', x: 24, y: 17, z: 262 },
    { kind: 'sam', x: -40, y: 17, z: 140 }, { kind: 'sam', x: 29, y: 17, z: 132 }, { kind: 'sam', x: -39, y: 17, z: 236 },
  ] },
  // Pyotr Velikiy, a Kirov class battlecruiser.
  kirov: { length: 252, beam: 28, deck: 10, scale: 1.15, tower: [84, 198, -14, 14, 42], mounts: [
    { kind: 'sam', x: -3, y: 11, z: 54 }, { kind: 'sam', x: 3, y: 11, z: 66 }, { kind: 'flak', x: 0, y: 17.5, z: 205 },
    { kind: 'gun', x: -10.4, y: 14.5, z: 98 }, { kind: 'gun', x: 10.4, y: 14.5, z: 98 }, { kind: 'gun', x: -8.6, y: 17.5, z: 186 }, { kind: 'gun', x: 8.6, y: 17.5, z: 186 },
  ] },
  // Udaloy class destroyer.
  udaloy: { length: 163, beam: 19, deck: 7, scale: 1.2, tower: [40, 130, -10, 10, 33], mounts: [
    { kind: 'flak', x: 0, y: 11, z: 27 }, { kind: 'flak', x: 0, y: 13.4, z: 37 }, { kind: 'sam', x: 0, y: 10, z: 16 }, { kind: 'sam', x: 0, y: 12.6, z: 92 },
    { kind: 'gun', x: -7.6, y: 13.6, z: 77 }, { kind: 'gun', x: 7.6, y: 13.6, z: 77 },
  ] },
  // Oscar II class missile submarine. Its crew has nothing but shoulder missiles, fired from the top of the sail.
  oscar: { length: 154, beam: 18, deck: 6, scale: 1.2, tower: [32, 66, -6, 6, 17], mounts: [{ kind: 'sam', x: 0, y: 16, z: 44 }] },
};

/** How high a ship reaches over the water at this spot, in the size it is drawn; 0 beside it. */
export function roofOf(e: { kind: EnemyKind; x: number; z: number; heading: number }, x: number, z: number) {
  const h = HULLS[e.kind]!, [a, b] = alongside(e, x, z), X = a / h.scale, Z = b / h.scale + h.length / 2, t = h.tower; if (Z < -6 || Z > h.length + 6 || Math.abs(X) > h.beam / 2 + 6) return 0;
  return (Z > t[0] - 8 && Z < t[1] + 8 && X > t[2] - 8 && X < t[3] + 8 ? t[4] : h.deck) * h.scale;
}
/** From a ship's own metres to the axes the ship is in. */
export function aboard(e: { kind: EnemyKind; x: number; z: number; heading: number }, x: number, z: number): [number, number] {
  const h = HULLS[e.kind]!, X = x * h.scale, Z = (z - h.length / 2) * h.scale, c = Math.cos(e.heading), q = Math.sin(e.heading);
  return [e.x + X * c - Z * q, e.z + X * q + Z * c];
}
/** The reverse: how far to starboard and how far back from the middle something is, in the size the ship is drawn. */
export function alongside(e: { x: number; z: number; heading: number }, x: number, z: number): [number, number] {
  const dx = x - e.x, dz = z - e.z, c = Math.cos(e.heading), q = Math.sin(e.heading);
  return [dx * c + dz * q, dz * c - dx * q];
}
/** The ski jump of the carrier: how much higher its deck is, this far back from the bow. */
export const rampY = (z: number) => 6.4 * Math.max(0, (62 - z) / 62) ** 1.9;
