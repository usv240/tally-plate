// How this page writes money, days, counts and the parts of a meal.
export const money = (n) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
export const dayName = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "");
export const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const children = (n) => some(n, "child", "children");
export const mealsNamed = (n, mealType) => some(n, mealType, mealType === "lunch" ? "lunches" : `${mealType}s`);
export const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");

export const PART_NAMES = {
  milk: "milk",
  fruit: "fruit",
  vegetable: "vegetable",
  grain: "grain",
  meat_alt: "meat or meat alternate",
  juice: "100% juice",
  none: "does not count",
};
