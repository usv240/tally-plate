// Tests for Meal Pattern Desk's REST API: keys, limits, routes, the menu check and the counts.
// Run from the project folder with: node --test "services/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";

import { DeskApi, LIMITS } from "../api.mjs";
import { callTool } from "../mcp.mjs";
import { respond } from "../site.mjs";
import { answer as lambdaAnswer } from "../../lambda_adapter.mjs";

const LUNCH = [
  { name: "milk", component: "milk" },
  { name: "chicken", component: "meat_alt" },
  { name: "brown rice", component: "grain" },
  { name: "green beans", component: "vegetable" },
];
const FULL_LUNCH = [...LUNCH, { name: "orange slices", component: "fruit" }];

/** An API with a clock the test moves. */
function desk(secret = "s".repeat(64)) {
  const clock = { at: Date.UTC(2026, 11, 24, 12, 0, 0) };
  const lines = [];
  const api = new DeskApi({ secret, now: () => clock.at, log: (line) => lines.push(JSON.parse(line)) });
  const send = (method, path, body, headers = {}) => {
    const reply = api.respond({ method, path, body: body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body), headers });
    return { ...reply, json: reply.body ? JSON.parse(reply.body) : null };
  };
  const newKey = () => send("POST", "/api/v1/keys").json.key;
  return { api, clock, lines, send, newKey };
}

test("a key is issued with no account, and it opens the routes", () => {
  const { send } = desk();
  const issued = send("POST", "/api/v1/keys");
  assert.equal(issued.status, 201);
  assert.match(issued.json.key, /^mpd_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
  assert.match(issued.json.keyId, /^[0-9a-f]{12}$/);
  assert.equal(issued.json.limits.requestsPerMinute, LIMITS.perMinute);
  assert.equal(issued.headers["Access-Control-Allow-Origin"], "*");
  assert.equal(issued.headers["Cache-Control"], "no-store");

  const check = send("POST", "/api/v1/check", { mealType: "lunch", items: LUNCH }, { "x-api-key": issued.json.key });
  assert.equal(check.status, 200);
  assert.equal(check.json.reimbursable, false);
  assert.deepEqual(check.json.missing, ["fruit"]);
  assert.equal(check.headers["RateLimit-Limit"], String(LIMITS.perMinute));
  assert.equal(check.headers["RateLimit-Remaining"], String(LIMITS.perMinute - 1));
  // The same key as a bearer token.
  const version = send("GET", "/api/v1/version", undefined, { authorization: `Bearer ${issued.json.key}` });
  assert.equal(version.json.mealPattern.version, "2026-12");
});

test("the REST routes give the same answers as the MCP tools", () => {
  const { send, newKey } = desk();
  const key = { "x-api-key": newKey() };
  const pairs = [
    ["/api/v1/check", "check_components", { mealType: "lunch", items: FULL_LUNCH }],
    ["/api/v1/pattern", "meal_pattern", { mealType: "snack", ageGroup: "3-5" }],
    ["/api/v1/rate", "payment_rate", { mealType: "lunch", tier: "tier_1", count: 6 }],
    ["/api/v1/claim-day", "claim_day", { served: ["breakfast", "lunch", "supper", "snack"], tier: "tier_2" }],
    ["/api/v1/check", "check_components", { mealType: "breakfast", items: [{ name: "milk" }, { name: "oatmeal" }, { name: "banana" }], rulebook: "proposed_2028" }],
  ];
  for (const [path, tool, args] of pairs) {
    const rest = send("POST", path, args, key);
    assert.equal(rest.status, 200, path);
    assert.deepEqual(rest.json, callTool(tool, args).structuredContent, path);
  }
});

test("one menu can be judged under today's rules and under USDA's proposal, which never passes for law", () => {
  const { send, newKey } = desk();
  const key = { "x-api-key": newKey() };
  const meals = [{ date: "2028-10-02", mealType: "breakfast", items: [{ name: "milk" }, { name: "oatmeal" }, { name: "banana" }] }];
  const today = send("POST", "/api/v1/menu", { meals }, key).json;
  const later = send("POST", "/api/v1/menu", { meals, rulebook: "proposed_2028" }, key).json;
  assert.deepEqual([today.summary.reimbursable, later.summary.reimbursable], [1, 0]);
  assert.deepEqual(later.rule, { mealPattern: "2026-12-04 proposal, as of 2028-10-01", status: "proposed", rates: "2026-2027" });
  assert.match(send("POST", "/api/v1/menu", { meals, rulebook: "2030" }, key).json.error.message, /rulebook must be one of: in_force, proposed_2027/);

  const proposal = send("GET", "/api/v1/proposal", undefined, key);
  assert.equal(proposal.status, 200);
  assert.equal(proposal.json.status, "proposed");
  assert.equal(proposal.json.comments.through, "2027-02-02");
  assert.deepEqual(proposal.json.changes.map((c) => c.about), ["Sugar substitutes", "Vegetables for grains", "Milk substitutes", "Breakfast", "Juice", "Fried food"]);
});

test("no key, a made-up key, another server's key and an old key are all refused", () => {
  const { send, newKey, clock } = desk();
  const body = { mealType: "lunch", items: LUNCH };
  const none = send("POST", "/api/v1/check", body);
  assert.equal(none.status, 401);
  assert.equal(none.json.error.code, "key_needed");
  assert.match(none.json.error.message, /POST \/api\/v1\/keys/);

  assert.equal(send("POST", "/api/v1/check", body, { "x-api-key": "hello" }).json.error.code, "key_refused");
  const real = newKey();
  const forged = `${real.slice(0, -4)}AAAA`;
  assert.equal(send("POST", "/api/v1/check", body, { "x-api-key": forged }).status, 401);
  const elsewhere = desk("t".repeat(64)).newKey();
  assert.equal(send("POST", "/api/v1/check", body, { "x-api-key": elsewhere }).status, 401);

  assert.equal(send("POST", "/api/v1/check", body, { "x-api-key": real }).status, 200);
  clock.at += (LIMITS.keyDays + 1) * 86400 * 1000;
  const old = send("POST", "/api/v1/check", body, { "x-api-key": real });
  assert.equal(old.status, 401);
  assert.match(old.json.error.message, /past its 30 days/);
});

test("a key gets 60 requests a minute, then is told when to come back", () => {
  const { send, newKey, clock } = desk();
  const key = { "x-api-key": newKey() };
  const other = { "x-api-key": newKey() };
  for (let i = 0; i < LIMITS.perMinute; i += 1) assert.equal(send("GET", "/api/v1/version", undefined, key).status, 200);
  const slowed = send("GET", "/api/v1/version", undefined, key);
  assert.equal(slowed.status, 429);
  assert.equal(slowed.json.error.code, "slow_down");
  assert.ok(Number(slowed.headers["Retry-After"]) >= 1 && Number(slowed.headers["Retry-After"]) <= 60);
  // Another key is not slowed by this one.
  assert.equal(send("GET", "/api/v1/version", undefined, other).status, 200);
  clock.at += 61000;
  assert.equal(send("GET", "/api/v1/version", undefined, key).status, 200);
});

test("key issuing itself is limited", () => {
  const { send } = desk();
  for (let i = 0; i < LIMITS.keysPerMinute; i += 1) assert.equal(send("POST", "/api/v1/keys").status, 201);
  assert.equal(send("POST", "/api/v1/keys").status, 429);
});

test("bad requests are refused in plain words", () => {
  const { send, newKey } = desk();
  const key = { "x-api-key": newKey() };
  assert.equal(send("POST", "/api/v1/check", "{not json", key).json.error.code, "not_json");
  const wrong = send("POST", "/api/v1/check", { mealType: "brunch", items: LUNCH }, key);
  assert.equal(wrong.status, 422);
  assert.match(wrong.json.error.message, /Unknown meal "brunch"/);
  assert.equal(send("POST", "/api/v1/check", { mealType: "lunch", items: LUNCH, child: "Nia" }, key).status, 422, "unknown fields are refused, so nothing about a child is taken");
  assert.equal(send("POST", "/api/v1/check", "x".repeat(LIMITS.bodyBytes + 1), key).status, 413);
  assert.equal(send("GET", "/api/v1/check", undefined, key).status, 405);
  assert.equal(send("GET", "/api/v1/nothing", undefined, key).status, 404);
  const preflight = send("OPTIONS", "/api/v1/check");
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers["Access-Control-Allow-Headers"], /x-api-key/);
});

test("a whole menu is checked at once, with the dollars at stake", () => {
  const { send, newKey } = desk();
  const key = { "x-api-key": newKey() };
  const menu = send(
    "POST",
    "/api/v1/menu",
    {
      tier: "tier_1",
      children: 6,
      meals: [
        { date: "2026-12-21", label: "Monday lunch", mealType: "lunch", items: FULL_LUNCH },
        { date: "2026-12-22", mealType: "lunch", items: LUNCH },
        { date: "2026-12-22", mealType: "snack", items: [{ name: "crackers", component: "grain" }, { name: "apple slices", component: "fruit" }] },
      ],
    },
    key,
  );
  assert.equal(menu.status, 200);
  assert.deepEqual(menu.json.meals.map((m) => m.reimbursable), [true, false, true]);
  assert.equal(menu.json.meals[1].smallestFix.length > 0, true);
  // Tier 1: lunch 3.31 and snack 0.98 per child, for six children.
  assert.deepEqual(menu.json.summary, { meals: 3, reimbursable: 2, toFix: 1, overDailyMaximum: 0, tier: "tier_1", children: 6, wouldBePaid: 25.74, atStake: 19.86, wholeGrainAtRisk: 0, currency: "USD" });
  assert.deepEqual(menu.json.rule, { mealPattern: "2026-12", status: "in_force", rates: "2026-2027" });

  assert.equal(send("POST", "/api/v1/menu", { meals: [] }, key).status, 422);
  assert.equal(send("POST", "/api/v1/menu", { meals: Array(LIMITS.menuMeals + 1).fill({ mealType: "lunch", items: LUNCH }) }, key).status, 422);
  const bad = send("POST", "/api/v1/menu", { meals: [{ mealType: "lunch", items: FULL_LUNCH }, { mealType: "lunch", items: [] }] }, key);
  assert.match(bad.json.error.message, /^meals\[1\]/);
});

test("the status page counts requests and never holds a key", () => {
  const { send, newKey, lines, api } = desk();
  const secret = newKey();
  send("POST", "/api/v1/check", { mealType: "lunch", items: LUNCH }, { "x-api-key": secret });
  send("POST", "/api/v1/check", { mealType: "lunch", items: LUNCH });
  api.record("mcp", "tools/call rule_version", 200, 1.5);
  const status = send("GET", "/api/v1/status");
  assert.equal(status.status, 200);
  assert.equal(status.json.ok, true);
  assert.deepEqual(status.json.rule, { mealPattern: "2026-12", rates: "2026-2027" });
  assert.equal(status.json.thisInstance.keysIssued, 1);
  assert.deepEqual(status.json.thisInstance.byDoor, { api: 3, mcp: 1 });
  assert.equal(status.json.thisInstance.byRoute["/api/v1/check"], 2);
  assert.equal(status.json.thisInstance.latencyMs.samples, 4);
  assert.ok(!status.body.includes(secret) && !status.body.includes("mpd_"));

  // One metric line per request, in the form CloudWatch reads, with the key's id and never the key.
  assert.equal(lines.length, 5);
  for (const line of lines) {
    assert.equal(line._aws.CloudWatchMetrics[0].Namespace, "TallyPlate/Desk");
    assert.deepEqual(line._aws.CloudWatchMetrics[0].Dimensions, [["Door"]]);
    assert.equal(line.Requests, 1);
    assert.ok(!JSON.stringify(line).includes("mpd_"));
  }
  assert.match(lines[1].keyId, /^[0-9a-f]{12}$/);
  assert.equal(lines[2].keyId, undefined);
});

test("the API is described as OpenAPI from the same tool list", () => {
  const { send } = desk();
  const doc = send("GET", "/api/openapi.json").json;
  assert.equal(doc.openapi, "3.1.0");
  assert.deepEqual(Object.keys(doc.paths).sort(), ["/api/v1/check", "/api/v1/claim-day", "/api/v1/keys", "/api/v1/menu", "/api/v1/pattern", "/api/v1/proposal", "/api/v1/rate", "/api/v1/status", "/api/v1/version"]);
  assert.equal(doc.paths["/api/v1/check"].post.requestBody.content["application/json"].schema.required.includes("items"), true);
  assert.equal(doc.components.securitySchemes.apiKey.name, "X-API-Key");
});

test("the Desk's server answers the API beside its pages and /mcp, also through Lambda", async () => {
  const issued = await respond({ method: "POST", path: "/api/v1/keys" });
  assert.equal(issued.status, 201);
  const key = JSON.parse(issued.body).key;
  const viaLambda = await lambdaAnswer(
    { rawPath: "/api/v1/check", requestContext: { http: { method: "POST" } }, headers: { "x-api-key": key }, body: JSON.stringify({ mealType: "lunch", items: FULL_LUNCH }) },
    (request) => respond(request),
  );
  assert.equal(viaLambda.statusCode, 200);
  assert.equal(JSON.parse(viaLambda.body).reimbursable, true);
  // MCP calls are counted too, and still need no key.
  const mcp = await respond({ method: "POST", path: "/mcp", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "rule_version", arguments: {} } }) });
  assert.equal(mcp.status, 200);
  const status = JSON.parse((await respond({ method: "GET", path: "/api/v1/status" })).body);
  assert.ok(status.thisInstance.byRoute["tools/call rule_version"] >= 1);
  assert.ok(status.thisInstance.byDoor.mcp >= 1 && status.thisInstance.byDoor.api >= 2);
  // The page is still served.
  assert.equal((await respond({ method: "GET", path: "/" })).status, 200);
});
