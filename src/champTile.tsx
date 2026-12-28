// A team's champion resolved for drawing. A team names a champion by TYPE id
// (plans.ts), not by account row, so its faces resolve the synced roster row
// for their portrait, rarity frame and stars; without a sync they still draw
// (name initials via GameIcon's fallback), they just cannot show stars or
// the identity hover. A member's tile is the roster's own cell
// (`ChampGridCell`, optimizer/champRows.tsx).

import { createContext, use, useCallback, useMemo } from "react";
import { type FightPlace, type RosterChamp } from "./api";
import { copyName, useCopyMarks, type CopyMark } from "./copyMarks";
import { useT, type TranslateFn } from "./i18n";
import { planCopyNumber, planMembers, teamT } from "./planCopies";
import { useChampFaces } from "./champFacesContext";
import { arenaOfPlace, noNumbers, type FaceSource } from "./faceCard";
import { corpusRegionOfPlace, placeStageId } from "./fightPlace";
import { baseTypeId } from "./heroKind";
import { decodeStageField, rosterRowOf, stageEnemyRow, type UiChampion } from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { sameChamp, type FieldSlot, type PoolChamp } from "./plans";
import { useStageBook } from "./stagePicker";

export type ResolvedChamp = {
  row: RosterChamp;
  champ: UiChampion | null;
  /** A team member NOT ON THIS ACCOUNT (`Team.absent`): drawn as any other
   *  champion, without the stars — those are a copy's, and there is none. */
  absent?: boolean;
};

/**
 * Type id → the synced account's row for that champion (the first copy,
 * ascension variants included). A champion the
 * account no longer owns resolves to a bare row built from the team's own
 * name, so a tile never goes blank. `copyOf` is the copy alone — the one
 * rule for which copy stands for a kind, for a host that needs no row.
 */
export function useChampLookup(): {
  resolve: (c: PoolChamp & { hero_id?: number | null }, bare?: boolean) => ResolvedChamp;
  copyOf: (typeId: number, heroId?: number | null) => UiChampion | null;
  ready: boolean;
} {
  const { data, heroOf } = useAccount();
  // One pass over the roster per sync, not one per face: by id, by exact
  // type, by kind — each keeping the first copy met.
  const index = useMemo(() => {
    const byId = new Map<number, UiChampion>();
    const byType = new Map<number, UiChampion>();
    const byKind = new Map<number, UiChampion>();
    for (const c of data?.champions ?? []) {
      byId.set(c.id, c);
      if (!byType.has(c.typeId)) byType.set(c.typeId, c);
      const k = baseTypeId(c.typeId);
      if (!byKind.has(k)) byKind.set(k, c);
    }
    return { byId, byType, byKind };
  }, [data]);
  // The named COPY when the caller names one (a team member), else the exact
  // variant, then any ascension variant of the hero.
  const copyOf = useCallback(
    (typeId: number, heroId?: number | null): UiChampion | null =>
      (heroId != null ? index.byId.get(heroId) : undefined) ??
      index.byType.get(typeId) ??
      index.byKind.get(baseTypeId(typeId)) ??
      null,
    [index],
  );
  const resolve = useCallback(
    (c: PoolChamp & { hero_id?: number | null }, bare = false): ResolvedChamp => {
      // `bare` = never an owned copy: a member not on this account is not
      // the owned champion of her kind.
      const champ = bare ? null : copyOf(c.type_id, c.hero_id);
      if (champ) return { row: rosterRowOf(champ, heroOf), champ };
      const hero = heroOf(c.type_id);
      // Her type as a roster row, named as the team names her.
      const row = stageEnemyRow({ heroTypeId: c.type_id, level: 0, grade: 0 }, hero);
      return { champ: null, row: { ...row, name: c.name || row.name } };
    },
    [copyOf, heroOf],
  );
  return { resolve, copyOf, ready: data != null };
}

/** The team a battle plan is written for, as far as its faces go: who is
 *  ours (and which copy), whose saved gear is in play, where it fights. */
export type PlanFaceTeam = {
  id: string;
  place: FightPlace | null;
  slots: readonly FieldSlot[];
  bench: readonly PoolChamp[];
  absent: readonly PoolChamp[];
};

/** The plan's team for every face drawn under it — the kit rail, a cast's
 *  owner, a condition's subject, a target order, a pick list — so one
 *  champion opens ONE card wherever the plan shows her (same screen, same
 *  card; `docs/face-cards.md`). Null = no team known here. */
export const PlanFaceTeamContext = createContext<PlanFaceTeam | null>(null);

/** The mark a champion named in the battle plan wears (`planCopyNumber`). */
export function usePlanCopy(): (
  c: { type_id: number; nth?: number },
  side: "ally" | "enemy",
) => CopyMark | null {
  const team = use(PlanFaceTeamContext);
  const markOf = useCopyMarks();
  return (c, side) => {
    const n = planCopyNumber(team ? planMembers(team) : [], c, side, markOf);
    return n ? { n } : null;
  };
}

/** The copies a plan can name of one champion, as a pick list offers them: by
 *  the number each wears, the key her place (`nth`). */
export function usePlanCopyChoices(): (
  c: { type_id: number; name: string },
  side: "ally" | "enemy",
  count: number,
) => { key: string; label: string }[] {
  const copyOf = usePlanCopy();
  return (c, side, count) =>
    Array.from({ length: count }, (_, i) => i + 1)
      .map((nth) => ({ nth, n: copyOf({ type_id: c.type_id, nth }, side)?.n ?? nth }))
      .sort((a, b) => a.n - b.n)
      .map(({ nth, n }) => ({ key: String(nth), label: copyName(c.name, n) }));
}

/** `t` for the texts of the plan drawn here: a champion of ours reads as the
 *  copy this team has ("Kael II", `teamT`). Another function whenever the
 *  team or a number changes, so what was worded with it is worded again. */
export function usePlanT(): TranslateFn {
  const t = useT();
  const team = use(PlanFaceTeamContext);
  const markOf = useCopyMarks();
  return useMemo(() => (team ? teamT(t, team, markOf) : t), [t, team, markOf]);
}

/**
 * WHAT A FACE IN A BATTLE PLAN IS. Ours: the team's
 * member of that kind (the `nth` fielded copy), with the team's saved gear —
 * the battle is still to come, so Saved | Now. A member not on this account
 * is her kind alone. Theirs: a Live Arena plan reads her Live Arena average,
 * any other arena plan her arena average, a place's plan the place's card of
 * her; else her kind.
 */
export function usePlanFaceSource(): (
  c: { type_id: number; nth?: number; hero_id?: number | null },
  side: "ally" | "enemy",
) => FaceSource {
  const team = use(PlanFaceTeamContext);
  const { resolve } = useChampLookup();
  const faces = useChampFaces();
  const place = team?.place ?? null;
  const stageId = placeStageId(place);
  const book = useStageBook(stageId != null);
  return useCallback(
    (c, side) => {
      const kind: FaceSource = { k: "kind", typeId: c.type_id };
      if (!c.type_id) return kind;
      if (side === "ally") {
        const slots = (team?.slots ?? []).filter((s) => sameChamp(s.type_id, c.type_id));
        const member: { type_id: number; hero_id?: number | null } | undefined =
          c.hero_id != null
            ? c
            : ((c.nth ? slots[c.nth - 1] : undefined) ??
              slots[0] ??
              team?.bench.find((b) => sameChamp(b.type_id, c.type_id)));
        if (!member && team?.absent.some((a) => sameChamp(a.type_id, c.type_id))) return kind;
        const own = resolve({ name: "", ...(member ?? c) }).champ;
        if (!own) return kind;
        const saved = team && faces ? faces.teamSaved(team.id, own.id) : null;
        return { k: "copy", heroId: own.id, saved };
      }
      const region = corpusRegionOfPlace(place)?.key;
      const enemy =
        stageId != null && book
          ? decodeStageField(book[String(stageId)]).find((e) => sameChamp(e.heroTypeId, c.type_id))
          : undefined;
      const at =
        stageId != null && region && enemy
          ? ({ k: "place", stageId, region, enemy } as const)
          : null;
      return noNumbers(c.type_id, "theirs", { arena: arenaOfPlace(place), place: at });
    },
    [team, place, stageId, book, resolve, faces],
  );
}
