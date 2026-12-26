import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';
import type { Frame } from '../sim/route.ts';
import { canvasTexture } from './models/kit.ts';

const T = TSLns as any;
const MAX = 5200;

export interface Puff {
  x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; size: number; grow?: number;
  r: number; g: number; b: number; a: number; drag?: number; lift?: number; add?: boolean; tile?: 0 | 1 | 2 | 3; spin?: number; fadeIn?: number; flat?: boolean; twinkle?: boolean;
}
export interface P extends Required<Puff> { age: number; rot: number; depth: number }

class Batch {
  mesh: THREE.Mesh; pos: Float32Array; uv: Float32Array; col: Float32Array; n = 0; private geo = new THREE.BufferGeometry();
  constructor(max: number, map: THREE.Texture, add: boolean) {
    this.pos = new Float32Array(max * 12); this.uv = new Float32Array(max * 8); this.col = new Float32Array(max * 16);
    const mk = (a: Float32Array<ArrayBuffer>, n: number, k: string) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(k, b); };
    mk(this.pos as Float32Array<ArrayBuffer>, 3, 'position'); mk(this.uv as Float32Array<ArrayBuffer>, 2, 'uv'); mk(this.col as Float32Array<ArrayBuffer>, 4, 'tint');
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false });
    const tx = T.texture(map, T.uv()), tint = T.attribute('tint', 'vec4');
    m.colorNode = tx.rgb.mul(tint.rgb); m.opacityNode = tx.a.mul(tint.a);
    this.mesh = new THREE.Mesh(this.geo, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = add ? 6 : 5;
  }
  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, tile: number, r: number, g: number, b: number, a: number) {
    const i = this.n++; if (i * 12 >= this.pos.length) { this.n--; return; }
    this.pos.set([ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz], i * 12);
    const u = (tile & 1) * 0.5, v = tile < 2 ? 0.5 : 0, e = 0.004;
    this.uv.set([u + e, v + e, u + 0.5 - e, v + e, u + 0.5 - e, v + 0.5 - e, u + e, v + 0.5 - e], i * 8);
    for (let k = 0; k < 4; k++) this.col.set([r, g, b, a], i * 16 + k * 4);
  }
  /** A strip that is soft across and even along its length, fading from one end to the other. */
  strip(p: number[], r: number, g: number, b: number, a0: number, a1: number) {
    const i = this.n; this.quad(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10], p[11], 1, r, g, b, a0); if (this.n === i) return;
    for (let k = 0; k < 4; k++) this.uv[i * 8 + k * 2 + 1] = 0.75; this.col[i * 16 + 11] = this.col[i * 16 + 15] = a1;
  }
  flush() {
    this.geo.setDrawRange(0, this.n * 6);
    for (const k of ['position', 'uv', 'tint']) {
      const at = this.geo.getAttribute(k) as THREE.BufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, this.n) * 4 * at.itemSize); at.needsUpdate = true;
    }
    this.mesh.visible = this.n > 0;
  }
}

/** Smoke, fire, sparks, tracers and vapour. Tiles: 0 billow, 1 soft glow, 2 fireball, 3 ring. */
export class Particles {
  readonly group = new THREE.Group();
  private list: P[] = [];
  private smoke: Batch; private fire: Batch;
  private right = new THREE.Vector3(); private up = new THREE.Vector3(); private fwd = new THREE.Vector3(); private cam = new THREE.Vector3();
  private streaks: number[][] = [];
  private spots: number[][] = []; private ribbons: number[][] = [];
  /** What the sky gives smoke and dust. Fires, flares and motors add to it from `lamps`. */
  air: [number, number, number] = [1, 1, 1];
  /** Lights that reach smoke this frame, on the map: x, y, z, reach, r, g, b. */
  lamps: number[][] = [];
  /** What is added is given in the jet's axes and stays put on the map from then on. */
  frame: Frame | null = null;

  constructor() {
    const map = atlas();
    this.smoke = new Batch(MAX, map, false); this.fire = new Batch(2600, map, true);
    this.group.add(this.smoke.mesh, this.fire.mesh);
  }
  clear() { this.list.length = 0; }
  get count() { return this.list.length; }

  add(p: Puff): P | null {
    if (this.list.length >= MAX) return null;
    const q: P = { vx: 0, vy: 0, vz: 0, grow: 0, drag: 0, lift: 0, add: false, tile: 0, spin: 0, fadeIn: 0.04, flat: false, twinkle: false, ...p, age: 0, rot: Math.random() * 6.28, depth: 0 };
    const f = this.frame;
    if (f) { const x = q.x, vx = q.vx; q.x = f.mapX(x, q.z); q.z = f.mapZ(x, q.z); q.vx = f.c * vx - f.q * q.vz; q.vz = f.q * vx + f.c * q.vz; }
    this.list.push(q); return q;
  }
  /** A tracer or spark drawn for this frame only. */
  streak(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, r: number, g: number, b: number, a = 1) {
    const f = this.frame;
    if (f) this.streaks.push([f.mapX(ax, az), ay, f.mapZ(ax, az), f.mapX(bx, bz), by, f.mapZ(bx, bz), w, r, g, b, a]); else this.streaks.push([ax, ay, az, bx, by, bz, w, r, g, b, a]);
  }

  /** One stretch of a trail, already on the map: two ends, half widths, colour, and strength at each end. */
  ribbon(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wa: number, wb: number, r: number, g: number, b: number, a0: number, a1: number) { this.ribbons.push([ax, ay, az, bx, by, bz, wa, wb, r, g, b, a0, a1]); }
  /** A glow for this frame only: facing the camera, or lying on the ground as a pool of light. */
  spot(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a = 1, flat = false) {
    const f = this.frame; this.spots.push(f ? [f.mapX(x, z), y, f.mapZ(x, z), size, r, g, b, a, flat ? 1 : 0] : [x, y, z, size, r, g, b, a, flat ? 1 : 0]);
  }
  /** Let something bright light the smoke around it this frame. */
  lamp(x: number, y: number, z: number, reach: number, r: number, g: number, b: number) { const f = this.frame!; this.lamps.push([f.mapX(x, z), y, f.mapZ(x, z), reach, r, g, b]); }

  update(dt: number, camera: THREE.Camera) {
    camera.matrixWorld.extractBasis(this.right, this.up, this.fwd); this.cam.setFromMatrixPosition(camera.matrixWorld);
    const { right: R, up: U, fwd: F, cam } = this;
    let n = 0;
    for (const p of this.list) {
      p.age += dt; if (p.age >= p.life) continue;
      const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy = p.vy * d + p.lift * dt; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      p.depth = (p.x - cam.x) * F.x + (p.y - cam.y) * F.y + (p.z - cam.z) * F.z;
      this.list[n++] = p;
    }
    this.list.length = n;
    this.list.sort((a, b) => a.depth - b.depth);
    this.smoke.n = this.fire.n = 0; const [aR, aG, aB] = this.air, lamps = this.lamps;
    for (const p of this.list) {
      const k = p.age / p.life, s = p.size + p.grow * Math.sqrt(k) , a = p.a * Math.min(1, p.age / (p.fadeIn * p.life + 1e-4)) * (1 - k) * (p.add ? 1 : 1 - k * 0.35) * (p.twinkle ? (Math.random() < 0.4 ? 1.6 : 0.25) : 1);
      if (a < 0.004) continue;
      const c = Math.cos(p.rot) * s, q = Math.sin(p.rot) * s, B = p.add ? this.fire : this.smoke;
      let r = p.r, g = p.g, b = p.b;
      if (!p.add) {
        let lr = aR, lg = aG, lb = aB;
        for (const l of lamps) { const dx = p.x - l[0], dy = p.y - l[1], dz = p.z - l[2], d2 = dx * dx + dy * dy + dz * dz, R2 = l[3] * l[3]; if (d2 < R2) { const v = 1 - d2 / R2, f = v * v; lr += l[4] * f; lg += l[5] * f; lb += l[6] * f; } }
        r *= lr; g *= lg; b *= lb;
      }
      if (p.flat) {
        B.quad(p.x - c + q, p.y, p.z - q - c, p.x + c + q, p.y, p.z + q - c, p.x + c - q, p.y, p.z + q + c, p.x - c - q, p.y, p.z - q + c, p.tile, r, g, b, a); continue;
      }
      const ax = R.x * c + U.x * q, ay = R.y * c + U.y * q, az = R.z * c + U.z * q, bx = U.x * c - R.x * q, by = U.y * c - R.y * q, bz = U.z * c - R.z * q;
      B.quad(p.x - ax - bx, p.y - ay - by, p.z - az - bz, p.x + ax - bx, p.y + ay - by, p.z + az - bz, p.x + ax + bx, p.y + ay + by, p.z + az + bz, p.x - ax + bx, p.y - ay + by, p.z - az + bz, p.tile, r, g, b, a);
    }
    for (const [ax, ay, az, bx, by, bz, w, r, g, b, a] of this.streaks) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, vx = ax - cam.x, vy = ay - cam.y, vz = az - cam.z;
      let nx = dy * vz - dz * vy, ny = dz * vx - dx * vz, nz = dx * vy - dy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx *= w / l; ny *= w / l; nz *= w / l;
      this.fire.quad(ax - nx, ay - ny, az - nz, ax + nx, ay + ny, az + nz, bx + nx, by + ny, bz + nz, bx - nx, by - ny, bz - nz, 1, r, g, b, a);
    }
    for (const [x, y, z, s, r, g, b, a, flat] of this.spots) {
      if (flat) this.fire.quad(x - s, y, z - s, x + s, y, z - s, x + s, y, z + s, x - s, y, z + s, 1, r, g, b, a);
      else this.fire.quad(x - (R.x + U.x) * s, y - (R.y + U.y) * s, z - (R.z + U.z) * s, x + (R.x - U.x) * s, y + (R.y - U.y) * s, z + (R.z - U.z) * s, x + (R.x + U.x) * s, y + (R.y + U.y) * s, z + (R.z + U.z) * s, x - (R.x - U.x) * s, y - (R.y - U.y) * s, z - (R.z - U.z) * s, 1, r, g, b, a);
    }
    for (const [ax, ay, az, bx, by, bz, wa, wb, r, g, b, a0, a1] of this.ribbons) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, vx = ax - cam.x, vy = ay - cam.y, vz = az - cam.z;
      let nx = dy * vz - dz * vy, ny = dz * vx - dx * vz, nz = dx * vy - dy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      this.smoke.strip([ax - nx * wa, ay - ny * wa, az - nz * wa, ax + nx * wa, ay + ny * wa, az + nz * wa, bx + nx * wb, by + ny * wb, bz + nz * wb, bx - nx * wb, by - ny * wb, bz - nz * wb], r, g, b, a0, a1);
    }
    this.ribbons.length = this.streaks.length = this.spots.length = this.lamps.length = 0;
    this.smoke.flush(); this.fire.flush();
  }
}

function atlas() {
  return canvasTexture(512, 512, (c) => {
    let r = 77; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const soft = (x: number, y: number, q: number, col: string, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.5, `rgba(${col},${a * 0.45})`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); };
    // Billow, lit from the upper left.
    c.save(); c.beginPath(); c.rect(0, 0, 256, 256); c.clip();
    for (let i = 0; i < 46; i++) { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 66, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, v = 150 + Math.round(((x - y) * -0.0 + (256 - x - y) * 0.5) * 0.55 + rnd() * 30); soft(x, y, 26 + rnd() * 30, `${v},${v},${v}`, 0.24); }
    for (let i = 0; i < 26; i++) { const a = 3.93 + (rnd() - 0.5) * 1.9, d = 24 + rnd() * 44, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d; soft(x, y, 14 + rnd() * 18, '255,255,255', 0.2); }
    c.restore();
    // Glow.
    { const g = c.createRadialGradient(384, 128, 0, 384, 128, 124); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(256, 0, 256, 256); }
    // Fireball.
    c.save(); c.beginPath(); c.rect(0, 256, 256, 256); c.clip();
    for (let i = 0; i < 60; i++) { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 74; soft(128 + Math.cos(a) * d, 384 + Math.sin(a) * d, 14 + rnd() * 30, rnd() > 0.45 ? '255,235,190' : '255,130,40', 0.34); }
    c.restore();
    // Ring.
    { const g = c.createRadialGradient(384, 384, 70, 384, 384, 122); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(256, 256, 256, 256); }
  });
}
