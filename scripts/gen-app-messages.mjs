#!/usr/bin/env node
// Cross-language MESSAGES: the user-facing text the Rust backend produces and
// the web UI renders.
//
// The UI's own copy lives in src/i18n/catalogs/ and never here. This file is
// only for text that crosses the wire, and it exists because Rust cannot call
// the i18n layer: a backend that returns a finished English sentence has
// already chosen the language, and no call site can undo that. So Rust returns
// a KEY plus its values and the UI translates at the render site — the same
// shape `QueueNote` uses inside the frontend.
//
// The key is a name both languages must spell identically and NEITHER compiler
// checks, which is exactly the hazard shared/app-events.json exists for. Same
// machinery here:
//
//   node scripts/gen-app-messages.mjs           rewrite the generated files
//   node scripts/gen-app-messages.mjs --check   fail if they are stale (build gate)
//
// The generated files carry a DO-NOT-EDIT banner and are committed, so a
// checkout builds without a codegen step.
//
// --check also verifies that every message's catalog entry EXISTS in
// src/i18n/catalogs/en-US.ts and takes exactly the placeholders the spec
// declares. A key whose params drifted renders `{version}` at the user, which
// no type system on either side would have caught.
//
// A message that names one of the app's controls ("Click “{start}” first")
// lists that slot under `labels` (slot -> catalog key) instead of `params`:
// Rust knows no control's label, so `uiMsg` fills it from the catalog.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const SPEC = join(ROOT, "shared", "app-messages.json");
// The shared crate, not src-tauri: `appconfig` is what `src-tauri` (and the
// other crates) already depend on, and it is where `app-consts.json` emits
// too — so one crate owns the generated cross-language surface.
const RS_OUT = join(ROOT, "crates", "appconfig", "src", "app_messages.rs");
const TS_OUT = join(ROOT, "src", "appMessages.ts");
const CATALOG = join(ROOT, "src", "i18n", "catalogs", "en-US.ts");

const REL = (p) => p.slice(ROOT.length + 1).replaceAll("\\", "/");
const BANNER = [
  "AUTO-GENERATED FILE — DO NOT EDIT.",
  `Source:    ${REL(SPEC)}`,
  `Generator: ${REL(join(ROOT, "scripts", "gen-app-messages.mjs"))} (npm run gen:messages)`,
];

const spec = JSON.parse(readFileSync(SPEC, "utf8"));
const messages = Object.entries(spec.messages);

/** `_doc` is a line array so the JSON stays readable; each emitter wraps it in
 *  its own comment syntax. A missing one is a spec bug — a message with no
 *  explanation is what this file exists to prevent. */
function doc(symbol, entry) {
  if (!Array.isArray(entry._doc) || entry._doc.length === 0) {
    throw new Error(`app-messages.json: ${symbol} has no _doc.`);
  }
  return entry._doc;
}

/** Placeholders a template actually names, in first-seen order. */
const placeholdersOf = (text) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))];

/** Every slot a message's text may name: the values Rust sends (`params`),
 *  and the names of controls the UI fills from its own catalog (`labels`,
 *  slot -> catalog key). Rust knows no control's label, so a message that
 *  names one ("Click “{start}” first") gets it here (docs/wording.md,
 *  rule 21). */
const slotsOf = (entry) => [...entry.params, ...Object.keys(entry.labels ?? {})];

// Validate the whole spec before writing anything, so a bad entry fails before
// the first emitter rather than half-way through the second.
for (const [symbol, entry] of messages) {
  doc(symbol, entry);
  if (typeof entry.key !== "string" || !entry.key.startsWith("backend.")) {
    throw new Error(`app-messages.json: ${symbol} needs a \`key\` under "backend.".`);
  }
  if (typeof entry.text !== "string") {
    throw new Error(`app-messages.json: ${symbol} needs a \`text\`.`);
  }
  // A message is shown on its own as often as after a "Sync failed:" lead,
  // so it is a sentence and starts like one (docs/wording.md, rule 6).
  if (/^[a-z]/.test(entry.text)) {
    throw new Error(`app-messages.json: ${symbol}'s text must start with a capital.`);
  }
  if (!Array.isArray(entry.params)) {
    throw new Error(`app-messages.json: ${symbol} needs a \`params\` array (empty is fine).`);
  }
  if (
    entry.labels != null &&
    (typeof entry.labels !== "object" ||
      Array.isArray(entry.labels) ||
      Object.values(entry.labels).some((k) => typeof k !== "string"))
  ) {
    throw new Error(`app-messages.json: ${symbol}'s \`labels\` maps a slot to a catalog key.`);
  }
  // One slot, one source: a label would silently overwrite the value Rust sent.
  const both = Object.keys(entry.labels ?? {}).filter((s) => entry.params.includes(s));
  if (both.length > 0) {
    throw new Error(
      `app-messages.json: ${symbol} lists ${both.join(", ")} in both \`params\` and \`labels\`.`,
    );
  }
  const used = placeholdersOf(entry.text);
  const slots = slotsOf(entry);
  const missing = used.filter((p) => !slots.includes(p));
  const unused = slots.filter((p) => !used.includes(p));
  if (missing.length > 0 || unused.length > 0) {
    throw new Error(
      `app-messages.json: ${symbol}'s params and labels do not match its text` +
        (missing.length
          ? ` — text uses ${missing.join(", ")} but params and labels omit them`
          : "") +
        (unused.length
          ? ` — params or labels declare ${unused.join(", ")} but the text never uses them`
          : ""),
    );
  }
}

const rs = [
  ...BANNER.map((l) => `// ${l}`),
  "",
  "//! Keys for the user-facing messages this backend produces.",
  "//!",
  "//! Rust never returns a finished sentence to the UI: a sentence has already",
  "//! chosen its language, and the UI cannot translate it back. It returns one",
  "//! of these keys plus the values it names, and the UI renders it.",
  "",
  "use serde::{Deserialize, Serialize};",
  "use std::collections::BTreeMap;",
  "",
  "/// One message, ready to cross the wire: which text to show, and the values",
  "/// it names. The UI looks the key up in its catalog and substitutes.",
  "// Deserialize as well as Serialize: `PathStatus` and friends round-trip",
  "// through serde in tests and in the config file, and a field that only",
  "// serializes makes the whole struct un-derivable.",
  "#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]",
  "pub struct UiMsg {",
  "    /// An OWNED key, not `&'static str`: the struct derives Deserialize so",
  "    /// its hosts can, and a borrowed field would tie every one of them to a",
  "    /// lifetime. The constants below stay `&'static str` and coerce here.",
  "    pub key: String,",
  "    /// Placeholder name → its value. BTreeMap so the JSON is deterministic,",
  "    /// which keeps a snapshot test from failing on map ordering.",
  "    /// `default` as well: a message without values serializes WITHOUT this",
  "    /// field, and has to read back the same way (a refusal carried inside a",
  "    /// bridge error is decoded again by `link_msg`).",
  '    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]',
  "    pub params: BTreeMap<String, String>,",
  "}",
  "",
  "impl UiMsg {",
  "    /// A message that names no values.",
  "    pub fn new(key: &str) -> Self {",
  "        Self { key: key.to_string(), params: BTreeMap::new() }",
  "    }",
  "",
  '    /// Adds one named value. Chainable: `UiMsg::new(K).with("version", v)`.',
  "    pub fn with(mut self, name: &str, value: impl std::fmt::Display) -> Self {",
  "        self.params.insert(name.to_string(), value.to_string());",
  "        self",
  "    }",
  "",
  "    /// The message as a REJECTION for a `Result<_, String>` tauri command.",
  "    /// A failing command may only answer with a string, so a reason that",
  "    /// wants translating travels as json and the UI decodes it",
  "    /// (`uiMsgFromError`).",
  "    pub fn into_rejection(self) -> String {",
  "        serde_json::to_string(&self).unwrap_or(self.key)",
  "    }",
  "}",
  "",
  "impl Default for UiMsg {",
  "    /// An EMPTY key, which `uiMsg()` renders as an empty string. A struct",
  "    /// that derives Default needs one; there is no sensible default MESSAGE,",
  "    /// so the default is no message rather than an arbitrary sentence.",
  "    fn default() -> Self {",
  "        Self { key: String::new(), params: BTreeMap::new() }",
  "    }",
  "}",
  "",
  ...messages.flatMap(([symbol, entry]) => [
    ...doc(symbol, entry).map((l) => (l ? `/// ${l}` : "///")),
    "///",
    `/// English: ${JSON.stringify(entry.text)}`,
    `pub const ${symbol}: &str = ${JSON.stringify(entry.key)};`,
    "",
  ]),
].join("\n");

const ts = [
  ...BANNER.map((l) => `// ${l}`),
  "",
  'import type { I18nKey } from "./i18n";',
  'import { shownParams } from "./uiMsgParams";',
  "",
  "/**",
  " * A message the Rust backend produced: which catalog entry to show, and the",
  " * values it names. Render it with `uiMsg(t, msg)` — never by reading `.key`",
  " * as text, and never by comparing it against a sentence.",
  " */",
  "export type UiMsg = { key: string; params?: Record<string, string> };",
  "",
  "/** Every key the backend may send, so a stale one fails to compile here. */",
  "export const BACKEND_MESSAGE_KEYS = [",
  ...messages.map(([, entry]) => `  ${JSON.stringify(entry.key)},`),
  "] as const satisfies readonly I18nKey[];",
  "",
  "type BackendMessageKey = (typeof BACKEND_MESSAGE_KEYS)[number];",
  "const KNOWN = new Set<string>(BACKEND_MESSAGE_KEYS);",
  "",
  "/**",
  " * The keys by NAME, the same way `app_messages.rs` spells them.",
  " *",
  " * The frontend occasionally has to raise a backend message itself — the",
  " * bridge poll failing in `state.tsx` is the same condition the backend",
  " * reports when its own probe comes back empty, and the screen should not",
  " * change its wording on which layer noticed. Naming the constant keeps",
  " * that from being a second place the string is typed.",
  " */",
  "export const BACKEND_MSG = {",
  ...messages.map(([name, entry]) => `  ${name}: ${JSON.stringify(entry.key)},`),
  "} as const satisfies Record<string, BackendMessageKey>;",
  "",
  "/**",
  " * Renders a backend message.",
  " *",
  " * An UNKNOWN key means the app is older than the backend that sent it — a",
  " * mismatched build, not a bug the user can act on. Falling back to the key",
  " * itself keeps a diagnosable string on screen rather than an empty line.",
  " */",
  "export function uiMsg(",
  "  t: (key: I18nKey, params?: Record<string, string | number>) => string,",
  "  msg: UiMsg | null | undefined,",
  "): string {",
  '  if (!msg) return "";',
  "  if (!KNOWN.has(msg.key)) return msg.key;",
  "  const names = LABELS[msg.key as BackendMessageKey];",
  "  const named = names",
  "    ? Object.fromEntries(Object.entries(names).map(([slot, key]) => [slot, t(key)]))",
  "    : undefined;",
  "  return t(msg.key as BackendMessageKey, { ...shownParams(msg.params), ...named });",
  "}",
  "",
  "/** The controls a message names, filled from the UI's own catalog: Rust",
  " *  knows no control's label (`labels` in the spec). */",
  "const LABELS: Partial<Record<BackendMessageKey, Record<string, I18nKey>>> = {",
  ...messages
    .filter(([, entry]) => entry.labels)
    .map(([, entry]) => {
      // A slot is a `\w+` placeholder (checked above), so it needs no quotes.
      const names = Object.entries(entry.labels).map(
        ([slot, key]) => `${slot}: ${JSON.stringify(key)}`,
      );
      return `  ${JSON.stringify(entry.key)}: { ${names.join(", ")} },`;
    }),
  "};",
  "",
  "/** What `String(err)` prepends to a rejection, and what has to come off",
  " *  before the payload can be parsed. */",
  'const ERROR_PREFIX = "Error: ";',
  "",
  "/**",
  " * Renders a REJECTED invoke.",
  " *",
  " * A Tauri command that fails answers with a string, so a command that wants",
  " * to reject with a translatable message has to serialize one. That is what",
  " * `bridge_install` does; without this, the catch handler stringifies it and",
  " * the user reads raw json. Anything that is not one of ours is passed",
  " * through untouched — an OS error is evidence, and evidence is not prose —",
  " * and a thrown `Error` reads as its message. Every catch that shows a",
  " * failure to the user goes through here, never `String(e)`.",
  " */",
  "export function uiMsgFromError(",
  "  t: (key: I18nKey, params?: Record<string, string | number>) => string,",
  "  err: unknown,",
  "): string {",
  "  const msg = uiMsgOfError(err);",
  "  return msg ? uiMsg(t, msg) : errorText(err);",
  "}",
  "",
  "/** A rejection's raw text. */",
  "const errorText = (err: unknown) =>",
  '  typeof err === "string" ? err : err instanceof Error ? err.message : String(err);',
  "",
  "/** The message a REJECTED invoke carries, when it is one of ours — what a",
  " *  caller branches on (its `key`), never the rendered words. */",
  "export function uiMsgOfError(err: unknown): UiMsg | null {",
  "  const raw = errorText(err);",
  "  const text = raw.startsWith(ERROR_PREFIX) ? raw.slice(ERROR_PREFIX.length) : raw;",
  '  if (!text.startsWith("{")) return null;',
  "  try {",
  "    const parsed: unknown = JSON.parse(text);",
  "    if (",
  '      typeof parsed === "object" &&',
  "      parsed !== null &&",
  '      typeof (parsed as UiMsg).key === "string" &&',
  "      KNOWN.has((parsed as UiMsg).key)",
  "    )",
  "      return parsed as UiMsg;",
  "  } catch {",
  "    // Not json after all: no message of ours.",
  "  }",
  "  return null;",
  "}",
  "",
].join("\n");

const OUTPUTS = [
  [RS_OUT, rs],
  [TS_OUT, ts],
];

// ---------------------------------------------------------------------------
// The catalog half: every key must EXIST, take exactly the declared params,
// and SAY what the spec says. The English is typed in both files (the spec's
// copy feeds the Rust doc comment and the param check; the catalog's is what
// renders), so a rewording that lands in one and not the other is a drift
// only this comparison can see.
// ---------------------------------------------------------------------------

/** The string a catalog literal renders. Values are plain JS literals with
 *  JSON-compatible escapes (the file's own convention), so JSON's reader
 *  covers both quote styles once a single-quoted one is re-quoted. */
function literalValue(lit) {
  if (lit[0] === '"') return JSON.parse(lit);
  return JSON.parse(`"${lit.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`);
}

function catalogProblems() {
  const text = readFileSync(CATALOG, "utf8");
  const entries = new Map();
  // The catalog is a flat object literal of `"key": "value"` by construction
  // (the convention its own header states), and a long value wraps onto the
  // next line — so join the value back together before reading placeholders.
  const flat = text.replace(/":\s*\n\s*"/g, '": "');
  for (const m of flat.matchAll(/^\s*"([^"]+)":\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/gm)) {
    entries.set(m[1], m[2]);
  }
  const problems = [];
  for (const [symbol, entry] of messages) {
    const value = entries.get(entry.key);
    if (value == null) {
      problems.push(`${symbol}: "${entry.key}" is not in ${REL(CATALOG)}.`);
      continue;
    }
    const declared = slotsOf(entry).sort();
    const actual = [...new Set([...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
    if (declared.join(",") !== actual.join(",")) {
      problems.push(
        `${symbol}: "${entry.key}" takes {${actual.join("}, {")}} in the catalog ` +
          `but the spec declares ${declared.length ? `{${declared.join("}, {")}}` : "none"}.`,
      );
      continue;
    }
    if (literalValue(value) !== entry.text) {
      problems.push(
        `${symbol}: "${entry.key}" reads differently in the catalog than in the spec — ` +
          `reword both, or neither.`,
      );
    }
  }
  return problems;
}

if (process.argv.includes("--check")) {
  let failed = false;
  for (const [path, want] of OUTPUTS) {
    let have = "";
    try {
      have = readFileSync(path, "utf8");
    } catch {
      // Absent counts as stale; the message below says how to fix it.
    }
    if (have !== want) {
      console.error(`STALE  ${REL(path)} — run \`npm run gen:messages\`.`);
      failed = true;
    }
  }
  for (const p of catalogProblems()) {
    console.error(`CATALOG  ${p}`);
    failed = true;
  }
  if (failed) process.exit(1);
  console.log(`app-messages ok — ${messages.length} backend messages, catalog agrees.`);
} else {
  for (const [path, out] of OUTPUTS) writeFileSync(path, out);
  console.log(`app-messages: wrote ${OUTPUTS.map(([p]) => REL(p)).join(", ")}.`);
}
