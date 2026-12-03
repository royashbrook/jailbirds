import { test, expect } from "./fixtures.js";
import { waitSim } from "./helpers.js";

// #70: the tap to play screen is for a browser that will start sound only on a tap. the quiet fixture makes
// every engine here one that lets a page start its audio by itself, as a desktop browser may: there the
// screen never shows, not even for a moment, and the tune plays from the start. (tests/sound.spec.js has the
// browser that waits for a tap.) the audio is the engine's own, through the quiet fixture's silent gain
const sound = (page) => page.evaluate(() => window.__jailbirds.sound());
const setHidden = (page, hidden) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

test("where the audio runs by itself the tap to play screen never shows, on opening or coming back", async ({ page }) => {
  await page.addInitScript(() => {
    window.__shown = 0;
    new MutationObserver(() => {
      if (document.getElementById("tap-to-play")) window.__shown++;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  await expect.poll(() => sound(page)).toMatchObject({ state: "running", tune: true });
  await waitSim(page, 1);
  await setHidden(page, true);
  await expect.poll(() => sound(page)).toMatchObject({ state: "suspended", tune: false });
  await setHidden(page, false);
  await expect.poll(() => sound(page)).toMatchObject({ state: "running", tune: true });
  await waitSim(page, 1);
  expect(await page.evaluate(() => window.__shown)).toBe(0);
  await expect(page.locator("#tap-to-play")).toHaveCount(0);
  expect(await page.evaluate(() => window.__quiet.loud)).toBe(0);
});
