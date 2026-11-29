import { test } from "node:test";
import assert from "node:assert/strict";
import { LEVELS } from "../src/content/jail.ts";
import { create, isOpen, route } from "../src/engine/sim.ts";
import { collide, walls } from "../src/engine/geom.ts";

// walking a line of people to the nurse: no squeeze on the way. the widest body that can get from a
// place to the nurse's beds is measured over the real walls, and must be at least as wide as one that
// fits through an ordinary 60 door. from intake and from the cells, in both jails
const STEP = 2;

/** each point's room to the nearest wall or map edge, on a fine grid, then the best way's narrowest
 * room, doubled: the widest body that can walk from `from` to `to` */
function widest(size, ws, from, to) {
  const cols = Math.floor(size.w / STEP) + 1, rows = Math.floor(size.h / STEP) + 1, n = cols * rows;
  const room = new Float32Array(n);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = c * STEP, y = r * STEP;
      let best = Math.min(x, size.w - x, y, size.h - y);
      for (const w of ws) {
        const dx = Math.max(w.x - x, 0, x - (w.x + w.w)), dy = Math.max(w.y - y, 0, y - (w.y + w.h));
        best = Math.min(best, Math.hypot(dx, dy));
      }
      room[r * cols + c] = best;
    }
  // the roomiest points first, joined to their neighbours as they come: the room of the point that
  // first joins `from` to `to` is the narrowest place on the best way between them
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => room[b] - room[a]);
  const up = new Int32Array(n).fill(-1), on = new Uint8Array(n);
  const top = (i) => {
    while (up[i] >= 0 && up[up[i]] >= 0) up[i] = up[up[i]];
    return up[i] < 0 ? i : up[i];
  };
  const at = (p) => Math.round(p.y / STEP) * cols + Math.round(p.x / STEP);
  const a = at(from), b = at(to);
  for (const i of order) {
    on[i] = 1;
    const c = i % cols, r = (i - c) / cols;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc, rr = r + dr;
        if ((!dr && !dc) || cc < 0 || rr < 0 || cc >= cols || rr >= rows || !on[rr * cols + cc]) continue;
        const x = top(i), y = top(rr * cols + cc);
        if (x !== y) up[x] = y;
      }
    if (on[a] && on[b] && top(a) === top(b)) return room[i] * 2;
  }
  return 0;
}

/** the same measure through one ordinary 60 door in a wall, and nothing else */
const door60 = (() => {
  const l = { size: { w: 400, h: 400 }, rooms: [{ id: "r", look: "", rect: { x: 100, y: 100, w: 200, h: 200 }, doors: [{ side: "e", at: 70, width: 60 }] }] };
  return widest(l.size, walls(l, () => true, false), { x: 200, y: 200 }, { x: 370, y: 200 });
})();

const open = (i) => {
  const w = create(LEVELS, i, 3);
  w.bought = LEVELS[i].pads.map((p) => p.id);
  return w;
};
/** inside the nurse's office, between the beds where people are taken */
const nurse = (l) => {
  const z = l.stations.find((s) => s.id === "hospital").zone;
  return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
};
const intake = (l) => {
  const r = l.rooms.find((r) => r.id === "intake").rect;
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
};

test("an ordinary 60 door lets through a body 54 wide: 60 less the wall either side", () => {
  assert.equal(door60, 54);
});

for (const [i, l] of LEVELS.entries()) {
  const ws = walls(l, (r) => isOpen(open(i), r.locked), false);
  const size = { w: l.size.w, h: l.stations.find((s) => s.kind === "spawn").roadY - 20 };

  test(`${l.name}: from intake to the nurse, nowhere narrower than an ordinary door`, () => {
    const got = widest(size, ws, intake(l), nurse(l));
    assert.ok(got >= door60, `the narrowest place is ${got} wide, a 60 door is ${door60}`);
  });

  test(`${l.name}: from the cells to the nurse, wider than an ordinary door all the way`, () => {
    const cells = l.riot.at;
    const got = widest(size, ws, cells, nurse(l));
    assert.ok(got >= door60 + 16, `the narrowest place is ${got} wide, a 60 door is ${door60}`);
  });

  test(`${l.name}: the router takes a led line from the cells to the nurse without touching a wall`, () => {
    const w = open(i), from = { ...w.agents[0], x: l.riot.at.x, y: l.riot.at.y };
    let prev = from;
    for (const next of route(w, l, from, nurse(l))) {
      const k = Math.max(1, Math.ceil(Math.hypot(next.x - prev.x, next.y - prev.y)));
      for (let j = 0; j <= k; j++) {
        const p = { x: prev.x + ((next.x - prev.x) * j) / k, y: prev.y + ((next.y - prev.y) * j) / k }, was = { ...p };
        collide(p, 10, ws);
        assert.ok(Math.hypot(p.x - was.x, p.y - was.y) < 1e-6, JSON.stringify(was));
      }
      prev = next;
    }
  });
}
