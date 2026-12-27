// Offers a page's tools to the assistant built into the visitor's browser, through WebMCP
// (https://developer.chrome.com/docs/ai/webmcp). For any site made with the agentic-web runtime,
// and for any page beside an MCP server:
//
//   offerActions(engine);   the actions the page's own agents may call
//   offerServer(rpc);       the tools an MCP server lists
//
// The browser's assistant comes in by the door the page's own agents use, the runtime's action
// registry. So every argument is checked against the action's schema, private context (sly_data)
// stays out of the answer, and a change waits until the visitor says yes on this page.
//
// A refusal is an answer too, {"ok":false,"reason":"…"}: when a tool throws, Chrome tells the
// assistant only that it failed.

/** The browser's list of tools. Chrome 149 has it on navigator, later versions on document. */
const browserTools = () => globalThis.document?.modelContext ?? globalThis.navigator?.modelContext;

const refusal = (reason) => JSON.stringify({ ok: false, reason });

/** Whole sentences, as many as fit. The first one always stays. */
export function fit(text, limit) {
  const [first, ...rest] = text.split(/(?<=[.!?])\s+/);
  let short = first;
  for (const sentence of rest) {
    if (short.length + 1 + sentence.length > limit) break;
    short += ` ${sentence}`;
  }
  return short;
}

/**
 * Put tools on the browser's list. The descriptions are cut to the lengths Chrome advises: 500
 * characters for a tool and 150 for each field.
 *
 * :param tools: Each with name, title, description, inputSchema, reads (true when it changes
 *     nothing) and answer(input), which gives a string.
 * :param options.signal: Takes them off the list when it aborts.
 * :return: The names offered. Empty in a browser without WebMCP.
 */
async function offer(tools, { signal } = {}) {
  for (const { name, title, description, inputSchema, reads, answer } of tools) {
    await browserTools().registerTool({
      name,
      title: title ?? name[0].toUpperCase() + name.slice(1).replaceAll("_", " "),
      description: fit(description, 500),
      inputSchema: JSON.parse(JSON.stringify(inputSchema), (key, value) => (key === "description" && typeof value === "string" ? fit(value, 150) : value)),
      annotations: { readOnlyHint: reads },
      execute: async (input) => {
        try {
          return await answer(input ?? {});
        } catch (error) {
          return refusal(error.message);
        }
      },
    }, signal && { signal });
  }
  return tools.map(({ name }) => name);
}

/**
 * Offer the actions this page's own agents may call, as agent-manifest.json lists them.
 *
 * :param engine: The runtime's engine, from boot().
 */
export async function offerActions(engine, options) {
  if (!browserTools()) return [];
  const { base, network, manifest } = engine.top;
  const mayCall = (action) => manifest.actions?.agentTools?.includes(action.name);
  const ask = (items) => items.every(({ effect }) => effect === "read") || engine.askVisitor(() => engine.onActionConfirm(items));
  const tools = engine.actions.catalog({ base, network: network.name }).filter(mayCall).map(({ ref, name, description, inputSchema, effect }) => ({
    name, description, inputSchema, reads: effect === "read",
    answer: async (input) => {
      const plan = engine.actions.prepare({ kind: "action", action: ref, arguments: input });
      const [receipt] = (await engine.actions.execute(plan, ask, crypto.randomUUID())) ?? [];
      engine.trace.note("browser_assistant", { action: name, status: receipt?.status ?? "declined" });
      if (!receipt) return refusal("The visitor said no, so nothing changed.");
      return receipt.status === "succeeded" ? JSON.stringify(receipt.result) : refusal(receipt.error);
    },
  }));
  return offer(tools, options);
}

/**
 * Offer the tools of an MCP server.
 *
 * :param rpc: Sends one request, (method, params), and gives the server's JSON-RPC answer.
 */
export async function offerServer(rpc, options) {
  if (!browserTools()) return [];
  const { result: { tools } } = await rpc("tools/list");
  return offer(tools.map(({ name, title, description, inputSchema, annotations }) => ({
    name, title, description, inputSchema, reads: annotations?.readOnlyHint === true,
    answer: async (input) => {
      const { result, error } = await rpc("tools/call", { name, arguments: input });
      const words = error?.message ?? result.content.map(({ text }) => text ?? "").join("\n");
      return error || result.isError ? refusal(words) : words;
    },
  })), options);
}
