#!/usr/bin/env node
// Merges ONE account's rows out of a donor `index.db` into another one — the
// way a tester's account gets onto a developer machine.
//
// The account store is per-account by construction: every table except
// `stage_tuning` (global) carries an `account_id`, so a second account is
// additional rows, never a migration. That is what makes this safe to do by
// hand: copy the rows whose `account_id` matches, leave every other row alone,
// and the app shows a new entry in its account picker with the Optimizer
// working offline against it.
//
// What a tester sends is `%APPDATA%\ruestmeister` zipped (see docs/testing.md).
// A copy taken while their app was open keeps recent writes in `index.db-wal`,
// so the donor is checkpointed on open — unzip the whole folder, not just the
// .db, or that data is missing before this script ever runs.
//
// Usage:
//   node scripts/merge-account.mjs --list <donor.db>
//   node scripts/merge-account.mjs <donor.db> <accountId> [--into <target.db>] [--apply]
//
// Dry run unless `--apply`: it prints what it would copy and writes nothing.
// `--into` defaults to this machine's store (the app's own `index.db`).
// Applying backs the target up first (`index.db.bak-<epoch>`).
//
// CLOSE THE APP FIRST. It holds the store open, and a merge underneath a
// running app is how you get a half-written row and a confused UI.
//
// Their data is THEIR data: keep the donor out of the repo, and delete it when
// the debugging is done.

import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync } from "node:fs";
import { defaultStorePath } from "./bridge-port.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
};
const has = (name) => argv.includes(name);

/** Tables carrying per-account rows; `stage_tuning` is global and never copied. */
function accountTables(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name)
    .filter((t) =>
      db
        .prepare(`PRAGMA table_info(${t})`)
        .all()
        .some((c) => c.name === "account_id"),
    );
}

/** Opens a donor read-only-ish and folds its WAL in, so a live copy reads whole. */
function openDonor(path) {
  if (!existsSync(path)) fail(`no donor database at ${path}`);
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch {
    // Already checkpointed, or the -wal was not shipped alongside. Either way
    // there is nothing to fold; what is in the .db is what we can merge.
  }
  return db;
}

function fail(message) {
  console.error(`merge-account: ${message}`);
  process.exit(1);
}

// --list: what accounts does this donor hold?
if (has("--list")) {
  const donorPath = flag("--list") ?? argv.find((a) => !a.startsWith("--"));
  if (!donorPath) fail("usage: node scripts/merge-account.mjs --list <donor.db>");
  const donor = openDonor(donorPath);
  const rows = donor.prepare("SELECT account_id, label, last_sync_ms FROM accounts").all();
  if (!rows.length) console.log("(no accounts)");
  for (const r of rows) {
    const when = r.last_sync_ms ? new Date(r.last_sync_ms).toISOString() : "never synced";
    const counts = accountTables(donor)
      .map((t) => {
        const n = donor
          .prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE account_id = ?`)
          .get(r.account_id).n;
        return n ? `${t}=${n}` : null;
      })
      .filter(Boolean)
      .join(" ");
    console.log(`${r.account_id}  ${r.label ?? "(unlabelled)"}  last sync ${when}\n   ${counts}`);
  }
  donor.close();
  process.exit(0);
}

const positional = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--into");
const [donorPath, accountId] = positional;
const targetPath = flag("--into") ?? defaultStorePath();
const apply = has("--apply");

if (!donorPath || !accountId) {
  fail(
    "usage: node scripts/merge-account.mjs <donor.db> <accountId> [--into <target.db>] [--apply]\n" +
      "       node scripts/merge-account.mjs --list <donor.db>",
  );
}
if (!targetPath) fail("no app data folder on this platform — pass --into <target.db>");
if (!existsSync(targetPath))
  fail(`no target database at ${targetPath} — run the app once to create it`);

const donor = openDonor(donorPath);
const target = new DatabaseSync(targetPath);

if (!donor.prepare("SELECT 1 FROM accounts WHERE account_id = ?").get(accountId)) {
  fail(`donor has no account '${accountId}' — run with --list to see what it holds`);
}

const targetTables = new Set(
  target
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name),
);

console.log(`donor : ${donorPath}`);
console.log(`target: ${targetPath}`);
console.log(`account: ${accountId}\n`);

if (apply) {
  const backup = `${targetPath}.bak-${Date.now()}`;
  copyFileSync(targetPath, backup);
  console.log(`backup: ${backup}\n`);
}

let totalRows = 0;
const skipped = [];

for (const table of accountTables(donor)) {
  // A donor built from a different revision may carry a table (or a column)
  // this machine does not know. Report and skip rather than invent a shape.
  if (!targetTables.has(table)) {
    skipped.push(`${table} (not in target schema)`);
    continue;
  }
  const donorCols = donor
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((c) => c.name);
  const targetCols = new Set(
    target
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map((c) => c.name),
  );
  const shared = donorCols.filter((c) => targetCols.has(c));
  const dropped = donorCols.filter((c) => !targetCols.has(c));

  const rows = donor
    .prepare(`SELECT ${shared.join(",")} FROM ${table} WHERE account_id = ?`)
    .all(accountId);
  if (!rows.length) continue;

  const existing = target
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ?`)
    .get(accountId).n;
  console.log(
    `${table}: ${rows.length} row(s)` +
      (existing ? `  [target already has ${existing} for this account — replacing]` : "") +
      (dropped.length ? `  [donor-only columns dropped: ${dropped.join(", ")}]` : ""),
  );
  totalRows += rows.length;

  if (apply) {
    const insert = target.prepare(
      `INSERT OR REPLACE INTO ${table} (${shared.join(",")}) ` +
        `VALUES (${shared.map(() => "?").join(",")})`,
    );
    for (const row of rows) insert.run(...shared.map((c) => row[c]));
  }
}

if (skipped.length) console.log(`\nskipped: ${skipped.join("; ")}`);
console.log(`\n${apply ? "merged" : "would merge"} ${totalRows} row(s) for account ${accountId}`);
if (!apply) console.log("dry run — re-run with --apply to write (the app must be closed)");

donor.close();
target.close();
