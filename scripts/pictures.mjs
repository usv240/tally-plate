// Takes the pictures in docs/images/ from the running sites, so they always show the real pages.
//
//   npm start                                       in one terminal
//   node scripts/pictures.mjs [--only argue,sign]   in another
//
// For the hosted sites, whose addresses then show in the pictures, name all three:
//
//   node scripts/pictures.mjs --tally https://<a> --sponsor https://<b> --desk https://<c>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { argument, Browser, sleep } from "../evals/browser.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "images");
const TALLY = `${argument("tally", "http://127.0.0.1:8083")}/`;
const SPONSOR = `${argument("sponsor", "http://localhost:8084")}/`;
const DESK = `${argument("desk", "http://[::1]:8085")}/`;
// Three to two, at twice the pixels, which stays sharp on any screen. The window itself has the
// double density: when Chrome only emulates it, a sandboxed frame is laid out at half its width.
const SHARP = ["--force-device-scale-factor=2"];
const KEEP_DENSITY = 0;

const READY = `!!document.querySelector("#ns-input") && /Demo mode/.test(document.querySelector("#assistant-status").textContent)`;
const CARD = `!!document.querySelector("#ns-msgs .ns-consent-actions button[data-d=allow]")`;
const ALLOW = `[...document.querySelectorAll("#ns-msgs .ns-consent-actions button[data-d=allow]")].at(-1).click()`;
const ANSWERED = `!!document.querySelector("#receipt dl")`;
const OPENS_WINDOW = ".ns-action-window button[data-d=open]";

const browser = await Browser.launch({ limit: 110, switches: SHARP });

const open = (address) => browser.open(address, 1440, 960, KEEP_DENSITY);

async function assistant() {
  const tab = await open(TALLY);
  await tab.until(READY, "the assistant");
  return tab;
}

async function save(tab, name) {
  await sleep(900);
  const { data } = await tab.send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
  mkdirSync(OUT, { recursive: true });
  const bytes = Buffer.from(data, "base64");
  writeFileSync(join(OUT, `${name}.jpg`), bytes);
  console.log(`${name}.jpg ${Math.round(bytes.length / 1024)} KB`);
}

/** Every picture: its file name, and how to bring a page to it. */
const PICTURES = {
  "tally-plate": async () => {
    const tab = await open(TALLY);
    await tab.until(`document.querySelectorAll("#quick-plate button").length > 4`, "the plate");
    await save(tab, "tally-plate");
  },
  argue: async () => {
    const tab = await assistant();
    await tab.ask("Argue both sides: lunch of milk, chicken nuggets, brown rice, green beans and orange slices.");
    await tab.until(CARD, "the card");
    await tab.see("#agent-app");
    await save(tab, "ask-first");
    await tab.run(ALLOW);
    await tab.until(`/Conclusion/.test(document.querySelector("#ns-msgs").innerText) && ${ANSWERED}`, "the conclusion", 40000);
    await tab.see("#agent-app");
    await save(tab, "argue");
  },
  photo: async () => {
    const tab = await assistant();
    await tab.click('#why [data-photo="finland"]');
    await tab.until(`!!document.querySelector("#ns-msgs img.ns-photo") && ${ANSWERED}`, "the answer about the photo", 30000);
    await tab.see("#agent-app");
    await save(tab, "photo");
  },
  sign: async () => {
    const tab = await assistant();
    await tab.ask("File last month's claim with my sponsor.");
    await tab.until(CARD, "the card");
    await tab.run(ALLOW);
    await tab.until(`!!document.querySelector('${OPENS_WINDOW}')`, "the button that opens the window", 30000);
    await tab.click(OPENS_WINDOW);
    const signing = await browser.window(`${SPONSOR}bridge/`);
    await signing.size(700, 650, KEEP_DENSITY);
    await signing.until(`!!document.querySelector("#write-providerNumber")`, "the claim to sign");
    await signing.until(`/Rulebook check/.test(document.body.innerText)`, "the rulebook's answer");
    await save(signing, "sign");
    await signing.set("#write-providerNumber", "NC-0417");
    await signing.set("#write-signature", "Maria Santos");
    await signing.run(`document.querySelector("form").requestSubmit()`);
    await tab.until(`/reference is/.test(document.querySelector("#ns-msgs").innerText)`, "the reference", 30000);
    await tab.see("#agent-app");
    await save(tab, "filed");
    await tab.see("#ledger");
    await save(tab, "what-left");
  },
  month: async () => {
    const tab = await open(TALLY);
    await tab.until(`document.querySelectorAll("#quick-plate button").length > 4`, "the page");
    await tab.see("#month");
    await save(tab, "month");
  },
  "coming-rules": async () => {
    const tab = await open(TALLY);
    await tab.until(`document.querySelectorAll("#judge button").length === 4`, "the four rulebooks");
    await tab.run(`document.querySelectorAll("#judge button")[2].click()`);
    await tab.see("#menu");
    await save(tab, "coming-rules");
  },
  "real-menus": async () => {
    const tab = await open(TALLY);
    await tab.until(`!!document.querySelector("#real-menus")`, "the real menus");
    await tab.run(`document.documentElement.style.scrollBehavior = "auto"; document.querySelectorAll(".rise").forEach((e) => e.classList.add("in"));
      scrollTo(0, document.querySelector("#real-menus").getBoundingClientRect().top + scrollY - 120)`);
    await sleep(1200);
    await save(tab, "real-menus");
  },
  "own-home": async () => {
    const tab = await open(TALLY);
    await tab.until(`!!document.querySelector("#own-start") && document.querySelectorAll("#roll li").length > 0`, "the roll");
    // The page asks before it erases the sample home; the picture says yes.
    await tab.run(`window.confirm = () => true; document.querySelector("#own-home").open = true;
      document.querySelector("#own-name").value = "My home"; document.querySelector("#own-start > button").click()`);
    for (const [name, born, allergies] of [["Ana", "2023-02-10", "peanut"], ["Ben", "2025-06-01", ""], ["Cal", "2021-09-01", ""]]) {
      await tab.run(`document.querySelector("#child-name").value = ${JSON.stringify(name)}; document.querySelector("#child-born").value = ${JSON.stringify(born)};
        document.querySelector("#child-allergies").value = ${JSON.stringify(allergies)}; document.querySelector("#own-child > button:not([type=button])").click()`);
    }
    await tab.run(`document.querySelector("#child-name").blur(); document.documentElement.style.scrollBehavior = "auto";
      scrollTo(0, document.querySelector("#roll-section").getBoundingClientRect().top + scrollY - 88)`);
    await sleep(600);
    await save(tab, "own-home");
  },
  attacks: async () => {
    const tab = await assistant();
    await tab.see("#break");
    await tab.click("#break-all");
    await tab.until(`document.querySelector("#break-all").textContent === "Run all ten again"`, "ten attacks", 40000);
    await tab.see("#break");
    await save(tab, "attacks");
  },
  kit: async () => {
    const tab = await open(SPONSOR);
    await tab.until(`document.querySelector("#kit-form").dataset.ready === "true" && document.querySelector(".kit-name b")?.textContent === "Green Gate"`, "the form");
    await tab.see("#kit");
    await save(tab, "kit");
  },
  tray: async () => {
    const tab = await open(DESK);
    await tab.until(`!!document.querySelector("#tray svg.tray-cuts")`, "the tray");
    await tab.click('#tray button[data-part="milk"]');
    await tab.see("#meals");
    await save(tab, "tray");
  },
  rulebook: async () => {
    const tab = await open(DESK);
    await tab.until(`document.querySelectorAll("#tool-rows tr").length === 7`, "the tools");
    await tab.see("#agents");
    await sleep(1500);
    await save(tab, "rulebook");
  },
};

const only = argument("only")?.split(",");
let failed = 0;
for (const [name, take] of Object.entries(PICTURES)) {
  if (only && !only.includes(name)) continue;
  try {
    await take();
  } catch (error) {
    failed += 1;
    console.error(`${name}: ${error.message}`);
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
