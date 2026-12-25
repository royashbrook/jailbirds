import { test, expect } from "./fixtures.js";
import { seedOnce, waitFrames } from "./helpers.js";
import { create } from "../src/engine/sim.ts";
import { LEVELS, hintText } from "../src/content/jail.ts";

// a phone on its side: the jail gets most of the screen. the hud and the buttons fit round it, none of them cut,
// on another or on the jail, and every button a full 44px. phones held upright and the ipad keep the stacked
// layout: the hud on top, the jail the full width, the tip and the buttons under it
// `tall`: the least share of the height the jail may have there. 844x390 is where the issue measured 52%; here it
// is 73%, and the bar there leaves room for a runner whose fonts make the hud a few pixels taller. `inset`: the side
// padding a phone with a notch or a camera cutout on its side adds (the page asks for viewport-fit=cover); 724x400
// and 760x360 sit either side of where the level takes a line of its own
const LANDSCAPE = [
  { width: 844, height: 390, tall: 0.65 }, { width: 667, height: 375 }, { width: 568, height: 320 }, { width: 740, height: 360 },
  { width: 932, height: 430, tall: 0.65 }, { width: 724, height: 400 }, { width: 760, height: 360 }, { width: 780, height: 360, inset: 47 },
];
const UPRIGHT = [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }];
const PARTS = [".hud .logo", ".hud .corner", "#coins", "#line", "#crowd", "#rank", "#goal", "#tip", "#about", "#map", "#camera"];
const BUTTONS = ["#about", "#map", "#camera"];

/** the longest line the tip can say, so the layout is held to the worst of them */
const LONGEST = ["alert", "riot", "guarded", "checkin", "nobed", "pickup", "house", "care", "release", "done", "fetch", "drop", "clean", "coins", "pad", "rank", "idle"]
  .map((key) => ({ key }))
  .concat([{ key: "sick", need: "tummy" }, { key: "sick", need: "cold" }, { key: "sick", need: "toe" }, { key: "errand", need: "food" }, { key: "errand", need: "wash" }])
  .map((h) => hintText(h, "inmates"))
  .reduce((a, b) => (b.length > a.length ? b : a));

/** a late game as wide as the hud gets: a full jail of sixteen, a line of five, level 60, nine of ten stars, 19999
 * money, and one helper of each kind, so the logo shows the whole crew (it grows with each kind hired) */
const HELPERS = ["carrier", "escort", "clerk", "cleaner", "collector", "calmer"];
function widest() {
  const L = LEVELS[0], w = create(LEVELS, 0, 5);
  Object.assign(w, { bought: L.pads.map((p) => p.id), rank: 60, stars: 9, coins: 19999, lineMax: 5 });
  for (const h of L.stations.filter((s) => s.kind === "house"))
    h.seats.forEach((seat, slot) => w.agents.push({
      id: w.nextId++, kind: "agent", x: seat.at.x, y: seat.at.y, face: 1, moving: false, walk: 0, look: slot, tags: ["uniform"],
      state: "home", leader: -1, house: h.id, slot, station: "", seat: -1, needs: { food: 1, wash: 1, toilet: 1 }, unrest: 0,
      served: 0, rest: 0, t: 0, carry: 0, cash: 0, path: [], trail: [],
    }));
  for (const kind of HELPERS)
    w.agents.push({
      id: w.nextId++, kind, x: L.helperHome.x, y: L.helperHome.y, face: 1, moving: false, walk: 0, look: 0, tags: [], state: "idle",
      leader: -1, house: "", slot: -1, station: "", seat: -1, needs: {}, unrest: 0, served: 0, hurt: 0, rest: 0, t: 0, carry: 0, cash: 0,
      path: [], trail: [], ...(kind === "collector" ? { banked: 0 } : {}),
    });
  return w;
}

/** a notch or a camera cutout on the side: the play area padded in by that much each side, before the page's own css runs */
async function padSides(page, inset) {
  if (!inset) return;
  await page.addInitScript((css) => document.addEventListener("DOMContentLoaded", () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }), `.play{padding-left:${inset}px!important;padding-right:${inset}px!important}`);
}

/** every piece of the screen, read in one go. with `line` the tip says that first, read before the next frame puts the
 * real one back */
const measure = (page, line = "") => page.evaluate(({ parts, line }) => {
  if (line) document.querySelector("#tip").textContent = line;
  const box = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, right: b.right, bottom: b.bottom, width: b.width, height: b.height }; };
  return {
    jail: box(document.querySelector("#jail")),
    scroll: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
    parts: parts.map((s) => {
      const e = document.querySelector(s);
      return { s, ...box(e), cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 };
    }),
  };
}, { parts: PARTS, line });
const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1;

/** what a phone on its side must hold to: nothing off the screen, cut, on the jail or on another piece */
function fits(m, size, when) {
  expect(m.scroll.w, `${when}: no sideways scroll`).toBeLessThanOrEqual(size.width);
  expect(m.scroll.h, `${when}: no scroll down`).toBeLessThanOrEqual(size.height);
  for (const p of m.parts) {
    expect(p.x >= -0.5 && p.y >= -0.5 && p.right <= size.width + 0.5 && p.bottom <= size.height + 0.5, `${when}: ${p.s} on the screen`).toBe(true);
    expect(p.cut, `${when}: ${p.s} not cut`).toBe(false);
    expect(overlap(p, m.jail), `${when}: ${p.s} off the jail`).toBe(false);
  }
  for (let i = 0; i < m.parts.length; i++)
    for (let j = i + 1; j < m.parts.length; j++)
      expect(overlap(m.parts[i], m.parts[j]), `${when}: ${m.parts[i].s} and ${m.parts[j].s} apart`).toBe(false);
  for (const id of BUTTONS) {
    const b = m.parts.find((p) => p.s === id);
    expect(Math.min(b.width, b.height), `${when}: ${id} at least 44px`).toBeGreaterThanOrEqual(44);
  }
}

for (const size of LANDSCAPE)
  test(`${size.width}x${size.height}${size.inset ? `, ${size.inset}px side insets` : ""}: a phone on its side gives the jail most of the screen, the hud fits round it`, async ({ page, browserName }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await padSides(page, size.inset);
    await page.goto("/");
    await waitFrames(page, 3);
    const fresh = await measure(page);
    const tall = fresh.jail.height / size.height, area = (fresh.jail.width * fresh.jail.height) / (size.width * size.height);
    console.log(`[landscape] ${browserName} ${size.width}x${size.height}${size.inset ? ` inset ${size.inset}` : ""}: jail ${Math.round(fresh.jail.width)}x${Math.round(fresh.jail.height)}, ${Math.round(tall * 100)}% of the height, ${Math.round(area * 100)}% of the screen`);
    // before this layout: 52%, 50% and 41% of the height at 844x390, 667x375 and 568x320. here 73%, 66% and 61%; the
    // bars leave room for a runner whose fonts make the hud a few pixels taller
    expect(tall, "the jail's share of the height").toBeGreaterThanOrEqual(size.tall ?? 0.56);
    expect(area, "the jail's share of the screen").toBeGreaterThanOrEqual(0.54);
    // the jail stays wide: the phone turned sideways sees the desk from the start (first-minutes.spec.js)
    expect(fresh.jail.width, "the jail's width").toBeGreaterThan((size.width - 2 * (size.inset ?? 0)) * 0.9);
    fits(fresh, size, "a fresh game");
    // the longest thing the tip says, on the same frame: the jail does not move for it
    const long = await measure(page, LONGEST);
    fits(long, size, "the longest tip");
    expect(long.jail, "the jail with the longest tip").toEqual(fresh.jail);
    // and the widest numbers the game reaches, with that tip again
    await page.goto("about:blank");
    await seedOnce(page, { "jailbirds:save": JSON.stringify(widest()) });
    await page.goto("/");
    await waitFrames(page, 3);
    await expect(page.locator("#coins b")).toHaveText("19999");
    await expect(page.locator("#crowd b")).toHaveText("16/16");
    await expect(page.locator(".hud .logo [data-crew]"), "the whole crew in the logo").toHaveCount(HELPERS.length + 2);
    const wide = await measure(page, LONGEST);
    fits(wide, size, "the widest numbers");
    expect(wide.jail, "the jail with the widest numbers").toEqual(fresh.jail);
    await page.screenshot({ path: test.info().outputPath(`landscape-${size.width}x${size.height}-${browserName}.png`) });
  });

for (const size of UPRIGHT)
  test(`${size.width}x${size.height}: held upright the hud stays on top and the tip and buttons under the jail`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await waitFrames(page, 3);
    const m = await measure(page);
    const at = (s) => m.parts.find((p) => p.s === s);
    for (const s of [".hud .logo", ".hud .corner", "#coins", "#line", "#crowd", "#rank", "#goal"]) expect(at(s).bottom, `${s} over the jail`).toBeLessThanOrEqual(m.jail.y + 0.5);
    for (const s of ["#tip", ...BUTTONS]) expect(at(s).y, `${s} under the jail`).toBeGreaterThanOrEqual(m.jail.bottom - 0.5);
    expect(m.jail.width, "the jail the full width").toBeGreaterThan(size.width * 0.9);
    // the buttons side by side in one row, as before
    const [a, b, c] = BUTTONS.map(at);
    expect(Math.abs(a.y - b.y) + Math.abs(b.y - c.y)).toBeLessThan(1);
    expect(a.right <= b.x && b.right <= c.x).toBe(true);
    // and main's layout, not the bands a phone on its side gets: the counts on a row under the logo and the version,
    // the tip on a line of its own over the buttons, and the buttons their full size (58px tall on a phone, 68 on an
    // ipad, a third of the row wide), never the bands' 64x48
    for (const s of ["#coins", "#line", "#crowd", "#rank"]) expect(at(s).y, `${s} under the logo`).toBeGreaterThanOrEqual(at(".hud .logo").bottom - 0.5);
    expect(at("#goal").y, "the goal under the counts").toBeGreaterThanOrEqual(at("#rank").bottom - 0.5);
    expect(at("#tip").bottom, "the tip over the buttons").toBeLessThanOrEqual(a.y + 0.5);
    for (const s of BUTTONS) {
      expect(at(s).height, `${s} full height`).toBeGreaterThanOrEqual(58);
      expect(at(s).width, `${s} full width`).toBeGreaterThanOrEqual(100);
    }
  });
