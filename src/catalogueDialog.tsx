// ANY CHAMPION OF THE GAME, picked in the one champion dialog:
// the account's table fed the hero corpus instead of the vault —
// a ban, a "they picked" line. It opens on the champions met in PvP, newest
// first; one click widens it to every champion.

import { useCallback, useMemo } from "react";
import type { HeroRow, RosterChamp } from "./api";
import { metChampions } from "./arenaLog";
import { teamSavedOf } from "./champFacesContext";
import { metSourceOf, ownSource, type FaceSource, type MetScope } from "./faceCard";
import { baseTypeId } from "./heroKind";
import { useT } from "./i18n";
import { ChampTableDialog } from "./optimizer/champTable";
import {
  defaultTags,
  EMPTY_CHAMP,
  type AccountData,
  type Team,
  type UiChampion,
} from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { useArenaLog } from "./routineRun";

/** A champion of the corpus as a row of the champion table: nothing owned,
 *  nothing worn — her id IS her type, which no owned champion's id shares. */
function catalogueChamp(h: HeroRow): UiChampion {
  return { ...EMPTY_CHAMP, id: h.id, typeId: h.id };
}

/** The account's data with the corpus in place of the vault: the met ones
 *  first, newest first, so the table's in-game order reads "met lately". */
export function catalogueAccount(
  data: AccountData,
  heroes: ReadonlyMap<number, HeroRow>,
  met: readonly number[],
): AccountData {
  const rank = new Map(met.map((ty, i) => [ty, i]));
  const champions = [...heroes.values()]
    .filter((h) => h.name && h.id === baseTypeId(h.id))
    .sort(
      (a, b) =>
        (rank.get(a.id) ?? met.length) - (rank.get(b.id) ?? met.length) ||
        (a.name ?? "").localeCompare(b.name ?? ""),
    )
    .map(catalogueChamp);
  return { ...data, champions, pieces: [], tags: defaultTags() };
}

export function CatalogueDialog(props: {
  heading: string;
  /** "pick": one champion, on a click; "select": several, on Apply. */
  mode: "pick" | "select";
  /** select: ticked when it opens (type ids). */
  initial?: number[];
  applyLabel?: string;
  /** Lists to look in before the champions met in PvP (the team's own). */
  scopes?: { key: string; label: string; ids: number[] }[];
  /** WHOSE champion is picked — what each face's card reads
   *  (`docs/face-cards.md`, Catalogue): an opponent's is her average over
   *  `arena` (Live Arena for a Live Arena team, else every other arena;
   *  null = a team that fights no arena: her identity card); one of ours is
   *  her copy, with `team`'s saved gear where a team is known. Never met,
   *  never owned: her identity card. */
  whose: { side: "theirs"; arena: MetScope["arena"] | null } | { side: "ours"; team?: Team | null };
  /** The answer, as type ids and names. */
  onDone: (picked: { type_id: number; name: string }[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { data, heroes, heroOf } = useAccount();
  const [log] = useArenaLog(data?.accountId ?? null);
  const met = useMemo(() => metChampions(log), [log]);
  // Taken apart, so a host's inline `whose` does not re-mint every cell.
  const theirs = props.whose.side === "theirs";
  const arena = props.whose.side === "theirs" ? props.whose.arena : null;
  const team = props.whose.side === "ours" ? (props.whose.team ?? null) : null;
  // The account's copies by kind, once — not a roster scan per cell.
  const copiesOf = useMemo(() => {
    const by = new Map<number, number[]>();
    for (const c of data?.champions ?? []) {
      const k = baseTypeId(c.typeId);
      by.set(k, [...(by.get(k) ?? []), c.id]);
    }
    return by;
  }, [data]);
  // A row is a TYPE (its id is the type id): an opponent's face reads her
  // average, one of ours the copy of that type the team fields, else the
  // account's one copy of it (several copies name no one: her type).
  const sourceOf = useCallback(
    (row: RosterChamp): FaceSource => {
      if (theirs)
        return arena ? metSourceOf("theirs", { arena })(row) : { k: "kind", typeId: row.typeId };
      const copies = copiesOf.get(baseTypeId(row.typeId)) ?? [];
      const inTeam = team?.order.find((id) => copies.includes(id));
      const id = inTeam ?? (copies.length === 1 ? copies[0] : null);
      return ownSource({ id, typeId: row.typeId }, id != null ? teamSavedOf(team, id) : null);
    },
    [theirs, arena, team, copiesOf],
  );
  const account = useMemo(
    () => (data && heroes ? catalogueAccount(data, heroes, met) : null),
    [data, heroes, met],
  );
  if (!account) return null;
  const named = (ids: number[]) => ids.map((id) => ({ type_id: id, name: heroOf(id)?.name ?? "" }));
  return (
    <ChampTableDialog
      // The log lands after the dialog opens: the table opens again on it,
      // so "met in PvP" is the list it opens on, not an empty one skipped.
      key={met.length > 0 ? "met" : "none"}
      catalogue
      sourceOf={sourceOf}
      data={account}
      heroOf={heroOf}
      selectedId={null}
      onSaveTags={() => {}}
      title={props.heading}
      mode={props.mode}
      pickOnClick={props.mode === "pick"}
      initialSelection={props.initial}
      applyLabel={props.applyLabel}
      scopes={[
        ...(props.scopes ?? []).map((sc) => ({ ...sc, browse: true })),
        { key: "met", label: t("catalogue.metScope"), ids: met, browse: true },
      ]}
      onPick={(c) => props.mode === "pick" && props.onDone(named([c.typeId]))}
      onApply={(ids) => props.onDone(named(ids))}
      onClose={props.onClose}
    />
  );
}
