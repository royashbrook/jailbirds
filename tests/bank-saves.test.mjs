import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { restore, step } from "../src/engine/sim.ts";
import { LEVELS } from "../src/content/jail.ts";

// every save there is, kept: since #70 a collector banks money, so there is no safe. each fixture opens with
// its money, purchases and staff, and what sat in the old safe or in a collector's bag is in the bank, once.
// r3-gym-nurse-desert-rock is a running desert rock world emitted by the part 1 engine (gym and nurse care,
// 14a3991): every pad bought, rank 48, 15000 in hand, then played until a collector held a bag and the safe,
// the gym's pile and the floor all had money on them. a controlled setup, not a player's own save
const FIXTURES = ["v0.1.21-save", "v0.1.155-maxed-pine-hill", "v0.1.155-maxed-desert-rock", "r3-gym-nurse-desert-rock"];
const staff = (w) => w.agents.filter((a) => a.kind !== "agent").map((a) => [a.id, a.kind]);
const people = (w) => w.agents.filter((a) => a.kind === "agent").map((a) => [a.id, a.house, a.slot, a.served]);

for (const name of FIXTURES)
  test(`${name}: money, purchases and staff kept, the old safe and any bag in the bank, once`, () => {
    const raw = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
    const l = LEVELS[raw.level];
    const safe = raw.piles.safe ?? 0, bags = raw.agents.reduce((n, a) => n + (a.cash ?? 0), 0);
    if (name.startsWith("r3")) {
      assert.ok(safe > 0 && bags > 0 && raw.piles.gym >= 0 && raw.floor.length > 0, "the capture has all four");
      assert.ok(raw.bought.includes("gym") && raw.bought.includes("collector"));
    }
    let w = raw;
    for (let i = 0; i < 3; i++) {
      w = restore(JSON.stringify(w), LEVELS);
      assert.ok(w, "it opens");
      assert.equal(w.coins, raw.coins + safe + bags, "in hand, plus the safe, plus the bags");
      assert.equal(w.piles.safe, undefined, "no safe left");
      assert.ok(w.agents.every((a) => a.cash === 0), "no bag left");
      for (const [id, n] of Object.entries(raw.piles)) if (id !== "safe") assert.equal(w.piles[id], n, `the ${id} pile where it was`);
      assert.deepEqual(w.floor, raw.floor, "the floor's coins where they lay");
      assert.deepEqual(w.bought, raw.bought);
      assert.deepEqual(w.paid, raw.paid);
      assert.equal(w.rank, raw.rank);
      assert.deepEqual(staff(w), staff(raw), "every hire kept");
      assert.deepEqual(people(w), people(raw), "everyone in their bed, with their time");
      for (const a of w.agents.filter((a) => a.kind === "collector")) assert.equal(a.banked, 0);
    }
    // and it plays on: a collector, where there is one, banks the money lying about
    const before = w.coins;
    for (let i = 0; i < 60 * 60; i++) step(w, LEVELS, { x: 0, y: 0 });
    assert.ok(w.agents.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y)));
    if (w.agents.some((a) => a.kind === "collector")) {
      assert.ok(w.agents.some((a) => a.kind === "collector" && a.banked > 0), "the collector banked some");
      assert.ok(w.coins > before);
    }
    assert.ok(l);
  });
