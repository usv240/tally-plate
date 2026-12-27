// Replies from the hosted sites are packed for browsers that can read it, and only then.
import assert from "node:assert/strict";
import test from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

import { answer } from "../services/lambda_adapter.mjs";

const PAGE = "<p>One missing food costs the whole meal.</p>\n".repeat(200);
const event = (path, accepts, method = "GET") => ({ rawPath: path, requestContext: { http: { method } }, headers: accepts ? { "accept-encoding": accepts } : {} });
const site = (body, type = "text/html; charset=utf-8", more = {}) => () => ({ status: 200, headers: { "Content-Type": type, "Cache-Control": "public, max-age=300", ...more }, body });

test("a browser that reads brotli or gzip gets the page packed, and the same page back when unpacked", async () => {
  const br = await answer(event("/", "gzip, deflate, br, zstd"), site(Buffer.from(PAGE)));
  assert.deepEqual([br.headers["Content-Encoding"], br.headers.Vary, br.isBase64Encoded], ["br", "Accept-Encoding", true]);
  assert.equal(brotliDecompressSync(Buffer.from(br.body, "base64")).toString(), PAGE);
  assert.ok(br.body.length < PAGE.length / 10);
  const gz = await answer(event("/", "gzip"), site(PAGE, "text/html", { Vary: "Origin" }));
  assert.deepEqual([gz.headers["Content-Encoding"], gz.headers.Vary], ["gzip", "Origin, Accept-Encoding"]);
  assert.equal(gunzipSync(Buffer.from(gz.body, "base64")).toString(), PAGE);
});

test("a client that asks for nothing, a short reply, a photo, an error and a POST go out as they are", async () => {
  const plain = (sent) => assert.deepEqual([sent.headers["Content-Encoding"], sent.headers.Vary], [undefined, undefined]);
  const asIs = await answer(event("/"), site(PAGE));
  plain(asIs);
  assert.deepEqual([asIs.body, asIs.isBase64Encoded], [PAGE, false]);
  plain(await answer(event("/links.json", "br"), site('{"links":[]}', "application/json")));
  const photo = await answer(event("/photos/a.jpg", "br"), site(Buffer.alloc(4000, 7), "image/jpeg"));
  plain(photo);
  assert.equal(photo.isBase64Encoded, true);
  plain(await answer(event("/nowhere", "br"), () => ({ status: 404, headers: { "Content-Type": "text/plain" }, body: "Not found. ".repeat(200) })));
  plain(await answer(event("/mcp", "br", "POST"), site(JSON.stringify({ result: "x".repeat(3000) }), "application/json")));
});

test("a file that changed is packed again, and an answer made for one request is never kept", async () => {
  const first = await answer(event("/view.js", "br"), site("const a = 1;\n".repeat(300), "text/javascript"));
  const second = await answer(event("/view.js", "br"), site("const b = 2;\n".repeat(301), "text/javascript"));
  assert.match(brotliDecompressSync(Buffer.from(second.body, "base64")).toString(), /^const b = 2;/);
  assert.notEqual(first.body, second.body);
  const made = (text) => answer(event("/api/v1/status", "br"), () => ({ status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify({ text: text.repeat(1500) }) }));
  await made("a");
  assert.match(brotliDecompressSync(Buffer.from((await made("b")).body, "base64")).toString(), /bbbb/);
});
