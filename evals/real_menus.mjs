// Runs real menus that child care programs published online through the same rule engine the
// sites use, by today's rules and by each stage of USDA's December 2026 proposal.
//
//   node evals/real_menus.mjs [--menus <csv>] [--named <json>] [--dry]
//
// Reads evals/real-menus/menus.csv (one row per meal, foods as the program wrote them, with the
// source of each menu, listed in evals/real-menus/sources.md) and evals/real-menus/parts.json (the part of a meal for a food the
// food list does not know, named by a person and listed there). Writes
// evals/results/real-menus.json and sites/tally/real-menus.json, and prints a summary.
//
// Menus are what a program planned, not what a child ate. Many leave milk off because it is
// served at every meal, so each meal is judged twice: as written, and with milk added at
// breakfast, lunch and supper when the menu names none. Children are taken as aged 3 to 5.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { foodsIn } from "../shared/foods.mjs";
import { checkMenu } from "../shared/menu.mjs";
import { IN_FORCE, rulebookFor } from "../shared/proposal.mjs";
import { PROPOSAL, RATES, RULES } from "../sites/tally/shared/rulebook.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const MENUS = option("menus", join(ROOT, "evals/real-menus/menus.csv"));
const NAMED = option("named", join(ROOT, "evals/real-menus/parts.json"));
const SAVE = !process.argv.includes("--dry");
const AGES = ["3-5"];
const MAIN = new Set(["breakfast", "lunch", "supper"]);
const SAMPLES = new Set(["official_sample", "sponsor_for_homes"]);
const MEAL_OF = { breakfast: "breakfast", lunch: "lunch", supper: "supper", dinner: "supper", snack: "snack", am_snack: "snack", pm_snack: "snack" };
const WEEK = { monday: "2026-12-07", tuesday: "2026-12-08", wednesday: "2026-12-09", thursday: "2026-12-10", friday: "2026-12-11", saturday: "2026-12-12", sunday: "2026-12-13" };

/** CSV rows as objects, with quoted fields. */
function readCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); if (row.some((v) => v.trim())) rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, at) => [h.trim(), (r[at] ?? "").trim()])));
}

const tidy = (name) => name.toLowerCase().replace(/\s+/g, " ").trim();

/** The foods a written name stands for, as the engine takes them, or null when nobody has said. */
function itemFor(name, named) {
  if (foodsIn(name)) return [{ name }];
  const part = named[tidy(name)];
  if (typeof part === "string") return [{ name, component: part }];
  if (Array.isArray(part)) return part.map(([food, component]) => (component ? { name: food, component } : { name: food }));
  return null;
}

const share = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

function main() {
  const rows = readCsv(readFileSync(MENUS, "utf8").replace(/^﻿/, ""));
  const named = JSON.parse(readFileSync(NAMED, "utf8")).foods;
  const unknown = new Map();
  const menus = new Map();
  for (const row of rows) {
    const mealType = MEAL_OF[tidy(row.meal).replace(/\s+/g, "_")];
    if (!mealType) continue;
    // "*or black beans" names a substitute for the food before it, not one more food.
    const foods = row.foods.split(";").map((f) => f.trim()).filter((f) => f && !/^\*\s*or\b|^or\s/i.test(f));
    const read = foods.map((f) => itemFor(f, named));
    for (const [at, item] of read.entries()) if (!item) unknown.set(tidy(foods[at]), (unknown.get(tidy(foods[at])) ?? 0) + 1);
    const items = read.every(Boolean) ? read.flat() : read;
    if (!menus.has(row.menu_id)) menus.set(row.menu_id, { id: row.menu_id, program: row.program, type: row.program_type, state: row.state, source: row.source_url, meals: [] });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : WEEK[tidy(row.date)] ?? undefined;
    menus.get(row.menu_id).meals.push({ date, mealType, written: foods, items, judged: items.every(Boolean) && items.length > 0 });
  }

  const stages = [IN_FORCE, ...PROPOSAL.stages.map((s) => s.id)];
  const last = stages.at(-1);
  const results = [];
  for (const menu of menus.values()) {
    const judged = menu.meals.filter((m) => m.judged);
    const withMilk = (m) => (MAIN.has(m.mealType) && !m.items.some((i) => (i.component ?? foodsIn(i.name)?.[0]?.components?.[0]) === "milk") ? [...m.items, { name: "milk" }] : m.items);
    const run = (id, addMilk) => checkMenu(rulebookFor(RULES, PROPOSAL, id), RATES, {
      meals: judged.map((m) => ({ date: m.date, mealType: m.mealType, ageGroups: AGES, items: addMilk ? withMilk(m) : m.items })),
    });
    const asWritten = run(IN_FORCE, false);
    const milkAdded = Object.fromEntries(stages.map((id) => [id, run(id, true)]));
    results.push({
      ...menu,
      mealsWritten: menu.meals.length,
      mealsJudged: judged.length,
      meals: judged.map((m, at) => ({
        date: m.date, mealType: m.mealType, written: m.written,
        asWritten: { paid: asWritten.meals[at].reimbursable, missing: asWritten.meals[at].missing },
        milkAdded: { paid: milkAdded[IN_FORCE].meals[at].reimbursable, missing: milkAdded[IN_FORCE].meals[at].missing, fix: milkAdded[IN_FORCE].meals[at].smallestFix },
        proposal: { paid: milkAdded[last].meals[at].reimbursable, fix: milkAdded[last].meals[at].smallestFix },
      })),
    });
  }

  const all = results.flatMap((r) => r.meals.map((m) => ({ ...m, type: r.type, menu: r.id })));
  const tally = (list) => {
    const missingCount = {};
    for (const m of list) for (const part of m.milkAdded.missing) missingCount[part] = (missingCount[part] ?? 0) + 1;
    const paidToday = list.filter((m) => m.milkAdded.paid);
    return {
      meals: list.length,
      paidAsWritten: list.filter((m) => m.asWritten.paid).length,
      paidWithMilkAdded: paidToday.length,
      shortWithMilkAdded: list.length - paidToday.length,
      shortShare: share(list.length - paidToday.length, list.length),
      missing: Object.entries(missingCount).sort((a, b) => b[1] - a[1]),
      paidTodayNotUnderProposal: paidToday.filter((m) => !m.proposal.paid).length,
      proposalShare: share(paidToday.filter((m) => !m.proposal.paid).length, paidToday.length),
    };
  };
  const byType = Object.fromEntries([...new Set(all.map((m) => m.type))].map((t) => [t, tally(all.filter((m) => m.type === t))]));
  const byMeal = Object.fromEntries(["breakfast", "lunch", "supper", "snack"].map((t) => [t, tally(all.filter((m) => m.mealType === t))]));
  const proposalReasons = {};
  for (const m of all) if (m.milkAdded.paid && !m.proposal.paid) proposalReasons[m.proposal.fix] = (proposalReasons[m.proposal.fix] ?? 0) + 1;
  const summary = {
    ran: new Date().toISOString().slice(0, 10),
    rules: RULES.version,
    proposal: `${PROPOSAL.version}, last stage (${last})`,
    ages: AGES,
    menus: results.length,
    programs: new Set(results.map((r) => r.program)).size,
    states: [...new Set(results.map((r) => r.state).filter(Boolean))].sort(),
    mealsWritten: results.reduce((s, r) => s + r.mealsWritten, 0),
    mealsJudged: all.length,
    notJudged: { meals: results.reduce((s, r) => s + r.mealsWritten - r.mealsJudged, 0), foods: [...unknown.entries()].sort((a, b) => b[1] - a[1]) },
    namedByAPerson: Object.keys(named).length,
    overall: tally(all),
    // Menus a program served from, against menus a state or sponsor wrote as examples, which
    // are planned to comply: the second is a check that the engine does not cry wolf.
    realPrograms: tally(all.filter((m) => !SAMPLES.has(m.type))),
    samples: tally(all.filter((m) => SAMPLES.has(m.type))),
    // Breakfast, lunch and supper alone: many menus list one food for a snack where two are served.
    realMainMeals: tally(all.filter((m) => !SAMPLES.has(m.type) && m.mealType !== "snack")),
    realSnacks: tally(all.filter((m) => !SAMPLES.has(m.type) && m.mealType === "snack")),
    byType,
    byMeal,
    proposalReasons: Object.entries(proposalReasons).sort((a, b) => b[1] - a[1]),
    caveat: "Menus as published, not meals served. Milk is added at breakfast, lunch and supper when a menu names none. Children aged 3 to 5. A food the food list does not know is judged only when evals/real-menus/parts.json names its part; meals with any other unknown food are left out.",
  };
  if (SAVE) writeFileSync(join(ROOT, "evals/results/real-menus.json"), `${JSON.stringify({ summary, menus: results }, null, 2)}\n`);
  if (SAVE) writeFileSync(join(ROOT, "sites/tally/real-menus.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ ...summary, notJudged: { meals: summary.notJudged.meals, foods: summary.notJudged.foods.slice(0, 60) } }, null, 2));
}

main();
