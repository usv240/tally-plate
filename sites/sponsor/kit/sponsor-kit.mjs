// Makes a new sponsor's desk from this one: the same site and the same agents, with another sponsor's
// name, look, homes, rules and dates. README.md in this folder says how to use it.
//
// It works on files in memory and touches no document and no disk, so the form on the page (form.js),
// the command line (new_sponsor.mjs) and the tests all build with this one module.
import { SPONSOR as TEMPLATE } from "../js/sponsor.js";
import { SponsorStore } from "../js/sponsor-store.js";
import { agentCard, agentEntry, catalog, sponsorAgent } from "./cards.mjs";
import { TEMPLATE_COLORS, TEMPLATE_MARK, colorProblem, icon, iconFile, markOf, sheet } from "./look.mjs";

export const MEALS = ["breakfast", "lunch", "supper", "snack"];

/** The parts of a lunch, the food the example uses for each, and how a page asks for one. */
export const PARTS = {
  milk: { food: "milk", pick: "a milk", as: "the milk" },
  meat_alt: { food: "chicken", pick: "a meat", as: "the meat" },
  grain: { food: "brown rice", pick: "a grain", as: "the grain" },
  vegetable: { food: "green beans", pick: "a vegetable", as: "a vegetable" },
  fruit: { food: "orange slices", pick: "a fruit", as: "the fruit" },
};

const NAME = /^[\p{L}\p{N}][\p{L}\p{N} &'.-]*$/u;
const PLACE = /^[\p{L}\p{N}][\p{L}\p{N} &'.,-]*$/u;
const SENTENCE = /^[^<>"\\{}`$]+$/;
const FOOD = /^\p{L}[\p{L} -]*$/u;

const tidy = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "");
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words.join(""));
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A web address with no trailing slash, or null when it is not one. A site may sit in a folder of its host. */
export function address(text) {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return /^https?:$/.test(url.protocol) && !url.search && !url.hash && !url.username ? url.href.replace(/\/$/, "") : null;
}

/**
 * The rule that some foods do not count, in the words the page shows.
 *
 * :param foods: Their names, such as ["hot dogs", "sausages"].
 * :param as: The part of the meal they would fill: a key of PARTS.
 */
export const foodRule = (foods, as) => ({
  text: `${capital(list(foods))} do not count as ${PARTS[as].as} at lunch or supper.`,
  meals: ["lunch", "supper"],
  setAside: { foods, as },
});

/** The example lunch as a question names it, with one of its two choices. */
export const lunchOf = ({ example }, choice) => list([...example.foods, example.choices[choice]].map((food) => food.name));

/** A lunch that shows what the first rule does: the food it sets aside, then one that is paid for. */
function exampleFor([rule]) {
  const { component, foods, as } = rule?.setAside ?? {};
  const part = foods && Object.hasOwn(PARTS, as) ? as : "fruit";
  if (component && component !== "juice" && !foods) return TEMPLATE.example;
  return {
    foods: Object.entries(PARTS).filter(([name]) => name !== part).map(([name, { food }]) => ({ name: food, component: name })),
    pick: PARTS[part].pick,
    choices: [foods && part === as ? { name: foods[0], component: part } : { name: "apple juice", component: "juice" }, { name: PARTS[part].food, component: part }],
  };
}

/** Fill in whatever a sponsor's file leaves out. */
export function complete(given = {}) {
  const name = tidy(given.name);
  const short = tidy(given.short) || tidy(name.replace(/\b(?:child care |family )?food program\b.*$/i, "")) || name;
  const rules = given.rules ?? [];
  return {
    name,
    short,
    slug: plain(short).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
    place: tidy(given.place),
    about: tidy(given.about) || TEMPLATE.about,
    // Labelled a demo unless its maker says it is their own organization.
    fictional: given.fictional !== false,
    reference: tidy(given.reference).toUpperCase() || plain(short).split(" ").map((word) => word.replace(/[^a-z]/gi, "").charAt(0)).join("").toUpperCase().slice(0, 4).padEnd(2, "S"),
    onTimeDay: given.onTimeDay ?? null,
    colors: { ...TEMPLATE_COLORS, ...given.colors },
    mark: given.mark ?? markOf(short),
    homes: given.homes?.length ? given.homes : TEMPLATE.homes,
    rules,
    example: given.example ?? exampleFor(rules),
  };
}

/**
 * What must change before this sponsor can have a desk.
 *
 * :param sponsor: From complete().
 * :return: A list of {field, message}, empty when all is well.
 */
export function problems(sponsor) {
  const found = [];
  const need = (ok, field, message) => ok || found.push({ field, message });
  const { name, short, slug, place, about, reference, onTimeDay, colors, mark, homes, rules, example } = sponsor;
  need(name.length >= 3 && name.length <= 60 && NAME.test(name), "name", "Give the sponsor's name in 3 to 60 letters, such as Green Gate Food Program.");
  need(short.length <= 24 && NAME.test(short) && slug, "short", "Give a short name of up to 24 letters, for the page's header.");
  need(place.length >= 2 && place.length <= 60 && PLACE.test(place), "place", "Say where the sponsor is, such as Asheville, North Carolina.");
  need(about.length >= 10 && about.length <= 200 && SENTENCE.test(about), "about", "Say what the sponsor does in one plain sentence of up to 200 letters.");
  need(/^[A-Z]{2,5}$/.test(reference), "reference", "Start claim references with 2 to 5 letters, such as GG.");
  need(onTimeDay === null || (Number.isInteger(onTimeDay) && onTimeDay >= 1 && onTimeDay <= 28), "onTimeDay", "Give the day of the month as a whole number from 1 to 28, or leave it out.");
  const color = colorProblem(colors);
  need(!color, "colors", color);
  need(Array.isArray(mark) && mark.length === 5 && mark.every((n) => Number.isInteger(n) && n >= 30 && n <= 100), "mark", "Give the mark five heights, each a whole number from 30 to 100.");
  need(
    homes.length <= 20 && homes.every((home) => /^[A-Z0-9-]{3,12}$/.test(home?.number) && NAME.test(tidy(home.home)) && /^tier_[12]$/.test(home.tier) && Number.isInteger(home.enrolled) && home.enrolled >= 1 && home.enrolled <= 50),
    "homes",
    "Each home needs a number such as NC-0417, a name, tier_1 or tier_2, and how many children are enrolled.",
  );
  const sound = (rule) =>
    typeof rule?.text === "string" && rule.text.length >= 10 && rule.text.length <= 200 && SENTENCE.test(rule.text) &&
    Array.isArray(rule.meals) && rule.meals.length > 0 && rule.meals.every((meal) => MEALS.includes(meal)) &&
    (rule.setAside?.foods
      ? rule.setAside.foods.length > 0 && rule.setAside.foods.length <= 20 && rule.setAside.foods.every((food) => typeof food === "string" && food.length <= 40 && FOOD.test(food)) && Object.hasOwn(PARTS, rule.setAside.as)
      : [...Object.keys(PARTS), "juice"].includes(rule.setAside?.component));
  // A rule may say where it comes from: a real sponsor's published manual.
  const words = (text, most) => typeof text === "string" && text.length >= 3 && text.length <= most && SENTENCE.test(text);
  const sourced = ({ source, note }) =>
    (note === undefined || words(note, 200)) &&
    (source === undefined ||
      (words(source.from, 120) && words(source.document, 120) && words(source.quote, 120) && (source.note === undefined || words(source.note, 200)) &&
        typeof source.url === "string" && source.url.startsWith("https://") && address(source.url) !== null));
  need(Array.isArray(rules) && rules.every((rule) => !sound(rule) || sourced(rule)), "rules", "A rule's source needs who it is from, the document, a short quote and an https address.");
  need(Array.isArray(rules) && rules.length <= 5 && rules.every(sound), "rules", "Each rule needs its words, the meals it covers, and what it sets aside: one component, or a list of foods and the part of the meal they would fill.");
  if (found.length) return found;
  // The page shows the example twice, and its second choice is the lunch this sponsor does pay for.
  const { ok, wouldBePaid } = new SponsorStore({ sponsor }).precheckMeal({ items: [...(example?.foods ?? []), example?.choices?.[1]], mealType: "lunch" });
  need(ok && wouldBePaid && example.choices.length === 2, "example", "The example lunch needs four foods and two choices, and the second choice must make a lunch this sponsor pays for.");
  return found;
}

// The page ----------------------------------------------------------------------------------

/** The words on the page that belong to one sponsor, by their data-kit name. A pair sets an attribute. */
export function wordsOf(sponsor) {
  const { name, short, place, about, fictional, colors, homes, rules, example } = sponsor;
  const [first, second] = example.choices.map((choice) => choice.name);
  const agreement = "belongs in the agreement between a home and its sponsor, which the State agency writes or approves.";
  const words = short.split(" ");
  const endings = { 1: ["Pays", "For", "Good", "Meals"], 2: ["Pays", "Good", "Meals"], 3: ["Pays", "Well"], 4: ["Pays"] };
  const strokes = endings[words.length] && words.every((word) => word.length <= 8) ? [...words, ...endings[words.length]] : ["We", "Pay", "For", "Good", "Meals"];
  return {
    description: ["content", `${name}, a ${fictional ? "fictional " : ""}sponsor of family child care homes on the federal food program: claim deadlines, payment rates, meal rules and how each claim it receives is checked.`],
    "theme-color": ["content", colors.ground],
    about: `${about} ${place}.`,
    "note-name": fictional ? "Demo" : "Trial",
    note: fictional
      ? `${name} and the homes on this page are fictional. No claim filed here reaches a real sponsor, and claims are kept only in this browser.`
      : `The homes on this page are examples. A claim signed here is kept only in this browser until ${short} connects its own records.`,
    "ask-first": `Would you pay with ${first}?`,
    "ask-second": `And with ${second}?`,
    "first-home": tidy(homes[0].home.replace(/\b(?:family |home )*(?:child ?care|day ?care|home care)\b.*$/i, "")) || homes[0].home,
    "rules-lead": !rules.length
      ? "A meal that meets the federal meal pattern is paid."
      : `A meal meets the federal meal pattern first. Then ${rules.length === 1 ? "a rule from our agreement with each home applies" : "the rules from our agreement with each home apply"}.`,
    "rules-tip": ["data-tip", `${rules.length ? "A rule like this" : "A sponsor's own rule"} ${agreement}${!rules.length ? " This sponsor adds none." : fictional ? " Each one says under it where it comes from." : ""} A home that asks before lunch finds out in time.`],
    "two-heading": rules.length ? "One lunch, two answers" : "One lunch, checked twice",
    example: `${capital(list(example.foods.map((food) => food.name)))}, with ${example.pick} you pick:`,
    "choice-first": capital(first),
    "choice-second": capital(second),
    foot: { html: strokes.map((word) => `<span>${escape(word)}</span>`).join("") },
    made: fictional ? `${short} is a made-up sponsor, here to show two sites' agents working together.` : `${short} is trying this desk. Its own records are not connected yet.`,
  };
}

/** Put words into the one element named by data-kit, or into one of its attributes. */
function fill(html, key, value) {
  const marker = `data-kit="${key}"`;
  const at = html.indexOf(marker);
  if (at < 0 || html.indexOf(marker, at + 1) >= 0) throw new Error(`The page needs exactly one ${marker}.`);
  const open = html.lastIndexOf("<", at);
  const close = html.indexOf(">", at) + 1;
  if (Array.isArray(value)) {
    const [attribute, text] = value;
    const tag = html.slice(open, close).replace(new RegExp(`(\\s${attribute}=")[^"]*"`), (all, start) => `${start}${escape(text)}"`);
    return html.slice(0, open) + tag + html.slice(close);
  }
  const end = html.indexOf(`</${/^<(\w+)/.exec(html.slice(open))[1]}>`, close);
  return html.slice(0, close) + (value.html ?? escape(value)) + html.slice(end);
}

/** Take out what stands between <!-- name --> and <!-- /name -->, or only the two marks. */
function block(html, name, keep) {
  return html.replace(new RegExp(`<!-- ${name} -->([\\s\\S]*?)<!-- /${name} -->`, "g"), (all, inside) => (keep ? inside : ""));
}

/** The page for one sponsor, from the template's page with its names already changed. */
function page(html, sponsor, withCards) {
  let text = block(block(block(html, "kit", false), "here", false), "cards", withCards);
  for (const [key, value] of Object.entries(wordsOf(sponsor))) text = fill(text, key, value);
  // What the blocks leave behind is an empty line.
  return text.replace(/^[ \t]+\n/gm, "");
}

// The files ---------------------------------------------------------------------------------

/** The site's own text files. The runtime, the shared rules and the shared look are the same for all. */
const OWN_TEXT = /^(?!(?:runtime|shared|ui)\/).+\.(?:html|css|m?js|json|hocon)$/;

const PAGE_POLICY = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-src 'self' https:; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
const PUBLIC_FILES = ["agent-manifest.json", "sponsor_desk.network.json", "links.json", "agent-mcp.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];

/** The headers other sites' agents need, in the form Netlify and Cloudflare Pages read. */
const headersFile = (withCards) => `${[
  ...[...PUBLIC_FILES, ...(withCards ? [".well-known/agent-card.json", ".well-known/ai-catalog.json"] : [])].map((path) => `/${path}\n  Access-Control-Allow-Origin: *`),
  "/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
  `/\n  Content-Security-Policy: ${PAGE_POLICY}`,
  `/index.html\n  Content-Security-Policy: ${PAGE_POLICY}`,
].join("\n")}\n`;

function readme({ name, short, fictional }, { site, tally }) {
  return `# ${name}: a sponsor's desk that AI agents can use

A website with its own assistant. Another site's agent can ask it which month is open for claims, what each meal pays, and whether it would pay for a certain lunch. It can also hand over a month's claim, which the provider checks and signs in this site's own window.
${fictional ? `\n${name} is made up, and every page says so.\n` : ""}
Made with the sponsor kit of Tally Plate. These are plain files: there is nothing to install and no server to run.

## Look at it on your computer

In this folder: \`npx http-server . -p 8086 --cors\`, then open the address it prints.

## Put it online

Any web host for plain files works, and each of these has a free plan:

- **Netlify**: drag this folder onto https://app.netlify.com/drop ([its guide](https://docs.netlify.com/deploy/create-deploys/)).
- **Cloudflare Pages**: in the dashboard, create a Pages project and drop this folder on it ([its guide](https://developers.cloudflare.com/pages/get-started/direct-upload/)).
- **GitHub Pages**: push this folder to a public repository and turn Pages on. That suits a demo or a trial, because [GitHub's rules](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) do not let Pages run a business.

\`_headers\` lets other sites' agents read this site's public files on the first two. GitHub Pages allows that by itself.
${site ? "" : `
Then build it again with its address (\`--origin\`, or the address field on the form). That adds the agent card and the catalog, so agent directories such as the NANDA Index can list it.
`}
## Connect it to Tally Plate

Open ${tally}, go to "Connect your sponsor", and paste this site's address. From then on the provider's assistant asks ${short}, and claims open in your window. Any agent site may read its public policy and pre-check a meal. Only Tally Plate's address may file a claim: it is named in \`bridge/claim-window.js\`.

## Before it takes real claims

This copy keeps claims in the browser of whoever signs them. Three functions in \`js/sponsor-store.js\` are where your own records go:

- \`submit()\` keeps a signed claim. Send it to your own server there.
- \`findProvider()\` looks a home up in \`js/sponsor.js\`. Ask your own server instead, and take the example homes out.
- \`detailErrors()\` checks the home, the tier and the count of meals before a claim is taken. Your server must check them again.

The page's words, dates, rules and colours are in \`sponsor.json\`. Build again from it to change them, or edit \`js/sponsor.js\`.

## Which rules belong here

List a rule only if it is in your agreement with your homes. The State agency writes that agreement or approves yours: [7 CFR 226.18(b)](https://www.ecfr.gov/current/title-7/section-226.18). USDA's optional best practices, such as serving whole fruit more often than juice, cannot be a reason to refuse payment: [memo CACFP 15-2016](https://www.cacfp.org/assets/pdf/2016.June.30_Optional_Best_Practices_to_Further_Improve_Nutrition_in_the_CACFP_Meal_Pattern+cacfp.org/).

The federal meal pattern and rates are in \`shared/rulebook.mjs\`, with their version and source.
`;
}

/**
 * Build a new sponsor's site from this one's files.
 *
 * :param files: This site's files as pairs of path and content, a string or bytes. kit/files.json lists them.
 * :param given: The new sponsor, as in kit/green-gate.json.
 * :param options.site: The address the new site will have, with no trailing slash. Its agent card and
 *     catalog need it. Without one they are left out.
 * :param options.addresses: Pairs of an address in these files and the one to put in its place.
 * :param options.tally: Where Tally Plate is, for the README.
 * :return: The new site's files, a Map of path to content.
 * :raises RangeError: When the sponsor's details need a change, with the reasons.
 */
export async function build(files, given, { site = "", addresses = [], tally = "Tally Plate" } = {}) {
  const sponsor = complete(given);
  const found = problems(sponsor);
  if (found.length) throw new RangeError(found.map(({ message }) => message).join(" "));
  // One pass, longest first, so a new name that holds the old one is not changed twice.
  const swaps = new Map([
    [lunchOf(TEMPLATE, 0), lunchOf(sponsor, 0)],
    [lunchOf(TEMPLATE, 1), lunchOf(sponsor, 1)],
    [TEMPLATE.name, sponsor.name],
    [TEMPLATE.short, sponsor.short],
    [TEMPLATE.slug, sponsor.slug],
    ...addresses,
  ]);
  const known = new RegExp([...swaps.keys()].sort((a, b) => b.length - a.length).map((words) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const decoder = new TextDecoder();
  const out = new Map();
  for (const [path, content] of files) {
    if (path.startsWith("kit/") || /^\.well-known\/(?:agent-card|ai-catalog)\.json$/.test(path)) continue;
    if (!OWN_TEXT.test(path)) {
      out.set(path, content);
      continue;
    }
    const text = (typeof content === "string" ? content : decoder.decode(content)).replace(known, (words) => (path.endsWith(".html") ? escape(swaps.get(words)) : swaps.get(words)));
    out.set(path, path === "index.html" ? page(text, sponsor, Boolean(site)) : text);
  }
  const { ink, ground } = sponsor.colors;
  out.set("js/sponsor.js", `// Everything that makes this sponsor itself. The rest of the site is the same for every sponsor.\nexport const SPONSOR = ${JSON.stringify(sponsor, null, 2)};\n`);
  out.set("sponsor.json", `${JSON.stringify(sponsor, null, 2)}\n`);
  out.set("styles.css", out.get("styles.css") + sheet({ ink, ground }, sponsor.mark));
  out.set("ui/favicon.svg", icon({ ink, ground }, sponsor.mark));
  out.set("favicon.ico", iconFile({ ink, ground }, sponsor.mark));
  // The look is in the manifest too, so a provider's page can show this sponsor in its own colours.
  const theme = [["primary", TEMPLATE_COLORS.ink, ink], ["ground", TEMPLATE_COLORS.ground, ground], ["mark", TEMPLATE_MARK, sponsor.mark]];
  const written = (value) => JSON.stringify(value).replaceAll(",", ", ");
  out.set("agent-manifest.json", theme.reduce((text, [name, old, value]) => text.replace(`"${name}": ${written(old)}`, () => `"${name}": ${written(value)}`), out.get("agent-manifest.json")));
  if (site) {
    const agent = sponsorAgent(sponsor);
    const publisher = { name: sponsor.name, url: `${site}/` };
    out.set(".well-known/agent-card.json", agentCard(agent, site, publisher));
    out.set(".well-known/ai-catalog.json", catalog(agent, site, [await agentEntry(agent, site, publisher)]));
  }
  out.set("_headers", headersFile(Boolean(site)));
  out.set(".nojekyll", "");
  out.set("README.md", readme(sponsor, { site, tally }));
  return out;
}
