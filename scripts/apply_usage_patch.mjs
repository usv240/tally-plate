// Applies the usage patch to each site's copy of the runtime. Run once after
// copying a fresh runtime from the organizers' repo; running it again changes nothing.
//
//   node scripts/apply_usage_patch.mjs
//
// What it changes, in llm.js: a model's streamed answer carries its token counts only when the
// request asks for them, and the runtime never asked. Now it asks the providers whose own pages
// say they take the option. Otari then adds the price of the call, usage.cost_usd, which the
// runtime's trace already keeps. A provider that is not on the list gets the same request as before,
// because some refuse a request with a field they do not know.
import { patchRuntimes } from "./patch_runtime.mjs";

patchRuntimes({
  "llm.js": [
    [
      `export function isMockResponse(`,
      `// Providers that send a streamed answer's token counts when stream_options asks for them.
// Otari adds the price of the call there too, as usage.cost_usd.
const USAGE_ON_REQUEST = new Set(["api.otari.ai", "eu.api.otari.ai", "api.openai.com", "api.anthropic.com", "api.groq.com"]);

export function isMockResponse(`,
    ],
    [
      `      stream: true,
    };
    if (tools && tools.length) {`,
      `      stream: true,
    };
    if (USAGE_ON_REQUEST.has(hostOf(this.baseUrl))) body.stream_options = { include_usage: true };
    if (tools && tools.length) {`,
    ],
  ],
});
