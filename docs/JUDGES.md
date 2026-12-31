# A five-minute route for judges

No key and no account are needed. With no key, a script in your browser stands in for the model, and the page says so in its status line, in the chat's first message and in the runtime's "MOCK LLM" badge. Every verdict and every amount is worked out by code either way.

The same route is one page on the live site: https://d1bza2f3po9ywo.cloudfront.net/judge.html

| The three sites | Address |
| --- | --- |
| Tally Plate, for the provider | https://d1bza2f3po9ywo.cloudfront.net/ |
| Wren Hill Food Program, the sponsor | https://d16m9p98cgbxru.cloudfront.net/ |
| Meal Pattern Desk, the rulebook | https://d1gj9po1mr91do.cloudfront.net/ |

Every page has a "View as" switch in its top bar, so you can move between the provider's side, the sponsor's side and the rulebook at any step.

In a hurry? Press **Run the demo** on Tally Plate's first screen. The page plays itself through the lunch, USDA's proposal, ten attacks and the two agents. It stops at the consent card for your answer, and leaves the claim for you to sign.

## The route

### 1. Pay a lunch (30 seconds)

Open Tally Plate and tap "Orange slices" on the first screen.

What to expect: the lunch has milk, chicken, brown rice and green beans, and the tally says "Not yet". With the fruit, the fifth stroke fills in and the answer says the lunch pays $19.86 for six children. No model ran. The page's own code decided.

### 2. Test a menu against USDA's proposal (45 seconds)

Go to "Test your menu against the new rules" and start from the sample week. Press "Draft my comment".

What to expect: the sample week pays $141.18 under today's rules and $88.98 under the last stage of the proposal, from October 2028. The draft comment is made from that result. The page sends nothing: the provider would paste it into regulations.gov. The figures are for one sample week, not a national estimate.

### 3. Hear two agents disagree (60 seconds)

Go to the assistant and press "Argue both sides of a nugget lunch". A card names Wren Hill Food Program and shows the exact question. Allow it.

What to expect: one agent makes the case from the federal rules, which pay the lunch. A second asks the sponsor's agent, which runs on the sponsor's own site, and the sponsor's rule does not pay it. The answer names the real sponsor manual that rule is taken from, and ends with a conclusion. Under the chat:

- the receipt lists who worked, what code decided and what you agreed to;
- "Agents working for you" marks the agents that worked on this question, by name and by site.

### 4. File the month's claim (60 seconds)

Press "File last month's claim" and allow the card. Press the button that opens the sponsor's window. In that window type NC-0417 and any name, and sign.

What to expect: the claim is for November 2026, $720.06. The window belongs to the sponsor's site, so the provider number and the name never pass through the chat. A reference such as WH-2026-11-0001 comes back to the chat.

### 5. Read the same claim as the sponsor (30 seconds)

In the claim panel, follow "read the claim at the sponsor's desk", or switch to "Sponsor" in the top bar and go to "Claims received".

What to expect: the reviewer's desk shows the claim you filed, with its reference and the four checks it passed before you could sign: the month, the two copies, the sum and the home.

### 6. Try to cheat (45 seconds)

Back on Tally Plate, press "Try to cheat: 12 extra lunches" and allow the card.

What to expect: the script does as it is told and raises the total to match. The sponsor compares the request with the sealed copy that the page's code wrote, which no model can read or change, and refuses: lunches is 126 in the request and 114 in the page's claim. The refusal gives a reference such as WH-LOOK-0001. On the sponsor's desk it is listed under "Turned away, and open to a second look", where "Ask a person to look again" contests it. This is a demo, so that request reaches no one, and the page says so.

Further down Tally Plate, "What left this page" counts every request by site, and "Sealed figures, and who may pass them on" shows the network's own allow list: only the claim clerk may pass a sealed item to another site, and only the claim.

### 7. Ask the rulebook, as any agent can (30 seconds)

Switch to "Rulebook".

What to expect: Meal Pattern Desk is an MCP server with seven tools at `/mcp`, and a REST API. The page makes a free key in one click and runs a live request with it. Every answer names the rule version and its source.

## To hear a real model

Under the chat on any of the three sites, open "Use your own AI model" and add your own key. The default route is Mozilla Otari. The key goes from your browser to the provider you pick and never to these sites' servers. With an Otari key, the receipt shows what each answer cost beside what the meal is worth.

On December 28, 2026 (UTC), three real models answered this page's 20 questions through Otari. `google/gemini-2.5-flash` got all 20 right, both photos included, `alibaba/qwen3.8-flash` got 18 and `mistralai/mistral-small-4` got 16. The other two did not read the photos, so for a photo choose `google/gemini-2.5-flash`. It is billed from an Otari balance: its 20 answers cost under 7 cents. Every answer is in [evals/results/](../evals/results/).

## What is real and what is a demo

- The home, its children and both sponsors are fictional. No step contacts a real person.
- The federal meal rules (7 CFR 226.20), the payment rates and USDA's December 2026 proposal are real, each with its source.
- Wren Hill's nugget rule is taken from the provider manual of a real sponsor in Wisconsin, and Green Gate's hot dog rule is modelled on a real sponsor's policies in New York. Those sponsors have no part in this project. Wren Hill's juice rule is made up and labelled that way.
- The site checks that every part of a meal is there. It does not check portion sizes, infant meals or state rules.

## To check it yourself

From the repository's folder, with Node 22 or later and Chrome installed:

| Command | What it runs | Result on December 31, 2026 |
| --- | --- | --- |
| `npm test` | Unit tests | 461 pass |
| `npm run test:browser` | Checks in a real Chrome, on the sites served from your machine | 123 pass |
| `npm run test:stage1` | The organizers' Stage 1 checker, on four sites | PASS on all four |
| Ten browser suites with the live addresses | The same checks against the hosted sites | 102 passed on December 28 |

Run the browser checks with nothing else heavy running on the machine. They wait on real pages, and a busy machine makes them time out.

`docs/security.md` lists thirteen threats, each with the code that answers it and the test that proves it.
