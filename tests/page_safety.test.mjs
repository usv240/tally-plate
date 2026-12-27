// The headers every page is sent with, and the count of what leaves Tally Plate's page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { pagePolicy, serveStatic } from "../services/static.mjs";
import { Ledger } from "../sites/tally/ledger.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SPONSOR = "https://sponsor.example";

test("every page is sent with a policy that runs only the site's own scripts", async () => {
  for (const site of ["tally", "sponsor", "desk"]) {
    const reply = await serveStatic({ method: "GET", path: "/" }, join(root, "sites", site));
    const policy = reply.headers["Content-Security-Policy"];
    assert.match(policy, /script-src 'self';/);
    assert.match(policy, /img-src 'self' data: blob:;/);
    assert.match(policy, /frame-ancestors 'self'/);
    // Plain http is for the visitor's own machine only, where a model of their own may run, and never for a frame.
    assert.doesNotMatch(policy, /unsafe-eval|http:(?!\/\/(?:localhost|127\.0\.0\.1):\*)/);
    assert.match(policy, /connect-src 'self' https: http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*;/);
    assert.match(policy, /frame-src 'self' https:;/);
    // The policy would block an inline script, so no page may have one.
    assert.doesNotMatch(readFileSync(join(root, "sites", site, "index.html"), "utf8"), /<script(?![^>]*\bsrc=)|\son\w+="/);
  }
});

test("partner sites can still frame the action bridge, and the sandbox keeps its own policy", async () => {
  assert.doesNotMatch(pagePolicy("/bridge/action-bridge.html"), /frame-ancestors/);
  const worker = await serveStatic({ method: "GET", path: "/runtime/sandbox-worker.js" }, join(root, "sites", "tally"));
  assert.match(worker.headers["Content-Security-Policy"], /default-src 'none'/);
});

test("a site in a folder gets the headers a site of its own would", async () => {
  const get = (path) => serveStatic({ method: "GET", path }, join(root, "sites", "sponsor"));
  for (const path of ["/", "/index.html", "/agent-manifest.json", "/sponsor_desk.network.json", "/links.json", "/.well-known/agent-card.json", "/.well-known/ai-catalog.json", "/runtime/sandbox-worker.js", "/bridge/action-bridge.html", "/js/sponsor.js"]) {
    const [own, second] = [await get(path), await get(`/green-gate${path}`)];
    assert.equal(second.status, 200, path);
    assert.deepEqual(second.headers, own.headers, path);
  }
  assert.match(String((await get("/green-gate/")).body), /<title>Green Gate Food Program/);
  // Without its last slash the page would look for its files a folder too high, so the visitor is sent on.
  for (const path of ["/green-gate", "//green-gate"]) {
    const moved = await get(path);
    assert.deepEqual([moved.status, moved.headers.Location], [301, "/green-gate/"], path);
  }
  for (const path of ["/runtime", "/nowhere", "/tests", "/..", "/green-gate/../../tally", "/.well-known"]) assert.equal((await get(path)).status, 404, path);
});

/** A page's functions for the ledger to wrap, new for each test. */
const page = () => ({
  location: { origin: "https://tally.example" },
  fetch: () => "answered",
  MessagePort: class {
    postMessage(message) { this.sent = message; }
  },
});

test("the ledger counts requests and shared actions, and finds a name in either", () => {
  const target = page();
  Ledger.install(() => ["Mateo", "NC-0417"], () => SPONSOR, () => undefined, target);
  assert.equal(target.fetch("https://model.example/v1", { body: "{}" }), "answered");
  target.fetch(`${SPONSOR}/agent-manifest.json?q=%`);
  target.fetch("/own.js");
  const port = new target.MessagePort();
  port.postMessage({ id: 1, type: "execute", args: { lunches: 114 } });
  assert.equal(port.sent.args.lunches, 114, "the message still arrives");
  assert.equal(Ledger.rows.get("https://model.example").asked, 1);
  assert.deepEqual([Ledger.rows.get(SPONSOR).asked, Ledger.rows.get(SPONSOR).read], [1, 1]);
  assert.equal(Ledger.rows.size, 2);
  assert.equal(Ledger.privateFound, 0);
  port.postMessage({ id: 2, type: "execute", args: { note: "for Mateo" } });
  target.fetch("https://model.example/v1", { body: "home NC-0417" });
  assert.equal(Ledger.privateFound, 2);
});

test("two sponsors at one address are counted apart, and a shared action counts for the connected one", () => {
  Ledger.rows.clear();
  const [first, second] = [`${SPONSOR}/`, `${SPONSOR}/green-gate/`];
  let connected = first;
  const target = page();
  Ledger.install(() => [], () => connected, (address) => [second, first].find((page) => address.startsWith(page)), target);
  target.fetch(`${first}agent-manifest.json`);
  target.fetch(`${second}agent-manifest.json`);
  target.fetch(`${second}sponsor_desk.network.json`);
  const port = new target.MessagePort();
  port.postMessage({ type: "execute" });
  connected = second;
  port.postMessage({ type: "execute" });
  port.postMessage({ type: "execute" });
  target.fetch("https://index.example/search");
  const row = (site) => [Ledger.rows.get(site).read, Ledger.rows.get(site).asked];
  assert.deepEqual([...Ledger.rows.keys()], [first, second, "https://index.example"]);
  assert.deepEqual([row(first), row(second)], [[1, 1], [2, 2]]);
});
