// The rulebook in force, and the one USDA has proposed.
//
// On December 4, 2026 USDA proposed new meal patterns, with changes that would start in 2027,
// 2028 and 2029. Rules here are data, so a proposal is one more file (proposed_rules.json) and
// the same engine reads it. That lets a home see what its own menu would need, while USDA is
// still taking comments.
//
// Nothing decided under the proposal is ever used to log a meal or file a claim.
import { checkMenu } from "./menu.mjs";

export const IN_FORCE = "in_force";

/** The ids a caller may ask for: the rules in force first, then each step of the proposal. */
export const rulebookIds = (proposal) => [IN_FORCE, ...proposal.stages.map((stage) => stage.id)];

export const longDate = (iso) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/**
 * One rulebook the engine can judge under.
 *
 * :param rules: The rules in force (cacfp_rules.json).
 * :param proposal: The proposed changes (proposed_rules.json).
 * :param id: One of rulebookIds(). A step of the proposal includes the steps before it.
 * :return: The rulebook, with `status` "in_force" or "proposed".
 * :raises RangeError: When there is no such rulebook.
 */
export function rulebookFor(rules, proposal, id = IN_FORCE) {
  if (id === IN_FORCE) return { ...rules, id, status: IN_FORCE };
  const at = proposal.stages.findIndex((stage) => stage.id === id);
  if (at < 0) throw new RangeError(`Unknown rulebook "${id}". Use one of: ${rulebookIds(proposal).join(", ")}.`);
  const steps = proposal.stages.slice(0, at + 1);
  return {
    ...rules,
    ...Object.assign({}, ...steps.map((stage) => stage.sets)),
    id,
    status: proposal.status,
    version: `${proposal.version} proposal, as of ${steps.at(-1).from}`,
    effective: steps.at(-1).from,
    source: proposal.source,
    note: proposal.note,
    meals: Object.assign({}, rules.meals, ...steps.map((stage) => stage.meals ?? {})),
    daily_rules: [...rules.daily_rules, ...steps.flatMap((stage) => stage.adds_daily_rules ?? [])],
    label_checks: [...rules.label_checks, ...steps.flatMap((stage) => stage.adds_label_checks ?? [])],
  };
}

/** What a caller is told about the rulebook an answer came from. */
export const citation = ({ version, effective, source, status, note }) => ({
  version,
  effective,
  source,
  status,
  ...(status === IN_FORCE ? {} : { note }),
});

/**
 * One menu under the rules in force and under each step of the proposal.
 *
 * :param menu: {meals, children, tier}, as parseMenu() returns it.
 * :return: One entry per rulebook: {id, name, from, meals, days, summary, change, stopped}.
 *   `change` is what the menu would pay compared with today, and `stopped` lists the meals
 *   that are paid today and would not be, by their place in the menu.
 */
export function compareRulebooks(rules, proposal, rates, menu) {
  const read = (id) => checkMenu(rulebookFor(rules, proposal, id), rates, menu);
  const today = read(IN_FORCE);
  const cents = (dollars) => Math.round(dollars * 100);
  return rulebookIds(proposal).map((id) => {
    const result = id === IN_FORCE ? today : read(id);
    const stage = proposal.stages.find((s) => s.id === id);
    return {
      id,
      name: stage ? `From ${longDate(stage.from)}` : "Today",
      from: stage?.from ?? rules.effective,
      ...result,
      change: (cents(result.summary.wouldBePaid) - cents(today.summary.wouldBePaid)) / 100,
      stopped: result.meals.flatMap((meal, at) => (today.meals[at].reimbursable && !meal.reimbursable ? [at] : [])),
    };
  });
}

const money = (dollars) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(dollars);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One meal's fix, worded for several: "Add yogurt to each, and they qualify." */
const forEachMeal = (fix, count) => (count > 1 ? fix.replace(/ and this \w+ qualifies\.$/, " to each, and they qualify.") : fix);

/** Why the meals that would stop counting do, each reason once, with how many meals it covers. */
export function reasonsFor({ meals, stopped }) {
  const counts = new Map();
  for (const at of stopped) {
    const { mealType, smallestFix } = meals[at];
    const key = `${mealType}|${smallestFix}`;
    counts.set(key, { mealType, smallestFix, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).map((one) => ({ ...one, smallestFix: forEachMeal(one.smallestFix, one.count) }));
}

/**
 * A public comment for USDA's docket, begun from the visitor's own menu.
 *
 * It states what the check found and leaves the opinion blank, because that part is theirs to
 * write. They post it themselves on regulations.gov. Nothing here sends anything.
 *
 * :param comparison: What compareRulebooks() returned.
 */
export function commentDraft(proposal, comparison) {
  const [today, ...steps] = comparison;
  const { meals, children, tier, wouldBePaid } = today.summary;
  const lines = [
    `Docket ${proposal.docket}`,
    proposal.title,
    "",
    "I serve meals in the Child and Adult Care Food Program. I checked a menu against the proposed rule.",
    "",
    `The menu has ${plural(meals, "meal")} for ${plural(children, "child").replace("childs", "children")}, at ${tier === "tier_1" ? "tier I" : "tier II"} day care home rates. Under today's rules it pays ${money(wouldBePaid)}.`,
  ];
  let before = "";
  for (const step of steps) {
    const reasons = reasonsFor(step).map((r) => `- ${plural(r.count, r.mealType).replace("lunchs", "lunches")} would stop counting. The smallest fix: ${r.smallestFix}`);
    const said = `it would pay ${money(step.summary.wouldBePaid)}.${reasons.length ? `\n${reasons.join("\n")}` : ""}`;
    if (said !== before) lines.push("", `${step.name}, with the same food, ${said}`);
    before = said;
  }
  lines.push(
    "",
    "What I ask USDA to consider:",
    "[Write this part in your own words. What would this cost you, what would it improve, and what would help?]",
    "",
    "The check covers meal components. It does not cover portion sizes.",
  );
  return lines.join("\n");
}
