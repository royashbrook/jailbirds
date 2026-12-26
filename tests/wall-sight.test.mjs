import { test } from "node:test";
import assert from "node:assert/strict";
import { create } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { pegs } from "../src/skins/pegs.ts";
import { DEFAULT_CAMERA } from "../src/view/camera.ts";
import { aimCut, seesFloor, sightWalls, upperWallBatch, upperWallPieces, wallCut } from "../src/view/scene.ts";

// what the walls hide from the camera, worked out the way the walls are drawn: the low ones always, the tall
// ones only while they are not cut away
const L = LEVELS[0], W = create(LEVELS, 0, 1), PAL = pegs.palette(false), walls = sightWalls(L, W, PAL);
/** the eye over a warden at x, y, `dist` back from him, and the cut the view sets for that frame */
function eyeOver(x, y, { tilt, turn } = DEFAULT_CAMERA, dist = 500) {
  const p = (tilt * Math.PI) / 180, t = (turn * Math.PI) / 180, back = Math.cos(p) * dist, cut = wallCut();
  aimCut(cut, x, y, tilt);
  return { eye: { x: x + Math.sin(t) * back, y: Math.sin(p) * dist, z: y + Math.cos(t) * back }, cut };
}
const sees = (from, x, y) => seesFloor(walls, from.eye, from.cut, x, y);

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
  // turned right round, that wall is the near side: cut away, so what is in front of it shows
  assert.ok(sees(eyeOver(150, 420, { tilt: 35, turn: 180 }), 150, 345));
});

test("at 29, 30 and 31 degrees the tall walls hide what is behind them just when they are drawn: one answer for both", () => {
  const cut = wallCut(), shader = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <clipping_planes_fragment>" };
  upperWallBatch(upperWallPieces(L, W, PAL), cut).material.onBeforeCompile(shader);
  // the shader reads the very values the check reads, and works nothing out about the tilt for itself
  assert.equal(shader.uniforms.wallsTall, cut.wallsTall);
  assert.equal(shader.uniforms.wallFocus, cut.wallFocus);
  assert.match(shader.vertexShader, /uniform float wallsTall;/);
  assert.match(shader.vertexShader, /vWallCut = [^;]*wallsTall/);
  assert.doesNotMatch(shader.vertexShader, /viewMatrix/);
  // the cells' doorway, seen from the kitchen, shows over its low wall and not over the tall one
  const at = [29, 30, 31].map((tilt) => {
    aimCut(cut, 360, 420, tilt);
    return { drawn: shader.uniforms.wallsTall.value === 1, hidden: !seesFloor(walls, eyeOver(360, 420, { tilt, turn: 0 }).eye, cut, 360, 255) };
  });
  assert.deepEqual(at, [{ drawn: false, hidden: false }, { drawn: true, hidden: true }, { drawn: true, hidden: true }]);
});
