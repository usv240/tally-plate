// The foods this program knows, and the part of a meal each one is. The list follows the
// USDA's Crediting Handbook for the Child and Adult Care Food Program (FNS-425, revised March
// 2020), so what a food counts as is settled here, not by whoever typed it. A model that
// calls chicken a fruit is overruled by this list.
//
// A food that is not on the list keeps the part the caller gave it, and the answer names it,
// so a person can check. A dish is judged as the foods it is made of.

const list = (text) => text.split(",").map((name) => name.trim()).filter(Boolean);

/** Each part of a meal and the foods that count toward it. "none" counts toward no part. */
export const FOODS = {
  milk: list(`milk, whole milk, skim milk, nonfat milk, fat-free milk, low-fat milk, lowfat milk,
    reduced-fat milk, 1% milk, 2% milk, lactose-free milk, buttermilk, kefir, goat milk, goat's milk, soy milk,
    soymilk, oat milk, chocolate milk, strawberry milk, vanilla milk, flavored milk`),
  juice: list(`juice, 100% juice, fruit juice, apple juice, orange juice, grape juice, pineapple juice,
    grapefruit juice, pear juice, vegetable juice, tomato juice, carrot juice, apple cider, smoothie,
    smoothies, fruit smoothie`),
  fruit: list(`fruit, apple, apples, apple slices, applesauce, apricot, apricots, banana, bananas, berries,
    blackberries, blueberries, cantaloupe, cherries, clementine, clementines, coconut, cranberries, dates,
    dragon fruit, dried fruit, figs, fruit cocktail, fruit cup, fruit salad, grapefruit, grapes, guava,
    honeydew, kiwi, kiwis, mandarin oranges, mandarins, mango, mangoes, mangos, melon, mixed fruit,
    nectarine, nectarines, orange, oranges, orange slices, papaya, peach, peaches, pear, pears, pineapple,
    plum, plums, pomegranate, prunes, raisins, raspberries, star fruit, strawberries, tangerine,
    tangerines, watermelon`),
  vegetable: list(`vegetables, veggies, mixed vegetables, asparagus, avocado, bean sprouts, beets, bell pepper, bell peppers,
    bok choy, broccoli, brussels sprouts, butternut squash, cabbage, carrot, carrots, carrot sticks,
    cauliflower, cauliflower rice, celery, celery sticks, chard, cherry tomatoes, coleslaw, collard greens,
    collards, corn, corn on the cob, cucumber, cucumbers, eggplant, french fries, fries, garden salad,
    green beans, green pepper, green peas, green salad, greens, guacamole, hash browns, hominy, jicama, kale, lettuce,
    marinara, mashed potatoes, mushrooms, mustard greens, okra, onions, parsnips, peas, peas and carrots,
    peppers, plantain, plantains, potato, potato salad, potatoes, pumpkin, radishes, red pepper, romaine, salad, salsa,
    snap peas, snow peas, spaghetti sauce, spinach, squash, string beans, succotash, sugar snap peas, sweet corn, sweet potato, sweet potatoes,
    sweet potato fries, tater tots, tomato, tomatoes, tomato sauce, turnip, turnip greens, turnips,
    wax beans, yams, zucchini, zucchini noodles`),
  grain: list(`animal crackers, bagel, bagel chips, bagels, banana bread, barley, biscuit, biscuits, bread, breadsticks,
    brown rice, buckwheat, bulgur, bun, buns, cereal, corn chips, corn muffin, corn muffins, corn tortilla,
    corn tortillas, cornbread, couscous, cracker, crackers, cream of wheat, crepes, croissant, croissants,
    croutons, dumplings, english muffin, english muffins, farina, flatbread, french toast, graham crackers,
    granola, grits, kasha, macaroni, macaroni salad, millet, muffin, muffins, naan, noodles, oatmeal, oats,
    orzo, pancake, pancakes, pasta, pasta salad, penne, pita, pita chips, pizza crust, polenta, popcorn, pretzel,
    pretzels, pumpkin bread, quinoa, rice, rice cake, rice cakes, roll, rolls, saltines, spaghetti, stuffing,
    taco shell, taco shells, toast, tortilla, tortilla chips, tortillas, waffle, waffles, wheat berries,
    whole grain bread, whole grain crackers, whole grain pasta, whole wheat bread, whole wheat crackers,
    whole wheat pasta, whole wheat toast, whole wheat tortilla, wild rice, ziti, zucchini bread,
    cheerios, corn flakes, cornflakes, rice krispies, rice crispies, crispix, raisin bran, bran flakes, oat o's, chex, kix,
    dinner roll, dinner rolls, whole wheat roll, whole wheat dinner roll`),
  meat_alt: list(`almond butter, almonds, beef, beef patty, canadian bacon, cashew butter, cashews, catfish, cheddar, cheese,
    cheese stick, cheese sticks, chicken, chicken nuggets, chicken patty, chicken salad, chicken strips,
    chicken tenders, cod, cottage cheese, crab, deli ham, deli turkey, egg, egg salad, eggs, fish, fish sticks,
    greek yogurt, ground beef, ground turkey, ham, hot dog, hot dogs, lamb, meat, meatball, meatballs, meatloaf, mozzarella,
    nut butter, nuts, omelet, omelette, peanut butter, peanuts, pollock, pork, pumpkin seeds, queso fresco,
    ricotta, roast beef, salmon, sardines, sausage, scrambled eggs, shrimp, soy nut butter, soy yogurt,
    steak, string cheese, sunflower butter, sunflower seed butter, sunflower seeds, tahini, tempeh,
    tilapia, tofu, tuna, tuna salad, turkey, turkey breast, walnuts, yogurt`),
  none: list(`almond milk, apple butter, apple pie, bacon, banana chips, barbecue sauce, bbq sauce, bread pudding,
    breakfast bar, breakfast bars, broth, brownie, brownies, butter, cake, candy, cashew milk, catsup,
    cereal bar, cereal bars, cheese puffs, chips, chocolate, cinnamon roll, cinnamon rolls, coconut milk,
    coffee, coffee cake, condensed milk, cookie, cookies, cranberry juice cocktail, cream, cream cheese,
    cupcake, cupcakes, custard, danish, donut, donuts, doughnut, doughnuts, dressing, drinkable yogurt, egg whites, evaporated milk,
    fig bars, frozen yogurt, fruit leather, fruit punch, fruit roll-ups, fruit snacks, gelatin, granola bar,
    granola bars, gravy, gummies, gummy bears, gummy candy, gummy worms, half and half, honey, hot sauce, ice cream, ice cream sandwich, jam, jell-o, jello, jelly,
    juice drink, ketchup, lemonade, maple syrup, margarine, marshmallows, mayo, mayonnaise, mustard, pie,
    popsicle, popsicles, pop tarts, potato chips, preserves, pudding, ranch, ranch dressing, rice milk,
    rice pudding, salad dressing, salt, sherbet, soda, sour cream, soy sauce, sports drink, sugar,
    sweet roll, sweet rolls, syrup, tapioca, tea, toaster pastries, toaster pastry, vanilla wafers,
    vegetable chips, veggie chips, veggie sticks, veggie straws, water, whipped cream`),
};

// Cooked dry beans, peas and lentils count as a meat alternate or as a vegetable, but not as
// both in the same dish (7 CFR 226.20(a)(2)(ii)). The first part named is the usual one.
const LEGUMES = list(`baked beans, bean, beans, black beans, black-eyed peas, chickpeas, edamame, falafel, garbanzo beans,
  hummus, kidney beans, lentils, lima beans, navy beans, pinto beans, refried beans, soy beans, soybeans, split peas,
  white beans`);

/** Dishes, and the foods each one is judged as. */
const DISHES = {
  "ants on a log": ["celery", "peanut butter", "raisins"],
  "arroz con frijoles": ["rice", "beans"],
  "arroz con pollo": ["rice", "chicken"],
  "beans and rice": ["beans", "rice"],
  "cheese and crackers": ["cheese", "crackers"],
  "cheese toast": ["toast", "cheese"],
  "chips and salsa": ["tortilla chips", "salsa"],
  "corn dog": ["hot dog", "cornbread"],
  "corn dogs": ["hot dog", "cornbread"],
  "crackers and cheese": ["crackers", "cheese"],
  "grilled cheese": ["bread", "cheese"],
  "gallo pinto": ["rice", "beans"],
  "mac & cheese": ["macaroni", "cheese"],
  "mac and cheese": ["macaroni", "cheese"],
  "mac n cheese": ["macaroni", "cheese"],
  "macaroni & cheese": ["macaroni", "cheese"],
  "macaroni and cheese": ["macaroni", "cheese"],
  "pb and j": ["peanut butter", "bread"],
  "pb&j": ["peanut butter", "bread"],
  "peanut butter and jelly": ["peanut butter", "bread"],
  "peanut butter crackers": ["crackers", "peanut butter"],
  "rice and beans": ["rice", "beans"],
  "spaghetti and meatballs": ["spaghetti", "meatballs", "spaghetti sauce"],
  "spaghetti with meat sauce": ["spaghetti", "ground beef", "spaghetti sauce"],
  burger: ["bun", "beef patty"],
  burgers: ["bun", "beef patty"],
  burrito: ["tortilla", "beans"],
  burritos: ["tortilla", "beans"],
  cheeseburger: ["bun", "beef patty", "cheese"],
  cheeseburgers: ["bun", "beef patty", "cheese"],
  hamburger: ["bun", "beef patty"],
  hamburgers: ["bun", "beef patty"],
  lasagna: ["pasta", "cheese"],
  nachos: ["tortilla chips", "cheese"],
  pizza: ["pizza crust", "cheese"],
  quesadilla: ["tortilla", "cheese"],
  quesadillas: ["tortilla", "cheese"],
  ravioli: ["pasta", "cheese"],
  taco: ["taco shell", "ground beef"],
  tacos: ["taco shell", "ground beef"],
};

// What holds a filling: "turkey sandwich" is turkey and bread.
export const HOLDERS = new Map(Object.entries({
  sandwich: "bread", sandwiches: "bread", sub: "bread", wrap: "tortilla", wraps: "tortilla",
  burger: "bun", burgers: "bun", burrito: "tortilla", burritos: "tortilla", quesadilla: "tortilla",
  quesadillas: "tortilla", taco: "taco shell", tacos: "taco shell",
}));

// The last words that settle a food whatever comes before them: "strawberry yogurt" is
// yogurt, "banana bread" is bread and "barbecue chips" are chips.
const HEADS = new Set(list(`apples, bagel, bagels, beef, berries, biscuits, bread, bun, buns, cake, candy, cereal,
  cheese, chicken, chips, cookies, crackers, eggs, fish, grapes, greens, ham, ice cream, jam, jelly, juice,
  lettuce, melon, muffin, muffins, mushrooms, noodles, oatmeal, pancakes, pasta, peppers, pie, pizza, pork,
  potatoes, pretzels, pudding, rice, roll, rolls, salmon, squash, syrup, toast, tomatoes, tortilla,
  tortillas, tuna, turkey, vegetables, veggies, waffles, yogurt`));

// Words that say how a food was made or how much there is, not what it is.
export const HOW = new Set(list(`a, an, the, some, of, cup, cups, glass, bowl, side, serving, slice, slices, piece, pieces, fresh, frozen, canned, dried, raw, cooked, baked, boiled, hard, soft,
  grilled, roasted, roast, steamed, sauteed, shredded, sliced, diced, chopped, cubed, cut, ground, lean, plain,
  unsweetened, sweetened, warm, hot, cold, small, large, mini, baby, organic, homemade, leftover, ripe, peeled,
  seedless, boneless, skinless, breaded, scrambled, mashed, pulled, crispy, buttered, whole, green, red, yellow, white,
  1%, 2%, low-fat, lowfat, fat-free, nonfat, skim, reduced-fat, unflavored, seasonal`));
export const CUTS = new Set(list(`slices, slice, pieces, chunks, cubes, wedges, halves, bites, rounds, strips, florets,
  breast, breasts, thigh, thighs, leg, legs, drumstick, drumsticks, patty, patties, fillet, fillets, spears,
  half, quarters, kernels, leaves, balls, tidbits, coins, sticks, stick`));

// A name with one of these is not the food its last word says it is.
export const NOT_REALLY = /\b(no|not|without|vegan|imitation|plant-based|dairy-free|meatless|pretend|flavored|pot pie|shepherd's|crab cake|fish cake|jelly beans?|(coconut|almond|oat|cashew) yogurt)\b/;

const known = new Map();
for (const [component, names] of Object.entries(FOODS)) for (const name of names) known.set(name, [component]);
for (const name of LEGUMES) known.set(name, ["meat_alt", "vegetable"]);
const dishes = new Map(Object.entries(DISHES));

// Menus print a serving beside the food ("diced peaches \u00bd c.", "dinner roll 1 ea.") and shorten
// words ("WW", "WG", "veg"). Both are read as the food.
const MEASURE = /\s*[\d\u00bd\u00bc\u00be\u2153\u2154\u215b]+(?:[./\u2044]\d+)?\s*(?:c|cups?|oz|ounces?|ea|each|sl|pkts?|tbsp|tsp|pcs?)\.?(?=\s|$)/g;
const SHORT = [[/\bww\b/g, "whole wheat"], [/\bwgr?\b/g, "whole grain"], [/\bchz\b/g, "cheese"], [/\bbrd\b/g, "bread"], [/\bveg\b\.?/g, "vegetables"], [/\buf\b/g, "unflavored"]];
const unshorten = (text) => SHORT.reduce((said, [from, to]) => said.replace(from, to), text);

/** A name in lower case, without a note in brackets, a count or a measure. */
const tidy = (name) => unshorten(String(name ?? "")
  .toLowerCase()
  .replaceAll("\u2019", "'")
  .replace(/\([^)]*\)/g, " ")
  .replace(MEASURE, " "))
  .replace(/\bw\//g, "with ")
  .replace(/[^a-z0-9%&' -]+/g, " ")
  .replace(/^\s*\d+(?:[./ ]\d+)*(?!%)\b/, " ")
  .replace(/\s+/g, " ")
  .trim();

/** The ways to read a name, most exact first: as typed, without how it was made, without its cut. */
function readings(said) {
  const out = [said];
  let words = said.split(" ");
  while (words.length > 1 && HOW.has(words[0])) out.push((words = words.slice(1)).join(" "));
  while (words.length > 1 && CUTS.has(words.at(-1))) out.push((words = words.slice(0, -1)).join(" "));
  return out;
}

const food = (name) => ({ name, components: known.get(name) });
const entry = (name) => (known.has(name) ? [food(name)] : dishes.has(name) ? dishes.get(name).map(food) : null);

/**
 * The foods a name stands for: itself, or what a dish is made of.
 *
 * :param name: A food or a dish in plain words, such as "turkey sandwich".
 * :return: [{name, components}], or null when the name is not on the list.
 */
export function foodsIn(name) {
  // "Graham crackers / teddy grahams" or "1% or fat-free milk": either one is served, so the name
  // counts as the first when every choice reads as one food of the same part. A choice of a
  // single word, such as "1%", is read with the last word of the choice after it.
  const choices = String(name ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\bw\//gi, "with ")
    .replace(/(\d)\s*\/\s*(\d)/g, "$1⁄$2")
    .split(/\s*\/\s*|\s+or\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
  if (choices.length > 1) {
    const tail = choices.at(-1).split(/\s+/).at(-1);
    const each = choices.map((c) => foodsIn(c) ?? (/\s/.test(c) ? null : foodsIn(`${c} ${tail}`)));
    const part = each[0]?.length === 1 ? each[0][0].components[0] : null;
    return part && each.every((f) => f?.length === 1 && f[0].components[0] === part) ? each[0] : null;
  }
  const said = tidy(name);
  if (!said || said.length > 120) return null;
  const read = readings(said);
  for (const reading of read) {
    const hit = entry(reading);
    if (hit) return hit;
  }
  const words = read.at(-1).split(" ");

  // "Ham and cheese sandwich" is ham, cheese and bread.
  const holder = HOLDERS.get(words.at(-1));
  if (holder && words.length > 1) {
    const filling = foodsIn(words.slice(0, -1).join(" "));
    return filling && [...filling.filter((f) => f.name !== holder), food(holder)];
  }
  // "Oatmeal with blueberries" is both foods, when both are known.
  const pieces = words.join(" ").split(/ (?:and|with|on|&) /);
  if (pieces.length > 1) {
    const each = pieces.map(foodsIn);
    return each.every(Boolean) ? each.flat() : null;
  }
  // "Strawberry yogurt" is yogurt.
  if (NOT_REALLY.test(said)) return null;
  for (const take of [2, 1]) {
    const head = words.slice(-take).join(" ");
    if (words.length > take && HEADS.has(head)) return entry(head);
  }
  return null;
}

/** The part of a meal a plain food counts toward, or null for a dish or a food not listed. */
export function componentFor(name) {
  const foods = foodsIn(name);
  return foods?.length === 1 ? foods[0].components[0] : null;
}

/**
 * The other part of a meal a food may count toward, or null. Beans, peas and lentils are the
 * case: a meat alternate or a vegetable, whichever the plate needs.
 */
export function otherPart({ name, component }) {
  const listed = foodsIn(name);
  if (listed?.length !== 1 || !listed[0].components.includes(component)) return null;
  return listed[0].components.find((c) => c !== component) ?? null;
}

/** Every listed food and dish, longest name first, to look for in a sentence. */
export const FOOD_LIST = [
  ...[...known].map(([name, components]) => ({ name, foods: [{ name, component: components[0] }] })),
  ...Object.entries(DISHES).map(([name, parts]) => ({ name, foods: parts.map((part) => ({ name: part, component: known.get(part)[0] })) })),
].sort((a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name));

const PART_WORDS = {
  milk: "milk", juice: "juice", fruit: "a fruit", vegetable: "a vegetable", grain: "a grain",
  meat_alt: "a meat or meat alternate", none: "no part of the meal",
};
const join = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);

/** A caller's food name, safe to repeat in a sentence: plain characters, and not long. */
export const shownName = (name) => String(name).replace(/[^\p{L}\p{N} .,'&%()/-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);

/**
 * Settle which part of the meal each food is, before any rule looks at the plate.
 *
 * :param items: [{name, component}] as a caller gave them. The caller is often a model. A
 *   listed food may come without its component.
 * :return: {foods, notes}. foods are what the rules judge: {name, component}, with "of" when
 *   the food came out of a dish. notes say, in plain words, each thing that was changed or
 *   that a person should check.
 */
export function settleFoods(items) {
  const foods = [];
  const notes = [];
  for (const item of items) {
    const listed = foodsIn(item.name);
    if (!listed) {
      foods.push(item);
      if (item.component !== "none") {
        notes.push(`"${shownName(item.name)}" is not on the food list, so it was judged as ${PART_WORDS[item.component]}, as entered. Check that before you serve.`);
      }
      continue;
    }
    if (listed.length > 1) {
      for (const food of listed) foods.push({ name: food.name, component: food.components[0], of: item.name });
      notes.push(`"${shownName(item.name)}" was judged as ${join(listed.map((f) => f.name))}.`);
      continue;
    }
    const [{ components }] = listed;
    if (components.includes(item.component)) {
      foods.push(item);
      continue;
    }
    foods.push({ ...item, component: components[0] });
    if (item.component === undefined) continue;
    notes.push(`"${shownName(item.name)}" was entered as ${PART_WORDS[item.component]}. The food list has it as ${PART_WORDS[components[0]]}, so it was judged as that.`);
  }
  return { foods, notes: [...new Set(notes)] };
}

// Whole grain-rich foods that say so in their names. At least one grain a day must be one.
const WHOLE_GRAINS = new Set(list(`brown rice, buckwheat, bulgur, kasha, millet, oatmeal, oats, popcorn, quinoa,
  wheat berries, wild rice`));

/** Whether a food's name shows it is whole grain-rich. "Bread" alone does not. */
export function isWholeGrain(name) {
  const said = tidy(name);
  if (/\bwhole[- ]?(grain|wheat)\b/.test(said)) return true;
  return [...WHOLE_GRAINS].some((grain) => said === grain || said.endsWith(` ${grain}`));
}

/** Flavored milk counts only for children of 6 and over (7 CFR 226.20(a)(1)). */
export const isFlavoredMilk = (name) => /\b(chocolate|strawberry|vanilla|flavored|flavoured)\b.*\bmilk\b/.test(tidy(name));

/** Vegetable juice stands in for the vegetable, and fruit juice for the fruit. */
export const isVegetableJuice = (name) => /\b(vegetable|tomato|carrot)\b.*\bjuice\b/.test(tidy(name));

const KINDS = [
  ["sweet potato", /sweet potato|\byams?\b/], ["potato", /potato|\bfries\b|tater tots|hash browns/], ["carrot", /carrot/],
  ["pea", /\bpeas\b/], ["corn", /\bcorn\b|hominy/], ["tomato", /tomato|salsa|marinara|spaghetti sauce/], ["pepper", /pepper/],
  ["squash", /squash|zucchini|pumpkin/], ["green bean", /green beans|wax beans/], ["leafy salad", /salad|lettuce|romaine/],
  ["cabbage", /cabbage|coleslaw/], ["celery", /celery/], ["cucumber", /cucumber/], ["turnip", /turnip/],
];

/** The kind of vegetable, so "carrots" and "carrot sticks" are one kind and not two. */
export function vegetableKind(name) {
  const said = tidy(name);
  return KINDS.find(([, pattern]) => pattern.test(said))?.[0] ?? said;
}
