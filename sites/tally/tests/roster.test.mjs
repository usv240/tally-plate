// The list of agents: it marks what the trace says worked, and it holds the agents of the
// three networks and no other.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rosterLine, workedIn } from "../roster.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
/** The agents of a built network, front agent first. Tools the site's own code runs are left out. */
const agentsOf = (path) => JSON.parse(read(path)).tools.filter((tool) => tool.function).map((tool) => tool.name);

test("each agent that started is named once, in the order it first worked", () => {
  const events = [
    { kind: "run", phase: "start" },
    { kind: "agent", phase: "start", agent: "tally_assistant", origin: "127.0.0.1:8083" },
    { kind: "agent", phase: "start", agent: "plate_advocate", origin: "127.0.0.1:8083" },
    { kind: "agent", phase: "end", agent: "plate_advocate", origin: "127.0.0.1:8083" },
    { kind: "agent", phase: "start", agent: "plate_sceptic", origin: "127.0.0.1:8083" },
    { kind: "agent", phase: "start", agent: "sponsor_assistant", origin: "localhost:8084" },
    { kind: "tool", phase: "end", tool: "website_check_meal" },
    { kind: "agent", phase: "start", agent: "plate_advocate", origin: "127.0.0.1:8083" },
  ];
  assert.deepEqual(workedIn(events), ["tally_assistant", "plate_advocate", "plate_sceptic", "sponsor_assistant"]);
  assert.deepEqual(workedIn([]), []);
});

test("the line names the agents that worked, and says what to do before any question", () => {
  assert.match(rosterLine([]), /^Eight agents on three sites\. Ask something/);
  assert.equal(rosterLine(["Tally assistant"]), "Worked on your last question: Tally assistant.");
  assert.equal(rosterLine(["Tally assistant", "Plate advocate", "Plate sceptic"]), "Worked on your last question: Tally assistant, Plate advocate and Plate sceptic.");
});

test("the page lists this site's agents and the one that answers at each partner", () => {
  const page = read("../index.html");
  const listed = [...page.matchAll(/<li[^>]* data-agent="([a-z_]+)"/g)].map((found) => found[1]);
  const sponsor = agentsOf("../../sponsor/sponsor_desk.network.json");
  const desk = agentsOf("../../desk/meal_pattern_desk.network.json");
  assert.deepEqual(listed, [...agentsOf("../tally_plate.network.json"), sponsor[0], desk[0]]);
  // Eight agents in all. The one with no row works behind the sponsor's assistant, and its row says so.
  assert.equal(listed.length + sponsor.length - 1 + desk.length - 1, 8);
  assert.deepEqual(sponsor.slice(1), ["rulebook_clerk"]);
  assert.match(page, /Behind it, the sponsor's rulebook clerk reads the federal rulebook\./);
  assert.match(page, /id="roster-line" role="status">Eight agents on three sites\./);
});
