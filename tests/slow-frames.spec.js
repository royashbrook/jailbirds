import { test, expect } from "./fixtures.js";

// SLOW_FRAMES stands in for a runner with no gpu. it has to slow every page the same, the default one
// and one a test opens in a context of its own, or a check that passes on one can race on the other. run
// with SLOW_FRAMES set (e.g. 200) this compares the two; without it, both run at the browser's own pace
const SLOW = Number(process.env.SLOW_FRAMES || 0);

/** the average wait between animation frames on a page, over a few frames, in ms */
const gap = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const times = [];
        const tick = (t) => {
          times.push(performance.now());
          if (times.length < 6) requestAnimationFrame(tick);
          else done((times.at(-1) - times[0]) / (times.length - 1));
        };
        requestAnimationFrame(tick);
      }),
  );

test("every page waits the same between frames: the default page and one in a test's own context", async ({ page, browser }, info) => {
  await page.goto("/");
  const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
  const own = await ctx.newPage();
  await own.goto("/");
  const [mine, theirs] = [await gap(page), await gap(own)];
  await ctx.close();
  console.log(`frame gap ${info.project.name}: default page ${mine.toFixed(0)}ms, own context ${theirs.toFixed(0)}ms, SLOW_FRAMES ${SLOW}`);
  // slowed once each: neither page is held back twice
  if (SLOW > 0) {
    expect(mine).toBeGreaterThanOrEqual(SLOW);
    expect(theirs).toBeGreaterThanOrEqual(SLOW);
    expect(mine).toBeLessThan(SLOW * 1.6);
    expect(theirs).toBeLessThan(SLOW * 1.6);
  }
  expect(Math.max(mine, theirs) / Math.min(mine, theirs)).toBeLessThan(1.5);
});
