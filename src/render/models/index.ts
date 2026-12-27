import * as THREE from 'three/webgpu';
import type { EnemyKind } from '../../sim/data.ts';
import { SHIP_SCALE } from '../../sim/deck.ts';
import {
  makeBmp, makeBoat, makeCorvette, makeEwr, makeFlanker, makeFuel, makeHauler, makeBunker, makeHind, makeManpad, makeMrap, makeSamRadar, makeShelter, makeTank, makeTechnical, makeTel, makeTruck, makeZsu, type UnitModel,
  FLANKER_NOZZLES, HIND_EXHAUSTS,
} from './enemies.ts';
import { B52_PODS, BACKFIRE_NOZZLES, BEAR_ENGINES, BLACKJACK_NOZZLES, FULLBACK_NOZZLES, makeAsm, makeB52, makeBackfire, makeBear, makeBlackjack, makeFullback, makeShahed } from './bombers.ts';
import { makeCarrier, makeDestroyer } from './ships.ts';
import { HELIX_EXHAUSTS, makeHelix, makeKirov, makeKuznetsov, makeOscar, makeUdaloy } from './fleet.ts';
import { HULLS } from '../../sim/fleet.ts';

/** Everything is drawn larger than life so it reads from the chase camera. */
export const JET_SCALE = 1.75;
const FACTORY: Record<EnemyKind, [() => UnitModel, number]> = {
  flanker: [() => makeFlanker(), 1.5], hind: [makeHind, 1.5], parked: [() => makeFlanker(true), 1.3],
  samr: [makeSamRadar, 1.6], tel: [makeTel, 1.45], ewr: [makeEwr, 1.7], zsu: [makeZsu, 1.9], manpad: [makeManpad, 1.7],
  tank: [makeTank, 1.75], bmp: [makeBmp, 1.75], technical: [makeTechnical, 1.8], mrap: [makeMrap, 1.75], hauler: [makeHauler, 1.6],
  truck: [makeTruck, 1.7], fuel: [makeFuel, 1.7], shelter: [makeShelter, 1.45], bunker: [makeBunker, 1.35], boat: [makeBoat, 1.35], backfire: [makeBackfire, 1.25], bear: [makeBear, 1.12], fullback: [makeFullback, 1.5], blackjack: [makeBlackjack, 1.1], b52: [makeB52, 1.1], asm: [makeAsm, 1.5], shahed: [makeShahed, 3], carrier: [makeCarrier, SHIP_SCALE], destroyer: [makeDestroyer, 0.85], corvette: [makeCorvette, 1.0],
  kuznetsov: [makeKuznetsov, HULLS.kuznetsov!.scale], kirov: [makeKirov, HULLS.kirov!.scale], udaloy: [makeUdaloy, HULLS.udaloy!.scale], oscar: [makeOscar, HULLS.oscar!.scale], helix: [makeHelix, 1.6],
};

/** Engines of the other aircraft: where they blow out, and how long, wide and bright the flame is. The last one in a list is always the mirror of the first, so damage goes from one side to the other. */
export interface Engines { at: [number, number, number][]; flame?: [number, number, number, number, number, number] }
const POWER: Partial<Record<EnemyKind, Engines>> = {
  flanker: { at: FLANKER_NOZZLES, flame: [13, 1.1, 2.4, 1.0, 0.45, 0.8] }, fullback: { at: FULLBACK_NOZZLES, flame: [12, 1.5, 2.2, 0.95, 0.42, 0.75] },
  backfire: { at: BACKFIRE_NOZZLES, flame: [15, 1.5, 2.2, 0.95, 0.42, 0.75] }, blackjack: { at: BLACKJACK_NOZZLES, flame: [12, 1.5, 2.2, 0.95, 0.42, 0.75] },
  bear: { at: BEAR_ENGINES }, b52: { at: B52_PODS }, hind: { at: HIND_EXHAUSTS }, helix: { at: HELIX_EXHAUSTS },
};
/** The same, in the size it is drawn. */
export const ENGINES = Object.fromEntries(Object.entries(POWER).map(([k, e]) => [k, { ...e, at: e.at.map((p) => p.map((v) => v * FACTORY[k as EnemyKind][1])) }])) as Partial<Record<EnemyKind, Engines>>;

export function makeUnit(kind: EnemyKind): UnitModel {
  const [f, s] = FACTORY[kind], u = f();
  const root = new THREE.Group(); u.root.scale.setScalar(s); root.add(u.root);
  return { root, update: u.update, top: u.top, stop: u.stop };
}
