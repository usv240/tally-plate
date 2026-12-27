// The runtime's visitor patch, in each site's copy of the runtime (scripts/apply_visitor_patch.mjs):
// a deleted setup leaves no key in the tab, a consent card shows the whole request, and a partner's
// hidden frame has 30 seconds to answer.
// Run from the project folder with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const SITES = ["tally", "sponsor", "desk"];

class Storage {
  items = new Map();
  getItem(name) { return this.items.get(name) ?? null; }
  setItem(name, value) { this.items.set(name, String(value)); }
  removeItem(name) { this.items.delete(name); }
}

for (const site of SITES) {
  test(`${site}: deleting a setup removes its key from the tab, and leaves another key alone`, async () => {
    globalThis.localStorage = new Storage();
    globalThis.sessionStorage = new Storage();
    try {
      const byok = await import(new URL(`../sites/${site}/runtime/byok.js`, import.meta.url).href);
      const setup = { name: "First", key: "made-up-key-one", router: "https://api.example/v1", model: "m" };
      const { profile } = byok.upsertByokProfile(setup);

      byok.saveTabByokSetup(setup);
      byok.deleteByokProfile(profile.id);
      assert.ok(![...sessionStorage.items.values(), ...localStorage.items.values()].join().includes("made-up-key-one"));
      assert.equal(byok.loadTabByokSetup().key, "");

      const again = byok.upsertByokProfile(setup).profile;
      byok.saveTabByokSetup({ ...setup, key: "made-up-key-two" });
      byok.deleteByokProfile(again.id);
      assert.equal(byok.loadTabByokSetup().key, "made-up-key-two");
    } finally {
      delete globalThis.localStorage;
      delete globalThis.sessionStorage;
    }
  });

  test(`${site}: a slow partner has 30 seconds before a window is asked for`, () => {
    const transport = readFileSync(new URL(`../sites/${site}/runtime/action-transport.js`, import.meta.url), "utf8");
    assert.ok(transport.includes("popup ? 120000 : 30000"));
  });

  test(`${site}: the consent card does not shorten the request`, () => {
    const ui = readFileSync(new URL(`../sites/${site}/runtime/ui.js`, import.meta.url), "utf8");
    assert.ok(ui.includes("“${escapeHtml(info.requestText)}”"));
    assert.ok(!ui.includes("requestText.slice("));
  });
}
