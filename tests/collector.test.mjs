import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { create, step, route, player, boostMult, restore, padVisible, stashes, COLLECT_MIN, FLOOR_MIN, DT } from "../src/engine/sim.ts";
import { clear, nav, walls } from "../src/engine/geom.ts";
import { LEVELS } from "../src/content/jail.ts";

// the collector (#70: "i want to hire someone that collects the money for me and it just gos in my bank"):
// a helper who walks its rounds to the money waiting about the jail, the desks' and the gym's piles and the
// coins in front of the cells, and puts every coin straight into the player's money. there is no safe any more
const STILL = { x: 0, y: 0 };
const PARK = { x: 330, y: 540 };
const OLD = readFileSync(new URL("./fixtures/v0.1.21-save.json", import.meta.url), "utf8");
const lv = (w) => LEVELS[w.level];
const station = (w, id) => lv(w).stations.find((s) => s.id === id);
const pad = (w, id) => lv(w).pads.find((p) => p.id === id);
const collectors = (w) => w.agents.filter((a) => a.kind === "collector");
const helpers = (w) => w.agents.filter((a) => a.kind !== "agent" && a.kind !== "player");
const sum = (o) => Object.values(o).reduce((n, c) => n + c, 0);
/** every coin there is: in the money, on a pile, in an old bag, on the floor */
const total = (w) => w.coins + sum(w.piles) + w.agents.reduce((n, a) => n + (a.cash ?? 0), 0) + w.floor.length;

// drive the player like a thumb would, in whichever jail it is in
function go(w, to, cap = 60 * 40) {
  const p = player(w), level = w.level;
  const path = route(w, lv(w), p, to);
  let still = 0;
  for (let i = 0; i < cap; i++) {
    if (!path.length) return;
    const t = path[0], dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
    if (d < 1) {
      path.shift();
      continue;
    }
    const s = w.speed * boostMult(w, lv(w)) * DT, was = { x: p.x, y: p.y };
    step(w, LEVELS, d < s ? { x: dx / s, y: dy / s } : { x: dx / d, y: dy / d });
    if (w.level !== level) return;
    still = Math.hypot(p.x - was.x, p.y - was.y) < 0.01 ? still + 1 : 0;
    if (still > 30) assert.fail(`stuck at ${p.x.toFixed(0)},${p.y.toFixed(0)} on the way to ${to.x},${to.y}`);
  }
  assert.fail(`never reached ${to.x},${to.y}`);
}
const wait = (w, seconds) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) step(w, LEVELS, STILL);
};
const until = (w, done, seconds, what, each = () => {}) => {
  for (let i = 0; i < seconds * 60; i++) {
    if (done()) return;
    step(w, LEVELS, STILL);
    each();
  }
  assert.fail(`waited ${seconds}s for ${what}`);
};
/** nobody coming, no squabbles, no surprises: only what a test sets up happens */
function quiet(w) {
  w.ride.t = 1e9;
  w.fightIn = 1e9;
  w.boost.t = 1e9;
  return w;
}
/** a jail with a collector hired off its pad, the player parked out of the way, the money at 0 */
function hired(level = 0) {
  const w = quiet(create(LEVELS, level, 7));
  w.coins = 1000;
  w.rank = 5;
  go(w, pad(w, "collector").at);
  until(w, () => w.bought.includes("collector"), 4, "the collector hired");
  go(w, PARK);
  w.coins = 0;
  const h = collectors(w)[0];
  until(w, () => !h.moving, 5, "the collector to settle");
  return { w, h };
}
const goal = (h) => h.path.at(-1) ?? h;
const at = (a, p, r = 1) => Math.hypot(a.x - p.x, a.y - p.y) <= r;
/** n coins lying in front of a cell, where its residents drop them */
const cellCoins = (w, id, n) => {
  const home = station(w, id);
  for (let k = 0; k < n; k++) w.floor.push({ x: home.coinAt.x + (k % 5) * 6 - 12, y: home.coinAt.y + (k > 4 ? 4 : -4), house: id });
  return home;
};

test("in both jails: a collector pad on its own at level 5, and no safe to carry money to", () => {
  for (const [n, l] of LEVELS.entries()) {
    const p = l.pads.find((x) => x.id === "collector");
    assert.deepEqual(p.at, { x: 420, y: 490 });
    assert.equal(p.rank, 5);
    assert.equal(p.cost, Math.round(100 * (n + 1)), "cost(100) for the jail's scale");
    assert.equal(p.after, undefined, "on offer without anything bought first");
    assert.deepEqual(p.unlock, { helper: "collector" });
    assert.equal(p.label, "hire a collector");
    assert.equal(l.stations.filter((s) => s.kind === "safe" || s.id === "safe").length, 0, "the money goes in the bank");
    const w = create(LEVELS, n, 7);
    assert.ok(padVisible(w, p));
    assert.equal(collectors(w).length, 0, "no collector until one is hired");
  }
});

test("in both jails the pad can be reached from the start and from the helpers' spot", () => {
  for (const [n, l] of LEVELS.entries()) {
    const w = create(LEVELS, n, 7);
    const grid = nav(l, walls(l, (r) => !r.locked, false));
    for (const from of [l.start, l.helperHome]) {
      const to = pad(w, "collector").at;
      const path = route(w, l, { ...player(w), x: from.x, y: from.y }, to);
      assert.deepEqual(path.at(-1), to);
      let was = from;
      for (const pt of path) {
        assert.ok(clear(grid, was, pt), `jail ${n + 1}: ${was.x},${was.y} to ${pt.x},${pt.y} runs into a wall`);
        was = pt;
      }
    }
  }
});

test("a collector walks to a desk's or the gym's pile and banks it, and every coin is still there", () => {
  for (const id of ["desk", "stamp", "gym"]) {
    const { w, h } = hired();
    if (id === "gym") w.bought.push("gym");
    const src = station(w, id);
    w.piles[src.id] = 9;
    const coins = total(w);
    until(w, () => w.coins === 9, 40, `the ${id} pile banked`, () => assert.equal(total(w), coins, "not a coin made or lost"));
    assert.equal(w.piles[src.id], 0, "the whole pile");
    assert.ok(at(h, src.pileAt, 30), "picked up standing by it");
    assert.equal(h.banked, 9, "and counted as its own banking");
    assert.equal(h.carry, 0, "a bag of coins is not a stack of trays");
    assert.equal(w.took.n, 0, "the player took nothing: the collector put it in the bank");
    // with nothing more to do it goes back to stand with the others, never to a safe
    until(w, () => !h.moving, 20, "the collector back home");
    assert.ok(at(h, lv(w).helperHome, 30));
    assert.equal(w.coins, 9);
  }
});

test("the coins in front of a cell, the main money, are banked too, all of them at once", () => {
  for (const level of [0, 1]) {
    const { w, h } = hired(level);
    w.bought.push("cell3", "cell4");
    const home = cellCoins(w, "c3", 7);
    const coins = total(w);
    until(w, () => w.coins === 7, 40, "the cell's coins banked", () => assert.equal(total(w), coins));
    assert.deepEqual(w.floor, []);
    assert.ok(at(h, home.coinAt, 30), "it walked over to them");
    assert.equal(h.banked, 7);
  }
});

test("coins lying loose, a calmed squabble's reward, are banked; one or two alone are not worth the walk", () => {
  const { w, h } = hired();
  const spot = { x: 360, y: 290 };
  for (let k = 0; k < 6; k++) w.floor.push({ x: spot.x + (k - 3) * 6, y: spot.y + (k % 2) * 5, house: "" });
  until(w, () => w.coins === 6, 40, "the reward banked");
  assert.equal(h.banked, 6);
  until(w, () => !h.moving, 20, "home again");
  // two by the canteen door: under FLOOR_MIN, it stays where it is and they wait for the player
  assert.equal(FLOOR_MIN, 3);
  w.floor.push({ x: 300, y: 420, house: "" }, { x: 304, y: 420, house: "" });
  assert.deepEqual(stashes(w, lv(w)), []);
  wait(w, 10);
  assert.equal(w.floor.length, 2);
  assert.ok(at(h, lv(w).helperHome, 30));
  // a third makes it worth it
  w.floor.push({ x: 302, y: 424, house: "" });
  until(w, () => w.coins === 9, 40, "three banked");
});

test("it goes for the most money first, nearer of two the same, and changes its mind when another grows past it", () => {
  const { w, h } = hired();
  const desk = station(w, "desk"), stamp = station(w, "stamp");
  w.piles.desk = 7;
  w.piles.stamp = 10;
  step(w, LEVELS, STILL);
  assert.deepEqual(goal(h), stamp.pileAt, "the fuller one first");
  w.piles.desk = 12;
  step(w, LEVELS, STILL);
  assert.deepEqual(goal(h), desk.pileAt, "and changes its mind when the other grows past it");
  until(w, () => w.coins === 12, 40, "the desk's pile banked");
  until(w, () => w.coins === 22, 40, "then the release desk's");
  // two the same: the nearer
  w.bought.push("cell3", "cell4");
  Object.assign(h, { x: 150, y: 230, path: [] });
  const near = cellCoins(w, "c1", 4), far = cellCoins(w, "c6", 4);
  step(w, LEVELS, STILL);
  assert.deepEqual(goal(h), near.coinAt);
  until(w, () => w.coins === 30, 60, "both cells banked");
  assert.ok(far);
});

test("two collectors never walk to the same money", () => {
  const { w, h } = hired();
  const other = { ...structuredClone(h), id: w.nextId++, path: [], trail: [], banked: 0 };
  w.agents.push(other);
  w.bought.push("cell3", "cell4");
  cellCoins(w, "c2", 5);
  w.piles.desk = 8;
  step(w, LEVELS, STILL);
  assert.notDeepEqual(goal(h), goal(other), "each its own heap");
  const coins = total(w);
  until(w, () => w.coins === 13, 40, "both banked", () => assert.equal(total(w), coins));
  assert.equal(h.banked + other.banked, 13);
  assert.ok(h.banked > 0 && other.banked > 0, "both did some");
});

test("a pile the player empties first: the collector turns back, or on to the other one", () => {
  const { w, h } = hired();
  const desk = station(w, "desk"), stamp = station(w, "stamp");
  w.piles.desk = 8;
  wait(w, 1);
  assert.deepEqual(goal(h), desk.pileAt);
  assert.ok(h.moving, "on its way");
  // the player is in intake already, and nips over to the pile first
  Object.assign(player(w), { x: 100, y: 690 });
  go(w, desk.pileAt);
  assert.equal(w.coins, 8, "the player got there first");
  assert.equal(w.took.piles.desk, 8);
  step(w, LEVELS, STILL);
  assert.equal(h.banked, 0);
  assert.notDeepEqual(goal(h), desk.pileAt, "nothing left there to fetch");
  assert.ok(at(goal(h), lv(w).helperHome, 20), "so it heads home");
  w.piles.stamp = 6;
  step(w, LEVELS, STILL);
  assert.deepEqual(goal(h), stamp.pileAt, "until there is another pile to fetch");
  until(w, () => w.coins === 14, 40, "the other pile banked");
});

test("a pile or a coin both reach in the same step is the player's", () => {
  const { w, h } = hired();
  const desk = station(w, "desk");
  Object.assign(h, { x: desk.pileAt.x, y: desk.pileAt.y, path: [] });
  Object.assign(player(w), { x: desk.pileAt.x + 4, y: desk.pileAt.y });
  w.piles.desk = 9;
  w.floor.push({ x: desk.pileAt.x + 2, y: desk.pileAt.y, house: "" });
  step(w, LEVELS, STILL);
  assert.equal(w.coins, 10, "all of it to the player");
  assert.deepEqual([w.took.piles.desk, w.took.floor], [9, 1]);
  assert.equal(h.banked, 0, "none to the collector");
  assert.equal(w.piles.desk, 0);
});

test("five coins on a pile are not worth the walk, six are", () => {
  assert.equal(COLLECT_MIN, 6);
  const { w, h } = hired();
  const desk = station(w, "desk");
  w.piles.desk = 5;
  wait(w, 12);
  assert.equal(w.piles.desk, 5);
  assert.equal(h.banked, 0);
  // standing right on it does not change its mind
  Object.assign(h, { x: desk.pileAt.x, y: desk.pileAt.y, path: [] });
  step(w, LEVELS, STILL);
  assert.equal(w.piles.desk, 5, "five stay put");
  w.piles.desk = 6;
  step(w, LEVELS, STILL);
  assert.equal(h.banked, 6, "six are banked");
  assert.equal(w.coins, 6);
});

test("in both jails all seven hired helpers stand apart when idle and find their way back", () => {
  const hires = ["cook", "guard", "guard2", "guard3", "clerk", "cleaner", "collector"];
  for (const n of [0, 1]) {
    const w = quiet(create(LEVELS, n, 7));
    w.coins = 5000;
    w.rank = 6;
    for (const id of hires) {
      go(w, pad(w, id).at);
      until(w, () => w.bought.includes(id), 4, id);
    }
    go(w, PARK);
    const hs = helpers(w);
    assert.equal(hs.length, 7);
    assert.deepEqual(hs.map((a) => a.kind).sort(), ["carrier", "cleaner", "clerk", "collector", "escort", "escort", "escort"]);
    // scatter them, then let them settle: the cook fills the tables first, the clerk goes to the desk
    const far = [{ x: 600, y: 790 }, { x: 250, y: 785 }, { x: 60, y: 420 }, { x: 600, y: 400 }, { x: 140, y: 700 }, { x: 395, y: 412 }, { x: 600, y: 200 }];
    hs.forEach((a, i) => Object.assign(a, { x: far[i].x, y: far[i].y, path: [] }));
    wait(w, 40);
    for (const a of hs) assert.ok(!a.moving, `jail ${n + 1}: the ${a.kind} got where it was going`);
    const idle = hs.filter((a) => a.kind !== "clerk");
    for (const a of idle) assert.ok(at(a, lv(w).helperHome, 40), `jail ${n + 1}: the ${a.kind} is home`);
    for (let i = 0; i < hs.length; i++)
      for (let j = i + 1; j < hs.length; j++)
        assert.ok(Math.hypot(hs[i].x - hs[j].x, hs[i].y - hs[j].y) >= 12, `jail ${n + 1}: ${hs[i].kind} and ${hs[j].kind} apart`);
  }
});

test("an old save has no collector, and nothing else changes", () => {
  const raw = JSON.parse(OLD);
  const back = restore(OLD, LEVELS);
  assert.equal(collectors(back).length, 0);
  assert.ok(padVisible(back, pad(back, "collector")), "on offer, not given");
  for (const [k, v] of Object.entries(raw)) {
    if (k === "agents") continue;
    assert.deepEqual(back[k], v, k);
  }
  // the only new things on an old save's people: an empty bag, no unrest yet and nobody hurt
  assert.deepEqual(back.agents.map(({ cash, unrest, hurt, ...a }) => a), raw.agents);
  assert.ok(back.agents.every((a) => a.cash === 0 && a.unrest === 0 && a.hurt === 0));
  assert.deepEqual(back.took, { n: 0, floor: 0, rank: 0, piles: {} });
});

test("a save with coins in the old safe and in a collector's bag: all in the bank on reload, once, however often", () => {
  const { w, h } = hired();
  w.coins = 20;
  w.piles.safe = 4;
  w.piles.desk = 3;
  h.cash = 9;
  const coins = total(w);
  let back = restore(JSON.stringify(w), LEVELS);
  assert.equal(back.coins, 33, "20 in hand, 4 from the safe and 9 from the bag");
  assert.equal(back.piles.safe, undefined, "the old safe is gone in the same snapshot");
  assert.equal(back.piles.desk, 3, "a pile that is still a pile stays where it is");
  assert.equal(collectors(back)[0].cash, 0, "the bag is empty in the same snapshot");
  assert.equal(total(back), coins);
  for (let i = 0; i < 3; i++) {
    back = restore(JSON.stringify(back), LEVELS);
    assert.equal(back.coins, 33, "a second reload adds nothing");
    assert.equal(total(back), coins);
    for (let k = 0; k < 30; k++) step(back, LEVELS, STILL);
    assert.equal(total(back), coins, "and playing on adds nothing");
  }
  // a bag, a pile or a count that cannot be read is nothing
  for (const bad of ["x", -3, null, 1e400, undefined]) {
    const odd = JSON.parse(JSON.stringify(w));
    odd.piles.safe = bad;
    for (const a of odd.agents) (a.cash = bad), (a.banked = bad);
    if (bad === undefined) for (const a of odd.agents) delete a.cash;
    const got = restore(JSON.stringify(odd), LEVELS);
    assert.ok(got.agents.every((a) => a.cash === 0), String(bad));
    assert.equal(collectors(got)[0].banked, 0, String(bad));
    assert.ok(got.agents.filter((a) => a.kind !== "collector").every((a) => a.banked === undefined), String(bad));
    assert.equal(got.coins, 20, String(bad));
    assert.equal(got.piles.safe, undefined, String(bad));
  }
});

test("the next jail pad: the money and the collector stay in this jail, less only the price", () => {
  // no money moves between jails (agreed with ludo)
  const { w } = hired();
  w.rank = 6;
  w.coins = 500;
  w.piles.desk = 4;
  const coins = total(w);
  go(w, pad(w, "next").at);
  until(w, () => w.bought.includes("next"), 5, "the next jail pad bought");
  wait(w, 2);
  assert.equal(w.level, 0, "she stays");
  assert.equal(collectors(w).length, 1, "the collector too");
  assert.equal(total(w), coins - pad(w, "next").cost, "every coin still here but what the pad took");
  const back = restore(JSON.stringify(w), LEVELS);
  assert.equal(total(back), total(w), "and the same across a reload");
});
