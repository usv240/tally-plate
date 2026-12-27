// Meal Pattern Desk's MCP server: the public rulebook as tools any agent can call.
//
// This file is the tools. protocol.mjs puts them behind the Model Context Protocol, over plain
// HTTP POST, which is the transport a browser agent can use. Every tool is read only: nothing
// here records a meal, changes a rule or touches a claim. The worst a caller can do is learn
// what the published tables say.
//
// The answers come from the same rule engine the provider's page and the sponsor's site
// run (shared/rules.mjs, shared/claim.mjs), so the three never disagree about a plate.
//
// The server offers all three things an MCP server can: tools (here), and the rules as files and
// ready-made requests (library.mjs). Two tools also name a view, which an AI app that supports
// MCP Apps draws in its chat.
import { claimDay, lostValue, rateFor } from "../../sites/desk/shared/claim.mjs";
import { checkMenu, MOST_MEALS } from "../../sites/desk/shared/menu.mjs";
import { citation, IN_FORCE, rulebookFor, rulebookIds } from "../../sites/desk/shared/proposal.mjs";
import { PROPOSAL, RATES, RULES } from "../../sites/desk/shared/rulebook.mjs";
import { checkMeal, sourceOf, tallyOf, validateMealInput, words } from "../../sites/desk/shared/rules.mjs";
import { TALLY_VIEW } from "./library.mjs";

const MEALS = ["breakfast", "lunch", "supper", "snack"];
const CHILD_AGE_GROUPS = ["1-2", "3-5", "6-12", "13-18"];
const AGE_GROUPS = ["infant", ...CHILD_AGE_GROUPS];
const COMPONENTS = ["milk", "fruit", "vegetable", "grain", "meat_alt", "juice", "none"];
const TIERS = ["tier_1", "tier_2"];
const RULEBOOKS = rulebookIds(PROPOSAL);

/** What the server tells a client about itself. */
export const INSTRUCTIONS =
  "The federal Child and Adult Care Food Program meal pattern for children, and the day care home payment rates, as versioned data. " +
  "Read only. Every answer carries the rule version and its source. " +
  "USDA's proposed rule of December 4, 2026 is here too, as a separate rulebook marked proposed. It is not law, and it is used only when a caller asks for it. " +
  "What a food counts as comes from USDA's crediting handbook, so a common food needs only its name, and a wrong component is corrected. " +
  "Portion sizes and the infant meal pattern are not modelled. This is a demo, not an official USDA service.";

/** A caller's value was refused. The tool answers with isError and this reason. */
export class Refusal extends Error {}

const oneOf = (value, allowed, name) => {
  if (!allowed.includes(value)) throw new Refusal(`${name} must be one of: ${allowed.join(", ")}.`);
  return value;
};

/** The rulebook a caller asked for. Without one it is the rules in force, which decide payments. */
const rulebookOf = ({ rulebook = IN_FORCE }) => rulebookFor(RULES, PROPOSAL, oneOf(rulebook, RULEBOOKS, "rulebook"));

const version = () => ({
  mealPattern: citation(rulebookFor(RULES, PROPOSAL)),
  rates: {
    version: RATES.version,
    effectiveFrom: RATES.effective_from,
    effectiveTo: RATES.effective_to,
    source: RATES.source,
  },
});

const RULEBOOK = {
  type: "string",
  enum: RULEBOOKS,
  description:
    "Optional. in_force, the default, is the rules that decide payments today. proposed_2027, proposed_2028 and proposed_2029 are USDA's proposal of December 4, 2026 as it would stand from October 1 of that year. A proposal is not law.",
};

const FOODS = {
  type: "array",
  minItems: 1,
  maxItems: 40,
  description: "Every food and drink on the plate. A dish goes by its name: a turkey sandwich is judged as turkey and bread.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: {
      name: { type: "string", minLength: 1, maxLength: 80, description: 'The food, such as "green beans".' },
      component: {
        type: "string",
        enum: COMPONENTS,
        description:
          "Optional for common foods, which are looked up. Fluid milk is milk. Cheese, yogurt, eggs, beans, meat, fish and nut butter are meat_alt. Bread, rice, pasta, cereal, oatmeal, crackers and tortillas are grain. 100% juice is juice, not fruit. Water, condiments, sweets and chips are none.",
      },
    },
  },
};

/**
 * Read a menu a caller sent and check all of it.
 *
 * :param args: {meals, children?, tier?, rulebook?}, unchecked.
 * :return: What checkMenu() returns, with `rulebook`, the rulebook it was judged under.
 * :raises Refusal: With the reason, when a value cannot be used.
 */
export function readMenu(args) {
  if (!Array.isArray(args?.meals)) throw new Refusal('Send {"meals": [{"date": "2026-12-07", "mealType": "lunch", "items": [{"name": "milk"}]}]}.');
  if (args.meals.length < 1 || args.meals.length > MOST_MEALS) throw new Refusal(`A menu holds 1 to ${MOST_MEALS} meals.`);
  const children = args.children === undefined ? 1 : args.children;
  if (!Number.isInteger(children) || children < 1 || children > 200) throw new Refusal("children must be a whole number from 1 to 200.");
  const tier = args.tier === undefined ? "tier_1" : oneOf(args.tier, TIERS, "tier");
  const meals = args.meals.map((meal, at) => {
    if (meal === null || typeof meal !== "object" || Array.isArray(meal)) throw new Refusal(`meals[${at}] must be an object.`);
    const problem = validateMealInput({ items: meal.items, mealType: meal.mealType, ageGroups: [] });
    if (problem) throw new Refusal(`meals[${at}]: ${problem}`);
    if (!meal.items.length) throw new Refusal(`meals[${at}]: Name at least one food.`);
    return {
      ...(typeof meal.date === "string" && meal.date ? { date: meal.date.slice(0, 10) } : {}),
      ...(typeof meal.label === "string" ? { label: meal.label.slice(0, 80) } : {}),
      mealType: meal.mealType,
      items: meal.items.map(({ name, component }) => ({ name, component })),
    };
  });
  const rulebook = rulebookOf(args);
  return { ...checkMenu(rulebook, RATES, { meals, children, tier }), rulebook };
}

const TOOLS = [
  {
    name: "rule_version",
    title: "Rulebook version",
    description:
      "The version of the meal pattern and of the payment rates these answers come from, when each took effect, what changed last, and the source. Call it to record which rules a meal or a claim was judged under, or to check that two parties use the same ones.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => ({
      ...version(),
      lastChange: RULES.last_change,
      notModelled: ["portion sizes", "the infant meal pattern", "Alaska and Hawaii rates"],
      note: RULES.note,
      proposed: { rulebooks: RULEBOOKS.filter((id) => id !== IN_FORCE), docket: PROPOSAL.docket, commentsThrough: PROPOSAL.comments.through, note: PROPOSAL.note },
    }),
  },
  {
    name: "proposed_changes",
    title: "What USDA has proposed to change",
    description:
      "The changes to these meal patterns that USDA proposed on December 4, 2026: what each rule is now, what it would become, when it would start, and where and until when anyone can comment. A proposal, not law. To judge a plate or a menu under it, give the other tools a rulebook.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => ({
      title: PROPOSAL.title,
      status: PROPOSAL.status,
      note: PROPOSAL.note,
      changes: PROPOSAL.stages.flatMap((stage) => stage.changes.map(({ title, now, then, starts, cite }) => ({ about: title, now, proposed: then, starts, cite, rulebook: stage.id }))),
      comments: { docket: PROPOSAL.docket, through: PROPOSAL.comments.through, at: PROPOSAL.comments.url },
      source: PROPOSAL.source,
    }),
  },
  {
    name: "meal_pattern",
    title: "What a meal needs",
    description:
      "What one meal must contain to be reimbursable: the required components, the substitutions allowed, the daily rules, the label checks and, for an age group, the milk to serve. Give the meal, and an age group for the milk rule.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mealType"],
      properties: {
        mealType: { type: "string", enum: MEALS, description: "Which meal." },
        ageGroup: { type: "string", enum: AGE_GROUPS, description: "Optional. The child's age group, in years." },
        rulebook: RULEBOOK,
      },
    },
    run: (args) => {
      const mealType = oneOf(args.mealType, MEALS, "mealType");
      const ageGroup = args.ageGroup === undefined ? null : oneOf(args.ageGroup, AGE_GROUPS, "ageGroup");
      const rulebook = rulebookOf(args);
      const spec = rulebook.meals[mealType];
      const pattern = { mealType, components: rulebook.components };
      if (mealType === "snack") {
        pattern.chooseAny = spec.choose_any;
        pattern.from = spec.from;
        pattern.notAllowed = spec.forbidden_pairs.map((p) => p.note);
        pattern.inWords = `A snack needs ${spec.choose_any} different components from: ${spec.from.map(words).join(", ")}.`;
      } else {
        pattern.required = spec.required;
        pattern.substitutions = spec.substitutions.map((s) => s.note);
        pattern.inWords = `${mealType[0].toUpperCase()}${mealType.slice(1)} needs: ${spec.required.map(words).join(", ")}.`;
      }
      pattern.dailyRules = rulebook.daily_rules.map((r) => r.description);
      pattern.labelChecks = rulebook.label_checks.map((r) => r.description);
      if (ageGroup === "infant") pattern.ageGroup = { ageGroup, note: RULES.infants.note };
      else if (ageGroup) pattern.ageGroup = { ageGroup, milk: RULES.milk_by_age[ageGroup], milkRuleSince: RULES.last_change.on };
      return { ...pattern, portionSizes: "Not modelled here.", rule: citation(rulebook) };
    },
  },
  {
    name: "check_components",
    title: "Check a plate",
    description:
      "Decide whether a plate is a reimbursable meal. You name the foods; this tool decides what each one counts as and whether the meal qualifies. Returns reimbursable, each part of the meal and whether the plate fills it, the missing components, the smallest fix in one sentence, flags and label checks. Records nothing.",
    view: TALLY_VIEW,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["items", "mealType"],
      properties: {
        items: FOODS,
        mealType: { type: "string", enum: MEALS, description: "Which meal." },
        ageGroups: {
          type: "array",
          maxItems: 5,
          items: { type: "string", enum: AGE_GROUPS },
          description: "Optional. The age groups at the table. Defaults to every child age group.",
        },
        juiceAlreadyCounted: {
          type: "boolean",
          description: "Optional. True when juice already counted as a fruit or vegetable earlier that day.",
        },
        rulebook: RULEBOOK,
      },
    },
    run: (args) => {
      const ageGroups = Array.isArray(args.ageGroups) && args.ageGroups.length ? args.ageGroups : CHILD_AGE_GROUPS;
      const problem = validateMealInput({ items: args.items, mealType: args.mealType, ageGroups });
      if (problem) throw new Refusal(problem);
      if (Array.isArray(args.items) && args.items.length === 0) throw new Refusal("Name at least one food.");
      if (args.juiceAlreadyCounted !== undefined && typeof args.juiceAlreadyCounted !== "boolean") {
        throw new Refusal("juiceAlreadyCounted must be true or false.");
      }
      const rulebook = rulebookOf(args);
      const verdict = checkMeal(rulebook, {
        items: args.items,
        mealType: args.mealType,
        ageGroups,
        day: { juiceAlreadyCounted: args.juiceAlreadyCounted === true },
      });
      return {
        mealType: args.mealType,
        reimbursable: verdict.reimbursable,
        parts: tallyOf(rulebook, args.mealType, verdict.missing).map(({ name, filled }) => ({ name, filled })),
        missing: verdict.missing,
        smallestFix: verdict.smallestFix,
        flags: verdict.flags,
        labelChecks: verdict.labelChecks.map((id) => rulebook.label_checks.find((r) => r.id === id)?.description || id),
        explanation: verdict.explanation,
        judgedAs: verdict.foods.map(({ name, component }) => ({ name, component })),
        restsOnJuice: verdict.onJuice,
        portionSizes: "Not checked.",
        // A verdict under the rule in force also names the paragraph it rests on.
        rule: { ...citation(rulebook), ...(rulebook.status === IN_FORCE ? { paragraph: sourceOf(rulebook, args.mealType) } : {}) },
      };
    },
  },
  {
    name: "check_menu",
    title: "Check a whole menu",
    description:
      `Check up to ${MOST_MEALS} meals at once, such as a week's menu, with the rules that run across a day: juice counts at one meal, a home is paid for at most two meals and one snack (or one meal and two snacks) per child, and one grain must be whole grain-rich. Give each meal its date so a day is judged together. For one plate use check_components. Returns the meals to fix, the smallest fix for each, what the menu pays and what is at stake. Records nothing.`,
    view: TALLY_VIEW,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["meals"],
      properties: {
        meals: {
          type: "array",
          minItems: 1,
          maxItems: MOST_MEALS,
          description: "The meals, in any order.",
          items: {
            type: "object",
            required: ["mealType", "items"],
            properties: {
              date: { type: "string", description: 'The day it was served, such as "2026-12-07".' },
              mealType: { type: "string", enum: MEALS, description: "Which meal." },
              items: FOODS,
            },
          },
        },
        children: { type: "integer", minimum: 1, maximum: 200, description: "Optional. How many children eat each meal. Defaults to 1." },
        tier: { type: "string", enum: TIERS, description: "Optional. tier_1 or tier_2. Defaults to tier_1." },
        rulebook: RULEBOOK,
      },
    },
    run: (args) => {
      const { meals, days, summary, rulebook } = readMenu(args);
      const short = ({ items, ...meal }) => ({ ...meal, foods: items.map((item) => item.name) });
      return {
        summary: { ...summary, currency: RATES.currency },
        // Only what needs a person: a month of good meals would fill a model's context.
        toFix: meals.filter((m) => !m.reimbursable).map(short),
        servedOverDailyMaximum: meals.filter((m) => m.overDailyMaximum).map(({ date, mealType }) => ({ date, mealType })),
        daysToCheck: days.filter((day) => day.check).map(({ date, check, wholeGrainAtRisk }) => ({ date, check, atRisk: wholeGrainAtRisk })),
        portionSizes: "Not checked.",
        rule: citation(rulebook),
        rates: version().rates,
      };
    },
  },
  {
    name: "payment_rate",
    title: "What a meal pays",
    description:
      "What a day care home is paid for one meal for one child, by tier, in US dollars, and the amount for a count of meals. Tier 1 and tier 2 are the two day care home rates.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mealType", "tier"],
      properties: {
        mealType: { type: "string", enum: MEALS, description: "Which meal." },
        tier: { type: "string", enum: TIERS, description: "tier_1 or tier_2." },
        count: { type: "integer", minimum: 1, maximum: 100000, description: "Optional. How many meals, for the amount." },
      },
    },
    run: (args) => {
      const mealType = oneOf(args.mealType, MEALS, "mealType");
      const tier = oneOf(args.tier, TIERS, "tier");
      const count = args.count === undefined ? 1 : args.count;
      if (!Number.isInteger(count) || count < 1 || count > 100000) {
        throw new Refusal("count must be a whole number from 1 to 100000.");
      }
      return {
        mealType,
        tier,
        ratePerChildPerMeal: rateFor(RATES, mealType, tier),
        count,
        amount: lostValue(RATES, [[mealType, count]], tier),
        currency: RATES.currency,
        applies: RATES.note,
        rates: version().rates,
      };
    },
  },
  {
    name: "claim_day",
    title: "One child's day",
    description:
      "Apply the daily maximum to the reimbursable meals one child was served in a day: at most two meals and one snack, or one meal and two snacks. Returns the meals to claim, the ones dropped and the amount in US dollars.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["served", "tier"],
      properties: {
        served: {
          type: "array",
          maxItems: 10,
          items: { type: "string", enum: MEALS },
          description: 'The reimbursable meals this child had that day, such as ["breakfast", "lunch", "snack"].',
        },
        tier: { type: "string", enum: TIERS, description: "tier_1 or tier_2." },
      },
    },
    run: (args) => {
      if (!Array.isArray(args.served) || args.served.length > 10) throw new Refusal("served must be a list of at most 10 meals.");
      for (const meal of args.served) oneOf(meal, MEALS, "Each served meal");
      const tier = oneOf(args.tier, TIERS, "tier");
      const day = claimDay(RATES, args.served, tier);
      return {
        tier,
        claimed: day.claimed,
        dropped: day.dropped,
        amount: day.amount,
        currency: RATES.currency,
        dailyMaximum: RULES.daily_reimbursable_maximum.note,
        rates: version().rates,
      };
    },
  },
];

/** The tools as tools/list returns them. */
export function listTools() {
  return TOOLS.map(({ name, title, description, inputSchema, view }) => ({
    name,
    title,
    description,
    inputSchema,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    ...(view ? { _meta: { ui: { resourceUri: view } } } : {}),
  }));
}

/**
 * Run one tool.
 *
 * :param name: The tool's name.
 * :param args: Its arguments, unchecked.
 * :return: An MCP tool result. A refused value comes back with isError and the reason.
 * :raises RangeError: When no tool has that name.
 */
export function callTool(name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new RangeError(`Unknown tool: ${String(name).slice(0, 80)}`);
  const refuse = (reason) => ({ content: [{ type: "text", text: reason }], isError: true });
  if (args === null || typeof args !== "object" || Array.isArray(args)) return refuse("arguments must be an object.");
  const known = Object.keys(tool.inputSchema.properties);
  const extra = Object.keys(args).find((key) => !known.includes(key));
  if (extra) return refuse(`Unknown argument "${extra.slice(0, 40)}". This tool takes: ${known.join(", ") || "no arguments"}.`);
  try {
    const result = tool.run(args);
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false };
  } catch (error) {
    if (error instanceof Refusal || error instanceof RangeError) return refuse(error.message);
    throw error;
  }
}
