// Applies the visitor patch to each site's copy of the runtime. Run once after copying a fresh
// runtime from the organizers' repo; running it again changes nothing.
//
//   node scripts/apply_visitor_patch.mjs
//
// What it changes:
// - ui.js: a consent card shows the whole request, not its first 140 characters (their issue 384).
// - byok.js: deleting a saved setup also removes its key from this tab, so a reload does not bring
//   it back (their issue 314). A different key in use in the tab stays.
// - action-transport.js: a partner's hidden frame has 60 seconds to answer, not 10. On a slow
//   connection it often needs more than 10, and the visitor was then asked to open a window that
//   the question did not need (measured on the hosted sites: 18 and 20 seconds on 2 of 8 visits).
//   And the frame is rendered out of sight instead of display:none. Chrome throttles a hidden
//   cross-origin frame, and a question to a partner then took 27 to 87 seconds on some visits
//   (measured December 30, 2026) instead of under one.
import { patchRuntimes } from "./patch_runtime.mjs";

patchRuntimes({
  "action-transport.js": [
    ["}, popup ? 120000 : 10000);", "}, popup ? 120000 : 60000);"],
    [
      `        this.frame.hidden = true; this.frame.title = "Site action bridge";`,
      `        // Rendered but out of sight: Chrome throttles a display:none cross-origin frame, and its
        // timers and replies can then be held back for tens of seconds.
        this.frame.style.cssText = "position:fixed;left:-10px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
        this.frame.setAttribute("aria-hidden", "true"); this.frame.tabIndex = -1; this.frame.title = "Site action bridge";`,
    ],
  ],
  "ui.js": [
    [
      `“\${escapeHtml(info.requestText.slice(0, 140))}”`,
      `“\${escapeHtml(info.requestText)}”`,
    ],
  ],
  "byok.js": [
    [
      `  const store = loadByokStore();
  const profiles = store.profiles.filter((p) => p.id !== id);
`,
      `  const store = loadByokStore();
  const deleted = store.profiles.find((p) => p.id === id);
  if (deleted?.key && loadTabByokSetup(null).key === deleted.key) clearTabByokSetup();
  const profiles = store.profiles.filter((p) => p.id !== id);
`,
    ],
  ],
});
