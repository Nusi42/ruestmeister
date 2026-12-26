#!/usr/bin/env node
// The champion picker of whatever fight mode is open — read it, or field a
// NAMED squad in it. It never starts a battle.
//
//   node scripts/squad-picker.mjs                    which picker is open + its squad
//   node scripts/squad-picker.mjs --roster           every selectable row (id, name, state)
//   node scripts/squad-picker.mjs --roster --find Mikage
//   node scripts/squad-picker.mjs --set <id>,<id>,<id>,<id>
//   node scripts/squad-picker.mjs --set … --dry-run  print the plan, touch nothing
//
// WHY NOT StartBattle(int[]). That call takes a squad and starts the fight in
// one step, which is the right thing for a run but the wrong thing for
// *preparing* one: nothing is visible or checkable before the fight is already
// on. This walks the picker the way a player does, so the squad can be read
// back and the battle button left alone.
//
// THE SAVED-TEAM WARNING is handled, not dodged. A squad loaded from a Saved
// Team raises a modal on its first edit and BLOCKS hero clicks until it is
// answered — press Ok and the edit lands, dismiss it and the edit is discarded
// while the picker looks unchanged. `--set` therefore checks the picker's own
// predicate before each edit and presses Ok when it is raised, which unlinks
// the squad from the Saved Team (local to this picker; the saved team itself
// is untouched).
//
// Every dialog name, path and label comes from shared/game-surface.json (SSOT).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg as rawArg, bridgeGet as get } from "./bridge-port.mjs";
import { readBox, press } from "./message-box.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SURFACE = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const HS = SURFACE.heroesSelection;
const PICK = HS.picking;
const WARN = HS.savedTeamWarning;
const STATE_NAME = Object.fromEntries(Object.entries(PICK.states).map(([k, v]) => [v, k]));

// Flag absent -> null; flag present without a value -> "".
const arg = (name) => (process.argv.includes(`--${name}`) ? rawArg(name, "") : null);

/** The picker on screen, or null. Probing beats navigating: this acts on the
 *  fight the user already opened. */
async function openPicker() {
  for (const [mode, dialog] of Object.entries(HS.dialogs)) {
    const d = await get("/context-inspect", { dialog, path: "" });
    if (!d.error) return { mode, dialog };
  }
  return null;
}

const inspect = (dialog, path) => get("/context-inspect", { dialog, path });
const call = (dialog, path, method) => get("/context-call", { dialog, path, method });

const field = (dump, name) => dump.fields?.find((f) => f.name === name) ?? null;

async function selectedIds(dialog) {
  const r = await call(dialog, "", HS.selectedHeroIds);
  if (r.error) throw new Error(r.error);
  return r.returned?.values ?? [];
}

/** Every row the picker offers, in its own order — the id space `--set` takes.
 *
 *  Bounded: this is three HTTP round-trips per row, and a picker showing an
 *  unfiltered collection on a large account would otherwise walk for minutes.
 *  Narrow it with the game's own filter rather than raising the cap. */
const MAX_ROWS = 400;

async function roster(dialog) {
  const rows = [];
  for (let i = 0; i < MAX_ROWS; i++) {
    const row = await inspect(dialog, `${PICK.rows}/#${i}`);
    if (row.error) break;
    const [avatar, name] = await Promise.all([
      inspect(dialog, `${PICK.rows}/#${i}/${PICK.rowAvatarPath}`),
      inspect(dialog, `${PICK.rows}/#${i}/${PICK.rowHeroNamePath}`),
    ]);
    const state = field(row, PICK.rowStateField)?.i32;
    rows.push({
      index: i,
      id: field(avatar, PICK.rowHeroIdField)?.i32 ?? null,
      name: name.string ?? "",
      state: STATE_NAME[state] ?? state,
    });
  }
  if (rows.length === MAX_ROWS)
    console.log(
      `(stopped at ${MAX_ROWS} rows — filter the picker if the champion you want is past that)`,
    );
  return rows;
}

async function needsWarning(dialog) {
  const r = await call(dialog, WARN.squadPath, WARN.needsWarning);
  return r.returned?.bool === true;
}

/** One toggle on one row, with the Saved-Team modal answered the way the
 *  caller meant it: the edit must LAND, so the box gets Ok, never the cross.
 *
 *  A refusal is reported, never retried — a retry while the box is up is
 *  swallowed by the picker and reads as "nothing happened". */
async function toggleRow(dialog, row) {
  const expectBox = await needsWarning(dialog);
  const r = await call(dialog, `${PICK.rows}/#${row.index}`, PICK.rowToggle);
  if (r.error) throw new Error(`row #${row.index}: ${r.error}`);
  await sleep(400);

  const box = await readBox();
  if (box) {
    console.log(
      `  saved-team warning: ${JSON.stringify(box.title)} — pressing ${WARN.proceedLabel}`,
    );
    console.log(`  pressed ${JSON.stringify(await press(WARN.proceedLabel))}`);
    await sleep(600);
  } else if (expectBox) {
    console.log("  (warning was expected but did not appear — the squad may already be unlinked)");
  }
}

async function setSquad(dialog, wanted, dryRun) {
  const rows = await roster(dialog);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = wanted.filter((id) => !byId.has(id));
  if (missing.length)
    throw new Error(
      `not offered by this picker: ${missing.join(", ")} — run --roster to see the ids`,
    );

  const have = await selectedIds(dialog);
  const remove = have.filter((id) => !wanted.includes(id));
  const add = wanted.filter((id) => !have.includes(id));

  // Remove FIRST, always: a full squad reports every unpicked row as
  // `disabled`, so an add-then-remove order silently does nothing.
  console.log(`squad now  ${have.join(", ") || "(empty)"}`);
  console.log(`remove     ${remove.join(", ") || "(none)"}`);
  console.log(`add        ${add.join(", ") || "(none)"}`);
  if (dryRun) return console.log("\n--dry-run: nothing touched");

  for (const id of remove) {
    console.log(`- ${id} ${byId.get(id)?.name ?? ""}`);
    await toggleRow(dialog, byId.get(id));
  }
  for (const id of add) {
    console.log(`+ ${id} ${byId.get(id).name}`);
    await toggleRow(dialog, byId.get(id));
  }

  const got = await selectedIds(dialog);
  const ok = got.length === wanted.length && wanted.every((id) => got.includes(id));
  console.log(
    `\nsquad is   ${got.join(", ") || "(empty)"}  ${ok ? "— as asked" : "— DOES NOT MATCH"}`,
  );
  if (!ok) process.exitCode = 1;
}

const picker = await openPicker();
if (!picker) {
  console.log("no champion picker is open — open one in the game first");
  process.exit(0);
}
console.log(`picker     ${picker.dialog}  (${picker.mode})`);

const set = arg("set");
if (set !== null) {
  await setSquad(
    picker.dialog,
    set
      .split(",")
      .map((s) => Number(s.trim()))
      .filter(Boolean),
    process.argv.includes("--dry-run"),
  );
} else if (process.argv.includes("--roster")) {
  const find = arg("find");
  for (const r of await roster(picker.dialog))
    if (!find || r.name.toLowerCase().includes(find.toLowerCase()))
      console.log(
        `#${String(r.index).padStart(3)}  ${String(r.id).padStart(7)}  ${r.state.toString().padEnd(9)}  ${r.name}`,
      );
} else {
  console.log(`squad      ${(await selectedIds(picker.dialog)).join(", ") || "(empty)"}`);
  console.log(
    `savedTeam  ${(await needsWarning(picker.dialog)) ? "yes — the first edit raises the ATTENTION box" : "no"}`,
  );
}
