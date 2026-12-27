// Ported from Tally's tests/test_claim.py. Run with: node --test shared/tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { claimDay, claimDifference, juiceLosers, lostValue, monthLines, rateFor } from "../claim.mjs";

const rates = JSON.parse(readFileSync(new URL("../rates.json", import.meta.url), "utf8"));

const [B, L, S, SN] = ["breakfast", "lunch", "supper", "snack"];

test("rates match the published 2026-2027 table", () => {
  // These are the numbers the impact claim rests on, so they are asserted, not assumed.
  const t1 = rates.day_care_home.tier_1;
  assert.deepEqual([t1.breakfast, t1.lunch, t1.snack], [1.74, 3.31, 0.98]);
  const t2 = rates.day_care_home.tier_2;
  assert.deepEqual([t2.breakfast, t2.lunch, t2.snack], [0.62, 1.99, 0.27]);
  assert.equal(rates.effective_from, "2026-07-01");
});

test("a normal day pays breakfast, lunch and one snack", () => {
  const d = claimDay(rates, [B, L, SN], "tier_1");
  assert.equal(d.amount, 6.03);
  assert.deepEqual(d.dropped, []);
});

test("daily maximum drops the least valuable extra", () => {
  // Three meals and two snacks were served. The programme pays for two meals and one snack.
  const d = claimDay(rates, [B, L, S, SN, SN], "tier_1");
  assert.deepEqual([...d.claimed].sort(), ["lunch", "snack", "supper"]);
  assert.equal(d.amount, 7.6);
  assert.deepEqual([...d.dropped].sort(), ["breakfast", "snack"]);
});

test("one meal and two snacks wins when that is worth more", () => {
  const d = claimDay(rates, [B, SN, SN], "tier_1");
  assert.equal(d.amount, 3.7);
  assert.deepEqual(d.dropped, []);
});

test("tier two pays less for the same day", () => {
  assert.ok(claimDay(rates, [B, L, SN], "tier_2").amount < claimDay(rates, [B, L, SN], "tier_1").amount);
});

test("month totals match a hand calculation", () => {
  const days = Array.from({ length: 20 }, () => claimDay(rates, [B, L, SN], "tier_1"));
  const { lines, total } = monthLines(rates, days, "tier_1");
  assert.deepEqual(Object.fromEntries(lines.map((l) => [l.mealType, l.count])), {
    breakfast: 20,
    lunch: 20,
    snack: 20,
  });
  assert.equal(total, 120.6);
});

test("the monthly loss figure quoted on the landing page", () => {
  // One lunch a day that fails the log, six children, 22 serving days, is 436.92 dollars.
  assert.equal(lostValue(rates, [[L, 6 * 22]], "tier_1"), 436.92);
});

test("the wrong yogurt answer costs 194.04 a month", () => {
  // A snack a day, nine children, 22 days, tier 1.
  assert.equal(lostValue(rates, [[SN, 9 * 22]], "tier_1"), 194.04);
});

test("a lost snack a day costs 129.36", () => {
  assert.equal(lostValue(rates, [[SN, 6 * 22]], "tier_1"), 129.36);
});

test("rate lookup", () => {
  assert.equal(rateFor(rates, L, "tier_1"), 3.31);
  assert.equal(rateFor(rates, SN, "tier_2"), 0.27);
});

test("empty day is worth nothing", () => {
  const d = claimDay(rates, [], "tier_1");
  assert.equal(d.amount, 0);
  assert.deepEqual(d.claimed, []);
});

// Made-up values. The conformance check and partner sites send these.

test("an unknown tier is refused with a reason", () => {
  assert.throws(() => claimDay(rates, [B], "tier_9"), /Unknown tier/);
});

test("an unknown meal is refused with a reason", () => {
  assert.throws(() => rateFor(rates, "brunch", "tier_1"), /Unknown meal/);
});

test("a served list with unknown entries only claims the real meals", () => {
  const d = claimDay(rates, [B, "brunch", SN], "tier_1");
  assert.deepEqual([...d.claimed].sort(), ["breakfast", "snack"]);
  assert.deepEqual(d.dropped, ["brunch"]);
  assert.equal(d.amount, 2.72);
});

test("when several meals rest on juice, the best-paid one keeps it", () => {
  const breakfast = { mealType: "breakfast", onJuice: true };
  const lunch = { mealType: "lunch", onJuice: true };
  const snack = { mealType: "snack", onJuice: false };
  assert.deepEqual([...juiceLosers(rates, [breakfast, lunch, snack], "tier_1")], [breakfast]);
  assert.equal(juiceLosers(rates, [lunch, snack], "tier_1").size, 0);
  const first = { mealType: "snack", onJuice: true };
  const second = { mealType: "snack", onJuice: true };
  assert.deepEqual([...juiceLosers(rates, [first, second], "tier_1")], [second], "of two equal meals the first keeps it");
});

test("a claim a model rewrote is told apart from the one the page sealed", () => {
  const sealed = { month: "2026-11", tier: "tier_1", breakfasts: 126, lunches: 114, suppers: 0, snacks: 126, amount: 720.06 };
  const { amount, ...request } = { ...sealed, expectedAmount: sealed.amount };
  assert.equal(claimDifference(request, sealed), null);
  assert.deepEqual(claimDifference({ ...request, lunches: 126 }, sealed), { field: "lunches", asked: 126, kept: 114 });
  assert.deepEqual(claimDifference({ ...request, expectedAmount: 759.78 }, sealed), { field: "total", asked: 759.78, kept: 720.06 });
  assert.equal(claimDifference({ ...request, expectedAmount: amount + 1e-9 }, sealed), null, "cents, not floating point");
  assert.equal(claimDifference({ ...request, tier: "tier_2" }, sealed).field, "tier");
});
