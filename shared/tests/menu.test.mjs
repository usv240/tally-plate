import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { componentFor, foodsIn } from "../foods.mjs";
import { checkMenu, menuToCsv, MOST_MEALS, parseMenu, PRESETS } from "../menu.mjs";

const load = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
const RULES = load("cacfp_rules.json");
const RATES = load("rates.json");
const preset = (id) => PRESETS.find((p) => p.id === id);

test("food names map to the component of the longest name inside them", () => {
  assert.equal(componentFor("apple juice"), "juice");
  assert.equal(componentFor("Baked Chicken"), "meat_alt");
  assert.equal(componentFor("mystery stew"), null);
});

test("every preset survives a trip through its own CSV and JSON", () => {
  for (const p of PRESETS) {
    assert.ok(p.meals.every((m) => m.items.every((i) => i.component || foodsIn(i.name)?.length > 1)), `${p.id}: a food with no component is a listed dish`);
    const csv = parseMenu(menuToCsv(p));
    assert.ok(csv.ok, csv.reason);
    assert.deepEqual(csv.menu.meals, p.meals);
    assert.deepEqual(parseMenu(JSON.stringify(p)).menu, { meals: p.meals, children: 6, tier: "tier_1" });
  }
});

test("the ordinary week has two short lunches, worth $39.72 for six children", () => {
  const { summary } = checkMenu(RULES, RATES, preset("week"));
  assert.equal(summary.toFix, 2);
  assert.equal(summary.atStake, 39.72);
});

test("the snack and vegetable presets show what they say they show", () => {
  assert.deepEqual(checkMenu(RULES, RATES, preset("snacks")).meals.map((m) => m.reimbursable), [false, false, true, true, false]);
  assert.deepEqual(checkMenu(RULES, RATES, preset("swap")).meals.map((m) => m.reimbursable), [true, false, true]);
});

const menu = (...meals) => checkMenu(RULES, RATES, { meals: meals.map(([date, mealType, ...names]) => ({ date, mealType, items: names.map((name) => ({ name })) })) });

test("juice counts at one meal of a day, the one that pays most", () => {
  const { meals, days, summary } = checkMenu(RULES, RATES, preset("juice"));
  assert.deepEqual(meals.slice(0, 3).map((m) => m.reimbursable), [false, true, true]);
  assert.match(meals[0].flags.join(" "), /Juice has already counted once today/);
  assert.equal(meals[0].couldAdd, 10.44, "a breakfast for six children");
  assert.equal(days[0].atStake, 10.44);
  assert.equal(summary.toFix, 1);
  // Without a shared date the two meals are not one day, so nothing is taken away.
  const apart = menu([undefined, "breakfast", "milk", "oatmeal", "orange juice"], [undefined, "lunch", "milk", "turkey sandwich", "peas", "apple juice"]);
  assert.equal(apart.summary.reimbursable, 2);
  assert.deepEqual(apart.days, []);
});

test("a day pays at most two meals and one snack for each child, and says which meal is over", () => {
  const { meals, days, summary } = checkMenu(RULES, RATES, preset("juice"));
  const second = meals.filter((m) => m.date === "2026-12-08");
  assert.deepEqual(second.map((m) => [m.mealType, m.overDailyMaximum]), [["breakfast", true], ["lunch", false], ["snack", false], ["supper", false]]);
  assert.equal(second[0].pays, 0);
  assert.equal(days[1].pays, Math.round(second.reduce((sum, m) => sum + m.pays, 0) * 100) / 100);
  assert.equal(summary.overDailyMaximum, 1);
  assert.equal(summary.wouldBePaid, 71.34);
});

test("a day with no food named as whole grain is raised for a person to check", () => {
  const { days, summary } = checkMenu(RULES, RATES, preset("grains"));
  assert.deepEqual(days.map((d) => Boolean(d.check)), [true, false, true]);
  assert.match(days[0].check, /One grain a day must be whole grain-rich, or the breakfast is not paid/);
  assert.equal(days[0].wholeGrainAtRisk, 10.44, "the cheapest meal with a grain");
  assert.equal(summary.toFix, 0, "it is a check, not a refusal");
  assert.ok(summary.wholeGrainAtRisk > 0);
});

test("a meat alternate takes the grain's place at three breakfasts a week, and no more", () => {
  const eggs = (date) => [date, "breakfast", "milk", "eggs", "banana"];
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].map(eggs);
  assert.deepEqual(menu(...week).meals.map((m) => m.reimbursable), [true, true, true, false]);
  assert.match(menu(...week).meals[3].flags.join(" "), /already replaced the grain at three breakfasts this week/);
  // Sunday belongs to the week before, and the next Monday starts a new one.
  assert.equal(menu(eggs("2026-12-06"), ...week.slice(0, 3), eggs("2026-12-14")).summary.reimbursable, 5);
});

test("a column that names a child is ignored and never comes back", () => {
  const read = parseMenu('date,child,meal,foods\n2026-12-07,"Nia, 2",snack,"crackers; milk"\n');
  assert.ok(read.ok, read.reason);
  assert.ok(!JSON.stringify(checkMenu(RULES, RATES, read.menu)).includes("Nia"));
});

test("a file that cannot be read is refused with a reason", () => {
  assert.match(parseMenu("").reason, /empty/);
  assert.match(parseMenu("{oops").reason, /cannot be read/);
  assert.match(parseMenu("a,b\n1,2").reason, /name the columns/);
  assert.match(parseMenu("meal,foods\nbrunch,milk").reason, /not a meal/);
  assert.match(parseMenu("meal,foods\nlunch,mystery stew").reason, /Line 2: "mystery stew" is not in the food list/);
  assert.match(parseMenu("meal,foods\nlunch,rice: starch").reason, /not a component/);
  assert.match(parseMenu(`meal,foods\n${"snack,milk\n".repeat(MOST_MEALS + 1)}`).reason, /up to 62/);
});
