// THE ROUTINE PAGE — battles in a queue. A routine is a saved list of legs
// (src/routine.ts) played one after another (src/routineRun.tsx): a team at
// its place, or a Classic or Tag Team Arena that picks its own enemies.
// While an arena leg plays, the page shows the enemy list as the leg sees it:
// who is next, who is skipped and why, and how the chance adds up.

import { NARROW_QUERY, useWindowShape } from "../responsive";
import { providers } from "../providers";
import { fixed } from "../i18n/locale";
import { Profiler, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { nodeShots, shotCaption, ShotButton } from "../shotButton";
import { useFilterSet } from "../filters/core";
import {
  LOG_DIMS,
  LOG_SECTIONS,
  type LogFilterCtx,
  type LogFilterRow,
} from "../filters/routineLogDims";
import { renderTimed } from "../turnTiming";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddRounded from "@mui/icons-material/AddRounded";
import CalendarMonthRounded from "@mui/icons-material/CalendarMonthRounded";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import BlockRounded from "@mui/icons-material/BlockRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import DoNotDisturbOnOutlined from "@mui/icons-material/DoNotDisturbOnOutlined";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import HourglassEmptyRounded from "@mui/icons-material/HourglassEmptyRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import {
  api,
  type ArenaBoard,
  type ArenaEnemy,
  type ArenaKind,
  type KeyState,
  type SavedTeam,
} from "../api";
import { ArenaLegDialog, TeamLegDialog, teamRecordOf } from "../arenaLegDialog";
import {
  ClanBossLegDialog,
  CursedCityLegDialog,
  GrimForestLegDialog,
  LiveArenaLegDialog,
  DoomTowerLegDialog,
  FactionWarsLegDialog,
  IronTwinsLegDialog,
} from "../keyLegDialogs";
import {
  appTeamsIn,
  gameSquad,
  CB_FIGHT,
  CC_AREA,
  cityBossId,
  cityMap,
  HARD_FIRST,
  cryptFight,
  TOWER_FIGHT,
  clanBossDayOf,
  factionDayOf,
  FW_HARD,
  FW_NORMAL,
  fwRegions,
  ladderIds,
  towerFloors,
  keyLegTeams,
  keyLegTitle,
  keyLegShort,
  ladderStages,
  LEG_BOSS,
  newClanBossStep,
  newCursedCityStep,
  newGrimForestStep,
  newLiveArenaStep,
  newDoomTowerStep,
  newFactionWarsStep,
  newIronTwinsStep,
  twinsFight,
  twinsRegions,
  twinsStages,
  type DoomTowerStep,
  type GrimForestStep,
  type KeyStep,
  SAVED_TEAM_LEGS,
  SILVER_WORDS,
  silverOf,
  towerRotations,
  liveLegTeam,
  cbWayOf,
  classicWayOf,
  rowSavedOf,
  rowSearchOf,
  teamSearchOf,
  type LegHow,
  forestGearTeam,
  keyStepEquips,
} from "../keyLegs";
import { type FightWay, type PrePlay, wayPlayed } from "../plans";
import { savedOfTeam, type TeamSavedOf } from "../champFacesContext";
import { arenaOf, noNumbers, ownSourceOf } from "../faceCard";
import { deckTeam, syncDeckTeamsFrom } from "../grimForest";
import { clanBossArea, clanBossDifficultyLabel, difficultyLabel } from "../gameSurface";
import {
  avoids,
  gemsToday,
  todaysBattles,
  type ArenaBattle,
  type ArenaLog,
  type LogKind,
} from "../arenaLog";
import { afterWaitMs, DAY_MS, HOUR_MS, MINUTE_MS, nextClockMs, sameDay } from "../timeUnits";
import { useAuraEstimate } from "../buildCard";
import {
  appArenaTeams,
  battleLimitMinutes,
  matchIsQuick,
  tagWayOf,
  learn,
  learnFromConfig,
  type ArenaPick,
  type BoardPlan,
  type Chance,
  type ChancePart,
  type Skip,
} from "../arenaPlan";
import { defaultPick, placeLabel, placeSwitches } from "../fightPlace";
import {
  FitScroll,
  SCROLL_COLUMN,
  Card,
  CountBadge,
  collectionSummary,
  FilterBar,
  DayCalendar,
  DragGhost,
  DropBin,
  SortableBox,
  FieldRow,
  InfoTip,
  Explainer,
  IconLabel,
  NameDialog,
  NumberField,
  SettingSwitch,
  ValueRow,
  PickMenu,
  PickMenuRow,
  OutcomeMark,
  StatusMark,
  Toolbar,
  MenuHint,
  ONE_LINE_DROPS,
  TRUNCATES,
  MenuRow,
  moveRows,
  MoreButton,
  RowMenu,
  rowMenuProps,
  useConfirm,
  useDayNowMs,
  useNowMs,
  useTickingNowMs,
  useRenameKey,
  whenGameDay,
  whenLabel,
  WhenText,
  type MenuAt,
  TruncatedText,
  StatName,
  SubmenuMark,
  VerbMenu,
  runGroupSx,
  runPressSx,
  runCaretSx,
  menuUnder,
  whenClockExact,
  AppDialog,
  PageLoading,
  useLaidOut,
  hoverMarks,
  intOr,
  clockLabel,
  markName,
  nameMarks,
  FoldChevron,
  foldRows,
  toggleFold,
  useControlMenus,
} from "../components";
import { suggestName } from "../nameGen";
import { foldStreaks } from "../routineLogFold";
import { GOLD_LIT } from "../motion";
import { prePlayLitWords, RunningPresses, PlayingMark } from "../runConsole";
import { priceNow } from "../placeCost";
import {
  Bar,
  BattleRows,
  ClanTag,
  RowLength,
  ShiftBar,
  battleRowGrid,
  useEnemyMenu,
} from "./ArenaPage";
import {
  DayDots,
  LegCard,
  RunNowLine,
  StepNowLine,
  TeamTile,
  useDayStartMs,
  type LegChip,
} from "./routineCards";
import { tNodes, useT, type I18nKey, type TranslateFn } from "../i18n";
import {
  champIndex,
  ACC_AXIS,
  clanBossTiers,
  regionKeyLabel,
  RES_AXIS,
  champFaces,
  champRowOf,
  SPD_AXIS,
  type Team,
  type UiChampion,
  orderedTeamIds,
} from "../optimizer/model";
import { saveTeamsFromOutside, useAccount } from "../optimizer/useAccount";
import { TeamPickMenu } from "../optimizer/teamMode";
import {
  avoidRulesOf,
  legFor,
  newArenaRoutineStep,
  newRoutine,
  ROUTINE_ENDS,
  SHUTDOWN_ASK_MS,
  newTeamStep,
  type Routine,
  type RoutineStep,
} from "../routine";
import {
  useArenaLog,
  legLogKeepMs,
  runPaused,
  startsLine,
  useLegLog,
  decodeLegLog,
  useRoutine,
  useRoutines,
  type RunRecord,
  type LegLine,
  type LegLog,
  type OpenLine,
  type StepRun,
} from "../routineRun";
import { artFaces, FitFaceStrip } from "../rosterPicker";
import { useApp, useBattleRun } from "../state";
import { CONTROLS, NO_VALUE } from "../theme";
import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { BOARD_AUTOSCROLL, SORTABLE_COLLISION, isBin, lockedSensors, useBoardDnd } from "../dnd";
import {
  ARENA_KIND_KEY,
  ARENA_TAB_KEY,
  putSessionState,
  subjectOfEpochKey,
  subjectOfLeadKey,
  useKeyedResult,
} from "../uiSession";
import { grouped } from "../arenaStats";
import type { HeroOf } from "../teamFight";
import { champName, PowerValue } from "./arenaRecord";
import { MenuIcon } from "../menuIcons";
import { Glyph, type GlyphName } from "../glyphRegistry";
import { WindowsLockedName } from "../windowsLocked";

/** Won and lost as their glyphs, each with its count; `words` ("3 won · 0
 *  lost") is the hover and the spoken name. */
function Tally(props: { won: number; lost: number; words: string }) {
  return (
    <IconLabel label={props.words}>
      <Box
        component="span"
        role="img"
        aria-label={props.words}
        sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.toolbar }}
      >
        <Glyph of="won" value={props.won} part />
        <Glyph of="lost" value={props.lost} part />
      </Box>
    </IconLabel>
  );
}

/** Every way a step's chip can name, and its words. */
type ChipHow = FightWay | LegHow;
const HOW_CHIP: Record<ChipHow, I18nKey> = {
  off: "teamFight.off",
  quick: "routine.chipQuick",
  auto: "routine.chipAuto",
  plan: "routine.chipPlan",
  best: "routine.chipBest",
  background: "keyLeg.howBackground",
};

const SKIP_KEY: Record<Skip, I18nKey> = {
  won: "routine.skipWon",
  teamPower: "routine.skipTeamPower",
  accountPower: "routine.skipAccountPower",
  avoided: "routine.skipAvoided",
  lowChance: "routine.skipLowChance",
  noTeam: "routine.skipNoTeam",
  notPicked: "routine.skipNotPicked",
};

/** A leg that played a battle before it could go no further (its gear would
 *  not go on for the next one) did start: it reads as partly played. */
const cantStartLabel = (run: StepRun): I18nKey =>
  run.won + run.lost > 0 ? "routine.statePartial" : "routine.stateCantStart";

export function stateMark(t: TranslateFn, run: StepRun | undefined, setAside: boolean) {
  if (setAside)
    return (
      <StatusMark icon={<DoNotDisturbOnOutlined />} label={t("routine.stateSetAside")} quiet />
    );
  switch (run?.state) {
    case "live":
      return (
        <StatusMark icon={<PlayArrowRounded />} label={t("routine.stateLive")} color="primary" />
      );
    // A leg that ended says why on its hover: a key leg with nothing left
    // to play ends done WITH its reason (docs/battle-runs.md).
    case "done":
      return run.ending === "cantStart" ? (
        <StatusMark
          icon={<BlockRounded />}
          label={t(cantStartLabel(run))}
          color="warning"
          detail={run.note || undefined}
        />
      ) : (
        <StatusMark
          icon={<CheckRounded />}
          label={t("routine.stateDone")}
          color="success"
          quiet
          detail={run.note || undefined}
        />
      );
    case "skipped":
      return (
        <StatusMark
          icon={<BlockRounded />}
          label={t(cantStartLabel(run))}
          color="warning"
          detail={run.note || undefined}
        />
      );
    case "failed":
      return (
        <StatusMark
          icon={<ErrorOutlineRounded />}
          label={t("routine.stateFailed")}
          detail={run.note}
          color="error"
        />
      );
    default:
      return (
        <StatusMark icon={<HourglassEmptyRounded />} label={t("routine.stateWaiting")} quiet />
      );
  }
}

/** An enemy's champions as the scout knows them (`ArenaScout`) — what their faces open on
 *  hover before (or without) a battle of our own against them today. */

/** A scrolling box clips at its edge: room for the faces' rings. */
const LIST_PAD = { p: CONTROLS.gap.wrap } as const;
/** The leg log of an account with none, one object for every render. */
const NO_LEG_LOG = decodeLegLog(null);

/** The Cursed City's stages won and stages in all, per difficulty, Amius
 *  among them. */
const cityWon = (passed: readonly number[]) => {
  const won = new Set(passed);
  return Object.fromEntries(
    HARD_FIRST.map((d) => {
      const boss = cityBossId(d);
      const ids = [...cityMap(d).map((n) => n.id), ...(boss == null ? [] : [boss])];
      return [d, { won: ids.filter((id) => won.has(id)).length, of: ids.length }];
    }),
  );
};

export default function RoutinePage(
  props: {
    /** A chances link opens Arena stats. */
    onNavigate?: (page: "arena") => void;
  } = {},
) {
  const t = useT();
  const app = useApp();
  const { battleRun } = useBattleRun();
  const { online, config, syncEpoch } = app;
  const { data, pending, heroOf } = useAccount();
  const ctl = useRoutine();
  const confirm = useConfirm();
  const accountId = data?.accountId ?? null;
  const run = ctl.run;
  const playing = run != null && !run.done;

  // The routines and the arena log, both read once per account (and the log
  // again whenever a battle of this page's run landed).
  const [routines, save] = useRoutines(accountId);
  const [log, saveLog] = useArenaLog(accountId);
  const legLogRead = useLegLog(accountId);
  const legLog = legLogRead ?? NO_LEG_LOG;
  const [editing, setEditing] = useState<RoutineStep | null>(null);
  // The game's saved teams, read again on every sync and whenever a step's
  // dialog opens: a team saved in the game while the app ran showed only
  // after a restart, and saving one moves nothing
  // the sync's probe sees. Between reads the last list stays (`subjectOf`).
  // With a dialog open, coming back to the app reads them again too: a team
  // added, changed or renamed in the game shows without reopening it.
  // One small read per return, none while away.
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    if (!editing) return;
    const back = () => setReturns((n) => n + 1);
    window.addEventListener("focus", back);
    const unfocus = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) back();
    });
    return () => {
      window.removeEventListener("focus", back);
      void unfocus.then((f) => f());
    };
  }, [editing]);
  const [readSaved, writeSaved] = useKeyedResult<SavedTeam[]>({
    subjectOf: subjectOfEpochKey,
    keep: "routine:saved",
  });
  const savedKey = `${accountId}:${online}|${syncEpoch}.${editing ? returns + 1 : 0}`;
  useEffect(() => {
    if (!online) return;
    let live = true;
    void api
      .arenaSavedTeams()
      .catch(() => [])
      .then((v) => live && writeSaved(savedKey, v));
    return () => {
      live = false;
    };
  }, [online, savedKey, writeSaved]);
  const saved = readSaved(savedKey);
  const laidOut = useLaidOut(!online || saved != null);
  // The game's saved teams each key leg's picker lists: its place's own group.
  const [readKeySaved, writeKeySaved] = useKeyedResult<Record<string, SavedTeam[]>>({
    subjectOf: subjectOfEpochKey,
    keep: "routine:keySaved",
  });
  useEffect(() => {
    if (!online) return;
    let live = true;
    void Promise.all(
      SAVED_TEAM_LEGS.map((k) =>
        api
          .keyLegSavedTeams(k)
          .catch(() => [])
          .then((v) => [k, v] as const),
      ),
    ).then((v) => live && writeKeySaved(savedKey, Object.fromEntries(v)));
    return () => {
      live = false;
    };
  }, [online, savedKey, writeKeySaved]);
  const keySaved = readKeySaved(savedKey);
  // The teams an arena leg may field: the game's saved ones and ours. Null
  // while there is neither (the game unread and no team of ours placed).
  const ours = appArenaTeams(data?.teams);
  const legTeams = saved || ours.length ? [...(saved ?? []), ...ours] : null;

  const current = routines?.list.find((r) => r.id === routines.currentId) ?? null;
  const saveRoutine = (r: Routine) =>
    routines && save({ ...routines, list: routines.list.map((x) => (x.id === r.id ? r : x)) });
  const setSteps = (steps: RoutineStep[]) => current && saveRoutine({ ...current, steps });

  const [pickAt, setPickAt] = useState<HTMLElement | null>(null);
  const [teamAt, setTeamAt] = useState<HTMLElement | null>(null);
  const [addAt, setAddAt] = useState<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [routineMenu, setRoutineMenu] = useState<MenuAt | null>(null);
  const [startAtOpen, setStartAtOpen] = useState(false);
  const [legMenu, setLegMenu] = useState<({ id: string } & MenuAt) | null>(null);
  // The leg the middle column shows while nothing plays.
  const [selId, setSelId] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const two = useWindowShape().expanded;
  // F2 renames the routine shown, as it renames the team shown on Teams.
  useRenameKey(pageRef, playing || !current ? null : () => setRenaming(true));

  const champById = useMemo(() => champIndex(data?.champions ?? []), [data?.champions]);

  const addRoutine = () => {
    // Still one click, now with a rolled routine name
    // rather than "Routine 3"; ⋯ › Rename… has the die to change it.
    const r = newRoutine(
      suggestName(
        (routines?.list ?? []).map((x) => x.name),
        "routine",
      ).name,
    );
    save({ list: [...(routines?.list ?? []), r], currentId: r.id });
  };
  const deleteRoutine = async () => {
    if (!current || !routines) return;
    if (
      !(await confirm({
        title: t("routine.deleteConfirm", { name: markName(current.name) }),
        detail: t("routine.deleteConfirmDetail"),
        action: t("common.delete"),
      }))
    )
      return;
    const list = routines.list.filter((r) => r.id !== current.id);
    save({ list, currentId: list[0]?.id ?? null });
  };

  // The step the log is narrowed to; none shows every step's.
  const sel = current?.steps.find((x) => x.id === selId) ?? null;
  // The day the log card shows (days back).
  const [logBack, setLogBack] = useState(0);
  const stepIndex = run?.currentStepId
    ? (current?.steps.findIndex((s) => s.id === run.currentStepId) ?? -1)
    : -1;
  const startRoutine = () => {
    if (!current || !data) return;
    void ctl.start(current, { data, heroOf });
  };

  const placedTeams = (data ? orderedTeamIds(data.teams) : []).flatMap((id) => {
    const team = data?.teams.teams[id];
    return team && !team.unnamed && team.battle.place ? [{ id, team }] : [];
  });

  /** What a leg can do: the switch, its menu and the keys share these. */
  const legVerbs = (step: RoutineStep, i: number) => {
    const steps = current!.steps;
    const move = (d: number) => setSteps(arrayMove(steps, i, i + d));
    return {
      move,
      setAside: () =>
        setSteps(steps.map((s) => (s.id === step.id ? { ...s, skipped: !s.skipped } : s))),
      // A step holds its whole setup: removing it asks.
      remove: async () => {
        if (
          await confirm({
            title: t("routine.removeLegTitle", { name: markName(legTitle(step)) }),
            detail: t("routine.removeLegDetail"),
            action: t("common.remove"),
          })
        )
          setSteps(current!.steps.filter((s) => s.id !== step.id));
      },
    };
  };
  // STEPS MOVE BY DRAG AND DROP, beside the menu's
  // Move up / Move down, and leave on the drop-to-delete bar as every
  // dragged row in the app does — asking first, as the menu's Remove.
  // Both are the menu's own verbs. The pointer travels before a drag
  // starts, so a click still selects and a double-click still edits; while
  // the routine plays nothing can be picked up, as its menu's moves are
  // dimmed.
  const legSensors = useBoardDnd();
  const onLegDragEnd = (e: DragEndEvent) => {
    const over = e.over?.id;
    if (!current || over == null || e.active.id === over) return;
    const from = current.steps.findIndex((s) => s.id === e.active.id);
    if (from < 0) return;
    const verbs = legVerbs(current.steps[from]!, from);
    if (isBin(e.over)) {
      void verbs.remove();
      return;
    }
    const to = current.steps.findIndex((s) => s.id === over);
    if (to >= 0) verbs.move(to - from);
  };
  const legAt = legMenu ? (current?.steps.findIndex((s) => s.id === legMenu.id) ?? -1) : -1;
  const legStep = legAt >= 0 ? current!.steps[legAt] : null;
  const legTitle = (step: RoutineStep) =>
    step.k === "team"
      ? (data?.teams.teams[step.teamId]?.name ?? t("routine.noTeam"))
      : step.k === "arena"
        ? t(step.kind === "classic" ? "routine.addClassic" : "routine.addTagTeam")
        : keyLegTitle(t, step.k);
  /** A step for the Today card's chip: its place's letters, or a team's
   *  initials — a team is named by its user, so its initials are its name,
   *  not catalog text. */
  // glyph-allow: Today's chip: nine places side by side, their glyphs too alike — the user's call
  const legShort = (step: RoutineStep): string => {
    if (step.k === "arena")
      return t(step.kind === "classic" ? "routine.classicShort" : "routine.tagTeamShort");
    if (step.k !== "team") return keyLegShort(t, step.k);
    const name = data?.teams.teams[step.teamId]?.name ?? "";
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => [...w][0])
      .join("")
      .toLocaleUpperCase();
    return initials || NO_VALUE;
  };
  const legMenuEl = (
    <RowMenu
      at={legMenu}
      onClose={() => setLegMenu(null)}
      heading={t("routine.legTitle", { n: legAt + 1 })}
      name={legStep ? legTitle(legStep) : undefined}
      act={
        legStep
          ? [
              // The routine's Play for this step alone:
              // its gear back at the end, the PC kept on.
              <MenuRow
                key="playOnly"
                icon={<MenuIcon of="play" />}
                label={t("routine.playOnlyStep")}
                detail={
                  playing
                    ? t("routine.playOnlyStepOff")
                    : !online
                      ? t("routine.playDead")
                      : undefined
                }
                disabled={playing || !online || !data}
                onClick={() => {
                  setLegMenu(null);
                  if (current && data)
                    void ctl.start(current, { data, heroOf }, { stepId: legStep.id });
                }}
              />,
            ]
          : undefined
      }
      change={
        legStep
          ? [
              <MenuRow
                key="edit"
                icon={<MenuIcon of="edit" />}
                label={t("routine.edit")}
                disabled={playing}
                trailing={<MenuHint>{t("gesture.doubleClick")}</MenuHint>}
                onClick={() => {
                  setLegMenu(null);
                  setEditing(legStep);
                }}
              />,
            ]
          : undefined
      }
      arrange={
        legStep
          ? [
              ...moveRows(t, {
                first: legAt === 0,
                last: legAt === current!.steps.length - 1,
                disabled: playing,
                move: (by) => {
                  setLegMenu(null);
                  legVerbs(legStep, legAt).move(by);
                },
              }),
            ]
          : undefined
      }
      onOff={
        legStep && !playing
          ? {
              off: legStep.skipped === true,
              label: t(legStep.skipped ? "routine.putBack" : "routine.setAside"),
              run: () => legVerbs(legStep, legAt).setAside(),
            }
          : undefined
      }
      del={
        legStep
          ? {
              label: t("routine.removeLeg"),
              disabled: playing,
              run: () => void legVerbs(legStep, legAt).remove(),
            }
          : undefined
      }
    />
  );

  // What each saved team has done in its arena, for the leg cards' tiles.
  // Learned once per log: a playing run re-renders the page on every step.
  const dayStartMs = useDayStartMs();
  const learned = useMemo(() => {
    const h = learnFromConfig(config, dayStartMs);
    return { classic: learn(log, "classic", h), tagTeam: learn(log, "tagTeam", h) };
  }, [log, config, dayStartMs]);

  // A leg card's tile: the faces fill it, overlapping when it is narrow.
  const tileFaces = (ids: readonly number[], savedOf?: TeamSavedOf) => (
    <FitFaceStrip
      champs={champFaces(ids, champById, heroOf)}
      size={CONTROLS.avatar.pickRowEnemy}
      sourceOf={ownSourceOf(savedOf)}
    />
  );
  // A leg that equips saved gear shows it on its tile's faces, as its
  // dialog's team picker does: the gear of the app team with these champions.
  const gearOf = (gear: boolean, team: SavedTeam) =>
    gear ? rowSavedOf(data?.teams, team) : undefined;

  /** The teams a key leg may field, as the dialogs and the cards list them. */
  const cbTeams = () => keyLegTeams(keySaved?.clanBoss ?? null, data?.teams, CB_FIGHT);
  const towerTeams = () => keyLegTeams(keySaved?.doomTower ?? null, data?.teams, TOWER_FIGHT);
  const cryptTeams = (region: string) =>
    keyLegTeams(keySaved?.factionWars ?? null, data?.teams, cryptFight(region));
  const twinsTeams = (region: string) => {
    const fight = twinsFight(region);
    return fight ? keyLegTeams(keySaved?.ironTwins ?? null, data?.teams, fight) : [];
  };
  const silverChip = (step: DoomTowerStep) => {
    const modes = new Set(towerRotations().map((r) => silverOf(step, r)));
    const only = modes.size === 1 ? [...modes][0] : undefined;
    return t(only ? SILVER_WORDS[only].chip : "keyLeg.chipSilverMixed");
  };
  /** A leg's plan team by its name; none (or gone) = the game's auto. */
  const planTeam = (id: string | null | undefined) => (id ? data?.teams.teams[id] : undefined);
  /** BEST, the plan team's name, or the game's auto
   *  (BEST plays in place of the plan team). */
  const planChip = (id: string | null, best: boolean) =>
    best ? t("routine.chipBest") : (planTeam(id)?.name ?? t("routine.chipAuto"));
  // One chip while both difficulties play one way, else one each. Told
  // apart by TEAM, not by name: two teams can share one; a gone team plays
  // auto, as none does.
  const forestPlanChips = (step: GrimForestStep) => {
    const best = (d: string) => step.best.includes(d);
    const plan = (d: string) => (planTeam(step.plans[d]) ? step.plans[d]! : null);
    const ways = new Set(step.difficulties.map((d) => (best(d) ? "best" : `plan:${plan(d)}`)));
    return ways.size <= 1
      ? step.difficulties.slice(0, 1).map((d) => planChip(plan(d), best(d)))
      : step.difficulties.map((d) =>
          t("keyLeg.chipPlanAt", {
            difficulty: difficultyLabel(d),
            plan: planChip(plan(d), best(d)),
          }),
        );
  };
  /** A chip drawn as its glyph and value, its words on hover. */
  const glyphChip = (of: GlyphName, value: ReactNode, words: string): LegChip => ({
    key: words,
    node: <Glyph of={of} value={value} words={words} />,
  });
  const howChip = (how: ChipHow): LegChip =>
    how === "auto" ? glyphChip("auto", undefined, t(HOW_CHIP.auto)) : t(HOW_CHIP[how]);
  const retriesChip = (n: number, key: "routine.chipRetries" | "keyLeg.chipRetries") =>
    glyphChip("retries", n, t(key, { n }));
  /** A leg's row by its team id, champions and all — a game saved team
   *  borrows the plan of ours with the same champions, so the way a chip
   *  reads needs them; one no longer listed has none. */
  const rowOf = (list: readonly SavedTeam[] | null, id: number) =>
    list?.find((x) => x.id === id) ?? { id, heroIds: [] };
  /** The ways a leg's rows fight, each once (a way is per row now). */
  const howChips = (ways: readonly ChipHow[]) => [...new Set(ways)].map(howChip);
  /** A row's lit pre-play chip, none where off or
   *  dead: `team` is the row whose plan it reads. */
  const rowLit = (
    prePlay: PrePlay,
    way: ChipHow,
    team: Pick<SavedTeam, "id" | "heroIds"> | null,
  ): string[] => {
    const at = {
      way: way === "plan" && !(team && rowSearchOf(data?.teams, team)) ? ("auto" as const) : way,
      place: null,
      search: team ? rowSearchOf(data?.teams, team) : null,
    };
    const words = prePlayLitWords(t, prePlay, at);
    return words ? [words] : [];
  };
  /** A leg's lit pre-play chip read through the plan team it names. */
  const planLit = (prePlay: PrePlay, best: boolean, planId: string | null): string[] => {
    const words = prePlayLitWords(t, prePlay, {
      way: best ? "best" : planTeam(planId) ? "plan" : "auto",
      place: null,
      search: teamSearchOf(data?.teams, best ? null : planId),
    });
    return words ? [words] : [];
  };
  /** Every lit pre-play chip of a key leg, each value once (`LegCard`). */
  const keyLegLit = (step: KeyStep): string[] => {
    switch (step.k) {
      case "clanBoss": {
        if (step.teamId == null) return [];
        const row = rowOf(cbTeams(), step.teamId);
        return rowLit(step.prePlay[String(row.id)] ?? "off", cbWayOf(step, data?.teams, row), row);
      }
      case "factionWars":
        return step.rows
          .filter((r) => r.on)
          .flatMap((r) =>
            rowLit(r.prePlay, r.how, cryptTeams(r.region).find((x) => x.id === r.teamId) ?? null),
          );
      case "ironTwins":
        return step.rows
          .filter((r) => r.on)
          .flatMap((r) =>
            rowLit(r.prePlay, r.how, twinsTeams(r.region).find((x) => x.id === r.teamId) ?? null),
          );
      case "doomTower":
        return rowLit(
          step.prePlay,
          step.how,
          towerTeams().find((x) => x.id === step.teamId) ?? null,
        );
      case "cursedCity":
        return planLit(step.prePlay, step.best, step.planTeamId);
      case "grimForest":
        return step.difficulties.flatMap((d) => [
          ...planLit(step.prePlay[d] ?? "off", step.best.includes(d), step.plans[d] ?? null),
          ...(step.bosses[d] ?? [])
            .filter((b) => b.best || b.planTeamId != null)
            .flatMap((b) => planLit(b.prePlay, b.best, b.planTeamId)),
        ]);
      case "liveArena":
        return [];
    }
  };
  const keyLegChips = (step: KeyStep): LegChip[] => {
    const cb = (ds: string[]) => ds.map((d) => clanBossDifficultyLabel(LEG_BOSS, d)).join(", ");
    switch (step.k) {
      case "clanBoss": {
        const rows = cbTeams();
        return [
          ...(step.finish.length ? [t("keyLeg.chipEveryDay", { list: cb(step.finish) })] : []),
          ...(step.spare.length ? [t("keyLeg.chipSpare", { list: cb(step.spare) })] : []),
          ...(step.teamId == null
            ? []
            : howChips([cbWayOf(step, data?.teams, rowOf(rows, step.teamId))])),
          ...(step.collectRewards ? [t("keyLeg.chipCollectRewards")] : []),
          ...(step.inboxKeys
            ? [
                step.inboxWithinHours == null
                  ? t("keyLeg.chipInboxKeys")
                  : t("keyLeg.chipInboxWithin", { n: step.inboxWithinHours }),
              ]
            : []),
        ];
      }
      case "factionWars":
        return [
          t("keyLeg.chipCrypts", { count: step.rows.filter((r) => r.on).length }),
          ...howChips(step.rows.filter((r) => r.on).map((r) => r.how)),
          ...(step.push ? [t("keyLeg.chipPush")] : []),
          ...(step.retries ? [retriesChip(step.retries, "keyLeg.chipRetries")] : []),
          ...(step.claimTagKey ? [t("keyLeg.chipTagKey")] : []),
        ];
      case "doomTower":
        return [
          step.difficulties.map((d) => difficultyLabel(d)).join(", "),
          howChip(step.how),
          ...(step.bosses ? [t("keyLeg.chipBosses")] : []),
          silverChip(step),
        ];
      case "cursedCity":
        return [
          step.difficulties.map((d) => difficultyLabel(d)).join(", "),
          planChip(step.planTeamId, step.best),
          ...(step.order === "easiest" ? [t("keyLeg.ccEasiest")] : []),
          ...(step.amius === "last" ? [t("keyLeg.chipAmiusLast")] : []),
          ...(step.retries ? [retriesChip(step.retries, "keyLeg.chipRetries")] : []),
        ];
      case "grimForest":
        return [
          step.difficulties.map((d) => difficultyLabel(d)).join(", "),
          ...forestPlanChips(step),
          ...(step.retries ? [retriesChip(step.retries, "keyLeg.chipRetries")] : []),
        ];
      case "ironTwins": {
        const on = step.rows.filter((r) => r.on);
        return [
          t("keyLeg.chipAffinities", { count: on.length }),
          ...howChips(on.map((r) => r.how)),
          ...(step.push ? [t("keyLeg.chipPush")] : []),
          ...(on.some((r) => r.refill) ? [t("keyLeg.chipItRefill")] : []),
        ];
      }
      case "liveArena":
        return [
          step.times > 0 ? t("routine.times", { count: step.times }) : t("routine.untilTokens"),
          howChip(step.how),
          ...(step.gear ? [t("routine.chipGear")] : []),
          ...(step.seasonRewards ? [t("keyLeg.chipSeasonRewards")] : []),
          ...(step.refill === "held" ? [t("routine.chipRefillHeld")] : []),
          ...(step.refill === "buy" ? [t("routine.chipRefillBuy")] : []),
        ];
    }
  };
  const keyLegTiles = (step: KeyStep) => {
    /** `gearTeam`: whose saved gear the run puts on, where the leg names
     *  one (a city or forest gear team; null = none); else the row's own. */
    const tile = (team: SavedTeam, detail: string, gearTeam?: Team | null) => (
      <TeamTile
        key={`${team.id}|${detail}`}
        faces={tileFaces(
          team.heroIds,
          gearTeam !== undefined ? savedOfTeam(gearTeam, true) : gearOf(keyStepEquips(step), team),
        )}
        name={team.name}
        detail={detail}
      />
    );
    const none = <Typography variant="hint">{t("routine.noTeamsTicked")}</Typography>;
    switch (step.k) {
      case "clanBoss": {
        const teams = cbTeams();
        const team = teams.find((x) => x.id === step.teamId);
        // No detail: the card's own title already says where it plays.
        return team ? tile(team, "") : none;
      }
      case "factionWars": {
        const rows = step.rows.flatMap((r) => {
          const team = r.on ? cryptTeams(r.region).find((x) => x.id === r.teamId) : undefined;
          return team ? [tile(team, regionKeyLabel(r.region))] : [];
        });
        // A ticked crypt with no team plays the game's team on its picker.
        return rows.length ? (
          rows
        ) : step.rows.some((r) => r.on) ? (
          <Typography variant="hint">{t("keyLeg.fwGameTeams")}</Typography>
        ) : (
          none
        );
      }
      case "doomTower": {
        const team = towerTeams().find((x) => x.id === step.teamId);
        // No team picked: the game's squad on each floor's picker climbs.
        return team ? (
          tile(team, t("keyLeg.dtClimb"))
        ) : (
          <Typography variant="hint">{t("keyLeg.pickerTeam")}</Typography>
        );
      }
      case "cursedCity": {
        // Our teams that play in the city, each where it plays; a stage none
        // of them names plays the game's own team there.
        const placed = appTeamsIn(data?.teams, CC_AREA);
        // A placed team wears its own saved gear while the leg equips at
        // all, so its tile shows that.
        return placed.length ? (
          placed.map((x) => tile(x, placeLabel(t, x.place)))
        ) : (
          <Typography variant="hint">{t("keyLeg.ccGameTeams")}</Typography>
        );
      }
      case "grimForest": {
        // The deck teams: one per difficulty, following the game's deck.
        const decks = step.difficulties.flatMap((d) => {
          const deck = data ? deckTeam(data.teams, d) : null;
          if (!deck) return [];
          // The difficulty's gear team, as the run puts it on.
          const gear = forestGearTeam(step, data?.teams, d)?.team ?? null;
          return [tile(gameSquad(deck.team.order, deck.team.name), difficultyLabel(d), gear)];
        });
        return decks.length ? (
          decks
        ) : (
          <Typography variant="hint">{t("keyLeg.gfNoDeck")}</Typography>
        );
      }
      case "ironTwins": {
        // One tile per team: the four affinities often share one.
        const seen = new Set<number>();
        const rows = step.rows.flatMap((r) => {
          const team = r.on ? twinsTeams(r.region).find((x) => x.id === r.teamId) : undefined;
          if (!team || seen.has(team.id)) return [];
          seen.add(team.id);
          return [tile(team, "")];
        });
        return rows.length ? (
          rows
        ) : (
          <Typography variant="hint">{t("keyLeg.itGameTeams")}</Typography>
        );
      }
      case "liveArena": {
        const team = liveLegTeam(step, data?.teams);
        return team ? (
          tile(
            gameSquad(team.order, team.name),
            t(team.battle.live.roles.length ? "keyLeg.laPoolRoles" : "keyLeg.laPool", {
              count: team.order.length,
            }),
            // Its own saved gear, as its dialog and the run read it — a pool
            // is no team "with exactly these champions".
            team,
          )
        ) : (
          <Typography variant="hint">
            {hoverMarks(t("keyLeg.laNoTeam", { page: t("nav.teams") }))}
          </Typography>
        );
      }
    }
  };

  // Today's battles of a kind: one dot each, won or lost.
  const wonToday = (kind: LogKind) =>
    todaysBattles(log, kind, dayStartMs).flatMap((b) => (b.won == null ? [] : [b.won]));

  const legRow = (step: RoutineStep, i: number) => {
    // The run that ended today stands on its steps too — "This
    // run"'s summary moved here.
    const sr = (ownRun ?? todayRun)?.steps[step.id];
    const menu = {
      title: t("routine.legTitle", { n: i + 1 }),
      open: (at: MenuAt) => setLegMenu({ id: step.id, ...at }),
    };
    /** The step's tally on its head. Where its win dots stand (`dots`),
     *  they ARE the tally: only the points join them. Else won and lost as
     *  their glyphs, the words on hover. */
    const tally = (dots: boolean): ReactNode => {
      if (!sr) return undefined;
      const points = sr.points ? t("arena.pointsWon", { n: sr.points }) : null;
      if (dots || !(sr.won || sr.lost)) return points ?? undefined;
      const words = sr.points
        ? t("routine.stepTally", { won: sr.won, lost: sr.lost, points: sr.points })
        : t("routine.wonLost", { won: sr.won, lost: sr.lost });
      return (
        <Box
          component="span"
          sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.toolbar }}
        >
          <Tally won={sr.won} lost={sr.lost} words={words} />
          {points}
        </Box>
      );
    };
    const live = run?.currentStepId === step.id && playing;
    const common = {
      status: stateMark(t, sr, step.skipped),
      live,
      off: step.skipped,
      note: live || sr?.state === "failed" ? sr?.note : undefined,
      // The step's line of the run — where the game is, what it
      // spends, its chances (out of Today's head).
      now: (
        <StepNowLine
          step={step}
          run={ownRun}
          note={live || sr?.state === "failed" ? sr?.note : undefined}
          onChance={openChances}
        />
      ),
      // A leg set aside is a leg turned OFF: its switch, as every row that
      // turns off wears one. Its other verbs live in its menu.
      toggle: {
        label: t(step.skipped ? "routine.putBack" : "routine.setAside"),
        disabled: playing,
        run: () => legVerbs(step, i).setAside(),
      },
      menu,
      onDoubleClick: () => !playing && setEditing(step),
      selected: sel?.id === step.id,
      onClick: () => setSelId(sel?.id === step.id ? null : step.id),
    };
    if (step.k === "team") {
      const team = data?.teams.teams[step.teamId];
      return (
        <LegCard
          key={step.id}
          {...common}
          name={team?.name ?? t("routine.noTeam")}
          count={tally(false)}
          chips={[
            step.times > 0 ? t("routine.times", { count: step.times }) : t("routine.untilStopped"),
            step.how.way === "auto"
              ? glyphChip("auto", undefined, t("teamFight.auto"))
              : t(`teamFight.${step.how.way}`),
            ...(step.how.superRaid && placeSwitches(team?.battle.place ?? null).superRaid
              ? [t("teamFight.superRaid")]
              : []),
          ]}
          litChips={
            team
              ? [
                  prePlayLitWords(t, step.how.prePlay, {
                    way: wayPlayed(step.how.way, team.battle.plan.length > 0),
                    place: team.battle.place,
                    search: team.battle.plan.length ? team.battle.search : null,
                  }) ?? [],
                ].flat()
              : []
          }
          tiles={
            <TeamTile
              faces={tileFaces(team?.order ?? [], step.gear ? savedOfTeam(team) : undefined)}
              name={team?.name ?? t("routine.noTeam")}
              detail={team?.battle.place ? placeLabel(t, team.battle.place) : t("routine.noTeam")}
            />
          }
        />
      );
    }
    if (step.k !== "arena") {
      return (
        <LegCard
          key={step.id}
          {...common}
          name={keyLegTitle(t, step.k)}
          dots={
            step.k === "liveArena" && wonToday("live").length ? (
              <DayDots won={wonToday("live")} />
            ) : undefined
          }
          count={tally(step.k === "liveArena" && wonToday("live").length > 0)}
          chips={keyLegChips(step)}
          litChips={keyLegLit(step)}
          tiles={keyLegTiles(step)}
        />
      );
    }
    const classic = step.kind === "classic";
    const stats = learned[step.kind];
    const teams = legTeams;
    const ticked = step.teamIds.flatMap((id) => teams?.find((x) => x.id === id) ?? []);
    const won = wonToday(step.kind);
    const limitMin = battleLimitMinutes(step, !classic && matchIsQuick(step, step.teamIds));
    const chips: LegChip[] = [
      step.times === 0
        ? t("routine.untilTokens")
        : step.perDay
          ? t(classic ? "routine.battlesADay" : "routine.seriesADay", { count: step.times })
          : t(classic ? "routine.battlesCount" : "routine.seriesCount", { count: step.times }),
      // Classic: each team's own way, each once.
      ...(classic
        ? howChips(step.teamIds.map((id) => classicWayOf(step, data?.teams, rowOf(teams, id))))
        : howChips(step.teamIds.map((id) => tagWayOf(step, id)))),
      ...(step.refill === "held"
        ? [
            step.refillWithinHours == null
              ? t("routine.chipRefillHeld")
              : t("routine.chipRefillWithin", { n: step.refillWithinHours }),
          ]
        : []),
      ...(step.refill === "buy" ? [t("routine.chipRefillBuy")] : []),
      ...(limitMin != null
        ? [
            glyphChip(
              "battleTime",
              t("mark.minutes", { n: limitMin }),
              t(classic ? "routine.chipMinutes" : "routine.chipMinutesTag", { n: limitMin }),
            ),
          ]
        : []),
      ...(step.retries > 0 ? [retriesChip(step.retries, "routine.chipRetries")] : []),
      ...(step.minChance > 0
        ? [
            {
              key: t("routine.chipMinChance", { pct: step.minChance }),
              node: (
                <Glyph
                  of="winChance"
                  share={step.minChance / 100}
                  value={t("mark.atLeast", {
                    value: t("optimizer.percent", { n: step.minChance }),
                  })}
                  words={t("routine.chipMinChance", { pct: step.minChance })}
                />
              ),
            },
          ]
        : []),
      ...(step.avoid.on ? [t("routine.chipAvoid")] : []),
      ...(step.gear ? [t("routine.chipGear")] : []),
      ...(!classic && step.order === "fixed" ? [t("routine.chipFixed")] : []),
    ];
    const record = teamRecordOf(
      t,
      log,
      step.kind,
      teams ?? [],
      (h) => champById.get(h)?.typeId,
      stats,
    );
    // "Teams this step" on the tiles — each team's battles in
    // this arena today, and its wins.
    const fielded = todaysBattles(log, step.kind, dayStartMs).flatMap((b) =>
      b.teams.flatMap((x, k) => {
        const won = b.rounds[k] ?? b.won;
        return won == null ? [] : [{ id: x.id, won }];
      }),
    );
    const tileDetail = (id: number) => {
      const own = fielded.filter((b) => b.id === id);
      return own.length
        ? t("routine.teamUse", { count: own.length, won: own.filter((b) => b.won).length })
        : record(id);
    };
    return (
      <LegCard
        key={step.id}
        {...common}
        name={t(classic ? "routine.addClassic" : "routine.addTagTeam")}
        dots={won.length ? <DayDots won={won} /> : undefined}
        count={tally(won.length > 0)}
        chips={chips}
        litChips={
          classic
            ? step.teamIds.flatMap((id) => {
                const row = rowOf(teams, id);
                return rowLit(
                  step.prePlay[String(id)] ?? "off",
                  classicWayOf(step, data?.teams, row),
                  row,
                );
              })
            : []
        }
        tiles={
          <>
            {ticked.map((team, k) => (
              <TeamTile
                key={team.id}
                slot={!classic && step.order === "fixed" && k < 3 ? k + 1 : undefined}
                // The gear the leg fights in: the
                // team's saved gear where the leg equips it, else as worn.
                faces={tileFaces(team.heroIds, gearOf(step.gear, team))}
                name={team.name}
                detail={tileDetail(team.id)}
              />
            ))}
            {!ticked.length && <Typography variant="hint">{t("routine.noTeamsTicked")}</Typography>}
          </>
        }
      />
    );
  };

  // What the game says now: the deck teams' Grim Forest decks, and — while
  // a key leg's dialog is open — today's clan boss damage, the stages won,
  // the floors climbed. Read again each time a leg of a run ends and when
  // the run ends — never mid-battle, where the read would queue behind the
  // leg's own bridge calls; the last answer stands meanwhile. The keys
  // themselves are the nav rail's (`NavResources`).
  const [readKeys, writeKeys] = useKeyedResult<KeyState>({
    subjectOf: subjectOfLeadKey,
    keep: "routine:keys",
  });
  const keyAsk = editing && editing.k !== "team" && editing.k !== "arena" ? editing.k : null;
  const legsEnded = playing
    ? Object.values(run.steps).filter((s) => s.state !== "waiting" && s.state !== "live").length
    : -1;
  const keysKey = `${accountId}|${online}|${keyAsk}|${legsEnded}`;
  const readKeysNow = useCallback(
    (key: string, isLive: () => boolean) => {
      const ladders =
        keyAsk === "factionWars"
          ? fwRegions().flatMap((region) =>
              [FW_NORMAL, FW_HARD].map((difficulty) => ({
                region,
                difficulty,
                ids: ladderIds(region, difficulty),
              })),
            )
          : [];
      void api
        .keyLegState(ladders, [])
        .then((v) => isLive() && writeKeys(key, v))
        .catch(() => {});
    },
    [keyAsk, writeKeys],
  );
  useEffect(() => {
    if (!online || legsEnded === 0) return;
    let live = true;
    readKeysNow(keysKey, () => live);
    return () => {
      live = false;
    };
  }, [online, legsEnded, keysKey, readKeysNow]);
  const keyState = readKeys(keysKey);
  const keysReadMs = useNowMs();
  // Which DAY it is, for "tomorrow" in the run line: no need to redraw the
  // page each second while a start waits.
  const laterNowMs = useDayNowMs();
  // The deck teams follow the game's decks from the first read, not only
  // once a Grim Forest leg has played: decks set in game show here at once.
  const forest = keyState?.grimForest ?? null;
  useEffect(() => {
    if (!forest || !data) return;
    const next = syncDeckTeamsFrom(data.teams, forest.per, champById, t);
    if (next) saveTeamsFromOutside(next);
  }, [forest, data, champById, t]);

  /** A leg's dialog saved: the leg in place, or a new one at the end. */
  const saveLeg = (step: RoutineStep) => {
    setEditing(null);
    if (!current) return;
    const has = current.steps.some((s) => s.id === step.id);
    setSteps(
      has ? current.steps.map((s) => (s.id === step.id ? step : s)) : [...current.steps, step],
    );
  };
  // The run of the routine on screen; another routine's run is not shown.
  const ownRun = run && current && run.routineId === current.id ? run : null;
  const ended = ownRun?.done ? ownRun : null;
  // A start set for later on this account, whichever routine it is: said
  // in the run line while nothing plays.
  const later = ctl.later?.accountId === accountId ? ctl.later : null;
  const laterName = later && routines?.list.find((r) => r.id === later.routineId)?.name;
  const laterLine =
    later && laterName != null ? startsLine(t, laterName, later.atMs, laterNowMs) : "";
  const runLine =
    !ownRun || (!playing && laterLine)
      ? laterLine
      : ownRun.done
        ? t("routine.ended", {
            n: Object.values(ownRun.steps).filter((s) => s.state !== "waiting").length,
            count: current!.steps.length,
          })
        : t(runPaused(ownRun.clock) ? "routine.progressPaused" : "routine.progress", {
            n: stepIndex + 1,
            count: current!.steps.length,
          });

  // TODAY'S RUN while nothing plays: the run that
  // just ended, else the one stored today — so a restart keeps it.
  const storedRun = current ? legLog.runs[current.id] : undefined;
  const todayRun: RunRecord | null =
    ended ?? (!ownRun && storedRun && storedRun.startedMs >= dayStartMs ? storedRun : null);
  // That run on the Steps card's head — when, and what it won.
  const runTally = (() => {
    if (!todayRun || !current) return "";
    const sum = (f: "won" | "lost" | "points") =>
      current.steps.reduce((a, s) => a + (todayRun.steps[s.id]?.[f] ?? 0), 0);
    const when = (ms: number) => whenLabel(t, ms, laterNowMs).short;
    return t("routine.runTally", {
      from: when(todayRun.startedMs),
      to: when(todayRun.endedMs ?? todayRun.startedMs),
      won: sum("won"),
      lost: sum("lost"),
      points: sum("points"),
    });
  })();
  /** Arena stats' Chances, on this arena. */
  const openChances = (kind: ArenaKind) => {
    putSessionState(ARENA_KIND_KEY, kind);
    putSessionState(ARENA_TAB_KEY, "chances");
    props.onNavigate?.("arena");
  };

  // Still reading: the account, or its routines — never "No routine yet"
  // for routines that have not arrived.
  // The leg log decides the layout too (a day's battles stand above the legs),
  // so the page waits for it rather than painting without and pushing down.
  // The game's saved teams too, for a moment (`useLaidOut`).
  if (pending || (accountId && (routines == null || legLogRead == null || !laidOut)))
    return <PageLoading />;

  return (
    <Stack
      ref={pageRef}
      tabIndex={-1}
      spacing={CONTROLS.gap.section}
      sx={{ outline: "none", ...(two && { height: "100%" }) }}
    >
      <Toolbar>
        <Button
          endIcon={<ArrowDropDownRounded />}
          onClick={(e) => setPickAt(e.currentTarget)}
          disabled={playing}
          {...(current ? rowMenuProps(t("routine.menuTitle"), setRoutineMenu) : {})}
        >
          {current?.name ?? t("routine.none")}
        </Button>
        <PickMenu
          anchorEl={pickAt}
          open={pickAt != null}
          onClose={() => setPickAt(null)}
          rowCount={routines?.list.length ?? 0}
          empty={{ title: t("routine.none") }}
          footer={
            <Button
              startIcon={<AddRounded />}
              onClick={() => {
                setPickAt(null);
                addRoutine();
              }}
            >
              {t("routine.new")}
            </Button>
          }
        >
          {(routines?.list ?? []).map((r) => (
            <PickMenuRow
              key={r.id}
              title={r.name}
              detail={t("routine.legsCount", { count: r.steps.length })}
              selected={r.id === current?.id}
              onClick={() => {
                setPickAt(null);
                if (routines) save({ ...routines, currentId: r.id });
              }}
              // A right-click picks the routine first, so its menu is about
              // the one the page then shows.
              menu={{
                title: t("routine.menuTitle"),
                open: (at) => {
                  if (routines && r.id !== current?.id) save({ ...routines, currentId: r.id });
                  setRoutineMenu(at);
                },
              }}
            />
          ))}
        </PickMenu>
        {/* The ⋯ ends the toolbar, after Play (`docs/ui-rules.md`). */}

        <RowMenu
          at={routineMenu}
          onClose={() => setRoutineMenu(null)}
          heading={t("routine.menuTitle")}
          name={current?.name}
          act={[
            <MenuRow
              key="startAt"
              icon={<MenuIcon of="startAt" />}
              label={t("routine.startAtMenu")}
              detail={t("routine.startAtDetail")}
              disabled={playing || !current?.steps.length || !accountId}
              onClick={() => {
                setRoutineMenu(null);
                setStartAtOpen(true);
              }}
            />,
            ...(later
              ? [
                  <MenuRow
                    key="dontStart"
                    icon={<MenuIcon of="dontStartAt" />}
                    // It names its routine: the one set may not be the one shown.
                    label={nameMarks(
                      t("routine.dontStartAt", {
                        name: markName(laterName ?? ""),
                        time: whenClockExact(later.atMs),
                      }),
                    )}
                    onClick={() => {
                      setRoutineMenu(null);
                      ctl.startLater(null);
                    }}
                  />,
                ]
              : []),
          ]}
          change={[
            <MenuRow
              key="rename"
              icon={<MenuIcon of="rename" />}
              label={t("teams.renameMenu")}
              disabled={playing}
              trailing={<MenuHint>{t("teams.renameKey")}</MenuHint>}
              onClick={() => {
                setRoutineMenu(null);
                setPickAt(null);
                setRenaming(true);
              }}
            />,
          ]}
          del={{
            label: t("routine.delete"),
            disabled: playing,
            run: () => {
              setPickAt(null);
              void deleteRoutine();
            },
          }}
        />
        {legMenuEl}
        {startAtOpen && current && accountId && (
          <StartAtDialog
            name={current.name}
            initialMs={later?.routineId === current.id ? later.atMs : null}
            onPick={(atMs) => ctl.startLater({ routineId: current.id, accountId, atMs })}
            onClose={() => setStartAtOpen(false)}
          />
        )}
        {/* THE RUN LINE AND THE PRESSES HOLD THEIR PLACE:
            the presses have one width idle and playing, so Play
            turning into Pause · Finish · Stop moves nothing; the run line
            takes all the room left of them (at least `statusW`), so it
            grows without moving anything and is cut only when the toolbar
            itself is full (German was cut beside
            an empty gap). */}
        <Stack
          direction="row"
          // The run line ends at Play, by design.
          data-end-aligned=""
          sx={{
            flex: 1,
            // The run line gives way, never Play's place on the
            // row — a narrow window keeps Play beside the routine's name.
            minWidth: 0,
            justifyContent: "flex-end",
            alignItems: "baseline",
            gap: CONTROLS.gap.toolbar,
          }}
        >
          <TruncatedText variant="hint" sx={TRUNCATES} text={runLine || " "} />
          <Typography variant="mono" sx={{ flexShrink: 0 }}>
            {!playing && laterLine && later ? (
              <WaitClock atMs={later.atMs} />
            ) : (
              ownRun && <RunClock run={ownRun} />
            )}
          </Typography>
        </Stack>
        <Stack
          direction="row"
          sx={{ width: CONTROLS.routineCols.pressW, justifyContent: "flex-end", flexShrink: 0 }}
        >
          {playing ? (
            // The Battle page's own presses: one Pause,
            // Finish and Stop everywhere, priced at the battle under way.
            <Box sx={{ ...runGroupSx(), flex: 1 }}>
              <RunningPresses
                price={
                  battleRun && !battleRun.done
                    ? priceNow(battleRun.cost, null, Object.keys(app.resources ?? {}))
                    : null
                }
                pause={{
                  on: runPaused(run.clock),
                  onToggle: () => ctl.pause(!runPaused(run.clock)),
                }}
                onFinish={ctl.finish}
                onStop={ctl.stop}
                locked={run.callingOff ? t("routine.callingOff") : undefined}
              />
            </Box>
          ) : (
            <PlayPress
              online={online}
              disabled={!current?.steps.length || !data}
              onClick={startRoutine}
              onMenu={setRoutineMenu}
            />
          )}
        </Stack>
        {current && <MoreButton onOpen={setRoutineMenu} />}
      </Toolbar>
      {/* THREE COLUMNS, ONE LAYOUT FOR EVERY STATE:
          how the routine runs and its steps; this run and the step's
          detail; the day's log. Chosen by the page's own width, never
          by the run: every card stands idle, playing and after the run, so
          a Play changes what they say and moves none of them. */}
      <Box sx={two ? { flex: 1, minHeight: 0 } : undefined}>
        <Box sx={routineGrid(two)}>
          <Stack
            spacing={CONTROLS.gap.section}
            sx={{ gridArea: "legs", minWidth: 0, ...(two && SCROLL_COLUMN) }}
          >
            <Profiler id="routine:legs" onRender={renderTimed}>
              {/* How the whole routine behaves, over its steps:
                what a step that cannot start does, the gems
                cap, the gear and the shut-down. */}
              {current && <RoutineSettings routine={current} log={log} onChange={saveRoutine} />}
              {current && (
                <Card
                  title={t("routine.legs")}
                  // Today's run, once ended — when and what it
                  // won. Laid out always.
                  badge={<TruncatedText variant="hint" sx={TRUNCATES} text={runTally || " "} />}
                >
                  <Stack spacing={CONTROLS.gap.wrap}>
                    {current.steps.length === 0 && (
                      <Typography variant="hint">{t("routine.empty")}</Typography>
                    )}
                    {/* Many legs grow the column, which scrolls on its own
                    beside the day's list (two columns) or with the page. */}
                    {current.steps.length > 0 && (
                      <>
                        <DndContext
                          sensors={lockedSensors(legSensors, playing)}
                          collisionDetection={SORTABLE_COLLISION}
                          autoScroll={BOARD_AUTOSCROLL}
                          onDragEnd={onLegDragEnd}
                        >
                          <DropBin label={t("common.dropDelete")} takes={() => true} />
                          {/* The step slides only within the list; its ghost
                            travels to the bar. */}
                          <DragGhost
                            label={(id) => {
                              const step = current.steps.find((s) => s.id === id);
                              return step ? legTitle(step) : "";
                            }}
                          />
                          <SortableContext
                            items={current.steps.map((s) => s.id)}
                            strategy={verticalListSortingStrategy}
                          >
                            <Stack spacing={CONTROLS.gap.wrap}>
                              {current.steps.map((step, i) => (
                                // Picked up anywhere on the step: the card
                                // inside never learns it is sortable.
                                <SortableBox key={step.id} id={step.id}>
                                  {legRow(step, i)}
                                </SortableBox>
                              ))}
                            </Stack>
                          </SortableContext>
                        </DndContext>
                      </>
                    )}
                    {/* ONE button for every kind of step:
                      nine buttons wrapped to two or three rows, a different
                      number at every width. */}
                    <Toolbar>
                      <Button
                        startIcon={<AddRounded />}
                        endIcon={<ArrowDropDownRounded />}
                        disabled={playing}
                        onClick={(e) => setAddAt(e.currentTarget)}
                      >
                        {t("routine.addStep")}
                      </Button>
                    </Toolbar>
                    <VerbMenu anchorEl={addAt} onClose={() => setAddAt(null)}>
                      {addStepRows(t, {
                        teams: placedTeams.length > 0,
                        onTeam: () => {
                          setTeamAt(addAt);
                          setAddAt(null);
                        },
                        onStep: (step) => {
                          setAddAt(null);
                          setEditing(step);
                        },
                      })}
                    </VerbMenu>
                    {teamAt && data && (
                      <TeamPickMenu
                        anchorEl={teamAt}
                        onClose={() => setTeamAt(null)}
                        teams={data.teams}
                        ids={placedTeams.map((p) => p.id)}
                        champOf={(id) => champRowOf(id, champById, heroOf)}
                        onPick={(id) => {
                          const team = data.teams.teams[id];
                          if (!team) return;
                          setSteps([
                            ...current.steps,
                            newTeamStep(id, { ...defaultPick(team.battle), superRaid: false }),
                          ]);
                        }}
                      />
                    )}
                  </Stack>
                </Card>
              )}
            </Profiler>
          </Stack>

          {/* No middle column — the run heads Today's list, the
              summary stands on Steps, the chances are Arena stats'. */}

          {/* The day's log: the side, on screen in every state. */}
          <Stack
            spacing={CONTROLS.gap.section}
            sx={{ gridArea: "side", minWidth: 0, ...(two && { minHeight: 0 }) }}
          >
            <Profiler id="routine:side" onRender={renderTimed}>
              {current && (
                <RoutineLog
                  live={
                    ownRun && !ownRun.done ? (
                      <RunNowLine
                        run={ownRun}
                        routine={current}
                        skipLines={(a) => {
                          const counts = new Map<Skip, number>();
                          for (const r of a.plan?.rows ?? [])
                            if (r.skip) counts.set(r.skip, (counts.get(r.skip) ?? 0) + 1);
                          return [...counts].map(([k, n]) =>
                            t("routine.waitingSkip", { what: t(SKIP_KEY[k]), count: n }),
                          );
                        }}
                      />
                    ) : undefined
                  }
                  routine={current}
                  sel={sel}
                  onShowAll={() => setSelId(null)}
                  legTitle={legTitle}
                  legShort={legShort}
                  legLog={legLog}
                  open={ownRun && !ownRun.done ? ownRun.open : NONE_OPEN}
                  champById={champById}
                  log={log}
                  heroOf={heroOf}
                  dayStartMs={dayStartMs}
                  onSave={saveLog}
                  back={logBack}
                  onBack={setLogBack}
                  // The log names a team only by its step's letters: the
                  // card names it — where the step equips its gear.
                  savedOfTeam={(id) => savedOfTeam(data?.teams.teams[id], true)}
                  savedOfStep={(step) =>
                    step.k === "team" && step.gear
                      ? savedOfTeam(data?.teams.teams[step.teamId], true)
                      : undefined
                  }
                />
              )}
            </Profiler>
          </Stack>
        </Box>
      </Box>
      {renaming && current && (
        <NameDialog
          label={t("routine.renameTitle")}
          kind="routine"
          initial={current.name}
          taken={(routines?.list ?? []).filter((r) => r.id !== current.id).map((r) => r.name)}
          action={t("common.save")}
          onClose={() => setRenaming(false)}
          onSubmit={(name) => {
            setRenaming(false);
            saveRoutine({ ...current, name });
          }}
        />
      )}
      {editing?.k === "arena" && (
        <ArenaLegDialog
          open
          step={editing}
          saved={legTeams}
          data={data}
          heroOf={heroOf}
          log={log}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "clanBoss" && (
        <ClanBossLegDialog
          open
          step={editing}
          teams={cbTeams()}
          day={
            keyState?.clanBoss
              ? clanBossDayOf(
                  keyState.clanBoss,
                  keysReadMs,
                  clanBossTiers(clanBossArea(LEG_BOSS) ?? ""),
                ).day
              : null
          }
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "factionWars" && (
        <FactionWarsLegDialog
          open
          step={editing}
          regions={fwRegions()}
          teamsOf={cryptTeams}
          stages={ladderStages}
          day={keyState ? factionDayOf(keyState.factionWars, fwRegions()) : null}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "doomTower" && (
        <DoomTowerLegDialog
          open
          step={editing}
          teams={towerTeams()}
          floors={keyState?.doomTower ? towerFloors(keyState.doomTower) : null}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "cursedCity" && (
        <CursedCityLegDialog
          open
          step={editing}
          won={keyState?.cursedCity ? cityWon(keyState.cursedCity.passed) : null}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "grimForest" && (
        <GrimForestLegDialog
          open
          step={editing}
          forest={keyState?.grimForest ?? null}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "ironTwins" && (
        <IronTwinsLegDialog
          open
          step={editing}
          regions={twinsRegions()}
          teamsOf={twinsTeams}
          state={keyState?.ironTwins ?? null}
          stages={twinsStages}
          routineGems={current?.gemsPerDay ?? Infinity}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "liveArena" && (
        <LiveArenaLegDialog
          open
          step={editing}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={saveLeg}
        />
      )}
      {editing?.k === "team" && (
        <TeamLegDialog
          open
          step={editing}
          data={data}
          heroOf={heroOf}
          onClose={() => setEditing(null)}
          onSave={(step) => {
            setEditing(null);
            if (current) setSteps(current.steps.map((s) => (s.id === step.id ? step : s)));
          }}
        />
      )}
    </Stack>
  );
}

/** `ms` on the clock as `hh:mm:ss`, what a time field holds. */
const clockValue = (ms: number) => {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
};

/** Asks when the routine starts this one time: at the next such time of day,
 *  today or tomorrow, or after a wait. Both are laid out, the one not chosen
 *  dimmed, so a switch between them moves nothing. */
function StartAtDialog(props: {
  name: string;
  /** The time already set, else an hour from now. */
  initialMs: number | null;
  onPick: (atMs: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const nowMs = useTickingNowMs(true);
  const [by, setBy] = useState<"time" | "wait">("time");
  const [value, setValue] = useState(() =>
    clockValue(props.initialMs ?? Math.floor((nowMs + HOUR_MS) / MINUTE_MS) * MINUTE_MS),
  );
  const [wait, setWait] = useState({ h: 1, m: 0, s: 0 });
  const atFrom = (now: number) =>
    by === "time"
      ? nextClockMs(value, now)
      : afterWaitMs(wait.h * HOUR_MS + wait.m * MINUTE_MS + wait.s * 1000, now);
  const atMs = atFrom(nowMs);
  const pick = () => {
    // Read the clock at the press, not at the opening: a time that passed
    // while the dialog stood open is tomorrow's, never "now".
    const at = atFrom(Date.now());
    if (at == null) return;
    props.onPick(at);
    props.onClose();
  };
  const today = atMs != null && sameDay(atMs, nowMs);
  const says =
    atMs == null
      ? by === "wait"
        ? t("routine.startWaitRange")
        : " "
      : by === "time"
        ? t(today ? "routine.startAtToday" : "routine.startAtTomorrow")
        : t(today ? "routine.startWaitToday" : "routine.startWaitTomorrow", {
            time: whenClockExact(atMs),
          });
  return (
    <AppDialog
      open
      onClose={props.onClose}
      title={t("routine.startAtTitle", { name: markName(props.name) })}
      action={{ label: t("routine.startAtAction"), disabled: atMs == null, onClick: pick }}
    >
      <Stack
        spacing={CONTROLS.gap.toolbar}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) pick();
        }}
      >
        <ValueRow
          label={t("routine.startBy")}
          value={by}
          onChange={setBy}
          options={[
            { value: "time" as const, label: t("routine.startByTime") },
            { value: "wait" as const, label: t("routine.startByWait") },
          ]}
        />
        <FieldRow label={t("routine.startAtField")}>
          <TextField
            type="time"
            autoFocus
            disabled={by !== "time"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            slotProps={{ htmlInput: { step: 1, "aria-label": t("routine.startAtField") } }}
          />
        </FieldRow>
        {(
          [
            ["h", "routine.startWaitHours"],
            ["m", "routine.startWaitMinutes"],
            ["s", "routine.startWaitSeconds"],
          ] as const
        ).map(([k, label]) => (
          <FieldRow key={k} label={t(label)}>
            <NumberField
              value={wait[k]}
              min={0}
              disabled={by !== "wait"}
              onChange={(raw) => setWait((w) => ({ ...w, [k]: Math.max(0, intOr(raw, 0)) }))}
            />
          </FieldRow>
        ))}
        <Typography variant="hint">{says}</Typography>
      </Stack>
    </AppDialog>
  );
}

/** What starts the routine, and its caret: the routine's menu, where it is
 *  started once at a time. A right-click opens the
 *  same menu. */
export function PlayPress(props: {
  online: boolean;
  disabled: boolean;
  onClick: () => void;
  onMenu: (at: MenuAt) => void;
}) {
  const t = useT();
  const dead = !props.online || props.disabled;
  return (
    <Box sx={runGroupSx()} {...rowMenuProps(t("routine.menuTitle"), props.onMenu)}>
      <Explainer wrap tip={props.online ? undefined : t("routine.playDead")}>
        <span style={{ display: "flex" }}>
          <Button
            variant="primary"
            startIcon={<PlayArrowRounded />}
            disabled={dead}
            onClick={props.onClick}
            sx={runPressSx(false)}
          >
            {t("routine.play")}
          </Button>
        </span>
      </Explainer>
      <IconLabel label={t("routine.playMenu")}>
        <Button
          variant="primary"
          aria-label={t("routine.playMenu")}
          aria-haspopup="menu"
          onClick={(e) => props.onMenu(menuUnder(e.currentTarget))}
          sx={runCaretSx(dead)}
        >
          <ArrowDropDownRounded fontSize="small" />
        </Button>
      </IconLabel>
    </Box>
  );
}

/** The kinds of step "Add step" offers beside a team: its menu verb, its
 *  name and a fresh one. */
const STEP_KINDS = [
  ["classicArena", "routine.addClassic", () => newArenaRoutineStep("classic")],
  ["tagTeamArena", "routine.addTagTeam", () => newArenaRoutineStep("tagTeam")],
  ["clanBoss", "keyLeg.clanBoss", newClanBossStep],
  ["factionWars", "keyLeg.factionWars", newFactionWarsStep],
  ["doomTower", "keyLeg.doomTower", newDoomTowerStep],
  ["cursedCity", "keyLeg.cursedCity", newCursedCityStep],
  ["grimForest", "keyLeg.grimForest", newGrimForestStep],
  ["ironTwins", "keyLeg.ironTwins", newIronTwinsStep],
  ["liveArena", "keyLeg.liveArena", newLiveArenaStep],
] as const;

/** The "Add step" menu's rows: a team, then every other kind of step. */
export function addStepRows(
  t: TranslateFn,
  on: {
    /** A team has a place: without one there is no team to play. */
    teams: boolean;
    onTeam: () => void;
    onStep: (step: Exclude<RoutineStep, { k: "team" }>) => void;
  },
): ReactNode[] {
  return [
    <MenuRow
      key="team"
      icon={<MenuIcon of="playTeam" />}
      label={t("routine.addTeam")}
      disabled={!on.teams}
      detail={on.teams ? undefined : t("routine.noTeams")}
      trailing={<SubmenuMark />}
      onClick={on.onTeam}
    />,
    ...STEP_KINDS.map(([verb, label, make]) => (
      <MenuRow
        key={label}
        icon={<MenuIcon of={verb} />}
        label={t(label)}
        onClick={() => on.onStep(make())}
      />
    )),
  ];
}

function partText(
  t: TranslateFn,
  p: ChancePart,
  team: string,
  heroOf: HeroOf,
): [ReactNode, string] {
  // A name is words: a champion the corpus does not know is a catalog
  // phrase, never her id. The short name, as the arena tables name her.
  const name = (typeId: number) => champName(heroOf, typeId) ?? t("arena.champGone");
  const pts = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x))}`;
  switch (p.k) {
    case "usual":
      return [
        nameMarks(t("routine.whyUsual", { team: markName(team) })),
        t("optimizer.percent", { n: Math.round(p.p * 100) }),
      ];
    case "champ":
      return [
        // Not met by this team yet: what all the teams learned is the word.
        p.n === 0
          ? nameMarks(
              t("routine.whyChampAll", {
                champ: markName(name(p.typeId)),
                count: p.nAll,
              }),
            )
          : nameMarks(
              t("routine.whyChamp", {
                champ: markName(name(p.typeId)),
                count: p.n,
              }),
            ),
        pts(p.points),
      ];
    case "team":
      return [t("routine.whyTeam", { count: p.n }), pts(p.points)];
    case "matchup":
      return [
        nameMarks(t("routine.whyMatchup", { team: markName(team), count: p.n })),
        pts(p.points),
      ];
    case "pair":
      return [
        t("routine.whyPair", {
          a: name(p.a),
          b: name(p.b),
          count: p.n,
        }),
        pts(p.points),
      ];
    case "gear": {
      // The stat names in their colours, each a slot of the one sentence.
      const stat = (axis: number) => <StatName axis={axis} />;
      const line =
        p.term === "spd"
          ? tNodes(t, "routine.whySpd", { diff: pts(p.diff) }, { stat: stat(SPD_AXIS) })
          : p.term === "accRes"
            ? tNodes(
                t,
                "routine.whyAccRes",
                { diff: pts(p.diff) },
                { ours: stat(ACC_AXIS), theirs: stat(RES_AXIS) },
              )
            : tNodes(
                t,
                "routine.whyResAcc",
                { diff: pts(p.diff) },
                { ours: stat(RES_AXIS), theirs: stat(ACC_AXIS) },
              );
      return [line, pts(p.points)];
    }
    case "power":
      return [t("routine.whyPower", { ratio: fixed(p.ratio, 2) }), pts(p.points)];
    case "builds":
      return [t(p.ours ? "routine.whyBuildsOurs" : "routine.whyBuildsTheirs"), pts(p.points)];
  }
}

/** The page's columns by the window's size class ALONE — never by the
 *  run's state, never by the window's height. Two from the expanded class
 *  (`useWindowShape().expanded`), sharing the width by ratio: how it runs
 *  and its steps, then the day's list headed by the run; each fills the
 *  height and scrolls on its own, the page never does. One under the other
 *  below that, in the same order, idle or playing, and the page scrolls. */
function routineGrid(two: boolean) {
  return two
    ? ({
        display: "grid",
        gap: CONTROLS.gap.section,
        height: "100%",
        gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.3fr)",
        gridTemplateRows: "minmax(0, 1fr)",
        gridTemplateAreas: `"legs side"`,
      } as const)
    : ({
        display: "grid",
        gap: CONTROLS.gap.section,
        alignItems: "start",
        gridTemplateColumns: "minmax(0, 1fr)",
        gridTemplateAreas: `"legs" "side"`,
      } as const);
}

/** An enemy's teams in the enemy list: side by side, a whole team's width
 *  each, while every face still shows; one team per line below that, by
 *  the width of the box around it (a container) and nothing else. */
function enemyTeamsGrid(teams: readonly (readonly unknown[])[]) {
  const n = Math.max(1, ...teams.map((x) => x.length));
  const size = CONTROLS.avatar.pickRowEnemy;
  const gap = CONTROLS.gap.toolbar;
  const col = `minmax(0, ${CONTROLS.faceStripW(n, size)}px)`;
  const inLine = CONTROLS.teamsInLineMinW(teams.length, n, gap, size);
  return {
    display: "grid",
    gridTemplateColumns: `repeat(${Math.max(1, teams.length)}, ${col})`,
    columnGap: gap,
    rowGap: CONTROLS.gap.wrap,
    ...(teams.length > 1 && {
      [`@container (width < ${inLine}px)`]: { gridTemplateColumns: col },
    }),
  } as const;
}

/** What the enemy list shows (Arena stats' Chances): the playing arena
 *  step's list, or the last one read. */
export type DetailView = {
  board: ArenaBoard | null;
  plan: BoardPlan | null;
  next: ArenaPick | null;
  saved: readonly SavedTeam[];
  kind: ArenaKind;
  /** A step's list with every routine's teams beside its own
   *  (`withEveryTeam`): it still says what the step does. */
  ofStep?: boolean;
};

/** A past battle as the pick it was: its enemy, its teams, the chance it
 *  had and the reasons it kept (none: `[]`). */
export const keptPick = (b: ArenaBattle, p: number, each: Chance[]): ArenaPick => ({
  enemy: enemyOfBattle(b),
  teamIds: b.teams.map((x) => x.id),
  p,
  each,
  lift: 0,
  remembered: 0,
});

/** A battle's enemy as the list showed them. */
export const enemyOfBattle = (b: ArenaBattle): ArenaEnemy => ({
  row: 0,
  userId: b.enemyId,
  name: b.enemyName,
  teamPower: b.enemyPower,
  accountPower: b.enemyAccountPower,
  status: b.won ? "won" : "lost",
  playable: true,
  teams: b.enemyTeams,
});

/** A pick's team as one key: its saved team ids in battle order. */
export const pickTeamKey = (p: ArenaPick) => p.teamIds.join(",");

/** The "why" card's rows: what a step is, its bar, its number. */
const WHY_GRID = {
  display: "grid",
  // In a narrow column the bar gives way
  // before the number does.
  gridTemplateColumns: `minmax(0, max-content) minmax(0, ${CONTROLS.arena.barW}px) ${CONTROLS.arena.numW}px`,
  columnGap: CONTROLS.gap.toolbar,
  rowGap: CONTROLS.gap.wrap,
  alignItems: "center",
  // The bars stand right after the words, never flung to the
  // card's far edge; a narrow window puts bar and number under the words
  // (`WHY_LABEL`).
  justifyContent: "start",
  [`@media ${NARROW_QUERY}`]: {
    // The empty last track lets the words span the card's width.
    gridTemplateColumns: `minmax(0, ${CONTROLS.arena.barW}px) ${CONTROLS.arena.numW}px minmax(0, 1fr)`,
  },
} as const;
/** A "why" row's words: their own line in a narrow window (`WHY_GRID`). */
const WHY_LABEL = { minWidth: 0, [`@media ${NARROW_QUERY}`]: { gridColumn: "1 / -1" } };

/** The enemy list as the playing arena leg sees it: one card per enemy, each
 *  of their teams in full, its chance and the leg's verdict. */
export function EnemiesNow(props: {
  view: DetailView;
  log: ArenaLog;
  heroOf: HeroOf;
  onSave: (log: ArenaLog) => void;
  /** Arena stats' Chances: a click on an enemy shows why they would play
   *  (`picked`, lit), in place of the list's next pick. */
  onPickEnemy?: (userId: number) => void;
  picked?: number | null;
  /** The team picked on the lit enemy (`pickTeamKey`); null,
   *  their best. A click on a team picks it (`onPickTeam`). */
  pickedTeam?: string | null;
  onPickTeam?: (userId: number, team: string) => void;
}) {
  const t = useT();
  const { board, plan, next, saved, kind } = props.view;
  const { data } = useAccount();
  const champById = useMemo(() => champIndex(data?.champions ?? []), [data?.champions]);
  // A saved team may still name a champion who is gone: she has no face.
  const teamOf = (p: ArenaPick) =>
    p.teamIds
      .flatMap((id) => saved.find((s) => s.id === id)?.heroIds ?? [])
      .flatMap((h) => champById.get(h) ?? []);
  const enemyMenu = useEnemyMenu(props.log, props.onSave);
  const est = useAuraEstimate(props.log.battles);
  const nowMs = useNowMs();
  const { config } = useApp();
  const [routines] = useRoutines(data?.accountId ?? null);
  const avoidRules = avoidRulesOf(legFor(routines, kind), kind);
  // On the Avoided enemies list and still avoided there, by the rules that
  // tab reads: whether or not the plan's own leg skips them.
  const avoided = (e: ArenaEnemy) =>
    avoids(props.log, kind, e, avoidRules, nowMs, learnFromConfig(config, nowMs).regearPct!);
  const nameOf = (p: ArenaPick | null) =>
    p?.teamIds.map((id) => saved.find((s) => s.id === id)?.name ?? "").join(" · ") ?? "";
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      {board && (
        <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar }}>
          <Typography variant="hint">
            {board.freeRefresh
              ? t("routine.freeListReady")
              : t("routine.freeListIn", { when: board.freeRefreshIn })}
          </Typography>
          {board.tokens != null && (
            <Typography variant="hint">
              {t("routine.tokensLeft", { count: Math.floor(board.tokens) })}
            </Typography>
          )}
        </Stack>
      )}
      <Stack spacing={CONTROLS.gap.wrap}>
        {enemyMenu.menu}
        {(plan?.rows ?? []).map((r) => {
          const isNext = next?.enemy.userId === r.enemy.userId;
          // The row whose Why shows: the one clicked, else the next pick.
          const lit = props.picked != null ? props.picked === r.enemy.userId : isNext;
          const verdict = r.skip
            ? t(SKIP_KEY[r.skip])
            : t(isNext ? "routine.nextPick" : "routine.laterPick", {
                team: markName(nameOf(isNext ? next : r.pick)),
              });
          return (
            <Stack
              key={r.enemy.userId}
              {...enemyMenu.bind({ kind, ...r.enemy })}
              onClick={
                props.onPickEnemy && r.pick ? () => props.onPickEnemy!(r.enemy.userId) : undefined
              }
              spacing={CONTROLS.gap.wrap}
              sx={{
                cursor: props.onPickEnemy && r.pick ? "pointer" : undefined,
                minWidth: 0,
                p: CONTROLS.pad.box,
                border: CONTROLS.hairline,
                borderColor: lit ? "primary.main" : "divider",
                borderRadius: CONTROLS.microRadius,
                opacity: r.skip ? CONTROLS.dimmedOpacity : 1,
              }}
            >
              <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                {/* The clan and the account power only where they fit beside
                    the name. */}
                <Box sx={{ ...ONE_LINE_DROPS, flex: 1 }}>
                  <TruncatedText
                    variant={lit ? "info" : "body"}
                    sx={TRUNCATES}
                    text={r.enemy.name}
                  />
                  <ClanTag tag={r.enemy.clan} name={r.enemy.clanName} />
                  {r.enemy.accountPower > 0 && (
                    <PowerValue value={r.enemy.accountPower} of="account" />
                  )}
                </Box>
                {(r.skip === "avoided" || avoided(r.enemy)) && (
                  <StatusMark
                    icon={<DoNotDisturbOnOutlined />}
                    label={t("arena.statusAvoided")}
                    color="warning"
                  />
                )}
                {/* The team's power opens the row's end group, by design. */}
                <Typography variant="hint" data-end-aligned="">
                  {grouped(r.enemy.teamPower)}
                </Typography>
                {r.pick && <Bar pct={r.pick.p * 100} />}
                {r.pick && (
                  <Typography variant="mono">
                    {t("optimizer.percent", { n: Math.round(r.pick.p * 100) })}
                  </Typography>
                )}
                <MoreButton onOpen={enemyMenu.open({ kind, ...r.enemy })} />
              </Stack>
              {/* Every team in full, ON ONE LINE: a
                  Tag Team defence is three of four, side by side in columns
                  of a whole team's width each; where the card is a little
                  short, the faces overlap rather than a team wrapping. Only
                  where one line would hide a face behind a "+N" do the teams
                  stack, one per line — by the card's
                  width alone, never wider than it. */}
              <Box sx={{ containerType: "inline-size", minWidth: 0 }}>
                <Box data-testid="enemy-teams" sx={enemyTeamsGrid(r.enemy.teams)}>
                  {r.enemy.teams.map((team, i) => (
                    <FitFaceStrip
                      key={i}
                      champs={artFaces(team, (typeId) => props.heroOf(typeId)?.name)}
                      size={CONTROLS.avatar.pickRowEnemy}
                      // As the scout knows them, else her kind's average in
                      // this arena.
                      sourceOf={(c, k) => ({
                        k: "fought",
                        build: providers.arenaScout.lastMet(
                          props.log.battles,
                          kind,
                          r.enemy.userId,
                          r.enemy.teams,
                          est,
                        )[i]?.[k],
                        else: noNumbers(c.typeId, "theirs", { arena: arenaOf(kind) }),
                      })}
                    />
                  ))}
                </Box>
              </Box>
              {/* Each routine's team, best chance first, as its faces; a
                  click picks it for "Why this battle". */}
              {(r.all ?? []).map((x, i) => {
                const key = pickTeamKey(x.pick);
                const on =
                  lit &&
                  (props.pickedTeam != null
                    ? props.pickedTeam === key
                    : i === 0 && props.picked != null);
                const champs = teamOf(x.pick);
                return (
                  <Stack
                    key={key}
                    role="button"
                    aria-pressed={on}
                    data-team={key}
                    direction="row"
                    tabIndex={props.onPickTeam ? 0 : undefined}
                    onClick={
                      props.onPickTeam
                        ? (e) => {
                            e.stopPropagation();
                            props.onPickTeam!(r.enemy.userId, key);
                          }
                        : undefined
                    }
                    onKeyDown={(e) => {
                      if (!props.onPickTeam || (e.key !== "Enter" && e.key !== " ")) return;
                      e.preventDefault();
                      e.stopPropagation();
                      props.onPickTeam(r.enemy.userId, key);
                    }}
                    sx={{
                      alignItems: "center",
                      gap: CONTROLS.gap.toolbar,
                      minWidth: 0,
                      px: CONTROLS.pad.tight,
                      borderRadius: CONTROLS.microRadius,
                      border: CONTROLS.hairline,
                      borderColor: on ? "primary.main" : "transparent",
                      cursor: props.onPickTeam ? "pointer" : undefined,
                    }}
                  >
                    <Box sx={{ flex: "0 1 auto", minWidth: 0 }}>
                      <FitFaceStrip
                        champs={artFaces(
                          champs.map((c) => c.typeId),
                          (typeId) => props.heroOf(typeId)?.name,
                          (k) => champs[k]?.id,
                        )}
                        size={CONTROLS.avatar.pickRowEnemy}
                        sourceOf={(_c, k) => ({ k: "copy", heroId: champs[k]!.id })}
                      />
                    </Box>
                    <TruncatedText
                      variant="hint"
                      sx={{ ...TRUNCATES, flex: "1 1 0" }}
                      text={t(x.from == null ? "arena.teamChance" : "arena.teamChanceFrom", {
                        team: markName(nameOf(x.pick)),
                        routine: x.from ?? "",
                        pct: Math.round(x.pick.p * 100),
                      })}
                    />
                  </Stack>
                );
              })}
              {/* What the step does with this enemy; with every team listed,
                  only what the teams do not say. */}
              {(!r.all?.length || (props.view.ofStep && (isNext || r.skip))) && (
                <TruncatedText variant="hint" sx={TRUNCATES} text={verdict} />
              )}
            </Stack>
          );
        })}
      </Stack>
    </Stack>
  );
}

/** Why the leg picked this battle: per team, where its chance starts and
 *  what each step adds or takes, as bars. */
export function WhyCard(props: {
  next: ArenaPick;
  saved: readonly SavedTeam[];
  heroOf: HeroOf;
  /** A past battle: the chance it had when it played (null: none kept).
   *  The parts above are worked out again with what the app knows now. */
  then?: number | null;
  /** A past battle: its teams' names as it kept them, for a team that is
   *  no longer saved (a live team, a deleted one). */
  kept?: readonly string[];
}) {
  const t = useT();
  const { next, saved } = props;
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(auto-fit, minmax(min(${CONTROLS.routineCols.whyMin}px, 100%), 1fr))`,
          gap: CONTROLS.gap.section,
        }}
      >
        {next.each.map((c, i) => {
          const team =
            saved.find((s) => s.id === next.teamIds[i])?.name ||
            props.kept?.[i] ||
            t("history.teamGone");
          return (
            <Stack key={i} spacing={CONTROLS.gap.wrap}>
              <Box sx={WHY_GRID}>
                {c.parts.map((p, j) => {
                  const [label, value] = partText(t, p, team, props.heroOf);
                  return (
                    <Box key={j} sx={{ display: "contents" }}>
                      <Typography variant="body" sx={WHY_LABEL}>
                        {label}
                      </Typography>
                      {p.k === "usual" ? <Bar pct={p.p * 100} /> : <ShiftBar points={p.points} />}
                      <Typography variant="mono" sx={{ textAlign: "right" }}>
                        {value}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
              {/* No battles of this team (a live team, one no longer saved):
                  the champions' lines still carry the chance, and "±50, 0
                  battles" would call it a guess. */}
              {c.n > 0 && (
                <Typography variant="hint">
                  {t("routine.whySure", { pm: c.plusMinus, count: c.n })}
                </Typography>
              )}
            </Stack>
          );
        })}
      </Box>
      <Box
        sx={{
          ...WHY_GRID,
          borderTop: CONTROLS.hairline,
          borderColor: "divider",
          pt: CONTROLS.gap.wrap,
        }}
      >
        <Typography variant="label" sx={WHY_LABEL}>
          {nameMarks(t("routine.whyTotal", { enemy: markName(next.enemy.name) }))}
        </Typography>
        <Bar pct={next.p * 100} />
        <Typography variant="reading" sx={{ textAlign: "right" }}>
          {t("optimizer.percent", { n: Math.round(next.p * 100) })}
        </Typography>
      </Box>
      {props.then !== undefined && (
        <Typography variant="hint">
          {props.then == null
            ? t("routine.whyAgainNone")
            : t("routine.whyAgain", { pct: Math.round(props.then * 100) })}
        </Typography>
      )}
      {props.then === undefined && Math.round(next.lift * 100) > 0 && (
        <Typography variant="hint">{t("routine.whyTry")}</Typography>
      )}
      {next.remembered > 0 && <Typography variant="hint">{t("routine.whyBeaten")}</Typography>}
    </Stack>
  );
}

/** A run's time so far, ticking each second while it plays — its own clock,
 *  so the second's tick re-renders this label and not the whole page
 *  (the page re-rendered every second, ~200 ms
 *  each, and the app froze a third of the time). */
function RunClock(props: { run: { startedMs: number; endedMs: number | null; done: boolean } }) {
  const t = useT();
  const nowMs = useTickingNowMs(!props.run.done);
  return <>{clockLabel(t, (props.run.endedMs ?? nowMs) - props.run.startedMs)}</>;
}

/** How long until the start set for later, counted down. */
function WaitClock(props: { atMs: number }) {
  const t = useT();
  const nowMs = useTickingNowMs(true);
  // Rounded up: it reads the whole wait at its start and 0 only at its end.
  const left = Math.ceil((props.atMs - nowMs) / 1000) * 1000;
  return <>{t("routine.startsLeft", { span: clockLabel(t, left) })}</>;
}

/** No battle playing: one empty record, so the log's props stay still. */
const NONE_OPEN: Readonly<Record<string, OpenLine>> = {};

/** THE ROUTINE'S DAY, ONE LIST ("the same info as
 *  today, just all at once, sorted by time"): every step's battles and
 *  every line it said, newest first. A battle is the Arena page's row (it
 *  opens the same way); a line is ONE dense row — step, faces, words, how
 *  it ended, time — so a busy step's notes do not take a battle's room
 *  ("we should not waste screen estate"). Picking a
 *  step narrows it to that step; picking it again shows every step. */
export function RoutineLog(props: {
  /** The run's line, in the card's head (`RunNowLine`). */
  live?: ReactNode;
  routine: Routine;
  sel: RoutineStep | null;
  onShowAll: () => void;
  legTitle: (step: RoutineStep) => string;
  /** The step in up to three letters, on each row's chip; its hover is the title. */
  legShort: (step: RoutineStep) => string;
  legLog: LegLog;
  /** The battles the run on screen plays now, per step (`RoutineRunState.
   *  open`): today's top lines until their own rows are written. */
  open?: Readonly<Record<string, OpenLine>>;
  champById: Map<number, UiChampion>;
  log: ArenaLog;
  heroOf: HeroOf;
  dayStartMs: number;
  onSave: (log: ArenaLog) => void;
  /** Days back from today the card shows (0 = today); the page holds it. */
  back: number;
  onBack: (back: number) => void;
  /** The saved gear of the team a step names, for its lines' faces (Known
   *  team rule); undefined where the step names none. */
  savedOfStep: (step: RoutineStep) => TeamSavedOf | undefined;
  /** An app team's saved gear by id, for a line that names it. */
  savedOfTeam: (teamId: string) => TeamSavedOf | undefined;
}) {
  const t = useT();
  const realNow = useNowMs();
  const { config } = useApp();
  // Lines past the kept days are gone from the card at once; the store
  // drops them at its next write (`withLegLine`).
  const keepFrom = realNow - legLogKeepMs(config?.recorder.routine_log_keep_days);
  // A step whose battles are arena-log rows (Live Arena) also keeps each as
  // a line, for the run's own record; listed here it doubled the row beside it,
  // so the card shows only its notes.
  const linesOf = (s: RoutineStep) =>
    (props.legLog.legs[s.id] ?? []).filter(
      (l) => l.atMs >= keepFrom && (kindOf(s) == null || l.won === undefined),
    );
  const all = props.routine.steps;
  const steps = props.sel ? [props.sel] : all;
  // THE DAY SHOWN ("how can I see yesterday's
  // results?"): today, or a day before, a game day at a time. Every row
  // reads as its clock: the title names the day, and a game day spans two
  // calendar days, so "yesterday" against its end was wrong before midnight.
  const back = props.back;
  const start = props.dayStartMs - back * DAY_MS;
  const end = start + DAY_MS;
  const nowMs = back === 0 ? realNow : end - 1;
  const inDay = (atMs: number) => atMs >= start && atMs < end;
  const day = whenGameDay(t, start, realNow);
  // An arena's battles are the arena's, not one step's: two steps of one
  // arena share them, under the first one's name.
  const kindOf = (s: RoutineStep) =>
    s.k === "arena" ? s.kind : s.k === "liveArena" ? ("live" as const) : null;
  const owner = new Map<string, RoutineStep>();
  for (const s of all) {
    const k = kindOf(s);
    if (k && !owner.has(k)) owner.set(k, s);
  }
  const kinds = new Set<LogKind | null>(steps.map(kindOf));
  // Every day this view has something on, newest first, with its counts —
  // the day list's rows. Today always stands.
  const [dayAt, setDayAt] = useState<HTMLElement | null>(null);
  const backOf = (atMs: number) => Math.max(0, Math.ceil((props.dayStartMs - atMs) / DAY_MS));
  const days = new Map<number, { battles: number; notes: number }>([[0, { battles: 0, notes: 0 }]]);
  const count = (k: number, f: "battles" | "notes") => {
    const d = days.get(k) ?? { battles: 0, notes: 0 };
    d[f] += 1;
    days.set(k, d);
  };
  for (const b of props.log.battles) if (kinds.has(b.kind)) count(backOf(b.atMs), "battles");
  for (const s of steps) for (const l of linesOf(s)) count(backOf(l.atMs), "notes");
  const dayList = [...days.entries()].sort((a, z) => a[0] - z[0]);
  // Day before steps back while THIS view (these steps) has an older day —
  // the same days the calendar lists.
  const older = dayList.some(([k]) => k > back);
  // Narrowed to one step, its name is the card's title: no badge per row.
  // Every row leads with its step in up to three letters, its name on hover — a
  // column of names took 150px from every row and gave the card a sideways
  // scroll; the letters replaced the step's number.
  const badge = (s: RoutineStep | undefined) =>
    s && !props.sel ? (
      <Box sx={{ width: CONTROLS.routineLog.stepW, flex: "0 0 auto" }}>
        <CountBadge label={props.legShort(s)} tip={props.legTitle(s)} />
      </Box>
    ) : undefined;
  // THE FILTER: by step and by what a row is, without
  // picking a step in Steps first. Counted over the day's rows.
  const dayBattles = props.log.battles.filter((b) => inDay(b.atMs) && kinds.has(b.kind));
  const battleRow = (b: ArenaBattle): LogFilterRow => ({
    stepId: owner.get(b.kind)?.id ?? "",
    outcome: b.won ? "won" : "lost",
  });
  const lineRow = (s: RoutineStep, l: LegLine): LogFilterRow => ({
    stepId: s.id,
    outcome: l.won === true ? "won" : l.won === false ? "lost" : "note",
  });
  const dayLines = steps.flatMap((s) =>
    linesOf(s)
      .filter((l) => inDay(l.atMs))
      .map((l) => ({ s, l })),
  );
  const { legTitle } = props;
  const filterCtx = useMemo(
    (): LogFilterCtx => ({
      t,
      steps: all.map((s) => ({ id: s.id, label: legTitle(s) })),
    }),
    [t, all, legTitle],
  );
  const filterRows = [...dayBattles.map(battleRow), ...dayLines.map(({ s, l }) => lineRow(s, l))];
  // Per routine: a step id picked in one routine names no step in another.
  const filter = useFilterSet(
    `routine:log:${props.routine.id}`,
    LOG_DIMS,
    LOG_SECTIONS,
    filterCtx,
    filterRows,
  );
  const battles = dayBattles.filter((b) => filter.predicate(battleRow(b)));
  // A sixth face overlaps in the row's lead (`battleRowGrid`).
  const facesOf = (s: RoutineStep, l: LegLine) =>
    l.heroIds.length > 0 && (
      <FitFaceStrip
        champs={champFaces(l.heroIds, props.champById, props.heroOf)}
        size={CONTROLS.avatar.pickRow}
        sourceOf={ownSourceOf(
          // The gear the line names (a stage's own team), else the step's.
          l.gearTeamId != null ? props.savedOfTeam(l.gearTeamId) : props.savedOfStep(s),
        )}
      />
    );
  const lineNode = (s: RoutineStep, l: LegLine, playing = false) => (
    <LogLine
      line={l}
      playing={playing}
      badge={badge(s)}
      whenMs={l.atMs}
      nowMs={nowMs}
      faces={facesOf(s, l)}
    />
  );
  // THE FOLDS: the same battle played again and again, with
  // the gear each one brought, is one row until it is opened
  // (`foldStreaks`). Folded at first; a fold opened stays open while its
  // streak grows, keyed by its oldest line.
  const [openFolds, setOpenFolds] = useState<ReadonlySet<string>>(() => new Set());
  const foldMenu = useControlMenus();
  const shownLines = dayLines
    .filter(({ s, l }) => filter.predicate(lineRow(s, l)))
    .map((x, i) => ({ ...x, key: `${x.s.id}-${i}` }));
  const parts = steps.flatMap((s) =>
    foldStreaks(
      s.id,
      shownLines.filter((x) => x.s === s),
      (x) => x.l,
    ),
  );
  const foldKeys = parts.flatMap((p) => (p.k === "fold" ? [p.key] : []));
  // `toggleFold` keeps what is FOLDED; here the set is what is open.
  const flipFold = (key: string, all: boolean) =>
    setOpenFolds((was) => toggleFold(was, key, foldKeys, all));
  const lines = parts.flatMap((p) => {
    if (p.k === "line") {
      const { s, l, key } = p.item;
      return [{ key, atMs: l.atMs, node: lineNode(s, l) }];
    }
    const s = p.items[0]!.s;
    const open = openFolds.has(p.key);
    // Sorted before its own lines: the same time, and put first.
    const head = {
      key: `fold-${p.key}`,
      atMs: p.lastMs,
      node: (
        <ButtonBase
          onClick={(e) => flipFold(p.key, e.ctrlKey || e.metaKey)}
          {...foldMenu.bind(
            p.head.text,
            foldRows(t, open, (all) => flipFold(p.key, all)),
          )}
          aria-expanded={open}
          data-testid="leg-log-fold"
          sx={{
            display: "block",
            width: "100%",
            textAlign: "left",
            borderRadius: CONTROLS.microRadius,
          }}
        >
          <LogLine
            line={p.head}
            fold={{
              open,
              summary: (
                <Tally
                  won={p.won}
                  lost={p.battles - p.won}
                  words={t("routine.logFold", { battles: p.battles, won: p.won })}
                />
              ),
            }}
            badge={badge(s)}
            whenMs={p.lastMs}
            nowMs={nowMs}
            faces={facesOf(s, p.head)}
          />
        </ButtonBase>
      ),
    };
    return open
      ? [head, ...p.items.map(({ s, l, key }) => ({ key, atMs: l.atMs, node: lineNode(s, l) }))]
      : [head];
  });
  /** The camera is taking the list's picture: every row drawn. */
  const [wholeForShot, setWholeForShot] = useState(false);
  // THE BATTLES STILL PLAYING, on top of today: a
  // step's battle until its own row is written. A row the filter would
  // show once it ends shows now; none is counted, and none goes into the
  // picture — it is not part of the day yet.
  const open =
    back !== 0 || wholeForShot
      ? []
      : steps.flatMap((s) => {
          const l = props.open?.[s.id];
          const shows = (outcome: LogFilterRow["outcome"]) =>
            filter.predicate({ stepId: s.id, outcome });
          return l && (shows("won") || shows("lost")) ? [{ s, l }] : [];
        });
  // An arena leg's battle is drawn as its row will be — enemy, teams,
  // chance — the others as their line.
  const playingBattles = open.flatMap(({ l }) => l.battle ?? []);
  const playingIds = new Set(playingBattles.map((b) => b.id));
  const playing = open
    .filter(({ l }) => !l.battle)
    .map(({ s, l }) => ({
      key: `playing-${s.id}`,
      atMs: Number.MAX_SAFE_INTEGER,
      node: lineNode(s, l, true),
    }));
  const listRef = useRef<HTMLDivElement>(null);
  /** Why the day has no rows — the camera's reason, and the card's hint
   *  while nothing plays either. */
  const noRows =
    battles.length || lines.length
      ? null
      : filterRows.length > 0
        ? t("routine.logNoMatch")
        : t(back === 0 ? "routine.logNone" : "routine.logNoneDay");
  const emptyText = open.length ? null : noRows;
  const title = props.sel
    ? t(back === 0 ? "routine.legToday" : "routine.legDay", {
        n: all.indexOf(props.sel) + 1,
        name: markName(props.legTitle(props.sel)),
        day,
      })
    : back === 0
      ? t("routine.logToday")
      : t("routine.logDay", { day });
  return (
    <Card
      title={title}
      badge={
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            // The run's line takes the head's free room, left of
            // the day buttons; with less than its floor, the whole group
            // takes the line under the title.
            // On a phone the run's line, short of its floor, takes a line
            // of its own over the day buttons.
            ...(props.live && {
              flex: `1 1 ${CONTROLS.routineLog.runLineMin}px`,
              minWidth: 0,
              justifyContent: "flex-end",
              flexWrap: "wrap",
              rowGap: CONTROLS.gap.wrap,
            }),
          }}
        >
          {props.live}
          {/* The day buttons stay together, whatever wraps. */}
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
            {props.sel && <Button onClick={props.onShowAll}>{t("routine.logAll")}</Button>}
            {/* Back is LEFT, as every newest-first list here steps; the
              calendar between them lists every day there is. */}
            <IconLabel label={t("routine.logDayBefore")}>
              <IconButton
                aria-label={t("routine.logDayBefore")}
                disabled={!older}
                onClick={() => props.onBack(back + 1)}
              >
                <ChevronLeftRounded fontSize="small" />
              </IconButton>
            </IconLabel>
            <IconLabel label={t("routine.logPickDay")}>
              <IconButton
                aria-label={t("routine.logPickDay")}
                onClick={(e) => setDayAt(e.currentTarget)}
              >
                <CalendarMonthRounded fontSize="small" />
              </IconButton>
            </IconLabel>
            <DayCalendar
              anchorEl={dayAt}
              onClose={() => setDayAt(null)}
              label={t("routine.logPickDay")}
              days={
                new Map(
                  dayList.map(([k, c]) => [
                    props.dayStartMs - k * DAY_MS,
                    t("routine.logDayCounts", c),
                  ]),
                )
              }
              value={start}
              onPick={(dayMs) => {
                setDayAt(null);
                props.onBack(Math.round((props.dayStartMs - dayMs) / DAY_MS));
              }}
            />
            <IconLabel label={t("routine.logDayAfter")}>
              <IconButton
                aria-label={t("routine.logDayAfter")}
                disabled={back === 0}
                onClick={() => props.onBack(Math.max(0, back - 1))}
              >
                <ChevronRightRounded fontSize="small" />
              </IconButton>
            </IconLabel>
            {/* The camera (`ShotButton`) at the right end, as on every card
              that has one: the day's whole list, the card's title on top. */}
            <ShotButton
              label={t("routine.logShot")}
              dead={noRows ?? undefined}
              pictures={() =>
                // Every row drawn for the picture, then a page at a time again.
                nodeShots(
                  () => listRef.current,
                  CONTROLS.shotW.battleList,
                  shotCaption(t, t("nav.routine"), title),
                  setWholeForShot,
                )
              }
              stem={() => `${t("nav.routine")} ${title}`}
            />
          </Stack>
        </Stack>
      }
    >
      <FilterBar
        chips={filter.chips}
        summary={collectionSummary({
          // The lines themselves, not the rows: a fold's row stands for many.
          shown: battles.length + shownLines.length,
          total: filterRows.length,
          noun: "noun.rows",
          t,
        })}
        onClearAll={filter.clearAll}
        summaryEnd
      >
        {filter.renderPanel()}
      </FilterBar>
      {emptyText == null ? (
        <FitScroll sx={LIST_PAD}>
          <Box ref={listRef} data-testid="leg-log">
            <BattleRows
              battles={playingBattles.length ? [...playingBattles, ...battles] : battles}
              playing={playingIds}
              between={[...playing, ...lines]}
              leadOf={props.sel ? undefined : (b) => badge(owner.get(b.kind))}
              heroOf={props.heroOf}
              log={props.log}
              onSave={props.onSave}
              nowMs={nowMs}
              whole={wholeForShot}
              clock
            />
          </Box>
        </FitScroll>
      ) : (
        <Typography variant="hint">{emptyText}</Typography>
      )}
      {foldMenu.menu}
    </Card>
  );
}

/** One line a step said, on a battle row's tracks
 *  ("align them on the Classic Arena rows"): its faces in the battle row's
 *  face column, at its size and flush against the words; the words where
 *  an enemy's name starts; the mark and time in the same fixed columns,
 *  and the menu column kept empty. A line with no faces keeps the column
 *  empty, so every line's words start at one x, and stays one dense row.
 *  A note has no mark and no length, so its words run on to the time
 *  ("we are wasting a lot of screen estate here"). */
function LogLine(props: {
  line: LegLine;
  /** A battle still playing: a battle's columns, its time counting up and
   *  the turning mark where its ending will stand. */
  playing?: boolean;
  /** A fold's row (`foldStreaks`): its chevron before the words, and what
   *  it holds after them; no length and no mark of one battle. */
  fold?: { open: boolean; summary: ReactNode };
  badge: ReactNode;
  faces: ReactNode;
  whenMs: number;
  nowMs: number;
}) {
  const t = useT();
  const { line, playing = false, fold } = props;
  const tick = useTickingNowMs(playing);
  // The log's battle rows show clocks: the same tracks, so the columns meet.
  // A fold's row is no one battle: no length and no mark to make room for.
  const battle = !fold && (line.won !== undefined || playing);
  const battleMs = playing ? Math.max(0, tick - line.atMs) : line.battleMs;
  return (
    <Stack direction="row" sx={{ alignItems: "center", minWidth: 0, pl: CONTROLS.pad.box }}>
      {props.badge}
      <Box sx={{ flex: 1, minWidth: 0, containerType: "inline-size" }}>
        <Box
          sx={{
            ...battleRowGrid(true),
            px: CONTROLS.pad.box,
            minHeight: CONTROLS.routineLog.lineH,
          }}
        >
          <Box sx={{ gridArea: "lead", minWidth: 0 }}>{props.faces}</Box>
          <Stack
            direction="row"
            sx={{
              gridArea: "main",
              alignItems: "center",
              gap: CONTROLS.gap.toolbar,
              minWidth: 0,
            }}
          >
            {fold && <FoldChevron open={fold.open} sx={{ color: GOLD_LIT, ml: -0.5 }} />}
            <TruncatedText
              variant={battle || fold ? "body" : "hint"}
              text={line.text}
              sx={{ ...TRUNCATES, flex: fold ? "0 1 auto" : 1 }}
            />
            {fold && (
              // Never cut: the words before it give way first.
              <Typography variant="hint" sx={{ flex: "1 0 auto", whiteSpace: "nowrap" }}>
                {fold.summary}
              </Typography>
            )}
          </Stack>
          {battle && <RowLength turns={line.turns} ms={battleMs} label={t("routine.logLength")} />}
          <Box sx={{ gridArea: "mark", display: "flex", justifyContent: "flex-end" }}>
            {playing ? (
              <PlayingMark />
            ) : (
              battle && line.won != null && <OutcomeMark victory={line.won} />
            )}
          </Box>
          <Box sx={{ gridArea: "when", textAlign: "right" }}>
            <WhenText clock ms={props.whenMs} nowMs={props.nowMs} sx={{ color: "text.primary" }} />
          </Box>
        </Box>
      </Box>
    </Stack>
  );
}

/** HOW THE ROUTINE RUNS (out of Today): what a step
 *  that cannot start does, the gear, the gems cap — with what today's
 *  battles already spent beside it — and the shut-down. */
export function RoutineSettings(props: {
  routine: Routine;
  log: ArenaLog;
  onChange: (r: Routine) => void;
}) {
  const t = useT();
  const now = useNowMs();
  return (
    <Card title={t("routine.settingsTitle")}>
      <ValueRow
        label={t("routine.cantStart")}
        value={props.routine.cantStart}
        onChange={(v) => props.onChange({ ...props.routine, cantStart: v })}
        options={[
          { value: "skip" as const, label: t("routine.cantStartSkip") },
          { value: "stop" as const, label: t("routine.cantStartStop") },
        ]}
      />
      <SettingSwitch
        label={t("routine.restoreGear")}
        hover={t("routine.restoreGearDetail")}
        on={props.routine.restoreGear}
        onChange={(on) => props.onChange({ ...props.routine, restoreGear: on })}
      />
      {/* One line: the label already says "gems a day". */}
      <FieldRow label={t("routine.gemsPerDay")}>
        <NumberField
          value={props.routine.gemsPerDay}
          unit={t("routine.gemsUsedToday", { spent: gemsToday(props.log, now) })}
          onChange={(raw) =>
            props.onChange({
              ...props.routine,
              gemsPerDay: intOr(raw, 0),
            })
          }
        />
      </FieldRow>
      {/* SHUT DOWN WHEN IT ENDS: one switch, and
          three exceptions that would otherwise keep the PC on. Always laid
          out — dimmed while the switch is off — so a click moves nothing. */}
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <SettingSwitch
          label={t("routine.shutdownOn")}
          on={props.routine.shutdownOn.length > 0}
          onChange={(on) =>
            props.onChange({
              ...props.routine,
              // Off clears the exceptions too, so on is "done" alone.
              shutdownOn: on ? ["done"] : [],
              shutdownLocked: on && props.routine.shutdownLocked,
            })
          }
        />
        <InfoTip
          tip={t("routine.shutdownOnDetail", {
            stop: t("battleRun.stop"),
            finish: t("battleRun.finish"),
            start: SHUTDOWN_ASK_MS.start / 1000,
            end: SHUTDOWN_ASK_MS.end / 1000,
          })}
        />
      </Stack>
      <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: CONTROLS.gap.toolbar }}>
        {(["cantStart", "failed"] as const).map((end) => (
          <FormControlLabel
            key={end}
            disabled={props.routine.shutdownOn.length === 0}
            control={
              <Checkbox
                checked={props.routine.shutdownOn.includes(end)}
                onChange={(e) =>
                  props.onChange({
                    ...props.routine,
                    shutdownOn: ROUTINE_ENDS.filter((x) =>
                      x === end ? e.target.checked : props.routine.shutdownOn.includes(x),
                    ),
                  })
                }
              />
            }
            label={
              <Typography variant="body">
                {t(`routine.shutdownEven.${end}`)}
                <InfoTip tip={t(`routine.shutdownEven.${end}Tip`)} />
              </Typography>
            }
          />
        ))}
        <FormControlLabel
          disabled={props.routine.shutdownOn.length === 0}
          control={
            <Checkbox
              checked={props.routine.shutdownLocked}
              onChange={(e) =>
                props.onChange({ ...props.routine, shutdownLocked: e.target.checked })
              }
            />
          }
          label={
            <Typography variant="body">
              <WindowsLockedName />
              <InfoTip tip={t("routine.shutdownEven.lockedTip")} />
            </Typography>
          }
        />
      </Stack>
    </Card>
  );
}
