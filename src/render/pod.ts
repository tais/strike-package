import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';
import { WEAPONS } from '../sim/data.ts';
import type { V3 } from '../sim/math.ts';
import type { World } from '../sim/world.ts';
import { clamp, damp } from '../sim/math.ts';

const T = TSLns as any;
/** Meshes on this layer are drawn hot. */
export const HOT = 1;
const W = 420, H = 315;

/** What the picture is showing, for the display to write around it. */
export interface PodShot { weapon: string; name: string; left: number; after: number; hit: boolean }

/**
 * The targeting camera: an infrared view from the pod under the jet. It follows
 * one bomb or ground missile at a time and stays on the target until just after impact.
 */
export class Pod {
  shot: PodShot | null = null;
  readonly on = T.uniform(0);
  /** Where the picture sits on the screen: left, top, width and height, all 0 to 1. */
  readonly rect = T.uniform(new THREE.Vector4(0, 0, 0.1, 0.1));
  readonly output: any;
  private cam = new THREE.PerspectiveCamera(12, W / H, 9, 1500);
  private rt = new THREE.RenderTarget(W, H, { type: THREE.HalfFloatType, samples: 0 });
  private gain = T.uniform(1); private inverse = T.uniform(1); private bloom = T.uniform(0); private time = T.uniform(0);
  private heat: THREE.Material;
  private id = -1; private target = -1; private at: V3 = { x: 0, y: 0, z: 0 }; private frames = 0; private wide = 34; private black = new THREE.Color(0x05070a);

  constructor() {
    this.cam.layers.enable(HOT);
    const hot = new THREE.MeshBasicNodeMaterial({ fog: false });
    // Engines, tracks and warm metal: bright, a little darker where a face turns away.
    const face = T.normalView.z.abs(); hot.colorNode = T.vec3(face.mul(0.75).add(T.normalView.y.mul(0.3)).add(0.75).div(this.gain)); this.heat = hot;
    const r = this.rect, p = T.uv().sub(r.xy).div(r.zw);
    const c = T.texture(this.rt.texture, T.clamp(p, 0.002, 0.998)).rgb;
    const n = T.fract(T.sin(T.dot(T.floor(p.mul(T.vec2(W, H))).add(T.floor(this.time.mul(24)).mul(7.13)), T.vec2(12.9898, 78.233))).mul(43758.5453));
    let v = T.pow(T.luminance(c).mul(this.gain).clamp(0, 4), 0.72).mul(0.62).add(n.sub(0.5).mul(0.07));
    v = v.mul(T.sin(p.y.mul(H * 3.14159)).mul(0.05).add(0.97)).mul(T.smoothstep(0.95, 0.35, p.sub(0.5).length()).mul(0.4).add(0.6)).add(this.bloom);
    const inside = T.step(0, p.x).mul(T.step(p.x, 1)).mul(T.step(0, p.y)).mul(T.step(p.y, 1)).mul(this.on);
    this.output = (col: any) => T.mix(col, T.vec3(T.smoothstep(0.02, 1.15, v).mul(1.9)).mul(T.vec3(0.95, 1, 0.97)).mul(this.inverse), inside);
  }

  reset(gain: number, exposure: number) { this.shot = null; this.id = -1; this.on.value = 0; this.bloom.value = 0; this.gain.value = gain; this.inverse.value = 1 / exposure; }

  private stand(from: THREE.Camera) { this.cam.position.copy(from.position); this.cam.quaternion.copy(from.quaternion); this.cam.fov = 40; this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld(); }
  /** Have the programs for the cold picture made in the background. */
  async compile(r: THREE.WebGPURenderer, scene: THREE.Scene, from: THREE.Camera) {
    const back = scene.background; this.stand(from); scene.background = this.black; r.setRenderTarget(this.rt); this.cam.layers.set(0);
    const made = r.compileAsync(scene, this.cam); r.setRenderTarget(null); scene.background = back; await made;
  }
  /** Draw one picture of everything with nobody watching, so the first real one does not stutter. */
  warm(r: THREE.WebGPURenderer, scene: THREE.Scene, sun: THREE.DirectionalLight, from: THREE.Camera) { this.stand(from); this.on.value = 1; this.frames = 0; this.render(r, scene, sun, undefined); this.on.value = 0; }
  /** Pick what to watch and point the camera. */
  update(w: World, dt: number) {
    this.time.value = (this.time.value + dt) % 60; this.bloom.value = damp(this.bloom.value, 0, 0.16, dt);
    if (!w.fx.laser || !w.player.alive) { this.shot = null; this.on.value = 0; return; }
    const f = w.frame, p = w.player, shot = this.shot;
    const find = (id: number) => w.bombs.find((b) => b.id === id) ?? w.missiles.find((m) => m.id === id);
    let now = shot && !shot.after ? find(this.id) : undefined;
    if (shot && !now) {
      // The last thing it saw was the impact: hold the picture a moment.
      if (!shot.after) { this.bloom.value = 1.1; const e = w.entity(this.target); shot.hit = !e || e.dead; }
      shot.after += dt; shot.left = 0; if (shot.after > 0.25 && !shot.hit) { const e = w.entity(this.target); shot.hit = !!e?.dead; }
    }
    if (!shot || shot.after > 1.5) {
      this.shot = null;
      const b = w.bombs.find((q) => q.time - q.t > 0.45 && q.weapon !== 'mk82'), m = w.missiles.find((q) => q.own && WEAPONS[q.weapon].kind !== 'aam' && q.age < 0.4);
      now = b ?? m;
      if (now) {
        let best = 60, e = m && now === m ? w.entity(m.target) : undefined;
        if (b && now === b) for (const q of w.entities) { const d = Math.hypot(q.x - b.to.x, q.z - b.to.z); if (!q.dead && !q.friend && !q.air && d < best) { best = d; e = q; } }
        this.id = now.id; this.target = e?.id ?? -1; this.wide = (e?.def.radius ?? 8) * 1.5 + 23; this.shot = { weapon: WEAPONS[now.weapon].short, name: e?.def.short ?? '', left: 9, after: 0, hit: false };
      }
    }
    if (!this.shot) { this.on.value = 0; return; }
    this.on.value = 1;
    if (now) {
      const e = w.entity(this.target), to = 'to' in now ? now.to : e ?? now;
      this.shot.left = 'to' in now ? now.time - now.t : Math.hypot(to.x - now.x, to.z - now.z) / Math.max(60, now.speed);
      this.at = { x: f.mapX(to.x, to.z), y: to.y + 2, z: f.mapZ(to.x, to.z) };
    }
    // Never flatter than this, so a low pass still shows the target from above.
    const c = this.cam; c.position.set(f.mapX(p.x, p.z), p.y - 3, f.mapZ(p.x, p.z)); c.position.y = Math.max(c.position.y, this.at.y + 40 + 0.4 * Math.hypot(c.position.x - this.at.x, c.position.z - this.at.z));
    const d = Math.max(40, Math.hypot(c.position.x - this.at.x, c.position.y - this.at.y, c.position.z - this.at.z));
    c.fov = clamp((2 * Math.atan(this.wide / d) * 180) / Math.PI, 3, 42); c.updateProjectionMatrix(); c.lookAt(this.at.x, this.at.y, this.at.z); c.updateMatrixWorld();
  }

  /** Draw the picture, every other frame like the real thing. */
  render(r: THREE.WebGPURenderer, scene: THREE.Scene, sun: THREE.DirectionalLight, jet: THREE.Object3D | undefined) {
    if (!this.on.value || this.frames++ % 2) return;
    const back = scene.background, shown = jet?.visible ?? false; if (jet) jet.visible = false;
    sun.shadow.autoUpdate = false; scene.background = this.black;
    r.setRenderTarget(this.rt); this.cam.layers.set(0); r.render(scene, this.cam);
    // Everything warm once more, over the cold picture.
    scene.background = null; scene.overrideMaterial = this.heat; r.autoClear = false; this.cam.layers.set(HOT); r.render(scene, this.cam);
    r.autoClear = true; scene.overrideMaterial = null; scene.background = back; r.setRenderTarget(null); sun.shadow.autoUpdate = true; if (jet) jet.visible = shown;
  }
}
