// Who the rulebook's MCP server says it is, and the protocol versions it speaks, newest first. The
// server (protocol.mjs) and its card (scripts/cards.mjs) both read this, so the two cannot disagree.

/** Each request stands alone and says which version it uses. */
export const STATELESS_VERSIONS = ["2026-07-28"];

/** The client greets the server first, and the two agree on one of these. */
export const HANDSHAKE_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const PROTOCOL_VERSIONS = [...STATELESS_VERSIONS, ...HANDSHAKE_VERSIONS];

export const SERVER_INFO = {
  name: "meal-pattern-desk",
  title: "Meal Pattern Desk",
  version: "1.4.0",
};
