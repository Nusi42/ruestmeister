#!/usr/bin/env node
// i18n guard: every word a user reads comes from a catalog.
//
// Two jobs, both failing on any finding:
//
//  1. CATALOG PARITY — a hard rule. A translation may be incomplete (a missing
//     key falls back to English on purpose, so a half-done language still
//     ships), but it may NOT invent a key English does not have. That is
//     always a typo or a rename that only landed on one side, and it is dead
//     weight no fallback will ever reach.
//
//  2. UNTRANSLATED UI TEXT — a literal user-facing string in page code fails
//     the build; route it through t(). So does a raw id or a hand-formatted
//     date (below), outside the files RAW_ALLOWED names with a reason.
//
// Gates `npm run build`; run alone as `npm run check:i18n`.

import { globSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const SRC = join(ROOT, "src");
const CATALOGS = join(SRC, "i18n", "catalogs");

// The i18n machinery itself, and the generated constant files. The catalogs
// ARE the strings; the rest carry no user-facing text.
const EXEMPT = new Set([
  "i18n/index.tsx",
  "i18n/types.ts",
  "appEvents.ts", // generated from shared/app-events.json
  "appConsts.ts", // generated from shared/app-consts.json
  "gameSurface.ts", // the game's own SSOT, not UI copy
]);

const name = (file) => relative(SRC, file).replaceAll("\\", "/");

// ---------------------------------------------------------------------------
// 1. Catalog parity
// ---------------------------------------------------------------------------

// The catalogs are TypeScript, and this script is not: read the keys out of
// the source text rather than standing up a compiler to import them. The
// files are a flat object literal of `"key": "value"` by construction — the
// convention the header of en-US.ts states — so a line scan is exact here.
function keysOf(catalogFile) {
  const text = readFileSync(catalogFile, "utf8");
  const keys = new Set();
  for (const m of text.matchAll(/^\s*"([^"]+)":/gm)) keys.add(m[1]);
  return keys;
}

const problems = [];
const englishFile = join(CATALOGS, "en-US.ts");
const english = keysOf(englishFile);
if (english.size === 0) problems.push("en-US.ts: no keys found — the catalog cannot be empty.");

const translations = readdirSync(CATALOGS)
  .filter((f) => f.endsWith(".ts") && f !== "en-US.ts")
  .map((f) => join(CATALOGS, f));

for (const file of translations) {
  const keys = keysOf(file);
  const stray = [...keys].filter((k) => !english.has(k));
  for (const k of stray) {
    problems.push(
      `${relative(ROOT, file).replaceAll("\\", "/")}: "${k}" is not a key in en-US.ts — ` +
        `remove it, or add it to English first.`,
    );
  }
}

// ---------------------------------------------------------------------------
// 2. Untranslated UI text
// ---------------------------------------------------------------------------
//
// What counts: a string literal sitting where a user will read it. Two shapes
// cover nearly all of it — a text attribute given a literal, and a run of
// prose between JSX tags.
//
// What does NOT count, and why:
//  - `t("…")` and anything already routed through a catalog.
//  - Attributes whose value is machine-facing: keys, ids, test hooks, CSS.
//  - A literal with no letters (punctuation, separators, "—").
//  - Comment lines: this file's own rules are documented in prose that quotes
//    the very shapes it bans, and so are the ones in src/.
//  - A generic's type argument. `Promise<void>` reads as ">void<" and a
//    wrapped `useState<Map<number, X>>(` reads as a whole paragraph of code
//    — see `stripGenerics`.

// Attributes a user reads. `tip` is this app's tooltip convention; `alt` and
// `aria-label` are read aloud, which counts.
//
const TEXT_ATTRS =
  /\b(label|title|placeholder|helperText|tip|alt|aria-label|emptyText|confirmLabel|lead|note|summary|caption|header)=(?:"([^"]*)"|\{"([^"]*)"\})/g;

// A SENTENCE BUILT BY INTERPOLATION, assigned to one of those same names as an
// object property: `tip: `${slot}: saved piece #${id} is no longer …``. That is
// how a helper outside the React tree writes user-facing text — it cannot call
// `useT()`, so the lazy thing is to concatenate, and one such tip shipped from
// a `.ts` file unseen because the rule above only ever matched the JSX `=`.
//
// Deliberately NARROW: only the backtick form, and only with a `${…}` in it.
// Widening to `name: "…"` as well drowns the check in object plumbing — HTML
// tag names (`label: "span"`), catalog keys already routed through `t()`
// (`title: "setGroup.fixed"`) and one-glyph badges (`label: "P"`) all wear
// these names, 151 of them across the tree, none of them prose. Interpolated
// English is the shape that is nearly always a real violation.
const INTERPOLATED_TEXT =
  /\b(label|title|placeholder|helperText|tip|alt|aria-label|emptyText|confirmLabel|lead|note|summary|caption|header)\s*:\s*`([^`]*\$\{[^`]*)`/g;

// Prose between tags: starts with a letter, and is not a lone `{expression}`.
const JSX_TEXT = />\s*([A-Za-z][^<>{}]{2,})\s*</g;

/**
 * Blank out every generic's angle brackets, so only real JSX tags are left
 * for `JSX_TEXT` to match between.
 *
 * A generic's brackets always follow an identifier with NOTHING between:
 * `Promise<void>`, `useState<Foo>`, `Map<number, X>`. A JSX tag never does —
 * it opens at `<Box`, `</Box`, `<>`. That one character is the whole
 * difference, and it is reliable in a way that guessing from the text
 * between the brackets is not: `>void<` and `>Stop<` are the same shape, and
 * only the character before the `<` says which is code.
 *
 * The identifier alone is NOT enough, though: `{ok && <Button onClick={f}>Go
 * on</Button>}` puts a `d` in front of a `<`, and blanking from there to the
 * `>` ate the opening tag — after which "Go on" no longer sat between tags
 * and stopped being counted at all (`sellStage.tsx`'s "Unstage all" was
 * exactly this). So the CONTENTS must rule out an attribute list too — but
 * only by what a type argument can NEVER contain: `=` and `/`. Braces and
 * quotes are NOT such markers, since real type arguments are full of them
 * (`useState<{ x: number } | null>`, `Omit<Props, "variant">`); excluding
 * those left those generics unblanked, and a surviving `>` opens a phantom
 * prose span against the next real tag.
 *
 * Replaced with spaces rather than deleted so every later match keeps its
 * offset — the line numbers this file reports stay true.
 *
 * Runs to a fixpoint for nested generics (`Map<string, Set<number>>`), five
 * passes being far more than any real signature needs.
 */
function stripGenerics(text) {
  let out = text;
  for (let i = 0; i < 5; i++) {
    const next = out.replace(
      /(\w)<([^<>=/]*)>/g,
      (_m, id, inner) => id + " ".repeat(inner.length + 2),
    );
    if (next === out) break;
    out = next;
  }
  return out;
}

// Code punctuation, for what survives the strip: a run of JSX text that
// carries an operator or a semicolon is a wrapped expression, not a
// sentence. (`{cond ? <A/> : <B/>}` leaves fragments behind.)
const CODE_SHAPE = /[;=(){}[\]]|=>|\?\?|\|\||&&|\.\w|^new\s|:\s*$|,\s*$/;

const hasLetters = (s) => /[A-Za-z]{2}/.test(s);

// Not prose, though a text attribute carries it: a catalog KEY handed to a
// prop that translates it (`label="grant.relicMid"`, typed `I18nKey`), and a
// file path shown as an example (`placeholder="%LOCALAPPDATA%\\ruestmeister"`).
// A path needs a path's marks — a backslash, a drive, a `%VAR%`, or a
// leading `/`, `./` or `~/` — so "Win/Loss" is still prose.
const NOT_PROSE =
  /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$|^\S*\\\S*$|^(?:[A-Za-z]:|%\w+%|\.{0,2}\/|~\/)\S*$/;

// Blanks every `${...}` in a template literal, MATCHING BRACES rather than
// stopping at the first `}`. `${t("a.b", { n })}` is the idiomatic call in
// this tree, and a non-greedy `[^}]*` leaves `n })` behind — two letters,
// which reads as prose and fails the check on a line that is already
// correctly translated.
function stripInterpolations(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "$" || text[i + 1] !== "{") {
      out += text[i];
      continue;
    }
    let depth = 0;
    let j = i + 1;
    for (; j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}" && --depth === 0) break;
    }
    out += " ";
    i = j;
  }
  return out;
}

const isCommentLine = (src) => /^\s*(?:\/\/|\*|\/\*)/.test(src);

function countUntranslated(text, isJsx) {
  let n = 0;
  const lines = text.split("\n");
  for (const src of lines) {
    if (isCommentLine(src)) continue;
    for (const m of src.matchAll(TEXT_ATTRS)) {
      const value = (m[2] ?? m[3] ?? "").trim();
      if (value && hasLetters(value) && !NOT_PROSE.test(value)) n++;
    }
    for (const m of src.matchAll(INTERPOLATED_TEXT)) {
      // The literal halves around the `${}`s: a sentence has words in them,
      // a formatter (`${a}/${b}`, `#${id}`) has only punctuation.
      if (hasLetters(stripInterpolations(m[2]))) n++;
    }
  }
  // JSX prose only in a file that can HOLD JSX.
  if (!isJsx) return n;
  // Generics blanked FIRST (offsets preserved, so the line walk below still
  // reports true lines). Without it `>void<` from a `Promise<void>` counts as
  // prose — 125 such phantoms in .ts files, and another ~65 in .tsx, enough
  // to fail a change with no user-facing string in it.
  const scanned = stripGenerics(text);
  // Matched over the whole file: an element's text routinely sits on its own
  // line, away from both of its tags. The line is resolved per match so prose
  // quoted inside a comment does not count either.
  let consumed = 0;
  let line = 1;
  for (const m of scanned.matchAll(JSX_TEXT)) {
    const value = m[1].trim();
    if (!hasLetters(value)) continue;
    // Skip what is plainly not prose: a lone type-ish token, or an import path.
    if (/^[A-Z_]+$/.test(value)) continue;
    // A wrapped expression that survived the strip — `{a ? <X/> : <Y/>}`
    // leaves fragments with operators in them. A sentence has none.
    if (CODE_SHAPE.test(value)) continue;
    // Walk forward to this match's line rather than re-slicing the file.
    // `scanned` is the same length as `text` (the strip writes spaces, never
    // deletes), so an offset means the same line in both.
    while (consumed < m.index) {
      if (scanned[consumed] === "\n") line++;
      consumed++;
    }
    if (isCommentLine(lines[line - 1] ?? "")) continue;
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// A NAME IS WORDS; AN ID IS EVIDENCE. Two shapes are
// hard-banned in page code, because both put machine output where the user
// expects a name:
//
//   * a `#${...}` template — the run history printed `#60` for a champion who
//     had left the account, the turn strip `#22066` for an actor whose name
//     the capture never kept. The id still travels: it rides the row's HOVER,
//     which is where evidence belongs.
//   * a bare `toLocaleDateString` / `toLocaleTimeString` / `toLocaleString`
//     — four surfaces each spelled a date their own way, so one instant read
//     four ways depending on which list you opened. `whenLabel` and
//     `whenStamp` (components.tsx) are the one voice.
// ---------------------------------------------------------------------------
const RAW_ID_RE = /[`"']#\$\{/;
const RAW_DATE_RE = /\btoLocale(?:Date|Time)?String\s*\(/;
/** Files that legitimately format a date or show an id: the design system
 *  itself, and the surfaces that report machine facts AS machine facts. Each
 *  entry is a claim; the reason is written beside it. */
const RAW_ALLOWED = new Set([
  "components.tsx", // whenLabel/whenStamp — the one date voice lives here
  "agentTools.ts", // a tool's answer to a model, not text on a screen
  "video.ts", // filenames stamped for the filesystem
]);
const rawWhere = [];
for (const found of globSync("**/*.{ts,tsx}", { cwd: SRC })) {
  const file = join(SRC, found);
  const rel = name(file);
  if (RAW_ALLOWED.has(rel) || EXEMPT.has(rel) || rel.startsWith("i18n/")) continue;
  const text = readFileSync(file, "utf8");
  for (const [i, line] of text.split("\n").entries()) {
    if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
    if (RAW_ID_RE.test(line)) {
      rawWhere.push(
        `${rel}:${i + 1}  a raw id where a name belongs — say it in words, and let the id ride the hover.`,
      );
    }
    if (RAW_DATE_RE.test(line)) {
      rawWhere.push(
        `${rel}:${i + 1}  a hand-formatted date or number — use whenLabel()/whenStamp() (components.tsx), or grouped()/fixed()/upTo() (i18n/locale.ts).`,
      );
    }
  }
}

const counts = {};
for (const found of globSync("**/*.{ts,tsx}", { cwd: SRC })) {
  const file = join(SRC, found);
  const rel = name(file);
  if (EXEMPT.has(rel) || rel.startsWith("i18n/catalogs/")) continue;
  const n = countUntranslated(readFileSync(file, "utf8"), file.endsWith(".tsx"));
  if (n > 0) counts[rel] = n;
}

let failed = false;

for (const p of problems) {
  console.error(`CATALOG  ${p}`);
  failed = true;
}

if (rawWhere.length > 0) {
  for (const r of rawWhere) console.error(`RAW  ${r}`);
  console.error(
    "RAW  a name is words; an id is evidence (it rides the hover). A date goes through whenLabel().",
  );
  failed = true;
}

for (const [file, n] of Object.entries(counts)) {
  console.error(
    `UNTRANSLATED  ${file}: ${n} literal user-facing strings. ` +
      `Route the text through t() — see src/i18n/catalogs/en-US.ts.`,
  );
  failed = true;
}

if (failed) {
  console.error("\ni18n check failed.");
  process.exit(1);
}

const missing = translations.map((f) => {
  const keys = keysOf(f);
  return `${relative(CATALOGS, f).replace(/\.ts$/, "")} ${keys.size}/${english.size}`;
});
console.log(
  `i18n ok — ${english.size} keys (${missing.join(", ")}); ` +
    "no untranslated strings, raw ids or hand-formatted dates.",
);
