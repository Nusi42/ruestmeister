#!/usr/bin/env node
// A comment or a doc never says WHEN something was asked, decided, built or
// measured: git history knows (CLAUDE.md, "Other"). Fails on a calendar date
// in a comment, a markdown file or a JSON annotation. A day the code itself
// holds as a value ("meta_changed_on", a season's start, a fixture) may be
// named beside it: any date that stands in a string literal passes. It also
// fails on a tag in parentheses that names the user as the one who asked for
// or reported a line (TAG below): the reason stays, the tag goes.
//
//   node scripts/check-dates.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TAG = /\(user (?:ask|report)\b/i;
const DAY = /\b20\d\d-(?:0[1-9]|1[0-2])(?:-\d\d)?(?!\d)/g;
/** Release notes are dated by design; the rest is generated or not ours. */
const SKIP = [
  "userDocs/HISTORY.md",
  "package-lock.json",
  "Cargo.lock",
  "SellfileCreator",
  "plaCast",
  "src-tauri/resources",
];

/** Each line's prose: all of a doc, a JSON annotation, a comment in code. */
export function proseOf(file, line) {
  if (file.endsWith(".md")) return line;
  if (file.endsWith(".json")) return /^\s*"_(?!_)[^"]*"\s*:/.test(line) ? line : "";
  const m = /^\s*(?:\*|#|<!--).*$|(?:^|\s)(?:\/\/|\/\*).*$/.exec(line);
  return m ? m[0] : "";
}

/** The findings as `file:line: date`, over `[file, text]` pairs. */
export function datedProse(files) {
  const values = new Set();
  const found = [];
  for (const [file, text] of files)
    text.split("\n").forEach((line, i) => {
      const prose = proseOf(file, line);
      const code = prose ? line.slice(0, line.length - prose.length) : line;
      if (!file.endsWith(".md"))
        for (const s of code.match(/(["'`]).*?\1/g) ?? [])
          for (const d of s.match(DAY) ?? []) values.add(d);
      for (const d of prose.match(DAY) ?? []) found.push({ at: `${file}:${i + 1}`, d });
      if (TAG.test(prose)) found.push({ at: `${file}:${i + 1}`, d: prose.match(TAG)[0] });
    });
  return found.filter((f) => !values.has(f.d)).map((f) => `${f.at}: ${f.d}`);
}

if (process.argv[1]?.endsWith("check-dates.mjs")) {
  const list = execFileSync(
    "git",
    [
      "grep",
      "-lIE",
      "20[0-9]{2}-(0[1-9]|1[0-2])|\\(user (ask|report)",
      "--",
      ...SKIP.map((p) => `:!${p}`),
    ],
    { encoding: "utf8" },
  );
  const files = list.split("\n").filter(Boolean);
  const found = datedProse(files.map((f) => [f, readFileSync(f, "utf8")]));
  if (found.length) {
    console.error(
      `check:dates: ${found.length} dates or asker tags in comments or docs. Drop them, keep the reason:`,
    );
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log("check:dates: clean");
}
