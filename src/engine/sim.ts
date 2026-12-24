// the idle engine: one fixed step over a level. no DOM, no clock, no real dice,
// so the same seed and the same stick play the same game and tests can drive it.
//
// the loop it runs: a ride drops arrivals, they walk through to a check-in queue,
// an actor at the desk checks them in while there is a free bed, an actor leads
// them to a home. at home their needs run down: some they see to themselves, for
// the rest they wait with a bubble to be led to the right room. content residents
// drop coins. after their time is served they wait to be led to the release desk,
// which pays and earns a star; stars raise the rank, and the rank opens price pads.
import { roll } from "./rng.ts";
import { collide, dist, inside, nav, near, route as navRoute, walls, WALL, type Nav } from "./geom.ts";
import type {
  Agent, AgentKind, Alert, AnyStation, BoostKind, Claim, Coin, Dirt, Fairy, Grab, Job, LevelDef, Mess, Mood, MountKind, PadDef, Pt, Rect, ReleaseDef, Stick, Took, World,
} from "./types.ts";

export const DT = 1 / 60;
export const AGENT_SPEED = 80;
export const HELPER_SPEED = 85;
export const PICKUP_RADIUS = 40;
export const FOLLOW_GAP = 18;
export const HELPER_LINE = 2;
export const HELPER_CARRY = 4;
/** how fast the ride drives in and out, before a faster one is bought */
export const RIDE_SPEED = 180;
export const CLEAN_TIME = 0.4;
/** how long the player, or a guard, stands still by someone before they join the line, in seconds */
export const HOLD = 0.6;
/** how much faster than their leader the player's followers catch up: each a little
 * different, by id and a slow swing over time, never down to the leader's own speed */
export const CATCH_MIN = 1.1;
export const CATCH_MAX = 1.3;
const BODY = 10;
const PAD_R = 24;
/** how long to stand still on a pad before it starts taking coins, in seconds. walking
 * never pays, so this only has to be long enough that brushing to a stop on one is not a yes */
export const PAD_WAIT = 0.2;
/** how far apart idle helpers stand */
const IDLE_GAP = 16;
const MESS_R = 20;
const COIN_R = 24;
const PILE_R = 30;
/** the least a desk's pile must hold before a collector walks over for it, and takes it */
export const COLLECT_MIN = 6;
/** the least money lying together on the floor (a home's, or a reward's) a collector walks over for. a heap
 * it passes on its way anywhere it takes too, whole */
export const FLOOR_MIN = 3;
const BOOST_R = 22;
/** how near to an incident counts as being there to calm it */
export const ALERT_R = 40;
const TRAIL_STEP = 3;
/** seconds home before a resident asks to be led anywhere */
export const SETTLE = 2;
/** the dirtiest a clogged seat gets */
export const DIRT_MAX = 4;
/** seconds for a clogged seat to seep one level dirtier on its own. far longer than CLEAN_TIME,
 * so someone cleaning always wins */
export const SEEP = 30;
/** from this dirty on, a home's own seat makes its residents restless */
export const DIRT_UNREST = 2;
/** unrest at which a resident is upset */
export const UPSET = 0.6;
/** unrest per second: for each need below the threshold, for a dirty seat at home, and the fall
 * per second while there is neither */
export const U_NEED = 1 / 90;
export const U_DIRT = 1 / 90;
export const U_CALM = 1 / 30;
/** the way out of the release desk: seconds someone set free stands at the desk for their papers,
 * and how far into that the stamp comes down on them */
export const STAMP_HOLD = 0.8;
export const STAMP_AT = 0.4;
/** how far apart people stand while they wait at the release desk */
const STAMP_GAP = 16;
/** where the stamp comes down on the release desk: three quarters along it */
export const stampAt = (st: ReleaseDef): Pt => ({ x: st.prop.x + st.prop.w * 0.75, y: st.prop.y + st.prop.h / 2 });
/** the places to stand for the papers, nearest the stamp first: a grid STAMP_GAP apart over the room
 * the desk is in, clear of its walls, out of the desk and off the actor's own spot. made once a desk */
const spotsKept = new Map<string, Pt[]>();
function stampSpots(l: LevelDef, st: ReleaseDef): Pt[] {
  const key = `${l.id}:${st.id}`;
  const kept = spotsKept.get(key);
  if (kept) return kept;
  const base = { x: stampAt(st).x, y: st.at.y };
  const room = l.rooms.find((r) => inside(st.at, r.rect))?.rect;
  const edge = WALL / 2 + BODY, p = st.prop;
  const out: Pt[] = [];
  for (let i = -16; i <= 16; i++)
    for (let j = -16; j <= 16; j++) {
      const s = { x: base.x + i * STAMP_GAP, y: base.y + j * STAMP_GAP };
      if (room && (s.x < room.x + edge || s.x > room.x + room.w - edge || s.y < room.y + edge || s.y > room.y + room.h - edge)) continue;
      if (!room && Math.abs(j) > 0) continue;
      if (s.x > p.x - BODY && s.x < p.x + p.w + BODY && s.y > p.y - BODY && s.y < p.y + p.h + BODY) continue;
      if (dist(s, st.at) < STAMP_GAP) continue;
      out.push(s);
    }
  out.sort((a, b) => dist(a, base) - dist(b, base) || b.x - a.x || a.y - b.y);
  if (!out.length) out.push(base);
  spotsKept.set(key, out);
  return out;
}
/** where someone set free stands for their papers: by the stamp on the side of the desk the actor
 * stands, the next one along beside them, and so on out. everyone at the desk at once has their own */
export const stampSpot = (l: LevelDef, st: ReleaseDef, place: number): Pt => {
  const spots = stampSpots(l, st);
  return spots[place % spots.length];
};
/** someone at the release desk whose papers have been stamped, or on the way out after */
export const stamped = (a: Agent) => a.state === "leave" || (a.state === "stamp" && a.t >= STAMP_AT - 1e-9);

type Kind = AnyStation["kind"];
type S<K extends Kind> = Extract<AnyStation, { kind: K }>;
const all = <K extends Kind>(l: LevelDef, kind: K) => l.stations.filter((s) => s.kind === kind) as S<K>[];
const byId = (l: LevelDef, id: string) => l.stations.find((s) => s.id === id);

export function create(levels: LevelDef[], level = 0, seed = 1): World {
  const l = levels[level];
  return {
    v: 3, level, steps: 0, rng: seed >>> 0, nextId: 2, coins: 0,
    agents: [agent(1, "player", l.start, 0, l)],
    bought: [], paid: {}, stock: {}, piles: {}, messes: [], dirt: {}, floor: [],
    ride: { state: "away", x: -100, t: 1 }, clock: {},
    carryMax: l.carry, lineMax: l.line, speed: l.speed, rank: 1, stars: 0, released: 0, settled: 0,
    alert: null, fightIn: l.fights.every, riotCalm: 0, sickIn: l.sick.every, boost: { x: 0, y: 0, here: false, t: l.boost.every }, boosted: 0,
    boostKind: "skates", mountKind: "skates", fairy: idleFairy(), picked: { n: 0, kind: "skates" }, took: noneTaken(), grab: null,
    nurse: nurseHome(l),
  };
}
const noneTaken = (): Took => ({ n: 0, floor: 0, rank: 0, piles: {} });
const idleFairy = (): Fairy => ({ todo: [], visits: 0, x: 0, y: 0, target: null, t: 0 });
function agent(id: number, kind: AgentKind, at: Pt, look: number, l: LevelDef): Agent {
  const a: Agent = {
    id, kind, x: at.x, y: at.y, face: 1, moving: false, walk: 0, look, tags: [], state: kind === "agent" ? "arrive" : "idle",
    leader: -1, house: "", slot: -1, station: "", seat: -1,
    needs: kind === "agent" ? Object.fromEntries(l.needs.map((n) => [n.id, n.start])) : {},
    unrest: 0, served: 0, hurt: 0, rest: 0, t: 0, carry: 0, cash: 0, path: [], trail: [],
  };
  if (kind === "collector") a.banked = 0;
  return a;
}

/** a seat that clogs: a home's own facility seat, where it is (`seatAt`), where its dirt is cleaned
 * from (`at`), and whose home it is */
export interface Spot { key: string; station: string; seat: number; at: Pt; seatAt: Pt; house: string }
const spotCache = new WeakMap<LevelDef, Spot[]>();
/** every seat in the level that clogs with use, in station and seat order. worked out once a level */
export function dirtSpots(l: LevelDef): Spot[] {
  let got = spotCache.get(l);
  if (!got) {
    got = [];
    for (const st of l.stations)
      if (st.kind === "facility")
        for (let i = 0; i < st.seats.length; i++) {
          const seat = st.seats[i];
          if (seat.house) got.push({ key: `${st.id}:${i}`, station: st.id, seat: i, at: seat.messAt ?? seat.at, seatAt: seat.at, house: seat.house });
        }
    spotCache.set(l, got);
  }
  return got;
}
/** how dirty a seat is, 0 when it never was */
export const dirtLevel = (w: World, key: string) => w.dirt[key]?.level ?? 0;
const dirtOf = (w: World, key: string) => (w.dirt[key] ??= { level: 0, clean: 0, removed: 0 });
/** the one way dirt comes off a seat, whoever takes it: `removed` counts every bit. once it is clean,
 * any clean under way is gone with it */
function scrub(d: Dirt, amount: number) {
  if (amount <= 0) return;
  d.level = amount >= d.level ? 0 : d.level - amount;
  d.removed += amount;
  if (d.level === 0) d.clean = 0;
}
/** anything for a cleaner to do: a mess on the floor, or a seat that is clogged */
export const messy = (w: World, l: LevelDef) => w.messes.length > 0 || dirtSpots(l).some((s) => dirtLevel(w, s.key) > 0);

function rand(w: World) {
  const [v, next] = roll(w.rng);
  w.rng = next;
  return v;
}
export const player = (w: World) => w.agents[0];
export const isOpen = (w: World, id?: string) => !id || w.bought.includes(id);
const isActor = (a: Agent) => a.kind !== "agent";
export const followers = (w: World, leader: Agent) =>
  w.agents.filter((a) => a.leader === leader.id && a.state === "follow").sort((a, b) => a.t - b.t);
export const population = (w: World) => w.agents.filter((a) => a.kind === "agent").length;
export function capacity(w: World, l: LevelDef) {
  return all(l, "house").filter((h) => isOpen(w, h.locked)).reduce((n, h) => n + h.seats.length, 0);
}
/** beds not slept in and not promised to someone checked in and on the way */
export function freeBeds(w: World, l: LevelDef) {
  const promised = w.agents.filter((a) => a.kind === "agent" && (a.house || a.state === "ready" || (a.state === "follow" && !a.house))).length;
  return capacity(w, l) - promised;
}
const queued = (w: World) => w.agents.filter((a) => a.state === "queue").sort((a, b) => a.t - b.t);
const checkedIn = (w: World) => w.agents.some((a) => a.state === "ready");
/** the check-in queue is waiting, every bed is spoken for, and nobody checked in is still on the way to the
 * bed they were promised, waiting at the desk or led there: a bed with someone coming for it is not a missing one */
export const noBed = (w: World, l: LevelDef) =>
  queued(w).length > 0 && freeBeds(w, l) <= 0 && !w.agents.some((a) => a.state === "ready" || (a.state === "follow" && !a.house));
/** a check-in can happen: someone queued, a bed for them, and a spot by the desk for them to stand in */
const canCheckIn = (w: World, l: LevelDef) =>
  queued(w).length > 0 && freeBeds(w, l) > 0 && w.agents.filter((a) => a.state === "ready").length < all(l, "checkin").reduce((n, s) => n + s.out.length, 0);
export const rankNeed = (w: World, l: LevelDef) => l.rankStars[Math.min(w.rank - 1, l.rankStars.length - 1)];

/** the one judge of how someone feels, worst first: a need run out, unrest built up, a need low */
export function mood(l: LevelDef, a: Agent): Mood {
  const v = Object.values(a.needs);
  if (v.some((n) => n <= 0)) return "cross";
  if ((a.unrest ?? 0) >= UPSET) return "upset";
  if (v.some((n) => n < l.threshold)) return "needy";
  return "ok";
}
/** what an agent wants most right now, if anything */
export function wants(l: LevelDef, a: Agent, escortOnly = false): string | null {
  let best: string | null = null;
  for (const n of l.needs)
    if ((!escortOnly || n.escort) && a.needs[n.id] < l.threshold && (!best || a.needs[n.id] < a.needs[best])) best = n.id;
  return best;
}
export const isDone = (l: LevelDef, a: Agent) => a.kind === "agent" && !!a.house && a.served >= l.serve;
/** resting off a bump at home: nowhere to go, in no incident, not released, until it is well */
export const resting = (a: Agent) => (a.hurt ?? 0) > 0;
/** at home and well: the only residents an incident, a service or a lead out can take */
const atEase = (a: Agent) => a.state === "home" && !resting(a);
/** the service a bump is seen to at: a facility meeting this takes the recovery work off faster than
 * rest at home. it is never a need that runs down, so it is never in `needs` */
export const CARE = "care";
/** recovery work taken off per second in a care seat, against 1 a second resting at home */
export const CARE_RATE = 2.5;
const isCare = (st: AnyStation | undefined): boolean => st?.kind === "facility" && st.need === CARE && !!st.zone;
/** an open, free care seat for this resident, if any: the first care station's first one */
function careSeat(w: World, l: LevelDef, a: Agent): { st: S<"facility">; seat: number } | null {
  for (const st of l.stations) {
    if (!isCare(st)) continue;
    const seat = seatFor(w, st, CARE, a);
    if (seat >= 0) return { st: st as S<"facility">, seat };
  }
  return null;
}
/** how many care beds are open: none until the room is bought */
const careBeds = (w: World, l: LevelDef) =>
  l.stations.reduce((n, st) => n + (isCare(st) ? (st as S<"facility">).seats.filter((s) => isOpen(w, s.locked)).length : 0), 0);
/** the care station the nurse works at, once its room is open */
function nurseRoom(w: World, l: LevelDef): S<"facility"> | null {
  for (const st of l.stations) {
    if (!isCare(st)) continue;
    const care = st as S<"facility">;
    if (care.keeper && care.seats.length && isOpen(w, care.seats[0].locked)) return care;
  }
  return null;
}
/** where the nurse is, once the room she works in is open */
export function nurseAt(w: World, l: LevelDef): Pt | null {
  return nurseRoom(w, l) ? { x: w.nurse.x, y: w.nurse.y } : null;
}
/** how fast the nurse walks between beds, and the seconds she spends treating each one */
export const NURSE_SPEED = 80;
export const TREAT = 1.2;
/** the recovery work someone in a care bed cannot get below until the nurse has seen them: nobody walks
 * out untreated. a full case is seen long before it gets this low */
export const TREAT_LEFT = 1;
/** someone in a care bed, settled in it, the nurse has not treated yet */
const untreated = (l: LevelDef, a: Agent) => inCare(l, a) && !a.path.length && a.treat === undefined;
/** where the nurse stands to treat someone: beside their bed, on the side toward the middle of the room */
export function bedside(l: LevelDef, a: Agent): Pt | null {
  const st = byId(l, a.station);
  if (st?.kind !== "facility" || !st.zone || !st.seats[a.seat]) return null;
  const seat = st.seats[a.seat].at, mid = st.zone.x + st.zone.w / 2;
  return { x: seat.x + (seat.x < mid ? 22 : -22), y: seat.y + 6 };
}
/** what the nurse treats someone with: what the content gives for their trouble, or a bump's ice pack */
export const cureOf = (l: LevelDef, a: Agent) => (a.sick && l.sick.cures?.[a.sick]) || "ice";
/** the nurse's round: to the bed of whoever has lain there longest (`t`, seconds in the care bed; the lower
 * id on a tie), a moment treating them, then the next, and back to her spot when nobody is waiting. she
 * walks no route: the office is open floor and she never leaves it */
function nursing(w: World, l: LevelDef) {
  const care = nurseRoom(w, l);
  if (!care?.keeper) return;
  const n = w.nurse;
  let p = n.patient >= 0 ? w.agents.find((a) => a.id === n.patient && untreated(l, a)) : undefined;
  if (!p) {
    n.patient = -1;
    n.t = 0;
    p = w.agents.filter((a) => untreated(l, a)).reduce<Agent | undefined>((m, a) => (!m || a.t > m.t || (a.t === m.t && a.id < m.id) ? a : m), undefined);
    if (p) n.patient = p.id;
  }
  const to = (p && bedside(l, p)) || care.keeper;
  const d = dist(n, to), s = NURSE_SPEED * DT;
  if (d > s) {
    n.x += ((to.x - n.x) / d) * s;
    n.y += ((to.y - n.y) / d) * s;
    return;
  }
  n.x = to.x;
  n.y = to.y;
  if (!p) return;
  n.t += DT;
  if (n.t < TREAT - 1e-9) return;
  p.treat = 0;
  n.patient = -1;
  n.t = 0;
}
const nurseHome = (l: LevelDef) => {
  const care = l.stations.find(isCare) as S<"facility"> | undefined;
  const at = care?.keeper ?? l.start;
  return { x: at.x, y: at.y, patient: -1, t: 0 };
};
/** a resident resting off a bump at home who may be led to care: its own allowance, apart from atEase,
 * so a bumped one is still in no incident and never let out */
const careWaiting = (w: World, l: LevelDef, a: Agent) => a.state === "home" && resting(a) && a.rest >= SETTLE && !!careSeat(w, l, a);
/** a follower holding a care seat it is being led to */
const booked = (a: Agent) => a.state === "follow" && !!a.station;
/** being seen to in a care seat, for the screen */
export const inCare = (l: LevelDef, a: Agent) => a.state === "use" && isCare(byId(l, a.station));
/** a resident at home who is waiting to be led somewhere */
const waiting = (w: World, l: LevelDef, a: Agent) =>
  (atEase(a) && a.rest >= SETTLE && (isDone(l, a) || !!wants(l, a, true))) || careWaiting(w, l, a);

export function padVisible(w: World, p: PadDef) {
  return !w.bought.includes(p.id) && isOpen(w, p.after);
}

/** the last purchased content stage, with no cached or saved copy of its values */
export function stationTier(w: World, st: AnyStation) {
  return st.tiers?.findLast(t => isOpen(w, t.pad));
}

export function helperSpeed(w: World, l: LevelDef) {
  return l.pads.findLast(p => p.unlock.helperSpeed !== undefined && isOpen(w, p.id))?.unlock.helperSpeed ?? HELPER_SPEED;
}
export function helperCarry(w: World, l: LevelDef) {
  return l.pads.findLast(p => p.unlock.helperCarry !== undefined && isOpen(w, p.id))?.unlock.helperCarry ?? HELPER_CARRY;
}

/** a station hands out one thing every `every` seconds while someone stays */
function tick(w: World, key: string, every: number, live: Set<string>) {
  live.add(key);
  w.clock[key] = (w.clock[key] ?? 0) + DT;
  if (w.clock[key] < every) return false;
  w.clock[key] -= every;
  return true;
}

/** step toward a point, keeping the walk cycle and facing honest; true once there */
function walkTo(a: Agent, to: Pt, speed: number) {
  const dx = to.x - a.x, dy = to.y - a.y, d = Math.hypot(dx, dy), s = speed * DT;
  if (d < 0.01) return true;
  if (Math.abs(dx) > 0.5) a.face = dx > 0 ? 1 : -1;
  a.moving = true;
  if (d <= s) {
    a.x = to.x;
    a.y = to.y;
    a.walk += d;
    return true;
  }
  a.x += (dx / d) * s;
  a.y += (dy / d) * s;
  a.walk += s;
  return false;
}
/** follow the waypoints; true at the end */
function walkPath(a: Agent, speed: number) {
  while (a.path.length) {
    if (!walkTo(a, a.path[0], speed)) return false;
    a.path.shift();
    if (a.path.length && a.moving) return false;
  }
  return true;
}

// walls and the walking grid change only when something is bought, so keep them
const cache = new Map<string, { walls: Rect[]; nav: Nav }>();
function grid(w: World, l: LevelDef, agents: boolean, forPlayer = false) {
  const key = `${l.id}:${agents}:${forPlayer}:${[...w.bought].sort().join()}`;
  let got = cache.get(key);
  if (!got) {
    if (cache.size > 40) cache.clear();
    const ws = walls(l, (r) => isOpen(w, r.locked), agents);
    // NPCs may use the road. A route driven by the player stick must stay inside its clamp.
    const spawn = all(l, "spawn")[0];
    const bounds = forPlayer ? { x: BODY, y: BODY, w: l.size.w - BODY * 2, h: (spawn?.roadY ?? l.size.h) - 30 - BODY } : undefined;
    got = { walls: ws, nav: nav(l, ws, bounds) };
    cache.set(key, got);
  }
  return got;
}
/** the way from here to there, round the walls: agents may use residents-only doors, actors may not */
export function route(w: World, l: LevelDef, a: Agent, to: Pt) {
  return navRoute(grid(w, l, a.kind === "agent", a.kind === "player").nav, a, to);
}
function goTo(w: World, l: LevelDef, a: Agent, to: Pt) {
  const end = a.path[a.path.length - 1];
  if (end ? dist(end, to) < 1 : dist(a, to) < 1) return;
  a.path = route(w, l, a, to);
}

/** nobody on the way to it, in it, or being led to it holding it */
const freeSeat = (w: World, st: string, s: number) =>
  !w.agents.some((a) => a.station === st && a.seat === s && (a.state === "go" || a.state === "use" || a.state === "follow"));
/** an open, free, clean seat at a station that meets this need, for this resident */
function seatFor(w: World, st: AnyStation, need: string, a: Agent) {
  if ((st.kind !== "sink" && st.kind !== "facility") || st.need !== need) return -1;
  if (st.kind === "sink" && !isOpen(w, st.locked)) return -1;
  return st.seats.findIndex(
    (seat, i) =>
      isOpen(w, seat.locked) && (!seat.house || seat.house === a.house) && freeSeat(w, st.id, i) &&
      !w.messes.some((m) => m.station === st.id && m.seat === i) && dirtLevel(w, `${st.id}:${i}`) <= 0,
  );
}
function sendTo(w: World, l: LevelDef, a: Agent, st: S<"sink"> | S<"facility">, seat: number) {
  a.state = "go";
  a.leader = -1;
  a.station = st.id;
  a.seat = seat;
  a.t = 0;
  a.path = route(w, l, a, st.seats[seat].at);
}
function goHome(w: World, l: LevelDef, a: Agent) {
  const h = byId(l, a.house) as S<"house">;
  a.state = "back";
  a.leader = -1;
  a.station = "";
  a.seat = -1;
  delete a.treat;
  a.path = route(w, l, a, h.seats[a.slot].at);
}

function addStar(w: World, l: LevelDef) {
  w.stars++;
  if (w.stars >= rankNeed(w, l)) {
    w.stars = 0;
    w.rank++;
    w.coins += l.rankReward * w.rank;
    w.took.rank += l.rankReward * w.rank;
  }
}

/** how much faster the player goes right now: what it rides, while the boost lasts */
export const boostMult = (w: World, l: LevelDef) => (w.boosted > 0 ? l.boost.kinds[w.mountKind].mult : 1);

/** the kind for a roll in [0, 1) over weighted kinds, in their order. pure, so the edges can be pinned */
export function pickBoost(roll: number, kinds: [BoostKind, number][]): BoostKind {
  const total = kinds.reduce((n, [, weight]) => n + weight, 0);
  let at = roll * total;
  for (const [kind, weight] of kinds) {
    if (at < weight) return kind;
    at -= weight;
  }
  return kinds[kinds.length - 1][0];
}
/** what may turn up now: the fairy only when there is a mess or a clogged seat for her to clean */
export function boostChoices(w: World, l: LevelDef): [BoostKind, number][] {
  const k = l.boost.kinds;
  const out: [BoostKind, number][] = [["skates", k.skates.weight], ["unicorn", k.unicorn.weight]];
  if (messy(w, l)) out.push(["fairy", k.fairy.weight]);
  return out;
}

/** a mess is gone: the one way a mess leaves, so its seat opens the same way whoever cleaned it */
function cleanUp(w: World, m: Mess) {
  w.messes = w.messes.filter((x) => x.id !== m.id);
}

/** what the fairy still owes a seat she took on: what was there when she came, less all that anyone
 * took off it since. dirt that seeped in after she came is never hers */
export const budget = (w: World, c: Claim) => Math.max(0, c.amount - ((w.dirt[c.key]?.removed ?? 0) - c.removedAt));
/** what she would take off it now: her budget, or what is there if that is less */
const owed = (w: World, c: Claim) => Math.min(budget(w, c), dirtLevel(w, c.key));
/** where a job of hers is, while there is still something there for her */
function jobAt(w: World, l: LevelDef, j: Job): Pt | null {
  if (typeof j === "number") return w.messes.find((m) => m.id === j) ?? null;
  if (owed(w, j) <= 0) return null;
  return dirtSpots(l).find((s) => s.key === j.key)?.at ?? null;
}

/** the fairy's next job: the nearest of those on her list with something still there for her. one
 * cleaned by someone else drops off the list; with none left, she is done */
function fairyNext(w: World, l: LevelDef) {
  const f = w.fairy;
  f.todo = f.todo.filter((j) => jobAt(w, l, j));
  let next: Job | null = null, at: Pt | null = null;
  for (const j of f.todo) {
    const p = jobAt(w, l, j)!;
    if (!at || dist(p, f) < dist(at, f)) (next = j), (at = p);
  }
  f.t = 0;
  if (next === null) {
    w.fairy = { ...idleFairy(), x: f.x, y: f.y, visits: f.visits };
    return null;
  }
  f.target = next;
  f.todo = f.todo.filter((j) => j !== next);
  return at;
}

/** the fairy flies to a job, does it, and on to the next nearest on her list, until the list is done.
 * a mess she cleans away; at a clogged seat she takes off what she still owes it, and a last bit
 * under a level, never a level of new dirt */
function fairy(w: World, l: LevelDef) {
  const f = w.fairy;
  if (f.target === null) return;
  const at = jobAt(w, l, f.target) ?? fairyNext(w, l);
  if (!at) return;
  f.t += DT;
  const rest = l.boost.kinds.fairy.visit - f.t;
  if (rest > 1e-9) {
    // so she lands just as the visit is up, however far it is
    const share = DT / (rest + DT);
    f.x += (at.x - f.x) * share;
    f.y += (at.y - f.y) * share;
    return;
  }
  f.x = at.x;
  f.y = at.y;
  const j = f.target!;
  if (typeof j === "number") cleanUp(w, at as Mess);
  else {
    // a whole level or a bit of one, it is only dirt off: a clean under way on what she leaves is kept.
    // with some of her own to take, she also polishes off a last bit under a level that seeped in
    // since, so the seat is left usable; a level or more of new dirt she leaves
    const d = w.dirt[j.key], had = budget(w, j);
    scrub(d, Math.min(had, d.level));
    if (had > 0 && d.level > 0 && d.level < 1) scrub(d, d.level);
  }
  f.visits++;
  fairyNext(w, l);
}

export function step(w: World, levels: LevelDef[], stick: Stick) {
  const l = levels[w.level];
  w.steps++;
  for (const a of w.agents) a.moving = false;
  const live = new Set<string>();

  // the player: the stick is a direction, at most full speed, stopped by walls
  const p = player(w);
  if (w.boosted > 0) w.boosted = Math.max(0, w.boosted - DT);
  const len = Math.hypot(stick.x, stick.y);
  if (len > 0.05) {
    const k = len > 1 ? 1 / len : 1, speed = w.speed * boostMult(w, l);
    const before = { x: p.x, y: p.y };
    p.x += stick.x * k * speed * DT;
    p.y += stick.y * k * speed * DT;
    const spawn = all(l, "spawn")[0];
    p.x = Math.min(l.size.w - BODY, Math.max(BODY, p.x));
    p.y = Math.min((spawn?.roadY ?? l.size.h) - 30, Math.max(BODY, p.y));
    collide(p, BODY, grid(w, l, false).walls);
    const moved = dist(before, p);
    if (moved > 0.01) {
      p.moving = true;
      p.walk += moved;
      if (Math.abs(stick.x) > 0.1) p.face = stick.x > 0 ? 1 : -1;
    }
  }

  helpers(w, l);
  for (const a of w.agents)
    if (isActor(a) && (!a.trail.length || dist(a.trail[0], a) >= TRAIL_STEP)) {
      a.trail.unshift({ x: a.x, y: a.y });
      if (a.trail.length > 120) a.trail.length = 120;
    }

  arrivals(w, l);
  // a hold needs the stick let go and the player not moving at all
  const still = len <= 0.05 && !p.moving;
  for (const a of w.agents.filter(isActor)) act(w, l, a, live, still);
  // someone else who took the one being held this same step ends the hold now, not a step late
  for (const by of [w, ...w.agents.filter((a) => a.kind === "escort")]) {
    if (!by.grab) continue;
    const b = w.agents.find((x) => x.id === by.grab!.id);
    if (!b || b.state === "follow") by.grab = null;
  }

  // the player picks up coins, piles and boosts and pays pads (a calmer helps settle incidents, below, and a
  // collector banks money too, after the player). each pickup is written down here, for the screen to read
  const before = w.floor.length;
  w.floor = w.floor.filter((c) => !near(c, p, COIN_R));
  const got = before - w.floor.length;
  if (got) {
    w.coins += got;
    w.took.floor += got;
    w.took.n++;
  }
  for (const st of l.stations) {
    const at = pileAt(st);
    if (at && (w.piles[st.id] ?? 0) > 0 && near(p, at, PILE_R)) {
      w.coins += w.piles[st.id];
      w.took.piles[st.id] = (w.took.piles[st.id] ?? 0) + w.piles[st.id];
      w.took.n++;
      w.piles[st.id] = 0;
    }
  }
  // after the player, so a pile both reach in the same step is the player's
  collect(w, l);
  if (w.boost.here && near(p, w.boost, BOOST_R)) {
    w.boost.here = false;
    w.boost.t = l.boost.every;
    if (w.boostKind === "fairy" && messy(w, l)) {
      // she takes on the messes there are now, and the dirt there is now, and only those
      const todo: Job[] = w.messes.map((m) => m.id);
      for (const s of dirtSpots(l)) {
        const d = w.dirt[s.key];
        if (d && d.level > 0) todo.push({ key: s.key, amount: d.level, removedAt: d.removed });
      }
      w.fairy = { todo, visits: 0, x: p.x, y: p.y, target: null, t: 0 };
      fairyNext(w, l);
      w.picked = { n: w.picked.n + 1, kind: "fairy" };
    } else {
      // a ride, or a fairy picked up once the floor is clean already: then it is skates
      const ride: MountKind = w.boostKind === "unicorn" ? "unicorn" : "skates";
      w.mountKind = ride;
      w.boosted = l.boost.kinds[ride].time;
      w.picked = { n: w.picked.n + 1, kind: ride };
    }
  } else if (!w.boost.here) {
    w.boost.t -= DT;
    if (w.boost.t <= 0 && l.boost.spots.length) {
      const at = l.boost.spots[Math.floor(rand(w) * l.boost.spots.length)];
      w.boost = { x: at.x, y: at.y, here: true, t: 0 };
      w.boostKind = pickBoost(rand(w), boostChoices(w, l));
    }
  }
  fairy(w, l);
  // a pad takes nothing from someone walking over it, only from someone who stops on it a moment
  const pad = l.pads.find((x) => padVisible(w, x) && near(p, x.at, PAD_R));
  // the sweep at the end of the step would clear it too late: the payment below reads it first
  if (pad && !p.moving) {
    w.clock.still = (w.clock.still ?? 0) + DT;
    live.add("still");
  } else delete w.clock.still;
  if (pad && (w.clock.still ?? 0) >= PAD_WAIT && w.coins > 0 && w.rank >= (pad.rank ?? 0)) {
    w.clock.pad = (w.clock.pad ?? 0) + DT * Math.max(4, pad.cost);
    live.add("pad");
    while (w.clock.pad >= 1 && w.coins > 0 && (w.paid[pad.id] ?? 0) < pad.cost) {
      w.clock.pad--;
      w.coins--;
      w.paid[pad.id] = (w.paid[pad.id] ?? 0) + 1;
    }
    if (w.paid[pad.id] >= pad.cost) buy(w, l, pad);
  }

  fights(w, l);
  sickness(w, l);
  nursing(w, l);

  // followers walk the leader's trail, so they come through the same doors
  const staffSpeed = helperSpeed(w, l);
  for (const a of w.agents.filter(isActor)) {
    const speed = a.kind === "player" ? w.speed * boostMult(w, l) : staffSpeed;
    followers(w, a).forEach((b, i) => {
      const target = alongTrail(a, (i + 1) * FOLLOW_GAP);
      const k = a.kind === "player" ? catchUp(b.id, w.steps) : 1.15;
      // one fallen behind (out of bed late, or the leader already round a corner) goes by the route to its
      // place on the trail, through the doors, never straight at it. close up, it walks the trail itself
      if (!b.path.length && !near(b, target, FOLLOW_GAP)) b.path = route(w, l, b, target);
      if (b.path.length) walkPath(b, speed * k);
      else if (!near(b, target, 1.5)) walkTo(b, target, speed * k);
    });
  }

  residents(w, l);
  seep(w, l);
  for (const k of Object.keys(w.clock)) if (!live.has(k)) delete w.clock[k];
}

/** a clogged seat gets dirtier on its own, a level every SEEP seconds, up to the most it gets. a clean
 * one stays clean. only here, in a step: nothing seeps while the game is not running */
function seep(w: World, l: LevelDef) {
  for (const s of dirtSpots(l)) {
    const d = w.dirt[s.key];
    if (d && d.level > 0 && d.level < DIRT_MAX) d.level = Math.min(DIRT_MAX, d.level + DT / SEEP);
  }
}

/** how much faster than the player one of its followers walks to catch up: its own share by id,
 * and a slow swing by step so the line stretches and bunches. always between CATCH_MIN and CATCH_MAX */
export function catchUp(id: number, steps: number) {
  const own = (id * 0.6180339887) % 1;
  const swing = 0.5 + 0.5 * Math.sin(steps * DT * 1.7 + own * 6.283);
  return CATCH_MIN + (CATCH_MAX - CATCH_MIN) * (0.6 * own + 0.4 * swing);
}

function alongTrail(a: Agent, d: number): Pt {
  let left = d, prev: Pt = a;
  for (const p of a.trail) {
    const s = dist(prev, p);
    if (s >= left) return { x: prev.x + ((p.x - prev.x) * left) / s, y: prev.y + ((p.y - prev.y) * left) / s };
    left -= s;
    prev = p;
  }
  return prev;
}

/** what an actor (the player or a helper) does by standing where it stands */
function act(w: World, l: LevelDef, a: Agent, live: Set<string>, still: boolean) {
  const line = followers(w, a);
  const leads = a.kind === "player" || a.kind === "escort";
  const cap = a.kind === "player" ? w.lineMax : HELPER_LINE;
  const most = a.kind === "carrier" ? helperCarry(w, l) : w.carryMax;
  const join = (b: Agent) => {
    if (line.length >= cap) return;
    if (b.state === "home" && resting(b)) {
      // leaving home for care: a free seat is checked and held now, or they stay and rest. the bed stays theirs
      const c = careSeat(w, l, b);
      if (!c) return;
      b.station = c.st.id;
      b.seat = c.seat;
    }
    // whatever walk they were on is over: in line they go by the routed catch-up, then the trail
    b.path = [];
    if (b.state === "ready") b.slot = -1;
    b.state = "follow";
    b.leader = a.id;
    b.t = w.steps + line.length * 0.01;
    line.push(b);
  };

  // pick up whoever checked in, or residents waiting at their door to be led somewhere: the player and a
  // guard alike stand still by them one at a time, the same hold, each its own
  if (leads) {
    const can = pickable(w, l, a);
    if (a.kind === "player") hold(w, can, still && line.length < cap, join);
    else hold(a, can, !a.moving && line.length < cap, join);
  }

  for (const st of l.stations) {
    const key = `${a.id}:${st.id}`;
    if (st.kind === "checkin" && (a.kind === "player" || a.kind === "clerk") && near(a, st.at, st.r)) {
      const head = queued(w)[0];
      const outs = w.agents.filter((b) => b.state === "ready").map((b) => b.slot);
      const out = st.out.findIndex((_, i) => !outs.includes(i));
      if (head && near(head, st.queue[0], 2) && freeBeds(w, l) > 0 && out >= 0 && tick(w, key, st.every, live)) {
        head.tags.push(st.tag);
        head.state = "ready";
        head.slot = out;
        head.path = route(w, l, head, st.out[out]);
        w.piles[st.id] = (w.piles[st.id] ?? 0) + st.pay;
      }
    } else if (st.kind === "house" && leads && isOpen(w, st.locked) && near(a, st.at, st.r)) {
      // newcomers move in while there is a bed; residents with nothing to do go back in.
      // a helper hands them over one every quarter second, the player all that fit at once
      const freeSlot = () => {
        const taken = w.agents.filter((b) => b.house === st.id).map((b) => b.slot);
        return st.seats.findIndex((_, i) => !taken.includes(i));
      };
      const isFresh = (b: Agent) => !b.house && (!st.requires || b.tags.includes(st.requires));
      const moveIn = (b: Agent, slot: number) => {
        b.house = st.id;
        b.slot = slot;
        b.state = "enter";
        b.leader = -1;
        // time served goes with them: a newcomer has none yet, someone given a new bed keeps theirs
        b.path = route(w, l, b, st.seats[slot].at);
      };
      if (a.kind === "player") {
        for (const b of line) {
          const slot = freeSlot();
          if (slot < 0) break;
          if (b.state === "follow" && isFresh(b)) moveIn(b, slot);
        }
      } else {
        const slot = freeSlot();
        const fresh = line.find(isFresh);
        if (fresh && slot >= 0 && tick(w, key, 0.25, live)) moveIn(fresh, slot);
      }
      // one being led to care is not sent back in at its own door
      for (const b of line) if (b.house === st.id && !booked(b) && !isDone(l, b) && !wants(l, b, true)) goHome(w, l, b);
    } else if ((st.kind === "sink" || (st.kind === "facility" && st.zone)) && leads && inside(a, st.kind === "sink" ? st.zone : st.zone!)) {
      // led into the room: whoever wants what it offers takes a seat. anyone who has
      // served their time is on the way out and only stops at the release desk
      for (const b of line) {
        // one holding a care seat takes that seat here, and nothing anywhere else
        if (booked(b)) {
          if (b.station === st.id) sendTo(w, l, b, st, b.seat);
          continue;
        }
        if (isDone(l, b) || wants(l, b, true) !== st.need) continue;
        const seat = seatFor(w, st, st.need, b);
        if (seat >= 0) sendTo(w, l, b, st, seat);
      }
    } else if (st.kind === "release" && leads && near(a, st.at, st.r)) {
      // a helper hands over one each `every` seconds; the player sees off everyone done at once.
      // nobody still resting off a bump is let out, done or not
      if (a.kind === "player") {
        for (const b of line) if (b.state === "follow" && isDone(l, b) && !resting(b)) release(w, l, b, st);
      } else {
        const done = line.find((b) => isDone(l, b) && !resting(b));
        if (done && tick(w, key, st.every, live)) release(w, l, done, st);
      }
    }
    // carriers: fill up at a source, put down at a sink
    if (a.kind === "player" || a.kind === "carrier") {
      if (st.kind === "source" && near(a, st.at, st.r) && a.carry < most && tick(w, key + ":fill", stationTier(w, st)?.every ?? st.every, live)) a.carry++;
      if (st.kind === "sink" && isOpen(w, st.locked) && inside(a, st.zone) && a.carry > 0) {
        const room = st.seats.filter((s) => isOpen(w, s.locked)).length;
        if ((w.stock[st.id] ?? 0) < room && tick(w, key + ":drop", st.every, live)) {
          a.carry--;
          w.stock[st.id] = (w.stock[st.id] ?? 0) + 1;
        }
      }
    }
  }
  // cleaners: stand on a mess for a moment and it is gone. by a clogged seat, the same moment takes
  // one level off it, or what is left when that is less, so a full one takes a few goes
  if (a.kind === "player" || a.kind === "cleaner") {
    const m = w.messes.find((m) => near(m, a, MESS_R));
    if (m) {
      m.clean += DT;
      if (m.clean >= CLEAN_TIME) cleanUp(w, m);
    } else {
      const s = dirtSpots(l).find((s) => dirtLevel(w, s.key) > 0 && near(s.at, a, MESS_R));
      if (s) {
        const d = w.dirt[s.key];
        d.clean += DT;
        if (d.clean >= CLEAN_TIME) {
          scrub(d, Math.min(1, d.level));
          d.clean = 0;
        }
      }
    }
  }
}

/** who an actor that leads could pick up from where it stands: checked in and in reach, or waiting at
 * the door of a home it stands at */
function pickable(w: World, l: LevelDef, a: Agent): Agent[] {
  const can: Agent[] = [];
  for (const b of w.agents) if (b.state === "ready" && near(b, a, PICKUP_RADIUS)) can.push(b);
  for (const h of all(l, "house"))
    if (isOpen(w, h.locked) && near(a, h.at, h.r))
      for (const b of w.agents) if (b.house === h.id && waiting(w, l, b)) can.push(b);
  return can;
}

/** the pickup, the player's (its hold kept on the world) or a guard's (kept on the guard): standing still
 * by someone who may join fills a hold, and when it is full they join. one at a time, the lowest id
 * first, and the same one until they join or the hold breaks: moving, a full line, or them no longer
 * there to take ends it, and none of it goes to the next one */
function hold(by: { grab?: Grab | null }, can: Agent[], ok: boolean, join: (b: Agent) => void) {
  let b = by.grab ? can.find((x) => x.id === by.grab!.id) : undefined;
  if (!ok || !b) by.grab = null;
  if (!ok) return;
  if (!b) {
    b = can.reduce<Agent | undefined>((m, x) => (!m || x.id < m.id ? x : m), undefined);
    if (!b) return;
    by.grab = { id: b.id, t: 0 };
  }
  const g = by.grab!;
  g.t += DT;
  // a little slack so 36 steps of 1/60 make the 0.6, whatever the rounding
  if (g.t < HOLD - 1e-9) return;
  by.grab = null;
  join(b);
}

/** set free: paid, counted and starred here, once. what follows is only the way out: up to the
 * desk for the stamp, then out through the exit (see residents) */
function release(w: World, l: LevelDef, b: Agent, st: ReleaseDef) {
  const taken = w.agents.filter((a) => a.state === "stamp" && a.station === st.id).map((a) => a.seat);
  let place = 0;
  while (taken.includes(place)) place++;
  b.state = "stamp";
  b.leader = -1;
  b.house = "";
  b.slot = -1;
  b.station = st.id;
  b.seat = place;
  b.t = 0;
  b.path = route(w, l, b, stampSpot(l, st, place));
  w.piles[st.id] = (w.piles[st.id] ?? 0) + st.pay;
  w.released++;
  addStar(w, l);
}

function buy(w: World, l: LevelDef, pad: PadDef) {
  w.bought.push(pad.id);
  delete w.clock.pad;
  const u = pad.unlock;
  if (u.carry) w.carryMax = u.carry;
  if (u.line) w.lineMax = u.line;
  if (u.speed) w.speed = u.speed;
  if (u.helper) w.agents.push(agent(w.nextId++, u.helper, l.helperHome, 0, l));
  // `level` changes nothing here: the pad being in `bought` is what the screen reads to open the
  // next level. this world, its money and everyone in it stay just as they are
}

/** somewhere money is waiting for a collector: a station's pile, the coins in front of a home, or coins
 * lying loose (a reward), with how many there are. `key` tells two collectors apart on the same one */
export interface Stash { key: string; at: Pt; n: number }
/** every place worth a collector's walk right now: a pile holding COLLECT_MIN, the coins of one home or
 * one loose heap FLOOR_MIN. a home's coins all lie within reach of its coin spot */
export function stashes(w: World, l: LevelDef): Stash[] {
  const out: Stash[] = [];
  for (const st of l.stations) {
    const at = pileAt(st), n = w.piles[st.id] ?? 0;
    if (at && n >= COLLECT_MIN) out.push({ key: `pile:${st.id}`, at, n });
  }
  for (const h of heaps(w, l)) if (h.coins.length >= FLOOR_MIN) out.push({ key: h.key, at: h.at, n: h.coins.length });
  return out;
}
/** the floor's money in heaps: each home's coins about its coin spot, and loose ones, each heap the coins
 * that lie within reach of one another. `at` is where to stand for it: a home's coin spot, or the coin of a
 * loose heap nearest its middle. a collector takes a heap whole, so it never leaves part of one */
function heaps(w: World, l: LevelDef): { key: string; at: Pt; coins: Coin[] }[] {
  const out: { key: string; at: Pt; coins: Coin[] }[] = [];
  const homes = all(l, "house");
  for (const h of homes) {
    const coins = w.floor.filter((c) => c.house === h.id);
    if (coins.length) out.push({ key: `home:${h.id}`, at: h.coinAt, coins });
  }
  const loose = w.floor.filter((c) => !homes.some((h) => h.id === c.house));
  const taken = new Set<Coin>();
  for (const c of loose) {
    if (taken.has(c)) continue;
    const coins = [c];
    taken.add(c);
    for (let i = 0; i < coins.length; i++)
      for (const d of loose) if (!taken.has(d) && near(coins[i], d, COIN_R)) (taken.add(d), coins.push(d));
    const mx = coins.reduce((n, d) => n + d.x, 0) / coins.length, my = coins.reduce((n, d) => n + d.y, 0) / coins.length;
    const mid = coins.reduce((m, d) => (dist(d, { x: mx, y: my }) < dist(m, { x: mx, y: my }) ? d : m));
    out.push({ key: `loose:${c.x},${c.y}`, at: { x: mid.x, y: mid.y }, coins });
  }
  return out;
}
/** standing by a heap: by a home's coin spot, or by any coin of a loose heap */
const byHeap = (a: Pt, heap: { key: string; at: Pt; coins: Coin[] }) =>
  near(a, heap.at, COIN_R) || (heap.key.startsWith("loose:") && heap.coins.some((c) => near(a, c, COIN_R)));
/** where a collector goes next: the most money not already another collector's, the nearer of two the same */
function collectFrom(h: Agent, claimed: Map<string, number>, waiting: Stash[]): Stash | null {
  let best: Stash | null = null;
  for (const s of waiting) {
    if ((claimed.get(s.key) ?? h.id) !== h.id) continue;
    if (!best || s.n > best.n || (s.n === best.n && dist(h, s.at) < dist(h, best.at))) best = s;
  }
  return best;
}
/** collectors at work: a heap of floor coins it stands by, whole, and any pile in reach worth taking, go
 * straight into the bank, the player's own money, and the collector counts them in */
function collect(w: World, l: LevelDef) {
  for (const h of w.agents) {
    if (h.kind !== "collector") continue;
    let got = 0;
    const gone = new Set<Coin>();
    for (const heap of heaps(w, l)) if (byHeap(h, heap)) for (const c of heap.coins) gone.add(c);
    if (gone.size) {
      w.floor = w.floor.filter((c) => !gone.has(c));
      got += gone.size;
    }
    for (const st of l.stations) {
      const at = pileAt(st), n = w.piles[st.id] ?? 0;
      if (at && n >= COLLECT_MIN && near(h, at, PILE_R)) {
        got += n;
        w.piles[st.id] = 0;
      }
    }
    if (!got) continue;
    w.coins += got;
    h.banked = (h.banked ?? 0) + got;
  }
}

function arrivals(w: World, l: LevelDef) {
  const st = all(l, "spawn")[0];
  const desk = all(l, "checkin")[0];
  if (!st || !desk) return;
  // a faster ride bought drives quicker and waits less between rides
  const tier = stationTier(w, st);
  const ride = w.ride, speed = tier?.speed ?? RIDE_SPEED;
  const coming = w.agents.filter((a) => a.state === "arrive" || a.state === "queue").length;
  if (ride.state === "away") {
    ride.t -= DT;
    if (ride.t <= 0 && coming + st.load <= desk.queue.length) {
      ride.state = "in";
      ride.x = -100;
    }
  } else if (ride.state === "in") {
    ride.x = Math.min(st.stopX, ride.x + speed * DT);
    if (ride.x === st.stopX) {
      for (let i = 0; i < st.load; i++) {
        const a = agent(w.nextId++, "agent", { x: st.at.x + (i - (st.load - 1) / 2) * 22, y: st.at.y }, Math.floor(rand(w) * l.looks), l);
        a.t = w.steps + i * 0.01;
        a.path = st.via.flatMap((pt, k) => (k ? [pt] : route(w, l, a, pt)));
        w.agents.push(a);
      }
      ride.state = "out";
    }
  } else {
    ride.x += speed * DT;
    if (ride.x > l.size.w + 100) {
      ride.state = "away";
      ride.t = tier?.every ?? st.gap;
    }
  }
  // the queue shuffles up one place at a time
  for (const a of w.agents) if (a.state === "arrive" && walkPath(a, AGENT_SPEED)) a.state = "queue";
  queued(w).forEach((a, i) => walkTo(a, desk.queue[Math.min(i, desk.queue.length - 1)], AGENT_SPEED));
  for (const a of w.agents) if (a.state === "ready") walkPath(a, AGENT_SPEED);
}

/** an incident put right: the reward on the floor where it was, the alert gone and counted in the same
 * step, and the ordinary wait before the next one */
function settle(w: World, l: LevelDef, al: Alert) {
  const f = l.fights;
  for (let k = 0; k < f.reward; k++) w.floor.push({ x: al.x + (rand(w) - 0.5) * 40, y: al.y + (rand(w) - 0.5) * 20, house: "" });
  w.alert = null;
  w.settled++;
  w.fightIn = f.every * (0.7 + 0.6 * rand(w));
}

/** someone is there to calm it: the player, or a calmer, within reach. one or both, it is the same one
 * step of the hold, never two */
const minded = (w: World, al: Alert) =>
  near(player(w), al, ALERT_R) || w.agents.some((a) => a.kind === "calmer" && near(a, al, ALERT_R));

function fights(w: World, l: LevelDef) {
  const f = l.fights;
  if (w.riotCalm > 0) w.riotCalm = Math.max(0, w.riotCalm - DT);
  if (w.alert?.kind === "riot") return riot(w, l, w.alert);
  if (w.alert) {
    const al = w.alert;
    if (minded(w, al)) al.held += DT;
    if (al.held >= f.settle) {
      for (const id of al.ids) {
        const b = w.agents.find((a) => a.id === id);
        if (b?.state === "fight") b.state = "home";
      }
      settle(w, l, al);
    }
    return;
  }
  const home = w.agents.filter((a) => atEase(a) && !isDone(l, a));
  // a riot has its own smallest crowd; squabbles keep theirs
  const crowd = w.rank >= l.riot.rank && w.riotCalm <= 0 ? riotCrowd(l, home) : [];
  if (home.length < f.minPop && !crowd.length) return;
  // a cross or upset resident makes a squabble come sooner
  const sooner = home.some((a) => {
    const m = mood(l, a);
    return m === "cross" || m === "upset";
  });
  w.fightIn -= DT * (sooner ? f.every / f.crossEvery : 1);
  if (w.fightIn > 0) return;
  if (crowd.length) {
    const r = l.riot;
    crowd.forEach((a, i) => {
      a.state = "riot";
      a.path = route(w, l, a, riotSpot(l, i, crowd.length));
    });
    w.alert = { kind: "riot", x: r.at.x, y: r.at.y, ids: crowd.map((a) => a.id), held: 0, warn: r.warn };
    return;
  }
  const houses = all(l, "house").filter((h) => home.filter((a) => a.house === h.id).length >= 2);
  if (!houses.length) {
    w.fightIn = 5;
    return;
  }
  const h = houses[Math.floor(rand(w) * houses.length)];
  const pair = home.filter((a) => a.house === h.id).slice(0, 2);
  for (const a of pair) a.state = "fight";
  w.alert = { kind: "squabble", x: h.at.x, y: h.at.y, ids: pair.map((a) => a.id), held: 0, warn: 0 };
}

/** now and then someone well at home comes down with something. only once there is a nurse to see them,
 * and never more at once than there are beds to treat them in, so nobody is ever stuck. they stay in bed,
 * drop no money and get sadder until someone walks them to the nurse. nobody dies and nobody is lost */
function sickness(w: World, l: LevelDef) {
  const beds = careBeds(w, l);
  if (!beds) return;
  w.sickIn -= DT;
  if (w.sickIn > 0) return;
  w.sickIn = l.sick.every * (0.7 + 0.6 * rand(w));
  if (w.agents.filter((a) => a.sick).length >= beds) return;
  const well = w.agents.filter((a) => a.kind === "agent" && atEase(a) && a.rest >= SETTLE && !isDone(l, a));
  if (!well.length) return;
  const a = well[Math.floor(rand(w) * well.length)];
  a.sick = l.sick.kinds[Math.floor(rand(w) * l.sick.kinds.length)];
  a.hurt = l.riot.bump;
}

/** where each of a riot's crowd stands: side by side along the corridor, a body apart */
const riotSpot = (l: LevelDef, i: number, n: number): Pt => ({ x: l.riot.at.x + (i - (n - 1) / 2) * 22, y: l.riot.at.y });
/** the block a home is in: the block room whose walls hold the home's own room */
function blockOf(l: LevelDef, house: string) {
  const h = byId(l, house);
  const room = h?.kind === "house" ? l.rooms.find((r) => r.id === h.room) : undefined;
  if (!room) return undefined;
  const r = room.rect;
  return l.rooms.find((b) => b.look === "block" && r.x >= b.rect.x && r.y >= b.rect.y && r.x + r.w <= b.rect.x + b.rect.w && r.y + r.h <= b.rect.y + b.rect.h);
}
/** the first block with enough upset at home and well to riot: up to `max` of them, lowest ids first */
function riotCrowd(l: LevelDef, home: Agent[]): Agent[] {
  const r = l.riot;
  const upset = home.filter((a) => a.unrest >= UPSET).sort((a, b) => a.id - b.id);
  for (const b of l.rooms.filter((x) => x.look === "block")) {
    const mine = upset.filter((a) => blockOf(l, a.house) === b);
    if (mine.length >= r.min) return mine.slice(0, r.max);
  }
  return [];
}
/** a riot: they gather while the warning runs, and only those still there and still upset when it ends
 * make it a riot. then the player or a calmer standing within reach for the hold calms it. nobody is ever lost */
function riot(w: World, l: LevelDef, al: Alert) {
  const r = l.riot;
  const crowd = al.ids.map((id) => w.agents.find((a) => a.id === id)).filter((a): a is Agent => a?.state === "riot");
  for (const a of crowd) walkPath(a, AGENT_SPEED);
  if (al.warn > 0) {
    al.warn = Math.max(0, al.warn - DT);
    if (al.warn > 0) return;
    const keep = crowd.filter((a) => a.unrest >= UPSET);
    if (keep.length < r.min) return calmDown(w, l, crowd, false);
    for (const a of crowd) if (!keep.includes(a)) goHome(w, l, a);
    al.ids = keep.map((a) => a.id);
    return;
  }
  al.held = minded(w, al) ? al.held + DT : 0;
  if (al.held >= r.hold - 1e-9) calmDown(w, l, crowd, true);
}
/** a riot over: everyone back home on their way, nobody's home or time touched. calmed, it pays, the
 * lowest id has a bump to rest off, nobody is left more upset than 0.3, and no riot for a while.
 * called off in its warning, it pays nothing */
function calmDown(w: World, l: LevelDef, crowd: Agent[], calmed: boolean) {
  const al = w.alert!;
  for (const a of crowd) goHome(w, l, a);
  if (!calmed) {
    w.alert = null;
    w.fightIn = l.fights.every * (0.7 + 0.6 * rand(w));
    return;
  }
  const low = crowd.reduce<Agent | undefined>((m, a) => (!m || a.id < m.id ? a : m), undefined);
  if (low) low.hurt = l.riot.bump;
  for (const a of crowd) a.unrest = Math.min(a.unrest, 0.3);
  settle(w, l, al);
  w.riotCalm = l.riot.calm;
}

/** a home's own seat is dirty enough to be a bother */
const dirtyHome = (w: World, l: LevelDef, house: string) =>
  dirtSpots(l).some((s) => s.house === house && dirtLevel(w, s.key) >= DIRT_UNREST);
/** unrest builds for each need that is low and for a dirty seat at home, and falls while there is
 * neither. only those: how upset someone looks never feeds back into it */
function restless(w: World, l: LevelDef, a: Agent) {
  let rise = 0;
  for (const n of l.needs) if (a.needs[n.id] < l.threshold) rise += U_NEED;
  if (dirtyHome(w, l, a.house)) rise += U_DIRT;
  if (a.sick) rise += U_NEED;
  a.unrest = rise > 0 ? Math.min(1, a.unrest + rise * DT) : Math.max(0, a.unrest - U_CALM * DT);
}

/** a need there is somewhere to have met right now: an open seat at a station that meets it. one whose
 * every seat is still shut (its room not bought yet) never runs down, so nobody wants what is not there */
function needOpen(w: World, l: LevelDef, need: string) {
  return l.stations.some((st) =>
    (st.kind === "sink" || st.kind === "facility") && st.need === need && (st.kind !== "sink" || isOpen(w, st.locked)) &&
    st.seats.some((s) => isOpen(w, s.locked)));
}
/** where a need with nowhere to go yet rests: full or nearly, a little different for each, so they do not
 * all want it the same moment it opens */
export const needRest = (id: number) => 1 - 0.4 * ((id * 0.6180339887) % 1);
/** where coins from a station stack for the player to walk over, if it pays into a pile */
export function pileAt(st: AnyStation): Pt | undefined {
  if (st.kind === "checkin" || st.kind === "release") return st.pileAt;
  if (st.kind === "facility" && st.pay) return st.pileAt;
  return undefined;
}

/** out at a station where time served goes on, as at home: on the way there and at it */
const outServing = (l: LevelDef, a: Agent) => {
  const st = byId(l, a.station);
  return st?.kind === "facility" && !!st.serves;
};

function residents(w: World, l: LevelDef) {
  const open = new Set(l.needs.filter((n) => needOpen(w, l, n.id)).map((n) => n.id));
  for (const a of [...w.agents]) {
    if (a.kind !== "agent") continue;
    if (a.house) restless(w, l, a);
    if (a.state === "enter" || a.state === "back") {
      if (walkPath(a, AGENT_SPEED)) {
        a.state = "home";
        a.rest = 0;
      }
    } else if (a.state === "stamp") {
      // walk up to the desk, stand while the stamp comes down on the papers, then out the way
      // everyone goes. `t` is seconds stood at the desk, nothing else, in this state
      if (!walkPath(a, AGENT_SPEED)) continue;
      a.t += DT;
      if (a.t < STAMP_HOLD - 1e-9) continue;
      const st = byId(l, a.station);
      a.state = "leave";
      a.station = "";
      a.seat = -1;
      a.path = st?.kind === "release" ? st.exit.flatMap((pt, i) => (i ? [pt] : route(w, l, a, pt))) : [];
    } else if (a.state === "leave") {
      if (walkPath(a, AGENT_SPEED)) w.agents = w.agents.filter((x) => x !== a);
    } else if (a.state === "home" && resting(a)) {
      // resting off a bump, free and at home: needs wait, time served goes on. being sick does not
      // rest off: that takes the nurse
      if (!a.sick) a.hurt = Math.max(0, a.hurt - DT);
      const h = byId(l, a.house);
      a.served += DT * (h ? stationTier(w, h)?.servedRate ?? 1 : 1);
      a.rest += DT;
    } else if (a.state === "home") {
      for (const n of l.needs) a.needs[n.id] = open.has(n.id) ? Math.max(0, (a.needs[n.id] ?? 1) - DT / n.decay) : needRest(a.id);
      const h = byId(l, a.house) as S<"house">;
      a.served += DT * (stationTier(w, h)?.servedRate ?? 1);
      a.rest += DT;
      if (mood(l, a) === "ok") {
        a.t += DT;
        if (a.t >= l.coinEvery) {
          a.t = 0;
          if (w.floor.filter((c) => c.house === h.id).length < l.coinsPerHouse)
            w.floor.push({ x: h.coinAt.x + (rand(w) - 0.5) * 36, y: h.coinAt.y + (rand(w) - 0.5) * 14, house: h.id });
        }
      }
      // what it can see to itself (a seat in its own home), it does
      for (const n of l.needs) {
        if (n.escort || a.needs[n.id] >= l.threshold || a.state !== "home" || (n.shown && isDone(l, a))) continue;
        for (const st of l.stations) {
          if (st.kind !== "facility" || st.zone) continue;
          const seat = seatFor(w, st, n.id, a);
          if (seat >= 0) {
            sendTo(w, l, a, st, seat);
            break;
          }
        }
      }
    } else if (a.state === "go") {
      if (outServing(l, a)) a.served += DT;
      if (walkPath(a, AGENT_SPEED)) {
        a.state = "use";
        a.t = 0;
        a.carry = 0;
      }
    } else if (a.state === "use") {
      const st = byId(l, a.station) as S<"sink"> | S<"facility">;
      if (isCare(st)) {
        // in a care seat: the recovery work that is left comes off faster than at home, needs wait,
        // time served goes on. the last of it waits for the nurse to have treated them; then, sat up
        // in bed and well again, back to the bed they kept
        const floor = a.treat === undefined && nurseRoom(w, l) ? Math.min(a.hurt, TREAT_LEFT) : 0;
        a.hurt = Math.max(floor, a.hurt - CARE_RATE * DT);
        if (a.treat !== undefined) a.treat += DT;
        // how long they have lain here, so the nurse sees whoever has waited longest first
        a.t += DT;
        a.served += DT;
        if (a.hurt <= 0) {
          delete a.sick;
          goHome(w, l, a);
        }
        continue;
      }
      if (outServing(l, a)) a.served += DT;
      // at a sink, wait for an item, then use it
      if (st.kind === "sink" && !a.carry) {
        if ((w.stock[st.id] ?? 0) > 0) {
          w.stock[st.id]--;
          a.carry = 1;
        }
        continue;
      }
      a.t += DT;
      if (a.t >= (stationTier(w, st)?.use ?? st.use)) {
        a.needs[st.need] = 1;
        a.carry = 0;
        // a use may leave a mess: at a home's own seat it clogs it a level, anywhere else it is on the floor
        if (st.kind === "facility" && rand(w) < st.messChance) {
          if (st.seats[a.seat].house) {
            const d = dirtOf(w, `${st.id}:${a.seat}`);
            d.level = Math.min(DIRT_MAX, d.level + 1);
          } else {
            const at = st.seats[a.seat].messAt ?? st.seats[a.seat].at;
            w.messes.push({ id: w.nextId++, kind: st.mess, x: at.x, y: at.y, station: st.id, seat: a.seat, clean: 0 });
          }
        }
        // a station that pays puts it on its pile, and one that soothes sends them home happier
        if (st.kind === "facility" && st.pay && st.pileAt) w.piles[st.id] = (w.piles[st.id] ?? 0) + st.pay;
        if (st.kind === "facility" && st.soothe) a.unrest = Math.max(0, a.unrest - st.soothe);
        goHome(w, l, a);
      }
    }
  }
}

/** hired help: each picks a place to be from what needs doing, and walks there through the doors.
 * the goal is worked out fresh every step, so a helper never chases someone already taken */
function helpers(w: World, l: LevelDef) {
  // what each guard is already going to fetch this step, so two guards never go for the same one
  const claimed = new Set<string>();
  // and the money each collector is going for, so two never walk to the same heap. one already on its way
  // to some keeps it, whoever comes first in the list
  const gathering = new Map<string, number>();
  const waiting = stashes(w, l);
  for (const h of w.agents) {
    const end = h.kind === "collector" ? h.path.at(-1) : undefined;
    const s = end && waiting.find((x) => dist(x.at, end) < 1 && !gathering.has(x.key));
    if (s) gathering.set(s.key, h.id);
  }
  const speed = helperSpeed(w, l), carry = helperCarry(w, l);
  let k = 0;
  for (const h of w.agents) {
    if (h.kind === "player" || h.kind === "agent") continue;
    // with nothing to do, helpers stand in rows of three around their home spot, not on top of each other
    const home = l.helperHome;
    let goal: Pt = { x: home.x + ((k % 3) - 1) * IDLE_GAP, y: home.y + Math.floor(k / 3) * IDLE_GAP };
    k++;
    if (h.kind === "carrier") {
      const source = all(l, "source")[0];
      const sinks = all(l, "sink").filter((s) => isOpen(w, s.locked));
      const room = sinks.find((s) => (w.stock[s.id] ?? 0) < s.seats.filter((x) => isOpen(w, x.locked)).length);
      const filling = source && near(h, source.at, source.r) && h.carry < carry;
      if (room && (h.carry === 0 || filling)) goal = source.at;
      else if (room && h.carry > 0) goal = room.at;
    } else if (h.kind === "cleaner") {
      // the oldest mess first, then clogged seats in order, each until it is clean
      const m = [...w.messes].sort((a, b) => a.id - b.id)[0];
      const s = m ? undefined : dirtSpots(l).find((s) => dirtLevel(w, s.key) > 0);
      if (m) goal = m;
      else if (s) goal = s.at;
    } else if (h.kind === "clerk") {
      const desk = all(l, "checkin")[0];
      if (desk) goal = desk.at;
    } else if (h.kind === "escort") {
      // someone to pick up right here and room in its line: it stands still for the hold, as the player
      // does, and nobody else goes for them
      const mark = (b: Agent) => (b.state === "ready" ? `a${b.id}` : `h${b.house}`);
      const here = followers(w, h).length < HELPER_LINE ? pickable(w, l, h).filter((b) => b.id === h.grab?.id || !claimed.has(mark(b))) : [];
      for (const b of here) claimed.add(mark(b));
      goal = here.length ? { x: h.x, y: h.y } : escortGoal(w, l, h, claimed) ?? goal;
    } else if (h.kind === "collector") {
      // its rounds: to the most money waiting that no other collector is going for. what it picks up goes
      // in the bank there and then, so it never walks anywhere to put it down
      const s = collectFrom(h, gathering, waiting);
      if (s) {
        gathering.set(s.key, h.id);
        goal = s.at;
      }
    } else if (h.kind === "calmer") {
      // to the incident while there is one, warning or not; with none, back to stand with the others
      if (w.alert) goal = { x: w.alert.x, y: w.alert.y };
    } else continue;
    goTo(w, l, h, goal);
    walkPath(h, speed);
  }
}
const roomOf = (st: AnyStation): Pt | null => {
  if (st.kind === "sink") return st.at;
  if (st.kind === "facility" && st.zone) return { x: st.zone.x + st.zone.w / 2, y: st.zone.y + st.zone.h / 2 };
  return null;
};
function escortGoal(w: World, l: LevelDef, h: Agent, claimed: Set<string>): Pt | null {
  const first = followers(w, h)[0];
  if (first) {
    if (!first.house) {
      const house = all(l, "house").find((s) => isOpen(w, s.locked) && s.seats.some((_, i) => !w.agents.some((b) => b.house === s.id && b.slot === i)));
      return house?.at ?? null;
    }
    if (booked(first)) {
      const st = byId(l, first.station);
      return st ? roomOf(st) : null;
    }
    if (isDone(l, first)) return all(l, "release")[0]?.at ?? null;
    const need = wants(l, first, true);
    for (const st of l.stations) if (need && roomOf(st) && seatFor(w, st, need, first) >= 0) return roomOf(st);
    return (byId(l, first.house) as S<"house">).at;
  }
  // with nobody in line: the first checked-in newcomer, or the first door with someone
  // waiting, that no other guard has picked this step
  const ready = w.agents.find((b) => b.state === "ready" && !claimed.has(`a${b.id}`));
  if (ready) {
    claimed.add(`a${ready.id}`);
    return ready;
  }
  for (const b of w.agents) {
    if (!waiting(w, l, b) || claimed.has(`h${b.house}`)) continue;
    const need = wants(l, b, true);
    // a bumped one waiting is only waiting while a care seat is free for them
    if (resting(b) || isDone(l, b) || l.stations.some((st) => need && roomOf(st) && seatFor(w, st, need, b) >= 0)) {
      claimed.add(`h${b.house}`);
      return (byId(l, b.house) as S<"house">).at;
    }
  }
  return null;
}

/** what to do next, as a key the content turns into words */
export type Hint =
  | { key: "alert" | "riot" | "guarded" | "checkin" | "nobed" | "pickup" | "house" | "care" | "release" | "done" | "clean" | "coins" | "pad" | "rank" | "idle" }
  | { key: "errand" | "fetch" | "drop" | "sick"; need: string };
/** the words for someone on their way to care: what they came down with, or a bump */
const careHint = (a: Agent): Hint => (a.sick ? { key: "sick", need: a.sick } : { key: "care" });
export function hint(w: World, l: LevelDef): Hint {
  // a riot guard that is here is on its way to it, or calming it: say so, warning or not
  if (w.alert && w.agents.some((a) => a.kind === "calmer")) return { key: "guarded" };
  if (w.alert) return { key: w.alert.kind === "riot" ? "riot" : "alert" };
  const me = player(w);
  const line = followers(w, me);
  if (line.some((b) => !b.house)) return { key: "house" };
  // care only when there is a seat to go to: one held in the line, or one free for a bumped one at home
  const toCare = line.find(booked);
  if (toCare) return careHint(toCare);
  if (line.some((b) => isDone(l, b) && !resting(b))) return { key: "release" };
  const want = line.map((b) => wants(l, b, true)).find(Boolean);
  if (want) return { key: "errand", need: want };
  // items first when someone sits at a sink with nothing to use
  const emptyHanded = w.agents.find((a) => a.state === "use" && !a.carry && byId(l, a.station)?.kind === "sink");
  if (emptyHanded) return { key: me.carry ? "drop" : "fetch", need: (byId(l, emptyHanded.station) as S<"sink">).need };
  // someone sick cannot get better without the nurse, so they come before the next busload
  const poorly = w.agents.find((a) => a.sick && careWaiting(w, l, a));
  if (poorly) return careHint(poorly);
  if (canCheckIn(w, l)) return { key: "checkin" };
  if (checkedIn(w)) return { key: "pickup" };
  if (noBed(w, l)) return { key: "nobed" };
  if (w.agents.some((a) => atEase(a) && isDone(l, a))) return { key: "done" };
  if (w.agents.some((a) => careWaiting(w, l, a))) return { key: "care" };
  const errand = w.agents.map((a) => (atEase(a) ? wants(l, a, true) : null)).find(Boolean);
  if (errand) return { key: "errand", need: errand };
  if (messy(w, l)) return { key: "clean" };
  if (w.floor.length || Object.values(w.piles).some((n) => n > 0)) return { key: "coins" };
  const open = l.pads.filter((x) => padVisible(w, x) && w.coins >= x.cost - (w.paid[x.id] ?? 0));
  if (open.some((x) => w.rank >= (x.rank ?? 0))) return { key: "pad" };
  if (open.length) return { key: "rank" };
  return { key: "idle" };
}

/** the next thing to save up for: the pad open now with the least left to pay, or else the
 * lowest rank that opens a real pad. worked out when asked, never kept, never changes w or l */
export type Goal =
  | { kind: "pad"; id: string; label: string; cost: number; paid: number }
  | { kind: "rank"; rank: number; id: string; label: string };
export function goal(w: World, l: LevelDef): Goal | null {
  const shown = l.pads.filter((p) => padVisible(w, p));
  const left = (p: PadDef) => p.cost - (w.paid[p.id] ?? 0);
  let pad: PadDef | undefined;
  for (const p of shown) if ((p.rank ?? 0) <= w.rank && (!pad || left(p) < left(pad))) pad = p;
  if (pad) return { kind: "pad", id: pad.id, label: pad.label ?? pad.id, cost: pad.cost, paid: w.paid[pad.id] ?? 0 };
  let next: PadDef | undefined;
  for (const p of shown) if ((p.rank ?? 0) > w.rank && (!next || (p.rank ?? 0) < (next.rank ?? 0))) next = p;
  if (!next) return null;
  return { kind: "rank", rank: next.rank ?? 0, id: next.id, label: next.label ?? next.id };
}

/** a saved game, or null when the slot holds nothing we can trust */
export function restore(raw: string | null, levels: LevelDef[]): World | null {
  if (!raw) return null;
  try {
    const w = JSON.parse(raw) as World;
    if (
      w?.v !== 3 ||
      !levels[w.level] ||
      !Array.isArray(w.agents) ||
      w.agents[0]?.kind !== "player" ||
      !Array.isArray(w.bought) ||
      !Array.isArray(w.messes) ||
      !Array.isArray(w.floor) ||
      typeof w.coins !== "number"
    )
      return null;
    const back: World = { ...create(levels, w.level), ...w, clock: {} };
    // saves from before the surprises, or with a surprise we cannot read, get the quiet default
    const got = w as Partial<Record<"boostKind" | "mountKind" | "fairy" | "picked", unknown>>;
    const kind = (k: unknown): BoostKind => (k === "unicorn" || k === "fairy" ? k : "skates");
    back.boostKind = kind(got.boostKind);
    back.mountKind = got.mountKind === "unicorn" ? "unicorn" : "skates";
    const l = levels[w.level], spots = dirtSpots(l);
    back.dirt = dirtFrom((w as Partial<Record<"dirt", unknown>>).dirt, spots);
    back.fairy = fairyFrom(got.fairy, new Set(spots.map((s) => s.key)));
    clogOldMesses(back, spots);
    for (const a of back.agents) {
      // a need the save has no number for (one added since) starts full: one with nowhere to go yet is
      // held where it rests, and one that is open runs down from there
      if (a.kind === "agent") {
        if (!a.needs || typeof a.needs !== "object") a.needs = {};
        for (const n of l.needs) if (!num(a.needs[n.id])) a.needs[n.id] = 1;
      }
      const u = (a as Partial<Record<"unrest", unknown>>).unrest;
      a.unrest = typeof u === "number" && Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0;
      // saves from before riots are well
      const h = (a as Partial<Record<"hurt", unknown>>).hurt;
      a.hurt = num(h) ? clamp(h, 0, l.riot.bump) : 0;
      // sick stays sick only with a nurse to go to and a bed to wait in; otherwise it is a bump to rest off
      const ill = (a as Partial<Record<"sick", unknown>>).sick;
      if (typeof ill === "string" && l.sick.kinds.includes(ill) && a.hurt > 0 && careBeds(back, l) > 0 && hasBed(l, a)) a.sick = ill;
      else delete a.sick;
      // treated by the nurse: kept only on someone in a care bed, and only a sane time since
      const seen = (a as Partial<Record<"treat", unknown>>).treat;
      if (num(seen) && seen >= 0 && a.state === "use" && isCare(byId(l, a.station))) a.treat = seen;
      else delete a.treat;
    }
    const calm = (w as Partial<Record<"riotCalm", unknown>>).riotCalm;
    back.riotCalm = num(calm) ? clamp(calm, 0, l.riot.calm) : 0;
    const due = (w as Partial<Record<"sickIn", unknown>>).sickIn;
    back.sickIn = num(due) ? clamp(due, 0, l.sick.every * 1.3) : l.sick.every;
    back.alert = alertFrom(back, l);
    looseEnds(back, l);
    unstick(back, l);
    const pk = got.picked as { n?: unknown; kind?: unknown } | null | undefined;
    back.picked = { n: typeof pk?.n === "number" && Number.isFinite(pk.n) && pk.n >= 0 ? pk.n : 0, kind: kind(pk?.kind) };
    back.took = tookFrom((w as Partial<Record<"took", unknown>>).took);
    // the nurse where she was in her office, or at her spot on a save from before she walked. whoever
    // she was treating she starts over with: a treatment is only a moment
    // anywhere outside her office, she is back at her spot: she walks no route, so she never crosses a wall
    const nz = (w as Partial<Record<"nurse", unknown>>).nurse as Partial<Record<"x" | "y", unknown>> | null | undefined;
    const home = nurseHome(l), office = l.rooms.find((r) => inside(home, r.rect))?.rect;
    const at = nz && typeof nz === "object" && num(nz.x) && num(nz.y) ? { x: nz.x, y: nz.y } : null;
    back.nurse = at && office && inside(at, office, -(WALL / 2 + BODY)) ? { ...at, patient: -1, t: 0 } : home;
    // a hold half done when the game was put away starts over, the player's and every guard's: nobody
    // joins off a stale timer
    back.grab = null;
    for (const a of back.agents) delete a.grab;
    // money goes in the bank now. what an older save had in a collector's bag, and on a pile no station
    // pays into any more (the old safe), is put in the bank on the way back in, once: the bag is emptied
    // and the pile gone in the same snapshot, so a reload never loses or doubles a coin
    const piled = new Set(l.stations.filter((st) => pileAt(st)).map((st) => st.id));
    let bank = 0;
    const piles: Record<string, number> = {};
    for (const [id, n] of Object.entries(back.piles && typeof back.piles === "object" ? back.piles : {})) {
      if (piled.has(id)) piles[id] = n;
      else if (count(n)) bank += n;
    }
    back.piles = piles;
    for (const a of back.agents) {
      const cash = (a as Partial<Record<"cash", unknown>>).cash;
      if (count(cash)) bank += cash;
      a.cash = 0;
      const banked = (a as Partial<Record<"banked", unknown>>).banked;
      if (a.kind === "collector") a.banked = count(banked) ? banked : 0;
      else delete a.banked;
    }
    back.coins += bank;
    return back;
  } catch {
    return null;
  }
}
/** anyone saved where nobody can be now goes somewhere open, keeping all they have: inside a room that is
 * shut (one laid since on floor that was open, like the gym on the yard, and not bought), or in a wall.
 * the player stands at the start, staff at their home spot, a resident back in its own bed (or at the
 * desk, with none). the player is checked with its body against the walls it bumps into */
function unstick(w: World, l: LevelDef) {
  const shut = l.rooms.filter((r) => !isOpen(w, r.locked));
  const solid = (a: Agent) => walls(l, (r) => isOpen(w, r.locked), a.kind === "agent");
  for (const a of w.agents) {
    const ws = solid(a);
    const gap = (r: Rect) => Math.hypot(Math.max(r.x - a.x, 0, a.x - (r.x + r.w)), Math.max(r.y - a.y, 0, a.y - (r.y + r.h)));
    const stuck = shut.some((r) => inside(a, r.rect)) || ws.some((r) => (a.kind === "player" ? gap(r) < BODY - 0.5 : inside(a, r)));
    if (!stuck) continue;
    a.path = [];
    a.trail = [];
    if (a.kind === "player" || a.kind !== "agent") {
      const to = a.kind === "player" ? l.start : l.helperHome;
      a.x = to.x;
      a.y = to.y;
      continue;
    }
    const h = byId(l, a.house);
    if (h?.kind === "house" && h.seats[a.slot]) {
      const bed = h.seats[a.slot].at;
      a.x = bed.x;
      a.y = bed.y;
      goHome(w, l, a);
      continue;
    }
    const desk = all(l, "checkin")[0];
    const spot = desk?.out[0] ?? l.start;
    Object.assign(a, { x: spot.x, y: spot.y, state: "ready", house: "", slot: -1, leader: -1, station: "", seat: -1 });
  }
}
/** the saved incident. one from before riots is a squabble, as it was. a riot keeps its time, hold and
 * those of its crowd still here and still in it; one left with too few is called off, nobody paid, and
 * whoever was in it goes home */
/** a bed it can walk back to: a home that is a home here, and a place in it. only someone with one can
 * stay in a saved incident, which sends them back to it when it ends */
const hasBed = (l: LevelDef, a: Agent) => {
  const h = byId(l, a.house);
  return h?.kind === "house" && !!h.seats[a.slot];
};
function alertFrom(w: World, l: LevelDef): Alert | null {
  const raw = w.alert as (Partial<Record<keyof Alert, unknown>> & object) | null;
  if (!raw || typeof raw !== "object" || !num(raw.x) || !num(raw.y) || !Array.isArray(raw.ids)) return null;
  const held = num(raw.held) && raw.held >= 0 ? raw.held : 0;
  const ids = raw.ids.filter(num);
  if (raw.kind !== "riot") {
    // a squabble is only one while somebody it names is still squabbling
    const fighting = ids.filter((id) => w.agents.some((a) => a.id === id && a.state === "fight" && hasBed(l, a)));
    return fighting.length ? { kind: "squabble", x: raw.x, y: raw.y, ids: fighting, held, warn: 0 } : null;
  }
  const r = l.riot;
  const keep = w.agents.filter((a) => a.kind === "agent" && a.state === "riot" && ids.includes(a.id) && hasBed(l, a));
  if (keep.length < r.min) return null;
  const warn = num(raw.warn) ? clamp(raw.warn, 0, r.warn) : 0;
  return { kind: "riot", x: raw.x, y: raw.y, ids: keep.map((a) => a.id), held: clamp(held, 0, r.hold), warn };
}
/** anyone saved mid incident that the restored alert does not name goes home, home and time kept: a
 * squabbler is still in bed, so is home at once, a rioter walks */
function looseEnds(w: World, l: LevelDef) {
  const ids = w.alert?.ids ?? [];
  const held = new Set<string>();
  for (const a of w.agents) {
    if (a.kind !== "agent") continue;
    const loose = !ids.includes(a.id) && (a.state === "fight" || a.state === "riot");
    if (!loose && !lostCare(w, l, a, held)) continue;
    if (hasBed(l, a)) {
      goHome(w, l, a);
      continue;
    }
    // a save is never lost over one loose end: with no bed it can walk to, it goes back to the desk
    // to be given one, as a newcomer is. its time served and everything else stay as they were
    const desk = all(l, "checkin")[0];
    Object.assign(a, { state: "ready", house: "", slot: -1, leader: -1, station: "", seat: -1 });
    a.path = desk ? route(w, l, a, desk.out[0]) : [];
  }
}
/** a saved care seat that cannot be kept: led, on the way or in one that is gone, locked, already held by
 * someone earlier in the save, or held by someone no longer resting or with no bed to go back to. a
 * follower holding anything else is the same. whoever loses one goes home to rest, nothing paid */
function lostCare(w: World, l: LevelDef, a: Agent, held: Set<string>) {
  const st = byId(l, a.station);
  if (!(a.state === "follow" && a.station) && !((a.state === "go" || a.state === "use") && isCare(st))) return false;
  const key = `${a.station}:${a.seat}`;
  const seat = isCare(st) ? (st as S<"facility">).seats[a.seat] : undefined;
  if (seat && isOpen(w, seat.locked) && resting(a) && hasBed(l, a) && !held.has(key)) {
    held.add(key);
    return false;
  }
  return true;
}
/** a whole number of coins, none less than none */
const count = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
/** a saved record of what the player took, or a fresh one when it is missing or cannot be read */
function tookFrom(raw: unknown): Took {
  const t = raw as Partial<Took> | null;
  if (!t || typeof t !== "object" || ![t.n, t.floor, t.rank].every(count) || !t.piles || typeof t.piles !== "object") return noneTaken();
  const piles = Object.fromEntries(Object.entries(t.piles).filter(([, n]) => count(n)));
  return { n: t.n!, floor: t.floor!, rank: t.rank!, piles };
}
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** the saved dirt, one entry per seat that clogs and none for anything else. a value that cannot be
 * read is clean; a level or a clean under way is kept within its bounds, the count of what came off too */
function dirtFrom(raw: unknown, spots: Spot[]): Record<string, Dirt> {
  const out: Record<string, Dirt> = {};
  if (!raw || typeof raw !== "object") return out;
  const saved = raw as Record<string, unknown>;
  for (const s of spots) {
    if (!(s.key in saved)) continue;
    const d = saved[s.key] as Partial<Record<keyof Dirt, unknown>> | null;
    const ok = !!d && typeof d === "object";
    const level = ok && num(d.level) ? clamp(d.level, 0, DIRT_MAX) : 0;
    const clean = ok && num(d.clean) && level > 0 ? clamp(d.clean, 0, CLEAN_TIME) : 0;
    const removed = ok && num(d.removed) && d.removed >= 0 ? d.removed : 0;
    out[s.key] = { level, clean, removed };
  }
  return out;
}
/** a job saved on the fairy's list: a mess id, or a seat she took on that is still a seat that clogs */
function jobFrom(raw: unknown, keys: Set<string>): Job | null {
  if (num(raw)) return raw;
  const c = raw as Partial<Record<keyof Claim, unknown>> | null;
  if (!c || typeof c !== "object" || typeof c.key !== "string" || !keys.has(c.key)) return null;
  if (!num(c.amount) || c.amount <= 0 || !num(c.removedAt) || c.removedAt < 0) return null;
  return { key: c.key, amount: Math.min(DIRT_MAX, c.amount), removedAt: c.removedAt };
}
/** a saved fairy, whole and sane, or one at rest */
function fairyFrom(raw: unknown, keys: Set<string>): Fairy {
  const f = raw as (Omit<Partial<Fairy>, "todo" | "target"> & { todo?: unknown; target?: unknown }) | null;
  if (!f || typeof f !== "object" || ![f.visits, f.x, f.y, f.t].every(num)) return idleFairy();
  const target = f.target === null ? null : jobFrom(f.target, keys);
  if (f.target !== null && target === null) return idleFairy();
  const todo: Job[] = [];
  if (Array.isArray(f.todo)) for (const j of f.todo) {
    const got = jobFrom(j, keys);
    if (got !== null) todo.push(got);
  }
  return { todo, visits: f.visits!, x: f.x!, y: f.y!, target, t: f.t! };
}
/** saves from before seats clogged had a mess on the floor for each dirty one. each becomes that seat's
 * first level, with the clean it had got to, once: the mess goes, so it is never both. nothing is paid.
 * a fairy flying then had those messes on her list by id: each becomes the seat she owes one level, in
 * its place, and nothing else is added to her list. other messes, and ids that are gone, stay as they were */
function clogOldMesses(w: World, spots: Spot[]) {
  const was = new Map<number, string>();
  w.messes = w.messes.filter((m) => {
    const s = m && typeof m === "object" ? spots.find((s) => s.station === m.station && s.seat === m.seat) : undefined;
    if (!s) return true;
    const d = dirtOf(w, s.key);
    if (d.level <= 0) {
      d.level = 1;
      d.clean = num(m.clean) ? clamp(m.clean, 0, CLEAN_TIME) : 0;
    }
    if (num(m.id)) was.set(m.id, s.key);
    return false;
  });
  const f = w.fairy;
  const job = (j: Job): Job => {
    const key = typeof j === "number" ? was.get(j) : undefined;
    return key ? { key, amount: 1, removedAt: w.dirt[key].removed } : j;
  };
  f.todo = f.todo.map(job);
  if (f.target !== null) f.target = job(f.target);
  // a claim can never be from a time with more taken off than now
  for (const j of [...f.todo, f.target]) if (j !== null && typeof j !== "number") j.removedAt = Math.min(j.removedAt, w.dirt[j.key]?.removed ?? 0);
}
