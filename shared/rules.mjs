// The food program meal pattern check. No model reasoning happens here.
//
// A model says what is on the plate. This decides whether that is a reimbursable meal and, if
// not, the smallest change that would make it one. The rules are data (cacfp_rules.json), and
// every verdict carries the version it was decided under. What each food counts as comes from
// USDA's own list (foods.mjs), so a model that calls chicken a fruit is overruled here.
//
// Ported from Tally's Python engine (tally/engine/rules.py). One copy, used by the provider's
// page, the sponsor's site, the Meal Pattern Desk and its MCP server. It runs unchanged in a
// browser page, a Web Worker and Node.
import { foodsIn, isFlavoredMilk, isVegetableJuice, otherPart, settleFoods, shownName, vegetableKind } from "./foods.mjs";

export const Component = Object.freeze({
  MILK: "milk",
  FRUIT: "fruit",
  VEGETABLE: "vegetable",
  GRAIN: "grain",
  MEAT_ALT: "meat_alt",
  JUICE: "juice", // a fruit, but it counts once a day, so it is tracked separately
  NONE: "none", // a food that counts toward no component, such as a condiment
});

export const MealType = Object.freeze({
  BREAKFAST: "breakfast",
  LUNCH: "lunch",
  SUPPER: "supper",
  SNACK: "snack",
});

export const AgeGroup = Object.freeze({
  INFANT: "infant",
  A1_2: "1-2",
  A3_5: "3-5",
  A6_12: "6-12",
  A13_18: "13-18",
});

const COMPONENTS = new Set(Object.values(Component));
const MEAL_TYPES = new Set(Object.values(MealType));
const AGE_GROUPS = new Set(Object.values(AgeGroup));

// Foods a provider is likely to have on hand, by the component they satisfy, so a fix names real
// food. A provider's own pantry list is checked first.
const COMMON_FOODS = {
  milk: ["milk"],
  fruit: ["apple slices", "banana", "orange slices", "pear"],
  vegetable: ["carrot sticks", "green beans", "peas"],
  grain: ["whole grain crackers", "brown rice", "whole wheat bread"],
  meat_alt: ["cheese", "yogurt", "beans", "chicken"],
};

// What only a label or the kitchen can settle, by the words in a food's name. The ids name the
// label_checks in cacfp_rules.json, which say what to look for.
const LABEL_CHECKS = [
  ["cereal_sugar", /\bcereals?\b/],
  ["yogurt_sugar", /\byogurt\b/],
  ["milk_substitute", /\b(soy|oat) ?milk\b/],
  ["juice_strength", /\b(juice|cider|smoothies?)\b/],
  ["cn_label", /\b(nuggets?|fish sticks?|corn dogs?|hot dogs?|meatballs?|ravioli|pizza)\b|\bchicken (patty|patties|strips|tenders)\b/],
  ["boxed_cheese", /\bmac(aroni)?\b.*\bcheese\b/],
  ["deep_fried", /(?<!(stir|air|pan|oven)[- ])\bfried\b(?! (rice|eggs?)\b)|\bfries\b|\btater tots\b|\bnuggets?\b|\bfish sticks?\b/],
];

// Under the proposed rule only (proposed_rules.json): foods that are usually fried or par-fried
// before anyone buys them, and foods that often hold a sugar substitute.
const USUALLY_FRIED = /(?<!(stir|air|pan|oven)[- ])\bfried\b(?! (rice|eggs?)\b)|\bfries\b|\btater tots\b|\bhash browns\b|\bnuggets?\b|\bfish sticks?\b|\bcorn dogs?\b|\bchicken (strips|tenders)\b/;
LABEL_CHECKS.push(["sugar_substitute", /\b(yogurt|cereals?|pudding|flavou?red milk|(chocolate|strawberry|vanilla) milk|sugar[- ]free|no sugar added|diet|lite|light|zero)\b/]);

const SNACK_ORDER = ["milk", "fruit", "vegetable", "grain", "meat_alt"];
// Flavored milk counts only from age 6 (7 CFR 226.20(a)(1)).
const UNFLAVORED_ONLY = new Set([AgeGroup.A1_2, AgeGroup.A3_5]);

const PART_NAMES = {
  fruit_or_vegetable: "a fruit or vegetable",
  fruit_vegetable_or_grain: "a fruit, vegetable or grain",
  meat_alt: "meat or meat alternate",
};
// A required part that any one of several components fills.
const ANY_OF = { fruit_or_vegetable: ["fruit", "vegetable"], fruit_vegetable_or_grain: ["fruit", "vegetable", "grain"] };
/** The paragraph of 7 CFR 226.20 that sets each meal's pattern for children. */
export const PARAGRAPHS = Object.freeze({ breakfast: "7 CFR 226.20(c)(1)", lunch: "7 CFR 226.20(c)(2)", supper: "7 CFR 226.20(c)(2)", snack: "7 CFR 226.20(c)(3)" });

/**
 * Where a verdict on a meal comes from, in a few words.
 *
 * :param rules: The rulebook the meal was judged under.
 * :param mealType: Which meal.
 * :return: The paragraph and the date the rule was read, such as "7 CFR 226.20(c)(2), as in
 *   force December 22, 2026". For a rulebook that is not in force, its own source without the link.
 */
export function sourceOf(rules, mealType) {
  const said = String(rules?.source ?? "");
  const asOf = /as in force ([^.]+)\./.exec(said)?.[1];
  return asOf ? `${PARAGRAPHS[mealType] ?? "7 CFR 226.20"}, as in force ${asOf}` : said.split(/\. https?:/)[0].replace(/\.$/, "");
}

/** A part of a meal in plain words. */
export const words = (part) => PART_NAMES[part] ?? part;
const capital = (value) => value.charAt(0).toUpperCase() + value.slice(1);
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");

/** Age group on a given day, from ISO dates ("2024-03-01"). */
export function ageGroupFor(birthDate, onDate) {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [oy, om, od] = onDate.split("-").map(Number);
  const years = oy - by - (om < bm || (om === bm && od < bd) ? 1 : 0);
  if (years < 1) return AgeGroup.INFANT;
  if (years <= 2) return AgeGroup.A1_2;
  if (years <= 5) return AgeGroup.A3_5;
  if (years <= 12) return AgeGroup.A6_12;
  return AgeGroup.A13_18;
}

/**
 * Check the shape of what a caller sent. A model, a partner site and the conformance check all
 * call this with values nobody vetted, so a bad value gets a reason, never a guess. A food on the
 * list may leave its component out, because the list settles it.
 */
export function validateMealInput({ items, mealType, ageGroups }) {
  if (!Array.isArray(items)) return "items must be a list.";
  if (items.length > 40) return "A plate has at most 40 items.";
  for (const item of items) {
    if (!item || typeof item.name !== "string" || !item.name.trim()) return "Each item needs a name.";
    if (item.name.length > 80) return "An item name has at most 80 characters.";
    if (item.component === undefined) {
      if (foodsIn(item.name)) continue;
      return `"${shownName(item.name)}" is not on the food list, so say which component it is: ${[...COMPONENTS].join(", ")}.`;
    }
    if (!COMPONENTS.has(item.component)) {
      return `Unknown component "${item.component}". Use one of: ${[...COMPONENTS].join(", ")}.`;
    }
  }
  if (!MEAL_TYPES.has(mealType)) return `Unknown meal "${mealType}". Use one of: ${[...MEAL_TYPES].join(", ")}.`;
  if (!Array.isArray(ageGroups)) return "ageGroups must be a list.";
  for (const group of ageGroups) {
    if (!AGE_GROUPS.has(group)) return `Unknown age group "${group}". Use one of: ${[...AGE_GROUPS].join(", ")}.`;
  }
  return null;
}

function labelChecks(rules, items) {
  const names = items.map((item) => item.name.toLowerCase());
  return LABEL_CHECKS.filter(([id, pattern]) => rules.label_checks.some((check) => check.id === id) && names.some((name) => pattern.test(name))).map(([id]) => id);
}

/** Whether this food would be out under a rulebook that does not pay for fried food. */
function isUsuallyFried({ name, of, component }) {
  if (USUALLY_FRIED.test(name.toLowerCase())) return true;
  // "Fried chicken sandwich" was split into chicken and bread, and only the chicken was fried.
  return Boolean(of) && [Component.MEAT_ALT, Component.VEGETABLE].includes(component) && USUALLY_FRIED.test(of.toLowerCase());
}

/** How many different vegetables could each fill a part of this meal. */
function vegetableKinds(foods, juiceCounts) {
  const vegetables = foods.filter((f) => f.component === Component.VEGETABLE || (juiceCounts && f.component === Component.JUICE && isVegetableJuice(f.name)));
  return new Set(vegetables.map((f) => vegetableKind(f.name))).size;
}

function fixPhrase(component, foods, pantry, mealType) {
  const flavored = component === Component.MILK && foods.find((food) => isFlavoredMilk(food.name));
  if (flavored) return `unflavored milk in place of the ${shownName(flavored.name).toLowerCase()}`;
  if (pantry?.[component]?.length) return pantry[component][0];
  if (component === Component.MEAT_ALT && mealType === MealType.BREAKFAST) return "yogurt";
  return COMMON_FOODS[component]?.[0] ?? words(component);
}

/** The parts of a meal these foods make up for one age group: from solid food, and from drinks. */
function partsOf(foods, { ageGroup, juiceCounts }) {
  const solid = new Set();
  const drinks = new Set();
  for (const { name, component } of foods) {
    if (component === Component.NONE) continue;
    if (component === Component.JUICE) {
      if (juiceCounts) drinks.add(isVegetableJuice(name) ? Component.VEGETABLE : Component.FRUIT);
    } else if (component === Component.MILK) {
      if (!UNFLAVORED_ONLY.has(ageGroup) || !isFlavoredMilk(name)) drinks.add(component);
    } else solid.add(component);
  }
  return { solid, drinks, all: new Set([...solid, ...drinks]) };
}

const VEGETABLE_FOR_GRAIN = "A different vegetable is standing in for the grain, which the proposal would allow at any home.";

/** A snack: two different components. Juice and milk together are only one of them (7 CFR 226.20(c)(3)). */
function judgeSnack(spec, foods, table) {
  const { solid, drinks, all } = partsOf(foods, table);
  const fresh = [...drinks].filter((part) => !solid.has(part));
  const grainFromVegetable = table.vegetableForGrain && !solid.has(Component.GRAIN) && vegetableKinds(foods, false) > 1;
  const counted = solid.size + (fresh.length ? 1 : 0) + (grainFromVegetable ? 1 : 0);
  const ok = counted >= spec.choose_any;
  const flags = [];
  if (grainFromVegetable) flags.push(VEGETABLE_FOR_GRAIN);
  if (fresh.length > 1 && !ok) {
    flags.push(`${fresh.includes(Component.MILK) ? "Juice and milk" : "Two juices"} together count as one component at snack.`);
  }
  const have = [...all].sort().map(words);
  return {
    ok,
    flags,
    // Another drink cannot fix a snack that already has one, so milk is not offered then.
    missing: SNACK_ORDER.filter((part) => !all.has(part) && !(fresh.length && part === Component.MILK))
      .slice(0, Math.max(0, spec.choose_any - counted)),
    explanation:
      `Snack needs ${spec.choose_any} different components. ` +
      (have.length ? `You have ${counted}: ${have.join(fresh.length > 1 ? " and " : ", ")}.` : "You have none."),
  };
}

/** Breakfast, lunch or supper: every required component, with the swaps the rules allow. */
function judgeMain(spec, foods, table) {
  const { all } = partsOf(foods, table);
  const missing = [];
  const flags = [];
  const mainMeal = table.mealType === MealType.LUNCH || table.mealType === MealType.SUPPER;
  // Vegetables beyond the one the meal needs. Each must be a different kind.
  let spare = mainMeal ? vegetableKinds(foods, table.juiceCounts) - 1 : 0;
  let meatForGrain = false;
  for (const part of spec.required) {
    if (ANY_OF[part]) {
      if (!ANY_OF[part].some((one) => all.has(one))) missing.push(Component.FRUIT);
      continue;
    }
    if (all.has(part)) continue;
    // A second vegetable may stand in for the fruit at lunch and supper, never the other way
    // round (7 CFR 226.20(a)(2)(ii)).
    if (part === Component.FRUIT && spare > 0) {
      spare -= 1;
      flags.push("A second, different vegetable is standing in for the fruit.");
      continue;
    }
    if (part === Component.GRAIN && table.vegetableForGrain && spare > 0) {
      spare -= 1;
      flags.push(VEGETABLE_FOR_GRAIN);
      continue;
    }
    // A meat or meat alternate may replace the grain at breakfast, up to three times a week.
    if (part === Component.GRAIN && all.has(Component.MEAT_ALT) && !table.grainSwapUsed && spec.substitutions.some((s) => s.replace === part && s.with === Component.MEAT_ALT)) {
      meatForGrain = true;
      flags.push("A meat or meat alternate is replacing the grain at breakfast. That is allowed up to three times a week.");
      continue;
    }
    missing.push(part);
  }
  const ok = !missing.length;
  const meal = capital(table.mealType);
  return {
    ok,
    flags,
    missing,
    meatForGrain,
    explanation: ok
      ? `${meal} has every required component: ${[...all].sort().map(words).join(", ")}.`
      : `${meal} needs ${spec.required.map(words).join(", ")}. Missing ${missing.map(words).join(", ")}.`,
  };
}

/**
 * Decide whether this plate is reimbursable for the children at the table.
 *
 * @param {object} rules      cacfp_rules.json, parsed, or a rulebook from proposal.mjs
 * @param {object} input
 * @param {{name: string, component: string}[]} input.items
 * @param {string} input.mealType
 * @param {string[]} input.ageGroups
 * @param {{juiceAlreadyCounted?: boolean, juiceWeekUsed?: boolean, grainSwapUsed?: boolean}} [input.day]
 *   what else the home served: juice at a better-paid meal that day, juice on as many days as the
 *   rulebook allows that week, a meat alternate for the grain at three breakfasts that week
 * @param {Record<string, string[]>} [input.pantry]       the provider's own foods, by component
 * @param {boolean} [input.settled]   the items are the "foods" of an earlier verdict, so take them as they are
 * @returns the verdict. "foods" is the plate as it was judged, and "onJuice" says that the meal
 *   counts only because its juice does. "meatForGrain" says it uses one of the week's three swaps.
 */
export function checkMeal(rules, { items, mealType, ageGroups, day = {}, pantry = null, settled = false }) {
  const { foods: asServed, notes } = settled ? { foods: items, notes: [] } : settleFoods(items);
  const flags = [...notes];
  const checks = labelChecks(rules, items);
  const plate = asServed.map((food) => {
    if (rules.fried_counts !== false || food.component === Component.NONE || !isUsuallyFried(food)) return food;
    flags.push(`"${shownName(food.of ?? food.name)}" is usually fried or partly fried before it is sold, so it would not count. One that was never fried still would.`);
    return { ...food, component: Component.NONE };
  });
  const verdict = (fields) => ({
    reimbursable: false,
    missing: [],
    smallestFix: "",
    flags,
    labelChecks: checks,
    ruleVersion: rules.version,
    explanation: "",
    byAgeGroup: {},
    foods: plate,
    onJuice: false,
    meatForGrain: false,
    ...fields,
  });

  const hasJuice = plate.some((food) => food.component === Component.JUICE);
  if (hasJuice && day.juiceAlreadyCounted) {
    flags.push("Juice has already counted once today, so it does not count again.");
  } else if (hasJuice && day.juiceWeekUsed) {
    flags.push(`Juice has already counted on ${rules.juice_days_per_week} days this week, so it would not count again.`);
  }
  if (day.grainSwapUsed) flags.push("A meat or meat alternate has already replaced the grain at three breakfasts this week.");

  const groups = [...new Set(ageGroups)];
  const childGroups = groups.filter((g) => g !== AgeGroup.INFANT);
  if (!groups.length) {
    // A meal pattern is defined per age group, so with nobody signed in there is no question to
    // answer. "Not reimbursable" would be a verdict nobody asked for.
    return verdict({
      flags: [
        "No children are signed in, so there is nobody to judge this meal for. " +
          "Take the roll first, or say which age groups to check.",
      ],
      explanation: "Components identified. No age group was given, so no verdict was reached.",
    });
  }
  if (!childGroups.length) {
    return verdict({
      flags: [
        "Only infants at this meal. Infants follow a separate meal pattern, " +
          "so Tally records the meal and does not judge it.",
      ],
      explanation: "Recorded for infants. The infant meal pattern is not modelled.",
    });
  }

  const spec = rules.meals[mealType];
  const table = { mealType, vegetableForGrain: rules.vegetable_for_grain === true, grainSwapUsed: day.grainSwapUsed === true };
  const judge = (foods, ageGroup, juiceCounts) =>
    (mealType === MealType.SNACK ? judgeSnack : judgeMain)(spec, foods, { ...table, ageGroup, juiceCounts });
  const passes = (foods, juiceCounts) => childGroups.every((group) => judge(foods, group, juiceCounts).ok);
  // Beans, peas and lentils count as a vegetable or as a meat alternate, so when the plate falls
  // short, try the other reading of each before saying no.
  const read = (juiceCounts) => {
    if (passes(plate, juiceCounts)) return plate;
    for (const [at, food] of plate.entries()) {
      const component = otherPart(food);
      if (!component) continue;
      const other = plate.map((f, i) => (i === at ? { ...f, component } : f));
      if (passes(other, juiceCounts)) return other;
    }
    return null;
  };

  const juiceCounts = !day.juiceAlreadyCounted && !day.juiceWeekUsed;
  const passing = read(juiceCounts);
  const foods = passing ?? plate;
  for (const [at, food] of foods.entries()) {
    if (food.component !== plate[at].component) {
      flags.push(`"${shownName(food.name)}" was counted as a ${words(food.component)} here. Beans, peas and lentils can be either a vegetable or a meat alternate.`);
    }
  }
  const byGroup = childGroups.map((group) => [group, judge(foods, group, juiceCounts)]);
  const [, worst] = byGroup.find(([, judged]) => !judged.ok) ?? byGroup[0];
  flags.push(...worst.flags);
  const tooYoung = childGroups.filter((group) => UNFLAVORED_ONLY.has(group));
  if (tooYoung.length && foods.some((f) => f.component === Component.MILK && isFlavoredMilk(f.name))) {
    flags.push(`Flavored milk counts only from age 6, so it does not count for ages ${listed(tooYoung)}.`);
  }

  let smallestFix = "";
  if (!passing && worst.missing.length) {
    const names = worst.missing.map((part) => fixPhrase(part, foods, pantry, mealType));
    const swap = names.find((name) => name.includes(" in place of "));
    const add = names.filter((name) => name !== swap);
    const steps = [...(add.length ? [`Add ${listed(add)}`] : []), ...(swap ? [`${add.length ? "serve" : "Serve"} ${swap}`] : [])].join(", ");
    smallestFix = names.length === 1
      ? `${steps} and this ${mealType} qualifies.`
      : `This ${mealType} is short ${names.length} components. ${steps}, and it qualifies.`;
  }
  return verdict({
    reimbursable: Boolean(passing),
    missing: worst.missing,
    smallestFix,
    explanation: worst.explanation,
    byAgeGroup: Object.fromEntries(byGroup.map(([group, judged]) => [group, judged.ok])),
    foods,
    onJuice: Boolean(passing) && hasJuice && !read(false),
    meatForGrain: Boolean(passing) && byGroup.some(([, judged]) => judged.meatForGrain),
  });
}

const STROKE_ORDER = ["milk", "meat_alt", "grain", "vegetable", "fruit"];
const STROKE_NAMES = {
  milk: "Milk",
  meat_alt: "Meat",
  grain: "Grain",
  vegetable: "Veg",
  fruit: "Fruit",
  fruit_or_vegetable: "Fruit or veg",
  fruit_vegetable_or_grain: "Fruit, veg or grain",
  any: "Any part",
};

/**
 * A meal as the strokes of a tally: one for each part it needs, in the order they are drawn.
 *
 * @param {object} rules      the rulebook the meal was judged under
 * @param {string} mealType
 * @param {string[] | null} [missing]   the verdict's "missing", or null before there is a verdict
 * @returns {{part: string, name: string, filled: boolean}[]}
 */
export function tallyOf(rules, mealType, missing = null) {
  const { required, choose_any: any } = rules.meals[mealType];
  const stroke = (part, filled) => ({ part, name: STROKE_NAMES[part], filled: missing !== null && filled });
  if (!required) return Array.from({ length: any }, (_, at) => stroke("any", at < any - (missing?.length ?? 0)));
  // A part that several components can fill has no place in the usual order, so it comes last.
  const place = (part) => (STROKE_ORDER.includes(part) ? STROKE_ORDER.indexOf(part) : STROKE_ORDER.length);
  return [...required]
    .sort((a, b) => place(a) - place(b))
    .map((part) => stroke(part, ![part, ...(ANY_OF[part] ?? [])].some((one) => missing?.includes(one))));
}

const some = (names) => new RegExp(`\\b(?:${names.split(",").map((n) => n.trim()).join("|")})(?:e?s)?\\b`);
const MILK_FOODS = some(`milk, buttermilk, cheese, cheddar, mozzarella, ricotta, queso, yogurt, kefir, butter, cream,
  creamer, custard, pudding, sherbet, ranch, whey, half and half, chocolate, alfredo`);
const WHEAT_FOODS = `wheat, bread, cornbread, flatbread, breadstick, breaded, toast, bagel, bun, roll, biscuit, muffin, pancake,
  waffle, crepe, croissant, cracker, saltine, pretzel, pasta, macaroni, spaghetti, noodle, penne, ziti, orzo, lasagna,
  ravioli, couscous, bulgur, farina, cereal, tortilla, pita, naan, pizza, pizza crust, dumpling, stuffing, crouton, nugget,
  fish stick, cake, cookie, donut, doughnut, danish, pastry, pastrie, pop tart, pie, brownie, gravy, soy sauce, burrito, seitan`;
// The foods that set off each allergy. Matching is generous on purpose.
const ALLERGY_FAMILIES = {
  dairy: MILK_FOODS,
  milk: MILK_FOODS,
  peanut: some("peanut, peanut butter, nut butter, mixed nut, nut, trail mix"),
  "tree nut": some(`almond, walnut, cashew, pecan, hazelnut, pistachio, macadamia, brazil nut, pine nut, nut, nut butter, nutella,
    trail mix, granola, pesto`),
  egg: some(`egg, omelet, omelette, quiche, mayo, mayonnaise, french toast, pancake, waffle, crepe, custard, muffin, cake, cookie,
    brownie, donut, doughnut, coleslaw, potato salad, tuna salad, chicken salad, macaroni salad, meatball, meatloaf`),
  wheat: some(WHEAT_FOODS),
  gluten: some(`${WHEAT_FOODS}, barley, rye, malt, oat, oatmeal, granola`),
  soy: some("soy, soymilk, soybean, tofu, edamame, tempeh, miso"),
  fish: some("fish, salmon, tuna, cod, tilapia, pollock, catfish, sardine, anchovy, halibut, trout"),
  shellfish: some("shellfish, shrimp, crab, lobster, clam, oyster, scallop, mussel, crawfish, prawn"),
  sesame: some("sesame, tahini, hummus, falafel, halva"),
};
// Names that hold a trigger's word and not the food: soy milk has no dairy in it.
const NOT_THAT = {
  egg: /\brice cakes?\b/g,
  dairy: /\b(soy|oat|almond|rice|coconut|cashew|pea|hemp) ?(milk|yogurt)\b|\b(peanut|almond|cashew|nut|seed|sunflower|apple|cocoa) butter\b|\bcream of wheat\b|\bdairy[- ]free( \w+)?\b|\bvegan \w+\b/g,
  wheat: /\b(corn|rice) (tortilla|cracker|cake|noodle)s?\b|\bgluten[- ]free( \w+)?\b/g,
};
NOT_THAT.milk = NOT_THAT.dairy;
NOT_THAT.gluten = NOT_THAT.wheat;

/**
 * Which children have an allergy matching something on this plate. Runs before anything is
 * written. Matching is generous on purpose: a dairy allergy catches milk, cheese, yogurt and
 * the cheese in a pizza, because missing one is far worse than one unnecessary question.
 *
 * @param {{name: string}[]} items
 * @param {Record<string, string[]>} allergiesByChild
 * @returns {Record<string, string[]>}
 */
export function allergyConflicts(items, allergiesByChild) {
  const plate = items.map((item) => {
    const name = item.name.trim().toLowerCase();
    const inside = foodsIn(name) ?? [];
    return { name, all: [name, ...(inside.length > 1 ? inside.map((food) => food.name) : [])] };
  });
  const out = {};
  for (const [childId, allergies] of Object.entries(allergiesByChild)) {
    const hits = new Set();
    for (const allergy of allergies) {
      const key = allergy.trim().toLowerCase();
      if (!key) continue;
      const family = ALLERGY_FAMILIES[key];
      const matches = (name) => (family ? family.test(NOT_THAT[key] ? name.replace(NOT_THAT[key], " ") : name) : name.includes(key));
      for (const { name, all } of plate) if (all.some(matches)) hits.add(name);
    }
    if (hits.size) out[childId] = [...hits];
  }
  return out;
}

/**
 * Whether a meal counts for this child only with a written note about milk on file. Milk is
 * required at breakfast, lunch and supper. A child who cannot have it is served a substitute
 * that meets USDA's nutrient standard, and the home keeps the request (7 CFR 226.20(g)).
 */
export function needsMilkNote(mealType, allergies) {
  return mealType !== MealType.SNACK && allergies.some((allergy) => ["dairy", "milk", "lactose"].includes(allergy.trim().toLowerCase()));
}
