// the jail, as data for the engine: our own layout. a cell block along the top
// (two beds and a toilet in each cell), the canteen, kitchen and showers across
// the middle, intake with its gate and desk by the road, and a release office.
// every room, station, need, price, pace and level gate lives here; the engine
// never says "jail" and the skins never decide what costs what.
import type { Hint } from "../engine/sim.ts";
import type { AnyStation, LevelDef, PadDef, Rect, RoomDef } from "../engine/types.ts";
import type { Opens } from "../lib/map.ts";

const CELLS = 8;
const cellX = (i: number) => 28 + i * 84;
const cellMid = (i: number) => cellX(i) + 39;
const CELL_Y = 28;
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });
const cellLock = (i: number) => (i >= 2 ? `cell${i + 1}` : undefined);
/** the gym's walls: in the yard east of the cells, a corridor's width clear of them and of the nurse */
const GYM: Rect = { x: 780, y: 20, w: 160, h: 190 };
/** what there is to do in the gym, row by row: a treadmill, a barbell and a punching bag in each. the
 * front row comes with the room, the back one with more kit */
const GYM_KIT = ["treadmill", "barbell", "bag"] as const;
/** where the fountain and the statue stand, each on its own pad in the quiet corner east of the cook's training */
const FOUNTAIN = { x: 918, y: 650 }, STATUE = { x: 918, y: 760 };

function jail(n: number, name: string, scale: number, next?: string): LevelDef {
  const cost = (c: number) => Math.round(c * scale);
  const rooms: RoomDef[] = [
    // the east door opens the cells' own corridor straight onto the yard by the nurse
    {
      id: "block", look: "block", rect: { x: 20, y: 20, w: 680, h: 250 }, doors: [{ side: "s", at: 300, width: 80 }, { side: "e", at: 140, width: 100 }],
      label: "cells",
    },
    ...Array.from({ length: CELLS }, (_, i): RoomDef => ({
      id: `c${i}`, look: "cell", rect: { x: cellX(i), y: CELL_Y, w: 78, h: 118 }, doors: [{ side: "s", at: 17, width: 44 }], locked: cellLock(i),
    })),
    { id: "canteen", look: "canteen", rect: { x: 20, y: 310, w: 260, h: 210 }, doors: [{ side: "e", at: 70, width: 70 }], label: "canteen" },
    { id: "kitchen", look: "kitchen", rect: { x: 320, y: 310, w: 150, h: 150 }, doors: [{ side: "w", at: 60, width: 60 }], label: "kitchen" },
    // 20 shorter than it was, so the way between it and the release office is as wide as a door
    { id: "showers", look: "washroom", rect: { x: 500, y: 310, w: 200, h: 310 }, doors: [{ side: "w", at: 120, width: 70 }], label: "showers" },
    {
      // the east door lets a line out past the desk without the narrow way under the canteen
      id: "intake", look: "intake", rect: { x: 20, y: 560, w: 240, h: 200 },
      doors: [{ side: "n", at: 90, width: 60 }, { side: "s", at: 90, width: 60 }, { side: "e", at: 110, width: 80 }], label: "intake", labelAt: { x: 218, y: 736 },
    },
    {
      id: "release", look: "release", rect: { x: 500, y: 680, w: 200, h: 120 },
      doors: [{ side: "w", at: 30, width: 60 }, { side: "s", at: 70, width: 60 }], label: "release",
    },
    // the gym, up in the yard the cells open on: people walk over on their own to work out
    { id: "gym", look: "gym", rect: GYM, doors: [{ side: "s", at: 20, width: 70 }], locked: "gym", label: "gym" },
    // a second, wider door on the north side, onto the yard the cells open on
    {
      id: "hospital", look: "care", rect: { x: 760, y: 310, w: 180, h: 210 }, doors: [{ side: "w", at: 70, width: 60 }, { side: "n", at: 50, width: 80 }],
      locked: "hospital", label: "nurse",
    },
  ];
  const table = (i: number): AnyStation => {
    const prop = { x: 60, y: 350 + i * 100, w: 150, h: 34 };
    return {
      id: `table${i + 1}`, kind: "sink", look: "table", prop, zone: grow(prop, 26), at: { x: 226, y: prop.y + 17 },
      item: "tray", every: 0.2, need: "food", use: 1.5, locked: i ? "table2" : undefined,
      tiers: [{ pad: "canteen2", use: 1.2 }, { pad: "canteen3", use: 0.9 }],
      seats: [0, 1, 2, 3, 4, 5].map((s) => ({ at: { x: 85 + (s % 3) * 50, y: s < 3 ? prop.y - 14 : prop.y + prop.h + 14 }, look: "stool" })),
    };
  };
  const stations: AnyStation[] = [
    {
      id: "bus", kind: "spawn", at: { x: 140, y: 806 }, roadY: 840, stopX: 150, load: 3, gap: 4, via: [{ x: 140, y: 745 }],
      // a faster bus drives quicker and comes back sooner
      tiers: [{ pad: "bus2", every: 2.5, speed: 240 }, { pad: "bus3", every: 1.5, speed: 300 }],
    },
    {
      id: "desk", kind: "checkin", look: "desk", prop: { x: 60, y: 600, w: 160, h: 30 }, at: { x: 140, y: 582 }, r: 26,
      queue: [650, 674, 698, 722].map((y) => ({ x: 140, y })), out: [655, 680, 705, 730].map((y) => ({ x: 228, y })),
      tag: "uniform", every: 0.6, pay: 2, pileAt: { x: 50, y: 700 }, gate: { x: 140, y: 745 },
    },
    ...Array.from({ length: CELLS }, (_, i): AnyStation => ({
      id: `c${i}`, kind: "house", room: `c${i}`, at: { x: cellMid(i), y: 184 }, r: 30, requires: "uniform",
      seats: [{ at: { x: cellX(i) + 18, y: CELL_Y + 30 } }, { at: { x: cellX(i) + 18, y: CELL_Y + 82 } }],
      locked: cellLock(i), coinAt: { x: cellMid(i), y: 176 },
      tiers: [{ pad: `cell${i + 1}tier2`, servedRate: 1.15 }, { pad: `cell${i + 1}tier3`, servedRate: 1.3 }],
    })),
    {
      id: "toilets", kind: "facility", look: "toilet", need: "toilet", use: 1.5, mess: "poop", messChance: 0.35,
      seats: Array.from({ length: CELLS }, (_, i) => ({
        // cleaned from just beside the toilet, in front of it and to the left
        at: { x: cellX(i) + 60, y: CELL_Y + 22 }, messAt: { x: cellX(i) + 60 - 12, y: CELL_Y + 22 + 16 }, house: `c${i}`, locked: cellLock(i),
      })),
    },
    { id: "stove", kind: "source", look: "stove", prop: { x: 340, y: 325, w: 110, h: 44 }, at: { x: 395, y: 412 }, r: 32, item: "tray", every: 0.3,
      tiers: [{ pad: "kitchen2", every: 0.24 }, { pad: "kitchen3", every: 0.18 }] },
    table(0),
    table(1),
    {
      id: "showers", kind: "facility", look: "shower", need: "wash", use: 2.5, mess: "puddle", messChance: 0.4,
      zone: { x: 500, y: 310, w: 200, h: 310 },
      tiers: [{ pad: "wash2", use: 2 }, { pad: "wash3", use: 1.5 }],
      seats: [0, 1, 2].map((i) => ({ at: { x: 545 + i * 60, y: 600 }, messAt: { x: 545 + i * 60, y: 556 }, locked: i ? `shower${i + 1}` : undefined })),
    },
    {
      id: "stamp", kind: "release", look: "stamp", prop: { x: 540, y: 722, w: 120, h: 24 }, at: { x: 600, y: 704 }, r: 26,
      exit: [{ x: 600, y: 818 }, { x: 790, y: 826 }], every: 0.6, pay: 10, pileAt: { x: 672, y: 774 },
    },
    {
      // nobody leads anyone here: wanting a workout, they walk over themselves, run, lift or punch a while,
      // and go home happier. each workout pays into the pile by the door
      id: "gym", kind: "facility", look: "gym", need: "workout", use: 4, mess: "puddle", messChance: 0, pay: 2, soothe: 0.25, serves: true,
      pileAt: { x: 915, y: 238 },
      tiers: [{ pad: "gymfast", use: 3 }, { pad: "gymfast2", use: 2 }],
      seats: [140, 65].flatMap((y, row) => GYM_KIT.map((look, k) => ({
        at: { x: GYM.x + 30 + k * 48, y }, look, locked: row ? "gymkit" : "gym",
      }))),
    },
    {
      id: "hospital", kind: "facility", look: "care", need: "care", use: 8, mess: "puddle", messChance: 0,
      // the nurse waits by her cabinet at the south wall, out of the way in from the north door, and walks
      // to each bed to treat whoever is in it
      zone: { x: 770, y: 375, w: 160, h: 70 }, keeper: { x: 850, y: 488 },
      seats: [
        { at: { x: 805, y: 355 }, locked: "hospital", look: "bed" },
        { at: { x: 895, y: 355 }, locked: "hospital", look: "bed" },
        { at: { x: 805, y: 470 }, locked: "carebeds", look: "bed" },
        { at: { x: 895, y: 470 }, locked: "carebeds", look: "bed" },
      ],
    },
  ];
  // a cell still to open is full of rubble: paying its pad clears it
  const cellPad = (i: number, c: number, rank: number): PadDef => ({
    id: `cell${i + 1}`, cost: cost(c), at: { x: cellMid(i), y: 184 }, rank, after: i > 2 ? `cell${i}` : undefined, unlock: { room: `c${i}` }, label: "clear cell",
  });
  const chain = (id: string, steps: [number, number, number][], at: { x: number; y: number }, label: string, key: "line" | "speed" | "carry"): PadDef[] =>
    steps.map(([c, rank, value], k) => ({
      id: `${id}${k + 1}`, cost: cost(c), at, rank, after: k ? `${id}${k}` : undefined, unlock: { [key]: value }, label,
    }));
  const pads: PadDef[] = [
    cellPad(2, 8, 1), cellPad(3, 15, 2), cellPad(4, 30, 3), cellPad(5, 40, 3), cellPad(6, 60, 4), cellPad(7, 80, 5),
    ...chain("line", [[15, 1, 3], [35, 3, 4], [60, 4, 5]], { x: 320, y: 590 }, "longer line", "line"),
    ...chain("speed", [[20, 2, 112], [40, 3, 128], [70, 5, 145]], { x: 320, y: 655 }, "faster shoes", "speed"),
    ...chain("trays", [[25, 2, 6]], { x: 320, y: 720 }, "bigger stack", "carry"),
    { id: "table2", cost: cost(30), at: { x: 135, y: 467 }, rank: 3, unlock: {}, label: "table" },
    { id: "shower2", cost: cost(20), at: { x: 605, y: 600 }, rank: 2, unlock: {}, label: "shower" },
    { id: "shower3", cost: cost(40), at: { x: 665, y: 600 }, rank: 4, after: "shower2", unlock: {}, label: "shower" },
    { id: "cook", cost: cost(50), at: { x: 420, y: 560 }, rank: 3, unlock: { helper: "carrier" }, label: "hire a cook" },
    { id: "guard", cost: cost(60), at: { x: 420, y: 625 }, rank: 3, unlock: { helper: "escort" }, label: "hire a guard" },
    // more guards come one at a time on the same spot, so more people can be led at once
    { id: "guard2", cost: cost(90), at: { x: 420, y: 625 }, rank: 5, after: "guard", unlock: { helper: "escort" }, label: "another guard" },
    { id: "guard3", cost: cost(120), at: { x: 420, y: 625 }, rank: 6, after: "guard2", unlock: { helper: "escort" }, label: "another guard" },
    { id: "clerk", cost: cost(70), at: { x: 420, y: 690 }, rank: 4, unlock: { helper: "clerk" }, label: "hire a clerk" },
    { id: "cleaner", cost: cost(70), at: { x: 420, y: 755 }, rank: 4, unlock: { helper: "cleaner" }, label: "hire a cleaner" },
    { id: "collector", cost: cost(100), at: { x: 420, y: 490 }, rank: 5, unlock: { helper: "collector" }, label: "hire a collector" },
    { id: "hospital", cost: cost(80), at: { x: 850, y: 560 }, rank: 3, after: "cell4", unlock: { room: "hospital" }, label: "nurse's office" },
    { id: "carebeds", cost: cost(100), at: { x: 850, y: 560 }, rank: 5, after: "hospital", unlock: {}, label: "more nurse beds" },
    // the gym and what goes in it, on the yard's west side, clear of the way from the cells to the nurse
    { id: "gym", cost: cost(70), at: { x: 740, y: 70 }, rank: 3, unlock: { room: "gym" }, label: "gym" },
    { id: "gymkit", cost: cost(90), at: { x: 740, y: 70 }, rank: 4, after: "gym", unlock: {}, label: "more gym kit" },
    { id: "gymfast", cost: cost(100), at: { x: 740, y: 135 }, rank: 5, after: "gym", unlock: {}, label: "workouts: 3s" },
    { id: "gymfast2", cost: cost(180), at: { x: 740, y: 135 }, rank: 7, after: "gymfast", unlock: {}, label: "workouts: 2s" },
    // one riot guard: walks to a squabble or a riot and calms it, so the player need not
    { id: "riotguard", cost: cost(150), at: { x: 850, y: 625 }, rank: 5, after: "hospital", unlock: { helper: "calmer" }, label: "hire a riot guard" },
  ];
  for (let i = 0; i < CELLS; i++) {
    const at = { x: cellMid(i) + (i === 3 ? -15 : i === 4 ? 13 : 0), y: 249 };
    pads.push(
      { id: `cell${i + 1}tier2`, cost: cost(40), at, rank: 4, after: cellLock(i), unlock: {}, label: `cell ${i + 1}: comfier beds` },
      { id: `cell${i + 1}tier3`, cost: cost(80), at, rank: 7, after: `cell${i + 1}tier2`, unlock: {}, label: `cell ${i + 1}: cozier beds` },
    );
  }
  pads.push(
    { id: "kitchen2", cost: cost(100), at: { x: 370, y: 490 }, rank: 4, after: "cook", unlock: {}, label: "trays: 0.24s" },
    { id: "kitchen3", cost: cost(180), at: { x: 370, y: 490 }, rank: 7, after: "kitchen2", unlock: {}, label: "trays: 0.18s" },
    { id: "canteen2", cost: cost(100), at: { x: 240, y: 540 }, rank: 4, after: "table2", unlock: {}, label: "meals: 1.2s" },
    { id: "canteen3", cost: cost(180), at: { x: 240, y: 540 }, rank: 7, after: "canteen2", unlock: {}, label: "meals: 0.9s" },
    { id: "wash2", cost: cost(100), at: { x: 735, y: 560 }, rank: 4, after: "shower3", unlock: {}, label: "showers: 2s" },
    { id: "wash3", cost: cost(180), at: { x: 735, y: 560 }, rank: 7, after: "wash2", unlock: {}, label: "showers: 1.5s" },
    { id: "staff2", cost: cost(120), at: { x: 850, y: 700 }, rank: 5, after: "guard", unlock: { helperSpeed: 100 }, label: "staff speed: 100" },
    { id: "staff3", cost: cost(220), at: { x: 850, y: 700 }, rank: 8, after: "staff2", unlock: { helperSpeed: 115 }, label: "staff speed: 115" },
    { id: "cookcarry2", cost: cost(120), at: { x: 850, y: 765 }, rank: 5, after: "cook", unlock: { helperCarry: 5 }, label: "cook: 5 trays" },
    { id: "cookcarry3", cost: cost(220), at: { x: 850, y: 765 }, rank: 8, after: "cookcarry2", unlock: { helperCarry: 6 }, label: "cook: 6 trays" },
  );
  // past level 8, for a jail with everything: things to see, each a real thing in the jail, on its pad or
  // by it, and something new every few levels up to 60. the price grows about with the level squared, so
  // each one is a few minutes' play at the level it opens
  const later = (id: string, c: number, rank: number, at: { x: number; y: number }, label: string, after?: string, unlock = {}): PadDef =>
    ({ id, cost: cost(c), at, rank, after, unlock, label });
  const CORNER = { x: 40, y: 292 }, STOP = { x: 220, y: 795 };
  pads.push(
    later("collector2", 250, 9, { x: 420, y: 490 }, "another collector", "collector", { helper: "collector" }),
    later("flowers", 300, 10, CORNER, "flower beds"),
    later("bus2", 450, 12, STOP, "faster bus"),
    later("posters", 600, 14, CORNER, "cell posters", "flowers"),
    later("hoop", 800, 16, { x: 740, y: 135 }, "basketball hoop", "gymfast2"),
    later("lights", 1000, 18, { x: 240, y: 540 }, "canteen lights", "canteen3"),
    later("fountain", 1200, 20, FOUNTAIN, "fountain"),
    later("ducks", 1450, 22, { x: 735, y: 560 }, "rubber ducks", "wash3"),
    later("teddies", 1700, 24, { x: 850, y: 560 }, "teddy bears", "carebeds"),
    later("goldkit", 2400, 28, { x: 740, y: 70 }, "gold gym kit", "gymkit"),
    later("bunting", 3000, 32, CORNER, "bunting flags", "posters"),
    later("bus3", 3900, 36, STOP, "even faster bus", "bus2"),
    later("oven", 4800, 40, { x: 370, y: 490 }, "pizza oven", "kitchen3"),
    later("statue", 6900, 48, STATUE, "gold statue"),
    later("balloon", 8100, 52, { x: 918, y: 560 }, "hot air balloon"),
    later("rainbow", 10000, 60, { x: 740, y: 135 }, "rainbow", "hoop"),
  );
  // paid once, it opens the jail it names on the map. she stays where she is until she goes
  if (next) pads.push({ id: "next", cost: cost(200), at: { x: 320, y: 785 }, rank: 6, unlock: { level: next }, label: "next jail" });
  return {
    id: `jail${n}`, name, size: { w: 960, h: 900 }, rooms, stations, pads,
    needs: [
      { id: "food", decay: 60, start: 0.5, escort: true },
      { id: "wash", decay: 90, start: 0.9, escort: true },
      { id: "toilet", decay: 50, start: 0.8, escort: false },
      // they see to it themselves, with a bubble so she can watch them go. it never runs down before
      // the gym is bought (the engine holds a need whose every seat is shut)
      { id: "workout", decay: 120, start: 0.8, escort: false, shown: true },
    ],
    start: { x: 330, y: 540 }, helperHome: { x: 380, y: 540 }, threshold: 0.35, serve: 75,
    rankStars: [2, 3, 3, 5, 7, 10], rankReward: 10, speed: 95, line: 2, carry: 3, looks: 6,
    coinEvery: 4 / scale, coinsPerHouse: 8,
    // skates most often, a unicorn ride now and then, and a fairy who cleans when there is a mess to clean
    boost: {
      spots: [{ x: 300, y: 290 }, { x: 480, y: 290 }, { x: 290, y: 540 }, { x: 470, y: 520 }, { x: 300, y: 800 }], every: 40,
      kinds: {
        // a minute each, and gentler than before: she found them "bonkers fast"
        skates: { time: 60, mult: 1.4, weight: 50 },
        unicorn: { time: 60, mult: 1.6, weight: 30 },
        fairy: { weight: 20, visit: 0.8 },
      },
    },
    fights: { every: 80, crossEvery: 25, settle: 1.2, reward: 6, minPop: 4 },
    // what each of the later pads puts in the jail: drawn only, nobody walks round it or uses it. the ones
    // that dress a room (the posters, the ducks, the teddies) the skin places by its seats
    decor: [
      { pad: "flowers", look: "flowers", at: { x: 20, y: 270 } },
      { pad: "posters", look: "posters", at: { x: 20, y: 20 } },
      { pad: "bunting", look: "bunting", at: { x: 20, y: 290 } },
      { pad: "hoop", look: "hoop", at: { x: 948, y: 262 } },
      { pad: "lights", look: "lights", at: { x: 20, y: 310 } },
      { pad: "fountain", look: "fountain", at: FOUNTAIN },
      { pad: "ducks", look: "ducks", at: { x: 500, y: 310 } },
      { pad: "teddies", look: "teddies", at: { x: 760, y: 310 } },
      { pad: "goldkit", look: "goldkit", at: GYM },
      { pad: "oven", look: "oven", at: { x: 446, y: 438 } },
      { pad: "statue", look: "statue", at: STATUE },
      { pad: "balloon", look: "balloon", at: { x: 560, y: -120 } },
      { pad: "rainbow", look: "rainbow", at: { x: 480, y: -90 } },
    ],
    // starting picks, not measured balance: the corridor below the cells is where they gather
    riot: { rank: 3, min: 3, max: 4, warn: 5, hold: 3, calm: 30, bump: 20, at: { x: 360, y: 210 } },
    // a starting pick, not measured balance
    // and what the nurse treats each with: a shot for a cold, medicine for a tummy ache, a bandage for a toe
    sick: { every: 50, kinds: ["tummy", "cold", "toe"], cures: { cold: "shot", tummy: "medicine", toe: "bandage" } },
  };
}

// the ids are what saves are kept by, so they never change. the names are only for the screen
export const LEVELS: LevelDef[] = [jail(1, "pine hill", 1, "jail2"), jail(2, "desert rock", 2)];

/** a place on the map. one with no jail behind it yet is shown as coming later and is never sold */
export interface Place { id: string; name: string; later?: true }
/** the map, top to bottom: every jail there is, then the ones still to come */
export const MAP: Place[] = [
  ...LEVELS.map((l) => ({ id: l.id, name: l.name })),
  { id: "jail3", name: "snowy peak", later: true },
  { id: "jail4", name: "island bay", later: true },
];

/** what a locked jail on the map says when tapped: what opens it, from the price tag itself. the level comes
 * first while she is not there yet. the jail with the tag is named only when she is in another (`here`) */
export function lockedText(by: Opens | null, here: string): string {
  if (!by) return "still locked!";
  const where = by.home === here ? "" : ` in ${MAP.find((p) => p.id === by.home)?.name ?? by.home}`;
  return by.reached ? `still locked! pay the ${by.tag} price tag${where} to open it.` : `still locked! get to level ${by.rank}${where}, then pay the ${by.tag} price tag.`;
}

/** the little words that pop up in the world. `cure` is what someone says as the nurse treats them, by what
 * she treats them with: gentle and silly, never scary */
export const WORDS = {
  full: "max!", noBed: "no beds!",
  cure: { shot: "so brave!", medicine: "yum, cherry!", bandage: "all wrapped!", ice: "ahh, cool!" } as Record<string, string>,
};
/** what pops up when a floor surprise is picked up */
export const PICKED = { skates: "skates! zoom!", unicorn: "unicorn ride!", fairy: "here comes the fairy!" } as const;

const NEEDS: Record<string, (noun: string) => string> = {
  food: (noun) => `hungry ${noun}! walk them to the canteen`,
  wash: (noun) => `smelly ${noun}! walk them to the showers`,
};

const SICK: Record<string, string> = { tummy: "a tummy ache", cold: "a cold", toe: "a stubbed toe" };

/** the line at the bottom of the screen. `noun` is the skin's word for the inmates */
export function hintText(h: Hint, noun: string): string {
  switch (h.key) {
    case "alert": return "uh oh, a squabble! run over and calm it down";
    case "riot": return "a riot is starting! run to the cells and calm everyone down";
    case "guarded": return "your riot guard is on the way to calm it down";
    case "checkin": return "stand behind the intake desk to check them in";
    case "nobed": return "no free beds! unlock another cell";
    case "pickup": return `stand by the checked-in ${noun} to lead them`;
    case "house": return "lead them to a cell with a free bed";
    case "care": return "take the bumped one to the nurse to get better faster";
    case "sick": return `someone has ${SICK[h.need] ?? "a boo-boo"}! walk them to the nurse`;
    case "release": return "lead them to the release desk to set them free";
    case "done": return `some ${noun} served their time: fetch them from their cell`;
    case "errand": return NEEDS[h.need]?.(noun) ?? `walk the ${noun} where they want to go`;
    case "fetch": return "someone is waiting to eat: grab trays in the kitchen";
    case "drop": return "put the trays on the canteen table";
    case "clean": return "messy! walk over the mess to clean it";
    case "coins": return "walk over the money to pick it up";
    case "pad": return "stand on a price tag to unlock it";
    case "rank": return "set more free to earn stars and level up";
    case "idle": return `keep your ${noun} happy`;
  }
}
