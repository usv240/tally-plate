// The door for the browser's own assistant, with a stand-in for the browser's list of tools.
// evals/webmcp.mjs checks the same door against Chrome's own list.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { ActionRegistry } from "../../sites/tally/runtime/actions.js";
import { fit, offerActions, offerServer } from "../webmcp.mjs";

const scope = { base: "https://home.test/", network: "tally" };
const READ = {
  name: "check_meal",
  description: "Decide whether a plate is a meal. Changes nothing.",
  effect: "read",
  inputSchema: { type: "object", additionalProperties: false, required: ["food"], properties: { food: { type: "string", maxLength: 40, description: `One food. ${"More about foods. ".repeat(12)}` } } },
  slyData: { writes: ["claim"] },
  execute: ({ food }) => ({ paid: food === "milk", sly_data: { claim: { provider: "NC-0417" } } }),
};
const refused = async (answer) => {
  const { ok, reason } = JSON.parse(await answer);
  assert.equal(ok, false);
  return reason;
};
const empty = { type: "object", additionalProperties: false, properties: {} };

/** A stand-in for the runtime's engine around the runtime's real registry. */
function engineWith(definitions, { yes = true, agentTools = definitions.map(({ name }) => name) } = {}) {
  const actions = new ActionRegistry();
  definitions.forEach((definition) => actions.register(scope, definition));
  const engine = {
    actions, asked: [], notes: [],
    top: { base: scope.base, network: { name: scope.network }, manifest: { actions: { agentTools } } },
    askVisitor: (ask) => ask(),
    onActionConfirm: (items) => (engine.asked.push(items), yes),
    trace: { note: (kind, data) => engine.notes.push([kind, data]) },
  };
  return engine;
}

/** Give this process a browser's list of tools. */
function browser(home = (globalThis.document = {})) {
  const tools = new Map();
  home.modelContext = { registerTool: async (tool, options) => void tools.set(tool.name, { ...tool, options }) };
  return tools;
}

afterEach(() => {
  delete globalThis.document;
  delete globalThis.navigator.modelContext;
});

test("a browser without WebMCP is offered nothing, and no server is asked", async () => {
  assert.deepEqual(await offerActions(engineWith([READ])), []);
  assert.deepEqual(await offerServer(() => assert.fail("asked the server")), []);
});

test("the browser's assistant gets the page's own actions, and only those its agents may call", async () => {
  const tools = browser();
  const engine = engineWith([READ, { ...READ, name: "inner_step" }], { agentTools: ["check_meal"] });
  assert.deepEqual(await offerActions(engine), ["check_meal"]);
  const tool = tools.get("check_meal");
  assert.equal(tool.title, "Check meal");
  assert.deepEqual(tool.annotations, { readOnlyHint: true });
  assert.ok(tool.inputSchema.properties.food.description.length <= 150);
  assert.equal(JSON.parse(await tool.execute({ food: "milk" })).paid, true);
  assert.deepEqual(engine.asked, []);
  assert.deepEqual(engine.notes, [["browser_assistant", { action: "check_meal", status: "succeeded" }]]);
});

test("the list is found where Chrome 149 had it", async () => {
  const tools = browser(globalThis.navigator);
  await offerActions(engineWith([READ]));
  assert.deepEqual([...tools.keys()], ["check_meal"]);
});

test("private context never reaches the browser's assistant", async () => {
  const tools = browser();
  await offerActions(engineWith([READ]));
  assert.equal(await tools.get("check_meal").execute({ food: "juice" }), '{"paid":false}');
});

test("arguments that do not fit the schema are refused before the action runs", async () => {
  const tools = browser();
  await offerActions(engineWith([{ ...READ, execute: () => assert.fail("ran") }]));
  const { execute } = tools.get("check_meal");
  assert.match(await refused(execute({ food: 7 })), /Invalid/);
  assert.match(await refused(execute({})), /Missing arguments\.food/);
  assert.ok(await refused(execute({ food: "milk", admin: true })));
});

test("a change waits for the visitor, and a no changes nothing", async () => {
  let logged = 0;
  const write = { name: "log_meal", description: "Log it.", effect: "write", inputSchema: empty, execute: () => ({ logged: (logged += 1) }) };
  const tools = browser();
  const engine = engineWith([write], { yes: false });
  await offerActions(engine);
  assert.deepEqual(tools.get("log_meal").annotations, { readOnlyHint: false });
  assert.match(await refused(tools.get("log_meal").execute()), /said no, so nothing changed/);
  assert.equal(logged, 0);
  assert.equal(engine.asked[0][0].action, "log_meal");
  engine.onActionConfirm = () => true;
  assert.equal(await tools.get("log_meal").execute(), '{"logged":1}');
});

test("an action that fails tells the assistant why", async () => {
  const tools = browser();
  await offerActions(engineWith([{ ...READ, execute: () => { throw new Error("December is still open."); } }]));
  assert.equal(await refused(tools.get("check_meal").execute({ food: "milk" })), "December is still open.");
});

test("an MCP server's tools are offered as the server lists them, and its refusals are passed on", async () => {
  const tools = browser();
  const asked = [];
  const rpc = async (method, params) => {
    asked.push([method, params]);
    if (method === "tools/list") return { result: { tools: [{ name: "meal_pattern", title: "What a meal needs", description: "The parts.", inputSchema: empty, annotations: { readOnlyHint: true } }, { name: "forget", description: "Clears it.", inputSchema: empty }] } };
    return params.name === "forget" ? { result: { isError: true, content: [{ type: "text", text: "Not today." }] } } : { result: { content: [{ type: "text", text: "Milk and more." }] } };
  };
  const { signal } = new AbortController();
  assert.deepEqual(await offerServer(rpc, { signal }), ["meal_pattern", "forget"]);
  const tool = tools.get("meal_pattern");
  assert.equal(tool.title, "What a meal needs");
  assert.equal(tool.options.signal, signal);
  assert.deepEqual([tool.annotations.readOnlyHint, tools.get("forget").annotations.readOnlyHint], [true, false]);
  assert.equal(await tool.execute({ mealType: "lunch" }), "Milk and more.");
  assert.deepEqual(asked.at(-1), ["tools/call", { name: "meal_pattern", arguments: { mealType: "lunch" } }]);
  assert.equal(await refused(tools.get("forget").execute()), "Not today.");
});

test("a description is cut between sentences, never inside one", () => {
  assert.equal(fit("One. Two is longer. Three.", 20), "One. Two is longer.");
  assert.equal(fit("A first sentence stays whole. Next.", 5), "A first sentence stays whole.");
  assert.equal(fit("Pays $3.31 each. Done.", 400), "Pays $3.31 each. Done.");
});
