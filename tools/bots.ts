import { DODGE_EARLY, idleInput, MIN_AGL, type PlayerInput, type World } from '../src/sim/world.ts';
import { WEAPONS } from '../src/sim/data.ts';
import { StripTerrain } from '../src/sim/terrain.ts';
import { clamp, dist2, dist3 } from '../src/sim/math.ts';

/** Simple test pilots, used to check that the mission is winnable and that good flying pays. */
export type Bot = (w: World) => PlayerInput;

/** Never touches the stick. */
export const passenger: Bot = () => idleInput();

/** Flies at medium height, shoots at whatever is locked, dodges late and forgets countermeasures half the time. */
export function novice(seed = 1): Bot {
  let r = seed * 1000 + 7;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  let jinkT = 0, jink = 0;
  return (w) => {
    const i = idleInput(), p = w.player;
    jinkT -= 1 / 60;
    if (jinkT <= 0) { jinkT = 0.8 + rnd() * 1.6; jink = (rnd() - 0.5) * 1.4; }
    i.x = jink - p.x / 300;
    // Even a beginner turns toward the thing in the target box.
    const box = w.mission.kind === 'defend' || w.mission.kind === 'ships' ? w.entity(p.surface.target) : undefined; if (box) i.x = clamp((box.x - p.x) / 60 + jink * 0.4, -1, 1);
    if (w.mission.kind === 'intercept') { const b = w.entity(p.air.target) ?? w.entities.find((e) => e.slot && !e.dead && e.state === 'run'); if (b) { i.x = clamp((b.x - p.x) / 60 + jink * 0.4, -1, 1); if (p.z - b.z > 260 && !w.jet.afterburning) i.burner = true; } }
    if (w.mission.kind === 'escort') { const b = w.entity(p.air.target); if (b) i.x = clamp((b.x - p.x) / 60 + jink * 0.4, -1, 1); }
    i.climb = p.agl > 75 ? -0.3 : p.agl < 60 ? 0.3 : 0;
    if (w.deck?.state === 'approach') return { ...idleInput(), x: clamp(-w.deck.dx / 14, -1, 1), climb: clamp(-w.deck.dy / 12, -1, 1) };
    const near = w.missiles.find((m) => !m.own && !m.other && m.lock && dist3(m, p) < 150);
    if (near) { i.x = Math.sign(jink || 1); if (rnd() < 0.02) i.counter = true; }
    shoot(w, i, true);
    return i;
  };
}

/** Uses the ground, pops up to bomb, breaks hard as missiles close in, drops chaff on time and visits the tankers. */
export function veteran(): Bot {
  let dir = 1, last = -9;
  return (w) => {
    const i = idleInput(), p = w.player, s = w.anchor + p.fwd, hot = w.player.sigma > 0.1;
    if (w.deck?.state === 'approach') return { ...i, x: clamp(-w.deck.dx / 6, -1, 1), climb: clamp(-w.deck.dy / 4, -1, 1) };
    let want = p.x * 0.6;
    const land = w.map.land;
    if (land instanceof StripTerrain && land.inHills(s + 120)) { const [a, b] = land.valley(s + 60); want = Math.abs(p.x - a) < Math.abs(p.x - b) ? a : b; }
    for (const e of w.entities) {
      if (e.dead || e.friend || e.z > p.z + 30) continue;
      const d = dist2(e, p);
      if ((e.kind === 'zsu' || e.kind === 'corvette' || e.kind === 'boat' || e.kind === 'manpad') && d < 330 && Math.abs(e.x - want) < 130) want += Math.sign(want - e.x || 1) * 60;
    }
    // Over the convoy: line up on whatever is most worth shooting ahead.
    if (w.mission.kind === 'defend') {
      let best = 1e9;
      for (const e of w.entities) {
        const f = p.z - e.z, off = Math.abs(e.x - p.x);
        if (e.dead || !e.raider || f < 40 || f > 700 || Math.abs(e.x) > 300 || off > f * 1.2) continue;
        const v = f * 0.5 + off - (e.state === 'fight' ? 150 : 0); if (v < best) { best = v; want = clamp(e.x, -225, 225); }
      }
    }
    if (w.mission.kind === 'intercept') {
      // The nearest bomber that can still launch, or a missile already on its way.
      let best = 1e9;
      for (const e of w.entities) { const f = p.z - e.z; if (e.dead || f < 30 || f > 760 || !(e.kind === 'asm' || (e.slot && e.state === 'run'))) continue; const v = Math.abs(e.x - p.x) + f * 0.3 - (e.kind === 'asm' ? 300 : 0); if (v < best) { best = v; want = clamp(e.x, -225, 225); if (f > 260 && !w.jet.afterburning) i.burner = true; } }
    }
    if (w.mission.kind === 'ships') {
      // A missile on its way to our fleet first, then a ship of this stage, then the nearest.
      let best = 1e9; for (const e of w.entities) { const f = p.z - e.z; if (e.dead || f < 60 || f > 760 || Math.abs(e.x) > 330 || !(e.ship || e.kind === 'asm')) continue; const v = Math.abs(e.x - p.x) + f * 0.4 - (e.kind === 'asm' ? 400 : (e.stage ?? 0) <= (w.rounds?.lap ?? 0) ? 160 : 0); if (v < best) { best = v; want = clamp(e.x, -225, 225); } }
    }
    if (w.mission.kind === 'escort') {
      // Fighters behind the bombers first.
      let best = 1e9; for (const e of w.entities) { const f = p.z - e.z; if (e.dead || e.state !== 'stalk' || f < 30 || f > 700) continue; const v = Math.abs(e.x - p.x) + f * 0.3; if (v < best) { best = v; want = clamp(e.x, -225, 225); } }
    }
    i.x = clamp((want - p.x) / 30, -1, 1);

    // Above the guns when circling a fight, low between the hills otherwise.
    let agl = w.mission.kind === 'defend' ? 104 : w.mission.kind === 'intercept' ? 84 : w.mission.kind === 'escort' ? 100 : w.mission.kind === 'ships' ? 116 : 30;
    if (w.entities.some((e) => !e.dead && (e.kind === 'zsu' || e.kind === 'boat') && dist2(e, p) < 280 && e.z < p.z + 60)) agl = 110;
    const primary = w.mission.kind === 'ships' ? undefined : w.entities.find((e) => e.primary && !e.dead && p.z - e.z < 560 && p.z - e.z > 0);
    if (primary) { agl = 120; i.x = clamp((primary.x - p.x) / 40, -1, 1); }
    const tk = w.tankers.find((q) => !q.leaving && p.z - q.z < 330 && p.z - q.z > 0);
    const dry = w.mission.kind !== 'intercept' ? w.mission.kind === 'ships' && !w.entities.some((e) => e.kind === 'asm') :  !Object.keys(p.stores).some((k) => p.stores[k] > 0 && WEAPONS[k].kind === 'aam');
    if (tk && (!primary || dry)) i.x = clamp((tk.x - p.x) / 14, -1, 1);
    i.climb = clamp((agl - p.agl) / 12, -1, 1);
    if (p.agl <= MIN_AGL + 1 && i.climb < 0) i.climb = 0;

    const inbound = w.missiles.filter((m) => !m.own && !m.other && m.lock).sort((a, b) => dist3(a, p) - dist3(b, p))[0];
    if (inbound) {
      const d = dist3(inbound, p), now = w.timeToHit(inbound) < DODGE_EARLY * 0.75;
      // Hold until it is close, then throw the stick the other way.
      if (now && w.time - last > 0.6) { dir = -dir; if (Math.abs(p.x) > 150) dir = -Math.sign(p.x); last = w.time; }
      if (d < 230) { i.x = now ? dir : 0; if (inbound.seeker === 'command') i.climb = -1; }
      if (d < 170 && d > 60 && p.counterCool <= 0 && p.counters > (hot ? 0 : 2)) i.counter = true;
    }
    shoot(w, i, false);
    return i;
  };
}

function shoot(w: World, i: PlayerInput, greedy: boolean) {
  const p = w.player;
  const a = w.entity(p.air.target);
  if (a && p.air.lock >= 1 && !w.covered(a) && (greedy || a.kind === 'flanker' || a.kind === 'asm' || w.mission.kind === 'intercept')) i.missile = true;
  const g = w.entity(p.surface.target), id = p.surface.weapon;
  if (g && p.surface.lock >= 1 && !w.covered(g)) {
    // Keep enough back for the shelters.
    const left = w.tally.primariesTotal - w.tally.primaries, small = id === 'gbu39' || id === 'gbu53', each = small ? 3 : 1;
    const other = id === 'agm88' || (small && p.stores.gbu31 >= left) || (id === 'agm65' && p.stores.gbu31 >= left);
    if (w.mission.kind === 'defend' || w.mission.kind === 'ships' || g.primary || other || p.stores[id] > left * each) i.bomb = true;
  }
  const reach = WEAPONS[w.jet.gun].range! * 0.8;
  for (const e of w.entities) {
    if (e.dead || e.friend || e.def.hardened || e.kind === 'corvette') continue;
    const d = dist2(e, p), ang = Math.atan2(e.x - p.x, p.z - e.z);
    if (d < reach && d > 30 && Math.abs(ang) < 0.1) i.gun = true;
  }
}
