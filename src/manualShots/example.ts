/**
 * What every manual shot (`manualShots/`) is fed: a press that does nothing,
 * and an account that holds only what the shot passes in.
 */
import { EMPTY_GEAR_STATS } from "../gearStats";
import { NO_USAGE } from "../usage";
import type { AccountData } from "../optimizer/model";

export const noop = () => {};

/** A made-up account: the shot's own pieces, champions, tags and teams, and
 *  nothing remembered. */
export function exampleAccount(
  parts: Pick<AccountData, "accountId" | "pieces" | "champions" | "tags" | "teams">,
): AccountData {
  return {
    label: null,
    lastSyncMs: 0,
    gearChangedMs: 0,
    league: "",
    gearStats: EMPTY_GEAR_STATS,
    lastChampionId: null,
    lastTeamId: null,
    subjectEmpty: false,
    lastTab: null,
    scratchPlan: null,
    scratchPlace: null,
    formSkills: {},
    areaBonusLevels: {},
    presets: [],
    panelPresets: [],
    runs: new Map(),
    usage: NO_USAGE,
    ...parts,
  };
}
