import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// the checks and the deploy run in the playwright image, which has the browsers in it.
// the image has to be the one for the playwright this repo tests with, or no browser is found
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const want = JSON.parse(read("package.json")).devDependencies["@playwright/test"];

for (const name of ["check", "deploy"]) {
  test(`the ${name} job runs in the image for playwright ${want}, with a time limit and no install`, () => {
    const yml = read(`.github/workflows/${name}.yml`);
    assert.deepEqual(yml.match(/^ +image: .*$/gm), [`      image: mcr.microsoft.com/playwright:v${want}-noble`]);
    // the suite takes up to 44 minutes on a hosted runner: room over that, and still far under the 6 hour default
    const limit = Number(yml.match(/^    timeout-minutes: (\d+)$/m)?.[1]);
    assert.ok(limit >= 60 && limit <= 90, `a limit of ${limit} minutes`);
    assert.doesNotMatch(yml, /playwright install/);
  });
}
