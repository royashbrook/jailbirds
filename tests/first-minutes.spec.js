import { test, expect } from "./fixtures.js";
import { seedOnce, state, untilSim, waitFrames } from "./helpers.js";
import { LEVELS } from "../src/content/jail.ts";
import { boostMult, create, DT, restore, route, step } from "../src/engine/sim.ts";

// the first minutes of a brand new game, on the phone and the ipad either way up (#77): the way to the
// desk the first hint names, hud words a kid reads right, and a start over that asks with the safe
// choice first
const DESK = LEVELS[0].stations.find((s) => s.kind === "checkin");
const CHECKIN = "stand behind the intake desk to check them in";
const PORTRAIT = [{ width: 390, height: 844 }, { width: 820, height: 1180 }];

/** the arrow to the desk as drawn, the stand spot as the camera puts it, and the warden, in the jail's pixels */
const deskArrow = (page) => page.evaluate((at) => {
  const surface = document.querySelector(".surface").getBoundingClientRect();
  const slot = document.querySelector(".overlay > .go-arrow");
  const ball = slot?.querySelector("b").getBoundingClientRect();
  const { spot, warden } = window.__jailbirds;
  return {
    shown: !!slot && !slot.hidden, w: surface.width, h: surface.height,
    ball: ball && { x: ball.x - surface.x, y: ball.y - surface.y, w: ball.width, h: ball.height },
    turn: slot ? parseFloat(slot.style.getPropertyValue("--turn")) : NaN,
    spot: spot(at.x, at.y), warden: warden(),
  };
}, DESK.at);

for (const size of [...PORTRAIT, { width: 844, height: 390 }])
  test(`${size.width}x${size.height}: a brand new game shows the way to the desk the first hint names`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.locator("#tip")).toHaveText(CHECKIN, { timeout: 30000 });
    await waitFrames(page, 3);
    const a = await deskArrow(page);
    expect(a.shown, "an arrow to the desk").toBe(true);
    // all of it on the jail, where she can see it
    expect(a.ball.x).toBeGreaterThanOrEqual(0);
    expect(a.ball.y).toBeGreaterThanOrEqual(0);
    expect(a.ball.x + a.ball.w).toBeLessThanOrEqual(a.w);
    expect(a.ball.y + a.ball.h).toBeLessThanOrEqual(a.h);
    const cx = a.ball.x + a.ball.w / 2, cy = a.ball.y + a.ball.h / 2;
    const onScreen = a.spot.on && a.spot.x > 0 && a.spot.y > 0 && a.spot.x < a.w && a.spot.y < a.h;
    // the phone turned sideways sees the desk from the start: keep it so
    if (size.width > size.height) expect(onScreen, "the stand spot on screen in landscape").toBe(true);
    // the way he can walk there: from where a new warden stands, round the corner of the intake wall
    const s = await state(page), way = route(s, LEVELS[0], s.agents[0], DESK.at);
    if (onScreen && way.length === 1) {
      // in view with nothing in the way: over the spot pointing down at it, or under it pointing up
      // when there is no room above
      expect(Math.abs(cx - a.spot.x)).toBeLessThan(3);
      expect(Math.abs(a.spot.y - cy)).toBeGreaterThan(40);
      expect(Math.abs(a.spot.y - cy)).toBeLessThan(100);
      expect(a.turn).toBe(a.spot.y > cy ? 90 : -90);
    } else {
      // at the edge, pointing from the middle of the jail to the first corner of the way, not straight at
      // a desk with a wall in front of it
      const to = await page.evaluate((p) => window.__jailbirds.spot(p.x, p.y), way[0]);
      const want = (Math.atan2(to.y - a.h / 2, to.x - a.w / 2) * 180) / Math.PI;
      expect(Math.abs(((a.turn - want + 540) % 360) - 180)).toBeLessThan(2);
      expect(Math.min(cx, cy, a.w - cx, a.h - cy)).toBeLessThan(40);
    }
  });

test("with a clear way to the desk in view, the arrow stands over the spot behind it", async ({ page }) => {
  const w = create(LEVELS, 0, 5);
  // just above the intake's north door, the desk straight ahead through it
  Object.assign(w.agents[0], { x: DESK.at.x, y: 535 });
  await seedOnce(page, { "jailbirds:save": JSON.stringify(w) });
  await page.goto("/");
  await expect(page.locator("#tip")).toHaveText(CHECKIN, { timeout: 30000 });
  await waitFrames(page, 3);
  const a = await deskArrow(page);
  expect(a.shown).toBe(true);
  expect(Math.abs(a.ball.x + a.ball.w / 2 - a.spot.x)).toBeLessThan(3);
  expect(a.spot.y - (a.ball.y + a.ball.h / 2)).toBeGreaterThan(40);
  expect(a.turn).toBe(90);
});

test("following the arrow takes a brand new warden behind the desk, and then it goes", async ({ page }) => {
  await page.setViewportSize(PORTRAIT[0]);
  await page.goto("/");
  await expect(page.locator("#tip")).toHaveText(CHECKIN, { timeout: 30000 });
  const box = await page.locator("#jail").boundingBox();
  const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 2);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  try {
    let start = null;
    for (;;) {
      const a = await deskArrow(page);
      if (!a.shown) break;
      const s = await state(page);
      start ??= s.steps;
      if (s.steps - start > 60 * 30) throw new Error(`still following the arrow after 30s, at ${Math.round(s.agents[0].x)},${Math.round(s.agents[0].y)}`);
      // the stick goes from the warden toward where the arrow points, the way a thumb would, a short push
      // at a time and then a look again: a slow machine's long frames must not carry him far past a corner
      const rad = (a.turn * Math.PI) / 180;
      const tipX = a.ball.x + a.ball.w / 2 + Math.cos(rad) * 70, tipY = a.ball.y + a.ball.h / 2 + Math.sin(rad) * 70;
      const dx = tipX - a.warden.x, dy = tipY - a.warden.y, d = Math.hypot(dx, dy) || 1;
      const push = Math.min(40, Math.max(6, d / 3));
      await page.mouse.move(Math.round(cx + (dx / d) * push), Math.round(cy + (dy / d) * push));
      await untilSim(page, (t) => t.steps >= s.steps + 6, 2, "a short push");
      await page.mouse.move(cx, cy);
    }
  } finally {
    await page.mouse.up();
  }
  const p = (await state(page)).agents[0];
  expect(Math.hypot(p.x - DESK.at.x, p.y - DESK.at.y)).toBeLessThan(DESK.r);
  await untilSim(page, (s) => s.agents.some((b) => b.state === "ready"), 5, "a check-in at the desk");
});

test("the arrow goes the moment the warden stands behind the desk, while the queue still waits", async ({ page }) => {
  const w = create(LEVELS, 0, 5);
  Object.assign(w.agents[0], { x: DESK.at.x, y: DESK.at.y });
  await seedOnce(page, { "jailbirds:save": JSON.stringify(w) });
  await page.goto("/");
  // every frame the hint says to stand there, he already does: no arrow, from the first of them to the last
  const seen = await page.evaluate(() => new Promise((done) => {
    const tip = document.querySelector("#tip"), slot = document.querySelector(".overlay > .go-arrow");
    let checkin = 0, arrows = 0, frames = 0;
    const look = () => {
      if (tip.textContent === "stand behind the intake desk to check them in") {
        checkin++;
        if (!slot.hidden) arrows++;
      }
      if (++frames < 600 && (checkin < 5 || tip.textContent === "stand behind the intake desk to check them in")) requestAnimationFrame(look);
      else done({ checkin, arrows });
    };
    requestAnimationFrame(look);
  }));
  expect(seen.checkin, "frames with the check-in hint up").toBeGreaterThanOrEqual(5);
  expect(seen.arrows, "of them with the arrow shown").toBe(0);
});

// drive the sim here the way engine.test.mjs does: full stick along the way round the walls
function walk(w, to) {
  const p = w.agents[0], path = route(w, LEVELS[0], p, to);
  for (let i = 0; i < 60 * 40 && path.length; i++) {
    const t = path[0], dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
    if (d < 1) {
      path.shift();
      continue;
    }
    const s = w.speed * boostMult(w, LEVELS[0]) * DT;
    step(w, LEVELS, d < s ? { x: dx / s, y: dy / s } : { x: dx / d, y: dy / d });
  }
}
function waitFor(w, done, seconds) {
  for (let i = 0; i < seconds * 60 && !done(); i++) step(w, LEVELS, { x: 0, y: 0 });
  if (!done()) throw new Error(`not there after ${seconds}s`);
}

test("with every spot by the desk taken, the hint and the arrow say lead them, not go back to the desk", async ({ page }) => {
  // a third cell open, so beds are free when the desk stops: four checked in, more waiting in the queue
  const w = restore(JSON.stringify({ ...create(LEVELS, 0, 7), bought: ["cell3"] }), LEVELS);
  walk(w, DESK.at);
  const ready = () => w.agents.filter((a) => a.state === "ready").length;
  waitFor(w, () => ready() === DESK.out.length && w.agents.some((a) => a.state === "queue"), 60);
  // out in the hall, on his way to the ones checked in: the desk has nothing for him
  Object.assign(w.agents[0], { x: 330, y: 540 });
  await seedOnce(page, { "jailbirds:save": JSON.stringify(w) });
  await page.goto("/");
  await waitFrames(page, 3);
  const s = await state(page);
  expect(s.agents.filter((a) => a.state === "ready")).toHaveLength(DESK.out.length);
  expect(s.agents.some((a) => a.state === "queue")).toBe(true);
  await expect(page.locator("#tip")).toHaveText("stand by the checked-in inmates to lead them");
  expect((await deskArrow(page)).shown, "no arrow back to the desk").toBe(false);
});

/** the stats row as laid out: where each count's middle is, any overflow, and how many lines each word takes */
const statsRow = (page) => page.evaluate(() => {
  const row = document.querySelector(".stats");
  const mids = [...row.children].map((e) => {
    const k = e.getBoundingClientRect();
    return k.top + k.height / 2;
  });
  const words = [...document.querySelectorAll(".stats .stat > span, .stats .rank .word")].map((e) => ({ text: e.textContent, lines: e.getClientRects().length }));
  return { spread: Math.max(...mids) - Math.min(...mids), over: row.scrollWidth - row.clientWidth, words };
});
/** every count and its word side by side in one row: none wrapped under the others, no word on two lines */
function oneRow(m) {
  expect(m.spread).toBeLessThan(4);
  expect(m.over).toBeLessThanOrEqual(0);
  for (const w of m.words) expect(w.lines, w.text).toBe(1);
}

// and a narrower android phone, where it fits too
for (const size of [...PORTRAIT, { width: 360, height: 780 }])
  test(`${size.width}x${size.height}: the hud says following and lv, on one line`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await waitFrames(page, 3);
    await expect(page.locator("#line > span")).toHaveText("following");
    await expect(page.locator("#line")).toHaveAttribute("aria-label", "following you: 0 of 2");
    // lv, the word the price tags already use for the level they open at
    await expect(page.locator("#rank .word")).toHaveText("lv");
    await expect(page.locator("#rank")).toHaveAttribute("aria-label", "level 1, 0 of 2 stars to the next");
    oneRow(await statsRow(page));
  });

// later on the numbers are longer: hundreds of dollars, sixteen beds, ten stars to the next level. the row
// still fits, so the jail under it does not jump as they grow
for (const size of PORTRAIT)
  test(`${size.width}x${size.height}: the hud keeps to one line with a later game's longer numbers`, async ({ page }) => {
    const w = create(LEVELS, 0, 5);
    w.rank = 9;
    w.coins = 999;
    w.bought = LEVELS[0].pads.map((p) => p.id);
    await seedOnce(page, { "jailbirds:save": JSON.stringify(w) });
    await page.setViewportSize(size);
    await page.goto("/");
    await waitFrames(page, 3);
    await expect(page.locator("#crowd b")).toHaveText(/\/16$/);
    await expect(page.locator("#coins b")).toHaveText("999");
    oneRow(await statsRow(page));
  });

for (const size of PORTRAIT)
  test(`${size.width}x${size.height}: start over asks with keep playing first and bright, start over plain`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await page.click("#about");
    await page.click("#restart");
    const keep = page.locator("#close"), go = page.locator("#confirm-restart");
    await expect(keep).toHaveText("keep playing");
    await expect(go).toHaveText("start over");
    const k = await keep.boundingBox(), g = await go.boundingBox();
    expect(k.y + k.height).toBeLessThanOrEqual(g.y);
    await expect(keep).toHaveClass(/\bbig\b/);
    await expect(go).not.toHaveClass(/\bbig\b/);
    const paint = (l) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await paint(keep)).toBe(await page.evaluate(() => {
      const probe = document.createElement("button");
      probe.className = "big";
      document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    }));
    expect(await paint(go)).not.toBe(await paint(keep));
  });
