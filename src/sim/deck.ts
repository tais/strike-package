import type { Entity } from './world.ts';

/** How much larger than life the carrier is drawn, so a jet fits its catapult. */
export const SHIP_SCALE = 1.25;
/** Length of the ship in its own metres; its middle is where the ship is. */
export const SHIP_LENGTH = 332;
/** Height of the flight deck over the water, and of a jet's middle over its wheels. */
export const DECK_Y = 19.06 * SHIP_SCALE, WHEELS = 4;
/** The angled deck points this far to port. */
export const ANGLE = 0.157;
/** The port bow catapult, x to starboard and z back from the bow: where the shuttle starts and where it stops. */
export const CAT = { x0: -6, z0: 96, x1: -7, z1: 6 };
/** Distances along the landing area from its near end: the four wires. */
export const WIRES = [42, 54, 66, 78];
/** Where the glide path meets the deck, and how steep it is. */
const AIM = 60, SLOPE = 0.068;
/** The nose wheel sits this far ahead of the jet's middle. */
export const NOSE = 9.3;

/** A spot on the landing area, in the ship's metres. */
export const landing = (a: number, side: number): [number, number] => [8 - Math.sin(ANGLE) * a + Math.cos(ANGLE) * side, 322 - Math.cos(ANGLE) * a - Math.sin(ANGLE) * side];

/** From the ship's metres to the axes the ship is in. */
export function onShip(e: { x: number; z: number; heading: number }, x: number, z: number): [number, number] {
  const X = x * SHIP_SCALE, Z = (z - SHIP_LENGTH / 2) * SHIP_SCALE, c = Math.cos(e.heading), q = Math.sin(e.heading);
  return [e.x + X * c - Z * q, e.z + X * q + Z * c];
}

/**
 * Work on the carrier. Taking off: held on the catapult, thrown down it, then climbing away.
 * Landing: down the glide path, then either stopped by a wire or around the ship and home.
 */
export interface Deck {
  state: 'hold' | 'stroke' | 'away' | 'approach' | 'trap' | 'around'; ship: Entity; t: number;
  /** Metres down the catapult or left to the wires, and the speed over the deck. */
  run: number; speed: number;
  /** How far the jet is right of the glide path and above it, and how fast that changes. */
  dx: number; dy: number; vx: number; vy: number;
}

/** The glide path at `left` metres from the wires: where it is, how high, and which way it runs. */
export function glide(e: { x: number; z: number; heading: number }, left: number) {
  const [x, z] = onShip(e, ...landing(AIM, 0)), h = e.heading - ANGLE;
  return { x: x - Math.sin(h) * left, z: z + Math.cos(h) * left, y: DECK_Y + WHEELS + Math.max(0, left) * SLOPE, h };
}
/** Near enough to the middle of the glide path for the hook to catch a wire. */
export const ON_PATH = { x: 10, y: 8 };
/** Which wire a jet this far above or below the path would catch. */
export const wireFor = (dy: number) => (dy < -3.4 ? 1 : dy < -1.3 ? 2 : dy < 1.9 ? 3 : 4);
