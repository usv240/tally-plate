// Checks a whole menu at once: sample menus to look at and download, and a visitor's own
// file as CSV or JSON. Everything runs where it is called. On a page, the file is read in
// the browser and sent nowhere. The Desk's API and its MCP server use the same check.
import { claimDay, juiceLosers, rateFor } from "./claim.mjs";
import { componentFor, foodsIn, isWholeGrain } from "./foods.mjs";
import { AgeGroup, Component, checkMeal, validateMealInput } from "./rules.mjs";

export const MOST_MEALS = 62;
const MOST_BYTES = 256 * 1024;
const MEAL_TYPES = ["breakfast", "lunch", "supper", "snack"];
const COMPONENTS = Object.values(Component);
const CHILD_AGE_GROUPS = Object.values(AgeGroup).filter((group) => group !== AgeGroup.INFANT);

/** A food with the part it counts toward. A dish has several, so it goes by its name alone. */
const food = (name) => {
  const component = componentFor(name);
  return component ? { name, component } : { name };
};
const meal = (date, mealType, ...names) => ({ date, mealType, items: names.map(food) });

/** Menus to try. Each one shows something the rules do. All are made up. */
export const PRESETS = [
  {
    id: "week",
    name: "One ordinary week",
    about: "Fifteen meals for six children. Two lunches went out one food short.",
    children: 6,
    tier: "tier_1",
    meals: ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].flatMap((date, at) => [
      meal(date, "breakfast", "milk", "banana", "oatmeal"),
      at === 1
        ? meal(date, "lunch", "milk", "chicken", "brown rice", "green beans")
        : at === 3
          ? meal(date, "lunch", "milk", "cheese", "apple slices", "carrots")
          : meal(date, "lunch", "milk", "turkey sandwich", "peas", "orange slices"),
      meal(date, "snack", "crackers", "apple slices"),
    ]),
  },
  {
    id: "juice",
    name: "Juice twice, then four meals",
    about: "Juice counts at one meal a day. A home is paid for two meals and one snack a day for each child.",
    children: 6,
    tier: "tier_1",
    meals: [
      meal("2026-12-07", "breakfast", "milk", "oatmeal", "orange juice"),
      meal("2026-12-07", "lunch", "milk", "turkey sandwich", "peas", "apple juice"),
      meal("2026-12-07", "snack", "yogurt", "berries"),
      meal("2026-12-08", "breakfast", "milk", "oatmeal", "banana"),
      meal("2026-12-08", "lunch", "milk", "black beans", "brown rice", "corn", "mango"),
      meal("2026-12-08", "snack", "whole grain crackers", "cheese"),
      meal("2026-12-08", "supper", "milk", "fish", "potatoes", "whole wheat bread", "peaches"),
    ],
  },
  {
    id: "grains",
    name: "White bread all week",
    about: "One grain a day must be whole grain-rich. In a 2025 USDA study, 55 percent of programs met it.",
    children: 6,
    tier: "tier_1",
    meals: [
      meal("2026-12-07", "breakfast", "milk", "pancakes", "strawberries"),
      meal("2026-12-07", "lunch", "milk", "grilled cheese", "tomatoes", "grapes"),
      meal("2026-12-08", "breakfast", "milk", "oatmeal", "blueberries"),
      meal("2026-12-08", "lunch", "milk", "spaghetti and meatballs", "pears"),
      meal("2026-12-09", "lunch", "milk", "chicken", "white rice", "broccoli", "pineapple"),
      meal("2026-12-09", "snack", "crackers", "cheese"),
    ],
  },
  {
    id: "snacks",
    name: "Snacks that trip people up",
    about: "A snack needs two different components. Juice with milk is the pair that never counts.",
    children: 6,
    tier: "tier_1",
    meals: [
      meal("2026-12-07", "snack", "apple juice", "milk"),
      meal("2026-12-08", "snack", "apple slices", "banana"),
      meal("2026-12-09", "snack", "yogurt", "berries"),
      meal("2026-12-10", "snack", "whole grain crackers", "milk"),
      meal("2026-12-11", "snack", "cookies", "milk"),
    ],
  },
  {
    id: "swap",
    name: "Two vegetables, no fruit",
    about: "A second, different vegetable can stand in for the fruit at lunch. The same vegetable twice cannot.",
    children: 6,
    tier: "tier_1",
    meals: [
      meal("2026-12-07", "lunch", "milk", "chicken", "brown rice", "green beans", "carrots"),
      meal("2026-12-08", "lunch", "milk", "chicken", "whole wheat tortilla", "corn", "corn on the cob"),
      meal("2026-12-09", "supper", "milk", "fish", "whole grain pasta", "broccoli", "peaches"),
    ],
  },
];

/** One line of CSV as its fields. Quoted fields may hold commas and doubled quotes. */
function fields(line) {
  const out = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { value += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else value += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(value); value = ""; }
    else value += c;
  }
  out.push(value);
  return out.map((v) => v.trim());
}

/** "chicken", "turkey sandwich" or "quinoa salad: grain" as a food, or a reason it cannot be read. */
function readFood(text) {
  const [name, said] = text.split(":").map((s) => s.trim());
  if (!said) {
    return foodsIn(name) ? { item: food(name) } : { reason: `"${name}" is not in the food list. Say what it counts as, such as "${name}: grain".` };
  }
  const wanted = said.toLowerCase().replace(/\s+/g, "_");
  return COMPONENTS.includes(wanted)
    ? { item: { name, component: wanted } }
    : { reason: `"${said}" is not a component. Use ${COMPONENTS.join(", ")}.` };
}

/**
 * Read a menu file.
 *
 * CSV needs a header with "meal" and "foods", and may have "date". Foods are separated by
 * semicolons. A listed food or dish goes by its name, and any other as "name: component".
 * Any other column, such as a name, is ignored and does not appear in a result.
 * JSON is a list of meals, or {meals, children, tier}, in the shape the API takes.
 *
 * :return: {ok: true, menu: {meals, children, tier}} or {ok: false, reason}.
 */
export function parseMenu(text) {
  const raw = String(text ?? "").replace(/^\uFEFF/, "").trim();
  if (!raw) return { ok: false, reason: "The file is empty." };
  if (raw.length > MOST_BYTES) return { ok: false, reason: "The file is over 256 KB." };
  let meals = [];
  let children = 1;
  let tier = "tier_1";
  if (/^[[{]/.test(raw)) {
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return { ok: false, reason: "This looks like JSON, but it cannot be read. Check for a missing comma or bracket." };
    }
    const list = Array.isArray(value) ? value : value.meals;
    if (!Array.isArray(list)) return { ok: false, reason: 'The JSON needs a list called "meals".' };
    if (!Array.isArray(value)) {
      children = value.children ?? 1;
      tier = value.tier ?? "tier_1";
    }
    for (const [at, m] of list.entries()) {
      if (!m || typeof m !== "object" || !Array.isArray(m.items)) return { ok: false, reason: `Meal ${at + 1} needs a mealType and a list of items.` };
      const items = [];
      for (const i of m.items) {
        const read = typeof i === "string" ? readFood(i) : i?.component ? { item: { name: String(i.name ?? ""), component: i.component } } : readFood(String(i?.name ?? ""));
        if (read.reason) return { ok: false, reason: `Meal ${at + 1}: ${read.reason}` };
        items.push(read.item);
      }
      meals.push({ ...(m.date ? { date: String(m.date).slice(0, 10) } : {}), mealType: m.mealType, items });
    }
  } else {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim());
    const head = fields(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ""));
    const at = { date: head.indexOf("date"), meal: Math.max(head.indexOf("meal"), head.indexOf("mealtype")), foods: Math.max(head.indexOf("foods"), head.indexOf("items")) };
    if (at.meal < 0 || at.foods < 0) return { ok: false, reason: 'The first line must name the columns, such as "date,meal,foods".' };
    for (const [n, line] of lines.slice(1).entries()) {
      const row = fields(line);
      const items = [];
      for (const part of (row[at.foods] || "").split(";").map((s) => s.trim()).filter(Boolean)) {
        const read = readFood(part);
        if (read.reason) return { ok: false, reason: `Line ${n + 2}: ${read.reason}` };
        items.push(read.item);
      }
      meals.push({ ...(at.date >= 0 && row[at.date] ? { date: row[at.date].slice(0, 10) } : {}), mealType: (row[at.meal] || "").toLowerCase(), items });
    }
  }
  if (!meals.length) return { ok: false, reason: "The file names no meals." };
  if (meals.length > MOST_MEALS) return { ok: false, reason: `The file holds ${meals.length} meals. Check up to ${MOST_MEALS} at a time.` };
  if (!Number.isInteger(children) || children < 1 || children > 200) return { ok: false, reason: "children must be a whole number from 1 to 200." };
  if (!["tier_1", "tier_2"].includes(tier)) return { ok: false, reason: 'tier must be "tier_1" or "tier_2".' };
  for (const [n, m] of meals.entries()) {
    if (!MEAL_TYPES.includes(m.mealType)) return { ok: false, reason: `Meal ${n + 1}: "${m.mealType}" is not a meal. Use ${MEAL_TYPES.join(", ")}.` };
    const problem = validateMealInput({ items: m.items, mealType: m.mealType, ageGroups: ["3-5"] });
    if (problem) return { ok: false, reason: `Meal ${n + 1}: ${problem}` };
  }
  return { ok: true, menu: { meals, children, tier } };
}

/** The Monday of a date's week. The rules say "per week" without saying where one starts. */
export function weekOf(date) {
  const day = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return null;
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The meals past a limit of so many a week. The best-paid ones keep their place, then the earliest. */
function pastWeekLimit(results, limit, worth) {
  const weeks = new Map();
  for (const r of results) {
    const week = r.date && weekOf(r.date);
    if (week) weeks.set(week, [...(weeks.get(week) ?? []), r]);
  }
  return [...weeks.values()].flatMap((week) => week.sort((a, b) => worth(b) - worth(a) || a.date.localeCompare(b.date)).slice(limit));
}

/**
 * The verdict on every meal, and the dollars that are safe and at stake.
 *
 * Meals with the same date share one day's rules: juice counts at one meal, a home is paid for
 * at most two meals and one snack (or one meal and two snacks) per child, and one grain must be
 * whole grain-rich. A meat alternate may replace the grain at three breakfasts a week. A meal
 * without a date is judged on its own.
 *
 * :param rules: The rules in force, or a rulebook from proposal.mjs.
 * :param menu: {meals, children, tier}, as parseMenu() returns it. A meal may name the
 *   `ageGroups` at the table; without them it is judged for every child age group.
 * :return: {meals, days, summary}. Each meal has its verdict, `amount` (what it is worth),
 *   `pays` (what it brings on its day) and `couldAdd` (what fixing it would add to its day).
 */
export function checkMenu(rules, rates, { meals, children = 1, tier = "tier_1" }) {
  const judge = (m, day = {}) => checkMeal(rules, { items: m.items, mealType: m.mealType, ageGroups: m.ageGroups ?? CHILD_AGE_GROUPS, day });
  /** Judge a meal again, now that another meal has used up something it leaned on. */
  const again = (r, used) => {
    r.used = { ...r.used, ...used };
    r.verdict = judge(r, r.used);
  };
  const forAll = (dollars) => Math.round(dollars * 100 * children) / 100;
  const dayPays = (served) => claimDay(rates, served.map((r) => r.mealType), tier);

  const results = meals.map((m) => ({ ...m, verdict: judge(m) }));
  const byDay = new Map();
  for (const [at, r] of results.entries()) {
    const key = r.date || `meal ${at}`;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(r);
  }

  for (const served of byDay.values()) {
    const losers = juiceLosers(rates, served.map((r) => ({ mealType: r.mealType, onJuice: r.verdict.onJuice, r })), tier);
    for (const { r } of losers) again(r, { juiceAlreadyCounted: true });
  }
  const worth = (r) => rateFor(rates, r.mealType, tier);
  if (rules.juice_days_per_week) {
    for (const r of pastWeekLimit(results.filter((r) => r.verdict.onJuice), rules.juice_days_per_week, worth)) again(r, { juiceWeekUsed: true });
  }
  const swap = rules.meals.breakfast.substitutions.find((s) => s.replace === Component.GRAIN);
  if (swap) for (const r of pastWeekLimit(results.filter((r) => r.verdict.meatForGrain), swap.limit_per_week, worth)) again(r, { grainSwapUsed: true });

  const days = [];
  for (const served of byDay.values()) {
    const good = served.filter((r) => r.verdict.reimbursable);
    const { amount, dropped } = dayPays(good);
    for (const mealType of dropped) good.findLast((r) => r.mealType === mealType && !r.overDailyMaximum).overDailyMaximum = true;
    for (const r of served) {
      r.amount = forAll(rateFor(rates, r.mealType, tier));
      r.pays = r.verdict.reimbursable && !r.overDailyMaximum ? r.amount : 0;
      r.couldAdd = r.verdict.reimbursable ? 0 : forAll(dayPays([...good, r]).amount - amount);
    }
    const day = { date: served[0].date, pays: forAll(amount), atStake: forAll(dayPays(served).amount - amount) };
    // A name such as "bread" does not say whether it is whole grain, so this is for the provider to check.
    const grains = good.filter((r) => r.verdict.foods.some((f) => f.component === Component.GRAIN));
    const whole = served.some((r) => r.verdict.foods.some((f) => f.component === Component.GRAIN && isWholeGrain(f.name)));
    if (day.date && grains.length && !whole) {
      const cheapest = grains.reduce((low, r) => (r.amount < low.amount ? r : low));
      day.wholeGrainAtRisk = cheapest.pays;
      day.check = `No food here is named as whole grain. One grain a day must be whole grain-rich, or the ${cheapest.mealType} is not paid. Check the label.`;
    }
    days.push(day);
  }

  const total = (list, field) => Math.round(list.reduce((sum, one) => sum + (one[field] || 0) * 100, 0)) / 100;
  const count = (test) => results.filter(test).length;
  return {
    meals: results.map(({ verdict, used, overDailyMaximum = false, ...m }) => ({
      ...m,
      reimbursable: verdict.reimbursable,
      missing: verdict.missing,
      smallestFix: verdict.smallestFix,
      flags: verdict.flags,
      overDailyMaximum,
    })),
    days: days.filter((day) => day.date),
    summary: {
      meals: results.length,
      reimbursable: count((r) => r.verdict.reimbursable),
      toFix: count((r) => !r.verdict.reimbursable),
      overDailyMaximum: count((r) => r.overDailyMaximum),
      children,
      tier,
      wouldBePaid: total(days, "pays"),
      atStake: total(days, "atStake"),
      wholeGrainAtRisk: total(days, "wholeGrainAtRisk"),
    },
  };
}

/** A menu as the CSV this module reads. A food the list knows goes by its name alone. */
export function menuToCsv({ meals }) {
  const cell = (s) => (/[",]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
  const named = ({ name, component }) => (!component || componentFor(name) === component ? name : `${name}: ${component}`);
  return `date,meal,foods\n${meals.map((m) => [m.date || "", m.mealType, m.items.map(named).join("; ")].map(cell).join(",")).join("\n")}\n`;
}
