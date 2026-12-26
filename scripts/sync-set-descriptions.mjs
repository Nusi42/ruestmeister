// Materializes SFC's curated gear-set descriptions (full bonus text incl.
// procs; per-piece texts for scaling sets) as src/assets/setDescriptions.json
// keyed by setKindId. A FALLBACK only: the app shows the game's own texts
// from docs/reference/data/artifact-sets.json (scripts/dump-meta.mjs) and
// reads these for a set the corpus has no text for (`setDescription`).
//
// Source of truth is the SellfileCreator checkout — its
// src/lib/setDescriptions.ts (display-name keyed) joined against the
// generated ARTIFACT_SET_IDS (enum-key = display name without spaces). We
// copy, we never re-type set texts here. Re-run after an SFC update:
//
//   node scripts/sync-set-descriptions.mjs [path-to-sfc-checkout]

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sfcCheckout } from "./sfc-checkout.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sfc = sfcCheckout(process.argv[2]) ?? "<no checkout found>";
const descFile = join(sfc, "src", "lib", "setDescriptions.ts");
const constantsFile = join(sfc, "src", "lib", "generated", "domainConstants.ts");
const outFile = join(root, "src", "assets", "setDescriptions.json");

if (!existsSync(descFile) || !existsSync(constantsFile)) {
  console.error(`sync-set-descriptions: SFC checkout not found at ${sfc}`);
  process.exit(1);
}

// name→id from SFC's generated enum (same join the icon sync uses).
const constants = readFileSync(constantsFile, "utf8");
const idsMatch = constants.match(/ARTIFACT_SET_IDS\s*=\s*\{([^}]*)\}/);
if (!idsMatch) {
  console.error("sync-set-descriptions: ARTIFACT_SET_IDS not found");
  process.exit(1);
}
const idByKey = new Map();
for (const entry of idsMatch[1].split(",")) {
  const m = entry.match(/\s*(\w+)\s*:\s*(\d+)/);
  if (m) idByKey.set(m[1].toLowerCase(), Number(m[2]));
}

// Extract the artifactSetDescriptions object literal with a balanced-brace
// scan (its strings contain braces: "{buff:Shield}"), then evaluate it —
// the literal is plain data, and this runs only at sync time on our own
// checkout.
const source = readFileSync(descFile, "utf8");
const anchor = source.indexOf("artifactSetDescriptions");
const start = source.indexOf("{", anchor);
if (anchor < 0 || start < 0) {
  console.error("sync-set-descriptions: artifactSetDescriptions not found");
  process.exit(1);
}
let depth = 0;
let end = -1;
let inString = null;
for (let i = start; i < source.length; i++) {
  const c = source[i];
  if (inString) {
    if (c === "\\") i++;
    else if (c === inString) inString = null;
    continue;
  }
  if (c === '"' || c === "'" || c === "`") inString = c;
  else if (c === "{") depth++;
  else if (c === "}" && --depth === 0) {
    end = i;
    break;
  }
}
if (end < 0) {
  console.error("sync-set-descriptions: unbalanced object literal");
  process.exit(1);
}
const table = new Function(`return ${source.slice(start, end + 1)}`)();

const out = {};
const unmatched = [];
for (const [name, desc] of Object.entries(table)) {
  const id = idByKey.get(name.replaceAll(" ", "").toLowerCase());
  if (id == null) {
    unmatched.push(name);
    continue;
  }
  out[id] = {
    text: desc.text ?? "",
    ...(desc.byPieces ? { byPieces: desc.byPieces } : {}),
  };
}
const covered = Object.keys(out).length;
const idsWithout = [...idByKey.values()].filter((id) => !(id in out));

writeFileSync(outFile, JSON.stringify(out, null, 2) + "\n");
console.log(`sync-set-descriptions: ${covered} sets → src/assets/setDescriptions.json`);
if (unmatched.length) console.warn(`  names without an id: ${unmatched.join(", ")}`);
if (idsWithout.length) console.warn(`  ids without a description: ${idsWithout.join(", ")}`);
