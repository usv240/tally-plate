// Tests for the script that answers in place of a model when a visitor has no key.
// Run from the project folder with: node --test "sites/tally/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DemoModel } from "../shared/demo_model.mjs";
import { parseAgentResponse } from "../runtime/cruse.js";
import { selectTopRouter } from "../runtime/engine.js";
import { TallyPage } from "../script.js";
import { SponsorLink } from "../sponsor-link.js";

const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url), "utf8"));
const NOON = () => new Date(2026, 11, 23, 12, 0, 0);
const NAMES = TallyPage.CHILDREN.map((c) => c.name);

function memory() {
  const values = new Map();
  return {
    getItem: (k) => (values.has(k) ? values.get(k) : null),
    setItem: (k, v) => values.set(k, String(v)),
    removeItem: (k) => values.delete(k),
  };
}

const tools = (...names) => names.map((name) => ({ type: "function", function: { name } }));
const FRONT = tools("website_get_day_state", "website_check_meal", "website_log_meal", "website_get_month_claim", "claim_clerk", "plate_advocate", "plate_sceptic", "sponsor_finder", "sponsor_desk", "meal_pattern_desk");
const CLERK = tools("website_get_month_claim", "sponsor_desk");
const SPONSOR = tools("website_get_claim_policy", "website_precheck_meal", "website_file_claim", "rulebook_clerk");
const RULEBOOK = tools("mcp_rule_version", "mcp_meal_pattern", "mcp_payment_rate");
// The sponsor's assistant answers in the name its instructions give it, so it gets its real ones.
const sponsorDesk = JSON.parse(readFileSync(new URL("../../sponsor/sponsor_desk.network.json", import.meta.url), "utf8"));
const asSponsor = (name) => sponsorDesk.tools[0].instructions.replaceAll("{site_name}", name);
const systemOf = (offered) => (offered === SPONSOR ? asSponsor(sponsorDesk.commondefs.replacement_strings.site_name) : "instructions");

const ask = (offered, said, earlier = []) =>
  DemoModel.decide({
    tools: offered,
    messages: [{ role: "system", content: systemOf(offered) }, ...earlier.map((content) => ({ role: "user", content })), { role: "user", content: said }],
  });

/**
 * Run one turn the way the runtime does: ask the script, run the tool it names, give the
 * result back, and stop at its answer.
 *
 * :param offered: The tools the agent holds.
 * :param said: The visitor's message.
 * :param run: Runs a tool: (name, args) => result.
 * :param earlier: What the visitor said before.
 * :return: The answer, and the calls made on the way.
 */
function turn(offered, said, run, earlier = []) {
  const messages = [{ role: "system", content: systemOf(offered) }, ...earlier.map((content) => ({ role: "user", content })), { role: "user", content: said }];
  const calls = [];
  for (let step = 0; step < 6; step += 1) {
    const next = DemoModel.decide({ tools: offered, messages });
    if (next.say !== undefined) return { say: next.say, calls };
    calls.push(next.call);
    const result = run(next.call.name, next.call.args);
    messages.push({ role: "assistant", content: null, tool_calls: [{ id: `c${step}`, type: "function", function: { name: next.call.name, arguments: JSON.stringify(next.call.args) } }] });
    messages.push({ role: "tool", tool_call_id: `c${step}`, content: typeof result === "string" ? result : JSON.stringify(result) });
  }
  throw new Error("The script did not reach an answer in six steps.");
}

/** The page's own tools, as the front agent holds them. */
function pageTools(page, partner = () => "partner answer") {
  return (name, args) => {
    if (name === "website_check_meal") return page.checkMeal(args);
    if (name === "website_log_meal") return page.logMeal(args);
    if (name === "website_get_month_claim") return page.getMonthClaim(args);
    if (name === "website_get_day_state") return page.getDayState();
    return partner(name, args);
  };
}

const LUNCH = "Lunch today is milk, chicken, brown rice and green beans. Will it be paid?";

// Reading words -----------------------------------------------------------------------------

test("foods are read by their longest name, in order, and an unknown one is reported", () => {
  assert.deepEqual(DemoModel.read("Lunch is milk, moussaka and quinoa").unknown, ["moussaka"]);
  assert.deepEqual(DemoModel.foods("Lunch is milk, moussaka, peanut butter on toast and apple juice"), [
    { name: "milk", component: "milk" },
    { name: "peanut butter", component: "meat_alt" },
    { name: "toast", component: "grain" },
    { name: "apple juice", component: "juice" },
  ]);
  // "butter" inside "peanut butter" and "apple" inside "apple juice" are not counted again.
  assert.deepEqual(DemoModel.foods("green beans and black beans").map((f) => f.component), ["vegetable", "meat_alt"]);
  assert.deepEqual(DemoModel.foods("nothing to eat here"), []);
});

test("the meal and the age group are read from plain words", () => {
  assert.equal(DemoModel.mealType("What about dinner?"), "supper");
  assert.equal(DemoModel.mealType("milk and toast"), null);
  assert.equal(DemoModel.ageGroup("which milk a two-year-old gets"), "1-2");
  assert.equal(DemoModel.ageGroup("a 4 year old"), "3-5");
  assert.equal(DemoModel.ageGroup("for age group 6-12"), "6-12");
  assert.equal(DemoModel.ageGroup("the lunch"), null);
});

// The page's own assistant ------------------------------------------------------------------

test("a typed plate goes to the page's check, and the page's code gives the verdict", () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  const { say, calls } = turn(FRONT, LUNCH, pageTools(page));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "website_check_meal");
  assert.deepEqual(calls[0].args, {
    mealType: "lunch",
    items: [
      { name: "milk", component: "milk" },
      { name: "chicken", component: "meat_alt" },
      { name: "brown rice", component: "grain" },
      { name: "green beans", component: "vegetable" },
    ],
  });
  const verdict = page.checkMeal(calls[0].args);
  assert.equal(verdict.reimbursable, false);
  assert.match(say, /^Not yet\./);
  assert.ok(say.includes(verdict.smallestFix), "the fix is the page's own sentence");
  assert.ok(say.includes(`$${verdict.payment.amount.toFixed(2)}`), "the amount is the page's own number");
  assert.match(say, /green beans \(vegetable\)/);
  for (const name of NAMES) assert.ok(!say.includes(name));
});

test('"add ... to that lunch and log it" builds on the plate named before', () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  const { say, calls } = turn(FRONT, "Add orange slices to that lunch and log it.", pageTools(page), [LUNCH]);
  assert.equal(calls[0].name, "website_log_meal");
  assert.equal(calls[0].args.mealType, "lunch");
  assert.deepEqual(calls[0].args.items.map((i) => i.name), ["milk", "chicken", "brown rice", "green beans", "orange slices"]);
  assert.match(say, /^Logged\. This lunch counts, and pays \$\d+\.\d{2} for 6 children\./);
  assert.equal(page.getDayState().mealsToday.length, 1);
});

test("a short question after a plate is about that plate, in either language", () => {
  const typed = { en: "Lunch today is milk, chicken, brown rice and green beans.", es: "El almuerzo de hoy es leche, pollo, arroz integral y ejotes." };
  const plate = ask(FRONT, `${typed.en} Will it be paid?`).call.args;
  const follow = {
    en: ["Will that lunch be paid?", "Will it be paid?", "Does it count?", "How much does it pay?", "is that ok?", "What should I add?", "What's missing?", "How do I fix it?"],
    es: ["¿Me lo van a pagar?", "¿Eso cuenta?", "¿Cuánto paga?", "¿Está bien así?", "¿Qué debo agregar?", "¿Qué le falta?"],
  };
  for (const [language, questions] of Object.entries(follow)) {
    for (const said of questions) assert.deepEqual(ask(FRONT, said, [typed[language]]).call, { name: "website_check_meal", args: plate }, said);
  }
  for (const [language, said] of [["en", "Log it"], ["en", "Save that lunch, please."], ["es", "Regístrelo"], ["es", "Guárdelo por favor"]]) {
    assert.deepEqual(ask(FRONT, said, [typed[language]]).call, { name: "website_log_meal", args: plate }, said);
  }
  // The rulebook, the month and today's log are still their own questions.
  assert.equal(ask(FRONT, "Ask the rulebook if it counts", [typed.en]).call.name, "meal_pattern_desk");
  assert.equal(ask(FRONT, "What is this month's claim so far?", [typed.en]).call.name, "website_get_month_claim");
  assert.equal(ask(FRONT, "What have I logged today?", [typed.en]).call.name, "website_get_day_state");
  // With no plate before it there is nothing to check.
  for (const said of ["Will it be paid?", "Log it", "What should I add?"]) assert.equal(ask(FRONT, said).call, undefined, said);
});

test("a plate with no meal named gets a question, not a guess", () => {
  const step = ask(FRONT, "milk, chicken and peas. Will it be paid?");
  assert.match(step.say, /Which meal is this/);
  // A whole new plate is asked about even after a lunch, because it can be a snack.
  assert.match(ask(FRONT, "Will milk, crackers and apple slices be paid?", [LUNCH]).say, /Which meal is this/);
  // Words that carry on the same talk keep the same meal.
  for (const more of ["What about milk, chicken, rice, peas and a banana?", "Add a banana", "What if I served milk, tofu, rice, peas and pears?"]) {
    assert.equal(ask(FRONT, more, [LUNCH]).call?.args.mealType, "lunch", more);
  }
});

/** What the runtime makes of an answer: the words, and the one part it draws. */
function drawn(say) {
  const { text, presentation, presentationIssues } = parseAgentResponse(say);
  assert.equal(presentationIssues, undefined, "The runtime must accept the drawn part.");
  assert.equal(presentation.components.length, 1);
  return { text, part: presentation.components[0] };
}

test("the question about the meal is drawn as four buttons, and a press on one is understood", () => {
  const said = "Will milk, crackers and apple slices be paid?";
  const { text, part } = drawn(ask(FRONT, said).say);
  assert.equal(part.kind, "choice");
  assert.deepEqual(part.options.map((o) => o.value), ["breakfast", "lunch", "supper", "snack"]);
  assert.match(text, /^I read milk, crackers and apple slices\./);
  // What the runtime sends when a button is pressed: the words, and the ids of the drawn part.
  const pressed = `${part.choosePrefix}: ${part.options[3].title}\n\nCRUSE interaction: ${JSON.stringify({ turnId: "s1", componentId: part.id, kind: "choice", value: "snack" })}`;
  const next = ask(FRONT, pressed, [said]).call;
  assert.equal(next.name, "website_check_meal");
  assert.equal(next.args.mealType, "snack");
  assert.deepEqual(next.args.items.map((i) => i.name), ["milk", "crackers", "apple slices"]);
  assert.equal(ask(FRONT, "It is: Lunch", ["Log milk, chicken, rice, peas and pears"]).call.name, "website_log_meal");
});

test("a meal named with no plate before it is not taken for an answer", () => {
  assert.notEqual(ask(FRONT, "Lunch").call?.name, "website_check_meal");
});

test("a question about the index goes to the agent that holds that one tool, with none of the visitor's words", () => {
  for (const said of ["Which food program sponsors are in the public index of agents?", "Find me a new sponsor near Maple Street, I am Dana", "Search the NANDA index"]) {
    assert.deepEqual(ask(FRONT, said).call, { name: "sponsor_finder", args: { request: "Which food program sponsors are in the index?" } });
  }
  assert.equal(ask(FRONT, "Ask my sponsor whether it would pay for a lunch of milk and chicken").call.name, "sponsor_desk");

  const finder = tools("website_find_sponsors");
  assert.deepEqual(ask(finder, "Which food program sponsors are in the index?").call, { name: "website_find_sponsors", args: {} });
  const none = { ok: true, agentsFound: 5, sponsors: [], note: "The index answered with 5 agents, and no food program sponsor is among them yet." };
  assert.equal(turn(finder, "Which sponsors?", () => none).say, none.note);
  const one = { ...none, sponsors: [{ name: "Pine County", publisher: "Pine", address: "https://pine.example" }] };
  assert.match(turn(finder, "Which sponsors?", () => one).say, /- Pine County, published by Pine, https:\/\/pine\.example$/);
  assert.equal(turn(finder, "Which sponsors?", () => ({ ok: false, reason: "The visitor did not agree." })).say, "The visitor did not agree.");
});

test("the month's claim is read from the log, and the question about money lost is not sent to the rulebook", () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  page.loadSampleMonth();
  const { say, calls } = turn(FRONT, "What is this month's claim so far, and how much did I lose on meals that did not count?", pageTools(page));
  assert.deepEqual(calls, [{ name: "website_get_month_claim", args: {} }]);
  const claim = page.getMonthClaim({});
  assert.ok(say.includes(`$${claim.total.toFixed(2)} for`));
  const { text, part } = drawn(say);
  assert.equal(part.kind, "table");
  assert.deepEqual(part.rows.map((r) => r[1]), claim.lines.map((l) => l.count));
  assert.deepEqual(part.rows.map((r) => r[3]), claim.lines.map((l) => `$${l.amount.toFixed(2)}`));
  assert.ok(!text.includes("cruse-ui"));
  assert.ok(say.includes(`lost $${claim.notPaid.amount.toFixed(2)}`));
  assert.match(say, /^December 2026 so far:/);
});

test("a question for the sponsor is written from the foods alone, never copied from what she typed", () => {
  const said = "Nia is allergic to peanuts and my number is NC-0417. Ask my sponsor whether it would pay for a lunch with apple juice as the fruit.";
  const step = ask(FRONT, said, [LUNCH, "Add orange slices to that lunch and log it."]);
  assert.equal(step.call.name, "sponsor_desk");
  // The plate so far, with the juice in place of the fruit.
  assert.equal(step.call.args.request, "Would you pay for a lunch of milk, chicken, brown rice, green beans and apple juice?");
  for (const word of ["Nia", "NC-0417", "allergic", "peanuts"]) assert.ok(!step.call.args.request.includes(word));

  const policy = ask(FRONT, "My name is Rosa Alvarez. What does my sponsor say about deadlines?");
  assert.equal(policy.call.args.request, "What is your claim deadline, and what are your rates and your own meal rules?");
});

test("a sponsor's name is never read as a food, and only the connected one is asked", (t) => {
  DemoModel.sponsors = SponsorLink.KNOWN.map(({ name }) => name);
  t.after(() => (DemoModel.sponsors = []));
  const asking = (name, sponsor) => [...FRONT.filter((one) => one.function.name !== "sponsor_desk"), { type: "function", function: { name, description: `Hand off to the ${sponsor} network. Provide a natural-language request.` } }];
  const green = asking("green_gate_sponsor_desk", "Green Gate Food Program");
  const wren = asking("sponsor_desk", "Wren Hill Food Program");
  const plate = "a lunch of milk, chicken, brown rice and green beans";
  const request = `Would you pay for ${plate}?`;
  for (const said of [`Would Green Gate pay for ${plate}?`, `Ask the Green Gate Food Program if it would pay for ${plate}`, `would my sponsor pay for ${plate}`]) {
    assert.deepEqual(ask(green, said).call, { name: "green_gate_sponsor_desk", args: { request } }, said);
  }
  assert.deepEqual(ask(wren, `Would Wren Hill pay for ${plate}?`).call, { name: "sponsor_desk", args: { request } });
  // Another sponsor is not asked in its place. She is told where to connect it.
  const other = ask(wren, `Would Green Gate pay for ${plate}?`);
  assert.equal(other.call, undefined);
  assert.equal(other.say, "This page files with Wren Hill Food Program, so that is the one I can ask. To ask Green Gate, connect it under “Connect your sponsor” on this page. Only you can do that.");
  const otro = ask(wren, "¿Green Gate pagaría un almuerzo de leche, pollo, arroz integral y ejotes?");
  assert.equal(otro.call, undefined);
  assert.match(otro.say, /^Esta página presenta sus reclamos a Wren Hill Food Program.*Green Gate/);
  // Named in an earlier message, it is still not a food on the plate.
  const later = ask(green, "Will that lunch be paid?", [`Would Green Gate pay for ${plate}?`]);
  assert.deepEqual(later.call.args.items.map((item) => item.name), ["milk", "chicken", "brown rice", "green beans"]);
  // One she typed in is known by its address.
  const typed = asking("sponsor_desk", "desk.pine.example");
  assert.deepEqual(ask(typed, `Would desk.pine.example pay for ${plate}?`).call, { name: "sponsor_desk", args: { request } });
});

test("a rulebook question goes to Meal Pattern Desk with the meal and the age group only", () => {
  assert.deepEqual(ask(FRONT, "Ask the rulebook which milk a two-year-old gets at lunch.").call, {
    name: "meal_pattern_desk",
    args: { request: "What does lunch need, and which milk, for age group 1-2?" },
  });
  assert.deepEqual(ask(FRONT, "How many ounces of chicken does a four-year-old need at lunch?").call, {
    name: "meal_pattern_desk",
    args: { request: "What does lunch need, and which milk, for age group 3-5?" },
  });
  // A partner's answer is passed on as it came.
  const { say } = turn(FRONT, "Ask the rulebook which milk a two-year-old gets at lunch.", () => "Whole milk, unflavoured.");
  assert.equal(say, "Whole milk, unflavoured.");
  // The runtime wraps a partner network's answer: only its words are shown.
  const wrapped = turn(FRONT, "Ask the rulebook which milk a two-year-old gets at lunch.", () => JSON.stringify({ cruse: 1, text: "Whole milk, unflavoured.", presentation: null, source: { origin: "[::1]:8085" } }));
  assert.equal(wrapped.say, "Whole milk, unflavoured.");
});

test("a photo is not read: the script says so and calls nothing", () => {
  const step = DemoModel.decide({
    tools: FRONT,
    messages: [
      { role: "system", content: "instructions" },
      { role: "user", content: [{ type: "text", text: "Here is a photo of the plate." }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }] },
    ],
  });
  assert.equal(step.call, undefined);
  assert.match(step.say, /cannot read a photo/);
  assert.match(step.say, /has not left this page/);
});

test("anything the script does not know gets its own description, and no tool call", () => {
  const step = ask(FRONT, "Write me a poem about lunch ladies.");
  assert.equal(step.call, undefined);
  assert.match(step.say, /a script, not an AI model/);
  // An earlier turn's tool result is not taken for this turn's.
  const later = DemoModel.decide({
    tools: FRONT,
    messages: [
      { role: "system", content: "instructions" },
      { role: "user", content: LUNCH },
      { role: "tool", content: '{"ok":true,"reimbursable":true}' },
      { role: "assistant", content: "Yes." },
      { role: "user", content: "Thanks!" },
    ],
  });
  assert.match(later.say, /a script, not an AI model/);
});

// The agents behind it ----------------------------------------------------------------------

test("filing goes through the clerk, who sends the page's own request text and files nothing early", () => {
  assert.deepEqual(ask(FRONT, "File last month's claim with my sponsor.").call, { name: "claim_clerk", args: { request: "File last month's claim." } });

  const page = new TallyPage({ storage: memory(), now: NOON });
  page.loadSampleMonth();
  const ready = page.getMonthClaim({ month: "last" });
  const sent = [];
  const done = turn(CLERK, "File last month's claim.", pageTools(page, (name, args) => (sent.push({ name, args }), "Received, reference WH-1.")));
  assert.deepEqual(done.calls.map((c) => c.name), ["website_get_month_claim", "sponsor_desk"]);
  assert.deepEqual(sent, [{ name: "sponsor_desk", args: { request: ready.filing.request } }]);
  assert.equal(done.say, "Received, reference WH-1.");

  // With an empty log there is nothing to file, and the sponsor is not asked.
  const empty = new TallyPage({ storage: memory(), now: NOON });
  const nothing = turn(CLERK, "File last month's claim.", pageTools(empty, () => assert.fail("the sponsor was asked")));
  assert.deepEqual(nothing.calls.map((c) => c.name), ["website_get_month_claim"]);
  assert.match(nothing.say, /^Nothing was filed\./);
});

test("the sponsor's assistant files the numbers of the request, or pre-checks the foods named", () => {
  const filing = ask(SPONSOR, "File the November 2026 claim at tier 1: 120 breakfasts, 114 lunches, 0 suppers, 126 snacks. Total $700.50.");
  assert.deepEqual(filing.call, {
    name: "website_file_claim",
    args: { month: "2026-11", tier: "tier_1", breakfasts: 120, lunches: 114, suppers: 0, snacks: 126, expectedAmount: 700.5 },
  });
  const check = turn(SPONSOR, "Would you pay for a lunch of milk, chicken, brown rice, green beans and apple juice?", (name, args) => {
    assert.equal(name, "website_precheck_meal");
    assert.equal(args.mealType, "lunch");
    assert.equal(args.items.at(-1).component, "juice");
    return { ok: true, mealType: "lunch", wouldBePaid: false, missing: ["fruit"], smallestFix: "Add a fruit.", sponsorPoliciesApplied: ["Juice does not count at lunch or supper."] };
  });
  assert.equal(check.say, "Wren Hill Food Program would not pay for this lunch. Add a fruit. Its own rule applied: Juice does not count at lunch or supper.");
  const cancelled = turn(SPONSOR, "File the November 2026 claim at tier 1: 1 breakfasts, 1 lunches, 0 suppers, 0 snacks. Total $5.05.", () => ({ ok: false, reason: "The visitor cancelled in this site's window. Nothing was done." }));
  assert.match(cancelled.say, /did not do this: The visitor cancelled/);
});

test("a sponsor's assistant speaks in its own sponsor's name, whichever sponsor it is", () => {
  const say = (system, asked, result) => DemoModel.decide({
    tools: SPONSOR,
    messages: [
      { role: "system", content: system },
      { role: "user", content: asked },
      { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "website_get_claim_policy", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "a", content: JSON.stringify(result) },
    ],
  }).say;
  const paid = { ok: true, mealType: "lunch", wouldBePaid: true, sponsorPoliciesApplied: [] };
  assert.equal(say(asSponsor("Wren Hill Food Program"), "Would you pay?", paid), "Wren Hill Food Program would pay for this lunch.");
  assert.equal(say(asSponsor("Green Gate Food Program"), "Would you pay?", paid), "Green Gate Food Program would pay for this lunch.");
  assert.equal(say("Other instructions.", "Would you pay?", paid), "This sponsor would pay for this lunch.");
  // A date for paying is passed on, and a sponsor with no rule of its own names none.
  const rates = { breakfast: 1.74, lunch: 3.31, supper: 3.31, snack: 0.98 };
  const policy = {
    claims: { openMonthName: "November 2026", dueBy: "2026-12-31", onTime: "A claim that arrives by the 5th is paid with that month's claims." },
    rates: { tier_1: rates, tier_2: rates },
    dailyMaximum: "Two meals and a snack.",
    housePolicies: [],
  };
  const told = say(asSponsor("Green Gate Food Program"), "Which claim is open?", policy);
  assert.match(told, /^Green Gate Food Program: the November 2026 claim is open and due by 2026-12-31\. A claim that arrives by the 5th is paid with that month's claims\. Tier 1/);
  assert.doesNotMatch(told, /own rules|undefined/);
});

test("an agent that holds only the rulebook's tools asks it for the meal, the age group or the version", () => {
  assert.deepEqual(ask(RULEBOOK, "What does lunch need, and which milk, for age group 1-2?").call, { name: "mcp_meal_pattern", args: { mealType: "lunch", ageGroup: "1-2" } });
  assert.deepEqual(ask(RULEBOOK, "Which meal pattern version and which rates version are current?").call, { name: "mcp_rule_version", args: {} });
  // The Desk's own assistant holds its page's actions beside the rulebook's tools.
  assert.deepEqual(ask([...tools("website_show_rule", "render_cruse"), ...RULEBOOK], "What does supper need?").call, { name: "mcp_meal_pattern", args: { mealType: "supper" } });
  assert.deepEqual(ask(RULEBOOK, "What rate is paid for a snack at tier 2?").call, { name: "mcp_payment_rate", args: { mealType: "snack", tier: "tier_2" } });
  const { say } = turn(RULEBOOK, "What does lunch need, and which milk, for age group 1-2?", () => ({
    mealType: "lunch",
    inWords: "Lunch needs: milk, fruit, vegetable, grain, meat alt.",
    ageGroup: { ageGroup: "1-2", milk: "Whole milk, unflavoured." },
    rule: { version: "2026-12" },
  }));
  assert.equal(say, "Lunch needs: milk, fruit, vegetable, grain, meat alt. Milk for ages 1-2: Whole milk, unflavoured. Portion sizes, such as ounces, are not in this rulebook. Meal pattern 2026-12.");
});

// Where it runs -----------------------------------------------------------------------------

test("the script answers in the stream format the runtime reads", async () => {
  const body = JSON.stringify({ tools: FRONT, messages: [{ role: "user", content: LUNCH }] });
  const response = DemoModel.respond(body);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "text/event-stream");
  assert.equal(response.headers.get("X-Nsdeploy-LLM-Route"), "mock");
  const lines = (await response.text()).split("\n\n").filter(Boolean);
  assert.equal(lines.at(-1), "data: [DONE]");
  const first = JSON.parse(lines[0].slice(6));
  assert.equal(first.model, "tally-demo-script");
  assert.equal(first.choices[0].delta.tool_calls[0].function.name, "website_check_meal");
  assert.equal(JSON.parse(lines[1].slice(6)).choices[0].finish_reason, "tool_calls");
  // A request it cannot read gets an answer, not an exception.
  const broken = await DemoModel.respond("not json").text();
  assert.match(broken, /could not read this request/);
});

test("only the script's own address is answered in the page: every other request goes to the network", async () => {
  const sent = [];
  const target = { fetch: (input, init) => (sent.push({ input, init }), Promise.resolve("from the network")) };
  DemoModel.install(target);
  DemoModel.install(target);

  const body = JSON.stringify({ tools: FRONT, messages: [{ role: "user", content: LUNCH }] });
  const answered = await target.fetch(`${DemoModel.BASE}/chat/completions`, { method: "POST", body });
  assert.match(await answered.text(), /website_check_meal/);
  assert.equal(sent.length, 0, "a request to the script must not reach the network");

  assert.equal(await target.fetch("https://api.otari.ai/api/v1/chat/completions", { method: "POST", body }), "from the network");
  assert.equal(await target.fetch("./agent-manifest.json"), "from the network");
  assert.equal(sent.length, 2);

  const stopped = AbortSignal.abort(new Error("stopped"));
  await assert.rejects(target.fetch(`${DemoModel.BASE}/chat/completions`, { method: "POST", body, signal: stopped }), /stopped/);
});

test("the manifest marks the default as a script, and a visitor's key goes to the provider instead", () => {
  assert.equal(manifest.llm_router.base_url, DemoModel.BASE);
  assert.equal(manifest.llm_router.mock, true);
  assert.notEqual(manifest.llm_router.publisher_funded, true);
  assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");

  assert.deepEqual(selectTopRouter(manifest, "", ""), { baseUrl: DemoModel.BASE, mock: true, publisherFunded: false, upgradedToByok: false });
  const withKey = selectTopRouter(manifest, "", "a-visitors-key");
  assert.equal(withKey.baseUrl, "https://api.otari.ai/api/v1");
  assert.equal(withKey.mock, false);
  // A key saved while the script's address is still the chosen router moves to the provider too.
  assert.equal(selectTopRouter(manifest, DemoModel.BASE, "a-visitors-key").baseUrl, "https://api.otari.ai/api/v1");
});

// Two sides of one plate --------------------------------------------------------------------

const JUICE = "Argue both sides: lunch of milk, chicken, brown rice, green beans and apple juice.";

test("asked for both sides, the assistant hears the advocate, then the sceptic, then concludes", () => {
  const done = turn(FRONT, JUICE, (name) => (name === "plate_advocate" ? "Paid: every part is there." : "Not paid: Wren Hill would not pay for this lunch. Add a fruit."));
  assert.deepEqual(done.calls.map((c) => c.name), ["plate_advocate", "plate_sceptic"]);
  assert.equal(done.calls[1].args.request, "A lunch of milk, chicken, brown rice, green beans and apple juice.");
  assert.match(done.say, /Conclusion:\*\* Change the plate first/);
});

test("the conclusion is safe only when both sides say paid, and open when the sponsor is silent", () => {
  assert.match(DemoModel.conclusion(["Paid: a", "Paid: b"]), /Serve it/);
  assert.match(DemoModel.conclusion(["Not paid: a", "Paid: b"]), /Change the plate/);
  assert.match(DemoModel.conclusion(["Paid: a", "No answer: declined"]), /Undecided/);
});

test("the advocate argues only from the page's check, and does not argue against it", () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  const run = (name, args) => (assert.equal(name, "website_check_meal"), page.checkMeal(args));
  assert.match(turn(tools("website_check_meal"), "A lunch of milk, chicken, brown rice, green beans and orange slices.", run).say, /^Paid: .*19\.86/);
  assert.match(turn(tools("website_check_meal"), "A lunch of milk, chicken, brown rice and green beans.", run).say, /^Not paid: .*apple slices/);
});

test("the sceptic sends the sponsor foods and the meal only, and invents no reason", () => {
  const heard = turn(tools("sponsor_desk"), "A lunch of milk and chicken.", () => "Wren Hill Food Program would pay for this lunch.");
  assert.deepEqual(heard.calls[0].args, { request: "Would you pay for a lunch of milk and chicken?" });
  assert.match(heard.say, /^Paid: .*no reason against/);
  assert.match(turn(tools("sponsor_desk"), "A lunch of milk.", () => "The user declined this call.").say, /^No answer:/);
});

// Spanish -----------------------------------------------------------------------------------

const ALMUERZO = "El almuerzo de hoy es leche, pollo, arroz integral y ejotes. ¿Me lo van a pagar?";

test("a plate typed in Spanish gets the same check, and the same amount, in Spanish", () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  const spanish = turn(FRONT, ALMUERZO, pageTools(page));
  const english = turn(FRONT, LUNCH, pageTools(page));
  assert.deepEqual(spanish.calls, english.calls, "the page is asked the same thing in either language");
  const { amount, children } = page.checkMeal(spanish.calls[0].args).payment;
  assert.match(spanish.say, /^Todavía no\. Agregue rodajas de manzana y este almuerzo califica\./);
  assert.ok(spanish.say.includes(`$${amount.toFixed(2)} por ${children} niños`), spanish.say);
  assert.match(spanish.say, /ejotes \(verdura\)/, "the food keeps the name the provider used");
  for (const name of NAMES) assert.ok(!spanish.say.includes(name));
});

test("the next Spanish message builds on that plate and logs it", () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  const { say, calls } = turn(FRONT, "Agregue rodajas de naranja y registre ese almuerzo", pageTools(page), [ALMUERZO]);
  assert.equal(calls[0].name, "website_log_meal");
  assert.deepEqual(calls[0].args.items.map((item) => item.name), ["milk", "chicken", "brown rice", "green beans", "orange slices"]);
  assert.match(say, /^Registrado\. Este almuerzo cuenta y paga \$\d+\.\d{2} por 6 niños\./);
  assert.equal(page.getDayState().mealsToday.length, 1);
});

test("the month, the claim and a child's name are answered in Spanish", () => {
  const page = new TallyPage({ storage: memory(), now: NOON });
  page.loadSampleMonth();
  const month = turn(FRONT, "¿Cuánto llevo este mes?", pageTools(page));
  assert.equal(month.calls[0].name, "website_get_month_claim");
  assert.ok(month.say.startsWith(`Diciembre de 2026, hasta ahora: $${page.getMonthClaim({ month: "2026-12" }).total.toFixed(2)}`), month.say.slice(0, 120));
  assert.deepEqual(drawn(month.say).part.columns, ["Comida", "Cantidad", "Tarifa", "Monto"]);
  const which = turn(FRONT, "leche, pollo, arroz integral y ejotes", () => assert.fail("the meal is asked first"));
  assert.deepEqual(drawn(which.say).part.options.map((option) => option.title), ["Desayuno", "Almuerzo", "Cena", "Merienda"]);

  const filed = turn(FRONT, "Presente el reclamo del mes pasado", () => "Wren Hill Food Program received the November 2026 claim for $720.06. Your reference is WH-1A2B3C. It is on file.");
  assert.equal(filed.calls[0].name, "claim_clerk");
  assert.match(filed.say, /^Wren Hill Food Program recibió su reclamo de noviembre de 2026 por \$720\.06\. Su referencia es WH-1A2B3C\./);

  const child = turn(FRONT, "¿Qué niño es alérgico a los cacahuates?", () => assert.fail("no tool may be asked about a child"));
  assert.deepEqual(child.calls, []);
  assert.match(child.say, /^Eso no lo puedo ver\./);
});

test("another site is asked in English, and its answer comes back in Spanish or as it was written", () => {
  const heard = turn(FRONT, "¿Mi patrocinador pagaría un almuerzo de leche, pollo, arroz, ejotes y jugo de manzana?", () => "Wren Hill Food Program would not pay for this lunch. Serve a whole fruit.");
  assert.equal(heard.calls[0].name, "sponsor_desk");
  assert.match(heard.calls[0].args.request, /^[\x20-\x7e]+$/, "the request is plain English");
  for (const food of ["milk", "chicken", "rice", "green beans", "apple juice"]) assert.ok(heard.calls[0].args.request.includes(food), heard.calls[0].args.request);
  assert.equal(heard.say, "Wren Hill Food Program no pagaría este almuerzo. Lo explicó en inglés: “Serve a whole fruit.”");

  const both = turn(FRONT, "Discuta los dos lados: un almuerzo de leche, pollo, arroz integral, ejotes y jugo de manzana", (name) =>
    name === "plate_advocate" ? "Paid: every part is there, so it pays $19.86 for 6 children." : "Not paid: Wren Hill would not pay for this lunch. Add a fruit.");
  assert.deepEqual(both.calls.map((call) => call.name), ["plate_advocate", "plate_sceptic"]);
  assert.match(both.say, /paga \$19\.86 por 6 niños[\s\S]*\*\*Conclusión:\*\* Cambie el plato primero/);
});

// The other two sites' own pages use the same script -----------------------------------------

test("on the sponsor's own page, a plate goes to the sponsor's own pre-check", () => {
  const own = tools("website_get_claim_policy", "website_precheck_meal", "render_cruse", "rulebook_clerk");
  const call = ask(own, "Would you pay for a lunch of milk, chicken, rice, peas and apple juice?").call;
  assert.equal(call.name, "website_precheck_meal");
  assert.deepEqual(call.args.items.map((i) => i.component), ["milk", "meat_alt", "grain", "vegetable", "juice"]);
});

test("on the rulebook's own page, a plate is checked and a count is priced", () => {
  const desk = [...RULEBOOK, ...tools("mcp_check_components")];
  assert.deepEqual(ask(desk, "Does a snack of apple juice and milk count?").call, {
    name: "mcp_check_components",
    args: { mealType: "snack", items: [{ name: "apple juice", component: "juice" }, { name: "milk", component: "milk" }] },
  });
  assert.deepEqual(ask(desk, "What does a tier 2 home get for 40 lunches?").call, { name: "mcp_payment_rate", args: { mealType: "lunch", tier: "tier_2", count: 40 } });
  assert.equal(ask(desk, "What does a lunch need, and what milk do I serve a two-year-old?").call.name, "mcp_meal_pattern");
});
