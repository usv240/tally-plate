// Serves one agent site's static files with the headers the organizers' hosting notes ask
// for. The Desk's service (desk/site.mjs) adds its MCP endpoint on top; the other two
// sites are static only (static_lambda.mjs).
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, relative, sep } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

// The public files other agent sites read, as the organizers' hosting notes list them. A whole
// site may also sit in a folder of this one, as a second sponsor does on the sponsor's address, so
// the paths here and in pagePolicy() may start with one folder.
const PUBLIC = /^(?:\/[\w-]+)?\/(agent-manifest\.json|[\w-]+\.network\.json|links\.json|agent-mcp\.json|\.well-known\/[\w-]+\.json)$/;
const CATALOG = "/.well-known/ai-catalog.json";
// The same policy the organizers' own server sends for the sandbox worker.
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

// The view for AI apps (MCP Apps) is one file with its own script and style inside, because an app
// loads it as text. Here it runs in a sandboxed frame, may load nothing and may connect nowhere:
// the same limits an AI app puts on it.
const VIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/**
 * The policy sent with every page. Scripts come only from the site itself, so text that
 * slips into a page or a model's answer cannot run. A picture cannot carry data to another
 * address either. Requests may go to any https address, because the visitor picks the AI
 * provider and partner sites have their own origins, and to the visitor's own machine, where a
 * model of their own may run. A page may be framed by itself only,
 * except the action bridge, which partner sites must be able to load.
 *
 * :param path: The URL path of the page.
 * :param local: True on this machine, where the three sites use plain http.
 */
export function pagePolicy(path, local = false) {
  const others = local ? "https: http:" : "https:";
  // A model the visitor runs themselves, with Ollama or LM Studio, answers at an address like these.
  const ownMachine = local ? "" : " http://localhost:* http://127.0.0.1:*";
  const rules = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${others}${ownMachine}`,
    `frame-src 'self' ${others}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ];
  if (!/^(?:\/[\w-]+)?\/bridge\//.test(path)) rules.push("frame-ancestors 'self'");
  return rules.join("; ");
}

/**
 * Read a package's preload list: for each page, the modules it will import.
 * scripts/build_deployment.mjs writes it. Without one, pages are served as before.
 *
 * :param file: The path of preload.json.
 * :return: {"/index.html": ["/view.js", ...], ...}, or {} when there is no list.
 */
export function loadPreloads(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

export const text = (status, body, headers = {}) => ({
  status,
  headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  body,
});

/** Turn a URL path into a file under the root, or null when it must not be served. */
export function filePath(root, urlPath) {
  let path;
  try {
    path = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (path.includes("\0") || path.includes("\\")) return null;
  if (path.endsWith("/")) path += "index.html";
  const parts = path.split("/").filter(Boolean);
  // No parent folders, no dot files except the discovery folder, and not the tests.
  if (parts.some((p) => p === ".." || (p.startsWith(".") && p !== ".well-known"))) return null;
  if (parts[0] === "tests") return null;
  const full = normalize(join(root, ...parts));
  if (full !== root && !full.startsWith(root + sep)) return null;
  return full;
}

/**
 * Answer one request for a static file.
 *
 * :param request: {method, path}. path has no query string.
 * :param root: The folder of the static site.
 * :param preloads: From loadPreloads(). A page in it is sent with a Link header naming its
 *     modules, so the browser fetches them together and not one import after another.
 * :param local: True on this machine; see pagePolicy().
 * :return: {status, headers, body}, where body is a string or a Buffer.
 */
export async function serveStatic({ method, path }, root, preloads = {}, local = false) {
  if (method !== "GET" && method !== "HEAD") return text(405, "Method not allowed.", { Allow: "GET, HEAD" });
  const file = filePath(normalize(root), path);
  if (file && !extname(file) && existsSync(join(file, "index.html"))) {
    // A folder asked for without its last slash. The address is made from the folder found, not from what was asked.
    return text(301, "Moved.", { Location: `/${relative(normalize(root), file).split(sep).join("/")}/` });
  }
  const type = path.endsWith(CATALOG) ? "application/ai-catalog+json" : file ? TYPES[extname(file).toLowerCase()] : null;
  if (!file || !type) return text(404, "Not found.");
  let content;
  try {
    content = await readFile(file);
  } catch {
    return text(404, "Not found.");
  }
  // Pages and the public JSON files are checked with the server on every use, so a change
  // shows at once. Scripts and styles may be kept for five minutes: one visit loads the same
  // forty modules for the page, again after "Save and start", and again in each bridge frame.
  // The typeface and the photos never change under their names, so a browser may keep them for a month.
  const kept = /\.(?:woff2|jpg|webp)$/.test(file) ? "public, max-age=2592000" : /\.(m?js|css)$/.test(file) ? "public, max-age=300" : "no-cache";
  const headers = { "Content-Type": type, "Cache-Control": kept, "X-Content-Type-Options": "nosniff" };
  if (PUBLIC.test(path)) headers["Access-Control-Allow-Origin"] = "*";
  if (path.endsWith("/runtime/sandbox-worker.js")) headers["Content-Security-Policy"] = WORKER_CSP;
  if (type.startsWith("text/html")) {
    headers["Content-Security-Policy"] = path.startsWith("/app/") ? VIEW_CSP : pagePolicy(path, local);
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "geolocation=(), microphone=(), payment=(), usb=()";
  }
  const modules = preloads[path.endsWith("/") ? `${path}index.html` : path];
  if (modules?.length) headers.Link = modules.map((url) => `<${url}>; rel="modulepreload"`).join(", ");
  return { status: 200, headers, body: method === "HEAD" ? "" : content };
}
