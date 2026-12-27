// Claim arithmetic and the daily maximum. It is money, so it runs as code and is tested.
//
// A home may claim at most two meals and one snack, or one meal and two snacks, per child per
// day. When more was served, the program pays for the best allowed combination, so that is what
// gets claimed.
//
// Ported from Tally's Python engine (tally/engine/claim.py). Amounts are added in whole cents, so
// a month's total never picks up a floating point error.

const MEALS = ["breakfast", "lunch", "supper"];
const CLAIM_COUNTS = ["breakfasts", "lunches", "suppers", "snacks"];
const MEAL_ORDER = ["breakfast", "lunch", "supper", "snack"];
const TIERS = ["tier_1", "tier_2"];

function cents(rates, mealType, tier) {
  const table = rates.day_care_home[tier];
  if (!table) throw new RangeError(`Unknown tier "${tier}". Use one of: ${TIERS.join(", ")}.`);
  if (!(mealType in table)) {
    throw new RangeError(`Unknown meal "${mealType}". Use one of: ${MEAL_ORDER.join(", ")}.`);
  }
  return Math.round(table[mealType] * 100);
}

const dollars = (c) => c / 100;

/** What one meal of this type pays, in dollars. */
export function rateFor(rates, mealType, tier) {
  return dollars(cents(rates, mealType, tier));
}

/**
 * The most valuable allowed combination from what one child was served and could be paid for.
 *
 * @param {object} rates       rates.json, parsed
 * @param {string[]} served    reimbursable meals this child had today, e.g. ["breakfast","lunch","snack"]
 * @param {string} tier        "tier_1" or "tier_2"
 * @returns {{claimed: string[], dropped: string[], amount: number}}
 */
export function claimDay(rates, served, tier) {
  // Stable sort, highest rate first, so equal-rate meals keep the order they were served in.
  const meals = served.filter((m) => MEALS.includes(m)).sort((a, b) => cents(rates, b, tier) - cents(rates, a, tier));
  const snacks = served.filter((m) => m === "snack");
  let best = null;
  for (const [nMeals, nSnacks] of [
    [2, 1],
    [1, 2],
  ]) {
    const take = [...meals.slice(0, nMeals), ...snacks.slice(0, nSnacks)];
    const total = take.reduce((sum, m) => sum + cents(rates, m, tier), 0);
    if (best === null || total > best.total) {
      const left = [...take];
      const dropped = [];
      for (const m of served) {
        const at = left.indexOf(m);
        if (at >= 0) left.splice(at, 1);
        else dropped.push(m);
      }
      best = { claimed: take, dropped, total };
    }
  }
  return { claimed: best.claimed, dropped: best.dropped, amount: dollars(best.total) };
}

/**
 * The meals of one day that lose their juice. Juice counts at one meal a day for the whole home,
 * and when more meals lean on it, the cheapest of them are the ones not paid (USDA memo CACFP
 * 09-2017, question 10). A meal that has juice only as an extra does not lean on it.
 *
 * @param {object} rates
 * @param {{mealType: string, onJuice?: boolean}[]} meals   what the home served that day
 * @param {string} tier
 * @returns {Set<object>} the meals that do not count
 */
export function juiceLosers(rates, meals, tier) {
  const leaning = meals.filter((m) => m.onJuice);
  const worth = (m) => cents(rates, m.mealType, tier);
  const keeps = leaning.reduce((best, m) => (best && worth(best) >= worth(m) ? best : m), null);
  return new Set(leaning.filter((m) => m !== keeps));
}

/**
 * The first number that differs between a claim as it was asked for, which a model wrote, and
 * the claim the provider's own page sealed beside it, which no model could touch.
 *
 * @param {object} request   month, tier, the four counts and expectedAmount
 * @param {object} sealed    month, tier, the four counts and amount
 * @returns {{field: string, asked: any, kept: any} | null} null when they agree
 */
export function claimDifference(request, sealed) {
  const toCents = (n) => (typeof n === "number" ? Math.round(n * 100) : n);
  for (const field of ["month", "tier", ...CLAIM_COUNTS]) {
    if (request[field] !== sealed[field]) return { field, asked: request[field], kept: sealed[field] };
  }
  if (toCents(request.expectedAmount) !== toCents(sealed.amount)) {
    return { field: "total", asked: request.expectedAmount, kept: sealed.amount };
  }
  return null;
}

/** What the sponsor says about such a difference. The provider's page shows the same words. */
export function differenceReason({ field, asked, kept }) {
  const show = (value) => (field === "total" && typeof value === "number" ? `$${value.toFixed(2)}` : String(value).slice(0, 20));
  return `The request does not match the claim your page sent privately: ${field} is ${show(asked)} in the request and ${show(kept)} in your page's claim. Nothing was sent. Ask to file again.`;
}

/**
 * A month's claim: one line per meal type, and the total.
 *
 * @param {object} rates
 * @param {{claimed: string[]}[]} dayClaims   one entry per child per day, from claimDay
 * @param {string} tier
 * @returns {{lines: {mealType: string, count: number, rate: number, amount: number}[], total: number}}
 */
export function monthLines(rates, dayClaims, tier) {
  const counts = {};
  for (const claim of dayClaims) {
    for (const m of claim.claimed) counts[m] = (counts[m] || 0) + 1;
  }
  const lines = [];
  let total = 0;
  for (const mealType of MEAL_ORDER) {
    const count = counts[mealType] || 0;
    if (!count) continue;
    const each = cents(rates, mealType, tier);
    total += each * count;
    lines.push({ mealType, count, rate: dollars(each), amount: dollars(each * count) });
  }
  return { lines, total: dollars(total) };
}

/**
 * What meals that failed the log would have paid.
 *
 * @param {object} rates
 * @param {[string, number][]} missed   pairs of meal type and how many
 * @param {string} tier
 */
export function lostValue(rates, missed, tier) {
  return dollars(missed.reduce((sum, [mealType, n]) => sum + cents(rates, mealType, tier) * n, 0));
}
