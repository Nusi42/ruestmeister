#!/usr/bin/env node
// Cross-language constants: Tauri event names, and the few values our own
// code must spell identically in Rust, TS and C# (shared/app-consts.json).
//
// An event name is the one kind of constant that BOTH languages must spell
// identically and NEITHER toolchain can check. A renamed command breaks the
// build; a renamed event breaks nothing at compile time — the emitter fires
// into the void, the listener waits forever, and the screen just stops
// updating. So the name lives once in shared/app-events.json and this script
// emits it into both languages, doc comment included.
//
//   node scripts/gen-app-events.mjs           rewrite the generated files
//   node scripts/gen-app-events.mjs --check   fail if they are stale (build gate)
//
// The generated files carry a DO-NOT-EDIT banner and are committed, so a
// checkout builds without running a codegen step first; --check is what holds
// them to the spec. scripts/check-ssot.mjs separately forbids spelling an
// event name literally anywhere outside them.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const SPEC = join(ROOT, "shared", "app-events.json");
const TS_OUT = join(ROOT, "src", "appEvents.ts");
const RS_OUT = join(ROOT, "src-tauri", "src", "app_events.rs");
// The second spec: values OUR code spells in more than one language (the
// shipped port defaults). Same machinery, one more target — the C# plugin
// carries the bridge port's fallback too.
const CONSTS_SPEC = join(ROOT, "shared", "app-consts.json");
const CONSTS_TS_OUT = join(ROOT, "src", "appConsts.ts");
const CONSTS_RS_OUT = join(ROOT, "crates", "appconfig", "src", "app_consts.rs");
const CONSTS_CS_OUT = join(ROOT, "gamebridge", "src", "AppConsts.g.cs");

const REL = (p) => p.slice(ROOT.length + 1).replaceAll("\\", "/");
const banner = (spec) => [
  "AUTO-GENERATED FILE — DO NOT EDIT.",
  `Source:    ${REL(spec)}`,
  `Generator: ${REL(join(ROOT, "scripts", "gen-app-events.mjs"))} (npm run gen:events)`,
];
const BANNER = banner(SPEC);
const CONSTS_BANNER = banner(CONSTS_SPEC);

const spec = JSON.parse(readFileSync(SPEC, "utf8"));
const events = Object.entries(spec.events);
const consts = Object.entries(JSON.parse(readFileSync(CONSTS_SPEC, "utf8")).consts);

/** The spec's `_doc` is a line array so the JSON stays readable; every emitter
 *  wraps it in its own comment syntax. A missing `_doc` is a spec bug — a
 *  constant with no explanation is exactly what this file exists to prevent. */
function doc(symbol, entry) {
  if (!Array.isArray(entry._doc) || entry._doc.length === 0) {
    throw new Error(`${symbol} has no _doc.`);
  }
  return entry._doc;
}

const ts = [
  ...BANNER.map((l) => `// ${l}`),
  "",
  ...events.flatMap(([symbol, entry]) => [
    "/**",
    ...doc(symbol, entry).map((l) => (l ? ` * ${l}` : " *")),
    " */",
    `export const ${symbol} = ${JSON.stringify(entry.name)};`,
    "",
  ]),
].join("\n");

const rs = [
  ...BANNER.map((l) => `// ${l}`),
  "",
  ...events.flatMap(([symbol, entry]) => [
    ...doc(symbol, entry).map((l) => (l ? `/// ${l}` : "///")),
    // `webOnly`: an event passed between two of the app's WEB windows (the
    // pace graph's), which Rust never sends nor hears. It still lives here,
    // so its two sides cannot drift; Rust only keeps the name.
    ...(entry.webOnly ? ["#[allow(dead_code)]"] : []),
    `pub const ${symbol}: &str = ${JSON.stringify(entry.name)};`,
    "",
  ]),
].join("\n");

/** The C# spelling of each Rust integer type the spec may declare. Explicit
 *  rather than "numbers are `int`": a `u64` silently emitted as a C# `int`
 *  wraps at 2^31 and the plugin then agrees with nobody. A `rust` type with
 *  no entry here is a spec bug, not a default. */
const CS_OF_RUST = {
  u8: "byte",
  u16: "ushort",
  u32: "uint",
  u64: "ulong",
  i8: "sbyte",
  i16: "short",
  i32: "int",
  i64: "long",
  usize: "ulong",
  f32: "float",
  f64: "double",
};

/** A const's value and its type in each language. Only numbers, strings and
 *  booleans are constants all three languages agree on; anything else is a
 *  spec bug. Validated once, up front, so a bad spec fails before any file is
 *  written rather than part-way through the third emitter. */
function shape(symbol, entry) {
  const v = entry.value;
  if (typeof v === "boolean") {
    // `true`/`false` is the same literal in JSON, TS, Rust and C#, and `bool`
    // is the type's spelling in the latter two — so a boolean needs no `rust`
    // field the way a number does, and there is nothing to get wrong.
    const literal = String(v);
    return { value: literal, rust: "bool", cs: "bool", typed: literal };
  }
  if (typeof v === "string") {
    // `typed` as well as `value`: the Rust and C# emitters both read `typed`,
    // and a string that left it unset emitted a literal `undefined` into both.
    // A JSON string literal is already the right spelling in all three
    // languages, so the two fields coincide here — unlike a whole-number
    // float, which is why the field exists at all.
    const literal = JSON.stringify(v);
    return { value: literal, rust: "&str", cs: "string", typed: literal };
  }
  if (typeof v !== "number") {
    throw new Error(`app-consts.json: ${symbol} must be a number, a string or a boolean.`);
  }
  if (typeof entry.rust !== "string") {
    throw new Error(`app-consts.json: ${symbol} needs a \`rust\` type.`);
  }
  const cs = CS_OF_RUST[entry.rust];
  if (!cs) {
    throw new Error(
      `app-consts.json: ${symbol} has rust type "${entry.rust}", which has no C# spelling.`,
    );
  }
  // A whole-number FLOAT needs its decimal point back in the typed languages:
  // JSON says `400`, and `pub const X: f64 = 400;` is a type error in Rust
  // (C# is laxer, but `400d` is what the type says and reads the same). TS is
  // untyped here and takes the plain number. Integers are untouched.
  // `toFixed(1)`, never `${v}.0`: JavaScript stringifies a number at or above
  // 1e21 in exponential form, so template concatenation would emit
  // `1e+21.0` — a syntax error in both Rust and C#, and one that would surface
  // as a broken build rather than as a message from this script.
  const float = entry.rust === "f32" || entry.rust === "f64";
  const literal = float && Number.isInteger(v) ? v.toFixed(1) : JSON.stringify(v);
  return { value: JSON.stringify(v), rust: entry.rust, cs, typed: literal };
}

// Every const's shape, resolved before a single output is built.
const SHAPES = new Map(consts.map(([symbol, entry]) => [symbol, shape(symbol, entry)]));

const constsTs = [
  ...CONSTS_BANNER.map((l) => `// ${l}`),
  "",
  ...consts.flatMap(([symbol, entry]) => [
    "/**",
    ...doc(symbol, entry).map((l) => (l ? ` * ${l}` : " *")),
    " */",
    `export const ${symbol} = ${SHAPES.get(symbol).value};`,
    "",
  ]),
].join("\n");

const constsRs = [
  ...CONSTS_BANNER.map((l) => `// ${l}`),
  "",
  ...consts.flatMap(([symbol, entry]) => [
    ...doc(symbol, entry).map((l) => (l ? `/// ${l}` : "///")),
    `pub const ${symbol}: ${SHAPES.get(symbol).rust} = ${SHAPES.get(symbol).typed};`,
    "",
  ]),
].join("\n");

const constsCs = [
  ...CONSTS_BANNER.map((l) => `// ${l}`),
  "",
  "namespace Ruestmeister.GameBridge",
  "{",
  "    internal static class AppConsts",
  "    {",
  ...consts
    .flatMap(([symbol, entry]) => [
      "        /// <summary>",
      ...doc(symbol, entry).map((l) => (l ? `        /// ${l}` : "        ///")),
      "        /// </summary>",
      `        public const ${SHAPES.get(symbol).cs} ${symbol} = ${SHAPES.get(symbol).typed};`,
      "",
    ])
    .slice(0, -1),
  "    }",
  "}",
  "",
].join("\n");

// The capability's window list: every window the app opens must be named in
// it, or that window silently loses its permissions (its title, the
// clipboard). Tauri reads the file as it is, so its `windows` line is written
// from the spec — `main` (Tauri's own label for the first window) plus every
// `*_WINDOW` const — and the rest of the file stays hand-edited.
const CAPS_OUT = join(ROOT, "src-tauri", "capabilities", "default.json");
const windows = [
  "main",
  // An account's window has a number behind its label.
  ...consts
    .filter(([symbol]) => symbol.endsWith("_WINDOW"))
    .map(([symbol, e]) => (symbol === "ACCOUNT_WINDOW" ? `${e.value}*` : e.value)),
];
const caps = readFileSync(CAPS_OUT, "utf8").replace(
  /"windows": \[[^\]]*\]/,
  `"windows": [${windows.map((w) => JSON.stringify(w)).join(", ")}]`,
);

const outputs = [
  [TS_OUT, ts],
  [RS_OUT, rs],
  [CONSTS_TS_OUT, constsTs],
  [CONSTS_RS_OUT, constsRs],
  [CONSTS_CS_OUT, constsCs],
  [CAPS_OUT, caps],
];

const check = process.argv.includes("--check");
let stale = 0;
for (const [path, content] of outputs) {
  // Read-then-compare rather than a blind write: an unchanged rewrite bumps the
  // mtime, and touching a .rs file forces a full Rust recompile for nothing.
  let existing = null;
  try {
    existing = readFileSync(path, "utf8");
  } catch {
    /* not generated yet */
  }
  if (existing === content) continue;
  if (check) {
    console.error(`STALE  ${REL(path)} — run \`npm run gen:events\``);
    stale += 1;
  } else {
    writeFileSync(path, content, "utf8");
    console.log(`Generated ${REL(path)}`);
  }
}

// A stale generated file is only half the failure mode. The other half is a
// source file that spells the wire string itself — it works today and silently
// stops working the day the spec is edited, which is exactly the drift the SSOT
// exists to prevent. So --check also hunts literals outside the generated pair.
const SKIP_DIR = new Set([
  "target",
  "node_modules",
  "bin",
  "obj",
  "out",
  "dist",
  ".git",
  // An agent's git worktree (`.claude/worktrees/…`) is a whole second
  // checkout, generated files included: its copies are not literals here.
  ".claude",
  "refs",
  "SellfileCreator",
  "hero-icons",
  "data",
]);
const GENERATED = new Set([
  REL(TS_OUT),
  REL(RS_OUT),
  REL(SPEC),
  REL(CONSTS_TS_OUT),
  REL(CONSTS_RS_OUT),
  REL(CONSTS_CS_OUT),
  REL(CONSTS_SPEC),
]);
const SCANNED = new Set([".rs", ".ts", ".tsx", ".cs"]);
// Split on LF and strip any CR: the repo is checked out with native line endings.
const NEWLINE = /\r?\n/;

function sources(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIR.has(entry.name)) sources(join(dir, entry.name), acc);
    } else if (SCANNED.has(extname(entry.name))) {
      acc.push(join(dir, entry.name));
    }
  }
  return acc;
}

if (check) {
  const literals = new Map(events.map(([symbol, e]) => [e.name, symbol]));
  const strays = [];
  for (const file of sources(ROOT)) {
    const rel = REL(file);
    if (GENERATED.has(rel)) continue;
    const src = readFileSync(file, "utf8");
    src.split(NEWLINE).forEach((line, i) => {
      for (const [name, symbol] of literals) {
        // A doc comment may NAME an event; only a string literal is a second
        // spelling of the constant.
        if (!line.includes(`"${name}"`) && !line.includes(`'${name}'`)) continue;
        strays.push(`${rel}:${i + 1}  "${name}" — import ${symbol} instead`);
      }
    });
  }
  if (strays.length) {
    console.error("Event names spelled literally instead of imported:");
    for (const stray of strays) console.error(`  ${stray}`);
    stale += strays.length;
  }
}

if (stale) process.exit(1);
if (check)
  console.log(
    `app-events: ${events.length} events, ${consts.length} consts, generated files current, no stray literals.`,
  );
