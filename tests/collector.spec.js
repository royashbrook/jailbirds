import { readFileSync } from "node:fs";
import { test, expect } from "./fixtures.js";
import { untilSim, waitFrames } from "./helpers.js";

// the collector banking money, on screen (#70: "it just gos in my bank thing that holds my money"): it walks
// to the desk's pile, and a bill flies from it up to the money count, which counts the coins in as it lands.
// the page is read only, so this starts from a save: an old jail with a collector hired near the desk's pile,
// and coins left in the old safe, which go straight in the bank as the save opens
const OLD = JSON.parse(readFileSync(new URL("./fixtures/v0.1.21-save.json", import.meta.url), "utf8"));
const warden = OLD.agents[0];
const collector = { ...warden, id: 2, kind: "collector", x: 150, y: 690, cash: 0 };
const save = (desk) => ({
  ...OLD, nextId: 3, rank: 5, bought: ["collector"],
  agents: [{ ...warden, x: 290, y: 760 }, collector],
  piles: { desk, safe: 6 },
  ride: { state: "away", x: -100, t: 9999 }, fightIn: 9999, boost: { x: 0, y: 0, here: false, t: 9999 },
});
const state = (page) => page.evaluate(() => window.__jailbirds.state());

async function open(page, s) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.addInitScript((save) => {
    // an old save, on a device with no map yet: it is moved over as the page opens
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", save);
    // from the first frame: was a bill seen in the air, and did the count wait for it
    window.__fly = { seen: 0, waited: 0, count: [] };
    const look = () => {
      const jb = window.__jailbirds, fly = document.querySelector(".bank-fly:not([hidden])");
      if (jb && fly) {
        window.__fly.seen++;
        const shown = Number(document.querySelector("#coins b")?.textContent);
        if (shown < jb.state().coins) window.__fly.waited++;
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, JSON.stringify(s));
  await page.goto("/");
  await waitFrames(page, 3);
  return errors;
}

test("a collector banks the desk's coins: a bill flies up to the money count, which counts them in", async ({ page }) => {
  const errors = await open(page, save(12));
  const first = await state(page);
  expect(first.piles.safe, "the old safe is gone").toBeUndefined();
  expect(first.coins, "its 6 in the bank").toBeGreaterThanOrEqual(OLD.coins + 6);
  const banked = await untilSim(page, (s) => s.coins === OLD.coins + 6 + 12, 20, "the desk's coins in the bank");
  expect(banked.piles.desk).toBe(0);
  expect(banked.agents.find((a) => a.kind === "collector").banked).toBe(12);
  expect(banked.took.n, "the warden picked nothing up").toBe(0);
  await expect.poll(() => page.evaluate(() => window.__jailbirds.bank())).toMatchObject({ flights: 1, landed: 1, coins: 12, flying: 0 });
  await expect(page.locator("#coins b")).toHaveText(String(OLD.coins + 18));
  const fly = await page.evaluate(() => window.__fly);
  expect(fly.seen, "the bill was in the air").toBeGreaterThan(0);
  expect(fly.waited, "and the count waited for it to land").toBeGreaterThan(0);
  await expect(page.locator(".bank-fly:not([hidden])")).toHaveCount(0);
  await waitFrames(page, 3);
  expect(errors).toEqual([]);
});

test("with less motion the coins go straight in, no bill flying", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await open(page, save(12));
  await untilSim(page, (s) => s.coins === OLD.coins + 18, 20, "the desk's coins in the bank");
  await expect(page.locator("#coins b")).toHaveText(String(OLD.coins + 18));
  expect(await page.evaluate(() => window.__jailbirds.bank())).toMatchObject({ flights: 0, landed: 1, coins: 12 });
  expect((await page.evaluate(() => window.__fly)).seen).toBe(0);
  expect(errors).toEqual([]);
});
