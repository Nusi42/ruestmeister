// The optimizer's eight tabs. Live tabs edit `OptimizerSettings`; gated tabs
// render their full designed form disabled under a banner (capability
// registry: src/capabilities.ts) so the future surface stays explorable.

import { fixed, upTo, grouped } from "../i18n/locale";
import { useBoxWidth, useColumnPages } from "../responsive";
import {
  byRelicGroup,
  listName,
  rarityName,
  RELIC_GROUPS,
  STONE_BY_ID,
  STONE_BY_SKILL,
  STONE_RARITIES,
  STONE_SHAPES,
  STONES,
  type StoneInfo,
} from "../relics";
import { shapeGlyph, ShapeOutline, stoneHover } from "../relicsPage/shared";
import { ChampFace } from "../champFaceParts";
import { useChampFaces } from "../champFacesContext";
import {
  metSpread,
  setCombos,
  spreadOf,
  wornShares,
  WORN_IDS,
  type MetBuild,
  wtOf,
  type SetCombo,
} from "../arenaStats";
import { spreadHover, wornLook } from "../spreadCard";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useApp } from "../state";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import CloseRounded from "@mui/icons-material/CloseRounded";
import CheckCircleOutlineRounded from "@mui/icons-material/CheckCircleOutlineRounded";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import FormControlLabel from "@mui/material/FormControlLabel";
import Typography from "@mui/material/Typography";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import RestartAltRounded from "@mui/icons-material/RestartAltRounded";
import BookmarkRounded from "@mui/icons-material/BookmarkRounded";
import SaveRounded from "@mui/icons-material/SaveRounded";
import SaveOutlined from "@mui/icons-material/SaveOutlined";
import ErrorRounded from "@mui/icons-material/ErrorRounded";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import BookmarkBorderRounded from "@mui/icons-material/BookmarkBorderRounded";
import BackHandRounded from "@mui/icons-material/BackHandRounded";
import ArrowUpwardRounded from "@mui/icons-material/ArrowUpwardRounded";
import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import AddRounded from "@mui/icons-material/AddRounded";
import type { Theme } from "@mui/material/styles";
import Divider from "@mui/material/Divider";
import ButtonBase from "@mui/material/ButtonBase";
import { Gated } from "../gated";
import { EffectGrid } from "../effectGrid";
import {
  ValueMenuRow,
  BinIcon,
  BandedSlider,
  Card,
  CardGrid,
  CardSpan,
  ColorDot,
  FieldRow,
  FILL_HEIGHT,
  FLEX_FILL,
  GestureLegend,
  SCROLL_END,
  SCROLL_OWN,
  HoverCard,
  Explainer,
  PickMark,
  MeasuredHover,
  IconLabel,
  IconLabelPlate,
  InfoTip,
  ItemDetail,
  useAllMenu,
  ValueRow,
  MenuRow,
  ChipFrame,
  menuUnder,
  rowMenuProps,
  RowMenu,
  type MenuAt,
  PANE_SX_CURSOR,
  PANE_SX_NO_CURSOR,
  PHONE_GROWN,
  PHONE_GROWS,
  PickCatalog,
  PickChip,
  PickListRow,
  PickRow,
  SearchField,
  SectionTitle,
  TagButton,
  SelectOptionText,
  SetIcon,
  ShareBar,
  SlotIcon,
  StatGrid,
  StatusBadge,
  TableScroller,
  teamGroupLabel,
  TipContent,
  TipList,
  TodoGlyph,
  useNowMs,
  type PickOption,
  listStepKey,
  TruncatedText,
  allRows,
  useControlMenus,
  useCutText,
  KeyOrder,
  useTypedDraft,
  spanLabel,
  hoverMarks,
  markName,
  nameMarks,
  plainName,
  StatName,
  AppDialog,
  AnchoredPanel,
  PickMenu,
} from "../components";
import { ChampSelectDialog, ChampTableDialog } from "./champTable";
import { MasteryTreeDialog } from "./masteryTree";
import {
  skillBlockedReason,
  SkillOptionBody,
  skillSlotLabel,
  skillUnrankedReason,
} from "./skillOption";
import {
  type AddToTeam,
  EmptySlotCard,
  PieceCard,
  type ProtectGear,
  SetsCell,
  wornSets,
} from "./gearDetail";
import { EquipPlanDialog, type EquipSaveToTeam } from "../equipPlan";
import { HoverLines, LimitField, boundClearance, teamBoundFacts } from "./relationField";
import { limitUnset, setStatLimit, type RelationView } from "./relations";
import { PoolInspectorPanel } from "./poolInspector";
import { SetDescNode, SetDescText } from "./setText";
import {
  DebuffNeed,
  fmtStageFlat,
  fmtStageShift,
  stageChampName,
  type StagePick,
  StatAimButton,
  useStageFight,
} from "../stagePicker";
import { corpusRegionOfPlace, enemyFightCtx, placeLabel } from "../fightPlace";
import { StageChip } from "../enemyRow";
import { aimNamedEnemy, applyStagePick } from "./enemy";
import type { NamedEnemy } from "../api";
import { fetchArtifactIconNames, GameIcon } from "../icons";
import {
  ANOM_STAT_COLORS,
  CONTROLS,
  DAMAGE_COLOR,
  EHP_COLOR,
  solverAxisColor,
  STAR_COLORS,
  STAT_COLORS,
  NEVER_CUT,
  NO_VALUE,
  TABULAR,
  TOUCH_ATTR,
  TRACKS_WIDE,
  ROW_REVEAL_CLASS,
} from "../theme";
import { REVEALS_ON_ROW } from "../choiceChip";
import { EASE_OUT_CSS } from "../motion";
import {
  buildHold,
  entryChampions,
  firstBuilderOf,
  heldBuilds,
  holdBuilds,
  holdsBuild,
  queueSession,
  setHeldBuild,
  useQueueEpoch,
  queueMemberIds,
  hideWornRow,
  wornRowHidden,
} from "./queue";
import { useLastGood } from "../uiSession";
import { savedLabel, TheorycraftTag } from "./configBar";
import {
  api,
  type ChampionEffectRow,
  type FittingReport,
  type HeroRow,
  NOT_SCOREABLE_NO_DAMAGE,
  TIE_TOLERANCE_MAX_PCT,
  type PoolPreview,
  type SkillDamageProfile,
  type RotationConfig,
  type SolverBuild,
  uiMsg,
  uiMsgFromError,
} from "../api";
import { ehp, isRelicGrantSkill, skillDescription, skillName } from "../stats";
import { tNodes, useFold, useT, type I18nKey, type TranslateFn } from "../i18n";
import {
  BlessingIcon,
  blessingBody,
  blessingDetail,
  blessingHover,
  grantTitle,
  heroAura,
  loadHeroAuras,
  useHeroAuras,
  RelicIcon,
  GemstoneIcon,
  MasteryIcon,
  relicBody,
  relicHover,
  relicIdentity,
  masteryDetail,
  gameRichText,
} from "../champIdentity";
import { ChampAvatar, ChampName, FaceStrip, rosterShortName } from "../rosterPicker";
import { useTeamFaces } from "./teamMode";

/** How often the damage counts as a crit: the choice, its word, what it
 *  does. The effect rows' own order and words. */
const CRIT_READINGS = [
  ["never", "effects.modeNever", "stats.critNeverTip"],
  ["avg", "effects.modeShare", "stats.critAvgTip"],
  ["crit", "effects.modeAlways", "stats.critAlwaysTip"],
] as const satisfies readonly (readonly [CritMode, I18nKey, I18nKey])[];

/** A row can be SCORED — the only rows the dropdown lets you pick. The
 *  whole kit is listed, but a passive is not a cast, a non-damaging skill
 *  has no damage to score, and a form with no stat capture has no sheet to
 *  score against. */
const skillPickable = (p: SkillDamageProfile) => p.active && p.linear != null;

/** A field whose value is a COUNT — a level, a rank — rounded to the whole
 *  number the wire (`Option<i64>`) and the ladders take; empty stays empty. */
const wholeOrNull = (v: number | null) => (v == null ? null : Math.round(v));

import {
  champDisplayName,
  type AccountData,
  type Teams,
  ANOM_LABELS,
  fmtAnomValue,
  foldedAnomAxes,
  ascendOptions,
  ascendValue,
  ATK_AXIS,
  CRIT_RATE_AXIS,
  CRIT_DMG_AXIS,
  type CritMode,
  statCap,
  bonusesAt,
  type Tags,
  currentTotals,
  contextIgnoreDef,
  contextSheetBonus,
  resolvedContext,
  rosterRows,
  scenarioEhp,
  SET_CUT_AXIS,
  SET_SHIELD_AXIS,
  ownStatFold,
  buffedCore,
  buffedStat,
  buffsTouch,
  statReadingFold,
  scoreScale,
  beatsBaseline,
  crueltyCap,
  maxHpCapDefault,
  MIN_HP_FRAC,
  anomSlice,
  solverAxisLabel,
  enemyDefaults,
  ENEMY_KINDS,
  enemyKindLabel,
  activeNamedEnemy,
  enemyEdited,
  visibleNamedEnemies,
  DEF_AXIS,
  DEFAULT_BOARD,
  DEFAULT_FLAT_MAX_HP_CAP,
  DEFAULT_FLAT_SHIELD,
  pickedKindCount,
  type EffectPick,
  type StatusEffectInfo,
  STATUS_EFFECT_BY_KEY,
  SCENARIO_EFFECTS,
  fmtCorpusBonus,
  fmtIgnoreDef,
  fmtShare,
  fmtStatAmount,
  fmtStatValue,
  preciseStat,
  fmtVariantValue,
  glyphBand,
  glyphStep,
  GLYPH_KEYS,
  HP_AXIS,
  ignoreDefWith,
  isScoredProcSet,
  isUnscoredProcSet,
  mainKeyLabel,
  MASTERY_BY_ID,
  masteryName,
  blessingInfo,
  type BlessingInfo,
  BLESSINGS,
  RELICS,
  relicInfo,
  type RelicInfo,
  relicDefaultLevel,
  relicSlots,
  type RelicSlot,
  RELIC_MAX_LEVEL,
  relicSkillLevel,
  AWAKENING_MAX_GRADE,
  type SetSetup,
  setSetups,
  setupLabel,
  setupsSummary,
  grantVariants,
  grantVariantLabel,
  setAmount,
  piecesPerSet,
  setName,
  readsShield,
  type MasteryInfo,
  mainKeyAxis,
  MAX_RANK,
  NO_SCORE_YET,
  setShortDescription,
  PERCENT_AXES,
  type PieceShape,
  PRIORITY_MAX,
  type OptimizerSettings,
  type RunProvenance,
  requireSteps,
  SET_GROUP_ORDER,
  SET_INFOS,
  type SetInfo,
  setDescription,
  setGroupOf,
  AREA_BY_KEY,
  AREAS,
  AREA_TRACKS,
  areaBonusIsRead,
  AURA_AXES,
  auraInPoints,
  effectiveAreaBonus,
  RES_AXIS,
  ACC_AXIS,
  SPD_AXIS,
  SLOT_IDS,
  SLOT_IDS_DISPLAY,
  type SlotConfig,
  type SlotMode,
  slotMainOptions,
  slotUnlockAscension,
  slotUnlockRank,
  slotName,
  coreSlice,
  STAT_COUNT,
  STAT_LABELS,
  STAT_ORDER,
  ROLE_AXIS,
  byStatOrder,
  inStatOrder,
  scoresWornRelic,
  stonesCrafted,
  theorycraftActive,
  theorycraftPiece,
  TIE_BREAK_OPTIONS,
  type TieBreakKey,
  tieBreakLabel,
  promotedTieBreak,
  type UiChampion,
  type UiPiece,
  tagCount,
  tagPickOptions,
  usedTags as usedTagsOf,
  teamMenuRows,
  addsDirectly,
  auraClausesOf,
  type AuraLine,
  regionAreaType,
  stageAuraShifts,
  type WornRelic,
  ascensionCapOfRank,
  HERO_MAX_GRADE,
  levelCapOfRank,
  rankFloor,
  raiseChanges,
  sameRaise,
  scoredRaise,
  teamSavedPieces,
  isSameGear,
  pieceIndex,
  samePieces,
  usesDamage,
  type SavedGear,
} from "./model";
import { EffectExamples } from "./effectExamples";
import { MenuIcon } from "../menuIcons";

// ---------------------------------------------------------------------------
// shared bits
// ---------------------------------------------------------------------------

type SettingsProps = {
  settings: OptimizerSettings;
  onChange: (next: OptimizerSettings) => void;
  /** This panel's `[preset ▾] [Reset]` bar (proposal §2), built by the page.
   *  It carries the Reset too — page-side, so a panel's preset scope and its
   *  Reset are the SAME field list by construction rather than by care. */
  panelBar?: ReactNode;
};

/** WHERE the bar sits, said ONCE: a row above the
 *  tab's cards, right-aligned, the same on every settings tab. It covers the
 *  whole tab, so no card carries a Reset of its own. Four tabs used to spell
 *  this wrapper out, which is four places to miss when the row moves. */
function TabBar({ panelBar }: { panelBar?: ReactNode }) {
  // The bar rides the page's tab strip instead (`OptimizerPage`).
  if (panelBar == null) return null;
  return (
    <Stack
      direction="row"
      sx={{
        justifyContent: "flex-end",
        // On a phone the bar is the tab's
        // first row, from its left edge.
        [`html[${TOUCH_ATTR}] &`]: { justifyContent: "flex-start" },
      }}
    >
      {panelBar}
    </Stack>
  );
}

/** The ENEMY and Arena columns' number: ends its track, so every row's
 *  number lands on the same right rule. Capped and ellipsed rather than
 *  allowed to widen the column — and the hover unrolls what the clamp cut,
 *  only while it is actually cut. */
function EnemyValue({ children }: { children: ReactNode }) {
  return (
    <MeasuredHover label={typeof children === "string" ? children : ""}>
      <Box
        component="span"
        sx={{
          justifySelf: "end",
          maxWidth: CONTROLS.enemyValue,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {children}
      </Box>
    </MeasuredHover>
  );
}

/**
 * One cell of the Stats tab's ENEMY column: the target's own number, and a
 * reserved track to its right for the bracketed "what you need".
 *
 * ONE definition for all ten rows — the eight stats and the eHP row above them
 * — because the tracks only line up if every cell declares the same ones. The
 * eHP row rendering its number bare was enough to break it: the longest value
 * in the column then sized the whole cell rather than the value track, so it
 * pushed past the rule the other rows aligned to.
 *
 * The value track is capped and its numbers never wrap: an eHP in the tens of
 * millions is the widest thing this column ever holds, and left to size itself
 * it stretched the table.
 */
function EnemyCell({
  color,
  need,
  children,
}: {
  color: string;
  /** The bracket, where the axis has one. The track is reserved either way. */
  need?: ReactNode;
  children: ReactNode;
}) {
  return (
    <TableCell align="right" sx={{ color }}>
      <Box
        sx={{
          display: "grid",
          // Never under its number: a narrow card scrolls the table instead
          // of drawing this column over Current.
          gridTemplateColumns: `minmax(min-content, 1fr) ${CONTROLS.debuffNeedTrack}px`,
          columnGap: CONTROLS.gap.wrap,
          alignItems: "baseline",
        }}
      >
        <EnemyValue>{children}</EnemyValue>
        {/* …and the bracket STARTS its own, so it hugs the value it belongs to
            rather than drifting to the far edge of a reserved track. */}
        <Box component="span" sx={{ justifySelf: "start" }}>
          {need}
        </Box>
      </Box>
    </TableCell>
  );
}

/** One cell of the Stats tab's Arena column: the median, its range under it,
 *  the bracket lane beside. The range line is a ZERO-HEIGHT grid row that
 *  draws into the cell's padding, so the table is as tall as it was without
 *  the column, values or not. */
function ArenaCell({
  color,
  range,
  need,
  children,
}: {
  color: string;
  /** "lo–hi", or null where there is none to show (the line is kept). */
  range: string | null;
  need?: ReactNode;
  children: ReactNode;
}) {
  return (
    <TableCell align="right" sx={{ color }}>
      <Box
        sx={{
          display: "grid",
          // The range stands in the value's own track, both ending on one
          // edge down the column; the track is as wide as its widest range (an
          // eHP range in the millions reads in full).
          gridTemplateColumns: `minmax(${CONTROLS.enemyValue}px, auto) ${CONTROLS.debuffNeedTrack}px`,
          gridTemplateRows: "auto 0",
          columnGap: CONTROLS.gap.wrap,
          alignItems: "baseline",
        }}
      >
        <EnemyValue>{children}</EnemyValue>
        <Box component="span" sx={{ justifySelf: "start" }}>
          {need}
        </Box>
        {/* Never cut: the column takes the width the range needs. */}
        <TruncatedText
          variant="hint"
          text={range ?? NO_VALUE}
          sx={{
            justifySelf: "end",
            // Its own width is the column's minimum: a squeezed table
            // scrolls inside its card rather than cutting the range.
            ...NEVER_CUT,
            lineHeight: CONTROLS.arenaRangeLine,
            color: "text.secondary",
            visibility: range == null ? "hidden" : "visible",
          }}
        />
      </Box>
    </TableCell>
  );
}

/** Small numeric field editing `number | null` (empty = null). Values clamp
 *  at `min` (default 0 — no stat, level or enemy number here is ever
 *  negative). */
function NumField({
  value,
  onChange,
  width = CONTROLS.limitFieldW,
  percent = false,
  percentDecimals = 1,
  disabled = false,
  min = 0,
  max,
  placeholder,
  unit = false,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  width?: number;
  /** Model keeps fractions; the field shows ×100. */
  percent?: boolean;
  /** Display precision of a percent field — a property of the AXIS, not
   *  the control: classic stats read on the 0.1 grid, anomalous substats
   *  on the 1.25 grid (two decimals, 0.0125 shows 1.25 not 1.3). */
  percentDecimals?: number;
  disabled?: boolean;
  /** Lower clamp in DISPLAY units (percent fields: percent points). */
  min?: number;
  /** Upper clamp, same units — none by default. */
  max?: number;
  /** Shown while the field is empty — the value an empty field resolves
   *  to (the auto-count idiom). */
  placeholder?: string;
  /** Writes "%" after a percent field's number. For a list whose fields
   *  mix percent and flat points (the aura, the area bonuses), where 30 and
   *  30% would otherwise read the same. Inside the field, so the field's
   *  width never changes with it. */
  unit?: boolean;
}) {
  const t = useT();
  const grid = 10 ** percentDecimals;
  const shown =
    value == null ? "" : String(percent ? Math.round(value * 100 * grid) / grid : value);
  // The typed text stands until the field is left (`useTypedDraft`): the
  // clamp below applies at once, but "1" on the way to "15" is not shown as
  // the minimum under the cursor.
  const field = useTypedDraft(shown, (raw) => {
    if (raw === "") return onChange(null);
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const clamped = Math.min(max ?? Infinity, Math.max(min, n));
    onChange(percent ? clamped / 100 : clamped);
  });
  return (
    <TextField
      type="number"
      disabled={disabled}
      placeholder={placeholder}
      {...field}
      sx={{ width }}
      slotProps={{
        // The "%" after the number stands in the right padding's place: with
        // both, an empty field cut its own "None" to "Non".
        htmlInput: { min, max, style: unit && percent ? { paddingRight: 0 } : undefined },
        input:
          unit && percent
            ? {
                endAdornment: (
                  <InputAdornment position="end">{t("common.unitPercent")}</InputAdornment>
                ),
              }
            : undefined,
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Champion tab
// ---------------------------------------------------------------------------

/** The mastery picker: the champion's REAL picks are
 *  always the state shown; editing any pick makes the selection a theorycraft
 *  (persisted in the champion's optimizer settings), and the reset button
 *  appears only while the selection differs from the real picks. Editing a
 *  pick back to the real set clears the theorycraft entirely. The editor renders
 *  the game's own three trees (row/column from the mastery static data) with
 *  the game's own icons.
 *
 *  ONE page, not several. Stacking alternative pages
 *  made the run a cartesian across four stacks for a pick that changes a stat
 *  fold rather than the search space — comparing the equipped page against one idea is cheap
 *  to do by hand, and cueing whole runs is the general answer (BACKLOG F1h).
 *  What stays is the pick itself, drawn through the same `ProvenanceRow` the
 *  grants use: what is scored, whose it is, and the way back. */
function MasteryEditor({
  champ,
  settings,
  onChange,
}: {
  champ: UiChampion;
} & SettingsProps) {
  /** The tree dialog is open (it edits the one page). */
  const t = useT();
  const [editing, setEditing] = useState<number | null>(null);
  const real = champ.masteryIds;
  const page = settings.masteries;
  // A capture is proven by either field; an empty list with no sheet means
  // the last sync predates mastery capture (or the hero has none). A page
  // of picks is shown either way — a team from another account brings one,
  // and hiding it hid what the run scores.
  // Not captured (or none picked) is still a page you can edit — an empty
  // one, like a blessing or relic slot nobody filled.
  const picked = (page ?? real).length > 0;

  const sameAsReal = (list: number[]) =>
    list.length === real.length && list.every((id) => real.includes(id));
  /** Toggling back to exactly her own set clears the theorycraft rather than
   *  pinning an identical one — the picker's rule, both cards. */
  const toggle = (id: number) => {
    const current = page ?? real;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    onChange({ ...settings, masteries: sameAsReal(next) ? null : next });
  };

  // The strip shows only the picks that move the stat sheet (stat nodes +
  // Lore of Steel) — battle-proc masteries add noise here;
  // the editor dialog still shows every node, and the card's
  // "In this fight" rows below carry the ones that fire in battle.
  const stripOf = (page: number[] | null) =>
    (page ?? real)
      .map((id) => MASTERY_BY_ID.get(id))
      .filter((m): m is MasteryInfo => m != null && m.bonus != null)
      .sort((a, b) => a.row - b.row || a.column - b.column);
  // What the DIALOG draws as picked: the theorycraft when there is one, else
  // her REAL picks — the same `page ?? real` the strip above resolves. Drawing
  // the bare theorycraft meant opening Edit on a champion who has none showed
  // an empty tree, as though she had picked nothing.
  const editingPage = editing == null ? null : (page ?? real);
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <ProvenanceRow
        label="grant.masteriesMid"
        icons={
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ flexWrap: "wrap" }}>
            {stripOf(page).map((m) => (
              <IconLabel key={m.id} label={masteryName(m.id)} detail={masteryDetail(m, t)}>
                <MasteryIcon mastery={m} size={CONTROLS.masteryInline} />
              </IconLabel>
            ))}
          </Stack>
        }
        name={
          picked ? t("mastery.picks", { count: (page ?? real).length }) : t("mastery.nonePicked")
        }
        // WHICH picks these are, always said (the
        // card showed a count and left you guessing whether it was the
        // champion's own set or a leftover theorycraft).
        changed={page != null}
        changedNote={t("mastery.scoredInstead")}
        onEdit={() => setEditing(0)}
        onRemove={page != null ? () => onChange({ ...settings, masteries: null }) : null}
      />
      <MasteryTreeDialog
        open={editing != null}
        onClose={() => setEditing(null)}
        picked={editingPage ?? []}
        real={real}
        onToggle={toggle}
      />
    </Stack>
  );
}

/** One entry of a grouped identity catalogue (blessings by divinity, relics
 *  by the game's own group) — everything the picker needs to draw a row. */
export type GrantChoice = {
  id: number;
  name: string;
  /** The game's grouping — the dialog's section headings. */
  group: string;
  /** What it is, in a few words — beside the name on the chosen line
   *  ("Rare · Dark", "Legendary · Live Arena"). */
  head: string;
  /** Under the name on the chosen line: a relic's stats, a rank's lines. */
  detail: ReactNode;
  /** The whole thing on the catalogue row's hover: what it is, its stats,
   *  the game's own words for it and what every level adds. A thunk: the
   *  catalogue is built for every relic and blessing while the dialog is
   *  closed, and only the rows it draws pay for their plate. */
  hover: () => ReactNode;
  /** That hover's title: the name with its rarity (`grantTitle`). */
  title?: ReactNode;
  icon: ReactNode;
};

/** A blessing as a picker row — grouped by divinity, the game's own grouping. */
export function toBlessingChoice(
  b: BlessingInfo,
  grade: number,
  rarity: number | null | undefined,
  t: TranslateFn,
): GrantChoice {
  return {
    id: b.id,
    name: b.name,
    group: b.divinity ?? t("grant.otherGroup"),
    // The rank is named by the field beside the row, never twice.
    head: blessingDetail(b, 0, t),
    detail: blessingBody(grade, rarity),
    title: grantTitle(b),
    hover: () => blessingHover(b, grade, rarity, t),
    icon: <BlessingIcon blessing={b} size={CONTROLS.masteryIcon} />,
  };
}

/** A relic as a picker row — grouped the way the game groups them (General,
 *  Chimera, Faction Wars, …). A WORN one names its rank and level too. */
export function toRelicChoice(
  r: RelicInfo,
  level: number | null,
  t: TranslateFn,
  worn?: WornRelic | null,
): GrantChoice {
  return {
    id: r.id,
    name: r.name,
    // The game's relic group under the game's own name, the way the Relics
    // page folds them (one naming on both screens).
    group: r.superGroup ? listName(RELIC_GROUPS, r.superGroup) : t("grant.otherGroup"),
    head: relicIdentity(r, t, worn),
    detail: relicBody(r, level, t),
    title: grantTitle(r),
    hover: () => relicHover(r, level, t, worn),
    icon: <RelicIcon relic={r} size={CONTROLS.masteryIcon} />,
  };
}

/**
 * One side of a grant variant as the app draws every other grant: its ART,
 * with the name and detail on the hover (`IconLabel`, the house rule — the
 * icons themselves take no `title`). Used where a variant must be named in a
 * tight space, which is the Results table's origin column.
 *
 * `pick` is the variant's own value: `null` = the champion's own, and the
 * chip then resolves what she actually wears, so a row reads as the thing
 * being compared rather than as a bare word.
 */
function GrantChip({
  kind,
  pick,
  level,
  grade,
  champ,
}: {
  kind: "blessing" | "relic";
  pick: number | null;
  /** Relics only: the level the variant's stat lines were read at — null =
   *  the worn relic's own, or a pick's drop-rank ceiling. */
  level?: number | null;
  /** Blessings only: the awakening rank the variant was scored at — null =
   *  her own. */
  grade?: number | null;
  champ: UiChampion | null;
}) {
  const t = useT();
  // `null` = her own, which only the champion can answer. A pick of 0 is
  // "scored as wearing none" and resolves to nothing on purpose.
  const id = pick ?? (kind === "blessing" ? (champ?.blessingId ?? 0) : (champ?.relic?.typeId ?? 0));
  const blessing = kind === "blessing" ? blessingInfo(id) : undefined;
  const relic = kind === "relic" ? relicInfo(id) : undefined;
  const info = blessing ?? relic;
  // Nothing to draw: no grant of this kind is in play for this variant, and a
  // placeholder would read as art the run does not have.
  if (!info) return null;
  // Relics only: the blessing side has no level to read.
  const relicLevel =
    relic == null
      ? null
      : (level ?? (pick == null ? (champ?.relic?.level ?? null) : relicDefaultLevel(relic)));
  const detail = blessing
    ? blessingHover(blessing, grade ?? champ?.blessingGrade ?? 0, champ?.rarityId, t)
    : relicHover(relic!, relicLevel, t);
  return (
    <IconLabel label={grantTitle(info)} detail={detail}>
      {blessing ? (
        <BlessingIcon blessing={blessing} size={CONTROLS.masteryInline} />
      ) : (
        <RelicIcon relic={relic!} size={CONTROLS.masteryInline} />
      )}
    </IconLabel>
  );
}

/**
 * ONE theorycraft pick as a line — the shape every theorycraft surface on the
 * Scenario tab wears. Masteries, blessings and relics
 * all answer the same question ("what is scored, whose is it, how do I get
 * back"), and they used to answer it three different ways: a badge-and-hint
 * row with a wide labelled reset here, an icon row with a trailing icon
 * button there. Same gesture, different vocabulary, on cards that sit one
 * above the other.
 *
 * The line reads: art · name · [Equipped|Changed] ······ [Edit…] [⟲]
 *
 * The state is a CHIP, not a sentence. Champions have
 * no gender in this app, so a possessive provenance clause was wrong twice over: it
 * gendered the champion and it spent a clause of prose on a fact a badge
 * carries at a glance. "Equipped" / "Changed" is the whole vocabulary.
 *
 * The controls are ALWAYS mounted and pinned to the right of their own row —
 * never wrapped to a second line, which is what the
 * non-wrapping control group and the flexible name column give. A control
 * with nothing to do greys out rather than disappearing (the way back only
 * appeared once you were already lost, and the row changed shape as you
 * edited); a disabled control swallows its own
 * hover, which is what the anchoring span is for.
 */
function ProvenanceRow({
  label,
  icons,
  name,
  head,
  detail,
  changed,
  changedNote,
  onEdit,
  onRemove,
}: {
  /** The pick's noun as a catalog KEY — it appears mid-sentence, so the
   *  sentences take it as a `{label}` placeholder rather than concatenating. */
  label: I18nKey;
  /** The pick's art: one icon, or a strip of them for a mastery page. */
  icons: ReactNode;
  /** What it is — a name, or a count where the pick has no single name. */
  name: ReactNode;
  /** A few words BESIDE the name, in the muted voice — what kind of thing
   *  it is ("Dark · Rare"), so the line under it holds only the values. */
  head?: ReactNode;
  /** Under the name, in the muted voice (a grant's stat line). */
  detail?: ReactNode;
  /** Whether this is a theorycraft rather than what the champion has. */
  changed: boolean;
  /** What the champion actually has, for the changed chip's hover — the one
   *  place the displaced value is still named. */
  changedNote?: string;
  /** Opens this pick's own editor — the tree dialog or the grant catalogue. */
  onEdit?: () => void;
  /** Null while the pick already IS the equipped one: nothing to take back. */
  onRemove: (() => void) | null;
}) {
  const t = useT();
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.wrap}
      sx={{ alignItems: "center", flexWrap: "nowrap" }}
    >
      {icons}
      {/* The one column that gives: a long name ellipses rather than pushing
          the controls onto a line of their own. */}
      <Stack sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "baseline" }}>
          <MeasuredHover label={typeof name === "string" ? name : ""}>
            {(ref) => (
              <Typography ref={ref} variant="body" noWrap>
                {name}
              </Typography>
            )}
          </MeasuredHover>
          {head != null && (
            <MeasuredHover label={typeof head === "string" ? head : ""}>
              {(ref) => (
                <Typography ref={ref} variant="hint" noWrap>
                  {head}
                </Typography>
              )}
            </MeasuredHover>
          )}
        </Stack>
        {/* The detail WRAPS (a valued stat line is long); only the name
            ellipses — a clipped "+15 SP" is worse than a second line. */}
        {detail != null && <Typography variant="hint">{detail}</Typography>}
      </Stack>
      {/* A theorycraft wears the ONE tag the whole optimizer uses for one
          (config list, run history, the pieces panel); the champion's own
          state wears nothing (consistency). */}
      {changed && <TheorycraftTag tip={changedNote} breathe />}
      {/* Pinned right, never wrapped — the row's controls belong on the row. */}
      <Stack
        direction="row"
        spacing={CONTROLS.gap.wrap}
        sx={{ alignItems: "center", flexShrink: 0 }}
      >
        {onEdit && <Button onClick={onEdit}>{t("provenance.edit")}</Button>}
        <RestoreEquipped label={label} onRestore={onRemove} />
      </Stack>
    </Stack>
  );
}

/** The way back to what the champion has in the game: ⟲, greyed while there
 *  is nothing to take back. The ONE restore control of every pick the
 *  Scenario tab reads from the game (masteries, blessing, relic, gemstones). */
function RestoreEquipped({
  label,
  onRestore,
}: {
  /** The pick's noun as a catalog KEY, as `ProvenanceRow`'s. */
  label: I18nKey;
  /** Null while the pick already IS the equipped one. */
  onRestore: (() => void) | null;
}) {
  const t = useT();
  const name = t("provenance.restoreEquipped", { label: t(label) });
  return (
    <IconLabel
      label={name}
      detail={onRestore ? undefined : t("provenance.alreadyEquipped", { label: t(label) })}
    >
      <IconButton aria-label={name} disabled={!onRestore} onClick={onRestore ?? undefined}>
        <RestartAltRounded />
      </IconButton>
    </IconLabel>
  );
}

/** One picked grant as its own line: what it is, whose it is, and the way to
 *  drop it. The FIRST pick is the champion's own by default and resets rather
 *  than deletes (there is always a scored grant).
 *
 *  What the champion actually has is named on the CHANGED chip's hover — the
 *  one place the displaced value still appears, and the reason the row itself
 *  needs no sentence about it. */
function GrantRow({
  label,
  choice,
  value,
  worn,
  alsoChanged = false,
  noteOverride,
  detailOverride,
  onEdit,
  onRemove,
}: {
  label: I18nKey;
  /** The picked grant's identity — null when the pick is "none" or unread. */
  choice: GrantChoice | undefined;
  /** null = the equipped one; a number = a theorycraft pick (0 = none). */
  value: number | null;
  worn: GrantChoice | null;
  /** The equipped one, re-read (a relic at another level): a theorycraft
   *  without a different pick — marked and restorable like one. */
  alsoChanged?: boolean;
  /** What the change says of itself when the generic notes would not fit. */
  noteOverride?: string;
  /** The chosen line's detail as SCORED (a relic valued at its level),
   *  where the catalogue entry's detail would be the bare identity. */
  detailOverride?: ReactNode;
  /** Opens the catalogue on this pick — the row is changed where it stands
   *  (there was no way to change the scored pick
   *  except through the add gesture). */
  onEdit: () => void;
  /** Null while the pick already IS the equipped one: nothing to take back. */
  onRemove: (() => void) | null;
}) {
  const t = useT();
  const differs = value != null || alsoChanged;
  // A pick with no identity says so where the name goes — the row keeps its
  // shape either way.
  const nameless = differs
    ? t("grant.scoredAsNone", { label: t(label) })
    : t("grant.noneEquipped", { label: t(label) });
  return (
    <ProvenanceRow
      label={label}
      // The art carries the grant's whole hover — every rank or level in
      // the game's words — since its effect row below no longer repeats
      // the art.
      icons={
        choice ? (
          <IconLabel label={choice.title ?? choice.name} detail={choice.hover()}>
            <Box sx={{ display: "flex" }}>{choice.icon}</Box>
          </IconLabel>
        ) : undefined
      }
      name={choice ? choice.name : nameless}
      head={choice?.head}
      detail={detailOverride ?? choice?.detail}
      changed={differs}
      changedNote={
        noteOverride ??
        (worn
          ? t("grant.insteadOf", { name: markName(worn.name) })
          : t("grant.althoughNoneEquipped", { label: t(label) }))
      }
      onEdit={onEdit}
      onRemove={onRemove}
    />
  );
}

/**
 * The blessing / relic picks — the champion's own by default, exactly the
 * mastery gesture: editing makes the selection a
 * theorycraft, and the way back is always present.
 *
 * SEVERAL may be picked. Each one is a separate search
 * whose builds rank together with the rest, so "is Life Harvest actually
 * better than hers" is one run and not three. The first pick is the primary —
 * it resets to her own rather than disappearing, since a run always scores
 * SOME blessing; the others are alternatives and are simply removed.
 *
 * `worn` is what the champion actually has — null when she has none.
 */
export function GrantPicker({
  label,
  choices,
  worn,
  value,
  onChange,
  alsoChanged,
  noteOverride,
  detailOverride,
}: {
  /** The grant's noun as a catalog KEY — it appears mid-sentence. */
  label: I18nKey;
  choices: GrantChoice[];
  /** The equipped one; null = provably none, undefined = not readable yet. */
  worn: GrantChoice | null;
  /** null = the champion's own; a number = the theorycraft pick (0 = none). */
  value: number | null;
  onChange: (next: number | null) => void;
  /** See `GrantRow`. */
  alsoChanged?: boolean;
  noteOverride?: string;
  detailOverride?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const infoOf = (v: number | null) => (v == null ? worn : choices.find((c) => c.id === v));
  // Picking what she already wears is not a theorycraft — it is the way back,
  // the same rule the mastery editor uses (editing back to the real set clears
  // the theorycraft rather than pinning an identical one).
  const asPick = (id: number) => ((worn?.id ?? 0) === id ? null : id);
  const choose = (id: number) => {
    setOpen(false);
    onChange(asPick(id));
  };
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <GrantRow
        label={label}
        choice={infoOf(value) ?? undefined}
        value={value}
        worn={worn}
        alsoChanged={alsoChanged}
        noteOverride={noteOverride}
        detailOverride={detailOverride}
        onEdit={() => setOpen(true)}
        onRemove={value != null || alsoChanged ? () => onChange(null) : null}
      />
      <GrantCatalog
        open={open}
        onClose={() => setOpen(false)}
        label={label}
        choices={choices}
        selected={(id) => asPick(id) === value}
        onChoose={choose}
      />
    </Stack>
  );
}

/** The grant catalogue a pick opens: a search, "none", and every choice in
 *  its group — the relic's and blessing's pick, and a gemstone slot's. */
function GrantCatalog({
  open,
  onClose,
  label,
  choices,
  selected,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  /** The grant's noun as a catalog KEY — it appears mid-sentence. */
  label: I18nKey;
  choices: GrantChoice[];
  selected: (id: number) => boolean;
  /** 0 = none. */
  onChoose: (id: number) => void;
}) {
  const t = useT();
  // Type to narrow the list: by name or group, a new
  // search each time the dialog opens (it is cleared as it closes).
  const [query, setQuery] = useState("");
  const close = () => {
    setQuery("");
    onClose();
  };
  const choose = (id: number) => {
    setQuery("");
    onChoose(id);
  };
  const q = query.trim().toLocaleLowerCase();
  const shown = q
    ? choices.filter(
        (c) => c.name.toLocaleLowerCase().includes(q) || c.group.toLocaleLowerCase().includes(q),
      )
    : choices;
  const groups = [...new Set(shown.map((c) => c.group))];
  return (
    <AppDialog open={open} onClose={close} size="browse" bodySx={{ pt: 0 }}>
      <Stack spacing={CONTROLS.gap.section}>
        {/* The search and "none" stay on top while the list scrolls under
            them. "None" is a real answer: scoring her with no blessing at
            all is how you read what the blessing is worth. */}
        <Stack
          spacing={CONTROLS.gap.wrap}
          sx={{
            position: "sticky",
            top: 0,
            zIndex: 1,
            bgcolor: "background.paper",
            pt: CONTROLS.gap.section,
            pb: CONTROLS.gap.wrap,
          }}
        >
          <SearchField
            autoFocus
            fullWidth
            placeholder={t("grant.searchPlaceholder", { label: t(label) })}
            value={query}
            onChange={setQuery}
            // Enter takes the one match left, the way a picker's search does.
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown.length === 1) choose(shown[0].id);
            }}
          />
          <Button onClick={() => choose(0)}>{t("grant.scoreWithNone", { label: t(label) })}</Button>
        </Stack>
        {groups.map((group) => (
          <Stack key={group} spacing={CONTROLS.gap.wrap}>
            <SectionTitle>{group}</SectionTitle>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: CONTROLS.gap.wrap,
              }}
            >
              {shown
                .filter((c) => c.group === group)
                .map((c) => (
                  <IconLabel key={c.id} label={c.title ?? c.name} detail={c.hover()}>
                    <ToggleButton
                      value={c.id}
                      selected={selected(c.id)}
                      onChange={() => choose(c.id)}
                      // The row grows to its art: a fixed button height
                      // left the taller relic and blessing art hanging
                      // over the frame.
                      sx={{
                        justifyContent: "flex-start",
                        gap: CONTROLS.gap.toolbar,
                        width: "100%",
                        height: "auto",
                        py: CONTROLS.gap.wrap,
                      }}
                    >
                      {c.icon}
                      <Typography variant="body" sx={{ textAlign: "left" }}>
                        {c.name}
                      </Typography>
                    </ToggleButton>
                  </IconLabel>
                ))}
            </Box>
          </Stack>
        ))}
      </Stack>
    </AppDialog>
  );
}

// ---------------------------------------------------------------------------
// Stats tab
// ---------------------------------------------------------------------------

/** Ordered tie breakers as a breadcrumb of buttons: drag to reorder, click
 *  an active one to remove it, click a grey one to append it. Applies on
 *  EXACT score ties only (both modes). Keys the run already drives can't be
 *  added — which keys those are depends on the mode, so the caller passes
 *  the rule. */
// 3 decimals — the precision normalizeTieTolerance keeps, so a stored value
// off the slider's 0.05 grid reads as itself rather than rounded.
const fmtTol = (v: number) => grouped(v, 3);

function TieBreakEditor({
  value,
  blockedTipOf,
  promotedFirst,
  tolerance,
  onChange,
  onTolerance,
}: {
  value: TieBreakKey[];
  /** Why a key can't do tie-break work in the current settings (null =
   *  usable) — weighted/bounded stats in balanced, eHP itself in survival. */
  blockedTipOf: (key: TieBreakKey) => ReactNode;
  /** No stat weighted — the first key IS the run's objective (see
   *  `promotedTieBreak`), the later keys break its ties. */
  promotedFirst: boolean;
  /** How close to the best score still counts as a tie, in PERCENT (0..20,
   *  three decimals) — 0 is the classic exact-tie rule. */
  tolerance: number;
  onChange: (next: TieBreakKey[]) => void;
  onTolerance: (v: number) => void;
}) {
  const t = useT();
  const color = (key: TieBreakKey) => {
    if (key === "ehp") return EHP_COLOR;
    if (key === "damage") return DAMAGE_COLOR;
    return STAT_COLORS[key];
  };
  // A card of its own under the stats: the heading
  // and its hover are the card's title.
  return (
    <Card
      title={t("tieBreak.title")}
      tip={
        <TipContent
          lead={t("tieBreak.lead")}
          points={[
            t("tieBreak.pointReorder"),
            t("tieBreak.pointPromoted"),
            t("tieBreak.pointBound", { min: t("stats.colMin"), max: t("stats.colMax") }),
            t("tieBreak.pointTolerance"),
          ]}
          note={t("tieBreak.note")}
        />
      }
    >
      <Stack spacing={CONTROLS.gap.wrap}>
        {/* The one order-of-keys control: the trait
            cards of a Grim Forest leg use it too. */}
        <KeyOrder
          value={value}
          options={TIE_BREAK_OPTIONS}
          label={(key) => tieBreakLabel(key, t)}
          color={color}
          blockedTipOf={blockedTipOf}
          removeTip={(reason) => tNodes(t, "tieBreak.blockedClickToRemove", {}, { reason })}
          empty={t("tieBreak.none")}
          onChange={onChange}
        />
        {/* Tolerance: how far under the best score the keys still rank.
          Useless with no key to rank by, so the slider disables then and
          explains itself on hover. */}
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
          <Typography variant="hint">{t("tieBreak.tolerance")}</Typography>
          {/* Inset as PADDING on a box of its own: bare text sits both sides
              and the end-of-track thumb overhangs the track (see the token's
              doc). A margin on the slider itself lost to the row's spacing,
              which rewrites its children's margins — the thumb then sat on
              the label at 0%. */}
          <Box
            sx={{
              px: CONTROLS.sliderInset,
              display: "inline-flex",
              // A narrow card shortens the track.
              minWidth: 0,
              flex: `0 1 ${CONTROLS.toleranceSlider}px`,
            }}
          >
            <Explainer
              wrap
              fullWidth
              tip={value.length === 0 ? t("tieBreak.toleranceNeedsKeys") : undefined}
            >
              <Slider
                value={tolerance}
                min={0}
                max={TIE_TOLERANCE_MAX_PCT}
                step={0.05}
                disabled={value.length === 0}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => t("tieBreak.toleranceValue", { n: fmtTol(v) })}
                onChange={(_, v) => onTolerance(v as number)}
                sx={{ width: "100%", maxWidth: CONTROLS.toleranceSlider }}
              />
            </Explainer>
          </Box>
          <Typography variant="hint" sx={TABULAR}>
            {t("tieBreak.toleranceValue", { n: fmtTol(tolerance) })}
          </Typography>
          {/* What the value means, as a hover beside it rather than a
              caption that repeats the number. With
              no key the slider's own hover already says why it is off. */}
          {value.length > 0 && (
            <InfoTip
              tip={
                tolerance > 0
                  ? t("tieBreak.toleranceHint", { n: fmtTol(tolerance) })
                  : t("tieBreak.toleranceExact")
              }
            />
          )}
        </Stack>
        {/* Below BOTH rows — appearing mid-editor shifted everything under it. */}
        {promotedFirst && value.length > 0 && (
          <Typography variant="hint">
            {t("tieBreak.promotedFirst", { key: tieBreakLabel(value[0], t) })}
          </Typography>
        )}
      </Stack>
    </Card>
  );
}

/** Priority slider flanked by one-click snap buttons — 0 left, max right. */
function PriorityControl({
  value,
  color,
  disabled = false,
  onChange,
}: {
  value: number;
  color?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const snap = (v: number) => (
    <Button
      variant="text"
      disabled={disabled}
      onClick={() => onChange(v)}
      sx={{ minWidth: CONTROLS.prioritySnap, color }}
    >
      {v}
    </Button>
  );
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      {snap(0)}
      <Slider
        value={value}
        min={0}
        max={PRIORITY_MAX}
        valueLabelDisplay="auto"
        disabled={disabled}
        onChange={(_, v) => onChange(v as number)}
        sx={{
          width: CONTROLS.prioritySliderStats,
          color,
        }}
      />
      {snap(PRIORITY_MAX)}
    </Stack>
  );
}

export function StatsTab({
  settings,
  onChange,
  panelBar,
  champ,
  heroOf,
  ceilings,
  ceilingsPending,
  profiles,
  areaBonusLevels,
  currentAnom,
  onOpenEnemy,
  enemyLinked = false,
  relations = null,
  only,
  sheetOpen = false,
}: SettingsProps & {
  champ: UiChampion | null;
  /** The page manual shows the tab's two cards one at a time
   *  (`manualShots/optimizer.tsx`); the page itself draws both. */
  only?: "stats" | "ties";
  /** Whether the sheet columns start unfolded: the manual explains Cap,
   *  which stands among them. */
  sheetOpen?: boolean;
  /** The team the champion on screen is optimized in, for a Min or Max that
   *  names a team-mate (F16). Null = optimized alone: not offered. */
  relations?: RelationView | null;
  /** Where the Enemy column's header leads: the Enemy card, which is the ONE
   *  door onto the fight. The header used to be a
   *  second editor — a stage pick or a named enemy, writing the very fields
   *  the Enemy card holds — and re-aimed a linked team from a screen that
   *  said nothing about it. The column still SHOWS the fight, because that
   *  is what the numbers beside it are scored against. */
  onOpenEnemy?: () => void;
  /** The champion's enemy is the team's: the header then leads to the team's
   *  Enemy card (the tab where it can be edited), and its hover says so. */
  enemyLinked?: boolean;
  /** Champion identity — names the picked stage champion in the Enemy
   *  column's header. */
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The account's own Observatory levels — what the picked area actually
   *  adds, so Current is read in the SAME fight the solver scores. */
  areaBonusLevels: Record<string, Record<string, number>>;
  /** Worn-gear anomalous totals (ANOM space), memoized by the page: the
   *  damage-taken axes among them are part of Current's eHP. */
  currentAnom: number[];
  /** Reachable ceilings (background ghost runs); null = pending. */
  ceilings: {
    values: (number | null)[];
    ehp: number | null;
    /** True = the eHP ghost hit its time budget: `ehp` is its best FOUND
     *  build (a real "reachable at least this" witness), not the proven
     *  ceiling — rendered as "≥ value". */
    ehpLowerBound: boolean;
  } | null;
  /** A fresh scan is under way — the shown ceilings are the previous
   *  config's until it lands (they render dimmed). */
  ceilingsPending: boolean;
  /** Damage profiles of the champion's damaging skills vs the configured
   *  enemy (null = loading / no capture). */
  profiles: SkillDamageProfile[] | null;
}) {
  const t = useT();
  // Too narrow for the sheet, it scrolls
  // sideways under its pinned Stat column.
  const { onBox: statColsBox, onTable: statColsTable, tableSx: statColsSx } = useColumnPages();
  // Each edit builds on the last one made, not on the last render: two
  // ticks in one menu visit land before the page draws again, and the
  // second must not start from the settings the first already changed.
  const latestRef = useRef(settings);
  useLayoutEffect(() => {
    latestRef.current = settings;
  }, [settings]);
  const set = (mut: (s: OptimizerSettings) => void) => {
    const next = structuredClone(latestRef.current);
    mut(next);
    latestRef.current = next;
    onChange(next);
  };
  const ehpScored = settings.ehpPriority > 0;
  // The Damage pseudo-stat scores the SELECTED skill (null = A1, the first
  // damaging active); its profile names the gear axes the damage owns.
  //
  // The picker lists the whole kit now — passives, non-damaging casts and
  // the other metamorph form — so the DEFAULT can no longer be `profiles[0]`
  // (that would be A1 only by luck, and a passive or the alt form's skill
  // just as easily). It is the first DAMAGING CAST on the form shown — the
  // row Rust's `compile_damage` defaults to — whether or not the probe could
  // score it: then the row shown as A1 IS the one the run scores, and one
  // the probe refuses shows its reason here instead of a neighbour's number.
  // A pick from the other form is no pick on this one, the way the run
  // resolves it.
  const onForm = (profiles ?? []).filter((p) => p.form === settings.form);
  const mythical = champ?.alt != null || (profiles ?? []).some((p) => p.form === 2);
  const storedProfile =
    (settings.damage.skillTypeId != null
      ? onForm.find((p) => p.skillId === settings.damage.skillTypeId)
      : onForm.find((p) => p.active && p.reason !== NOT_SCOREABLE_NO_DAMAGE)) ?? null;
  // The skill reads "None" while the run uses no damage, so a stored skill
  // the app can't score could never be changed: the priority slider needs a
  // skill it can score, and the picker waits for the priority. The first
  // skill it can score stands in until then, and turning damage on stores it
  // (`takeDamageSkill`).
  const damageUsed = usesDamage(settings);
  const selectedProfile =
    damageUsed || storedProfile?.linear != null
      ? storedProfile
      : (onForm.find(skillPickable) ?? storedProfile);
  const takeDamageSkill = (s: OptimizerSettings) => {
    if (selectedProfile != null && selectedProfile !== storedProfile)
      s.damage.skillTypeId = selectedProfile.skillId;
  };
  const damageScoreable = selectedProfile?.linear != null;
  // The extra crit chance every scored hit is sure of: the picked skill's, or
  // under the rotation the smallest among the skills it casts.
  // No such skill (the list still loading) is no bonus — never an Infinity
  // that would floor the C.RATE prefill at 0.
  const rotationBonuses = (profiles ?? [])
    .filter((p) => p.rotation?.damaging && p.rotation.casts > 0)
    .map((p) => p.critBonus ?? 0);
  const critBonusFloor =
    settings.damage.rotation != null
      ? rotationBonuses.length > 0
        ? Math.min(...rotationBonuses)
        : 0
      : (selectedProfile?.critBonus ?? 0);
  const damageScored = settings.damage.priority > 0 && damageScoreable;
  // A scored eHP owns HP and DEF outright — their sliders lock and READ as
  // 0 (shares included), but the stored priorities stay untouched and come
  // back when eHP drops to 0. The other direction locks too: weighted
  // HP/DEF block the eHP slider (they are mutually exclusive). A scored
  // Damage owns its skill's formula axes plus the crit axes its reading
  // actually READS: C.DMG unless crits never land, C.RATE only under
  // "average hit" — the crit-hit reading PRESUMES the crit,
  // "never crits" reads neither, and an unread axis's slider
  // stays yours (mirrors Rust `solver_settings`).
  const ownedByEhp = (axis: number) => ehpScored && (axis === HP_AXIS || axis === DEF_AXIS);
  // Only the CLASSIC axes are considered here — ownership exists to grey a
  // slider, and the anomalous axes have none (they are scenario modifiers,
  // folded into Damage/eHP by the Scenario tab's enemy, never weighted).
  // Takes the profile so the skill dropdown can ask about the skill being
  // picked, not the one being left.
  const profileOwnsAxis = (p: SkillDamageProfile | null, axis: number) =>
    (p?.axes.includes(axis) ?? false) &&
    !(axis === CRIT_RATE_AXIS && settings.damage.critMode !== "avg") &&
    !(axis === CRIT_DMG_AXIS && settings.damage.critMode === "never");
  const damageOwnsAxis = (axis: number) => profileOwnsAxis(selectedProfile, axis);
  const ownedByDamage = (axis: number) => damageScored && damageOwnsAxis(axis);
  // A SATURATED axis (min ≥ cap, e.g. C.RATE min 100% + cap 100%) scores
  // identically on every legal build — its priority is a no-op and parks
  // (mirrors Rust `solver_settings`).
  // `settings.stats` holds the CLASSIC 8; a damage profile's axes speak the
  // full solver space, so an anomalous axis can reach these — it simply has
  // no row to saturate or weight.
  const saturated = (axis: number) => {
    const c = settings.stats[axis];
    return c != null && c.min != null && c.cap != null && c.min >= c.cap;
  };
  const shownPriority = (axis: number) =>
    ownedByEhp(axis) || ownedByDamage(axis) || saturated(axis)
      ? 0
      : (settings.stats[axis]?.priority ?? 0);
  const ehpBlocked =
    !ehpScored && (settings.stats[HP_AXIS].priority > 0 || settings.stats[DEF_AXIS].priority > 0);
  // Entering Damage mirrors eHP: a weighted owned axis blocks the slider
  // until zeroed (skill SWITCHES while scored park newly-owned axes
  // instead — a dropdown change can't be blocked).
  const damageOwnedWeighted = (selectedProfile?.axes ?? []).filter(
    (axis) => damageOwnsAxis(axis) && (settings.stats[axis]?.priority ?? 0) > 0,
  );
  const damageBlocked =
    settings.damage.priority <= 0 && damageScoreable && damageOwnedWeighted.length > 0;
  /** Stats named in a sentence, each in its own colour. */
  const statNames = (axes: number[]) =>
    axes.flatMap((a, i) => [
      i > 0 ? ", " : null,
      <StatName key={a} axis={a} name={solverAxisLabel(a, t)} />,
    ]);
  const blockedBy = (axes: number[]) =>
    tNodes(t, "stats.damageBlocked", {}, { stats: statNames(axes) });
  const damageBlockedTip = damageOwnedWeighted.length > 0 ? blockedBy(damageOwnedWeighted) : "";
  // The floor the crit-hit reading fills in: the cap, less the scored skill's
  // own extra crit chance (Heartseeker +30% needs only 70% C.RATE).
  const critCap = statCap(CRIT_RATE_AXIS);
  const critFloor = critCap == null ? null : Math.max(0, critCap - critBonusFloor);
  /** Enabling Damage under "crits assured" prefills the min C.RATE floor to
   *  the cap ONCE (empty field only — user edits win). Written as a mutation
   *  so the skill dropdown's auto-bump gets the same prefill the slider does. */
  const setDamagePriorityIn = (s: OptimizerSettings, v: number) => {
    if (
      v > 0 &&
      s.damage.priority <= 0 &&
      s.damage.critMode === "crit" &&
      limitUnset(s.stats[CRIT_RATE_AXIS], "min")
    ) {
      s.stats[CRIT_RATE_AXIS].min = critFloor;
    }
    if (v > 0) takeDamageSkill(s);
    s.damage.priority = v;
  };
  const setDamagePriority = (v: number) => set((s) => setDamagePriorityIn(s, v));
  // ONE pool: eHP and Damage are pseudo-stats sharing it with the weighted
  // stats (mirrors Rust `solver_settings`).
  const poolTotal =
    settings.stats.reduce((sum, _c, axis) => sum + shownPriority(axis), 0) +
    settings.ehpPriority +
    (damageScoreable ? settings.damage.priority : 0);
  const shareOf = (p: number) => (poolTotal > 0 ? p / poolTotal : 0);
  const promoted = promotedTieBreak(settings);
  // The stat sheet (the old Champion tab's payload, merged):
  // Base / Gear+sets / Other unfold behind the Current header's chevron,
  // and Cap joins them there — reference, not daily input. Form-aware:
  // the alt form shows ITS captured sheets, and Current follows (this
  // also fixes Current showing base-form numbers under the alt toggle).
  const [sheet, setSheet] = useState(sheetOpen);
  // The picked stage champion stands as a COLUMN of its own beside Current
  // — "they have 200 RES" is only actionable next to
  // the ACC you are building. Deliberately OUTSIDE the sheet chevron: the
  // sheet unfolds where Current comes from, and the enemy is not part of
  // that story, so it stays put whether the sheet is open or closed.
  // `heroOf` is not optional here: the enemy's own affinity and faction decide
  // whether her leader's aura reaches her, and the picker's cards already read
  // them — this column has to agree with those cards.
  const enemyCtx = enemyFightCtx(settings);
  const fight = useStageFight(enemyCtx, heroOf);
  const stageEnemy = enemyCtx.enemy;
  const source = settings.damage.enemy.source;
  /** A stage-wide pick's folded sheet — the target when no single champion on
   *  it was chosen. Mutually exclusive with `stageEnemy`. */
  const wholeStage = source?.t === "stage" && stageEnemy == null ? source.sheet : null;
  const place = settings.damage.enemy.place;
  const placeName = place ? placeLabel(t, place) : null;
  const enemyName =
    stageEnemy == null
      ? null
      : (heroOf(stageEnemy.heroTypeId)?.name ??
        t("champion.unnamed", { id: stageEnemy.heroTypeId }));
  const { config: appConfig } = useApp();
  // `activeNamedEnemy` matches over every named enemy, hidden ones included,
  // so a hidden one the card still holds is named rather than reading as
  // "Custom target". Its own doc covers what a match means.
  const activePreset = activeNamedEnemy(appConfig, settings);
  /**
   * The target's numbers, on the eight-axis grid this column speaks — read off
   * the Enemy card, WHATEVER named the fight.
   *
   * This is the column's ONE source. A preset, a whole stage and a picked
   * stage champion all land in `damage.enemy` (`applyStagePick` copies the
   * resolved sheet through `ENEMY_SHEET_AXES`, `applyEnemyPreset` writes the
   * preset), and the solver scores against that card and nothing else — so
   * reading anything else here is the column describing a different fight from
   * the one that will be run.
   *
   * It used to branch: a picked champion read the live corpus sheet
   * (`fight.sheet`) and a whole stage read the frozen `context.wholeStage`,
   * both bypassing the card. The card stayed editable throughout, so typing a
   * SPD on the Scenario tab moved the solver's target and left this column
   * printing the corpus number — two screens disagreeing about one fight,
   * which is the very thing sharing the write path was meant to end.
   *
   * Nothing is lost by dropping the corpus read: `stageEnemySheet` folds the
   * stage's tuning and the enemy leader's aura in BEFORE the pick is applied,
   * so the card already holds the final numbers rather than a champion's
   * untuned base. What the corpus still knows and the card cannot is handled
   * below — the shifts behind a stat whose base is unknown stay a fallback,
   * and `tuningUnknown` still speaks through the pick itself.
   *
   * Six axes: HP, DEF and ATK decide gear value, and SPD / RES / ACC state
   * what the target is — which is what lets the column's
   * click gestures work off a plain target instead of only off a picked stage.
   * The remaining axes have nothing to show.
   *
   * WHETHER A 0 IS A NUMBER depends on where the card's values came from, and
   * the pick is what says so. On a hand-set or preset target a 0 means "not
   * stated" — a target like "Squishy" names HP and DEF and genuinely has no
   * SPD you could beat — so it reads as a dash, because filling one in would
   * be inventing the fight. On a PICKED fight every axis was written from a
   * resolved sheet, so a 0 is the measured value: plenty of campaign champions
   * really do have ACC 0, and dashing it would hide the resistance the column
   * exists to compute (it is exactly what the ACC bracket is read against).
   */
  const picked = source != null;
  const presetSheet = useMemo((): (number | null)[] | null => {
    const e = settings.damage.enemy;
    const stated = (v: number) => (v > 0 || picked ? v : null);
    const row: (number | null)[] = Array.from({ length: STAT_COUNT }, () => null);
    // HP, DEF and ATK stay strictly positive even on a pick: they DIVIDE in
    // the damage and eHP formulas, so a 0 there is a broken fight rather than
    // a soft one, and the dash is the honest reading.
    row[HP_AXIS] = e.hp > 0 ? e.hp : null;
    row[DEF_AXIS] = e.def > 0 ? e.def : null;
    row[ATK_AXIS] = e.atk > 0 ? e.atk : null;
    row[SPD_AXIS] = stated(e.spd);
    row[RES_AXIS] = stated(e.res);
    row[ACC_AXIS] = stated(e.acc);
    return row;
  }, [settings.damage.enemy, picked]);
  /**
   * What the column's header calls the target it is showing.
   *
   * There is no "nothing picked" state to fall back to: a scenario ALWAYS
   * carries a fight (a fresh one starts at the configured Enemy defaults), so
   * the column always has real numbers to state. The header names a stage
   * champion, else the built-in target whose numbers these are, else the fight
   * as the hand-set thing it is — and in every case the name is the button
   * that changes it.
   */
  const targetName =
    enemyName ??
    (activePreset != null
      ? activePreset.label
      : wholeStage != null
        ? (placeName ?? t("common.stageHighest"))
        : source?.t === "battle"
          ? t("stats.lastBattle")
          : t("stats.customEnemy"));
  // Her kind as the arena met it on the other side:
  // what a build has to keep up with, beside the fight's own numbers. The
  // same builds the face hovers spread, so the two never disagree.
  const faces = useChampFaces();
  const metBuilds = champ ? faces?.metBuilds(champ.typeId) : undefined;
  const arena = useMemo(() => metSpread(metBuilds ?? []), [metBuilds]);
  const arenaOf = (axis: number) => arena?.stats.find((st) => ROLE_AXIS[st.role] === axis) ?? null;
  // eHP per build, then spread: a median HP beside a median DEF would be
  // nobody's eHP. Read like the enemy column's (`ehp`), so the two compare.
  const arenaEhp = useMemo(
    () =>
      spreadOf(
        (metBuilds ?? []).flatMap((u) =>
          u.stats.maxHp != null && u.stats.defence != null
            ? [{ v: ehp(u.stats.maxHp, u.stats.defence), wt: wtOf(u) }]
            : [],
        ),
      ),
    [metBuilds],
  );
  const champName = champ ? (heroOf(champ.typeId)?.name ?? "") : "";
  const sheets = settings.form === 2 ? (champ?.alt ?? null) : champ;
  const sheetBase = sheets?.base ?? null;
  const sheetTotalB = sheets?.totalBonus ?? null;
  const sheetArtB = sheets?.artifactsBonus ?? null;
  // What the SCENARIO adds before any gear is scored. The captured oracle
  // sheet cannot carry it — that sheet is computed for the champion alone and
  // is area-independent — but every backend call folds it, into the context
  // AND into the "right now" column the reference Min/Max are read against.
  // So this column folds it too, or Reachable would move when an aura is
  // added while Current sat still. It is "Other" by nature (not gear), which
  // is also the sheet column it belongs in.
  const ctxAdd = contextSheetBonus(resolvedContext(settings, { areaBonusLevels }), sheetBase);
  const sheetOther =
    sheetTotalB && sheetArtB
      ? sheetTotalB.map((t, axis) => t - (sheetArtB[axis] ?? 0) + (ctxAdd[axis] ?? 0))
      : null;
  const current =
    sheetBase && sheetTotalB
      ? sheetBase.map((b, axis) => b + (sheetTotalB[axis] ?? 0) + (ctxAdd[axis] ?? 0))
      : null;
  // Current's eHP is read in the same fight the solver reads it — the enemy's
  // Ignore DEF, our own effects, the damage-taken fold — the Reachable cell
  // beside it is Rust's own number under the same reading.
  const currentEhp =
    current == null
      ? null
      : scenarioEhp(settings.damage, current[HP_AXIS], current[DEF_AXIS], currentAnom);
  // The stats as the Min/Max read them: the champion's own picked buffs and
  // debuffs counted in. eHP keeps the raw sheet —
  // `scenarioEhp` folds the DEF effects itself.
  // Which stats the picks move at all (where "with buffs" is offered), and
  // the reading each row actually speaks (only the ticked ones take them).
  const picksFold = ownStatFold(settings.damage.ownEffects ?? []);
  const touched = (axis: number) => buffsTouch(picksFold, axis);
  const buffs = statReadingFold(settings);
  const setWithBuffs = (axis: number, on: boolean, all: boolean) =>
    set((s) => {
      for (const [a, cfg] of s.stats.entries())
        if (a === axis || (all && touched(a))) cfg.withBuffs = on;
    });
  const currentShown = current ? buffedCore(current, buffs) : null;
  // The buffs are "Other" too, so Base + Gear + Other still adds up to Current.
  const otherShown =
    sheetOther && current && currentShown
      ? sheetOther.map((v, axis) => v + (currentShown[axis] ?? 0) - (current[axis] ?? 0))
      : null;
  // Reachable cells dim while a fresh background scan is pending — the
  // subtle "these numbers are the previous config's" cue.
  const reachableSx = (color: string) => ({
    color: ceilingsPending ? "text.disabled" : color,
  });
  // A key can only be USELESS as a tie breaker when it IS the run's whole
  // objective — then the score is a monotone function of it and equal scores
  // mean equal values (correcting a too-broad rule).
  // Two things that used to block a key no longer do:
  //   • Min/Max — a bound is not a score. "SPD ≥ 200" leaves every build that
  //     clears it equal as far as the score cares, so ranking those by actual
  //     SPD is exactly the work a tie breaker exists for.
  //   • One weight among several — with SPD 100 + ACC 100, two builds tie at
  //     the same composite with different SPD/ACC splits; a SPD breaker then
  //     picks the higher-SPD one, real information the score threw away.
  // Keys stay opt-in (tie mode costs search time) — this only stops the UI
  // from refusing ones that would do honest work. Mirrored in Rust
  // (pool.rs `solver_settings`), which must strip exactly the same keys.
  const scoredObjectives =
    (ehpScored ? 1 : 0) +
    (damageScored ? 1 : 0) +
    settings.stats.filter((_c, axis) => shownPriority(axis) > 0).length;
  const soleObjective = (isThisKey: boolean) => isThisKey && scoredObjectives === 1;
  const tieBlockedTip = (key: TieBreakKey): ReactNode => {
    if (key === "ehp") return soleObjective(ehpScored) ? t("tieBreak.soleEhp") : null;
    if (key === "damage") {
      if (soleObjective(damageScored)) return t("tieBreak.soleDamage");
      if (!damageScoreable)
        return (
          (selectedProfile && skillUnrankedReason(selectedProfile, t)) ??
          t("tieBreak.damageUnscoreable", { damage: t("stats.rowDamage") })
        );
      return null;
    }
    return soleObjective(shownPriority(key) > 0)
      ? tNodes(t, "tieBreak.soleStat", {}, { stat: <StatName axis={key} /> })
      : null;
  };
  const ties = (
    <TieBreakEditor
      value={settings.tieBreakers}
      promotedFirst={promoted != null}
      blockedTipOf={tieBlockedTip}
      tolerance={settings.tieTolerance}
      onChange={(next) =>
        set((s) => {
          s.tieBreakers = next;
          if (next.includes("damage")) takeDamageSkill(s);
        })
      }
      onTolerance={(v) => set((s) => (s.tieTolerance = v))}
    />
  );
  if (only === "ties") return ties;
  const damagePriority = (
    <PriorityControl
      value={damageScoreable ? settings.damage.priority : 0}
      color={DAMAGE_COLOR}
      disabled={damageBlocked || !damageScoreable}
      onChange={setDamagePriority}
    />
  );
  /** Why the damage slider waits; null while it can be moved. */
  const damagePriorityTip = damageBlocked
    ? damageBlockedTip
    : damageScoreable
      ? null
      : profiles == null
        ? t("stats.damageLoadingSkills")
        : // A marker is not catalog text — the row's own
          // sentence stands in for it (`skillBlockedReason`).
          selectedProfile == null
          ? t("stats.damageNoSkill")
          : (skillBlockedReason(selectedProfile, t) ??
            skillUnrankedReason(selectedProfile, t) ??
            t("stats.damageNoSkill"));
  /** Why the skill and the crit reading wait: nothing in the run reads them. */
  const damageUnusedTip = t("stats.damageUnused");
  /** A skill's stats that already carry a priority of their own. */
  const ownedWeighted = (p: SkillDamageProfile) =>
    p.axes.filter((axis) => profileOwnsAxis(p, axis) && (settings.stats[axis]?.priority ?? 0) > 0);
  /** While damage is unused, a pick turns it on — so a skill whose stats are
   *  weighted is refused up front, as the slider refuses it (`damageBlocked`),
   *  and says why before the click rather than doing nothing after it. */
  const pickRefused = (axes: number[]) => (!damageUsed && axes.length > 0 ? blockedBy(axes) : null);
  const rotationRefused = pickRefused(damageOwnedWeighted);
  /** Every weighted stat that refuses some skill, for the picker's hover. */
  const refusingAxes = damageUsed
    ? []
    : [...new Set((profiles ?? []).filter(skillPickable).flatMap(ownedWeighted))];
  const damageSkillTip = damageUsed
    ? null
    : refusingAxes.length > 0
      ? [
          damageUnusedTip,
          "\n",
          ...tNodes(t, "stats.damageUnusedRefused", {}, { stats: statNames(refusingAxes) }),
        ]
      : damageUnusedTip;
  const damageSkill = (
    <Select
      // ONE control answers "what does Damage score?":
      // the rotation is its first choice, a single
      // skill any other. The Own champion card only tunes the
      // rotation's shares while it is the pick.
      value={
        settings.damage.rotation != null
          ? mythical && settings.damage.rotation.bothForms
            ? ROTATION_BOTH_PICK
            : ROTATION_PICK
          : selectedProfile
            ? String(selectedProfile.skillId)
            : ""
      }
      displayEmpty
      // The list now holds rows that cannot be picked (passives,
      // non-damaging casts), so a kit full of them is still an
      // empty picker — what disables it is having nothing
      // PICKABLE, in either form.
      disabled={!(profiles ?? []).some((p) => skillPickable(p))}
      // Unused, it reads "None" but stays open to a pick, which turns damage
      // on. No value then: picking the stored skill is a change too.
      {...(!damageUsed && { value: "" })}
      renderValue={() => {
        // The stored pick stays and shows again once damage counts.
        const label = !damageUsed
          ? t("stats.damageSkillNone")
          : settings.damage.rotation != null
            ? t(rotationLabel(mythical, settings.damage.rotation.bothForms, settings.form))
            : selectedProfile
              ? `${skillSlotLabel(selectedProfile)} · ${
                  skillName(selectedProfile.name, selectedProfile.skillId) ??
                  t("stats.skillUnnamed")
                }`
              : profiles == null
                ? t("stats.damageSkillLoading")
                : t("stats.damageNoDamagingSkill");
        // The select's value is a fixed width and ellipses; the
        // hover unrolls it. Nothing is EXPLAINED here, so it is a
        // name plate rather than an `Explainer`.
        // ONE skill reads as the kit lists it: its art, then "A2 · name".
        const skill = damageUsed && settings.damage.rotation == null ? selectedProfile : null;
        return skill ? (
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <GameIcon
              kind="skill"
              id={skill.skillId}
              size={CONTROLS.skillPickIcon}
              // The label already names the slot: no art, no stand-in.
              fallback=""
              hideMissing
            />
            <TruncatedText text={label} />
          </Stack>
        ) : damageUsed ? (
          <TruncatedText text={label} />
        ) : (
          <Box component="span" sx={{ color: "text.disabled" }}>
            <TruncatedText text={label} />
          </Box>
        );
      }}
      onChange={(e) =>
        set((s) => {
          const id = Number(e.target.value);
          const p = (profiles ?? []).find((x) => x.skillId === id);
          // A pick while damage is unused IS "score this one": damage goes to
          // full priority at once. Never over a weighted stat the skill owns:
          // the slider refuses that case (`damageBlocked`), and the picker
          // must not do what the slider forbids. Before the skill is written,
          // so the stand-in (`takeDamageSkill`) does not overwrite the pick.
          if (!damageUsed && (p == null || p.linear != null)) setDamagePriorityIn(s, PRIORITY_MAX);
          if (e.target.value === ROTATION_PICK || e.target.value === ROTATION_BOTH_PICK) {
            s.damage.rotation = {
              casts: s.damage.rotation?.casts ?? {},
              bothForms: e.target.value === ROTATION_BOTH_PICK,
            };
            return;
          }
          s.damage.rotation = null;
          s.damage.skillTypeId = id;
          // Both metamorph kits are listed, so a pick can name a
          // skill of the form NOT on screen — the form toggle
          // follows it rather than making the user flip it first.
          // The page's write path keeps
          // the per-form skill memory for the form being left,
          // exactly as the toggle button's own door does.
          if (p != null) s.form = p.form;
          // Picking a SHIELD-scaled skill with no shield
          // configured prefills the flat knob ONCE (scoring Titus A2 with shield 0 reads
          // as if its shield term didn't exist) — like the
          // C.RATE floor prefill, user edits win.
          if (
            p != null &&
            readsShield(p.formulas) &&
            s.damage.ownShield <= 0 &&
            s.damage.ownShieldFlat <= 0
          ) {
            s.damage.ownShieldFlat = DEFAULT_FLAT_SHIELD;
          }
        })
      }
      // WIDTH IS FIXED, never a floor — the picker must not resize
      // to its own text, or every skill switch re-lays out the
      // stats table. A long name ellipses here and reads whole in
      // the menu (and via the hover below).
      fullWidth
      sx={{
        "& .MuiSelect-select": {
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        },
      }}
      MenuProps={{
        slotProps: {
          paper: { sx: { maxWidth: CONTROLS.slots.skillMenu } },
        },
      }}
    >
      {(profiles ?? []).map((p) => {
        // The whole kit is listed, but only a damaging CAST can
        // be scored — the rest are there to be read, not picked.
        // Disabled rather than absent:
        // "her A3 isn't in the list" reads as a bug in the app,
        // "her A3 deals no damage" is the answer.
        const pickable = skillPickable(p);
        const refused = pickRefused(ownedWeighted(p));
        return (
          <MenuItem
            key={p.skillId}
            value={String(p.skillId)}
            disabled={!pickable || refused != null}
            sx={{ whiteSpace: "normal" }}
          >
            <SkillOptionBody p={p} refused={refused} />
          </MenuItem>
        );
      })}
      {/* A Mythical's rotation is two answers:
                        staying in one form never casts
                        Metamorph, alternating does — the shares differ. */}
      <MenuItem
        value={ROTATION_PICK}
        disabled={rotationRefused != null}
        sx={{ whiteSpace: "normal" }}
      >
        <SelectOptionText
          title={t(rotationLabel(mythical, false, settings.form))}
          detail={
            rotationRefused ??
            t(
              !mythical
                ? "scenario.rotationTip"
                : settings.form === 2
                  ? "scenario.rotationTipAltForm"
                  : "scenario.rotationTipBaseForm",
            )
          }
        />
      </MenuItem>
      {mythical && (
        <MenuItem
          value={ROTATION_BOTH_PICK}
          disabled={rotationRefused != null}
          sx={{ whiteSpace: "normal" }}
        >
          <SelectOptionText
            title={t(rotationLabel(true, true, settings.form))}
            detail={rotationRefused ?? t("scenario.rotationFormBothTip")}
          />
        </MenuItem>
      )}
    </Select>
  );
  const damageCrit = (
    <ValueRow
      bare
      label={t("stats.critLabel")}
      // Never wraps: a wrapped group grew the row a line.
      nowrap
      // Unused, it looks muted but takes a pick: the reading is stored for
      // when damage counts, and only a skill pick turns damage on.
      muted={!damageUsed}
      value={damageUsed ? settings.damage.critMode : null}
      onChange={(next) => {
        set((s) => {
          s.damage.critMode = next;
          // The auto-filled floor follows the mode: filled on
          // crit, taken back otherwise ONLY while it still
          // reads exactly as we set it (user edits win).
          if (
            next === "crit" &&
            s.damage.priority > 0 &&
            limitUnset(s.stats[CRIT_RATE_AXIS], "min")
          ) {
            s.stats[CRIT_RATE_AXIS].min = critFloor;
          } else if (next !== "crit" && s.stats[CRIT_RATE_AXIS].min === critFloor) {
            s.stats[CRIT_RATE_AXIS].min = null;
          }
        });
      }}
      // While damage is unused the group's own hover says why: one hover,
      // never one inside another.
      options={CRIT_READINGS.map(([mode, word, tip]) => ({
        value: mode,
        label: t(word),
        hover: damageUsed
          ? tNodes(t, tip, {}, { stat: <StatName axis={CRIT_RATE_AXIS} /> })
          : undefined,
      }))}
    />
  );
  /** The same priority rules stand over both blocks. */
  const priorityHead = (
    <>
      {t("stats.colPriority")}
      <InfoTip
        tip={
          <TipContent
            lead={t("stats.priorityLead")}
            points={[
              t("stats.priorityPointDamage", {
                damage: t("stats.rowDamage"),
                scenario: t("optimizer.tabScenario"),
              }),
              t("stats.priorityPointOwned"),
            ]}
          />
        }
      />
    </>
  );
  return (
    <Stack spacing={2}>
      <TabBar panelBar={panelBar} />
      {/* The table hugs its content and owns its overflow; the Stat column
          stays pinned while the unfolded sheet columns scroll under it —
          without the pin, a narrow window scrolled the stat names away
          (backlog D10b). */}
      {/* Two full-width cards: the stats, then the
          tie breakers. The table keeps its own horizontal scroller. */}
      <Card title={t("stats.cardTitle")}>
        <Stack ref={statColsBox} spacing={CONTROLS.gap.toolbar}>
          <TableScroller stickyFirstCol>
            {/* Hairlines between the column GROUPS — Stat | Priority | Min · Max |
            Reachable · Current | the enemy · the arena | the sheet — so the eye reads
            the table by what each block answers. One
            rule on the table: every row puts its groups in the same
            positions, and the Damage row's skill picker spans from Min on. */}
            <Table
              ref={statColsTable}
              sx={{
                [STATS_GROUP_STARTS.map((n) => `& tr > :nth-of-type(${n})`).join(", ")]: {
                  borderLeft: CONTROLS.hairline,
                  borderLeftStyle: "solid",
                  borderLeftColor: "divider",
                },
                // The sheet reaches the card's edge (`packedTableSx`).
                ...statColsSx,
              }}
            >
              <TableHead>
                {/* Damage has a header of its own: a skill and a crit reading are
                what it is computed for, never limits. */}
                <TableRow>
                  <TableCell />
                  <TableCell>{priorityHead}</TableCell>
                  <TableCell colSpan={2}>
                    {t("stats.damageSkill")}
                    <InfoTip
                      tip={t("stats.damageSkillTip", { rotation: t("scenario.rotation") })}
                    />
                  </TableCell>
                  <TableCell colSpan={sheet ? 8 : 4}>
                    {t("stats.critLabel")}
                    <InfoTip tip={t("stats.critTip")} />
                  </TableCell>
                </TableRow>
                {/* Damage — the second pseudo-stat: one skill's expected damage
                against the Scenario tab's enemy. Scoring it parks the skill's
                formula axes + C.RATE/C.DMG; weighting those blocks it. The
                molding line under it runs on through the row's filler cell. */}
                <TableRow
                  key="damage"
                  sx={{ "& > td, &&&::after": { borderBottomColor: "divider" } }}
                >
                  <TableCell variant="body" component="td" sx={{ color: DAMAGE_COLOR }}>
                    {t("stats.rowDamage")}
                    {/* Slot ALWAYS reserved — the flag arrives async with the
                    profile, and layout must never shift (visibility keeps
                    the box; conditional render didn't). */}
                    <Box
                      component="span"
                      sx={{
                        visibility: damageUsed && selectedProfile?.partial ? "visible" : "hidden",
                      }}
                    >
                      <InfoTip tip={t("stats.damagePartial")} />
                    </Box>
                  </TableCell>
                  <TableCell variant="body" component="td">
                    <Explainer tip={damagePriorityTip} wrap>
                      {damagePriority}
                    </Explainer>
                  </TableCell>
                  {/* The picker spans exactly the Min and Max pair. 0 wide but
                  at least the cell: it FILLS the pair yet never widens it to
                  its own text — a long skill name ellipses and reads whole in
                  the menu. */}
                  <TableCell variant="body" component="td" colSpan={2}>
                    <Box sx={{ width: 0, minWidth: "100%" }}>
                      <Explainer tip={damageSkillTip} wrap fullWidth>
                        {damageSkill}
                      </Explainer>
                    </Box>
                  </TableCell>
                  <TableCell variant="body" component="td" colSpan={sheet ? 8 : 4}>
                    <Explainer tip={damageUsed ? null : damageUnusedTip} wrap>
                      {damageCrit}
                    </Explainer>
                  </TableCell>
                </TableRow>
                <TableRow sx={{ "& > th": { pt: CONTROLS.statsBlockGap } }}>
                  <TableCell>{t("stats.colStat")}</TableCell>
                  <TableCell>{priorityHead}</TableCell>
                  <TableCell align="right">
                    {t("stats.colMin")}
                    <InfoTip
                      tip={
                        <TipContent
                          lead={t("stats.minLead")}
                          points={[
                            t("stats.minPointCast", {
                              damage: t("stats.rowDamage"),
                              ehp: t("stats.rowEhp"),
                              effects: t("effects.rowLabel"),
                            }),
                            t("stats.minPointBox"),
                          ]}
                        />
                      }
                    />
                  </TableCell>
                  <TableCell align="right">{t("stats.colMax")}</TableCell>
                  <TableCell align="right">
                    {t("stats.colReachable")}
                    <InfoTip tip={t("stats.reachableTip")} />
                  </TableCell>
                  <TableCell align="right">
                    {t("stats.colCurrent")}
                    {/* The app's expander idiom (gear accordion): a quiet icon,
                  no boxed toggle — the header row keeps its line height. */}
                    <Explainer
                      tip={
                        sheet ? (
                          t("stats.hideSheet")
                        ) : (
                          <TipList
                            label={t("stats.unfoldSheet", { current: t("stats.colCurrent") })}
                            items={[
                              t("stats.colBase"),
                              t("stats.colGearSets"),
                              t("stats.colOther"),
                              t("stats.colCap"),
                            ]}
                          />
                        )
                      }
                    >
                      <IconButton
                        aria-label={t("stats.sheetColumns")}
                        onClick={() => setSheet((v) => !v)}
                      >
                        {sheet ? (
                          <ExpandMoreRounded fontSize="small" sx={{ color: "text.secondary" }} />
                        ) : (
                          <ChevronRightRounded fontSize="small" sx={{ color: "text.secondary" }} />
                        )}
                      </IconButton>
                    </Explainer>
                  </TableCell>
                  {/* The picked fight's own numbers — the stage's, not a guess.
                Sits between Current and the sheet so the two columns you
                compare stand side by side.
                ALWAYS RENDERED, even with nothing picked: the header is the
                way to the Enemy card (one door onto
                the fight), so an empty column still leads there rather than
                leaving the user to find the other tab. */}
                  <TableCell align="right">
                    {/* The header NAMES the target — a stage champion, a built-in
                    target, or the fight as the hand-set thing it is — and
                    leads to the card that changes it. There is no empty state:
                    a scenario always carries a fight. */}
                    {/* CAPPED and middle-ellipsed: a stage label is the game's own
                    text and runs long ("Champion Proving Grounds · Stage 27"),
                    which stretched this column and with it the whole table.
                    Capped to what the column's BODY
                    needs, so the header is never what widens it — it sits at
                    Reachable's and Current's width. The stage NUMBER is the
                    half that tells two of them apart, so the middle gives way
                    rather than the tail. */}
                    {/* The hover NAMES the target in full — it is the only place a
                    clipped label can be read whole — and then says what
                    clicking does. */}
                    {/* The rows' own two tracks (`EnemyCell`): the name ends where
                    the numbers end, the (i) sits in the bracket lane. */}
                    <Box
                      sx={{
                        display: "grid",
                        // Never under the name: at 0 it ran out of its cell
                        // over Current's header.
                        gridTemplateColumns: `minmax(min-content, 1fr) ${CONTROLS.debuffNeedTrack}px`,
                        columnGap: CONTROLS.gap.wrap,
                        alignItems: "center",
                      }}
                    >
                      <Box sx={{ justifySelf: "end", minWidth: 0 }}>
                        <Explainer
                          wrap
                          tip={t(enemyLinked ? "stats.enemyChangeTeam" : "stats.enemyChange", {
                            enemy: markName(targetName),
                            card: t("enemy.title"),
                            tab: t("optimizer.tabTeam"),
                          })}
                        >
                          <StatAimButton
                            maxWidth={CONTROLS.enemyHeader}
                            disabled={onOpenEnemy == null}
                            onClick={() => onOpenEnemy?.()}
                          >
                            {targetName}
                          </StatAimButton>
                        </Explainer>
                      </Box>
                      <Box sx={{ justifySelf: "start" }}>
                        {stageEnemy != null ? (
                          <InfoTip
                            tip={
                              <TipContent
                                lead={
                                  fight.tuningUnknown
                                    ? t("stats.tuningUnknownLead", {
                                        stage: placeName ?? t("stats.thisFight"),
                                      })
                                    : t(
                                        stageEnemy.boss
                                          ? "stats.stageEnemyLeadBoss"
                                          : "stats.stageEnemyLeadChampion",
                                        { stage: placeName ?? t("stats.thisFightMid") },
                                      )
                                }
                                points={
                                  fight.tuningUnknown
                                    ? [t("stats.tuningUnknownPointFight")]
                                    : [
                                        t("stats.stageEnemyPointReal"),
                                        // name-mark-allow: a card's title, quoted as a control's name
                                        t("stats.stageEnemyPointCard", {
                                          enemy: t("enemy.title"),
                                        }),
                                        t("stats.stageEnemyPointShift"),
                                        t("stats.stageEnemyPointDash"),
                                      ]
                                }
                              />
                            }
                          />
                        ) : wholeStage != null ? (
                          <InfoTip
                            tip={
                              <TipContent
                                lead={t("common.stageHighestLead")}
                                points={[t("stats.wholeStagePointOne")]}
                              />
                            }
                          />
                        ) : (
                          <InfoTip
                            tip={
                              <TipContent
                                lead={t("stats.handSetLead", {
                                  scenario: t("optimizer.tabScenario"),
                                })}
                                points={[t("stats.handSetPointStates")]}
                              />
                            }
                          />
                        )}
                      </Box>
                    </Box>
                  </TableCell>
                  {/* The arena's builds of her kind: the hover is the full
                  spread card, sets and all; the cells are its medians. */}
                  {/* The rows' own two tracks: the name ends where the
                  medians end, the bracket lane stays empty. */}
                  <EnemyCell
                    color="inherit"
                    need={
                      <InfoTip
                        tip={
                          <TipContent
                            lead={t("stats.arenaInfo")}
                            points={[
                              t("stats.arenaPointWeight", {
                                fade: t("settings.arenaFade"),
                                from: t("settings.arenaFrom"),
                              }),
                              arena ? t("stats.arenaPointHover") : t("stats.arenaNotMet"),
                            ]}
                          />
                        }
                      />
                    }
                  >
                    {arena ? (
                      <HoverCard content={spreadHover(metBuilds, champName)}>
                        <span>{t("stats.colArena")}</span>
                      </HoverCard>
                    ) : (
                      t("stats.colArena")
                    )}
                  </EnemyCell>
                  {/* The sheet UNFOLDS to the right of Current:
                appended columns leave every existing column
                exactly where it was — no wiggle on the chevron. */}
                  {sheet && (
                    <>
                      <TableCell align="right">{t("stats.colBase")}</TableCell>
                      <TableCell align="right">{t("stats.colGearSets")}</TableCell>
                      <TableCell align="right">
                        {t("stats.colOther")}
                        <InfoTip
                          tip={
                            <TipList
                              label={t("stats.otherLabel")}
                              items={[
                                t("stats.otherGreatHall"),
                                t("stats.otherArena"),
                                t("stats.otherMasteries"),
                                t("stats.otherGuardians"),
                                t("stats.otherBlessing"),
                                t("stats.otherRelic"),
                                t("stats.otherEmpowerment"),
                                t("stats.otherAuraArea"),
                                t("stats.otherScenarioEffects", {
                                  scenario: t("optimizer.tabScenario"),
                                }),
                              ]}
                            />
                          }
                        />
                      </TableCell>
                      <TableCell align="right">{t("stats.colCap")}</TableCell>
                    </>
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                {/* eHP — a pseudo-stat with its own share of the SAME pool.
              Scoring it parks HP/DEF; weighting HP/DEF blocks it. */}
                <TableRow key="ehp">
                  <TableCell sx={{ color: EHP_COLOR }}>{t("stats.rowEhp")}</TableCell>
                  <TableCell>
                    {(() => {
                      const control = (
                        <PriorityControl
                          value={settings.ehpPriority}
                          color={EHP_COLOR}
                          disabled={ehpBlocked}
                          onChange={(v) => set((s) => (s.ehpPriority = v))}
                        />
                      );
                      return ehpBlocked ? (
                        <Explainer tip={t("stats.ehpBlocked")} wrap>
                          {control}
                        </Explainer>
                      ) : (
                        control
                      );
                    })()}
                  </TableCell>
                  <TableCell align="right" sx={{ color: "text.disabled" }}>
                    {NO_VALUE}
                  </TableCell>
                  <TableCell align="right" sx={{ color: "text.disabled" }}>
                    {NO_VALUE}
                  </TableCell>
                  <TableCell align="right" sx={reachableSx(EHP_COLOR)}>
                    {ceilings == null
                      ? "…"
                      : ceilings.ehp != null
                        ? `${ceilings.ehpLowerBound ? "≥ " : ""}${fmtStatValue(HP_AXIS, ceilings.ehp)}`
                        : NO_VALUE}
                  </TableCell>
                  <TableCell align="right" sx={{ color: EHP_COLOR }}>
                    {currentEhp != null ? fmtStatValue(HP_AXIS, currentEhp) : NO_VALUE}
                  </TableCell>
                  {/* The enemy's staying power, on the same reading as yours —
                  from the stage champion's sheet, or from the Enemy card's own
                  HP and DEF when the target is a built-in one. Through the
                  SAME cell as the eight stat rows: this is the column's widest
                  number, and rendering it bare let it size the whole cell
                  rather than the value track, which broke the alignment the
                  rows below had. */}
                  <EnemyCell color={EHP_COLOR}>
                    {(() => {
                      const hp = presetSheet?.[HP_AXIS];
                      const def = presetSheet?.[DEF_AXIS];
                      return hp != null && def != null
                        ? fmtStatValue(HP_AXIS, ehp(hp, def))
                        : NO_VALUE;
                    })()}
                  </EnemyCell>
                  {arenaEhp == null ? (
                    <ArenaCell color="text.disabled" range={null}>
                      {NO_VALUE}
                    </ArenaCell>
                  ) : (
                    (() => {
                      const lo = fmtStatValue(HP_AXIS, arenaEhp.lo);
                      const hi = fmtStatValue(HP_AXIS, arenaEhp.hi);
                      return (
                        <ArenaCell
                          color={EHP_COLOR}
                          range={lo === hi ? null : t("arena.spreadRange", { lo, hi })}
                        >
                          {fmtStatValue(HP_AXIS, arenaEhp.typical)}
                        </ArenaCell>
                      );
                    })()
                  )}
                  {sheet && (
                    <TableCell align="right" colSpan={4} sx={{ color: "text.disabled" }}>
                      {NO_VALUE}
                    </TableCell>
                  )}
                </TableRow>
                {/* The eight targetable stats. Anomalous substats are NOT here:
              they are scenario modifiers, not stats you aim at
              — they reach the score only through the Damage and
              eHP folds the Scenario tab's enemy selects, the way DEF% and
              flat DEF reach it as one DEF row rather than two sliders. */}
                {/* `set` reads latestRef, and every `set` in these rows runs from a click
                    or an edit, never while drawing: the compiler cannot follow that
                    through the row callbacks. */}
                {/* eslint-disable-next-line react-hooks/refs */}
                {inStatOrder(settings.stats).map(([axis, cfg]) => {
                  const label = solverAxisLabel(axis, t);
                  const color = solverAxisColor(axis);
                  const pct = PERCENT_AXES.has(axis);
                  const pctDecimals = 1;
                  const currentValue = currentShown ? currentShown[axis] : null;
                  return (
                    <TableRow key={label}>
                      <TableCell sx={{ color }}>{label}</TableCell>
                      <TableCell>
                        {(() => {
                          const owned = ownedByEhp(axis) || ownedByDamage(axis) || saturated(axis);
                          const control = (
                            <PriorityControl
                              value={shownPriority(axis)}
                              color={color}
                              disabled={owned}
                              onChange={(v) => set((s) => (s.stats[axis].priority = v))}
                            />
                          );
                          const tip = ownedByEhp(axis)
                            ? t("stats.priorityOwnedByEhp")
                            : ownedByDamage(axis)
                              ? t("stats.priorityOwnedByDamage", {
                                  stat: label,
                                  damage: t("stats.rowDamage"),
                                })
                              : saturated(axis)
                                ? t("stats.prioritySaturated", {
                                    min: t("stats.colMin"),
                                    cap: t("stats.colCap"),
                                  })
                                : null;
                          return tip ? (
                            <Explainer tip={tip} wrap>
                              {control}
                            </Explainer>
                          ) : (
                            control
                          );
                        })()}
                      </TableCell>
                      <TableCell align="right">
                        <Stack
                          direction="row"
                          sx={{ alignItems: "center", justifyContent: "flex-end" }}
                        >
                          <WithBuffsBox
                            axis={axis}
                            stat={label}
                            shown={touched(axis)}
                            on={cfg.withBuffs}
                            onFlip={(all) => setWithBuffs(axis, !cfg.withBuffs, all)}
                          />
                          <LimitField
                            axis={axis}
                            kind="min"
                            cfg={cfg}
                            stat={label}
                            relations={relations}
                            onEdit={(mut) => set((s) => mut(s.stats[axis]))}
                            numberField={
                              <NumField
                                percent={pct}
                                percentDecimals={pctDecimals}
                                value={cfg.min}
                                onChange={(v) => set((s) => setStatLimit(s.stats[axis], "min", v))}
                              />
                            }
                          />
                        </Stack>
                      </TableCell>
                      <TableCell align="right">
                        <LimitField
                          axis={axis}
                          kind="max"
                          cfg={cfg}
                          stat={label}
                          relations={relations}
                          onEdit={(mut) => set((s) => mut(s.stats[axis]))}
                          numberField={
                            <NumField
                              percent={pct}
                              percentDecimals={pctDecimals}
                              value={cfg.max}
                              onChange={(v) => set((s) => setStatLimit(s.stats[axis], "max", v))}
                            />
                          }
                        />
                      </TableCell>
                      <TableCell align="right" sx={reachableSx(color)}>
                        {ceilings == null
                          ? "…"
                          : ceilings.values[axis] != null
                            ? fmtStatValue(axis, buffedStat(buffs, axis, ceilings.values[axis]))
                            : NO_VALUE}
                      </TableCell>
                      <TableCell align="right" sx={{ color }}>
                        {currentValue == null ? (
                          NO_VALUE
                        ) : cfg.withBuffs && current != null && touched(axis) ? (
                          // Read with buffs: the plain number is one hover away.
                          <Explainer
                            wrap
                            tip={t("stats.withoutBuffs", {
                              value: fmtStatValue(axis, current[axis]),
                            })}
                          >
                            <span>{fmtStatValue(axis, currentValue)}</span>
                          </Explainer>
                        ) : (
                          fmtStatValue(axis, currentValue)
                        )}
                      </TableCell>
                      {(() => {
                        // The Enemy card, whatever named the fight — a preset, a
                        // whole stage or a picked champion all land there, and it
                        // is what the solver scores against. An axis the card does
                        // not state stays null and falls through to the dash or to
                        // the stage's own shifts below, the honest answer for a
                        // target with no such stat.
                        const value = presetSheet?.[axis] ?? undefined;
                        if (value == null) {
                          // Only where the card states nothing AND a stage is
                          // picked: the stage's rows are then all there is, and
                          // they ADD to a stat we cannot state — dimmed and
                          // signed, so neither ever reads as "the enemy has 240".
                          const flat = stageEnemy == null ? undefined : fight.stats.get(axis);
                          const shift = stageEnemy == null ? undefined : fight.scaled.get(axis);
                          return (
                            <EnemyCell color={color}>
                              <Box component="span" sx={{ color: "text.disabled" }}>
                                {flat != null
                                  ? fmtStageFlat(axis, flat)
                                  : shift != null
                                    ? fmtStageShift(shift)
                                    : NO_VALUE}
                              </Box>
                            </EnemyCell>
                          );
                        }
                        // SPD aims too, and at the number that WINS the race
                        // rather than ties it: turn order is strictly
                        // greater-than, so the floor is theirs + 1.
                        const aim =
                          axis === SPD_AXIS
                            ? () =>
                                set((s) =>
                                  setStatLimit(s.stats[SPD_AXIS], "min", Math.floor(value) + 1),
                                )
                            : null;
                        const shown = fmtStatValue(axis, value);
                        return (
                          <EnemyCell
                            color={color}
                            // Beside the enemy's RES/ACC, what YOU need against
                            // it — the same bracket the picker cards carry, and
                            // clickable here because here there IS a Min to aim
                            // at. It aims at the OPPOSITE row: the number beside
                            // their RES is the ACCURACY that beats it, and the one
                            // beside their ACC is the RESISTANCE that shrugs it
                            // off. Writing it into its own row would set a floor
                            // on the stat the ENEMY has.
                            need={
                              <DebuffNeed
                                axis={axis}
                                value={value}
                                own={
                                  currentShown == null
                                    ? null
                                    : currentShown[axis === RES_AXIS ? ACC_AXIS : RES_AXIS]
                                }
                                onClick={(need) =>
                                  set((s) =>
                                    setStatLimit(
                                      s.stats[axis === RES_AXIS ? ACC_AXIS : RES_AXIS],
                                      "min",
                                      need,
                                    ),
                                  )
                                }
                              />
                            }
                          >
                            {aim ? (
                              <Explainer
                                wrap
                                tip={tNodes(
                                  t,
                                  "optimizer.spdAim",
                                  {
                                    spd: shown,
                                    need: Math.floor(value) + 1,
                                    min: t("stats.colMin"),
                                  },
                                  { stat: <StatName axis={SPD_AXIS} /> },
                                )}
                              >
                                <StatAimButton onClick={aim}>{shown}</StatAimButton>
                              </Explainer>
                            ) : (
                              shown
                            )}
                          </EnemyCell>
                        );
                      })()}
                      {(() => {
                        const st = arenaOf(axis);
                        if (st == null)
                          return (
                            <ArenaCell color="text.disabled" range={null}>
                              {NO_VALUE}
                            </ArenaCell>
                          );
                        const lo = fmtStatValue(axis, st.lo);
                        const hi = fmtStatValue(axis, st.hi);
                        // Their typical RES/ACC carries the same bracket as the
                        // enemy column, aimed at the OPPOSITE row's Min.
                        const other = axis === RES_AXIS ? ACC_AXIS : RES_AXIS;
                        return (
                          <ArenaCell
                            color={color}
                            range={lo === hi ? null : t("arena.spreadRange", { lo, hi })}
                            need={
                              axis === RES_AXIS || axis === ACC_AXIS ? (
                                <DebuffNeed
                                  axis={axis}
                                  value={st.typical}
                                  own={currentShown == null ? null : currentShown[other]}
                                  onClick={(v) =>
                                    set((s) => setStatLimit(s.stats[other], "min", v))
                                  }
                                />
                              ) : null
                            }
                          >
                            {axis === SPD_AXIS ? (
                              // Like the enemy column's SPD: aims the Min at
                              // the number that WINS the race, theirs + 1.
                              <Explainer
                                wrap
                                tip={tNodes(
                                  t,
                                  "optimizer.spdAim",
                                  {
                                    spd: fmtStatValue(axis, st.typical),
                                    need: Math.floor(st.typical) + 1,
                                    min: t("stats.colMin"),
                                  },
                                  { stat: <StatName axis={SPD_AXIS} /> },
                                )}
                              >
                                <StatAimButton
                                  onClick={() =>
                                    set((s) =>
                                      setStatLimit(
                                        s.stats[SPD_AXIS],
                                        "min",
                                        Math.floor(st.typical) + 1,
                                      ),
                                    )
                                  }
                                >
                                  {fmtStatValue(axis, st.typical)}
                                </StatAimButton>
                              </Explainer>
                            ) : (
                              fmtStatValue(axis, st.typical)
                            )}
                          </ArenaCell>
                        );
                      })()}
                      {sheet && (
                        <>
                          <TableCell align="right">
                            {sheetBase ? fmtStatValue(axis, sheetBase[axis]) : NO_VALUE}
                          </TableCell>
                          <TableCell align="right">
                            {sheetArtB ? fmtStatValue(axis, sheetArtB[axis]) : NO_VALUE}
                          </TableCell>
                          <TableCell align="right">
                            {otherShown ? fmtStatValue(axis, otherShown[axis]) : NO_VALUE}
                          </TableCell>
                          <TableCell align="right">
                            <NumField
                              percent={pct}
                              percentDecimals={pctDecimals}
                              value={cfg.cap}
                              onChange={(v) => set((s) => (s.stats[axis].cap = v))}
                            />
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroller>
          {/* The pool, visualized: the pseudo-stats are extra segments when
          scored. */}
          <ShareBar
            segments={[
              ...(ehpScored
                ? [
                    {
                      label: t("optimizer.ehp"),
                      color: EHP_COLOR,
                      share: shareOf(settings.ehpPriority),
                    },
                  ]
                : []),
              ...(damageScored
                ? [
                    {
                      label: t("optimizer.damage"),
                      color: DAMAGE_COLOR,
                      share: shareOf(settings.damage.priority),
                    },
                  ]
                : []),
              ...STAT_ORDER.map((axis) => ({
                label: solverAxisLabel(axis, t),
                color: solverAxisColor(axis),
                share: shareOf(shownPriority(axis)),
              })),
            ]}
          />
        </Stack>
      </Card>

      {only == null && ties}

      {/* Weighting is always relative to each stat's potential (ghost
          single-stat runs) — raw-point scoring let
          big numbers (HP) drown out small ones (SPD), so the toggle is gone.
          The old gated "pivot to defense" rule is gone too:
          tie breakers cover that job once damage scoring
          lands — an eHP/DEF breaker ranks equal-damage nuker builds. */}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Sets tab
// ---------------------------------------------------------------------------

/** Tooltip for a set tile: the full description + proc note + gesture legend. */
function SetTileTooltip({ info }: { info: SetInfo }) {
  const t = useT();
  return (
    /* The tiles are icon-only — the hover leads with the set's name in the
       icon-label voice, so it uses that plate rather than a copy of it. */
    <IconLabelPlate
      /* `setName`, not `info.name`: the no-set stand-in carries a catalog
         KEY where a real set carries the game's own word. */
      label={setName(info.setKindId, t)}
      detail={
        <>
          <SetDescNode info={info} />
          {isScoredProcSet(info) && (
            <Box component="span" sx={{ display: "block" }}>
              {t("sets.procScored")}
            </Box>
          )}
          {isUnscoredProcSet(info) && (
            <Box component="span" sx={{ display: "block" }}>
              {t("sets.procUnscored")}
            </Box>
          )}
          <GestureLegend
            gestures={[
              [t("gesture.click"), t("sets.gestureRequireMid")],
              [<MenuIcon key="ban" of="excludeSet" />, t("sets.gestureBanMid")],
              [t("gesture.rightClick"), t("sets.gestureMenuMid")],
            ]}
          />
        </>
      }
    />
  );
}

/** Pure stat-increment prose ("+12% SPD", "ATK +15%") — covered by the
 *  corpus numbers, so listing it again would duplicate. */
const STAT_LINE_RE =
  /^(?:\+?\d+(?:\.\d+)?\s*%?\s+[A-Za-z.-]+(?:\s[A-Za-z.-]+)?|[A-Za-z.-]+(?:\s[A-Za-z.-]+)?\s+\+\d+(?:\.\d+)?\s*%?)$/;

/** The set's non-stat EFFECT lines active at a piece count: scaling sets
 *  accumulate every tier ≤ count; plain sets keep their prose lines. The
 *  game's text is whole, never split: a tier line shows where the tier
 *  brings a battle skill of its own (a tier only carrying the one before
 *  it is a stat line, which the corpus numbers already say), a classic
 *  set's whole sentence where the set grants one. */
function effectLinesAt(info: SetInfo, pieces: number): string[] {
  const desc = setDescription(info.setKindId);
  if (!desc) return [];
  if (desc.game) {
    if (desc.byPieces)
      return (info.subSets ?? [])
        .filter(
          (tier, i, all) =>
            tier.count <= pieces &&
            tier.skillBonus != null &&
            tier.skillBonus.SkillTypeId !== all[i - 1]?.skillBonus?.SkillTypeId,
        )
        .flatMap((tier) => desc.byPieces?.[String(tier.count)] ?? []);
    return info.skillBonus != null && desc.text ? [desc.text] : [];
  }
  if (desc.byPieces) {
    return Object.entries(desc.byPieces)
      .filter(([count]) => Number(count) <= pieces)
      .map(([, t]) => t.trim())
      .filter((t) => t.length > 0 && !STAT_LINE_RE.test(t));
  }
  return desc.text
    .split("\n")
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !STAT_LINE_RE.test(t));
}

/** A set's bonus at a piece count: exact corpus stat numbers, PLUS the
 *  effect that comes with the set at that count (proc, stacks, …). A
 *  classic set's game sentence states its stats itself ("2 Set: ATK +15%.
 *  Ignores 5% of enemy DEF"), so it stands alone rather than under the
 *  same numbers again. */
function BonusLine({ info, pieces }: { info: SetInfo; pieces: number }) {
  const t = useT();
  const effects = effectLinesAt(info, pieces);
  const desc = setDescription(info.setKindId);
  const bonuses = desc?.game && !desc.byPieces && effects.length > 0 ? [] : bonusesAt(info, pieces);
  // Fixed sets stack per completed set — mark repeated effects once.
  const units = !info.subSets && info.pieces > 0 ? Math.floor(pieces / info.pieces) : 1;
  if (bonuses.length === 0 && effects.length === 0) {
    const byCount = desc?.byPieces?.[String(pieces)];
    if (byCount) return <SetDescText text={byCount} game={desc.game} />;
    if (desc?.text) return <SetDescText text={desc.text} game={desc.game} />;
    return <>{setShortDescription(info, t) ?? t("sets.procEffect")}</>;
  }
  return (
    <Box component="span" sx={{ display: "block" }}>
      {bonuses.length > 0 && (
        <Box component="span" sx={{ display: "block" }}>
          {bonuses.map((b, i) => {
            const { axis, text } = fmtCorpusBonus(b);
            return (
              <Box key={i} component="span" sx={{ color: STAT_COLORS[axis] }}>
                {i > 0 ? " · " : ""}
                {text}
              </Box>
            );
          })}
        </Box>
      )}
      {effects.map((line, i) => (
        <Box key={i} component="span" sx={{ display: "block" }}>
          <SetDescText text={line} game={desc?.game ?? false} />
          {units > 1 ? ` ×${units}` : ""}
        </Box>
      ))}
    </Box>
  );
}

/** Does this set answer the Sets tab's search? Name only
 *  — the `key` is the non-localized internal name and matching it
 *  would light tiles whose visible label says nothing of the sort. */
function setMatchesQuery(
  info: SetInfo,
  query: string,
  t: TranslateFn,
  fold: (text: string) => string,
): boolean {
  // The VISIBLE label, via `setName`: the no-set stand-in's `name` is a
  // catalog key, so matching the raw field made "no set" miss its own tile
  // and "sets" light it instead. Folded for the ACTIVE language for the same
  // reason `t` is a parameter — a helper outside the tree cannot call a hook,
  // and `toLowerCase()` maps Turkish I → ı.
  return fold(setName(info.setKindId, t)).includes(query);
}

/**
 * ONE set setup: the three set cards, plus the header row that says how much
 * of the build it has already spoken for. Alternatives (F5b)
 * repeat this block — the run searches once per setup and ranks
 * every setup's builds together, so the same editing gestures serve all of
 * them and no setup is a second-class citizen.
 */
function SetSetupBlock({
  setup,
  onSetup,
  enabledSlots,
  query,
  headerStart,
  headerEnd,
  groups,
}: {
  setup: SetSetup;
  onSetup: (mut: (s: SetSetup) => void) => void;
  /** Searched slots — a setup requiring more pieces than that cannot fit. */
  enabledSlots: number;
  /** The tab's set search, already folded and trimmed ("" = no search).
   *  Non-matching tiles DIM rather than leave: the wall is how you know where
   *  a set sits, and a grid that reflows under every keystroke loses that. */
  query: string;
  /** Left-aligned content the STACK owns (the worn-sets line). */
  headerStart?: ReactNode;
  /** Buttons owned by the STACK (remove, the panel bar), on the header row. */
  headerEnd?: ReactNode;
  /** See `SetsTab`'s. */
  groups: typeof SET_GROUP_ORDER;
}) {
  const t = useT();
  const ctl = useControlMenus();
  const fold = useFold();
  const requiredPieces = setup.requiredSets.reduce((sum, r) => sum + r.pieces, 0);
  const requiredOf = (id: number) => setup.requiredSets.find((r) => r.set === id);

  // A neutral tile's click requires (a set with several piece counts opens
  // the count picker, each count with its bonus); a lit tile's click takes
  // it back to neutral, ban or requirement alike. The ban is the glyph in
  // the tile's corner, the count is a press on its state line, and the
  // right-click menu holds all of them (docs/ui-rules.md, "A toggle in a
  // wall"). One grid carries both — no separate "required" list to maintain.
  const [reqMenu, setReqMenu] = useState<{
    anchor: HTMLElement;
    info: SetInfo;
  } | null>(null);

  const setRequire = (info: SetInfo, pieces: number | null) =>
    onSetup((s) => {
      s.excludedSets = s.excludedSets.filter((x) => x !== info.setKindId);
      const at = s.requiredSets.findIndex((r) => r.set === info.setKindId);
      if (pieces == null) {
        if (at >= 0) s.requiredSets.splice(at, 1);
      } else if (at >= 0) {
        s.requiredSets[at].pieces = pieces;
      } else {
        s.requiredSets.push({ set: info.setKindId, pieces });
      }
    });

  const toggleBan = (info: SetInfo) =>
    onSetup((s) => {
      s.requiredSets = s.requiredSets.filter((r) => r.set !== info.setKindId);
      const at = s.excludedSets.indexOf(info.setKindId);
      if (at >= 0) s.excludedSets.splice(at, 1);
      else s.excludedSets.push(info.setKindId);
    });

  return (
    <Stack spacing={2}>
      {ctl.menu}
      {/* Gaps, not margins — a wrapped line starts flush left. */}
      <Stack
        direction="row"
        spacing={0}
        sx={{
          alignItems: "center",
          flexWrap: "wrap",
          gap: CONTROLS.gap.toolbar,
        }}
      >
        {headerStart}
        <Box sx={{ flex: 1 }} />
        {/* Beside the button that changes it, not trailing the reference
            lines on the left. */}
        <Typography
          sx={{
            color: requiredPieces > enabledSlots ? "error.main" : "text.secondary",
            "&:empty": { display: "none" },
          }}
          variant="tint"
        >
          {requiredPieces > 0
            ? t(requiredPieces > enabledSlots ? "sets.requiredDoesNotFit" : "sets.requiredFits", {
                required: requiredPieces,
                slots: enabledSlots,
              })
            : ""}
        </Typography>
        {/* Whitelist workflow: ban everything, then un-ban the few sets a
            run may use. */}
        <Button
          onClick={() =>
            onSetup((s) => {
              s.requiredSets = [];
              s.excludedSets = SET_INFOS.filter((i) => i.name != null).map((i) => i.setKindId);
            })
          }
        >
          {t("sets.banAll")}
        </Button>
        {headerEnd}
      </Stack>
      {groups.map(({ group, title }) => {
        // name == null: unreleased placeholder sets (static data only, no
        // localization/art anywhere) — no gear can carry them, so no tile.
        const infos = SET_INFOS.filter((i) => i.name != null && setGroupOf(i) === group).sort(
          (a, b) => a.setKindId - b.setKindId,
        );
        if (infos.length === 0) return null;
        return (
          <Card
            key={group}
            title={t(title)}
            tip={
              <TipContent
                note={
                  <GestureLegend
                    gestures={[
                      [t("gesture.click"), t("sets.gestureRequireLongMid")],
                      [<MenuIcon key="ban" of="excludeSet" />, t("sets.gestureBanLongMid")],
                      [t("gesture.rightClick"), t("sets.gestureMenuLongMid")],
                    ]}
                  />
                }
              />
            }
          >
            <Box
              sx={{
                display: "grid",
                // The tiles share out the card's width.
                gridTemplateColumns: `repeat(auto-fill, minmax(${CONTROLS.gearIcon.tileW}px, 1fr))`,
                gap: CONTROLS.gap.wrap,
              }}
            >
              {infos.map((info) => {
                const req = requiredOf(info.setKindId);
                const banned = setup.excludedSets.includes(info.setKindId);
                // Neutral tiles show the icon alone, CENTERED; the state
                // line appears only on required/banned tiles.
                // Tile height is fixed, so the grid holds.
                const state = banned
                  ? t("sets.stateBanned")
                  : req
                    ? req.pieces === info.pieces
                      ? t("sets.stateRequired")
                      : t("sets.stateRequiredPieces", { count: req.pieces })
                    : null;
                // Dimmed, never disabled: a search is how you FIND a set to
                // click, so the tile under the cursor must still take it.
                const faded = query !== "" && !setMatchesQuery(info, query, t, fold);
                const steps = requireSteps(info);
                const multi = steps.length > 1;
                const banVerb = t(banned ? "sets.unbanOne" : "sets.banOne");
                const openCounts = (anchor: HTMLElement) => setReqMenu({ anchor, info });
                return (
                  <Box
                    key={info.setKindId}
                    sx={{
                      position: "relative",
                      width: CONTROLS.gearIcon.tileW,
                      // The ban glyph shows while the tile is pointed at or
                      // holds the focus; on an excluded tile it always shows.
                      ...REVEALS_ON_ROW,
                    }}
                  >
                    <Explainer tip={<SetTileTooltip info={info} />}>
                      <ToggleButton
                        value={info.setKindId}
                        selected={banned || req != null}
                        color={banned ? "error" : undefined}
                        onChange={(e) => {
                          // A lit tile goes back to neutral in one press.
                          if (banned || req) {
                            setRequire(info, null);
                          } else if (!multi) {
                            setRequire(info, steps[0]);
                          } else {
                            openCounts(e.currentTarget as HTMLElement);
                          }
                        }}
                        // Its right-click menu: the counts (or Require), Not
                        // required, and the ban — the glyph's verb as a row.
                        {...ctl.bind(setName(info.setKindId, t), [
                          ...(multi
                            ? steps.map((n) => ({
                                label: t("sets.piecesCount", { count: n }),
                                icon: <PickMark on={req?.pieces === n} />,
                                selected: req?.pieces === n,
                                run: () => setRequire(info, n),
                              }))
                            : [
                                {
                                  label: t("sets.requireOne"),
                                  icon: <PickMark on={req != null} />,
                                  selected: req != null,
                                  run: () => setRequire(info, steps[0]),
                                },
                              ]),
                          {
                            label: t("sets.notRequired"),
                            icon: <PickMark on={req == null && !banned} />,
                            selected: req == null && !banned,
                            run: () => setRequire(info, null),
                          },
                          {
                            label: banVerb,
                            icon: <MenuIcon of={banned ? "includeSet" : "excludeSet"} />,
                            destructive: !banned,
                            group: true,
                            run: () => toggleBan(info),
                          },
                        ])}
                        sx={{
                          position: "relative",
                          justifyContent: "center",
                          width: CONTROLS.gearIcon.tileW,
                          height: CONTROLS.gearIcon.tileH,
                          // The whole tile fades — its state line included, so a
                          // required set that fell out of the search reads as
                          // "still required, just not what you asked for". It
                          // comes back to full on hover, the MasteryNode idiom.
                          opacity: faded ? CONTROLS.searchMissOpacity : 1,
                          transition: `opacity ${CONTROLS.pendingFadeMs}ms ${EASE_OUT_CSS}`,
                          "&:hover": { opacity: 1 },
                        }}
                      >
                        {/* Icon-only tile — the set's
                          name lives on the hover plate. The state line is a
                          pure OVERLAY on the bottom edge: the icon stays
                          centered and never leaves its frame (flow content pushed it out). */}
                        <Box
                          sx={{
                            opacity: banned ? 0.45 : 1,
                            display: "inline-flex",
                          }}
                        >
                          <SetIcon setKindId={info.setKindId} size={CONTROLS.gearIcon.setTile} />
                        </Box>
                        {state != null && (
                          <Typography
                            variant="tint"
                            sx={{
                              color: banned ? "error.main" : "primary.main",
                              position: "absolute",
                              bottom: 0,
                              left: 0,
                              right: 0,
                              textAlign: "center",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {state}
                            {req && multi && (
                              <ArrowDropDownRounded
                                sx={{
                                  fontSize: CONTROLS.gearIcon.setStateMark,
                                  verticalAlign: "middle",
                                  mx: -0.5,
                                }}
                              />
                            )}
                          </Typography>
                        )}
                      </ToggleButton>
                    </Explainer>
                    <Box
                      className={banned ? undefined : ROW_REVEAL_CLASS}
                      sx={{ position: "absolute", top: 1, right: 1 }}
                    >
                      <Explainer tip={banVerb}>
                        <IconButton
                          aria-label={banVerb}
                          onClick={() => toggleBan(info)}
                          sx={{
                            p: CONTROLS.gearIcon.setBanPad,
                            color: banned ? "error.main" : "text.secondary",
                            "&:hover": { color: "error.main" },
                          }}
                        >
                          <MenuIcon of="excludeSet" sx={{ fontSize: CONTROLS.gearIcon.setBan }} />
                        </IconButton>
                      </Explainer>
                    </Box>
                    {/* The state line of a set with several counts is a press
                      of its own: the tile clears, this changes the count. */}
                    {req && multi && (
                      <Explainer tip={t("sets.changePieces")}>
                        <ButtonBase
                          aria-label={t("sets.changePieces")}
                          onClick={(e) => openCounts(e.currentTarget.parentElement as HTMLElement)}
                          sx={{
                            position: "absolute",
                            left: 2,
                            right: 2,
                            bottom: 1,
                            height: CONTROLS.gearIcon.setStateLine,
                            borderRadius: CONTROLS.badgeRadius,
                            "&:hover": { bgcolor: "action.hover" },
                          }}
                        />
                      </Explainer>
                    )}
                  </Box>
                );
              })}
            </Box>
          </Card>
        );
      })}

      {/* piece-count picker for sets with more than one meaningful state */}
      <PickMenu
        anchorEl={reqMenu?.anchor ?? null}
        open={reqMenu != null}
        onClose={() => setReqMenu(null)}
        width={CONTROLS.slots.setMenu}
        rowCount={reqMenu ? requireSteps(reqMenu.info).length + 1 : 0}
        neverFilter
      >
        {reqMenu && [
          <ValueMenuRow
            key="off"
            dense
            selected={!requiredOf(reqMenu.info.setKindId)}
            onClick={() => {
              setRequire(reqMenu.info, null);
              setReqMenu(null);
            }}
            label={t("sets.notRequired")}
          />,
          ...requireSteps(reqMenu.info).map((n) => (
            <ValueMenuRow
              key={n}
              dense
              selected={requiredOf(reqMenu.info.setKindId)?.pieces === n}
              onClick={() => {
                setRequire(reqMenu.info, n);
                setReqMenu(null);
              }}
              label={t("sets.piecesCount", { count: n })}
              detail={<BonusLine info={reqMenu.info} pieces={n} />}
            />
          )),
        ]}
      </PickMenu>
    </Stack>
  );
}

/** Complete sets as icons, each with its count of whole sets. */
function SetsIcons({ sets }: { sets: [number, number][] }) {
  const t = useT();
  return sets.map(([s, n]) => (
    <IconLabel key={s} label={setName(s, t)} detail={setAmount(s, n, t)}>
      <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
        <SetIcon setKindId={s} />
        {n > 1 && <Typography variant="hint">×{n}</Typography>}
      </Stack>
    </IconLabel>
  ));
}

/** What the champion has on right now, as one inline line — the reference
 *  every rule on this tab is a change from. Icon-only, named on hover, like
 *  every other set surface. */
function WornSetsLine({ sets }: { sets: [number, number][] }) {
  const t = useT();
  return (
    // What she wears is the tab's first content (`data-content-row`).
    <Stack
      data-content-row=""
      direction="row"
      spacing={CONTROLS.gap.wrap}
      sx={{ alignItems: "center", flexWrap: "wrap" }}
    >
      <Typography variant="caps">{t("sets.wearsNow")}</Typography>
      {sets.length === 0 ? (
        <Typography variant="hint">{t("sets.noCompleteSet")}</Typography>
      ) : (
        // Framed like a "Met in arena" combination, so the two lines read
        // as one kind of thing.
        <ChipFrame>
          <SetsIcons sets={sets} />
        </ChipFrame>
      )}
    </Stack>
  );
}

/** How many set combinations, blessings, relics or masteries "Met in arena"
 *  lists. */
const MET_TOP = 4;

/** Never met: one empty list, so a memo over it holds across renders. */
const NONE_MET: readonly MetBuild[] = [];

/**
 * What the arena met her wearing, in a Scenario card's title row:
 * the blessings, relics or capstone masteries most worn, each a
 * framed chip with its weighted share and its name on hover. Never met, or
 * none of them worn: nothing at all.
 */
function MetWornLine({ typeId, kind }: { typeId?: number; kind: keyof typeof WORN_IDS }) {
  const t = useT();
  const faces = useChampFaces();
  const builds = typeId != null ? faces?.metBuilds(typeId) : undefined;
  const shares = useMemo(() => wornShares(builds ?? [], WORN_IDS[kind], MET_TOP), [builds, kind]);
  const shown = shares.flatMap((s) => {
    const look = wornLook(kind, s.id);
    return look ? [{ ...s, ...look }] : [];
  });
  if (!shown.length) return null;
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.wrap}
      sx={{ alignItems: "center", flexWrap: "wrap" }}
    >
      <Typography variant="caps">{t("arena.metInArena")}</Typography>
      {shown.map((s) => {
        const pct = Math.round(s.share * 100);
        return (
          <IconLabel key={s.id} label={s.name} detail={t("arena.metWornDetail", { pct })}>
            <ChipFrame>
              <Typography variant="label">{t("sets.metShare", { pct })}</Typography>
              {s.art}
            </ChipFrame>
          </IconLabel>
        );
      })}
    </Stack>
  );
}

/**
 * The set combinations the arena met her in, beside what she wears now:
 * the four most worn, each with its weighted share.
 * Its hover is those builds' spread; a click or right-click opens its menu,
 * which takes the sets into setup 1 or adds them as an alternative.
 */
function MetSetsLine({
  builds,
  name,
  onUse,
  onAdd,
}: {
  builds: readonly MetBuild[];
  name: string;
  onUse: (c: SetCombo) => void;
  onAdd: (c: SetCombo) => void;
}) {
  const t = useT();
  const combos = useMemo(() => setCombos(builds, MET_TOP), [builds]);
  const [open, setOpen] = useState<{ at: MenuAt; combo: SetCombo } | null>(null);
  const close = () => setOpen(null);
  // Never met (or no build that kept its sets): no line at all.
  if (!combos.length) return null;
  const whole = (c: SetCombo): [number, number][] =>
    c.sets.map(({ set, pieces }) => [set, pieces / piecesPerSet(set)]);
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.wrap}
      sx={{ alignItems: "center", flexWrap: "wrap", pl: CONTROLS.gap.section }}
    >
      <Typography variant="caps">{t("arena.metInArena")}</Typography>
      {combos.map((c) => {
        const pct = Math.round(c.share * 100);
        const openAt = (at: MenuAt) => setOpen({ at, combo: c });
        return (
          <HoverCard
            key={c.key}
            content={spreadHover(c.builds, name)}
            info={t("sets.metComboInfo", { pct })}
          >
            <ButtonBase
              aria-label={t("sets.metComboMenu")}
              aria-haspopup="menu"
              onClick={(e) => openAt(menuUnder(e.currentTarget))}
              {...rowMenuProps(t("sets.metComboMenu"), openAt)}
            >
              {/* Each combination its own frame, its share first: bare, the
                    icons and shares ran together into one unreadable line. */}
              <ChipFrame>
                <Typography variant="label">{t("sets.metShare", { pct })}</Typography>
                <SetsIcons sets={whole(c)} />
              </ChipFrame>
            </ButtonBase>
          </HoverCard>
        );
      })}
      <RowMenu
        at={open?.at ?? null}
        onClose={close}
        heading={t("sets.metComboMenu")}
        act={
          open
            ? [
                <MenuRow
                  key="use"
                  icon={<MenuIcon of="useInFirst" />}
                  label={t("sets.useInFirst", { alt: t("setups.label", { n: 1 }) })}
                  detail={t("sets.useInFirstDetail", { alt: t("setups.label", { n: 1 }) })}
                  onClick={() => {
                    onUse(open.combo);
                    close();
                  }}
                />,
                <MenuRow
                  key="add"
                  icon={<MenuIcon of="addAlternative" />}
                  label={t("sets.addAlternative")}
                  detail={t("sets.addAsAlternativeDetail")}
                  onClick={() => {
                    onAdd(open.combo);
                    close();
                  }}
                />,
              ]
            : undefined
        }
      />
    </Stack>
  );
}

/**
 * The Sets tab: one setup, or several (F5b). Setup 1 is
 * the settings' own `requiredSets`/`excludedSets`, so a config that never adds
 * an alternative is byte-identical to what this tab always stored.
 *
 * "Add alternative" is enabled only once the LAST setup says something: an
 * empty setup would search exactly what its predecessor already searched, and
 * a run per empty setup is a run wasted.
 */
export function SetsTab({
  settings,
  onChange,
  panelBar,
  wornSets,
  metTypeId,
  metName,
  groups = SET_GROUP_ORDER,
}: SettingsProps & {
  /** What the champion has on right now, as completed sets — the reference
   *  point for every rule below it. Empty when she
   *  wears no complete set or no champion is picked. */
  wornSets?: [number, number][];
  /** Her type and name, for the set combinations the arena met her in;
   *  absent with no champion picked. */
  metTypeId?: number;
  metName?: string;
  /** The kinds of set drawn: all of them, unless the page manual shows a
   *  part of the wall. */
  groups?: typeof SET_GROUP_ORDER;
}) {
  const t = useT();
  const faces = useChampFaces();
  const metBuilds = metTypeId != null ? (faces?.metBuilds(metTypeId) ?? NONE_MET) : null;
  const enabledSlots = SLOT_IDS.filter(
    (s) => (settings.slots[String(s)]?.mode ?? "search") === "search",
  ).length;
  const setups = setSetups(settings);
  // The search belongs to the TAB, not to a setup: every setup shows the same
  // wall of sets, and hunting for one set per block would be the same typing
  // done twice. It is a VIEW, so it is local state — a config records what the
  // search is for, never what you typed to find it.
  const [setQuery, setSetQuery] = useState("");
  // Folded for the ACTIVE language, and the tiles fold their labels the same
  // way: `toLowerCase()` maps Turkish I → ı.
  const fold = useFold();
  const query = fold(setQuery.trim());
  const matches =
    query === ""
      ? 0
      : SET_INFOS.filter((i) => i.name != null && setMatchesQuery(i, query, t, fold)).length;
  // Writing setup i: index 0 is the settings' own pair, the rest are
  // alternatives — one door, so the blocks are all edited the same way.
  const writeSetup = (index: number) => (mut: (s: SetSetup) => void) => {
    const next = structuredClone(settings);
    if (index === 0) {
      const head: SetSetup = {
        requiredSets: next.requiredSets,
        excludedSets: next.excludedSets,
      };
      mut(head);
      next.requiredSets = head.requiredSets;
      next.excludedSets = head.excludedSets;
    } else {
      mut(next.setAlternatives[index - 1]);
    }
    onChange(next);
  };
  const addAlternative = () =>
    onChange({
      ...settings,
      setAlternatives: [...settings.setAlternatives, { requiredSets: [], excludedSets: [] }],
    });
  // Any setup can go while another stays: removing
  // the FIRST promotes the next one into the settings' own pair.
  const removeAlternative = (index: number) => {
    if (index > 0) {
      onChange({
        ...settings,
        setAlternatives: settings.setAlternatives.filter((_, i) => i !== index - 1),
      });
      return;
    }
    const [next, ...rest] = settings.setAlternatives;
    if (next == null) return; // the last setup stays
    onChange({
      ...settings,
      requiredSets: next.requiredSets,
      excludedSets: next.excludedSets,
      setAlternatives: rest,
    });
  };
  // ALWAYS enabled: adding a block is how you start
  // authoring one, so refusing it until the previous is filled in gets the
  // order backwards. Redundant setups are dropped at RUN time instead
  // (`runnableSetups`), where duplicates can be judged on what they actually
  // say rather than on whether the user has finished typing.

  return (
    <Stack spacing={CONTROLS.gap.section}>
      <TabBar panelBar={panelBar} />
      {/* What she has on NOW — every rule below is a
          change from this, so it belongs above them rather than a tab away.
          Icon-only, named on hover, like every other set surface. */}
      {setups.map((setup, i) => (
        <Fragment key={i}>
          {i > 0 && <Divider />}
          {/* A setup names itself ONLY once there is more than one — a lone
              setup is just "the sets", and a heading over it would name a
              concept the user never opted into. */}
          {setups.length > 1 && (
            <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
              <SectionTitle>{setupLabel(i, t)}</SectionTitle>
              <Box sx={{ flex: 1 }} />
              {/* Every setup, the first too — this row only shows while there
                  is more than one, so the last one can never go. */}
              <Button color="error" startIcon={<BinIcon />} onClick={() => removeAlternative(i)}>
                {t("sets.remove")}
              </Button>
            </Stack>
          )}
          <SetSetupBlock
            setup={setup}
            onSetup={writeSetup(i)}
            enabledSlots={enabledSlots}
            query={query}
            groups={groups}
            // "Wears now" shares the first block's button row, left-aligned
            // — it is one short line of reference, not
            // a section, so a row of its own cost more space than it earned.
            // Search sits LEFT of "Wears now", on the same line:
            // both are about reading the wall below rather than
            // changing it, and the search had a whole row to itself for one
            // field. It DIMS the misses instead of dropping them,
            // so the tiles keep their places and the set you
            // were reaching for is where you last saw it.
            headerStart={
              i === 0 ? (
                <Stack
                  direction="row"
                  spacing={CONTROLS.gap.wrap}
                  sx={{ alignItems: "center", flexWrap: "wrap", rowGap: CONTROLS.gap.wrap }}
                >
                  <SearchField
                    placeholder={t("sets.searchPlaceholder")}
                    value={setQuery}
                    onChange={setSetQuery}
                    sx={{ width: CONTROLS.slots.optimizerPreset }}
                    fullWidth={false}
                  />
                  {query !== "" && (
                    <Typography variant="hint">
                      {matches === 0 ? t("sets.noMatch") : t("sets.matches", { count: matches })}
                    </Typography>
                  )}
                  {/* A little more room after the search: what follows reads
                  the wall, it does not filter it. */}
                  <Box sx={{ pl: CONTROLS.gap.section }} />
                  {wornSets != null && <WornSetsLine sets={wornSets} />}
                  {metBuilds != null && (
                    <MetSetsLine
                      builds={metBuilds}
                      name={metName ?? ""}
                      // Setup 1 takes the sets as its required ones; a set
                      // it excluded stops being excluded.
                      onUse={(c) =>
                        onChange({
                          ...settings,
                          requiredSets: c.sets.map((s) => ({ ...s })),
                          excludedSets: settings.excludedSets.filter(
                            (x) => !c.sets.some((s) => s.set === x),
                          ),
                        })
                      }
                      onAdd={(c) =>
                        onChange({
                          ...settings,
                          setAlternatives: [
                            ...settings.setAlternatives,
                            { requiredSets: c.sets.map((s) => ({ ...s })), excludedSets: [] },
                          ],
                        })
                      }
                    />
                  )}
                </Stack>
              ) : undefined
            }
          />
        </Fragment>
      ))}
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <Button startIcon={<AddRounded />} onClick={addAlternative}>
          {t("sets.addAlternative")}
        </Button>
        <Typography variant="hint">{setupsSummary(settings, t)}</Typography>
      </Stack>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Slots tab
// ---------------------------------------------------------------------------

/**
 * The GEAR POOL card — which pieces a run may take. "Gear pool", not "Item
 * pool" — vocabulary rule (proposal §5): gear = the collective, piece = one
 * unit; "item" retired.
 *
 * ONE component, two hosts: the Slots tab shows a
 * champion's own copy, and Team setup shows the team's shared one — the
 * third shared card beside Aura & area and Enemy, taken by every member
 * whose pool link is on. The two Upgrades flags the stored struct also
 * carries are NOT this card's: they stay the member's own whatever she is
 * linked to (`sharedPoolOf`).
 */
export function GearPoolCard({
  settings,
  set: setRaw,
  data,
  championId,
  heroOf,
  onSaveTags,
  badge,
  readOnly,
  linked,
}: {
  settings: OptimizerSettings;
  set: (mut: (s: OptimizerSettings) => void) => void;
  data: AccountData | null;
  /** The champion whose pool this is — she can never exclude herself. Null
   *  for the team's shared copy. */
  championId: number | null;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  /** The team link — see `AuraAreaCard`'s. */
  badge?: ReactNode;
  /** True = linked, so read-only — see `AuraAreaCard`'s. */
  readOnly?: boolean;
  /** The card is the team's (a member's linked card): it collapses to a
   *  line saying so. A locked team's card is `readOnly` and stays open. */
  linked?: boolean;
}) {
  const t = useT();
  // The door's own guard, behind the disabled fieldset — see `AuraAreaCard`.
  const set = (mut: (s: OptimizerSettings) => void) => {
    if (readOnly) return;
    setRaw(mut);
  };
  // Unclaimed gear the account holds — the inbox switch appears only when
  // there is any, so an account with an empty inbox never sees the question.
  const inboxCount = useMemo(() => (data?.pieces ?? []).filter((p) => p.inbox).length, [data]);
  // Gear-pool exclusions pick from THE champion table (one roster surface
  // app-wide).
  const [excludeOpen, setExcludeOpen] = useState(false);
  // The protect-a-tag catalogue.
  const [tagsAnchor, setTagsAnchor] = useState<HTMLElement | null>(null);
  // (The protect-a-team and gear-by-tag catalogues anchor themselves —
  // `PoolPickRow` owns that state, one row at a time.)
  // Only VISIBLE tags that mark a champion matter here; unused tags
  // protect nothing, and a hidden one is off every surface until it comes
  // back.
  const usedTags = useMemo(() => (data ? usedTagsOf(data.tags, "champions") : []), [data]);
  const tagMemberCount = (g: number) => (data ? tagCount(data.tags, "champions", g) : 0);
  // Gear-side tags for the "gear by tag" rows — a tag that marks no
  // piece narrows nothing, so only used ones are offered.
  const usedGearTags = useMemo(() => (data ? usedTagsOf(data.tags, "gear") : []), [data]);
  /** …as the two gear-tag rows offer them: id, name, colour and how many
   *  pieces the tag actually marks. `tagPickOptions` is THE builder —
   *  Settings' two vetoes offer the same list, and a second construction
   *  here would let the two screens disagree about a tag's count. */
  const gearTagOptions = useMemo(() => (data ? tagPickOptions(data.tags, "gear") : []), [data]);
  // The roster by hero id — the excluded champions' chips and the teams'
  // face strips both read it, one map rather than a find per member.
  const champById = useMemo(
    () => new Map(data ? rosterRows(data.champions, heroOf).map((c) => [c.id, c]) : []),
    [data, heroOf],
  );
  /** The teams the protect row offers, with how many pieces each snapshot
   *  holds — what protecting one actually takes out of the pool. */
  const teamFaces = useTeamFaces();
  const teamOptions = useMemo(() => {
    if (!data) return [];
    // Grouped and ordered the way every team list is (`teamMenuRows`), with
    // each row carrying its heading — rows that share one sit under a
    // subheader, so a group made on the Teams page heads these chips too.
    // This used to read raw `teams.order`.
    let head: string | undefined;
    return teamMenuRows(data.teams).flatMap((row) => {
      if (row.kind === "head") {
        head = teamGroupLabel(data.teams, row.groupId, t);
        return [];
      }
      const team = data.teams.teams[row.id];
      if (!team) return [];
      const pieces = teamSavedPieces(team);
      return [
        {
          key: row.id,
          label: team.name,
          color: team.color,
          count: pieces.size,
          group: head,
          // Its champions ARE the team here too, exactly as in the team
          // picker's rows — the same `FaceStrip`, so one team reads the same
          // way wherever it is offered.
          faces: <FaceStrip {...teamFaces(team, (id) => champById.get(id) ?? null)} />,
        },
      ];
    });
  }, [data, champById, teamFaces, t]);
  return (
    <>
      <Card
        title={t("pool.title")}
        badge={badge}
        readOnly={readOnly}
        folded={linked ? t("optimizer.usesTeams") : undefined}
        tip={
          <>
            <TipContent
              lead={t("pool.lead")}
              points={[t("pool.note"), t("pool.pointUnequipped"), t("pool.pointCannotWear")]}
            />
            <TipList
              label={t("pool.queueLabel")}
              items={[
                t("pool.queueOrder"),
                t("pool.queueReserving"),
                t("pool.queueBelow"),
                t("pool.queueAside"),
                t("pool.queueFree"),
                t("pool.queueTeam"),
                t("pool.queueHeld"),
                t("pool.queueRerun"),
                t("pool.queueWorn"),
              ]}
            />
          </>
        }
      >
        <Stack spacing={CONTROLS.gap.toolbar}>
          <FieldRow
            label={t("pool.othersGear")}
            tip={
              <TipContent
                lead={t("pool.othersGearLead")}
                points={[t("pool.othersGearPointEquip"), t("pool.othersGearPointNarrow")]}
              />
            }
          >
            <Switch
              checked={settings.pool.othersGear}
              onChange={(e) => set((s) => (s.pool.othersGear = e.target.checked))}
            />
          </FieldRow>
          {/* Named, like every other pick on this card
              — a count told the user how many, never who. */}
          {settings.pool.othersGear && data && (
            <PickRow
              label={t("pool.excludedChampions")}
              empty={t("pool.excludedChampionsEmpty")}
              onAdd={() => setExcludeOpen(true)}
              onClear={() => set((s) => (s.pool.excludedChampions = []))}
              chips={settings.pool.excludedChampions.map((id) => {
                const champ = champById.get(id);
                const name = champ ? rosterShortName(champ) : t("champion.gone");
                return (
                  <PickChip
                    key={id}
                    label={name}
                    icon={
                      champ && (
                        <ChampFace
                          champ={champ}
                          name={champ.name ?? ""}
                          source={{ k: "copy", heroId: champ.id }}
                        >
                          <ChampAvatar champ={champ} size={CONTROLS.statusIcon.chip} />
                        </ChampFace>
                      )
                    }
                    removeLabel={name}
                    onRemove={() =>
                      set((s) => {
                        const at = s.pool.excludedChampions.indexOf(id);
                        if (at >= 0) s.pool.excludedChampions.splice(at, 1);
                      })
                    }
                  />
                );
              })}
            />
          )}
          {/* Depends on the switch above it: with
            other champions' gear off, the search only ever uses this
            champion's own pieces, so nothing can be taken from a tag
            and the row can do nothing. It used to render live regardless
            and store a choice that had no effect.
            The dependency is carried by the DISABLED state and the tip,
            both of which arrive the moment anyone tries the row — the
            indent that used to ride along said it a third time and cost
            the row its alignment with every sibling,
            so it is gone.
            Still hidden entirely until a tag marks at least one
            champion. The old "all off / all on" button is gone — off
            meaning "nothing protected" and "every tag switched off"
            are opposites, and the label never said which. */}
          {usedTags.length > 0 && (
            <PickRow
              label={t("pool.protectTags")}
              tip={<TipContent lead={t("pool.protectTagsLead")} />}
              disabled={!settings.pool.othersGear}
              disabledReason={t("pool.protectTagsDisabled", { othersGear: t("pool.othersGear") })}
              empty={t("pool.protectTagsEmpty")}
              onAdd={setTagsAnchor}
              onClear={() => set((s) => (s.pool.excludedTags = []))}
              chips={usedTags
                .filter((s) => settings.pool.excludedTags.includes(s.id))
                .map((st) => (
                  <PickChip
                    key={st.id}
                    label={st.label}
                    value={tagMemberCount(st.id) > 0 ? tagMemberCount(st.id) : undefined}
                    icon={<ColorDot color={st.color} />}
                    removeLabel={st.label}
                    onRemove={() =>
                      set((s) => {
                        const at = s.pool.excludedTags.indexOf(st.id);
                        if (at >= 0) s.pool.excludedTags.splice(at, 1);
                      })
                    }
                  />
                ))}
            >
              {/* The shared catalog (components.tsx), not a copy of it: this
                  was 60 lines that re-implemented `PickCatalog` down to its
                  comment, so a fix to the one never reached the other. */}
              <PickCatalog
                title={t("pool.protect")}
                anchor={tagsAnchor}
                onClose={() => setTagsAnchor(null)}
                options={usedTags.map((st) => ({
                  key: st.id,
                  label: st.label,
                  color: st.color,
                  count: tagMemberCount(st.id) > 0 ? tagMemberCount(st.id) : undefined,
                }))}
                isPicked={(id) => settings.pool.excludedTags.includes(id)}
                onAll={() => set((s) => (s.pool.excludedTags = usedTags.map((st) => st.id)))}
                onNone={() => set((s) => (s.pool.excludedTags = []))}
                onToggle={(id) =>
                  set((s) => {
                    const at = s.pool.excludedTags.indexOf(id);
                    if (at >= 0) s.pool.excludedTags.splice(at, 1);
                    else s.pool.excludedTags.push(id);
                  })
                }
              />
            </PickRow>
          )}
          {/* Protect whole TEAMS: a team's saved snapshot
            stays intact — worn or resting in the vault, which is why
            this is not just more excluded champions, and why it does NOT
            depend on the others'-gear switch (a vault piece is in the
            pool either way). Hidden until a team exists. */}
          {teamOptions.length > 0 && (
            <PoolPickRow
              label={t("pool.protectTeams")}
              tip={<TipContent lead={t("pool.protectTeamsLead")} />}
              empty={t("pool.protectTeamsEmpty")}
              catalogTitle={t("pool.protect")}
              options={teamOptions}
              set={set}
              pick={(s) => s.pool.excludedTeams}
              picked={settings.pool.excludedTeams}
            />
          )}
          {/* Gear BY TAG — pool membership by the piece's
            own marks, in both directions. Lives here, not on Sets: Sets
            says which bonus to build, the pool says which pieces may be
            used at all. Hidden until a tag marks at least one piece
            (the Gear screen's right-click menu is where that happens). */}
          {usedGearTags.length > 0 && (
            <PoolPickRow
              label={t("pool.onlyTaggedGear")}
              empty={t("pool.onlyTaggedEmpty")}
              catalogTitle={t("pool.useOnly")}
              options={gearTagOptions}
              set={set}
              pick={(s) => s.pool.onlyGearTags}
              picked={settings.pool.onlyGearTags}
            />
          )}
          {usedGearTags.length > 0 && (
            <PoolPickRow
              label={t("pool.neverTaggedGear")}
              empty={t("pool.neverTaggedEmpty")}
              catalogTitle={t("pool.neverUse")}
              options={gearTagOptions}
              set={set}
              pick={(s) => s.pool.neverGearTags}
              picked={settings.pool.neverGearTags}
            />
          )}
          {/* Unclaimed inbox gear. The row appears only when the account
            HAS some — a switch for an empty set is a question nobody
            asked. Off by default: a build you
            cannot equip is not an answer. */}
          {inboxCount > 0 && (
            <FieldRow
              label={t("pool.inboxGear")}
              tip={
                <TipContent
                  lead={t("pool.inboxLead", { count: inboxCount })}
                  points={[t("pool.inboxPointOn")]}
                />
              }
            >
              <Switch
                checked={settings.pool.inboxGear}
                onChange={(e) => set((s) => (s.pool.inboxGear = e.target.checked))}
              />
            </FieldRow>
          )}
        </Stack>
      </Card>

      {/* THE champion table as the exclusion picker (SSOT roster surface);
        it opens carrying the current exclusions as its selection. */}
      {excludeOpen && data && (
        <ChampSelectDialog
          data={data}
          heroOf={heroOf}
          selectedId={championId}
          initialSelection={settings.pool.excludedChampions}
          applyLabel={t("pool.excludeSelected")}
          onApply={(ids) => {
            set((s) => (s.pool.excludedChampions = ids.filter((id) => id !== championId)));
            setExcludeOpen(false);
          }}
          onClose={() => setExcludeOpen(false)}
          onSaveTags={onSaveTags}
        />
      )}
    </>
  );
}

/** A main-stat name in its stat color. */
function MainName({ mainKey }: { mainKey: string }) {
  return (
    <Box component="span" sx={{ color: STAT_COLORS[mainKeyAxis(mainKey)] }}>
      {mainKeyLabel(mainKey)}
    </Box>
  );
}

/** A short row of stat chips (middot-separated, wrapping) in their stat
 *  colors — the shared body of a facet value and its hover plate. */
function StatChips({ keys }: { keys: string[] }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        // NEVER wraps: a wrapping chip row grows the
        // tile that holds it, which is the exact reflow the board exists to
        // remove — "C.RATE · C.DMG" in a masonry column took two lines and
        // pushed every tile 20px taller. The facet's own `noWrap` clips the
        // text; the count and the hover plate are the escape hatches.
        flexWrap: "nowrap",
        justifyContent: "center",
        alignItems: "baseline",
        columnGap: CONTROLS.gap.wrap,
        minWidth: 0,
      }}
    >
      {keys.map((key, i) => (
        <Fragment key={key}>
          {i > 0 && (
            <Box component="span" sx={{ color: "text.disabled" }}>
              ·
            </Box>
          )}
          <MainName mainKey={key} />
        </Fragment>
      ))}
    </Box>
  );
}

/** How many stat chips a facet spells before the value becomes a count.
 *  Two fits the tile at its narrowest; a third ellipsed more often than it
 *  read. The hover plate carries the full list either way. */
const NAMED_STATS = 2;

/** ONE slot-facet VALUE idiom (main stats and
 *  ascension must read the same, and their DEFAULT states be short): a muted
 *  default word (`defaultLabel`, e.g. "any" / "current"), "all", a short chip
 *  list, or a compact count — the ladder the body spells out — with the full
 *  list on the hover plate whenever a name is missing. `defaultAccent` tints
 *  the default word. The facet's NAME sits above it, in `FacetLine`; the
 *  value is clipped to one line, so a tile never grows with a pick. */
function SlotFacet({
  keys,
  total,
  defaultLabel,
  defaultAccent,
  picked,
  disabled,
  onClick,
}: {
  /** The picked stat-variant keys (empty = the default). */
  keys: string[];
  /** How many options exist for this facet — drives the "all"/"N of M" copy. */
  total: number;
  defaultLabel: string;
  /** Theme color path for the default word + prefix when picks exist. */
  defaultAccent?: string;
  /** True when the row carries user picks (drives the accent). */
  picked: boolean;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const t = useT();
  // ONE ruleset for BOTH facets. It used to depend on
  // how many were picked: everything picked collapsed to "all", anything else
  // spelled chips that simply ellipsed when they outgrew the cell — so the
  // mains read as names and the ascension as a count, for no reason the user
  // could see. Now the same ladder decides both:
  //   nothing picked  → the default word ("any" / "current")
  //   all picked      → "all"
  //   up to two       → their names
  //   more            → "{n} of {total}"
  // and the full list is on the hover plate whenever a name is missing.
  const all = total > 1 && keys.length === total;
  const listed = keys.length > 0 && keys.length <= NAMED_STATS;
  const word = keys.length === 0 ? defaultLabel : all ? t("slots.facetAllMid") : null;
  const count = t("slots.facetCount", { n: keys.length, total });
  const { measure: measureValue, cut: valueCut } = useCutText();
  const body =
    word != null ? (
      // The default word carries the facet's own accent (the ascension row
      // tints "current" in the ascension color, so current and picked states
      // read as the same dimension); mains have no accent and stay muted.
      <Box
        component="span"
        sx={{ color: keys.length === 0 ? (defaultAccent ?? "text.secondary") : "primary.main" }}
      >
        {word}
      </Box>
    ) : listed ? (
      <StatChips keys={keys} />
    ) : (
      <Box component="span" sx={{ color: defaultAccent ?? "primary.main" }}>
        {count}
      </Box>
    );
  // Whenever the value does not spell every pick, the hover carries the full
  // list — the same promise for "all" and for a count.
  const shown = word != null || !listed ? (keys.length > 0 ? keys : null) : null;
  // ONE plate: the list as before while the value
  // fits; once it is cut, the value's own words first and the list under
  // them — and a cut pair of names is unrolled as the names themselves.
  const plate = !valueCut ? (
    shown != null ? (
      <StatChips keys={shown} />
    ) : null
  ) : (
    <Stack spacing={CONTROLS.gap.wrap}>
      {!listed && <Typography variant="label">{word ?? count}</Typography>}
      {(shown ?? (listed ? keys : null)) != null && <StatChips keys={shown ?? keys} />}
    </Stack>
  );
  // Clipped to one line: the cell never grows the row, whatever the
  // selection size (the count is the escape hatch,
  // and the hover plate carries the full list).
  const withHover = (
    <HoverCard content={plate}>
      <Typography
        ref={measureValue}
        component="span"
        variant="label"
        noWrap
        sx={{ fontWeight: picked ? 600 : 400 }}
      >
        {body}
      </Typography>
    </HoverCard>
  );
  // A facet with nothing to choose (a fixed-main slot, an excluded slot) is
  // plain text — a disabled button would claim it could be changed.
  if (disabled || !onClick) return <Box sx={{ opacity: disabled ? 0.6 : 1 }}>{withHover}</Box>;
  // Otherwise a real control: a bordered button whose LABEL is its state,
  // the same idiom as Gear pool's "N champions excluded" below it.
  // It opens a list, so it wears the ▾.
  return (
    <Button
      endIcon={<ArrowDropDownRounded />}
      onClick={onClick}
      sx={{
        // The tile's own width (the 3×3 board fixes it): a pick never resizes
        // the button, and no display scale pushes it past the tile.
        width: "100%",
        maxWidth: CONTROLS.slots.slotFacet,
        // The value CENTRED on the whole box, the ▾ pinned at its end and
        // left out of the centring. Its lane is
        // reserved on both sides, so the value never runs under it.
        position: "relative",
        px: `${CONTROLS.slots.chevronLane}px`,
        // Only the ▾'s side keeps its lane, so a pair of names
        // ("HP% · DEF%") fits a narrow tile.
        pl: CONTROLS.gap.wrap,
        "& .MuiButton-endIcon": {
          position: "absolute",
          right: `${CONTROLS.slots.chevronLane / 4}px`,
          m: 0,
        },
        "& > *:first-of-type": {
          minWidth: 0,
          overflow: "hidden",
          flex: 1,
          display: "flex",
          justifyContent: "center",
        },
      }}
    >
      {withHover}
    </Button>
  );
}

/** The three search modes, as icons. Each is the
 *  app's existing glyph for that meaning: a magnifier for "search the pool",
 *  the pin that already marks a kept thing, and the block that already marks
 *  "none" on the enemy row. Every one carries its name on hover — an
 *  icon-only control that cannot be read is a puzzle, not a shortcut. */

const SLOT_MODE = {
  search: { verb: "searchSlot", label: "slots.modeSearch" },
  current: { verb: "keepWorn", label: "slots.modeKeepWorn" },
  empty: { verb: "emptySlot", label: "slots.modeEmpty" },
} as const;
const SLOT_MODES = ["search", "current", "empty"] as const;

/**
 * ONE slot, as a TILE on the 3×3 board (the sheet's
 * rows changed height whenever a pick changed).
 *
 * The board is why that cannot happen here: a tile owns its own width, so a
 * long stat list shortens INSIDE it and no other slot moves. Every tile is
 * the same object — name and mode row on top, then the two facets on a fixed
 * label column — so the reader learns one shape and reads it nine times.
 *
 * A LOCKED slot keeps its place and says what would unlock it, rather than
 * leaving a hole in the grid.
 */
function SlotTile({
  slot,
  cfg,
  locked,
  onMode,
  onMains,
  onAscend,
}: {
  slot: number;
  cfg: SlotConfig | undefined;
  /** What would unlock this slot, or null when it is usable. */
  locked: string | null;
  onMode: (mode: SlotMode) => void;
  onMains: (anchor: HTMLElement) => void;
  onAscend: (anchor: HTMLElement) => void;
}) {
  const t = useT();
  const name = slotName(slot);
  const mode = cfg?.mode ?? "search";
  const mains = slotMainOptions(slot);
  const ascends = ascendOptions(slot);
  return (
    <Stack
      sx={{
        position: "relative",
        overflow: "hidden",
        border: CONTROLS.hairline,
        borderColor: "divider",
        borderRadius: CONTROLS.badgeRadius,
        p: CONTROLS.gap.toolbar,
        gap: CONTROLS.gap.toolbar,
        minWidth: 0,
        alignItems: "center",
        ...LEFT_IN_ONE_COLUMN,
        // A tile the run will not search is dimmed as a whole — the shape of
        // the search then reads off the board at a glance, which is the point
        // of a board over a column of near-identical toggles.
        opacity: locked != null || mode === "empty" ? 0.55 : 1,
        ...ROW_IN_ONE_COLUMN,
      }}
    >
      {/* The slot's own art as a WATERMARK: the tile
          says which slot it is before any label is read, and the board then
          reads as the gear screen it mirrors.

          Bottom-RIGHT and bleeding off the corner, not centred: centred it
          sat directly under the values and made the middle of every tile
          busy — the opposite of the calm the board is for. Inert, and faint
          enough that it never competes with a value. */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          right: CONTROLS.slots.tileArtInset,
          // In the top corner, clear of the pickers' carets.
          bottom: "auto",
          top: CONTROLS.slots.tileArtInset,
          lineHeight: 0,
          color: "text.primary",
          opacity: CONTROLS.slots.tileArtOpacity,
          pointerEvents: "none",
        }}
      >
        <SlotIcon name={name} size={CONTROLS.slots.tileArt} />
      </Box>
      {/* The tile's TITLE, in the app's heading role:
          a tile is a group of controls, and `heading` is what the app calls
          the name over one. In the plain `label` role it was the same size
          and weight as the facet values under it, so the tile read as four
          equal lines with no way in. Centred over the mode row, like a
          card's own title; the icon rides the watermark behind, so the
          heading is the word alone. */}
      <TruncatedText
        variant="heading"
        component="h3"
        sx={{ maxWidth: "100%", zIndex: 1, ...LEFT_IN_ONE_COLUMN }}
        text={name}
      />
      {locked != null ? (
        <Typography variant="hint" sx={{ textAlign: "center", zIndex: 1 }}>
          {locked}
        </Typography>
      ) : (
        <>
          {/* Above the tile's art (the flex item's own layer). */}
          <Box sx={{ zIndex: 1 }}>
            <ValueRow
              bare
              label={name}
              value={mode}
              onChange={onMode}
              options={SLOT_MODES.map((m) => ({
                value: m,
                label: t(SLOT_MODE[m].label),
                icon: <MenuIcon of={SLOT_MODE[m].verb} sx={{ fontSize: CONTROLS.actionGlyph }} />,
              }))}
            />
          </Box>
          <FacetLine
            label={t("slots.facetMain")}
            value={
              <SlotFacet
                keys={mains.length <= 1 ? mains : (cfg?.mains ?? [])}
                total={mains.length}
                defaultLabel={t("slots.facetAnyMid")}
                picked={(cfg?.mains.length ?? 0) > 0}
                disabled={mode !== "search" || mains.length <= 1}
                onClick={(e) => onMains(e.currentTarget)}
              />
            }
          />
          <FacetLine
            label={t("slots.facetAscend")}
            value={
              ascends.length > 0 ? (
                <SlotFacet
                  keys={cfg?.ascend ?? []}
                  total={ascends.length}
                  defaultLabel={t(cfg?.ascendNone ? "slots.facetNoneMid" : "slots.facetCurrentMid")}
                  defaultAccent={STAR_COLORS.ascension}
                  picked={(cfg?.ascend.length ?? 0) > 0 || cfg?.ascendNone === true}
                  disabled={mode === "empty"}
                  onClick={(e) => onAscend(e.currentTarget)}
                />
              ) : (
                <Typography variant="muted">{NO_VALUE}</Typography>
              )
            }
          />
        </>
      )}
    </Stack>
  );
}

/** The slot board in ONE column (`SlotsCard`'s
 *  container query). A tile across the card reads from its left edge, as a
 *  card's rows do — centred, its lines floated mid-card. */
const SLOT_ONE_COLUMN = `@container (max-width: ${3 * CONTROLS.slots.slotTile + 2 * CONTROLS.layout.boardGap}px)`;
const LEFT_IN_ONE_COLUMN = {
  [SLOT_ONE_COLUMN]: {
    alignItems: "flex-start",
    justifyContent: "flex-start",
    textAlign: "left",
  },
};
/** …and there a tile is a short ROW — its name and mode, then its facets
 *  each with its value beside it — not a tall stack across the whole card. */
const ROW_IN_ONE_COLUMN = {
  [SLOT_ONE_COLUMN]: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: CONTROLS.pad.roomy,
  },
};
const FACET_IN_ONE_COLUMN = {
  [SLOT_ONE_COLUMN]: {
    flexDirection: "row",
    alignItems: "center",
    gap: CONTROLS.gap.toolbar,
    width: "auto",
    flex: "1 1 auto",
    "& > .MuiBox-root": { width: "auto" },
  },
};

/** A tile's facet: its name over its value, both centred.
 *
 *  It was a row — a fixed 44px key column beside the value — which squeezed
 *  both halves in a masonry column: the key had barely room for "ASCEND" and
 *  the value had the rest. Stacked, each gets the tile's full width, and the
 *  two facets still line up across all nine tiles because every tile stacks
 *  the same way. */
function FacetLine({ label, value }: { label: string; value: ReactNode }) {
  return (
    // The tile's FULL width, and the value's box too: a centred flex child
    // shrinks to its content, so the facet button's own full width meant
    // "as wide as its label" and every pick resized it — moving the
    // popover anchored under it.
    <Stack
      sx={{
        alignItems: "center",
        width: "100%",
        minWidth: 0,
        zIndex: 1,
        ...LEFT_IN_ONE_COLUMN,
        ...FACET_IN_ONE_COLUMN,
      }}
    >
      {/* `hint`, and NOT uppercased. Two corrections
          in one line:

          `muted` is the theme's "deliberately inactive" grey (the ladder is
          content / supporting / faded), so a live control's name painted in
          it read as switched off.

          And the caps were borrowed from nothing: the app's one uppercase
          role is `caps`, a section label above a GROUP of controls, which a
          two-word facet inside a small tile is not. Sentence case is what
          every other field label in the app uses. */}
      <Typography variant="hint">{label}</Typography>
      <Box
        sx={{
          width: "100%",
          minWidth: 0,
          overflow: "hidden",
          display: "flex",
          justifyContent: "center",
          ...LEFT_IN_ONE_COLUMN,
        }}
      >
        {value}
      </Box>
    </Stack>
  );
}

/** Stat order (`STAT_ORDER`), flat before %, so the main-stat editor always
 *  reads the same. */
export function orderedMainOptions(slot: number): string[] {
  return [...slotMainOptions(slot)].sort((a, b) => {
    const axis = byStatOrder(mainKeyAxis(a), mainKeyAxis(b));
    if (axis !== 0) return axis;
    return (a.endsWith(":pct") ? 1 : 0) - (b.endsWith(":pct") ? 1 : 0);
  });
}

/** ONE stat-variant picker flyout body (mains and
 *  ascension pickers must read the same): a title with All/None selectors
 *  over a 4-wide grid of stat toggles in their stat colors. Each option may
 *  carry a detail line (e.g. an ascension value ceiling) on its hover plate,
 *  and be disabled with a reason. Selection is a plain set of variant keys. */
export function StatPickerGrid({
  title,
  tip,
  options,
  selected,
  detailOf,
  disabledOf,
  onToggle,
  onAll,
  onNone,
  lead,
}: {
  title: string;
  tip?: React.ReactNode;
  options: string[];
  selected: (key: string) => boolean;
  detailOf?: (key: string) => string | undefined;
  disabledOf?: (key: string) => string | null;
  onToggle: (key: string) => void;
  onAll: () => void;
  onNone: () => void;
  /** A press of its own ABOVE the options (the ascension's "No ascension"):
   *  outside All / None and the all-of-them gesture. */
  lead?: ReactNode;
}) {
  const t = useT();
  const ctl = useControlMenus();
  return (
    <Stack spacing={1} sx={{ p: CONTROLS.gap.section }}>
      {ctl.menu}
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
        <SectionTitle>
          {title}
          {tip && <InfoTip tip={tip} />}
        </SectionTitle>
        <Box sx={{ flex: 1 }} />
        <Button variant="text" onClick={onAll}>
          {t("pick.all")}
        </Button>
        <Button variant="text" onClick={onNone}>
          {t("pick.none")}
        </Button>
      </Stack>
      {lead}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(4, max-content)",
          gap: CONTROLS.gap.wrap,
        }}
      >
        {options.map((key) => {
          const disabledReason = disabledOf?.(key) ?? null;
          const button = (
            <ToggleButton
              value={key}
              selected={selected(key)}
              disabled={disabledReason != null}
              // The app's "all of them" gesture: Ctrl/⌘-click gives every
              // option this one's new state — the All / None buttons above,
              // reached from any option; the
              // right-click menu offers both.
              onChange={(e) => {
                if (e.ctrlKey || e.metaKey) (selected(key) ? onNone : onAll)();
                else onToggle(key);
              }}
              {...ctl.bind(
                mainKeyLabel(key),
                allRows(t, (all) => (all ? (selected(key) ? onNone : onAll)() : onToggle(key))),
              )}
            >
              <MainName mainKey={key} />
            </ToggleButton>
          );
          // The all-of-them gesture is said on each option's hover (no standing label above the grid).
          const detail = disabledReason ?? detailOf?.(key);
          return (
            <IconLabel
              key={key}
              label={mainKeyLabel(key)}
              detail={
                <Stack>
                  {detail != null && <Typography variant="hint">{detail}</Typography>}
                  {disabledReason == null && (
                    <Typography variant="hint">{t("gesture.doAll")}</Typography>
                  )}
                </Stack>
              }
            >
              {disabledReason != null ? <span>{button}</span> : button}
            </IconLabel>
          );
        })}
      </Box>
    </Stack>
  );
}

/** A gear-pool row whose picks are a LIST OF IDS in `settings.pool` — the
 *  protected teams, the two gear-tag narrowings.
 *
 *  Thin on purpose: the row, its chips, the catalogue and the add / remove /
 *  clear bookkeeping are the shared `PickListRow`, which Settings' tag
 *  vetoes use too. All this adds is the bridge from that plain
 *  `value`/`onChange` to the in-place draft mutation the rest of this tab
 *  edits with — `pick` is the array on a DRAFT the caller's `set` hands over.
 */
function PoolPickRow<K extends string | number>({
  label,
  tip,
  empty,
  catalogTitle,
  options,
  set,
  pick,
  picked,
}: {
  label: string;
  tip?: ReactNode;
  empty: ReactNode;
  /** The catalogue popover's own heading ("Protect", "Use only", …). */
  catalogTitle: string;
  options: PickOption<K>[];
  set: (mut: (s: OptimizerSettings) => void) => void;
  /** The list this row edits, on a draft. */
  pick: (s: OptimizerSettings) => K[];
  /** …and the same list on the settings being rendered. */
  picked: K[];
}) {
  return (
    <PickListRow
      label={label}
      tip={tip}
      empty={empty}
      catalogTitle={catalogTitle}
      options={options}
      value={picked}
      // Back into the draft as an in-place splice, so this row writes the
      // way every other control in the tab does.
      onChange={(next) => set((s) => pick(s).splice(0, pick(s).length, ...next))}
    />
  );
}

/** The nine slots as the game's gear screen lays them out: what the run does
 *  with each, its allowed main stats and the ascension stats to try. */
export function SlotsCard({
  settings,
  set,
  championAscension,
  championRank,
  onMains,
  onAscend,
}: {
  settings: OptimizerSettings;
  set: (mut: (s: OptimizerSettings) => void) => void;
  championAscension: number;
  championRank: number;
  /** Open a slot's main-stat or ascension picker at `anchor`. */
  onMains: (anchor: HTMLElement, slot: number) => void;
  onAscend: (anchor: HTMLElement, slot: number) => void;
}) {
  const t = useT();
  return (
    <Card
      title={t("slots.title")}
      tip={<TipContent points={[t("slots.pointModes"), t("slots.pointAscend")]} />}
    >
      {/* The 3×3 BOARD. The sheet before it
                changed height whenever a pick changed: the mode toggle is one
                indivisible group, so once the stat chips claimed enough width
                it wrapped to a second line and took all nine rows with it
                (measured: 42px → 99px below a 642px card).

                A grid cannot do that. Each tile owns its width, a long stat
                list shortens inside it, and the row heights are uniform by
                construction rather than by luck. It is also the layout the
                app already uses for slots — the build map and the gear
                filter both lay them three across in this same order. */}
      {/* A card too narrow for three tiles
          lists the nine in the game's order, one under the other — never a
          board cut at the card's edge. */}
      <Box sx={{ containerType: "inline-size" }}>
        <Box
          sx={{
            [`@container (max-width: ${3 * CONTROLS.slots.slotTile + 2 * CONTROLS.layout.boardGap}px)`]:
              { gridTemplateColumns: "minmax(0, 1fr)" },
            display: "grid",
            // THREE columns, always: the board IS the game's gear layout
            // (Weapon Helmet Shield / Gauntlets Chestplate Boots / Ring
            // Amulet Banner), and a board of two or six is no longer that
            // shape — the reader loses the arrangement they know from the
            // gear screen. It fits a masonry column comfortably: ~155px a
            // tile against the `slotTile` floor, and below that the card
            // grid has already dropped to one column anyway.
            gridTemplateColumns: `repeat(3, minmax(${CONTROLS.slots.slotTile}px, 1fr))`,
            gap: CONTROLS.gap.toolbar,
            alignItems: "stretch",
          }}
        >
          {/* Game gear-screen order (Weapon Helmet Shield / Gauntlets
                  Chestplate Boots / Ring Amulet Banner) — the three rows the
                  board is named for. */}
          {SLOT_IDS_DISPLAY.map((slot) => {
            const cfg = settings.slots[String(slot)];
            // Accessories gate on star rank AND potion ascension: Ring
            // needs rank 4, Amulet rank 5 + ascension 5, Banner rank 6 +
            // ascension 6. Either shortfall locks the slot; name the one
            // that binds.
            const needsAscension = slotUnlockAscension(slot);
            const needsRank = slotUnlockRank(slot);
            const rankShort = needsRank > 0 && championRank < needsRank;
            const ascensionShort = needsAscension > 0 && championAscension < needsAscension;
            return (
              <SlotTile
                key={slot}
                slot={slot}
                cfg={cfg}
                locked={
                  rankShort && ascensionShort
                    ? t("slots.unlocksAtBoth", {
                        rank: needsRank,
                        ascension: needsAscension,
                      })
                    : rankShort
                      ? t("slots.unlocksAtRank", { rank: needsRank })
                      : ascensionShort
                        ? t("slots.unlocksAtAscension", { ascension: needsAscension })
                        : null
                }
                onMode={(m) => set((s) => (s.slots[String(slot)].mode = m))}
                onMains={(anchor) => onMains(anchor, slot)}
                onAscend={(anchor) => onAscend(anchor, slot)}
              />
            );
          })}
        </Box>
      </Box>
    </Card>
  );
}

/** Upgrade theorycraft — the pool scored as if the gear were
 *  upgraded (spec §5). "Assume level 16" and
 *  the old "max main-stat bonus" are ONE control: the
 *  level IS what maxes the main stat, and ascension never boosts it
 *  (verified across the whole account-DB sample). */
export function UpgradesCard({
  settings,
  set,
}: {
  settings: OptimizerSettings;
  set: (mut: (s: OptimizerSettings) => void) => void;
}) {
  const t = useT();
  return (
    <Card title={t("upgrades.title")}>
      <Gated id="optimizer.pool.transforms" block>
        <Stack spacing={CONTROLS.gap.toolbar}>
          <FieldRow label={t("upgrades.level16")} tip={t("upgrades.level16Tip")}>
            <Switch
              checked={settings.pool.level16}
              onChange={(e) => set((s) => (s.pool.level16 = e.target.checked))}
            />
          </FieldRow>
          <FieldRow label={t("upgrades.maxAscension")} tip={t("upgrades.maxAscensionTip")}>
            <Switch
              checked={settings.pool.maxAscension}
              onChange={(e) => set((s) => (s.pool.maxAscension = e.target.checked))}
            />
          </FieldRow>
        </Stack>
      </Gated>
    </Card>
  );
}

export function SlotsTab({
  settings,
  onChange,
  panelBar,
  championAscension = 0,
  championRank = 0,
  data,
  championId,
  heroOf,
  onSaveTags,
  poolLink,
  poolLinked,
}: SettingsProps & {
  championAscension?: number;
  championRank?: number;
  data: AccountData | null;
  championId: number | null;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  /** The Gear pool card's team link and whether it is on — see
   *  `ScenarioTab`'s `auraLink` / `auraLinked`. */
  poolLink?: ReactNode;
  poolLinked?: boolean;
}) {
  const t = useT();
  const set = (mut: (s: OptimizerSettings) => void) => {
    const next = structuredClone(settings);
    mut(next);
    onChange(next);
  };
  // Popover editor for one slot's allowed main stats.
  const [mainsEdit, setMainsEdit] = useState<{
    anchor: HTMLElement;
    slot: number;
    /** "None" was pressed: the draft shows nothing ticked; the store is
     *  untouched until a pick. */
    none?: boolean;
  } | null>(null);
  // Popover editor for one slot's ascension theorycraft pick.
  const [ascendEdit, setAscendEdit] = useState<{
    anchor: HTMLElement;
    slot: number;
  } | null>(null);

  const editedOptions = mainsEdit ? orderedMainOptions(mainsEdit.slot) : [];
  const editedCfg = mainsEdit ? settings.slots[String(mainsEdit.slot)] : null;

  // The ascension candidates a slot offers come from the reference table
  // (legality + max value per slot; no static game table, so distilled) —
  // the value is the max at the top rank, the honest ceiling for a floor.
  const ascendEditSlot = ascendEdit ? String(ascendEdit.slot) : null;
  const ascendKeys = ascendEdit ? ascendOptions(ascendEdit.slot) : [];
  /** "up to +45" — the top-rank ceiling of one ascension stat on a slot. */
  const ceilingOf = (slot: number, key: string): string | null => {
    const v = ascendValue(slot, MAX_RANK, key);
    return v == null ? null : `up to +${fmtVariantValue(key, v)}`;
  };

  return (
    <Stack spacing={2}>
      <TabBar panelBar={panelBar} />
      {/* The tab's cards, in the order the search reads: which slots, what a
          piece is scored AS (Upgrades, Glyph floors), then which pieces are
          on the table (Gear pool). */}
      {/* Four cards of very different heights leave a hole in a third lane
          whatever goes where: two wider lanes pack them level. */}
      <CardGrid maxLanes={2} columns="optimizer/slots">
        {/* ONE masonry for the whole tab, and this card is a COLUMN of it
            like any other. It used to span every
            column as a capped "sheet", which left the tab's three cards at
            three different widths — Scenario fits three ordinary cards side
            by side, and this tab reads the same way now. A 3×3 board of
            tiles fits a column comfortably: ~155px a tile against the 124
            floor. */}
        <SlotsCard
          key="slots"
          settings={settings}
          set={set}
          championAscension={championAscension}
          championRank={championRank}
          onMains={(anchor, slot) => setMainsEdit({ anchor, slot })}
          onAscend={(anchor, slot) => setAscendEdit({ anchor, slot })}
        />
        <UpgradesCard key="upgrades" settings={settings} set={set} />
        <GlyphFloorsCard key="glyphs" settings={settings} set={set} />
        {/* The Gear pool comes AFTER the theorycraft cards
            — the tab reads slots, then what a piece is scored
            as, then which pieces are on the table. */}
        <GearPoolCard
          key="pool"
          settings={settings}
          set={set}
          data={data}
          championId={championId}
          heroOf={heroOf}
          onSaveTags={onSaveTags}
          badge={poolLink}
          readOnly={poolLinked}
          linked={poolLinked}
        />
      </CardGrid>

      {/* main-stat editor for the clicked slot — the shared picker grid. */}
      <AnchoredPanel
        anchorEl={mainsEdit?.anchor ?? null}
        onClose={() => setMainsEdit(null)}
        label={mainsEdit ? t("slots.mainsTitle", { slot: slotName(mainsEdit.slot) }) : ""}
      >
        {mainsEdit && editedCfg && (
          <StatPickerGrid
            title={t("slots.mainsTitle", { slot: slotName(mainsEdit.slot) })}
            tip={t("slots.mainsTip", { slot: t("pick.all") })}
            options={editedOptions}
            selected={(key) =>
              !mainsEdit.none && (editedCfg.mains.length === 0 || editedCfg.mains.includes(key))
            }
            onToggle={(key) => {
              const fromNone = mainsEdit.none === true;
              setMainsEdit({ ...mainsEdit, none: false });
              set((s) => {
                const slotCfg = s.slots[String(mainsEdit.slot)];
                const current = fromNone
                  ? []
                  : slotCfg.mains.length === 0
                    ? [...editedOptions]
                    : [...slotCfg.mains];
                const at = current.indexOf(key);
                if (at >= 0) current.splice(at, 1);
                else current.push(key);
                slotCfg.mains = current.length === editedOptions.length ? [] : current;
              });
            }}
            onAll={() => {
              setMainsEdit({ ...mainsEdit, none: false });
              set((s) => (s.slots[String(mainsEdit.slot)].mains = []));
            }}
            onNone={() => {
              // None clears the ticks in the popover's draft ONLY. An empty
              // allow-list means "all", so "nothing" has no stored form: the
              // store keeps its value until a stat is picked, and closing
              // with no pick leaves the slot as it was.
              setMainsEdit({ ...mainsEdit, none: true });
            }}
          />
        )}
      </AnchoredPanel>

      {/* ascension theorycraft editor for the clicked slot — same grid. */}
      <AnchoredPanel
        anchorEl={ascendEdit?.anchor ?? null}
        onClose={() => setAscendEdit(null)}
        label={ascendEdit ? t("slots.ascendTitle", { slot: slotName(ascendEdit.slot) }) : ""}
      >
        {ascendEdit && ascendEditSlot && (
          <StatPickerGrid
            title={t("slots.ascendTitle", { slot: slotName(ascendEdit.slot) })}
            tip={<TipContent lead={t("slots.ascendLead")} points={[t("slots.ascendPointNone")]} />}
            options={ascendKeys}
            selected={(key) => settings.slots[ascendEditSlot]?.ascend.includes(key) ?? false}
            detailOf={(key) => ceilingOf(ascendEdit.slot, key) ?? undefined}
            onToggle={(key) =>
              set((s) => {
                const cfg = s.slots[ascendEditSlot];
                const at = cfg.ascend.indexOf(key);
                if (at >= 0) cfg.ascend.splice(at, 1);
                else cfg.ascend.push(key);
                // Exclusive with "No ascension": picking a stat leaves it.
                cfg.ascendNone = false;
              })
            }
            // "No ascension": a press like the stats,
            // above them and exclusive — on, it clears the picks; a pick
            // turns it off. All / None leave it alone.
            lead={
              <Box>
                <IconLabel label={t("slots.ascendNone")} detail={t("slots.ascendNoneTip")}>
                  <ToggleButton
                    value="none"
                    selected={settings.slots[ascendEditSlot]?.ascendNone ?? false}
                    onChange={() =>
                      set((s) => {
                        const cfg = s.slots[ascendEditSlot];
                        cfg.ascendNone = !cfg.ascendNone;
                        if (cfg.ascendNone) cfg.ascend = [];
                      })
                    }
                  >
                    {t("slots.ascendNone")}
                  </ToggleButton>
                </IconLabel>
              </Box>
            }
            // Both leave "No ascension": All is a
            // pick, None is back to the real ascension.
            onAll={() =>
              set((s) => {
                s.slots[ascendEditSlot].ascend = [...ascendKeys];
                s.slots[ascendEditSlot].ascendNone = false;
              })
            }
            onNone={() =>
              set((s) => {
                s.slots[ascendEditSlot].ascend = [];
                s.slots[ascendEditSlot].ascendNone = false;
              })
            }
          />
        )}
      </AnchoredPanel>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Pieces tab (the run's piece verdicts)
// ---------------------------------------------------------------------------

/** The run's piece inspector — the pool's DEFINITION (the Gear pool card)
 *  lives on Slots & Glyphs with everything else the search may use; this tab
 *  is what the run DID with it. */
export function PoolTab({
  settings,
  data,
  preview,
  heroOf,
  onSaveTags,
}: {
  settings: OptimizerSettings;
  data: AccountData | null;
  /** Rust-built pool readout (the run uses exactly this pool). */
  preview: PoolPreview | null;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
}) {
  const t = useT();
  return (
    <Stack spacing={2} sx={FILL_HEIGHT}>
      <CardGrid fill>
        {/* The piece inspector, INLINE (no more
            sub-dialog): the Gear screen's browsing surface plus THIS run's
            verdict bands under every card. */}
        <CardSpan fill>
          <Card
            // A sentence alone is no reason
            // for a card the page's height.
            fill={preview?.verdicts != null && data != null}
            title={t("pieces.title")}
            badge={
              theorycraftActive(settings) ? (
                <TheorycraftTag
                  tip={t("pieces.theorycraftTip", { glyphs: t("glyphs.title") })}
                  breathe
                />
              ) : undefined
            }
            tip={<TipContent lead={t("pieces.pointBeaten")} />}
          >
            {preview?.verdicts && data ? (
              <PoolInspectorPanel
                data={data}
                heroOf={heroOf}
                onSaveTags={onSaveTags}
                preview={preview}
                settings={settings}
              />
            ) : (
              <Typography variant="body">{t("pieces.needCapture")}</Typography>
            )}
          </Card>
        </CardSpan>
      </CardGrid>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// the Scenario tab
// ---------------------------------------------------------------------------

/** The unit a potential was read per, in words: our slot names get their
 *  noun, a per-relic stack counter reads "stack", anything else is named by
 *  its game token so the reader can still tell what it counts. */
function perUnitPhrase(token: string, t: TranslateFn): string {
  const ours: Record<string, I18nKey> = {
    debuffCount: "effects.debuffUnit",
    buffCount: "effects.buffUnit",
    kills: "effects.killUnit",
    skillUses: "effects.skillUseUnit",
    hitsOnTarget: "effects.hitOnTargetUnit",
    hitsTaken: "effects.hitTakenUnit",
    aliveAllies: "effects.allyUnit",
    deadAllies: "effects.deadAllyUnit",
    aliveEnemies: "effects.enemyUnit",
    relationTargetCooldownsSum: "effects.cooldownTurnUnit",
  };
  const key = ours[token];
  if (key) return t(key);
  if (/Counter(_Counter)?$|CounterWithId\(\)$/.test(token)) return t("effects.stackUnit");
  return t("effects.tokenUnit", { token: token.replace(/\(\)$/, "") });
}

/** What a row that could not read says in place of its numbers: the
 *  Scenario's own gaps name their card (the target's kind), anything else is
 *  a battle counter the app cannot read yet. Keys are OUR semantic slot names
 *  (Rust `Slot`, camelCase — the SSOT `formula.vars` values), never game
 *  tokens. */
function unresolvedHint(unresolved: string[], t: TranslateFn): string {
  const ours: Record<string, I18nKey> = {
    isBoss: "effects.needEnemyKindMid",
    isMinion: "effects.needEnemyKindMid",
    isPvp: "effects.needEnemyKindMid",
    isDefaultSkill: "effects.needSkillMid",
    hpPercent: "effects.needHpAtCastMid",
  };
  const named = [
    ...new Set(unresolved.map((u) => ours[u]).filter((k): k is I18nKey => k != null)),
  ].map((k) => t(k, { card: t("enemy.title") }));
  if (named.length > 0) return t("effects.needs", { what: named.join(", ") });
  return t("effects.unreadableCounter");
}

/**
 * A pending fetch must not change the card's HEIGHT
 * (pressing a reset re-laid the whole tab out twice — once as the tables
 * collapsed to a one-character placeholder, once as they came back).
 *
 * `effectRows` is keyed on the enemy, the form, the skill, the masteries and
 * the grant picks together, so any of those edits reads `null` in the same
 * render and EVERY effect table on the tab is pending at once. Both hosts are
 * full-width cards, so a collapse reflows the cards below them too.
 *
 * The shell is the reserved-slot rule (see the %-field beside Never/%/Always)
 * applied one level up: while a fetch is in flight the LAST GOOD rows stay
 * mounted and dim, so the card keeps its size and the user keeps their place.
 * With nothing to hold — the first fetch for a champion — it reserves a
 * plausible height instead of collapsing to a line of text.
 */
function PendingShell({
  pending,
  children,
  reserve,
  firstLoad = true,
}: {
  pending: boolean;
  children: ReactNode;
  /** Height to hold when there is nothing to dim yet (first load). */
  reserve?: number;
  /** Nothing was ever shown here yet. After that, an empty card stays empty
   *  while a refetch runs — growing a placeholder for it re-flowed every
   *  card column on each edit. */
  firstLoad?: boolean;
}) {
  const nothingToHold = pending && children == null && firstLoad;
  return (
    <Box
      aria-busy={pending}
      sx={{
        position: "relative",
        minHeight: nothingToHold ? (reserve ?? CONTROLS.slots.pendingRows) : undefined,
        // Dim, never unmount: the rows keep their geometry so the card cannot
        // resize under the pointer mid-edit. The dim waits `pendingDelayMs`
        // (most answers land inside it); coming back is immediate.
        opacity: pending ? CONTROLS.pendingOpacity : 1,
        transition: pending
          ? `opacity ${CONTROLS.pendingFadeMs}ms ${EASE_OUT_CSS} ${CONTROLS.pendingDelayMs}ms`
          : `opacity ${CONTROLS.pendingFadeMs}ms ${EASE_OUT_CSS}`,
        // Still clickable while dim: a row's control only writes its own
        // setting, which is valid whatever the refetch returns, and locking
        // the rows made every edit on the tab cost a second of dead controls.
      }}
    >
      {children}
    </Box>
  );
}

/** A gate's condition by side (`above`) and whether the threshold itself
 *  counts (`strict` = it does not): `>` above, `>=` at least, and so on. */
const GATE_SIDE: Record<`${boolean}-${boolean}`, I18nKey> = {
  "true-true": "effects.whatGateAbove",
  "true-false": "effects.whatGateAtLeast",
  "false-true": "effects.whatGateBelow",
  "false-false": "effects.whatGateAtMost",
};

/** The Never/%/Always rows of ONE effect source (proposal §3), rendered
 *  inside that source's card — cause and consequence together.
 *  Prefills come from the SSOT override or the decoded corpus
 *  chance; edits win (the C.RATE idiom). Ignore-DEF and damage-multiplier
 *  channels fold into Damage scoring at the chosen weight; flat riders are
 *  constants that cannot reorder builds — shown, not folded. */
export function EffectRows({
  rows,
  settings,
  onChange,
  describe,
  nameOf,
  iconOf,
  levelsOf,
  bare = false,
}: SettingsProps & {
  rows: ChampionEffectRow[];
  /** The rows ARE the card's one pick (a blessing, a relic): its pick row
   *  above already shows the art, the name and the hover, so a row is just
   *  its control, what it counts and the game's text. */
  bare?: boolean;
  /** A better description than the grant skill's own for a row (the
   *  blessing's text from the blessings corpus — its grant skill carries a
   *  placeholder); undefined = the skill's. */
  describe?: (row: ChampionEffectRow) => string | null | undefined;
  /** What to CALL a row whose grant skill has no real name. Relic and
   *  blessing internals are unnamed in the game's own data, so their
   *  placeholder ("Skill 3000039 name") used to reach the table verbatim
   *  — the owner names them instead. */
  nameOf?: (row: ChampionEffectRow) => string | null | undefined;
  /** The row's art where the grant skill's own does not resolve — a
   *  blessing's or relic's grant is an internal whose sprite the game loads
   *  lazily, so the owner's shipped art stands in
   *  (the blessing's icon drawn once, the row a bare letter). */
  iconOf?: (row: ChampionEffectRow) => ReactNode;
  /** What every level of the grant adds, in the game's own words — a
   *  blessing's per-rank list, a relic's per-skill-level list — for the
   *  row's hover. The game's text, so it stands whatever the fight scores. */
  levelsOf?: (row: ChampionEffectRow) => ReactNode[];
}) {
  const t = useT();
  const set = (mut: (s: OptimizerSettings) => void) => {
    const next = structuredClone(settings);
    mut(next);
    onChange(next);
  };
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      {rows.map((r) => {
        const key = String(r.skillId);
        const stored = settings.damage.effects[key];
        // Unmodeled rows show NO choice — a highlighted "Always" beside
        // "not scored yet" read as contradiction.
        // Prefill (Rust `effect_weight` twin): an INACTIVE row — the
        // Scenario does not turn it on, its numbers are what it does WHEN
        // it applies — starts at Never; the % is how often the user says
        // it applies over the fight (Single Out for the last 40% of a
        // boss's life, Blastproof for the AoE share of the enemy's hits).
        const mode = !r.modeled
          ? null
          : (stored?.mode ?? (!r.active ? "never" : r.chance != null ? "chance" : "always"));
        const frac = stored?.chance ?? r.chance ?? 1;
        const pct = Math.round(frac * 100);
        // The channels as one phrase — what the SCORE makes of the grant in
        // this fight. What a level adds is the game's own text (`levelsOf`),
        // never a reading of the scorer's.
        // The amplifier channels of the grant, or of one of its stat gates.
        const amps = (c: { ig: number; dmul: number; taken: number }) => [
          c.ig > 0 ? t("effects.whatIgnoresDef", { pct: Math.round(c.ig * 100) }) : null,
          c.dmul > 0 ? t("effects.whatDamageMult", { pct: Math.round(c.dmul * 100) }) : null,
          c.taken > 0 ? t("effects.whatTakenLess", { pct: Math.round(c.taken * 100) }) : null,
          c.taken < 0 ? t("effects.whatTakenMore", { pct: Math.round(-c.taken * 100) }) : null,
        ];
        // A share of a stat total, spelled as every percent line is.
        const share = (k: number) => fmtShare(true, k);
        const channels = [
          ...amps(r),
          r.riderShare
            ? t("effects.whatRiderShare", {
                share: share(r.riderShare.k),
                stat: solverAxisLabel(r.riderShare.from, t),
              })
            : r.rider > 0
              ? t("effects.whatRider", {
                  amount: grouped(Math.round(r.rider)),
                })
              : null,
          (r.igCut ?? 0) > 0
            ? t("effects.whatIgnoreCut", { pct: Math.round((r.igCut ?? 0) * 100) })
            : null,
          ...(r.stats ?? []).map((s) =>
            !s.share
              ? t("effects.whatStat", {
                  amount: fmtStatAmount(s.axis, s.value),
                  stat: solverAxisLabel(s.axis, t),
                })
              : s.share.from === s.axis
                ? t("effects.whatStatShare", {
                    share: share(s.share.k),
                    stat: solverAxisLabel(s.axis, t),
                  })
                : t("effects.whatStatShareOf", {
                    share: share(s.share.k),
                    from: solverAxisLabel(s.share.from, t),
                    stat: solverAxisLabel(s.axis, t),
                  }),
          ),
          // A gate says what it adds and on which side of the threshold, the
          // threshold itself included or not —
          // each channel with its own condition, so a joined list never
          // reads as if the condition held for its last part alone.
          ...(r.gates ?? []).flatMap((g) =>
            amps(g)
              .filter((what) => what != null)
              .map((what) =>
                t(GATE_SIDE[`${g.above}-${g.strict}`], {
                  what,
                  stat: solverAxisLabel(g.axis, t),
                  amount: fmtStatAmount(g.axis, g.threshold),
                }),
              ),
          ),
        ]
          .filter(Boolean)
          .join(t("effects.whatJoin"));
        // A potential read per unit says what one unit is worth — a stack,
        // a debuff, a turn of cooldown — so a grant the Scenario cannot count
        // still says what it does.
        const units = [...new Set(r.perUnit ?? [])].map((u) => perUnitPhrase(u, t));
        const scored =
          channels && units.length > 0
            ? t("effects.whatPerUnit", { what: channels, units: units.join(", ") })
            : channels;
        // The line says what the SCORE counts, in the control's own terms:
        // every hit, a share of hits, or nothing —
        // and that a stacking bonus is read at its full stacks.
        const stacked =
          scored && r.fullStacks ? t("effects.whatFullStacks", { what: scored }) : scored;
        const what = !scored
          ? scored
          : mode === "always"
            ? t("effects.lineAlways", { what: stacked })
            : mode === "chance"
              ? t("effects.lineShare", { pct, what: stacked })
              : mode === "never"
                ? t("effects.lineNever", { what: stacked })
                : stacked;
        const levels = levelsOf?.(r) ?? [];
        const constantOnly =
          r.ig <= 0 &&
          r.dmul <= 0 &&
          r.taken === 0 &&
          !(r.igCut ?? 0) &&
          r.rider > 0 &&
          !r.riderShare &&
          !(r.gates ?? []).length &&
          !(r.stats ?? []).length;
        // The in-game tooltip over the icon, same
        // treatment as the skill picker's rows.
        const desc = describe?.(r) ?? skillDescription(r.description, r.skillId);
        // The grant skill's real name, the owner's name for it, or a catalog
        // phrase — never the game's baked "Skill {id} name" placeholder, and
        // never a bare id on screen.
        const label = skillName(r.name, r.skillId) ?? nameOf?.(r) ?? t("stats.skillUnnamed");
        return (
          <Stack key={r.skillId} spacing={CONTROLS.gap.wrap}>
            {/* The control line: identity left, Never/%/Always pinned right,
                never wrapped. */}
            <Stack
              direction="row"
              spacing={CONTROLS.gap.wrap}
              sx={{ alignItems: "center", flexWrap: "nowrap" }}
            >
              {/* Takes what the controls leave; a long name ellipses rather
                  than pushing them onto a line of their own. A `bare` row's
                  identity is the card's own pick row, so it has none. */}
              {!bare && (
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                    {/* An icon anchoring its own NAME over a description: the
                      icon-label plate, not TipContent — `lead` is prose, and
                      a name set as prose loses the title line every
                      other icon hover in the app has. */}
                    <IconLabel
                      label={label}
                      detail={
                        desc || levels.length > 0 ? (
                          <TipContent
                            points={levels}
                            note={desc ? gameRichText(desc) : undefined}
                          />
                        ) : undefined
                      }
                    >
                      <Box sx={{ display: "flex" }}>
                        {iconOf?.(r) ?? (
                          <GameIcon
                            kind="skill"
                            id={r.skillId}
                            size={CONTROLS.masteryInline}
                            fallback={label.slice(0, 1)}
                          />
                        )}
                      </Box>
                    </IconLabel>
                    <TruncatedText variant="body" component="p" text={label} />
                  </Stack>
                </Box>
              )}
              <Box sx={{ flexShrink: 0 }}>
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  <ValueRow
                    bare
                    label={label}
                    disabled={!r.modeled}
                    value={mode}
                    onChange={(v) =>
                      set((s) => {
                        s.damage.effects[key] = { mode: v, chance: frac };
                      })
                    }
                    options={[
                      { value: "never", label: t("effects.modeNever") },
                      { value: "chance", label: t("effects.modeShare") },
                      { value: "always", label: t("effects.modeAlways") },
                    ]}
                  />
                  {/* Reserved slot — switching modes must never shift the
                      row. */}
                  <Stack
                    direction="row"
                    spacing={CONTROLS.gap.wrap}
                    sx={{
                      alignItems: "center",
                      width: CONTROLS.slots.effectPct,
                      visibility: mode === "chance" ? "visible" : "hidden",
                    }}
                  >
                    <NumField
                      width={64}
                      value={pct}
                      onChange={(v) =>
                        set((s) => {
                          s.damage.effects[key] = {
                            mode: "chance",
                            chance: Math.min(1, Math.max(0, (v ?? pct) / 100)),
                          };
                        })
                      }
                    />
                    <Typography variant="body">%</Typography>
                  </Stack>
                  {/* The glyph marks a GAP — something the app cannot read
                      yet; a row the Scenario simply answers "no" to (Single
                      Out on a full-HP target) is inactive, not a todo. */}
                  {!r.modeled && r.unresolved.length > 0 && <TodoGlyph />}
                </Stack>
              </Box>
            </Stack>
            {/* The PROSE, under its controls: what the
                effect does in this scenario, then the game's own words for
                it. A block in a flex column, so it wraps at the card's width
                — beside the controls it forced the card full-width and STILL
                ran out of room. */}
            <Box>
              <Typography variant="note">
                {r.liveArenaOnly
                  ? t("scenario.gemstoneLiveArenaOnly")
                  : what ||
                    (r.unresolved.length > 0
                      ? hoverMarks(unresolvedHint(r.unresolved, t))
                      : t("effects.nothingInScenario"))}
                {constantOnly && (
                  <>
                    {" "}
                    <StatusBadge label={t("effects.constantUnchanged")} />
                  </>
                )}
              </Typography>
              {/* The in-game text, which used to exist ONLY on the hover over
                  a 22px icon. Multiline now — a description is a sentence,
                  not a label. */}
              {/* One size with the line above, set apart by tone. */}
              {desc && (
                <Typography variant="note" sx={{ color: "text.secondary" }}>
                  {gameRichText(desc)}
                </Typography>
              )}
            </Box>
          </Stack>
        );
      })}
    </Stack>
  );
}

/** What picking this effect on this side does to the numbers — the hover
 *  line under its name. Honest per case: folded exactly, counted only
 *  (because the game gives it no way to move the score on that side), or
 *  pending (the game applies it, the magnitude is not captured yet). */
function effectPickDetail(
  o: StatusEffectInfo,
  side: "own" | "enemy",
  scored: boolean,
  t: TranslateFn,
): string {
  if (o.kind === "neutral") return t("effects.detailNeutral");
  const kind = t(o.kind === "buff" ? "effects.kindBuffMid" : "effects.kindDebuffMid");
  if (o.pending) return t("effects.detailPending", { kind });
  if (!scored) return t("effects.detailCountedOnly", { kind });
  const channel = side === "own" ? o.ownChannel : o.enemyChannel;
  switch (channel) {
    case "ehpTakenMult":
      return t("effects.detailEhpTaken");
    case "damageTakenMult":
      return t("effects.detailDamageTaken");
    case "critDelta":
      return t("effects.detailCrit");
    case "ownStatMult":
      return t(o.statAxis === DEF_AXIS ? "effects.detailOwnDef" : "effects.detailOwnStat");
    default:
      return t("effects.detailEnemyStat");
  }
}

/** "Read this stat with buffs" — a stat row's box in the Min cell.
 *  Offered only where a picked effect moves the stat; the
 *  slot is reserved either way, so the column never shifts. A box among
 *  siblings: Ctrl/⌘-click, or its right-click menu, sets every offered
 *  stat at once. */
function WithBuffsBox({
  axis,
  stat,
  shown,
  on,
  onFlip,
}: {
  axis: number;
  stat: string;
  shown: boolean;
  on: boolean;
  onFlip: (all: boolean) => void;
}) {
  const t = useT();
  const label = t("stats.withBuffs", { stat });
  const all = useAllMenu(label, onFlip);
  return (
    <Box sx={{ display: "inline-flex", visibility: shown ? "visible" : "hidden" }}>
      <IconLabel
        label={tNodes(t, "stats.withBuffs", {}, { stat: <StatName axis={axis} name={stat} /> })}
        detail={
          <Stack>
            <Typography variant="hint">
              {hoverMarks(
                t(on ? "stats.withBuffsOn" : "stats.withBuffsOff", {
                  min: t("stats.colMin"),
                  max: t("stats.colMax"),
                  cap: t("stats.colCap"),
                }),
              )}
            </Typography>
            <Typography variant="hint">{t("gesture.doAll")}</Typography>
          </Stack>
        }
      >
        <Checkbox
          checked={on}
          disabled={!shown}
          slotProps={{ input: { "aria-label": label } }}
          onClick={(e) => onFlip(e.ctrlKey || e.metaKey)}
          {...all.bind}
        />
      </IconLabel>
      {all.menu}
    </Box>
  );
}

/** The Stats table's columns where a new group begins (1-based): Min,
 *  Reachable, the enemy (with the arena beside it), the first sheet column. */
const STATS_GROUP_STARTS = [3, 5, 7, 9];
/** The single press of an effect with no strength — "carried". */
const ON = "on";

/** The ONE status-effect picker, FilterBar idiom:
 *  the row shows only ACTIVE effects — removable buff/debuff chips in the
 *  game's green/red — and every option lives in the + popover, grouped,
 *  with a tier choice per effect. Both sides (own champion / enemy) mount
 *  the same component.
 *
 *  Both pickers offer the WHOLE standard catalogue (side-free entries) —
 *  a boss buffs itself, a champion gets debuffed — with the game's own
 *  status icons (SSOT icon = the sprite name in the StatusEffectIcons
 *  bundle). Every entry is pickable on both sides: a pick always counts
 *  toward the buffs/debuffs carried (what the per-buff ramp skills read),
 *  and where the game lets the effect move the numbers on that side
 *  (`scored`) it folds exactly. The two whose reduction the game applies
 *  but whose magnitude has no clean capture (`pending`: Stone Skin,
 *  Petrification) wear the TodoGlyph — the one not-yet vocabulary
 *  — and count as an effect only. */
function StatusEffectsRow({
  side,
  picks,
  onChange,
}: {
  side: "own" | "enemy";
  picks: EffectPick[];
  onChange: (next: EffectPick[]) => void;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // Editing ONE pick's strength: the chip body opens that effect's tiers
  // alone, rather than re-opening the whole catalogue and asking the user to
  // find the row again.
  const [tierEdit, setTierEdit] = useState<{
    anchor: HTMLElement;
    key: string;
  } | null>(null);
  const fmtTier = (t: number) => `${upTo(t * 100, 1)}%`;
  const pick = (key: string, tier: number | null, on: boolean) => {
    const next = picks.filter((p) => p.key !== key);
    if (on) next.push({ key, tier });
    onChange(next);
  };
  const editing = tierEdit == null ? null : STATUS_EFFECT_BY_KEY.get(tierEdit.key);
  return (
    <PickRow
      label={t("effects.rowLabel")}
      tip={
        <TipContent
          lead={t(side === "own" ? "effects.leadOwn" : "effects.leadEnemy")}
          points={[t("effects.pointStrength"), t("effects.pointCounts")]}
        />
      }
      empty={t(side === "own" ? "effects.ownEmpty" : "effects.enemyEmpty")}
      onAdd={setAnchor}
      onClear={() => onChange([])}
      chips={picks.flatMap((p) => {
        const info = STATUS_EFFECT_BY_KEY.get(p.key);
        if (info == null) return [];
        return (
          <PickChip
            key={p.key}
            label={info.name}
            value={p.tier != null ? fmtTier(p.tier) : undefined}
            accent={info.kind === "buff" ? "success" : info.kind === "debuff" ? "error" : undefined}
            icon={
              <GameIcon
                kind="effect"
                id={info.icon}
                size={CONTROLS.statusIcon.chip}
                fallback={info.name.slice(0, 1)}
              />
            }
            tip={info.tiers.length > 0 ? t("effects.changeStrength") : undefined}
            onEdit={
              info.tiers.length > 0 ? (el) => setTierEdit({ anchor: el, key: p.key }) : undefined
            }
            marker={info.pending ? <TodoGlyph bare /> : undefined}
            removeLabel={info.name}
            onRemove={() => pick(p.key, null, false)}
          />
        );
      })}
    >
      {/* One pick's strengths, anchored to its own chip. */}
      <AnchoredPanel
        anchorEl={tierEdit?.anchor ?? null}
        onClose={() => setTierEdit(null)}
        label={editing?.name ?? ""}
      >
        {editing != null && tierEdit != null && (
          <Stack sx={{ p: CONTROLS.gap.toolbar }} spacing={CONTROLS.gap.wrap}>
            <SectionTitle>{editing.name}</SectionTitle>
            <ValueRow
              bare
              label={editing.name}
              value={String(picks.find((p) => p.key === tierEdit.key)?.tier ?? "") || null}
              onChange={(v) => pick(tierEdit.key, Number(v), true)}
              options={editing.tiers.map((tier) => ({ value: String(tier), label: fmtTier(tier) }))}
            />
          </Stack>
        )}
      </AnchoredPanel>
      {/* The ONE effect catalogue (`EffectGrid`, shared with the battle
          plan): every effect the game knows, filterable, buffs and debuffs
          side by side with their strengths on the row. */}
      <EffectGrid
        anchor={anchor}
        onClose={() => setAnchor(null)}
        entries={SCENARIO_EFFECTS.map((o) => ({
          key: o.key,
          name: o.name,
          kind: o.kind,
          icon: (
            <GameIcon
              kind="effect"
              id={o.icon}
              size={CONTROLS.statusIcon.row}
              fallback={o.name.slice(0, 1)}
            />
          ),
          options:
            o.tiers.length > 0
              ? o.tiers.map((tier) => ({
                  value: String(tier),
                  label: fmtTier(tier),
                  aria: `${o.name} ${fmtTier(tier)}`,
                }))
              : [{ value: ON }],
          detail: effectPickDetail(o, side, o.scored[side], t),
          note: o.setBonus ? t("cond.effect.setBonus") : undefined,
          marker: o.pending ? <TodoGlyph /> : undefined,
        }))}
        picked={(key) => {
          const active = picks.find((p) => p.key === key);
          return active == null ? null : active.tier != null ? String(active.tier) : ON;
        }}
        onPick={(key, v) => pick(key, v == null || v === ON ? null : Number(v), v != null)}
      />
    </PickRow>
  );
}

/** Aura & area — the two gear-INDEPENDENT things that shift the champion's
 *  OWN sheet before a single piece is scored (proposal §3/§4).
 *
 *  Neither is in the captured oracle sheet and neither can be: that sheet is
 *  computed for the champion ALONE (no leader) and is area-independent — one
 *  sheet, not one per area. So they add, and adding cannot double-count.
 *
 *  The aura is deliberately TUNED DOWN. The game's aura carries a stat, an
 *  area and sometimes an affinity restriction, but two of the three are
 *  already decided before anything is typed: we know this champion's
 *  affinity, and the user is entering what their leader provides IN THIS
 *  FIGHT. So a line is a stat and a percentage, nothing more. When the
 *  leader-skill read lands it fills these same lines — the model doesn't
 *  change, only where the values come from.
 *
 *  Exported like the Enemy card below it: Team mode hosts the very same card
 *  for a team's shared aura and area. */
export function AuraAreaCard({
  settings,
  onChange,
  areaBonusLevels,
  badge,
  readOnly,
  linked,
  leaderPick,
  teamLeader,
  recipient,
}: SettingsProps & {
  /** The account's own Observatory levels, read by the sync. */
  areaBonusLevels: Record<string, Record<string, number>>;
  /** What the leader picker needs to open THE roster table as its picker —
   *  the same surface every other champion choice in this app is made on, so
   *  a leader is chosen with the same filters, search and (now) aura column.
   *  Absent = no roster in hand, and the fill is not offered. */
  leaderPick?: {
    data: AccountData;
    heroOf: (typeId: number) => HeroRow | undefined;
    onSaveTags: (tags: Tags) => void;
  };
  /** The champion who LEADS the team on screen (`teamLeader`): the popout
   *  offers her aura in one press, no picker opened.
   *  Absent = no team on screen, or nobody of it left on the account. */
  teamLeader?: { typeId: number; name: string } | null;
  /** WHO receives the aura, which is what decides whether a scoped clause
   *  applies at all. Absent in Team mode ON PURPOSE: that card's values are
   *  shared by a whole team, so there is no one champion to resolve an
   *  affinity- or faction-scoped clause against, and guessing one would fill
   *  lines that are wrong for everyone else on the team. */
  recipient?: { affinity: string | null; faction: string | null } | null;
  /** The team link, on the champion's own copy of this card:
   *  whether this champion takes the team's shared Aura & area
   *  or keeps her own. It rides in the card header because this card is
   *  exactly what it governs. Absent when no team is on screen. */
  badge?: ReactNode;
  /** True = this champion is LINKED, so the card shows the team's values and
   *  is not hers to edit — the badge's unlink button is the way in.
   *  The team's own copy is edited on Team setup, where
   *  the card is live. */
  readOnly?: boolean;
  /** The card is the team's (a member's linked card): it collapses to a
   *  line saying so. A locked team's card is `readOnly` and stays open. */
  linked?: boolean;
}) {
  const t = useT();
  const set = (mut: (s: OptimizerSettings) => void) => {
    // The disabled fieldset already stops every control, so this never fires
    // while read-only. Kept as the door's own guard: a control that reaches
    // the door another way (a keyboard shortcut, a portalled popover the
    // fieldset does not contain) must not write to the team either.
    if (readOnly) return;
    const next = structuredClone(settings);
    mut(next);
    onChange(next);
  };
  const ctx = settings.context;
  const [auraAnchor, setAuraAnchor] = useState<HTMLElement | null>(null);
  const areaInfo = ctx.area == null ? null : (AREA_BY_KEY.get(ctx.area) ?? null);
  // What actually applies: the account's levels resolved through the
  // per-level table, with any hand-typed value winning.
  const row = effectiveAreaBonus(ctx, areaBonusLevels, ctx.area);
  const readFromAccount = (track: string) => areaBonusIsRead(ctx, ctx.area, track);
  const fmtPct = (v: number) => `${upTo(v * 100, 1)}%`;
  const auraOf = (axis: number) => ctx.aura.find((l) => l.axis === axis) ?? null;
  // An aura line in the unit the game states it in: points on ACC and RES,
  // a percent everywhere else (`auraInPoints`).
  const fmtAura = (line: AuraLine) =>
    auraInPoints(line.axis) ? `+${upTo(line.amount, 1)}` : `+${fmtPct(line.amount)}`;
  const setAura = (axis: number, amount: number | null) =>
    set((s) => {
      const rest = s.context.aura.filter((l) => l.axis !== axis);
      s.context.aura = amount == null || amount === 0 ? rest : [...rest, { axis, amount }];
    });
  const setTrack = (key: string, v: number | null) =>
    set((s) => {
      const area = s.context.area;
      if (area == null) return;
      const next = { ...(s.context.areaBonuses[area] ?? {}) };
      // Only an EMPTY field falls back to the read value. A typed 0 is a
      // statement ("I have nothing here"), and dropping it would silently
      // restore whatever the last sync read.
      if (v == null) delete next[key];
      else next[key] = v;
      if (Object.keys(next).length === 0) delete s.context.areaBonuses[area];
      else s.context.areaBonuses[area] = next;
    });
  const anyTyped = ctx.area != null && Object.keys(ctx.areaBonuses[ctx.area] ?? {}).length > 0;
  // The leader fill (BACKLOG F1f): a champion's own aura, resolved against
  // THIS champion in THIS place, written into the same hand-typed lines.
  // Offered only where both halves are known — a roster to pick from and a
  // recipient to resolve scope against (Team mode has no single recipient).
  const canFill = leaderPick != null && recipient != null && !readOnly;
  const [leaderOpen, setLeaderOpen] = useState(false);
  const [filled, setFilled] = useState<string | null>(null);

  /**
   * Writes the lines one leader gives this champion here.
   *
   * Through `stageAuraShifts` — the SAME door the enemy's leader goes
   * through, so the player's side and the enemy's can never resolve one
   * corpus entry two ways. A line holds what its axis counts
   * (`AuraLine`): on ACC and RES the `flat` map's points as they are; on
   * every other axis the `pct` map's fraction, and on the crit axes the
   * fraction `addsDirectly` turned into POINTS, turned back. What is left —
   * flat points on a percent axis, a percent on a points axis — has no line
   * to go into, and is counted so the fill can say so.
   */
  const fillFromLeader = async (c: { typeId: number; name: string }) => {
    // The picked champion's sheet, from the session cache the roster column
    // already fills — a leader picked off that table has almost always been
    // read by the time she is clicked.
    await loadHeroAuras([c.typeId]);
    const base = heroAura(c.typeId);
    const clauses = auraClausesOf(base);
    const name = c.name;
    if (clauses.length === 0) {
      setFilled(t("aura.leaderHasNone", { name: markName(name) }));
      return;
    }
    const { flat, pct } = stageAuraShifts(base, {
      // The AreaTypeId of the enemy's place, not the Observatory key this
      // context stores — the two key spaces never overlap (`regionAreaType`).
      area: regionAreaType(corpusRegionOfPlace(settings.damage.enemy.place)?.key ?? null),
      affinity: recipient?.affinity ?? null,
      faction: recipient?.faction ?? null,
    });
    const lines: AuraLine[] = [];
    let flatLeft = 0;
    for (const [axis, amount] of pct) {
      if (amount === 0) continue;
      if (auraInPoints(axis)) flatLeft++;
      else lines.push({ axis, amount });
    }
    for (const [axis, points] of flat) {
      if (points === 0) continue;
      // ACC and RES: the points are the line.
      if (auraInPoints(axis)) lines.push({ axis, amount: points });
      // A crit-axis clause lands in `flat` as percentage POINTS; the line
      // stores the fraction it came from, so it goes back the way it came.
      else if (addsDirectly(axis)) lines.push({ axis, amount: points / 100 });
      else flatLeft++;
    }
    if (lines.length === 0) {
      // She HAS an aura, but none of it reaches this champion here — a scope
      // that does not match is an answer, not a failure, and saying so beats
      // leaving the row unchanged and silent. Flat points that DO reach her
      // are a different answer: the card cannot carry them.
      setFilled(
        t(flatLeft > 0 ? "aura.leaderFlatOnly" : "aura.leaderNoneApply", { name: markName(name) }),
      );
      return;
    }
    set((s) => (s.context.aura = lines.sort((a, b) => a.axis - b.axis)));
    setFilled(
      t(flatLeft > 0 ? "aura.filledFromPartly" : "aura.filledFrom", { name: markName(name) }),
    );
    setLeaderOpen(false);
  };
  return (
    <Card
      title={t("aura.cardTitle")}
      badge={badge}
      readOnly={readOnly}
      folded={linked ? t("optimizer.usesTeams") : undefined}
      tip={
        <TipContent
          lead={t("aura.cardLead")}
          points={[
            t("aura.cardPointAura", { aura: t("aura.rowLabel") }),
            t("aura.cardPointArea", { area: t("area.label") }),
          ]}
        />
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {/* Aura ABOVE the area: the leader is decided
            before the place, and the card is named in that order too. */}
        <PickRow
          label={t("aura.rowLabel")}
          tip={<TipContent lead={t("aura.rowLead")} />}
          empty={t("aura.rowEmpty")}
          onAdd={setAuraAnchor}
          onClear={() => set((s) => (s.context.aura = []))}
          chips={ctx.aura
            .slice()
            .sort((a, b) => byStatOrder(a.axis, b.axis))
            .map((line) => (
              <PickChip
                key={line.axis}
                label={STAT_LABELS[line.axis]}
                labelColor={solverAxisColor(line.axis)}
                value={fmtAura(line)}
                tip={t("aura.changeStrength")}
                onEdit={setAuraAnchor}
                removeLabel={t("aura.removeLineMid", { stat: STAT_LABELS[line.axis] })}
                onRemove={() => setAura(line.axis, null)}
              />
            ))}
        >
          <AnchoredPanel
            anchorEl={auraAnchor}
            onClose={() => setAuraAnchor(null)}
            label={t("aura.pickerTitle")}
          >
            <Stack spacing={CONTROLS.gap.wrap} sx={{ p: CONTROLS.gap.toolbar }}>
              <SectionTitle>{t("aura.pickerTitle")}</SectionTitle>
              {/* Read the lines off a real champion instead of typing them.
                  Above the fields, because it REPLACES them: an offer to
                  overwrite belongs before what it overwrites. */}
              {/* THE TEAM'S OWN LEADER, in one press:
                  who leads is already settled on the Teams page, so nothing
                  is picked here. Offered on the team's shared card too —
                  with no one recipient, a line scoped to an affinity or a
                  faction reaches nobody and is left out, as the fill says. */}
              {teamLeader && !readOnly && (
                <Explainer
                  wrap
                  tip={
                    <TipContent
                      lead={t("aura.teamLeaderLead")}
                      points={[t("aura.leaderPointReplace")]}
                    />
                  }
                >
                  <Button onClick={() => void fillFromLeader(teamLeader)}>
                    {nameMarks(t("aura.fromTeamLeader", { name: markName(teamLeader.name) }))}
                  </Button>
                </Explainer>
              )}
              {!canFill && teamLeader && filled && (
                <Typography variant="hint">{nameMarks(filled)}</Typography>
              )}
              {canFill && (
                <Stack spacing={CONTROLS.gap.wrap}>
                  <Explainer
                    wrap
                    tip={
                      <TipContent
                        lead={t("aura.leaderLead")}
                        points={[t("aura.leaderPointScope"), t("aura.leaderPointReplace")]}
                      />
                    }
                  >
                    <Button onClick={() => setLeaderOpen(true)}>{t("aura.fromLeader")}</Button>
                  </Explainer>
                  {/* What the fill did, in words: a scope that matched
                      nothing changes no lines, so without this the button
                      would read as broken. */}
                  {filled && <Typography variant="hint">{nameMarks(filled)}</Typography>}
                </Stack>
              )}
              {AURA_AXES.map((axis) => (
                <Stack
                  key={axis}
                  direction="row"
                  spacing={CONTROLS.gap.wrap}
                  sx={{ alignItems: "center" }}
                >
                  <Typography
                    variant="tint"
                    sx={{
                      color: solverAxisColor(axis),
                      width: CONTROLS.slots.optimizerPreset,
                    }}
                  >
                    {STAT_LABELS[axis]}
                  </Typography>
                  <NumField
                    percent={!auraInPoints(axis)}
                    unit
                    width={CONTROLS.slots.effectPct}
                    value={auraOf(axis)?.amount ?? null}
                    placeholder={t("aura.noneValue")}
                    onChange={(v) => setAura(axis, v)}
                  />
                </Stack>
              ))}
            </Stack>
          </AnchoredPanel>
        </PickRow>

        {/* THE roster table as the leader picker — the same surface every
            other champion choice is made on, and the one that now shows each
            champion's aura, so the choice is made looking at the thing being
            chosen. */}
        {leaderOpen && leaderPick && (
          <ChampTableDialog
            data={leaderPick.data}
            heroOf={leaderPick.heroOf}
            selectedId={null}
            mode="pick"
            onPick={(c) => void fillFromLeader({ typeId: c.typeId, name: rosterShortName(c) })}
            onClose={() => setLeaderOpen(false)}
            onSaveTags={leaderPick.onSaveTags}
          />
        )}

        {/* Just the area. Which STAGE the fight is on is a question about
            the enemy, and it is asked on the Enemy card
            — this row only decides whose bonuses count. The list
            is the game's own area picker: same rows, same order, same names,
            minus the ones the Observatory has no tier for. */}
        <FieldRow label={t("area.label")} tip={<TipContent lead={t("area.pointStageSets")} />}>
          {/* FOLLOWS THE PLACE while one is set:
              `setPlace` writes the area from the place, so a hand pick here
              would only disagree with the Enemy card until the next pick.
              Live only for a fight at Nowhere, which has nothing to follow. */}
          <Explainer
            wrap
            tip={
              settings.damage.enemy.place != null
                ? t("area.followsPlace", { card: t("enemy.title") })
                : undefined
            }
          >
            <Select
              value={ctx.area ?? ""}
              displayEmpty
              disabled={settings.damage.enemy.place != null}
              renderValue={() => areaInfo?.name ?? t("area.notSet")}
              onChange={(e) =>
                set((s) => (s.context.area = e.target.value === "" ? null : e.target.value))
              }
              sx={{ minWidth: CONTROLS.slots.optimizerChampion }}
            >
              <MenuItem value="">{t("area.notSet")}</MenuItem>
              {/* The account's own bonus rows, nothing else: there is no area
                bonus for Campaign or Arena, so offering them would promise a
                fold that cannot happen. */}
              {AREAS.map((a) => (
                <MenuItem key={a.key} value={a.key}>
                  {a.name}
                </MenuItem>
              ))}
            </Select>
          </Explainer>
        </FieldRow>

        {/* ALWAYS the whole list. Picking an area sets
            each track's DEFAULT — what your account actually has there — and a
            typed value overrides it. With no area picked the defaults are
            simply 0, so the row never hides what it is capable of; the fields
            wait for an area, because a value is stored under one and folds for
            one. Laid out with the app's one stat-list style, the same the
            champion summary uses. */}
        <FieldRow
          label={t("area.bonuses")}
          tip={
            <TipContent
              lead={t("area.bonusesLead")}
              points={[t("area.bonusesPointGreyed"), t("area.bonusesPointTyped")]}
            />
          }
        >
          <Stack spacing={CONTROLS.gap.wrap}>
            {/* ONE pair per row: two columns of
                label+field read as a sheet to scan, but these are fields to
                EDIT, and the eye has to jump columns to find the next one. */}
            <StatGrid
              pairs={1}
              rows={AREA_TRACKS.map((track) => ({
                key: track.key,
                label: (
                  <Box
                    component="span"
                    sx={{
                      color: track.axis == null ? "text.primary" : solverAxisColor(track.axis),
                    }}
                  >
                    {/* The stat-less column's name is words, so it is the catalog's. */}
                    {track.axis == null ? t("results.colIgnoreDef") : track.label}
                  </Box>
                ),
                value: (
                  // A typed value is stored UNDER the picked area (that is what
                  // makes switching areas lossless), so with no area picked
                  // there is nowhere to put one and nothing would fold it
                  // either. The field says so instead of taking a number and
                  // dropping it on the next render.
                  <Explainer wrap tip={ctx.area == null ? t("area.pickAreaFirst") : undefined}>
                    <NumField
                      percent={track.percent}
                      unit
                      width={CONTROLS.slots.effectPct}
                      disabled={ctx.area == null}
                      value={readFromAccount(track.key) ? null : (row[track.key] ?? null)}
                      // The field writes the unit itself, so the number alone.
                      placeholder={upTo((row[track.key] ?? 0) * (track.percent ? 100 : 1), 1)}
                      onChange={(v) => setTrack(track.key, v)}
                    />
                  </Explainer>
                ),
              }))}
            />
            {anyTyped && (
              <Button
                variant="text"
                onClick={() =>
                  set((s) => {
                    if (s.context.area != null) delete s.context.areaBonuses[s.context.area];
                  })
                }
              >
                {t("area.useReadValues")}
              </Button>
            )}
          </Stack>
        </FieldRow>
      </Stack>
    </Card>
  );
}

/** The Stats tab's skill picker values for the rotation: in the form shown,
 *  and — a Mythical only — alternating between both. */
const ROTATION_PICK = "rotation";
const ROTATION_BOTH_PICK = "rotation-both";

/** The rotation's name: a Mythical's names its form, the one on screen
 *  (`form` 2 is the alt form), or both. */
function rotationLabel(mythical: boolean, both: boolean, form: number): I18nKey {
  if (!mythical) return "scenario.rotation";
  if (both) return "scenario.rotationBothForms";
  return form === 2 ? "scenario.rotationAltForm" : "scenario.rotationBaseForm";
}

/** The skill rotation: every skill scored by how
 *  often it is cast. Each active skill reads its cooldown — cast as soon as
 *  it is ready, A1 on the turns left over — and a typed % of turns replaces
 *  that. A Mythical also splits her turns between her two forms. Chosen in
 *  the Stats tab's skill picker; drawn only while it is the pick. */
function RotationEditor({
  settings,
  onChange,
  profiles,
}: SettingsProps & {
  profiles: SkillDamageProfile[] | null;
}) {
  const t = useT();
  const rot = settings.damage.rotation;
  const set = (next: RotationConfig) =>
    onChange({ ...settings, damage: { ...settings.damage, rotation: next } });
  // Every saved change re-reads the skill list (the rotation is part of the
  // fight it is read in), and it is null until the answer is back. Holding
  // the last list keeps the rows standing meanwhile, so the card never
  // collapses mid-drag.
  const [held, setHeld] = useState(profiles);
  if (profiles != null && profiles !== held) setHeld(profiles);
  const rows = (profiles ?? held ?? []).filter((p) => p.rotation != null);
  // The slider moves locally while dragged and saves once on release.
  const [drag, setDrag] = useState<{ key: string; value: number } | null>(null);
  // Nothing to tune while Damage scores one skill — the Stats tab's skill
  // picker is where the rotation is chosen.
  if (rot == null) return null;
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <SectionTitle>
          {t("scenario.rotation")}
          <InfoTip
            tip={
              <TipContent
                lead={t("scenario.rotationLead")}
                points={[
                  t("scenario.rotationPointDefault"),
                  t("scenario.rotationPointRest"),
                  t("scenario.rotationPointNoDamage"),
                  t("scenario.rotationPointSlider", {
                    priority: t("stats.colPriority"),
                    stats: t("optimizer.tabStats"),
                  }),
                ]}
              />
            }
          />
        </SectionTitle>
        {/* Always there, dimmed with nothing to take back — appearing
            would grow the heading row. */}
        <Button
          disabled={Object.keys(rot.casts).length === 0}
          onClick={() => set({ ...rot, casts: {} })}
        >
          {t("scenario.rotationReset")}
        </Button>
      </Stack>
      {rows.map((p) => {
        const r = p.rotation!;
        const key = String(r.skillId);
        return (
          <Stack
            key={`${r.form}:${key}`}
            direction="row"
            spacing={CONTROLS.gap.wrap}
            sx={{ alignItems: "center" }}
          >
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <TruncatedText
                variant="body"
                component="p"
                text={`${skillSlotLabel(p)} ${skillName(p.name, p.skillId) ?? ""}`}
              />
              <TruncatedText
                variant="hint"
                sx={{ color: "text.secondary" }}
                text={[
                  r.cooldown > 0
                    ? t("scenario.rotationEvery", { n: r.cooldown })
                    : t("scenario.rotationRest"),
                  r.damaging ? null : t("scenario.rotationNoDamage"),
                ]
                  .filter(Boolean)
                  .join(t("effects.whatJoin"))}
              />
            </Box>
            {/* A weight, like a Stats priority — the share beside it is
                what the score uses. */}
            <Slider
              value={drag?.key === key ? drag.value : Math.round((rot.casts[key] ?? r.auto) * 100)}
              min={0}
              max={PRIORITY_MAX}
              valueLabelDisplay="auto"
              onChange={(_, v) => setDrag({ key, value: v as number })}
              onChangeCommitted={(_, v) => {
                setDrag(null);
                set({ ...rot, casts: { ...rot.casts, [key]: (v as number) / 100 } });
              }}
              sx={{ width: CONTROLS.rotationSlider, flexShrink: 0 }}
            />
            <Typography
              variant="body"
              sx={{
                minWidth: CONTROLS.prioritySnap,
                textAlign: "right",
                ...TABULAR,
              }}
            >
              {t("scenario.rotationShare", { pct: Math.round(r.casts * 100) })}
            </Typography>
          </Stack>
        );
      })}
    </Stack>
  );
}

/** What an effect row's Never / % / Always says — the same lines on every
 *  card that lists such rows (masteries, blessing, relic). */
function effectControlPoints(t: TranslateFn): string[] {
  return [
    t("scenario.effectNever", { never: t("effects.modeNever") }),
    t("scenario.effectAlways", { always: t("effects.modeAlways") }),
    t("scenario.effectShare", { share: t("effects.modeShare") }),
    t("scenario.effectWhen", { never: t("effects.modeNever") }),
    t("scenario.effectUnscored"),
  ];
}

/** A scoreable skill she has booked short of its top — what makes Max booked
 *  a theorycraft rather than a switch with nothing behind it. */
function underBookedOf(profiles: SkillDamageProfile[] | null): boolean {
  return (profiles ?? []).some((p) => p.linear != null && p.booked < p.maxLevel);
}

/** What on the Scenario tab is a theorycraft, row by row — a mastery page,
 *  a blessing or relic pick (or their rank / level), a raised level, Max
 *  booked lifting a skill. Each is what marks its own row; any of them marks
 *  the tab. */
export type ScenarioCraft = {
  masteries: boolean;
  blessing: boolean;
  relic: boolean;
  raise: boolean;
  maxBooked: boolean;
};

export function scenarioCraft(
  settings: OptimizerSettings,
  profiles: SkillDamageProfile[] | null,
  champ: UiChampion | null,
  topAscension: number | undefined,
): ScenarioCraft {
  return {
    masteries: settings.masteries != null,
    blessing: settings.blessingId != null || settings.blessingGrade != null,
    relic:
      settings.relicId != null || settings.relicLevel != null || stonesCrafted(settings, champ),
    raise: champ != null && raiseChanges(champ, settings, topAscension),
    maxBooked: settings.damage.maxBooked && underBookedOf(profiles),
  };
}

/** A tab whose rows can carry a theorycraft: its name, and beside it a slot
 *  the flask stands in while they do — so the mark
 *  inside is not a surprise, and a tab not open says it holds one. The slot
 *  is RESERVED either way: a pick made must never move the strip. */
export function CraftTabLabel({ text, crafted }: { text: string; crafted: boolean }) {
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <span>{text}</span>
      {/* No mark, no room — a reserved blank widened this tab
          past its neighbours' even spacing. */}
      {crafted && (
        <Box sx={{ width: CONTROLS.statusMark, display: "inline-flex" }}>
          {crafted && <TheorycraftTag />}
        </Box>
      )}
    </Stack>
  );
}

/** The OWN CHAMPION card: what the score assumes about the champion at the
 *  moment of the hit, and the level and skills they are scored with. */
export function OwnChampionCard({
  settings,
  onChange,
  champ,
  profiles,
}: SettingsProps & {
  champ: UiChampion | null;
  /** See `ScenarioTab`'s. */
  profiles: SkillDamageProfile[] | null;
}) {
  const t = useT();
  const set = (mut: (s: OptimizerSettings) => void) => {
    const next = structuredClone(settings);
    mut(next);
    onChange(next);
  };
  // The Max booked switch is a theorycraft only where it changes something:
  // a scoreable skill she has booked short of its top. With nothing left to
  // lift the switch is ON and greyed: a book read
  // cannot be unread, so "off" would be a choice with nothing behind it.
  const underBooked = underBookedOf(profiles);
  const maxBookedLocked = !underBooked;
  // Level and ascension: the type's top ascension, for the caps and for Top.
  const topAscension = useHeroAuras(champ ? [champ.typeId] : []).get(
    champ?.typeId ?? -1,
  )?.topAscension;
  // What the run scores her at, inside the game's caps; the flask lights
  // only when that differs from her own.
  const raised = champ ? scoredRaise(champ, settings, topAscension) : null;
  const raiseLifts = champ != null && raiseChanges(champ, settings, topAscension);
  const levelCap = levelCapOfRank(raised?.grade ?? HERO_MAX_GRADE);
  const minRank = champ ? rankFloor(champ) : 1;
  // Her type's top, no higher than the scored rank allows.
  const ascensionCap =
    topAscension == null
      ? undefined
      : Math.min(topAscension, ascensionCapOfRank(raised?.grade ?? HERO_MAX_GRADE));
  // An empty field means the top: what it would score, shown in grey.
  const topFill = champ
    ? scoredRaise(champ, { ...settings, maxAscended: true }, topAscension)
    : null;
  // Already scored at the top (nothing typed, or her own IS the top), so
  // Reset has nothing to do. Her own is not called the top while her type's
  // top ascension is unknown (hero data not loaded, or a type it lacks).
  const atDefault =
    raised == null ||
    topFill == null ||
    ((settings.maxAscended || topAscension != null) && sameRaise(raised, topFill));
  // What a field shows: the typed value; for a champion stored "as she is"
  // (no raise), her own values, as if typed — unless her own IS the top,
  // which shows empty like the top does.
  const shown = (typed: number | null, own: number | undefined) =>
    settings.maxAscended ? typed : atDefault ? null : (own ?? null);
  // One field typed: a champion stored "as she is" keeps her own values in
  // the other two, and the caps pull level and ascension under the rank.
  const editRaise = (apply: (s: OptimizerSettings) => void) =>
    set((s) => {
      if (!champ) return;
      if (!s.maxAscended) {
        s.maxAscended = true;
        s.ascendedLevel = champ.level;
        s.ascendedRank = champ.grade;
        s.ascendedAscension = champ.ascension;
      }
      apply(s);
      const grade = s.ascendedRank ?? HERO_MAX_GRADE;
      const cap = levelCapOfRank(grade);
      if (s.ascendedLevel != null && s.ascendedLevel > cap) s.ascendedLevel = cap;
      const asc = ascensionCapOfRank(grade);
      if (s.ascendedAscension != null && s.ascendedAscension > asc) s.ascendedAscension = asc;
    });
  return (
    <Card
      title={t("scenario.ownChampion")}
      tip={
        <TipContent
          lead={t("scenario.ownLead")}
          points={[
            t("scenario.ownPointHp", { hp: t("scenario.hpAtCast") }),
            t("scenario.ownPointShield", { shield: t("scenario.shieldAtCast") }),
            t("scenario.ownPointPct", { pct: t("scenario.pctOfMaxHp") }),
            t("scenario.ownPointFlat", { flat: t("scenario.flat") }),
            t("scenario.ownPointEffects"),
            t("scenario.ownPointCounts"),
            t("scenario.ownPointBooked", { booked: t("scenario.maxBooked") }),
            t("scenario.ownPointAscended", { level: t("scenario.maxAscended") }),
          ]}
        />
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {/* Every skill at its top level — what a build is judged on —
                unless the user wants her as she is. A theorycraft only while
                it actually lifts a skill. */}
        <FieldRow label={t("scenario.maxBooked")} tip={t("scenario.maxBookedTip")}>
          <Switch
            checked={settings.damage.maxBooked || maxBookedLocked}
            disabled={maxBookedLocked}
            onChange={(e) => set((s) => (s.damage.maxBooked = e.target.checked))}
          />
          {settings.damage.maxBooked && underBooked && (
            <TheorycraftTag tip={t("scenario.maxBookedTheorycraft")} breathe />
          )}
        </FieldRow>
        {/* The level, rank and ascension she is scored at, on ONE row
                and always shown: a switch with its
                fields beside it wrapped, and fields of their own row left an
                empty line while off. An empty field means the top and shows
                it in grey; Reset empties all three. */}
        <FieldRow label={t("scenario.maxAscended")} tip={t("scenario.maxAscendedTip")}>
          {/* Wraps in a narrow card rather than running under the next. */}
          <Stack
            direction="row"
            useFlexGap
            sx={{
              alignItems: "center",
              flexWrap: "wrap",
              gap: CONTROLS.gap.wrap,
              // A hair tighter, so a narrow card keeps the reset
              // on the inputs' line.
              columnGap: CONTROLS.gap.wrap / 2,
            }}
          >
            <Explainer tip={t("scenario.ascendedLevelTip", { max: levelCap })}>
              <Typography variant="hint">{t("scenario.ascendedLevel")}</Typography>
            </Explainer>
            <NumField
              width={50}
              min={1}
              max={levelCap}
              placeholder={topFill == null ? undefined : String(topFill.level)}
              value={shown(settings.ascendedLevel, champ?.level)}
              onChange={(v) => editRaise((s) => (s.ascendedLevel = wholeOrNull(v)))}
            />
            <Explainer tip={t("scenario.ascendedRankTip", { min: minRank, max: HERO_MAX_GRADE })}>
              <Typography variant="hint">{t("scenario.ascendedRank")}</Typography>
            </Explainer>
            <NumField
              width={42}
              min={minRank}
              max={HERO_MAX_GRADE}
              placeholder={topFill == null ? undefined : String(topFill.grade)}
              value={shown(settings.ascendedRank, champ?.grade)}
              onChange={(v) => editRaise((s) => (s.ascendedRank = wholeOrNull(v)))}
            />
            <Explainer
              tip={
                ascensionCap == null
                  ? undefined
                  : t("scenario.ascendedAscensionTip", { max: ascensionCap })
              }
            >
              <Typography variant="hint">{t("scenario.ascendedAscension")}</Typography>
            </Explainer>
            <NumField
              width={42}
              min={0}
              max={ascensionCap}
              placeholder={topFill == null ? undefined : String(topFill.ascension)}
              value={shown(settings.ascendedAscension, champ?.ascension)}
              onChange={(v) => editRaise((s) => (s.ascendedAscension = wholeOrNull(v)))}
            />
            <IconLabel
              label={t("scenario.raiseReset")}
              detail={atDefault ? t("scenario.raiseResetDead") : t("scenario.raiseResetTip")}
            >
              <span>
                <IconButton
                  aria-label={t("scenario.raiseReset")}
                  disabled={atDefault}
                  onClick={() =>
                    set((s) => {
                      s.maxAscended = true;
                      s.ascendedLevel = null;
                      s.ascendedRank = null;
                      s.ascendedAscension = null;
                    })
                  }
                >
                  <RestartAltRounded />
                </IconButton>
              </span>
            </IconLabel>
            {/* Laid out in both states, so its arrival moves nothing.
                Absent while hidden, so the reset stays on the
                inputs' line; it comes last, and moves nothing either way. */}
            <Box
              sx={{
                display: !raiseLifts ? "none" : "flex",
                visibility: raiseLifts ? "visible" : "hidden",
              }}
            >
              <TheorycraftTag tip={t("scenario.maxAscendedTheorycraft")} breathe />
            </Box>
          </Stack>
        </FieldRow>
        <FieldRow label={t("scenario.hpAtCast")} tip={t("scenario.ownHpTip")}>
          <NumField
            width={64}
            percent
            percentDecimals={0}
            value={settings.damage.ownHp}
            onChange={(v) =>
              set((s) => (s.damage.ownHp = Math.min(1, Math.max(MIN_HP_FRAC, v ?? 1))))
            }
          />
          <Typography variant="body">%</Typography>
        </FieldRow>
        <FieldRow
          label={t("scenario.shieldAtCast")}
          tip={
            <TipContent
              lead={t("scenario.shieldAtCastLead")}
              points={[t("scenario.shieldAtCastPointSkills"), t("scenario.shieldAtCastPointEhp")]}
            />
          }
        >
          {settings.damage.ownShieldFlat > 0 ? (
            <NumField
              width={110}
              value={settings.damage.ownShieldFlat}
              onChange={(v) => set((s) => (s.damage.ownShieldFlat = Math.max(0, v ?? 0)))}
            />
          ) : (
            <NumField
              width={64}
              percent
              value={settings.damage.ownShield}
              onChange={(v) => set((s) => (s.damage.ownShield = Math.max(0, v ?? 0)))}
            />
          )}
          {/* Exclusive unit group — one of the two is always active
                  (a press on the current unit is ignored). */}
          <ValueRow
            bare
            label={t("scenario.shieldAtCast")}
            value={settings.damage.ownShieldFlat > 0 ? "flat" : "pct"}
            onChange={(v) =>
              set((s) => {
                if (v === "pct") {
                  s.damage.ownShieldFlat = 0;
                } else {
                  s.damage.ownShield = 0;
                  if (s.damage.ownShieldFlat <= 0) s.damage.ownShieldFlat = DEFAULT_FLAT_SHIELD;
                }
              })
            }
            options={[
              { value: "pct", label: t("scenario.pctOfMaxHp") },
              { value: "flat", label: t("scenario.flat") },
            ]}
          />
        </FieldRow>
        {/* Every worn set's shield (Shield, Bolster, the Divine sets) in
                eHP, as if up — opt-in, it lasts a few turns and is renewed. */}
        <FieldRow
          label={t("scenario.setShields")}
          tip={
            <TipContent
              lead={t("scenario.setShieldsLead")}
              points={[t("scenario.setShieldsPointSum"), t("scenario.setShieldsPointOff")]}
            />
          }
        >
          <Switch
            checked={settings.damage.setShields}
            onChange={(e) => set((s) => (s.damage.setShields = e.target.checked))}
          />
        </FieldRow>
        {/* LIVE: the champion's own buffs/debuffs
                — stat ones ride the linear-form probe's live reads, so the
                buffed scoring is exact; crit ones shift the solver's crit
                composition as flat deltas; DEF and
                Weaken/Strengthen additionally read into eHP against the
                Enemy card's attacker. */}
        <StatusEffectsRow
          side="own"
          picks={settings.damage.ownEffects}
          onChange={(next) => set((s) => (s.damage.ownEffects = next))}
        />
        <FieldRow label={t("scenario.carrying")} tip={t("scenario.ownCarryingTip")}>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.ownBuffs}
              placeholder={String(pickedKindCount(settings.damage.ownEffects, "buff"))}
              onChange={(v) => set((s) => (s.damage.counts.ownBuffs = v))}
            />
            <Typography variant="body">{t("scenario.buffs")}</Typography>
          </Stack>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.ownDebuffs}
              placeholder={String(pickedKindCount(settings.damage.ownEffects, "debuff"))}
              onChange={(v) => set((s) => (s.damage.counts.ownDebuffs = v))}
            />
            <Typography variant="body">{t("scenario.debuffs")}</Typography>
          </Stack>
        </FieldRow>
        <FieldRow label={t("scenario.allies")} tip={t("scenario.alliesTip")}>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              min={1}
              value={settings.damage.counts.aliveAllies}
              placeholder={String(DEFAULT_BOARD.aliveAllies)}
              onChange={(v) => set((s) => (s.damage.counts.aliveAllies = v))}
            />
            <Typography variant="body">{t("scenario.alive")}</Typography>
          </Stack>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.deadAllies}
              placeholder={String(DEFAULT_BOARD.deadAllies)}
              onChange={(v) => set((s) => (s.damage.counts.deadAllies = v))}
            />
            <Typography variant="body">{t("scenario.dead")}</Typography>
          </Stack>
        </FieldRow>
        <FieldRow label={t("scenario.battleSoFar")} tip={t("scenario.battleSoFarTip")}>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.kills}
              placeholder="0"
              onChange={(v) => set((s) => (s.damage.counts.kills = v))}
            />
            <Typography variant="body">{t("scenario.kills")}</Typography>
          </Stack>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.skillUses}
              placeholder="0"
              onChange={(v) => set((s) => (s.damage.counts.skillUses = v))}
            />
            <Typography variant="body">{t("scenario.skillUses")}</Typography>
          </Stack>
        </FieldRow>
        {/* The rotation lives with the champion it belongs to rather than
              in a card of its own: gated, it was one line of text holding a
              full column in the grid. "Team
              provides" dissolved — team buffs ARE the effect
              picker above; survival against the attacker moved onto the
              Enemy card with its Ignore DEF row. */}
        <RotationEditor settings={settings} onChange={onChange} profiles={profiles} />
      </Stack>
    </Card>
  );
}

/** A gemstone as a slot's pick row — grouped by rarity, the slot's shape
 *  being the same for every row. */
function toStoneChoice(k: StoneInfo, t: TranslateFn): GrantChoice {
  const name = k.name || t("relics.gemUnnamed");
  const shape = listName(STONE_SHAPES, k.shape ?? "");
  return {
    id: k.id,
    name,
    group: rarityName(t, k.rarity ?? ""),
    head: shape,
    detail: undefined,
    hover: () => stoneHover(k, shape),
    icon: (
      <GemstoneIcon
        typeId={k.id}
        name={name}
        size={CONTROLS.masteryIcon}
        fallback={shapeGlyph(k.shape)}
      />
    ),
  };
}

/** The worn gemstones a roster without slot reads still names: its effect
 *  rows' kinds, each in the first free slot of its shape when the kind's
 *  slots are known, else one slot per kind. null when no row names one. */
function slotsFromRows(
  rows: readonly ChampionEffectRow[],
  kindSlots: RelicSlot[] | null,
): RelicSlot[] | null {
  const kinds = [
    ...new Set(rows.map((r) => STONE_BY_SKILL.get(r.skillId)).filter((k) => k != null)),
  ];
  if (kinds.length === 0) return null;
  if (kindSlots == null) return kinds.map((k) => ({ shape: k.shape ?? "", typeId: k.id }));
  const out = kindSlots.map((s) => ({ ...s }));
  for (const k of kinds) {
    const free = out.find((s) => s.typeId == null && s.shape === k.shape);
    if (free) free.typeId = k.id;
  }
  return out;
}

/**
 * The scored relic's gemstones, in the Relic card under the relic's own
 * rows: one pick per gem slot in the game's order, and the effect rows the
 * gemstones add. The relic gesture: no pick (`stonePicks` null) follows
 * what the slots hold in the game, a sync included; a slot changed here is
 * a pick, and picks that differ from the real gear are a theorycraft
 * (`stonesCrafted`) with ⟲ as the way back. A picked relic of another kind
 * holds nothing, so its slots start empty (Rust `scored_stones`). A kind's
 * slots come from `relicSlots`.
 */
export function GemstoneSection({
  settings,
  onChange,
  champ,
  rows,
  pending,
  firstLoad,
  roster,
}: SettingsProps & {
  champ: UiChampion;
  rows: ChampionEffectRow[];
  pending: boolean;
  firstLoad: boolean;
  /** The roster, whose worn relics name a kind's slots the corpus lacks. */
  roster: readonly UiChampion[];
}) {
  const t = useT();
  const [picking, setPicking] = useState<number | null>(null);
  const worn = champ.relic;
  const onWorn = scoresWornRelic(settings, worn);
  const picks = settings.stonePicks;
  const scoredId = settings.relicId ?? worn?.typeId ?? 0;
  const kindSlots = scoredId > 0 ? relicSlots(scoredId, roster) : null;
  // The worn relic's slots as read; a roster read before the slots were
  // still names the worn gemstones in its rows, laid into the kind's slots.
  const slots: RelicSlot[] | null = !onWorn
    ? kindSlots
    : (worn.stones ??
      (picks == null ? slotsFromRows(rows, kindSlots) : (kindSlots ?? slotsFromRows(rows, null))));
  const crafted = stonesCrafted(settings, champ);
  // What a slot scores: a pick (0 = empty) over what it holds.
  const kindAt = (i: number): number | null => {
    const p = picks?.[i];
    return p == null ? (slots?.[i]?.typeId ?? null) : p === 0 ? null : p;
  };
  // Slots laid out from the rows (no slot read) carry their kinds as picks:
  // the layout behind them is gone once the rows follow picks. Picks that
  // all keep their slot are no pick at all: the card follows the game again.
  const setPick = (i: number, kind: number | null) => {
    const base =
      picks ?? (slots ?? []).map((sl) => (onWorn && worn.stones == null ? (sl.typeId ?? 0) : null));
    const next = (slots ?? []).map((_, k) => (k === i ? kind : (base[k] ?? null)));
    onChange({ ...settings, stonePicks: next.every((p) => p == null) ? null : next });
  };
  // Picking what the slot already holds is the way back, as for the relic.
  const choose = (i: number, id: number) => {
    setPicking(null);
    setPick(i, (slots?.[i]?.typeId ?? 0) === id ? null : id);
  };
  const blocked =
    slots == null
      ? t(onWorn ? "scenario.gemstonesNotRead" : "scenario.gemstoneSlotsUnknown")
      : slots.length === 0
        ? t("scenario.gemstoneNoSlots")
        : null;
  const pickShape = picking == null ? null : (slots?.[picking]?.shape ?? null);
  const choices = useMemo(
    () =>
      pickShape == null
        ? []
        : STONES.filter((k) => k.shape === pickShape)
            .sort(
              (a, b) =>
                STONE_RARITIES.indexOf(a.rarity ?? "") - STONE_RARITIES.indexOf(b.rarity ?? ""),
            )
            .map((k) => toStoneChoice(k, t)),
    [pickShape, t],
  );
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      {/* The relic row's own controls, on the heading: the theorycraft mark
          and the way back to the game's gemstones. */}
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <Typography variant="caps" sx={{ flex: 1 }}>
          {t("scenario.gemstones")}
        </Typography>
        {crafted && <TheorycraftTag tip={t("scenario.gemstonesScoredInstead")} breathe />}
        {blocked == null && (
          <RestoreEquipped
            label="grant.gemstonesMid"
            onRestore={picks != null ? () => onChange({ ...settings, stonePicks: null }) : null}
          />
        )}
      </Stack>
      {blocked != null ? (
        <Typography variant="body">{blocked}</Typography>
      ) : (
        <>
          <Stack
            direction="row"
            role="group"
            aria-label={t("relics.gemstoneSlots")}
            sx={{ gap: CONTROLS.gap.toolbar, flexWrap: "wrap", alignItems: "center" }}
          >
            {slots!.map((slot, i) => {
              const kindId = kindAt(i);
              const kind = kindId == null ? undefined : STONE_BY_ID.get(kindId);
              const label =
                kindId == null ? t("relics.emptySlot") : kind?.name || t("relics.gemUnnamed");
              const shape = listName(STONE_SHAPES, slot.shape);
              const size = CONTROLS.masteryInline;
              const icon =
                kindId == null ? (
                  <ShapeOutline shape={slot.shape} size={size} />
                ) : (
                  <GemstoneIcon
                    typeId={kindId}
                    name={label}
                    size={size}
                    fallback={shapeGlyph(kind?.shape)}
                  />
                );
              return (
                <PickChip
                  key={i}
                  label={label}
                  icon={icon}
                  tip={
                    <ItemDetail facts={kind ? undefined : shape}>
                      {kind && stoneHover(kind, shape)}
                      <Box sx={{ mt: kind ? CONTROLS.gap.wrap : 0 }}>
                        {t("scenario.gemstoneSlotTip")}
                      </Box>
                    </ItemDetail>
                  }
                  onEdit={() => setPicking(i)}
                  onRemove={() => setPick(i, slot.typeId == null ? null : 0)}
                  removeLabel={label}
                />
              );
            })}
          </Stack>
          {!onWorn && (
            <Typography variant="hint">{t("scenario.gemstonesTheorycraftTip")}</Typography>
          )}
          <GrantCatalog
            open={picking != null}
            onClose={() => setPicking(null)}
            label="grant.gemstoneMid"
            choices={choices}
            selected={(id) => picking != null && kindAt(picking) === id}
            onChoose={(id) => picking != null && choose(picking, id)}
          />
        </>
      )}
      {rows.length > 0 && (
        <PendingShell pending={pending} firstLoad={firstLoad}>
          <EffectRows
            // The game names a gemstone's skill "Stone Skill Rare 4000002":
            // the row takes the gemstone's own name.
            rows={rows.map((r) => ({ ...r, name: STONE_BY_SKILL.get(r.skillId)?.name || r.name }))}
            settings={settings}
            onChange={onChange}
            describe={(r) => STONE_BY_SKILL.get(r.skillId)?.description}
            iconOf={(r) => {
              const k = STONE_BY_SKILL.get(r.skillId);
              return k ? (
                <GemstoneIcon
                  typeId={k.id}
                  name={k.name}
                  size={CONTROLS.masteryInline}
                  fallback={shapeGlyph(k.shape)}
                />
              ) : undefined;
            }}
          />
        </PendingShell>
      )}
    </Stack>
  );
}

/** Scenario — the fight Damage scores are read in (proposal): the enemy, the champion's
 *  own state at cast, and
 *  the champion context — each source card carries its OWN combat effects,
 *  so setting a mastery and seeing its damage reading happen in one place.
 *  Every card is a `Card`, every setting a `FieldRow` — one layout. */
export function ScenarioTab({
  settings,
  onChange,
  panelBar,
  champ,
  profiles,
  effectRows,
  areaBonusLevels,
  heroOf,
  auraLink,
  enemyLink,
  auraLinked,
  enemyLinked,
  leaderPick,
  teamLeader,
}: SettingsProps & {
  champ: UiChampion | null;
  /** Her skill profiles (null = loading / no champion) — the Own champion
   *  card reads which skills are booked short of their top. */
  profiles: SkillDamageProfile[] | null;
  /** Passed straight to `AuraAreaCard`: who leads the team on screen. */
  teamLeader?: { typeId: number; name: string } | null;
  /** Passed straight to `AuraAreaCard` — the roster this tab's leader fill
   *  picks from. Absent before the account has loaded. */
  leaderPick?: {
    data: AccountData;
    heroOf: (typeId: number) => HeroRow | undefined;
    onSaveTags: (tags: Tags) => void;
  };
  /** Champion identity for the stage picker's line-ups. */
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The account's Observatory levels (see `AccountData`). */
  areaBonusLevels: Record<string, Record<string, number>>;
  /** Combat-effects rows from Rust (null = loading / no champion). */
  effectRows: ChampionEffectRow[] | null;
  /** The team-link controls for the two cards a team shares — one EACH:
   * "same place and leader?" and "same target?" are
   *  two questions, and a team often shares one without the other. Absent
   *  when the champion is in no team on screen. */
  auraLink?: ReactNode;
  enemyLink?: ReactNode;
  /** Whether each of those two links is currently ON. A linked card shows the
   *  TEAM's values, not this champion's, so it is read-only here and the
   *  unlink button in its `badge` is the way in. The
   *  team's own copy is edited on Team setup, which hosts the very same cards
   *  with neither flag.
   *
   *  Separate props from the badges because a badge is a CONTROL and this is
   *  a STATE — and the two cards are linked independently, so one can be
   *  read-only while the other is not. */
  auraLinked?: boolean;
  enemyLinked?: boolean;
}) {
  const t = useT();
  const set = (mut: (s: OptimizerSettings) => void) => {
    const next = structuredClone(settings);
    mut(next);
    onChange(next);
  };
  // Rows by SOURCE. Mastery ids resolve in the tree; a relic's grants are the
  // SSOT's `relicIdRange` block, and everything else left over is the
  // blessing's. The relic test is the same predicate on both sides, so the
  // two lists partition the rows instead of one being defined by scanning the
  // other (`includes` over a list, per row, was quadratic and said the same
  // thing less directly).
  // A pending fetch keeps the LAST rows on screen (dimmed by `PendingShell`)
  // rather than collapsing every table on the tab to a placeholder — the key
  // covers the enemy, the form, the skill, the masteries AND the grants, so
  // almost every edit here invalidates it. Only the geometry reads the stale
  // list; the pending flag below is what states a fact about the current key.
  const pending = champ != null && effectRows == null;
  const shownRows = useLastGood(effectRows);
  // Only the FIRST load waits with an empty shell; a refetch keeps whatever
  // the card showed (a note included), dimmed, so no card changes height.
  const firstLoading = pending && shownRows == null;
  const masteryRows = (shownRows ?? []).filter((r) => MASTERY_BY_ID.has(r.skillId));
  const nonMastery = (shownRows ?? []).filter((r) => !MASTERY_BY_ID.has(r.skillId));
  const relicRows = nonMastery.filter((r) => isRelicGrantSkill(r.skillId));
  const stoneRows = nonMastery.filter((r) => STONE_BY_SKILL.has(r.skillId));
  const blessingRows = nonMastery.filter(
    (r) => !isRelicGrantSkill(r.skillId) && !STONE_BY_SKILL.has(r.skillId),
  );
  // Which blessing the SCORE uses: the theorycraft pick if there is one, else
  // the one she wears (0 = none, on either path).
  const scoredBlessingId = settings.blessingId ?? champ?.blessingId ?? 0;
  // The awakening rank the score uses — the theorycraft rank, else hers. A
  // rank is stat lines by her rarity and the level every blessing ladder
  // reads, so the choices are valued at it.
  const scoredBlessingGrade = settings.blessingGrade ?? champ?.blessingGrade ?? 0;
  const blessingReranked = settings.blessingGrade != null;
  // Her OWN blessing as a picker choice — null when she wears none.
  const wornBlessing = useMemo((): GrantChoice | null => {
    if (champ == null) return null;
    const b = blessingInfo(champ.blessingId);
    return b == null ? null : toBlessingChoice(b, champ.blessingGrade, champ.rarityId, t);
  }, [champ, t]);
  const blessingChoices = useMemo(
    () => BLESSINGS.map((b) => toBlessingChoice(b, scoredBlessingGrade, champ?.rarityId, t)),
    [scoredBlessingGrade, champ?.rarityId, t],
  );
  // Catalogue rows are read at each relic's drop-rank ceiling — the level a
  // pick defaults to — so a row already says what picking it scores.
  const relicChoices = useMemo(
    () =>
      // The groups in the game's order, as the Relics page lists them.
      [...RELICS]
        .sort((a, b) => byRelicGroup(a.superGroup ?? "", b.superGroup ?? ""))
        .map((r) => toRelicChoice(r, relicDefaultLevel(r), t)),
    [t],
  );
  // Her OWN relic as a picker choice — null when she wears none.
  const wornRelicChoice = useMemo((): GrantChoice | null => {
    if (champ?.relic == null) return null;
    const info = relicInfo(champ.relic.typeId);
    return info == null ? null : toRelicChoice(info, champ.relic.level, t, champ.relic);
  }, [champ, t]);
  // The relic the run SCORES and the level its stat lines are read at: the
  // pick at its level (default: its drop rank's ceiling), or, with no pick,
  // the worn relic at its own level — null when none is scored at all.
  const scoredRelic = useMemo((): { info: RelicInfo; level: number } | null => {
    if (settings.relicId != null) {
      const info = relicInfo(settings.relicId);
      return info ? { info, level: settings.relicLevel ?? relicDefaultLevel(info) } : null;
    }
    if (champ?.relic == null) return null;
    const info = relicInfo(champ.relic.typeId);
    return info
      ? { info, level: settings.relicLevel ?? champ.relic.level ?? relicDefaultLevel(info) }
      : null;
  }, [settings.relicId, settings.relicLevel, champ]);
  const relicRelevelled = settings.relicId == null && settings.relicLevel != null;
  const scoredBlessingInfo = blessingInfo(scoredBlessingId);
  return (
    <Stack spacing={2}>
      {/* Resets the SCENARIO — enemy, shield-at-cast, every effect choice
          AND aura/area together (the old enemy-only reset silently kept a
          huge flat shield alive). The mastery theorycraft has its own. */}
      <TabBar panelBar={panelBar} />
      <CardGrid columns="optimizer/scenario">
        <OwnChampionCard
          key="champion"
          settings={settings}
          onChange={onChange}
          champ={champ}
          profiles={profiles}
        />

        {/* Cause and consequence in ONE card: the
            mastery picks AND the combat effects those picks grant. An
            ORDINARY column since the descriptions moved under their controls
— the table needed the width only while it
            held prose on the same line as the Never/%/Always group. */}
        <Card
          key="masteries"
          title={t("scenario.masteries")}
          badge={<MetWornLine typeId={champ?.typeId} kind="mastery" />}
          tipWide
          tip={
            <Stack spacing={CONTROLS.gap.toolbar}>
              <TipContent
                lead={t("scenario.masteriesLead")}
                points={[
                  t("scenario.masteriesPointStats"),
                  t("scenario.masteriesPointRows"),
                  ...effectControlPoints(t),
                  t("scenario.masteriesPointConstant"),
                ]}
              />
              <EffectExamples />
            </Stack>
          }
        >
          <Stack spacing={CONTROLS.gap.toolbar}>
            <Gated id="optimizer.masteries">
              {champ ? (
                <MasteryEditor champ={champ} settings={settings} onChange={onChange} />
              ) : (
                <Typography variant="body">{t("scenario.pickChampionFirst")}</Typography>
              )}
            </Gated>
            {/* Battle-only proc masteries with no damage channel are NOT
                listed — a row that can't change
                the ranking is noise.

                These rows are the CONSEQUENCE half of the card; the picks
                above are the cause. The heading says which is which — the
                two lists are deliberately disjoint (the strip shows the
                nodes that move the sheet, this shows the ones that fire in
                battle), and unlabelled they read as one list losing rows. */}
            {champ != null && (
              <Stack spacing={CONTROLS.gap.wrap}>
                <Typography variant="caps">{t("scenario.inThisFight")}</Typography>
                <PendingShell pending={pending} firstLoad={shownRows == null}>
                  {masteryRows.length > 0 ? (
                    <EffectRows rows={masteryRows} settings={settings} onChange={onChange} />
                  ) : firstLoading ? null : (
                    <Typography variant="body">{t("scenario.noMasteryPicks")}</Typography>
                  )}
                </PendingShell>
              </Stack>
            )}
          </Stack>
        </Card>

        {/* Theorycraft lives HERE, not on an own tab:
            these cards show what applies today and what to try instead —
            one card per grant. */}
        <Card
          key="blessing"
          title={t("scenario.blessingHeading")}
          badge={<MetWornLine typeId={champ?.typeId} kind="blessing" />}
          tipWide
          tip={
            <Stack spacing={CONTROLS.gap.toolbar}>
              <TipContent
                lead={t("scenario.blessingLead")}
                points={[
                  t("scenario.blessingPointRank"),
                  t("scenario.blessingPointSwap"),
                  ...effectControlPoints(t),
                ]}
              />
              <EffectExamples />
            </Stack>
          }
        >
          {champ == null ? (
            <Typography variant="body">{t("scenario.pickChampionFirst")}</Typography>
          ) : (
            <Stack spacing={CONTROLS.gap.toolbar}>
              <GrantPicker
                label="grant.blessingMid"
                choices={blessingChoices}
                worn={wornBlessing}
                value={settings.blessingId}
                // Restoring the equipped blessing restores her rank with
                // it — the rank is a reading of the pick.
                onChange={(next) =>
                  onChange({
                    ...settings,
                    blessingId: next,
                    blessingGrade: next == null ? null : settings.blessingGrade,
                  })
                }
                alsoChanged={blessingReranked}
                noteOverride={
                  blessingReranked
                    ? t("grant.blessingReranked", { rank: settings.blessingGrade ?? 0 })
                    : undefined
                }
                // The rank's lines at the SCORED rank — the worn choice
                // values hers, which a re-rank leaves behind.
                detailOverride={
                  scoredBlessingInfo ? blessingBody(scoredBlessingGrade, champ.rarityId) : undefined
                }
              />
              {/* The awakening rank the blessing is scored at — its stat
                  lines and its effect follow it, so "what if I awakened her
                  further" is one number. */}
              {scoredBlessingId > 0 && (
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  <Typography variant="body">{t("grant.awakeningRank")}</Typography>
                  <NumField
                    value={settings.blessingGrade}
                    placeholder={String(champ.blessingGrade)}
                    min={0}
                    max={AWAKENING_MAX_GRADE}
                    onChange={(v) => onChange({ ...settings, blessingGrade: wholeOrNull(v) })}
                  />
                </Stack>
              )}
              {/* The effect rows weigh the PRIMARY pick. With no blessing
                  scored the row above already says so — a second sentence
                  repeating it read as two answers to one question, so only a
                  scored blessing with nothing to weigh gets a note here. */}
              <PendingShell pending={pending} firstLoad={shownRows == null}>
                {blessingRows.length > 0 ? (
                  <EffectRows
                    rows={blessingRows}
                    settings={settings}
                    onChange={onChange}
                    describe={() => scoredBlessingInfo?.description}
                    bare
                  />
                ) : !firstLoading && scoredBlessingId > 0 ? (
                  <Typography variant="body">{t("scenario.grantNoCombatEffect")}</Typography>
                ) : null}
              </PendingShell>
            </Stack>
          )}
        </Card>

        <Card
          key="relic"
          title={t("scenario.relicHeading")}
          badge={<MetWornLine typeId={champ?.typeId} kind="relic" />}
          tipWide
          tip={
            <Stack spacing={CONTROLS.gap.toolbar}>
              <TipContent
                lead={t("scenario.relicLead")}
                points={[
                  t("scenario.relicPointStats"),
                  t("scenario.relicPointSwap"),
                  t("scenario.relicPointGemstones"),
                  ...effectControlPoints(t),
                ]}
              />
              <EffectExamples />
            </Stack>
          }
        >
          {champ == null ? (
            <Typography variant="body">{t("scenario.pickChampionFirst")}</Typography>
          ) : (
            <Stack spacing={CONTROLS.gap.toolbar}>
              <GrantPicker
                label="grant.relicMid"
                choices={relicChoices}
                worn={wornRelicChoice}
                value={settings.relicId}
                // Restoring the equipped relic restores its level with it:
                // the level is a reading of the pick, not a setting of its
                // own.
                onChange={(next) =>
                  onChange({
                    ...settings,
                    relicId: next,
                    relicLevel: next == null ? null : settings.relicLevel,
                    // The slots belong to the relic: a new one starts as worn.
                    stonePicks: null,
                  })
                }
                alsoChanged={relicRelevelled}
                noteOverride={
                  relicRelevelled
                    ? t("grant.relicRelevelled", { level: settings.relicLevel ?? 0 })
                    : undefined
                }
                detailOverride={
                  scoredRelic ? relicBody(scoredRelic.info, scoredRelic.level) : undefined
                }
              />
              {/* The level the scored relic's stat lines are read at — a
                  relic's stats are worth what its level says, so two copies
                  of a champion can be scored with the same relic at the same
                  level. Empty = the default the row shows. */}
              {scoredRelic && (
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  <Typography variant="body">{t("grant.relicLevel")}</Typography>
                  <NumField
                    value={settings.relicLevel}
                    placeholder={String(scoredRelic.level)}
                    min={0}
                    max={RELIC_MAX_LEVEL}
                    onChange={(v) => onChange({ ...settings, relicLevel: wholeOrNull(v) })}
                  />
                  {/* The relic level steps the grant's own level — the rows
                      below read at it, so it is named where the level is
                      set. */}
                  <Typography variant="hint">
                    {t("grant.relicSkillLevel", { level: relicSkillLevel(scoredRelic.level) })}
                  </Typography>
                </Stack>
              )}
              {/* Same loading rule as the blessing card — the two used to
                  disagree (blessing showed the placeholder unconditionally,
                  relic gated it behind the pick), which is exactly the kind
                  of difference that makes two cards read as one broken. The
                  rows are the SCORED relic's: the equipped one's too, now
                  that the sync reads it, read at the skill level its relic
                  level maps to. */}
              {scoredRelic == null ? null : (
                <PendingShell pending={pending} firstLoad={shownRows == null}>
                  {relicRows.length > 0 ? (
                    <EffectRows
                      rows={relicRows}
                      settings={settings}
                      onChange={onChange}
                      describe={() => scoredRelic.info.description}
                      bare
                    />
                  ) : firstLoading ? null : (
                    <Typography variant="body">{t("scenario.grantNoCombatEffect")}</Typography>
                  )}
                </PendingShell>
              )}
              {scoredRelic && (
                <GemstoneSection
                  settings={settings}
                  onChange={onChange}
                  champ={champ}
                  roster={leaderPick?.data.champions ?? []}
                  rows={stoneRows}
                  pending={pending}
                  firstLoad={shownRows == null}
                />
              )}
            </Stack>
          )}
        </Card>

        <AuraAreaCard
          key="aura"
          settings={settings}
          onChange={onChange}
          areaBonusLevels={areaBonusLevels}
          badge={auraLink}
          readOnly={auraLinked}
          linked={auraLinked}
          leaderPick={leaderPick}
          teamLeader={teamLeader}
          // WHO the aura lands on, which is what decides whether a scoped
          // clause reaches her at all. Her affinity and faction come from the
          // corpus row, the same door every other identity fact uses.
          recipient={
            champ
              ? {
                  affinity: heroOf(champ.typeId)?.affinity ?? null,
                  faction: heroOf(champ.typeId)?.faction ?? null,
                }
              : null
          }
        />

        <EnemyCard
          key="enemy"
          settings={settings}
          set={set}
          heroOf={heroOf}
          badge={enemyLink}
          readOnly={enemyLinked}
          linked={enemyLinked}
        />
      </CardGrid>
    </Stack>
  );
}

/** The ENEMY card — the Scenario tab's own, extracted whole so Team mode can
 *  host the very same card for a team's shared fight
 *  ("use the same card we already have"). `set` is the host's one mutation
 *  door; the card reads and writes `settings.damage.enemy` and the stage
 *  slice of `settings.context`, nothing else. */
export function EnemyCard({
  settings,
  set: setRaw,
  heroOf,
  badge,
  readOnly,
  linked,
}: {
  settings: OptimizerSettings;
  set: (mut: (s: OptimizerSettings) => void) => void;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The team link — see `AuraAreaCard`'s. */
  badge?: ReactNode;
  /** True = linked, so read-only — see `AuraAreaCard`'s. */
  readOnly?: boolean;
  /** The card is the team's (a member's linked card): it collapses to a
   *  line saying so. A locked team's card is `readOnly` and stays open. */
  linked?: boolean;
}) {
  // The door's own guard, behind the disabled fieldset — see `AuraAreaCard`.
  const set = (mut: (s: OptimizerSettings) => void) => {
    if (readOnly) return;
    setRaw(mut);
  };
  const { config: enemyCfg } = useApp();
  /** The configured starting enemy — what "clear", a named enemy and a
   *  blanked field all fall back to, so no field can quietly revert to a
   *  number the user never set. */
  const start = enemyDefaults(enemyCfg);
  /** The NUMBERS enemies the row offers as chips. A starred fight is a
   *  place, and lives in the row's Pick… menu with the other places. */
  const offered = visibleNamedEnemies(enemyCfg).filter((e) => e.numbers != null);
  /** A stat row's label, in that stat's own colour — the same palette every
   *  stat VALUE in the app is drawn in. The card is a
   *  column of numbers whose only distinguishing mark is the word beside
   *  them, so colouring the word is what lets DEF be found without reading.
   *
   *  Spreads `label` + `labelColor` onto the row rather than handing it a
   *  coloured node: `FieldRow`'s ellipsis-unroll `title` only survives a
   *  STRING label. The colour comes from `solverAxisColor` — the one palette
   *  — so it cannot drift into a second table of stat colours here. Rows that name no stat (Level, Fought in,
   *  the two shares below DEF) keep the default ink: colouring them would
   *  claim an axis they do not have. */
  const statLabel = (axis: number, text: string) => ({
    label: text,
    labelColor: solverAxisColor(axis),
  });
  /** A row's hover that names a stat: the name in its colour, the row's own word. */
  const statTip = (key: I18nKey, axis: number, word: I18nKey) =>
    tNodes(
      t,
      key,
      { stats: t("optimizer.tabStats") },
      { stat: <StatName axis={axis} name={t(word)} /> },
    );
  /** WHICH named enemy the card currently states — the pressed chip, by id
   *  (`enemy.source`). A HIDDEN enemy can be the active one — the read-back
   *  searches all of them on purpose — and then no chip presses, which is
   *  right: the row only shows what it offers. `edited` says whether the
   *  numbers still match what filled them; the chip stays pressed either way
   *  and re-pressing it refills. */
  const active = activeNamedEnemy(enemyCfg, settings);
  const edited = enemyEdited(enemyCfg, settings);
  /**
   * Which UNIT the max-HP cap row is being edited in. Sticky, and deliberately
   * NOT derived from `maxHpCapFlat != null`: the row's own tip invites the
   * user to "empty the field for a boss that does not cap at all", and an
   * emptied flat field is exactly `null` — so a derived toggle flips itself
   * back to "% of MAX HP" the instant the user clears it, swapping the input
   * out from under the cursor and re-showing a percentage they did not ask
   * for. `null` means "follow the value", which is what a stage pick, a kind
   * change or a card reset should do; the toggle and an empty field pin it.
   */
  const t = useT();
  const [capUnit, setCapUnit] = useState<"pct" | "flat" | null>(null);
  /** Put the whole Enemy card back to its configured defaults, then a NUMBERS
   *  enemy on top — "Clear" with null, a chip with
   *  one. The Stats tab's menu runs the very same mutation. */
  const resetEnemy = (named: NamedEnemy | null) => {
    aimNamedEnemy(set, start, named, heroOf);
    // The card is being re-aimed wholesale, so the cap row's unit follows the
    // new value rather than a unit the user pinned for the old fight.
    setCapUnit(null);
  };
  const enemy = settings.damage.enemy;
  const capIsFlat = capUnit == null ? enemy.maxHpCapFlat != null : capUnit === "flat";
  const place = enemy.place;
  const source = enemy.source;
  const who = source?.t === "stage" ? source.who : null;
  /** A stage pick from the row — Pick…, a starred fight or a double-clicked
   *  champion: the whole stage or one champion on it, through the one door. */
  const aimStage = (pick: StagePick) => {
    set((s) => applyStagePick(s, pick));
    // The pick states its own unit for the cap — a definite answer, so any
    // sticky override from hand-editing is released.
    setCapUnit(null);
  };
  return (
    <Card
      title={t("enemy.title")}
      badge={badge}
      readOnly={readOnly}
      folded={linked ? t("optimizer.usesTeams") : undefined}
      tip={
        <TipContent
          lead={t("enemy.lead")}
          points={[
            t("enemy.pointPlace", { area: t("area.label") }),
            t("enemy.pointTeam"),
            t("enemy.pointEdit"),
          ]}
        />
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {/* ONE chip row: the stage beside the named numbers enemies (for the optimizer every kind but a picked
                stage is the same thing — numbers, no line-up — so the kinds
                are not offered here; the Teams page's Purpose card has them).
                The pressed chip is what filled the card: the stage (with the
                champion on it when one was double-clicked, and "(edited)"
                once a number was typed over), a numbers enemy, or the battle
                the card was seeded from. A numbers enemy leaves the place
                alone — the stage chip keeps naming it, unpressed. Pressing a
                pressed chip refills it, which is also the way back after
                editing a field by hand — and the way back to the defaults:
                the configured default enemy's chip IS the reset, so there is
                no Clear (ONE line, and the numbers
                chips are the fixed part of it; the stage chip is what gives
                way and ellipses). */}
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
          <StageChip
            place={place}
            champion={
              who == null ? null : stageChampName(t, who.heroTypeId, heroOf(who.heroTypeId)?.name)
            }
            edited={source?.t === "stage" && edited}
            selected={source?.t === "stage"}
            disabled={readOnly}
            onStage={aimStage}
            heroOf={heroOf}
          />
          {offered.map((named) => (
            <ToggleButton
              key={named.id}
              value={named.id}
              // NOT a toggle-off: an enemy is a choice among several, not
              // a flag, and there is no "no enemy" state to fall back to
              // — clicking the pressed one re-applies it, which is also
              // the way back after editing a field by hand.
              selected={active?.id === named.id}
              onChange={() => resetEnemy(named)}
            >
              {active?.id === named.id && edited
                ? nameMarks(t("enemy.editedLabel", { name: markName(named.label) }))
                : named.label}
            </ToggleButton>
          ))}
          {/* The archive seed's fill is not a chip anyone can press into
                  being — it names itself only while it is what the card
                  states, so the row never claims a fight it cannot re-fill. */}
          {source?.t === "battle" && (
            <ToggleButton value="battle" selected>
              {edited
                ? t("enemy.editedLabel", { name: t("stats.lastBattle") })
                : t("stats.lastBattle")}
            </ToggleButton>
          )}
        </Stack>
        {/* The rows Settings' "Common enemies" table ALSO states come first,
                in its order — HP, DEF, ATK, SPD, RES, ACC, Level — and this
                card's own extras follow. The two
                surfaces describe the same fight, so the half they share reads
                identically on both and only the difference is somewhere new.

                DEF before ATK, unlike the champion-stat order (`STAT_ORDER`):
                against an enemy, HP and DEF are the pair that decides gear
                value and ATK is what it hits back with, so every enemy surface
                groups the first two (`ENEMY_SHEET_AXES`, the Stats column's
                target row). Level goes last of the shared block — it is not a
                stat, it scales them. */}
        <FieldRow {...statLabel(HP_AXIS, t("enemy.hp"))}>
          <NumField
            width={110}
            value={enemy.hp}
            min={1}
            onChange={(v) => set((s) => (s.damage.enemy.hp = v ?? start.hp))}
          />
        </FieldRow>
        <FieldRow
          {...statLabel(DEF_AXIS, t("enemy.def"))}
          tip={statTip("enemy.defTip", DEF_AXIS, "enemy.def")}
        >
          <NumField
            width={80}
            value={enemy.def}
            onChange={(v) => set((s) => (s.damage.enemy.def = v ?? start.def))}
          />
        </FieldRow>
        <FieldRow
          {...statLabel(ATK_AXIS, t("enemy.atk"))}
          tip={statTip("enemy.atkTip", ATK_AXIS, "enemy.atk")}
        >
          <NumField
            width={80}
            value={enemy.atk}
            onChange={(v) => set((s) => (s.damage.enemy.atk = Math.max(0, v ?? 0)))}
          />
        </FieldRow>
        {/* The target's own SPD / RES / ACC.
                They state what the enemy IS — the Stats column turns them
                into the speed and accuracy WE need when it is clicked, and
                nothing here ever writes our own minima. 0 = not stated. */}
        <FieldRow
          {...statLabel(SPD_AXIS, t("enemy.spd"))}
          tip={t("enemy.spdTip", { stats: t("optimizer.tabStats") })}
        >
          <NumField
            width={80}
            value={enemy.spd}
            onChange={(v) => set((s) => (s.damage.enemy.spd = Math.max(0, v ?? 0)))}
          />
        </FieldRow>
        <FieldRow
          {...statLabel(RES_AXIS, t("enemy.res"))}
          tip={statTip("enemy.resTip", ACC_AXIS, "enemy.acc")}
        >
          <NumField
            width={80}
            value={enemy.res}
            onChange={(v) => set((s) => (s.damage.enemy.res = Math.max(0, v ?? 0)))}
          />
        </FieldRow>
        <FieldRow
          {...statLabel(ACC_AXIS, t("enemy.acc"))}
          tip={statTip("enemy.accTip", RES_AXIS, "enemy.res")}
        >
          <NumField
            width={80}
            value={enemy.acc}
            onChange={(v) => set((s) => (s.damage.enemy.acc = Math.max(0, v ?? 0)))}
          />
        </FieldRow>
        <FieldRow label={t("enemy.level")}>
          <NumField
            width={64}
            value={enemy.level}
            min={1}
            onChange={(v) => set((s) => (s.damage.enemy.level = Math.round(v ?? start.level)))}
          />
        </FieldRow>
        {/* eHP against THIS attacker (the old gated "Survival" row, live): the enemy's own Ignore DEF discounts our DEF
                in every eHP number — Current, Reachable, a build's column —
                and the Own champion card's DEF and Weaken/Strengthen picks
                ride along (Rust `Settings::ehp_def_scale` / `ehp_taken_mult`,
                display twin `scenarioEhp`). */}
        <FieldRow
          label={t("enemy.ignoreDef")}
          tip={
            <TipContent
              lead={t("enemy.ignoreDefLead")}
              points={[t("enemy.ignoreDefPointSets"), t("enemy.ignoreDefPointLowers")]}
            />
          }
        >
          <NumField
            width={64}
            percent
            percentDecimals={0}
            value={enemy.ignoreDef}
            onChange={(v) =>
              set((s) => (s.damage.enemy.ignoreDef = Math.min(1, Math.max(0, v ?? 0))))
            }
          />
          <Typography variant="body">%</Typography>
        </FieldRow>
        <FieldRow label={t("enemy.kind")} tip={t("enemy.kindTip")}>
          {/* Exclusive, and never empty: pressing the
                  lit choice keeps it — a scenario always fights some kind. */}
          <ValueRow
            bare
            label={t("enemy.kind")}
            value={enemy.kind}
            onChange={(v) =>
              set((s) => {
                s.damage.enemy.kind = v;
                // The Cruelty ceiling follows the target: a boss stops
                // the shred at 20%.
                s.damage.enemy.cruelty = Math.min(
                  s.damage.enemy.cruelty,
                  crueltyCap(s.damage.enemy.kind),
                );
                // So does the enemy-MAX-HP cap: only bosses carry the
                // passive, so picking a kind re-fills its default and
                // picking away from a boss clears it.
                s.damage.enemy.maxHpCap = maxHpCapDefault(s.damage.enemy.kind);
                // The absolute cap is a NAMED boss's number, so no kind
                // implies one: changing the kind by hand drops it, and
                // only a stage pick can put one back.
                s.damage.enemy.maxHpCapFlat = null;
                s.damage.enemy.maxHpCapFlatIsInitial = false;
                // …and that is a definite answer about the unit too, so
                // release any sticky override and let the row follow the
                // value again.
                setCapUnit(null);
              })
            }
            options={ENEMY_KINDS.map((kind) => ({ value: kind, label: enemyKindLabel(kind, t) }))}
          />
        </FieldRow>
        {/* Bosses cap damage that scales on THEIR OWN max HP — the one
                thing gear cannot out-scale, so a run aimed at a boss with a
                Coldheart-style skill is only honest with it set. Boss-only:
                wave enemies and PvP champions carry no such passive, which
                is why the row hides for them. */}
        {enemy.kind === "boss" && (
          <FieldRow
            label={t("enemy.maxHpCap")}
            tip={
              <TipContent
                lead={t("enemy.maxHpCapLead")}
                points={[
                  t("enemy.maxHpCapPointPct", { pct: t("enemy.pctOfMaxHp") }),
                  t("enemy.maxHpCapPointFlat", { flat: t("enemy.flatHp") }),
                  t("enemy.maxHpCapPointOnly"),
                  t("enemy.maxHpCapPointZero"),
                ]}
              />
            }
          >
            {capIsFlat ? (
              <NumField
                width={110}
                value={enemy.maxHpCapFlat}
                placeholder={t("field.noLimit")}
                onChange={(v) => {
                  // Emptying the field is a real answer ("does not cap"),
                  // so hold the unit while it is empty rather than letting
                  // the row swap itself back to a percentage.
                  setCapUnit("flat");
                  set((s) => {
                    s.damage.enemy.maxHpCapFlat = v == null ? null : Math.max(0, v);
                    // Hand-typed, so it is no longer the picked boss's passive
                    // and must not keep that passive's binding point.
                    s.damage.enemy.maxHpCapFlatIsInitial = false;
                  });
                }}
              />
            ) : (
              <NumField
                width={64}
                percent
                percentDecimals={0}
                value={enemy.maxHpCap}
                placeholder={t("field.noLimit")}
                onChange={(v) =>
                  set(
                    (s) =>
                      (s.damage.enemy.maxHpCap = v == null ? null : Math.min(1, Math.max(0, v))),
                  )
                }
              />
            )}
            {/* Exclusive unit group, the same shape as "Shield at cast":
                    a boss states its ceiling in ONE unit, so the two values
                    never coexist — switching clears the other. */}
            <ValueRow
              bare
              label={t("enemy.maxHpCap")}
              value={capIsFlat ? "flat" : "pct"}
              // Pressed again, the number is still the user's own.
              onRepress={() => set((s) => (s.damage.enemy.maxHpCapFlatIsInitial = false))}
              onChange={(v) => {
                setCapUnit(v);
                set((s) => {
                  // A hand-set number is nobody's named passive, so it never
                  // binds in formula space: only a stage pick can say that.
                  s.damage.enemy.maxHpCapFlatIsInitial = false;
                  if (v === "pct") {
                    s.damage.enemy.maxHpCapFlat = null;
                    // Switching back must land on a SHARE, not on an
                    // empty field: the flat number was in the other unit
                    // and cannot carry across, so the kind's default is
                    // what "% of MAX HP" means here.
                    if (s.damage.enemy.maxHpCap == null)
                      s.damage.enemy.maxHpCap = maxHpCapDefault(s.damage.enemy.kind);
                  } else {
                    s.damage.enemy.maxHpCap = null;
                    if (s.damage.enemy.maxHpCapFlat == null)
                      s.damage.enemy.maxHpCapFlat = DEFAULT_FLAT_MAX_HP_CAP;
                  }
                });
              }}
              options={[
                { value: "pct", label: t("enemy.pctOfMaxHp") },
                { value: "flat", label: t("enemy.flatHp") },
              ]}
            />
          </FieldRow>
        )}
        {/* …and here the rows the table has no column for: a fight in
                PROGRESS. The table describes an enemy as it is met; these
                three say how far into the fight the estimate is taken, which
                is a per-champion question and not part of naming an enemy. */}
        <FieldRow label={t("enemy.hpAtCast")} tip={t("enemy.hpAtCastTip")}>
          <NumField
            width={64}
            percent
            percentDecimals={0}
            value={enemy.hpFrac}
            onChange={(v) =>
              set((s) => (s.damage.enemy.hpFrac = Math.min(1, Math.max(MIN_HP_FRAC, v ?? 1))))
            }
          />
          <Typography variant="body">%</Typography>
        </FieldRow>
        {/* The three DEF reductions the game keeps apart (measured live,
                `combat-rules.md`): the Decrease DEF debuff is a
                chip in Effects below; DEF destruction and the Cruelty shred
                never show as effects, so they are their own knobs here. All
                three are shares of the base DEF that ADD UP — Rust
                `UiEnemy::live_def`. */}
        <FieldRow
          label={t("enemy.defDestroyed")}
          tip={
            <TipContent
              lead={t("enemy.defDestroyedLead")}
              points={[t("enemy.defDestroyedPointShare"), t("enemy.defDestroyedPointAdds")]}
            />
          }
        >
          <NumField
            width={64}
            percent
            percentDecimals={0}
            value={enemy.defDestroyed}
            onChange={(v) =>
              set((s) => (s.damage.enemy.defDestroyed = Math.min(1, Math.max(0, v ?? 0))))
            }
          />
          <Typography variant="body">%</Typography>
        </FieldRow>
        <FieldRow
          label={t("enemy.cruelty")}
          tip={
            <TipContent
              lead={t("enemy.crueltyLead")}
              points={[
                t("enemy.crueltyPointPerHit"),
                t("enemy.crueltyPointCap", {
                  pct: Math.round(crueltyCap(enemy.kind) * 100),
                  target: t(
                    enemy.kind === "boss" ? "enemy.crueltyOnBossMid" : "enemy.crueltyOnThisMid",
                  ),
                }),
              ]}
            />
          }
        >
          <NumField
            width={64}
            percent
            percentDecimals={0}
            value={enemy.cruelty}
            onChange={(v) =>
              set(
                (s) =>
                  (s.damage.enemy.cruelty = Math.min(
                    crueltyCap(s.damage.enemy.kind),
                    Math.max(0, v ?? 0),
                  )),
              )
            }
          />
          <Typography variant="body">%</Typography>
        </FieldRow>
        <FieldRow label={t("enemy.foughtIn")} tip={t("enemy.foughtInTip")}>
          {/* Dungeon is ORTHOGONAL to the target (a dungeon boss is
                  both), so it is its own toggle, not a fourth target. It
                  FOLLOWS THE PLACE while one
                  is set: `setPlace` answers it from
                  the region, so the toggle is live only at Nowhere. */}
          {(() => {
            const placed = enemy.place != null;
            // A flag of the scenario: a switch with its word.
            const group = (
              <FormControlLabel
                disabled={placed}
                control={
                  <Switch
                    checked={enemy.dungeon}
                    onChange={(e) => set((s) => (s.damage.enemy.dungeon = e.target.checked))}
                  />
                }
                label={t("enemy.dungeon")}
              />
            );
            // A disabled button swallows its own hover — the span anchor
            // is what carries the explanation.
            const why = placed ? t("enemy.dungeonFollowsPlace") : null;
            return why != null ? (
              <Explainer tip={why} wrap>
                {group}
              </Explainer>
            ) : (
              group
            );
          })()}
        </FieldRow>
        {/* Who its hits land on — what the champion's cuts against hits on
            the whole team read. */}
        <FieldRow label={t("enemy.hits")} tip={t("enemy.hitsTip")}>
          <ValueRow
            bare
            label={t("enemy.hits")}
            value={enemy.hitsAoe ? "aoe" : "single"}
            onChange={(v) => set((s) => (s.damage.enemy.hitsAoe = v === "aoe"))}
            options={[
              { value: "single", label: t("enemy.hitsSingle") },
              { value: "aoe", label: t("enemy.hitsAoe") },
            ]}
          />
        </FieldRow>
        {/* LIVE: the enemy's buffs/debuffs — DEF
                and ATK ones fold into the compile exactly (as shares of the
                base sheet, summed with the DEF rows above), Weaken and
                Strengthen scale the whole form. */}
        <StatusEffectsRow
          side="enemy"
          picks={settings.damage.enemyEffects}
          onChange={(next) => set((s) => (s.damage.enemyEffects = next))}
        />
        <FieldRow label={t("enemy.carrying")} tip={t("enemy.carryingTip")}>
          {/* Field + its caption are ONE unit — the row may only wrap
                  between the pairs. */}
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.enemyBuffs}
              placeholder={String(pickedKindCount(settings.damage.enemyEffects, "buff"))}
              onChange={(v) => set((s) => (s.damage.counts.enemyBuffs = v))}
            />
            <Typography variant="body">{t("enemy.buffs")}</Typography>
          </Stack>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.enemyDebuffs}
              placeholder={String(pickedKindCount(settings.damage.enemyEffects, "debuff"))}
              onChange={(v) => set((s) => (s.damage.counts.enemyDebuffs = v))}
            />
            <Typography variant="body">{t("enemy.debuffs")}</Typography>
          </Stack>
        </FieldRow>
        <FieldRow label={t("enemy.enemiesAlive")} tip={t("enemy.enemiesAliveTip")}>
          <NumField
            width={56}
            min={1}
            value={settings.damage.counts.aliveEnemies}
            placeholder={String(DEFAULT_BOARD.aliveEnemies)}
            onChange={(v) => set((s) => (s.damage.counts.aliveEnemies = v))}
          />
        </FieldRow>
        <FieldRow label={t("enemy.hitsSoFar")} tip={t("enemy.hitsSoFarTip")}>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.hitsOnTarget}
              placeholder="0"
              onChange={(v) => set((s) => (s.damage.counts.hitsOnTarget = v))}
            />
            <Typography variant="body">{t("enemy.hitsLanded")}</Typography>
          </Stack>
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
            <NumField
              width={56}
              value={settings.damage.counts.hitsTaken}
              placeholder="0"
              onChange={(v) => set((s) => (s.damage.counts.hitsTaken = v))}
            />
            <Typography variant="body">{t("enemy.hitsTaken")}</Typography>
          </Stack>
        </FieldRow>
      </Stack>
    </Card>
  );
}

/** Glyph theorycraft: one floor per GLYPHABLE
 *  substat kind — HP/ATK/DEF in both roll variants, SPD/RES/ACC (crit
 *  substats take no glyphs, so no crit rows). Empty = the real glyphs
 *  apply; a value scores every matching substat as glyphed to at least it;
 *  exact scores exactly it (0 + exact strips the kind's glyphs). Exact ticks
 *  on its own — with no value it means exactly 0, so
 *  ticking it fills 0 in. Each row carries its own reset; the tab reset
 *  clears them all. */
/** The GLYPH FLOORS card, on the Slots tab (once its own tab). */
export function GlyphFloorsCard({
  settings,
  set,
}: {
  settings: OptimizerSettings;
  set: (mut: (s: OptimizerSettings) => void) => void;
}) {
  const t = useT();
  const floorOf = (key: string) => settings.glyphs[key] ?? { value: null, exact: false };
  const touched = (key: string) => key in settings.glyphs;
  // "All exact" covers EVERY stat, not only the filled ones:
  // exact with no value means "strip the glyphs", which is a
  // real thing to ask of the whole sheet, and a button named "all" that
  // silently skipped the empty rows left them saying the opposite.
  const allExact = GLYPH_KEYS.every((k) => floorOf(k).exact);
  return (
    <Card
      title={t("glyphs.title")}
      // The all-exact toggle rides the card header.
      badge={
        <>
          {/* A TOGGLE, and only ever disabled with nothing to act on.
                  It used to grey out once every
                  filled stat was exact, which reads as broken: the button and
                  the state it would produce look identical, so there is no
                  telling "already done" from "not working". Pressing it again
                  now takes them all back to floors, which is the move a user
                  who just pressed it actually wants. */}
          <Explainer tip={allExact ? t("glyphs.allFloorsTip") : t("glyphs.allExactTip")} wrap>
            <Button
              onClick={() =>
                set((s) => {
                  const on = !allExact;
                  for (const key of GLYPH_KEYS) {
                    // Exactly what a row's own toggle does, nine times:
                    // ticking with no value fills 0 in (exact + empty =
                    // strip), and unticking an untouched row leaves
                    // nothing behind rather than writing an empty floor.
                    const f = s.glyphs[key];
                    if (on) s.glyphs[key] = { value: f?.value ?? 0, exact: true };
                    // Coming BACK, a stat left at 0 is cleared outright:
                    // "at least 0" constrains
                    // nothing, and the 0 was ours — filled in by the tick
                    // above, not typed. Leaving it behind would mark the
                    // row touched for a floor that says nothing, so the
                    // round trip lands where it started. A floor someone
                    // TYPED survives; only its exactness comes off.
                    else if (f?.value === 0) delete s.glyphs[key];
                    else if (f) f.exact = false;
                  }
                })
              }
            >
              {t(allExact ? "glyphs.allFloors" : "glyphs.allExact")}
            </Button>
          </Explainer>
        </>
      }
      tip={
        <TipContent
          points={[
            t("glyphs.pointEmpty"),
            t("glyphs.pointValue"),
            t("glyphs.pointExact", { exact: t("glyphs.exact") }),
          ]}
          note={t("glyphs.note")}
        />
      }
    >
      {/* In a lane too narrow for a row on
          one line, the tracks give — never the Exact onto a line of its own. */}
      <Stack
        spacing={CONTROLS.gap.toolbar}
        sx={{
          containerType: "inline-size",
          [`@container (max-width: ${CONTROLS.layout.glyphRowW}px)`]: {
            "& [data-banded-track]": { width: CONTROLS.layout.glyphTrackW },
          },
        }}
      >
        {GLYPH_KEYS.map((key) => {
          const cfg = floorOf(key);
          const band = glyphBand(key);
          const pct = key.endsWith(":pct");
          // Display units: percent kinds show ×100 with a % suffix.
          const fmt = (v: number) => fmtVariantValue(key, v);
          // A glyph value is always a whole step of its kind — 1% for
          // percent kinds, 25 for flat HP, 1 for the other flats — so the
          // readout is a real number field stepping by exactly that.
          // Percent kinds are STORED as fractions but edited as whole
          // percent points: converting only at the edges keeps a typed
          // value bit-identical to the same value dragged on the slider
          // (rounding against a 0.01 step yields 0.35000000000000003).
          const step = glyphStep(key);
          const toDisplay = (v: number) => (pct ? Math.round(v * 1000) / 10 : v);
          const fromDisplay = (n: number) => (pct ? n / 100 : n);
          return (
            <FieldRow
              key={key}
              label={<MainName mainKey={key} />}
              // A stat name is two to six characters, so the shared
              // one-third ratio left a gap about the width of the name
              // again before the slider began.
              labelWidth={CONTROLS.fieldRow.labelStatW}
            >
              <Explainer
                tip={
                  band
                    ? t("glyphs.bandTip", {
                        normal: fmt(band.normalMax),
                        rare: fmt(band.realMax),
                      })
                    : ""
                }
                wrap
              >
                <BandedSlider
                  value={cfg.value}
                  max={band?.realMax ?? 0}
                  bandMax={band?.normalMax ?? 0}
                  step={step}
                  fmt={fmt}
                  toDisplay={toDisplay}
                  fromDisplay={fromDisplay}
                  displayStep={pct ? 1 : step}
                  unit={pct ? "%" : undefined}
                  onChange={(v) =>
                    set((s) => {
                      // Clearing: drop the row unless exact still holds
                      // it (exact + empty = strip, value 0).
                      if (v == null) {
                        if (cfg.exact) s.glyphs[key] = { value: 0, exact: true };
                        else delete s.glyphs[key];
                      } else {
                        s.glyphs[key] = { value: v, exact: cfg.exact };
                      }
                    })
                  }
                />
              </Explainer>
              {/* Exact ticks with no value — it then means exactly 0
                      (strip the glyphs), so ticking fills 0 in. */}
              <ToggleButton
                value="exact"
                selected={cfg.exact}
                onChange={() =>
                  set((s) => {
                    const on = !cfg.exact;
                    s.glyphs[key] = {
                      value: on ? (cfg.value ?? 0) : cfg.value,
                      exact: on,
                    };
                  })
                }
              >
                {t("glyphs.exact")}
              </ToggleButton>
              {/* Per-row reset: reserved slot so
                      untouched rows don't shift — only a touched row's button
                      is live. */}
              <Box sx={{ visibility: touched(key) ? "visible" : "hidden" }}>
                <IconLabel label={t("glyphs.clearFloor")}>
                  <IconButton
                    aria-label={t("glyphs.resetFloor")}
                    onClick={() => set((s) => delete s.glyphs[key])}
                  >
                    <RestartAltRounded fontSize="small" />
                  </IconButton>
                </IconLabel>
              </Box>
            </FieldRow>
          );
        })}
      </Stack>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Results tab
// ---------------------------------------------------------------------------

/** The settled share of the search space, as a share a person can act on.
 *  A hard run settles a FRACTION of a percent, and the usual one-decimal
 *  percent renders every one of those as "0.0%" — which reads as a bug, or
 *  worse, as nothing at all. So the small end keeps a significant digit
 *  ("0.04%"), and a share that rounds to 100% without being complete says
 *  "almost all" rather than claiming the whole space. */
function fmtCovered(t: TranslateFn, covered: number): string {
  const pct = Math.max(0, Math.min(1, covered)) * 100;
  if (pct === 0) return t("run.settledShareNoneMid");
  if (pct < 0.01) return t("run.settledShareUnderMid");
  if (pct >= 99.5) return t("run.settledShareAlmostAllMid");
  const digits = pct < 1 ? 2 : pct < 10 ? 1 : 0;
  return `${fixed(pct, digits)}%`;
}

/** The run's status, in the Builds card's title row (it used to be a band
 *  of its own above the card, and the first build sat a band lower).
 *
 *  ONE line, its SEVERITY the worst thing it has to say:
 *    1. the headline — the one sentence that decides the colour and the icon;
 *    2. the facts — the theorycraft badge, then the dot-separated facts,
 *       always `hint`, never able to raise the severity; none for a live run.
 *  A complete, caveat-free run says so in the calm success colour, so the
 *  common case is the same shape as every other. */
function RunStatus({
  builds,
  currentScore,
  complete,
  covered,
  stoppedConverged,
  live,
  crafted,
  ranAt,
  gearChangedMs,
  inputsMoved,
  settingsChanged,
  nameOf,
}: {
  builds: SolverBuild[];
  /** A champion by name, for the team bounds' facts. */
  nameOf: (heroId: number) => string;
  /** Current-gear score on the SAME scale as the builds (the function the
   *  search maximizes) — null when the run recorded none, and the headline
   *  then cannot say whether anything beat it. */
  currentScore: number | null;
  complete: boolean;
  covered: number;
  stoppedConverged: boolean;
  live: boolean;
  crafted: boolean;
  ranAt: RunProvenance | null;
  gearChangedMs: number | null;
  inputsMoved: boolean | null;
  settingsChanged: boolean;
}) {
  const t = useT();
  // ONE clock for the facts line (see `useNowMs`).
  const nowMs = useNowMs();
  // The run's own INPUTS moved: a candidate piece, the
  // champion's stats or the scoring — read off the run's digest, so gear
  // moving elsewhere in the vault, or this run's own build being put on,
  // does not count. A run with no digest (stored before it) falls back on
  // the vault's content tag: any gear change since. A plain sync counts in
  // neither: it re-reads the same account and changes nothing either reads.
  const gearMoved =
    !live &&
    (inputsMoved ??
      (gearChangedMs != null &&
        ranAt?.gearChangedMs != null &&
        gearChangedMs > ranAt.gearChangedMs));
  // One WHOLE sentence per case rather than clauses joined by "and": which
  // noun leads, how the verb agrees and where the conjunction sits are all
  // the translator's to decide, and a splice takes that away.
  const settingsMoved = !live && settingsChanged;

  // The facts: when the shown run finished and what it searched. A live run
  // and a result with no recorded provenance have none, and say nothing
  // rather than reserving an empty line.
  const facts: string[] = [];
  if (!live && ranAt?.finishedMs) {
    facts.push(t("run.ranAt", { when: savedLabel(t, ranAt.finishedMs, nowMs) }));
    if (ranAt.elapsedSeconds != null) facts.push(spanLabel(t, ranAt.elapsedSeconds * 1000));
    if (ranAt.poolPieces != null)
      facts.push(t("run.poolPieces", { count: grouped(ranAt.poolPieces) }));
    // The Min and Max her team-mates' relations came to, and from where.
    facts.push(...teamBoundFacts(t, ranAt.teamBounds, (axis) => solverAxisLabel(axis, t), nameOf));
  }

  // How much of the space a stopped run actually PROVED. Its builds are the
  // best of what it looked at, and on a hard search that can be a sliver —
  // so the share is a fact on the footnote line, and the caveat it implies
  // ("a better build may be outside what it looked at") is the line's hover.
  const settledShare = !complete && !live && Number.isFinite(covered);
  if (settledShare) facts.push(t("run.settledShare", { share: fmtCovered(t, covered) }));

  // The results no longer describe the account: the most actionable thing this
  // band can say, so it OUTRANKS whatever else the run has to report — a
  // cancelled or empty-result run is still stale, and the one sentence that
  // tells the user their builds no longer name pieces they own must not lose
  // to a lesser branch. "Re-run" names the Optimize button the user already
  // knows — it is not repeated as a control here.
  const staleLine =
    gearMoved && settingsMoved
      ? t("run.staleBoth")
      : gearMoved
        ? t("run.staleGear")
        : settingsMoved
          ? t("run.staleSettings")
          : null;
  // A cancelled run that is ALSO stale keeps its "cancelled" as a fact, since
  // the headline went to the staleness.
  if (staleLine && !live && !complete && !stoppedConverged) facts.push(t("run.factCancelled"));

  // Did the run actually beat the gear she is wearing? `currentScore` comes
  // from the very function the search maximizes, so the reference row and the
  // builds are the same number — the comparison the table already draws.
  // `beatsBaseline` owns it (and its slack), so this headline and the gain
  // the queue rail prints for the same run can never disagree. `null` when
  // there is nothing to compare, and the headline then keeps its old wording.
  const beatsWorn = beatsBaseline(builds, currentScore);

  // THE HEADLINE, worst-first. ONE sentence, always, never a second line:
  // the table under it must not move with every run. A complete,
  // caveat-free run says so in the calm success colour rather than saying
  // nothing.
  let severity: "warning" | "info" | "success";
  let headline: string;
  if (live) {
    severity = "info";
    headline = t(builds.length === 0 ? "run.searchingFirst" : "run.stillSearching");
  } else if (staleLine) {
    // Staleness OUTRANKS everything a finished run has to say, including
    // "no results": "these builds no longer name pieces you own" is the one
    // sentence the user has to act on, and a run that ranked nothing is just
    // as stale as one that ranked ten. It used to lose to the empty-result
    // branch above and vanish entirely.
    severity = "warning";
    headline = staleLine;
  } else if (builds.length === 0) {
    // Nothing ranked: the table below is the current gear alone, so the line
    // says what the single row IS rather than "no results".
    severity = "info";
    headline = t("run.noResultsYet");
  } else if (!complete && !stoppedConverged) {
    severity = "warning";
    headline = t("run.cancelled");
  } else if (beatsWorn === false) {
    // Nothing here beats the gear she is already wearing. Both endings used
    // to claim otherwise — "nothing better turned up" reads as "you are
    // already optimal" when the run simply did not reach past the reference
    // row, and "every combination searched" reads as a result. The reference
    // row is right there outranking every build, so the line must say what
    // the table shows.
    severity = "info";
    headline = t(complete ? "run.noneBeatWornComplete" : "run.noneBeatWorn");
  } else if (!complete) {
    // Converged: settling IS the outcome the user asked for by setting a
    // quiet stretch, so the voice stays calm. The share on the footnote line
    // supplies the caveat — the colour should not also call a normal ending
    // a problem. The quiet window is a SETTING (Settings → auto-finish), so
    // this must not name a duration.
    severity = "success";
    headline = t("run.converged");
  } else {
    severity = "success";
    headline = t("run.finished");
  }

  // The facts: the theorycraft badge, then the dot-separated facts, after
  // the headline (a live run has none), ellipsed past the width with the
  // whole of it in the hover.
  // The badge is `TheorycraftTag` — the SAME one the config list and the run
  // history draw, so a run reads the same wherever it is shown.
  const factLine = facts.join(t("run.factJoin"));
  const footnoteTip =
    factLine === "" ? null : (
      <TipContent lead={factLine} note={settledShare ? t("run.settledCaveat") : undefined} />
    );
  const Icon =
    severity === "warning"
      ? WarningAmberRounded
      : severity === "info"
        ? InfoOutlined
        : CheckCircleOutlineRounded;
  return (
    // At the title row's end, taking what the title leaves; too narrow for
    // the whole line it takes the next line (`Card`), and past that width
    // each part is ellipsed with its whole text in the hover.
    <Stack
      data-content-row=""
      data-run-status={severity}
      direction="row"
      sx={{
        flex: "1 1 auto",
        minWidth: 0,
        alignItems: "center",
        justifyContent: "flex-end",
        gap: CONTROLS.gap.wrap,
      }}
    >
      <Icon sx={{ color: `${severity}.main`, fontSize: CONTROLS.actionGlyph }} />
      {/* Both are `noWrap` with the sentence in a hover past the width: the
          title row's height is the fixed thing. */}
      <MeasuredHover label={headline}>
        <Typography variant="body" noWrap sx={{ minWidth: 0 }}>
          {headline}
        </Typography>
      </MeasuredHover>
      {crafted && <TheorycraftTag />}
      <Explainer tip={footnoteTip}>
        {/* The facts give way first: the headline is what decides. */}
        <Typography variant="hint" noWrap sx={{ minWidth: 0, flexShrink: 1000 }}>
          {factLine}
        </Typography>
      </Explainer>
    </Stack>
  );
}

/** `expanded` for the current-gear reference row. It sits ABOVE rank 1 and
 *  belongs to no ranking, so it cannot be an index into the build list —
 *  and every ranked index is >= 0, which leaves this free. */
const WORN_ROW = -1;
/** The team's saved gear, the second reference row. */
const SAVED_ROW = -2;
/** The team's saved gear as it stood before it was first saved over while
 *  she is queued, the third — only while it differs from the gear saved now. */
const SAVED_BEFORE_ROW = -3;

/** The gears a build is compared with: the glyph a ranked build equal to
 *  one wears, and the name of the row it has while no build equals it. */
const GEAR_REFS = [
  { key: WORN_ROW, Icon: CheckroomRounded, word: "stats.colCurrent" },
  { key: SAVED_ROW, Icon: SaveRounded, word: "teams.colSaved" },
  { key: SAVED_BEFORE_ROW, Icon: SaveOutlined, word: "results.colSavedBefore" },
] as const;
/** The rank's mark lanes: worn, and saved (now or before the run). */
const MARK_LANES: readonly (readonly number[])[] = [[WORN_ROW], [SAVED_ROW, SAVED_BEFORE_ROW]];
/** The first column's cells: no right padding. The score after it is
 *  right-aligned, and its own left padding is the gap, so a long name
 *  ("Gespeichert") does not push the table past its pane. */
const INDEX_CELL_SX = { pr: 0 } as const;
/** A cell whose number is still on its way. */
const PENDING = "…";
/** The Results table's measured slot kinds (`CONTROLS.resultsTable.samples`). */
const SLOT_KINDS = ["wide", "narrow", "pct", "ehp", "ignore", "damage"] as const;
type SlotKind = (typeof SLOT_KINDS)[number];
const NO_SLOTS = Object.fromEntries(SLOT_KINDS.map((k) => [k, [0, 0]])) as unknown as Record<
  SlotKind,
  [number, number]
>;
/** No build open: no pieces (one array, so the art fetch keys on it). */
const NO_PIECES: number[] = [];
/** A diff slot with nothing to say that still keeps its line. */
const BLANK_LINE = " ";

/** Her BUILDER — the first gear group entry containing her — or null. Every
 *  hold question is asked of that one entry: a free row reserves nothing, so
 *  it has no reserve to hold a build in, and in every later reserving entry
 *  she is built above and holds nothing there.
 *
 *  A helper rather than a hook so the dialogs' callbacks can use it too —
 *  they fire outside render, where a hook cannot be called. */
function reservingEntryOf(heroId: number | null | undefined, teams: Teams | null) {
  if (heroId == null) return null;
  // Her single row or the TEAM that fields her, whichever comes first — a
  // champion optimized AS PART OF A TEAM must find that team, or every mark
  // on her Results screen renders nothing.
  // She may be built in several gear groups; the first one in queue order is
  // the one her Results screen speaks for.
  return firstBuilderOf(heroId, queueSession.queue, teams);
}

/** The entry that FIELDS her, reserving or free — what the contested mark
 *  asks, since a FREE team's member is still held to her team-mates'
 *  winnings (the internal lock) and must see them marked. */
function fieldingEntryOf(heroId: number | null | undefined, teams: Teams | null) {
  if (heroId == null) return null;
  return (
    reservingEntryOf(heroId, teams) ??
    queueSession.queue.entries.find((e) => entryChampions(e, teams).includes(heroId)) ??
    null
  );
}

/** Hold this build for her, if she is reserving in the queue. The one door
 *  the automatic holds (equip, try-fitting) go through.
 *
 *  A TEAM MEMBER holds under `entryId:heroId`, which is the key the ledger
 *  has always used for one — so her hold sits beside her team-mates' rather
 *  than replacing the team's. */
function holdBuildFor(heroId: number, pieceIds: number[], teams: Teams | null): void {
  const entry = reservingEntryOf(heroId, teams);
  if (!entry) return;
  setHeldBuild(entry.id, pieceIds, entry.kind === "team" ? heroId : undefined);
}

/** THE HOLD PRESS — "this build is hers", in the row's first cell.
 *
 *  A RADIO, NOT A CHECKBOX (and the hover says so): the queue's reserve
 *  answers "which build is hers?", which has one answer, so holding a second
 *  build releases the first. That is the same shape as the one builder a
 *  champion has in the queue, not a new invariant.
 *
 *  Never disabled, the way nothing in the run rail is: a press whose moment
 *  has not come says what the state IS. A champion who is not in the queue,
 *  or who is in it running free, gets the reason in the hover instead of a
 *  grey glyph that explains nothing. */
function HoldMark({
  champ,
  build,
  siblings,
  data,
}: {
  champ: UiChampion | null;
  build: SolverBuild;
  /** Every row of the table — what the "all of them" gesture holds. */
  siblings: SolverBuild[];
  data: AccountData;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  const ctl = useControlMenus();
  // The queue is module state; without this the mark would not repaint when
  // a hold moves, an entry is removed or a run finishes.
  useQueueEpoch();
  const entry = reservingEntryOf(champ?.id, data.teams);
  /** A TEAM MEMBER holds under her own key inside the team's entry — the
   *  spelling the ledger has always used for one. Undefined for a single,
   *  whose entry holds one build outright. */
  const member = entry?.kind === "team" && champ != null ? champ.id : undefined;
  /** A build with no pieces is nothing to hold — the WORN row of a champion
   *  wearing nothing at all. Offering the press there would state an act it
   *  cannot perform: an empty hold is how a hold is RELEASED, so pressing it
   *  did nothing at all and said nothing about why. */
  const holdable = build.piece_ids.length > 0;
  const held = entry != null && holdable && holdsBuild(entry.id, build.piece_ids, member);
  const holdsAnother = entry != null && !held && heldBuilds(entry.id, member).length > 0;
  const label =
    entry == null
      ? t(champ == null ? "results.holdNoEntry" : "results.holdInert")
      : !holdable
        ? t("results.holdNothing")
        : held
          ? t("results.holdRelease")
          : holdsAnother
            ? t("results.holdThisOther")
            : t("results.holdThis");
  /** The press. `all` — the app's "all of them" gesture (Ctrl/⌘-click or
   *  right-click) — gives every row this one's new
   *  state: a held row releases everything she holds, an unheld one holds
   *  every build in the table. */
  const act = (all: boolean) => {
    // An empty build is the release gesture's own argument, so pressing it
    // would quietly release whatever she holds rather than doing nothing —
    // the hover says there is nothing to hold, and the press agrees with it.
    if (!entry || !holdable) return;
    if (all) {
      if (held) setHeldBuild(entry.id, [], member);
      else
        holdBuilds(
          entry.id,
          siblings.map((b) => b.piece_ids),
          member,
        );
      return;
    }
    // ALWAYS the build, never the empty release.
    // `setHeldBuild` is a toggle: handed this build it adds or removes THIS
    // one, while an empty list means "release every build she holds" — so
    // passing `[]` for a held row dropped her other holds along with it.
    setHeldBuild(entry.id, build.piece_ids, member);
  };
  return (
    <>
      {ctl.menu}
      <IconLabel label={label} detail={entry && holdable ? t("gesture.doAll") : undefined}>
        <IconButton
          aria-label={label}
          aria-pressed={held}
          onClick={(e) => act(e.ctrlKey || e.metaKey)}
          {...ctl.bind(label, allRows(t, act))}
          sx={{ color: held ? "primary.main" : "text.disabled" }}
        >
          {held ? (
            <BookmarkRounded sx={{ fontSize: CONTROLS.queueRail.markSize }} />
          ) : (
            <BookmarkBorderRounded sx={{ fontSize: CONTROLS.queueRail.markSize }} />
          )}
        </IconButton>
      </IconLabel>
    </>
  );
}

/** The contested mark's LANE — one fixed box, drawn empty or with a mark, so
 *  the scores beside it line up whether or not a row is marked.
 *  Sized to the mark itself, not to a dot: a lane narrower than
 *  its glyph is what pushed the marked rows out of line. */
const MARK_LANE_SX = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: CONTROLS.queueRail.markSize,
  height: CONTROLS.queueRail.markSize,
  flex: "0 0 auto",
} as const;

/** THE CONTESTED MARK, left of the score: this build wants gear the queue has
 *  already promised somebody else.
 *
 *  RED for an entry ABOVE — gear this champion cannot have; the search that
 *  produced these builds never saw those pieces, so a build wearing them came
 *  from a past run or a free one. RED, with a raised hand, for a SET-ASIDE
 *  entry below — gear she cannot have either: a
 *  set-aside subject's holds bind the whole queue, because it is not going
 *  to run and what it holds is spoken for. ORANGE for an entry BELOW that
 *  will run — she outranks it, and taking the gear costs that entry its
 *  result.
 *
 *  The glyph carries the direction as well as the colour, so the mark is
 *  never colour alone; the sentence lives in the hover, the way every state
 *  in the run rail states itself. No count: the number of contested pieces is
 *  not a number anybody acts on.
 *
 *  A FREE single gets none of this. It honours nothing and reserves nothing
 *  by design, so every piece is available to it and a mark would be advice
 *  against a rule that does not apply. A free TEAM's member is different:
 *  her team-mates' winnings bind her (the internal lock), so those are marked
 *  — and for any team member, a team-mate's hold reads "before/after her in
 *  the team" rather than a place in the queue. */
function ContestedMark({
  champ,
  build,
  data,
  heroOf,
}: {
  champ: UiChampion | null;
  build: SolverBuild;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  useQueueEpoch();
  const entry = fieldingEntryOf(champ?.id, data.teams);
  const member = entry?.kind === "team" && champ != null ? champ.id : undefined;
  const order = entry?.kind === "team" ? queueMemberIds(data.teams.teams[entry.teamId]) : undefined;
  const hold = entry ? buildHold(entry.id, build.piece_ids, member, order) : null;
  // The lane is reserved whether or not there is a mark, so a run that
  // finishes and contests something moves no number on screen.
  if (!hold) return <Box component="span" sx={MARK_LANE_SX} />;
  // A holder names itself the way its own row does: a member by her
  // champion, a team by its name, a single by her champion. A team whose
  // plan is gone keeps the generic word rather than an id — a name is words,
  // an id is evidence.
  const holder = hold.holder;
  const holderId =
    holder == null ? null : (hold.heroId ?? (holder.kind === "team" ? null : holder.heroId));
  const holderChamp = holderId == null ? undefined : data.champions.find((c) => c.id === holderId);
  const who =
    holder == null
      ? null
      : holderId != null
        ? champDisplayName(holderChamp, heroOf, t)
        : holder.kind === "team"
          ? (data.teams.teams[holder.teamId]?.name ?? t("reserve.aTeamMid"))
          : null;
  const key: I18nKey | null =
    who == null
      ? null
      : hold.direction === "earlier"
        ? hold.mate
          ? "results.heldMateEarlier"
          : "results.heldEarlier"
        : hold.direction === "aside"
          ? "results.heldAside"
          : hold.mate
            ? "results.heldMateLater"
            : "results.heldLater";
  // The words, for the mark's accessible name.
  const label =
    key != null && who != null
      ? // name-mark-allow: the aria label; the hover below shows the face
        t(key, { name: who })
      : t(
          hold.direction === "earlier"
            ? "results.heldEarlierMany"
            : hold.direction === "aside"
              ? "results.heldAsideMany"
              : "results.heldLaterMany",
        );
  // The hover: a champion holder by her face and name, a team by its name
  // ("A name in a hover is shown, not just said").
  const shown =
    key != null && who != null
      ? tNodes(
          t,
          key,
          {},
          {
            name: holderChamp ? (
              <ChampName face={{ id: holderChamp.id, typeId: holderChamp.typeId, name: who }} />
            ) : (
              nameMarks(markName(who))
            ),
          },
        )
      : label;
  return (
    <IconLabel label={shown}>
      <Box component="span" role="img" aria-label={plainName(label)} sx={MARK_LANE_SX}>
        {hold.direction === "earlier" ? (
          <ArrowUpwardRounded sx={{ fontSize: CONTROLS.queueRail.markSize, color: "error.main" }} />
        ) : hold.direction === "aside" ? (
          <BackHandRounded sx={{ fontSize: CONTROLS.queueRail.markSize, color: "error.main" }} />
        ) : (
          <ArrowDownwardRounded
            sx={{ fontSize: CONTROLS.queueRail.markSize, color: "warning.main" }}
          />
        )}
      </Box>
    </IconLabel>
  );
}

/** A Results stat cell's hover lines, in one plate: the value to the
 *  decimals that matter (`preciseStat`) above how far the build clears a
 *  team bound. Null when there is nothing to add to the cell. */
function statHoverLines(
  axis: number,
  value: number,
  clears: ReactNode[] | null,
): ReactNode[] | null {
  const lines = [preciseStat(axis, value), ...(clears ?? [])].filter((l) => l != null);
  return lines.length > 0 ? lines : null;
}

/** A Results stat cell with its hover, or the bare cell when it has none. */
function StatHover({
  lines,
  bound = false,
  children,
}: {
  lines: ReactNode[] | null;
  /** The cell stands against a team bound (`data-team-bound`, for specs). */
  bound?: boolean;
  children: ReactNode;
}) {
  if (lines == null) return <>{children}</>;
  return (
    <Explainer tip={<HoverLines lines={lines} />}>
      <span {...(bound ? { "data-team-bound": "" } : {})}>{children}</span>
    </Explainer>
  );
}

export function ResultsTab({
  data,
  champ,
  currentAnom,
  builds,
  scoredWith,
  sheetForm,
  currentDamage = null,
  damagePending = false,
  originCol = false,
  currentScore = null,
  saved = null,
  savedBefore = null,
  currentSetAxes = null,
  complete,
  covered = Number.NaN,
  stoppedConverged = false,
  live = false,
  ranAt = null,
  gearChangedMs = null,
  inputsMoved = null,
  settingsChanged = false,
  heroOf,
  onSaveTags,
  protectGear,
  addToTeam,
  saveToTeam,
  onDropSavedBefore,
  openFirst = true,
}: {
  data: AccountData;
  champ: UiChampion | null;
  /** Whether the top build starts open: the page manual shows the table and
   *  a build's card one at a time. */
  openFirst?: boolean;
  /** Worn-gear anomalous totals, memoized ONCE by the page (the totals walk
   *  rebuilds the piece index — the documented 40 ms-at-10k-pieces scan) and
   *  shared with StatsTab; empty when there is no champion. */
  currentAnom: number[];
  builds: SolverBuild[];
  /** The settings the shown builds were scored under (run-start snapshot;
   *  falls back to the live settings after a webview reload) — the build
   *  cards render their pieces through ITS theorycraft. */
  scoredWith: OptimizerSettings;
  /** The metamorph form the shown numbers stand on — the reference row reads
   *  that form's captured sheets. The run's own form unless the page has
   *  re-derived the builds on the toggled one (then the toggled form). */
  sheetForm?: number;
  /** Current-gear expected damage (damage runs) — the reference row's
   *  Damage cell and the per-build delta baseline. */
  currentDamage?: number | null;
  /** The Damage cells' values are still on their way (a run without a
   *  damage aim reads its listed rows afterwards): they show the pending
   *  mark, at their own width. */
  damagePending?: boolean;
  /** Some champion in the queue can show the From column: the one-line
   *  decision counts it, so switching champions never flips the rows. */
  originCol?: boolean;
  /** Current-gear score, computed Rust-side by the very function the search
   *  maximizes — so the reference row ranks against the builds. */
  currentScore?: number | null;
  /** The gear this champion's team saved for them, with the build it makes on
   *  the shown sheet. Null = no team, nothing saved, or a sheet that can't be
   *  built. `build` null = still on its way; `score` null = no run to read it
   *  against. */
  saved?: (SavedGear & { build: SolverBuild | null; score: number | null }) | null;
  /** The same team's saved gear as it stood before it was first saved over
   *  while she is queued (`OptimizerQueue.savedBefore`), while it differs
   *  from `saved`. Null = no such gear kept. */
  savedBefore?: (SavedGear & { build: SolverBuild | null; score: number | null }) | null;
  /** The "Saved before" row's hide press: deletes that copy. */
  onDropSavedBefore?: () => void;
  /** The worn sets' cut and shield share [cut, shield] (Rust
   *  `worn_set_axes`): the reference row's eHP adds them to her sheet, as the
   *  ranked builds carry theirs in their totals. */
  currentSetAxes?: [number, number] | null;
  complete: boolean;
  /** Share (0..1) of the space the stopped run actually SETTLED. A run that
   *  ends early says "best so far", which reads like "very nearly the best"
   *  — on a floored damage run it is routinely under a percent, and the two
   *  readings lead to opposite decisions. NaN when
   *  unknown (a live run, or a result saved before it was recorded), and the
   *  note then says nothing rather than guessing. */
  covered?: number;
  /** The run was stopped via the converged green Finish (a minute without
   *  a better build) — the note reads as completion, not abandonment. */
  stoppedConverged?: boolean;
  /** A run is active — incomplete builds are a live preview, not a cancel. */
  live?: boolean;
  /** When these results were produced and out of what (null while a run is
   *  live, or for a result whose provenance predates the saved-run store). */
  ranAt?: RunProvenance | null;
  /** The vault's content tag NOW — a LATER one than the run's means these
   *  builds may describe gear the account no longer has. Not the sync clock:
   *  re-reading the same vault leaves this untouched. */
  gearChangedMs?: number | null;
  /** Whether what the run was computed FROM has moved since — a candidate,
   *  the champion's stats or the scoring (`SavedRun.inputDigest`). Null =
   *  cannot tell, and `gearChangedMs` answers instead. */
  inputsMoved?: boolean | null;
  /** The live settings have moved on since the run that produced these. */
  settingsChanged?: boolean;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Wearer right-click on the piece cards tags the champion; the card's
   *  own right-click tags the piece. */
  onSaveTags: (tags: Tags) => void;
  /** The wearer menu's pool verb — this screen HAS a current search, so it
   *  can offer "Protect this champion's gear" against its settings. */
  protectGear?: ProtectGear;
  /** The wearer menu's team verb — files the WEARER (not the champion being
   *  optimized) into a team. */
  addToTeam?: AddToTeam;
  /** Lets the equip dialog also RECORD what it put on as the team's saved
   *  gear. Present only for a champion who is a member of an editable team —
   *  the Teams screen shows its own saved gear and needs no such offer. */
  saveToTeam?: EquipSaveToTeam;
}) {
  const t = useT();
  // Too narrow even for two lines, the table scrolls sideways with its
  // first column pinned.
  const { onTable: resultColsTable, tableSx: resultColsSx } = useColumnPages();
  /** Which row's card is open: an index into `shown`, or a reference row's
   *  key (`WORN_ROW`, `SAVED_ROW`), which opens its card like any other. */
  const [expanded, setExpanded] = useState<number | null>(openFirst ? 0 : null);
  /** The table's pane, which holds the keyboard focus (the shared cursor
   *  idiom, `PANE_SX_CURSOR`): ↑ ↓ Home End walk the rows the way a click
   *  picks one, and the open row wears the ring. */
  const resultsPaneRef = useRef<HTMLDivElement | null>(null);
  // The pane's width decides whether a diff stands beside its value or under
  // it (`ONE_LINE_W`): the same for every champion at one width.
  const [paneWidthRef, paneW] = useBoxWidth();
  /** Each stat column's two slots [value, change], measured off the widest
   *  text they hold (`CONTROLS.resultsTable.samples`) in the cells' own
   *  fonts — the probe in the pane. Zero until it is laid out. */
  const [probe, setProbe] = useState<HTMLElement | null>(null);
  const [slots, setSlots] = useState<Record<SlotKind, [number, number]>>(NO_SLOTS);
  useLayoutEffect(() => {
    if (!probe) return;
    const read = () => {
      const w = (k: string) =>
        Math.ceil(
          (
            probe.querySelector(`[data-probe="${k}"]`) as HTMLElement | null
          )?.getBoundingClientRect().width ?? 0,
        );
      const next = Object.fromEntries(
        SLOT_KINDS.map((k) => [k, [w(`${k}-v`), w(`${k}-d`)]]),
      ) as Record<SlotKind, [number, number]>;
      setSlots((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    read();
    // A late web font changes the widths: the probe's own size says so.
    const ro = new ResizeObserver(read);
    ro.observe(probe);
    return () => ro.disconnect();
  }, [probe]);
  /** The tab's box: the table and the pieces field are measured in it. */
  const [tabBox, setTabBox] = useState<HTMLElement | null>(null);
  /** A table row's height, as last measured: a table with no rows yet (a
   *  run just started) keeps the floor it had. */
  const rowHRef = useRef(0);
  // The card fills the tab. The table keeps its floor: its header row,
  // `CONTROLS.resultsTable.fit.tableRows` results and all the reference
  // rows, whatever it holds now — so a champion switch or a result arriving
  // never moves the build. The build (the 3×3 field and its buttons) stands
  // at the card's foot, scaled down as a whole to fit what the floor leaves,
  // never above its own size. When it would not fit even at
  // `CONTROLS.resultsTable.fit.minScale`, it stands at its own size and the
  // card's body scrolls: past a scrollbar, shrinking buys nothing. Room to
  // spare goes to the table, between it and the build. Only the FIELD
  // scales: the buttons beside it are controls, and a control keeps the
  // app's one size (`CONTROLS.buttonHeight`) — scaled with the field they
  // shrank to half of it in a low window.
  useLayoutEffect(() => {
    const body = tabBox?.querySelector<HTMLElement>("[data-results-body]");
    const pane = body?.querySelector<HTMLElement>("[data-results-rows]");
    const build = body?.querySelector<HTMLElement>("[data-results-build]");
    const field = build?.querySelector<HTMLElement>("[data-pieces-field]");
    if (!body || !pane || !build || !field) return;
    const read = () => {
      const head = pane.querySelector<HTMLElement>("thead");
      const rowH = Math.min(
        ...[...pane.querySelectorAll<HTMLElement>("tbody tr")].map((r) => r.offsetHeight),
      );
      if (Number.isFinite(rowH)) rowHRef.current = rowH;
      if (!head || rowHRef.current === 0) return;
      const floor =
        head.offsetHeight +
        (CONTROLS.resultsTable.fit.tableRows + GEAR_REFS.length) * rowHRef.current +
        CONTROLS.resultsTable.rule;
      pane.style.minHeight = `${floor}px`;
      // The field's own height (`offsetHeight` is before its zoom).
      const zoom = Number(field.style.zoom || 1);
      const natural = field.offsetHeight;
      const style = getComputedStyle(body);
      const kids = [...body.children] as HTMLElement[];
      const others = kids
        .filter((k) => k !== pane && k !== build)
        .reduce((h, k) => h + k.getBoundingClientRect().height, 0);
      const room =
        body.clientHeight -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom) -
        (parseFloat(style.rowGap) || 0) * (kids.length - 1) -
        others -
        floor;
      const fit = Math.min(1, room / natural);
      const next = fit < CONTROLS.resultsTable.fit.minScale ? 1 : Math.floor(fit * 10000) / 10000;
      if (Math.abs(next - zoom) > 0.0001) {
        field.style.zoom = String(next);
        // The field's column narrows with it.
        build.style.setProperty("--rm-build-zoom", String(next));
      }
      build.dataset.scale = String(next);
      // The column left of the field as wide as the buttons' column, so the
      // field stands centred under the table — narrower where that leaves
      // the 3×3 field too little room, down to none: then the field stands
      // off centre, and where even that is too narrow it scrolls sideways
      // in its own box. It never folds into fewer columns.
      const buttons = build.querySelector<HTMLElement>("[data-build-buttons]");
      const side = buttons
        ? buttons.offsetWidth + parseFloat(getComputedStyle(buttons).marginLeft)
        : 0;
      const inner = pane.getBoundingClientRect().width;
      const field3 = (3 * CONTROLS.gearCard.minW + 2 * CONTROLS.layout.boardGap + 1) * next;
      const spare = inner - field3 - side;
      build.style.setProperty(
        "--rm-build-side",
        `${Math.max(0, Math.min(side, Math.floor(spare)))}px`,
      );
      // The pane settles after the open row was scrolled to.
      openRowInView(pane);
    };
    read();
    const ro = new ResizeObserver(read);
    for (const el of [body, pane, build, pane.querySelector("table")]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [tabBox]);
  const onResultsPane = useCallback(
    (el: HTMLDivElement | null) => {
      resultsPaneRef.current = el;
      paneWidthRef(el);
    },
    [paneWidthRef],
  );
  // The open row in view inside its OWN pane, clear of the pinned header
  // row — the pane alone scrolls (`scrollIntoView` would move the page too).
  useEffect(() => {
    if (resultsPaneRef.current) openRowInView(resultsPaneRef.current);
  }, [expanded]);
  /** Group the list by set setup (F5b). Off by default: the ranked list is
   *  the answer to "what should I equip", and grouping answers the narrower
   *  "how good is the best build each setup can reach". */
  const [bySetup, setBySetup] = useState(false);
  const pieceById = useMemo(() => pieceIndex(data.pieces), [data.pieces]);
  // The run's theorycraft, applied to the shown piece cards — the display
  // twin of the Rust transform the scores actually came from.
  const crafted = theorycraftActive(scoredWith);
  // No champion = nothing to stand a table on. With a champion but no builds
  // the table STILL renders: its reference row is what she wears right now,
  // which is knowable without a search and is the thing every build is read
  // against (the tab used to say "no results yet" and
  // show nothing, hiding numbers it already had).
  if (!champ) {
    return <Alert severity="info">{t("results.pickChampion")}</Alert>;
  }
  // The reference row stands in the SAME fight the builds were scored in, so
  // the scenario's aura and area bonuses fold into it exactly as the solver
  // folded them (`contextSheetBonus`) — from `scoredWith`, the settings those
  // builds actually came from, never the live ones. And in the same FORM: an
  // alt-form run's builds carry alt-form numbers, so its reference row reads
  // the alt sheets too (base-form current stats stood
  // beside alt-form builds). The page re-derives the builds on the toggled
  // form and says so through `sheetForm`; this keeps the row on that sheet.
  const refSheets = (sheetForm ?? scoredWith.form) === 2 ? champ.alt : champ;
  const refCtxAdd = contextSheetBonus(resolvedContext(scoredWith, data), refSheets?.base ?? null);
  const current =
    (refSheets && currentTotals(refSheets)?.map((v, axis) => v + (refCtxAdd[axis] ?? 0))) ?? null;
  // The stat columns count the champion's own picked buffs, as the Min/Max
  // the run honoured did. eHP stays on `current`.
  const buffs = statReadingFold(scoredWith);
  const currentShown = current ? buffedCore(current, buffs) : null;
  /** A champion by name — the team bounds' facts name the team-mate. */
  const nameOf = (id: number) =>
    champDisplayName(
      data.champions.find((c) => c.id === id),
      heroOf,
      t,
    );
  const R = CONTROLS.resultsTable;
  // Did this run stack several searches — set setups (F5b), grant variants,
  // or both crossed? Only then does the origin column or a grouping toggle
  // mean anything; a single-search run must look exactly as it always did.
  // The two stacks share one column because they answer the same question
  // ("which of my alternatives produced this"), and a build carries at most
  // one value from each — so the tag names whichever actually varied.
  const variants = grantVariants(scoredWith);
  // WHICH stack actually varied, decided once over the whole list rather than
  // per row: a half that reads the same on every build is not telling them
  // apart, and it costs exactly the width the varying half needs.
  const setupVaried = new Set(builds.map((b) => b.setup ?? 0)).size > 1;
  const grantVaried = new Set(builds.map((b) => b.grant ?? 0)).size > 1;
  const originOf = (b: SolverBuild) =>
    [
      setupVaried ? setupLabel(b.setup ?? 0, t) : null,
      grantVaried
        ? // A build from a stored run may name a variant this settings
          // document no longer authors — its own number then stands in,
          // which is honest where a wrong blessing's name would not be.
          variants[b.grant ?? 0]
          ? grantVariantLabel(variants[b.grant ?? 0], t)
          : t("grant.variantN", { n: (b.grant ?? 0) + 1 })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  /** The tag as the app draws every other grant: the ART, with the name and
   *  its detail on the hover — a column of names could not fit them anyway
   *  and clipped mid-word. The setup half stays TEXT: a setup is a number,
   *  it has no art, and "Setup 2" is short enough to read at a glance.
   *  `originOf` remains the row's accessible text. */
  const originCell = (b: SolverBuild) => {
    const v = grantVaried ? variants[b.grant ?? 0] : undefined;
    return (
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        {setupVaried && <Typography variant="hint">{setupLabel(b.setup ?? 0, t)}</Typography>}
        {grantVaried &&
          (v ? (
            <>
              <GrantChip
                kind="blessing"
                pick={v.blessingId}
                grade={v.blessingGrade}
                champ={champ}
              />
              <GrantChip kind="relic" pick={v.relicId} level={v.relicLevel} champ={champ} />
            </>
          ) : (
            // A stored run may name a variant this settings document no
            // longer authors — its number stands in, which is honest where
            // the wrong blessing's art would not be.
            <Typography variant="hint">{t("grant.variantN", { n: (b.grant ?? 0) + 1 })}</Typography>
          ))}
      </Stack>
    );
  };
  // The stack's identity per build, so grouping and the column agree.
  const originKey = (b: SolverBuild) => `${b.setup ?? 0}/${b.grant ?? 0}`;
  const origins = [...new Set(builds.map(originKey))];
  const multiSetup = origins.length > 1;
  // Grouped: searches in their own order, each internally still by score (the
  // list arrives ranked, so a stable filter per origin preserves that).
  const shown =
    multiSetup && bySetup
      ? origins.flatMap((o) => builds.filter((b) => originKey(b) === o))
      : builds;
  // Derived combat quantities: eHP from HP+DEF, ignore-DEF from the champ's
  // own (non-gear) stat plus the build's set grants (Savage & co.).
  //
  // eHP divides by the scenario's damage-taken fold, the same as the objective
  // the search maximized — a build's own 🛡 substats are part of how much it
  // survives, so a column that left them out would rank builds differently
  // from the run that produced them.
  // A build's own set cut and shield ride its totals (the run's internal
  // axes) — the reference row's worn sets are not read here.
  const buildEhp = (t: number[], anom: number[]) =>
    scenarioEhp(scoredWith.damage, t[HP_AXIS], t[DEF_AXIS], anom, {
      cut: t[SET_CUT_AXIS] ?? 0,
      shield: t[SET_SHIELD_AXIS] ?? 0,
    });
  // Plus the picked area's Ignore DEF, which the run folded into every
  // build's damage (Rust `ignore_def_own`): a column that left it out read
  // lower than what the fight was scored at.
  const areaIg = contextIgnoreDef(resolvedContext(scoredWith, data));
  const igOf = (sets: [number, number][]) => ignoreDefWith(champ.ignoreDefOther, sets) + areaIg;
  const currentEhp = current
    ? scenarioEhp(scoredWith.damage, current[HP_AXIS], current[DEF_AXIS], currentAnom, {
        cut: currentSetAxes?.[0] ?? 0,
        shield: currentSetAxes?.[1] ?? 0,
      })
    : null;
  const currentIg = igOf(wornSets(champ, data));
  /** The worn gear AS A BUILD, so the reference row opens the same card a
   *  ranked row does — one detail renderer, and the
   *  pieces she wears are inspectable whether or not a run has happened.
   *  It carries no theorycraft: these are the real pieces, so `ascends` and
   *  `shapes` are empty and `PieceCard` shows each exactly as it is.
   *  `score`/`damage` are the run's own reference numbers, which the card
   *  does not read — the TABLE row above is where those are stated. */
  const wornBuild: SolverBuild = {
    score: currentScore ?? 0,
    piece_ids: Object.values(champ.equipped).filter((id) => id > 0),
    ascends: [],
    shapes: [],
    totals: current ?? [],
    gear: [],
    sets: wornSets(champ, data),
    damage: currentDamage,
  };
  /** The ranked builds that ARE this gear, unchanged (`isSameGear`): one
   *  loadout on two rows, whose scores differ only by rounding. So those
   *  builds stand in for the reference row — each marked, its card opened as
   *  that gear, and the reference row's key landing on the first. */
  const sameAs = (ids: readonly number[]) =>
    shown.flatMap((b, i) => (isSameGear(b, ids, pieceById, scoredWith) ? [i] : []));
  const wornAt = current ? sameAs(wornBuild.piece_ids) : [];
  const savedAt = saved ? sameAs(saved.ids) : [];
  const beforeAt = savedBefore ? sameAs(savedBefore.ids) : [];
  /** Her worn gear's row was hidden, and she still wears exactly it. */
  const wornHidden = wornRowHidden(champ.id, wornBuild.piece_ids);
  const showWornRow = current != null && wornAt.length === 0 && !wornHidden;
  /** Saved and worn alike: one row under both names. */
  const oneGear = saved != null && samePieces(saved.ids, wornBuild.piece_ids);
  const showSavedRow = saved != null && savedAt.length === 0 && !(oneGear && showWornRow);
  /** The same for the gear saved before the run (never alike with `saved`:
   *  the page drops it then). */
  const beforeWorn = savedBefore != null && samePieces(savedBefore.ids, wornBuild.piece_ids);
  const showBeforeRow =
    savedBefore != null && beforeAt.length === 0 && !(beforeWorn && showWornRow);
  /** The reference gears this table has: the third only while it exists. */
  const refs = GEAR_REFS.filter((g) => g.key !== SAVED_BEFORE_ROW || savedBefore != null);
  const savedOf = (key: number) =>
    key === SAVED_ROW ? saved : key === SAVED_BEFORE_ROW ? savedBefore : null;
  const atOf = (key: number) =>
    key === WORN_ROW ? wornAt : key === SAVED_ROW ? savedAt : beforeAt;
  /** The open row, with a reference row's key resolved onto its stand-in. */
  const open =
    expanded === WORN_ROW && !showWornRow
      ? (wornAt[0] ?? null)
      : expanded === SAVED_ROW && !showSavedRow
        ? (savedAt[0] ?? (oneGear && showWornRow ? WORN_ROW : null))
        : expanded === SAVED_BEFORE_ROW && !showBeforeRow
          ? (beforeAt[0] ?? (beforeWorn && showWornRow ? WORN_ROW : null))
          : expanded;
  /** The card under the table: a reference row's gear, or the open ranked
   *  build — `worn` when it is her gear either way. */
  const detail =
    open === WORN_ROW
      ? { build: wornBuild, worn: true, real: true }
      : open === SAVED_ROW || open === SAVED_BEFORE_ROW
        ? savedOf(open)?.build
          ? { build: savedOf(open)!.build!, worn: false, real: true }
          : null
        : open != null && shown[open]
          ? { build: shown[open], worn: wornAt.includes(open), real: false }
          : null;
  // The score display is READ OFF the builds on screen — `scoreScale` owns
  // both halves (is this list ranked by a raw quantity, and what is it
  // divided by), so they cannot be paired wrong. The tab takes NO mode prop:
  // a caller with a stale or foreign flag is the defect that came back four
  // times, and there is no longer a flag to pass.
  const scale = scoreScale(builds);
  const scoreText = scale.text;
  // Which quantity the column is a share OF — the builds settle it, so the
  // tooltip cannot promise "eHP" over a list ranked by something else.
  const relSurvival = scale.survival;
  const relDamage = scale.damageRun;
  // The Damage column stands for every champion. A run without a damage aim
  // has its listed rows read by the page against the roster's enemy
  // (`damagePending` while they are on their way).
  /** A Damage cell's number, the pending mark, or the dash. */
  const damageText = (v: number | null | undefined) =>
    v != null ? grouped(Math.round(v)) : damagePending ? PENDING : NO_VALUE;
  // Per-axis column widths. Two lines: the diff under the value, the column
  // as wide as the wider of the two slots. One line: the diff beside it, the
  // column as wide as both and a gap. Narrow axes keep narrow columns.
  const WIDE_AXES = new Set([HP_AXIS, ATK_AXIS, DEF_AXIS]);
  const slotOf = (axis: number) =>
    WIDE_AXES.has(axis) ? slots.wide : PERCENT_AXES.has(axis) ? slots.pct : slots.narrow;
  const deltaW = (axis: number) => slotOf(axis)[1];
  const valueW = (axis: number) => slotOf(axis)[0];
  const colWidths = (one: boolean) => {
    const pair = (v: number, d: number) =>
      (one ? v + R.oneLineGap + d : Math.max(v, d)) + R.cellPad;
    // eHP and Damage carry the anomalous mark's lane after the value; under
    // it, the diff keeps the lane too.
    const lane = one ? 0 : R.anomLane;
    return {
      stat: (axis: number) => pair(valueW(axis), deltaW(axis)),
      ehp: pair(slots.ehp[0] + R.anomLane, slots.ehp[1] + lane),
      ignore: pair(slots.ignore[0], slots.ignore[1]),
      // The damage diff is the table's widest text — its own slot, so the
      // eight stat columns don't all grow to accommodate one column's content.
      damage: pair(slots.damage[0] + R.anomLane, slots.damage[1] + lane),
    };
  };
  // One line where the table fits the pane with every diff beside its value
  // at its widest — over every column ANY champion in the queue can show
  // (From where one runs alternatives; Damage always), never this
  // champion's alone, so switching champions never flips the rows.
  const wide = colWidths(true);
  const ONE_LINE_W =
    R.hold +
    R.indexCol +
    (originCol || multiSetup ? R.origin : 0) +
    R.score +
    R.sets +
    STAT_LABELS.reduce((sum, _, axis) => sum + wide.stat(axis), 0) +
    wide.ehp +
    wide.ignore +
    wide.damage;
  const oneLine = slots.wide[0] > 0 && paneW >= ONE_LINE_W;
  /** The samples as the cells print them: [value, change] per slot. */
  const sm = R.samples;
  const whole = (v: number) => grouped(Math.round(v));
  const slotSamples: Record<SlotKind, [string, string]> = {
    wide: [fmtStatValue(HP_AXIS, sm.wide[0]), `+${fmtStatAmount(HP_AXIS, sm.wide[1])}`],
    narrow: [fmtStatValue(SPD_AXIS, sm.narrow[0]), `+${fmtStatAmount(SPD_AXIS, sm.narrow[1])}`],
    pct: [fmtStatValue(CRIT_DMG_AXIS, sm.pct[0]), `+${fmtStatAmount(CRIT_DMG_AXIS, sm.pct[1])}`],
    ehp: [fmtStatValue(HP_AXIS, sm.ehp[0]), `+${fmtStatAmount(HP_AXIS, sm.ehp[1])}`],
    ignore: [fmtIgnoreDef(sm.ignore[0]), `+${fmtIgnoreDef(sm.ignore[1])}`],
    damage: [whole(sm.damage[0]), `+${whole(sm.damage[1])}`],
  };
  const {
    stat: statW,
    ehp: ehpW,
    ignore: ignoreW,
    damage: damageW,
  } = oneLine ? wide : colWidths(false);
  // Every column is at least its token width (`colFloor`), and a value
  // never needs more: a column is as wide for every champion.
  /** A header cell's width, over the packed table's own (`packedTableSx`).
   *  `d`: on one line the label stands over the value (`overValue`), clear
   *  of the diff slot `d` wide beside it. */
  const colFloor = (w: number, d?: number) => ({
    "&&": {
      width: w,
      ...(oneLine && d != null && { pr: `${R.cellPad / 2 + R.oneLineGap + d}px` }),
    },
  });

  /** The diff slot under a value, or beside it in its own width `w` on one
   *  line (`oneLine`); placeholders pass empty text. `lane`: the column's
   *  values carry the anomalous mark's lane, and so does a diff under them. */
  const deltaBox = (d: number, text: string, w: number, lane = false) => (
    <Typography
      component="span"
      variant="label"
      sx={{
        color: d > 0 ? "success.main" : "error.main",
        textAlign: "right",
        ...(oneLine
          ? { display: "inline-block", width: w, ml: `${R.oneLineGap}px` }
          : { display: "block", ...(lane && { pr: `${R.anomLane}px` }) }),
      }}
    >
      {text}
    </Typography>
  );
  /** After an eHP or Damage value: the mark that anomalous substats changed
   *  it, in this fight — the axes `folded` are the ones the Scenario's enemy
   *  counts, and only those this gear has. Its lane is kept either way. */
  const anomMark = (anom: number[] | null, folded: number[], dir: "dealt" | "taken") => {
    const on = anom == null ? [] : folded.filter((i) => (anom[i] ?? 0) > 1e-9);
    const lane = { display: "inline-block", width: R.anomLane, textAlign: "center" } as const;
    if (on.length === 0) return <Box component="span" sx={lane} />;
    const lines = [
      t(dir === "dealt" ? "results.anomDealt" : "results.anomTaken"),
      ...on.map((i) => (
        <Fragment key={i}>
          <Box component="span" sx={{ color: ANOM_STAT_COLORS[i] }}>
            {t(ANOM_LABELS[i])}
          </Box>{" "}
          {fmtAnomValue(anom![i]!)}
        </Fragment>
      )),
    ];
    return (
      <Explainer tip={<HoverLines lines={lines} />}>
        <Box
          component="span"
          role="img"
          aria-label={t(dir === "dealt" ? "results.anomDealt" : "results.anomTaken")}
          data-anom-mark={dir}
          sx={lane}
        >
          {R.anomGlyph[dir]}
        </Box>
      </Explainer>
    );
  };
  /** On one line, a header label in its value's slot `v` wide: a longer
   *  label runs out to the left, over the previous column's empty diff
   *  slot, so the column stays its token width. */
  const overValue = (v: number, label: ReactNode) =>
    oneLine ? (
      <Box component="span" sx={{ display: "inline-flex", justifyContent: "flex-end", width: v }}>
        {label}
      </Box>
    ) : (
      label
    );
  const takenAxes = foldedAnomAxes(
    scoredWith.damage.enemy.kind,
    "taken",
    scoredWith.damage.enemy.dungeon,
  );
  const dealtAxes = foldedAnomAxes(
    scoredWith.damage.enemy.kind,
    "dealt",
    scoredWith.damage.enemy.dungeon,
  );
  const delta = (axis: number, v: number) => {
    const d = currentShown ? v - currentShown[axis] : 0;
    const show = currentShown != null && Math.abs(d) >= (PERCENT_AXES.has(axis) ? 0.0005 : 0.5);
    return deltaBox(d, show ? `${d > 0 ? "+" : ""}${fmtStatAmount(axis, d)}` : "", deltaW(axis));
  };
  const ehpDelta = (v: number) => {
    const d = currentEhp != null ? v - currentEhp : 0;
    const show = currentEhp != null && Math.abs(d) >= 0.5;
    return deltaBox(
      d,
      show ? `${d > 0 ? "+" : ""}${fmtStatAmount(HP_AXIS, d)}` : "",
      slots.ehp[1],
      true,
    );
  };
  const igDelta = (v: number) => {
    const d = v - currentIg;
    return deltaBox(
      d,
      Math.abs(d) >= 0.0005 ? `${d > 0 ? "+" : ""}${fmtIgnoreDef(d)}` : "",
      slots.ignore[1],
    );
  };
  const dmgDelta = (v: number) => {
    const d = currentDamage != null ? v - currentDamage : 0;
    const show = currentDamage != null && Math.abs(d) >= 0.5;
    return deltaBox(
      d,
      show ? `${d > 0 ? "+" : ""}${grouped(Math.round(d))}` : "",
      slots.damage[1],
      true,
    );
  };

  /** What each gear's mark or name says on hover. */
  const refHover = (key: number): { label: string; detail?: string } => {
    if (key === WORN_ROW)
      return { label: t("results.wornBuild"), detail: t("results.wornBuildDetail") };
    const gear = savedOf(key);
    const team = markName(gear?.team ?? "");
    const gone = gear?.gone.length ? t("results.savedGone", { count: gear.gone.length }) : null;
    return key === SAVED_BEFORE_ROW
      ? {
          label: t("results.savedBeforeGear", { team }),
          detail: [t("results.savedBeforeDetail"), gone].filter(Boolean).join(" "),
        }
      : { label: t("champCard.savedGearOf", { team }), detail: gone ?? undefined };
  };
  /** A gear's glyph: the name of its row, and the mark on a build equal to it. */
  const refGlyph = (Icon: typeof SaveRounded) => (
    <Icon
      sx={{
        display: "block",
        fontSize: CONTROLS.queueRail.markSize,
        color: Icon === ErrorRounded ? "error.main" : "text.secondary",
      }}
    />
  );
  /** A ranked row's first cell: its number, then two lanes, empty or
   *  marked: the gear worn now, and the gear saved — now or before the run,
   *  which never mark one build together (that row stands only while the two
   *  differ). Both lanes always stand, so a mark never moves a number and the
   *  column is as wide for every champion. */
  const rankCell = (i: number) => (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <Box component="span" sx={{ minWidth: R.rank, ...TABULAR }}>
        {i + 1}
      </Box>
      {MARK_LANES.map((lane, l) => {
        const ref = GEAR_REFS.find((g) => lane.includes(g.key) && atOf(g.key).includes(i));
        return ref ? (
          <IconLabel key={l} {...refHover(ref.key)}>
            <Box
              component="span"
              role="img"
              aria-label={plainName(refHover(ref.key).label)}
              sx={MARK_LANE_SX}
            >
              {refGlyph(ref.Icon)}
            </Box>
          </IconLabel>
        ) : (
          <Box key={l} component="span" sx={MARK_LANE_SX} />
        );
      })}
    </Stack>
  );
  /** One reference row: the gear worn now, or the gear the team saved (now,
   *  or before the run). Its
   *  numbers stand under the ranked builds' own headings; a build still on
   *  its way keeps every cell, so nothing moves when it lands. */
  const referenceRow = (
    key: typeof WORN_ROW | typeof SAVED_ROW | typeof SAVED_BEFORE_ROW,
    last: boolean,
  ) => {
    const worn = key === WORN_ROW;
    const gear = savedOf(key);
    const build = worn ? wornBuild : (gear?.build ?? null);
    const totals = build ? buffedCore(coreSlice(build.totals), buffs) : null;
    const anom = worn ? currentAnom : build ? anomSlice(build.totals) : null;
    const survives = worn
      ? currentEhp
      : build
        ? buildEhp(build.totals, anomSlice(build.totals))
        : null;
    const damage = worn ? currentDamage : (build?.damage ?? null);
    // Without builds there is no telling what a score is a share of.
    const score = builds.length === 0 ? null : worn ? currentScore : (gear?.score ?? null);
    const ig = build ? igOf(build.sets) : null;
    const names = refs.filter(
      (g) =>
        g.key === key ||
        (worn && (g.key === SAVED_ROW ? oneGear : g.key === SAVED_BEFORE_ROW && beforeWorn)),
    );
    /** The row's hide press: the worn gear's until it changes; the gear
     *  saved before's for good (the next overwrite keeps a fresh copy). The
     *  saved gear's row has none — it is what the team says. */
    const hide = worn
      ? {
          detail: "results.hideWornDetail" as const,
          press: () => hideWornRow(champ.id, wornBuild.piece_ids),
        }
      : key === SAVED_BEFORE_ROW && onDropSavedBefore
        ? { detail: "results.hideSavedBeforeDetail" as const, press: onDropSavedBefore }
        : null;
    return (
      <TableRow
        key={key}
        hover
        selected={open === key}
        data-cursor={open === key ? "true" : undefined}
        onClick={() => setExpanded(open === key ? null : key)}
        sx={{
          cursor: "pointer",
          "& td": { color: "text.secondary" },
          // The rule that ends them: the results start below it. The row's
          // filler cell carries it too, so it reaches the table's edge.
          ...(last &&
            shown.length > 0 && {
              "& > td, &&&::after": { borderBottom: R.rule, borderBottomColor: "divider" },
            }),
        }}
      >
        {/* HER WORN GEAR IS HOLDABLE TOO, and so is the team's.
        "Keep what she has on" is as real an answer as picking a
        proposed build — a champion the user is happy with should
        be able to fence her gear off from the rest of the queue
        without re-equipping anything. The press is the same one
        the ranked rows carry, over that loadout. */}
        <TableCell sx={{ pl: CONTROLS.gap.wrap, pr: 0 }} onClick={(e) => e.stopPropagation()}>
          {build && (
            <HoldMark champ={champ} build={build} siblings={[wornBuild, ...shown]} data={data} />
          )}
        </TableCell>
        <TableCell sx={INDEX_CELL_SX}>
          {/* The glyph, then the hide press beside it at the cell's end: side
              by side, so the column is never narrower than the two. As wide
              as a ranked row's rank cell at least (`rankCell`), so the column
              keeps its width while a search has ranked nothing yet. */}
          <Stack
            direction="row"
            sx={{
              alignItems: "center",
              gap: CONTROLS.gap.wrap,
              minWidth: (t: Theme) =>
                `calc(${R.rank}px + ${MARK_LANES.length} * ${CONTROLS.queueRail.markSize} + ${t.spacing(MARK_LANES.length * CONTROLS.gap.wrap)})`,
            }}
          >
            <Box>
              {names.map((g) => (
                <Box key={g.key}>
                  {/* The glyph alone names the row; its hover says whose gear. */}
                  <IconLabel {...refHover(g.key)}>
                    <Box
                      component="span"
                      role="img"
                      aria-label={t(g.word)}
                      sx={{ display: "inline-block" }}
                    >
                      {/* A saved piece that is gone: the Teams page's own sign. */}
                      {refGlyph(savedOf(g.key)?.gone.length ? ErrorRounded : g.Icon)}
                    </Box>
                  </IconLabel>
                </Box>
              ))}
            </Box>
            {hide && (
              <Box sx={{ ml: "auto" }} onClick={(e) => e.stopPropagation()}>
                <IconLabel label={t("results.hideRow")} detail={t(hide.detail)}>
                  <IconButton aria-label={t("results.hideRow")} onClick={hide.press}>
                    <CloseRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
                  </IconButton>
                </IconLabel>
              </Box>
            )}
            {/* Out of sight: a value over its diff, so a row without diffs is
            as tall as a ranked one. */}
            <Box aria-hidden sx={{ visibility: "hidden", width: 0 }}>
              {NO_VALUE}
              {deltaBox(0, BLANK_LINE, 0)}
            </Box>
          </Stack>
        </TableCell>
        {/* Neither gear belongs to a setup: no search proposed it. */}
        {multiSetup && <TableCell />}
        {/* Scored Rust-side by the same function the search maximizes
        (same potentials), so it reads on the builds' scale. A
        score is a FRACTION OF WHAT IS REACHABLE, and only a run's
        ghost pass establishes that divisor — so before one there
        is no honest number here, and the dash says why on hover
        rather than inventing one. */}
        <TableCell align="right">
          {/* The SAME lane the ranked rows reserve for their contested mark:
          the saved gear can want somebody else's pieces, and without the
          lane the score sits a mark's width further right than every score
          below it. */}
          <Stack
            direction="row"
            spacing={CONTROLS.gap.wrap}
            sx={{ alignItems: "center", justifyContent: "flex-end" }}
          >
            {build ? (
              <ContestedMark champ={champ} build={build} data={data} heroOf={heroOf} />
            ) : (
              <Box component="span" sx={MARK_LANE_SX} />
            )}
            <Box component="span" sx={{ flex: 1, textAlign: "right" }}>
              {score != null ? (
                scoreText(score)
              ) : (
                <IconLabel label={t(NO_SCORE_YET)}>
                  <Box component="span" aria-label={t(NO_SCORE_YET)}>
                    {NO_VALUE}
                  </Box>
                </IconLabel>
              )}
            </Box>
          </Stack>
        </TableCell>
        <TableCell>
          {build && (
            <Box sx={R.setsBox}>
              <SetsCell
                sets={build.sets}
                pieceIds={build.piece_ids}
                data={data}
                empty={gear?.empty}
              />
            </Box>
          )}
        </TableCell>
        {inStatOrder(totals ?? STAT_LABELS.map(() => null)).map(([axis, v]) => (
          <TableCell key={axis} align="right">
            {v == null ? (
              <>
                {PENDING}
                {deltaBox(0, "", deltaW(axis))}
              </>
            ) : (
              <StatHover lines={statHoverLines(axis, v, null)}>
                {fmtStatValue(axis, v)}
                {delta(axis, v)}
              </StatHover>
            )}
          </TableCell>
        ))}
        <TableCell align="right">
          {survives != null ? fmtStatValue(HP_AXIS, survives) : build ? NO_VALUE : PENDING}
          {anomMark(anom, takenAxes, "taken")}
          {survives != null ? ehpDelta(survives) : deltaBox(0, "", slots.ehp[1], true)}
        </TableCell>
        <TableCell align="right">
          {ig != null ? fmtIgnoreDef(ig) : PENDING}
          {igDelta(ig ?? currentIg)}
        </TableCell>
        <TableCell align="right">
          {damageText(damage)}
          {anomMark(anom, dealtAxes, "dealt")}
          {damage != null ? dmgDelta(damage) : deltaBox(0, "", slots.damage[1], true)}
        </TableCell>
      </TableRow>
    );
  };

  return (
    // The tab fills the page's height with ONE card, as tall as it needs up
    // to the tab's: the run's status in its title row, the table (its header
    // row pinned, the only part that scrolls), a rule, and the open build —
    // its 3×3 field and, at the card's right edge, its buttons
    // (`CONTROLS.resultsTable.fit` says who gives way in a low window).
    <Box
      ref={setTabBox}
      sx={{
        ...FILL_HEIGHT,
        display: "flex",
        flexDirection: "column",
        // A phone: the card grows to its content, the page scrolls.
        [`html[${TOUCH_ATTR}] &`]: PHONE_GROWN,
      }}
    >
      <Box
        data-results-table
        data-results-pieces={detail ? "" : undefined}
        sx={{
          minWidth: 0,
          minHeight: 0,
          flex: 1,
          display: "flex",
          flexDirection: "column",
          ...PHONE_GROWS,
        }}
      >
        <Card
          fill
          title={t("results.buildsTitle")}
          // ONE line for the run: what state it is in, what it assumed, and
          // whether it still describes the account — the severity is the
          // worst of those, the facts ride after it at hint size.
          badge={
            <RunStatus
              builds={builds}
              currentScore={currentScore}
              complete={complete}
              covered={covered}
              stoppedConverged={stoppedConverged}
              live={live}
              crafted={crafted}
              ranAt={ranAt}
              gearChangedMs={gearChangedMs}
              inputsMoved={inputsMoved}
              settingsChanged={settingsChanged}
              nameOf={nameOf}
            />
          }
        >
          <Box
            data-results-body
            sx={{
              ...FLEX_FILL,
              display: "flex",
              flexDirection: "column",
              gap: CONTROLS.gap.toolbar,
              overflowY: "auto",
              // It reaches into the card's padding (`SCROLL_END`), so its bar
              // runs to the card's frame, and keeps that padding inside at its
              // end — scrolling or not, so the build at its foot always has
              // the padding under it.
              ...SCROLL_END,
              "&&&": { pb: "var(--rm-end, 0px)" },
              ...PHONE_GROWS,
            }}
          >
            {multiSetup && (
              <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                <Typography variant="hint">
                  {t("results.alternativesRanked", { count: origins.length })}
                </Typography>
                <Box sx={{ flex: 1 }} />
                <ToggleButton
                  value="bySetup"
                  selected={bySetup}
                  onChange={() => {
                    // Re-ordering moves every row, so the open card would belong to
                    // a different build — reopen the top one instead of a random.
                    setBySetup((v) => !v);
                    setExpanded(0);
                  }}
                >
                  {t("results.groupByAlternative")}
                </ToggleButton>
              </Stack>
            )}
            <Box
              ref={onResultsPane}
              data-one-line={oneLine ? "" : undefined}
              data-one-line-min={ONE_LINE_W}
              tabIndex={0}
              onKeyDown={(e) => {
                // Controls inside the rows (the hold press) keep their own keys.
                if ((e.target as HTMLElement).closest("button, [role=button], input, textarea, a"))
                  return;
                // The rows as drawn: the reference rows first, then the ranking.
                const rows = [
                  ...(showWornRow ? [WORN_ROW] : []),
                  ...(showSavedRow ? [SAVED_ROW] : []),
                  ...(showBeforeRow ? [SAVED_BEFORE_ROW] : []),
                  ...shown.map((_, i) => i),
                ];
                const next = listStepKey(
                  e.key,
                  open == null ? -1 : rows.indexOf(open),
                  rows.length - 1,
                );
                if (next == null) return;
                e.preventDefault();
                setExpanded(rows[next]);
              }}
              data-results-rows
              sx={{
                // Above its floor (set by the tab), whatever the card has
                // to spare.
                flex: "1 1 0",
                overflow: "auto",
                // Not the last of its column: no `SCROLL_END`.
                ...SCROLL_OWN,
                // A phone: the rows grow, and only a wide table scrolls sideways.
                [`html[${TOUCH_ATTR}] &`]: { overflowY: "visible", flex: "none" },
                // With a row open the ring marks it; with none the pane shows it.
                ...(open != null ? PANE_SX_CURSOR : PANE_SX_NO_CURSOR),
              }}
            >
              {/* The widest text of each slot, unseen, in the cells' own
            fonts: what the columns and the one-line rule are measured off. */}
              <Box aria-hidden sx={R.probe}>
                <Box ref={setProbe} sx={R.probeRow}>
                  {SLOT_KINDS.map((k) => {
                    const [v, d] = slotSamples[k];
                    return (
                      <Fragment key={k}>
                        <Typography component="span" variant="body" data-probe={`${k}-v`}>
                          {v}
                        </Typography>
                        <Typography component="span" variant="label" data-probe={`${k}-d`}>
                          {d}
                        </Typography>
                      </Fragment>
                    );
                  })}
                </Box>
              </Box>
              {/* Fixed layout + token widths: a live refresh redraws values in
            place; the columns never re-negotiate. */}
              <Table
                ref={resultColsTable}
                // The header row stays while the rows scroll under it, on
                // the pane's own ground.
                stickyHeader
                sx={{
                  "& td, & th": { whiteSpace: "nowrap" },
                  ...resultColsSx,
                  // Never squeezed under its columns' widths: a table held to
                  // its pane shrank each column toward its own content, so
                  // the columns stood elsewhere for every champion. Wider
                  // than the pane, it scrolls sideways in it.
                  ...TRACKS_WIDE,
                  "& thead th": {
                    bgcolor: "var(--pin-ground, var(--mui-palette-background-paper))",
                  },
                }}
              >
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ width: R.hold, pl: CONTROLS.gap.wrap, pr: 0 }}>
                      <IconLabel label={t("results.colHold")}>
                        <Box component="span" role="img" aria-label={t("results.colHold")}>
                          <BookmarkBorderRounded
                            sx={{ display: "block", fontSize: CONTROLS.queueRail.markSize }}
                          />
                        </Box>
                      </IconLabel>
                    </TableCell>
                    <TableCell sx={INDEX_CELL_SX}>#</TableCell>
                    {multiSetup && (
                      <TableCell sx={colFloor(R.origin)}>{t("results.colFrom")}</TableCell>
                    )}
                    <TableCell align="right" sx={{ width: R.score, minWidth: R.score }}>
                      {relSurvival ? (
                        <Explainer tip={t("results.scoreEhpTip")} wrap>
                          {t("results.colScore")}
                        </Explainer>
                      ) : relDamage ? (
                        <Explainer tip={t("results.scoreDamageTip")} wrap>
                          {t("results.colScore")}
                        </Explainer>
                      ) : (
                        t("results.colScore")
                      )}
                    </TableCell>
                    <TableCell sx={{ width: R.sets, minWidth: R.sets }}>
                      {t("results.colSets")}
                    </TableCell>
                    {inStatOrder(STAT_LABELS).map(([axis, l]) => (
                      <TableCell
                        key={l}
                        align="right"
                        sx={{ ...colFloor(statW(axis), deltaW(axis)), color: STAT_COLORS[axis] }}
                      >
                        {overValue(valueW(axis), l)}
                      </TableCell>
                    ))}
                    {/* Derived quantities AFTER the raw axes — same order as the
                  champion list. */}
                    <TableCell align="right" sx={colFloor(ehpW, slots.ehp[1])}>
                      {overValue(
                        slots.ehp[0] + R.anomLane,
                        <>
                          {t("results.colEhp")}
                          {anomMark(null, [], "taken")}
                        </>,
                      )}
                    </TableCell>
                    <TableCell align="right" sx={colFloor(ignoreW, slots.ignore[1])}>
                      {/* Two words over two lines where the diffs stand under
                    their values; on one line where they stand beside. */}
                      {oneLine ? (
                        overValue(slots.ignore[0], t("results.colIgnoreDef"))
                      ) : (
                        <Box component="span" sx={R.twoLineHead}>
                          {t("results.colIgnoreDef")}
                        </Box>
                      )}
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ ...colFloor(damageW, slots.damage[1]), color: DAMAGE_COLOR }}
                    >
                      {overValue(
                        slots.damage[0] + R.anomLane,
                        <>
                          <Explainer tip={t("results.damageTip")} wrap>
                            {t("results.colDamage")}
                          </Explainer>
                          {anomMark(null, [], "dealt")}
                        </>,
                      )}
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {/* What the builds are read against: the gear worn now, the
                gear the team saved, and what it saved before the run. Each
                opens its card like a build. */}
                  {showWornRow && referenceRow(WORN_ROW, !showSavedRow && !showBeforeRow)}
                  {showSavedRow && referenceRow(SAVED_ROW, !showBeforeRow)}
                  {showBeforeRow && referenceRow(SAVED_BEFORE_ROW, true)}
                  {shown.map((b, i) => (
                    <TableRow
                      key={i}
                      hover
                      selected={open === i}
                      data-cursor={open === i ? "true" : undefined}
                      onClick={() => setExpanded(open === i ? null : i)}
                      sx={{ cursor: "pointer" }}
                    >
                      <TableCell
                        sx={{ pl: CONTROLS.gap.wrap, pr: 0 }}
                        // The press is the row's own, not the row's click — opening
                        // the build card and holding it are different intents.
                        onClick={(e) => e.stopPropagation()}
                      >
                        <HoldMark
                          champ={champ}
                          build={b}
                          siblings={[wornBuild, ...shown]}
                          data={data}
                        />
                      </TableCell>
                      <TableCell sx={INDEX_CELL_SX}>{rankCell(i)}</TableCell>
                      {multiSetup && (
                        // Grants draw as ART, so the column fits without clipping and
                        // the names live on the hovers. `aria-label` keeps the row
                        // readable to a screen reader, which sees no icons.
                        <TableCell
                          aria-label={originOf(b)}
                          sx={{
                            width: R.origin,
                            maxWidth: R.origin,
                            overflow: "hidden",
                          }}
                        >
                          {originCell(b)}
                        </TableCell>
                      )}
                      <TableCell align="right">
                        <Stack
                          direction="row"
                          spacing={CONTROLS.gap.wrap}
                          sx={{ alignItems: "center", justifyContent: "flex-end" }}
                        >
                          {/* The mark LEFT of the score, in a lane that is always
                        there: the scores stay a
                        right-aligned column whether or not a row is marked. */}
                          <ContestedMark champ={champ} build={b} data={data} heroOf={heroOf} />
                          <Box component="span" sx={{ flex: 1, textAlign: "right" }}>
                            <b>{scoreText(b.score)}</b>
                          </Box>
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Box sx={R.setsBox}>
                          <SetsCell sets={b.sets} pieceIds={b.piece_ids} data={data} />
                        </Box>
                      </TableCell>
                      {inStatOrder(buffedCore(coreSlice(b.totals), buffs)).map(([axis, v]) => {
                        // A stat her team-mates' relations bounded in this run:
                        // the cell's hover says how far the build clears it.
                        const clears = boundClearance(t, ranAt?.teamBounds, axis, v, nameOf);
                        return (
                          <TableCell key={axis} align="right">
                            <StatHover
                              lines={statHoverLines(axis, v, clears)}
                              bound={clears != null}
                            >
                              {fmtStatValue(axis, v)}
                              {delta(axis, v)}
                            </StatHover>
                          </TableCell>
                        );
                      })}
                      <TableCell align="right">
                        {(() => {
                          const v = buildEhp(b.totals, anomSlice(b.totals));
                          return (
                            <>
                              {fmtStatValue(HP_AXIS, v)}
                              {anomMark(anomSlice(b.totals), takenAxes, "taken")}
                              {ehpDelta(v)}
                            </>
                          );
                        })()}
                      </TableCell>
                      <TableCell align="right">
                        {fmtIgnoreDef(igOf(b.sets))}
                        {igDelta(igOf(b.sets))}
                      </TableCell>
                      <TableCell align="right" sx={{ color: DAMAGE_COLOR }}>
                        {damageText(b.damage)}
                        {anomMark(anomSlice(b.totals), dealtAxes, "dealt")}
                        {b.damage != null
                          ? dmgDelta(b.damage)
                          : deltaBox(0, "", slots.damage[1], true)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
            <Divider />
            {/* `expanded` indexes the DISPLAYED order, so the build reads
                from the same list the rows came from — grouping must not
                open another build. A reference row's gear is the SAME
                renderer, scored with the run's settings like everything
                else on this tab. With none open the field stands empty, at
                its own height. */}
            <BuildDetail
              data={data}
              champ={champ}
              build={detail?.build ?? null}
              // Her own gear, unchanged: nothing to equip.
              worn={detail?.worn ?? false}
              real={detail?.real ?? false}
              scoredWith={scoredWith}
              heroOf={heroOf}
              onSaveTags={onSaveTags}
              protectGear={protectGear}
              addToTeam={addToTeam}
              saveToTeam={saveToTeam}
            />
          </Box>
        </Card>
      </Box>
    </Box>
  );
}

/** The open row (`data-cursor`) in view inside its OWN pane, clear of the
 *  pinned header row — the pane alone scrolls (`scrollIntoView` would move
 *  the page too). */
function openRowInView(pane: HTMLElement) {
  const row = pane.querySelector('[data-cursor="true"]');
  if (!row) return;
  const top = pane.getBoundingClientRect().top + (pane.querySelector("thead")?.offsetHeight ?? 0);
  const bottom = pane.getBoundingClientRect().top + pane.clientHeight;
  const r = row.getBoundingClientRect();
  if (r.top < top) pane.scrollTop -= top - r.top;
  else if (r.bottom > bottom) pane.scrollTop += r.bottom - bottom;
}

export function BuildDetail({
  data,
  champ,
  build,
  worn = false,
  real = worn,
  scoredWith,
  heroOf,
  onSaveTags,
  protectGear,
  addToTeam,
  saveToTeam,
}: {
  data: AccountData;
  /** The champion the run was for — the equip target (null: no target). */
  champ: UiChampion | null;
  /** Null = no build open: the field stands empty, at the same height,
   *  and the buttons' column with it. */
  build: SolverBuild | null;
  /** This IS the champion's current gear, not a proposal: it names itself,
   *  and there is nothing to equip — she is wearing it. Tagging still
   *  applies, which is most of why the row opens at all. */
  worn?: boolean;
  /** Real gear, not a search's proposal (the gear worn, the gear a team
   *  saved): its pieces render as they are. */
  real?: boolean;
  /** The run's settings — pieces render through ITS theorycraft. */
  scoredWith: OptimizerSettings;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  /** Passes the wearer avatars their "Protect this champion's gear" item. */
  protectGear?: ProtectGear;
  /** Passes them their "Add to team…" item. */
  addToTeam?: AddToTeam;
  /** Offers the equip dialog's "Save to team" tick — a team member only. */
  saveToTeam?: EquipSaveToTeam;
}) {
  const t = useT();
  const [equipping, setEquipping] = useState(false);
  const [tryFitting, setTryFitting] = useState(false);
  const ids = build?.piece_ids ?? NO_PIECES;
  /** This build has been recorded as the team's gear. Per CARD, so opening
   *  another build offers the press again — a different build is a different
   *  answer to "what does she wear". */
  const [pressedSave, setPressedSave] = useState(false);
  /** Pressed here, or the team already records this build for her — either
   *  way there is nothing new to save. */
  const savedToTeam =
    pressedSave ||
    (saveToTeam != null && champ != null && saveToTeam.holds(new Map([[champ.id, ids]])));
  const bySlot = new Map(
    ids
      .map((id) => data.pieces.find((p) => p.id === id))
      .filter((p): p is UiPiece => p != null)
      .map((p) => [p.slot, p] as const),
  );
  // The ascension stat and upgrade shape the SOLVER chose for each piece
  // (aligned with piece_ids) — so the card shows exactly the variant that
  // scored, never the settings' implied target.
  const chosenAscend = new Map<number, string | null>();
  const chosenShape = new Map<number, PieceShape | null>();
  ids.forEach((id, i) => {
    chosenAscend.set(id, build?.ascends?.[i] ?? null);
    chosenShape.set(id, build?.shapes?.[i] ?? null);
  });
  // Pieces the solver scored with a THEORYCRAFTED ascension don't exist in
  // that form — equipping moves the real piece, which scores lower.
  const imagined = ids.filter((_, i) => build?.ascends?.[i] != null).length;
  // One bridge round-trip for the whole build's gear art (the cards would
  // otherwise ask piece by piece).
  useEffect(() => {
    if (ids.length > 0) void fetchArtifactIconNames(ids);
  }, [ids]);
  return (
    // The 3×3 field, and at the card's right edge the buttons for the build
    // it shows, their top at the field's (`docs/ui-rules.md`, "A card's
    // head": the one exception). One box; the Results tab scales the field
    // in it and leaves the buttons at their own size
    // (`CONTROLS.resultsTable.fit`).
    <Box
      data-results-build
      sx={{
        flex: "none",
        display: "grid",
        // The field as wide as three cards at most; the buttons in the
        // column right of it, at the card's edge. The field stands centred
        // under the table, which is as wide as the card's body: the left
        // column is as wide as the buttons' one at least, as far as the
        // field has room for its three columns (the Results tab sets
        // `--rm-build-side`).
        gridTemplateColumns: (t: Theme) =>
          `minmax(var(--rm-build-side, 0px), 1fr) minmax(0, calc((${3 * CONTROLS.gearCard.maxW}px + ${t.spacing(2 * CONTROLS.gap.toolbar)}) * var(--rm-build-zoom, 1))) minmax(max-content, 1fr)`,
        alignItems: "start",
      }}
    >
      {/* SFC-layout piece cards (gearDetail.tsx) in the in-game 3×3 slot
          field — position IS the slot, so the cards carry no header line.
          Wearer avatar under the gear icon: hover shows the champ summary,
          right-click the tag menu (the gear-reserve the pool filter applies).
          Always 3×3: a box too narrow for it scrolls the field sideways in
          its own box, the way a wide table does — never a list. Every row is
          as tall as the tallest card can be, so the field is as tall for
          every build and for none. */}
      <Box data-pieces-field sx={{ gridColumn: 2, minWidth: 0, overflowX: "auto" }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: `repeat(3, minmax(${CONTROLS.gearCard.minW}px, ${CONTROLS.gearCard.maxW}px))`,
            // Centred, but never past its box's left edge when it scrolls.
            justifyContent: "safe center",
            gridAutoRows: `minmax(${CONTROLS.gearCard.fieldRowH}px, auto)`,
            gap: CONTROLS.gap.toolbar,
          }}
        >
          {SLOT_IDS_DISPLAY.map((slot) => {
            const p = bySlot.get(slot);
            if (!p) return <EmptySlotCard key={slot} slot={slot} />;
            // The card shows the piece AS SCORED — glyph floors plus the
            // upgrade shape and ascension the solver chose for it, marked
            // line by line. REAL gear is not a proposal and nothing
            // chose anything for it: those pieces are real, so they render
            // as they are — running them through the run's theorycraft
            // would mark upgrades the champion does not have.
            const shown = real
              ? p
              : theorycraftPiece(
                  p,
                  scoredWith,
                  chosenAscend.get(p.id),
                  chosenShape.get(p.id) ?? null,
                );
            return (
              <PieceCard
                key={slot}
                piece={shown}
                real={shown !== p ? p : undefined}
                data={data}
                heroOf={heroOf}
                protectGear={protectGear}
                addToTeam={addToTeam}
              />
            );
          })}
        </Box>
      </Box>
      {/* Equipping WRITES to the account and is gated; tagging is ours
          alone and always available. The two tag subjects live under ONE
          "Tag" button but stay separate verbs inside it: marking the gear
          this build names and marking the champion it was found for are
          different intents — "this is the set I mean to build" versus "this
          champion is done" — and the auto-tag only ever presses the first,
          by hand here. No build open: the column stays empty. */}
      {build != null && (
        <Stack
          data-build-buttons
          sx={{
            gridColumn: 3,
            justifySelf: "end",
            // Top-aligned with the field; when the card's body scrolls
            // (the field at its own size), it stays pinned at the body's
            // top, the card's padding above it, while the field passes.
            position: "sticky",
            top: (t: Theme) => t.spacing(CONTROLS.pad.page),
            ml: CONTROLS.gap.toolbar,
            gap: CONTROLS.gap.wrap,
            "& .MuiButton-root": { width: "100%" },
          }}
        >
          {/* SAVE TO TEAM — leftmost, and a press of its own:
              "this build is what the team wears" is a different
              act from putting it on, and it is worth recording whether the
              gear goes on here or in the game. Only for a champion who IS in
              an editable team; the worn row proposes nothing to record. */}
          {!worn && saveToTeam != null && champ != null && (
            <Explainer
              wrap
              // name-mark-allow: a TEAM's name (marked); the check reads "champ" in its initialiser
              tip={t(savedToTeam ? "equipPlan.savedToTeamTip" : "build.saveToTeamTip", {
                name: markName(saveToTeam.name),
              })}
            >
              <Button
                disabled={savedToTeam}
                onClick={() => {
                  saveToTeam.save(new Map([[champ.id, build.piece_ids]]));
                  setPressedSave(true);
                }}
              >
                {t(savedToTeam ? "equipPlan.savedToTeam" : "equipPlan.alsoSaveToTeam")}
              </Button>
            </Explainer>
          )}
          {/* Nothing to equip on the gear she already has on. */}
          {!worn && (
            <Gated id="optimizer.apply.loadout">
              <Button disabled={!champ} onClick={() => setEquipping(true)}>
                {t("build.equipOnChampion")}
              </Button>
            </Gated>
          )}
          {/* The same build, on the game's own rack instead of the champion:
              nothing moves, so this asks for no confirmation and shows no
              plan — it is the cheap look before the real equip. */}
          {!worn && (
            <Gated id="optimizer.apply.tryFitting">
              <Button disabled={!champ} onClick={() => setTryFitting(true)}>
                {t("build.tryFittingOnChampion")}
              </Button>
            </Gated>
          )}
          <TagButton
            tags={data.tags}
            champIds={champ ? [champ.id] : []}
            pieceIds={build.piece_ids}
            gearNone={t(worn ? "build.tagGearNoneWorn" : "build.tagGearNoneBuild")}
            onSaveTags={onSaveTags}
          />
        </Stack>
      )}
      {equipping && champ && build && (
        <EquipPlanDialog
          // A changed build remounts the dialog, so a stale plan can never
          // render against new pieces.
          key={build.piece_ids.join(",")}
          data={data}
          heroOf={heroOf}
          title={t("build.equipOnChampion")}
          targets={[{ heroId: champ.id, pieceIds: build.piece_ids }]}
          onSaveTags={onSaveTags}
          // No "Save to team" in HER dialog: for one
          // champion the press is a button beside the build's pieces, with
          // Equip and Try-fit, so it can be pressed without opening anything.
          // The dialog's own copy is the TEAM equip's.
          alerts={
            imagined > 0 ? (
              <Alert severity="info" sx={{ mt: CONTROLS.gap.toolbar }}>
                {t("build.imaginedAscension", { count: imagined })}
              </Alert>
            ) : undefined
          }
          // PUTTING IT ON IS HOLDING IT. Gear on her
          // back must not also be promised to somebody below her in the
          // queue, and the user who pressed Equip has already answered
          // "which build is hers?" more plainly than any mark could.
          // Only on `applied`: a cancelled preview moved nothing and
          // decided nothing.
          onClose={(applied) => {
            setEquipping(false);
            if (applied && champ) holdBuildFor(champ.id, build.piece_ids, data.teams);
          }}
        />
      )}
      {tryFitting && champ && build && (
        <TryFittingDialog
          champ={champ}
          build={build}
          heroOf={heroOf}
          // The rack moves no gear, but it is still the user saying which
          // build they mean — and the queue should stop offering those
          // pieces to the entries below while they decide in game. Only when
          // the rack actually took it: a fitting that errored out said
          // nothing about which build is hers.
          onClose={(staged) => {
            setTryFitting(false);
            if (staged) holdBuildFor(champ.id, build.piece_ids, data.teams);
          }}
        />
      )}
    </Box>
  );
}

/// Try-fitting has NO preview/confirm step, unlike the equip flow: hanging a
/// build on the game's rack moves no gear and changes no account state, so
/// there is nothing to approve. The dialog exists only to run the request and
/// report what the game did with it.
///
/// It deliberately never presses the rack's own Equip button — that stays the
/// user's, in game.
function TryFittingDialog({
  champ,
  build,
  heroOf,
  onClose,
}: {
  champ: UiChampion;
  build: SolverBuild;
  heroOf: (id: number) => HeroRow | undefined;
  /** Told whether the rack TOOK the build — true once the game answered with
   *  a fitting report, false when it errored out. The caller holds the build
   *  for the queue on a true: a fitting that failed
   *  said nothing about which build is hers. */
  onClose: (staged: boolean) => void;
}) {
  const t = useT();
  const [report, setReport] = useState<FittingReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = heroOf(champ.typeId)?.name ?? t("build.thisChampionMid");

  // What she wears now — the pieces the rack must NOT be given, so their slots
  // stay clear and show her own gear through them.
  const worn = useMemo(
    () => Object.values(champ.equipped).filter((id) => id > 0),
    [champ.equipped],
  );

  // Unlike the equip dialog's preview beside it, this request DRIVES the game:
  // it navigates, presses a champion row, opens the gear panel and dispatches a
  // CheckroomArtifactCmd per piece. So it must fire exactly once per open.
  //
  // Keying on identities would not do that. `champ.equipped` and
  // `build.piece_ids` are fresh objects on every account decode, so a sync
  // landing while the dialog is up would re-run the whole flow against the live
  // game — and the `live` flag only discards the REPLY, never the request. The
  // key is therefore the VALUES, and a ref makes the dispatch one-shot outright.
  //
  // The reply outlives the EFFECT, not the dialog: StrictMode mounts the
  // effect twice, and a cleanup that discarded the first reply left the
  // dialog busy for good (seen on the sell-staging twin). The
  // ref above already prevents a second request.
  const runKey = `${champ.id}|${build.piece_ids.join(",")}|${worn.join(",")}`;
  const dispatchedRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (dispatchedRef.current === runKey) return;
    dispatchedRef.current = runKey;
    api
      .tryFitting(champ.id, build.piece_ids, worn)
      .then((r) => mountedRef.current && setReport(r))
      .catch((e) => mountedRef.current && setError(uiMsgFromError(t, e)));
    // `runKey` carries the values of every input the request uses; the objects
    // themselves change identity without changing meaning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const busy = !report && !error;
  // The count is the honest part: a rack showing seven of nine pieces still
  // displays a confident-looking sheet, and only this line says it is partial.
  const asked = build.piece_ids.length;
  return (
    <AppDialog
      open
      onClose={() => onClose(report != null)}
      title={t("build.tryFittingOnChampion")}
      // A request in flight: its answer has nowhere to land once closed.
      keepOpen={busy}
      cancel={{ label: t("build.close") }}
    >
      <Box>
        {busy && (
          <Typography variant="note">
            {nameMarks(t("build.hanging", { count: asked, name: markName(name) }))}
          </Typography>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        {report && (
          <Stack spacing={CONTROLS.gap.wrap}>
            {/* Kept pieces are NOT a shortfall — their rack slot is left clear
                on purpose so her own piece shows through, which is what makes
                the rack read as "what would change". Only genuine misses make
                the sheet on screen untrustworthy, so only those qualify the
                count. */}
            <Typography variant="note">
              {report.staged.length + report.kept.length === asked
                ? report.kept.length === 0
                  ? t("build.rackAll", { count: asked })
                  : t("build.rackSomeKept", {
                      staged: report.staged.length,
                      kept: report.kept.length,
                      name,
                    })
                : t("build.rackPartial", {
                    staged: report.staged.length,
                    wanted: asked - report.kept.length,
                  })}
            </Typography>
            {report.skipped.length > 0 && (
              <Alert severity="warning">
                <Stack>
                  {report.skipped.map((s) => (
                    <Typography key={s.artifactId} variant="hint">
                      {hoverMarks(
                        t("build.skippedPiece", {
                          id: s.artifactId,
                          reason: uiMsg(t, s.reason),
                        }),
                      )}
                    </Typography>
                  ))}
                </Stack>
              </Alert>
            )}
            <Typography variant="hint">{t("build.nothingEquipped")}</Typography>
          </Stack>
        )}
      </Box>
    </AppDialog>
  );
}
