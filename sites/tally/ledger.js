// Counts each time this page contacts another site, and checks what it sends for a child's name
// or the provider's number. It keeps counts only, never what was sent.
//
// It wraps fetch before the assistant starts, so it sees every request the runtime makes to a
// model provider, a partner site or an MCP server. Two things travel another way and are
// counted too: a message to the action a partner shares, and a partner's page opened in a frame
// or a window. The keyless demo script answers inside the page, so it never shows here.
export class Ledger {
  static rows = new Map(); // a site's address -> {asked, read, opened, bytes}
  static privateFound = 0;
  static listeners = new Set();

  /**
   * Start counting.
   *
   * :param privateWords: Returns the words that must not leave: names and numbers.
   * :param partner: Returns the address of the one site whose shared actions this page calls.
   * :param siteOf: Returns the site an address belongs to, or undefined to count it under its origin.
   * :param target: The object whose functions to wrap. The page passes nothing.
   */
  static install(privateWords, partner, siteOf, target = globalThis) {
    if (target.fetch?.ledger) return;
    const own = target.location?.origin;
    const contact = (address, how, sent) => Ledger.contact(address, how, sent, { words: privateWords(), own, siteOf });
    const network = target.fetch.bind(target);
    const counted = (input, init) => {
      const body = typeof init?.body === "string" ? init.body : "";
      contact(input?.url ?? input, body ? "asked" : "read", body);
      return network(input, init);
    };
    counted.ledger = true;
    target.fetch = counted;

    const port = target.MessagePort?.prototype;
    if (port) {
      const send = port.postMessage;
      port.postMessage = function (message, ...rest) {
        if (message?.type === "execute") contact(partner(), "asked", JSON.stringify(message));
        return send.call(this, message, ...rest);
      };
    }

    if (typeof target.open === "function") {
      const open = target.open.bind(target);
      target.open = (url, ...rest) => {
        if (url) contact(url, "opened", "");
        return open(url, ...rest);
      };
    }
    if (typeof target.PerformanceObserver === "function") {
      new target.PerformanceObserver((list) => {
        for (const { initiatorType, name } of list.getEntries()) {
          if (initiatorType === "iframe") contact(name, "opened", "");
        }
      }).observe({ type: "resource", buffered: true });
    }
  }

  /**
   * Count one contact with another site.
   *
   * :param address: Where it went. This page's own addresses are not counted.
   * :param how: "asked" for a message, "read" for a request with no message, "opened" for a page.
   * :param sent: The message.
   * :param options.words: The private words to look for in the message and in the address.
   * :param options.own: This page's origin.
   * :param options.siteOf: See install().
   */
  static contact(address, how, sent, { words, own, siteOf = () => undefined }) {
    let url;
    try {
      url = new URL(address, own);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || url.origin === own) return;
    let asked = `${url.pathname}${url.search}${url.hash}`;
    try {
      asked = decodeURIComponent(asked);
    } catch {
      // A stray % sign: check the text as it is.
    }
    const site = siteOf(url.href) ?? url.origin;
    const row = Ledger.rows.get(site) ?? { asked: 0, read: 0, opened: 0, bytes: 0 };
    row[how] += 1;
    row.bytes += sent.length;
    Ledger.rows.set(site, row);
    const text = `${asked} ${sent}`;
    if (words.some((word) => new RegExp(`(?<![a-z])${word}(?![a-z])`, "i").test(text))) Ledger.privateFound += 1;
    for (const listener of Ledger.listeners) listener();
  }
}
