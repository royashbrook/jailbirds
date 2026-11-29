import { test } from "node:test";
import assert from "node:assert/strict";
import { bedside, CARE_RATE, create, cureOf, DT, NURSE_SPEED, nurseAt, player, restore, step, TREAT, TREAT_LEFT } from "../src/engine/sim.ts";
import { LEVELS, WORDS } from "../src/content/jail.ts";
import { actionOf, nurseDoing, restIn } from "../src/view/view.ts";
import { pegs } from "../src/skins/pegs.ts";
import { CARE_BED_SHAPE } from "../src/view/scene.ts";

// the nurse's office (#70: "i dont want them to just LAY THERE i want there to be shots and stuff"): the
// nurse walks to each bed and treats whoever is in it, a shot for a cold, medicine for a tummy ache, a
// bandage for a stubbed toe, an ice pack for a bump. they sit up, get better and walk out. no health bar
const STILL = { x: 0, y: 0 };
const L = LEVELS[0];
const care = L.stations.find((s) => s.id === "hospital");
const HOMES = [["c0", 0], ["c0", 1], ["c1", 0], ["c1", 1]];
const until = (w, done, seconds, what, each = () => {}) => {
  for (let i = 0; i < seconds / DT; i++) {
    if (done()) return;
    step(w, LEVELS, STILL);
    each();
  }
  assert.fail(`waited ${seconds}s for ${what}`);
};
/** a quiet jail with the office open, and someone already lying in each of the first `n` care beds */
function ward({ level = 0, kinds = ["cold"], hurt = 20, bought = ["hospital", "carebeds"] } = {}) {
  const l = LEVELS[level], w = create(LEVELS, level, 4);
  Object.assign(w, { rank: 6, fightIn: 1e9, sickIn: 1e9 });
  w.ride = { state: "away", x: -100, t: 1e9 };
  w.boost.t = 1e9;
  w.bought.push(...bought);
  const st = l.stations.find((s) => s.id === "hospital");
  const out = kinds.map((sick, i) => {
    const [house, slot] = HOMES[i], seat = st.seats[i].at;
    const a = {
      id: w.nextId++, kind: "agent", x: seat.x, y: seat.y, face: 1, moving: false, walk: 0, look: 0, tags: ["uniform"], state: "use", leader: -1,
      house, slot, station: "hospital", seat: i, needs: Object.fromEntries(l.needs.map((n) => [n.id, 1])), unrest: 0, served: 0, hurt, rest: 0,
      t: 0, carry: 0, cash: 0, path: [], trail: [],
    };
    if (sick) a.sick = sick;
    w.agents.push(a);
    return a;
  });
  Object.assign(player(w), { x: 330, y: 540 });
  return { w, l, out };
}
const near = (a, b, r = 0.5) => Math.hypot(a.x - b.x, a.y - b.y) <= r;

test("what she treats with: a shot for a cold, medicine for a tummy ache, a bandage for a toe, an ice pack for a bump", () => {
  for (const l of LEVELS) {
    const as = (sick) => ({ sick });
    assert.equal(cureOf(l, as("cold")), "shot");
    assert.equal(cureOf(l, as("tummy")), "medicine");
    assert.equal(cureOf(l, as("toe")), "bandage");
    assert.equal(cureOf(l, {}), "ice", "a bump from a riot");
    for (const tool of ["shot", "medicine", "bandage", "ice"]) assert.ok(WORDS.cure[tool], `something to say for ${tool}`);
  }
});

test("the nurse walks from her spot to the bed, treats the one in it for a moment, and walks back", () => {
  for (const level of [0, 1]) {
    const { w, l, out: [a] } = ward({ level });
    const home = l.stations.find((s) => s.id === "hospital").keeper, spot = bedside(l, a);
    assert.deepEqual(nurseAt(w, l), home, "at her spot to start");
    assert.ok(Math.hypot(spot.x - home.x, spot.y - home.y) > 40, "the bed is a walk away");
    let last = { ...w.nurse }, most = 0;
    until(w, () => near(w.nurse, spot), 5, "the nurse at the bedside", () => {
      most = Math.max(most, Math.hypot(w.nurse.x - last.x, w.nurse.y - last.y));
      last = { ...w.nurse };
      assert.equal(a.state, "use", "still in bed");
    });
    assert.ok(most <= NURSE_SPEED * DT + 1e-9, "she walks, she never jumps");
    assert.equal(w.nurse.patient, a.id);
    assert.equal(a.treat, undefined, "not treated the moment she gets there");
    const did = nurseDoing(w, l);
    assert.deepEqual([did.walking, did.tool], [false, "shot"]);
    until(w, () => a.treat !== undefined, TREAT + 0.1, "treated");
    assert.equal(w.nurse.patient, -1);
    until(w, () => near(w.nurse, home), 5, "the nurse back at her spot");
    // and they get better on the care rate, then walk out to the bed they kept
    until(w, () => a.state !== "use", 20 / CARE_RATE, "well and out of bed");
    assert.equal(a.state, "back");
    assert.equal(a.hurt, 0);
    assert.equal(a.sick, undefined);
    assert.equal(a.treat, undefined);
  }
});

test("nobody walks out of a care bed before the nurse has seen them, however little is left", () => {
  const { w, l, out: [a, b] } = ward({ kinds: ["toe", "tummy"], hurt: 0.4 });
  // she is busy with the first; the second, nearly well, waits for her and is not let go
  until(w, () => w.nurse.patient === a.id && near(w.nurse, bedside(l, a)), 5, "the nurse with the first");
  for (let i = 0; i < 0.5 / DT; i++) {
    step(w, LEVELS, STILL);
    assert.equal(b.state, "use");
    assert.ok(b.hurt >= Math.min(0.4, TREAT_LEFT) - 1e-9, `kept until she comes, ${b.hurt}`);
  }
  until(w, () => b.treat !== undefined, 5, "the second treated in turn");
  until(w, () => b.state !== "use", 1, "and out");
  assert.equal(a.state === "use" ? 0 : 1, 1, "the first long gone");
});

test("four beds full: she sees each in turn, lowest first, each once, and all four go home well", () => {
  for (const level of [0, 1]) {
    const { w, out } = ward({ level, kinds: ["cold", "tummy", "toe", ""] });
    const order = [];
    until(w, () => out.every((a) => a.state !== "use"), 30, "everyone well", () => {
      for (const a of out) if (a.treat !== undefined && !order.includes(a.id)) order.push(a.id);
    });
    assert.deepEqual(order, out.map((a) => a.id));
    assert.ok(out.every((a) => a.hurt === 0 && !a.sick));
  }
});

test("she sees whoever has lain there longest first, not the lowest id", () => {
  // a higher id already in bed, then a lower id lies down a moment later: the one waiting goes first
  const { w, out: [low, high] } = ward({ kinds: ["cold", "toe"] });
  const bed = { seat: low.seat, x: low.x, y: low.y };
  Object.assign(low, { state: "home", station: "", seat: -1 });
  for (let i = 0; i < 0.5 / DT; i++) step(w, LEVELS, STILL);
  assert.equal(high.treat, undefined, "not seen yet");
  // she is back at her spot, free, the moment the lower id lies down
  w.nurse = { x: care.keeper.x, y: care.keeper.y, patient: -1, t: 0 };
  Object.assign(low, { state: "use", station: "hospital", ...bed, t: 0, path: [] });
  step(w, LEVELS, STILL);
  assert.equal(w.nurse.patient, high.id, "the one who has waited longer");
  assert.ok(low.id < high.id);
});

test("lying down until she has seen them, sat up in bed after, on the sheet, until they walk out", () => {
  const { w, l, out: [a] } = ward();
  assert.equal(actionOf(w, l, a), "sleep");
  until(w, () => a.treat !== undefined, 6, "treated");
  assert.equal(actionOf(w, l, a), "sit");
  const at = restIn(l, a, "sit"), seat = care.seats[a.seat].at;
  assert.equal(at.x, seat.x);
  assert.ok(at.z > seat.y - CARE_BED_SHAPE.half && at.z < seat.y + CARE_BED_SHAPE.half, "on the bed");
  assert.ok(at.up > 0 && at.up < CARE_BED_SHAPE.sheetTop, "on the sheet, not in it or floating");
});

test("the nurse holds out what she treats with in the parts set aside, and nothing scary", () => {
  for (const hold of ["shot", "medicine", "bandage", "ice"]) {
    const counts = {}, colours = new Set();
    pegs.model.pose({ kind: "nurse", action: "treat", walk: 0, t: 0.7, look: 0, uniform: false, carry: 0, mood: "ok", hold },
      (part, ...rest) => {
        counts[part] = (counts[part] ?? 0) + 1;
        colours.add(rest.at(-1));
      });
    for (const [part, n] of Object.entries(counts)) assert.ok(n <= pegs.model.perCharacter[part], `${hold}: ${n} ${part}`);
    const plain = {};
    pegs.model.pose({ kind: "nurse", action: "stand", walk: 0, t: 0.7, look: 0, uniform: false, carry: 0, mood: "ok" }, (part) => (plain[part] = (plain[part] ?? 0) + 1));
    const more = Object.keys(counts).reduce((n, k) => n + counts[k] - (plain[k] ?? 0), 0);
    assert.ok(more >= 1, `${hold}: something in her hand`);
  }
});

test("a save keeps who has been treated and where the nurse is; an old save has her at her spot and nobody treated", () => {
  const { w, l, out: [a] } = ward();
  until(w, () => a.treat !== undefined, 6, "treated");
  step(w, LEVELS, STILL);
  const back = restore(JSON.stringify(w), LEVELS);
  const b = back.agents.find((x) => x.id === a.id);
  assert.ok(b.treat > 0, "still treated");
  assert.deepEqual([back.nurse.x, back.nurse.y], [w.nurse.x, w.nurse.y]);
  // from before she walked: no nurse in the save, nobody treated. she is at her spot and sees them anew
  const raw = JSON.parse(JSON.stringify(w));
  delete raw.nurse;
  for (const x of raw.agents) delete x.treat;
  const old = restore(JSON.stringify(raw), LEVELS);
  const keeper = l.stations.find((s) => s.id === "hospital").keeper;
  assert.deepEqual(old.nurse, { x: keeper.x, y: keeper.y, patient: -1, t: 0 });
  const c = old.agents.find((x) => x.id === a.id);
  assert.equal(c.treat, undefined);
  until(old, () => c.treat !== undefined, 6, "seen again after the reload");
  until(old, () => c.state !== "use", 20, "and home");
  // junk where the nurse is, or anywhere outside her office: back at her spot. inside it, she stays
  assert.deepEqual(restore(JSON.stringify({ ...raw, nurse: { x: "x", y: 9e9 } }), LEVELS).nurse.x, keeper.x);
  for (const at of [{ x: 100, y: 100 }, { x: 700, y: 410 }, { x: 850, y: 300 }])
    assert.deepEqual(restore(JSON.stringify({ ...raw, nurse: { ...at, patient: -1, t: 0 } }), LEVELS).nurse, { x: keeper.x, y: keeper.y, patient: -1, t: 0 }, JSON.stringify(at));
  assert.deepEqual(restore(JSON.stringify({ ...raw, nurse: { x: 820, y: 420, patient: -1, t: 0 } }), LEVELS).nurse, { x: 820, y: 420, patient: -1, t: 0 });
  // treated only means anything in a care bed
  const odd = JSON.parse(JSON.stringify(w));
  Object.assign(odd.agents.find((x) => x.id === a.id), { state: "home", station: "", seat: -1, treat: 3 });
  assert.equal(restore(JSON.stringify(odd), LEVELS).agents.find((x) => x.id === a.id).treat, undefined);
});
