// A provider can use the page for her own home, and take the month's record to any sponsor.
// Run from the project folder with: node --test "sites/tally/tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";

import { TallyPage } from "../script.js";

// Wednesday 23 December 2026, at noon.
const NOON = () => new Date(2026, 11, 23, 12, 0, 0);
const food = (name, component) => ({ name, component });
const LUNCH = { mealType: "lunch", items: [food("milk", "milk"), food("chicken", "meat_alt"), food("brown rice", "grain"), food("green beans", "vegetable"), food("orange slices", "fruit")] };
const SHORT = { mealType: "lunch", items: LUNCH.items.filter((i) => i.component !== "fruit") };

test("her own home starts empty, keeps her tier and the sponsor she connected", () => {
  const page = new TallyPage({ now: NOON });
  page.loadSampleMonth();
  const sponsor = page.sponsor;
  assert.equal(page.startOwnHome({ tier: "tier_3" }).ok, false);
  assert.equal(page.startOwnHome({ name: "Rosa's Home Daycare", tier: "tier_2" }).ok, true);
  assert.equal(page.isOwnHome(), true);
  assert.equal(page.state.provider.name, "Rosa's Home Daycare");
  assert.equal(page.state.provider.tier, "tier_2");
  assert.deepEqual(page.sponsor, sponsor);
  assert.equal(page.state.children.length, 0);
  assert.equal(page.state.meals.length, 0);
  assert.equal(page.hasSampleMeals(), false);
});

test("she adds and removes her own children, and bad input is refused with a reason", () => {
  const page = new TallyPage({ now: NOON });
  page.startOwnHome({ tier: "tier_1" });
  assert.equal(page.state.provider.name, "My home");
  assert.equal(page.addChild({ name: "", birthDate: "2023-01-01" }).field, "name");
  assert.equal(page.addChild({ name: "Ana", birthDate: "2023-02-30" }).field, "birthDate");
  assert.equal(page.addChild({ name: "Ana", birthDate: "2027-01-01" }).field, "birthDate");
  assert.equal(page.addChild({ name: "Ana", birthDate: "2000-01-01" }).field, "birthDate");
  const ana = page.addChild({ name: " Ana ", birthDate: "2023-02-10", allergies: ["Peanut", "peanut"] });
  const ben = page.addChild({ name: "Ben", birthDate: "2025-06-01", milkNote: true });
  assert.ok(ana.ok && ben.ok && ana.id !== ben.id);
  assert.deepEqual(page.roll().map((c) => [c.name, c.ageGroup, c.allergies]), [["Ana", "3-5", ["peanut"]], ["Ben", "1-2", []]]);
  assert.equal(page.getDayState().atTheTable.children, 2);
  assert.equal(page.removeChild(ben.id).ok, true);
  assert.equal(page.removeChild(ben.id).ok, false);
  assert.equal(page.getDayState().atTheTable.children, 1);
});

test("a meal logged for her own children pays at her tier", () => {
  const page = new TallyPage({ now: NOON });
  page.startOwnHome({ tier: "tier_1" });
  page.addChild({ name: "Ana", birthDate: "2023-02-10" });
  page.addChild({ name: "Cal", birthDate: "2022-09-01" });
  assert.equal(page.checkMeal(LUNCH).payment.amount, 6.62);
  assert.equal(page.logMeal(LUNCH).ok, true);
  assert.equal(page.getMonthClaim().total, 6.62);
});

test("the month's record lists every meal and the claim, and holds no child's name", () => {
  const page = new TallyPage({ now: NOON });
  page.startOwnHome({ tier: "tier_1" });
  page.addChild({ name: "Ana", birthDate: "2023-02-10" });
  page.addChild({ name: "Cal", birthDate: "2022-09-01" });
  page.logMeal(SHORT);
  const record = page.monthRecordCsv();
  assert.equal(record.ok, true);
  assert.equal(record.month, "2026-12");
  const lines = record.csv.trim().split("\n");
  assert.equal(lines[0], "date,meal,foods,children at the table,children paid for,counts,missing,rate per child");
  assert.equal(lines[1], "2026-12-23,lunch,milk; chicken; brown rice; green beans,2,0,no,fruit,3.31");
  assert.match(record.csv, /claim total,,,,,,,0\.00/);
  assert.match(record.csv, /7 CFR 226\.20/);
  assert.doesNotMatch(record.csv, /Ana|Cal/);
  assert.doesNotMatch(record.csv, /sample meals/);
  assert.equal(page.monthRecordCsv("2026-13").ok, false);
});

test("a record of the demo home says it holds sample meals, and quotes a comma", () => {
  const page = new TallyPage({ now: NOON });
  page.loadSampleMonth();
  const record = page.monthRecordCsv("last");
  assert.equal(record.month, "2026-11");
  assert.match(record.csv, /This record includes the page's sample meals\./);
  assert.match(record.csv, /claim total,,,,,,,\d+\.\d{2}/);
  assert.match(record.csv, /"[^"]*, or one meal and two snacks, the ones that pay most\."/);
});
