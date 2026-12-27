// Makes a new sponsor's desk from a file that describes the sponsor.
//
//   node sites/sponsor/kit/new_sponsor.mjs sites/sponsor/kit/green-gate.json --out dist/green-gate \
//        --origin http://localhost:8086
//
//   --out <folder>    Where to put the site. It is made if it is not there. A folder that already
//                     holds a site from this kit is built again.
//   --origin <url>    The address the site will have. Its agent card and catalog need it.
//   --tally <url>     Tally Plate's address, when the new site will work with the hosted one.
//   --desk <url>      Meal Pattern Desk's address, for the same reason.
//
// Everything it does to the files is in sponsor-kit.mjs.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { address, build } from "./sponsor-kit.mjs";

const template = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The addresses the files in this repository name. */
const LOCAL = { tally: "http://127.0.0.1:8083", desk: "http://[::1]:8085" };

/** Read the address given for an option. */
function addressFor(name, value) {
  const found = address(value);
  if (!found) throw new Error(`--${name} must be a plain web address, such as https://sponsor.example.org. Got: ${value}`);
  return found;
}

/** The files of this site that a new sponsor's site is made from. */
export function templateFiles(folder = template) {
  return JSON.parse(readFileSync(join(folder, "kit", "files.json"), "utf8")).map((path) => [path, readFileSync(join(folder, path))]);
}

/**
 * Build a site into a folder.
 *
 * :param given: The sponsor, as in green-gate.json.
 * :param out: The folder.
 * :param options: origin, tally and desk, each an address, all optional. template: the sponsor site to start from.
 * :return: How many files were written.
 */
export async function make(given, out, { origin = "", tally = LOCAL.tally, desk = LOCAL.desk, template: folder = template } = {}) {
  if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, "sponsor.json"))) {
    throw new Error(`${out} has other files in it. Give --out a new or empty folder.`);
  }
  const files = await build(templateFiles(folder), given, { site: origin, tally: `${tally}/`, addresses: [[LOCAL.tally, tally], [LOCAL.desk, desk]] });
  for (const [path, content] of files) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), content);
  }
  return files.size;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, origin: { type: "string" }, tally: { type: "string" }, desk: { type: "string" } } });
    if (positionals.length !== 1 || !values.out) throw new Error("Give one sponsor file and --out <folder>. See the top of this script.");
    const given = JSON.parse(readFileSync(positionals[0], "utf8"));
    const options = Object.fromEntries(["origin", "tally", "desk"].filter((name) => values[name]).map((name) => [name, addressFor(name, values[name])]));
    const count = await make(given, resolve(values.out), options);
    console.log(`Made ${given.name} in ${values.out}: ${count} files. Its README.md says how to put it online.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
