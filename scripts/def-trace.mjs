#!/usr/bin/env node
// DEF-reduction tracer — READ-ONLY probe for BACKLOG C4/C7.
//
//   node scripts/def-trace.mjs [--port N] [--ms 400] [--seconds 240]
//                              [--stat Defence] [--out file]
//   node scripts/def-trace.mjs --once     one snapshot, printed as a table
//
// Run it with a battle on screen, then play the fight. Ctrl+C also ends and
// analyses. `--once` is for driving the fight a step at a time: read it
// before a cast and after, and the difference is that one action's doing.
//
// WHAT IT IS FOR. Several unrelated mechanics reduce the same DEF number and
// the game shows only the result, so which of them the ENGINE applies to the
// target's sheet — and which it applies at damage time instead — cannot be
// told apart by watching damage. Three that meet in one fight:
//
//   · DestroyStats (e.g. Harima's Purgative Punishment: StatKindId Defence,
//     IsFlat false, MaxDestructionFormula 0.3) — destroys a FRACTION of DEF;
//   · the Cruelty blessing (1202 `Exterminator`) — decreases DEF on every hit
//     until the end of the round, capped at 40% (20% on a boss), and the cap
//     is shared between champions carrying it;
//   · attacker-side ignore-DEF (Savage/Cruel/Lethal sets, the Helmsmasher
//     mastery, a skill's own IgnoreDefenceModifier) — never the target's stat
//     at all, a term in the damage formula.
//
// The first two should move `<Stats>k__BackingField.Defence`; the third must
// not. Whether the first two STACK, and on what base, is what the trace shows:
// a sample carries the live stat, the champion's own `BaseStats` and the
// effects standing on her at that instant, so a step can be attributed rather
// than guessed.
//
// Every path comes from shared/game-surface.json (SSOT) — nothing game-
// specific is spelled here.

import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeRead } from "./bridge-port.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const B = surface.battle;
const SCALE = B.fixedScale;

const HEROES = JSON.parse(
  readFileSync(join(ROOT, "docs", "reference", "data", "hero-affinities.json"), "utf8"),
).heroes;
const NAME = new Map(HEROES.map((h) => [h.id, h.name]));

const EFFECT_TYPES = (() => {
  const raw = JSON.parse(
    readFileSync(join(ROOT, "docs", "reference", "data", "effect-types.json"), "utf8"),
  );
  const table =
    raw.effectTypes ?? Object.values(raw).find((v) => v && typeof v === "object" && v["10"]);
  return new Map(Object.entries(table ?? {}).map(([id, v]) => [Number(id), v.name]));
})();

const MS = Number(arg("ms", "400"));
const SECONDS = Number(arg("seconds", "240"));
const STAT = arg("stat", "Defence");
const OUT = arg("out", join(tmpdir(), `def-trace-${STAT}.jsonl`));

const inspect = (path) => bridgeRead("/context-inspect", { dialog: B.dialog, path });
const field = (dump, name, key = "i32") => dump.fields?.find((f) => f.name === name)?.[key] ?? null;
const fixed = (dump, name) => {
  const v = field(dump, name, "i64");
  return v == null ? null : v / SCALE;
};

/** The units, read ONCE — slots do not move mid-battle, and re-walking them
 *  every sample would halve the rate. */
async function unitPaths() {
  const units = [];
  for (let team = 0; team < B.state.teams.length; team++) {
    const heroes = `${B.statePath}/${B.state.teams[team]}/${B.state.heroesField}`;
    let size;
    try {
      size = field(await inspect(heroes), "_size");
    } catch {
      continue;
    }
    for (let slot = 0; slot < size; slot++) {
      const path = `${heroes}/#${slot}`;
      const hero = await inspect(path);
      const typeId = field(hero, B.hero.typeId);
      // BaseStats is the champion's own sheet INCLUDING gear (the engine's
      // pre-buff block) — the denominator a fraction-shaped reduction is read
      // against. Captured once: if a mechanic writes it, the trace shows the
      // live one diverging from this and that is itself the finding.
      let base = null;
      try {
        base = fixed(await inspect(`${path}/${B.hero.statsBase}`), STAT);
      } catch {
        /* some units have no base block */
      }
      const blessing = hero.fields?.find((f) => f.name === B.hero.blessingId);
      units.push({
        team,
        slot,
        path,
        typeId,
        name: NAME.get(typeId) ?? `#${typeId}`,
        heroId: field(hero, B.hero.id),
        blessingId: blessing?.has ? blessing.value : null,
        base,
      });
    }
  }
  return units;
}

/** One unit's sample: the stat, its health, and what is standing on it. */
async function sampleUnit(u) {
  const stats = await inspect(`${u.path}/${B.hero.stats}`);
  const hero = await inspect(u.path);
  const effects = [];
  try {
    const list = await inspect(`${u.path}/${B.hero.heroState}/${B.heroState.appliedEffects}`);
    const n = field(list, "_size") ?? 0;
    for (let i = 0; i < n; i++) {
      const e = await inspect(`${u.path}/${B.hero.heroState}/${B.heroState.appliedEffects}/#${i}`);
      effects.push({
        type: field(e, B.effect.typeId),
        turns: field(e, B.effect.turnLeft),
        from: field(e, B.effect.producerId),
      });
    }
  } catch {
    /* no effects list on this unit right now */
  }
  return {
    team: u.team,
    slot: u.slot,
    stat: fixed(stats, STAT),
    ignoreDef: fixed(stats, "IgnoreDefence"),
    hp: fixed(hero, B.hero.health),
    effects,
  };
}

function describeEffects(effects) {
  if (!effects.length) return "—";
  return effects
    .map((e) => `${EFFECT_TYPES.get(e.type) ?? e.type}${e.turns != null ? `(${e.turns})` : ""}`)
    .join(", ");
}

/** Where the number moved, and what was standing on the unit when it did. */
function analyze(samples, units) {
  console.log(`\n===== ${STAT} timeline (${samples.length} samples @ ${MS} ms) =====`);
  for (const u of units) {
    const series = samples
      .map((s) => ({ t: s.t, u: s.units.find((x) => x.team === u.team && x.slot === u.slot) }))
      .filter((x) => x.u);
    if (!series.length) continue;

    const steps = [];
    for (let i = 1; i < series.length; i++) {
      const a = series[i - 1].u.stat;
      const b = series[i].u.stat;
      if (a == null || b == null) continue;
      if (Math.abs(b - a) > 0.5) steps.push({ t: series[i].t, from: a, to: b, at: series[i].u });
    }
    if (!steps.length && u.base != null && Math.abs((series[0].u.stat ?? 0) - u.base) < 0.5)
      continue;

    const bless = u.blessingId == null ? "" : ` blessing=${u.blessingId}`;
    console.log(`\n  t${u.team}#${u.slot} ${u.name} (base ${STAT} ${u.base ?? "?"})${bless}`);
    for (const s of steps) {
      const pctOfBase = u.base ? ((s.to / u.base) * 100).toFixed(1) : "?";
      const drop = u.base ? (((u.base - s.to) / u.base) * 100).toFixed(1) : "?";
      console.log(
        `    ${String(s.t).padStart(6)} ms  ${Math.round(s.from)} → ${Math.round(s.to)}` +
          `   (${pctOfBase}% of base, −${drop}%)   [${describeEffects(s.at.effects)}]`,
      );
    }
  }
  console.log(`\nraw samples: ${OUT}`);
}

/** One snapshot, as a table — the shape you want when driving the fight by
 *  hand rather than watching it play. */
async function once(units) {
  const state = await inspect(B.statePath);
  // Identify the active unit by hero ID, never by type: a team can field the
  // same champion twice (two Yumekos here) and only the id tells them apart —
  // which matters when one of them carries the blessing under test.
  let active = "?";
  try {
    const a = await inspect(`${B.statePath}/${B.state.activeHero}`);
    active = `${field(a, B.hero.id)} (type ${field(a, B.hero.typeId)})`;
  } catch {
    /* between turns the engine leaves it null */
  }
  console.log(
    `round ${field(state, B.state.currentRound)} turn ${field(state, B.state.currentTurn)}  active id=${active}`,
  );
  for (const u of units) {
    const s = await sampleUnit(u);
    const pct = u.base ? `${((s.stat / u.base) * 100).toFixed(1)}% of base` : "";
    const drop =
      u.base && s.stat < u.base ? ` (−${(((u.base - s.stat) / u.base) * 100).toFixed(2)}%)` : "";
    // heroId is what a cast TARGETS (`CreateCmdManually(targetHeroId, …)`),
    // and the blessing is what a DEF reading has to be attributed to, so both
    // belong in the line you read while driving.
    console.log(
      `  t${u.team}#${u.slot} id=${String(u.heroId).padStart(2)} ${u.name.padEnd(24)}` +
        ` ${STAT} ${String(Math.round(s.stat)).padStart(6)} / base ${String(Math.round(u.base ?? 0)).padStart(6)}` +
        `  ${pct}${drop}  hp ${Math.round(s.hp)}` +
        (u.blessingId == null ? "" : ` bless=${u.blessingId}`) +
        `  [${describeEffects(s.effects)}]`,
    );
  }
}

async function main() {
  const units = await unitPaths();
  if (process.argv.includes("--once")) {
    await once(units);
    return;
  }
  console.log(`tracing ${STAT} on ${units.length} units, ${MS} ms, up to ${SECONDS} s`);
  for (const u of units) {
    console.log(
      `  t${u.team}#${u.slot} ${u.name} heroId=${u.heroId} base=${u.base ?? "?"}` +
        (u.blessingId == null ? "" : ` blessing=${u.blessingId}`),
    );
  }
  console.log("\nplay the fight now — Ctrl+C to stop early\n");

  writeFileSync(OUT, "");
  const samples = [];
  const t0 = Date.now();
  let stop = false;
  process.on("SIGINT", () => {
    stop = true;
  });

  while (!stop && Date.now() - t0 < SECONDS * 1000) {
    // Rule 2 of the battle-engine safety rules: the engine tears these objects
    // down when the fight ends, so never walk them past that point.
    try {
      const state = await inspect(B.statePath);
      if (field(state, B.state.battleFinished)) {
        console.log("battle finished — stopping");
        break;
      }
      const row = {
        t: Date.now() - t0,
        round: field(state, B.state.currentRound),
        turn: field(state, B.state.currentTurn),
        units: await Promise.all(units.map(sampleUnit)),
      };
      samples.push(row);
      appendFileSync(OUT, JSON.stringify(row) + "\n");
    } catch (e) {
      if (/no active session|BattleHUD|null/i.test(e.message)) {
        console.log(`battle state unavailable (${e.message}) — stopping`);
        break;
      }
      throw e;
    }
    await sleep(MS);
  }
  analyze(samples, units);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
