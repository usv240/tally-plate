// The receipt of one answer: who worked on it, what code decided, what the visitor agreed to
// and what was stopped. It is read from the runtime's own trace, so it lists what happened.
//
// Edit this file in shared/ui/. The three sites use it beside their chats. Importing it touches
// no document, because Node tests import site.js, which imports this.

/** The events of the newest question, from its start on. */
export function lastTurn(events) {
  const at = events.findLastIndex((event) => event.kind === "run" && event.phase === "start");
  return at < 0 ? [] : events.slice(at);
}

const readable = (name) => String(name).replace(/^(website|mcp)_/, "").replaceAll("_", " ");
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Add one to the count of a name under a place, keeping the order they first came in. */
function count(list, what, where) {
  const known = list.find((one) => one.what === what && one.where === where);
  if (known) known.times += 1;
  else list.push({ what, where, times: 1 });
}

/**
 * What the model calls among some events cost. Otari and OpenRouter send the price with each answer.
 *
 * :param events: The trace's events.
 * :return: Dollars, or null when no model was called or one answer came without its price.
 */
export function spent(events) {
  const prices = events
    .filter((event) => event.kind === "model_call" && event.phase === "end" && !event.mock && event.status !== "error")
    .map(({ usage }) => Number(usage?.cost_usd ?? usage?.cost ?? NaN));
  return prices.length && prices.every(Number.isFinite) ? prices.reduce((sum, price) => sum + price, 0) : null;
}

/** What a tool's result says is at stake, such as a lunch and 19.86 dollars, or null. */
function worthOf(result) {
  if (result?.payment?.amount > 0) return { what: result.mealType, amount: result.payment.amount };
  if (result?.filing?.ready) return { what: `${result.monthName} claim`, amount: result.total };
  return null;
}

/**
 * Sum up one turn.
 *
 * :param events: The turn's trace events, from lastTurn().
 * :param here: This page's host. Agents and tools on it are said to be on "this page".
 * :param names: Names of other sites by host, for a site that no event names.
 * :return: Plain data: {question, running, asking, by, agents, decided, answers, contacted,
 *   sealed, stopped, drawn, workMs, waitedMs, modelCalls, tokens, costUsd, worth}. asking names the
 *   site a card on screen asks about, or is empty. costUsd is null when it is not known.
 */
export function summarize(events, { here = "", names = {} } = {}) {
  const label = { ...names };
  for (const event of events) {
    if (/^visitor_(asked|answer)$/.test(event.kind) && event.peerLabel) label[event.peerOrigin] = event.peerLabel;
    if (event.kind === "remote_call" && event.brand) label[event.peerOrigin] ??= event.brand;
  }
  const place = (host) => (!host || host === here ? "this page" : label[host] || host);
  const out = {
    question: events[0]?.input ?? "", running: events.length > 0, asking: "", by: { script: false, models: [], routers: [] },
    agents: [], decided: [], answers: [], contacted: [], sealed: [], stopped: [], drawn: [], workMs: 0, waitedMs: 0, modelCalls: 0, tokens: 0, costUsd: spent(events), worth: null,
  };
  const stop = (reason) => {
    const said = String(reason || "").trim();
    if (said && !out.stopped.includes(said)) out.stopped.push(said);
  };
  const add = (list, value) => {
    if (value && !list.includes(value)) list.push(value);
  };
  const windows = [];

  for (const event of events) {
    const ended = event.phase === "end";
    if (event.kind === "agent" && event.phase === "start") {
      count(out.agents, sentence(readable(event.agent)), place(event.origin));
    } else if (event.kind === "model_call" && ended) {
      out.modelCalls += 1;
      const used = event.usage;
      out.tokens += used?.total_tokens ?? (used?.prompt_tokens ?? 0) + (used?.completion_tokens ?? 0);
      if (event.mock) out.by.script = true;
      else {
        add(out.by.models, event.respModel || event.model);
        add(out.by.routers, label[event.routerHost] || event.routerHost);
      }
    } else if (event.kind === "tool" && ended) {
      if (event.status === "error") stop(event.error);
      else if (event.toolKind === "MCP" && /^MCP tool error: /.test(event.resultPreview)) stop(event.resultPreview.slice(16));
      if (event.toolKind !== "website") continue;
      count(out.decided, readable(event.tool), place(event.origin));
      // An action that opened a partner's window took as long as the visitor did there.
      if (windows.some((at) => at >= event.startedAt && at <= event.t)) out.waitedMs += event.t - event.startedAt;
    } else if (event.kind === "mcp_call" && ended) {
      add(out.contacted, place(event.peerOrigin));
      if (event.status === "error") stop(event.error);
      else if (event.method === "tools/call") count(out.decided, readable(event.args?.name ?? "tool"), `${place(event.peerOrigin)} over MCP`);
    } else if (event.kind === "remote_call" && event.phase === "start") {
      add(out.contacted, place(event.peerOrigin));
    } else if (event.kind === "visitor_asked") {
      out.asking = place(event.peerOrigin);
    } else if (event.kind === "visitor_answer") {
      out.asking = "";
      const yes = event.decision === "allow" || event.decision === "always";
      count(out.answers, yes ? "Yes" : "No", place(event.peerOrigin));
      out.waitedMs += event.waitedMs || 0;
    } else if (event.kind === "visitor_window") {
      windows.push(event.t);
    } else if (event.kind === "sly_data_written" || event.kind === "sly_data_accepted") {
      for (const key of event.keys || []) add(out.sealed, key);
    } else if (event.kind === "agent_result" && place(event.origin) === "this page") {
      // The front agent finishes last, so the last answer of this page is the one on screen.
      out.drawn = [...new Set((event.presentation?.components ?? []).map((part) => part.kind))];
    } else if (event.kind === "worth_by_code") {
      out.worth = { what: event.what, amount: event.amount };
    } else if (event.kind === "refused_by_code") {
      stop(event.reason);
    } else if (event.kind === "composition_limit" || event.kind === "composition_skip") {
      stop(sentence(event.reason || ""));
    } else if (event.kind === "run" && ended) {
      out.running = false;
      out.asking = "";
      if (event.status === "error") stop(event.error);
      out.workMs = Math.max(0, event.t - events[0].t - out.waitedMs);
    }
  }
  return out;
}

const seconds = (ms) => (ms < 950 ? `${Math.max(1, Math.round(ms / 10) * 10)} ms` : `${(ms / 1000).toFixed(1)} seconds`);
/** A price in words. It is counted in millionths, as providers do, so that a half always rounds up. */
export function dollars(usd) {
  if (usd > 0 && usd < 0.0001) return "under $0.0001";
  const places = usd > 0 && usd < 0.1 ? 4 : 2;
  const millionths = Math.round(usd * 1e6);
  return `$${(Math.round(millionths / 10 ** (6 - places)) / 10 ** places).toFixed(places)}`;
}

const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");

/** One line for each place, such as "Tally assistant and Claim clerk, on this page". */
function byPlace(entries, times = true) {
  const places = new Map();
  for (const { what, where, times: n } of entries) places.set(where, [...(places.get(where) ?? []), times && n > 1 ? `${what} (${n} times)` : what]);
  return [...places].map(([where, whats]) => `${sentence(list(whats))}, ${where === "this page" ? "on this page" : `from ${where}`}.`);
}

/**
 * The receipt as rows to draw: {name, about, lines, wide}. A row with `about` gets an (i) note.
 * Pure text, so tests can read it.
 */
export function rows(sum) {
  const { by, answers, contacted } = sum;
  const answered = by.models.length
    ? [`${list(by.models)}, through ${list(by.routers)}, on your key.`]
    : by.script ? ["The demo script, standing in for a model."] : [];
  const said = answers.map(({ what, where, times }) => `${what} to ${where}${times > 1 ? `, ${times} times` : ""}.`);
  const early = contacted.filter((site) => site !== "this page" && !answers.some((one) => one.where === site));
  if (early.length) said.push(`Always allowed from earlier: ${list(early)}.`);
  if (sum.asking) said.push(`The card in the chat asks about ${sum.asking}. Nothing goes there until you answer.`);
  const out = [
    { name: "Answered by", lines: answered },
    { name: "Agents that worked", about: "An agent here is a set of instructions and a short list of tools, in a Neuro SAN network. Each one can use only the tools it was given.", lines: byPlace(sum.agents, false) },
    { name: "Worked out by code", about: "Verdicts, counts and amounts come from these tools, which are plain code. A model chooses which one to call.", lines: byPlace(sum.decided) },
    { name: "You said", about: "Before a question goes to another site, a card shows it to you and waits for your answer.", lines: said.length ? said : ["No partner site was contacted."] },
    { name: "Sealed from every model", about: "These values travel beside the conversation in Neuro SAN's private context, sly_data. No model can read or change them.", lines: sum.sealed.length ? [`The numbers in “${sum.sealed.map(readable).join("”, “")}”.`] : [] },
    { name: "Drawn with CRUSE", about: "The assistant can answer with a choice, a form, a table or a chart. The runtime checks each one before it is drawn.", lines: sum.drawn.length ? [`${sentence(list(sum.drawn.map((kind) => `a ${kind}`)))}.`] : [] },
    { name: "Stopped", lines: sum.stopped, wide: true },
  ];
  if (!sum.running && sum.modelCalls) {
    const waited = sum.waitedMs > 400 ? `, plus ${seconds(sum.waitedMs)} waiting for you` : "";
    const tokens = sum.tokens ? ` and ${sum.tokens.toLocaleString("en-US")} tokens` : "";
    const took = { name: "What it took", lines: [`${sentence(seconds(sum.workMs))} of work${waited}.`, `${some(sum.modelCalls, by.models.length ? "model call" : "script step")}${tokens}.`] };
    if (sum.costUsd !== null) {
      took.about = "Your provider sends the price with each answer, and this page adds them up.";
      took.lines.push(`It cost ${dollars(sum.costUsd)}${sum.visitUsd > sum.costUsd ? `, and ${dollars(sum.visitUsd)} so far this visit` : ""}.`);
      if (sum.worth) took.lines.push(`The ${sum.worth.what} is worth $${sum.worth.amount.toFixed(2)}.`);
    }
    out.push(took);
  }
  return out.filter((row) => row.lines.length);
}

// Fields that could hold a credential. The visitor's own key is also taken out wherever it stands.
const PRIVATE_FIELD = /^(authorization|api[-_]?key|key|token|backend_token|secret|password)$/i;

/** The turn's trace as a file, with anything that could be a credential left out. */
export function traceFile(events, key = "") {
  const text = JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), events }, (name, value) => (PRIVATE_FIELD.test(name) && typeof value === "string" ? "(left out)" : value), 2);
  return key.length > 6 && key !== "demo" ? text.replaceAll(key, "(left out)") : text;
}

/** Draws the receipt into #receipt and keeps it up to date while the agents work. */
export class Receipt {
  /**
   * :param engine: The runtime's engine, whose trace is read.
   * :param names: Names of other sites by host, or a function that gives them, when they can change.
   * :param more: Gives a site's own rows for a turn's events. A row may hold `links` in place of `lines`.
   */
  static start(engine, names = {}, more = () => []) {
    const box = document.querySelector("#receipt");
    if (!box) return;
    Receipt.engine = engine;
    Receipt.names = names;
    Receipt.more = more;
    Receipt.box = box;
    Receipt.watchWindows(engine.trace);
    Receipt.watchActions(engine);
    let waiting = false;
    engine.trace.addEventListener("event", () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        Receipt.draw();
      });
    });
  }

  /** Note when the visitor opens a partner's window, so that time counts as the visitor's. */
  static watchWindows(trace) {
    const open = window.open.bind(window);
    window.open = (url, ...rest) => {
      const opened = open(url, ...rest);
      if (opened && url) trace.note("visitor_window", { peerOrigin: new URL(url, document.baseURI).host });
      return opened;
    };
  }

  /** Note each refusal in full, and what is at stake. The trace itself keeps only the start of a tool's result. */
  static watchActions(engine) {
    const execute = engine.actions.execute.bind(engine.actions);
    engine.actions.execute = async (...asked) => {
      const receipts = await execute(...asked);
      for (const { result, error } of receipts ?? []) {
        const reason = result?.ok === false ? result.reason : error;
        if (reason) engine.trace.note("refused_by_code", { reason: String(reason) });
        const worth = worthOf(result);
        if (worth) engine.trace.note("worth_by_code", worth);
      }
      return receipts;
    };
  }

  static async draw() {
    const events = lastTurn(Receipt.engine.trace.events);
    if (!events.length) return;
    const { buildTip, download, el } = await import("./ui.js");
    const sum = summarize(events, { here: location.host, names: typeof Receipt.names === "function" ? Receipt.names() : Receipt.names });
    sum.visitUsd = spent(Receipt.engine.trace.events);
    const grid = el("dl");
    const all = rows(sum);
    // What code worked out comes first, then what it worked from.
    all.splice(all.findIndex((row) => row.name === "You said"), 0, ...Receipt.more(events));
    for (const { name, about, lines = [], links = [], wide } of all) {
      const part = el("div", undefined, wide ? "wide" : "");
      const term = el("dt", name);
      if (about) term.append(buildTip(name.toLowerCase(), about));
      part.append(term, ...lines.map((line) => el("dd", line)), ...links.map(({ href, text }) => {
        const link = el("a", text);
        link.href = href;
        const line = el("dd");
        line.append(link);
        return line;
      }));
      grid.append(part);
    }
    const save = el("button", "Download this trace", "plain");
    save.type = "button";
    save.addEventListener("click", () => download("agent-trace.json", traceFile(events, Receipt.engine.byokKey), "application/json"));
    const head = el("div", undefined, "receipt-head");
    head.append(el("h3", sum.asking ? "Waiting for you" : sum.running ? "Working on it" : "The receipt"), ...(sum.running ? [] : [save]));
    const asked = `“${sum.question.slice(0, 140)}${sum.question.length > 140 ? "…" : ""}”`;
    Receipt.box.replaceChildren(head, el("p", asked, "receipt-question"), grid);
  }
}
