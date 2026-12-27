// Draws a whole menu: samples to start from, a visitor's own file, the rules to judge it by,
// and a comment for USDA begun from it. The file is read here and sent nowhere.
import { capital, children, dayName, mealsNamed, money, some } from "./format.js";
import { menuToCsv, parseMenu, PRESETS } from "./shared/menu.mjs";
import { commentDraft, compareRulebooks, IN_FORCE, longDate, reasonsFor } from "./shared/proposal.mjs";
import { PROPOSAL, RATES, RULES } from "./shared/rulebook.mjs";
import { download, el } from "./ui/ui.js";

const monthYear = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export class MenuView {
  static menu = PRESETS[0];
  static rulebook = IN_FORCE;

  static start() {
    const presets = document.querySelector("#presets");
    for (const preset of PRESETS) {
      const card = el("button", undefined, "preset");
      card.type = "button";
      card.dataset.preset = preset.id;
      card.append(el("strong", preset.name), el("span", preset.about));
      card.addEventListener("click", () => MenuView.show(preset));
      presets.append(card);
    }
    document.querySelector("#menu-file").addEventListener("change", MenuView.onFile);
    document.querySelector("#menu-csv").addEventListener("click", () => download("tally-menu.csv", menuToCsv(MenuView.menu), "text/csv"));
    document.querySelector("#menu-json").addEventListener("click", () => {
      const { meals, children: count, tier } = MenuView.menu;
      download("tally-menu.json", JSON.stringify({ children: count, tier, meals }, null, 2), "application/json");
    });
    // A phone shows the meals to fix and the first few others until asked for the rest.
    document.querySelector("#menu-all").addEventListener("click", () => document.querySelector("#menu-table").classList.add("all"));
    MenuView.drawProposal();
    MenuView.show(PRESETS[0]);
  }

  static async onFile(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const read = parseMenu(await file.text());
    if (read.ok) {
      MenuView.show({ id: "own", ...read.menu });
      return;
    }
    document.querySelector("#menu-summary").textContent = read.reason;
    document.querySelector("#menu-notes").replaceChildren();
    document.querySelector("#menu-rows").replaceChildren();
  }

  /** Judge a menu by every rulebook, and draw the chosen one's answer. */
  static show(menu) {
    MenuView.menu = menu;
    document.querySelector("#menu-table").classList.toggle("all", menu.meals.length <= 5);
    MenuView.compared = compareRulebooks(RULES, PROPOSAL, RATES, menu);
    for (const card of document.querySelectorAll("#presets .preset")) card.setAttribute("aria-pressed", String(card.dataset.preset === menu.id));
    MenuView.drawJudge();
    MenuView.drawAnswer();
    // An open draft was begun from the menu before this one. Words the visitor added stay.
    const draft = document.querySelector("#comment-text");
    if (!document.querySelector("#comment").hidden && draft.value === MenuView.draft) MenuView.fillDraft();
  }

  /** Four buttons that are also the chart: each bar is what the menu pays under those rules. */
  static drawJudge() {
    const most = Math.max(...MenuView.compared.map((step) => step.summary.wouldBePaid), 0.01);
    const box = document.querySelector("#judge");
    if (!box.children.length) {
      for (const { id } of MenuView.compared) {
        const button = el("button", undefined, "judge-by");
        button.type = "button";
        button.dataset.rulebook = id;
        const bar = el("span", undefined, "judge-bar");
        bar.setAttribute("aria-hidden", "true");
        bar.append(document.createElement("i"));
        button.append(el("span", undefined, "judge-pays"), bar, el("span", undefined, "judge-from"));
        button.addEventListener("click", () => MenuView.judgeBy(id));
        box.append(button);
      }
    }
    MenuView.compared.forEach((step, at) => {
      const button = box.children[at];
      const { wouldBePaid } = step.summary;
      button.setAttribute("aria-pressed", String(step.id === MenuView.rulebook));
      button.querySelector(".judge-pays").textContent = money(wouldBePaid);
      button.querySelector(".judge-from").textContent = step.id === IN_FORCE ? "Today" : monthYear(step.from);
      button.querySelector("i").style.transform = `scaleY(${Math.max(wouldBePaid / most, 0.012)})`;
    });
  }

  static judgeBy(id) {
    MenuView.rulebook = id;
    MenuView.drawJudge();
    MenuView.drawAnswer();
  }

  static drawAnswer() {
    const step = MenuView.compared.find((one) => one.id === MenuView.rulebook);
    const today = MenuView.compared[0];
    document.querySelector("#menu-summary").textContent = step === today ? MenuView.sayToday(step) : MenuView.sayThen(step);
    document.querySelector("#menu-notes").replaceChildren(...MenuView.notes(step).map((note) => el("li", note)));
    document.querySelector("#menu-rows").replaceChildren(...step.meals.map((meal, at) => {
      const stops = step !== today && step.stopped.includes(at);
      const answer = meal.reimbursable
        ? meal.overDailyMaximum ? "Counts, past the daily maximum" : "Counts"
        : `${stops ? "Would stop counting. " : ""}${meal.smallestFix || meal.flags[0] || "Does not count"}`;
      const row = el("tr", undefined, meal.reimbursable ? "" : "to-fix");
      const day = el("th", dayName(meal.date));
      day.scope = "row";
      row.append(day, el("td", capital(meal.mealType)), el("td", meal.items.map((i) => i.name).join(", ")), el("td", answer), el("td", money(meal.pays), "num"), el("td", meal.couldAdd ? `+${money(meal.couldAdd)}` : "", "num"));
      return row;
    }));
  }

  static sayToday({ summary }) {
    const { meals, reimbursable, toFix, wouldBePaid, atStake } = summary;
    const pays = `${money(wouldBePaid)} for ${children(summary.children)}`;
    if (!toFix) return `All ${meals} meals count: ${pays}.`;
    return `${reimbursable} of ${meals} meals count: ${pays}.${atStake ? ` Fix ${toFix} to earn ${money(atStake)} more.` : ""}`;
  }

  static sayThen({ from, summary, change }) {
    const pays = `From ${longDate(from)}, this menu would pay ${money(summary.wouldBePaid)}`;
    return change ? `${pays}, ${money(Math.abs(change))} ${change < 0 ? "less" : "more"} than today.` : `${pays}, the same as today.`;
  }

  /** What stands behind the sum: meals that would stop, meals past the day's limit, and grains to check. */
  static notes({ id, meals, days, stopped, summary }) {
    const out = reasonsFor({ meals, stopped }).map(({ mealType, count, smallestFix }) => `${mealsNamed(count, mealType)} would stop counting. ${smallestFix}`);
    if (summary.overDailyMaximum) {
      out.push(`${some(summary.overDailyMaximum, "meal is", "meals are")} past the daily maximum for a child: two meals and one snack, or one meal and two snacks.`);
    }
    if (summary.wholeGrainAtRisk) {
      const unnamed = days.filter((day) => day.wholeGrainAtRisk).length;
      out.push(`On ${some(unnamed, "day")} no food is named as whole grain. One grain a day must be, so check the label: ${money(summary.wholeGrainAtRisk)} rests on it.`);
    }
    if (id !== IN_FORCE) out.push("These rules are USDA’s proposal, not law. Your log and your claim use today’s.");
    return out;
  }

  // USDA's proposal -------------------------------------------------------------------------

  static drawProposal() {
    // The proposal's version is the day it was published.
    const { version: published, comments, docket } = PROPOSAL;
    const open = new Date() <= new Date(`${comments.through}T23:59:59`);
    document.querySelector("#proposal-statement").textContent = open
      ? `USDA proposed new meal rules on ${longDate(published)}. Anyone can comment through ${longDate(comments.through)}.`
      : `USDA proposed new meal rules on ${longDate(published)}. Comments closed on ${longDate(comments.through)}.`;
    for (const link of document.querySelectorAll("[data-docket]")) link.href = comments.url;
    document.querySelector("#proposal-source").textContent = `Docket ${docket}. A proposal, not law: USDA may change it after it reads the comments.`;
    const start = document.querySelector("#draft-comment");
    start.hidden = !open;
    start.addEventListener("click", MenuView.openDraft);
    document.querySelector("#copy-comment").addEventListener("click", MenuView.copyDraft);
  }

  static fillDraft() {
    MenuView.draft = commentDraft(PROPOSAL, MenuView.compared);
    document.querySelector("#comment-text").value = MenuView.draft;
  }

  static openDraft() {
    const box = document.querySelector("#comment");
    if (box.hidden) {
      MenuView.fillDraft();
      box.hidden = false;
    }
    document.querySelector("#comment-text").focus({ preventScroll: true });
    box.scrollIntoView({ block: "nearest" });
  }

  static async copyDraft() {
    const button = document.querySelector("#copy-comment");
    const text = document.querySelector("#comment-text");
    try {
      await navigator.clipboard.writeText(text.value);
      button.textContent = "Copied";
    } catch {
      text.select();
      button.textContent = "Press Ctrl+C to copy";
    }
    setTimeout(() => (button.textContent = "Copy the comment"), 1800);
  }
}
