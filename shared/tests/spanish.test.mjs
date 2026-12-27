// Tests for the demo script's Spanish.
// Run from the project folder with: node --test "shared/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DemoModel } from "../demo_model.mjs";
import { foodsIn } from "../foods.mjs";
import { checkMeal } from "../rules.mjs";
import { Spanish } from "../spanish.mjs";

const RULES = JSON.parse(readFileSync(new URL("../cacfp_rules.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("../spanish.mjs", import.meta.url), "utf8");
const plate = (text) => DemoModel.foods(Spanish.toEnglish(text)).map((food) => `${food.name}:${food.component}`);

test("Every food with a Spanish name is on the food list, so the rules know it", () => {
  const block = source.slice(source.indexOf("const FOODS = {"), source.indexOf("/** The other words"));
  const names = [...block.matchAll(/^ {2}(?:"([^"]+)"|(\w+)): "/gm)].map((found) => found[1] ?? found[2]);
  assert.ok(names.length > 100, `${names.length} foods`);
  assert.deepEqual(names.filter((name) => name !== "sandwich" && !foodsIn(name)), []);
});

test("One food is read under the names different countries use", () => {
  for (const beans of ["ejotes", "judías verdes", "vainitas", "chauchas", "habichuelas tiernas"]) {
    assert.deepEqual(plate(`almuerzo de pollo y ${beans}`), ["chicken:meat_alt", "green beans:vegetable"], beans);
  }
  assert.deepEqual(plate("leche con chocolate, puré de manzana y galletas saladas"), ["chocolate milk:milk", "applesauce:fruit", "crackers:grain"]);
  assert.deepEqual(plate("arroz con pollo, platano macho y agua"), ["rice:grain", "chicken:meat_alt", "plantains:vegetable", "water:none"]);
  assert.deepEqual(DemoModel.foods("Lunch is arroz con pollo, milk and peas").map((food) => food.name), ["rice", "chicken", "milk", "peas"]);
});

test("A message counts as Spanish by its own words, and a short reply by the message before it", () => {
  for (const said of ["El almuerzo es leche y pollo", "leche, pollo, arroz", "¿Me lo pagan?", "Presente el reclamo del mes pasado"]) assert.equal(Spanish.is(said), true, said);
  for (const said of ["Lunch is milk and chicken", "Is arroz con pollo and milk paid for lunch?", "Add mango to that", "no", "Will kiwi be ok?"]) assert.equal(Spanish.is(said), false, said);
  for (const said of ["déjelo fuera", "una verdura", "almuerzo"]) assert.equal(Spanish.is(said, true), true, said);
  assert.equal(Spanish.is("leave it out", true), false);
});

test("Every sentence the rules can add to a verdict has its Spanish", () => {
  for (const check of RULES.label_checks) assert.ok(source.includes(JSON.stringify(check.description)), check.description);
  const food = (name, component) => ({ name, component });
  const flagsOf = (mealType, items, day) => checkMeal(RULES, { items, mealType, ageGroups: ["3-5"], day }).flags;
  const flags = [
    ...flagsOf("lunch", [food("milk"), food("chicken"), food("rice"), food("peas"), food("carrots")]),
    ...flagsOf("breakfast", [food("milk"), food("yogurt"), food("banana")]),
    ...flagsOf("breakfast", [food("milk"), food("yogurt"), food("banana")], { grainSwapUsed: true }),
    ...flagsOf("snack", [food("milk"), food("apple juice")]),
    ...flagsOf("snack", [food("apple juice"), food("carrot juice")]),
    ...flagsOf("lunch", [food("milk"), food("chicken"), food("rice"), food("peas"), food("apple juice")], { juiceAlreadyCounted: true }),
  ];
  assert.ok(flags.length >= 6, flags.join(" | "));
  for (const flag of flags) assert.ok(source.includes(JSON.stringify(flag)), flag);
});

test("The fix names the same foods in both languages", () => {
  const fix = (mealType, ...names) => {
    const verdict = checkMeal(RULES, { items: names.map((name) => ({ name })), mealType, ageGroups: ["3-5"] });
    return Spanish.fix({ ...verdict, mealType });
  };
  assert.equal(fix("lunch", "milk", "chicken", "brown rice", "green beans"), "Agregue rodajas de manzana y este almuerzo califica.");
  assert.equal(fix("lunch", "milk", "chicken", "brown rice"), "A este almuerzo le faltan 2 partes. Agregue rodajas de manzana y palitos de zanahoria, y califica.");
  assert.equal(fix("breakfast", "chocolate milk", "oatmeal", "banana"), "Sirva leche sin sabor en lugar de leche con chocolate y este desayuno califica.");
  assert.equal(fix("snack", "milk", "apple juice"), "Agregue palitos de zanahoria y esta merienda califica.");
});
