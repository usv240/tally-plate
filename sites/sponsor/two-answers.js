// "One lunch, two answers": the same plate under the federal meal pattern and under this sponsor's
// own rule. Both verdicts come from the code that answers a home's agent.
import { SPONSOR } from "./js/sponsor.js";
import { App } from "./script.js";
import { RULES } from "./shared/rulebook.mjs";
import { checkMeal, tallyOf } from "./shared/rules.mjs";
import { buildTally, el } from "./ui/ui.js";

const { foods: LUNCH, choices: CHOICES } = SPONSOR.example;
const AGES = ["3-5"];

export class TwoAnswers {
  static start() {
    TwoAnswers.boxes = ["#answer-federal", "#answer-ours"].map((id) => {
      const box = document.querySelector(id);
      const tally = buildTally(tallyOf(RULES, "lunch").map(({ name }) => name), "Paid");
      const words = el("p");
      box.append(tally, words);
      return { tally, words };
    });
    const fifth = document.querySelector("#fifth");
    fifth.addEventListener("click", (event) => {
      const picked = event.target.closest("[data-pick]");
      if (!picked) return;
      for (const button of fifth.children) button.setAttribute("aria-pressed", String(button === picked));
      TwoAnswers.draw(picked.dataset.pick);
    });
    TwoAnswers.draw("0");
  }

  /** :param pick: Which choice fills the fifth part, by its place in the list, or "none". */
  static draw(pick) {
    const meal = { items: [...LUNCH, ...(CHOICES[pick] ? [CHOICES[pick]] : [])], mealType: "lunch", ageGroups: AGES };
    const federal = checkMeal(RULES, meal);
    const ours = App.page.precheckMeal(meal);
    const [first, second] = TwoAnswers.boxes;
    TwoAnswers.show(first, federal.missing, federal.reimbursable,
      federal.reimbursable
        ? federal.onJuice
          ? "Juice can be the fruit at one meal a day."
          : federal.labelChecks.includes("cn_label")
            ? "Every part is on the plate. Shop-bought nuggets count with a CN label."
            : "Every part is on the plate."
        : federal.smallestFix);
    TwoAnswers.show(second, ours.missing, ours.wouldBePaid,
      ours.wouldBePaid ? (SPONSOR.rules.length ? `Every part is on the plate, and our own ${SPONSOR.rules.length > 1 ? "rules are" : "rule is"} met.` : "Every part is on the plate.") : ours.smallestFix);
  }

  static show({ tally, words }, missing, paid, reason) {
    const parts = tallyOf(RULES, "lunch", missing);
    parts.forEach(({ filled }, at) => tally.children[at].classList.toggle("on", filled));
    tally.lastElementChild.classList.toggle("on", paid);
    words.textContent = reason;
  }
}
