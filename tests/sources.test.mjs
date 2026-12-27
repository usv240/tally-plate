// Every verdict says where it comes from: the paragraph of the federal rule and the date the
// rule data was read. A verdict under the proposal names the proposal and no paragraph.
import assert from "node:assert/strict";
import { test } from "node:test";

import { callTool } from "../services/desk/mcp.mjs";
import { PROPOSAL, RULES } from "../sites/desk/shared/rulebook.mjs";
import { PARAGRAPHS, sourceOf } from "../sites/desk/shared/rules.mjs";
import { SponsorStore } from "../sites/sponsor/js/sponsor-store.js";
import { TallyPage } from "../sites/tally/script.js";
import { DemoModel } from "../sites/tally/shared/demo_model.mjs";

const NOON = () => new Date(2026, 11, 23, 12, 0, 0);
function memory() {
  const values = new Map();
  return { getItem: (k) => (values.has(k) ? values.get(k) : null), setItem: (k, v) => values.set(k, String(v)), removeItem: (k) => values.delete(k) };
}
const food = (name, component) => ({ name, component });
const LUNCH = [food("milk", "milk"), food("chicken", "meat_alt"), food("brown rice", "grain"), food("green beans", "vegetable"), food("orange slices", "fruit")];

test("each meal has its paragraph of 7 CFR 226.20, with the date the rule was read", () => {
  assert.deepEqual(PARAGRAPHS, { breakfast: "7 CFR 226.20(c)(1)", lunch: "7 CFR 226.20(c)(2)", supper: "7 CFR 226.20(c)(2)", snack: "7 CFR 226.20(c)(3)" });
  assert.equal(sourceOf(RULES, "lunch"), "7 CFR 226.20(c)(2), as in force December 22, 2026");
  assert.equal(sourceOf(RULES, "snack"), "7 CFR 226.20(c)(3), as in force December 22, 2026");
  // The date is the one the rule data itself gives.
  assert.ok(RULES.source.includes("as in force December 22, 2026"));
});

test("a rulebook that is not in force is named by its own source, with no paragraph and no link", () => {
  assert.equal(sourceOf(PROPOSAL, "lunch"), "USDA proposed rule, 91 FR 79788, December 4, 2026");
  assert.equal(sourceOf({ source: "" }, "lunch"), "");
});

test("Tally's verdict, the script's answer, the sponsor's pre-check and the rulebook's tool all name the paragraph", () => {
  const check = new TallyPage({ storage: memory(), now: NOON }).checkMeal({ items: LUNCH, mealType: "lunch" });
  assert.equal(check.rule.paragraph, "7 CFR 226.20(c)(2), as in force December 22, 2026");
  assert.equal(check.rule.version, RULES.version);
  assert.match(DemoModel.checkAnswer(check, []), /Judged by this page's code under meal pattern 2026-12, from 7 CFR 226\.20\(c\)\(2\), as in force December 22, 2026\.$/);

  const sponsor = new SponsorStore({ storage: memory(), now: NOON }).precheckMeal({ items: LUNCH.slice(0, 2), mealType: "snack" });
  assert.equal(sponsor.rule.paragraph, "7 CFR 226.20(c)(3), as in force December 22, 2026");

  const desk = callTool("check_components", { mealType: "breakfast", items: [{ name: "milk" }, { name: "oatmeal" }, { name: "banana" }] }).structuredContent;
  assert.equal(desk.rule.paragraph, "7 CFR 226.20(c)(1), as in force December 22, 2026");
  const proposed = callTool("check_components", { mealType: "breakfast", items: [{ name: "milk" }, { name: "oatmeal" }, { name: "banana" }], rulebook: "proposed_2028" }).structuredContent;
  assert.equal(proposed.rule.paragraph, undefined);
  assert.match(proposed.rule.source, /proposed rule/);
});

test("the page shows the source under the answer", async () => {
  const { readFileSync } = await import("node:fs");
  const view = readFileSync(new URL("../sites/tally/view.js", import.meta.url), "utf8");
  assert.ok(view.includes("`${explanation} Source: ${rule.paragraph}. Rule data version ${rule.version}.`"));
});
