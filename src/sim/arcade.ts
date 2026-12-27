import { type EnemyKind, type JetDef, type JetId, type Level, type Loadout, type MissionDef, type Raid, type Spawn, type Wave } from './data.ts';
import { missionMap } from './map.ts';
import { makeRng } from './math.ts';

/**
 * Arcade: the same levels with far more to shoot at and far more to shoot with.
 * It is played for points. The squadron budget and the campaign stay out of it.
 */
const made = new Map<string, MissionDef>();
/** Our own B-52s take less with every level: about 100, 87, 75 and 65% of the hits. */
const FRAIL: Record<Level, number> = { training: 1, combat: 1.15, veteran: 1.33, ace: 1.55 };

/** The mission with its extra enemies. Always the same ones, so a score can be compared. */
export function arcade(m: MissionDef, level: Level = 'combat'): MissionDef {
  const key = `${m.id} ${level}`, have = made.get(key); if (have) return have;
  const out: MissionDef = {
    ...m, arcade: true, frail: FRAIL[level], variant: `arcade${m.variant ?? ''}`, spawns: m.kind === 'strike' || m.kind === 'escort' ? crowd(m) : m.kind === 'intercept' ? flotilla(m) : m.kind === 'ships' ? escorts(m) : m.spawns, interceptors: m.kind === 'defend' || m.kind === 'ships' ? squadrons(m) : m.interceptors, waves: m.waves?.map(swell), attacks: m.attacks?.map((a) => ({ ...a, fighters: [...a.fighters, ...a.fighters.slice(0, 2).map((f) => ({ x: -f.x, alt: f.alt + 5 }))] })), raids: m.raids?.map((r) => (r.swarm ? { ...r, swarm: r.swarm * 2 } : pack(r, m.raids!.filter((q) => !q.swarm).indexOf(r)))), moreTankers: (m.moreTankers ?? 0) + 1, tough: (m.tough ?? 1) * 2.1, flights: m.flights && { every: m.flights.every * 0.6, most: m.flights.most + 1 },
  };
  made.set(key, out); return out;
}

/** Fills the way to the target: ships at sea, columns on the road, armour parked beside it, and aircraft all along. */
function crowd(m: MissionDef): Spawn[] {
  const map = missionMap(m), rnd = makeRng(m.seed * 31 + 5), out = [...m.spawns], pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const put = (kind: EnemyKind, x: number, s: number, o: Partial<Spawn> = {}) => { out.push({ kind, x: Math.round(x), s: Math.round(s), ...o }); };
  const at = (x: number, s: number) => { const p = map.place(x, s); return { shore: map.land.shore(p.x, p.z), h: map.land.height(p.x, p.z) }; };
  const free = (x: number, s: number, r: number) => out.every((q) => Math.hypot(q.x - x, q.s - s) > r);
  /** Dry, fairly level, and with nothing else on it. */
  const level = (x: number, s: number) => { const h = at(x, s).h; return h > 1.5 && at(x, s).shore > 40 && free(x, s, 24) && [[9, 0], [-9, 0], [0, 9], [0, -9]].every(([a, b]) => Math.abs(at(x + a, s + b).h - h) < 3.2); };
  const deep = (x: number, s: number) => [[0, 0], [70, 0], [-70, 0], [0, 90], [0, -90]].every(([a, b]) => at(x + a, s + b).shore < -40) && free(x, s, 90);
  // Where the main road runs, as offset and distance along the route.
  const road = (map.roads[0] ?? []).map(([x, z]) => map.route.near(x, z));
  const roadAt = (s: number) => { let b: [number, number] | null = null; for (const q of road) if (Math.abs(q[1] - s) < 60 && Math.abs(q[0]) < 200 && (!b || Math.abs(q[1] - s) < Math.abs(b[1] - s))) b = q; return b; };
  let air = 0;
  for (let s = 1250; s < m.length - 1300; s += 250 + rnd() * 110) {
    if (++air % 5 === 0) { const x = (rnd() - 0.5) * 160; put('flanker', x - 45, s, { alt: 95 + rnd() * 20 }); put('flanker', x + 45, s + 40, { alt: 95 + rnd() * 20 }); continue; }
    if (at(0, s).shore < -80) {
      if (rnd() < 0.6) { for (let n = 0, k = 0; n < 24 && k < 2; n++) { const x = (rnd() - 0.5) * 330, q = s + (rnd() - 0.5) * 130; if (deep(x, q)) { put('boat', x, q); k++; } } }
      else for (const d of [-1, 1]) put('hind', d * (45 + rnd() * 60), s, { alt: 32 + rnd() * 12 });
      continue;
    }
    const r = rnd(), lane = roadAt(s);
    if (r < 0.45 && lane) {
      // A column, nose to tail, mostly of one kind.
      const kind = pick<EnemyKind>(['tank', 'bmp', 'truck', 'technical']), n = 4 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) { const q = roadAt(s + i * 34); if (q) put(i % 3 === 2 ? 'truck' : kind, q[0], s + i * 34, { moving: true }); }
    } else if (r < 0.8) {
      const cx = lane ? lane[0] : (rnd() - 0.5) * 200; let k = 0; const kind = pick<EnemyKind>(['tank', 'bmp', 'technical']);
      for (let n = 0; n < 40 && k < 5; n++) { const x = cx + (rnd() - 0.5) * 190, q = s + (rnd() - 0.5) * 150; if (Math.abs(x) < 215 && level(x, q)) put(k++ % 4 === 3 ? 'fuel' : kind, x, q); }
    } else if (r < 0.9) { for (let n = 0; n < 30; n++) { const x = (rnd() - 0.5) * 340, q = s + (rnd() - 0.5) * 120; if (level(x, q)) { put(rnd() < 0.6 ? 'zsu' : 'manpad', x, q); break; } } }
    else for (const d of [-1, 1]) put('hind', d * (45 + rnd() * 60), s, { alt: 32 + rnd() * 12 });
  }
  return out;
}

/** Pairs of patrol boats all along the way to the fleet, and stores on the islands. The raids are the fight, so there is no flak down there: with it, only a very good pilot got through. */
function flotilla(m: MissionDef): Spawn[] {
  const map = missionMap(m), rnd = makeRng(m.seed * 17 + 3), out = [...m.spawns];
  const at = (x: number, s: number) => { const p = map.place(x, s); return { shore: map.land.shore(p.x, p.z), h: map.land.height(p.x, p.z) }; };
  const free = (x: number, s: number, r: number) => out.every((q) => Math.hypot(q.x - x, q.s - s) > r);
  const deep = (x: number, s: number) => [[0, 0], [90, 0], [-90, 0], [0, 110], [0, -110]].every(([a, b]) => at(x + a, s + b).shore < -45) && free(x, s, 90);
  const level = (x: number, s: number) => { const h = at(x, s).h; return h > 1.5 && at(x, s).shore > 14 && free(x, s, 22) && [[9, 0], [-9, 0], [0, 9], [0, -9]].every(([a, b]) => Math.abs(at(x + a, s + b).h - h) < 3.4); };
  for (let s = 1500; s < m.length - 2600; s += 940 + rnd() * 300) {
    let left = 2;
    for (let n = 0; n < 40 && left; n++) { const x = (rnd() - 0.5) * 400, q = s + (rnd() - 0.5) * 220; if (deep(x, q)) { out.push({ kind: 'boat', x: Math.round(x), s: Math.round(q) }); left--; } }
  }
  const post: EnemyKind[] = ['fuel', 'truck', 'truck', 'fuel', 'truck', 'technical'];
  for (const i of (m.terrain as { islands?: { x: number; s: number; r: number }[] }).islands ?? []) {
    let left = i.r > 100 ? 6 : 3;
    for (let n = 0; n < 160 && left; n++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * i.r, x = i.x + Math.sin(a) * r, s = i.s + Math.cos(a) * r; if (Math.abs(x) < 330 && level(x, s)) { out.push({ kind: post[6 - left], x: Math.round(x), s: Math.round(s) }); left--; } }
  }
  return out;
}
/** A ring of patrol boats around the big ships, with a corvette on two sides. It is the first thing you meet on the way in. */
function escorts(m: MissionDef): Spawn[] {
  const c = m.center!, out = [...m.spawns, { kind: 'boat' as EnemyKind, x: -90, s: -c.s + 2500 }, { kind: 'boat' as EnemyKind, x: 110, s: -c.s + 2620 }];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) * Math.PI) / 4, x = c.x + Math.sin(a) * 800, s = c.s + Math.cos(a) * 1080;
    // They circle, so the two of a pair stay well apart.
    if (k % 4 === 2) out.push({ kind: 'corvette', x: Math.round(x), s: Math.round(s) });
    else for (const d of [-115, 115]) out.push({ kind: 'boat', x: Math.round(x + Math.cos(a) * d), s: Math.round(s - Math.sin(a) * d) });
  }
  return out;
}
/** Twice the fighters: one or two with every wave. */
const squadrons = (m: MissionDef): Spawn[] => Array.from({ length: 8 }, (_, i) => ({ kind: 'flanker', x: (i % 2 ? 1 : -1) * (45 + 13 * (i >> 1)), s: 0, alt: 92 + (i % 3) * 7 }));

/** Twice the vehicles, and helicopters in every wave after the first. */
const swell = (w: Wave, i: number): Wave => ({ ...w, units: [...w.units.map((u) => ({ ...u, n: u.kind === 'zsu' || u.kind === 'manpad' ? u.n : u.n * 2 - (u.more ?? 0) })), ...(i ? [{ kind: 'hind' as EnemyKind, n: 2, from: i % 2 ? 60 : 245, dist: 1350 }] : [])] });
/** The size of bomber each raid is built around. */
const TIERS: EnemyKind[] = ['fullback', 'fullback', 'backfire', 'backfire', 'bear', 'blackjack'];
/** Two or three more bombers in a second rank, and more fighters. They need a little longer to launch. */
const pack = (r: Raid, i: number): Raid => ({
  ...r, launch: r.launch + 4, bombers: [...r.bombers, ...(i < 2 ? [-120, 120] : [-195, 25, 195]).map((x, n) => ({ kind: TIERS[n === 1 ? i : Math.max(0, i - 1)], x, ahead: 185 + n * 14, alt: 74 + n * 4 }))],
  fighters: [...r.fighters, { x: i % 2 ? 130 : -130, alt: 112 }, ...(i > 1 ? [{ x: i % 2 ? -150 : 150, alt: 106 }] : [])],
});

/** Three times the weapons, and rocket pods. The F-35A takes StormBreakers inside instead, to stay hidden. (The F-14D never carried these rockets, but without them the drones are too much for it.) */
export function arm(id: JetId, l: Loadout): Loadout {
  const more = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, n * 3]));
  const stores = more(l.stores), internal = more(l.internal); if (!stores.aim9x && !stores.aim9m) stores.aim9x = 6;
  if (id === 'f35a') { stores.gbu53 = 24; internal.gbu53 = 24; if (stores.aim9x && !l.stores.aim9x) { delete stores.aim9x; stores.aim120 += 6; internal.aim120 += 6; } }
  else stores.agr20 = 38;
  return { ...l, stores, internal, drag: l.drag * 0.5, tankers: Math.min(3, l.tankers + 1) };
}
/** A tougher jet with a gun that hardly needs to rest. */
export const toughen = (j: JetDef): JetDef => ({ ...j, hull: j.hull * 1.25, countermeasures: j.countermeasures * 2, gunRounds: j.gunRounds * 3, fuel: j.fuel * 1.5 });

/** Seconds a chain lasts after a kill, and how it multiplies the points. */
export const CHAIN = 4;
export const times = (n: number) => Math.min(8, 1 + Math.floor(n / 4));
/** Points for one kill before the chain counts. */
export const points = (rewardK: number) => Math.max(50, Math.round(rewardK / 50) * 50);
