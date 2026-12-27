# Sponsor kit

Makes a sponsor's desk from a short description of the sponsor. The result is a website with its own assistant, which a provider's agent can ask about claims and meals, and which takes a signed claim in its own window. It is plain files, so it runs on any web host with nothing to install.

Wren Hill Food Program is the site the kit copies. Green Gate Food Program (`green-gate.json`) is a second sponsor made with it. It has its own colors, its own rule and its own deadline.

## Two ways to use it

**On the page.** Open the sponsor's page, go to "Make your own desk", fill in the form and download the site as a zip file. Nothing you type leaves the browser.

**On the command line.** From the project's folder, with Node 22 or later:

```
node sites/sponsor/kit/new_sponsor.mjs sites/sponsor/kit/green-gate.json --out dist/green-gate --origin http://localhost:8086
node services/serve_static.mjs dist/green-gate --port 8086 --open-as localhost
```

`--origin` is the address the site will have. With it, the kit also writes an A2A agent card and an AI Catalog, so agent directories can find the sponsor.

## The sponsor file

| Field | What it holds | If left out |
| --- | --- | --- |
| `name` | The sponsor's full name | Needed |
| `place` | Town and state | Needed |
| `short` | The name in the page's header | Made from `name` |
| `about` | What the sponsor does, in one sentence | A general sentence |
| `fictional` | `true` puts a demo label on every page and window. `false` puts a trial label there | `true` |
| `reference` | The 2 to 5 letters a claim's reference starts with | Made from `short` |
| `onTimeDay` | The day of the month a claim must arrive by to be paid with that month's claims | No such date |
| `colors` | `ink` and `ground`, two hex colors that read well on each other. The kit works out the other tones, and the dark theme | Wren Hill's |
| `mark` | The heights of the logo's five strokes, 30 to 100 each | Made from `short` |
| `homes` | The homes that may file: `number`, `home`, `tier`, `enrolled` | Two example homes |
| `rules` | Up to five rules from the sponsor's agreement with its homes | No extra rule |

A rule has its words, the meals it covers and what it sets aside:

```json
{
  "text": "Juice does not count as the fruit or the vegetable at lunch or supper.",
  "meals": ["lunch", "supper"],
  "setAside": { "component": "juice" }
}
```

`setAside` is either one `component` (`milk`, `meat_alt`, `grain`, `vegetable`, `fruit` or `juice`), or a list of `foods` with the part of the meal they would fill (`as`). Food names match in the singular and the plural.

A rule can only make a sponsor stricter than the federal meal pattern. The site checks the federal pattern first, with the same code Tally Plate and Meal Pattern Desk use.

## What stays the same for every sponsor

- The agent network, its two agents and the three actions another site's agent can call.
- The checks on a claim: two copies compared, the rulebook's version, the home, the tier, the counts and the total.
- The signing window, which keeps a provider's name and number out of every chat.

## Files

| File | What it does |
| --- | --- |
| `sponsor-kit.mjs` | Checks the description and builds the site, in memory. The page, the command line and the tests all use it |
| `look.mjs` | Works out a full light and dark theme from two colors, and draws the logo |
| `cards.mjs` | Writes the agent card and the catalog |
| `zip.mjs` | Writes a zip file, in a browser or in Node |
| `form.js`, `form.css` | The form on the page |
| `new_sponsor.mjs` | The command line |
| `files.json` | The files a new site is made from. `scripts/sync_shared.mjs` writes it |
| `green-gate.json` | The example |
| `../tests/kit.test.mjs` | The tests: `node --test sites/sponsor/tests/kit.test.mjs` |
