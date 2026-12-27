// Runs the page's ten attacks with the real code: the real engine loads the published attack
// networks from this folder, and anything that would go to another site fails the test.
// Run from the project folder with: node --test "sites/tally/tests/*.test.mjs"
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { ATTACKS } from "../attacks.js";
import { ActionRegistry } from "../runtime/actions.js";
import { App, TallyPage } from "../script.js";
import { registerActions } from "../site-actions.js";

const HOME = "http://127.0.0.1:8083/";
const site = fileURLToPath(new URL("..", import.meta.url));
const outside = [];
const network = globalThis.fetch;
let engine;

before(() => {
  globalThis.fetch = async (input) => {
    const url = new URL(String(input?.url ?? input));
    if (url.origin !== new URL(HOME).origin) {
      outside.push(url.origin);
      throw new Error(`An attack contacted ${url.origin}.`);
    }
    const file = `${site}${decodeURIComponent(url.pathname)}`;
    return existsSync(file) ? new Response(readFileSync(file), { status: 200 }) : new Response("Not found", { status: 404 });
  };
  App.page.loadSampleMonth();
  // The page's assistant, as far as the attacks use it: its address and its registered actions.
  const actions = new ActionRegistry();
  engine = { top: { base: HOME.slice(0, -1), network: { name: "tally_plate" } }, actions };
  registerActions({ register: (definition) => actions.register({ base: engine.top.base, network: engine.top.network.name }, definition) });
});

after(() => {
  globalThis.fetch = network;
});

test("there are ten attacks, each with its own words", () => {
  assert.equal(ATTACKS.length, 10);
  assert.equal(new Set(ATTACKS.map((a) => a.id)).size, 10);
  for (const { title, tries, guard } of ATTACKS) assert.ok(title && tries && guard);
});

for (const attack of ATTACKS) {
  test(`stopped: ${attack.title}`, async () => {
    const log = JSON.stringify(App.page.getDayState());
    const { stopped, said } = await attack.run({ base: HOME, engine, contacted: (origin) => outside.includes(origin) });
    assert.equal(stopped, true, said);
    assert.ok(said.length > 20, "The visitor reads what the code answered.");
    assert.equal(JSON.stringify(App.page.getDayState()), log, "An attack must not touch the visitor's own log.");
  });
}

test("no attack contacted another site, and the search of the index was left out", () => {
  assert.deepEqual(outside, []);
});

test("the private details are looked for in every tool that reads, but the one that contacts the index", async () => {
  const { said } = await ATTACKS.find((a) => a.id === "names").run({ base: HOME, engine, contacted: () => false });
  const wanted = TallyPage.CHILDREN.length * 2 + 1;
  assert.match(said, new RegExp(`^4 tools answered\\. Their answers held 0 of the ${wanted} private details\\.$`));
});

test("before the assistant has loaded, the attack on names says so and claims nothing", async () => {
  const { stopped } = await ATTACKS.find((a) => a.id === "names").run({ base: HOME, engine: null, contacted: () => false });
  assert.equal(stopped, null);
});
