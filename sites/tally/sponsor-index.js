// Looks for food program sponsors in the NANDA Index, the public index of agents.
//
// The words it searches for are fixed here, so nothing about this home can reach the index. What
// comes back was written by strangers, so code picks out the sponsors and passes on only a name,
// a publisher and an address, each cut short. No model reads a stranger's own description.
//
// Finding a sponsor here gives it no access. The page contacts the partners its manifest lists and
// the sponsor the visitor connected (sponsor-link.js), and no agent can add to either.

export class SponsorIndex {
  static NAME = "NANDA Index";
  static ADDRESS = "https://api.nandaindex.org/api/v1/agentic-search";
  static WORDS = "child care food program sponsor";
  static LIMIT_MS = 8000;

  /**
   * Search the index, once the visitor has agreed.
   *
   * :param options.ask: Shows the card and returns "allow" or anything else for no.
   * :param options.partner: The sponsor this page already works with: {name, page}.
   * :param options.signal: Stops the search when the message is stopped.
   * :param options.get: The fetch to use. The page passes nothing.
   * :return: {ok, index, searchedFor, agentsFound, sponsors, worksWith, note} or {ok: false, reason}.
   */
  static async find({ ask, partner, signal, get = fetch } = {}) {
    const url = new URL(SponsorIndex.ADDRESS);
    const answer = await ask?.({
      kind: "mcp",
      phase: "call",
      peerLabel: SponsorIndex.NAME,
      peerOrigin: url.host,
      requestText: `Search the public index for: ${SponsorIndex.WORDS}`,
    });
    if (answer !== "allow") return { ok: false, reason: `The visitor did not agree, so the ${SponsorIndex.NAME} was not searched.` };

    url.search = new URLSearchParams({ q: SponsorIndex.WORDS, limit: "20" });
    let found;
    try {
      const limit = AbortSignal.timeout(SponsorIndex.LIMIT_MS);
      const response = await get(url.href, { credentials: "omit", referrerPolicy: "no-referrer", signal: signal ? AbortSignal.any([signal, limit]) : limit });
      if (!response.ok) throw new Error(String(response.status));
      found = await response.json();
      if (!Array.isArray(found?.candidates)) throw new Error("no list");
    } catch {
      if (signal?.aborted) throw signal.reason;
      return { ok: false, reason: `The ${SponsorIndex.NAME} did not answer. Nothing changed, so it can be asked again in a minute.` };
    }

    const sponsors = found.candidates.filter(SponsorIndex.isSponsor).slice(0, 10).map((agent) => SponsorIndex.entry(agent, partner)).filter(Boolean);
    const agents = `${found.candidates.length} agent${found.candidates.length === 1 ? "" : "s"}`;
    return {
      ok: true,
      index: SponsorIndex.NAME,
      searchedFor: SponsorIndex.WORDS,
      agentsFound: found.candidates.length,
      sponsors,
      worksWith: partner.name,
      note: sponsors.length
        ? `The index answered with ${agents}, and ${sponsors.length === 1 ? "one is a food program sponsor" : `${sponsors.length} are food program sponsors`}. This page files with ${partner.name}. Only you can connect another: check its address with them, then paste it under “Connect your sponsor”.`
        : `The index answered with ${agents}, and no food program sponsor is among them yet. This page already works with ${partner.name}.`,
    };
  }

  /** Whether an entry says it is a sponsor of the food program. Plain words, so no text in it can argue. */
  static isSponsor(agent) {
    const said = [agent?.displayName, agent?.description, ...(Array.isArray(agent?.tags) ? agent.tags : [])].filter((part) => typeof part === "string").join(" ").toLowerCase();
    return /\bsponsors?\b/.test(said) && /\bfood[- ]program|\bcacfp\b|\bchild[- ]?care\b/.test(said);
  }

  /** What an agent may read about one sponsor, or null for an address that is not a public https page. */
  static entry(agent, partner) {
    const short = (text, most) => String(text ?? "").replace(/[^\p{L}\p{N} .,&'()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most);
    let site;
    try {
      site = new URL(agent.url);
    } catch {
      return null;
    }
    if (site.protocol !== "https:") return null;
    return {
      name: short(agent.displayName, 60) || site.host,
      publisher: short(agent.publisher?.displayName, 60),
      address: site.origin,
      worksWithThisPage: site.href.startsWith(partner.page),
    };
  }
}
