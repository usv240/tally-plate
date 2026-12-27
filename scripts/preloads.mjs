// Finds the modules each page of a site imports, so a server can name them all in one Link
// header and the browser fetches them together. It matters most for the action bridge:
// another site loads it in a hidden frame, which browsers slow down, and waits only so long. The hosting build and the local servers both use this.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Every file under a folder, as paths relative to it with forward slashes. */
export function filesUnder(folder) {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else found.push(relative(folder, full).split(sep).join("/"));
    }
  };
  walk(folder);
  return found;
}

// A static import or re-export of another module: import x from "./a.js", import "./a.js",
// export { x } from "./a.js". The names between the keyword and "from" cannot hold "=", ";" or "(",
// so this does not run on from one statement into the next, and import("./a.js") is left out.
const IMPORT = /(?:import|export)\s+[\w*{}\s,$]*?\s*from\s*["']([^"']+)["']|import\s*["']([^"']+)["']/g;

const LAZY_IMPORT = /\bimport\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;

/** The modules a set of entry modules loads, themselves included, nearest first. Paths are relative to the site. */
function moduleGraph(site, entries) {
  const seen = [];
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift();
    if (seen.includes(file) || !/\.m?js$/.test(file) || !existsSync(join(site, file))) continue;
    seen.push(file);
    const source = readFileSync(join(site, file), "utf8");
    // The site's own code starts the runtime with import("./runtime/index.js"): follow that too.
    // The runtime's own import() calls are for parts most visits never need, so they are left out.
    const specs = [...source.matchAll(IMPORT)].map((match) => match[1] || match[2]);
    // A site can sit in a folder of another one, so its runtime can too.
    if (!/(?:^|\/)runtime\//.test(file)) specs.push(...[...source.matchAll(LAZY_IMPORT)].map((match) => match[1]));
    for (const spec of specs) {
      if (!/^\.{0,2}\//.test(spec)) continue;
      const url = new URL(spec, `https://site.invalid/${file}`);
      if (url.origin === "https://site.invalid" && !url.search) queue.push(decodeURIComponent(url.pathname.slice(1)));
    }
  }
  return seen;
}

/** For each page of a site: the modules it will import, as URL paths. The page's own manifest names its action modules. */
export function preloadsOf(site) {
  const preloads = {};
  for (const page of filesUnder(site).filter((file) => file.endsWith(".html"))) {
    const at = (path) => new URL(path, `https://site.invalid/${page}`).pathname.slice(1);
    const entries = [...readFileSync(join(site, page), "utf8").matchAll(/<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/g)].map((m) => at(m[1]));
    // The runtime reads agent-manifest.json beside the page and imports the action modules it names.
    const manifest = join(site, at("agent-manifest.json"));
    if (existsSync(manifest)) {
      const actions = JSON.parse(readFileSync(manifest, "utf8")).actions || {};
      for (const path of [actions.module, ...(actions.modules || [])].filter(Boolean)) entries.push(at(path));
    }
    const modules = moduleGraph(site, entries);
    if (modules.length) preloads[`/${page}`] = modules.map((file) => `/${file}`);
  }
  return preloads;
}
