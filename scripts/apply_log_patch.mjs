// Applies the log patch to each site's copy of the runtime. Run once after copying a fresh runtime
// from the organizers' repo; running it again changes nothing.
//
//   node scripts/apply_log_patch.mjs
//
// What it changes, in ui.js: the runner records a tool's step as "tool", and the page looked only
// for "tool_call". So the developer log showed "TOOL" with no name, and an agent's list of what it
// did left its tools out. Now the page knows both names. A step the log has no words for shows
// the agent or the site it belongs to, and its kind is written with spaces.
import { patchRuntimes } from "./patch_runtime.mjs";

patchRuntimes({
  "ui.js": [
    [
      `        case "tool_call": statusText.textContent = `,
      `        case "tool":
        case "tool_call": statusText.textContent = `,
    ],
    [
      `      case "tool_call": return ev.phase === "end" ? \`Ran tool: `,
      `      case "tool":
      case "tool_call": return ev.phase === "end" ? \`Ran tool: `,
    ],
    [
      `KIND_TAG[ev.kind] || ev.kind.toUpperCase();`,
      `KIND_TAG[ev.kind] || ev.kind.replaceAll("_", " ").toUpperCase();`,
    ],
    [
      `    case "tool_call": detail = `,
      `    case "tool":
    case "tool_call": detail = `,
    ],
    [
      `<span class="ns-meta">\${Number(ev.presentation?.components?.length) || 0} components</span>\`; break;
    default: detail = "";`,
      `<span class="ns-meta">\${Number(ev.presentation?.components?.length) || 0} components</span>\`; break;
    default: detail = escapeHtml(ev.agent || ev.peerLabel || "");`,
    ],
  ],
});
