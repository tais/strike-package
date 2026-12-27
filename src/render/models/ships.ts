import * as THREE from 'three/webgpu';
import { box, canvasTexture, cyl, loft, merge, outward, rod, slab, weather, type UvFrame } from './kit.ts';
import { makeParkedHornet } from './jets.ts';
import type { UnitModel } from './enemies.ts';
import { SHIP_LENGTH as L, landing } from '../../sim/deck.ts';

const cache = new Map<string, any>();
const once = <T>(k: string, f: () => T): T => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) as T; };
const std = (o: THREE.MeshStandardNodeMaterialParameters) => new THREE.MeshStandardNodeMaterial(o);
const grey = () => once('grey', () => std({ map: canvasTexture(512, 512, (c) => { c.fillStyle = '#7d868b'; c.fillRect(0, 0, 512, 512); weather(c, 512, 512, 2, 7); }), roughness: 0.7, metalness: 0.1 }));
const dark = () => once('dark', () => std({ color: 0x1b1f21, roughness: 0.7 }));
const line = () => once('line', () => std({ color: 0x9da3a2, roughness: 0.9 }));
const lamp = () => once('lamp', () => new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3.4, 2.5, 1.4) }));
function assemble(parts: [THREE.BufferGeometry, THREE.Material][]) { const g = new THREE.Group(); for (const [geo, mat] of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); } return g; }
const pole = (r: number, h: number, x: number, y: number, z: number) => { const c = cyl(r * 0.5, r, h, 8); c.translate(x, y + h / 2, z); return c; };

/** Outline of the flight deck in metres: x to starboard, z back from the bow. The left side carries the angled deck. */
const DECK: [number, number][] = [[-13, 0], [13, 0], [21, 14], [22, 60], [33, 84], [37, 100], [37, 232], [30, 250], [29, 318], [20, 332], [-20, 332], [-29, 326], [-33, 250], [-41, 210], [-41, 132], [-33, 104], [-21, 74], [-20, 20]];

function deckTexture() {
  return canvasTexture(1024, 2048, (c) => {
    const X = (x: number) => 512 + x * 11.6, Z = (z: number) => 24 + z * 6; c.fillStyle = '#3d4144'; c.fillRect(0, 0, 1024, 2048); weather(c, 1024, 2048, 3, 19);
    const line = (p: number[][], w: number, col: string, dash: number[] = []) => { c.strokeStyle = col; c.lineWidth = w; c.setLineDash(dash); c.beginPath(); p.forEach(([x, z], i) => (i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z)))); c.stroke(); c.setLineDash([]); };
    // Rubber on the landing area, then its edges and centre line, nine degrees to port.
    const at = landing;
    line([at(30, 0), at(130, 0)], 100, 'rgba(18,18,18,0.35)'); for (const s of [-13, 13]) line([at(4, s), at(232, s)], 7, 'rgba(228,228,220,0.9)'); line([at(6, 0), at(236, 0)], 6, 'rgba(222,190,70,0.9)', [34, 22]); line([at(4, -13), at(4, 13)], 7, 'rgba(228,228,220,0.9)');
    for (const a of [42, 54, 66, 78]) line([at(a, -15), at(a, 15)], 3, 'rgba(12,12,12,0.9)');
    // Four catapults with their blast deflectors.
    for (const [x0, z0, x1, z1] of [[9, 96, 7, 6], [-6, 96, -7, 6], [-24, 208, -33, 116], [-14, 214, -26, 118]]) { line([[x0, z0], [x1, z1]], 9, 'rgba(20,21,22,0.95)'); line([[x0, z0], [x1, z1]], 2.4, 'rgba(150,154,156,0.9)'); line([[x0 - 6, z0 + 23], [x0 + 6, z0 + 23]], 12, 'rgba(94,98,100,0.95)'); }
    // Four lifts.
    c.strokeStyle = 'rgba(200,204,200,0.65)'; c.lineWidth = 3; for (const [x, z] of [[22, 92], [22, 128], [22, 246], [-40, 246]]) c.strokeRect(X(x), Z(z), 15 * 11.6, 24 * 6);
    line([[17, 100], [17, 250]], 4, 'rgba(180,60,50,0.8)', [16, 12]);
  });
}

/** A Nimitz class carrier with part of its air group on deck. */
export function makeCarrier(): UnitModel {
  const g = once('carrier', () => {
    const f: UvFrame = { length: L, halfWidth: 40 };
    const hull = outward(loft([{ X: 6, w: 0.6, y: 12, top: 4, bot: 14, nt: 5, nb: 1.5 }, { X: 34, w: 9, y: 12, top: 4, bot: 16, nt: 8, nb: 1.6 }, { X: 90, w: 18, y: 11, top: 5, bot: 16, nt: 9, nb: 2.4 }, { X: 250, w: 20, y: 11, top: 5, bot: 16, nt: 9, nb: 3 }, { X: 322, w: 17, y: 11, top: 5, bot: 13, nt: 9, nb: 3 }], f, 26));
    const shape = new THREE.Shape(DECK.map(([x, z]) => new THREE.Vector2(x, -z))), slab = new THREE.ExtrudeGeometry(shape, { depth: 3.4, bevelEnabled: false }); slab.rotateX(-Math.PI / 2); slab.translate(0, 15.6, 0);
    const top = new THREE.ShapeGeometry(shape); top.rotateX(-Math.PI / 2); top.translate(0, 19.06, 0);
    const p = top.getAttribute('position'), uv = top.getAttribute('uv'); for (let i = 0; i < p.count; i++) uv.setXY(i, (512 + p.getX(i) * 11.6) / 1024, 1 - (24 + p.getZ(i) * 6) / 2048);
    const island = [box(8.6, 10, 30, 32, 24, 186), box(9.6, 4.4, 24, 32, 31, 184), box(8.2, 3.6, 17, 32, 35, 182), box(5.4, 3, 9, 32.4, 38, 181), pole(1.4, 17, 32.5, 38, 184), pole(0.9, 13, 32, 24, 206), box(9.5, 0.4, 0.5, 32.5, 49, 184), box(6.2, 0.4, 0.5, 32.5, 52, 184), box(5.4, 3.6, 0.7, 32.2, 38, 206)];
    const dome = new THREE.SphereGeometry(2.1, 16, 12); dome.translate(32.5, 43, 189.5);
    const glassy = [box(9.9, 1.3, 24.2, 32, 32.1, 184), box(8.5, 1.1, 17.2, 32, 35.6, 182)], sponson = [box(5, 3.2, 22, -30, 14, 292), box(5, 3.2, 20, 27, 14, 300), box(4, 3, 20, 20, 14.2, 46), box(4, 3, 18, -20, 14.2, 50)];
    const lights: THREE.BufferGeometry[] = []; for (let a = 4; a < 236; a += 15) for (const s of a < 196 ? [-14, 14] : [14]) { const [x, z] = landing(a, s); lights.push(box(0.55, 0.3, 0.55, x, 19.3, z)); }
    for (let i = 0; i < 9; i++) lights.push(box(0.12, 0.6, 1.0, 27.55, 24 + (i % 3) * 2.6, 176 + i * 2.6));
    return { h: merge([hull, slab, ...island, dome, ...sponson], L / 2), d: merge(glassy, L / 2), t: merge([top], L / 2), l: merge(lights, L / 2), j: (() => { const b = box(11, 0.35, 5.2, 0, 0, 0); b.rotateX(0.95); b.translate(-6, 21.1, 119); return merge([b], L / 2); })(), m: std({ map: deckTexture(), roughness: 0.93 }) };
  });
  const root = assemble([[g.h, grey()], [g.d, dark()], [g.t, g.m]]), l = new THREE.Mesh(g.l, lamp()); root.add(l);
  // The plate that stands up behind a jet on the catapult.
  const shield = new THREE.Mesh(g.j, grey()); shield.name = 'shield'; shield.castShadow = true; shield.visible = false; root.add(shield);
  // Jets parked along the bow and behind the island, noses toward the middle.
  for (const [x, z, r] of [[16, 22, 2.5], [17, 38, 2.5], [17.5, 54, 2.5], [30, 262, 2.1], [29, 280, 2.1], [27, 298, 2.1], [-33, 262, -2.4], [-31, 280, -2.4]]) { const j = makeParkedHornet(); j.position.set(x, 19.06 + 2.3 * 1.3, z - L / 2); j.scale.setScalar(1.3); j.rotation.y = r; root.add(j); }
  return { root };
}

/** Arleigh Burke class destroyer: sharp raked bow, a solid block of a bridge with flat radar faces, two funnels. */
export function makeDestroyer(): UnitModel {
  const g = once('destroyer', () => {
    const l = 155, f: UvFrame = { length: l, halfWidth: 12 };
    const hull = outward(loft([{ X: 0, w: 0.3, y: 9.4, top: 0.4, bot: 6, nt: 6, nb: 1.5 }, { X: 20, w: 5.2, y: 8.2, top: 0.3, bot: 10, nt: 8, nb: 1.7 }, { X: 55, w: 9.6, y: 6.8, top: 0.3, bot: 10, nt: 9, nb: 2.2 }, { X: 118, w: 9.8, y: 5.6, top: 0.3, bot: 9, nt: 9, nb: 2.8 }, { X: 155, w: 8, y: 5.4, top: 0.3, bot: 8, nt: 9, nb: 2.8 }], f, 26));
    // An eight-sided bridge with a flat radar face on each corner, and a long deckhouse whose sides lean in.
    const block = new THREE.CylinderGeometry(6.6, 8.8, 11, 8, 1); block.rotateY(Math.PI / 8); block.scale(1, 1, 1.25); block.translate(0, 12.4, 50);
    const funnel = (z: number) => slab([[z - 5, 11.5], [z - 3.4, 17.4], [z + 3.2, 17.4], [z + 4.6, 11.5]], 3.7, 0, 0.055, 11.5), gun = slab([[19.4, 8.2], [19.8, 10.6], [21, 11.3], [23.6, 11.2], [24.2, 8.2]], 1.6, 0, 0.12, 8.6);
    const mast = [rod([0, 17, 58], [0, 35, 63.5], 0.75), ...[-1, 1].map((s) => rod([s * 2.6, 17, 62], [0, 29, 62], 0.45)), box(10, 0.35, 0.5, 0, 26.6, 61), box(7, 0.3, 0.45, 0, 30.4, 62.2), box(1.6, 0.9, 1.6, 0, 23.4, 60), rod([0, 35, 63.5], [0, 38.5, 63.8], 0.2)];
    const ciws = [[40.6, 9.2], [103, 15.6]].flatMap(([z, y]) => [cyl(0.95, 1.2, 1.6, 12).translate(0, y, z), cyl(0.5, 0.75, 2.2, 12).translate(0, y + 1.8, z)]), dish = (y: number, z: number) => { const d = cyl(1.25, 0.4, 0.6, 16); d.rotateX(-Math.PI / 2); d.translate(0, y, z); return d; };
    return {
      h: merge([hull, block, slab([[56, 6.4], [56, 12.4], [101, 11.6], [101, 5.6]], 8.2, 0, 0.03, 6.4), slab([[56, 12], [57, 16.6], [63.5, 16.6], [65, 12]], 4.6, 0, 0.05, 12), funnel(72), funnel(93), slab([[101, 5.6], [101, 14.4], [113.5, 14.4], [115.5, 5.6]], 8.6, 0, 0.03, 6), ...mast, gun, ...ciws, dish(18.8, 55.5), dish(16.2, 98.4), dish(16.4, 108), box(3, 1.4, 3, 0, 18.4, 56.5), ...[-1, 1].map((s) => box(1.6, 1.4, 8, s * 6.6, 12.6, 82)), box(11, 0.1, 0.12, 0, 9.6, 5)], l / 2),
      d: merge([box(8.4, 1.1, 0.3, 0, 16.6, 42.45, 0, 0.18), rod([0, 10.2, 20], [0, 11.6, 12.4], 0.36), box(8.2, 0.35, 12, 0, 8.7, 33), box(8.4, 0.3, 9, 0, 14.5, 107), ...[72, 93].map((z) => box(4.6, 0.7, 5.2, 0, 17.6, z)), ...[-1, 1].flatMap((s) => [box(3.6, 3.6, 0.3, s * 5.02, 13.8, 43.8, s * -0.895, 0.18), box(3.3, 5.2, 0.2, s * 3.8, 9.2, 114.9, 0, -0.22)])], l / 2),
      l: merge([box(0.4, 0.6, 0.4, 0, 38.7, 63.8), ...[60, 74, 88].flatMap((z) => [-1, 1].map((s) => box(0.12, 0.5, 0.8, s * 8.2, 10, z)))], l / 2),
      deck: merge([box(15.6, 0.1, 27, 0, 5.85, 138)], l / 2), w: merge([box(0.35, 0.05, 24, 0, 5.93, 138), ...Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return box(0.35, 0.05, 1.35, Math.sin(a) * 5, 5.93, 137 + Math.cos(a) * 5, a + Math.PI / 2); }), ...[0, 1, 2, 3, 4, 5, 6].map((k) => box(8.2, 0.05, 0.14, 0, 8.9, 27.6 + k * 1.8)), ...[-2, 0, 2].map((x) => box(0.14, 0.05, 11.6, x, 8.9, 33))], l / 2),
    };
  });
  const root = assemble([[g.h, grey()], [g.d, dark()], [g.deck, dark()], [g.w, line()]]); root.add(new THREE.Mesh(g.l, lamp())); return { root };
}
