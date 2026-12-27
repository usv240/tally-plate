// The runtime's consent patch, in each site's copy of the runtime
// (scripts/apply_consent_patch.mjs): only a clear "allow" lets a request to another site go
// out, and the card for another site's MCP server names that site.
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SITES = ["tally", "sponsor", "desk"];
const runtime = (site, file) => import(new URL(`../sites/${site}/runtime/${file}`, import.meta.url).href);
const DESK_MCP = "http://[::1]:8085/mcp";

/** An engine's own parts that requestConsent and serviceLabel use, without a page. */
const engineLike = (onConsent, linkLabels = {}) => ({
  consent: new Map(),
  onConsent,
  askVisitor: (ask) => ask(),
  top: { base: "http://127.0.0.1:8083", network: { linkLabels } },
});

/** A context for the runner that records the cards asked for and what was sent. */
function context(answer, label = "") {
  const asked = [];
  const sent = [];
  const ctx = {
    baseOrigin: "http://localhost:8084",
    displayOrigin: "localhost:8084",
    mock: false,
    trace: { note: () => {} },
    requestConsent: answer === "no way to ask" ? undefined : async (info) => (asked.push(info), answer),
    serviceLabel: () => label,
  };
  const entry = {
    kind: "mcp", requiresApproval: true, mcpName: "rule_version",
    client: { url: DESK_MCP, callTool: async (name, args) => (sent.push({ name, args }), "version 2026-12") },
  };
  return { ctx, entry, asked, sent };
}

test("with nobody to ask, or any answer but a clear yes, nothing is allowed", async () => {
  for (const site of SITES) {
    const { Engine } = await runtime(site, "engine.js");
    const ask = (onConsent) => Engine.prototype.requestConsent.call(engineLike(onConsent), { peerOrigin: "[::1]:8085" });
    assert.equal(await ask(null), "decline", `${site}: no way to ask`);
    for (const answer of [undefined, null, "", "yes", "ok", "ALLOW", true, 1, {}]) {
      assert.equal(await ask(async () => answer), "decline", `${site}: ${JSON.stringify(answer)}`);
    }
    assert.equal(await ask(async () => "decline"), "decline", site);
    assert.equal(await ask(async () => "allow"), "allow", site);
  }
});

test("'Always allow' is remembered for that address only", async () => {
  for (const site of SITES) {
    const { Engine } = await runtime(site, "engine.js");
    let cards = 0;
    const engine = engineLike(async () => ((cards += 1), "always"));
    assert.equal(await Engine.prototype.requestConsent.call(engine, { peerOrigin: "[::1]:8085" }), "allow");
    assert.equal(await Engine.prototype.requestConsent.call(engine, { peerOrigin: "[::1]:8085" }), "allow");
    assert.equal(cards, 1, `${site}: the second request to the same address needs no card`);
    engine.onConsent = async () => ((cards += 1), "decline");
    assert.equal(await Engine.prototype.requestConsent.call(engine, { peerOrigin: "localhost:8084" }), "decline");
    assert.equal(cards, 2, `${site}: another address is asked about`);
  }
});

test("a service is named by the page's own label for its address, never by a partner's", async () => {
  for (const site of SITES) {
    const { Engine } = await runtime(site, "engine.js");
    const label = (labels, url) => Engine.prototype.serviceLabel.call(engineLike(null, labels), url);
    // The page's network labels the Desk's network; its MCP server is at the same address.
    assert.equal(label({ "http://[::1]:8085/meal_pattern_desk": "Meal Pattern Desk" }, DESK_MCP), "Meal Pattern Desk", site);
    assert.equal(label({ "http://[::1]:8085/mcp": "  Meal Pattern Desk " }, DESK_MCP), "Meal Pattern Desk", site);
    // No label of the page's own for that address: no name, and the card shows the host.
    assert.equal(label({ "http://localhost:8084/sponsor_desk": "Wren Hill Food Program" }, DESK_MCP), "", site);
    assert.equal(label({}, DESK_MCP), "", site);
    assert.equal(label({ "http://[::1]:8085/x": 7, "not a url at all ::": "x" }, DESK_MCP), "", site);
    assert.equal(label({ "http://[::1]:8085/x": "Desk" }, "not a url"), "", site);
    // Same host on another port is another site.
    assert.equal(label({ "http://[::1]:8086/x": "Someone else" }, DESK_MCP), "", site);
  }
  // serviceLabel reads only the page's own network (this.top), which a partner's network never is.
  const engine = readFileSync(new URL("../sites/tally/runtime/engine.js", import.meta.url), "utf8");
  const body = engine.slice(engine.indexOf("  serviceLabel(url) {"), engine.indexOf("  // Load", engine.indexOf("  serviceLabel(url) {")));
  assert.match(body, /this\.top\?\.network\?\.linkLabels/);
  assert.ok(!/ctx\.network|sourceManifest/.test(body));
});

test("an MCP call to another site goes out only after a clear yes, and its card names the site", async () => {
  for (const site of SITES) {
    const { dispatchToolCall } = await runtime(site, "runner.js");
    const args = { question: "which version" };

    let run = context("allow", "Meal Pattern Desk");
    assert.equal(await dispatchToolCall(run.ctx, run.entry, args, null, []), "version 2026-12", site);
    assert.deepEqual(run.sent, [{ name: "rule_version", args }], site);
    assert.equal(run.asked.length, 1, site);
    assert.equal(run.asked[0].peerLabel, "Meal Pattern Desk", site);
    assert.equal(run.asked[0].peerOrigin, "[::1]:8085", site);
    assert.equal(run.asked[0].phase, "call", site);
    assert.match(run.asked[0].requestText, /which version/, site);

    // With no label of the page's own, the card shows the host, not a made-up name.
    run = context("allow", "");
    await dispatchToolCall(run.ctx, run.entry, args, null, []);
    assert.equal(run.asked[0].peerLabel, "[::1]:8085", site);

    for (const answer of ["decline", undefined, null, "", "yes", "always", "no way to ask"]) {
      run = context(answer, "Meal Pattern Desk");
      const result = await dispatchToolCall(run.ctx, run.entry, args, null, []);
      assert.deepEqual(run.sent, [], `${site}: sent after ${JSON.stringify(answer)}`);
      assert.match(String(result), /declined/, site);
    }
  }
});

test("a same-site MCP call needs no card", async () => {
  const { dispatchToolCall } = await runtime("desk", "runner.js");
  const run = context("decline");
  run.ctx.baseOrigin = "http://[::1]:8085";
  delete run.entry.requiresApproval;
  assert.equal(await dispatchToolCall(run.ctx, run.entry, {}, null, []), "version 2026-12");
  assert.equal(run.asked.length, 0);
});

test("the old wording and the old defaults are gone from every copy, and the patch applies cleanly", () => {
  for (const site of SITES) {
    for (const file of ["engine.js", "runner.js"]) {
      const text = readFileSync(new URL(`../sites/${site}/runtime/${file}`, import.meta.url), "utf8");
      assert.ok(!text.includes("Destination service"), `${site}/${file}`);
      assert.ok(!text.includes('decision === "decline"'), `${site}/${file}`);
      assert.ok(!text.includes('|| "allow"'), `${site}/${file}`);
    }
  }
  // Running the patch again changes nothing.
  const out = execFileSync(process.execPath, ["scripts/apply_consent_patch.mjs"], { cwd: root, encoding: "utf8" });
  assert.match(out, /Already applied: nothing changed\./);
});

test("each page's own network labels the rulebook's address", () => {
  const network = (site, name) => JSON.parse(readFileSync(new URL(`../sites/${site}/${name}.network.json`, import.meta.url), "utf8"));
  const origins = (labels) => Object.entries(labels).filter(([, label]) => label === "Meal Pattern Desk").map(([url]) => new URL(url).origin);
  assert.deepEqual(origins(network("tally", "tally_plate").link_labels), ["http://[::1]:8085"]);
  assert.deepEqual(origins(network("sponsor", "sponsor_desk").link_labels), ["http://[::1]:8085"]);
});
