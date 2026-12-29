# Six changes to the organizers' runtime

Each file here is a patch to `skills/agentify-website/runtime/` in [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web), made at commit `588a6b1`. Each one applies on its own:

```
git apply path/to/patches/runtime-consent.patch
```

| Patch | Before | After |
| --- | --- | --- |
| [runtime-consent.patch](runtime-consent.patch) | A page with no way to ask, or any unclear answer, counted as yes. The card for another site's MCP server said "Destination service" | Only a clear yes lets a request go to another site. The card names the site with the page's own label for its address, or its host. The organizers' runtime has since made an unclear answer a no (their pull request 293). A page with no way to ask still counts as yes there |
| [runtime-usage.patch](runtime-usage.patch) | A streamed answer came without its token counts, because the runtime never asked for them | The runtime asks the providers that document the option. Otari adds the price of the call, `usage.cost_usd`, and the trace keeps it |
| [runtime-log.patch](runtime-log.patch) | The runner records a tool's step as `tool` and the page looked for `tool_call`, so the developer log showed "TOOL" with no name | Each step in the log names its tool, its agent or the site it went to |
| [runtime-otari-host.patch](runtime-otari-host.patch) | "Connect with Otari" started its sign-in on `otari.ai`, which stopped serving it on December 20, 2026 and answers 404 | The sign-in starts on Otari's API host. The organizers made the same change after this commit, in their pull requests 298 and 299, with a second button for EU accounts. This patch carries the US half to the pinned commit |
| [runtime-visitor.patch](runtime-visitor.patch) | The card asking to contact another site showed the first 140 letters of the question. Deleting a saved key left the same key in use in that tab. A partner site that took over 10 seconds to open its bridge was given up on | The card shows the whole question. Deleting a key also takes it out of the tab. A partner's bridge has 60 seconds to open: a hidden frame from another site took 16 to 20 seconds on a first visit, on hosted sites and on this machine alike |
| [runtime-image-attachment.patch](runtime-image-attachment.patch) | The chat took text only | A visitor can add a photo with the Photo button. The page makes it smaller, which also removes where it was taken, and sends it only to the model the visitor chose. A site turns this on in its manifest: `"attachments": {"images": true}` |

Tally Plate uses all six. The sponsor's site and Meal Pattern Desk use the first five.

## How we know

- [tests/runtime.test.mjs](../tests/runtime.test.mjs) builds each site's runtime from the organizers' files and these patches, and compares every file with the copy in use.
- [tests/consent.test.mjs](../tests/consent.test.mjs), [tests/usage.test.mjs](../tests/usage.test.mjs), [tests/visitor.test.mjs](../tests/visitor.test.mjs), [sites/tally/tests/attachments.test.mjs](../sites/tally/tests/attachments.test.mjs) and, in a real Chrome, [evals/pages.mjs](../evals/pages.mjs) test what each one does.

They carry the same Apache 2.0 licence as the runtime.
