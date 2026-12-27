// Runs Tally Plate or the sponsor's site on this machine with the same code and headers as
// the hosted site, so a check here also checks the content security policy.
//
//   node services/serve_static.mjs sites/tally --port 8083 --open-as 127.0.0.1
//   node services/serve_static.mjs sites/sponsor --port 8084 --open-as localhost
import { createServer } from "node:http";
import { resolve } from "node:path";

import { preloadsOf } from "../scripts/preloads.mjs";
import { serveStatic } from "./static.mjs";

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
};
const root = resolve(process.argv[2]);
const port = Number(arg("port", "8083"));
const name = arg("open-as", "127.0.0.1");
// Read once: the list is only a hint, so one that is out of date after an edit does no harm.
const PRELOADS = preloadsOf(root);

const handle = async (req, res) => {
  req.resume();
  try {
    const path = new URL(req.url, "http://site.invalid").pathname;
    const answer = await serveStatic({ method: req.method, path }, root, PRELOADS, true);
    // Edits show at once here. The hosted site lets a browser keep scripts for five minutes.
    res.writeHead(answer.status, { ...answer.headers, "Cache-Control": "no-cache" });
    res.end(answer.body);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end("Server error.");
  }
};

createServer(handle).listen(port, "127.0.0.1", () => console.log(`http://${name}:${port}/`));
// Browsers try the IPv6 loopback address first for "localhost". Answering there too saves
// each connection a failed try. A machine with no IPv6 still has the address above.
if (name === "localhost") createServer(handle).on("error", () => {}).listen(port, "::1");
