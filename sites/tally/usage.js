// What the assistant has cost on the visitor's own key this month, at the provider's own prices.
//
// Only an answer that came with its price is counted. With no key, or with a provider that
// sends no price, nothing is counted and the page shows no line. The count is two numbers and
// a month, and it stays in this browser.
import { App } from "./script.js";
import { dollars, lastTurn, spent } from "./ui/receipt.js";

const KEPT = "tally-plate-usage";

/**
 * The month's count with one more priced answer in it.
 *
 * :param kept: The count so far, or null.
 * :param month: The month the answer came in, such as "2026-12".
 * :param costUsd: What the provider said the answer cost.
 * :return: The new count. Another month starts again from this answer.
 */
export function withAnswer(kept, month, costUsd) {
  const same = kept?.month === month ? kept : { answers: 0, costUsd: 0 };
  return { month, answers: same.answers + 1, costUsd: Math.round((same.costUsd + costUsd) * 1e6) / 1e6 };
}

/**
 * The line for the month's panel.
 *
 * :param kept: The count so far, or null.
 * :param month: This month.
 * :return: The sentence, or "" when no priced answer came this month.
 */
export function usageLine(kept, month) {
  if (kept?.month !== month || !kept.answers) return "";
  const answers = kept.answers === 1 ? "1 answer" : `${kept.answers} answers`;
  return `The assistant, on your own key this month: ${answers} for ${dollars(kept.costUsd)}, at your provider's prices.`;
}

export class Usage {
  static month = () => App.page.today().slice(0, 7);

  static read() {
    try {
      return JSON.parse(localStorage.getItem(KEPT));
    } catch {
      return null;
    }
  }

  /** Count each answer once, when its run ends. */
  static start(engine) {
    let counted = null;
    engine.trace.addEventListener("event", () => {
      const events = engine.trace.events;
      const last = events.at(-1);
      if (last?.kind !== "run" || last.phase !== "end" || last === counted) return;
      counted = last;
      const cost = spent(lastTurn(events));
      if (cost === null) return;
      localStorage.setItem(KEPT, JSON.stringify(withAnswer(Usage.read(), Usage.month(), cost)));
      Usage.draw();
    });
  }

  static draw() {
    const line = usageLine(Usage.read(), Usage.month());
    const box = document.querySelector("#month-usage");
    box.textContent = line;
    box.hidden = !line;
  }

  static forget() {
    localStorage.removeItem(KEPT);
    Usage.draw();
  }
}
