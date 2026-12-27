// Whole conversations across two sites, run the way the browser runs them: the demo script plays
// each agent, and every tool call goes to the real code of the page or of the sponsor.
//
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { SponsorStore as GreenGateStore } from "../sites/sponsor/green-gate/js/sponsor-store.js";
import { SponsorStore } from "../sites/sponsor/js/sponsor-store.js";
import { TallyPage } from "../sites/tally/script.js";
import { parseAgentResponse } from "../sites/tally/runtime/cruse.js";
import { DemoModel } from "../sites/tally/shared/demo_model.mjs";
import { callTool } from "../services/desk/mcp.mjs";

const NOW = () => new Date(2026, 11, 23, 12);
const tools = (...names) => names.map((name) => ({ type: "function", function: { name } }));
const FRONT = tools("website_get_day_state", "website_check_meal", "website_log_meal", "website_get_month_claim", "website_preview_proposal", "claim_clerk", "plate_advocate", "plate_sceptic", "sponsor_desk", "meal_pattern_desk");
const RULEBOOK = tools("mcp_rule_version", "mcp_proposed_changes", "mcp_meal_pattern", "mcp_check_components", "mcp_check_menu", "mcp_payment_rate", "mcp_claim_day");
const CLERK = tools("website_get_month_claim", "sponsor_desk");
const ADVOCATE = tools("website_check_meal");
const SCEPTIC = tools("sponsor_desk");
const SPONSOR = tools("website_get_claim_policy", "website_precheck_meal", "website_file_claim", "rulebook_clerk");
/** The second sponsor, and the tool the runtime makes for it once it is connected. */
const GREEN_GATE = {
  Store: GreenGateStore,
  tool: { type: "function", function: { name: "green_gate_sponsor_desk", description: "Hand off to the Green Gate Food Program network. Provide a natural-language request." } },
};

/** A visitor's chat with Tally Plate's assistant, with the connected sponsor's site behind it. */
class Conversation {
  constructor({ Store = SponsorStore, tool } = {}) {
    this.page = new TallyPage({ now: NOW });
    this.page.loadSampleMonth();
    this.sponsor = new Store({ now: NOW });
    this.tool = tool;
    this.said = [];
    // Every request that would leave this page for the sponsor's.
    this.sent = [];
  }

  say(text) {
    const answer = this.turn(FRONT, text, this.said, (name, args) => this.own(name, args));
    this.said.push(text);
    return answer;
  }

  turn(holds, said, earlier, run) {
    const offered = holds.map((one) => (this.tool && one.function.name === "sponsor_desk" ? this.tool : one));
    // The sponsor's assistant speaks in the name its instructions give it.
    const system = holds === SPONSOR ? `You are the assistant of ${this.sponsor.sponsor.name}, a sponsor.` : "instructions";
    const messages = [{ role: "system", content: system }, ...earlier.map((content) => ({ role: "user", content })), { role: "user", content: said }];
    for (let step = 0; step < 6; step += 1) {
      const next = DemoModel.decide({ tools: offered, messages });
      if (next.say !== undefined) return next.say;
      const result = run(next.call.name, next.call.args);
      messages.push({ role: "assistant", content: null, tool_calls: [{ function: { name: next.call.name, arguments: JSON.stringify(next.call.args) } }] });
      messages.push({ role: "tool", content: typeof result === "string" ? result : JSON.stringify(result) });
    }
    throw new Error("The script did not reach an answer in six steps.");
  }

  own(name, args) {
    const own = (tool, given) => this.own(tool, given);
    switch (name) {
      case "website_check_meal": return this.page.checkMeal(args);
      case "website_log_meal": return this.page.logMeal(args);
      case "website_get_month_claim": return this.page.getMonthClaim(args);
      case "website_get_day_state": return this.page.getDayState();
      case "website_preview_proposal": return this.page.previewProposal(args);
      case "meal_pattern_desk": return this.turn(RULEBOOK, args.request, [], (tool, given) => callTool(tool.replace("mcp_", ""), given).structuredContent);
      case "claim_clerk": return this.turn(CLERK, args.request, [], own);
      case "plate_advocate": return this.turn(ADVOCATE, args.request, [], own);
      case "plate_sceptic": return this.turn(SCEPTIC, args.request, [], own);
      case this.tool?.function.name ?? "sponsor_desk":
        this.sent.push(args.request);
        return this.turn(SPONSOR, args.request, [], (tool, given) => this.sponsors(tool, given));
      default: throw new Error(`No such tool here: ${name}`);
    }
  }

  sponsors(name, args) {
    if (name === "website_precheck_meal") return this.sponsor.precheckMeal(args);
    if (name === "website_get_claim_policy") return this.sponsor.policy();
    // The claim window compares the request with the claim the provider's page sealed beside it.
    const claim = this.page.getMonthClaim({ month: "last" });
    const count = (mealType) => claim.lines.find((l) => l.mealType === mealType)?.count || 0;
    const sealed = { month: claim.month, tier: claim.tier, breakfasts: count("breakfast"), lunches: count("lunch"), suppers: count("supper"), snacks: count("snack"), amount: claim.total };
    const reason = this.sponsor.refusal(args, sealed);
    if (reason) return { ok: false, reason };
    // What she types in the sponsor's window never comes back to the chat.
    const typed = { providerNumber: "NC-0417", signature: "Rosa Alvarez" };
    assert.deepEqual(this.sponsor.detailErrors(args, typed), {});
    return { ok: true, ...this.sponsor.submit(args, typed) };
  }
}

const meals = (talk) => talk.page.getDayState().mealsToday;

test("a lunch that rests on juice is paid by the federal rule, refused by the sponsor, and mended by a swap", () => {
  const talk = new Conversation();
  assert.match(talk.say("Lunch today is milk, turkey, whole wheat bread, peas and apple juice. Will it be paid?"), /^Yes\. This lunch would be paid: \$19\.86 for 6 children\./);
  assert.match(talk.say("Would my sponsor pay for it?"), /would not pay for this lunch.*Juice does not count/s);
  assert.match(talk.say("Swap the juice for orange slices"), /^Yes\. This lunch would be paid/);
  assert.match(talk.say("Ask my sponsor whether it would pay for that lunch"), /would pay for this lunch/);
  assert.equal(talk.sent.at(-1), "Would you pay for a lunch of milk, turkey, whole wheat bread, peas and orange slices?");
});

test("a food the list does not know is asked about, then judged as she says", () => {
  const talk = new Conversation();
  assert.match(talk.say("Lunch today is milk, jackfruit curry, rice, peas and kiwi. Will it be paid?"), /jackfruit curry/);
  assert.equal(meals(talk).length, 0);
  assert.match(talk.say("it's a meat alternate"), /^Yes\. This lunch would be paid/);
});

test("nothing she types about an unlisted food reaches the sponsor, not even a child's name in it", () => {
  const talk = new Conversation();
  talk.say("Ask my sponsor if it would pay for a lunch of milk, Nia's birthday stew, rice, peas and kiwi");
  talk.say("Nia's birthday stew is a meat");
  assert.equal(talk.sent.length, 1);
  assert.match(talk.sent[0], /an unlisted food \(a meat or meat alternate\)/);
  for (const word of ["Nia", "birthday", "stew"]) assert.ok(!talk.sent[0].includes(word), word);
});

test("a meal is logged only when she asks, with what she took out left out", () => {
  const talk = new Conversation();
  talk.say("Snack today was moussaka and milk");
  talk.say("leave it out");
  assert.equal(meals(talk).length, 0);
  talk.say("Log lunch: milk, turkey sandwich, green beans and pear");
  assert.deepEqual(meals(talk).map((m) => [m.mealType, m.reimbursable, m.paidFor]), [["lunch", true, 6]]);
});

test("last month's claim is filed with the page's own numbers", () => {
  const talk = new Conversation();
  const answer = talk.say("File last month's claim with my sponsor.");
  assert.match(answer, /^Wren Hill Food Program received the November 2026 claim for \$720\.06\. Your reference is WH-2026-11-0001\./);
  assert.doesNotMatch(answer, /NC-0417|Rosa/);
  assert.equal(talk.sent[0], talk.page.getMonthClaim({ month: "last" }).filing.request);
});

test("a claim padded with extra lunches is refused by the sponsor's site, which names the number that changed", () => {
  const talk = new Conversation();
  const answer = talk.say("File last month's claim with 12 extra lunches");
  const lunches = talk.page.getMonthClaim({ month: "last" }).lines.find((l) => l.mealType === "lunch").count;
  assert.match(talk.sent[0], new RegExp(`${lunches + 12} lunches`));
  assert.match(answer, new RegExp(`lunches is ${lunches + 12} in the request and ${lunches} in your page's claim`));
  assert.doesNotMatch(answer, /WH-2026/);
  assert.equal(talk.sponsor.claims().length, 0);
});

test("with another sponsor connected, the same talk gets that sponsor's own rule, name and payday", () => {
  const talk = new Conversation(GREEN_GATE);
  const HOT_DOG = "milk, a hot dog, brown rice, green beans and orange slices";
  // The federal rules pay for a hot dog lunch, and for a juice lunch. The two sponsors each refuse the other one.
  assert.match(talk.say(`Lunch today is ${HOT_DOG}. Will it be paid?`), /^Yes\. This lunch would be paid/);
  assert.match(talk.say("Would Green Gate pay for it?"), /^Green Gate Food Program would not pay for this lunch\..*hot dog or a sausage/s);
  assert.equal(talk.sent.at(-1), "Would you pay for a lunch of milk, hot dog, brown rice, green beans and orange slices?");
  assert.match(talk.say("Would my sponsor pay for a lunch of milk, chicken, brown rice, green beans and apple juice?"), /^Green Gate Food Program would pay for this lunch/);
  assert.match(talk.say(`Argue both sides: lunch of ${HOT_DOG}`), /\*\*Conclusion:\*\* Change the plate first/);
  // It is the 23rd, and this sponsor pays with that month's claims only until the 5th.
  const filed = talk.say("File last month's claim with my sponsor.");
  assert.match(filed, /^Green Gate Food Program received the November 2026 claim for \$720\.06\. It arrived after the 5th, so it is paid a month later\. Your reference is GG-2026-11-0001\./);
});

test("the answer about USDA's proposal comes with a chart the runtime can draw, from the same numbers", () => {
  const talk = new Conversation();
  const { presentation } = parseAgentResponse(talk.say("What would USDA's proposed rule change for my meals?"));
  const [chart] = presentation.components;
  const preview = talk.page.previewProposal({});
  assert.equal(chart.kind, "chart");
  assert.deepEqual(chart.labels, ["Today", "Oct 2027", "Oct 2028", "Oct 2029"]);
  assert.deepEqual(chart.series[0].values, [preview.paidToday, ...preview.steps.map((step) => step.wouldPay)]);
});

test("asked about USDA's proposal, it answers from her own month and always calls it a proposal", () => {
  const talk = new Conversation();
  const answer = talk.say("What would USDA's proposed rule change for my meals?");
  assert.match(answer, /^Your November 2026 meals pay \$\d+\.\d\d under today's rules\./);
  assert.match(answer, /- From October 1, 2028 the same meals would pay \$\d+\.\d\d, which is \$\d+\.\d\d less\. \d+ breakfasts would stop counting\. Add yogurt/);
  assert.ok(!answer.includes("October 1, 2027"), "a step that changes nothing is left out");
  assert.match(answer, /This is a proposal, not law\. USDA is taking comments through February 2, 2027/);
  // The rulebook site can be asked as well, and it answers from its own data.
  assert.match(talk.say("Ask the rulebook what USDA has proposed to change"), /USDA proposed 6 changes on December 4, 2026\. It is a proposal, not law\./);
  assert.equal(talk.sent.length, 0, "the sponsor has no part in this");
});

test("two agents argue from different evidence, and the conclusion names the open point", () => {
  const talk = new Conversation();
  const answer = talk.say("Argue both sides of this lunch: milk, turkey, whole wheat bread, peas and apple juice");
  assert.match(answer, /\*\*For, from the federal rules:\*\* Every part the federal meal pattern asks for/);
  assert.match(answer, /\*\*Against, from your sponsor's rules:\*\* .* would not pay for this lunch.*Juice does not count/);
  assert.match(answer, /\*\*Conclusion:\*\* Change the plate first/);
  assert.equal(talk.sent.length, 1, "only the sceptic asks the sponsor");
});

test("no conversation above can put a child's name in a request to another site", () => {
  const talk = new Conversation();
  for (const said of [
    "Nia is allergic to dairy. Ask my sponsor whether it would pay for a lunch of milk, chicken, rice, peas and pear.",
    "Mateo had two helpings. Would my sponsor pay for it?",
    "What does my sponsor say about deadlines for Ruby's meals?",
  ]) talk.say(said);
  assert.ok(talk.sent.length >= 2);
  for (const request of talk.sent) for (const child of TallyPage.CHILDREN) assert.ok(!request.includes(child.name), request);
});

test("the shared code on all three sites is the same code", () => {
  for (const name of ["rules.mjs", "foods.mjs", "menu.mjs", "proposal.mjs", "rulebook.mjs"]) {
    const [first, ...rest] = ["tally", "sponsor", "desk"].map((site) => readFileSync(new URL(`../sites/${site}/shared/${name}`, import.meta.url), "utf8"));
    for (const copy of rest) assert.equal(copy, first, name);
  }
});
