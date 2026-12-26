import type { SimEvent, World } from './sim/world.ts';
import { dist3 } from './sim/math.ts';

/**
 * Short spoken calls, using the voices built into the computer: the jet's own
 * warning voice, the pilot's launch calls, and the controller on the radio.
 */
type Who = 'jet' | 'pilot' | 'control';
const GAP = 0.25;

/** Clock direction from the jet to something, as spoken. */
function clock(dx: number, ahead: number) { const h = Math.round((Math.atan2(dx, ahead) * 6) / Math.PI + 12) % 12 || 12; return ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][h - 1]; }

export class Radio {
  /** Called when someone starts and stops talking, to open the radio and turn the engines down a little. */
  onAir: (who: Who, on: boolean) => void = () => {};
  on = true; muted = false;
  private voices: Partial<Record<Who, SpeechSynthesisVoice>> = {};
  private rank = 0; private free = 0; private now = 0; private last = new Map<string, number>(); private said = new Set<string>(); private heard = new Set<number>(); private wave = 0; private hull = 0; private who: Who = 'jet'; private turn = 0;

  constructor() {
    const s = globalThis.speechSynthesis; if (!s) return;
    const pick = () => {
      const all = s.getVoices().filter((v) => v.lang.startsWith('en') && v.localService !== false); if (!all.length) return;
      const like = (names: string[]) => { for (const n of names) { const v = all.find((q) => q.name.includes(n)); if (v) return v; } return undefined; };
      this.voices.jet = like(['Samantha', 'Allison', 'Ava', 'Zira', 'Karen', 'Female']) ?? all[0];
      this.voices.control = like(['Daniel', 'Tom', 'Alex', 'Oliver', 'David', 'Male']) ?? all.find((v) => v !== this.voices.jet) ?? all[0];
      this.voices.pilot = like(['Alex', 'Aaron', 'Evan', 'Reed', 'Eddy', 'Fred', 'Mark', 'Rishi']) ?? this.voices.control;
    };
    pick(); s.addEventListener?.('voiceschanged', pick);
  }

  reset(w: World) { this.stop(); this.last.clear(); this.said.clear(); this.heard.clear(); this.wave = 0; this.hull = w.player.hull; this.rank = 0; this.free = 0; this.now = 0; }
  stop() { if (this.rank) this.onAir(this.who, false); this.rank = 0; globalThis.speechSynthesis?.cancel(); }

  /** A more urgent call cuts in; a less urgent one is dropped, because late radio is useless. */
  private say(who: Who, text: string, rank: number, gap = 4, key = text) {
    const s = globalThis.speechSynthesis; if (!s || !this.on || this.muted) return;
    if (this.now - (this.last.get(key) ?? -99) < gap) return;
    if (this.rank >= rank || (this.now < this.free && rank < 3)) return;
    if (this.rank) s.cancel();
    this.last.set(key, this.now); this.rank = rank; this.who = who;
    const u = new SpeechSynthesisUtterance(text), v = this.voices[who], mine = ++this.turn; if (v) u.voice = v; u.lang = v?.lang ?? 'en-US';
    u.rate = who === 'jet' ? 1.12 : 1.28; u.pitch = who === 'jet' ? 1.02 : who === 'pilot' ? 0.88 : 0.96; u.volume = who === 'jet' ? 1 : 0.85;
    const done = () => { if (mine !== this.turn) return; this.onAir(who, false); this.rank = 0; this.free = this.now + GAP; };
    u.onstart = () => { if (mine === this.turn) this.onAir(who, true); }; u.onend = u.onerror = done; s.speak(u);
  }
  private once(who: Who, text: string, rank: number, key = text) { if (!this.said.has(key)) { this.said.add(key); this.say(who, text, rank); } }

  event(e: SimEvent, w: World) {
    const p = w.player;
    switch (e.type) {
      case 'release': { const c = ({ aim120: 'Fox three', aim9x: 'Fox two', aim9m: 'Fox two', agm65: 'Rifle', agm88: 'Magnum' } as Record<string, string>)[e.weapon] ?? 'One away'; this.say('pilot', c, 1, 3); break; }
      case 'restock': this.said.delete('bingo'); this.said.delete('flares'); this.say('control', 'Topped up. Good hunting.', 1, 6); break;
      case 'kill': {
        const dead = w.entity(e.id);
        if (dead?.slot) this.say('control', w.tally.primaries >= w.tally.primariesTotal ? 'That was the last one. Outstanding.' : ['Splash one bomber.', 'Good kill.', 'Bomber down.'][this.turn % 3], 2, 3, 'bomber');
        else if (e.kind === 'asm') this.say('control', 'Missile is down. Good shooting!', 3, 2);
        else if (dead?.primary) this.say('control', w.tally.primaries >= w.tally.primariesTotal ? 'All targets destroyed. Come home.' : `Good hit. ${w.tally.primariesTotal - w.tally.primaries} to go.`, 3, 1);
        else if (e.kind === 'flanker') this.say('pilot', 'Splash one.', 2, 2);
        else if (e.kind === 'samr' || e.kind === 'ewr' || e.kind === 'corvette') this.say('control', 'Good hit. Radar is down.', 1, 8);
        else this.say('control', ['Good hit.', 'Good effect on target.', 'Target destroyed.'][this.turn % 3], 1, 9, 'hit');
        break;
      }
      case 'warn': if (e.what === 'empty' && !e.key && p.counters <= 0) this.say('jet', 'Flares out', 2, 8); break;
      case 'msg': if (e.text.startsWith('Convoy vehicle lost')) this.say('control', 'We lost a truck!', 3, 3); else if (e.text.startsWith('Missile away')) this.say('control', 'Missile away! Take it down!', 3, 4); else if (e.text.startsWith('The fleet is hit')) this.say('control', 'The fleet is hit!', 3, 4); else if (e.text.startsWith('Decoy took')) this.say('jet', 'Decoy hit', 2, 2); break;
    }
  }

  /** Watch the fight and call what matters. */
  update(w: World, dt: number) {
    this.now += dt; const p = w.player; if (!p.alive || w.phase !== 'flying') return;
    if (this.now > 1.2) this.once('control', w.mission.kind === 'defend' ? 'Convoy is under fire. You are cleared in hot.' : w.mission.kind === 'intercept' ? 'Bombers inbound. Stop them before they launch.' : w.dark ? 'Lights out. You are cleared to push.' : 'You are cleared to push. Good hunting.', 1, 'go');
    for (const m of w.missiles) if (!m.own && m.lock && !this.heard.has(m.id) && dist3(m, p) < 420) { this.heard.add(m.id); this.say('jet', `Missile, ${clock(m.x - p.x, p.z - m.z)} o'clock`, 4, 1.6, 'missile'); }
    for (const e of w.entities) if (e.kind === 'flanker' && !e.dead && !this.heard.has(-e.id) && dist3(e, p) < 620) { this.heard.add(-e.id); this.say('control', `Bandit, ${clock(e.x - p.x, p.z - e.z)} o'clock`, 2, 3, 'bandit'); }
    if (w.wave > this.wave) { if (this.wave) { const all = (w.mission.waves ?? w.mission.raids)!.length; this.say('control', w.wave === all ? (w.mission.raids ? 'Last raid. Stop them all.' : 'Last wave. Hold them off.') : w.mission.raids ? 'New raid, dead ahead.' : 'More of them coming in.', 2, 2); } this.wave = w.wave; }
    if (p.fuel < w.jet.fuel * 0.22) this.once('jet', 'Bingo fuel', 2, 'bingo');
    if (p.counters > 0 && p.counters <= 3) this.once('jet', 'Flares low', 2, 'flares');
    const lost = this.hull - p.hull; if (p.hull > this.hull) this.hull = p.hull; else if (lost > w.jet.hull * 0.16) { this.hull = p.hull; if (p.hull < w.jet.hull * 0.3) this.say('jet', 'Damage critical', 3, 6); else if (p.systems.engine < 0.6) this.say('jet', 'Engine damage', 3, 12); }
    for (const t of w.tankers) if (!t.leaving && !this.heard.has(-t.id - 1e6) && p.z - t.z < 520) { this.heard.add(-t.id - 1e6); this.say('control', 'Tanker ahead.', 1, 6); }
  }
}
