// The agents that work for the visitor, by name and by the site each runs on. One that worked
// on the last question is marked, and a line names them in words.
//
// It is read from the runtime's own trace, so it marks what happened. The list itself is in
// the page, and a test holds it to the three networks. The sponsor's rulebook clerk works behind
// the sponsor's assistant, where this page's trace cannot see it, so it has no row of its own.
import { lastTurn } from "./ui/receipt.js";

const REST = "Eight agents on three sites. Ask something, and the ones that worked on it are marked.";

/**
 * The agents that started in some events.
 *
 * :param events: Trace events, such as one turn from lastTurn().
 * :return: Their names as the networks give them, each once, in the order they first worked.
 */
export function workedIn(events) {
  const names = [];
  for (const event of events) {
    if (event.kind === "agent" && event.phase === "start" && !names.includes(event.agent)) names.push(event.agent);
  }
  return names;
}

/**
 * The line above the list.
 *
 * :param called: What the page calls each agent that worked, in order.
 * :return: A sentence that names them, or the line for a page with no question yet.
 */
export function rosterLine(called) {
  if (!called.length) return REST;
  const named = called.length === 1 ? called[0] : `${called.slice(0, -1).join(", ")} and ${called.at(-1)}`;
  return `Worked on your last question: ${named}.`;
}

export class Roster {
  static drawn = "";

  /** Mark the list again each time the trace grows. */
  static start(engine) {
    engine.trace.addEventListener("event", () => Roster.draw(workedIn(lastTurn(engine.trace.events))));
  }

  /** Mark the agents with these names, and say them in the line. Names the list lacks are left out. */
  static draw(names) {
    const key = names.join(" ");
    if (key === Roster.drawn) return;
    Roster.drawn = key;
    const rows = [...document.querySelectorAll("#roster [data-agent]")];
    for (const row of rows) row.classList.toggle("on", names.includes(row.dataset.agent));
    const called = names.map((name) => rows.find((row) => row.dataset.agent === name)?.querySelector("b")?.textContent).filter(Boolean);
    const line = document.querySelector("#roster-line");
    if (line) line.textContent = rosterLine(called);
  }

  static forget() {
    Roster.draw([]);
  }
}
