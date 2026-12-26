// "Fill empty slots": park spare gear on selected
// champions to free vault space — an equipped piece stops counting against
// the vault's ceiling, so mules ARE storage. This module only DECIDES the
// assignment; the write goes through the shared equip-plan dialog
// (preview → confirm → apply), and the bridge re-checks every gate and the
// capacity on its own.
//
// Which pieces go first is the user's call:
// the WORST — pieces without the auto-tag's tag (the Settings screen's pick,
// `tags.autoTag.tag`; "Optimized for" until renamed) before the keepers,
// then by level, rank and rarity, lowest first. The parked piece is
// storage, not a build: the good pieces stay in the vault where the
// Optimizer and the user reach them without stripping a mule. In-game-locked
// pieces are deliberately NOT special-cased.

import {
  ACCESSORY_SLOTS,
  FACTION_NAME,
  NO_FACTION,
  SLOT_IDS_DISPLAY,
  slotAvailableFor,
  type Tags,
  type UiChampion,
  type UiPiece,
} from "./model";

export type SpareCandidate = {
  champ: UiChampion;
  /** Faction enum NAME from the hero corpus (accessory locks compare on it);
   *  null when the corpus doesn't know her — she then takes no locked piece. */
  faction: string | null;
};

export type SpareEquipPlan = {
  /** heroId → the spare pieces to park on her, in slot display order. Only
   *  champions that get at least one piece appear. */
  assigned: Map<number, number[]>;
  /** Selected champions skipped outright: the reserve vault strips gear on
   *  the way in, so they cannot hold any. */
  reserve: number[];
  /** Champions left empty-handed — no empty unlocked slot a spare fits. */
  unfilled: number[];
};

/** Which of the two gear families the fill touches — the dialog's two
 *  toggles. */
export type SpareFamilies = { artifacts: boolean; accessories: boolean };

/** Assigns spare gear to the selection, first come first served in the given
 *  order: per champion, every empty slot she has actually unlocked takes the
 *  worst remaining spare of that slot (and, for accessories, her faction). */
export function planSpareEquip(
  candidates: SpareCandidate[],
  pieces: UiPiece[],
  tags: Tags,
  families: SpareFamilies = { artifacts: true, accessories: true },
): SpareEquipPlan {
  // The spare pool: unequipped, actually OWNED pieces. Inbox gear can't be
  // equipped and occupies no vault slot anyway — parking it frees nothing.
  const spares = pieces.filter((p) => p.owner == null && !p.inbox);
  const priority = tags.autoTag.tag;
  const isKeeper = (p: UiPiece) =>
    priority != null && (tags.gear[String(p.id)] ?? []).includes(priority);
  const bySlot = new Map<number, UiPiece[]>();
  for (const p of spares) {
    let list = bySlot.get(p.slot);
    if (!list) bySlot.set(p.slot, (list = []));
    list.push(p);
  }
  for (const list of bySlot.values())
    list.sort(
      (a, b) =>
        Number(isKeeper(a)) - Number(isKeeper(b)) ||
        a.level - b.level ||
        a.rank - b.rank ||
        a.rarity - b.rarity ||
        a.id - b.id,
    );

  const assigned = new Map<number, number[]>();
  const reserve: number[] = [];
  const unfilled: number[] = [];
  for (const { champ, faction } of candidates) {
    if (champ.inReserve) {
      reserve.push(champ.id);
      continue;
    }
    const ids: number[] = [];
    for (const slot of SLOT_IDS_DISPLAY) {
      if (ACCESSORY_SLOTS.has(slot) ? !families.accessories : !families.artifacts) continue;
      if ((champ.equipped[String(slot)] ?? 0) > 0) continue;
      if (!slotAvailableFor(slot, champ.ascension, champ.grade)) continue;
      const list = bySlot.get(slot);
      if (!list?.length) continue;
      const at = list.findIndex(
        (p) =>
          p.requiredFaction === NO_FACTION ||
          (faction != null && FACTION_NAME[String(p.requiredFaction)] === faction),
      );
      if (at < 0) continue;
      ids.push(list[at].id);
      list.splice(at, 1);
    }
    if (ids.length > 0) assigned.set(champ.id, ids);
    else unfilled.push(champ.id);
  }
  return { assigned, reserve, unfilled };
}
