#!/usr/bin/env node
// PER-SLOT enemy tuning for the stages the game tunes that way — read from
// STATIC DATA by stage id, so it needs no fight and no screen open.
//
//   node scripts/dump-stage-tuning.mjs                every mode below
//   node scripts/dump-stage-tuning.mjs --region ChampionJourney
//   node scripts/dump-stage-tuning.mjs --stages 8029001,8029002
//   node scripts/dump-stage-tuning.mjs --print        print, don't write
//
// WHY THIS EXISTS. Some stages' enemies are far stronger than their champions'
// own sheets, and the stage's own `Modifiers` list — the one the stage corpus
// carries — is EMPTY for them (BACKLOG C13). The tuning was assumed to arrive
// with the battle, one fight per stage. It does not: it sits one level down in
// the same static data, on each `Formations.#0.HeroSlotsSetup.#N.Modifiers`.
//
// Verified two ways: Champion Proving Grounds stage 1 reproduces
// the live unit exactly — HP 2,513,376 / SPD 250 / RES 300 / ACC 300, the
// numbers the original C13 investigation paid a live fight for — and stage
// 2199013's four slots agree digit for digit with a battle setup read live.
//
// Every path comes from shared/game-surface.json (SSOT `stageTuning`).

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeFetch, bridgePort } from "./bridge-port.mjs";
import { FIXED, snapFixed } from "./fixed-point.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SURFACE = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const ST = SURFACE.stageTuning;
const SLOT = ST.slot;
const STAT_FIELDS = SURFACE.battle.statFields;
const DATA = join(ROOT, "docs", "reference", "data");
const OUT = join(DATA, "stage-tuning.json");

/** The modes whose stages carry per-slot tuning, by region key in stages.json
 *  — the SSOT list the app keys its "unknown" dashes on, so the dump and the
 *  surfaces can never disagree about which regions are of this kind. Anything
 *  else has to be PROVEN by a dump (--region) before it joins that list. */
const TUNED_REGIONS = SURFACE.areas.serverTunedRegions;

const BASE = `http://localhost:${bridgePort()}`;
const has = (name) => process.argv.includes(`--${name}`);

/** One `/appmodel-inspect` read as a name→value map, or null. */
async function at(path) {
  try {
    const j = await (
      await bridgeFetch(`${BASE}/appmodel-inspect?path=${encodeURIComponent(path)}`)
    ).json();
    if (!Array.isArray(j?.members)) return null;
    return Object.fromEntries(j.members.map((m) => [m.name, m.value]));
  } catch {
    return null;
  }
}

/**
 * One `Fixed` field, decoded and SNAPPED.
 *
 * `/appmodel-inspect` renders a Fixed as the opaque "<Fixed>", so the number is
 * one level deeper at its RawValue. And the engine stores these as binary
 * fixed-point, so a designer's 6.20 comes back 6.199999999953434 — four
 * decimals is far finer than anything observed (every value measured so far is
 * two) while staying orders of magnitude coarser than the ~2.3e-10 quantum, so
 * it cannot round two distinct engine values together.
 */
async function fixedAt(path) {
  const m = await at(path);
  // Absent reads as 0 here — the caller drops zeros, and a missing modifier
  // IS "this axis is untuned" rather than a hole.
  return snapFixed(m?.[FIXED.rawField]) ?? 0;
}

/** Both halves of one slot's modifier setup, zeros dropped — zero is not a
 *  tuning, and keeping it would make an untouched axis look deliberately set.
 *  Same rule the recorder's capture uses, so the two stay comparable. */
async function modifiersAt(slotPath) {
  const base = `${slotPath}.${ST.modifiersField}`;
  const out = {};
  for (const [key, block] of [
    ["percent", SURFACE.battle.setup.slotModifiers.percent],
    ["flat", SURFACE.battle.setup.slotModifiers.flat],
  ]) {
    const vals = {};
    for (const name of STAT_FIELDS) {
      const v = await fixedAt(`${base}.${block}.${name}`);
      if (v !== 0) vals[name] = v;
    }
    out[key] = vals;
  }
  return out;
}

/** Every tuned slot of one stage, across its slot list and (Hydra) its pool. */
async function stageSlots(stageId) {
  const stagePath = `${ST.stagePath}.${stageId}.${ST.formationsPath}`;
  const slots = [];
  for (const listField of [ST.slotsField, ST.poolField]) {
    const list = await at(`${stagePath}.${listField}`);
    const size = Number(list?._size ?? 0);
    for (let i = 0; i < size; i++) {
      const slotPath = `${stagePath}.${listField}.#${i}`;
      const s = await at(slotPath);
      if (s == null) continue;
      const mods = await modifiersAt(slotPath);
      // An untuned slot is data too, but adds nothing to a corpus whose whole
      // job is the tuning.
      if (Object.keys(mods.percent).length === 0 && Object.keys(mods.flat).length === 0) continue;
      slots.push({
        slot: Number(s[SLOT.slot] ?? 0),
        round: Number(s[SLOT.round] ?? 0),
        type_id: Number(s[SLOT.heroTypeId] ?? 0),
        level: Number(s[SLOT.level] ?? 0),
        // Grade renders as its enum name ("Stars6") — the digit is the rank.
        grade: Number(String(s[SLOT.grade] ?? "").replace(/\D+/g, "")) || 0,
        boss: s[SLOT.isHeroBoss] === true || s[SLOT.isMainBoss] === true,
        // Pool heads are not on the board at turn one (Hydra); flagged so a
        // consumer can say so rather than claiming a six-head board.
        ...(listField === ST.poolField ? { pooled: true } : {}),
        percent: mods.percent,
        flat: mods.flat,
      });
    }
  }
  return slots;
}

/** The stage ids to read: an explicit list, one region, or every tuned mode. */
function targetStages() {
  const explicit = arg("stages");
  if (explicit)
    return explicit
      .split(",")
      .map((s) => Number(s.trim()))
      .filter(Boolean);

  const tree = JSON.parse(readFileSync(join(DATA, "stages.json"), "utf8"));
  const only = arg("region");
  const wanted = (key) => (only ? key === only : TUNED_REGIONS.includes(key));

  const ids = [];
  for (const r of Object.values(tree.regions ?? tree)) {
    if (!wanted(r.key)) continue;
    for (const d of Object.values(r.difficulties ?? {})) ids.push(...(d.ids ?? []));
  }
  return ids;
}

async function main() {
  try {
    await (await bridgeFetch(`${BASE}/status`)).json();
  } catch {
    console.error(`bridge unreachable on :${bridgePort()} — start the game first`);
    process.exitCode = 1;
    return;
  }

  const ids = targetStages();
  if (ids.length === 0) {
    console.error("no stages selected — check --region / --stages against stages.json");
    process.exitCode = 1;
    return;
  }
  console.log(`reading ${ids.length} stages from static data`);

  const stages = {};
  let slotCount = 0;
  for (const [i, id] of ids.entries()) {
    const slots = await stageSlots(id);
    if (slots.length > 0) {
      stages[String(id)] = slots;
      slotCount += slots.length;
    }
    process.stdout.write(`\r  ${i + 1}/${ids.length} (stage ${id}) — ${slotCount} tuned slots`);
  }
  console.log();

  if (has("print")) {
    console.log(JSON.stringify(stages, null, 1));
    return;
  }

  // Merge, never clobber: a run may target one region while the file already
  // holds others.
  const doc = JSON.parse(readFileSync(OUT, "utf8"));
  const before = Object.keys(doc.stages).length;
  doc.stages = Object.fromEntries(
    Object.entries({ ...doc.stages, ...stages }).sort(([a], [b]) => Number(a) - Number(b)),
  );
  writeFileSync(OUT, `${JSON.stringify(doc, null, 1)}\n`);
  console.log(
    `wrote ${Object.keys(stages).length} stages (${Object.keys(doc.stages).length - before} new, ` +
      `${slotCount} slots) to ${OUT}`,
  );
}

await main();
