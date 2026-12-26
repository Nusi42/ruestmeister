// The ONE gear-browsing surface (DRY): SFC's
// gear-inspector layout — an accordion of gear groups over a virtualized
// card grid with fixed slice heights (the champ-table windowing pattern:
// scrollTop math, no re-measuring) and skeleton cards that reveal per
// painted frame. The optimizer's piece inspector renders it WITH verdict
// footers, the Gear screen without — same component, same sort, same
// filters. The set filter itself is a catalog dimension (`src/filters/gearDims`).
//
// Artifacts group by SET, one level. Accessories have two:
// the faction the piece LOCKS to on the outside, its sets nested
// inside — a locked ring is only ever wearable by that faction, so the
// faction is the coarser question. A group header folds on a click of EITHER
// button; ctrl/⌘ with it folds or unfolds every group at both levels — the
// header button's gesture, without leaving the list.
//
// Pieces SELECT like roster rows — the champion table's gestures, on cards
// (extended: the same verbs on both screens): click,
// ctrl, shift, right-click, the desktop list keys, and the whole-list verbs
// (all / invert / clear, and "select by tag"). The selection is what the
// context menu tags. It is the grid's own (not retained): a selection is a
// gesture in progress, not a view — but it is REPORTED upward, because the
// verbs live in the screen's one CollectionHeader.

import {
  LeavingFrame,
  SelectedOnlyTile,
  useGraceMs,
  useSelectedOnly,
  type Leaving,
  type SelectedOnly,
} from "../selectedOnly";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SetStateAction,
} from "react";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import type { HeroRow, SfcPieceVerdict } from "../api";
import {
  tagMenuItems,
  tagVerbRows,
  EditTagsDialog,
  FLEX_FILL,
  SCROLL_END,
  foldEvery,
  FoldAllButton,
  PANE_SX_CURSOR,
  PANE_SX_NO_CURSOR,
  toggleFold,
  SelectionActions,
  SelectByMenu,
  SetIcon,
  type NamedSet,
  type SelectionVerbs,
  FoldBar,
  useClearTags,
  type MenuAt,
  RowMenu,
  rowMenuProps,
} from "../components";
import { fetchArtifactIconNames, shippedGearArt } from "../icons";
import { factionLabel } from "../rosterPicker";
import { CONTROLS } from "../theme";
import { type TranslateFn, useT } from "../i18n";
import { useRetainedState, useStableCallback } from "../uiSession";
import { PieceCard } from "./gearDetail";
import { cursorMenuAt, flipIds, rangeIds, withIds } from "./selection";
import { SetDescNode } from "./setText";
import {
  type AccountData,
  ACCESSORY_SLOTS,
  FACTION_NAME,
  NO_FACTION,
  NO_SET,
  setInfo,
  setName,
  slotOrderIndex,
  type ShapeCeiling,
  type Tags,
  type UiPiece,
  usedTags as usedTagsOf,
  withTag,
  allTagged,
  pieceName,
} from "./model";

const G = CONTROLS.gearCard;
const I = CONTROLS.inspector;

// ---------------------------------------------------------------------------
// SFC default sort (ported comparator) + set grouping
// ---------------------------------------------------------------------------

/** SFC's main-stat priority (HP, HP flat, ATK, ATK flat, … C.RATE, C.DMG):
 *  axis order with percent before flat reproduces the list exactly. */
function mainPriority(key: string | null): number {
  if (!key) return Number.MAX_SAFE_INTEGER;
  const [id, kind] = key.split(":");
  return (Number(id) - 1) * 2 + (kind === "pct" ? 0 : 1);
}

/** Artifacts before accessories (SFC's slot bucket; game vocabulary —
 *  artifacts are the top two rows of the 3×3, accessories the third). */
export const slotBucket = (slot: number) => (ACCESSORY_SLOTS.has(slot) ? 1 : 0);

/** A piece's accessory faction lock; artifacts never carry one. */
const pieceFaction = (p: UiPiece) => p.requiredFaction ?? NO_FACTION;

/** No-set sorts first (SFC), then by set id. */
export const setOrder = (set: number) => (set === NO_SET ? -1 : set);

/** Accessories are grouped by their faction LOCK first
 *  — a locked ring is only ever wearable by that faction, so
 *  the faction is the coarser question than the set. Unrestricted (lock 0)
 *  sorts first, the way "no set" leads the sets; artifacts carry no lock and
 *  all read 0, which leaves their order untouched. */
export const factionOrder = (piece: UiPiece) =>
  slotBucket(piece.slot) === 1 ? pieceFaction(piece) : NO_FACTION;

/** The group a piece sorts into first: artifacts before accessories, then
 *  the faction lock, then the set (`cmpPiecesSfc`'s lead). */
function cmpGroupSfc(pa: UiPiece, pb: UiPiece): number {
  return (
    slotBucket(pa.slot) - slotBucket(pb.slot) ||
    factionOrder(pa) - factionOrder(pb) ||
    setOrder(pa.set) - setOrder(pb.set)
  );
}

/** SFC's gear-inspector default order, on our piece model. */
export function cmpPiecesSfc(pa: UiPiece, pb: UiPiece): number {
  return (
    cmpGroupSfc(pa, pb) ||
    slotOrderIndex(pa.slot) - slotOrderIndex(pb.slot) ||
    pb.rank - pa.rank ||
    pb.rarity - pa.rarity ||
    pb.ascendLevel - pa.ascendLevel ||
    pb.level - pa.level ||
    mainPriority(pa.mainKey) - mainPriority(pb.mainKey) ||
    pa.id - pb.id
  );
}

/**
 * The accordion's two levels.
 *
 * Artifacts have ONE level: a set group, as they always did. Accessories have
 * two — the outer group is the faction the piece locks
 * to, and inside it the sets separate exactly as before. So a faction key is
 * the prefix of every set key beneath it, which is what lets one collapsed
 * `Set<string>` express both levels and a faction fold hide its sets whole.
 */
const factionGroupKey = (p: UiPiece) => `${slotBucket(p.slot)}:${factionOrder(p)}`;
const groupKey = (p: UiPiece) => `${factionGroupKey(p)}:${p.set}`;

/** True where the outer faction level applies at all — accessories only. */
const hasFactionLevel = (p: UiPiece) => slotBucket(p.slot) === 1;

/** The outer accessory header's name. Both helpers live outside the React
 *  tree, so they take `t` rather than reaching for the hook. The faction
 *  itself is the GAME'S own vocabulary (`factionLabel`). */
function factionGroupLabel(faction: number, t: TranslateFn): string {
  return faction === NO_FACTION
    ? t("gearGrid.anyFaction")
    : factionLabel(FACTION_NAME[String(faction)] ?? "");
}

/** A set group's name. "No set" needs no bucket qualifier any more: an
 *  accessory's group now sits UNDER its faction header, which already says
 *  which family it belongs to. */
const groupLabel = (set: number, t: TranslateFn) =>
  set === NO_SET ? t("gearGrid.noSet") : setName(set, t);

/** A set header's hover: the set's bonus text. */
function setHover(set: number | null | undefined) {
  const info = set == null ? undefined : setInfo(set);
  return info && <SetDescNode info={info} />;
}

// ---------------------------------------------------------------------------
// skeleton reveal (SFC's pattern, scaled down): a freshly mounted card shows
// a skeleton for one painted frame, then hydrates; once seen, a piece never
// skeletons again this session — scrolling back hits finished cards.
// ---------------------------------------------------------------------------

const revealedPieces = new Set<number>();

function useCardReady(id: number): boolean {
  // Which id this card has finished revealing. Held as state keyed BY the id
  // (rather than reset in the effect) so a recycled card showing a new piece
  // reads "not ready" in the very same render — no frame of the previous
  // piece's card, and no cascading re-render to correct it.
  //
  // A piece seen earlier this session never skeletons again, so scrolling back
  // hits finished cards. `revealedPieces` is read in the initializer (once, at
  // mount) and inside the effect — never during render, where a module-level
  // mutable Set is not a pure input. For a card recycled onto a NEW id the
  // effect below re-runs and reveals it on the next frame.
  const [readyFor, setReadyFor] = useState<number | null>(() =>
    revealedPieces.has(id) ? id : null,
  );
  useEffect(() => {
    // Already revealed this session — no skeleton frame, reveal immediately.
    // rAF (not a synchronous set) so this stays out of the render pass.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      if (revealedPieces.has(id)) {
        setReadyFor(id);
        return;
      }
      // Double rAF: the first frame paints the skeleton, the second swaps in
      // the real card — scrolling stays smooth while cards stream in.
      inner = requestAnimationFrame(() => {
        revealedPieces.add(id);
        setReadyFor(id);
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [id]);
  return readyFor === id;
}

/** Card-shaped placeholder — borrows the real card's metric tokens so the
 *  reveal never shifts layout. */
function CardSkeleton() {
  return (
    <Stack
      spacing={G.rowGap}
      sx={{ border: CONTROLS.hairline, borderColor: "divider", borderRadius: G.radius, p: G.pad }}
    >
      <Stack direction="row" spacing={G.colGap} sx={{ alignItems: "flex-start" }}>
        <Skeleton variant="rounded" width={G.iconBox} height={G.iconBox} />
        <Stack spacing={CONTROLS.gap.wrap} sx={{ flex: 1 }}>
          <Skeleton variant="text" width={I.skeletonLine} />
          <Skeleton variant="text" width={I.skeletonLine} />
          <Skeleton variant="text" width={I.skeletonLine} />
          <Skeleton variant="text" width={I.skeletonLine} />
        </Stack>
      </Stack>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// the accordion grid
// ---------------------------------------------------------------------------

/** One grid entry: the piece (as displayed — hosts may pass a theorycrafted
 *  variant, with the real piece alongside for the line markers), plus an
 *  optional fixed-height footer (the inspector's verdict band). Footer
 *  presence must be uniform per grid — the slice height math depends on it. */
export type GearCell = {
  piece: UiPiece;
  real?: UiPiece;
  /** Pre-run pool cards: the shown upgrade state is a CEILING (lower steps
   *  compete in the search) on the flagged halves — see `shapeCeiling`. */
  ceiling?: ShapeCeiling | null;
  footer?: ReactNode;
  /** What the last uploaded sellfile says about the piece — the card wears
   *  it as a keep/sell wash plus the deciding rule's name. Absent leaves the
   *  card untinted, which is how "the sellfile never judged this" stays
   *  distinct from "kept". */
  sfcVerdict?: SfcPieceVerdict;
  /** Name the deciding rule under the card. Only when the user is actually
   *  asking about sellfile verdicts (a keep/sell toggle on) — unasked, the
   *  wash already says which way it went. */
  sfcNamesRule?: boolean;
  /** Compare mode: this piece is a COMPANION — gear that competes with a
   *  sold piece rather than the piece in question — so it reads as context
   *  beside the primaries. */
  sfcDimmed?: boolean;
  /** The sellfile engine's improvement chance in percent — the card writes it
   *  when present (the Gear screen's "Show chance"). */
  improveChance?: number;
};

type FlatItem =
  | {
      kind: "header";
      key: string;
      /** The set this header names, or null on the outer FACTION header of an
       *  accessory group (which names no set — its sets are nested inside). */
      set: number | null;
      label: string;
      count: number;
      collapsed: boolean;
      /** 0 = a top-level group, 1 = a set nested under a faction. */
      depth: number;
    }
  | { kind: "cards"; key: string; cells: GearCell[] };

/** Where a followed piece sits against the grid's scroll box: above it, below
 *  it, or null while it is in view (or nothing is followed). */
export type FollowPlace = "up" | "down" | null;

/** A piece a run is working on, as the grid follows it (see the `follow`
 *  prop). */
export type GearFollow = {
  /** The piece in flight; null when nothing is. */
  id: number | null;
  /** True while the list follows it — false once the user scrolled away. */
  keep: boolean;
  /** Bumped by a press that asks for the piece again (the run's Show): it
   *  re-scrolls even while `keep` already held. */
  tick: number;
  /** Hears where the piece sits, each time that changes. */
  onPlace: (place: FollowPlace) => void;
};

/** What the accordion reports UP to the screen's CollectionHeader — the
 *  numbers, the collapse control and the selection VERBS the grid alone can
 *  know. The header owns no selection state; it renders what arrives here,
 *  which is why the same buttons appear on the Gear screen and the pool
 *  inspector without either of them re-deriving the sort or the filter. */
export type GearGridView = SelectionVerbs & {
  /** Selected only — the toggle the header draws beside the verbs. */
  only: SelectedOnly;
  /** Set groups the shown pieces fall into. Set groups only — an accessory
   *  faction is a fold above them, not a group of its own — and independent
   *  of what is folded, so the number states how the collection divides. */
  groups: number;
  /** REPLACE the selection with exactly these ids — the shape an external
   *  selection arrives in (SellfileCreator pushes its whole selection on
   *  every click, an empty array meaning "nothing selected"). Distinct from
   *  the add/remove verbs, which fold into what is already selected. */
  setSelection: (ids: readonly number[]) => void;
  /** The selected ids the grid shows, in grid order — what a host stages,
   *  tags or mirrors. Hidden-but-selected ids are not in it (the verbs act
   *  on shown pieces only, and so does anything reading this). */
  selection: readonly number[];
  /** EVERY ticked id, hidden ones included — the selection is one list and
   *  the filter another, so a tick outlives the filter hiding its piece.
   *  What Mirror stages: a creator push of a piece a filter here hides was
   *  ticked in the game and then unticked by the next sync of the shown
   *  selection (a "Lv ≤ 7" filter and a level-8
   *  piece). The sell guard still holds back what it must. */
  ticked: readonly number[];
  /** Every shown id in grid order — what a verb that says "all of them"
   *  acts on when nothing is ticked (the Upgrade button with an empty
   *  selection plans against the whole shown list). */
  shownIds: readonly number[];
  /** Select exactly this piece AND bring it into view — its group unfolded
   *  if it was folded, the cursor on it, the pane scrolled to it. For a pick
   *  that arrives from OUTSIDE and means "look at this" (Mirror following
   *  the game's tap): a plain `setSelection` ticks a card the user may not
   *  be able to see. A piece the filter hides is selected all the same and
   *  nothing scrolls — there is no card to scroll to. */
  reveal: (id: number) => void;
};

/**
 * The selection verbs for a CollectionHeader's `actions`, driven by the view
 * the grid reports — `SelectionActions` in the gear vocabulary, so the Gear
 * screen and the pool inspector cannot drift apart from each other OR from
 * the champion table (the same verbs on both screens).
 */
export function GearSelectionActions({ view }: { view: GearGridView }) {
  const t = useT();
  return (
    <SelectionActions
      verbs={view}
      nouns="noun.pieces"
      byLabel={t("gearGrid.selectByTag")}
      byDetail={t("gearGrid.selectByTagDetail")}
      only={<SelectedOnlyTile ctl={view.only} />}
    />
  );
}

export function GearAccordionGrid({
  cells,
  data,
  heroOf,
  onSaveTags,
  hasFooters = false,
  fill = false,
  retainKey = null,
  single = null,
  onView,
  follow,
  chanceFirst = false,
  viewKey,
}: {
  cells: GearCell[];
  /** Order each set group by `improveChance`, highest first (pieces without
   *  one last), instead of the default order inside it. */
  chanceFirst?: boolean;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Tagging — the piece context menu's, and the wearer's. */
  onSaveTags: (tags: Tags) => void;
  /** True = every cell carries a footer (reserved footer height). */
  hasFooters?: boolean;
  /** True = the scroll box takes the remaining page height (Gear screen);
   *  false = the fixed inspector workspace height. */
  fill?: boolean;
  /** Retain the SELECTION and the scroll offset under this key, so leaving
   *  the screen and coming back finds the grid as left.
   *  Null (the default) keeps them per-mount, which is what a
   *  dialog wants: it opens to ask one question, and last time's ticks
   *  would be answers the user never gave. */
  retainKey?: string | null;
  /** Null (the default): the pile the user ticks — click toggles, Shift
   *  ranges, the header's all/invert/by-tag verbs act. A string: ONE piece
   *  at a time, and the string is WHY (the hover on the inert verbs). Every
   *  write to the selection then keeps at most one id — the cursor's piece
   *  (the last one clicked) or the first shown — whoever writes it: a
   *  gesture, a key, an outside `setSelection`, or the switch itself
   *  collapsing a wider selection. The Gear screen goes single while Mirror
   *  follows the game's taps, so what the game shows
   *  and what the screen selects stay one piece. */
  single?: string | null;
  /**
   * Reports what only the grid knows — how many pieces it laid out, in how
   * many set groups, and the collapse-all control — so the screen's ONE
   * CollectionHeader can state it. The grid no
   * longer grows a header row of its own; the counts are the same numbers,
   * just phrased once, by the header, in every screen's voice.
   */
  onView?: (view: GearGridView) => void;
  /**
   * The piece a run is working on (the upgrade run). While `keep` holds,
   * every move of the run scrolls that piece's row into the box — no further
   * than needed — and `onPlace` hears whether it sits above or below the view
   * once the user scrolled away. The GRID does this, not a query for the
   * card: the grid is virtualized, so a card outside its window is not in the
   * page at all. Selects nothing, unlike `reveal`.
   */
  follow?: GearFollow;
  /** What the user asked to see (a filter's `key`). Given, only a change of
   *  it puts the view back at the top: pieces arriving or leaving under the
   *  same filter (a farm run's drops, a sync) leave the view where it is. */
  viewKey?: string;
}) {
  const t = useT();
  // Which set groups are folded away. Retained beside the selection and the
  // scroll offset: a glance at another screen and back
  // used to unfold every group the user had deliberately folded, which reads
  // as the screen forgetting rather than as a fresh start. Group NAMES, not
  // indices, so a re-filter or a sync leaves the fold where the user put it.
  const [collapsed, setCollapsed] = useRetainedState<Set<string>>(
    retainKey && `${retainKey}:collapsed`,
    () => new Set(),
  );
  const rowH = hasFooters ? I.rowH : I.rowH - I.verdictH;

  const sortedAll = useMemo(
    () =>
      [...cells].sort(
        (a, b) =>
          (chanceFirst
            ? cmpGroupSfc(a.piece, b.piece) || (b.improveChance ?? -1) - (a.improveChance ?? -1)
            : 0) || cmpPiecesSfc(a.piece, b.piece),
      ),
    [cells, chanceFirst],
  );

  // Desktop selection over the pieces — the champion table's gestures, one
  // for one: click = select, ctrl = toggle, shift = range from the anchor in
  // the grid's own order, right-click = menu for the selection under the
  // cursor, plus the list keys and the whole-list verbs below. Ids that leave
  // the list (a filter, a sync) simply stop mattering.
  const [checkedRaw, setCheckedRaw] = useRetainedState<Set<number>>(
    retainKey && `${retainKey}:checked`,
    () => new Set(),
  );
  const checked = checkedRaw;
  // Selected only: the header's toggle beside the
  // verbs; an unticked card stays for the grace time.
  const only = useSelectedOnly(checked, useGraceMs());
  const sorted = useMemo(
    () => (only.on ? sortedAll.filter((c) => only.visible(c.piece.id)) : sortedAll),
    [sortedAll, only],
  );
  const anchorRef = useRef<number | null>(null);
  // The keyboard CURSOR: the piece id the arrow keys move and Space acts on.
  // A piece id, not an index, so it survives a re-filter; the scroll pane
  // holds the DOM focus (cards unmount as they scroll out) and paints the
  // ring on this card.
  const [cursor, setCursor] = useState<number | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ at: MenuAt; id: number } | null>(null);
  const clearTagsOf = useClearTags(data.tags, onSaveTags);
  const [editingTags, setEditingTags] = useState(false);
  // The header's "select by tag" menu (anchored on its button).
  const [selectMenuAnchor, setSelectMenuAnchor] = useState<HTMLElement | null>(null);

  /** The shown pieces' ids in the grid's own (sorted) order — the range, the
   *  verbs and every cursor move speak in terms of these. Collapsed groups
   *  stay IN: a group folded away is still shown by the filter, and "select
   *  all" that quietly skipped it would be lying about its count. */
  const shownIds = useMemo(() => sorted.map((c) => c.piece.id), [sorted]);
  const indexById = useMemo(() => new Map(shownIds.map((id, i) => [id, i])), [shownIds]);
  /** The selection as it stands: only pieces the grid still shows count. */
  const selection = useMemo(() => shownIds.filter((id) => checked.has(id)), [checked, shownIds]);
  const ticked = useMemo(() => [...checked], [checked]);
  /** True when "select all" has nothing left to do: every shown piece is
   *  already selected — or the filter shows none at all, which is not "all
   *  selected" but leaves the verb just as inert. */
  const allShown = useMemo(() => shownIds.every((id) => checked.has(id)), [shownIds, checked]);
  // Single mode's rule: a wider set keeps one id — the cursor's piece when
  // it is in the set (the last one clicked), else the first shown.
  const keepOne = useCallback(
    (wanted: Set<number>) => {
      if (wanted.size <= 1) return wanted;
      const keep =
        cursor != null && wanted.has(cursor)
          ? cursor
          : (shownIds.find((id) => wanted.has(id)) ?? [...wanted][0]);
      return new Set([keep]);
    },
    // `cursor` is a dependency on purpose: the rule must see the piece the
    // user last clicked, and a re-made callback per cursor move is a
    // keyboard-rate cost, not a scroll-rate one.
    [shownIds, cursor],
  );
  // The mode as COMMITTED, for the writer below. A screen holds the writer
  // through the view object of an earlier render (`onView`), and a write it
  // makes right after the mode changed — Mirror adopting the game's ticks
  // the moment the game's sell mode lifts single mode — must obey the mode
  // the grid shows now, not the one that callback was made under.
  const singleNow = useStableCallback(() => single);
  // THE selection writer. In single mode every write keeps at most one id,
  // so the rule lives here once, and a gesture, a key and an outside
  // `setSelection` all obey it without knowing it.
  const setChecked = useCallback(
    (next: SetStateAction<Set<number>>) =>
      setCheckedRaw((prev) => {
        const wanted = typeof next === "function" ? next(prev) : next;
        return singleNow() == null ? wanted : keepOne(wanted);
      }),
    [setCheckedRaw, keepOne, singleNow],
  );
  // Entering single mode: the selection as it stands collapses. State
  // adjusted during render on the prop change (React's own pattern for it),
  // so this very render lays out the collapsed selection — through the rule
  // directly, since the ref above learns the new mode only at commit. A
  // grid that MOUNTS single collapses the same way: the selection it
  // retained may be a pile from before (Mirror on, the screen left and
  // come back to), and single means one whatever the history.
  const [wasSingle, setWasSingle] = useState(false);
  if ((single != null) !== wasSingle) {
    setWasSingle(single != null);
    if (single != null) setCheckedRaw(keepOne);
  }

  const toggleIds = useCallback(
    (ids: Iterable<number>) => setChecked((prev) => flipIds(prev, ids)),
    [setChecked],
  );
  /** Shift-range (`rangeIds`). False when either end is not shown, so the
   *  caller falls back to a plain gesture. */
  const selectRange = useCallback(
    (id: number): boolean => {
      const range = rangeIds(shownIds, indexById, anchorRef.current, id);
      if (range) setChecked(range);
      return range != null;
    },
    [indexById, shownIds, setChecked],
  );
  /** The one selection gesture behind a click AND a keyboard act on a card:
   *  Shift = range from the anchor, otherwise TOGGLE. A plain click on a
   *  selected card takes it back out: the grid is a
   *  pile the user ticks — the Sellfile Creator's picks, the pieces to stage
   *  for sale, a tag's members — not a list with one current row, and the
   *  in-game sell screen it mirrors ticks the same way. Ctrl adds nothing a
   *  plain click lacks and is kept so the table's habit still works. The
   *  arrow keys keep the list meaning ("move here, select this one") via
   *  `pickOnly`; Esc clears. */
  const actOnPiece = useCallback(
    (id: number, mods: { shift: boolean; ctrl: boolean }) => {
      setCursor(id);
      // Single mode: every gesture means "this one" — no range, no toggle
      // (a toggle would take the one piece back OUT).
      if (single != null) {
        setChecked(new Set([id]));
        anchorRef.current = id;
        return;
      }
      if (mods.shift && selectRange(id)) return;
      toggleIds([id]);
      anchorRef.current = id;
    },
    [single, selectRange, toggleIds, setChecked],
  );
  /** The arrow keys' meaning: the cursor moves and the selection becomes
   *  that one card — a list box, like the roster. */
  const pickOnly = useCallback(
    (id: number) => {
      setCursor(id);
      setChecked(new Set([id]));
      anchorRef.current = id;
    },
    [setChecked],
  );
  const selectPiece = useCallback(
    (id: number, e: React.MouseEvent) =>
      actOnPiece(id, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }),
    [actOnPiece],
  );
  const openContextAt = useCallback(
    (id: number, at: MenuAt) => {
      // A menu opened outside the selection re-targets it (standard behavior).
      setChecked((prev) => (prev.has(id) ? prev : new Set([id])));
      anchorRef.current = id;
      setCursor(id);
      setCtxMenu({ at, id });
    },
    [setChecked],
  );

  /** Adds a named set's members to the selection, or takes them out — sets
   *  combine, exactly as on the champion table.
   *
   *  Unlike the table, the sets offered here hold only the pieces the grid
   *  SHOWS, and the row's hint says so plainly (a bare member count, no
   *  "filtered out" note): the grid is handed an already-filtered `cells`
   *  list — by the Gear screen's filter bar, or by the run the pool inspector
   *  is showing — so a piece the filter dropped is not merely hidden here,
   *  it was never passed in and the grid cannot name it. */
  const selectNamedSet = useCallback(
    (ids: number[], add: boolean) => setChecked((prev) => withIds(prev, ids, add)),
    [setChecked],
  );
  // The three whole-list verbs (the header buttons, the menu, and the keys
  // Ctrl+A / Ctrl+I / Esc): "all" and "invert" work over the pieces the
  // filter SHOWS — a selection the filter hides is left as it is.
  const selectAllShown = useCallback(
    () => selectNamedSet(shownIds, true),
    [selectNamedSet, shownIds],
  );
  const invertShown = useCallback(() => toggleIds(shownIds), [toggleIds, shownIds]);
  const clearSelection = useCallback(() => setChecked(new Set()), [setChecked]);
  // Wholesale replacement, for a selection that arrives from OUTSIDE the
  // grid. Ids the filter hides are still stored: they cost nothing, and
  // dropping them would silently shrink a selection the user made elsewhere
  // — the verbs already act only on what is shown.
  const setSelection = useCallback(
    (ids: readonly number[]) => setChecked(new Set(ids)),
    [setChecked],
  );

  const tagItems = tagMenuItems({
    tags: data.tags,
    isTagged: (g) => allTagged(data.tags, "gear", selection, g),
    onToggle: (g, add) => onSaveTags(withTag(data.tags, "gear", selection, g, add)),
  });

  /** The named sets the header's select menu offers: every tag that marks a
   *  piece IN THIS GRID, with those pieces as its members (a tag may still
   *  mark a piece the host never passed — those ids can't be selected, so
   *  they neither list nor count; see `selectNamedSet`). Gear presets are
   *  champion→gear snapshots, not sets of pieces, so they offer nothing
   *  here — which is why the menu has one section, not two. */
  const usedTags = useMemo(() => usedTagsOf(data.tags, "gear", shownIds), [data.tags, shownIds]);
  const namedSets = useMemo<NamedSet[]>(() => {
    // One bucket per USED tag, pushed into — a 2000-piece account would
    // otherwise re-copy each member array per piece (O(n²)), and re-scan the
    // whole tag list per piece to resolve visibility.
    const byTag = new Map<number, number[]>(usedTags.map((s) => [s.id, []]));
    for (const id of shownIds) {
      for (const s of data.tags.gear[String(id)] ?? []) byTag.get(s)?.push(id);
    }
    return usedTags.map((s) => ({
      key: `tag:${s.id}`,
      label: s.label,
      color: s.color,
      ids: byTag.get(s.id) ?? [],
    }));
  }, [data.tags, usedTags, shownIds]);

  // Column count + virtualization window from the measured scroll box.
  // MEASUREMENT MUST HOOK THE REF CALLBACK, NOT AN EFFECT: portal hosts
  // mount children in a second commit — a mount effect sees null and never
  // retries (the root-caused "one column" bug).
  const scrollElRef = useRef<HTMLDivElement | null>(null);
  // Scroll offset, kept with the list it was measured against (see listKey
  // below) so a changed list reads 0 without an effect resetting it.
  const [scroll, setScroll] = useRetainedState<{ key: string; top: number }>(
    retainKey && `${retainKey}:scroll`,
    () => ({ key: "0", top: 0 }),
  );
  // SEEDED, not 0×0: an unmeasured box makes `cols` 1 and the visible window
  // one row tall, so the first paint is a single narrow column that reflows
  // into the real grid as soon as the measurement lands — the screen visibly
  // drawing itself twice. The seed is replaced by
  // the real size in the ref callback below, on the same commit for an
  // ordinary mount.
  const [box, setBox] = useState<{ w: number; h: number }>({ w: I.seedW, h: I.seedH });
  const attachScrollBox = useCallback((el: HTMLDivElement | null) => {
    scrollElRef.current = el;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      } else {
        // Mid-transition the box can read 0×0 — retry next frame.
        raf = requestAnimationFrame(measure);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  // As many as the CSS grid below fits.
  const cols = Math.max(1, Math.floor((box.w + I.gapPx) / (G.minW + I.gapPx)));

  // A different view restarts the viewport at the top: the user's own change
  // of what to see (`viewKey`), else any different piece list (the old offset
  // may be past the end of the new list). The offset is stored WITH the key
  // it was measured against, so a new one reads 0 during the same render —
  // the effect below the window only has to move the real scroll element (an
  // external system).
  const listKey = viewKey ?? (sorted.length > 0 ? `${sorted.length}:${sorted[0].piece.id}` : "0");
  const scrollTop = scroll.key === listKey ? scroll.top : 0;

  // Group consecutively (the sort runs bucket → faction → set → …), then
  // flatten into fixed-height slices: a header per group, the group's cards
  // chunked into rows of `cols`.
  //
  // Accessories carry the extra FACTION level, so the walk is two nested runs
  // of the same shape: the outer one over faction keys, the inner over set
  // keys within it. Artifacts have no faction level — their outer run is a
  // single pass-through, so they flatten to exactly the one-level accordion
  // they had before. A folded faction emits its header and nothing else: its
  // sets keep whatever state they were in, so unfolding restores the view the
  // user left rather than flattening it open.
  const flat = useMemo<FlatItem[]>(() => {
    const out: FlatItem[] = [];
    let i = 0;
    while (i < sorted.length) {
      const first = sorted[i].piece;
      const facKey = factionGroupKey(first);
      let facEnd = i;
      while (facEnd < sorted.length && factionGroupKey(sorted[facEnd].piece) === facKey) facEnd++;
      const nested = hasFactionLevel(first);

      if (nested) {
        const facCollapsed = collapsed.has(facKey);
        out.push({
          kind: "header",
          key: facKey,
          set: null,
          label: factionGroupLabel(factionOrder(first), t),
          count: facEnd - i,
          collapsed: facCollapsed,
          depth: 0,
        });
        if (facCollapsed) {
          i = facEnd;
          continue;
        }
      }

      // The set groups — the whole list for an artifact bucket, the sets of
      // one faction for an accessory bucket.
      let k = i;
      while (k < facEnd) {
        const p = sorted[k].piece;
        const key = groupKey(p);
        let j = k;
        while (j < facEnd && groupKey(sorted[j].piece) === key) j++;
        const group = sorted.slice(k, j);
        const isCollapsed = collapsed.has(key);
        out.push({
          kind: "header",
          key,
          set: p.set,
          label: groupLabel(p.set, t),
          count: group.length,
          collapsed: isCollapsed,
          depth: nested ? 1 : 0,
        });
        if (!isCollapsed) {
          for (let r = 0; r < group.length; r += cols) {
            out.push({ kind: "cards", key: `${key}:${r}`, cells: group.slice(r, r + cols) });
          }
        }
        k = j;
      }
      i = facEnd;
    }
    return out;
  }, [sorted, collapsed, cols, t]);

  // Fixed slice heights → exact offsets; render only the window (plus one
  // row of overscan) like the champ table.
  const { slices, totalH } = useMemo(() => {
    const visible: { top: number; item: FlatItem }[] = [];
    let y = 0;
    const lo = scrollTop - rowH;
    const hi = scrollTop + box.h + rowH;
    for (const item of flat) {
      const h = item.kind === "header" ? I.headerH : rowH;
      if (y + h >= lo && y <= hi) visible.push({ top: y, item });
      y += h;
    }
    return { slices: visible, totalH: y };
  }, [flat, scrollTop, box.h, rowH]);

  // The DOM follows the STATE at two moments only: a new list (to 0) and a
  // fresh element (a remount, to the retained offset — which the first render
  // already laid its window out for, so the paint is right at once,
  // the old top-of-list reset ran on mount and threw the
  // offset away). The content height is a dependency because the seed above
  // can lay the list out shorter than the measurement will, clamping the
  // restore short until the real height lands. Never on `scrollTop` itself:
  // mid-scroll the DOM leads and the state follows through `onScroll`, and
  // writing a lagging state back onto a fast wheel would jerk the view
  // backwards. A layout effect, so the pixels move before the frame paints.
  useLayoutEffect(() => {
    const el = scrollElRef.current;
    if (el && el.scrollTop !== scrollTop) el.scrollTop = scrollTop;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scrollTop` deliberately left out, see above
  }, [listKey, totalH]);

  // Prefetch the window's card art in one round-trip; keyed by the id list
  // so it re-runs only when the window actually changes.
  //
  // Pieces whose art SHIPS are left out entirely — they render from the bundled
  // asset, so asking the bridge for them would buy nothing and each `/icon`
  // lands on the game's render thread. On a full vault that is most of the
  // window.
  const visibleIds = slices
    .filter((s) => s.item.kind === "cards")
    .flatMap((s) => (s.item as Extract<FlatItem, { kind: "cards" }>).cells.map((c) => c.piece))
    .filter((piece) => !shippedGearArt(piece))
    .map((piece) => piece.id);
  const visibleKey = visibleIds.join(",");
  useEffect(() => {
    if (visibleIds.length > 0) void fetchArtifactIconNames(visibleIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the stable id list
  }, [visibleKey]);

  /** EVERY group key the pieces form, both levels — read off `sorted`, not
   *  off `flat`, because `flat` omits the set headers of a folded faction and
   *  a collapse-all built from it would leave those out and then read as "all
   *  collapsed" while unfolding one faction sprang its sets open. */
  const allGroupKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const { piece } of sorted) {
      if (hasFactionLevel(piece)) keys.add(factionGroupKey(piece));
      keys.add(groupKey(piece));
    }
    return keys;
  }, [sorted]);

  /** The SET groups the pieces fall into — what the header's summary counts.
   *  Set groups only, and taken from the pieces rather than from the rendered
   *  headers: the number says how the collection is divided, so folding a
   *  faction away must not appear to shrink it. */
  const setGroupCount = useMemo(
    () => new Set(sorted.map(({ piece }) => groupKey(piece))).size,
    [sorted],
  );

  const collapseAll = useCallback(
    () => setCollapsed(new Set(allGroupKeys)),
    [allGroupKeys, setCollapsed],
  );
  const expandAll = useCallback(() => setCollapsed(new Set()), [setCollapsed]);

  /** The groups a nested header shares its parent with, itself included. */
  const siblingsOf = (key: string) => {
    const parent = key.slice(0, key.lastIndexOf(":"));
    return [...allGroupKeys].filter((k) => k.startsWith(`${parent}:`));
  };
  /** A nested header's fold-everything glyph: its siblings all fold, or —
   *  when every one already is folded — all unfold. */
  const toggleSiblings = (key: string) => setCollapsed((prev) => foldEvery(prev, siblingsOf(key)));
  /** A click folds one group. The app's "all of them" gesture — Ctrl/⌘-click
   *  or RIGHT-click (a right-click used
   *  to be a plain fold here, the one place it meant something else) —
   *  applies that same new state to the group's SIBLINGS: on a top-level
   *  header every group at both levels, so any header reaches the
   *  collapse-all the screen's button also offers; on a set nested inside a
   *  faction, that faction's sets and nothing outside it. */
  const toggleGroup = (key: string, depth: number, all: boolean) => {
    if (all && depth === 0) {
      if (collapsed.has(key)) expandAll();
      else collapseAll();
      return;
    }
    setCollapsed((prev) => toggleFold(prev, key, all ? siblingsOf(key) : [key], all));
  };

  const anyExpanded = [...allGroupKeys].some((key) => !collapsed.has(key));
  const toggleAll = useCallback(
    () => (anyExpanded ? collapseAll() : expandAll()),
    [anyExpanded, collapseAll, expandAll],
  );

  // Hand the header what only this component knows. The group count comes
  // from the pieces, not from the windowing pass — it must depend on neither
  // scroll nor what is folded.
  //
  // The rule's advice (compute it in the parent instead) would mean hoisting
  // the whole sort + group + window pipeline into both hosts — the Gear page
  // AND the piece inspector — which is exactly the duplication this ONE gear
  // surface exists to prevent. Reporting upward is the cheaper contract.
  const openSelectMenu = useCallback((anchor: HTMLElement) => setSelectMenuAnchor(anchor), []);
  /** The verbs, in the shape the header buttons AND the checklist menu both
   *  read — one object, so a header button and its twin menu row can never go
   *  inert on different conditions. */
  const verbs = useMemo<SelectionVerbs>(
    () => ({
      shown: sorted.length,
      selected: selection.length,
      hidden: checked.size - selection.length,
      allSelected: allShown,
      selectAll: selectAllShown,
      invert: invertShown,
      clear: clearSelection,
      openSelectMenu,
      single: single ?? undefined,
    }),
    [
      sorted.length,
      selection.length,
      checked.size,
      allShown,
      selectAllShown,
      invertShown,
      clearSelection,
      openSelectMenu,
      single,
    ],
  );
  // ---- the desktop list keys ------------------------------------------------
  //
  // The cursor walks the cards the grid actually LAYS OUT, which is not the
  // same list the verbs act on: a collapsed group's pieces are still shown by
  // the filter (so "select all" takes them) but have no card to put a ring on.
  // `laidOut` is that navigable order, read off `flat` — the one structure the
  // spacers, the group headers and the cursor all agree with by construction.
  const laidOut = useMemo(() => {
    const rows: number[][] = [];
    const tops: number[] = [];
    let y = 0;
    for (const item of flat) {
      if (item.kind === "header") {
        y += I.headerH;
        continue;
      }
      rows.push(item.cells.map((c) => c.piece.id));
      tops.push(y);
      y += rowH;
    }
    // Flat id order plus, per id, which laid-out ROW it sits in — Up/Down move
    // by a row, and a row is only `cols` wide where the group is full.
    const ids: number[] = [];
    const rowOf = new Map<number, number>();
    rows.forEach((r, i) => {
      for (const id of r) {
        rowOf.set(id, i);
        ids.push(id);
      }
    });
    return { ids, rows, tops, rowOf, indexOf: new Map(ids.map((id, i) => [id, i])) };
  }, [flat, rowH]);

  /** Scrolls the card at `index` (in `laidOut.ids`) into the viewport — a
   *  no-op when it already is. Offsets come from the same slice maths the
   *  spacers use, so a keyboard move can never land on an offset the layout
   *  did not reserve. */
  const ensureVisible = useCallback(
    (index: number) => {
      const el = scrollElRef.current;
      if (!el) return;
      const row = laidOut.rowOf.get(laidOut.ids[index]);
      if (row == null) return;
      const top = laidOut.tops[row];
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + rowH > el.scrollTop + el.clientHeight)
        el.scrollTop = top + rowH - el.clientHeight;
    },
    [laidOut, rowH],
  );

  // Reveal (see `GearGridView.reveal`). The scroll waits for the layout that
  // KNOWS the card: a piece in a folded group has no row until the unfold
  // below re-lays the grid out, so the id waits in a ref and the effect
  // scrolls on whichever render first lays it out. The tick re-runs the
  // effect for a piece that is laid out already.
  const revealRef = useRef<number | null>(null);
  const [revealTick, setRevealTick] = useState(0);
  const pieceOf = useMemo(() => new Map(sorted.map((c) => [c.piece.id, c.piece])), [sorted]);
  const reveal = useCallback(
    (id: number) => {
      setChecked(new Set([id]));
      setCursor(id);
      anchorRef.current = id;
      const piece = pieceOf.get(id);
      if (piece) {
        const keys = [groupKey(piece), factionGroupKey(piece)];
        setCollapsed((prev) => {
          if (!keys.some((k) => prev.has(k))) return prev;
          const next = new Set(prev);
          for (const k of keys) next.delete(k);
          return next;
        });
      }
      revealRef.current = id;
      setRevealTick((n) => n + 1);
    },
    [setChecked, setCollapsed, pieceOf],
  );
  useEffect(() => {
    const id = revealRef.current;
    if (id == null) return;
    const index = laidOut.indexOf.get(id);
    if (index == null) {
      // Shown but not laid out yet (its group is unfolding): wait for the
      // next layout. Not shown at all (the filter hides it): nothing to do.
      if (!indexById.has(id)) revealRef.current = null;
      return;
    }
    revealRef.current = null;
    ensureVisible(index);
  }, [laidOut, indexById, ensureVisible, revealTick]);

  // Follow (see the `follow` prop). Re-run on every new layout too: a run
  // re-reads each piece it levelled, the cards re-sort, and the piece in
  // flight must stay in view through that.
  const followId = follow?.id ?? null;
  const followKeep = follow?.keep ?? false;
  const followTick = follow?.tick ?? 0;
  useEffect(() => {
    if (followId == null || !followKeep) return;
    const index = laidOut.indexOf.get(followId);
    if (index != null) ensureVisible(index);
  }, [followId, followKeep, followTick, laidOut, ensureVisible]);
  // Where it sits, from the same slice maths as the scroll — a card outside
  // the window has no element to measure.
  const followPlace = useMemo<FollowPlace>(() => {
    if (followId == null) return null;
    const row = laidOut.rowOf.get(followId);
    if (row == null) return null;
    const top = laidOut.tops[row];
    if (top + rowH <= scrollTop) return "up";
    if (top >= scrollTop + box.h) return "down";
    return null;
  }, [followId, laidOut, rowH, scrollTop, box.h]);
  const onFollowPlace = follow?.onPlace;
  // Only the grid knows its layout; the run's pill lives outside it.
  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-live-state-to-parent, react-you-might-not-need-an-effect/no-pass-data-to-parent -- see above
    onFollowPlace?.(followPlace);
  }, [onFollowPlace, followPlace]);

  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent, react-you-might-not-need-an-effect/no-pass-live-state-to-parent -- the toolbar outside drives the grid's own verbs
    onView?.({
      ...verbs,
      only,
      groups: setGroupCount,
      setSelection,
      selection,
      ticked,
      shownIds,
      reveal,
    });
  }, [onView, verbs, only, setGroupCount, setSelection, selection, ticked, shownIds, reveal]);

  /**
   * The list keys, on the SCROLL PANE (cards unmount as they scroll, so focus
   * lives on the pane and the cursor card wears the ring) — the champion
   * table's set, one for one:
   *   ↑ ↓ ← →, Home, End, PageUp, PageDown  move the cursor and select that
   *     card; Ctrl+arrow moves without touching the selection; Shift+arrow
   *     extends the range from the anchor.
   *   Space acts on the cursor card like a click; Ctrl+Space toggles it.
   *   Ctrl+A all shown · Ctrl+I invert · Esc clears.
   *   Menu key / Shift+F10 open the card's context menu.
   */
  const onPaneKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Controls inside the pane (the group headers) keep their own keys.
    if ((e.target as HTMLElement).closest("button, [role=button], input, textarea, a")) return;
    const ids = laidOut.ids;
    const n = ids.length;
    const ctrl = e.ctrlKey || e.metaKey;
    const at = cursor != null ? (laidOut.indexOf.get(cursor) ?? -1) : -1;
    const pageRows = Math.max(1, Math.floor(box.h / rowH));
    const moveTo = (to: number) => {
      if (n === 0) return;
      const index = Math.max(0, Math.min(n - 1, to));
      const id = ids[index];
      ensureVisible(index);
      if (e.shiftKey) {
        // A range needs an anchor: the cursor it leaves is the natural one.
        if (anchorRef.current == null && cursor != null) anchorRef.current = cursor;
        setCursor(id);
        selectRange(id);
      } else if (ctrl) {
        setCursor(id);
      } else {
        pickOnly(id);
      }
    };
    /** One "row" down is the next row's card in the SAME column where there
     *  is one — group rows are ragged (a group's last row is short), so a
     *  fixed ±cols would skip past the end of a short row into the next
     *  group. Clamped to that row's own width instead. */
    const stepRow = (d: number) => {
      if (n === 0) return;
      if (at < 0) return moveTo(d > 0 ? 0 : n - 1);
      const id = ids[at];
      const row = laidOut.rowOf.get(id) ?? 0;
      const col = laidOut.rows[row].indexOf(id);
      const target = laidOut.rows[row + d];
      if (!target) return moveTo(d > 0 ? n - 1 : 0);
      const next = target[Math.min(col, target.length - 1)];
      moveTo(laidOut.indexOf.get(next) ?? at);
    };
    const step = (d: number) => moveTo(at >= 0 ? at + d : d > 0 ? 0 : n - 1);
    switch (e.key) {
      case "ArrowDown":
        stepRow(1);
        break;
      case "ArrowUp":
        stepRow(-1);
        break;
      case "ArrowRight":
        step(1);
        break;
      case "ArrowLeft":
        step(-1);
        break;
      case "PageDown":
        stepRow(pageRows);
        break;
      case "PageUp":
        stepRow(-pageRows);
        break;
      case "Home":
        moveTo(0);
        break;
      case "End":
        moveTo(n - 1);
        break;
      case " ":
        if (cursor == null) return;
        actOnPiece(cursor, { shift: e.shiftKey, ctrl });
        break;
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
        if (checked.size === 0) return;
        clearSelection();
        // Two-step Escape, as on the champion table: the first clears the
        // selection, and only the next one reaches whatever encloses the
        // grid (a dialog, a card panel) to close it.
        e.stopPropagation();
        break;
      case "ContextMenu":
      case "F10": {
        if (e.key === "F10" && !e.shiftKey) return;
        const at = cursorMenuAt(scrollElRef.current);
        if (cursor == null || !at) return;
        openContextAt(cursor, at);
        break;
      }
      default:
        return;
    }
    e.preventDefault();
  };

  // Spacers above/below the rendered window keep the scrollbar exact while
  // the slices themselves render in normal flow.
  const padTop = slices.length > 0 ? slices[0].top : 0;
  const lastSlice = slices[slices.length - 1];
  const padBottom = lastSlice
    ? Math.max(0, totalH - (lastSlice.top + (lastSlice.item.kind === "header" ? I.headerH : rowH)))
    : 0;

  return (
    <Stack spacing={CONTROLS.gap.toolbar} sx={fill ? FLEX_FILL : undefined}>
      {/* champ-table windowing: spacer above + visible slices in normal
          flow + spacer below — scrollHeight stays exact, nothing is
          absolutely positioned. */}
      <Box
        ref={attachScrollBox}
        // The pane is the FOCUSABLE thing (see `onPaneKeyDown`), exactly as
        // on the champion table: a click anywhere in it lands focus here, so
        // the arrow keys work right after a click, and Tab reaches the grid
        // without a mouse.
        tabIndex={0}
        onKeyDown={onPaneKeyDown}
        onScroll={(e) => setScroll({ key: listKey, top: (e.target as HTMLDivElement).scrollTop })}
        sx={{
          // Filling, it is the page's scroll box (`SCROLL_END`).
          ...(fill ? { ...FLEX_FILL, ...SCROLL_END } : { height: I.viewH }),
          overflow: "auto",
          ...(cursor != null ? PANE_SX_CURSOR : PANE_SX_NO_CURSOR),
        }}
      >
        {padTop > 0 && <Box sx={{ height: padTop }} />}
        {slices.map(({ item }) =>
          item.kind === "header" ? (
            /* The accordion header look (`FoldBar`); the slice keeps its
               fixed height, so the virtual maths stays one number. */
            <Box key={item.key} sx={{ height: I.headerH, pb: CONTROLS.gap.wrap }}>
              <FoldBar
                label={item.label}
                open={!item.collapsed}
                depth={item.depth}
                count={item.count}
                onToggle={(all) => toggleGroup(item.key, item.depth, all)}
                // Top level: every group. Nested: the subgroup it sits in.
                end={
                  item.depth === 0 ? (
                    <FoldAllButton allFolded={!anyExpanded} onToggle={toggleAll} />
                  ) : (
                    <FoldAllButton
                      allFolded={siblingsOf(item.key).every((k) => collapsed.has(k))}
                      onToggle={() => toggleSiblings(item.key)}
                    />
                  )
                }
                // A faction header names no set, so it wears no set art. Set
                // 0 DOES get one — `SetIcon` answers for "no set" with the
                // spider sprite, the same mark the set selectors show,
                // so a set header never goes bare.
                icon={item.set != null && <SetIcon setKindId={item.set} label={item.label} />}
                // A set header's hover is the set's bonus, as the Sets tab
                // tells it; a faction header has none.
                tip={setHover(item.set)}
              />
            </Box>
          ) : (
            <Box
              key={item.key}
              sx={{
                height: rowH,
                overflow: "hidden",
                display: "grid",
                // auto-fill (not the measured count): CSS decides how many
                // real columns fit, so a stale width estimate can only wrap
                // a card into the clipped zone for a moment — never shrink
                // cards unreadably.
                gridTemplateColumns: `repeat(auto-fill, minmax(min(${G.minW}px, 100%), 1fr))`,
                gap: `${I.gapPx}px`,
                alignItems: "start",
              }}
            >
              {item.cells.map((c) => (
                <GridCell
                  key={c.piece.id}
                  cell={c}
                  data={data}
                  heroOf={heroOf}
                  selected={checked.has(c.piece.id)}
                  cursor={c.piece.id === cursor}
                  onSelect={selectPiece}
                  onContext={openContextAt}
                  leaving={only.leaving.get(c.piece.id)}
                  onHold={only.hold}
                />
              ))}
            </Box>
          ),
        )}
        {padBottom > 0 && <Box sx={{ height: padBottom }} />}
      </Box>
      {/* select by tag (the header's checklist button, whose anchor arrives
          through the reported view) */}
      <SelectByMenu
        anchorEl={selectMenuAnchor}
        onClose={() => setSelectMenuAnchor(null)}
        verbs={verbs}
        sections={[{ heading: t("gearGrid.tags"), sets: namedSets }]}
        emptyLabel={t("gearGrid.noTagsYet")}
        isSelected={(id) => checked.has(id)}
        onSet={selectNamedSet}
      />

      {/* piece context menu: tagging + clear + the tag editor — the roster
          row menu's shape, over the selected pieces */}
      <RowMenu
        at={ctxMenu?.at ?? null}
        onClose={() => setCtxMenu(null)}
        heading={
          selection.length > 1
            ? t("sets.piecesCount", { count: selection.length })
            : t("gear.pieceMenu")
        }
        name={(() => {
          const piece =
            selection.length > 1 ? null : cells.find((c) => c.piece.id === ctxMenu?.id)?.piece;
          return piece ? pieceName(piece, t) : undefined;
        })()}
        change={[
          ...tagItems,
          <Divider key="tags-rule" />,
          ...tagVerbRows({
            t,
            onClear: () => {
              setCtxMenu(null);
              void clearTagsOf("gear", [...selection]);
            },
            onEdit: () => {
              setCtxMenu(null);
              setEditingTags(true);
            },
          }),
        ]}
      />
      {editingTags && (
        <EditTagsDialog
          tags={data.tags}
          onChange={onSaveTags}
          onClose={() => setEditingTags(false)}
        />
      )}
    </Stack>
  );
}

// Hoisted out of render (the roster's rule): an inline literal is a new
// identity per cell per scroll frame.
const CELL_SX = { cursor: "default", userSelect: "none" } as const;

/** One grid cell: skeleton for a painted frame, then the card (+ footer).
 *  The slice's fixed height clips any overflow — rows never shift. */
/** One card slot of the windowed grid. MEMOIZED: the grid re-renders on
 *  every scroll event (the window is React state fed by `onScroll`), and
 *  re-drawing every mounted piece card per wheel notch was the stutter.
 *  Every prop is a memoized record (`cell` comes
 *  from the host's memoized list through `flat`), a primitive, or one of the
 *  grid's `useCallback` handlers, so a scroll skips every card already on
 *  screen and draws only the row that just entered the window. */
const GridCell = memo(function GridCell({
  cell,
  data,
  heroOf,
  selected,
  cursor,
  onSelect,
  onContext,
  leaving,
  onHold,
}: {
  cell: GearCell;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  selected: boolean;
  /** The keyboard cursor sits here — the FOCUSED pane paints the ring on the
   *  card marked `data-cursor` (see `PANE_SX_CURSOR`). */
  cursor: boolean;
  onSelect: (id: number, e: React.MouseEvent) => void;
  onContext: (id: number, at: MenuAt) => void;
  /** Selected only: this card was unticked and is on its way out. */
  leaving?: Leaving;
  onHold: (id: number, paused: boolean) => void;
}) {
  const t = useT();
  const ready = useCardReady(cell.piece.id);
  if (!ready) return <CardSkeleton />;
  return (
    <LeavingFrame leaving={leaving} onHold={(p) => onHold(cell.piece.id, p)}>
      <Stack
        spacing={CONTROLS.gap.wrap}
        sx={CELL_SX}
        data-cursor={cursor ? "true" : undefined}
        onClick={(e) => onSelect(cell.piece.id, e)}
        {...rowMenuProps(pieceName(cell.piece, t), (at) => onContext(cell.piece.id, at))}
      >
        <PieceCard
          piece={cell.piece}
          real={cell.real}
          ceiling={cell.ceiling}
          data={data}
          heroOf={heroOf}
          selected={selected}
          sfcVerdict={cell.sfcVerdict}
          sfcNamesRule={cell.sfcNamesRule}
          sfcDimmed={cell.sfcDimmed}
          improveChance={cell.improveChance}
        />
        {cell.footer != null && (
          <Box sx={{ height: I.verdictH, overflow: "hidden" }}>{cell.footer}</Box>
        )}
      </Stack>
    </LeavingFrame>
  );
});
