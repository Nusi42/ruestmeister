// HOW FAR a Moves card plays ahead, and how long the ask at work still
// takes — the two things both hosts of the card (the Battle page, the Battle
// plan tab) share. One of each, here.
//
// TO THE END, ALWAYS: a count of turns to pick sat
// beside Pre-play and read as how long it keeps going — which the press
// itself says (it plays until pressed again). The rows arrive as they are
// played, so the next turns show at once whatever the depth. `EACH_KEY`,
// "play ahead after each turn", is the one switch both hosts read through
// `useAheadSettings`: a fight left on the Battle page for the tab keeps
// being played ahead there.

import { useEffect, useState } from "react";
import gameSurface from "./gameSurface";
import type { MovesCardProps } from "./movesCard";
import { paceKind, usePlayAheadStore } from "./playAheadStore";
import { useSessionState } from "./uiSession";

/** The reach the agent's `battle.rollout` plays to unless asked otherwise. */
export const REACH_DEFAULT = 20;

/** The session key of the ONE "play ahead after each turn" switch. */
const EACH_KEY = "battle:previewEach";

/** What of the card's play-ahead row the settings decide: the "after each
 *  turn" switch and the reach an ask at work counts down. */
type AheadControls = Pick<NonNullable<MovesCardProps["ahead"]>, "each" | "busy">;

/** The reach both cards play to — the fight's own cap, so the battle's end —
 *  and the ONE "play ahead after each turn" switch, with the card controls
 *  that show them: both hosts build their play-ahead row from
 *  `controls(busy)`, so the press and its count-down read one way on either
 *  screen. */
export function useAheadSettings() {
  const [each, setEach] = useSessionState(EACH_KEY, () => false);
  const reach =
    usePlayAheadStore().answers[0]?.data?.maxTurns || gameSurface.battle.shadow.maxTurnsUsual;
  const controls = (busy: boolean): AheadControls => ({
    each: { on: each, set: setEach },
    busy: busy ? { reach } : null,
  });
  return { reach, each, setEach, controls };
}

const TICK_MS = 500;

/** The ask at work, for the spinner's hover: the moves played so far and the
 *  seconds still to go. Before the first move that is the start-up and the
 *  whole way; after it, the moves LEFT at the learned pace, counted down from
 *  the last report. What is left is the reach or the fight's END, whichever
 *  comes first — a fight at turn 700 of 1500 has 800 to play, not the 1500
 *  the cap says, and one the last play-ahead saw end on turn 300 is
 *  expected to end about there again. Null while nothing is asked. */
export function useAheadEta(reach: number): { moves: number; seconds: number } | null {
  const { asking, partial, answers, msPerMove: paces, setupMs } = usePlayAheadStore();
  const key = asking?.key ?? null;
  // The CLOCK, read in the timer and never while rendering — a count of
  // ticks stalled whenever a long list kept the timer waiting. A new ask
  // starts from zero by its key.
  const [now, setNow] = useState<{ key: string | null; ms: number }>({ key: null, ms: 0 });
  useEffect(() => {
    if (!key) return;
    const id = setInterval(() => setNow({ key, ms: Date.now() }), TICK_MS);
    return () => clearInterval(id);
  }, [key]);
  if (!asking) return null;
  const soFar = partial?.key === asking.key ? partial : null;
  const moves = soFar?.moves ?? 0;
  const elapsed = now.key === key ? Math.max(0, now.ms - asking.startedAt) : 0;
  const msPerMove = paces[paceKind(asking.q)];
  const turn = soFar?.rows[soFar.rows.length - 1]?.turn ?? null;
  // Where this fight ends: where the last play-ahead of it ended, while
  // this one has not outlived that; else its turn cap.
  const was = answers.find((a) => a.fight === asking.q.fight)?.data ?? null;
  const cap = was?.maxTurns ?? answers[0]?.data?.maxTurns ?? 0;
  const end = was?.finished && turn != null && was.turn > turn ? was.turn : cap;
  const toPlay = Math.max(
    0,
    end > 0 && turn != null ? Math.min(reach - moves, end - turn) : reach - moves,
  );
  const left = soFar
    ? toPlay * msPerMove - (elapsed - soFar.at)
    : setupMs + toPlay * msPerMove - elapsed;
  return { moves, seconds: Math.max(0, Math.round(left / 1000)) };
}
