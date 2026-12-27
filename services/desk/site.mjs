// Meal Pattern Desk as one small web service: its static site and its MCP endpoint on one
// origin. serve.mjs runs it on this machine, and lambda.mjs runs it as an AWS Lambda
// function URL.
//
// One origin matters. A site's own MCP server is inside the trust boundary the visitor
// already chose, so the Desk's assistant can call /mcp without a consent card, also when
// another site's assistant asks the Desk a question. Any other MCP client can call the
// same address.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { filePath, serveStatic, text } from "../static.mjs";
import { DeskApi } from "./api.mjs";
import { answerBody } from "./protocol.mjs";

export { filePath };
export const DEFAULT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "sites", "desk");

const MCP_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, accept, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id",
  "Access-Control-Max-Age": "86400",
};

const CARD_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET",
  "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
  "Access-Control-Expose-Headers": "ETag",
};

/** The MCP server card, at the place MCP's SEP-2127 keeps for it: right under the endpoint. */
async function serverCard(method, headers, root) {
  if (method === "OPTIONS") return { status: 204, headers: { ...CARD_CORS }, body: "" };
  if (method !== "GET" && method !== "HEAD") return text(405, "Method not allowed.", { ...CARD_CORS, Allow: "GET, HEAD, OPTIONS" });
  const card = await readFile(join(root, "server-card.json"), "utf8");
  const etag = `"${createHash("sha256").update(card).digest("hex").slice(0, 32)}"`;
  const common = { ...CARD_CORS, ETag: etag, "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" };
  if (headers["if-none-match"] === etag) return { status: 304, headers: common, body: "" };
  return { status: 200, headers: { ...common, "Content-Type": "application/mcp-server-card+json" }, body: method === "HEAD" ? "" : card };
}

function mcp(method, body, asked) {
  if (method === "OPTIONS") return { status: 204, headers: { ...MCP_CORS }, body: "" };
  if (method !== "POST") {
    // This server keeps no stream open, so there is nothing to GET.
    return text(405, "This MCP endpoint takes JSON-RPC over HTTP POST.", { ...MCP_CORS, Allow: "POST, OPTIONS" });
  }
  const answer = answerBody(body, asked);
  const headers = { ...MCP_CORS, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (answer.body === null) return { status: answer.status, headers, body: "" };
  return { status: answer.status, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(answer.body) };
}

/**
 * Answer one request.
 *
 * :param request: {method, path, body, headers}. path has no query string. Header names are lower case.
 * :param root: The folder of the static site.
 * :return: {status, headers, body}, where body is a string or a Buffer.
 * :param preloads: The package's preload list, when it has one (see ../static.mjs).
 */
export async function respond({ method, path, body = "", headers = {} }, root = DEFAULT_ROOT, preloads = {}, api = API, local = false) {
  if (path === "/mcp") {
    const began = api.now();
    const answer = mcp(method, body, headers);
    if (method === "POST") api.record("mcp", mcpRoute(body), answer.status, api.now() - began);
    return answer;
  }
  if (path === "/mcp/server-card") return serverCard(method, headers, root);
  if (DeskApi.owns(path)) return api.respond({ method, path, body, headers });
  return serveStatic({ method, path }, root, preloads, local);
}

// One API for the life of this server. In Lambda its counts go to the log as metric lines;
// process.stdout keeps each line as it is, where console.log would put a prefix before it.
const API = new DeskApi({ log: process.env.AWS_LAMBDA_FUNCTION_NAME ? (line) => process.stdout.write(`${line}\n`) : null });

/** A short name for an MCP request, for the counts: "tools/call check_components". */
function mcpRoute(body) {
  try {
    const message = JSON.parse(body);
    const one = Array.isArray(message) ? message[0] : message;
    const method = String(one?.method || "unknown").slice(0, 40);
    return method === "tools/call" ? `tools/call ${String(one.params?.name || "").slice(0, 40)}` : method;
  } catch {
    return "unreadable";
  }
}
