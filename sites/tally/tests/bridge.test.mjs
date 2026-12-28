// The meal check Tally Plate shares with every agent site, through its action bridge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerActions } from "../bridge/bridge-actions.js";

const shared = () => {
  const list = [];
  registerActions({ register: (definition) => list.push(definition) });
  return list;
};

const LUNCH = [
  { name: "milk", component: "milk" },
  { name: "chicken", component: "meat_alt" },
  { name: "brown rice", component: "grain" },
  { name: "green beans", component: "vegetable" },
];

test("the bridge shares one read, the meal check, with every site", () => {
  const [check, ...rest] = shared();
  assert.equal(rest.length, 0);
  assert.equal(check.name, "check_meal");
  assert.equal(check.effect, "read");
  assert.equal(check.availability, "bridge");
  assert.deepEqual(check.callerOrigins, ["*"]);
  const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  assert.ok(manifest.actions.agentTools.includes("check_meal"));
  const bridge = JSON.parse(readFileSync(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
  assert.equal(bridge.actions.module, "./bridge-actions.js");
});

test("it applies the public rules to the foods given, and nothing else", () => {
  const [check] = shared();
  const missing = check.execute({ items: LUNCH, mealType: "lunch" });
  assert.equal(missing.reimbursable, false);
  assert.deepEqual(missing.missing, ["fruit"]);
  assert.deepEqual(missing.ageGroups, ["3-5"]);
  assert.equal(missing.payment.perChild.tier_1, 3.31);
  assert.match(missing.rule.paragraph, /7 CFR 226\.20/);
  const paid = check.execute({ items: [...LUNCH, { name: "orange slices", component: "fruit" }], mealType: "lunch", ageGroups: ["1-2"] });
  assert.equal(paid.reimbursable, true);
  assert.deepEqual(paid.ageGroups, ["1-2"]);
  // A frame with no page has no children, allergies or log to tell about.
  assert.equal("allergy" in paid, false);
  assert.equal("notCounted" in paid, false);
});

test("it refuses input the page would refuse", () => {
  const [check] = shared();
  // The runtime checks inputSchema first (at least one item); the rules check the rest.
  assert.equal(check.inputSchema.properties.items.minItems, 1);
  assert.equal(check.execute({ items: [{ name: "milk", component: "soda" }], mealType: "lunch" }).ok, false);
});
