import { ENEMIES, EXTRAS, JETS, MISSIONS, WEAPONS, bombs, extrasFor, fit, loaded, loadoutCostK, mixesOf, nearest, tankerSpots, type ExtraId, type JetId, type Mix } from '../sim/data.ts';
import { bill, paid, tick, ticked, type Hangar } from '../hangar.ts';
import { makePlayerJet } from '../render/models/jets.ts';
import { portrait } from '../render/portrait.ts';
import { stealth } from './hud.ts';
import { settle, type World } from '../sim/world.ts';
import type { RouteChart } from './chart.ts';
import { DAYS, GAIN, LAST, LEVELS, ORDER, again, campaignMissions, flyable, rate, sortie, stale, type Level, type Report, type War } from '../campaign.ts';
import { HOME, PINS, drawTheatre } from './theatre.ts';
import { harder } from '../sim/ace.ts';
import { arcade, arm, toughen } from '../sim/arcade.ts';

export const money = (k: number) => Math.round(k) === 0 ? '$0' : `${k < 0 ? '−' : ''}$${Math.abs(k) < 100 ? `${Math.round(Math.abs(k))}K` : `${(Math.abs(k) / 1000).toFixed(2)}M`}`;
const more = (n: number) => (n === 2 ? 'twice as much' : `${n} times as much`);
const root = () => document.getElementById('screen')!;
const h = (html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
export const clearScreen = () => { root().replaceChildren(); };

const KEYS: [string, string][] = [
  ['Turn', 'A D'], ['Climb, dive', 'W S'], ['Full throttle', 'Shift'], ['Cannon', 'Space'], ['Hit aircraft', 'J'], ['Hit the ground', 'K'],
  ['Flares and chaff', 'L'], ['Next target', 'H'], ['Pause', 'Esc'], ['Sound on or off', 'M'], ['Radio on or off', 'V'],
];
const PAD: [string, string][] = [
  ['Turn, climb, dive', 'Left stick'], ['Cannon', 'RT'], ['Hit aircraft', 'A'], ['Hit the ground', 'X'],
  ['Flares and chaff', 'B'], ['Next target', 'Y'], ['Full throttle', 'LT'], ['Pause', 'Menu'],
];

export interface Choice { mission: string; jet: JetId; load: string; level: Level;
  /** Only when the player picked one on this level; otherwise the level decides. */
  mix?: Mix }
const MIX: Record<Mix, string> = { air: 'Mostly air', even: 'Mixed', ground: 'Mostly ground' };

/**
 * The menu has to fit in the window without scrolling. A low window gets a tighter layout from the style sheet, and this makes it as
 * large as fits: the lower or narrower the window, the smaller. It goes by the size of the window only, with room for the longest
 * texts, so nothing changes size when you pick another level.
 */
export function fitMenu() {
  const el = document.querySelector<HTMLElement>('.sheet'), W = innerWidth, H = innerHeight; if (!el) return;
  el.style.zoom = W < 900 || H > 1060 ? '' : `${Math.max(0.7, Math.min(1.12, H / 770, W > 1180 ? (H + 0.58 * W) / 1650 : (H + 0.6 * W) / 1725)).toFixed(3)}`;
}
addEventListener('resize', fitMenu);

/** `war` is set while playing the campaign; without it every mission stands on its own. */
/** `best` is set in arcade mode: the best score on each level. */
export type Mode = 'campaign' | 'single' | 'arcade';
export function briefing(o: { war: War | null; best: Record<string, number> | null; onMode(mode: Mode): void; chart: RouteChart; save: Hangar; choice: Choice; pad: boolean; onFly(c: Choice): void; onChange(c: Choice): void; onExtras(): void; /** Start the campaign over, with nothing. */ onReset(): void }) {
  const { chart, save, war, best } = o, choice = { ...o.choice }, ids = Object.keys(JETS) as JetId[];
  /** The mission as it would be flown today. */
  const today = () => { const m = MISSIONS[choice.mission]; return best ? arcade(harder(m, choice.level), choice.level) : sortie(m, war, choice.level); };
  const mix = () => save.mixes?.[choice.mission] ?? MISSIONS[choice.mission].mix;
  const loads = (id: JetId) => JETS[id].loadouts.map((d) => { const l = loaded(d, mix(), today()); return best ? arm(id, l) : l; });
  const el = h(`<div class="sheet">
    <header class="head"><h1>Strike Package</h1>
      <div class="seg mode" role="radiogroup" aria-label="Way of playing"><label><input type="radio" name="mode" value="campaign" ${war ? 'checked' : ''}>Campaign</label><label><input type="radio" name="mode" value="single" ${war || best ? '' : 'checked'}>Single missions</label><label><input type="radio" name="mode" value="arcade" ${best ? 'checked' : ''}>Arcade</label></div>
      ${war ? `<button type="button" class="text" data-over>Start over</button><p class="day">Day <b>${war.day}</b> of ${DAYS}</p><div class="money"><span>Budget</span><b></b></div>` : ''}</header>
    <form class="plan">
      <section class="where">
        ${war ? `<div class="theatre" role="radiogroup" aria-label="Mission"><canvas aria-hidden="true"></canvas><span style="left:${HOME[0] * 100}%;top:${HOME[1] * 100}%">Carrier</span>
          ${campaignMissions().map((m) => { const done = again(war, m.id); return `<label class="${done ? 'done' : m.id === LAST ? 'last' : ''}" style="left:${PINS[m.id][0] * 100}%;top:${PINS[m.id][1] * 100}%"><input type="radio" name="mission" value="${m.id}" ${m.id === choice.mission ? 'checked' : ''}><b>${done ? '✓ ' : ''}${m.name}</b>${done ? '<span class="hide">, won</span>' : ''}</label>`; }).join('')}</div>`
        : `<div class="levels" role="radiogroup" aria-label="Level">${Object.values(MISSIONS).map((m) => `<label><input type="radio" name="mission" value="${m.id}" ${m.id === choice.mission ? 'checked' : ''}><b>${m.name}</b><i>${best?.[m.id] ? `Best ${best[m.id].toLocaleString('en-US')}` : m.setting}</i><span>${m.briefing}</span><em>${best ? 'Far more enemies and three times the weapons. Played for points.' : m.suits}</em></label>`).join('')}</div>`}
        <figure class="chart"><figcaption></figcaption><div class="task ${war ? '' : 'twin'}"></div></figure>
      </section>
      <section class="hangar">
        <div class="tabs" role="radiogroup" aria-label="Jet">${ids.map((id) => `<label><input type="radio" name="jet" value="${id}" ${id === choice.jet ? 'checked' : ''} ${flyable(war, id) ? '' : 'disabled'}><b>${JETS[id].name}</b><span>${!war ? JETS[id].role : !war.jets[id] ? 'None left' : save.jets.includes(id) ? `${war.jets[id]} left` : `Unlock: $${JETS[id].priceK / 1000}M`}</span></label>`).join('')}</div>
        <canvas class="portrait" width="620" height="260" role="img"></canvas>
        <p class="style"></p><dl class="bars"></dl>
      </section>
      <section><h2>Weapons</h2><div class="seg mix" role="radiogroup" aria-label="Mostly for aircraft or for the ground"></div><div class="loads" role="radiogroup" aria-label="Weapons"></div></section>
      <section class="extras-box"><h2>Extras</h2><div class="extras"></div><p class="note built"></p></section>
      <section class="go"><div><h2>Pilot level</h2><div class="seg level" role="radiogroup" aria-label="Pilot level">
        ${ORDER.map((l) => `<label><input type="radio" name="level" value="${l}" ${choice.level === l ? 'checked' : ''}>${LEVELS[l].name}</label>`).join('')}</div></div>
        <p class="note" data-level></p><p class="note owe" aria-live="polite"></p><button type="submit">Fly mission</button></section>
    </form>
    <dl class="keys" aria-label="Controls">${(o.pad ? PAD : KEYS).map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
  </div>`);
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  q('.chart').prepend(chart.el); q<HTMLFormElement>('form').id = 'plan';

  const listLoads = () => {
    const m = today(), first = JETS[choice.jet].loadouts[0], have = mixesOf(first), now = nearest(first, mix());
    q('.mix').style.gridTemplateColumns = `repeat(${have.length}, auto)`;
    q('.mix').innerHTML = have.map((x) => `<label><input type="radio" name="mix" value="${x}" ${x === now ? 'checked' : ''}>${MIX[x]}</label>`).join('');
    q('.loads').innerHTML = loads(choice.jet).map((l) => { const n = tankerSpots(m, l).length; return `<label class="load"><input type="radio" name="load" value="${l.id}" ${l.id === choice.load ? 'checked' : ''}>
      <strong>${l.name}</strong><span class="cost">${best ? '' : `${money(loadoutCostK(l))} if you fire it all`}</span>
      <p class="stores">${Object.entries(l.stores).map(([k, n2]) => `<span>${n2} × ${WEAPONS[k].short}</span>`).join('')}</p>
      <p>${l.mix === now || !have.includes(now) ? '' : bombs(JETS[choice.jet].loadouts.find((x) => x.id === l.id)!.mixes[now]?.stores ?? {}) ? '<b>More bombs than you asked for, or the target would survive.</b> ' : '<b>Mostly air has no bombs here, so some were added.</b> '}${best ? 'Hold a weapon key to keep firing.' : l.on[m.id] ?? l.note} ${n} tanker${n > 1 ? 's' : ''} on the way${m.onCall ? ', and more when you run low' : ''}.</p></label>`; }).join('');
  };
  const listExtras = () => {
    const on = ticked(save, choice.jet, !!war);
    q('.extras').innerHTML = extrasFor(choice.jet).map((k) => {
      const x = EXTRAS[k], mine = paid(save, k, choice.jet), fitted = on.includes(k);
      return `<button type="button" class="extra" data-x="${k}" aria-pressed="${fitted}"><i></i><strong>${x.fits[choice.jet]!.name}</strong><span class="cost">${!war ? '' : mine ? (fitted ? 'Paid' : 'Yours') : money(x.priceK)}</span><span class="what">${x.note}</span></button>`;
    }).join('');
    q('.built').textContent = `${war ? 'Try anything: you pay at takeoff, and get it all back when you take it off again. ' : ''}${JETS[choice.jet].builtInNote}`;
  };
  const refresh = () => {
    const base = loads(choice.jet).find((x) => x.id === choice.load)!, extras = ticked(save, choice.jet, !!war), m = today();
    const set = fit(choice.jet, base, extras), l = set.load, j = best ? { ...toughen(set.jet), hull: set.jet.hull, gunRounds: set.jet.gunRounds } : set.jet;
    chart.draw(m, l);
    portrait(makePlayerJet(choice.jet, l, extras, !!best).root, q<HTMLCanvasElement>('.portrait'));
    q('.portrait').setAttribute('aria-label', `${j.name} carrying ${Object.entries(l.stores).map(([k, n]) => `${n} ${WEAPONS[k].name}`).join(', ')}`);
    // In a low window the text stands under the map, where there is room, instead of in the list of levels.
    if (!war) q('.task').innerHTML = `<p>${m.briefing}</p><p class="suits">${best ? 'Far more enemies and three times the weapons. Played for points.' : m.suits}</p>`;
    if (war) { drawTheatre(q<HTMLCanvasElement>('.theatre canvas'), war, choice.mission); q('.task').innerHTML = `<h2>${m.name}<i>${m.setting}</i></h2><p>${m.briefing} ${m.suits}</p><p class="gain">${again(war, m.id) ? 'Won. Fly it again for money: it takes no day, and they are back at full strength. A jet you lose is still lost.' : GAIN[m.id].before}</p>`; owe(); }
    q('.style').textContent = j.style;
    const bar = (name: string, v: number) => `<div><dt>${name}</dt><dd><i style="width:${Math.round(Math.max(0.04, Math.min(1, v)) * 100)}%"></i></dd></div>`;
    q('.bars').innerHTML = bar('Stealth', stealth(l.signature)) + bar('Speed', (j.afterburner - 60) / 135) + bar('Turning', ((j.lateral / 122) * (0.14 / j.response) ** 0.5 / (1 + l.drag)) ** 1.6) + bar('Toughness', j.hull / 215) + bar('Cannon', (j.gunRounds / WEAPONS[j.gun].burst!) / 60);
    q('figcaption').innerHTML = m.kind === 'intercept' ? '<span>Red arrows: the raids, flying toward the fleet. Blue: tankers.</span><span>Every bomber launches when its countdown ends.</span>'
      : m.kind === 'defend' ? '<span>Red arrows: where they come from. Blue: tankers.</span><span>The route circles by itself. You move left and right of it.</span>'
      : m.kind === 'ships' ? '<span>Pink triangles: their ships. Red rings: where their radar sees you with this load. Blue: tankers.</span><span>Every line over the ships is an attack run. You move left and right of it.</span>'
      : m.kind === 'escort' ? '<span>Red arrows: fighters after the bombers. Red rings: missile sites that see you with this load. Blue: tankers.</span><span>The sites fire at the bombers when they can’t see you.</span>'
      : `<span>Red rings: where long-range radar sees you with this load. Blue: tankers.</span><span>${l.signature > 0.1 ? 'Stay low behind the hills to get inside them.' : 'Slip between them. They grow while your bay doors are open.'}</span>`;
    q('[data-level]').textContent = (choice.level === 'training' ? `Hits do a quarter of the damage, with tips as you fly.${m.kind === 'intercept' ? ' Bombers take longer to launch.' : m.kind === 'ships' ? ' Ships sink sooner and take longer to launch.' : ''}` : choice.level === 'veteran' ? 'Full damage, more fighters, and crews that react faster.' : choice.level === 'ace' ? 'Hits do a quarter more damage. The most fighters and missile sites, and crews that hardly miss a beat.' : 'Full damage. A few missile hits will bring you down.')
      + (war ? ` Pays ${stale(war, m.id, choice.level) ? 'half, because you have won it at this level' : rate(war, m.id, choice.level) === 1 ? 'the normal rate' : more(rate(war, m.id, choice.level))}.` : '');
  };
  /** What takeoff costs, and whether there is money for it. */
  const owe = () => {
    const b = bill(save, choice.jet), parts = [b.jet ? `${money(b.jet)} for the ${JETS[choice.jet].name}` : '', b.extras ? `${money(b.extras)} for extras` : ''].filter(Boolean), go = q<HTMLButtonElement>('button[type=submit]');
    q('.money b').textContent = money(save.budgetK); q('.owe').textContent = parts.length ? `You pay ${parts.join(' and ')} at takeoff.${b.short ? ` That is ${money(b.short)} more than you have.` : ''}` : '';
    go.disabled = b.short > 0; go.textContent = b.short ? 'Not enough money' : 'Fly mission';
  };
  el.addEventListener('change', (e) => {
    const name = (e.target as HTMLInputElement).name; if (name === 'mode') { o.onMode((e.target as HTMLInputElement).value as Mode); return; }
    const f = new FormData(q<HTMLFormElement>('form')); choice.level = f.get('level') as Choice['level']; delete choice.mix;
    if (name === 'jet') {
      choice.jet = f.get('jet') as JetId;
      choice.load = (JETS[choice.jet].loadouts.find((l) => l.id === save.loads[choice.jet]) ?? JETS[choice.jet].loadouts[0]).id; listLoads(); listExtras();
    } else if (name === 'mission') { choice.mission = String(f.get('mission')); listLoads(); }
    else if (name === 'mix') choice.mix = f.get('mix') as Mix;
    else choice.load = String(f.get('load'));
    o.onChange({ ...choice }); if (name === 'mix') { listLoads(); q(`.mix input[value=${choice.mix}]`).focus(); } refresh();
  });
  q('.extras').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-x]'); if (!b) return;
    const k = b.dataset.x as ExtraId; tick(save, choice.jet, k, !!war);
    o.onExtras(); listExtras(); refresh(); el.querySelector<HTMLButtonElement>(`[data-x="${k}"]`)?.focus();
  });
  el.querySelector('[data-over]')?.addEventListener('click', (e) => { const b = e.currentTarget as HTMLElement; if (b.dataset.over) o.onReset(); else { b.dataset.over = 'sure'; b.textContent = 'Sure? You lose your jets, extras and money'; } });
  q('form').addEventListener('submit', (e) => { e.preventDefault(); const b = q<HTMLButtonElement>('button[type=submit]'); if (b.disabled) return; b.disabled = true; b.textContent = 'Taking off…'; o.onFly({ ...choice }); });
  root().replaceChildren(el); fitMenu(); root().scrollTop = 0; listLoads(); listExtras(); refresh();
  q<HTMLButtonElement>('button[type=submit]').focus({ preventScroll: true });
}

export function debrief(o: { world: World; /** Only the campaign pays. */ wage: { level: Level; rate: number; stale: boolean } | null; budgetK: number; report: Report | null; day: number; onAgain(): void; onPlan(): void }) {
  const w = o.world, s = settle(w), t = w.tally;
  const goal = w.mission.goal, defend = w.mission.kind === 'defend', raid = w.mission.kind === 'intercept', buffs = w.mission.kind === 'escort', ships = w.mission.kind === 'ships', plural = (n: number, a: string) => `${n} ${a}${n === 1 ? '' : 's'}`;
  const head = w.phase === 'success' ? (defend || raid || buffs || ships ? goal.won : 'Mission complete') : w.phase === 'down' ? 'Aircraft lost' : goal.missed;
  const turned = t.dodged ? ` You out-turned ${plural(t.dodged, 'missile')}.` : '';
  const sub = w.phase === 'down'
    ? (raid ? 'Stay out of the cone right behind a bomber: that is where its tail gun points. Deal with fighters before they get behind you.' : buffs ? 'Fighters turn on you once you hurt them. On TURN, throw the stick over, then go back to the bombers.' : ships ? 'Every ship has guns that reach a low jet. Stay above them, break on TURN, and knock out the launchers first.' : defend ? 'Gun trucks and flak are deadly down low. Stay above them, and dive only when you shoot.'
      : w.loadout.id === 'beast' ? 'Beast mode shows up on every radar. Stay behind the hills, and save flares for the way in.' : t.tracked > 14 ? `Radars tracked you for ${Math.round(t.tracked)} seconds. Stay lower, and keep hills between you and the red rings.` : 'Guns are deadly down low: climb over them or give them a wide berth.')
    : raid
      ? (w.phase === 'success' ? `You brought down ${t.primaries} of ${t.primariesTotal} bombers and ${t.kills.shahed ?? 0} of ${w.mission.raids!.reduce((a, r) => a + (r.swarm ?? 0), 0)} drones. ${t.saved === t.convoy ? 'Nothing got through.' : `${plural(t.convoy - t.saved, 'missile')} got through.`}` + (t.wire ? ` You came home on wire ${t.wire}.` : '') + turned : `Too many missiles got through in raid ${w.wave} of ${w.mission.raids!.length}. ${goal.tip}`)
    : ships
      ? (w.phase === 'success' ? `All ${t.primariesTotal} ships sunk in ${Math.floor(t.time / 60)}:${String(Math.floor(t.time % 60)).padStart(2, '0')}. ${t.saved === t.convoy ? 'Our own fleet was never touched.' : `Our own fleet took ${plural(t.convoy - t.saved, 'hit')}.`}` + turned : `You sank ${t.primaries} of ${t.primariesTotal} ships before too many missiles got through. ${goal.tip}`)
    : buffs
      ? (w.phase === 'success' ? (t.saved === t.convoy ? `All ${t.convoy} B-52s are on their way home.` : `${t.saved} of ${t.convoy} B-52s are on their way home.`) + turned : `They lost ${t.convoy - t.saved} of ${t.convoy} bombers and turned back. ${goal.tip}`)
    : defend
      ? (w.phase === 'success' ? (t.saved === t.convoy ? `All ${t.convoy} vehicles made it.` : `${t.saved} of ${t.convoy} vehicles made it.`) + turned : `They broke through in wave ${w.wave} of ${w.mission.waves!.length}. ${goal.tip}`)
      : w.phase === 'success'
        ? (t.tracked < 10 ? `${goal.won}, and their radars barely saw you.` : `${goal.won}. Enemy radars tracked you for ${Math.round(t.tracked)} seconds.`) + turned
        : `You left with ${t.primaries} of ${t.primariesTotal} destroyed. ${goal.tip}`;
  const list = (l: { label: string; k: number }[]) => l.map((q) => `<dt>${q.label}</dt><dd>${money(q.k)}</dd>`).join(''), kills = (Object.entries(t.kills) as [keyof typeof ENEMIES, number][]).sort((a, b) => b[1] - a[1]);
  const el = h(`<div class="over"><div class="card" role="dialog" aria-label="Debrief">
    <div><h1>${o.report?.over === 'won' ? 'You won the campaign' : o.report?.over === 'lost' ? 'The campaign is lost' : head}</h1><p style="margin-top:8px">${o.report?.over === 'won' ? `${head}. ${sub} It took you ${o.day} of ${DAYS} days.` : sub}</p>${o.report?.lines.length ? `<ul class="news">${o.report.lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}</div>
    <div class="bill"><section><h2>${o.wage ? 'Earned' : 'Destroyed'}</h2>${o.wage ? (s.earned.length ? `<dl>${list(s.earned)}</dl>` : '<p class="note">Nothing this time.</p>') : kills.length ? `<dl>${kills.map(([k, n]) => `<dt>${ENEMIES[k].name}</dt><dd>× ${n}</dd>`).join('')}</dl>` : '<p class="note">Nothing this time.</p>'}</section>
      <section><h2>On Uncle Sam’s tab</h2><dl>${list(s.spent)}<dt><b>Total</b></dt><dd><b>${money(s.cost)}</b></dd></dl></section></div>
    ${o.wage ? `<div><div class="sum"><span>You earned${o.wage.rate === 1 ? '' : ` ${money(s.gain)} × ${o.wage.rate}`}</span><b class="up">${money(Math.round(s.gain * o.wage.rate))}</b></div>
    <p class="note" style="margin-top:8px">${o.wage.rate === 1 ? '' : `${LEVELS[o.wage.level].name} pays ${o.wage.stale ? 'half the second time' : more(o.wage.rate)}. `}${o.report?.prizeK ? `Plus ${money(o.report.prizeK)} for winning the campaign. ` : ''}Your budget is now ${money(o.budgetK)}.</p></div>` : ''}
    <div class="row">${o.report ? `<button data-a>${o.report.over ? 'Start a new campaign' : o.report.extra ? 'Back to the map' : `Go to day ${o.day + 1}`}</button>` : '<button data-a>Fly again</button><button class="plain" data-p>Back to briefing</button>'}</div></div></div>`);
  el.querySelector('[data-a]')!.addEventListener('click', o.report ? o.onPlan : (e) => { (e.currentTarget as HTMLElement).textContent = 'Taking off…'; o.onAgain(); }); el.querySelector('[data-p]')?.addEventListener('click', o.onPlan);
  root().replaceChildren(el); el.querySelector<HTMLButtonElement>('[data-a]')!.focus();
}

/** The end of an arcade flight: points instead of money. */
export function scores(o: { world: World; bonus: { label: string; n: number }[]; total: number; old: number; onAgain(): void; onPlan(): void }) {
  const w = o.world, t = w.tally, num = (n: number) => n.toLocaleString('en-US'), kills = Object.entries(t.kills).sort((a, b) => b[1] - a[1]), all = kills.reduce((a, [, n]) => a + n, 0);
  const head = w.phase === 'down' ? 'Aircraft lost' : w.phase !== 'success' ? w.mission.goal.missed : w.mission.kind === 'strike' ? 'Mission complete' : w.mission.goal.won, list = (l: [string, string][]) => l.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  const el = h(`<div class="over"><div class="card" role="dialog" aria-label="Score">
    <div><h1>${head}</h1><p style="margin-top:8px">${all} destroyed. Your longest chain was ${t.longest}.${w.phase === 'success' ? '' : ' Finish the mission for a bonus.'}</p></div>
    <div class="bill"><section><h2>Destroyed</h2><dl>${list(kills.slice(0, 8).map(([k, n]) => [ENEMIES[k as keyof typeof ENEMIES].name, `× ${n}`])) || list([['Nothing this time', '']])}</dl></section><section><h2>Points</h2><dl>${list([['Kills and chains', num(t.score)], ...o.bonus.map((b): [string, string] => [b.label, num(b.n)])])}</dl></section></div>
    <div><div class="sum"><span>${w.mission.name}</span><b class="${o.total > o.old ? 'up' : ''}">${num(o.total)}</b></div>
    <p class="note" style="margin-top:8px">${o.total > o.old ? (o.old ? `A new best. It was ${num(o.old)}.` : 'Your first score here.') : `Your best here is ${num(o.old)}.`}</p></div>
    <div class="row"><button data-a>Fly again</button><button class="plain" data-p>Back to briefing</button></div></div></div>`);
  el.querySelector('[data-a]')!.addEventListener('click', (e) => { (e.currentTarget as HTMLElement).textContent = 'Taking off…'; o.onAgain(); }); el.querySelector('[data-p]')!.addEventListener('click', o.onPlan);
  root().replaceChildren(el); el.querySelector<HTMLButtonElement>('[data-a]')!.focus();
}

export function pause(o: { pad: boolean; campaign: boolean; onResume(): void; onQuit(): void }) {
  const el = h(`<div class="over"><div class="card small" role="dialog" aria-label="Paused"><h1>Paused</h1>
    <dl class="keys" style="grid-template-columns:1fr;border:0;padding:0">${(o.pad ? PAD : KEYS).map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
    <div class="row"><button data-r>Resume</button><button class="plain" data-q>${o.campaign ? 'Turn back, costs a day' : 'Quit mission'}</button></div></div></div>`);
  el.querySelector('[data-r]')!.addEventListener('click', o.onResume); el.querySelector('[data-q]')!.addEventListener('click', o.onQuit);
  root().replaceChildren(el); el.querySelector<HTMLButtonElement>('[data-r]')!.focus();
}

export function notice(title: string, body: string) {
  root().replaceChildren(h(`<div class="over"><div class="card small"><h1>${title}</h1><p>${body}</p></div></div>`));
}
