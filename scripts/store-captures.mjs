#!/usr/bin/env node
// Reads ONE account's stored stat sheets out of `index.db` and says which
// champions the optimizer would score on a sheet that is not hers any more.
//
// The sync captures every champion's sheets from the game's own calculators
// and REUSES them on later syncs while nothing they were computed from has
// moved (`store.rs`, `capture_inputs`). When that reuse goes wrong the
// symptom is subtle: two copies of one champion with the same masteries score
// the same config a factor apart, because one is being scored on the sheet
// she had at level 20 (the two-Tarases report). This is the glance
// that finds it — the row the game reports NOW beside the sheet the store
// holds — without re-deriving the app's own digests: the Rust side is the one
// authority on those, and this only reads what it wrote.
//
// Usage:
//   node scripts/store-captures.mjs                     # summary for the most recent account
//   node scripts/store-captures.mjs --name Taras        # every champion whose name contains it
//   node scripts/store-captures.mjs --champion <id>   # one instance id
//   node scripts/store-captures.mjs --stale             # only champions whose sheet looks off
//   [--account <um-id>] [--store <path\to\index.db>]
//
// Read-only, and safe beside the running app. A read that lands in the middle
// of a sync may see the roster ahead of the sheets — re-run.

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultStorePath } from "./bridge-port.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
};
const has = (name) => argv.includes(name);

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (rel) => JSON.parse(readFileSync(join(root, rel), "utf8"));

// Game vocabulary from the SSOT — never spelled here.
const surface = json("shared/game-surface.json");
const HERO_ID_DIVISOR = surface.battle.skillKit.heroIdDivisor;
const STAT = surface.artifacts.statKinds; // stat id -> engine sheet field
const [HP, ATK, DEF] = [STAT["1"], STAT["2"], STAT["3"]];

// The corpora the expected base sheet is read from: a type's DefaultBaseStats
// (hero-affinities.json; HP's base is ×15) and the one multiplier per
// (level, grade) the game applies to them (hero-stat-scale.json).
const heroes = new Map(
  json("docs/reference/data/hero-affinities.json").heroes.map((h) => [h.id, h]),
);
const scale = json("docs/reference/data/hero-stat-scale.json").scale;
const HP_BASE_FACTOR = surface.staticData.heroType.hpUnit;
// A captured base further off the corpus expectation than this is not a
// sheet for the level and rank the row reports. Ascension potions add a few
// percent on top of the type's stats, so the tolerance is loose on purpose.
const BASE_TOLERANCE = 0.25;

const storePath = flag("--store") ?? defaultStorePath();
if (!storePath) {
  console.error("no app data folder here — pass --store <path\\to\\index.db>");
  process.exit(2);
}
const db = new DatabaseSync(storePath, { readOnly: true });

const accountId =
  flag("--account") ??
  db.prepare("SELECT account_id FROM accounts ORDER BY last_sync_ms DESC LIMIT 1").get()
    ?.account_id;
if (!accountId) {
  console.error("the store holds no account yet — sync once first");
  process.exit(2);
}
const family = (name) => {
  const row = db
    .prepare("SELECT json FROM snapshots WHERE account_id = ? AND family = ?")
    .get(accountId, name);
  return row ? JSON.parse(row.json) : null;
};
const rows = family("champions")?.champions ?? [];
const bonuses = family("bonuses") ?? {};
const sheets = bonuses.heroes ?? {};
const stamps = bonuses.capturedAt ?? {};
const label = db.prepare("SELECT label FROM accounts WHERE account_id = ?").get(accountId)?.label;

const baseId = (typeId) => typeId - (typeId % HERO_ID_DIVISOR);
const nameOf = (typeId) => heroes.get(typeId)?.name ?? heroes.get(baseId(typeId))?.name ?? null;
const complete = (cap) => cap && [cap.base, cap.total, cap.artifacts].every((s) => s != null);
const wornCount = (row) => Object.values(row.artifacts ?? {}).filter((id) => id > 0).length;
const ageOf = (ms) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}min` : `${(s / 3600).toFixed(1)}h`;
};

/** Why this champion's stored sheet cannot be what the row says she is — or
 *  why the next sync/pick will ask the game anyway. Empty = nothing to say. */
function verdicts(row, cap, stamp) {
  const out = [];
  if (!cap) return ["no capture yet"];
  if (!complete(cap)) return [`capture failed: ${cap.error ?? "sheets missing"}`];
  const masteries = (row.masteries ?? []).length;
  if (masteries > 0 && cap.masteries == null) {
    out.push(`row has ${masteries} masteries, sheet was captured with none`);
  }
  const worn = wornCount(row);
  const gearSum = Object.values(cap.artifacts).reduce(
    (a, v) => a + (typeof v === "number" ? v : 0),
    0,
  );
  if (worn > 0 && gearSum === 0) out.push(`row wears ${worn} pieces, artifacts sheet is empty`);
  if (worn === 0 && gearSum !== 0) out.push("row wears nothing, artifacts sheet is not empty");
  const hero = heroes.get(baseId(row.typeId));
  const m = scale[`${row.level}:${row.grade}`];
  if (hero?.stats && m) {
    const expect = {
      [HP]: hero.stats.hp * HP_BASE_FACTOR * m,
      [ATK]: hero.stats.atk * m,
      [DEF]: hero.stats.def * m,
    };
    for (const [field, want] of Object.entries(expect)) {
      const got = cap.base[field];
      if (typeof got !== "number" || want <= 0) continue;
      if (Math.abs(got - want) / want > BASE_TOLERANCE) {
        out.push(
          `base ${field} ${Math.round(got)} is not a level ${row.level} ${row.grade}★ sheet (~${Math.round(want)})`,
        );
      }
    }
  }
  if (!stamp) out.push("unstamped — the next pick asks the game");
  else if (stamp.row == null || stamp.worn == null) {
    out.push("stamp names no inputs (older build) — the next sync re-captures her");
  }
  return out;
}

// ---- selection ------------------------------------------------------------
const wantId = flag("--champion") ? Number(flag("--champion")) : null;
const wantName = flag("--name")?.toLowerCase() ?? null;
const onlyStale = has("--stale");

const picked = rows
  .map((row) => {
    const key = String(row.id);
    return { row, cap: sheets[key], stamp: stamps[key], name: nameOf(row.typeId) };
  })
  .filter(
    ({ row, name }) =>
      (wantId == null || row.id === wantId) &&
      (wantName == null || (name ?? "").toLowerCase().includes(wantName)),
  )
  .map((c) => ({ ...c, verdicts: verdicts(c.row, c.cap, c.stamp) }))
  .filter((c) => !onlyStale || c.verdicts.length > 0);

// ---- summary --------------------------------------------------------------
const all = rows.map((row) => ({
  row,
  cap: sheets[String(row.id)],
  stamp: stamps[String(row.id)],
}));
const count = (pred) => all.filter(pred).length;
console.log(
  `account ${accountId}${label ? ` (${label})` : ""} — ${rows.length} champions, ${Object.keys(sheets).length} captured`,
);
console.log(
  `  complete ${count((c) => complete(c.cap))} · failed ${count((c) => c.cap && !complete(c.cap))} · never ${count((c) => !c.cap)}` +
    ` · stamped with inputs ${count((c) => c.stamp?.row != null && c.stamp?.worn != null)}` +
    ` · stamped without ${count((c) => c.stamp && (c.stamp.row == null || c.stamp.worn == null))}` +
    ` · unstamped ${count((c) => complete(c.cap) && !c.stamp)}`,
);
const ages = all.map((c) => c.stamp?.atMs).filter((v) => typeof v === "number");
if (ages.length)
  console.log(`  captures dated ${ageOf(Math.min(...ages))} … ${ageOf(Math.max(...ages))} ago`);
const off = all.filter((c) =>
  verdicts(c.row, c.cap, c.stamp).some(
    (v) => !v.startsWith("stamp names") && !v.startsWith("unstamped"),
  ),
);
console.log(`  sheets that do not match their row: ${off.length}`);

// ---- detail ---------------------------------------------------------------
if (wantId != null || wantName != null || onlyStale) {
  if (picked.length === 0) console.log("\nnothing matched");
  for (const { row, cap, stamp, name, verdicts: v } of picked) {
    const relic = row.relic ? `relic ${row.relic.typeId} L${row.relic.level}` : "no relic";
    console.log(
      `\n#${row.id} ${name ?? `type ${row.typeId}`} — level ${row.level}, ${row.grade}★, type ${row.typeId}, blessing ${row.doubleAscend?.blessingId ?? 0} (grade ${row.doubleAscend?.grade ?? 0}), ${(row.masteries ?? []).length} masteries, ${wornCount(row)} pieces worn, ${relic}`,
    );
    if (cap && complete(cap)) {
      const b = cap.base;
      console.log(
        `  sheet: base ${ATK} ${Math.round(b[ATK])} · ${DEF} ${Math.round(b[DEF])} · ${HP} ${Math.round(b[HP])} · masteries sheet ${cap.masteries ? "yes" : "no"} (${(cap.masteryIds ?? []).length} ids)${cap.alt ? " · alt form captured" : ""}`,
      );
    }
    console.log(
      stamp
        ? `  stamp: ${ageOf(stamp.atMs)} ago, inputs ${stamp.row != null && stamp.worn != null ? "named" : "NOT named"}`
        : "  stamp: none",
    );
    for (const line of v) console.log(`  ! ${line}`);
    if (v.length === 0) console.log("  ok — the sheet matches the row");
  }
}
