// USDA's proposed rule of December 4, 2026 as a second rulebook, read by the same engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PRESETS } from "../menu.mjs";
import { citation, commentDraft, compareRulebooks, reasonsFor, rulebookFor, rulebookIds } from "../proposal.mjs";
import { checkMeal } from "../rules.mjs";

const load = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
const RULES = load("cacfp_rules.json");
const RATES = load("rates.json");
const PROPOSAL = load("proposed_rules.json");
const compare = (menu) => compareRulebooks(RULES, PROPOSAL, RATES, menu);
const preset = (id) => PRESETS.find((p) => p.id === id);
const check = (id, mealType, ...names) =>
  checkMeal(rulebookFor(RULES, PROPOSAL, id), { items: names.map((name) => ({ name })), mealType, ageGroups: ["3-5"] });
const counts = (id, mealType, ...names) => check(id, mealType, ...names).reimbursable;

test("a proposed rulebook always says it is proposed, and the one in force is untouched", () => {
  assert.deepEqual(rulebookIds(PROPOSAL), ["in_force", "proposed_2027", "proposed_2028", "proposed_2029"]);
  const today = rulebookFor(RULES, PROPOSAL);
  assert.equal(today.version, RULES.version);
  assert.deepEqual(today.meals, RULES.meals);
  assert.equal(citation(today).note, undefined);
  for (const id of rulebookIds(PROPOSAL).slice(1)) {
    const book = rulebookFor(RULES, PROPOSAL, id);
    assert.equal(book.status, "proposed");
    assert.notEqual(book.version, RULES.version);
    assert.match(citation(book).note, /not law/);
    assert.match(book.source, /91 FR 79788/);
  }
  assert.throws(() => rulebookFor(RULES, PROPOSAL, "2030"), RangeError);
});

test("each change starts on its own date and stays", () => {
  const eggsAndToast = ["breakfast", "milk", "eggs", "toast"];
  const oatmeal = ["breakfast", "milk", "oatmeal", "banana"];
  assert.deepEqual(rulebookIds(PROPOSAL).map((id) => counts(id, ...oatmeal)), [true, true, false, false]);
  assert.deepEqual(rulebookIds(PROPOSAL).map((id) => counts(id, ...eggsAndToast)), [false, false, true, true]);
  assert.match(check("proposed_2028", ...oatmeal).smallestFix, /^Add yogurt and this breakfast qualifies\.$/);
  const nuggets = ["lunch", "milk", "chicken nuggets", "roll", "peas", "pear"];
  assert.deepEqual(rulebookIds(PROPOSAL).map((id) => counts(id, ...nuggets)), [true, true, true, false]);
  assert.match(check("proposed_2029", ...nuggets).flags.join(" "), /usually fried or partly fried/);
});

test("USDA's own example of a lunch with a vegetable for the grain qualifies only under the proposal", () => {
  // 91 FR 79802: strawberries, sweet potato casserole, green beans, roasted chicken and milk.
  const lunch = ["lunch", "strawberries", "sweet potatoes", "green beans", "roasted chicken", "milk"];
  assert.equal(counts("in_force", ...lunch), false);
  assert.equal(counts("proposed_2027", ...lunch), true);
  // The fruit and the grain each need their own vegetable, beyond the one the meal needs.
  assert.equal(counts("proposed_2027", "lunch", "sweet potatoes", "green beans", "chicken", "milk"), false);
  assert.equal(counts("proposed_2027", "lunch", "sweet potatoes", "green beans", "corn", "chicken", "milk"), true);
  assert.equal(counts("proposed_2027", "snack", "carrots", "celery"), true);
  assert.equal(counts("in_force", "snack", "carrots", "celery"), false);
});

test("only the fried part of a dish is set aside, and pan cooking is not frying", () => {
  const sandwich = check("proposed_2029", "lunch", "milk", "fried chicken sandwich", "corn", "pear");
  assert.deepEqual(sandwich.missing, ["meat_alt"]);
  assert.equal(counts("proposed_2029", "lunch", "milk", "stir-fried rice", "scrambled eggs", "corn", "pear"), true);
  assert.equal(counts("in_force", "lunch", "milk", "fried chicken sandwich", "corn", "pear"), true);
});

test("juice counts on three days of a week, and the best-paid juice meals keep it", () => {
  const day = (n, mealType, ...names) => ({ date: `2028-10-0${n}`, mealType, items: names.map((name) => ({ name })) });
  // Monday October 2 to Friday October 6, 2028: juice is the fruit every day, once at lunch.
  const meals = [2, 3, 4, 5].map((n) => day(n, "breakfast", "milk", "eggs", "apple juice"));
  meals.push(day(6, "lunch", "milk", "chicken", "rice", "peas", "apple juice"));
  const [today, , y2028] = compare({ meals, children: 1, tier: "tier_1" });
  assert.equal(today.summary.reimbursable, 4, "three breakfasts may leave out the grain, and juice may count every day");
  assert.deepEqual(y2028.meals.map((m) => m.reimbursable), [true, true, false, false, true]);
  assert.match(y2028.meals[3].flags.join(" "), /Juice has already counted on 3 days this week/);
  // The next week starts afresh.
  const next = compare({ meals: [...meals, day(9, "breakfast", "milk", "eggs", "apple juice")], children: 1, tier: "tier_1" })[2];
  assert.equal(next.meals.at(-1).reimbursable, true);
});

test("an ordinary week keeps its lunches and snacks, and its breakfasts would each need a protein food", () => {
  const [today, y2027, y2028, y2029] = compare(preset("week"));
  assert.equal(today.name, "Today");
  assert.equal(y2028.name, "From October 1, 2028");
  assert.deepEqual([today, y2027, y2028, y2029].map((r) => r.summary.wouldBePaid), [141.18, 141.18, 88.98, 88.98]);
  assert.equal(y2028.change, -52.2);
  assert.deepEqual(reasonsFor(y2028), [{ mealType: "breakfast", smallestFix: "Add yogurt to each, and they qualify.", count: 5 }]);
});

test("the draft comment states the numbers, leaves the opinion blank and never speaks as law", () => {
  const draft = commentDraft(PROPOSAL, compare(preset("week")));
  assert.match(draft, /^Docket FNA-2026-0859\n/);
  assert.match(draft, /15 meals for 6 children, at tier I day care home rates\. Under today's rules it pays \$141\.18\./);
  assert.match(draft, /From October 1, 2028, with the same food, it would pay \$88\.98\.\n- 5 breakfasts would stop counting\./);
  assert.match(draft, /What I ask USDA to consider:\n\[Write this part in your own words/);
  assert.ok(!draft.includes("From October 1, 2029"), "a date that changes nothing more is left out");
  assert.ok(!/I (support|oppose)/i.test(draft));
});
