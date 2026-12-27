// Draws Green Gate Food Program's page from App.page. No rules live here.
import { monthName, tierName } from "./js/sponsor-store.js";
import { SPONSOR } from "./js/sponsor.js";
import { App } from "./script.js";
import { TwoAnswers } from "./two-answers.js";
import { TwoCopies } from "./two-copies.js";
import { RULES } from "./shared/rulebook.mjs";
import { buildDay, buildTally, cite, el, fillOnSight } from "./ui/ui.js";

const find = (selector) => document.querySelector(selector);
const say = (selector, text) => (find(selector).textContent = text);
const money = (n) => `$${n.toFixed(2)}`;
const noon = (iso) => new Date(`${iso}T12:00:00`);
const longDate = (iso) => noon(iso).toLocaleDateString("en-US", { month: "long", day: "numeric" });
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** A table row whose first cell names it. */
function row(name, ...cells) {
  const line = el("tr");
  const head = el("th", name);
  head.scope = "row";
  line.append(head, ...cells.map((text) => el("td", text)));
  return line;
}

class View {
  static start() {
    View.drawPolicy();
    View.drawClaims();
    TwoCopies.start();
    TwoAnswers.start();
    find("#clear-claims").addEventListener("click", View.onClear);
    // A claim window is another window on this site. When it saves a claim, show it here.
    window.addEventListener("storage", View.drawClaims);
    window.addEventListener("focus", View.drawClaims);
  }

  static drawPolicy() {
    const policy = App.page.policy();
    const { openMonth, openMonthName, dueBy } = policy.claims;
    const today = App.page.now();
    const days = Math.round((noon(dueBy) - new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12)) / 864e5);
    const left = days === 0 ? "today is the last day" : days === 1 ? "one day from today" : `${days} days from today`;
    say("#open-month", `The claim for ${openMonthName} is open. Send it by ${longDate(dueBy)}, ${left}.`);
    for (const place of document.querySelectorAll("[data-open-month]")) place.textContent = openMonthName;
    say("#art-reference", `${SPONSOR.reference}-${openMonth}-0001`);
    // The pictures beside the four steps show the open month's own figures, so they never go stale.
    const steps = App.page.stepsClaim();
    const shown = { ...steps, tier: steps.tier.replace("_", " "), amount: money(steps.amount) };
    for (const place of document.querySelectorAll("[data-steps]")) place.textContent = String(shown[place.dataset.steps]);
    const { rule, onTime, oneClaimPerMonth } = policy.claims;
    find("#claim-rules").replaceChildren(...[rule, onTime, oneClaimPerMonth].filter(Boolean).map((text) => el("li", text)));
    find("#rate-rows").replaceChildren(...["breakfast", "lunch", "supper", "snack"].map((meal) =>
      row(capital(meal), money(policy.rates.tier_1[meal]), money(policy.rates.tier_2[meal]))));
    find("#day-ways").replaceChildren(...buildDay(RULES.daily_reimbursable_maximum.combinations));
    cite(find("#rates-source"), policy.rates.source);
    const own = policy.housePolicies.length ? policy.housePolicies : ["We pay by the federal meal pattern as it is written."];
    // The rule itself is set large, and what to do about it stands under it.
    find("#house-policies").replaceChildren(...own.map((text, at) => {
      const [rule, ...advice] = text.split(/(?<=\.) /);
      const item = el("li");
      item.append(el("p", rule, "statement"), ...(advice.length ? [el("p", advice.join(" "))] : []));
      // Where the rule comes from: a real sponsor's published manual, or nowhere.
      const basis = policy.housePolicyBasis[at];
      if (basis) {
        const line = el("p", undefined, "source");
        cite(line, basis);
        item.append(line);
      }
      return item;
    }));
    cite(find("#pattern-source"), `Meal pattern version ${policy.mealPattern.version}, from ${policy.mealPattern.source}`);
  }

  /** The claims of this browser, newest first, or the sample until there is one. */
  static drawClaims() {
    const claims = App.page.claims();
    const list = claims.length ? [...claims].reverse() : [App.page.sampleClaim()];
    // The window comes into focus often. Draw again only when there is something new.
    const away = App.page.turnedAway();
    const now = JSON.stringify([list, away]);
    if (now === View.drawn) return;
    View.drawn = now;
    find("#received-rows").replaceChildren(...list.map(View.claim));
    find("#received-note").hidden = claims.length > 0;
    find("#clear-claims").hidden = claims.length === 0 && away.length === 0;
    find("#turned-away").hidden = away.length === 0;
    find("#turned-away-rows").replaceChildren(...[...away].reverse().map(View.turnedAway));
  }

  /** One request the checks turned away: what it was, why, and the way to contest it. */
  static turnedAway(record) {
    const item = el("li", undefined, record.askedAt ? "on" : undefined);
    item.dataset.reference = record.reference;
    const what = el("div");
    const about = [record.month && monthName(record.month), record.amount !== null && money(record.amount)].filter(Boolean).join(", ");
    what.append(
      el("b", record.reference),
      el("span", `${about ? `A request for ${about}. ` : ""}Turned away ${new Date(record.receivedAt).toLocaleString()}${record.via ? `, sent from ${record.via}` : ""}.`),
    );
    const why = el("div");
    why.append(el("span", record.reason));
    if (record.askedAt) {
      why.append(el("span", `A second look was asked for on ${new Date(record.askedAt).toLocaleString()}. This is a demo, so it reaches no one.`, "asked"));
    } else {
      const ask = el("button", "Ask a person to look again");
      ask.type = "button";
      ask.addEventListener("click", () => {
        App.page.askSecondLook(record.reference);
        View.drawClaims();
      });
      why.append(ask);
    }
    item.append(what, why);
    return item;
  }

  /** One claim: its slip, and what was checked before the provider could sign. */
  static claim(claim) {
    const box = el("article", undefined, "claim");
    if (claim.sample) box.dataset.sample = "";
    else box.dataset.reference = claim.reference;

    const slip = el("div", undefined, "panel slip");
    const head = el("div", undefined, "slip-head");
    head.append(el("h3", claim.home), el("p", money(claim.amount), "amount"));
    const table = el("table");
    const names = el("tr");
    for (const name of ["Meal", "Served", "Rate", "Pays"]) {
      const cell = el("th", name);
      cell.scope = "col";
      names.append(cell);
    }
    const top = el("thead");
    top.append(names);
    const body = el("tbody");
    body.append(...App.page.linesOf(claim).map(({ meal, count, rate, amount }) => row(capital(meal), String(count), money(rate), money(amount))));
    table.append(top, body);
    const signed = claim.sample
      ? "A sample, worked out by the same code as a real demo claim."
      : `Signed by ${claim.certifiedBy}, provider ${claim.providerNumber}. Received ${new Date(claim.receivedAt).toLocaleString()}${claim.via ? ` from ${claim.via}` : ""}.`;
    slip.append(
      head,
      el("p", `${claim.sample ? "Sample claim" : `Claim ${claim.reference}`} for ${monthName(claim.month)}, at ${tierName(claim.tier)} rates`, "slip-line"),
      table,
      el("p", signed, "source"),
    );

    const checks = App.page.checksOf(claim);
    const side = el("div", undefined, "panel ink-panel checked");
    const tally = buildTally(checks.map(({ name }) => name), claim.sample ? "Ready to sign" : "Signed");
    const list = el("dl");
    for (const { name, words } of checks) list.append(el("dt", name), el("dd", words));
    side.append(el("h3", "Checked before signing"), tally, list);
    box.append(slip, side);
    fillOnSight(tally);
    return box;
  }

  static onClear() {
    App.page.clearClaims();
    View.drawClaims();
  }
}

View.start();
