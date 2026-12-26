import * as THREE from 'three/webgpu';
import type { Particles } from './particles.ts';
import { canvasTexture, release, weather } from './models/kit.ts';

const MAX = 260, GRAVITY = 78;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), AX = new THREE.Vector3(), C = new THREE.Color();

interface Bit { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; spin: number; size: THREE.Vector3; hot: number; smoke: number; rest: boolean; used: boolean; color: number }
/** A piece that keeps its own model, such as a turret blown off its hull. */
interface Loose { o: THREE.Object3D; v: THREE.Vector3; axis: THREE.Vector3; spin: number; rest: boolean; age: number }

/** Pieces thrown out by explosions, and the craters they leave. Everything here lies in map space. */
export class Debris {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh; private bits: Bit[] = []; private next = 0; private loose: Loose[] = [];
  private craters: THREE.Mesh[] = []; private craterNext = 0;
  /** Ground height at a map position. */
  ground: (x: number, z: number) => number = () => 0;

  constructor() {
    const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1), p = g.getAttribute('position');
    // Broken, not sawn: push the corners about.
    const jig = new Map<string, [number, number, number]>();
    for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].join(); if (!jig.has(k)) jig.set(k, [rnd(-0.2, 0.2), rnd(-0.2, 0.2), rnd(-0.2, 0.2)]); const j = jig.get(k)!; p.setXYZ(i, p.getX(i) + j[0], p.getY(i) + j[1], p.getZ(i) + j[2]); }
    g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0.05 }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.group.add(this.mesh);
    for (let i = 0; i < MAX; i++) { this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), spin: 0, size: new THREE.Vector3(), hot: 0, smoke: 0, rest: true, used: false, color: 0 }); this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); this.mesh.setColorAt(i, C.set(0x333333)); }
    const geo = craterGeometry(), mat = new THREE.MeshStandardNodeMaterial({ map: craterTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
    for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; m.receiveShadow = true; this.craters.push(m); this.group.add(m); }
  }

  /** One of each thing that is not drawn until it is needed. */
  idle(): THREE.Object3D[] { return this.craters.slice(0, 1); }
  clear() {
    for (let i = 0; i < MAX; i++) { this.bits[i].used = false; this.bits[i].rest = true; this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); }
    this.mesh.instanceMatrix.needsUpdate = true; this.craters.forEach((c) => (c.visible = false)); for (const l of this.loose) release(l.o); this.loose.length = 0;
  }

  crater(x: number, z: number, r: number) { const m = this.craters[this.craterNext++ % this.craters.length]; m.visible = true; m.position.set(x, this.ground(x, z) + 0.12, z); m.scale.set(r, r * 0.5, r); m.rotation.y = rnd(0, 6); }

  /** `kinds` are the colours of what broke; `big` sets how large and how far. */
  burst(x: number, y: number, z: number, n: number, big: number, kinds: number[], vx = 0, vz = 0) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next++ % MAX], a = rnd(0, 6.283), v = rnd(8, 46) * Math.sqrt(big), slab = Math.random() < 0.5;
      b.used = true; b.rest = false; b.p.set(x + Math.cos(a) * 3 * big, y + rnd(1, 4) * big, z + Math.sin(a) * 3 * big); b.v.set(Math.cos(a) * v + vx, rnd(22, 66) * Math.sqrt(big), Math.sin(a) * v + vz);
      const s = rnd(0.5, 1.5) * big; b.size.set(s * rnd(0.8, 2), s * (slab ? 0.24 : rnd(0.5, 1)), s * rnd(0.6, 1.4));
      b.axis.set(rnd(-1, 1), rnd(-0.4, 0.4), rnd(-1, 1)).normalize(); b.spin = rnd(3, 14); b.q.setFromAxisAngle(b.axis, rnd(0, 6)); b.hot = Math.random() < 0.3 ? rnd(0.7, 1.6) : 0; b.smoke = 0; b.color = kinds[Math.floor(Math.random() * kinds.length)];
      this.mesh.setColorAt((this.next - 1) % MAX, C.set(b.color).multiplyScalar(rnd(0.55, 1.05)));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  /** Take over a part of a model where it is now, and throw it. */
  toss(o: THREE.Object3D, up: number) { o.updateWorldMatrix(true, false); this.group.attach(o); this.loose.push({ o, v: new THREE.Vector3(rnd(-16, 16), up, rnd(-16, 16)), axis: new THREE.Vector3(rnd(-1, 1), 0.2, rnd(-1, 1)).normalize(), spin: rnd(4, 9), rest: false, age: 0 }); if (this.loose.length > 14) release(this.loose.shift()!.o); }

  update(dt: number, fx: Particles) {
    let moved = false;
    for (let i = 0; i < MAX; i++) {
      const b = this.bits[i]; if (!b.used || b.rest) continue; moved = true;
      b.v.y -= GRAVITY * dt; b.v.multiplyScalar(Math.exp(-0.35 * dt)); b.p.addScaledVector(b.v, dt); b.q.premultiply(Q.setFromAxisAngle(b.axis, b.spin * dt)); b.hot -= dt;
      const g = this.ground(b.p.x, b.p.z);
      if (g < 0 && b.p.y < 0) { b.used = false; b.rest = true; this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); continue; }
      if (b.p.y < g + b.size.y * 0.4 && b.v.y < 0) { if (b.v.y > -16) { b.rest = true; b.p.y = g + b.size.y * 0.3; b.q.setFromAxisAngle(AX.set(0, 1, 0), rnd(0, 6)); } else { b.p.y = g + b.size.y * 0.4; b.v.y *= -0.32; b.v.x *= 0.55; b.v.z *= 0.55; b.spin *= 0.5; } }
      // Burning pieces draw an arc of smoke behind them.
      if (b.hot > 0 && (b.smoke -= dt) <= 0) { b.smoke = 0.028; const f = fx.frame; fx.frame = null; fx.add({ x: b.p.x, y: b.p.y, z: b.p.z, vy: 1, life: rnd(0.9, 1.5), size: 0.8, grow: 3, r: 0.2, g: 0.19, b: 0.18, a: 0.5 }); fx.add({ x: b.p.x, y: b.p.y, z: b.p.z, life: 0.16, size: 1.3, r: 3.4, g: 1.4, b: 0.4, a: 0.8, add: true, tile: 1 }); fx.frame = f; }
      this.mesh.setMatrixAt(i, M.compose(b.p, b.q, S.copy(b.size)));
    }
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
    for (const l of this.loose) {
      if (l.rest) continue; const o = l.o; l.age += dt; l.v.y -= GRAVITY * 0.8 * dt; o.position.addScaledVector(l.v, dt); o.quaternion.premultiply(Q.setFromAxisAngle(l.axis, l.spin * dt));
      const g = Math.max(0, this.ground(o.position.x, o.position.z)); if (o.position.y < g + 1.2 && l.v.y < 0) { l.rest = true; o.position.y = g + 0.6; o.rotation.set(rnd(2.5, 3.6), rnd(0, 6), rnd(-0.4, 0.4)); }
      if (l.age < 1.6) { const f = fx.frame; fx.frame = null; P.copy(o.position); fx.add({ x: P.x, y: P.y, z: P.z, life: 1.2, size: 1.4, grow: 4, r: 0.13, g: 0.12, b: 0.12, a: 0.55 }); fx.frame = f; }
    }
  }
}

/** A bowl with a raised rim: the middle dips, the lip stands up and catches the light. */
function craterGeometry() {
  const g = new THREE.CircleGeometry(1, 40), rings = [0, 0.3, 0.52, 0.66, 0.8, 1], hs = [0.02, 0.06, 0.3, 0.42, 0.2, 0], pos: number[] = [], uv: number[] = [], idx: number[] = [], n = 36; g.dispose();
  rings.forEach((r, j) => { for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832, w = r * (1 + 0.07 * Math.sin(a * 5 + j) + 0.05 * Math.sin(a * 9 + 2)); pos.push(Math.cos(a) * w, hs[j] * (1 + 0.3 * Math.sin(a * 4 + 1)), Math.sin(a) * w); uv.push(0.5 + Math.cos(a) * r * 0.5, 0.5 + Math.sin(a) * r * 0.5); } });
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(idx); q.computeVertexNormals(); return q;
}
function craterTexture() {
  return canvasTexture(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 127);
    g.addColorStop(0, 'rgba(24,20,16,1)'); g.addColorStop(0.4, 'rgba(38,31,24,1)'); g.addColorStop(0.62, 'rgba(92,78,60,1)'); g.addColorStop(0.78, 'rgba(70,58,44,0.92)'); g.addColorStop(1, 'rgba(52,43,32,0)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256); c.globalCompositeOperation = 'source-atop'; weather(c, 256, 256, 1.6, 9);
    let r = 31; const q = () => ((r = (r * 16807) % 2147483647) / 2147483647); c.globalCompositeOperation = 'source-over';
    // Earth thrown outward in rays.
    for (let i = 0; i < 60; i++) { const a = q() * 6.283, d0 = 66 + q() * 14, d1 = d0 + 20 + q() * 34; c.strokeStyle = `rgba(44,36,27,${0.15 + q() * 0.3})`; c.lineWidth = 2 + q() * 6; c.beginPath(); c.moveTo(128 + Math.cos(a) * d0, 128 + Math.sin(a) * d0); c.lineTo(128 + Math.cos(a) * d1, 128 + Math.sin(a) * d1); c.stroke(); }
  });
}
