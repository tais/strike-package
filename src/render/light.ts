import * as THREE from 'three/webgpu';
import * as TSLns from 'three/tsl';

const T = TSLns as any;
/**
 * Light for the country. Ground, trees, roads and water fill the screen and are
 * matte, so they skip the full physical lighting that the aircraft get: the sun
 * with its shadow, the sky as nine numbers, and up to four lamps (explosions,
 * flares, the afterburner) that cost nothing while they are out.
 */
const LAMPS = 4;
const sky = Array.from({ length: 9 }, () => T.uniform(new THREE.Vector3()));
const at = Array.from({ length: LAMPS }, () => new THREE.Vector4(0, 0, 0, 1)), tint = Array.from({ length: LAMPS }, () => new THREE.Vector4());
const lampAt = T.uniformArray(at, 'vec4'), lampTint = T.uniformArray(tint, 'vec4'), lampsOn = T.uniform(0);
export const mirror = { map: T.texture(new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)), power: T.uniform(1) };
let sun: any = null;

/** Tell the country which light is the sun. Has to happen before the first landscape is made. */
export function useSun(l: THREE.DirectionalLight) { sun = T.lights([l]); }

/** Nine terms that give the light of the whole sky on a surface facing any way. */
export function skyTerms(canvas: HTMLCanvasElement): THREE.Vector3[] {
  const W = 128, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, out = Array.from({ length: 9 }, () => new THREE.Vector3()), lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  for (let j = 0; j < H; j++) {
    const lat = (0.5 - (j + 0.5) / H) * Math.PI, y = Math.sin(lat), k = Math.cos(lat), w = (k * Math.PI * 2 * Math.PI) / (W * H);
    for (let i = 0; i < W; i++) {
      const a = ((i + 0.5) / W - 0.5) * Math.PI * 2, x = Math.cos(a) * k, z = Math.sin(a) * k, o = (j * W + i) * 4, r = lin(d[o]) * w, gr = lin(d[o + 1]) * w, b = lin(d[o + 2]) * w;
      const Y = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
      for (let n = 0; n < 9; n++) { out[n].x += r * Y[n]; out[n].y += gr * Y[n]; out[n].z += b * Y[n]; }
    }
  }
  // Spread by the cosine of the surface, and folded together with the constants of each term.
  const K = [0.282095, 0.488603 * (2 / 3), 0.488603 * (2 / 3), 0.488603 * (2 / 3), 1.092548 / 4, 1.092548 / 4, 0.315392 / 4, 1.092548 / 4, 0.546274 / 4];
  out.forEach((v, n) => v.multiplyScalar(K[n])); return out;
}
export function setSky(terms: THREE.Vector3[], power: number, map: THREE.Texture) { terms.forEach((v, i) => sky[i].value.copy(v).multiplyScalar(power)); mirror.map.value = map; mirror.power.value = power; }

/** Same fall-off as a point light: `power` in candela, nothing beyond `reach`. */
export function setLamp(i: number, x: number, y: number, z: number, reach: number, color: THREE.Color, power: number) { at[i].set(x, y, z, reach); const k = power / Math.PI; tint[i].set(color.r * k, color.g * k, color.b * k, 0); }
export function lampsReady() { lampsOn.value = tint.some((t) => t.x + t.y + t.z > 0.01) ? 1 : 0; }

/** Sky and lamps on a surface facing `n`, before its own colour. With `r`, lamps also leave a glint in that direction. */
const around = (n: any, r: any = null) => T.Fn(() => {
  const { x, y, z } = n, s = sky;
  const e = s[0].add(s[1].mul(y)).add(s[2].mul(z)).add(s[3].mul(x)).add(s[4].mul(x.mul(y))).add(s[5].mul(y.mul(z))).add(s[6].mul(z.mul(z).mul(3).sub(1))).add(s[7].mul(x.mul(z))).add(s[8].mul(x.mul(x).sub(y.mul(y)))).max(0).toVar();
  T.If(lampsOn.greaterThan(0.5), () => {
    for (let i = 0; i < LAMPS; i++) {
      const L = lampAt.element(i), d = L.xyz.sub(T.positionWorld), d2 = T.max(T.dot(d, d), 1), q = d2.div(L.w.mul(L.w)), f = T.saturate(q.mul(q).oneMinus());
      e.addAssign(lampTint.element(i).rgb.mul(T.max(T.dot(n, d), 0).mul(T.inverseSqrt(d2)).add(r ? T.pow(T.max(T.dot(r, d).mul(T.inverseSqrt(d2)), 0), 90).mul(3) : 0).mul(f.mul(f)).mul(T.pow(d2, -0.8))));
    }
  });
  return e;
})();

type Lit = THREE.MeshLambertNodeMaterial;
/** A matte material for anything that belongs to the landscape. `sheen` stands in for the faint gloss that even rough ground has. */
export function matte(o: ConstructorParameters<typeof THREE.MeshLambertNodeMaterial>[0] = {}, sheen = 0.03): Lit {
  const m = new THREE.MeshLambertNodeMaterial(o); m.lightsNode = sun; m.emissiveNode = around(T.normalWorld).mul(T.diffuseColor.rgb.add(sheen)); return m;
}
/** Water: sun glitter as before, the sky mirrored from one small picture, and lamps as a glow on the surface. */
export function wet(o: ConstructorParameters<typeof THREE.MeshStandardNodeMaterial>[0], rough: any): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial(o); m.lightsNode = sun; (m as any).setupEnvironment = () => null; m.roughnessNode = rough;
  const n = T.normalWorld, v = T.normalize(T.cameraPosition.sub(T.positionWorld)), nv = T.saturate(T.dot(n, v)), r = T.reflect(v.negate(), n);
  const uv = T.vec2(T.atan(r.z, r.x).mul(1 / (Math.PI * 2)).add(0.5), T.asin(T.clamp(r.y, -1, 1)).mul(1 / Math.PI).add(0.5));
  // Share of the sky a rough dielectric mirrors, after Karis.
  const q = T.vec4(-1, -0.0275, -0.572, 0.022).mul(rough).add(T.vec4(1, 0.0425, 1.04, -0.04)), a = T.min(q.x.mul(q.x), T.exp2(nv.mul(-9.28))).mul(q.x).add(q.y), share = a.mul(-1.04).add(q.z).mul(0.04).add(a.mul(1.04).add(q.w));
  m.emissiveNode = mirror.map.sample(uv).level(rough.mul(6).add(1)).rgb.mul(mirror.power).mul(share.mul(0.8)).add(around(n, r).mul(T.diffuseColor.rgb)); return m;
}
