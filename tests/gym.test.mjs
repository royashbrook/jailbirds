import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { create, DT, isOpen, needRest, padVisible, player, restore, step, stationTier } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { inside, walls } from "../src/engine/geom.ts";
import { actionOf, gymStance } from "../src/view/view.ts";
import { shownWant } from "../src/view/overlay.ts";
import { gymPieces, rubbleRooms } from "../src/view/scene.ts";
import { pegs } from "../src/skins/pegs.ts";

// the gym (#70, "add people that actually GO TO THE PLACE WHERE YOU WORK OUT"): a room bought on a pad in
// both jails. people who want a workout walk there on their own, run, lift or punch a while, and come home
// happier, and each workout pays. before it is bought nobody wants it, so it can never stall the jail
const STILL = { x: 0, y: 0 };
const L = LEVELS[0];
const steps = (w, seconds) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(w, LEVELS, STILL);
};
const until = (w, done, seconds, what, each = () => {}) => {
  for (let i = 0; i < seconds / DT; i++) {
    if (done()) return;
    step(w, LEVELS, STILL);
    each();
  }
  assert.fail(`waited ${seconds}s for ${what}`);
};
const gymOf = (l) => l.stations.find((s) => s.id === "gym");
const HOMES = [["c0", 0], ["c0", 1], ["c1", 0], ["c1", 1]];
/** a quiet jail with residents settled in their beds, every need full, no bus, no incidents */
function jail({ level = 0, bought = [], people = 1, workout = 1 } = {}) {
  const l = LEVELS[level], w = create(LEVELS, level, 9);
  Object.assign(w, { rank: 6, fightIn: 1e9, sickIn: 1e9 });
  w.ride = { state: "away", x: -100, t: 1e9 };
  w.boost.t = 1e9;
  w.bought.push(...bought);
  for (let i = 0; i < people; i++) {
    const [house, slot] = HOMES[i], at = l.stations.find((s) => s.id === house).seats[slot].at;
    w.agents.push({
      id: w.nextId++, kind: "agent", x: at.x, y: at.y, face: 1, moving: false, walk: 0, look: 0, tags: ["uniform"], state: "home", leader: -1,
      house, slot, station: "", seat: -1, needs: { ...Object.fromEntries(l.needs.map((n) => [n.id, 1])), workout }, unrest: 0, served: 0,
      hurt: 0, rest: 10, t: 0, carry: 0, cash: 0, path: [], trail: [],
    });
  }
  Object.assign(player(w), { x: 330, y: 540 });
  return w;
}
const residents = (w) => w.agents.filter((a) => a.kind === "agent");

test("in both jails: a gym pad at rank 3 and the jail's price scale opens the gym room; more kit and gym speed come after", () => {
  for (const [i, l] of LEVELS.entries()) {
    const pad = (id) => l.pads.find((p) => p.id === id);
    const scale = i + 1;
    assert.deepEqual([pad("gym").cost, pad("gym").rank, pad("gym").after, pad("gym").unlock], [70 * scale, 3, undefined, { room: "gym" }], l.id);
    assert.deepEqual([pad("gymkit").cost, pad("gymkit").rank, pad("gymkit").after], [90 * scale, 4, "gym"]);
    assert.deepEqual([pad("gymfast").cost, pad("gymfast").rank, pad("gymfast").after], [100 * scale, 5, "gym"]);
    assert.deepEqual([pad("gymfast2").cost, pad("gymfast2").rank, pad("gymfast2").after], [180 * scale, 7, "gymfast"]);
    const room = l.rooms.find((r) => r.id === "gym");
    assert.equal(room.locked, "gym");
    const w = create(LEVELS, i, 3);
    assert.ok(rubbleRooms(l, w).some((r) => r.id === "gym"), "rubble until it is bought");
    assert.ok(padVisible(w, pad("gym")) && !padVisible(w, pad("gymkit")) && !padVisible(w, pad("gymfast")));
    // three kinds of kit with the room, three more with more kit
    const gym = gymOf(l);
    const open = () => gym.seats.filter((s) => isOpen(w, s.locked)).map((s) => s.look);
    assert.deepEqual(open(), []);
    w.bought.push("gym");
    assert.deepEqual(open(), ["treadmill", "barbell", "bag"]);
    w.bought.push("gymkit");
    assert.deepEqual(open(), ["treadmill", "barbell", "bag", "treadmill", "barbell", "bag"]);
    // every seat and its pile inside the room or just outside its door, and the pads outside it on open floor
    for (const s of gym.seats) assert.ok(inside(s.at, room.rect, -20), JSON.stringify(s.at));
    for (const id of ["gym", "gymkit", "gymfast", "gymfast2"]) assert.ok(!inside(pad(id).at, room.rect, 24), id);
    // a workout is 4 seconds, 3 and then 2 with gym speed
    assert.equal(gym.use, 4);
    assert.equal(stationTier(w, gym)?.use ?? gym.use, 4);
    w.bought.push("gymfast");
    assert.equal(stationTier(w, gym).use, 3);
    w.bought.push("gymfast2");
    assert.equal(stationTier(w, gym).use, 2);
  }
});

test("a workout is a need they see to themselves, with a bubble, and no hint or guard is ever sent for it", () => {
  for (const l of LEVELS) {
    const n = l.needs.find((x) => x.id === "workout");
    assert.ok(n, `${l.id} has a workout need`);
    assert.equal(n.escort, false);
    assert.equal(n.shown, true);
    assert.equal(gymOf(l).zone, undefined, "nobody is led there");
  }
});

test("before the gym is bought nobody's workout runs down and nobody goes to the gym, however long they stay", () => {
  for (const level of [0, 1]) {
    const w = jail({ level, people: 4, workout: 0.36 });
    for (let i = 0; i < 300 / DT; i++) {
      step(w, LEVELS, STILL);
      for (const a of residents(w)) {
        assert.notEqual(a.station, "gym");
        assert.ok(a.needs.workout >= 0.6 - 1e-9, `held where it rests, ${a.needs.workout}`);
      }
    }
    // held at a resting level of each one's own, so they do not all want it the moment it opens
    for (const a of residents(w)) if (a.state === "home") assert.equal(a.needs.workout, needRest(a.id));
    assert.ok(new Set(residents(w).map((a) => a.needs.workout)).size > 1);
  }
});

test("with the gym bought someone who wants a workout walks there alone, works out, comes home happier, and it pays", () => {
  for (const level of [0, 1]) {
    const w = jail({ level, bought: ["gym"], workout: 0.2 });
    const a = residents(w)[0], l = LEVELS[level], gym = gymOf(l);
    a.unrest = 0.5;
    const ws = walls(l, (r) => isOpen(w, r.locked), true);
    const each = () => {
      assert.equal(a.leader, -1, "nobody leads them");
      assert.ok(!ws.some((r) => inside(a, r, 4.2)), `at ${a.x},${a.y}: through a wall`);
    };
    until(w, () => a.state === "go" && a.station === "gym", 3, "off to the gym", each);
    assert.equal(shownWant(l, a), "workout", "the dumbbell bubble on the way");
    until(w, () => a.state === "use", 40, "at the gym", each);
    const seat = gym.seats[a.seat];
    assert.deepEqual({ x: a.x, y: a.y }, seat.at, "on its kit");
    assert.ok(["treadmill", "barbell", "bag"].includes(seat.look));
    const pile = w.piles.gym ?? 0;
    let unrest = a.unrest;
    until(w, () => a.state === "back", gym.use + 0.1, "a workout done", () => {
      each();
      if (a.state === "use") unrest = a.unrest;
    });
    assert.equal(a.needs.workout, 1);
    // still wanting it, unrest rose a hair every step of the workout; the step it was done it fell by the soothe
    assert.ok(Math.abs(a.unrest - (unrest + 1 / 90 * DT - gym.soothe)) < 1e-6, `happier: ${unrest} to ${a.unrest}`);
    assert.equal(w.piles.gym, pile + gym.pay, "paid into the gym's pile");
    until(w, () => a.state === "home", 40, "home again", each);
    assert.deepEqual({ x: a.x, y: a.y }, l.stations.find((s) => s.id === a.house).seats[a.slot].at, "back in its own bed");
    // the player walks over the pile and it is hers, counted where it happens
    const coins = w.coins;
    Object.assign(player(w), gym.pileAt);
    step(w, LEVELS, STILL);
    assert.equal(w.coins, coins + gym.pay);
    assert.equal(w.piles.gym, 0);
    assert.equal(w.took.piles.gym, gym.pay);
  }
});

test("time served goes on at the gym, there and while working out, and someone done waits at home to be let out", () => {
  const w = jail({ bought: ["gym"], workout: 0.2 });
  const a = residents(w)[0];
  until(w, () => a.state === "go" && a.station === "gym", 3, "off to the gym");
  const served = a.served;
  const left = w.steps;
  until(w, () => a.state === "back", 40, "worked out");
  // every step from leaving home to the workout done counted, as it would have been at home
  assert.ok(Math.abs(a.served - (served + (w.steps - left) * DT)) < 1e-6, `served on the way and at it: ${served} to ${a.served}`);
  // served their time and wanting a workout: they stay put for the release desk instead
  const b = jail({ bought: ["gym"], workout: 0.1 });
  const r = residents(b)[0];
  r.served = L.serve;
  for (let i = 0; i < 10 / DT; i++) {
    step(b, LEVELS, STILL);
    assert.equal(r.state, "home");
  }
});

test("everyone gets their workout over time with only the first row of kit, and the jail keeps running", () => {
  const w = jail({ bought: ["gym", "cell3", "cell4"], people: 4, workout: 0.5 });
  const done = new Map();
  for (let i = 0; i < 240 / DT; i++) {
    step(w, LEVELS, STILL);
    for (const a of residents(w)) if (a.state === "use" && a.station === "gym") done.set(a.id, (done.get(a.id) ?? 0) + DT);
    const at = residents(w).filter((a) => a.station === "gym").map((a) => a.seat);
    assert.equal(new Set(at).size, at.length, "one to a seat");
    for (const s of at) assert.ok(isOpen(w, gymOf(L).seats[s].locked), "only open kit");
  }
  assert.equal(done.size, 4, "all four worked out");
  assert.ok(w.piles.gym + w.coins > 0);
});

// since #70 a collector banks what it picks up: the gym's pile goes straight into the player's money
test("a hired collector banks the gym's pile like the desks' piles, never minting or losing a coin", () => {
  const w = jail({ bought: ["gym", "collector"], people: 0 });
  const h = { ...structuredClone(player(w)), id: w.nextId++, kind: "collector", state: "idle", x: L.helperHome.x, y: L.helperHome.y, trail: [], path: [] };
  w.agents.push(h);
  w.piles.gym = 8;
  const coins = w.coins;
  until(w, () => w.coins === coins + 8, 60, "the gym's coins in the bank");
  assert.equal(w.piles.gym, 0);
  assert.equal(h.banked, 8, "the collector banked them");
  assert.equal(w.took.n, 0, "the player took nothing");
});

test("the view: running on a treadmill, lifting the barbell, punching the bag, each faced to its kit", () => {
  const w = jail({ bought: ["gym", "gymkit"] });
  const a = residents(w)[0], gym = gymOf(L);
  const want = { treadmill: "run", barbell: "lift", bag: "punch" };
  gym.seats.forEach((seat, i) => {
    Object.assign(a, { state: "use", station: "gym", seat: i, x: seat.at.x, y: seat.at.y });
    const action = actionOf(w, L, a);
    assert.equal(action, want[seat.look], seat.look);
    assert.ok(gymStance(action), "faced to its kit");
  });
  assert.equal(gymStance("run").up, 3, "up on the belt");
  // the moves are drawn with the parts set aside, the barbell too
  for (const action of ["run", "lift", "punch"]) {
    const counts = {};
    pegs.model.pose({ kind: "agent", action, walk: 0, t: 1.3, look: 0, uniform: true, carry: 0, mood: "ok" }, (part) => (counts[part] = (counts[part] ?? 0) + 1));
    for (const [part, n] of Object.entries(counts)) assert.ok(n <= pegs.model.perCharacter[part], `${action}: ${n} ${part}`);
    if (action === "lift") assert.ok(counts.hat >= 4, "a bar and two weights");
  }
});

test("the gym is drawn only once bought: kit at each seat, grey until more kit, all inside its walls", () => {
  for (const l of LEVELS) {
    const w = create(LEVELS, LEVELS.indexOf(l), 3);
    const draw = () => gymPieces(l, gymOf(l), (id) => isOpen(w, id), new Set(rubbleRooms(l, w).map((r) => r.id)), pegs.palette(false));
    assert.deepEqual(draw(), [], "nothing while it is rubble");
    w.bought.push("gym");
    const got = draw(), room = l.rooms.find((r) => r.id === "gym").rect, pal = pegs.palette(false);
    assert.ok(got.length > 10);
    assert.ok(got.some((p) => p.colour === pal.locked), "the kit still to buy is grey");
    for (const p of got) {
      assert.ok(p.x - p.sx / 2 >= room.x && p.x + p.sx / 2 <= room.x + room.w, JSON.stringify(p));
      assert.ok(p.z - p.sz / 2 >= room.y && p.z + p.sz / 2 <= room.y + room.h, JSON.stringify(p));
    }
    w.bought.push("gymkit");
    assert.ok(!draw().some((p) => p.colour === pal.locked), "all of it bought");
  }
});

// the saves people already have: every one opens with all it had, and the gym shows up as a pad to buy
const FIXTURES = ["v0.1.21-save", "v0.1.155-maxed-pine-hill", "v0.1.155-maxed-desert-rock"];
for (const name of FIXTURES)
  test(`${name}: opens with everything kept, the new need filled in, and the gym there to buy`, () => {
    const raw = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
    const w = restore(JSON.stringify(raw), LEVELS);
    assert.ok(w, "it opens");
    const l = LEVELS[w.level];
    assert.equal(w.v, 3);
    // and since #70 the old safe and any collector's bag are in the bank
    assert.equal(w.coins, raw.coins + (raw.piles.safe ?? 0) + raw.agents.reduce((n, a) => n + (a.cash ?? 0), 0));
    assert.deepEqual(w.bought, raw.bought);
    assert.deepEqual(w.paid, raw.paid);
    assert.equal(w.rank, raw.rank);
    assert.deepEqual(w.agents.map((a) => [a.id, a.kind, a.house, a.slot, a.served]), raw.agents.map((a) => [a.id, a.kind, a.house, a.slot, a.served]));
    for (const a of w.agents.filter((a) => a.kind === "agent")) for (const n of l.needs) assert.ok(Number.isFinite(a.needs[n.id]), `${a.id} ${n.id}`);
    const gym = l.pads.find((p) => p.id === "gym");
    assert.ok(padVisible(w, gym) && w.rank >= gym.rank, "the gym is a pad to buy");
    assert.ok(rubbleRooms(l, w).some((r) => r.id === "gym"));
    // and it plays on, the gym bought or not, nobody stuck
    for (const buy of [false, true]) {
      const v = restore(JSON.stringify(raw), LEVELS);
      if (buy) v.bought.push("gym");
      for (let i = 0; i < 30 / DT; i++) step(v, LEVELS, STILL);
      assert.ok(v.agents.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y) && Object.values(a.needs).every(Number.isFinite)));
    }
  });
