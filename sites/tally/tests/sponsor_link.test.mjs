// Tests for "Connect your sponsor": what counts as a sponsor's address, what a site may say about
// itself, and which sponsor the agents then ask.
// Run from the project folder with: node --test "sites/tally/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";

import { SPONSOR as GREEN_GATE } from "../../sponsor/green-gate/js/sponsor.js";
import { SponsorStore as GreenGateStore } from "../../sponsor/green-gate/js/sponsor-store.js";
import { SPONSOR as WREN_HILL } from "../../sponsor/js/sponsor.js";
import { SponsorStore } from "../../sponsor/js/sponsor-store.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable, safeName } from "../runtime/runner.js";
import { App, TallyPage } from "../script.js";
import { DemoModel } from "../shared/demo_model.mjs";
import { SponsorLink } from "../sponsor-link.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const [WREN, GREEN] = SponsorLink.KNOWN;
const HERE = "https://tally.example.org/";
const NEAR = "http://127.0.0.1:8083/";
const NOW = () => new Date(2026, 11, 23, 12);
/** A fetch that answers with one manifest and keeps what it was asked. */
const serves = (manifest, asked = []) => async (url, options) => (asked.push({ url, options }), new Response(JSON.stringify(manifest)));
const DESK = { brand: "Blue Ridge Kids Food Program", networks: [{ name: "sponsor_desk" }], theme: { primary: "#4a1230", ground: "#f0dfe4", mark: [40, 60, 80, 100, 90] } };

beforeEach(() => App.page.reset());

test("the sponsors this page names are what their own sites say they are", () => {
  for (const [known, own, folder] of [[WREN, WREN_HILL, "../../sponsor/"], [GREEN, GREEN_GATE, "../../sponsor/green-gate/"]]) {
    assert.equal(known.name, own.name);
    assert.equal(known.place, own.place);
    assert.ok(own.rules[0].text.startsWith(known.rule), own.rules[0].text);
    const manifest = json(`${folder}agent-manifest.json`);
    assert.deepEqual(known.look, { ink: manifest.theme.primary, ground: manifest.theme.ground, mark: manifest.theme.mark });
    assert.ok(manifest.networks.some((network) => network.name === "sponsor_desk"));
  }
  assert.equal(WREN.page, TallyPage.PROVIDER.sponsor.page);
});

test("the federal rules pay for both lunches, and each sponsor turns down the one its panel puts first", () => {
  const stores = new Map([[WREN, new SponsorStore({ now: NOW })], [GREEN, new GreenGateStore({ now: NOW })]]);
  for (const [name, { foods }] of Object.entries(SponsorLink.LUNCHES)) {
    const plate = { items: DemoModel.foods(foods), mealType: "lunch" };
    assert.equal(plate.items.length, 5, foods);
    assert.equal(App.page.checkMeal(plate).reimbursable, true, foods);
    for (const [sponsor, store] of stores) assert.equal(store.precheckMeal(plate).wouldBePaid, sponsor.refuses !== name, `${sponsor.name}: ${foods}`);
  }
});

test("the lunch to argue about is one the connected sponsor turns down", () => {
  assert.deepEqual([SponsorLink.disputed().food, SponsorLink.disputed().known], ["A chicken nugget lunch", true]);
  App.page.setSponsor(GREEN);
  assert.deepEqual([SponsorLink.disputed().food, SponsorLink.disputed().known], ["A hot dog", true]);
  App.page.setSponsor({ name: "sponsor.example", page: "https://sponsor.example/" });
  assert.equal(SponsorLink.disputed().known, false);
});

test("an address is read however it is pasted", () => {
  for (const typed of ["sponsor.example.org", " https://sponsor.example.org ", "https://sponsor.example.org/index.html#kit", "https://SPONSOR.example.org/sponsor_desk", "https://sponsor.example.org/agent-manifest.json?x=1", "https://sponsor.example.org//"]) {
    assert.deepEqual(SponsorLink.readAddress(typed, HERE), { page: "https://sponsor.example.org/" }, typed);
  }
  assert.deepEqual(SponsorLink.readAddress("example.org/desks/blue", HERE), { page: "https://example.org/desks/blue/" });
  // A desk on this computer has no https, and only a page on this computer can reach it.
  assert.deepEqual(SponsorLink.readAddress("localhost:8086", NEAR), { page: "http://localhost:8086/" });
  assert.deepEqual(SponsorLink.readAddress("http://[::1]:8086/desk", NEAR), { page: "http://[::1]:8086/desk/" });
});

test("an address that cannot be a sponsor's is refused with a way out", () => {
  const says = (typed, words, here = HERE) => assert.match(SponsorLink.readAddress(typed, here).reason ?? "accepted", words, String(typed));
  for (const typed of ["", "   ", "my sponsor", "sponsor", "javascript:alert(1)", "ftp://sponsor.example.org", "https://user:pass@sponsor.example.org", `https://example.org/${"x".repeat(200)}`]) says(typed, /whole address, such as https:\/\/sponsor\.example\.org/);
  says("http://sponsor.example.org", /starts with http\. Use the one with https/);
  says("http://sponsor.example.org", /starts with http\. Use the one with https/, NEAR);
  says("localhost:8086", /on your own computer\. Put the desk online/);
  says("https://localhost.example.org.", /accepted/);
  says("https://tally.example.org/index.html", /this page's own address/);
});

test("finding a sponsor reads one public file and sends nothing about the visitor", async () => {
  const asked = [];
  const found = await SponsorLink.find("blue.example.org", { get: serves(DESK, asked), here: HERE });
  assert.deepEqual(found, {
    ok: true,
    sponsor: { name: "blue.example.org", page: "https://blue.example.org/", title: "Blue Ridge Kids Food Program", look: { ink: "#4a1230", ground: "#f0dfe4", mark: [40, 60, 80, 100, 90] } },
  });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, "https://blue.example.org/agent-manifest.json");
  assert.deepEqual([asked[0].options.credentials, asked[0].options.referrerPolicy, asked[0].options.body, asked[0].options.method], ["omit", "no-referrer", undefined, undefined]);
  // The ledger can name it from then on, and a sponsor this page knows is not asked at all.
  assert.equal(SponsorLink.pageOf("https://blue.example.org/bridge/action-bridge.html"), "https://blue.example.org/");
  assert.equal((await SponsorLink.find(GREEN.page, { get: serves({}, asked), here: NEAR })).sponsor, GREEN);
  assert.equal(asked.length, 1);
});

test("a site without a sponsor's desk is turned away, and each reason says which", async () => {
  const reason = async (get) => {
    const found = await SponsorLink.find("other.example.org", { get, here: HERE });
    assert.equal(found.ok, false);
    return found.reason;
  };
  assert.match(await reason(serves({ networks: [{ name: "meal_pattern_desk" }] })), /has agents, but none of them is a sponsor's desk/);
  for (const nothing of [{}, { networks: [] }, { networks: "sponsor_desk" }, null, []]) assert.match(await reason(serves(nothing)), /has no agents for this page to ask/);
  assert.match(await reason(async () => new Response("<html>", { status: 200 })), /has no agents/);
  assert.match(await reason(async () => new Response("gone", { status: 404 })), /has no agents/);
  assert.match(await reason(async () => { throw new TypeError("blocked"); }), /did not answer\. Check the address\./);
});

test("a site cannot borrow the name of a sponsor this page knows", () => {
  const title = (brand) => SponsorLink.titleIn({ brand });
  assert.equal(title("Blue Ridge Kids Assistant"), "Blue Ridge Kids");
  assert.equal(title("Programa de Alimentos El Niño"), "Programa de Alimentos El Niño");
  for (const brand of ["Wren Hill Food Program", "WREN   HILL", "The real Green-Gate", "Wrén Hill", "Wren HiII", "Wren H1ll", "Ｗｒｅｎ Hill Food Program", undefined, null, 7n, {}]) {
    if (typeof brand === "string") assert.equal(title(brand), "", brand);
    else assert.ok(title(brand).length <= 60);
  }
  // Letters of another alphabet are dropped, so no look-alike is shown.
  assert.doesNotMatch(title("Wr\u0435n Hill"), /[^\x20-\x7e]/);
  assert.equal(title("<img src=x onerror=alert(1)>").includes("<"), false);
  assert.ok(title("x".repeat(500)).length <= 60);
});

test("a site's colors are used only when they can be read, and its mark only when it is one", () => {
  const look = (theme) => SponsorLink.lookIn({ theme });
  assert.equal(look(undefined), null);
  assert.equal(look({ primary: "red", ground: "#ffffff" }), null);
  assert.equal(look({ primary: "#888888", ground: "#999999" }), null, "too little contrast");
  assert.equal(look({ primary: "#ffffff", ground: "#000000" }), null, "a light ink on a dark ground");
  assert.deepEqual(look({ primary: "#000000", ground: "#ffffff", mark: "url(x)" }).mark, [60, 60, 60, 60, 60]);
  assert.deepEqual(look({ primary: "#000000", ground: "#ffffff", mark: [40, 60, 80, 100, 900] }).mark, [60, 60, 60, 60, 60]);
  assert.deepEqual(look({ primary: "#000000", ground: "#ffffff", mark: [40, 60, 80, 100, 90] }).mark, [40, 60, 80, 100, 90]);
});

/** The runtime's engine as far as sponsor-link.js uses it, with this page's own network in the runtime's own class. */
function engine() {
  const notes = [];
  const trace = Object.assign(new EventTarget(), { notes, note: (kind, data) => notes.push({ kind, ...data }) });
  return { trace, top: { base: NEAR, network: new AgentNetwork(json("../tally_plate.network.json"), "tally_plate") }, runtimeAllowedPeers: new Set(), consent: new Map([["localhost:8084", "always"], ["[::1]:8085", "always"]]) };
}
const run = (trace, phase) => trace.dispatchEvent(new CustomEvent("event", { detail: { kind: "run", phase } }));
/** The partner tools the runtime would give an agent when it starts: {name: {url, label, description}}. */
async function partners({ top }, agent) {
  const spec = top.network.getAgentSpec(agent);
  const { toolByName, toolSchemas } = await buildToolTable({ network: top.network, baseOrigin: "http://127.0.0.1:8083", actions: { catalog: () => [] }, trace: { note() {} } }, spec, [], null);
  return Object.fromEntries([...toolByName].filter(([, tool]) => tool.kind === "remote").map(([name, { url, label }]) => [name, { url, label, description: toolSchemas.find((s) => s.function.name === name).function.description }]));
}

test("the runtime gives every agent that asks the sponsor the connected one, under this page's name for it", async () => {
  const running = engine();
  const written = structuredClone(running.top.network.config.tools);
  SponsorLink.start(running, safeName);
  assert.deepEqual(Object.keys(await partners(running, "plate_sceptic")), ["sponsor_desk"]);
  assert.deepEqual(running.trace.notes, [], "nothing changes for the first sponsor");

  App.page.setSponsor(GREEN);
  for (const agent of ["tally_assistant", "claim_clerk", "plate_sceptic"]) {
    const { green_gate_sponsor_desk: green, ...others } = await partners(running, agent);
    assert.deepEqual(green, { url: `${GREEN.page}sponsor_desk`, label: "Green Gate Food Program", description: "Hand off to the Green Gate Food Program network. Provide a natural-language request." }, agent);
    assert.deepEqual(Object.keys(others), agent === "tally_assistant" ? ["meal_pattern_desk"] : [], agent);
    const { instructions } = running.top.network.config.tools.find((tool) => tool.name === agent);
    assert.match(instructions, /green_gate_sponsor_desk/);
    assert.doesNotMatch(instructions, /(?<!green_gate_)sponsor_desk/, agent);
  }
  for (const agent of ["plate_advocate", "sponsor_finder"]) assert.deepEqual(await partners(running, agent), {}, agent);
  assert.deepEqual([...running.runtimeAllowedPeers], [new URL(GREEN.page).origin]);
  assert.deepEqual([...running.consent], [["[::1]:8085", "always"]], "the next sponsor is asked about again, and the rulebook is not");
  assert.equal(running.trace.notes.at(-1).target, `${GREEN.page}sponsor_desk`);

  App.page.reset();
  assert.deepEqual(running.top.network.config.tools, written, "back with the first sponsor, every agent is as it was written");
});

test("a typed sponsor is asked under its address, and is the only one added to those the page may ask", async () => {
  const running = engine();
  SponsorLink.start(running, safeName);
  const { sponsor } = await SponsorLink.find("blue.example.org", { get: serves(DESK), here: HERE });
  assert.deepEqual(SponsorLink.connect(sponsor), { ok: true });
  const { sponsor_desk: blue } = await partners(running, "claim_clerk");
  assert.equal(blue.url, "https://blue.example.org/sponsor_desk");
  assert.equal(blue.label, "blue.example.org", "not the name the site gives itself");
  assert.deepEqual([...running.runtimeAllowedPeers], ["https://blue.example.org"]);
  // Its own words about itself reach no agent.
  assert.ok(!JSON.stringify(running.top.network.config).includes("Blue Ridge"));
  assert.ok(!JSON.stringify(App.page.getDayState()).includes("Blue Ridge"));
  assert.deepEqual(App.page.sponsorNamed(), { name: "blue.example.org", page: "https://blue.example.org/" });
  App.page.setSponsor(GREEN);
  assert.deepEqual([...running.runtimeAllowedPeers], [new URL(GREEN.page).origin]);
});

test("while an answer is being worked out the sponsor stays, and after it the agents are told of a change", () => {
  const running = engine();
  SponsorLink.start(running, safeName);
  const clerk = () => running.top.network.config.tools.find((tool) => tool.name === "claim_clerk").instructions;
  run(running.trace, "start");
  assert.match(SponsorLink.connect(GREEN).reason, /still working on an answer/);
  assert.equal(App.page.sponsor.page, WREN.page);
  run(running.trace, "end");
  assert.deepEqual(SponsorLink.connect(GREEN), { ok: true });
  assert.match(clerk(), /The provider's sponsor is now Green Gate Food Program\..*ask again\.$/s);
});

test("no agent holds a tool that connects a sponsor", () => {
  const { actions } = json("../agent-manifest.json");
  assert.ok(!JSON.stringify(actions).match(/connect|set_sponsor/i), JSON.stringify(actions));
  const used = json("../tally_plate.network.json").tools.flatMap((tool) => tool.tools ?? []).filter((tool) => typeof tool === "string" && tool.startsWith("website_"));
  assert.deepEqual([...new Set(used)].sort(), ["website_check_meal", "website_find_sponsors", "website_get_day_state", "website_get_month_claim", "website_log_meal", "website_preview_proposal"]);
});
