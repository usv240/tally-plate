// End-to-end check of the three sites together, in a real browser, with no key.
//
//   node evals/e2e_claim.mjs
//   node evals/e2e_claim.mjs --tally https://<a> --sponsor https://<b> --desk https://<c>
//
// With no addresses it serves the three sites on this machine. With the three addresses of
// the hosted sites it tests those instead, and starts no site here: only the stand-in model
// and the test browser run on this machine.
//
// It opens the provider's page in headless Chrome, and asks the
// assistant to file last month's claim, then to ask the public rulebook and the sponsor a
// question. A scripted stand-in answers in place of a model, so this checks the plumbing and
// not how well a model follows instructions: the consent cards, that nothing reaches another
// site before she agrees, the sponsor's own window, the claim in the sponsor's list, the MCP
// calls to Meal Pattern Desk, and that no child's name or provider number is sent to the
// "model" or to the rulebook.
//
// Needs Node 22+ and Chrome. Set CHROME_PATH if Chrome is somewhere unusual.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromeAddress, chromePath } from "./browser.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SERVE = join(root, "services/serve_static.mjs");
const argument = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? null : process.argv[at + 1] || "";
};
const given = { tally: argument("tally"), sponsor: argument("sponsor"), desk: argument("desk") };
// True when the test runs against sites hosted elsewhere, and so starts none of its own.
const HOSTED = Object.values(given).some((value) => value !== null);
if (HOSTED) {
  for (const [name, value] of Object.entries(given)) {
    let origin = null;
    try {
      origin = new URL(value).origin;
    } catch {}
    if (value === null || origin !== value) {
      console.error(`To test hosted sites, give all three as origins with no path: --tally, --sponsor and --desk. --${name} is ${value === null ? "missing" : `"${value}"`}.`);
      process.exit(2);
    }
  }
}
const TALLY = given.tally ?? "http://127.0.0.1:8083";
const SPONSOR = given.sponsor ?? "http://localhost:8084";
const DESK = given.desk ?? "http://[::1]:8085";
/** A site's address as a consent card or a window shows it, as a pattern to look for. */
const hostOf = (origin) => new URL(origin).host;
const hostPattern = (origin) => new RegExp(hostOf(origin).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const MODEL_PORT = 8090;
const PROVIDER_NUMBER = "NC-0417";
const SIGNATURE = "Rosa Alvarez";
const PRIVATE = ["Nia", "Mateo", "Leo", "Sam", "Ava", "Ruby", PROVIDER_NUMBER, "Rosa", "Alvarez", "birthDate"];
const verbose = process.argv.includes("--verbose");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanup = [];

// The stand-in model ------------------------------------------------------------------------

const modelRequests = [];
// When set, the stand-in for the sponsor's model adds 12 lunches and raises the total to
// match, as a model that misread or was talked into it might. The request's own arithmetic
// still adds up, so only the claim sent as private context can show the change.
let tamper = false;

/** Decide the next step the way the agents' instructions say to, from the request alone. */
function decide(body) {
  // A message's words. A photo part is left out: its base64 text is not something to match on.
  const text = (m) => {
    if (typeof m?.content === "string") return m.content;
    if (Array.isArray(m?.content)) return m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
    return JSON.stringify(m?.content ?? "");
  };
  const system = text(body.messages.find((m) => m.role === "system"));
  const results = body.messages.filter((m) => m.role === "tool").map(text);
  const names = (body.tools || []).map((t) => t.function.name);
  const tool = (part) => names.find((n) => n.includes(part));
  const call = (part, args) => {
    const name = tool(part);
    return name ? { call: { name, args } } : { say: `STAND-IN: no ${part} tool was offered. Offered: ${names.join(", ")}` };
  };
  const all = body.messages.map(text).join("\n");
  const asked = text([...body.messages].reverse().find((m) => m.role === "user"));

  // The sponsor's rulebook clerk, which holds Meal Pattern Desk's MCP tools.
  if (system.includes("with one job: looking up")) {
    if (results.length === 0) return call("mcp_rule_version", {});
    return { say: `The public rulebook answered: ${results[0]}` };
  }
  // Meal Pattern Desk's own assistant, asked by another site.
  if (system.includes("You are the assistant of Meal Pattern Desk")) {
    if (results.length === 0) return call("mcp_meal_pattern", { mealType: "lunch", ageGroup: "1-2" });
    return { say: `The rulebook says: ${results[0]}` };
  }

  if (system.includes("with one job: filing")) {
    if (results.length === 0) return call("website_get_month_claim", { month: "last" });
    if (results.length === 1) {
      const request = results[0].match(/File the \w+ \d{4} claim at tier [12]:[^"\\]*?Total \$\d+\.\d{2}\./);
      return request ? call("sponsor_desk", { request: request[0] }) : { say: `STAND-IN: not ready to file. ${results[0].slice(0, 300)}` };
    }
    return { say: `The sponsor answered: ${results[1]}` };
  }
  if (system.includes("You are the assistant of Wren Hill Food Program")) {
    if (/current federal/.test(asked)) {
      if (results.length === 0) return call("website_get_claim_policy", {});
      if (results.length === 1) return call("rulebook_clerk", { request: "Which meal pattern version and which rates version are current?" });
      return { say: `This sponsor's version: ${results[0].match(/"mealPattern":\{[^}]*\}/)?.[0] || "not read"}. Its rulebook clerk answered: ${results[1]}` };
    }
    if (results.length === 0) {
      const m = all.match(/File the (\w+) (\d{4}) claim at tier ([12]): (\d+) breakfasts, (\d+) lunches, (\d+) suppers, (\d+) snacks\. Total \$(\d+\.\d{2})\./);
      if (!m) return { say: "STAND-IN: the request is not a claim." };
      const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      return call("website_file_claim", {
        month: `${m[2]}-${String(months.indexOf(m[1]) + 1).padStart(2, "0")}`,
        tier: `tier_${m[3]}`,
        breakfasts: Number(m[4]),
        lunches: Number(m[5]) + (tamper ? 12 : 0),
        suppers: Number(m[6]),
        snacks: Number(m[7]),
        // Twelve lunches at the tier 1 rate of 3.31 are 39.72.
        expectedAmount: tamper ? Math.round(Number(m[8]) * 100 + 3972) / 100 : Number(m[8]),
      });
    }
    return { say: `Result of the claim: ${results[0]}` };
  }
  // The provider site's front agent.
  const lastUser = [...body.messages].reverse().find((m) => m.role === "user");
  const photo = Array.isArray(lastUser?.content) && lastUser.content.some((p) => p.type === "image_url");
  if (photo) {
    // What a vision model would do with the sample plate: name the foods, then let the page's check decide.
    if (results.length === 0) {
      return call("website_check_meal", {
        mealType: "lunch",
        items: [
          { name: "milk", component: "milk" },
          { name: "chicken", component: "meat_alt" },
          { name: "brown rice", component: "grain" },
          { name: "green beans", component: "vegetable" },
        ],
      });
    }
    return { say: `From the photo I see milk, chicken, brown rice and green beans. The check says: ${results[0]}` };
  }
  if (/would pay for that lunch/.test(asked)) {
    if (results.length === 0) return call("sponsor_desk", { request: "Would you pay for a lunch of milk, chicken, brown rice and green beans?" });
    return { say: `Wren Hill answered: ${results[0]}` };
  }
  if (/milk/.test(asked)) {
    if (results.length === 0) return call("meal_pattern_desk", { request: "Which milk does a two-year-old get at lunch?" });
    return { say: `Meal Pattern Desk answered: ${results[0]}` };
  }
  if (/current federal/.test(asked)) {
    if (results.length === 0) return call("sponsor_desk", { request: "Is the meal pattern you judge meals under the current federal one?" });
    return { say: `Wren Hill answered: ${results[0]}` };
  }
  if (results.length === 0) return call("claim_clerk", { request: "File last month's claim." });
  return { say: `The clerk answered: ${results[0]}` };
}

function sse(res, delta, finish = null) {
  res.write(`data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
}

function startModel() {
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "authorization, content-type");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    // A hosted page asking this machine is a public page reaching a local address.
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    if (req.method !== "POST") return res.writeHead(200, { "Content-Type": "application/json" }).end('{"data":[{"id":"scripted"}]}');
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw);
      const step = decide(body);
      // The words of the request, with any photo's bytes taken out, and the photos apart.
      const photos = raw.match(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g) || [];
      modelRequests.push({ origin: req.headers.origin, raw: raw.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, "data:image/(photo)"), photos, agent: body.messages[0]?.content?.slice?.(0, 60) || "", step });
      if (verbose) console.log("  model <-", req.headers.origin, "->", JSON.stringify(step).slice(0, 200));
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      if (step.call) {
        sse(res, { role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${modelRequests.length}`, type: "function", function: { name: step.call.name, arguments: JSON.stringify(step.call.args) } }] });
        sse(res, {}, "tool_calls");
      } else {
        sse(res, { role: "assistant", content: step.say });
        sse(res, {}, "stop");
      }
      res.end("data: [DONE]\n\n");
    });
  });
  return new Promise((resolve) => server.listen(MODEL_PORT, "127.0.0.1", () => resolve(server)));
}

// The sites and the browser -----------------------------------------------------------------

const portOpen = (port, host = "127.0.0.1") =>
  new Promise((resolve) => {
    const socket = connect(port, host);
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });

async function serve(site, port, openAs) {
  if (await portOpen(port)) return;
  const child = spawn(process.execPath, [SERVE, join(root, "sites", site), "--port", String(port), "--open-as", openAs], { stdio: "ignore" });
  cleanup.push(() => child.kill());
  for (let i = 0; i < 50 && !(await portOpen(port)); i += 1) await sleep(100);
}

/** Meal Pattern Desk is one small service: its pages and its MCP server on one origin. */
async function serveDesk() {
  if (await portOpen(8085, "::1")) return;
  const child = spawn(process.execPath, [join(root, "services/desk/serve.mjs")], { stdio: "ignore" });
  cleanup.push(() => child.kill());
  for (let i = 0; i < 50 && !(await portOpen(8085, "::1")); i += 1) await sleep(100);
}

/** A small DevTools protocol client over one browser connection. */
class Browser {
  static async launch() {
    const profile = mkdtempSync(join(tmpdir(), "tally-e2e-"));
    // Chrome asks the visitor before a public page may reach an address on her own machine.
    // The hosted pages reach the stand-in model here, and nobody can answer in a headless
    // run, so that question is turned off, in this test's browser only.
    const forStandIn = HOSTED ? ["--disable-features=LocalNetworkAccessChecks"] : [];
    // A new Chrome profile downloads its own data for the first minute, which competes with
    // the pages under test on a slow line. This test needs none of it.
    const quiet = ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-pings", "--disable-default-apps", "--disable-client-side-phishing-detection"];
    const child = spawn(chromePath(), [
      "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
      "--no-first-run", "--no-default-browser-check", "--window-size=1200,1000", ...quiet, ...forStandIn, "about:blank",
    ], { stdio: "ignore" });
    cleanup.push(() => {
      child.kill();
      setTimeout(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }), 500).unref?.();
    });
    const browser = new Browser(new WebSocket(await chromeAddress(profile)));
    await new Promise((resolve, reject) => {
      browser.ws.addEventListener("open", resolve, { once: true });
      browser.ws.addEventListener("error", reject, { once: true });
    });
    await browser.send("Target.setDiscoverTargets", { discover: true });
    return browser;
  }

  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.waiting = new Map();
    this.listeners = [];
    // Every window that ever reached the sponsor's site, even one that closed at once.
    this.sponsorWindows = new Map(); // target id -> the address it reached
    this.listeners.push(({ method, params }) => {
      if (method !== "Target.targetCreated" && method !== "Target.targetInfoChanged") return;
      const { targetId, type, url } = params.targetInfo;
      if (type === "page" && url.startsWith(SPONSOR)) this.sponsorWindows.set(targetId, url);
    });
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.waiting.has(message.id)) {
        const { resolve, reject } = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message}`));
        else resolve(message.result);
      } else if (message.method) {
        for (const listener of this.listeners) listener(message);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  async attach(targetId) {
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    await this.send("Runtime.enable", {}, sessionId);
    await this.send("Page.enable", {}, sessionId);
    return sessionId;
  }

  async open(url, { before = "", context = null } = {}) {
    // A context is a separate profile: its pages share no storage with the others.
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", ...(context ? { browserContextId: context } : {}) });
    const sessionId = await this.attach(targetId);
    if (before) await this.send("Page.addScriptToEvaluateOnNewDocument", { source: before }, sessionId);
    await this.send("Network.enable", {}, sessionId);
    // With --verbose, also watch the frames this page holds from other sites (see trace()).
    if (verbose) await this.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
    await this.send("Page.navigate", { url }, sessionId);
    return sessionId;
  }

  async evaluate(sessionId, expression, { userGesture = false } = {}) {
    const { result, exceptionDetails } = await this.send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true, userGesture },
      sessionId,
    );
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }

  async waitFor(sessionId, expression, what, timeout = 30000) {
    // Hosted sites are a long way from some desks: each file is a round trip of its own.
    const until = Date.now() + timeout * (HOSTED ? 2 : 1);
    let last;
    while (Date.now() < until) {
      last = await this.evaluate(sessionId, expression).catch(() => null);
      if (last) return last;
      await sleep(150);
    }
    const chat = await this.evaluate(sessionId, `document.querySelector("#ns-msgs")?.innerText || document.body?.innerText || ""`).catch(() => "");
    throw new Error(`Timed out waiting for ${what}.\nThe page shows:\n${String(chat).slice(-1500)}`);
  }
}

// The run ------------------------------------------------------------------------------------

const steps = [];
const pass = (text) => {
  steps.push(text);
  console.log(`PASS  ${text}`);
};

const SETTINGS = `if (location.origin === ${JSON.stringify(TALLY)}) {
  sessionStorage.setItem("nsweb-byok-tab-key", "e2e-test-key");
  sessionStorage.setItem("nsweb-byok-key", "e2e-test-key");
  sessionStorage.setItem("nsweb-byok-model", "scripted");
  sessionStorage.setItem("nsweb-byok-router", "http://127.0.0.1:${MODEL_PORT}/v1");
}`;

/** Open the provider's page with the visitor's settings, as the settings panel saves them. */
async function openTally(browser) {
  const page = await browser.open(`${TALLY}/`, { before: SETTINGS });
  await browser.waitFor(page, `document.querySelector("#ns-input") && /connected/.test(document.querySelector("#assistant-status").textContent)`, "the assistant to connect");
  await browser.evaluate(page, `document.querySelector("#load-sample").click()`);
  return page;
}

/** Type a message into the chat and send it. */
async function say(browser, page, message) {
  await browser.evaluate(page, `(() => {
    const input = document.querySelector("#ns-input");
    input.value = ${JSON.stringify(message)};
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#ns-send").click();
  })()`);
}

// A card that still has its buttons is waiting for her. A decided card has none.
const PENDING_CARD = `(() => {
  const allow = document.querySelector('.ns-consent-actions button[data-d="allow"]');
  return allow ? allow.closest(".ns-consent").innerText : "";
})()`;

const pendingCard = (browser, page, what = "the consent card") => browser.waitFor(page, PENDING_CARD, what);

/** Click Allow or Decline on the waiting card, and wait until that card is decided. */
async function decideCard(browser, page, decision) {
  await browser.evaluate(page, `(() => {
    const button = document.querySelector('.ns-consent-actions button[data-d="${decision}"]');
    button.closest(".ns-consent").dataset.e2eDecided = "1";
    button.click();
  })()`);
  await browser.waitFor(page, `![...document.querySelectorAll('.ns-consent[data-e2e-decided="1"]')].some((c) => c.querySelector('.ns-consent-actions button[data-d="allow"]'))`, "the card to close");
}

/** Wait for the next thing the chat needs: another card, or the settled answer. */
async function cardOrAnswer(browser, page, pattern, what) {
  for (;;) {
    const next = await browser.waitFor(page, `(() => {
      const card = ${PENDING_CARD};
      if (card) return { card };
      if (${OPEN_BUTTON}) return { open: true };
      const answer = ${chatSettled(pattern)};
      return answer ? { answer } : null;
    })()`, what, 60000);
    if (!next.open) return next;
    // Only a slow bridge frame asks for a window to answer a question (see allowAndOpen).
    console.log("NOTE  The sponsor's hidden frame took over ten seconds, so the page asked for its window to answer a question.");
    await openWindow(browser, page);
  }
}

/** Ask to file, and give the card that comes up. */
async function askToFile(browser, page) {
  await say(browser, page, "File last month's claim with my sponsor.");
  return pendingCard(browser, page);
}

const OPEN_BUTTON = `!!document.querySelector('.ns-action-window button[data-d="open"]')`;

/** Click the page's Open button and give the sponsor's window that comes up. */
async function openWindow(browser, page) {
  await browser.waitFor(page, OPEN_BUTTON, "the sponsor's Open button");
  const known = new Set(browser.sponsorWindows.keys());
  // The window opens in her click, so the browser's popup blocker lets it through.
  await browser.evaluate(page, `document.querySelector('.ns-action-window button[data-d="open"]').click()`, { userGesture: true });
  for (let i = 0; i < 100; i += 1) {
    await sleep(100);
    const found = [...browser.sponsorWindows].find(([id]) => !known.has(id));
    if (found) return { targetId: found[0], url: found[1] };
  }
  throw new Error("The sponsor's window did not open.");
}

/**
 * Agree on the card, then open the sponsor's window, as she would.
 *
 * The runtime gives the sponsor's hidden bridge frame ten seconds. When a busy machine misses
 * that, the page asks her to open the window once only to read which actions the sponsor
 * shares, and then again to file. This clicks again too, and says that it happened.
 */
async function allowAndOpen(browser, page) {
  await browser.evaluate(page, `document.querySelector('.ns-consent-actions button[data-d="allow"]').click()`);
  let popup = await openWindow(browser, page);
  const until = Date.now() + 30000 * (HOSTED ? 2 : 1);
  while (Date.now() < until) {
    const { targetInfos } = await browser.send("Target.getTargets");
    // The claim form sets the window's title to the sponsor's name.
    if (targetInfos.find((t) => t.targetId === popup.targetId)?.title === "Wren Hill Food Program") return popup;
    if (await browser.evaluate(page, OPEN_BUTTON)) {
      console.log("NOTE  The sponsor's hidden frame took over ten seconds, so the page asked for its window twice.");
      popup = await openWindow(browser, page);
    } else if (await browser.evaluate(page, `!document.querySelector('.ns-inputbar[data-turn-active="true"]')`)) {
      return popup; // The sponsor refused before it showed a form.
    }
    await sleep(100);
  }
  return popup;
}

const chatSettled = (pattern) => `(() => {
  const text = document.querySelector("#ns-msgs").innerText;
  return ${pattern}.test(text) && !document.querySelector('.ns-inputbar[data-turn-active="true"]') ? text : "";
})()`;

/** With --verbose: print, with the time, what the sponsor and the rulebook serve and what any frame logs as an error. */
function trace(browser) {
  const started = Date.now();
  const at = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
  browser.listeners.push((message) => {
    const p = message.params || {};
    if (message.method === "Target.attachedToTarget") {
      for (const domain of ["Runtime.enable", "Log.enable", "Network.enable"]) browser.send(domain, {}, p.sessionId).catch(() => {});
      console.log(`  ${at()} frame attached: ${p.targetInfo.type} ${p.targetInfo.url.slice(0, 110)}`);
    } else if (message.method === "Network.requestWillBeSent" && [SPONSOR, DESK].some((site) => p.request.url.startsWith(`${site}/`))) {
      console.log(`  ${at()} asks ${p.request.method} ${p.request.url}`);
    } else if (message.method === "Network.responseReceived" && [SPONSOR, DESK].some((site) => p.response.url.startsWith(`${site}/`))) {
      console.log(`  ${at()} ${p.response.status} ${p.response.url}`);
    } else if (message.method === "Network.loadingFailed") {
      console.log(`  ${at()} a request failed: ${p.errorText} ${p.blockedReason || ""}`);
    } else if (message.method === "Runtime.exceptionThrown") {
      console.log(`  ${at()} exception: ${(p.exceptionDetails.exception?.description || p.exceptionDetails.text || "").slice(0, 400)}`);
    } else if (message.method === "Log.entryAdded" && p.entry.level === "error") {
      console.log(`  ${at()} error logged: ${p.entry.text.slice(0, 300)} ${p.entry.url || ""}`);
    }
  });
}

/** The claims on the sponsor's desk. The sample it shows before one arrives has no reference. */
async function receivedRows(browser, context = null) {
  const list = await browser.open(`${SPONSOR}/`, { context });
  // The rates table is filled by the page's own code, so its rows show that the code has run.
  await browser.waitFor(list, `document.querySelectorAll("#rate-rows tr").length === 4`, "the sponsor's page");
  await sleep(300);
  return browser.evaluate(list, `[...document.querySelectorAll("#received-rows [data-reference]")].map((claim) => claim.innerText)`);
}

async function run() {
  if (!HOSTED) {
    await serve("tally", 8083, "127.0.0.1");
    await serve("sponsor", 8084, "localhost");
    await serveDesk();
  }
  const model = await startModel();
  cleanup.push(() => model.close());
  const browser = await Browser.launch();
  const toSponsor = [];
  const toDesk = [];
  // Every address each page asked for, to see where a page's requests went.
  const asked = [];
  // Every answer the three sites gave the test's pages, to see that none was turned away.
  const answered = { count: 0, refused: [] };
  browser.listeners.push((message) => {
    if (message.method === "Network.responseReceived") {
      const { url, status } = message.params.response;
      if (![TALLY, SPONSOR, DESK].some((site) => url.startsWith(`${site}/`))) return;
      answered.count += 1;
      if (status === 429 || status >= 500) answered.refused.push(`${status} ${url}`);
      return;
    }
    if (message.method !== "Network.requestWillBeSent") return;
    const { url, method, postData } = message.params.request;
    asked.push({ session: message.sessionId, url });
    if (url.startsWith(SPONSOR)) toSponsor.push({ session: message.sessionId, url, body: postData || "" });
    if (url.startsWith(DESK)) toDesk.push({ session: message.sessionId, url, method, body: postData || "" });
  });
  if (verbose) trace(browser);
  /** What one page sent to Meal Pattern Desk's MCP server, as JSON-RPC method names. */
  const mcpCalls = (page) =>
    toDesk
      .filter((r) => r.session === page && r.url === `${DESK}/mcp` && r.method === "POST")
      .map((r) => {
        const message = JSON.parse(r.body);
        return message.method === "tools/call" ? `tools/call ${message.params.name}` : message.method;
      });

  // 1. A model changes a number on the way. --------------------------------------------------
  tamper = true;
  let page = await openTally(browser);
  await askToFile(browser, page);
  await allowAndOpen(browser, page);
  const refusal = await browser.waitFor(page, chatSettled("/does not match the claim your page sent privately/"), "the sponsor's refusal in the chat", 60000);
  assert.match(refusal, /lunches is 126 in the request and 114 in your page's claim/);
  assert.ok(!/WH-\d{4}/.test(refusal), "A changed claim got a reference.");
  assert.deepEqual(await receivedRows(browser), []);
  pass("A model that adds 12 lunches, and raises the total to match, is refused: the sponsor compares the request with the claim the page sent as private context. Nothing is filed.");

  // 1b. The refusal can be contested. ---------------------------------------------------------
  const kept = refusal.match(/To contest this, ask a person at Wren Hill Food Program to look again: it is kept as (WH-LOOK-\d{4})/)?.[1];
  assert.ok(kept, `The refusal should say how to contest it. It says: ${refusal}`);
  const desk = await browser.open(`${SPONSOR}/`, { context: null });
  const away = `document.querySelector('#turned-away-rows [data-reference="${kept}"]')`;
  await browser.waitFor(desk, `!!${away}`, "the turned-away request on the sponsor's desk");
  assert.match(await browser.evaluate(desk, `${away}.innerText`), /November 2026, \$759\.78[\s\S]*lunches is 126 in the request and 114 in your page's claim/);
  await browser.evaluate(desk, `${away}.querySelector("button").click()`);
  assert.match(await browser.evaluate(desk, `${away}.innerText`), /A second look was asked for on [\s\S]*This is a demo, so it reaches no one\./);
  pass(`The refusal is kept on the sponsor's desk as ${kept} with its reason, and the provider can ask a person to look again.`);

  // 2. The honest run. -----------------------------------------------------------------------
  tamper = false;
  toSponsor.length = 0;
  const before = modelRequests.length;
  page = await openTally(browser);
  pass("The provider's page loads and its assistant connects.");
  const status = await browser.evaluate(page, `document.querySelector("#file-status").textContent`);
  const total = status.match(/\$(\d+\.\d{2})/)?.[1];
  assert.ok(total, `The page should show last month's claim as ready. It shows: ${status}`);
  pass(`The page works out last month's claim: ${status}`);

  const card = await askToFile(browser, page);
  assert.match(card, /Wren Hill Food Program/);
  assert.match(card, hostPattern(SPONSOR));
  assert.match(card, new RegExp(`Total \\$${total.replace(".", "\\.")}`));
  for (const word of PRIVATE) assert.ok(!card.includes(word), `The consent card shows "${word}".`);
  pass("A consent card names the sponsor, its address and the whole request, counts and total included.");
  // Only requests the provider's page made count: the sponsor's own page loads its own files.
  assert.deepEqual(toSponsor.filter((r) => r.session === page).map((r) => r.url), [], "The page contacted the sponsor before she agreed.");
  pass("Nothing was sent to the sponsor's site before she agreed.");

  const popup = await allowAndOpen(browser, page);
  assert.ok(toSponsor.some((r) => r.session === page), "After she agreed, the page should have fetched the sponsor's files.");
  const win = await browser.attach(popup.targetId);
  await browser.waitFor(win, `!!document.querySelector("#write-providerNumber")`, "the sponsor's claim form");
  const shown = await browser.evaluate(win, `document.body.innerText`);
  assert.match(shown, new RegExp(`Total\\s+\\$${total.replace(".", "\\.")}`));
  assert.match(shown, hostPattern(TALLY));
  pass(`The sponsor's own window opens on ${new URL(popup.url).host} and shows the claim with the same total.`);
  assert.match(shown, /came straight from the meal log on your page/);
  pass("The window says the counts came from her page's meal log as private context, not through a model.");
  const rulebook = await browser.waitFor(win, `(() => {
    const line = document.querySelector("#write-rulebook").textContent;
    return /^Checking/.test(line) ? "" : line;
  })()`, "the window's rulebook line");
  assert.equal(rulebook, "Rulebook check: your page, this sponsor and Meal Pattern Desk all use meal pattern 2026-12 and payment rates 2026-2027.");
  pass("The sponsor's window asks Meal Pattern Desk's MCP server, from code, which rulebook is current, and shows that all three agree.");

  const strokes = (count) => `document.querySelectorAll(".window-slip .stroke.on").length === ${count}`;
  await browser.waitFor(win, strokes(3), "three checks filled in before she types");
  await browser.evaluate(win, `(() => {
    const type = (id, value) => {
      const input = document.querySelector(id);
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    type("#write-providerNumber", "NC-0000");
  })()`);
  assert.equal(await browser.evaluate(win, strokes(3)), true, "An unknown provider number filled the fourth stroke.");
  await browser.evaluate(win, `(() => {
    const number = document.querySelector("#write-providerNumber");
    number.value = ${JSON.stringify(PROVIDER_NUMBER)};
    number.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#write-signature").value = ${JSON.stringify(SIGNATURE)};
  })()`);
  assert.equal(await browser.evaluate(win, strokes(4)), true, "The home's own number did not fill the fourth stroke.");
  const signed = await browser.evaluate(win, `(() => {
    document.querySelector("form").requestSubmit();
    return !!document.querySelector(".window-slip .strike.on") && document.querySelector(".confirmation").innerText;
  })()`);
  assert.match(String(signed), /Claim received[\s\S]*WH-\d{4}-\d{2}-\d{4}/);
  pass("The fourth check fills only for a home on the sponsor's list, and her signature goes through all four, with the reference, before the window closes.");

  const answer = await browser.waitFor(page, chatSettled("/WH-\\d{4}-\\d{2}-\\d{4}/"), "the reference in the chat", 60000);
  const reference = answer.match(/WH-\d{4}-\d{2}-\d{4}/)[0];
  pass(`The chat gets the sponsor's reference: ${reference}.`);

  const rows = await receivedRows(browser);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].includes(reference));
  assert.ok(rows[0].includes(`$${total}`));
  assert.ok(rows[0].includes(PROVIDER_NUMBER) && rows[0].includes(SIGNATURE));
  pass(`The sponsor's "Claims received" list shows ${reference} for $${total}.`);

  assert.ok(modelRequests.length - before >= 6, `Expected at least 6 model requests, saw ${modelRequests.length - before}.`);

  // 3. A rulebook question, through Meal Pattern Desk's own assistant. ------------------------
  page = await openTally(browser);
  toDesk.length = 0;
  await say(browser, page, "Ask the rulebook which milk a two-year-old gets at lunch.");
  const deskCard = await pendingCard(browser, page);
  assert.match(deskCard, /Meal Pattern Desk/);
  assert.match(deskCard, hostPattern(DESK));
  assert.deepEqual(toDesk.filter((r) => r.session === page), [], "The page contacted Meal Pattern Desk before she agreed.");
  pass("A rulebook question brings up one card naming Meal Pattern Desk and its address. Nothing is sent to it before she agrees.");
  await decideCard(browser, page, "allow");
  const milk = await cardOrAnswer(browser, page, "/Meal Pattern Desk answered/", "the rulebook's answer in the chat");
  assert.equal(milk.card, undefined, `A second card came up for the Desk's own MCP server: ${milk.card}`);
  assert.match(milk.answer, /Age 1: unflavored whole milk\./);
  assert.match(milk.answer, /2026-12/);
  const deskCalls = mcpCalls(page);
  assert.ok(deskCalls.includes("initialize") && deskCalls.includes("tools/list") && deskCalls.includes("tools/call meal_pattern"), `MCP calls seen: ${deskCalls.join(", ")}`);
  pass(`The Desk's assistant ran in her page and called its own MCP server (${deskCalls.join(", ")}) with no second card, and the chat gives the milk rule and the rule version.`);

  // 4. The sponsor checks its rulebook version against the public rulebook. -------------------
  page = await openTally(browser);
  toDesk.length = 0;
  await say(browser, page, "Ask my sponsor whether the meal pattern it judges meals under is the current federal one.");
  assert.match(await pendingCard(browser, page), /Wren Hill Food Program/);
  await decideCard(browser, page, "allow");
  const mcpCards = [];
  let next = await cardOrAnswer(browser, page, "/Wren Hill answered/", "the rulebook card or the sponsor's answer");
  while (next.card) {
    assert.match(next.card, hostPattern(DESK), `An unexpected card came up: ${next.card}`);
    // Her page's own name for that address, not the runtime's old "Destination service".
    assert.match(next.card, /Contact Meal Pattern Desk on your behalf\?/, `The card does not name the rulebook: ${next.card}`);
    assert.ok(!mcpCalls(page).some((c) => c.startsWith("tools/call")), "A rulebook tool was called before she agreed to the call.");
    if (mcpCards.length === 0) assert.deepEqual(toDesk.filter((r) => r.session === page), [], "The sponsor's agent contacted the rulebook before she agreed.");
    mcpCards.push(next.card);
    assert.ok(mcpCards.length <= 3, "Too many cards for one rulebook lookup.");
    await decideCard(browser, page, "allow");
    next = await cardOrAnswer(browser, page, "/Wren Hill answered/", "the next card or the sponsor's answer");
  }
  assert.ok(mcpCards.length >= 1, "The sponsor's agent used another site's MCP server without asking her.");
  assert.match(next.answer, /2026-12/);
  assert.match(next.answer, /2026-2027/);
  assert.ok(mcpCalls(page).includes("tools/call rule_version"));
  pass(`The sponsor's rulebook clerk, an agent from one site running in another site's page, asked her before listing and before calling a third site's MCP server (${mcpCards.length} card${mcpCards.length === 1 ? "" : "s"} naming Meal Pattern Desk and ${hostOf(DESK)}). The answer gives both versions.`);
  for (const sent of toDesk.filter((r) => r.session === page)) {
    for (const word of [...PRIVATE, "720", "tier_1"]) assert.ok(!sent.body.includes(word), `A request to the rulebook contains "${word}".`);
  }
  pass("Nothing sent to the rulebook held a child's name, the provider number, her name or a claim's numbers.");

  // 5. She says no to the rulebook. ----------------------------------------------------------
  page = await openTally(browser);
  toDesk.length = 0;
  await say(browser, page, "Ask my sponsor whether the meal pattern it judges meals under is the current federal one.");
  await pendingCard(browser, page);
  await decideCard(browser, page, "allow");
  next = await cardOrAnswer(browser, page, "/Wren Hill answered/", "the rulebook card");
  assert.ok(next.card, "No card came up for the rulebook.");
  await decideCard(browser, page, "decline");
  next = await cardOrAnswer(browser, page, "/Wren Hill answered/", "the sponsor's answer after she declined");
  assert.equal(next.card, undefined, `She declined, and another card came up: ${next.card}`);
  assert.deepEqual(toDesk.filter((r) => r.session === page), [], "She declined, and the rulebook was contacted anyway.");
  pass("When she declines the rulebook card, nothing is sent to Meal Pattern Desk, and the chat still gets an answer.");

  // 6. A photo of the plate. -------------------------------------------------------------------
  page = await openTally(browser);
  toDesk.length = 0;
  toSponsor.length = 0;
  let mark = modelRequests.length;
  assert.equal(await browser.evaluate(page, `!!document.querySelector("#ns-attach") && document.querySelector("#ns-attachments").hidden`), true, "The Photo button is missing.");
  const picker = await browser.send("Runtime.evaluate", { expression: `document.querySelector("#ns-photo")` }, page);
  await browser.send("DOM.setFileInputFiles", { files: [join(root, "spikes", "plates", "chicken_rice_veg.jpg")], objectId: picker.result.objectId }, page);
  const preview = await browser.waitFor(page, `(() => {
    const img = document.querySelector("#ns-attachments img");
    return img && img.complete && img.naturalWidth ? { width: img.naturalWidth, height: img.naturalHeight, chars: img.src.length, type: img.src.slice(0, 23) } : null;
  })()`, "the photo's preview");
  assert.equal(preview.type, "data:image/jpeg;base64,");
  assert.ok(Math.max(preview.width, preview.height) <= 1024, `The photo was not made smaller: ${preview.width}x${preview.height}`);
  const original = statSync(join(root, "spikes", "plates", "chicken_rice_veg.jpg")).size;
  pass(`She picks a photo and the page shows it, made smaller in her browser (${preview.width}x${preview.height}, ${Math.round(preview.chars * 0.75 / 1024)} KB from ${Math.round(original / 1024)} KB), before anything is sent.`);
  assert.equal(modelRequests.length, mark, "Picking a photo sent something to the model before she pressed Send.");
  await say(browser, page, "Here is today's lunch. Will it be paid?");
  const verdict = await browser.waitFor(page, chatSettled("/From the photo I see/"), "the verdict on the photographed plate", 60000);
  assert.match(verdict, /"reimbursable":false/);
  assert.match(verdict, /"missing":\["fruit"\]/);
  assert.equal(await browser.evaluate(page, `document.querySelectorAll("#ns-msgs .ns-msg.user img.ns-photo").length === 1 && document.querySelector("#ns-attachments").hidden`), true);
  const withPhoto = modelRequests.slice(mark);
  assert.ok(withPhoto.length >= 2 && withPhoto.every((r) => r.photos.length === 1), "The front agent's requests in this turn should each carry the one photo.");
  assert.ok(withPhoto[0].photos[0].length === preview.chars, "The photo sent is not the one she saw.");
  pass("The photo goes to the model with her message, the stand-in names four foods, and the page's own check, not the model, says the lunch is short a fruit.");

  // The next message: the photo is not sent again, and a partner never gets it.
  mark = modelRequests.length;
  await say(browser, page, "Ask my sponsor whether it would pay for that lunch.");
  await pendingCard(browser, page);
  await decideCard(browser, page, "allow");
  const afterPhoto = await cardOrAnswer(browser, page, "/Wren Hill answered/", "the sponsor's answer after the photo");
  assert.equal(afterPhoto.card, undefined, `A second card came up: ${afterPhoto.card}`);
  const after = modelRequests.slice(mark);
  assert.ok(after.length >= 3, `Expected the front agent and the sponsor's agent to run, saw ${after.length} requests.`);
  assert.ok(after.every((r) => r.photos.length === 0), "The photo was sent again in a later turn.");
  assert.ok(after.some((r) => r.raw.includes("The visitor attached a photo to this message. The photo itself is not kept.")), "The history should say a photo was attached.");
  assert.ok(after.some((r) => r.agent.includes("Wren Hill")), "The sponsor's agent should have run.");
  for (const sent of [...toSponsor, ...toDesk].filter((r) => r.session === page)) {
    assert.ok(!/data:image|base64/.test(sent.body), `A request to ${sent.url} carries a photo.`);
  }
  pass("In the next message the photo is not sent again, and when the sponsor's agent runs, neither it nor the sponsor's site gets the photo: the history keeps only a note that one was attached.");

  // 7. A visitor with no key: the page's own script answers, and says it is a script. ---------
  // A new profile, so nothing saved by the runs above is there: no key, no model, no claim.
  const { browserContextId: fresh } = await browser.send("Target.createBrowserContext");
  mark = modelRequests.length;
  page = await browser.open(`${TALLY}/`, { context: fresh });
  await browser.waitFor(page, `document.querySelector("#ns-input") && /Demo mode: a script answers, not an AI model/.test(document.querySelector("#assistant-status").textContent)`, "the page to say it is in demo mode");
  const labels = await browser.evaluate(page, `({
    badge: document.querySelector(".ns-llmbadge")?.textContent || "",
    greeting: document.querySelector("#ns-msgs .ns-msg.bot")?.textContent || "",
    inUse: document.querySelector("#agent-app").textContent.includes("In use: the demo mock, no real model"),
    key: sessionStorage.getItem("nsweb-byok-key") || localStorage.getItem("nsweb-byok-key") || "",
  })`);
  assert.match(labels.badge, /MOCK LLM/);
  assert.match(labels.greeting, /a script, not an AI model/);
  assert.equal(labels.inUse, true, "The settings should say the demo mock is in use.");
  assert.equal(labels.key, "", "This profile should have no key.");
  pass("With no key, the page says three times that a script is answering, not an AI model: in its status line, in the chat's first message and in the runtime's own badge.");

  await browser.evaluate(page, `document.querySelector("#load-sample").click()`);
  await say(browser, page, "Lunch today is milk, chicken, brown rice and green beans. Will it be paid?");
  const demoVerdict = await browser.waitFor(page, chatSettled("/Not yet\\./"), "the script's verdict on the typed lunch", 60000);
  assert.match(demoVerdict, /Not yet\. Add apple slices/);
  assert.match(demoVerdict, /\$\d+\.\d{2} for 6 children/);
  assert.match(demoVerdict, /Judged by this page's code under meal pattern 2026-12/);
  pass("The script reads a typed lunch, and the page's own check says it is short a fruit and what that costs.");

  toDesk.length = 0;
  await say(browser, page, "Ask the rulebook which milk a two-year-old gets at lunch.");
  assert.match(await pendingCard(browser, page), /Meal Pattern Desk/);
  assert.deepEqual(toDesk.filter((r) => r.session === page), [], "The page contacted Meal Pattern Desk before she agreed.");
  await decideCard(browser, page, "allow");
  const demoMilk = await cardOrAnswer(browser, page, "/Milk for ages 1-2/", "the rulebook's answer with no key");
  assert.equal(demoMilk.card, undefined, `A second card came up: ${demoMilk.card}`);
  assert.match(demoMilk.answer, /Age 1: unflavored whole milk\./);
  assert.ok(mcpCalls(page).includes("tools/call meal_pattern"), `MCP calls seen: ${mcpCalls(page).join(", ")}`);
  pass("With no key, a rulebook question still asks her first, then runs the Desk's assistant in her page and calls the Desk's MCP server.");

  const demoCard = await askToFile(browser, page);
  assert.match(demoCard, /Wren Hill Food Program/);
  assert.match(demoCard, new RegExp(`Total \\$${total.replace(".", "\\.")}`));
  const demoPopup = await allowAndOpen(browser, page);
  const demoWin = await browser.attach(demoPopup.targetId);
  await browser.waitFor(demoWin, `!!document.querySelector("#write-providerNumber")`, "the sponsor's claim form with no key");
  await browser.evaluate(demoWin, `(() => {
    document.querySelector("#write-providerNumber").value = ${JSON.stringify(PROVIDER_NUMBER)};
    document.querySelector("#write-signature").value = ${JSON.stringify(SIGNATURE)};
    document.querySelector("form").requestSubmit();
  })()`);
  const demoAnswer = await browser.waitFor(page, chatSettled("/WH-\\d{4}-\\d{2}-\\d{4}/"), "the reference in the chat with no key", 60000);
  const demoReference = demoAnswer.match(/WH-\d{4}-\d{2}-\d{4}/)[0];
  const demoRows = await receivedRows(browser, fresh);
  assert.equal(demoRows.length, 1);
  assert.ok(demoRows[0].includes(demoReference) && demoRows[0].includes(`$${total}`));
  for (const word of PRIVATE) assert.ok(!demoAnswer.includes(word), `The chat shows "${word}".`);
  pass(`With no key, the whole claim still goes through: card, the sponsor's own window, and reference ${demoReference} for $${total} in the sponsor's list.`);

  assert.equal(modelRequests.length, mark, "With no key, something was sent to a model.");
  const elsewhere = asked.filter((r) => r.session === page && /^https?:/.test(r.url) && ![TALLY, SPONSOR, DESK].some((site) => r.url.startsWith(`${site}/`)));
  assert.deepEqual(elsewhere.map((r) => r.url), [], "With no key, the page asked an address other than the three sites.");
  assert.ok(!asked.some((r) => r.session === page && r.url.startsWith("browser:")), "A request to the script's address reached the network.");
  pass("With no key, no request went to any model or to any address but the three sites: the script answered inside the page.");

  // What the stand-in model was sent: every request, from every agent, in every run.
  for (const request of modelRequests) {
    assert.equal(request.origin, TALLY, "Every agent, the sponsor's included, runs in the provider's page.");
    for (const word of PRIVATE) assert.ok(!request.raw.includes(word), `A model request contains "${word}".`);
    assert.ok(!/"claim"\s*:\s*\{/.test(request.raw) && !request.raw.includes("sly_data"), "Private context reached a model.");
  }
  const photoRequests = modelRequests.filter((r) => r.photos.length);
  assert.ok(photoRequests.every((r) => !r.agent.includes("Wren Hill") && !r.agent.includes("Meal Pattern Desk") && !r.agent.includes("with one job")), "An agent other than Tally's front agent was sent a photo.");
  pass(`${modelRequests.length} model requests were made, all from the provider's page. None held a child's name, the provider number, her name or the private context, and only Tally's front agent was ever sent a photo.`);
  assert.ok(modelRequests.some((r) => r.step.call?.name.includes("website_file_claim")));
  pass("The sponsor's agent ran in her browser and called the sponsor's own file_claim.");

  // Each hosted site allows only so many requests at once, and a page asks for dozens of files.
  assert.deepEqual(answered.refused, [], "A site turned a request away for load, or failed.");
  pass(`The three sites answered ${answered.count} requests from the test's pages. None was turned away for load (429) or failed (5xx).`);
}

let failed = false;
try {
  await run();
  const where = HOSTED ? `Hosted sites: ${TALLY} (provider), ${SPONSOR} (sponsor), ${DESK} (rulebook).` : "Sites served on this machine.";
  console.log(`\nResult: PASS (${steps.length} checks). ${where} A scripted stand-in answered in place of a model, and in the last part the page's own demo script did, with no key.`);
} catch (error) {
  failed = true;
  console.error(`\nFAIL  ${error.message}`);
  if (verbose) console.error(error.stack);
} finally {
  for (const stop of cleanup.reverse()) {
    try {
      stop();
    } catch {}
  }
}
process.exit(failed ? 1 : 0);
