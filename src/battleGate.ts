// BEFORE A BATTLE STARTS: the game may already be
// fighting — a background run, or a battle on screen. Starting over it is
// refused by the game or plays on somebody else's board, so the start asks
// first, in the app's one confirmation dialog with a 30 s countdown: stop
// that battle, or the start fails. A background run is stopped the no-loss
// way (the battle under way finishes); a battle on screen is given up, the
// Demon Lord's by closing the game (its key survives only that way).

import { api, type FightPlace } from "./api";
import { leaveBattle, silence, silentFor } from "./battleRunner";
import { confirmRef } from "./components";
import { placeOfStageId, playableBesideRun } from "./fightPlace";
import type { TranslateFn } from "./i18n";
import { stopClosesGame } from "./placeCost";
import { NO_SWITCHES } from "./plans";
import { MINUTE_MS } from "./timeUnits";
import { sleep } from "./uiSession";

/** How long the question waits for an answer before the start fails. */
export const GATE_WAIT_MS = 30_000;
/** How long a background run is waited for once asked to stop: the battle
 *  under way finishes first. */
const RUN_END_WAIT_MS = 15 * MINUTE_MS;
const RUN_POLL_MS = 3_000;
/** A screen read for a wait on it to END: null when the game did not
 *  answer — a freeze, not an ending — kept count of in `quiet` (`LOST_MS`). */
const counted =
  (read: () => Promise<boolean>) =>
  (quiet: ReturnType<typeof silence>): Promise<boolean | null> =>
    read().then(
      (v) => (quiet.answered(), v),
      () => null,
    );
/** A battle is up on the game's screen (its battle HUD); false when it
 *  cannot be read. */
export const battleOnScreen = () => api.battleOnScreen().catch(() => false);
/** `battleOnScreen` for a wait on a battle to end (`counted`). */
export const battleOnScreenRead = counted(() => api.battleOnScreen());
/** The player is in a match the app must not pull the game out of: a
 *  battle on screen, or a Live Arena search or draft, which show no battle
 *  (a routine opened its next Faction Wars crypt in
 *  the middle of a Live Arena match). False when it cannot be read. */
export const matchOnScreen = () => api.matchOnScreen().catch(() => false);
/** `matchOnScreen` for a wait on the match to end (`counted`). */
export const matchOnScreenRead = counted(() => api.matchOnScreen());
/** PAUSE HANDS A BATTLE ON AUTO OVER: `paused`
 *  turning on turns the game's Auto off once — then it is left as the
 *  player sets it — and turning off puts it back on. Only a battle on
 *  screen is touched. `handedOver` is the last answer; the new one is
 *  returned. */
export async function handAutoOver(
  paused: boolean,
  handedOver: boolean,
  onError: (e: unknown) => void,
): Promise<boolean> {
  if (paused === handedOver || !(await battleOnScreen())) return handedOver;
  await (paused ? api.battleAutoOff() : api.battleAutoOn()).catch(onError);
  return paused;
}
type BackgroundState = Awaited<ReturnType<typeof api.backgroundState>>;

/** How a watch on a background run ended. */
export type RunWatch = "ended" | "stopped" | "unread" | "timeout";

/** Watches a background run until it ends: a look every `pollMs`, each
 *  handed to `onLook`. Ends early once `stopped` says so, when the run has
 *  gone unread for a minute, or at `untilMs`. */
export async function watchRun(
  pollMs: number,
  stopped: () => boolean,
  onLook: (s: BackgroundState) => void = () => {},
  untilMs = Infinity,
): Promise<RunWatch> {
  // Unread (bridge gone, game closed) for `LOST_MS` in a row: given up on.
  const quiet = silence();
  for (;;) {
    await sleep(pollMs);
    if (stopped()) return "stopped";
    const s = await api.backgroundState().catch(() => null);
    if (s) {
      quiet.answered();
      onLook(s);
      if (!s.active) return "ended";
    } else if (quiet.failed()) return "unread";
    if (Date.now() > untilMs) return "timeout";
  }
}

/** The question, answered yes / no / out of time. No dialog host (a test, a
 *  headless start) is a no. */
async function ask(title: string, detail: string, action: string): Promise<boolean> {
  const confirm = confirmRef.current;
  return confirm ? confirm({ title, detail, action, timeoutMs: GATE_WAIT_MS }) : false;
}

/** A background run in the way of a start at `place`: asked, stopped and
 *  waited out (its results seen), or the start fails with a reason. The wait
 *  ends early once `stopped` says so — the caller then starts nothing.
 *  `onPicker`: the start plays on the open picker, so ITS stage is where the
 *  battle is — a team's saved place may be elsewhere, or nowhere. */
export async function clearBackgroundRun(
  t: TranslateFn,
  place: FightPlace | null,
  stopped: () => boolean = () => false,
  onPicker = false,
): Promise<void> {
  const run = await api.backgroundState().catch(() => null);
  if (!run?.active) return;
  // Live Arena has no picker: a stage left over from another place is not it.
  const stageId =
    onPicker && place?.t !== "liveArena" ? await api.pickerStage().catch(() => null) : null;
  if (playableBesideRun((stageId != null ? placeOfStageId(stageId) : null) ?? place)) return;
  const ok = await ask(
    t("battleGate.runTitle"),
    t("battleGate.runDetail"),
    t("battleGate.runStop"),
  );
  if (!ok) throw new Error(t("battleGate.notStarted"));
  await api.backgroundStop();
  const end = await watchRun(RUN_POLL_MS, stopped, undefined, Date.now() + RUN_END_WAIT_MS);
  if (end === "stopped") return;
  if (end === "unread") throw new Error(t("battleGate.runUnread", silentFor));
  if (end === "timeout")
    throw new Error(t("battleGate.runStillGoing", { minutes: RUN_END_WAIT_MS / MINUTE_MS }));
  await api.backgroundSeeResults().catch(() => false);
}

/** A battle on screen that is not the one to start: asked, given up, or the
 *  start fails with a reason. */
export async function clearLiveBattle(t: TranslateFn): Promise<void> {
  const ok = await ask(
    t("battleGate.liveTitle"),
    t("battleGate.liveDetail"),
    t("battleGate.giveUp"),
  );
  if (!ok) throw new Error(t("battleGate.notStarted"));
  const s = await api.battleState().catch(() => null);
  const place = s?.setup ? placeOfStageId(s.setup.stage_id) : null;
  const cost = place && (await api.placeCost(place, NO_SWITCHES).catch(() => null));
  if (!(await leaveBattle(stopClosesGame(cost)))) throw new Error(t("battleGate.notLeft"));
}
