#!/usr/bin/env node
// A VALUE IS KEPT BY ITS OWNER, decided in ONE file. `src/storage.ts` is
// the only code allowed to reach a store: `loadStored` / `saveStored` take
// the value's owner — `{ account: id }`, "machine" or "window" — and route
// it (an account's value to that account's store, the others to the
// webview's localStorage). This guard fails on any other use of
// localStorage, sessionStorage, IndexedDB or the store's family calls
// (`api.storeLoadFamily`, `…SaveFamily`, `…PatchFamily`), so a new value
// cannot skip saying whose it is.
//
//   node scripts/check-storage.mjs     exit 1 on any use outside storage.ts

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ALLOWED = "src/storage.ts";
const USE = /\b(localStorage|sessionStorage|indexedDB)\b|\.\s*store(Load|Save|Patch)Family\s*\(/;

/** The text with its comments blanked (lines kept), so prose about storage
 *  is not a use. */
const code = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/.*$/gm, "");

const files = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
  }
};
walk(join(ROOT, "src"));

const hits = [];
for (const f of files) {
  const rel = relative(ROOT, f).replaceAll("\\", "/");
  if (rel === ALLOWED) continue;
  const text = readFileSync(f, "utf8");
  const lines = text.split("\n");
  code(text)
    .split("\n")
    .forEach((line, i) => {
      if (USE.test(line)) hits.push(`${rel}:${i + 1}: ${lines[i].trim()}`);
    });
}

if (hits.length) {
  console.error(
    `check:storage — ${hits.length} direct storage use(s). Keep the value through ` +
      `loadStored/saveStored in ${ALLOWED}, which takes the value's owner ` +
      `({ account: id }, "machine" or "window"):`,
  );
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log(`check:storage — clean. ${files.length} files, storage only in ${ALLOWED}.`);
