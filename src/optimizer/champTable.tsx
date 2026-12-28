// The champions table — the optimizer's beefed-up roster view: sortable
// stat + gear columns over the account store (offline), desktop selection
// (click selects, ctrl/shift extend, double-click picks, right-click menu)
// with bulk tagging (the app-own tags are what guard a piece from being
// sold or upgraded). The game's own IN-GAME LOCK on a champion is deliberately
// not shown — tags replace it. Star rank lives ON the avatar (SFC gear-inspector treatment);
// no column narrows as virtualized rows come and go (`steadyColumnsSx`).

import { useChampFaces } from "../champFacesContext";
import { useColumnPages, useHeldColumns, useWindowShape } from "../responsive";
import { ChampFace } from "../champFaceParts";
import { ModelPanel } from "../model3d/modelDialog";
import type { FaceSource } from "../faceCard";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDraggable } from "@dnd-kit/core";
import { flushSync } from "react-dom";
import {
  hasSessionState,
  useRetainedState,
  useSessionState,
  useStableCallback,
} from "../uiSession";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import MenuList from "@mui/material/MenuList";
import Skeleton from "@mui/material/Skeleton";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import AddRounded from "@mui/icons-material/AddRounded";
import SortRounded from "@mui/icons-material/SortRounded";
import ChangeCircleRounded from "@mui/icons-material/ChangeCircleRounded";
import GridViewRounded from "@mui/icons-material/GridViewRounded";
import ViewListRounded from "@mui/icons-material/ViewListRounded";
import ViewAgendaRounded from "@mui/icons-material/ViewAgendaRounded";
import Snackbar from "@mui/material/Snackbar";
import {
  CHAMP_VIEW_KEY,
  CHAMP_VIEWS,
  type AppConfig,
  type ChampSurface,
  type ChampView,
  type HeroRow,
  type RosterChamp,
  type HeroBaseStats,
  api,
} from "../api";
import { uiMsgFromError } from "../appMessages";
import {
  AppDialog,
  CollectionHeader,
  collectionSummary,
  EditTagsDialog,
  FILL_HEIGHT,
  FilterBar,
  FlagTile,
  FLEX_FILL,
  FRAMED_SCROLL_HOST,
  GestureLegend,
  MenuRow,
  PANE_SX_CURSOR,
  PANE_SX_NO_CURSOR,
  SCROLL_PANE,
  SearchField,
  SelectionActions,
  SelectByMenu,
  teamGroupLabel,
  SubmenuMark,
  SubmenuRow,
  tagMenuItems,
  tagVerbRows,
  TipContent,
  TipList,
  type NamedSet,
  type SelectionVerbs,
  useConfirm,
  Explainer,
  ValueRow,
  TruncatedText,
  useClearTags,
  useNowMs,
  markName,
  nameMarks,
  Sheet,
  IconPopover,
  scrollParent,
  type MenuAt,
  RowMenu,
} from "../components";
import { champHit } from "../heroKind";
import { TeamNameDialog } from "../teamNameDialog";
import { TeamPickMenu } from "./teamMode";
import { ChampCard, ChampCardSkeleton, wornSetsIndexed } from "./gearDetail";
import {
  ChampGridCell,
  ChampGridCellSkeleton,
  ChampTableHead,
  ChampTableRow,
  NoteDot,
  NoteWords,
  CATALOGUE_COLUMN_COUNT,
  COLUMN_COUNT,
  COPY_COLUMNS,
  SPACER_CELL_SX,
  CATALOGUE_TABLE_WIDTH,
  COMPACT_TABLE_SX,
  TABLE_WIDTH,
  tableWidth,
  type SortKey,
  type ChampRowData,
  sortsAscFirst,
} from "./champRows";
import { EquipPlanDialog, type EquipTarget } from "../equipPlan";
import { cursorMenuAt, flipIds, rangeIds, withIds } from "./selection";
import { planSpareEquip, type SpareCandidate, type SpareFamilies } from "./spareGear";
import {
  LeavingFrame,
  SelectedOnlyTile,
  useGraceMs,
  useSelectedOnly,
  type Leaving,
} from "../selectedOnly";
import { usageBucket } from "../usage";
import { useMarkerLabel } from "../icons";
import { roleRank, useHeroAuras, useHeroEffects } from "../champIdentity";
import { champEffectsOf, type ChampEffects } from "../filters/effectDims";
import type { HeroEffects } from "../api";
import { nameWithCopy, numberedNames, useCopyMarks } from "../copyMarks";
import { useCopyNumberRow } from "../copyNumberMenu";
import { ALL_LOCATIONS, rosterOrder, soulCollectionOrder } from "../rosterPicker";
import { SoulLine } from "../soulLines";
import { DEFAULT_SPARE_SOUL_DAYS } from "../appConsts";
import { spareSouls, type SoulKind } from "../souls";
import gameSurface from "../gameSurface";
import { GameIcon } from "../icons";
import { useFilterSet } from "../filters/core";
import {
  CHAMP_CATALOG,
  CATALOGUE_DIMS,
  CHAMP_DIMS,
  CHAMP_SECTIONS,
  altFormOf,
  champAffinity,
  champFilterCtx,
  champRole,
  champGearTags,
  champTags as champTagsDim,
  champLocations,
  champQuery,
  formPickedBy,
  shownForm,
  focusHasClause,
  focusHasSet,
  focusHasTag,
  rowFocusOf,
  type RowFocus,
  scopeRank,
  scopesOf,
} from "../filters/champDims";
import { useSavedFilters } from "../filters/presets";
import { usePruneTagFilter } from "../filters/tagFilter";
import { CONTROLS, steadyColumnsSx, TABULAR } from "../theme";
import { appLocale } from "../i18n/locale";
import { useFoodMarks } from "../farm/foodMarks";
import { useHeroLock } from "../champLock";
import { ROSTER_DAMAGE_TIP, type RosterDamageMap, useRosterDamage } from "./rosterDamage";
import { useApp } from "../state";

import { ehp } from "../stats";
import { windowRange } from "../windowRange";
import { useFold, useT, type I18nKey } from "../i18n";
import {
  champIndex,
  type AccountData,
  auraClausesOf,
  blessingInfo,
  capstoneMasteriesOf,
  champDisplayName,
  type ChampLocation,
  type Tags,
  currentTotals,
  DEF_AXIS,
  equipState,
  relicInfo,
  setName,
  type Teams,
  addTeamMembers,
  newTeam,
  HP_AXIS,
  ignoreDefWith,
  pieceIndex,
  rosterRows,
  type UiChampion,
  type UiPiece,
  usedTags as usedTagsOf,
  visibleTagsOf,
  withTag,
  allTagged,
  teamMemberIds,
  STAT_LABELS,
  inStatOrder,
  forestFilterOf,
  groupTeamIds,
  hasTeamSections,
  orderedTeamIds,
} from "./model";
import { ChoiceChip } from "../choiceChip";
import { MenuIcon } from "../menuIcons";

/** One type's effects as the filter reads them, built once per type. */
const EFFECTS_BY_TYPE = new WeakMap<HeroEffects, ChampEffects>();
const NO_EFFECTS: ChampEffects = { families: new Set(), others: new Set() };
function effectsOfType(e: HeroEffects | null): ChampEffects {
  if (e == null) return NO_EFFECTS;
  let out = EFFECTS_BY_TYPE.get(e);
  if (!out) EFFECTS_BY_TYPE.set(e, (out = champEffectsOf(e.statuses, e.others)));
  return out;
}

/** "roster" = the in-game roster order (rosterOrder); everything else is a
 *  column override. */

/** The view a surface OPENS as, or the table when settings aren't loaded yet
 *  — the view that shows the most about a champion, so nothing is hidden
 *  before the config lands. Reads the surface→setting mapping from `api.ts`
 *  (`CHAMP_VIEW_KEY`), where the config shape it indexes also lives. */
export function viewFromConfig(surface: ChampSurface, r?: AppConfig["roster"]): ChampView {
  return r?.[CHAMP_VIEW_KEY[surface]] ?? "table";
}

/** The view buttons' icons and their hovers — one row per view, so adding a
 *  view is this table plus the cell body, never a hunt through the toolbar. */
const VIEW_ICON: Record<ChampView, typeof GridViewRounded> = {
  grid: GridViewRounded,
  table: ViewListRounded,
  card: ViewAgendaRounded,
};
const VIEW_TIP: Record<ChampView, I18nKey> = {
  grid: "champTable.portraitsOnly",
  table: "champTable.tableWithStats",
  card: "champTable.fullCards",
};

/** THE view switch — the three buttons every champion list wears, in one
 *  order with one set of hovers. Exported because the Teams screen draws its
 *  members through its own virtualizer (a saved snapshot's drift is not a
 *  roster row) but must offer the same control, in the same order, meaning
 *  the same three things. */
export function ChampViewButtons({
  view,
  onChange,
  dimmedWhy,
}: {
  view: ChampView;
  onChange: (v: ChampView) => void;
  /** Why the buttons cannot switch now (the Index's Souls view draws its
   *  own lines): they stay in place, dimmed, and say so on hover. */
  dimmedWhy?: string;
}) {
  const t = useT();
  // Icon segments: the hover's words are each button's accessible NAME.
  return (
    <ValueRow
      bare
      label={t("champTable.view")}
      value={view}
      onChange={onChange}
      disabled={dimmedWhy != null}
      options={CHAMP_VIEWS.map((v) => {
        const Icon = VIEW_ICON[v];
        return {
          value: v,
          label: t(VIEW_TIP[v]),
          icon: <Icon fontSize="small" />,
          hover: dimmedWhy,
        };
      })}
    />
  );
}

/** The configured default places, or all three when settings aren't loaded
 *  yet (never an empty set — that would open the list showing nothing). */
function locationsFromConfig(r?: AppConfig["roster"]): ChampLocation[] {
  const on = r
    ? ALL_LOCATIONS.filter((l) =>
        l === "collection" ? r.show_collection : l === "vault" ? r.show_vault : r.show_reserve,
      )
    : ALL_LOCATIONS;
  return on.length > 0 ? on : ALL_LOCATIONS;
}

const T = CONTROLS.champTable;
const OVERSCAN = 5;
/**
 * Extra rows the PORTRAIT grid mounts beyond the viewport.
 *
 * The window is driven by React state from `onScroll`, so the browser scrolls
 * the pixels immediately and the cells only follow on the next commit. A free
 * spinning wheel outruns that: measured one frame after a flick, the viewport
 * was blank for its full height before the re-render landed ("the scroll jumps up and down").
 *
 * Overscan is the buffer that keeps something painted in that window, and it
 * must be counted in ROWS OF CELLS: a grid row is ~100px against the table's
 * ~33px, so the table's 5 rows are a third of the buffer here for triple the
 * scroll distance. This covers about a viewport in each direction — enough to
 * stay painted through a fast flick, while still mounting a small fraction of
 * a 1500-champion roster (the reason this is virtualized at all).
 */
const GRID_OVERSCAN = 8;

/**
 * SCROLLING SKELETONS. Overscan keeps a fast flick
 * painted, but what it paints is the REAL cell — avatar, identity band, a
 * whole card — for every row the wheel drags in, and a free-spinning wheel
 * drags in hundreds. The rule here: a cell is drawn for real once it has
 * been drawn for real at IDLE; while a scroll is in flight, a cell that never
 * was is a skeleton — the same box, a disc and a few lines — and fills in
 * `scrollIdleMs` after the wheel stops.
 *
 * What that means in practice: a wheel notch scrolls ~one row, which was
 * already realized in the overscan band, so a normal scroll never sees a
 * skeleton; only a flick that outruns the band does, and it sees card-shaped
 * blocks instead of a blank — or a stutter while a hundred cards mount.
 *
 * `ids` are the rows in the current window (overscan included); the set
 * grows as they are realized and is exactly "what was painted before this
 * scroll started". Kept as STATE, not a ref: the render reads it.
 */
function useRealized(ids: number[], scrolling: boolean): Set<number> {
  const [realized, setRealized] = useState<Set<number>>(() => new Set());
  // The window as a string, so an effect keyed on it does not re-run for a
  // freshly built array of the same ids.
  const key = ids.join(",");
  useEffect(() => {
    if (scrolling) return;
    // Recording what THIS commit drew for real is an effect by nature: the
    // set must lag the render by one commit, or the very first scroll would
    // find nothing realized and skeleton the whole viewport.
    // Nor is it derived state: it is a MEMORY of past idle renders, which
    // no render can compute from its inputs — that is the whole point.
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-you-might-not-need-an-effect/no-derived-state
    setRealized((prev) => {
      let next = prev;
      for (const id of ids) {
        if (next.has(id)) continue;
        if (next === prev) next = new Set(prev);
        next.add(id);
      }
      // The same set back when nothing is new — no re-render.
      return next;
    });
    // `ids` is rebuilt every render; `key` is its content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrolling, key]);
  return realized;
}

/** A table row's stand-in while a scroll is in flight (`useRealized`): the
 *  row's own height, one line sketched in. */
function ChampRowSkeleton({ columns }: { columns: number }) {
  return (
    <TableRow sx={{ height: T.row }}>
      <TableCell colSpan={columns}>
        <Skeleton variant="text" width={CONTROLS.inspector.skeletonLine} />
      </TableCell>
    </TableRow>
  );
}
// Row-level `sx` objects, hoisted OUT of the render. An inline object literal
// is a new identity every time, so emotion re-serializes the same style for
// every row on every scroll frame — with ~14 cells a row that dominated the
// scroll cost (measured 112 ms median per scroll step; ~33 ms hoisted).
/** Portrait-grid cell: the avatar plus one name line under it. Same
 *  virtualization rule as the table — a 1500+ champion account must never
 *  mount every avatar at once (that flooded the game's icon lookups and
 *  crashed the client). */
/// `nameBand` is reserved height for up to two name lines — cell = avatar +
/// band + padding, so every cell is the same height whatever the name does.
/// Values live in the theme (`CONTROLS.champGrid`), like every size token.
const GRID = CONTROLS.champGrid;
/** One grid ROW's height: the cell plus the gap under it. The ONE definition —
 *  the grid's spacer heights and the parent's cursor / scroll-into-view maths
 *  must agree to the pixel, or an arrow-key move scrolls a row to an offset the
 *  spacers did not reserve. */
const GRID_PITCH = GRID.cell + GRID.gap;
/** The CARD view's own cell box and pitch — the same contract as the portrait
 *  grid's, one size up. Both cell views read their geometry through
 *  `cellGeom` below, so the virtualizer has ONE body of maths rather than a
 *  branch per view. */
const CARD = CONTROLS.champCard;
const CARD_PITCH = CARD.cellH + CARD.gap;

/** A cell view's geometry: the cell box, the gap around it, and the row
 *  pitch the spacer heights and the cursor maths must both use. */
function cellGeom(view: ChampView): { w: number; h: number; gap: number; pitch: number } {
  return view === "card"
    ? { w: CARD.cellW, h: CARD.cellH, gap: CARD.gap, pitch: CARD_PITCH }
    : { w: GRID.cellW, h: GRID.cell, gap: GRID.gap, pitch: GRID_PITCH };
}

/**
 * The portrait view of the same filtered rows: avatar + name, no stats. Shares
 * the table's selection, context menu and double-click-to-pick, so switching
 * views never changes what a click does.
 *
 * Virtualized by ROW of cells, the same rule the table follows — only the
 * visible band mounts, because mounting 1500+ avatars floods the game's icon
 * lookups. Columns come from the measured width so the band maths stays honest
 * when the host resizes.
 *
 * Every cell is a memoized `GridEntry`. The host re-renders on EVERY scroll
 * event (the pane's `onScroll` commits synchronously, on purpose), and
 * re-rendering eighty champion cards — each indexing the vault and deriving
 * her sheet — on every wheel notch was the stutter.
 * Now a scroll re-renders this band's bookkeeping and the cells that just
 * entered it; a cell whose row, tick, cursor and skeleton state are unchanged
 * is skipped. The host's handlers are fresh closures per render, so they are
 * pinned HERE (`useStableCallback`), next to the memo they serve, rather than
 * threaded through the host's chain of helpers.
 */
function ChampGrid({
  cells,
  data,
  heroOf,
  rosterDamage,
  pieceById,
  scrollTop,
  viewH,
  cols,
  measureRef,
  checked,
  cursor,
  selectedId = null,
  onSelect,
  onPick,
  pickOnClick = false,
  onContext,
  rowDrag,
  dragRows,
  leaving,
  onHold,
  view,
  scrolling,
  sourceOf,
  catalogue = false,
  noteOf,
}: {
  /** See ChampTable.noteOf. */
  noteOf?: (row: RosterChamp) => string | null;
  cells: { row: RosterChamp; champ?: UiChampion }[];
  /** The cells are champion kinds: a card draws no gear. */
  catalogue?: boolean;
  /** What a cell's face is, where the host knows better than "her copy now"
   *  (the catalogue). */
  sourceOf?: (row: RosterChamp) => FaceSource;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Handed down to the hover plates — the TABLE owns the one sweep. */
  rosterDamage?: RosterDamageMap | null;
  /** The vault by id — the table's one index, shared by every card and
   *  hover plate here instead of each indexing the vault for itself. */
  pieceById: Map<number, UiPiece>;
  scrollTop: number;
  viewH: number;
  /** Column count — the PARENT derives it from the width this grid reports
   *  through `measureRef`, because the keyboard cursor (Up/Down = one row of
   *  cells) and the scroll-into-view maths live there. */
  cols: number;
  /** A React 19 ref CALLBACK that returns its own cleanup — the returned
   *  function is what disconnects the resize observer. Typed to say so: a
   *  replacement returning `void` makes React fall back to calling the ref
   *  with `null` instead, and every remount leaks an observer. */
  measureRef: (el: HTMLDivElement) => () => void;
  checked: Set<number>;
  /** The keyboard cursor's row id (marked `data-cursor` for the ring). */
  cursor: number | null;
  /** The page's own subject — the cell states it (`aria-current`), as the
   *  table row does. */
  selectedId?: number | null;
  onSelect: (id: number, e: React.MouseEvent) => void;
  /** A double-click PICKS in both modes, exactly as a table row does — so
   *  every host passes it, and the cell wires the gesture unconditionally.
   *  The table BINDS the live ticks into it, so the cell forwards one
   *  argument and never has to know about them. */
  onPick: (champ: RosterChamp) => void;
  /** Commit on a single click instead of a double — see `pickOnClick`. */
  pickOnClick?: boolean;
  onContext: (id: number, at: MenuAt) => void;
  /** See ChampTable.rowDrag. `dragRows` is the selection it is called with,
   *  memoized by the host: it is a real input of every cell's drag payload
   *  (a drag of a ticked row carries the whole selection), so it is passed
   *  as data rather than closed over — a cell that did not re-render since
   *  the selection changed would otherwise drag a stale one. */
  rowDrag?: (row: RosterChamp, checked: RosterChamp[]) => Record<string, unknown>;
  dragRows?: RosterChamp[];
  /** Selected only: the rows on their way out, and the pointer holding one. */
  leaving: ReadonlyMap<number, Leaving>;
  onHold: (id: number, paused: boolean) => void;
  /** Which CELL is drawn: the portrait tile, or the full champion card. The
   *  windowing, selection, cursor and drag wiring below are identical for
   *  both — only the cell body and its box differ. */
  view: Exclude<ChampView, "table">;
  /** A scroll is in flight (the host's idle timer) — see `useRealized`. */
  scrolling: boolean;
}) {
  const geo = cellGeom(view);
  const rowCount = Math.ceil(cells.length / cols);
  const [firstRow, lastRow] = windowRange(scrollTop, viewH, geo.pitch, rowCount, GRID_OVERSCAN);
  const visible = cells.slice(firstRow * cols, lastRow * cols);
  const realized = useRealized(
    visible.map((c) => c.row.id),
    scrolling,
  );
  // The pinned identities the memoized cells receive (see the note above).
  // `rowDrag` is NOT pinned: the cell calls it during render (the drag
  // payload is a render-time prop), which a `useStableCallback` forbids —
  // its closure refreshes in a layout effect, one render late. The host
  // memoizes its own `rowDrag` instead.
  const select = useStableCallback(onSelect);
  const pick = useStableCallback(onPick);
  const context = useStableCallback(onContext);

  return (
    <Box ref={measureRef} sx={{ p: `${geo.gap}px` }}>
      {/* Spacers stand in for the un-mounted bands so the scrollbar matches
          the full list. */}
      <Box sx={{ height: firstRow * geo.pitch }} />
      {/* An EXPLICIT column count, never `auto-fill`. The spacer heights above
          and below are computed from `cols`, so the browser laying the band out
          in a DIFFERENT number of columns would make the content height depend
          on the scroll position — the one input that turns a scroll correction
          into a loop. With the width read fixed above the two agree anyway;
          deriving both from one number means they cannot drift apart again. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, ${geo.w}px)`,
          gap: `${geo.gap}px`,
          justifyContent: "start",
        }}
      >
        {visible.map(({ row, champ }) => (
          <GridEntry
            key={row.id}
            row={row}
            champ={champ}
            view={view}
            // Not yet drawn for real, mid-scroll: the skeleton (see
            // `useRealized`). Same key, so it is replaced in place.
            real={!scrolling || realized.has(row.id)}
            data={data}
            heroOf={heroOf}
            rosterDamage={rosterDamage}
            pieceById={pieceById}
            checked={checked.has(row.id)}
            selected={row.id === selectedId}
            cursor={row.id === cursor}
            pickOnClick={pickOnClick}
            onSelect={select}
            onPick={pick}
            onContext={context}
            rowDrag={rowDrag}
            dragRows={dragRows}
            sourceOf={sourceOf}
            catalogue={catalogue}
            note={noteOf?.(row) ?? null}
            leaving={leaving.get(row.id)}
            onHold={onHold}
          />
        ))}
      </Box>
      <Box sx={{ height: Math.max(0, (rowCount - lastRow) * geo.pitch) }} />
    </Box>
  );
}

/**
 * ONE cell of `ChampGrid` — the skeleton, the portrait tile or the full
 * card, with its hover plate and its drag wrapper. MEMOIZED, which is the
 * point of its existence as a component: the props are records the host
 * memoizes (`row`, `champ`, `data`, `pieceById`, `dragRows`), primitives,
 * and the pinned callbacks, so React's shallow compare is exact and a
 * scroll event leaves an unchanged cell alone. The per-row closures that
 * bind the handlers to THIS row are minted in here, where they cost nothing
 * — minted in the grid's loop they were new props on every cell every frame.
 */
const GridEntry = memo(function GridEntry({
  row,
  champ,
  view,
  real,
  data,
  heroOf,
  rosterDamage,
  pieceById,
  checked,
  selected,
  cursor,
  pickOnClick,
  onSelect,
  onPick,
  onContext,
  rowDrag,
  dragRows,
  sourceOf,
  catalogue,
  note,
  leaving,
  onHold,
}: {
  row: RosterChamp;
  champ?: UiChampion;
  catalogue: boolean;
  /** See ChampTable.noteOf. */
  note: string | null;
  view: Exclude<ChampView, "table">;
  sourceOf?: (row: RosterChamp) => FaceSource;
  /** Drawn for real (false = the mid-scroll skeleton, see `useRealized`). */
  real: boolean;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  rosterDamage?: RosterDamageMap | null;
  pieceById: Map<number, UiPiece>;
  /** Ticked. */
  checked: boolean;
  /** The page's own subject (`aria-current`). */
  selected: boolean;
  /** The keyboard cursor rests here. */
  cursor: boolean;
  pickOnClick: boolean;
  onSelect: (id: number, e: React.MouseEvent) => void;
  onPick: (champ: RosterChamp) => void;
  onContext: (id: number, at: MenuAt) => void;
  rowDrag?: (row: RosterChamp, checked: RosterChamp[]) => Record<string, unknown>;
  dragRows?: RosterChamp[];
  leaving?: Leaving;
  onHold: (id: number, paused: boolean) => void;
}) {
  // Shared by both cell bodies: one click/double-click/right-click contract,
  // so a champion answers the same gestures whichever view is on.
  // `pickOnClick` alone decides whether ONE click commits — the host has
  // already folded its mode into it, exactly as the table row's own handler
  // does.
  const onClick = (e: React.MouseEvent) => (pickOnClick ? onPick(row) : onSelect(row.id, e));
  const onDoubleClick = () => onPick(row);
  const menu = {
    title: nameWithCopy(row.name ?? "", row),
    open: (at: MenuAt) => onContext(row.id, at),
  };
  // The CARD view draws the full summary in the cell, so it needs the synced
  // champion; a row the account has no record for (an alt form the sweep
  // never saw) falls back to the portrait cell rather than rendering an
  // empty card.
  const asCard = view === "card" && champ != null;
  const cell = !real ? (
    view === "card" ? (
      <ChampCardSkeleton />
    ) : (
      <ChampGridCellSkeleton />
    )
  ) : asCard ? (
    <ChampCard
      gear={!catalogue}
      champ={champ}
      data={data}
      heroOf={heroOf}
      rosterDamage={rosterDamage}
      pieceById={pieceById}
      selected={checked}
      cursor={cursor}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      menu={menu}
    />
  ) : (
    <ChampGridCell
      row={row}
      champ={champ}
      noted={note != null}
      selected={selected}
      checked={checked}
      cursor={cursor}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      menu={menu}
    />
  );
  // Her face opens her card: her copy now, or what the host says she is
  // (the catalogue), the host's note stacked above it. The CARD view
  // already IS that card, so it opens none around itself — a note there is
  // its one hover, with a dot over the card (the portrait cell a card view
  // falls back to draws its own). The cell's right-click is the table's
  // own menu.
  const hovered = !real ? (
    cell
  ) : view !== "card" ? (
    <ChampFace
      champ={champ ?? row}
      name={nameWithCopy(row.name ?? "", row)}
      source={sourceOf ? sourceOf(row) : { k: "copy", heroId: row.id, rosterDamage }}
      info={note != null ? <NoteWords note={note} /> : undefined}
      menu={false}
    >
      {cell}
    </ChampFace>
  ) : note != null ? (
    <Explainer tip={note}>
      {asCard ? (
        <Box sx={{ position: "relative" }}>
          {cell}
          <NoteDot />
        </Box>
      ) : (
        cell
      )}
    </Explainer>
  ) : (
    cell
  );
  const framed = (
    <LeavingFrame leaving={leaving} onHold={(p) => onHold(row.id, p)}>
      {hovered}
    </LeavingFrame>
  );
  return rowDrag && dragRows ? (
    <RowDrag id={row.id} data={rowDrag(row, dragRows)}>
      {framed}
    </RowDrag>
  ) : (
    framed
  );
});
/** What "n" means for a set on the hover plate: a fixed set is counted in
 *  COMPLETE sets (4 Savage pieces = one), while scaling and accessory sets
 *  pay per piece and are counted that way. */

type ChampTableProps = {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  selectedId: number | null;
  /** Open ON this champion: her row ticked, the cursor on it, scrolled into
   *  view (a jump from her champion menu). Read once, as the table mounts. */
  focusId?: number | null;
  /** Receives the whole row, not just its id: a picker host may need the
   *  TYPE id and the name (plans name a champion by both), and the row is
   *  the same `RosterChamp` the live roster surface speaks.
   *
   *  In SELECT mode it also receives the ticks as they stand — the double
   *  click is "tick her and apply" in one gesture, so it has to carry what
   *  the Apply button would have carried (unticking
   *  the team and then double-clicking somebody threw the unticks away,
   *  because the host read its own committed membership instead). Undefined
   *  in pick mode, where there is no tick set to speak of. */
  onPick: (champ: RosterChamp, checked?: number[]) => void;
  /** Optional "cue them reserving" menu action, over the selection: `add` is
   *  called once per ticked champion that can reserve. `refusalFor` returns
   *  why a champion cannot (undefined = she can). */
  onCueReserving?: {
    add: (champ: RosterChamp) => void;
    refusalFor: (champ: RosterChamp) => string | undefined;
  };
  /** dialog variant only. */
  onClose?: () => void;
  /** dialog variant only: what this picker is FOR ("Add champion to the
   *  team"). Defaults to the collection's own name. */
  title?: string;
  onSaveTags: (tags: Tags) => void;
  /** Enables the context menu's "Add to team" section — the selection joins
   *  a named TEAM (the Teams page), its worn gear frozen as each member's
   *  saved setup. */
  onSaveTeams?: (teams: Teams) => void;
  /** Enables the context menu's pool-exclusion toggle: the ids currently
   *  excluded from the optimized champion's gear pool, and the write-back.
   *  Opt-in (like `onSaveTeams`) because it edits ONE champion's
   *  settings — it belongs only where those settings are on screen, which is
   *  the Optimizer's own picker. Elsewhere the table would silently edit a
   *  champion the user cannot see. */
  excludedFromPool?: number[];
  onSetExcludedFromPool?: (ids: number[]) => void;
  /** WHOSE pool it is — the champion being optimized. She is never excluded
   *  from her own: her gear is always in it, so offering it would store a
   *  choice with no effect.
   *
   *  Stated, not read off `selectedId`. That worked
   *  only while the picker also marked her row, and the subject dialog marks
   *  no row at all — so the guard silently lapsed and she could be excluded
   *  from her own pool. A rule about WHOSE SETTINGS these are cannot hang on
   *  what the list happens to highlight. */
  poolOwner?: number | null;
  /** Enables the context menu's "Clear optimizer settings" — puts the
   *  selection's optimizer setup back to the factory defaults.
   *  Every panel at once, which is what makes it worth a menu
   *  entry: the alternative is eight per-panel Resets on the Optimizer, per
   *  champion.
   *
   *  Opt-in like `onSetExcludedFromPool`, and for the same reason: it WRITES
   *  a champion's settings, so it belongs only where the host actually owns
   *  that write. The host decides where the clear lands — a team's copy of a
   *  member, or her own document. */
  onClearSettings?: (ids: number[]) => void;
  /** A SCOPE the table can be narrowed to, with the narrowing ON by default
   *  (the copy-between-champions pickers).
   *
   *  Copying a panel is nearly always about the team on screen, and a
   *  300-row roster buries the four champions the question is actually
   *  about. It is a toggle, not a hard filter: the whole roster is one
   *  click away, because copying to a champion outside the team is a real
   *  (if rarer) thing to want.
   *
   *  Several may be offered — the team on screen, the queue
   *  — and at most one narrows at a time: the first is on when
   *  the dialog opens, picking another switches to it, picking the lit one
   *  widens to the whole roster. An empty one gets no toggle. In select
   *  mode, switching to one ticks exactly its champions. */
  scopes?: {
    key: string;
    label: string;
    ids: number[];
    /** A list to LOOK in, never ticked by switching to it (the champions
     *  met in PvP: picking a ban among them is not banning them all). */
    browse?: boolean;
  }[];
  /** Enables the context menu's "Fill empty slots with spare gear" — parking
   *  unequipped pieces on the selection to free vault space, through the
   *  shared equip-plan dialog. Opt-in (the Champions page): equipping is a
   *  WRITE, and a picker dialog is no place to start one. */
  equipSpares?: boolean;
  /** The saved-confirmation's "View" action (jump to the Teams page). */
  onShowTeams?: () => void;
  /** "pick" = double-click chooses ONE champion (the optimizer header);
   *  "select" = the same table used as a multi-picker — the selection is the
   *  result, confirmed with the Apply button (e.g. pool exclusions). */
  mode?: "pick" | "select";
  /** select mode: rows checked when the dialog opens. */
  initialSelection?: number[];
  /** select mode: the Apply button label. A FUNCTION where the verb counts
   *  what it is about to commit ("New team from these (4)") — the tick count
   *  lives in this component, so a host that wants to say it cannot build the
   *  string itself. */
  applyLabel?: string | ((count: number) => string);
  /** select mode: applying an empty selection would do NOTHING, so the verb
   *  goes dead and says why. Opt-in, because for most
   *  hosts an empty set is a real edit — clearing the pool exclusions,
   *  emptying a team — and those must stay applicable. */
  needsSelection?: boolean;
  /** Dialog only: a control of the host's own at the footer's LEFT, beside
   *  the verbs — the copy dialog's "which cards" menu. */
  footerStart?: ReactNode;
  /** select mode: receives the selection on Apply. */
  onApply?: (ids: number[]) => void;
  /** The row the user just ACTED ON (clicked, moved to by key, or outside a
   *  picker opened a menu on) — reported as it happens, so a host that
   *  already shows one of these champions can follow the pointing live, and
   *  can remember the last one for whatever its Apply commits.
   *
   *  Separate from `onApply` because ticking is about MEMBERSHIP and this is
   *  about ATTENTION: the optimizer builds its team from the tick set, but
   *  the champion whose row you just touched is the one you are looking at,
   *  whether the tick went on or came off. The host decides whether that
   *  champion is one it can show — the table does not know what a team is. */
  onActOnRow?: (champ: RosterChamp) => void;
  /** page variant: the committing row UNDER the table, drawn by the host
   *  from the live selection (the team builder offers "Add N to team" AND
   *  "Add N to bench" — two verbs, so one Apply button cannot name them).
   *  Receives the checked rows in shown order, and a `clear` to drop the
   *  ticks once they were taken.
   *
   *  THE WHOLE TICK SET, exactly what the Apply button sends — the shown
   *  ones in the list's own order, then the ticks the filter is hiding. A
   *  tick survives the filter that hides its row (the search box is how you
   *  reach a champion, not a second way to untick one), so handing over only
   *  the visible ones made a host that commits from this list silently drop
   *  champions the moment anything was typed into the box.
   *
   *  Drawn in BOTH modes: the subject dialog's footer carries the switch
   *  between them, so it has to survive the switch being thrown. In `pick`
   *  mode the checked list is whatever the one chosen row is. */
  selectionFooter?: (checked: RosterChamp[], clear: () => void) => ReactNode;
  /** Rows become DRAG SOURCES (dnd-kit; the host provides the DndContext
   *  and reads the data on drop). Called per row with the checked rows, so a
   *  drag of a ticked row can carry the whole selection. MEMOIZE it
   *  (`useCallback`): it is called while a memoized cell renders, so a fresh
   *  closure per host render re-renders every cell on every scroll event. */
  rowDrag?: (row: RosterChamp, checked: RosterChamp[]) => Record<string, unknown>;
  /** "dialog" wraps everything in a modal (the optimizer's flows);
   *  "page" renders the same toolbar + table inline — the Champions
   *  screen (shared code, not a copy — proposal §4). */
  variant?: "dialog" | "page";
  /** WHICH champion surface this is — the Champions screen, a picker, or the
   *  Teams screen. Orthogonal to `variant`, which is only chrome (modal vs
   *  inline): the team builder's roster panel is a `page` that is a
   *  PICKER, and it must open the way every other picker does.
   *
   *  It decides two things: the configured default view
   *  (Settings → Champion lists, one per surface — the three answer
   *  different questions, so they defaulted badly to one shared flag), and
   *  the key the retained filter/view state hangs off, so one surface's
   *  filter never bleeds into another's. */
  surface?: ChampSurface;
  /** Words about a champion that the picker's question makes worth
   *  saying — a role's picker: the OTHER roles she already stands in.
   *  A champion with words is marked in place, and her
   *  face's hover stacks them above her card. MEMOIZE it, like `rowDrag`. */
  noteOf?: (row: RosterChamp) => string | null;
  /** A modal whose ONLY job is picking commits on a single click — there is
   *  nothing else to do in it, so requiring a double-click is friction (the
   *  live roster picker this replaced picked on one click). The optimizer's
   *  own table keeps the double-click: there, a single click selects a row
   *  to read its stats. */
  pickOnClick?: boolean;
  /** The rows are EVERY champion of the game, not the account's
   *  (`catalogueAccount`): opens on portraits, measures no damage, and
   *  offers no tags — nothing here is owned, so nothing may be written. */
  catalogue?: boolean;
  /** What "In-game order" sorts by, where the host's rows follow another
   *  screen of the game than the roster (the Index: `indexOrder`). */
  inGameOrder?: (a: RosterChamp, b: RosterChamp) => number;
  /** The kinds the account has (base type ids), for a catalogue whose rows
   *  the Roster filter splits into had and missing (the Index page). */
  ownedKinds?: ReadonlySet<number>;
  /** The kinds the account holds souls for, by base type id (the Index
   *  page): offers the Souls tile, whose view lists one line per kind. */
  souls?: ReadonlyMap<number, SoulKind<RosterChamp>>;
  /** How many copies of each kind the account has, by base type id — for a
   *  catalogue, whose rows are kinds. A roster counts its own rows. */
  copiesOfKind?: ReadonlyMap<number, number>;
  /** Who the food settings let a farm run use up (`foodIds`): offers the
   *  Food filter. */
  foodIds?: ReadonlySet<number>;
  /** Who is placed in a faction guardian slot not yet finished: offers the
   *  Faction guardian filter. */
  guardianIds?: ReadonlySet<number>;
  /** A picker whose rows the host already narrowed (the Farm's goal picker:
   *  champions below level 60): a filter kept from last time that would
   *  open it on NO row is cleared, once, as it opens. */
  clearIfEmpty?: boolean;
  /** What a cell's face is in place of her copy now (the catalogue's: how
   *  a champion was met, or ours). MEMOIZE it, like `rowDrag`. */
  sourceOf?: (row: RosterChamp) => FaceSource;
  /** A pick on a row OUTSIDE the ticks is about THAT ROW, and the ticks are
   *  not sent.
   *
   *  For the host that reads the ticks as a TEAM — the roster's Optimize,
   *  which sends several champions to the Optimizer as an unnamed team. A
   *  right-click on an unticked champion while others are ticked is about
   *  the one under the pointer, and sending the others would build a team
   *  nobody asked for.
   *
   *  Off for the subject dialog, whose Champions tab ADDS the picked
   *  champion to the ticks instead: there a seeded tick plus a double click
   *  elsewhere is how a member joins the team on screen. */
  onlyPickedRow?: boolean;
  /** A picture of this list for a page's manual (`manualShots/`): made-up
   *  rows, state of its own under `key`, and nothing read from the game. */
  example?: ChampTableExample;
};

type ChampTableExample = {
  key: string;
  view: ChampView;
  /** The Souls view, with these souls (type id → how many) ticked. */
  soulTicks?: ReadonlyMap<number, number>;
  /** Only this part: the open filter panel, or the row menu on `row`. */
  part?: "filters" | { row: number };
};

/** The row menu as a manual's picture shows it: its rows, opened in place. */
function MenuPicture({ children }: { children?: ReactNode }) {
  return <MenuList>{children}</MenuList>;
}

/** No soul ticked in the game. */
const NO_TICKS: ReadonlyMap<number, number> = new Map();
/** How often the Souls view re-reads the game's ticks (ms). */
const SOUL_TICKS_POLL_MS = 3000;

/** The orders only the Souls view's lines answer. */
const SOUL_SORTS: ReadonlySet<SortKey> = new Set<SortKey>(["soulGrade", "copies"]);

/** The orders only a copy fills — a catalogue's table has no such column. */
const COPY_SORTS: ReadonlySet<SortKey> = new Set(COPY_COLUMNS);

/** THE champion table (SSOT roster surface) — one component, two hosts. */
export function ChampTable({
  data,
  heroOf,
  selectedId,
  focusId = null,
  onPick,
  onCueReserving,
  onClose,
  title,
  onSaveTags,
  onSaveTeams,
  onShowTeams,
  excludedFromPool,
  poolOwner = null,
  onSetExcludedFromPool,
  onClearSettings,
  scopes,
  equipSpares = false,
  mode = "pick",
  initialSelection,
  applyLabel,
  needsSelection,
  footerStart,
  onApply,
  onActOnRow,
  selectionFooter,
  rowDrag,
  variant = "dialog",
  surface = "picker",
  noteOf,
  pickOnClick = false,
  catalogue = false,
  ownedKinds,
  souls,
  copiesOfKind,
  foodIds,
  guardianIds,
  clearIfEmpty = false,
  inGameOrder: hostOrder = rosterOrder,
  sourceOf,
  onlyPickedRow = false,
  example,
}: ChampTableProps) {
  // Settings decide what a list OPENS with (places shown, grid or table);
  // the bar and the view buttons then override it for this view only.
  const { config, health } = useApp();
  // Equipping spare gear needs the live game; browsing never does.
  const online = health?.state === "online";
  const defaults = config?.roster;
  // Which attacker the eHP column is read against (Settings → Champion
  // stats). 0 until the config lands, which is also its default.
  const assumedIgnoreDef = config?.stats?.assumed_ignore_def ?? 0;
  // How far back another copy's battle keeps a soul (Settings).
  const extraDays = config?.stats?.spare_soul_days ?? DEFAULT_SPARE_SOUL_DAYS;
  // How hard each champion HITS, beside how much she takes — one cached
  // sweep for the whole roster, refetched only on a sync or an enemy edit.
  // This table is the one host that owns it: the hover plates it mounts are
  // handed the map, so a hover never triggers native work.
  const rosterDamage = useRosterDamage(catalogue || example ? null : data);
  const t = useT();
  const nowMs = useNowMs();
  // Folded for the ACTIVE language, handed to the filter catalog: a dimension
  // is a module constant and cannot call a hook.
  const fold = useFold();
  const confirm = useConfirm();
  const clearTagsOf = useClearTags(data.tags, onSaveTags);
  // Filter/sort/view state RETAINS for the app's lifetime
  // — leaving the screen or closing the dialog and coming back
  // finds it as left. The two hosts keep SEPARATE state: the dialog's
  // filter never bleeds into the Champions screen's.
  // Keyed by SURFACE, not by variant: the Champions screen and the team
  // builder's roster panel are both `page`, and sharing a key made one
  // screen's filter and view the other's.
  const sk = example
    ? `champTable:example:${example.key}`
    : `champTable:${surface}${catalogue ? ":catalogue" : ""}`;
  // Plain state, NOT `useSessionState`: the scope is on by default EVERY
  // time the picker opens. Remembering a user who
  // once widened it would defeat the default the next time they copy.
  const offered = useMemo(() => (scopes ?? []).filter((sc) => sc.ids.length > 0), [scopes]);
  const [scopedKey, setScopedKey] = useState<string | null>(() => offered[0]?.key ?? null);
  // Champions not owned have no stats to tabulate unless the host built
  // their sheets (the Index page): without them their faces are the list.
  const [storedView, setView] = useSessionState<ChampView>(`${sk}:view`, () =>
    example ? example.view : viewFromConfig(surface, defaults),
  );
  const statless = catalogue && !data.champions.some((c) => c.base != null);
  // The Souls view (the Index page): a flag on what is SHOWN, kept for the
  // session like the view itself. Offered only while souls are known.
  const [soulsPicked, setSoulsPicked] = useSessionState<boolean>(
    `${sk}:souls`,
    () => example?.soulTicks != null,
  );
  const soulsOffered = (souls?.size ?? 0) > 0;
  const soulsOn = soulsPicked && soulsOffered;
  // Its in-game order is the Soul Collection's, not the Index's.
  const inGameOrder = soulsOn ? soulCollectionOrder : hostOrder;
  /** The table's column count: a catalogue's has no copy columns. */
  const columns = catalogue ? CATALOGUE_COLUMN_COUNT : COLUMN_COUNT;
  // On a narrow window a tap on a row opens
  // her card full screen.
  const phone = useWindowShape().narrow;
  const [phoneCard, setPhoneCard] = useState<number | null>(null);
  // Wider than that but narrower than the table: the compact widths first;
  // what still does not fit scrolls sideways under her pinned column
  // (`useColumnPages`). (The box's width is read below; one render late is
  // fine — it only settles.)
  const [compactBox, setCompactBox] = useState(false);
  // Before `useColumnPages`: a new layout drops the old one's widths before
  // that weighs whether the names fit.
  const heldTable = useHeldColumns(`${appLocale()}:${compactBox}:${catalogue}`);
  const {
    onBox: tableColsBox,
    onTable: tableColsTable,
    tableSx: tableColsSx,
    width: tableBoxW,
  } = useColumnPages(compactBox);
  const compactCols = compactBox;
  const tableRef = useCallback(
    (el: HTMLTableElement | null) => {
      heldTable(el);
      tableColsTable(el);
    },
    [tableColsTable, heldTable],
  );
  const planned = tableBoxW >= tableWidth(compactCols, catalogue);
  const wantCompact = tableBoxW > 0 && tableBoxW < tableWidth(false, catalogue);
  if (wantCompact !== compactBox) setCompactBox(wantCompact);
  const view: ChampView = statless ? "grid" : storedView;
  // Two views draw CELLS in a virtualized grid and one draws table rows;
  // everything below branches on which, never on the view name. Typed as the
  // narrowing it is, so the grid's `view` prop cannot be handed "table".
  const cellView: false | Exclude<ChampView, "table"> = view !== "table" && view;
  const [pickedSort, setSortKey] = useSessionState<SortKey>(`${sk}:sortKey`, () => "roster");
  // A Souls-view order with the view off sorts as the game does.
  const sortKey: SortKey = !soulsOn && SOUL_SORTS.has(pickedSort) ? "roster" : pickedSort;
  const [sortAsc, setSortAsc] = useSessionState(`${sk}:sortAsc`, () => false);
  // Desktop selection: click = select, ctrl = toggle, shift = range from the
  // anchor, right-click = menu for the selection under the cursor.
  // RETAINED on the Champions screen, plain state in a picker. Leaving that
  // screen and coming back finds the selection as left
  // — the same promise the filter, sort and view already make.
  // A PICKER must not remember: it opens for one question, and last time's
  // ticks would be answers the user did not give this time.
  //
  // Gated on the SURFACE, not on the variant. The
  // subject dialog hosts this table as a `page` INSIDE a dialog — its own
  // frame owns the modal, so the table must not draw a second one — and
  // that made the one picker in the app that retains its ticks: reopening
  // it after the team changed showed the membership as it was before,
  // and clicking a champion then UNTICKED her. The variant is chrome; the
  // surface is what the table is FOR, and "for" is what decides this.
  const [checked, setChecked] = useRetainedState<Set<number>>(
    variant === "page" && surface !== "picker" ? `${sk}:checked` : null,
    // A select dialog opened on a list ticks that list, as switching to it does.
    () =>
      new Set(
        mode === "select" && offered.length > 0 && !offered[0].browse
          ? offered[0].ids
          : (initialSelection ?? []),
      ),
  );
  // Selected only: the toggle beside Select all.
  const only = useSelectedOnly(checked, useGraceMs());
  /** The committing verb, with the tick count where the host asked for one.
   *  Resolved ONCE, because the footer's button and the toolbar's note about
   *  it must never word the same press two ways. */
  const applyVerb =
    typeof applyLabel === "function"
      ? applyLabel(checked.size)
      : (applyLabel ?? t("champTable.applySelection"));
  const anchorRowRef = useRef<number | null>(null);
  // The keyboard CURSOR: the row id the arrow keys move and Space acts on.
  // A row id, not an index, so it survives a re-sort or re-filter; the
  // scroller holds the DOM focus (rows unmount as they scroll out) and
  // paints the ring on this row. A click puts the cursor on the clicked row.
  const [cursor, setCursor] = useState<number | null>(null);
  const [editingTags, setEditingTags] = useState(false);
  // The "Save gear to team" submenu (anchored on its context-menu item),
  // the new-preset naming dialog, and the saved confirmation.
  const [teamMenuAnchor, setTeamMenuAnchor] = useState<HTMLElement | null>(null);
  const [namingTeam, setNamingTeam] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  // The header's "select by team or tag" menu (anchored on its button).
  const [selectMenuAnchor, setSelectMenuAnchor] = useState<HTMLElement | null>(null);
  const menuRow = typeof example?.part === "object" ? example.part.row : null;
  const [ctxMenu, setCtxMenu] = useState<{ at: MenuAt; rowId: number } | null>(() =>
    menuRow == null ? null : { at: { x: 0, y: 0 }, rowId: menuRow },
  );
  /** The row menu's read-only views of ONE champion (the row right-clicked). */
  // Masteries and Skills open the app's one pair of views (`champMenu.tsx`).
  const faces = useChampFaces();
  /** The "Fill empty slots" dialog's inputs (null = closed), FROZEN at open:
   *  the shared dialog treats its targets as fixed for its lifetime, so a
   *  sync landing mid-confirm must not reassign pieces under it. The plan
   *  itself DERIVES from these plus the family toggles below, so a toggle
   *  recomputes it and remounts the dialog for a fresh preview. */
  const [spareOpen, setSpareOpen] = useState<{
    candidates: SpareCandidate[];
    pieces: UiPiece[];
    tags: Tags;
  } | null>(null);
  /** The dialog's two family toggles — reset to both
   *  on per open; at least one always stays on. */
  const [spareFamilies, setSpareFamilies] = useState<SpareFamilies>({
    artifacts: true,
    accessories: true,
  });
  /** One-line outcome when there is no plan to confirm (nothing fits). */
  const [spareNote, setSpareNote] = useState<string | null>(null);
  const [soulNote, setSoulNote] = useState<string | null>(null);
  // What the game's Soul Collection holds ticked (soul type id → how many),
  // read while the Souls view is on and the game connected — a tick made
  // in the game shows here too.
  const [ticked, setTicked] = useState<ReadonlyMap<number, number>>(NO_TICKS);
  const watchTicks = soulsOn && online && !example;
  const readTicks = useCallback(
    () =>
      void api
        .soulsTickedInGame()
        .then((rows) => setTicked(new Map(rows.map((r) => [r.id, r.count]))))
        .catch(() => setTicked(NO_TICKS)),
    [],
  );
  // Which souls of a line the user ticked, by her base type: the game says how
  // many of a grade are, not which.
  const [soulOrders, setSoulOrders] = useState<ReadonlyMap<number, readonly number[]>>(
    () => new Map(),
  );
  const shownTicks = example?.soulTicks ?? (watchTicks ? ticked : NO_TICKS);
  useEffect(() => {
    if (!watchTicks) return;
    readTicks();
    const every = window.setInterval(readTicks, SOUL_TICKS_POLL_MS);
    return () => window.clearInterval(every);
  }, [watchTicks, readTicks]);
  /** Ticks one more copy of a soul in the game's Soul Collection, or
   *  unticks one — a click on a soul, or a souls menu's verb. */
  const tickSoul = (soulId: number, on: boolean) =>
    void api
      .selectSoulInGame(soulId, on)
      .then(() => {
        setSoulNote(t(on ? "souls.picked" : "souls.unpicked"));
        readTicks();
      })
      .catch((e: unknown) => setSoulNote(uiMsgFromError(t, e)));
  /** Selects one copy on the Altar of Souls' Awaken tab. */
  const awakenPick = (heroId: number) =>
    void api
      .selectChampToAwakenInGame(heroId)
      .then(() => setSoulNote(t("souls.awakenPicked")))
      .catch((e: unknown) => setSoulNote(uiMsgFromError(t, e)));
  // Scroll offset, kept with the filter/sort it was measured against — see
  // `viewKey` below, which makes a changed view read 0 without an effect.
  // Retained with its `viewKey`, so coming back to the screen lands where the
  // user left off — and a filter or sort changed while away still reads 0,
  // because the key it was measured against no longer matches.
  const [scroll, setScroll] = useRetainedState<{ key: string; top: number }>(
    variant === "page" ? `${sk}:scroll` : null,
    () => ({ key: "", top: 0 }),
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // A scroll is IN FLIGHT from its first event until `scrollIdleMs` after
  // its last — the window in which never-drawn cells are skeletons
  // (`useRealized`). The timer lives in a ref: it is never read in render.
  const [scrolling, setScrolling] = useState(false);
  const scrollIdleRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (scrollIdleRef.current != null) window.clearTimeout(scrollIdleRef.current);
    },
    [],
  );

  // The page variant fills the window instead of the dialog's fixed
  // viewport (maximizing left dead space) — the
  // virtualization math follows the MEASURED height.
  const [pageViewH, setPageViewH] = useState<number>(T.viewH);
  // Not "state adjusted on a prop change": this MEASURES the real element via
  // a ResizeObserver, which is an external system with no render-time answer.
  // `variant` only decides whether the page host is the one being measured.
  // A phone's list has no box of its own — the page scrolls, and
  // the window of drawn rows follows the page (the effect after `viewKey`).
  const pageScroll = phone && variant === "page";
  useEffect(() => {
    if (variant !== "page" || pageScroll) return;
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setPageViewH(el.clientHeight || T.viewH);
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [variant, pageScroll]);
  const viewH = variant === "page" ? pageViewH : T.viewH;

  // The portrait grid's width, measured via a ref CALLBACK plus a resize
  // observer: inside a MUI Dialog the ref attaches on a SECOND commit
  // (Portal), so a mount effect reads nothing. Owned HERE, not by the grid,
  // because the column count it yields drives the keyboard cursor (Up/Down
  // is one row of cells) and the scroll-into-view maths.
  //
  // Measures the CONTENT box, not `clientWidth`: the observed element carries
  // the grid's own `gap` padding on both sides, so clientWidth overstated the
  // room a cell row actually has by 2×gap. Near a column boundary that made
  // `cols` one too many, and `cols` is what the grid's spacer heights are
  // computed from — see the layout comment in ChampGrid.
  const [gridWidth, setGridWidth] = useState(0);
  // A ref callback that RETURNS its cleanup (React 19): because it does,
  // React detaches by calling that cleanup and never re-invokes this with
  // `null`, so there is no null case to guard.
  const measureGrid = useCallback((el: HTMLDivElement) => {
    const read = () => {
      const box = el.getBoundingClientRect().width;
      const cs = getComputedStyle(el);
      setGridWidth(
        Math.max(0, box - parseFloat(cs.paddingLeft || "0") - parseFloat(cs.paddingRight || "0")),
      );
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /** This view's cell geometry — the table borrows the portrait grid's only
   *  so `cellGeom` has one return shape; nothing reads it when `cellView` is
   *  false. */
  const geo = cellGeom(cellView || "grid");
  /** Cells per grid row; 1 for the table, so the cursor maths is one body. */
  const cols = cellView ? Math.max(1, Math.floor((gridWidth + geo.gap) / (geo.w + geo.gap))) : 1;

  // Keyed on the champion ARRAY, not on `data`: the dump is rebuilt on every
  // store read, so depending on the whole object rebuilt every row (and every
  // memo below) even when the roster itself was byte-identical. `decodeAccount`
  // hands back a stable array when the store's champion family did not move.
  const rows = useMemo(() => rosterRows(data.champions, heroOf), [data.champions, heroOf]);
  // The context menu knows only the row id it was opened on; `onPick` hands
  // back the whole row, so it needs the way back.
  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);

  // Metamorph display: rows in this set show their ALT-form stats (only
  // champions with a captured alt sheet can join). The toolbar switch flips
  // every capable Mythical at once; the row context menu flips one.
  const [altIds, setAltIds] = useState<Set<number>>(() => new Set());
  const altCapable = useMemo(
    () => new Set(data.champions.filter((c) => c.alt?.base != null).map((c) => c.id)),
    [data.champions],
  );
  const allAlt = altCapable.size > 0 && [...altCapable].every((id) => altIds.has(id));

  // Id → record indexes. Both lookups below run once PER CHAMPION, so a
  // linear scan made the whole rebuild quadratic; these keep it linear.
  const champById = useMemo(() => champIndex(data.champions), [data.champions]);
  const pieceById = useMemo(() => pieceIndex(data.pieces), [data.pieces]);

  // The expensive half: stat sheets, sets and the derived combat numbers.
  // Deliberately does NOT depend on `data` as a whole — tagging a champion
  // replaces the account object, and rebuilding every sheet for a tag
  // toggle is what made the flyout feel slow. Tags are joined in
  // separately below, where it is cheap.
  const sheets = useMemo(
    () =>
      rows.map((r) => {
        const champ = champById.get(r.id);
        // BOTH sheets, so the row can change body after the filter has had
        // its say (`filtered`) without this memo being rebuilt: the alt one
        // exists only where a form-aware sync captured it.
        const alt = champ?.alt;
        const altTotals =
          alt?.base != null && alt.totalBonus != null
            ? alt.base.map((b, axis) => b + (alt.totalBonus![axis] ?? 0))
            : null;
        const baseTotals = champ ? currentTotals(champ) : null;
        const isAlt = altIds.has(r.id) && altTotals != null;
        const totals = isAlt ? altTotals : baseTotals;
        // COMPLETED sets only (`wornSetsIndexed`): a set grants nothing until
        // it is complete, so a stray Savage piece must neither show here nor
        // reach the ignore-DEF sum — that column is indexed by completions.
        const sets = champ ? wornSetsIndexed(champ, pieceById) : [];
        return {
          row: r,
          champ,
          totals,
          isAlt,
          sets,
          baseTotals,
          altTotals,
          // Derived combat quantities beside the raw stats:
          // eHP from HP+DEF, ignore-DEF from the champ's own
          // stat plus the worn sets' grants. eHP is read against the ATTACKER
          // the Settings screen names — this table has
          // no Scenario, and assuming a defenceless attacker was itself an
          // assumption, just an unstated one.
          ehpVal: totals ? ehp(totals[HP_AXIS], totals[DEF_AXIS], assumedIgnoreDef) : null,
          igdef: champ ? ignoreDefWith(champ.ignoreDefOther, sets) : null,
          hasGear: champ ? Object.keys(champ.equipped).length > 0 : false,
          equip: champ ? equipState(champ) : null,
          lastUsedMs: data.usage.champions.get(r.id)?.lastMs ?? 0,
          lastUsed: usageBucket(data.usage.champions.get(r.id)?.lastMs ?? 0, nowMs),
        };
      }),
    [rows, champById, pieceById, altIds, assumedIgnoreDef, data.usage, nowMs],
  );

  /** Every roster champion's base sheet — the AURA FILTER needs the whole
   *  collection, not the visible window: a dimension that only knew the
   *  twenty rows on screen would narrow to whatever happened to be scrolled
   *  into view. One offline corpus call, batched and cached for the session
   *  (`loadHeroAuras`), so asking for 1500 types costs one round trip rather
   *  than 1500 — and the aura COLUMN below reads this same map rather than
   *  asking for its scroll band, which the column could afford and the
   *  filter could not. */
  const rosterAuras = useHeroAuras(useMemo(() => rows.map((r) => r.typeId), [rows]));
  /** What every roster champion's skills do — the effect filters, one
   *  cached corpus call like the auras above. */
  const rosterEffects = useHeroEffects(useMemo(() => rows.map((r) => r.typeId), [rows]));

  // Copies of each kind on the account — the Copies filter's count.
  const kindCopies = useMemo(() => {
    if (copiesOfKind) return copiesOfKind;
    const out = new Map<number, number>();
    for (const r of rows) out.set(r.baseId, (out.get(r.baseId) ?? 0) + 1);
    return out;
  }, [copiesOfKind, rows]);
  // The Souls view's verdicts: which souls of each kind are probably extra.
  const extraSouls = useMemo(() => {
    const out = new Map<number, boolean[]>();
    if (!soulsOn || !souls) return out;
    for (const [kind, k] of souls)
      out.set(
        kind,
        spareSouls(
          k.grades,
          k.copies,
          (id) => data.usage.champions.get(id)?.lastMs ?? 0,
          nowMs,
          extraDays,
        ),
      );
    return out;
  }, [soulsOn, souls, data.usage, nowMs, extraDays]);
  /** The cheap half: one map lookup per row, redone when tags change. Only
   *  VISIBLE tags surface — a hidden tag is off every roster surface at
   *  once (marks, filter, menu), so it can't leave a mark the context menu is
   *  no longer able to lift. The tag itself is untouched and returns with
   *  the tag. */
  const enriched = useMemo(
    () =>
      sheets.map((s) => ({
        ...s,
        tags: visibleTagsOf(data.tags, "champions", s.row.id),
        // `has`, not `get`: a type the corpus has no row for is cached as
        // null and is a READ answer ("she has no aura"), while a type still
        // in flight is absent and must stay `undefined` — the filter tells
        // the two apart to decide whether it can be offered at all.
        aura: rosterAuras.has(s.row.typeId) ? (rosterAuras.get(s.row.typeId) ?? null) : undefined,
        // Joined HERE, not in `sheets`: the damage map is one cached fetch
        // for the whole roster, so this is a map lookup per row — exactly
        // like the tags beside it. Putting it in the expensive memo would
        // rebuild every sheet each time the sweep landed.
        damage: rosterDamage?.get(s.row.id),
        effects: rosterEffects.has(s.row.typeId)
          ? effectsOfType(rosterEffects.get(s.row.typeId) ?? null)
          : undefined,
        owned: ownedKinds?.has(s.row.baseId),
        copies: kindCopies.get(s.row.baseId) ?? 0,
        food: foodIds?.has(s.row.id),
        guardian: guardianIds?.has(s.row.id),
        soul: soulsOn ? souls?.get(s.row.baseId) : undefined,
        soulExtra: soulsOn ? extraSouls.get(s.row.baseId)?.some(Boolean) : undefined,
      })),
    // `rosterAuras` is a FRESH Map every render (the hook rebuilds it), so
    // depending on it would rebuild this whole-roster map — and the filter
    // ctx, the per-option counts and the sort that hang off it — on every
    // render, scroll frames included. Keyed on its SIZE, the only thing
    // about it that changes: a type's sheet lands once and is then the same
    // object for the session. Same key `TeamsPage` uses, and for the same
    // reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sheets,
      data.tags,
      rosterDamage,
      rosterAuras.size,
      rosterEffects.size,
      ownedKinds,
      kindCopies,
      foodIds,
      guardianIds,
      soulsOn,
      souls,
      extraSouls,
    ],
  );

  /** Tags that actually mark someone AND are visible — the only ones worth
   *  filtering by. Hiding a tag takes it off this surface too; its
   *  champions keep the tag and come back with it. */
  const usedTags = useMemo(() => usedTagsOf(data.tags, "champions"), [data.tags]);

  /** The named sets the header's select menu offers — every team and
   *  every used tag, each with the members that are ON THIS ROSTER (a
   *  preset may still name a champion since sold, a tag may mark one; those
   *  ids can't be selected, so they don't count). Same order as the Teams
   *  page and the tag filter. */
  const namedSets = useMemo<{
    teams: { heading: string; sets: NamedSet[] }[];
    tags: NamedSet[];
  }>(() => {
    const onRoster = (ids: number[]) => ids.filter((id) => rowById.has(id));
    const teamSet = (id: string): NamedSet[] => {
      const p = data.teams.teams[id];
      if (!p) return [];
      const ids = onRoster(teamMemberIds(p));
      return [{ key: `team:${id}`, label: p.name, color: p.color, ids }];
    };
    // Under their groups, as the Teams page's rail shows them;
    // with no group made, the one heading stays "Teams".
    const groups = groupTeamIds(data.teams);
    const teams = !hasTeamSections(data.teams)
      ? [
          {
            heading: t("champTable.headingTeams"),
            sets: orderedTeamIds(data.teams).flatMap(teamSet),
          },
        ]
      : groups.map((g) => ({
          heading: teamGroupLabel(data.teams, g.id, t),
          sets: g.ids.flatMap(teamSet),
        }));
    const byTag = new Map<number, number[]>();
    for (const [hero, ss] of Object.entries(data.tags.champions)) {
      const id = Number(hero);
      if (!rowById.has(id)) continue;
      for (const s of ss) byTag.set(s, [...(byTag.get(s) ?? []), id]);
    }
    const tags = usedTags.map((s) => ({
      key: `tag:${s.id}`,
      label: s.label,
      color: s.color,
      ids: byTag.get(s.id) ?? [],
    }));
    return { teams, tags };
  }, [data.teams, data.tags, usedTags, rowById, t]);

  /** Tag id -> its label: the game's own ("Build I") once the bridge
   *  answers; "no tag" and an unnamed tag's number are ours. */
  const markerLabel = useMarkerLabel();

  // The shared champion filter catalog over this table's rows. Filter state
  // RETAINS for the app's lifetime under the surface key
  // — the dialog's never bleeds into the Champions screen's.
  const filterCtx = useMemo(
    () =>
      champFilterCtx(
        enriched,
        data.tags,
        usedTags,
        markerLabel,
        t,
        fold,
        forestFilterOf(data.teams),
      ),
    [enriched, data.tags, data.teams, usedTags, markerLabel, t, fold],
  );
  const filter = useFilterSet(
    sk,
    catalogue ? CATALOGUE_DIMS : CHAMP_DIMS,
    CHAMP_SECTIONS,
    filterCtx,
    enriched,
  );
  // The saved filters for this vocabulary — the bar hangs them off the
  // Filter button's right-click.
  const saved = useSavedFilters(CHAMP_CATALOG, filter);
  const { predicate: filterPredicate, set: setDim, get: getDim, clearAll } = filter;
  // What the multi-item cells light and their sorts read (see `RowFocus`).
  // Keyed on the filter's serialized state, not the set object (a fresh one
  // per render), so the memoized rows re-render when the filter moves and
  // not on every scroll frame.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `filter.key` is the whole of it
  const focus = useMemo(() => rowFocusOf(filter), [filter.key]);

  // The config arrives after the first render, so Settings SEED what the
  // list opens with — the VIEW and the places shown TOGETHER, once per
  // app life, never again: a view or filter set here (or in a past mount)
  // must not be undone by a later save, and clearing the place chip (or
  // "clear all", or the panel's reset) still reaches "everything"
  // (the old defaults-override made every clear land back
  // ON the configured places). ONE effect on purpose: the two seeds share
  // the first-touch guard, and it is the places write below that creates the
  // session state stopping BOTH from re-running on a later mount.
  const adoptedRef = useRef(false);
  useEffect(() => {
    if (example || adoptedRef.current || !defaults || hasSessionState(`${sk}:filters`)) return;
    adoptedRef.current = true;
    setView(viewFromConfig(surface, defaults));
    setDim(champLocations, new Set(locationsFromConfig(defaults)));
  }, [defaults, sk, surface, setView, setDim, example]);

  // Hiding (or deleting) a tag also DROPS it from the active filter — the
  // one prune every tag-filtered surface shares (see `usePruneTagFilter`).
  usePruneTagFilter(champTagsDim, usedTags, getDim, setDim, enriched);
  usePruneTagFilter(champGearTags, filterCtx.usedGearTags, getDim, setDim, enriched);

  const scopeIds = useMemo(() => {
    const on = offered.find((sc) => sc.key === scopedKey);
    return on ? new Set(on.ids) : null;
  }, [offered, scopedKey]);
  // The role and affinity filters can PICK a Mythical's body: found through
  // her second form's role, she is shown in that form.
  const roleFilter = getDim(champRole);
  const affinityFilter = getDim(champAffinity);
  // The name column sorts copies by number: it is sorted again when one moves.
  const copyMarks = useCopyMarks();
  const filtered = useMemo(() => {
    const list = enriched
      .filter(
        (e) =>
          (scopeIds == null || scopeIds.has(e.row.id)) &&
          (!soulsOn || souls?.has(e.row.baseId) === true) &&
          filterPredicate(e) &&
          (soulsOn || only.visible(e.row.id)),
      )
      .map((e) => {
        const wantAlt =
          formPickedBy(roleFilter, affinityFilter, e.row, altFormOf(e)) ?? altIds.has(e.row.id);
        if (wantAlt === e.isAlt) return e;
        // Change body. The identity (role, affinity) follows the corpus; the
        // STATS follow only where the alt sheet was captured — a sync that
        // never saw her second form leaves the numbers blank rather than
        // showing her first form's under her second form's name.
        const totals = wantAlt ? e.altTotals : e.baseTotals;
        return {
          ...e,
          isAlt: wantAlt,
          totals,
          ehpVal: totals ? ehp(totals[HP_AXIS], totals[DEF_AXIS], assumedIgnoreDef) : null,
        };
      });
    if (sortKey === "roster") {
      return [...list].sort((a, b) => inGameOrder(a.row, b.row));
    }
    const dir = sortAsc ? 1 : -1;
    // A column's value: a number, a word, or a SEQUENCE compared item by
    // item (a two-set champion sorts by her first set, then her second; an
    // aura by its first clause's stat, strength and scope, then the next).
    // `null` is "nothing here" and sorts LAST in both directions — an absent
    // number is not a zero, and a champion with no relic is not "the least
    // relic". Under a filter on that column only the lit items count.
    type Key = number | string;
    const value = (e: (typeof list)[number]): Key | Key[] | null => {
      const { row, champ } = e;
      switch (sortKey) {
        case "name":
          // Copies by number, one without a number after them.
          return [row.name ?? "", copyMarks(row)?.n ?? Number.MAX_SAFE_INTEGER];
        case "level":
          return row.level;
        case "ehp":
          return e.ehpVal;
        case "igdef":
          return e.igdef;
        case "damage":
          return e.damage?.damage ?? null;
        case "lastUsed":
          return e.lastUsedMs > 0 ? e.lastUsedMs : null;
        case "role": {
          const rank = roleRank(shownForm(e).role);
          return rank < 0 ? null : rank;
        }
        case "gear": {
          // By NAME (what a reader sweeps for), the fuller set first.
          const lit = e.sets.filter(([s]) => focusHasSet(focus, s));
          return lit.length === 0 ? null : lit.flatMap(([s, n]) => [setName(s, t), -n]);
        }
        case "relic": {
          const relic = champ?.relic ? relicInfo(champ.relic.typeId) : undefined;
          return relic ? [relic.name, -(champ?.relic?.level ?? 0)] : null;
        }
        case "blessing": {
          const blessing = blessingInfo(row.blessingId);
          return blessing ? [blessing.name, -row.blessingGrade] : null;
        }
        case "mastery": {
          const caps = capstoneMasteriesOf(champ?.masteryIds ?? []);
          return caps.length === 0 ? null : caps.map((m) => m.name ?? "");
        }
        case "aura": {
          // Clause by clause: the stat it lifts, the strongest of that stat
          // first, then where it counts (anywhere before a place).
          const lit = auraClausesOf(e.aura).filter((c) => focusHasClause(focus, c));
          return lit.length === 0
            ? null
            : lit.flatMap((c) => [c.axis, -c.amount, Math.min(...scopesOf(c).map(scopeRank))]);
        }
        case "tags": {
          const lit = e.tags.filter((s) => focusHasTag(focus, s.id));
          return lit.length === 0 ? null : lit.map((s) => s.label);
        }
        case "soulGrade":
          return e.soul ? e.soul.grades : null;
        case "copies":
          return e.copies ?? null;
        default: {
          const axis = Number(sortKey.slice(4));
          return e.totals?.[axis] ?? null;
        }
      }
    };
    const cmp = (a: Key, b: Key) =>
      typeof a === "string" || typeof b === "string" ? String(a).localeCompare(String(b)) : a - b;
    const cmpSeq = (a: Key[], b: Key[]) => {
      const n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) {
        const c = cmp(a[i], b[i]);
        if (c !== 0) return c;
      }
      return a.length - b.length;
    };
    return [...list].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      if (va == null || vb == null) return (va == null ? 1 : 0) - (vb == null ? 1 : 0);
      return dir * cmpSeq([va].flat(), [vb].flat());
    });
  }, [
    enriched,
    inGameOrder,
    filterPredicate,
    scopeIds,
    sortKey,
    sortAsc,
    focus,
    t,
    roleFilter,
    affinityFilter,
    altIds,
    assumedIgnoreDef,
    only,
    soulsOn,
    souls,
    copyMarks,
  ]);
  // `clearIfEmpty`: judged once, after Settings seeded the places shown.
  const emptyJudgedRef = useRef(false);
  useEffect(() => {
    if (!clearIfEmpty || emptyJudgedRef.current || !defaults || !enriched.length) return;
    emptyJudgedRef.current = true;
    if (filtered.length === 0) clearAll();
  }, [clearIfEmpty, defaults, enriched.length, filtered.length, clearAll]);
  // Rows as drag sources — bound to the selection so dragging a ticked row
  // carries every ticked row (see `rowDrag`). The selection is memoized
  // because the grid's memoized cells take it as a prop: it changes when
  // the ticks change, and not on the scroll events between.
  const dragOn = rowDrag != null;
  const dragRows = useMemo(
    () => (dragOn ? filtered.filter((r) => checked.has(r.row.id)).map((r) => r.row) : undefined),
    [dragOn, filtered, checked],
  );
  /** THE WHOLE TICK SET as rows — the shown ones in the list's own order,
   *  then the ticks the filter is hiding. What `selectionFooter` gets, so a
   *  host that COMMITS from this list sends exactly what the Apply button
   *  sends (`[...checked]`). Reading the shown rows alone is what let a
   *  search query silently drop ticked champions on the way out.
   *
   *  A tick whose row the account no longer has is skipped: there is nothing
   *  to hand over, and `rowById` is the only thing that can say so. */
  const checkedRows = useMemo(() => {
    const shown = filtered.filter((r) => checked.has(r.row.id)).map((r) => r.row);
    const seen = new Set(shown.map((r) => r.id));
    const hidden = [...checked]
      .filter((id) => !seen.has(id))
      .map((id) => rowById.get(id))
      .filter((r) => r != null);
    return [...shown, ...hidden];
  }, [filtered, checked, rowById]);

  // The grid's cells, memoized: this is passed to a component that re-renders
  // on EVERY scroll event, and rebuilding a 1500-entry array per frame is what
  // makes the portrait view stutter.
  const gridCells = useMemo(
    () => filtered.map((e) => ({ row: e.row, champ: e.champ })),
    [filtered],
  );

  // A new filter/sort can leave the window past the end — the offset derives
  // back to 0 through this key, and the effect below moves the real element.
  const viewKey = JSON.stringify([filter.key, sortKey, sortAsc, soulsOn]);
  const scrollTop = scroll.key === viewKey ? scroll.top : 0;

  // Virtualization window (see the TableBody comment).
  const [startIndex, endIndex] = windowRange(scrollTop, viewH, T.row, filtered.length, OVERSCAN);
  const visible = filtered.slice(startIndex, endIndex);
  const tailHeight = (filtered.length - endIndex) * T.row;
  // The Souls view's own window: its lines are taller than a table row.
  const soulLine = CONTROLS.souls.line;
  const [soulStart, soulEnd] = windowRange(scrollTop, viewH, soulLine, filtered.length, OVERSCAN);
  // The table's own realized set — the cheap version of the grid's skeleton
  // rule: a never-drawn row mid-scroll is one sketched line.
  const realizedRows = useRealized(
    visible.map((v) => v.row.id),
    scrolling,
  );

  // The DOM follows the STATE at two moments only: a new view (to 0) and a
  // fresh element (a remount, to the retained offset the first render already
  // laid its window out for; the old top-of-list
  // reset ran on mount and threw the offset away). Never on `scrollTop`
  // itself: mid-scroll the DOM leads and the state follows through `onScroll`,
  // and writing a lagging state back onto a fast wheel would jerk the view
  // backwards. A layout effect, so the pixels move before the frame paints.
  // A window widened or narrowed is a fresh start too: another box scrolls.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollTop !== scrollTop) el.scrollTop = scrollTop;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scrollTop` deliberately left out, see above
  }, [viewKey, pageScroll]);

  // The page's scroll drives the window: how far the list's top has gone
  // above the page's viewport, and that viewport's height.
  useEffect(() => {
    const el = scrollRef.current;
    const host = pageScroll && el ? scrollParent(el) : null;
    if (!el || !host) return;
    const read = () => {
      const top = Math.max(0, host.getBoundingClientRect().top - el.getBoundingClientRect().top);
      setScroll({ key: viewKey, top });
      setPageViewH(host.clientHeight);
      // The table's head stays at the page's top while its rows go under
      // it: the pane scrolls only sideways, so `sticky` has no height to
      // stick in — the head is moved down by what has scrolled away.
      const head = el.querySelector<HTMLElement>("thead");
      const table = head?.parentElement;
      if (head && table) {
        const by = Math.min(
          Math.max(0, host.getBoundingClientRect().top - table.getBoundingClientRect().top),
          table.offsetHeight - head.offsetHeight,
        );
        head.style.transform = by > 0 ? `translateY(${by}px)` : "";
      }
    };
    read();
    host.addEventListener("scroll", read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(host);
    return () => {
      host.removeEventListener("scroll", read);
      ro.disconnect();
      // Back in a box of its own the head is `sticky` again.
      el.querySelector<HTMLElement>("thead")?.style.removeProperty("transform");
    };
  }, [pageScroll, viewKey, setScroll]);

  const sortBy = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(sortsAscFirst(key));
    }
  };

  /** Every order the table knows, named as its column header names it. */
  const allSorts: { key: SortKey; label: string }[] = [
    { key: "roster", label: t("champTable.inGameOrder") },
    { key: "name", label: t("champTable.colChampion") },
    { key: "role", label: t("champTable.colRole") },
    { key: "level", label: t("champTable.colLevel") },
    ...inStatOrder(STAT_LABELS).map(([axis, label]) => ({ key: `stat${axis}` as SortKey, label })),
    { key: "ehp", label: t("champTable.colEhp") },
    { key: "igdef", label: t("champTable.colIgnoreDef") },
    { key: "damage", label: t("champTable.colDamage") },
    { key: "gear", label: t("champTable.colGear") },
    { key: "relic", label: t("champTable.colRelic") },
    { key: "blessing", label: t("champTable.colBlessing") },
    { key: "mastery", label: t("champTable.colMastery") },
    { key: "tags", label: t("champTable.colTags") },
    { key: "lastUsed", label: t("usage.lastUsed") },
  ];
  // Two orders only the Souls view's lines answer.
  const soulSorts: { key: SortKey; label: string }[] = soulsOn
    ? [
        { key: "soulGrade", label: t("filter.soulGrade") },
        { key: "copies", label: t("filter.copies") },
      ]
    : [];
  const sortOptions = [
    ...(catalogue ? allSorts.filter((o) => !COPY_SORTS.has(o.key)) : allSorts),
    ...soulSorts,
  ];

  // The shown rows' ids in view order — the range, all, invert and cursor
  // gestures all speak in terms of these.
  const shownIds = useMemo(() => filtered.map((f) => f.row.id), [filtered]);
  const indexById = useMemo(() => new Map(shownIds.map((id, i) => [id, i])), [shownIds]);
  /** True when "select all" has nothing left to do: every shown champion is
   *  already selected — or the filter shows none at all, which is not "all
   *  selected" but leaves the verb just as inert, so it must not offer
   *  itself as live. */
  const allShown = useMemo(() => shownIds.every((id) => checked.has(id)), [shownIds, checked]);

  /** Shift-range (`rangeIds`). False when either end is not shown, so the
   *  caller falls back to a plain gesture. */
  const selectRange = (id: number): boolean => {
    const range = rangeIds(shownIds, indexById, anchorRowRef.current, id);
    if (range) setChecked(range);
    return range != null;
  };
  const toggleIds = (ids: Iterable<number>) => setChecked((prev) => flipIds(prev, ids));
  /** Toggles one row in or out of the selection. */
  const toggleOne = (id: number) => toggleIds([id]);

  /** The one selection gesture behind a click AND a keyboard act on a row:
   *  Shift = range from the anchor; Ctrl = toggle; plain = "this one" in
   *  PICK mode, toggle in SELECT mode. In SELECT mode the job is BUILDING A
   *  SET, so a plain gesture adds and removes (there
   *  was "no way to pick and confirm multiple champs" — there was, but only
   *  via Ctrl, which nothing said and nobody would guess for a list of
   *  exclusions). In PICK mode a plain gesture still means "this one",
   *  which is what picking is. */
  const actOnRow = (id: number, mods: { shift: boolean; ctrl: boolean }) => {
    setCursor(id);
    // The host hears about the row BEFORE the shift-range early return, and
    // whichever way the tick went: this reports where the user is LOOKING,
    // which a range gesture answers as much as a single one (its end is the
    // row under the pointer). Membership is `checked`'s business.
    const row = rowById.get(id);
    if (row) onActOnRow?.(row);
    if (mods.shift && selectRange(id)) return;
    if (mods.ctrl || mode === "select") toggleOne(id);
    else setChecked(new Set([id]));
    anchorRowRef.current = id;
  };

  /** Click selection following the platform conventions. */
  const selectRow = (id: number, e: React.MouseEvent) =>
    actOnRow(id, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });

  /** The header menu's gesture: ticking a preset or tag ADDS its members
   *  to the selection, unticking takes them out — sets combine, and the
   *  filter is not consulted (a set is its members, shown or not; the item's
   *  hint says how many the current filter hides). */
  const selectNamedSet = (ids: number[], add: boolean) =>
    setChecked((prev) => withIds(prev, ids, add));
  // The three whole-list verbs (header buttons, the menu, and the keys
  // Ctrl+A / Ctrl+I / Esc): "all" and "invert" work over the champions the
  // filter SHOWS — a selection the filter hides is left as it is.
  // On the Souls view they work on the souls the shown lines hold, ticked
  // in the game's Soul Collection — the champions' selection stays as left.
  const shownSouls = useMemo(
    () =>
      soulsOn && souls
        ? filtered.flatMap((f) => {
            const kind = souls.get(f.row.baseId);
            return (kind?.ids ?? []).map((s) => ({
              id: s.id,
              held: kind?.grades.filter((g) => g === s.grade).length ?? 0,
              ticked: shownTicks.get(s.id) ?? 0,
            }));
          })
        : [],
    [soulsOn, souls, filtered, shownTicks],
  );
  const setSoulTicks = (count: (s: (typeof shownSouls)[number]) => number) =>
    void api
      .setSoulsTickedInGame(shownSouls.map((s) => ({ id: s.id, count: count(s) })))
      .then(() => {
        setSoulNote(t("souls.ticksSet"));
        readTicks();
      })
      .catch((e: unknown) => setSoulNote(uiMsgFromError(t, e)));
  const selectAllShown = () =>
    soulsOn ? setSoulTicks((s) => s.held) : selectNamedSet(shownIds, true);
  const invertShown = () =>
    soulsOn ? setSoulTicks((s) => s.held - s.ticked) : toggleIds(shownIds);
  const clearSelection = () => (soulsOn ? setSoulTicks(() => 0) : setChecked(new Set()));
  /** The champion the dialog's Select button would commit: the selection when
   *  it names exactly one row (pick mode's plain click leaves it that way).
   *  Null while nothing — or a range — is selected, which is what disables
   *  the button. */
  const pickedOne = useMemo(() => {
    if (checked.size !== 1) return null;
    const [id] = [...checked];
    return rowById.get(id) ?? null;
  }, [checked, rowById]);
  /** The verbs in the one shape `SelectionActions` and `selectionMenuItems`
   *  both read — so a header button and its twin menu row cannot go inert on
   *  different conditions, here or on the gear grid. */
  const soulsHeld = shownSouls.reduce((n, s) => n + s.held, 0);
  const soulsTicked = shownSouls.reduce((n, s) => n + Math.min(s.ticked, s.held), 0);
  const verbs: SelectionVerbs = soulsOn
    ? {
        shown: soulsHeld,
        selected: soulsTicked,
        allSelected: soulsTicked >= soulsHeld,
        selectAll: selectAllShown,
        invert: invertShown,
        clear: clearSelection,
        openSelectMenu: setSelectMenuAnchor,
        single: online ? undefined : t("souls.pickInGameOffline"),
      }
    : {
        shown: shownIds.length,
        selected: checked.size,
        allSelected: allShown,
        selectAll: selectAllShown,
        invert: invertShown,
        clear: clearSelection,
        openSelectMenu: setSelectMenuAnchor,
      };

  const openContextAt = (id: number, at: MenuAt) => {
    // A menu opened outside the selection re-targets it (standard behavior).
    if (!checked.has(id)) {
      setChecked(new Set([id]));
      anchorRowRef.current = id;
    }
    setCursor(id);
    // A page that shows the row beside the table follows a menu too. A picker
    // does not: the page behind it stays on its champion.
    const row = rowById.get(id);
    if (row && surface !== "picker") onActOnRow?.(row);
    setCtxMenu({ at, rowId: id });
  };
  /** THE picker the rows commit through. It binds the ticks AS THEY STAND,
   *  so a double click carries the same answer the Apply button would — in
   *  select mode the two gestures mean one thing ("these champions, and this
   *  one is the point of it"), and reading them off different state is how
   *  they came to disagree. In pick mode a plain
   *  click REPLACES the ticks, so they are not a membership anyone built and
   *  the host is told nothing — except on the ROSTER (`onlyPickedRow`),
   *  which reads a real selection as a team.
   *
   *  The WHOLE tick set, exactly as the Apply button sends it — not the
   *  shown rows filtered by it. A tick survives the filter that hides its
   *  champion (`selectAllShown` is careful about the same thing), and a
   *  double click must not quietly drop the members a search narrowed away.
   *
   *  Minted fresh every render and only THEN pinned: `useStableCallback`
   *  refreshes its ref in a layout effect, so the pinned handler always runs
   *  this render's closure and reads this render's ticks. Pinning `onPick`
   *  itself and reading `checked` from an outer closure is what would hand
   *  over a stale set. */
  // In SELECT mode the ticks ARE the answer, whatever they hold — including
  // empty, which is the user having just unticked everyone; reading the
  // committed membership instead of them is the bug.
  //
  // In PICK mode a plain click REPLACES them, so they are not a membership
  // anyone built and the host is told nothing: it answers from what it
  // already knows (the subject dialog adds the picked champion to the plan
  // on screen). The ROSTER is the exception (`onlyPickedRow`): it reads a real selection as a team, so it does want them —
  // but only when the picked row is IN that selection. A right-click on an
  // unticked champion while others are ticked is about the one under the
  // pointer, and sending the others would build a team nobody asked for.
  const pickWithChecked = (champ: RosterChamp) =>
    onPick(
      champ,
      mode === "select"
        ? [...checked]
        : onlyPickedRow && checked.has(champ.id)
          ? [...checked]
          : undefined,
    );
  // The table rows' pinned handlers — the same treatment the grid's cells
  // get, for the same scroll-event reason (see `ChampGrid`).
  const selectPinned = useStableCallback(
    phone && variant === "page"
      ? (id: number, e: React.MouseEvent) =>
          e.ctrlKey || e.shiftKey || e.metaKey ? selectRow(id, e) : setPhoneCard(id)
      : selectRow,
  );
  const pickPinned = useStableCallback(pickWithChecked);
  const contextPinned = useStableCallback(openContextAt);

  /** Scrolls the row at `index` into the viewport (no-op when it already
   *  is). Row geometry is arithmetic, not DOM — the row may not be mounted
   *  yet; the scroll event that follows mounts it. The table's sticky
   *  header covers the top of the pane, so a row counts as visible only
   *  below it. */
  const ensureVisible = (index: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const headH = cellView ? 0 : (el.querySelector("thead")?.getBoundingClientRect().height ?? 0);
    const rowStart = cellView
      ? geo.gap + Math.floor(index / cols) * geo.pitch
      : headH + index * T.row;
    const rowEnd = rowStart + (cellView ? geo.pitch : T.row);
    if (rowStart - headH < el.scrollTop) el.scrollTop = rowStart - headH;
    else if (rowEnd > el.scrollTop + el.clientHeight) el.scrollTop = rowEnd - el.clientHeight;
  };

  // The jump's champion, once: ticked and under the cursor as the table
  // first renders (state adjusted during render, not in an effect), then
  // scrolled to after the layout effect above has put the retained offset
  // back, so this scroll is the last word.
  const [focusTaken, setFocusTaken] = useState(false);
  if (!focusTaken && focusId != null) {
    setFocusTaken(true);
    setCursor(focusId);
    setChecked(new Set([focusId]));
  }
  useEffect(() => {
    if (focusId == null) return;
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-live-state-to-parent, react-you-might-not-need-an-effect/no-pass-data-to-parent -- scrolls this table, nothing goes up
    const index = filtered.findIndex((e) => e.row.id === focusId);
    if (index >= 0) ensureVisible(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount: a later filter must not drag the view back to her
  }, []);

  /**
   * The desktop list keys, on the SCROLLER (rows unmount as they scroll, so
   * focus lives on the pane and the cursor row wears the ring):
   *   ↑ ↓ (grid: ← → too), Home, End, PageUp, PageDown  move the cursor —
   *     plain also selects that row in PICK mode (a list box) and only
   *     browses in SELECT mode (Space then toggles); Ctrl+arrow moves the
   *     cursor without touching the selection; Shift+arrow extends the range
   *     from the anchor.
   *   Space acts on the cursor row like a click; Ctrl+Space toggles it.
   *   Enter picks the cursor row (pick mode — the double-click).
   *   Ctrl+A all shown · Ctrl+I invert · Esc clears (and, with nothing
   *     selected, is left to the dialog to close on).
   *   Menu key / Shift+F10 open the row's context menu.
   */
  const onPaneKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Controls inside the pane (the sort labels) keep their own keys.
    if ((e.target as HTMLElement).closest("button, [role=button], input, textarea, a")) return;
    const n = shownIds.length;
    const ctrl = e.ctrlKey || e.metaKey;
    const at = cursor != null ? (indexById.get(cursor) ?? -1) : -1;
    const pageRows = Math.max(1, Math.floor(viewH / (cellView ? geo.pitch : T.row)));
    // Cursor moves: `to` is clamped; a list without a cursor starts at the
    // end the key points to.
    const moveTo = (to: number) => {
      if (n === 0) return;
      const index = Math.max(0, Math.min(n - 1, to));
      const id = shownIds[index];
      ensureVisible(index);
      if (e.shiftKey) {
        // A range needs an anchor: the cursor it leaves is the natural one.
        if (anchorRowRef.current == null && cursor != null) anchorRowRef.current = cursor;
        setCursor(id);
        selectRange(id);
      } else if (ctrl || mode === "select") {
        setCursor(id);
      } else {
        actOnRow(id, { shift: false, ctrl: false });
      }
    };
    const step = (d: number) => moveTo(at >= 0 ? at + d : d > 0 ? 0 : n - 1);
    switch (e.key) {
      case "ArrowDown":
        step(cols);
        break;
      case "ArrowUp":
        step(-cols);
        break;
      case "ArrowRight":
        if (!cellView) return;
        step(1);
        break;
      case "ArrowLeft":
        if (!cellView) return;
        step(-1);
        break;
      case "PageDown":
        step(pageRows * cols);
        break;
      case "PageUp":
        step(-pageRows * cols);
        break;
      case "Home":
        moveTo(0);
        break;
      case "End":
        moveTo(n - 1);
        break;
      case " ":
        if (cursor == null) return;
        actOnRow(cursor, { shift: e.shiftKey, ctrl });
        break;
      case "Enter": {
        const row = cursor != null ? rowById.get(cursor) : undefined;
        if (mode !== "pick" || !row) return;
        pickWithChecked(row);
        break;
      }
      case "a":
      case "A":
        if (!ctrl) return;
        selectAllShown();
        break;
      case "i":
      case "I":
        if (!ctrl) return;
        invertShown();
        break;
      case "Escape":
        if (verbs.selected === 0) return;
        clearSelection();
        // Two-step Escape in a dialog: the first clears, the next closes.
        e.stopPropagation();
        break;
      case "ContextMenu":
      case "F10": {
        if (e.key === "F10" && !e.shiftKey) return;
        const at = cursorMenuAt(scrollRef.current);
        if (cursor == null || !at) return;
        openContextAt(cursor, at);
        break;
      }
      default:
        return;
    }
    e.preventDefault();
  };

  /** Presses (or lifts) one tag on every selected champion. */
  const bulkTag = (tag: number, add: boolean) =>
    onSaveTags(withTag(data.tags, "champions", checked, tag, add));

  /** Puts the selection's optimizer setup back to the factory defaults — every
   *  panel at once.
   *
   *  ASKS FIRST: it throws away work that took a while to dial in, across
   *  however many champions are ticked, and nothing on screen would show what
   *  was lost. That is the house rule for a big removal, and this is one even
   *  though nothing is deleted from a list. */
  const clearSettings = async () => {
    if (!onClearSettings || checked.size === 0) return;
    setCtxMenu(null);
    if (
      !(await confirm({
        title: t("champTable.clearSettingsTitle", { count: checked.size }),
        detail: t("champTable.clearSettingsDetail"),
        action: t("champTable.clearSettingsAction"),
      }))
    )
      return;
    onClearSettings([...checked]);
  };

  /** Lifts every tag off the selection.
   *
   *  ASKS FIRST: tags are hand-placed, a veto set in Settings hangs off
   *  them, and taking them off however many champions are ticked leaves
   *  nothing on screen saying what was lifted. Same house rule as
   *  `clearSettings` above. */
  const clearTags = () => {
    setCtxMenu(null);
    void clearTagsOf("champions", [...checked]);
  };

  /** Snapshots the selection's worn gear into a preset — an existing one
   *  (adds the missing champions AND re-freezes the ones already there:
   *  saving always means "what they wear right now"), or a new one under
   *  `name`. */
  const saveSelectionToTeam = (presetId: string | null, name?: string, group?: string | null) => {
    if (!onSaveTeams || checked.size === 0) return;
    const current = data.teams;
    const id = presetId ?? crypto.randomUUID();
    const existing = presetId ? current.teams[presetId] : undefined;
    // Through the ONE membership write, so a champion saved into a team
    // here joins its optimizer plan too; the checked ones are re-frozen.
    const preset = addTeamMembers(
      existing ?? newTeam(name ?? t("champTable.defaultTeamName"), current, { group }),
      [...checked],
      champById,
    );
    onSaveTeams({
      ...current,
      order: existing ? current.order : [...current.order, id],
      teams: { ...current.teams, [id]: preset },
    });
    setTeamMenuAnchor(null);
    setCtxMenu(null);
    setSavedNote(
      t("champTable.addedToTeam", {
        count: checked.size,
        team: markName(preset.name),
      }),
    );
  };

  /** The ticked champions in screen order, then the ones the filter hides —
   *  the order a verb over the selection works through them. */
  const checkedInOrder = (): number[] => {
    const shownSet = new Set(shownIds);
    return [
      ...shownIds.filter((id) => checked.has(id)),
      ...rows.map((r) => r.id).filter((id) => checked.has(id) && !shownSet.has(id)),
    ];
  };

  /** Plans "Fill empty slots with spare gear" over the selection and hands
   *  the result to the shared equip dialog for the explicit confirm. It
   *  walks `checkedInOrder` — the selection acts whole, like the tag verbs. */
  const startEquipSpares = () => {
    setCtxMenu(null);
    const candidates = checkedInOrder().flatMap((id) => {
      const champ = champById.get(id);
      return champ ? [{ champ, faction: rowById.get(id)?.faction ?? null }] : [];
    });
    // Every open starts with both families on — the toggles are a per-run
    // narrowing, not a remembered preference.
    const plan = planSpareEquip(candidates, data.pieces, data.tags);
    if (plan.assigned.size === 0) {
      setSpareNote(
        t(
          plan.reserve.length > 0 && plan.reserve.length === candidates.length
            ? "champTable.nothingReserve"
            : "champTable.nothingSpare",
        ),
      );
      return;
    }
    setSpareFamilies({ artifacts: true, accessories: true });
    setSpareOpen({ candidates, pieces: data.pieces, tags: data.tags });
  };

  /** Toggles one family; the other must stay on (an all-off fill is nothing). */
  const toggleSpareFamily = (k: keyof SpareFamilies) =>
    setSpareFamilies((f) => {
      const next = { ...f, [k]: !f[k] };
      return next.artifacts || next.accessories ? next : f;
    });

  /** Derived from the FROZEN open-time inputs: the planner is pure and cheap
   *  next to the preview it feeds, and deriving keeps the toggles honest —
   *  no plan state to sync, and no live store refresh reassigning pieces
   *  under the open dialog. */
  const sparesPlan = useMemo(
    () =>
      spareOpen
        ? planSpareEquip(spareOpen.candidates, spareOpen.pieces, spareOpen.tags, spareFamilies)
        : null,
    [spareOpen, spareFamilies],
  );
  const spareTargets: EquipTarget[] = useMemo(
    () =>
      spareOpen && sparesPlan
        ? spareOpen.candidates
            .filter((c) => sparesPlan.assigned.has(c.champ.id))
            .map((c) => ({
              heroId: c.champ.id,
              pieceIds: sparesPlan.assigned.get(c.champ.id) ?? [],
            }))
        : [],
    [spareOpen, sparesPlan],
  );

  /** Naming-dialog default: the first selected champion's name (+N for the
   *  rest) — a preset usually IS that team. */
  const defaultPresetName = () => {
    const first = data.champions.find((c) => checked.has(c.id));
    const name = first ? champDisplayName(first, heroOf, t) : t("champTable.defaultTeamName");
    return checked.size > 1
      ? // name-mark-allow: the default name is typed into the name field as plain text
        t("champTable.defaultTeamPlus", { name, rest: checked.size - 1 })
      : name;
  };

  /** Tag menu items shared by the toolbar menu and the context menu — the
   *  one tagMenuItems body, with this table's bulk-selection semantics. */
  const foodMarks = useFoodMarks();
  const heroLock = useHeroLock();
  const copyNumberRow = useCopyNumberRow();
  const nameOfRow = (id: number) => {
    const row = rowById.get(id);
    return row?.name ? nameWithCopy(row.name, row) : undefined;
  };
  const tagItems = tagMenuItems({
    tags: data.tags,
    isTagged: (g) => allTagged(data.tags, "champions", [...checked], g),
    onToggle: (g, add) => bulkTag(g, add),
  });

  /** The pool-exclusion toggle's state and action, on the SELECTION — the
   *  same bulk rule the tag items use: it reads as "excluded" only when
   *  every selected champion is, so a mixed selection offers to exclude the
   *  rest rather than silently un-excluding some.
   *
   *  The optimized champion herself is never excluded: her own gear is always
   *  in her pool, so offering it would store a choice with no effect. WHO
   *  she is comes from `poolOwner` — the host says it, because a list that
   *  marks no row cannot infer it. */
  const poolExclusion = (() => {
    if (excludedFromPool == null || onSetExcludedFromPool == null) return null;
    const ids = [...checked].filter((id) => id !== poolOwner);
    if (ids.length === 0) return null;
    const current = new Set(excludedFromPool);
    const allExcluded = ids.every((id) => current.has(id));
    return {
      allExcluded,
      toggle: () => {
        const next = new Set(current);
        for (const id of ids) {
          if (allExcluded) next.delete(id);
          else next.add(id);
        }
        onSetExcludedFromPool([...next].filter((id) => id !== poolOwner));
      },
    };
  })();

  // Every gesture as its own row (never a `·`-joined sentence — the whole
  // point of GestureLegend), with the stats caveat as the dimmed footnote.
  const helpTip = (
    <>
      <GestureLegend
        standalone
        gestures={[
          [
            t("gesture.click"),
            t(mode === "select" ? "champTable.clickAddsOrRemovesMid" : "gesture.clickSelectsOne"),
          ],
          [t("gesture.ctrlShift"), t("gesture.ctrlShiftExtends")],
          ...(mode === "pick"
            ? ([[t("gesture.doubleClick"), t("gesture.doubleClickOptimizes")]] as [
                ReactNode,
                ReactNode,
              ][])
            : []),
          [t("gesture.rightClick"), t("champTable.rightClickRowMenuMid")],
          [t("gesture.arrows"), t("gesture.arrowsMoveCursor")],
          [
            t("gesture.space"),
            t(mode === "select" ? "champTable.spaceTogglesRowMid" : "gesture.spaceSelectsRow"),
          ],
          ...(mode === "pick"
            ? ([[t("champTable.enter"), t("champTable.enterOptimizesMid")]] as [
                ReactNode,
                ReactNode,
              ][])
            : []),
          [t("gesture.selectionKeys"), t("gesture.selectionKeysDo")],
        ]}
      />
      <TipContent
        note={
          mode === "pick"
            ? undefined
            : t("champTable.applyTakesSelection", {
                apply: applyVerb,
              })
        }
      />
    </>
  );
  // The header's right edge: the live selection count, the selection verbs
  // (all / invert / clear as one-click buttons, and the menu that repeats
  // them beside "by team or tag") and the grid/table switch. Committing
  // lives in the dialog FOOTER (the stage picker's
  // shape): a dialog's verbs sit bottom-right beside Cancel, never up in the
  // toolbar. Tagging is the row context menu's job — no Tags button up
  // here either.
  // The grid/table/card switch. Folded (`phone`) it comes
  // before the ⋯, which ends the row (`docs/ui-rules.md`).
  const viewSwitch = (
    <>
      {/* Grid = portraits only, for finding a champion by face; table = the
          same rows with their stat columns; card = the full champion, gear
          and stats laid out. Filtering, selection and sorting are shared, so
          switching never loses state. */}
      {/* Champions not owned have only faces: no table, no cards. */}
      {!statless &&
        (phone ? (
          // Narrow, the three views fold into one button showing
          // the current one — the search keeps its line's room.
          <IconPopover
            label={t("champTable.viewPick")}
            icon={(() => {
              const Icon = VIEW_ICON[view];
              return <Icon fontSize="small" />;
            })()}
          >
            <ChampViewButtons
              view={view}
              onChange={setView}
              dimmedWhy={soulsOn ? t("souls.viewsDimmed", { souls: t("souls.tile") }) : undefined}
            />
          </IconPopover>
        ) : (
          <ChampViewButtons
            view={view}
            onChange={setView}
            dimmedWhy={soulsOn ? t("souls.viewsDimmed", { souls: t("souls.tile") }) : undefined}
          />
        ))}
    </>
  );
  const headerActions = (
    <>
      {/* ALWAYS THERE, and always one width. It
          used to appear at the first tick and grow with the count, so the
          view toggles beside it shifted as champions were ticked and
          wrapped to a second row once the count reached three digits. The
          slot is reserved and the text ellipses inside it; empty at zero,
          where there is nothing to count. */}
      <TruncatedText
        variant="hint"
        sx={{
          width: CONTROLS.slots.selectedCount,
          flex: "0 0 auto",
          textAlign: "right",
          // A narrow row has no slot to hold — the count comes
          // with the first tick.
          ...(phone && { width: "auto", ...(verbs.selected === 0 && { display: "none" }) }),
        }}
        text={verbs.selected > 0 ? t("champTable.selected", { count: verbs.selected }) : ""}
      />
      {phone && viewSwitch}
      {/* Select by NAME: a saved team or a
          tag is a team, and picking that team is one tick instead of
          hunting its members down the list — for saving their gear, tagging
          them, or handing them to a select-mode host (pool exclusions).
          Named "by team or tag", not "Select champions": the nav's own
          Champions item would otherwise share its accessible name, and a
          name that matches two controls names neither. */}
      <SelectionActions
        verbs={verbs}
        nouns={soulsOn ? "noun.souls" : "noun.champions"}
        byLabel={t("champTable.selectByTeamOrTag")}
        byDetail={t("champTable.selectByDetail")}
        only={<SelectedOnlyTile ctl={only} />}
        // The Souls view ticks souls: a team, a tag or "selected only" has
        // no meaning there.
        allAndInvertOnly={soulsOn}
        fold={phone}
      />
      {!phone && viewSwitch}
    </>
  );

  // The header's middle row: search and the sort/form toggles.
  const headerToolbar = (
    <Stack
      direction="row"
      spacing={phone ? 0 : 1}
      sx={{
        alignItems: "center",
        minWidth: 0,
        flexWrap: "nowrap",
        // Narrow, ONE line — the search, the sort as its glyph,
        // then the list's actions.
        ...(phone && { gap: CONTROLS.gap.wrap }),
      }}
    >
      <SearchField
        autoFocus
        placeholder={t("champTable.searchName")}
        value={getDim(champQuery)}
        onChange={(v) => setDim(champQuery, v)}
        // A CAP, not a fixed width: the toolbar
        // holds one line, and the search box is the control that can give
        // — the toggles beside it are icons and cannot shrink. It takes
        // this width where there is room and narrows where there is not.
        sx={
          phone
            ? { flex: "1 1 0", minWidth: CONTROLS.champTable.phoneSearchMin }
            : { flex: 1, minWidth: 0, maxWidth: CONTROLS.slots.optimizerChampion }
        }
      />
      <Explainer
        tip={
          <TipContent
            lead={
              <TipList
                label={t("champTable.sortLikeRoster")}
                items={[
                  t("champTable.sortRarity"),
                  t("champTable.sortEmpowerment"),
                  t("champTable.sortBlessing"),
                  t("champTable.sortAffinity"),
                ]}
              />
            }
            note={t("champTable.sortTieBreakers")}
          />
        }
      >
        {/* ONE "Sort" chip, in every view: the toggle
            it replaces offered only the in-game order, and grid and cards
            have no column headers to sort by. Picking the current order
            again flips its direction, as its header does. Steady: as wide
            as its longest choice, so a pick moves nothing beside it. */}
        <ChoiceChip
          ariaLabel={t("champTable.sortBy")}
          icon={<SortRounded sx={{ fontSize: CONTROLS.actionGlyph }} />}
          label={
            phone
              ? null
              : (sortOptions.find((o) => o.key === sortKey)?.label ?? t("champTable.inGameOrder"))
          }
          value={sortKey}
          options={sortOptions}
          steady={!phone}
          onPick={(k) => sortBy(k as SortKey)}
        />
      </Explainer>
      {soulsOffered && (
        <FlagTile
          label={t("souls.tile")}
          detail={t("souls.tileDetail")}
          on={soulsOn}
          onClick={() => setSoulsPicked(!soulsOn)}
        >
          <GameIcon
            kind="item"
            id={gameSurface.altarOfSouls.tileIcon}
            size={CONTROLS.itemIcon}
            fallback={t("souls.tile")}
          />
        </FlagTile>
      )}
      {offered.map((sc) => (
        <Explainer
          key={sc.key}
          tip={<TipContent lead={t("champTable.scopeLead", { scope: sc.label })} />}
        >
          <ToggleButton
            value={sc.key}
            selected={scopedKey === sc.key}
            onChange={() => {
              const next = scopedKey === sc.key ? null : sc.key;
              setScopedKey(next);
              // Switching TO a list ticks exactly that list:
              // picking "This queue" means "copy to these".
              // Widening to the roster keeps the ticks as they are.
              if (next != null && mode === "select" && !sc.browse) setChecked(new Set(sc.ids));
            }}
          >
            {sc.label}
          </ToggleButton>
        </Explainer>
      ))}
      {altCapable.size > 0 && (
        <Explainer
          tip={
            <>
              <TipContent lead={t("champTable.altLead")} note={t("champTable.altNote")} />
              <GestureLegend
                gestures={[[t("gesture.rightClick"), t("champTable.altFlipsOneMid")]]}
              />
            </>
          }
        >
          {/* The OPTIMIZER's own alt-form glyph (`FormButton`), so the two
              controls that flip a form wear one mark. */}
          <ToggleButton
            value="alt"
            selected={allAlt}
            aria-label={t("champTable.altForms")}
            onChange={() => setAltIds(allAlt ? new Set() : new Set(altCapable))}
          >
            <ChangeCircleRounded fontSize="small" />
          </ToggleButton>
        </Explainer>
      )}
      {phone && headerActions}
    </Stack>
  );

  const body = (
    <Stack spacing={1} sx={variant === "page" ? { ...FILL_HEIGHT, ...FLEX_FILL } : undefined}>
      {/* One header for page AND dialog: same
              count phrasing, same row order as the Gear screen and the piece
              inspector. The DIALOG names itself — nothing above it does; the
              PAGE does not, because the app bar already says "Champions"
              and its ⓘ carries this help. */}
      <CollectionHeader
        title={variant === "dialog" ? (title ?? t("nav.champions")) : undefined}
        tip={variant === "dialog" ? helpTip : undefined}
        actions={phone ? undefined : headerActions}
        toolbar={headerToolbar}
        filter={
          /* The filter surface (proposal §4): active selections as chips,
             every option — the shared roster dimensions plus faction,
             tags and in-game tags — inside the Filter popover. */
          <FilterBar
            chips={filter.chips}
            summary={collectionSummary({
              shown: filtered.length,
              total: soulsOn ? (souls?.size ?? 0) : rows.length,
              noun: "noun.champions",
              t,
            })}
            // Back to the SETTINGS default, not to "everything" — clearing
            // filters should land where opening the list lands (the filter
            // set's defaults); the search stays, its field is in view.
            onClearAll={filter.clearAll}
            saved={saved}
          >
            {filter.renderPanel()}
          </FilterBar>
        }
      />

      {/* The frame is a WRAPPER, not the scroller (see
              `FRAMED_SCROLL_HOST`) — the page variant takes its height from
              the filled column, the dialog keeps its own viewport. */}
      <Box
        ref={tableColsBox}
        sx={{
          ...FRAMED_SCROLL_HOST,
          ...(pageScroll ? { flex: "none" } : variant === "page" ? FLEX_FILL : { height: T.viewH }),
        }}
      >
        <Box
          ref={scrollRef}
          // The pane is the FOCUSABLE thing (see `onPaneKeyDown`): a click
          // anywhere in it lands focus here, so the arrow keys work right
          // after a click, and Tab reaches the list without a mouse.
          tabIndex={0}
          onKeyDown={onPaneKeyDown}
          onScroll={(e) => {
            const top = (e.target as HTMLDivElement).scrollTop;
            // SYNCHRONOUS on purpose. The browser has already moved the
            // pixels by the time this fires; a normal setState re-renders
            // the virtualized window on a LATER frame, so a fast wheel
            // outruns it and paints blank where the cells have not caught
            // up ("the scroll jumps up and down" —
            // measured a full viewport blank one frame after a flick).
            // flushSync commits the new window before this event yields, so
            // the paint that follows the scroll already has its cells.
            //
            // The rule is right in general and wrong here: its complaint is
            // that a synchronous commit costs a frame, but the frame is the
            // POINT — scrolling is the one interaction where React's own
            // scheduling loses to the browser, and the alternative is the
            // blank band. Measured over every frame of a fast wheel: 33px
            // blank with a plain setState, 8px (the grid's padding, i.e.
            // none) with this. Guarded by champ-grid-scroll.spec.ts.
            // eslint-disable-next-line @eslint-react/dom-no-flush-sync
            flushSync(() => {
              setScroll({ key: viewKey, top });
              setScrolling(true);
            });
            // Every event restarts the idle clock; the scroll is over when
            // one is not followed by another within `scrollIdleMs`.
            if (scrollIdleRef.current != null) window.clearTimeout(scrollIdleRef.current);
            scrollIdleRef.current = window.setTimeout(() => setScrolling(false), T.scrollIdleMs);
          }}
          sx={{
            ...SCROLL_PANE,
            // Scroll anchoring OFF. It is on by default and it is actively
            // wrong for a virtualized list: the browser picks an anchor
            // element and silently corrects scrollTop to keep it in place
            // when the DOM around it changes. Here the DOM around it changes
            // BECAUSE of the scroll — cells mount and unmount, the spacers
            // resize — so the correction fires onScroll, which moves the
            // window, which unmounts the anchor, which triggers another
            // correction. The list then scrolled up and down on its own
            // after the wheel had already stopped.
            //
            // Our own spacer maths already keeps the content height exact,
            // so there is nothing for anchoring to fix and nothing lost by
            // turning it off.
            overflowAnchor: "none",
            ...(cursor != null ? PANE_SX_CURSOR : PANE_SX_NO_CURSOR),
            // (Sideways it still scrolls: a phone's table is as wide as its
            // columns.)
            ...(pageScroll && {
              overflowX: "auto",
              overflowY: "hidden",
              // The head, moved down over the rows (the effect above), is
              // drawn over them — their pinned cells included.
              "& thead": { position: "relative", zIndex: 4 },
            }),
          }}
        >
          {soulsOn && souls ? (
            <Box data-souls-view="">
              <Box sx={{ height: soulStart * soulLine }} />
              {filtered.slice(soulStart, soulEnd).map((r) => {
                const kind = souls.get(r.row.baseId);
                return kind ? (
                  <SoulLine
                    key={r.row.id}
                    row={r.row}
                    kind={kind}
                    online={online}
                    onTick={tickSoul}
                    ticked={shownTicks}
                    order={soulOrders.get(r.row.baseId)}
                    onOrder={(order) =>
                      setSoulOrders((was) => new Map(was).set(r.row.baseId, order))
                    }
                    onAwaken={awakenPick}
                    extra={extraSouls.get(r.row.baseId) ?? []}
                    extraDays={extraDays}
                  />
                ) : null;
              })}
              <Box sx={{ height: (filtered.length - soulEnd) * soulLine }} />
            </Box>
          ) : cellView ? (
            <ChampGrid
              view={cellView}
              cells={gridCells}
              data={data}
              heroOf={heroOf}
              rosterDamage={rosterDamage}
              pieceById={pieceById}
              scrollTop={scrollTop}
              viewH={viewH}
              cols={cols}
              measureRef={measureGrid}
              checked={checked}
              leaving={only.leaving}
              onHold={only.hold}
              cursor={cursor}
              selectedId={selectedId}
              onSelect={selectRow}
              // A double-click PICKS in both modes, exactly as a table row
              // does: in select mode the ticks say who is in the team and
              // this says which of them the page is ABOUT. The grid used to
              // withhold it in select mode, which went unnoticed while
              // pickers opened as the table — a champion answered the same
              // gesture differently depending on the view.
              // `pickOnClick` still decides whether ONE click
              // is enough.
              onPick={pickWithChecked}
              // The SAME condition the table row uses — a single click only
              // commits in pick mode. The grid tested `onPick`'s truthiness
              // instead, which stopped distinguishing the modes the moment
              // `onPick` started being passed unconditionally above.
              pickOnClick={mode === "pick" && pickOnClick}
              sourceOf={sourceOf}
              noteOf={noteOf}
              catalogue={catalogue}
              onContext={openContextAt}
              rowDrag={rowDrag}
              dragRows={dragRows}
              scrolling={scrolling}
            />
          ) : (
            <Table
              ref={tableRef}
              stickyHeader
              sx={{
                ...TABULAR,
                ...(compactCols && COMPACT_TABLE_SX),
                // At least its columns' width, stretched to its box —
                // rows run to the frame's edge, every column taking its share.
                minWidth: compactCols
                  ? tableWidth(true, catalogue)
                  : catalogue
                    ? CATALOGUE_TABLE_WIDTH
                    : TABLE_WIDTH,
                // A head's sort arrow stays inside its cell: at the frame's
                // edge it would open a sideways scroll.
                "& thead th": { overflow: "hidden" },
                // Every column at every width: too narrow, the table scrolls
                // sideways under her pinned column (a phone too).
                ...tableColsSx,
                ...steadyColumnsSx(planned),
              }}
            >
              <TableHead>
                <ChampTableHead
                  catalogue={catalogue}
                  compact={compactCols}
                  assumedIgnoreDef={assumedIgnoreDef}
                  sortable={{ sortKey, sortAsc, onSort: sortBy }}
                  damageTip={ROSTER_DAMAGE_TIP}
                  ehpTip={(ignoreDef) =>
                    t("champTable.ehpAssumedTip", {
                      ignoreDef,
                      card: t("settings.championStats"),
                      page: t("nav.settings"),
                    })
                  }
                />
              </TableHead>
              <TableBody>
                {/* Virtualized: only the visible window renders, so a 1500+
                    champion account mounts ~20 avatars instead of flooding
                    the game with icon lookups (that crashed the client). */}
                {startIndex > 0 && (
                  <TableRow style={{ height: startIndex * T.row }}>
                    <TableCell colSpan={columns} sx={SPACER_CELL_SX} />
                  </TableRow>
                )}
                {visible.map((r) =>
                  scrolling && !realizedRows.has(r.row.id) ? (
                    <ChampRowSkeleton key={r.row.id} columns={columns} />
                  ) : (
                    <TableEntry
                      catalogue={catalogue}
                      compact={compactCols}
                      key={r.row.id}
                      data={r}
                      account={data}
                      heroOf={heroOf}
                      rosterDamage={rosterDamage}
                      selected={r.row.id === selectedId}
                      checked={checked.has(r.row.id)}
                      cursor={r.row.id === cursor}
                      aura={rosterAuras.get(r.row.typeId)}
                      focus={focus}
                      pickOnClick={mode === "pick" && pickOnClick}
                      onSelect={selectPinned}
                      onPick={pickPinned}
                      onContext={contextPinned}
                      rowDrag={rowDrag}
                      dragRows={dragRows}
                      leaving={only.leaving.get(r.row.id)}
                      onHold={only.hold}
                      note={noteOf?.(r.row) ?? null}
                    />
                  ),
                )}
                {tailHeight > 0 && (
                  <TableRow style={{ height: tailHeight }}>
                    <TableCell colSpan={columns} sx={SPACER_CELL_SX} />
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </Box>
      </Box>
    </Stack>
  );

  // Menu + edit dialog work from either host (they anchor to elements, not to
  // the dialog).
  const extras = (
    <>
      {/* select by preset / tag (the header's checklist button) */}
      {/* A preset or tag may name a champion the current filter hides, so
          this surface passes a hidden count: the count's hover says how many
          of the set a tick reaches past the filter. */}
      <SelectByMenu
        anchorEl={selectMenuAnchor}
        onClose={() => setSelectMenuAnchor(null)}
        verbs={verbs}
        // A team or a tag is OWNED champions, and the catalogue's rows are
        // kinds: ticking one there would tick ids no row has.
        sections={
          catalogue
            ? []
            : [...namedSets.teams, { heading: t("champTable.headingTags"), sets: namedSets.tags }]
        }
        emptyLabel={t("champTable.noTeamsOrTags")}
        isSelected={(id) => checked.has(id)}
        onSet={selectNamedSet}
        hiddenCount={(s) => s.ids.filter((id) => !indexById.has(id)).length}
        memberHit={(id, needle) => {
          const r = rowById.get(id);
          return (
            r != null &&
            champHit(needle, fold, { names: numberedNames(r), typeId: r.typeId, ids: [r.id] })
          );
        }}
      />

      {/* row context menu: pick + tagging + clear + the tag editor */}
      {(() => {
        // The rows as one list: the live menu is a `RowMenu` (the one champion
        // menu's header, ring and order), a manual's picture the rows alone.
        const items: ReactNode[] = [
          /* A catalogue picks on a click; "Optimize" is about a copy. */
          ...(mode === "pick" && !catalogue
            ? [
                <MenuRow
                  key="r1"
                  dense
                  onClick={() => {
                    const row = ctxMenu && rowById.get(ctxMenu.rowId);
                    if (row) pickWithChecked(row);
                    setCtxMenu(null);
                  }}
                  icon={<MenuIcon of="optimize" />}
                  // WHAT IT WILL ACTUALLY DO: several
                  // ticked go over as one unnamed team, one goes over alone. The
                  // press says which before it is pressed, because the two are
                  // different acts.
                  label={t(
                    ctxMenu && checked.size > 1 && checked.has(ctxMenu.rowId)
                      ? "champTable.optimizeThese"
                      : "champTable.optimizeThis",
                  )}
                />,
              ]
            : []),
          /* Lining an evening up from the roster: this commits without
              leaving this screen. Offered only where the host supplies it —
              the picker DIALOG has no business queueing behind the dialog
              that opened it. */
          ...(onCueReserving
            ? [
                (() => {
                  // Over the SELECTION, like every other verb here: opening the
                  // menu outside the ticks re-targets them to that one row. Each
                  // champion becomes her own reserving entry, in screen order; one
                  // the queue cannot take is passed over, and the row is dead only
                  // when none can be taken (it then hovers with the first reason).
                  const targets = ctxMenu
                    ? checkedInOrder().flatMap((id) => {
                        const r = rowById.get(id);
                        return r ? [r] : [];
                      })
                    : [];
                  const cueable = targets.filter((r) => onCueReserving.refusalFor(r) == null);
                  const refusal =
                    targets.length > 0 && cueable.length === 0
                      ? onCueReserving.refusalFor(targets[0])
                      : undefined;
                  return (
                    <Explainer key="queue" wrap tip={refusal}>
                      {/* The BATCH MARK, not a padlock: this is a press that
                    performs the lock, and the plain padlock is the app's mark
                    for a thing already IN one (reserve mark). */}
                      <MenuRow
                        dense
                        disabled={cueable.length === 0}
                        onClick={() => {
                          for (const r of cueable) onCueReserving.add(r);
                          setCtxMenu(null);
                        }}
                        icon={<MenuIcon of="queue" />}
                        label={t("champTable.queueAdd")}
                        detail={
                          cueable.length > 1
                            ? t("champTable.queueAddDetailMany", { count: cueable.length })
                            : t("champTable.queueAddDetail")
                        }
                      />
                    </Explainer>
                  );
                })(),
              ]
            : []),
          ...(mode === "pick" ? [<Divider key="r2" />] : []),
          /* Read-only views of the champion under the pointer — one
              champion, never the selection: a tree or a kit is read alone. */
          /* A catalogue row is a TYPE, not a copy: no masteries, and
              its skills are the kit as the game states it. */
          ...(ctxMenu && !catalogue
            ? [
                <MenuRow
                  key="r3"
                  dense
                  onClick={() => {
                    faces?.view("masteries", ctxMenu.rowId);
                    setCtxMenu(null);
                  }}
                  icon={<MenuIcon of="masteries" />}
                  label={t("champTable.masteries")}
                />,
              ]
            : []),
          ...(ctxMenu
            ? [
                <MenuRow
                  key="r4"
                  dense
                  onClick={() => {
                    // The row's id is her BASE type; the kit is a fact of her
                    // top variant (a later ascension can add a passive), the
                    // same one a click on the row opens.
                    if (catalogue)
                      faces?.viewKit(rowById.get(ctxMenu.rowId)?.typeId ?? ctxMenu.rowId);
                    else faces?.view("skills", ctxMenu.rowId);
                    setCtxMenu(null);
                  }}
                  icon={<MenuIcon of="skills" />}
                  label={t("champTable.skills")}
                />,
              ]
            : []),
          ...(ctxMenu
            ? [
                <MenuRow
                  key="r5"
                  dense
                  onClick={() => {
                    faces?.viewModel(rowById.get(ctxMenu.rowId)?.typeId ?? ctxMenu.rowId);
                    setCtxMenu(null);
                  }}
                  icon={<MenuIcon of="model" />}
                  label={t("model.title")}
                />,
              ]
            : []),
          ...(ctxMenu ? [<Divider key="r6" />] : []),
          ...(ctxMenu && altCapable.has(ctxMenu.rowId)
            ? [
                <MenuRow
                  key="r7"
                  dense
                  onClick={() => {
                    setAltIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(ctxMenu.rowId)) next.delete(ctxMenu.rowId);
                      else next.add(ctxMenu.rowId);
                      return next;
                    });
                    setCtxMenu(null);
                  }}
                  icon={<MenuIcon of="otherForm" />}
                  label={t(
                    altIds.has(ctxMenu.rowId)
                      ? "champTable.showBaseForm"
                      : "champTable.showAltForm",
                  )}
                />,
              ]
            : []),
          ...(ctxMenu && altCapable.has(ctxMenu.rowId) ? [<Divider key="r8" />] : []),
          /* Pool exclusion — only where the settings it edits are on screen
              (the Optimizer's picker); see `excludedFromPool`. */
          ...(poolExclusion
            ? [
                <MenuRow
                  key="r9"
                  dense
                  onClick={() => {
                    poolExclusion.toggle();
                    setCtxMenu(null);
                  }}
                  icon={<MenuIcon of={poolExclusion.allExcluded ? "includeGear" : "excludeGear"} />}
                  label={t(
                    poolExclusion.allExcluded
                      ? "champTable.poolUseAgain"
                      : "champTable.poolExclude",
                  )}
                />,
              ]
            : []),
          ...(poolExclusion ? [<Divider key="r10" />] : []),
          ...(!catalogue && ctxMenu ? heroLock.rows([...checked], () => setCtxMenu(null)) : []),
          ...(!catalogue && ctxMenu ? foodMarks([...checked], () => setCtxMenu(null)) : []),
          /* Tags in a submenu, as on every champion menu (`champMenu.tsx`): a
              tag toggles in place, Clear and Edit leave every level. */
          ...(!catalogue
            ? [
                <SubmenuRow key="r11" icon={<MenuIcon of="tags" />} label={t("champMenu.tags")}>
                  {(closeSub) => [
                    ...tagItems,
                    <Divider key="tags-verbs" />,
                    ...tagVerbRows({
                      t,
                      onClear: () => {
                        closeSub();
                        clearTags();
                      },
                      onEdit: () => {
                        closeSub();
                        setCtxMenu(null);
                        setEditingTags(true);
                      },
                    }),
                  ]}
                </SubmenuRow>,
              ]
            : []),
          // The right-clicked champion's own, however many are selected.
          ...(!catalogue && ctxMenu
            ? copyNumberRow(data.champions, heroOf, ctxMenu.rowId, () => setCtxMenu(null))
            : []),
          /* Puts the whole optimizer setup back to defaults — a WRITE over the
              selection, so it asks first (house rule). Sits with the other
              per-champion verbs, above the team section. */
          ...(onClearSettings != null
            ? [
                <MenuRow
                  key="r12"
                  dense
                  destructive
                  onClick={() => void clearSettings()}
                  icon={<MenuIcon of="clearOptimizerSettings" />}
                  label={t("champTable.clearSettings")}
                />,
              ]
            : []),
          ...(onSaveTeams != null ? [<Divider key="r13" />] : []),
          ...(onSaveTeams != null
            ? [
                <MenuRow
                  key="r14"
                  dense
                  onClick={(e) => setTeamMenuAnchor(e.currentTarget)}
                  icon={<MenuIcon of="addToTeam" />}
                  label={t("champTable.addToTeam")}
                  trailing={<SubmenuMark />}
                />,
              ]
            : []),
          ...(equipSpares ? [<Divider key="r15" />] : []),
          /* Parking spare gear frees vault space (champions as storage) —
              a WRITE, so it runs through the shared preview→confirm equip
              dialog and needs the game connected. The anchor span catches
              the hover the disabled item swallows. */
          ...(equipSpares
            ? [
                <Explainer key="r16" wrap tip={!online ? t("champTable.equipOffline") : undefined}>
                  <MenuRow
                    dense
                    disabled={!online}
                    onClick={startEquipSpares}
                    icon={<MenuIcon of="fillSlots" />}
                    label={t("champTable.fillEmptySlots")}
                  />
                </Explainer>,
              ]
            : []),
        ];
        if (menuRow != null) return <MenuPicture>{items}</MenuPicture>;
        const many = ctxMenu != null && checked.size > 1 && checked.has(ctxMenu.rowId);
        return (
          <RowMenu
            at={ctxMenu?.at ?? null}
            onClose={() => setCtxMenu(null)}
            heading={
              many ? t("champMenu.headingMany", { count: checked.size }) : t("champMenu.heading")
            }
            name={many || ctxMenu == null ? undefined : nameOfRow(ctxMenu.rowId)}
            act={items}
          />
        );
      })()}

      {/* The preset submenu: saving is a deliberate snapshot, so choosing a
            preset COMMITS (and closes) rather than toggling like the tag
            items above. An entry a champion is already in re-freezes her gear
            — "2 in" warns that this overwrites those snapshots. */}
      {teamMenuAnchor && (
        <TeamPickMenu
          anchorEl={teamMenuAnchor}
          onClose={() => setTeamMenuAnchor(null)}
          teams={data.teams}
          champOf={(id) => rowById.get(id) ?? null}
          onPick={saveSelectionToTeam}
          rowExtra={(_id, p) => {
            const size = Object.keys(p.entries).length;
            const alreadyIn = [...checked].filter((h) => p.entries[String(h)] != null).length;
            return alreadyIn > 0
              ? { reason: t("champTable.teamAlreadyIn", { size, already: alreadyIn }) }
              : null;
          }}
          footer={
            <Button
              startIcon={<AddRounded />}
              onClick={() => {
                setTeamMenuAnchor(null);
                setCtxMenu(null);
                setNamingTeam(defaultPresetName());
              }}
            >
              {t("champTable.newTeam")}
            </Button>
          }
        />
      )}

      {namingTeam != null && (
        <TeamNameDialog
          label={t("champTable.teamName")}
          initial={namingTeam}
          taken={Object.values(data.teams.teams).map((x) => x.name)}
          groups={data.teams.groups}
          action={t("champTable.addToTeamAction")}
          onSubmit={(name, group) => saveSelectionToTeam(null, name, group)}
          onClose={() => setNamingTeam(null)}
        />
      )}

      {spareOpen && sparesPlan && (
        <EquipPlanDialog
          // A toggle changes the plan, so it remounts the dialog for a
          // fresh preview (the toggles disable while a write runs).
          key={`spares-${spareFamilies.artifacts}-${spareFamilies.accessories}`}
          data={data}
          heroOf={heroOf}
          title={t("champTable.fillTitle")}
          targets={spareTargets}
          onSaveTags={onSaveTags}
          controls={(locked) => (
            // WHICH OF THESE ITEMS: checkboxes. The tip explains, the label
            // NAMES.
            <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ mt: CONTROLS.gap.toolbar }}>
              <Explainer tip={t("champTable.sixArmorSlots")}>
                <FormControlLabel
                  disabled={locked}
                  control={
                    <Checkbox
                      checked={spareFamilies.artifacts}
                      onChange={() => toggleSpareFamily("artifacts")}
                    />
                  }
                  label={t("champTable.artifacts")}
                />
              </Explainer>
              <Explainer tip={t("champTable.accessories")}>
                <FormControlLabel
                  disabled={locked}
                  control={
                    <Checkbox
                      checked={spareFamilies.accessories}
                      onChange={() => toggleSpareFamily("accessories")}
                    />
                  }
                  label={t("champTable.accessoriesLabel")}
                />
              </Explainer>
            </Stack>
          )}
          alerts={
            <>
              {spareTargets.length === 0 && (
                <Alert severity="info" sx={{ mt: CONTROLS.gap.toolbar }}>
                  {t("champTable.noSpareFits")}
                </Alert>
              )}
              {sparesPlan.reserve.length > 0 && (
                <Alert severity="info" sx={{ mt: CONTROLS.gap.toolbar }}>
                  {t("champTable.reserveLeftOut", { count: sparesPlan.reserve.length })}
                </Alert>
              )}
            </>
          }
          onClose={() => setSpareOpen(null)}
        />
      )}

      {/* No plan to confirm (nothing fits) — say so instead of opening an
            empty dialog. Its own snackbar: `savedNote` carries the preset
            snackbar's View action, which has no business here. */}
      {heroLock.note}
      <Snackbar
        open={soulNote != null}
        autoHideDuration={4000}
        onClose={() => setSoulNote(null)}
        message={soulNote}
      />

      <Snackbar
        open={spareNote != null}
        autoHideDuration={4000}
        onClose={() => setSpareNote(null)}
        message={spareNote}
      />

      <Snackbar
        open={savedNote != null}
        autoHideDuration={4000}
        onClose={() => setSavedNote(null)}
        message={savedNote && nameMarks(savedNote)}
        action={
          onShowTeams != null ? (
            <Button
              onClick={() => {
                setSavedNote(null);
                onShowTeams();
              }}
            >
              {t("champTable.view")}
            </Button>
          ) : undefined
        }
      />

      {editingTags && (
        <EditTagsDialog
          tags={data.tags}
          onChange={onSaveTags}
          onClose={() => setEditingTags(false)}
        />
      )}
    </>
  );

  if (example?.part === "filters") return filter.renderPanel();
  if (menuRow != null) return extras;

  // Both variants render the SAME body — the title, count and control rows
  // are the shared CollectionHeader inside it, so the dialog no longer
  // speaks MUI's h6 while the page speaks something else.
  if (variant === "page") {
    return (
      <Stack spacing={1} sx={{ ...FILL_HEIGHT, ...FLEX_FILL }}>
        {body}
        {extras}
        {selectionFooter?.(checkedRows, () => setChecked(new Set()))}
        {phone && (
          <Sheet
            full
            open={phoneCard != null}
            onClose={() => setPhoneCard(null)}
            heading={t("nav.champions")}
          >
            {phoneCard != null && champById.get(phoneCard) && (
              <CardBesideModel
                champ={rows.find((r) => r.id === phoneCard) ?? null}
                nameOf={(c) => heroOf(c.typeId)?.name ?? t("model.title")}
              >
                <ChampCard
                  gear={!catalogue}
                  champ={champById.get(phoneCard)!}
                  data={data}
                  heroOf={heroOf}
                  rosterDamage={rosterDamage}
                  pieceById={pieceById}
                  onDoubleClick={() => {
                    const row = rows.find((r) => r.id === phoneCard);
                    if (row) pickWithChecked(row);
                  }}
                />
              </CardBesideModel>
            )}
          </Sheet>
        )}
      </Stack>
    );
  }
  return (
    <AppDialog
      open
      // Optional on the component because it ALSO renders inline (the
      // Champions page), where there is nothing to close; a dialog host
      // always passes one.
      onClose={() => onClose?.()}
      size="wide"
      // No title: the body carries a `CollectionHeader`, which names it —
      // a page (or a dialog) is named ONCE.
      bodySx={{ pt: CONTROLS.pad.box }}
      // A CONTROL (the copy dialog's "which cards" menu), so `footerControl`
      // and not `footerHint` — the hint slot dresses its child as hint text,
      // which shrank and dimmed a button that has to read as one.
      footerControl={footerStart}
      cancel={{ label: t("champTable.cancel") }}
      /* The dialog's ONE verb, bottom-right beside Cancel — the same footer
         the stage picker carries, so every modal commits in one place. Which
         verb it is depends on the mode: `select` applies the ticked rows,
         `pick` takes the one that is chosen. Pick mode commits from the
         footer too — the double-click is the fast path, but nothing on
         screen says so, and this is the way out that can be SEEN. */
      action={
        mode === "select"
          ? {
              label: applyVerb,
              disabled: needsSelection && checked.size === 0,
              disabledReason:
                needsSelection && checked.size === 0
                  ? t("champTable.selectChampionFirst")
                  : undefined,
              onClick: () => onApply?.([...checked]),
            }
          : {
              label: t("champTable.select"),
              disabled: pickedOne == null,
              disabledReason: pickedOne == null ? t("champTable.selectChampionFirst") : undefined,
              onClick: () => pickedOne && pickWithChecked(pickedOne),
            }
      }
    >
      {body}
      {extras}
    </AppDialog>
  );
}

/** Her full-screen card, and her 3D model
 *  in the room the card leaves — beside it where `modelPanel.minW` fits
 *  there, else under it where that much height is left; with room for
 *  neither, the card across the sheet. The model loads on its own
 *  (`ModelPanel` waits for the pick to rest): the card is there at once. */
function CardBesideModel(props: {
  champ: RosterChamp | null;
  nameOf: (c: RosterChamp) => string;
  children: ReactNode;
}) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState<"beside" | "below" | null>(null);
  useLayoutEffect(() => {
    const host = box?.parentElement;
    if (!box || !host) return;
    const read = () => {
      const { minW } = CONTROLS.modelPanel;
      const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
      const cardH = box.firstElementChild?.getBoundingClientRect().height ?? 0;
      setRoom(
        host.clientWidth - CONTROLS.champCard.cellW - gap >= minW
          ? "beside"
          : host.clientHeight - cardH - gap >= minW
            ? "below"
            : null,
      );
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(host);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    return () => ro.disconnect();
  }, [box]);
  return (
    <Box
      ref={setBox}
      sx={{
        display: "flex",
        flexDirection: room === "beside" ? "row" : "column",
        gap: CONTROLS.gap.section,
        height: "100%",
        // Her card across the sheet, not at a grid cell's width — beside
        // the model, at its own.
        ...(room !== "beside" && { "&& > :first-of-type": { width: "100%" } }),
      }}
    >
      {props.children}
      {room && props.champ && (
        <Box
          sx={{
            flex: "1 1 0",
            minWidth: CONTROLS.modelPanel.minW,
            minHeight: 0,
            display: "flex",
            "& > *": { flex: 1 },
          }}
        >
          <ModelPanel champ={props.champ} nameOf={props.nameOf} />
        </Box>
      )}
    </Box>
  );
}

/** The modal host (optimizer header picker, pool exclusions) — unchanged
 *  call sites; the Champions page hosts the same table inline. */
export function ChampTableDialog(props: Omit<ChampTableProps, "variant">) {
  // Every dialog host is a picker, so the surface is the wrapper's default
  // rather than four call sites repeating it. A host that is something else
  // still passes its own.
  return <ChampTable surface="picker" {...props} variant="dialog" />;
}

const NO_PICK = () => {};

/** The champion table as a TICK-MANY picker: select mode, no single pick
 *  (the ticked ids arrive in `onApply`), no one selected unless the host
 *  says so. The one home of what every such host spelled alike. */
export function ChampSelectDialog(
  props: Omit<ChampTableProps, "variant" | "mode" | "onPick" | "selectedId"> & {
    selectedId?: number | null;
  },
) {
  return <ChampTableDialog selectedId={null} {...props} mode="select" onPick={NO_PICK} />;
}
/** WHO TAKES HER PLACE? — the one champion picker, committing on a click.
 *  Shared by the Teams page and the Optimizer, so a member is replaced the
 *  same way wherever she is shown (`replaceTeamMember`). */
export function ReplaceMemberDialog({
  data,
  heroOf,
  name,
  onSaveTags,
  onReplace,
  onClose,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The member being replaced, for the title. */
  name: string;
  onSaveTags: (tags: Tags) => void;
  onReplace: (heroId: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <ChampTableDialog
      data={data}
      heroOf={heroOf}
      selectedId={null}
      onSaveTags={onSaveTags}
      title={t("teams.replaceTitle", { name: markName(name) })}
      pickOnClick
      onPick={(champ) => onReplace(champ.id)}
      onClose={onClose}
    />
  );
}

/**
 * ONE row of the table view — `ChampTableRow` with its row-bound handlers,
 * MEMOIZED for the same reason the grid's `GridEntry` is: the host
 * re-renders on every scroll event, and every visible row re-rendered with
 * it. The props are memoized records, primitives and pinned callbacks, so a
 * scroll leaves an unchanged row alone.
 */
const TableEntry = memo(function TableEntry({
  data: r,
  account,
  heroOf,
  rosterDamage,
  selected,
  checked,
  cursor,
  aura,
  focus,
  pickOnClick,
  onSelect,
  onPick,
  onContext,
  rowDrag,
  dragRows,
  leaving,
  onHold,
  catalogue,
  compact,
  note,
}: {
  /** See ChampTable.noteOf. */
  note: string | null;
  catalogue: boolean;
  compact: boolean;
  data: ChampRowData;
  account: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  rosterDamage?: RosterDamageMap | null;
  selected: boolean;
  checked: boolean;
  cursor: boolean;
  aura?: HeroBaseStats | null;
  focus: RowFocus;
  pickOnClick: boolean;
  onSelect: (id: number, e: React.MouseEvent) => void;
  onPick: (champ: RosterChamp) => void;
  onContext: (id: number, at: MenuAt) => void;
  rowDrag?: (row: RosterChamp, checked: RosterChamp[]) => Record<string, unknown>;
  dragRows?: RosterChamp[];
  leaving?: Leaving;
  onHold: (id: number, paused: boolean) => void;
}) {
  return (
    <ChampTableRow
      catalogue={catalogue}
      compact={compact}
      note={note}
      data={r}
      account={account}
      heroOf={heroOf}
      rosterDamage={rosterDamage}
      selected={selected}
      checked={checked}
      cursor={cursor}
      aura={aura}
      focus={focus}
      onClick={(e) => (pickOnClick ? onPick(r.row) : onSelect(r.row.id, e))}
      // Double-click commits in BOTH modes. In select
      // mode the tick boxes say who is in the team, and this says which of
      // them the page is ABOUT — two questions one dialog has to answer
      // since the optimizer's picker became multi-select. A host with
      // nothing to do with it passes a no-op `onPick`, as the team's member
      // picker does.
      onDoubleClick={() => onPick(r.row)}
      menu={{ title: nameWithCopy(r.row.name ?? "", r.row), open: (at) => onContext(r.row.id, at) }}
      leaving={leaving}
      onHold={(p) => onHold(r.row.id, p)}
      wrapName={
        rowDrag && dragRows
          ? (name) => (
              <RowDrag id={r.row.id} data={rowDrag(r.row, dragRows)}>
                {name}
              </RowDrag>
            )
          : undefined
      }
    />
  );
});

/**
 * One roster row as a dnd-kit drag source. No drag HANDLE: the whole cell
 * drags, and the pointer sensor's travel threshold keeps a plain click a
 * click. The host's DragOverlay draws the ghost, so nothing here moves.
 */
function RowDrag({
  id,
  data,
  children,
}: {
  id: number;
  data: Record<string, unknown>;
  children: ReactNode;
}) {
  const { setNodeRef: dragRef, listeners } = useDraggable({ id: `roster:${id}`, data });
  return (
    <Box
      ref={dragRef}
      {...listeners}
      sx={{ display: "flex", width: CONTROLS.fill, cursor: "grab", touchAction: "none" }}
    >
      {children}
    </Box>
  );
}
