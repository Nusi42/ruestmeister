#!/usr/bin/env node
// Counts what a shadow's put-back copies, as a fight grows: while a BEST copy
// runs (`battle.copyFight` with `best: true`), every point it keeps
// (`battle_shadow::keep_point_as`, held as rm-snap-{state,stats,record}<tag>)
// is walked by `/graph-clone` in census mode — nothing copied, nothing held —
// and one JSON line per new record length is written: the record's commands
// and, for each of the three copies, its objects and their classes.
//
//   node scripts/shadow-census.mjs <out.jsonl> [--every 700] [--port N]
//                                  [--share-turn-statistics]
//
// --share-turn-statistics walks as `battle.copyFight`'s
// `shareTurnStatistics: true` copies: the statistics' per-hit records shared.
//
// Read-only: a census only walks the bridge's own copies. It runs until
// stopped (Ctrl+C); start it before the copy. Copy prefixes come from
// shared/game-surface.json (battle.shadow.snapshot).

import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeFetch, bridgeGet, bridgePort } from "./bridge-port.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const S = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const snap = S.battle.shadow.snapshot;
const PARTS = ["state", "stats", "record"];
const out = process.argv[2];
if (!out || out.startsWith("--")) {
  console.log(
    "usage: node scripts/shadow-census.mjs <out.jsonl> [--every ms] [--port N] [--share-turn-statistics]",
  );
  process.exit(1);
}
const every = Number(arg("every", "700"));
const shareTurnStats = process.argv.includes("--share-turn-statistics");
const sleep = () =>
  new Promise((r) => {
    setTimeout(r, every);
  });
const op = (route, q) =>
  `${route}?${Object.entries(q)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&")}`;
const census = (from) =>
  op("/graph-clone", {
    from,
    census: "1",
    copy: snap.copy.join(","),
    // What the app shares (battle_shadow::graph_clone).
    share: [...snap.share, ...(shareTurnStats ? [snap.turnStatistics] : [])].join(","),
  });

let last = -1;
for (;;) {
  const held = ((await bridgeGet("/held").catch(() => ({}))).held ?? []).map((h) => h.name);
  const record = held.filter((n) => n.startsWith("rm-snap-record")).at(-1);
  if (!record) {
    await sleep();
    continue;
  }
  const tag = record.slice("rm-snap-record".length);
  const body = [
    op("/context-inspect", { dialog: `@held:${record}`, path: S.battle.record.commandsField }),
    ...PARTS.map((p) => census(`rm-snap-${p}${tag}`)),
  ].join("\n");
  const res = await bridgeFetch(`http://localhost:${bridgePort()}/batch`, {
    method: "POST",
    headers: { "content-type": "text/plain; charset=utf-8" },
    body,
  })
    .then((r) => r.json())
    .then((r) => r.results ?? [])
    .catch(() => []);
  const commands = (res[0]?.fields ?? []).find((f) => f.name === "_size")?.i32;
  // A point dropped between the two requests answers an error: skipped.
  if (commands != null && commands !== last && PARTS.every((_, i) => res[i + 1]?.ok)) {
    const row = { commands };
    PARTS.forEach((p, i) => (row[p] = { objects: res[i + 1].objects, copied: res[i + 1].copied }));
    appendFileSync(out, `${JSON.stringify(row)}\n`);
    console.log(commands, PARTS.map((p) => `${p} ${row[p].objects}`).join(", "));
    last = commands;
  }
  await sleep();
}
