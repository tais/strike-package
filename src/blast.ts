/**
 * Explosions, worked out sample by sample. Two things make a blast sound like one, and not like something heavy that falls on the ground:
 * it holds its strength for a moment before it dies away, and there is no tone in it anywhere. A bass note that drops is a drum.
 * The deep boom is made apart (`boom()`), so the two can be mixed and don't squash each other.
 */
export interface Blast {
  /** The roar closes from `bright` to `dark` hertz, in about `close` seconds. */
  bright: number; dark: number; close: number;
  /** Seconds at full strength, seconds for each 9 dB after that, and how much keeps rolling on for much longer. */
  hold: number; fade: number; tail: number;
  /** How loud the roar is. The boom has to lead, so it stays well under it. */
  roar: number;
  /** The ragged edges, and how hard all of it is pushed: an explosion is louder than any ear or microphone can take. */
  grit: number; drive: number;
  /** The deep boom: how loud, its pitch in hertz, how much rings an octave higher, how hard the first push is, and how many seconds it holds and fades. */
  deep: number; low: number; over: number; kick: number; stay: number; sink: number;
  /** Thunder that rolls away behind it. */
  thunder: number;
  /** Leave it as uneven as chance made it. */
  rough?: boolean;
}
/** The owner picked this one by ear. */
export const BLAST: Blast = { bright: 1900, dark: 200, close: 0.12, hold: 0.08, fade: 0.2, tail: 0.2, roar: 0.85, grit: 0.1, drive: 2, deep: 1.9, low: 56, over: 1.3, kick: 2.2, stay: 0.16, sink: 0.32, thunder: 2 };
/** The boom under a bomb from our B-52s. The owner likes these, and the other explosions follow them: leave them alone. */
export const BOMB: Blast = { ...BLAST, low: 60, over: 0.9, kick: 1.7, stay: 0.13, sink: 0.27, rough: true };
/**
 * One blow, and from there only down. Noise swells and sinks by chance, and when it did that half a second after the hit it sounded like a second explosion.
 * So this takes how loud it is every hundredth of a second, finds the falling line that fits best, and turns the sound to that line. What is quicker stays as ragged as it was.
 */
function settle(d: Float32Array, R: number) {
  const w = Math.floor(R * 0.01), n = Math.floor(d.length / w), e = new Float32Array(n), db = new Float32Array(n); for (let i = 0; i < n; i++) { let q = 0; for (let j = 0; j < w; j++) q += d[i * w + j] ** 2; e[i] = q / w; }
  for (let i = 0; i < n; i++) { let q = 0, k = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { q += e[j]; k++; } db[i] = Math.log(q / k + 1e-9) / 2; }
  // Neighbours that rise are averaged until nothing rises any more.
  const runs: { sum: number; n: number }[] = []; for (const v of db) { let r = { sum: v, n: 1 }; while (runs.length && runs[runs.length - 1].sum / runs[runs.length - 1].n < r.sum / r.n) { const q = runs.pop()!; r = { sum: r.sum + q.sum, n: r.n + q.n }; } runs.push(r); }
  const gain = new Float32Array(n + 1); let i = 0; for (const r of runs) for (let k = 0; k < r.n; k++, i++) gain[i] = Math.exp(Math.max(-1.6, Math.min(1.1, r.sum / r.n - db[i]))); gain[n] = gain[n - 1];
  for (let j = 0; j < d.length; j++) { const at = Math.max(0, Math.min(n - 1, j / w - 0.5)), a = Math.floor(at); d[j] *= gain[a] + (gain[a + 1] - gain[a]) * (at - a); }
}
/** Even it out, fade the last bit, and make the loudest point 1. */
function finish(d: Float32Array<ArrayBuffer>, R: number, sec: number, peak: number, B: Blast) {
  if (!B.rough) { settle(d, R); settle(d, R); peak = 0; for (const v of d) peak = Math.max(peak, Math.abs(v)); }
  const out = Math.min(d.length, Math.floor(R * sec)); for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, (d.length - i) / out) / peak; return d;
}
/** One explosion. `s` is its size: 1 for a shell or a truck, 2.5 for a fuel dump. No two are the same. */
export function blast(R: number, B: Blast, s: number, rnd = Math.random): Float32Array<ArrayBuffer> {
  const hold = B.hold * s ** 0.7, fade = B.fade * s ** 0.85, close = B.close * s ** 0.8, bright = B.bright / s ** 0.25, dark = B.dark / s ** 0.35, d = new Float32Array(Math.floor(R * Math.min(4.6, hold + fade * 9)));
  // The same blow comes back from the ground, so soon that it melts into one. Later than about a twentieth of a second, the ear hears a second explosion.
  const again = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => ({ t: 0.008 + rnd() * 0.034, v: 0.35 + rnd() * 0.45 })), wave = 0.0045 * s ** 0.6;
  let a = 0, b = 0, k = 0, comp = 1, gust = 0.5, to = 0.5, spike = 0, env = 0, peak = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / R, n = rnd() * 2 - 1;
    if (i % 32 === 0) {
      let open = Math.exp(-t / close), e = t < hold ? 1 : Math.exp(-(t - hold) / fade);
      for (const q of again) if (t >= q.t) { const u = Math.exp(-(t - q.t) / (close * 0.45)); open += q.v * 0.5 * u; e += q.v * 0.6 * u; }
      env = (e + B.tail * Math.exp(-t / (fade * 3))) * Math.min(1, (i + 32) / (R * 0.0015)); const hz = dark + (bright - dark) * Math.min(1, open); k = 1 - Math.exp((-2 * Math.PI * hz) / R);
      // A closing filter takes strength away as well. Give most of that back, or the roar is gone before it is heard.
      comp = (3000 / hz) ** 0.42;
      if (rnd() < (32 / R) * 16) to = 0.3 + rnd() * 0.7; gust += (to - gust) * (32 / R) * 45;
    }
    a += (n - a) * k; b += (a - b) * k;
    if (rnd() < (70 * env) / R) spike = (rnd() < 0.7 ? 1 : -1) * (0.4 + rnd() * 0.6); spike *= 0.985;
    const front = t < wave * 8 ? (1 - t / wave) * Math.exp(-t / wave) * 1.6 : 0;
    const y = Math.tanh(B.drive * (front + b * comp * env * (0.55 + 0.75 * gust) * 1.5 + spike * B.grit * env));
    d[i] = y; peak = Math.max(peak, Math.abs(y));
  }
  return finish(d, R, 0.25, peak, B);
}
/**
 * The boom under it. One hard push of air, and then deep noise that rings around `low` hertz and an octave above, and rolls away slowly. It never slides down in pitch.
 * It is pushed until it bends: that adds overtones, and those are what you hear of it on small speakers, which can't play the bass itself.
 */
export function boom(R: number, B: Blast, s: number, rnd = Math.random): Float32Array<ArrayBuffer> {
  const hz = B.low / s ** 0.3, hold = B.stay * s ** 0.8, fade = B.sink * s ** 0.8, d = new Float32Array(Math.floor(R * Math.min(5.5, hold + fade * 6))), ring = (f: number, wide: number) => { const r = Math.exp((-Math.PI * wide) / R), c = 2 * r * Math.cos((2 * Math.PI * f) / R), g = Math.sqrt(1 - r * r) * Math.sin((2 * Math.PI * f) / R) * 2; let y1 = 0, y2 = 0; return (x: number) => { const y = x * g + c * y1 - r * r * y2; y2 = y1; y1 = y; return y; }; };
  const one = ring(hz, 34), two = ring(hz * 1.9, 60); let peak = 0;
  for (let i = 0; i < 9000; i++) { const n = rnd() * 2 - 1; one(n); two(n); }
  for (let i = 0; i < d.length; i++) {
    const t = i / R, n = rnd() * 2 - 1, e = t < hold ? 1 : Math.exp(-(t - hold) / fade), push = t < 3 / hz ? Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * hz * 0.9) * B.kick : 0;
    // The hit is twice as strong as what rolls on after it. Without that it drones.
    d[i] = Math.tanh(2.4 * (push + (one(n) * 1.5 + two(n) * B.over) * e * Math.min(1, 0.35 + t * hz * 0.5))) * (0.42 + 0.58 * Math.exp(-t / (hold * 1.3))); peak = Math.max(peak, Math.abs(d[i]));
  }
  return finish(d, R, 0.4, peak, B);
}
