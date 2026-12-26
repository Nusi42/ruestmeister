#!/usr/bin/env node
// The engine's OWN results for every command it applied in the running fight
// — the hook behind the move list (gamebridge BattleEvents; SSOT
// battle.events). READ-ONLY apart from installing the hook once per game run.
//
//   node scripts/battle-events.mjs [--from SEQ] [--json] [--port N]
//
// Prints one block per applied command: who cast what on whom, then each
// engine phase with its action results — target, payload (damage, heal,
// applied effect…) and the effect/producer/skill the engine credits it to.
// `--json` writes the same as one JSON document for a closer look.
//
// The decoding lives in battle-results.mjs (shared with battle-shadow.mjs).
// Every game path comes from shared/game-surface.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatPhases, loadNames, readCommand, readResults } from "./battle-results.mjs";
import { arg, bridgeGet as get, bridgePort } from "./bridge-port.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const S = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const E = S.battle.events;
const BASE = `http://localhost:${bridgePort()}`;
const FROM = Number(arg("from", "1"));
const JSON_OUT = process.argv.includes("--json");

const names = await loadNames(get, S);
const list = await get("/battle-events", { from: FROM });
// `error` says the hook is not INSTALLED, and only `hooked` settles that —
// a capture that threw once is reported apart, as `captureError`, and is no
// reason to refuse a hook that is up and recording.
if (!list.hooked) {
  console.error(`hook not installed${list.error ? `: ${list.error}` : ""}`);
  console.error("run the app against this game, or install it yourself:");
  console.error(`  curl "${BASE}/battle-events?install=1&type=<Type>&method=<Method>"`);
  process.exit(1);
}
if (list.captureError) {
  console.error(`note: ${list.captureErrors} capture(s) threw, last: ${list.captureError}`);
}
const events = [];
for (const ev of list.events ?? []) {
  // Two roots per event: the COMMAND the engine was handed, and the list of
  // results it returned (so result paths start at #N).
  events.push({
    seq: ev.seq,
    unixMs: ev.unixMs,
    command: await readCommand(get, S, `${E.commandRootPrefix}${ev.seq}`, names),
    phases: await readResults(get, S, `${E.rootPrefix}${ev.seq}`, names),
  });
}

if (JSON_OUT) {
  console.log(JSON.stringify(events, null, 1));
} else {
  for (const ev of events) {
    const c = ev.command;
    console.log(
      `\n=== #${ev.seq} ${c.type} hero ${c.producerHeroId} → ${c.targetHeroId} · ${c.skill ?? c.skillTypeId} (${c.source ?? "?"})`,
    );
    for (const line of formatPhases(ev.phases)) console.log(line);
  }
}
