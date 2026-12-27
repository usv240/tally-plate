// Meal Pattern Desk's MCP server against MCP's own client library, in both generations of the
// protocol, so that the two agree by test and not only by our reading of the specification.
//
// This project has no dependencies, so the library is not in it. Install it anywhere, and say where:
//
//   npm install --prefix <folder> @modelcontextprotocol/client
//   node evals/mcp_client.mjs --client <folder> [--desk <origin>]
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { argument, Checks } from "./browser.mjs";

const DESK = argument("desk", "http://[::1]:8085");
const folder = argument("client");
if (!folder) {
  console.error("Say where MCP's client library is: --client <folder>. The top of this file has the line that installs it.");
  process.exit(2);
}
const library = createRequire(join(resolve(folder), "from-here.js")).resolve("@modelcontextprotocol/client");
const { Client, StreamableHTTPClientTransport } = await import(pathToFileURL(library).href);

const LUNCH = { mealType: "lunch", items: ["milk", "chicken", "brown rice", "green beans"].map((name) => ({ name })) };
const WAYS = [
  ["An app that greets the server first", "legacy", ["legacy", "2025-11-25"]],
  ["An app of the stateless generation", { pin: "2026-07-28" }, ["modern", "2026-07-28"]],
  ["An app that finds out by itself", "auto", ["modern", "2026-07-28"]],
];

const checks = new Checks();
for (const [who, mode, expected] of WAYS) {
  let requests = 0;
  const counted = (...asked) => {
    requests += 1;
    return fetch(...asked);
  };
  const client = new Client({ name: "desk-check", version: "1.0.0" }, { versionNegotiation: { mode } });
  await checks.run(`${who} connects, and the two agree on ${expected[1]}.`, async () => {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${DESK}/mcp`), { fetch: counted }));
    assert.deepEqual([client.getProtocolEra(), client.getNegotiatedProtocolVersion()], expected);
    assert.equal(client.getServerVersion().title, "Meal Pattern Desk");
    assert.match(client.getInstructions(), /not an official USDA service/);
  });
  await checks.run(`${who} lists seven tools and gets a lunch checked.`, async () => {
    assert.equal((await client.listTools()).tools.length, 7);
    const { structuredContent, isError } = await client.callTool({ name: "check_components", arguments: LUNCH });
    assert.deepEqual([isError, structuredContent.reimbursable, structuredContent.missing], [false, false, ["fruit"]]);
    assert.equal(structuredContent.smallestFix, "Add apple slices and this lunch qualifies.");
  });
  await checks.run(`${who} reads the rules as files and takes a ready-made request.`, async () => {
    const { resources } = await client.listResources();
    for (const { uri } of resources) assert.ok((await client.readResource({ uri })).contents[0].text.length > 500, uri);
    const { prompts } = await client.listPrompts();
    assert.equal(prompts.length, 3);
    assert.equal((await client.getPrompt({ name: "check_my_week", arguments: { menu: "Mon lunch: milk, rice" } })).messages.length, 1);
  });
  await checks.run(`${who} is told what was wrong with a bad request.`, async () => {
    const refused = await client.callTool({ name: "meal_pattern", arguments: { mealType: "brunch" } });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /must be one of: breakfast/);
    await assert.rejects(client.callTool({ name: "delete_everything", arguments: {} }), /Unknown tool/);
    await assert.rejects(client.readResource({ uri: "file:///etc/passwd" }), /not found/i);
  });
  await client.close();
  console.log(`      ${requests} HTTP requests`);
}
process.exit(checks.report());
