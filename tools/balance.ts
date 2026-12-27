import { World, settle } from '../src/sim/world.ts';
import { JETS, MISSIONS, loaded, type ExtraId, type JetId, type Mix } from '../src/sim/data.ts';
import { novice, passenger, veteran, type Bot } from './bots.ts';
import { harder } from '../src/sim/ace.ts';
import { arcade, arm } from '../src/sim/arcade.ts';
import { LEVELS, type Level } from '../src/campaign.ts';

/** node tools/balance.ts [missions per line] [damage scale, or the name of a pilot level] [only this jet, or all] [mission] [extras, comma separated, or none] [arcade or normal] [air, even or ground; otherwise what the mission suggests] */
const runs = Number(process.argv[2] ?? 20), level = LEVELS[process.argv[3] as Level] ? (process.argv[3] as Level) : null, damageScale = level ? LEVELS[level].damage : Number(process.argv[3] ?? 1), only = process.argv[4] ?? 'all';
const more = process.argv[7] === 'arcade', plain = harder(MISSIONS[process.argv[5] ?? 'depot-raid'], level ?? 'combat'), mission = more ? arcade(plain, level ?? 'combat') : plain, extras = (process.argv[6] ?? '').split(',').filter((x) => x && x !== 'none') as ExtraId[];
const pilots: [string, (n: number) => Bot][] = [['passenger', () => passenger], ['novice', novice], ['veteran', () => veteran()]];

console.log('jet    load       pilot      win%  lost%  dist%  secs  tracked  launches  dodged  hull% earns $M restocks  convoy  kills' + (more ? '   score  chain' : ''));
for (const id of Object.keys(JETS) as JetId[]) {
  if (only !== 'all' && only !== id) continue;
  for (const plainLoad of JETS[id].loadouts.map((l) => loaded(l, (process.argv[8] as Mix) ?? mission.mix, mission))) for (const [name, make] of pilots) {
    const load = more ? arm(id, plainLoad) : plainLoad, t = { kills: 0, score: 0, chain: 0, win: 0, lost: 0, dist: 0, secs: 0, tracked: 0, launches: 0, dodged: 0, hull: 0, gain: 0, restocks: 0, saved: 0 };
    for (let n = 1; n <= runs; n++) {
      const w = new World(mission, id, load, n, damageScale, extras), bot = make(n);
      for (let i = 0; i < 60 * 500 && w.phase === 'flying'; i++) { w.step(1 / 60, bot(w)); for (const e of w.events) if (e.type === 'restock') t.restocks++; w.events.length = 0; }
      if (w.phase === 'success') t.win++; if (w.phase === 'down') t.lost++;
      t.dist += w.anchor / mission.length; t.saved += w.tally.saved; t.secs += w.tally.time; t.tracked += w.tally.tracked; t.launches += w.tally.launches; t.dodged += w.tally.dodged; t.hull += w.player.hull / w.jet.hull; t.gain += settle(w).gain / 1000; t.kills += Object.values(w.tally.kills).reduce((a, b) => a + b, 0); t.score += w.tally.score; t.chain += w.tally.longest;
    }
    const a = (v: number, d = 0) => (v / runs).toFixed(d);
    console.log(id.padEnd(6), load.id.padEnd(10), name.padEnd(9), a(t.win * 100).padStart(5), a(t.lost * 100).padStart(6), a(t.dist * 100).padStart(6), a(t.secs).padStart(5),
      a(t.tracked, 1).padStart(8), a(t.launches, 1).padStart(9), a(t.dodged, 1).padStart(7), a(t.hull * 100).padStart(6), a(t.gain, 1).padStart(8), `${a(t.restocks, 1)}/${load.tankers}`.padStart(8), a(t.saved, 1).padStart(7), a(t.kills).padStart(6), more ? `${a(t.score).padStart(8)} ${a(t.chain).padStart(5)}` : '');
  }
}
