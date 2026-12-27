// Turns an AWS Lambda function URL event into a request for one of this project's sites,
// and the site's answer into the reply Lambda expects.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const TEXT = /^(text\/|application\/([\w.-]+\+)?json|image\/svg)/;
/** Files packed once and kept while this copy of the function lives: "br /view.js" -> the packed bytes. */
const PACKED = new Map();
/** Where the build left each text file packed, named by the digest of what it holds. */
const PACKED_AT_BUILD = new URL("../packed/", import.meta.url);

/**
 * The bytes the build packed for exactly this text. Packing the runtime's largest file here takes a
 * new copy of the function about five seconds, so the build does it once, and smaller.
 *
 * :return: The packed bytes, or null when the build packed nothing that holds the same.
 */
function packedAtBuild(plain) {
  try {
    return readFileSync(new URL(`${createHash("sha256").update(plain).digest("hex")}.br`, PACKED_AT_BUILD));
  } catch {
    return null;
  }
}

/**
 * A page's text, packed the way the browser said it can read. A function URL sends bytes as they
 * are, so without this a visitor on a slow line waits for every file at its full size.
 *
 * :return: {encoding, bytes}, or null when the reply goes out as it is.
 */
function packed(method, path, accepts, reply, isText) {
  if (method !== "GET" || reply.status !== 200 || !isText || reply.headers["Content-Encoding"]) return null;
  const encoding = /\bbr\b/.test(accepts) ? "br" : /\bgzip\b/.test(accepts) ? "gzip" : null;
  const plain = Buffer.from(reply.body);
  if (!encoding || plain.length < 1024) return null;
  // Only a site's own files are kept. An answer worked out for one request is packed and let go.
  const fixed = /max-age=[1-9]/.test(reply.headers["Cache-Control"] || "");
  const key = `${encoding} ${path} ${plain.length}`;
  let bytes = fixed ? PACKED.get(key) : undefined;
  if (!bytes) {
    bytes = encoding === "br"
      ? (fixed && packedAtBuild(plain)) || brotliCompressSync(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
      : gzipSync(plain, { level: 6 });
    if (fixed) PACKED.set(key, bytes);
  }
  return { encoding, bytes };
}

/** The header CloudFront is set up to add, so the function knows a request came through it. */
const THROUGH = "x-through-cloudfront";

/** The site's address in front of this function, from home.json in the package, or null without one. */
function homeAddress() {
  try {
    return JSON.parse(readFileSync(new URL("../home.json", import.meta.url), "utf8")).origin;
  } catch {
    return null;
  }
}
const HOME = homeAddress();

/**
 * How long CloudFront may keep a reply (s-maxage). A browser ignores that part and does as before. A
 * release tells CloudFront to drop what it holds, so a day here never shows an old page.
 */
export function keptAtEdge(cacheControl) {
  if (cacheControl === "no-cache") return "public, max-age=0, must-revalidate, s-maxage=86400";
  if (cacheControl === "public, max-age=300") return "public, max-age=300, s-maxage=86400";
  return cacheControl;
}

/**
 * Send a request made to the function's own address on to the site's address, with its path and query.
 *
 * :return: The Lambda reply, or null when the request is already where it should be.
 */
export function forwarded(event, method, path, home = HOME) {
  if (!home || method === "OPTIONS" || event?.headers?.[THROUGH]) return null;
  const query = event?.rawQueryString ? `?${event.rawQueryString}` : "";
  return {
    statusCode: 308,
    headers: { Location: `${home}${path}${query}`, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
    body: "",
    isBase64Encoded: false,
  };
}

/**
 * :param event: The function URL event (payload format 2.0).
 * :param respond: async ({method, path, body, headers}) => {status, headers, body}.
 * :return: The Lambda reply.
 */
export async function answer(event, respond) {
  const method = event?.requestContext?.http?.method || "GET";
  const path = event?.rawPath || "/";
  const elsewhere = forwarded(event, method, path);
  if (elsewhere) return elsewhere;
  const raw = event?.body || "";
  const body = event?.isBase64Encoded ? Buffer.from(raw, "base64").toString("utf8") : raw;
  // Function URLs send header names in lower case.
  const reply = await respond({ method, path, body, headers: event?.headers || {} });
  const isText = typeof reply.body === "string" || TEXT.test(reply.headers["Content-Type"] || "");
  const small = packed(method, path, String(event?.headers?.["accept-encoding"] || ""), reply, isText);
  if (event?.headers?.[THROUGH] && reply.status === 200 && reply.headers["Cache-Control"]) {
    reply.headers = { ...reply.headers, "Cache-Control": keptAtEdge(reply.headers["Cache-Control"]) };
  }
  if (small) {
    return {
      statusCode: reply.status,
      headers: { ...reply.headers, "Content-Encoding": small.encoding, Vary: [reply.headers.Vary, "Accept-Encoding"].filter(Boolean).join(", ") },
      body: small.bytes.toString("base64"),
      isBase64Encoded: true,
    };
  }
  return {
    statusCode: reply.status,
    headers: reply.headers,
    body: typeof reply.body === "string" ? reply.body : reply.body.toString(isText ? "utf8" : "base64"),
    isBase64Encoded: !isText,
  };
}
