// Measures all the text a visitor can see against what is behind it, in the light and the dark
// theme, and fails on anything under WCAG AA: 4.5 to 1, or 3 to 1 for large text. Every fold is
// open, and the assistant has been used, so cards, answers and the developer view are measured too.
//
//   node evals/contrast.mjs                      the sites on this machine must be running
//   node evals/contrast.mjs --tally https://<a> --sponsor https://<b> --desk https://<c>
import assert from "node:assert/strict";

import { Browser, Checks, argument, sleep } from "./browser.mjs";

const TALLY = argument("tally", "http://127.0.0.1:8083");
const SPONSOR = argument("sponsor", "http://localhost:8084");
const DESK = argument("desk", "http://[::1]:8085");

const CARD = `#ns-msgs .ns-consent-actions button[data-d="allow"]`;
const OPEN_WINDOW = `.ns-action-window button[data-d="open"]`;
const READY = `!!document.querySelector("#ns-input") && /Demo mode/.test(document.querySelector("#assistant-status").textContent)`;

/** Runs in the page. :return: A line for each piece of text that is too faint: its ratio, its size and where it is. */
function faintText() {
  /** A computed colour as [red, green, blue, alpha]. */
  const read = (colour) => {
    const [r = 0, g = 0, b = 0, a = 1] = (colour.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
    return colour.startsWith("color(srgb") ? [r * 255, g * 255, b * 255, a] : [r, g, b, a];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const light = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  /** What is behind an element: every fill on the way up, until one covers the rest. */
  const behind = (element) => {
    const fills = [];
    for (let node = element; node && fills.at(-1)?.[3] !== 1; node = node.parentElement) {
      // A stroke of a tally is filled by its ::before.
      if (/\b(stroke|strike)\b/.test(node.getAttribute("class") ?? "") && node.classList.contains("on")) fills.push(read(getComputedStyle(node, "::before").backgroundColor));
      const fill = read(getComputedStyle(node).backgroundColor);
      if (fill[3] > 0 && fills.at(-1)?.[3] !== 1) fills.push(fill);
    }
    return fills.reduceRight((under, fill) => over(fill, under), [255, 255, 255, 1]);
  };
  const lines = new Set();
  const measure = (element, words, style = getComputedStyle(element)) => {
    let shown = 1;
    for (let node = element; node; node = node.parentElement) shown *= Number(getComputedStyle(node).opacity);
    const ground = behind(element);
    const [r, g, b, a] = read(style.color);
    const found = ratio(over([r, g, b, a * shown], ground), ground);
    const size = parseFloat(style.fontSize);
    const enough = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    if (found < enough) lines.add(`${found.toFixed(2)} at ${Math.round(size)}px: "${words.replace(/\s+/g, " ").slice(0, 40)}" in ${element.closest("[id]")?.id ?? element.tagName}`);
  };
  const seen = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !element.closest(":disabled, svg, script, style, noscript");
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const { nodeValue, parentElement } = walk.currentNode;
    if (!nodeValue.trim() || !parentElement || !seen(parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    const { width, height } = range.getBoundingClientRect();
    if (width > 2 && height > 2) measure(parentElement, nodeValue.trim());
  }
  for (const field of document.querySelectorAll("input:not([type=checkbox], [type=color], [type=file]), textarea, select")) {
    if (!seen(field) || field.getBoundingClientRect().width < 3) continue;
    const empty = !field.value && field.placeholder;
    measure(field, empty ? field.placeholder : field.value || "(a field)", empty ? getComputedStyle(field, "::placeholder") : undefined);
  }
  return [...lines];
}

const browser = await Browser.launch({ limit: 110 });
const checks = new Checks();

/** Check what a tab shows now, in one theme and then in the other. */
function readable(what, tab) {
  return checks.run(`${what}: all text reads well in light and in dark.`, async () => {
    const faint = [];
    for (const theme of ["light", "dark"]) {
      await tab.run(`document.documentElement.dataset.theme = "${theme}"`);
      await sleep(900); // the strokes and the colours take up to 760 ms to change
      // Four tabs share one Chrome, and a tab behind the others can still be half way. Take each change to its end.
      await tab.run(`document.getAnimations().filter((one) => one instanceof CSSTransition).forEach((one) => one.finish())`);
      faint.push(...(await tab.run(`(${faintText})()`)).map((line) => `${theme}: ${line}`));
    }
    if (faint.length) throw new Error(faint.join("\n        "));
  });
}

/** Open a page, let its entrances play, and open every fold. */
async function opened(address, ready = READY) {
  const tab = await browser.open(address, 1280, 900);
  await tab.until(ready, `${address} to be ready`, 30000);
  const height = await tab.run(`document.documentElement.scrollHeight`);
  for (let y = 0; y < height; y += 700) {
    await tab.run(`scrollTo({ top: ${y}, behavior: "instant" })`);
    await sleep(60);
  }
  await tab.run(`document.querySelectorAll("details").forEach((fold) => { fold.open = true; })`);
  return tab;
}

async function tally() {
  const tab = await opened(`${TALLY}/`);
  await tab.click("#break-all");
  await tab.until(`/^10 of 10 stopped/.test(document.querySelector("#break-score").textContent)`, "the attacks", 30000);
  await readable("Tally Plate, with every fold open and all ten attacks run", tab);
  await tab.click('.prompts [data-ask^="Argue both sides"]');
  await tab.until(`!!document.querySelector('${CARD}')`, "the card that asks first");
  await readable("The card that asks before another site is contacted", tab);
  await tab.click(CARD);
  await tab.until(`/Conclusion/.test(document.querySelector("#ns-msgs").innerText)`, "the conclusion", 40000);
  await tab.ask("Will milk, crackers and apple slices be paid?");
  await tab.until(`document.querySelectorAll("#agent-app .ns-w-choice").length >= 2`, "the drawn choice");
  await tab.click("#ns-devtoggle");
  await readable("Two agents' answers, a drawn choice, the receipt and the run's log", tab);
  await tab.click("#start-tour");
  await readable("The guided tour", tab);
}

async function sponsor() {
  const tab = await opened(`${SPONSOR}/`);
  await tab.click(".prompts [data-ask]");
  await tab.until(`/steps/.test(document.querySelector("#receipt").innerText)`, "the sponsor's answer");
  await readable("Wren Hill, with every fold open and one answer", tab);
  await readable("Green Gate", await opened(`${SPONSOR}/green-gate/`));
}

async function desk() {
  const tab = await opened(`${DESK}/`);
  await tab.click("#make-key");
  await tab.until(`!/will show here/.test(document.querySelector("#api").innerText)`, "the rulebook key");
  await tab.click("#api-run");
  await tab.until(`!document.querySelector("#api-answer").hidden`, "the live request");
  await tab.click(".prompts [data-ask]");
  await tab.until(`/steps/.test(document.querySelector("#receipt").innerText)`, "the rulebook's answer");
  await readable("Meal Pattern Desk, with a live tool call, a live request and one answer", tab);
}

async function claimWindow() {
  const tab = await browser.open(`${TALLY}/`, 1280, 900);
  await tab.until(READY, "Tally's assistant", 30000);
  await tab.ask("File last month's claim with my sponsor.");
  await tab.until(`!!document.querySelector('${CARD}')`, "the card that asks first");
  await tab.click(CARD);
  // On a busy machine the page opens the window once only to read what the sponsor shares, and then again to sign.
  for (let tries = 0, signing = null; tries < 2 && !signing; tries += 1) {
    await tab.until(`!!document.querySelector('${OPEN_WINDOW}')`, "the button that opens the sponsor's window", 30000);
    await tab.click(OPEN_WINDOW);
    const opened = await browser.window(`${SPONSOR}/bridge/`);
    signing = await opened.until(`!!document.querySelector("#write-providerNumber")`, "the claim to sign", 12000).catch(() => null);
    if (signing) await readable("The sponsor's own window, where a claim is signed", opened);
    else assert.equal(tries, 0, "the claim to sign");
  }
}

try {
  const parts = { "Tally Plate": tally, "the sponsors": sponsor, "the Desk": desk, "the claim window": claimWindow };
  await Promise.all(Object.entries(parts).map(([name, run]) => run().catch((error) => checks.fail(`The checks of ${name} ran to the end.`, error))));
} finally {
  await browser.close();
}
process.exit(checks.report());
