// The hosting build: the three sites, built for three https addresses, still name each
// other correctly, name nothing on this machine, and answer from their Lambda handlers.
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { filesUnder } from "../scripts/preloads.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = join(root, "scripts", "build_deployment.mjs");
const TALLY = "https://tally-test.example.org";
const SPONSOR = "https://sponsor-test.example.org";
const DESK = "https://desk-test.example.org";
let out;

const build = (...args) => execFileSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const json = (...parts) => JSON.parse(readFileSync(join(out, ...parts), "utf8"));
const text = (...parts) => readFileSync(join(out, ...parts), "utf8");
const event = (method, rawPath, body, headers = {}) => ({ version: "2.0", rawPath, requestContext: { http: { method } }, body, headers });
const handlerOf = async (...parts) => (await import(pathToFileURL(join(out, ...parts)).href)).handler;

before(() => {
  out = mkdtempSync(join(tmpdir(), "tally-deploy-"));
  build("--out", out, "--tally", TALLY, "--sponsor", SPONSOR, "--desk", DESK);
});
after(() => rmSync(out, { recursive: true, force: true }));

test("the provider's site names the sponsor and the rulebook at their https addresses", () => {
  const manifest = json("tally-lambda", "sites", "tally", "agent-manifest.json");
  const network = json("tally-lambda", "sites", "tally", "tally_plate.network.json");
  assert.deepEqual(manifest.allowed_peers, [SPONSOR, DESK]);
  assert.deepEqual(network.link_labels, { [`${SPONSOR}/sponsor_desk`]: "Wren Hill Food Program", [`${DESK}/meal_pattern_desk`]: "Meal Pattern Desk" });
  const front = network.tools.find((t) => t.name === "tally_assistant");
  const clerk = network.tools.find((t) => t.name === "claim_clerk");
  assert.deepEqual(front.tools.filter((t) => /^https?:/.test(t)), [`${SPONSOR}/sponsor_desk`, `${DESK}/meal_pattern_desk`]);
  assert.deepEqual(clerk.tools.filter((t) => /^https?:/.test(t)), [`${SPONSOR}/sponsor_desk`]);
  // The tool names the instructions use come from the URL's path, so they are unchanged.
  assert.match(front.instructions, /ask sponsor_desk/);
  assert.match(front.instructions, /ask meal_pattern_desk/);
  assert.ok(text("tally-lambda", "sites", "tally", "script.js").includes(`page: "${SPONSOR}/"`));
  assert.equal(manifest.attachments.images, true);
});

test("the sponsor shares its actions with the provider's https address only, and reads the rulebook at its https address", async () => {
  // Ask the built bridge itself what it shares, and with whom.
  const bridge = await import(pathToFileURL(join(out, "sponsor-lambda", "sites", "sponsor", "bridge", "bridge-actions.js")).href);
  const shared = [];
  bridge.registerActions({ register: (definition) => shared.push(definition) });
  assert.deepEqual(shared.map((d) => d.name).sort(), ["file_claim", "get_claim_policy", "precheck_meal"]);
  for (const definition of shared) assert.deepEqual(definition.callerOrigins, definition.effect === "read" ? ["*"] : [TALLY], definition.name);
  const manifest = json("sponsor-lambda", "sites", "sponsor", "agent-manifest.json");
  const network = json("sponsor-lambda", "sites", "sponsor", "sponsor_desk.network.json");
  assert.deepEqual(manifest.allowed_peers, [DESK]);
  assert.deepEqual(network.tools.find((t) => t.name === "rulebook_clerk").tools.map((t) => t.url), [`${DESK}/mcp`]);
  assert.ok(text("sponsor-lambda", "sites", "sponsor", "js", "rulebook-check.js").includes(`static MCP_URL = "${DESK}/mcp";`));
});

test("the rulebook's own assistant uses the MCP server on its own https address", () => {
  const manifest = json("desk-lambda", "sites", "desk", "agent-manifest.json");
  const network = json("desk-lambda", "sites", "desk", "meal_pattern_desk.network.json");
  assert.deepEqual(manifest.allowed_peers, [DESK]);
  assert.equal(network.tools[0].tools.find((t) => typeof t === "object").url, `${DESK}/mcp`);
});

test("each package holds its own site and service code, and no tests", () => {
  for (const [site, others] of [["tally", ["sponsor", "desk"]], ["sponsor", ["tally", "desk"]], ["desk", ["tally", "sponsor"]]]) {
    assert.ok(existsSync(join(out, `${site}-lambda.zip`)), site);
    assert.ok(existsSync(join(out, `${site}-lambda`, "sites", site, "index.html")), site);
    assert.ok(!existsSync(join(out, `${site}-lambda`, "sites", site, "tests")), site);
    for (const other of others) assert.ok(!existsSync(join(out, `${site}-lambda`, "sites", other)), `${site} holds ${other}`);
  }
  // Only the Desk's package has the MCP server.
  assert.ok(existsSync(join(out, "desk-lambda", "services", "desk", "mcp.mjs")));
  assert.ok(!existsSync(join(out, "tally-lambda", "services", "desk")));
  assert.ok(!existsSync(join(out, "sponsor-lambda", "services", "desk")));
});

test("the two static sites answer from their handler, with the headers other sites need", async () => {
  for (const [site, network, mark] of [["tally", "tally_plate", "Tally Plate"], ["sponsor", "sponsor_desk", "Wren Hill Food Program"]]) {
    const handler = await handlerOf(`${site}-lambda`, "services", "static_lambda.mjs");
    const home = await handler(event("GET", "/"));
    assert.equal(home.statusCode, 200, site);
    assert.ok(home.body.includes(mark), site);
    for (const path of ["/agent-manifest.json", `/${network}.network.json`, "/links.json"]) {
      const reply = await handler(event("GET", path));
      assert.equal(reply.statusCode, 200, `${site} ${path}`);
      assert.equal(reply.headers["Access-Control-Allow-Origin"], "*", `${site} ${path}`);
    }
    const bridge = await handler(event("GET", "/bridge/action-bridge.html"));
    assert.equal(bridge.statusCode, 200, site);
    // Callers load the bridge in a frame, so nothing may forbid framing.
    assert.equal(bridge.headers["X-Frame-Options"], undefined);
    assert.doesNotMatch(bridge.headers["Content-Security-Policy"], /frame-ancestors/);
    assert.match((await handler(event("GET", "/runtime/sandbox-worker.js"))).headers["Content-Security-Policy"], /connect-src 'none'/);
    // Pages and public files are always fresh; scripts and styles are kept for five minutes.
    assert.equal(home.headers["Cache-Control"], "no-cache", site);
    assert.equal((await handler(event("GET", "/agent-manifest.json"))).headers["Cache-Control"], "no-cache", site);
    assert.equal((await handler(event("GET", `/${network}.network.json`))).headers["Cache-Control"], "no-cache", site);
    assert.equal((await handler(event("GET", "/runtime/engine.js"))).headers["Cache-Control"], "public, max-age=300", site);
    assert.equal((await handler(event("GET", "/shared/rules.mjs"))).headers["Cache-Control"], "public, max-age=300", site);
    assert.equal((await handler(event("GET", "/styles.css"))).headers["Cache-Control"], "public, max-age=300", site);
    // No MCP server and no way to write on a static site.
    assert.equal((await handler(event("POST", "/mcp", "{}"))).statusCode, 405, site);
    assert.equal((await handler(event("GET", "/mcp"))).statusCode, 404, site);
    assert.equal((await handler(event("GET", "/../services/static.mjs"))).statusCode, 404, site);
    assert.equal((await handler(event("GET", "/tests/page.test.mjs"))).statusCode, 404, site);
  }
});

test("the runtime's largest file goes out as the build packed it, and unpacks to the file itself", async () => {
  const { brotliDecompressSync } = await import("node:zlib");
  const handler = await handlerOf("tally-lambda", "services", "static_lambda.mjs");
  const file = readFileSync(join(out, "tally-lambda", "sites", "tally", "runtime", "generated", "agent-runner.bundle.js"));
  const packed = readFileSync(join(out, "tally-lambda", "packed", `${createHash("sha256").update(file).digest("hex")}.br`));
  const began = Date.now();
  const reply = await handler(event("GET", "/runtime/generated/agent-runner.bundle.js", "", { "accept-encoding": "gzip, deflate, br" }));
  assert.equal(reply.headers["Content-Encoding"], "br");
  assert.ok(Buffer.from(reply.body, "base64").equals(packed), "the reply is the file the build packed");
  assert.ok(brotliDecompressSync(packed).equals(file));
  assert.ok(packed.length < file.length / 5);
  // Packing it on the spot takes seconds on a function. Reading the packed file takes none.
  assert.ok(Date.now() - began < 1000, `took ${Date.now() - began} ms`);
  // The page itself is packed by the build too, though the server adds headers to it.
  const page = await handler(event("GET", "/", "", { "accept-encoding": "br" }));
  assert.ok(brotliDecompressSync(Buffer.from(page.body, "base64")).equals(readFileSync(join(out, "tally-lambda", "sites", "tally", "index.html"))));
});

test("each page is sent with the modules it will import, so a browser fetches them together", async () => {
  const linked = (reply) => [...(reply.headers.Link || "").matchAll(/<([^>]+)>; rel="modulepreload"/g)].map((m) => m[1]);
  const sponsor = await handlerOf("sponsor-lambda", "services", "static_lambda.mjs");
  const bridge = linked(await sponsor(event("GET", "/bridge/action-bridge.html")));
  // The bridge's whole chain: the runtime's bridge code, the action module its manifest names, and what those import.
  for (const url of ["/runtime/action-bridge.js", "/runtime/action-transport.js", "/runtime/web-crypto.js", "/bridge/bridge-actions.js", "/bridge/claim-window.js", "/js/sponsor-store.js", "/js/rulebook-check.js", "/shared/rules.mjs"]) {
    assert.ok(bridge.includes(url), `the sponsor's bridge page does not preload ${url}`);
  }
  // The bridge loads none of the chat's code, and the page preloads none of the parts loaded only on demand.
  assert.ok(!bridge.includes("/runtime/ui.js") && !bridge.includes("/runtime/engine.js"));
  const tally = await handlerOf("tally-lambda", "services", "static_lambda.mjs");
  const home = linked(await tally(event("GET", "/")));
  for (const url of ["/view.js", "/site.js", "/site-actions.js", "/runtime/index.js", "/runtime/engine.js", "/runtime/attachments.js", "/shared/rules.mjs"]) {
    assert.ok(home.includes(url), `the provider's page does not preload ${url}`);
  }
  assert.ok(!home.includes("/runtime/sandbox-worker.js"));
  assert.deepEqual(linked(await tally(event("GET", "/index.html"))), home);
  // Every module named is a file the site serves, named once, and only pages get the header.
  const desk = await handlerOf("desk-lambda", "services", "desk", "lambda.mjs");
  for (const [handler, path] of [[sponsor, "/bridge/action-bridge.html"], [sponsor, "/"], [tally, "/"], [tally, "/bridge/action-bridge.html"], [desk, "/"]]) {
    const urls = linked(await handler(event("GET", path)));
    assert.ok(urls.length >= 3, path);
    assert.equal(new Set(urls).size, urls.length, path);
    for (const url of urls) {
      const reply = await handler(event("GET", url));
      assert.equal(reply.statusCode, 200, `${path} preloads ${url}`);
      assert.match(reply.headers["Content-Type"], /^text\/javascript/, url);
      assert.equal(reply.headers.Link, undefined, url);
    }
  }
  assert.equal((await tally(event("GET", "/agent-manifest.json"))).headers.Link, undefined);
  // The list is not one of the site's files.
  assert.equal((await tally(event("GET", "/preload.json"))).statusCode, 404);
  assert.equal((await tally(event("GET", "/../preload.json"))).statusCode, 404);
});

test("the hosted sponsor page can make another sponsor's site, which works with the hosted ones", async () => {
  const handler = await handlerOf("sponsor-lambda", "services", "static_lambda.mjs");
  const get = async (path) => {
    const reply = await handler(event("GET", `/${path}`));
    assert.equal(reply.statusCode, 200, path);
    return Buffer.from(reply.body, reply.isBase64Encoded ? "base64" : "utf8");
  };
  // As the form does it: every file the list names, fetched from the hosted site itself.
  const names = JSON.parse(await get("kit/files.json"));
  const files = await Promise.all(names.map(async (name) => [name, await get(name)]));
  const { build: make } = await import(pathToFileURL(join(out, "sponsor-lambda", "sites", "sponsor", "kit", "sponsor-kit.mjs")).href);
  const made = await make(files, JSON.parse(await get("kit/green-gate.json")), { site: "https://green.example.org", tally: `${TALLY}/` });
  const saved = (name) => (typeof made.get(name) === "string" ? made.get(name) : Buffer.from(made.get(name)).toString("utf8"));
  assert.match(saved("bridge/claim-window.js"), new RegExp(`"${TALLY}"`));
  assert.ok(saved("js/rulebook-check.js").includes(`${DESK}/mcp`));
  assert.ok(saved("README.md").includes(`${TALLY}/`));
  for (const name of made.keys()) {
    if (/\.(m?js|json|hocon|html|css)$/.test(name) && !name.startsWith("runtime/")) assert.doesNotMatch(saved(name), /(\[::1\]|localhost|127\.0\.0\.1):\d|Wren Hill/, name);
  }
  // The command line tool reads the repository, so it is not part of the hosted site.
  assert.equal((await handler(event("GET", "/kit/new_sponsor.mjs"))).statusCode, 404);
});

test("a second sponsor is hosted in a folder of the sponsor's address, whole and wired to the hosted sites", async () => {
  const handler = await handlerOf("sponsor-lambda", "services", "static_lambda.mjs");
  const get = async (path) => {
    const reply = await handler(event("GET", `/green-gate/${path}`));
    assert.equal(reply.statusCode, 200, path);
    return reply;
  };
  const home = await get("");
  assert.match(home.body, /Green Gate Food Program/);
  const folder = join(out, "sponsor-lambda", "sites", "sponsor", "green-gate");
  for (const file of filesUnder(folder)) {
    if (/\.(m?js|json|hocon|html|css)$/.test(file) && !file.startsWith("runtime/")) assert.doesNotMatch(readFileSync(join(folder, file), "utf8"), /(\[::1\]|localhost|127\.0\.0\.1):\d|Wren Hill/, file);
  }
  const manifest = JSON.parse((await get("agent-manifest.json")).body);
  assert.deepEqual(manifest.allowed_peers, [DESK]);
  // Its card and catalog give its own address, and the catalog's digest is the card's.
  const card = (await get(".well-known/agent-card.json")).body;
  assert.equal(JSON.parse(card).supportedInterfaces[0].url, `${SPONSOR}/green-gate/sponsor_desk`);
  const { entries: [line] } = JSON.parse((await get(".well-known/ai-catalog.json")).body);
  assert.equal(line.digest, `sha256:${createHash("sha256").update(card).digest("hex")}`);
  // It shares its actions with the provider's site, which knows it at this address.
  const shared = [];
  (await import(pathToFileURL(join(folder, "bridge", "bridge-actions.js")).href)).registerActions({ register: (action) => shared.push(action) });
  assert.deepEqual(shared.map((action) => action.callerOrigins), shared.map((action) => (action.effect === "read" ? ["*"] : [TALLY])));
  assert.ok(text("tally-lambda", "sites", "tally", "sponsor-link.js").includes(`page: "${SPONSOR}/green-gate/"`));
  // Its pages name the modules to fetch together: the first sponsor's but for the kit's form, in its own folder.
  const linked = (reply) => [...(reply.headers.Link || "").matchAll(/<([^>]+)>; rel="modulepreload"/g)].map((m) => m[1]);
  for (const page of ["", "bridge/action-bridge.html"]) {
    const first = linked(await handler(event("GET", `/${page}`))).filter((url) => !url.startsWith("/kit/"));
    assert.ok(first.length > 5, page);
    assert.deepEqual(linked(await get(page)).sort(), first.map((url) => `/green-gate${url}`).sort(), page);
  }
  const moved = await handler(event("GET", "/green-gate"));
  assert.deepEqual([moved.statusCode, moved.headers.Location], [301, "/green-gate/"]);
});

test("the Desk's package answers pages and MCP calls", async () => {
  const handler = await handlerOf("desk-lambda", "services", "desk", "lambda.mjs");
  assert.equal((await handler(event("GET", "/"))).statusCode, 200);
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "payment_rate", arguments: { mealType: "lunch", tier: "tier_2", count: 40 } } };
  const reply = await handler(event("POST", "/mcp", JSON.stringify(call)));
  assert.equal(JSON.parse(reply.body).result.structuredContent.amount, 79.6);
});

test("the hosted Desk makes a key, answers a program that sends it, and turns others away", async () => {
  const handler = await handlerOf("desk-lambda", "services", "desk", "lambda.mjs");
  const lunch = JSON.stringify({ mealType: "lunch", items: ["milk", "chicken", "brown rice", "green beans"].map((name) => ({ name })) });
  assert.equal((await handler(event("POST", "/api/v1/check", lunch))).statusCode, 401);
  const made = await handler(event("POST", "/api/v1/keys", "{}"));
  assert.ok([200, 201].includes(made.statusCode), String(made.statusCode));
  const { key } = JSON.parse(made.body);
  assert.ok(typeof key === "string" && key.length > 40);
  const reply = await handler(event("POST", "/api/v1/check", lunch, { "x-api-key": key, "content-type": "application/json" }));
  assert.equal(reply.statusCode, 200, reply.body);
  assert.equal(JSON.parse(reply.body).reimbursable, false);
  // One character changed, and it is no longer this server's key.
  const other = key.slice(0, -2) + (key.at(-2) === "a" ? "b" : "a") + key.at(-1);
  assert.equal((await handler(event("POST", "/api/v1/check", lunch, { "x-api-key": other }))).statusCode, 401);
  assert.equal((await handler(event("GET", "/api/openapi.json"))).statusCode, 200);
  const status = JSON.parse((await handler(event("GET", "/api/v1/status"))).body);
  assert.ok(!JSON.stringify(status).includes(key), "The status page names a key.");
  // The secret that signs keys is in the package and never in an answer.
  const { secret } = json("desk-lambda", "key-secret.json");
  assert.ok(secret.length >= 32);
  for (const path of ["/key-secret.json", "/../key-secret.json", "/.secrets/desk-key-secret.json"]) assert.equal((await handler(event("GET", path))).statusCode, 404, path);
  assert.ok(!made.body.includes(secret));
});

test("every hosted card and catalog is served at its own https address, and each digest is the file's", async () => {
  const handlers = {
    [TALLY]: await handlerOf("tally-lambda", "services", "static_lambda.mjs"),
    [SPONSOR]: await handlerOf("sponsor-lambda", "services", "static_lambda.mjs"),
    [DESK]: await handlerOf("desk-lambda", "services", "desk", "lambda.mjs"),
  };
  let entries = 0;
  for (const [origin, handler] of Object.entries(handlers)) {
    const reply = await handler(event("GET", "/.well-known/ai-catalog.json"));
    assert.equal(reply.headers["Content-Type"], "application/ai-catalog+json", origin);
    for (const entry of JSON.parse(reply.body).entries) {
      const { origin: from, pathname } = new URL(entry.url);
      const card = await handlers[from](event("GET", pathname));
      assert.equal(card.statusCode, 200, entry.url);
      assert.equal(entry.digest, `sha256:${createHash("sha256").update(card.body).digest("hex")}`, entry.url);
      assert.doesNotMatch(card.body, /127\.0\.0\.1|localhost|\[::1\]/, entry.url);
      entries += 1;
    }
    const page = await handler(event("GET", "/"));
    assert.match(page.body, /<link rel="ai-catalog" href="\.well-known\/ai-catalog\.json">/, origin);
  }
  assert.ok(entries >= 5, `Only ${entries} entries.`);
  const card = await handlers[DESK](event("GET", "/mcp/server-card"));
  assert.equal(card.headers["Content-Type"], "application/mcp-server-card+json");
  assert.equal(JSON.parse(card.body).remotes[0].url, `${DESK}/mcp`);
});

test("the build refuses addresses it cannot host on", () => {
  const fails = (args, pattern) => assert.throws(() => build("--out", join(out, "bad"), ...args), pattern);
  fails([], /Give --tally, --sponsor and --desk/);
  fails(["--desk", "http://desk.example.org"], /https origin/);
  fails(["--desk", "https://desk.example.org/"], /no path or trailing slash/);
  fails(["--desk", "https://desk.example.org/site"], /no path or trailing slash/);
  fails(["--tally", TALLY, "--desk", DESK], /tally names sponsor/);
  fails(["--tally", TALLY, "--sponsor", TALLY, "--desk", DESK], /its own origin/);
});

test("the sources still name this machine, so the local tests keep working", () => {
  assert.ok(readFileSync(join(root, "sites", "desk", "meal_pattern_desk.hocon"), "utf8").includes("http://[::1]:8085/mcp"));
  assert.ok(readFileSync(join(root, "sites", "tally", "tally_plate.hocon"), "utf8").includes("http://localhost:8084/sponsor_desk"));
  assert.ok(readFileSync(join(root, "sites", "sponsor", "bridge", "claim-window.js"), "utf8").includes("http://127.0.0.1:8083"));
});
