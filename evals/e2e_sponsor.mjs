// Makes a new sponsor's desk the way a stranger would, connects it on Tally Plate, and files a claim
// with it. Then files one with Green Gate, the second sponsor that is already online.
//
//   node evals/e2e_sponsor.mjs [--shots <folder>]      the sites on this machine must be running
//   node evals/e2e_sponsor.mjs --tally https://<a> --sponsor https://<b>
//
// The new desk comes from the form on the sponsor's page: it is filled in, downloaded as a zip, unzipped
// and served from an address of its own by the plainest host there is. A hosted page cannot reach an
// address on this machine, so against hosted sites the new desk is made and run, but not connected.
//
// No key is used: the demo script in each page answers its chat.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";

import { Browser, Checks, argument, sleep } from "./browser.mjs";

const TALLY = argument("tally", "http://127.0.0.1:8083");
const SPONSOR = argument("sponsor", "http://localhost:8084");
const HOSTED = TALLY.startsWith("https:");
const GREEN_GATE = `${SPONSOR}/green-gate/`;
/** What must never reach a sponsor's site or its chat: the children, and what she signs with. */
const PRIVATE = /\b(?:Nia|Mateo|Leo|Sam|Ava|Ruby|Rosa|Alvarez)\b|NC-\d{4}/;
const READY = `!!document.querySelector("#ns-input") && /Demo mode/.test(document.querySelector("#assistant-status").textContent)`;

// Files -------------------------------------------------------------------------------------

/** Unzip a file into a folder. :return: The names in it. */
function unzip(file, folder) {
  const packed = readFileSync(file);
  const end = packed.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const names = [];
  let at = packed.readUInt32LE(end + 16);
  for (let left = packed.readUInt16LE(end + 10); left > 0; left -= 1) {
    const [size, nameSize, start] = [packed.readUInt32LE(at + 20), packed.readUInt16LE(at + 28), packed.readUInt32LE(at + 42)];
    const name = packed.toString("utf8", at + 46, at + 46 + nameSize);
    const to = resolve(folder, name);
    assert.ok(to.startsWith(folder + sep), `The zip holds a name outside its own folder: ${name}`);
    const body = start + 30 + packed.readUInt16LE(start + 26);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, inflateRawSync(packed.subarray(body, body + size)));
    names.push(name);
    at += 46 + nameSize;
  }
  return names;
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2" };

/** A host for plain files: a type for each one, and every one open to other sites, as GitHub Pages does it. */
function host(folder) {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://site.invalid");
    const file = resolve(folder, `.${decodeURIComponent(pathname)}${pathname.endsWith("/") ? "index.html" : ""}`);
    if (!file.startsWith(folder + sep) || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "text/plain", "Access-Control-Allow-Origin": "*" }).end(readFileSync(file));
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

// Tally Plate's chat ------------------------------------------------------------------------

const ALLOW = `#ns-msgs .ns-consent-actions button[data-d="allow"]`;
const OPEN = `.ns-action-window button[data-d="open"]`;
const IDLE = `!document.querySelector('.ns-inputbar[data-turn-active="true"]')`;

/** Ask something the sponsor must answer, and agree on the card. :return: {card, answer}, the card's words and what the chat then says. */
async function askSponsor(tally, words) {
  const { card } = await askAndAllow(tally, words);
  return { card, answer: await settled(tally) };
}

async function askAndAllow(tally, words) {
  await tally.run(`window.heard = document.querySelector("#ns-msgs").innerText.length`);
  await tally.ask(words);
  await tally.until(`!!document.querySelector('${ALLOW}')`, "the card that asks first");
  const card = await tally.run(`document.querySelector('${ALLOW}').closest(".ns-consent").innerText`);
  await tally.click(ALLOW);
  return { card };
}

/** What the chat has said since the last question, once the agents have finished. */
async function settled(tally) {
  await sleep(150);
  await tally.until(`${IDLE} && !document.querySelector('${ALLOW}')`, "the agents to finish", 40000);
  return tally.run(`document.querySelector("#ns-msgs").innerText.slice(window.heard)`);
}

/** File last month's claim, and sign it in the sponsor's own window. :return: {card, form, answer}. */
async function file(tally, site) {
  const { card } = await askAndAllow(tally, "File last month's claim with my sponsor.");
  let form = "";
  // On a busy machine the page opens the window once just to read what the sponsor shares, and then again to file.
  for (let tries = 0; tries < 2 && !form; tries += 1) {
    await tally.until(`!!document.querySelector('${OPEN}')`, "the button that opens the sponsor's window", 30000);
    await tally.click(OPEN);
    const signing = await browser.window(`${site}bridge/`);
    form = await signing.until(`document.querySelector("#write-providerNumber") && document.body.innerText`, "the claim to sign", 12000).catch(() => "");
    if (!form) continue;
    const number = form.match(/NC-\d{4}/)[0];
    await signing.set("#write-providerNumber", number);
    await signing.set("#write-signature", "Rosa Alvarez");
    await signing.shot(`sponsor-window-${new URL(site).port || "hosted"}`);
    await signing.run(`document.querySelector("form").requestSubmit()`);
  }
  return { card, form, answer: await settled(tally) };
}

/** The claims a sponsor's own page lists, in the same browser. */
async function received(site) {
  const page = await browser.open(site);
  await page.until(`document.querySelectorAll("#rate-rows tr").length === 4`, "the sponsor's page");
  await sleep(200);
  return page.run(`[...document.querySelectorAll("#received-rows [data-reference]")].map((claim) => claim.innerText)`);
}

// The run -----------------------------------------------------------------------------------

const folder = mkdtempSync(join(tmpdir(), "tally-sponsor-"));
const browser = await Browser.launch({ shots: argument("shots") });
const checks = new Checks();
let site;
let server;

try {
  await browser.saveInto(folder);
  await checks.run("The form shows a new sponsor's site and its answer while it is filled in, and hands the site over as one zip file.", async () => {
    const page = await browser.open(`${SPONSOR}/`);
    await page.until(`document.querySelector("#kit-form").dataset.ready === "true" && document.querySelector(".kit-name b")?.textContent === "Green Gate"`, "the form");
    await page.set("#kit-name", "Cedar Fork Food Program");
    await page.set("#kit-place", "Boone, North Carolina");
    await page.click('.swatch[aria-label="Yellow"]');
    await page.set("#kit-foods", "cornbread");
    await page.set("#kit-as", "grain");
    await page.set("#kit-day", "10");
    assert.match(await page.text("#kit-view"), /Cedar Fork[\s\S]*Boone, North Carolina[\s\S]*by the 10th[\s\S]*cornbread[\s\S]*Not yet\.[\s\S]*Demo\. Cedar Fork Food Program is fictional/);
    await page.see("#kit");
    await page.shot("sponsor-kit");
    await page.click("#kit-download");
    const said = await page.until(`(() => { const t = document.querySelector("#kit-said").innerText; return /whole site/.test(t) ? t : ""; })()`, "the zip");
    const zip = join(folder, "cedar-fork.zip");
    for (let i = 0; i < 100 && !existsSync(zip); i += 1) await sleep(50);
    const names = unzip(zip, join(folder, "site"));
    assert.equal(names.length, Number(said.match(/(\d+) files/)[1]));
    // About ten seconds after it starts, Chrome fetches a package of its own (its first bytes are "Cr24"),
    // on a blank page too, and it lands in whichever folder downloads go to. It is not from the site.
    const chromesOwn = (name) => name.endsWith(".crdownload") || (name !== "site" && readFileSync(join(folder, name)).subarray(0, 4).toString("latin1") === "Cr24");
    assert.deepEqual(readdirSync(folder).filter((name) => !chromesOwn(name)).sort(), ["cedar-fork.zip", "site"]);
  });

  await checks.run("Unzipped onto a host for plain files, the site runs, and its assistant answers by its own rule.", async () => {
    server = await host(join(folder, "site"));
    site = `http://127.0.0.1:${server.address().port}/`;
    const page = await browser.open(site);
    await page.until(READY, "the new sponsor's assistant");
    assert.match(await page.run("document.title"), /^Cedar Fork Food Program/);
    await page.shot("sponsor-made");
    await page.ask("Would you pay for a lunch of milk, chicken, cornbread, green beans and orange slices?");
    const said = await page.until(`(() => { const t = document.querySelector("#ns-msgs").innerText; return /would (?:not )?pay for this lunch/.test(t) ? t : ""; })()`, "its answer");
    assert.match(said, /Cedar Fork Food Program would not pay for this lunch\.[\s\S]*cornbread/i);
  });

  const tally = await browser.open(`${TALLY}/`);
  await tally.until(READY, "Tally's assistant");

  if (!HOSTED) {
    await checks.run("Pasted into Tally Plate, its address is found and connected, in its own colors.", async () => {
      await tally.set("#sponsor-address", site.slice("http://".length, -1));
      await tally.run(`document.querySelector("#sponsor-form").requestSubmit()`);
      await tally.until(`/Cedar Fork Food Program is connected/.test(document.querySelector("#sponsor-said").textContent)`, "the connection");
      const panel = await tally.run(`(() => { const on = document.querySelectorAll(".program.on"); return JSON.stringify([on.length, on[0].innerText, on[0].style.getPropertyValue("--its-ground")]); })()`);
      assert.match(panel, /^\[1,"Cedar Fork\s*\S*Food Program/);
      assert.match(panel, /#f3c846/);
      await tally.see("#your-sponsor");
      await tally.shot("tally-new-sponsor");
    });
    await checks.run("The agents now ask that sponsor: the card names it by its address, and its own rule decides.", async () => {
      const { card, answer } = await askSponsor(tally, "Would my sponsor pay for a lunch of milk, chicken, cornbread, green beans and orange slices?");
      assert.ok(card.includes(new URL(site).host), card);
      assert.doesNotMatch(card, /Cedar Fork|Wren Hill/, "A site must not choose the name on the card.");
      assert.match(answer, /Cedar Fork Food Program would not pay for this lunch\.[\s\S]*cornbread/i);
      const juice = await askSponsor(tally, "Would my sponsor pay for a lunch of milk, chicken, brown rice, green beans and apple juice?");
      assert.match(juice.answer, /Cedar Fork Food Program would pay for this lunch/);
    });
    await checks.run("Last month's claim is signed in that sponsor's own window and is on its own list, with nothing private in the chat.", async () => {
      const { card, form, answer } = await file(tally, site);
      assert.doesNotMatch(card, PRIVATE);
      assert.match(form, /came straight from the meal log on your page/);
      const reference = answer.match(/Your reference is ([A-Z]{2,4}-\d{4}-\d{2}-0001)\./)?.[1];
      assert.ok(reference, answer);
      assert.doesNotMatch(answer, PRIVATE);
      const list = await received(site);
      assert.equal(list.length, 1);
      assert.ok(list[0].includes(reference));
    });
  }

  await checks.run("One press connects Green Gate, which turns down a hot dog lunch that the federal rules pay for.", async () => {
    await tally.run(`[...document.querySelectorAll(".program button")].find((button) => button.textContent === "Connect Green Gate").click()`);
    const { card, answer } = await askSponsor(tally, "Would Green Gate pay for a lunch of milk, a hot dog, brown rice, green beans and orange slices?");
    assert.match(card, /Green Gate Food Program/);
    assert.ok(card.includes(new URL(GREEN_GATE).host), card);
    assert.match(answer, /Green Gate Food Program would not pay for this lunch\.[\s\S]*hot dog or a sausage/);
  });
  await checks.run("Its claim is signed in Green Gate's window and is on Green Gate's list alone, though Wren Hill shares its address.", async () => {
    const { form, answer } = await file(tally, GREEN_GATE);
    assert.match(form, /Green Gate/);
    assert.match(answer, /Green Gate Food Program received the \w+ \d{4} claim for \$\d+\.\d{2}\.[\s\S]*Your reference is GG-\d{4}-\d{2}-0001\./);
    assert.equal((await received(GREEN_GATE)).length, 1);
    assert.equal((await received(`${SPONSOR}/`)).length, 0);
  });
  await checks.run("The page counted what each sponsor was asked, apart, and found no name in any of it.", async () => {
    const rows = await tally.run(`[...document.querySelectorAll("#ledger-rows .on")].map((row) => row.textContent).join(" | ")`);
    assert.match(rows, /Green Gate Food Program/);
    assert.doesNotMatch(rows, /Wren Hill/, "Wren Hill was asked nothing in this run.");
    if (!HOSTED) assert.ok(rows.includes(new URL(site).host), rows);
    assert.equal(await tally.text("#ledger-count"), "0");
    await tally.see("#ledger");
    await tally.shot("tally-two-sponsors");
  });
  await checks.run("No page raised an error or asked for a missing file.", async () => assert.deepEqual([...new Set(browser.errors)], []));
} catch (error) {
  checks.fail("The run came to its end.", error);
} finally {
  await browser.close();
  server?.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(checks.report());
