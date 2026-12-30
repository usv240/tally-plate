// Tests for the sponsor kit: a new sponsor's site is this one with nothing of Wren Hill left in it.
// Run from the project folder with: node --test "sites/sponsor/tests/*.test.mjs"
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

import { pagePolicy } from "../../../services/static.mjs";
import { SPONSOR } from "../js/sponsor.js";
import { SponsorStore } from "../js/sponsor-store.js";
import { TEMPLATE_COLORS, TEMPLATE_MARK, colorProblem, contrast, icon, iconFile, markOf, tones } from "../kit/look.mjs";
import { make, templateFiles } from "../kit/new_sponsor.mjs";
import { address, build, complete, foodRule, problems, wordsOf } from "../kit/sponsor-kit.mjs";
import { zip } from "../kit/zip.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const GREEN = JSON.parse(read("../kit/green-gate.json"));
const HOME = "https://green-gate.example.org";
const files = templateFiles();
const text = (content) => (typeof content === "string" ? content : Buffer.from(content).toString("utf8"));
const green = await build(files, GREEN, { site: HOME });

const folder = mkdtempSync(join(tmpdir(), "sponsor-kit-"));
after(() => rmSync(folder, { recursive: true, force: true }));

test("Wren Hill built from its own data is Wren Hill, so the page and the data cannot drift apart", async () => {
  const again = await build(files, { ...SPONSOR, mark: TEMPLATE_MARK }, { site: "http://localhost:8084" });
  const own = new Map(files.map(([path, content]) => [path, text(content)]));
  // The page is the same but for the kit's own section, where this copy is hosted, and the marks.
  const strip = (html) => html.replace(/<!-- (kit|here) -->[\s\S]*?<!-- \/\1 -->/g, "").replace(/<!-- \/?cards -->/g, "").replace(/^[ \t]+\n/gm, "");
  assert.equal(again.get("index.html"), strip(own.get("index.html")));
  for (const [path, content] of again) {
    if (["index.html", "js/sponsor.js", "sponsor.json", "README.md", "_headers", ".nojekyll"].includes(path) || path.startsWith(".well-known/a")) continue;
    assert.equal(text(content), own.get(path), path);
  }
  for (const field of Object.keys(SPONSOR)) assert.deepEqual(complete(SPONSOR)[field], SPONSOR[field], field);
});

test("a new sponsor's site has its own words everywhere and none of Wren Hill's", () => {
  for (const [path, content] of green) {
    if (/\.(m?js|json|css|html|hocon|md)$/.test(path)) assert.doesNotMatch(text(content), /wren.?hill/i, path);
    if (/^(runtime|shared|ui\/(?!favicon))/.test(path)) continue;
    assert.doesNotMatch(text(content), /wren.?hill|\bWH\b|WH-|NC-0522|Sunrise|Durham|apple juice/i, path);
    assert.doesNotMatch(text(content), /<!-- \/?(kit|here|cards) -->/, path);
  }
  const html = green.get("index.html");
  for (const words of ["Green Gate Food Program", "Asheville, North Carolina.", "Would you pay with hot dogs?", "Milk, brown rice, green beans and orange slices, with a meat you pick:", 'content="#dde3d3"', "<span>Green</span><span>Gate</span><span>Pays</span><span>Good</span><span>Meals</span>"]) {
    assert.ok(html.includes(words), words);
  }
  assert.doesNotMatch(html, /kit\/|AWS Lambda/);
  assert.ok(![...green.keys()].some((path) => path.startsWith("kit/") || path.startsWith("tests/")));
  assert.match(green.get("styles.css"), /--ink: #0a4230;[\s\S]*data-theme="dark"[\s\S]*nth-child\(1\)[^{]*\{ height: 100%; \}[\s\S]*--last: 1;/);
  // A provider's page shows the sponsor in this look.
  assert.deepEqual(JSON.parse(green.get("agent-manifest.json")).theme, { ...JSON.parse(read("../agent-manifest.json")).theme, primary: "#0a4230", ground: "#dde3d3", mark: [100, 58, 58, 58, 100] });
  assert.match(green.get("ui/favicon.svg"), /fill="#0a4230"/);
});

test("the new site's rules decide: its own foods are set aside, and juice is not", async () => {
  writeFileSync(join(folder, "given.json"), JSON.stringify(GREEN));
  const out = join(folder, "green");
  await make(GREEN, out, { origin: "http://localhost:8086" });
  const { SponsorStore } = await import(pathToFileURL(join(out, "js", "sponsor-store.js")).href);
  const store = new SponsorStore({ now: () => new Date(2026, 11, 23, 12) });
  const lunch = (...more) => store.precheckMeal({ mealType: "lunch", items: [{ name: "milk", component: "milk" }, { name: "brown rice", component: "grain" }, { name: "green beans", component: "vegetable" }, ...more] });
  const chicken = { name: "chicken", component: "meat_alt" };
  const juice = lunch(chicken, { name: "apple juice", component: "juice" });
  assert.equal(juice.wouldBePaid, true, "Wren Hill refuses this lunch, and Green Gate pays for it");
  const hotDog = lunch({ name: "turkey hot dog", component: "meat_alt" }, { name: "orange slices", component: "fruit" });
  assert.equal(hotDog.wouldBePaid, false);
  assert.match(hotDog.sponsorPoliciesApplied[0], /hot dog or a sausage/);
  assert.equal(store.policy().claims.onTimeBy, "2026-12-05");
  assert.equal(store.policy().sponsor.name, "Green Gate Food Program");
  assert.equal(store.findProvider("NC-0638").home, "Blue Door Child Care");
  assert.equal(store.sampleClaim().home, "Blue Door Child Care");
  // Its bridge shares the same three tools, with the provider's site alone.
  const { registerActions } = await import(pathToFileURL(join(out, "bridge", "bridge-actions.js")).href);
  const shared = [];
  registerActions({ register: (action) => shared.push(action) });
  assert.deepEqual(shared.map((action) => action.name).sort(), ["file_claim", "get_claim_policy", "precheck_meal"]);
  for (const action of shared) assert.deepEqual(action.callerOrigins, action.effect === "read" ? ["*"] : ["http://127.0.0.1:8083"], action.name);
  // The organizers' own builder finds the network and the manifest in step with each other.
  const builder = fileURLToPath(new URL("../../../vendor/agentic-web/skills/agentify-website/scripts/build_network.mjs", import.meta.url));
  const said = execFileSync(process.execPath, [builder, join(out, "sponsor_desk.hocon"), "--manifest", join(out, "agent-manifest.json"), "--check"], { encoding: "utf8" });
  assert.doesNotMatch(said, /WARNING|ERROR|out of date/i);
  assert.match(JSON.parse(readFileSync(join(out, "sponsor_desk.network.json"), "utf8")).commondefs.replacement_strings.site_name, /^Green Gate Food Program$/);
  // Building again into its own folder is fine. Someone else's folder is left alone.
  await make(GREEN, out);
  await assert.rejects(make(GREEN, folder), /has other files in it/);
});

test("with an address the site gets an agent card and a catalog, and without one it names neither", async () => {
  const card = JSON.parse(green.get(".well-known/agent-card.json"));
  const { entries: [line] } = JSON.parse(green.get(".well-known/ai-catalog.json"));
  assert.equal(card.name, "Green Gate Food Program");
  assert.equal(card.provider.organization, "Green Gate Food Program");
  assert.equal(card.supportedInterfaces[0].url, `${HOME}/sponsor_desk`);
  assert.equal(line.identifier, "urn:air:green-gate.example.org:green-gate:agent");
  assert.equal(line.digest, `sha256:${createHash("sha256").update(green.get(".well-known/agent-card.json")).digest("hex")}`);
  assert.match(green.get("index.html"), /rel="ai-catalog"/);
  assert.match(green.get("_headers"), /agent-card\.json/);
  const bare = await build(files, GREEN);
  assert.ok(!bare.has(".well-known/agent-card.json") && !bare.has(".well-known/ai-catalog.json"));
  assert.doesNotMatch(bare.get("index.html"), /ai-catalog|agent-card|Agent card/);
  assert.match(bare.get("README.md"), /build it again with its address/);
});

test("the headers a host needs are the ones this project's own server sends", () => {
  const headers = green.get("_headers");
  assert.ok(headers.includes(`\n/\n  Content-Security-Policy: ${pagePolicy("/")}\n`));
  assert.match(headers, /\/runtime\/sandbox-worker\.js\n {2}Content-Security-Policy: default-src 'none'; script-src blob:/);
  // The bridge must stay open to a frame on another site, so no rule covers it.
  assert.doesNotMatch(headers, /bridge|^\/\*/m);
});

test("the files a new site starts from are every file of this one but the kit, the tests and the cards", () => {
  const paths = files.map(([path]) => path);
  for (const path of ["index.html", "styles.css", "js/sponsor.js", "bridge/action-bridge.html", "runtime/index.js", "ui/hanken-grotesk.woff2", ".well-known/nsdeploy.json"]) assert.ok(paths.includes(path), path);
  assert.ok(!paths.some((path) => /^(kit|tests)\/|agent-card|ai-catalog/.test(path)));
});

test("a sponsor's details are filled in where they can be, and refused with a way out where they cannot", async () => {
  const given = { name: "Blue Ridge Kids Food Program", place: "Boone, North Carolina" };
  const sponsor = complete(given);
  assert.deepEqual([sponsor.short, sponsor.slug, sponsor.reference, sponsor.fictional, sponsor.rules.length], ["Blue Ridge Kids", "blue-ridge-kids", "BRK", true, 0]);
  assert.deepEqual(problems(sponsor), []);
  assert.deepEqual(problems(complete(GREEN)), []);
  assert.equal(complete({ ...given, name: "Éclair & Søn Food Program" }).slug, "eclair-s-n");
  const wrong = (change, field, words) => {
    const [first] = problems(complete({ ...given, ...change }));
    assert.equal(first?.field, field, JSON.stringify(change));
    assert.match(first.message, words);
  };
  wrong({ name: "" }, "name", /Give the sponsor's name/);
  wrong({ name: 'A"><script>alert(1)</script>' }, "name", /3 to 60 letters/);
  wrong({ place: "" }, "place", /Asheville/);
  wrong({ about: "Pays `${x}` for all the good meals." }, "about", /plain sentence/);
  wrong({ reference: "G1" }, "reference", /2 to 5 letters/);
  wrong({ onTimeDay: 31 }, "onTimeDay", /1 to 28/);
  wrong({ colors: { ink: "#777777" } }, "colors", /hard to read together/);
  wrong({ colors: { ink: "#ffffff" } }, "colors", /Trade them/);
  wrong({ colors: { ink: "red" } }, "colors", /six-digit hex/);
  wrong({ mark: [1, 2, 3, 4, 5] }, "mark", /30 to 100/);
  wrong({ homes: [{ number: "NC-1", home: "A", tier: "tier_3", enrolled: 2 }] }, "homes", /tier_1 or tier_2/);
  wrong({ rules: [{ text: "No hot dogs as the meat.", meals: ["lunch"], setAside: { foods: ["hot dog"] } }] }, "rules", /the part of the meal/);
  wrong({ rules: [{ text: "Fruit never counts at lunch.", meals: ["lunch"], setAside: { component: "fruit" } }] }, "example", /second choice/);
  await assert.rejects(build(files, { name: "x" }), /3 to 60 letters.*Asheville/);
});

test("a real sponsor trying the desk is told what is not connected, and is never called made up", async () => {
  const real = await build(files, { ...GREEN, fictional: false }, { site: HOME });
  const html = real.get("index.html");
  assert.match(html, /Trial<\/strong><p data-kit="note">The homes on this page are examples\. A claim signed here is kept only in this browser/);
  for (const path of ["index.html", "README.md", ".well-known/agent-card.json"]) assert.doesNotMatch(real.get(path), /fictional|made.up/i, path);
  assert.match(real.get("js/sponsor.js"), /"fictional": false/);
});

test("a name with an ampersand is safe in the page and plain in the data", async () => {
  const site = await build(files, { name: "Kids & Co Food Program", place: "Durham, North Carolina" });
  assert.ok(site.get("index.html").includes("<title>Kids &amp; Co Food Program"));
  assert.doesNotMatch(site.get("index.html"), /Kids & Co/);
  assert.ok(site.get("sponsor_desk.hocon").includes("Kids & Co Food Program"));
  assert.equal(JSON.parse(site.get("agent-manifest.json")).brand, "Kids & Co Food Program Assistant");
  // A name that holds the old one is not changed twice.
  const north = await build(files, { name: "Wren Hill North Food Program", place: "Durham, North Carolina" });
  assert.doesNotMatch(north.get("index.html"), /North North/);
});

test("two colours make both themes, and every word on them is easy to read", () => {
  const own = tones(TEMPLATE_COLORS);
  assert.equal(own.light["--surface"], "#ddd0b9");
  assert.equal(own.dark["--bg"].slice(0, 5), "#041f");
  for (const colors of [TEMPLATE_COLORS, GREEN.colors, { ink: "#5a1a3c", ground: "#eadfe0" }, { ink: "#111111", ground: "#f2f2ee" }]) {
    assert.equal(colorProblem(colors), null, JSON.stringify(colors));
    for (const theme of Object.values(tones(colors))) {
      for (const on of ["--bg", "--surface", "--surface-2", "--field"]) assert.ok(contrast(theme["--ink"], theme[on]) >= 4.5, `${JSON.stringify(colors)} ${on}`);
      assert.ok(contrast(theme["--muted"], theme["--surface"]) >= 4.5);
    }
  }
  assert.equal(icon(TEMPLATE_COLORS, TEMPLATE_MARK), read("../ui/favicon.svg"));
  for (const name of ["Green Gate", "Al", "Aaaaa", "Éclair"]) {
    const mark = markOf(name);
    assert.equal(mark.length, 5);
    assert.ok(mark.every((n) => n >= 36 && n <= 100) && Math.max(...mark) === 100, name);
  }
});

test("the icon file is a real icon in the sponsor's two colours, with the strokes where the drawn icon has them", () => {
  const colors = { ink: "#0a4230", ground: "#f3c846" };
  const mark = [100, 60, 80, 40, 100];
  const file = iconFile(colors, mark);
  const data = new DataView(file.buffer);
  const at16 = (at) => data.getUint16(at, true);
  const at32 = (at) => data.getUint32(at, true);
  assert.deepEqual([at16(0), at16(2), at16(4)], [0, 1, 1]);
  assert.deepEqual([file[6], file[7], at16(10), at16(12)], [32, 32, 1, 32]);
  assert.equal(at32(14) + at32(18), file.length);
  assert.deepEqual([at32(22), at32(26), at32(30), at16(34), at16(36)], [40, 32, 64, 1, 32]);
  const pixel = (x, y) => `#${[2, 1, 0].map((channel) => file[62 + ((31 - y) * 32 + x) * 4 + channel].toString(16).padStart(2, "0")).join("")}`;
  assert.equal(pixel(0, 0), colors.ink);
  assert.equal(pixel(31, 31), colors.ink);
  mark.forEach((percent, n) => {
    const height = Math.round(percent / 5);
    // The middle of each stroke, half way up it, and the same column just above its top.
    const middle = Math.floor(4 + n * 5 + 1.7 + height * 0.065);
    assert.equal(pixel(middle, 26 - Math.round(height / 2)), colors.ground, `stroke ${n + 1}`);
    assert.equal(pixel(middle, 26 - height - 1), colors.ink, `above stroke ${n + 1}`);
  });
  assert.deepEqual(new Uint8Array(readFileSync(new URL("../favicon.ico", import.meta.url))), iconFile(TEMPLATE_COLORS, TEMPLATE_MARK));
});

test("a rule about foods says what it does, and an address is read with no slash at its end", () => {
  const rule = foodRule(["hot dogs", "sausages"], "meat_alt");
  assert.equal(rule.text, "Hot dogs and sausages do not count as the meat at lunch or supper.");
  assert.equal(foodRule(["toaster pastries"], "grain").text, "Toaster pastries do not count as the grain at lunch or supper.");
  assert.deepEqual(problems(complete({ name: "Acme Food Program", place: "Durham, North Carolina", rules: [rule] })), []);
  for (const [given, read] of [["https://green.example.org/", "https://green.example.org"], ["https://name.github.io/green-gate/", "https://name.github.io/green-gate"], ["http://localhost:8086", "http://localhost:8086"]]) assert.equal(address(given), read);
  for (const bad of ["", "green.example.org", "javascript:alert(1)", "https://green.example.org/?a=1", "https://user:word@green.example.org", "ftp://green.example.org"]) assert.equal(address(bad), null, bad);
});

test("the kit's zip opens to the same files, byte for byte", async () => {
  const packed = Buffer.from(await zip([...green]));
  const end = packed.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const count = packed.readUInt16LE(end + 10);
  assert.equal(count, green.size);
  let at = packed.readUInt32LE(end + 16);
  for (let i = 0; i < count; i += 1) {
    const [size, nameSize, start] = [packed.readUInt32LE(at + 20), packed.readUInt16LE(at + 28), packed.readUInt32LE(at + 42)];
    const name = packed.toString("utf8", at + 46, at + 46 + nameSize);
    const body = start + 30 + packed.readUInt16LE(start + 26);
    const content = inflateRawSync(packed.subarray(body, body + size));
    assert.equal(content.equals(Buffer.from(green.get(name))), true, name);
    at += 46 + nameSize;
  }
  assert.equal(at, end);
});

test("the second sponsor's rule names the real sponsor it is modelled on, and a source needs an https address", async () => {
  const given = JSON.parse(readFileSync(new URL("../kit/green-gate.json", import.meta.url), "utf8"));
  const green = complete(given);
  assert.deepEqual(problems(green), []);
  const [basis] = new SponsorStore({ sponsor: green }).policy().housePolicyBasis;
  assert.match(basis, /^Modelled on a rule of Southern Adirondack Child Care Network, a real sponsor in New York\..*Green Gate, which is made up, goes one step further\. https:\/\/www\.saccn\.org\//);
  const [rule] = given.rules;
  for (const url of ["http://www.saccn.org/a.pdf", "javascript:alert(1)", "https://x.example/a.pdf?b=1"]) {
    assert.match(problems(complete({ ...given, rules: [{ ...rule, source: { ...rule.source, url } }] }))[0].message, /source/, url);
  }
});

test("the words on the page name the example the way a visitor would say it", () => {
  const words = wordsOf(complete({ name: "Acme Food Program", place: "Durham, North Carolina" }));
  assert.equal(words["ask-first"], "Would you pay with apple juice?");
  assert.equal(words["rules-lead"], "A meal that meets the federal meal pattern is paid.");
  assert.match(words.foot.html, /Acme.*Pays.*For.*Good.*Meals/);
  assert.match(wordsOf(complete({ name: "Transylvania Food Program", place: "Durham, North Carolina" })).foot.html, /We.*Pay.*For.*Good.*Meals/);
});
