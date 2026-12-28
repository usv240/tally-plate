// The action Tally Plate shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
import { rateFor } from "../shared/claim.mjs";
import { RATES, RULES } from "../shared/rulebook.mjs";
import { checkMeal, sourceOf, validateMealInput } from "../shared/rules.mjs";
import { CHECK_MEAL_INPUT } from "../meal-schema.js";

/**
 * Shares the meal check with every agent site on the web.
 *
 * It runs the federal meal pattern on the foods the caller names, and nothing else: the
 * frame has no page, no children, no log and no claim, so it can return only what the
 * public rulebook says. That is why it is open to every site, as linking.md allows for a
 * read that returns only public facts. A menu planner, a recipe site or a sponsor's own
 * agent can ask "would this lunch be paid?" without coming to this page.
 */
class BridgeActions {
  /** Every site on the web: the read returns only the public rules applied to its input. */
  static EVERY_SITE = ["*"];

  /** Children of three to five, when the caller names no ages. */
  static DEFAULT_AGES = ["3-5"];

  /**
   * Register the shared read.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register({
      name: "check_meal",
      description:
        "Decide whether a plate is a reimbursable meal under the federal food program (CACFP) meal pattern. You only name the foods and their components: this tool decides. Give ageGroups for the children who eat it; without them it checks for children of three to five. Returns reimbursable true or false, the missing components, smallestFix (the one sentence to pass on), flags, label checks, what one child's meal pays at tier I and tier II, and the rule version and source. Changes nothing and keeps nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: CHECK_MEAL_INPUT,
      execute: BridgeActions.checkMeal,
    });
  }

  /**
   * The meal pattern on the foods given, for the ages given. No day, no log, no names.
   *
   * :param input.items: Foods, each with a name and the component it counts toward.
   * :param input.mealType: breakfast, lunch, supper or snack.
   * :param input.ageGroups: Optional. Defaults to children of three to five.
   */
  static checkMeal(input) {
    const items = input?.items;
    const mealType = input?.mealType;
    const ageGroups = input?.ageGroups?.length ? input.ageGroups : BridgeActions.DEFAULT_AGES;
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
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
