// The rules an answer lights up on the page, and the month a visitor works out there.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { rulesUsed } from "../evidence.js";
import { monthPay } from "../month-pay.js";

const call = (name, args, more = {}) => ({ kind: "mcp_call", phase: "end", method: "tools/call", args: { name, arguments: args }, ...more });
const ids = (...events) => rulesUsed(events).map(({ id }) => id);

test("the rules an answer used are read from its tool calls, once each and in order", () => {
  assert.deepEqual(ids(call("meal_pattern", { mealType: "lunch", ageGroup: "1-2" })), ["rule-lunch", "milk-1-2"]);
  assert.deepEqual(
    ids(call("check_menu", { meals: [{ mealType: "snack" }, { mealType: "lunch" }, { mealType: "snack" }] })),
    ["rule-snack", "rule-lunch"],
  );
  assert.deepEqual(ids(call("payment_rate", { mealType: "lunch", tier: "tier_2", count: 40 })), ["rate-lunch"]);
  assert.deepEqual(ids(call("claim_day", { served: ["breakfast", "lunch"] })), ["daily-limit", "rate-breakfast", "rate-lunch"]);
  assert.deepEqual(ids(call("rule_version"), call("proposed_changes")), ["version-line", "stages"]);
  assert.deepEqual(ids(call("check_components", { mealType: "breakfast", rulebook: "proposed_2028" })), ["rule-breakfast", "stage-proposed_2028"]);
});

test("a failed call, a list of tools, and a name the page has no rule for light nothing up", () => {
  assert.deepEqual(ids(call("meal_pattern", { mealType: "lunch" }, { status: "error" })), []);
  assert.deepEqual(ids(call("meal_pattern", { mealType: "lunch" }, { phase: "start" })), []);
  assert.deepEqual(ids({ kind: "mcp_call", phase: "end", method: "tools/list", args: {} }), []);
  // These words come from a model, so they only count when they name a rule on the page.
  assert.deepEqual(ids(call("meal_pattern", { mealType: "<img onerror=x>", ageGroup: "../../etc" }), call("check_menu", { meals: "all" })), []);
  assert.deepEqual(ids(call("check_components", { mealType: "lunch", rulebook: "proposed_1999" })), ["rule-lunch"]);
  assert.deepEqual(ids(call("meal_pattern")), []);
});

test("every fixed rule an answer can light up is on the page", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const id of ids(call("rule_version"), call("claim_day", {}), call("proposed_changes"))) {
    assert.ok(page.includes(`id="${id}"`), id);
  }
});

test("a month is children times days times the rate, to the cent", () => {
  assert.deepEqual(monthPay({ children: 6, meal: "lunch", days: 20, tier: "tier_1" }), { meals: 120, rate: 3.31, amount: 397.2 });
  assert.equal(monthPay({ children: 6, meal: "lunch", days: 20, tier: "tier_2" }).amount, 238.8);
  assert.equal(monthPay({ children: 7, meal: "snack", days: 23, tier: "tier_2" }).amount, 43.47);
});

test("a month with no children, too many days or half a child has no answer", () => {
  for (const wrong of [{ children: 0 }, { children: 61 }, { days: 32 }, { days: 0 }, { children: 2.5 }, { children: Number.NaN }]) {
    assert.equal(monthPay({ children: 6, meal: "lunch", days: 20, tier: "tier_1", ...wrong }), null, JSON.stringify(wrong));
  }
});
