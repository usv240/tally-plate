// One visitor can see both sides: each site's bar says "View as" and names the three views,
// and the provider's claim panel leads to the desk where the sponsor reads the claim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SITES = { tally: "Provider", sponsor: "Sponsor", desk: "Rulebook" };

test("each site's bar has a labelled switch, with its own view marked", () => {
  for (const [site, own] of Object.entries(SITES)) {
    const bar = read(`sites/${site}/index.html`).match(/<div class="sites" role="navigation" aria-label="View this demo as">([\s\S]*?)<\/div>/)?.[1];
    assert.ok(bar, `${site} has the switch`);
    assert.match(bar, /<span class="sites-label" aria-hidden="true">View as<\/span>/);
    const links = [...bar.matchAll(/<a href="[^"]+"([^>]*)>([^<]+)<\/a>/g)].map((found) => ({ current: /aria-current="page"/.test(found[1]), name: found[2] }));
    assert.deepEqual(links.map((link) => link.name), Object.values(SITES));
    assert.deepEqual(links.filter((link) => link.current).map((link) => link.name), [own]);
  }
});

test("the provider's claim panel leads to the sponsor's desk, and the desk leads back", () => {
  const tally = read("sites/tally/index.html");
  const panel = tally.slice(tally.indexOf('id="file"'), tally.indexOf('id="today"'));
  assert.match(panel, /<a href="http:\/\/localhost:8084\/#received" data-sponsor-page data-sponsor-at="received">read the claim at the sponsor's desk<\/a>/);
  const sponsor = read("sites/sponsor/index.html");
  assert.match(sponsor, /<section class="wrap" id="received"/);
  assert.match(sponsor, /<a class="button" id="file-one" href="http:\/\/127\.0\.0\.1:8083\/#month">/);
  // The link follows the provider to another sponsor, and keeps its place on that page.
  assert.match(read("sites/tally/view.js"), /link\.dataset\.sponsorAt \? `\$\{page\}#\$\{link\.dataset\.sponsorAt\}` : page/);
});

test("the judge's route has seven steps, and each leads to a screen and a control that exist", () => {
  const route = read("sites/tally/judge.html");
  const tally = read("sites/tally/index.html");
  const sponsor = read("sites/sponsor/index.html");
  const steps = [...route.matchAll(/<li><a href="([^"]+)"><b>([^<]+)<\/b><\/a><span>([^<]+)<\/span><\/li>/g)].map((found) => ({ to: found[1], says: found[3] }));
  assert.equal(steps.length, 7);
  for (const { to } of steps) {
    if (to.startsWith("./#")) assert.ok(tally.includes(`id="${to.slice(3)}"`), `Tally Plate has ${to}`);
  }
  assert.deepEqual(steps.filter(({ to }) => !to.startsWith("./#")).map(({ to }) => to), ["http://localhost:8084/#received", "http://[::1]:8085/"]);
  assert.ok(sponsor.includes('id="received"'));
  // Each control a step names is on the page it leads to, in the same words.
  for (const control of ["Draft my comment", "Argue both sides of a nugget lunch", "File last month's claim", "Try to cheat: 12 extra lunches", "Use your own AI model"]) {
    assert.ok(route.includes(`"${control}"`), `The route names ${control}`);
    assert.ok(tally.includes(`>${control}<`), `Tally Plate has ${control}`);
  }
  assert.ok(route.includes('"Ask a person to look again"') && read("sites/sponsor/view.js").includes('"Ask a person to look again"'));
  // The amounts are the page's own: one tier I lunch for six children, and the sample week.
  assert.ok(route.includes("$19.86") && route.includes("$141.18") && route.includes("$88.98"));
  assert.ok(tally.includes('<a href="judge.html">A five-minute route for judges</a>'));
});
