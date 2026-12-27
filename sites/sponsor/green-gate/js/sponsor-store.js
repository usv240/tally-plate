// Green Gate Food Program's rules and records: its claim policy, its pre-check of a meal, and
// the claims it has received. What makes this sponsor itself is in sponsor.js.
//
// The page (view.js), the page's assistant (site-actions.js), the reads other sites call
// (bridge/bridge-actions.js) and the claim window (bridge/claim-window.js) all use this one
// class, so there is one set of rules. It never touches the document.
//
// The meal pattern and the payment rates are the same shared code the provider's site uses.
// Every amount here is worked out by this file. A caller's amount is only ever compared.
import { claimDifference, differenceReason, lostValue } from "../shared/claim.mjs";
import { RATES, RULES } from "../shared/rulebook.mjs";
import { Component, checkMeal, sourceOf, validateMealInput } from "../shared/rules.mjs";
import { SPONSOR } from "./sponsor.js";

const MEALS = ["breakfast", "lunch", "supper", "snack"];
const COUNT_FIELDS = { breakfast: "breakfasts", lunch: "lunches", supper: "suppers", snack: "snacks" };
const CHILD_AGE_GROUPS = ["1-2", "3-5", "6-12", "13-18"];
const TIER_NAMES = { tier_1: "tier I", tier_2: "tier II" };
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }
}

const pad = (n) => String(n).padStart(2, "0");
const money = (n) => `$${n.toFixed(2)}`;
const toCents = (n) => Math.round(n * 100);

/** "tier_2" -> "tier II". */
export const tierName = (tier) => TIER_NAMES[tier];

/** "2026-11" -> "November 2026". */
export function monthName(month) {
  const [year, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${year}`;
}

function daysIn(month) {
  const [year, m] = month.split("-").map(Number);
  return new Date(year, m, 0).getDate();
}

function weekdaysIn(month) {
  const [year, m] = month.split("-").map(Number);
  let days = 0;
  for (let day = 1; day <= daysIn(month); day += 1) if (new Date(year, m - 1, day).getDay() % 6) days += 1;
  return days;
}

function nextMonth(month) {
  const [year, m] = month.split("-").map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${pad(m + 1)}`;
}

/** 5 -> "5th". */
export function ordinal(day) {
  const teen = day % 100 > 10 && day % 100 < 14;
  return `${day}${(!teen && { 1: "st", 2: "nd", 3: "rd" }[day % 10]) || "th"}`;
}

/** One form for a word's singular and plural: "dogs" and "dog", "peaches" and "peach". */
function stem(word) {
  const one = /(?:ch|sh|x|ss|o)es$/.test(word) ? word.slice(0, -2) : /[^s]s$/.test(word) ? word.slice(0, -1) : word;
  return one.replace(/ie$/, "y");
}

/** The words of a name in one form, each between spaces, so "hot dogs" is found in "1 turkey hot dog, sliced". */
const wordsOf = (text) => ` ${String(text).toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).map(stem).join(" ")} `;

/** Whether one of this sponsor's own rules sets this food aside: by its component, or by its name. */
function setsAside({ setAside }, food) {
  if (food.component === Component.NONE) return false;
  if (setAside.component) return food.component === setAside.component;
  const name = wordsOf(food.name);
  // "Hot dogs" finds "hotdog" too.
  return setAside.foods.map(wordsOf).some((one) => name.includes(one) || name.includes(` ${one.replaceAll(" ", "")} `));
}

/**
 * Where one of a sponsor's own rules comes from, in a sentence that ends with the address of the
 * source when there is one.
 *
 * :param rule: A rule with an optional source {from, document, quote, note, url, modelled} and note.
 * :param fictional: Whether the sponsor is made up. A real sponsor's own rule needs no label.
 */
export function basisOf({ source, note }, fictional) {
  if (!source) return fictional ? ["Made up for this demo.", note].filter(Boolean).join(" ") : "";
  const lead = source.modelled ? "Modelled on a rule of" : "Taken from";
  return [`${lead} ${source.from}. Its ${source.document} says: “${source.quote}”.`, source.note, source.url].filter(Boolean).join(" ");
}

export class SponsorStore {
  /**
   * :param options.storage: Where received claims are kept: localStorage on this site.
   * :param options.now: Returns the current Date. Tests pass a fixed clock.
   * :param options.sponsor: Whose desk this is. The kit's form passes the sponsor being made.
   */
  constructor({ storage = null, now = () => new Date(), sponsor = SPONSOR } = {}) {
    this.storage = storage || new MemoryStorage();
    this.now = now;
    this.sponsor = sponsor;
    this.key = `${sponsor.slug}-claims:v1`;
    this.awayKey = `${sponsor.slug}-turned-away:v1`;
  }

  // Months ----------------------------------------------------------------------------------

  currentMonth() {
    const d = this.now();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }

  /** The one month whose claim can be filed today: the month that just ended. */
  openMonth() {
    const d = this.now();
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const month = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
    const current = this.currentMonth();
    return { month, name: monthName(month), dueBy: `${current}-${pad(daysIn(current))}` };
  }

  /** Why this month's claim cannot be filed today, or null when it can. */
  monthProblem(month) {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return 'Give the month as YYYY-MM, such as "2026-11".';
    }
    const open = this.openMonth();
    if (month === open.month) return null;
    if (month >= this.currentMonth()) {
      const [name, year] = monthName(nextMonth(month)).split(" ");
      return `${monthName(month)} is not over yet. Its claim opens on ${name} 1, ${year}. The claim open today is ${open.name}.`;
    }
    return `The claim for ${monthName(month)} was due by the last day of the month after it, and that has passed. The claim open today is ${open.name}.`;
  }

  // Policy ----------------------------------------------------------------------------------

  /** What a provider may know before filing: public facts only. */
  policy() {
    const open = this.openMonth();
    const { name, place, about, fictional, onTimeDay, rules } = this.sponsor;
    return {
      sponsor: { name, place, about, fictional },
      claims: {
        rule: "A month's claim opens on the 1st of the next month and is due by the last day of that month.",
        openMonth: open.month,
        openMonthName: open.name,
        dueBy: open.dueBy,
        oneClaimPerMonth: "One claim per home per month. A second claim for the same month is refused.",
        ...(onTimeDay
          ? {
              onTimeBy: `${this.currentMonth()}-${pad(onTimeDay)}`,
              onTime: `A claim that arrives by the ${ordinal(onTimeDay)} is paid with that month's claims. A later one is paid the month after.`,
            }
          : {}),
      },
      rates: {
        tier_1: { ...RATES.day_care_home.tier_1 },
        tier_2: { ...RATES.day_care_home.tier_2 },
        unit: "US dollars per child per meal",
        effectiveFrom: RATES.effective_from,
        effectiveTo: RATES.effective_to,
        source: RATES.source,
      },
      dailyMaximum: RULES.daily_reimbursable_maximum.note,
      housePolicies: rules.map((rule) => rule.text),
      housePolicyBasis: rules.map((rule) => basisOf(rule, fictional)),
      mealPattern: { version: RULES.version, source: RULES.source },
    };
  }

  // Pre-check -------------------------------------------------------------------------------

  /**
   * Would this sponsor pay for this meal? The federal meal pattern, then this sponsor's own
   * rules. Changes nothing.
   *
   * :param input.items: Foods, each with a name and a component.
   * :param input.mealType: breakfast, lunch, supper or snack.
   * :param input.ageGroups: Optional. Defaults to every child age group.
   */
  precheckMeal(input) {
    const items = input?.items;
    const mealType = input?.mealType;
    const ageGroups = input?.ageGroups?.length ? input.ageGroups : CHILD_AGE_GROUPS;
    const problem = validateMealInput({ items, mealType, ageGroups });
    if (problem) return { ok: false, reason: problem };

    const federal = checkMeal(RULES, { items, mealType, ageGroups });
    const applied = this.sponsor.rules.filter((rule) => rule.meals.includes(mealType) && federal.foods.some((food) => setsAside(rule, food)));
    let verdict = federal;
    if (applied.length) {
      // The federal check has settled what each food is. This sponsor then sets some of them aside.
      const foods = federal.foods.map((food) => (applied.some((rule) => setsAside(rule, food)) ? { ...food, component: Component.NONE } : food));
      verdict = { ...checkMeal(RULES, { items: foods, mealType, ageGroups, settled: true }), foods: federal.foods };
      verdict.flags.unshift(...federal.flags);
    }
    return {
      ok: true,
      mealType,
      wouldBePaid: verdict.reimbursable,
      missing: verdict.missing,
      smallestFix: verdict.smallestFix,
      flags: verdict.flags,
      federalPatternMet: federal.reimbursable,
      sponsorPoliciesApplied: applied.map((rule) => rule.text),
      // In a few words, for the chat: the real sponsor a rule is taken from, or that it is made up.
      sponsorPolicyBasis: applied.map((rule) => basisOf(rule, this.sponsor.fictional).split(/(?<=\.) /)[0]).filter(Boolean),
      assumes: "Juice has not already counted today, and portion sizes are not checked.",
      rule: { version: RULES.version, source: RULES.source, paragraph: sourceOf(RULES, mealType) },
    };
  }

  // A claim ---------------------------------------------------------------------------------

  /** What these counts pay at this tier's rates, in dollars. */
  claimAmount(request) {
    return lostValue(
      RATES,
      MEALS.map((m) => [m, request[COUNT_FIELDS[m]]]),
      request.tier,
    );
  }

  /**
   * Why this sponsor would refuse this claim before asking the provider anything, or null.
   *
   * :param request: month, tier, breakfasts, lunches, suppers, snacks and expectedAmount.
   */
  problem(request) {
    if (!request || typeof request !== "object") return "A claim needs a month, a tier, four counts and an amount.";
    const monthProblem = this.monthProblem(request.month);
    if (monthProblem) return monthProblem;
    if (!Object.hasOwn(TIER_NAMES, request.tier)) return 'The tier must be "tier_1" or "tier_2".';
    let meals = 0;
    for (const field of Object.values(COUNT_FIELDS)) {
      const n = request[field];
      if (!Number.isInteger(n) || n < 0 || n > 5000) return `${field} must be a whole number from 0 to 5000.`;
      meals += n;
    }
    if (meals === 0) return "This claim has no meals in it.";
    if (typeof request.expectedAmount !== "number" || !Number.isFinite(request.expectedAmount)) {
      return "The claim needs the amount the provider expects, in dollars.";
    }
    const amount = this.claimAmount(request);
    if (toCents(request.expectedAmount) !== toCents(amount)) {
      return `The amount does not match the counts. At ${TIER_NAMES[request.tier]} rates these counts come to ${money(amount)}, not ${money(request.expectedAmount)}. Read the month's claim again and send its counts and total unchanged.`;
    }
    return null;
  }

  /**
   * Compare the request, which a model wrote, with the claim the provider's page sent as
   * private context, which no model could touch. Any difference means a number changed on
   * the way, so the claim is refused, even when the request's own amount matches its counts.
   *
   * :param request: The claim from the request, as problem() takes it.
   * :param sealed: The claim from private context: month, tier, four counts and amount.
   * :return: The reason, or null when they agree.
   */
  sealedProblem(request, sealed) {
    if (sealed === undefined || sealed === null) {
      return "This sponsor takes a claim only when the provider's own page sends its counts privately beside the request. Nothing was sent. File from the page that keeps your meal log.";
    }
    if (typeof sealed !== "object" || Array.isArray(sealed)) {
      return "The claim your page sent privately could not be read. Nothing was sent.";
    }
    const changed = claimDifference(request, sealed);
    if (changed) return differenceReason(changed);
    // A page that says which rulebook it used must have used this sponsor's.
    const mine = this.versions();
    for (const [name, kept, own] of [["meal pattern", sealed.ruleVersion, mine.mealPattern], ["payment rates", sealed.ratesVersion, mine.rates]]) {
      if (kept !== undefined && kept !== own) {
        return `Your page worked this claim out under ${name} version ${String(kept).slice(0, 20)}, and this sponsor uses ${own}. Nothing was sent. Update your page's rulebook, then file again.`;
      }
    }
    return null;
  }

  /**
   * Why this request gets no signing window, or null when it does. The claim window runs this
   * before it shows anything, and "Change one number" on the page runs the same check.
   */
  refusal(request, sealed) {
    return this.problem(request) || this.sealedProblem(request, sealed);
  }

  /** The rulebook versions this sponsor judges meals and pays claims under. */
  versions() {
    return { mealPattern: RULES.version, rates: RATES.version };
  }

  /** A claim line by line: each meal, how many, the rate and what that comes to. */
  linesOf(claim) {
    return MEALS.map((meal) => {
      const count = claim[COUNT_FIELDS[meal]];
      return { meal, count, rate: RATES.day_care_home[claim.tier][meal], amount: lostValue(RATES, [[meal, count]], claim.tier) };
    });
  }

  /** The lines the claim window shows before the provider confirms. */
  summaryLines(request) {
    const lines = [`Claim for ${monthName(request.month)}, at ${TIER_NAMES[request.tier]} rates.`];
    for (const { meal, count, rate, amount } of this.linesOf(request)) {
      if (count) lines.push(`${count} ${count === 1 ? meal : COUNT_FIELDS[meal]} at ${money(rate)}: ${money(amount)}`);
    }
    lines.push(`Total: ${money(this.claimAmount(request))}`);
    lines.push("Once you send it, this claim cannot be changed here.");
    return lines;
  }

  findProvider(number) {
    const wanted = String(number || "").trim().toUpperCase();
    return this.sponsor.homes.find((home) => home.number === wanted) || null;
  }

  /**
   * Check what the provider typed in the claim window, and the claim against the home's record.
   *
   * :return: Messages by field name. A problem with the claim itself is under "request".
   */
  detailErrors(request, details) {
    const errors = {};
    const signature = String(details?.signature || "").trim();
    if (!signature) errors.signature = "Type your name to certify the counts.";
    else if (signature.length > 80) errors.signature = "Use 80 characters or fewer.";

    const provider = this.findProvider(details?.providerNumber);
    if (!provider) {
      errors.providerNumber = `We have no home with that provider number. It looks like ${this.sponsor.homes[0].number}.`;
      return errors;
    }
    if (provider.tier !== request.tier) {
      errors.request = `${provider.home} is paid at ${TIER_NAMES[provider.tier]} rates, and this claim uses ${TIER_NAMES[request.tier]}. Nothing was sent.`;
      return errors;
    }
    const earlier = this.claims().find((c) => c.providerNumber === provider.number && c.month === request.month);
    if (earlier) {
      errors.request = `We already have a claim from ${provider.home} for ${monthName(request.month)}: ${earlier.reference}. Nothing was sent.`;
      return errors;
    }
    // No child can be claimed for more than the daily maximum, on any day of the month.
    const childDays = provider.enrolled * daysIn(request.month);
    const mainMeals = request.breakfasts + request.lunches + request.suppers;
    const tooMany =
      Object.values(COUNT_FIELDS).some((f) => request[f] > (f === "snacks" ? 2 : 1) * childDays) ||
      mainMeals > 2 * childDays ||
      mainMeals + request.snacks > 3 * childDays;
    if (tooMany) {
      errors.request = `These counts are more than ${provider.enrolled} enrolled children can be claimed for in ${monthName(request.month)}. Nothing was sent.`;
    }
    return errors;
  }

  /**
   * Record the claim. Call refusal() and detailErrors() first.
   *
   * :param sameRulebook: True when the provider's page said which rulebook it used, and refusal()
   *   found it to be this sponsor's.
   * :return: The reference and a summary with no personal details.
   */
  submit(request, details, callerHost = "", sameRulebook = false) {
    const provider = this.findProvider(details.providerNumber);
    const claims = this.claims();
    const amount = this.claimAmount(request);
    const claim = {
      reference: `${this.sponsor.reference}-${request.month}-${String(claims.length + 1).padStart(4, "0")}`,
      month: request.month,
      tier: request.tier,
      breakfasts: request.breakfasts,
      lunches: request.lunches,
      suppers: request.suppers,
      snacks: request.snacks,
      amount,
      providerNumber: provider.number,
      home: provider.home,
      certifiedBy: String(details.signature).trim(),
      receivedAt: this.now().toISOString(),
      via: callerHost,
      enrolled: provider.enrolled,
      ruleVersion: RULES.version,
      ratesVersion: RATES.version,
      sameRulebook,
    };
    claims.push(claim);
    this.storage.setItem(this.key, JSON.stringify(claims));
    const { name, onTimeDay } = this.sponsor;
    const late = onTimeDay && this.now().getDate() > onTimeDay ? ` It arrived after the ${ordinal(onTimeDay)}, so it is paid a month later.` : "";
    return {
      reference: claim.reference,
      month: claim.month,
      amount,
      summary: `${name} received the ${monthName(claim.month)} claim for ${money(amount)}.${late}`,
    };
  }

  /** The claims received in this browser, oldest first. */
  claims() {
    try {
      const list = JSON.parse(this.storage.getItem(this.key) || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  /**
   * A made-up claim from one of the fictional homes, for the page to show before one arrives. It is
   * worked out afresh and never saved, so it takes no home's place and no reference number.
   */
  sampleClaim() {
    const home = this.sponsor.homes[1] || this.sponsor.homes[0];
    const { month } = this.openMonth();
    // Every weekday, with a child away now and then.
    const all = home.enrolled * weekdaysIn(month);
    const claim = {
      sample: true,
      month,
      tier: home.tier,
      breakfasts: all - 7,
      lunches: all - 11,
      suppers: 0,
      snacks: all - 7,
      providerNumber: home.number,
      home: home.home,
      enrolled: home.enrolled,
      ruleVersion: RULES.version,
      ratesVersion: RATES.version,
      sameRulebook: true,
    };
    return { ...claim, amount: this.claimAmount(claim) };
  }

  /**
   * The claim the first home's own page would bring for the open month, for the pictures beside the
   * four steps: every weekday, with two lunches that were one part short. Tally Plate's sample month
   * is made the same way, so a visitor who files it sees these same figures arrive.
   */
  stepsClaim() {
    const home = this.sponsor.homes[0];
    const { month } = this.openMonth();
    const all = home.enrolled * weekdaysIn(month);
    const claim = { month, tier: home.tier, breakfasts: all, lunches: all - 2 * home.enrolled, suppers: 0, snacks: all };
    return { ...claim, amount: this.claimAmount(claim) };
  }

  /**
   * What was checked before the provider could sign, in the words the reviewer reads. All four held,
   * or refusal() and detailErrors() would have turned the claim away.
   */
  checksOf(claim) {
    const rates = claim.ratesVersion ? ` at the ${claim.ratesVersion} rates` : "";
    return [
      { name: "Month", words: `${monthName(claim.month)} was the month open for claims.` },
      { name: "Copies", words: "The agent's request and the copy sealed by the provider's page held the same numbers." },
      { name: "Sum", words: `We added it up again${rates} and got the same total.${claim.sameRulebook ? ` Both sites used meal pattern ${claim.ruleVersion}.` : ""}` },
      { name: "Home", words: `It is this home's one claim for the month, and its ${claim.enrolled ? `${claim.enrolled} ` : ""}enrolled children could have eaten every meal in it.` },
    ];
  }

  /** Erase the demo claims kept in this browser, and the requests that were turned away. */
  clearClaims() {
    this.storage.setItem(this.key, "[]");
    this.storage.setItem(this.awayKey, "[]");
    return { ok: true };
  }

  // A request turned away, and the way to contest it -------------------------------------------

  /** The requests this site turned away in this browser, oldest first. */
  turnedAway() {
    try {
      const list = JSON.parse(this.storage.getItem(this.awayKey) || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  /**
   * Keep a request the checks turned away, so the provider can ask a person to look again. The
   * record holds the month, the total and the reason, and nothing about a person.
   *
   * :param request: The request as it came.
   * :param reason: Why it was turned away, in the words the provider was given.
   * :param callerHost: The site that sent it.
   * :return: The record, with its reference.
   */
  keepRefusal(request, reason, callerHost = "") {
    const kept = this.turnedAway();
    const last = Number(String(kept.at(-1)?.reference ?? "").split("-").at(-1)) || 0;
    const record = {
      reference: `${this.sponsor.reference}-LOOK-${String(last + 1).padStart(4, "0")}`,
      month: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(request?.month)) ? request.month : "",
      amount: Number.isFinite(request?.expectedAmount) ? request.expectedAmount : null,
      reason: String(reason),
      receivedAt: this.now().toISOString(),
      via: String(callerHost || ""),
      askedAt: "",
    };
    // A demo desk keeps the newest twenty.
    this.storage.setItem(this.awayKey, JSON.stringify([...kept, record].slice(-20)));
    return record;
  }

  /**
   * Ask a person at this sponsor to look again at a request the checks turned away.
   *
   * :return: When it was asked, or a reason when no such request is kept. Asking twice keeps the first time.
   */
  askSecondLook(reference) {
    const kept = this.turnedAway();
    const record = kept.find((one) => one.reference === reference);
    if (!record) return { ok: false, reason: "We have no request with that reference." };
    record.askedAt ||= this.now().toISOString();
    this.storage.setItem(this.awayKey, JSON.stringify(kept));
    return { ok: true, reference, askedAt: record.askedAt };
  }
}
