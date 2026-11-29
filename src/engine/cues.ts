// what just happened, read off two looks at the world. the sim keeps no list of
// events: a screen takes a `snap` once it has caught up, and on the next frame
// asks `cues` what changed since. nothing here touches the world, so the game
// plays the same with or without anyone listening.
import { near } from "./geom.ts";
import { dirtSpots, followers, player, stamped } from "./sim.ts";
import type { BoostKind, Coin, LevelDef, Mess, World } from "./types.ts";

export type CueKind =
  | "coin" | "pile" | "pay" | "buy" | "checkin" | "follow" | "bed" | "seat" | "carry" | "drop"
  | "clean" | "release" | "stamp" | "rank" | "level" | "fight" | "calm" | "skates" | "unicorn" | "fairy" | "ride";
/** `n` is how many, or how far along: coins picked up, the line's length, the new rank.
 * `fill` is how full a price tag is now, from 0 to 1 */
export interface Cue { kind: CueKind; n: number; fill?: number }

/** the little of a world that `cues` compares. the floor and the messes are kept
 * as the same objects the world holds, so one picked up is told from one just dropped */
export interface Snap {
  level: number; steps: number; coins: number; floor: Coin[]; piles: Record<string, number>; paid: Record<string, number>;
  bought: number; queue: number[]; led: number[]; carry: number; messes: Mess[];
  /** how much dirt has ever come off each clogged seat */
  scrubbed: Record<string, number>;
  released: number; rank: number; settled: number; alert: boolean; boosted: number; ride: string;
  /** residents whose release papers are not stamped yet, by id */
  unstamped: number[];
  /** a boost lying on the floor, and what it is */
  boost: boolean; boostKind: BoostKind; picked: number;
  /** what the player has taken so far, as the sim wrote it down: every coin in hand, and those off piles */
  took: number; tookPiles: number;
  /** coins the player has taken off the floor: a collector banks floor coins too, and that is not a pickup */
  tookFloor: number;
}

const pileSum = (w: World) => Object.values(w.took.piles).reduce((n, c) => n + c, 0);
const tookAll = (w: World) => w.took.floor + w.took.rank + pileSum(w);

/** how far past a desk's own reach the player still counts as the one who did it:
 * a helper working on its own, somewhere else, makes no sound */
const SLACK = 14;
/** the same for a mess, from its middle */
const CLEAN_R = 34;

export function snap(w: World): Snap {
  const me = player(w);
  return {
    level: w.level, steps: w.steps, coins: w.coins, floor: w.floor.slice(), piles: { ...w.piles }, paid: { ...w.paid },
    bought: w.bought.length,
    queue: w.agents.filter((a) => a.state === "queue").map((a) => a.id),
    led: followers(w, me).map((a) => a.id),
    carry: me.carry, messes: w.messes.slice(), scrubbed: Object.fromEntries(Object.entries(w.dirt).map(([k, d]) => [k, d.removed])),
    released: w.released, rank: w.rank, settled: w.settled, alert: !!w.alert, boosted: w.boosted, ride: w.ride.state,
    unstamped: w.agents.filter((a) => a.kind === "agent" && !stamped(a)).map((a) => a.id),
    boost: w.boost.here, boostKind: w.boostKind, picked: w.picked.n, took: tookAll(w), tookPiles: pileSum(w), tookFloor: w.took.floor,
  };
}

/** what there is to show for it: coins that came in, stars earned, and what was just bought */
export interface Gain { coins: number; stars: number; bought: string[] }

/** what came in between the snap and now: the coins the player took, as the sim wrote them down
 * (a collector moving coins about is not coins in hand). like `cues`, a new level or a world
 * that went back in time has nothing to show */
export function gains(before: Snap, w: World): Gain {
  if (w.level !== before.level || w.steps <= before.steps) return { coins: 0, stars: 0, bought: [] };
  return { coins: Math.max(0, tookAll(w) - before.took), stars: Math.max(0, w.released - before.released), bought: w.bought.slice(before.bought) };
}

/** what happened between the snap and now. a new level says only that; a world
 * that went back in time (a fresh start) says nothing */
export function cues(before: Snap, w: World, l: LevelDef): Cue[] {
  if (w.level !== before.level) return [{ kind: "level", n: w.level + 1 }];
  if (w.steps <= before.steps) return [];
  const out: Cue[] = [];
  const add = (kind: CueKind, n: number, fill?: number) => {
    if (n > 0) out.push(fill === undefined ? { kind, n } : { kind, n, fill });
  };
  const me = player(w);

  // money: coins off the floor, a pile by a desk, coins into a price tag
  // off the floor, as the sim wrote it down: a collector banking floor coins makes no pickup sound
  add("coin", w.took.floor - before.tookFloor);
  // a pile is the player's only when the sim says the player took it: a collector empties piles too
  add("pile", pileSum(w) - before.tookPiles);
  if (w.bought.length > before.bought) add("buy", w.bought.length - before.bought);
  else
    for (const p of l.pads) {
      const paid = (w.paid[p.id] ?? 0) - (before.paid[p.id] ?? 0);
      if (paid > 0) add("pay", paid, Math.min(1, (w.paid[p.id] ?? 0) / p.cost));
    }

  // people: checked in at the desk, joining the line, leaving it for a bed or a seat
  if (before.queue.length && l.stations.some((s) => s.kind === "checkin" && near(me, s.at, s.r + SLACK))) {
    const waiting = new Set(w.agents.filter((a) => a.state === "queue").map((a) => a.id));
    add("checkin", before.queue.filter((id) => !waiting.has(id)).length);
  }
  const line = followers(w, me);
  if (line.some((a) => !before.led.includes(a.id))) add("follow", line.length);
  let bed = 0, seat = 0;
  for (const id of before.led) {
    if (line.some((a) => a.id === id)) continue;
    const state = w.agents.find((a) => a.id === id)?.state;
    // a newcomer given a bed, or one with nothing left to want sent back to theirs
    if (state === "enter" || state === "back") bed++;
    else if (state === "go" || state === "use") seat++;
  }
  add("bed", bed);
  add("seat", seat);

  // chores: a load picked up and put down, a mess wiped, a layer off a clogged seat
  if (me.carry > before.carry) add("carry", me.carry);
  else add("drop", before.carry - me.carry);
  let wiped = 0;
  if (before.messes.length) {
    const left = new Set(w.messes);
    wiped += before.messes.filter((m) => !left.has(m) && near(m, me, CLEAN_R)).length;
  }
  for (const s of dirtSpots(l)) if ((w.dirt[s.key]?.removed ?? 0) > (before.scrubbed[s.key] ?? 0) && near(s.at, me, CLEAN_R)) wiped++;
  add("clean", wiped);

  // the big moments. a rank up speaks for the release that earned it; any others set free
  // in the same moment (the player sees off everyone done at once) still get their bell
  const rankUp = w.rank > before.rank;
  add("release", w.released - before.released - (rankUp ? 1 : 0));
  if (rankUp) add("rank", w.rank);
  // the stamp comes down on someone's papers at the desk, a moment after the release: a thunk
  // each, when it happens. gone already means stamped on the way out, as only the stamped leave
  let thunk = 0;
  for (const id of before.unstamped) {
    const a = w.agents.find((x) => x.id === id);
    if (!a || stamped(a)) thunk++;
  }
  add("stamp", thunk);
  if (w.alert && !before.alert) add("fight", 1);
  add("calm", w.settled - before.settled);
  // a boost picked up, named by what the sim says it turned out to be at the moment
  // of pickup, not guessed from how things look after a batch of steps
  if (w.picked.n > before.picked) add(w.picked.kind, 1);
  if (before.ride === "away" && w.ride.state !== "away") add("ride", 1);
  return out;
}
