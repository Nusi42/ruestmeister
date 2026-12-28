// Teams — champion pools with named gear snapshots (design, card
// save what a team wears (Champions page context menu, or "Add champions…"
// here), drift away freely, then restore the whole team through the existing
// preview→confirm equip pipeline. The page works offline from the account
// store — drift is computed against the last-synced equipped maps; only
// Equip needs the game.
//
// The detail is a CARD GRID, one member card in the champion hover plate's
// anatomy: identity header with the drift verdict, the 3×3 saved-gear map
// with its set icons, who wears the drifted gear right now (hover a holder:
// their slots light up on the map, and the holder gets the standard champion
// summary), and the saved | now stat columns — "saved" predicts what Equip
// would leave the champion at (restorable pieces swapped in, gone slots
// keeping their current gear). Cards are FIXED-HEIGHT and the grid windows
// on that pitch, the champ grid's own rule — a 300-member team must never
// mount 300 maps at once.
import { compareNames, nameWithCopy } from "../copyMarks";
import { teamSavedOf, useChampFaces, type SavedGearOf } from "../champFacesContext";
import { useColumnPages, useWindowShape } from "../responsive";
import { ChampFace, useChampMenuProps } from "../champFaceParts";
import { AheadSearchFields } from "../aheadSearchFields";
import { PlanFaceTeamContext } from "../champTile";
import { teamT } from "../planCopies";
import { inBattleNow } from "../inBattle";
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddRounded from "@mui/icons-material/AddRounded";
import CalculateOutlined from "@mui/icons-material/CalculateOutlined";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import AccountTreeRounded from "@mui/icons-material/AccountTreeRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import CheckRounded from "@mui/icons-material/CheckRounded";
import SwapHorizRounded from "@mui/icons-material/SwapHorizRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import ErrorRounded from "@mui/icons-material/ErrorRounded";
import PersonRemoveRounded from "@mui/icons-material/PersonRemoveRounded";
import SwitchAccountRounded from "@mui/icons-material/SwitchAccountRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import FormatListNumberedRounded from "@mui/icons-material/FormatListNumberedRounded";
import { DndContext, useDroppable, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  api,
  type ChampView,
  DEFAULT_UNNAMED_TEAMS_KEPT,
  uiMsgFromError,
  type HeroRow,
  type RosterChamp,
  type RosterDamageRow,
  type HeroBaseStats,
} from "../api";
import {
  BATTLE_FIGHT_TEAM_KEY,
  hasSessionState,
  nextFrame,
  peekSessionState,
  useSessionState,
  useStableCallback,
  type BattleFightTeam,
} from "../uiSession";
import { champKey, teamOnBoard } from "../kits";
import { type I18nKey, type TranslateFn, useFold, useListJoin, useT } from "../i18n";
import { copyName } from "../nameGen";
import { EquipPlanDialog } from "../equipPlan";
import {
  ValueMenuRow,
  BinIcon,
  AppDialog,
  CollectionHeader,
  collectionSummary,
  ColorDot,
  ColorField,
  FILL_HEIGHT,
  FilterBar,
  FLEX_FILL,
  FloatingNote,
  FRAMED,
  HoverCard,
  BackButton,
  IconLabel,
  PaneSplitter,
  Explainer,
  MenuRow,
  NameDialog,
  OptimizeMark,
  ReserveMark,
  ROUNDED,
  SCROLL_PANE,
  PANE_SX_CURSOR,
  PANE_SX_NO_CURSOR,
  listStepKey,
  SearchField,
  SectionTitle,
  StatGrid,
  ComparedValue,
  inTextField,
  TagLine,
  TRUNCATES,
  ELLIPSES,
  NoteText,
  Card,
  CountBadge,
  hoverMarks,
  UNNAMED_TEXT,
  useConfirm,
  useRenameKey,
  useNowMs,
  TruncatedText,
  whenLabel,
  MenuHint,
  MoreButton,
  FoldChevron,
  foldRows,
  useControlMenus,
  PickMenuHeading,
  SubmenuRow,
  RowMenu,
  SubmenuMark,
  menuUnder,
  rowMenuProps,
  type MenuAt,
  ViewTabs,
  EditLock,
  FlagTile,
  StatusBadge,
  useCutText,
  PickMenu,
  runCaretSx,
  runGroupSx,
  runPressSx,
  PageLoading,
  DragGhost,
  DropBin,
  TeamLockButton,
  markName,
  nameMarks,
  SCROLL_END,
  HeadBand,
  PHONE_GROWS,
  PickerSummary,
  ValueRow,
} from "../components";
import { nodeShotBytes, nodeShots, shotCaption, ShotButton } from "../shotButton";
import { TeamNameDialog } from "../teamNameDialog";
import {
  ChampSummary,
  GearMiniMap,
  PieceCard,
  SetLegend,
  savedSetsOf,
  wornSetsIndexed,
  type SlotMark,
} from "../optimizer/gearDetail";
import { ArtAvatar, ChampAvatar, factionLabel } from "../rosterPicker";
import { ChampAura, ChampIdentityIcons, useHeroAuras } from "../champIdentity";
import { type FilterDim, type FilterSection, useFilterSet } from "../filters/core";
import {
  CHAMP_CATALOG,
  CHAMP_DIMS,
  CHAMP_SECTIONS,
  type ChampFilterCtx,
  type ChampFilterRow,
  champFilterCtx,
  champQuery,
  champGearTags,
  champTags,
  rowFocusOf,
} from "../filters/champDims";
import { useSavedFilters } from "../filters/presets";
import { usePruneTagFilter } from "../filters/tagFilter";
import { type CountNoun, type Option, SetToggles } from "../filters/controls";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import {
  ChampSelectDialog,
  ChampViewButtons,
  ReplaceMemberDialog,
  viewFromConfig,
} from "../optimizer/champTable";
import {
  ChampGridCell,
  ChampTableHead,
  ChampTableRow,
  COLUMN_COUNT,
  SPACER_CELL_SX,
  TABLE_WIDTH,
  type ChampRowData,
} from "../optimizer/champRows";
import { presetOptimizerTeam } from "./OptimizerPage";
import {
  cueTeam,
  defaultGroupFor,
  entryOfKindFor,
  queueSession,
  reservesGear,
  SOLO,
  useQueueEpoch,
} from "../optimizer/queue";
import { useAccount } from "../optimizer/useAccount";
import { FightSeedMenu } from "../optimizer/fightSeed";
import { useMarkerLabel } from "../icons";
import {
  champIndex,
  type AccountData,
  addTeamMembers,
  champDisplayName,
  absentChampion,
  replaceTeamMember,
  teamMemberName,
  type AbsentMember,
  champDisplayShortName,
  defaultSettingsFor,
  teamHasOptimizerSetup,
  driftHolders,
  equipState,
  fmtStatValue,
  HP_AXIS,
  type Team,
  type TeamGearEntry,
  type Teams,
  type TeamVerdict,
  NO_TEAM_VERDICT,
  teamFromSquad,
  teamsWithClone,
  teamsWithNew,
  pieceIndex,
  splitTeamIds,
  addTeamGroup,
  deleteTeamGroup,
  groupTeamIds,
  firstTeamId,
  hasTeamSections,
  moveTeamGroup,
  foldTeamGroups,
  moveTeamTo,
  renameTeamGroup,
  UNGROUPED_GROUP,
  UNNAMED_GROUP,
  teamContestedPieces,
  type TeamEntryDrift,
  teamEntryDrift,
  savedPieceIndex,
  sheetEhp,
  teamStatPreview,
  teamVerdictsOf,
  driftedLabel,
  judgedOf,
  rosterRowOf,
  champRowOf,
  setName,
  type Tags,
  slotName,
  teamMemberIds,
  withTeamMembers,
  withTeamName,
  withTeamNote,
  teamMatches,
  STAT_LABELS,
  inStatOrder,
  type UiChampion,
  type UiPiece,
  EMPTY_TAGS,
  usedTags as usedTagsOf,
  auraClausesOf,
  visibleTagsOf,
  currentTotals,
  ignoreDefWith,
  teamEditable,
  forestFilterOf,
} from "../optimizer/model";
import { DamageValue, ROSTER_DAMAGE_TIP, useRosterDamage } from "../optimizer/rosterDamage";
import { Glyph } from "../glyphRegistry";
import {
  noteEditedPlan,
  rememberedRunOptions,
  pickPlay,
  usePressPick,
  runPlaysAhead,
  useApp,
  useBattleRun,
} from "../state";
import { teamEquipTargets } from "../teamEquip";
import { battlePatchOf, fieldTeam, moveMember, teamsAsPlansDoc } from "../teamFight";
import { exportTeam, importTeamFile, pickTeamFile } from "../teamFile";
import { TeamFace, type MemberFilter } from "../teamFace";
import { TeamNoteCard } from "../teamNoteCard";
import { teamAimedAtBirth } from "../optimizer/enemy";
import {
  BesideMoves,
  castOf,
  PlanApplyControls,
  PlanCopyChip,
  KIT_FILTER_FROM,
  PlanFace,
  type KitFilter,
  usePlanApply,
  type PlanApply,
} from "../planBoard";
import { withPlanState } from "../planHistory";
import { PlanUndoButtons, usePlanUndo } from "../planUndo";
import type { CopySources } from "../copyFromTeam";
import { RulesCopyChip, RulesFace, VerdictDot, rulesVerdict, useRulesTraces } from "../rulesBoard";
import { manualMark } from "../pageManual";
import { PlanManualButton } from "../planManual";
import { ModeGlyph } from "../modeTile";
import { useFightPreview } from "../fightPreview";
import type { FightPlace, FightWay, FieldedTeam, BattleRules, TeamBattle } from "../plans";
import { FLOATING_NOTE_MS, pulseLockMarks } from "../motion";
import {
  evaluatePlan,
  fieldSize,
  isArenaPlace,
  newTeamBattle,
  runPrePlay,
  teamPlanOf,
} from "../plans";
import { placeLabel } from "../fightPlace";
import { PlayAheadPanel } from "../playAheadPanel";
import {
  PlayingRunPresses,
  playWayRows,
  PrePlayMark,
  RunSettingFields,
  runStepWords,
  SearchStrip,
} from "../runConsole";
import { placeOfStageId } from "../fightPlace";
import {
  BOARD_AUTOSCROLL,
  SORTABLE_COLLISION,
  isBin,
  useBoardDnd,
  usePointerSortable,
} from "../dnd";
import { CONTROLS, DAMAGE_COLOR, EHP_COLOR, STAT_COLORS, NO_VALUE, TABULAR } from "../theme";
import { MenuIcon } from "../menuIcons";

const P = CONTROLS.teams;

/** Rows of cards the windowing keeps mounted beyond the viewport — cards are
 *  tall, so a small count already covers a flick (the champ grid's rule). */
const CARD_OVERSCAN = 2;

/** Where the member list's retained view lives. Named once: the state hook
 *  and the first-mount adoption guard must address the SAME key, or the seed
 *  re-runs on every return to the page and undoes the buttons. */
const VIEW_SESSION_KEY = "teamsMembers:view";

/** Why the saved column has no damage figure. The reading is a native probe of
 *  the skill on the gear she WEARS; there is none for gear she does not, and
 *  scaling the current number would state a figure the app cannot stand
 *  behind. A module-level table holds the catalog KEY; the card translates it
 *  where it renders. */
const NO_SAVED_DAMAGE: I18nKey = "teams.noSavedDamage";

/** One member row, resolved: the champion (null = left the account), how
 *  far she has drifted from the snapshot, and how many legend/holder LINES
 *  her card draws — heights are variadic (a nine-set, nine-holder snapshot
 *  is real) and the windowing derives them from this count, never from the
 *  DOM. */
type MemberRow = {
  heroId: number;
  champ: UiChampion | null;
  rosterRow: RosterChamp | null;
  /** Who she is, when she is not on this account (`Team.absent`). */
  absent: AbsentMember | null;
  /** The champion to DRAW: the owned copy, or — not on this account — her as
   *  the file had her (`absentChampion`). What is DONE to a member (equip,
   *  update, drift) reads `champ`, which only an owned copy has. */
  shown: UiChampion | null;
  name: string;
  entry: TeamGearEntry;
  drift: TeamEntryDrift | null;
  /** Set-legend lines + holder lines + her aura's clause lines under the
   *  card's map — everything the map column stacks, so the card's height
   *  budget (`cardHeightOf`) is honest. */
  lines: number;
};

/** How often the page asks whether the game is in a battle. */
const BATTLE_POLL_MS = 2000;

/** The champion types on OUR side of the battle the game is fighting now;
 *  null when it is in none. Handed out as one array until the squad
 *  changes, never a fresh one per poll. `in_battle` costs the game nothing;
 *  the board (`battle_state`) is a walk of it, so it is read once a battle.
 *  ponytail: two battles with no poll between them keep the first squad. */
function useBattleInProgress(): number[] | null {
  const [squad, setSquad] = useState("");
  useEffect(() => {
    let alive = true;
    let read = false;
    const ask = async () => {
      const on = await inBattleNow();
      if (!on) {
        read = false;
        if (alive) setSquad("");
        return;
      }
      if (read) return;
      const b = await api.battleState().catch(() => null);
      const ours = b?.in_battle ? b.teams.find((tm) => tm.is_player)?.units : undefined;
      if (!alive || !ours?.length) return;
      read = true;
      setSquad(ours.map((u) => u.type_id).join(","));
    };
    void ask();
    const id = setInterval(() => void ask(), BATTLE_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return useMemo(() => (squad ? squad.split(",").map(Number) : null), [squad]);
}

/** The card height a member needs, from its own content counts (px). */
export function cardHeightOf(row: MemberRow): number {
  return P.cardBase + Math.max(P.cardStats, P.cardMap + row.lines * P.cardLine);
}

/** One member's ROW height in a given view. The CARD is variadic — it grows
 *  with the set legend and the holder chips it has to show — while the grid
 *  tile and the table row are fixed, which is exactly what makes them
 *  scannable. The windowing walks per-row maxima either way, so one function
 *  answers for all three. */
function memberBoxH(row: MemberRow, view: ChampView): number {
  // The table's pitch is the CHAMPION TABLE's own row height, not a number of
  // this page's: the rows ARE that table's rows, and the spacers have to
  // reserve exactly what they occupy.
  return view === "card" ? cardHeightOf(row) : view === "grid" ? P.tileH : CONTROLS.champTable.row;
}

/** A view's COLUMN width (px), or null for the table — whose rows span the
 *  whole pane, so it is always ONE column and has no width to divide by. */
function memberBoxW(view: ChampView): number | null {
  // A card's least width is what its gear and
  // its stats need side by side, so a mid-size pane takes two, not one with a
  // band of nothing between them.
  const card = P.gearCardMinW;
  return view === "card" ? card : view === "grid" ? P.tileW : null;
}

/** The GAP between rows in a given view (px). The two cell views are CSS
 *  grids and really do put `cardGap` between their rows; the table's rows are
 *  `<TableRow>`s that abut, so its pitch is the row height alone. Adding the
 *  gap there made the spacers reserve 10px per row that nothing draws — the
 *  scrollbar overstated the list and its last members fell off the end. */
function memberBoxGap(view: ChampView): number {
  return view === "table" ? 0 : P.cardGap;
}

export function memberRows(
  team: Team,
  champById: Map<number, UiChampion>,
  heroOf: (typeId: number) => HeroRow | undefined,
  pieceById: Map<number, UiPiece>,
  /** Her own aura by champion TYPE (`useHeroAuras`) — one line per clause
   *  at the foot of the map column, so it is counted here. */
  auras: Map<number, HeroBaseStats | null>,
  t: TranslateFn,
): MemberRow[] {
  return Object.entries(team.entries)
    .map(([key, entry]) => {
      const heroId = Number(key);
      const champ = champById.get(heroId) ?? null;
      const shown = champ ?? absentChampion(heroId, team);
      const rosterRow = shown ? rosterRowOf(shown, heroOf) : null;
      const drift = champ ? teamEntryDrift(entry, champ, pieceById) : null;
      const lines =
        savedSetsOf(shown, entry, pieceById).length +
        (drift ? driftHolders(entry, drift, pieceById).length : 0) +
        (shown ? auraClausesOf(auras.get(shown.typeId)).length : 0);
      const absent = team.absent[key] ?? null;
      return {
        heroId,
        champ,
        rosterRow,
        absent,
        shown,
        // ONE spelling of a member's name (`teamMemberName`), so her card,
        // her face and the Replace dialog never call her two things.
        name:
          (!absent && rosterRow?.name && nameWithCopy(rosterRow.name, rosterRow)) ||
          teamMemberName(team, heroId, champ ?? undefined, heroOf, t),
        entry,
        drift,
        lines,
      };
    })
    .sort((a, b) => compareNames(a.name, b.name));
}

/** The team-local filter facet: how a member relates to her snapshot. */
type GearState = "drifted" | "empty" | "gone" | "insync";

/**
 * ONE vocabulary for a member's gear state: the icon
 * and colour the champion cards show, and the same icon beside the filter's
 * words — so the glyph on a card and the row in the filter are learned once.
 * A card is the compact surface and shows the glyph ALONE, named on hover;
 * the filter keeps its label, because a filter row has to be readable cold.
 */
const GEAR_STATE_ART: Record<
  GearState,
  { icon: typeof CheckRounded; color: "success" | "warning" | "error" }
> = {
  // In sync is the nothing-to-do state, so it is the quietest mark on the
  // card: a bare green tick, not a black tick on a filled green disc.
  // The disc gave "all fine" the same pull as the two
  // states that actually want a decision, and a wall of them read as noise.
  // Drifted and gone keep their solid shapes — those are worth the weight.
  insync: { icon: CheckRounded, color: "success" },
  drifted: { icon: SwapHorizRounded, color: "warning" },
  // Empty is gone's own sign in its lighter form: the same trouble, less of it.
  empty: { icon: ErrorOutlineRounded, color: "warning" },
  gone: { icon: ErrorRounded, color: "error" },
};

/** The filter's label: the card's glyph, then the words. Same icon and colour
 *  in both places, so the green tick on a row and this option are one idea. */
function gearStateLabel(state: GearState, text: string) {
  const { icon: Icon, color } = GEAR_STATE_ART[state];
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <Icon color={color} fontSize="small" />
      <span>{text}</span>
    </Stack>
  );
}

/** The plain words per state — the filter CHIP is text, so the label's JSX
 *  cannot be its source (`String(<jsx>)` is "[object Object]"). The table
 *  holds catalog KEYS; every reader translates where it renders.
 *
 *  `mid` is the chip's voice: English lowers the first letter mid-sentence,
 *  which is an English rule and therefore a key of its own rather than a
 *  `.toLowerCase()` in code. */
const GEAR_STATE_TEXT: Record<GearState, { label: I18nKey; mid: I18nKey; tip: I18nKey }> = {
  drifted: {
    label: "teams.stateDrifted",
    mid: "teams.stateDriftedMid",
    tip: "teams.stateDriftedTip",
  },
  empty: { label: "teams.stateEmpty", mid: "teams.stateEmptyMid", tip: "teams.stateEmptyTip" },
  gone: { label: "teams.stateGone", mid: "teams.stateGoneMid", tip: "teams.stateGoneTip" },
  insync: {
    label: "teams.stateInSync",
    mid: "teams.stateInSyncMid",
    tip: "teams.stateInSyncTip",
  },
};

const GEAR_STATE_ALL: readonly GearState[] = ["drifted", "empty", "gone", "insync"];

/** What the member controls count — the plural catalog key. */
const CHAMP_NOUN: CountNoun = "noun.champions";

/** The filter's options, in the order they read. Built with `t` because a
 *  filter row has to be readable cold — the toggle carries its words. */
function gearStateOptions(t: TranslateFn): readonly Option<GearState>[] {
  return GEAR_STATE_ALL.map((value) => ({
    value,
    label: gearStateLabel(value, t(GEAR_STATE_TEXT[value].label)),
    tip: t(GEAR_STATE_TEXT[value].tip),
  }));
}

/** The one state a member's card reports: the worst thing true of her, since
 *  a champion missing a piece is not also "merely drifted". */
function worstGearState(drift: TeamEntryDrift): GearState {
  if (drift.gone.length > 0) return "gone";
  if (drift.empty.length > 0) return "empty";
  if (drift.drifted.length > 0) return "drifted";
  return "insync";
}

/** Green / amber / red, named and COUNTED on hover — the counts the badges
 *  used to spell out live here now. */
export function GearStateGlyph({ drift }: { drift: TeamEntryDrift }) {
  const t = useT();
  const join = useListJoin();
  const state = worstGearState(drift);
  const { icon: Icon, color } = GEAR_STATE_ART[state];
  const label =
    state === "gone"
      ? t("teams.gonePieces", { count: drift.gone.length })
      : state === "empty"
        ? t("teams.emptySlots", { count: drift.empty.length })
        : state === "drifted"
          ? t("teams.driftedSlots", { count: drift.drifted.length })
          : t("teams.stateInSync");
  const tip =
    state === "empty"
      ? t("teams.emptySlotsTip", { slots: join(drift.empty.map(slotName)) })
      : t(GEAR_STATE_TEXT[state].tip);
  return (
    <IconLabel label={label} detail={tip}>
      {/* The glyph carries the state in COLOUR, so it needs the words in the
          accessibility tree too — a screen reader (and a test) must be able
          to read what green means without hovering. `titleAccess` is the door
          for that: MUI marks an SvgIcon aria-hidden unless it is given, so a
          bare aria-label here would never reach the tree. */}
      <Icon
        color={color}
        fontSize="small"
        titleAccess={label}
        sx={{ display: "block" }}
        {...manualMark(GEAR_STATE_TEXT[state].label)}
      />
    </IconLabel>
  );
}

/**
 * The rail row's ONE trailing cell: the team's size and its drift verdict as
 * a single number.
 *
 * A team is nearly always wholly drifted or not drifted at all, so the COUNT
 * carries the verdict — amber when every judgeable member has drifted, plain
 * text when they are all as saved — and neither case spends a glyph on saying
 * what its colour already says. Only the mixed team writes two numbers,
 * "2 (5)", the drifted ones over the size. The words ride on the hover, which
 * is also where a reader who cannot see amber gets them.
 *
 * Pieces GONE keep their own red ✕: that is a saved piece off the account,
 * not gear worn elsewhere, and it is the one state worth interrupting the
 * scan for. Slots the saved gear leaves EMPTY come next, under the
 * sign the member's card shows.
 *
 * The denominator is `members - missing`, never `members`: a member whose
 * champion left the account has no drift to judge — `teamVerdictOf` skips
 * her — so counting her in the total both hid the "all drifted" verdict
 * (four of four drifted on a five-member team read as "4 of 5") and let a
 * team of nothing but sold champions claim it was wearing its saved gear.
 * When NOTHING is judgeable the cell says so rather than inventing a verdict.
 */
function RailVerdictCell({ v }: { v: TeamVerdict }) {
  const t = useT();
  if (v.gone > 0 || v.empty > 0) {
    const gone = v.gone > 0;
    const label = gone
      ? t("teams.gonePieces", { count: v.gone })
      : t("teams.emptySlots", { count: v.empty });
    return (
      <IconLabel label={label}>
        <Typography
          variant="hint"
          aria-label={label}
          sx={{ color: gone ? "error.main" : "warning.main", ...TABULAR }}
        >
          {gone ? (
            `${v.gone}✕`
          ) : (
            <Stack component="span" direction="row" sx={{ alignItems: "center" }}>
              {v.empty}
              <ErrorOutlineRounded fontSize="inherit" />
            </Stack>
          )}
        </Typography>
      </IconLabel>
    );
  }
  if (v.members === 0) return <Typography variant="hint">{NO_VALUE}</Typography>;
  // The members whose drift the account can actually answer for.
  const judged = judgedOf(v);
  const mixed = v.drifted > 0 && v.drifted < judged;
  const label =
    judged === 0
      ? t("teams.railNoneHere", { count: v.members })
      : v.drifted > 0
        ? driftedLabel(t, v)
        : t("teams.railMembers", { count: judged, state: t("teams.stateInSyncMid") });
  // A team that is partly here says so on the same hover: the number the cell
  // shows is the judgeable total, so the missing members have to be accounted
  // for somewhere or the count reads as the team's whole size.
  const detail =
    v.missing > 0 && judged > 0
      ? t("teams.railSomeNotHere", { count: v.missing, total: v.members })
      : undefined;
  return (
    <IconLabel label={label} detail={detail}>
      <Typography
        variant="hint"
        aria-label={label}
        sx={{
          ...TABULAR,
          ...(v.drifted > 0 ? { color: "warning.main" } : {}),
        }}
      >
        {mixed ? t("teams.railMixedCount", { count: v.drifted, total: judged }) : judged}
      </Typography>
    </IconLabel>
  );
}

function gearStateOf(drift: TeamEntryDrift): Set<GearState> {
  const out = new Set<GearState>();
  if (drift.drifted.length > 0) out.add("drifted");
  if (drift.empty.length > 0) out.add("empty");
  if (drift.gone.length > 0) out.add("gone");
  if (drift.inSync) out.add("insync");
  return out;
}

/** Names a contested piece the way the user sees gear: its set and slot
 *  ("Lifesteal Chestplate"). Ids are an implementation detail nobody
 *  recognises, and the level is not what tells two pieces apart here — the
 *  dialog draws the real card, which carries the numbers. A snapshot may
 *  outlive its piece, and then the slot it was saved in is all that is left
 *  to say (the first claimant records it). */
export function pieceLabelOf(
  team: Team,
  pieceById: Map<number, UiPiece>,
  pieceId: number,
  t: TranslateFn,
): string {
  const piece = pieceById.get(pieceId);
  // The set and slot are the GAME's own words (SSOT #1) — not ours to
  // translate, so this pair is a join rather than a catalog sentence.
  if (piece) return `${setName(piece.set, t)} ${slotName(piece.slot)}`;
  for (const entry of Object.values(team.entries)) {
    for (const [slot, id] of Object.entries(entry.gear)) {
      if (id === pieceId) return t("teams.pieceGoneInSlot", { slot: slotName(Number(slot)) });
    }
  }
  return t("teams.unknownPiece");
}

/** One contested piece, and the champions claiming it. Holds its own pick so
 *  the choice is live inside the confirm dialog (which resolves a boolean —
 *  the picks travel in the map the caller passed in). */
function ContestedPiecePick({
  piece,
  label,
  data,
  heroOf,
  heroes,
  heroName,
  defaultHeroId,
  onPick,
}: {
  /** The real piece, when it is still on the account — then the choice is
   *  made against the gear itself, drawn exactly as everywhere else. */
  piece: UiPiece | null;
  /** Fallback naming for a piece the snapshot outlived. */
  label: string;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  heroes: number[];
  heroName: (id: number) => string;
  defaultHeroId: number;
  onPick: (heroId: number) => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState(defaultHeroId);
  return (
    <Stack spacing={0.5}>
      {piece ? (
        <PieceCard piece={piece} data={data} heroOf={heroOf} />
      ) : (
        // Gone from the account: there is no card to draw, so the slot it was
        // saved in is what names it.
        <Typography variant="hint">{label}</Typography>
      )}
      <ValueRow
        bare
        label={t("teams.contestedKeeper")}
        value={String(picked)}
        onChange={(v) => {
          // Pressing the keeper again changes nothing (ValueRow ignores a
          // re-press): a piece must still belong to somebody.
          const next = Number(v);
          setPicked(next);
          onPick(next);
        }}
        options={heroes.map((heroId) => ({ value: String(heroId), label: heroName(heroId) }))}
      />
    </Stack>
  );
}

/** What the member filter sees: the shared champion row plus her drift. */
type MemberFilterRow = ChampFilterRow & { drift: TeamEntryDrift };

/** The filter's three gear states, each with the mark a member's card shows. */
export function GearStateToggles(props: {
  value: Set<GearState>;
  onChange: (v: Set<GearState>) => void;
  counts: Parameters<typeof SetToggles<GearState>>[0]["counts"];
}) {
  const t = useT();
  return (
    <SetToggles options={gearStateOptions(t)} all={GEAR_STATE_ALL} noun={CHAMP_NOUN} {...props} />
  );
}

/** This page's own dimension on the shared champion catalog: how each member
 *  relates to her snapshot.
 *
 *  A dimension is a module constant and cannot call a hook, so every callback
 *  that writes words takes `t` off the CONTEXT the page (a component) built —
 *  the same door every shared champion dimension uses. */
const memberGearState: FilterDim<MemberFilterRow, Set<GearState>, ChampFilterCtx> = {
  id: "gear",
  section: "gear",
  defaultValue: new Set(),
  optionKey: (r) => [...gearStateOf(r.drift)],
  predicate: (v) =>
    v.size === 0
      ? null
      : (r) => {
          const states = gearStateOf(r.drift);
          return [...v].some((s) => states.has(s));
        },
  chip: (v, { t }) =>
    GEAR_STATE_ALL.filter((s) => v.has(s))
      .map((s) => t(GEAR_STATE_TEXT[s].mid))
      .join(" · "),
  Control: ({ value, onChange, counts }) => (
    <GearStateToggles value={value} onChange={onChange} counts={counts} />
  ),
};

const MEMBER_DIMS = [...CHAMP_DIMS, memberGearState] as const;

/** The shared champion sections plus this page's own. A section NAMES its
 *  catalog key — the panel is what translates it, so the table stays a
 *  module constant. */
const MEMBER_SECTIONS: readonly FilterSection[] = [
  ...CHAMP_SECTIONS,
  { id: "gear", label: "teams.sectionGear" },
];

// ---------------------------------------------------------------------------
// one member card
// ---------------------------------------------------------------------------

/** Runs one async confirm and clears the pending id when it settles. It
 *  exists so the ask can be fired from a place a hook cannot be written:
 *  the page declares its asks below an early return, and mounting a child
 *  is how a render there gets an effect at all. Keyed by the member, so
 *  asking about a second one is a fresh mount rather than a no-op. */
function ConfirmRunner({ run, onDone }: { run: () => Promise<void>; onDone: () => void }) {
  const firedRef = useRef(false);
  useEffect(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    void run().finally(onDone);
  }, [run, onDone]);
  return null;
}

/** One member as a TILE — the roster grid's OWN cell (`ChampGridCell`) with
 *  the gear state hung under its name band. The two grids are the same cell:
 *  a member is a champion, and only the state glyph is particular to a saved
 *  team. */
const MemberTile = memo(function MemberTile({
  row,
  saved,
  data,
  heroOf,
}: {
  row: MemberRow;
  /** The team's saved gear for her — her hover card shows it. */
  saved: SavedGearOf | null;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const menu = useChampMenuProps(row.champ, row.name);
  if (!row.rosterRow) return null;
  const tile = (
    <ChampGridCell
      row={row.rosterRow}
      champ={row.shown ?? undefined}
      height={P.tileH}
      footer={
        // A RESERVED line, drawn whether or not she has a state, so a tile
        // with one and a tile without keep the same box.
        <Box sx={{ height: P.tileState, display: "flex", alignItems: "center" }}>
          {row.drift && <GearStateGlyph drift={row.drift} />}
        </Box>
      }
    />
  );
  return row.shown ? (
    <HoverCard
      content={<ChampSummary champ={row.shown} data={data} heroOf={heroOf} saved={saved} />}
    >
      <Box {...menu}>{tile}</Box>
    </HoverCard>
  ) : (
    tile
  );
});

/** A member as the CHAMPION-TABLE row every other champion list draws
 *  (`champRows.tsx`) — same columns, same widths, same hover, same identity
 *  cell. The Teams screen adds ONE column of its own on the end: the gear
 *  state, which is the only thing about a member a roster row cannot say.
 *
 *  A hand-rolled strip lived here first and was the wrong answer: it repeated
 *  the row's identity cell badly and offered none of its columns. */
function memberRowData(
  row: MemberRow,
  pieceById: Map<number, UiPiece>,
  tags: Tags | null,
  assumedIgnoreDef: number,
  damage?: RosterDamageRow,
): ChampRowData | null {
  if (!row.rosterRow) return null;
  const totals = row.shown ? currentTotals(row.shown) : null;
  // COMPLETED sets only, exactly as the roster table counts them: the sets she
  // WEARS now, so the row answers the same question in both places. The saved
  // snapshot's own sets are the card's business.
  const sets = row.shown ? wornSetsIndexed(row.shown, pieceById) : [];
  return {
    row: row.rosterRow,
    champ: row.shown ?? undefined,
    totals,
    isAlt: false,
    sets,
    ehpVal: totals ? sheetEhp(totals, assumedIgnoreDef) : null,
    igdef: row.shown ? ignoreDefWith(row.shown.ignoreDefOther, sets) : null,
    hasGear: row.champ ? Object.keys(row.champ.equipped).length > 0 : false,
    tags: tags ? visibleTagsOf(tags, "champions", row.heroId) : [],
    damage,
  };
}

/** One holder of a member's drifted pieces: her face and her short name
 *  (clamped to two lines) with how many pieces, or the vault. ONE plate:
 * her champion card, or what the vault means — and
 *  while the name is cut, the plate leads with it in full. */
function HolderChip({
  text,
  champ,
  heroOf,
  onLit,
}: {
  text: string;
  champ: UiChampion | undefined;
  heroOf: (typeId: number) => HeroRow | undefined;
  onLit: (on: boolean) => void;
}) {
  const t = useT();
  const { measure: measureName, cut: nameCut } = useCutText();
  return champ ? (
    <ChampFace
      champ={champ}
      name={text}
      // Who holds the pieces now: her current state.
      source={{ k: "copy", heroId: champ.id }}
      // The cut name in full, on its own plate over her card.
      info={nameCut ? <Typography variant="label">{text}</Typography> : undefined}
    >
      <Stack
        direction="row"
        spacing={CONTROLS.gap.wrap}
        sx={{ alignItems: "center" }}
        onMouseEnter={() => onLit(true)}
        onMouseLeave={() => onLit(false)}
      >
        <ChampAvatar champ={rosterRowOf(champ, heroOf)} size={P.holderAvatar} />
        <Typography
          ref={measureName}
          variant="hint"
          component="div"
          sx={{
            display: "-webkit-box",
            // Deprecated, yet `-webkit-line-clamp` needs it: no engine clamps without it.
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 2,
            overflow: "hidden",
            minWidth: 0,
          }}
        >
          {text}
        </Typography>
      </Stack>
    </ChampFace>
  ) : (
    <IconLabel
      label={nameCut ? text : t("teams.vaultHolderTip")}
      detail={nameCut ? t("teams.vaultHolderTip") : undefined}
    >
      <Stack
        direction="row"
        spacing={CONTROLS.gap.wrap}
        sx={{ alignItems: "center" }}
        onMouseEnter={() => onLit(true)}
        onMouseLeave={() => onLit(false)}
      >
        <Inventory2Outlined sx={{ fontSize: P.holderAvatar, color: "text.secondary" }} />
        <Typography
          ref={measureName}
          variant="hint"
          component="div"
          sx={{
            display: "-webkit-box",
            // Deprecated, yet `-webkit-line-clamp` needs it: no engine clamps without it.
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 2,
            overflow: "hidden",
            minWidth: 0,
          }}
        >
          {text}
        </Typography>
      </Stack>
    </IconLabel>
  );
}

/** The team heading's presses: Play with its battle modes, then what the
 *  team's gear and its place in the Optimizer's queue need. */
export function TeamPresses(p: {
  /** The run's own presses while this team plays; null = Play. */
  playing: ReactNode;
  /** The battle mode Play uses; null = the team cannot fight. */
  way: FightWay | null;
  /** The press pre-plays its battle (`PrePlayMark`). */
  prePlay: boolean;
  playWhy?: string;
  playTip?: string;
  onPlay: () => void;
  /** Opens the battle modes, on the press they belong to. */
  onWays: (at: HTMLElement | null) => void;
  onOptimize: () => void;
  inQueue: boolean;
  queueBlocked: boolean;
  queueHint?: string;
  onQueue: () => void;
  equipWhy?: string;
  onEquip: () => void;
  locked: boolean;
  onLock: () => void;
  onMenu: (at: MenuAt) => void;
  /** A phone's header — Play and the ⋯
   *  only; the team's menu carries the rest (Equip team included). */
  compact?: boolean;
}) {
  const t = useT();
  return (
    <>
      {/* PLAY is the primary press: open the
          place, field the champions, start. It names the way it plays,
          and its caret picks that way. */}
      <Box sx={{ ...runGroupSx(), ...(p.compact && { flexShrink: 0 }) }}>
        {p.playing ?? (
          <>
            <Explainer wrap tip={p.playWhy ?? p.playTip}>
              <span style={{ display: "flex" }}>
                <Button
                  // Its words follow the team's way; tests find it by this.
                  data-testid="play-press"
                  {...manualMark("teams.play")}
                  variant="primary"
                  startIcon={<PlayArrowRounded />}
                  disabled={p.playWhy != null}
                  onClick={p.onPlay}
                  sx={p.way ? runPressSx(false) : undefined}
                >
                  {p.way ? t(`teamFight.${p.way}`) : t("teams.play")}
                  <PrePlayMark on={p.prePlay} />
                </Button>
              </span>
            </Explainer>
            {p.way && (
              <IconLabel label={t("battleRun.otherWays")}>
                <Button
                  variant="primary"
                  aria-label={t("battleRun.otherWays")}
                  onClick={(e) => p.onWays(e.currentTarget.parentElement)}
                  sx={runCaretSx(p.playWhy != null)}
                >
                  <ArrowDropDownRounded fontSize="small" />
                </Button>
              </IconLabel>
            )}
          </>
        )}
      </Box>
      {!p.compact && (
        <>
          <Explainer wrap tip={t("teams.optimizeHint", { slot: t("status.optimizer") })}>
            <span>
              <Button startIcon={<OptimizeMark />} onClick={p.onOptimize}>
                {t("teams.optimize")}
              </Button>
            </span>
          </Explainer>
          <Explainer wrap tip={p.queueHint}>
            <span>
              <Button disabled={p.queueBlocked} startIcon={<ReserveMark />} onClick={p.onQueue}>
                {p.inQueue ? t("teams.queued") : t("teams.queue")}
              </Button>
            </span>
          </Explainer>
          {/* Equipping is what a reserving team is FOR — it puts the saved
          gear back on the champions, and changes nothing about the
          team. Not gated. */}
          <Explainer wrap tip={p.equipWhy}>
            <span>
              <Button disabled={p.equipWhy != null} onClick={p.onEquip}>
                {t("teams.equipTeam")}
              </Button>
            </span>
          </Explainer>
          {/* The lock, next to the actions it governs. */}
          <TeamLockButton locked={p.locked} onToggle={p.onLock} />
        </>
      )}
      {/* The ⋯ ends its line, also the line the presses wrap onto: on one
          line the heading's spacer takes the room first. */}
      <Box sx={{ ml: "auto", display: "flex" }}>
        <MoreButton onOpen={p.onMenu} />
      </Box>
    </>
  );
}

/** Re-freezes every member's saved gear onto what they wear now. */
export function UpdateAllButton(props: { why?: string; disabled: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <Explainer wrap tip={props.why}>
      <span>
        <Button disabled={props.disabled} onClick={props.onClick}>
          {t("teams.resaveAll")}
        </Button>
      </span>
    </Explainer>
  );
}

/** Two members were saved with one piece. ONE line, ellipsed: the list grows
 *  with every clash, and a warning that wraps to four lines pushes the roster
 *  off screen. The hover unrolls it, and Resolve beside it is the answer. */
export function ContestedAlert(props: { what: string; onResolve: () => void }) {
  const t = useT();
  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" onClick={props.onResolve}>
          {t("teams.contestedAction")}
        </Button>
      }
      sx={{ "& .MuiAlert-message": { ...TRUNCATES, overflow: "hidden" } }}
    >
      <TruncatedText variant="body" text={t("teams.contestedWarning", { what: props.what })} />
    </Alert>
  );
}

export const MemberCard = memo(function MemberCard({
  row,
  height,
  data,
  heroOf,
  pieceById,
  champById,
  online,
  assumedIgnoreDef,
  damageRow,
  aura,
  onApply,
  onUpdate,
  onRemove,
  onReplace,
  lockedWhy,
}: {
  row: MemberRow;
  /** The GRID ROW's height (tallest member in it) — every card in a row
   *  shares one bottom edge; the body flexes, the footer pins to it. */
  height: number;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  pieceById: Map<number, UiPiece>;
  champById: Map<number, UiChampion>;
  online: boolean;
  /** The attacker eHP is read against (Settings → Champion stats), so this
   *  card and the Champions table state one number for one champion. */
  assumedIgnoreDef: number;
  /** THIS champion's damage reading, not the whole map — the card is memo'd,
   *  and handing it the map would re-render every card in the team when the
   *  sweep lands. Undefined = no reading for her (see `NO_ROSTER_DAMAGE`). */
  damageRow?: RosterDamageRow;
  /** Her own aura sheet (by type, from the page's `useHeroAuras`) — drawn
   *  at the foot of the map column. Null/undefined = none or not landed. */
  aura?: HeroBaseStats | null;
  onApply: (heroId: number) => void;
  /** Re-freeze this member's snapshot onto the gear she wears now. Asks
   *  first — it overwrites a saved thing. */
  onUpdate: (heroId: number) => void;
  /** Drop this member from the team. Asks first. */
  onRemove: (heroId: number) => void;
  /** Somebody else takes her place, and her optimizer setup. */
  onReplace: (heroId: number) => void;
  /** Why Update and Remove are dead — set when the team is LOCKED. Equip
   *  stays live: it moves gear in the GAME onto what the team already
   *  saved, which is the one thing a lock is not about. */
  lockedWhy?: string;
}) {
  const t = useT();
  const nowMs = useNowMs();
  // The holder the pointer rests on lights its slots up on the map.
  const [lit, setLit] = useState<Set<number> | null>(null);
  const { entry, drift } = row;
  // Visible tags only — the same rule as every other champion surface.
  const tags = visibleTagsOf(data.tags, "champions", row.heroId);

  const champName = useCallback(
    (heroId: number) => champDisplayName(champById.get(heroId), heroOf, t),
    [champById, heroOf, t],
  );

  const marks = useMemo(() => {
    const out = new Map<number, SlotMark>();
    if (!drift) return out;
    for (const slot of drift.drifted) {
      const saved = entry.gear[String(slot)];
      const owner = pieceById.get(saved)?.owner;
      const from = owner == null ? t("teams.theVaultMid") : champName(owner);
      out.set(slot, {
        badge: "→",
        tone: "info",
        pending: true,
        tip: t("teams.markApplyFrom", { slot: slotName(slot), holder: from }),
      });
    }
    for (const slot of drift.gone) {
      out.set(slot, {
        badge: "✕",
        tone: "bad",
        tip: t("teams.markGone", {
          slot: slotName(slot),
        }),
      });
    }
    for (const slot of drift.empty) {
      out.set(slot, {
        badge: "○",
        tone: "warn",
        tip: t("teams.markEmpty", { slot: slotName(slot) }),
      });
    }
    return out;
  }, [drift, entry, pieceById, champName, t]);

  // The build AS SAVED — a sold piece as last seen — built once: the sets,
  // the stat preview and the map (under its ✕) all read it.
  const savedPieces = useMemo(() => savedPieceIndex(entry, pieceById), [entry, pieceById]);
  const sets = useMemo(
    () => savedSetsOf(row.shown, entry, savedPieces),
    [row.shown, entry, savedPieces],
  );
  const holders = useMemo(
    () =>
      (drift ? driftHolders(entry, drift, pieceById) : []).map((h) => ({
        ...h,
        slotSet: new Set(h.slots),
      })),
    [entry, drift, pieceById],
  );
  const preview = useMemo(
    () => (row.shown ? teamStatPreview(row.shown, entry, savedPieces) : null),
    [row.shown, entry, savedPieces],
  );

  // Same reading the Champions table's eHP column uses, against the same
  // assumed attacker (Settings → Champion stats) — the two surfaces must not
  // state different eHPs for one champion.
  const ehpOf = (totals: number[]) => sheetEhp(totals, assumedIgnoreDef);
  // SAVED | NOW, saved first — beside the map, which shows the saved gear
  // — BOTH always drawn (an in-sync card repeats
  // itself in grey), so every card's grid keeps one shape and nothing reads
  // misaligned across the row. Each value is green or red against the other
  // (`ComparedValue`); the columns are named by `StatGrid`'s heads.
  const statRows = preview
    ? inStatOrder(STAT_LABELS).map(([axis, label]) => {
        const fmt = (v: number) => fmtStatValue(axis, v);
        return {
          key: String(axis),
          label: (
            <Box component="span" sx={{ color: STAT_COLORS[axis] }}>
              {label}
            </Box>
          ),
          value: <ComparedValue value={preview.saved[axis]} other={preview.now[axis]} fmt={fmt} />,
          value2: <ComparedValue value={preview.now[axis]} other={preview.saved[axis]} fmt={fmt} />,
        };
      })
    : [];

  /**
   * The two DERIVED readings the Champions table carries, on the same card:
   * how much she takes, and how hard she hits.
   *
   * They answer the question this screen exists for — "is the saved gear
   * better than what she wears?" — which eight raw axes only imply. eHP is
   * computed for BOTH columns, so the saved one predicts what Equip would
   * leave her at, exactly as the stat rows above do.
   *
   * DAMAGE fills the now column only, and says so with a dash rather than a
   * repeat: it is a native probe of the skill on the gear she WEARS, and no
   * such reading exists for gear she is not wearing. Guessing it by scaling
   * the current number would state a figure the app cannot stand behind.
   */
  const ehpFmt = (v: number) => fmtStatValue(HP_AXIS, v);
  const derivedRows =
    preview == null
      ? []
      : [
          {
            key: "ehp",
            label: (
              <Box component="span" sx={{ color: EHP_COLOR }}>
                {t("teams.ehp")}
              </Box>
            ),
            value: (
              <ComparedValue value={ehpOf(preview.saved)} other={ehpOf(preview.now)} fmt={ehpFmt} />
            ),
            value2: (
              <ComparedValue value={ehpOf(preview.now)} other={ehpOf(preview.saved)} fmt={ehpFmt} />
            ),
          },
          {
            key: "damage",
            label: (
              <Box component="span" sx={{ color: DAMAGE_COLOR }}>
                {t("teams.damage")}
              </Box>
            ),
            // The saved column stays a dash: see above — there is no reading
            // for gear she is not wearing, and the grid needs every row to
            // carry both values or it tears.
            value: (
              <Explainer wrap tip={t(NO_SAVED_DAMAGE)}>
                <Typography variant="label" sx={{ color: "text.secondary" }}>
                  {NO_VALUE}
                </Typography>
              </Explainer>
            ),
            value2: <DamageValue row={damageRow} />,
          },
        ];

  const applyHint = !online
    ? t("teams.applyOffline")
    : entry.target
      ? t("teams.applyNoGear")
      : drift && drift.drifted.length === 0
        ? drift.gone.length > 0
          ? t("teams.applyNothingMovable")
          : drift.empty.length > 0
            ? t("teams.applyNothingToEquip")
            : t("teams.applyInSync")
        : undefined;

  /** Update is dead in exactly the case it would write nothing: the snapshot
   *  already IS what she wears.
   *
   *  It is NOT `applyHint`, for two reasons. It reads the account store, so
   *  it needs no game connection. And the two disagree on the one member
   *  whose saved pieces are ALL gone: `teamEquipTargets` skips a sold piece
   *  and marks its slot, so Equip is live whenever something is still
   *  movable — but with nothing movable at all it goes dead ("Nothing
   *  movable"), while that is precisely when re-freezing is most wanted,
   *  since it is how a snapshot stops naming gear that no longer exists. */
  const updateHint =
    lockedWhy ??
    (row.champ == null
      ? t("teams.updateGone")
      : drift?.inSync
        ? t("teams.updateInSync")
        : undefined);

  return (
    <Stack
      // In the camera's picture the card fits what is left of it, its
      // buttons gone (`data-shot-skip` below); the grid row still gives
      // the cards of one row a shared bottom edge.
      data-shot-fit=""
      spacing={CONTROLS.gap.toolbar}
      sx={{
        ...FRAMED,
        height,
        boxSizing: "border-box",
        p: CONTROLS.gap.toolbar,
        overflow: "hidden",
        minWidth: 0,
        opacity: row.shown || row.absent ? 1 : CONTROLS.hiddenRowOpacity,
      }}
    >
      {/* identity + verdict */}
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
        {row.rosterRow && row.shown ? (
          <ChampFace
            champ={{ id: row.champ?.id, typeId: row.rosterRow.typeId }}
            name={row.name}
            // The card around this face shows the saved build: her face
            // hovers what she wears NOW (`docs/face-cards.md`).
            source={
              row.champ
                ? { k: "copy", heroId: row.champ.id, plate: t("face.now") }
                : { k: "kind", typeId: row.rosterRow.typeId }
            }
          >
            {/* The stars are a COPY's: a member not on this account has none. */}
            <ChampAvatar champ={row.rosterRow} stars={row.champ != null} />
          </ChampFace>
        ) : row.absent ? (
          // Not on this account: the shipped art and her type's card.
          <ChampFace
            champ={{ typeId: row.absent.typeId }}
            name={row.name}
            source={{ k: "kind", typeId: row.absent.typeId }}
          >
            <ArtAvatar
              face={{ typeId: row.absent.typeId, name: row.absent.name || null }}
              size={CONTROLS.avatar.table}
            />
          </ChampFace>
        ) : (
          <Box sx={{ width: P.avatarSlot }} />
        )}
        <Box sx={{ flex: 1, ...TRUNCATES }}>
          {/* The FULL name: a member card is at least
              `cardMinW` wide and grows, so this line has room for the title
              the short name drops — unlike the rail beside it or the six-chip
              lane on the optimizer, which is why those two read short. */}
          <TruncatedText variant="label" component="div" text={row.name} />
          {/* The level line, her tags on its RIGHT
              — one line, the tags truncating, the level never. */}
          <Stack
            direction="row"
            spacing={CONTROLS.gap.toolbar}
            sx={{ alignItems: "center", justifyContent: "space-between" }}
          >
            {/* One WHOLE sentence per case — a level line spliced from a head
                and a conditional tail leaves the separator and the order in
                code rather than in a translator's hands. */}
            <TruncatedText
              variant="hint"
              component="div"
              sx={{ flexShrink: 0 }}
              text={
                row.champ
                  ? row.rosterRow?.faction
                    ? t("teams.memberLevelFaction", {
                        level: row.champ.level,
                        faction: factionLabel(row.rosterRow.faction),
                      })
                    : t("teams.memberLevel", { level: row.champ.level })
                  : row.absent
                    ? t("teams.memberAbsent")
                    : t("teams.memberLeft")
              }
            />
            <TagLine tags={tags} />
          </Stack>
        </Box>
        {/* Relic · blessing · mastery, icon-only and named on hover
            — a team is a team's gear, and WHICH copy of a
            champion it was built for is part of reading it. */}
        {row.shown && <ChampIdentityIcons champ={row.shown} />}
        {/* The gear state as ONE glyph — green, amber
            or red, named with its count on hover. A row is narrow and already
            carries a name, a level line and the identity icons; three words of
            status crowded all of it for something the colour says at a
            glance. The counts are not lost, they moved onto the hover. */}
        {drift && <GearStateGlyph drift={drift} />}
      </Stack>

      {/* saved gear + stats. Under the map: the saved sets by FULL name (the
          hover plate's own legend) and the drifted gear's current holders.
          The left column takes the card's spare width (never just the map's
          116px), so the names get room and may wrap to two lines. */}
      <Stack direction="row" spacing={CONTROLS.gap.section} sx={{ flex: 1, minHeight: 0 }}>
        <Stack
          spacing={CONTROLS.gap.toolbar}
          sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" }}
        >
          <GearMiniMap
            pieceById={savedPieces}
            pieceIds={Object.values(entry.gear)}
            marks={marks}
            highlight={lit}
          />
          {/* The legend and the holders take what is left between the map
              and her aura, which holds the column's FOOT
              — the height budget counts all three, so nothing
              is clipped unless a name wraps where the budget assumed one
              line. */}
          <Stack spacing={CONTROLS.gap.toolbar} sx={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
            <SetLegend sets={sets} />
            {/* Who would be undressed: current holders of the drifted pieces —
              the chips ARE the caption. Hovering one lights their slots on
              the map and shows the same champion summary every avatar in
              the app carries. */}
            {holders.length > 0 && (
              // One holder per LINE — the card's height budget already counts
              // them (`MemberRow.lines`), and a deterministic line count is
              // what keeps the computed height honest.
              <Stack spacing={CONTROLS.gap.wrap}>
                {holders.map((h) => {
                  const holderChamp = h.owner != null ? champById.get(h.owner) : undefined;
                  // The short name, clamped to two `hint` lines: the tightest
                  // champion label on the page. `champDisplayShortName` also
                  // brings the alt-form fallback this site used to miss — an
                  // awakened form has no corpus row of her own, so resolving
                  // her `typeId` alone printed a bare "#61".
                  const label =
                    h.owner == null
                      ? t("teams.vaultHolder")
                      : champDisplayShortName(holderChamp, heroOf, t);
                  return (
                    <HolderChip
                      key={holderChamp ? String(h.owner) : "vault"}
                      text={`${label}${h.slots.length > 1 ? ` ×${h.slots.length}` : ""}`}
                      champ={holderChamp}
                      heroOf={heroOf}
                      onLit={(on) => setLit(on ? h.slotSet : null)}
                    />
                  );
                })}
              </Stack>
            )}
          </Stack>
          <Box sx={{ flexShrink: 0 }}>
            <ChampAura base={aura} factionName={factionLabel} />
          </Box>
        </Stack>
        {/* The eight axes, then the two DERIVED readings under them — ONE
            grid, not two stacked ones: the now | saved columns only line up
            if every row measures in the same track, and a second grid would
            size its own from its own content. */}
        {/* No stats: nothing here — the card has its
            gear and identity to show, and "no stats yet" only wrapped them. */}
        {row.shown && preview && (
          <StatGrid
            rows={[...statRows, ...derivedRows]}
            heads={[t("teams.colSaved"), t("teams.colNow")]}
          />
        )}
      </Stack>

      {/* saved date + the one action — left out of the camera's picture
          (`data-shot-skip`): buttons say nothing in a pasted image. */}
      <Divider data-shot-skip="" />
      {/* The member's OWN actions, all three on one line.
          They used to sit behind a ⋯ menu in the header, which
          hid two of the three things a card can do behind a click and put the
          control furthest from the buttons it belongs with. A card is one
          member; this line is what you can do to her.

          ONE line, never wrapped: the card's height is FIXED by the grid and
          counts one footer line, so a second one would come out of the stat
          column and paint it over these buttons. On a narrow card the date is
          what gives way — it ellipses and unrolls on hover. */}
      <Stack
        data-shot-skip=""
        direction="row"
        spacing={CONTROLS.gap.toolbar}
        sx={{ alignItems: "center" }}
      >
        {entry.savedAt > 0 && (
          // The save glyph, "Saved <date>" its hover, then the date alone.
          <Stack
            direction="row"
            sx={{ alignItems: "center", gap: CONTROLS.moves.tmGap, minWidth: 0 }}
          >
            <Glyph
              of="saved"
              words={t("teams.savedOn", { date: whenLabel(t, entry.savedAt, nowMs).short })}
            />
            <TruncatedText variant="hint" text={whenLabel(t, entry.savedAt, nowMs).short} />
          </Stack>
        )}
        <Box sx={{ flex: 1 }} />
        {/* Order is what the user reaches for, most-wanted first, with the
            one that destroys something LAST — so a
            mis-aimed click lands on a harmless button, never on Remove. */}
        {row.champ && (
          <Explainer wrap tip={applyHint}>
            <span>
              <Button
                disabled={applyHint != null || drift == null}
                onClick={() => onApply(row.heroId)}
              >
                {t("teams.equip")}
              </Button>
            </span>
          </Explainer>
        )}
        {/* Off the account = no gear to read, so there is nothing to freeze.
            Removing her still works, and is the likely thing to want. */}
        {!row.absent && (
          <Explainer wrap tip={updateHint}>
            <span>
              <Button disabled={updateHint != null} onClick={() => onUpdate(row.heroId)}>
                {t("teams.update")}
              </Button>
            </span>
          </Explainer>
        )}
        {/* Replace and Remove are GLYPHS: four
            worded buttons plus the date did not fit a narrow card, and the
            wrapped second line was taken out of the stat column above it.
            The glyph says its name on hover and to a screen reader. */}
        <IconLabel label={t("teams.replaceName")} detail={lockedWhy ?? t("teams.replaceTip")}>
          <IconButton
            aria-label={t("teams.replace")}
            disabled={lockedWhy != null}
            onClick={() => onReplace(row.heroId)}
          >
            <SwitchAccountRounded fontSize="inherit" />
          </IconButton>
        </IconLabel>
        <IconLabel label={t("common.remove")} detail={lockedWhy}>
          <IconButton
            color="error"
            aria-label={t("common.remove")}
            disabled={lockedWhy != null}
            onClick={() => onRemove(row.heroId)}
          >
            <PersonRemoveRounded fontSize="inherit" />
          </IconButton>
        </IconLabel>
      </Stack>
    </Stack>
  );
});

/** The droppable id of a GROUP itself, as opposed to a team in it — the
 *  prefix keeps the two id spaces apart in one `DndContext`, so a team id
 *  can never be mistaken for a group's zone. */
const GROUP_ZONE = "group:";

/** …and the id a group's HEADING drags under. A third id space, because a
 *  heading is a drag source AND a drop target at once and the two must never
 *  be confused for each other. */
const GROUP_DRAG = "groupdrag:";

/** The group a drop target names — its zone or its heading, which are one
 *  place to a user — or null for anything else (a team). */
function groupOfDropId(id: string): string | null {
  if (id.startsWith(GROUP_ZONE)) return id.slice(GROUP_ZONE.length);
  if (id.startsWith(GROUP_DRAG)) return id.slice(GROUP_DRAG.length);
  return null;
}

/** What a LOCKED team may still change: its label, and the lock itself.
 *  `unnamed` rides along because naming clears it (`withTeamName`). The note
 *  is the user's own words ABOUT the team, so it is label too. */
const TEAM_LABEL_KEYS: ReadonlySet<keyof Team> = new Set([
  "locked",
  "name",
  "color",
  "unnamed",
  "note",
]);

/** A team's NAME in its rail row, with the team's note in the row's hover.
 * One plate, never two: while
 *  the name is cut, the plate leads with the whole name and the note sits
 *  under it; while it is whole, the note alone describes the row. A team
 *  without a note is the plain cut-text hover it always was. */
function TeamRailName(props: { name: string; note?: string; sx: object }) {
  const { measure, cut } = useCutText();
  if (props.note == null) return <TruncatedText variant="label" sx={props.sx} text={props.name} />;
  const note = <NoteText text={props.note} data-testid="team-note-hover" />;
  // One line, cut at the row's edge — the same text in either plate.
  const name = (
    <Typography
      ref={measure}
      variant="label"
      component="span"
      sx={{ ...TRUNCATES, ...ELLIPSES, ...props.sx }}
    >
      {props.name}
    </Typography>
  );
  return cut ? (
    <IconLabel bare label={props.name} detail={note}>
      {name}
    </IconLabel>
  ) : (
    <Explainer tip={note}>{name}</Explainer>
  );
}

/** One rail row, draggable. The drag ATTRIBUTES are deliberately not spread
 *  onto the button: dnd-kit's `role`/`tabIndex` would turn the row into a
 *  second button around the real one and swallow the click that picks the
 *  team — the same trap the Optimizer's member chips document. The pointer
 *  sensor's travel threshold is what keeps a click a click. */
function SortableRailRow({
  id,
  draggable,
  children,
}: {
  id: string;
  draggable: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } = usePointerSortable({
    id,
    disabled: !draggable,
  });
  return (
    <Box
      ref={setNodeRef}
      {...(draggable ? listeners : {})}
      sx={{
        transform: CSS.Transform.toString(transform),
        transition,
        // The row being dragged reads as lifted, not gone: it keeps its place
        // in the list so the gap the drop would fill stays legible.
        opacity: isDragging ? CONTROLS.plans.ghost.left : 1,
        touchAction: draggable ? "none" : undefined,
        // Whatever drags says so under the pointer — the same `grab` the
        // queue rail's handle shows, so one gesture reads one way everywhere.
        cursor: draggable ? (isDragging ? "grabbing" : "grab") : undefined,
      }}
    >
      {children}
    </Box>
  );
}

/** A heading's fold: the chevron that turns, with the app's folding
 *  gesture — Ctrl/⌘-click (or its right-click menu) folds every heading
 *  the same way. */
function GroupFold({
  label,
  open,
  dead,
  onToggle,
}: {
  label: string;
  open: boolean;
  /** Why the fold cannot act now (a search shows every group open). */
  dead?: string;
  onToggle: (all: boolean) => void;
}) {
  const t = useT();
  const menu = useControlMenus();
  const verb = t(open ? "fold.collapseThis" : "fold.expandThis");
  return (
    // The heading around this is the group's DRAG handle, and a press that
    // reaches it — the menu's own rows included — would start a drag instead
    // of folding. The menu rides this span, not the button: a disabled button
    // takes no pointer events, and its right-click must still open the menu
    // that says why it is dead.
    <Box
      component="span"
      onPointerDown={(e) => e.stopPropagation()}
      {...menu.bind(label, foldRows(t, open, onToggle, dead))}
    >
      <IconLabel label={verb} detail={dead ?? t("gesture.doAll")}>
        <IconButton
          aria-label={verb}
          aria-expanded={open}
          disabled={dead != null}
          onClick={(e) => onToggle(e.ctrlKey || e.metaKey)}
        >
          <FoldChevron open={open} sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </IconLabel>
      {menu.menu}
    </Box>
  );
}

/** A group's heading, and the drop zone that IS the group — dropping on
 *  the heading files a team at the top of it, which is also the only way to
 *  reach an empty one. */
function GroupHead({
  id,
  draggable,
  children,
}: {
  id: string;
  /** A user's group heading DRAGS, to put the groups in an order. The two
   *  built-ins do not: their place is what they mean (Ungrouped is what is
   *  left, the drafts are the tail), so there is no order to give them. */
  draggable: boolean;
  children: ReactNode;
}) {
  // Two roles on one heading: the DROP ZONE a team is filed into, and — for a
  // user's own group — the DRAG HANDLE that reorders the headings. Separate
  // ids, so a heading being dragged can never be read as a team's target.
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: `${GROUP_ZONE}${id}` });
  const {
    setNodeRef: dragRef,
    listeners,
    transform,
    transition,
    isDragging,
  } = usePointerSortable({ id: `${GROUP_DRAG}${id}`, disabled: !draggable });
  return (
    // The drop zone carries NO radius of its own: the surface that paints is
    // the drag box inside it, and rounding both stacked two radii on one
    // highlight, which read as a heavier corner than the team rows below.
    <Box ref={dropRef}>
      <Box
        ref={dragRef}
        {...(draggable ? listeners : {})}
        sx={{
          ...ROUNDED,
          // Lit while a team is over it, so "let go here" is answered before
          // the drop rather than after it.
          bgcolor: isOver ? "action.hover" : undefined,
          transform: CSS.Transform.toString(transform),
          transition,
          opacity: isDragging ? CONTROLS.plans.ghost.left : 1,
          touchAction: draggable ? "none" : undefined,
          cursor: draggable ? (isDragging ? "grabbing" : "grab") : undefined,
          // A draggable heading answers the pointer the way the team rows
          // below it do — without this it read as inert text that
          // nevertheless moved when pulled.
          ...(draggable ? { "&:hover": { bgcolor: "action.hover" } } : {}),
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

// ---------------------------------------------------------------------------
// the page
// ---------------------------------------------------------------------------

export default function TeamsPage({
  onNavigate,
}: {
  /** Play lands on the Battle page to watch the fight; Optimize on the
   *  Optimizer. */
  onNavigate?: (page: "battle" | "optimizer") => void;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  // Folded for the ACTIVE language, handed to the filter catalog: a dimension
  // is a module constant and cannot call a hook.
  const fold = useFold();
  const { data, pending, heroOf, saveTags, saveTeams } = useAccount();
  // Queue membership is read straight off the runner's own list — module
  // state shared with the Optimizer, so a team added here shows as added
  // there and vice versa. The epoch re-renders this page when it changes;
  // it sits with the other hooks, above every early return.
  useQueueEpoch();
  // WHICH team is up, and the rail's search — retained for the app's life
  // so a glance at another screen and back returns to
  // the team the user was working on rather than to the top of the rail. Only
  // the NAVIGATION retains; every dialog, menu and anchor below stays plain
  // state, because reopening one nobody asked for is a gesture the user never
  // made (the champion picker's rule, `useRetainedState`).
  const [pickedId, setPickedId] = useSessionState<string | null>("teams:pickedId", () => null);
  const [railQuery, setRailQuery] = useSessionState("teams:railQuery", () => "");
  /** How wide the rail stands under its splitter; 0 = folded away. Kept for
   *  the app's life like the rest of this page's view, so a folded rail is
   *  still folded after a trip to another screen. */
  const [railW, setRailW] = useSessionState<number>("teams:railW", () => P.rail);
  // On a phone the list and the team are one
  // screen each — picking a team opens it, the back arrow returns.
  const shape = useWindowShape();
  const phone = shape.narrow;
  const [phoneList, setPhoneList] = useState(true);
  const [seenPick, setSeenPick] = useState(pickedId);
  if (pickedId !== seenPick) {
    setSeenPick(pickedId);
    setPhoneList(false);
  }
  const [naming, setNaming] = useState<string | null>(null);
  /** "From a battle": the anchor of the seed menu (null = shut). */
  const [seedAt, setSeedAt] = useState<HTMLElement | null>(null);
  // The team list's ONE "New ▾": four ways to get a
  // team answer one question, so they are one button and its menu.
  const [newAt, setNewAt] = useState<MenuAt | null>(null);
  const newRef = useRef<HTMLButtonElement | null>(null);
  // The rename dialog's draft (null = closed) — name plus the accent colour.
  const [editDraft, setEditDraft] = useState<{ name: string; color: string } | null>(null);
  /** The team whose note is being written on its Team tab; null = none. */
  const [noteFor, setNoteFor] = useState<string | null>(null);
  /** The team's Rename / Delete menu: opened from the header's ⋯ (anchored
   *  to it) or by RIGHT-CLICKING a rail row (anchored where the pointer is).
   *  Either way it acts on the SHOWN team — a
   *  right-click selects its row first, so the menu is about what the
   *  page now shows and nothing is renamed or deleted off screen. */
  const [teamMenu, setTeamMenu] = useState<MenuAt | null>(null);
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  /** Members the apply dialog works on (null = closed). */
  const [applying, setApplying] = useState<number[] | null>(null);
  /** A member whose Update / Remove was clicked, awaiting its confirm. */
  const [pendingUpdate, setPendingUpdate] = useState<number | null>(null);
  const [pendingRemove, setPendingRemove] = useState<number | null>(null);
  const { health, config, startBattleRun } = useApp();
  const { battleRun } = useBattleRun();
  const online = health?.state === "online";
  // The attacker eHP is read against (Settings → Champion stats). 0 until the
  // config lands, which is also its default — the same door the Champions
  // table reads it through, so neither surface can state a different eHP.
  const assumedIgnoreDef = config?.stats?.assumed_ignore_def ?? 0;
  // How hard each member HITS, beside how much she takes. The sweep is CACHED
  // app-wide by (account × enemy × sync), so opening this screen after the
  // Champions table costs nothing and neither does coming back to it.
  const rosterDamage = useRosterDamage(data);

  // Indexed once per decode; the diff-aware decode keeps these arrays (and
  // so these memos) stable across syncs that changed nothing.
  const pieceById = useMemo(() => pieceIndex(data?.pieces ?? []), [data?.pieces]);
  const champById = useMemo(() => champIndex(data?.champions ?? []), [data?.champions]);
  /** A champion's PORTRAIT row, by roster id — the seed menu draws up to six
   *  faces on each of forty rows, so resolving one by scanning the roster was
   *  240 walks of a 1600-champion list per render. */
  const rosterRowById = useCallback(
    (id: number) => champRowOf(id, champById, heroOf),
    [champById, heroOf],
  );

  const gp = data?.teams ?? null;
  // THE TEAM THE BATTLE PAGE PLAYS THE LIVE BATTLE AS is the one this page
  // opens on (no button to jump between the screens),
  // once per battle — a team picked here since stays picked. Only while
  // THAT battle is the one on: a note from a battle over is no reason.
  const [followed, setFollowed] = useSessionState("teams:followedBattle", () => "");
  useEffect(() => {
    const note = peekSessionState<BattleFightTeam>(BATTLE_FIGHT_TEAM_KEY);
    const key = note ? `${note.fight}|${note.teamId}` : "";
    if (!note || key === followed || !gp?.teams[note.teamId]) return;
    let alive = true;
    void Promise.all([api.inBattle(), api.recorderFights()])
      .then(([on, fights]) => on && (fights[fights.length - 1]?.started_ms ?? 0) === note.fight)
      .catch(() => false)
      .then((same) => {
        if (!alive || !same) return;
        setFollowed(key);
        setPickedId(note.teamId);
      });
    return () => {
      alive = false;
    };
  }, [gp, followed, setFollowed, setPickedId]);
  // Nothing picked yet (a fresh visit, or the picked team was deleted): the
  // page opens on the team at the TOP OF THE RAIL — `firstTeamId`, which
  // reads the same grouped order the rail draws, not storage order.
  const shownId =
    gp == null ? null : pickedId != null && gp.teams[pickedId] ? pickedId : firstTeamId(gp);
  const team = gp && shownId != null ? gp.teams[shownId] : null;

  type Tab = "team" | "plan" | "gear";
  const [tab, setTab] = useSessionState<Tab>("teams:tab", () => "team");
  /** The champion the plan face opens soloed on (a slot's "Skill priorities for…").
   *  Retained with the tab it lives on: coming back to the plan face and
   *  finding the whole team again would undo the drill-down the user did. */
  const [solo, setSolo] = useSessionState<number | null>("teams:solo", () => null);
  /** Which of the two the Battle plan tab shows beside its Moves card. */
  const [planSide, setPlanSide] = useSessionState<PlanSide>(
    "teams:planSide",
    () => "skillPriorities",
  );
  /** What the last export or import had to say, briefly. */
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), FLOATING_NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  /** The team as the fight sees it (members resolved by kind) — what the
   *  plan board, the rules board and Play read. */
  const fieldedTeam = useMemo(
    () => (team && shownId != null ? fieldTeam(shownId, team, champById, heroOf, t) : null),
    [team, shownId, champById, heroOf, t],
  );
  /** Every team in its FIELDED form, and the list that draws them — the
   *  "Copy … from team…" chips' sources. */
  const copySources = useMemo<CopySources | null>(
    () =>
      gp
        ? { doc: teamsAsPlansDoc(gp, champById, heroOf, t), teams: gp, champOf: rosterRowById }
        : null,
    [gp, champById, heroOf, t, rosterRowById],
  );
  // The plan a run of this team plays from its next turn on.
  useEffect(() => {
    if (fieldedTeam) noteEditedPlan(fieldedTeam);
  }, [fieldedTeam]);
  const busy = battleRun != null && !battleRun.done;
  // A BATTLE IN PROGRESS IN THE GAME: Play never
  // starts another. A run JOINS the battle that is on (`startBattleRun`
  // opens no place while one is), so this team's champions fighting it,
  // Play plays it by this team's plan; other champions fighting it, Play is
  // dead and says so — the plan names champions who are not there. Every
  // champion of the team on the board is enough: a summon is one more unit.
  const inGameBattle = useBattleInProgress();
  const fightsHere =
    inGameBattle != null && fieldedTeam != null && teamOnBoard(fieldedTeam.slots, inGameBattle);
  const playWhy = !fieldedTeam
    ? t("teams.playNoPlace")
    : fieldedTeam.slots.length === 0
      ? t("teams.playNoChampions")
      : busy
        ? t("teams.playBusy")
        : inGameBattle != null && !fightsHere
          ? t("teams.playOtherBattle")
          : undefined;
  const playTip = fightsHere ? t("teams.playJoinTip") : t("teams.playTip");
  // Every team has a Battle plan tab, one that plays nowhere too;
  // only with no team fielded does the page show the Team tab
  // instead (derived, not stored — the pick survives the next team).
  const shownTab: Tab = tab === "plan" && !fieldedTeam ? "team" : tab;
  // The list stands on every tab, the Battle plan's included: only its
  // splitter folds it.
  const railShownW = railW;
  // On a phone the page scrolls as one — no card with a scroll of
  // its own inside it. The Gear tab keeps its own: its list is windowed.
  // A narrow window that is no phone keeps the board: a card alone in its
  // column scrolls its body (`docs/ui-rules.md`, "A card alone in its column").
  const pageScrolls = shape.phone && shownTab !== "gear";
  const fillHeight = pageScrolls ? { minHeight: "100%" } : FILL_HEIGHT;
  // The Play press plays the way picked in its caret this sitting (the
  // Battle page's Run card reads the same pick), else the team's default
  // (a team stores no way; a pick starts nothing).
  // Pressing it stays here; while this team's run plays, the slot holds the
  // run's own presses.
  const [wayMenu, setWayMenu] = useState<HTMLElement | null>(null);
  const pressPick = usePressPick(fieldedTeam);
  const pressWay = pressPick.way;
  const play = () => {
    if (fieldedTeam) void startBattleRun(fieldedTeam, rememberedRunOptions(pressPick));
  };
  const playingHere = busy && fieldedTeam != null && battleRun.teamId === fieldedTeam.id;
  // What this team's run is doing, said beside the tabs — Play stays on
  // this page, so a run that could not start must say so here.
  const ownRun = fieldedTeam != null && battleRun?.teamId === fieldedTeam.id ? battleRun : null;
  const runLine = ownRun?.step
    ? runStepWords(t, ownRun.step).line
    : ownRun?.endReason === "failed" && ownRun.note
      ? ownRun.note
      : null;
  const wayRows = fieldedTeam
    ? playWayRows(t, {
        place: fieldedTeam.place,
        search: fieldedTeam.plan.length > 0 ? fieldedTeam.search : null,
        pick: pressPick,
        onPick: (pick) => pickPlay(fieldedTeam.id, pick),
      })
    : [];
  /** Optimize the whole team: lands on the Optimizer's Team setup tab with
   *  this team picked — the committing press lives there, so nothing is
   *  queued behind the user's back. */
  const optimize = () => {
    if (shownId == null || !team) return;
    presetOptimizerTeam(shownId, team);
    onNavigate?.("optimizer");
  };
  /** The Team and Battle plan tabs' write: the whole team, saved. (No undo
   *  stack any more — it was underdeveloped.) */
  const commitTeam = useCallback(
    async (next: Team | null) => {
      const teams = data?.teams;
      if (!next || !teams || shownId == null || !teams.teams[shownId]) return;
      saveTeams({ ...teams, teams: { ...teams.teams, [shownId]: next } });
    },
    [data?.teams, shownId, saveTeams],
  );
  /** The rail's scroll pane — it holds the keyboard focus, and the shown
   *  row is kept in view as the arrows move it. */
  const railPaneRef = useRef<HTMLDivElement | null>(null);
  /** The whole rail — what the splitter's drag writes to while in flight. */
  const railBoxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    railPaneRef.current
      ?.querySelector('[data-cursor="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [shownId]);
  const soloSubjectRef = useRef(shownId);
  useEffect(() => {
    if (soloSubjectRef.current === shownId) return;
    soloSubjectRef.current = shownId;
    // The plan face's SOLO goes with the subject. A solo is one champion of
    // one team; carried onto another it hides everybody (the kit rail hides
    // every member who is not the soloed one, and on a team she is not in
    // that is all of them), so the drill-down the user did on team A read as
    // an empty rail on team B.
    setSolo(null);
  }, [shownId, setSolo]);
  /** The Team and Battle plan tabs' write. Locked refuses: the boards
   *  themselves are read-only, and this catches anything that still fires (a
   *  drag already in flight, a dialog that was open when the lock went on). */
  const locked = team != null && !teamEditable(team);
  // F2 renames the team, as it does in every list a user has met:
  // the same dialog the row's menu opens. The team is selected
  // wherever the focus is on it — the rail, or anywhere in its own pane
  // — and nowhere else (`useRenameKey`).
  const renameTeam = team ? () => setEditDraft({ name: team.name, color: team.color }) : null;
  const teamPaneRef = useRef<HTMLDivElement | null>(null);
  useRenameKey(railPaneRef, renameTeam);
  useRenameKey(teamPaneRef, renameTeam);
  /** The team whose edit the lock just refused. A plan board still opens its
   *  chips on a locked team, so a refusal must SAY so where the user looks
   *  ("I can not set debuffs < 10, idk why") — the
   *  lock note beside the header's unlock turns into the reason. */
  const [refusedFor, setRefusedFor] = useState<string | null>(null);
  const patchTeam = (patch: Partial<Team>) => {
    if (team && !locked) void commitTeam({ ...team, ...patch });
    else if (team && shownId != null) {
      setRefusedFor(shownId);
      pulseLockMarks();
    }
  };
  /** Why a press that changes the team is dead. Undefined when it is not —
   *  every gated control takes this straight as its hint. */
  const lockedWhy = locked ? t("teams.lockedBlocked") : undefined;
  // Undo / redo for the Battle plan tab: how it fights, its skill priorities, its battle goal
  // and the named conditions both use. Per team, kept while the app runs. Undo shows the
  // side the edit was on, so what it takes back is on screen.
  const planUndo = usePlanUndo(
    shownId,
    team?.battle ?? null,
    shownTab === "plan" && !locked,
    (state, edit) => {
      if (!team) return;
      patchTeam({ battle: withPlanState(team.battle, state) });
      if (edit.side) setPlanSide(edit.side);
    },
  );
  /** The Battle plan tab's write, kept in its history. */
  const patchBattle = (battle: TeamBattle) => {
    planUndo.record(battle);
    patchTeam({ battle });
  };

  /** Every team's one-glance verdict — computed once per data change, not
   *  per render (the rail reads it for 100 presets). */
  const verdicts = useMemo(
    () => (gp ? teamVerdictsOf(gp, champById, pieceById) : new Map<string, TeamVerdict>()),
    [gp, champById, pieceById],
  );

  // The members' own auras, by type — session-cached, so this costs one
  // fetch per new champion type and nothing on a re-render.
  const memberTypeIds = useMemo(
    () =>
      team
        ? Object.keys(team.entries)
            .map((id) => champById.get(Number(id))?.typeId)
            .filter((id): id is number => id != null)
        : [],
    [team, champById],
  );
  const auras = useHeroAuras(memberTypeIds);
  const faces = useChampFaces();
  /** The team's saved gear for one member, as her hover card states it. */
  const savedOfRow = (row: MemberRow): SavedGearOf | null =>
    row.champ ? teamSavedOf(team, row.heroId) : null;
  const rows = useMemo(
    () => (team ? memberRows(team, champById, heroOf, pieceById, auras, t) : []),
    // `auras` is a fresh Map per render (the hook rebuilds it) — keyed on
    // its SIZE, which is the only thing about it that changes: a type's
    // sheet lands once and is then the same object for the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [team, champById, heroOf, pieceById, auras.size, t],
  );

  /** Tags that mark a MEMBER of this team AND are visible — same rule as
   *  the roster's own filter bar, read through the one definition of
   *  "visible tag" rather than re-deriving the hidden set here. */
  const usedTags = useMemo(
    () =>
      data
        ? usedTagsOf(
            data.tags,
            "champions",
            rows.map((r) => r.heroId),
          )
        : [],
    [rows, data],
  );

  // The member filter — the champ list's shared catalog plus this page's own
  // dimension (gear state). Filter rows exist only for members still on the
  // account; a departed champion has nothing to filter on.
  const filterRows = useMemo(() => {
    const out = new Map<number, MemberFilterRow>();
    for (const r of rows) {
      if (r.rosterRow == null || r.champ == null || r.drift == null) continue;
      out.set(r.heroId, {
        row: r.rosterRow,
        champ: r.champ,
        tags: data ? visibleTagsOf(data.tags, "champions", r.heroId) : [],
        // What the champion wears NOW, like every other surface offering this
        // dimension. Left null, "Gear worn" offered its toggles and matched
        // nothing — a filter that is always empty reads as broken.
        equip: equipState(r.champ),
        // The completed sets she wears now — the same count the member row's
        // Gear column draws, so "Sets worn" narrows by what is on screen.
        sets: wornSetsIndexed(r.champ, pieceById),
        // Her saved gear in THIS team — the Gear tags filter's other side.
        savedGear: Object.values(r.entry.gear),
        // `has`, not `get`: a type the corpus has no row for is cached as
        // null and READS as "no aura", while one still in flight is absent
        // and stays `undefined` — the aura dimensions wait for the whole
        // team rather than narrow by a half-read vocabulary.
        aura: auras.has(r.champ.typeId) ? (auras.get(r.champ.typeId) ?? null) : undefined,
        drift: r.drift,
      });
    }
    return out;
    // `auras` is a fresh Map per render, stable in its SIZE alone — the same
    // key `rows` above is memoized on, and for the same reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, data, auras.size]);
  const markerLabel = useMarkerLabel();
  const memberRowsForFilter = useMemo(() => [...filterRows.values()], [filterRows]);
  const filterCtx = useMemo(
    () =>
      champFilterCtx(
        memberRowsForFilter,
        data?.tags ?? EMPTY_TAGS,
        usedTags,
        markerLabel,
        t,
        fold,
        forestFilterOf(data?.teams),
      ),
    [memberRowsForFilter, data?.tags, data?.teams, usedTags, markerLabel, t, fold],
  );
  // Retained for the app's lifetime like every other collection filter.
  const filter = useFilterSet(
    "teams:members",
    MEMBER_DIMS,
    MEMBER_SECTIONS,
    filterCtx,
    memberRowsForFilter,
  );
  // The saved filters for this vocabulary — the bar hangs them off the
  // Filter button's right-click.
  const saved = useSavedFilters(CHAMP_CATALOG, filter);
  const { predicate: filterPredicate, get: getDim, set: setDim } = filter;
  // What the member rows' multi-item cells light under this filter — keyed on
  // the filter's serialized state, as the roster table keys its own.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `filter.key` is the whole of it
  const memberFocus = useMemo(() => rowFocusOf(filter), [filter.key]);
  // A tag that stops being offered drops out of this retained filter too
  // (see `usePruneTagFilter`).
  usePruneTagFilter(champTags, usedTags, getDim, setDim, memberRowsForFilter);
  usePruneTagFilter(champGearTags, filterCtx.usedGearTags, getDim, setDim, memberRowsForFilter);
  const query = getDim(champQuery);
  const narrowed = filter.active || query.trim() !== "";

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const fr = filterRows.get(r.heroId);
        // A departed champion has no roster row to filter on — she shows
        // only while nothing narrows.
        if (fr == null) return !narrowed;
        return filterPredicate(fr);
      }),
    [rows, filterRows, filterPredicate, narrowed],
  );

  // ---- card-grid windowing (the champ grid's spacer scheme) ---------------
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The FILTER belongs in the key as much as the team does (the champ grid's
  // contract): narrowing a deep-scrolled list leaves the stored offset past
  // the new end, and the window would derive to nothing — a blank pane until
  // the browser clamps the offset and fires a scroll of its own.
  // Sets are SPREAD, never stringified directly — `JSON.stringify(new Set())`
  // is `{}` for every set alike, which would silently drop these two.
  // What a member is DRAWN as (Settings → Champion lists → Teams screen).
  // The buttons override it for this screen only, and the choice retains for
  // the app's life — the same contract every champion list keeps.
  // Read through the champ table's own surface→setting mapping, never by
  // spelling the config key here: one place knows which key a surface's view
  // lives under, and this screen is the "teams" surface like any other.
  const [view, setView] = useSessionState<ChampView>(VIEW_SESSION_KEY, () =>
    viewFromConfig("teams", config?.roster),
  );
  // The config lands after the first render, so it SEEDS the view once per
  // app life and never overrides a choice made since (the champ table's own
  // rule — a later save must not undo the buttons).
  //
  // The guard is the RETAINED value, not a ref: this page is mounted
  // conditionally (App.tsx), so a ref resets every time the user navigates
  // away and back, and a ref-only guard re-seeded the view on each return —
  // silently discarding the button press. `hasSessionState` outlives the
  // mount, and the seed's own write is what closes it.
  const adoptedRef = useRef(false);
  useEffect(() => {
    if (adoptedRef.current || !config?.roster || hasSessionState(VIEW_SESSION_KEY)) return;
    adoptedRef.current = true;
    setView(viewFromConfig("teams", config.roster));
  }, [config?.roster, setView]);
  // The VIEW joins the key: the three draw different heights, so a stored
  // offset from one lands nowhere in another.
  const viewKey = JSON.stringify([shownId ?? "", filter.key, view]);
  // Retained with the `viewKey` it was measured against, exactly as the champ
  // table and the gear grid keep theirs: a filter, team or view changed while
  // away no longer matches, so it reads 0 rather than landing nowhere.
  // The table view, too wide for its pane,
  // scrolls sideways under her pinned column.
  const { onTable: teamTable, pinSx: teamPinSx } = useColumnPages();
  const [scroll, setScroll] = useSessionState<{ key: string; top: number }>("teams:scroll", () => ({
    key: "",
    top: 0,
  }));
  const scrollTop = scroll.key === viewKey ? scroll.top : 0;
  const [viewH, setViewH] = useState(0);
  const [gridW, setGridW] = useState(0);
  /** The camera is taking the gear grid's picture: every row mounted. */
  const [wholeForShot, setWholeForShot] = useState(false);
  /** The TABLE view's sticky header eats the top of the scrolled content, so
   *  row 0 does not begin at offset 0 the way a grid's first band does. The
   *  window maths works in ROW space, so the header is subtracted from the
   *  scroll offset rather than added to every row start. Measured, not a
   *  token: the header wraps at narrow widths. 0 in the cell views, which
   *  have no header. */
  const [headH, setHeadH] = useState(0);
  // Callback refs, not mount effects: the scroll host does not exist on the
  // first (no-data / no-team) renders, so an effect would measure nothing
  // (the champ grid learned the same lesson inside dialogs).
  // The observer is kept per host and disconnected when the host detaches:
  // a callback ref fires with null on unmount, and an observer left holding a
  // detached node outlives every team switch that remounts the pane.
  const hostRoRef = useRef<ResizeObserver | null>(null);
  // The retained offset the element is put back to when it attaches. Read
  // through a stable getter so the ref callback below never changes identity
  // — a changing ref callback would detach and re-attach the observer on
  // every scroll frame.
  const retainedTop = useStableCallback(() => scrollTop);
  const measureHost = useCallback(
    (el: HTMLDivElement | null) => {
      hostRoRef.current?.disconnect();
      hostRoRef.current = null;
      scrollRef.current = el;
      if (!el) return;
      const read = () => setViewH(el.clientHeight);
      read();
      // A FRESH element (a remount) is put back to the retained offset, which
      // the first render already laid its window out for — the gear grid's
      // contract. Scrolling it to 0 here instead threw the retained offset
      // away and painted one frame of the window at the old offset over a DOM
      // at the top.
      const top = retainedTop();
      if (top > 0) el.scrollTop = top;
      const ro = new ResizeObserver(read);
      ro.observe(el);
      hostRoRef.current = ro;
    },
    [retainedTop],
  );
  // Switching presets — or narrowing the filter — keeps the element's scroll
  // offset. `scrollTop` derives back to 0 through the key above; this moves
  // the real element to match, so the new list starts at its start. Skipped
  // on the mount that just restored, or it would undo the restore above.
  const seenViewKeyRef = useRef(viewKey);
  useEffect(() => {
    if (seenViewKeyRef.current === viewKey) return;
    seenViewKeyRef.current = viewKey;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [viewKey]);
  const gridRoRef = useRef<ResizeObserver | null>(null);
  const measureGrid = useCallback((el: HTMLDivElement | null) => {
    gridRoRef.current?.disconnect();
    gridRoRef.current = null;
    if (!el) return;
    const read = (first: boolean) => {
      const w = el.getBoundingClientRect().width;
      // The table view's own header; the cell views have no `thead` and so
      // report 0, which is exactly right for them.
      const h = el.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const set = () => {
        setGridW(w);
        setHeadH(h);
      };
      // The FIRST read is urgent: a state set while the ref attaches lands
      // before the first paint, so the grid is never painted as one column
      // (width 0) and then re-laid. Later reads are a TRANSITION: this
      // re-renders the whole page, and while the rail's splitter is dragged
      // the width moves every frame — as an urgent update it queued a page
      // render per frame ahead of the pointer itself.
      if (first) set();
      else startTransition(set);
    };
    read(true);
    const ro = new ResizeObserver(() => read(false));
    ro.observe(el);
    gridRoRef.current = ro;
  }, []);

  const onApplyOne = useCallback((heroId: number) => setApplying([heroId]), []);
  // Stable identities for the memo'd cards, the same way `onApplyOne` gets
  // one: they only touch a SETTER. The confirm itself needs `team`, `rows`
  // and the store — all of which live below this page's `if (!data)` return,
  // where no hook may go — so the click records WHICH member was asked
  // about and the render below reads it back and runs the ask.
  const onUpdateOne = useCallback((heroId: number) => setPendingUpdate(heroId), []);
  const onRemoveOne = useCallback((heroId: number) => setPendingRemove(heroId), []);
  // The member somebody is about to take the place of; null = nobody.
  const [replacing, setReplacing] = useState<number | null>(null);
  const memberName = (of: Team, heroId: number) =>
    teamMemberName(of, heroId, champById.get(heroId), heroOf, t);

  // ── Sections: the rail's hooks. Above the `if (!data)` return, where every
  // hook has to live — the ACTIONS that use them are below it, with the
  // store they write through.
  /** The group-naming dialog: null = closed, else the group being
   *  renamed (`id`) or a fresh one (`id: null`) with its name so far. */
  const [namingGroup, setNamingGroup] = useState<{ id: string | null; name: string } | null>(null);
  /** The heading's ⋯ menu — which group, and where to draw it. */
  const [groupMenu, setGroupMenu] = useState<({ id: string } & MenuAt) | null>(null);

  // A travel threshold is what keeps a CLICK a click: every rail row is both
  // a drag source and the button that picks the team, and the heading carries
  // its ⋯ menu — without this, pressing any of them starts a drag instead.
  const railSensors = useBoardDnd();

  const shownDrifted = filtered.filter((r) => r.drift != null && r.drift.drifted.length > 0).length;
  const shownGone = filtered.reduce((n, r) => n + (r.drift?.gone.length ?? 0), 0);
  // ONE whole key per case rather than a head with two spliced tails: a
  // translator needs the separators and the order.
  const summaryHead = collectionSummary({
    shown: filtered.length,
    total: rows.length,
    noun: "noun.champions",
    t,
  });
  const summary =
    shownDrifted > 0 && shownGone > 0
      ? t("teams.summaryDriftedGone", {
          summary: summaryHead,
          drifted: shownDrifted,
          gone: shownGone,
        })
      : shownDrifted > 0
        ? t("teams.summaryDrifted", { summary: summaryHead, count: shownDrifted })
        : shownGone > 0
          ? t("teams.summaryGone", { summary: summaryHead, count: shownGone })
          : summaryHead;

  // ONE search and filter over the members: the Gear
  // tab's list, the Team tab's Members card and a long kit rail all narrow
  // by it, so a champion looked for on one tab is the one shown on the next.
  const memberSearch = (fill: boolean) => (
    <SearchField
      placeholder={t("teams.searchName")}
      value={query}
      onChange={(v) => setDim(champQuery, v)}
      sx={fill ? { width: "100%" } : { width: CONTROLS.slots.optimizerChampion }}
    />
  );
  const memberFilterBar = (
    <FilterBar
      chips={filter.chips}
      summary={summary}
      onClearAll={filter.clearAll}
      // The CHAMPION vocabulary, so this list offers the same saved
      // filters the roster screens do. The one extra dimension it
      // mounts ("Gear vs. team") rides along in anything saved
      // from here, and is skipped on a surface without it.
      saved={saved}
    >
      {filter.renderPanel()}
    </FilterBar>
  );
  const shownIds = useMemo(() => new Set(filtered.map((r) => r.heroId)), [filtered]);
  const memberFilter: MemberFilter = {
    bar: (
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0 }}>
        {memberSearch(false)}
        {memberFilterBar}
      </Stack>
    ),
    shows: (heroId) => !narrowed || shownIds.has(heroId),
    narrowed,
  };
  // The kit rail's, past KIT_FILTER_FROM champions only — below it the rail
  // ignores the filter, so a narrowing left on the Gear tab never hides a
  // kit from a team too small to show the bar. Memoized on what it shows:
  // the plan tree is memoized and the page re-renders on every app poll.
  const kitsFiltered = (team?.order.length ?? 0) > KIT_FILTER_FROM;
  const kitFilter = useMemo<KitFilter | undefined>(
    () => {
      if (!kitsFiltered) return undefined;
      const keys = new Set(filtered.flatMap((r) => (r.champ ? [champKey(r.champ.typeId)] : [])));
      return {
        // The rail is narrow: the name search, then Filter and Clear filter
        // only — no chips, pins or count. Clear
        // filter clears the search too.
        bar: (
          <Stack spacing={CONTROLS.gap.wrap}>
            {memberSearch(true)}
            <FilterBar
              compact
              active={narrowed}
              saved={saved}
              chips={filter.chips}
              summary={null}
              onClearAll={() => {
                filter.clearAll();
                // The search is sticky in a Clear all; here it has no field.
                setDim(champQuery, "");
              }}
            >
              {filter.renderPanel()}
            </FilterBar>
          </Stack>
        ),
        shows: (typeId) => !narrowed || keys.has(champKey(typeId)),
      };
    },
    // The bar is rebuilt from `filter.key` (the whole filter state), the
    // query and the summary; the rest is stable across a poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kitsFiltered, filtered, narrowed, filter.key, query, summary, saved],
  );

  if (!data) {
    return pending ? (
      <PageLoading label={t("teams.loadingRoster")} />
    ) : (
      <Alert severity="info">{t("teams.needSync")}</Alert>
    );
  }
  const gpNow = data.teams;

  const save = (next: Teams) => saveTeams(next);

  /** `group` files the new team straight away — a "New team" pressed under a
   *  group heading means one IN it, not one to be dragged there after. */
  const createTeam = async (
    name: string,
    group: string | null = null,
    members: number[] = [],
    place: FightPlace | null = null,
    /** Gear the team is born WEARING, by roster id — a team seeded from a past
     *  battle remembers the build that fought it, not the one its champions
     *  happen to wear today. Members it says nothing about keep the fresh
     *  snapshot `withTeamMembers` takes, which is every member for every other
     *  caller. */
    gear: Record<string, TeamGearEntry> = {},
    /** The archived capture this team was seeded from, for the fights that
     *  have no stage to read — an arena's opponents are only knowable from the
     *  fight itself. Null for every other caller, and for the live squad,
     *  which is a team standing in the game's picker rather than a battle that
     *  happened. */
    fightKey: string | null = null,
  ) => {
    const id = crypto.randomUUID();
    // ONE save: the team and its members land together. Creating and then
    // calling `setMembers` would have the second write read the render's
    // `gpNow`, which does not have the new team in it yet.
    // The gear is laid OVER the fresh snapshots, and only for members the team
    // actually took — `teamFromSquad` is the one builder every screen's
    // "Save as team" goes through.
    let team = teamFromSquad(name, gpNow, champById, { members, place, group, gear });
    // …and a team born AT a place is born AIMED at it (`teamAimedAtBirth`).
    team = await teamAimedAtBirth(team, place, fightKey, config, heroOf);
    save(teamsWithNew(gpNow, id, team));
    setPickedId(id);
  };

  /** THE team write. A LOCKED team refuses every patch but its LABEL — the
   *  lock itself, the name, the colour (a lock is
   *  about what the team is, not what it is called or where it is filed).
   *  The last line of defence, under the disabled presses rather than
   *  instead of them: the presses explain, this guarantees. A patch that
   *  arrives anyway (a keyboard path, a dialog opened before the lock went
   *  on) is dropped rather than half-applied. */
  const updateTeam = (id: string, patch: Partial<Team>) => {
    const current = gpNow.teams[id];
    if (!current) return;
    if (
      !teamEditable(current) &&
      (Object.keys(patch) as (keyof Team)[]).some(
        (k) => !TEAM_LABEL_KEYS.has(k) && patch[k] !== current[k],
      )
    )
      return;
    save({ ...gpNow, teams: { ...gpNow.teams, [id]: { ...current, ...patch } } });
  };

  /** THE removal, one team or many: the shown one, if it is among them,
   *  stops being shown. Nothing else is touched — a team wearing one of
   *  them and a queue entry running one then say their team is gone. */
  const deleteTeams = (ids: readonly string[]) => {
    // A reserving team survives every removal it is swept up in — the shown
    // one, a multi-row selection, the unnamed sweep. Locking a team is a
    // statement that it must still be here later.
    const gone = new Set(ids.filter((id) => teamEditable(gpNow.teams[id])));
    if (gone.size === 0) return;
    const teams = { ...gpNow.teams };
    for (const id of gone) delete teams[id];
    save({ ...gpNow, order: gpNow.order.filter((id) => !gone.has(id)), teams });
    // The shown team going: the page moves to the one BELOW it in the rail,
    // else the one above — never back to the top, and
    // never to a row that is going too.
    if (shownId != null && gone.has(shownId)) {
      const rail = railFlat();
      const at = rail.indexOf(shownId);
      const next =
        rail.slice(at + 1).find((id) => !gone.has(id)) ??
        rail
          .slice(0, Math.max(0, at))
          .reverse()
          .find((id) => !gone.has(id)) ??
        null;
      setPickedId(next);
    }
  };
  const deleteTeam = (id: string) => deleteTeams([id]);

  /** The team's members become `ids`; `refresh` names the ones whose
   *  snapshot is retaken now (a newcomer's is taken either way). Every
   *  membership edit below goes through `withTeamMembers`, so the
   *  optimizer's plan — the other list of the same members — moves with
   *  the snapshot: a member removed here is not still run by the queue, one
   *  added here is. ONE save: every writer here reads the render's `gpNow`,
   *  so two saves in a row would have the second overwrite the first. */
  const setMembers = (id: string, ids: number[], refresh: number[] = []) => {
    const current = gpNow.teams[id];
    if (current) updateTeam(id, withTeamMembers(current, ids, champById, { refresh }));
  };

  /** Re-freezes the given members (only those still on the account). */
  const resnapshot = (id: string, heroIds: number[]) => {
    const current = gpNow.teams[id];
    if (current) setMembers(id, teamMemberIds(current), heroIds);
  };

  const removeMembers = (id: string, heroIds: number[]) => {
    const current = gpNow.teams[id];
    if (current)
      setMembers(
        id,
        teamMemberIds(current).filter((x) => !heroIds.includes(x)),
      );
  };
  const removeMember = (id: string, heroId: number) => removeMembers(id, [heroId]);

  /** Gives each contested piece to ONE champion and drops it from the rest.
   *  `keep` maps piece id → the hero that keeps it. A champion left with no
   *  saved gear at all stays a member with an empty snapshot rather than
   *  vanishing: dropping a contested piece is not a request to leave the
   *  team, and Re-save puts real gear back. */
  const resolveContested = (id: string, keep: Map<number, number>) => {
    const current = gpNow.teams[id];
    if (!current) return;
    const entries: Record<string, TeamGearEntry> = {};
    for (const [heroKey, entry] of Object.entries(current.entries)) {
      const heroId = Number(heroKey);
      const gear = Object.fromEntries(
        Object.entries(entry.gear).filter(
          ([, pieceId]) => (keep.get(pieceId) ?? heroId) === heroId,
        ),
      );
      entries[heroKey] = { ...entry, gear };
    }
    updateTeam(id, { entries });
  };

  const contested = team ? teamContestedPieces(team) : new Map<number, number[]>();
  /** Members Equip would touch: on the account, with at least one saved piece
   *  that still exists and is not worn. */
  const restorable = rows.filter((r) => r.drift != null && r.drift.drifted.length > 0);
  const goneTotal = rows.reduce((n, r) => n + (r.drift?.gone.length ?? 0), 0);
  const emptyTotal = rows.reduce((n, r) => n + (r.drift?.empty.length ?? 0), 0);

  const applyAllHint = !online
    ? t("teams.applyOffline")
    : restorable.length === 0
      ? goneTotal > 0
        ? t("teams.applyNothingMovable")
        : rows.some((r) => r.entry.target)
          ? t("teams.applyNoGear")
          : emptyTotal > 0
            ? t("teams.applyNothingToEquip")
            : t("teams.applyAllInSync")
      : undefined;

  const heroName = (heroId: number) =>
    rows.find((r) => r.heroId === heroId)?.name ?? t("champion.goneId", { id: heroId });

  const allTeams = data?.teams ?? null;
  // The press queues the team into the group a team goes to by default (the
  // LAST gear group, at its end), and `cueTeam` refuses it only over the team's
  // own entry IN that group — the same team in another group is no obstacle.
  const intoGroup = shownId != null ? defaultGroupFor({ kind: "team", teamId: shownId }) : SOLO;
  // The mark on a team's row: it sits in a gear group (the calculator).
  const queuedTeamIds = new Set(
    queueSession.queue.entries.flatMap((e) =>
      e.kind === "team" && reservesGear(e) ? [e.teamId] : [],
    ),
  );
  const inQueue =
    shownId != null &&
    entryOfKindFor({ kind: "team", teamId: shownId }, queueSession.queue, intoGroup) != null;
  /** Why the Queue press is DEAD — no team, or this one is already in. An
   *  overlap never blocks it. */
  const queueBlock =
    shownId == null || !allTeams
      ? t("teams.queueNoTeam")
      : inQueue
        ? t("teams.queueAlready")
        : undefined;
  // Says only how it differs from Optimize; which champions an entry above
  // already builds is the Optimizer queue's own note.
  const queueHint = queueBlock ?? t("teams.queueHint");
  // The refusal is ANSWERED, not dropped. `queueHint` is computed at render,
  // but the queue is module state the Optimizer mutates too — so the team can
  // be queued between this render and this click, and a discarded `false` left
  // the press doing nothing and saying nothing. `cueTeam` records the reason
  // on the queue's own note channel, and the epoch re-renders this page, so
  // the press reports itself either way.
  const queue = () => {
    if (shownId != null) cueTeam(shownId, { group: intoGroup, t, teams: allTeams, saveTeams });
  };

  /** Saved pieces the apply dialog must be told about because it can never
   *  see them: gone from the account, so they are not in any target's ids. */
  const goneNotes = (applying ?? []).flatMap((heroId) => {
    const entry = team?.entries[String(heroId)];
    if (!entry) return [];
    return (
      Object.entries(entry.gear)
        .filter(([, id]) => !pieceById.has(id))
        // Marked strings: the alert joins them, and a `nameMarks` node there
        // prints "[object Object]". The alert draws the marks once joined.
        .map(([slot]) =>
          t("teams.goneNote", { name: markName(heroName(heroId)), slot: slotName(Number(slot)) }),
        )
    );
  });

  // The three asks — re-save overwrites snapshots, delete and remove only
  // forget them; each says exactly what it touches (see `ConfirmProvider`).
  const askResave = async () => {
    if (!team || shownId == null) return;
    if (
      await confirm({
        title: t("teams.resaveTitle", { name: markName(team.name) }),
        detail: t("teams.resaveDetail"),
        action: t("teams.resaveAction"),
      })
    )
      resnapshot(
        shownId,
        rows.filter((r) => r.champ != null).map((r) => r.heroId),
      );
  };
  // The Gear tab's verbs: beside the list's head, or in a phone's sheet.
  const teamName = team?.name ?? "";
  const gearActions = (
    <>
      {/* A picture of the list below, the whole of it,
                        left of the view tiles. */}
      <ShotButton
        label={t("teams.gearShot")}
        dead={rows.length === 0 ? t("teams.emptyTeam") : undefined}
        pictures={() =>
          // Every row mounted for the picture, then the window again.
          nodeShots(
            () => document.querySelector<HTMLElement>('[data-shot="team-gear"]'),
            CONTROLS.shotW.teamGear,
            shotCaption(t, teamName, t("teams.tabGear")),
            setWholeForShot,
          )
        }
        stem={() => `${teamName} ${t("teams.tabGear")}`}
      />
      {/* The same three views, the same buttons, the same order
                        as every other champion list. */}
      <ChampViewButtons view={view} onChange={setView} />
      <UpdateAllButton
        why={lockedWhy}
        disabled={locked || rows.every((r) => r.champ == null)}
        onClick={() => void askResave()}
      />
    </>
  );
  /** Deletes team `id` after asking — its menu's Delete, and a team dragged
   *  onto the bin, shown or not. A locked one is not deleted. */
  const askDeleteTeam = async (id: string) => {
    const of = gpNow.teams[id];
    if (!of || !teamEditable(of)) return;
    if (
      await confirm({
        title: t("teams.deleteTitle", { name: markName(of.name) }),
        detail: t("teams.deleteDetail", { count: of.order.length }),
        action: t("common.delete"),
      })
    )
      deleteTeam(id);
  };
  const askDelete = () => (shownId == null ? undefined : askDeleteTeam(shownId));
  /** Resolving asks WHICH champion keeps each contested piece — there is no
   *  right default to pick silently. The dialog's own radio choice is the
   *  answer; confirming applies it, and the drop is a team edit only (no
   *  gear moves in the game). */
  const askResolveContested = async () => {
    if (!team || shownId == null || contested.size === 0) return;
    // Seeded with the first claimant so the dialog always has an answer.
    const picks = new Map([...contested].map(([pieceId, heroes]) => [pieceId, heroes[0]]));
    const pieces = [...contested];
    if (
      await confirm({
        title: t("teams.contestedTitle", { count: pieces.length }),
        detail: (
          <Stack spacing={CONTROLS.gap.toolbar}>
            <Typography variant="hint">{t("teams.contestedDetail")}</Typography>
            {data &&
              pieces.map(([pieceId, heroes]) => (
                <ContestedPiecePick
                  key={pieceId}
                  piece={pieceById.get(pieceId) ?? null}
                  label={pieceLabelOf(team, pieceById, pieceId, t)}
                  data={data}
                  heroOf={heroOf}
                  heroes={heroes}
                  heroName={heroName}
                  defaultHeroId={heroes[0]}
                  onPick={(heroId) => picks.set(pieceId, heroId)}
                />
              ))}
          </Stack>
        ),
        action: t("teams.contestedAction"),
      })
    )
      resolveContested(shownId, picks);
  };

  /** The per-member re-save. It ASKS, for `askResave`'s reason:
   *  the snapshot is a saved thing, replacing it forgets what
   *  the team recorded, and nothing on screen could bring it back. The team
   *  wide version has always asked — one member is the same act, smaller. */
  const askUpdateMember = async (id: string, heroId: number) => {
    if (
      await confirm({
        title: t("teams.updateMemberTitle", { name: markName(heroName(heroId)) }),
        detail: t("teams.updateMemberDetail"),
        action: t("teams.update"),
      })
    )
      resnapshot(id, [heroId]);
  };

  const askRemoveMember = async (id: string, heroId: number) => {
    if (
      await confirm({
        title: t("teams.removeMemberTitle", {
          name: markName(heroName(heroId)),
          team: markName(team?.name ?? t("teams.theTeamMid")),
        }),
        detail: t("teams.removeMemberDetail"),
        action: t("common.remove"),
      })
    )
      removeMember(id, heroId);
  };

  /** Clone lands right after its source and shows — an editable copy. */
  const cloneTeam = () => {
    if (!team || shownId == null) return;
    const id = crypto.randomUUID();
    const taken = Object.values(gpNow.teams).map((p) => p.name);
    save(teamsWithClone(gpNow, shownId, id, copyName(t, team.name, taken)));
    setPickedId(id);
  };
  /** THE lock toggle. Neither way asks: a lock takes
   *  nothing away and destroys nothing — it is a switch, and either press
   *  undoes the other. */
  const toggleLock = () => {
    if (!team || shownId == null) return;
    // Either press spends a refusal: a lock put on again starts quiet.
    setRefusedFor(null);
    updateTeam(shownId, { locked: teamEditable(team) });
  };

  /** Saving a team to share it. Cancelling the dialog says nothing; a real
   *  failure is named rather than swallowed. */
  const exportOne = async () => {
    if (!team) return;
    setNote(null);
    try {
      const path = await exportTeam(t, team, data, heroOf, config);
      if (path) setNote({ text: t("teams.exported", { name: markName(team.name) }) });
    } catch (e) {
      setNote({ text: uiMsgFromError(t, e), error: true });
    }
  };
  /** Importing lands the team in the rail AND shows it. */
  const importOne = async () => {
    setNote(null);
    try {
      const path = await pickTeamFile(t);
      if (!path) return;
      const added = await importTeamFile(
        path,
        data.accountId,
        gpNow,
        data.champions,
        champById,
        defaultSettingsFor(config),
      );
      save(added.teams);
      setPickedId(added.id);
      setNote({ text: t("teams.imported", { name: markName(added.team.name) }) });
    } catch (e) {
      setNote({ text: uiMsgFromError(t, e), error: true });
    }
  };
  /** Empties the fight half — place, plan, battle goal, swap rules. Members and
   *  their saved gear stay. A big removal, so it asks (house rule). */
  const askClearBattle = async () => {
    if (!team || shownId == null) return;
    if (
      await confirm({
        title: t("teams.clearBattleTitle", { name: markName(team.name) }),
        detail: t("teams.clearBattleDetail"),
        action: t("teams.clearAction"),
      })
    )
      patchTeam({ battle: newTeamBattle() });
  };
  /** Forgets the optimizer setup: Team setup opens as never set up. */
  const askClearOptimizer = async () => {
    if (!team || shownId == null) return;
    if (
      await confirm({
        title: t("teams.clearOptimizerTitle", { name: markName(team.name) }),
        detail: t("teams.clearOptimizerDetail", { page: t("nav.optimizer") }),
        action: t("teams.clearAction"),
      })
    )
      updateTeam(shownId, { plan: null });
  };

  // Rail entries, narrowed by the rail's own search (name, note or group:
  // `teamMatches`) — NAMED teams first,
  // then the unnamed ones under their own group.
  // Folded for the ACTIVE language, like every other search over names a
  // reader can see on screen.
  const railQ = fold(railQuery.trim());
  const railIds = gpNow.order.filter((id) =>
    teamMatches(gpNow, id, railQ, fold, (h) => {
      const c = champById.get(h);
      return c ? rosterRowOf(c, heroOf) : null;
    }),
  );
  const { unnamed: unnamedIds } = splitTeamIds(gpNow, railIds);
  /** The rail's rows top to bottom — the grouped order it draws, which is
   *  what the arrow keys walk and what a delete moves along. A function,
   *  because the delete handler above is declared before the groups are. */
  const railFlat = () => railGroups.flatMap((g) => (isFolded(g.id) ? [] : g.ids));
  /** The rail, as headings and the teams under each. Empty groups are KEPT
   *  here (they are drop targets, and one just made must not vanish before
   *  anything is in it) — a dropdown asks without `keepEmpty` and gets only
   *  the groups that have something to show. */
  const railGroups = groupTeamIds(gpNow, { ids: railIds, keepEmpty: true });
  /** With no groups made, the rail draws NO headings — a plain run of
   *  teams, which is what it has always looked like. The unnamed tail keeps
   *  its own heading either way: it has always had one. */
  const showGroupHeads = hasTeamSections(gpNow);
  /** Whether a heading is folded shut. Only where its heading shows — a
   *  folded Ungrouped with no groups left would hide its teams with no way
   *  back — and never while searching, so a hit is never hidden. */
  const isFolded = (id: string) =>
    (id === UNNAMED_GROUP || showGroupHeads) && railQ === "" && gpNow.folded.includes(id);
  /** While searching every group stands open, so a fold would save a
   *  state nobody sees until the search is cleared. */
  const foldDead = railQ === "" ? undefined : t("teams.foldWhileSearching");
  const toggleFold = (id: string, all: boolean) =>
    save(foldTeamGroups(gpNow, all ? railGroups.map((g) => g.id) : [id], !isFolded(id)));
  /** How many unused unnamed teams the Optimizer keeps (Settings). */
  const unnamedKept = config?.optimizer.unnamed_teams_kept ?? DEFAULT_UNNAMED_TEAMS_KEPT;
  /** The group's one bulk action: every unnamed team the rail SHOWS — the
   *  button counts those, so a search narrows what goes — in the queue or
   *  not (the queue row then says its team was deleted, exactly as a single
   *  delete leaves it). Asks once; it is a big removal. */
  // ── Sections: the headings teams are filed under ────────────────────────
  const commitGroup = (id: string | null, name: string) => {
    const trimmed = name.trim();
    if (trimmed === "") return;
    save(id == null ? addTeamGroup(gpNow, trimmed) : renameTeamGroup(gpNow, id, trimmed));
  };

  /** Saves the rename-and-colour dialog. Written ONCE because two things
   *  commit it — the Save button and Enter in the name field — and the empty
   *  check has to be the same for both or Enter would store a blank name the
   *  button refuses. */
  const commitEdit = () => {
    if (editDraft == null || shownId == null || editDraft.name.trim() === "") return;
    // A name given here is a name (`withTeamName`): an unnamed team stops
    // expiring the moment it has one.
    const current = gpNow.teams[shownId];
    if (current) updateTeam(shownId, withTeamName(current, editDraft.name.trim(), editDraft.color));
    setEditDraft(null);
  };

  /** The note card's Save: a blank note removes the key, so "no note" is
   *  stored one way (`withTeamNote`). Written whole rather than through
   *  `updateTeam`, whose patch can set a key but never take one away; the
   *  note is a label (`TEAM_LABEL_KEYS`), so the lock does not stop it. */
  const commitNote = (text: string) => {
    if (shownId == null) return;
    const current = gpNow.teams[shownId];
    if (current)
      save({ ...gpNow, teams: { ...gpNow.teams, [shownId]: withTeamNote(current, text) } });
    setNoteFor(null);
  };

  /** Deleting a group keeps its teams — they fall back to Ungrouped — so
   *  the ask says exactly that. It is still an ask: a heading the user made
   *  and arranged is a saved thing, and the house rule is that those are
   *  never removed silently. */
  const askDeleteGroup = async (id: string) => {
    const sec = gpNow.groups.find((x) => x.id === id);
    if (
      !sec ||
      !(await confirm({
        title: t("teams.deleteGroupTitle", { name: markName(sec.name) }),
        detail: t("teams.deleteGroupDetail", { ungrouped: t("teams.ungroupedGroup") }),
        action: t("common.delete"),
      }))
    )
      return;
    save(deleteTeamGroup(gpNow, id));
  };

  /**
   * A dropped team lands where it was let go: over another TEAM it takes that
   * team's slot in the rail (and its group) — the slot the drag PREVIEWED,
   * which is ahead of that team when pulled up and behind it when pulled
   * down; over a group's HEADING pulled down, it goes to the top of that
   * group, and pulled UP, to the end of the group above — again the slot
   * the preview opened. An empty or folded group, whose heading is all it
   * has, takes the team either way.
   *
   * The top, not the end: the heading sits right
   * above a group's first row, so a drag aimed at that row overshoots onto
   * the heading every third time — and "end of the group" then threw the
   * team to the bottom of the list, which read as "up is impossible". The
   * heading is also the only way into an EMPTY group, where top and end are
   * the same place.
   *
   * An UNNAMED draft moves too: filing it is a promise,
   * so it keeps the label it was born with as its name (`moveTeamTo`) and
   * stops expiring. The unnamed tail itself is never a target.
   */
  const onRailDragEnd = (e: DragEndEvent) => {
    const activeId = String(e.active.id);
    const overId = e.over?.id == null ? null : String(e.over.id);
    if (overId == null || overId === activeId) return;
    // The drop-to-delete bar: a team goes, or a heading the user made — each
    // asked exactly as its menu's Delete asks.
    if (isBin(e.over)) {
      if (activeId.startsWith(GROUP_DRAG)) void askDeleteGroup(activeId.slice(GROUP_DRAG.length));
      else void askDeleteTeam(activeId);
      return;
    }
    // A HEADING was dragged: the groups take a new order. It lands where it
    // was let go — over another heading, that heading's place; over a team,
    // the place of the group that team is in, because dropping onto a
    // group's contents plainly means "here".
    if (activeId.startsWith(GROUP_DRAG)) {
      const from = activeId.slice(GROUP_DRAG.length);
      const target = groupOfDropId(overId) ?? gpNow.teams[overId]?.group ?? null;
      const to = target == null ? -1 : gpNow.groups.findIndex((sec) => sec.id === target);
      if (to >= 0) save(moveTeamGroup(gpNow, from, to));
      return;
    }
    const moved = gpNow.teams[activeId];
    if (!moved) return;
    // Dropped on a group's own zone — or on the heading inside it, which
    // is the same place to a user.
    const target = groupOfDropId(overId);
    if (target != null) {
      const at = railGroups.findIndex((g) => g.id === target);
      const from = railGroups.findIndex((g) => g.ids.includes(activeId));
      const rest = railGroups[at]?.ids.filter((id) => id !== activeId) ?? [];
      const showsRows = rest.length > 0 && !isFolded(target);
      // Pulled UP onto a heading whose group shows rows, the preview opens
      // the gap ABOVE the heading — the end of the group drawn above it
      // (the end of a group was out of reach from
      // below). An empty or folded group has only its heading, so there it
      // still means "into this one". The unnamed tail is never a target, so
      // its heading always means the end of the group above.
      const pulledUp = from >= at;
      if (pulledUp && at > 0 && (showsRows || target === UNNAMED_GROUP)) {
        const above = railGroups[at - 1].id;
        save(moveTeamTo(gpNow, activeId, above === UNGROUPED_GROUP ? null : above, null));
        return;
      }
      if (target === UNNAMED_GROUP) return;
      // Otherwise it is filed at the top of that group.
      const first = rest[0];
      save(moveTeamTo(gpNow, activeId, target === UNGROUPED_GROUP ? null : target, first ?? null));
      return;
    }
    // Dropped on another team: take its slot, and with it its group. Slots
    // are RAIL positions (what is drawn), not storage order — two groups
    // can interleave in storage and still draw one above the other.
    const over = gpNow.teams[overId];
    if (!over || over.unnamed) return;
    const rail = railGroups.flatMap((g) => g.ids);
    const pulledDown = rail.indexOf(activeId) < rail.indexOf(overId);
    const group = railGroups.find((g) => g.ids.includes(overId));
    const next = group?.ids[group.ids.indexOf(overId) + 1] ?? null;
    save(moveTeamTo(gpNow, activeId, over.group ?? null, pulledDown ? next : overId));
  };

  const askDeleteUnnamed = async () => {
    if (
      unnamedIds.length === 0 ||
      !(await confirm({
        title: t("teams.deleteUnnamedTitle", { count: unnamedIds.length }),
        detail: t("teams.deleteUnnamedDetail"),
        action: t("common.delete"),
      }))
    )
      return;
    deleteTeams(unnamedIds);
  };

  // Window math — explicit column count so the spacer heights and the grid
  // can never disagree (the champ grid's rule). Heights are VARIADIC, so
  // instead of one pitch the grid walks per-row maxima: each grid row is as
  // tall as its tallest card (`cardHeightOf`, pure data — the cards set the
  // same number on themselves, so the sums cannot drift from the render).
  // Column width is a property of the VIEW, not of any one member (only the
  // card's HEIGHT varies), so the box is read once per view rather than per
  // row. The table has no column width — its rows span the pane — so it is
  // one column outright rather than by dividing by a sentinel.
  const colW = memberBoxW(view);
  const cols = colW == null ? 1 : Math.max(1, Math.floor((gridW + P.cardGap) / (colW + P.cardGap)));
  const rowCount = Math.ceil(filtered.length / cols);
  /** The gap the ROWS of this view really carry — 0 for the table, whose
   *  `<TableRow>`s abut. The spacers stand in for un-mounted rows, so the
   *  pitch they sum has to be the pitch the DOM lays out. */
  const rowGap = memberBoxGap(view);
  /** rowHs[i] = grid row i's height — its tallest member's `cardHeightOf`.
   *  Every card IN the row is drawn at this height (one shared bottom
   *  edge); the spacers sum the same numbers. */
  const rowHs: number[] = [];
  /** rowStarts[i] = y of grid row i; rowStarts[rowCount] = total height. */
  const rowStarts: number[] = [0];
  for (let i = 0; i < rowCount; i++) {
    let rowH = 0;
    for (const r of filtered.slice(i * cols, (i + 1) * cols)) {
      rowH = Math.max(rowH, memberBoxH(r, view));
    }
    rowHs.push(rowH);
    rowStarts.push(rowStarts[i] + rowH + rowGap);
  }
  // Row starts are measured from the FIRST ROW, so the table's sticky header
  // comes off the scroll offset before it is compared with them.
  const rowsTop = Math.max(0, scrollTop - headH);
  let firstRow = 0;
  while (firstRow < rowCount && rowStarts[firstRow + 1] <= rowsTop) firstRow += 1;
  firstRow = Math.max(0, firstRow - CARD_OVERSCAN);
  let lastRow = firstRow;
  while (lastRow < rowCount && rowStarts[lastRow] < rowsTop + viewH) lastRow += 1;
  lastRow = Math.min(rowCount, lastRow + CARD_OVERSCAN);
  // While the camera takes its picture, every row is mounted: a row the
  // window had left out would be a blank spacer in the picture.
  if (wholeForShot) {
    firstRow = 0;
    lastRow = rowCount;
  }
  const topSpacer = rowStarts[firstRow];
  const bottomSpacer = Math.max(0, rowStarts[rowCount] - rowStarts[lastRow]);
  const visible = filtered.slice(firstRow * cols, lastRow * cols);

  return (
    <Stack direction="row" sx={fillHeight}>
      {/* master list — the page's only navigation. Its width is the
          splitter's (`railW`); folded, it is taken out of the layout rather
          than squeezed, and stays mounted so its search and scroll survive. */}
      <Stack
        ref={railBoxRef}
        spacing={CONTROLS.gap.toolbar}
        sx={{
          width: railShownW,
          flexShrink: 0,
          ...FILL_HEIGHT,
          // New stands below the list: the rows stop above it instead of
          // reaching into the page's gap (`SCROLL_END`).
          "--rm-end": "0px",
          ...(railShownW <= 0 && { display: "none" }),
          ...(phone && (phoneList ? { width: "100%", display: "flex" } : { display: "none" })),
        }}
      >
        <SearchField
          placeholder={t("teams.filterTeams")}
          value={railQuery}
          onChange={setRailQuery}
        />
        {/* THE PANE holds the keyboard focus (the app's cursor idiom,
            `PANE_SX_CURSOR`): ↑ ↓ Home End walk the rail, the shown row
            wears the cursor ring. A click on a row lands focus here too, so
            the arrows work straight after the mouse. */}
        <Stack
          ref={railPaneRef}
          tabIndex={0}
          onKeyDown={(e) => {
            if (inTextField(e.target)) return;
            // Delete is the rail's own key: it asks through the same dialog
            // the ⋯ menu's Delete does, and it obeys the same lock.
            if (e.key === "Delete" && shownId != null) {
              e.preventDefault();
              if (!locked) void askDelete();
              return;
            }
            const rail = railFlat();
            const next = listStepKey(
              e.key,
              shownId == null ? -1 : rail.indexOf(shownId),
              rail.length - 1,
            );
            if (next == null) return;
            e.preventDefault();
            setPickedId(rail[next]);
          }}
          spacing={CONTROLS.gap.wrap}
          sx={{
            ...SCROLL_PANE,
            minHeight: 0,
            ...(shownId != null ? PANE_SX_CURSOR : PANE_SX_NO_CURSOR),
          }}
        >
          {gpNow.order.length === 0 && (
            <Alert severity="info" icon={false}>
              {t("teams.noTeamsYet")}
            </Alert>
          )}
          {gpNow.order.length > 0 && railIds.length === 0 && (
            <Typography variant="hint">{t("teams.noTeamMatches")}</Typography>
          )}
          {(() => {
            // A phone's list stands alone — no row is "the one
            // shown", and each row leads on (its chevron) to its team.
            const listOnly = phone && phoneList;
            const railRow = (id: string) => {
              const p = gpNow.teams[id];
              if (!p) return null;
              const v = verdicts.get(id) ?? NO_TEAM_VERDICT;
              const shown = id === shownId && !listOnly;
              return (
                <ListItemButton
                  dense
                  selected={shown}
                  data-cursor={shown ? "true" : undefined}
                  onClick={() => {
                    setPickedId(id);
                    if (phone) setPhoneList(false);
                    railPaneRef.current?.focus();
                  }}
                  // A right-click selects the row first, so the menu is about
                  // what the page now shows.
                  {...rowMenuProps(t("teams.menuTitle"), (at) => {
                    setPickedId(id);
                    setTeamMenu(at);
                  })}
                  // flexGrow 0: MUI's ListItemButton defaults to flex-grow 1 (it
                  // expects to fill a ListItem) — in the rail's flex column a
                  // lone team would stretch over the whole height. The tight
                  // inset lines the rows up under their heading — MUI's own
                  // read as an indent once headings existed
                  // — and gives the name the width back.
                  sx={{
                    ...ROUNDED,
                    flexGrow: 0,
                    px: CONTROLS.pad.tight,
                    gap: CONTROLS.gap.toolbar,
                    alignItems: "center",
                  }}
                >
                  <ColorDot color={p.color} />
                  {/* In the queue — so a disabled press on another team
                    never has its cause on a different screen. */}
                  {/* Two different marks, and they must never be confused:
                      the CALCULATOR says the optimizer queue is reserving
                      this team's gear, the PADLOCK says the team itself is
                      locked against edits. A team can wear both. */}
                  {/* No `titleAccess` on either glyph HERE: both sit ahead of
                      the name inside the row's button, whose accessible name
                      is composed from its descendants, so a word on either
                      would push itself in front of the team's own name (spec
                      `queue-pair-rule` matches `/^Trio/`). Their words reach a
                      reader through the hover plate, which is what `IconLabel`
                      is.

                      The verdict marks BELOW do carry an `aria-label`, and
                      must: they are a glyph and a colour ("2✕", a green tick),
                      unreadable to a screen reader without one, and they TRAIL
                      the name, so `/^Trio/` still holds. `teams-member-views`
                      reads one of them by that label. */}
                  {queuedTeamIds.has(id) && (
                    <IconLabel label={t("teams.queued")}>
                      <CalculateOutlined fontSize="inherit" sx={{ color: "text.secondary" }} />
                    </IconLabel>
                  )}
                  {p.locked && (
                    <IconLabel label={t("teams.locked")}>
                      <LockRounded fontSize="inherit" sx={{ color: "text.secondary" }} />
                    </IconLabel>
                  )}
                  <TeamRailName
                    name={p.name}
                    note={p.note}
                    sx={{
                      flex: 1,
                      ...(p.unnamed ? UNNAMED_TEXT : {}),
                    }}
                  />
                  {/* WHAT THE TEAM CARRIES beyond its members:
                      a battle plan, an optimizer setup — each
                      the glyph its own screen wears (the Battle plan tab's,
                      the Optimizer's), so the mark reads as "that, here".
                      Trailing the name, so they may say their own. */}
                  {p.battle.plan.length > 0 && (
                    <IconLabel label={t("teams.railHasPlan")}>
                      <AccountTreeRounded
                        fontSize="inherit"
                        aria-label={t("teams.railHasPlan")}
                        sx={{ color: "text.secondary" }}
                      />
                    </IconLabel>
                  )}
                  {teamHasOptimizerSetup(p) && (
                    <IconLabel label={t("teams.railHasSetup")}>
                      <TuneRounded
                        fontSize="inherit"
                        aria-label={t("teams.railHasSetup")}
                        sx={{ color: "text.secondary" }}
                      />
                    </IconLabel>
                  )}
                  {/* Where it fights, as the mode's glyph — the place is the hover. */}
                  {p.battle.place && (
                    <IconLabel label={placeLabel(t, p.battle.place)}>
                      <Box sx={{ display: "flex", color: "text.secondary" }}>
                        <ModeGlyph place={p.battle.place} />
                      </Box>
                    </IconLabel>
                  )}
                  {/* The size and the verdict are ONE cell
                      — see `RailVerdictCell` for what the number
                      and its colour mean. */}
                  <RailVerdictCell v={v} />
                  {listOnly && (
                    <ChevronRightRounded fontSize="small" sx={{ color: "text.secondary" }} />
                  )}
                </ListItemButton>
              );
            };
            /** One group's heading. The two built-ins carry the catalog's
             *  words and no edit verbs — they are not things a user made, so
             *  there is nothing to rename or delete. A group the user made
             *  carries its ⋯ menu, and Ungrouped only shows at all once a
             *  group exists to be ungrouped FROM. */
            const groupHead = (g: (typeof railGroups)[number]) => {
              // The fold mark and the name both fold the group.
              const fold = (label: string) => (
                <>
                  <GroupFold
                    label={label}
                    open={!isFolded(g.id)}
                    dead={foldDead}
                    onToggle={(all) => toggleFold(g.id, all)}
                  />
                  <TruncatedText
                    variant="hint"
                    sx={{ flex: 1, cursor: foldDead ? undefined : "pointer" }}
                    text={label}
                    onClick={(e) => foldDead == null && toggleFold(g.id, e.ctrlKey || e.metaKey)}
                  />
                </>
              );
              if (g.id === UNNAMED_GROUP)
                return (
                  <Stack
                    direction="row"
                    sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, pt: CONTROLS.pad.tight }}
                  >
                    {fold(t("teams.unnamedGroup"))}
                    {/* The one bulk verb the page has, where a user group's ⋯
                        sits: unnamed teams are cheap by
                        design, so throwing them all away is one press and one
                        ask. Red, because it destroys. */}
                    {g.ids.length > 0 && (
                      <IconLabel label={t("teams.deleteUnnamed", { count: unnamedIds.length })}>
                        <IconButton
                          color="error"
                          aria-label={t("teams.deleteUnnamed", { count: unnamedIds.length })}
                          onClick={() => void askDeleteUnnamed()}
                        >
                          <BinIcon fontSize="inherit" />
                        </IconButton>
                      </IconLabel>
                    )}
                  </Stack>
                );
              if (!showGroupHeads) return null;
              return (
                <Stack
                  direction="row"
                  {...(g.builtin
                    ? {}
                    : rowMenuProps(
                        t("teams.groupTitle"),
                        (at) => setGroupMenu({ id: g.id, ...at }),
                        { heading: true },
                      ))}
                  sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, pt: CONTROLS.pad.tight }}
                >
                  {fold(g.name ?? t("teams.ungroupedGroup"))}
                  {!g.builtin && (
                    // The heading around this is the group's DRAG handle, and
                    // a press that reaches it would start a drag instead of
                    // opening the menu.
                    <Box component="span" onPointerDown={(e) => e.stopPropagation()}>
                      <MoreButton onOpen={(at) => setGroupMenu({ id: g.id, ...at })} />
                    </Box>
                  )}
                </Stack>
              );
            };
            return (
              <DndContext
                sensors={railSensors}
                collisionDetection={SORTABLE_COLLISION}
                autoScroll={BOARD_AUTOSCROLL}
                onDragEnd={onRailDragEnd}
              >
                {/* A locked team still moves, but it is not deleted: no bar. */}
                <DropBin
                  label={t("common.dropDelete")}
                  takes={(id) => {
                    if (id.startsWith(GROUP_DRAG)) return true;
                    const of = gpNow.teams[id];
                    return of != null && teamEditable(of);
                  }}
                />
                {/* The row slides only within the rail; its ghost travels to
                    the bar. */}
                <DragGhost
                  label={(id) =>
                    id.startsWith(GROUP_DRAG)
                      ? (gpNow.groups.find((g) => g.id === id.slice(GROUP_DRAG.length))?.name ?? "")
                      : (gpNow.teams[id]?.name ?? "")
                  }
                />
                {/* ONE sortable context over every named team, so a drag can
                    cross a heading — that crossing IS how a team is filed,
                    and a context per section would have made it impossible. */}
                {/* Headings AND teams in one sortable list, in the order the
                    rail draws them — a heading has to be an item for its own
                    drag to have anywhere to land, and the teams have to be
                    items so a drag can cross a heading (that crossing IS how
                    a team is filed). */}
                <SortableContext
                  items={railGroups.flatMap((g) => {
                    const ids = isFolded(g.id) ? [] : g.ids;
                    return g.id === UNNAMED_GROUP ? ids : [`${GROUP_DRAG}${g.id}`, ...ids];
                  })}
                  strategy={verticalListSortingStrategy}
                >
                  {railGroups.map((g) => (
                    // A column, so the group's own trailing verb can centre
                    // under the list it acts on.
                    <Box key={g.id} sx={{ display: "flex", flexDirection: "column" }}>
                      <GroupHead id={g.id} draggable={!g.builtin}>
                        {groupHead(g)}
                        {/* A section with nothing in it still says what it is
                            FOR — otherwise a heading just made reads as
                            broken rather than as empty. */}
                        {g.ids.length === 0 && !g.builtin && !isFolded(g.id) && (
                          <Typography variant="hint" sx={{ pl: CONTROLS.pad.tight }}>
                            {t("teams.groupEmpty")}
                          </Typography>
                        )}
                      </GroupHead>
                      {(isFolded(g.id) ? [] : g.ids).map((id) => (
                        <SortableRailRow key={id} id={id} draggable>
                          {railRow(id)}
                        </SortableRailRow>
                      ))}
                    </Box>
                  ))}
                </SortableContext>
              </DndContext>
            );
          })()}
        </Stack>
        {/* Four ways to get a team, at the foot of the list they land in —
            one button, its menu the four. */}
        <Button
          ref={newRef}
          fullWidth
          startIcon={<AddRounded />}
          endIcon={<ArrowDropDownRounded />}
          onClick={(e) => setNewAt(menuUnder(e.currentTarget))}
        >
          {t("common.new")}
        </Button>
        <RowMenu
          at={newAt}
          onClose={() => setNewAt(null)}
          heading={t("common.new")}
          act={[
            <MenuRow
              key="team"
              dense
              icon={<MenuIcon of="newTeam" />}
              label={t("teams.newTeam")}
              onClick={() => {
                setNewAt(null);
                setNaming("");
              }}
            />,
            // Sections are OPT-IN: nothing about the rail changes until a
            // first one is made.
            <MenuRow
              key="group"
              dense
              icon={<MenuIcon of="newGroup" />}
              label={t("teams.newGroup")}
              onClick={() => {
                setNewAt(null);
                setNamingGroup({ id: null, name: "" });
              }}
            />,
            // The champions you just fought with ARE the team you want to
            // build.
            <MenuRow
              key="battle"
              dense
              icon={<MenuIcon of="fromBattle" />}
              label={t("teams.fromBattle")}
              trailing={<SubmenuMark />}
              onClick={() => {
                setNewAt(null);
                setSeedAt(newRef.current);
              }}
            />,
            // A team somebody saved to a file — ADDED, one at a time. The
            // whole-PC move stays in Settings → Backup & sync.
            <MenuRow
              key="import"
              dense
              icon={<MenuIcon of="importFile" />}
              label={t("teams.import")}
              onClick={() => {
                setNewAt(null);
                void importOne();
              }}
            />,
          ]}
        />
      </Stack>

      {!phone && (
        <PaneSplitter
          width={railShownW}
          onWidth={setRailW}
          open={P.rail}
          min={P.railMin}
          max={P.railMax}
          foldBelow={P.railFold}
          pane={railBoxRef}
          labels={{ unfold: t("teams.railUnfold"), resize: t("teams.railResize") }}
        />
      )}

      {/* detail — an EMBEDDED collection, so it names itself (the app bar
          already says "Teams"). */}
      {phone && phoneList ? null : team && shownId != null ? (
        <Stack
          ref={teamPaneRef}
          // Focusable, so a click anywhere in the team selects it for F2.
          tabIndex={-1}
          spacing={CONTROLS.gap.toolbar}
          sx={{ ...FLEX_FILL, ...fillHeight, minWidth: 0, outline: "none" }}
        >
          {/* On a phone the page scrolls: the heading and the tabs are its
              head band, pinned. */}
          <HeadBand off={!pageScrolls}>
            <Stack spacing={CONTROLS.gap.toolbar}>
              {/* The team's ONE heading: its name, where it fights, and the
              verbs. An embedded collection names itself (the app bar already
              says "Teams"). */}
              <Stack
                direction="row"
                // The team's heading opens the team's menu, as its rail row does.
                {...rowMenuProps(t("teams.menuTitle"), setTeamMenu, { heading: true })}
                sx={{
                  alignItems: "center",
                  gap: CONTROLS.gap.toolbar,
                  minHeight: CONTROLS.buttonHeight,
                  // A phone's header is ONE line — the name gives way.
                  flexWrap: phone ? "nowrap" : "wrap",
                }}
              >
                {/* A phone's way back to the list, beside the name. */}
                {phone && <BackButton onClick={() => setPhoneList(true)} />}
                {/* The name alone: where it fights is the Where card's and the rail
                glyph's to say. */}
                <SectionTitle>{team.name}</SectionTitle>
                <Box sx={{ flex: 1 }} />
                {team.unnamed && (
                  <Explainer wrap tip={t("teams.unnamedRailHint", { count: unnamedKept })}>
                    <Button onClick={() => setEditDraft({ name: "", color: team.color })}>
                      {t("teams.nameTeam")}
                    </Button>
                  </Explainer>
                )}
                <TeamPresses
                  playing={
                    playingHere ? (
                      <PlayingRunPresses team={fieldedTeam} how={battleRun.options.how} />
                    ) : null
                  }
                  way={fieldedTeam ? pressWay : null}
                  prePlay={fieldedTeam != null && runPrePlay(pressPick, fieldedTeam) !== "off"}
                  playWhy={playWhy}
                  playTip={playTip}
                  onPlay={play}
                  onWays={setWayMenu}
                  onOptimize={optimize}
                  inQueue={inQueue}
                  queueBlocked={queueBlock != null}
                  queueHint={queueHint}
                  onQueue={queue}
                  equipWhy={applyAllHint}
                  onEquip={() => setApplying(restorable.map((r) => r.heroId))}
                  locked={locked}
                  onLock={toggleLock}
                  onMenu={setTeamMenu}
                  compact={phone}
                />
                {fieldedTeam && (
                  <PickMenu
                    anchorEl={wayMenu}
                    open={wayMenu != null && !playingHere}
                    onClose={() => setWayMenu(null)}
                    width={CONTROLS.runRail}
                    rowCount={wayRows.length + 4}
                    neverFilter
                  >
                    {wayRows}
                    <Divider />
                    <PickMenuHeading>{t("battleRun.thisRun")}</PickMenuHeading>
                    {/* No room beside the press here: the Run card's fields sit
                    under the ways, the same values. */}
                    <Stack
                      spacing={CONTROLS.pad.dense}
                      sx={{ px: CONTROLS.pad.page, pb: CONTROLS.pad.box }}
                    >
                      <RunSettingFields place={fieldedTeam.place} />
                    </Stack>
                  </PickMenu>
                )}
              </Stack>

              {/* The three tabs of one team — who and where, the battle plan
              with its goal, the gear they wear. TABS, not a button row: they
              swap what stands below them and set nothing. */}
              <ViewTabs
                ariaLabel={t("teams.tabs")}
                value={shownTab}
                onChange={(v) => {
                  setTab(v);
                  setSolo(null);
                }}
                tabs={[
                  {
                    value: "team" as Tab,
                    label: t("teams.tabTeam"),
                    icon: <GroupsRounded sx={{ fontSize: CONTROLS.actionGlyph }} />,
                  },
                  ...(fieldedTeam
                    ? [
                        {
                          value: "plan" as Tab,
                          label: t("teams.tabPlan"),
                          icon: <AccountTreeRounded sx={{ fontSize: CONTROLS.actionGlyph }} />,
                        },
                      ]
                    : []),
                  {
                    value: "gear" as Tab,
                    label:
                      // The worst of the three, as the team list's own cell.
                      goneTotal > 0
                        ? t("teams.tabGearGone", { count: goneTotal })
                        : emptyTotal > 0
                          ? t("teams.tabGearEmpty", { count: emptyTotal })
                          : restorable.length > 0
                            ? t("teams.tabGearDrifted", { count: restorable.length })
                            : t("teams.tabGear"),
                    icon: <Inventory2Outlined sx={{ fontSize: CONTROLS.actionGlyph }} />,
                  },
                ]}
                trailing={
                  <>
                    {/* Said beside the tabs only when the lock REFUSED an edit
                    (a refusal must say so where the
                    user looks). That the team is locked at all the header's
                    lock already shows. */}
                    {locked && refusedFor === shownId && (
                      <Stack
                        direction="row"
                        role="status"
                        sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, color: "warning.main" }}
                      >
                        <LockRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
                        <Typography variant="hint" sx={{ color: "inherit" }}>
                          {t("teams.lockedBlocked")}
                        </Typography>
                      </Stack>
                    )}
                    {/* WHILE IT TRIES BETTER MOVES: in the run line's own slot
                    beside the tabs, so the search
                    starting or ending moves nothing — a line of its own
                    pushed the tabs and everything under them down. */}
                    {ownRun?.step?.k === "searching" ? (
                      <SearchStrip step={ownRun.step} />
                    ) : (
                      runLine && (
                        <TruncatedText
                          variant="hint"
                          sx={{ minWidth: 0, color: ownRun?.step ? undefined : "error.main" }}
                          text={runLine}
                        />
                      )
                    )}
                    <Box sx={{ flex: 1 }} />
                    {/* Always laid out, hidden off the Battle plan tab: the row
                    keeps its height whichever tab is picked. */}
                    <Box sx={{ visibility: shownTab === "plan" ? "visible" : "hidden" }}>
                      <PlanUndoButtons undo={planUndo} />
                    </Box>
                  </>
                }
              />
            </Stack>
          </HeadBand>

          {shownTab === "team" && (
            <Box
              sx={{
                ...FLEX_FILL,
                overflowY: "auto",
                ...SCROLL_END,
                ...PHONE_GROWS,
                pr: CONTROLS.pad.tight,
              }}
            >
              <EditLock why={lockedWhy}>
                <TeamFace
                  team={team}
                  teamId={shownId!}
                  teams={gp!.teams}
                  fieldedTeam={fieldedTeam}
                  champById={champById}
                  heroOf={heroOf}
                  onChange={patchTeam}
                  onAdd={() => setAdding(true)}
                  onRemove={onRemoveOne}
                  onRemoveMany={(ids) => shownId != null && removeMembers(shownId, ids)}
                  onReplace={setReplacing}
                  onOpenPlan={(typeId) => {
                    setSolo(typeId);
                    setPlanSide("skillPriorities");
                    setTab("plan");
                  }}
                  memberFilter={memberFilter}
                  onOpenBattleGoal={() => {
                    setPlanSide("battleGoal");
                    setTab("plan");
                  }}
                />
              </EditLock>
              {/* Last on the tab, so its growing moves no control. */}
              <Box sx={{ mt: CONTROLS.gap.section }}>
                <TeamNoteCard
                  key={shownId}
                  note={team.note}
                  unnamed={team.unnamed === true}
                  editing={noteFor === shownId}
                  onEditing={(open) => setNoteFor(open ? shownId : null)}
                  onSave={commitNote}
                />
              </Box>
            </Box>
          )}
          {shownTab === "plan" && fieldedTeam && copySources && (
            // No scroller of its own: the tab's cards take the height that is
            // left and scroll THEMSELVES (`BesideMoves`).
            <Box sx={{ ...FLEX_FILL, display: "flex", flexDirection: "column" }}>
              {/* Every face of the plan and its battle goal opens her card as
                  this team's plan shows her (same screen, same card). */}
              <PlanFaceTeamContext value={fieldedTeam}>
                <BattleTab
                  key={shownId}
                  fieldedTeam={fieldedTeam}
                  sources={copySources}
                  solo={solo}
                  side={planSide}
                  onSide={setPlanSide}
                  runAhead={runPlaysAhead(battleRun)}
                  kitFilter={kitFilter}
                  onPlan={(patch) => patchBattle({ ...team.battle, ...battlePatchOf(patch) })}
                  onRules={(battleGoal) => patchBattle({ ...team.battle, battleGoal })}
                  lockedWhy={lockedWhy}
                  onReorder={
                    locked
                      ? undefined
                      : (from, before) => {
                          // The rail counts the members the fight can FIELD
                          // (`fieldTeam` leaves out whoever is gone from the
                          // account); `team.order` still holds them, so both
                          // ends are mapped back onto it before the ONE mover.
                          const present = team.order.flatMap((heroId, i) =>
                            champById.has(heroId) ? [i] : [],
                          );
                          const at = present[from];
                          if (at == null) return;
                          const next = moveMember(team.order, fieldSize(fieldedTeam.place), at, {
                            zone: "gap",
                            index: present[before] ?? team.order.length,
                          });
                          if (next.some((id, i) => id !== team.order[i]))
                            patchTeam({ order: next });
                        }
                  }
                />
              </PlanFaceTeamContext>
            </Box>
          )}
          {shownTab === "gear" && (
            <>
              <CollectionHeader
                toolbar={
                  // Search and Filter share one row (a phone's
                  // search takes what Filter leaves).
                  <Stack
                    direction="row"
                    sx={{
                      alignItems: "center",
                      gap: CONTROLS.gap.toolbar,
                      minWidth: 0,
                      ...(phone && { flex: 1, "& > :first-child": { flex: 1, minWidth: 0 } }),
                    }}
                  >
                    {memberSearch(false)}
                    {memberFilterBar}
                    {/* A phone: the list's verbs in a sheet, at the row's end. */}
                    {phone && (
                      <PickerSummary compact heading={t("teams.gearVerbs")} summary="">
                        {gearActions}
                      </PickerSummary>
                    )}
                  </Stack>
                }
                actions={phone ? undefined : gearActions}
              />
              {contested.size > 0 && (
                <ContestedAlert
                  what={[...contested]
                    .map(([pieceId, heroes]) =>
                      t("teams.contestedPiece", {
                        label: pieceLabelOf(team, pieceById, pieceId, t),
                        holders: heroes.map(heroName).join(", "),
                      }),
                    )
                    .join("; ")}
                  onResolve={() => void askResolveContested()}
                />
              )}

              {rows.length === 0 && (
                <Alert severity="info" icon={false}>
                  {t("teams.emptyTeam")}
                </Alert>
              )}

              <Box
                ref={measureHost}
                onScroll={(e) => {
                  const top = (e.target as HTMLDivElement).scrollTop;
                  // Synchronous like the champ grid: the browser has already
                  // moved the pixels — an async commit paints a blank band on a
                  // fast wheel (see ChampGrid's scroll comment).
                  // eslint-disable-next-line @eslint-react/dom-no-flush-sync
                  flushSync(() => setScroll({ key: viewKey, top }));
                }}
                sx={{ ...SCROLL_PANE, ...FLEX_FILL, overflowAnchor: "none" }}
              >
                <Box ref={measureGrid} data-shot="team-gear">
                  {view === "table" ? (
                    // THE champion table's own rows (`champRows.tsx`) — same
                    // columns, widths, hover and identity cell as the Champions
                    // screen, virtualized the same way with spacer rows. Sorting
                    // is not offered: a team's members are shown in the team's
                    // own order.
                    <Table
                      ref={teamTable}
                      stickyHeader
                      sx={{
                        tableLayout: "fixed",
                        width: TABLE_WIDTH,
                        ...TABULAR,
                        ...teamPinSx,
                      }}
                    >
                      <TableHead>
                        <ChampTableHead
                          assumedIgnoreDef={assumedIgnoreDef}
                          damageTip={ROSTER_DAMAGE_TIP}
                          ehpTip={(ignoreDef) =>
                            t("champTable.ehpAssumedTip", {
                              ignoreDef,
                              card: t("settings.championStats"),
                              page: t("nav.settings"),
                            })
                          }
                          trailing={
                            <TableCell sx={{ width: P.stateCol }}>
                              {t("teams.colGearState")}
                            </TableCell>
                          }
                        />
                      </TableHead>
                      <TableBody>
                        {topSpacer > 0 && (
                          <TableRow style={{ height: topSpacer }}>
                            <TableCell colSpan={COLUMN_COUNT + 1} sx={SPACER_CELL_SX} />
                          </TableRow>
                        )}
                        {visible.map((row) => {
                          const rd = memberRowData(
                            row,
                            pieceById,
                            data.tags,
                            assumedIgnoreDef,
                            rosterDamage?.get(row.heroId),
                          );
                          return rd == null ? null : (
                            <ChampTableRow
                              key={row.heroId}
                              data={rd}
                              account={data}
                              heroOf={heroOf}
                              aura={row.shown ? auras.get(row.shown.typeId) : null}
                              focus={memberFocus}
                              rosterDamage={rosterDamage}
                              saved={savedOfRow(row)}
                              menu={
                                faces && row.champ
                                  ? {
                                      title: row.name,
                                      open: (at) => faces.openMenu(row.heroId, at),
                                    }
                                  : undefined
                              }
                              trailing={
                                <TableCell>
                                  {row.drift && <GearStateGlyph drift={row.drift} />}
                                </TableCell>
                              }
                            />
                          );
                        })}
                        {bottomSpacer > 0 && (
                          <TableRow style={{ height: bottomSpacer }}>
                            <TableCell colSpan={COLUMN_COUNT + 1} sx={SPACER_CELL_SX} />
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  ) : (
                    <>
                      <Box sx={{ height: topSpacer }} />
                      <Box
                        sx={{
                          display: "grid",
                          // Cards STRETCH to fill the pane (their content is a
                          // two-column body that reads better wide); tiles keep
                          // their own box so a half-empty last row does not
                          // stretch four portraits across the window.
                          gridTemplateColumns:
                            view === "card"
                              ? `repeat(${cols}, minmax(0, 1fr))`
                              : `repeat(${cols}, ${P.tileW}px)`,
                          gap: `${P.cardGap}px`,
                          justifyContent: "start",
                        }}
                      >
                        {visible.map((row, i) =>
                          view === "card" ? (
                            <MemberCard
                              key={row.heroId}
                              row={row}
                              height={rowHs[Math.floor((firstRow * cols + i) / cols)] ?? P.cardBase}
                              data={data}
                              heroOf={heroOf}
                              pieceById={pieceById}
                              champById={champById}
                              online={online}
                              assumedIgnoreDef={assumedIgnoreDef}
                              damageRow={rosterDamage?.get(row.heroId)}
                              aura={row.shown ? auras.get(row.shown.typeId) : null}
                              onApply={onApplyOne}
                              onUpdate={onUpdateOne}
                              onRemove={onRemoveOne}
                              onReplace={setReplacing}
                              lockedWhy={lockedWhy}
                            />
                          ) : (
                            <MemberTile
                              key={row.heroId}
                              row={row}
                              saved={savedOfRow(row)}
                              data={data}
                              heroOf={heroOf}
                            />
                          ),
                        )}
                      </Box>
                      <Box sx={{ height: bottomSpacer }} />
                    </>
                  )}
                </Box>
              </Box>
            </>
          )}
        </Stack>
      ) : (
        <Alert severity="info" icon={false} sx={{ alignSelf: "flex-start" }}>
          {t("teams.noTeamPicked")}
        </Alert>
      )}

      {/* THE team's menu (`RowMenu`): its rail row, its heading and its ⋯. */}
      <RowMenu
        at={teamMenu}
        onClose={() => setTeamMenu(null)}
        // No header: the team is the row right-clicked, and the menu reads
        // like a champion's.
        // The header's verbs, in the header's order:
        // a right-click on the team reaches what its buttons do.
        act={[
          <MenuRow
            key="play"
            dense
            icon={<MenuIcon of="play" />}
            label={fieldedTeam ? t(`teamFight.${pressWay}`) : t("teams.play")}
            detail={playWhy ?? (fightsHere ? playTip : undefined)}
            disabled={playWhy != null}
            onClick={() => {
              setTeamMenu(null);
              play();
            }}
          />,
          <MenuRow
            key="optimize"
            dense
            icon={<MenuIcon of="optimize" />}
            label={t("teams.optimizeThis")}
            onClick={() => {
              setTeamMenu(null);
              optimize();
            }}
          />,
          // Worded as a champion's menu words it (`champTable.queueAdd`).
          <MenuRow
            key="queue"
            dense
            icon={<MenuIcon of="queue" />}
            label={inQueue ? t("teams.queued") : t("champTable.queueAdd")}
            detail={queueBlock ?? t("teams.queueAddDetail")}
            disabled={queueBlock != null}
            onClick={() => {
              setTeamMenu(null);
              queue();
            }}
          />,
          // A phone's header has no Equip team press — here it is.
          ...(phone
            ? [
                <MenuRow
                  key="equip"
                  dense
                  icon={<MenuIcon of="gear" />}
                  label={t("teams.equipTeam")}
                  detail={applyAllHint}
                  disabled={applyAllHint != null}
                  onClick={() => {
                    setTeamMenu(null);
                    setApplying(restorable.map((r) => r.heroId));
                  }}
                />,
              ]
            : []),
        ]}
        change={[
          // THE way out of the lock, first in the menu as well as in the
          // header: a user who locked a team and put it down finds it by
          // opening the menu they used to lock it.
          <MenuRow
            key="lock"
            dense
            icon={locked ? <MenuIcon of="unlockTeam" /> : <MenuIcon of="lockTeam" />}
            onClick={() => {
              setTeamMenu(null);
              toggleLock();
            }}
            label={locked ? t("teams.unlock") : t("teams.lock")}
          />,
          <MenuRow
            key="rename"
            dense
            icon={<MenuIcon of="rename" />}
            onClick={() => {
              setTeamMenu(null);
              renameTeam?.();
            }}
            label={t("teams.renameMenu")}
            trailing={<MenuHint>{t("teams.renameKey")}</MenuHint>}
          />,
          // The team's note: a label like its name, so a locked team keeps it.
          // It opens the note card's editor on the Team tab.
          <MenuRow
            key="note"
            dense
            icon={<MenuIcon of="editNote" />}
            disabled={team?.unnamed === true}
            detail={team?.unnamed ? t("teams.noteNameFirst") : undefined}
            onClick={() => {
              setTeamMenu(null);
              if (shownId == null) return;
              setTab("team");
              setNoteFor(shownId);
            }}
            label={t("teams.noteMenu")}
          />,
          <MenuRow
            key="clone"
            dense
            icon={<MenuIcon of="duplicate" />}
            onClick={() => {
              setTeamMenu(null);
              cloneTeam();
            }}
            label={t("teams.cloneMenu")}
          />,
          <MenuRow
            key="export"
            dense
            icon={<MenuIcon of="exportFile" />}
            onClick={() => {
              setTeamMenu(null);
              void exportOne();
            }}
            label={t("teams.exportMenu")}
          />,
          <Divider key="clears" />,
          // Two CLEARS, one per half of the team: each
          // empties its half and leaves the other, members and saved gear
          // included.
          <MenuRow
            key="clearBattle"
            dense
            destructive
            icon={<MenuIcon of="clearBattleSettings" />}
            disabled={locked}
            onClick={() => {
              setTeamMenu(null);
              void askClearBattle();
            }}
            label={t("teams.clearBattleMenu")}
          />,
          <MenuRow
            key="clearOptimizer"
            dense
            destructive
            icon={<MenuIcon of="clearOptimizerSettings" />}
            disabled={locked}
            onClick={() => {
              setTeamMenu(null);
              void askClearOptimizer();
            }}
            label={t("teams.clearOptimizerMenu")}
          />,
        ]}
        // Filing by MENU as well as by drag: the drag is the fast way, and
        // this is the one that can be SEEN, the same pairing the Optimizer's
        // member chips make. Only once a section exists, and never for an
        // unnamed draft: it is swept on its own.
        arrange={
          showGroupHeads && team != null && !team.unnamed
            ? [
                <SubmenuRow
                  key="move"
                  icon={<MenuIcon of="moveToGroup" />}
                  label={t("teams.moveToGroup")}
                >
                  {(closeSub) =>
                    [
                      ...gpNow.groups.map((sec) => ({
                        id: sec.id as string | null,
                        name: sec.name,
                      })),
                      { id: null as string | null, name: t("teams.ungroupedGroup") },
                    ].map((target) => (
                      <ValueMenuRow
                        key={target.id ?? UNGROUPED_GROUP}
                        dense
                        selected={(team.group ?? null) === target.id}
                        onClick={() => {
                          closeSub();
                          setTeamMenu(null);
                          if (shownId) save(moveTeamTo(gpNow, shownId, target.id, null));
                        }}
                        label={target.name}
                      />
                    ))
                  }
                </SubmenuRow>,
              ]
            : undefined
        }
        del={{ label: t("teams.deleteMenu"), disabled: locked, run: () => void askDelete() }}
      />

      {/* a group heading's menu */}
      <RowMenu
        at={groupMenu}
        onClose={() => setGroupMenu(null)}
        heading={t("teams.groupTitle")}
        name={gpNow.groups.find((x) => x.id === groupMenu?.id)?.name}
        change={[
          <MenuRow
            key="rename"
            dense
            icon={<MenuIcon of="rename" />}
            onClick={() => {
              const sec = gpNow.groups.find((x) => x.id === groupMenu?.id);
              setGroupMenu(null);
              if (sec) setNamingGroup({ id: sec.id, name: sec.name });
            }}
            label={t("teams.renameGroup")}
          />,
        ]}
        del={{
          label: t("teams.deleteGroup"),
          run: () => {
            const id = groupMenu?.id;
            if (id) void askDeleteGroup(id);
          },
        }}
      />

      {/* a section's name — one dialog for making and renaming, because it
          is the same question either way. */}
      {seedAt && (
        <FightSeedMenu
          anchor={seedAt}
          accountId={data.accountId}
          roster={data.champions}
          champOf={rosterRowById}
          onClose={() => setSeedAt(null)}
          onPick={(pick) => {
            // Named by WHERE it fought, through the one
            // place namer; a stage the corpus cannot place falls back to who.
            const place = placeOfStageId(pick.stageId);
            void createTeam(
              place ? placeLabel(t, place) : pick.label,
              null,
              pick.members.map((m) => m.heroId),
              place,
              // The build that fought, where the capture kept one.
              // Empty for the live squad and for a fight archived
              // before gear was recorded — the team then freezes current gear,
              // exactly as it did before.
              pick.gear,
              // …and the capture itself, so an arena fight can aim the Enemy
              // card from its own opponents.
              pick.key,
            );
          }}
        />
      )}
      {namingGroup != null && (
        <NameDialog
          label={t("teams.groupName")}
          kind="group"
          initial={namingGroup.name}
          taken={gpNow.groups.map((g) => g.name)}
          action={t("common.save")}
          onSubmit={(name) => commitGroup(namingGroup.id, name)}
          onClose={() => setNamingGroup(null)}
        />
      )}

      {/* The per-member asks, fired from the pending ids the cards set. A
          card's button only records WHO was asked about (a stable setter,
          so the memo holds); the ask itself needs `team` and the store,
          which only exist below this page's early return. `ConfirmRunner`
          is a child so its effect is a hook of ITS OWN — not one of this
          component's, which could not legally sit here. */}
      {pendingUpdate != null && shownId != null && (
        <ConfirmRunner
          key={`u${pendingUpdate}`}
          run={() => askUpdateMember(shownId, pendingUpdate)}
          onDone={() => setPendingUpdate(null)}
        />
      )}
      {pendingRemove != null && shownId != null && (
        <ConfirmRunner
          key={`r${pendingRemove}`}
          run={() => askRemoveMember(shownId, pendingRemove)}
          onDone={() => setPendingRemove(null)}
        />
      )}

      {/* new team name */}
      {naming != null && (
        <TeamNameDialog
          label={t("teams.teamName")}
          initial={naming}
          taken={Object.values(gpNow.teams).map((team) => team.name)}
          groups={gpNow.groups}
          // The verb makes the thing, so it says so — a dialog that has not
          // created the team yet must not offer to "save" it.
          action={t("teams.create")}
          onSubmit={(name, group) => void createTeam(name, group)}
          onClose={() => setNaming(null)}
        />
      )}

      {/* rename + colour */}
      {editDraft != null && shownId != null && (
        <AppDialog
          open
          onClose={() => setEditDraft(null)}
          action={{
            label: t("common.save"),
            onClick: commitEdit,
            disabled: editDraft.name.trim() === "",
          }}
        >
          <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
            <ColorField
              value={editDraft.color}
              onChange={(hex) => setEditDraft({ ...editDraft, color: hex })}
            />
            <TextField
              autoFocus
              fullWidth
              // The whole name selected, as F2 leaves it everywhere: typing
              // replaces it, and the field shows at once that it has the focus.
              onFocus={(e) => e.target.select()}
              label={t("teams.teamName")}
              value={editDraft.name}
              onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
              // Enter is Save, exactly as in the two dialogs above: a name
              // typed into a one-field box is finished when the user says
              // so, and reaching for the mouse to confirm it is a stutter.
              onKeyDown={(e) => e.key === "Enter" && commitEdit()}
            />
          </Stack>
        </AppDialog>
      )}

      {/* add champions: the ONE champion picker, in select mode — applying
          snapshots the checked champions' current gear into this team. */}
      {adding && shownId != null && (
        <ChampSelectDialog
          data={data}
          heroOf={heroOf}
          onSaveTags={saveTags}
          title={t("teams.addDialogTitle")}
          applyLabel={t("teams.addDialogApply")}
          onApply={(ids) => {
            const current = gpNow.teams[shownId];
            if (current && ids.length > 0) {
              updateTeam(shownId, addTeamMembers(current, ids, champById));
            }
            setAdding(false);
          }}
          onClose={() => setAdding(false)}
        />
      )}

      {replacing != null && shownId != null && team && (
        <ReplaceMemberDialog
          data={data}
          heroOf={heroOf}
          name={memberName(team, replacing)}
          onSaveTags={saveTags}
          onReplace={(to) => {
            const current = gpNow.teams[shownId];
            if (current) updateTeam(shownId, replaceTeamMember(current, replacing, to, champById));
            setReplacing(null);
          }}
          onClose={() => setReplacing(null)}
        />
      )}

      {note && <FloatingNote text={note.text} tone={note.error ? "error" : "ok"} />}

      {/* The apply dialog is the SHARED equip-plan flow (equipPlan.tsx) —
          preview per member, one explicit confirm, sequential walk. This
          page only translates a team into targets: the restorable ids per
          member, plus a mark on every slot whose saved piece left the
          account (the plan can't know a piece it was never given). */}
      {applying != null && team && shownId != null && (
        <EquipPlanDialog
          data={data}
          heroOf={heroOf}
          title={t("teams.equipPlanTitle", { name: markName(team.name) })}
          targets={teamEquipTargets(t, team, applying, pieceById)}
          alerts={
            goneNotes.length > 0 ? (
              <Alert severity="warning" sx={{ mt: CONTROLS.gap.toolbar }}>
                {nameMarks(
                  t("teams.goneAlert", { count: goneNotes.length, list: goneNotes.join(", ") }),
                )}
              </Alert>
            ) : undefined
          }
          // No "save as the team's gear" offer here, deliberately:
          // this screen already SHOWS the team's saved gear, with
          // Update beside every member to re-freeze it. The offer belongs
          // where the team's gear is NOT on screen — the Optimizer, equipping
          // a build onto a member.
          onSaveTags={saveTags}
          onClose={() => setApplying(null)}
        />
      )}
    </Stack>
  );
}

// ------------------------------ the battle tab -------------------------------

/** What stands beside the Moves card on the Battle plan tab. "search" is
 *  how far "Find better skill casts" looks: the plan's own, never a start's. */
type PlanSide = "skillPriorities" | "battleGoal" | "search";

/** The Battle plan tab's bar: which side shows, the preview, driving, and
 *  copying from another team. */
export function PlanBar(p: {
  side: PlanSide;
  onSide: (side: PlanSide) => void;
  /** An arena: no battle goal to set. */
  pvp: boolean;
  goalMark: ReactNode;
  /** The search's mark on its tab: how far back it looks, when it looks. */
  searchMark: ReactNode;
  /** The board put up over the live one, by name. */
  board: string | null;
  preview: boolean;
  onPreview: () => void;
  apply: PlanApply;
  lockedWhy?: string;
  copy: ReactNode;
  /** The press that opens the turns' sheet, at the bar's end. */
  turns?: ReactNode;
}) {
  const t = useT();
  // A phone folds the bar's verbs into one summary row under the
  // tabs (a sheet), so the plan starts in the window's top quarter.
  const { narrow } = useWindowShape();
  const fold = narrow;
  const tabs = (trailing: ReactNode) => (
    <ViewTabs
      sub
      ariaLabel={t("teams.planSides")}
      value={p.side}
      onChange={p.onSide}
      tabs={[
        { value: "skillPriorities" as PlanSide, label: t("plan.skillPriorities.title") },
        // An arena's battle goal is always to win: no Battle goal to set there.
        ...(p.pvp
          ? []
          : [
              {
                value: "battleGoal" as PlanSide,
                label: t("rules.card.title"),
                mark: p.goalMark,
              },
            ]),
        { value: "search" as PlanSide, label: t("plan.search.tab"), mark: p.searchMark },
      ]}
      trailing={trailing}
    />
  );
  const verbs = (
    <Stack
      direction="row"
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
    >
      {/* The preview only changes what is shown: a FlagTile.
                A board put up over it is named beside it, and a
                press on the tile takes that board down. */}
      {p.board && <StatusBadge label={p.board} color="primary" />}
      <FlagTile
        label={t("plan.preview.label")}
        detail={p.board ? t("plan.preview.boardDetail") : t("plan.preview.detail")}
        on={p.preview}
        onClick={p.onPreview}
      >
        <VisibilityRounded fontSize="small" />
      </FlagTile>
      {/* Driving stands on both sides, in a slot of its own width. */}
      <Stack
        direction="row"
        sx={{
          // A wrapped bar has no sides to hold still between —
          // a fixed slot there only pushes the button off the content edge.
          width: "auto",
          justifyContent: "flex-end",
          alignItems: "center",
          gap: CONTROLS.gap.toolbar,
        }}
      >
        <PlanApplyControls apply={p.apply} />
      </Stack>
      {p.copy && (
        <EditLock why={p.lockedWhy}>
          <Box
            sx={{
              maxWidth: CONTROLS.slots.planCopy,
              display: "flex",
              // The chip fills the slot, its words ellipsing past it.
              "& > *, & .MuiButtonBase-root": { flex: 1, minWidth: 0 },
            }}
          >
            {p.copy}
          </Box>
        </EditLock>
      )}
      {!fold && p.turns}
    </Stack>
  );
  if (!fold) return tabs(verbs);
  return (
    <>
      {tabs(null)}
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <PickerSummary heading={t("teams.planVerbs")} summary={p.board ?? t("teams.planVerbs")}>
            {verbs}
          </PickerSummary>
        </Box>
        {p.turns}
      </Stack>
    </>
  );
}

/** The Battle plan tab: the skill priorities OR the battle goal, beside the Moves card
 *  — the battle goal is judged on the turn that card picks, so it
 *  stands next to it instead of under a tall tree. Both read ONE fight preview
 *  and its source row is drawn once, here (two Preview
 *  rows). Opens on the live battle, as the board always did. */
function BattleTab({
  fieldedTeam,
  sources,
  solo,
  side: picked,
  onSide,
  onPlan,
  onRules,
  lockedWhy,
  onReorder,
  runAhead,
  kitFilter,
}: {
  /** The kit rail's champion filter, for a team past `KIT_FILTER_FROM`. */
  kitFilter?: KitFilter;
  fieldedTeam: FieldedTeam;
  sources: CopySources;
  solo: number | null;
  side: PlanSide;
  onSide: (side: PlanSide) => void;
  onPlan: (patch: Partial<FieldedTeam>) => void;
  onRules: (rules: BattleRules) => void;
  /** Set on a locked team: its settings, skill priorities and battle goal stand read-only
   *  (`EditLock`); Play and the preview stay live. */
  lockedWhy?: string;
  /** A member moved from the plan's kit rail; absent on a locked team. */
  onReorder?: (from: number, before: number) => void;
  /** A team is playing ahead itself (`runPlaysAhead`). */
  runAhead: boolean;
}) {
  const t = useT();
  const phone = useWindowShape().narrow;
  const [turnsSheet, setTurnsSheet] = useState(false);
  const [turnsOpen, setTurnsOpen] = useState(false);
  const pvp = isArenaPlace(fieldedTeam.place);
  const side: PlanSide = pvp && picked === "battleGoal" ? "skillPriorities" : picked;
  // Stable for the memoized plan tree: the page re-renders on every app poll.
  const planChange = useStableCallback(onPlan);
  const reorder = useStableCallback((from: number, before: number) => onReorder?.(from, before));
  const pv = useFightPreview({
    champTypeId: null,
    team: true,
    initial: "live",
    retainKey: "teams:preview",
    teamId: fieldedTeam.id,
  });
  // Both outlive the side on screen: a plan driving the live battle keeps
  // driving — and keeps its Stop — while the battle goal is shown, and the battle goal's
  // verdict is said on the switch while the skill priorities are.
  const apply = usePlanApply(fieldedTeam, pv);
  const cast = useMemo(() => castOf(fieldedTeam), [fieldedTeam]);
  const traces = useRulesTraces(fieldedTeam.battleGoal, pv.input, fieldedTeam.named);
  const verdict = rulesVerdict(
    teamT(t, fieldedTeam),
    traces,
    fieldedTeam.battleGoal,
    fieldedTeam.named,
  );
  // The skill priorities that chose the move played ahead under the pointer: the Moves
  // card says them, the tree rings them. The two are siblings, so the word
  // passes through here.
  const [chosenSkillPriorities, setChosenSkillPriorities] = useState<string[] | null>(null);
  const chosen = useMemo(
    () => (chosenSkillPriorities ? new Set(chosenSkillPriorities) : null),
    [chosenSkillPriorities],
  );
  // The skill priorities of a CLICKED move: the tree brings them into view and lights
  // them for a moment. A fresh object per click, so the same move clicked
  // twice shows twice.
  const [flashSkillPriorities, setFlashSkillPriorities] = useState<{
    skillPriorities: string[];
  } | null>(null);
  // A landed move of the live fight clicked: the key of its board put on the
  // preview. Once the preview stands there, the skill priorities the plan fires on it
  // are the ones shown.
  const [flashAt, setFlashAt] = useState<string | null>(null);
  // The Moves card folded to its rail, as on the Battle page: held here, since
  // the card's column narrows with it.
  const [movesRail, setMovesRail] = useSessionState("teams:movesRail", () => false);
  // Adjusted during render (React's pattern for it): the render the board
  // lands in is the one that hands the skill priorities over.
  const flashHere = flashAt != null && pv.board?.key === flashAt;
  if (flashHere && pv.input) {
    setFlashAt(null);
    const fired = [...evaluatePlan(teamPlanOf(fieldedTeam), pv.input).fired];
    if (fired.length) setFlashSkillPriorities({ skillPriorities: fired });
  }
  // ONE camera for both plan cards: a click copies
  // the other card first and the one on screen last, so a clipboard history
  // ends on the tab being looked at. The other card is only drawn on its own
  // tab, so the camera shows it for the moment its picture takes.
  const planCard = async (want: PlanSide) => {
    for (let i = 0; i < 60; i++) {
      await nextFrame();
      const el = document.querySelector<HTMLElement>(`[data-shot="plan-${want}"]`);
      if (el) return el;
    }
    return null;
  };
  const shotOf = async (want: PlanSide) => {
    const el = await planCard(want);
    if (!el) return null;
    const part = t(want === "skillPriorities" ? "plan.skillPriorities.title" : "rules.card.title");
    return await nodeShotBytes(el, CONTROLS.shotW.planCard, shotCaption(t, fieldedTeam.name, part));
  };
  const camera = (
    <ShotButton
      label={t("plan.shot")}
      pictures={async () => {
        const here = side;
        // The two plan cards; the search's numbers are no picture's subject.
        const last: PlanSide = here === "battleGoal" ? "battleGoal" : "skillPriorities";
        const other: PlanSide = last === "skillPriorities" ? "battleGoal" : "skillPriorities";
        const out: (Uint8Array | null)[] = [];
        // An arena has no battle goal to show: the one card alone.
        if (!pvp) {
          onSide(other);
          out.push(await shotOf(other));
        }
        if (here !== last || !pvp) onSide(last);
        out.push(await shotOf(last));
        if (here !== last) onSide(here);
        return out.filter((b): b is Uint8Array => b != null);
      }}
      stem={() => `${fieldedTeam.name} ${t("teams.tabPlan")}`}
    />
  );
  return (
    <Stack spacing={CONTROLS.gap.section} sx={FLEX_FILL}>
      {/* The VIEW under it: Steps or Goal, as tabs at the second level, with
          the verbs of the one shown at the strip's right end. */}
      <PlanBar
        side={side}
        onSide={onSide}
        pvp={pvp}
        goalMark={verdict ? <VerdictDot verdict={verdict} /> : null}
        searchMark={
          fieldedTeam.search.turns > 0 ? <CountBadge label={fieldedTeam.search.turns} /> : null
        }
        board={pv.board?.label ?? null}
        preview={pv.preview === "live"}
        onPreview={() =>
          pv.board ? pv.showBoard(null) : pv.setPreview(pv.preview === "live" ? "off" : "live")
        }
        apply={apply}
        lockedWhy={lockedWhy}
        // No room for the turns beside the plan — the bar opens
        // them as a sheet, from its own end.
        turns={
          turnsSheet ? (
            phone ? (
              // A phone's bar has room for its glyph only — one row on
              // every sub-tab.
              <IconLabel label={t("battle.turns")}>
                <IconButton aria-label={t("battle.turns")} onClick={() => setTurnsOpen(true)}>
                  <FormatListNumberedRounded />
                </IconButton>
              </IconLabel>
            ) : (
              <Button endIcon={<ChevronLeftRounded />} onClick={() => setTurnsOpen(true)}>
                {t("battle.turns")}
              </Button>
            )
          ) : null
        }
        copy={
          side === "search" ? null : side !== "battleGoal" ? (
            <PlanCopyChip fieldedTeam={fieldedTeam} sources={sources} onChange={onPlan} />
          ) : (
            <RulesCopyChip
              rules={fieldedTeam.battleGoal}
              named={fieldedTeam.named}
              teamId={fieldedTeam.id}
              sources={sources}
              onChange={onPlan}
            />
          )
        }
      />
      <BesideMoves
        narrow={movesRail}
        turns={{ open: turnsOpen, onOpen: setTurnsOpen, onSheet: setTurnsSheet }}
        aside={
          <PlayAheadPanel
            fieldedTeam={fieldedTeam}
            pv={pv}
            rail={{ on: movesRail, onToggle: () => setMovesRail((v) => !v) }}
            onHoverSkillPriorities={setChosenSkillPriorities}
            onPickSkillPriorities={(skillPriorities) =>
              setFlashSkillPriorities({ skillPriorities })
            }
            onPickBoard={setFlashAt}
            runAhead={runAhead}
          />
        }
      >
        <EditLock why={lockedWhy}>
          {side === "skillPriorities" ? (
            <PlanFace
              key={solo ?? -1}
              fieldedTeam={fieldedTeam}
              onChange={planChange}
              onReorder={onReorder ? reorder : undefined}
              solo={solo}
              pv={pv}
              chosen={chosen}
              flash={flashSkillPriorities}
              kitFilter={kitFilter}
              camera={camera}
            />
          ) : side === "search" ? (
            <Box data-shot="plan-search" sx={{ maxWidth: CONTROLS.layout.formCardW }}>
              <Card title={t("plan.search.title")} plain>
                <Stack spacing={CONTROLS.gap.section}>
                  <AheadSearchFields
                    value={fieldedTeam.search}
                    slots={fieldedTeam.slots}
                    onChange={(search) => onPlan({ search })}
                  />
                  <Typography variant="hint">
                    {hoverMarks(t("plan.search.note", { search: t("prePlay.search") }))}
                  </Typography>
                </Stack>
              </Card>
            </Box>
          ) : (
            <RulesFace
              camera={camera}
              scope={fieldedTeam.id}
              rules={fieldedTeam.battleGoal}
              onChange={onRules}
              pv={pv}
              traces={traces}
              cast={cast}
              named={fieldedTeam.named}
              help={<PlanManualButton fieldedTeam={fieldedTeam} tab="battleGoal" />}
            />
          )}
        </EditLock>
      </BesideMoves>
    </Stack>
  );
}
