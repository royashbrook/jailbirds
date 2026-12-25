import { test } from "node:test";
import assert from "node:assert/strict";
import { create } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { pegs } from "../src/skins/pegs.ts";
import { DEFAULT_CAMERA } from "../src/view/camera.ts";
import { DESK_H, standHere } from "../src/view/scene.ts";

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
