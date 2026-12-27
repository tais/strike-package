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
/** Rounds a second sets the pitch of the buzz; `body` is how much weight there is under it. */
/** How loud explosions are. */
const BANG = 0.45;
/** The warning receiver: searched, locked, missile on its way. Indexed by `World.threat`. */
const BEEPS = [null, { freq: 940, dur: 0.06, vol: 0.085, gap: 0.42 }, { freq: 940, dur: 0.06, vol: 0.12, gap: 0.2 }, { freq: 1250, dur: 0.045, vol: 0.18, gap: 0.085 }];
const GUNS: Record<string, { rate: number; tone: number; vol: number; body: number; tail: number }> = {
  gau22: { rate: 55, tone: 1900, vol: 0.62, body: 0.25, tail: 0.12 }, m61: { rate: 100, tone: 2300, vol: 0.66, body: 0.2, tail: 0.14 }, gau8: { rate: 65, tone: 1050, vol: 0.82, body: 0.6, tail: 0.5 },
};

/** Every sound is synthesised, so there is nothing to download or license. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode; private noise!: AudioBuffer;
  private engine!: { g: GainNode; f: BiquadFilterNode; roar: GainNode; rf: BiquadFilterNode; crackle: GainNode; hum: GainNode }; private fans: { o: OscillatorNode; base: number; g: GainNode; vol: number }[] = [];
  private gun!: { g: GainNode; f: BiquadFilterNode; lfo: OscillatorNode; sub: OscillatorNode; sg: GainNode }; private firing = false;
  private tone!: { o: OscillatorNode; g: GainNode }; private growl!: { o: OscillatorNode; g: GainNode }; private hiss!: GainNode;
  private jet: JetId = 'f35a'; private weapon = 'gau22'; private mix!: GainNode; private echo = false;
  private bang!: GainNode; private deep!: GainNode; private alarm!: GainNode; private duck!: GainNode; private room!: GainNode; private brown!: AudioBuffer; private crack!: AudioBuffer; private tear!: AudioBuffer; private roll!: AudioBuffer; private bits!: AudioBuffer; private booms = 0;
  private gunUntil = 0; private lastBoom = 0; private ping = 0; private held = 0; private lastBomb = 0; private thunder = 0;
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
    this.shocks(c);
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
    // Rotary cannon: noise chopped at the firing rate.
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const gf = c.createBiquadFilter(); gf.type = 'lowpass'; gf.frequency.value = 1500; const chop = c.createGain(); chop.gain.value = 0.5; const lfo = c.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 55; const lg = c.createGain(); lg.gain.value = 0.5; lfo.connect(lg).connect(chop.gain); const gg = c.createGain(); gg.gain.value = 0; s.connect(gf).connect(chop).connect(gg).connect(this.mix); s.start(); lfo.start();
    const sub = c.createOscillator(); sub.type = 'sawtooth'; const sl = c.createBiquadFilter(); sl.type = 'lowpass'; sl.frequency.value = 330; const sg = c.createGain(); sub.connect(sl).connect(sg).connect(gg); sub.start(); this.gun = { g: gg, f: gf, lfo, sub, sg };
    // A heat seeker's growl when it sees something hot, and the hiss of an open radio.
    const go = c.createOscillator(); go.type = 'sawtooth'; go.frequency.value = 118; const gl = c.createBiquadFilter(); gl.type = 'bandpass'; gl.frequency.value = 620; gl.Q.value = 1.6; const ggn = c.createGain(); ggn.gain.value = 0; go.connect(gl).connect(ggn).connect(this.out); go.start(); this.growl = { o: go, g: ggn };
    this.hiss = loop('bandpass', 2100, 0.8, this.out).g;
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 1250; const g = c.createGain(); g.gain.value = 0; const of = c.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 2600; o.connect(of).connect(g).connect(this.alarm); o.start(); this.tone = { o, g };
    this.fit(this.jet, this.weapon, this.echo);
  }

  /** Set the sound of the jet being flown. In the mountains explosions come back off the walls. */
  fit(jet: JetId, gun: string, echo: boolean) {
    this.jet = jet; this.weapon = gun; this.echo = echo; const c = this.ctx; if (!c) return; this.room.gain.value = echo ? 0.75 : 0.3;
    for (const f of this.fans) f.o.stop(); this.fans = [];
    const E = ENGINES[jet], G = GUNS[gun], t = c.currentTime;
    E.whine.forEach((hz, i) => { for (const d of E.beat ? [-E.beat / 2, E.beat / 2] : [0]) { const o = c.createOscillator(); o.type = i ? 'sine' : 'triangle'; o.frequency.value = hz + d * (i + 1); const g = c.createGain(), vol = (E.beat ? 0.6 : 1) / (1 + i * 0.9); g.gain.value = vol; o.connect(g).connect(this.engine.hum); o.start(); this.fans.push({ o, base: hz + d * (i + 1), g, vol }); } });
    this.gun.lfo.frequency.setValueAtTime(G.rate, t); this.gun.sub.frequency.setValueAtTime(G.rate, t); this.gun.f.frequency.setValueAtTime(G.tone, t); this.gun.sg.gain.setValueAtTime(G.body, t);
  }
  /** Someone is talking: open the radio with a click and turn the engines down until they stop. */
  talk(radio: boolean, on: boolean) {
    const c = this.ctx; if (!c) return; const t = c.currentTime; this.mix.gain.setTargetAtTime(on ? 0.5 : 1, t, on ? 0.04 : 0.18); if (!this.muted) this.bangs(on ? BANG * 0.62 : BANG, on ? 0.04 : 0.18);
    if (!radio) return; this.hiss.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.01); this.burst(2600, 1500, 0.05, on ? 0.16 : 0.22, 'bandpass');
  }
  private bangs(v: number, k: number) { for (const q of [this.bang, this.deep]) q.gain.setTargetAtTime(v, this.ctx!.currentTime, k); }
  toggleMute() { this.muted = !this.muted; if (this.ctx) { for (const q of [this.out, this.alarm]) q.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.03); this.bangs(this.muted ? 0 : BANG, 0.03); } return this.muted; }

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
    let low = 0, mid = 0, swell = 0.5, to = 0.5; this.roll = make(5, () => { if (rnd() < 7 / R) to = 0.25 + rnd() * 0.75; swell += (to - swell) * (9 / R); const n = rnd() * 2 - 1; low = (low + 0.02 * n) / 1.02; mid += (n - mid) * 0.07; return (low * 3.2 + mid * 0.55) * swell; });
    // Pieces coming down: loose ticks and clatter.
    let tick = 0, dull = 0, soft = 0.5; this.bits = make(3, () => { if (rnd() < 8 / R) { tick = 0.15 + rnd() * rnd() * 0.85; soft = 0.25 + rnd() * 0.6; } tick *= Math.exp(-1 / (R * 0.009)); dull += (rnd() * 2 - 1 - dull) * soft; return dull * tick * 1.6; });
  }
  /** One layer of an explosion through a closing filter, straight to the bang's own way out. It starts at once and dies away in `fade` seconds for each 9 dB. */
  private layer(src: AudioBuffer, type: BiquadFilterType, from: number, to: number, t: number, rise: number, fade: number, vol: number, wet = 0, out = this.bang) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), once = src === this.crack; s.buffer = src; s.loop = !once; s.playbackRate.value = 0.88 + Math.random() * 0.24; f.type = type; f.frequency.setValueAtTime(from, t); f.frequency.setTargetAtTime(to, t + rise, fade * 1.5);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + rise); g.gain.setTargetAtTime(0, t + rise, fade); s.connect(f).connect(g); g.connect(out); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.room); }
    s.start(t, once ? 0 : Math.random() * src.duration); s.stop(t + rise + fade * 7);
  }
  /**
   * An explosion: the crack of the shock wave, the blast that tears the air, a thump under it that is felt more than heard,
   * the roar of the fire, thunder that rolls away and pieces coming down. Small ones are mostly crack and blast; far ones lose the crack, as air swallows high sounds first.
   */
  boom(size: number, dist: number) {
    const c = this.ctx; if (!c) return; const now = c.currentTime; if (now - this.lastBoom < (size < 1.6 ? 0.13 : 0.05) || (size < 1.6 && this.booms > 4) || this.booms > 9) return; this.lastBoom = now;
    // The more that are still going off, the softer the next one, or a busy arcade fight piles up into one wall of noise.
    const crowd = 1 / (1 + 0.16 * Math.max(0, this.booms - 1)), near = clamp(1.2 - dist / 480, 0.1, 1), big = clamp(size / 3.4, 0.12, 1.15), v = near * clamp(0.06 + size * 0.27, 0.12, 1.05) * crowd, t = now + Math.min(0.26, dist / 1500), pitch = 0.9 + Math.random() * 0.2;
    this.booms++;
    this.layer(this.crack, 'lowpass', 1800 + 12000 * near * near, 1500, t, 0.0004, 0.05 + 0.03 * big, v * near * 2.6);
    this.layer(this.tear, 'lowpass', (1700 + 4600 * near) * pitch, 420, t, 0.002, 0.095 + 0.075 * size, v * 1.35, 0.4);
    // The air keeps tearing after the first blow, and then the pieces come down. Small ones need this most: without it they are only a bump.
    this.layer(this.tear, 'lowpass', (2300 + 1500 * near) * pitch, 520, t + 0.035, 0.03, 0.3 + 0.13 * size, v * 0.7, 0.4);
    this.layer(this.bits, 'bandpass', 2700 * pitch, 1700, t + 0.16, 0.08, 0.32 + 0.15 * size, v * 0.85);
    const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime((150 - 45 * big) * pitch, t); o.frequency.exponentialRampToValueAtTime((44 - 13 * big) * pitch, t + 0.12 + 0.12 * big);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v * 1.05, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3 + 0.75 * big); o.connect(g).connect(this.deep); o.start(t); o.stop(t + 0.4 + 0.75 * big); o.onended = () => { this.booms--; };
    this.layer(this.brown, 'lowpass', 210, 70, t, 0.004, 0.07 + 0.11 * big, v * 2.3, 0, this.deep);
    if (size >= 1.4) {
      this.layer(this.roll, 'lowpass', 620, 130, t + 0.06, 0.14, 0.3 + 0.17 * size, v * 1.25, 0.35);
      // A big one close by drowns the engines for a moment, which makes it sound far louder than it is.
      const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - 0.6 * near * Math.min(1, big), t, 0.012); d.setTargetAtTime(1, t + 0.22 + 0.2 * big, 0.28);
    }
    if (this.echo && size > 0.9) { this.layer(this.roll, 'lowpass', 700, 160, t + 0.5, 0.05, 0.3, v * 0.75); this.layer(this.roll, 'lowpass', 420, 110, t + 1.05, 0.08, 0.4, v * 0.45); }
  }
  /**
   * A bomb from a bomber, one of a long string. No crack: a deep, slow blow, dull earth thrown up, and thunder that keeps rolling as long as they fall.
   * They come too fast for the brake in `boom()`: with it, a carpet of bombs sounded like a rattle.
   */
  bomb(dist: number) {
    const c = this.ctx; if (!c) return; const now = c.currentTime; if (now - this.lastBomb < 0.1) return; this.lastBomb = now;
    const near = clamp(1.3 - dist / 650, 0.15, 1), t = now + Math.min(0.26, dist / 1500), pitch = 0.86 + Math.random() * 0.28, v = near * (0.68 + Math.random() * 0.18);
    const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(82 * pitch, t); o.frequency.exponentialRampToValueAtTime(27 * pitch, t + 0.34);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v * 0.8, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95); o.connect(g).connect(this.deep); o.start(t); o.stop(t + 1);
    this.layer(this.brown, 'lowpass', 190, 52, t, 0.008, 0.15, v * 1.7, 0, this.deep);
    this.layer(this.tear, 'lowpass', 780 * pitch, 150, t, 0.006, 0.13, v * 0.6, 0.5);
    if (now - this.thunder > 0.45) { this.thunder = now; this.layer(this.roll, 'lowpass', 340, 80, t + 0.05, 0.16, 0.7, near * 1.1, 0.5); const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - 0.5 * near, t, 0.03); d.setTargetAtTime(1, t + 0.7, 0.4); }
  }
  /** Somebody else's launch is only heard nearby: the warning receiver already tells of it. */
  launch(own: boolean, dist: number) { const v = own ? 0.42 : 0.24 * clamp(1.15 - dist / 330, 0, 1); if (v > 0.01) this.burst(own ? 2600 : 1800, 260, own ? 1.1 : 1.3, v, 'bandpass'); }
  release() { this.burst(300, 90, 0.18, 0.5); }
  /** Steam and the thump of the catapult; then tyres, the wire paying out and the jet coming to a stop. */
  cat() { this.burst(5200, 1200, 2.4, 0.3, 'bandpass'); this.burst(240, 50, 0.5, 0.9); this.burst(180, 45, 0.6, 0.9, 'lowpass', 2.75); }
  trap() { this.burst(2900, 900, 0.32, 0.4, 'bandpass'); this.burst(260, 45, 0.5, 1); this.burst(1500, 240, 1.9, 0.3, 'bandpass', 0.12); }
  flares() { for (let i = 0; i < 4; i++) this.burst(1500, 300, 0.12, 0.28, 'bandpass', i * 0.06); this.burst(5200, 2600, 0.26, 0.2, 'highpass', 0.05); }
  fire() { if (this.ctx) this.gunUntil = this.ctx.currentTime + 0.07; }
  hit() { this.burst(2400, 200, 0.14, 0.35, 'bandpass'); }
  /** An engine quits: a cough, and the fans running down. */
  flameout() { this.burst(520, 45, 0.45, 0.7); this.burst(1500, 90, 1.9, 0.26, 'bandpass', 0.12); }
  restock() { this.burst(700, 160, 0.3, 0.45); this.beep(660, 0.09, 0.12, 0.1); this.beep(880, 0.09, 0.12, 0.21); this.beep(1320, 0.16, 0.12, 0.32); }
  deny() { this.beep(210, 0.12, 0.13, 0, 'square'); }
  click() { this.beep(720, 0.03, 0.06); }

  frame(w: World | null, flying: boolean) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, e = this.engine, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k);
    if (!w || !flying) { for (const g of [e.g, e.hum, e.roar, e.crackle, this.gun.g, this.tone.g, this.growl.g, this.hiss]) set(g.gain, 0, 0.1); this.firing = false; return; }
    const p = w.player, b = Math.max(p.burn, p.rush * 0.7);
    // With one engine gone it is quieter. A single engine on its last legs coughs.
    const rough = wear(p.hull / w.jet.hull, w.jet.engines).rough && Math.sin(t * 19) + Math.sin(t * 31.7) > 0.7, a = !p.alive ? 0.2 : rough ? 0.45 : p.out ? 0.68 : 1;
    const E = ENGINES[this.jet], lit = w.jet.afterburning ? b : 0, strain = Math.min(1, (p.g - 1) / 7);
    set(e.g.gain, E.hissVol * (1 + b * 0.75 + strain * 0.5) * a); set(e.f.frequency, E.hiss * (1 + b * 1.9) + Math.abs(p.vx) * 2); set(e.roar.gain, E.roarVol * (1 + b * 2.1) * a); set(e.rf.frequency, E.roar * (1 + b * 0.9));
    set(e.crackle.gain, E.crackle * lit * a, 0.12); set(e.hum.gain, E.whineVol * (1 + b * 0.35) * a);
    // The fans spin up with the throttle and shift a little as the jet climbs, dives and turns.
    const pitch = 1 + b * 0.24 + p.vy * 0.0011 + strain * 0.035; for (const f of this.fans) set(f.o.frequency, f.base * pitch, 0.15);
    const G = GUNS[this.weapon], shooting = t < this.gunUntil && p.alive; set(this.gun.g.gain, shooting ? G.vol : 0, 0.012);
    // The sound of the burst rolls on for a moment after the trigger is let go.
    if (this.firing && !shooting) { this.burst(G.tone * 0.55, 60, 0.35 + G.tail, G.tail * 0.8, 'lowpass', 0.03); if (G.body > 0.5) this.burst(420, 50, 1.1, 0.22, 'lowpass', 0.2); } this.firing = shooting;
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
