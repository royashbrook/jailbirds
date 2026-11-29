import { test, expect } from "./fixtures.js";
import { byId, untilSim, waitFrames } from "./helpers.js";
import { create } from "../src/engine/sim.ts";
import { LEVELS, WORDS } from "../src/content/jail.ts";

// what she sees at the nurse's: the nurse walks over to the bed, gives the shot (or the medicine, or the
// bandage), the patient says so, sits up with a little twinkle, and walks out better
const L = LEVELS[0];
const care = L.stations.find((s) => s.id === "hospital");

function world(sick) {
  const w = create(LEVELS, 0, 5);
  Object.assign(w, { rank: 5, bought: ["cell3", "cell4", "hospital"], fightIn: 1e9, sickIn: 1e9 });
  w.ride = { state: "away", x: -100, t: 1e9 };
  w.boost.t = 1e9;
  // the warden at the north door, looking in
  Object.assign(w.agents[0], { x: 850, y: 300 });
  const seat = care.seats[0].at;
  const a = {
    id: w.nextId++, kind: "agent", x: seat.x, y: seat.y, face: 1, moving: false, walk: 0, look: 2, tags: ["uniform"], state: "use", leader: -1,
    house: "c0", slot: 0, station: "hospital", seat: 0, needs: Object.fromEntries(L.needs.map((n) => [n.id, 1])), unrest: 0, served: 10,
    hurt: L.riot.bump, sick, rest: 0, t: 0, carry: 0, cash: 0, path: [], trail: [],
  };
  w.agents.push(a);
  return { w, id: a.id };
}

for (const [sick, tool] of [["cold", "shot"], ["tummy", "medicine"], ["toe", "bandage"]])
  test(`${sick}: the nurse walks over, treats with the ${tool}, they say so, sit up and go home better`, async ({ page, browserName }, info) => {
    const { w, id } = world(sick);
    await page.addInitScript((raw) => {
      localStorage.removeItem("jailbirds:map");
      localStorage.setItem("jailbirds:save", raw);
    }, JSON.stringify(w));
    await page.goto("/");
    // watched frame by frame from the start: she walks first, then treats with the right thing in hand
    const seen = await page.waitForFunction((want) => {
      const n = window.__jailbirds.drawn().nurseNow, el = document.querySelector(".cure:not([hidden]) b");
      return n.action === "treat" && n.tool === want && el ? { word: el.textContent, nurse: n } : null;
    }, tool, { polling: "raf", timeout: 20000 });
    const got = await seen.jsonValue();
    expect(got.word).toBe(WORDS.cure[tool]);
    await page.screenshot({ path: info.outputPath(`nurse-${tool}-${browserName}.png`) });
    const s = await untilSim(page, (x) => byId(x, id).treat !== undefined, 5, "treated");
    expect(byId(s, id).state).toBe("use");
    await expect.poll(() => page.evaluate(() => window.__jailbirds.care().sparkles)).toBeGreaterThan(0);
    await expect(page.locator(".sparkle:not([hidden])")).toHaveCount(1);
    await waitFrames(page, 3);
    await page.screenshot({ path: info.outputPath(`nurse-sat-up-${tool}-${browserName}.png`) });
    const done = await untilSim(page, (x) => byId(x, id).state !== "use", 12, "well and out of bed");
    expect(byId(done, id).sick).toBeUndefined();
    expect(byId(done, id).hurt).toBe(0);
  });
