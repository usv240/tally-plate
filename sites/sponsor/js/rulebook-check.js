// Asks Meal Pattern Desk, the public rulebook, which rule versions it publishes, so the
// claim window can show that the provider's page, this sponsor and the rulebook agree.
//
// This is code calling an MCP server, with no model in between. It sends no part of the
// claim: the one call takes no arguments. Its answer changes only one line of text in the
// window. It never decides whether a claim is taken, so the Desk being down, or wrong,
// cannot block or alter a claim.
import { mcpRequest } from "../shared/mcp_request.mjs";

export class RulebookCheck {
  /** The Desk's MCP endpoint. This address works only on this machine: before hosting, put its https URL here. */
  static MCP_URL = "http://[::1]:8085/mcp";
  static TIMEOUT_MS = 4000;
  static MAX_ANSWER = 20000;
  /** What a version may look like, such as 2026-12. Anything else is not shown. */
  static VERSION = /^[0-9][0-9A-Za-z.-]{1,15}$/;

  /**
   * Ask the Desk for its rule versions, in one request.
   *
   * :param options: fetch, url and timeoutMs, each optional.
   * :return: {mealPattern, rates} as version strings, or null when the Desk did not give a usable answer.
   */
  static async ask({ fetch: fetchFn = globalThis.fetch, url = RulebookCheck.MCP_URL, timeoutMs = RulebookCheck.TIMEOUT_MS } = {}) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), timeoutMs);
    const { headers, message } = mcpRequest({
      id: 1,
      method: "tools/call",
      params: { name: "rule_version", arguments: {} },
      clientInfo: { name: "sponsor-claim-window", version: "1.1.0" },
    });
    try {
      const response = await fetchFn(url, {
        method: "POST",
        headers,
        body: JSON.stringify(message),
        signal: stop.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) return null;
      const text = await response.text();
      return text.length > RulebookCheck.MAX_ANSWER ? null : RulebookCheck.versionsIn(JSON.parse(text)?.result);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Read the two versions out of a tool result. The result is another site's data, so only
   * two short strings of the expected shape are kept.
   *
   * :param result: The MCP tool result.
   * :return: {mealPattern, rates}, or null.
   */
  static versionsIn(result) {
    if (!result || result.isError) return null;
    let data = result.structuredContent;
    if (data === undefined) {
      try {
        data = JSON.parse(result.content[0].text);
      } catch {
        return null;
      }
    }
    const mealPattern = data?.mealPattern?.version;
    const rates = data?.rates?.version;
    const ok = (v) => typeof v === "string" && RulebookCheck.VERSION.test(v);
    return ok(mealPattern) && ok(rates) ? { mealPattern, rates } : null;
  }

  /**
   * The line the claim window shows.
   *
   * :param own: This sponsor's versions, {mealPattern, rates}.
   * :param fromPage: True when the provider's page sent its versions with the claim and they matched this sponsor's.
   * :param desk: The Desk's versions from ask(), or null.
   * :return: One sentence or two.
   */
  static line(own, fromPage, desk) {
    const versions = `meal pattern ${own.mealPattern} and payment rates ${own.rates}`;
    if (!desk) {
      return `Meal Pattern Desk, the public rulebook, could not be reached just now. ${fromPage ? "Your page and this sponsor both use" : "This sponsor uses"} ${versions}.`;
    }
    if (desk.mealPattern === own.mealPattern && desk.rates === own.rates) {
      return `Rulebook check: ${fromPage ? "your page, this sponsor and Meal Pattern Desk all use" : "this sponsor and Meal Pattern Desk both use"} ${versions}.`;
    }
    return `Meal Pattern Desk, the public rulebook, now publishes meal pattern ${desk.mealPattern} and payment rates ${desk.rates}. This sponsor takes this claim under ${versions}.`;
  }
}
