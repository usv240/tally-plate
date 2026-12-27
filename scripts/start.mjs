// Starts the three sites on this machine and stops them together.
//
//   npm start
//
// Each site has its own host name, as three companies would. A browser keeps a saved model key for
// one site only, and one site's assistant must ask before it talks to another's. Those rules work
// here only when the names differ.
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const SITES = [
  { name: "Tally Plate", about: "a provider's page. Start here", address: "http://127.0.0.1:8083/", run: ["services/serve_static.mjs", "sites/tally", "--port", "8083", "--open-as", "127.0.0.1"] },
  { name: "Wren Hill Food Program", about: "the sponsor that takes the claim", address: "http://localhost:8084/", run: ["services/serve_static.mjs", "sites/sponsor", "--port", "8084", "--open-as", "localhost"] },
  { name: "Meal Pattern Desk", about: "the public rulebook, with its MCP server and API", address: "http://[::1]:8085/", run: ["services/desk/serve.mjs"] },
];
const PAGES = [...SITES, { name: "Green Gate Food Program", about: "a second sponsor, made with the kit", address: "http://localhost:8084/green-gate/" }];

/** Start one site. :return: {name, child, ready}. ready settles when it listens, or when it cannot. */
function start({ name, address, run }) {
  const child = spawn(process.execPath, run, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let trouble = "";
  child.stderr.on("data", (chunk) => {
    trouble += chunk;
  });
  const ready = new Promise((resolve, reject) => {
    // Each server prints its address once it listens.
    child.stdout.once("data", resolve);
    child.once("exit", () => {
      const why = trouble.includes("EADDRINUSE") ? `Another program uses port ${new URL(address).port}. Close it, then start again.` : trouble.trim();
      reject(new Error(`${name} did not start. ${why}`));
    });
  });
  return { name, child, ready };
}

function stop(sites, code) {
  for (const { child } of sites) child.kill();
  process.exit(code);
}

// The pages use copies of the code in shared/. Make them again, so that an edit there shows here.
const synced = spawnSync(process.execPath, ["scripts/sync_shared.mjs"], { cwd: ROOT, encoding: "utf8" });
if (synced.status !== 0) {
  console.error(synced.stderr || synced.stdout);
  process.exit(1);
}

const sites = SITES.map(start);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(sites, 0));
try {
  await Promise.all(sites.map(({ ready }) => ready));
} catch (error) {
  console.error(error.message);
  stop(sites, 1);
}
for (const { name, child } of sites) {
  child.once("exit", () => {
    console.error(`${name} stopped, so the others stop too.`);
    stop(sites, 1);
  });
}
const wide = Math.max(...PAGES.map(({ name }) => name.length));
const long = Math.max(...PAGES.map(({ address }) => address.length));
for (const { name, address, about } of PAGES) console.log(`${name.padEnd(wide)}  ${address.padEnd(long)}  ${about}`);
console.log("\nThe demo needs no key. Press Ctrl+C to stop.");
