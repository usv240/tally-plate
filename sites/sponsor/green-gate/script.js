// Green Gate Food Program's page object. view.js draws the page from it, and
// site-actions.js wraps its methods for the page's assistant. The rules are in
// js/sponsor-store.js, which the bridge and the claim window use too.
import { SponsorStore } from "./js/sponsor-store.js";

function browserStorage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The one page object that view.js and site-actions.js share. */
export class App {
  static page = new SponsorStore({ storage: browserStorage() });
}
