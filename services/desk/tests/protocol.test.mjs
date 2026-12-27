// The stateless generation of MCP (2026-07-28) on the Desk's server, beside the older one.
// Each request here is written by shared/mcp_request.mjs, as the pages write theirs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { FIELD, mcpRequest, PROTOCOL } from "../../../shared/mcp_request.mjs";
import { PROTOCOL_VERSIONS, SERVER_INFO, STATELESS_VERSIONS } from "../identity.mjs";
import { handler } from "../lambda.mjs";
import { TALLY_VIEW } from "../library.mjs";
import { listTools } from "../mcp.mjs";
import { respond } from "../site.mjs";

const clientInfo = { name: "test", version: "1" };
const lower = (headers) => Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

/** POST one written request. `change` may alter its headers and its message first. */
async function ask(method, params, change = () => {}) {
  const request = mcpRequest({ id: 1, method, params, clientInfo });
  change(request);
  const answer = await respond({ method: "POST", path: "/mcp", body: JSON.stringify(request.message), headers: lower(request.headers) });
  const { result, error } = JSON.parse(answer.body);
  return { status: answer.status, result, error };
}
const VERSION = { name: "rule_version", arguments: {} };

test("one request gets a tool's answer, with no greeting before it", async () => {
  const { status, result } = await ask("tools/call", VERSION);
  assert.equal(status, 200);
  assert.equal(result.resultType, "complete");
  assert.equal(result.structuredContent.mealPattern.version, "2026-12");
  assert.deepEqual(result._meta, { [`${FIELD}serverInfo`]: SERVER_INFO });
  // A tool's answer depends on what was asked, so it carries no word on keeping it.
  assert.equal(result.ttlMs, undefined);
});

test("server/discover says what the server is, what it speaks and what it offers", async () => {
  const { status, result } = await ask("server/discover");
  assert.equal(status, 200);
  assert.deepEqual(result.supportedVersions, STATELESS_VERSIONS);
  assert.ok(result.supportedVersions.includes(PROTOCOL));
  assert.deepEqual(Object.keys(result.capabilities).sort(), ["extensions", "prompts", "resources", "tools"]);
  assert.match(result.instructions, /not an official USDA service/);
  assert.deepEqual([result.resultType, result.cacheScope, result._meta[`${FIELD}serverInfo`].name], ["complete", "public", "meal-pattern-desk"]);
});

test("each list and each file says how long it may be kept", async () => {
  const asks = [["tools/list"], ["prompts/list"], ["resources/list"], ["resources/templates/list"], ["resources/read", { uri: TALLY_VIEW }]];
  for (const [method, params] of asks) {
    const { status, result } = await ask(method, params);
    assert.equal(status, 200, method);
    assert.deepEqual([result.resultType, result.ttlMs, result.cacheScope], ["complete", 300000, "public"], method);
  }
  assert.deepEqual((await ask("tools/list")).result.tools, listTools());
});

test("headers and body must say the same thing", async () => {
  const wrong = [
    ["no version header", ({ headers }) => delete headers["MCP-Protocol-Version"]],
    ["another version", ({ headers }) => { headers["MCP-Protocol-Version"] = "2025-11-25"; }],
    ["no method header", ({ headers }) => delete headers["Mcp-Method"]],
    ["another method", ({ headers }) => { headers["Mcp-Method"] = "tools/list"; }],
    ["no name header", ({ headers }) => delete headers["Mcp-Name"]],
    ["another tool", ({ headers }) => { headers["Mcp-Name"] = "claim_day"; }],
    ["another tool, encoded", ({ headers }) => { headers["Mcp-Name"] = `=?base64?${Buffer.from("claim_day").toString("base64")}?=`; }],
    ["no name in the body", ({ message }) => delete message.params.name],
  ];
  for (const [what, change] of wrong) {
    const { status, error } = await ask("tools/call", VERSION, change);
    assert.deepEqual([status, error?.code], [400, -32020], what);
    assert.match(error.message, /^Header mismatch: M/, what);
  }
  const encoded = await ask("tools/call", VERSION, ({ headers }) => { headers["Mcp-Name"] = `=?base64?${Buffer.from("rule_version").toString("base64")}?=`; });
  assert.equal(encoded.status, 200);
});

test("a version the server does not speak is refused with the ones it does", async () => {
  const { status, error } = await ask("tools/list", {}, ({ headers, message }) => {
    headers["MCP-Protocol-Version"] = "2031-01-01";
    message.params._meta[`${FIELD}protocolVersion`] = "2031-01-01";
  });
  assert.deepEqual([status, error.code, error.data], [400, -32022, { supported: PROTOCOL_VERSIONS, requested: "2031-01-01" }]);
  // An older client that names an unknown version in its header hears the same.
  const older = await respond({ method: "POST", path: "/mcp", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }), headers: { "mcp-protocol-version": "1999-01-01" } });
  assert.deepEqual([older.status, JSON.parse(older.body).error.code], [400, -32022]);
});

test("a request that leaves out who is asking is refused", async () => {
  for (const field of ["protocolVersion", "clientCapabilities"]) {
    const { status, error } = await ask("tools/list", {}, ({ message }) => delete message.params._meta[`${FIELD}${field}`]);
    assert.deepEqual([status, error.code], [400, -32602], field);
    assert.ok(error.message.includes(field));
  }
  // The client's own name is only recommended.
  assert.equal((await ask("tools/list", {}, ({ message }) => delete message.params._meta[`${FIELD}clientInfo`])).status, 200);
});

test("a method this generation does not have is not found, and the older one still has it", async () => {
  for (const method of ["ping", "logging/setLevel", "constructor", "__proto__"]) {
    const { status, error } = await ask(method);
    assert.deepEqual([status, error.code], [404, -32601], method);
  }
  const older = (method, params, headers = {}) => respond({ method: "POST", path: "/mcp", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), headers });
  assert.deepEqual(JSON.parse((await older("ping")).body).result, {});
  // A greeting is always the older generation, whatever its header says.
  const hello = JSON.parse((await older("initialize", { protocolVersion: "2025-06-18" }, { "mcp-protocol-version": PROTOCOL })).body).result;
  assert.deepEqual([hello.protocolVersion, hello.resultType], ["2025-06-18", undefined]);
  const then = JSON.parse((await older("tools/call", VERSION, { "mcp-protocol-version": "2025-06-18" })).body).result;
  assert.deepEqual([then.resultType, then._meta, then.isError], [undefined, undefined, false]);
});

test("what a method itself refuses is an answer, in both generations", async () => {
  assert.deepEqual((({ status, error }) => [status, error.code])(await ask("tools/call", { name: "delete_everything", arguments: {} })), [200, -32602]);
  assert.deepEqual((({ status, error }) => [status, error.code])(await ask("resources/read", { uri: "file:///etc/passwd" })), [200, -32602]);
  const { status, result } = await ask("tools/call", { name: "meal_pattern", arguments: { mealType: "brunch" } });
  assert.deepEqual([status, result.isError, result.resultType], [200, true, "complete"]);
});

test("a browser may send every header a stateless request has", async () => {
  const { headers } = await respond({ method: "OPTIONS", path: "/mcp" });
  const allowed = headers["Access-Control-Allow-Headers"].split(", ");
  for (const name of Object.keys(mcpRequest({ id: 1, method: "tools/call", params: VERSION, clientInfo }).headers)) assert.ok(allowed.includes(name.toLowerCase()), name);
});

test("the Lambda function passes the headers on", async () => {
  const { headers, message } = mcpRequest({ id: 9, method: "tools/call", params: VERSION, clientInfo });
  const event = (sent) => ({ version: "2.0", rawPath: "/mcp", requestContext: { http: { method: "POST" } }, body: JSON.stringify(message), headers: sent });
  assert.equal(JSON.parse((await handler(event(lower(headers)))).body).result.resultType, "complete");
  assert.equal((await handler(event({}))).statusCode, 400);
});
