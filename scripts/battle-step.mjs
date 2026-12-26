#!/usr/bin/env node
// Advances the running MANUAL fight by one allied action — the one-turn Auto
// flick (`autopilot::battle_drive::flick_auto`, as a script): Auto on, wait
// for the turn counter to move, Auto off, verify. The probing rig for
// anything that only exists mid-fight.
//
//   node scripts/battle-step.mjs --yes [--turns 1] [--port N]
//
// It PLAYS the live fight, so it asks first: without --yes it refuses and
// does nothing. The bridge is read-only by default (CLAUDE.md); this is one
// of the few exceptions.
//
// Refuses while Auto is already on (the fight is playing itself) or while a
// turn is still resolving. Every game path comes from shared/game-surface.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeRead, confirmWrite } from "./bridge-port.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const B = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8")).battle;
const TURNS = Number(arg("turns", "1"));
if (!Number.isInteger(TURNS) || TURNS < 1)
  throw new Error("--turns wants a whole number, 1 or more");
confirmWrite(`playing ${TURNS} turn${TURNS === 1 ? "" : "s"} of the live fight`);

const inspect = (path) => bridgeRead("/context-inspect", { dialog: B.dialog, path });
const call = (method) => bridgeRead("/context-call", { dialog: B.dialog, method });
const i32 = (dump, name) => (dump.fields ?? []).find((f) => f.name === name)?.i32 ?? 0;
const readAuto = async () => (i32(await inspect(B.hud.statePath), B.hud.isAutoBattle) & 0xff) !== 0;
const readTurns = async () => i32(await inspect(B.hud.turnsPath), B.hud.currentTurns);
const readWaiting = async () => (i32(await inspect(null), B.hud.waitingForInput) & 0xff) !== 0;

for (let n = 0; n < TURNS; n++) {
  if (await readAuto()) {
    console.log("Auto is already ON — the fight is playing itself; not touching it");
    process.exit(1);
  }
  if (!(await readWaiting())) {
    console.log("a turn is still resolving — waiting");
    for (let i = 0; i < 40 && !(await readWaiting()); i++) await sleep(250);
  }
  const before = await readTurns();
  await call(B.hud.methods.changeMode);
  let after = before;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    after = await readTurns();
    if (after > before) break;
  }
  await call(B.hud.methods.changeMode);
  await sleep(300);
  for (let i = 0; i < 3 && (await readAuto()); i++) {
    await call(B.hud.methods.changeMode);
    await sleep(300);
  }
  console.log(
    `step ${n + 1}: turns ${before} → ${after}${after > before ? "" : " (no action registered)"}, auto ${(await readAuto()) ? "STILL ON" : "off"}`,
  );
}
