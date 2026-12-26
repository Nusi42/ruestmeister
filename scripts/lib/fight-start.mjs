// What the scripts that start a fight share (`clan-boss.mjs`,
// `doom-tower.mjs`): reading and calling a dialog, clearing the way to the
// map, a picker with every play-itself box off, and the wait for the HUD with
// Auto off.
//
// Every game path comes from shared/game-surface.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { arg, bridgeGet as get } from "../bridge-port.mjs";
import { setTimeout as sleep } from "node:timers/promises";

export const S = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "shared", "game-surface.json"), "utf8"),
);
const HS = S.heroesSelection;
const B = S.battle;

export const inspect = (dialog, path) => get("/context-inspect", { dialog, path });
export const call = (dialog, method, extra = {}) =>
  get("/context-call", { dialog, method, ...extra });
export const fieldOf = (dump, name) => (dump.fields ?? []).find((f) => f.name === name);
export const i32 = (dump, name) => fieldOf(dump, name)?.i32 ?? 0;
export const open = async (dialog) => !(await inspect(dialog, null)).error;
export const waitFor = async (dialog, tries = 30) => {
  for (let i = 0; i < tries; i++) {
    if (await open(dialog)) return true;
    await sleep(500);
  }
  return false;
};

/** Opens a screen through its transition (a key of
 *  `navigation.transitions.targets`) and waits for its dialog. */
export async function openByTransition(target, dialog, label) {
  const tr = S.navigation.transitions;
  const r = await get("/call-new", {
    type: `${tr.namespace}.${tr.targets[target]}`,
    method: tr.actionMethod,
    args: "n:",
  });
  if (r.error) throw new Error(`could not open ${label}: ${r.error}`);
  if (!(await waitFor(dialog))) throw new Error(`${label} did not open`);
}

/** Ends the script while a fight is running, and closes a result screen the
 *  last fight left up: it sits over the map, and the game's own Close walks
 *  away from it WITHOUT accepting (a clan boss's key stays). Recognised by
 *  shape (SSOT battle.finish). */
export async function clearTheWay() {
  if (await open(B.dialog)) {
    console.log("a fight is already running — give it up or finish it first");
    process.exit(1);
  }
  for (const v of (await get("/views", {})).views ?? []) {
    const ctx = v.context ?? "";
    if (ctx.startsWith(B.finish.contextPrefix) && ctx.endsWith(B.finish.contextSuffix)) {
      await call(v.name, S.dungeon.finish.close);
      await sleep(1500);
    }
  }
}

/** Every box that would make the fight play itself, off — read first, so a
 *  picker that lacks one is skipped, never crashed at. */
export async function boxesOff(picker) {
  for (const box of HS.unattended) {
    const r = await call(picker, box.read, { path: box.path });
    if (r.error) continue;
    await call(picker, box.set, { path: box.path, arg: "false" });
  }
  await call(picker, HS.autoBattle.set, { path: HS.autoBattle.path, arg: "false" });
  const quick = await call(picker, HS.quickBattle.read, { path: HS.quickBattle.path });
  if (!quick.error && quick.returned?.bool === true) {
    await call(picker, HS.quickBattle.toggle, { path: HS.quickBattle.path });
  }
}

/** The champions to start with: `--ids` (`own`), else the picker's squad. */
export async function squadOf(picker) {
  const asked = (arg("ids", "") ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => n > 0);
  const own = asked.length > 0;
  const ids = own
    ? asked
    : ((await inspect(picker, S.dungeon.picking.selectedIdsPath)).values ?? []);
  if (!ids.length) throw new Error("no champions selected on the picker — pass --ids");
  return { ids, own };
}

/** Starts the fight with `ids`, waits for the HUD and toggles its Auto flag
 *  off (it is remembered across fights). The optional "no aura" confirmation
 *  sits between; `onWait` is asked once per round for what else can. */
export async function startManual(picker, ids, onWait = async () => {}) {
  const started = await call(picker, HS.startBattleWith, { argInts: ids.join(",") });
  if (started.error) throw new Error(`start: ${started.error}`);
  for (let i = 0; i < 60; i++) {
    if (await open(S.dungeon.confirm.noAura)) {
      await call(S.dungeon.confirm.noAura, S.dungeon.confirm.continueMethod);
    }
    await onWait();
    // The HUD is UP once its state carries the Auto field at all — the field's
    // PRESENCE, never its value: `fieldOf` hands back the descriptor, which is
    // truthy whenever the field exists, so testing it for truth would read
    // "the HUD is here" as "Auto is on". The flag's own reading is `readAuto`.
    const st = await inspect(B.dialog, B.hud.statePath);
    if (!st.error && fieldOf(st, B.hud.isAutoBattle) !== undefined) break;
    await sleep(250);
  }
  const readAuto = async () =>
    (i32(await inspect(B.dialog, B.hud.statePath), B.hud.isAutoBattle) & 0xff) !== 0;
  for (let i = 0; i < 4 && (await readAuto()); i++) {
    await call(B.dialog, B.hud.methods.changeMode);
    await sleep(250);
  }
  console.log(`fight is up, auto ${(await readAuto()) ? "STILL ON" : "off"}`);
}
