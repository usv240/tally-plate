// Asks three real models the questions in evals/model.mjs, one model after another, and saves
// one summary that the page and the submission form read.
//
//   PowerShell:  $env:OTARI_API_KEY = "<your key>"; node evals/models.mjs
//   bash:        OTARI_API_KEY="<your key>" node evals/models.mjs
//
//   --models <a,b,c>   the models to ask. Default: the model the network names, and two more
//                      from other makers that the router lists for your key
//   --router <url>     any OpenAI-compatible router. Default: hosted Otari
//   --list             print the models that would be asked, and stop
//   --summary          ask nothing: write the summary again from the saved results. Needs no key
//   Every other option goes to evals/model.mjs unchanged: --only, --parallel, --tally, ...
//
// Each model's answers and marks go to evals/results/<model>.json, as with evals/model.mjs.
// The summary goes to evals/results/summary.json and to sites/tally/model-results.json, which
// Tally Plate's page shows under "Built with". Until this has run, that file lists no model
// and the page says nothing about real models.
//
// The key is read from the environment, sent only to the router, and never printed or saved.
//
// Needs Node 22+, Chrome, and the three sites running (README, "Run it").
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const ROUTER = option("router", "https://api.otari.ai/api/v1");
const KEY = process.env.OTARI_API_KEY || "";
/** The model the network names, which a connected visitor gets. */
const DEFAULT_MODEL = "alibaba/qwen3.8-flash";
/** Small, fast models from other makers, in the order they are looked for in the router's list. */
const OTHERS = [/gemini[\w.-]*flash/i, /gpt-[\w.-]*mini/i, /claude[\w.-]*haiku/i, /pixtral|mistral[\w.-]*small/i, /llama[\w.-]*vision/i, /gemma/i, /nova[\w.-]*lite/i];
export const fileNameOf = (model) => `${model.replace(/[^a-z0-9.]+/gi, "-")}.json`;
const makerOf = (id) => id.split("/")[0];

/** Whether the router's list says a model reads pictures: true, false, or undefined when it does not say. */
function readsPictures(model) {
  const said = model.architecture?.input_modalities ?? model.input_modalities ?? model.modalities?.input ?? model.modalities;
  if (Array.isArray(said)) return said.includes("image");
  if (typeof model.capabilities?.vision === "boolean") return model.capabilities.vision;
  return undefined;
}

/**
 * Two more models, from two other makers, out of what the router offers this key.
 *
 * :param listed: The router's model list.
 * :param first: The model already chosen.
 * :return: Their ids, at most two.
 */
export function twoOthers(listed, first = DEFAULT_MODEL) {
  const makers = new Set([makerOf(first)]);
  const chosen = [];
  for (const wanted of OTHERS) {
    const matches = listed.filter((model) => wanted.test(model.id) && !makers.has(makerOf(model.id)) && readsPictures(model) !== false);
    // The shortest id is the plain model, without a date or a preview tag after it.
    const pick = matches.sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id))[0];
    if (!pick) continue;
    chosen.push(pick.id);
    makers.add(makerOf(pick.id));
    if (chosen.length === 2) break;
  }
  return chosen;
}

async function modelsToAsk() {
  const named = option("models", "")?.split(",").map((id) => id.trim()).filter(Boolean) ?? [];
  if (named.length) return named;
  const answer = await fetch(`${ROUTER}/models`, { headers: { Authorization: `Bearer ${KEY}` } });
  if (!answer.ok) throw new Error(`The router's model list answered HTTP ${answer.status}. Name the models yourself with --models a,b,c.`);
  const body = await answer.json();
  const listed = Array.isArray(body) ? body : body.data ?? body.models ?? [];
  const others = twoOthers(listed);
  if (others.length < 2) throw new Error("The router's list has too few models from other makers. Name the models yourself with --models a,b,c.");
  return [DEFAULT_MODEL, ...others];
}

/**
 * One line of the summary, from one model's saved result.
 *
 * :param saved: What evals/model.mjs wrote for the model.
 * :return: The counts the page and the form show.
 */
export function lineOf(saved) {
  const photos = saved.cases.filter((one) => one.name.startsWith("photo-"));
  return {
    model: saved.model,
    passed: saved.passed,
    cases: saved.cases.length,
    photosPassed: photos.filter((one) => one.pass).length,
    photos: photos.length,
    medianSeconds: saved.medianSeconds,
    tokens: saved.tokens,
    costUsd: saved.costUsd,
    file: `evals/results/${fileNameOf(saved.model)}`,
  };
}

/** Whether the router ever let the model answer. Without funds it refuses each call, which says nothing of the model. */
export const answered = (saved) => saved.tokens > 0;

/** Write the summary the page reads, from the saved results of one run. */
function save(results) {
  results.sort((a, b) => b.passed - a.passed);
  const [{ date, router, sites, mealPattern }] = results;
  const summary = { date, router, sites, mealPattern, models: results.map(lineOf) };
  const text = `${JSON.stringify(summary, null, 2)}\n`;
  mkdirSync(join(root, "evals", "results"), { recursive: true });
  writeFileSync(join(root, "evals", "results", "summary.json"), text);
  writeFileSync(join(root, "sites", "tally", "model-results.json"), text);
  console.log(`\n${sentenceOf(summary)}`);
  console.log("Saved to evals/results/summary.json and sites/tally/model-results.json. Neither holds a key.");
}

/** The sentence for the submission form. */
export const sentenceOf = ({ date, models }) =>
  `On ${date}, real models answered the same questions through Otari: ${models.map((one) => `${one.model} got ${one.passed} of ${one.cases} right, ${one.photosPassed} of ${one.photos} of them from a photo`).join("; ")}.`;

async function main() {
  if (args.includes("--summary")) {
    const folder = join(root, "evals", "results");
    const all = readdirSync(folder).filter((name) => name !== "summary.json").map((name) => JSON.parse(readFileSync(join(folder, name), "utf8")));
    const date = all.map((one) => one.date).sort().at(-1);
    save(all.filter((one) => one.date === date && answered(one)));
    return;
  }
  if (!KEY) {
    console.error("Set OTARI_API_KEY to your own key first. See the top of this file.");
    process.exit(2);
  }
  const models = await modelsToAsk();
  console.log(`Asking ${models.join(", ")}.`);
  if (args.includes("--list")) return;
  // What goes on to evals/model.mjs: everything but this file's own options.
  const passed = args.filter((arg, at) => !["--models", "--list"].includes(arg) && args[at - 1] !== "--models");
  const began = Date.now();
  const lines = [];
  for (const model of models) {
    console.log(`\n${model}`);
    const { status } = spawnSync(process.execPath, [join(root, "evals", "model.mjs"), "--model", model, ...passed], { stdio: "inherit", env: process.env });
    const file = join(root, "evals", "results", fileNameOf(model));
    // A result from an earlier day is not this run's.
    if (status > 1 || !existsSync(file) || statSync(file).mtimeMs < began) {
      console.error(`${model} gave no result, so it is left out of the summary.`);
      continue;
    }
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (!answered(saved)) {
      console.error(`The router never let ${model} answer, so it is left out of the summary. Its file says why.`);
      continue;
    }
    lines.push(saved);
  }
  if (!lines.length) {
    console.error("No model gave a result, so nothing was saved.");
    process.exit(1);
  }
  save(lines);
  console.log("Tally Plate's page now shows these counts under \"Built with\". Deploy again to show them on the hosted site.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])) await main();
