import { test } from "node:test";
import assert from "node:assert/strict";
import { create, isOpen } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { pegs } from "../src/skins/pegs.ts";
import { doorMid } from "../src/engine/geom.ts";
import { DEFAULT_CAMERA } from "../src/view/camera.ts";
import { DESK_H, doorMarks, standHere } from "../src/view/scene.ts";

// marks painted on the floor that say something without a word
const reach = (p) => ({ x: p.sx * (p.shape === "box" ? 0.5 : 1), z: p.sz * (p.shape === "box" ? 0.5 : 1) });
/** flat: over every floor and under the price pads, so it is seen and nobody trips on it */
const painted = (p) => p.y + p.sy / 2 > 1.4 && p.y + p.sy / 2 < 1.8;
/** how far apart two colours are, by their brightness (wcag) */
function contrast(a, b) {
  const lum = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** how far apart two colours look, hue and all (cielab, plain distance): about 2 is just seen, 100 is black from
 * white. brightness alone says little of yellow on cream */
function apart(a, b) {
  const lab = (c) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl), z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.089);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

for (const dark of [false, true])
  test(`the spot behind the intake desk is two footprints, toes to the desk, in the ${dark ? "dark" : "light"} palette`, () => {
    const pal = pegs.palette(dark);
    for (const l of LEVELS) {
      const desk = l.stations.find((s) => s.kind === "checkin");
      const pieces = standHere(desk, pal);
      const feet = pieces.filter((p) => p.colour === pal.feet && Math.abs(p.x - desk.at.x) > 1);
      // a sole, a heel and the narrow of the shoe between them each side, the same left and right, apart from each other
      assert.equal(feet.length, 6);
      const left = feet.filter((p) => p.x < desk.at.x), right = feet.filter((p) => p.x > desk.at.x);
      assert.equal(left.length, 3);
      const mirror = (p) => [(p.x - desk.at.x) * -1, p.z, p.sx, p.sz];
      assert.deepEqual(left.map(mirror), right.map((p) => [p.x - desk.at.x, p.z, p.sx, p.sz]));
      for (const p of feet) assert.ok(Math.abs(p.x - desk.at.x) > reach(p).x, "the feet do not touch");
      // the wide end, the toes, is nearer the desk than the heel
      const toDesk = Math.sign(desk.prop.y + desk.prop.h / 2 - desk.at.y);
      const [sole, heel] = right.filter((p) => p.shape === "cyl").sort((a, b) => b.sx - a.sx), arch = right.find((p) => p.shape === "box");
      assert.ok((sole.z - heel.z) * toDesk > 0);
      // one shoe, not two blobs: the narrow part runs into both, and is narrower than either
      for (const p of [sole, heel]) assert.ok(Math.abs(p.z - arch.z) < reach(p).z + reach(arch).z && reach(arch).x < reach(p).x);
      // on their mat, and the mat clear of the desk and of the wall behind
      const mat = pieces.find((p) => p.colour === pal.spot), rim = pieces.reduce((a, b) => (reach(b).z > reach(a).z ? b : a));
      for (const p of feet) assert.ok(((Math.abs(p.x - mat.x) + reach(p).x) / mat.sx) ** 2 + (Math.abs(p.z - mat.z) / mat.sz) ** 2 < 1);
      assert.ok(rim.z + reach(rim).z < desk.prop.y);
      // at the opening view the desk in front hides the floor just behind it: the whole of both feet shows over it
      const tilt = (DEFAULT_CAMERA.tilt * Math.PI) / 180, turn = (DEFAULT_CAMERA.turn * Math.PI) / 180;
      const hidden = desk.prop.y - (DESK_H / Math.tan(tilt)) * Math.cos(turn);
      for (const p of feet) assert.ok(p.z + reach(p).z < hidden, `a foot reaches ${p.z + reach(p).z}, the desk hides from ${hidden.toFixed(1)}`);
      // each foot is as big as a shoe seen from across the room, and stands out from its mat
      assert.ok((reach(sole).x * 2 >= 6 && Math.abs(sole.z - heel.z) + reach(sole).z + reach(heel).z >= 14), "big enough at the opening zoom");
      assert.ok(contrast(pal.feet, pal.spot) >= 3, `${contrast(pal.feet, pal.spot).toFixed(1)} to 1`);
      assert.ok(pieces.every(painted), JSON.stringify(pieces.map((p) => p.y + p.sy / 2)));
      // whoever stands anywhere on the mark is standing where the desk checks people in
      for (let a = 0; a < Math.PI * 2; a += 0.1)
        assert.ok(Math.hypot(rim.x + Math.cos(a) * reach(rim).x - desk.at.x, rim.z + Math.sin(a) * reach(rim).z - desk.at.y) <= desk.r);
    }
  });

test("every open doorway has stripes on the floor through it, the way he walks; a shut one has none", () => {
  for (let level = 0; level < LEVELS.length; level++) for (const dark of [false, true]) {
    const l = LEVELS[level], pal = pegs.palette(dark), w = create(LEVELS, level, 3);
    for (const bought of [[], ["cell3"], l.pads.map((p) => p.id)]) {
      w.bought = bought;
      const before = JSON.stringify({ l, w, pal });
      const marks = doorMarks(l, w, pal);
      let mine = 0;
      for (const room of l.rooms) for (const d of room.doors) {
        const { mid, out } = doorMid(room, d);
        // along the wall and through it, from the middle of the gap
        const here = marks.map((p) => ({ p, along: (p.x - mid.x) * -out.y + (p.z - mid.y) * out.x, through: (p.x - mid.x) * out.x + (p.z - mid.y) * out.y, r: reach(p) }))
          .filter((m) => Math.abs(m.along) < d.width / 2 && Math.abs(m.through) < 12);
        const where = `${l.id} ${room.id} ${d.side} door, ${bought.length} bought`;
        if (!isOpen(w, room.locked)) {
          assert.equal(here.length, 0, `${where}: shut, no way through`);
          continue;
        }
        mine += here.length;
        assert.ok(here.length >= 3, `${where}: ${here.length} stripes`);
        const half = (m, a) => (a ? m.r.x : m.r.z);
        for (const m of here) {
          const across = half(m, out.x === 0), deep = half(m, out.x !== 0);
          assert.ok(Math.abs(m.along) + across <= d.width / 2, `${where}: inside the gap`);
          assert.ok(deep - Math.abs(m.through) > 3 + 4, `${where}: on the floor on both sides of the wall`);
          assert.ok(deep > across, `${where}: long the way he walks`);
          assert.ok(painted(m.p), where);
        }
        // from one side of the gap to the other, evenly
        const at = here.map((m) => m.along).sort((a, b) => a - b);
        assert.ok(Math.abs(at[0] + at.at(-1)) < 1e-9 && at.at(-1) - at[0] > d.width / 2 - 1, `${where}: across the whole gap`);
      }
      assert.equal(mine, marks.length, "no stripe anywhere but in a door");
      // told apart from any floor they can lie on, the hall's or a room's, and from a price tag's pad
      for (const p of marks)
        for (const under of [pal.hall, ...Object.values(pal.floors), pal.pad, pal.padLocked])
          assert.ok(apart(p.colour, under) >= 30, `${p.colour} on ${under}: ${apart(p.colour, under).toFixed(0)} apart`);
      assert.equal(JSON.stringify({ l, w, pal }), before);
    }
  }
});
