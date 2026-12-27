// A request the checks turn away is kept with its reason, and the provider can ask a person to
// look again. The record holds nothing about a person.
import assert from "node:assert/strict";
import { test } from "node:test";

import { WriteWindow } from "../bridge/claim-window.js";
import { SponsorStore } from "../js/sponsor-store.js";

const DECEMBER = () => new Date(2026, 11, 23, 12, 0, 0);
function memory() {
  const values = new Map();
  return { getItem: (k) => (values.has(k) ? values.get(k) : null), setItem: (k, v) => values.set(k, String(v)) };
}
// The month's claim with 12 lunches added, and the total raised to match.
const PADDED = { month: "2026-11", tier: "tier_1", breakfasts: 126, lunches: 126, suppers: 0, snacks: 126, expectedAmount: 759.78 };

test("a turned-away request is kept with a reference, the month, the total and the reason", () => {
  const store = new SponsorStore({ storage: memory(), now: DECEMBER });
  const first = store.keepRefusal(PADDED, "The numbers differ. Nothing was sent.", "127.0.0.1:8083");
  assert.deepEqual(first, { reference: "WH-LOOK-0001", month: "2026-11", amount: 759.78, reason: "The numbers differ. Nothing was sent.", receivedAt: DECEMBER().toISOString(), via: "127.0.0.1:8083", askedAt: "" });
  assert.equal(store.keepRefusal({ month: "soon", expectedAmount: "a lot" }, "No such month.").reference, "WH-LOOK-0002");
  // A month or a total that cannot be read is left out, not shown as it came.
  assert.deepEqual(store.turnedAway().map(({ month, amount }) => [month, amount]), [["2026-11", 759.78], ["", null]]);
  // Nothing about a person is in a record.
  assert.deepEqual(Object.keys(first), ["reference", "month", "amount", "reason", "receivedAt", "via", "askedAt"]);
});

test("asking for a second look marks the record once, and an unknown reference gets a reason", () => {
  let now = DECEMBER();
  const store = new SponsorStore({ storage: memory(), now: () => now });
  const { reference } = store.keepRefusal(PADDED, "The numbers differ.");
  assert.deepEqual(store.askSecondLook(reference), { ok: true, reference, askedAt: DECEMBER().toISOString() });
  now = new Date(2026, 11, 24, 9, 0, 0);
  assert.equal(store.askSecondLook(reference).askedAt, DECEMBER().toISOString());
  assert.deepEqual(store.askSecondLook("WH-LOOK-0099"), { ok: false, reason: "We have no request with that reference." });
  assert.equal(store.turnedAway()[0].askedAt, DECEMBER().toISOString());
});

test("the desk keeps the newest twenty, and erasing the demo claims erases them too", () => {
  const store = new SponsorStore({ storage: memory(), now: DECEMBER });
  for (let n = 0; n < 23; n += 1) store.keepRefusal(PADDED, "The numbers differ.");
  const kept = store.turnedAway();
  assert.equal(kept.length, 20);
  assert.equal(kept.at(-1).reference, "WH-LOOK-0023");
  store.clearClaims();
  assert.deepEqual(store.turnedAway(), []);
});

test("the claim window's refusal says how to contest it, and gives the reference", () => {
  const refused = WriteWindow.start(PADDED, { callerOrigin: "http://127.0.0.1:8083", slyData: { claim: { ...PADDED, lunches: 114, amount: 720.06 } } });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /Nothing was sent\./);
  assert.match(refused.reason, /To contest this, ask a person at Wren Hill Food Program to look again: it is kept as WH-LOOK-\d{4} on the sponsor's page, under Claims received\.$/);
  assert.match(refused.secondLook.reference, /^WH-LOOK-\d{4}$/);
  assert.ok(!/WH-\d{4}/.test(refused.reason), "A refusal must not look like a filed claim's reference.");
});
