// Spanish for the demo script, so a provider can try the page in the language they work in.
//
// The script reads English words. A message in Spanish is put into them first, food by food, and
// its answers are written here. The tools, the rules and the amounts are the same ones: only the
// words change. An AI model needs none of this, because it reads and writes Spanish itself.

/** What the food list calls a food, and its names in Spanish. Countries differ, so a food can have several. */
const FOODS = {
  "whole milk": "leche entera",
  "skim milk": "leche descremada, leche desnatada",
  "low-fat milk": "leche baja en grasa",
  "chocolate milk": "leche con chocolate, leche de chocolate, chocolate con leche",
  "strawberry milk": "leche de fresa, leche con fresa",
  "almond milk": "leche de almendras, leche de almendra",
  "coconut milk": "leche de coco",
  "soy milk": "leche de soya, leche de soja",
  "oat milk": "leche de avena",
  milk: "leche",
  "apple juice": "jugo de manzana, zumo de manzana",
  "orange juice": "jugo de naranja, zumo de naranja",
  "grape juice": "jugo de uva, zumo de uva",
  "pineapple juice": "jugo de piña",
  "fruit juice": "jugo de frutas, jugo de fruta",
  juice: "jugo, zumo",
  "apple slices": "rodajas de manzana, rebanadas de manzana, trozos de manzana",
  "orange slices": "rodajas de naranja, rebanadas de naranja, gajos de naranja",
  applesauce: "puré de manzana",
  "fruit salad": "ensalada de frutas",
  apple: "manzana",
  apples: "manzanas",
  orange: "naranja",
  oranges: "naranjas",
  mandarins: "mandarinas, mandarina",
  banana: "plátano, banana, banano, guineo",
  bananas: "plátanos, bananas, bananos, guineos",
  strawberries: "fresas, fresa, frutillas",
  grapes: "uvas, uva",
  pear: "pera",
  pears: "peras",
  peaches: "duraznos, durazno, melocotones, melocotón",
  watermelon: "sandía",
  melon: "melón",
  pineapple: "piña",
  mango: "mango",
  mangos: "mangos",
  papaya: "papaya",
  guava: "guayaba",
  kiwi: "kiwi",
  blueberries: "arándanos",
  cherries: "cerezas",
  plums: "ciruelas",
  raisins: "pasas",
  "green beans": "ejotes, judías verdes, habichuelas verdes, habichuelas tiernas, vainitas, chauchas",
  "carrot sticks": "palitos de zanahoria",
  carrots: "zanahorias, zanahoria",
  broccoli: "brócoli, brécol",
  corn: "maíz, elote, elotes, choclo",
  peas: "chícharos, guisantes, arvejas",
  "mashed potatoes": "puré de papas, puré de papa, puré de patatas",
  "french fries": "papas fritas, patatas fritas",
  potatoes: "papas, papa, patatas",
  "sweet potato": "camote, batata, boniato",
  lettuce: "lechuga",
  tomatoes: "tomates, tomate, jitomates, jitomate",
  cucumbers: "pepinos, pepino",
  zucchini: "calabacitas, calabacita, calabacín",
  squash: "calabaza",
  spinach: "espinacas, espinaca",
  "green salad": "ensalada verde",
  salad: "ensalada",
  avocado: "aguacate, palta",
  cabbage: "repollo",
  cauliflower: "coliflor",
  plantains: "plátanos maduros, plátano maduro, plátano macho, tostones",
  beets: "remolacha, betabel",
  celery: "apio",
  jicama: "jícama",
  "mixed vegetables": "verduras mixtas, verduras mezcladas, vegetales mixtos",
  vegetables: "verduras, vegetales",
  "brown rice": "arroz integral",
  rice: "arroz",
  "whole wheat toast": "pan integral tostado",
  "whole wheat bread": "pan integral, pan de trigo integral",
  toast: "pan tostado",
  cornbread: "pan de maíz",
  bread: "pan",
  "corn tortillas": "tortillas de maíz, tortilla de maíz",
  "whole wheat tortilla": "tortilla integral, tortillas integrales",
  oatmeal: "avena",
  "whole wheat pasta": "pasta integral",
  macaroni: "macarrones, coditos",
  noodles: "fideos",
  spaghetti: "espagueti, espaguetis",
  "whole grain crackers": "galletas saladas integrales, galletas integrales",
  "animal crackers": "galletas de animalitos",
  crackers: "galletas saladas",
  pancakes: "panqueques, hotcakes",
  popcorn: "palomitas",
  "chicken nuggets": "nuggets de pollo",
  chicken: "pollo",
  turkey: "pavo",
  "ground beef": "carne molida, carne picada",
  beef: "carne de res, res, bistec",
  pork: "carne de cerdo, cerdo, puerco",
  meat: "carne",
  ham: "jamón",
  "fish sticks": "palitos de pescado",
  fish: "pescado",
  tuna: "atún",
  salmon: "salmón",
  shrimp: "camarones",
  "scrambled eggs": "huevos revueltos",
  eggs: "huevos, blanquillos",
  egg: "huevo",
  "cream cheese": "queso crema",
  cheese: "queso",
  yogurt: "yogur, yogures",
  "black beans": "frijoles negros, porotos negros, habichuelas negras",
  "refried beans": "frijoles refritos",
  beans: "frijoles, porotos, alubias, habichuelas",
  lentils: "lentejas",
  chickpeas: "garbanzos",
  "peanut butter": "mantequilla de maní, mantequilla de cacahuate, crema de cacahuate, crema de maní",
  meatballs: "albóndigas",
  "hot dogs": "salchichas",
  sausage: "salchicha",
  nuts: "nueces",
  water: "agua",
  candy: "dulces, caramelos, golosinas",
  gummies: "gomitas",
  chips: "papitas",
  butter: "mantequilla",
  jelly: "mermelada",
  honey: "miel",
  gelatin: "gelatina",
  "ice cream": "helado, nieve",
  soda: "refresco, gaseosa",
  cake: "pastel, bizcocho",
  sandwich: "sándwich, emparedado",
};

/** The other words a provider uses here, under the English words the script looks for. */
const WORDS = {
  "will it be paid": "me lo van a pagar, me lo pagan, me lo pagarán, me lo pagarían, lo van a pagar, lo pagan, lo pagarán, se paga, se pagaría",
  "how much does it pay": "cuánto paga, cuánto pagan, cuánto me pagan, cuánto me van a pagar",
  "what is missing": "qué le falta, qué falta, qué me falta",
  "what should i add": "qué debo agregar, qué puedo agregar, qué le agrego, qué agrego, qué debo añadir, qué le añado, qué le pongo, qué más le pongo",
  "is it okay": "está bien así, así está bien",
  "would pay for": "pagaría, pagaría por",
  "will be paid": "van a pagar, va a pagar, pagan, pagarán, pagará, califica, calificaría, cuenta, cuentan",
  add: "agregue, agrega, agregar, agréguele, agrégale, añada, añade, añadir, ponga, pon, póngale, ponle",
  "log it": "registre, registra, registrar, regístrelo, regístralo, regístrela, regístrala, anote, anota, anótelo, anótalo, guarde, guarda, guárdelo, guárdalo",
  "instead of": "en vez de, en lugar de",
  swap: "cambie, cambia, reemplace, reemplaza, sustituya",
  "leave it out": "déjelo fuera, déjalo fuera, déjela fuera, déjala fuera, quítelo, quítalo, omítalo",
  "as the fruit": "como la fruta, como fruta",
  "as the vegetable": "como la verdura, como verdura",
  breakfast: "desayuno",
  lunch: "almuerzo, lonche",
  supper: "cena",
  snack: "merienda, refrigerio, colación",
  "this month": "este mes",
  "last month": "el mes pasado, mes pasado, del mes pasado, último mes",
  "did i lose": "he perdido, perdí, perdido",
  file: "presente, presenta, presentar, envíe, envía, enviar, mande, manda, mandar",
  claim: "reclamo, reclamación, reembolso",
  sponsor: "patrocinador, patrocinadora",
  sponsors: "patrocinadores, patrocinadoras",
  ask: "pregunte, pregunta, pregúntele, pregúntale, consulte, consulta",
  rulebook: "reglamento, libro de reglas",
  "which milk": "qué leche, cuál leche, qué tipo de leche",
  "proposed rule": "regla propuesta, reglas propuestas, propuesta",
  rules: "reglas, regla",
  "would change": "cambiaría, cambiarían, cambia la, cambiará",
  argue: "argumente, argumenta, discuta, discute, debata, debate",
  "both sides": "los dos lados, ambos lados, las dos partes",
  "public index": "índice público, índice",
  "which child": "qué niño, cuál niño, qué niña, cuál de los niños, quién",
  allergic: "alérgico, alérgica, alergia, alergias",
  names: "nombre, nombres, se llama, se llaman",
  born: "nació, nacieron, cumpleaños",
  "how much": "cuánto, cuánta",
  "how many": "cuántos, cuántas",
  fruit: "fruta, frutas",
  vegetable: "verdura, vegetal",
  grain: "grano, granos",
  "meat alternate": "alternativa de la carne, alternativa de carne, carne o alternativa, alternativa",
  nothing: "nada, ninguna, ninguno",
  today: "hoy",
  tomorrow: "mañana",
  children: "niños, niñas, niño, niña",
  "it is": "es",
  are: "son",
  is: "está, fue, sería",
  the: "el, la, los, las, lo",
  a: "un, una, unos, unas",
  of: "de, del",
  with: "con",
  without: "sin",
  and: "y, e",
  or: "o",
  for: "para, por",
  in: "en",
  to: "a, al",
  if: "si",
  not: "no",
  my: "mi, mis, su, sus, nuestro, nuestros",
  me: "me, nos, se, le, les, te",
  that: "ese, esa, eso, esos, esas",
  this: "este, esta, esto, estos, estas",
  also: "también",
  only: "solo, solamente",
  more: "más",
  what: "qué, cuál, cuáles, que",
  how: "cómo",
  because: "porque",
  have: "tengo, tenemos, hay, llevo, llevamos, he, hemos",
  had: "había, comieron, comimos, tomaron",
  serve: "sirvo, sirve, servimos, serviré, servir, serví, doy, damos, di, dimos",
  meal: "comida, plato",
  meals: "comidas, platos",
  cup: "taza, tazas, vaso, vasos",
  slices: "rodajas, rebanadas, trozos, gajos",
  cooked: "cocido, cocida, cocidos, cocidas",
  baked: "horneado, horneada, asado, asada, a la plancha",
  fresh: "fresco, fresca, frescos, frescas",
  please: "por favor",
  thanks: "gracias",
  hello: "hola, buenos días, buenas tardes",
};

const PARTS = { milk: "leche", juice: "jugo", fruit: "fruta", vegetable: "verdura", grain: "grano", meat_alt: "carne o alternativa", none: "no cuenta" };
const MEALS = {
  breakfast: { this: "este desayuno", the: "el desayuno", many: "desayunos" },
  lunch: { this: "este almuerzo", the: "el almuerzo", many: "almuerzos" },
  supper: { this: "esta cena", the: "la cena", many: "cenas" },
  snack: { this: "esta merienda", the: "la merienda", many: "meriendas" },
};
const MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
const ENGLISH_MONTHS = "January February March April May June July August September October November December".split(" ");

/** The sentences the rules can add to a verdict. A test checks that every one of them is here. */
const NOTES = {
  "A second, different vegetable is standing in for the fruit.": "Una segunda verdura distinta cuenta en lugar de la fruta.",
  "A meat or meat alternate is replacing the grain at breakfast. That is allowed up to three times a week.": "Una carne o alternativa reemplaza al grano en el desayuno. Se permite hasta tres veces por semana.",
  "A meat or meat alternate has already replaced the grain at three breakfasts this week.": "Esta semana, una carne o alternativa ya reemplazó al grano en tres desayunos.",
  "Juice has already counted once today, so it does not count again.": "El jugo ya contó una vez hoy, así que no vuelve a contar.",
  "Juice and milk together count as one component at snack.": "En la merienda, el jugo y la leche juntos cuentan como una sola parte.",
  "Two juices together count as one component at snack.": "En la merienda, dos jugos cuentan como una sola parte.",
  "Breakfast cereal must contain no more than 6 grams of added sugars per dry ounce.": "El cereal no debe tener más de 6 gramos de azúcares añadidos por onza seca.",
  "Yogurt must contain no more than 12 grams of added sugars per 6 ounces.": "El yogur no debe tener más de 12 gramos de azúcares añadidos por cada 6 onzas.",
  "Soy or oat milk counts only when its label meets USDA's nutrient standard for milk, with the parent's written request on file.": "La leche de soya o de avena cuenta solo si su etiqueta cumple la norma de nutrientes del USDA para la leche, con la solicitud escrita de los padres en el archivo.",
  "Juice must be pasteurized, 100 percent, full-strength juice. A juice drink or cocktail does not count.": "El jugo debe ser pasteurizado y 100 por ciento jugo. Una bebida o un cóctel de jugo no cuenta.",
  "Store-bought nuggets, fish sticks, hot dogs, meatballs, ravioli and pizza count only with a CN label or the maker's product formulation statement. Homemade ones count by their ingredients.": "Los nuggets, palitos de pescado, salchichas, albóndigas, ravioles y pizzas comprados cuentan solo con etiqueta CN o con la declaración de formulación del fabricante. Los hechos en casa cuentan por sus ingredientes.",
  "The cheese powder in boxed macaroni and cheese does not count as a meat alternate. Real cheese does.": "El queso en polvo de los macarrones de caja no cuenta como alternativa de la carne. El queso de verdad sí cuenta.",
  "Food deep-fried at the home cannot be part of a paid meal. Bake it, or reheat a bought one in the oven.": "La comida frita en aceite en la casa no puede ser parte de una comida pagada. Hornéela, o recaliente en el horno una comprada.",
};

const plain = (text) => String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[¿¡]/g, " ");
const namesOf = (list) => list.split(",").map((name) => name.trim());
const ENGLISH = new Map();
for (const [english, spanish] of [...Object.entries(FOODS), ...Object.entries(WORDS)]) {
  for (const name of namesOf(spanish)) if (!ENGLISH.has(plain(name))) ENGLISH.set(plain(name), english);
}
const READS = new RegExp(`(?<![a-z0-9%])(?:${[...ENGLISH.keys()].sort((a, b) => b.length - a.length).join("|")})(?![a-z0-9%])`, "g");
const AGES = { uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };
// Words that are the same, or mean something, in English say nothing about the language.
const EITHER = new Set("a me no he had mango kiwi papaya melon pasta cereal salsa taco tacos quesadilla nuggets the file res di pan son".split(" "));
const COMMON_ENGLISH = new Set("the is are and will with it be paid my for of what which would how that ask file claim lunch breakfast supper snack today milk".split(" "));

const dollars = (n) => `$${Number(n).toFixed(2)}`;
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : names[0] ?? "");
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const draw = (component) => `\n\n\`\`\`cruse-ui\n${JSON.stringify({ version: 1, components: [component] })}\n\`\`\``;
const note = (sentence) => NOTES[sentence] ?? `En inglés: ${sentence}`;

/** "2026-11", "November 2026" or "November 1, 2026" as a Spanish speaker writes it. */
function dateIn(text) {
  const iso = /^(\d{4})-(\d{2})$/.exec(text);
  if (iso) return `${MONTHS[iso[2] - 1]} de ${iso[1]}`;
  const [, month, day, year] = /^(\w+)(?: (\d+),)? (\d{4})$/.exec(text) ?? [];
  const at = ENGLISH_MONTHS.indexOf(month);
  return at < 0 ? text : `${day ? `${day} de ` : ""}${MONTHS[at]} de ${year}`;
}

/** The script's answers in Spanish. The names match DemoModel's, which has them in English. */
export class Spanish {
  static NOT_A_MODEL = "Esta demostración responde con un guion, no con un modelo de IA, así que solo entiende algunas preguntas.";
  static IN_ENGLISH = "Entiendo la pregunta en español. En esta página, la demostración responde en inglés:";
  static HELP = `${Spanish.NOT_A_MODEL} Pruebe con: “El almuerzo de hoy es leche, pollo, arroz integral y ejotes. ¿Me lo pagan?”, “Agregue rodajas de naranja y registre ese almuerzo”, “¿Cuánto llevo este mes?” o “Presente el reclamo del mes pasado”. Para lo demás, agregue su clave de IA abajo, en “Use your own AI model”, y pregunte en español con sus propias palabras.`;
  static PHOTO = `${Spanish.NOT_A_MODEL} Un guion no puede leer una foto, así que nadie la miró y no salió de esta página. Escriba qué hay en el plato, o agregue su clave de IA abajo, en “Use your own AI model”.`;
  static SAMPLE = "Esta es una de las fotos de muestra de la página. Un guion no puede ver, así que una persona anotó antes sus alimentos. Con su propia clave, un modelo lee la foto.";
  static PRIVATE = "Eso no lo puedo ver. Los nombres, cumpleaños y alergias de los niños se quedan en esta página, y ningún asistente los recibe. “Who is here today”, en la página, muestra a cada niño. Si un plato lleva algo que un niño debe evitar, yo digo qué alimento es y la página muestra quién.";
  static NAME_THE_MEAL = "Diga qué comida es y qué lleva, y dos agentes la discuten: uno con las reglas federales y otro con las de su patrocinador.";

  /**
   * Whether a message is in Spanish.
   *
   * :param text: What the visitor typed.
   * :param before: Whether the message before it was. A short reply then needs only one word of it.
   */
  static is(text, before = false) {
    if (/[¿¡]/.test(text)) return true;
    const typed = plain(text);
    const spanish = new Set(typed.match(READS)?.filter((name) => !EITHER.has(name))).size;
    const english = (typed.match(/[a-z]+/g) ?? []).filter((word) => COMMON_ENGLISH.has(word)).length;
    return spanish >= (before ? 1 : 2) && spanish > english;
  }

  /** The message in the English words the script reads. A name that is not here stays as typed. */
  static toEnglish(text) {
    return plain(text)
      .replace(/\b(\d{1,2}|uno?|dos|tres|cuatro|cinco|seis) anos?\b/g, (all, years) => `${AGES[years] ?? years}-year-old`)
      .replace(READS, (found) => ENGLISH.get(found))
      .replace(/\s+/g, " ")
      .trim();
  }

  /** A food's name in Spanish: the one the visitor used, or the first one here. */
  static food(name, said = "") {
    if (!FOODS[name]) return name;
    const names = namesOf(FOODS[name]);
    const typed = plain(said);
    return names.find((one) => new RegExp(`(?<![a-z])${plain(one)}(?![a-z])`).test(typed)) ?? names[0];
  }

  static askMeal(plate, said) {
    const main = "Leche, una carne o alternativa, un grano, una verdura y una fruta";
    return `Leí ${listed(plate.map((food) => Spanish.food(food.name, said)))}. Lo que debe llevar el plato depende de la comida.${draw({
      id: "which-meal",
      kind: "choice",
      title: "¿Qué comida es?",
      choosePrefix: "Es",
      options: [
        { title: "Desayuno", value: "breakfast", subtitle: "Leche, un grano, y una fruta o verdura" },
        { title: "Almuerzo", value: "lunch", subtitle: main },
        { title: "Cena", value: "supper", subtitle: main },
        { title: "Merienda", value: "snack", subtitle: "Dos partes distintas de las cinco" },
      ],
    })}`;
  }

  static askAbout(unknown) {
    return `No conozco ${listed(unknown.map((name) => `“${name}”`))} y no quiero adivinar. ¿Qué parte de la comida es: una fruta, una verdura, un grano, una carne o alternativa, o nada? Responda, por ejemplo, “${unknown[0]} es una verdura”, o diga “déjelo fuera”.`;
  }

  static refusedAnswer(reason) {
    const already = /^(\w+) is already in today's log/.exec(reason);
    const meal = MEALS[already?.[1].toLowerCase()];
    return meal ? `${capital(meal.the)} ya está en el registro de hoy. Para registrar otra vez esa comida, quítela primero en la página.` : `No se pudo hacer. La página respondió en inglés: ${reason}`;
  }

  /** The smallest fix, from the check's own sentence, so both languages name the same food. */
  static fix({ smallestFix, missing, mealType }) {
    const meal = MEALS[mealType];
    const foods = (text) => listed(text.split(/, | and /).map((name) => Spanish.food(name)));
    const one = /^Add (.+) and this \w+ qualifies\.$/.exec(smallestFix);
    if (one) return `Agregue ${foods(one[1])} y ${meal.this} califica.`;
    const swap = /^Serve unflavored milk in place of the (.+) and this \w+ qualifies\.$/.exec(smallestFix);
    if (swap) return `Sirva leche sin sabor en lugar de ${Spanish.food(swap[1])} y ${meal.this} califica.`;
    const more = /is short (\d+) components\. Add ([^.]+?)(?:, serve unflavored milk in place of the ([^.]+?))?, and it qualifies\.$/.exec(smallestFix);
    if (more) return `A ${meal.this} le faltan ${more[1]} partes. Agregue ${foods(more[2])}${more[3] ? `, sirva leche sin sabor en lugar de ${Spanish.food(more[3])}` : ""}, y califica.`;
    return `Le falta: ${listed(missing.map((part) => PARTS[part] ?? part))}.`;
  }

  static checkAnswer(check, read, said) {
    const meal = MEALS[check.mealType];
    const pay = `${dollars(check.payment.amount)} por ${check.payment.children} niños`;
    const notes = [
      ...(check.reimbursable && check.restsOnJuice ? ["Cuenta gracias al jugo, y el acuerdo con un patrocinador puede añadir una regla sobre eso. Pregúnteme: “¿Mi patrocinador lo pagaría?”"] : []),
      ...check.flags.map(note),
      ...(check.notCounted ? [`La leche es obligatoria en ${meal.the}. Un niño que no puede tomarla cuenta cuando hay una nota escrita en el archivo y se le sirve un sustituto que cumple la norma del USDA.`] : []),
      ...(check.allergy ? [`Alerta de alergia: ${listed(check.allergy.foods.map((food) => Spanish.food(food, said)))}. La página muestra quién.`] : []),
      ...check.labelChecks.map(note),
    ].map((line) => `- ${line}`).join("\n");
    const understood = read.length ? `Leí el plato así: ${read.map((food) => `${Spanish.food(food.name, said)} (${PARTS[food.component]})`).join(", ")}. ` : "";
    const verdict = check.reimbursable
      ? `Sí. ${capital(meal.this)} se pagaría: ${pay}.`
      : `Todavía no. ${Spanish.fix(check)} Así como está, no se pagaría, y son ${pay}.`;
    return [verdict, notes, `${understood}Lo decidió el código de esta página, con el patrón de comidas ${check.rule.version}.`].filter(Boolean).join("\n\n");
  }

  static loggedAnswer(logged, said) {
    const meal = logged.logged;
    const allergy = logged.allergy ? ` Alerta de alergia: ${listed(logged.allergy.foods.map((food) => Spanish.food(food, said)))}. La página muestra quién.` : "";
    return meal.paidFor
      ? `Registrado. ${capital(MEALS[meal.mealType].this)} cuenta y paga ${dollars(meal.amount)} por ${meal.paidFor === meal.children ? meal.children : `${meal.paidFor} de ${meal.children}`} niños.${allergy}`
      : `Registrado, pero sin pago: le falta ${listed(meal.missing.map((part) => PARTS[part] ?? part))}. En la página puede quitar esa comida y registrarla otra vez, completa.${allergy}`;
  }

  static monthAnswer(claim) {
    const meals = claim.lines.reduce((sum, line) => sum + line.count, 0);
    const lost = claim.notPaid.meals
      ? ` ${claim.notPaid.meals} comidas registradas no contaron, y con ellas se perdieron ${dollars(claim.notPaid.amount)}.`
      : " Todas las comidas registradas contaron.";
    const next = claim.filing.ready
      ? "Para presentarlo, dígame “Presente el reclamo del mes pasado”. Su patrocinador abre su propia ventana, y allí usted revisa las cuentas y firma."
      : claim.complete ? "No hay nada que presentar de ese mes." : "El mes no ha terminado, así que las cuentas no son finales. El reclamo que ya se puede presentar es el del mes pasado.";
    const table = claim.lines.length
      ? draw({
          id: "claim-lines",
          kind: "table",
          title: `${capital(dateIn(claim.month))}, línea por línea`,
          columns: ["Comida", "Cantidad", "Tarifa", "Monto"],
          rows: claim.lines.map((line) => [capital(MEALS[line.mealType].many), line.count, dollars(line.rate), dollars(line.amount)]),
        })
      : "";
    return `${capital(dateIn(claim.month))}${claim.complete ? "" : ", hasta ahora"}: ${dollars(claim.total)} por ${meals} comidas.${lost} ${next}${table}`;
  }

  static dayAnswer(day) {
    const meals = day.mealsToday.map((meal) => `${MEALS[meal.mealType].the} (${meal.paidFor ? "cuenta" : "sin pago"})`);
    return `Hoy hay ${day.atTheTable.children} niños en la lista. ${meals.length ? `Registrado hasta ahora: ${listed(meals)}.` : "Todavía no hay comidas registradas."}`;
  }

  static previewAnswer({ month, paidToday, steps, comments }) {
    let before = paidToday;
    const lines = steps.filter((step) => step.wouldPay !== before && ((before = step.wouldPay), true)).map((step) => {
      const stopped = step.stopCounting.map((one) => `${one.meals} ${MEALS[one.mealType].many} dejarían de contar.`).join(" ");
      return `- Desde el ${dateIn(step.from)}, las mismas comidas pagarían ${dollars(step.wouldPay)}, que son ${dollars(Math.abs(step.change))} ${step.change < 0 ? "menos" : "más"}. ${stopped}`.trim();
    });
    return [
      `Sus comidas de ${dateIn(month)} pagan ${dollars(paidToday)} con las reglas de hoy.`,
      lines.join("\n") || "La propuesta del USDA no cambiaría eso.",
      `Es una propuesta, no una ley. El USDA recibe comentarios hasta el ${dateIn(comments.through)}, en el expediente ${comments.docket}.`,
    ].join("\n\n") + draw({
      id: "proposal-pay",
      kind: "chart",
      chartType: "bar",
      title: `${capital(dateIn(month))}, con las reglas de cada año`,
      unit: "Dólares",
      labels: ["Hoy", ...steps.map((step) => dateIn(step.from).replace(/^\d+ de (\w{3})\w* de (\d{4})$/, "$1 $2"))],
      series: [{ name: "Pagaría", values: [paidToday, ...steps.map((step) => step.wouldPay)] }],
      summary: `Las mismas comidas pagan ${dollars(paidToday)} hoy y pagarían ${dollars(steps.at(-1)?.wouldPay ?? paidToday)} con el último paso de la propuesta.`,
    });
  }

  static otherSponsor(other, sponsor) {
    return `Esta página presenta sus reclamos a ${sponsor}, así que solo le puedo preguntar a ese patrocinador. Para preguntarle a ${other}, conéctelo en “Connect your sponsor”, en esta página. Solo usted puede hacerlo.`;
  }

  /** What another site's agent answered. It writes in English, so what is not known here is quoted as it came. */
  static partnerAnswer(text) {
    const filed = /^(.+?) received the (\w+ \d{4}) claim for (\$[\d,.]*\d)\.(?: It arrived after the (\d+)\w+, so it is paid a month later\.)? Your reference is (\S+?)\./.exec(text);
    if (filed) return `${filed[1]} recibió su reclamo de ${dateIn(filed[2])} por ${filed[3]}.${filed[4] ? ` Llegó después del día ${filed[4]}, así que se paga un mes más tarde.` : ""} Su referencia es ${filed[5]}. El número y el nombre que escribió se quedaron en la ventana del patrocinador.`;
    if (/^(?:The user declined|Skipped)/i.test(text)) return "Usted dijo que no en la tarjeta, así que no se envió ninguna pregunta.";
    const verdict = /^(.+?) would (not )?pay for this (\w+)\.\s*([\s\S]*)$/.exec(text);
    if (verdict && MEALS[verdict[3]]) return `${verdict[1]} ${verdict[2] ? "no pagaría" : "pagaría"} ${MEALS[verdict[3]].this}.${verdict[4] ? ` Lo explicó en inglés: “${verdict[4]}”` : ""}`;
    return `La respuesta llegó en inglés:\n\n${text}`;
  }

  static conclusion([forIt, against]) {
    const paid = (text) => /^Paid:/.test(text);
    const said = (text) => text.replace(/^(?:Paid|Not paid|No answer): (?:the sponsor's own rules give no reason against it\. )?/, "");
    const pay = /pays (\$[\d.]+) for (\d+) children/.exec(forIt);
    const end = paid(forIt) && paid(against)
      ? "Sírvalo. Los dos reglamentos lo pagarían."
      : /^No answer:/.test(against)
        ? "Sin decidir. El patrocinador no respondió, así que solo se conoce la respuesta federal."
        : "Cambie el plato primero. La respuesta más estricta es la que paga su reclamo.";
    return [
      `**A favor, según las reglas federales:** ${pay ? `Lleva todas las partes que pide el patrón de comidas federal, así que paga ${pay[1]} por ${pay[2]} niños.` : `Tampoco cumple el patrón federal. ${note(said(forIt))}`}`,
      `**En contra, según las reglas de su patrocinador:** ${Spanish.partnerAnswer(said(against))}`,
      `**Conclusión:** ${end}`,
    ].join("\n\n");
  }
}
