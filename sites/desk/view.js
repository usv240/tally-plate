// Draws Meal Pattern Desk's rules and rates from the rulebook's own data. No rules live here.
// The agents' door (mcp-view.js) and the software door (api-view.js) have files of their own.
import { ApiDoor } from "./api-view.js";
import { McpDoor } from "./mcp-view.js";
import { monthPay } from "./month-pay.js";
import { longDate } from "./shared/proposal.mjs";
import { PROPOSAL, RATES, RULES } from "./shared/rulebook.mjs";
import { tallyOf } from "./shared/rules.mjs";
import { Tray } from "./tray.js";
import { buildTally, cite, el, fillOnSight } from "./ui/ui.js";

const MEALS = ["breakfast", "lunch", "supper", "snack"];
const PARTS = { milk: "milk", grain: "a grain", meat_alt: "meat or a meat alternate", fruit: "a fruit", vegetable: "a vegetable", fruit_or_vegetable: "a fruit or vegetable" };
const PLURAL = { breakfast: "breakfasts", lunch: "lunches", supper: "suppers", snack: "snacks" };
const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

const find = (selector) => document.querySelector(selector);
const say = (selector, text) => {
  find(selector).textContent = text;
};
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const money = (amount) => amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
const listed = (words) => `${words.slice(0, -1).join(", ")}${words.length > 2 ? "," : ""} and ${words.at(-1)}`;

/** A table row whose id lets the receipt link to it. */
function row(id, head, ...cells) {
  const line = el("tr");
  line.id = id;
  const th = el("th", head);
  th.scope = "row";
  line.append(th, ...cells.map((text) => el("td", text)));
  return line;
}

class Page {
  static start() {
    say("#version-line", `Rules version ${RULES.version}, last changed ${longDate(RULES.effective)}. Rates for ${longDate(RATES.effective_from)} to ${longDate(RATES.effective_to)}.`);
    Page.drawMeals();
    Tray.start(money);
    Page.drawRules();
    Page.drawRates();
    Page.drawProposal();
    McpDoor.start();
    ApiDoor.start();
  }

  /** Each meal as a tally: a stroke for each part, struck through with what it pays. */
  static drawMeals() {
    const needs = ({ required, choose_any: any, from }) =>
      required ? `${capital(listed(required.map((part) => PARTS[part])))}.` : `Any ${COUNT[any].toLowerCase()} of these: ${listed(from.map((part) => PARTS[part]))}.`;
    for (const meal of MEALS) {
      const spec = RULES.meals[meal];
      const box = el("article", undefined, "meal");
      box.id = `rule-${meal}`;
      const tally = buildTally(tallyOf(RULES, meal, []).map(({ name }) => name), `Up to ${money(RATES.day_care_home.tier_1[meal])}`);
      const also = (spec.substitutions ?? spec.forbidden_pairs).map(({ note }) => note).join(" ");
      box.append(el("h3", capital(meal)), tally, el("p", needs(spec)), el("p", also, "also"));
      find("#meal-row").append(box);
      fillOnSight(tally);
    }
  }

  static drawRules() {
    find("#milk-rows").replaceChildren(...Object.entries(RULES.milk_by_age).map(([age, text]) => row(`milk-${age}`, `${age} years`, text)));
    const { on, what, source } = RULES.last_change;
    say("#fresh-title", `Changed on ${longDate(on)}`);
    say("#fresh-what", what);
    find("#fresh-source").href = source.slice(source.indexOf("https:"));
    find("#daily-rules").replaceChildren(...RULES.daily_rules.map((rule) => el("li", rule.description)));
    find("#label-checks").replaceChildren(...RULES.label_checks.map((check) => el("li", check.description)));
    say("#not-modelled", `This rulebook covers which parts a meal needs. For portion sizes and for infants under one year, use the source below.`);
    cite(find("#pattern-source"), RULES.source);
  }

  static drawRates() {
    const { tier_1: one, tier_2: two } = RATES.day_care_home;
    find("#rate-rows").replaceChildren(...MEALS.map((meal) => row(`rate-${meal}`, capital(meal), money(one[meal]), money(two[meal]))));
    say("#daily-limit", RULES.daily_reimbursable_maximum.note);
    cite(find("#rates-source"), RATES.source);
    find("#pay-meal").append(...MEALS.map((meal) => new Option(capital(meal), meal, meal === "lunch", meal === "lunch")));
    find("#month-pay").addEventListener("input", Page.drawMonth);
    find("#month-pay").addEventListener("submit", (event) => event.preventDefault());
    Page.drawMonth();
  }

  static drawMonth() {
    const [children, days] = ["#pay-children", "#pay-days"].map((field) => Number(find(field).value));
    const [meal, tier] = [find("#pay-meal").value, find("#pay-tier").value];
    const pay = monthPay({ children, meal, days, tier });
    say("#pay-answer", pay ? money(pay.amount) : "");
    say("#pay-words", pay
      ? `${pay.meals.toLocaleString("en-US")} ${pay.meals === 1 ? meal : PLURAL[meal]} at ${money(pay.rate)} each.`
      : "Enter 1 to 60 children and 1 to 31 days.");
  }

  /** The proposal, a column for each year in which a part of it would start. */
  static drawProposal() {
    const changes = PROPOSAL.stages.flatMap((stage) => stage.changes);
    say("#proposal-lead", `${COUNT[changes.length]} changes to these rules are open for public comment through ${longDate(PROPOSAL.comments.through)}. Today's rules decide every payment until a final rule says otherwise.`);
    for (const stage of PROPOSAL.stages) {
      const column = el("div", undefined, "stage");
      column.id = `stage-${stage.id}`;
      column.append(el("h3", stage.from.slice(0, 4)));
      for (const { title, now, then, starts, cite: rule } of stage.changes) {
        const change = el("div", undefined, "change");
        const terms = el("dl");
        terms.append(el("dt", "Today"), el("dd", now), el("dt", "Proposed"), el("dd", then));
        change.append(el("h4", title), terms, el("p", `${starts}. ${rule}.`, "source"));
        column.append(change);
      }
      find("#stages").insertBefore(column, find(".proposal-actions"));
    }
    find("#proposal-comment").href = PROPOSAL.comments.url;
    find("#proposal-read").href = PROPOSAL.source.slice(PROPOSAL.source.indexOf("https:"));
  }
}

Page.start();
