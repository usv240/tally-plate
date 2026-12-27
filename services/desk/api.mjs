// Meal Pattern Desk's REST API: the same rule engine as the MCP server and the pages,
// for programs that are not agents. One engine, three doors: /mcp for agents, /api/v1 for
// programs, the page for people.
//
//   POST /api/v1/keys          issue a free key (no account, no personal data)
//   GET  /api/v1/version       which rulebook and rates are in force
//   GET  /api/v1/proposal      what USDA has proposed to change, and how to comment
//   POST /api/v1/pattern       what a meal needs            {mealType, ageGroup?}
//   POST /api/v1/check         is this plate reimbursable   {mealType, items, ageGroups?}
//   POST /api/v1/menu          check a whole menu at once   {meals: [...], tier?, children?}
//   POST /api/v1/rate          what a meal pays             {mealType, tier, count?}
//   POST /api/v1/claim-day     the daily maximum            {served, tier}
//   GET  /api/v1/status        this server's own numbers (open, no key)
//   GET  /api/openapi.json     the API described for tools (open, no key)
//
// pattern, check and menu also take {rulebook}: the rules in force, or USDA's proposal as it
// would stand in 2027, 2028 or 2029.
//
// A key is a signed note, not a database row: its id and issue time, signed with this
// server's secret. Nothing about the caller is kept. The API takes foods and counts only,
// so there is nothing about a child or a provider to send. The key limits how fast one
// caller can ask and lets the server count calls per key id.
//
// This is not the visitor's AI provider key. That one never comes to any server of ours.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { MOST_MEALS } from "../../sites/desk/shared/menu.mjs";
import { SERVER_INFO } from "./identity.mjs";
import { callTool, listTools, readMenu, Refusal } from "./mcp.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export const LIMITS = {
  keyDays: 30,
  perMinute: 60,
  keysPerMinute: 30,
  bodyBytes: 64 * 1024,
  menuMeals: MOST_MEALS,
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, x-api-key",
  "Access-Control-Expose-Headers": "RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After, X-Request-Id",
  "Access-Control-Max-Age": "86400",
};

// Each route: the tool that answers it, and whether it takes a body.
const ROUTES = {
  "/api/v1/version": { method: "GET", tool: "rule_version", summary: "Which meal pattern and payment rates are in force, and their sources." },
  "/api/v1/proposal": { method: "GET", tool: "proposed_changes", summary: "What USDA has proposed to change in these rules, from when, and how to comment." },
  "/api/v1/pattern": { method: "POST", tool: "meal_pattern", summary: "What one meal must contain, and the milk for an age group." },
  "/api/v1/check": { method: "POST", tool: "check_components", summary: "Decide whether a plate is a reimbursable meal, and the smallest fix if not." },
  "/api/v1/rate": { method: "POST", tool: "payment_rate", summary: "What a day care home is paid for a meal, by tier." },
  "/api/v1/claim-day": { method: "POST", tool: "claim_day", summary: "Apply the daily maximum to one child's meals." },
};

/**
 * The secret that signs keys. In order: the DESK_KEY_SECRET environment variable, the file
 * the hosting build puts beside the package (never under the served folder), or a secret
 * made for this process, which is right for a test or a server on a desk.
 */
function loadSecret() {
  if (process.env.DESK_KEY_SECRET) return process.env.DESK_KEY_SECRET;
  try {
    const saved = JSON.parse(readFileSync(join(here, "..", "..", "key-secret.json"), "utf8")).secret;
    if (typeof saved === "string" && saved.length >= 32) return saved;
  } catch {}
  return randomBytes(32).toString("hex");
}

const b64 = (buffer) => Buffer.from(buffer).toString("base64url");

/** Issues and checks keys, counts calls, and answers the API's routes. */
export class DeskApi {
  /**
   * :param options.secret: The signing secret. Defaults to loadSecret().
   * :param options.now: Returns the time in milliseconds. Tests pass a clock.
   * :param options.log: Takes one line of text per counted request. Lambda passes stdout.
   */
  constructor({ secret = loadSecret(), now = Date.now, log = null } = {}) {
    this.secret = secret;
    this.now = now;
    this.log = log;
    this.started = now();
    this.buckets = new Map(); // key id -> {windowStart, used}
    this.issuing = { windowStart: 0, used: 0 };
    this.metrics = { requests: 0, errors: 0, limited: 0, keysIssued: 0, byDoor: {}, byRoute: {}, latency: [] };
  }

  // Keys ------------------------------------------------------------------------------------

  sign(payload) {
    return b64(createHmac("sha256", this.secret).update(payload).digest());
  }

  /** Make a new key. Its id is random and says nothing about who asked. */
  issueKey() {
    const issued = Math.floor(this.now() / 1000);
    const payload = b64(JSON.stringify({ i: randomBytes(6).toString("hex"), t: issued }));
    return {
      key: `mpd_${payload}.${this.sign(payload)}`,
      keyId: JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).i,
      issued: new Date(issued * 1000).toISOString(),
      expires: new Date((issued + LIMITS.keyDays * 86400) * 1000).toISOString(),
    };
  }

  /**
   * Check a key.
   *
   * :param key: The key as sent.
   * :return: {ok: true, keyId} or {ok: false, reason}.
   */
  verifyKey(key) {
    const match = /^mpd_([A-Za-z0-9_-]{10,200})\.([A-Za-z0-9_-]{43})$/.exec(String(key || ""));
    if (!match) return { ok: false, reason: "That is not a Meal Pattern Desk key. Get one with POST /api/v1/keys." };
    const expected = Buffer.from(this.sign(match[1]));
    const given = Buffer.from(match[2]);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return { ok: false, reason: "This key was not issued by this server. Get one with POST /api/v1/keys." };
    }
    let note = null;
    try {
      note = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    } catch {
      return { ok: false, reason: "This key cannot be read. Get a new one with POST /api/v1/keys." };
    }
    const age = Math.floor(this.now() / 1000) - Number(note.t);
    if (!(age >= -300 && age <= LIMITS.keyDays * 86400)) {
      return { ok: false, reason: `This key is past its ${LIMITS.keyDays} days. Get a new one with POST /api/v1/keys.` };
    }
    return { ok: true, keyId: String(note.i) };
  }

  /** Count one call against a bucket of `limit` per minute. */
  take(bucket, limit) {
    const now = this.now();
    if (now - bucket.windowStart >= 60000) {
      bucket.windowStart = now;
      bucket.used = 0;
    }
    const reset = Math.max(1, Math.ceil((bucket.windowStart + 60000 - now) / 1000));
    if (bucket.used >= limit) return { ok: false, remaining: 0, reset };
    bucket.used += 1;
    return { ok: true, remaining: limit - bucket.used, reset };
  }

  // Answers ---------------------------------------------------------------------------------

  static json(status, body, headers = {}) {
    return {
      status,
      headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
      body: JSON.stringify(body),
    };
  }

  static problem(status, code, message, headers = {}) {
    return DeskApi.json(status, { error: { code, message } }, headers);
  }

  /** Whether this path belongs to the API. */
  static owns(path) {
    return path === "/api/openapi.json" || path === "/api/v1" || path.startsWith("/api/v1/");
  }

  /**
   * Answer one API request.
   *
   * :param request: {method, path, body, headers}. Header names are lower case.
   * :return: {status, headers, body}.
   */
  respond({ method, path, body = "", headers = {} }) {
    const began = this.now();
    const answer = this.route({ method, path, body, headers });
    if (method !== "OPTIONS") this.record("api", path, answer.status, this.now() - began, answer.keyId);
    delete answer.keyId;
    return answer;
  }

  route({ method, path, body, headers }) {
    if (method === "OPTIONS") return { status: 204, headers: { ...CORS }, body: "" };
    if (path === "/api/openapi.json") return method === "GET" ? DeskApi.json(200, DeskApi.openapi(), { "Cache-Control": "no-cache" }) : DeskApi.notAllowed("GET");
    if (path === "/api/v1/status") return method === "GET" ? DeskApi.json(200, this.status()) : DeskApi.notAllowed("GET");
    if (path === "/api/v1/keys") {
      if (method !== "POST") return DeskApi.notAllowed("POST");
      const turn = this.take(this.issuing, LIMITS.keysPerMinute);
      if (!turn.ok) {
        this.metrics.limited += 1;
        return DeskApi.problem(429, "slow_down", "Many keys were just issued. Try again in a minute.", { "Retry-After": String(turn.reset) });
      }
      this.metrics.keysIssued += 1;
      const issued = this.issueKey();
      const answer = DeskApi.json(201, {
        ...issued,
        limits: { requestsPerMinute: LIMITS.perMinute, validDays: LIMITS.keyDays },
        use: "Send it as the header X-API-Key, or as Authorization: Bearer <key>.",
        privacy: "The key holds a random id and its issue time. Nothing about you is kept.",
      });
      answer.keyId = issued.keyId;
      return answer;
    }
    const route = ROUTES[path] || (path === "/api/v1/menu" ? { method: "POST", tool: null } : null);
    if (!route) return DeskApi.problem(404, "not_found", "No such route. See /api/openapi.json for the list.");
    if (method !== route.method) return DeskApi.notAllowed(route.method);

    const sent = headers["x-api-key"] || String(headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!sent) return DeskApi.problem(401, "key_needed", "Send a key as X-API-Key. Get one free with POST /api/v1/keys.", { "WWW-Authenticate": 'Bearer realm="Meal Pattern Desk"' });
    const key = this.verifyKey(sent);
    if (!key.ok) return DeskApi.problem(401, "key_refused", key.reason, { "WWW-Authenticate": 'Bearer realm="Meal Pattern Desk"' });
    if (!this.buckets.has(key.keyId)) {
      // Keep the table small: a busy instance forgets the oldest keys' counts.
      if (this.buckets.size >= 5000) this.buckets.delete(this.buckets.keys().next().value);
      this.buckets.set(key.keyId, { windowStart: 0, used: 0 });
    }
    const turn = this.take(this.buckets.get(key.keyId), LIMITS.perMinute);
    const rate = { "RateLimit-Limit": String(LIMITS.perMinute), "RateLimit-Remaining": String(turn.remaining), "RateLimit-Reset": String(turn.reset) };
    const done = (answer) => {
      answer.keyId = key.keyId;
      return answer;
    };
    if (!turn.ok) {
      this.metrics.limited += 1;
      return done(DeskApi.problem(429, "slow_down", `This key has used its ${LIMITS.perMinute} requests for this minute.`, { ...rate, "Retry-After": String(turn.reset) }));
    }

    let args = {};
    if (route.method === "POST") {
      if (Buffer.byteLength(body) > LIMITS.bodyBytes) return done(DeskApi.problem(413, "too_large", `The body is over ${LIMITS.bodyBytes / 1024} KB.`, rate));
      try {
        args = body.trim() ? JSON.parse(body) : {};
      } catch {
        return done(DeskApi.problem(400, "not_json", "The body is not JSON.", rate));
      }
    }
    if (path === "/api/v1/menu") return done(this.menu(args, rate));
    const result = callTool(route.tool, args);
    if (result.isError) return done(DeskApi.problem(422, "refused", result.content[0].text, rate));
    return done(DeskApi.json(200, result.structuredContent, rate));
  }

  static notAllowed(allow) {
    return DeskApi.problem(405, "method_not_allowed", `This route takes ${allow}.`, { Allow: `${allow}, OPTIONS` });
  }

  /**
   * Check a whole menu: every meal and every day in it, and what is at stake.
   *
   * :param args.meals: Up to 62 meals, each {mealType, items, date?, label?}. Meals with one
   *   date share that day's rules.
   * :param args.tier: tier_1 or tier_2. Defaults to tier_1.
   * :param args.children: How many children eat each meal. Defaults to 1.
   * :param args.rulebook: Which rules to judge under. Defaults to the ones in force.
   */
  menu(args, rate) {
    let menu = null;
    try {
      menu = readMenu(args);
    } catch (error) {
      if (error instanceof Refusal) return DeskApi.problem(422, "refused", error.message, rate);
      throw error;
    }
    const version = callTool("rule_version", {}).structuredContent;
    return DeskApi.json(
      200,
      {
        meals: menu.meals.map(({ items, ...meal }) => meal),
        days: menu.days,
        summary: { ...menu.summary, currency: "USD" },
        rule: { mealPattern: menu.rulebook.version, status: menu.rulebook.status, rates: version.rates.version },
        scope: "Meals with one date share that day's rules: juice at one meal, the daily maximum, and one whole grain-rich grain. Portion sizes are yours to check.",
      },
      rate,
    );
  }

  // Numbers ---------------------------------------------------------------------------------

  /**
   * Count one request, and in Lambda write one line CloudWatch turns into metrics.
   *
   * :param door: "api" or "mcp".
   * :param route: The path, or the MCP method.
   * :param keyId: The key's id, when there was one. Never the key.
   */
  record(door, route, status, ms, keyId = null) {
    const m = this.metrics;
    m.requests += 1;
    if (status >= 500) m.errors += 1;
    m.byDoor[door] = (m.byDoor[door] || 0) + 1;
    m.byRoute[route] = (m.byRoute[route] || 0) + 1;
    m.latency.push(ms);
    if (m.latency.length > 500) m.latency.shift();
    if (this.log) {
      this.log(
        JSON.stringify({
          _aws: {
            Timestamp: this.now(),
            CloudWatchMetrics: [
              {
                Namespace: "TallyPlate/Desk",
                Dimensions: [["Door"]],
                Metrics: [
                  { Name: "Requests", Unit: "Count" },
                  { Name: "Errors", Unit: "Count" },
                  { Name: "LatencyMs", Unit: "Milliseconds" },
                ],
              },
            ],
          },
          Door: door,
          Requests: 1,
          Errors: status >= 500 ? 1 : 0,
          LatencyMs: Math.round(ms * 100) / 100,
          route,
          status,
          ...(keyId ? { keyId } : {}),
        }),
      );
    }
  }

  /** This instance's own numbers, for the status page. No caller can be told from them. */
  status() {
    const sorted = [...this.metrics.latency].sort((a, b) => a - b);
    const at = (q) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] * 100) / 100 : null);
    const version = callTool("rule_version", {}).structuredContent;
    return {
      service: SERVER_INFO.title,
      version: SERVER_INFO.version,
      ok: true,
      rule: { mealPattern: version.mealPattern.version, rates: version.rates.version },
      doors: { mcp: "/mcp", rest: "/api/v1", openapi: "/api/openapi.json", page: "/" },
      thisInstance: {
        startedAt: new Date(this.started).toISOString(),
        uptimeSeconds: Math.round((this.now() - this.started) / 1000),
        requests: this.metrics.requests,
        byDoor: { ...this.metrics.byDoor },
        byRoute: { ...this.metrics.byRoute },
        serverErrors: this.metrics.errors,
        slowedDown: this.metrics.limited,
        keysIssued: this.metrics.keysIssued,
        latencyMs: { p50: at(0.5), p95: at(0.95), samples: sorted.length },
      },
      limits: { requestsPerMinutePerKey: LIMITS.perMinute, keyValidDays: LIMITS.keyDays, bodyKB: LIMITS.bodyBytes / 1024, mealsPerMenu: LIMITS.menuMeals },
      scale: "Stateless: every request carries what it needs, so the host adds server instances under load. These counts are for the instance that answered this request; the long-term series is in the host's metrics.",
    };
  }

  /** The API described as OpenAPI 3.1, built from the same tool list the MCP server gives. */
  static openapi() {
    const tools = Object.fromEntries(listTools().map((t) => [t.name, t]));
    const refusal = { description: "Refused, with the reason in plain words.", content: { "application/json": { schema: { $ref: "#/components/schemas/Problem" } } } };
    const paths = {
      "/api/v1/keys": {
        post: {
          summary: "Issue a free key. No account and no personal data.",
          security: [],
          responses: { 201: { description: "The key, its id and when it expires." }, 429: refusal },
        },
      },
      "/api/v1/status": { get: { summary: "This server's own numbers: requests, latency, rule versions.", security: [], responses: { 200: { description: "Status." } } } },
      "/api/v1/menu": {
        post: {
          summary: "Check a whole menu at once: each meal's verdict, each day's rules and the dollars at stake.",
          description: 'The same check as the MCP tool "check_menu", which lists only the meals to fix.',
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["meals"],
                  properties: {
                    meals: { type: "array", minItems: 1, maxItems: LIMITS.menuMeals, items: { type: "object", required: ["mealType", "items"], properties: { date: { type: "string" }, label: { type: "string" }, mealType: tools.check_components.inputSchema.properties.mealType, items: tools.check_components.inputSchema.properties.items } } },
                    tier: { type: "string", enum: ["tier_1", "tier_2"] },
                    children: { type: "integer", minimum: 1, maximum: 200 },
                    rulebook: tools.check_menu.inputSchema.properties.rulebook,
                  },
                },
              },
            },
          },
          responses: { 200: { description: "Each meal's verdict, each day's total and a summary." }, 401: refusal, 422: refusal, 429: refusal },
        },
      },
    };
    for (const [path, route] of Object.entries(ROUTES)) {
      const tool = tools[route.tool];
      paths[path] = {
        [route.method.toLowerCase()]: {
          summary: route.summary,
          description: `${tool.description} The same engine answers the MCP tool "${tool.name}".`,
          ...(route.method === "POST" ? { requestBody: { required: true, content: { "application/json": { schema: tool.inputSchema } } } } : {}),
          responses: { 200: { description: "The answer, with the rule version it came from." }, 401: refusal, 422: refusal, 429: refusal },
        },
      };
    }
    return {
      openapi: "3.1.0",
      info: {
        title: "Meal Pattern Desk API",
        version: SERVER_INFO.version,
        description:
          "The US child care food program's meal pattern and day care home payment rates as code. Demo service with a labelled rulebook version; it takes foods and counts only, never anything about a child. Agents use the MCP server at /mcp, which needs no key.",
      },
      servers: [{ url: "/" }],
      security: [{ apiKey: [] }],
      paths,
      components: {
        securitySchemes: { apiKey: { type: "apiKey", in: "header", name: "X-API-Key", description: "Free from POST /api/v1/keys." } },
        schemas: { Problem: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } } } },
      },
    };
  }
}
