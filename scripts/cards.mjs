// The cards other agents and directories read to find these sites:
//
//   /.well-known/agent-card.json   one A2A agent card for each site's front agent
//   /.well-known/ai-catalog.json   what each site publishes; Tally Plate's lists all four parts,
//                                  so registering that one file lists the whole demo
//   /mcp/server-card               the rulebook's MCP server card (served from server-card.json)
//
// The addresses in them depend on where the sites run, and some stand without a scheme
// (urn:air:<host>:…), so a search and replace of origins cannot fix them. That is why both
// scripts/sync_shared.mjs (this machine) and scripts/build_deployment.mjs (hosting) write them
// from here. Formats: A2A 1.0, AI Catalog 0.9 (ai-catalog.io/spec) and MCP's SEP-2127.
import { PROTOCOL_VERSIONS, SERVER_INFO } from "../services/desk/identity.mjs";
import { SPONSOR } from "../sites/sponsor/js/sponsor.js";
import { agentCard, agentEntry, asFile, catalog, entry, sponsorAgent } from "../sites/sponsor/kit/cards.mjs";

export const LOCAL = { tally: "http://127.0.0.1:8083", sponsor: "http://localhost:8084", desk: "http://[::1]:8085" };

const AGENTS = {
  tally: {
    name: "Tally Plate",
    slug: "tally-plate",
    network: "tally_plate",
    guide: "#how",
    description: "Tells a home child care provider, before a meal is served, whether the federal food program will pay for it and which food completes it. Works out the month's claim and files it with the sponsor after the provider signs.",
    tags: ["child-care", "food-program", "cacfp", "meal-check", "claims"],
    skills: [
      {
        id: "check-plate",
        name: "Check a plate",
        description: "Reads the foods of a breakfast, lunch, supper or snack, says whether the program will pay for it, and names the food that completes it. The verdict comes from plain code.",
        tags: ["meal-pattern", "cacfp"],
        examples: ["Lunch today is milk, chicken, brown rice and green beans. Will it be paid?"],
      },
      {
        id: "argue-both-sides",
        name: "Argue both sides",
        description: "One agent argues for the plate under the federal rules, a second asks the sponsor's own agent, and a conclusion says what to serve.",
        tags: ["debate", "cross-site"],
        examples: ["Argue both sides: lunch of milk, chicken nuggets, brown rice, green beans and orange slices."],
      },
      {
        id: "month-claim",
        name: "Work out and file the month's claim",
        description: "Adds up the month from the meal log and asks the sponsor's agent to take the claim. The provider checks it and signs in the sponsor's own window.",
        tags: ["claims", "human-approval"],
        examples: ["What is this month's claim so far, and how much did I lose on meals that did not count?", "File last month's claim with my sponsor."],
      },
      {
        id: "coming-rules",
        name: "Look ahead to proposed rules",
        description: "Judges the same meals by USDA's proposal of December 2026 and shows what each stage would change.",
        tags: ["rules", "planning"],
        examples: ["What would USDA's proposed rule change for my meals?"],
      },
    ],
  },
  sponsor: sponsorAgent(SPONSOR),
  desk: {
    name: "Meal Pattern Desk",
    slug: "meal-pattern-desk",
    network: "meal_pattern_desk",
    guide: "#agents",
    description: "The federal food program's meal pattern for child care and its payment rates, with the rule version on every answer. An independent project, separate from the USDA.",
    tags: ["child-care", "food-program", "rulebook", "mcp"],
    skills: [
      {
        id: "meal-pattern",
        name: "What a meal needs",
        description: "Lists the parts a breakfast, lunch, supper or snack needs, and the milk for each age.",
        tags: ["meal-pattern"],
        examples: ["What does a lunch need to count, and what milk do I serve a two-year-old?"],
      },
      {
        id: "check-meal",
        name: "Check a meal",
        description: "Says whether the parts of a meal are complete under the current rules, and what is missing.",
        tags: ["meal-pattern", "check"],
        examples: ["Does a snack of apple juice and milk count?"],
      },
      {
        id: "payment-rate",
        name: "What a meal pays",
        description: "Gives the day care home rates by meal and tier, and the total for a count of meals.",
        tags: ["rates"],
        examples: ["What does a tier 2 home get for 40 lunches?"],
      },
      {
        id: "rule-versions",
        name: "Which rules, and what may change",
        description: "Names the version and source of the rules, and lists what USDA has proposed to change and from when.",
        tags: ["rules", "sources"],
        examples: ["Which version of the rules are these, and where do they come from?", "What has USDA proposed to change, and when would it start?"],
      },
    ],
  },
};

/** The rulebook's MCP server card. A description may have 100 characters at most. */
function serverCard(origins) {
  const { hostname } = new URL(origins.desk);
  const publisher = /^[a-z0-9.-]+$/i.test(hostname) ? hostname.split(".").reverse().join(".") : "localhost";
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: `${publisher}/${AGENTS.desk.slug}`,
    title: SERVER_INFO.title ?? AGENTS.desk.name,
    version: SERVER_INFO.version,
    description: "What a child care meal needs and what it pays under the federal food program. Read-only.",
    websiteUrl: `${origins.desk}/${AGENTS.desk.guide}`,
    icons: [{ src: `${origins.desk}/ui/favicon.svg`, mimeType: "image/svg+xml", sizes: ["any"] }],
    remotes: [{ type: "streamable-http", url: `${origins.desk}/mcp`, supportedProtocolVersions: PROTOCOL_VERSIONS }],
  };
}

/**
 * The card files of one site, by path inside the site's folder.
 *
 * :param site: "tally", "sponsor" or "desk".
 * :param origins: {tally, sponsor, desk}, each an origin with no trailing slash.
 */
export async function cardsFor(site, origins) {
  const publisher = { name: AGENTS.tally.name, url: `${origins.tally}/` };
  const mcp = asFile(serverCard(origins));
  const agents = (...names) => names.map((name) => agentEntry(AGENTS[name], origins[name], publisher));
  const tools = () => entry(AGENTS.desk, origins.desk, publisher, {
    kind: "mcp",
    type: "application/mcp-server-card+json",
    url: `${origins.desk}/mcp/server-card`,
    content: mcp,
    displayName: "Meal Pattern Desk tools",
    description: JSON.parse(mcp).description,
    version: SERVER_INFO.version,
  });
  const listed = { tally: () => [...agents("tally", "sponsor", "desk"), tools()], sponsor: () => agents("sponsor"), desk: () => [...agents("desk"), tools()] };
  return {
    ".well-known/agent-card.json": agentCard(AGENTS[site], origins[site], publisher),
    ".well-known/ai-catalog.json": catalog(AGENTS[site], origins[site], await Promise.all(listed[site]())),
    ...(site === "desk" ? { "server-card.json": mcp } : {}),
  };
}
