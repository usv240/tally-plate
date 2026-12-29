// The page's figures for real menus come from the saved run of evals/real_menus.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const run = JSON.parse(readFileSync(new URL("../real-menus.json", import.meta.url), "utf8"));
const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("the real-menus panel says what the saved run found", () => {
  const { realMainMeals: main, samples, proposalReasons } = run;
  assert.equal(run.mealsJudged, run.mealsWritten);
  assert.ok(page.includes(`of ${main.meals} breakfasts and lunches`));
  assert.ok(page.includes(`${main.shortWithMilkAdded} meals`));
  assert.equal(Math.round(main.meals / main.shortWithMilkAdded), 6);
  assert.equal(samples.shortWithMilkAdded, 0);
  assert.ok(page.includes(`0 of ${samples.meals}`));
  assert.ok(page.includes(`${Math.round(run.overall.proposalShare)} in 100`));
  const breakfasts = proposalReasons.filter(([fix]) => /breakfast/.test(fix)).reduce((sum, [, n]) => sum + n, 0);
  assert.ok(page.includes(`${breakfasts} of them breakfasts`));
  assert.ok(page.includes(`sample menus lose ${Math.round(samples.proposalShare)} in 100`));
  assert.ok(page.includes(`${run.menus} weekly menus from ${run.states.length} states`));
});
