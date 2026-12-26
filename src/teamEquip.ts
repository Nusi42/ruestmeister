// A team's saved gear as EQUIP TARGETS — what "Equip" and "Equip team" on
// the Teams page hand the shared preview→confirm pipeline (src/equipPlan.tsx).

import {
  slotName,
  teamEntryDrift,
  type Team,
  type UiChampion,
  type UiPiece,
} from "./optimizer/model";
import type { EquipTarget } from "./equipPlan";
import type { TranslateFn } from "./i18n";
import type { SlotMark } from "./optimizer/gearDetail";

/** One target per member: the saved pieces still on the account, plus a
 *  mark on every slot whose saved piece left it (the plan can't know a
 *  piece it was never given).
 *
 *  Takes `t` rather than calling a hook: this is a helper outside the tree,
 *  and the mark it writes is the SAME sentence the Teams page's own gone
 *  mark uses (`teams.markGone`) — one key, not two wordings that drift. */
export function teamEquipTargets(
  t: TranslateFn,
  team: Team,
  heroIds: number[],
  pieceById: Map<number, UiPiece>,
): EquipTarget[] {
  return heroIds.map((heroId) => {
    const gear = Object.entries(team.entries[String(heroId)]?.gear ?? {});
    const extraMarks = new Map<number, SlotMark>(
      gear
        .filter(([, id]) => !pieceById.has(id))
        .map(([slot]) => [
          Number(slot),
          {
            badge: "✕",
            tone: "bad",
            tip: t("teams.markGone", { slot: slotName(Number(slot)) }),
          },
        ]),
    );
    return {
      heroId,
      pieceIds: gear.map(([, id]) => id).filter((id) => pieceById.has(id)),
      extraMarks: extraMarks.size > 0 ? extraMarks : undefined,
    };
  });
}

/** The members "Equip team" would move a piece onto: of `champs` (those the
 *  run fields), each one `team` keeps gear for who wears other pieces than it
 *  saved. A champion the team keeps nothing for (food swapped in by a farm)
 *  is never one. The Battle page's Run card and the Farm page ask the same. */
export function driftedMembers(
  team: Team,
  champs: readonly UiChampion[],
  pieceById: Map<number, UiPiece>,
): number[] {
  return champs.flatMap((champ) => {
    const entry = team.entries[String(champ.id)];
    return entry && teamEntryDrift(entry, champ, pieceById).drifted.length > 0 ? [champ.id] : [];
  });
}
