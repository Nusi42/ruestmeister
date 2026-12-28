// THE BATTLE SCREEN'S RUN PARTS, and the team card's FIGHT SWITCHES (option A of the layout proposal).
//
// One rule decides where each control lives: the
// Play press's caret says HOW one battle is fought (`playWayRows`, picked
// per team for the sitting); the fields beside the press say how the RUN is
// driven — how many battles, when to stop, Super raid (`RunSettingFields`).
// Neither is stored on the team.
//
// The Battle screen is built from the Optimizer's parts, on purpose: a team
// SUBJECT in the top bar (the champion picker's shape — `TeamSubject`), a
// pinned ◆ RUN card on the right with label · value rows and one split press
// (`RunCard`, the Optimizer's Run card), and a ◆ RECORD card under it while
// a run plays and after (`RecordCard`, the Run queue card's place).

import { teamT } from "./planCopies";
import { fixed } from "./i18n/locale";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import LinearProgress from "@mui/material/LinearProgress";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import AutorenewRounded from "@mui/icons-material/AutorenewRounded";
import CheckCircleRounded from "@mui/icons-material/CheckCircleRounded";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import DoneRounded from "@mui/icons-material/DoneRounded";
import ManageSearchRounded from "@mui/icons-material/ManageSearchRounded";
import NorthRounded from "@mui/icons-material/NorthRounded";
import FlagRounded from "@mui/icons-material/FlagRounded";
import HistoryRounded from "@mui/icons-material/HistoryRounded";
import HourglassEmptyRounded from "@mui/icons-material/HourglassEmptyRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import ReplayRounded from "@mui/icons-material/ReplayRounded";
import SensorsRounded from "@mui/icons-material/SensorsRounded";
import SportsMmaRounded from "@mui/icons-material/SportsMmaRounded";
import TravelExploreRounded from "@mui/icons-material/TravelExploreRounded";
import VerticalAlignBottomRounded from "@mui/icons-material/VerticalAlignBottomRounded";
import VerticalAlignCenterRounded from "@mui/icons-material/VerticalAlignCenterRounded";
import VerticalAlignTopRounded from "@mui/icons-material/VerticalAlignTopRounded";
import StopCircleRounded from "@mui/icons-material/StopCircleRounded";
import SportsScoreRounded from "@mui/icons-material/SportsScoreRounded";
import StopRounded from "@mui/icons-material/StopRounded";
import SwapHorizRounded from "@mui/icons-material/SwapHorizRounded";
import FastForwardRounded from "@mui/icons-material/FastForwardRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import {
  api,
  type FightPlace,
  type FightSwitches,
  type PickerPriceRow,
  type PlaceCost,
} from "./api";
import {
  pickerPriceFor,
  priceNow,
  stopClosesGame,
  winOnly,
  type CostItem,
  type PriceNow,
} from "./placeCost";
import {
  ValueMenuRow,
  Card,
  ELLIPSES,
  Explainer,
  HoverCard,
  IconLabel,
  MaybeIconLabel,
  OutcomeMark,
  TRUNCATES,
  MenuRow,
  NumberField,
  PickMenu,
  PickMenuHeading,
  RailRow,
  Sheet,
  resourceLabel,
  SCROLL_COLUMN,
  StatusMark,
  TipContent,
  type BadgeColor,
  runCaretSx,
  runGroupSx,
  runPressSx,
  runSegmentSx,
  useConfirm,
  useTickingNowMs,
  FlagTile,
  TruncatedText,
  whenLabel,
  RailLine,
  RailValue,
  WhenText,
  WhenTip,
  spanLabel,
  clockLabel,
  PressSpinner,
  ValueRow,
  markName,
  nameMarks,
} from "./components";
import {
  hasPlace,
  samePlace,
  placeHasTrials,
  placeLabel,
  placeSwitches,
  placeWays,
} from "./fightPlace";
import { useT, type I18nKey, type TranslateFn } from "./i18n";
import { retryText } from "./teamFace";
import { teamOnBoard } from "./kits";
import {
  FIGHT_WAYS,
  PRE_PLAYS,
  prePlayDeadKey,
  runPrePlay,
  searchDeadKey,
  wayNeedsPlan,
  type PrePlay,
  NO_SWITCHES,
  battleGoalRule,
  ruleNumbers,
  hasGoalRules,
  walkNodes,
  ruleSummary,
  groupCondText,
  termLabel,
  skillPriorityNumbers,
  switchesOf,
  wayDrives,
  goalTrialTerms,
  trialTermMet,
  wantedCmp,
  type GoalTrialTerm,
  FIGHT_ACTION_LABEL,
  TRIAL_FORM_LABEL,
  TRIAL_TIER_LABEL,
  type FightAction,
  type FightRule,
  type AtEndVerdict,
  type CondTerm,
  TRIAL_FORMS,
  type TrialState,
  searchOf,
  type AheadSearch,
  type FieldedTeam,
  type FightHow,
  type FightWay,
} from "./plans";
import { FaceStrip, type ArtFace } from "./rosterPicker";
import type { TeamSavedOf } from "./champFacesContext";
import { ownSourceOf } from "./faceCard";
import {
  pickPlay,
  setRunSettings,
  type PlayPick,
  useApp,
  useAppOptional,
  pressPickOf,
  rememberedRunOptions,
  usePickedPlay,
  useRunSettings,
  type BattleRun,
  type RunLimit,
  type RunOptions,
  type RunStep,
  type TryCause,
  type TryEnd,
  type TryStat,
  useBattleRun,
} from "./state";
import type { CondRead, CondReads } from "./aheadGuard";
import { GameIcon } from "./icons";
import { fmtNum } from "./stats";
import { subjectOfEpochKey, useKeyedResult } from "./uiSession";
import { LIVE_PICKER_POLL_MS } from "./optimizer/fightSeed";
import { useAheadEta } from "./aheadReach";
import { IDLE_SEARCH, rowsDamage, type SearchProgress } from "./aheadGuard";
import { usePlayAheadStore } from "./playAheadStore";
import { manualMark } from "./pageManual";
import { TURNING_SX } from "./motion";
import { CONTROLS, NO_VALUE, TABULAR } from "./theme";
import { ChoiceChip } from "./choiceChip";
import { MenuIcon } from "./menuIcons";

/**
 * HOW IT FIGHTS — the rows of a Play press's caret:
 * picking one sets what the PRESS will do and starts nothing; only the
 * press plays. One row per way this team's PLACE offers (no quick battle
 * on a dungeon picker), the one the press plays marked, the plan-driven
 * way dead without a plan; then pre-play's own row, for whichever way is
 * ticked. Auto-climb and background auto-climb are
 * hidden for now and always off.
 *
 * An ARRAY, not a fragment: a menu walks its own children with the arrow
 * keys, and a fragment hides the rows from it.
 */
export function playWayRows(
  t: TranslateFn,
  {
    place,
    search,
    pick,
    onPick,
    gameOnly,
  }: {
    place: FightPlace | null;
    /** The battle plan's search settings; null = no plan, and the
     *  plan-driven way is dead: nothing could drive. */
    search: AheadSearch | null;
    /** The team in the game: only what the game itself runs is listed. */
    gameOnly?: boolean;
    /** What the press plays now. */
    pick: PlayPick;
    onPick: (pick: PlayPick) => void;
  },
): ReactNode[] {
  const offered = placeWays(place);
  return [
    <PickMenuHeading key="how">{t("teamFight.title")}</PickMenuHeading>,
    ...FIGHT_WAYS.filter((w) => offered[w] && !(gameOnly && wayDrives(w))).map((w) => {
      const noPlan = wayNeedsPlan(w) && search == null;
      return (
        <ValueMenuRow
          key={w}
          selected={w === pick.way}
          label={t(`teamFight.${w}`)}
          detail={noPlan ? t("teamFight.autoLocked") : t(`teamFight.${w}Cost`)}
          disabled={noPlan}
          // Pre-play keeps its setting across the rows.
          onClick={() => onPick({ ...pick, way: w })}
        />
      );
    }),
    <Box
      key="prePlay"
      onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}
      sx={{ pl: `${CONTROLS.menuTextInset}px`, pr: CONTROLS.pad.page, py: CONTROLS.pad.dense }}
    >
      <PrePlayRow
        value={pick.prePlay}
        onChange={(prePlay) => onPick({ ...pick, prePlay })}
        way={gameOnly ? "auto" : pick.way}
        place={place}
        search={search}
        dead={gameOnly ? t("prePlay.deadGameOnlyReason") : undefined}
      />
    </Box>,
  ];
}

/** Where a pre-play control stands: what it would play with, so each of
 *  its options is live or dead with its reason. */
export type PrePlayAt = {
  /** The way the battle is played; null = nothing picked to play yet. */
  way: FightWay | "background" | null;
  place: FightPlace | null | undefined;
  /** The battle plan's search settings; null = no battle plan. */
  search: AheadSearch | null;
  /** No goal to miss (the Demon Lord): On alone has nothing to answer,
   *  so it offers Off and "Find better skill casts" only. */
  noGoal?: boolean;
  /** Why the whole control is dead (no team picked, a team not ticked);
   *  absent = it is as the way and place say. */
  dead?: string;
};

/** A catalog reason of pre-play's, its control names filled in (rule 21). */
const prePlayReason = (t: TranslateFn, key: I18nKey): string =>
  t(key, { best: t("teamFight.best"), auto: t("teamFight.auto"), tab: t("plan.search.tab") });

/** Each option of a pre-play control at `at`: its label, and why it is
 *  dead (absent = it is live). Off is never dead. */
export function prePlayOptions(
  t: TranslateFn,
  at: PrePlayAt,
): { value: PrePlay; label: string; dead?: string; help?: string }[] {
  const whole =
    at.dead ??
    (at.way == null
      ? t("prePlay.deadNoTeamReason")
      : (() => {
          const k = prePlayDeadKey(at.way, at.place);
          return k ? prePlayReason(t, k) : undefined;
        })());
  const searchKey = at.way == null ? null : searchDeadKey(at.way, at.search);
  return PRE_PLAYS.filter((v) => !(at.noGoal && v === "on")).map((v) => {
    const label = t(`prePlay.${v}`);
    if (v === "off") return { value: v, label };
    if (whole) return { value: v, label, dead: whole };
    if (v === "search" && searchKey) return { value: v, label, dead: prePlayReason(t, searchKey) };
    return {
      value: v,
      label,
      help:
        v === "search"
          ? prePlayReason(t, "prePlay.searchFromHelp")
          : at.noGoal
            ? undefined
            : t("prePlay.about"),
    };
  });
}

/** What a pre-play control shows as picked: its value, or Off where the
 *  value it holds is dead (a value never moves with the way: a leg that
 *  goes back to Battle plan finds its setting again). A dead search shows
 *  On where On is live. */
export function prePlayShown(t: TranslateFn, value: PrePlay, at: PrePlayAt): PrePlay {
  const opts = prePlayOptions(t, at);
  const o = opts.find((x) => x.value === value);
  if (o && !o.dead) return value;
  if (value === "search" && opts.some((x) => x.value === "on" && !x.dead)) return "on";
  return "off";
}

/**
 * PRE-PLAY, ONE CONTROL EVERYWHERE: Off · On · Find
 * better skill casts beside the battle mode of every start — the Play menu,
 * every leg dialog, the Farm page. Never hidden: an option that cannot play
 * is dimmed with its reason (`prePlayOptions`). The search numbers are not
 * here: they are the battle plan's (`TeamBattle.search`).
 */
export function PrePlayRow({
  value,
  onChange,
  bare,
  ...at
}: PrePlayAt & {
  value: PrePlay;
  onChange: (next: PrePlay) => void;
  /** The caption is said by what holds the row (a `FieldRow`). */
  bare?: boolean;
}) {
  const t = useT();
  // No manual mark: a manual pins the row by its name, and each option by
  // its own (a mark would hide the options from the pins).
  return (
    <ValueRow
      bare={bare}
      label={t("prePlay.label")}
      value={prePlayShown(t, value, at)}
      onChange={onChange}
      options={prePlayOptions(t, at).map((o) => ({
        value: o.value,
        label: o.label,
        disabled: o.dead != null,
        hover: o.dead ?? o.help,
      }))}
    />
  );
}

/** The words a row's pre-play chip reads (`PrePlayChip`), its value as
 *  shown: dead reads "Pre-play: —". */
export function prePlayChipWords(t: TranslateFn, value: PrePlay, at: PrePlayAt): string {
  const whole = prePlayOptions(t, at).every((o) => o.value === "off" || o.dead);
  if (whole) return t("prePlay.chipDead");
  return prePlayLitWords(t, value, at) ?? t("prePlay.chipOff");
}

/** A routine row's lit pre-play chip: "Pre-play" or
 *  "Pre-play + better casts" as it plays; null where it is off or dead. */
export function prePlayLitWords(t: TranslateFn, value: PrePlay, at: PrePlayAt): string | null {
  const shown = prePlayShown(t, value, at);
  return shown === "search" ? t("prePlay.chipSearch") : shown === "on" ? t("prePlay.chipOn") : null;
}

/** A Play press's mark that its battle is pre-played:
 *  the press keeps the battle mode's word, and this glyph
 *  says pre-play rides along. Nothing where it does not. */
export function PrePlayMark({ on }: { on: boolean }) {
  const t = useT();
  return on ? (
    <FastForwardRounded fontSize="small" aria-label={t("prePlay.label")} role="img" />
  ) : null;
}

/**
 * ONE TEAM'S PRE-PLAY on a step that fields several
 * (per crypt, per keep, per Classic Arena team, per Grim Forest boss row):
 * the same three options as `PrePlayRow`, as a chip that reads its value — a
 * row has no room for the segments. It stays in place, dead with the reason,
 * while the row's way cannot pre-play, so a row never moves when its way
 * changes.
 */
export function PrePlayChip({
  value,
  onChange,
  ...at
}: PrePlayAt & { value: PrePlay; onChange: (next: PrePlay) => void }) {
  const t = useT();
  const opts = prePlayOptions(t, at);
  return (
    <ChoiceChip
      ariaLabel={t("prePlay.label")}
      label={prePlayChipWords(t, value, at)}
      value={prePlayShown(t, value, at)}
      options={opts.map((o) => ({
        key: o.value,
        label: o.label,
        ...(o.dead ? { disabled: o.dead } : o.help ? { lead: o.help } : {}),
      }))}
      onPick={(k) => {
        const next = PRE_PLAYS.find((x) => x === k);
        if (next) onChange(next);
      }}
    />
  );
}

/**
 * HOW THE RUN IS DRIVEN — Times, Stop after missed goals and, where the
 * place has the box, Super raid: the Run card's fields, and the "This run"
 * section of the Teams page's Play menu. One set of values for the sitting
 * (`useRunSettings`), so either screen shows what the other set.
 */
export function RunSettingFields({
  place,
  noSuperRaid,
  disabled,
}: {
  place: FightPlace | null;
  /** The game's own box decides it (the team in the game). */
  noSuperRaid?: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  const settings = useRunSettings();
  return (
    <>
      {/* The two counts share one row. */}
      <Box
        sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: CONTROLS.gap.section }}
      >
        <NumberRow
          label={t("battleRun.times")}
          hint={t("battleRun.timesUntilStopped")}
          value={settings.times}
          onChange={(n) => setRunSettings({ times: n })}
          disabled={disabled}
        />
        <NumberRow
          label={t("battleRun.stopAfterMisses")}
          hint={t("battleRun.stopAfterNever")}
          value={settings.stopAfterMisses}
          onChange={(n) => setRunSettings({ stopAfterMisses: n })}
          disabled={disabled}
        />
      </Box>
      {placeSwitches(place).superRaid && !noSuperRaid && (
        <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="hint">{t("teamFight.superRaid")}</Typography>
          <Explainer wrap tip={t("teamFight.superRaidCost")}>
            <Switch
              checked={settings.superRaid}
              disabled={disabled}
              onChange={(_, on) => setRunSettings({ superRaid: on })}
              slotProps={{ input: { "aria-label": t("teamFight.superRaid") } }}
            />
          </Explainer>
        </Stack>
      )}
    </>
  );
}

/** A team's faces for a strip — off its own slots, no roster lookup. */
function facesOf(team: FieldedTeam) {
  return team.slots.map((s) => ({ typeId: s.type_id, name: s.name, id: s.hero_id ?? undefined }));
}

/**
 * THE TEAM SUBJECT, the Run card's Team row (the one
 * "who plays", where the press is) — the champion picker's shape on the
 * Optimizer: faces, name, one line under it (its place), a caret. Empty until the user picks (with many teams a guess read
 * as "it chose an arena team for my Chimera fight").
 *
 * The list IS the Optimizer's (`TeamPickRows`): every
 * team, under the user's own sections, the same row. What this screen adds
 * rides the row rather than reordering the list — a team with nobody on its
 * field is dimmed with the reason in its hover, and a team saved for the
 * open picker's place carries a mark.
 *
 * THE TEAM IN THE GAME leads the list while the game's picker holds one
 * (a farm team that is not saved in the app yet): it
 * is the Optimizer's draft row — the subject when nothing is picked, and
 * "Save as team" at the foot is how it becomes a stored one.
 */
export function TeamSubject({
  team,
  standIn,
  savedOf,
  disabled,
  onOpen,
}: {
  team: FieldedTeam | null;
  /** The team's saved gear on each face's card — what its row in the team
   *  list shows, so a face reads the same before and after the pick. */
  savedOf?: TeamSavedOf;
  /** Shown instead of a team: the squad fighting by hand
   *  — its faces, a name and a line. */
  standIn?: { name: string; detail: string; faces: ArtFace[] };
  disabled?: boolean;
  /** Opens the subject dialog — the ONE door to what will be played. The
   *  button only shows and opens; the lists live in `battleSubjectDialog`,
   *  which is where every kind of squad is offered together. */
  onOpen: (at: HTMLElement) => void;
}) {
  const t = useT();
  const shown =
    standIn ??
    (team && { name: team.name, detail: placeLabel(t, team.place), faces: facesOf(team) });
  return (
    <>
      <Button
        onClick={(e) => onOpen(e.currentTarget)}
        disabled={disabled}
        endIcon={<ArrowDropDownRounded />}
        fullWidth
        aria-label={
          team ? t("battleRun.teamSubject", { team: team.name }) : t("battleRun.pickTeam")
        }
        sx={{
          height: CONTROLS.champPickerHeight,
          justifyContent: "flex-start",
          gap: CONTROLS.gap.toolbar,
          "& > .MuiButton-endIcon": { ml: "auto" },
        }}
      >
        {shown ? (
          <>
            {/* The strip keeps its own width; the name is what shrinks. */}
            <Box sx={{ flex: "0 0 auto", display: "flex" }}>
              {/* Our faces: Saved | Now from the team picked (Known team); the
                  squad fought by hand, her current state. */}
              <FaceStrip
                champs={shown.faces}
                count={6}
                sourceOf={ownSourceOf(standIn ? null : savedOf)}
              />
            </Box>
            <Box sx={{ minWidth: 0, flex: 1, textAlign: "left" }}>
              <TruncatedText
                variant="body"
                component="p"
                sx={{ fontWeight: 600 }}
                text={shown.name}
              />
              <TruncatedText variant="hint" text={shown.detail} />
            </Box>
          </>
        ) : (
          t("battleRun.pickTeam")
        )}
      </Button>
    </>
  );
}

/** EQUIP TEAM beside a picked team (the Battle page's Run card, the Farm
 *  page's team): shown only while `count` of the champions the run fields
 *  wear other gear than the team saved, and never while a run plays. Laid
 *  out always, so showing it moves nothing. The press opens the caller's
 *  `EquipPlanDialog` over those members. */
export function EquipTeamPress({
  count,
  blocker,
  busy,
  onEquip,
}: {
  count: number;
  blocker: string | null;
  busy?: boolean;
  onEquip: () => void;
}) {
  const t = useT();
  const shown = count > 0 && !busy;
  return (
    <Box sx={{ visibility: shown ? "visible" : "hidden" }} aria-hidden={shown ? undefined : true}>
      <IconLabel label={t("teams.equipTeam")} detail={blocker ?? t("battleRun.equipDrifted")}>
        <Button aria-label={t("teams.equipTeam")} disabled={blocker != null} onClick={onEquip}>
          <CheckroomRounded fontSize="small" />
        </Button>
      </IconLabel>
    </Box>
  );
}

/**
 * THE TOP BAR'S FIGHT PRESSES: Live · ◀ ▶ — back to
 * Live, the older battle, the newer one, then the battle on screen
 * (`FightPick`). The presses come FIRST so they never move: the name after
 * them is as long as the place it names. Giving the battle up is the Run
 * card's. Drawn as siblings of the bar (a fragment),
 * so the bar's own spacing and wrapping hold them.
 */
export function FightNav({
  live,
  onLive,
  onOlder,
  onNewer,
}: {
  /** The page follows the battle being played now. */
  live: boolean;
  onLive: () => void;
  /** Absent = no battle that way. */
  onOlder?: () => void;
  onNewer?: () => void;
}) {
  const t = useT();
  return (
    <>
      {/* "Following live" changes only what is shown: a VIEW flag, lit while
          on, so it never reads as Play. A GLYPH like
          the presses beside it: the word bought
          nothing the broadcast mark and its hover do not say. */}
      <FlagTile label={t("battle.live")} on={live} onClick={onLive}>
        <SensorsRounded fontSize="small" />
      </FlagTile>
      {/* Step through the FIGHTS, not the turns:
          turn-stepping belongs to the moves card, which owns a row per turn
          and answers the arrow keys. These walk the recorder's list, so the
          pair reads "which battle" beside the name after them. Older is
          LEFT: the list is newest-first everywhere. */}
      <IconLabel label={t("battle.prevFight")}>
        <IconButton aria-label={t("battle.prevFight")} disabled={!onOlder} onClick={onOlder}>
          <ChevronLeftRounded fontSize="small" />
        </IconButton>
      </IconLabel>
      <IconLabel label={t("battle.nextFight")}>
        <IconButton aria-label={t("battle.nextFight")} disabled={!onNewer} onClick={onNewer}>
          <ChevronRightRounded fontSize="small" />
        </IconButton>
      </IconLabel>
    </>
  );
}

/**
 * THE BATTLE ON SCREEN, and the door to every other:
 * its name, and on a past one whether it was won, on the button that opens
 * the past battles. ◀ ▶ step one at a time; this jumps to the one wanted.
 * ONE width whatever the place, ellipsed past it
 * (a five-champion arena label wrapped the whole
 * bar); the hover unrolls it.
 */
export function FightPick({
  name,
  won,
  disabled,
  onOpen,
  grow,
}: {
  /** Absent = no battle on screen: the button names the list instead. */
  name?: string;
  /** The recorder's verdict — absent on a battle still being fought. */
  won?: boolean | null;
  disabled?: boolean;
  onOpen: (at: HTMLElement) => void;
  /** Fills the room its row gives it (a phone's toolbar). */
  grow?: boolean;
}) {
  const t = useT();
  return (
    <MaybeIconLabel
      label={name ?? t("battle.pastFights")}
      detail={name && t("battle.pastFights")}
      fullWidth={grow}
    >
      <Button
        aria-label={t("battle.pastFights")}
        disabled={disabled}
        onClick={(e) => onOpen(e.currentTarget)}
        endIcon={<ArrowDropDownRounded />}
        sx={{
          gap: CONTROLS.gap.toolbar,
          width: grow ? "100%" : CONTROLS.fieldW.fight,
          minWidth: 0,
          justifyContent: "flex-start",
          "& > .MuiButton-endIcon": { ml: "auto" },
        }}
      >
        <Typography
          variant="body"
          data-fight-name
          sx={{ ...TRUNCATES, ...ELLIPSES, fontWeight: 600 }}
        >
          {name ?? t("battle.pastFights")}
        </Typography>
        {/* The SAME mark the past-battles list wears. */}
        {won != null && <OutcomeMark victory={won} />}
      </Button>
    </MaybeIconLabel>
  );
}

/** One verb of a playing run. */
type RunVerb = {
  icon: React.ReactNode;
  label: string;
  detail: string;
  onClick: () => void;
  /** Dead, and why — said in the hover instead of the detail. */
  locked?: string;
  /** Pressed, and the game not done with it yet: the glyph turns, faded. */
  busy?: boolean;
};

/** A pressed verb, faded while the game works on it. */
const busySx = { opacity: 0.6, transition: "opacity 1.2s" } as const;

/**
 * WHAT CAN BE DONE TO A PLAYING RUN, in the Play control's own slot: the
 * first verb worded, the rest glyph segments with the words in their hover.
 * Pause leads where the run can be held, then "Stop after this one" where
 * more than one battle plays, and the hard stop always.
 */
export function RunningPresses({
  price,
  lead,
  pause,
  onFinish,
  onStop,
  locked,
}: {
  /** The battle's price, so Finish and Stop can say what becomes of it. */
  price: PriceNow | null;
  /** A worded verb ahead of the rest — Join, during a battle by hand. */
  lead?: RunVerb;
  /** `detail` replaces Pause's hover — what it does there. */
  pause?: { on: boolean; onToggle: () => void; locked?: string; detail?: string };
  /** Absent = no run to finish (a battle no run of ours plays). */
  onFinish?: () => void;
  /** `closeGame` is the Demon Lord's, asked for here first. */
  onStop: (how?: { closeGame?: boolean }) => void;
  /** Finish and Stop are dead for now, and why (a routine's call-off of a
   *  Live Arena search, waiting for the game's answer). */
  locked?: string;
}) {
  const t = useT();
  const confirm = useConfirm();
  // What was pressed, while the game is slow to answer it
  // (a press looked like nothing happened): the pressed glyph
  // turns and fades, nothing moves. A Finish asked can still be cut short by
  // Stop; once Stop is asked, both wait. The presses go when the run does.
  const [asked, setAsked] = useState<"finish" | "stop" | null>(null);
  // A Stop the game dropped (a routine's Live Arena search that found an
  // enemy first: the lock clears, the run plays on) is pressable again.
  const [lockedWas, setLockedWas] = useState(locked);
  if (locked !== lockedWas) {
    setLockedWas(locked);
    if (locked == null && asked === "stop") setAsked(null);
  }
  // STOP at the Demon Lord closes the game — asked first, every time.
  const stop = async () => {
    if (asked === "stop") return;
    if (!stopClosesGame(price)) {
      setAsked("stop");
      return onStop();
    }
    const ok = await confirm({
      title: t("battleRun.closeGameTitle"),
      detail: t("battleRun.closeGameDetail"),
      action: t("battleRun.closeGame"),
    });
    if (!ok) return;
    setAsked("stop");
    onStop({ closeGame: true });
  };
  const finish = () => {
    if (asked || !onFinish) return;
    setAsked("finish");
    onFinish();
  };
  const cost = price && price.items.length ? costWords(t, price.items) : null;
  const verbs: RunVerb[] = [
    ...(lead ? [lead] : []),
    ...(pause
      ? [
          pause.on
            ? {
                icon: <PlayArrowRounded />,
                label: t("battleRun.resume"),
                detail: t("battleRun.resumeDetail"),
                onClick: pause.onToggle,
              }
            : {
                icon: <PauseRounded />,
                label: t("battleRun.pause"),
                detail:
                  pause.detail ?? t("battleRun.pauseDetail", { resume: t("battleRun.resume") }),
                onClick: pause.onToggle,
                locked: pause.locked,
              },
        ]
      : []),
    ...(onFinish
      ? [
          {
            // The chequered flag: the battle is played to its line, then the
            // run ends. Not the plain flag, which is Give up on this same
            // page, and not a square, which read as a second Stop beside the
            // real one.
            icon: <SportsScoreRounded />,
            label: t("battleRun.finish"),
            detail: [
              t("battleRun.finishTip"),
              ...(price && cost ? [finishDetail(t, price)] : []),
            ].join(" · "),
            onClick: finish,
            locked,
            busy: asked === "finish",
          },
        ]
      : []),
    {
      icon: <StopRounded />,
      label: t("battleRun.stop"),
      detail: stopDetail(t, price),
      onClick: () => void stop(),
      locked,
      busy: asked === "stop",
    },
  ];
  const [first, ...rest] = verbs;
  return (
    <>
      <Box sx={{ flex: 1, minWidth: 0, display: "flex" }}>
        <Explainer wrap fullWidth tip={first.locked ?? first.detail}>
          <Button
            variant="primary"
            fullWidth
            disabled={first.locked != null}
            aria-busy={first.busy || undefined}
            startIcon={first.busy ? <PressSpinner /> : first.icon}
            onClick={first.onClick}
            sx={{ ...runPressSx(false), ...(first.busy && busySx) }}
          >
            {first.label}
          </Button>
        </Explainer>
      </Box>
      {rest.map((v) =>
        v.locked != null ? (
          <IconLabel key={v.label} label={v.label} detail={v.locked}>
            <Button variant="primary" aria-label={v.label} disabled sx={runSegmentSx()}>
              {v.icon}
            </Button>
          </IconLabel>
        ) : (
          <IconLabel key={v.label} label={v.label} detail={v.detail}>
            <Button
              variant="primary"
              aria-label={v.label}
              aria-busy={v.busy || undefined}
              onClick={v.onClick}
              sx={{ ...runSegmentSx(), ...(v.busy && busySx) }}
            >
              {v.busy ? <PressSpinner /> : v.icon}
            </Button>
          </IconLabel>
        ),
      )}
    </>
  );
}

/** A PLAYING RUN'S PRESSES away from the Battle page — the Teams page's
 *  Play slot while its team plays: the Run card's
 *  own control, priced at the team's place. */
export function PlayingRunPresses({ team, how }: { team: FieldedTeam; how: FightHow }) {
  const app = useApp();
  const { battleRun, battleRunPaused } = useBattleRun();
  const cost = usePlaceCost(
    team.place ? { place: team.place, switches: switchesOf(how, team) } : null,
    false,
  );
  const t = useT();
  // While it tries better moves, the Battle page's lead press leads here too.
  const looking = battleRun?.step?.k === "searching";
  return (
    <RunningPresses
      price={priceNow(cost, null, Object.keys(app.resources ?? {}))}
      lead={
        looking
          ? {
              icon: <PlayArrowRounded />,
              label: t("battleRun.playBest"),
              detail: t("battleRun.playBestDetail"),
              onClick: app.playBestSoFar,
            }
          : undefined
      }
      pause={{ on: battleRunPaused, onToggle: () => app.pauseBattleRun(!battleRunPaused) }}
      onFinish={app.finishBattleRun}
      onStop={app.stopBattleRun}
    />
  );
}

/** When the game takes a price, as the Play press's hover says it. */
const CHARGED_WORDS: Record<PlaceCost["charged"], I18nKey> = {
  start: "battleRun.costAtStart",
  win: "battleRun.costOnWin",
  accept: "battleRun.costOnAccept",
  finish: "battleRun.costAtFinish",
};

/** What FINISH does to the price of the battle being fought. */
const FINISH_COST: Record<PlaceCost["charged"], I18nKey> = {
  start: "battleRun.finishCostStart",
  win: "battleRun.finishCostWin",
  accept: "battleRun.finishCostAccept",
  finish: "battleRun.finishCostFinish",
};

/** What STOP does to it (`stopKeeps`): kept for a win or an accept, spent
 *  at the start, and kept at the Demon Lord only by closing the game. */
const STOP_COST: Record<PlaceCost["charged"], I18nKey> = {
  win: "battleRun.stopKeptWin",
  accept: "battleRun.stopKeptAccept",
  start: "battleRun.stopSpent",
  finish: "battleRun.stopCloseGame",
};

/** What STOP's hover and its question say it does to the battle's price.
 *  A win-only price with energy spent anyway says both halves. */
function stopDetail(t: TranslateFn, price: PriceNow | null): string {
  if (!price?.items.length) return t("battleRun.stopTip");
  return price.spent.length
    ? t("battleRun.stopKeptWinSpent", {
        cost: costWords(t, winOnly(price)),
        spent: costWords(t, price.spent),
      })
    : t(STOP_COST[price.charged], { cost: costWords(t, price.items) });
}

/** What FINISH's hover says it does to the battle's price. */
function finishDetail(t: TranslateFn, price: PriceNow): string {
  return price.spent.length
    ? t("battleRun.finishCostWinSpent", {
        cost: costWords(t, winOnly(price)),
        spent: costWords(t, price.spent),
      })
    : t(FINISH_COST[price.charged], { cost: costWords(t, price.items) });
}

/** A price as words: "1 Alliance Chimera Keys". */
function costWords(t: TranslateFn, items: readonly CostItem[]): string {
  return items
    .map((i) =>
      t("battleRun.costAmount", { n: fmtNum(i.amount), resource: resourceLabel(i.resource) }),
    )
    .join(t("battleRun.costJoin"));
}

/**
 * WHAT ONE BATTLE AT THE TEAM'S PLACE COSTS, Super
 * Raid's included. Static data, so it is known before anything is opened;
 * null where the place's price is not read, or offline.
 *
 * The place's last price stands while Super Raid's is read: a price that
 * went missing for that moment took the rows it draws with it.
 * `subjectOf` widens that for a screen where the PLACE is a
 * setting too (`oneSubject`).
 */
export function usePlaceCost(
  at: { place: FightPlace; switches: FightSwitches } | null,
  offline: boolean,
  subjectOf: (key: string) => string = subjectOfEpochKey,
): PlaceCost | null {
  const [costOf, setCost] = useKeyedResult<PlaceCost | null>({ subjectOf });
  const key =
    at && hasPlace(at.place) && !offline
      ? `${JSON.stringify(at.place)}|${at.switches.superRaid}`
      : "";
  useEffect(() => {
    if (!key || !at) return;
    let alive = true;
    void api
      .placeCost(at.place, at.switches)
      .catch(() => null)
      .then((c) => alive && setCost(key, c));
    return () => {
      alive = false;
    };
    // The key IS the place and the box; `at` changes identity on every
    // render of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return key ? costOf(key) : null;
}

/** The OPEN picker's own price, re-read while one is up — the game's figure
 *  for the battle it would start. Polled, because nothing announces the
 *  player switching stages inside the picker. */
function usePickerPrice(pickerOpen: boolean, offline: boolean): PickerPriceRow[] | null {
  const [rowsOf, setRows] = useKeyedResult<PickerPriceRow[] | null>();
  const key = pickerOpen && !offline ? "open" : "";
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const ask = () =>
      void api
        .pickerPrice()
        .catch(() => null)
        .then((r) => alive && setRows(key, r));
    ask();
    const timer = setInterval(ask, LIVE_PICKER_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [key, setRows]);
  return key ? rowsOf(key) : null;
}

/** The price ON the Play press: each resource's art and amount. The words
 *  are the press's hover, so this is drawn for the eye only. */
function CostMark({ items }: { items: readonly CostItem[] }) {
  return (
    <Stack
      direction="row"
      aria-hidden
      sx={{
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
        flex: "none",
        ml: CONTROLS.gap.toolbar,
      }}
    >
      {items.map((i) => (
        <Stack
          key={i.resource}
          direction="row"
          sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}
        >
          <GameIcon kind="resource" id={i.resource} size={16} fallback="◆" />
          <Box component="span" sx={TABULAR}>
            {fmtNum(i.amount)}
          </Box>
        </Stack>
      ))}
    </Stack>
  );
}

/**
 * ◆ RUN — the Optimizer's Run card, for a fight: what the next press will do
 * (place, how it fights, the sitting's numbers) and the press itself, one
 * split control. The primary half does the sensible thing — here, on the
 * picker the game has open, else at the team's place — and the caret holds
 * the other. Going to its place while a picker is open asks first: that is
 * navigation away from something the user set up.
 */
export function RunCard({
  team,
  pickerOpen,
  busy,
  disabled,
  onPlay,
  onFinish,
  onPlayBest,
  onStop,
  pause,
  startHow,
  onGiveUp,
  liveFight,
  onPickTeam,
  pickerDiffers,
  onFieldHere,
  pickerPlace,
  inGame,
  teamSavedOf,
  equip,
  bar,
}: {
  /** Drawn as the page's toolbar row — team,
   *  place, press — with the run's settings and `more` (the Record card)
   *  in a side sheet behind one glyph. */
  bar?: { more?: ReactNode; compact?: boolean };
  team: FieldedTeam | null;
  /** The team's saved gear on its faces' cards (`TeamSubject`). */
  teamSavedOf?: TeamSavedOf;
  pickerOpen: boolean;
  /** Opens the team list at the Team row. Absent = no row (a shot). */
  onPickTeam?: (at: HTMLElement) => void;
  /** The open picker holds other champions than the team Play will field. */
  pickerDiffers?: boolean;
  /** Puts the team on the open picker now — the glyph beside the Team row
   *  while the picker holds others. */
  onFieldHere?: () => void;
  /** Where the open picker is; null when it cannot be read. */
  pickerPlace?: FightPlace | null;
  /** The subject is the team in the game — the picker's squad as it stands:
   *  only what the game runs, and only where it stands. */
  inGame?: boolean;
  /** EQUIP TEAM beside the Team row: the team's saved gear back on the
   *  members Play fields. `count` is how many of them wear other gear — 0
   *  hides the glyph IN PLACE (its slot is laid out whenever this is given,
   *  so the press that equips them never moves the row). `blocker` dims it
   *  with its reason. Absent = no slot (no saved team behind the subject). */
  equip?: { count: number; blocker: string | null; onEquip: () => void };
  /** A run is playing: the press waits for it. */
  busy: boolean;
  disabled?: boolean;
  onPlay: (team: FieldedTeam, options: RunOptions) => void;
  /** FINISH — this battle plays out (no retry), then the run stops; the
   *  press in Play's slot while a run plays (docs/battle-runs.md). */
  onFinish: () => void;
  /** While a checked-ahead battle looks for better moves: stop looking and
   *  play the best found so far — the playing run's worded press then.
   *  Absent = it is not looking. */
  onPlayBest?: () => void;
  /** STOP — out of the battle now, spending as little as the place allows.
   *  `closeGame` is the Demon Lord's, asked for here first. */
  onStop: (how?: { closeGame?: boolean }) => void;
  /** The run plays the turns itself, so it can be held at one: whether it is,
   *  and the switch. Absent = nothing to hold (the game plays, no run). */
  pause?: { on: boolean; onToggle: () => void; locked?: string };
  /** The team in the game: how its picker's boxes stand — the press's way
   *  when none was picked, and its Super raid (no field of ours: the game's
   *  box is what plays). Absent = the team's default way (`defaultWay`),
   *  Super raid as the run's setting stands. */
  startHow?: FightHow;
  /** A live battle no run of ours is playing (fought by hand, or driven by
   *  the plan): the caret menu's way out of it (while
   *  a run plays its Stop does this; absent = nothing to give up). */
  onGiveUp?: () => void;
  /** A battle runs in the game that no run of ours plays:
   *  Play's slot is then its STOP, priced at ITS place (null =
   *  a place whose price is not known), and a team picked can join it from
   *  the caret. */
  liveFight?: {
    place: FightPlace | null;
    onStop: (how?: { closeGame?: boolean }) => void;
    /** Our champions on the board — who fights it. */
    board: ArtFace[];
    /** Pause during it: the game's Auto off. */
    onAutoOff: () => void;
  };
}) {
  const t = useT();
  // "Play the best so far" was pressed: it stays dead until the look ends.
  const [bestAsked, setBestAsked] = useState(false);
  if (!onPlayBest && bestAsked) setBestAsked(false);
  const confirm = useConfirm();
  // What the press plays: the way picked in its caret this sitting (shared
  // with the Teams page), else the picker's own boxes (the team in the
  // game), else the team's default.
  const picked = usePickedPlay(team?.id ?? null);
  const settings = useRunSettings();
  const pressHow: FightHow = {
    ...(team ? pressPickOf(team, picked, startHow?.way) : { way: "auto", prePlay: "off" }),
    superRaid: startHow?.superRaid ?? settings.superRaid,
  };
  // The battle fought decides the price: the running one's while it is no
  // run's, else the team's.
  const fighting = liveFight != null && !busy;
  const cost = usePlaceCost(
    fighting
      ? // ponytail: the running battle's boxes are not read, so Super Raid's
        // double price is missed in its Stop's hover.
        liveFight.place && { place: liveFight.place, switches: NO_SWITCHES }
      : team?.place
        ? { place: team.place, switches: switchesOf(pressHow, team) }
        : null,
    disabled === true,
  );
  const live = usePickerPrice(pickerOpen, disabled === true);
  const have = useAppOptional()?.resources ?? null;
  // The press sets the picker's Super Raids box: its price as the box stands
  // now is not the battle's, as for the run's own check (`payNext`).
  const box = !fighting && placeSwitches(team?.place ?? null).superRaid;
  const price = priceNow(cost, pickerPriceFor(live, cost, box), Object.keys(have ?? {}));
  // The price in the Play press's hover: what one battle takes (and a later
  // win, where the static read cannot tell which applies), when the game
  // takes it, and what the account holds.
  const costDetail = !price
    ? undefined
    : !price.items.length && !price.unread && !price.later
      ? t("battleRun.costFree")
      : [
          price.items.length
            ? t("battleRun.costPerBattle", { cost: costWords(t, price.items) })
            : price.unread
              ? t("battleRun.costUnread")
              : t("battleRun.costFree"),
          ...(price.later
            ? [
                price.later.length
                  ? t("battleRun.costLaterWin", { cost: costWords(t, price.later) })
                  : t("battleRun.costLaterFree"),
              ]
            : []),
          price.spent.length
            ? t("battleRun.costOnWinSpent", { spent: costWords(t, price.spent) })
            : t(CHARGED_WORDS[price.charged]),
          ...(have
            ? price.items.map((i) =>
                t("battleRun.costHave", {
                  n: fmtNum(have[i.resource] ?? 0),
                  resource: resourceLabel(i.resource),
                }),
              )
            : []),
        ].join(" · ");
  // A battle no run of ours plays may be one fought by hand: asked first
  // (the Demon Lord's close-game Stop was asked already).
  const stop = async (how?: { closeGame?: boolean }) => {
    if (!fighting) return onStop(how);
    if (!how?.closeGame) {
      const ok = await confirm({
        title: t("battle.giveUpTitle"),
        detail: stopDetail(t, price),
        action: t("battleRun.stop"),
      });
      if (!ok) return;
    }
    liveFight.onStop(how);
  };
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  // A run CLOSES the menu, never merely hides it: the caret's slot is the
  // run's while it plays, and a menu only HIDDEN behind `busy` sprang back
  // open on its own the moment the run ended. Adjusted during render (React's
  // own answer to "derive state from a prop"), so no effect and no extra pass.
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (busy && menuAt) setMenuAt(null);
  }
  // THE MENU IS THE PLAY CONTROL'S, and as wide as it. A `PickMenu` defaults
  // to the width of a row you pick a SAVED THING from — six portraits, a
  // name, a status, a date, actions — and this one holds two verbs: at that
  // default it opened some 700px wide under a 530px button, most of it empty.
  // Hung off the whole control rather than the
  // caret, so it sits under the button it belongs to, edge to edge.
  const groupRef = useRef<HTMLDivElement | null>(null);
  const [menuW, setMenuW] = useState<number | undefined>(undefined);
  const openMenu = () => {
    const group = groupRef.current;
    if (!group) return;
    setMenuW(group.offsetWidth);
    setMenuAt(group);
  };
  // The Play menu's settings as every press carries them
  // (`rememberedRunOptions`), with this press's own way.
  const options = (useHere: boolean, how: FightHow): RunOptions => ({
    ...rememberedRunOptions(how, useHere),
    how,
  });
  const canPlace = team != null && !inGame && hasPlace(team.place);
  const blocker = disabled
    ? t("battle.offline", { page: t("nav.home") })
    : !team
      ? t("battleRun.pickTeamFirst")
      : busy
        ? t("battleRun.busy")
        : !pickerOpen && !canPlace
          ? t("battleRun.useHereNoPicker")
          : null;
  // A BATTLE BY HAND: the card is about it. Join is
  // the team's only while its champions are the ones fighting; else the
  // Team row is the squad on the board, played by hand.
  const joinable =
    fighting &&
    team != null &&
    teamOnBoard(
      team.slots,
      liveFight.board.map((b) => b.typeId),
    );
  const joinBlocker = disabled
    ? t("battle.offline", { page: t("nav.home") })
    : !joinable
      ? t("battleRun.joinNotFighting")
      : null;
  const playHere = (how = pressHow) => team && onPlay(team, options(true, how));
  const playAtPlace = async (how = pressHow) => {
    if (!team) return;
    if (pickerOpen) {
      const ok = await confirm({
        title: t("battleRun.leavePickerTitle"),
        detail: t("battleRun.leavePickerDetail", { place: placeLabel(t, team.place) }),
        action: t("battleRun.playAtPlace"),
      });
      if (!ok) return;
    }
    onPlay(team, options(false, how));
  };
  /** The press's own target: here while a picker is open, else its place. */
  const start = () => (pickerOpen ? playHere() : void playAtPlace());
  const placeText = team ? placeLabel(t, team.place) : "";
  // THE PICKER IS ELSEWHERE (a team saved for the
  // Hydra on Nightmare, the picker open on Brutal): the press plays the
  // picker, so the Place row names it and a line says it is not the team's.
  const here = pickerOpen && !inGame ? (pickerPlace ?? null) : null;
  const elsewhere = here != null && team?.place != null && !samePlace(here, team.place);
  // The ways head the caret while nothing runs: a pick sets what the press
  // plays, and the menu stays open on it.
  const wayRows =
    team && !busy && !fighting
      ? [
          ...playWayRows(t, {
            place: team.place,
            search: team.plan.length > 0 ? team.search : null,
            pick: pressHow,
            onPick: (pick) => pickPlay(team.id, pick),
            gameOnly: inGame,
          }),
          <Divider key="waysEnd" />,
        ]
      : [];
  const teamPart = (
    <>
      {onPickTeam && (
        <Stack spacing={CONTROLS.gap.wrap}>
          {/* A phone's bar: the picker says what it is ("Team in the game"),
              so the caption's line goes to the board. */}
          {!bar?.compact && <Typography variant="hint">{t("battleRun.team")}</Typography>}
          {/* The picker holds others: a glyph beside the team puts it there
— the name gives up the room, never the
                faces. */}
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <TeamSubject
                team={team}
                savedOf={teamSavedOf}
                standIn={
                  fighting && !joinable
                    ? {
                        name: t("battleRun.gameTeam"),
                        detail: t("battleRun.playedByHand"),
                        faces: liveFight.board,
                      }
                    : undefined
                }
                disabled={busy}
                onOpen={onPickTeam}
              />
            </Box>
            {pickerDiffers && onFieldHere && !busy && (
              <IconLabel label={t("battleRun.fieldHere")} detail={t("battleRun.pickerDiffers")}>
                <Button aria-label={t("battleRun.fieldHere")} color="warning" onClick={onFieldHere}>
                  <SwapHorizRounded fontSize="small" />
                </Button>
              </IconLabel>
            )}
            {equip && <EquipTeamPress {...equip} busy={busy} />}
          </Stack>
        </Stack>
      )}
    </>
  );
  // The place row has nothing to name: a battle by hand somewhere unread, or
  // no team and no picker open.
  const placeEmpty = fighting ? !liveFight.place : !team && here == null;
  const placePart = (
    <>
      {/* WHERE AND HOW OFTEN, one row: the place,
            and the team's retry budget — read here, set on its Goal, shown
            where the run that spends it is pressed. The picker elsewhere:
            the press plays there, said in the warning colour.
            A battle by hand is no run of ours: its place only. */}
      <RailRow
        // No team, no retry budget: the row names the place alone.
        label={t(fighting || !team ? "battleRun.place" : "battleRun.placeRetriesLabel")}
        value={
          fighting
            ? liveFight.place
              ? placeLabel(t, liveFight.place)
              : NO_VALUE
            : team
              ? t("battleRun.placeRetries", {
                  place:
                    elsewhere && here
                      ? t("battleRun.placeElsewhere", {
                          place: placeText,
                          here: placeLabel(t, here),
                        })
                      : here
                        ? placeLabel(t, here)
                        : placeText,
                  retries: retryText(t, team.battleGoal.retry),
                })
              : // No team yet: the press plays the picker the game has
                // open, so its place still stands here.
                here
                ? placeLabel(t, here)
                : NO_VALUE
        }
        valueColor={elsewhere && !busy ? "warning.main" : undefined}
      />
    </>
  );
  const settingsPart = (
    <>
      {!fighting && (
        <RunSettingFields
          place={team?.place ?? null}
          noSuperRaid={startHow != null}
          disabled={disabled || busy}
        />
      )}
    </>
  );
  const pressPart = (
    <>
      {/* The press and its caret, ONE segmented control — the Optimizer's.
            While a run plays the SAME slot holds what can be done to it, every
            verb a press of its own (no menu to open for
            a stop): the worded one first, the others as glyph segments. */}
      <Box ref={groupRef} sx={{ ...runGroupSx(), mt: CONTROLS.gap.toolbar }}>
        {busy || fighting ? (
          <>
            <RunningPresses
              // A run's presses and a battle by hand's are two: what was
              // pressed in the run does not stay pressed after it.
              key={busy ? "run" : "hand"}
              price={price}
              // The playing run's own shape: Join
              // leads, then Pause — here the game's Auto off — and Stop.
              lead={
                !fighting && onPlayBest
                  ? {
                      icon: <PlayArrowRounded />,
                      label: t("battleRun.playBest"),
                      detail: t("battleRun.playBestDetail"),
                      locked: bestAsked ? t("battleRun.playBestAsked") : undefined,
                      onClick: () => {
                        setBestAsked(true);
                        onPlayBest();
                      },
                    }
                  : fighting
                    ? {
                        icon: <PlayArrowRounded />,
                        label: t("battleRun.joinWith", { team: markName(team?.name ?? "") }),
                        detail: t("battleRun.joinDetail"),
                        locked: joinBlocker ?? undefined,
                        onClick: () => team && onPlay(team, options(false, pressHow)),
                      }
                    : undefined
              }
              pause={
                busy
                  ? pause
                  : fighting
                    ? {
                        on: false,
                        onToggle: liveFight.onAutoOff,
                        detail: t("battleRun.autoOffDetail"),
                      }
                    : undefined
              }
              onFinish={busy ? onFinish : undefined}
              onStop={(how) => void stop(how)}
            />
            {fighting && (
              <IconLabel label={t("battleRun.otherWays")}>
                <Button
                  variant="primary"
                  aria-label={t("battleRun.otherWays")}
                  onClick={openMenu}
                  sx={runCaretSx(false)}
                >
                  <ArrowDropDownRounded fontSize="small" />
                </Button>
              </IconLabel>
            )}
          </>
        ) : (
          <>
            <Box sx={{ flex: 1, minWidth: 0, display: "flex" }}>
              <Explainer
                wrap
                fullWidth
                tip={
                  blocker ?? (
                    // The press names the way; its hover adds who and where.
                    <TipContent
                      lead={nameMarks(
                        t("battleRun.playsWho", {
                          team: markName(team?.name ?? ""),
                          where: pickerOpen
                            ? t("battleRun.playHereDetail")
                            : t("battleRun.playAtPlaceDetail", { place: placeText }),
                        }),
                      )}
                      note={costDetail}
                    />
                  )
                }
              >
                <Button
                  {...manualMark("battleRun.play")}
                  // Its words follow the team's way; tests find it by this.
                  data-testid="play-press"
                  variant="primary"
                  fullWidth
                  disabled={blocker != null}
                  startIcon={<PlayArrowRounded />}
                  onClick={() => start()}
                  sx={runPressSx(false)}
                >
                  <Box
                    component="span"
                    sx={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {/* The press says what it will do: the way played. */}
                    {team ? t(`teamFight.${pressHow.way}`) : t("battleRun.play")}
                  </Box>
                  <PrePlayMark on={team != null && runPrePlay(pressHow, team) !== "off"} />
                  {price && price.items.length > 0 && <CostMark items={price.items} />}
                </Button>
              </Explainer>
            </Box>
            <IconLabel label={t("battleRun.otherWays")}>
              <Button
                variant="primary"
                aria-label={t("battleRun.otherWays")}
                onClick={openMenu}
                sx={runCaretSx(blocker != null)}
              >
                <ArrowDropDownRounded fontSize="small" />
              </Button>
            </IconLabel>
          </>
        )}
      </Box>
    </>
  );
  const menuPart = (
    <>
      {/* The caret's verbs, in the app's one menu container: the two ways
            to play. */}
      <PickMenu
        anchorEl={menuAt}
        open={menuAt != null}
        onClose={() => setMenuAt(null)}
        width={menuW}
        rowCount={wayRows.length + (fighting ? (onGiveUp ? 1 : 0) : onGiveUp ? 3 : 2)}
        neverFilter
      >
        {wayRows}
        {!busy && !fighting && (
          <PlayTargetRows
            here={{
              disabled: blocker != null || !pickerOpen,
              detail: pickerOpen ? t("battleRun.playHereDetail") : t("battleRun.useHereNoPicker"),
              onClick: () => {
                setMenuAt(null);
                playHere();
              },
            }}
            there={{
              disabled: disabled || busy || !canPlace,
              detail: inGame
                ? t("battleRun.gameTeamStays")
                : canPlace
                  ? t("battleRun.playAtPlaceDetail", { place: placeText })
                  : t("teamFight.nowhere"),
              onClick: () => {
                setMenuAt(null);
                void playAtPlace();
              },
            }}
          />
        )}
        {!busy && onGiveUp && (
          <GiveUpRow
            onClick={() => {
              setMenuAt(null);
              onGiveUp();
            }}
          />
        )}
      </PickMenu>
    </>
  );
  if (bar)
    return (
      <RunBar
        compact={bar.compact}
        team={teamPart}
        // The bar spends no room on a place nobody named.
        place={placeEmpty ? null : placePart}
        press={pressPart}
        settings={settingsPart}
        more={bar.more}
        menu={menuPart}
      />
    );
  return (
    <Card title={t("battleRun.console")} tip={t("battleRun.cardTip")}>
      <Stack spacing={0.75}>
        {teamPart}
        {/* No line for a place nobody named. */}
        {!placeEmpty && placePart}
        {settingsPart}
        {pressPart}
        {menuPart}
      </Stack>
    </Card>
  );
}

/** The Run card as a toolbar row. The row
 *  wraps — team first, then place and press — and the settings that are set
 *  once per sitting wait in a side sheet behind one glyph. */
function RunBar(p: {
  /** A phone: ONE line — the press and one glyph; the team, the place and
   *  the settings wait in the sheet behind it. */
  compact?: boolean;
  team: ReactNode;
  place: ReactNode;
  press: ReactNode;
  settings: ReactNode;
  more?: ReactNode;
  menu: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-end",
        columnGap: CONTROLS.gap.section,
        rowGap: CONTROLS.gap.toolbar,
      }}
    >
      {!p.compact && <Box sx={{ flex: "2 1 320px", minWidth: 0 }}>{p.team}</Box>}
      {!p.compact && p.place && <Box sx={{ flex: "0 1 auto", minWidth: 0 }}>{p.place}</Box>}
      <Stack
        direction="row"
        sx={{ flex: "1 1 260px", minWidth: 0, gap: CONTROLS.gap.toolbar, alignItems: "center" }}
      >
        {/* The press group's own top margin is for the card's stack: on
            this line it stands centred with the glyph beside it. */}
        <Box sx={{ flex: 1, minWidth: 0, "& > *": { mt: "0 !important" } }}>{p.press}</Box>
        <IconLabel label={t("battleRun.more")}>
          <Button aria-label={t("battleRun.more")} onClick={() => setOpen(true)}>
            <TuneRounded fontSize="small" />
          </Button>
        </IconLabel>
      </Stack>
      {p.menu}
      <Sheet open={open} onClose={() => setOpen(false)} heading={t("battleRun.console")}>
        <Stack spacing={0.75}>
          {p.compact && p.team}
          {p.compact && p.place}
          {p.settings}
        </Stack>
        {p.more}
      </Sheet>
    </Box>
  );
}

type TargetRow = { disabled?: boolean; detail: string; onClick: () => void };

/** Play's two targets in its caret: the open team picker, or the team's own
 *  place. Apart from the card so the page manual can draw them. */
export function PlayTargetRows({ here, there }: { here: TargetRow; there: TargetRow }) {
  const t = useT();
  return (
    <>
      <MenuRow dense icon={<MenuIcon of="play" />} label={t("battleRun.playHere")} {...here} />
      <MenuRow
        dense
        icon={<MenuIcon of="goAndPlay" />}
        label={t("battleRun.playAtPlace")}
        {...there}
      />
    </>
  );
}

/** The caret's way out of a battle no run plays. */
export function GiveUpRow({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <MenuRow
      dense
      destructive
      icon={<MenuIcon of="giveUp" />}
      label={t("battleRun.giveUp")}
      detail={t("battleRun.giveUpDetail")}
      onClick={onClick}
    />
  );
}

/** A rail row whose value is typed: the label left, a narrow number field
 *  right, the hover saying what 0 means. */
function NumberRow({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <Stack
      direction="row"
      sx={{
        justifyContent: "space-between",
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        minWidth: 0,
      }}
    >
      <TruncatedText variant="hint" text={label} />
      <Explainer wrap tip={hint}>
        {/* The field's own width is the Stats tab's; a rail row is narrower. */}
        <Box sx={{ width: CONTROLS.runNumberW, "& .MuiTextField-root": { width: "100%" } }}>
          {/* COMMITTED ON LEAVING, never per keystroke: each report writes
              the whole config file and re-renders every `useApp()` consumer,
              and nothing acts on a half-typed count — "100" would otherwise
              land as 1, then 10, then 100. */}
          <NumberField
            value={value}
            commitOnBlur
            min={0}
            onChange={(raw) => onChange(whole(raw, value))}
            disabled={disabled}
          />
        </Box>
      </Explainer>
    </Stack>
  );
}

/** A whole number from a typed field; the old value when it is not one.
 *  A negative is refused rather than raised to 0: 0 means "until you stop
 *  it" / "never", the opposite of what a slip of the minus key asked for. */
function whole(raw: string, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && raw.trim() !== "" ? Math.floor(n) : fallback;
}

/** WHAT THE RUN IS DOING, as one glyph: the words are its hover (a line of text per step made the card a wall of it, and a
 *  word badge was still too much). While a play-ahead runs the hover carries
 *  its count-down too, the Moves card's own (`useAheadEta`). */
function NowMark({ step }: { step: RunStep }) {
  const t = useT();
  const words = runStepWords(t, step);
  // To the END is the only reach a run's play-ahead has, hence the open one.
  const eta = useAheadEta(Number.MAX_SAFE_INTEGER);
  const wait =
    step.k !== "ahead" || !eta
      ? null
      : eta.seconds > AHEAD_ETA_MAX_S
        ? t("runStep.aheadMoves", { n: eta.moves })
        : t("runStep.aheadEta", { n: eta.moves, span: spanLabel(t, eta.seconds * 1000) });
  return (
    <StatusMark
      // ONE turning glyph while it searches: the bar's.
      // The header names the step with a still one.
      icon={step.k === "searching" ? <ManageSearchRounded fontSize="inherit" /> : STEP_ICON[step.k]}
      label={words.line}
      detail={wait ?? undefined}
      color={words.color}
    />
  );
}

/** The turning glyph of a long wait (`STEP_ICON`'s play-ahead and search,
 *  the Routine page's battle still playing). */
const TURNING = <AutorenewRounded fontSize="inherit" sx={TURNING_SX} />;

/** A battle still playing, where its ending will stand (the Routine page's
 *  Today): the turning glyph, "Playing" on hover. */
export function PlayingMark() {
  const t = useT();
  return (
    <StatusMark
      icon={TURNING}
      label={t("routine.stateLive")}
      detail={t("routine.logPlayingDetail")}
      color="primary"
    />
  );
}

/** One glyph per step. */
const STEP_ICON: Record<RunStep["k"], React.ReactNode> = {
  opening: <TravelExploreRounded fontSize="inherit" />,
  reentering: <ReplayRounded fontSize="inherit" />,
  gap: <HourglassEmptyRounded fontSize="inherit" />,
  starting: <PlayArrowRounded fontSize="inherit" />,
  waitingStart: <HourglassEmptyRounded fontSize="inherit" />,
  // THE ONE STEP THAT TURNS: a play-ahead is the long wait of a try, and a
  // still glyph there reads as a hang. The run
  // queue's own "happening now" mark — the same glyph, the same slow lap
  // (`SPIN_ANIMATION`) — so the two screens say it one way. Stillness for
  // whoever asked for it: the glyph and its colour stay, the lap goes.
  ahead: TURNING,
  // The search is the same long wait, a longer one: the same turning glyph.
  searching: TURNING,
  playing: <SportsMmaRounded fontSize="inherit" />,
  gamePlays: <SportsMmaRounded fontSize="inherit" />,
  givingUp: <FlagRounded fontSize="inherit" />,
  waitingResult: <HourglassEmptyRounded fontSize="inherit" />,
  accepting: <DoneRounded fontSize="inherit" />,
};

/** One number of a stat row: a glyph, the number, and what it counts in the
 *  hover — never beside it. */
type Stat = { icon: React.ReactNode; value: string; label: string; detail?: string };

/** A row of the card that is NUMBERS: its name left, its stats right, each a
 *  glyph and a figure. One line, whatever it holds. */
function StatRow({ label, stats }: { label: string; stats: Stat[] }) {
  return (
    <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
      <TruncatedText variant="hint" text={label} />
      <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, alignItems: "center" }}>
        {stats.map((st) => (
          <StatCell key={st.label} st={st} />
        ))}
      </Stack>
    </Stack>
  );
}

/** One stat: its glyph and figure, its name in the hover. The figure keeps
 *  a floor width (`statFigureW`), right-aligned, so a count that grows a
 *  digit does not push the glyph beside it. */
function StatCell({ st }: { st: Stat }) {
  return (
    <IconLabel label={st.label} detail={st.detail}>
      <Stack
        direction="row"
        role="img"
        aria-label={`${st.label}: ${st.value}`}
        sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, color: "text.secondary" }}
      >
        {st.icon}
        <Typography
          variant="tint"
          sx={{
            ...TABULAR,
            whiteSpace: "nowrap",
            minWidth: CONTROLS.statFigureW,
            textAlign: "right",
          }}
        >
          {st.value}
        </Typography>
      </Stack>
    </IconLabel>
  );
}

/** STAT ROWS AS ONE GRID: a name column, then one
 *  column per stat, shared by every row — the lowest under the lowest, the
 *  highest under the highest — so the rows read as a table and a figure
 *  that grows widens its column for all of them at once rather than
 *  pushing its own row sideways. */
function TryStatGrid({ rows }: { rows: { label: string; stats: Stat[] }[] }) {
  const cols = Math.max(...rows.map((r) => r.stats.length));
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: `minmax(0, 1fr) repeat(${cols}, max-content)`,
        columnGap: CONTROLS.gap.toolbar,
        // The card's own row spacing (`RecordCard`'s Stack).
        rowGap: RECORD_ROW_GAP,
        alignItems: "center",
      }}
    >
      {rows.flatMap((r) => [
        <TruncatedText key={r.label} variant="hint" text={r.label} />,
        ...r.stats.map((st) => (
          <Box key={`${r.label}·${st.label}`} sx={{ justifySelf: "end", display: "flex" }}>
            <StatCell st={st} />
          </Box>
        )),
      ])}
    </Box>
  );
}

/** "NOW TRYING" ON FIXED TRACKS: the champion (it
 *  ellipses), the turn and the skill cast, each in a track of its own so a
 *  name of another length or a turn that gains a digit moves nothing.
 *  Between turns — getting ready, pre-playing the best — the last turn's
 *  values stay, dimmed, rather than the row flipping to a phrase and back
 *  every few seconds; the phase is in the hover. */
function SearchNowRow({ step }: { step: SearchProgress | null }) {
  const t = useT();
  // The last turn tried, held while the search is between turns. Adjusted
  // during render (React's answer to "derive state from a prop").
  const [held, setHeld] = useState<SearchProgress | null>(null);
  if (step?.phase === "trying" && step !== held) setHeld(step);
  if (step == null && held != null) setHeld(null);
  const shown = step?.phase === "trying" ? step : step ? held : null;
  const color = step != null && step.phase !== "trying" ? "text.disabled" : undefined;
  const figure = (text: string, minWidth: string) => (
    <Typography
      variant="tint"
      sx={{ color, minWidth, textAlign: "right", whiteSpace: "nowrap", ...TABULAR }}
    >
      {text}
    </Typography>
  );
  return (
    <RailLine label={t("battleRun.searchNow")}>
      <RailValue
        text={shown ? shown.actor || NO_VALUE : step ? searchNowWords(t, step) : NO_VALUE}
        color={color}
        tip={step ? searchNowWords(t, step) : undefined}
      />
      {shown && figure(t("battleRun.searchNowTurn", { turn: shown.turn }), CONTROLS.searchNowTurnW)}
      {shown &&
        figure(
          t("battleRun.searchNowCast", { i: shown.cast, of: shown.casts }),
          CONTROLS.searchNowCastW,
        )}
    </RailLine>
  );
}

/** A spread as the row's stats: the lowest, the median, the highest — the
 *  same three on every such row, under one family of glyphs (to the bottom,
 *  to the centre, to the top), so a row is read once and the next one known. */
function spreadStats(
  t: TranslateFn,
  /** Null = no number yet: the row stands, its figures read as a dash. */
  of: { min: number; median: number; max: number } | null,
  /** How a figure reads; a plain number to one decimal by default. */
  words: (x: number) => string = (x) => String(Math.round(x * 10) / 10),
): Stat[] {
  const n = (x: number | undefined) => (x == null ? NO_VALUE : words(x));
  return [
    {
      icon: <VerticalAlignBottomRounded fontSize="inherit" />,
      value: n(of?.min),
      label: t("stat.lowest"),
    },
    {
      icon: <VerticalAlignCenterRounded fontSize="inherit" />,
      value: n(of?.median),
      label: t("stat.median"),
    },
    {
      icon: <VerticalAlignTopRounded fontSize="inherit" />,
      value: n(of?.max),
      label: t("stat.highest"),
    },
  ];
}

/** The lowest, the middle and the highest of some numbers; null with none. */
function spread(values: (number | null)[]): { min: number; median: number; max: number } | null {
  const v = values.filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return { min: v[0], median, max: v[v.length - 1] };
}

/** The cause most of these tries had, and how many had it; null with none. */
function mostOften(causes: (TryCause | null)[]): { by: TryCause; n: number } | null {
  const counts = new Map<string, { by: TryCause; n: number }>();
  for (const by of causes) {
    if (!by) continue;
    const k = "id" in by ? `${by.k}:${by.id}` : by.k;
    const c = counts.get(k) ?? { by, n: 0 };
    c.n += 1;
    counts.set(k, c);
  }
  let top: { by: TryCause; n: number } | null = null;
  for (const c of counts.values()) if (!top || c.n > top.n) top = c;
  return top;
}

/** The most frequent cause as one stat: "Skill priority 3 · 4×" or "Rule 2 · 4×", by
 *  the numbers the Skill priorities and Battle goal cards show in their grips; a rule's words
 *  in the hover. */
function causeStat(
  t: TranslateFn,
  team: FieldedTeam,
  most: { by: TryCause; n: number } | null,
  icon: React.ReactNode,
  /** The stat's name in its hover: which tries it counts. */
  label: string,
): Stat {
  const stat = { icon, label };
  if (!most) return { ...stat, value: NO_VALUE };
  const { what, detail } = causeWords(t, team, most.by);
  return { ...stat, value: t("runTry.byTimes", { what, n: most.n }), detail };
}

/**
 * WHAT A LOOK FOR BETTER SKILL CASTS FOUND, for its mark's hover in Last
 * tries: where the plan's line was retried and the
 * turns the changes span — the part of the plan to improve — the skill
 * priorities overruled, and how far back the furthest change stood of the
 * turns set; at the limit, more turns back may find more.
 */
function searchDetail(t: TranslateFn, team: FieldedTeam, x: TryStat): string {
  const s = x.search;
  if (!s) return t("runTry.foundTip");
  if (!s.changed) return t("runTry.searchNothing", { reach: s.reach });
  const span = { n: s.changed, from: s.from ?? NO_VALUE, to: s.to ?? NO_VALUE };
  // Where it went back from: the goal's retry.
  const at =
    s.at && s.at.k !== "none" && s.at.k !== "unread" ? causeWords(t, team, s.at).what : null;
  const lines = [
    at ? t("runTry.searchChanged", { ...span, at }) : t("runTry.searchChangedEnd", span),
  ];
  if (s.overruled.length)
    lines.push(
      t("runTry.searchOverruled", {
        what: s.overruled
          .map((id) => causeWords(t, team, { k: "skillPriority", id }).what)
          .join(", "),
      }),
    );
  lines.push(t("runTry.searchFurthest", { back: s.furthest, reach: s.reach }));
  if (s.furthest >= s.reach) lines.push(t("runTry.searchAtLimit"));
  // One sentence a line, as every hover's detail breaks them.
  return lines.join("\n");
}

/** A cause in words — "Skill priority 3" or "Goal rule 2", by the numbers
 *  the Skill priorities and Battle goal cards show in their grips (`no`,
 *  absent where it is gone) — and a rule itself with its own line for the
 *  hover. ONE naming for the Record's stats and its last tries. */
function causeWords(
  t: TranslateFn,
  team: FieldedTeam,
  by: TryCause,
): { what: string; detail?: string; no?: number; rule?: FightRule } {
  if (by.k === "none" || by.k === "unread")
    return { what: t(by.k === "none" ? "runTry.byNone" : "runTry.byUnread") };
  const no = (
    by.k === "skillPriority" ? skillPriorityNumbers(team.plan) : ruleNumbers(team.battleGoal)
  ).get(by.id);
  const rule = by.k === "rule" ? battleGoalRule(team.battleGoal, by.id) : undefined;
  return {
    what:
      no == null
        ? t("runTry.byGone")
        : t(by.k === "skillPriority" ? "runTry.bySkillPriority" : "runTry.byRule", { n: no }),
    detail: rule ? ruleSummary(teamT(t, team), rule, team.named) : undefined,
    no,
    rule,
  };
}

/** The answer a result screen got, in the glyphs the Tries row counts by. */
const ANSWER_GLYPH: Record<AtEndVerdict, ReactNode> = {
  retry: <ReplayRounded fontSize="inherit" />,
  accept: <DoneRounded fontSize="inherit" />,
  stopQueue: <StopRounded fontSize="inherit" />,
};

/** A condition's read value is worth showing only where it is a number: a
 *  yes/no condition (an effect there, a skill ready) reads 0 or 1, and its
 *  line already says which.
 *  ponytail: a count that happens to read 0 or 1 hides its value too. */
const isNumberRead = (r: CondRead | undefined): r is CondRead & { lhs: number } =>
  r?.lhs != null && !([0, 1].includes(r.lhs) && (r.rhs == null || [0, 1].includes(r.rhs)));

/**
 * ONE STEP OF A TRY'S BATTLE GOAL as a hover card: the glyph and the rule's
 * number over the lane it stands in, the rule's lines — one condition a
 * line, led by its AND / OR as the Battle goal card's rail has it, dimmed
 * where it did not hold, the number it read at the end of the line — then
 * what it did. Where no rule acted, one line says why instead.
 */
function GoalCard({
  glyph,
  heading,
  lane,
  rule,
  why,
  action,
  reads,
  note,
  team,
}: {
  glyph: ReactNode;
  heading: string;
  lane: string;
  rule?: FightRule;
  why?: string;
  action?: string;
  reads: CondReads | null;
  note?: string;
  team: FieldedTeam;
}) {
  const t = useT();
  const terms = rule ? rule.cond.terms.filter((x) => !x.off) : [];
  const op = rule && t(rule.cond.op === "and" ? "cond.op.and" : "cond.op.or");
  const say = teamT(t, team);
  const line = (x: CondTerm) =>
    x.t === "group" ? groupCondText(say, x, team.named) : termLabel(say, x, team.named);
  return (
    <Stack
      spacing={CONTROLS.gap.wrap}
      sx={{ p: CONTROLS.pad.dense, maxWidth: CONTROLS.goalCardMaxW }}
    >
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        {glyph}
        <Typography variant="body">{heading}</Typography>
        <Typography variant="hint" sx={{ color: "text.secondary" }}>
          {lane}
        </Typography>
      </Stack>
      {rule?.cond.not && <Typography variant="hint">{t("runTry.cardNot")}</Typography>}
      {terms.map((x, i) => {
        const read = reads?.[x.id];
        return (
          <Stack
            key={x.id}
            direction="row"
            spacing={CONTROLS.gap.wrap}
            sx={{ color: read?.held === false ? "text.disabled" : undefined }}
          >
            <Typography
              variant="hint"
              sx={{ ...TABULAR, minWidth: CONTROLS.goalCardOpW, color: "text.secondary" }}
            >
              {i > 0 ? op : ""}
            </Typography>
            <Typography variant="hint" sx={{ flex: 1, color: "inherit" }}>
              {line(x)}
            </Typography>
            {isNumberRead(read) && (
              <Typography variant="hint" sx={{ ...TABULAR, color: "text.secondary" }}>
                {fmtNum(read.lhs)}
              </Typography>
            )}
          </Stack>
        );
      })}
      {why && <Typography variant="hint">{why}</Typography>}
      {action && <Typography variant="hint">{t("runTry.cardAction", { action })}</Typography>}
      {note && (
        <Typography variant="hint" sx={{ color: "text.secondary" }}>
          {note}
        </Typography>
      )}
    </Stack>
  );
}

/** One step's mark in the row — its glyph and its rule's number — with the
 *  step's card on hover. */
function GoalMark({
  glyph,
  no,
  color,
  card,
}: {
  glyph: ReactNode;
  no?: string;
  color?: string;
  card: ReactNode;
}) {
  return (
    <HoverCard content={card} inRow="hold">
      <Box component="span" sx={{ display: "inline-flex", alignItems: "center", color }}>
        {glyph}
        {no != null && (
          <Typography variant="hint" sx={{ ...TABULAR, color: "inherit" }}>
            {no}
          </Typography>
        )}
      </Box>
    </HoverCard>
  );
}

/** A try whose numbers are pre-play's, not the live fight's: given up by
 *  its play-ahead, or never played. */
const isPredicted = (x: TryStat): boolean => x.ahead || x.playedTo == null;

/** The battle turn a try ended on: for one pre-play gave up, the turn the
 *  play-ahead found; else the turn the live fight was played to. */
const tryTurn = (x: TryStat): number | null => (x.ahead && x.turn != null ? x.turn : x.playedTo);

/** How far a try was played: the turn, flagged where it was given up there,
 *  a dash where it was never played. A try pre-play gave up shows the turn
 *  the play-ahead found, never the turn the live fight was cut on. */
function TryTurn({ x, quiet }: { x: TryStat; quiet?: string }) {
  const turn = tryTurn(x);
  return (
    <Box
      component="span"
      sx={{ display: "inline-flex", alignItems: "center", color: quiet, ...TABULAR }}
    >
      {turn != null && x.gaveUp && <FlagRounded fontSize="inherit" />}
      <Typography variant="hint" sx={{ ...TABULAR, whiteSpace: "nowrap", color: "inherit" }}>
        {turn == null ? NO_VALUE : String(turn)}
      </Typography>
    </Box>
  );
}

/**
 * A TRY'S BATTLE GOAL in two marks (only what differs
 * between tries is drawn, the words go in the hover): the goal rule — or the
 * skill priority, "S3" — that gave it up early, where one did, then the
 * result screen's answer as the Tries row's glyph with the goal rule that
 * gave it (a bare glyph: Otherwise). A try pre-play gave up on its own word
 * has no first mark: its turn already wears the flag.
 */
function TrySteps({ x, team }: { x: TryStat; team: FieldedTeam }) {
  const t = useT();
  const predicted = isPredicted(x);
  const note = predicted ? t("runTry.predictedTip") : undefined;
  const flag = <FlagRounded fontSize="inherit" />;
  const lane = t("rules.lane.duringTitle");
  const by = x.early;
  let early: ReactNode = null;
  if (x.gaveUp && !(x.ahead && !by)) {
    // A goal rule (its number, a dash once gone), else the battle plan's
    // END: "S3" for its skill priority.
    const c = by ? causeWords(t, team, by) : undefined;
    const isRule = by?.k === "rule";
    early = (
      <GoalMark
        glyph={flag}
        no={
          isRule
            ? c?.no == null
              ? NO_VALUE
              : String(c.no)
            : c?.no == null
              ? undefined
              : t("runTry.shortSkillPriority", { n: c.no })
        }
        card={
          <GoalCard
            glyph={flag}
            heading={c ? c.what : t("runTry.earlyPlan")}
            lane={lane}
            rule={c?.rule}
            why={isRule ? undefined : t("runTry.earlyPlanTip")}
            action={c?.rule && t(FIGHT_ACTION_LABEL[c.rule.action.a])}
            reads={isRule ? x.reads : null}
            note={note}
            team={team}
          />
        }
      />
    );
  }
  const glyph = ANSWER_GLYPH[x.answer];
  const answerBy = x.answerRule ? causeWords(t, team, { k: "rule", id: x.answerRule }) : undefined;
  const rule = answerBy?.rule;
  const no = answerBy?.no;
  const unread = x.by?.k === "unread";
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.toolbar}
      sx={{ alignItems: "center", justifyContent: "center" }}
    >
      {early}
      <GoalMark
        glyph={glyph}
        no={no == null ? undefined : String(no)}
        color={ANSWER_COLOR[x.answer] ?? (predicted ? "text.secondary" : undefined)}
        card={
          <GoalCard
            glyph={glyph}
            heading={answerBy?.what ?? t(unread ? "runTry.byUnread" : "rules.lane.otherwise")}
            lane={t("rules.lane.atEndTitle")}
            rule={rule}
            why={rule ? undefined : t(unread ? "runTry.unreadTip" : "rules.lane.otherwiseHint")}
            action={t(FIGHT_ACTION_LABEL[x.answer])}
            reads={x.reads}
            note={note}
            team={team}
          />
        }
      />
    </Stack>
  );
}

/** The mean of the values a battle record carries, or null with none. */
function mean(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
}

/** One step of a run as the Now mark says it: its line, and the colour of
 *  its glyph. The ONE wording of a step — every reader takes it from here.
 *
 *  NO BADGE WORD: what the run is doing is one glyph
 *  with the line in its hover, so a word beside it was a second copy of the
 *  same fact and was never drawn. */
export function runStepWords(t: TranslateFn, step: RunStep): { color: BadgeColor; line: string } {
  switch (step.k) {
    case "opening":
      return { color: "primary", line: t("runStep.openingLine") };
    case "starting":
      return { color: "primary", line: t("runStep.startingLine", { n: step.n }) };
    case "waitingStart":
      return { color: "primary", line: t("runStep.waitingStartLine") };
    case "ahead":
      return { color: "primary", line: t("runStep.aheadLine") };
    case "searching":
      return {
        color: "primary",
        line: t("runStep.searchingLine"),
      };
    case "playing":
      return {
        color: "primary",
        line: step.auto
          ? t("runStep.autoTurnLine", { turn: step.turn })
          : t("runStep.playingLine", { turn: step.turn }),
      };
    case "gamePlays":
      return { color: "primary", line: t("runStep.gamePlaysLine") };
    case "givingUp":
      return { color: "warning", line: step.why };
    case "waitingResult":
      return { color: "primary", line: t("runStep.waitingResultLine") };
    case "accepting":
      return { color: "primary", line: t("runStep.acceptingLine") };
    case "reentering":
      return { color: "primary", line: t("runStep.reenteringLine", { n: step.tryN }) };
    case "gap":
      return { color: "primary", line: t("runStep.gapLine") };
  }
}

/** Which limit ended a run, as its end mark says it. */
function limitWords(t: TranslateFn, limit: RunLimit): string {
  switch (limit.k) {
    case "goalStop":
      return t("runEnd.battleGoalStop");
    case "retriesUsed":
      return t("runEnd.retriesUsed", { n: limit.n });
    case "misses":
      return t("runEnd.misses", { n: limit.n });
    case "outOf":
      return t("runEnd.outOf", {
        resource: resourceLabel(limit.resource),
        have: fmtNum(limit.have),
        need: fmtNum(limit.need),
      });
  }
}

/** How the try before this one ended, as one value for its row. */
function tryEndWords(t: TranslateFn, end: TryEnd): string {
  switch (end.k) {
    case "gaveUp":
      return end.turn == null
        ? t("runTry.gaveUpWhy", { why: end.why })
        : t("runTry.gaveUpOn", { turn: end.turn, why: end.why });
    case "retried":
      return t("runTry.retried", { why: end.why });
    case "playedOut":
      return end.turns == null
        ? t("runTry.playedOutLast")
        : t("runTry.playedOutTurns", { n: end.turns });
  }
}

/** Past this the count-down has no end to count to yet (the first play-ahead
 *  of a fight knows no pace and no last turn), and says the moves alone. */
const AHEAD_ETA_MAX_S = 3600;

/**
 * ◆ RECORD — the run's own report, in the Run queue card's place: a FIXED
 * set of label · value rows whatever the count (a
 * thousand battles need no thousand boxes) — the tally, turns and time per
 * battle, the time so far and what is left. No presses of its own: the stop
 * sits in the Run card's Play slot while a run plays, and a finished run is
 * played again with Play.
 */
export function RecordCard({
  run,
  running,
  paused,
}: {
  run: BattleRun;
  running: boolean;
  /** The run is held at our turn: the Now mark says so instead of the step. */
  paused: boolean;
}) {
  const t = useT();
  const total = run.options.times;
  const done = run.results.length;
  const won = run.results.filter((r) => r.result === "won").length;
  const lost = run.results.filter((r) => r.result === "lost").length;
  const unknown = done - won - lost;
  // A run that retries until its battle goal is met may never FINISH a battle, so
  // with no battle to average these read the tries instead: how long each
  // would have run (its play-ahead's end) and how long each took.
  const turns = mean(run.results.map((r) => r.turns)) ?? mean(run.tries.map((x) => x.turns));
  const perBattle = mean(run.results.map((r) => r.ms)) ?? mean(run.tries.map((x) => x.ms));
  // A clock that TICKS while the run plays: the card otherwise redraws only
  // when the run publishes, so "time left" stood still between battles.
  // Stopped with the run, so a finished record
  // keeps its final numbers.
  const nowMs = useTickingNowMs(running);
  const elapsed = (run.endedMs ?? nowMs) - run.startedMs;
  // The pace is measured at the LAST battle's end — start to there, over the
  // battles done, so the time between battles counts too — and the whole
  // run's expected end is that pace over every battle. What is left counts
  // DOWN from there and re-corrects each time a battle ends (it used to grow, being elapsed over done, which rises all
  // through a battle).
  const lastEnd = run.results[done - 1]?.endedMs;
  const runLeft =
    running && total > 0 && lastEnd != null
      ? Math.max(0, run.startedMs + ((lastEnd - run.startedMs) / done) * total - nowMs)
      : null;
  // A battle played ahead knows the turn it ends on: what is left of it is
  // the pace of its LATEST turns (`recentPaceFrom`) over the turns still to
  // play — a long fight slows as it goes, and its first turns' pace said
  // far too little.
  // Nothing to say while the tries are still being judged.
  const step = running ? run.step : null;
  const battleLeft =
    step?.k === "playing" && step.end != null && step.from && step.turn > step.from.turn
      ? Math.max(
          0,
          ((nowMs - step.from.ms) / (step.turn - step.from.turn)) * (step.end - step.turn),
        )
      : null;
  const left = runLeft ?? battleLeft;
  const dash = NO_VALUE;
  // Which try this is: every try that ended, plus the one playing.
  const tries = run.tries.length + (running ? 1 : 0);
  const gaveUp = run.tries.filter((x) => x.gaveUp);
  const gaveUpOn = spread(gaveUp.map((x) => x.turn));
  const trialsDone = spread(run.tries.map((x) => x.trials));
  const tryTime = spread(run.tries.map((x) => x.ms));
  const tryDamage = spread(run.tries.map((x) => x.damage));
  const gaveUpBy = mostOften(gaveUp.map((x) => x.by));
  const atEndBy = mostOften(run.tries.filter((x) => !x.gaveUp).map((x) => x.by));
  // Only a team with a battle goal can MEET one: a plain farm run ends without it.
  const hasBattleGoal = hasGoalRules(run.team.battleGoal);
  // Met is the BATTLE GOAL'S verdict on the last battle — a give-up the at-end
  // lane accepted is met, a loss accepted when no retry was left is not.
  const metBattleGoal =
    run.endReason === "done" &&
    hasBattleGoal &&
    run.results[run.results.length - 1]?.missed === false;
  // A run that retries: it has a battle goal to retry for, or plays ahead (whose
  // battle goal, with no rule written, is that everybody survives).
  const playsAhead = runPrePlay(run.options.how, run.team) !== "off";
  const showTries = tries > 1 || hasBattleGoal || playsAhead;
  // What can give a try up early: a goal rule during the battle, the plan's
  // GIVE UP, pre-play's verdict. Known before the first try, so the rows it
  // decides never arrive later; one given up all the same is still shown.
  const canGiveUp =
    playsAhead ||
    run.team.battleGoal.during.length > 0 ||
    [...walkNodes(run.team.plan)].some((n) => n.kind === "giveup") ||
    gaveUp.length > 0;
  // The trials row belongs to the one boss that HAS trials. Known from the
  // place, so the row stands before any trial has been read.
  const hasTrials = placeHasTrials(run.team.place);
  // A run that may look for better skill casts: its search rows stand from
  // the start (pre-play, and a search not turned off).
  const searches = searchOf(run.options.how, run.team).turns > 0;
  const s = step?.k === "searching" ? step : null;
  // The tries list scrolls itself and takes what is left of the rail. The
  // try at work shows in it before any try has ended.
  const listed = showTries && (run.tries.length > 0 || liveStep(run) != null);
  // ONE TIME LEFT: the search's while it looks, else
  // the run's. Every one is an estimate, so it wears ≈. The search's counts
  // from the skill casts tried (`searchFraction`) rather than whole turns,
  // and every one moves in steps of five seconds, so a finished turn no
  // longer jolts it.
  const searchDone = s ? searchFraction(s) : 0;
  const searchLeft =
    s && searchDone > 0 && searchDone < 1
      ? ((nowMs - s.since) / searchDone) * (1 - searchDone)
      : null;
  const leftMs = searches && s ? searchLeft : left;
  const timeLeftRow = (
    <RailLine label={t("battleRun.timeLeft")}>
      {/* THE BAR, as the Teams line draws it. */}
      {searches && (
        <Box sx={{ visibility: s ? "visible" : "hidden", display: "flex" }}>
          <SearchBar step={s ?? IDLE_SEARCH} nowMs={nowMs} />
        </Box>
      )}
      <RailValue
        text={
          leftMs == null
            ? dash
            : t("battleRun.searchAbout", {
                span: clockLabel(t, Math.round(leftMs / LEFT_STEP_MS) * LEFT_STEP_MS),
              })
        }
      />
    </RailLine>
  );
  return (
    <Card
      title={t("battleRun.record")}
      grow={listed}
      badge={
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          {/* NOW, as one glyph — and once a run is over, HOW it ended (one of
              the four endings, docs/battle-runs.md) and whether the last
              result was accepted. Words in the hover, never on the card. */}
          {running && paused ? (
            <StatusMark
              icon={<PauseRounded fontSize="inherit" />}
              label={t("runStep.pausedLine")}
              detail={t("battleRun.pauseDetail", { resume: t("battleRun.resume") })}
              color="warning"
            />
          ) : (
            running && run.step && <NowMark step={run.step} />
          )}
          {metBattleGoal && (
            <StatusMark
              icon={<CheckCircleRounded fontSize="inherit" />}
              label={t("runEnd.metOnTry", { n: tries })}
              detail={t("runEnd.accepted")}
              color="success"
            />
          )}
          {!running && (run.endReason === "limit" || run.endReason === "you") && (
            <StatusMark
              icon={<StopCircleRounded fontSize="inherit" />}
              label={
                run.endReason === "you"
                  ? t("runEnd.byYou")
                  : run.limit
                    ? limitWords(t, run.limit)
                    : t("runEnd.byLimit")
              }
              detail={run.unaccepted ? t("runEnd.notAccepted") : undefined}
              color={run.endReason === "you" ? "default" : "warning"}
            />
          )}
          {/* One battle is no progress to count: "1 of 1" stood there the
              whole of a run that retries. */}
          {total !== 1 && (
            <TruncatedText
              variant="hint"
              sx={TABULAR}
              text={
                total > 0
                  ? t("battleRun.progress", { done: Math.min(run.battle, total), total })
                  : t("battleRun.progressOpen", { done })
              }
            />
          )}
        </Stack>
      }
    >
      <Stack spacing={RECORD_ROW_GAP} sx={listed ? { flex: 1 } : undefined}>
        {/* WHILE IT LOOKS FOR BETTER MOVES: the best
            found against the plan, how far it has got, what it tries now,
            the copies played, and the time left with its bar — each number
            here and nowhere else (the Now mark's hover only names the step).
            LAID OUT FOR EVERY RUN THAT MAY LOOK: a
            dash and a hidden bar while it does not, so the search starting
            or ending never moves the rows below. COMPACT:
            one row per question, so the rail never scrolls
            beside Last tries. */}
        {searches && (
          <>
            <RailRow
              label={t("battleRun.searchBest")}
              value={
                s
                  ? t("battleRun.searchBestOfPlan", { best: fmtNum(s.best), plan: fmtNum(s.plan) })
                  : dash
              }
              valueColor={s && s.best > s.plan ? "success.main" : undefined}
            />
            <RailRow
              label={t("battleRun.searchTried")}
              info={<SearchTip />}
              value={
                !s || s.total === 0
                  ? dash
                  : t(s.near > 1 ? "battleRun.searchTriedRange" : "battleRun.searchTriedValue", {
                      n: s.points,
                      all: s.total,
                      near: s.near,
                      reach: s.reach,
                    })
              }
            />
            <SearchNowRow step={s} />
            <RailRow
              label={t("battleRun.searchPlays")}
              value={
                !s
                  ? dash
                  : s.found && s.foundAt != null
                    ? t("battleRun.searchPlayedWhen", {
                        n: fmtNum(s.plays),
                        found: s.found,
                        when: whenLabel(t, s.foundAt, nowMs).short,
                      })
                    : t("battleRun.searchPlayed", { n: fmtNum(s.plays), found: s.found })
              }
              tip={s?.found && s.foundAt != null ? <WhenTip ms={s.foundAt} /> : undefined}
            />
            {timeLeftRow}
            <Divider />
          </>
        )}
        {/* WHY A RUN FAILED, in its own words. */}
        {run.endReason === "failed" && run.note && <TruncatedText variant="hint" text={run.note} />}
        {/* WON · LOST is a farm run's row: battles finished, and how. A run
            that retries until its goal is met counts TRIES instead (below) —
            it finishes at most one battle, so this row said "0 won · 0 lost"
            for the whole of it. */}
        {!showTries && (
          <RailRow
            label={t("battleRun.tallyLabel")}
            value={
              unknown > 0
                ? t("battleRun.tallyUnknown", { won, lost, unknown })
                : t("battleRun.tally", { won, lost })
            }
          />
        )}
        {/* A RETRY IS NOT A BATTLE, so these are what moves while a run
            retries until its goal is met: how many tries, the turn a give-up
            came on, the trials a try got done. Numbers and glyphs; what each
            counts, and why the last try ended, is in the hovers.

            FROM THE FIRST TRY, for a team that has a goal or plays ahead: the
            first try is the longest wait of such a run, and a card that only
            began counting at the second said nothing through it.
            Every row stands from the start, a dash where there
            is no number yet, so none of them arrives later and pushes the
            rest down. ONE GRID: the lowest, median
            and highest stand in columns across the rows, so a number that
            grows moves nothing beside it. A plain farm run keeps the card
            it had. */}
        {showTries && (
          <TryStatGrid
            rows={[
              {
                label: t("runTry.label"),
                stats: [
                  {
                    icon: <ReplayRounded fontSize="inherit" />,
                    value: String(tries),
                    label: t("runTry.all"),
                  },
                  {
                    icon: <FlagRounded fontSize="inherit" />,
                    value: String(gaveUp.length),
                    label: t("runTry.gaveUp"),
                    detail: run.lastTry ? tryEndWords(t, run.lastTry) : undefined,
                  },
                  {
                    icon: <DoneRounded fontSize="inherit" />,
                    value: String(run.tries.length - gaveUp.length),
                    label: t("runTry.playedOut"),
                  },
                ],
              },
              ...(canGiveUp
                ? [{ label: t("runTry.gaveUpTurn"), stats: spreadStats(t, gaveUpOn) }]
                : []),
              ...(hasTrials
                ? [{ label: t("runTry.trials"), stats: spreadStats(t, trialsDone) }]
                : []),
              { label: t("runTry.damage"), stats: spreadStats(t, tryDamage, fmtNum) },
              // A retrying run's length is its "Given up on turn" row, and
              // its time a spread like the rows above — one try is not like
              // the next.
              {
                label: t("battleRun.timePerBattle"),
                stats: spreadStats(t, tryTime, (ms) => spanLabel(t, ms)),
              },
            ]}
          />
        )}
        {/* What gave the tries up, and what ended the rest: one row, where a
            rule can do either. */}
        {showTries && (hasBattleGoal || canGiveUp) && (
          <StatRow
            label={t("runTry.mostBy")}
            stats={[
              causeStat(
                t,
                run.team,
                gaveUpBy,
                <FlagRounded fontSize="inherit" />,
                t("runTry.gaveUpBy"),
              ),
              causeStat(
                t,
                run.team,
                atEndBy,
                <DoneRounded fontSize="inherit" />,
                t("runTry.atEndBy"),
              ),
            ]}
          />
        )}
        {/* A farm run keeps its two averages. */}
        {!showTries && (
          <>
            <RailRow
              label={t("battleRun.turnsPerBattle")}
              value={turns == null ? dash : t("battleRun.turnsN", { n: Math.round(turns) })}
            />
            <RailRow
              label={t("battleRun.timePerBattle")}
              value={perBattle == null ? dash : spanLabel(t, perBattle)}
            />
          </>
        )}
        {/* It TICKS, so it is a clock: one width until an hour is added. */}
        <RailRow label={t("battleRun.timeSoFar")} value={clockLabel(t, elapsed)} />
        {/* The latest line is the strip's (under the top bar); this card is
            the count, never a second copy of the note. ONE Time left,
            laid out from the start: a row that arrived
            with the first estimate pushed Last tries down. */}
        {!searches && timeLeftRow}
        {listed && <LastTries run={run} trials={hasTrials} nowMs={nowMs} />}
      </Stack>
    </Card>
  );
}

/**
 * LAST TRIES ("when I come back after an hour"): every
 * try of this Play press, newest first, as one table whose header stays on
 * top while the rail scrolls it. A row is what the battle goal made of the try: its
 * damage (marked where found skill casts dealt it, grey where only
 * predicted), the damage per battle turn, the turn it ended on, and the
 * battle goal's marks (`TrySteps`). At the Chimera the trials the goal asks
 * for are drawn as the game's own 3×3 panel.
 */
function LastTries({ run, trials, nowMs }: { run: BattleRun; trials: boolean; nowMs: number }) {
  const t = useT();
  const terms = trials ? goalTrialTerms(run.team) : [];
  const tries = [...run.tries].reverse();
  // THE TRY AT WORK, live: ONE row on top, updated in
  // place — never a row per line kept — and gone into the try's own row once
  // the try ends. While it looks for better skill casts:
  // the best so far and where it looks.
  const live = liveStep(run);
  const searching = live?.k === "searching" ? live : null;
  // While it plays: its damage so far, per turn, and the turn.
  const playing = live?.k === "playing" ? live : null;
  // While it pre-plays: what the board had taken when it was asked, plus the
  // rows the store has streamed so far, and the turn they have reached.
  const store = usePlayAheadStore();
  const streamed =
    store.asking?.q.by === "run" &&
    store.partial?.key === store.asking.key &&
    store.partial.rows.length
      ? store.partial.rows
      : null;
  const prePlay =
    live?.k === "ahead" && streamed
      ? {
          damage: (live.damage ?? 0) + rowsDamage(streamed),
          turn: streamed[streamed.length - 1]?.turn ?? null,
        }
      : null;
  // ONE TABLE: the header is the table's own, so its
  // columns cannot drift from the rows', and it stays while they scroll.
  // Numbers stand right, marks centred in their equal share — so no two
  // columns' contents meet at a shared edge.
  const head = (key: I18nKey, align: "left" | "right" | "center" = "left") => (
    <TableCell align={align}>
      <Typography variant="hint" sx={{ ...CELL, color: "text.secondary" }}>
        {t(key)}
      </Typography>
    </TableCell>
  );
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ flex: 1 }}>
      <Divider />
      <Typography variant="hint">{t("runTry.listTitle")}</Typography>
      {/* IT SCROLLS ITSELF in what is left of the rail (the Record card
          `grow`s into it), never shorter than its floor — the rail scrolls
          only once that floor no longer fits. */}
      <Box
        data-testid="last-tries"
        sx={{
          ...SCROLL_COLUMN,
          overflowX: "hidden",
          flex: "1 1 0",
          minHeight: CONTROLS.triesListMinH,
          scrollbarGutter: "stable",
        }}
      >
        <Table
          stickyHeader
          sx={{
            // EVERY COLUMN AN EQUAL SHARE: laid out by
            // content, the spare width all went to When.
            tableLayout: "fixed",
            "& th, & td": { px: CONTROLS.pad.dense, py: CONTROLS.moves.tmGap },
            "& th": { bgcolor: "background.paper" },
          }}
        >
          <TableHead>
            <TableRow>
              {head("runTry.colWhen")}
              {head("runTry.colDamage", "right")}
              {head("runTry.colPerTurn", "right")}
              {trials && head("runTry.colTrials", "center")}
              {head("runTry.colTurn", "right")}
              {head("runTry.colAnswer", "center")}
            </TableRow>
          </TableHead>
          <TableBody>
            {searching && (
              <LiveRow
                testId="last-tries-searching"
                label={t("runTry.searching")}
                trials={trials}
                mark={<ManageSearchRounded fontSize="inherit" sx={{ color: "primary.main" }} />}
                damage={searching.best}
                damageColor={searching.best > searching.plan ? "success.main" : undefined}
                turnOf={searching.bestTurn}
                // Where it looks, as marks like a try's:
                // the turn in the Turn column, how far back in
                // the goal's, the sentence in the hover. No point placed yet
                // (`total` 0): a dash.
                turn={searching.total === 0 ? null : searching.turn}
                answer={
                  searching.total === 0 ? null : (
                    <IconLabel
                      label={t("runTry.searching")}
                      detail={t("runTry.searchingAt", {
                        turn: searching.turn,
                        back: searching.back,
                        reach: searching.reach,
                      })}
                    >
                      <Box component="span" sx={{ display: "inline-flex", alignItems: "center" }}>
                        <HistoryRounded fontSize="inherit" />
                        <Typography variant="hint" sx={{ ...CELL, color: "inherit" }}>
                          {t("runTry.searchingBack", {
                            back: searching.back,
                            reach: searching.reach,
                          })}
                        </Typography>
                      </Box>
                    </IconLabel>
                  )
                }
              />
            )}
            {prePlay && (
              <LiveRow
                testId="last-tries-preplay"
                label={t("runTry.prePlaying")}
                trials={trials}
                color="text.secondary"
                damage={prePlay.damage}
                turnOf={prePlay.turn}
                turn={prePlay.turn}
              />
            )}
            {playing?.damage != null && (
              <LiveRow
                testId="last-tries-playing"
                label={t("runTry.playing")}
                trials={trials}
                damage={playing.damage}
                turnOf={playing.turn}
                turn={playing.turn}
              />
            )}
            {tries.map((x, i) => {
              // A try its play-ahead gave up (or never played) shows what the
              // play-ahead said — its damage AND the turn it gave up on, both
              // as predicted; the turn the live fight was cut on says nothing.
              const predicted = isPredicted(x);
              const quiet = predicted ? "text.secondary" : undefined;
              // Damage per BATTLE turn, over the turn the Turn column shows.
              const turn = tryTurn(x);
              const perTurn = perTurnOf(x.damage, turn);
              // WHAT THE SEARCH GAINED over the plan's own play-ahead,
              // shown behind the number.
              const plan = x.search?.plan;
              const dmgGain = gainPct(x.damage, plan?.damage);
              const perTurnGain = gainPct(perTurn, perTurnOf(plan?.damage, plan?.turn));
              // Better skill casts are what the search KEPT — the changes its
              // hover lists — whatever the gain rounds to.
              const better = x.found || (x.search?.changed ?? 0) > 0;
              const searchLabel: I18nKey = x.found
                ? "runTry.found"
                : better
                  ? "runTry.betterMissed"
                  : "runTry.notFound";
              return (
                <TableRow key={tries.length - i}>
                  <TableCell>
                    {x.endedMs ? (
                      <WhenText ms={x.endedMs} nowMs={nowMs} sx={CELL} />
                    ) : (
                      <Typography variant="hint" sx={CELL}>
                        {NO_VALUE}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" sx={GAIN_ROW}>
                      {(x.found || x.search) && (
                        <IconLabel label={t(searchLabel)} detail={searchDetail(t, run.team, x)}>
                          <ManageSearchRounded
                            fontSize="inherit"
                            sx={{ color: better ? "text.secondary" : "text.disabled" }}
                          />
                        </IconLabel>
                      )}
                      <Explainer
                        wrap
                        tip={predicted && x.damage != null ? t("runTry.predictedTip") : undefined}
                      >
                        <Typography variant="hint" sx={{ ...CELL, color: quiet }}>
                          {x.damage == null ? NO_VALUE : fmtNum(x.damage)}
                        </Typography>
                      </Explainer>
                      <Gain pct={dmgGain} />
                    </Stack>
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" sx={GAIN_ROW}>
                      <Typography variant="hint" sx={{ ...CELL, color: quiet }}>
                        {perTurn == null ? NO_VALUE : fmtNum(perTurn)}
                      </Typography>
                      <Gain pct={perTurnGain} />
                    </Stack>
                  </TableCell>
                  {trials && (
                    <TableCell align="center">
                      <TrialDots terms={terms} state={x.trialState ?? null} />
                    </TableCell>
                  )}
                  <TableCell align="right">
                    <TryTurn x={x} quiet={quiet} />
                  </TableCell>
                  <TableCell align="center">
                    <TrySteps x={x} team={run.team} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Box>
    </Stack>
  );
}

/** A Last tries cell: tabular, on one line. */
const CELL = { ...TABULAR, whiteSpace: "nowrap" } as const;

/** The try at work while Last tries has a live row for it: searching,
 *  pre-playing or playing; null once the run is over. */
function liveStep(run: BattleRun) {
  const s = run.done ? null : run.step;
  return s?.k === "searching" || s?.k === "ahead" || s?.k === "playing" ? s : null;
}

/** Damage per battle turn; null where either is unknown (or turn 0). */
function perTurnOf(
  damage: number | null | undefined,
  turn: number | null | undefined,
): number | null {
  return damage != null && turn ? damage / turn : null;
}

/** THE TRY AT WORK's one row atop Last tries: what it is doing, what it has
 *  dealt so far and per turn (over `turnOf`), the turn it stands on, and an
 *  optional mark in the goal's column — a dash wherever one is unknown. */
function LiveRow({
  testId,
  label,
  trials,
  mark,
  damage,
  damageColor,
  color,
  turnOf,
  turn,
  answer,
}: {
  testId: string;
  label: string;
  trials: boolean;
  mark?: ReactNode;
  damage: number;
  damageColor?: string;
  /** The whole row's number colour (a pre-play's is quiet). */
  color?: string;
  turnOf: number | null;
  turn: number | null;
  answer?: ReactNode;
}) {
  const perTurn = perTurnOf(damage, turnOf);
  return (
    <TableRow data-testid={testId}>
      <TableCell>
        <Typography variant="hint" sx={CELL}>
          {label}
        </Typography>
      </TableCell>
      <TableCell align="right">
        <Stack direction="row" sx={GAIN_ROW}>
          {mark}
          <Typography variant="hint" sx={{ ...CELL, color: damageColor ?? color }}>
            {fmtNum(damage)}
          </Typography>
          <Gain pct={null} />
        </Stack>
      </TableCell>
      <TableCell align="right">
        <Stack direction="row" sx={GAIN_ROW}>
          <Typography variant="hint" sx={{ ...CELL, color }}>
            {perTurn == null ? NO_VALUE : fmtNum(perTurn)}
          </Typography>
          <Gain pct={null} />
        </Stack>
      </TableCell>
      {trials && <TableCell />}
      <TableCell align="right">
        <Typography variant="hint" sx={{ ...CELL, color }}>
          {turn == null ? NO_VALUE : String(turn)}
        </Typography>
      </TableCell>
      <TableCell align="center">
        {answer ?? (
          <Typography variant="hint" sx={CELL}>
            {NO_VALUE}
          </Typography>
        )}
      </TableCell>
    </TableRow>
  );
}

/** A number CELL that may carry a gain behind it: right-aligned, on ONE
 *  line (a gain that wrapped under its number made
 *  rows of two heights). The gain is a glyph with its figure in the hover,
 *  its slot kept in every row so the numbers stand in one column. */
const GAIN_ROW = {
  alignItems: "center",
  justifyContent: "flex-end",
  flexWrap: "nowrap",
  columnGap: CONTROLS.gap.wrap,
} as const;

/** How much `now` beats `was`, in whole percent; null where it does not
 *  (or either is unknown). */
function gainPct(now: number | null | undefined, was: number | null | undefined): number | null {
  if (now == null || !was || now <= was) return null;
  const pct = Math.round((now / was - 1) * 100);
  return pct > 0 ? pct : null;
}

/** A gain as words: "+37%", and past a tenfold "×12.5" — "+1150%" says
 *  the same less plainly, and "+1000004%" says nothing at all. */
function gainWords(t: TranslateFn, pct: number): string {
  if (pct < 1000) return t("runTry.gain", { pct });
  const x = pct / 100 + 1;
  return t("runTry.gainTimes", { x: x < 100 ? fixed(x, 1) : fmtNum(x) });
}

/** WHAT THE SEARCH GAINED, as a glyph: green where
 *  it beat the plan, the figure in the hover. With no gain the slot stays,
 *  hidden, so every row's number stands in one column. */
function Gain({ pct }: { pct: number | null }) {
  const t = useT();
  const glyph = (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        color: "success.main",
        visibility: pct == null ? "hidden" : "visible",
      }}
    >
      <NorthRounded fontSize="inherit" />
    </Box>
  );
  if (pct == null) return glyph;
  return (
    <IconLabel label={t("runTry.gainLabel")} detail={gainWords(t, pct)}>
      {glyph}
    </IconLabel>
  );
}

/** Accept is what the goal wanted; stop, don't accept is the user's to take. */
const ANSWER_COLOR: Record<FightAction["a"], string | undefined> = {
  accept: "success.main",
  stopQueue: "warning.main",
  retry: undefined,
  giveUp: undefined,
};

/**
 * A try's Chimera trials as the game's panel: a row per form, a column per
 * trial, in the Moves card's own pips. A trial the goal asks for is a ring —
 * filled green where the try got it there, primary where it did not; any
 * other trial the try worked on is a dim fill.
 */
function TrialDots({ terms, state }: { terms: GoalTrialTerm[]; state: TrialState | null }) {
  const t = useT();
  const asked = (form: string, index: number) =>
    terms.filter(
      ({ cond: c }) =>
        c.metric.m === "trial" && c.metric.chain.form === form && c.metric.chain.index === index,
    );
  return (
    <Box
      sx={{
        display: "inline-grid",
        gridTemplateColumns: `repeat(3, ${CONTROLS.plans.dot}px)`,
        gap: CONTROLS.moves.tmGap,
        py: CONTROLS.moves.tmGap,
      }}
    >
      {TRIAL_FORMS.flatMap((form) =>
        [0, 1, 2].map((index) => {
          const ask = asked(form, index);
          const ch = state?.chains.find((x) => x.chain.form === form && x.chain.index === index);
          const hit =
            state && ask.length ? ask.every((x) => trialTermMet(x, state) === true) : false;
          const worked = (ch?.tier ?? 0) > 0;
          const color = ask.length ? (hit ? "success.main" : "primary.main") : "text.disabled";
          const name = t("battle.statsTrialCell", { form: TRIAL_FORM_LABEL[form], n: index + 1 });
          const reached = chainWords(t, ch?.tier ?? 0);
          // The dot names its trial, what the goal asks of it and how far
          // this try got.
          return (
            <IconLabel
              key={`${form}${index}`}
              label={name}
              detail={
                ask.length
                  ? t("runTry.dotAsked", {
                      asked: ask.map((c) => askWords(t, c)).join(", "),
                      reached,
                    })
                  : t("runTry.dotFree", { reached })
              }
              bare
            >
              <Box
                aria-label={name}
                sx={{
                  width: CONTROLS.plans.dot,
                  height: CONTROLS.plans.dot,
                  boxSizing: "border-box",
                  borderRadius: CONTROLS.circle,
                  border: CONTROLS.hairline,
                  borderColor: color,
                  bgcolor: (ask.length ? hit : worked) ? color : "transparent",
                }}
              />
            </IconLabel>
          );
        }),
      )}
    </Box>
  );
}

/** A chain's tier as what is DONE: "nothing done", "Easy done", …, "the
 *  whole chain" (`TrialChainState.tier` is the lowest tier not yet done). */
function chainWords(t: TranslateFn, tier: number): string {
  if (tier <= 0) return t("runTry.dotNone");
  if (tier >= 3) return t("runTry.dotWhole");
  return t("runTry.dotTier", { tier: t(TRIAL_TIER_LABEL[(tier - 1) as 0 | 1]) });
}

/** What one `trial` line of the goal asks, in the same words. */
function askWords(t: TranslateFn, term: GoalTrialTerm): string {
  const c = term.cond;
  if (c.metric.m !== "trial" || c.value.v !== "lit") return "";
  if (c.metric.q === "done") return t("runTry.dotWhole");
  if (c.metric.q === "progress") return t("runTry.dotProgress", { n: c.value.n });
  // The comparison the goal WANTS: a retry rule's line turned round.
  return chainWords(t, Math.max(1, c.value.n + (wantedCmp(term) === "gt" ? 1 : 0)));
}

/** THE ⓘ OF "TURNS TRIED": what the search does,
 *  what its numbers count, and what the Searching row of Last tries shows. */
function SearchTip() {
  const t = useT();
  return (
    <TipContent
      lead={t("battleRun.searchTip")}
      points={[
        t("battleRun.searchTipCount"),
        t("battleRun.searchTipBack", { setting: t("aheadSearch.howFar") }),
        t("battleRun.searchTipRow", {
          searching: t("runTry.searching"),
          tries: t("runTry.listTitle"),
        }),
      ]}
    />
  );
}

/**
 * WHILE IT TRIES BETTER MOVES, at a glance
 * the search bar (`SearchBar`, its words in the hover) and the
 * best found against the plan's own, green once better. The Teams page
 * draws it in the run line's slot beside the tabs, on one line.
 */
export function SearchStrip({ step }: { step: SearchProgress }) {
  const t = useT();
  const nowMs = useTickingNowMs(true);
  return (
    <Stack
      direction="row"
      role="status"
      data-testid="search-strip"
      sx={{
        alignItems: "center",
        columnGap: CONTROLS.gap.toolbar,
        minWidth: 0,
        ...TABULAR,
      }}
    >
      <SearchBar step={step} nowMs={nowMs} />
      {/* One line, never two: in the tab row it ellipses, and a row that
          grew would move what is under it. */}
      <TruncatedText
        variant="hint"
        sx={{ minWidth: 0, color: step.best > step.plan ? "success.main" : undefined }}
        text={t("battleRun.searchBestPlan", { best: fmtNum(step.best), plan: fmtNum(step.plan) })}
      />
    </Stack>
  );
}

/** The Record card's row spacing, its stat grid's too. */
const RECORD_ROW_GAP = 0.75;

/** The step a time left moves in (ms): a third digit on an extrapolation
 *  is precision the estimate does not have, and a per-second wobble reads
 *  as noise. */
const LEFT_STEP_MS = 5_000;

/** No sign of life for this long (ms) and the glyph stops turning: a copy
 *  passes one of our turns every second or two, even a long one. */
const STALL_MS = 15_000;

/** How far the search has got, 0..1: the turns done, plus the skill casts
 *  done of the turn at work — so it moves with every cast, not every turn. */
export function searchFraction(step: SearchProgress): number {
  if (step.total <= 0) return 0;
  const part = step.phase === "trying" && step.casts > 0 ? (step.cast - 1) / step.casts : 0;
  return Math.min(1, (step.points + part) / step.total);
}

/** What the search does now, in one line: the Record card's "Now trying"
 *  and the bar's hover say it the same way. */
function searchNowWords(t: TranslateFn, step: SearchProgress): string {
  if (step.phase === "checking") return t("battleRun.searchChecking");
  if (step.phase !== "trying") return t("battleRun.searchReady");
  const at = {
    champion: step.actor || NO_VALUE,
    turn: step.turn,
    i: step.cast,
    of: step.casts,
  };
  return step.at > step.turn
    ? t("battleRun.searchNowAtValue", { ...at, at: step.at })
    : t("battleRun.searchNowValue", at);
}

/**
 * THE SEARCH AT A GLANCE, the Teams line's and the
 * Record card's alike: a bar filling with every skill cast tried, and the
 * turning glyph — turning only while the game keeps answering, so a still
 * glyph means stuck and a turning one means busy, however long one copy of
 * the battle plays. The words are in the hover.
 */
export function SearchBar({ step, nowMs }: { step: SearchProgress; nowMs: number }) {
  const t = useT();
  const quiet = nowMs - step.beat;
  const live = step.phase === "checking" || quiet < STALL_MS;
  const detail = [
    searchNowWords(t, step),
    step.total > 0 ? t("battleRun.searchPlaces", { n: step.points, all: step.total }) : null,
    live ? null : t("battleRun.searchStill", { span: spanLabel(t, quiet) }),
  ]
    .filter((x) => x != null)
    .join("\n");
  return (
    <IconLabel label={t("runStep.searchingLine")} detail={detail}>
      <Stack
        direction="row"
        data-testid="search-bar"
        sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, flex: "none" }}
      >
        <Box
          component="span"
          sx={{ display: "inline-flex", color: live ? "primary.main" : "text.disabled" }}
        >
          {live ? STEP_ICON.searching : <AutorenewRounded fontSize="inherit" />}
        </Box>
        <Box sx={{ width: CONTROLS.searchBarW }}>
          <LinearProgress variant="determinate" value={searchFraction(step) * 100} />
        </Box>
      </Stack>
    </IconLabel>
  );
}
