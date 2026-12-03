import { test, expect } from "./fixtures.js";
import { byId, inmates, line, me, queued, squabbleAt, state, untilSim, waitSim, walkTo } from "./helpers.js";

// the music and the sounds, through a stand-in for web audio: it makes no noise,
// it writes down every context made, every sound started, every suspend and resume.
// what the player does with it is tests/sound.test.mjs; this is the page's wiring.
// it is a browser that starts sound only on a touch, as an ipad does: the game's ask as it opens is
// refused, so here the tap to play screen (#70) comes up a moment after the page opens.
function fakeAudio() {
  const log = { made: 0, starts: 0, suspends: 0, resumes: 0, state: "none", refuse: false };
  window.__audio = log;
  const param = (v = 0) => {
    const p = { value: v };
    for (const name of ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "setTargetAtTime", "cancelScheduledValues"]) p[name] = () => p;
    return p;
  };
  const node = (extra = {}) => ({ connect: (n) => n, disconnect() {}, ...extra });
  const source = (extra) => node({ onended: null, start: () => void log.starts++, stop() {}, ...extra });
  window.AudioContext = class {
    constructor() {
      log.made++;
      this.state = log.state = "suspended";
      this.sampleRate = 44100;
      this.destination = node();
      this.onstatechange = null;
      this.t0 = performance.now();
    }
    get currentTime() {
      return (performance.now() - this.t0) / 1000;
    }
    resume() {
      log.resumes++;
      // sound starts only while an event is handled (a touch, a click, a key, coming back into sight), never as
      // the page opens; and `refuse` is a browser that will not start it on this touch, as an ipad on a drag.
      // asked then, it never answers
      if (!window.event || log.refuse) return new Promise(() => {});
      this.state = log.state = "running";
      return Promise.resolve();
    }
    suspend() {
      log.suspends++;
      this.state = log.state = "suspended";
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
    createGain() {
      return node({ gain: param(1) });
    }
    createDynamicsCompressor() {
      return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
    }
    createBiquadFilter() {
      return node({ type: "lowpass", frequency: param(), Q: param() });
    }
    createBuffer(_channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return source({ buffer: null, loop: false });
    }
    createOscillator() {
      return source({ type: "sine", frequency: param(440) });
    }
  };
  delete window.webkitAudioContext;
}
const audio = (page) => page.evaluate(() => ({ ...window.__audio }));
const sound = (page) => page.evaluate(() => window.__jailbirds.sound());
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("jailbirds:sound")));
const keep = (page, value) => page.addInitScript((v) => localStorage.setItem("jailbirds:sound", JSON.stringify(v)), value);
async function tapJail(page) {
  const box = await page.locator("#jail").boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
const screen = (page) => page.locator("#tap-to-play");
/** the tap to play screen is up: one tap on it, and it is gone */
async function tapToPlay(page) {
  await expect(screen(page)).toBeVisible();
  await tapJail(page);
  await expect(screen(page)).toBeHidden();
}
const setHidden = (page, hidden) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
const DESK = { x: 140, y: 584 }, CORRIDOR = { x: 140, y: 540 }, OUT = { x: 228, y: 680 };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(fakeAudio);
});

test("music and sounds are on from the start, wait for the first tap, and the tune plays on under a sheet", async ({ page }) => {
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 30, 2, "the game to run a while");
  // asked for once as the page opens (#70), and refused here: no touch yet, nothing sounds
  expect(await audio(page)).toMatchObject({ made: 1, resumes: 1, starts: 0, state: "suspended" });
  expect(await sound(page)).toMatchObject({ music: true, sfx: true, state: "suspended", tune: false, steps: 0, pace: 1, trouble: false });
  await tapJail(page);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  expect(await audio(page)).toMatchObject({ made: 1, state: "running" });
  await page.click("#about");
  await expect(page.locator("#music")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#music")).toHaveText("music: on");
  await expect(page.locator("#sounds")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#sounds")).toHaveText("sounds: on");
  // the jail holds still under the sheet, the tune does not
  const { steps } = await sound(page);
  await expect.poll(() => sound(page).then((s) => s.steps)).toBeGreaterThan(steps + 2);
  expect((await audio(page)).made).toBe(1);
});

// #70: "whenever i join in the app its all no sound on me but then a second later its sound on again". she
// walks by dragging, so her first touch is a finger held down and moved. sound used to be asked for only once
// a finger lifted (and an ipad may refuse the lift of a drag), so a walk begun at launch was silent. now the
// finger going down asks at once, and every touch after asks again until the audio runs
test("a walk begun at launch asks for sound as the finger goes down, not only once it lifts", async ({ page }) => {
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 1, "the game to start");
  expect(await audio(page)).toMatchObject({ made: 1, resumes: 1, starts: 0, state: "suspended" });
  // a finger down on the jail, held there for a second of game time: no lift yet
  // (what reaches the page as a finger lands: a touch start and a touch pointer down, nothing lifted)
  await page.evaluate(() => {
    dispatchEvent(new Event("touchstart"));
    dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", isPrimary: true }));
  });
  await expect.poll(() => audio(page)).toMatchObject({ made: 1, state: "running" });
  await waitSim(page, 1);
  expect((await sound(page)).tune, "the tune is on under the walk").toBe(true);
  // and the menu says so, never off
  await page.click("#about");
  await expect(page.locator("#music")).toHaveText("music: on");
  await expect(page.locator("#sounds")).toHaveText("sounds: on");
});

test("every touch boundary asks for sound: a finger going down, of any kind, as well as lifting, a click and a key", async ({ page }) => {
  const asks = [
    () => dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch" })),
    () => dispatchEvent(new PointerEvent("pointerdown", { pointerType: "pen" })),
    () => dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })),
    () => dispatchEvent(new Event("touchstart")),
    () => dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch" })),
    () => dispatchEvent(new Event("touchend")),
    () => dispatchEvent(new MouseEvent("click")),
    () => dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" })),
  ];
  await page.goto("/");
  for (const ask of asks) {
    await page.reload();
    expect(await audio(page), String(ask)).toMatchObject({ made: 1, resumes: 1, starts: 0, state: "suspended" });
    await page.evaluate(ask);
    await expect.poll(() => audio(page), String(ask)).toMatchObject({ made: 1, state: "running" });
  }
});

// #70, tested on her ipad: a drag or its lift never starts sound there, only a tap does (webkit bug 248265). so
// while sound is wanted and the audio waits for a touch, a tap to play screen asks for that one tap
test("with sound wanted and the audio waiting, a tap to play screen covers the jail; one tap starts the sound, takes it away and walks nobody", async ({ page }) => {
  await page.goto("/");
  await expect(screen(page)).toBeVisible();
  await expect(screen(page)).toContainText("tap to play!");
  expect(await screen(page).boundingBox()).toEqual(await page.locator(".surface").boundingBox());
  expect(await audio(page)).toMatchObject({ made: 1, resumes: 1, starts: 0, state: "suspended" });
  const from = await me(page);
  // the tap lands off to one side of the jail, where a finger down would start a walk
  const box = await page.locator("#jail").boundingBox();
  await page.touchscreen.tap(box.x + box.width / 4, box.y + box.height / 2);
  await expect(screen(page)).toBeHidden();
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  expect(await audio(page)).toMatchObject({ made: 1, state: "running" });
  await expect(page.locator("dialog")).toHaveCount(0);
  // and it stays away, and the warden never moved
  await waitSim(page, 1);
  await expect(screen(page)).toBeHidden();
  const after = await me(page);
  expect([after.x, after.y]).toEqual([from.x, from.y]);
});

test("the buttons below stay free under the tap to play screen: menu opens, and its tap starts the sound, so the screen goes", async ({ page }) => {
  await page.goto("/");
  await expect(screen(page)).toBeVisible();
  for (const id of ["#about", "#map", "#camera"]) {
    const b = await page.locator(id).boundingBox();
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.id, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    expect(hit, id).toBe(id.slice(1));
  }
  await page.locator("#about").tap();
  await expect(page.locator("#music")).toHaveText("music: on");
  await expect.poll(() => audio(page)).toMatchObject({ made: 1, state: "running" });
  await expect(screen(page)).toHaveCount(0);
});

test("music alone or sounds alone bring up the tap to play screen; with both off it never shows and no audio is made", async ({ page }) => {
  await keep(page, { music: true, sfx: false });
  await page.goto("/");
  await expect(screen(page)).toBeVisible();
  await keep(page, { music: false, sfx: true });
  await page.reload();
  await expect(screen(page)).toBeVisible();
  await keep(page, { music: false, sfx: false });
  await page.reload();
  await waitSim(page, 2);
  await expect(screen(page)).toHaveCount(0);
  expect(await audio(page)).toMatchObject({ made: 0, resumes: 0 });
});

test("a drag on the tap to play screen walks nobody, and nor do the walk keys", async ({ page }) => {
  // this browser, like her ipad, will not start sound on a drag
  await page.addInitScript(() => (window.__audio.refuse = true));
  await page.goto("/");
  await expect(screen(page)).toBeVisible();
  const from = await me(page);
  await page.keyboard.down("ArrowLeft");
  await waitSim(page, 1);
  await page.keyboard.up("ArrowLeft");
  const keyed = await me(page);
  expect([keyed.x, keyed.y]).toEqual([from.x, from.y]);
  await expect(screen(page)).toBeVisible();
  const box = await page.locator("#jail").boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y, { steps: 3 });
  await waitSim(page, 1);
  await expect(screen(page), "the drag did not start the sound, so the screen is still up").toBeVisible();
  const held = await me(page);
  await page.mouse.up();
  await waitSim(page, 0.5);
  const after = await me(page);
  expect([held.x, held.y]).toEqual([from.x, from.y]);
  expect([after.x, after.y]).toEqual([from.x, from.y]);
  expect((await audio(page)).state).toBe("suspended");
});

test("back from the home screen: the tap to play screen comes back if the sound did not, and not if it did", async ({ page }) => {
  await page.goto("/");
  await tapToPlay(page);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  // away and back, and this time the browser will not start the sound without a tap
  await page.evaluate(() => (window.__audio.refuse = true));
  await setHidden(page, true);
  expect(await audio(page)).toMatchObject({ state: "suspended", suspends: 1 });
  await setHidden(page, false);
  await expect(screen(page)).toBeVisible();
  await page.evaluate(() => (window.__audio.refuse = false));
  await tapToPlay(page);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  // away and back again, and the sound comes back by itself: the screen never shows, not even for a moment
  await page.evaluate(() => {
    window.__shown = 0;
    new MutationObserver(() => {
      if (document.getElementById("tap-to-play")) window.__shown++;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await setHidden(page, true);
  await setHidden(page, false);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  await waitSim(page, 1);
  expect(await page.evaluate(() => window.__shown)).toBe(0);
  await expect(screen(page)).toHaveCount(0);
});

test("with sounds alone a check-in at the desk is heard and no tune plays; sounds off, and nothing more is", async ({ page }) => {
  await keep(page, { music: false, sfx: true });
  await page.goto("/");
  const s0 = await untilSim(page, (s) => queued(s).length === 3, 20, "the first bus to queue up");
  const first = queued(s0).map((a) => a.id);
  // this browser waits for a touch, so the tap to play screen is up: she taps it, then walks
  await tapToPlay(page);
  await walkTo(page, CORRIDOR);
  await walkTo(page, DESK);
  await untilSim(page, (s) => first.every((id) => byId(s, id)?.state === "ready"), 5, "the first three checked in");
  const heard = await sound(page);
  const dressed = inmates(await state(page)).filter((a) => a.tags.includes("uniform")).length;
  expect(heard).toMatchObject({ music: false, sfx: true, state: "running", tune: false, steps: 0 });
  // heard once for each, or less when two came inside a tenth of a second: never more than there were
  expect(heard.cues.checkin).toBeGreaterThanOrEqual(1);
  expect(heard.cues.checkin).toBeLessThanOrEqual(dressed);
  expect((await audio(page)).starts).toBeGreaterThan(0);

  await page.click("#about");
  await page.click("#sounds");
  await expect(page.locator("#sounds")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("#sounds")).toHaveText("sounds: off");
  expect(await audio(page)).toMatchObject({ state: "suspended", suspends: 1 });
  const quiet = await sound(page), starts = (await audio(page)).starts;
  await page.click("#close");
  await walkTo(page, OUT);
  await untilSim(page, (s) => line(s).length === 2, 3, "two to follow");
  expect((await sound(page)).cues).toEqual(quiet.cues);
  expect((await audio(page)).starts).toBe(starts);
});

test("both switches off survive a reload and make no audio at all; each one on again is heard", async ({ page }) => {
  await page.goto("/");
  await tapJail(page);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  await page.click("#about");
  await page.click("#music");
  await expect(page.locator("#music")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("#music")).toHaveText("music: off");
  expect(await sound(page)).toMatchObject({ music: false, sfx: true, state: "running", tune: false });
  expect(await kept(page)).toEqual({ music: false, sfx: true });
  const { steps } = await sound(page);
  await page.waitForTimeout(400);
  expect((await sound(page)).steps).toBe(steps);
  await page.click("#sounds");
  expect(await audio(page)).toMatchObject({ state: "suspended", suspends: 1 });
  expect(await kept(page)).toEqual({ music: false, sfx: false });

  await page.reload();
  await page.click("#about");
  await expect(page.locator("#music")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("#sounds")).toHaveAttribute("aria-checked", "false");
  await page.click("#close");
  await tapJail(page);
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(200);
  expect(await audio(page)).toMatchObject({ made: 0, starts: 0 });

  // sounds on says so with a coin, and still no tune
  await page.click("#about");
  await page.click("#sounds");
  await expect.poll(() => sound(page).then((s) => s.cues.coin)).toBe(1);
  expect(await sound(page)).toMatchObject({ music: false, sfx: true, state: "running", tune: false, steps: 0 });
  expect(await audio(page)).toMatchObject({ made: 1 });
  expect(await kept(page)).toEqual({ music: false, sfx: true });
  await page.click("#music");
  await expect.poll(() => sound(page).then((s) => s.steps)).toBeGreaterThan(0);
  expect(await sound(page)).toMatchObject({ music: true, tune: true });
  expect(await kept(page)).toEqual({ music: true, sfx: true });
  expect((await audio(page)).made).toBe(1);
});

test("music alone plays the tune and no cue, from a reload on", async ({ page }) => {
  await keep(page, { music: true, sfx: false });
  await page.goto("/");
  await tapJail(page);
  await expect.poll(() => sound(page).then((s) => s.steps)).toBeGreaterThan(2);
  await page.click("#about");
  await expect(page.locator("#music")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#sounds")).toHaveAttribute("aria-checked", "false");
  await page.click("#close");
  // the bus pulls in and three walk to the desk: a ride and more to hear, were sounds on
  await untilSim(page, (s) => queued(s).length === 3, 20, "the first bus to queue up");
  expect(await sound(page)).toMatchObject({ music: true, sfx: false, tune: true, cues: {} });
});

test("a hidden page goes quiet at once and picks up on return; so does a page left and come back to", async ({ page }) => {
  await page.goto("/");
  await tapJail(page);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  await setHidden(page, true);
  expect(await audio(page)).toMatchObject({ state: "suspended", suspends: 1 });
  expect((await sound(page)).tune).toBe(false);
  await setHidden(page, false);
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  expect((await audio(page)).state).toBe("running");
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  expect(await audio(page)).toMatchObject({ state: "suspended", suspends: 2 });
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect.poll(() => sound(page).then((s) => s.tune)).toBe(true);
  expect(await audio(page)).toMatchObject({ made: 1, state: "running" });
});

test("the tune takes on its alarm while there is a squabble, and drops it once the warden calms it", async ({ page }) => {
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 1, "the game to start");
  expect((await sound(page)).trouble).toBe(false);
  const world = await state(page);
  // the same jail, saved with a squabble right where the warden stands
  const { x, y } = world.agents[0];
  await page.addInitScript((save) => {
    // an old save, on a device with no map yet: it is moved over as the page opens
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", save);
  }, JSON.stringify((({ others, ...q }) => ({ ...world, ...q, agents: [world.agents[0], ...others] }))(squabbleAt(world, { x, y }))));
  await page.reload();
  await untilSim(page, (s) => s.steps > world.steps + 2 && s.alert !== null, 1, "the squabble to be on");
  expect((await sound(page)).trouble).toBe(true);
  await untilSim(page, (s) => s.alert === null && s.settled > world.settled, 10, "the warden to calm it");
  await expect.poll(() => sound(page).then((s) => s.trouble)).toBe(false);
});

test("the tune hurries while the skates are on", async ({ page }) => {
  await page.goto("/");
  await untilSim(page, (s) => s.steps > 5, 1, "the game to start");
  expect((await sound(page)).pace).toBe(1);
  const world = await state(page);
  // the same jail, saved with a minute of skates still to run
  await page.addInitScript((save) => {
    // an old save, on a device with no map yet: it is moved over as the page opens
    localStorage.removeItem("jailbirds:map");
    localStorage.setItem("jailbirds:save", save);
  }, JSON.stringify({ ...world, boosted: 60 }));
  await page.reload();
  await untilSim(page, (s) => s.steps > world.steps + 5 && s.boosted > 0, 1, "the skates to be on");
  expect((await sound(page)).pace).toBe(1.12);
});
