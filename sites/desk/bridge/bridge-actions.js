// The action Meal Pattern Desk shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
import { publicMealCheckAction } from "../shared/meal_check.mjs";
import { RATES, RULES } from "../shared/rulebook.mjs";

/**
 * Shares the meal check with every agent site on the web. It runs the public meal pattern on the
 * foods the caller names and nothing else: the frame has no page, no children, no log and no claim.
 * A menu planner, a recipe site or a sponsor's own agent can ask "would this lunch be paid?"
 * without coming to this page.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  actions.register(publicMealCheckAction(RULES, RATES, { availability: "bridge", callerOrigins: ["*"] }));
}
