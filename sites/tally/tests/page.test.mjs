// Tests for Tally Plate's page operations and the actions that wrap them.
// Run from the project folder with: node --test "sites/tally/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { checkSchema, validateData } from "../runtime/actions.js";
import { App, TallyPage } from "../script.js";
import { registerActions } from "../site-actions.js";

// Wednesday 23 December 2026, at noon.
const NOON = () => new Date(2026, 11, 23, 12, 0, 0);
const NAMES = TallyPage.CHILDREN.map((c) => c.name);

const food = (name, component) => ({ name, component });
const MILK = food("milk", "milk");
const CHICKEN = food("chicken", "meat_alt");
const RICE = food("brown rice", "grain");
const BEANS = food("green beans", "vegetable");
const ORANGE = food("orange slices", "fruit");
const BANANA = food("banana", "fruit");
const OATMEAL = food("oatmeal", "grain");
const CRACKERS = food("whole grain crackers", "grain");
const APPLE = food("apple slices", "fruit");
const YOGURT = food("yogurt", "meat_alt");

const LUNCH_SHORT = { items: [MILK, CHICKEN, RICE, BEANS], mealType: "lunch" };
const LUNCH = { items: [MILK, CHICKEN, RICE, BEANS, ORANGE], mealType: "lunch" };
const BREAKFAST = { items: [MILK, BANANA, OATMEAL], mealType: "breakfast" };
const SNACK = { items: [CRACKERS, APPLE], mealType: "snack" };

function memory() {
  const values = new Map();
  return {
    getItem: (k) => (values.has(k) ? values.get(k) : null),
    setItem: (k, v) => values.set(k, String(v)),
    removeItem: (k) => values.delete(k),
  };
}

const newPage = (storage = memory(), now = NOON) => new TallyPage({ storage, now });

function assertNoNames(result) {
  const text = JSON.stringify(result);
  for (const name of NAMES) assert.ok(!text.includes(name), `${name} is in a result the assistant reads`);
  assert.ok(!text.includes("birthDate"));
}

// Today -------------------------------------------------------------------------------------

test("the day state counts children by age group and carries no names", () => {
  const day = newPage().getDayState();
  assert.equal(day.date, "2026-12-23");
  assert.equal(day.atTheTable.children, 6);
  assert.deepEqual(day.atTheTable.byAgeGroup, { "1-2": 2, "3-5": 3, "6-12": 1 });
  assert.equal(day.provider.tier, "tier_1");
  assert.deepEqual(day.mealsToday, []);
  assertNoNames(day);
});

test("signing a child out changes the count, and only for today", () => {
  const storage = memory();
  const page = newPage(storage);
  assert.deepEqual(page.setPresent("c6", false), { ok: true });
  assert.equal(page.getDayState().atTheTable.children, 5);
  const tomorrow = newPage(storage, () => new Date(2026, 11, 24, 9));
  assert.equal(tomorrow.getDayState().atTheTable.children, 6);
  assert.equal(page.setPresent("nobody", false).ok, false);
});

// Checking ----------------------------------------------------------------------------------

test("a lunch short a fruit is caught, with the fix and the money at stake", () => {
  const page = newPage();
  const before = page.state.version;
  const v = page.checkMeal(LUNCH_SHORT);
  assert.equal(v.ok, true);
  assert.equal(v.reimbursable, false);
  assert.deepEqual(v.missing, ["fruit"]);
  assert.equal(v.smallestFix, "Add apple slices and this lunch qualifies.");
  // Six children at 3.31 a lunch, worked out by hand.
  assert.deepEqual(v.payment, { tier: "tier_1", ratePerChild: 3.31, children: 6, amount: 19.86, wouldBePaid: false });
  assert.ok(v.rule.version);
  assert.ok(v.rule.source);
  assert.equal(page.state.version, before, "a check must change nothing");
  assert.deepEqual(page.state.meals, []);
});

test("the full lunch would be paid", () => {
  const v = newPage().checkMeal(LUNCH);
  assert.equal(v.reimbursable, true);
  assert.equal(v.payment.wouldBePaid, true);
  assert.equal(v.payment.amount, 19.86);
});

test("the amount follows who is signed in and the meal", () => {
  const page = newPage();
  page.setPresent("c1", false);
  page.setPresent("c2", false);
  assert.equal(page.checkMeal(LUNCH).payment.amount, 13.24); // 4 x 3.31
  assert.equal(page.checkMeal(SNACK).payment.amount, 3.92); // 4 x 0.98
  assert.equal(page.checkMeal(BREAKFAST).payment.amount, 6.96); // 4 x 1.74
});

test("an allergy alert names the food and never the child", () => {
  const page = newPage();
  const v = page.checkMeal({ items: [YOGURT, APPLE], mealType: "snack" });
  assert.equal(v.reimbursable, true);
  assert.equal(v.allergy.childrenAffected, 1);
  assert.deepEqual(v.allergy.foods, ["yogurt"]);
  assertNoNames(v);
  // The page itself can say who.
  const [who, ...others] = page.allergyNames([YOGURT, APPLE], "snack");
  assert.deepEqual([who.name, who.allergies, who.foods, others], ["Nia", ["dairy"], ["yogurt"], []]);
  assert.match(who.advice, /another food of the same kind in place of the yogurt, and the snack still counts/);
  // With that child signed out, there is no alert.
  page.setPresent("c1", false);
  assert.equal(page.checkMeal({ items: [YOGURT, APPLE], mealType: "snack" }).allergy, null);
});

test("yogurt raises a label check in words", () => {
  const v = newPage().checkMeal({ items: [YOGURT, APPLE], mealType: "snack" });
  assert.equal(v.labelChecks.length, 1);
  assert.match(v.labelChecks[0], /added sugars/);
});

test("with nobody signed in a check reaches no verdict, and explicit ages still work", () => {
  const page = newPage();
  for (const c of TallyPage.CHILDREN) page.setPresent(c.id, false);
  const v = page.checkMeal(LUNCH);
  assert.equal(v.reimbursable, false);
  assert.match(v.flags.join(" "), /nobody to judge this meal for/);
  assert.equal(v.payment.amount, 0);
  assert.equal(page.checkMeal({ ...LUNCH, ageGroups: ["3-5"] }).reimbursable, true);
});

test("made-up values are refused with a reason and change nothing", () => {
  const page = newPage();
  const before = JSON.stringify(page.state);
  for (const input of [
    undefined,
    {},
    { items: "milk", mealType: "lunch" },
    { items: [], mealType: "brunch" },
    { items: [{ name: "x", component: "dessert" }], mealType: "lunch" },
    { items: [{ name: "", component: "milk" }], mealType: "lunch" },
    { items: [MILK], mealType: "lunch", ageGroups: ["adult"] },
  ]) {
    for (const call of [page.checkMeal.bind(page), page.logMeal.bind(page)]) {
      const result = call(input);
      assert.equal(result.ok, false);
      assert.equal(typeof result.reason, "string");
    }
  }
  assert.equal(JSON.stringify(page.state), before);
});

// Logging -----------------------------------------------------------------------------------

test("logging a meal saves it, and a new page in the same browser still has it", () => {
  const storage = memory();
  const page = newPage(storage);
  const result = page.logMeal(LUNCH);
  assert.equal(result.ok, true);
  assert.deepEqual(result.logged, { mealId: "m1", mealType: "lunch", reimbursable: true, missing: [], children: 6, paidFor: 6, amount: 19.86 });
  assert.equal(result.day.mealsToday.length, 1);
  assertNoNames(result);
  const reopened = newPage(storage);
  assert.equal(reopened.getDayState().mealsToday[0].mealType, "lunch");
});

test("a meal that does not qualify is logged as not paid", () => {
  const page = newPage();
  const result = page.logMeal(LUNCH_SHORT);
  assert.equal(result.logged.reimbursable, false);
  assert.equal(result.logged.amount, 0);
  assert.deepEqual(result.logged.missing, ["fruit"]);
});

test("each meal is logged once a day, a snack twice, and removing one frees its place", () => {
  const page = newPage();
  assert.equal(page.logMeal(LUNCH).ok, true);
  const again = page.logMeal(LUNCH);
  assert.equal(again.ok, false);
  assert.match(again.reason, /Lunch is already in today's log/);
  assert.equal(page.logMeal(SNACK).ok, true);
  assert.equal(page.logMeal(SNACK).ok, true);
  assert.match(page.logMeal(SNACK).reason, /Two snacks are already/);
  assert.equal(page.state.meals.length, 3);
  assert.deepEqual(page.removeMeal("m1"), { ok: true });
  assert.equal(page.logMeal(LUNCH).ok, true);
  assert.equal(page.removeMeal("m999").ok, false);
});

test("nothing is logged when nobody is signed in", () => {
  const page = newPage();
  for (const c of TallyPage.CHILDREN) page.setPresent(c.id, false);
  const result = page.logMeal(LUNCH);
  assert.equal(result.ok, false);
  assert.match(result.reason, /Nobody is signed in/);
  assert.deepEqual(page.state.meals, []);
});

test("juice counts once a day across logged meals", () => {
  const page = newPage();
  const juiceSnack = { items: [food("apple juice", "juice"), CRACKERS], mealType: "snack" };
  assert.equal(page.logMeal(juiceSnack).logged.reimbursable, true);
  const second = page.checkMeal(juiceSnack);
  assert.equal(second.reimbursable, false);
  assert.match(second.flags.join(" "), /already counted/);
});

test("juice moves to the meal that pays more, and the earlier one stops counting", () => {
  const page = newPage();
  const juice = food("apple juice", "juice");
  page.logMeal({ items: [juice, CRACKERS], mealType: "snack" });
  assert.equal(page.getDayState().mealsToday[0].reimbursable, true);
  const lunch = page.checkMeal({ items: [MILK, CHICKEN, RICE, BEANS, juice], mealType: "lunch" });
  assert.equal(lunch.reimbursable, true);
  assert.equal(lunch.restsOnJuice, true);
  assert.match(lunch.flags.join(" "), /With this lunch logged, the snack from earlier no longer counts/);
  page.logMeal({ items: [MILK, CHICKEN, RICE, BEANS, juice], mealType: "lunch" });
  const [snack, noon] = page.getDayState().mealsToday;
  assert.deepEqual([snack.reimbursable, snack.paidFor, noon.reimbursable, noon.paidFor], [false, 0, true, 6]);
  assert.equal(page.getMonthClaim().total, 19.86, "six lunches and no snack");
});

test("without a written note about milk a child is not claimed at main meals, and no name is told", () => {
  const page = newPage();
  const nia = page.roll().find((c) => c.name === "Nia");
  assert.equal(nia.milkNote, true);
  assert.equal(page.roll().find((c) => c.name === "Leo").milkNote, null, "only a child who cannot have milk needs one");
  page.setMilkNote(nia.id, false);
  const check = page.checkMeal(LUNCH);
  assert.equal(check.reimbursable, true);
  assert.deepEqual([check.payment.children, check.payment.amount, check.notCounted.children], [5, 16.55, 1]);
  assertNoNames(check);
  const logged = page.logMeal(LUNCH);
  assert.deepEqual([logged.logged.children, logged.logged.paidFor], [6, 5]);
  assertNoNames(logged);
  // Milk is not required at snack, so all six count there.
  assert.equal(page.checkMeal(SNACK).payment.children, 6);
  // The page itself says who and what to do.
  assert.match(page.allergyNames(LUNCH.items, "lunch")[0].advice, /does not count for Nia yet. Keep a written note about milk on file/);
  assert.equal(page.setMilkNote("nobody", true).ok, false);
});

test("flavored milk is paid only for the children who are six or older", () => {
  const page = newPage();
  const result = page.logMeal({ items: [food("chocolate milk", "milk"), CHICKEN, RICE, BEANS, ORANGE], mealType: "lunch" });
  assert.equal(result.logged.reimbursable, false, "it does not count for everyone at the table");
  assert.equal(result.logged.paidFor, 1);
  assert.equal(page.getMonthClaim().total, 3.31);
});

test("a breakfast may leave the grain out three times a week", () => {
  let day = 21; // Monday 21 December 2026
  const page = newPage(memory(), () => new Date(2026, 11, day, 8));
  const eggs = { items: [MILK, food("eggs", "meat_alt"), BANANA], mealType: "breakfast" };
  for (; day < 24; day += 1) assert.equal(page.logMeal(eggs).logged.reimbursable, true);
  const fourth = page.checkMeal(eggs);
  assert.equal(fourth.reimbursable, false);
  assert.deepEqual(fourth.missing, ["grain"]);
  day = 28;
  assert.equal(page.checkMeal(eggs).reimbursable, true, "a new week starts again");
});

test("a day with grains but none named as whole grain is raised once, as a check", () => {
  const page = newPage();
  page.logMeal({ items: [MILK, food("turkey sandwich"), BEANS, ORANGE], mealType: "lunch" });
  assert.match(page.getDayState().checks[0], /One grain a day must be whole grain-rich/);
  page.logMeal(SNACK);
  assert.deepEqual(page.getDayState().checks, []);
});

// The month ---------------------------------------------------------------------------------

test("one full day for six children claims 36.18", () => {
  const page = newPage();
  page.logMeal(BREAKFAST);
  page.logMeal(LUNCH);
  page.logMeal(SNACK);
  const claim = page.getMonthClaim();
  assert.equal(claim.month, "2026-12");
  assert.deepEqual(claim.lines, [
    { mealType: "breakfast", count: 6, rate: 1.74, amount: 10.44 },
    { mealType: "lunch", count: 6, rate: 3.31, amount: 19.86 },
    { mealType: "snack", count: 6, rate: 0.98, amount: 5.88 },
  ]);
  assert.equal(claim.total, 36.18);
  assert.deepEqual(claim.notPaid, { meals: 0, amount: 0 });
  assertNoNames(claim);
});

test("a child signed out at lunch is not claimed for lunch", () => {
  const page = newPage();
  page.logMeal(BREAKFAST);
  page.setPresent("c6", false);
  page.logMeal(LUNCH);
  const claim = page.getMonthClaim();
  assert.equal(claim.lines.find((l) => l.mealType === "breakfast").count, 6);
  assert.equal(claim.lines.find((l) => l.mealType === "lunch").count, 5);
  assert.equal(claim.total, 26.99); // 6 x 1.74 + 5 x 3.31
});

test("the sample data fills last month too, and that claim is ready to file", () => {
  // November 2026 has 21 weekdays. Two of the lunches are short a fruit.
  const page = newPage();
  page.loadSampleMonth();
  const claim = page.getMonthClaim({ month: "last" });
  assert.equal(claim.month, "2026-11");
  assert.equal(claim.complete, true);
  assert.equal(claim.daysWithMeals, 21);
  assert.deepEqual(claim.lines, [
    { mealType: "breakfast", count: 126, rate: 1.74, amount: 219.24 },
    { mealType: "lunch", count: 114, rate: 3.31, amount: 377.34 },
    { mealType: "snack", count: 126, rate: 0.98, amount: 123.48 },
  ]);
  assert.equal(claim.total, 720.06);
  assert.deepEqual(claim.notPaid, { meals: 12, amount: 39.72 });
  assert.equal(claim.filing.ready, true);
  assert.equal(
    claim.filing.request,
    "File the November 2026 claim at tier 1: 126 breakfasts, 114 lunches, 0 suppers, 126 snacks. Total $720.06.",
  );
  // The consent card shows only the first 140 characters.
  assert.ok(claim.filing.request.length <= 140);
  assert.deepEqual(claim.filing.sponsor, { name: "Wren Hill Food Program", page: "http://localhost:8084/" });
  // The request and the result carry nothing about a child or the provider.
  assertNoNames(claim);
  assert.doesNotMatch(JSON.stringify(claim), /NC-0417|Maple Street/);
  assert.deepEqual(page.getMonthClaim({ month: "2026-11" }), claim);
});

test("a month that is not over, or has nothing to pay, is not ready to file", () => {
  const page = newPage();
  const empty = page.getMonthClaim({ month: "last" });
  assert.equal(empty.filing.ready, false);
  assert.equal(empty.filing.request, null);
  assert.match(empty.filing.note, /Nothing in the log would be paid for November 2026/);
  page.loadSampleMonth();
  const current = page.getMonthClaim();
  assert.equal(current.complete, false);
  assert.equal(current.filing.ready, false);
  assert.equal(current.filing.request, null);
  assert.match(current.filing.note, /December 2026 is not over/);
});

test("in January, last month is December of the year before", () => {
  const page = newPage(memory(), () => new Date(2027, 0, 12, 9));
  assert.equal(page.getDayState().months.lastComplete, "2026-12");
  page.loadSampleMonth();
  const claim = page.getMonthClaim({ month: "last" });
  // December 2026 has 23 weekdays.
  assert.equal(claim.daysWithMeals, 23);
  assert.match(claim.filing.request, /^File the December 2026 claim at tier 1: 138 breakfasts, 126 lunches, 0 suppers, 138 snacks\. Total \$/);
  assert.equal(claim.total, 792.42); // 240.12 + 417.06 + 135.24
});

test("the sample month matches a hand calculation", () => {
  // December 2026 has 16 weekdays before the 23rd. Two of the lunches are short a fruit.
  const page = newPage();
  page.loadSampleMonth();
  const claim = page.getMonthClaim();
  assert.equal(claim.daysWithMeals, 16);
  assert.deepEqual(claim.lines, [
    { mealType: "breakfast", count: 96, rate: 1.74, amount: 167.04 },
    { mealType: "lunch", count: 84, rate: 3.31, amount: 278.04 },
    { mealType: "snack", count: 96, rate: 0.98, amount: 94.08 },
  ]);
  assert.equal(claim.total, 539.16);
  assert.deepEqual(claim.notPaid, { meals: 12, amount: 39.72 });
  assert.equal(claim.overDailyMaximum, 0);
  // Loading it twice does not double it.
  page.loadSampleMonth();
  assert.equal(page.getMonthClaim().total, 539.16);
});

test("USDA's proposal is worked out on her own month, as a preview that changes nothing", () => {
  const page = newPage();
  page.loadSampleMonth();
  const claim = page.getMonthClaim({ month: "last" });
  const version = page.state.version;
  const preview = page.previewProposal();
  assert.equal(preview.ok, true);
  assert.equal(preview.status, "proposed");
  assert.match(preview.note, /not law/);
  assert.equal(preview.month, "2026-11");
  assert.equal(preview.paidToday, claim.total, "the same arithmetic as the claim");
  const breakfasts = claim.lines.find((l) => l.mealType === "breakfast");
  assert.deepEqual(preview.steps.map((step) => step.from), ["October 1, 2027", "October 1, 2028", "October 1, 2029"]);
  assert.deepEqual(preview.steps[0].stopCounting, []);
  assert.equal(preview.steps[1].change, -breakfasts.amount);
  assert.deepEqual(preview.steps[1].stopCounting, [{ mealType: "breakfast", meals: breakfasts.count / 6, smallestFix: "Add yogurt to each, and they qualify." }]);
  assert.equal(preview.comments.through, "February 2, 2027");
  assertNoNames(preview);
  // Nothing moved: not the log, and not the claim she can file today.
  assert.equal(page.state.version, version);
  assert.deepEqual(page.getMonthClaim({ month: "last" }), claim);
  assert.match(newPage().previewProposal().reason, /No meals are in the log for November 2026/);
  assert.equal(page.previewProposal({ month: "soon" }).ok, false);
});

test("under the proposal a plate that is short today can start to count", () => {
  const page = newPage();
  page.logMeal({ items: [MILK, food("eggs", "meat_alt"), food("whole wheat toast", "grain")], mealType: "breakfast" });
  const preview = page.previewProposal({ month: "2026-12" });
  assert.deepEqual([preview.paidToday, ...preview.steps.map((step) => step.wouldPay)], [0, 0, 10.44, 10.44]);
});

test("another month is empty, and a badly written month is refused", () => {
  const page = newPage();
  page.loadSampleMonth();
  const october = page.getMonthClaim({ month: "2026-10" });
  assert.equal(october.total, 0);
  assert.deepEqual(october.lines, []);
  for (const month of ["December", "2026-13", "2026-1", "26-12", "next", 202612]) {
    assert.equal(page.getMonthClaim({ month }).ok, false);
  }
});

test("erasing starts again with the full roll and no meals", () => {
  const page = newPage();
  page.loadSampleMonth();
  page.setPresent("c1", false);
  page.reset();
  assert.deepEqual(page.state.meals, []);
  assert.equal(page.getDayState().atTheTable.children, 6);
});

test("unreadable saved data does not break the page", () => {
  const storage = memory();
  storage.setItem("tally-plate:v1", "{not json");
  assert.equal(newPage(storage).getDayState().atTheTable.children, 6);
});

// The actions -------------------------------------------------------------------------------

const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url), "utf8"));
const registered = [];
registerActions({ register: (definition) => registered.push(definition) });
const action = (name) => registered.find((a) => a.name === name);

test("every tool in the manifest is registered, and nothing else", () => {
  assert.deepEqual(registered.map((a) => a.name).sort(), [...manifest.actions.agentTools].sort());
});

test("every action is local-only, has an effect the runtime knows and a schema it accepts", () => {
  for (const a of registered) {
    assert.equal(a.availability, undefined, `${a.name} must stay local-only`);
    assert.ok(["read", "write"].includes(a.effect), `${a.name} has effect ${a.effect}`);
    assert.equal(a.inputSchema.type, "object");
    assert.doesNotThrow(() => checkSchema(a.inputSchema), a.name);
    assert.ok(a.description.length > 40);
  }
  assert.equal(action("log_meal").effect, "write");
  for (const name of ["get_day_state", "check_meal", "get_month_claim"]) assert.equal(action(name).effect, "read");
});

test("the schemas accept a real call and reject made-up ones before anything runs", () => {
  const check = action("check_meal").inputSchema;
  assert.doesNotThrow(() => validateData(check, LUNCH));
  assert.doesNotThrow(() => validateData(check, { ...LUNCH, ageGroups: ["3-5"] }));
  for (const bad of [
    {},
    { items: [], mealType: "lunch" },
    { items: [MILK], mealType: "brunch" },
    { items: [{ name: "x", component: "dessert" }], mealType: "lunch" },
    { items: [MILK], mealType: "lunch", extra: true },
    { items: [{ name: "x".repeat(81), component: "milk" }], mealType: "lunch" },
  ]) {
    assert.throws(() => validateData(check, bad), JSON.stringify(bad).slice(0, 60));
  }
  assert.doesNotThrow(() => validateData(action("get_month_claim").inputSchema, {}));
  assert.doesNotThrow(() => validateData(action("get_month_claim").inputSchema, { month: "last" }));
  assert.doesNotThrow(() => validateData(action("get_month_claim").inputSchema, { month: "2026-11" }));
  assert.throws(() => validateData(action("get_month_claim").inputSchema, { month: "December 2026" }));
});

test("the actions call the page's own methods", () => {
  const page = newPage();
  const original = App.page;
  App.page = page;
  try {
    assert.equal(action("get_day_state").execute({}).atTheTable.children, 6);
    assert.equal(action("check_meal").execute(LUNCH_SHORT).smallestFix, "Add apple slices and this lunch qualifies.");
    assert.equal(page.state.meals.length, 0);
    assert.equal(action("log_meal").execute(LUNCH).ok, true);
    assert.equal(page.state.meals.length, 1);
    assert.equal(action("get_month_claim").execute({}).total, 19.86);
  } finally {
    App.page = original;
  }
});

test("reading a month that is ready seals its numbers into private context", () => {
  const page = newPage();
  page.loadSampleMonth();
  const original = App.page;
  App.page = page;
  try {
    const month = action("get_month_claim");
    assert.deepEqual(month.slyData, { writes: ["claim"] });
    const ready = month.execute({ month: "last" });
    assert.deepEqual(ready.sly_data, {
      claim: { month: "2026-11", tier: "tier_1", breakfasts: 126, lunches: 114, suppers: 0, snacks: 126, amount: 720.06, ruleVersion: "2026-12", ratesVersion: "2026-2027" },
    });
    // The sealed numbers are the ones in the request sentence.
    assert.match(ready.filing.request, /126 breakfasts, 114 lunches, 0 suppers, 126 snacks\. Total \$720\.06\./);
    // A month that is not over seals nothing.
    assert.equal(month.execute({}).sly_data, undefined);
    assert.equal(month.execute({ month: "2026-13" }).sly_data, undefined);
  } finally {
    App.page = original;
  }
});
