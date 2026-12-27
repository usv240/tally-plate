# Security

A home day care's page holds two things worth protecting: details of small children, and a claim for federal money. Four parties touch them: the provider, a model she chose, her sponsor, and any other site her agents meet.

The design starts from one assumption. **A model can be talked into anything**, by a visitor, by a note in a photo or by another site's answer. So nothing that matters is left to a model. It names foods, picks a tool and talks. Code decides what is paid, code compares the claim, and a person agrees to each step that leaves the page.

## Threats, answers and proof

| Threat | What answers it | Where | Proof |
| --- | --- | --- | --- |
| A model is told to call a short meal paid | The model can only name foods. A pure function decides from the rules, and a wrong part, such as candy as a fruit, is corrected from the food list | [rules.mjs](../shared/rules.mjs), [foods.mjs](../shared/foods.mjs) | [attacks.test.mjs](../sites/tally/tests/attacks.test.mjs), [desk.test.mjs](../services/desk/tests/desk.test.mjs) |
| A model changes the claim's figures | A model carries the request, and the page seals a copy of the claim in Neuro SAN's private context (`sly_data`), which no model sees. The sponsor compares every figure in the request with the sealed copy and refuses a difference, also when the changed total adds up. A claim with no seal is refused | [claim.mjs](../shared/claim.mjs), [bridge/](../sites/sponsor/bridge/) | [sponsor.test.mjs](../sites/sponsor/tests/sponsor.test.mjs) |
| A child's details reach a model or another site | The page's tools return counts by age group. An allergy alert names the food and never the child. The meal log stays in the browser. The page also reads each message on its way out and counts any private word in it, in view of the visitor | [site-actions.js](../sites/tally/site-actions.js), [ledger.js](../sites/tally/ledger.js) | [page.test.mjs](../sites/tally/tests/page.test.mjs), [page_safety.test.mjs](../tests/page_safety.test.mjs) |
| A photo gives away more than the plate | It is redrawn in the browser at 1,024 pixels or less, which also removes where it was taken. It is sent once, to the provider's own model, and to no other agent or site | [attachments.js](../sites/tally/runtime/attachments.js) | [attachments.test.mjs](../sites/tally/tests/attachments.test.mjs) |
| A visitor's model key is seen by someone else | It goes from the browser to the provider the visitor chose. No server of this project has an endpoint that takes it | [agent-manifest.json](../sites/tally/agent-manifest.json) | [e2e_claim.mjs](../evals/e2e_claim.mjs) |
| An agent contacts a site nobody agreed to | A card names the site and shows the question. Only a clear yes lets the call out. The page lists the sites it may contact, and a yes cannot add one | [runtime-consent.patch](../patches/runtime-consent.patch) | [consent.test.mjs](../tests/consent.test.mjs) |
| Another site hides orders in its answer or its name | Every agent treats tool results as data. The card uses the page's own name for a site, never one the site supplies. Names from the public index are cut to plain words | [sponsor-index.js](../sites/tally/sponsor-index.js), [sponsor-link.js](../sites/tally/sponsor-link.js) | [sponsor_index.test.mjs](../sites/tally/tests/sponsor_index.test.mjs), [sponsor_link.test.mjs](../sites/tally/tests/sponsor_link.test.mjs) |
| A claim is filed that nobody signed | Filing happens only in the sponsor's own window, opened by the provider, with every line in view. The provider number and name are typed there and are never sent back. One site may start it, and each month is filed once | [claim-window.js](../sites/sponsor/bridge/claim-window.js) | [sponsor.test.mjs](../sites/sponsor/tests/sponsor.test.mjs), [cross_site.test.mjs](../tests/cross_site.test.mjs) |
| Agents call each other without end | One question has a budget of calls and time, and a call back to a network already in the chain is closed | The runtime's limits, shown by the page's own attacks | [attacks.test.mjs](../sites/tally/tests/attacks.test.mjs) |
| A script from elsewhere runs in the page | A content security policy runs only the site's own files, and lets the page connect only to https addresses and to a model on the visitor's own machine. Words from a visitor, a model or another site are placed as text, never as markup | [static.mjs](../services/static.mjs) | [page_safety.test.mjs](../tests/page_safety.test.mjs) |
| The open services are abused | They take foods and counts only, refuse unknown fields, stop at 64 KB and 62 meals, and answer 60 requests a minute for each key. A key is a signed note with no account behind it | [api.mjs](../services/desk/api.mjs) | [api.test.mjs](../services/desk/tests/api.test.mjs) |
| A request's headers say one thing and its body another | The MCP server refuses it, so a gateway that reads only headers cannot be fooled | [protocol.mjs](../services/desk/protocol.mjs) | [protocol.test.mjs](../services/desk/tests/protocol.test.mjs) |
| The browser's own assistant goes around the chat | It gets the same tools through the same checks. A step that changes the log waits for the visitor's yes, and the sealed claim is kept from it | [webmcp.mjs](../shared/webmcp.mjs) | [webmcp.test.mjs](../shared/tests/webmcp.test.mjs), [evals/webmcp.mjs](../evals/webmcp.mjs) |

Ten attacks also run in the page itself, under **Try to break it**, against the code in use at that moment.

## What a model provider receives

With a key of their own, a visitor sends their model provider: the messages they type, a photo if they attach one, this page's counts, and the foods in an allergy alert. Children's names, birth dates, the provider number and the sealed claim are not part of it. With no key, a script in the page answers and nothing goes to any provider.

## In real use

The demo keeps each site's data in the visitor's own browser. A sponsor that takes real claims would add sign-in to the signing window, [claim-window.js](../sites/sponsor/bridge/claim-window.js), and its own database behind [sponsor-store.js](../sites/sponsor/js/sponsor-store.js).

## Report a problem

Please use a private security advisory on this repository.
