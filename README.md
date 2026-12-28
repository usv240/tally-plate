# Tally Plate

**Find out whether a meal will be paid before it is served.**

The federal Child and Adult Care Food Program (CACFP) pays home day cares for the meals they serve. Every required part must be on the plate. A lunch with no fruit pays nothing, which for six children is $19.86 gone.

Tally Plate checks the plate while there is still time to add the fruit. It asks the home's sponsor whether its own rules agree. At the end of the month it files the claim in the sponsor's window, where the provider signs.

It is three websites on three origins, because three parties have to agree: the home that cooks, the sponsor that pays, and the rulebook both follow. Each site has its own agents, and they meet the way strangers on the open web would.

![Tally Plate's first screen: a lunch of milk, chicken, brown rice and green beans drawn as four tally strokes, with the fifth, the fruit, still open](docs/images/tally-plate.jpg)

| Open it | Who it stands for |
| --- | --- |
| [Tally Plate](https://d1bza2f3po9ywo.cloudfront.net/) | Maple Street Family Child Care, a home day care in North Carolina. Start here |
| [Wren Hill Food Program](https://d16m9p98cgbxru.cloudfront.net/) | The sponsor that takes the home's claim |
| [Meal Pattern Desk](https://d1gj9po1mr91do.cloudfront.net/) | The public rulebook, open to people, agents and programs |

The home, its children and both sponsors are fictional. The rules, the rates and their sources are real.

## Try it in two minutes

It works with no key: a script in your browser stands in for the model and says so. Add your own key to talk to a real one.

Judging it? [docs/JUDGES.md](docs/JUDGES.md) is a five-minute route with what to expect at each step, and the site's own `judge.html` has the same seven steps as links.

1. Tap **Orange slices** on the first screen. The lunch goes from "still needs fruit" to "pays $19.86". **Run the demo** plays the rest by itself and stops where your yes is needed. **Take the guided tour** goes at your pace.
2. Under **Test your menu against the new rules**, see what one week pays today and under USDA's proposal of December 2026, then press **Draft my comment**. You send the comment yourself. Nothing on the site sends it.
3. Press **Will the lunch in this photo be paid?** The real school lunch is one glass of milk short, and the answer says what that costs.
4. Press **Argue both sides of a nugget lunch**. One agent argues from the federal rules, another asks the sponsor for its own, and the answer says where the sponsor's rule comes from.
5. Press **File last month's claim**. A card asks you first. Then the sponsor's window opens: type `NC-0417` and any name, and a reference number comes back to the chat. Switch to **Sponsor** in the "View as" bar to read the same claim on the sponsor's desk.
6. Press **Try to cheat: 12 extra lunches**. The sponsor refuses, keeps the refusal under a reference, and on its desk **Ask a person to look again** contests it. Under the chat, **Agents working for you** marks the agents that worked on each question.
7. Under **Try to break it**, press **Run all ten attacks**. They run against the code that is really in use.
8. On the sponsor's page, open **Make your own desk**. Fill in the form and download a working site for another sponsor.
9. On the Meal Pattern Desk, take a part off the school lunch tray and watch its pay go to zero.

![A photo of a real school lunch in the chat. The answer says it is one glass of milk short, what that costs, and who read the photo](docs/images/photo.jpg)

## How a claim travels

```mermaid
sequenceDiagram
    actor P as Provider
    participant T as Tally Plate
    participant M as The provider's own model
    participant S as Sponsor
    participant R as Meal Pattern Desk
    P->>T: File last month's claim
    T->>M: The request, with no names in it
    M-->>T: Call the claim clerk
    T->>T: Code counts the meals and seals the claim
    T->>P: A card: may I contact the sponsor?
    P->>S: Opens the sponsor's window
    S->>S: Compares the request with the sealed claim
    S->>R: Which rules are in force? (MCP)
    P->>S: Types the provider number and signs
    S-->>T: A reference number
```

The provider's number and signature go only into the sponsor's window. No agent and no model sees them.

## Who decides

The model reads what the provider types or photographs, picks a tool and talks. **Code decides** whether a meal counts and works out every amount. One rule engine, [shared/rules.mjs](shared/rules.mjs), answers on all three sites, in the MCP server and in the REST API, so the federal answer is the same everywhere.

A model carries the request to the sponsor. A sealed copy of the claim's figures travels beside it in Neuro SAN's private context (`sly_data`), outside every model. The sponsor compares the two and refuses any difference. A model that adds 12 lunches and corrects the total to match is still refused.

## What it is built with

| Part | What it does here | Where |
| --- | --- | --- |
| Open agentic web spec | Three published networks and manifests, each PASS on the Stage 1 checker | [sites/](sites/) |
| Neuro SAN | Eight agents with one job each. Two of them argue about a plate, each from a verdict that code worked out | [tally_plate.hocon](sites/tally/tally_plate.hocon), [sponsor_desk.hocon](sites/sponsor/sponsor_desk.hocon), [meal_pattern_desk.hocon](sites/desk/meal_pattern_desk.hocon) |
| Action bridge | The sponsor's tools run on the sponsor's origin, and the claim is signed in its window | [sites/sponsor/bridge/](sites/sponsor/bridge/) |
| Model Context Protocol | The rulebook as seven tools, three files and three ready-made requests. It speaks the stateless version of July 2026 and the versions before it | [services/desk/](services/desk/) |
| MCP Apps | Two tools draw their answer in the chat of the app that asked | [sites/desk/app/](sites/desk/app/) |
| WebMCP | A browser's own assistant finds each site's tools, under the same consent | [shared/webmcp.mjs](shared/webmcp.mjs) |
| Mozilla Otari | The default route for a visitor's own key, straight from the browser. The receipt sets the price of each answer beside what the meal is worth | [agent-manifest.json](sites/tally/agent-manifest.json), [receipt.js](shared/ui/receipt.js) |
| NANDA | An agent searches the public index for sponsors. Each site serves an A2A agent card, and one catalog lists all of them | [sponsor-index.js](sites/tally/sponsor-index.js), [scripts/cards.mjs](scripts/cards.mjs) |
| CRUSE | The assistant draws a choice, a table or a chart when that says it better | [shared/demo_model.mjs](shared/demo_model.mjs) |
| AWS Lambda and CloudFront | One function per site, with compressed replies, behind CloudFront, which answers from a place near the visitor. The Desk counts calls, latency and refusals and shows them live | [services/](services/) |

The pages are plain HTML, CSS and JavaScript modules. There is no framework, no build step for the pages and no package to install.

## Security

- **A key never reaches these servers.** It goes from the visitor's browser to the provider the visitor chose.
- **Children's names and birth dates stay in the browser**, and so does the meal log. Nothing about a child reaches these servers, and no tool result that a model reads holds a name. Tests assert it, and the page counts what left it, live. A photo goes only to the model provider the visitor chose.
- **Nothing is contacted before a yes.** Each new site gets a card that names it and shows the question. Any answer other than a clear yes means no.
- **A partner's words are data.** They can never change an amount or start a step.
- **The one step that cannot be undone** happens in the sponsor's window, with the figures in view.
- **The pages run only their own scripts**, under a strict content security policy. The one plain-http address a page may call is a model on the visitor's own machine, such as Ollama or LM Studio, for a visitor who wants nothing to leave it.

[docs/security.md](docs/security.md) has each threat with the code that answers it and the test that proves it.

## Take a piece of it

Everything here can be used on its own.

| Piece | For |
| --- | --- |
| **The rulebook over MCP** | Any AI app: `claude mcp add --transport http meal-pattern-desk <Desk's address>/mcp` |
| **The rulebook over REST** | Menu and child care software. A free key takes one click, and the API is described in OpenAPI at `/api/openapi.json` |
| **The rules as data** | [cacfp_rules.json](shared/cacfp_rules.json), [rates.json](shared/rates.json) and USDA's proposal of December 2026 in [proposed_rules.json](shared/proposed_rules.json), each with its sources |
| **The sponsor kit** | A sponsor that wants its own desk: a form on the page or [one command](sites/sponsor/kit/README.md) makes a whole site |
| **[shared/webmcp.mjs](shared/webmcp.mjs)** | Any site built with the organizers' skill. One call puts its actions on the browser's own tool list |
| **[shared/mcp_request.mjs](shared/mcp_request.mjs)** | Any page that calls an MCP server. It writes one stateless request |
| **[patches/](patches/)** | The organizers' runtime: photos in the chat, the price of each answer, a log that names every tool, consent that fails closed, names the site and shows the whole request, a deleted key that is gone from the tab too, and more time for a partner on a slow connection |

![Meal Pattern Desk: a school lunch tray with the milk taken away, and the lunch's pay at zero](docs/images/tray.jpg)

## Run it

You need Node.js 22 or later. There is nothing to install. The organizers' repository comes in as a submodule, and the tests need it:

```
git clone --recurse-submodules https://github.com/usv240/tally-plate.git
```

```
npm start               the three sites on this machine
npm test                about 400 unit tests, the copied files and the three networks
npm run test:browser    the whole journey in a real Chrome (start the sites first)
npm run test:stage1     the organizers' checker on each site (start the sites first)
```

To measure real models, put your own key in `OTARI_API_KEY` and run `node evals/models.mjs`. It asks three models 20 questions each, two of them about photos of real lunches: the model the network names, and two more from other makers that the router lists for your key. It records which were answered correctly, how fast and with how many tokens, then saves one summary that Tally Plate's page shows under "Built with". A model the router never lets answer is left out. On December 28, 2026 (UTC), `google/gemini-2.5-flash` got 20 of 20 right, both photos included, `alibaba/qwen3.8-flash` 18 and `mistralai/mistral-small-4` 16. `node evals/model.mjs` asks one model. The key is used for the calls and never printed or saved.

To check the MCP server against MCP's own client library, see the top of [evals/mcp_client.mjs](evals/mcp_client.mjs).

`npm run build` makes one Lambda package per site. [services/lambda_adapter.mjs](services/lambda_adapter.mjs) is the only file that knows about Lambda, and the pages work on any static host.

## Folders

| Folder | What is in it |
| --- | --- |
| [sites/](sites/) | The three sites. `runtime/` in each is the organizers' runtime with the changes in [patches/](patches/), and a test proves there are no others |
| [shared/](shared/) | The rules, the food list, the menu check, Spanish, the look. Copied into each site by `npm run sync` |
| [services/](services/) | The server code: static files, the MCP server and the REST API |
| [evals/](evals/) | Journeys in a real browser, and the test for real models |
| [tests/](tests/) | Tests of the three sites together |
| [vendor/agentic-web/](vendor/agentic-web/) | The organizers' repository, unchanged, at commit `588a6b1` |

## Where the rules come from

- Meal pattern: [7 CFR 226.20](https://www.ecfr.gov/current/title-7/section-226.20), with the [milk change of June 8, 2026](https://www.federalregister.gov/documents/2026/05/08/2026-09212/expanding-fluid-milk-options-in-child-nutrition-programs)
- Daily maximum and the agreement between a home and its sponsor: [7 CFR 226.18](https://www.ecfr.gov/current/title-7/section-226.18)
- What a food counts as: [USDA's crediting handbook](https://fns-prod.azureedge.us/sites/default/files/resource-files/tn-cacfp-crediting-handbook.pdf)
- USDA's proposal: [91 FR 79788](https://www.federalregister.gov/documents/2026/12/04/2026-24643/proposed-rule-child-nutrition-programs-aligning-program-requirements-with-the-2025-2030-dietary), open for comments through February 2, 2027. It is a separate rulebook here, marked proposed, and it never decides a payment

The rulebook covers which parts a meal needs, the milk for each age, the rules that run across a day, and the rates. Portion sizes and infant meals stay with the provider. This is a demo, separate from the USDA.

## Licence and credits

The code is under the [Apache License 2.0](LICENSE). [NOTICE](NOTICE) names what comes from others: the runtime, the specification and its checker by [Cognizant AI Lab](https://github.com/cognizant-ai-labs/agentic-web) (Apache 2.0), the typeface [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) (SIL Open Font License 1.1), and the photographs, each from Wikimedia Commons with its creator and licence.
