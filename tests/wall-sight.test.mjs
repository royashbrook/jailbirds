import { test } from "node:test";
import assert from "node:assert/strict";
import { create } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { pegs } from "../src/skins/pegs.ts";
import { DEFAULT_CAMERA } from "../src/view/camera.ts";
import { seesFloor, sightWalls } from "../src/view/scene.ts";

// what the walls hide from the camera, worked out the way the walls are drawn: the low ones always, the tall
// ones only while they are not cut away
const L = LEVELS[0], walls = sightWalls(L, create(LEVELS, 0, 1), pegs.palette(false));
/** the eye over a warden at x, y, `dist` back from him */
function eyeOver(x, y, { tilt, turn } = DEFAULT_CAMERA, dist = 500) {
  const p = (tilt * Math.PI) / 180, t = (turn * Math.PI) / 180, back = Math.cos(p) * dist;
  return { eye: { x: x + Math.sin(t) * back, y: Math.sin(p) * dist, z: y + Math.cos(t) * back }, focus: { x, y }, tilt };
}
const sees = (from, x, y) => seesFloor(walls, from.eye, from.focus, from.tilt, x, y);

test("the open floor is in sight, and the floor right behind a low wall is not", () => {
  const start = eyeOver(L.start.x, L.start.y);
  assert.ok(sees(start, L.start.x, L.start.y));
  assert.ok(sees(start, 320, 655));
  // the intake's south wall, 17 tall, hides the floor just north of it and no more
  const yard = eyeOver(200, 700);
  assert.ok(!sees(yard, 60, 750));
  assert.ok(sees(yard, 60, 715));
});

test("a tall wall between the warden and a pad hides it; walk round it and the wall is cut away", () => {
  // from the hall south of the canteen its far wall stands tall in front of the corridor behind it
  assert.ok(!sees(eyeOver(150, 420), 150, 285));
  // from the corridor itself the same wall is drawn low
  assert.ok(sees(eyeOver(150, 285), 150, 282));
  // and under 30 degrees no wall is drawn tall: the cells' doorway, seen from the kitchen, shows over its low wall
  const behind = (tilt) => sees(eyeOver(360, 420, { tilt, turn: 0 }), 360, 255);
  assert.deepEqual([behind(29), behind(31)], [true, false]);
  // turned right round, that wall is the near side: cut away, so what is in front of it shows
  assert.ok(sees(eyeOver(150, 420, { tilt: 35, turn: 180 }), 150, 345));
});
