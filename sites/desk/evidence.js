// Which rules an answer used. The assistant's tool calls say so themselves: each one names a meal,
// an age group or a tier. The same rules light up on the page, and the receipt links to them, so a
// visitor can check an answer against the rulebook it came from.
//
// Importing this touches no document, because Node tests import site.js, which imports this.

import { lastTurn } from "./ui/receipt.js";

const MEALS = ["breakfast", "lunch", "supper", "snack"];
const AGES = ["1-2", "3-5", "6-12", "13-18"];

/**
 * The rules a turn's tool calls looked up.
 *
 * :param events: The turn's trace events.
 * :return: [{id, name}], in the order they were first used. `id` is the element that shows the rule.
 */
export function rulesUsed(events) {
  const used = new Map();
  // A tool call holds a model's words, so a name counts only when the page has a rule for it.
  const needs = (meal) => MEALS.includes(meal) && used.set(`rule-${meal}`, `What ${meal} needs`);
  const pays = (meal) => MEALS.includes(meal) && used.set(`rate-${meal}`, `What ${meal} pays`);
  const milk = (age) => AGES.includes(age) && used.set(`milk-${age}`, `Milk for ages ${age}`);
  const book = (id) => /^proposed_202[789]$/.test(id ?? "") && used.set(`stage-${id}`, `USDA's proposal for ${id.slice(-4)}`);
  for (const { kind, phase, status, method, args } of events) {
    if (kind !== "mcp_call" || phase !== "end" || status === "error" || method !== "tools/call") continue;
    const asked = args?.arguments ?? {};
    const meals = [asked.mealType, ...(Array.isArray(asked.meals) ? asked.meals.map((meal) => meal?.mealType) : [])];
    switch (args?.name) {
      case "rule_version":
        used.set("version-line", "The rules in force");
        break;
      case "meal_pattern":
        meals.forEach(needs);
        milk(asked.ageGroup);
        break;
      case "check_components":
      case "check_menu":
        meals.forEach(needs);
        break;
      case "payment_rate":
        meals.forEach(pays);
        break;
      case "claim_day":
        used.set("daily-limit", "The daily limit");
        (Array.isArray(asked.served) ? asked.served : []).forEach(pays);
        break;
      case "proposed_changes":
        used.set("stages", "USDA's proposal");
        break;
    }
    book(asked.rulebook);
  }
  return [...used].map(([id, name]) => ({ id, name }));
}

/** Lights up the rules on the page, and names them for the receipt. */
export class Evidence {
  /**
   * Follow the agent's work, and light up each rule as it is used.
   *
   * :param trace: The runtime's trace.
   */
  static start(trace) {
    trace.addEventListener("event", ({ detail }) => {
      if (detail.kind === "run" && detail.phase === "start") Evidence.light([]);
      if (detail.kind === "mcp_call" && detail.phase === "end") Evidence.light(lastTurn(trace.events));
    });
  }

  /** The receipt's row for one turn, with a link to each rule. */
  static rows(events) {
    const used = rulesUsed(events);
    if (!used.length) return [];
    return [{ name: "Rules it used", about: "Read from the tool calls the agent made. Each link goes to that rule on this page, which is lit up.", links: used.map(({ id, name }) => ({ href: `#${id}`, text: name })) }];
  }

  /** Light up these rules, and put out the ones from the answer before. */
  static light(events) {
    for (const node of document.querySelectorAll(".used")) {
      node.classList.remove("used");
      node.querySelector(".used-note")?.remove();
    }
    for (const { id } of rulesUsed(events)) {
      const node = document.getElementById(id);
      if (!node) continue;
      node.classList.add("used");
      const note = document.createElement("span");
      note.className = "used-note";
      note.textContent = "Used in the last answer";
      (node.matches("tr") ? node.querySelector("th") : node).append(note);
    }
  }
}
