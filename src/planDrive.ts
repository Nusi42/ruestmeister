// Driving the plan in the running battle — the plan toolbar's buttons and the
// `game.drive` tool are two doors to this ONE drive. There is one battle, so
// there is one drive: arming another team's plan replaces it.
//
// Module state rather than a hook's: a drive the agent started has no page
// mounted to own it, and one the page started must not stop because the page
// is not looking (the battle goal face, another tab).

import { useEffect, useState, useSyncExternalStore } from "react";
import { runTurns, silentFor } from "./battleRunner";
import { whenClock } from "./components";
import type { I18nKey, TranslateFn } from "./i18n";
import { type DriveStop, type FieldedTeam, teamPlanOf } from "./plans";
import { api } from "./api";
import { inBattleNow } from "./inBattle";
import { planKeyOf, standingFor, trustedLines } from "./playAheadStore";
import type { BattleSnapshot, BattleUnit, MoveChoice } from "./api";

export type DriveMode = "off" | "once" | "run";

export type Drive = {
  /** The team whose plan is driving, or drove last (whose the log is). */
  teamId: string | null;
  mode: DriveMode;
  /** The stop of the drive that is running. */
  stop: DriveStop;
  log: string[];
  /** Bumped when a drive ends by itself — the board re-reads a live preview. */
  ended: number;
  /** Each team's chosen stop — what its Drive press drives to. In the snapshot, so a
   *  choice re-renders the toolbar. */
  // ponytail: for the session only; onto the team's stored document if it
  // should outlive a restart (that is a stored-shape change with its migration).
  chosen: Record<string, DriveStop>;
};

export const NEVER: DriveStop = { k: "never" };

let drive: Drive = { teamId: null, mode: "off", stop: NEVER, log: [], ended: 0, chosen: {} };
let cancel: (() => void) | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<Drive>) {
  drive = { ...drive, ...patch };
  for (const l of listeners) l();
}

export function useDrive(): Drive {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => drive,
  );
}

/** The stop the Drive press drives to for this team: the one chosen, else none. */
export function chosenStop(teamId: string): DriveStop {
  return drive.chosen[teamId] ?? NEVER;
}

/** Chooses where this team's Drive press stops driving. Drives nothing. */
export function chooseStop(teamId: string, stop: DriveStop) {
  set({ chosen: { ...drive.chosen, [teamId]: stop } });
}

/** Each stop's words, as catalog KEYS (`{n}` where it has a number). */
export const STOP_WORDS: Record<
  DriveStop["k"],
  { run: I18nKey; face: I18nKey; tip: I18nKey; row: I18nKey; badge: I18nKey; armed: I18nKey }
> = {
  never: {
    run: "plan.apply.run",
    face: "plan.apply.faceNeverMid",
    tip: "plan.apply.runTip",
    row: "plan.apply.stopsNever",
    badge: "plan.apply.runningBadge",
    armed: "plan.apply.logArmedRun",
  },
  enemy: {
    run: "plan.apply.runToEnemy",
    face: "plan.apply.faceEnemyMid",
    tip: "plan.apply.enemyTip",
    row: "plan.apply.stopsEnemy",
    badge: "plan.apply.runningToEnemy",
    armed: "plan.apply.logArmedEnemy",
  },
  battleTurn: {
    run: "plan.apply.runToBattleTurn",
    face: "plan.apply.faceBattleTurnMid",
    tip: "plan.apply.battleTurnTip",
    row: "plan.apply.stopsBattleTurn",
    badge: "plan.apply.runningToBattleTurn",
    armed: "plan.apply.logArmedBattleTurn",
  },
  enemyTurn: {
    run: "plan.apply.runToEnemyTurn",
    face: "plan.apply.faceEnemyTurnMid",
    tip: "plan.apply.enemyTurnTip",
    row: "plan.apply.stopsEnemyTurn",
    badge: "plan.apply.runningToEnemyTurn",
    armed: "plan.apply.logArmedEnemyTurn",
  },
};

/** The `{n}` a stop's words take. */
export function stopParams(stop: DriveStop, t: TranslateFn): { n?: number; stop: string } {
  // The Stop button's own name, so a rename reaches every stop's words.
  const name = t("plan.apply.stop");
  return "n" in stop ? { n: stop.n, stop: name } : { stop: name };
}

/**
 * THE TURN AS PLAYED AHEAD: a play-ahead is the
 * game's own engine played on from this very state, so while one by this
 * plan still stands, its move for this turn IS the plan's move — played as it
 * was played there, never decided again on other numbers (live, a damage
 * number is the exact one; ahead, the formula's). Found by the board it was
 * decided on, never by its place in the list: a move of ours that landed a
 * moment ago may not be recorded yet, and its row is still in front.
 */
export async function playedAheadTurn(
  teamId: string,
  team: DrivenTeam,
  unit: BattleUnit,
  snap: BattleSnapshot,
): Promise<MoveChoice | null> {
  const planKey = planKeyOf(teamId, teamPlanOf(team), team);
  const now = await standingFor({ planKey, reach: 1 });
  const data = now.data;
  // Said in the log (console → ruestmeister.log): a battle judged ahead — a found
  // line above all — that stops being played as judged is otherwise silent.
  const left = (why: string) => {
    if (trustedLines.get(planKey) !== now.fight) return;
    trustedLines.delete(planKey);
    console.info(`[line search] trusted line left at turn ${snap.current_turn}: ${why}`);
  };
  if (!data) {
    const o = now.outdated?.[0];
    if (o)
      left(
        `the play-ahead said actor ${o.actorId} skill ${o.skillTypeId} (its turn ${o.turn}), a different move landed`,
      );
    if (now.outdated)
      console.info(
        `[play ahead] turn ${snap.current_turn}: a move landed that the play-ahead did not say — the plan decides from here`,
      );
    return null;
  }
  for (const r of data.rows) {
    const m = data.chosenBy?.[r.index];
    if (m?.turn === snap.current_turn && r.actorId === unit.id && r.actorOwnerId === unit.owner_id)
      return m;
  }
  left(`no move played ahead for unit ${unit.id}`);
  console.info(
    `[play ahead] turn ${snap.current_turn}: no move played ahead for this champion — the plan decides`,
  );
  return null;
}

/** What the drive reads of the team: its plan, and the battle goal the play-ahead
 *  it follows was asked with. */
export type DrivenTeam = Pick<FieldedTeam, "plan" | "named" | "battleGoal" | "slots" | "place">;

/** Where Drive could start from: a battle running, a champion picker open
 *  (Drive starts the battle on it), or neither (Drive is dead). */
export type DriveGround = "fight" | "picker" | "none";

/** How often the plan toolbar asks where the game is. */
const GROUND_POLL_MS = 2000;

/** Where the game is for Drive, polled; null until the first answer. Not
 *  polled while `paused` (a drive is armed: the toolbar shows its Stop). */
export function useDriveGround(paused = false): DriveGround | null {
  const [ground, setGround] = useState<DriveGround | null>(null);
  useEffect(() => {
    if (paused) return;
    let alive = true;
    const ask = async () => {
      const g: DriveGround = (await inBattleNow())
        ? "fight"
        : (await api.pickerOpen().catch(() => false))
          ? "picker"
          : "none";
      if (alive) setGround(g);
    };
    void ask();
    const id = setInterval(() => void ask(), GROUND_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [paused]);
  return ground;
}

/** Arms the drive: `once` plays the next allied turn, `run` drives until
 *  `stop` (a `run` also makes it the team's chosen stop). Replaces any drive running. */
export function startDrive(o: {
  teamId: string;
  /** Read once per turn, so an edit to the plan while it drives applies. */
  team: () => DrivenTeam | Promise<DrivenTeam>;
  mode: "once" | "run";
  stop?: DriveStop;
  t: TranslateFn;
  /** Starts the team's run, paused once its battle is on — called when
   *  there is no battle to drive yet. */
  startRun: (useHere: boolean) => void;
}) {
  stopDrive();
  const stop = o.mode === "run" ? (o.stop ?? NEVER) : NEVER;
  if (o.mode === "run") chooseStop(o.teamId, stop);
  let alive = true;
  let timer: number | null = null;
  cancel = () => {
    alive = false;
    if (timer != null) window.clearTimeout(timer);
  };
  // A stopped drive's turn still in flight says nothing more: the log may be
  // the next drive's by then.
  const log = (m: string) => {
    if (!alive) return;
    set({
      log: [
        ...drive.log.slice(-14),
        o.t("plan.apply.logLine", { time: whenClock(Date.now()), message: m }),
      ],
    });
  };
  set({
    teamId: o.teamId,
    mode: o.mode,
    stop,
    log: drive.teamId === o.teamId ? drive.log : [],
  });
  log(
    o.mode === "once"
      ? o.t("plan.apply.logArmedOnce")
      : o.t(STOP_WORDS[stop.k].armed, stopParams(stop, o.t)),
  );
  // One read of the team per turn (the turn's snapshot says which), so the
  // plan played and the play-ahead it follows are the same team's. A failed
  // read fails the turn at the plan (`runTurns` asks it first), and the next
  // poll's snapshot reads again.
  // The drive is over: the toolbar's ▶ comes back.
  const ended = () => {
    cancel = null;
    set({ mode: "off", ended: drive.ended + 1 });
  };
  let read: { snap: BattleSnapshot; team: Promise<DrivenTeam> } | null = null;
  const teamAt = (snap: BattleSnapshot) => {
    if (read?.snap !== snap) read = { snap, team: Promise.resolve(o.team()) };
    return read.team;
  };
  void (async () => {
    // NO BATTLE YET (a battle we start is a run): the
    // team's run starts it — on the open picker, else at its own place — and
    // holds before its first turn of ours. For "one turn" that start IS the
    // step; a longer drive steps the held run from its first turn.
    if (!(await api.inBattle().catch(() => false))) {
      const useHere = await api.pickerOpen().catch(() => false);
      if (!alive) return;
      o.startRun(useHere);
      log(o.t("plan.apply.logStarted"));
      if (o.mode === "once") {
        ended();
        return;
      }
    }
    if (!alive) return;
    const end = await runTurns({
      armed: () => alive,
      planFor: async (_unit, snap) => teamPlanOf(await teamAt(snap)),
      playedAhead: async (unit, snap) => playedAheadTurn(o.teamId, await teamAt(snap), unit, snap),
      once: o.mode === "once",
      liveArena: (await o.team()).place?.t === "liveArena",
      stop,
      log,
      t: o.t,
      wait: (ms) =>
        new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, ms);
        }),
    });
    if (!alive) return;
    log(
      end === "reached"
        ? o.t("plan.apply.logReached")
        : end === "stopped"
          ? o.t("plan.apply.logDone")
          : end === "lost"
            ? o.t("battleRun.gameSilent", silentFor)
            : o.t("plan.apply.logNoBattle"),
    );
    // A numbered stop is spent once reached: the fight is past it now, and
    // the Drive press driving to it again would stop at once. "An
    // enemy's turn" counts from where it starts, so it stays chosen.
    if (end === "reached" && "n" in stop) chooseStop(o.teamId, NEVER);
    ended();
  })();
}

/** Disarms: the turn in hand is left standing. False when nothing drove. */
export function stopDrive(): boolean {
  cancel?.();
  cancel = null;
  if (drive.mode === "off") return false;
  set({ mode: "off" });
  return true;
}
