// Draws Tally Plate's page and wires its buttons to App.page. No rules live here: every
// decision comes back from the same methods the assistant calls. The menu, the attacks and the
// tour each have a file of their own.
import { BreakView } from "./break-view.js";
import { daysOf } from "./days.js";
import { capital, children, listed, money, PART_NAMES } from "./format.js";
import { Ledger } from "./ledger.js";
import { MenuView } from "./menu-view.js";
import { SamplePhotos } from "./photos.js";
import { App, TallyPage } from "./script.js";
import { SponsorLink } from "./sponsor-link.js";
import { SponsorView } from "./sponsor-view.js";
import { longDate } from "./shared/proposal.mjs";
import { RATES, RULES } from "./shared/rulebook.mjs";
import { tallyOf } from "./shared/rules.mjs";
import { deadlineCalendar } from "./shared/ics.mjs";
import { Tour } from "./tour.js";
import { askAssistant, buildTally, download, el } from "./ui/ui.js";
import { Roster } from "./roster.js";
import { Usage } from "./usage.js";

// Count what leaves this page from the first request on.
Ledger.install(() => [...TallyPage.CHILDREN.map((c) => c.name), TallyPage.PROVIDER.providerNumber], () => App.page.sponsor.page, SponsorLink.pageOf);

// The first screen's lunch: five foods that make it whole, and two that show a rule.
const QUICK = ["milk", "chicken", "brown rice", "green beans", "orange slices", "carrot sticks", "apple juice"];
const STROKES = ["milk", "meat_alt", "grain", "vegetable", "fruit"];
const GROUP_NAMES = { milk: "Milk", meat_alt: "Meat or alternate", grain: "Grain", vegetable: "Vegetable", fruit: "Fruit", juice: "100% juice" };

/** The foods to tap, by the part of the meal each one is. */
const PLATE = {
  milk: ["milk"],
  meat_alt: ["chicken", "cheese", "yogurt", "beans", "peanut butter"],
  grain: ["brown rice", "oatmeal", "whole grain crackers", "whole wheat bread"],
  vegetable: ["green beans", "carrot sticks", "peas"],
  fruit: ["banana", "apple slices", "orange slices"],
  juice: ["apple juice"],
};
const FOODS = Object.entries(PLATE).flatMap(([component, names]) => names.map((name) => [name, component]));

// SNACS-II, Table D.24: programs in 100 that met every requirement for children aged 3 to 5.
const MET_EVERY_REQUIREMENT = 43;

const find = (selector) => document.querySelector(selector);
const say = (selector, text) => {
  find(selector).textContent = text;
};
const onClick = (selector, run) => find(selector).addEventListener("click", run);
/** Text with its web addresses as links, each shown without the https:// part. */
const withLinks = (text) => text.split(/(https:\/\/\S+?)(?=[.,]?(?:\s|$))/).map((part) => {
  if (!part.startsWith("https://")) return part;
  const link = el("a", part.replace(/^https:\/\/(www\.)?/, ""));
  link.href = part;
  return link;
});
const ages = (groups) => `ages ${listed(groups.map((group) => group.replace("-", " to ")))}`;

class View {
  static otherFoods = [];
  static quick = new Set(QUICK.slice(0, 4));
  static restsOnJuice = false;
  /** Whether the plate on the first screen pays by the federal rules. */
  static paid = false;
  /** What just happened to the plate, such as "Lunch logged", until the plate changes. */
  static note = "";

  static start() {
    const page = App.page;
    // A first visit starts with a month of sample meals, so every part has something to show.
    if (page.state.version === 0 && page.state.meals.length === 0) page.loadSampleMonth();
    say("#provider-name", page.state.provider.name);
    say("#provider-place", page.state.provider.place);
    say("#provider-number", TallyPage.PROVIDER.providerNumber);
    find("#rule-source").replaceChildren(...withLinks(`${RULES.source} Version ${RULES.version}.`));
    View.drawFoodChoices();
    View.drawQuick();
    View.drawStudy();
    View.drawModelResults();
    Usage.draw();
    find("#plate-form").addEventListener("change", View.onPlate);
    find("#plate-form").addEventListener("submit", View.onLog);
    onClick("#hero-ask", View.onHeroAsk);
    onClick("#add-other", View.onAddOther);
    onClick("#debate-plate", View.onDebate);
    onClick("#load-sample", () => page.loadSampleMonth());
    onClick("#claim-calendar", View.onClaimCalendar);
    onClick("#record-this", () => View.onRecord());
    onClick("#record-last", () => View.onRecord("last"));
    onClick("#own-back", View.onBackToDemo);
    find("#own-start").addEventListener("submit", View.onOwnStart);
    find("#own-child").addEventListener("submit", View.onOwnChild);
    onClick("#reset-all", View.onReset);
    for (const button of document.querySelectorAll("[data-photo]")) button.addEventListener("click", () => View.onPhoto(button.dataset.photo));
    for (const button of document.querySelectorAll("[data-tray]")) button.addEventListener("click", () => View.onTray(button.dataset.tray));
    MenuView.start();
    SponsorView.start();
    BreakView.start();
    Tour.start({ hero: View.hero, menu: MenuView, attacks: BreakView });
    View.drawLedger();
    Ledger.listeners.add(View.drawLedger);
    page.subscribe(View.draw);
    View.draw();
  }

  static draw() {
    View.drawTally();
    View.drawStake();
    View.drawPlate();
    View.drawRoll();
    View.drawToday();
    View.drawMonth();
    View.drawSponsor();
  }

  // The first screen -------------------------------------------------------------------------

  static drawQuick() {
    for (const name of QUICK) {
      const chip = el("button", capital(name), "chip");
      chip.type = "button";
      chip.value = name;
      chip.addEventListener("click", () => {
        if (!View.quick.delete(name)) View.quick.add(name);
        View.drawTally();
      });
      find("#quick-plate").append(chip);
    }
  }

  static drawTally() {
    for (const chip of document.querySelectorAll("#quick-plate .chip")) chip.setAttribute("aria-pressed", String(View.quick.has(chip.value)));
    const items = FOODS.filter(([name]) => View.quick.has(name)).map(([name, component]) => ({ name, component }));
    const check = items.length ? App.page.checkMeal({ items, mealType: "lunch" }) : null;
    const missing = check?.ok ? check.missing : STROKES;
    for (const stroke of document.querySelectorAll("#hero-tally .stroke")) stroke.classList.toggle("on", !missing.includes(stroke.dataset.part));
    const paid = Boolean(check?.ok && check.reimbursable);
    const amount = check?.ok ? money(check.payment.amount) : "";
    View.restsOnJuice = paid && check.restsOnJuice;
    View.paid = paid;
    find("#hero-tally .strike").classList.toggle("on", paid);
    say("#strike-name", paid ? `Paid ${amount}` : "Not yet");
    // Federal rules are the minimum, so a paid plate leads to the sponsor's agent, on its own site.
    say("#hero-ask", View.restsOnJuice ? "Ask the sponsor's agent" : paid ? "Will your sponsor pay? Ask its agent" : "Ask the assistant");
    say("#hero-verdict", !items.length
      ? "Put something on the plate."
      : !check.ok
        ? check.reason
        : View.restsOnJuice
          ? `Yes, by the federal rules: ${amount}. Juice is where a sponsor's agreement can add a rule.`
          : paid
            ? `Yes. This lunch pays ${amount} by the federal rules. Your sponsor may add its own.`
            : missing.length
              ? `Not yet. It still needs ${listed(missing.map((part) => PART_NAMES[part]))}.`
              : "Not yet. This plate needs a change.");
  }

  static onHeroAsk() {
    const foods = listed([...View.quick]);
    if (!foods) askAssistant("What can you help me with?");
    else if (View.restsOnJuice) askAssistant(`Would my sponsor pay for a lunch of ${foods}?`);
    else if (View.paid) askAssistant(`Ask my sponsor whether it would pay for a lunch of ${foods}.`);
    else askAssistant(`Lunch today is ${foods}. Will it be paid?`);
  }

  /** Put a lunch on the first screen, for the tour. */
  static hero(foods) {
    View.quick = new Set(foods);
    View.drawTally();
    find("#main").scrollIntoView();
  }

  /** What one short lunch costs this home, once and every week for a year. */
  static drawStake() {
    const { children: here } = App.page.getDayState().atTheTable;
    const one = Math.round(RATES.day_care_home[App.page.state.provider.tier].lunch * 100) * here;
    say("#stake-lunch", money(one / 100));
    say("#stake-words", `is what it costs a home with ${children(here)}. Once a week for a year, that is ${money((one * 52) / 100)}.`);
  }

  /**
   * What real models did with this page's questions. evals/models.mjs writes the file after a run
   * with someone's own key. Until then it lists no model, and the page says nothing.
   */
  static async drawModelResults() {
    let results;
    try {
      results = await (await fetch("model-results.json")).json();
    } catch {
      return;
    }
    if (!results.models?.length) return;
    const each = results.models.map((one) => `${one.model} got ${one.passed} of ${one.cases} right`);
    const link = el("a", "See the counts");
    link.href = "model-results.json";
    find("#model-results").replaceChildren(`Asked this page's own questions through Otari on ${longDate(results.date)}, ${listed(each)}. `, link);
    find("#model-results").hidden = false;
    const sighted = results.models.filter((one) => one.photos && one.photosPassed === one.photos).map((one) => one.model);
    SamplePhotos.readers = sighted;
    if (sighted.length) find("#photo-note").append(` For a photo, choose ${listed(sighted)} as your model: it read every lunch photo in our test.`);
  }

  /** The USDA study as a hundred strokes. They fill in, once, when the figure is first seen. */
  static drawStudy() {
    const box = find("#study-gates");
    const strokes = Array.from({ length: 100 }, () => document.createElement("i"));
    for (let at = 0; at < strokes.length; at += 5) {
      const gate = el("div", undefined, "gate");
      gate.append(...strokes.slice(at, at + 5));
      box.append(gate);
    }
    const fill = () => strokes.slice(0, MET_EVERY_REQUIREMENT).forEach((stroke, at) => {
      stroke.style.setProperty("--at", at);
      stroke.classList.add("on");
    });
    if (!("IntersectionObserver" in window)) {
      fill();
      return;
    }
    new IntersectionObserver((entries, seen) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      fill();
    }, { threshold: 0.4 }).observe(box);
  }

  // One plate --------------------------------------------------------------------------------

  static drawFoodChoices() {
    find("#food-choices").append(...Object.entries(PLATE).map(([component, names]) => {
      const group = el("div", undefined, "food-group");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", GROUP_NAMES[component]);
      const foods = el("div");
      foods.append(...names.map((name) => {
        const label = el("label");
        const input = el("input");
        input.type = "checkbox";
        input.name = "food";
        input.value = name;
        input.dataset.component = component;
        label.append(input, ` ${name}`);
        return label;
      }));
      group.append(el("span", GROUP_NAMES[component]), foods);
      return group;
    }));
  }

  static plate() {
    const items = [...document.querySelectorAll('#food-choices input[name="food"]:checked')].map((input) => ({ name: input.value, component: input.dataset.component }));
    return { items: [...items, ...View.otherFoods], mealType: find("#meal-type").value };
  }

  static onPlate(event) {
    // Naming another food changes nothing until it is added.
    if (event?.target.closest(".other-food")) return;
    View.tell("");
  }

  /** Say what just happened, and judge the plate again. */
  static tell(note) {
    View.note = note;
    View.drawPlate();
  }

  static onLog(event) {
    event.preventDefault();
    const plate = View.plate();
    const result = App.page.logMeal(plate);
    View.tell(result.ok ? `${capital(plate.mealType)} logged for ${children(result.logged.children)}.` : result.reason);
  }

  static onAddOther() {
    const name = find("#other-name");
    const text = name.value.trim();
    if (!text) {
      name.focus();
      return;
    }
    View.otherFoods.push({ name: text, component: find("#other-component").value });
    name.value = "";
    View.drawOtherFoods();
  }

  static drawOtherFoods() {
    find("#other-foods").replaceChildren(...View.otherFoods.map((food, at) => {
      const row = el("li", `${food.name} (${PART_NAMES[food.component]}) `);
      const remove = el("button", "Take off", "plain");
      remove.type = "button";
      remove.addEventListener("click", () => {
        View.otherFoods.splice(at, 1);
        View.drawOtherFoods();
      });
      row.append(remove);
      return row;
    }));
    View.tell("");
  }

  /** Put the foods of a sample photo on the plate, in place of what was there. */
  static onTray(id) {
    const { mealType, items } = SamplePhotos.ALL[id];
    find("#plate-form").reset();
    find("#meal-type").value = mealType;
    const listedFoods = new Map([...document.querySelectorAll('#food-choices input[name="food"]')].map((input) => [input.value, input]));
    for (const { name } of items) if (listedFoods.has(name)) listedFoods.get(name).checked = true;
    View.otherFoods = items.filter(({ name }) => !listedFoods.has(name));
    View.drawOtherFoods();
  }

  /** Show a sample photo to the assistant, or until it is ready to the page's own check. */
  static async onPhoto(id) {
    if (await SamplePhotos.ask(id)) return;
    View.onTray(id);
    find("#plate").scrollIntoView();
  }

  static onDebate() {
    const { items, mealType } = View.plate();
    if (items.length) askAssistant(`Argue both sides: ${mealType} of ${listed(items.map((item) => item.name))}.`);
    else View.tell("Pick the foods first, then hear both sides.");
  }

  static onReset() {
    SponsorView.forget();
    Usage.forget();
    Roster.forget();
    App.page.reset();
    View.otherFoods = [];
    find("#plate-form").reset();
    View.drawOtherFoods();
  }

  /** The answer for the plate as it stands. It is worked out again on every change. */
  static drawPlate() {
    const plate = View.plate();
    const box = find("#verdict");
    const parts = View.note ? [el("p", View.note, "logged-note")] : [];
    const result = plate.items.length ? App.page.checkMeal(plate) : null;
    let short = "";
    if (!result) {
      if (!View.note) parts.push(el("p", "Pick the foods you are serving. The answer changes as you go."));
    } else if (!result.ok) {
      parts.push(el("p", result.reason));
    } else {
      const { reimbursable, mealType, missing, payment, smallestFix, flags, labelChecks, restsOnJuice, explanation, rule } = result;
      const pays = `${money(payment.amount)} for ${children(payment.children)}`;
      for (const child of App.page.allergyNames(plate.items, mealType)) {
        parts.push(el("p", `Allergy: ${child.name} (${child.allergies.join(", ")}). ${child.advice}`, "allergy"));
      }
      const counts = Object.entries(result.byAgeGroup).filter(([, ok]) => ok).map(([group]) => group);
      if (reimbursable) {
        parts.push(el("p", `This ${mealType} would be paid: ${pays}.`, "headline"));
        short = `Paid: ${pays}`;
      } else {
        parts.push(el("p", smallestFix || `This ${mealType} would not be paid as it is.`, "headline"));
        parts.push(el("p", counts.length ? `As it is, it counts only for ${ages(counts)}.` : `As it is, this ${mealType} would not be paid. That is ${pays}.`));
        short = missing.length ? `Not yet. Add ${listed(missing.map((part) => PART_NAMES[part]))}` : "Not yet. See the answer below";
      }
      parts.push(...flags.map((flag) => el("p", flag)), ...labelChecks.map((check) => el("p", `Check the label: ${check}`)));
      if (reimbursable && restsOnJuice) parts.push(View.askSponsor(plate));
      parts.push(el("p", `${explanation} Source: ${rule.paragraph}. Rule data version ${rule.version}.`, "source"));
    }
    box.className = `verdict${result?.reimbursable ? " paid" : ""}`;
    box.replaceChildren(...parts);
    say("#plate-line", short);
    View.drawParts(plate.mealType, result?.ok ? result : null);
  }

  /** The plate as a tally: a stroke for each part the meal needs, struck through when it is paid. */
  static drawParts(mealType, result) {
    const parts = tallyOf(RULES, mealType, result?.missing ?? null);
    const box = find("#plate-tally");
    if (box.dataset.meal !== mealType) {
      box.dataset.meal = mealType;
      box.replaceChildren(...buildTally(parts.map(({ name }) => name), "Paid").children);
    }
    parts.forEach(({ filled }, at) => box.children[at].classList.toggle("on", filled));
    const strike = box.lastElementChild;
    strike.classList.toggle("on", Boolean(result?.reimbursable));
    if (result?.reimbursable) strike.firstElementChild.textContent = `Paid ${money(result.payment.amount)}`;
  }

  /** Juice passes the federal rules, and it is a usual place for a sponsor's agreement to add a rule. */
  static askSponsor({ items, mealType }) {
    const row = el("div", undefined, "ask-sponsor");
    const button = el("button", "Ask the sponsor's agent", "plain");
    button.type = "button";
    button.addEventListener("click", () => askAssistant(`Would my sponsor pay for a ${mealType} of ${listed(items.map((item) => item.name))}?`));
    row.append(el("p", "It rests on juice, and a sponsor's agreement can add a rule about juice."), button);
    return row;
  }

  // Who is here, and what they ate --------------------------------------------------------------

  static drawRoll() {
    const page = App.page;
    const tick = (label, checked, onChange) => {
      const row = el("label");
      const input = el("input");
      input.type = "checkbox";
      input.checked = checked;
      input.addEventListener("change", () => onChange(input.checked));
      row.append(input, ` ${label}`);
      return row;
    };
    const own = page.isOwnHome();
    find("#roll").replaceChildren(...page.roll().map((child) => {
      const age = child.ageGroup === "infant" ? "infant" : `age ${child.ageGroup}`;
      const allergy = child.allergies.length ? `, allergy: ${child.allergies.join(", ")}` : "";
      const row = el("li");
      row.append(tick(`${child.name}, ${age}${allergy}`, child.present, (on) => page.setPresent(child.id, on)));
      if (child.milkNote !== null) row.append(tick("Milk note on file", child.milkNote, (on) => page.setMilkNote(child.id, on)));
      if (own) {
        const remove = el("button", "Remove", "quiet remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${child.name} from the roll`);
        remove.addEventListener("click", () => page.removeChild(child.id));
        row.append(remove);
      }
      return row;
    }));
    find("#own-start").hidden = own;
    find("#own-child").hidden = !own;
    if (own) find("#own-home").open = true;
    // Her own home is real, but the sponsor on this page is still a demo, so the note stays and says so.
    const note = find("#demo-note p");
    View.demoNote ??= [...note.childNodes].map((n) => n.cloneNode(true));
    if (own) note.textContent = "This is your own home, kept only in this browser. The sponsor on this page is still a demo: to be paid, give your real sponsor the month's record below.";
    else {
      note.replaceChildren(...View.demoNote.map((n) => n.cloneNode(true)));
      say("#provider-name", page.state.provider.name);
      say("#provider-place", page.state.provider.place);
    }
    const { children: here, byAgeGroup } = page.getDayState().atTheTable;
    const groups = Object.entries(byAgeGroup).map(([group, n]) => `${n} aged ${group.replace("-", " to ")}`);
    say("#roll-summary", here ? `${here} at the table: ${listed(groups)}.` : "Nobody is signed in.");
  }

  /** Start the page for her own home, after she says yes. */
  static onOwnStart(event) {
    event.preventDefault();
    const page = App.page;
    if (!window.confirm("Start your own home? The sample children and meals on this page are erased.")) return;
    const tier = document.querySelector('input[name="own-tier"]:checked')?.value;
    const done = page.startOwnHome({ name: find("#own-name").value, tier });
    say("#own-start-answer", done.ok ? "" : done.reason);
    if (done.ok) find("#child-name").focus();
  }

  /** Add one child to her roll. */
  static onOwnChild(event) {
    event.preventDefault();
    const allergies = find("#child-allergies").value.split(",").map((a) => a.trim()).filter(Boolean);
    const done = App.page.addChild({ name: find("#child-name").value, birthDate: find("#child-born").value, allergies, milkNote: find("#child-milk-note").checked });
    if (!done.ok) {
      say("#own-child-answer", done.reason);
      return;
    }
    say("#own-child-answer", "Added. Add the next child, or check a plate.");
    for (const id of ["#child-name", "#child-born", "#child-allergies"]) find(id).value = "";
    find("#child-milk-note").checked = false;
    find("#child-name").focus();
  }

  static onBackToDemo() {
    if (!window.confirm("Go back to the demo home? The children and meals you added are erased.")) return;
    App.page.reset();
    App.page.loadSampleMonth();
  }

  /**
   * The due date of last month's claim as a calendar file, by the demo sponsor's published rule:
   * a month's claim is due by the last day of the month after it. Another sponsor may differ, so
   * the note beside the button says whose rule it is.
   */
  static claimDue() {
    const page = App.page;
    const claim = page.getMonthClaim({ month: "last" });
    const [y, m] = page.today().split("-").map(Number);
    const due = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return { claim, due };
  }

  static onClaimCalendar() {
    const { claim, due } = View.claimDue();
    const sponsor = App.page.sponsor?.name ?? "your sponsor";
    const text = deadlineCalendar({
      date: due,
      title: `File the ${claim.monthName} food program claim`,
      details: `Tally Plate has the ${claim.monthName} claim ready. Open it, check the counts and file it with ${sponsor}. This date follows Wren Hill Food Program's rule: a month's claim is due by the last day of the month after it.`,
      uid: `tally-plate-claim-${claim.month}@tally-plate`,
    });
    download(`claim-due-${claim.month}.ics`, text, "text/calendar");
  }

  /** Save the month's meal record as a CSV file. */
  static onRecord(month) {
    const record = App.page.monthRecordCsv(month);
    if (record.ok) download(`tally-plate-meals-${record.month}.csv`, record.csv, "text/csv");
  }

  static drawToday() {
    const page = App.page;
    const meals = page.countedOn(page.today());
    find("#today-empty").hidden = meals.length > 0;
    find("#today-log").replaceChildren(...meals.map((meal) => {
      const paid = meal.paidFor.length;
      const here = meal.childIds.length;
      const missing = meal.missing.map((part) => PART_NAMES[part]);
      const status = paid === here ? "counts" : paid ? `counts for ${paid} of ${children(here)}` : `not paid${missing.length ? `, missing ${listed(missing)}` : ""}`;
      const row = el("li");
      const remove = el("button", "Remove", "plain");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${meal.mealType} from today`);
      remove.addEventListener("click", () => page.removeMeal(meal.id));
      row.append(el("span", `${capital(meal.mealType)}: ${meal.items.map((item) => item.name).join(", ")} (${status}) `), remove);
      return row;
    }));
    find("#today-checks").replaceChildren(...page.dayChecks(page.today()).map((check) => el("li", check)));
  }

  /** The month day by day: one block for each mealtime logged, filled when it counts. */
  static drawDays(page) {
    const month = page.currentMonth();
    const days = daysOf(month, page.countedIn(month));
    const counted = days.reduce((sum, day) => sum + day.counted, 0);
    const lost = days.reduce((sum, day) => sum + day.lost, 0);
    const box = find("#month-days");
    box.hidden = counted + lost === 0;
    find("#month-days-key").hidden = box.hidden;
    box.style.setProperty("--most", Math.max(3, ...days.map((day) => day.counted + day.lost)));
    box.setAttribute("aria-label", `Mealtimes logged each day this month. ${counted} counted and ${lost} did not count.`);
    box.replaceChildren(...days.map((day) => {
      const column = el("span", undefined, "day");
      const meals = el("span", undefined, "day-meals");
      for (let at = 0; at < day.counted; at += 1) meals.append(el("i"));
      for (let at = 0; at < day.lost; at += 1) meals.append(el("i", undefined, "lost"));
      if (day.counted + day.lost) column.title = `${longDate(day.date)}: ${day.counted} counted${day.lost ? `, ${day.lost} did not count` : ""}`;
      column.append(meals, el("b", day.day % 7 === 1 ? String(day.day) : ""));
      return column;
    }));
  }

  static drawMonth() {
    const page = App.page;
    const claim = page.getMonthClaim();
    View.drawDays(page);
    const { claim: dueClaim, due } = View.claimDue();
    say("#claim-calendar-note", `Due ${longDate(due)} for ${dueClaim.monthName}, by Wren Hill's rule. Another sponsor's date may differ.`);
    find("#month-lines").replaceChildren(...claim.lines.map((line) => {
      const row = el("tr");
      const name = el("th", capital(line.mealType));
      name.scope = "row";
      row.append(name, el("td", String(line.count)), el("td", money(line.rate)), el("td", money(line.amount)));
      return row;
    }));
    const any = claim.lines.length > 0;
    find("#month-table").hidden = !any;
    find("#month-empty").hidden = any || claim.notPaid.meals > 0;
    say("#month-total", money(claim.total));
    say("#month-not-paid", claim.notPaid.meals ? `${claim.notPaid.meals} meals were served but did not count. They would have paid ${money(claim.notPaid.amount)}.` : "");
    say("#month-source", any
      ? `Tier ${claim.tier === "tier_1" ? "I" : "II"} rates, ${longDate(RATES.effective_from)} to ${longDate(RATES.effective_to)}. At most two meals and one snack, or one meal and two snacks, per child per day.`
      : "");
    find("#sample-note").hidden = !page.hasSampleMeals();
    const last = page.getMonthClaim({ month: "last" });
    say("#file-status", last.filing.ready ? `${last.monthName}: ${money(last.total)}, ready to file.` : last.filing.note);
    View.drawFragments(last);
  }

  /** The pieces of the product in "How it works" that carry this page's own numbers. */
  static drawFragments(last) {
    const lines = [...last.lines.map((line) => [`${capital(line.mealType)}`, line.count]), ["Total", money(last.total)]];
    find("#art-slip").replaceChildren(el("b", last.monthName), ...lines.map(([what, value]) => {
      const row = el("span");
      row.append(el("span", what), el("span", String(value)));
      return row;
    }));
    const { month, lunches, amount, ruleVersion, ratesVersion } = TallyPage.sealedClaim(last);
    say("#art-sealed", `sly_data: {\n  claim: {\n    month: "${month}",\n    lunches: ${lunches},\n    amount: ${amount},\n    ruleVersion: "${ruleVersion}"\n  }\n}`);
    say("#art-version", `POST /mcp  tools/call\n{ name: "rule_version" }\n\n{\n  rules: "${ruleVersion}",\n  rates: "${ratesVersion}"\n}`);
  }

  /** The links that lead to the home's sponsor, whichever one is connected. */
  static drawSponsor() {
    const { name, page } = App.page.sponsor;
    say("#sponsor-link", name);
    for (const link of document.querySelectorAll("[data-sponsor-page]")) link.href = link.dataset.sponsorAt ? `${page}#${link.dataset.sponsorAt}` : page;
  }

  // What left this page -----------------------------------------------------------------------

  /** The sites this page can contact beside the sponsor: what each is called, and what sends something there. */
  static SITES = {
    [new URL("http://[::1]:8085/").origin]: { name: "Meal Pattern Desk", hears: "Hears a rule question, once you allow it." },
    "https://api.nandaindex.org": { name: "NANDA Index", hears: "Hears a search for sponsors, once you allow it." },
  };

  static drawLedger() {
    const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
    const nameOf = (site) => SponsorLink.names.get(site) ?? View.SITES[site]?.name;
    const place = (name, address, words, contacted) => {
      const row = el("li", undefined, contacted ? "on" : undefined);
      const who = el("div");
      who.append(el("b", name));
      // A sponsor the visitor typed in is called by its address.
      if (address !== name) who.append(el("span", address));
      row.append(who, el("span", words));
      return row;
    };
    const contacted = [...Ledger.rows].map(([site, { asked, read, opened, bytes }]) => place(
      nameOf(site) ?? "Your AI provider",
      SponsorLink.addressOf(site),
      [
        asked && `Asked ${times(asked)}, ${(bytes / 1024).toFixed(1)} KB.`,
        read && `Read from it ${times(read)}.`,
        opened && `Opened its page ${times(opened)}.`,
      ].filter(Boolean).join(" "),
      true,
    ));
    const sponsor = App.page.sponsor;
    const ready = [[sponsor.page, "Hears about a meal or a claim, once you allow it."], ...Object.entries(View.SITES).map(([site, { hears }]) => [site, hears])]
      .filter(([site]) => !Ledger.rows.has(site))
      .map(([site, hears]) => place(nameOf(site) ?? sponsor.name, SponsorLink.addressOf(site), hears, false));
    if ([...Ledger.rows.keys()].every(nameOf)) ready.push(place("Your AI provider", "The one you pick", "Hears the chat, once you add your key.", false));
    find("#ledger-rows").replaceChildren(...contacted, ...ready);
    const found = Ledger.privateFound;
    say("#ledger-count", String(found));
    say("#ledger-names", found
      ? `${found === 1 ? "message" : "messages"} held a child's name or your provider number. Check what you typed in the chat.`
      : "children's names or provider numbers in anything this page sent.");
  }
}

View.start();
