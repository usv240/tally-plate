// Which agent may pass a sealed item (Neuro SAN's sly_data) to another site, and which may not.
//
// The list is read from the network this page publishes, the same file the runtime loads. So it
// shows the rule in force, and a change to the network changes the list.

/** What each sealed item holds, in plain words. An item with no entry is shown by its own name. */
const HOLDS = { claim: "the claim, with its month, counts and total" };

const readable = (name) => {
  const words = String(name).replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");

/**
 * The agents of a network that can reach another site, with what each may pass on.
 *
 * :param network: A built network, as in tally_plate.network.json.
 * :return: One {agent, name, keys, to} for each agent with a tool on another site. keys are the
 *   sealed items its allow rule names, and to are the other networks' addresses.
 */
export function sealedRoutes(network) {
  return (network?.tools ?? [])
    .filter((agent) => agent.function)
    .map((agent) => ({
      agent: agent.name,
      name: readable(agent.name),
      keys: [...(agent.allow?.to_downstream?.sly_data ?? [])],
      to: (agent.tools ?? []).filter((tool) => typeof tool === "string" && /^https?:/.test(tool)),
    }))
    .filter((route) => route.to.length);
}

/**
 * What a route may pass on, in a sentence.
 *
 * :param keys: The sealed items the agent's rule names.
 */
export function sealedWords(keys) {
  return keys.length ? `May pass on ${listed(keys.map((key) => HOLDS[key] ?? `"${key}"`))}. No model reads it.` : "Passes on nothing sealed.";
}

/**
 * The line above the list.
 *
 * :param written: How often each sealed item was written in this chat, by its name.
 */
export function sealedLine(written) {
  const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
  const said = Object.entries(written).map(([key, n]) => `${HOLDS[key]?.split(",")[0] ?? `"${key}"`}, ${times(n)}`);
  return said.length ? `Sealed by this page's code in this chat: ${listed(said)}.` : "Nothing has been sealed in this chat yet.";
}

/** What the page calls the site a network address belongs to. */
function siteOf(address, labels) {
  return /\/sponsor_desk$/.test(address) ? "your sponsor" : labels?.[address] ?? new URL(address).host;
}

export class Sealed {
  /** Draw the list from the published network. With no network to read, the list stays empty. */
  static async start(address) {
    const rows = document.querySelector("#sealed-rows");
    if (!rows) return;
    let network;
    try {
      network = await (await fetch(address)).json();
    } catch {
      return;
    }
    rows.replaceChildren(...sealedRoutes(network).map(({ name, keys, to }) => {
      const row = document.createElement("li");
      if (keys.length) row.className = "on";
      const who = document.createElement("div");
      const called = document.createElement("b");
      called.textContent = name;
      const where = document.createElement("span");
      where.textContent = `to ${listed(to.map((one) => siteOf(one, network.link_labels)))}`;
      who.append(called, where);
      const what = document.createElement("span");
      what.textContent = sealedWords(keys);
      row.append(who, what);
      return row;
    }));
  }

  /** Count what the page's code seals, from the runtime's own trace. */
  static watch(engine) {
    const draw = () => {
      const written = {};
      for (const event of engine.trace.events) {
        if (event.kind === "sly_data_written") for (const key of event.keys ?? []) written[key] = (written[key] ?? 0) + 1;
      }
      const line = document.querySelector("#sealed-line");
      const now = sealedLine(written);
      if (line && line.textContent !== now) line.textContent = now;
    };
    engine.trace.addEventListener("event", draw);
  }
}
