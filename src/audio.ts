import type { World } from './sim/world.ts';
import { clamp } from './sim/math.ts';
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
  private bang!: GainNode; private duck!: GainNode; private room!: GainNode; private brown!: AudioBuffer; private booms = 0;
  private gunUntil = 0; private lastBoom = 0; private ping = 0;
  muted = false;

  /** Browsers only allow sound after a click or key press. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.connect(c.destination);
    // Explosions have their own way out. The compressor above would flatten the crack that makes a bang a bang, so these are only rounded off at the very top.
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; this.out.connect(comp);
    // Engines and gun go through their own fader, so a voice can be heard over them.
    this.mix = c.createGain(); this.duck = c.createGain(); this.mix.connect(this.duck).connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Rumble: noise with far more low than high in it.
    this.brown = c.createBuffer(1, c.sampleRate * 4, c.sampleRate); const bd = this.brown.getChannelData(0); let low = 0; for (let i = 0; i < bd.length; i++) { low = (low + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = low * 3.5; }
    const round = c.createWaveShaper(), curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) curve[i] = Math.tanh(((i - 512) / 512) * 2.6) * 0.8; round.curve = curve; round.oversample = '2x';
    this.bang = c.createGain(); this.bang.gain.value = this.muted ? 0 : 0.45; this.bang.connect(round).connect(c.destination);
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
    const o = c.createOscillator(); o.type = 'square'; const g = c.createGain(); g.gain.value = 0; const of = c.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 2600; o.connect(of).connect(g).connect(this.out); o.start(); this.tone = { o, g };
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
    const c = this.ctx; if (!c) return; const t = c.currentTime; this.mix.gain.setTargetAtTime(on ? 0.5 : 1, t, on ? 0.04 : 0.18); if (!this.muted) this.bang.gain.setTargetAtTime(on ? 0.28 : 0.45, t, on ? 0.04 : 0.18);
    if (!radio) return; this.hiss.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.01); this.burst(2600, 1500, 0.05, on ? 0.16 : 0.22, 'bandpass');
  }
  toggleMute() { this.muted = !this.muted; if (this.ctx) { this.out.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.03); this.bang.gain.setTargetAtTime(this.muted ? 0 : 0.45, this.ctx.currentTime, 0.03); } return this.muted; }

  private burst(freq: number, to: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  private beep(freq: number, dur: number, vol: number, delay = 0, type: OscillatorType = 'sine') {
    const c = this.ctx; if (!c) return; const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.setValueAtTime(vol, t + dur - 0.01); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02);
  }

  /** One layer of an explosion: noise through a falling filter, straight to the bang's own way out. */
  private layer(src: AudioBuffer, type: BiquadFilterType, from: number, to: number, t: number, rise: number, dur: number, vol: number, wet = 0) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = src; s.loop = true; f.type = type; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g); g.connect(this.bang); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.room); w.gain.setValueAtTime(wet, t); }
    s.start(t, Math.random()); s.stop(t + dur + 0.05); return s;
  }
  /**
   * An explosion in four parts: the crack of the shock wave, a thump that drops in pitch and is felt more than heard,
   * the roar of the fire, and a rumble that rolls away. Small ones get the first two; far ones lose the crack, as air swallows high sounds first.
   */
  boom(size: number, dist: number) {
    const c = this.ctx; if (!c) return; const now = c.currentTime; if (now - this.lastBoom < 0.045 || (size < 1 && this.booms > 7) || this.booms > 14) return; this.lastBoom = now;
    const near = clamp(1.2 - dist / 480, 0.1, 1), big = clamp(size / 3.4, 0.12, 1.15), v = near * clamp(0.06 + size * 0.27, 0.12, 1.05), t = now + Math.min(0.26, dist / 1500), len = 0.45 + size * 0.36, pitch = 0.92 + Math.random() * 0.16;
    this.booms++;
    this.layer(this.noise, 'highpass', 2600, 700, t, 0.0015, 0.05 + 0.03 * big, v * near * 0.95);
    this.layer(this.noise, 'lowpass', (1500 + 2600 * near) * pitch, 70, t, 0.004, len, v * 0.95, 0.5);
    const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime((175 - 50 * big) * pitch, t); o.frequency.exponentialRampToValueAtTime((46 - 14 * big) * pitch, t + 0.16 + 0.16 * big);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v * 1.5, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3 + 0.75 * big); o.connect(g).connect(this.bang); o.start(t); o.stop(t + 0.4 + 0.75 * big); o.onended = () => { this.booms--; };
    if (size >= 1.4) {
      this.layer(this.brown, 'lowpass', 340, 60, t + 0.05, 0.12, 1.3 + size * 0.75, v * 1.5, 0.35);
      // Bits coming down.
      for (let i = 0; i < size * 2.5; i++) this.layer(this.noise, 'bandpass', 900 + Math.random() * 2400, 400, t + 0.45 + Math.random() * 1.3, 0.002, 0.05 + Math.random() * 0.05, v * 0.09);
      // A big one close by drowns the engines for a moment, which makes it sound far louder than it is.
      const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - 0.6 * near * Math.min(1, big), t, 0.012); d.setTargetAtTime(1, t + 0.22 + 0.2 * big, 0.28);
    }
    if (this.echo && size > 0.9) { this.layer(this.brown, 'lowpass', 420, 60, t + 0.5, 0.06, 1.5, v * 0.8); this.layer(this.brown, 'lowpass', 280, 50, t + 1.05, 0.1, 2, v * 0.45); }
  }
  launch(own: boolean) { this.burst(own ? 2600 : 1800, 260, own ? 1.1 : 1.3, own ? 0.42 : 0.3, 'bandpass'); }
  release() { this.burst(300, 90, 0.18, 0.5); }
  /** Steam and the thump of the catapult; then tyres, the wire paying out and the jet coming to a stop. */
  cat() { this.burst(5200, 1200, 2.4, 0.3, 'bandpass'); this.burst(240, 50, 0.5, 0.9); this.burst(180, 45, 0.6, 0.9, 'lowpass', 2.75); }
  trap() { this.burst(2900, 900, 0.32, 0.4, 'bandpass'); this.burst(260, 45, 0.5, 1); this.burst(1500, 240, 1.9, 0.3, 'bandpass', 0.12); }
  flares() { for (let i = 0; i < 4; i++) this.burst(1500, 300, 0.12, 0.28, 'bandpass', i * 0.06); this.burst(5200, 2600, 0.26, 0.2, 'highpass', 0.05); }
  turn() { this.beep(1480, 0.06, 0.16, 0, 'square'); this.beep(1480, 0.06, 0.16, 0.1, 'square'); }
  fire() { if (this.ctx) this.gunUntil = this.ctx.currentTime + 0.07; }
  hit() { this.burst(2400, 200, 0.14, 0.35, 'bandpass'); }
  lock() { this.beep(1320, 0.07, 0.11); this.beep(1760, 0.09, 0.11, 0.08); }
  restock() { this.burst(700, 160, 0.3, 0.45); this.beep(660, 0.09, 0.12, 0.1); this.beep(880, 0.09, 0.12, 0.21); this.beep(1320, 0.16, 0.12, 0.32); }
  deny() { this.beep(210, 0.12, 0.13, 0, 'square'); }
  tracked() { for (let i = 0; i < 3; i++) this.beep(980, 0.05, 0.12, i * 0.09, 'square'); }
  click() { this.beep(720, 0.03, 0.06); }

  frame(w: World | null, flying: boolean) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, e = this.engine, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k);
    if (!w || !flying) { for (const g of [e.g, e.hum, e.roar, e.crackle, this.gun.g, this.tone.g, this.growl.g, this.hiss]) set(g.gain, 0, 0.1); this.firing = false; return; }
    const p = w.player, b = p.burn, a = p.alive ? 1 : 0.2;
    const E = ENGINES[this.jet], lit = w.jet.afterburning ? b : 0, strain = Math.min(1, (p.g - 1) / 7);
    set(e.g.gain, E.hissVol * (1 + b * 0.75 + strain * 0.5) * a); set(e.f.frequency, E.hiss * (1 + b * 1.9) + Math.abs(p.vx) * 2); set(e.roar.gain, E.roarVol * (1 + b * 2.1) * a); set(e.rf.frequency, E.roar * (1 + b * 0.9));
    set(e.crackle.gain, E.crackle * lit * a, 0.12); set(e.hum.gain, E.whineVol * (1 + b * 0.35) * a);
    // The fans spin up with the throttle and shift a little as the jet climbs, dives and turns.
    const pitch = 1 + b * 0.24 + p.vy * 0.0011 + strain * 0.035; for (const f of this.fans) set(f.o.frequency, f.base * pitch, 0.15);
    const G = GUNS[this.weapon], shooting = t < this.gunUntil && p.alive; set(this.gun.g.gain, shooting ? G.vol : 0, 0.012);
    // The sound of the burst rolls on for a moment after the trigger is let go.
    if (this.firing && !shooting) { this.burst(G.tone * 0.55, 60, 0.35 + G.tail, G.tail * 0.8, 'lowpass', 0.03); if (G.body > 0.5) this.burst(420, 50, 1.1, 0.22, 'lowpass', 0.2); } this.firing = shooting;
    const heat = p.alive && p.air.weapon.startsWith('aim9') && p.air.target >= 0 && p.air.lock > 0; set(this.growl.g.gain, heat ? 0.028 + 0.05 * p.air.lock : 0, 0.05); set(this.growl.o.frequency, 104 + 40 * p.air.lock + Math.sin(t * 31) * 5, 0.02);
    // Warning receiver: slow tick when searched, fast chirp when tracked, warble when a missile is on the way.
    if (w.threat === 3 && p.alive) { set(this.tone.o.frequency, (t * 7) % 1 > 0.5 ? 1050 : 760, 0.004); set(this.tone.g.gain, 0.05, 0.02); }
    else {
      set(this.tone.g.gain, 0, 0.02);
      if (w.threat > 0 && p.alive && t > this.ping) { this.beep(w.threat === 2 ? 1180 : 560, w.threat === 2 ? 0.045 : 0.03, w.threat === 2 ? 0.075 : 0.035, 0, 'square'); this.ping = t + (w.threat === 2 ? 0.24 : 0.85); }
    }
  }
}
