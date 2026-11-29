import { test, expect } from "./fixtures.js";

// SLOW_FRAMES stands in for a runner with no gpu. it has to slow every page the same, the default one
// and one a test opens in a context of its own, or a check that passes on one can race on the other.
// the slowing counts itself on each page: once with SLOW_FRAMES set, never without. a count, not a
// timing, so a busy machine cannot make it pass or fail
const SLOW = Number(process.env.SLOW_FRAMES || 0);
const installs = (page) => page.evaluate(() => window.__slowFrames ?? 0);

test("every page is slowed exactly once: the default page and one in a test's own context", async ({ page, browser }, info) => {
  await page.goto("/");
  const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
  const own = await ctx.newPage();
  await own.goto("/");
  const want = SLOW > 0 ? 1 : 0;
  expect(await installs(page), "the default page").toBe(want);
  expect(await installs(own), "a page in a test's own context").toBe(want);
  await ctx.close();
});
