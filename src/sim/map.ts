import type { EnemyKind, MissionDef, Spawn } from './data.ts';
import { CoastTerrain, MountainTerrain, SeaTerrain, ValleyTerrain, type Terrain } from './terrain.ts';
import { Rounds, Route, type Spot } from './route.ts';

export type P2 = [x: number, z: number];
/** Everything about a mission that stays put, on one map. The simulation, the landscape and the briefing all use this. */
export interface MissionMap {
  route: Route; land: Terrain; roads: P2[][]; towns: { x: number; z: number; r: number; n: number }[];
  airfield?: { x: number; z: number; h: number; length: number };
  /** From the coordinates used in the mission file to the map. */
  place(x: number, s: number): Spot;
}

export const PADS: Partial<Record<EnemyKind, number>> = { samr: 20, tel: 14, ewr: 18, shelter: 26, bunker: 30, zsu: 9, fuel: 13, parked: 18 };
const maps = new Map<string, MissionMap>();

export function missionMap(m: MissionDef): MissionMap {
  const key = `${m.id}/${m.variant ?? ''}`, have = maps.get(key); if (have) return have;
  // In stages, the drawing shows one run at every ship, as if each of them sank.
  const route = m.route.laps ? Rounds.nominal(m.route.laps, m.route.start!, m.spawns.flatMap((q, id) => (q.stage === undefined ? [] : [{ id, stage: q.stage, at: (): [number, number] => [q.x, -q.s] }])), 16) : new Route(m.route.turns, m.route.loop?.to ?? m.length, m.route.loop ?? null);
  const t = m.terrain, land = t.kind === 'coast' ? new CoastTerrain(t, route, m.seed) : t.kind === 'mountain' ? new MountainTerrain(t, route, m.seed) : t.kind === 'sea' ? new SeaTerrain(t, route, m.seed) : new ValleyTerrain(t, m.seed);
  const place = (x: number, s: number): Spot => (m.placed === 'route' ? route.toMap(x, s) : { x, z: -s, h: 0 });
  const p2 = (x: number, s: number): P2 => { const p = place(x, s); return [p.x, p.z]; };

  // Level ground under every site, so briefing map and mission match.
  let airfield: MissionMap['airfield'];
  if (m.airfield) {
    const { x, from, to } = m.airfield, mid = place(x, (from + to) / 2), h = Math.max(3, land.height(mid.x, mid.z));
    for (let s = from; s <= to; s += 30) land.addPad(...p2(x - 16, s), 58, h);
    airfield = { x: mid.x, z: mid.z, h: mid.h, length: to - from };
  }
  const field = [...land.pads], shelf = new Map<string, number>();
  // On a mountainside a whole missile site stands on one shelf, level with its radar.
  if (land.snow) for (const sp of m.spawns) if (sp.group && sp.kind === 'samr') { const [x, z] = p2(sp.x, sp.s); shelf.set(sp.group, Math.max(3, land.height(x, z))); }
  const pad = (sp: Spawn) => {
    if (!PADS[sp.kind] || (m.airfield && sp.kind === 'parked')) return;
    // Beside the runway everything shares its level, or the tarmac ends up under a bank of earth.
    const [px, pz] = p2(sp.x, sp.s), flat = field.find((f) => Math.hypot(f.x - px, f.z - pz) < 150); land.addPad(px, pz, PADS[sp.kind]!, flat?.h ?? shelf.get(sp.group ?? ''));
  };
  m.spawns.forEach(pad);

  // Roads are drawn by hand; through the hills the main road follows a valley.
  const roads = m.roads.map((r, i) => {
    let pts = r as number[][];
    if (!i && (land instanceof CoastTerrain || land instanceof MountainTerrain)) {
      const high = land instanceof MountainTerrain, mid: number[][] = [];
      const [from, to] = land instanceof CoastTerrain ? [land.shape.hills - 150, land.shape.basin - 250] : [land.shape.from - 500, land.shape.to - 100];
      // In the mountains it keeps to the foot of the slope, clear of the lakes.
      for (let s = from + 60; s < to; s += 50) mid.push([land.valley(s)[high ? 0 : 1] + (high ? 58 : 0), s]);
      pts = [...pts.filter(([, s]) => s < from || s > to), ...mid].sort((a, b) => a[1] - b[1]);
    }
    // Short steps, so the road bends smoothly where the route does.
    const out: P2[] = [];
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, as] = pts[k], [bx, bs] = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bs - as) / 45));
      for (let j = 0; j < n; j++) out.push(p2(ax + ((bx - ax) * j) / n, as + ((bs - as) * j) / n));
    }
    const [lx, ls] = pts[pts.length - 1]; out.push(p2(lx, ls)); return out;
  });
  const towns = m.towns.map((w) => { const [x, z] = p2(w.x, w.s); return { x, z, r: w.r, n: w.n }; });
  const map = { route, land, roads, towns, airfield, place };
  maps.set(key, map); return map;
}
