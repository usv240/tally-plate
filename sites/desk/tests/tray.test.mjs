// The school lunch that comes apart: what it pays with each part gone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { trayAnswer } from "../tray.js";

const PARTS = ["milk", "meat_alt", "grain", "vegetable", "fruit"];

test("the whole tray pays the lunch rate, and any part gone pays nothing and is named", () => {
  assert.equal(trayAnswer(PARTS).pays, 3.31);
  const named = { milk: "milk", meat_alt: "meat", grain: "grain", vegetable: "vegetable", fruit: "fruit" };
  for (const gone of PARTS) {
    assert.deepEqual(trayAnswer(PARTS.filter((part) => part !== gone)), { pays: 0, words: `Put the ${named[gone]} back and this lunch is paid.` });
  }
  assert.equal(trayAnswer(["milk", "grain"]).words, "Put the meat, the vegetable, and the fruit back and this lunch is paid.");
  assert.deepEqual(trayAnswer([]), { pays: 0, words: "Put every part back and this lunch is paid." });
});

test("the page has one button for each part", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.deepEqual([...page.matchAll(/data-part="(\w+)"/g)].map(([, part]) => part), PARTS);
});
