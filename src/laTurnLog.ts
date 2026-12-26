// One `[la turn]` line in the user's log per Live Arena turn the app plays
// (`console.info` reaches ruestmeister.log, `main.tsx`): when the turn was seen,
// the clock the app assumed, when the skill went, and what the
// recorder shows the champion used. Plus one `start` line per battle. How to
// read them: docs/battle-runs.md, "A Live Arena turn in the log".

import { api } from "./api";
import gameSurface from "./gameSurface";
import { sleep } from "./uiSession";

/** One Live Arena turn of ours as the runner played it; `playTurn` fills
 *  the parts after `clockS`. */
export type LaTurn = {
  turn: number;
  /** When the turn was seen, ms after the battle began (the runner's start,
   *  the anchor of `liveTurnClockS`). */
  seenMs: number;
  /** The turn clock the app assumed, in seconds (`liveTurnClockS`). */
  clockS: number;
  /** The last skill sent, as the live kit's A-number and its type id, and
   *  when, ms after the turn was seen. */
  sent?: { a: number; skillTypeId: number; ms: number };
  /** Moves the game refused before the last one went. */
  refused?: number;
  /** How the turn ended on our side: the cast was applied, the game refused
   *  it, it was not applied in time, the game's Auto played it, given up. */
  end?: "cast" | "refused" | "missed" | "auto" | "giveup";
  /** The cast report's words where it was not applied. */
  detail?: string;
};

/** The Live Arena turn clock `elapsedS` seconds into the battle, in seconds
 *  (SSOT `liveArena.turnClock`). */
export function liveTurnClockS(elapsedS: number): number {
  const steps = gameSurface.liveArena.turnClock as { fromS: number; s: number }[];
  let s = steps[0]!.s;
  for (const c of steps) if (c.fromS <= elapsedS) s = c.s;
  return s;
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** When the battle screen was first seen, and the first turn of ours; ms
 *  after the battle began. */
export function laStartLine(hudMs: number | null, turn: number, seenMs: number): string {
  return `[la turn] start · HUD ${hudMs == null ? "?" : `+${sec(hudMs)}`} · first turn of ours ${turn} seen +${sec(seenMs)}`;
}

/** The turn's line. `used`: the skill the recorder shows the champion used
 *  (0: none recorded, null: no row found); `kit`: the live kit's type ids,
 *  for the A-number. */
export function laTurnLine(x: LaTurn, used: number | null, kit: number[]): string {
  const parts = [`[la turn] turn ${x.turn}`, `seen +${sec(x.seenMs)}`, `clock ${x.clockS}s`];
  if (x.refused) parts.push(`refused ${x.refused}`);
  if (x.sent) parts.push(`sent A${x.sent.a} +${sec(x.sent.ms)}`);
  const a = (id: number) => (kit.includes(id) ? `A${kit.indexOf(id) + 1}` : `skill ${id}`);
  parts.push(used == null ? "used ?" : used === 0 ? "used none" : `used ${a(used)}`);
  const landed = x.end === "cast" && used != null && used === x.sent?.skillTypeId;
  parts.push(
    landed
      ? "landed"
      : x.end === "cast"
        ? used == null
          ? "applied"
          : "NOT landed"
        : `${x.end ?? "?"}${x.detail ? `: ${x.detail}` : ""}`,
  );
  return parts.join(" · ");
}

// ponytail: rows are about one a turn, so ten back covers a missed snapshot;
// read from 0 if the line ever says "used ?" on a recorded turn.
const ROWS_BACK = 10;
/** The recorder writes a turn's row once the next turn begins: asked once a
 *  second, this long. */
const LOOKUPS = 8;

/** The skill the live fight's recording shows `actorId` used on `turn`;
 *  0 when its row has no cast, null when there is no row. */
async function recordedSkill(turn: number, actorId: number): Promise<number | null> {
  const fights = await api.recorderFights();
  const f = fights[fights.length - 1];
  if (!f) return null;
  const rows = await api.recorderHistory(f.index, Math.max(0, turn - ROWS_BACK));
  return rows.find((e) => e.turn === turn && e.actorId === actorId)?.skillTypeId ?? null;
}

/** Writes the turn's line once the recorder has its row (or gave up on it).
 *  In the background: the run never waits on it. */
export function logLaTurn(x: LaTurn, actorId: number, kit: number[]): void {
  void (async () => {
    let used: number | null = null;
    for (let i = 0; i < LOOKUPS && used == null; i++) {
      if (i) await sleep(1000);
      used = await recordedSkill(x.turn, actorId).catch(() => null);
    }
    console.info(laTurnLine(x, used, kit));
  })();
}
