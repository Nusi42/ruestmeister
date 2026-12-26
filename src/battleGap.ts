/** The wait a run still owes before it starts a battle: the gap's seconds
 *  less the time since the last battle STARTED, never below 0. The battle
 *  itself and the work after it (gear, rank-ups, reads) count toward the gap;
 *  a wait is only for what is left. `startedMs` 0: no battle started yet. */
export const gapLeftMs = (gapSeconds: number, startedMs: number, nowMs: number): number =>
  startedMs ? Math.max(0, gapSeconds * 1000 - (nowMs - startedMs)) : 0;
