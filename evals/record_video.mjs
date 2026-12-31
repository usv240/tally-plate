// Records the demo video's footage from the live sites, with no sound, for a person to speak over.
// It follows submission/video.md, shows a ring on each thing before it is pressed, follows the
// sponsor's own window while the claim is signed, and writes an MP4 at 1920 x 1080 plus a list
// of when each scene starts. Waits for the agents and for pages to load are cut: two seconds of
// each show, then the result.
//
//   node evals/record_video.mjs --out <folder> [--tally <origin>] [--sponsor <origin>] [--desk <origin>]
//
// Needs Chrome and ffmpeg. No key: the page's own script answers, and the page says so.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Browser, argument, sleep } from "./browser.mjs";

const TALLY = argument("tally", "https://d1bza2f3po9ywo.cloudfront.net");
const SPONSOR = argument("sponsor", "https://d16m9p98cgbxru.cloudfront.net");
const DESK = argument("desk", "https://d1gj9po1mr91do.cloudfront.net");
const OUT = argument("out", "video");
const READY = `!!document.querySelector("#ns-input") && /Demo mode|connected/.test(document.querySelector("#assistant-status").textContent)`;
const LAST_BOT = `([...document.querySelectorAll("#ns-msgs .ns-msg.bot:not(.ns-consent)")].map((m) => m.innerText).pop() ?? "")`;
const IDLE = `document.querySelector(".ns-inputbar")?.dataset.turnActive !== "true"`;
const REFERENCE = String.raw`/WH-\d{4}-\d{2}-\d{4}/`;

mkdirSync(OUT, { recursive: true });
const frames = join(OUT, "frames");
rmSync(frames, { recursive: true, force: true });
mkdirSync(frames);

const browser = await Browser.launch({ limit: 900 });

// Warm the sponsor's bridge in the same profile, so the take does not wait on a first load.
{
  const warm = await browser.open(`${TALLY}/`, 1280, 720);
  await warm.until(READY, "the warm-up page", 90000);
  await warm.ask("Argue both sides: lunch of milk, chicken nuggets, brown rice, green beans and orange slices.");
  await warm.until(`!!document.querySelector("#ns-msgs .ns-consent-actions")`, "the warm-up card", 90000);
  await warm.click('#ns-msgs .ns-consent-actions button[data-d="allow"]');
  await warm.until(`/conclusion/i.test(${LAST_BOT}) && ${IDLE}`, "the warm-up answer", 150000);
  await warm.send("Page.close").catch(() => {});
}

// 1280 x 720 at 1.5 gives 1920 x 1080 frames with text large enough to read on a phone.
const tab = await browser.open("about:blank", 1280, 720, 1.5);
const shots = [];
const filming = new Set();
const original = browser.ws.onmessage;
browser.ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.method === "Page.screencastFrame" && filming.has(message.sessionId)) {
    const { data, sessionId } = message.params;
    const file = join(frames, `${String(shots.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    shots.push({ file, at: Date.now() });
    browser.send("Page.screencastFrameAck", { sessionId }, message.sessionId).catch(() => {});
    return;
  }
  original(event);
};

/**
 * Each frame with how long it shows: until the next frame or the next cut, by the clock here, so a
 * still screen keeps its whole hold. The last frame, while filming, runs to now.
 */
function durations() {
  const out = [];
  shots.forEach((shot, i) => {
    if (shot.cut) return;
    const next = shots[i + 1];
    out.push({ file: shot.file, seconds: ((next?.at ?? Date.now()) - shot.at) / 1000 });
  });
  return out;
}
const film = async (target) => {
  filming.add(target.sessionId);
  await target.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
};
const stop = async (target) => {
  await target.send("Page.stopScreencast").catch(() => {});
  filming.delete(target.sessionId);
  shots.push({ cut: true, at: Date.now() });
};
/** Wait for something without filming the wait: two seconds of it show, then the result. */
async function cut(on, wait, shown = 2000) {
  await sleep(shown);
  await stop(on);
  await wait();
  await film(on);
}

const scenes = [];
const scene = (name) => {
  const at = durations().reduce((sum, one) => sum + one.seconds, 0);
  scenes.push(`${String(Math.floor(at / 60))}:${String(Math.floor(at % 60)).padStart(2, "0")}  ${name}`);
  console.log(scenes.at(-1));
};
const smooth = (on, selector, offset = 0) => on.run(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); scrollTo({ top: n.getBoundingClientRect().top + scrollY + ${offset}, behavior: "smooth" }); })()`);
/** A ring on the thing, a moment to see it, then the press. */
async function press(on, selector, script = null) {
  const node = script ?? `document.querySelector(${JSON.stringify(selector)})`;
  await on.run(`(() => { const n = ${node}; n.scrollIntoView({ block: "center", behavior: "smooth" }); n.style.outline = "4px solid #c2410c"; n.style.outlineOffset = "4px"; })()`);
  await sleep(1100);
  await on.run(`(() => { const n = ${node}; n.click(); setTimeout(() => { n.style.outline = ""; n.style.outlineOffset = ""; }, 500); })()`);
}
async function type(on, selector, words) {
  for (let i = 1; i <= words.length; i += 1) {
    await on.set(selector, words.slice(0, i));
    await sleep(60);
  }
}
const chip = (pattern) => `[...document.querySelectorAll("[data-ask]")].find((b) => ${pattern}.test(b.textContent))`;
const toEnd = `(() => { const m = document.querySelector("#ns-msgs"); m.scrollTo({ top: m.scrollHeight, behavior: "smooth" }); })()`;

await tab.send("Page.navigate", { url: `${TALLY}/` });
await tab.until(READY, "the page", 90000);
await tab.run("scrollTo(0, 0)");
await sleep(1500);
await film(tab);

scene("The first screen: a lunch, one part short");
await sleep(6000);
scene("Orange slices: the lunch pays $19.86");
await press(tab, null, `[...document.querySelectorAll("#quick-plate .chip")].find((c) => c.textContent === "Orange slices")`);
await tab.until(`/19\\.86/.test(document.querySelector("#hero-verdict").textContent)`, "the paid lunch");
await sleep(6500);

scene("Argue both sides of a nugget lunch: the card, then Allow");
await smooth(tab, "#assistant", -8);
await sleep(1200);
await press(tab, null, chip("/Argue both sides/"));
await cut(tab, () => tab.until(`!!document.querySelector("#ns-msgs .ns-consent-actions")`, "the card", 90000));
await tab.run(`document.querySelector("#ns-msgs .ns-consent-actions").scrollIntoView({ block: "center", behavior: "smooth" })`);
await sleep(3500);
await press(tab, '#ns-msgs .ns-consent-actions button[data-d="allow"]');
await cut(tab, () => tab.until(`/conclusion/i.test(${LAST_BOT}) && ${IDLE}`, "the conclusion", 150000));
scene("The conclusion, with the line that names the source");
await tab.run(toEnd);
await sleep(9000);

scene("File last month's claim: Allow, then the sponsor's own window");
await press(tab, null, chip("/^File last month/"));
await cut(tab, () => tab.until(`!!document.querySelector("#ns-msgs .ns-consent-actions")`, "the claim's card", 90000));
await tab.run(`document.querySelector("#ns-msgs .ns-consent-actions").scrollIntoView({ block: "center", behavior: "smooth" })`);
await sleep(3000);
await press(tab, '#ns-msgs .ns-consent-actions button[data-d="allow"]');
await cut(tab, () => tab.until(`!!document.querySelector('.ns-action-window button[data-d="open"]')`, "the Open button", 90000));
await tab.run(`document.querySelector('.ns-action-window button[data-d="open"]').scrollIntoView({ block: "center", behavior: "smooth" })`);
await sleep(1500);
await press(tab, `.ns-action-window button[data-d="open"]`);
await sleep(1000);
await stop(tab);
const win = await browser.window(SPONSOR, 30000);
await win.size(1280, 720, 1.5);
await win.until(`!!document.querySelector("#write-providerNumber")`, "the sponsor's claim form", 30000);
await sleep(1500);
await film(win);
await sleep(3500);
await win.run(`document.querySelector("#write-providerNumber").scrollIntoView({ block: "center", behavior: "smooth" })`);
await sleep(800);
await type(win, "#write-providerNumber", "NC-0417");
await type(win, "#write-signature", "R. Alvarez");
await sleep(1200);
await win.run(`document.querySelector("form").requestSubmit()`);
await sleep(3500);
await stop(win);
await tab.until(`${REFERENCE}.test(${LAST_BOT})`, "the reference in the chat", 90000);
await film(tab);
await tab.run(toEnd);
await sleep(4500);

scene("Test your menu against the new rules, then Draft my comment");
await smooth(tab, "#menu", -8);
await sleep(5000);
await press(tab, "#draft-comment");
await tab.until(`!document.querySelector("#comment").hidden`, "the drafted comment");
await smooth(tab, "#comment", -160);
await sleep(5000);

scene("Try to break it: all ten attacks");
await smooth(tab, "#break", -8);
await sleep(1500);
await press(tab, "#break-all");
await cut(tab, () => tab.until(`/^10 of 10 stopped/.test(document.querySelector("#break-score").textContent)`, "the ten attacks", 90000), 3000);
await sleep(4500);

scene("The receipt under an answer");
await smooth(tab, "#receipt", -40);
await sleep(7000);

scene("Meal Pattern Desk: the rulebook over MCP");
await stop(tab);
await tab.send("Page.navigate", { url: `${DESK}/` });
await tab.until(`document.readyState === "complete"`, "the Desk", 60000);
await sleep(2500);
await tab.run(`document.querySelector("#agents").scrollIntoView({ block: "start", behavior: "instant" })`);
await sleep(800);
await film(tab);
await sleep(7000);

scene("Close: back to Tally Plate's first screen");
await stop(tab);
await tab.send("Page.navigate", { url: `${TALLY}/` });
await tab.until(READY, "the page", 90000);
await tab.run("scrollTo(0, 0)");
await sleep(1000);
await film(tab);
await sleep(5000);
scene("End");
await stop(tab);
await sleep(300);
await browser.close();

const kept = durations();
const list = kept.map(({ file, seconds }) => `file '${file.replaceAll("\\", "/")}'\nduration ${seconds.toFixed(3)}`);
list.push(`file '${kept.at(-1).file.replaceAll("\\", "/")}'`);
writeFileSync(join(OUT, "frames.txt"), `${list.join("\n")}\n`);
const video = join(OUT, "tally-plate-footage.mp4");
const made = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(OUT, "frames.txt"), "-vf", "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-movflags", "+faststart", video], { stdio: "inherit" });
if (made.status !== 0) process.exit(1);
writeFileSync(join(OUT, "scenes.txt"), `${scenes.join("\n")}\n`);
rmSync(frames, { recursive: true, force: true });
rmSync(join(OUT, "frames.txt"), { force: true });
console.log(`Wrote ${video} and scenes.txt (${kept.length} frames, ${kept.reduce((s, k) => s + k.seconds, 0).toFixed(1)} s).`);
process.exit(0);
