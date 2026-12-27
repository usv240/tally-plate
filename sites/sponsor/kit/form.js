// "Make your own desk": a form that describes a sponsor, shows its site as it is typed, and hands the
// whole site over as a zip file. sponsor-kit.mjs builds it, here in the browser. Nothing typed is sent.
import { SPONSOR } from "../js/sponsor.js";
import { SponsorStore, monthName, ordinal } from "../js/sponsor-store.js";
import { RULES } from "../shared/rulebook.mjs";
import { tallyOf } from "../shared/rules.mjs";
import { buildTally, download, el } from "../ui/ui.js";
import { tones } from "./look.mjs";
import { address, build, complete, foodRule, lunchOf, problems } from "./sponsor-kit.mjs";
import { zip } from "./zip.mjs";

const TALLY = "http://127.0.0.1:8083/";
const find = (selector) => document.querySelector(selector);
const field = (name) => find(`#kit-${name}`);
const foodsOf = (text) => [...new Set(text.toLowerCase().split(/,|\band\b/).map((food) => food.replace(/\s+/g, " ").trim()).filter(Boolean))];

/** Which part of the form a problem belongs to. What the form does not ask comes from the name or the rule. */
const PLACE_OF = { name: "name", short: "name", reference: "name", mark: "name", about: "name", homes: "name", place: "place", colors: "colors", rules: "rules", example: "rules", onTimeDay: "onTimeDay" };

class KitForm {
  /** What a file held that the form has no field for: a mark, homes, a sentence about the sponsor. */
  static kept = {};
  /** The rules a file held, used as they are until the visitor changes them here. */
  static rules = null;
  /** Whether the visitor has changed the form. */
  static touched = false;

  static async start() {
    KitForm.tally = buildTally(tallyOf(RULES, "lunch").map(({ name }) => name), "Paid");
    find(".kit-answer").append(KitForm.tally);
    field("day").append(...Array.from({ length: 28 }, (_, at) => new Option(`Until the ${ordinal(at + 1)}, for payment that month`, at + 1)));
    const form = field("form");
    form.addEventListener("input", KitForm.onInput);
    form.addEventListener("change", KitForm.onChange);
    form.addEventListener("submit", KitForm.onDownload);
    form.addEventListener("click", (event) => {
      const swatch = event.target.closest(".swatch");
      if (!swatch) return;
      field("ink").value = swatch.dataset.ink;
      field("ground").value = swatch.dataset.ground;
      KitForm.draw();
      KitForm.showProblems(["colors"]);
    });
    field("open").addEventListener("click", () => field("file").click());
    field("file").addEventListener("change", KitForm.onFile);
    new MutationObserver(KitForm.draw).observe(document.documentElement, { attributeFilter: ["data-theme"] });
    KitForm.draw();
    // The example is a file like any other, so it opens the way a visitor's own does.
    const example = await fetch(new URL("green-gate.json", import.meta.url)).then((reply) => (reply.ok ? reply.json() : null), () => null);
    // A visitor who has already started typing keeps what they typed.
    if (example && !KitForm.touched) KitForm.load(example);
    form.dataset.ready = "true";
  }

  // The form ---------------------------------------------------------------------------------

  /** The sponsor the form describes now. */
  static read() {
    const kind = field("rule").value;
    const made = { none: () => [], juice: () => SPONSOR.rules, foods: () => [foodRule(foodsOf(field("foods").value), field("as").value)] };
    return complete({
      ...KitForm.kept,
      name: field("name").value,
      place: field("place").value,
      colors: { ink: field("ink").value, ground: field("ground").value },
      onTimeDay: Number(field("day").value) || null,
      fictional: !field("own").checked,
      rules: KitForm.rules ?? made[kind](),
    });
  }

  /** Put a sponsor's file into the form. */
  static load(given) {
    const { name, place, colors, onTimeDay, fictional, rules, ...rest } = complete(given);
    // Only what the file itself says is kept. The rest is worked out again as the form changes.
    KitForm.kept = Object.fromEntries(Object.entries(rest).filter(([key]) => given[key] !== undefined && key !== "slug"));
    KitForm.rules = rules;
    field("name").value = name;
    field("place").value = place;
    field("ink").value = colors.ink;
    field("ground").value = colors.ground;
    field("day").value = onTimeDay ?? "";
    field("own").checked = !fictional;
    const [first] = rules;
    field("rule").value = !first ? "none" : first.setAside?.foods ? "foods" : "juice";
    if (first?.setAside?.foods) {
      field("foods").value = first.setAside.foods.join(", ");
      field("as").value = first.setAside.as;
    }
    KitForm.draw();
  }

  static onInput(event) {
    KitForm.touched = true;
    // A new name has a new mark, short name and homes of its own. A new rule replaces the file's.
    if (event.target === field("name")) KitForm.kept = {};
    if ([field("rule"), field("foods"), field("as")].includes(event.target)) KitForm.rules = null;
    KitForm.draw();
  }

  /** A field is judged when the visitor leaves it, not while they type. */
  static onChange(event) {
    const place = event.target.closest("[data-field]")?.dataset.field;
    if (place) KitForm.showProblems([place]);
  }

  static async onFile() {
    const [file] = field("file").files;
    field("file").value = "";
    if (!file) return;
    try {
      const given = JSON.parse(await file.text());
      const [problem] = problems(complete(given));
      if (problem) return KitForm.say(`${file.name} needs a change first. ${problem.message}`);
      KitForm.load(given);
      KitForm.showProblems();
      KitForm.say(`Opened ${file.name}. Change anything, then download the site again.`);
    } catch {
      KitForm.say(`${file.name} is not a sponsor file. Open the sponsor.json from a site you downloaded here.`);
    }
  }

  /**
   * Write each problem under its own part of the form.
   *
   * :param places: The parts to judge. All of them when left out.
   * :return: The first field that needs a change, or null.
   */
  static showProblems(places = ["name", "place", "colors", "rules", "onTimeDay", "address"]) {
    const found = problems(KitForm.read()).map(({ field: name, message }) => [PLACE_OF[name], message]);
    if (field("address").value.trim() && !address(field("address").value.trim())) found.push(["address", "Give the whole address, such as https://green-gate.example.org."]);
    let first = null;
    for (const place of places) {
      const box = find(`#kit-form [data-field="${place}"]`);
      const words = found.find(([at]) => at === place)?.[1];
      const input = box.querySelector("input:not([type=color]), select, .swatch");
      let line = box.querySelector(".field-error");
      if (!words) {
        line?.remove();
        input.removeAttribute("aria-describedby");
        continue;
      }
      if (!line) {
        line = el("p", undefined, "field-error");
        line.id = `kit-${place}-error`;
        box.append(line);
      }
      line.textContent = words;
      input.setAttribute("aria-describedby", line.id);
      first ??= input;
    }
    return first;
  }

  // The site as it is now ----------------------------------------------------------------------

  static draw() {
    const sponsor = KitForm.read();
    field("these").hidden = field("rule").value !== "foods";
    for (const swatch of document.querySelectorAll(".swatch")) {
      swatch.setAttribute("aria-pressed", String(swatch.dataset.ink === sponsor.colors.ink && swatch.dataset.ground === sponsor.colors.ground));
    }
    const wrong = new Set(problems(sponsor).map((problem) => problem.field));
    const view = field("view");
    if (!wrong.has("colors")) {
      const { light, dark } = tones(sponsor.colors);
      for (const [name, value] of Object.entries(document.documentElement.dataset.theme === "dark" ? dark : light)) view.style.setProperty(name, value);
    }
    view.querySelector(".kit-name b").textContent = sponsor.short;
    view.querySelector(".kit-about").textContent = `${sponsor.about} ${sponsor.place}.`;
    view.querySelectorAll(".hill-glyph i").forEach((stroke, at) => (stroke.style.height = `${sponsor.mark[at]}%`));
    view.querySelectorAll(".kit-strokes i").forEach((stroke, at) => stroke.style.setProperty("--h", `${sponsor.mark[at]}%`));
    view.querySelector(".kit-strokes").style.setProperty("--last", sponsor.mark.at(-1) / 100);
    view.querySelector(".kit-note").textContent = sponsor.fictional
      ? `Demo. ${sponsor.name} is fictional, and every page of its site says so.`
      : `Trial. A claim signed here stays in the browser until ${sponsor.short} connects its own records.`;
    // The answers below come from the code the new site will run, with this sponsor's own rule.
    if (wrong.has("rules") || wrong.has("example")) return;
    const store = new SponsorStore({ sponsor });
    const { claims } = store.policy();
    view.querySelector(".kit-dates").textContent = claims.onTime ?? `The claim for ${claims.openMonthName} is open until ${monthName(claims.dueBy.slice(0, 7)).split(" ")[0]} ${Number(claims.dueBy.slice(8))}.`;
    const answer = store.precheckMeal({ items: [...sponsor.example.foods, sponsor.example.choices[0]], mealType: "lunch" });
    view.querySelector(".kit-ask").textContent = `“Would you pay for a lunch of ${lunchOf(sponsor, 0)}?”`;
    view.querySelector(".kit-verdict").textContent = answer.wouldBePaid ? "Yes. Every part is on the plate." : `Not yet. ${answer.smallestFix}`;
    tallyOf(RULES, "lunch", answer.missing).forEach(({ filled }, at) => KitForm.tally.children[at].classList.toggle("on", filled));
    KitForm.tally.lastElementChild.classList.toggle("on", answer.wouldBePaid);
  }

  static say(text, ...more) {
    field("said").replaceChildren(el("p", text), ...more);
  }

  // The download -------------------------------------------------------------------------------

  /** This site's own files, which the new one is made from. Read once, six at a time. */
  static files() {
    KitForm.template ??= (async () => {
      const read = async (path) => {
        const reply = await fetch(new URL(path, import.meta.url));
        if (!reply.ok) throw new Error(path);
        return reply;
      };
      const names = await (await read("files.json")).json();
      const files = [];
      const queue = names.entries();
      const worker = async () => {
        for (const [at, name] of queue) files[at] = [name, new Uint8Array(await (await read(`../${name}`)).arrayBuffer())];
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      return files;
    })();
    KitForm.template.catch(() => (KitForm.template = null));
    return KitForm.template;
  }

  static async onDownload(event) {
    event.preventDefault();
    const wrong = KitForm.showProblems();
    if (wrong) {
      wrong.focus();
      return KitForm.say("One part of the form needs a change before the site can be made.");
    }
    const button = field("download");
    button.disabled = true;
    button.textContent = "Packing your site…";
    try {
      const sponsor = KitForm.read();
      const site = address(field("address").value.trim()) ?? "";
      const made = await build(await KitForm.files(), sponsor, { site, tally: TALLY });
      const packed = await zip(made);
      const name = `${sponsor.slug}.zip`;
      download(name, packed, "application/zip");
      const steps = el("ul", undefined, "ticks");
      const online = el("li", "Unzip it and put the folder on a web host for plain files. README.md inside names three free ones.");
      const card = el("li", site ? `Put it at ${site}. Its agent card and catalog name that address.` : "Once it has an address, come back and add it here. The site then gets its agent card and catalog.");
      const link = el("a", "Tally Plate");
      link.href = `${TALLY}#your-sponsor`;
      const connect = el("li", "Connect it on ");
      connect.append(link, `. A provider's assistant can then ask ${sponsor.short}, and claims open in your window.`);
      steps.append(online, card, connect);
      KitForm.say(`${name} is your whole site: ${made.size} files, ${Math.round(packed.length / 1024)} KB.`, steps);
    } catch {
      KitForm.say("The site's files could not be read just now. Check the connection, then press the button again.");
    } finally {
      button.disabled = false;
      button.textContent = "Download my site";
    }
  }
}

KitForm.start();
