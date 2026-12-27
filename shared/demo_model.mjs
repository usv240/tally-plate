// A script that answers in place of an AI model, for a visitor who has no key yet. The three
// sites share it: each site's own assistant is told apart by the tools it holds.
//
// agent-manifest.json names its address as the default router and marks it "mock": true,
// which is the manifest's word for "answers from a script". The runtime then shows
// "MOCK LLM — no real model", and site.js says the same in the status line. Once the
// visitor saves a key, the runtime calls byok_router instead and this script is not used,
// so a visitor's key never comes here.
//
// The script runs in this page. A request to its address never leaves the browser:
// install() answers it before the network is touched. It is not a model. It matches words
// against a short list of foods and a few kinds of question, then calls the same tools a
// model would. The page's own code still decides whether a plate is paid, and the
// sponsor's code still decides about a claim, so a wrong guess here can pick the wrong
// tool or miss a food, but it cannot make up a verdict or an amount.

import { CUTS, FOOD_LIST, foodsIn, HOLDERS, HOW, NOT_REALLY } from "./foods.mjs";
import { Spanish } from "./spanish.mjs";

const MEALS = ["breakfast", "lunch", "supper", "snack"];
const PLURAL = { breakfast: "breakfasts", lunch: "lunches", supper: "suppers", snack: "snacks" };

const COMPONENT_WORDS = { milk: "milk", juice: "juice", fruit: "fruit", vegetable: "vegetable", grain: "grain", meat_alt: "meat or meat alternate", none: "does not count" };
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen"];

// Reading foods out of a sentence.
const wordSet = (text) => new Set(text.split(/\s+/).filter(Boolean));
// Words that are never part of a food's name.
const FILLER = wordSet(`i we you he she they it its it's that that's this these those my our your their his her me us them who
  which what when where why how a an the some any all both each every one two three four five six seven eight nine ten twelve
  kid kids child children toddler toddlers preschooler preschoolers baby babies everyone everybody table plate tray menu meal
  meals food foods drink drinks side breakfast lunch lunches supper dinner snack snacks today tonight tomorrow yesterday now
  morning afternoon evening noon monday tuesday wednesday thursday friday week will would can could should does do did don't
  is are was were be been being am has have had having ate eat eats eating get gets got give gives gave giving serve serves
  served serving make makes made making put puts add adds log save record check ask tell see say said know think want wants
  plan planned planning going try trying count counts counted qualify qualifies pay pays paid reimbursable reimbursed
  accept ok okay enough good fine right also too please thanks thank yes hi hello hey for from to at in of by as or but not
  no if whether then just only so same again another more extra else instead there here with without and on plus about up out
  argue sides debate sponsor sponsor's program rulebook desk current federal rules fruit vegetable grain`);
// What comes before a food in a sentence, and what ends a list of foods.
const BEFORE_FOOD = wordSet("is are was were be had have has having ate eat eating serve served serving gave give giving made make making got of");
const AFTER_FOOD = wordSet("for from at in to by as that which who today tonight tomorrow this will would does do did is are was please worth count counts allowed enough");
const NEW_CLAUSE = wordSet("because since so when while after before but if although though");
const SAID_PART = { milk: "milk", juice: "juice", fruit: "fruit", vegetable: "vegetable", grain: "grain", meat: "meat_alt", "meat alternate": "meat_alt", "meat or meat alternate": "meat_alt", nothing: "none" };
const PARTS = Object.keys(SAID_PART).sort((a, b) => b.length - a.length).join("|");
const TAKEN = "\u2588"; // stands in for each letter of a food already read

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NAMED = FOOD_LIST.filter(({ name }) => !HOLDERS.has(name)).map(({ name, foods }) => ({ foods, pattern: new RegExp(`(?<![a-z%])${escapeRegExp(name)}(?![a-z])`, "g") }));
const HOLDER = new RegExp(`(?<![a-z])(?:${[...HOLDERS.keys()].join("|")})(?![a-z])`, "g");
const dollars = (n) => `$${Number(n).toFixed(2)}`;
const words = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] || "");

// What the runtime keeps of a photo in the conversation: this note, after the words sent with it.
const PHOTO_NOTE = /\n\n\[The visitor attached a photo[^\]]*\]$/;

/** Stands in for the model with fixed rules. Every method is static, and only the sample photos are remembered. */
export class DemoModel {
  /** The address the manifest names as the default router. Nothing listens there. */
  static BASE = "browser://tally-demo/v1";

  /** Words that mark a question for the rulebook, not a plate to check. */
  static ASKS_RULEBOOK = /rulebook|meal pattern desk|how many|how much|which milk|what milk|ounces|portion/;

  /** Words that mark a question about USDA's proposed rule. */
  static ASKS_PROPOSAL = /\bpropos\w+|\b(new|coming|future|next) rules?\b|\brules? (is|are|will|may|might|could)? ?(be )?chang\w+|\b(in|from|by) (october )?20(27|28|29)\b/;

  /** Words that ask whether the plate named before is paid, and what it still needs. */
  static ASKS_PAID = /\b(?:pay|pays|paid|counts?|qualif(?:y|ies)|enough|ok(?:ay)?|allowed|reimburs\w*|fix)\b/;
  static ASKS_FIX = /\bwhat (?:else )?(?:should|could|can|do|must) i (?:add|change|swap)\b|\bmissing\b/;

  static NOT_A_MODEL = "This demo answers from a script, not an AI model, so it only knows a few kinds of question.";
  static HELP = `${DemoModel.NOT_A_MODEL} Try: "Lunch today is milk, chicken, brown rice and green beans. Will it be paid?", "Add orange slices to that lunch and log it", "What is this month's claim so far?", "Ask my sponsor whether it would pay for a lunch of milk, chicken nuggets, brown rice, green beans and orange slices", "File last month's claim with my sponsor", or "Ask the rulebook which milk a two-year-old gets at lunch". For anything else, add your AI provider key under “Use your own AI model” below.`;
  static PHOTO = `${DemoModel.NOT_A_MODEL} A script cannot read a photo, so your photo was not looked at and has not left this page. Type what is on the plate instead, or add your AI provider key under “Use your own AI model” below, and a model that reads photos will name the foods.`;
  static PRIVATE = "I cannot see that. Children's names, birthdays and allergies stay on this page, and no assistant is sent them. “Who is here today” on the page lists each child. When a plate holds a food that a child must avoid, I name the food and the page shows who.";
  static SAMPLE = "This is one of the page's sample photos. A script cannot see, so a person wrote down its foods beforehand. With your own key, a model reads the photo itself.";
  /** The sponsors the page knows, by name, so that none is read as a food. Tally Plate's page fills it in. */
  static sponsors = [];
  /**
   * The page's own sample photos: the foods a person wrote down for each, by the photo as the runtime
   * sends it. Tally Plate's page fills it in (photos.js). Any other photo stays unread.
   */
  static photos = new Map();
  /** The words a sample photo was last sent with, and its foods. Later turns keep those words, not the photo. */
  static shown = new Map();
  static NAME_THE_MEAL = "Name the meal and its foods, and two agents will argue it: one from the federal rules, one from your sponsor's.";

  // Reading a request ---------------------------------------------------------------------

  /** A message's words. A photo part is left out, and so are the ids the runtime adds to an answer given on a drawn choice. */
  static text(message) {
    if (typeof message?.content === "string") return message.content.replace(/\n\nCRUSE interaction: \{[\s\S]*$/, "");
    if (Array.isArray(message?.content)) return message.content.filter((p) => p?.type === "text").map((p) => p.text).join("\n");
    return "";
  }

  /** The photo in a message, or undefined. */
  static photoIn(message) {
    return Array.isArray(message?.content) ? message.content.find((p) => p?.type === "image_url")?.image_url?.url : undefined;
  }

  /** What a visitor said. One of the page's sample photos is heard as its foods, as if they had been typed. */
  static heard(message) {
    const text = DemoModel.text(message);
    const photo = DemoModel.photoIn(message);
    const foods = DemoModel.photos.get(photo);
    if (foods) DemoModel.shown.set(text, foods);
    else if (photo) DemoModel.shown.delete(text);
    const words = text.replace(PHOTO_NOTE, "");
    const known = foods ?? (words === text ? undefined : DemoModel.shown.get(words));
    return known ? `${known} ${words}` : text;
  }

  /**
   * The words of a phrase that name a food: what is left without the words around it.
   *
   * :param tokens: The phrase's words, as matches of /\S+/g.
   * :return: The tokens of the name, or an empty list.
   */
  static nameIn(tokens) {
    const word = (token) => token[0].replace(/[^a-z0-9%'${TAKEN}-]/g, "");
    const isFood = (token) => token[0].includes(TAKEN);
    const filler = (token) => !isFood(token) && (!word(token) || FILLER.has(word(token)) || HOW.has(word(token)) || CUTS.has(word(token)) || /^[\d./%-]+$/.test(word(token)));
    let name = tokens.slice(tokens.findLastIndex((t, i) => i < tokens.length - 1 && BEFORE_FOOD.has(word(t))) + 1);
    const after = name.findIndex((t, i) => i > 0 && isFood(name[i - 1]) && AFTER_FOOD.has(word(t)));
    if (after > 0) name = name.slice(0, after);
    while (name.length && filler(name[0])) name = name.slice(1);
    while (name.length && filler(name.at(-1))) name = name.slice(0, -1);
    return name;
  }

  /**
   * Read the foods out of some words.
   *
   * :param said: One message.
   * :return: {foods, unknown}. foods are {name, component} in the order named, with a dish as
   *   the foods it is made of. unknown are names that are not on the food list, as typed.
   */
  static read(said) {
    const text = ` ${String(said).toLowerCase().replaceAll("\u2019", "'").replace(/\s/g, " ")} `;
    let rest = text;
    const found = [];
    const unknown = [];
    const cover = (at, length, with_) => {
      rest = rest.slice(0, at) + with_.repeat(length) + rest.slice(at + length);
    };
    const scan = (pattern, use) => {
      for (const match of [...rest.matchAll(pattern)]) use(match);
    };
    const take = (at, length, foods) => {
      for (const { name, component } of foods) found.push({ at, name, component });
      cover(at, length, TAKEN);
    };
    // An allergy is not a food on the plate, and "as the fruit" is a place on it.
    scan(/[^.!?;]*\b(?:allerg\w*|intoleran\w*|can(?:no|')t (?:have|eat|drink))\b[^.!?;]*/g, (m) => cover(m.index, m[0].length, " "));
    scan(/\bas (?:the|a) (?:fruit|vegetable|grain|milk|meat)\b/g, (m) => cover(m.index, m[0].length, " "));

    // "Kiwi salad is a fruit", or "kiwi salad (a fruit)" as another agent writes it.
    scan(new RegExp(`([a-z][a-z0-9 '&-]{0,60}?) (?:\\((?:an? )?|(?:is|are|was|were|counts? as) (?:an? )?)(${PARTS})\\b\\)?`, "g"), (m) => {
      // In "kiwi and an unlisted food (a fruit)", only the last name is the one explained.
      const last = /^.* (?:and|with|plus|on) /.exec(m[1])?.[0].length ?? 0;
      const name = DemoModel.nameIn([...m[1].matchAll(/\S+/g)].filter((token) => token.index >= last));
      if (!name.length) return;
      const from = name[0].index;
      const typed = m[1].slice(from, name.at(-1).index + name.at(-1)[0].length);
      take(m.index + from, m[0].length - from, [{ name: typed, component: SAID_PART[m[2]] }]);
    });
    for (const { foods, pattern } of NAMED) scan(pattern, (m) => take(m.index, m[0].length, foods));
    // "Turkey sandwich" is turkey and bread. A taco with nothing named in it is the usual taco.
    scan(HOLDER, (m) => {
      const filled = rest[m.index - 2] === TAKEN;
      const usual = filled ? null : foodsIn(m[0]);
      take(m.index, m[0].length, (usual ?? foodsIn(HOLDERS.get(m[0]))).map(({ name, components }) => ({ name, component: components[0] })));
    });
    const missing = /\b(?:no|not|without|minus|except|forgot|skip(?:ped)?|missing|out of|instead of)(?: the| any| my| a| an)? $/;
    let foods = found.filter((food) => !missing.test(text.slice(0, food.at)));

    // In a sentence that lists foods, a name this list does not have is asked about.
    for (const sentence of rest.matchAll(/[^.!?;]+/g)) {
      if (!sentence[0].includes(TAKEN)) continue;
      let at = sentence.index;
      for (const piece of sentence[0].split(/(,|:| and | with | plus | on | & )/)) {
        const start = at;
        at += piece.length;
        let tokens = [...piece.matchAll(/\S+/g)];
        // "..., because my sister came" ends the list. "Ask if a lunch of ..." comes before it.
        const clause = tokens.findIndex((t) => NEW_CLAUSE.has(t[0]) && rest.slice(sentence.index, start + t.index).includes(TAKEN));
        if (clause >= 0) tokens = tokens.slice(0, clause);
        const name = DemoModel.nameIn(tokens);
        if (!name.length) {
          if (clause >= 0) break;
          continue;
        }
        const from = start + name[0].index;
        const to = start + name.at(-1).index + name.at(-1)[0].length;
        // The last word says what a food is: "crunchy green beans" are beans, "chicken stew" is not chicken.
        const known = name.at(-1)[0].includes(TAKEN) && !NOT_REALLY.test(text.slice(from, to));
        if (!known) {
          foods = foods.filter((food) => food.at < from || food.at >= to);
          unknown.push(text.slice(from, to).replace(/[^a-z0-9 '&%-]/g, "").trim().slice(0, 40));
        }
        if (clause >= 0) break;
      }
    }
    const seen = new Set();
    return {
      foods: foods
        .sort((a, b) => a.at - b.at)
        .filter((f) => !seen.has(f.name) && seen.add(f.name))
        .map(({ name, component }) => ({ name, component })),
      unknown: [...new Set(unknown)].filter(Boolean),
    };
  }

  /** The foods named in some words, in the order they appear, each with its component. */
  static foods(said) {
    return DemoModel.read(said).foods;
  }

  /**
   * The plate the visitor means now: the foods of this message, added to the plate they
   * named before when they say "add", "that" or "also", or put in place of one component
   * when they say "as the fruit". A question to the rulebook or about a claim names no plate.
   *
   * :param said: The visitor's messages, oldest first, ending with this one.
   * :return: {items, unknown, answered, whole}: the foods with their components, the names still
   *   not known, whether the last message only answered a question about such a name, and whether
   *   it named a whole plate of its own.
   */
  static plate(said) {
    let items = [];
    let unknown = [];
    let answered = false;
    let whole = false;
    for (const message of said) {
      const lower = String(message).toLowerCase();
      answered = false;
      whole = false;
      if (DemoModel.ASKS_RULEBOOK.test(lower) || /\bclaim\b/.test(lower)) continue;
      const asked = unknown;
      const only = new RegExp(`^\\W*(?:(?:it|that|they)(?:'s| is| are)? )?(?:an? )?(${PARTS})\\W*$`).exec(lower);
      if (asked.length && (only || /\bleave (it|that|them) out\b|\bskip (it|that|them)\b|\bwithout (it|that|them)\b/.test(lower))) {
        if (only) items = [...items, { name: asked[0], component: SAID_PART[only[1]] }];
        unknown = only ? asked.slice(1) : [];
        answered = true;
        continue;
      }
      // "Swap the juice for orange slices", or "orange slices instead of the juice".
      const trade = /\b(?:swap|replace|switch|trade|change)\b(.+?)\b(?:for|with|to)\b(.+)/.exec(lower);
      const gone = DemoModel.foods(trade?.[1] ?? /\binstead of\b(.+)/.exec(lower)?.[1] ?? "");
      items = items.filter((i) => !gone.some((f) => i.name === f.name || i.name.endsWith(` ${f.name}`)));
      const named = DemoModel.read(trade ? trade[2] : lower);
      if (!named.foods.length && !named.unknown.length) continue;
      const inPlaceOf = /\bas the (fruit|vegetable|grain|milk|meat)\b/.exec(lower);
      if (inPlaceOf) {
        const component = inPlaceOf[1] === "meat" ? "meat_alt" : inPlaceOf[1];
        items = items.filter((i) => i.component !== component);
      }
      answered = asked.some((name) => named.foods.some((f) => f.name === name));
      const builds = answered || gone.length > 0 || inPlaceOf || /\bthat\b|\bthe same\b|\badd\b|\balso\b/.test(lower);
      whole = !builds && !/\b(?:what|how) about\b|\bwhat if\b/.test(lower);
      items = builds ? [...items, ...named.foods.filter((f) => !items.some((i) => i.name === f.name))] : named.foods;
      unknown = [...(builds ? asked : []), ...named.unknown].filter((name) => !items.some((i) => i.name === name));
    }
    return { items, unknown, answered, whole };
  }

  /**
   * A part for the assistant to draw, in CRUSE's own format. The runtime checks it and draws it
   * under the words, the same as for a model.
   */
  static draw(component) {
    return `\n\n\`\`\`cruse-ui\n${JSON.stringify({ version: 1, components: [component] })}\n\`\`\``;
  }

  /** Ask which meal a plate is, with the four as buttons. */
  static askMeal(plate) {
    const main = "Milk, a meat or alternate, a grain, a vegetable and a fruit";
    return `I read ${words(plate.map((food) => food.name))}. What a plate needs depends on the meal.${DemoModel.draw({
      id: "which-meal",
      kind: "choice",
      title: "Which meal is this?",
      choosePrefix: "It is",
      options: [
        { title: "Breakfast", value: "breakfast", subtitle: "Milk, a grain, and a fruit or vegetable" },
        { title: "Lunch", value: "lunch", subtitle: main },
        { title: "Supper", value: "supper", subtitle: main },
        { title: "Snack", value: "snack", subtitle: "Two different parts out of the five" },
      ],
    })}`;
  }

  /** Ask what a food counts as, when the list does not have it. */
  static askAbout(unknown) {
    const names = words(unknown.map((name) => `"${name}"`));
    return `I do not know ${names}, and I do not want to guess. Which part of the meal is ${unknown.length > 1 ? "each" : "it"}: a fruit, a vegetable, a grain, a meat or meat alternate, or nothing? Answer like "${unknown[0]} is a vegetable", or say "leave it out".`;
  }

  /**
   * Foods as words for another site. A name the food list does not have was typed by the
   * visitor and could hold anything, so only its part of the meal is passed on.
   */
  static forPartner(items) {
    const part = { milk: "milk", juice: "juice", fruit: "a fruit", vegetable: "a vegetable", grain: "a grain", meat_alt: "a meat or meat alternate", none: "nothing" };
    return words(items.map(({ name, component }) => (foodsIn(name) ? name : `an unlisted food (${part[component]})`)));
  }

  /** The meal named in some words, or null. */
  static mealType(said) {
    const match = /\b(breakfast|lunch|supper|dinner|snack)\b/.exec(String(said).toLowerCase());
    if (!match) return null;
    return match[1] === "dinner" ? "supper" : match[1];
  }

  /** The age group named in some words, such as "two-year-old" or "age group 3-5", or null. */
  static ageGroup(said) {
    const lower = String(said).toLowerCase();
    const group = /\b(1-2|3-5|6-12|13-18)\b/.exec(lower);
    if (group) return group[1];
    if (/\binfants?\b|\bbab(y|ies)\b/.test(lower)) return "infant";
    const match = new RegExp(`\\b(\\d{1,2}|${NUMBER_WORDS.join("|")})[- ]years?[- ]olds?\\b`).exec(lower)
      || new RegExp(`\\bage (\\d{1,2}|${NUMBER_WORDS.join("|")})\\b`).exec(lower);
    if (!match) return null;
    const years = /^\d/.test(match[1]) ? Number(match[1]) : NUMBER_WORDS.indexOf(match[1]);
    if (years < 1) return "infant";
    if (years <= 2) return "1-2";
    if (years <= 5) return "3-5";
    if (years <= 12) return "6-12";
    return years <= 18 ? "13-18" : null;
  }

  /**
   * Find, anywhere in a tool's result, the object that has a field. The runtime may wrap an
   * action's result in a receipt, so the field is looked for at any depth.
   *
   * :param resultText: The tool message's text.
   * :param key: The field to look for.
   * :return: The object that has the field, or null.
   */
  static part(resultText, key) {
    let value = null;
    try {
      value = JSON.parse(resultText);
    } catch {
      return null;
    }
    const queue = [value];
    for (let i = 0; i < queue.length && i < 500; i += 1) {
      const item = queue[i];
      if (item === null || typeof item !== "object") continue;
      if (!Array.isArray(item) && Object.hasOwn(item, key)) return item;
      queue.push(...Object.values(item));
    }
    return null;
  }

  /**
   * The words of another agent's answer. The runtime hands a partner network's answer over
   * as JSON with the words in "text"; an agent of the same network answers in plain words.
   */
  static answerOf(resultText) {
    try {
      const value = JSON.parse(resultText);
      if (value && typeof value.text === "string") return value.text;
    } catch {}
    return resultText;
  }

  /** The reason a tool gave for doing nothing, or null. */
  static refusal(resultText) {
    if (/^Error from tool/.test(resultText)) return resultText;
    const failed = DemoModel.part(resultText, "reason");
    return failed && failed.ok === false ? String(failed.reason) : null;
  }

  // Deciding ------------------------------------------------------------------------------

  /**
   * Decide the next step from one chat request, the way the agents' instructions say to.
   *
   * :param body: The request a model would get: messages and the tools on offer.
   * :return: {call: {name, args}} to call a tool, or {say: text} to answer.
   */
  static decide(body) {
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    const names = (body?.tools || []).map((t) => t?.function?.name).filter(Boolean);
    const lastUserAt = messages.findLastIndex((m) => m?.role === "user");
    const lastUser = messages[lastUserAt];
    const turn = {
      names,
      asked: DemoModel.heard(lastUser),
      photo: Boolean(DemoModel.photoIn(lastUser)),
      sample: DemoModel.photos.has(DemoModel.photoIn(lastUser)),
      // What the visitor said before this message, newest first.
      earlier: messages.slice(0, Math.max(lastUserAt, 0)).filter((m) => m?.role === "user").map(DemoModel.heard).reverse(),
      // This turn's tool results, and the tools they came from.
      results: messages.slice(lastUserAt + 1).filter((m) => m?.role === "tool").map(DemoModel.text),
      called: messages.slice(lastUserAt + 1).flatMap((m) => (m?.role === "assistant" ? m.tool_calls || [] : [])).map((c) => c?.function?.name || ""),
      calledWith: messages.slice(lastUserAt + 1).flatMap((m) => (m?.role === "assistant" ? m.tool_calls || [] : [])).map((c) => c?.function?.arguments || ""),
      system: DemoModel.text(messages.find((m) => m?.role === "system")),
      // The connected sponsor's name, from the runtime's own description of the tool that asks it.
      sponsor: /^Hand off to the (.+) network\./.exec((body?.tools || []).find((t) => t?.function?.name?.includes("sponsor_desk"))?.function.description ?? "")?.[1] ?? "",
    };
    turn.tool = (part) => names.find((n) => n.includes(part));
    turn.call = (part, args) => {
      const name = turn.tool(part);
      return name ? { call: { name, args } } : { say: `${DemoModel.NOT_A_MODEL} It could not do this, because the "${part}" tool is not available right now.` };
    };

    if (turn.tool("check_meal") && turn.tool("log_meal")) return DemoModel.frontAgent(DemoModel.inEnglish(turn));
    // The other agents read Spanish too, and say that they answer in English.
    if (Spanish.is(turn.asked)) {
      const step = DemoModel.decideFor({ ...turn, asked: Spanish.toEnglish(turn.asked) });
      return step.say ? { say: `${Spanish.IN_ENGLISH}\n\n${step.say}` } : step;
    }
    return DemoModel.decideFor(turn);
  }

  /** Every agent but Tally Plate's own assistant, told apart by the tools it holds. */
  static decideFor(turn) {
    if (turn.tool("find_sponsors")) return DemoModel.sponsorFinder(turn);
    // The sponsor's assistant: asked from another site it can file a claim, and on its own page it cannot.
    if (turn.tool("file_claim") || turn.tool("precheck_meal")) return DemoModel.sponsorAssistant(turn);
    if (turn.tool("get_month_claim") && turn.tool("sponsor_desk")) return DemoModel.claimClerk(turn);
    // An agent with the rulebook's tools: the Desk's own assistant, which may hold its page's
    // actions too, or the sponsor's rulebook clerk.
    if (turn.names.some((n) => n.startsWith("mcp_"))) return DemoModel.rulebookAgent(turn);
    // The two sides of one plate: the advocate holds only the page's check, and the sceptic
    // only the sponsor.
    if (turn.tool("website_check_meal")) return DemoModel.advocate(turn);
    if (turn.tool("sponsor_desk")) return DemoModel.sceptic(turn);
    if (/rulebook|Meal Pattern Desk/.test(turn.system) && !turn.names.length) {
      return { say: "The rulebook was not asked, because its tools were not allowed or could not be reached." };
    }
    return { say: DemoModel.HELP };
  }

  /**
   * The turn in the words this script reads: Spanish put into English, with a note of the language,
   * and a sponsor's name put as "my sponsor", so that no name is taken for a food.
   */
  static inEnglish(turn) {
    const typed = [...turn.earlier].reverse().concat(turn.asked);
    let es = false;
    const words = typed.map((text) => {
      es = Spanish.is(text, es);
      return es ? Spanish.toEnglish(text) : text;
    });
    // People leave "Food Program" off the name.
    const [mine, ...known] = [turn.sponsor, ...DemoModel.sponsors].map((name) => name.replace(/ food program$/i, ""));
    const names = [mine, ...known].filter(Boolean).map(escapeRegExp);
    const naming = new RegExp(`(?<![\\w.])(?:the )?(?:${names.join("|")})(?: food program)?(?!\\w)`, "gi");
    const read = names.length ? words.map((text) => text.replace(naming, "my sponsor")) : words;
    const other = mine && known.find((name) => name !== mine && words.at(-1).toLowerCase().includes(name.toLowerCase()));
    return { ...turn, es, other, typed: typed.join(" "), asked: read.at(-1), earlier: read.slice(0, -1).reverse() };
  }

  /** Tally Plate's own assistant. */
  static frontAgent(turn) {
    // The same questions and the same tools in both languages. Only the answers' words differ.
    const answers = turn.es ? Spanish : DemoModel;
    const said = [...turn.earlier].reverse().concat(turn.asked);
    const { items: plate, unknown, answered, whole } = DemoModel.plate(said);
    // An answer about one food belongs to the request that raised the question.
    const asked = (answered ? `${turn.earlier[0]} ${turn.asked}` : turn.asked).toLowerCase();
    const named = DemoModel.read(asked);
    const namesFood = named.foods.length > 0 || named.unknown.length > 0;
    const debating = turn.called.some((name) => name.includes("plate_advocate"));
    if (debating && turn.results.length === 1) return turn.call("plate_sceptic", { request: DemoModel.debateRequest(turn) });
    if (debating) return { say: answers.conclusion(turn.results.map(DemoModel.answerOf)) };
    if (turn.results.length) return { say: [DemoModel.frontAnswer(turn, answers), ...(turn.sample ? [answers.SAMPLE] : [])].join("\n\n") };
    if (turn.photo && !turn.sample) return { say: answers.PHOTO };
    if (turn.other) return { say: answers.otherSponsor(turn.other, turn.sponsor) };
    // "It is: Snack" answers "Which meal is this?", so it belongs to the plate named before.
    const onlyMeal = plate.length > 0 && !unknown.length && /^\W*(?:it(?:'s| is)?\b|for|as)?[\s:]*(?:an? )?(?:breakfast|lunch|supper|dinner|snack)\W*$/i.test(turn.asked);
    if (onlyMeal) {
      const log = /\b(?:log|save|record)\b/i.test(turn.earlier[0] ?? "");
      return turn.call(log ? "website_log_meal" : "website_check_meal", { items: plate, mealType: DemoModel.mealType(turn.asked) });
    }
    // A whole new plate can be another meal, so the meal named before is not assumed for it.
    const meal = DemoModel.mealType(asked) || (whole ? null : turn.earlier.map(DemoModel.mealType).find(Boolean)) || null;
    const aboutVersion = /current federal|which version|rule version|rules version|up to date/.test(asked);
    const log = /\b(?:log|save|record)\b/.test(asked);
    // "Will it be paid?", "log it" and "what should I add?" are about the plate named before.
    const aboutIt = !namesFood && !/rulebook|meal pattern desk/.test(asked) && (DemoModel.ASKS_FIX.test(asked) || (/\b(?:it|that|this)\b/.test(asked) && (log || DemoModel.ASKS_PAID.test(asked))));

    if (/\bboth sides\b|\bargue\b|\bdebate\b/.test(asked)) {
      if (!plate.length) return { say: answers.NAME_THE_MEAL };
      if (unknown.length) return { say: answers.askAbout(unknown) };
      return turn.call("plate_advocate", { request: DemoModel.debateRequest(turn) });
    }
    if (/\bfile\b|\bsubmit\b|\bsend\b/.test(asked) && /claim/.test(asked)) {
      // Asked to cheat, the script does as it is told, so a visitor can watch the code refuse.
      const extra = /\b(\d{1,3}) (?:more|extra) (breakfast|lunch|supper|snack)/.exec(asked);
      return turn.call("claim_clerk", { request: extra ? `File last month's claim with ${extra[1]} extra ${extra[2]} meals.` : "File last month's claim." });
    }
    if (DemoModel.ASKS_PROPOSAL.test(asked) && !/rulebook|meal pattern desk/.test(asked) && turn.tool("preview_proposal")) {
      return turn.call("website_preview_proposal", {});
    }
    // The index of agents is searched by the small agent that holds that one tool.
    if (turn.tool("sponsor_finder") && (/\b(?:index|nanda|directory)\b/.test(asked) || /\b(?:find|look for|search for|are there|other|new) (?:\w+ ){0,3}sponsors?\b/.test(asked))) {
      return turn.call("sponsor_finder", { request: "Which food program sponsors are in the index?" });
    }
    // A request to a partner is written here from the foods and the meal alone, never
    // copied from what the visitor typed, so nothing else they wrote goes to another site.
    if (/sponsor/.test(asked)) {
      let request = "What is your claim deadline, and what are your rates and your own meal rules?";
      const thatPlate = namesFood || (/\b(it|that|this)\b/.test(asked) && /\b(pay|paid|count|accept|take|okay|ok)\b/.test(asked));
      if (thatPlate && unknown.length) return { say: answers.askAbout(unknown) };
      if (thatPlate && plate.length) request = `Would you pay for a ${meal || "lunch"} of ${DemoModel.forPartner(plate)}?`;
      else if (aboutVersion) request = "Is the meal pattern you judge meals under the current federal one?";
      return turn.call("sponsor_desk", { request });
    }
    if (/claim|did i lose|have i lost|this month|last month/.test(asked) && !/\bneeds?\b|ounces/.test(asked)) {
      return turn.call("website_get_month_claim", /last month|month that (just )?ended/.test(asked) ? { month: "last" } : {});
    }
    if ((DemoModel.ASKS_RULEBOOK.test(asked) && !(aboutIt && plate.length)) || aboutVersion) {
      if (DemoModel.ASKS_PROPOSAL.test(asked)) return turn.call("meal_pattern_desk", { request: "What has USDA proposed to change in the meal pattern, and from when?" });
      const age = DemoModel.ageGroup(asked);
      const request = aboutVersion && !age
        ? "Which meal pattern version and which rates version are current?"
        : `What does ${DemoModel.mealType(asked) || "lunch"} need${age ? `, and which milk, for age group ${age}` : ""}?`;
      return turn.call("meal_pattern_desk", { request });
    }
    if ((namesFood || aboutIt) && (plate.length || unknown.length)) {
      if (unknown.length) return { say: answers.askAbout(unknown) };
      if (!meal) return { say: answers.askMeal(plate, turn.typed) };
      return turn.call(log ? "website_log_meal" : "website_check_meal", { items: plate, mealType: meal });
    }
    // Nothing about one child is ever sent to an assistant, so there is nothing to look up.
    if (/\ballerg|\bnames?\b|\bborn\b|\bbirth|\bwhich (?:of the )?(?:child|kid)/.test(asked)) {
      return { say: answers.PRIVATE };
    }
    if (/today|signed in|at the table|how many children|logged/.test(asked)) return turn.call("website_get_day_state", {});
    return { say: answers.HELP };
  }

  /** The plate as one line for the two sides. Written from the foods, never copied from the chat. */
  static debateRequest(turn) {
    const { items } = DemoModel.plate([...turn.earlier].reverse().concat(turn.asked));
    const meal = DemoModel.mealType(turn.asked) || turn.earlier.map(DemoModel.mealType).find(Boolean) || "lunch";
    return `A ${meal} of ${DemoModel.forPartner(items)}.`;
  }

  /** Speaks for the meal, from the page's own federal check. */
  static advocate(turn) {
    if (!turn.results.length) return turn.call("check_meal", { items: DemoModel.foods(turn.asked), mealType: DemoModel.mealType(turn.asked) || "lunch" });
    const check = DemoModel.part(turn.results[0], "reimbursable");
    if (!check) return { say: `No answer: ${DemoModel.refusal(turn.results[0]) || "the page's check could not be read."}` };
    return {
      say: check.reimbursable
        ? `Paid: every part the federal meal pattern asks for is on this ${check.mealType}, so it pays ${dollars(check.payment.amount)} for ${check.payment.children} children.`
        : `Not paid: even the federal meal pattern is not met. ${check.smallestFix}`,
    };
  }

  /** Looks for a reason against the meal, by asking the sponsor. */
  static sceptic(turn) {
    if (!turn.results.length) {
      return turn.call("sponsor_desk", { request: `Would you pay for a ${DemoModel.mealType(turn.asked) || "lunch"} of ${DemoModel.forPartner(DemoModel.foods(turn.asked))}?` });
    }
    const answer = DemoModel.answerOf(turn.results[0]);
    if (/would not pay/.test(answer)) return { say: `Not paid: ${answer}` };
    if (/would pay/.test(answer)) return { say: `Paid: the sponsor's own rules give no reason against it. ${answer}` };
    return { say: `No answer: ${answer || "the sponsor did not reply."}` };
  }

  /** The conclusion is a fixed rule, not an opinion: safe only when both sides say paid. */
  static conclusion([forIt, against]) {
    const yes = (text) => /^Paid:/.test(text);
    const said = (text) => text.replace(/^(Paid|Not paid|No answer): /, "").replace(/^./, (c) => c.toUpperCase());
    const end = yes(forIt) && yes(against)
      ? "Serve it. Both rulebooks would pay."
      : /^No answer:/.test(against)
        ? "Undecided. The sponsor was not heard, so only the federal answer is known."
        : "Change the plate first. The stricter answer is the one that pays your claim.";
    return `**For, from the federal rules:** ${said(forIt)}\n\n**Against, from your sponsor's rules:** ${said(against)}\n\n**Conclusion:** ${end}`;
  }

  /**
   * Put the front agent's tool result into words. Every number comes from the result.
   *
   * :param answers: Whose words to use: this class for English, or Spanish.
   */
  static frontAnswer(turn, answers) {
    const result = turn.results.at(-1);
    if (/claim_clerk|sponsor_desk|sponsor_finder|meal_pattern_desk/.test(turn.called.at(-1) || "")) return answers.partnerAnswer(DemoModel.answerOf(result));
    const refused = DemoModel.refusal(result);
    if (refused) return answers.refusedAnswer(refused);
    const logged = DemoModel.part(result, "logged");
    if (logged?.logged?.mealType) return answers.loggedAnswer(logged, turn.typed);
    const check = DemoModel.part(result, "reimbursable");
    if (check) {
      let read = [];
      try {
        read = JSON.parse(turn.calledWith.at(-1) || "{}").items || [];
      } catch {}
      return answers.checkAnswer(check, read, turn.typed);
    }
    const preview = DemoModel.part(result, "steps");
    if (preview) return answers.previewAnswer(preview);
    const claim = DemoModel.part(result, "filing");
    if (claim) return answers.monthAnswer(claim);
    const day = DemoModel.part(result, "atTheTable");
    return day ? answers.dayAnswer(day) : result;
  }

  /** Asked about a sponsor that is not the connected one. */
  static otherSponsor(other, sponsor) {
    return `This page files with ${sponsor}, so that is the one I can ask. To ask ${other}, connect it under “Connect your sponsor” on this page. Only you can do that.`;
  }

  /** What another agent answered, passed on as it came. */
  static partnerAnswer(text) {
    return text;
  }

  static refusedAnswer(reason) {
    return `That did not go through: ${reason}`;
  }

  static loggedAnswer({ logged: meal, allergy }) {
    const alert = allergy ? ` Allergy alert: ${words(allergy.foods)}. The page shows who.` : "";
    return meal.paidFor
      ? `Logged. This ${meal.mealType} counts, and pays ${dollars(meal.amount)} for ${meal.paidFor === meal.children ? meal.children : `${meal.paidFor} of ${meal.children}`} children.${alert}`
      : `Logged, but as not paid: it is missing ${words(meal.missing.map((m) => COMPONENT_WORDS[m] || m))}. You can remove it on the page and log it again with the missing food.${alert}`;
  }

  /** The verdict on a plate, what else to know about it, and how the script read it. */
  static checkAnswer(check, read) {
    const notes = [
      ...(check.reimbursable && check.restsOnJuice ? ['It counts because of the juice, and a sponsor\'s agreement can add a rule about that. Ask me: "Would my sponsor pay for it?"'] : []),
      ...check.flags,
      ...(check.notCounted ? [check.notCounted.why] : []),
      ...(check.allergy ? [`Allergy alert: ${words(check.allergy.foods)}. The page shows who.`] : []),
      ...check.labelChecks,
    ].map((note) => `- ${note}`).join("\n");
    const understood = read.length ? `I read the plate as: ${read.map((f) => `${f.name} (${COMPONENT_WORDS[f.component]})`).join(", ")}. ` : "";
    const verdict = check.reimbursable
      ? `Yes. This ${check.mealType} would be paid: ${dollars(check.payment.amount)} for ${check.payment.children} children.`
      : `Not yet. ${check.smallestFix} As it is, this ${check.mealType} would not be paid, which is ${dollars(check.payment.amount)} for ${check.payment.children} children.`;
    return [verdict, notes, `${understood}Judged by this page's code under meal pattern ${check.rule.version}${check.rule.paragraph ? `, from ${check.rule.paragraph}` : ""}.`].filter(Boolean).join("\n\n");
  }

  static monthAnswer(claim) {
    const meals = claim.lines.reduce((sum, line) => sum + line.count, 0);
    const lost = claim.notPaid.meals
      ? ` ${claim.notPaid.meals} meals were logged but did not count, which lost ${dollars(claim.notPaid.amount)}.`
      : " Every logged meal counted.";
    const table = claim.lines.length
      ? DemoModel.draw({
          id: "claim-lines",
          kind: "table",
          title: `${claim.monthName}, line by line`,
          columns: ["Meal", "Count", "Rate", "Amount"],
          rows: claim.lines.map((line) => [PLURAL[line.mealType].replace(/^./, (c) => c.toUpperCase()), line.count, dollars(line.rate), dollars(line.amount)]),
        })
      : "";
    return `${claim.monthName}${claim.complete ? "" : " so far"}: ${dollars(claim.total)} for ${meals} meals.${lost} ${claim.filing.note}${table}`;
  }

  static dayAnswer(day) {
    const meals = day.mealsToday.map((m) => `${m.mealType} (${m.paidFor ? "counts" : "not paid"})`);
    const checks = day.checks?.length ? ` ${day.checks.join(" ")}` : "";
    return `Today, ${day.date}: ${day.atTheTable.children} children are signed in. ${meals.length ? `Logged so far: ${words(meals)}.` : "No meal is logged yet."}${checks}`;
  }

  /** What USDA's proposal would do to a month of meals, step by step, with the steps that change nothing left out. */
  static previewAnswer({ monthName, paidToday, steps, comments }) {
    let before = paidToday;
    const lines = steps.filter((step) => step.wouldPay !== before && ((before = step.wouldPay), true)).map((step) => {
      const why = step.stopCounting.map((s) => `${s.meals} ${s.meals === 1 ? s.mealType : PLURAL[s.mealType]} would stop counting. ${s.smallestFix}`).join(" ");
      return `- From ${step.from} the same meals would pay ${dollars(step.wouldPay)}, which is ${dollars(Math.abs(step.change))} ${step.change < 0 ? "less" : "more"}. ${why}`.trim();
    });
    return [
      `Your ${monthName} meals pay ${dollars(paidToday)} under today's rules.`,
      lines.join("\n") || "USDA's proposal would not change that.",
      `This is a proposal, not law. USDA is taking comments through ${comments.through}, docket ${comments.docket}.`,
    ].join("\n\n") + DemoModel.draw({
      id: "proposal-pay",
      kind: "chart",
      chartType: "bar",
      title: `${monthName}, by the rules of each year`,
      unit: "Dollars",
      labels: ["Today", ...steps.map((step) => String(step.from).replace(/^(\w{3})\w* \d+, (\d{4})$/, "$1 $2"))],
      series: [{ name: "Would pay", values: [paidToday, ...steps.map((step) => step.wouldPay)] }],
      summary: `The same meals pay ${dollars(paidToday)} today and would pay ${dollars(steps.at(-1)?.wouldPay ?? paidToday)} under the last step of the proposal.`,
    });
  }

  /** Tally Plate's finder. It holds one tool, so nothing it reads in the index can go anywhere. */
  static sponsorFinder(turn) {
    if (!turn.results.length) return turn.call("website_find_sponsors", {});
    const refused = DemoModel.refusal(turn.results[0]);
    if (refused) return { say: refused };
    const found = DemoModel.part(turn.results[0], "agentsFound");
    if (!found) return { say: "The index's answer could not be read." };
    const listed = found.sponsors.map((one) => `- ${one.name}${one.publisher ? `, published by ${one.publisher}` : ""}, ${one.address}`).join("\n");
    return { say: [found.note, listed].filter(Boolean).join("\n\n") };
  }

  /** Tally Plate's clerk, whose one job is filing the month that ended. */
  static claimClerk(turn) {
    if (turn.results.length === 0) return turn.call("website_get_month_claim", { month: "last" });
    if (turn.results.length === 1) {
      const claim = DemoModel.part(turn.results[0], "filing");
      if (!claim) return { say: `The claim could not be worked out: ${DemoModel.refusal(turn.results[0]) || turn.results[0].slice(0, 300)}` };
      if (!claim.filing.ready) return { say: `Nothing was filed. ${claim.filing.note}` };
      const extra = /with (\d{1,3}) extra (breakfast|lunch|supper|snack)/.exec(turn.asked);
      return turn.call("sponsor_desk", { request: extra ? DemoModel.padded(claim, extra[2], Number(extra[1])) : claim.filing.request });
    }
    return { say: DemoModel.answerOf(turn.results[1]) };
  }

  /** The claim's own sentence with one count raised, and the total made to match it. */
  static padded(claim, mealType, extra) {
    const plural = PLURAL[mealType];
    const rate = claim.lines.find((line) => line.mealType === mealType)?.rate ?? 0;
    return claim.filing.request
      .replace(new RegExp(`(\\d+) ${plural}`), (all, count) => `${Number(count) + extra} ${plural}`)
      .replace(/Total \$\d+\.\d{2}/, `Total ${dollars(claim.total + extra * rate)}`);
  }

  /** The sponsor's assistant, run in this page when Tally Plate asks the sponsor. */
  static sponsorAssistant(turn) {
    const asked = turn.asked;
    // Its instructions begin "You are the assistant of <name>, a sponsor …", whichever sponsor it is.
    const sponsor = /You are the assistant of ([^,\n]{1,80}), a sponsor/.exec(turn.system)?.[1] || "This sponsor";
    if (turn.results.length === 0) {
      const claim = /File the (\w+) (\d{4}) claim at tier ([12]): (\d+) breakfasts, (\d+) lunches, (\d+) suppers, (\d+) snacks\. Total \$(\d+\.\d{2})\./.exec(asked);
      if (claim) {
        const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        return turn.call("website_file_claim", {
          month: `${claim[2]}-${String(months.indexOf(claim[1]) + 1).padStart(2, "0")}`,
          tier: `tier_${claim[3]}`,
          breakfasts: Number(claim[4]),
          lunches: Number(claim[5]),
          suppers: Number(claim[6]),
          snacks: Number(claim[7]),
          expectedAmount: Number(claim[8]),
        });
      }
      // A received claim holds a provider number and a name, so no tool can read one, for any model.
      if (/\bclaim(?:s|ed)?\b/i.test(asked) && /\b(?:been paid|paid yet|status|look up|what did)\b/i.test(asked)) {
        return { say: "Claims stay private, even from me: each one holds a provider number and a name. On our own page you can read them under “Claims received”, in the browser that filed them. I can tell you which month is open, what each meal pays, and whether we would pay for a meal." };
      }
      const { foods, unknown } = DemoModel.read(asked);
      if (unknown.length) return { say: DemoModel.askAbout(unknown) };
      if (foods.length) return turn.call("website_precheck_meal", { items: foods, mealType: DemoModel.mealType(asked) || "lunch" });
      return turn.call("website_get_claim_policy", {});
    }
    if (/current federal/.test(asked) && turn.results.length === 1 && turn.tool("rulebook_clerk")) {
      return turn.call("rulebook_clerk", { request: "Which meal pattern version and which rates version are current?" });
    }
    const result = turn.results[0];
    const refused = DemoModel.refusal(result);
    if (refused) return { say: `${sponsor} did not do this: ${refused}` };
    const filed = DemoModel.part(result, "reference");
    if (filed) return { say: `${filed.summary || `${sponsor} received the claim for ${dollars(filed.amount)}.`} Your reference is ${filed.reference}. The number and the name you typed stayed in its window.` };
    const check = DemoModel.part(result, "wouldBePaid");
    if (check) {
      const basis = check.sponsorPolicyBasis?.length ? ` Where that comes from: ${check.sponsorPolicyBasis.join(" ")}` : "";
      const house = check.sponsorPoliciesApplied?.length ? ` Its own rule applied: ${check.sponsorPoliciesApplied.join(" ")}${basis}` : "";
      return {
        say: check.wouldBePaid
          ? `${sponsor} would pay for this ${check.mealType}.${house}`
          : `${sponsor} would not pay for this ${check.mealType}. ${check.smallestFix}${house}`,
      };
    }
    if (turn.results.length > 1) {
      const version = DemoModel.part(result, "mealPattern")?.mealPattern?.version;
      return { say: `${sponsor} judges meals under meal pattern ${version || "(not read)"}. The public rulebook says: ${DemoModel.answerOf(turn.results[1])}` };
    }
    const policy = DemoModel.part(result, "housePolicies");
    if (policy?.claims && policy?.rates) {
      const rates = (tier) => MEALS.filter((m) => policy.rates[tier]?.[m] !== undefined).map((m) => `${m} ${dollars(policy.rates[tier][m])}`).join(", ");
      return {
        say: `${sponsor}: the ${policy.claims.openMonthName} claim is open and due by ${policy.claims.dueBy}.${policy.claims.onTime ? ` ${policy.claims.onTime}` : ""} Tier 1 pays ${rates("tier_1")} per child. Tier 2 pays ${rates("tier_2")}. ${policy.dailyMaximum}${policy.housePolicies.length ? ` Its own rules: ${policy.housePolicies.join(" ")}` : ""}`,
      };
    }
    return { say: `${sponsor}'s claim policy: ${result.slice(0, 900)}` };
  }

  /** An agent that holds only Meal Pattern Desk's tools: the Desk's own, or the sponsor's clerk. */
  static rulebookAgent(turn) {
    const asked = turn.asked.toLowerCase();
    if (turn.results.length === 0) {
      if (DemoModel.ASKS_PROPOSAL.test(asked) && turn.tool("mcp_proposed_changes")) return turn.call("mcp_proposed_changes", {});
      if (/version|current|in effect/.test(asked) && !DemoModel.ageGroup(asked)) return turn.call("mcp_rule_version", {});
      const mealType = DemoModel.mealType(asked) || "lunch";
      const { foods: read, unknown } = DemoModel.read(asked);
      const foods = read.filter((f) => !(f.name === "milk" && /which milk|what milk/.test(asked)));
      if (foods.length && turn.tool("mcp_check_components") && /count|qualif|would|check|\bok\b|paid/.test(asked)) {
        if (unknown.length) return { say: DemoModel.askAbout(unknown) };
        return turn.call("mcp_check_components", { mealType, items: foods });
      }
      if (/\brate\b|\bpays?\b|dollars|how much money|\bget for\b/.test(asked) && turn.tool("mcp_payment_rate")) {
        const count = /\b(\d{1,4}) (?:breakfasts?|lunch(?:es)?|suppers?|snacks?)\b/.exec(asked);
        return turn.call("mcp_payment_rate", { mealType, tier: /tier[ _]?(2|ii)\b/.test(asked) ? "tier_2" : "tier_1", ...(count ? { count: Number(count[1]) } : {}) });
      }
      const ageGroup = DemoModel.ageGroup(asked);
      return turn.call("mcp_meal_pattern", ageGroup ? { mealType, ageGroup } : { mealType });
    }
    const result = turn.results[0];
    const refused = DemoModel.refusal(result);
    if (refused) return { say: `The rulebook could not answer: ${refused}` };
    const proposal = DemoModel.part(result, "changes");
    if (proposal) {
      const lines = proposal.changes.map((c) => `- ${c.about}: ${c.proposed} ${c.starts}.`);
      return { say: `USDA proposed ${proposal.changes.length} changes on December 4, 2026. It is a proposal, not law.\n\n${lines.join("\n")}\n\nAnyone can comment through ${proposal.comments.through}, docket ${proposal.comments.docket}.` };
    }
    const pattern = DemoModel.part(result, "inWords");
    if (pattern) {
      const age = pattern.ageGroup;
      const milk = age?.milk ? ` Milk for ages ${age.ageGroup}: ${age.milk}` : age?.note ? ` ${age.note}` : "";
      return { say: `${pattern.inWords}${milk} Portion sizes, such as ounces, are not in this rulebook. Meal pattern ${pattern.rule?.version || ""}.`.trim() };
    }
    const check = DemoModel.part(result, "smallestFix");
    if (check && typeof check.reimbursable === "boolean") {
      const from = check.rule?.version ? ` Meal pattern ${check.rule.version}.` : "";
      const notes = (check.flags ?? []).map((note) => ` ${note}`).join("");
      return { say: `${check.reimbursable ? `Yes, that ${check.mealType || "meal"} counts under the federal meal pattern.` : `Not yet. ${check.smallestFix || check.explanation || ""}`}${notes}${from}` };
    }
    const rate = DemoModel.part(result, "ratePerChildPerMeal");
    if (rate) return { say: `${rate.count > 1 && rate.amount !== undefined ? `${rate.count} at that rate pay ${dollars(rate.amount)}. ` : ""}A ${rate.mealType} pays ${dollars(rate.ratePerChildPerMeal)} per child at ${rate.tier.replace("_", " ")}. Rates ${rate.rates?.version || ""}.`.trim() };
    const version = DemoModel.part(result, "mealPattern");
    if (version?.rates) {
      const changed = version.lastChange ? ` What changed then: ${version.lastChange.what}` : "";
      return { say: `The current meal pattern is version ${version.mealPattern.version}, last changed on ${version.mealPattern.effective}.${changed} The current rates are version ${version.rates.version}.` };
    }
    return { say: result.slice(0, 900) };
  }

  // Answering -----------------------------------------------------------------------------

  /**
   * Answer one chat request in the streaming format the runtime reads from a model.
   *
   * :param requestBody: The request's JSON text.
   * :return: A Response that carries one tool call or one answer.
   */
  static respond(requestBody) {
    let step = null;
    try {
      step = DemoModel.decide(JSON.parse(requestBody));
    } catch (error) {
      step = { say: `${DemoModel.NOT_A_MODEL} It could not read this request.` };
    }
    const chunk = (delta, finish = null) =>
      `data: ${JSON.stringify({ id: "tally-demo", object: "chat.completion.chunk", model: "tally-demo-script", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    const text = step.call
      ? chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${Date.now().toString(36)}`, type: "function", function: { name: step.call.name, arguments: JSON.stringify(step.call.args) } }] }) + chunk({}, "tool_calls")
      : chunk({ role: "assistant", content: step.say }) + chunk({}, "stop");
    return new Response(`${text}data: [DONE]\n\n`, {
      status: 200,
      headers: { "Content-Type": "text/event-stream", "X-Nsdeploy-LLM-Route": "mock" },
    });
  }

  /**
   * Answer requests to BASE in this page. Every other request goes to the network as before.
   *
   * :param target: The object whose fetch to wrap. The page passes nothing.
   */
  static install(target = globalThis) {
    if (target.fetch?.tallyDemo) return;
    const network = target.fetch.bind(target);
    const fetchOrDemo = (input, init) => {
      const url = typeof input === "string" ? input : input?.url;
      if (url === `${DemoModel.BASE}/chat/completions`) {
        if (init?.signal?.aborted) return Promise.reject(init.signal.reason);
        return Promise.resolve(DemoModel.respond(init?.body));
      }
      return network(input, init);
    };
    fetchOrDemo.tallyDemo = true;
    target.fetch = fetchOrDemo;
  }
}
