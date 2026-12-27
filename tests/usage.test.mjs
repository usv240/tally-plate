// The runtime's usage patch, in each site's copy of the runtime
// (scripts/apply_usage_patch.mjs): a streamed answer brings its token counts and its price, from
// the providers that send them when asked, and no other provider gets a field it may not know.
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";

import { spent } from "../shared/ui/receipt.js";

const SITES = ["tally", "sponsor", "desk"];

/** An answer as Otari streams it: the last chunk has no choices, and carries the price. */
const STREAM = [
  { model: "some/model", choices: [{ delta: { content: "Add fruit." } }] },
  { model: "some/model", choices: [{ delta: {}, finish_reason: "stop" }] },
  { model: "some/model", choices: [], usage: { prompt_tokens: 900, completion_tokens: 40, total_tokens: 940, cost_usd: "0.000412", pricing_source: "defaults" } },
].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n";

/** Ask a site's runtime one question, with the network replaced by a canned answer. */
async function ask(site, baseUrl) {
  const [{ LlmClient }, { TraceBus }] = await Promise.all(["llm.js", "trace.js"].map((file) => import(new URL(`../sites/${site}/runtime/${file}`, import.meta.url).href)));
  const trace = new TraceBus();
  const network = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(STREAM, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
  try {
    const result = await new LlmClient({ baseUrl, apiKey: "made-up-for-this-test", trace }).chat({ model: "some/model", messages: [{ role: "user", content: "Hi" }], tools: [] });
    return { sent, result, events: trace.events };
  } finally {
    globalThis.fetch = network;
  }
}

test("a provider that sends usage on request is asked for it, and the price reaches the receipt", async () => {
  for (const site of SITES) {
    for (const base of ["https://api.otari.ai/api/v1", "https://eu.api.otari.ai/api/v1", "https://api.openai.com/v1", "https://api.anthropic.com/v1", "https://api.groq.com/openai/v1"]) {
      const { sent, result, events } = await ask(site, base);
      assert.equal(sent.url, `${base}/chat/completions`, site);
      assert.deepEqual(sent.body.stream_options, { include_usage: true }, `${site}: ${base}`);
      assert.equal(result.content, "Add fruit.", site);
      assert.equal(spent(events), 0.000412, site);
    }
  }
});

test("any other provider gets the same request as before", async () => {
  for (const site of SITES) {
    // The last two only look like Otari.
    for (const base of ["https://api.mistral.ai/v1", "https://openrouter.ai/api/v1", "http://localhost:11434/v1", "https://api.otari.ai.example/v1", "https://example.com/api.otari.ai"]) {
      const { sent } = await ask(site, base);
      assert.deepEqual(Object.keys(sent.body).sort(), ["messages", "model", "stream"], `${site}: ${base}`);
    }
  }
});
