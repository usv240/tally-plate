// The actions Green Gate Food Program shares with other agent sites, through its action
// bridge. The build names this file in bridge/agent-manifest.json. When another site's
// assistant calls this site, the bridge loads it in a hidden frame on this site's origin,
// which has no page. Only the names in the manifest's "actions.agentTools" reach a
// partner's agents.
import { ActionDefinitions } from "../js/action-definitions.js";
import { SponsorStore } from "../js/sponsor-store.js";
import { WriteWindow } from "./claim-window.js";

/**
 * Shares two reads with every agent site, and one write with the provider's site.
 *
 * Each read runs here, in a hidden frame on this site's origin, with this site's own code
 * and a fresh store: it returns the public policy and a verdict on the foods it is given,
 * and nothing about any home or any claim. That is why any site may call the reads, as
 * linking.md allows for a read that returns only public facts. The write runs in a window
 * on this site, where the provider checks it (claim-window.js), and only the provider's
 * site may ask for it.
 */
class BridgeActions {
  /**
   * The sites allowed to call these reads, as exact origins with the port.
   * This is the provider's site on this machine. Before hosting, put its https origin here.
   */
  static CALLERS = [
    "http://127.0.0.1:8083",
  ];

  /** Every site on the web, for the reads: they return only this sponsor's public policy. */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads and the claim.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    const extra = { availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE };
    for (const definition of ActionDefinitions.reads(BridgeActions.store, extra)) {
      actions.register(definition);
    }
    actions.register(WriteWindow.definition());
  }

  /**
   * A fresh store with nothing saved in it: the reads need no records.
   */
  static store() {
    return new SponsorStore();
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
