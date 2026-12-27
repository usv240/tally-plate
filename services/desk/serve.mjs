// Runs Meal Pattern Desk on this machine: the static site and /mcp on one origin.
//
//   node services/desk/serve.mjs                 http://[::1]:8085/
//   node services/desk/serve.mjs --port 8085 --host ::1 --root sites/desk
//
// It binds the IPv6 loopback address by default, so the three demo sites have three host
// names (127.0.0.1, localhost and [::1]) and no site's saved key reaches another.
import { createServer } from "node:http";
import { resolve } from "node:path";

import { preloadsOf } from "../../scripts/preloads.mjs";
import { DEFAULT_ROOT, respond } from "./site.mjs";

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
};
const port = Number(arg("port", "8085"));
const host = arg("host", "::1");
const root = resolve(arg("root", DEFAULT_ROOT));
// Read once: the list is only a hint, so one that is out of date after an edit does no harm.
const PRELOADS = preloadsOf(root);

const server = createServer((req, res) => {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size <= 70000) chunks.push(chunk);
  });
  req.on("end", async () => {
    try {
      const path = new URL(req.url, "http://desk.invalid").pathname;
      const body = size > 70000 ? "x".repeat(70000) : Buffer.concat(chunks).toString("utf8");
      const answer = await respond({ method: req.method, path, body, headers: req.headers }, root, PRELOADS, undefined, true);
      res.writeHead(answer.status, answer.headers);
      res.end(answer.body);
    } catch (error) {
      console.error(error);
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Server error.");
    }
  });
});

server.listen(port, host, () => {
  const shown = host.includes(":") ? `[${host}]` : host;
  console.log(`Meal Pattern Desk: http://${shown}:${port}/`);
  console.log(`MCP endpoint:      http://${shown}:${port}/mcp`);
});
