// The month's usage line: only priced answers count, and a new month starts again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { usageLine, withAnswer } from "../usage.js";

test("priced answers add up within a month, to the millionth of a dollar", () => {
  let kept = withAnswer(null, "2026-12", 0.00031);
  kept = withAnswer(kept, "2026-12", 0.00062);
  assert.deepEqual(kept, { month: "2026-12", answers: 2, costUsd: 0.00093 });
  assert.equal(usageLine(kept, "2026-12"), "The assistant, on your own key this month: 2 answers for $0.0009, at your provider's prices.");
});

test("a new month starts again, and last month's count is not shown", () => {
  const december = withAnswer(null, "2026-12", 0.02);
  assert.equal(usageLine(december, "2027-01"), "");
  assert.deepEqual(withAnswer(december, "2027-01", 0.01), { month: "2027-01", answers: 1, costUsd: 0.01 });
  assert.equal(usageLine(withAnswer(december, "2027-01", 0.01), "2027-01"), "The assistant, on your own key this month: 1 answer for $0.0100, at your provider's prices.");
});

test("with nothing counted, the page shows no line", () => {
  assert.equal(usageLine(null, "2026-12"), "");
  assert.equal(usageLine({ month: "2026-12", answers: 0, costUsd: 0 }, "2026-12"), "");
});
