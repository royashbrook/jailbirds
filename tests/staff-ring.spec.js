import { test, expect } from "./fixtures.js";
import { byId, untilSim, waitFrames } from "./helpers.js";
import { create, SETTLE } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";

// a hired guard picks someone up the way she does: it stands by them while the little ring fills, and
// only then do they join it. seen on the page, not only in the sim
const L = LEVELS[0];

function world() {
  const w = create(LEVELS, 0, 5);
  Object.assign(w, { rank: 4, bought: ["guard"], fightIn: 1e9, sickIn: 1e9 });
  w.ride = { state: "away", x: -100, t: 1e9 };
  w.boost.t = 1e9;
  // the warden in the cells' corridor, near enough to see the first cell's door but not at it; the guard
  // at home: it walks up to the first cell for the hungry one
  Object.assign(w.agents[0], { x: 130, y: 240 });
  const guard = { id: w.nextId++, kind: "escort", x: L.helperHome.x, y: L.helperHome.y, face: 1, moving: false, walk: 0, look: 0, tags: [],
    state: "idle", leader: -1, house: "", slot: -1, station: "", seat: -1, needs: {}, unrest: 0, served: 0, hurt: 0, rest: 0, t: 0, carry: 0,
    cash: 0, path: [], trail: [] };
  const bed = L.stations.find((s) => s.id === "c0").seats[0].at;
  const hungry = { id: w.nextId++, kind: "agent", x: bed.x, y: bed.y, face: 1, moving: false, walk: 0, look: 1, tags: ["uniform"], state: "home",
    leader: -1, house: "c0", slot: 0, station: "", seat: -1, needs: Object.fromEntries(L.needs.map((n) => [n.id, 1])), unrest: 0, served: 5,
    hurt: 0, rest: SETTLE + 5, t: 0, carry: 0, cash: 0, path: [], trail: [] };
  hungry.needs.food = 0.1;
  w.agents.push(guard, hungry);
  return { w, guard: guard.id, hungry: hungry.id };
}

test("a guard's pickup shows the same filling ring over the one it is fetching, before they join it", async ({ page, browserName }, info) => {
  const { w, guard, hungry } = world();
  await page.addInitScript((raw) => {
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", raw);
  }, JSON.stringify(w));
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 2, "the game to start");
  // the guard walks up, holds, and only then do they join it: every frame its ring was drawn is counted
  const done = await untilSim(page, (x) => byId(x, hungry).state === "follow", 30, "them to join the guard");
  expect(byId(done, hungry).leader).toBe(guard);
  await waitFrames(page, 2);
  const seen = await page.evaluate(() => window.__jailbirds.staffHolds());
  expect(seen.holds).toBeGreaterThan(0);
  expect(seen.fill).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath(`guard-ring-${browserName}.png`) });
});

test("the ring over a guard's pickup is the player's own ring, the same size and look", async ({ page }) => {
  const { w } = world();
  await page.addInitScript((raw) => {
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", raw);
  }, JSON.stringify(w));
  await page.goto("/");
  // read it the frame it is up, watching every frame from before the guard gets there
  const ring = await page.waitForFunction(() => {
    const el = document.querySelector('.hold[data-by="escort"]:not([hidden])');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { w: el.getBoundingClientRect().width, radius: cs.borderRadius, bg: cs.backgroundImage };
  }, null, { polling: "raf", timeout: 30000 });
  const got = await ring.jsonValue();
  expect(got.w).toBe(30);
  expect(got.radius).toBe("50%");
  expect(got.bg).toContain("conic-gradient");
});
