// Tests for the receipt beside the chat: it lists what the trace holds, and nothing else.
// Run from the project folder with: node --test "shared/tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";

import { lastTurn, Receipt, rows, spent, summarize, traceFile } from "../ui/receipt.js";

const HERE = "tally.example";
const SPONSOR = "sponsor.example";
const NAMES = { [SPONSOR]: "Wren Hill Food Program" };
const start = (kind, more = {}) => ({ kind, phase: "start", ...more });
const end = (kind, more = {}) => ({ kind, phase: "end", status: "ok", ...more });

/** One question that goes to the sponsor, as the runtime traces it. */
const ASKED = [
  start("run", { t: 0, input: "Would my sponsor pay for it?" }),
  start("agent", { t: 1, agent: "tally_assistant", origin: HERE }),
  end("model_call", { t: 5, mock: true, usage: { prompt_tokens: 90, completion_tokens: 10 } }),
  { kind: "visitor_asked", t: 6, peerOrigin: SPONSOR, peerLabel: "Wren Hill Food Program" },
  { kind: "visitor_answer", t: 4006, peerOrigin: SPONSOR, peerLabel: "Wren Hill Food Program", decision: "allow", waitedMs: 4000 },
  start("remote_call", { t: 4007, peerOrigin: SPONSOR }),
  start("agent", { t: 4008, agent: "sponsor_assistant", origin: SPONSOR }),
  end("tool", { t: 4020, startedAt: 4010, tool: "website_precheck_meal", toolKind: "website", origin: SPONSOR, resultPreview: "{}" }),
  end("run", { t: 4100 }),
];

const row = (sum, name) => rows(sum).find((one) => one.name === name)?.lines ?? null;

test("only the newest question is summed up", () => {
  assert.deepEqual(lastTurn([]), []);
  assert.equal(lastTurn([...ASKED, ...ASKED]).length, ASKED.length);
});

test("it names the agents by site, what code decided, and what the visitor agreed to", () => {
  const sum = summarize(ASKED, { here: HERE, names: NAMES });
  assert.equal(sum.question, "Would my sponsor pay for it?");
  assert.deepEqual(row(sum, "Answered by"), ["The demo script, standing in for a model."]);
  assert.deepEqual(row(sum, "Agents that worked"), ["Tally assistant, on this page.", "Sponsor assistant, from Wren Hill Food Program."]);
  assert.deepEqual(row(sum, "Worked out by code"), ["Precheck meal, from Wren Hill Food Program."]);
  assert.deepEqual(row(sum, "You said"), ["Yes to Wren Hill Food Program."]);
  assert.equal(row(sum, "Stopped"), null);
});

test("the visitor's time is kept apart from the agents'", () => {
  const sum = summarize(ASKED, { here: HERE, names: NAMES });
  assert.equal(sum.workMs, 100);
  assert.equal(sum.waitedMs, 4000);
  assert.deepEqual(row(sum, "What it took"), ["100 ms of work, plus 4.0 seconds waiting for you.", "1 script step and 100 tokens."]);
});

test("while a card is up, it says who is being asked about and that nothing has gone there", () => {
  const sum = summarize(ASKED.slice(0, 4), { here: HERE });
  assert.equal(sum.running, true);
  assert.equal(sum.asking, "Wren Hill Food Program");
  assert.match(row(sum, "You said").join(" "), /asks about Wren Hill Food Program\. Nothing goes there until you answer\./);
  assert.equal(row(sum, "What it took"), null);
  assert.equal(summarize(ASKED.slice(0, 5), { here: HERE }).asking, "");
});

test("a no is a no, and an earlier always is named as such", () => {
  const no = ASKED.map((e) => (e.kind === "visitor_answer" ? { ...e, decision: "decline" } : e)).filter((e) => e.kind !== "remote_call" && e.origin !== SPONSOR);
  assert.deepEqual(row(summarize(no, { here: HERE }), "You said"), ["No to Wren Hill Food Program."]);
  const always = ASKED.filter((e) => !/^visitor_/.test(e.kind));
  assert.deepEqual(row(summarize(always, { here: HERE, names: NAMES }), "You said"), ["Always allowed from earlier: Wren Hill Food Program."]);
});

test("each reason for a stop is listed once, in the code's own words", () => {
  const reason = "lunches is 126 in the request and 114 in your page's claim.";
  const sum = summarize([...ASKED.slice(0, -1), { kind: "refused_by_code", t: 4050, reason }, { kind: "refused_by_code", t: 4051, reason }, { kind: "composition_limit", t: 4052, reason: "the per-query limit of 24 agent invocations was reached" }, ASKED.at(-1)], { here: HERE });
  assert.deepEqual(row(sum, "Stopped"), [reason, "The per-query limit of 24 agent invocations was reached"]);
});

test("sealed values are named, never shown", () => {
  const sum = summarize([...ASKED.slice(0, 3), { kind: "sly_data_written", t: 6, action: "x", keys: ["claim"] }, end("run", { t: 9 })], { here: HERE });
  assert.deepEqual(row(sum, "Sealed from every model"), ["The numbers in “claim”."]);
});

test("what was drawn is the last answer of this page, not a helper's proposal", () => {
  const result = (agent, origin, ...kinds) => ({ kind: "agent_result", t: 4090, agent, origin, presentation: kinds.length ? { components: kinds.map((kind) => ({ kind })) } : null });
  const before = ASKED.slice(0, -1);
  const sum = (...results) => summarize([...before, ...results, ASKED.at(-1)], { here: HERE });
  assert.deepEqual(row(sum(result("sponsor_assistant", SPONSOR, "form"), result("tally_assistant", HERE, "chart")), "Drawn with CRUSE"), ["A chart."]);
  assert.equal(row(sum(result("claim_clerk", HERE, "table"), result("tally_assistant", HERE)), "Drawn with CRUSE"), null);
});

test("a tool reached over MCP says so, and a router is called by its name", () => {
  const sum = summarize([
    ASKED[0],
    end("model_call", { t: 5, model: "some/model", routerHost: "api.otari.ai", usage: { total_tokens: 1200 } }),
    end("mcp_call", { t: 9, method: "tools/call", peerOrigin: "desk.example", args: { name: "meal_pattern" } }),
    end("run", { t: 10 }),
  ], { here: HERE, names: { "desk.example": "Meal Pattern Desk", "api.otari.ai": "Mozilla Otari" } });
  assert.deepEqual(row(sum, "Worked out by code"), ["Meal pattern, from Meal Pattern Desk over MCP."]);
  assert.deepEqual(row(sum, "Answered by"), ["some/model, through Mozilla Otari, on your key."]);
  assert.match(row(sum, "What it took")[1], /^1 model call and 1,200 tokens\.$/);
});

/** Model calls as the runtime traces them, one for each usage. */
const calls = (...usages) => usages.map((usage) => end("model_call", { t: 5, model: "some/model", routerHost: "api.otari.ai", usage }));
const priced = (cost_usd) => ({ total_tokens: 1000, cost_usd, pricing_source: "defaults" });

test("the price of an answer stands beside what the meal is worth", () => {
  const turn = [ASKED[0], ...calls(priced("0.001200"), priced("0.000650")), { kind: "worth_by_code", t: 6, what: "lunch", amount: 19.86 }, end("run", { t: 1010 })];
  const sum = summarize(turn, { here: HERE });
  assert.deepEqual(row(sum, "What it took"), ["1.0 seconds of work.", "2 model calls and 2,000 tokens.", "It cost $0.0019.", "The lunch is worth $19.86."]);
  assert.deepEqual(row({ ...sum, visitUsd: 0.0431 }, "What it took")[2], "It cost $0.0019, and $0.0431 so far this visit.");
  assert.deepEqual(row({ ...sum, visitUsd: sum.costUsd }, "What it took")[2], "It cost $0.0019.");
});

test("a price that is not known is left out, never shown as zero", () => {
  assert.equal(spent([]), null);
  assert.equal(spent([end("model_call", { mock: true })]), null);
  assert.equal(spent(calls(priced("0.001"), { total_tokens: 1000 })), null);
  assert.equal(spent(calls(priced("0.001"), null)), null);
  assert.equal(spent(calls(priced("0.000000"))), 0);
  assert.equal(spent(calls({ total_tokens: 10, cost: 0.02 })), 0.02);
  // A call the provider refused is not billed.
  assert.equal(spent([...calls(priced("0.001")), end("model_call", { status: "error" })]), 0.001);
  const unpriced = summarize([ASKED[0], ...calls({ total_tokens: 10 }), { kind: "worth_by_code", t: 6, what: "lunch", amount: 19.86 }, end("run", { t: 10 })], { here: HERE });
  assert.equal(row(unpriced, "What it took").length, 2);
  const free = summarize([ASKED[0], ...calls(priced("0.000000")), end("run", { t: 10 })], { here: HERE });
  assert.equal(row(free, "What it took")[2], "It cost $0.00.");
  const tiny = summarize([ASKED[0], ...calls(priced("0.000012")), end("run", { t: 10 })], { here: HERE });
  assert.equal(row(tiny, "What it took")[2], "It cost under $0.0001.");
});

test("what is at stake comes from this page's own code, for a meal and for a month", async () => {
  const noted = [];
  const results = [
    { ok: true, mealType: "lunch", payment: { amount: 19.86, children: 6 } },
    { ok: true, mealType: "lunch", payment: { amount: 0, children: 0 } },
    { ok: true, monthName: "November 2026", total: 720.06, filing: { ready: true } },
    { ok: true, monthName: "December 2026", total: 575.34, filing: { ready: false } },
    { ok: false, reason: "Not over yet." },
  ];
  const engine = { actions: { execute: async () => results.map((result) => ({ result })) }, trace: { note: (kind, fields) => noted.push({ kind, ...fields }) } };
  Receipt.watchActions(engine);
  await engine.actions.execute();
  assert.deepEqual(noted, [
    { kind: "worth_by_code", what: "lunch", amount: 19.86 },
    { kind: "worth_by_code", what: "November 2026 claim", amount: 720.06 },
    { kind: "refused_by_code", reason: "Not over yet." },
  ]);
});

test("the trace file leaves out credentials, wherever they stand", () => {
  const key = "sk-made-up-for-this-test";
  const file = traceFile([{ kind: "model_call", headers: { Authorization: `Bearer ${key}`, "x-api-key": key }, note: `sent with ${key}`, tokens: 12 }], key);
  assert.ok(!file.includes(key));
  assert.equal(JSON.parse(file).events[0].tokens, 12);
});
