// Tally Plate's page: who is at the table, today's meals, and this month's claim.
//
// The page's own buttons (view.js) and the assistant (site-actions.js) call the same methods
// on App.page, so both follow one set of rules. Every decision here is code: the meal pattern
// check and the claim arithmetic come from shared/, and no model can change an amount.
//
// Children's names, birth dates and allergies never leave this file's state. The methods the
// assistant reads return counts by age group, never a name.
import { claimDay, juiceLosers, lostValue, monthLines, rateFor } from "./shared/claim.mjs";
import { isWholeGrain, settleFoods } from "./shared/foods.mjs";
import { checkMenu, weekOf } from "./shared/menu.mjs";
import { longDate, reasonsFor, rulebookFor } from "./shared/proposal.mjs";
import { PROPOSAL, RATES, RULES } from "./shared/rulebook.mjs";
import { AgeGroup, Component, ageGroupFor, allergyConflicts, checkMeal, needsMilkNote, sourceOf, validateMealInput } from "./shared/rules.mjs";

const STORAGE_KEY = "tally-plate:v1";
const SCHEMA = 2;
const MEAL_ORDER = ["breakfast", "lunch", "supper", "snack"];
// A home can serve a morning and an afternoon snack. Each other meal happens once a day.
const MOST_PER_DAY = { breakfast: 1, lunch: 1, supper: 1, snack: 2 };
// How many breakfasts a week may have a meat alternate in place of the grain.
const GRAIN_SWAPS = RULES.meals.breakfast.substitutions[0].limit_per_week;

/** Keeps state in memory when the browser refuses storage, such as in a private window. */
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

  removeItem(key) {
    this.values.delete(key);
  }
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const TIER_NUMBER = { tier_1: 1, tier_2: 2 };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const pad = (n) => String(n).padStart(2, "0");
const monthOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const monthName = (month) => `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One provider's page state and operations.
 *
 * Operations check their whole input first, refuse by returning {ok: false, reason, field}
 * and change nothing then. They never touch the document: view.js draws the page.
 */
export class TallyPage {
  /**
   * The home this demo is set in. It is fictional, and the page says so.
   */
  static PROVIDER = {
    name: "Maple Street Family Child Care",
    place: "Durham, North Carolina",
    tier: "tier_1",
    fictional: true,
    // The food program sponsor a new visitor's home starts with, on its own site. Fictional too.
    // sponsor-link.js lets the visitor connect another. This address works only on this machine: the
    // hosting build puts the sponsor's https page here.
    sponsor: { name: "Wren Hill Food Program", page: "http://localhost:8084/" },
    // The provider types this in the sponsor's claim window. No tool result carries it.
    providerNumber: "NC-0417",
  };

  /**
   * The children enrolled. Fictional. Names and allergies stay on this page. milkNote says that
   * a written note about milk is on file, which a child who cannot drink it needs at main meals.
   */
  static CHILDREN = [
    { id: "c1", name: "Nia", birthDate: "2024-05-14", allergies: ["dairy"], milkNote: true },
    { id: "c2", name: "Mateo", birthDate: "2025-03-09", allergies: [] },
    { id: "c3", name: "Leo", birthDate: "2023-02-03", allergies: [] },
    { id: "c4", name: "Sam", birthDate: "2022-08-21", allergies: ["peanut"] },
    { id: "c5", name: "Ava", birthDate: "2021-11-30", allergies: [] },
    { id: "c6", name: "Ruby", birthDate: "2019-04-02", allergies: [] },
  ];

  /**
   * :param options.storage: Where state is kept: localStorage in a browser.
   * :param options.now: Returns the current Date. Tests pass a fixed clock.
   */
  constructor({ storage = null, now = () => new Date() } = {}) {
    this.storage = storage || new MemoryStorage();
    this.now = now;
    this.listeners = new Set();
    this.state = this.load();
  }

  /** The sponsor this home files with: {name, page}. One the visitor typed in also has its look. */
  get sponsor() {
    return this.state.provider.sponsor;
  }

  /** File with this sponsor from now on. Only a button on the page calls it (sponsor-link.js). */
  setSponsor(sponsor) {
    this.state.provider.sponsor = { ...sponsor };
    this.save();
  }

  /** What an agent may read about the sponsor: the page's own name for it, and its address. */
  sponsorNamed() {
    const { name, page } = this.sponsor;
    return { name, page };
  }

  // State ---------------------------------------------------------------------------------

  fresh() {
    return {
      schema: SCHEMA,
      version: 0,
      provider: { ...TallyPage.PROVIDER },
      children: TallyPage.CHILDREN.map((c) => ({ ...c, allergies: [...c.allergies] })),
      absent: { date: this.today(), ids: [] },
      meals: [],
      nextMealNumber: 1,
    };
  }

  load() {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && saved.schema === SCHEMA && Array.isArray(saved.meals) && Array.isArray(saved.children)) {
        return saved;
      }
    } catch {
      // Unreadable or blocked storage: start again in memory.
    }
    return this.fresh();
  }

  save() {
    this.state.version += 1;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage is full or blocked. The page keeps working until it is closed.
    }
    for (const listener of this.listeners) listener();
  }

  /** Call `listener` after each change. Returns a function that stops the calls. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  today() {
    return isoDate(this.now());
  }

  currentMonth() {
    return monthOf(this.now());
  }

  /** The month that just ended: the one whose claim can be filed. */
  lastMonth() {
    const d = this.now();
    return monthOf(new Date(d.getFullYear(), d.getMonth() - 1, 1));
  }

  // Attendance ----------------------------------------------------------------------------

  /** The children signed in today. Yesterday's absences do not carry over. */
  presentChildren() {
    const absent = this.state.absent.date === this.today() ? this.state.absent.ids : [];
    return this.state.children.filter((c) => !absent.includes(c.id));
  }

  /** Age groups of the given children on a date, counted. */
  countByAgeGroup(children, date) {
    const counts = {};
    for (const child of children) {
      const group = ageGroupFor(child.birthDate, date);
      counts[group] = (counts[group] || 0) + 1;
    }
    return counts;
  }

  /** The page's roll: names included. Only view.js reads this. The assistant never does. */
  roll() {
    const present = new Set(this.presentChildren().map((c) => c.id));
    const date = this.today();
    return this.state.children.map((c) => ({
      id: c.id,
      name: c.name,
      ageGroup: ageGroupFor(c.birthDate, date),
      allergies: [...c.allergies],
      milkNote: needsMilkNote("lunch", c.allergies) ? Boolean(c.milkNote) : null,
      present: present.has(c.id),
    }));
  }

  /** Record whether a written note about milk is on file for a child. Used by the page's own roll. */
  setMilkNote(childId, onFile) {
    const child = this.state.children.find((c) => c.id === childId);
    if (!child) return { ok: false, reason: "That child is not on the roll.", field: "childId" };
    child.milkNote = Boolean(onFile);
    this.save();
    return { ok: true };
  }

  /** Sign a child in or out for today. Used by the page's own roll. */
  setPresent(childId, present) {
    if (!this.state.children.some((c) => c.id === childId)) {
      return { ok: false, reason: "That child is not on the roll.", field: "childId" };
    }
    const date = this.today();
    const ids = new Set(this.state.absent.date === date ? this.state.absent.ids : []);
    if (present) ids.delete(childId);
    else ids.add(childId);
    this.state.absent = { date, ids: [...ids] };
    this.save();
    return { ok: true };
  }

  // Her own home ------------------------------------------------------------------------

  /**
   * Use the page for the visitor's own home: the sample children, meals and name go, and only
   * what she adds is kept, in this browser. Only the page's own form calls it.
   *
   * :param input.name: What to call the home on the page. Optional.
   * :param input.tier: "tier_1" or "tier_2", as her sponsor told her.
   */
  startOwnHome({ name = "", tier } = {}) {
    if (!Object.hasOwn(TIER_NUMBER, tier)) return { ok: false, reason: "Choose Tier I or Tier II. Your sponsor can tell you which.", field: "tier" };
    const called = String(name ?? "").trim();
    if (called.length > 80) return { ok: false, reason: "A home's name has at most 80 characters.", field: "name" };
    const version = this.state.version;
    const sponsor = this.state.provider.sponsor;
    this.state = this.fresh();
    this.state.version = version;
    this.state.provider = { ...this.state.provider, name: called || "My home", place: "", tier, fictional: false, sponsor };
    this.state.children = [];
    this.save();
    return { ok: true };
  }

  /** Whether the page holds the visitor's own home rather than the demo one. */
  isOwnHome() {
    return this.state.provider.fictional === false;
  }

  /**
   * Add a child to her roll. The name and birth date stay in this browser: no tool result carries them.
   *
   * :param input.name: A first name, or any name she uses on the page.
   * :param input.birthDate: YYYY-MM-DD.
   * :param input.allergies: Foods, such as ["peanut"]. Optional.
   * :param input.milkNote: Whether a written note about milk is on file. Optional.
   */
  addChild({ name, birthDate, allergies = [], milkNote = false } = {}) {
    const called = String(name ?? "").trim();
    if (!called || called.length > 40) return { ok: false, reason: "Give the child a name of 1 to 40 characters.", field: "name" };
    const born = /^\d{4}-\d{2}-\d{2}$/.test(birthDate ?? "") ? new Date(`${birthDate}T12:00:00`) : null;
    if (!born || Number.isNaN(born.getTime()) || isoDate(born) !== birthDate) return { ok: false, reason: "Give the birth date as a real date.", field: "birthDate" };
    if (birthDate > this.today()) return { ok: false, reason: "A birth date cannot be in the future.", field: "birthDate" };
    const [y, m, d] = this.today().split("-");
    if (birthDate <= `${Number(y) - 19}-${m}-${d}`) return { ok: false, reason: "This page counts children up to age 18.", field: "birthDate" };
    const foods = (Array.isArray(allergies) ? allergies : []).map((a) => String(a).trim().toLowerCase()).filter(Boolean);
    if (foods.length > 5 || foods.some((a) => a.length > 30)) return { ok: false, reason: "List at most five allergies, each in a few words.", field: "allergies" };
    if (this.state.children.length >= 16) return { ok: false, reason: "A family child care home has at most 16 children on this page.", field: "name" };
    this.state.nextChildNumber = (this.state.nextChildNumber || 1);
    const id = `own${this.state.nextChildNumber}`;
    this.state.nextChildNumber += 1;
    this.state.children.push({ id, name: called, birthDate, allergies: [...new Set(foods)], milkNote: Boolean(milkNote) });
    this.save();
    return { ok: true, id };
  }

  /** Take a child off the roll. Meals already logged keep their counts. */
  removeChild(childId) {
    if (!this.state.children.some((c) => c.id === childId)) return { ok: false, reason: "That child is not on the roll.", field: "childId" };
    this.state.children = this.state.children.filter((c) => c.id !== childId);
    this.save();
    return { ok: true };
  }

  /**
   * The month's meal record as CSV, for her own records or to copy onto any sponsor's claim
   * form: one row per logged meal, then the claim's lines and total. No child's name is in it.
   *
   * :param month: YYYY-MM, or "last". Defaults to this month.
   */
  monthRecordCsv(month) {
    const claim = this.getMonthClaim({ month });
    if (!claim.ok) return claim;
    const tier = this.state.provider.tier;
    const cell = (value) => {
      const text = String(value ?? "");
      return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const row = (...values) => values.map(cell).join(",");
    const meals = this.state.meals
      .filter((m) => m.date.startsWith(claim.month))
      .sort((a, b) => a.date.localeCompare(b.date) || MEAL_ORDER.indexOf(a.mealType) - MEAL_ORDER.indexOf(b.mealType));
    const lines = [
      row("date", "meal", "foods", "children at the table", "children paid for", "counts", "missing", "rate per child"),
      ...meals.map((m) => row(
        m.date,
        m.mealType,
        m.items.map((i) => i.name).join("; "),
        m.childIds.length,
        m.paidFor.length,
        m.reimbursable ? "yes" : "no",
        m.missing.map((part) => part.replace("_", " ")).join("; "),
        rateFor(RATES, m.mealType, tier).toFixed(2),
      )),
      "",
      row("claim", claim.monthName, "", "", "", "", "", ""),
      ...claim.lines.map((l) => row("claim line", l.mealType, "", "", l.count, "", "", l.amount.toFixed(2))),
      row("claim total", "", "", "", "", "", "", claim.total.toFixed(2)),
      row("source", `${RULES.source} Rates ${RATES.version}. Each child's day counts at most two meals and one snack, or one meal and two snacks, the ones that pay most.`, "", "", "", "", "", ""),
    ];
    if (this.hasSampleMeals()) lines.push(row("note", "This record includes the page's sample meals.", "", "", "", "", "", ""));
    return { ok: true, month: claim.month, csv: `${lines.join("\n")}\n` };
  }

  // Reading -------------------------------------------------------------------------------

  mealsOn(date) {
    return this.state.meals.filter((m) => m.date === date);
  }

  /**
   * A day's meals as they count. Juice counts at one meal a day, the one that pays most, so a
   * meal that leaned on juice may stop counting when a better-paid one is logged later.
   */
  countedOn(date) {
    const meals = this.mealsOn(date);
    const losers = juiceLosers(RATES, meals, this.state.provider.tier);
    return meals.map((m) => {
      if (!losers.has(m)) return m;
      const ageGroups = Object.keys(this.countByAgeGroup(this.state.children.filter((c) => m.childIds.includes(c.id)), date));
      const verdict = checkMeal(RULES, { items: m.items, mealType: m.mealType, ageGroups, day: { juiceAlreadyCounted: true } });
      return { ...m, reimbursable: false, onJuice: false, paidFor: [], missing: verdict.missing, smallestFix: verdict.smallestFix };
    });
  }

  /** Whether this week's breakfasts have used every swap of a meat alternate for the grain. */
  grainSwapUsed(date) {
    const week = weekOf(date);
    return this.state.meals.filter((m) => m.meatForGrain && weekOf(m.date) === week).length >= GRAIN_SWAPS;
  }

  /** What the day still needs from the provider, in plain words. */
  dayChecks(date) {
    const foods = this.countedOn(date).filter((m) => m.paidFor.length).flatMap((m) => settleFoods(m.items).foods);
    const grains = foods.filter((f) => f.component === Component.GRAIN);
    return grains.length && !grains.some((f) => isWholeGrain(f.name))
      ? ["No food logged today is named as whole grain. One grain a day must be whole grain-rich, so check the label or serve one."]
      : [];
  }

  /**
   * What the assistant may know about today: counts by age group and the meals logged.
   * No names, birth dates or allergies.
   */
  getDayState() {
    const date = this.today();
    const present = this.presentChildren();
    return {
      date,
      provider: {
        name: this.state.provider.name,
        place: this.state.provider.place,
        tier: this.state.provider.tier,
        fictional: true,
      },
      atTheTable: {
        children: present.length,
        byAgeGroup: this.countByAgeGroup(present, date),
      },
      mealsToday: this.countedOn(date).map((m) => ({
        mealId: m.id,
        mealType: m.mealType,
        foods: m.items.map((i) => i.name),
        reimbursable: m.reimbursable,
        missing: m.missing,
        children: m.childIds.length,
        paidFor: m.paidFor.length,
      })),
      juiceCountedToday: this.mealsOn(date).some((m) => m.onJuice),
      checks: this.dayChecks(date),
      months: { current: this.currentMonth(), lastComplete: this.lastMonth() },
      sponsor: this.sponsorNamed(),
      privacy: "Children's names, birth dates and allergies stay on this page and are not in this result.",
      version: this.state.version,
    };
  }

  /** Whether a milk rule keeps a main meal from counting for this child. */
  static lacksMilkNote(child, mealType) {
    return needsMilkNote(mealType, child.allergies) && !child.milkNote;
  }

  /**
   * Would this plate be paid for, for the children at the table? Changes nothing.
   *
   * :param input.items: Foods, each with a name and the component it counts toward.
   * :param input.mealType: breakfast, lunch, supper or snack.
   * :param input.ageGroups: Optional. Defaults to the children signed in today.
   */
  checkMeal(input) {
    const date = this.today();
    const present = this.presentChildren();
    const mealType = input?.mealType;
    const items = input?.items;
    const ageGroups = input?.ageGroups?.length ? input.ageGroups : Object.keys(this.countByAgeGroup(present, date));
    const problem = validateMealInput({ items, mealType, ageGroups });
    if (problem) return { ok: false, reason: problem };

    const tier = this.state.provider.tier;
    const rate = rateFor(RATES, mealType, tier);
    // Juice counts at one meal a day. A logged meal keeps it unless this one pays more.
    const onJuice = this.countedOn(date).find((m) => m.onJuice);
    const juiceMoves = onJuice && rateFor(RATES, onJuice.mealType, tier) < rate;
    const verdict = checkMeal(RULES, {
      items,
      mealType,
      ageGroups,
      day: { juiceAlreadyCounted: Boolean(onJuice) && !juiceMoves, grainSwapUsed: mealType === "breakfast" && this.grainSwapUsed(date) },
    });
    const flags = [...verdict.flags];
    if (verdict.onJuice && juiceMoves) {
      flags.push(`Juice counts at one meal a day, the one that pays most. With this ${mealType} logged, the ${onJuice.mealType} from earlier no longer counts.`);
    }
    const eaters = present.filter((c) => ageGroupFor(c.birthDate, date) !== AgeGroup.INFANT);
    const paidChildren = eaters.filter((c) => !TallyPage.lacksMilkNote(c, mealType));
    const heldBack = eaters.length - paidChildren.length;
    const amount = lostValue(RATES, [[mealType, paidChildren.length]], tier);
    const conflicts = allergyConflicts(
      items,
      Object.fromEntries(present.map((c) => [c.id, c.allergies])),
    );
    const allergyFoods = [...new Set(Object.values(conflicts).flat())];

    return {
      ok: true,
      mealType,
      reimbursable: verdict.reimbursable,
      missing: verdict.missing,
      smallestFix: verdict.smallestFix,
      flags,
      byAgeGroup: verdict.byAgeGroup,
      restsOnJuice: verdict.onJuice,
      meatForGrain: verdict.meatForGrain,
      labelChecks: verdict.labelChecks.map((id) => {
        const rule = RULES.label_checks.find((r) => r.id === id);
        return rule ? rule.description : id;
      }),
      explanation: verdict.explanation,
      payment: {
        tier,
        ratePerChild: rate,
        children: paidChildren.length,
        // What this meal pays when it qualifies, and so what is lost when it does not.
        amount,
        wouldBePaid: verdict.reimbursable,
      },
      allergy: allergyFoods.length
        ? {
            childrenAffected: Object.keys(conflicts).length,
            foods: allergyFoods,
            note: "A child at the table has an allergy on file that matches. The page shows who. With another food of the same kind, the meal still counts for that child.",
          }
        : null,
      notCounted: heldBack
        ? {
            children: heldBack,
            why: `Milk is required at ${mealType}. A child who cannot drink it counts once a written note is on file and a milk substitute that meets USDA's standard is served.`,
          }
        : null,
      rule: { version: RULES.version, source: RULES.source, paragraph: sourceOf(RULES, mealType), ratesVersion: RATES.version },
    };
  }

  /** Who an allergy alert is about, with names, and what to do. Only view.js reads this. */
  allergyNames(items, mealType) {
    const present = this.presentChildren();
    const conflicts = allergyConflicts(items, Object.fromEntries(present.map((c) => [c.id, c.allergies])));
    const swap = (foods) => `Serve ${foods.length > 1 ? "other foods" : "another food"} of the same kind in place of the ${foods.join(" and ")}, and the ${mealType} still counts.`;
    const advice = (c) => {
      const foods = conflicts[c.id] ?? [];
      if (!needsMilkNote(mealType, c.allergies)) return swap(foods);
      const others = foods.filter((food) => !/\bmilk\b/.test(food));
      const milk = c.milkNote
        ? "A written note about milk is on file, so serve the milk substitute."
        : `This ${mealType} does not count for ${c.name} yet. Keep a written note about milk on file, and serve a milk substitute that meets USDA's standard.`;
      return others.length ? `${milk} ${swap(others)}` : milk;
    };
    return present
      .filter((c) => conflicts[c.id] || TallyPage.lacksMilkNote(c, mealType))
      .map((c) => ({ name: c.name, allergies: [...c.allergies], foods: conflicts[c.id] ?? [], advice: advice(c) }));
  }

  // Writing -------------------------------------------------------------------------------

  /**
   * Add a meal to today's log, for the children signed in now. The provider can remove it on the page.
   */
  logMeal(input) {
    const asked = this.checkMeal(input);
    if (!asked.ok) return asked;
    // A logged meal is judged for the children at the table, whatever ages the caller named.
    const check = input.ageGroups?.length ? this.checkMeal({ items: input.items, mealType: input.mealType }) : asked;
    const date = this.today();
    const present = this.presentChildren();
    if (!present.length) {
      return { ok: false, reason: "Nobody is signed in today, so there is no meal to log. Sign children in on the page first." };
    }
    const mealType = input.mealType;
    const already = this.mealsOn(date).filter((m) => m.mealType === mealType).length;
    if (already >= MOST_PER_DAY[mealType]) {
      return {
        ok: false,
        reason:
          mealType === "snack"
            ? "Two snacks are already in today's log. Remove one on the page to log another."
            : `${capital(mealType)} is already in today's log. Remove it on the page to log it again.`,
        field: "mealType",
      };
    }
    const paidFor = present.filter((c) => check.byAgeGroup[ageGroupFor(c.birthDate, date)] && !TallyPage.lacksMilkNote(c, mealType));
    const meal = {
      id: `m${this.state.nextMealNumber}`,
      date,
      mealType,
      items: input.items.map((i) => ({ name: i.name.trim(), component: i.component })),
      childIds: present.map((c) => c.id),
      paidFor: paidFor.map((c) => c.id),
      onJuice: check.restsOnJuice,
      meatForGrain: check.meatForGrain,
      reimbursable: check.reimbursable,
      missing: check.missing,
      smallestFix: check.smallestFix,
      loggedAt: this.now().toISOString(),
    };
    this.state.nextMealNumber += 1;
    this.state.meals.push(meal);
    this.save();
    return {
      ok: true,
      logged: {
        mealId: meal.id,
        mealType,
        reimbursable: meal.reimbursable,
        missing: meal.missing,
        children: meal.childIds.length,
        paidFor: paidFor.length,
        amount: lostValue(RATES, [[mealType, paidFor.length]], this.state.provider.tier),
      },
      allergy: check.allergy,
      notCounted: check.notCounted,
      day: this.getDayState(),
    };
  }

  /** Take a meal out of the log. The page's own "Remove" button calls this. */
  removeMeal(mealId) {
    const at = this.state.meals.findIndex((m) => m.id === mealId);
    if (at < 0) return { ok: false, reason: "That meal is not in the log.", field: "mealId" };
    this.state.meals.splice(at, 1);
    this.save();
    return { ok: true };
  }

  // The month -----------------------------------------------------------------------------

  /** The meals of a month as they count, day by day. */
  countedIn(month) {
    const days = new Set(this.state.meals.map((m) => m.date).filter((date) => date.startsWith(month)));
    return [...days].flatMap((date) => this.countedOn(date));
  }

  /** What counted meals pay: each child's day within the daily maximum, added up by meal type. */
  claimOf(meals) {
    const tier = this.state.provider.tier;
    const children = new Map(this.state.children.map((c) => [c.id, c]));
    // served["date|childId"] = the meal types this child had that day and that are paid for.
    const served = new Map();
    const missed = {};
    for (const meal of meals) {
      for (const childId of meal.childIds) {
        const child = children.get(childId);
        if (!child || ageGroupFor(child.birthDate, meal.date) === AgeGroup.INFANT) continue;
        if (!meal.paidFor.includes(childId)) {
          missed[meal.mealType] = (missed[meal.mealType] || 0) + 1;
          continue;
        }
        const key = `${meal.date}|${childId}`;
        served.set(key, [...(served.get(key) ?? []), meal.mealType]);
      }
    }
    const dayClaims = [...served.values()].map((list) => claimDay(RATES, list, tier));
    return {
      ...monthLines(RATES, dayClaims, tier),
      missed: MEAL_ORDER.filter((m) => missed[m]).map((m) => [m, missed[m]]),
      dropped: dayClaims.reduce((sum, d) => sum + d.dropped.length, 0),
      childrenClaimed: new Set([...served.keys()].map((k) => k.split("|")[1])).size,
    };
  }

  /**
   * What USDA's proposed rule would change for the meals in the provider's own log. A preview: it changes
   * no verdict, no logged meal and no claim.
   *
   * :param input.month: "YYYY-MM", or "last" for the month that just ended, which is the default.
   */
  previewProposal(input = {}) {
    const month = !input?.month || input.month === "last" ? this.lastMonth() : input.month;
    if (typeof month !== "string" || !MONTH.test(month)) {
      return { ok: false, reason: 'Give the month as YYYY-MM, such as "2026-12", or "last".', field: "month" };
    }
    const meals = this.countedIn(month);
    if (!meals.length) {
      return { ok: false, reason: `No meals are in the log for ${monthName(month)}. Log some first, or refill the sample meals on the page.`, field: "month" };
    }
    const eaters = (m) => this.state.children.filter((c) => m.childIds.includes(c.id));
    const menu = {
      meals: meals.map((m) => ({ date: m.date, mealType: m.mealType, items: m.items, ageGroups: Object.keys(this.countByAgeGroup(eaters(m), m.date)) })),
      tier: this.state.provider.tier,
    };
    const paidToday = this.claimOf(meals).total;
    const steps = PROPOSAL.stages.map((stage) => {
      const judged = checkMenu(rulebookFor(RULES, PROPOSAL, stage.id), RATES, menu).meals;
      const then = meals.map((m, at) => {
        if (judged[at].reimbursable === m.reimbursable) return m;
        return { ...m, paidFor: judged[at].reimbursable ? eaters(m).filter((c) => !TallyPage.lacksMilkNote(c, m.mealType)).map((c) => c.id) : [] };
      });
      const wouldPay = this.claimOf(then).total;
      const stopped = meals.flatMap((m, at) => (m.reimbursable && !judged[at].reimbursable ? [at] : []));
      return {
        from: longDate(stage.from),
        wouldPay,
        change: Math.round((wouldPay - paidToday) * 100) / 100,
        stopCounting: reasonsFor({ meals: judged, stopped }).map(({ mealType, count, smallestFix }) => ({ mealType, meals: count, smallestFix })),
      };
    });
    return {
      ok: true,
      status: PROPOSAL.status,
      note: PROPOSAL.note,
      month,
      monthName: monthName(month),
      mealsLogged: meals.length,
      paidToday,
      steps,
      comments: { docket: PROPOSAL.docket, through: longDate(PROPOSAL.comments.through), at: PROPOSAL.comments.url },
      source: PROPOSAL.source,
      version: this.state.version,
    };
  }

  /**
   * A month's claim, worked out from the log: one line per meal type, and the total.
   *
   * :param input.month: "YYYY-MM", or "last" for the month that just ended. Defaults to the
   *   current month.
   */
  getMonthClaim(input = {}) {
    const asked = input?.month;
    const month = asked === "last" ? this.lastMonth() : asked || this.currentMonth();
    if (typeof month !== "string" || !MONTH.test(month)) {
      return { ok: false, reason: 'Give the month as YYYY-MM, such as "2026-12", or "last".', field: "month" };
    }
    const tier = this.state.provider.tier;
    const meals = this.countedIn(month);
    const { lines, total, missed, dropped, childrenClaimed } = this.claimOf(meals);
    const count = (mealType) => lines.find((l) => l.mealType === mealType)?.count || 0;
    const complete = month < this.currentMonth();
    const ready = complete && total > 0;
    return {
      ok: true,
      month,
      monthName: monthName(month),
      complete,
      tier,
      lines,
      total,
      daysWithMeals: new Set(meals.map((m) => m.date)).size,
      childrenClaimed,
      notPaid: {
        // Meals that were served and logged but do not count: the plate, or a child's missing milk note.
        meals: missed.reduce((sum, [, n]) => sum + n, 0),
        amount: lostValue(RATES, missed, tier),
      },
      overDailyMaximum: dropped,
      filing: {
        sponsor: this.sponsorNamed(),
        ready,
        // The whole request to the sponsor, written here so no number is retyped by a model.
        // It carries counts and the total, and nothing about a child or the provider.
        request: ready
          ? `File the ${monthName(month)} claim at tier ${TIER_NUMBER[tier]}: ${count("breakfast")} breakfasts, ${count("lunch")} lunches, ${count("supper")} suppers, ${count("snack")} snacks. Total $${total.toFixed(2)}.`
          : null,
        note: ready
          ? "The sponsor opens its own window, where the provider checks the counts and types the provider number in person."
          : complete
            ? `Nothing in the log would be paid for ${monthName(month)}, so there is no claim to file.`
            : `${monthName(month)} is not over, so its counts are not final. The claim to file is the month that just ended.`,
      },
      rule: { version: RULES.version, ratesVersion: RATES.version, ratesSource: RATES.source },
      version: this.state.version,
    };
  }

  /**
   * The numbers of a claim that is ready, as this page seals them for the sponsor. No model
   * writes or reads them, so the sponsor can tell when a request asks for something else.
   *
   * :param claim: What getMonthClaim() returned.
   */
  static sealedClaim(claim) {
    const count = (mealType) => claim.lines.find((l) => l.mealType === mealType)?.count || 0;
    return {
      month: claim.month,
      tier: claim.tier,
      breakfasts: count("breakfast"),
      lunches: count("lunch"),
      suppers: count("supper"),
      snacks: count("snack"),
      amount: claim.total,
      // The rulebook this page worked the claim out under, so the sponsor can refuse a claim
      // made under rules it does not use.
      ruleVersion: claim.rule.version,
      ratesVersion: claim.rule.ratesVersion,
    };
  }

  // Sample data ---------------------------------------------------------------------------

  /**
   * Fill last month's weekdays, and this month's earlier weekdays, with sample meals, so a
   * visitor can see and file a claim without logging for weeks. In each month two lunches
   * are short a fruit, as happens. The page labels the result as sample data.
   */
  loadSampleMonth() {
    const today = this.now();
    const all = this.state.children.map((c) => c.id);
    const food = (name, component) => ({ name, component });
    const plates = {
      breakfast: [food("milk", "milk"), food("banana", "fruit"), food("oatmeal", "grain")],
      lunch: [
        food("milk", "milk"),
        food("chicken", "meat_alt"),
        food("brown rice", "grain"),
        food("green beans", "vegetable"),
        food("orange slices", "fruit"),
      ],
      snack: [food("whole grain crackers", "grain"), food("apple slices", "fruit")],
    };
    const ageGroups = Object.keys(this.countByAgeGroup(this.state.children, this.today()));
    this.state.meals = this.state.meals.filter((m) => !m.sample);
    // Every day of last month, then this month up to yesterday.
    const days = [];
    const lastOfLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
    for (let day = 1; day <= lastOfLastMonth.getDate(); day += 1) {
      days.push(new Date(lastOfLastMonth.getFullYear(), lastOfLastMonth.getMonth(), day));
    }
    for (let day = 1; day < today.getDate(); day += 1) {
      days.push(new Date(today.getFullYear(), today.getMonth(), day));
    }
    let weekday = 0;
    for (const date of days) {
      if (date.getDate() === 1) weekday = 0;
      if (date.getDay() === 0 || date.getDay() === 6) continue;
      weekday += 1;
      const iso = isoDate(date);
      if (this.mealsOn(iso).length) continue;
      for (const mealType of ["breakfast", "lunch", "snack"]) {
        // On the fourth and ninth weekday, lunch went out without the fruit.
        const short = mealType === "lunch" && (weekday === 4 || weekday === 9);
        const items = short ? plates.lunch.filter((i) => i.component !== "fruit") : plates[mealType];
        const verdict = checkMeal(RULES, { items, mealType, ageGroups });
        this.state.meals.push({
          id: `m${this.state.nextMealNumber}`,
          date: iso,
          mealType,
          items: items.map((i) => ({ ...i })),
          childIds: [...all],
          paidFor: verdict.reimbursable ? [...all] : [],
          onJuice: verdict.onJuice,
          reimbursable: verdict.reimbursable,
          missing: verdict.missing,
          smallestFix: verdict.smallestFix,
          loggedAt: new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).toISOString(),
          sample: true,
        });
        this.state.nextMealNumber += 1;
      }
    }
    this.save();
    return { ok: true, sampleMeals: this.state.meals.filter((m) => m.sample).length };
  }

  hasSampleMeals() {
    return this.state.meals.some((m) => m.sample);
  }

  /** Erase everything this page saved in this browser and start again. */
  reset() {
    const version = this.state.version;
    this.state = this.fresh();
    this.state.version = version;
    this.save();
    return { ok: true };
  }
}

function browserStorage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The one page object that view.js, site.js and site-actions.js share. */
export class App {
  static page = new TallyPage({ storage: browserStorage() });

  /** Shows the consent card for an action that contacts a site. site.js sets it once the runtime is up. */
  static askVisitor = null;
}
