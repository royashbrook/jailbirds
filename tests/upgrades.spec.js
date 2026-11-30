import { test, expect } from "./fixtures.js";
import { untilSim, waitFrames } from "./helpers.js";
import { create } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";

// the later pads on screen (#70): a jail with everything from before shows new price tags to save for, and
// what they buy is drawn in the jail, the faster bus in its own paint, the sky's things only in front of
// the camera. both engines, the page's own policy, no errors
const L = LEVELS[0];
const LATER = ["collector2", "flowers", "bus2", "posters", "hoop", "lights", "fountain", "ducks", "teddies", "goldkit", "bunting", "bus3", "oven", "statue", "balloon", "rainbow"];
function world(bought, rank, at) {
  const w = create(LEVELS, 0, 3);
  w.bought = bought;
  w.rank = rank;
  w.fightIn = 1e9;
  w.ride = { state: "away", x: -100, t: 1e9 };
  w.boost.t = 1e9;
  Object.assign(w.agents[0], at);
  return w;
}
async function open(page, w, camera) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.addInitScript(([raw, cam]) => {
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", raw);
    if (cam) localStorage.setItem("jailbirds:camera", cam);
  }, [JSON.stringify(w), camera ? JSON.stringify(camera) : ""]);
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 2, "the game to start");
  await waitFrames(page, 3);
  return errors;
}
const drawn = (page) => page.evaluate(() => window.__jailbirds.drawn());

test("everything from before bought, at level 48: new price tags to save for, and the goal names one", async ({ page }) => {
  const old = L.pads.filter((p) => !LATER.includes(p.id) && p.id !== "next").map((p) => p.id);
  const errors = await open(page, world(old, 48, { x: 60, y: 292 }));
  // the flower beds' pad is right by her in the corridor's end
  await expect(page.locator(".tag:not([hidden])", { hasText: "flower beds" })).toHaveCount(1);
  await expect(page.locator(".tag:not([hidden])", { hasText: "flower beds" })).toContainText("300");
  await expect(page.locator("#goal")).not.toHaveClass(/hide/);
  expect((await drawn(page)).decor, "nothing bought, nothing drawn").toBe(0);
  expect(errors).toEqual([]);
});

test("what the later pads buy is drawn in the jail, the bus in its new paint, and the sky only in front of the camera", async ({ page }) => {
  const all = L.pads.filter((p) => p.id !== "next").map((p) => p.id);
  const errors = await open(page, world(all, 60, { x: 480, y: 290 }), { zoom: 1, turn: 0, tilt: 35 });
  const d = await drawn(page);
  expect(d.decor).toBeGreaterThan(300);
  expect(d.sky, "the balloon and the rainbow, beyond the north fence, in front of the camera").toBe(true);
  expect(d.bus, "the fastest bus's paint").toBe(2);
  expect(errors).toEqual([]);
});

test("turned all the way round by the north fence, the sky's things are not drawn between the camera and the jail", async ({ page }) => {
  const all = L.pads.filter((p) => p.id !== "next").map((p) => p.id);
  const errors = await open(page, world(all, 60, { x: 480, y: 60 }), { zoom: 1, turn: 180, tilt: 30 });
  const d = await drawn(page);
  expect(d.sky).toBe(false);
  expect(d.decor).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});
