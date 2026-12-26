import * as THREE from 'three/webgpu';
import { canvasTexture } from './models/kit.ts';
import { skyTerms } from './light.ts';

/** Sky light for reflections: warm low sun on the left, blue overhead, hazy horizon, earth below. */
const SKY = {
  day: null,
  // Moon high on the right over a clear, cold sky.
  night: { bands: [[0, '#070d1a'], [0.3, '#101b30'], [0.47, '#22314a'], [0.5, '#1c2839'], [0.53, '#10161d'], [1, '#080b10']], disc: [770, 120, 60, '#e8f0ff', 'rgba(170,200,255,0.75)', 'rgba(110,150,220,0)'], cloud: 'rgba(120,145,185,0.16)' },
  // Sun just above the horizon, ahead and to the left.
  dusk: { bands: [[0, '#3a5480'], [0.28, '#7e8caa'], [0.42, '#d9a487'], [0.49, '#ffbf80'], [0.5, '#c98a62'], [0.53, '#4a4440'], [1, '#2a2a2c']], disc: [170, 190, 100, '#fff2d8', 'rgba(255,205,140,0.95)', 'rgba(255,150,90,0)'], cloud: 'rgba(255,190,150,0.45)' },
} as const;
const made = new Map<string, Sky>();
/** `env` lights the aircraft, `terms` the country, and `flat` is the picture that water mirrors. */
export interface Sky { env: THREE.Texture; terms: THREE.Vector3[]; flat: THREE.Texture }

export function makeSky(renderer: THREE.WebGPURenderer, kind: keyof typeof SKY = 'day'): Sky {
  const old = made.get(kind); if (old) return old;
  const k = SKY[kind];
  const tex = canvasTexture(1024, 512, (c) => {
    if (k) {
      const g = c.createLinearGradient(0, 0, 0, 512); for (const [o, col] of k.bands) g.addColorStop(o, col); c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
      for (let i = 0; i < 22; i++) { const x = (i * 397) % 1024, y = 110 + ((i * 53) % 120), r = 40 + ((i * 31) % 70), q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, k.cloud); q.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = q; c.save(); c.translate(0, y); c.scale(1, 0.3); c.translate(0, -y); c.fillRect(x - r, y - r, r * 2, r * 2); c.restore(); }
      const [x, y, r, a, b, e] = k.disc, s = c.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, a); s.addColorStop(0.2, b); s.addColorStop(1, e); c.fillStyle = s; c.fillRect(x - r, y - r, r * 2, r * 2);
      return;
    }
    const g = c.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#4d7fb8'); g.addColorStop(0.3, '#8fb4d4'); g.addColorStop(0.47, '#e6dfcf'); g.addColorStop(0.5, '#cfc6b2');
    g.addColorStop(0.53, '#5e6a55'); g.addColorStop(1, '#2e3830');
    c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 26; i++) {
      const x = (i * 397) % 1024, y = 90 + ((i * 53) % 120), r = 40 + ((i * 31) % 70);
      const q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,252,246,0.55)'); q.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = q; c.save(); c.translate(0, y); c.scale(1, 0.35); c.translate(0, -y); c.fillRect(x - r, y - r, r * 2, r * 2); c.restore();
    }
    const s = c.createRadialGradient(250, 130, 0, 250, 130, 90); s.addColorStop(0, '#fff'); s.addColorStop(0.18, 'rgba(255,246,225,0.95)'); s.addColorStop(1, 'rgba(255,230,190,0)');
    c.fillStyle = s; c.fillRect(150, 30, 200, 200);
  });
  const flat = tex.clone(); flat.wrapS = THREE.RepeatWrapping; flat.generateMipmaps = true; flat.minFilter = THREE.LinearMipmapLinearFilter; flat.needsUpdate = true;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer);
  const out: Sky = { env: pm.fromEquirectangular(tex).texture, terms: skyTerms(tex.image as HTMLCanvasElement), flat }; made.set(kind, out); return out;
}
