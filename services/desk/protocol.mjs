// How Meal Pattern Desk's MCP server talks: JSON-RPC 2.0, one message in each HTTP POST and one
// JSON answer to it.
//
// It speaks both generations of the protocol at one address.
//   Stateless, from 2026-07-28: there is no greeting. Each request says which version it uses, and
//     repeats its method and its tool in HTTP headers, so a gateway can route or count requests
//     without reading them. A request whose headers and body differ is refused.
//   Handshake, up to 2025-11-25: a client greets the server with `initialize` first. The
//     organizers' runtime and most apps in use today do this.
//
// Neither generation makes the server remember anything between two requests, so any copy of it can
// answer any request. This file has no I/O: site.mjs puts it behind HTTP.
import { FIELD } from "../../sites/desk/shared/mcp_request.mjs";
import { HANDSHAKE_VERSIONS, PROTOCOL_VERSIONS, SERVER_INFO, STATELESS_VERSIONS } from "./identity.mjs";
import { getPrompt, listPrompts, listResources, readResource, UI_EXTENSION, UI_TYPE } from "./library.mjs";
import { callTool, INSTRUCTIONS, listTools } from "./mcp.mjs";

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const RESOURCE_NOT_FOUND = -32002; // The handshake generation's own code. Later it became INVALID_PARAMS.
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

const LONGEST_BODY = 65536;

/** A request the protocol refuses: the code and reason for the caller, and the HTTP status. */
class Fault extends Error {
  constructor(code, reason, status, data) {
    super(reason);
    Object.assign(this, { code, status, data });
  }
}

/** The caller named a file this server does not have. */
class NotHere extends RangeError {}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** What this server offers, told the same way to both generations. */
const OFFERS = {
  capabilities: {
    tools: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
    prompts: { listChanged: false },
    extensions: { [UI_EXTENSION]: { mimeTypes: [UI_TYPE] } },
  },
  instructions: INSTRUCTIONS,
};

function callNamed({ name, arguments: args }) {
  if (typeof name !== "string") throw new RangeError("tools/call needs a tool name.");
  return callTool(name, args ?? {});
}

function readNamed({ uri }) {
  if (typeof uri !== "string") throw new RangeError("resources/read needs an address.");
  const found = readResource(uri);
  if (!found) throw new NotHere(`Resource not found: ${uri.slice(0, 120)}`);
  return found;
}

/** The version for a client that greets: the one it asked for, or the newest of its generation. */
function greet({ protocolVersion }) {
  const [newest] = HANDSHAKE_VERSIONS;
  return { protocolVersion: HANDSHAKE_VERSIONS.includes(protocolVersion) ? protocolVersion : newest, serverInfo: SERVER_INFO, ...OFFERS };
}

/** Method name to what it does. Each takes the params and gives the result. */
const SHARED_METHODS = [
  ["tools/list", () => ({ tools: listTools() })],
  ["tools/call", callNamed],
  ["resources/list", () => ({ resources: listResources() })],
  ["resources/templates/list", () => ({ resourceTemplates: [] })],
  ["resources/read", readNamed],
  ["prompts/list", () => ({ prompts: listPrompts() })],
  ["prompts/get", ({ name, arguments: values }) => getPrompt(name, values)],
];
const HANDSHAKE_METHODS = new Map([...SHARED_METHODS, ["initialize", greet], ["ping", () => ({})]]);
const STATELESS_METHODS = new Map([...SHARED_METHODS, ["server/discover", () => ({ supportedVersions: STATELESS_VERSIONS, ...OFFERS })]]);

// These answers change only when this server is released again, so any cache may keep them for a while.
const CACHEABLE = new Set(["server/discover", "tools/list", "resources/list", "resources/templates/list", "resources/read", "prompts/list"]);
const CACHE_HINTS = { ttlMs: 300000, cacheScope: "public" };

/** The methods that act on one named thing, and where the body has the name. */
const NAMED = new Map([["tools/call", "name"], ["prompts/get", "name"], ["resources/read", "uri"]]);

/** The text of a header that may arrive in base64, as names outside plain ASCII do. */
function decoded(value) {
  const inside = /^=\?base64\?(.*)\?=$/.exec(value ?? "");
  return inside ? Buffer.from(inside[1], "base64").toString("utf8") : value;
}

/** Whether a request is of the stateless generation. It says so itself, unless it is a greeting. */
function isStateless(method, params, headers) {
  if (method === "initialize") return false;
  return method === "server/discover" || params._meta?.[`${FIELD}protocolVersion`] !== undefined || STATELESS_VERSIONS.includes(headers["mcp-protocol-version"]);
}

/** Refuse a stateless request that leaves out who is asking for what, or says it in two ways. */
function checkStateless(method, params, headers) {
  const version = params._meta?.[`${FIELD}protocolVersion`];
  if (typeof version !== "string") throw new Fault(INVALID_PARAMS, `params._meta needs "${FIELD}protocolVersion".`, 400);
  if (!STATELESS_VERSIONS.includes(version)) throw unsupported(version);
  if (!isObject(params._meta[`${FIELD}clientCapabilities`])) throw new Fault(INVALID_PARAMS, `params._meta needs "${FIELD}clientCapabilities", an object.`, 400);
  const agree = (header, inBody, read = (value) => value) => {
    const sent = headers[header.toLowerCase()];
    if (read(sent) === inBody) return;
    throw new Fault(HEADER_MISMATCH, `Header mismatch: ${header} ${sent === undefined ? "is missing" : "differs from the request body"}.`, 400);
  };
  agree("MCP-Protocol-Version", version);
  agree("Mcp-Method", method);
  if (NAMED.has(method)) agree("Mcp-Name", params[NAMED.get(method)], decoded);
}

/** After the greeting, a client names the agreed version in a header. An unknown one is refused. */
function checkHandshake(method, headers) {
  const version = headers["mcp-protocol-version"];
  if (method !== "initialize" && version !== undefined && !PROTOCOL_VERSIONS.includes(version)) throw unsupported(version);
}

const unsupported = (requested) => new Fault(UNSUPPORTED_VERSION, "Unsupported protocol version", 400, { supported: PROTOCOL_VERSIONS, requested: requested.slice(0, 40) });

/** A stateless result says it is whole, who made it, and how long it may be kept. */
const complete = (method, result) => ({
  resultType: "complete",
  ...result,
  ...(CACHEABLE.has(method) ? CACHE_HINTS : {}),
  _meta: { [`${FIELD}serverInfo`]: SERVER_INFO },
});

const failure = (status, id, code, message, data) => ({ status, body: { jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } } });

/** The answer to a request that went wrong. What a method refuses is still an answer, with status 200. */
function failed(error, id, stateless) {
  if (error instanceof Fault) return failure(error.status, id, error.code, error.message, error.data);
  if (error instanceof NotHere && !stateless) return failure(200, id, RESOURCE_NOT_FOUND, error.message);
  if (error instanceof RangeError) return failure(200, id, INVALID_PARAMS, error.message);
  return failure(200, id, INTERNAL_ERROR, "Internal error.");
}

/**
 * Answer one JSON-RPC message.
 *
 * :param message: The parsed message.
 * :param headers: The HTTP headers it came with. Their names are in lower case.
 * :return: {status, body}. body is null for a notification, which gets no answer.
 */
export function answerMessage(message, headers = {}) {
  const knownId = isObject(message) && ["string", "number"].includes(typeof message.id) ? message.id : null;
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return failure(400, knownId, INVALID_REQUEST, "Invalid request.");
  const { id, method } = message;
  const params = message.params ?? {};
  if (id === undefined) return { status: 202, body: null };
  if (knownId === null) return failure(400, null, INVALID_REQUEST, "A request's id must be text or a number.");
  if (!isObject(params)) return failure(400, id, INVALID_PARAMS, "params must be an object.");
  const stateless = isStateless(method, params, headers);
  try {
    if (stateless) checkStateless(method, params, headers);
    else checkHandshake(method, headers);
    const run = (stateless ? STATELESS_METHODS : HANDSHAKE_METHODS).get(method);
    if (!run) throw new Fault(METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 80)}`, stateless ? 404 : 200);
    const result = run(params);
    return { status: 200, body: { jsonrpc: "2.0", id, result: stateless ? complete(method, result) : result } };
  } catch (error) {
    return failed(error, id, stateless);
  }
}

/**
 * Answer one HTTP POST.
 *
 * :param text: The request body.
 * :param headers: The request headers. Their names are in lower case.
 * :return: {status, body}. body is an object to send as JSON, or null for 202 Accepted.
 */
export function answerBody(text, headers = {}) {
  if (typeof text !== "string" || text.length > LONGEST_BODY) return failure(413, null, INVALID_REQUEST, "Request too large.");
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    return failure(400, null, PARSE_ERROR, "Parse error.");
  }
  if (Array.isArray(message)) return failure(400, null, INVALID_REQUEST, "Batches are not supported. Send one message.");
  return answerMessage(message, headers);
}
