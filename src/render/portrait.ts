import * as THREE from 'three/webgpu';

/**
 * A picture of a jet for the briefing, drawn on the processor from the same
 * model that flies. It needs no graphics card, so it looks the same everywhere.
 */
const pixels = new WeakMap<object, ImageData>();
function texels(t: THREE.Texture | null | undefined): ImageData | null {
  const im = t?.image as HTMLCanvasElement | undefined; if (!im?.getContext) return null;
  if (!pixels.has(im)) pixels.set(im, im.getContext('2d')!.getImageData(0, 0, im.width, im.height));
  return pixels.get(im)!;
}

export function portrait(root: THREE.Object3D, out: HTMLCanvasElement) {
  const S = 2, W = out.width * S, H = out.height * S;
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1); root.updateMatrixWorld(true);
  const dir = new THREE.Vector3(-0.8, 0.34, -1).normalize(), right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
  const sun = new THREE.Vector3(-0.25, 0.9, -0.35).normalize(), half = sun.clone().add(dir).normalize();
  const tris: { p: Float32Array; n: Float32Array; uv: Float32Array | null; ix: ArrayLike<number>; tex: ImageData | null; col: [number, number, number]; gloss: number }[] = [];
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || !m.visible) return;
    const mat = m.material as THREE.MeshStandardNodeMaterial; if (mat.transparent) return;
    const g = m.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), p = new Float32Array(P.count * 3), n = new Float32Array(P.count * 3);
    nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); const a = v.dot(right), b = v.dot(up), c = v.dot(dir); p.set([a, b, c], i * 3);
      if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b;
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); n.set([v.x, v.y, v.z], i * 3);
    }
    const c = mat.color.clone().convertLinearToSRGB();
    tris.push({ p, n, uv: U ? (U.array as Float32Array) : null, ix: g.index ? g.index.array : [...Array(P.count).keys()], tex: texels(mat.map), col: [c.r * 255, c.g * 255, c.b * 255], gloss: (mat as THREE.MeshPhysicalNodeMaterial).clearcoat ? 1 : 0.12 });
  });
  const k = Math.min((W * 0.94) / (x1 - x0), (H * 0.9) / (y1 - y0)), ox = W / 2 - (k * (x0 + x1)) / 2, oy = H / 2 + (k * (y0 + y1)) / 2;
  const depth = new Float32Array(W * H).fill(-1e9), rgb = new Uint8ClampedArray(W * H * 4);
  for (const t of tris) for (let i = 0; i < t.ix.length; i += 3) {
    const a = t.ix[i], b = t.ix[i + 1], c = t.ix[i + 2];
    const ax = ox + k * t.p[a * 3], ay = oy - k * t.p[a * 3 + 1], bx = ox + k * t.p[b * 3], by = oy - k * t.p[b * 3 + 1], cx = ox + k * t.p[c * 3], cy = oy - k * t.p[c * 3 + 1];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(area) < 1e-6) continue;
    const X0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), X1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), Y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), Y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const w1 = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area, w2 = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area, w0 = 1 - w1 - w2;
      if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
      const z = w0 * t.p[a * 3 + 2] + w1 * t.p[b * 3 + 2] + w2 * t.p[c * 3 + 2], q = y * W + x; if (z <= depth[q]) continue;
      depth[q] = z;
      let nx = w0 * t.n[a * 3] + w1 * t.n[b * 3] + w2 * t.n[c * 3], ny = w0 * t.n[a * 3 + 1] + w1 * t.n[b * 3 + 1] + w2 * t.n[c * 3 + 1], nz = w0 * t.n[a * 3 + 2] + w1 * t.n[b * 3 + 2] + w2 * t.n[c * 3 + 2];
      const l = (Math.hypot(nx, ny, nz) || 1) * (nx * dir.x + ny * dir.y + nz * dir.z < 0 ? -1 : 1); nx /= l; ny /= l; nz /= l;
      const lit = 0.42 + 0.2 * ny + 0.78 * Math.max(0, nx * sun.x + ny * sun.y + nz * sun.z), sp = Math.pow(Math.max(0, nx * half.x + ny * half.y + nz * half.z), t.gloss > 0.5 ? 60 : 14) * 210 * t.gloss;
      let r = t.col[0], g = t.col[1], bl = t.col[2];
      if (t.tex && t.uv) {
        const u = w0 * t.uv[a * 2] + w1 * t.uv[b * 2] + w2 * t.uv[c * 2], vv = w0 * t.uv[a * 2 + 1] + w1 * t.uv[b * 2 + 1] + w2 * t.uv[c * 2 + 1], d = t.tex;
        const j = (Math.min(d.height - 1, Math.max(0, ((1 - vv) * d.height) | 0)) * d.width + Math.min(d.width - 1, Math.max(0, (u * d.width) | 0))) * 4; r = d.data[j]; g = d.data[j + 1]; bl = d.data[j + 2];
      }
      rgb[q * 4] = r * lit * 1.06 + sp; rgb[q * 4 + 1] = g * lit * 1.02 + sp; rgb[q * 4 + 2] = bl * lit * 0.97 + sp; rgb[q * 4 + 3] = 255;
    }
  }
  const big = document.createElement('canvas'); big.width = W; big.height = H; big.getContext('2d')!.putImageData(new ImageData(rgb, W, H), 0, 0);
  const c = out.getContext('2d')!; c.clearRect(0, 0, out.width, out.height); c.imageSmoothingQuality = 'high'; c.drawImage(big, 0, 0, out.width, out.height);
}
