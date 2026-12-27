// Applies the consent patch to each site's copy of the runtime. Run once after
// copying a fresh runtime from the organizers' repo; running it again changes nothing.
//
//   node scripts/apply_consent_patch.mjs
//
// What it changes, in engine.js and runner.js:
// - Only a clear "allow" lets a request to another site go out. Before, no answer, an unknown
//   answer, or a page with no way to ask all counted as yes.
// - The card for another site's MCP server names that site with the page's own label for
//   its address (link_labels), else its host. Before, every such card said "Destination service".
import { patchRuntimes } from "./patch_runtime.mjs";

const ENGINE = [
  [
    `  // Ask the user to approve contacting another hosted network. Remembers
  // "always" per origin; defaults to allow when no UI hook is attached (headless).
  async requestConsent(info, composition = null) {
    return this.askVisitor(async () => {
      if (this.consent.get(info.peerOrigin) === "always") return "allow";
      if (typeof this.onConsent !== "function") return "allow";
      const decision = await this.onConsent(info);
      if (decision === "always") { this.consent.set(info.peerOrigin, "always"); return "allow"; }
      return decision || "allow";
    }, composition);
  }
`,
    `  // Ask the visitor to approve contacting another site. Remembers "always" per origin.
  // Only a clear yes is a yes: with nobody to ask (no UI hook), or any other answer,
  // nothing is contacted. A headless host that wants calls to run sets onConsent itself.
  async requestConsent(info, composition = null) {
    return this.askVisitor(async () => {
      if (this.consent.get(info.peerOrigin) === "always") return "allow";
      if (typeof this.onConsent !== "function") return "decline";
      const decision = await this.onConsent(info);
      if (decision === "always") { this.consent.set(info.peerOrigin, "always"); return "allow"; }
      return decision === "allow" ? "allow" : "decline";
    }, composition);
  }

  // The name this page's own network gives the site at a URL, in link_labels, or "".
  // A consent card for a service uses it. It never uses a name from a partner's network:
  // a partner must not choose the words the visitor reads before she agrees.
  serviceLabel(url) {
    let origin;
    try { origin = new URL(url).origin; } catch { return ""; }
    for (const [key, label] of Object.entries(this.top?.network?.linkLabels || {})) {
      try {
        if (typeof label === "string" && label.trim() && new URL(key, \`\${this.top.base}/\`).origin === origin) return label.trim();
      } catch {}
    }
    return "";
  }
`,
  ],
  [
    `      requestConsent: (info) => self.requestConsent(info, composition),
`,
    `      requestConsent: (info) => self.requestConsent(info, composition),
      serviceLabel: (url) => self.serviceLabel(url),
`,
  ],
];

const RUNNER = [
  [
    `      const host = hostOfUrl(typeof ref === "string" ? ref : ref.url);
      const requiresApproval = requiresThirdPartyApproval(ref, ctx.baseOrigin);
      if (requiresApproval) {
        const decision = await ctx.requestConsent?.({
          kind: "mcp", phase: "discover", peerLabel: "Destination service", peerOrigin: host,
          requestText: "(discover available tools)",
          est: { totalTokens: 0, costText: ctx.mock ? "$0.00 (mock)" : "metadata only" },
        });
        if (decision === "decline") {`,
    `      const mcpUrl = typeof ref === "string" ? ref : ref.url;
      const host = hostOfUrl(mcpUrl);
      const requiresApproval = requiresThirdPartyApproval(ref, ctx.baseOrigin);
      if (requiresApproval) {
        const decision = await ctx.requestConsent?.({
          kind: "mcp", phase: "discover", peerLabel: ctx.serviceLabel?.(mcpUrl) || host, peerOrigin: host,
          requestText: "Ask which tools it offers. Nothing about you is sent.",
          est: { totalTokens: 0, costText: ctx.mock ? "$0.00 (mock)" : "metadata only" },
        });
        // Only a clear yes lets the request go out.
        if (decision !== "allow") {`,
  ],
  [
    `      const decision = await ctx.requestConsent?.({
        kind: "mcp", phase: "call", peerLabel: "Destination service", peerOrigin: host,
        requestText,
        est: { totalTokens: Math.round((requestText.length + 80) / 4), costText: ctx.mock ? "$0.00 (mock)" : null },
      });
      if (decision === "decline") {`,
    `      const decision = await ctx.requestConsent?.({
        kind: "mcp", phase: "call", peerLabel: ctx.serviceLabel?.(entry.client.url) || host, peerOrigin: host,
        requestText,
        est: { totalTokens: Math.round((requestText.length + 80) / 4), costText: ctx.mock ? "$0.00 (mock)" : null },
      });
      if (decision !== "allow") {`,
  ],
  [
    `      if (decision === "decline") {
        releaseRemoteBudget(ctx.composition, budgetKey);`,
    `      if (decision !== "allow") {
        releaseRemoteBudget(ctx.composition, budgetKey);`,
  ],
];

patchRuntimes({ "engine.js": ENGINE, "runner.js": RUNNER });
