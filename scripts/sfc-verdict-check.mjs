#!/usr/bin/env node
// Says whether Rüstmeister and the Sellfile Creator decide an account's gear the
// same way, and where they do not, which part of the chain parted them.
//
// Rüstmeister never asks SFC for a verdict. It keeps the last `.sfc` document SFC
// pushed and judges its OWN stored gear with SFC's decision library
// (`sfc_verdicts`); SFC judges the gear its feed sent it with its own
// pipeline. A safeguard keeps the top pieces of a group across the whole
// pool, so the two can disagree about a piece neither side changed. This
// runs three judges over the same document and the same stored gear:
//
//   app   the library over every stored row: what the Gear page and the
//         Tick dialog show (`sfc_verdicts`);
//   feed  the library over the gear SFC's feed sends (`feed_snapshot`:
//         unclaimed inbox gear left out);
//   sfc   SFC's own app pipeline over that fed gear
//         (SellfileCreator/tests/repro/native-dll-decide-expected.ts).
//
// The stored document is the one SFC PUSHED, with its Note overrides already
// applied (`buildPushedSfcPayload`); the answers only ride along. The sfc
// judge therefore reads it with the overrides switched off — applying them a
// second time moved roll minimums and sold pieces the creator keeps. A
// document saved from the creator is the RAW one, which the library cannot be
// given, so a not-yet-pushed edit is checked by pushing it and running again.
//
// A parting is "keep/sell" when one judge would sell a piece the other keeps
// — the one that matters — and "reason only" when both agree on the fate but
// not on why. "Safeguard" is the same test on both sides: the deciding rule
// is a safeguard's.
//
// app ≠ feed is the gear: Rüstmeister judges a pool SFC never sees, so a piece
// SFC is fed can fare differently. An inbox piece itself is never fed and has
// no feed verdict to part from; it is counted, not listed. feed ≠ sfc is the
// engine: the library and SFC's pipeline disagree on identical input, a
// parity bug for SFC.
//
// Usage:
//   node scripts/sfc-verdict-check.mjs                    # most recent account, disagreements only
//   node scripts/sfc-verdict-check.mjs --ids <id>,<id>    # these pieces, agreeing or not
//   [--account <id>] [--store <path\to\index.db>]
//   [--dll <path\to\sfc_engine.dll>] [--all] [--json] [--no-build]
//
// Needs cargo and the creator's node_modules (`npm ci` in SellfileCreator).
// The first run builds SFC's test tree (a minute or two); `--no-build` reuses
// it. Read-only: it reads `index.db`, never the game, and writes only a temp
// folder, which it names. That folder holds the account's gear; delete it
// when done.

import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_CONSTS, defaultStorePath } from "./bridge-port.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
};
const has = (name) => argv.includes(name);
const fail = (msg) => {
  console.error(msg);
  process.exit(2);
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sfcRoot = join(root, "SellfileCreator");

// ---- the account's inputs, as the app holds them --------------------------

const storePath = flag("--store") ?? defaultStorePath();
if (!storePath || !existsSync(storePath)) fail("no store here — pass --store <path\\to\\index.db>");
const db = new DatabaseSync(storePath, { readOnly: true });
const accountId =
  flag("--account") ??
  db.prepare("SELECT account_id FROM accounts ORDER BY last_sync_ms DESC LIMIT 1").get()
    ?.account_id;
if (!accountId) fail("the store holds no account yet — sync once first");
const family = (name) => {
  const row = db
    .prepare("SELECT json FROM snapshots WHERE account_id = ? AND family = ?")
    .get(accountId, name);
  return row ? JSON.parse(row.json) : null;
};
const artifacts = family(APP_CONSTS.VAULT_FAMILY);
const champions = family(APP_CONSTS.ROSTER_FAMILY) ?? { champions: [] };
const retained = family(APP_CONSTS.SELLFILE_FAMILY);
if (!artifacts) fail(`account ${accountId} has no stored gear — sync once first`);
if (!retained) fail(`account ${accountId} has no sellfile from the creator — push one first`);

const digest = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
const document = retained.document;
// What the sfc judge reads: the same document with its Note overrides off, so
// they are not applied over themselves (the key SFC's own reader takes).
const forSfc = JSON.stringify({ ...JSON.parse(document), NoteRecipeOverridesDisabled: true });

// No `--dll`: the example finds the library the app would load, the app's
// own way (`sfclink::decide::lib_path`).
const dll = flag("--dll");
if (dll && !existsSync(dll)) fail(`no decision library at ${dll}`);

// ---- the three judges ------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), "sfc-verdict-check-"));
const docDir = join(work, "document");
// The one document in the folder SFC's script reads; its answer is keyed by it.
const SFC_FILE = "sellfile.sfc";
mkdirSync(docDir);
writeFileSync(join(docDir, SFC_FILE), forSfc);
writeFileSync(join(work, "input.json"), JSON.stringify({ document, artifacts, champions }));

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
const cargo = process.platform === "win32" ? "cargo.exe" : "cargo";
run(
  cargo,
  [
    "run",
    "-q",
    "-p",
    "sfclink",
    "--example",
    "verdict_check",
    "--",
    join(work, "input.json"),
    work,
    ...(dll ? [dll] : []),
  ],
  root,
);

const sfcScript = join(
  sfcRoot,
  "tmp",
  "tsc",
  "tests",
  "tests",
  "repro",
  "native-dll-decide-expected.js",
);
if (!has("--no-build") || !existsSync(sfcScript)) {
  // SFC's own `sfc-engine:decide-expected` steps, pointed at our files.
  run(
    process.execPath,
    ["node_modules/typescript/bin/tsc", "-p", "tsconfig.tests.json", "--noEmit", "false"],
    sfcRoot,
  );
  run(process.execPath, ["scripts/tooling/patch-esm-specifiers.cjs"], sfcRoot);
}
run(
  process.execPath,
  [
    sfcScript,
    join(work, "artifacts.json"),
    join(work, "champions.json"),
    docDir,
    join(work, "sfc.json"),
  ],
  sfcRoot,
);

const read = (name) => JSON.parse(readFileSync(join(work, name), "utf8"));
const meta = read("meta.json");
const byId = (list, key = "id") => new Map(list.map((v) => [v[key], v]));
const app = byId(read("app.json"));
const feed = byId(read("feed.json"));
const sfc = byId(read("sfc.json").fixtures[SFC_FILE].verdicts, "artifactId");

// ---- the comparison --------------------------------------------------------

/** One verdict as a word: what the piece's card would say. */
const word = (v) =>
  !v
    ? "—"
    : v.safeguarded
      ? "keep (safeguard)"
      : !v.keep
        ? "sell"
        : v.matched
          ? "keep"
          : "keep (no rule)";
const rows = new Map((artifacts.artifacts ?? artifacts).map((r) => [r.id, r]));
const describe = (id) => {
  const r = rows.get(id);
  return r
    ? `slot ${r.kindId}, set ${r.setKindId}, ${r.rankId}★, +${r.level}${r.inbox ? ", inbox" : ""}`
    : "";
};
/** Keep or sell: what the game would be told. */
const fate = (v) => (!v ? null : v.keep ? "keep" : "sell");
/** How two judges part over a piece: "sell" when one would sell what the
 *  other keeps, "label" when both keep or both sell but for a different
 *  reason (which rule decided, whether a safeguard did), null when they agree. */
const parting = (x, y) => (fate(x) !== fate(y) ? "sell" : word(x) !== word(y) ? "label" : null);
const SEVERITY = { sell: "keep/sell", label: "reason only" };
/** Each piece's two partings, judged once. Only a piece SFC is fed has a
 *  feed verdict, so only such a piece can part on either: an inbox piece is
 *  absent from both the feed and SFC's answer. */
const partings = new Map(
  [...app.keys()].map((id) => [
    id,
    feed.has(id)
      ? {
          gear: parting(app.get(id), feed.get(id)),
          engine: parting(feed.get(id), sfc.get(id)),
        }
      : { gear: null, engine: null },
  ]),
);
const why = (id) => {
  const { gear, engine } = partings.get(id) ?? {};
  const out = [];
  if (gear) out.push(`gear, ${SEVERITY[gear]}: Rüstmeister's pool holds inbox gear SFC never sees`);
  if (engine)
    out.push(
      `engine, ${SEVERITY[engine]}: the library and SFC's pipeline disagree on the same input`,
    );
  return out;
};
const sellFirst = (id) => {
  const p = partings.get(id);
  return p && (p.gear === "sell" || p.engine === "sell") ? 0 : 1;
};

const wanted = flag("--ids")?.split(",").map(Number);
const ids = wanted ?? [...app.keys()].filter((id) => why(id).length > 0);
const report = ids
  .map((id) => ({
    id,
    piece: describe(id),
    app: word(app.get(id)),
    rule: app.get(id)?.rule ?? null,
    feed: word(feed.get(id)),
    sfc: word(sfc.get(id)),
    why: why(id),
  }))
  .sort((a, b) => sellFirst(a.id) - sellFirst(b.id));

const count = (side, kind) => [...partings.values()].filter((p) => p[side] === kind).length;
const summary = {
  account: accountId,
  store: storePath,
  library: `${meta.path} (${meta.library})`,
  document: `${retained.file_name} (${digest(document)}), pushed ${new Date(retained.received_ms).toISOString()}`,
  pieces: { stored: meta.stored, fed: meta.fed, inbox: meta.stored - meta.fed },
  disagree: {
    gear: { sell: count("gear", "sell"), label: count("gear", "label") },
    engine: { sell: count("engine", "sell"), label: count("engine", "label") },
  },
  work,
};

if (has("--json")) {
  console.log(JSON.stringify({ summary, pieces: report }, null, 2));
} else {
  console.log(`account   ${summary.account}`);
  console.log(`library   ${summary.library}`);
  console.log(`document  ${summary.document}`);
  console.log(
    `pieces    ${meta.stored} stored, ${meta.fed} fed to SFC, ${summary.pieces.inbox} in the inbox`,
  );
  const { gear, engine } = summary.disagree;
  console.log(`gear      app ≠ feed: ${gear.sell} keep/sell, ${gear.label} reason only`);
  console.log(`engine    feed ≠ sfc: ${engine.sell} keep/sell, ${engine.label} reason only`);
  const shown = has("--all") || wanted ? report : report.slice(0, 50);
  for (const r of shown) {
    console.log(
      `\n${r.id}  ${r.piece}\n  app ${r.app}${r.rule ? ` — ${r.rule}` : ""}\n  feed ${r.feed}\n  sfc ${r.sfc}` +
        (r.why.length ? `\n  ${r.why.join("; ")}` : ""),
    );
  }
  if (shown.length < report.length) console.log(`\n… ${report.length - shown.length} more (--all)`);
  console.log(`\ninputs and verdicts in ${work} — they hold the account's gear; delete when done`);
}
