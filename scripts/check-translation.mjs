#!/usr/bin/env node
// Every translated catalog string against its English one (docs/wording.md,
// "Translations"): placeholders, control marks, lines, banned words,
// abbreviations and limits fail, and so does a “…” mark lost, added,
// unbalanced, written „…“, or holding the English label where English quotes
// one; a missing glossary word, a lost symbol, a
// long string or a value left in English warn. The language's rules are
// the rule file's tables with its code; scripts/lib/translation-checks.mjs
// applies them. A translated user guide (userDocs/README.<lang>.md) has its
// bold held to that catalog, as check:wording holds the English one, and
// bolds every control the English guide bolds, section by section.
//
//   node scripts/check-translation.mjs              every language; fails on an error
//   node scripts/check-translation.mjs --warnings   print the warnings too
//   node scripts/check-translation.mjs --mid        each …Mid fragment beside the lines that splice it
//
// Runs as part of `npm run check:i18n`.

import { existsSync, globSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { catalogEntries } from "./lib/catalog.mjs";
import {
  checkString,
  guideBoldDiff,
  labelNames,
  languageRules,
} from "./lib/translation-checks.mjs";
import { allowedAbove, APP_NAME, boldNames, keyClasses } from "./lib/wording-keys.mjs";

const ROOT = join(import.meta.dirname, "..");
const CATALOGS = join(ROOT, "src", "i18n", "catalogs");
const markdown = readFileSync(join(ROOT, "docs", "wording.md"), "utf8");
const english = new Map(catalogEntries(join(CATALOGS, "en-US.ts")).map((e) => [e.key, e.value]));
const { hover } = keyClasses(markdown);

if (process.argv.includes("--mid")) {
  // A fragment is translated with the string that receives it: print the
  // source lines that use each …Mid key, with the keys used around them.
  const sources = globSync("src/**/*.{ts,tsx}", { cwd: ROOT })
    .filter((f) => !f.includes("i18n"))
    .map((f) => [f.replaceAll("\\", "/"), readFileSync(join(ROOT, f), "utf8").split("\n")]);
  for (const [key, value] of english) {
    if (!/Mid$/.test(key)) continue;
    console.log(`\n${key}  "${value}"`);
    for (const [file, lines] of sources)
      lines.forEach((line, i) => {
        if (!line.includes(`"${key}"`)) return;
        const near = lines.slice(Math.max(0, i - 3), i + 4).join(" ");
        const others = [...near.matchAll(/t\(\s*"([\w.]+)"/g)]
          .map((m) => m[1])
          .filter((k) => k !== key);
        const receivers = [...new Set(others)].map((k) => `${k} "${english.get(k) ?? "?"}"`);
        console.log(
          `  ${file}:${i + 1}  ${receivers.join(" · ") || "(receiver not on the next lines)"}`,
        );
      });
  }
  process.exit(0);
}

const enGuide = readFileSync(join(ROOT, "userDocs", "README.md"), "utf8");
let errors = 0;
let warnings = 0;
const showWarnings = process.argv.includes("--warnings");
for (const name of readdirSync(CATALOGS).filter((f) => f.endsWith(".ts") && f !== "en-US.ts")) {
  const lang = name.replace(/\.ts$/, "");
  const rules = languageRules(markdown, lang);
  const file = join(CATALOGS, name);
  const lines = readFileSync(file, "utf8").split("\n");
  const entries = catalogEntries(file);
  const translated = new Map(entries.map((e) => [e.key, e.value]));
  const names = labelNames(english, translated);
  for (const { key, value, line } of entries) {
    if (!english.has(key) || allowedAbove(lines, line)) continue; // parity is check-i18n's
    const r = checkString({ key, en: english.get(key), tr: value, lang, rules, hover, names });
    for (const e of r.errors) console.error(`${name}:${line} ${key}: ${e}`);
    if (showWarnings) for (const w of r.warnings) console.log(`warn ${name}:${line} ${key}: ${w}`);
    errors += r.errors.length;
    warnings += r.warnings.length;
  }
  // Rule 3 in the translated guide: bold is a control's name, spelled as
  // that language's catalog (English where it has none yet) spells it.
  const values = new Set([...english.values(), ...entries.map((e) => e.value)]);
  for (const guide of [`README.${lang}.md`, `README.${lang.split("-")[0]}.md`]) {
    const path = join(ROOT, "userDocs", guide);
    if (!existsSync(path)) continue;
    for (const { name } of boldNames(readFileSync(path, "utf8"))) {
      if (name === APP_NAME || values.has(name)) continue;
      console.error(`userDocs/${guide}: bold "${name}" is not a catalog string`);
      errors++;
    }
    // …and it bolds every name the English guide bolds, in the same section.
    for (const d of guideBoldDiff(enGuide, readFileSync(path, "utf8"), english, translated)) {
      console.error(`userDocs/${guide}: ${d}`);
      errors++;
    }
  }
  console.log(
    `check:translation ${lang} — ${entries.length}/${english.size} keys, ${errors} errors, ${warnings} warnings` +
      (warnings && !showWarnings ? " (--warnings lists them)" : ""),
  );
}
if (errors > 0) process.exit(1);
