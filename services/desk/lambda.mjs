// Runs Meal Pattern Desk as one AWS Lambda function behind a function URL: the static
// site and /mcp on one https origin, with nothing else to keep running.
//
// Handler: services/desk/lambda.handler. The package keeps this project's folder layout,
// with services/ and sites/desk/ side by side (scripts/build_deployment.mjs makes it). The
// function sends its own CORS headers, so leave CORS off in the function URL's settings,
// or each header is sent twice.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { answer } from "../lambda_adapter.mjs";
import { loadPreloads } from "../static.mjs";
import { DEFAULT_ROOT, respond } from "./site.mjs";

const PRELOADS = loadPreloads(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "preload.json"));

export const handler = (event) => answer(event, (request) => respond(request, DEFAULT_ROOT, PRELOADS));
