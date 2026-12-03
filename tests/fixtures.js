import { test as base, expect } from "@playwright/test";

// browser tests are quiet, in every engine: webkit on a mac plays to the real speakers. each page gets
// this before its own scripts: a live AudioContext hands out a silent gain as its destination, joined to
// the real one, so the game's sound still runs and the speakers get zeros. tests only, never the game
export function quiet() {
  if (window.__quiet || typeof AudioContext === "undefined") return;
  const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "destination").get;
  const silent = new WeakMap(), outputs = new WeakSet();
  window.__quiet = { loud: 0, through: 0 };
  Object.defineProperty(AudioContext.prototype, "destination", {
    configurable: true,
    get() {
      let gain = silent.get(this);
      if (!gain) {
        gain = this.createGain();
        gain.gain.value = 0;
        silent.set(this, gain);
        outputs.add(gain);
        gain.connect(real.call(this));
      }
      return gain;
    },
  });
  // and a test browser is one that lets a page start its sound by itself: the audio says it is running as soon
  // as it is made, in every engine, however slow the engine is to start it. so the tap to play screen (#70)
  // never comes up under a test, which drags from the moment the page opens. audio the page puts to sleep
  // says so until the page asks again. tests/sound.spec.js swaps in its own audio, a browser that waits for a tap
  const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "state").get;
  const { suspend, resume } = AudioContext.prototype;
  const asleep = new WeakSet();
  Object.defineProperty(AudioContext.prototype, "state", {
    configurable: true,
    get() {
      const s = state.call(this);
      return s === "closed" || asleep.has(this) ? s : "running";
    },
  });
  AudioContext.prototype.suspend = function (...args) {
    asleep.add(this);
    return suspend.apply(this, args);
  };
  AudioContext.prototype.resume = function (...args) {
    asleep.delete(this);
    resume.apply(this, args).catch(() => {});
    return Promise.resolve();
  };
  // what reaches the silent gains, and anything that still reaches the speakers some other way, is
  // counted, so a test can show a page played and made no sound
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...rest) {
    if (outputs.has(target)) window.__quiet.through++;
    if (target instanceof AudioDestinationNode && target.context instanceof AudioContext && !outputs.has(this)) window.__quiet.loud++;
    return connect.call(this, target, ...rest);
  };
}

// a hosted ci runner has no gpu, so frames come slowly. two ways to get that here:
//   SLOW_FRAMES=ms  every animation frame waits ms first (both engines)
//   THROTTLE=n      devtools cpu throttling, n times slower (chromium only)
// the specs wait on what the game has done, never on how long the wall clock took.
const SLOW = Number(process.env.SLOW_FRAMES || 0);
function slowFrames(ms) {
  // counted, so a test can see each page is slowed once and only once
  window.__slowFrames = (window.__slowFrames ?? 0) + 1;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => setTimeout(() => raf(cb), ms);
}
export const test = base.extend({
  // pages from the default context
  context: async ({ context }, use) => {
    await context.addInitScript(quiet);
    await use(context);
  },
  // and every context made through the browser, a test's own and the default one alike (playwright makes
  // the default context this way too): quiet, and slowed here, once, so every page gets the same frames
  browser: [
    async ({ browser }, use) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args) => {
        const context = await newContext(...args);
        await context.addInitScript(quiet);
        if (SLOW > 0) await context.addInitScript(slowFrames, SLOW);
        return context;
      };
      await use(browser);
    },
    { scope: "worker" },
  ],
  page: async ({ page, browserName }, use) => {
    const rate = Number(process.env.THROTTLE || 0);
    if (rate > 1 && browserName === "chromium") {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    }
    await use(page);
  },
});
export { expect };
