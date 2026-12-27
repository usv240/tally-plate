// The summary of real-model runs, and the file the page reads it from.
//
// The page may only show counts that a saved run backs. Until someone runs evals/models.mjs with
// their own key, the file lists no model.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { answered, fileNameOf, lineOf, sentenceOf, twoOthers } from "../evals/models.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shown = JSON.parse(readFileSync(join(root, "sites", "tally", "model-results.json"), "utf8"));

test("two more models come from two other makers, and none that reads text only", () => {
  const listed = [
    { id: "alibaba/qwen3.8-flash" },
    { id: "alibaba/gemma-look-alike" },
    { id: "google/gemini-3.8-flash-preview-0901" },
    { id: "google/gemini-3.8-flash" },
    { id: "google/gemma-4" },
    { id: "openai/gpt-6-mini", architecture: { input_modalities: ["text"] } },
    { id: "anthropic/claude-haiku-5", architecture: { input_modalities: ["text", "image"] } },
  ];
  assert.deepEqual(twoOthers(listed), ["google/gemini-3.8-flash", "anthropic/claude-haiku-5"]);
  assert.deepEqual(twoOthers([{ id: "alibaba/qwen3.8-flash" }]), []);
});

test("a model's line counts its photo questions apart", () => {
  const saved = {
    model: "maker/a-model", passed: 2, medianSeconds: 4.2, tokens: 900, costUsd: 0.01,
    cases: [{ name: "short-lunch", pass: true }, { name: "photo-short", pass: true }, { name: "photo-paid", pass: false }],
  };
  const line = lineOf(saved);
  assert.deepEqual([line.passed, line.cases, line.photosPassed, line.photos], [2, 3, 1, 2]);
  assert.equal(line.file, "evals/results/maker-a-model.json");
  assert.match(sentenceOf({ date: "2026-12-28", models: [line] }), /maker\/a-model got 2 of 3 right, 1 of 2 of them from a photo/);
});

test("a model the router never let answer is left out of the summary", () => {
  assert.equal(answered({ tokens: 0, passed: 0 }), false);
  assert.equal(answered({ tokens: 9468, passed: 1 }), true);
  assert.ok(shown.models.every((line) => line.tokens > 0));
});

test("the page shows a model's counts only when a saved run backs them", () => {
  assert.ok(Array.isArray(shown.models));
  for (const line of shown.models) {
    const file = join(root, "evals", "results", fileNameOf(line.model));
    assert.ok(existsSync(file), `${line.model} is on the page with no saved run behind it.`);
    const saved = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual([line.passed, line.cases], [saved.passed, saved.cases.length], `${line.model}'s counts differ from its saved run.`);
    assert.equal(saved.router, shown.router);
  }
});
