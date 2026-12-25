import { test } from "node:test";
import assert from "node:assert/strict";
import { create, isOpen, step } from "../src/engine/sim.ts";
import { doorMid, walls } from "../src/engine/geom.ts";
import { LEVELS } from "../src/content/jail.ts";

// the warden against walls: pushed at one at an angle he slides along it, and round the edge of a door. he is
// never in a wall, and stops only where every way the push could take him is shut: square on to a wall, or in
// the corner of a room. swept from beside every wall, corner and door of both jails, new and with everything
// bought, on foot and on the fastest ride
const BODY = 10, MARGIN = 0.01;

function quiet(level, bought, ride) {
  const w = create(LEVELS, level, 3);
  w.bought = bought;
  w.ride.t = w.fightIn = w.sickIn = w.boost.t = 1e9;
  if (ride) Object.assign(w, { speed: 145, boosted: 1e9, mountKind: "unicorn" });
  return w;
}
const gapTo = (ws) => (p) => {
  let best = Infinity;
  for (const r of ws) best = Math.min(best, Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.y - p.y, 0, p.y - r.y - r.h)));
  return best;
};
/** he stands at `from` and is pushed one way for this many steps. gives where he ends up and the least room he had */
function push(w, from, dir, steps, gap) {
  const p = w.agents[0];
  p.x = from.x;
  p.y = from.y;
  let least = Infinity;
  for (let i = 0; i < steps; i++) {
    step(w, LEVELS, dir);
    least = Math.min(least, gap(p));
  }
  return { x: p.x, y: p.y, least };
}
const dirs = (every, from = 0) => Array.from({ length: 360 / every }, (_, i) => {
  const a = ((from + i * every) * Math.PI) / 180;
  return { x: Math.cos(a), y: Math.sin(a) };
});

for (let level = 0; level < LEVELS.length; level++)
  for (const [what, bought, ride] of [["new", [], false], ["everything bought", LEVELS[level].pads.map((p) => p.id), true]])
    test(`${LEVELS[level].name}, ${what}: pushed at any wall the warden slides on, never into it and never stopped short`, () => {
      const l = LEVELS[level], w = quiet(level, bought, ride);
      const gap = gapTo(walls(l, (r) => isOpen(w, r.locked), false));
      const maxY = l.stations.find((s) => s.kind === "spawn").roadY - 30;
      // beside a wall: from touching it to a few units off
      const spots = [];
      for (let x = BODY; x <= l.size.w - BODY; x += 19) for (let y = BODY; y <= maxY; y += 17) {
        const g = gap({ x, y });
        if (g >= BODY && g < BODY + 6) spots.push({ x, y });
      }
      assert.ok(spots.length > 150, `${spots.length} spots`);
      // the edge of the map stops him too, and the slot between it and a wall is narrower than he is: no way on there
      const edge = (p) => p.x < BODY + 1 || p.y < BODY + 1 || p.x > l.size.w - BODY - 1 || p.y > maxY - 1;
      // every wall runs along an axis: none of these pushes is square on to one, so each has a way to slide
      const ways = dirs(15, 7.5), tries = dirs(6);
      const pace = (w.speed * (ride ? l.boost.kinds.unicorn.mult : 1)) / 60, near = pace * 5;
      let stops = 0;
      for (const from of spots) for (const dir of ways) {
        const to = push(w, from, dir, 30, gap);
        const how = `from ${from.x},${from.y} pushed ${dir.x.toFixed(2)},${dir.y.toFixed(2)}`;
        assert.ok(to.least >= BODY - MARGIN, `${how}: in a wall, ${to.least.toFixed(2)} of room`);
        // still going, by a tenth of his pace or more
        const on = push(w, to, dir, 5, gap);
        if (Math.hypot(on.x - to.x, on.y - to.y) > near / 10 || edge(to)) continue;
        // or slow on the way round a wall's end: another second of the same push gets him going
        const next = push(w, on, dir, 60, gap);
        if (Math.hypot(next.x - on.x, next.y - on.y) > 1) continue;
        stops++;
        // stopped: then a short walk of 8 units any way at all gets him no further the way he is pushed
        const best = Math.max(...tries.map((d) => {
          const t = push(w, next, d, Math.round(8 / pace), gap);
          return (t.x - next.x) * dir.x + (t.y - next.y) * dir.y;
        }));
        assert.ok(best < 2, `${how}: stopped at ${next.x.toFixed(1)},${next.y.toFixed(1)} with a way on (${best.toFixed(2)})`);
      }
      assert.ok(stops > 0, "some of the pushes ended in a corner of a room, where there is no way on");
    });

test("a push into a wall beside a door slides him along it, round the door's edge and through", () => {
  for (let level = 0; level < LEVELS.length; level++) {
    const l = LEVELS[level], w = quiet(level, l.pads.map((p) => p.id), false);
    const gap = gapTo(walls(l, (r) => isOpen(w, r.locked), false));
    let doors = 0;
    for (const room of l.rooms) for (const d of room.doors) for (const side of [-1, 1]) for (const way of [-1, 1]) {
      // up against the wall 15 past the door's edge, on either side of the wall, pushed at it and a little toward the door
      const { mid, out } = doorMid(room, d), along = { x: -out.y, y: out.x };
      const off = side * (d.width / 2 + 15), from = { x: mid.x + along.x * off - out.x * way * 14, y: mid.y + along.y * off - out.y * way * 14 };
      // (a few doors are too near another wall to stand there)
      if (gap(from) < BODY) continue;
      const a = (50 * Math.PI) / 180, dir = { x: out.x * way * Math.cos(a) - along.x * side * Math.sin(a), y: out.y * way * Math.cos(a) - along.y * side * Math.sin(a) };
      let through = false;
      const p = w.agents[0];
      Object.assign(p, from);
      for (let i = 0; i < 120 && !through; i++) {
        step(w, LEVELS, dir);
        through = ((p.x - mid.x) * out.x + (p.y - mid.y) * out.y) * way > 4;
      }
      assert.ok(through, `${l.id} ${room.id} ${d.side} door, from ${from.x},${from.y}: stopped at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      doors++;
    }
    assert.ok(doors > 40, `${doors} ways through a door`);
  }
});

test("in the open he goes straight the way he is pushed, at his full speed", () => {
  const w = quiet(0, [], false);
  for (const dir of dirs(15)) {
    const to = push(w, { x: 300, y: 640 }, dir, 12, () => Infinity);
    const far = (12 * w.speed) / 60;
    assert.ok(Math.hypot(to.x - 300 - dir.x * far, to.y - 640 - dir.y * far) < 1e-6, `${dir.x},${dir.y}`);
  }
});
