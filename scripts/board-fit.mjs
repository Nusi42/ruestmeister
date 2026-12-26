#!/usr/bin/env node
// FITS THE BOARD MODEL'S SHIPPED DEFAULTS (`src/boardModelDefaults.json`)
// from an archive of fights, with the app's own fit (`src/boardModel.ts`),
// pulled toward the weights in `--toward` (a JSON file by feature), else
// toward zero.
//
//   node scripts/board-fit.mjs <archive folder> [--toward <file>] [--write]
//
// The archive needs its `board-features.json` (the app writes it the first
// time the model asks; `src-tauri/src/boardfeatures.rs` says how to fill it
// without the app). Prints the weights and how well a fit on the older
// fights ranks the newest fifth it never saw; `--write` stores the weights.
// Reads the archive only: no fight, id or count leaves it, only the weights.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appModules, ROOT } from "./app-modules.mjs";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/board-fit.mjs <archive folder> [--toward <file>] [--write]");
  process.exit(1);
}
const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")).fights;
const boards = JSON.parse(readFileSync(join(dir, "board-features.json"), "utf8")).fights;
const obs = index
  .filter((f) => typeof f.victory === "boolean" && boards[f.key])
  .map((f) => ({
    key: f.key,
    stageId: f.stageId,
    startedMs: f.startedMs,
    victory: f.victory,
    boards: boards[f.key],
  }))
  .sort((a, b) => a.startedMs - b.startedMs);

const lineups = JSON.parse(
  readFileSync(join(ROOT, "docs/reference/data/stage-lineups.json"), "utf8"),
).lineups;

const app = await appModules();
try {
  const m = await app.load("src/boardModel.ts");
  const { LEARN_ALL } = await app.load("src/logistic.ts");
  const wavesOf = (id) => m.stageWaves(lineups, id);
  const toward = process.argv.includes("--toward")
    ? JSON.parse(readFileSync(process.argv[process.argv.indexOf("--toward") + 1], "utf8"))
    : {};
  const centre = Object.fromEntries(m.boardKinds().map((k) => [k.key, m.weightsOf(toward)]));
  const fit = (fights) => m.fitBoardModel(fights, LEARN_ALL, { centre, wavesOf });
  // How well the weights rank fights they never saw: the newest fifth.
  const cut = Math.floor(obs.length * 0.8);
  const older = fit(obs.slice(0, cut));
  const all = fit(obs);
  const out = {};
  for (const { key: kind, features } of m.boardKinds()) {
    const scored = obs
      .slice(cut)
      .filter((o) => m.kindOf(o.stageId) === kind)
      .flatMap((o) =>
        o.boards.map((b) => [m.boardValue(older[kind], b, wavesOf(o.stageId)), o.victory ? 1 : 0]),
      )
      .sort((a, b) => a[0] - b[0]);
    let pos = 0;
    let rank = 0;
    scored.forEach(([, y], i) => {
      if (y) {
        pos++;
        rank += i + 1;
      }
    });
    const auc = (rank - (pos * (pos + 1)) / 2) / (pos * (scored.length - pos));
    console.log(
      `${kind}: ${all[kind].fights} fights; newest fifth, ranked by a fit on the rest: AUC ${auc.toFixed(3)}`,
    );
    const k = all[kind];
    out[kind] = Object.fromEntries(features.map((f) => [f, Number(k.w[f].toFixed(3))]));
    for (const f of features)
      console.log(
        `  ${f.padEnd(14)} ${out[kind][f].toFixed(3).padStart(7)}   × spread ${(k.w[f] * k.spread[f]).toFixed(2)}`,
      );
  }
  if (process.argv.includes("--write")) {
    writeFileSync(join(ROOT, "src/boardModelDefaults.json"), JSON.stringify(out, null, 2) + "\n");
    console.log("written: src/boardModelDefaults.json");
  }
} finally {
  await app.close();
}
