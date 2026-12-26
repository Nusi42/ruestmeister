#!/usr/bin/env node
// A SHADOW of the running fight: a second engine instance built from a clone
// of the live Setup, replayed through the live record to the present turn,
// so a candidate move can be applied to IT and the engine's own results read
// — without touching the fight (BACKLOG B1b; SSOT battle._shadowComment).
//
//   node scripts/battle-shadow.mjs cast                   build + replay, then diff the boards and the RNG
//   node scripts/battle-shadow.mjs try --default           cast, then the engine's default command for the active hero
//   node scripts/battle-shadow.mjs try --ai                the next move as the game itself picks it: its AI for an enemy, its
//                                                          Auto for a unit of ours (the same generator, verified live)
//   node scripts/battle-shadow.mjs try --skill TYPEID --target ID   cast, then the active hero's skill TYPEID on hero ID
//   node scripts/battle-shadow.mjs peek                    the shadow's board beside the live one
//   node scripts/battle-shadow.mjs drop                    release the shadow
//     --upto N               replay only the first N recorded commands (the shadow stops before command N)
//     --collect true|false   the processor ctor's third argument (default false)
//     --no-cast              `try` on the shadow as it stands (it has moved past the fight)
//
// The bridge primitives: `hold=` keeps a call's product by name, `@held:NAME`
// reads it as a walker root, `dp:ROOT|PATH` hands a view-layer object to a
// constructor or method, `/call-held` calls a method on a held object. A
// held processor's commands never reach the battle-event ring (the recorder
// reads that as the live fight). Every game path comes from
// shared/game-surface.json.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatPhases, loadNames, many, readResults } from "./battle-results.mjs";
import { arg, bridgeGet as get } from "./bridge-port.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const S = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const B = S.battle;
const SH = B.shadow;
const E = B.events;
const HUD = B.dialog;
const PROC = B.record.processorPath;
// The state and the setup sit under the processor's context on the live one
// and on the shadow alike — the same tail, off a different root.
const STATE_REL = B.statePath.slice(PROC.length + 1);
const SETUP_REL = B.setup.path.slice(PROC.length + 1);
const COMMANDS = `${PROC}/${B.record.recordField}/${B.record.commandsField}`;
const NAMES = {
  setup: "shadow-setup",
  proc: "shadow",
  start: "shadow-start",
  cmd: "shadow-cmd",
  results: "shadow-results",
  ctx: "shadow-ctx",
  dm: "shadow-dm",
  gen: "shadow-gen",
  action: "shadow-action",
  state: "shadow-state",
};
const SHADOW = `@held:${NAMES.proc}`;

const must = (r, what) => {
  if (r.error) throw new Error(`${what}: ${r.error}`);
  if (r.holdError) throw new Error(`${what}: ${r.holdError}`);
  return r;
};
const fieldOf = (dump, name) => (dump?.fields ?? []).find((f) => f.name === name);
const i32 = (dump, name) => fieldOf(dump, name)?.i32 ?? 0;
const bool = (dump, name) => (i32(dump, name) & 0xff) !== 0;
const fixed = (dump, name) => (fieldOf(dump, name)?.i64 ?? 0) / B.fixedScale;
const size = (dump) => i32(dump, "_size");

async function hudOpen() {
  const r = await get("/context-inspect", { dialog: HUD, path: B.hud.statePath });
  return !r.error;
}

/** One side's board: the state's counters, its RNG, and every unit with its
 *  kit — read the same way off the live root and the shadow root. */
async function readBoard(root, stateRel) {
  const st = await get("/context-inspect", { dialog: root, path: stateRel });
  must(st, `${root} state`);
  const rnd = await get("/context-inspect", {
    dialog: root,
    path: `${stateRel}/${SH.randomField}`,
  });
  const active = await get("/context-inspect", {
    dialog: root,
    path: `${stateRel}/${B.state.activeHero}`,
  });
  const board = {
    playerTeam: B.state.teams[bool(st, B.state.isPlayerTeamFirst) ? 0 : 1],
    turn: i32(st, B.state.currentTurn),
    round: i32(st, B.state.currentRound),
    ticks: i32(st, B.record.ticksField),
    finished: bool(st, B.state.battleFinished),
    active: active.error ? null : i32(active, B.hero.id),
    // The RNG's words are 4-byte fields: read them as such, or the 8-byte
    // read spans into the neighbour and two equal generators look different.
    random: Object.fromEntries(
      (rnd.fields ?? [])
        .filter((f) => f.type !== "Fixed")
        .map((f) => [f.name, /64|Fixed/.test(f.type) ? f.i64 : f.i32 >>> 0]),
    ),
    units: [],
  };
  for (const team of B.state.teams) {
    const heroes = `${stateRel}/${team}/${B.state.heroesField}`;
    const n = size(await get("/context-inspect", { dialog: root, path: heroes }));
    const paths = [];
    // The kit is read off the engine's FULL skill list by its flag — the
    // kit-only list is a client cache (SSOT battle.skill._isHeroSkillComment)
    // and a pure-engine shadow never fills it.
    for (let i = 0; i < n; i++) paths.push(`${heroes}/#${i}`, `${heroes}/#${i}/${B.hero.skills}`);
    const dumps = await many(get, root, paths);
    const skillPaths = [];
    for (let i = 0; i < n; i++) {
      const kn = size(dumps[`${heroes}/#${i}/${B.hero.skills}`]);
      for (let j = 0; j < kn; j++) skillPaths.push(`${heroes}/#${i}/${B.hero.skills}/#${j}`);
    }
    const skills = await many(get, root, skillPaths);
    for (let i = 0; i < n; i++) {
      const h = dumps[`${heroes}/#${i}`];
      if (!h) continue;
      const kit = [];
      const skillPathById = {};
      for (let j = 0; ; j++) {
        const path = `${heroes}/#${i}/${B.hero.skills}/#${j}`;
        const sk = skills[path];
        if (!sk) break;
        skillPathById[i32(sk, B.skill.typeId)] = path;
        if (!bool(sk, B.skill.isHeroSkill)) continue;
        kit.push(
          `${i32(sk, B.skill.typeId)}:${i32(sk, B.skill.cooldown)}/${i32(sk, B.skill.maxCooldown)}`,
        );
      }
      board.units.push({
        team,
        index: i,
        path: `${heroes}/#${i}`,
        id: i32(h, B.hero.id),
        typeId: i32(h, B.hero.typeId),
        hp: Math.round(fixed(h, B.hero.health)),
        taken: Math.round(fixed(h, B.hero.damageTaken)),
        tm: Math.round(fixed(h, B.hero.stamina) * 10) / 10,
        turns: i32(h, B.hero.turnCount),
        kit,
        skillPathById,
      });
    }
  }
  return board;
}

/** Prints both boards line by line and says where they differ. */
function diffBoards(live, shadow, heroNames) {
  let mismatches = 0;
  const line = (label, a, b) => {
    const same = JSON.stringify(a) === JSON.stringify(b);
    if (!same) mismatches++;
    console.log(
      `${same ? "  " : "!!"} ${label.padEnd(28)} live=${JSON.stringify(a)} shadow=${JSON.stringify(b)}`,
    );
  };
  line(
    "turn/round/ticks/finished",
    [live.turn, live.round, live.ticks, live.finished],
    [shadow.turn, shadow.round, shadow.ticks, shadow.finished],
  );
  line("active hero", live.active, shadow.active);
  line("random", live.random, shadow.random);
  for (const u of live.units) {
    const v = shadow.units.find((x) => x.team === u.team && x.index === u.index);
    const name = heroNames[u.typeId]?.name ?? `type ${u.typeId}`;
    const pick = (x) => (x ? [x.id, x.hp, x.taken, x.tm, x.turns, x.kit.join(" ")] : null);
    line(`${u.team}#${u.index} ${name}`.slice(0, 28), pick(u), pick(v));
  }
  console.log(mismatches ? `${mismatches} line(s) differ` : "the shadow matches the live fight");
  return mismatches;
}

async function drop() {
  for (const n of Object.values(NAMES)) await get("/held", { drop: n });
}

/** Builds the shadow from a clone of the live Setup and replays the record. */
async function cast() {
  if (!(await hudOpen())) throw new Error("no fight is running");
  await drop();
  const t0 = Date.now();
  must(
    await get("/context-call", {
      dialog: HUD,
      path: `${PROC}/${SETUP_REL}`,
      method: SH.setupClone,
      hold: NAMES.setup,
    }),
    "clone setup",
  );
  const collect = (arg("collect", "false") ?? "false").toLowerCase() === "true";
  const built = must(
    await get("/call-new", {
      type: E.hookType,
      ctor: `dp:@held:${NAMES.setup}|;new:${SH.journalType}();b:${collect}`,
      method: SH.startBattle,
      hold: NAMES.proc,
      holdResult: NAMES.start,
    }),
    "construct + StartBattle",
  );
  const startPhases = await get("/context-inspect", { dialog: `@held:${NAMES.start}` });
  console.log(`shadow built (${built.called}), StartBattle returned ${size(startPhases)} phase(s)`);
  // The client marks which team is the player's on the live state (the only
  // client-set scalar a live/shadow state diff shows, with the player-turn
  // counter it drives); the pure engine leaves it false and its AI then
  // looks for brains on the player's units. Mirror it before replaying.
  const liveState = await get("/context-inspect", { dialog: HUD, path: B.statePath });
  must(
    await get("/call-held", { name: NAMES.proc, method: SH.contextGetter, holdResult: NAMES.ctx }),
    "shadow context",
  );
  must(
    await get("/call-held", { name: NAMES.ctx, method: SH.stateGetter, holdResult: NAMES.state }),
    "shadow state",
  );
  must(
    await get("/call-held", {
      name: NAMES.state,
      set: `${B.state.isPlayerTeamFirst}=b:${bool(liveState, B.state.isPlayerTeamFirst)}`,
    }),
    "set player team",
  );
  const recorded = size(await get("/context-inspect", { dialog: HUD, path: COMMANDS }));
  const total = Math.min(recorded, Number(arg("upto", String(recorded))));
  for (let i = 0; i < total; i++) {
    const r = await get("/call-held", {
      name: NAMES.proc,
      method: E.hookMethod,
      args: `dp:${HUD}|${COMMANDS}/#${i}`,
    });
    must(r, `replay command #${i}`);
  }
  console.log(`replayed ${total} of ${recorded} command(s) in ${Date.now() - t0} ms`);
}

async function compare() {
  const heroNames = await get("/hero-names", {});
  const live = await readBoard(HUD, B.statePath);
  const shadow = await readBoard(SHADOW, STATE_REL);
  return diffBoards(live, shadow, heroNames);
}

/** The move the game's own AI would make for the active hero, as a command
 *  spec — built from the shadow's context alone (SSOT battle.shadow._aiComment). */
async function aiCommand(actor) {
  must(
    await get("/call-held", { name: NAMES.proc, method: SH.contextGetter, holdResult: NAMES.ctx }),
    "shadow context",
  );
  const ctx = `dp:@held:${NAMES.ctx}|`;
  must(
    await get("/call-new", { type: SH.decisionMakerType, ctor: `${ctx};${ctx}`, hold: NAMES.dm }),
    "decision maker",
  );
  must(
    await get("/call-held", {
      name: NAMES.ctx,
      method: SH.setDecisionMaker,
      args: `dp:@held:${NAMES.dm}|`,
    }),
    "set decision maker",
  );
  must(
    await get("/call-new", {
      type: SH.enemyGeneratorType,
      ctor: `${ctx};dp:@held:${NAMES.dm}|`,
      hold: NAMES.gen,
    }),
    "turn-action generator",
  );
  must(
    await get("/call-held", {
      name: NAMES.gen,
      method: SH.generateNext,
      args: `${ctx};n:`,
      holdResult: NAMES.action,
    }),
    "generate next",
  );
  const A = SH.turnAction;
  const act = await many(get, `@held:${NAMES.action}`, [A.skill, A.producer, A.target]);
  const producer = act[A.producer];
  console.log(
    `AI pick: hero ${i32(producer, B.hero.id)} skill ${i32(act[A.skill], B.skill.typeId)} → hero ${i32(act[A.target], B.hero.id)} (active was ${actor.id})`,
  );
  const userId = fieldOf(producer, B.hero.ownerId)?.i64 ?? 0;
  const at = (p) => `dp:@held:${NAMES.action}|${p}`;
  return `new:${SH.commandType}(l:${userId};c:${SH.skillCommandType}.${SH.skillCommandFromInput}(${at(`${A.skill}/${B.skill.type}`)};${at(A.producer)};${at(A.target)};b:true;n:);n:)`;
}

/** Applies one candidate to the shadow and prints the engine's results. */
async function tryMove() {
  const names = await loadNames(get, S);
  const shadow = await readBoard(SHADOW, STATE_REL);
  const actor = shadow.units.find((u) => u.id === shadow.active);
  if (!actor) throw new Error("the shadow has no active hero");
  let cmdSpec;
  if (process.argv.includes("--ai")) {
    // For whoever is up: an enemy's brain, or for a unit of ours the game's
    // own Auto pick — the client's turn-action generator is this same class.
    cmdSpec = await aiCommand(actor);
  } else if (process.argv.includes("--default")) {
    must(
      await get("/call-held", {
        name: NAMES.proc,
        method: SH.defaultCommand,
        holdResult: NAMES.cmd,
      }),
      "default command",
    );
    cmdSpec = `dp:@held:${NAMES.cmd}|`;
  } else {
    const skillId = Number(arg("skill", "0"));
    const targetId = Number(arg("target", "0"));
    const target = shadow.units.find((u) => u.id === targetId);
    const skillPath = actor.skillPathById[skillId];
    if (!skillPath || !target)
      throw new Error(
        `try needs --skill TYPEID --target HEROID (or --default); hero ${actor.id} has ${actor.kit.join(" ")}`,
      );
    // The user id and the cooldown flag mirror the live record's last
    // command when there is one — the game's own spelling of a manual cast.
    const total = size(await get("/context-inspect", { dialog: HUD, path: COMMANDS }));
    let userId = 0;
    let setOnCooldown = true;
    if (total > 0) {
      const last = `${COMMANDS}/#${total - 1}`;
      const d = await many(get, HUD, [last, `${last}/${B.record.skillCommand}`]);
      userId = fieldOf(d[last], B.record.command.userId)?.i64 ?? 0;
      const sc = d[`${last}/${B.record.skillCommand}`];
      if (sc) setOnCooldown = bool(sc, SH.skillCommandSetOnCooldown);
    }
    const heroOf = (u) => `dp:${SHADOW}|${u.path}`;
    const skillType = `dp:${SHADOW}|${skillPath}/${B.skill.type}`;
    cmdSpec = `new:${SH.commandType}(l:${userId};c:${SH.skillCommandType}.${SH.skillCommandFromInput}(${skillType};${heroOf(actor)};${heroOf(target)};b:${setOnCooldown};n:);n:)`;
    console.log(`candidate: hero ${actor.id} skill ${skillId} → hero ${target.id}`);
  }
  const t0 = Date.now();
  must(
    await get("/call-held", {
      name: NAMES.proc,
      method: E.hookMethod,
      args: cmdSpec,
      holdResult: NAMES.results,
    }),
    "apply candidate",
  );
  const phases = await readResults(get, S, `@held:${NAMES.results}`, names);
  console.log(`the engine answered with ${phases.length} phase(s) in ${Date.now() - t0} ms`);
  for (const line of formatPhases(phases)) console.log(line);
  const after = await readBoard(SHADOW, STATE_REL);
  console.log(`--- the shadow after: turn ${after.turn}, active hero ${after.active}`);
  for (const u of after.units) {
    const before = shadow.units.find((x) => x.id === u.id);
    const d = before ? u.taken - before.taken : 0;
    console.log(
      `  ${u.team}#${u.index} id=${u.id} hp=${u.hp} taken=${u.taken}${d ? ` (+${d})` : ""} tm=${u.tm} ${u.kit.join(" ")}`,
    );
  }
}

const cmd = process.argv[2];
switch (cmd) {
  case "cast":
    await cast();
    process.exitCode = (await compare()) ? 1 : 0;
    break;
  case "peek":
    process.exitCode = (await compare()) ? 1 : 0;
    break;
  case "try":
    if (!process.argv.includes("--no-cast")) {
      await cast();
      if (await compare()) console.log("(the shadow differs from the fight — its answer may too)");
    }
    await tryMove();
    break;
  case "drop":
    await drop();
    console.log("dropped");
    break;
  default:
    console.log("usage: cast | try [--default | --skill K --target ID] [--no-cast] | peek | drop");
    process.exitCode = 1;
}
