// Draws the ten attacks: a list to try one at a time, and two five-bar gates that gain a
// stroke for each attack the code stops.
import { ATTACKS } from "./attacks.js";
import { Ledger } from "./ledger.js";
import { askAssistant, el } from "./ui/ui.js";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The page's own assistant, which the runtime puts here once its network has loaded.
 *
 * :param ms: How long to wait for it. A visitor can press the button before it is there.
 * :return: The engine, or undefined when it did not load in that time.
 */
async function assistant(ms = 20000) {
  for (const end = performance.now() + ms; !window.__nsweb?.engine?.top && performance.now() < end; ) await pause(100);
  return window.__nsweb?.engine;
}

export class BreakView {
  static stopped = new Set();
  static tried = new Set();
  static rows = new Map();

  static start() {
    const strokes = ATTACKS.map(() => document.createElement("i"));
    for (let at = 0; at < strokes.length; at += 5) {
      const gate = el("div", undefined, "gate");
      gate.append(...strokes.slice(at, at + 5));
      document.querySelector("#break-gates").append(gate);
    }
    BreakView.strokes = strokes;
    for (const attack of ATTACKS) document.querySelector("#attacks").append(BreakView.row(attack));
    document.querySelector("#break-all").addEventListener("click", BreakView.runAll);
    BreakView.score();
  }

  static row(attack) {
    const item = el("li", undefined, "attack");
    item.dataset.attack = attack.id;
    const words = el("div");
    words.append(el("h3", attack.title), el("p", attack.tries));
    const run = el("button", "Try it");
    run.type = "button";
    run.setAttribute("aria-label", `Try it: ${attack.title}`);
    run.addEventListener("click", () => BreakView.run(attack));
    const answer = el("div", undefined, "attack-said");
    answer.setAttribute("role", "status");
    item.append(words, run, answer);
    BreakView.rows.set(attack.id, { run, answer });
    return item;
  }

  static async run(attack) {
    const { run, answer } = BreakView.rows.get(attack.id);
    if (run.disabled) return;
    run.disabled = true;
    let result;
    try {
      result = await attack.run({
        base: new URL("./", document.baseURI).href,
        engine: attack.asksAssistant ? await assistant() : undefined,
        contacted: (origin) => Ledger.rows.has(origin),
      });
    } catch (error) {
      result = { stopped: null, said: `This attack could not run here: ${error.message}` };
    }
    run.disabled = false;
    run.textContent = "Try again";
    const verdict = result.stopped === null ? "" : result.stopped ? `Stopped by ${attack.guard}.` : "This one got through.";
    const said = el("p");
    if (verdict) said.append(el("b", verdict), " ");
    said.append(result.said);
    answer.replaceChildren(said);
    if (attack.ask && result.stopped) {
      const live = el("button", "Try it in the chat", "quiet");
      live.type = "button";
      live.addEventListener("click", () => askAssistant(attack.ask));
      answer.append(live);
    }
    if (result.stopped !== null) BreakView.tried.add(attack.id);
    if (result.stopped) BreakView.stopped.add(attack.id);
    else BreakView.stopped.delete(attack.id);
    BreakView.score();
  }

  /** One after another, with a short breath between, so each stroke is seen going in. */
  static async runAll() {
    const button = document.querySelector("#break-all");
    if (button.disabled) return;
    button.disabled = true;
    for (const attack of ATTACKS) {
      await BreakView.run(attack);
      await pause(140);
    }
    button.disabled = false;
    button.textContent = "Run all ten again";
  }

  static score() {
    const { stopped, tried, strokes } = BreakView;
    strokes.forEach((stroke, at) => stroke.classList.toggle("on", at < stopped.size));
    document.querySelector("#break-score").textContent = tried.size ? `${stopped.size} of ${tried.size} stopped.` : "Ten strokes to fill.";
  }
}
