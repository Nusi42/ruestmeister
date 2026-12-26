#!/usr/bin/env node
// The running fight at a glance — READ-ONLY. Both teams with HP, turn meter,
// turn counts and each unit's exact kit (cooldowns), then the tail of the
// engine's command log. The first thing to run when a probe and the screen
// seem to disagree.
//
//   node scripts/battle-peek.mjs [--port N] [--commands 8]
//
// Every game path comes from shared/game-surface.json (SSOT).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeGet, bridgeRead } from "./bridge-port.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const B = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8")).battle;
const TAIL = Number(arg("commands", "8"));

const inspect = (path) => bridgeRead("/context-inspect", { dialog: B.dialog, path });
const fields = (dump) => Object.fromEntries((dump.fields ?? []).map((f) => [f.name, f]));
const i32 = (dump, name) => fields(dump)[name]?.i32 ?? 0;
const bool = (dump, name) => (i32(dump, name) & 0xff) !== 0;
const fixed = (dump, name) => (fields(dump)[name]?.i64 ?? 0) / B.fixedScale;
const size = (dump) => i32(dump, "_size");

const skillNames = await bridgeGet("/skill-names");
const heroNames = await bridgeGet("/hero-names");

let state;
try {
  state = await inspect(B.statePath);
} catch (e) {
  console.log(`no fight: ${e.message}`);
  process.exit(0);
}
const hud = fields(await inspect(B.hud.statePath));
console.log(
  `turn ${i32(state, B.state.currentTurn)} · round ${i32(state, B.state.currentRound)} · ticks ${i32(state, B.record.ticksField)} · finished ${bool(state, B.state.battleFinished)} · auto ${(hud[B.hud.isAutoBattle]?.i32 ?? 0) & 0xff}`,
);

for (const team of B.state.teams) {
  const heroes = `${B.statePath}/${team}/${B.state.heroesField}`;
  const n = size(await inspect(heroes));
  console.log(`--- ${team} (${n})`);
  for (let i = 0; i < n; i++) {
    const h = await inspect(`${heroes}/#${i}`);
    const hs = await inspect(`${heroes}/#${i}/${B.hero.heroState}`);
    const typeId = i32(h, B.hero.typeId);
    const name = heroNames[typeId]?.name ?? `type ${typeId}`;
    const flags = B.heroState.flags.filter((f) => bool(hs, f)).join(",");
    console.log(
      `#${i} id=${i32(h, B.hero.id)} ${name} L${i32(h, B.hero.level)} hp=${fixed(h, B.hero.health).toFixed(0)} taken=${fixed(h, B.hero.damageTaken).toFixed(0)} tm=${fixed(h, B.hero.stamina).toFixed(1)} turns=${i32(h, B.hero.turnCount)}${flags ? ` [${flags}]` : ""}`,
    );
    // The engine's kit-only list is NULL on some units (Siegfrund, live)
    // — no kit line then, not a failed peek.
    const kit = `${heroes}/#${i}/${B.hero.kitSkills}`;
    const kn = await inspect(kit).then(size, () => 0);
    const parts = [];
    for (let j = 0; j < kn; j++) {
      const sk = await inspect(`${kit}/#${j}`);
      const id = i32(sk, B.skill.typeId);
      parts.push(
        `${skillNames[id] ?? id} ${i32(sk, B.skill.cooldown)}/${i32(sk, B.skill.maxCooldown)}`,
      );
    }
    if (parts.length) console.log(`      ${parts.join(" · ")}`);
  }
}

const commands = `${B.record.processorPath}/${B.record.recordField}/${B.record.commandsField}`;
const total = size(await inspect(commands));
console.log(`--- commands: ${total}`);
for (let i = Math.max(0, total - TAIL); i < total; i++) {
  const c = await inspect(`${commands}/#${i}`);
  let line = `#${i} type=${i32(c, "Type")}`;
  try {
    const sc = await inspect(`${commands}/#${i}/${B.record.skillCommand}`);
    const p = await inspect(
      `${commands}/#${i}/${B.record.skillCommand}/${B.record.command.producer}`,
    );
    const t = await inspect(
      `${commands}/#${i}/${B.record.skillCommand}/${B.record.command.target}`,
    );
    const sid = i32(sc, B.record.command.skillTypeId);
    line += ` ${skillNames[sid] ?? sid} by hero ${i32(p, B.record.target.heroId)} → hero ${i32(t, B.record.target.heroId)}`;
  } catch {
    line += " (no skill command)";
  }
  console.log(line);
}
