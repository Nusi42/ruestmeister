#!/usr/bin/env node
// WHEN does the running MANUAL fight take a command? The recorder behind the
// battle plan's cast timing: every `--poll` ms it reads the readiness signals
// in ONE bridge hop — the HUD's waiting flag, the generator's, its
// CanHandleGeneratedCommand gate (SSOT battle.hud._generatorCanHandleComment:
// the one that follows the turn's animation), the turn counter, Auto and the
// acting champion's skill bar by skill type id (a Mythical's second body) — and
// prints a line each time any of them changes, stamped in ms since start,
// beside the engine's applied-command capture (SSOT battle.events — the one
// proof a command was applied). To try a new candidate, add a line to `read`.
//
//   node scripts/battle-ready.mjs [--poll 50] [--port N]            # watch only
//   node scripts/battle-ready.mjs --cast 2 --gate can --yes          # and cast
//
// `--cast N` plays up to N allied turns with the acting champion's A1 at the
// first target the game accepts (GetAcceptableTargets), ONE send per turn,
// never a resend: a cast that is not applied ends the run and says so. The
// gate decides WHEN each cast goes out after the previous apply:
//   can      the generator's CanHandleGeneratedCommand reads true (default)
//   turns    the HUD's turn counter moved since the previous apply
//   delay:MS a fixed MS after the previous apply
//   none     as soon as the HUD waits for input (the dropped-cast case)
// It PLAYS the live fight, so it asks first: `--cast` without `--yes`
// refuses and does nothing. Every game path comes from shared/game-surface.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeFetch, bridgePort, confirmWrite } from "./bridge-port.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const B = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8")).battle;
const H = B.hud;
const BASE = `http://localhost:${bridgePort()}`;
const POLL = Number(arg("poll", "50"));
const CASTS = Number(arg("cast", "0"));
const GATE = arg("gate", "can");
if (CASTS > 0) confirmWrite(`casting ${CASTS} turn${CASTS === 1 ? "" : "s"} of the live fight`);
const t0 = Date.now();
const stamp = () => String(Date.now() - t0).padStart(6);

const q = (params) =>
  Object.entries(params)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
const inspectLine = (path) => `/context-inspect?${q({ dialog: B.dialog, path })}`;
const callLine = (path, method, extra = {}) =>
  `/context-call?${q({ dialog: B.dialog, path, method, ...extra })}`;
async function batch(lines) {
  const r = await bridgeFetch(`${BASE}/batch`, { method: "POST", body: lines.join("\n") });
  const body = await r.json();
  if (body.error) throw new Error(`batch: ${body.error}`);
  return body.results;
}
const i32 = (dump, name) => (dump?.fields ?? []).find((f) => f.name === name)?.i32 ?? 0;
const flag = (dump, name) => (i32(dump, name) & 0xff) !== 0;
const ret = (reply) => reply?.returned?.bool ?? null;

/** The applied-command capture of the battle on screen: `next` is the mark. */
async function events(from) {
  const u = `${BASE}/battle-events?${q({ from, dialog: B.dialog, path: B.record.processorPath })}`;
  return (await bridgeFetch(u)).json();
}

/** One hop: every readiness candidate at once. */
async function read() {
  // The skill bar's items go LAST: a batch stops at its first error, and
  // the index past the acting champion's last skill is one.
  const [root, gen, can, turns, state, ...items] = await batch([
    inspectLine(null),
    inspectLine(H.generatorPath),
    callLine(H.generatorPath, H.generatorCanHandle),
    inspectLine(H.turnsPath),
    inspectLine(H.statePath),
    ...[0, 1, 2, 3, 4, 5].map((i) => inspectLine(`${H.activeSkillsPath}/#${i}/${H.skillData}`)),
  ]);
  if (root?.error) throw new Error(root.error);
  return {
    waiting: flag(root, H.waitingForInput),
    genWaiting: flag(gen, H.generatorWaiting),
    can: ret(can),
    turns: i32(turns, H.currentTurns),
    auto: flag(state, H.isAutoBattle),
    // The acting champion's skill bar by skill type id (its SkillData), "!"
    // after one the HUD marks blocked — what the plan's target, cooldown
    // and blocked checks look a skill up in.
    bar: items
      .filter((d) => d && !d.error && d.fields)
      .map((d) => `${i32(d, H.skillDataTypeId)}${flag(d, H.skillDataBlocked) ? "!" : ""}`),
  };
}

/** The acting champion's A1 target the game accepts first, and the hero id. */
async function a1Target() {
  const hold = "readyTargets";
  const data = `${H.activeSkillsPath}/#0/${H.skillData}`;
  const [, dict, active] = await batch([
    callLine(H.modePath, H.methods.acceptableTargets, { args: `dp:${B.dialog}|${data}`, hold }),
    `/context-inspect?${q({ dialog: `@held:${hold}`, decodeCells: "1" })}`,
    inspectLine(`${B.statePath}/${B.state.activeHero}`),
    `/held?${q({ drop: hold })}`,
  ]);
  const targets = (dict?.dict?.entries ?? []).map((e) => e.key?.m_value).filter((v) => v != null);
  return { targets, activeHero: i32(active, B.hero.id), data };
}

/** The two taps (SSOT battle.hud.methods._castComment): select the skill on
 *  the HUD, then the target on the mode. False from the first = the game
 *  refused the skill, and nothing more is sent. */
async function cast(target, data) {
  const took = await (
    await bridgeFetch(
      `${BASE}${callLine(null, H.methods.trySelectSkill, { args: `dp:${B.dialog}|${data}` })}`,
    )
  ).json();
  if (took?.returned !== true) return false;
  await bridgeFetch(`${BASE}${callLine(H.modePath, H.methods.trySelectTarget, { arg: target })}`);
  return true;
}

let mark = (await events(Number.MAX_SAFE_INTEGER)).next;
if (mark == null) throw new Error("the applied-command hook is not installed (run the app once)");
let last = null;
let lastApplyAt = null; // ms since start of the last apply seen
let turnsAtApply = null;
let sent = 0;
let pending = false; // a cast was sent and not yet seen applied
let pendingAt = 0;
console.log(`watching every ${POLL} ms · mark ${mark} · gate ${GATE} · casts ${CASTS}`);

for (;;) {
  const tick = Date.now();
  let r;
  try {
    r = await read();
  } catch (e) {
    console.log(`${stamp()} no battle HUD (${e.message}) — done`);
    break;
  }
  const ev = await events(mark);
  const applied = (ev.events ?? []).filter((e) => e.seq >= mark);
  for (const e of applied) {
    lastApplyAt = Date.now() - t0;
    turnsAtApply = r.turns;
    console.log(
      `${stamp()} APPLIED seq ${e.seq}${pending ? ` (${lastApplyAt - pendingAt} ms after the send)` : " (not ours)"}`,
    );
    pending = false;
  }
  if (applied.length) mark = ev.next;
  const line = JSON.stringify(r);
  if (line !== last) {
    console.log(`${stamp()} ${line}`);
    last = line;
  }
  if (pending && Date.now() - t0 - pendingAt > 10_000) {
    console.log(`${stamp()} the cast was NOT applied in 10 s — dropped. Done, no resend.`);
    break;
  }
  if (!pending && sent < CASTS && r.waiting && !r.auto) {
    const since = lastApplyAt == null ? Infinity : Date.now() - t0 - lastApplyAt;
    const open =
      GATE === "none" ||
      (GATE === "can" && r.can === true) ||
      (GATE === "turns" && (turnsAtApply == null || r.turns > turnsAtApply)) ||
      (GATE.startsWith("delay:") && since >= Number(GATE.slice(6)));
    if (open) {
      const { targets, activeHero, data } = await a1Target();
      if (!targets.length) {
        console.log(`${stamp()} A1 has no acceptable target — not casting`);
        break;
      }
      pendingAt = Date.now() - t0;
      if (!(await cast(targets[0], data))) {
        console.log(`${stamp()} the game did not take A1 — not casting`);
        break;
      }
      sent++;
      pending = true;
      console.log(
        `${stamp()} SENT cast ${sent}: hero ${activeHero} A1 → ${targets[0]} (${since === Infinity ? "no apply seen yet" : `${since} ms after the last apply`}, turns ${r.turns})`,
      );
    }
  }
  if (sent >= CASTS && !pending && CASTS > 0) {
    // Keep watching one more turn's worth so the post-apply signals show.
    if (lastApplyAt != null && Date.now() - t0 - lastApplyAt > 6000) break;
  }
  await sleep(Math.max(0, POLL - (Date.now() - tick)));
}
