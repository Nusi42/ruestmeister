#!/usr/bin/env node
// Enters a clan-boss fight at a named tier and starts it in MANUAL mode —
// the probing rig's way into a Chimera or Hydra after a game restart. The
// key is only spent when the RESULT is accepted (MEMORY.md), so a fight
// started here and given up, or a game killed mid-fight, costs nothing;
// the Demon Lord is the exception and is refused below.
//
//   node scripts/clan-boss.mjs --yes --boss chimera --difficulty UltraNightmare [--ids 1,2,3] [--port N]
//   node scripts/clan-boss.mjs --yes --boss hydra --difficulty Nightmare
//
// It STARTS A FIGHT on the live account, so it asks first: without --yes it
// refuses and does nothing. The bridge is read-only by default (CLAUDE.md)
// and this is one of the few exceptions.
//
// The route (SSOT clanBoss._screenComment, probed live): the
// boss's own transition → the boss screen → the tier's row, by the boss's
// enum VALUE → its start button → the picker: every play-itself box
// cleared, StartBattle(ids) → the HUD → the in-fight Auto flag toggled off.
//
// Every game path comes from shared/game-surface.json.

import { arg, bridgeGet as get, confirmWrite } from "./bridge-port.mjs";
import {
  S,
  boxesOff,
  call,
  clearTheWay,
  fieldOf,
  i32,
  inspect,
  open,
  openByTransition,
  squadOf,
  startManual,
  waitFor,
} from "./lib/fight-start.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const CB = S.clanBoss;

const bossKey = arg("boss", "chimera") ?? "chimera";
const boss = CB.bosses[bossKey];
if (!boss)
  throw new Error(`unknown boss '${bossKey}' — one of ${Object.keys(CB.bosses).join(", ")}`);
if (bossKey === "demonLord")
  throw new Error("the Demon Lord's result cannot be dismissed — its key would be spent");
const tierKey = arg("difficulty", "") ?? "";
const tier = boss.difficulties[tierKey];
if (!tier)
  throw new Error(
    `--difficulty must be one of ${Object.keys(boss.difficulties).join(", ")} for ${boss.label}`,
  );
const PICKER = S.heroesSelection.dialogs[bossKey];
if (!PICKER) throw new Error(`no champion picker known for ${boss.label}`);
confirmWrite(`starting ${boss.label} ${tier.name}`);

await clearTheWay();

if (!(await open(PICKER))) {
  // A boss screen left open for ANOTHER boss stays on it — the transition
  // does nothing to an open screen (SSOT clanBoss.screen._enemyTypeComment).
  // Close it first.
  const shown = await inspect(CB.enemiesDialog, CB.screen.battlePath);
  if (!shown.error && i32(shown, CB.screen.enemyType) !== boss.enemyType) {
    await call(CB.enemiesDialog, CB.screen.close);
    for (let i = 0; i < 20 && (await open(CB.enemiesDialog)); i++) await sleep(250);
  }
  if (!(await open(CB.enemiesDialog)))
    await openByTransition(boss.transition, CB.enemiesDialog, `${boss.label}'s screen`);
  // The tier's row, by the boss's own enum value — never by position.
  const rows = await get("/context-inspect-many", {
    dialog: CB.enemiesDialog,
    paths: `${CB.screen.rowsPath}/#*`,
  });
  const row = Object.entries(rows.results ?? {}).find(
    ([, d]) => fieldOf(d, CB.screen.rowId)?.i64 === tier.value,
  )?.[0];
  if (!row) throw new Error(`${tier.name} is not on ${boss.label}'s screen`);
  const pick = await call(CB.enemiesDialog, CB.screen.rowClick, { path: row });
  if (pick.error) throw new Error(`pick ${tier.name}: ${pick.error}`);
  await sleep(300);
  const start = await call(CB.enemiesDialog, CB.screen.start, { path: CB.screen.battlePath });
  if (start.error) throw new Error(`start: ${start.error}`);
  if (!(await waitFor(PICKER))) throw new Error("the champion picker did not open");
}

await boxesOff(PICKER);
const { ids } = await squadOf(PICKER);
console.log(`starting ${boss.label} ${tier.name} with ${ids.join(",")}`);

// The game's error box can come up instead of the HUD: the server refusing
// the start (a given-up fight of ANOTHER boss leaves its region open, SSOT
// clanBoss._giveUpComment). Its Re-log in brings the client back at the
// village; run again after that.
const MB = S.ui.messageBox;
await startManual(PICKER, ids, async () => {
  if (!(await open(MB.objectName))) return;
  const buttons = [];
  for (let b = 0; b < 4; b++) {
    const t = await inspect(MB.objectName, `${MB.buttonsPath}/#${b}/${MB.buttonTextPath}`);
    if (t.error) break;
    buttons.push(t.string ?? "");
  }
  const relog = buttons.findIndex((b) => MB.labels.relog.includes(b.trim()));
  if (relog >= 0) {
    await call(MB.objectName, MB.buttonClickMethod, { path: `${MB.buttonsPath}/#${relog}` });
    console.log(
      `the game refused the start and was re-logged (${buttons.join(" | ")}) — run again once it is back`,
    );
    process.exit(1);
  }
});
