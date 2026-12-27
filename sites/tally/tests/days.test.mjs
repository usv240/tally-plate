// The month's chart: every day of the month, and each logged meal on its own day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { daysOf } from "../days.js";
import { TallyPage } from "../script.js";

test("a month has one entry for each of its days, and a meal sits on the day it was served", () => {
  const meals = [
    { date: "2027-02-01", reimbursable: true },
    { date: "2027-02-01", reimbursable: false },
    { date: "2027-02-28", reimbursable: true },
    { date: "2027-03-01", reimbursable: true },
  ];
  const days = daysOf("2027-02", meals);
  assert.equal(days.length, 28);
  assert.deepEqual(days[0], { date: "2027-02-01", day: 1, counted: 1, lost: 1 });
  assert.deepEqual(days[27], { date: "2027-02-28", day: 28, counted: 1, lost: 0 });
  assert.equal(days.reduce((sum, day) => sum + day.counted + day.lost, 0), 3);
});

test("the sample month's chart holds every meal the page logged this month", () => {
  const page = new TallyPage({ now: () => new Date(2026, 11, 18, 12) });
  page.loadSampleMonth();
  const month = page.currentMonth();
  const meals = page.countedIn(month);
  const days = daysOf(month, meals);
  assert.equal(days.length, 31);
  assert.equal(days.reduce((sum, day) => sum + day.counted + day.lost, 0), meals.length);
  assert.ok(days.some((day) => day.lost > 0), "The sample month has a meal that did not count, so the chart shows one.");
  assert.ok(days.every((day) => day.date > page.today() ? day.counted + day.lost === 0 : true), "No meal is logged on a day still to come.");
});
