// What a month of one meal pays, from the published rates.
import { RATES } from "./shared/rulebook.mjs";

/**
 * What a home is paid for one meal over a month, worked out in whole cents.
 *
 * :return: {meals, rate, amount}, or null when a number is out of range.
 */
export function monthPay({ children, meal, days, tier }) {
  const inRange = (n, most) => Number.isInteger(n) && n >= 1 && n <= most;
  if (!inRange(children, 60) || !inRange(days, 31)) return null;
  const rate = RATES.day_care_home[tier][meal];
  return { meals: children * days, rate, amount: (Math.round(rate * 100) * children * days) / 100 };
}
