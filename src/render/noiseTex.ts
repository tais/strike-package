import * as THREE from 'three/webgpu';

/** One tiling texture with four kinds of noise, used for ground, water and cloud detail. */
export function makeNoiseTexture(size = 512): { noise: THREE.DataTexture; waves: THREE.DataTexture } {
  const lattice = (cells: number, seed: number) => {
    const g = new Float32Array(cells * cells);
    let r = seed; for (let i = 0; i < g.length; i++) { r = (r * 16807) % 2147483647; g[i] = r / 2147483647; }
    return (x: number, y: number) => {
      const fx = x * cells, fy = y * cells, xi = Math.floor(fx), yi = Math.floor(fy);
      const tx = fx - xi, ty = fy - yi, u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
      const at = (a: number, b: number) => g[((b % cells) + cells) % cells * cells + ((a % cells) + cells) % cells];
      return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
    };
  };
  const fbm = (base: number, oct: number, seed: number) => {
    const ls = Array.from({ length: oct }, (_, i) => lattice(base << i, seed + i * 77));
    return (x: number, y: number) => { let a = 0.5, s = 0, n = 0; for (const l of ls) { s += a * l(x, y); n += a; a *= 0.55; } return s / n; };
  };
  const f1 = fbm(8, 6, 11), f2 = fbm(4, 5, 401), f3 = fbm(32, 4, 97), f4 = fbm(3, 6, 733);
  const d = new Uint8Array(size * size * 4), h = new Float32Array(size * size);
  const st = (v: number) => Math.max(0, Math.min(255, ((v - 0.5) * 1.9 + 0.5) * 255));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    d[i * 4] = st(f1(u, v)); d[i * 4 + 1] = st(f2(u, v)); d[i * 4 + 2] = st(f3(u, v)); d[i * 4 + 3] = st(f4(u, v));
    h[i] = 1 - Math.abs(f1(u, v) - 0.5) * 2.4 + f3(u, v) * 0.35;
  }
  const w = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, r = y * size + ((x + 1) % size), u = ((y + 1) % size) * size + x;
    const nx = (h[i] - h[r]) * 9, ny = (h[i] - h[u]) * 9, l = Math.hypot(nx, ny, 1);
    w[i * 4] = (nx / l * 0.5 + 0.5) * 255; w[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; w[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; w[i * 4 + 3] = st(h[i] * 0.6);
  }
  const mk = (a: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(a, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
  };
  return { noise: mk(d), waves: mk(w) };
}
