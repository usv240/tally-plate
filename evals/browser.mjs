// Drives a headless Chrome for the tests in this folder: opens a page, does what a visitor would,
// and looks at the result.
//
// Needs Node 22+ and Chrome. Set CHROME_PATH if Chrome is somewhere unusual.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Where Chrome is on this machine. */
export function chromePath() {
  const found = CHROME.find((path) => path && existsSync(path));
  if (!found) throw new Error("Chrome was not found. Set CHROME_PATH.");
  return found;
}

/**
 * Where a Chrome started with --remote-debugging-port=0 listens. It picks a free port itself and
 * writes it into its profile, so two tests side by side can never drive the same browser.
 */
export async function chromeAddress(profile) {
  for (let i = 0; i < 100; i += 1) {
    await sleep(100);
    try {
      const [port, path] = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n");
      if (path) return `ws://127.0.0.1:${port}${path.trim()}`;
    } catch {
      // Not written yet.
    }
  }
  throw new Error("Chrome did not start.");
}

/** The value after --name on the command line. */
export function argument(name, fallback = null) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
}

/** Hosted sites answer over a longer wire than the ones on this machine, so a run against them waits longer. */
const HOSTED = process.argv.some((word) => word.startsWith("https://"));

export class Browser {
  /**
   * :param limit: Seconds before a run that hangs is stopped.
   * :param shots: A folder for pictures. Without one, shot() does nothing.
   * :param switches: More of Chrome's own switches, such as one that turns a trial feature on.
   */
  static async launch({ limit = 80, shots = null, switches = [] } = {}) {
    const browser = new Browser();
    Object.assign(browser, { shots, next: 1, waiting: new Map(), known: new Set(), replies: new Map(), errors: [] });
    browser.profile = mkdtempSync(join(tmpdir(), "tally-pages-"));
    browser.child = spawn(chromePath(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${browser.profile}`, "--no-first-run", "--hide-scrollbars", ...switches, "about:blank"], { stdio: "ignore" });
    const seconds = limit * (HOSTED ? 6 : 1);
    setTimeout(() => (console.log(`Stopped: over ${seconds} seconds.`), browser.child.kill(), process.exit(1)), seconds * 1000).unref();
    browser.ws = new WebSocket(await chromeAddress(browser.profile));
    await new Promise((resolve, reject) => {
      browser.ws.onopen = resolve;
      browser.ws.onerror = reject;
    });
    browser.ws.onmessage = (event) => browser.hear(JSON.parse(event.data));
    browser.ws.onclose = () => browser.lost();
    return browser;
  }

  /** Chrome went away in the middle of a run: say so now, instead of waiting for answers. */
  lost() {
    if (this.closing) return;
    console.log("Stopped: Chrome closed before the checks were done.");
    process.exit(1);
  }

  hear({ id, result, error, method, params, sessionId }) {
    if (id) {
      const { resolve, reject } = this.waiting.get(id);
      this.waiting.delete(id);
      if (error) reject(new Error(error.message));
      else resolve(result);
    } else if (method === "Fetch.requestPaused") {
      this.replies.get(sessionId)?.(params);
    } else if (method === "Runtime.exceptionThrown") {
      this.errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    } else if (method === "Log.entryAdded" && params.entry.level === "error") {
      this.errors.push(`${params.entry.text} ${params.entry.url || ""}`);
    }
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  async attach(targetId) {
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    this.known.add(targetId);
    const tab = new Tab();
    Object.assign(tab, { browser: this, targetId, sessionId });
    for (const domain of ["Runtime", "Log", "Page"]) await tab.send(`${domain}.enable`);
    return tab;
  }

  /** A new tab with a page in it. A density of 0 keeps the window's own. */
  async open(url, width = 1440, height = 900, density = 1) {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", newWindow: true });
    const tab = await this.attach(targetId);
    await tab.size(width, height, density);
    await tab.send("Page.navigate", { url });
    return tab;
  }

  /** The window that a page opened at an address, once it is there. */
  async window(address, ms = 15000) {
    const end = Date.now() + ms * (HOSTED ? 3 : 1);
    while (Date.now() < end) {
      const { targetInfos } = await this.send("Target.getTargets");
      const found = targetInfos.find(({ type, url, targetId }) => type === "page" && url.startsWith(address) && !this.known.has(targetId));
      if (found) {
        // A new window names its address before it has arrived there. Over a slow wire, a session
        // attached in between is dropped when the page arrives, so attach again until one holds.
        try {
          const tab = await this.attach(found.targetId);
          while (Date.now() < end) {
            if (String(await tab.run("location.href")).startsWith(address)) return tab;
            await sleep(80);
          }
        } catch {
          this.known.delete(found.targetId);
        }
      }
      await sleep(80);
    }
    throw new Error(`No window opened at ${address}.`);
  }

  /** Let pages save files, into this folder. */
  saveInto(folder) {
    return this.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder });
  }

  async close() {
    this.closing = true;
    this.ws?.close();
    this.child.kill();
    await sleep(400);
    try {
      rmSync(this.profile, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // Chrome can hold a file for a moment longer. The folder is a temporary one.
    }
  }
}

/** One tab or window. A selector names the first element it finds. */
class Tab {
  send(method, params = {}) {
    return this.browser.send(method, params, this.sessionId);
  }

  size(width, height, density = 1) {
    return this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: density, mobile: width < 600 });
  }

  /**
   * Answer the page's requests to an address here, so that none of them leaves this machine.
   *
   * :param urlPattern: The address, with * for any text.
   * :param reply: Gets {method, headers, postData} and returns {status, type, body}, or a promise of it.
   */
  async answer(urlPattern, reply) {
    this.browser.replies.set(this.sessionId, async ({ requestId, request }) => {
      const { status = 200, type = "text/plain", body = "" } = await reply(request);
      const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Content-Type": type };
      await this.send("Fetch.fulfillRequest", {
        requestId, responseCode: status, body: Buffer.from(body).toString("base64"),
        responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
      });
    });
    await this.send("Fetch.enable", { patterns: [{ urlPattern }] });
  }

  /** Run code in the page, as part of a visitor's own click. */
  async run(expression) {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }

  /** Wait for code to give something. :return: What it gave. */
  async until(expression, what, ms = 20000) {
    const end = Date.now() + ms * (HOSTED ? 3 : 1);
    while (Date.now() < end) {
      const value = await this.run(expression).catch(() => null);
      if (value) return value;
      await sleep(80);
    }
    throw new Error(`Timed out waiting for ${what}.`);
  }

  async shot(name) {
    const { shots } = this.browser;
    if (!shots) return;
    await sleep(700);
    const { data } = await this.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
    mkdirSync(shots, { recursive: true });
    writeFileSync(join(shots, `${name}.jpg`), Buffer.from(data, "base64"));
  }

  text(selector) {
    return this.run(`document.querySelector(${JSON.stringify(selector)}).innerText`);
  }

  click(selector) {
    return this.run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }

  see(selector) {
    return this.run(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"start",behavior:"instant"})`);
  }

  /** A real press at the middle of a thing on the page, or at a point given from its corner. It reaches into frames. */
  async press(selector, x, y) {
    const box = await this.run(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
    const at = { x: box[0] + (x ?? box[2] / 2), y: box[1] + (y === undefined ? box[3] / 2 : y < 0 ? box[3] + y : y), button: "left", clickCount: 1 };
    for (const type of ["mousePressed", "mouseReleased"]) await this.send("Input.dispatchMouseEvent", { type, ...at });
  }

  /** Choose an option, or type into a field, and say so to the page. */
  set(selector, value) {
    return this.run(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); n.value = ${JSON.stringify(String(value))}; for (const kind of ["input", "change"]) n.dispatchEvent(new Event(kind, { bubbles: true })); })()`);
  }

  /** Ask the page's assistant, as a visitor who types would. */
  ask(words) {
    return this.run(`(() => { const i = document.querySelector("#ns-input"); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#ns-send").click(); })()`);
  }
}

/** Named checks. One that fails does not stop the rest. */
export class Checks {
  results = [];

  async run(what, work) {
    try {
      await work();
      this.results.push([true, what]);
      console.log(`PASS  ${what}`);
    } catch (error) {
      this.fail(what, error);
    }
  }

  fail(what, error) {
    this.results.push([false, what]);
    console.log(`FAIL  ${what}\n        ${String(error.message).slice(0, 400)}`);
  }

  /** Print the count. :return: The exit code. */
  report() {
    const failed = this.results.filter(([ok]) => !ok);
    console.log(`\nResult: ${failed.length ? "FAIL" : "PASS"} (${this.results.length - failed.length} of ${this.results.length} checks).`);
    return failed.length ? 1 : 0;
  }
}
