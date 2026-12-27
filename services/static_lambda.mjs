// Runs one static agent site (Tally Plate, or the sponsor's site) as an AWS Lambda function
// behind a function URL. The site has no server of its own: this only hands out its files,
// with the headers other agent sites need.
//
// Handler: services/static_lambda.handler. The package holds services/ and exactly one
// folder under sites/ (scripts/build_deployment.mjs makes it). Leave CORS off in the
// function URL's settings.
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { answer } from "./lambda_adapter.mjs";
import { loadPreloads, serveStatic } from "./static.mjs";

const sites = join(dirname(fileURLToPath(import.meta.url)), "..", "sites");
const found = readdirSync(sites);
if (found.length !== 1) throw new Error(`The package must hold one site. Found: ${found.join(", ") || "none"}`);
export const ROOT = join(sites, found[0]);
const PRELOADS = loadPreloads(join(sites, "..", "preload.json"));

export const handler = (event) => answer(event, (request) => serveStatic(request, ROOT, PRELOADS));
