// Each site's runtime is the organizers' own, plus the patches in patches/ and nothing else. So a
// reader can see every line that was changed, and each patch can go back to their repository.
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const RUNTIME = "skills/agentify-website/runtime";
const PATCHES = {
  tally: ["runtime-consent", "runtime-image-attachment", "runtime-log", "runtime-usage", "runtime-otari-host", "runtime-visitor"],
  sponsor: ["runtime-consent", "runtime-log", "runtime-usage", "runtime-otari-host", "runtime-visitor"],
  desk: ["runtime-consent", "runtime-log", "runtime-usage", "runtime-otari-host", "runtime-visitor"],
};

/** The text of every file in a folder, by name, with plain line endings. */
function texts(folder) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return new Map(files.map((entry) => {
    const path = join(entry.parentPath, entry.name);
    return [path.slice(folder.length + 1).replaceAll("\\", "/"), readFileSync(path, "utf8").replace(/\r\n/g, "\n")];
  }).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const theirs = texts(join(root, "vendor", "agentic-web", RUNTIME));

/** The organizers' runtime after some patches, applied the way a maintainer would. */
function patched(names) {
  const work = mkdtempSync(join(tmpdir(), "tally-runtime-"));
  try {
    for (const [name, text] of theirs) {
      const path = join(work, RUNTIME, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
    for (const name of names) execFileSync("git", ["-c", "core.autocrlf=false", "apply", join(root, "patches", `${name}.patch`)], { cwd: work, stdio: "pipe" });
    return texts(join(work, RUNTIME));
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

for (const [site, names] of Object.entries(PATCHES)) {
  test(`the ${site} runtime is the organizers' runtime with ${names.length} patches`, () => {
    const expected = patched(names);
    const ours = texts(join(root, "sites", site, "runtime"));
    assert.deepEqual([...ours.keys()], [...expected.keys()]);
    for (const [name, text] of expected) assert.ok(ours.get(name) === text, `sites/${site}/runtime/${name} has a change that no patch explains`);
  });
}

test("Connect with Otari signs in on Otari's API host, which is where the sign-in is served", () => {
  for (const site of Object.keys(PATCHES)) {
    const text = readFileSync(join(root, "sites", site, "runtime", "otari-connect.js"), "utf8");
    for (const name of ["ISSUER", "AUTHORIZE_URL", "TOKEN_URL"]) {
      assert.match(text, new RegExp(`static ${name} = "https://api\\.otari\\.ai[/"]`), `${site}: ${name}`);
    }
    // otari.ai itself answers 404 "wrong_host" for every address under /api.
    assert.doesNotMatch(text, /"https:\/\/otari\.ai\/api\//, site);
  }
});

test("each patch applies to the organizers' runtime on its own", () => {
  for (const name of PATCHES.tally) assert.notDeepEqual(patched([name]), theirs, name);
});
