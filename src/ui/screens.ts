import { EXTRAS, JETS, MISSIONS, WEAPONS, extrasFor, fit, loadoutCostK, ownKey, tankerSpots, type ExtraId, type JetId } from '../sim/data.ts';
import { makePlayerJet } from '../render/models/jets.ts';
import { portrait } from '../render/portrait.ts';
import { stealth } from './hud.ts';
import { settle, type World } from '../sim/world.ts';
import type { RouteChart } from './chart.ts';
import { DAYS, GAIN, LAST, campaignMissions, flyable, orders, type Report, type War } from '../campaign.ts';
import { HOME, PINS, drawTheatre } from './theatre.ts';

export const money = (k: number) => `${k < 0 ? '−' : ''}$${Math.abs(k) < 100 ? `${Math.round(Math.abs(k))}K` : `${(Math.abs(k) / 1000).toFixed(2)}M`}`;
const root = () => document.getElementById('screen')!;
const h = (html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
export const clearScreen = () => { root().replaceChildren(); };

const KEYS: [string, string][] = [
  ['Turn', 'Left, right'], ['Climb, dive', 'Up, down'], ['Cannon', 'Space'], ['Hit aircraft', 'F'], ['Hit the ground', 'G'],
  ['Flares and chaff', 'C'], ['Next ground target', 'T'], ['Full throttle', 'Shift'], ['Pause', 'Esc'], ['Sound on or off', 'M'], ['Radio on or off', 'V'],
];
const PAD: [string, string][] = [
  ['Turn, climb, dive', 'Left stick'], ['Cannon', 'RT'], ['Hit aircraft', 'A'], ['Hit the ground', 'X'],
  ['Flares and chaff', 'B'], ['Next ground target', 'Y'], ['Full throttle', 'LT'], ['Pause', 'Menu'],
];

export interface Choice { mission: string; jet: JetId; load: string; level: 'training' | 'combat' }
/** The part of the saved game the briefing reads, and the hangar changes. */
export interface Hangar { budgetK: number; loads: Partial<Record<JetId, string>>; owned: string[]; fitted: Partial<Record<JetId, ExtraId[]>> }

/** `war` is set while playing the campaign; without it every mission stands on its own. */
export function briefing(o: { war: War | null; onMode(campaign: boolean): void; chart: RouteChart; save: Hangar; choice: Choice; pad: boolean; onFly(c: Choice): void; onChange(c: Choice): void; onExtras(): void }) {
  const { chart, save, war } = o, choice = { ...o.choice }, ids = Object.keys(JETS) as JetId[];
  /** The mission as it would be flown today. */
  const today = () => (war ? orders(MISSIONS[choice.mission], war) : MISSIONS[choice.mission]);
  const el = h(`<div class="sheet">
    <header class="head"><h1>Strike Package</h1>
      <div class="seg mode" role="radiogroup" aria-label="Way of playing"><label><input type="radio" name="mode" value="campaign" ${war ? 'checked' : ''}>Campaign</label><label><input type="radio" name="mode" value="single" ${war ? '' : 'checked'}>Single missions</label></div>
      ${war ? `<p class="day">Day <b>${war.day}</b> of ${DAYS}</p>` : ''}<div class="money"><span>Squadron budget</span><b></b></div></header>
    <form class="plan">
      <section class="where">
        ${war ? `<div class="theatre" role="radiogroup" aria-label="Mission"><canvas aria-hidden="true"></canvas><span style="left:${HOME[0] * 100}%;top:${HOME[1] * 100}%">Carrier</span>
          ${campaignMissions().map((m) => { const done = war.done.includes(m.id); return `<label class="${done ? 'done' : m.id === LAST ? 'last' : ''}" style="left:${PINS[m.id][0] * 100}%;top:${PINS[m.id][1] * 100}%"><input type="radio" name="mission" value="${m.id}" ${m.id === choice.mission ? 'checked' : ''} ${done ? 'disabled' : ''}><b>${done ? '✓ ' : ''}${m.name}</b>${done ? '<span class="hide">, done</span>' : ''}</label>`; }).join('')}</div>`
        : `<div class="levels" role="radiogroup" aria-label="Level">${Object.values(MISSIONS).map((m) => `<label><input type="radio" name="mission" value="${m.id}" ${m.id === choice.mission ? 'checked' : ''}><b>${m.name}</b><i>${m.setting}</i><span>${m.briefing}</span><em>${m.suits}</em></label>`).join('')}</div>`}
        <figure class="chart"><figcaption></figcaption>${war ? '<div class="task"></div>' : ''}</figure>
      </section>
      <section class="hangar">
        <div class="tabs" role="radiogroup" aria-label="Jet">${ids.map((id) => `<label><input type="radio" name="jet" value="${id}" ${id === choice.jet ? 'checked' : ''} ${flyable(war, id) ? '' : 'disabled'}><b>${JETS[id].name}</b><span>${war ? (war.jets[id] ? `${war.jets[id]} left` : 'None left') : JETS[id].role}</span></label>`).join('')}</div>
        <canvas class="portrait" width="620" height="260" role="img"></canvas>
        <p class="style"></p><dl class="bars"></dl>
      </section>
      <section><h2>Weapons</h2><div class="loads" role="radiogroup" aria-label="Weapons"></div></section>
      <section><h2>Extras</h2><div class="extras"></div><p class="note built"></p></section>
      <section class="go"><div><h2>Pilot level</h2><div class="seg" role="radiogroup" aria-label="Pilot level">
        <label><input type="radio" name="level" value="training" ${choice.level === 'training' ? 'checked' : ''}>Training</label>
        <label><input type="radio" name="level" value="combat" ${choice.level === 'combat' ? 'checked' : ''}>Combat</label></div></div>
        <p class="note" data-level></p><button type="submit">Fly mission</button></section>
    </form>
    <dl class="keys" aria-label="Controls">${(o.pad ? PAD : KEYS).map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
  </div>`);
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  q('.chart').prepend(chart.el); q<HTMLFormElement>('form').id = 'plan';
  const on = () => (save.fitted[choice.jet] ??= []);
  const has = (k: ExtraId) => save.owned.includes(ownKey(k, choice.jet));

  const listLoads = () => {
    const m = today();
    q('.loads').innerHTML = JETS[choice.jet].loadouts.map((l) => { const n = tankerSpots(m, l).length; return `<label class="load"><input type="radio" name="load" value="${l.id}" ${l.id === choice.load ? 'checked' : ''}>
      <strong>${l.name}</strong><span class="cost">${money(loadoutCostK(l))} if you fire it all</span>
      <p class="stores">${Object.entries(l.stores).map(([k, n2]) => `<span>${n2} × ${WEAPONS[k].short}</span>`).join('')}</p>
      <p>${l.on[m.id] ?? l.note} ${n} tanker${n > 1 ? 's' : ''} on the way.</p></label>`; }).join('');
  };
  const listExtras = () => {
    q('.money b').textContent = money(save.budgetK);
    q('.extras').innerHTML = extrasFor(choice.jet).map((k) => {
      const x = EXTRAS[k], mine = has(k), fitted = mine && on().includes(k), dear = !mine && save.budgetK < x.priceK;
      return `<button type="button" class="extra" data-x="${k}" aria-pressed="${fitted}" ${dear ? 'disabled' : ''}><i></i><strong>${x.fits[choice.jet]!.name}</strong><span class="cost">${mine ? (fitted ? 'Fitted' : 'In store') : `Buy ${money(x.priceK)}`}</span><span class="what">${x.note}</span></button>`;
    }).join('');
    q('.built').textContent = JETS[choice.jet].builtInNote;
  };
  const refresh = () => {
    const base = JETS[choice.jet].loadouts.find((x) => x.id === choice.load)!, extras = on().filter(has), m = today();
    const { jet: j, load: l } = fit(choice.jet, base, extras);
    chart.draw(m, l);
    portrait(makePlayerJet(choice.jet, l.id, extras).root, q<HTMLCanvasElement>('.portrait'));
    q('.portrait').setAttribute('aria-label', `${j.name} carrying ${Object.entries(l.stores).map(([k, n]) => `${n} ${WEAPONS[k].name}`).join(', ')}`);
    if (war) { drawTheatre(q<HTMLCanvasElement>('.theatre canvas'), war, choice.mission); q('.task').innerHTML = `<h2>${m.name}<i>${m.setting}</i></h2><p>${m.briefing} ${m.suits}</p><p class="gain">${GAIN[m.id].before}</p>`; }
    q('.style').textContent = j.style;
    const bar = (name: string, v: number) => `<div><dt>${name}</dt><dd><i style="width:${Math.round(Math.max(0.04, Math.min(1, v)) * 100)}%"></i></dd></div>`;
    q('.bars').innerHTML = bar('Stealth', stealth(l.signature)) + bar('Speed', (j.afterburner - 60) / 135) + bar('Turning', ((j.lateral / 122) * (0.14 / j.response) ** 0.5 / (1 + l.drag)) ** 1.6) + bar('Toughness', j.hull / 215) + bar('Cannon', (j.gunRounds / WEAPONS[j.gun].burst!) / 60);
    q('figcaption').innerHTML = m.kind === 'intercept' ? '<span>Red arrows: the raids, flying toward the fleet. Blue: tankers.</span><span>Every bomber launches when its countdown ends.</span>'
      : m.kind === 'defend' ? '<span>Red arrows: where they come from. Blue: tankers.</span><span>The route circles by itself. You move left and right of it.</span>'
      : `<span>Red rings: where long-range radar sees you with this load. Blue: tankers.</span><span>${l.signature > 0.1 ? 'Stay low behind the hills to get inside them.' : 'Slip between them. They grow while your bay doors are open.'}</span>`;
    q('[data-level]').textContent = choice.level === 'training' ? `Hits do a quarter of the damage, with tips as you fly.${m.kind === 'intercept' ? ' Bombers take longer to launch.' : ''}` : 'Full damage. A few missile hits will bring you down.';
  };
  el.addEventListener('change', (e) => {
    const name = (e.target as HTMLInputElement).name; if (name === 'mode') { o.onMode((e.target as HTMLInputElement).value === 'campaign'); return; }
    const f = new FormData(q<HTMLFormElement>('form')); choice.level = f.get('level') as Choice['level'];
    if (name === 'jet') {
      choice.jet = f.get('jet') as JetId;
      choice.load = (JETS[choice.jet].loadouts.find((l) => l.id === save.loads[choice.jet]) ?? JETS[choice.jet].loadouts[0]).id; listLoads(); listExtras();
    } else if (name === 'mission') { choice.mission = String(f.get('mission')); listLoads(); }
    else choice.load = String(f.get('load'));
    o.onChange({ ...choice }); refresh();
  });
  q('.extras').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-x]'); if (!b) return;
    const k = b.dataset.x as ExtraId, list = on();
    if (!has(k)) { if (save.budgetK < EXTRAS[k].priceK) return; save.budgetK -= EXTRAS[k].priceK; save.owned.push(ownKey(k, choice.jet)); list.push(k); }
    else if (list.includes(k)) list.splice(list.indexOf(k), 1); else list.push(k);
    o.onExtras(); listExtras(); refresh(); el.querySelector<HTMLButtonElement>(`[data-x="${k}"]`)?.focus();
  });
  q('form').addEventListener('submit', (e) => { e.preventDefault(); const b = q<HTMLButtonElement>('button[type=submit]'); if (b.disabled) return; b.disabled = true; b.textContent = 'Taking off…'; o.onFly({ ...choice }); });
  root().replaceChildren(el); root().scrollTop = 0; listLoads(); listExtras(); refresh();
  q<HTMLButtonElement>('button[type=submit]').focus({ preventScroll: true });
}

export function debrief(o: { world: World; budgetK: number; report: Report | null; day: number; onAgain(): void; onPlan(): void }) {
  const w = o.world, s = settle(w), t = w.tally;
  const goal = w.mission.goal, defend = w.mission.kind === 'defend', raid = w.mission.kind === 'intercept', plural = (n: number, a: string) => `${n} ${a}${n === 1 ? '' : 's'}`;
  const head = w.phase === 'success' ? (defend || raid ? goal.won : 'Mission complete') : w.phase === 'down' ? 'Aircraft lost' : goal.missed;
  const turned = t.dodged ? ` You out-turned ${plural(t.dodged, 'missile')}.` : '';
  const sub = w.phase === 'down'
    ? (raid ? 'Stay out of the cone right behind a bomber: that is where its tail gun points. Deal with fighters before they get behind you.' : defend ? 'Gun trucks and flak are deadly down low. Stay above them, and dive only when you shoot.'
      : w.loadout.id === 'beast' ? 'Beast mode shows up on every radar. Stay behind the hills, and save flares for the way in.' : t.tracked > 14 ? `Radars tracked you for ${Math.round(t.tracked)} seconds. Stay lower, and keep hills between you and the red rings.` : 'Guns are deadly down low: climb over them or give them a wide berth.')
    : raid
      ? (w.phase === 'success' ? `You brought down ${t.primaries} of ${t.primariesTotal} bombers. ${t.saved === t.convoy ? 'Nothing got through.' : `${plural(t.convoy - t.saved, 'missile')} got through.`}` + turned : `Too many missiles got through in raid ${w.wave} of ${w.mission.raids!.length}. ${goal.tip}`)
    : defend
      ? (w.phase === 'success' ? (t.saved === t.convoy ? `All ${t.convoy} vehicles made it.` : `${t.saved} of ${t.convoy} vehicles made it.`) + turned : `They broke through in wave ${w.wave} of ${w.mission.waves!.length}. ${goal.tip}`)
      : w.phase === 'success'
        ? (t.tracked < 10 ? `${goal.won}, and their radars barely saw you.` : `${goal.won}. Enemy radars tracked you for ${Math.round(t.tracked)} seconds.`) + turned
        : `You left with ${t.primaries} of ${t.primariesTotal} destroyed. ${goal.tip}`;
  const list = (l: { label: string; k: number }[]) => l.map((q) => `<dt>${q.label}</dt><dd>${money(q.k)}</dd>`).join('');
  const el = h(`<div class="over"><div class="card" role="dialog" aria-label="Debrief">
    <div><h1>${o.report?.over === 'won' ? 'You won the campaign' : o.report?.over === 'lost' ? 'The campaign is lost' : head}</h1><p style="margin-top:8px">${o.report?.over === 'won' ? `${head}. ${sub} It took you ${o.day} of ${DAYS} days.` : sub}</p>${o.report ? `<ul class="news">${o.report.lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}</div>
    <div class="bill"><section><h2>Earned</h2>${s.earned.length ? `<dl>${list(s.earned)}</dl>` : '<p class="note">Nothing this time.</p>'}</section><section><h2>Spent</h2><dl>${list(s.spent)}</dl></section></div>
    <div><div class="sum"><span>This mission</span><b class="${s.net >= 0 ? 'up' : 'down'}">${money(s.net)}</b></div>
    <p class="note" style="margin-top:8px">${o.report?.prizeK ? `Plus ${money(o.report.prizeK)} for winning the campaign. ` : ''}Squadron budget is now ${money(o.budgetK)}.</p></div>
    <div class="row">${o.report ? `<button data-a>${o.report.over ? 'Start a new campaign' : `Go to day ${o.day + 1}`}</button>` : '<button data-a>Fly again</button><button class="plain" data-p>Back to briefing</button>'}</div></div></div>`);
  el.querySelector('[data-a]')!.addEventListener('click', o.report ? o.onPlan : (e) => { (e.currentTarget as HTMLElement).textContent = 'Taking off…'; o.onAgain(); }); el.querySelector('[data-p]')?.addEventListener('click', o.onPlan);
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
