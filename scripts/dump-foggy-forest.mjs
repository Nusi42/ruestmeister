#!/usr/bin/env node
// Grim Forest map dump — READ-ONLY, rerunnable. Part of a game refresh, NOT
// per account and NOT per app start.
//
//   docs/reference/data/foggy-forest-nodes.json  stage id -> kind of node (small)
//   docs/reference/data/foggy-forest-map.json    the fixed board (topology)
//   docs/reference/data/foggy-forest-cards.json  the trait cards and their stats
//
//   node scripts/dump-foggy-forest.mjs [--port N] [--run]
//
// WHY THIS EXISTS. The Grim Forest is the one place in the game that is not a
// ladder of numbered stages (SSOT `areas.stageShapes.FoggyForest` =
// "roguelike"), so `stages.json` cannot describe it: a "stage 7" means nothing
// there. What IS fixed is the MAP — 403 slots whose zone, sub-zone and
// connections never change between rotations. Only the CONTENT sitting on each
// slot and which connections are open re-roll per rotation, and both of those
// are account state that has to be read live.
//
// So the map file is the board, and the live read is the pieces on it.
//
// The two files split by WHO ASKS, the same way stages.json splits from
// stage-lineups.json: every surface that names a Grim Forest stage needs its
// KIND (`-nodes`, ~12 kB, imported eagerly), while only a map view would need
// the 403-slot topology (`-map`, ~120 kB).
//
// --run additionally prints the CURRENT rotation's per-slot content and state
// for the selected difficulty. That half is account state and is deliberately
// NOT written to the corpus — it changes every rotation and names a live
// account's progress.

import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bridgeRead, membersOf as members } from "./bridge-port.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "docs", "reference", "data");

const MAP = "StaticData.StageData.FoggyForestData.MapData";
const USER = "_userWrapper.FoggyForest";

const inspect = (path) => bridgeRead("/appmodel-inspect", { path });
const probeType = (name) => bridgeRead("/probe-type", { name });

/** A list member that is genuinely absent reads as an error, not as an empty
 *  list — a leaf slot has no `ConnectedStages` at all. Absent and empty mean
 *  the same thing here, so both become []. */
async function listAt(path) {
  try {
    return listOf(await inspect(path));
  } catch (e) {
    if (/null or missing/.test(e.message)) return [];
    throw e;
  }
}

/** `/probe-many` batches many scalar reads into ONE main-thread hop, which is
 *  the whole reason a 403-slot walk finishes in seconds. It renders SCALARS
 *  only — a List comes back as "<List`1>", so the two connection lists still
 *  need `/appmodel-inspect`, which emits them as `items`. */
async function probeMany(paths) {
  const j = await bridgeRead("/probe-many", { root: "app", paths: paths.join(",") });
  return Object.fromEntries(
    Object.entries(j.results).map(([p, r]) => [p, r.resolved ? r.value : null]),
  );
}

const listOf = (node) => node.items ?? [];
const dictOf = (node) => node.entries ?? [];

/** Run `jobs` with bounded concurrency — every request costs a main-thread hop
 *  inside the game, so this stays low on purpose. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i], i);
    }),
  );
  return out;
}

async function enumValues(typeName) {
  const t = await probeType(typeName);
  if (!t.enum) throw new Error(`${typeName} is not an enum`);
  return t.values;
}

async function main() {
  const args = process.argv.slice(2);
  const wantRun = args.includes("--run");

  const count = (await probeMany([`${MAP}.StageSlotsData.Count`]))[`${MAP}.StageSlotsData.Count`];
  console.log(`slots: ${count}`);

  // Scalars first, in big batches — three paths per slot.
  const idx = Array.from({ length: count }, (_, i) => i);
  const CHUNK = 40;
  const scalars = {};
  for (let i = 0; i < idx.length; i += CHUNK) {
    const paths = idx
      .slice(i, i + CHUNK)
      .flatMap((n) => [
        `${MAP}.StageSlotsData.#${n}.StageSlot`,
        `${MAP}.StageSlotsData.#${n}.Zone`,
        `${MAP}.StageSlotsData.#${n}.SubZone`,
      ]);
    Object.assign(scalars, await probeMany(paths));
  }

  // Then the two connection lists per slot, which only `/appmodel-inspect`
  // renders.
  const slots = await pool(idx, 4, async (n) => {
    const [connected, visible] = await Promise.all([
      listAt(`${MAP}.StageSlotsData.#${n}.ConnectedStages`),
      listAt(`${MAP}.StageSlotsData.#${n}.VisibleStages`),
    ]);
    return {
      slot: scalars[`${MAP}.StageSlotsData.#${n}.StageSlot`],
      zone: scalars[`${MAP}.StageSlotsData.#${n}.Zone`],
      subZone: scalars[`${MAP}.StageSlotsData.#${n}.SubZone`],
      connected,
      visible,
    };
  });

  // The random-element tables: which map element each random kind resolves to,
  // and how many of each are seeded per sub-zone.
  const [byKind, byRandom, elementTypes, slotStates] = await Promise.all([
    inspect(`${MAP}.RandomElementsByKindId`),
    inspect(`${MAP}.MapElementByRandomElement`),
    enumValues("SharedModel.Meta.FoggyForest.Enums.FoggyForestMapElementType"),
    enumValues("Client.Model.Gameplay.FoggyForest.Enums.FoggyForestSlotState"),
  ]);

  const stageElementTypes = await dumpStageElementTypes();

  const out = {
    _comment:
      "The Grim Forest's FIXED map — 403 slots, their zone/sub-zone and their " +
      "connections. Positions on the game's own map never change between " +
      "rotations; what re-rolls is the CONTENT on each slot and which " +
      "connections are open, both of which are account state read live " +
      "(FoggyForestStagesWrapper). Dumped by scripts/dump-foggy-forest.mjs.",
    _slotNaming:
      "Slot ids name the zone, never an order: E* easy, M* middle, H* hard, " +
      "X* nightmare, ST1/ST2 the two starts, and the E-prefixed families " +
      "(EE/EMA/EMB/EMC/EMD/EH/EX) are that zone's CONNECTING slots. " +
      "CONSECUTIVE NUMBERS ARE NOT NEIGHBOURS — only 1 of 22 E-pairs and 8 " +
      "of 98 M-pairs are linked at all, so `E7` says nothing about where E7 " +
      "sits. The shape is rooms-and-corridors: numbered slots almost never " +
      "touch each other (E slots have 52 EE neighbours against 2 E ones), " +
      "they are joined by chains of one or more connecting slots — which is " +
      "why a player sees 'a stage, then one or more steps, then the next " +
      "stage'. Connecting slots are ordinary slots and carry content too.",
    elementTypes: Object.fromEntries(elementTypes.map((v) => [v.value, v.name])),
    slotStates: Object.fromEntries(slotStates.map((v) => [v.value, v.name])),
    randomElementsByKindId: Object.fromEntries(dictOf(byKind).map((e) => [e.key, e.value])),
    mapElementByRandomElement: Object.fromEntries(dictOf(byRandom).map((e) => [e.key, e.value])),
    slots,
  };

  const file = join(dataDir, "foggy-forest-map.json");
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${file}`);

  const nodesFile = join(dataDir, "foggy-forest-nodes.json");
  writeFileSync(
    nodesFile,
    JSON.stringify(
      {
        _comment:
          "Every Grim Forest STAGE id -> the kind of map node it is " +
          "(Stage.FoggyForestElementType). The Grim Forest has no stage " +
          "ORDER — consecutive ids are not neighbours on the map — so the " +
          "kind is the only thing a stage number could usefully mean, and " +
          "this is what the picker groups by. Kept apart from " +
          "foggy-forest-map.json so naming a stage does not pull the " +
          "403-slot board in with it. Dumped by " +
          "scripts/dump-foggy-forest.mjs.",
        nodes: stageElementTypes,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`wrote ${nodesFile}`);

  const cardsFile = join(dataDir, "foggy-forest-cards.json");
  writeFileSync(cardsFile, JSON.stringify(await dumpCards(), null, 2) + "\n");
  console.log(`wrote ${cardsFile}`);

  // A quick shape report, so a rerun after a game update says what moved.
  const byZone = {};
  for (const s of slots) {
    const k = `${s.zone}${s.subZone ? `/${s.subZone}` : ""}`;
    byZone[k] = (byZone[k] ?? 0) + 1;
  }
  console.log("slots per zone:", byZone);
  const edges = slots.reduce((n, s) => n + s.connected.length, 0);
  console.log(`directed connections: ${edges}`);

  if (wantRun) await dumpRun(slots);
}

/** The trait cards a squad level-up offers: id, rarity, and the stats each
 *  gives (StatKindId names, the keys of its BonusByStatKind). */
async function dumpCards() {
  const base = "StaticData.StageData.FoggyForestData.ProgressionData.Cards";
  const list = listOf(await inspect(base));
  const cards = [];
  for (let i = 0; i < list.length; i++) {
    const bonus = await inspect(`${base}.#${i}.BonusByStatKind`);
    cards.push({ id: list[i].Id, rarity: list[i].Rarity, stats: dictOf(bonus).map((e) => e.key) });
  }
  return {
    _comment:
      "The Grim Forest's trait cards: a squad level-up offers three, the one " +
      "taken (or ranked up, when already held) adds its stats to every " +
      "champion of that difficulty. Two stats a card, three on a Legendary; " +
      "Ignore DEF comes only on Legendary cards. Dumped by " +
      "scripts/dump-foggy-forest.mjs.",
    cards,
  };
}

/** Every Grim Forest stage id -> its `FoggyForestElementType`.
 *
 *  The stage IDS are already in stages.json (the Grim Forest is four regions
 *  like any other), but nothing there says whether a given fight is a plain
 *  ambush, a side boss or a mimic — and in a mode with no stage order, the
 *  kind is the only thing a number could mean. */
async function dumpStageElementTypes() {
  const stages = JSON.parse(readFileSync(join(dataDir, "stages.json"), "utf8"));
  const ids = stages.regions
    .filter((r) => /^FoggyForest/.test(r.key))
    .flatMap((r) => Object.values(r.difficulties).flatMap((d) => d.ids));

  const out = {};
  for (let i = 0; i < ids.length; i += 60) {
    const paths = ids
      .slice(i, i + 60)
      .map((id) => `StaticData.StageData.StagesById.#${id}.FoggyForestElementType`);
    for (const [p, v] of Object.entries(await probeMany(paths)))
      if (v != null) out[p.match(/#(\d+)\./)[1]] = v;
  }
  console.log(`stage element types: ${Object.keys(out).length} of ${ids.length} stages`);
  return out;
}

/** The CURRENT rotation on the selected difficulty: what sits on each slot and
 *  how far the account has got. Printed, never written — account state. */
async function dumpRun(slots) {
  const ff = members(await inspect(USER));
  const difficulty = ff.SelectedDifficulty;
  console.log(`\n=== live rotation — difficulty ${difficulty}`);

  const datas = listOf(await inspect(`${USER}.Data.DifficultyDatas`));
  const at = datas.findIndex((d) => d.DifficultyId === difficulty);
  if (at < 0) throw new Error(`no run data for difficulty ${difficulty}`);
  const base = `${USER}.Data.DifficultyDatas.#${at}`;

  const stageData = members(await inspect(`${base}.StageData`));
  console.log(`last activity slot: ${stageData.LastActivitySlotId}`);

  // The dictionary is keyed by the slot ENUM, which the walker cannot index
  // (`#ST1` is not a number, `#1` is not the boxed enum). Its rendered
  // `entries` carry the keys in order and `_entries.#i` carries the values in
  // the same order, so the two are zipped instead.
  const entries = dictOf(await inspect(`${base}.StageSlots`));
  console.log(`slots with run data: ${entries.length}`);
  const zoneOf = Object.fromEntries(slots.map((s) => [s.slot, s.zone]));

  const rows = await pool(entries, 4, async (e, i) => {
    const m = members(await inspect(`${base}.StageSlots._entries.#${i}.value`));
    const content =
      m.RandomElement == null
        ? {}
        : members(await inspect(`${base}.StageSlots._entries.#${i}.value.RandomElement`));
    return {
      slot: e.key,
      zone: zoneOf[e.key] ?? null,
      completed: m.Completed,
      elementType: content.ElementType ?? null,
      stageId: content.StageId ?? null,
    };
  });

  const kinds = {};
  for (const r of rows) {
    const k = r.elementType ?? "(fixed slot — not a random element)";
    kinds[k] = (kinds[k] ?? 0) + 1;
  }
  console.log("random-element rolls this rotation:", kinds);
  console.log(`completed: ${rows.filter((r) => r.completed).length}/${rows.length}`);

  // Deliberately OUTSIDE the repo: this is one account's progress in one
  // rotation, and it is stale within days.
  const file = join(tmpdir(), "foggy-forest-run.json");
  writeFileSync(file, JSON.stringify({ difficulty, rows }, null, 2) + "\n");
  console.log(`wrote ${file} (account state — not part of the corpus)`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
