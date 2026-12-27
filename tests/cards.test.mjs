// The cards that let other agents and directories find the three sites. Each rule checked here
// is one a reader applies: the A2A agent card, AI Catalog 0.9, MCP's server card (SEP-2127)
// and the checks the NANDA Index runs when a catalog is registered.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { cardsFor, LOCAL } from "../scripts/cards.mjs";
import { HANDSHAKE_VERSIONS, PROTOCOL_VERSIONS, SERVER_INFO, STATELESS_VERSIONS } from "../services/desk/identity.mjs";
import { answerMessage } from "../services/desk/protocol.mjs";
import { mcpRequest } from "../shared/mcp_request.mjs";
import { respond } from "../services/desk/site.mjs";
import { answer } from "../services/lambda_adapter.mjs";
import { serveStatic } from "../services/static.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITES = ["tally", "sponsor", "desk"];
const HOSTED = { tally: "https://tally.example.org", sponsor: "https://sponsor.example.org", desk: "https://desk.example.org" };
const AGENT = "application/a2a-agent-card+json";
const MCP = "application/mcp-server-card+json";
const read = async (site, name, origins = HOSTED) => JSON.parse((await cardsFor(site, origins))[name]);
const filled = (value) => typeof value === "string" && value.trim().length > 0;
const sha = (text) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

test("each site has a complete A2A agent card for the network it really publishes", async () => {
  for (const site of SITES) {
    const card = await read(site, ".well-known/agent-card.json");
    for (const field of ["name", "description", "version"]) assert.ok(filled(card[field]), `${site} ${field}`);
    assert.equal(typeof card.capabilities, "object");
    for (const modes of [card.defaultInputModes, card.defaultOutputModes]) assert.ok(modes.length && modes.every(filled));
    assert.ok(card.supportedInterfaces.length);
    for (const { url, protocolBinding, protocolVersion } of card.supportedInterfaces) {
      assert.ok(filled(protocolBinding) && filled(protocolVersion));
      assert.equal(new URL(url).origin, HOSTED[site]);
      // A caller adds ".network.json" to this address, so the file must be there.
      assert.ok(existsSync(join(root, "sites", site, `${new URL(url).pathname.slice(1)}.network.json`)), url);
    }
    const manifest = JSON.parse(readFileSync(join(root, "sites", site, "agent-manifest.json"), "utf8"));
    const queries = manifest.networks.flatMap((network) => network.sample_queries);
    assert.equal(new Set(card.skills.map((skill) => skill.id)).size, card.skills.length);
    for (const skill of card.skills) {
      assert.ok(filled(skill.id) && filled(skill.name) && filled(skill.description) && skill.tags.length, skill.id);
      for (const example of skill.examples ?? []) assert.ok(queries.includes(example), `${site}: "${example}" is not one of the network's own sample questions`);
    }
  }
  assert.match((await read("sponsor", ".well-known/agent-card.json")).description, /fictional/, "the made-up sponsor says so");
  assert.match((await read("desk", ".well-known/agent-card.json")).description, /separate from the USDA/);
});

test("the MCP server card follows MCP's rules and says what the server itself says", async () => {
  const card = await read("desk", "server-card.json");
  assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
  assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.equal(card.name, "org.example.desk/meal-pattern-desk");
  assert.ok(card.description.length >= 1 && card.description.length <= 100, `${card.description.length} characters`);
  assert.ok(card.title.length <= 100);
  assert.doesNotMatch(card.version, /[\^~<>=*x]/);
  assert.deepEqual(card.remotes, [{ type: "streamable-http", url: "https://desk.example.org/mcp", supportedProtocolVersions: PROTOCOL_VERSIONS }]);
  // Every version on the card is one the server answers to: each older one by a greeting, the newest by its own request.
  for (const protocolVersion of HANDSHAKE_VERSIONS) {
    const { serverInfo, ...hello } = answerMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion } }).body.result;
    assert.deepEqual([hello.protocolVersion, serverInfo.version, serverInfo.title], [protocolVersion, card.version, card.title]);
  }
  const { headers, message } = mcpRequest({ id: 1, method: "server/discover", clientInfo: { name: "t", version: "1" } });
  const found = answerMessage(message, Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]))).body.result;
  assert.deepEqual(found.supportedVersions, STATELESS_VERSIONS);
  assert.deepEqual([...STATELESS_VERSIONS, ...HANDSHAKE_VERSIONS], card.remotes[0].supportedProtocolVersions);
  // On this machine the host is an IPv6 address, which a card's name cannot hold.
  assert.equal((await read("desk", "server-card.json", LOCAL)).name, "localhost/meal-pattern-desk");
});

test("one catalog lists all four parts, each with a digest of the card it points to", async () => {
  const catalog = await read("tally", ".well-known/ai-catalog.json");
  assert.equal(catalog.specVersion, "0.9");
  assert.ok(filled(catalog.host.displayName));
  assert.equal(catalog.host.identifier, "tally.example.org");
  assert.deepEqual(catalog.entries.map((entry) => entry.type), [AGENT, AGENT, AGENT, MCP]);
  const files = Object.fromEntries(await Promise.all(SITES.map(async (site) => [site, await cardsFor(site, HOSTED)])));
  const behind = {
    "https://tally.example.org/.well-known/agent-card.json": files.tally[".well-known/agent-card.json"],
    "https://sponsor.example.org/.well-known/agent-card.json": files.sponsor[".well-known/agent-card.json"],
    "https://desk.example.org/.well-known/agent-card.json": files.desk[".well-known/agent-card.json"],
    "https://desk.example.org/mcp/server-card": files.desk["server-card.json"],
  };
  for (const site of SITES) {
    const { entries } = await read(site, ".well-known/ai-catalog.json");
    assert.equal(new Set(entries.map((entry) => entry.identifier)).size, entries.length);
    for (const entry of entries) {
      assert.match(entry.identifier, /^urn:air:[a-z0-9.-]+:[a-z0-9-]+:(agent|mcp)$/);
      assert.ok(entry.identifier.startsWith(`urn:air:${new URL(entry.url).hostname}:`), "the publisher is the host the card is on");
      assert.equal(entry.data, undefined, "an entry has a url or data, never both");
      assert.equal(entry.digest, sha(behind[entry.url]), entry.url);
      assert.equal(entry.version, JSON.parse(behind[entry.url]).version);
      assert.ok(filled(entry.publisher.identifier) && filled(entry.publisher.displayName));
      for (const key of Object.keys(entry.extensions ?? {})) assert.ok(URL.canParse(key), "an extension's key is an address");
    }
  }
});

test("the files in the sites are the ones the script writes, and hosted cards name no local address", async () => {
  for (const site of SITES) {
    for (const [name, content] of Object.entries(await cardsFor(site, LOCAL))) assert.equal(readFileSync(join(root, "sites", site, name), "utf8"), content, `sites/${site}/${name}`);
    for (const [name, content] of Object.entries(await cardsFor(site, HOSTED))) assert.doesNotMatch(content, /127\.0\.0\.1|localhost|\[::1\]/, `${site} ${name}`);
  }
});

test("any site may read the cards, and each is sent with its own type", async () => {
  for (const site of SITES) {
    const folder = join(root, "sites", site);
    const card = await serveStatic({ method: "GET", path: "/.well-known/agent-card.json" }, folder);
    const catalog = await serveStatic({ method: "GET", path: "/.well-known/ai-catalog.json" }, folder);
    for (const reply of [card, catalog]) {
      assert.equal(reply.status, 200, site);
      assert.equal(reply.headers["Access-Control-Allow-Origin"], "*", site);
    }
    assert.equal(catalog.headers["Content-Type"], "application/ai-catalog+json");
    assert.match(readFileSync(join(folder, "index.html"), "utf8"), /<link rel="ai-catalog" href="\.well-known\/ai-catalog\.json">/, site);
  }
  const ask = (method, headers = {}) => respond({ method, path: "/mcp/server-card", headers });
  const reply = await ask("GET");
  assert.equal(reply.status, 200);
  assert.equal(reply.headers["Content-Type"], MCP);
  assert.equal(reply.headers["Access-Control-Allow-Origin"], "*");
  assert.equal(reply.headers["Access-Control-Expose-Headers"], "ETag");
  assert.equal(JSON.parse(reply.body).version, SERVER_INFO.version);
  assert.equal((await ask("GET", { "if-none-match": reply.headers.ETag })).status, 304);
  assert.equal((await ask("HEAD")).body, "");
  assert.equal((await ask("OPTIONS")).status, 204);
  assert.equal((await ask("POST")).status, 405);
  // Through Lambda it stays readable text, so a proxy or a log can show it.
  const sent = await answer({ rawPath: "/mcp/server-card", requestContext: { http: { method: "GET" } } }, (request) => respond(request));
  assert.equal(sent.isBase64Encoded, false);
  assert.equal(sent.body, reply.body);
});
