// The software door: a rulebook key in one click, live requests to the REST API, and the server's
// own numbers. The key stays in this page's memory.
import { longDate } from "./shared/proposal.mjs";
import { el } from "./ui/ui.js";

const BASE = new URL("api/v1/", new URL("./", import.meta.url)).href;
const find = (selector) => document.querySelector(selector);
const say = (selector, text) => {
  find(selector).textContent = text;
};
const foods = (...names) => names.map((name) => ({ name }));

// Requests a visitor can run with the key they just made.
const REQUESTS = [
  { label: "Check a menu", path: "menu", body: { children: 6, tier: "tier_1", meals: [
    { date: "2026-12-07", mealType: "lunch", items: foods("milk", "chicken", "brown rice", "peas") },
    { date: "2026-12-07", mealType: "snack", items: foods("crackers", "apple slices") },
  ] } },
  { label: "The same kind of menu under USDA's proposal", path: "menu", body: { rulebook: "proposed_2028", children: 6, meals: [
    { date: "2026-12-07", mealType: "breakfast", items: foods("milk", "oatmeal", "banana") },
    { date: "2026-12-08", mealType: "breakfast", items: foods("milk", "scrambled eggs", "toast") },
  ] } },
  { label: "Check one plate", path: "check", body: { mealType: "breakfast", items: foods("milk", "oatmeal", "banana") } },
  { label: "What does supper need?", path: "pattern", body: { mealType: "supper", ageGroup: "3-5" } },
  { label: "What do 40 lunches pay?", path: "rate", body: { mealType: "lunch", tier: "tier_2", count: 40 } },
  { label: "What does USDA propose?", path: "proposal", body: null },
  { label: "Which rule version is this?", path: "version", body: null },
];

/** A body as readable JSON, with each list of foods on a line of its own. */
const written = (body) => JSON.stringify(body, null, 2)
  .replace(/\{\s+"name": ("[^"]*")\s+\}/g, '{ "name": $1 }')
  .replace(/"items": \[\s+/g, '"items": [')
  .replace(/( \}),\s+(?=\{ "name")/g, "$1, ")
  .replace(/( \})\s+\](?=\s)/g, (all, end, at, text) => (text.lastIndexOf("\n", at) < text.lastIndexOf('"items": [', at) ? `${end}]` : all));

export class ApiDoor {
  static key = null;

  static start() {
    const select = find("#api-call");
    REQUESTS.forEach(({ label }, at) => select.append(new Option(label, String(at))));
    select.addEventListener("change", ApiDoor.pick);
    find("#api-body").addEventListener("input", ApiDoor.drawCurl);
    find("#make-key").addEventListener("click", ApiDoor.make);
    find("#api-run").addEventListener("click", ApiDoor.run);
    find("#refresh-status").addEventListener("click", ApiDoor.status);
    ApiDoor.pick();
    ApiDoor.status();
  }

  /** The request in the menu. One with a body is a POST, and one without is a GET. */
  static request() {
    const { path, body } = REQUESTS[Number(find("#api-call").value)];
    return { path, body, method: body ? "POST" : "GET" };
  }

  static pick() {
    const { body } = ApiDoor.request();
    const box = find("#api-body");
    box.value = body ? written(body) : "";
    box.disabled = !body;
    box.placeholder = body ? "" : "This request needs no body.";
    find("#api-answer").hidden = true;
    say("#api-status", "");
    ApiDoor.drawCurl();
  }

  static drawCurl() {
    const { method, path, body } = ApiDoor.request();
    let sent = find("#api-body").value;
    try {
      sent = JSON.stringify(JSON.parse(sent));
    } catch {
      // While the visitor is typing, show the text as it stands.
    }
    const lines = [`curl -X ${method} ${BASE}${path}`, `  -H "X-API-Key: ${ApiDoor.key || "<your rulebook key>"}"`];
    if (body) lines.push('  -H "Content-Type: application/json"', `  -d '${sent.replaceAll("'", "'\\''")}'`);
    say("#api-curl", lines.join(" \\\n"));
  }

  /** Ask the server for a key. Returns true when there is one. */
  static async make() {
    try {
      const response = await fetch(`${BASE}keys`, { method: "POST" });
      const made = await response.json();
      if (!response.ok) {
        say("#key-line", made.error.message);
        return false;
      }
      ApiDoor.key = made.key;
      say("#key-line", `Yours until ${longDate(made.expires.slice(0, 10))}. Copy it now: it is shown once.`);
      say("#key-text", made.key);
      find("#key-text").hidden = false;
      find("#copy-key").hidden = false;
      ApiDoor.drawCurl();
      return true;
    } catch {
      say("#key-line", "The server did not answer. Try again in a moment.");
      return false;
    }
  }

  static async run() {
    if (!ApiDoor.key && !(await ApiDoor.make())) return;
    const { method, path, body } = ApiDoor.request();
    say("#api-status", "Asking…");
    const began = performance.now();
    try {
      const response = await fetch(`${BASE}${path}`, {
        method,
        headers: { "X-API-Key": ApiDoor.key, ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: find("#api-body").value } : {}),
      });
      const answer = await response.json();
      const left = response.headers.get("RateLimit-Remaining");
      say("#api-status", `Status ${response.status} in ${Math.round(performance.now() - began)} ms${left === null ? "" : `, ${left} requests left this minute`}`);
      say("#api-answer", JSON.stringify(answer, null, 2));
      find("#api-answer").hidden = false;
      ApiDoor.status();
    } catch {
      say("#api-status", "The server did not answer. Try again in a moment.");
    }
  }

  static async status() {
    try {
      const { thisInstance: here } = await (await fetch(`${BASE}status`)).json();
      const ms = (n) => (n === null ? "–" : `${n < 1 ? "<1" : Math.round(n)} ms`);
      const figures = [
        ["Working", "Service"],
        [String(here.requests), "Requests answered by this instance"],
        [ms(here.latencyMs.p50), "Typical answer time (p50)"],
        [ms(here.latencyMs.p95), "Slow answer time (p95)"],
        [String(here.byDoor.mcp || 0), "Calls over MCP, from agents"],
        [String(here.byDoor.api || 0), "Calls to the API, from software"],
        [String(here.keysIssued), "Rulebook keys made"],
        [String(here.serverErrors), "Server errors"],
      ];
      find("#figures").replaceChildren(...figures.map(([value, name]) => {
        const box = el("div");
        box.append(el("dt", name), el("dd", value));
        return box;
      }));
      const minutes = Math.max(1, Math.round(here.uptimeSeconds / 60));
      say("#status-line", `Read at ${new Date().toLocaleTimeString("en-US")}. This instance has run for ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`);
    } catch {
      say("#status-line", "The live numbers could not be read. The rules on this page do not depend on them.");
    }
  }
}
