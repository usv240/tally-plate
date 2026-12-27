// Registers this sponsor's reads with the agent runtime, for the assistant on this page.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Filing a claim is not here: a provider files from their own site, and that runs in this
// sponsor's claim window (bridge/claim-window.js). Received claims hold a provider number
// and a name, so no action returns them to a model.
import { ActionDefinitions } from "./js/action-definitions.js";
import { App } from "./script.js";

class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of ActionDefinitions.reads(SiteActions.page)) {
      actions.register(definition);
    }
  }

  static page() {
    return App.page;
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
