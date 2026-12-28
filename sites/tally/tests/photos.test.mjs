// The sample photos: what the page's code says about each, how the script that stands in for a model
// answers one, and that every photo served is small and credited.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";

import { SamplePhotos } from "../photos.js";
import { TallyPage } from "../script.js";
import { DemoModel } from "../shared/demo_model.mjs";
import { RULES } from "../shared/rulebook.mjs";
import { checkMeal } from "../shared/rules.mjs";

const NOTE = "\n\n[The visitor attached a photo to this message. The photo itself is not kept.]";
const FRONT = ["website_check_meal", "website_log_meal"].map((name) => ({ type: "function", function: { name } }));
const shown = (text, url) => ({ role: "user", content: [{ type: "text", text }, { type: "image_url", image_url: { url } }] });
const decide = (...messages) => DemoModel.decide({ tools: FRONT, messages: [{ role: "system", content: "instructions" }, ...messages] });
const names = (call) => call.args.items.map(({ name }) => name);

test("one sample lunch is a glass of milk short, and the other is paid", () => {
  const judge = (id) => checkMeal(RULES, { ...SamplePhotos.ALL[id], ageGroups: ["3-5"] });
  assert.deepEqual(judge("finland").missing, ["milk"]);
  assert.equal(judge("usda").reimbursable, true);
});

test("a photo the visitor's model could not read gets the name of one that can", () => {
  SamplePhotos.readers = ["maker/sees"];
  const call = { kind: "model_call", phase: "end", model: "maker/words-only", status: "error" };
  const over = { kind: "run", phase: "end", status: "error" };
  const [row] = SamplePhotos.advice([call, over], true);
  assert.deepEqual(row.links, [{ href: "#photo-note", text: "Choose maker/sees as your model" }]);
  const quiet = (events, sent = true) => assert.deepEqual(SamplePhotos.advice(events, sent), []);
  quiet([call, over], false); // no photo was sent
  quiet([call]); // still working
  quiet([{ ...call, mock: true }, over]); // the script answered
  quiet([{ ...call, model: "maker/sees" }, over]); // it is already the one in use
  quiet([call, { kind: "tool", phase: "end", tool: "website_check_meal" }, over]); // it read the photo
  SamplePhotos.readers = [];
  quiet([call, over]); // no model has been tested
});

test("the script checks a sample photo by the foods written down for it, and says so", () => {
  const url = "data:image/jpeg;base64,U0FNUExF";
  DemoModel.photos.set(url, SamplePhotos.words(SamplePhotos.ALL.finland));
  const asked = shown("Will this lunch be paid?", url);
  const { call } = decide(asked);
  assert.equal(call.name, "website_check_meal");
  assert.deepEqual(names(call), ["fish", "bread", "potatoes", "carrots", "cucumber"]);

  const values = new Map();
  const storage = { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: (k) => values.delete(k) };
  const result = new TallyPage({ storage, now: () => new Date(2026, 11, 23, 12) }).checkMeal(call.args);
  const { say } = decide(asked, { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] }, { role: "tool", tool_call_id: "a", content: JSON.stringify(result) });
  assert.match(say, /[Aa]dd milk/);
  assert.ok(say.endsWith(DemoModel.SAMPLE));

  // Later in the chat only the words are kept, and "add milk" still means that lunch.
  const next = decide({ role: "user", content: `Will this lunch be paid?${NOTE}` }, { role: "assistant", content: say }, { role: "user", content: "Add milk and log it." });
  assert.ok(names(next.call).includes("milk") && names(next.call).includes("fish"), JSON.stringify(next));
});

test("a visitor's own photo stays unread, even with the same words", () => {
  const { call, say } = decide(shown("Will this lunch be paid?", "data:image/jpeg;base64,T1dO"));
  assert.equal(call, undefined);
  assert.match(say, /cannot read a photo/);
});

test("each site's photos are small, and credited on the page and in NOTICE", () => {
  const notice = readFileSync(new URL("../../../NOTICE", import.meta.url), "utf8");
  const sources = { tally: ["yl%C3%A4st%C3%B6", "MyPlate_20210810", "Glass_of_Milk"], sponsor: ["Blood_orange_slice"], desk: ["MyPlate_20210810"] };
  for (const [site, pages] of Object.entries(sources)) {
    const folder = new URL(`../../${site}/`, import.meta.url);
    const page = readFileSync(new URL("index.html", folder), "utf8");
    for (const file of readdirSync(new URL("photos/", folder))) {
      assert.ok(statSync(new URL(`photos/${file}`, folder)).size < 160_000, file);
      assert.ok(notice.includes(file), `NOTICE does not name ${file}`);
    }
    for (const source of pages) {
      const link = `https://commons.wikimedia.org/wiki/File:`;
      assert.match(page, new RegExp(`${link}[^"]*${source}`), `${site}: ${source}`);
      assert.match(notice, new RegExp(`${link}\\S*${source}`), `NOTICE: ${source}`);
    }
  }
});
