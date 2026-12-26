#!/usr/bin/env node
// Re-enters a Doom Tower floor and starts it in MANUAL mode — the probing
// rig's way back into a fight after a game restart. Already-cleared floors
// replay free ("No Reward"), which is what makes this a scratch battle.
//
//   node scripts/doom-tower.mjs --yes --floor 89 [--difficulty hard] [--ids 1,2,3] [--port N]
//   node scripts/doom-tower.mjs --list            the map's floors, as the game holds them
//
// Starting a floor STARTS A FIGHT on the live account, so it asks first:
// without --yes it refuses and does nothing. `--list` only reads and needs
// no flag. The bridge is read-only by default (CLAUDE.md); this is one of
// the few exceptions.
//
// The route (SSOT navigation._doomTowerFloorComment, verified):
// DoomTowerMapTransition → the map's SCENE slot for the floor (probed by its
// stage id before it is clicked — the slot index is not the floor) → OnClick
// → the picker: every play-itself box cleared, StartBattle(ids) → the HUD →
// the in-fight Auto flag toggled off (it is remembered across fights).
//
// Every game path comes from shared/game-surface.json.

import { arg, bridgeGet as get, confirmWrite } from "./bridge-port.mjs";
import {
  S,
  boxesOff,
  call,
  clearTheWay,
  i32,
  open,
  openByTransition,
  squadOf,
  startManual,
  waitFor,
} from "./lib/fight-start.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const T = S.doomTower;
const PICKER = S.heroesSelection.dialogs.doomTower;

/** A slot of the map's `root` list (the regular floors, or the boss floors):
 *  `{root, slot, stageId, floor}` read off the scene — the floor is the slot's
 *  own label, the stage id its Stage record's. */
async function probeSlot(slot, root = T.mapSlots) {
  const object = `${root}/${slot}`;
  const stage = await get("/ui-invoke", { object, probe: 1, path: T.slotStage });
  if (stage.error) return null;
  const level = await get("/ui-invoke", {
    object,
    probe: 1,
    path: `${T.slotLevel}/${T.propertyValue}`,
  });
  return {
    root,
    slot,
    stageId: i32(stage.context, T.stageId),
    floor: Number(level.context?.string),
  };
}

async function openMap() {
  if (!(await open(T.hud))) await openByTransition("doomTower", T.hud, "the tower map");
}

const floor = Number(arg("floor", "0"));
if (process.argv.includes("--list")) {
  await openMap();
  for (let slot = 0; slot < T.mapSlotCount; slot++) {
    const p = await probeSlot(slot);
    if (p) console.log(`slot ${slot}: floor ${p.floor} stage ${p.stageId}`);
  }
  process.exit(0);
}
if (!floor) {
  console.log("usage: --floor N [--difficulty hard|normal] [--ids a,b,c] | --list");
  process.exit(1);
}
confirmWrite(`starting Doom Tower floor ${floor}`);

await clearTheWay();
// A picker already up (a previous run got this far) is the fight's door;
// clicking the map under it again does nothing useful.
if (!(await open(PICKER))) {
  await openMap();

  // Another difficulty on the map is switched the way its dropdown does
  // (SSOT `doomTower._setDifficultyComment`, the runner's `open_tower` does
  // the same), then read back: a switch that did not take stops the script.
  const wantDifficulty = (arg("difficulty", "hard") ?? "hard").toLowerCase();
  const difficulties = await get("/probe-type", { name: T.difficultyEnum });
  const difficultyId = (difficulties.values ?? []).find(
    (v) => v.name.toLowerCase() === wantDifficulty,
  )?.value;
  if (difficultyId == null) throw new Error(`unknown difficulty '${wantDifficulty}'`);
  const onMap = async () =>
    (await call(T.hud, T.propertyRead, { path: T.selectedDifficulty })).returned?.int;
  if ((await onMap()) !== difficultyId) {
    await call(T.hud, T.setDifficulty, { args: `i:${difficultyId}` });
    await call(T.hud, T.difficultyChanged);
    let took = false;
    for (let i = 0; i < 20 && !took; i++) {
      await sleep(300);
      took = (await onMap()) === difficultyId;
    }
    if (!took) {
      console.log(`the map did not switch to ${wantDifficulty} (${difficultyId})`);
      process.exit(1);
    }
    console.log(`switched the map to ${wantDifficulty}`);
  }

  // Boss floors take a slot of their own list, so the regular slot index runs
  // behind the floor number; guess from that, then verify by the game's own
  // label, then scan when the guess misses (rotation moves things).
  let hit = null;
  // A boss floor sits in the boss list, at its own index (floor 90 = the
  // ninth boss) — never among the regular slots.
  if (floor % T.floorsPerBoss === 0) {
    const p = await probeSlot(floor / T.floorsPerBoss - 1, T.bossSlots);
    if (p?.floor === floor) hit = p;
  }
  const guess = Math.max(0, floor - 1 - Math.floor((floor - 1) / T.floorsPerBoss));
  for (const slot of hit ? [] : [guess, guess - 1, guess + 1]) {
    const p = slot >= 0 ? await probeSlot(slot) : null;
    if (p?.floor === floor) {
      hit = p;
      break;
    }
  }
  if (!hit) {
    for (let slot = 0; slot < T.mapSlotCount && !hit; slot++) {
      const p = await probeSlot(slot);
      if (p?.floor === floor) hit = p;
    }
  }
  if (!hit) throw new Error(`floor ${floor} is not on the map`);
  console.log(`floor ${floor} = ${hit.root}/${hit.slot}, stage ${hit.stageId}`);

  const click = await get("/ui-invoke", {
    object: `${hit.root}/${hit.slot}`,
    method: T.slotClick,
  });
  if (click.error) throw new Error(`click: ${click.error}`);
  if (!(await waitFor(PICKER))) throw new Error("the champion picker did not open");
}

await boxesOff(PICKER);
const { ids, own } = await squadOf(PICKER);
console.log(`starting with ${ids.join(",")}`);
// The picker remembers the Saved Team last chosen, and a start with other
// champions is refused (`HeroesAiPreset_InvalidHeroIds`): take it off before
// starting with --ids, as the app's `settle_saved_teams` does (SSOT
// `arena.savedTeams`). The picker's own squad keeps it, and its instructions.
if (own) {
  const cleared = await call(PICKER, S.arena.savedTeams.select, { argInts: "" });
  if (cleared.error) console.log(`saved team left on the picker: ${cleared.error}`);
}
await startManual(PICKER, ids);
