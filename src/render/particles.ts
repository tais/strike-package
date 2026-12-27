import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';
import type { Frame } from '../sim/route.ts';
import { canvasTexture } from './models/kit.ts';

const T = TSLns as any;
const MAX = 5200;

export interface Puff {
  x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; size: number; grow?: number;
  r: number; g: number; b: number; a: number; drag?: number; lift?: number; add?: boolean; tile?: number; spin?: number; fadeIn?: number; flat?: boolean; twinkle?: boolean;
  /** Smoke that starts as fire: how hot it is at first. It cools through yellow, orange and red within the first part of its life. */
  heat?: number;
  /** A spark drawn as a line, this many seconds of flight long. */
  line?: number;
  /** For clouds: how far this one is turned from the way the light falls. */
  twist?: number;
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
    const u = (tile & 3) * 0.25, v = tile < 4 ? 0.5 : 0, e = 0.003;
    this.uv.set([u + e, v + e, u + 0.25 - e, v + e, u + 0.25 - e, v + 0.5 - e, u + e, v + 0.5 - e], i * 8);
    for (let k = 0; k < 4; k++) this.col.set([r, g, b, a], i * 16 + k * 4);
  }
  /** Brighten or darken the four corners of the quad drawn last. */
  shade(a: number, b: number, c: number, d: number) { const o = (this.n - 1) * 16, q = this.col; [a, b, c, d].forEach((f, k) => { q[o + k * 4] *= f; q[o + k * 4 + 1] *= f; q[o + k * 4 + 2] *= f; }); }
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

/** Smoke, fire, sparks, tracers and vapour. Tiles: 0 soft billow, 1 soft glow, 2 fireball, 3 ring, 4 and 5 thick rolling smoke, 6 cloud (lit from its right), 7 lace of foam. */
export class Particles {
  readonly group = new THREE.Group();
  private list: P[] = [];
  private smoke: Batch; private fire: Batch;
  private right = new THREE.Vector3(); private up = new THREE.Vector3(); private fwd = new THREE.Vector3(); private cam = new THREE.Vector3();
  private streaks: number[][] = [];
  private spots: number[][] = []; private ribbons: number[][] = [];
  /** What the sky gives smoke and dust. Fires, flares and motors add to it from `lamps`. */
  air: [number, number, number] = [1, 1, 1];
  /** Toward the sun, and how much darker the far side of a cloud is. */
  readonly sun = new THREE.Vector3(0, 1, 0); shadow = 0.3;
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
    const q: P = { vx: 0, vy: 0, vz: 0, grow: 0, drag: 0, lift: 0, add: false, tile: 0, spin: 0, fadeIn: 0.04, flat: false, twinkle: false, heat: 0, line: 0, twist: 0, ...p, age: 0, rot: Math.random() * 6.28, depth: 0 };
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
    const sx = this.sun.dot(R) * this.shadow, sy = this.sun.dot(U) * this.shadow;
    this.smoke.n = this.fire.n = 0; const [aR, aG, aB] = this.air, lamps = this.lamps;
    for (const p of this.list) {
      const k = p.age / p.life, s = p.size + p.grow * Math.sqrt(k) , a = p.a * Math.min(1, p.age / (p.fadeIn * p.life + 1e-4)) * (1 - k) * (p.add ? 1 : 1 - k * 0.35) * (p.twinkle ? (Math.random() < 0.4 ? 1.6 : 0.25) : 1);
      if (a < 0.004) continue;
      if (p.line) { this.streaks.push([p.x - p.vx * p.line, p.y - p.vy * p.line, p.z - p.vz * p.line, p.x, p.y, p.z, s, p.r, p.g, p.b, a]); continue; }
      const c = Math.cos(p.rot) * s, q = Math.sin(p.rot) * s, B = p.add ? this.fire : this.smoke;
      let r = p.r, g = p.g, b = p.b;
      if (!p.add) {
        let lr = aR, lg = aG, lb = aB;
        for (const l of lamps) { const dx = p.x - l[0], dy = p.y - l[1], dz = p.z - l[2], d2 = dx * dx + dy * dy + dz * dz, R2 = l[3] * l[3]; if (d2 < R2) { const v = 1 - d2 / R2, f = v * v; lr += l[4] * f; lg += l[5] * f; lb += l[6] * f; } }
        r *= lr; g *= lg; b *= lb;
        if (p.heat) { const h = p.heat * Math.max(0, 1 - k / 0.46); if (h > 0.01) { const h2 = h * h; r += 1.9 * h * Math.sqrt(h); g += 0.95 * h2 * Math.sqrt(h); b += 0.3 * h2 * h2; } }
      }
      if (p.flat) {
        B.quad(p.x - c + q, p.y, p.z - q - c, p.x + c + q, p.y, p.z + q - c, p.x + c - q, p.y, p.z + q + c, p.x - c - q, p.y, p.z - q + c, p.tile, r, g, b, a); continue;
      }
      const ax = R.x * c + U.x * q, ay = R.y * c + U.y * q, az = R.z * c + U.z * q, bx = U.x * c - R.x * q, by = U.y * c - R.y * q, bz = U.z * c - R.z * q;
      B.quad(p.x - ax - bx, p.y - ay - by, p.z - az - bz, p.x + ax - bx, p.y + ay - by, p.z + az - bz, p.x + ax + bx, p.y + ay + by, p.z + az + bz, p.x - ax + bx, p.y - ay + by, p.z - az + bz, p.tile, r, g, b, a);
      if (!p.add) { const u = (c * sx + q * sy) / s, v = (c * sy - q * sx) / s; B.shade(1 - u - v, 1 + u - v, 1 + u + v, 1 - u + v); }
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
  return canvasTexture(2048, 1024, (c) => {
    c.scale(2, 2);
    let r = 77; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const soft = (x: number, y: number, q: number, col: string, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.5, `rgba(${col},${a * 0.45})`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); };
    // Billow. It turns as it drifts, so the light comes from `shade` and not from the picture.
    c.save(); c.beginPath(); c.rect(0, 0, 256, 256); c.clip();
    for (let i = 0; i < 46; i++) { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 66, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, v = 158 + Math.round(rnd() * 64); soft(x, y, 26 + rnd() * 30, `${v},${v},${v}`, 0.24); }
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.28, d = 10 + rnd() * 52, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d; soft(x, y, 14 + rnd() * 18, '255,255,255', 0.2); }
    c.restore();
    // Glow.
    { const g = c.createRadialGradient(384, 128, 0, 384, 128, 124); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(256, 0, 256, 256); }
    // Fireball.
    c.save(); c.beginPath(); c.rect(512, 0, 256, 256); c.clip();
    for (let i = 0; i < 60; i++) { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 74; soft(640 + Math.cos(a) * d, 128 + Math.sin(a) * d, 14 + rnd() * 30, rnd() > 0.45 ? '255,235,190' : '255,130,40', 0.34); }
    c.restore();
    // Ring.
    { const g = c.createRadialGradient(896, 128, 70, 896, 128, 122); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(768, 0, 256, 256); }
    // Thick smoke: lumps piled on lumps, each with a dark foot and a lit crown, so it rolls instead of blurring.
    for (const X of [0, 256]) {
      c.save(); c.beginPath(); c.rect(X, 256, 256, 256); c.clip();
      for (let i = 0; i < 150; i++) {
        const k = i / 150, a = rnd() * 6.28, d = Math.sqrt(rnd()) * (88 - k * 34), q = (34 - k * 20) * (0.7 + rnd() * 0.6), x = X + 128 + Math.cos(a) * d, y = 384 + Math.sin(a) * d, v = 96 + Math.round(k * 104 + rnd() * 50);
        const g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, `rgba(${v},${v},${v},0.95)`); g.addColorStop(0.62, `rgba(${v * 0.8},${v * 0.8},${v * 0.8},0.7)`); g.addColorStop(0.86, `rgba(${v * 0.5},${v * 0.5},${v * 0.5},0.24)`); g.addColorStop(1, `rgba(${v * 0.4},${v * 0.4},${v * 0.4},0)`);
        c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2);
      }
      c.restore();
    }
    // Cloud and foam come out of layered noise: torn edges that a stack of round blobs never gets.
    const N = 256, seeds = Array.from({ length: 5 }, () => Array.from({ length: 1156 }, rnd));
    const at = (o: number, x: number, y: number) => { const n = 4 << o >> 0, fx = x * n, fy = y * n, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), g = seeds[o], q = (p: number, r: number) => g[((r % 34) * 34 + (p % 34))]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
    const fbm = (x: number, y: number) => at(0, x, y) * 0.46 + at(1, x, y) * 0.26 + at(2, x, y) * 0.15 + at(3, x, y) * 0.08 + at(4, x, y) * 0.05;
    const put = (X: number, f: (x: number, y: number, r: number) => [number, number]) => {
      const q = document.createElement('canvas'); q.width = q.height = N; const k = q.getContext('2d')!, d = k.createImageData(N, N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i / N, y = j / N, r = Math.hypot(x - 0.5, y - 0.5) * 2, [v, a] = r < 0.99 ? f(x, y, r) : [255, 0], o = (j * N + i) * 4; d.data[o] = d.data[o + 1] = d.data[o + 2] = v; d.data[o + 3] = a * 255; }
      k.putImageData(d, 0, 0); c.drawImage(q, X, 256, 256, 256);
    };
    const st = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const body = (x: number, y: number) => fbm(x, y) * 1.5 - Math.hypot(x - 0.5, y - 0.5) * 1.75;
    put(512, (x, y, r) => { const d = body(x, y), lean = body(x - 0.03, y) - body(x + 0.03, y); return [Math.min(255, Math.max(120, 206 + lean * 260 + (fbm(y, x) - 0.5) * 60)), st(-0.06, 0.62, d) * st(1, 0.82, r)]; });
    put(768, (x, y, r) => { const v = 1 - Math.abs(fbm(x * 0.96, y * 0.96) - 0.5) * 9, w = 1 - Math.abs(fbm(y * 0.9 + 0.05, x * 0.9) - 0.5) * 11; return [255, Math.max(st(0.1, 0.9, v), st(0.2, 0.95, w) * 0.8) * st(1, 0.3, r)]; });
  });
}
