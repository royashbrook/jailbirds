import { test, expect } from "./fixtures.js";
import { byId, untilSim, waitFrames } from "./helpers.js";
import { create } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";

// what she sees at the gym: someone wanting a workout gets a dumbbell bubble, walks over on their own,
// and gets going on the kit; the bag swings while it is punched
const L = LEVELS[0];
const gym = L.stations.find((s) => s.id === "gym");

function world({ workout = 0.2, at = null } = {}) {
  const w = create(LEVELS, 0, 5);
  Object.assign(w, { rank: 5, bought: ["gym", "gymkit", "cell3", "cell4", "cell5", "cell6", "cell7", "cell8"], fightIn: 1e9, sickIn: 1e9 });
  w.ride = { state: "away", x: -100, t: 1e9 };
  w.boost.t = 1e9;
  // the warden in the yard by the gym, so it is all on screen
  Object.assign(w.agents[0], { x: 850, y: 262 });
  const bed = L.stations.find((s) => s.id === "c7").seats[0].at;
  const a = {
    id: w.nextId++, kind: "agent", x: bed.x, y: bed.y, face: 1, moving: false, walk: 0, look: 3, tags: ["uniform"], state: "home", leader: -1,
    house: "c7", slot: 0, station: "", seat: -1, needs: { ...Object.fromEntries(L.needs.map((n) => [n.id, 1])), workout }, unrest: 0, served: 5,
    hurt: 0, rest: 10, t: 0, carry: 0, cash: 0, path: [], trail: [],
  };
  // or already working out at a seat
  if (at !== null) Object.assign(a, { state: "use", station: "gym", seat: at, x: gym.seats[at].at.x, y: gym.seats[at].at.y });
  w.agents.push(a);
  return { w, id: a.id };
}
async function seed(page, w) {
  await page.addInitScript((raw) => {
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", raw);
  }, JSON.stringify(w));
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 2, "the game to start");
}

test("wanting a workout: a dumbbell bubble, a walk over on their own, and the gym's kit drawn", async ({ page, browserName }, info) => {
  const { w, id } = world();
  await seed(page, w);
  const bell = page.locator('.bubble[data-need="workout"]:visible');
  await expect(bell).toHaveCount(1);
  expect(await bell.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain("4f63d8");
  const s = await untilSim(page, (x) => byId(x, id).state === "use" && byId(x, id).station === "gym", 30, "them at the gym");
  expect(byId(s, id).leader).toBe(-1);
  const drawn = await page.evaluate(() => window.__jailbirds.drawn().gym);
  expect(drawn.pieces).toBeGreaterThan(20);
  expect(drawn.bags).toBe(2);
  await waitFrames(page, 5);
  await page.screenshot({ path: info.outputPath(`gym-${browserName}.png`) });
});

test("punching the bag: the bag swings while they are at it, and the workout pays into the pile by the door", async ({ page }) => {
  const bag = gym.seats.findIndex((s) => s.look === "bag");
  const { w, id } = world({ workout: 0.1, at: bag });
  await seed(page, w);
  await expect.poll(() => page.evaluate(() => window.__jailbirds.drawn().gym.swinging)).toBe(1);
  const s = await untilSim(page, (x) => byId(x, id).state !== "use", gym.use + 2, "the workout done");
  expect(s.piles.gym).toBe(gym.pay);
  await expect.poll(() => page.evaluate(() => window.__jailbirds.drawn().gym.swinging)).toBe(0);
});
