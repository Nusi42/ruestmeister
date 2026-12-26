#!/usr/bin/env node
// Agent-tool guard: a function added to the app must not be able to forget
// the agent side (docs/agent-access.md §3). Three hops, each checked:
//
//  1. Rust → api.ts   — every command in `generate_handler![…]` has an
//                        `api.*` wrapper that invokes it by name.
//  2. api.ts → tools  — every `api.*` function is called from some tool in
//                        src/agentTools.ts or listed in its AGENT_EXEMPT with
//                        a reason.
//  3. actions → tools — every export of src/actions/ (what a button calls
//                        that is not an api.* call) is used by a tool. The
//                        folder is empty until the first such action is
//                        extracted, and the rule holds from then on.
//
// Gates `npm run build`; run alone as `npm run check:tools`.

import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const API = join(ROOT, "src", "api.ts");
const TOOLS = join(ROOT, "src", "agentTools.ts");
const LIB = join(ROOT, "src-tauri", "src", "lib.rs");
const ACTIONS = join(ROOT, "src", "actions");

const api = readFileSync(API, "utf8");
const tools = readFileSync(TOOLS, "utf8");
const lib = readFileSync(LIB, "utf8");
const problems = [];

// ---------------------------------------------------------------------------
// 1. Rust → api.ts
// ---------------------------------------------------------------------------
const handler = lib.match(/generate_handler!\[([\s\S]*?)\]/);
if (!handler) problems.push("src-tauri/src/lib.rs: no generate_handler![…] found.");
const commands = (handler?.[1] ?? "")
  .split(",")
  .map((s) => s.trim().replace(/^.*::/, ""))
  .filter(Boolean);
// `invoke<T>("name"` — T may nest generics two deep (`Record<string, X<Y>>`).
const GENERIC = "(?:[^<>]|<(?:[^<>]|<[^<>]*>)*>)*";
const invoked = new Set(
  [...api.matchAll(new RegExp(`invoke(?:<${GENERIC}>)?\\(\\s*"([a-z_0-9]+)"`, "g"))].map(
    (m) => m[1],
  ),
);
// Commands with no UI on purpose — probes and runner internals. Named here,
// visibly, the way `ssot-allow` names its exceptions.
const COMMANDS_WITHOUT_UI = {
  overlay_close_all: "runner-internal",
  battle_log: "probe-only battle dump",
};
for (const cmd of commands) {
  if (!invoked.has(cmd) && !(cmd in COMMANDS_WITHOUT_UI)) {
    problems.push(`src/api.ts: Rust command "${cmd}" has no api.* wrapper that invokes it.`);
  }
}

// ---------------------------------------------------------------------------
// 2. api.ts → tools
// ---------------------------------------------------------------------------
// The `api` object's own keys: `  name: (` or `  name: async (` at two-space
// indent inside `export const api = {…}`.
const apiBody = api.slice(api.indexOf("export const api = {"));
const apiNames = [...apiBody.matchAll(/^ {2}([A-Za-z0-9_]+):\s*(?:async\s*)?\(/gm)].map(
  (m) => m[1],
);
const used = new Set([...tools.matchAll(/\bapi\.([A-Za-z0-9_]+)\(/g)].map((m) => m[1]));
const exemptBlock = tools.match(/export const AGENT_EXEMPT[^{]*\{([\s\S]*?)\n\};/);
const exempt = new Set(
  [...(exemptBlock?.[1] ?? "").matchAll(/^\s*([A-Za-z0-9_]+):\s*"/gm)].map((m) => m[1]),
);
const unmapped = apiNames.filter((n) => !used.has(n) && !exempt.has(n));
for (const n of unmapped) {
  problems.push(
    `src/agentTools.ts: api.${n} has no tool — add one, or list it in AGENT_EXEMPT with a reason.`,
  );
}
for (const n of exempt) {
  if (used.has(n))
    problems.push(`src/agentTools.ts: api.${n} is exempt AND used by a tool — drop the exemption.`);
  if (!apiNames.includes(n))
    problems.push(`src/agentTools.ts: AGENT_EXEMPT names api.${n}, which does not exist.`);
}

// ---------------------------------------------------------------------------
// 3. actions → tools
// ---------------------------------------------------------------------------
if (existsSync(ACTIONS)) {
  for (const file of globSync("**/*.{ts,tsx}", { cwd: ACTIONS })) {
    const text = readFileSync(join(ACTIONS, file), "utf8");
    for (const m of text.matchAll(/^export (?:async )?function ([A-Za-z0-9_]+)/gm)) {
      if (!new RegExp(`\\b${m[1]}\\(`).test(tools)) {
        problems.push(`src/actions/${file}: ${m[1]} is exported but no tool calls it.`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
if (problems.length) {
  console.error(
    `check-tools: ${problems.length} problem(s)\n` + problems.map((p) => `  ${p}`).join("\n"),
  );
  process.exit(1);
}
console.log(
  `check-tools: ok — ${commands.length} commands wrapped, ${used.size} api functions reached by tools, ${exempt.size} exempt.`,
);
