import { test, expect } from "./fixtures.js";
import { state, untilSim, waitFrames } from "./helpers.js";
import { LEVELS } from "../src/content/jail.ts";
import { route } from "../src/engine/sim.ts";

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
    if (onScreen) {
      // over the spot pointing down at it, or under it pointing up when there is no room above
      expect(Math.abs(cx - a.spot.x)).toBeLessThan(3);
      expect(Math.abs(a.spot.y - cy)).toBeGreaterThan(40);
      expect(Math.abs(a.spot.y - cy)).toBeLessThan(100);
      expect(a.turn).toBe(a.spot.y > cy ? 90 : -90);
    } else {
      // at the edge, pointing from the middle of the jail the way to walk there: the first corner of the way
      // round the walls, not straight at a desk behind one
      const s = await state(page), next = route(s, LEVELS[0], s.agents[0], DESK.at)[0];
      const to = await page.evaluate((p) => window.__jailbirds.spot(p.x, p.y), next);
      const want = (Math.atan2(to.y - a.h / 2, to.x - a.w / 2) * 180) / Math.PI;
      expect(Math.abs(((a.turn - want + 540) % 360) - 180)).toBeLessThan(2);
      expect(Math.min(cx, cy, a.w - cx, a.h - cy)).toBeLessThan(40);
    }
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
      if (s.steps - start > 60 * 15) throw new Error(`still following the arrow after 15s, at ${Math.round(s.agents[0].x)},${Math.round(s.agents[0].y)}`);
      // the stick goes from the warden toward where the arrow points, the way a thumb would
      const rad = (a.turn * Math.PI) / 180;
      const tipX = a.ball.x + a.ball.w / 2 + Math.cos(rad) * 70, tipY = a.ball.y + a.ball.h / 2 + Math.sin(rad) * 70;
      const dx = tipX - a.warden.x, dy = tipY - a.warden.y, d = Math.hypot(dx, dy) || 1;
      const push = Math.min(40, Math.max(6, d / 3));
      await page.mouse.move(Math.round(cx + (dx / d) * push), Math.round(cy + (dy / d) * push));
      await waitFrames(page, 2);
    }
  } finally {
    await page.mouse.up();
  }
  const p = (await state(page)).agents[0];
  expect(Math.hypot(p.x - DESK.at.x, p.y - DESK.at.y)).toBeLessThan(DESK.r);
  await untilSim(page, (s) => s.agents.some((b) => b.state === "ready"), 5, "a check-in at the desk");
});

// and a narrower android phone, where the stats sit a little closer to stay on one row
for (const size of [...PORTRAIT, { width: 360, height: 780 }])
  test(`${size.width}x${size.height}: the hud says following and level, on one line`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await waitFrames(page, 3);
    await expect(page.locator("#line > span")).toHaveText("following");
    await expect(page.locator("#line")).toHaveAttribute("aria-label", "following you: 0 of 2");
    await expect(page.locator("#rank .word")).toHaveText("level");
    await expect(page.locator("#rank")).toHaveAttribute("aria-label", "level 1, 0 of 2 stars to the next");
    const m = await page.evaluate(() => {
      const row = document.querySelector(".stats");
      const kids = [...row.children].map((e) => e.getBoundingClientRect());
      const words = [...document.querySelectorAll(".stats .stat > span, .stats .rank .word")].map((e) => ({ text: e.textContent, lines: e.getClientRects().length }));
      return { tops: kids.map((k) => k.top), mids: kids.map((k) => k.top + k.height / 2), over: row.scrollWidth - row.clientWidth, words };
    });
    // every count and its word side by side in one row: none wrapped under the others, no word on two lines
    expect(Math.max(...m.mids) - Math.min(...m.mids)).toBeLessThan(4);
    expect(m.over).toBeLessThanOrEqual(0);
    for (const w of m.words) expect(w.lines, w.text).toBe(1);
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
