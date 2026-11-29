import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boostMult, DT, player, restore, route, step } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { inside } from "../src/engine/geom.ts";

// a save from before the gym: on 0.1.190 the yard north of the nurse was open floor, and the player could
// stand there when the game was put away. the gym is laid over that yard now, shut until it is bought.
// opened again, nobody may be sealed inside it: they come out somewhere open, with all they had
const FIXTURES = ["v0.1.155-maxed-pine-hill", "v0.1.155-maxed-desert-rock", "v0.1.21-save"];
const IN_GYM = { x: 860, y: 112 };
const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

/** the save as 0.1.190 would have written it, the player standing where the gym is now, with a resident
 * and a hired guard (and on a maxed jail the collector, carrying cash) standing there too */
function oldSave(name) {
  const raw = load(name);
  delete raw.nurse;
  Object.assign(raw.agents[0], { ...IN_GYM, path: [], trail: [] });
  const ids = [];
  const resident = raw.agents.find((a) => a.kind === "agent" && a.state === "home");
  if (resident) {
    Object.assign(resident, { x: IN_GYM.x + 12, y: IN_GYM.y + 8 });
    ids.push(resident.id);
  }
  const staff = { ...structuredClone(raw.agents[0]), id: raw.nextId++, kind: "escort", state: "idle", x: IN_GYM.x - 14, y: IN_GYM.y + 20, cash: 0 };
  raw.agents.push(staff);
  ids.push(staff.id);
  const collector = raw.agents.find((a) => a.kind === "collector");
  if (collector) {
    Object.assign(collector, { x: IN_GYM.x + 20, y: IN_GYM.y - 20 });
    ids.push(collector.id);
  }
  return { raw, ids };
}

for (const name of FIXTURES)
  test(`${name}: an old save standing where the gym now is opens with nobody shut in it, all they had kept`, () => {
    const { raw, ids } = oldSave(name);
    const w = restore(JSON.stringify(raw), LEVELS);
    assert.ok(w);
    const l = LEVELS[w.level], gym = l.rooms.find((r) => r.id === "gym").rect;
    assert.ok(!w.bought.includes("gym"), "the gym is still shut");
    for (const id of [1, ...ids]) {
      const a = w.agents.find((x) => x.id === id);
      assert.ok(!inside(a, gym, 10), `${a.kind} ${id} at ${a.x},${a.y} is out of the gym`);
    }
    assert.deepEqual({ x: player(w).x, y: player(w).y }, l.start, "the player at the start");
    // everything carried is kept, money most of all
    const total = (x) => x.coins + Object.values(x.piles).reduce((n, v) => n + v, 0) + x.floor.length + x.agents.reduce((n, a) => n + (a.cash ?? 0), 0);
    assert.equal(total(w), total(raw));
    assert.deepEqual(w.bought, raw.bought);
    assert.equal(w.agents.length, raw.agents.length, "nobody lost");
    for (const a of w.agents.filter((x) => x.kind === "agent")) {
      const was = raw.agents.find((x) => x.id === a.id);
      assert.deepEqual([a.house, a.slot, a.served, a.tags], [was.house, was.slot, was.served, was.tags]);
    }
    // and the player can walk to the gym's pad, as a thumb would
    const pad = l.pads.find((p) => p.id === "gym").at, p = player(w), path = route(w, l, p, pad);
    for (let i = 0; i < 60 / DT && path.length; i++) {
      while (path.length && Math.hypot(path[0].x - p.x, path[0].y - p.y) < 1) path.shift();
      if (!path.length) break;
      const t = path[0], d = Math.hypot(t.x - p.x, t.y - p.y), s = w.speed * boostMult(w, l) * DT;
      step(w, LEVELS, d < s ? { x: (t.x - p.x) / s, y: (t.y - p.y) / s } : { x: (t.x - p.x) / d, y: (t.y - p.y) / d });
    }
    assert.ok(Math.hypot(p.x - pad.x, p.y - pad.y) < 2, `the player reached the gym pad, stopped at ${p.x},${p.y}`);
  });

test("every saved body that was somewhere open stays exactly where it was", () => {
  for (const name of FIXTURES) {
    const raw = load(name), w = restore(JSON.stringify(raw), LEVELS);
    for (const a of w.agents) {
      const was = raw.agents.find((x) => x.id === a.id);
      assert.deepEqual([a.x, a.y], [was.x, was.y], `${name} ${a.kind} ${a.id}`);
    }
  }
});
