// Who may pass a sealed item to another site: read from the published network, in plain words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sealedLine, sealedRoutes, sealedWords } from "../sealed.js";

const network = JSON.parse(readFileSync(new URL("../tally_plate.network.json", import.meta.url), "utf8"));

test("only the claim clerk may pass a sealed item on, and only the claim", () => {
  const routes = sealedRoutes(network);
  assert.deepEqual(routes.map(({ agent, keys }) => [agent, keys]), [["tally_assistant", []], ["claim_clerk", ["claim"]], ["plate_sceptic", []]]);
  const clerk = routes.find((route) => route.agent === "claim_clerk");
  assert.equal(clerk.name, "Claim clerk");
  assert.deepEqual(clerk.to, ["http://localhost:8084/sponsor_desk"]);
  // An agent that reaches no other site is not in the list.
  assert.ok(!routes.some((route) => ["plate_advocate", "sponsor_finder"].includes(route.agent)));
});

test("a change to the network changes the list", () => {
  const changed = structuredClone(network);
  changed.tools.find((agent) => agent.name === "plate_sceptic").allow = { to_downstream: { sly_data: ["claim", "day"] } };
  delete changed.tools.find((agent) => agent.name === "claim_clerk").allow;
  assert.deepEqual(sealedRoutes(changed).map(({ agent, keys }) => [agent, keys]), [["tally_assistant", []], ["claim_clerk", []], ["plate_sceptic", ["claim", "day"]]]);
  assert.deepEqual(sealedRoutes({}), []);
});

test("the words say what may be passed on, and what was sealed in the chat", () => {
  assert.equal(sealedWords(["claim"]), "May pass on the claim, with its month, counts and total. No model reads it.");
  assert.equal(sealedWords(["claim", "day"]), 'May pass on the claim, with its month, counts and total and "day". No model reads it.');
  assert.equal(sealedWords([]), "Passes on nothing sealed.");
  assert.equal(sealedLine({}), "Nothing has been sealed in this chat yet.");
  assert.equal(sealedLine({ claim: 2 }), "Sealed by this page's code in this chat: the claim, twice.");
});
