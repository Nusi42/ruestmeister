#!/usr/bin/env node
// Fingerprint guard: every piece field the artifact ROW writes must also be in
// the FINGERPRINT, or listed below as one a piece never changes.
//
// The quick sync (/artifact-index) re-reads only pieces whose fingerprint
// moved. A field the row emits but the fingerprint skips is a change the
// quick sync never sees: the stored row stays stale until the Sync button's
// full read. Both live in gamebridge/src/ArtifactReader.cs; this compares the
// `*Field` constants and piece readers each side uses.
//
// Run: node scripts/check-fingerprint.mjs   (also `npm run check:fingerprint`)

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const FILE = "gamebridge/src/ArtifactReader.cs";

/** Row fields a player action never changes on an existing piece. */
const NEVER_CHANGES = {
  IdField: "the piece's identity",
  SlotKindField: "a piece keeps its slot",
  RankField: "rank is fixed when the piece drops",
  RarityField: "rarity is fixed when the piece drops",
  SetKindField: "a piece keeps its set",
  RequiredFractionField: "a faction lock is fixed when the piece drops",
};

/** Readers that look into the piece without a `*Field` the caller can see. */
const READERS = ["LockedOf", "BonusValue"];

const ROW = ["AppendArtifact", "AppendBonus"];
const PRINT = ["Fingerprint"];

const src = readFileSync(join(ROOT, FILE), "utf8");

/** The body of `name(...)`, braces matched past strings, chars and comments. */
function body(name) {
  const at = src.search(new RegExp(`static [\\w<>,. ]+ ${name}\\(`));
  if (at < 0) fail(`method ${name} not found in ${FILE}`);
  let i = src.indexOf("{", at);
  const start = i;
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") i = src.indexOf("\n", i);
    else if (c === '"' || c === "'") {
      for (i++; src[i] !== c; i++) if (src[i] === "\\") i++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  fail(`unbalanced braces in ${name}`);
}

function uses(names) {
  const text = names.map(body).join("\n");
  const found = new Set(text.match(/\b\w+Field\b/g));
  for (const r of READERS) if (new RegExp(`\\b${r}\\(`).test(text)) found.add(r);
  return found;
}

function fail(msg) {
  console.error(`check-fingerprint: ${msg}`);
  process.exit(1);
}

const row = uses(ROW);
const print = uses(PRINT);
const missing = [...row].filter((f) => !print.has(f) && !(f in NEVER_CHANGES));
const stale = Object.keys(NEVER_CHANGES).filter((f) => !row.has(f));

if (missing.length || stale.length) {
  for (const f of missing) console.error(`  ${f}: the row writes it, Fingerprint does not hash it`);
  for (const f of stale)
    console.error(`  ${f}: listed as never changing, but the row no longer writes it`);
  fail(
    `${FILE}: hash each field in Fingerprint, or add it to NEVER_CHANGES ` +
      `in scripts/check-fingerprint.mjs with the reason a piece never changes it.`,
  );
}
console.log(`check-fingerprint: ok (${row.size} row fields, ${print.size} hashed)`);
