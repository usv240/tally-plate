// Runs the project's checks side by side and prints what each one found.
//
//   npm test                 the unit tests, the copied files and the three agent networks
//   npm run test:browser     the journeys in a real Chrome. Start the sites first, with npm start
//   npm run test:stage1      the organizers' own checker against each site. Start the sites first
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SPEC = "vendor/agentic-web";

const suite = (name, pattern) => [name, "--test", pattern];
const network = (site, file) => [`The ${site} network builds as published`, `${SPEC}/skills/agentify-website/scripts/build_network.mjs`, `sites/${site}/${file}.hocon`, "--manifest", `sites/${site}/agent-manifest.json`, "--check"];
const stage1 = (name, address) => [`Stage 1: ${name}`, `${SPEC}/conformance/check_site.mjs`, address, "--local-site"];

/** Group to batches. The checks of a batch run side by side, and the batches one after another. */
const GROUPS = {
  fast: [
    [
      suite("The rules, the food list and the shared code", "shared/tests/*.test.mjs"),
      suite("The three sites", "sites/*/tests/*.test.mjs"),
      suite("The sites together, the packages and the cards", "tests/*.test.mjs"),
      suite("The MCP server and the API", "services/desk/tests/*.test.mjs"),
      ["The copied files match shared/", "scripts/sync_shared.mjs", "--check"],
      network("tally", "tally_plate"),
      network("sponsor", "sponsor_desk"),
      network("desk", "meal_pattern_desk"),
    ],
  ],
  browser: [
    [["A claim, from the plate to the receipt", "evals/e2e_claim.mjs"], ["A new sponsor, from the form to a paid claim", "evals/e2e_sponsor.mjs"], ["Text that reads well in light and in dark", "evals/contrast.mjs"]],
    // Four browsers at a time. With more, a busy machine makes a partner site miss the runtime's ten seconds.
    ["tally", "key", "sponsor", "desk"].map((part) => [`Every page, ${part}`, "evals/pages.mjs", "--only", part]),
    [
      ["Every page, phone", "evals/pages.mjs", "--only", "phone"],
      ["Every page, the demo", "evals/pages.mjs", "--only", "demo"],
      ["The browser's own assistant (WebMCP)", "evals/webmcp.mjs"],
      ["The questions for a model, answered by the demo script", "evals/model.mjs", "--demo"],
    ],
  ],
  stage1: [
    [stage1("Tally Plate", "http://127.0.0.1:8083/"), stage1("Wren Hill Food Program", "http://localhost:8084/")],
    [stage1("Meal Pattern Desk", "http://[::1]:8085/"), stage1("Green Gate Food Program", "http://localhost:8084/green-gate/")],
  ],
};

/** Run one check. :return: {name, code, seconds, said}. */
function run([name, ...command]) {
  const began = performance.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, command, { cwd: ROOT });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk) => {
        said += chunk;
      });
    }
    child.on("close", (code) => resolve({ name, code, seconds: (performance.now() - began) / 1000, said }));
  });
}

/** How many tests a check says it passed, for the ones that count. */
function count(said) {
  const tests = /^ℹ pass (\d+)$/m.exec(said) ?? /\((\d+)(?: of \d+)? checks?\)/.exec(said) ?? /^(\d+) of \d+ passed/m.exec(said);
  return tests ? `${tests[1]} checks, ` : "";
}

const asked = process.argv.slice(2);
const unknown = asked.find((name) => !Object.hasOwn(GROUPS, name));
if (unknown) {
  console.error(`There is no group "${unknown}". Choose from: ${Object.keys(GROUPS).join(", ")}.`);
  process.exit(2);
}
let failed = 0;
for (const group of asked.length ? asked : ["fast"]) {
  for (const batch of GROUPS[group]) {
    for (const { name, code, seconds, said } of await Promise.all(batch.map(run))) {
      console.log(`${code === 0 ? "PASS" : "FAIL"}  ${name} (${count(said)}${seconds.toFixed(1)} s)`);
      if (code === 0) continue;
      failed += 1;
      console.log(said.trimEnd().replace(/^/gm, "      "));
    }
  }
}
console.log(failed ? `\n${failed} failed.` : "\nEverything passed.");
process.exit(failed ? 1 : 0);
