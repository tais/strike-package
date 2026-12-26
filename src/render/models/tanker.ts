import * as THREE from 'three/webgpu';
import { both, box, canvasTexture, loft, merge, outward, surface, tube, weather, type SurfaceDef, type UvFrame } from './kit.ts';

/** Where the basket trails: under the left wing, behind the tail. */
const BASKET = { x: -6.5, y: -5, z: 27 };

/** MQ-25 Stingray: 15.5 m long, 22.9 m span, V-tail, flush intake on its back, refuelling pod under the left wing. */
const F: UvFrame = { length: 15.5, halfWidth: 11.6 }, CENTRE = 7.6;
let cache: { skin: THREE.BufferGeometry; tail: THREE.BufferGeometry; dark: THREE.BufferGeometry; pod: THREE.BufferGeometry; hose: THREE.BufferGeometry; basket: THREE.BufferGeometry; mats: THREE.Material[] } | null = null;

function build(scale: number) {
  const body = loft([
    { X: 0, w: 0.05, y: -0.1, top: 0.04, bot: 0.04, nt: 1.7, nb: 1.8 }, { X: 0.7, w: 0.62, y: -0.08, top: 0.34, bot: 0.3, nt: 1.7, nb: 1.8 },
    { X: 2.2, w: 1.12, y: 0, top: 0.72, bot: 0.56, nt: 1.75, nb: 2.0 }, { X: 4.4, w: 1.36, y: 0.04, top: 0.98, bot: 0.7, nt: 1.8, nb: 2.3 },
    { X: 7.4, w: 1.4, y: 0.05, top: 1.02, bot: 0.74, nt: 1.8, nb: 2.4 }, { X: 10.6, w: 1.22, y: 0.08, top: 0.86, bot: 0.62, nt: 1.8, nb: 2.2 },
    { X: 13.2, w: 0.84, y: 0.14, top: 0.56, bot: 0.42 }, { X: 14.8, w: 0.52, y: 0.18, top: 0.36, bot: 0.3 },
  ], F, 34);
  const wing: SurfaceDef = { rootLE: [1.1, 0.12, 5.9], tipLE: [11.4, 0.3, 8.5], tipTE: [11.4, 0.3, 9.6], rootTE: [1.1, 0.12, 9.1], thick: 0.44, tipThick: 0.12 };
  const tail: SurfaceDef = { rootLE: [0.42, 0.42, 11.9], tipLE: [2.75, 2.6, 13.9], tipTE: [2.75, 2.6, 15.2], rootTE: [0.42, 0.42, 14.5], thick: 0.2, tipThick: 0.07 };
  const pod = loft([{ X: 5.6, x: -3.7, w: 0.04, y: -0.62, top: 0.04, bot: 0.04 }, { X: 6.4, x: -3.7, w: 0.3, y: -0.62, top: 0.3, bot: 0.3 }, { X: 9.6, x: -3.7, w: 0.32, y: -0.62, top: 0.32, bot: 0.32 }, { X: 10.9, x: -3.7, w: 0.2, y: -0.62, top: 0.2, bot: 0.2 }], F, 16);
  const map = canvasTexture(1024, 1024, (c) => {
    c.fillStyle = '#8d9599'; c.fillRect(0, 0, 1024, 1024); weather(c, 1024, 1024, 1.2, 15);
    const px = (x: number) => (0.5 + x / 23.2) * 1024, py = (X: number) => (X / 15.5) * 1024;
    c.strokeStyle = 'rgba(48,56,60,0.6)'; c.lineWidth = 2;
    for (const m of [1, -1]) for (const l of [[1.4, 8.4, 11.2, 9.35], [4.9, 6.9, 4.9, 9.3], [5.05, 6.9, 5.05, 9.3], [8, 7.7, 8, 9.4], [1.3, 3, 1.3, 11]]) { c.beginPath(); c.moveTo(px(m * l[0]), py(l[1])); c.lineTo(px(m * l[2]), py(l[3])); c.stroke(); }
    for (const X of [2.4, 4.5, 10.4, 12.6]) { c.beginPath(); c.moveTo(px(-1.4), py(X)); c.lineTo(px(1.4), py(X)); c.stroke(); }
    c.strokeStyle = 'rgba(70,78,82,0.85)'; c.lineWidth = 4; for (const m of [1, -1]) { c.beginPath(); c.arc(px(m * 6.6), py(8.2), 17, 0, 7); c.stroke(); }
  });
  const skin = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.55, metalness: 0.2 });
  const plain = new THREE.MeshStandardNodeMaterial({ color: 0x7e868a, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x0d0f10, roughness: 0.7, side: THREE.DoubleSide });
  const cloth = new THREE.MeshStandardNodeMaterial({ color: 0xd8dcd6, roughness: 0.8, side: THREE.DoubleSide });

  // The hose sags from the pod to the basket the simulation uses.
  const from = new THREE.Vector3(-3.7 * scale, -0.62 * scale, (10.9 - CENTRE) * scale), to = new THREE.Vector3(BASKET.x, BASKET.y, BASKET.z);
  const mid = from.clone().lerp(to, 0.5); mid.y -= 1.1;
  const hose = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 18, 0.13, 6);
  const basket = new THREE.CylinderGeometry(1.25, 0.32, 1.5, 16, 1, true); basket.rotateX(Math.PI / 2); basket.translate(BASKET.x, BASKET.y, BASKET.z + 0.7);
  // Pylon under the left wing.
  const pylon = box(0.12, 0.5, 1.9, -3.7, -0.24, 7.9);
  return {
    skin: merge([outward(body), ...both(surface(wing, F))], CENTRE), tail: merge(both(surface(tail, F)), CENTRE),
    dark: merge([(() => { const g = new THREE.CircleGeometry(0.62, 20); g.scale(1.25, 1.1, 1); g.rotateX(-Math.PI / 2 + 0.06); g.translate(0, 1.09, 6.1); return g; })(), tube(0.4, 0.36, 0.5, 0, 0.2, 14.75, 18)], CENTRE),
    pod: merge([outward(pod, -3.7, -0.62), pylon], CENTRE), hose, basket, mats: [skin, plain, dark, cloth],
  };
}

export function makeTanker(scale: number): THREE.Group {
  const c = (cache ??= build(scale)), root = new THREE.Group(), body = new THREE.Group();
  for (const [g, m] of [[c.skin, c.mats[0]], [c.tail, c.mats[1]], [c.dark, c.mats[2]], [c.pod, c.mats[1]]] as [THREE.BufferGeometry, THREE.Material][]) { const q = new THREE.Mesh(g, m); q.castShadow = q.receiveShadow = true; body.add(q); }
  body.scale.setScalar(scale); root.add(body);
  for (const [g, m] of [[c.hose, c.mats[2]], [c.basket, c.mats[3]]] as [THREE.BufferGeometry, THREE.Material][]) { const q = new THREE.Mesh(g, m); q.castShadow = true; root.add(q); }
  return root;
}
