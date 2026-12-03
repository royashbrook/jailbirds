import { defineConfig, devices } from "@playwright/test";
const url =
  process.env.GAME_URL || `http://127.0.0.1:${process.env.PORT || 4393}`;
// the phone we design for: an iPhone 13 in portrait (390x844, touch, 3x),
// driven by both engines
const phone = devices["iPhone 13"];
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.js",
  // slow frames on purpose (tests/fixtures.js) make every test take longer in wall time
  timeout: process.env.SLOW_FRAMES || process.env.THROTTLE ? 300000 : 60000,
  workers: 1,
  use: {
    baseURL: url,
    trace: "retain-on-failure",
  },
  projects: [
    // chromium is let start sound without a touch, as a desktop browser may and as this webkit does, so the
    // tap to play screen (#70) stays down and a test can drag from the moment the page opens. the browser
    // that waits for a tap, as her ipad does, is the stand-in in tests/sound.spec.js
    {
      name: "chromium",
      use: { ...phone, browserName: "chromium", launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } },
    },
    {
      name: "webkit",
      use: { ...phone, browserName: "webkit" },
      // Linux WebKit on CI can fail page.goto/page.reload with "WebKit
      // encountered an internal error" before any assertion runs (seen on the
      // house template). One retry on CI covers that class only; chromium keeps zero.
      retries: process.env.CI ? 1 : 0,
    },
  ],
  webServer: process.env.GAME_URL
    ? undefined
    : { command: "npm run preview", url, reuseExistingServer: false },
});
