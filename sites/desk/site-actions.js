// Registers Meal Pattern Desk's page action with the agent runtime: the public meal check, for the
// Desk's own assistant. agent-manifest.json loads this module through "actions.module". The
// rulebook's other tools are on its MCP server.
import { publicMealCheckAction } from "./shared/meal_check.mjs";
import { RATES, RULES } from "./shared/rulebook.mjs";

export function registerActions(actions) {
  actions.register(publicMealCheckAction(RULES, RATES));
}
