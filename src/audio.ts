import { BLAST, BOMB, blast, boom } from './blast.ts';
import type { World } from './sim/world.ts';
import { clamp } from './sim/math.ts';
import { wear } from './sim/engines.ts';
import type { JetId } from './sim/data.ts';

/**
 * How each engine sounds from behind. `hiss` and `roar` are filter pitches, `whine` the fan tones in hertz,
 * `beat` how far apart two engines run, and `crackle` the tearing sound of a lit afterburner.
 */
const ENGINES: Record<JetId, { hiss: number; hissVol: number; roar: number; roarVol: number; whine: number[]; whineVol: number; beat: number; crackle: number }> = {
  // One very large engine: deep and heavy, little whistle.
  f35a: { hiss: 300, hissVol: 0.12, roar: 92, roarVol: 0.3, whine: [610], whineVol: 0.007, beat: 0, crackle: 0.34 },
  // One smaller engine: higher and sharper.
  f16v: { hiss: 470, hissVol: 0.14, roar: 138, roarVol: 0.2, whine: [1180], whineVol: 0.012, beat: 0, crackle: 0.26 },
  // Two of them, never quite in step, so the sound throbs.
  f15ex: { hiss: 400, hissVol: 0.15, roar: 118, roarVol: 0.27, whine: [980], whineVol: 0.01, beat: 5.5, crackle: 0.32 },
  // Two smaller engines close together: sharper than the F-15, with a quicker throb.
  fa18e: { hiss: 450, hissVol: 0.145, roar: 128, roarVol: 0.24, whine: [1090], whineVol: 0.012, beat: 8, crackle: 0.31 },
  // Two big engines set wide apart: the F-15's growl, slower and heavier.
  f14d: { hiss: 380, hissVol: 0.15, roar: 108, roarVol: 0.29, whine: [860], whineVol: 0.011, beat: 3.8, crackle: 0.34 },
  // Turbofans with a big fan in front: hardly any roar, and a howl you hear before you see it.
  a10c: { hiss: 820, hissVol: 0.075, roar: 160, roarVol: 0.07, whine: [742, 1484, 2230], whineVol: 0.034, beat: 9, crackle: 0 },
};
/** How loud explosions are. */
const BANG = 0.45;
/** The warning receiver: searched, locked, missile on its way. Indexed by `World.threat`. */
const BEEPS = [null, { freq: 940, dur: 0.06, vol: 0.085, gap: 0.42 }, { freq: 940, dur: 0.06, vol: 0.12, gap: 0.2 }, { freq: 1250, dur: 0.045, vol: 0.18, gap: 0.085 }];
/** How loud guns are. */
const GUN = 0.5;
/**
 * One shot of a gun, the same way as in Whisper Mode. `crack` is the sharp edge, `tone` how bright the blast is in hertz and `decay` how long it lasts,
 * `thump` the pitch of the blow under it and `body` how heavy that is, `tail` how much of it rolls on over the land. `pace` is how many you hear each second:
 * fewer than the real gun fires, because at 100 a second they melt into a flat buzz.
 */
interface Shot { pace: number; crack: number; tone: number; decay: number; thump: number; body: number; tail: number; vol: number }
const GUNS: Record<string, Shot> = {
  m61: { pace: 38, crack: 0.62, tone: 3500, decay: 0.012, thump: 118, body: 0.55, tail: 0.13, vol: 0.44 },
  // Theirs: machine guns, four barrels on tracks, the 30 mm of a fighter or helicopter, and the cannon of a ship.
  mg: { pace: 8, crack: 0.75, tone: 2900, decay: 0.023, thump: 108, body: 0.65, tail: 0.18, vol: 0.32 }, zsu: { pace: 15, crack: 0.6, tone: 2500, decay: 0.018, thump: 98, body: 0.6, tail: 0.14, vol: 0.27 },
  jet: { pace: 13, crack: 0.7, tone: 3100, decay: 0.017, thump: 116, body: 0.5, tail: 0.14, vol: 0.3 }, ship: { pace: 14, crack: 0.5, tone: 2200, decay: 0.02, thump: 90, body: 0.75, tail: 0.2, vol: 0.27 },
};
/**
 * The other way: at the pace of the real gun, `rate` shots a second, so they run together into one long tear. The owner picked these two by ear, and the separate shots for the rest.
 * `roll` is how many seconds the burst rolls on over the land.
 */
interface Tear { rate: number; crack: number; tone: number; decay: number; thump: number; body: number; roll: number; vol: number }
const TEARS: Record<string, Tear> = {
  gau22: { rate: 55, crack: 0.65, tone: 2700, decay: 0.012, thump: 92, body: 0.75, roll: 0.22, vol: 0.5 },
  gau8: { rate: 65, crack: 0.5, tone: 1900, decay: 0.014, thump: 64, body: 1.2, roll: 0.55, vol: 0.66 },
};
/** A gun of that kind while it fires. */
interface Burst { key: string; s: AudioBufferSourceNode; g: GainNode; t0: number }
/**
 * The woosh of a motor that lights and tears away: air that opens from `low` to `top` hertz in `rise` seconds and closes again while it leaves.
 * `fade` is how slowly that goes, `hiss` the sharp air on top and `body` the weight under it. It swells and never cracks: a missile is pushed off, not shot.
 */
interface Woosh { rise: number; low: number; top: number; fade: number; hiss: number; body: number }
/** The owner picked these by ear: a deep, long one for a real missile (AIM-120), a short, sharp one for a rocket (APKWS) and for most of what comes at you. */
const MISSILE: Woosh = { rise: 0.15, low: 230, top: 1650, fade: 0.48, hiss: 0.28, body: 1.1 }, ROCKET: Woosh = { rise: 0.09, low: 420, top: 2300, fade: 0.26, hiss: 0.45, body: 0.55 };
/** Explosions come in three sizes, each with a few that differ. */
const SIZES = [1, 1.6, 2.6];
/**
 * A shell that hits the jet: the `snap` at the front, the skin that tears (`rip`, `air` for how bright that is in hertz and `sec` for how long), and the `punch` of the blow.
 * No tones in it: with metal ringing along it went ping, and with a low tone it was a dull knock.
 */
const HOLE = { snap: 0.62, rip: 0.62, air: 1050, sec: 0.042, punch: 0.66 };
const FOES: Record<string, string> = { technical: 'mg', boat: 'mg', zsu: 'zsu', ship: 'ship' };

/** Every sound is synthesised, so there is nothing to download or license. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode; private noise!: AudioBuffer;
  private engine!: { g: GainNode; f: BiquadFilterNode; roar: GainNode; rf: BiquadFilterNode; crackle: GainNode; hum: GainNode }; private fans: { o: OscillatorNode; base: number; g: GainNode; vol: number }[] = [];
  private guns!: GainNode; private takes = new Map<string, AudioBuffer[]>(); private take = 0; private due = 0; private tears = new Map<string, { loop: AudioBuffer; end: AudioBuffer }>(); private own: Burst | null = null; private echoing: GainNode | null = null; private motors = 0; private lastMotor = 0; private foe: { by: string; t0: number; last: number; due: number } | null = null; private calm = 0;
  private tone!: { o: OscillatorNode; g: GainNode }; private growl!: { o: OscillatorNode; g: GainNode };
  private jet: JetId = 'f35a'; private weapon = 'gau22'; private mix!: GainNode; private echo = false;
  private bang!: GainNode; private deep!: GainNode; private alarm!: GainNode; private duck!: GainNode; private room!: GainNode; private brown!: AudioBuffer; private crack!: AudioBuffer; private tear!: AudioBuffer; private roll!: AudioBuffer; private still!: AudioBuffer; private booms = 0; private blasts: { air: AudioBuffer; deep: AudioBuffer }[][] = []; private bombs: AudioBuffer[] = []; private rolling: { g: AudioParam; vol: number; end: number }[] = [];
  private lastBoom = 0; private lastHit = 0; private ping = 0; private held = 0; private lastBomb = 0; private thunder = 0;
  muted = false;

  /** Browsers only allow sound after a click or key press. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    // The last step before the speakers: leaves everything below 0.6 alone and bends the rest, so nothing goes over the top and crackles.
    const top = c.createGain(), limit = c.createWaveShaper(), bend = new Float32Array(2049); top.gain.value = 0.4; for (let i = 0; i < 2049; i++) { const x = (i - 1024) / 1024 / 0.4, a = Math.abs(x); bend[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); } limit.curve = bend; top.connect(limit).connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.connect(top);
    // Explosions have their own way out. The compressor above would flatten the crack that makes a bang a bang, so these are only rounded off at the very top.
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; this.out.connect(comp);
    // Warnings go round the compressor too: in there, every burst of the cannon pushed them down just when they mattered.
    this.alarm = c.createGain(); this.alarm.gain.value = this.muted ? 0 : 0.8; this.alarm.connect(top);
    // Engines and gun go through their own fader, so a voice can be heard over them.
    this.mix = c.createGain(); this.duck = c.createGain(); this.mix.connect(this.duck).connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Rumble: noise with far more low than high in it.
    this.brown = c.createBuffer(1, c.sampleRate * 4, c.sampleRate); const bd = this.brown.getChannelData(0); let low = 0; for (let i = 0; i < bd.length; i++) { low = (low + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = low * 3.5; }
    this.shocks(c); this.forge();
    const round = c.createWaveShaper(), curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) curve[i] = Math.tanh(((i - 512) / 512) * 2.6) * 0.8; round.curve = curve; round.oversample = '2x';
    this.bang = c.createGain(); this.bang.gain.value = this.muted ? 0 : BANG; this.bang.connect(round).connect(top);
    // The bass has a way out of its own. Together, it squashed the blast and all that was left was a bump.
    const under = c.createWaveShaper(); under.curve = curve; under.oversample = '2x'; this.deep = c.createGain(); this.deep.gain.value = this.muted ? 0 : BANG; this.deep.connect(under).connect(top);
    // The open air answers late and dull: a tail made of fading noise, longer between mountains.
    const tail = c.createConvolver(), L = Math.floor(c.sampleRate * 2.6), ir = c.createBuffer(2, L, c.sampleRate);
    for (const ch of [0, 1]) { const q = ir.getChannelData(ch); let y = 0; for (let i = 0; i < L; i++) { const k = i / c.sampleRate; y += (Math.random() * 2 - 1 - y) * (0.05 + 0.4 * Math.exp(-k * 5)); q[i] = y * Math.exp(-k * 2.3) * Math.min(1, k / 0.05); } }
    tail.buffer = ir; this.room = c.createGain(); this.room.gain.value = 0.3; this.room.connect(tail).connect(this.bang);
    const loop = (type: BiquadFilterType, freq: number, q = 0.7, to: AudioNode = this.mix) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(to); s.start(); return { f, g }; };
    const a = loop('lowpass', 420), b = loop('lowpass', 150, 1.2);
    // Crackle: sharp one-sided spikes, the shock waves inside a lit afterburner's roar.
    const spikes = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), sd = spikes.getChannelData(0); let v = 0;
    for (let i = 0; i < sd.length; i++) { if (Math.random() < 0.0042) v = -(0.35 + Math.random() * 0.65); v *= 0.955; sd[i] = v; }
    const cs = c.createBufferSource(); cs.buffer = spikes; cs.loop = true; const cf = c.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 160; const crackle = c.createGain(); crackle.gain.value = 0; cs.connect(cf).connect(crackle).connect(this.mix); cs.start();
    const hum = c.createGain(); hum.gain.value = 0; hum.connect(this.mix);
    this.engine = { g: a.g, f: a.f, roar: b.g, rf: b.f, crackle, hum };
    // Guns go round the compressor: in there, every burst pushed the engines down and lost its edge. They are only rounded off at the top, and a little of them comes back from the land.
    const dull = c.createWaveShaper(); dull.curve = curve; dull.oversample = '2x'; this.guns = c.createGain(); this.guns.gain.value = this.muted ? 0 : GUN; this.guns.connect(dull).connect(top); const hills = c.createGain(); hills.gain.value = 0.16; this.guns.connect(hills).connect(this.room);
    for (const k of ['mg', 'zsu', 'jet', 'ship']) this.record(k, GUNS[k], 3);
    // A heat seeker's growl when it sees something hot.
    const go = c.createOscillator(); go.type = 'sawtooth'; go.frequency.value = 118; const gl = c.createBiquadFilter(); gl.type = 'bandpass'; gl.frequency.value = 620; gl.Q.value = 1.6; const ggn = c.createGain(); ggn.gain.value = 0; go.connect(gl).connect(ggn).connect(this.out); go.start(); this.growl = { o: go, g: ggn };
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 1250; const g = c.createGain(); g.gain.value = 0; const of = c.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 2600; o.connect(of).connect(g).connect(this.alarm); o.start(); this.tone = { o, g };
    this.fit(this.jet, this.weapon, this.echo);
  }

  /** Set the sound of the jet being flown. In the mountains explosions come back off the walls. */
  fit(jet: JetId, gun: string, echo: boolean) {
    this.jet = jet; this.weapon = gun; this.echo = echo; const c = this.ctx; if (!c) return; if (TEARS[gun]) this.reel(gun); else this.record(gun, GUNS[gun], 5); this.due = 0; this.room.gain.value = echo ? 0.75 : 0.3;
    for (const f of this.fans) f.o.stop(); this.fans = [];
    const E = ENGINES[jet];
    E.whine.forEach((hz, i) => { for (const d of E.beat ? [-E.beat / 2, E.beat / 2] : [0]) { const o = c.createOscillator(); o.type = i ? 'sine' : 'triangle'; o.frequency.value = hz + d * (i + 1); const g = c.createGain(), vol = (E.beat ? 0.6 : 1) / (1 + i * 0.9); g.gain.value = vol; o.connect(g).connect(this.engine.hum); o.start(); this.fans.push({ o, base: hz + d * (i + 1), g, vol }); } });
  }
  /** Someone is talking: turn everything else down until they stop. */
  talk(on: boolean) {
    const c = this.ctx; if (!c) return; this.mix.gain.setTargetAtTime(on ? 0.5 : 1, c.currentTime, on ? 0.04 : 0.18); if (!this.muted) this.loud(on ? 0.62 : 1, on ? 0.04 : 0.18);
  }
  /** Explosions and guns together, from 0 to 1. */
  private loud(v: number, k: number) { const t = this.ctx!.currentTime; for (const q of [this.bang, this.deep]) q.gain.setTargetAtTime(v * BANG, t, k); this.guns.gain.setTargetAtTime(v * GUN, t, k); }
  toggleMute() { this.muted = !this.muted; if (this.ctx) { for (const q of [this.out, this.alarm]) q.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.03); this.loud(this.muted ? 0 : 1, 0.03); } return this.muted; }

  private burst(freq: number, to: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  private beep(freq: number, dur: number, vol: number, delay = 0, type: OscillatorType = 'sine', out = this.out) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.setValueAtTime(vol, t + dur - 0.01); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }

  /** What explosions are made of. Even noise that fades sounds like a drum; a real blast is ragged, so these are drawn once with all their cracks and lumps in them. */
  private shocks(c: AudioContext) {
    const R = c.sampleRate, rnd = Math.random, make = (sec: number, f: (i: number) => number) => { const b = c.createBuffer(1, Math.floor(R * sec), R), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = f(i); return b; };
    // The shock wave and its first echoes off the ground: a handful of hard spikes within a few hundredths of a second.
    const hits = [[0, 1], [0.0035, 0.6], [0.009, 0.75], [0.016, 0.45], [0.026, 0.5], [0.041, 0.3], [0.06, 0.22]]; let k = 0, kick = 0, tone = 0;
    this.crack = make(0.2, (i) => { while (k < hits.length && i >= hits[k][0] * R) kick = Math.max(kick, hits[k++][1]); kick *= Math.exp(-1 / (R * 0.0022)); tone += (rnd() * 2 - 1 - tone) * 0.7; return Math.tanh(tone * kick * 4); });
    // Torn air: noise that swells and sinks in slow, uneven gusts. It once tore open sixty times a second, and that is the pace of a rotary cannon: a few explosions in a row sounded like one.
    let gust = 0, open = 0; this.tear = make(3, () => { if (rnd() < 13 / R) gust = Math.max(gust, 0.3 + rnd() * 0.7); gust *= Math.exp(-1 / (R * 0.06)); open += (gust - open) / (R * 0.006); return Math.tanh((rnd() * 2 - 1) * (0.42 + open) * 1.6); });
    // Rolling thunder: rumble that swells and sinks, with some grit in it.
    let low = 0, mid = 0, swell = 0.5, to = 0.5; const thunder = (sec: number, least: number) => make(sec, () => { if (rnd() < 7 / R) to = least + rnd() * (1 - least); swell += (to - swell) * (9 / R); const n = rnd() * 2 - 1; low = (low + 0.02 * n) / 1.02; mid += (n - mid) * 0.07; return (low * 3.2 + mid * 0.55) * swell; });
    // Under a single explosion it has to be steady: a swell after the hit sounds like a second one.
    this.roll = thunder(5, 0.25); this.still = thunder(3, 0.8);
  }
  /** One layer of an explosion through a closing filter, straight to the bang's own way out. It starts at once and dies away in `fade` seconds for each 9 dB. */
  private layer(src: AudioBuffer, type: BiquadFilterType, from: number, to: number, t: number, rise: number, fade: number, vol: number, wet = 0, out = this.bang) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), once = src === this.crack; s.buffer = src; s.loop = !once; s.playbackRate.value = 0.88 + Math.random() * 0.24; f.type = type; f.frequency.setValueAtTime(from, t); f.frequency.setTargetAtTime(to, t + rise, fade * 1.5);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + rise); g.gain.setTargetAtTime(0, t + rise, fade); s.connect(f).connect(g); g.connect(out); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.room); }
    s.start(t, once ? 0 : Math.random() * src.duration); s.stop(t + rise + fade * 7);
  }
  /** Make the explosions: one of each size at once, and the rest one by one while the menu is up, so nothing stalls. */
  private forge(B = BLAST) {
    const c = this.ctx!, put = (d: Float32Array<ArrayBuffer>, R: number) => { const b = c.createBuffer(1, d.length, R); b.copyToChannel(d, 0); return b; }, sets: typeof this.blasts = (this.blasts = SIZES.map(() => []));
    const add = (i: number) => { sets[i].push({ air: put(blast(32000, B, SIZES[i]), 32000), deep: put(boom(12000, B, SIZES[i]), 12000) }); }; SIZES.forEach((_, i) => add(i)); for (let n = 0; n < 6; n++) setTimeout(() => add(n % 3), 150 + n * 60);
    this.bombs = [0, 1, 2].map(() => put(boom(12000, BOMB, SIZES[1]), 12000));
  }
  /**
   * An explosion (`blast.ts`): a blast that tears the air and a deep boom under it, each with its own way out. Far away the blast goes dull and soft, as air swallows high sounds first, and the boom is what is left.
   */
  boom(size: number, dist: number, B = BLAST) {
    const c = this.ctx; if (!c) return; const now = c.currentTime, small = size < 1.6; this.booms *= Math.exp((this.lastBoom - now) / 0.55); if (now - this.lastBoom < (small ? 0.13 : 0.05) || (small && this.booms > 4) || this.booms > 9) { this.booms *= Math.exp((now - this.lastBoom) / 0.55); return; } this.lastBoom = now;
    // The more that are still going off, the softer the next one, or a busy arcade fight piles up into one wall of noise.
    const crowd = 1 / (1 + 0.62 * Math.max(0, this.booms - 0.3)), near = clamp(1.2 - dist / 480, 0.1, 1), big = clamp(size / 3.4, 0.12, 1.15), v = clamp(0.1 + size * 0.145, 0.14, 0.62) * crowd, t = now + Math.min(0.26, dist / 1500);
    this.booms++; const i = size < 1.35 ? 0 : size < 2.2 ? 1 : 2, set = this.blasts[i], q = set[Math.floor(Math.random() * set.length)], rate = clamp((SIZES[i] / size) ** 0.3, 0.8, 1.15) * (0.92 + Math.random() * 0.16);
    // A new one pushes what still rolls on from the others down. So every hit stands out, and a crowd of them never becomes a wall of rumble.
    this.rolling = this.rolling.filter((o) => o.end > now); for (const o of this.rolling) { o.vol *= 1 - 0.7 * Math.min(1, (v * near * 1.6) / o.vol); o.g.setTargetAtTime(o.vol, t, 0.07); }
    const play = (b: AudioBuffer, vol: number, to: AudioNode, hz: number, wet: number) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate; f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = hz; g.gain.setValueAtTime(vol, now); this.rolling.push({ g: g.gain, vol, end: t + b.duration / rate }); s.connect(f).connect(g).connect(to); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.room); } s.start(t); };
    play(q.air, v * near * 1.25 * B.roar, this.bang, 700 + 14000 * near * near, 0.5); play(q.deep, v ** 0.75 * near ** 0.7 * 1.05 * B.deep, this.deep, 1600, 0);
    // The thunder of the B-52s' bombs, and like there it is one roll for all that go off together.
    if (now - this.thunder > 0.4 || size > 2) { this.thunder = now; this.layer(this.still, 'lowpass', 360, 80, t, 0.05, 0.34 + 0.16 * size, v * near ** 0.7 * B.thunder, 0.5); }
    if (size >= 1.4) {
      // A big one close by drowns the engines for a moment, which makes it sound far louder than it is.
      const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - 0.6 * near * Math.min(1, big), t, 0.012); d.setTargetAtTime(1, t + 0.22 + 0.2 * big, 0.28);
    }
    if (this.echo && size > 0.9) { this.layer(this.roll, 'lowpass', 700, 160, t + 0.5, 0.05, 0.3, v * near * 0.4); this.layer(this.roll, 'lowpass', 420, 110, t + 1.05, 0.08, 0.4, v * near * 0.25); }
  }
  /**
   * A bomb from a bomber, one of a long string. No crack: a deep, slow blow, dull earth thrown up, and thunder that keeps rolling as long as they fall.
   * They come too fast for the brake in `boom()`: with it, a carpet of bombs sounded like a rattle.
   */
  bomb(dist: number) {
    const c = this.ctx; if (!c) return; const now = c.currentTime; if (now - this.lastBomb < 0.1) return; this.lastBomb = now;
    const near = clamp(1.3 - dist / 650, 0.15, 1), t = now + Math.min(0.26, dist / 1500), pitch = 0.86 + Math.random() * 0.28, v = near * (0.68 + Math.random() * 0.18);
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.bombs[Math.floor(Math.random() * this.bombs.length)]; s.playbackRate.value = pitch * 0.85; g.gain.setValueAtTime(v * 0.6, t); g.gain.setTargetAtTime(0, t + 0.12, 0.3); s.connect(g).connect(this.deep); s.start(t); s.stop(t + 1.7);
    this.layer(this.brown, 'lowpass', 190, 52, t, 0.008, 0.15, v * 1.7, 0, this.deep);
    this.layer(this.tear, 'lowpass', 780 * pitch, 150, t, 0.006, 0.13, v * 0.6, 0.5);
    if (now - this.thunder > 0.45) { this.thunder = now; this.layer(this.roll, 'lowpass', 340, 80, t + 0.05, 0.16, 0.7, near * 1.1, 0.5); const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - 0.5 * near, t, 0.03); d.setTargetAtTime(1, t + 0.7, 0.4); }
  }
  /** A missile leaves. Somebody else's is only heard nearby: the warning receiver already tells of it. The more that leave at once the softer they get, or a salvo in arcade mode drowns everything. */
  launch(own: boolean, dist: number, big = false, W = big ? MISSILE : ROCKET) {
    const c = this.ctx, near = own ? 1 : clamp(1.15 - dist / 330, 0, 1); if (!c || near < 0.04) return; const t = c.currentTime; this.motors *= Math.exp((this.lastMotor - t) / 0.6); this.lastMotor = t; const v = ((own ? 0.32 : 0.23) * near) / (1 + 0.55 * this.motors), k = 0.92 + Math.random() * 0.16; this.motors++;
    const air = (src: AudioBuffer, type: BiquadFilterType, q: number, low: number, top: number, end: number, vol: number, rise: number, fade: number, out: AudioNode, wet = 0) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = src; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(low * k, t); f.frequency.exponentialRampToValueAtTime(top * k, t + rise * 1.3); f.frequency.setTargetAtTime(end * k, t + rise * 1.3, fade * 1.1);
      // A curve that starts slowly, so there is no click at the front.
      const up = new Float32Array(33); for (let i = 0; i < 33; i++) up[i] = vol * Math.sin((i / 32) * Math.PI * 0.5) ** 2; g.gain.setValueCurveAtTime(up, t, rise); g.gain.setTargetAtTime(0, t + rise * 1.05, fade);
      s.connect(f).connect(g).connect(out); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.room); } s.start(t, Math.random() * src.duration); s.stop(t + rise + fade * 7);
    };
    air(this.noise, 'bandpass', 0.8, W.low, W.top, W.low * 1.1, v * 1.5, W.rise, W.fade, this.bang, 0.4); air(this.tear, 'lowpass', 0.5, W.low * 1.5, W.top * 1.1, W.low, v * 0.55, W.rise * 1.2, W.fade * 1.15, this.bang, 0.3);
    air(this.noise, 'highpass', 0.5, 2600, 4600, 3200, v * W.hiss, W.rise * 0.8, W.fade * 0.5, this.bang); air(this.brown, 'lowpass', 0.7, 120, 300, 90, v * W.body * 1.6, W.rise, W.fade * 1.1, this.deep);
  }
  /** Something solid: tones that ring for a blink, all at once and without a run-up. Metal has several that don't fit together. */
  private knock(tones: [hz: number, sec: number, vol: number][], delay = 0) {
    const c = this.ctx!, t = c.currentTime + delay; for (const [hz, sec, vol] of tones) { const o = c.createOscillator(), g = c.createGain(), k = 0.97 + Math.random() * 0.06; o.frequency.setValueAtTime(hz * k * 1.25, t); o.frequency.exponentialRampToValueAtTime(hz * k, t + 0.012); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.0012); g.gain.setTargetAtTime(0, t + 0.0012, sec / 3); o.connect(g).connect(this.bang); o.start(t); o.stop(t + sec * 2 + 0.02); }
  }
  /** The hooks let go of a bomb: a clack, the kick that pushes it off, and the hooks falling back. */
  release() { const c = this.ctx; if (!c) return; this.layer(this.crack, 'bandpass', 2300, 1500, c.currentTime, 0.0004, 0.012, 0.2); this.knock([[74, 0.14, 0.2], [148, 0.07, 0.11], [860, 0.035, 0.05], [1370, 0.025, 0.035]]); this.knock([[1130, 0.03, 0.035], [330, 0.05, 0.05]], 0.075); }
  /** Steam and the thump of the catapult; then tyres, the wire paying out and the jet coming to a stop. */
  cat() { this.burst(5200, 1200, 2.4, 0.3, 'bandpass'); this.slam(0, 0.4); this.slam(2.75, 0.48); }
  trap() { this.burst(2900, 900, 0.32, 0.4, 'bandpass'); this.slam(0, 0.55); this.burst(1500, 240, 1.9, 0.3, 'bandpass', 0.12); }
  /** Tons of steel that stop dead. */
  private slam(delay: number, vol: number) { const c = this.ctx; if (!c) return; const t = c.currentTime + delay; this.layer(this.crack, 'lowpass', 2600, 700, t, 0.0006, 0.03, vol * 0.7); this.layer(this.brown, 'lowpass', 240, 60, t, 0.004, 0.12, vol * 1.5, 0, this.deep); this.knock([[58, 0.34, vol * 0.7], [117, 0.16, vol * 0.3], [410, 0.09, vol * 0.1], [735, 0.07, vol * 0.06]], delay); }
  /** Four charges pop out, and then they burn. */
  flares() { const c = this.ctx; if (!c) return; for (let i = 0; i < 4; i++) { const t = c.currentTime + i * 0.065; this.layer(this.crack, 'lowpass', 3400, 1100, t, 0.0005, 0.022, 0.34); this.layer(this.tear, 'bandpass', 1300, 420, t, 0.003, 0.03, 0.3, 0.3); } this.burst(5200, 2600, 0.4, 0.13, 'highpass', 0.08); }
  /** The jet is hit. Every shell lands somewhere else, so no two sound the same. Something big, like the blast of a missile, shakes the whole frame; the bang itself comes from `boom()`. */
  hit(amount = 2, H = HOLE) {
    const c = this.ctx; if (!c || c.currentTime - this.lastHit < 0.055) return; const t = (this.lastHit = c.currentTime), k = 0.8 + Math.random() * 0.45, v = 0.85 + Math.random() * 0.3;
    this.layer(this.crack, 'highpass', 700, 500, t, 0.0003, 0.007, H.snap * v); this.layer(this.noise, 'lowpass', H.air * 2.4 * k, H.air * 0.4 * k, t, 0.0004, H.sec, H.rip * v); this.layer(this.brown, 'lowpass', 520 * k, 110, t, 0.0008, 0.016 + H.sec * 0.8, H.punch * v * 2, 0, this.deep);
    if (amount > 12) { this.layer(this.brown, 'lowpass', 210, 60, t, 0.004, 0.11, 1.1, 0, this.deep); this.knock([[57 * k, 0.32, 0.34], [91 * k, 0.2, 0.16]]); }
  }
  /**
   * Makes a few takes of one shot, each a little different, because the same one over and over sounds like a machine and not like a gun.
   * It is over in a blink: a hard edge, a blast that turns dull as it dies, a blow that drops in pitch, and a tail that ties a burst together.
   */
  private record(key: string, S: Shot, takes: number) {
    if (this.takes.has(key)) return; const c = this.ctx!, R = c.sampleRate, list: AudioBuffer[] = [];
    for (let k = 0; k < takes; k++) {
      const len = 0.16 + S.tail * 1.5, b = c.createBuffer(1, Math.floor(R * len), R), d = b.getChannelData(0), v = () => 0.93 + Math.random() * 0.14, tone = S.tone * v(), decay = S.decay * v(), hz = S.thump * v(), body = S.body * v(); let a = 0, a2 = 0, low = 0, low2 = 0, far = 0, was = 0, turn = 0, peak = 0;
      const pole = (f: number) => 1 - Math.exp((-6.283 * f) / R), dark = pole(330); let f = 0, air = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / R, n = Math.random() * 2 - 1; if (i % 16 === 0) { f = pole(tone * (0.22 + 0.78 * Math.exp(-t / (decay * 1.3)))); air = pole(260 + 900 * Math.exp(-t / 0.09)); }
        a += (n - a) * f; a2 += (a - a2) * f; low += (n - low) * dark; low2 += (low - low2) * dark; far += (n - far) * air;
        turn += (6.283 * hz * (1 + 1.5 * Math.exp(-t / 0.011))) / R; const rise = Math.min(1, t / 0.0004), edge = (n - was) * 0.5; was = n;
        const x = rise * (S.crack * 1.1 * edge * Math.exp(-t / 0.0017) + 2.3 * a2 * Math.exp(-t / decay) + body * (1.05 * Math.sin(turn) * Math.exp(-t / (0.02 + decay)) + 3.4 * low2 * Math.exp(-t / (decay * 1.9)))) + S.tail * 1.1 * far * Math.min(1, t / 0.012) * Math.exp(-t / (0.05 + S.tail * 0.32));
        d[i] = Math.tanh(x * 1.35) * Math.min(1, (len - t) / 0.03); peak = Math.max(peak, Math.abs(d[i]));
      }
      for (let i = 0; i < d.length; i++) d[i] /= peak; list.push(b);
    }
    this.takes.set(key, list);
  }
  private shot(key: string, at: number, vol: number, bright = 20000) {
    const c = this.ctx!, l = this.takes.get(key)!; this.take = (this.take + 1 + Math.floor(Math.random() * (l.length - 1))) % l.length; const s = c.createBufferSource(), g = c.createGain(); s.buffer = l[this.take]; s.playbackRate.value = 0.975 + Math.random() * 0.05; g.gain.value = vol * (0.9 + Math.random() * 0.2);
    if (bright < 9000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = bright; s.connect(f).connect(g); } else s.connect(g); g.connect(this.guns); s.start(at);
  }
  /**
   * A gun is made of its shots. Each is over in a blink: a hard edge, a blast that turns dull as it dies and a blow that drops in pitch. Six different ones are laid out
   * over a second at the pace of the real gun, a little unevenly, and that second goes round while it fires. It used to be noise chopped by a wave: a flat buzz without an edge.
   * `end` is what is left when it stops: the last shot, rolling on over the land.
   */
  private reel(key: string) {
    if (this.tears.has(key)) return; const c = this.ctx!, R = c.sampleRate, S = TEARS[key], takes: Float32Array[] = [], pole = (f: number) => 1 - Math.exp((-6.283 * f) / R), dark = pole(330), size = Math.floor(R * (0.05 + S.decay * 7));
    for (let k = 0; k < 6; k++) {
      const d = new Float32Array(size), v = () => 0.93 + Math.random() * 0.14, tone = S.tone * v(), decay = S.decay * v(), hz = S.thump * v(), body = S.body * v(); let a = 0, a2 = 0, low = 0, low2 = 0, was = 0, turn = 0, f = 0;
      for (let i = 0; i < size; i++) {
        const t = i / R, n = Math.random() * 2 - 1; if (i % 16 === 0) f = pole(tone * (0.22 + 0.78 * Math.exp(-t / (decay * 1.3)))); a += (n - a) * f; a2 += (a - a2) * f; low += (n - low) * dark; low2 += (low - low2) * dark;
        turn += (6.283 * hz * (1 + 1.5 * Math.exp(-t / 0.011))) / R; const edge = (n - was) * 0.5; was = n;
        d[i] = Math.min(1, t / 0.0004) * Math.min(1, (size - i) / 200) * (S.crack * 1.1 * edge * Math.exp(-t / 0.0015) + 2.3 * a2 * Math.exp(-t / decay) + body * (1.05 * Math.sin(turn) * Math.exp(-t / (0.012 + decay)) + 3.4 * low2 * Math.exp(-t / (decay * 1.9))));
      }
      takes.push(d);
    }
    const loop = c.createBuffer(1, R, R), l = loop.getChannelData(0); for (let i = 0; i < S.rate; i++) { const from = Math.round(((i + Math.random() * 0.1) / S.rate) * R), d = takes[(i * 5 + Math.floor(Math.random() * 3)) % 6], vol = 0.85 + Math.random() * 0.3; for (let k = 0; k < size; k++) l[(from + k) % R] += d[k] * vol; }
    const end = c.createBuffer(1, Math.floor(R * (0.12 + S.roll * 4)), R), e = end.getChannelData(0); let far = 0, far2 = 0, f = 0, swell = 1, to = 1;
    for (let i = 0; i < e.length; i++) { const t = i / R; if (i % 16 === 0) f = pole(240 + 1100 * Math.exp((-t / S.roll) * 1.6)); if (Math.random() < 9 / R) to = 0.5 + Math.random() * 0.7; swell += (to - swell) * (14 / R); far += (Math.random() * 2 - 1 - far) * f; far2 += (far - far2) * f; e[i] = (i < size ? takes[0][i] : 0) + far2 * swell * (1.1 + S.body) * Math.min(1, t / 0.008) * Math.exp(-t / S.roll) * Math.min(1, (e.length - i) / 2000); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v)); const g = 1.5 / peak; for (const d of [l, e]) for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * g);
    this.tears.set(key, { loop, end });
  }
  /** Start firing, on a shot. The barrels are still picking up speed. */
  private open(key: string): Burst {
    const c = this.ctx!, S = TEARS[key], t0 = c.currentTime, s = c.createBufferSource(), g = c.createGain(); s.buffer = this.tears.get(key)!.loop; s.loop = true; s.playbackRate.setValueAtTime(0.88, t0); s.playbackRate.linearRampToValueAtTime(1, t0 + 0.07);
    g.gain.value = S.vol; s.connect(g).connect(this.guns); s.start(t0, Math.floor(Math.random() * S.rate) / S.rate); return { key, s, g, t0 };
  }
  /** Stop between two shots, not halfway through one, and let it roll on. */
  private shut(b: Burst, roll = true): GainNode | null {
    const c = this.ctx!, S = TEARS[b.key], t = roll ? b.t0 + Math.ceil((c.currentTime - b.t0) * S.rate) / S.rate : c.currentTime; b.g.gain.setTargetAtTime(0, t, 0.003); b.s.stop(t + 0.03); if (!roll) return null;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.tears.get(b.key)!.end; g.gain.value = S.vol; s.connect(g).connect(this.guns); s.start(t); return g;
  }
  /** An enemy shoots at you: one sound for each shell. Only one of them is heard at a time, for a moment, and then it stays quiet for a while: more than that becomes one endless gatling. */
  foeGun(kind: string, dist: number) {
    const c = this.ctx, near = clamp(1.12 - dist / 330, 0, 1); if (!c || near < 0.04) return; const t = c.currentTime; if (!this.foe) { if (t < this.calm) return; this.foe = { by: kind, t0: t, last: t, due: 0 }; } const f = this.foe; if (f.by !== kind) return;
    // On its own beat, a little ahead of now: pictures come at uneven moments, and a gun that follows them stutters.
    const key = FOES[kind] ?? 'jet', S = GUNS[key], gap = 1 / S.pace, at = f.due < t - gap * 0.5 ? t + 0.03 : Math.max(f.due, t); f.last = t; if (at > t + 0.03 + gap * 0.6) return; f.due = at + gap; this.shot(key, at, S.vol * near, 1100 + 8500 * near * near);
  }
  /** An engine quits: a cough, and the fans running down. */
  flameout() { this.burst(520, 45, 0.45, 0.7); this.burst(1500, 90, 1.9, 0.26, 'bandpass', 0.12); }
  restock() { this.burst(700, 160, 0.3, 0.45); this.beep(660, 0.09, 0.12, 0.1); this.beep(880, 0.09, 0.12, 0.21); this.beep(1320, 0.16, 0.12, 0.32); }
  deny() { this.beep(210, 0.12, 0.13, 0, 'square'); }
  click() { this.beep(720, 0.03, 0.06); }

  frame(w: World | null, flying: boolean) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, e = this.engine, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k);
    if (!w || !flying) { for (const g of [e.g, e.hum, e.roar, e.crackle, this.tone.g, this.growl.g]) set(g.gain, 0, 0.1); if (this.own) this.shut(this.own, false); this.own = this.foe = null; this.due = 0; return; }
    const p = w.player, b = Math.max(p.burn, p.rush * 0.7);
    // With one engine gone it is quieter. A single engine on its last legs coughs.
    const rough = wear(p.hull / w.jet.hull, w.jet.engines).rough && Math.sin(t * 19) + Math.sin(t * 31.7) > 0.7, a = !p.alive ? 0.2 : rough ? 0.45 : p.out ? 0.68 : 1;
    const E = ENGINES[this.jet], lit = w.jet.afterburning ? b : 0, strain = Math.min(1, (p.g - 1) / 7);
    set(e.g.gain, E.hissVol * (1 + b * 0.75 + strain * 0.5) * a); set(e.f.frequency, E.hiss * (1 + b * 1.9) + Math.abs(p.vx) * 2); set(e.roar.gain, E.roarVol * (1 + b * 2.1) * a); set(e.rf.frequency, E.roar * (1 + b * 0.9));
    set(e.crackle.gain, E.crackle * lit * a, 0.12); set(e.hum.gain, E.whineVol * (1 + b * 0.35) * a);
    // The fans spin up with the throttle and shift a little as the jet climbs, dives and turns.
    const pitch = 1 + b * 0.24 + p.vy * 0.0011 + strain * 0.035; for (const f of this.fans) set(f.o.frequency, f.base * pitch, 0.15);
    // The rules fire in short bursts and count the rounds in them, and the shots go along with those. They are set out just ahead, on the sound card's own clock.
    const shooting = p.alive && p.burst > 0; if (TEARS[this.weapon]) { if (shooting && !this.own) { this.echoing?.gain.setTargetAtTime(0, t, 0.05); this.own = this.open(this.weapon); } else if (!shooting && this.own) { this.echoing = this.shut(this.own); this.own = null; } }
    else if (shooting) { const gap = 1 / GUNS[this.weapon].pace; if (this.due < t) this.due = t + 0.004; for (; this.due < t + 0.035; this.due += gap) this.shot(this.weapon, this.due, GUNS[this.weapon].vol); }
    if (this.foe && (t - this.foe.last > 0.25 || t - this.foe.t0 > 0.9)) { this.foe = null; this.calm = t + 2.2; }
    const heat = p.alive && p.air.weapon.startsWith('aim9') && p.air.target >= 0 && p.air.lock > 0; set(this.growl.g.gain, heat ? 0.028 + 0.05 * p.air.lock : 0, 0.05); set(this.growl.o.frequency, 104 + 40 * p.air.lock + Math.sin(t * 31) * 5, 0.02);
    // Warning receiver: slow beeps while a radar searches, quicker ones once it has a lock, very fast and higher ones for a missile,
    // and a constant tone when that missile is about to arrive: the moment to turn hard. One sound at a time, however many there are.
    const missile = p.alive && w.threat === 3; if (missile && w.breakNow) this.held = t + 0.2; const close = missile && t < this.held;
    set(this.tone.g.gain, close ? 0.135 : 0, close ? 0.01 : 0.006);
    const beat = !p.alive || close ? null : BEEPS[w.threat];
    // Set out a little ahead, on the sound card's own clock: at this pace a late frame would be heard.
    if (beat) { if (this.ping < t || this.ping > t + beat.gap + 0.07) this.ping = t; for (; this.ping < t + 0.06; this.ping += beat.gap) this.beep(beat.freq, beat.dur, beat.vol, this.ping - t, 'square', this.alarm); }
  }
}
