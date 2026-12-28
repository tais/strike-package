import { ON_PATH } from './sim/deck.ts';
import type { SimEvent, World } from './sim/world.ts';
import { dist3 } from './sim/math.ts';

/**
 * Short spoken calls, using the voices built into the computer: the jet's own
 * warning voice, the pilot's launch calls, and the controller on the radio.
 */
type Who = 'jet' | 'pilot' | 'control';
/** Seconds of quiet after a call. Urgent ones only wait for the first of the two: the beeps tell the most, and talk must not bury them. */
const GAP = 0.35, PAUSE = 3;

/** Clock direction from the jet to something, as spoken. */
function clock(dx: number, ahead: number) { const h = Math.round((Math.atan2(dx, ahead) * 6) / Math.PI + 12) % 12 || 12; return ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][h - 1]; }

const WOMEN = ['Ava', 'Zoe', 'Allison', 'Samantha', 'Susan', 'Joelle', 'Noelle', 'Nicky', 'Aria', 'Jenny', 'Zira', 'Serena', 'Kate', 'Karen', 'Hazel', 'Moira', 'Tessa', 'Fiona', 'Female'];
const MEN = ['Evan', 'Nathan', 'Tom', 'Alex', 'Aaron', 'Guy', 'David', 'Mark', 'Daniel', 'Oliver', 'Jamie', 'Lee', 'Ryan', 'George', 'Rishi', 'Male'];
/** How human a voice sounds, going by its name: 0 is never used, and an old robot only when there is nothing else. Macs list joke voices and robots next to the good ones, and mark downloaded ones as enhanced or premium. */
function quality(v: SpeechSynthesisVoice) {
  const s = `${v.name} ${v.voiceURI}`;
  if (/\b(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/i.test(s)) return 0;
  if (/eloquence|\b(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley|Fred|Junior|Kathy|Ralph|espeak)\b/i.test(s)) return 0.5;
  return /premium|natural|neural/i.test(s) ? 4 : /enhanced/i.test(s) ? 3 : /super-compact/i.test(s) ? 1 : 2;
}

/** Seconds without a missile before the next one counts as a new attack. */
const QUIET = 5;

export class Radio {
  /** Called when someone starts and stops talking, to open the radio and turn the engines down a little. */
  onAir: (who: Who, on: boolean) => void = () => {};
  on = true; muted = false;
  private voices: Partial<Record<Who, SpeechSynthesisVoice>> = {};
  private rank = 0; private free = 0; private now = 0; private last = new Map<string, number>(); private said = new Set<string>(); private heard = new Set<number>(); private wave = 0; private hull = 0; private who: Who = 'jet'; private turn = 0; private began = 0; private attack = -9; /** On the way down to the ship the landing officer keeps talking. */ private landing = false;

  constructor() {
    const s = globalThis.speechSynthesis; if (!s) return;
    const pick = () => {
      const english = s.getVoices().filter((v) => /^eng?([-_]|$)/i.test(v.lang)).map((v) => ({ v, q: quality(v) })).filter((x) => x.q > 0), here = (x: { v: SpeechSynthesisVoice }) => x.v.localService !== false;
      // A voice on the computer itself answers at once. Without a good one, one over the internet will do: a Dutch Windows has no English voice, but Chrome and Edge bring their own. Then the old robots.
      const all = [(x: (typeof english)[0]) => here(x) && x.q >= 1, (x: (typeof english)[0]) => x.q >= 1, () => true].map((f) => english.filter(f)).find((l) => l.length); if (!all) return;
      // The best sounding voice wins; between equals the order of the names decides.
      const best = (names: string[], not: (SpeechSynthesisVoice | undefined)[] = []) => { let b: SpeechSynthesisVoice | undefined, top = 0; for (const { v, q } of all) { const n = names.findIndex((k) => v.name.includes(k)), r = q * 100 - n; if (n >= 0 && r > top && !not.includes(v)) { top = r; b = v; } } return b; };
      const any = all.reduce((a, b) => (b.q > a.q ? b : a)).v;
      this.voices.jet = best(WOMEN) ?? any; this.voices.control = best(MEN, [this.voices.jet]) ?? all.find((x) => x.v !== this.voices.jet)?.v ?? any; this.voices.pilot = best(MEN, [this.voices.jet, this.voices.control]) ?? this.voices.control;
    };
    pick(); s.addEventListener?.('voiceschanged', pick);
  }

  /** A computer loads a voice the first time it speaks, which takes a moment. Let each say something silent before takeoff. */
  private ready = false;
  private wake() { const s = globalThis.speechSynthesis; if (!s || this.ready || !this.on || this.muted || this.voiceless) return; this.ready = true; for (const v of new Set(Object.values(this.voices))) { const u = new SpeechSynthesisUtterance('go'); u.voice = v; u.lang = v.lang; u.volume = 0; u.rate = 2; s.speak(u); } }

  reset(w: World) { this.stop(); this.wake(); this.last.clear(); this.said.clear(); this.heard.clear(); this.wave = 0; this.hull = w.player.hull; this.rank = 0; this.free = -9; this.now = 0; this.attack = -9; this.landing = false; }
  stop() { if (this.rank) this.onAir(this.who, false); this.rank = 0; globalThis.speechSynthesis?.cancel(); }

  /** No English voice to be found. Then the radio stays quiet, or the browser takes the system's own voice, and that reads English as if it were Dutch. */
  get voiceless() { return !this.voices.jet; }

  /** An urgent call cuts in; any other is dropped while someone talks or just did, because late radio is useless. */
  private say(who: Who, text: string, rank: number, gap = 4, key = text): boolean {
    const s = globalThis.speechSynthesis, v = this.voices[who]; if (!s || !v || !this.on || this.muted) return false;
    if (this.now - (this.last.get(key) ?? -99) < gap) return false;
    const urgent = rank > 3 || (rank === 3 && text.includes('!')) || this.landing;
    if (this.rank && (!urgent || this.rank >= rank) || this.now < this.free + (urgent ? GAP : PAUSE)) return false;
    if (this.rank) s.cancel();
    this.last.set(key, this.now); this.rank = rank; this.who = who; this.began = this.now;
    const u = new SpeechSynthesisUtterance(text), mine = ++this.turn; u.voice = v; u.lang = v.lang;
    // Never twice exactly alike, and a pilot whose own voice is missing borrows the controller's, set lower.
    const same = who === 'pilot' && v === this.voices.control; u.rate = (who === 'jet' ? 0.96 : who === 'pilot' ? 1.05 : 1) * (0.97 + Math.random() * 0.06); u.pitch = (who === 'jet' ? 1 : same ? 0.84 : 0.97) + (Math.random() - 0.5) * 0.05; u.volume = who === 'jet' ? 0.75 : 0.8;
    // Not every voice hears an exclamation mark, so an urgent call is also a little higher and quicker. Any faster and it can't be followed.
    if (text.includes('!')) { u.pitch += who === 'jet' ? 0.14 : 0.08; u.rate *= 1.08; }
    const done = () => { if (mine !== this.turn) return; this.onAir(who, false); this.rank = 0; this.free = this.now; };
    u.onstart = () => { if (mine === this.turn) this.onAir(who, true); }; u.onend = u.onerror = done; s.speak(u); return true;
  }
  private one(...lines: string[]) { return lines[Math.floor(Math.random() * lines.length)]; }
  private once(who: Who, text: string, rank: number, key = text) { if (!this.said.has(key) && this.say(who, text, rank)) this.said.add(key); }

  event(e: SimEvent, w: World) {
    const p = w.player;
    switch (e.type) {
      case 'release': { const c = ({ aim120: 'Fox three', aim54: 'Fox three', aim7: 'Fox one', aim9x: 'Fox two', aim9m: 'Fox two', agm65: 'Rifle', agm88: 'Magnum' } as Record<string, string>)[e.weapon] ?? 'One away'; this.say('pilot', c, 1, 3); break; }
      case 'cat': this.say('control', 'Shooter. Good luck out there.', 2, 9); break;
      case 'trap': this.say('control', e.wire === 3 ? 'Three wire. Perfect.' : 'Good trap. Welcome home.', 4, 9); break;
      case 'flameout': this.say('jet', e.left ? 'Engine left! Engine left!' : 'Engine right! Engine right!', 4, 1); break;
      case 'waveoff': this.say('control', 'Wave off! Wave off!', 4, 9); break;
      case 'restock': this.said.delete('bingo'); this.said.delete('flares'); this.say('control', this.one('Topped up. Good hunting.', 'You are full. Back to work.', 'All set. Go get them.'), 1, 6, 'restock'); break;
      case 'kill': {
        const dead = w.entity(e.id);
        if (e.kind === 'shahed') this.say('control', this.one('Drone down. Keep going.', 'Good, more of them behind it.', 'Splash another one.', 'Keep shooting.'), 1, 5, 'drone');
        else if (dead?.slot) this.say('control', w.tally.primaries >= w.tally.primariesTotal ? 'That was the last one. Outstanding.' : e.kind === 'blackjack' ? 'Blackjack is down! Outstanding work.' : this.one('Splash one bomber.', 'Good kill.', 'Bomber down.', 'That is a kill.'), e.kind === 'blackjack' ? 3 : 2, 3, 'bomber');
        else if (e.kind === 'asm') this.say('control', 'Missile is down. Good shooting.', 3, 2);
        else if (dead?.ship) this.say('control', w.tally.primaries >= w.tally.primariesTotal ? 'That is all of them. Come on home.' : e.kind === 'kuznetsov' ? 'The carrier is going down! Outstanding!' : e.kind === 'oscar' ? 'The submarine is done for.' : e.kind === 'kirov' ? 'The cruiser is going down! Great work!' : 'Destroyer is sinking. Keep going.', 3, 1);
        else if (dead?.primary) this.say('control', w.tally.primaries >= w.tally.primariesTotal ? 'All targets destroyed. Come home.' : `Good hit. ${w.tally.primariesTotal - w.tally.primaries} to go.`, 3, 1);
        else if (e.kind === 'flanker') this.say('pilot', this.one('Splash one.', 'Splash one bandit.', 'He is down.'), 2, 2, 'splash');
        else if (e.kind === 'samr' || e.kind === 'ewr' || e.kind === 'corvette') this.say('control', 'Good hit. Radar is down.', 1, 8);
        else this.say('control', this.one('Good hit.', 'Good effect on target.', 'Target destroyed.', 'Direct hit.'), 1, 9, 'hit');
        break;
      }
      case 'warn': if (e.what === 'empty' && !e.key && p.counters <= 0) this.say('jet', 'Flares out!', 2, 8); break;
      case 'msg': if (e.text.startsWith('Missile from the')) this.say('control', 'Cruise missile! Take it down!', 3, 4); else if (e.text.startsWith('Our fleet is hit')) this.say('control', this.one('We are hit! We are hit!', 'We took a hit back here!'), 3, 4); else if (e.text.startsWith('Fighter taking off')) this.say('control', 'Fighter launching from their carrier.', 1, 20, 'deck'); else if (e.text.startsWith('We lost a B-52')) this.say('control', this.one('We lost a Buff!', 'Buff is going down!'), 3, 3); else if (e.text.startsWith('Bombs away')) this.say('control', 'Bombs away! Bombs away!', 3, 9); else if (e.text.startsWith('Missile at the bombers')) this.say('control', 'Missile launch! They are shooting at the bombers!', 2, 9, 'site'); else if (e.text.startsWith('Convoy vehicle lost')) this.say('control', 'We lost a truck!', 3, 3); else if (e.text.startsWith('Missile away')) this.say('control', 'Missile away! Take it down!', 3, 4); else if (e.text.startsWith('Shahed drones')) this.say('control', 'Drone swarm inbound! Everything you have got!', 3, 4); else if (e.text.startsWith('Drones are')) this.say('control', this.one('They are slipping past you!', 'You are letting them through!'), 2, 5, 'leak'); else if (e.text.startsWith('The fleet is hit') || e.text.startsWith('A drone hit')) this.say('control', 'The fleet is hit!', 3, 4); else if (e.text.startsWith('Decoy took')) this.say('jet', 'Decoy hit', 2, 2); break;
    }
  }

  /** Watch the fight and call what matters. */
  update(w: World, dt: number) {
    this.now += dt; const p = w.player;
    // A voice over the internet may never say that it is done. No call takes this long, so don't wait for it.
    if (this.rank && this.now - this.began > 9) this.stop();
    if (!p.alive || w.phase !== 'flying') return;
    const deck = w.deck; if (deck?.state === 'hold' || deck?.state === 'stroke') return;
    // The landing officer talks the jet down.
    this.landing = deck?.state === 'approach';
    if (deck?.state === 'approach') {
      if (deck.run < 640) this.once('control', 'Call the ball.', 2, 'ball');
      if (deck.run < 480 && deck.run > 90) { const x = deck.dx / ON_PATH.x, y = deck.dy / ON_PATH.y; if (Math.max(Math.abs(x), Math.abs(y)) > 1) this.say('control', Math.abs(x) > Math.abs(y) ? (x > 0 ? 'Come left.' : 'Come right.') : y > 0 ? 'You are high.' : 'You are low. Power.', 2, 2.4, 'path'); else if (deck.run < 300) this.once('control', 'Looking good.', 1, 'good path'); }
      return;
    }
    if (this.now > w.since + 1.2) this.once('control', w.mission.kind === 'defend' ? 'Convoy is under fire. You are cleared in hot.' : w.mission.kind === 'intercept' ? 'Bombers inbound. Stop them before they launch.' : w.mission.kind === 'escort' ? 'The Buffs are all yours. Keep them alive.' : w.mission.kind === 'ships' ? 'Enemy fleet in sight. Sink them all.' : w.dark ? 'Lights out. You are cleared to push.' : 'You are cleared to push. Good hunting.', 1, 'go');
    // One call for a whole attack: the next one only after a quiet spell, and never soon after the last. In arcade mode she would never stop talking.
    const inbound = w.missiles.filter((m) => !m.own && !m.other && m.lock), near = inbound.some((m) => dist3(m, p) < 420);
    if (near && this.now - this.attack > QUIET) this.say('jet', this.one('Missile incoming!', 'Warning! Missile launch!'), 4, 30, 'missile');
    if (near || (inbound.length && this.now - this.attack <= QUIET)) this.attack = this.now;
    for (const e of w.entities) if (e.kind === 'flanker' && !e.dead && !this.heard.has(-e.id) && dist3(e, p) < 620) { this.heard.add(-e.id); this.say('control', `Bandit! ${clock(e.x - p.x, p.z - e.z)} o'clock!`, 2, 3, 'bandit'); }
    if (w.wave > this.wave) { if (this.wave) { const all = (w.mission.waves ?? w.mission.raids ?? w.mission.attacks)!.length; this.say('control', w.wave === all ? (w.mission.raids ? 'Last raid. Stop them all.' : w.mission.attacks ? 'Last group. Keep them off the bombers.' : 'Last wave. Hold them off.') : w.mission.raids ? 'New raid! Dead ahead!' : w.mission.attacks ? this.one('Fighters on the bombers!', 'Buffs are under attack!', 'Bandits behind the bombers!') : 'More of them coming in.', 2, 2); } this.wave = w.wave; }
    if (p.fuel < w.jet.fuel * 0.22) this.once('jet', 'Bingo fuel', 2, 'bingo');
    if (p.counters > 0 && p.counters <= 3) this.once('jet', 'Flares low', 2, 'flares');
    const lost = this.hull - p.hull; if (p.hull > this.hull) this.hull = p.hull; else if (lost > w.jet.hull * 0.16) { this.hull = p.hull; if (p.hull < w.jet.hull * 0.3) this.say('jet', 'Damage critical!', 3, 6); else if (p.systems.engine < (p.out ? 0.45 : 0.6)) this.say('jet', 'Engine damage!', 3, 12); }
    for (const t of w.tankers) if (!t.leaving && !this.heard.has(-t.id - 1e6) && p.z - t.z < 520) { this.heard.add(-t.id - 1e6); this.say('control', this.one('Tanker ahead.', 'Tanker on your nose.', 'Your tanker is on station.'), 1, 6, 'tanker'); }
  }
}
