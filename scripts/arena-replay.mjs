#!/usr/bin/env node
// THE ARENA REPLAY — how well the arena chances hold on a real log
// (src/arenaReplay.ts does the work; this prints it). Battle by battle in
// time order, the CURRENT model learns from the battles before one and gives
// that one its chance; then the chances are scored against what happened,
// beside the chances the app showed at the time.
//
//   npm run arena:replay                       the app's own store, read-only
//   npm run arena:replay -- --file log.json    a saved arena log instead
//   options: --db <index.db>  --account <id>  --fade <days>  --from <days>
//            --warmup <battles> (20)  --refit <battles> (1)
//            --regear <percent>: the power move that tells an enemy's regear
//            --meta <YYYY-MM-DD|none>  --share <percent>: the day the meta
//            changed and the share a battle before it counts
//   --fade, --from, --regear, --meta and --share default to Settings › Arena (the config, else the
//   shipped defaults), so the figures match the chances the app shows.
//
// Measure a model change with it BEFORE it ships: run it, change the model,
// run it again (`--refit 10` fits once per ten battles: a quick look at an
// idea, not the figures to judge it by). Lower log-loss and Brier, higher AUC, and a chance column
// that matches the won column are better. The log is account data: it is
// read in place and never written or copied into the repository.

import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { appModules } from "./app-modules.mjs";
import { APP_CONSTS, configuredArena, defaultStorePath } from "./bridge-port.mjs";

const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : d;
};

/** The stored arena log: one account's, the largest unless `--account`. */
function readLog() {
  const file = opt("file", null);
  if (file) return JSON.parse(readFileSync(file, "utf8"));
  const db = opt("db", defaultStorePath());
  if (!db || !existsSync(db)) {
    console.error(`arena:replay — no store at ${db} (pass --db or --file)`);
    process.exit(1);
  }
  const conn = new DatabaseSync(db, { readOnly: true });
  const account = opt("account", null);
  const rows = conn
    .prepare("SELECT account_id, json FROM snapshots WHERE family = ?")
    .all(APP_CONSTS.ARENA_LOG_FAMILY)
    .filter((r) => account == null || r.account_id === account)
    .sort((a, b) => b.json.length - a.json.length);
  conn.close();
  if (!rows.length) {
    console.error("arena:replay — the store holds no arena log for that account");
    process.exit(1);
  }
  return JSON.parse(rows[0].json);
}

const app = await appModules();
try {
  const { decodeArenaLog } = await app.load("src/arenaLog.ts");
  const { replay } = await app.load("src/arenaReplay.ts");
  const { dayOfDate, metaShareOf } = await app.load("src/arenaPlan.ts");
  const log = decodeArenaLog(readLog());
  const learn = configuredArena();
  const h = {
    fadeDays: Number(opt("fade", learn.fadeDays)),
    fromDays: Number(opt("from", learn.fromDays)),
    regearPct: Number(opt("regear", learn.regearPct)),
  };
  const metaMs = dayOfDate(opt("meta", learn.metaChangedOn));
  if (metaMs != null) {
    h.metaMs = metaMs;
    h.metaShare = metaShareOf(Number(opt("share", learn.metaSharePct)));
  }
  const warmup = Number(opt("warmup", 20));
  const started = Date.now();
  const refit = Number(opt("refit", 1));
  const r = replay(log, h, warmup, refit);

  const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);
  const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : "  —  ");
  const line = (label, s) =>
    s
      ? `  ${label.padEnd(8)} n=${String(s.n).padStart(4)}  won ${pct(s.wonRate)}  chance ${pct(s.meanP)}` +
        `  log-loss ${f3(s.logLoss)} (flat ${f3(s.logLossFlat)})` +
        `  Brier ${f3(s.brier)} (flat ${f3(s.brierFlat)})  AUC ${f3(s.auc)}`
      : `  ${label.padEnd(8)} —`;
  const NAMES = { classic: "Classic", tagTeam: "Tag Team battles", series: "Tag Team series" };

  console.log(
    `arena:replay — ${log.battles.length} battles, ${log.defences.length} defences; ` +
      `fade ${h.fadeDays} d, from ${h.fromDays || "all"} d, warmup ${warmup}` +
      `${h.metaMs != null ? `, meta ${new Date(h.metaMs).toISOString().slice(0, 10)} at ${Math.round(h.metaShare * 100)}%` : ""}` +
      `${refit > 1 ? `, refit every ${refit}` : ""}\n`,
  );
  for (const k of ["classic", "tagTeam", "series"]) {
    if (!r.model[k]) continue;
    console.log(NAMES[k]);
    console.log(line("model", r.model[k]));
    if (r.shown[k]) console.log(line("shown", r.shown[k]));
    console.log(
      "    by chance: " +
        r.model[k].bins.map((b) => `${pct(b.from)}+ ${b.n}→${pct(b.wonRate).trim()}`).join("  "),
    );
    console.log("");
  }
  for (const k of ["classic", "tagTeam"]) {
    const m = r.rematches[k];
    if (m.replayed.n + m.other.n === 0) continue;
    console.log(
      `${NAMES[k]} rematches of a defence beaten before: the winner again ` +
        `${m.replayed.won}/${m.replayed.n} won, another team ${m.other.won}/${m.other.n} won`,
    );
  }
  console.log(`\n(${((Date.now() - started) / 1000).toFixed(1)} s)`);
} finally {
  await app.close();
}
