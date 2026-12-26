#!/usr/bin/env node
// Rewrites an optimizer fixture folder so it names nothing of the account it
// was captured from:
//
//   node scripts/anonymize-optimizer-cases.mjs [crates/optimizer/cases]
//
// Every piece id (gear files' `id`, cases' `pool` / `fixed` refs and recorded
// `piece_ids`) and every `championInstanceId` becomes a small fixture id in
// the SAME ORDER as the real ones, so the recorded expectations still hold;
// the account id and the live piece tally (`pool.owned`) leave the
// provenance. Only those spans of text change — every other byte, including
// serde's `40.0` that a JSON round trip through JS would print as `40`, stays
// as it was. The result is then parsed and compared against the original
// with the mapping applied; any other difference fails the run before a file
// is written.
//
// The mapping (real id → fixture id) is written to `real-ids.local` beside
// the fixtures — git ignores `*.local`, and it must never be committed. It is
// the file `store_run` (crates/optimizer/examples/shared/anon.rs) reads, so a
// later capture on this machine merges into these gear files.
//
// Refuses a folder that already has a `real-ids.local`: its ids are fixture
// ids by then.

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const dir = process.argv[2] ?? "crates/optimizer/cases";
const mapPath = path.join(dir, "real-ids.local");
if (fs.existsSync(mapPath)) {
  console.error(`${mapPath} already exists — this folder was anonymized before`);
  process.exit(1);
}

const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => {
    const file = path.join(dir, f);
    const text = fs.readFileSync(file, "utf8");
    return { file, text, json: JSON.parse(text) };
  });
const gears = files.filter((f) => Array.isArray(f.json.pieces));
const cases = files.filter((f) => !Array.isArray(f.json.pieces));

/** Real ids → 1.. in their own order. */
const dense = (ids) => new Map([...new Set(ids)].sort((a, b) => a - b).map((id, i) => [id, i + 1]));
const pieces = dense(gears.flatMap((g) => g.json.pieces.map((p) => p.id)));
const champions = dense(cases.map((c) => c.json.meta?.championInstanceId).filter(Number.isInteger));

const piece = (id) => {
  const to = pieces.get(Number(id));
  assert(to !== undefined, `piece ${id} is in no gear file`);
  return to;
};
const ref = (r) => {
  const [id, ...tag] = r.split("@");
  return [piece(id), ...tag].join("@");
};

/** Replaces each match of `re` inside every span `span` matches. */
const within = (text, span, re, fn) => text.replace(span, (s) => s.replace(re, fn));

const out = [];
for (const g of gears) {
  let t = g.text.replace(/("id":\s*)(\d+)/g, (_, k, id) => k + piece(id));
  t = t.replace(/"meta":\s*\{[^{}]*\}/, '"meta": {}');
  const want = structuredClone(g.json);
  want.pieces.forEach((p) => (p.id = piece(p.id)));
  want.meta = {};
  out.push({ file: g.file, text: t, want });
}
for (const c of cases) {
  let t = c.text;
  t = within(t, /"(?:pool|fixed)":\s*\[[^\]]*\]/g, /"(\d+(?:@[^"]*)?)"/g, (_, r) => `"${ref(r)}"`);
  t = within(t, /"piece_ids":\s*\[[^\]]*\]/g, /\d+/g, (id) => piece(id));
  t = t.replace(/("championInstanceId":\s*)(\d+)/, (_, k, id) => k + champions.get(Number(id)));
  t = t.replace(/"account":\s*"[^"]*",\s*/, "");
  t = t.replace(/"owned":\s*\d+,\s*/, "");
  const want = structuredClone(c.json);
  want.pool = want.pool.map(ref);
  want.fixed = want.fixed.map(ref);
  for (const b of want.expected ?? []) b.piece_ids = b.piece_ids.map(piece);
  delete want.meta.account;
  if (want.meta.pool) delete want.meta.pool.owned;
  if (Number.isInteger(want.meta.championInstanceId)) {
    want.meta.championInstanceId = champions.get(want.meta.championInstanceId);
  }
  out.push({ file: c.file, text: t, want });
}

// Every file must parse to exactly what the mapping says — nothing else moved.
for (const o of out) assert.deepStrictEqual(JSON.parse(o.text), o.want, o.file);

for (const o of out) fs.writeFileSync(o.file, o.text);
const asObject = (m) => Object.fromEntries([...m].map(([k, v]) => [String(k), v]));
fs.writeFileSync(
  mapPath,
  JSON.stringify({ pieces: asObject(pieces), champions: asObject(champions) }, null, 2),
);
console.log(
  `${gears.length} gear file(s), ${cases.length} case(s): ${pieces.size} piece ids and ` +
    `${champions.size} champion ids renumbered; map in ${mapPath}`,
);
