/**
 * The Food tab's Food now list: who is food, narrowed by the champion filter
 * the other champion lists use, in one of three orders, and selected the way
 * every list selects (click, Ctrl-click, Shift-click, Ctrl+A, Esc). A
 * right-click on a face of a selection of several opens one menu over all of
 * them: the in-game lock and the Food marks, which take a set of champions.
 */
import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import SortRounded from "@mui/icons-material/SortRounded";
import type { HeroRow, RosterChamp } from "../api";
import {
  FLEX_FILL,
  FilterBar,
  RowMenu,
  rowMenuProps,
  SearchField,
  SelectionActions,
  type MenuAt,
  type SelectionVerbs,
  cardStepKey,
  fromPane,
  PANE_SX_CURSOR,
  useCursorIntoView,
} from "../components";
import { ChoiceChip } from "../choiceChip";
import { useHeroLock } from "../champLock";
import type { FaceSource } from "../faceCard";
import { useFilterSet } from "../filters/core";
import {
  CHAMP_CATALOG,
  CHAMP_DIMS,
  CHAMP_SECTIONS,
  champFilterCtx,
  champQuery,
  type ChampFilterRow,
} from "../filters/champDims";
import { useSavedFilters } from "../filters/presets";
import { useFold, useT, type I18nKey } from "../i18n";
import { useMarkerLabel } from "../icons";
import {
  champIndex,
  champRowOf,
  equipState,
  forestFilterOf,
  usedTags as usedTagsOf,
  visibleTagsOf,
  type AccountData,
} from "../optimizer/model";
import { FaceStrip, rankOrder, rarityOrder, rosterOrder } from "../rosterPicker";
import { useSessionState } from "../uiSession";
import { CONTROLS } from "../theme";
import { useFoodMarks } from "./foodMarks";

/** A face here is the account's own champion, as she stands now. */
// The list shows her rank and ascension on the face; it needs no card.
const NO_CARD = (): FaceSource => ({ k: "noCard", why: "silent" });

export type FoodSort = "rank" | "rarity" | "game";
/** The order the list opens in, and `food.now`'s when none is asked. */
export const DEFAULT_FOOD_SORT: FoodSort = "game";
export const FOOD_ORDER: Record<FoodSort, (a: RosterChamp, b: RosterChamp) => number> = {
  rank: rankOrder,
  rarity: rarityOrder,
  game: rosterOrder,
};
/** The sort chip's word for each order. */
const SORT_LABEL: Record<FoodSort, I18nKey> = {
  rank: "filter.rank",
  rarity: "champTable.sortRarity",
  game: "champTable.inGameOrder",
};

export function FoodNowList(props: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  foodNow: ReadonlySet<number>;
}) {
  const t = useT();
  const fold = useFold();
  const { data, heroOf, foodNow } = props;
  const champById = useMemo(() => champIndex(data.champions), [data.champions]);
  const rows = useMemo<ChampFilterRow[]>(
    () =>
      data.champions.flatMap((c) => {
        const row = foodNow.has(c.id) ? champRowOf(c.id, champById, heroOf) : null;
        return row
          ? [
              {
                row,
                champ: c,
                tags: visibleTagsOf(data.tags, "champions", c.id),
                equip: equipState(c),
                food: true,
              },
            ]
          : [];
      }),
    [data.champions, data.tags, foodNow, champById, heroOf],
  );

  // The champion filter of every other champion list, over the food only.
  const markerLabel = useMarkerLabel();
  const filterCtx = useMemo(
    () =>
      champFilterCtx(
        rows,
        data.tags,
        usedTagsOf(
          data.tags,
          "champions",
          rows.map((r) => r.row.id),
        ),
        markerLabel,
        t,
        fold,
        forestFilterOf(data.teams),
      ),
    [rows, data.tags, data.teams, markerLabel, t, fold],
  );
  const filter = useFilterSet("farm:foodNow", CHAMP_DIMS, CHAMP_SECTIONS, filterCtx, rows);
  const saved = useSavedFilters(CHAMP_CATALOG, filter);
  const query = filter.get(champQuery);
  const narrowed = filter.active || query.trim() !== "";

  const [sort, setSort] = useSessionState<FoodSort>("farm:foodNowSort", () => DEFAULT_FOOD_SORT);
  const shown = useMemo(
    () =>
      rows
        .filter(filter.predicate)
        .map((r) => r.row)
        .sort(FOOD_ORDER[sort]),
    [rows, filter.predicate, sort],
  );
  const shownIds = useMemo(() => shown.map((r) => r.id), [shown]);

  // The selection: only champions who are still food count.
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set());
  const selected = useMemo(
    () => new Set([...picked].filter((id) => foodNow.has(id))),
    [picked, foodNow],
  );
  const anchorRef = useRef<number | null>(null);
  // The face the keys stand on; Shift + a key selects from the anchor to it.
  const [cursor, setCursor] = useState<number | null>(null);
  const click = (id: number, e: MouseEvent) => {
    setCursor(id);
    const a = anchorRef.current == null ? -1 : shownIds.indexOf(anchorRef.current);
    const b = shownIds.indexOf(id);
    if (e.shiftKey && a >= 0) {
      setPicked(new Set(shownIds.slice(Math.min(a, b), Math.max(a, b) + 1)));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setPicked(next);
    } else setPicked(new Set([id]));
    anchorRef.current = id;
  };
  const verbs: SelectionVerbs = {
    shown: shownIds.length,
    selected: selected.size,
    allSelected: shownIds.every((id) => selected.has(id)),
    selectAll: () => setPicked(new Set([...selected, ...shownIds])),
    invert: () =>
      setPicked(
        new Set([
          ...[...selected].filter((id) => !shownIds.includes(id)),
          ...shownIds.filter((id) => !selected.has(id)),
        ]),
      ),
    clear: () => setPicked(new Set()),
    openSelectMenu: () => {},
  };
  const keys = (e: KeyboardEvent) => {
    if (!fromPane(e)) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === "a" || e.key === "A")) {
      e.preventDefault();
      verbs.selectAll();
    } else if (e.key === "Escape" && selected.size > 0) {
      e.preventDefault();
      verbs.clear();
    } else {
      // The faces wrap left to right.
      const at = cursor == null ? -1 : shownIds.indexOf(cursor);
      const next = cardStepKey(e.key, at, shownIds.length - 1);
      if (next == null) return;
      e.preventDefault();
      const id = shownIds[next]!;
      const a = anchorRef.current == null ? -1 : shownIds.indexOf(anchorRef.current);
      if (e.shiftKey && a >= 0) {
        setPicked(new Set(shownIds.slice(Math.min(a, next), Math.max(a, next) + 1)));
      } else {
        setPicked(new Set([id]));
        anchorRef.current = id;
      }
      setCursor(id);
    }
  };
  const listRef = useRef<HTMLDivElement | null>(null);
  useCursorIntoView(listRef, cursor);

  // One menu over a selection of several; a face alone keeps her own menu.
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
  const foodMarks = useFoodMarks();
  const heroLock = useHeroLock();
  const close = () => setMenuAt(null);
  const ids = [...selected];

  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={FLEX_FILL}>
      <SearchField
        fullWidth
        placeholder={t("champTable.searchName")}
        value={query}
        onChange={(v) => filter.set(champQuery, v)}
      />
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
        <FilterBar
          compact
          active={narrowed}
          saved={saved}
          chips={filter.chips}
          summary={null}
          onClearAll={() => {
            filter.clearAll();
            filter.set(champQuery, "");
          }}
        >
          {filter.renderPanel()}
        </FilterBar>
        <ChoiceChip
          ariaLabel={t("champTable.sortBy")}
          icon={<SortRounded sx={{ fontSize: CONTROLS.actionGlyph }} />}
          label={t(SORT_LABEL[sort])}
          value={sort}
          steady
          options={Object.entries(SORT_LABEL).map(([key, label]) => ({ key, label: t(label) }))}
          onPick={(k) => setSort(k as FoodSort)}
        />
        <Box sx={{ flex: 1 }} />
        <SelectionActions
          verbs={verbs}
          nouns="noun.champions"
          byLabel={t("champTable.selectByTeamOrTag")}
          byDetail={t("champTable.selectByDetail")}
          allAndInvertOnly
        />
      </Stack>
      {/* The list fills what the rail leaves, with a floor of its own. */}
      <Box sx={{ ...FLEX_FILL, position: "relative", minHeight: CONTROLS.slots.foodPanelMinH }}>
        <Box
          ref={listRef}
          sx={{ position: "absolute", inset: 0, overflowY: "auto", ...PANE_SX_CURSOR }}
          data-testid="farm-food-list"
          role="listbox"
          aria-multiselectable
          aria-label={t("farm.foodNow")}
          tabIndex={0}
          onKeyDown={keys}
        >
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
            {shown.map((c) => {
              const on = selected.has(c.id);
              const many = on && selected.size > 1;
              return (
                <Box
                  key={c.id}
                  role="option"
                  aria-selected={on}
                  data-cursor={c.id === cursor ? "true" : undefined}
                  aria-label={c.name ?? undefined}
                  onClick={(e) => click(c.id, e)}
                  {...(many ? rowMenuProps(t("champMenu.heading"), setMenuAt) : {})}
                  sx={{
                    display: "flex",
                    borderRadius: CONTROLS.badgeRadius,
                    border: CONTROLS.hairline,
                    // A gap inside the ring, so the selection reads apart from the rarity frame.
                    p: `${CONTROLS.hairline * 2}px`,
                    borderColor: on ? "primary.main" : "transparent",
                    bgcolor: on ? "action.selected" : "transparent",
                    userSelect: "none",
                  }}
                >
                  <FaceStrip
                    affinity
                    stars
                    sourceOf={NO_CARD}
                    champs={[c]}
                    count={1}
                    menu={!many}
                  />
                </Box>
              );
            })}
          </Box>
        </Box>
      </Box>
      {menuAt && ids.length > 1 && (
        <RowMenu
          at={menuAt}
          onClose={close}
          heading={t("champMenu.heading")}
          name={t("tags.carriedChampions", { count: ids.length })}
          act={[...heroLock.rows(ids, close), ...foodMarks(ids, close)]}
        />
      )}
      {heroLock.note}
    </Stack>
  );
}
