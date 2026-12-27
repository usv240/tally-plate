// Builds the cards that other agents and directories read to find a site: an A2A 1.0 agent card and
// the lines of an AI Catalog 0.9 (ai-catalog.io/spec). scripts/cards.mjs makes this project's cards
// with it, and the sponsor kit makes a new sponsor's, in the browser too.

export const VERSION = "1.0.0";
export const AGENTIC_WEB = "https://github.com/cognizant-ai-labs/agentic-web";

export const asFile = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function digest(content) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return `sha256:${[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The A2A agent card of a site's front agent, as the file's text.
 *
 * :param agent: name, slug, network, guide (a place on its page), description, tags and skills.
 * :param site: The site's address, with no trailing slash.
 * :param publisher: Who made it: {name, url}.
 */
export function agentCard({ name, description, network, guide, skills }, site, publisher) {
  return asFile({
    name,
    description,
    version: VERSION,
    provider: { organization: publisher.name, url: publisher.url },
    documentationUrl: `${site}/${guide}`,
    iconUrl: `${site}/ui/favicon.svg`,
    // The agent runs in the caller's own browser, as the open agentic web spec describes: the
    // caller loads the network from this address. There is no server that answers A2A calls.
    supportedInterfaces: [{ url: `${site}/${network}`, protocolBinding: "nsdeploy-link/v1", protocolVersion: "1" }],
    capabilities: {
      streaming: false,
      pushNotifications: false,
      extensions: [{ uri: AGENTIC_WEB, description: "Loaded and run by the caller's own page with the open agentic web runtime, after the visitor agrees.", required: false }],
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills,
  });
}

/**
 * One line of a catalog. Its digest is of the card's bytes, so a reader can check what it fetched.
 *
 * :param kind: "agent" or "mcp".
 */
export async function entry({ slug, network, tags }, site, publisher, { kind, type, url, content, displayName, description, version }) {
  return {
    identifier: `urn:air:${new URL(site).hostname}:${slug}:${kind}`,
    type,
    url,
    displayName,
    description,
    version,
    tags: kind === "mcp" ? [...tags.filter((tag) => tag !== "mcp"), "mcp", "read-only"] : [...tags, "agentic-web"],
    digest: await digest(content),
    publisher: { identifier: new URL(publisher.url).hostname, displayName: publisher.name },
    ...(kind === "agent" ? { extensions: { [AGENTIC_WEB]: { network, address: `${site}/${network}`, manifest: `${site}/agent-manifest.json` } } } : {}),
  };
}

/** The catalog line of a site's front agent. */
export const agentEntry = (agent, site, publisher) =>
  entry(agent, site, publisher, {
    kind: "agent",
    type: "application/a2a-agent-card+json",
    url: `${site}/.well-known/agent-card.json`,
    content: agentCard(agent, site, publisher),
    displayName: agent.name,
    description: agent.description,
    version: VERSION,
  });

/** A site's catalog, as the file's text. */
export const catalog = ({ name, guide }, site, entries) =>
  asFile({
    specVersion: "0.9",
    host: { displayName: name, identifier: new URL(site).hostname, documentationUrl: `${site}/${guide}` },
    entries,
  });

/** What a sponsor's agent does, for its card. */
export function sponsorAgent({ name, slug, fictional, example }) {
  const foods = example.foods.map((food) => food.name).join(", ");
  return {
    name,
    slug,
    network: "sponsor_desk",
    guide: "#claims-policy",
    description: `The agent of ${fictional ? "a fictional food program sponsor, made for a demo" : "a food program sponsor"}. It answers a home's agent about claim deadlines, payment rates and its own meal rules, and takes a month's claim once the provider signs.`,
    tags: ["child-care", "food-program", "sponsor", "claims", ...(fictional ? ["demo"] : [])],
    skills: [
      {
        id: "precheck-meal",
        name: "Say whether it would pay for a meal",
        description: "Judges a meal by the federal meal pattern and then by the rules this sponsor's agreement adds.",
        tags: ["meal-pattern", "sponsor-rules"],
        examples: [`Would you pay for a lunch of ${foods} and ${example.choices[0].name}?`],
      },
      {
        id: "claim-policy",
        name: "Deadlines and rates",
        description: "Says which month's claim is open, when it is due and what each meal pays at tier I and tier II.",
        tags: ["claims", "rates"],
        examples: ["Which month's claim can I file today, and when is it due?", "What do you pay per child for lunch at tier 1 and tier 2?"],
      },
      {
        id: "take-claim",
        name: "Take a month's claim",
        description: "Receives the month's counts from a home's own agent, compares them with a sealed copy, and files them once the provider signs in the sponsor's window.",
        tags: ["claims", "human-approval", "sly-data"],
      },
    ],
  };
}
