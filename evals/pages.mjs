// Uses the three pages the way a visitor would, in a real browser, and checks what they show.
//
//   node evals/pages.mjs [--shots <folder>]      the sites on this machine must be running
//   node evals/pages.mjs --only tally            one part: tally, demo, key, sponsor, desk or phone
//   node evals/pages.mjs --tally https://<a> --sponsor https://<b> --desk https://<c>
//
// No key is used: the demo script in the page answers the chat. The key part opens Tally Plate with
// a made-up key, and answers Otari's address inside this test, so nothing goes to Otari.
import assert from "node:assert/strict";

import { DemoModel } from "../shared/demo_model.mjs";
import { Browser, Checks, argument, sleep } from "./browser.mjs";

const TALLY = argument("tally", "http://127.0.0.1:8083");
const SPONSOR = argument("sponsor", "http://localhost:8084");
const DESK = argument("desk", "http://[::1]:8085");
const only = argument("only");

const OVERFLOW = `[...document.querySelectorAll("body *")].filter((n) => { const b = n.getBoundingClientRect(); if (!b.width || b.right <= innerWidth + 1) return false; for (let p = n.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return false; return true; }).slice(0, 4).map((n) => n.tagName + "." + n.className + "#" + n.id)`;
const browser = await Browser.launch({ limit: only === "demo" ? 160 : 80, shots: argument("shots") });
const checks = new Checks();
const check = (what, run) => checks.run(what, run);

async function tallyChecks() {
  const tab = await browser.open(`${TALLY}/`);
  await tab.until(`!!document.querySelector("#ns-input") && /Demo mode/.test(document.querySelector("#assistant-status").textContent)`, "Tally's assistant");
  await check("The first screen says what is missing, and one tap on the fruit pays the lunch.", async () => {
    assert.match(await tab.text("#hero-verdict"), /still needs fruit/);
    await tab.shot("tally-hero");
    await tab.run(`[...document.querySelectorAll("#quick-plate .chip")].find((c) => c.textContent === "Orange slices").click()`);
    assert.match(await tab.text("#hero-verdict"), /pays \$19\.86/);
    // The federal rules are the minimum, so a paid plate leads to the sponsor's agent.
    assert.match(await tab.text("#hero-ask"), /Will your sponsor pay\? Ask its agent/);
    assert.equal(await tab.run(`document.querySelectorAll("#hero-tally .stroke.on").length + (document.querySelector("#hero-tally .strike.on") ? 1 : 0)`), 6);
    await tab.shot("tally-hero-paid");
  });
  await check("A first visit starts with sample meals and a claim ready to file.", async () => {
    assert.match(await tab.text("#file-status"), /\$\d+\.\d{2}, ready to file/);
    // The claim's due date, ready for her calendar, says whose rule set it.
    assert.match(await tab.text("#claim-calendar-note"), /^Due \w+ \d+, \d{4} for \w+ \d{4}, by Wren Hill's rule/);
    const [days, meals] = await tab.run(`[document.querySelectorAll("#month-days .day").length, document.querySelectorAll("#month-days i").length]`);
    assert.ok(days >= 28 && meals > 0, `The month's chart has ${days} days and ${meals} meals.`);
    // Before any question the list of agents is whole and none is marked.
    assert.deepEqual(await tab.run(`[document.querySelectorAll("#roster li").length, document.querySelectorAll("#roster li.on").length]`), [7, 0]);
    assert.match(await tab.text("#roster-line"), /^Eight agents on three sites\./);
  });
  await check("Checking a plate by hand names the allergy and the amount.", async () => {
    const strokes = `document.querySelectorAll("#plate-tally .on").length`;
    await tab.run(`for (const v of ["milk", "chicken", "brown rice", "peas"]) document.querySelector('#food-choices input[value="' + v + '"]').click()`);
    assert.equal(await tab.run(strokes), 4);
    await tab.click('#food-choices input[value="banana"]');
    assert.match(await tab.text("#verdict"), /Allergy: Nia[\s\S]*would be paid: \$19\.86/);
    // The answer names the paragraph of the federal rule and the date the rule data was read.
    assert.match(await tab.text("#verdict"), /Source: 7 CFR 226\.20\(c\)\(2\), as in force December 22, 2026\. Rule data version 2026-12\./);
    assert.equal(await tab.run(strokes), 6);
    await tab.see("#plate");
    await tab.shot("tally-plate");
  });
  await check("A real tray fills the plate, and one with no milk says to add it.", async () => {
    await tab.click('[data-tray="usda"]');
    assert.match(await tab.text("#verdict"), /would be paid: \$19\.86/);
    await tab.click('[data-tray="finland"]');
    assert.match(await tab.text("#verdict"), /Add milk/);
  });
  await check("A photo goes to the assistant, and its answer says who read it.", async () => {
    await tab.click('#why [data-photo="finland"]');
    const said = await tab.until(`(() => { const last = [...document.querySelectorAll(".ns-msg.bot")].at(-1).textContent; return /sample photos/.test(last) ? last : ""; })()`, "the answer about the photo");
    assert.match(said, /Add milk/);
    assert.match(said, /a person wrote down its foods/);
    assert.equal(await tab.run(`document.querySelectorAll(".ns-msg img.ns-photo").length`), 1);
    assert.match(await tab.text("#receipt"), /No partner site was contacted/);
    await tab.shot("tally-photo");
    await tab.click("#ns-newchat");
  });
  await check("A visitor's own CSV is read in the page, and a bad one gets a plain reason.", async () => {
    const give = (text) => tab.run(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(text)}], "menu.csv", { type: "text/csv" })); const i = document.querySelector("#menu-file"); i.files = d.files; i.dispatchEvent(new Event("change")); })()`);
    await give("date,child,meal,foods\n2026-12-01,Zoe,snack,crackers; milk\n2026-12-01,Zoe,lunch,milk; chicken; rice; peas\n");
    await tab.until(`/1 of 2 meals count/.test(document.querySelector("#menu-summary").textContent)`, "the visitor's menu");
    assert.ok(!(await tab.text("#menu")).includes("Zoe"));
    await give("meal,foods\nlunch,mystery stew\n");
    await tab.until(`/not in the food list/.test(document.querySelector("#menu-summary").textContent)`, "the reason");
    await tab.see("#menu");
    await tab.shot("tally-menu");
  });
  await check("One menu is judged by today's rules and by each year of USDA's proposal, and a comment is drafted from it.", async () => {
    await tab.click("#presets .preset");
    const pays = await tab.run(`[...document.querySelectorAll("#judge .judge-pays")].map((n) => n.textContent)`);
    assert.deepEqual([pays.length, pays[0], pays[2]], [4, "$141.18", "$88.98"]);
    await tab.click("#judge .judge-by:nth-child(3)");
    assert.match(await tab.text("#menu-summary"), /88\.98/);
    // The page glides to the draft. Chrome adds what is left of a glide to any jump made meanwhile, and on
    // a busy machine a glide can stall for a second, so here the page goes straight there.
    await tab.run(`document.documentElement.style.scrollBehavior = "auto"`);
    await tab.click("#draft-comment");
    await tab.run(`document.documentElement.style.scrollBehavior = ""`);
    const draft = await tab.run(`document.querySelector("#comment-text").value`);
    assert.match(draft, /FNA-2026-0859/);
    assert.match(draft, /breakfast/);
    await tab.shot("tally-proposal");
    await tab.click("#judge .judge-by");
  });
  await check("An (i) note opens on a tap, stays inside the window, and closes on Escape.", async () => {
    await tab.see("#month");
    await tab.run(`document.querySelector("#month .tip button").click()`);
    await sleep(250);
    const box = await tab.run(`(() => { const b = document.querySelector("#month .tip.open .tip-text").getBoundingClientRect(); return [b.left, b.right, innerWidth, b.top]; })()`);
    assert.ok(box[0] >= 0 && box[1] <= box[2] && box[3] >= 0, box.join());
    await tab.shot("tally-tip");
    await tab.run(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
    assert.equal(await tab.run(`!!document.querySelector(".tip.open")`), false);
  });
  await check("Asked for both sides, two agents disagree on shop-bought nuggets, and the conclusion takes the stricter answer.", async () => {
    await tab.run(`document.querySelector('.prompts [data-ask^="Argue both sides"]').click()`);
    await tab.until(`!!document.querySelector('.ns-consent-actions button[data-d="allow"]')`, "the card");
    assert.match(await tab.run(`[...document.querySelectorAll(".ns-consent")].at(-1).innerText`), /Wren Hill Food Program/);
    await tab.shot("tally-consent");
    await tab.click('.ns-consent-actions button[data-d="allow"]');
    const said = await tab.until(`(() => { const t = document.querySelector("#ns-msgs").innerText; return /Conclusion/.test(t) ? t : ""; })()`, "the conclusion", 75000);
    assert.match(said, /every part the federal meal pattern asks for/i);
    assert.match(said, /would not pay for this lunch/);
    assert.match(said, /Change the plate first/);
    await tab.shot("tally-debate");
  });
  await check("The receipt says who worked, what code decided, and what the visitor agreed to.", async () => {
    const receipt = await tab.until(`(() => { const t = document.querySelector("#receipt").innerText; return /steps/.test(t) ? t : ""; })()`, "the receipt");
    assert.match(receipt, /Plate advocate/);
    assert.match(receipt, /from Wren Hill Food Program/);
    assert.match(receipt, /Yes/);
  });
  await check("The list of agents marks the ones that worked, and the bar and the claim panel lead to the sponsor's side.", async () => {
    const marked = await tab.until(`(() => { const on = [...document.querySelectorAll("#roster li.on")].map((row) => row.dataset.agent); return on.includes("sponsor_assistant") ? on.join(" ") : ""; })()`, "the marked agents");
    assert.equal(marked, "tally_assistant plate_advocate plate_sceptic sponsor_assistant");
    const line = await tab.text("#roster-line");
    assert.match(line, /^Worked on your last question: Tally assistant, /);
    for (const name of ["Plate advocate", "Plate sceptic", "Sponsor's assistant"]) assert.ok(line.includes(name), `${name} is in: ${line}`);
    const [label, shown, desk] = await tab.run(`[document.querySelector(".sites-label").textContent, getComputedStyle(document.querySelector(".sites-label")).display !== "none", document.querySelector("#file [data-sponsor-at]").href]`);
    assert.equal(label, "View as");
    assert.ok(shown, "The label of the switch shows on a wide screen.");
    assert.match(desk, /#received$/);
  });
  await check("The run's log names every tool, agent and site.", async () => {
    const rows = await tab.run(`[...document.querySelectorAll("#ns-log .ns-line")].map((row) => row.textContent)`);
    assert.ok(rows.some((row) => /^TOOLwebsite_check_meal/.test(row)), rows.filter((row) => /^TOOL/.test(row)).join(" / "));
    assert.ok(rows.some((row) => /^VISITOR ANSWERWren Hill Food Program/.test(row)), rows.filter((row) => /^VISITOR/.test(row)).join(" / "));
    assert.deepEqual(rows.filter((row) => /^(TOOL|AGENT|AGENT RESULT|REMOTE CALL)\s*(·|$)/.test(row)), []);
  });
  await check("When a food is missing its part, the assistant draws the choice instead of asking in words.", async () => {
    await tab.ask("Will milk, crackers and apple slices be paid?");
    await tab.until(`document.querySelectorAll("#agent-app .ns-w-choice").length >= 2`, "the drawn choice");
    await tab.shot("tally-choice");
  });
  await check("A lunch asked about in Spanish gets the same check and the same amount, in Spanish.", async () => {
    await tab.click('.prompts [data-ask][lang="es"]');
    const said = await tab.until(`(() => { const t = document.querySelector("#ns-msgs").innerText; return /Lo decidió el código/.test(t) ? t : ""; })()`, "the answer in Spanish");
    assert.match(said, /Todavía no\. Agregue rodajas de manzana y este almuerzo califica\.[\s\S]*\$19\.86 por 6 niños/);
    await tab.shot("tally-spanish");
  });
  await check("Ten attacks run against the page's own code, and all ten are stopped.", async () => {
    await tab.click("#break-all");
    await tab.until(`/^10 of 10 stopped/.test(document.querySelector("#break-score").textContent)`, "the score", 30000);
    assert.equal(await tab.run(`document.querySelectorAll("#break-gates i.on").length`), 10);
    await tab.see("#break");
    await tab.shot("tally-break");
  });
  await check("Pressed the moment the page opens, the button still runs all ten: the attack on the assistant waits for it.", async () => {
    const early = await browser.open(`${TALLY}/`, 1280, 900);
    await early.until(`document.querySelectorAll("#attacks .attack").length === 10`, "the list of attacks");
    await early.click("#break-all");
    await early.until(`/^10 of 10 stopped/.test(document.querySelector("#break-score").textContent)`, "the score", 30000);
  });
  await check("The page's own count shows what the sponsor's site was asked for, and finds no name in it.", async () => {
    const heard = await tab.run(`[...document.querySelectorAll("#ledger-rows .on")].map((row) => row.textContent).join(" | ")`);
    assert.match(heard, /Wren Hill Food Program.*Asked/);
    assert.equal(await tab.run(`document.querySelectorAll("#ledger-rows li").length`), 4, "The sponsor, the rulebook, the index and the model provider are all listed.");
    assert.equal(await tab.text("#ledger-count"), "0");
    // Who may pass a sealed item on, read from the published network: the claim clerk, and no other.
    const sealed = await tab.until(`(() => { const rows = [...document.querySelectorAll("#sealed-rows li")].map((row) => (row.classList.contains("on") ? "may: " : "none: ") + row.textContent); return rows.length ? rows.join(" | ") : ""; })()`, "the sealed list");
    assert.match(sealed, /^none: Tally assistantto your sponsor and Meal Pattern DeskPasses on nothing sealed\. \| may: Claim clerkto your sponsorMay pass on the claim, with its month, counts and total\. No model reads it\. \| none: Plate scepticto your sponsorPasses on nothing sealed\.$/);
    await tab.see("#ledger");
    await tab.shot("tally-ledger");
  });
  await check("Dark mode is remembered after a reload.", async () => {
    await tab.click(".theme-switch");
    await tab.run("location.reload()");
    await sleep(600);
    await tab.until(`document.documentElement.dataset.theme === "dark" && !!document.querySelector("#quick-plate .chip")`, "the dark page");
    await tab.shot("tally-dark");
    await tab.see("#how");
    await tab.shot("tally-dark-how");
    await tab.until(`!!document.querySelector("#ns-input")`, "the assistant in dark mode");
    await tab.see("#assistant");
    await tab.shot("tally-dark-chat");
    await tab.click(".theme-switch");
  });
  await check("The guided tour moves one step at a time.", async () => {
    await tab.run("scrollTo(0, 0)");
    await tab.click("#start-tour");
    const first = await tab.text("#tour-title");
    await tab.click("#tour-next");
    assert.notEqual(await tab.text("#tour-title"), first);
    await tab.shot("tally-tour");
    // The next step asks another site, so the tour waits for the visitor's answer on the card.
    await tab.click("#tour-next");
    await tab.until(`document.querySelector("#tour-next").textContent === "Answer the card first"`, "the tour to wait for the card");
    assert.equal(await tab.run(`document.querySelector("#tour-next").disabled`), true);
    await tab.click('#ns-msgs .ns-consent-actions button[data-d="decline"]');
    await tab.until(`!document.querySelector("#tour-next").disabled`, "the tour to go on");
    await tab.click("#tour-end");
    assert.equal(await tab.run(`document.querySelector("#tour").hidden`), true);
  });
}

/** The demo plays itself, on a page of its own. */
async function demoChecks() {
  const tab = await browser.open(`${TALLY}/#demo`);
  const title = () => tab.text("#tour-title");
  await tab.until(`!!document.querySelector("#ns-input") && !document.querySelector("#tour").hidden`, "the demo");
  await check("The demo plays by itself, and Pause holds it.", async () => {
    await tab.until(`document.querySelector("#tour-count").textContent === "2 of 8"`, "the second step", 15000);
    assert.match(await tab.text("#hero-verdict"), /pays \$19\.86/);
    await tab.shot("demo-paid");
    await tab.click("#tour-pause");
    const held = await title();
    await sleep(9000);
    assert.equal(await title(), held);
    assert.equal(await tab.text("#tour-pause"), "Play");
    await tab.click("#tour-pause");
    await tab.until(`document.querySelector("#tour-count").textContent === "3 of 8"`, "the proposal", 15000);
    await sleep(900);
    await tab.shot("demo-menu");
    await tab.click("#tour-next");
  });
  await check("It runs all ten attacks, then waits at the consent card for the visitor's own answer.", async () => {
    await tab.until(`/^10 of 10 stopped/.test(document.querySelector("#break-score").textContent)`, "the attacks", 30000);
    await tab.until(`document.querySelector("#tour-next").textContent === "Answer the card first"`, "the card", 30000);
    await sleep(9000);
    assert.equal(await tab.text("#tour-count"), "5 of 8");
    assert.equal(await tab.run(`!!document.querySelector("#ns-msgs .ns-consent-actions")`), true, "Nobody answered the card.");
    const [top, bottom, height] = await tab.run(`(() => { const b = document.querySelector("#ns-msgs .ns-consent-actions").getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; })()`);
    assert.ok(top >= 0 && bottom <= height, `The card's buttons are at ${top} to ${bottom} of ${height}.`);
    await tab.shot("demo-card");
  });
  await check("After the yes, it shows what left the page and stops for the visitor to file the claim.", async () => {
    await tab.click('#ns-msgs .ns-consent-actions button[data-d="allow"]');
    await tab.until(`/The conclusion is in the chat/.test(document.querySelector("#tour-text").textContent)`, "the conclusion", 45000);
    await tab.shot("demo-argue");
    await tab.until(`document.querySelector("#tour-count").textContent === "7 of 8"`, "the last step", 30000);
    await sleep(900);
    await tab.shot("demo-file");
    assert.equal(await tab.text("#tour-next"), "File last month’s claim");
    assert.equal(await tab.run(`document.querySelector("#tour-pause").hidden`), true);
    await tab.click("#tour-end");
  });
}

async function deskChecks() {
  const tab = await browser.open(`${DESK}/`);
  await tab.until(`document.querySelectorAll("#tool-rows tr").length >= 7 && /Demo mode/.test(document.querySelector("#assistant-status").textContent)`, "the Desk");
  await tab.shot("desk-hero");
  await check("The answer comes from the site's own MCP tools, and the rules it used light up on the page.", async () => {
    await tab.click('.prompts [data-ask^="What does a lunch need"]');
    await tab.until(`!!document.querySelector("#receipt dl") && document.querySelectorAll(".used").length === 2`, "the lit rules");
    assert.deepEqual(await tab.run(`[...document.querySelectorAll(".used")].map((n) => n.id).sort()`), ["milk-1-2", "rule-lunch"]);
    assert.match(await tab.text("#receipt"), /Rules it used/);
    await tab.shot("desk-chat");
  });
  await check("A live MCP call is drawn as an AI app draws it, and a tap inside the drawing checks again and tells the chat.", async () => {
    await tab.see("#agents .work");
    await tab.until(`/check_components tool answered/.test(document.querySelector("#try-status").textContent) && document.querySelector(".app-view").style.height !== ""`, "the drawn answer");
    await sleep(900);
    await tab.shot("desk-view");
    await tab.press(".app-view", 80, -72);
    const said = await tab.until(`(() => { const t = document.querySelector("#scene-said").textContent; return /The view told the chat/.test(t) ? t : ""; })()`, "the view's words");
    assert.match(said, /orange slices.*would be paid/);
    await tab.set("#try-call", 8);
    await tab.until(`/mealType must be one of/.test(document.querySelector("#scene-view").textContent)`, "the refusal");
  });
  await check("Taking the milk off the school lunch takes its pay away, and putting it back returns it.", async () => {
    const pays = () => tab.text(".tray-amount");
    assert.equal(await pays(), "$3.31");
    await tab.click('#tray button[data-part="milk"]');
    assert.equal(await pays(), "$0.00");
    assert.match(await tab.text(".tray-says"), /Put the milk back/);
    await tab.see("#tray");
    await tab.shot("desk-tray");
    await tab.click('#tray button[data-part="milk"]');
    assert.equal(await pays(), "$3.31");
  });
  await check("A month is worked out from the rates, and each step of USDA's proposal is on the page.", async () => {
    for (const [name, value] of [["children", 6], ["days", 20], ["meal", "lunch"], ["tier", "tier_1"]]) await tab.set(`#pay-${name}`, value);
    assert.equal(await tab.text("#pay-answer"), "$397.20");
    await tab.see("#rates");
    await tab.shot("desk-rates");
    assert.equal(await tab.run(`document.querySelectorAll("#stages .stage").length`), 3);
    assert.match(await tab.text("#stage-proposed_2028"), /meat or meat alternate at every breakfast/);
  });
  await check("The lines that connect other apps carry this server's own address.", async () => {
    for (const app of ["claude", "vscode", "neuro", "other"]) {
      await tab.click(`#tab-${app}`);
      assert.ok((await tab.text(`#code-${app}`)).includes(`${DESK}/mcp`), app);
    }
  });
  await check("One click makes an API key, and a live request with it finds the short lunch.", async () => {
    await tab.click("#make-key");
    await tab.until(`/^mpd_/.test(document.querySelector("#key-text").textContent)`, "a key");
    await tab.click("#api-run");
    await tab.until(`/"couldAdd": 19.86/.test(document.querySelector("#api-answer").textContent)`, "the answer");
    assert.match(await tab.text("#api-status"), /Status 200 in \d+ ms, 59 requests left/);
    await tab.see("#api");
    await tab.shot("desk-api");
  });
  await check("The status shows this instance's own numbers.", async () => {
    await tab.until(`/Working/.test(document.querySelector("#figures").innerText)`, "the numbers");
    await tab.see("#status");
    await tab.shot("desk-status");
  });
  await check("A snack of juice and milk is one part, not two, and the assistant says so.", async () => {
    await tab.click('.prompts [data-ask*="juice and milk"]');
    await tab.until(`/Not yet/.test(document.querySelector("#ns-msgs").innerText)`, "the answer");
  });
}

async function sponsorChecks() {
  const tab = await browser.open(`${SPONSOR}/`);
  await tab.until(`!!document.querySelector("#ns-input") && /Demo mode/.test(document.querySelector("#assistant-status").textContent)`, "the sponsor's assistant");
  await tab.shot("sponsor-hero");
  await check("The first screen says which claim is open and when it is due.", async () => {
    assert.match(await tab.text("#open-month"), /The claim for \w+ \d{4} is open\. Send it by \w+ \d+, (?:today is|one day|\d+ days)/);
  });
  await check("Before a claim arrives, the desk shows one labelled sample, and what is checked.", async () => {
    const desk = await tab.text("#received-rows");
    assert.match(desk, /Sample claim for/);
    assert.match(desk, /held the same numbers/);
    assert.equal(await tab.run(`document.querySelectorAll("#received-rows [data-reference]").length`), 0);
    await tab.see("#received");
    await tab.shot("sponsor-desk");
  });
  await check("A number changed in the request is refused by the check that guards the claim window.", async () => {
    const verdict = async (change) => {
      await tab.click(`[data-change="${change}"]`);
      return tab.text("#copy-verdict");
    };
    assert.match(await verdict("count"), /amount does not match the counts/);
    assert.match(await verdict("sum"), /does not match the claim your page sent privately: lunches/);
    assert.equal(await tab.run(`document.querySelectorAll("#copy-request .differs").length`), 2);
    await tab.see("#two-copies");
    await tab.shot("sponsor-two-copies");
    assert.match(await verdict("month"), /is not over yet/);
    await tab.set("#copy-lunches", "");
    await tab.set("#copy-month", await tab.run(`document.querySelector("#copy-month").options[0].value`));
    assert.match(await tab.text("#copy-verdict"), /lunches must be a whole number/);
    assert.match(await verdict("back"), /Both copies agree/);
  });
  await check("One lunch gets two answers: nuggets pass the federal rules, and this sponsor asks for the label.", async () => {
    const paid = () => tab.run(`["#answer-federal", "#answer-ours"].map((id) => !!document.querySelector(id + " .strike.on"))`);
    assert.deepEqual(await paid(), [true, false]);
    await tab.click('[data-pick="1"]');
    assert.deepEqual(await paid(), [true, true]);
    await tab.click('[data-pick="none"]');
    assert.deepEqual(await paid(), [false, false]);
    await tab.click('[data-pick="0"]');
  });
  await check("The sponsor's assistant answers with no key, under its own rule.", async () => {
    await tab.run(`document.querySelector('.prompts [data-ask*="chicken nuggets"]').click()`);
    await tab.until(`/would not pay for this lunch/.test(document.querySelector("#ns-msgs").innerText)`, "the refusal");
    await tab.shot("sponsor-chat");
    await tab.see("#meal-rules");
    await tab.shot("sponsor-rules");
  });
  await check("Asked about a home's claim, the assistant keeps it private and says where to read it.", async () => {
    await tab.click('.prompts [data-ask^="What did another home"]');
    await tab.until(`/stay private/.test(document.querySelector("#ns-msgs").innerText)`, "the answer");
  });
}

/** A visitor with a key of their own: which requests carry it, and what the receipt says it cost. */
async function keyChecks() {
  const KEY = "otk_made-up-for-this-test";
  const LUNCH = "Lunch today is milk, chicken, brown rice, green beans and orange slices. Will it be paid?";
  const sent = [];
  let refusing = false;
  const tab = await browser.open("about:blank");
  await tab.answer("https://api.otari.ai/*", async ({ method, headers, postData }) => {
    if (method !== "POST") return { status: 204 };
    if (refusing) return { status: 502, type: "application/json", body: JSON.stringify({ detail: "All upstream providers failed" }) };
    sent.push({ headers, body: JSON.parse(postData) });
    // The page's own script, sent the way Otari streams an answer: the last chunk holds the price.
    const text = (await DemoModel.respond(postData).text()).replaceAll("tally-demo-script", "alibaba/qwen3.8-flash");
    const usage = { prompt_tokens: 1400, completion_tokens: 60, total_tokens: 1460, cost_usd: "0.000310", pricing_source: "defaults" };
    return { type: "text/event-stream", body: text.replace("data: [DONE]", `data: ${JSON.stringify({ choices: [], usage })}\n\ndata: [DONE]`) };
  });
  const settings = { "nsweb-byok-tab-key": KEY, "nsweb-byok-key": KEY, "nsweb-byok-model": "alibaba/qwen3.8-flash", "nsweb-byok-router": "https://api.otari.ai/api/v1" };
  await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `for (const [name, value] of Object.entries(${JSON.stringify(settings)})) sessionStorage.setItem(name, value);` });
  await tab.send("Page.navigate", { url: `${TALLY}/` });
  await tab.until(`!!document.querySelector("#ns-input") && /connected/.test(document.querySelector("#assistant-status").textContent)`, "the assistant, on the visitor's key");
  const receipt = `document.querySelector("#receipt").innerText`;
  await check("With a visitor's own Otari key, the receipt sets the price of an answer beside what the lunch is worth.", async () => {
    assert.equal(await tab.run(`document.querySelector("#month-usage").hidden`), true, "No answer has a price yet, so the month shows no usage line.");
    await tab.ask(LUNCH);
    await tab.until(`/It cost/.test(${receipt})`, "the price", 20000);
    const said = await tab.run(receipt);
    assert.match(said, /alibaba\/qwen3\.8-flash, through Mozilla Otari, on your key\./);
    const [, calls, price] = said.match(/(\d+) model calls? and [\d,]+ tokens\.\s+It cost \$(0\.\d{4})\.\s+The lunch is worth \$19\.86\./) ?? [];
    assert.equal(Number(price), Math.round(calls * 3.1) / 1e4, said);
    await tab.see("#agent-app");
    await tab.shot("tally-price");
  });
  await check("A second answer adds to the price of the visit.", async () => {
    const before = sent.length;
    await tab.ask("What is this month's claim so far?");
    await tab.until(`/so far this visit/.test(${receipt})`, "the visit's price", 20000);
    assert.ok(sent.length > before);
    assert.match(await tab.run(receipt), new RegExp(`and \\$${(Math.round(sent.length * 3.1) / 1e4).toFixed(4)} so far this visit`));
  });
  await check("The month's panel adds up what the priced answers cost.", async () => {
    assert.equal(await tab.text("#month-usage"), `The assistant, on your own key this month: 2 answers for $${(Math.round(sent.length * 3.1) / 1e4).toFixed(4)}, at your provider's prices.`);
  });
  await check("Each request to Otari asks for the usage, and no child's name is in any of them.", async () => {
    assert.ok(sent.length >= 3);
    for (const { headers, body } of sent) {
      assert.equal(headers.Authorization ?? headers.authorization, `Bearer ${KEY}`);
      assert.deepEqual(body.stream_options, { include_usage: true });
      assert.ok(!/\b(Nia|Mateo|Leo|Sam|Ava|Ruby)\b|NC-0417/.test(JSON.stringify(body)), "a name or the provider's number");
    }
  });
  await check("When the visitor's model cannot take a photo, the receipt names one that can, and its link opens the setting.", async () => {
    refusing = true;
    await tab.run(`document.querySelector('[data-photo="finland"]').click()`);
    await tab.until(`/To read this photo[\\s\\S]*Choose google\\/gemini-2\\.5-flash as your model/.test(${receipt})`, "the advice", 30000);
    await tab.shot("tally-photo-advice");
    await tab.run(`document.querySelector("#own-key").open = false`);
    await tab.run(`document.querySelector('#receipt a[href="#photo-note"]').click()`);
    await tab.until(`document.querySelector("#own-key").open`, "the setting to open");
    // The refusals above are this check's own doing.
    browser.errors.splice(0, browser.errors.length, ...browser.errors.filter((line) => !/502.*api\.otari\.ai/.test(line)));
  });
}

async function phoneChecks() {
  for (const [name, url] of [["tally", TALLY], ["sponsor", SPONSOR], ["desk", DESK]]) {
    const tab = await browser.open(`${url}/`, 390, 844);
    await tab.until(`document.readyState === "complete" && !!document.querySelector("#ns-input")`, `${name} on a phone`);
    await tab.shot(`${name}-phone`);
    await check(`On a phone, a tablet and a small laptop, nothing on the ${name} page runs past the screen.`, async () => {
      for (const width of [390, 320, 768, 1024]) {
        await tab.size(width, 844);
        await sleep(250);
        assert.deepEqual(await tab.run(OVERFLOW), [], `at ${width}`);
        assert.ok((await tab.run("document.documentElement.scrollWidth")) <= width, `at ${width}`);
      }
    });
  }
}

try {
  const parts = { tally: tallyChecks, demo: demoChecks, key: keyChecks, desk: deskChecks, sponsor: sponsorChecks, phone: phoneChecks };
  const chosen = Object.entries(parts).filter(([name]) => !only || name === only);
  await Promise.all(chosen.map(([name, run]) => run().catch((error) => checks.fail(`The ${name} checks ran to the end.`, error))));
  await check("No page raised an error or asked for a missing file.", async () => assert.deepEqual([...new Set(browser.errors)], []));
} finally {
  await browser.close();
}
process.exit(checks.report());
