// Changes each site's copy of the organizers' runtime. The patch scripts beside this file use it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Put changes into every site's runtime. A change that is already there is left alone.
 *
 * :param files: {"engine.js": [[from, to], ...], ...}, with the exact text to look for.
 */
export function patchRuntimes(files) {
  let changed = 0;
  for (const site of ["tally", "sponsor", "desk"]) {
    for (const [name, edits] of Object.entries(files)) {
      const path = join(root, "sites", site, "runtime", name);
      const before = readFileSync(path, "utf8");
      const eol = before.includes("\r\n") ? "\r\n" : "\n";
      let text = before.replace(/\r\n/g, "\n");
      for (const [from, to] of edits) {
        if (text.includes(to)) continue;
        if (!text.includes(from)) throw new Error(`${site}/runtime/${name}: the runtime's code here is not what this patch expects:\n${from.slice(0, 200)}`);
        text = text.replace(from, () => to);
      }
      const after = text.replace(/\n/g, eol);
      if (after !== before) {
        writeFileSync(path, after);
        changed += 1;
        console.log(`patched sites/${site}/runtime/${name}`);
      }
    }
  }
  console.log(changed ? `${changed} files changed. Run node scripts/sync_shared.mjs next.` : "Already applied: nothing changed.");
}
