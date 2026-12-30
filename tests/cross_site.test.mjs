// The two sites agree: the claim the provider's site works out is one the sponsor's own
// checks accept, to the cent, and their set-up names each other.
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { registerActions as registerBridge } from "../sites/sponsor/bridge/bridge-actions.js";
import { SPONSOR } from "../sites/sponsor/js/sponsor.js";
import { SponsorStore } from "../sites/sponsor/js/sponsor-store.js";
import { TallyPage } from "../sites/tally/script.js";
import { callTool } from "../services/desk/mcp.mjs";
import { respond as respondDesk } from "../services/desk/site.mjs";
import { RulebookCheck } from "../sites/sponsor/js/rulebook-check.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const tallyManifest = json("../sites/tally/agent-manifest.json");
const tallyNetwork = json("../sites/tally/tally_plate.network.json");
const sponsorManifest = json("../sites/sponsor/agent-manifest.json");
const sponsorNetwork = json("../sites/sponsor/sponsor_desk.network.json");
const deskManifest = json("../sites/desk/agent-manifest.json");
const deskNetwork = json("../sites/desk/meal_pattern_desk.network.json");
// Meal Pattern Desk's address, read from its own network: its MCP server is on its own origin.
const DESK_MCP = deskNetwork.tools[0].tools.find((t) => typeof t === "object").url;
const DESK_ORIGIN = new URL(DESK_MCP).origin;
const DESK_NETWORK = `${DESK_ORIGIN}/${deskManifest.networks[0].name}`;

/** Read the filing sentence the way the sponsor's assistant is told to: number by number. */
function parse(request) {
  const m = request.match(
    /^File the (\w+) (\d{4}) claim at tier ([12]): (\d+) breakfasts, (\d+) lunches, (\d+) suppers, (\d+) snacks\. Total \$(\d+\.\d{2})\.$/,
  );
  assert.ok(m, `not the agreed sentence: ${request}`);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return {
    month: `${m[2]}-${String(months.indexOf(m[1]) + 1).padStart(2, "0")}`,
    tier: `tier_${m[3]}`,
    breakfasts: Number(m[4]),
    lunches: Number(m[5]),
    suppers: Number(m[6]),
    snacks: Number(m[7]),
    expectedAmount: Number(m[8]),
  };
}

for (const [label, now] of [
  ["in December", () => new Date(2026, 11, 23, 12)],
  ["in January, across the year end", () => new Date(2027, 0, 12, 9)],
  ["on the first of a month", () => new Date(2027, 2, 1, 8)],
]) {
  test(`the sponsor accepts the provider site's claim ${label}`, () => {
    const page = new TallyPage({ now });
    page.loadSampleMonth();
    const claim = page.getMonthClaim({ month: "last" });
    assert.equal(claim.filing.ready, true);
    const request = parse(claim.filing.request);
    const sponsor = new SponsorStore({ now });
    assert.equal(sponsor.problem(request), null);
    assert.equal(sponsor.claimAmount(request), claim.total);
    assert.deepEqual(sponsor.detailErrors(request, { providerNumber: TallyPage.PROVIDER.providerNumber, signature: "R" }), {});
    const done = sponsor.submit(request, { providerNumber: TallyPage.PROVIDER.providerNumber, signature: "R" }, "tally");
    assert.equal(done.amount, claim.total);
    assert.equal(done.month, claim.month);
  });
}

test("a count changed on the way to the sponsor is refused", () => {
  const now = () => new Date(2026, 11, 23, 12);
  const page = new TallyPage({ now });
  page.loadSampleMonth();
  const request = parse(page.getMonthClaim({ month: "last" }).filing.request);
  const sponsor = new SponsorStore({ now });
  for (const field of ["breakfasts", "lunches", "suppers", "snacks"]) {
    assert.match(sponsor.problem({ ...request, [field]: request[field] + 1 }), /does not match the counts/);
  }
  assert.match(sponsor.problem({ ...request, tier: "tier_2" }), /does not match the counts/);
});

test("the sponsor's record of the demo home matches the provider's site", () => {
  const home = SPONSOR.homes.find((p) => p.number === TallyPage.PROVIDER.providerNumber);
  assert.equal(home.home, TallyPage.PROVIDER.name);
  assert.equal(home.tier, TallyPage.PROVIDER.tier);
  assert.equal(home.enrolled, TallyPage.CHILDREN.length);
  assert.equal(SPONSOR.name, TallyPage.PROVIDER.sponsor.name);
});

test("each site names the other's address the same way", () => {
  const clerk = tallyNetwork.tools.find((t) => t.name === "claim_clerk");
  const partner = clerk.tools.find((t) => /^https?:/.test(t));
  const sponsorOrigin = new URL(partner).origin;
  assert.equal(partner, `${sponsorOrigin}/sponsor_desk`);
  assert.deepEqual(tallyManifest.allowed_peers, [sponsorOrigin, DESK_ORIGIN]);
  assert.equal(new URL(TallyPage.PROVIDER.sponsor.page).origin, sponsorOrigin);
  assert.equal(tallyNetwork.link_labels[partner], SPONSOR.name);
  // The front agent asks the sponsor questions and hands filing to the clerk. Both name
  // the same address, and no agent names any other site.
  const front = tallyNetwork.tools.find((t) => t.name === "tally_assistant");
  assert.ok(front.tools.includes("claim_clerk"));
  // The front agent may also ask the public rulebook. The clerk, which carries the claim's
  // private context, names the sponsor only.
  assert.deepEqual(front.tools.filter((t) => /^https?:/.test(t)), [partner, DESK_NETWORK]);
  assert.deepEqual(clerk.tools.filter((t) => /^https?:/.test(t)), [partner]);
  // Only the clerk is told how to file.
  assert.match(clerk.instructions, /result\.filing\.request word for word/);
  assert.doesNotMatch(front.instructions, /filing\.request/);
});

test("the sponsor shares its public reads with every site, and its claim with one site only, not itself", () => {
  const shared = [];
  registerBridge({ register: (d) => shared.push(d) });
  const sponsorOrigin = tallyManifest.allowed_peers[0];
  for (const action of shared) {
    if (action.effect === "read") {
      assert.deepEqual(action.callerOrigins, ["*"], action.name);
      continue;
    }
    assert.equal(action.callerOrigins.length, 1);
    assert.notEqual(action.callerOrigins[0], sponsorOrigin);
    assert.notEqual(action.callerOrigins[0], "*");
  }
});

// ---- Meal Pattern Desk, the public rulebook ----

/** A fetch that answers from the Desk's own request handler, with no network. */
const deskFetch = async (url, init) => {
  const headers = Object.fromEntries(Object.entries(init.headers).map(([name, value]) => [name.toLowerCase(), value]));
  const answer = await respondDesk({ method: init.method, path: new URL(url).pathname, body: init.body, headers });
  return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, text: async () => String(answer.body) };
};

test("the Desk's own assistant uses the MCP server on the Desk's own origin", () => {
  assert.equal(DESK_MCP, `${DESK_ORIGIN}/mcp`);
  assert.deepEqual(deskManifest.allowed_peers, [DESK_ORIGIN]);
  // One agent; the build adds a toolbox entry for each website action.
  assert.deepEqual(deskNetwork.tools.map((t) => t.name), ["rulebook_assistant", "website_check_meal"]);
  // Its one page action is the public meal check, which any site may also call through its bridge.
  assert.deepEqual(deskManifest.actions.agentTools, ["check_meal"]);
  assert.deepEqual(deskNetwork.tools[0].tools.filter((t) => typeof t === "string"), ["website_check_meal"]);
});

test("the provider's page names the Desk the same way everywhere, and only its front agent can ask it", () => {
  assert.equal(tallyNetwork.link_labels[DESK_NETWORK], "Meal Pattern Desk");
  assert.ok(tallyManifest.allowed_peers.includes(DESK_ORIGIN));
  const front = tallyNetwork.tools.find((t) => t.name === "tally_assistant");
  assert.match(front.instructions, /ask meal_pattern_desk/);
  // The front agent passes no private context to anyone, so a rulebook question carries none.
  assert.equal(front.allow, undefined);
});

test("the sponsor reaches the Desk's MCP server through one agent, and nothing else", () => {
  const clerk = sponsorNetwork.tools.find((t) => t.name === "rulebook_clerk");
  const front = sponsorNetwork.tools.find((t) => t.name === "sponsor_assistant");
  assert.deepEqual(clerk.tools.map((t) => t.url), [DESK_MCP]);
  assert.ok(front.tools.includes("rulebook_clerk"));
  assert.ok(front.tools.every((t) => typeof t === "string" && !/^https?:/.test(t)));
  assert.deepEqual(sponsorManifest.allowed_peers, [DESK_ORIGIN]);
  // The clerk has no site action, so it cannot file or read a claim, and it gets no private context.
  assert.ok(clerk.tools.every((t) => typeof t === "object"));
  assert.equal(clerk.allow, undefined);
  assert.equal(RulebookCheck.MCP_URL, DESK_MCP);
});

test("the three sites run the same rulebook versions, and the sponsor's window reads them from the Desk over MCP", async () => {
  const sponsor = new SponsorStore({ now: () => new Date(2026, 11, 23, 12) });
  const desk = await RulebookCheck.ask({ fetch: deskFetch });
  assert.deepEqual(desk, { mealPattern: "2026-12", rates: "2026-2027" });
  assert.deepEqual(desk, sponsor.versions());
  const page = new TallyPage({ now: () => new Date(2026, 11, 23, 12) });
  const rule = page.getMonthClaim({ month: "last" }).rule;
  assert.deepEqual({ mealPattern: rule.version, rates: rule.ratesVersion }, desk);
  assert.equal(
    RulebookCheck.line(sponsor.versions(), true, desk),
    "Rulebook check: your page, this sponsor and Meal Pattern Desk all use meal pattern 2026-12 and payment rates 2026-2027.",
  );
});

test("the Desk and the provider's page judge the same plates the same way", async () => {
  const page = new TallyPage({ now: () => new Date(2026, 11, 23, 12) });
  const foods = [["milk", "milk"], ["chicken", "meat_alt"], ["brown rice", "grain"], ["green beans", "vegetable"], ["orange slices", "fruit"], ["apple juice", "juice"]];
  for (const mealType of ["breakfast", "lunch", "supper", "snack"]) {
    for (let size = 1; size <= foods.length; size += 1) {
      const items = foods.slice(0, size).map(([name, component]) => ({ name, component }));
      const mine = page.checkMeal({ items, mealType });
      const theirs = callTool("check_components", { items, mealType }).structuredContent;
      assert.equal(theirs.reimbursable, mine.reimbursable, `${mealType} ${size}`);
      assert.deepEqual(theirs.missing, mine.missing);
    }
  }
});
