import { test, expect } from "./fixtures.js";
import { untilSim, waitFrames } from "./helpers.js";
import { create } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";
import { pegs } from "../src/skins/pegs.ts";
import { carePieces } from "../src/view/scene.ts";

// the care room as she sees it: rubble until bought; then beds, the bought ones in colour, one in use
// with someone resting in it. the shots are for a person to read; the checks are what the page says it drew
const L = LEVELS[0];
const seat = (i) => L.stations.find((s) => s.id === "hospital").seats[i].at;

function world(bought, inCare) {
  const w = create(LEVELS, 0, 5);
  w.rank = 5;
  w.bought = bought;
  Object.assign(w.agents[0], { x: 850, y: 560 });
  if (inCare) {
    const at = seat(0);
    w.agents.push({
      id: w.nextId++, kind: "agent", x: at.x, y: at.y, face: 1, moving: false, walk: 0, look: 2, tags: ["uniform"], state: "use",
      leader: -1, house: "c0", slot: 0, station: "hospital", seat: 0, needs: { food: 1, wash: 1, toilet: 1 }, unrest: 0, served: 10,
      hurt: 12, rest: 0, t: 0, carry: 0, cash: 0, path: [], trail: [],
    });
  }
  return w;
}
async function seed(page, w) {
  await page.addInitScript((raw) => {
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", raw);
  }, JSON.stringify(w));
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 2, "the game to start");
  await waitFrames(page, 20);
}

test("the care room: rubble before it is bought, then beds, one with someone resting in it", async ({ page, browserName }, info) => {
  await seed(page, world(["cell3", "cell4"], false));
  expect((await page.evaluate(() => window.__jailbirds.drawn().rubble)).rooms).toContain("hospital");
  expect(await page.evaluate(() => window.__jailbirds.drawn().care), "no care room drawn under rubble").toBe(0);
  await page.screenshot({ path: info.outputPath(`care-shut-${browserName}.png`) });

  const ctx = await page.context().browser().newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
  const p = await ctx.newPage();
  // she comes back lying in the care bed she was saved in. read on the first frame that runs: a bump of 12
  // is gone in 4.8s of game time, and on a runner drawing a quarter second a frame the 20 frames seed()
  // waits are more than that, so a later read finds her already well and walking home (#70 ci run 46304704149)
  await p.addInitScript((raw) => {
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", raw);
  }, JSON.stringify(world(["cell3", "cell4", "hospital"], true)));
  await p.goto("/");
  const first = await p.waitForFunction(() => {
    const x = window.__jailbirds?.state();
    return x && x.steps > 0 ? x : null;
  }, null, { polling: "raf" });
  const s = await first.jsonValue();
  expect(s.agents.find((a) => a.station === "hospital")?.state).toBe("use");
  await waitFrames(p, 20);
  expect((await p.evaluate(() => window.__jailbirds.drawn().rubble)).rooms).not.toContain("hospital");
  // what the scene really drew for the care room: four beds of four boxes, one table and pack, a cabinet of
  // three, as carePieces lays out for the room bought and its extra beds not
  const st = L.stations.find((s) => s.id === "hospital");
  const expected = carePieces(L, st, (id) => !id || ["cell3", "cell4", "hospital"].includes(id), new Set(), pegs.palette(false)).length;
  expect(expected).toBe(4 * 4 + 2 + 3);
  expect(await p.evaluate(() => window.__jailbirds.drawn().care), "the care room the scene drew").toBe(expected);
  await p.screenshot({ path: info.outputPath(`care-open-${browserName}.png`) });
  // she rests off the bump in the bed at the care rate, then walks home
  await untilSim(p, (x) => x.agents.find((a) => a.id === s.agents.at(-1).id)?.state !== "use", 8, "well again");
  await ctx.close();
});
