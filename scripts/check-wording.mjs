#!/usr/bin/env node
// Wording guard. docs/wording.md is the ONE rule file for everything a user
// reads; this script reads its tables and holds the English catalog
// (src/i18n/catalogs/en-US.ts) and the English user docs
// (userDocs/README.md) to them. What it checks, and what it cannot, is
// stated rule by rule in that file — this script carries no rule of its own.
//
// Fails (exit 1) on:
//   - a banned word or phrase (every "Never" cell of every table),
//   - an upper-case word not in the abbreviation table,
//   - a string starting lowercase whose key does not continue a sentence,
//   - a sentence over the word limit, a catalog string over the sentence limit,
//   - a string of several sentences without a final full stop (rule 27),
//   - a she/he pronoun (they are in the banned list, like any other word),
//   - a One/Many key pair in the catalog, or a count before a plural noun
//     without the plural form ("{count} pieces"),
//   - a bold phrase in the README that is not a catalog string,
//   - a repository file named in the README,
//   - a dead word in a source identifier,
//   - a control's label written unmarked in a hover.
//
// `// wording-allow: <reason>` above a catalog key, or `<!-- wording-allow:
// <reason> -->` on a doc line, exempts that one line and is counted. It is
// the only exception: every other finding fails.
//
// Gates `npm run build:app`; run alone as `npm run check:wording`. The
// PostToolUse hook (scripts/wording-hook.mjs) runs it after an edit to the
// catalog, docs/user-guide.md or the rule file.

import { existsSync, globSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { catalogEntries } from "./lib/catalog.mjs";
import {
  allowedAbove,
  APP_NAME,
  bareCountedPlurals,
  bareSlots,
  boldNames,
  cells,
  esc,
  keyClasses,
  labelKeys,
  lowercaseKeys,
  namesFinder,
  pluralOther,
  slotLabels,
  splitEntries,
  startsLowercase,
  tablesOf,
  typedQuotes,
  quotedNames,
} from "./lib/wording-keys.mjs";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const RULES = join(ROOT, "docs", "wording.md");
const ENGLISH = join(ROOT, "src", "i18n", "catalogs", "en-US.ts");
const README = join(ROOT, "userDocs", "README.md");
/** A file as text with LF line ends: a CRLF copy (a Windows editor, a script
 *  writing in text mode) must not turn a `wording-allow` line or a line-end
 *  anchor into a false finding. */
const readText = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const SOURCE_ROOTS = ["src", join("src-tauri", "src"), "crates"].map((d) => join(ROOT, d));

const rel = (file) => relative(ROOT, file).replaceAll("\\", "/");

// ---------------------------------------------------------------------------
// The rule file
// ---------------------------------------------------------------------------

const rules = readText(RULES);
const tables = tablesOf(rules);

/** Banned entries: every "Never" cell, split on commas — except inside a
 *  regex, where a comma is part of the pattern. */
const banned = [];
for (const t of tables) {
  if (!t.header.includes("Never")) continue;
  for (const row of t.rows) {
    for (const entry of splitEntries(row.Never)) {
      if (!entry || entry === "—") continue;
      const m = entry.match(/^\/(.+)\/$/);
      banned.push(
        m
          ? { text: entry, re: new RegExp(m[1], "gi") }
          : { text: entry, re: new RegExp(`(?<![\\w-])${esc(entry)}(?![\\w-])`, "gi") },
      );
    }
  }
}

const abbreviations = new Set();
for (const t of tables) {
  if (!t.header.includes("Abbreviation")) continue;
  for (const row of t.rows)
    for (const a of row.Abbreviation.split(",")) abbreviations.add(a.trim());
}
// An entry of two words ("GIVE UP") is one keyword: it is masked as a whole
// before the word check, so neither half passes on its own.
const phraseAbbreviations = [...abbreviations].filter((a) => /\s/.test(a));
const maskPhrases = (text) =>
  phraseAbbreviations.reduce(
    (s, a) => s.replace(new RegExp(`(?<![\\w.])${esc(a)}(?![\\w.])`, "g"), ""),
    text,
  );

const limits = {};
for (const t of tables) {
  if (!t.header.includes("Limit")) continue;
  for (const row of t.rows) limits[row.Limit] = Number(row.Value);
}
const WORDS_PER_SENTENCE = limits["Words per sentence"];
const WORDS_PER_DOC_SENTENCE = limits["Words per sentence in the docs"] ?? WORDS_PER_SENTENCE;
const SENTENCES_PER_STRING = limits["Sentences per catalog string"];
const WORDS_PER_MANUAL_SENTENCE = limits["Words per sentence in a manual"];
const SENTENCES_PER_MANUAL = limits["Sentences per manual string"];
const WORDS_PER_HOVER = limits["Words per hover"];
const SENTENCES_PER_HOVER = limits["Sentences per hover"];
const SENTENCES_PER_HOVER_LINE = limits["Sentences per hover line"];
// Key classes, by the suffixes the rule file lists (lib/wording-keys.mjs).
const classes = keyClasses(rules);
if (classes.error) {
  console.error(`check:wording — ${rel(RULES)} ${classes.error}.`);
  process.exit(1);
}
const { hover: HOVER_KEY, explain: EXPLAIN_KEY } = classes;
// Rule 6: the keys that may start lowercase, by the names the rule file lists.
const lowercase = lowercaseKeys(rules);
if (lowercase.error) {
  console.error(`check:wording — ${rel(RULES)} ${lowercase.error}.`);
  process.exit(1);
}
// A page manual's paragraph, by the key prefix the rule file names.
const MANUAL_KEY = /^manual\./;

// Phrases that read like a control's label but are not one (rule 21):
// the "Not a control name" table, the names the game owns and the game
// words table. Masked before the unmarked-name check.
const notNames = [];
for (const t of tables) {
  const col = ["Not a control name", "Game word"].find((h) => t.header.includes(h));
  if (!col) continue;
  for (const row of t.rows) for (const n of row[col].split(",")) notNames.push(n.trim());
}
const owned = rules.split("## Names the game owns")[1]?.split("What the game's words mean")[0];
if (!owned) {
  console.error(`check:wording — ${rel(RULES)} no longer has "## Names the game owns".`);
  process.exit(1);
}
for (const n of owned
  .replace(/\([^)]*\)/g, "")
  .replace(/\s+/g, " ")
  .split(/[,.:]\s|\sand\s/))
  notNames.push(n.trim());

const deadWords = [];
for (const t of tables) {
  if (!t.header.includes("Dead")) continue;
  for (const row of t.rows) deadWords.push(row.Dead.trim());
}

const problems = [];
let exceptions = 0;
const report = (file, line, what) => problems.push(`${rel(file)}:${line}: ${what}`);

// ---------------------------------------------------------------------------
// Judging one string
// ---------------------------------------------------------------------------

const stripPlaceholders = (s) => pluralOther(s).replace(/\{[^}]*\}/g, " ");

function sentencesOf(text) {
  // A sentence ends at . ! ? or … followed by space or the end. A sentence
  // that ends in a placeholder or a chip-like fragment still counts as one.
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
const wordCount = (s) => s.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

/** Every rule that applies to a piece of text. `kind` is "catalog", "hover",
 *  "explain" (rule 21 only, no hover limits), "manual" or "doc". */
function judge(text, file, line, kind, key = "") {
  const plain = stripPlaceholders(text);
  for (const b of banned) {
    b.re.lastIndex = 0;
    const m = b.re.exec(plain);
    if (m) report(file, line, `banned "${m[0]}" (rule: ${b.text}) in: ${text}`);
  }
  for (const m of maskPhrases(plain).matchAll(/(?<![\w.])([A-Z][A-Z.]*[A-Z])(?![\w.])/g)) {
    if (!abbreviations.has(m[1]))
      report(file, line, `upper-case "${m[1]}" is not an abbreviation in docs/wording.md: ${text}`);
  }
  const sentences = sentencesOf(plain);
  // In the docs a bold control name is one token, however many words the
  // control is called by — the limit measures prose, not labels.
  const prose = (s) => (kind === "doc" ? s.replace(/\*\*[^*]+\*\*/g, "X") : s);
  const wordLimit =
    kind === "doc"
      ? WORDS_PER_DOC_SENTENCE
      : kind === "manual"
        ? WORDS_PER_MANUAL_SENTENCE
        : WORDS_PER_SENTENCE;
  for (const s of sentences) {
    const n = wordCount(prose(s));
    if (n > wordLimit) report(file, line, `${n} words in one sentence (limit ${wordLimit}): ${s}`);
  }
  const sentenceLimit = kind === "manual" ? SENTENCES_PER_MANUAL : SENTENCES_PER_STRING;
  if ((kind === "catalog" || kind === "manual") && sentences.length > sentenceLimit)
    report(
      file,
      line,
      `${sentences.length} sentences in one string (limit ${sentenceLimit}): ${text}`,
    );
  // Rule 27: several sentences end like a sentence (an ellipsis inside a
  // label is no sentence end). A trailing placeholder
  // the code fills with a sentence, a colon before a list, is exempt.
  if (
    kind !== "doc" &&
    text
      .replace(/\b(vs|e\.g)\./g, "$1")
      .split(/(?<=[.?!])\s+/)
      .filter(Boolean).length > 1 &&
    !/[.?!…”):]$|\}$/.test(text.trim())
  )
    report(file, line, `several sentences, no full stop at the end (rule 27): ${text}`);
  if (kind === "hover") {
    const words = wordCount(plain);
    if (words > WORDS_PER_HOVER)
      report(file, line, `${words} words in a hover (limit ${WORDS_PER_HOVER}): ${text}`);
    if (sentences.length > SENTENCES_PER_HOVER)
      report(
        file,
        line,
        `${sentences.length} sentences in a hover (limit ${SENTENCES_PER_HOVER}): ${text}`,
      );
    // One point per line: a line packing more is a run-on (rule 10).
    for (const l of plain.split("\n"))
      if (sentencesOf(l).length > SENTENCES_PER_HOVER_LINE)
        report(
          file,
          line,
          `${sentencesOf(l).length} sentences on one hover line (limit ${SENTENCES_PER_HOVER_LINE}) — start a new line per point: ${text}`,
        );
  }
  // A control's label written in plain words, unmarked (rule 21). A page
  // manual sets a name in bold through a slot, so a typed one is unmarked too.
  if (kind !== "doc")
    for (const { name, from } of findNames(key, text, kind !== "catalog"))
      report(
        file,
        line,
        `names control “${name}” without marking it — write ${kind === "manual" ? "{slot}" : "“{slot}”"} filled from ${from}: ${text}`,
      );
  // Per-key rule 21 checks. Add the next one here: it runs for every
  // catalog string but a page manual's, which sets a name in bold instead.
  if (kind !== "manual" && kind !== "doc") {
    // A control's name is filled from its own label, never typed (rule 21).
    for (const name of typedQuotes(text))
      report(
        file,
        line,
        `typed control name “${name}” — write “{slot}” and fill it from the control's label key: ${text}`,
      );
    // A name is marked by its style, never by quotes (rule 21).
    for (const run of quotedNames(text))
      report(
        file,
        line,
        `quotes around a name “${run}” — the name style marks it, drop the quotes: ${text}`,
      );
    // A slot the code fills with a control's label, but unquoted (rule 21).
    if (kind === "hover" || kind === "explain")
      for (const { slot, from } of bareSlots(text, slotsOf.get(key), isName))
        report(
          file,
          line,
          `{${slot}} shows the name of control ${from} unmarked — write “{${slot}}”: ${text}`,
        );
  }
}

// ---------------------------------------------------------------------------
// The catalog
// ---------------------------------------------------------------------------

const catalogText = readText(ENGLISH);
const catalogLines = catalogText.split("\n");
const entries = catalogEntries(ENGLISH, catalogText);
// The control labels: every key a component takes as its name (rule 21).
const SRC = join(ROOT, "src");
const sources = globSync("**/*.{ts,tsx}", { cwd: SRC })
  .filter((f) => !f.includes("i18n"))
  .map((f) => readText(join(SRC, f)));
const labelled = labelKeys(
  sources,
  entries.map((e) => e.key),
);
const findNames = namesFinder(
  Object.fromEntries(entries.filter((e) => labelled.has(e.key)).map((e) => [e.key, e.value])),
  notNames,
);
const slotsOf = slotLabels(sources);
const valueOf = new Map(entries.map((e) => [e.key, e.value]));
// A label that starts lowercase is a word the sentence goes on with.
const isName = (key) =>
  labelled.has(key) &&
  /^[A-Z]/.test(valueOf.get(key) ?? "") &&
  !notNames.includes(valueOf.get(key));
const catalogValues = new Set();
const quotedSlotValues = [];
const catalogKeys = [];
for (const { key, value: raw, line } of entries) {
  catalogKeys.push(key);
  catalogValues.add(raw);
  // A doc names the app where the string carries it as a placeholder.
  if (raw.includes("{app}")) catalogValues.add(raw.replaceAll("{app}", APP_NAME));
  // A label that names another control (“{stop}”) is written in a doc with
  // that control's name in the quotes: **When you click “Stop”**.
  if (/“\{\w+\}”/.test(raw) && !/[{}]/.test(raw.replace(/“\{\w+\}”/g, "")))
    quotedSlotValues.push(
      new RegExp(
        `^${raw
          .split(/“\{\w+\}”/)
          .map(esc)
          .join("“[^”]+”")}$`,
      ),
    );
  if (allowedAbove(catalogLines, line)) {
    exceptions++;
    continue;
  }
  if (startsLowercase(raw) && !lowercase.may(key))
    report(
      ENGLISH,
      line,
      `"${key}" starts lowercase but its key does not continue a sentence (rule 6): ${raw}`,
    );
  judge(
    raw,
    ENGLISH,
    line,
    MANUAL_KEY.test(key)
      ? "manual"
      : HOVER_KEY.test(key)
        ? "hover"
        : EXPLAIN_KEY.test(key)
          ? "explain"
          : "catalog",
    key,
  );
}
if (catalogKeys.length === 0)
  problems.push("en-US.ts: no keys found — the catalog cannot be empty.");

// A counted noun without its plural form: "1 pieces" (rule 8).
for (const { key, value, line } of entries) {
  if (key.startsWith("manual.") || allowedAbove(catalogLines, line)) continue;
  for (const phrase of bareCountedPlurals(value))
    report(
      ENGLISH,
      line,
      `"${phrase}" in ${key}: a counted noun takes its plural form, {count|one:piece|other:pieces} (rule 8).`,
    );
}

// One/Many pairs: a counted noun gets one plural key.
const keySet = new Set(catalogKeys);
for (const k of catalogKeys) {
  if (k.endsWith("One") && keySet.has(k.slice(0, -3) + "Many"))
    report(ENGLISH, 0, `"${k}" / "${k.slice(0, -3)}Many": one plural key per counted noun.`);
}

// ---------------------------------------------------------------------------
// The English user docs
// ---------------------------------------------------------------------------

if (existsSync(README)) {
  const doc = readText(README);
  const lines = doc.split("\n");
  let inFence = false;
  // A paragraph is judged as one text so a sentence that wraps lines is
  // still one sentence; the line reported is the paragraph's first.
  let para = [];
  let paraStart = 0;
  const flush = () => {
    if (para.length === 0) return;
    judge(para.join(" "), README, paraStart, "doc");
    para = [];
  };
  lines.forEach((rawLine, i) => {
    const n = i + 1;
    if (/^\s*```/.test(rawLine)) {
      inFence = !inFence;
      flush();
      return;
    }
    if (inFence) return;
    let line = rawLine;
    if (/<!--\s*wording-allow:/.test(line)) {
      exceptions++;
      flush();
      return;
    }
    // A list item is its own paragraph, whether or not a blank line precedes it.
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) flush();
    // A table row is judged cell by cell, without the pipes; a heading on
    // its own; code spans and links' targets are not prose.
    line = line
      .replace(/`[^`]*`/g, " ")
      .replace(/\]\([^)]*\)/g, "]")
      .replace(/^#+\s*/, "")
      .replace(/^\s*[-*]\s+/, "")
      .replace(/^\s*\d+\.\s+/, "");
    if (/^\|\s*-{3,}/.test(line)) return;
    if (/^\|/.test(line)) {
      flush();
      for (const c of cells(line)) judge(c, README, n, "doc");
      return;
    }
    if (line.trim() === "") {
      flush();
      return;
    }
    if (para.length === 0) paraStart = n;
    para.push(line.trim());
  });
  flush();

  // Bold is a name on screen, spelled as the catalog spells it. A bold
  // phrase may wrap onto the next line, so the whole text is searched with
  // its line breaks folded, and the report names the line it starts on.
  const lineOf = (index) => doc.slice(0, index).split("\n").length;
  for (const { name, index } of boldNames(doc)) {
    const line = lineOf(index);
    if (/<!--\s*wording-allow:/.test(lines[line - 1] ?? "")) continue;
    if (name === APP_NAME || catalogValues.has(name)) continue;
    if (quotedSlotValues.some((re) => re.test(name))) continue;
    report(
      README,
      line,
      `bold "${name}" is not a catalog string — bold is only for a control's or page's name.`,
    );
  }
  // The docs ship with the app and name no file of this repository.
  lines.forEach((line, i) => {
    const repo = line.match(
      /\b(src|scripts|docs|crates|src-tauri|tests|shared)\/|\.(tsx?|rs|mjs)\b/,
    );
    if (repo)
      report(README, i + 1, `names a repository file ("${repo[0]}") — the docs ship with the app.`);
  });
}

// ---------------------------------------------------------------------------
// Dead words in source identifiers
// ---------------------------------------------------------------------------

if (deadWords.length > 0) {
  const re = new RegExp(`[A-Za-z_]*(${deadWords.map(escape).join("|")})[A-Za-z_]*`, "i");
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "target" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|rs)$/.test(name)) {
        const text = readText(p);
        text.split("\n").forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*|#)/.test(line)) return; // prose about the past is not an identifier
          if (/wording-allow:/.test(line)) {
            exceptions++;
            return;
          }
          const code = line
            .replace(/\/\/.*$/, "")
            .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
          const m = code.match(re);
          if (m) report(p, i + 1, `dead word "${m[1]}" in an identifier: ${m[0]}`);
        });
      }
    }
  };
  for (const root of SOURCE_ROOTS) if (existsSync(root)) walk(root);
}

// ---------------------------------------------------------------------------

if (problems.length > 0) {
  console.error(`check:wording — ${problems.length} problems (docs/wording.md is the rule file):`);
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}
console.log(
  `check:wording — clean. ${catalogKeys.length} catalog strings, ${banned.length} banned entries, ${exceptions} marked exceptions.`,
);
