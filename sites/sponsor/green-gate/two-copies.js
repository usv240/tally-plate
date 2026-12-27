// "Change one number": the visitor edits the agent's copy of a claim, and this sponsor's own check
// answers. It is the method the claim window runs before it opens (bridge/claim-window.js), on the
// sample claim, so nothing is filed.
import { monthName, tierName } from "./js/sponsor-store.js";
import { App } from "./script.js";
import { el } from "./ui/ui.js";

const COUNTS = ["breakfasts", "lunches", "suppers", "snacks"];
const find = (selector) => document.querySelector(selector);
const dollars = (n) => (Number.isFinite(n) ? `$${n.toFixed(2)}` : "none");
const cents = (n) => Math.round(n * 100);

export class TwoCopies {
  static start() {
    const { month, tier, amount, ...claim } = App.page.sampleClaim();
    TwoCopies.sealed = { month, tier, amount, ...Object.fromEntries(COUNTS.map((name) => [name, claim[name]])) };
    find("#copy-tier").textContent = tierName(tier);
    const months = [month, App.page.currentMonth()];
    find("#copy-month").replaceChildren(...months.map((one) => {
      const option = el("option", monthName(one));
      option.value = one;
      return option;
    }));
    TwoCopies.build();
    TwoCopies.set({});
    const form = find("#copy-form");
    form.addEventListener("input", TwoCopies.draw);
    form.addEventListener("submit", (event) => event.preventDefault());
    form.addEventListener("click", (event) => {
      const change = event.target.closest("[data-change]")?.dataset.change;
      if (change) TwoCopies.set(TwoCopies.changes(change));
    });
  }

  /** What each button changes in the request. The rest goes back to the sealed copy's numbers. */
  static changes(name) {
    const { sealed } = TwoCopies;
    const lunches = sealed.lunches + 20;
    if (name === "count") return { lunches };
    if (name === "sum") return { lunches, amount: App.page.claimAmount({ ...sealed, lunches }) };
    if (name === "month") return { month: App.page.currentMonth() };
    return {};
  }

  /** Fill the sentence in, and judge it. */
  static set(changed) {
    const { month, amount, ...counts } = { ...TwoCopies.sealed, ...changed };
    find("#copy-month").value = month;
    for (const name of COUNTS) find(`#copy-${name}`).value = String(counts[name]);
    find("#copy-amount").value = amount.toFixed(2);
    TwoCopies.draw();
  }

  /** The two copies, each a stroke of a tally, and the stroke that goes through both. */
  static build() {
    const box = find("#copies");
    const copy = (id, title, who) => {
      const table = el("table", undefined, "copy");
      table.id = id;
      const caption = el("caption", title);
      caption.append(el("span", who));
      const body = el("tbody");
      for (const name of ["month", ...COUNTS, "amount"]) {
        const row = el("tr");
        row.dataset.part = name;
        const head = el("th", name === "amount" ? "Total" : name.charAt(0).toUpperCase() + name.slice(1));
        head.scope = "row";
        row.append(head, el("td"));
        body.append(row);
      }
      table.append(caption, body);
      return table;
    };
    const strike = el("span", undefined, "strike");
    strike.setAttribute("aria-hidden", "true");
    strike.append(el("span", undefined, "strike-name"));
    const slabs = [copy("copy-request", "The request", "Written by an AI"), copy("copy-sealed", "The sealed copy", "Written by the page")].map((table) => {
      const slab = el("div", undefined, "slab");
      slab.append(table);
      return slab;
    });
    box.append(...slabs, strike);
  }

  static draw() {
    const { sealed } = TwoCopies;
    const number = (name) => {
      const typed = find(`#copy-${name}`).value;
      return typed === "" ? NaN : Number(typed);
    };
    const request = {
      month: find("#copy-month").value,
      tier: sealed.tier,
      ...Object.fromEntries(COUNTS.map((name) => [name, number(name)])),
      expectedAmount: number("amount"),
    };
    const show = (name, claim) => (name === "month" ? monthName(claim.month).replace(/ \d+$/, "") : name === "amount" ? dollars(claim.amount) : String(claim[name] ?? ""));
    const asked = { ...request, amount: request.expectedAmount };
    let differ = 0;
    for (const name of ["month", ...COUNTS, "amount"]) {
      const same = name === "amount" ? cents(asked.amount) === cents(sealed.amount) : asked[name] === sealed[name];
      if (!same) differ += 1;
      for (const [id, claim] of [["#copy-request", asked], ["#copy-sealed", sealed]]) {
        const row = find(`${id} [data-part="${name}"]`);
        row.lastElementChild.textContent = show(name, claim);
        row.classList.toggle("differs", !same);
      }
    }
    const reason = App.page.refusal(request, sealed);
    const strike = find("#copies .strike");
    strike.classList.toggle("on", !reason);
    strike.firstElementChild.textContent = reason ? (differ === 1 ? "One number differs" : `${differ} numbers differ`) : "The copies agree";
    find("#copy-verdict").textContent = reason ? `Refused. ${reason}` : "Both copies agree, and so does our own sum. The provider's signing window opens next.";
  }
}
