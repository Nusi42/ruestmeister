// BEST PLAYS THE REST: in a battle the player started
// by hand — any champions, any place, no team of ours — one click hands every
// turn of ours from the next one on to BEST, whatever plan exists. It is a
// DRIVE (`src/planDrive.ts`) whose plan is one BEST step: so it plays and
// stops like one, and a team's drive and this can never both press a turn
// (starting either stops the other).
//
// The time per turn is the setting's (Settings › BEST step); a place's
// turn clock still cuts it short — the battle's own place says which, as the
// champions fighting belong to no team.

import { api, type FightMeta } from "./api";
import { placeOfStageId } from "./fightPlace";
import type { TranslateFn } from "./i18n";
import { NEVER, startDrive, useDrive } from "./planDrive";
import type { Aim } from "./boardModel";
import { emptyBattleRules } from "./plans";

/** The drive's own name where a team's id would be: no team is called this
 *  (team ids are generated), and the drive's log is its own. */
export const BEST_DRIVE_ID = "best";

/** What BEST plays the rest for: null = what the place is scored by. */
export type BestDriveAim = Aim | null;

/** Hands every turn of ours, from the next one, to BEST aiming for `aim`.
 *  Only ever asked during a battle: there is no run of ours to start. */
export function driveBest(t: TranslateFn, aim: BestDriveAim): void {
  startDrive({
    teamId: BEST_DRIVE_ID,
    mode: "run",
    stop: NEVER,
    t,
    team: async () => {
      const fights = await api.recorderFights().catch((): FightMeta[] => []);
      const stage = fights[fights.length - 1]?.stage_id ?? 0;
      return {
        plan: [{ kind: "best", id: BEST_DRIVE_ID, ...(aim ? { aim } : {}) }],
        named: [],
        battleGoal: emptyBattleRules(),
        slots: [],
        place: placeOfStageId(stage),
      };
    },
    startRun: () => {},
  });
}

/** Whether BEST plays the turns now (`driveBest`), and whether another
 *  drive does. */
export function useBestDrive(): { on: boolean; other: boolean } {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const d = useDrive();
  const driving = d.mode !== "off";
  return {
    on: driving && d.teamId === BEST_DRIVE_ID,
    other: driving && d.teamId !== BEST_DRIVE_ID,
  };
}
