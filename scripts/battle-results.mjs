// The engine's per-command RESULTS off a walker root, decoded — the one
// reader shared by battle-events.mjs (the live ring, `@battle-event:SEQ`)
// and battle-shadow.mjs (a held list, `@held:NAME`). A root is the
// List<ProcessorResult> a processor returned, so paths start at #N.
//
// Every game path comes from shared/game-surface.json (SSOT battle.events).

const fieldOf = (dump, name) => (dump?.fields ?? []).find((f) => f.name === name);
const i32 = (dump, name) => fieldOf(dump, name)?.i32 ?? 0;
const bool = (dump, name) => (i32(dump, name) & 0xff) !== 0;
const size = (dump) => i32(dump, "_size");

/** Many paths under one root, one hop. Missing paths are simply absent. */
export async function many(get, root, paths) {
  const out = {};
  for (let i = 0; i < paths.length; i += 40) {
    const chunk = paths.slice(i, i + 40);
    const r = await get("/context-inspect-many", { dialog: root, paths: chunk.join(",") });
    for (const [k, v] of Object.entries(r.results ?? {})) if (!v.error) out[k] = v;
  }
  return out;
}

/** Enum values → names, from the game itself. */
async function enumNames(get, typeName) {
  const r = await get("/probe-type", { name: typeName });
  return Object.fromEntries((r.values ?? []).map((v) => [v.value, v.name]));
}

/** The name tables a result needs: the engine's enums, skills and effects. */
export async function loadNames(get, S) {
  const E = S.battle.events;
  const [commandTypes, resultTypes, actionTypes, sourceTypes, failReasons] = await Promise.all([
    enumNames(get, E.enums.commandType),
    enumNames(get, E.enums.resultType),
    enumNames(get, E.enums.actionResultType),
    enumNames(get, E.enums.commandSourceType),
    enumNames(get, E.enums.applyFailReason),
  ]);
  const skillNames = await get("/skill-names", {});
  const effectNames = await get("/effect-names", {});
  return {
    commandTypes,
    resultTypes,
    actionTypes,
    sourceTypes,
    failReasons,
    skillNames,
    effectNames,
  };
}

/** A *Result payload: its class and every plain-valued field, decoded. */
function payload(dump, fixedScale) {
  if (!dump) return null;
  const out = { kind: dump.context };
  for (const f of dump.fields ?? []) {
    if (f.name.startsWith("_") && f.name !== "_value") continue;
    switch (f.type) {
      case "Fixed":
        out[f.name] = Math.round((f.i64 / fixedScale) * 100) / 100;
        break;
      case "Boolean":
        out[f.name] = (f.i32 & 0xff) !== 0;
        break;
      case "Int32":
      case "Int64":
        out[f.name] = f.type === "Int32" ? f.i32 : f.i64;
        break;
      default:
        if (f.has != null) out[f.name] = f.has ? f.value : null;
    }
  }
  return out;
}

/** The COMMAND a root holds (a BattleCommand): who cast what on whom. */
export async function readCommand(get, S, cmdRoot, names) {
  const B = S.battle;
  const E = B.events;
  const R = B.record;
  const scPath = R.skillCommand;
  const cmd = await get("/context-inspect", { dialog: cmdRoot });
  const top = await many(get, cmdRoot, [
    scPath,
    `${scPath}/${R.command.producer}`,
    `${scPath}/${R.command.target}`,
    `${scPath}/${E.skillInfo.source}`,
  ]);
  const sc = top[scPath];
  return {
    type: names.commandTypes[i32(cmd, R.command.type)] ?? i32(cmd, R.command.type),
    skillTypeId: i32(sc, R.command.skillTypeId),
    skill: names.skillNames[i32(sc, R.command.skillTypeId)] ?? null,
    producerHeroId: i32(top[`${scPath}/${R.command.producer}`], R.target.heroId),
    targetHeroId: i32(top[`${scPath}/${R.command.target}`], R.target.heroId),
    source: names.sourceTypes[i32(top[`${scPath}/${E.skillInfo.source}`], E.source.type)] ?? null,
  };
}

/** The PHASES a root holds (a List<ProcessorResult>), each with its actions. */
export async function readResults(get, S, root, names) {
  const B = S.battle;
  const E = B.events;
  const P = E.phase;
  const A = E.action;
  const results = await get("/context-inspect", { dialog: root });
  if (results.error) throw new Error(`${root}: ${results.error}`);
  const nPhases = size(results);
  const phasePaths = [];
  for (let i = 0; i < nPhases; i++) {
    const p = `#${i}`;
    phasePaths.push(
      p,
      `${p}/${P.skillInfo}/${E.skillInfo.producer}`,
      `${p}/${P.skillInfo}/${E.skillInfo.skill}`,
      `${p}/${P.skillInfo}/${E.skillInfo.target}`,
      `${p}/${P.actions}`,
    );
  }
  const phases = await many(get, root, phasePaths);
  const actionPaths = [];
  for (let i = 0; i < nPhases; i++) {
    const p = `#${i}`;
    const n = size(phases[`${p}/${P.actions}`]);
    for (let j = 0; j < n; j++) {
      const a = `${p}/${P.actions}/#${j}`;
      actionPaths.push(
        a,
        `${a}/${A.target}`,
        `${a}/${A.result}`,
        `${a}/${A.description}/${E.description.effect}`,
        `${a}/${A.description}/${E.description.producer}`,
        `${a}/${A.description}/${E.description.skill}`,
      );
    }
  }
  const acts = await many(get, root, actionPaths);
  const out = [];
  for (let i = 0; i < nPhases; i++) {
    const p = `#${i}`;
    const ph = phases[p];
    const phase = {
      type: names.resultTypes[i32(ph, P.resultType)] ?? i32(ph, P.resultType),
      turn: i32(ph, P.turn),
      round: i32(ph, P.round),
      producerId:
        fieldOf(phases[`${p}/${P.skillInfo}/${E.skillInfo.producer}`], B.hero.id)?.i32 ?? null,
      skillTypeId:
        fieldOf(phases[`${p}/${P.skillInfo}/${E.skillInfo.skill}`], B.skill.typeId)?.i32 ?? null,
      targetId:
        fieldOf(phases[`${p}/${P.skillInfo}/${E.skillInfo.target}`], B.hero.id)?.i32 ?? null,
      actions: [],
    };
    const n = size(phases[`${p}/${P.actions}`]);
    for (let j = 0; j < n; j++) {
      const a = `${p}/${P.actions}/#${j}`;
      const ar = acts[a];
      if (!ar) continue;
      const effect = acts[`${a}/${A.description}/${E.description.effect}`];
      const effectId = effect ? i32(effect, S.staticData.idField) : null;
      phase.actions.push({
        type: names.actionTypes[i32(ar, A.resultType)] ?? i32(ar, A.resultType),
        targetId: fieldOf(acts[`${a}/${A.target}`], B.hero.id)?.i32 ?? null,
        applied: bool(ar, A.effectApplied),
        evaded: bool(ar, A.effectEvaded),
        fail: names.failReasons[i32(ar, A.applyFailReason)] ?? i32(ar, A.applyFailReason),
        main: bool(ar, A.main),
        iteration: i32(ar, A.iteration),
        effectId,
        effect: effectId != null ? (names.effectNames[effectId]?.name ?? null) : null,
        byHeroId:
          fieldOf(acts[`${a}/${A.description}/${E.description.producer}`], B.hero.id)?.i32 ?? null,
        bySkillId:
          fieldOf(acts[`${a}/${A.description}/${E.description.skill}`], B.skill.typeId)?.i32 ??
          null,
        payload: payload(acts[`${a}/${A.result}`], B.fixedScale),
      });
    }
    out.push(phase);
  }
  return out;
}

/** The phases as the lines battle-events.mjs prints. */
export function formatPhases(phases) {
  const lines = [];
  for (const ph of phases) {
    if (!ph.actions.length) {
      lines.push(`  [${ph.type}] t${ph.turn}`);
      continue;
    }
    lines.push(
      `  [${ph.type}] t${ph.turn} by ${ph.producerId} skill ${ph.skillTypeId} → ${ph.targetId}`,
    );
    for (const a of ph.actions) {
      const pay = a.payload
        ? Object.entries(a.payload)
            .filter(([k]) => k !== "kind")
            .map(([k, v]) => `${k}=${v}`)
            .join(" ")
        : "";
      lines.push(
        `     ${a.type.padEnd(18)} → ${String(a.targetId).padStart(3)} ${a.main ? "main" : "    "} ${a.applied ? "ok" : a.evaded ? "evaded" : a.fail}  ${a.effect ?? ""}${a.byHeroId != null ? ` by ${a.byHeroId}/${a.bySkillId}` : ""}  ${a.payload?.kind ?? ""} ${pay}`,
      );
    }
  }
  return lines;
}
