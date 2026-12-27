import * as THREE from 'three/webgpu';
import type { EnemyKind } from '../../sim/data.ts';
import { SHIP_SCALE } from '../../sim/deck.ts';
import {
  makeBmp, makeBoat, makeCorvette, makeEwr, makeFlanker, makeFuel, makeHauler, makeBunker, makeHind, makeManpad, makeMrap, makeSamRadar, makeShelter, makeTank, makeTechnical, makeTel, makeTruck, makeZsu, type UnitModel,
} from './enemies.ts';
import { makeAsm, makeB52, makeBackfire, makeBear, makeBlackjack, makeFullback, makeShahed } from './bombers.ts';
import { makeCarrier, makeDestroyer } from './ships.ts';

/** Everything is drawn larger than life so it reads from the chase camera. */
export const JET_SCALE = 1.75;
const FACTORY: Record<EnemyKind, [() => UnitModel, number]> = {
  flanker: [() => makeFlanker(), 1.5], hind: [makeHind, 1.5], parked: [() => makeFlanker(true), 1.3],
  samr: [makeSamRadar, 1.6], tel: [makeTel, 1.45], ewr: [makeEwr, 1.7], zsu: [makeZsu, 1.9], manpad: [makeManpad, 1.7],
  tank: [makeTank, 1.75], bmp: [makeBmp, 1.75], technical: [makeTechnical, 1.8], mrap: [makeMrap, 1.75], hauler: [makeHauler, 1.6],
  truck: [makeTruck, 1.7], fuel: [makeFuel, 1.7], shelter: [makeShelter, 1.45], bunker: [makeBunker, 1.35], boat: [makeBoat, 1.35], backfire: [makeBackfire, 1.25], bear: [makeBear, 1.12], fullback: [makeFullback, 1.5], blackjack: [makeBlackjack, 1.1], b52: [makeB52, 1.1], asm: [makeAsm, 1.5], shahed: [makeShahed, 3], carrier: [makeCarrier, SHIP_SCALE], destroyer: [makeDestroyer, 0.85], corvette: [makeCorvette, 1.0],
};

export function makeUnit(kind: EnemyKind): UnitModel {
  const [f, s] = FACTORY[kind], u = f();
  const root = new THREE.Group(); u.root.scale.setScalar(s); root.add(u.root);
  return { root, update: u.update, top: u.top };
}
