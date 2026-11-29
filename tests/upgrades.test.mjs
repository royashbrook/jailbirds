import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boostMult, create, DT, goal, padVisible, player, restore, route, step, stationTier, RIDE_SPEED } from "../src/engine/sim.ts";
import { collide, walls } from "../src/engine/geom.ts";
import { LEVELS } from "../src/content/jail.ts";
import { decorPieces, gymPieces, GOLD, SKY, rubbleRooms } from "../src/view/scene.ts";
import { pegs } from "../src/skins/pegs.ts";

// more to buy for a jail with everything (#70: "i want there to be more upgrades to the jail because right now
// its kinda boring"): past level 8, a real thing in the jail at every step up to 60, at prices that matter
const STILL = { x: 0, y: 0 };
const pal = pegs.palette(false);
// id, pine hill price, level, where, label, after: desert rock is twice the price
const LATER = [
  ["collector2", 250, 9, { x: 420, y: 490 }, "another collector", "collector"],
  ["flowers", 300, 10, { x: 40, y: 292 }, "flower beds", undefined],
  ["bus2", 450, 12, { x: 220, y: 795 }, "faster bus", undefined],
  ["posters", 600, 14, { x: 40, y: 292 }, "cell posters", "flowers"],
  ["hoop", 800, 16, { x: 740, y: 135 }, "basketball hoop", "gymfast2"],
  ["lights", 1000, 18, { x: 240, y: 540 }, "canteen lights", "canteen3"],
  ["fountain", 1200, 20, { x: 918, y: 650 }, "fountain", undefined],
  ["ducks", 1450, 22, { x: 735, y: 560 }, "rubber ducks", "wash3"],
  ["teddies", 1700, 24, { x: 850, y: 560 }, "teddy bears", "carebeds"],
  ["goldkit", 2400, 28, { x: 740, y: 70 }, "gold gym kit", "gymkit"],
  ["bunting", 3000, 32, { x: 40, y: 292 }, "bunting flags", "posters"],
  ["bus3", 3900, 36, { x: 220, y: 795 }, "even faster bus", "bus2"],
  ["oven", 4800, 40, { x: 370, y: 490 }, "pizza oven", "kitchen3"],
  ["statue", 6900, 48, { x: 918, y: 760 }, "gold statue", undefined],
  ["balloon", 8100, 52, { x: 918, y: 560 }, "hot air balloon", undefined],
  ["rainbow", 10000, 60, { x: 740, y: 135 }, "rainbow", "hoop"],
];
const OLD_IDS = (l) => l.pads.filter((p) => !LATER.some(([id]) => id === p.id)).map((p) => p.id);

function go(w, to) {
  const l = LEVELS[w.level], p = player(w), path = route(w, l, p, to);
  for (let i = 0; i < 60 * 60; i++) {
    while (path.length && Math.hypot(path[0].x - p.x, path[0].y - p.y) < 1) path.shift();
    if (!path.length) return;
    const t = path[0], dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy), s = w.speed * boostMult(w, l) * DT;
    step(w, LEVELS, d < s ? { x: dx / s, y: dy / s } : { x: dx / d, y: dy / d });
    for (const r of walls(l, (r) => !r.locked || w.bought.includes(r.locked), false)) {
      const dxr = p.x - Math.max(r.x, Math.min(p.x, r.x + r.w)), dyr = p.y - Math.max(r.y, Math.min(p.y, r.y + r.h));
      assert.ok(Math.hypot(dxr, dyr) >= 10 - 1e-6, `into a wall on the way to ${to.x},${to.y}`);
    }
  }
  assert.fail(`never reached ${to.x},${to.y}`);
}
const quiet = (w) => Object.assign(w, { fightIn: 1e9, ride: { ...w.ride, t: 1e9 }, boost: { ...w.boost, t: 1e9 } });

test("the later pads, pinned in both jails: price, level, spot, label and what comes first", () => {
  for (const [n, l] of LEVELS.entries()) {
    for (const [id, price, rank, at, label, after] of LATER) {
      const p = l.pads.find((x) => x.id === id);
      assert.ok(p, `${l.id} ${id}`);
      assert.equal(p.cost, price * (n + 1), `${l.id} ${id}: desert rock twice pine hill`);
      assert.deepEqual([p.rank, p.at, p.label, p.after], [rank, at, label, after], `${l.id} ${id}`);
    }
    assert.deepEqual(l.pads.find((p) => p.id === "collector2").unlock, { helper: "collector" });
    // every decor names a real later pad, and every later pad but the collector and the buses puts something in the jail
    const looks = new Set(l.decor.map((d) => d.pad));
    for (const d of l.decor) assert.ok(LATER.some(([id]) => id === d.pad), d.pad);
    for (const [id] of LATER) if (!["collector2", "bus2", "bus3"].includes(id)) assert.ok(looks.has(id), id);
    const bus = l.stations.find((s) => s.kind === "spawn");
    assert.deepEqual(bus.tiers, [{ pad: "bus2", every: 2.5, speed: 240 }, { pad: "bus3", every: 1.5, speed: 300 }]);
  }
});

test("past level 8 there is always something next, up to 60, and something at every few levels", () => {
  for (const l of LEVELS) {
    const ranks = [...new Set(l.pads.map((p) => p.rank ?? 0))].sort((a, b) => a - b);
    assert.ok(ranks.at(-1) >= 60, "beyond the 48 she is at");
    const later = ranks.filter((r) => r > 8);
    assert.deepEqual(later, [9, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48, 52, 60]);
    for (let i = 1; i < later.length; i++) assert.ok(later[i] - later[i - 1] <= 8, `no long wait after level ${later[i - 1]}`);
    // with everything from before bought, at any level from 8 on, the goal card has a real pad to name
    for (let rank = 8; rank <= 70; rank++) {
      const w = create(LEVELS, LEVELS.indexOf(l), 3);
      w.rank = rank;
      w.bought = OLD_IDS(l);
      const g = goal(w, l);
      assert.ok(g, `level ${rank}: something next`);
    }
  }
});

test("prices that matter to a desert rock jail at level 48 with 15000: some now, not all, and more to come", () => {
  const raw = JSON.parse(readFileSync(new URL("./fixtures/r3-gym-nurse-desert-rock.json", import.meta.url), "utf8"));
  const w = restore(JSON.stringify(raw), LEVELS), l = LEVELS[w.level];
  assert.equal(l.id, "jail2");
  assert.ok(w.rank >= 48, `level ${w.rank}`);
  assert.ok(w.coins >= 15000 && w.coins < 17000, `${w.coins} in the bank`);
  const shown = l.pads.filter((p) => padVisible(w, p));
  const open = shown.filter((p) => (p.rank ?? 0) <= w.rank);
  assert.ok(open.length >= 5, "several on offer at once");
  assert.ok(open.some((p) => p.cost <= w.coins), "something she can buy now");
  const all = l.pads.filter((p) => LATER.some(([id]) => id === p.id) && (p.rank ?? 0) <= 48).reduce((n, p) => n + p.cost, 0);
  assert.equal(all, 57500);
  assert.ok(all > 3 * w.coins, "far from all of it at once");
  assert.ok(l.pads.some((p) => (p.rank ?? 0) > 48), "and more beyond her level");
  assert.equal(goal(w, l).kind, "pad");
});

test("in both jails every later pad is reached, walls and all, bought, and its thing drawn where it is", () => {
  for (const n of [0, 1]) {
    const w = quiet(create(LEVELS, n, 5)), l = LEVELS[n];
    w.bought = OLD_IDS(l).filter((id) => id !== "next");
    w.rank = 60;
    w.coins = l.pads.filter((p) => LATER.some(([id]) => id === p.id)).reduce((s, p) => s + p.cost, 0);
    for (const [id] of LATER) {
      const p = l.pads.find((x) => x.id === id);
      assert.ok(padVisible(w, p), `${id} on offer`);
      const before = decorPieces(l, w, pal).length + decorPieces(l, w, pal, true).length;
      go(w, p.at);
      for (let i = 0; i < 400 && !w.bought.includes(id); i++) step(w, LEVELS, STILL);
      assert.ok(w.bought.includes(id), `${id} bought`);
      // the gold kit is the gym's own kit, drawn gold: tested on its own below
      const d = l.decor.find((x) => x.pad === id && x.look !== "goldkit");
      if (d) {
        assert.ok(decorPieces(l, w, pal).length + decorPieces(l, w, pal, true).length > before, `${id}: something new drawn`);
        assert.ok(decorPieces({ ...l, decor: [d] }, w, pal, SKY.has(d.look)).length > 0, `${id} drawn`);
      }
      if (id === "collector2") assert.equal(w.agents.filter((a) => a.kind === "collector").length, 1, "another collector, hired");
    }
    assert.equal(w.coins, 0, "every coin went on them");
    assert.ok(rubbleRooms(l, w).every((r) => r.id !== "gym"));
  }
});

test("the gold gym kit turns the gym's metal gold, and only once bought", () => {
  const l = LEVELS[0], w = create(LEVELS, 0, 3);
  w.bought = ["gym", "gymkit"];
  const gym = l.stations.find((s) => s.id === "gym"), open = (id) => !id || w.bought.includes(id);
  assert.ok(!gymPieces(l, gym, open, new Set(), pal).some((p) => p.colour === GOLD));
  assert.ok(gymPieces(l, gym, open, new Set(), pal, true).some((p) => p.colour === GOLD));
});

test("later pads stand apart: no two standing areas on offer at once meet, and none sits on another pad's spot unless it comes after it", () => {
  for (const l of LEVELS) {
    for (const [id] of LATER) {
      const p = l.pads.find((x) => x.id === id);
      for (const q of l.pads) {
        if (q === p) continue;
        const d = Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y);
        // two standing areas (24 round each) that do not meet
        if (d >= 48) continue;
        // the same spot: one waits for the other, so only one shows at a time
        const chained = (a, b) => {
          for (let x = a; x; x = l.pads.find((z) => z.id === x.after)) if (x.after === b.id) return true;
          return false;
        };
        assert.ok(d < 1 && (chained(p, q) || chained(q, p)), `${id} and ${q.id} overlap`);
      }
    }
  }
});

test("a faster bus drives quicker and comes back sooner; without one the bus is just as it was", () => {
  const rides = (bought) => {
    const w = create(LEVELS, 0, 9);
    Object.assign(w, { fightIn: 1e9, boost: { ...w.boost, t: 1e9 } });
    w.bought = bought;
    // the queue never fills: everyone who gets off is moved on as soon as they arrive
    let arrived = 0, steps = 0;
    for (; steps < 60 * 60; steps++) {
      step(w, LEVELS, STILL);
      const off = w.agents.filter((a) => a.kind === "agent");
      arrived += off.length;
      w.agents = w.agents.filter((a) => a.kind !== "agent");
    }
    return arrived;
  };
  const plain = rides([]), fast = rides(["bus2"]), fastest = rides(["bus2", "bus3"]);
  assert.ok(fast > plain && fastest > fast, `${plain} < ${fast} < ${fastest} off the bus in a minute`);
  const l = LEVELS[0], bus = l.stations.find((s) => s.kind === "spawn"), w = create(LEVELS, 0, 1);
  assert.equal(stationTier(w, bus), undefined);
  assert.equal(RIDE_SPEED, 180);
  // the same as before it: the plain bus every gap of 4s at 180
  assert.equal(bus.gap, 4);
});

test("an old maxed save opens with the later pads on offer, nothing given, nothing charged", () => {
  for (const name of ["v0.1.155-maxed-pine-hill", "v0.1.155-maxed-desert-rock", "r3-gym-nurse-desert-rock"]) {
    const raw = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
    const w = restore(JSON.stringify(raw), LEVELS), l = LEVELS[w.level];
    for (const [id] of LATER) assert.ok(!w.bought.includes(id), `${name}: ${id} not given`);
    assert.ok(l.pads.some((p) => padVisible(w, p) && LATER.some(([id]) => id === p.id)), `${name}: something new on offer`);
    assert.deepEqual(w.paid, raw.paid);
  }
});
