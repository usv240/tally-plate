// The federal meal check that any agent site may call: the public meal pattern applied to the foods
// it is given, and nothing else. No page, no children, no log and no claim, so it returns only what
// the public rulebook says. Tally Plate and Meal Pattern Desk share it through their action
// bridges, with every origin (linking.md allows that for a read that returns only public facts).
import { rateFor } from "./claim.mjs";
import { checkMeal, sourceOf, validateMealInput } from "./rules.mjs";

const COMPONENTS = ["milk", "fruit", "vegetable", "grain", "meat_alt", "juice", "none"];
const MEALS = ["breakfast", "lunch", "supper", "snack"];
export const AGE_GROUPS = ["infant", "1-2", "3-5", "6-12", "13-18"];

export const ITEMS_SCHEMA = {
  type: "array",
  minItems: 1,
  maxItems: 40,
  description: "Every food and drink on the plate, one entry each, as the provider named it or as seen in their photo. Split a dish into its foods: a turkey sandwich is turkey and bread.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["name", "component"],
    properties: {
      name: {
        type: "string",
        minLength: 1,
        maxLength: 80,
        description: 'The food in plain English words, such as "green beans", also when the provider writes in another language.',
      },
      component: {
        type: "string",
        enum: COMPONENTS,
        description:
          "The one meal component this food counts toward. Fluid milk is milk. Cheese, yogurt, eggs, beans, meat, fish and nut butter are meat_alt. Bread, rice, pasta, cereal, oatmeal, crackers and tortillas are grain. 100% juice is juice, not fruit. Water, condiments, sweets and chips are none.",
      },
    },
  },
};

export const MEAL_TYPE_SCHEMA = {
  type: "string",
  enum: MEALS,
  description: "Which meal this is. Ask the provider when they have not said and the time of day does not make it plain.",
};

/** What a meal check takes: the foods, the meal and, when asked about them, the ages. */
export const CHECK_MEAL_INPUT = {
  type: "object",
  additionalProperties: false,
  required: ["items", "mealType"],
  properties: {
    items: ITEMS_SCHEMA,
    mealType: MEAL_TYPE_SCHEMA,
    ageGroups: {
      type: "array",
      maxItems: 5,
      description: "The age groups of the children who eat this meal.",
      items: { type: "string", enum: AGE_GROUPS },
    },
  },
};

/** Children of three to five, when the caller names no ages. */
const DEFAULT_AGES = ["3-5"];

/**
 * The meal pattern on the foods given, for the ages given. No day, no log, no names.
 *
 * :param RULES: The rulebook. :param RATES: The payment rates.
 * :param input.items: Foods, each with a name and the component it counts toward.
 * :param input.mealType: breakfast, lunch, supper or snack.
 * :param input.ageGroups: Optional. Defaults to children of three to five.
 */
export function publicMealCheck(RULES, RATES, input) {
  const items = input?.items;
  const mealType = input?.mealType;
  const ageGroups = input?.ageGroups?.length ? input.ageGroups : DEFAULT_AGES;
  const problem = validateMealInput({ items, mealType, ageGroups });
  if (problem) return { ok: false, reason: problem };
  const verdict = checkMeal(RULES, { items, mealType, ageGroups });
  return {
    ok: true,
    mealType,
    ageGroups,
    reimbursable: verdict.reimbursable,
    missing: verdict.missing,
    smallestFix: verdict.smallestFix,
    flags: verdict.flags,
    byAgeGroup: verdict.byAgeGroup,
    labelChecks: verdict.labelChecks.map((id) => RULES.label_checks.find((r) => r.id === id)?.description ?? id),
    explanation: verdict.explanation,
    payment: {
      perChild: { tier_1: rateFor(RATES, mealType, "tier_1"), tier_2: rateFor(RATES, mealType, "tier_2") },
      wouldBePaid: verdict.reimbursable,
      note: "Federal reimbursement for one child's meal in a family day care home, from USDA's rates for July 2026 to June 2027.",
    },
    rule: { version: RULES.version, source: RULES.source, paragraph: sourceOf(RULES, mealType), ratesVersion: RATES.version },
  };
}

/**
 * The check as a runtime action.
 *
 * :param options.callerOrigins: The sites that may call it through the bridge, such as ["*"].
 * :param options.availability: "bridge" to share it, or leave out for the page's own assistant.
 */
export function publicMealCheckAction(RULES, RATES, { callerOrigins = [], availability } = {}) {
  return {
    name: "check_meal",
    description:
      "Decide whether a plate is a reimbursable meal under the federal food program (CACFP) meal pattern. You only name the foods and their components: this tool decides. Give ageGroups for the children who eat it; without them it checks for children of three to five. Returns reimbursable true or false, the missing components, smallestFix (the one sentence to pass on), flags, label checks, what one child's meal pays at tier I and tier II, and the rule version and source. Changes nothing and keeps nothing.",
    effect: "read",
    ...(availability ? { availability, callerOrigins } : {}),
    inputSchema: CHECK_MEAL_INPUT,
    execute: (input) => publicMealCheck(RULES, RATES, input),
  };
}
