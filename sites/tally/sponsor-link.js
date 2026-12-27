// The sponsor this home files with. The assistant's questions about a meal, and every claim, go to
// the one connected here.
//
// Only the visitor connects a sponsor, with a button on the page. No agent has a tool for it, so
// nothing a model says or another site writes can change where a claim goes. The card that asks
// before each contact names a sponsor from the list below or, for one the visitor typed in, by its
// address: a site cannot choose the name the visitor reads there.
import { App, TallyPage } from "./script.js";

/** The name every sponsor's network has, here and in the sponsor kit. */
const NETWORK = "sponsor_desk";
const HEX = /^#[0-9a-f]{6}$/i;
const thisMachine = (host) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host);
/** A name's bare letters, so that "W r é n H1ll" reads as "wrenhill". A capital i, an l and a 1 look alike. */
const letters = (text) => text.normalize("NFKD").toLowerCase().replace(/[l1|]/g, "i").replace(/0/g, "o").replace(/[^a-z]/g, "");

/** The WCAG contrast of a dark hex color and a light one, up to 21. It is below 1 when they are the wrong way round. */
function contrast(dark, light) {
  const shine = (hex) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, at) => {
    const c = parseInt(hex.slice(1 + at * 2, 3 + at * 2), 16) / 255;
    return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
  return (shine(light) + 0.05) / (shine(dark) + 0.05);
}

export class SponsorLink {
  /** The sponsors this page knows. Both are made up. Their own sites say the same, and a test compares them. */
  static KNOWN = [
    {
      ...TallyPage.PROVIDER.sponsor,
      place: "Durham, North Carolina",
      rule: "Shop-bought chicken nuggets, fish sticks and meatballs count as the meat only with a CN label on file.",
      refuses: "nuggets",
      look: { ink: "#062b8a", ground: "#e6dbc7", mark: [36, 70, 100, 70, 36] },
    },
    {
      name: "Green Gate Food Program",
      page: "http://localhost:8084/green-gate/",
      place: "Asheville, North Carolina",
      rule: "A hot dog or a sausage does not count as the meat at lunch or supper.",
      refuses: "hotDog",
      look: { ink: "#0a4230", ground: "#dde3d3", mark: [100, 58, 58, 58, 100] },
    },
  ];
  /** Two lunches the federal rules pay for. Each sponsor above turns one of them down. */
  static LUNCHES = {
    nuggets: { called: "a nugget lunch", food: "A chicken nugget lunch", foods: "milk, chicken nuggets, brown rice, green beans and orange slices" },
    hotDog: { called: "a hot dog lunch", food: "A hot dog", foods: "milk, a hot dog, brown rice, green beans and orange slices" },
  };
  static LIMIT_MS = 8000;

  /** What this page calls each sponsor it has dealt with in this visit, by the sponsor's page. */
  static names = new Map([...SponsorLink.KNOWN, App.page.sponsor].map(({ page, name }) => [page, name]));
  /** The page of the sponsor the agents use now. Null until the runtime has started. */
  static applied = null;
  static working = false;

  /** The sponsor's page an address belongs to, or undefined. A site can sit in a folder of another's address. */
  static pageOf(address) {
    return [...SponsorLink.names.keys()].filter((one) => address.startsWith(one)).sort((a, b) => b.length - a.length)[0];
  }

  /** The lunch for the two sides to argue about, and whether this page knows that the connected sponsor turns it down. */
  static disputed() {
    const known = SponsorLink.KNOWN.find((one) => one.page === App.page.sponsor.page);
    return { ...SponsorLink.LUNCHES[known?.refuses ?? "nuggets"], known: Boolean(known) };
  }

  /** A sponsor's address as people say it. */
  static addressOf(page) {
    return page.replace(/^https?:\/\//, "").replace(/\/$/, "");
  }

  // Finding one -----------------------------------------------------------------------------

  /**
   * Read an address the way a visitor pastes it: with or without https, with a file name or a # part.
   *
   * :param here: This page's own address.
   * :return: {page}, which ends in a slash, or {reason}.
   */
  static readAddress(typed, here = document.URL) {
    const text = String(typed).trim();
    // A site that runs on the visitor's own computer has no https, and only a page that does too can reach it.
    const near = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(text);
    if (near && !thisMachine(new URL(here).hostname)) return { reason: "That address is on your own computer. Put the desk online, then paste its https address." };
    const whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${near ? "http" : "https"}://${text}`;
    if (!text || !URL.canParse(whole) || whole.length > 200) return { reason: "Paste the sponsor's whole address, such as https://sponsor.example.org." };
    const url = new URL(whole);
    if (url.protocol === "http:" && !near) return { reason: "That address starts with http. Use the one with https, so nobody along the way can change what your sponsor says." };
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || !/[.:]|^localhost$/.test(url.hostname)) return { reason: "Paste the sponsor's whole address, such as https://sponsor.example.org." };
    const page = url.origin + url.pathname.replace(/(?:index\.html|agent-manifest\.json|sponsor_desk)$/, "").replace(/\/*$/, "/");
    return page === new URL("./", here).href ? { reason: "That is this page's own address. Paste your sponsor's." } : { page };
  }

  /**
   * Find out whether an address is a sponsor's desk. This reads one public file there and sends nothing.
   *
   * :param typed: What the visitor typed.
   * :param options.get: The fetch to use. The page passes nothing.
   * :return: {ok: true, sponsor} or {ok: false, reason}.
   */
  static async find(typed, { get = fetch, here } = {}) {
    const { page, reason } = SponsorLink.readAddress(typed, here);
    if (reason) return { ok: false, reason };
    const known = SponsorLink.KNOWN.find((one) => one.page === page);
    if (known) return { ok: true, sponsor: known };
    // The address is the name: on the card, in the ledger and in what the agents read.
    const name = SponsorLink.addressOf(page);
    SponsorLink.names.set(page, name);
    let manifest;
    try {
      const reply = await get(`${page}agent-manifest.json`, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: AbortSignal.timeout(SponsorLink.LIMIT_MS) });
      manifest = reply.ok ? await reply.json().catch(() => null) : null;
    } catch {
      return { ok: false, reason: `${name} did not answer. Check the address. If it is right, its host must let other sites read the file agent-manifest.json.` };
    }
    const networks = Array.isArray(manifest?.networks) ? manifest.networks : [];
    if (!networks.length) return { ok: false, reason: `${name} is there, but it has no agents for this page to ask. Your sponsor can make a desk that does.` };
    if (!networks.some((network) => network?.name === NETWORK)) return { ok: false, reason: `${name} has agents, but none of them is a sponsor's desk. A sponsor's network is named ${NETWORK}.` };
    return { ok: true, sponsor: { name, page, title: SponsorLink.titleIn(manifest), look: SponsorLink.lookIn(manifest) } };
  }

  /** What a site calls itself, cut short, or "" when it says it is a sponsor this page knows at another address. */
  static titleIn(manifest) {
    // Latin letters only: an alphabet with look-alikes could spell another sponsor's name.
    const title = String(manifest.brand ?? "").normalize("NFKC").replace(/[^\p{Script=Latin}\p{Nd} .,&'()-]/gu, " ").replace(/\s+/g, " ").replace(/ assistant$/i, "").trim().slice(0, 60);
    const taken = SponsorLink.KNOWN.some(({ name }) => letters(title).includes(letters(name.replace(/ food program$/i, ""))));
    return taken ? "" : title;
  }

  /** A site's own two colors and mark, or null when they are missing or hard to read. */
  static lookIn({ theme }) {
    const { primary: ink, ground, mark } = theme ?? {};
    if (!HEX.test(ink) || !HEX.test(ground) || contrast(ink, ground) < 4.5) return null;
    const sound = Array.isArray(mark) && mark.length === 5 && mark.every((n) => Number.isInteger(n) && n >= 30 && n <= 100);
    return { ink, ground, mark: sound ? mark : [60, 60, 60, 60, 60] };
  }

  // Connecting it ---------------------------------------------------------------------------

  /** File with this sponsor from now on. :return: {ok: true} or {ok: false, reason}. */
  static connect({ name, page, title, look }) {
    if (SponsorLink.working) return { ok: false, reason: "The assistant is still working on an answer. Connect the sponsor when it has finished." };
    const known = SponsorLink.KNOWN.some((one) => one.page === page);
    App.page.setSponsor(known ? { name, page } : { name, page, title, look });
    return { ok: true };
  }

  /**
   * Hand the choice to the agents, now and after each change.
   *
   * :param engine: The runtime's engine, once it has started.
   * :param toolName: The runtime's own function that makes a tool's name from its address.
   */
  static start(engine, toolName) {
    Object.assign(SponsorLink, { engine, toolName });
    SponsorLink.written = engine.top.network.config.tools.map((agent) => ({ agent, tools: agent.tools ?? [], instructions: agent.instructions ?? "" }));
    SponsorLink.applied = TallyPage.PROVIDER.sponsor.page;
    SponsorLink.fresh = true;
    engine.trace.addEventListener("event", ({ detail }) => {
      if (detail.kind !== "run") return;
      SponsorLink.working = detail.phase === "start";
      SponsorLink.fresh = false;
    });
    App.page.subscribe(SponsorLink.apply);
    SponsorLink.apply();
  }

  /** Point every agent that asks the sponsor at the one in use. The runtime reads an agent's tools when that agent starts. */
  static apply() {
    const { engine, applied: before } = SponsorLink;
    const { name, page } = App.page.sponsor;
    if (page === before) return;
    const first = TallyPage.PROVIDER.sponsor.page + NETWORK;
    const address = page + NETWORK;
    const tool = SponsorLink.toolName(new URL(address).pathname.slice(1));
    // A chat that heard from another sponsor must not answer for this one from memory.
    const note = SponsorLink.fresh ? "" : `\nThe provider's sponsor is now ${name}. What another sponsor said earlier in this chat does not hold for this one: ask again.`;
    for (const { agent, tools, instructions } of SponsorLink.written) {
      if (!tools.includes(first)) continue;
      agent.tools = tools.map((ref) => (ref === first ? address : ref));
      agent.instructions = instructions.replaceAll(NETWORK, tool) + note;
    }
    const { network } = engine.top;
    const labels = { ...network.linkLabels, [address]: name };
    delete labels[before + NETWORK];
    network.linkLabels = labels;
    // The runtime's own set for addresses a visitor entered. Only the sponsor in use is in it.
    engine.runtimeAllowedPeers.delete(new URL(before).origin);
    engine.runtimeAllowedPeers.add(new URL(page).origin);
    // "Always allow" was said to one sponsor, so the next one asks again.
    for (const site of [before, page]) engine.consent.delete(new URL(site).host);
    engine.trace.note("link", { origin: new URL(engine.top.base).host, network: network.name, reference: NETWORK, target: address });
    SponsorLink.applied = page;
  }
}
