// Applies the Otari sign-in patch to each site's copy of the runtime. Run once after copying a
// fresh runtime from the organizers' repo; running it again changes nothing.
//
//   node scripts/apply_otari_host_patch.mjs
//
// What it changes, in otari-connect.js: "Connect with Otari" started its sign-in on otari.ai, which
// stopped serving it on December 20, 2026 and now answers 404 "wrong_host". The sign-in lives on
// Otari's API host. The organizers made the same change after the commit this project is pinned
// to, in their pull requests 298 and 299, and added a second button for accounts in the EU region.
// This patch carries the US half, so the button works at the pinned commit.
import { patchRuntimes } from "./patch_runtime.mjs";

patchRuntimes({
  "otari-connect.js": [
    [
      `   * Where the visitor signs in. otari.ai's reply names it as \`iss\`, which finish() checks.
   */
  static ISSUER = "https://otari.ai";`,
      `   * Otari's sign-in server, on its API host. Its reply names it as \`iss\`, which finish()
   * checks.
   */
  static ISSUER = "https://api.otari.ai";`,
    ],
    [`  static AUTHORIZE_URL = "https://otari.ai/api/v1/oauth/apps/authorize";`, `  static AUTHORIZE_URL = "https://api.otari.ai/api/v1/oauth/apps/authorize";`],
    [`  static TOKEN_URL = "https://otari.ai/api/v1/oauth/apps/token";`, `  static TOKEN_URL = "https://api.otari.ai/api/v1/oauth/apps/token";`],
  ],
});
