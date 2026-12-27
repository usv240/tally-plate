// One request to an MCP server in the protocol's stateless form (2026-07-28). There is no greeting
// and no session. The request itself says which version it uses, who is asking and what they can
// do, and its headers name the method and the tool. So one question is one HTTP request.
export const PROTOCOL = "2026-07-28";

/** What the protocol puts before each of its own names in `_meta`. */
export const FIELD = "io.modelcontextprotocol/";

/**
 * Write one request.
 *
 * :param id: The number its answer will carry.
 * :param method: The MCP method, such as "tools/call".
 * :param params: The method's parameters.
 * :param clientInfo: {name, version} of the page that asks.
 * :param clientCapabilities: What that page can do for the server. Most pages need none.
 * :return: {headers, message}. POST the message as JSON, with these headers.
 */
export function mcpRequest({ id, method, params = {}, clientInfo, clientCapabilities = {} }) {
  const named = params.name ?? params.uri;
  return {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL,
      "Mcp-Method": method,
      ...(named === undefined ? {} : { "Mcp-Name": named }),
    },
    message: {
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          [`${FIELD}protocolVersion`]: PROTOCOL,
          [`${FIELD}clientInfo`]: clientInfo,
          [`${FIELD}clientCapabilities`]: clientCapabilities,
        },
      },
    },
  };
}
