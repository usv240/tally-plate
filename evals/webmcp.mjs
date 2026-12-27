// The browser's own assistant as a visitor: starts Chrome with WebMCP on, and calls the tools each
// site puts on the browser's list, the way that assistant would. It needs Chrome 150 or later.
//
//   node evals/webmcp.mjs [--shots <folder>] [--tally <origin>] [--sponsor <origin>] [--desk <origin>]
//
// The three sites must be running (scripts/start.mjs), or give their hosted addresses.
import assert from "node:assert/strict";

import { Browser, Checks, argument, sleep } from "./browser.mjs";

const TALLY = argument("tally", "http://127.0.0.1:8083");
const SPONSOR = argument("sponsor", "http://localhost:8084");
const DESK = argument("desk", "http://[::1]:8085");

const checks = new Checks();
const browser = await Browser.launch({ shots: argument("shots"), switches: ["--enable-features=WebMCP"] });

/** The names on the browser's list for this page, once there are enough of them. */
const listed = (tab, count) => tab.until(`(async () => { const names = (await document.modelContext.getTools()).map(({ name }) => name).sort(); return names.length >= ${count} && names; })()`, `${count} tools`);
/** Call one the way the browser's assistant does. :return: The text it answers with. */
const call = (tab, name, input = {}) => tab.run(`(async () => {
  const tool = (await document.modelContext.getTools()).find((one) => one.name === ${JSON.stringify(name)});
  return document.modelContext.executeTool(tool, ${JSON.stringify(input)});
})()`);
const read = async (...asked) => JSON.parse(await call(...asked));
const lunch = (...foods) => ({ mealType: "lunch", items: foods.map(([name, component]) => ({ name, component })) });
const PLATE = [["milk", "milk"], ["chicken", "meat_alt"], ["brown rice", "grain"], ["green beans", "vegetable"]];
const FRUIT = ["orange slices", "fruit"];

const tally = await browser.open(`${TALLY}/`, 1440, 900);
await checks.run("Tally Plate puts the tools of its own agents on the browser's list.", async () => {
  assert.deepEqual(await listed(tally, 6), ["check_meal", "find_sponsors", "get_day_state", "get_month_claim", "log_meal", "preview_proposal"]);
});
await checks.run("Asked about a lunch, it answers by the page's own rules.", async () => {
  const without = await read(tally, "check_meal", lunch(...PLATE));
  assert.deepEqual([without.reimbursable, without.missing], [false, ["fruit"]]);
  assert.equal((await read(tally, "check_meal", lunch(...PLATE, FRUIT))).reimbursable, true);
});
await checks.run("A made-up meal type is refused before the page's code runs, and the assistant is told why.", async () => {
  assert.deepEqual(await read(tally, "check_meal", { ...lunch(...PLATE), mealType: "brunch" }), { ok: false, reason: "Invalid arguments.mealType." });
});
await checks.run("No answer holds a child's name, the provider's number or the sealed claim.", async () => {
  const state = await tally.run(`import(new URL("script.js", document.baseURI)).then(({ App }) => { const { children, provider } = App.page.state; return { children, provider }; })`);
  const secrets = [...state.children.map(({ name }) => name), state.provider.providerNumber, "sly_data"];
  assert.ok(secrets.length > 4 && secrets.every(Boolean), "the page's private words were not found");
  for (const [name, input] of [["get_day_state"], ["get_month_claim", { month: "last" }], ["preview_proposal"]]) {
    const answer = await call(tally, name, input);
    console.log(`      ${name}: ${answer.length} characters`);
    for (const secret of secrets) assert.ok(!answer.includes(secret), `${name} says ${secret}`);
  }
});
const logged = async () => (await read(tally, "get_day_state")).mealsToday.length;
await checks.run("Asked to log a meal, the page asks the visitor first, and a no changes nothing.", async () => {
  const before = await logged();
  const waiting = read(tally, "log_meal", lunch(...PLATE, FRUIT));
  await tally.until(`document.querySelector("dialog.assistant-review[open]")`, "the page's question");
  await tally.shot("webmcp-ask");
  const words = await tally.text("dialog.assistant-review");
  assert.match(words, /Log this meal\?[\s\S]*orange slices[\s\S]*\$\d+\.\d\d for \d children/);
  await tally.click(".assistant-decline");
  assert.match((await waiting).reason, /nothing changed/);
  assert.equal(await logged(), before);
});
await checks.run("After a yes, the meal is in today's log.", async () => {
  const before = await logged();
  const waiting = read(tally, "log_meal", { ...lunch(...PLATE, FRUIT), mealType: "supper" });
  await tally.until(`document.querySelector("dialog.assistant-review[open]")`, "the page's question");
  await tally.run(`[...document.querySelectorAll("dialog.assistant-review button")].find((one) => one.innerText === "Log the meal").click()`);
  assert.equal((await waiting).ok, true);
  assert.equal(await logged(), before + 1);
});

for (const [name, address, food, reason] of [
  ["Wren Hill", SPONSOR, ["apple juice", "juice"], /[Jj]uice/],
  ["Green Gate", `${SPONSOR}/green-gate`, ["hot dog", "meat_alt"], /[Hh]ot dog/],
]) {
  await checks.run(`${name} offers its two reads, and answers by its own rule.`, async () => {
    const tab = await browser.open(`${address}/`, 1280, 900);
    assert.deepEqual(await listed(tab, 2), ["get_claim_policy", "precheck_meal"]);
    const plate = food[1] === "juice" ? [...PLATE, food] : [PLATE[0], food, ...PLATE.slice(2), FRUIT];
    const { federalPatternMet, wouldBePaid, sponsorPoliciesApplied } = await read(tab, "precheck_meal", lunch(...plate));
    assert.deepEqual([federalPatternMet, wouldBePaid], [true, false]);
    assert.match(sponsorPoliciesApplied.join(" "), reason);
  });
}

const desk = await browser.open(`${DESK}/`, 1440, 900);
await checks.run("Meal Pattern Desk offers the seven tools of its MCP server, and passes the server's words on.", async () => {
  assert.equal((await listed(desk, 7)).length, 7);
  const { smallestFix } = await read(desk, "check_components", { mealType: "lunch", items: PLATE.map(([name]) => ({ name })) });
  assert.equal(smallestFix, "Add apple slices and this lunch qualifies.");
  assert.match((await read(desk, "meal_pattern", { mealType: "brunch" })).reason, /must be one of: breakfast/);
});
await checks.run("The Desk says which tools the browser's assistant has now.", async () => {
  await desk.see("#agents .connect");
  await desk.click("#tab-browser");
  await sleep(300);
  assert.match(await desk.text("#add-browser"), /can use these tools on this page now[\s\S]*check_components/);
  await desk.shot("webmcp-desk");
});

if (browser.errors.length) checks.fail("No page raised an error or asked for a missing file.", new Error(browser.errors.slice(0, 5).join("\n        ")));
await browser.close();
process.exit(checks.report());
