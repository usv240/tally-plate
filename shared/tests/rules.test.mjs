// Ported from Tally's tests/test_rules.py. Run with: node --test shared/tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AgeGroup, Component, MealType, ageGroupFor, allergyConflicts, checkMeal, tallyOf, validateMealInput } from "../rules.mjs";

const rules = JSON.parse(readFileSync(new URL("../cacfp_rules.json", import.meta.url), "utf8"));

const TODDLER = [AgeGroup.A1_2];
const PRESCHOOL = [AgeGroup.A3_5];
const MIXED = [AgeGroup.A1_2, AgeGroup.A3_5];

const item = (name, component) => ({ name, component, confidence: 0.95 });

const MILK = item("milk", Component.MILK);
const BANANA = item("banana", Component.FRUIT);
const OATMEAL = item("oatmeal", Component.GRAIN);
const CRACKERS = item("whole grain crackers", Component.GRAIN);
const APPLE = item("apple slices", Component.FRUIT);
const CHICKEN = item("chicken", Component.MEAT_ALT);
const RICE = item("brown rice", Component.GRAIN);
const BEANS = item("green beans", Component.VEGETABLE);
const ORANGE = item("orange slices", Component.FRUIT);
const JUICE = item("apple juice", Component.JUICE);
const YOGURT = item("yogurt", Component.MEAT_ALT);
const CARROTS = item("carrot sticks", Component.VEGETABLE);
const PEAR = item("pear", Component.FRUIT);

const check = (items, mealType, ageGroups, extra = {}) => checkMeal(rules, { items, mealType, ageGroups, ...extra });

test("rules file loads and is versioned", () => {
  assert.ok(rules.version);
  assert.deepEqual(Object.keys(rules.meals).sort(), ["breakfast", "lunch", "snack", "supper"]);
});

// Breakfast

test("breakfast qualifies", () => {
  const v = check([MILK, BANANA, OATMEAL], MealType.BREAKFAST, MIXED);
  assert.equal(v.reimbursable, true);
  assert.deepEqual(v.missing, []);
  assert.ok(v.ruleVersion);
});

test("breakfast missing milk names the fix", () => {
  const v = check([BANANA, OATMEAL], MealType.BREAKFAST, MIXED);
  assert.equal(v.reimbursable, false);
  assert.deepEqual(v.missing, [Component.MILK]);
  assert.match(v.smallestFix.toLowerCase(), /milk/);
});

test("breakfast accepts a meat alternate instead of grain", () => {
  const v = check([MILK, BANANA, YOGURT], MealType.BREAKFAST, PRESCHOOL);
  assert.equal(v.reimbursable, true);
  assert.ok(v.flags.some((f) => f.includes("meat or meat alternate is replacing the grain")));
});

test("breakfast vegetable satisfies the fruit or vegetable slot", () => {
  assert.equal(check([MILK, OATMEAL, BEANS], MealType.BREAKFAST, PRESCHOOL).reimbursable, true);
});

// Lunch

test("lunch qualifies", () => {
  assert.equal(check([MILK, CHICKEN, RICE, BEANS, ORANGE], MealType.LUNCH, MIXED).reimbursable, true);
});

test("lunch missing fruit is the demo case", () => {
  // The moment the whole product exists for: caught at the table, not at claim time.
  const v = check([MILK, CHICKEN, RICE, BEANS], MealType.LUNCH, MIXED);
  assert.equal(v.reimbursable, false);
  assert.deepEqual(v.missing, [Component.FRUIT]);
  assert.match(v.smallestFix, /qualifies/);
  assert.match(v.smallestFix.toLowerCase(), /apple|banana|orange|pear/);
});

// 7 CFR 226.20(a)(2)(ii): "A vegetable may be used to meet the entire fruit requirement at
// lunch and supper. When two vegetables are served at lunch or supper, two different kinds
// of vegetables must be served."
test("a second, different vegetable may replace the fruit at lunch and supper", () => {
  for (const meal of [MealType.LUNCH, MealType.SUPPER]) {
    const v = check([MILK, CHICKEN, RICE, BEANS, CARROTS], meal, MIXED);
    assert.equal(v.reimbursable, true);
    assert.ok(v.flags.some((f) => f.includes("different vegetable")));
  }
});

test("the same vegetable twice does not replace the fruit", () => {
  const v = check([MILK, CHICKEN, RICE, BEANS, item("Green Beans ", Component.VEGETABLE)], MealType.LUNCH, MIXED);
  assert.deepEqual(v.missing, [Component.FRUIT]);
});

test("a second fruit, or juice, never replaces the vegetable", () => {
  assert.deepEqual(check([MILK, CHICKEN, RICE, ORANGE, PEAR], MealType.LUNCH, MIXED).missing, [Component.VEGETABLE]);
  assert.deepEqual(check([MILK, CHICKEN, RICE, ORANGE, JUICE], MealType.SUPPER, MIXED).missing, [Component.VEGETABLE]);
});

test("one fruit does not stand in for the vegetable", () => {
  const v = check([MILK, CHICKEN, RICE, ORANGE], MealType.LUNCH, MIXED);
  assert.equal(v.reimbursable, false);
  assert.ok(v.missing.includes(Component.VEGETABLE));
});

test("lunch short several components says so", () => {
  const v = check([MILK, RICE], MealType.LUNCH, MIXED);
  assert.equal(v.reimbursable, false);
  assert.equal(v.missing.length, 3);
  assert.match(v.smallestFix, /short 3 components/);
});

test("supper follows the lunch pattern", () => {
  assert.equal(check([MILK, CHICKEN, RICE, BEANS, ORANGE], MealType.SUPPER, TODDLER).reimbursable, true);
  assert.deepEqual(check([MILK, CHICKEN, RICE, BEANS], MealType.SUPPER, TODDLER).missing, [Component.FRUIT]);
});

// Snack

test("snack needs two components", () => {
  assert.equal(check([CRACKERS, APPLE], MealType.SNACK, PRESCHOOL).reimbursable, true);
  const v = check([CRACKERS], MealType.SNACK, PRESCHOOL);
  assert.equal(v.reimbursable, false);
  assert.match(v.smallestFix, /qualifies/);
});

test("snack of juice and milk alone does not qualify", () => {
  const v = check([JUICE, MILK], MealType.SNACK, PRESCHOOL);
  assert.equal(v.reimbursable, false);
  assert.ok(v.flags.some((f) => f.includes("Juice and milk together count as one")));
});

// 7 CFR 226.20(c)(3): "Fruit juice, vegetable juice, and milk may comprise only one component
// of the snack."
test("water beside juice and milk does not make a snack, a third component does", () => {
  const water = item("water", Component.NONE);
  assert.equal(check([JUICE, MILK, water], MealType.SNACK, PRESCHOOL).reimbursable, false);
  assert.equal(check([JUICE, MILK, CRACKERS], MealType.SNACK, PRESCHOOL).reimbursable, true);
  assert.equal(check([JUICE, MILK, APPLE], MealType.SNACK, PRESCHOOL).reimbursable, true);
});

// 7 CFR 226.20(a)(1): whole milk is required at age 1 only.
test("milk by age follows the regulation", () => {
  assert.match(rules.milk_by_age["1-2"], /^Age 1: unflavored whole milk\. Age 2: any unflavored/);
  assert.match(rules.milk_by_age["3-5"], /^Any unflavored milk, from whole/);
});

test("juice counts once a day", () => {
  const fresh = check([JUICE, CRACKERS], MealType.SNACK, PRESCHOOL, { day: { juiceAlreadyCounted: false } });
  assert.equal(fresh.reimbursable, true);
  const again = check([JUICE, CRACKERS], MealType.SNACK, PRESCHOOL, { day: { juiceAlreadyCounted: true } });
  assert.equal(again.reimbursable, false);
  assert.ok(again.flags.some((f) => f.includes("already counted")));
});

// Label checks and infants

test("yogurt raises a label check but does not block", () => {
  const v = check([YOGURT, PEAR], MealType.SNACK, PRESCHOOL);
  assert.equal(v.reimbursable, true);
  assert.ok(v.labelChecks.includes("yogurt_sugar"));
});

test("infant only meal is recorded, not judged", () => {
  const v = check([MILK, BANANA], MealType.LUNCH, [AgeGroup.INFANT]);
  assert.equal(v.reimbursable, false);
  assert.match(v.flags.join(" "), /separate meal pattern/);
});

test("pantry suggestion prefers the provider's own food", () => {
  const v = check([MILK, CHICKEN, RICE, BEANS], MealType.LUNCH, MIXED, {
    pantry: { [Component.FRUIT]: ["the pears from Tuesday"] },
  });
  assert.match(v.smallestFix, /the pears from Tuesday/);
});

// Age groups

for (const [birth, expected] of [
  ["2026-03-01", AgeGroup.INFANT],
  ["2024-03-01", AgeGroup.A1_2],
  ["2021-03-01", AgeGroup.A3_5],
  ["2017-03-01", AgeGroup.A6_12],
  ["2010-03-01", AgeGroup.A13_18],
]) {
  test(`age group for a child born ${birth}`, () => {
    assert.equal(ageGroupFor(birth, "2026-09-09"), expected);
  });
}

test("age group on the birthday boundary", () => {
  assert.equal(ageGroupFor("2025-09-10", "2026-09-09"), AgeGroup.INFANT);
  assert.equal(ageGroupFor("2025-09-09", "2026-09-09"), AgeGroup.A1_2);
});

// Allergies

test("dairy allergy catches yogurt, not only milk", () => {
  assert.deepEqual(allergyConflicts([YOGURT, PEAR], { nia: ["dairy"] }), { nia: ["yogurt"] });
});

test("peanut allergy is quiet when nothing matches", () => {
  assert.deepEqual(allergyConflicts([MILK, CHICKEN, RICE], { leo: ["peanut"] }), {});
});

test("allergy check covers every present child", () => {
  const hits = allergyConflicts([MILK, CRACKERS], { nia: ["dairy"], sam: ["wheat"], ava: [] });
  assert.deepEqual(Object.keys(hits).sort(), ["nia", "sam"]);
});

// Bring your own photograph

test("no children signed in is not the same as only infants", () => {
  // A standalone call has nobody signed in. Answering "only infants" would be wrong, and
  // "not reimbursable" with nothing missing and no fix is three claims that cannot all be true.
  const v = check([MILK, BANANA, OATMEAL], MealType.BREAKFAST, []);
  assert.equal(v.reimbursable, false);
  assert.deepEqual(v.missing, []);
  assert.equal(v.smallestFix, "");
  assert.match(v.flags.join(" "), /nobody to judge this meal for/);
  assert.doesNotMatch(v.flags.join(" ").toLowerCase(), /infant/);
});

test("an explicit age group gives a real verdict with nobody present", () => {
  assert.equal(check([MILK, BANANA, OATMEAL], MealType.BREAKFAST, [AgeGroup.A3_5]).reimbursable, true);
});

// Made-up values. A model, a partner site and the conformance check all send these.

test("valid input passes the shape check", () => {
  assert.equal(validateMealInput({ items: [MILK], mealType: "lunch", ageGroups: ["3-5"] }), null);
});

for (const [label, input] of [
  ["items that are not a list", { items: "milk", mealType: "lunch", ageGroups: [] }],
  ["an item with no name", { items: [{ component: "milk" }], mealType: "lunch", ageGroups: [] }],
  ["an unknown component", { items: [{ name: "x", component: "dessert" }], mealType: "lunch", ageGroups: [] }],
  ["an unknown meal", { items: [], mealType: "brunch", ageGroups: [] }],
  ["an unknown age group", { items: [], mealType: "lunch", ageGroups: ["adult"] }],
  ["age groups that are not a list", { items: [], mealType: "lunch", ageGroups: "3-5" }],
]) {
  test(`the shape check gives a reason for ${label}`, () => {
    const reason = validateMealInput(input);
    assert.equal(typeof reason, "string");
    assert.ok(reason.length > 0);
  });
}

// ---- A meal as strokes ----

test("a tally has one stroke for each part, in the order they are drawn, empty before a verdict", () => {
  const drawn = (mealType, missing) => tallyOf(rules, mealType, missing).map((s) => `${s.name}${s.filled ? "+" : ""}`).join(" ");
  assert.equal(drawn("lunch"), "Milk Meat Grain Veg Fruit");
  assert.equal(drawn("lunch", []), "Milk+ Meat+ Grain+ Veg+ Fruit+");
  assert.equal(drawn("supper", ["fruit"]), "Milk+ Meat+ Grain+ Veg+ Fruit");
  assert.equal(drawn("snack"), "Any part Any part");
});

test("a tally is full exactly when the rules find nothing missing, on every plate", () => {
  const foods = Object.values(Component);
  const plates = Array.from({ length: 2 ** foods.length }, (_, bits) => foods.filter((_, at) => bits & (1 << at)));
  for (const mealType of Object.values(MealType)) {
    for (const plate of plates) {
      if (!plate.length) continue;
      const items = plate.map((component) => ({ name: component, component }));
      const { missing } = checkMeal(rules, { items, mealType, ageGroups: [AgeGroup.A3_5], day: { juiceAlreadyCounted: false } });
      const strokes = tallyOf(rules, mealType, missing);
      assert.equal(strokes.every((s) => s.filled), missing.length === 0, `${mealType}: ${plate.join(", ")} (${missing.join(", ")})`);
      assert.equal(strokes.filter((s) => !s.filled).length, missing.length, `${mealType}: ${plate.join(", ")} (${missing.join(", ")})`);
    }
  }
});
