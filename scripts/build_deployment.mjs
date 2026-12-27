// Builds the three sites for hosting, each as one AWS Lambda function URL.
//
//   node scripts/build_deployment.mjs --tally https://<a>.lambda-url.<region>.on.aws \
//        --sponsor https://<b>.lambda-url.<region>.on.aws --desk https://<c>.lambda-url.<region>.on.aws
//
// The three sites link to each other, so each build needs all three origins. With CloudFront in front of
// the functions, give its three addresses and --forward: a visitor who opens a function's own address
// is then sent on to the site's.
//
// The sources in sites/ name the addresses the sites have on this machine, and this script
// leaves them alone, so the local tests keep running. For each site it copies the site and
// the service code to dist/<site>-lambda/, puts the https origins in the copy, builds the
// network files again from them, checks that nothing still names this machine, and writes
// dist/<site>-lambda.zip. It packs each text file into packed/, so the function does not have to
// (see packInto). It also writes preload.json into the package: for each page, the
// modules it imports, which the server names in a Link header. A page here imports 17 to 40
// small modules, each found only when the one before it has arrived; with the header the
// browser fetches them together. That matters for the action bridge, which another site's
// page gives ten seconds to answer. Handlers: services/desk/lambda.handler for the Desk,
// services/static_lambda.handler for the other two.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, crc32, deflateRawSync } from "node:zlib";

import { make } from "../sites/sponsor/kit/new_sponsor.mjs";
import { cardsFor } from "./cards.mjs";
import { filesUnder, preloadsOf } from "./preloads.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = join(root, "vendor/agentic-web/skills/agentify-website/scripts/build_network.mjs");
const TEXT_FILE = /\.(m?js|json|hocon|html|css|txt)$/;
const PACKED_FILE = /\.(m?js|json|hocon|html|css|txt|svg|md)$/;
/** What has been packed in this run, by the digest of what it holds: the three sites share the runtime. */
const PACKS = new Map();

/**
 * Pack a site's text files as small as Brotli makes them, each named by the digest of what it holds.
 * A function has little processor time: packing the runtime's 1.5 MB file there takes a new copy of
 * the function about five seconds, with a visitor waiting. Here it is done once. The server sends a
 * packed file whenever a reply holds exactly the same bytes, so a wrong one can never go out.
 */
function packInto(folder, site) {
  mkdirSync(folder, { recursive: true });
  for (const file of filesUnder(site)) {
    if (!PACKED_FILE.test(file)) continue;
    const plain = readFileSync(join(site, file));
    if (plain.length < 1024) continue;
    const digest = createHash("sha256").update(plain).digest("hex");
    if (!PACKS.has(digest)) {
      PACKS.set(digest, brotliCompressSync(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: plain.length } }));
    }
    writeFileSync(join(folder, `${digest}.br`), PACKS.get(digest));
  }
}

const SITES = {
  tally: {
    local: "http://127.0.0.1:8083",
    hocon: "tally_plate.hocon",
    needs: ["tally", "sponsor", "desk"],
    services: ["static.mjs", "lambda_adapter.mjs", "static_lambda.mjs"],
    handler: "services/static_lambda.handler",
  },
  sponsor: {
    local: "http://localhost:8084",
    hocon: "sponsor_desk.hocon",
    needs: ["tally", "sponsor", "desk"],
    services: ["static.mjs", "lambda_adapter.mjs", "static_lambda.mjs"],
    handler: "services/static_lambda.handler",
  },
  desk: {
    local: "http://[::1]:8085",
    hocon: "meal_pattern_desk.hocon",
    needs: ["tally", "sponsor", "desk"],
    services: ["static.mjs", "lambda_adapter.mjs", "desk/identity.mjs", "desk/library.mjs", "desk/mcp.mjs", "desk/protocol.mjs", "desk/api.mjs", "desk/site.mjs", "desk/lambda.mjs"],
    handler: "services/desk/lambda.handler",
  },
};

function argument(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? null : process.argv[at + 1] || "";
}

function originArgument(name) {
  const value = argument(name);
  if (value === null) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`--${name} must be an https origin, such as https://<id>.lambda-url.<region>.on.aws`);
  }
  if (url.protocol !== "https:" || url.origin !== value) {
    throw new Error(`--${name} must be an https origin with no path or trailing slash. Got: ${value}`);
  }
  return value;
}

/** Write a zip file. Paths use forward slashes and files are readable by all, as Lambda needs. */
function writeZip(path, folder, names) {
  const date = ((2026 - 1980) << 9) | (12 << 5) | 23; // A fixed date, so the same input gives the same zip.
  const parts = [];
  const central = [];
  let offset = 0;
  for (const name of names) {
    const data = readFileSync(join(folder, name));
    const packed = deflateRawSync(data, { level: 9 });
    const nameBytes = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // Names are UTF-8.
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4); // Made on Unix, so the mode below is read.
    local.copy(entry, 6, 4, 30);
    entry.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, packed);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  writeFileSync(path, Buffer.concat([...parts, directory, end]));
}

/** The Desk's key-signing secret: read from .secrets/, or made there on first use. Never printed. */
function keySecret() {
  const file = join(root, ".secrets", "desk-key-secret.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")).secret;
  const secret = randomBytes(32).toString("hex");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ secret, made: new Date().toISOString() })}\n`);
  return secret;
}

/** Build one site's copy and its zip. */
async function buildSite(name, origins, outRoot) {
  const spec = SITES[name];
  const out = join(outRoot, `${name}-lambda`);
  const zipPath = join(outRoot, `${name}-lambda.zip`);
  rmSync(out, { recursive: true, force: true });
  rmSync(zipPath, { force: true });
  for (const file of spec.services) {
    mkdirSync(dirname(join(out, "services", file)), { recursive: true });
    cpSync(join(root, "services", file), join(out, "services", file));
  }
  const site = join(out, "sites", name);
  // The sponsor kit's command line tool works from a copy of the repository, so it stays there. The
  // site the kit made for this machine stays too: the one for hosting is made below.
  const stays = [join(root, "sites", name, "tests"), join(root, "sites", "sponsor", "kit", "new_sponsor.mjs"), join(root, "sites", "sponsor", "green-gate")];
  cpSync(join(root, "sites", name), site, { recursive: true, filter: (from) => !stays.includes(from) });

  // Put the https origins in every file of the site that names a local one. The runtime
  // names none. The files built from the .hocon and the manifest are built again below.
  for (const file of filesUnder(site)) {
    if (file.startsWith("runtime/") || !TEXT_FILE.test(file)) continue;
    const path = join(site, file);
    const before = readFileSync(path, "utf8");
    let after = before;
    for (const other of spec.needs) after = after.replaceAll(SITES[other].local, origins[other]);
    if (after !== before) writeFileSync(path, after);
  }
  const built = execFileSync(process.execPath, [BUILD, join(site, spec.hocon), "--manifest", join(site, "agent-manifest.json")], { encoding: "utf8" });
  const problems = built.split(/\r?\n/).filter((line) => /^(WARNING|ERROR)|Before hosting/.test(line.trim()));
  if (problems.length) throw new Error(`${name}: the network build has something to fix:\n${problems.join("\n")}`);

  // The cards name hosts without a scheme too, so they are written for the hosted origins.
  for (const [file, content] of Object.entries(await cardsFor(name, origins))) writeFileSync(join(site, file), content);

  // A second sponsor, made by the kit from the hosted files, in a folder of the sponsor's address.
  if (name === "sponsor") {
    const given = JSON.parse(readFileSync(join(site, "kit", "green-gate.json"), "utf8"));
    await make(given, join(site, "green-gate"), { origin: `${origins.sponsor}/green-gate`, tally: origins.tally, desk: origins.desk, template: site });
  }

  writeFileSync(join(out, "preload.json"), `${JSON.stringify(preloadsOf(site), null, 2)}\n`);
  packInto(join(out, "packed"), site);
  if (process.argv.includes("--forward")) writeFileSync(join(out, "home.json"), `${JSON.stringify({ origin: origins[name] })}\n`);
  // The Desk signs the API keys it issues. Its secret is made once on this machine, kept
  // outside the served folders and out of every log, and travels in the private package.
  if (name === "desk") writeFileSync(join(out, "key-secret.json"), `${JSON.stringify({ secret: keySecret() })}\n`);

  // Nothing the site's own files say may still point at this machine.
  const names = filesUnder(out);
  for (const file of names) {
    if (file.includes("/runtime/") || !TEXT_FILE.test(file)) continue;
    const local = readFileSync(join(out, file), "utf8").match(/(https?:\/\/)?(\[::1\]|localhost|127\.0\.0\.1)(:\d+)[^\s"'`)]*/);
    if (local) throw new Error(`${file} still names a local address: ${local[0]}`);
  }
  writeZip(zipPath, out, names);
  return { name, origin: origins[name], files: names.length, folder: out, zip: zipPath, bytes: statSync(zipPath).size, handler: spec.handler };
}

const origins = Object.fromEntries(Object.keys(SITES).map((name) => [name, originArgument(name)]));
const outRoot = argument("out") ? resolve(process.cwd(), argument("out")) : join(root, "dist");
const wanted = Object.keys(SITES).filter((name) => origins[name]);
if (wanted.length === 0) throw new Error("Give --tally, --sponsor and --desk, each an https origin. See the top of this file.");
if (new Set(wanted.map((name) => origins[name])).size !== wanted.length) throw new Error("Each site needs its own origin.");
for (const name of wanted) {
  const missing = SITES[name].needs.filter((other) => !origins[other]);
  if (missing.length) throw new Error(`${name} names ${missing.join(" and ")}: give --${missing.join(" and --")} too.`);
}
mkdirSync(outRoot, { recursive: true });
for (const name of wanted) {
  const done = await buildSite(name, origins, outRoot);
  console.log(`Built ${done.name} for ${done.origin}`);
  console.log(`  ${done.files} files in ${relative(root, done.folder)}`);
  console.log(`  ${relative(root, done.zip)}: ${done.bytes} bytes`);
  console.log(`  Handler: ${done.handler}`);
}
