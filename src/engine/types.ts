// the idle engine's vocabulary. nothing in here knows what the game is about: a
// level is data (rooms, stations, needs, price pads, pacing), a world is the live
// state, and a skin draws both. the theme lives in src/content, drawing in src/skins.

export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Side = "n" | "s" | "e" | "w";

/** a gap in a room's wall. `actors: false` keeps the player and helpers out (a door only residents use) */
export interface Door {
  side: Side;
  /** where the gap starts along that side, from the room's left or top edge */
  at: number;
  width: number;
  actors?: false;
}
export interface RoomDef {
  id: string;
  /** what the skin draws for it: free text the skin understands, the engine never reads it */
  look: string;
  rect: Rect;
  doors: Door[];
  /** a pad id: until it is bought the room is drawn locked and its doors are shut */
  locked?: string;
  label?: string;
  /** where the skin prints the label; the bottom middle when not given */
  labelAt?: Pt;
}

/** a place an agent sits, sleeps or stands to have a need met */
export interface Seat {
  at: Pt;
  /** a pad id that opens this seat */
  locked?: string;
  /** where its mess lands, for a station that makes one, and where a seat that clogs is cleaned from */
  messAt?: Pt;
  /** only residents of this house use it: a facility seat with a house is that home's own, and clogs */
  house?: string;
  /** what the skin draws there */
  look?: string;
}

export type StationDef =
  /** a ride drops arrivals at a stop; they walk through `via` to the check-in queue on their own */
  | { id: string; kind: "spawn"; at: Pt; via: Pt[]; load: number; gap: number; roadY: number; stopX: number }
  /** an actor standing at `at` checks in the head of the queue, while there is a free bed:
   * it gets the tag, pays into the pile, and waits at an `out` spot to be led away */
  | {
      id: string; kind: "checkin"; at: Pt; r: number; queue: Pt[]; out: Pt[]; tag: string; every: number;
      pay: number; pileAt: Pt; look: string; prop: Rect; gate?: Pt;
    }
  /** a home: tagged followers move in while there are free beds; content residents drop coins */
  | { id: string; kind: "house"; at: Pt; r: number; room: string; seats: Seat[]; locked?: string; coinAt: Pt; requires?: string }
  /** stand here to fill your arms with items */
  | { id: string; kind: "source"; at: Pt; r: number; item: string; every: number; look: string; prop: Rect }
  /** agents led into the zone sit down and use one item each to meet a need */
  | {
      id: string; kind: "sink"; zone: Rect; at: Pt; item: string; every: number; seats: Seat[]; need: string; use: number;
      look: string; prop: Rect; locked?: string;
    }
  /** agents use a seat to meet a need; a use may leave a mess that blocks the seat until cleaned.
   * at a seat that belongs to one house that mess clogs the seat instead, and it gets dirtier until cleaned.
   * with a zone, residents are led there; without one, they walk to it themselves. `keeper` is where
   * the person who works there stands once its first seat is open: drawn only, nothing walks round them */
  | {
      id: string; kind: "facility"; seats: Seat[]; need: string; use: number; mess: string; messChance: number; look: string; zone?: Rect; keeper?: Pt;
      /** a use pays this into the pile at `pileAt`, for the player to walk over, and takes `soothe` off the user's unrest */
      pay?: number; pileAt?: Pt; soothe?: number;
      /** time served goes on while they walk there and use it, as it does at home */
      serves?: boolean;
    };
  /** an actor standing at `at` sends a finished follower out through `exit`: it pays, and earns a star */
export type ReleaseDef = { id: string; kind: "release"; at: Pt; r: number; exit: Pt[]; every: number; pay: number; pileAt: Pt; look: string; prop: Rect };
/** purchased stages change only future work. rates remain content, not another saved ledger.
 * on a ride, `every` is the wait between rides and `speed` how fast it drives */
export interface StationTier {
  pad: string;
  every?: number;
  use?: number;
  servedRate?: number;
  speed?: number;
}
export type AnyStation = (StationDef | ReleaseDef) & { tiers?: StationTier[] };
/** something to look at, drawn at `at` once `pad` is bought: `look` is free text the skin understands.
 * the engine never reads it, it walls nothing off and nobody uses it */
export interface DecorDef { pad: string; look: string; at: Pt }

export interface NeedDef {
  id: string;
  /** seconds from full to empty */
  decay: number;
  /** what a fresh arrival has */
  start: number;
  /** true: the agent waits at home with a bubble until someone leads it there */
  escort: boolean;
  /** one it sees to itself still shows its bubble while it is wanted, at home and on the way */
  shown?: boolean;
}

/** what turns up on the floor: two rides that make the player faster, and a fairy that flies off and cleans */
export type BoostKind = "skates" | "unicorn" | "fairy";
/** what a boosted player rides */
export type MountKind = "skates" | "unicorn";
/** a ride: seconds it lasts, how much faster, and how often it turns up against the others */
export interface RideBoost { time: number; mult: number; weight: number }
/** the fairy: how often she turns up, and seconds per mess she visits */
export interface FairyBoost { weight: number; visit: number }
export interface BoostKinds { skates: RideBoost; unicorn: RideBoost; fairy: FairyBoost }
/** a home's own seat that clogs with use. `level` is how dirty it is, from 0 (clean) up to the most it
 * gets, any fraction between; `clean` how far a clean of its top layer has got, in seconds; `removed`
 * all the dirt ever taken off it, by anyone. `removed` only goes up, and dirt seeping in never adds to it */
export interface Dirt { level: number; clean: number; removed: number }
/** what the fairy took on at a clogged seat when she came: its key, how dirty it was, and its `removed`
 * then. whatever anyone takes off it after that comes out of what she still owes it */
export interface Claim { key: string; amount: number; removedAt: number }
/** a mess by its id, or a clogged seat she took on */
export type Job = number | Claim;
/** the fairy in flight. `target` is the job she is flying to (null: nobody flying), `todo` the jobs that
 * were there when she was picked up and are still to visit, `t` seconds into this visit, `visits` the
 * jobs done so far. she never takes on a mess, or dirt, made after she came */
export interface Fairy { todo: Job[]; visits: number; x: number; y: number; target: Job | null; t: number }

/** calmer: walks to the incident and stands there, so the hold runs without the player. it leads nobody,
 * carries nothing and takes no coins */
export type HelperKind ="escort" | "carrier" | "cleaner" | "clerk" | "collector" | "calmer";
export interface Unlock {
  room?: string;
  carry?: number;
  line?: number;
  speed?: number;
  helper?: HelperKind;
  /** purchased helper capabilities, derived from bought pads rather than saved again */
  helperSpeed?: number;
  helperCarry?: number;
  /** the id of the level this opens, for the screen to offer. named, never "the next one along", so
   * a change in the order of levels never moves it. the world that bought it carries on as it is */
  level?: string;
}
export interface PadDef {
  id: string;
  cost: number;
  at: Pt;
  /** the rank needed before it takes coins */
  rank?: number;
  /** a pad that must be bought first before this one shows */
  after?: string;
  unlock: Unlock;
  /** a short word or two for the skin to print */
  label?: string;
}

export interface LevelDef {
  id: string;
  name: string;
  size: { w: number; h: number };
  rooms: RoomDef[];
  stations: AnyStation[];
  needs: NeedDef[];
  pads: PadDef[];
  start: Pt;
  /** where hired helpers wait when there is nothing to do */
  helperHome: Pt;
  /** a need under this asks for help; at zero the agent is cross */
  threshold: number;
  /** seconds at home before an agent is done and wants to leave */
  serve: number;
  /** stars needed for each rank: [rank 1 to 2, rank 2 to 3, ...]; past the end, the last one repeats */
  rankStars: number[];
  /** coins for each rank up, times the new rank */
  rankReward: number;
  speed: number;
  line: number;
  carry: number;
  /** how many agent looks the skin offers (colours, outfits) */
  looks: number;
  /** seconds between coins for a content agent */
  coinEvery: number;
  coinsPerHouse: number;
  /** a free surprise that turns up on the floor now and then: one of `kinds`, picked by weight */
  boost: { spots: Pt[]; every: number; kinds: BoostKinds };
  /** two residents squabble now and then (sooner when someone is cross); stand there to settle it */
  fights: { every: number; crossEvery: number; settle: number; reward: number; minPop: number };
  /** from `rank` up, a due incident with `min` or more upset at home in one block is a riot instead: up to
   * `max` of them walk to `at` over `warn` seconds, standing within reach for `hold` seconds calms it, the
   * lowest id gets a bump of `bump` seconds to rest off at home, and no riot starts for `calm` seconds */
  riot: { rank: number; min: number; max: number; warn: number; hold: number; calm: number; bump: number; at: Pt };
  /** once a care bed is open, someone well at home comes down with one of `kinds` about every `every` seconds */
  /** `cures` is what the nurse treats each kind with, a word the skin draws; a bump, or a kind not named, gets
   * the plain one the skin has */
  sick: { every: number; kinds: string[]; cures?: Record<string, string> };
  /** what there is to look at once it is bought */
  decor?: DecorDef[];
}

/** the nurse: where she is, the one she is treating (-1 for nobody) and seconds into that treatment */
export interface Nurse { x: number; y: number; patient: number; t: number }

/** worst first: cross (a need run out), upset (unrest built up), needy (a need low), ok */
export type Mood = "ok" | "needy" | "upset" | "cross";
export type AgentKind = "player" | "agent" | HelperKind;
export interface Agent {
  id: number;
  kind: AgentKind;
  x: number;
  y: number;
  face: 1 | -1;
  moving: boolean;
  /** distance walked, for the skin's walk cycle */
  walk: number;
  look: number;
  tags: string[];
  /** arrive, queue, ready, follow, enter, home, go, use, back, fight, stamp, leave; helpers: idle.
   * stamp: set free and paid already, at the release desk (`station`, standing at place `seat`) for
   * the papers, with `t` the seconds stood there */
  state: string;
  leader: number;
  house: string;
  slot: number;
  /** the station and seat it is heading to or using */
  station: string;
  seat: number;
  needs: Record<string, number>;
  /** from 0 to 1: builds while a need is low or the home's own seat is dirty, falls while neither is so */
  unrest: number;
  /** seconds served at home */
  served: number;
  /** seconds of rest left after a bump in a riot, falling only at home; 0 is well. someone sick has
   * this too, and it only comes off in a care bed */
  hurt: number;
  /** what they came down with, while they have it. absent on anyone well, and on every older save */
  sick?: string;
  /** seconds since it last got home: it settles in before asking to go anywhere */
  rest: number;
  t: number;
  carry: number;
  /** coins a collector was taking to the old safe, on a save from before it banked: put in the bank on
   * load, so always 0 in play */
  cash: number;
  /** a collector's count of every coin it has put in the bank, so a screen can show each one going in */
  banked?: number;
  path: Pt[];
  /** for a leader: where it has been, newest first, so followers walk the same way through doors */
  trail: Pt[];
  /** a guard standing still by someone to lead them, the same hold as the player's own. never kept over a reload */
  grab?: Grab | null;
  /** in a care bed: seconds since the nurse treated them. absent until she has */
  treat?: number;
}
export interface Mess { id: number; kind: string; x: number; y: number; station: string; seat: number; clean: number }
export interface Coin { x: number; y: number; house: string }
export interface World {
  v: 3;
  level: number;
  steps: number;
  rng: number;
  nextId: number;
  coins: number;
  agents: Agent[];
  bought: string[];
  paid: Record<string, number>;
  /** items sitting on each sink */
  stock: Record<string, number>;
  /** coins stacked by each paying station, waiting to be walked over */
  piles: Record<string, number>;
  messes: Mess[];
  /** the homes' own seats that are or were dirty, by `${station}:${seat}`. one each, never a mess */
  dirt: Record<string, Dirt>;
  floor: Coin[];
  ride: { state: "away" | "in" | "out"; x: number; t: number };
  /** cadence timers, keyed by actor and station */
  clock: Record<string, number>;
  carryMax: number;
  lineMax: number;
  speed: number;
  rank: number;
  /** stars toward the next rank */
  stars: number;
  /** counters the screen watches for popups */
  released: number;
  settled: number;
  /** the one incident: a squabble or a riot, where, who, how long the player or a calmer has stood there, and for a
   * riot the seconds of warning left while they gather (0 once it is on) */
  alert: Alert | null;
  fightIn: number;
  /** seconds before another riot may start, in simulation time; squabbles do not wait on it */
  riotCalm: number;
  /** seconds until someone may next come down with something, running only while a care bed is open */
  sickIn: number;
  boost: { x: number; y: number; here: boolean; t: number };
  /** what the boost on the floor is, picked once when it turns up */
  boostKind: BoostKind;
  /** seconds of boost left on the player */
  boosted: number;
  /** what the boosted player rides */
  mountKind: MountKind;
  fairy: Fairy;
  /** pickups so far, and what the last one turned out to be, so a sound can name it */
  picked: { n: number; kind: BoostKind };
  /** every coin that came into the player's hands, counted where it happens, so a screen never
   * guesses from a pile going down (a collector empties piles too): how many pickups, coins off
   * the floor, coins for a rank, and coins off each pile by its station id */
  took: Took;
  /** the player standing still by someone to lead them: who, and seconds held so far. it lives only
   * while the player keeps still beside them; a reload or a new level starts with none */
  grab: Grab | null;
  /** the nurse, walking about her office; where she stands is only drawn, nothing walks round her */
  nurse: Nurse;
}
export interface Alert { kind: "squabble" | "riot"; x: number; y: number; ids: number[]; held: number; warn: number }
export interface Grab { id: number; t: number }
export interface Took { n: number; floor: number; rank: number; piles: Record<string, number> }
export type Stick = { x: number; y: number };
