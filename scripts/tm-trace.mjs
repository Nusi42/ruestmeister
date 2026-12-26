#!/usr/bin/env node
// Turn-meter tracer — READ-ONLY probe for the TM mechanics experiment.
//
// Samples every battle unit's HP + turn meter at high frequency straight from
// the bridge (/context-inspect, read-only) and writes a JSONL trace, then
// prints an analysis: observed TM max, per-unit fill rates (ticks past 100?),
// TM value at turn start (reset), and revive events (hp 0 → >0) with the TM
// the engine wrote — a revive-with-max-TM skill therefore reveals the engine's
// true max TM value.
//
// All game paths come from shared/game-surface.json (SSOT) — nothing here is
// hardcoded game data.
//
//   node scripts/tm-trace.mjs [--port N] [--ms 300] [--seconds 120] [--out file]
//
// Run it while a battle is on screen. Ctrl+C also ends + analyzes.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeGet, bridgePort, bridgeRead } from "./bridge-port.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const surface = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const B = surface.battle;
const SCALE = B.fixedScale;

const PORT = bridgePort();
const MS = Number(arg("ms", "300"));
const SECONDS = Number(arg("seconds", "180"));
const OUT = arg("out", `tm-trace-${Date.now()}.jsonl`);

const inspect = (path) => bridgeRead("/context-inspect", { dialog: B.dialog, path });

const field = (dump, name, key) => dump.fields?.find((f) => f.name === name)?.[key] ?? 0;
const fixed = (dump, name) => field(dump, name, "i64") / SCALE;

async function unitPaths() {
  // team index/slot → hero path, plus name-ish identity + Speed (read once).
  const units = [];
  for (let ti = 0; ti < B.state.teams.length; ti++) {
    const heroes = `${B.statePath}/${B.state.teams[ti]}/${B.state.heroesField}`;
    let size;
    try {
      size = field(await inspect(heroes), "_size", "i32");
    } catch {
      continue;
    }
    for (let slot = 0; slot < size; slot++) {
      const path = `${heroes}/#${slot}`;
      let speed = 0;
      let typeId = 0;
      try {
        const hero = await inspect(path);
        typeId = field(hero, B.hero.typeId, "i32");
        const stats = await inspect(`${path}/${B.hero.stats}`);
        speed = fixed(stats, "Speed");
      } catch {
        /* keep zeros */
      }
      units.push({ team: ti, slot, path, typeId, speed });
    }
  }
  return units;
}

function analyze(samples, units) {
  if (samples.length < 2) {
    console.log("not enough samples to analyze");
    return;
  }
  console.log(`\n===== analysis (${samples.length} samples, ${MS}ms interval) =====`);
  let globalMax = 0;
  for (const u of units) {
    const series = samples
      .map((s) => s.units.find((x) => x.team === u.team && x.slot === u.slot))
      .filter(Boolean);
    if (!series.length) continue;
    const tms = series.map((x) => x.tm);
    const max = Math.max(...tms);
    globalMax = Math.max(globalMax, max);

    // Fill segments: consecutive positive deltas → ticks (also past 100?).
    const deltas = [];
    let ticksPast100 = 0;
    const resets = []; // tm right before a big drop (turn taken)
    const revives = [];
    for (let i = 1; i < series.length; i++) {
      const d = series[i].tm - series[i - 1].tm;
      if (d > 0.01 && d < 50) {
        deltas.push(d);
        if (series[i - 1].tm >= 100) ticksPast100++;
      }
      if (d < -30) resets.push(series[i - 1].tm);
      if (series[i - 1].hp <= 0 && series[i].hp > 0) {
        revives.push({ tm: series[i].tm, hp: series[i].hp });
      }
    }
    const rate = deltas.length
      ? (deltas.reduce((a, b) => a + b, 0) / deltas.length) * (1000 / MS)
      : 0;
    console.log(
      `team${u.team}/slot${u.slot} type=${u.typeId} spd=${u.speed.toFixed(0)}: ` +
        `maxTM=${max.toFixed(1)} fill≈${rate.toFixed(1)}/s ` +
        `(rate/spd=${u.speed ? (rate / u.speed).toFixed(4) : "—"}) ` +
        `ticksPast100=${ticksPast100} ` +
        `turnAtTM=[${resets.map((r) => r.toFixed(1)).join(", ")}]` +
        (revives.length
          ? ` REVIVED at TM=[${revives.map((r) => r.tm.toFixed(1)).join(", ")}]`
          : ""),
    );
  }
  console.log(`\nglobal observed TM max: ${globalMax.toFixed(1)}`);
  console.log(
    "revive-with-max-TM events above pin the engine's true max; " +
      "rate/spd being constant across units confirms fill ∝ SPD.",
  );
}

const samples = [];
let units = [];
let stopped = false;
let finished = false;

async function main() {
  try {
    const status = await bridgeGet("/status");
    console.log(`bridge ok (scene=${status.scene ?? "?"}) — resolving units…`);
  } catch {
    console.error(`bridge unreachable on :${PORT} — is the game running with the plugin attached?`);
    process.exitCode = 1;
    return;
  }
  units = await unitPaths();
  if (!units.length) {
    console.error("no battle units found — is a battle on screen?");
    process.exitCode = 1;
    return;
  }
  console.log(`tracing ${units.length} units every ${MS}ms for up to ${SECONDS}s → ${OUT}`);
  const t0 = Date.now();
  while (!stopped && Date.now() - t0 < SECONDS * 1000) {
    const sample = { t: Date.now() - t0, units: [] };
    for (const u of units) {
      try {
        const hero = await inspect(u.path);
        sample.units.push({
          team: u.team,
          slot: u.slot,
          hp: fixed(hero, B.hero.health),
          tm: fixed(hero, B.hero.stamina),
        });
      } catch {
        /* unit gone / battle over — keep sampling the rest */
      }
    }
    if (sample.units.length) samples.push(sample);
    await sleep(MS);
  }
  finish();
}

function finish() {
  if (finished) return;
  finished = true;
  writeFileSync(OUT, samples.map((s) => JSON.stringify(s)).join("\n"));
  console.log(`\nwrote ${samples.length} samples to ${OUT}`);
  analyze(samples, units);
}

process.on("SIGINT", () => {
  stopped = true;
});
main();
