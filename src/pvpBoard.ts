// WHETHER A BATTLE IS PvP, by the stage it is on: a fight against another
// account's defence (SSOT `areas.pvpAreas`: Classic Arena, Tag Team, Live
// Arena, Siege). Read straight off the stage list, so the battle plan can ask
// without the picker's code (`placeIsPvp` answers the same for a place).
import stageCorpus from "../docs/reference/data/stages.json";
import type { BattleSnapshot } from "./api";
import gameSurface from "./gameSurface";

const AREAS = new Set<string>(gameSurface.areas.pvpAreas);
let stages: { known: Set<number>; pvp: Set<number> } | null = null;

/** Every stage id of the corpus, and those of the PvP areas. */
function stageIds() {
  if (stages) return stages;
  const known = new Set<number>();
  const pvp = new Set<number>();
  for (const region of stageCorpus.regions)
    for (const ladder of Object.values<{ ids: number[] } | undefined>(region.difficulties))
      for (const id of ladder?.ids ?? []) {
        known.add(id);
        if (AREAS.has(region.area)) pvp.add(id);
      }
  stages = { known, pvp };
  return stages;
}

/** Whether a stage is PvP; an id the corpus does not know is not. */
export const stageIsPvp = (stageId: number | null | undefined): boolean =>
  stageId != null && stageIds().pvp.has(stageId);

/** Whether the battle a board stands in is PvP. A stage newer than the corpus
 *  is told by its enemies: only another account's champions wear gear. */
export function boardIsPvp(snap: Pick<BattleSnapshot, "setup"> | null | undefined): boolean {
  const setup = snap?.setup;
  if (!setup) return false;
  if (stageIds().known.has(setup.stage_id)) return stageIsPvp(setup.stage_id);
  return (setup.builds ?? []).some((b) => !b.ally && b.pieces.length > 0);
}
