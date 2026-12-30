// A deadline as a calendar file.
import assert from "node:assert/strict";
import { test } from "node:test";

import { deadlineCalendar } from "../ics.mjs";

test("a deadline becomes one all-day event with a reminder, in a valid calendar file", () => {
  const text = deadlineCalendar({ date: "2027-01-31", title: "File the December claim", details: "Check the counts, then file; it is due today.", uid: "claim-2026-12@tally-plate", stamp: new Date("2026-12-29T12:00:00Z") });
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(text, /\r\nDTSTART;VALUE=DATE:20270131\r\n/);
  assert.match(text, /\r\nDTEND;VALUE=DATE:20270201\r\n/);
  assert.match(text, /\r\nTRIGGER:-P3D\r\n/);
  assert.ok(text.includes(String.raw`DESCRIPTION:Check the counts\, then file\; it is due today.`));
  assert.match(text, /\r\nDTSTAMP:20261229T120000Z\r\n/);
  assert.ok(text.split("\r\n").every((line) => line.length <= 75));
  assert.throws(() => deadlineCalendar({ date: "Jan 31", title: "x", uid: "y" }), /YYYY-MM-DD/);
});
