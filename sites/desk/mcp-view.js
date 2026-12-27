// The agents' door: a live call to the site's MCP server, drawn the way an AI app draws it, the
// lines that connect other apps, and everything the server offers, as the server itself lists it.
import { mcpRequest } from "./shared/mcp_request.mjs";
import { offerServer } from "./shared/webmcp.mjs";
import { el } from "./ui/ui.js";

const ADDRESS = new URL("mcp", new URL("./", import.meta.url)).href;
const find = (selector) => document.querySelector(selector);
const say = (selector, text) => {
  find(selector).textContent = text;
};
const foods = (...names) => names.map((name) => ({ name }));

// A plain week for six children. Two of its lunches lack a fruit.
const WEEK = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].flatMap((date, at) => [
  { date, mealType: "breakfast", items: foods("milk", "oatmeal", "banana") },
  { date, mealType: "lunch", items: foods("milk", "chicken", "brown rice", "green beans", ...(at % 2 ? [] : ["orange slices"])) },
  { date, mealType: "snack", items: foods("crackers", "apple slices") },
]);

// Calls a visitor can make. Each is a real tools/call request to this site's MCP server.
const CALLS = [
  { label: "Does this lunch count? Milk, chicken, brown rice and green beans", name: "check_components", arguments: { mealType: "lunch", items: foods("milk", "chicken", "brown rice", "green beans") } },
  { label: "Check this week's menu: 15 meals for 6 children", name: "check_menu", arguments: { children: 6, meals: WEEK } },
  { label: "Would milk, oatmeal and a banana count under USDA's proposal?", name: "check_components", arguments: { mealType: "breakfast", rulebook: "proposed_2028", items: foods("milk", "oatmeal", "banana") } },
  { label: "What does a lunch need, for a two-year-old?", name: "meal_pattern", arguments: { mealType: "lunch", ageGroup: "1-2" } },
  { label: "What do 40 lunches pay a Tier II home?", name: "payment_rate", arguments: { mealType: "lunch", tier: "tier_2", count: 40 } },
  { label: "A child had breakfast, lunch, supper and two snacks. What is claimed?", name: "claim_day", arguments: { served: ["breakfast", "lunch", "supper", "snack", "snack"], tier: "tier_1" } },
  { label: "What does USDA propose to change?", name: "proposed_changes", arguments: {} },
  { label: "Which version of the rules is this?", name: "rule_version", arguments: {} },
  { label: "What does a brunch need?", name: "meal_pattern", arguments: { mealType: "brunch" } },
];

// How other apps connect, each from that app's own documentation.
const CONNECT = {
  "#code-claude": `claude mcp add --transport http meal-pattern-desk ${ADDRESS}`,
  "#code-vscode": JSON.stringify({ mcpServers: { "meal-pattern-desk": { type: "http", url: ADDRESS, tools: ["*"] } } }, null, 2),
  "#code-neuro": `"tools": [\n  {\n    "url": "${ADDRESS}",\n    "tools": ["check_menu", "check_components", "payment_rate"]\n  }\n]`,
  "#code-browser": "chrome://flags/#enable-webmcp-testing",
  "#code-other": ADDRESS,
};

// What this page tells the server about itself. Like an AI app, it can draw a tool's view.
const CLIENT = {
  clientInfo: { name: "meal-pattern-desk-page", version: "1.1.0" },
  clientCapabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } },
};

let sent = 0;
const write = (method, params = {}) => mcpRequest({ id: (sent += 1), method, params, ...CLIENT });

/** Send one written request. Returns the whole JSON-RPC answer. */
async function send({ headers, message }) {
  const response = await fetch(ADDRESS, { method: "POST", headers, body: JSON.stringify(message) });
  return response.json();
}

/** One request to the MCP server. */
export const rpc = (method, params) => send(write(method, params));

/**
 * Shows a tool's view the way an AI app does (MCP Apps, protocol 2026-01-26): in a sandboxed frame
 * that can load nothing and reach nothing. The two talk JSON-RPC by postMessage. The view may ask
 * for the two checks, and may tell the chat what the visitor changed. It may do nothing else.
 */
export class AppHost {
  static MAY_CALL = ["check_components", "check_menu"];

  /**
   * :param box: The element that holds the view.
   * :param told: Called with the words the view gives the chat.
   */
  constructor(box, told) {
    Object.assign(this, { box, told, frame: null, input: {}, result: null });
    addEventListener("message", (event) => this.hear(event));
    // The view follows the page between light and dark.
    new MutationObserver(() => this.post({ method: "ui/notifications/host-context-changed", params: AppHost.context() }))
      .observe(document.documentElement, { attributeFilter: ["data-theme"] });
  }

  static context() {
    return { theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light", displayMode: "inline", availableDisplayModes: ["inline"], platform: "web" };
  }

  /** Open a new view for one answer. */
  show(title, input, result) {
    Object.assign(this, { input, result });
    this.frame = el("iframe", undefined, "app-view");
    this.frame.title = title;
    this.frame.setAttribute("sandbox", "allow-scripts");
    this.frame.src = "app/tally.html";
    this.box.replaceChildren(this.frame);
  }

  close() {
    this.frame = null;
  }

  post(message) {
    // The sandbox gives the frame no origin of its own, so there is none to name here.
    this.frame?.contentWindow?.postMessage({ jsonrpc: "2.0", ...message }, "*");
  }

  async hear({ source, data }) {
    const { frame } = this;
    if (!frame || source !== frame.contentWindow || data?.jsonrpc !== "2.0" || typeof data.method !== "string") return;
    const params = data.params ?? {};
    if (data.method === "ui/notifications/initialized") {
      this.post({ method: "ui/notifications/tool-input", params: { arguments: this.input } });
      this.post({ method: "ui/notifications/tool-result", params: this.result });
    } else if (data.method === "ui/notifications/size-changed") {
      frame.style.height = `${Math.min(900, Math.max(120, Number(params.height) || 0))}px`;
    }
    if (data.id === undefined) return;
    const answer = await this.answer(data.method, params);
    // By now the visitor may have asked something else, which opened a new view.
    if (this.frame === frame) this.post({ id: data.id, ...answer });
  }

  async answer(method, params) {
    if (method === "ui/initialize") {
      return { result: { protocolVersion: "2026-01-26", hostInfo: { name: "meal-pattern-desk-page", version: "1.0.0" }, hostCapabilities: { serverTools: {}, updateModelContext: { text: {} } }, hostContext: AppHost.context() } };
    }
    if (method === "tools/call") {
      if (!AppHost.MAY_CALL.includes(params.name)) return { error: { code: -32602, message: "This view may call the two checks only." } };
      try {
        const { result, error } = await rpc("tools/call", { name: params.name, arguments: params.arguments });
        return error ? { error } : { result };
      } catch {
        return { error: { code: -32000, message: "The server did not answer." } };
      }
    }
    if (method === "ui/update-model-context") {
      this.told(String(params.content?.find((part) => part?.type === "text")?.text ?? "").slice(0, 600));
      return { result: {} };
    }
    return { error: { code: -32601, message: "This page does not offer that." } };
  }
}

export class McpDoor {
  static drawn = new Set(["check_components", "check_menu"]);
  static asked = false;

  static start() {
    CALLS.forEach(({ label }, at) => find("#try-call").append(new Option(label, String(at))));
    find("#try-form").addEventListener("submit", (event) => {
      event.preventDefault();
      McpDoor.ask();
    });
    find("#try-call").addEventListener("change", McpDoor.ask);
    say("#try-endpoint", ADDRESS);
    say("#network-url", new URL("meal_pattern_desk", new URL("./", import.meta.url)).href);
    for (const [where, text] of Object.entries(CONNECT)) say(where, text);
    McpDoor.host = new AppHost(find("#scene-view"), (words) => say("#scene-said", words && `The view told the chat: “${words}”`));
    McpDoor.list();
    McpDoor.askOnSight();
    McpDoor.offer().catch((error) => console.error("WebMCP", error));
  }

  /** Put the server's tools on the browser's own list, where the browser has one. */
  static async offer() {
    const names = await offerServer(rpc);
    if (!names.length) return;
    say("#browser-words", "Your browser's own assistant can use these tools on this page now.");
    say("#code-browser", names.join(", "));
    find('[data-copy="#code-browser"]').hidden = true;
  }

  /** Make the first call when the visitor reaches the section, so there is something to look at. */
  static askOnSight() {
    if (!("IntersectionObserver" in window)) {
      McpDoor.ask();
      return;
    }
    const near = new IntersectionObserver(([{ isIntersecting }]) => {
      if (!isIntersecting) return;
      near.disconnect();
      if (!McpDoor.asked) McpDoor.ask();
    }, { rootMargin: "200px 0px" });
    near.observe(find("#agents .work"));
  }

  static async ask() {
    McpDoor.asked = true;
    const { label, name, arguments: input } = CALLS[Number(find("#try-call").value)];
    const request = write("tools/call", { name, arguments: input });
    say("#scene-asked", label);
    say("#scene-said", "");
    say("#try-status", "Asking…");
    say("#try-request", JSON.stringify(request.message, null, 2));
    const began = performance.now();
    let answer;
    try {
      answer = await send(request);
    } catch {
      say("#try-status", "The server did not answer. Press the button to ask again.");
      return;
    }
    say("#try-status", `The ${name} tool answered in ${Math.round(performance.now() - began)} ms.`);
    say("#try-response", JSON.stringify(answer, null, 2));
    const { result } = answer;
    if (result && !result.isError && McpDoor.drawn.has(name)) {
      McpDoor.host.show("The plate as a tally", input, result);
      if (name === "check_components") say("#scene-said", "Tap a food. The view asks the server again, then tells the chat what changed.");
      return;
    }
    // A tool with no view gives the app's model an answer to read, so show what it reads.
    McpDoor.host.close();
    const read = el("pre", result?.structuredContent ? JSON.stringify(result.structuredContent, null, 2) : result?.content?.[0]?.text ?? answer.error?.message, "scene-read");
    read.tabIndex = 0;
    find("#scene-view").replaceChildren(read);
    say("#scene-said", result?.isError ? "The server refused, and said why." : "The app's model reads this, and answers in its own words.");
  }

  /** What the server offers. The list comes from the server, so the page cannot drift from it. */
  static async list() {
    try {
      const [{ tools }, { prompts }, { resources }] = await Promise.all(["tools/list", "prompts/list", "resources/list"].map(async (method) => (await rpc(method)).result));
      McpDoor.drawn = new Set(tools.filter((tool) => tool._meta?.ui).map((tool) => tool.name));
      say("#tools-connected", `${tools.length} rulebook tools are connected over MCP.`);
      find("#tool-rows").replaceChildren(...tools.map((tool) => {
        const row = el("tr");
        const head = el("th", tool.title);
        head.scope = "row";
        head.append(el("code", tool.name));
        const does = el("td", tool.description.replace(/[.:]\s[\s\S]*$/, "."));
        if (tool._meta?.ui) does.append(el("strong", " Draws its answer."));
        row.append(head, does);
        return row;
      }));
      const item = (title, about) => {
        const node = el("li");
        node.append(el("strong", title), el("p", about));
        return node;
      };
      find("#more-served").replaceChildren(
        ...prompts.map((prompt) => item(prompt.title, `A ready-made request. ${prompt.description}`)),
        item("The rules as files", `${resources.filter((one) => one.uri.startsWith("rulebook:")).map((one) => one.title).join(". ")}. An app can keep them beside its chat.`),
      );
    } catch {
      const row = el("tr");
      const cell = el("td", "The server did not answer just now. The rules on this page do not depend on it.");
      cell.colSpan = 2;
      row.append(cell);
      find("#tool-rows").replaceChildren(row);
    }
  }
}
