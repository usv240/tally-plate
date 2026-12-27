// Spike: can a model on Otari read a plate photo, and can a browser see what it cost?
//
// Run it yourself so the key stays with you (PowerShell):
//   $env:OTARI_API_KEY = "<your key>"
//   node spikes/otari_vision.mjs
// Optional: name models to try, e.g.  node spikes/otari_vision.mjs openai/gpt-5.2-mini google/gemini-3-flash
//
// The key is read from the environment, sent only to api.otari.ai, and never printed.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const BASE = process.env.OTARI_BASE_URL || "https://api.otari.ai/api/v1";
const KEY = process.env.OTARI_API_KEY;
const ORIGIN = "https://tally.example"; // stands in for a page on another site
const DEFAULT_MODEL = "alibaba/qwen3.8-flash"; // the reference runtime's default
const here = path.dirname(fileURLToPath(import.meta.url));

if (!KEY) {
  console.error("Set OTARI_API_KEY first. See the comment at the top of this file.");
  process.exit(2);
}

const auth = { Authorization: `Bearer ${KEY}`, Origin: ORIGIN };

const PROMPT =
  "List each food or drink you can see on this plate or tray. " +
  'Answer with JSON only: {"items":[{"food":"...","component":"milk|fruit|vegetable|grain|meat_alt|other","confidence":0.0}]}';

async function listModels() {
  const res = await fetch(`${BASE}/models`, { headers: auth });
  if (!res.ok) {
    console.log(`Model list: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return [];
  }
  const body = await res.json();
  const rows = Array.isArray(body) ? body : body.data || body.models || [];
  console.log(`Model list: ${rows.length} models.`);
  const looksVisual = (m) => /image|vision|multimodal/i.test(JSON.stringify(m));
  const visual = rows.filter(looksVisual).map((m) => m.id || m.name);
  console.log(`Models whose listing mentions images: ${visual.length}`);
  console.log(visual.slice(0, 40).join("\n"));
  if (rows[0]) console.log("\nFirst listing, to show its fields:\n" + JSON.stringify(rows[0]).slice(0, 700));
  return visual;
}

async function tryPlate(model, file) {
  const bytes = await readFile(path.join(here, "plates", file));
  const dataUrl = `data:image/jpeg;base64,${bytes.toString("base64")}`;
  const started = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 400,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: PROMPT },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });
  const ms = Date.now() - started;
  const exposed = res.headers.get("access-control-expose-headers") || "(none)";
  const text = await res.text();
  console.log(`\n--- ${model} on ${file}: HTTP ${res.status} in ${ms} ms`);
  console.log(`Headers a browser page may read: ${exposed}`);
  if (!res.ok) {
    console.log(`Error body: ${text.slice(0, 400)}`);
    return false;
  }
  let answer = text;
  try {
    const body = JSON.parse(text);
    answer = body.choices?.[0]?.message?.content ?? text;
    // Otari puts the price in the answer itself, so a page can read it whatever the headers say.
    if (body.usage) console.log(`Usage: ${JSON.stringify(body.usage)}`);
    console.log(`Price: ${body.usage?.cost_usd ? `$${body.usage.cost_usd}` : "(not sent)"}`);
  } catch {}
  console.log(`Answer:\n${String(answer).slice(0, 900)}`);
  return true;
}

const visual = await listModels();
const asked = process.argv.slice(2);
const models = asked.length ? asked : [DEFAULT_MODEL, ...visual.filter((m) => m !== DEFAULT_MODEL).slice(0, 2)];
const results = [];
for (const model of models) {
  for (const file of ["oatmeal.jpg", "chicken_rice_veg.jpg"]) {
    try {
      results.push([model, file, await tryPlate(model, file)]);
    } catch (err) {
      console.log(`\n--- ${model} on ${file}: request failed: ${err.message}`);
      results.push([model, file, false]);
    }
  }
}
console.log("\n=== Summary");
for (const [model, file, ok] of results) console.log(`${ok ? "OK  " : "FAIL"} ${model}  ${file}`);
