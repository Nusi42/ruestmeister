// Battle page: the fight as a record. Your team and
// the round's enemies side by side as cards that show everything the game
// holds, the MOVE LIST beside them written down turn by turn, and the sheet
// for the selected champion under the board. Live follows the newest turn;
// clicking a move shows the board its turn starts on. The team that plays, its aim and the
// Play/Stop/Give-up controls sit in the top bar — no toggles, no scrubber.

import { teamT } from "../planCopies";
import type { Theme } from "@mui/material/styles";
import { fixed } from "../i18n/locale";
import type { ReactNode } from "react";
import { useBoxWidth, useWindowShape, WIDTH } from "../responsive";
import { ChampFace } from "../champFaceParts";
import { savedOfTeam } from "../champFacesContext";
import { bestLine, bossOf } from "../bestMove";
import { driveBest, useBestDrive, type BestDriveAim } from "../bestDrive";
import { AIMS, aimOf } from "../boardModel";
import { stopDrive } from "../planDrive";
import {
  memo,
  Profiler,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { renderTimed } from "../turnTiming";
import { useAccount } from "../optimizer/useAccount";
import { fieldGameSquad, fieldTeam, GAME_TEAM_ID, teamForSquad } from "../teamFight";
import DownloadRounded from "@mui/icons-material/DownloadRounded";
import FileUploadRounded from "@mui/icons-material/FileUploadRounded";
import MovieRounded from "@mui/icons-material/MovieRounded";
import AccountTreeRounded from "@mui/icons-material/AccountTreeRounded";
import { allSetups, setupInUse, setupName } from "../bestSetups";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { BattleStats } from "../battleStats";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  api,
  PACE_DATA_EVENT,
  PACE_READY_EVENT,
  PACE_WINDOW,
  type BattleSnapshot,
  type BattleSkill,
  type Decisions,
  type BattleUnit,
  exportFileSlug,
  type FightMeta,
  type FightPlace,
  type FightDigest,
  type HistoryEntry,
  type ShadowRollout,
  type SkillDamage,
  type RosterDamageRow,
  type ScenarioConfig,
  type TurnMeta,
  uiMsg,
  uiMsgFromError,
  bytesToBase64,
} from "../api";
import { runPlaysAhead, useApp, useBattleRun } from "../state";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { GameIcon } from "../icons";
import {
  AppDialog,
  SCROLL_COLUMN,
  FILL_COLUMN_END,
  GroupLabel,
  IconBadge,
  IconLabel,
  MenuRow,
  PickMark,
  PickMenu,
  useNowMs,
  type MenuAt,
  RowMenu,
  PANE_SX_CURSOR,
  PANE_SX_NO_CURSOR,
  StatusBadge,
  useConfirm,
  TruncatedText,
  PageLoading,
  hoverMarks,
  markName,
  nameMarks,
  ViewTabs,
  HeadBand,
  MoreButton,
  SCROLL_END,
} from "../components";
import type { PaceData } from "../paceWindow/PaceApp";
import gameSurface, { clanBossArea, usualMaxTurns } from "../gameSurface";
import type { HungerMark } from "../pace";
import { PaceGraph, paceKindOf, usePaceSeries } from "../paceGraph";
import { TeamNameDialog } from "../teamNameDialog";
import { CONTROLS } from "../theme";
import { aimsOf, damageFor, hudLetsAsk, leaveBattle, liveTrials } from "../battleRunner";
import {
  answerFor,
  asksPlan,
  carry,
  covers,
  givesWay,
  outdatedRows,
  extendHistory,
  asksRun,
  isPaused,
  teamQuestion,
  isPlanOfTeam,
  playAheadStore,
  reachGrows,
  runsOutAsSaid,
  usePlayAheadStore,
  type Answer,
} from "../playAheadStore";
import {
  endingColor,
  fightEnding,
  battleGoalWord,
  rolloutFailedText,
  rolloutOutcomeText,
  trialNamer,
} from "../playAheadText";
import {
  activeUnit,
  fmtNum,
  kitSkills,
  shortName,
  teamsOursFirst,
  tmPercent,
  turnOrder,
} from "../stats";
import { isDead, type StateContext } from "../states";
import { ChampRow, unitTotalsKey, type IncomingDmg } from "../champCard";
import { gearOfUnit, leaderTest } from "../battleBuild";
import { useArenaLog } from "../routineRun";
import { arenaOfPlace, noNumbers, type FaceSource, type MetScope } from "../faceCard";
import { useSkillTexts } from "../kits";
import { useAheadSettings } from "../aheadReach";
// The ONE rule for "is this recorded fight the try's?" — the guard judges by
// it and this page shows by it, so the two can never fall out of step.
import { fightIsSince } from "../aheadGuard";
import { useMoveFilter } from "../moveFilter";
import { MovesCard } from "../movesCard";
import {
  actorLabel,
  MoveList,
  moveListKey,
  type EndRow,
  moveTotals,
  rowsUpTo,
  type PlayedAheadLink,
  type Totals,
  unitKey,
} from "../moveList";
import { aheadEndRowOf, useBestAhead } from "../playAheadPanel";
import { historySkillLabel } from "../fightHistory";
import { FightNav, FightPick, RecordCard, RunCard } from "../runConsole";
import { heldByTeam, sameChamp, teamOnBoard } from "../kits";
import { TeamPickRows } from "../optimizer/teamMode";
import { EquipPlanDialog } from "../equipPlan";
import { driftedMembers, teamEquipTargets } from "../teamEquip";
import {
  champIndex,
  areaName,
  contextIgnoreDef,
  contextSheetBonus,
  defaultContext,
  defaultSettingsFor,
  effectiveAreaBonus,
  orderedTeamIds,
  pieceIndex,
  resolvedContext,
  rosterRows,
  type UiChampion,
} from "../optimizer/model";
import { applyStagePick, teamsWithKeptSquad } from "../optimizer/enemy";
import { resolveWholeStage, type StagePick } from "../stagePicker";
import { ChampCard } from "../optimizer/gearDetail";
import { useRosterDamage } from "../optimizer/rosterDamage";
import {
  FightSeedMenu,
  useFightSources,
  useLiveSquad,
  usePickerStage,
  type FightSeedPick,
} from "../optimizer/fightSeed";
import { saveTagsToStore } from "../optimizer/tagsSync";
import { BattleSubjectDialog } from "../battleSubjectDialog";
import { placeArea, placeLabel, placeOfStageId } from "../fightPlace";
import { useModuleSettings } from "../modules";
import { providers } from "../providers";
import { boardIsPvp, stageIsPvp } from "../pvpBoard";
import { diffUnit, EXPORT_PHASE_KEY, exportFightVideo, type ExportPhase } from "../video";
import { shotBytes, type ShotSubject } from "../cardShot";
import { ShotButton } from "../shotButton";
import { fightLabel } from "../fightArchive";
import {
  slotTriples,
  fieldSize,
  teamPlanOf,
  trialStateOf,
  trialsAfter,
  type FieldedTeam,
  type FieldSlot,
  type FightSwitches,
  howOfSwitches,
  NO_SWITCHES,
  poolSize,
  type TeamPlan,
  type TrialState,
} from "../plans";
import {
  BATTLE_FIGHT_TEAM_KEY,
  keepIfSame,
  propsEqual,
  putSessionState,
  subjectOfEpochKey,
  useKeyedResult,
  useLastGood,
  useSessionState,
  type BattleFightTeam,
} from "../uiSession";
import { useStandingFilter } from "../spentUnits";
import { MenuIcon } from "../menuIcons";

/** How often, and how long apart, the picker is asked for its boxes when it
 *  has not answered yet. */
const SWITCH_SEED_TRIES = 6;
const SWITCH_SEED_RETRY_MS = 1000;
/** How long the pointer rests on one of our cards before the game is asked
 *  what the acting champion's skills would do to her: each is a cast into
 *  the shadow, so a pointer passing over the board asks nothing. */
const PEEK_DELAY_MS = 400;

/**
 * How the forecast rail names a position in a hover.
 *
 * "1st"/"2nd"/"3rd" is an ENGLISH ordinal, built by an English suffix rule
 * that no other language shares — so the four readings are four catalog keys
 * and the position rides inside the one that fits. Anything past the fourth
 * place takes the generic reading, which is where English's own rule becomes
 * regular ("5th", "6th", … "11th") and every other language stays whole.
 */
function nthToAct(t: TranslateFn, n: number): string {
  if (n === 1) return t("battle.firstToAct");
  if (n === 2) return t("battle.secondToAct");
  if (n === 3) return t("battle.thirdToAct");
  return t("battle.nthToAct", { n });
}

/** A board card's key in the damage maps: her side's owner and her slot. */
const cardKey = (u: BattleUnit) => `${u.owner_id}-${u.slot}`;

/** The chips each skill of `attacker` puts on each of `targets`: the
 *  formula's range, or the game's own answer where `d` carries one; a
 *  helper is named from `units`, the board the answer was cast on. A skill
 *  that may not be aimed at a target (`aims`) is no chip there, and on our
 *  own side only the game's answer is one: the formula prices damage. */
function dmgChips(
  t: TranslateFn,
  attacker: BattleUnit,
  targets: BattleUnit[],
  d: SkillDamage[],
  units: BattleUnit[],
  aims: (skillTypeId: number, target: BattleUnit) => boolean,
): Map<string, IncomingDmg[]> {
  const kit = kitSkills(attacker);
  const map = new Map<string, IncomingDmg[]>();
  targets.forEach((target, ti) => {
    const chips: IncomingDmg[] = [];
    const ours = target.owner_id === attacker.owner_id;
    kit.forEach((s, i) => {
      const est = d.find((x) => x.skillTypeId === s.type_id);
      const pt = est?.perTarget[ti];
      if (!est || !pt || !aims(s.type_id, target) || (ours && !pt.exact)) return;
      const situational = pt.effects.filter((e) => e.situational);
      const answer = pt.exact ? (pt.answer ?? null) : null;
      // A cast aimed elsewhere that did NOTHING here — it did not reach
      // her, or the casts stopped before hers — is no chip: a "0" would
      // read as the game's own answer for her.
      if (
        answer &&
        !answer.aimed &&
        !answer.lethal &&
        pt.max === 0 &&
        answer.effects.length === 0 &&
        answer.healed === 0
      )
        return;
      const helperNames = (answer?.helpers ?? [])
        .map((id) => units.find((u) => u.id === id && u.owner_id === attacker.owner_id))
        .filter((u): u is BattleUnit => u != null)
        .map((u) => shortName(u));
      const effectLines = answer
        ? Object.entries(
            answer.effects.reduce<Record<string, { landed: number; missed: number }>>((acc, e) => {
              const name = e.name ?? String(e.effectTypeId);
              const row = (acc[name] ??= { landed: 0, missed: 0 });
              if (e.applied) row.landed += 1;
              else row.missed += 1;
              return acc;
            }, {}),
          ).map(([name, n]) =>
            n.missed === 0
              ? // name-mark-allow: an effect's name, not in the rule
                t("battle.exactLanded", { name: name, n: n.landed })
              : n.landed === 0
                ? // name-mark-allow: an effect's name, not in the rule
                  t("battle.exactMissed", { name: name, n: n.missed })
                : // name-mark-allow: an effect's name, not in the rule
                  t("battle.exactMixed", {
                    name: name,
                    landed: n.landed,
                    missed: n.missed,
                  }),
          )
        : [];
      chips.push({
        label: `A${i + 1}`,
        skillName: est.skillName,
        row: est.rows?.[ti] ?? null,
        min: pt.min,
        max: pt.max,
        partial: pt.partial,
        exact: pt.exact === true,
        lethal: answer?.lethal === true,
        title: [
          t("battle.dmgSkillFrom", {
            skill: markName(est.skillName ?? `A${i + 1}`),
            attacker: shortName(attacker),
          }),
          // An exact answer says what the cast DOES; the estimate's
          // lines below say how it was guessed, and do not apply.
          answer ? t("battle.exactAnswer") : undefined,
          answer
            ? answer.lethal
              ? t("battle.exactDies")
              : t("battle.exactHpLeft", { hp: fmtNum(answer.hpLeft) })
            : undefined,
          ...effectLines,
          answer && answer.totalDamage > pt.min + 1
            ? t("battle.exactTotal", { total: fmtNum(answer.totalDamage) })
            : undefined,
          helperNames.length
            ? t("battle.exactWith", { names: helperNames.map(markName).join(", ") })
            : undefined,
          answer && answer.turnMeter !== 0
            ? t("battle.exactTurnMeter", { tm: fmtNum(answer.turnMeter) })
            : undefined,
          answer?.extraTurn ? t("battle.exactExtraTurn") : undefined,
          answer && answer.healed > 0
            ? t("battle.exactHealed", { hp: fmtNum(answer.healed) })
            : undefined,
          // An estimate is one line per skill: how it
          // was guessed — books, DEF, boosts, affinity — is not shown; only
          // the condition a part of it waits on is.
          ...situational.map((e) => {
            const condition = e.condition ?? t("battle.dmgUnknownCondition");
            return e.min != null
              ? t("battle.dmgSituational", {
                  condition,
                  range: t("battle.dmgRange", {
                    min: fmtNum(e.min),
                    max: fmtNum(e.max ?? e.min),
                  }),
                })
              : t("battle.dmgSituationalUnresolved", { condition });
          }),
        ]
          .filter(Boolean)
          .join("\n"),
      });
    });
    if (chips.length > 0) map.set(cardKey(target), chips);
  });
  return map;
}

type SideOf = { index: number; units: BattleUnit[] };

/** Every champion on `teams`, with the index of its side. */
function entriesOf(teams: readonly SideOf[]): { team: number; unit: BattleUnit }[] {
  return teams.flatMap((tm) => tm.units.map((u) => ({ team: tm.index, unit: u })));
}

/** Where side `team`'s damage lands: the other side's champions still standing. */
function targetsOf(teams: readonly SideOf[], team: number | undefined): BattleUnit[] {
  return teams.find((tm) => tm.index !== team)?.units.filter((u) => !isDead(u)) ?? [];
}

/** The highest turn count on the enemy side — for a boss fight that IS the
 *  boss's own counter, which is what the game shows and what gates a trial
 *  re-read (trials only move on a boss turn). */
function enemyTurns(snapshot: BattleSnapshot): number {
  const foes = snapshot.teams.find((x) => !x.is_player)?.units ?? [];
  return foes.reduce((max, u) => Math.max(max, u.turn_count), 0);
}

/** WHAT A FACE OF THE SHOWN FIGHT IS (`docs/face-cards.md`): her slot of
 *  the fight's digest — as the fight began, or with `live` stats laid over
 *  it (the turn rail; a board played ahead). Where the digest kept nothing
 *  on her (a summon): the battle's `noNumbers` — but on a board played ahead
 *  only her identity, never the start's or the account's numbers. */
function fightFace(
  at: FightDigest | null | undefined,
  u: BattleUnit,
  ally: boolean,
  arena: MetScope["arena"] | null,
  live: Record<string, number> | null,
  ahead: boolean,
): FaceSource {
  const slot = at ? (ally ? at.allyUnitIds : at.enemyUnitIds).indexOf(u.id) : -1;
  return {
    k: "fight",
    at: slot < 0 ? null : at,
    ally,
    slot,
    heroId: ally && at && slot >= 0 ? at.allyHeroIds[slot] || undefined : undefined,
    live,
    else: ahead
      ? { k: "kind", typeId: u.type_id, name: u.name }
      : noNumbers(u.type_id, ally ? "ours" : "theirs", { arena }, u.name),
  };
}

/** Two faces of one board unit are the same source: field by field, the
 *  fallback one level down — the page builds a fresh object each render. */
function sameFace(a: FaceSource | null | undefined, b: FaceSource | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return (
    keys.length === Object.keys(y).length &&
    keys.every(
      (k) => x[k] === y[k] || (k === "else" && sameFace(x[k] as FaceSource, y[k] as FaceSource)),
    )
  );
}

/**
 * A FORECAST of who acts next, projected from turn meter and speed — not a
 * record of what happened (that is the move list).
 *
 * It stays on ONE line: this is a glance-at-it strip, and a rail that wrapped
 * to a second row pushed the board down every time a fast champion appeared.
 * Whatever does not fit is simply out of view — the entries that matter are
 * the leftmost ones.
 */
function TurnRail({
  snapshot,
  acting,
  sourceOf,
}: {
  snapshot: BattleSnapshot;
  acting?: BattleUnit;
  /** What a face on the rail is: her LIVE state;
   *  what it opens is the resolver's to say. */
  sourceOf: (u: BattleUnit, ally: boolean) => FaceSource;
}) {
  const t = useT();
  // The strip is one badge tall (`railLine`), read off the label.
  const [railLine, setRailLine] = useState(0);
  // …and how many badges wrapped out of that line: "+N" says they exist.
  const [past, setPast] = useState(0);
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  const railRef = useCallback((el: HTMLElement | null) => {
    const badge = el?.querySelector<HTMLElement>("[data-turn-badge]");
    if (badge) setRailLine(badge.offsetHeight);
  }, []);
  useLayoutEffect(() => {
    if (!strip) return;
    const read = () => {
      const kids = [...strip.children] as HTMLElement[];
      const top = kids[0]?.offsetTop ?? 0;
      setPast(kids.filter((k) => k.offsetTop > top + 2).length);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(strip);
    return () => ro.disconnect();
  }, [strip]);
  // The champion TAKING its turn leads the rail. `turnOrder` projects who
  // crosses the threshold NEXT, so the unit mid-turn — the one the board is
  // actually about — was the single name missing from "turn order".
  const forecast = turnOrder(snapshot.teams, CONTROLS.battle.turnForecast);
  const now = acting && !isDead(acting) ? acting : null;
  // A unit's TM only resets at the END of its turn (turn-meter.md), so the
  // champion acting RIGHT NOW is still above the threshold and `turnOrder`
  // hands it back as the first forecast entry too. Take that one entry as
  // the "now" badge rather than rendering the same champion twice.
  const dupes = now && forecast[0]?.unit === now ? 1 : 0;
  const order: { unit: BattleUnit; now: boolean }[] = [
    ...(now ? [{ unit: now, now: true }] : []),
    ...forecast.slice(dupes).map((e) => ({ unit: e.unit, now: false })),
  ];
  if (order.length === 0) return null;
  return (
    <Stack
      ref={railRef}
      // The battle's own content (the UX survey's measures), not a control.
      data-content-row=""
      direction="row"
      spacing={0.5}
      sx={{ alignItems: "center", minWidth: 0 }}
    >
      <Typography variant="caps" sx={{ mr: CONTROLS.gap.wrap, flex: "0 0 auto" }}>
        {t("battle.turnOrder")}
      </Typography>
      <Stack
        ref={setStrip}
        direction="row"
        spacing={0.5}
        sx={{
          alignItems: "center",
          minWidth: 0,
          overflow: "hidden",
          flex: 1,
          // No badge is cut — the ones past the edge wrap onto a second line
          // the strip's one-line height hides, so the strip shows whole
          // badges and never grows.
          flexWrap: "wrap",
          rowGap: 0,
          height: railLine || undefined,
          // `spacing` sets a left margin on every badge but the first; a
          // wrapped one starts its line without it.
          "&& > *": { ml: 0, flexShrink: 0 },
          gap: CONTROLS.gap.wrap,
        }}
      >
        {order.map((entry, i) => {
          const ally = snapshot.teams.some(
            (x) => x.is_player && x.units.some((v) => v.id === entry.unit.id),
          );
          const source = sourceOf(entry.unit, ally);
          const name = entry.unit.name ?? t("battle.turnActorUnnamed");
          const words = entry.now
            ? t("battle.acting")
            : i === 0
              ? t("battle.actsNow", { tm: fixed(tmPercent(entry.unit.turn_meter), 1) })
              : nthToAct(t, i + 1);
          return (
            <ChampFace
              key={`${i}-${entry.unit.owner_id}-${entry.unit.slot}`}
              // Only our own copy has a champion menu.
              champ={{
                id: ally ? entry.unit.inventory_hero_id || undefined : undefined,
                typeId: entry.unit.type_id,
              }}
              name={name}
              source={source}
              info={words}
            >
              {/* Each badge keeps its full width; the row clips instead. */}
              <Box data-turn-badge sx={{ flex: "0 0 auto" }}>
                <IconBadge
                  highlight={i === 0}
                  icon={
                    <GameIcon
                      kind="hero"
                      id={entry.unit.type_id}
                      size={CONTROLS.avatar.battleTurn}
                      round
                      fallback={(entry.unit.name ?? "?").slice(0, 1)}
                    />
                  }
                  // POSITION in the forecast, not turn meter: a fast champion
                  // correctly appears twice, and showing its (single, current)
                  // TM beside both made the rail read as a repeated bug. The
                  // acting champion is "now", so the forecast still counts 1.
                  label={entry.now ? t("battle.actingMark") : `${i + (now ? 0 : 1)}.`}
                  labelMinWidth={CONTROLS.slots.turnPosition}
                />
              </Box>
            </ChampFace>
          );
        })}
      </Stack>
      {past > 0 && (
        <Typography variant="hint" sx={{ flex: "0 0 auto" }}>
          {t("battle.turnsPast", { count: past })}
        </Typography>
      )}
    </Stack>
  );
}

/** Stable identity for "no turns" — a fresh [] each render would change the
 *  identity of every memo and effect keyed on the timeline. */
const EMPTY_TURNS: TurnMeta[] = [];
/** How far ahead the moves that follow can be played, in commands: ~100 ms
 *  each on the shadow, so the default is about a second and the last is the
 *  game's own cap (the picker clips to the fight's). */
const EMPTY_HISTORY: HistoryEntry[] = [];
const EMPTY_DIGESTS: FightDigest[] = [];

/** A unit no move list has counted yet: nothing dealt, healed or taken.
 *  One object, so an unchanged card is handed the same totals. */
const ZERO_TOTALS = { dealt: 0, healed: 0, taken: 0 };

type BoardCardProps = Omit<React.ComponentProps<typeof ChampRow>, "onSelect" | "onPeek"> & {
  /** The card's board key, for the page's pin and peek handlers. */
  selKey: string;
  onSelectKey: (key: string) => void;
  /** null = the card is not peeked at (a board played ahead). */
  peekKey: string | null;
  onPeekKey: (key: string, on: boolean) => void;
};

/** Two board cards' props are the same: by identity, except what the page
 *  rebuilds on every render — the gear (by the build it was read off), the
 *  totals (by their sums), the context and the face's source (field by
 *  field). Unmemoized, every card
 *  redrew on every page render: ~40 ms a render, a third of a turn of ours */
const sameBoardCard = propsEqual<BoardCardProps>({
  gear: (a, b) => !!a && !!b && a.build === b.build,
  // The totals map is rebuilt as the move list grows; a card's own sums
  // mostly stand still.
  totals: (a, b) =>
    !!a && !!b && a.dealt === b.dealt && a.healed === b.healed && a.taken === b.taken,
  ctx: (a, b) => (Object.keys(a) as (keyof StateContext)[]).every((f) => a[f] === b[f]),
  source: sameFace,
});

/** One card on the board: `ChampRow` with handlers that never change. */
const BoardCard = memo(function BoardCard({
  selKey,
  onSelectKey,
  peekKey,
  onPeekKey,
  ...row
}: BoardCardProps) {
  return (
    <ChampRow
      {...row}
      onSelect={() => onSelectKey(selKey)}
      onPeek={peekKey == null ? undefined : (on) => onPeekKey(peekKey, on)}
    />
  );
}, sameBoardCard);

export default function BattlePage({
  onNavigate,
}: {
  /** To Settings, where the Best move presets are made (`src/bestSetups.ts`). */
  onNavigate: (page: "settings") => void;
}) {
  // Below a page of `WIDTH.sideColumn` the
  // Run card is the toolbar's second row; on a phone, or a page too narrow
  // for both side by side, the board and the turns are two tabs.
  const phone = useWindowShape().narrow;
  const foldTools = phone;
  const [toolsAt, setToolsAt] = useState<MenuAt | null>(null);
  const [pageRef, pageW] = useBoxWidth();
  const [boardRef, boardW] = useBoxWidth();
  const runBar = pageW > 0 && pageW < WIDTH.sideColumn;
  const [phoneView, setPhoneView] = useSessionState<"board" | "turns">(
    "battle:phoneView",
    () => "board",
  );
  const {
    online,
    startBattleRun,
    stopBattleRun,
    pauseBattleRun,
    finishBattleRun,
    playBestSoFar,
    config,
    saveConfig,
    syncEpoch,
  } = useApp();
  const { battleRun, battleRunPaused } = useBattleRun();
  const { data: account, pending: accountPending, heroOf, saveTeams } = useAccount();
  // The roster BOTH fight lists on this page draw their faces from — built
  // once here, from the account this page already reads. `useFightFaces` is
  // handed it rather than reading the account itself: a second `useAccount`
  // is a second store read (see `peekAccount`), and one per ROW was what made
  // this picker crawl.
  const champions = account?.champions;
  const fightRoster = useMemo(
    () => (champions ? rosterRows(champions, heroOf) : []),
    [champions, heroOf],
  );
  /** …by hero id, for the run strip's faces. */
  const fightRosterById = useMemo(() => new Map(fightRoster.map((c) => [c.id, c])), [fightRoster]);
  // Who the game's own picker holds right now, as full account champions — the
  // cards below want gear and stats, which only the account carries. Polled by
  // the hook (nothing announces a pick), and empty whenever no picker is open,
  // which is what keeps the block off the page during a fight.
  const squadIds = useLiveSquad(fightRoster);
  const squadStage = usePickerStage();
  /** HERO IDS → ACCOUNT CHAMPIONS, the one join every squad on this page goes
   *  through (the picker's, the last run's, the unnamed team's, a past
   *  battle's). Ids the roster no longer has fall away. It was written four
   *  times, each rebuilding the by-id map per call. */
  const champsOf = useMemo(() => {
    const byId = champIndex(champions ?? []);
    return (ids: readonly (number | null | undefined)[]) =>
      ids.flatMap((id) => {
        const c = id == null ? undefined : byId.get(id);
        return c ? [c] : [];
      });
  }, [champions]);
  const squadChamps = useMemo(() => champsOf(squadIds ?? []), [squadIds, champsOf]);
  // What THIS place's area bonuses add to a champion's sheet — the second
  // column on the cards below, and null wherever there is nothing to add.
  //
  // The place comes from the picker's own stage id (`api.pickerStage`), which
  // is the only handle it gives up: its region/area getters answer with opaque
  // enum boxes, and one dungeon picker serves six different bonus rows, so the
  // dialog's name could not tell them apart. The id resolves to a place, the
  // place names the Observatory row, and the account's own levels turn that row
  // into numbers — every step through a helper that already exists.
  //
  // Null for the campaign, and that is correct rather than missing: no
  // Observatory row covers the Story area, so those stages have no area bonus
  // to show (one column there).
  // THE LAST PICKED SQUAD IS HELD once the picker is gone:
  // the loading screen before a fight and the village after
  // one show what was on screen before, not the last fight's final frame —
  // "the wrongest option" there. Held with its stage, so its bonus column
  // stays right.
  const heldSquad = useLastGood(
    useMemo(
      () => (squadChamps.length ? { champs: squadChamps, stage: squadStage } : null),
      [squadChamps, squadStage],
    ),
  );
  const shownStage = squadChamps.length ? squadStage : (heldSquad?.stage ?? null);
  const squadArea = useMemo(
    () => (shownStage == null ? null : placeArea(placeOfStageId(shownStage))),
    [shownStage],
  );
  const squadPlus = useMemo(() => {
    if (squadArea == null) return null;
    const ctx = { ...defaultContext(), area: squadArea };
    const row = effectiveAreaBonus(ctx, account?.areaBonusLevels, squadArea);
    if (Object.keys(row).length === 0) return null;
    return { ctx: { ...ctx, areaBonuses: { [squadArea]: row } }, area: squadArea };
  }, [squadArea, account?.areaBonusLevels]);
  // WHO they fight there: the whole stage, read the way the Enemy card fills
  // for a place (the hardest of each stat across everyone on it), so the
  // cards' second column reads eHP and Damage for the fight about to start
  // rather than for the Settings defaults. Held per
  // stage; null for a place the corpus has no line-up for, and then those two
  // cells stay blank.
  const [stagePickOf, setStagePick] = useKeyedResult<StagePick | null>();
  const stageKey = String(shownStage ?? "");
  useEffect(() => {
    const place = shownStage == null ? null : placeOfStageId(shownStage);
    if (place == null) return;
    let alive = true;
    void resolveWholeStage(place, heroOf)
      .catch(() => null)
      .then((pick) => {
        if (alive) setStagePick(stageKey, pick);
      });
    return () => {
      alive = false;
    };
  }, [stageKey, shownStage, heroOf, setStagePick]);
  const stagePick = stagePickOf(stageKey);
  /** The scenario the second column reads in — a fresh one aimed at this
   *  stage through the Enemy card's own door, so the two never disagree.
   *
   *  The AREA BONUS is deliberately not a precondition:
   *  eHP and Damage answer "against the enemies HERE", which is a different
   *  question from the Settings defaults whether or not the Observatory adds
   *  a thing. Gating them on the bonus row dropped both numbers on every
   *  bonus-less stage — the campaign, and any area an account has nothing
   *  unlocked in — for a reason that only ever applied to the sheet stats. */
  const hereScenario = useMemo(() => {
    if (stagePick == null) return null;
    const s = defaultSettingsFor(config);
    return applyStagePick(s, stagePick) ? s : null;
  }, [stagePick, config]);
  /** The context the second column folds in: the place's bonus row where there
   *  is one, otherwise a BARE context — `contextSheetBonus` / `contextIgnoreDef`
   *  then add zero, so the sheet cells blank themselves (`changed` drops a cell
   *  that repeats the first column) while eHP and Damage still read against
   *  this stage's enemies. */
  const hereCtx = squadPlus?.ctx ?? defaultContext();
  const t = useT();
  const confirm = useConfirm();
  const [live, setLive] = useState<BattleSnapshot | null>(null);
  /** Chimera trials for the live fight; null outside Chimera. */
  const [trials, setTrials] = useState<TrialState | null>(null);
  const [fights, setFights] = useState<FightMeta[]>([]);
  /** Whether the poll below has answered once, read or not: before it, the
   *  page cannot say "nothing recorded". */
  const [polled, setPolled] = useState(false);
  /** Which recorded fight is being shown, pinned by its START TIME and not
   *  by its index; null follows live.
   *
   *  The recorder keeps a window of ten fights and DRAINS the oldest past it,
   *  which shifts every index down under a selection that never moved — so a
   *  pinned index silently comes to mean a different fight (the Rust side
   *  guards the same hazard where it loads an archived fight). It also
   *  outlives the fight it was made in: every new battle appends, and index 7
   *  of eleven fights is not the fight index 7 of ten was. Held by start time,
   *  the selection either still finds its fight or resolves to null and
   *  follows live again. Same shape as `pickedRow` below, and for the same
   *  reason — state tagged with what it describes, never fixed up in an
   *  effect. */
  const [fightPick, setFightPick] = useSessionState<number | null>("battle:fightPick", () => null);
  // The loaded timeline, tagged with the fight it belongs to (read through
  // `timeline` below, which reads empty for any other fight — so switching
  // fights never shows the previous one's turns while the read is in flight).
  //
  // TAGGED BY START TIME, never by the fight's index in the recorder's list:
  // the recorder keeps a window of fights and drops the oldest, so the battle
  // that starts next can land on the very index the one that just ended
  // held. Tagged by index, the rows below read as "already mine", the append
  // asked only for the rows after them, and a new battle's moves were glued
  // onto the old battle's list.
  const [loadedTimeline, setLoadedTimeline] = useState<{
    fight: number;
    turns: TurnMeta[];
  } | null>(null);
  // The move rows, tagged with their fight (start time) for the same reason.
  const [loadedHistory, setLoadedHistory] = useState<{
    fight: number;
    entries: HistoryEntry[];
  } | null>(null);
  // The same rows, readable without depending on them: the append below needs
  // to know how many it already has, and taking that from state would make the
  // effect re-run on its own result. Written in an effect, never during render.
  const historyRef = useRef(loadedHistory);
  useEffect(() => {
    historyRef.current = loadedHistory;
  }, [loadedHistory]);
  // The timeline's steps, read on the same way.
  const timelineRef = useRef(loadedTimeline);
  useEffect(() => {
    timelineRef.current = loadedTimeline;
  }, [loadedTimeline]);
  /** The move ROW being reviewed (`HistoryEntry.index`); null follows live.
   *
   *  TAGGED with the FIGHT it was picked in, by that fight's start time, and
   *  read through `reviewRow` below, which reads null once the fight on screen
   *  is another one. Row 12 of the fight that just ended is nothing in the
   *  fight now starting, and leaving it standing left the finished fight's
   *  moves up while a new one was being fought. The
   *  start time and not the index: the memory window drains the oldest fight
   *  past ten, which shifts every index down under a row that never moved.
   *  Same shape as `loadedHistory` above — state tagged with what it
   *  describes, never fixed up in an effect. */
  const [pickedRow, setPickedRow] = useSessionState<{ startedMs: number; row: number } | null>(
    "battle:pickedRow",
    () => null,
  );
  // The reviewed board, tagged with the fight+row it was read for (see
  // `reviewSnap` below) — a new row shows nothing rather than the old frame.
  const [loadedSnap, setLoadedSnap] = useState<{
    key: string;
    snapshot: BattleSnapshot | null;
  } | null>(null);
  const [selected, setSelected] = useSessionState<string | null>("battle:selected", () => null);
  // The move list flies in and out: WIDE is the fight in words (skill name,
  // target, what it cost), the RAIL is its shape alone — face, `A2`, the turn
  // and its round, the target. One chevron between them, the width animated
  // so the board grows into the space rather than jumping.
  // Retained for the app's life: which of the two
  // shapes the move list wears is a preference, not a fact about a fight, so
  // it survives a look at another screen. Everything else on this page is
  // POLLED from the game — the live snapshot, the fight list, the timeline,
  // the reviewed frame — and retaining any of it would paint the last visit's
  // fight over this one's, so it deliberately stays plain state.
  const [movesRail, setMovesRail] = useSessionState("battle:movesRail", () => false);
  // The list reads top to bottom by default — the oldest move first, the
  // newest at the bottom, where the list keeps it in view as turns land.
  const [movesNewestFirst, setMovesNewestFirst] = useSessionState(
    "battle:movesNewestFirst",
    () => false,
  );
  // The stats fold above the list: totals per champion, what the moves
  // played ahead would add, and the place's own facts (trials, devours).
  const [movesStats, setMovesStats] = useSessionState("battle:movesStats", () => false);
  const [movesGraph, setMovesGraph] = useSessionState("battle:movesGraph", () => false);
  // A PLAY-AHEAD BATTLE'S PLAY-AHEAD IS ITS VERDICT, and the stats fold is
  // where a verdict reads at a glance — what the battle played to its end
  // would deal, and the trials it would get done. So the fold opens as a
  // run's play-ahead STARTS and fills while it runs.
  // Once per run, not per try: it stays the user's to fold away, and a fold
  // that came back on every try would be one more thing moving.
  const aheadRunKey = battleRun?.step?.k === "ahead" ? battleRun.startedMs : null;
  const openedForRunRef = useRef<number | null>(null);
  useEffect(() => {
    if (aheadRunKey == null || openedForRunRef.current === aheadRunKey) return;
    openedForRunRef.current = aheadRunKey;
    setMovesStats(true);
  }, [aheadRunKey, setMovesStats]);
  const [videoOpen, setVideoOpen] = useState(false);
  // The note carries its OWN outcome rather than being re-read from its text:
  // "did it start with Saved" is an English test that a translated message
  // fails, and it decided the colour.
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Poll the live snapshot + fight list while the page is visible.
  useEffect(() => {
    if (!online) return;
    let alive = true;
    // Trials move on a BOSS turn or on a move of ours against it — so this
    // 1s poll asks for them when the boss's turn count or the record moved
    // (`liveTrials`, which also asks again after a read that did not answer).
    const trialsFor = liveTrials();
    let inFight = false;
    // Whether this poll has handed the page a board of a fight under way.
    let boardRead = false;
    // The newest fight this poll has handed the page.
    let shownFight: number | null = null;
    // Ticks overlap when a read is slow: only the newest one's list lands.
    let ticks = 0;
    let landed = 0;
    const takeFights = (n: number, fs: FightMeta[]) => {
      if (n < landed) return;
      landed = n;
      setFights((prev) => keepIfSame(prev, fs));
      shownFight = fs[fs.length - 1]?.started_ms ?? null;
    };
    const tick = async () => {
      const n = ++ticks;
      // A run holds its turn while its play-ahead plays: the board cannot
      // move, and each read redrew the page the play-ahead shares a thread
      // with. The FIGHT LIST is still read until
      // the page has the fight that play-ahead is for: a run that asked
      // before the poll caught its try's fight left the page on the previous
      // try's, which hides every row played ahead.
      // Read alone — it is the recorder's, and needs nothing from the game.
      // A page opened while that play-ahead plays (a routine's leg) still
      // reads the board once: without it there is no live fight to show the
      // rows played ahead on, and the list stayed empty until the next try.
      const going = playAheadStore.get().asking;
      if (asksRun(going) && boardRead) {
        if (going?.q.fight === shownFight) return;
        const fs = await api.recorderFights().catch(() => null);
        if (alive && fs) takeFights(n, fs);
        return;
      }
      try {
        const [s, fs] = await Promise.all([api.battleState(), api.recorderFights()]);
        if (!alive) return;
        const at = s.in_battle ? `${enemyTurns(s)}:${fs[fs.length - 1]?.moves ?? 0}` : "";
        // A FIGHT'S FIRST FRAME COMES WITH ITS TRIALS. Read after the frame
        // was shown, the strip dropped in a poll later and pushed the board
        // down; the first read of a fight is made
        // BEFORE its frame is handed over, so the two land in one paint.
        // Later reads stay behind the frame — a turn must not wait for them.
        const firstOfFight = !inFight && at !== "";
        inFight = at !== "";
        boardRead = inFight;
        const early = firstOfFight ? await trialsFor(at, s) : null;
        if (!alive) return;
        setLive((prev) => keepIfSame(prev, s));
        takeFights(n, fs);
        if (firstOfFight) setTrials(early);
        else {
          const read = await trialsFor(at, s);
          if (alive) setTrials(read);
        }
      } catch {
        /* transient — keep last */
      }
    };
    void tick().finally(() => alive && setPolled(true));
    const id = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [online]);

  /** The pinned fight as an INDEX into the list as it stands now — null once
   *  its fight has fallen out of the recorder's window, which drops the view
   *  back to live rather than onto whichever fight inherited the index. */
  const fightSel = (() => {
    if (fightPick == null) return null;
    const i = fights.findIndex((f) => f.started_ms === fightPick);
    return i < 0 ? null : i;
  })();
  /** Pins the fight at `index`; null follows live again. */
  const selectFight = (index: number | null) =>
    setFightPick(index == null ? null : (fights[index]?.started_ms ?? null));
  const effFight = fightSel ?? Math.max(0, fights.length - 1);
  /** The start time of the fight on screen — what a reviewed row is tagged
   *  with, so the row falls away the moment another fight is the one shown. */
  const shownStartedMs = fights[effFight]?.started_ms ?? 0;
  const reviewRow = pickedRow?.startedMs === shownStartedMs ? pickedRow.row : null;
  const setReviewRow = (row: number | null) =>
    setPickedRow(row == null ? null : { startedMs: shownStartedMs, row });
  const followingLive = fightSel == null && reviewRow == null;
  /** The ARCHIVE's fights by start time, newest first, so ◀ ▶ walk past the
   *  memory window onto the disk. The same read
   *  every past-battle list shares, so it follows each fight's start and
   *  archive write — the one before a new fight is in memory until long
   *  after it is archived, so nothing falls between the two lists. */
  const sources = useFightSources(account?.accountId ?? "");
  const archived = sources?.archived ?? EMPTY_DIGESTS;
  // The next fight either way BY TIME, memory and archive as one list: an
  // archived fight between the shown one and its memory neighbour goes first
  // (opening one evicts the oldest held, so the neighbour is not always the
  // next). Nothing in memory = the archive's newest is the first step back.
  const shownMs = fights.length ? shownStartedMs : Infinity;
  const memOlderMs = fights[effFight - 1]?.started_ms ?? -Infinity;
  const memNewerMs = fights[effFight + 1]?.started_ms ?? Infinity;
  const archOlder = archived.find((a) => a.startedMs < shownMs && a.startedMs > memOlderMs);
  const archNewer = [...archived]
    .reverse()
    .find((a) => a.startedMs > shownMs && a.startedMs < memNewerMs);
  // The fight on screen IS the one being fought — the recorder appends the
  // live fight last. Distinct from `followingLive`, which only says the view
  // has not been detached: scrubbing a running fight still shows that fight.
  const showingLiveFight = effFight === fights.length - 1;
  // A cheap signature of the live board: the turn, plus the HP and turn meter
  // on the field. The recorder's open window grows WITHIN a turn, so a refetch
  // keyed on the turn alone never sees the cast that just landed — while a
  // refetch on every poll would re-read the fight once a second for nothing.
  // This moves exactly when the board does.
  const liveBeat = useMemo(
    () =>
      live?.in_battle
        ? `${live.current_turn}:${live.teams
            .flatMap((tm) => tm.units.map((u) => `${u.hp}/${u.turn_meter}`))
            .join(",")}`
        : "",
    [live],
  );
  const timeline =
    fights.length && loadedTimeline?.fight === shownStartedMs ? loadedTimeline.turns : EMPTY_TURNS;
  const history =
    fights.length && loadedHistory?.fight === shownStartedMs
      ? loadedHistory.entries
      : EMPTY_HISTORY;
  // How many engine records the recorder holds for the shown fight.
  const recordMoves = fights[effFight]?.moves ?? 0;

  useEffect(() => {
    if (!fights.length) return; // no fights → the gate below reads empty
    let alive = true;
    // Read ON from the steps held, the last one again (the open window still
    // moves) — a whole timeline a beat was 2000 steps across the bridge each
    // second, late in a Hydra.
    const held = timelineRef.current;
    const have = Math.max(0, (held?.fight === shownStartedMs ? held.turns.length : 0) - 1);
    api
      .recorderTimeline(effFight, have)
      .then((tl) => {
        if (!alive || !tl.length) return;
        setLoadedTimeline((cur) => {
          const turns = extendHistory(cur?.fight === shownStartedMs ? cur.turns : [], tl);
          return turns ? { fight: shownStartedMs, turns } : cur;
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // Keyed on primitives — the `live` OBJECT changes identity every poll and
    // would churn this effect once per second.
    // `liveBeat` and not just the turn: the OPEN window grows within a turn
    // as the engine logs casts into it, and the move list must follow that,
    // not only the boundaries between turns.
  }, [effFight, shownStartedMs, fights.length, live?.in_battle, live?.current_turn, liveBeat]);

  // The board is keyed by ROW, not by recorded turn: several rows can share
  // one poll snapshot (an extra turn, an ally attack's casts), and each has
  // its own board once the engine's results were recorded (`recorderBoard`).
  // A row's board is the one its turn STARTS on; with none picked it is the
  // end, one past the last row: a running fight's now, a finished one's last.
  const displayedRow = reviewRow ?? history.length;
  const snapKey = `${shownStartedMs}:${displayedRow}`;
  const reviewSnap = history.length && loadedSnap?.key === snapKey ? loadedSnap.snapshot : null;

  // The move list needs every turn at once, so it loads per FIGHT (one call),
  // not per turn — and APPENDS as a live fight grows. Re-reading the whole
  // fight on every turn is O(n) reads of O(n) rows, and on the longest fights
  // that quadratic allocation took the tab out of memory (BACKLOG D11), so the
  // rows already held are kept and only the new turns are asked for.
  useEffect(() => {
    if (!fights.length) return;
    let alive = true;
    // How many rows are already held, read through a ref rather than the
    // closure: `loadedHistory` must not be a dependency of this effect, or
    // appending to it would re-trigger the very effect that appended.
    const held = historyRef.current;
    // Re-read the LAST row we hold, never just the rows after it: the newest
    // row may be the still-open window (the turn being watched), which grows
    // as the engine logs more casts into it. Asking only for rows beyond it
    // would freeze it at whatever it looked like the moment it first appeared.
    const have = Math.max(0, (held?.fight === shownStartedMs ? held.entries.length : 0) - 1);
    api
      .recorderHistory(effFight, have)
      .then((rows) => {
        if (!alive || !rows.length) return;
        setLoadedHistory((cur) => {
          // Only ever extend the fight this read was for, and only forward: a
          // slow reply arriving after a newer one must not shorten the list or
          // resurrect the previous fight's rows.
          const entries = extendHistory(cur?.fight === shownStartedMs ? cur.entries : [], rows);
          return entries ? { fight: shownStartedMs, entries } : cur; // a gap — the next tick refills
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // `moves` too: the recorder's rows land on ITS beat, and one that lands
    // after the board already moved is otherwise not asked for until the
    // board moves again — the list then trails one move behind.
  }, [effFight, shownStartedMs, fights.length, timeline.length, liveBeat, recordMoves]);

  // The last window can still change after its row came (it closes, the
  // enemies' next round stands up), so a finished battle's end is read again
  // with every read of its rows.
  const endRows = reviewRow == null && !live?.in_battle ? history : null;
  useEffect(() => {
    if (!history.length) return; // no rows → the gate below reads null
    let alive = true;
    api
      .recorderBoard(effFight, displayedRow)
      .then((s) => alive && setLoadedSnap({ key: snapKey, snapshot: s }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [effFight, displayedRow, history.length, snapKey, endRows]);

  // LIVE MEANS NOW. It used to mean "follow the newest
  // turn", which is a different thing the moment a fight ENDS: `live.in_battle`
  // goes false, this fell through to `reviewSnap` — the recorder's last turn —
  // and that frame's own `in_battle` is true, because it was captured mid-fight.
  // So the board stayed up on a finished fight for good, and the staging view
  // below it (who is in the picker, what the place adds) was unreachable
  // exactly when it is wanted: between fights, deciding the next one.
  //
  // Following live with no fight running is the STAGING view while the game's
  // picker holds a squad — deliberately nothing here, so the else branch
  // shows who is standing there. With no squad on a picker (the result
  // screen, the loading screen before a fight) the newest recorded fight's
  // LOG shows instead, named beside the picker so it never reads as live
  // ("No fight running" said nothing where the log
  // could). The round badge and the verdict then describe that named fight,
  // exactly as they do for one chosen from the picker.
  //
  // WHAT WAS SHOWN LAST decides: a fight that just
  // ended keeps its log up on the result screen; a squad that was on the
  // picker keeps its cards up through the loading screen and the village.
  // Only a page that has shown nothing yet falls back to the log.
  /** The last thing the Live view had on screen — a fight, or the picker's
   *  cards — held the way the last good frame is: the newest non-empty
   *  answer stands until the next one. */
  const lastShown = useLastGood<"fight" | "cards">(
    live?.in_battle ? "fight" : squadChamps.length ? "cards" : null,
  );
  // BETWEEN THE TRIES OF A RUN THE BOARD STAYS. A run
  // that retries leaves a fight, passes the game's picker and enters the next
  // within seconds, and following each of those faithfully rebuilt this
  // screen three times a try — board, then the picker's cards, then the board
  // again. While a run plays, the last fight's board holds until the next
  // one's arrives; the staging view is for a user deciding what to play.
  const runPlaying = battleRun != null && !battleRun.done;
  const stagingView =
    followingLive &&
    !live?.in_battle &&
    !runPlaying &&
    (squadChamps.length > 0 || (lastShown === "cards" && heldSquad != null));
  const liveSnap = followingLive
    ? live?.in_battle
      ? live
      : stagingView
        ? null
        : reviewSnap
    : reviewSnap;
  // Clicking a move detaches from live, and the reviewed frame is a FETCH:
  // `reviewSnap` reads null until it lands, which used to unmount the whole
  // board and repaint it a moment later (the flicker a user reported
  // as "clicking moves rebuilds the whole screen"). Holding the
  // last good snapshot keeps the geometry standing while the next one loads.
  // GEOMETRY ONLY, per useLastGood's contract: every fact below — who is in
  // battle, the totals, the outcome — reads the live value, never this one.
  const rawSnap = useLastGood(liveSnap);
  // THE BOARD AS THE PAGE SHOWS IT (`FightView`): in PvP an opponent stands
  // here as the game's own screen has her. Only the turn order reads the
  // board as it came (`rawSnap`).
  const moduleSet = useModuleSettings();
  const pvp = boardIsPvp(rawSnap);
  const shownNow = followingLive && live?.in_battle === true;
  const fightAt = useMemo(
    () => ({ pvp, startedMs: shownNow ? null : shownStartedMs || null, moduleSet }),
    [pvp, shownNow, shownStartedMs, moduleSet],
  );
  const snap = useMemo(
    () => (rawSnap ? providers.fightView.board(rawSnap, fightAt) : null),
    [rawSnap, fightAt],
  );
  const inBattle = live?.in_battle === true;
  // BEST PLAYS THE REST (`src/bestDrive.ts`): the brain on Turns, and what it
  // aims for — this sitting's, picked in its right-click menu.
  const bestDrive = useBestDrive();
  const [bestAim, setBestAim] = useState<BestDriveAim>(null);
  // IS A FIGHT ON SCREEN AT ALL — the one truth every FACT about "the fight
  // being shown" must read, because `effFight` and `snap` both survive when
  // there is none: `effFight` falls back to the newest recorded fight, and
  // `snap` holds the last frame for the anti-flicker (`useLastGood`).
  //
  // Following live on the staging view shows no fight — so its round, its
  // verdict and its setup are not ours to state. Each of those was reported
  // separately (the board would not go, then the
  // round/turn badge, then "the win/lost icon remains from the previous
  // battle"), which is what named this flag: one place to ask rather than
  // three sites to remember. (`liveSnap` above decides when the staging view
  // is up at all.)
  const showingFight = !followingLive || liveSnap != null;
  // THE BOARD HOLDS THROUGH A RUN. `showingFight` is a FACT (is a fight on
  // screen?) and goes false between the tries of a run: the fight is over,
  // the next has not begun, and no frame is loaded for the gap. The GEOMETRY
  // must not follow it there — that gap is where the screen fell back to the
  // plain cards and then rebuilt the board a second later, every try.
  // `snap` already holds the last good frame for exactly
  // this; the gate below reads it while a run plays. Every FACT about the
  // fight still reads `showingFight`, as the note above asks.
  const holdBoard = showingFight || (runPlaying && followingLive);
  /** THE FIGHT ON SCREEN, named by the SHARED namer so the bar and the list
   *  that picks a fight cannot spell one two ways. The recorder's own row
   *  answers before any digest is read: `stage_id` is derived exactly as the
   *  digest's is. It used to fall back to `opponent` — the enemy champion
   *  NAMES — so an arena fight was titled by its opponents. */
  const shownFightLabel = (() => {
    const meta = fights[effFight];
    return meta
      ? fightLabel(t, { stageId: meta.stage_id, enemies: meta.opponent ? [meta.opponent] : [] })
      : t("battle.fight");
  })();
  // The shown fight's DIGEST, for its turn-one setups: each portrait's hover
  // is her card as the fight began. Read again once
  // the builds land, which the first turns of a live fight may predate.
  const shownKey = fights[effFight]?.key ?? "";
  const digestKey = `${shownKey}|${snap?.setup?.builds?.length ? 1 : 0}`;
  const [digestOf, setDigest] = useKeyedResult<FightDigest>({ subjectOf: subjectOfEpochKey });
  useEffect(() => {
    if (!shownKey) return;
    let alive = true;
    void api
      .fightArchiveDigest(shownKey)
      .then((d) => alive && setDigest(digestKey, d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [digestKey, shownKey, setDigest]);
  const shownDigest = digestOf(digestKey);
  /** Which averages the shown fight's faces fall back to where its log
   *  kept no numbers on them: an arena's, else none (`noNumbers`). */
  const shownArena = useMemo(
    () => arenaOfPlace(shownDigest?.stageId ? placeOfStageId(shownDigest.stageId) : null),
    [shownDigest],
  );

  // Every team with someone on its field, as the fight sees it (`fieldTeam`),
  // in rail order — to name the one that FOUGHT the fight on screen.
  const fieldedTeams = useMemo(() => {
    if (!account) return [];
    const champById = champIndex(account.champions);
    return orderedTeamIds(account.teams).flatMap((id) => {
      const team = account.teams.teams[id];
      if (!team) return [];
      const l = fieldTeam(id, team, champById, heroOf, t);
      return l && l.slots.length ? [l] : [];
    });
  }, [account, heroOf, t]);
  /** Where the game's open picker is, as a place — the console's "here". */
  const pickerPlace = useMemo(
    () => (squadStage == null ? null : placeOfStageId(squadStage)),
    [squadStage],
  );
  /** How the TEAM IN THE GAME fights — the sitting's, nowhere stored until
   *  Save as team keeps it. Seeded from the boxes the game shows each time a
   *  picker opens (Super Raids ticked in the game,
   *  off here — a press would have unticked it); auto on until that read
   *  lands, the reason to play from here at all. */
  const [gameSwitches, setGameSwitches] = useState<FightSwitches>({ ...NO_SWITCHES, auto: true });
  useEffect(() => {
    if (squadStage == null) return;
    let alive = true;
    // Asked again while the picker gives no answer: its contexts come up a
    // beat after its stage id does, and one early read that failed left the
    // switches at their defaults — a run then wanted super raid OFF while
    // the game had it on, and flipped the box every fight.
    let tries = 0;
    let timer: number | undefined;
    const later = () => {
      if (alive && ++tries < SWITCH_SEED_TRIES)
        timer = window.setTimeout(ask, SWITCH_SEED_RETRY_MS);
    };
    const ask = () => {
      api
        .pickerSwitches()
        .then((sw) => {
          if (!alive) return;
          if (sw) setGameSwitches(sw);
          else later();
        })
        .catch(later);
    };
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- a bridge read, not a prop adjustment
    ask();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [squadStage]);
  /** The squad the game's picker holds, as a team the Run card can play
   *  as-is (a farm team saved only in the game). */
  const gameTeam = useMemo(
    () =>
      pickerPlace && squadChamps.length
        ? fieldGameSquad(squadChamps, pickerPlace, t("battleRun.gameTeam"), heroOf)
        : null,
    [pickerPlace, squadChamps, t, heroOf],
  );
  /** A team by id as the fight sees it — a stored team, or the one in the
   *  game. Null for a deleted team, and for the game's team once the picker
   *  no longer holds one. */
  const teamById = (id: string | null | undefined): FieldedTeam | null =>
    id == null
      ? null
      : id === GAME_TEAM_ID
        ? (gameTeam ?? (battleRun?.teamId === GAME_TEAM_ID ? battleRun.team : null))
        : (fieldedTeams.find((l) => l.id === id) ?? null);
  /** The fight on screen names the place — its own stage, not the staging
   *  squad's; the squad's stage answers before turn one, when there is no
   *  fight. */
  const shownFightStage = snap?.setup?.stage_id ?? shownStage ?? null;
  /** Whether a battle here is played ahead and searched for the best move
   *  (`MoveAdvisor`); the moves that landed are listed everywhere. */
  const shownPvp = pvp || stageIsPvp(shownFightStage);
  const advised = providers.moveAdvisor.offered(shownPvp);
  const estimated = providers.planReader.estimates(shownPvp);
  // Who leads each side. A Live Arena leader is the draft's: the arena log's
  // battle that holds the fight on screen names it (`leaderTest`).
  const [arenaLog] = useArenaLog(account?.accountId ?? null);
  const leads = useMemo(
    () =>
      leaderTest(
        shownFightStage,
        (shownKey && arenaLog.battles.find((b) => b.fights.some((f) => f.key === shownKey))) ||
          null,
      ),
    [shownFightStage, shownKey, arenaLog],
  );
  /** The cards under the staging view: the picker's squad while one is
   *  open, else the last run's team — the result screen replaces the picker
   *  when a fight ends, and the champions who fought are still the thing to
   *  look at (the cards vanished after a run). */
  const runChamps = useMemo(
    () => champsOf(battleRun?.team.slots.map((s) => s.hero_id) ?? []),
    [battleRun, champsOf],
  );
  // The cards and their heading are ONE choice, made once: two ternary
  // chains over the same predicates drifted into pairing the wrong heading
  // with the wrong cards as soon as a fourth source appeared.
  const { champs: shownChamps, heading: shownHeading } = useMemo((): {
    champs: typeof squadChamps;
    heading: I18nKey;
  } => {
    if (squadChamps.length) return { champs: squadChamps, heading: "teams.seedInGame" };
    if (lastShown === "cards" && heldSquad)
      return { champs: heldSquad.champs, heading: "battle.lastPicked" };
    return { champs: runChamps, heading: "battle.foughtWith" };
  }, [squadChamps, lastShown, heldSquad, runChamps]);
  // Their best skill against THAT enemy with the area folded in — the second
  // column's Damage. The roster-wide sweep cannot serve it (one enemy for the
  // whole roster is that column's point), so this asks for the squad alone:
  // a handful of champions per stage, not the roster. The first column is
  // the roster's own reading, as on every other card.
  const rosterDamage = useRosterDamage(account);
  const [hereDamageOf, setHereDamage] = useKeyedResult<Map<number, RosterDamageRow>>({
    subjectOf: subjectOfEpochKey,
  });
  const hereDamageKey =
    hereScenario && account
      ? `${account.accountId}:${JSON.stringify(hereScenario.damage.enemy)}:${shownChamps
          .map((c) => c.id)
          .join(",")}|${syncEpoch}`
      : null;
  useEffect(() => {
    if (hereDamageKey == null || hereScenario == null || account == null) return;
    let alive = true;
    void api
      .optimizerRosterDamage(
        account.accountId,
        hereScenario.damage as ScenarioConfig,
        resolvedContext(hereScenario, account),
        shownChamps.map((c) => c.id),
      )
      .then((r) => {
        // A preempted sweep is a partial answer; the cells stay blank until
        // the key moves and asks again.
        if (alive && r.complete)
          setHereDamage(hereDamageKey, new Map(r.rows.map((row) => [row.championId, row])));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // The key already names everything the sweep reads (`account` changes
    // identity on every tag write, `hereScenario` on every config save).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hereDamageKey, setHereDamage]);
  const hereDamage = hereDamageKey == null ? null : hereDamageOf(hereDamageKey);
  /** One champion's SECOND stat column — what this place makes of her.
   *
   *  ONE definition, read by both the cards on screen and the picture's own
   *  stage (`cardShot`). Spelled twice, the two drift the moment either gains
   *  a field, and a picture that disagreed with the card it copies is the one
   *  thing the shared renderer exists to prevent. Per champion, because a
   *  percent track is a share of HER OWN base sheet — one shared addend array
   *  would give the whole squad the first champion's numbers. */
  const hereOf = (c: UiChampion): React.ComponentProps<typeof ChampCard>["here"] =>
    hereScenario && {
      plus: contextSheetBonus(hereCtx, c.base),
      ignoreDef: contextIgnoreDef(hereCtx),
      enemy: hereScenario.damage.enemy,
      damage: hereDamage == null ? undefined : (hereDamage.get(c.id) ?? null),
    };
  // A finished run stays (its decisions under the moves) but no longer plays.
  const running = battleRun != null && !battleRun.done;
  // Who fought and what was decided: the LIVE run while it is playing, the
  // RECORDING otherwise. This page is a VIEWER: a run
  // is started from the team's own Play on the Teams page, so nothing here
  // picks a team — the team on screen is always the one whose fight is shown. A fight opened from the archive used to show neither
  // — the reasoning died with the run that produced it (BACKLOG B0 b+i). The
  // live run wins while it plays, because its map is a turn fresher than the
  // tag that follows it.
  const fightMeta = fights[effFight];
  // A recorded fight's lines are read apart from the polled fight list
  // (`recorderDecisions`), once per fight — and again when the run that
  // tagged it ends, which is when its map is whole.
  // The live run's map is keyed by turn alone, so it belongs to ONE fight:
  // the try in play. An older fight picked while the run plays — or the
  // previous try's, still last until the recorder opens the new one — reads
  // its own recorded lines, or a later fight's turn 2 lands on its turn 2.
  const liveDecisions =
    running && showingLiveFight && fightIsSince(shownStartedMs, battleRun?.tryStartedMs);
  const [decisionsOf, setDecisionsFor] = useKeyedResult<Decisions>();
  const decisionsKey = `${shownStartedMs}:${liveDecisions}`;
  const hasFight = fightMeta != null;
  useEffect(() => {
    if (liveDecisions || !hasFight) return;
    let alive = true;
    api
      .recorderDecisions(effFight)
      .then((d) => alive && setDecisionsFor(decisionsKey, d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [liveDecisions, hasFight, effFight, decisionsKey, setDecisionsFor]);
  const decisions = liveDecisions
    ? battleRun?.decisions
    : fightMeta
      ? (decisionsOf(decisionsKey) ?? undefined)
      : battleRun?.decisions;
  // The live run's team may be the one in the game; a RECORD tagged with
  // that id names nobody — whoever stood on the picker then is not kept.
  const foughtTeam = running
    ? teamById(battleRun?.teamId)
    : (fieldedTeams.find((l) => l.id === fightMeta?.team_id) ?? null);
  /** The team SUBJECT — what the Run card plays. The team in the game while
   *  the picker holds one, else nobody until the user picks; a run that
   *  started carries its team here so Play again and the card agree. */
  const [pickedTeamId, setPickedTeamId] = useSessionState<string | null>(
    "battle:pickedTeam",
    () => null,
  );
  /** Whether the subject dialog is up — the ONE door to what will be played. */
  const [pickingSubject, setPickingSubject] = useState(false);
  /** AN UNNAMED SQUAD AS A TEAM AT A PLACE — through the ONE builder the
   *  game's own squad already goes through (`fieldGameSquad`): a slot carries
   *  the type id AND the copy's hero id, which is what lets a squad hold the
   *  same champion twice.
   *
   *  CLIPPED to what the place fields. A stored team's `order` includes its
   *  bench, and Go there hands that whole list over: a Hydra team carried to
   *  a five-champion stage pressed rows the game then refuses. The run path
   *  asks the same question (`fieldSize`, in `state.tsx`). */
  const fieldAdHoc = useCallback(
    (ids: readonly number[], at: FightPlace | null, name: string): FieldedTeam | null => {
      const champs = at == null ? [] : champsOf(ids).slice(0, fieldSize(at));
      return at != null && champs.length ? fieldGameSquad(champs, at, name, heroOf) : null;
    },
    [champsOf, heroOf],
  );
  /** PUT A SQUAD ON THE GAME'S PICKER, if one is open — what Pick does beyond
   *  naming the subject.
   *
   *  A WRITE into the live account, and conditional on purpose: with no
   *  picker open there is nothing to field and the subject is simply named.
   *  `picker_select` refuses without an open picker, so that is asked of it
   *  rather than probed for first. Quiet on failure — the squad the game ends
   *  up holding is polled back by `useLiveSquad` either way, so a refusal
   *  shows itself rather than needing to be announced.
   *
   *  Champions, never the team: `fieldTeam` clips to the team's OWN place,
   *  and the picker's place is where this is going. */
  const fieldInGame = useCallback((slots: readonly FieldSlot[]) => {
    if (slots.length) void api.pickerSelect(slotTriples(slots)).catch(() => null);
  }, []);
  /** SHOW a past fight in the viewer, by its key. The recorder is a turn
   *  behind a fight loaded from the archive — the index answers for ITS list
   *  — so the list is re-read and the pin taken from the fresh one.
   *
   *  A plain function, not a `useCallback`: `setReviewRow` below is itself
   *  rebuilt every render, so memoizing this would only hide that in a
   *  dependency list nobody can keep honest. */
  const viewArchived = (key: string) => {
    void api
      .fightArchiveOpen(key)
      .then((index) =>
        api.recorderFights().then((fs) => {
          setFights(fs);
          setFightPick(fs[index]?.started_ms ?? null);
          setReviewRow(null);
        }),
      )
      // A fight pruned between the list and the press: the viewer stays on
      // what it showed. Not an unhandled rejection, which is what it was.
      .catch(() => null);
  };
  /** THE UNNAMED TEAM — champions ticked in the subject dialog, or the squad
   *  a past battle seeded. Battle had no such thing: its only nameless team
   *  was the game's own picked squad, which cannot be built from this side,
   *  so "play these five" meant saving a team first.
   *
   *  Members, not a team: the place and the switches are the sitting's, and
   *  they move while this stands. `adHocTeam` assembles it where it is read. */
  const [adHocMembers, setAdHocMembers] = useSessionState<number[]>("battle:adHoc", () => []);
  /** Those champions BECOME the subject — ticked in the dialog, or seeded by a
   *  past battle; both are the same write. */
  const takeAdHoc = (ids: number[], fieldNow: boolean) => {
    setPickedTeamId(null);
    setAdHocMembers(ids);
    if (fieldNow) fieldInGame(fieldAdHoc(ids, pickerPlace, "")?.slots ?? []);
  };
  /** Those members as a team the Run card can play — the same shape, and the
   *  same builder, the game's own squad goes through. Null without a place
   *  to fight: a team fights somewhere, and nothing here can invent it. */
  const adHocTeam = useMemo(() => {
    // WHERE IT FIGHTS: the picker the game has open, else the stage on
    // screen — the same rule "Save as team" uses (`shotPlace`), because it
    // answers the same question about the same champions. Null when neither
    // knows: a team fights somewhere, and nothing here can invent it.
    const where = pickerPlace ?? (shownStage == null ? null : placeOfStageId(shownStage));
    return fieldAdHoc(adHocMembers, where, t("teamMode.adHocTeam"));
  }, [adHocMembers, pickerPlace, shownStage, fieldAdHoc, t]);
  // The unnamed team WINS while it stands: it is the most recent thing the
  // user said about what to play, and it is cleared the moment they pick
  // something else.
  //
  // THE SQUAD IN THE GAME IS A SAVED TEAM when it is one (`teamForSquad`):
  // the same champions at this stage play that team's plan without being
  // named first. It stands where the nameless game team would, so anything
  // the user DID say — a pick, an unnamed squad, a run — still wins.
  //
  // It fights HERE: a team saved for another stage of this region is carried
  // to the one on screen, so Play never walks the game away from the stage
  // the user just opened by hand.
  //
  // THE RUNNING BATTLE'S SQUAD IS A SAVED TEAM TOO:
  // coming to this page mid-fight matched nobody, since the match read only
  // the picker, and with no team the page played ahead by Auto where the
  // Battle plan tab played the plan. With no picker open, the champions are
  // the LIVE board's, at the live stage. The copies are the squad last held
  // on the picker when its champions are all on the board — the squad that
  // walked into this battle, so its saved gear still breaks a tie — else
  // the board's champion types alone (`fightIsTeams` matches those too).
  /** Shared by both matches: the saved team these champions are, here. */
  const teamAt = useCallback(
    (
      squad: readonly { id: number; typeId: number; equipped?: Record<string, number> }[],
      place: FightPlace | null,
    ): FieldedTeam | null => {
      // How many of a team's SAVED pieces the squad is wearing right now —
      // what tells two teams of the same champions apart.
      const gearFit = (teamId: string) =>
        squad.reduce((n, c) => {
          const saved = account?.teams.teams[teamId]?.entries[String(c.id)]?.gear ?? {};
          return n + Object.entries(saved).filter(([slot, id]) => c.equipped?.[slot] === id).length;
        }, 0);
      const team = teamForSquad(
        fieldedTeams,
        squad.map((c) => ({ heroId: c.id, typeId: c.typeId })),
        place,
        gearFit,
      );
      return team && place ? { ...team, place } : null;
    },
    [fieldedTeams, account],
  );
  const matchedTeam = useMemo(
    () => (squadChamps.length ? teamAt(squadChamps, pickerPlace) : null),
    [teamAt, squadChamps, pickerPlace],
  );
  // Keyed on what the board's squad IS, never on the poll's fresh object:
  // the match would otherwise be rebuilt, and every reader re-rendered,
  // once a second.
  const liveOurs = live?.in_battle ? live.teams.find((tm) => tm.is_player)?.units : undefined;
  /** A BATTLE BY HAND: one the game fights that no
   *  run of ours plays. The Run card is about it then — its champions, its
   *  place — and its Team list offers only the teams fighting it. */
  const handFight = inBattle && online && !running;
  const handBoard = (liveOurs ?? []).map((u) => ({
    typeId: u.type_id,
    name: u.name ?? "",
    id: u.inventory_hero_id || undefined,
  }));
  // By the champions the team fields, placed somewhere or not — the same
  // test as the Run card's Join, so a team listed here can join.
  const handTeamIds = handFight
    ? fieldedTeams
        .filter((l) =>
          teamOnBoard(
            l.slots,
            handBoard.map((b) => b.typeId),
          ),
        )
        .map((l) => l.id)
    : [];
  const [handMenuAt, setHandMenuAt] = useState<HTMLElement | null>(null);
  /** The past-battle list's anchor, beside ◀ ▶. */
  const [pastAt, setPastAt] = useState<HTMLElement | null>(null);
  const nowMs = useNowMs();
  const liveSquadKey =
    liveOurs && live?.setup
      ? `${live.setup.stage_id}|${liveOurs.map((u) => u.type_id).join(",")}`
      : "";
  /** The key read back: one object per squad, for the memos below. */
  const liveSquad = useMemo(() => {
    if (!liveSquadKey) return null;
    const [stage, types] = liveSquadKey.split("|");
    return { stage: Number(stage), onBoard: types.split(",").map(Number) };
  }, [liveSquadKey]);
  const battleMatch = useMemo(() => {
    if (squadChamps.length || !liveSquad) return null;
    const { stage, onBoard } = liveSquad;
    const place = placeOfStageId(stage);
    const held = heldSquad?.champs ?? [];
    // Held at THIS stage, so it is the squad that walked into this battle,
    // never one picked for an earlier one.
    const heldIsThem =
      held.length > 0 &&
      heldSquad?.stage === stage &&
      held.every((c) => onBoard.some((typeId) => sameChamp(typeId, c.typeId)));
    return heldIsThem
      ? teamAt(held, place)
      : teamAt(
          onBoard.map((typeId) => ({ id: 0, typeId })),
          place,
        );
  }, [teamAt, squadChamps, liveSquad, heldSquad]);
  // Held for the rest of THIS battle: a champion's summon joining the board
  // is one more unit, and the type match would let the team go mid-fight —
  // and with it the plan the play-ahead plays.
  // One object per match: `useLastGood` takes in any value that is not the
  // one it holds, so a fresh literal here set state on every render.
  const matchHere = useMemo(
    () => (battleMatch ? { fight: shownStartedMs, team: battleMatch } : null),
    [battleMatch, shownStartedMs],
  );
  const heldMatch = useLastGood(matchHere);
  const battleTeam =
    battleMatch ?? (liveSquad && heldMatch?.fight === shownStartedMs ? heldMatch.team : null);
  // A RUN THAT PLAYS IS THE SUBJECT, over a pick made here before it began:
  // a routine starts its legs from another screen, and the page's last pick
  // asked for another plan's play-ahead than the run's — the list stayed
  // empty while the run played its own.
  const runTeam = running ? (teamById(battleRun?.teamId) ?? battleRun?.team ?? null) : null;
  // THE ANSWER lives in the one store (src/playAheadStore.ts), shared with
  // the Battle plan tab's card and a play-ahead battle's guard: there is one
  // shadow, and an answer one of them was given serves the others.
  const ahead = usePlayAheadStore();
  // THE TEAM THIS BATTLE IS PRE-PLAYED BY, over one guessed from its
  // champions: two saved teams of the same ones fit it alike, and the page
  // pre-played the battle again by the other's plan.
  const aheadOfFight =
    ahead.asking?.q.fight === shownStartedMs
      ? ahead.asking.q
      : ahead.answers.find((a) => a.fight === shownStartedMs);
  const prePlayedKey = aheadOfFight?.planKey;
  const prePlayedTeam = useMemo(() => {
    if (!prePlayedKey || !liveSquad) return null;
    return (
      fieldedTeams.find(
        (l) => isPlanOfTeam(prePlayedKey, l.id) && teamOnBoard(l.slots, liveSquad.onBoard),
      ) ?? null
    );
  }, [prePlayedKey, liveSquad, fieldedTeams]);
  const subjectTeam =
    runTeam ??
    (pickedTeamId == null ? adHocTeam : null) ??
    teamById(pickedTeamId ?? battleRun?.teamId) ??
    prePlayedTeam ??
    matchedTeam ??
    battleTeam ??
    gameTeam;
  /** A TEAM PICKED HERE THAT IS NOT THE ONE FIGHTING:
   *  every other subject comes from the battle's own champions, but a pick
   *  made before this battle stands until changed — and its plan names
   *  champions the battle does not have, so the turns played ahead by it say
   *  nothing. It fits when every champion of ours on the board is one of
   *  its own, reserves included. Judged once a battle, as the match is held
   *  (`heldMatch`): a summon joining later is one more unit, never a miss. */
  const pickedKey =
    !runTeam && pickedTeamId && subjectTeam?.id === pickedTeamId && liveOurs?.length
      ? `${shownStartedMs}|${pickedTeamId}`
      : null;
  const [pickedFit, setPickedFit] = useState<{ key: string; fits: boolean } | null>(null);
  // Adjusted while rendering, as `useLastGood` holds a value: the first look
  // at this battle with this team is the one kept.
  if (pickedKey && subjectTeam && liveOurs && pickedFit?.key !== pickedKey) {
    setPickedFit({
      key: pickedKey,
      fits: heldByTeam(
        liveOurs.map((u) => u.type_id),
        [...subjectTeam.slots, ...subjectTeam.bench],
      ),
    });
  }
  const pickedMisfits = pickedKey != null && pickedFit?.key === pickedKey && !pickedFit.fits;
  /** The open picker holds a champion the subject Play fields does not —
   *  said on the Run card, since Play here would put the team in their
   *  place. Some of the team's own, or nobody, replaces nothing: no word. */
  const pickerDiffers = (() => {
    if (!squadIds || !subjectTeam || subjectTeam.id === GAME_TEAM_ID) return false;
    return !heldByTeam(
      squadChamps.map((c) => c.typeId),
      subjectTeam.slots,
    );
  })();
  /** EQUIP TEAM on the Run card: the subject's SAVED team, and those of the
   *  champions Play may field who wear other gear than it saved — the
   *  members Equip would move a piece onto. A place with a POOL (Grim
   *  Forest, Live Arena) picks its field from the whole team at fight time,
   *  so every member counts there; elsewhere only the fielded slots do. A
   *  subject with no saved team behind it (the game's squad, the unnamed
   *  one) has nothing to put back. */
  const savedSubject = subjectTeam ? account?.teams.teams[subjectTeam.id] : undefined;
  const pieceById = useMemo(() => pieceIndex(account?.pieces ?? []), [account?.pieces]);
  const equipIds = (() => {
    if (!savedSubject || !subjectTeam) return [];
    const pooled = subjectTeam.place != null && poolSize(subjectTeam.place) > 0;
    const ids = pooled ? savedSubject.order : subjectTeam.slots.map((s) => s.hero_id);
    return driftedMembers(savedSubject, champsOf(ids), pieceById);
  })();
  /** The members the open equip dialog moves; null = no dialog. */
  const [equipping, setEquipping] = useState<number[] | null>(null);
  /** WHAT THE NAME BEING TYPED WILL BE GIVEN TO. Null = no dialog up.
   *
   *  Two things can be kept: the champions on SCREEN (the live squad's row),
   *  or a PAST BATTLE's squad with the build it wore and the stage it ran on.
   *  One naming step for both, holding what it is naming — a second dialog
   *  would be the same question asked twice. */
  const [namingTeam, setNamingTeam] = useState<
    { kind: "screen" } | { kind: "fight"; pick: FightSeedPick } | null
  >(null);
  /** Where the champions on screen fight: the picker's place while one is
   *  open, else the held squad's stage — and a team needs one. */
  const shotPlace = gameTeam?.place ?? (shownStage == null ? null : placeOfStageId(shownStage));
  const saveAsTeamReason = !shownChamps.length
    ? t("battleRun.noTeamsDetail", { page: t("nav.teams") })
    : shotPlace == null
      ? t("battleRun.saveAsTeamNoPlace")
      : null;
  /** KEEP A SQUAD as a team, then make it the subject. ONE door for both
   *  things this screen can keep (`teamsWithKeptSquad` builds, gears and aims
   *  it the way every other screen's "Save as team" does):
   *
   *   - the champions ON SCREEN (the cards, never the game's picker, which
   *     may be closed), at their place, with these switches;
   *   - a PAST BATTLE: who fought, the build each wore THAT DAY
   *     (`FightSeedPick.gear`, keyed by roster id exactly as `Team.entries`
   *     is) and the stage it ran on. */
  const keepAsTeam = async (
    name: string,
    what: NonNullable<typeof namingTeam>,
    group: string | null = null,
  ) => {
    if (!account) return;
    if (what.kind === "screen" && !shotPlace) return;
    const kept = await teamsWithKeptSquad(
      account,
      name,
      what.kind === "screen"
        ? { members: shownChamps.map((c) => c.id), place: shotPlace, group }
        : {
            members: what.pick.members.map((m) => m.heroId),
            place: placeOfStageId(what.pick.stageId),
            gear: what.pick.gear,
            fightKey: what.pick.key,
            group,
          },
      config,
      heroOf,
    );
    if (!kept) return;
    saveTeams(kept.teams);
    setPickedTeamId(kept.id);
  };
  const activePlan: TeamPlan | null = useMemo(
    () => (running && foughtTeam && foughtTeam.plan.length ? teamPlanOf(foughtTeam) : null),
    [running, foughtTeam],
  );

  // What the fight has done per unit, up to the board shown — and, once the
  // result screen has been read, the game's OWN per-champion numbers at the
  // end (exact where the move list's credits are derived).
  const landedUpTo = useMemo(() => rowsUpTo(history, displayedRow), [history, displayedRow]);
  const totals = useMemo(() => moveTotals(landedUpTo), [landedUpTo]);
  const fightOver = showingFight && !(inBattle && showingLiveFight);
  const atEnd = history.length > 0 && reviewRow == null && fightOver;
  const gameTotals = useMemo(() => {
    const finalTable = fights[effFight]?.result ?? [];
    if (!atEnd || finalTable.length === 0 || !snap) return null;
    const out = new Map<string, Totals>();
    const used = new Set<number>();
    for (const u of snap.teams.flatMap((tm) => tm.units)) {
      const at = finalTable.findIndex(
        (r, i) => !used.has(i) && sameChamp(r.base_type_id, u.type_id),
      );
      if (at < 0) continue;
      used.add(at);
      const r = finalTable[at];
      out.set(unitTotalsKey(u), { dealt: r.dealt, healed: r.healed, taken: r.taken });
    }
    return out;
  }, [atEnd, fights, effFight, snap]);
  // The corpus text behind every skill icon on the board.
  const skillIds = useMemo(
    () =>
      snap
        ? [
            ...new Set(
              snap.teams.flatMap((tm) => tm.units.flatMap((u) => u.skills.map((s) => s.type_id))),
            ),
          ]
        : [],
    [snap],
  );
  const skillText = useSkillTexts(skillIds);

  // Browser-style <a download> does nothing in the Tauri webview (no download
  // manager) — exports go through save_export into Downloads\Rüstmeister instead.
  const exportJson = async () => {
    const f = fights[effFight];
    // The file holds every number of both sides.
    if (!providers.fightView.numbers({ pvp, startedMs: f?.started_ms })) {
      setExportNote({ ok: false, text: t("battle.exportNotYet") });
      return;
    }
    setExportNote(null);
    try {
      const json = await api.recorderExport(effFight);
      const name = `replay-${exportFileSlug(f?.opponent || "fight")}-${effFight + 1}.json`;
      setExportNote({
        ok: true,
        text: t("battle.exportSaved", { path: await api.saveTextExport(name, json) }),
      });
    } catch (err) {
      setExportNote({
        ok: false,
        text: t("battle.exportFailed", { error: uiMsgFromError(t, err) }),
      });
    }
  };

  const importFight = async (file: File) => {
    try {
      // An account file holds its battles packed, as the archive keeps them.
      const idx = file.name.endsWith(".zst")
        ? await api.recorderImport(bytesToBase64(new Uint8Array(await file.arrayBuffer())), true)
        : await api.recorderImport(await file.text());
      // The index answers for the recorder's list, not the one this page last
      // polled, so the list is re-read and the fight pinned by its start time.
      const fs = await api.recorderFights();
      setFights(fs);
      setFightPick(fs[idx]?.started_ms ?? null);
      setReviewRow(null);
      setExportNote(null);
    } catch (err) {
      setExportNote({ ok: false, text: uiMsgFromError(t, err) });
    }
  };

  const giveUp = async () => {
    const ok = await confirm({
      title: t("battle.giveUpTitle"),
      detail: t("battle.giveUpDetail"),
      action: t("battle.giveUp"),
    });
    if (!ok) return;
    try {
      const rep = await api.battleGiveUp();
      setExportNote({ ok: rep.ended, text: rep.ended ? t("battle.gaveUp") : uiMsg(t, rep.detail) });
    } catch (e) {
      setExportNote({ ok: false, text: uiMsgFromError(t, e) });
    }
  };

  /** STOP of a battle no run of ours plays — the Run card's, as a run's. */
  const stopFight = async (how?: { closeGame?: boolean }) => {
    try {
      await leaveBattle(how?.closeGame);
    } catch (e) {
      setExportNote({
        ok: false,
        text: t("battleRun.stopFailed", { detail: uiMsgFromError(t, e) }),
      });
    }
  };

  /** The moves pane, so picking a row can put focus on it — see `showTurn`. */
  const movesPaneRef = useRef<HTMLDivElement | null>(null);

  /** Shows one move row's board (detaching from live).
   *
   *  It also FOCUSES the moves pane, which is what makes the arrow keys work
   *  after clicking a row. Doing it here rather than from a `mousedown` on the
   *  pane is not a style choice: every row sits inside an `IconLabel` (a MUI
   *  Tooltip), which stops the mousedown from reaching the pane at all, so a
   *  handler there never ran — `document.activeElement` stayed on `<body>`
   *  through a `preventDefault` + `focus()` pair that looked obviously
   *  correct. The row's own click is the one event that is guaranteed to
   *  fire, so the focus call rides with it.
   *
   *  It holds a ROW, never a fight: pinning `fightSel` here outlived the
   *  fight, so the next battle was fought behind the finished fight's move
   *  list. `effFight` follows the recorder's newest
   *  fight on its own, and the row is dropped when a fight is appended. */
  const showTurn = (row: number, toggles = false) => {
    // A second click on the turn shown lets it go — back to Live on the
    // fight being fought, as the Live press does.
    // Only a click: an arrow at the list's end reaches the same row.
    if (toggles && row === reviewRow) {
      if (showingLiveFight) setFightPick(null);
      setReviewRow(null);
      setAheadPick(null);
      return;
    }
    // Past the last row is the end, which is what no pick shows.
    setReviewRow(row >= history.length ? null : Math.max(0, row));
    // A landed turn is the way back from a board played ahead too.
    setAheadPick(null);
    movesPaneRef.current?.focus();
  };

  /** Shows another recorded FIGHT, at its end.
   *
   *  `reviewRow` is cleared rather than carried across: row 40 of a 60-row
   *  fight is nothing in a 3-row one, and the rows for the new fight are
   *  a fetch away — so the row is left to `displayedRow`'s own default (the
   *  end of whatever arrives) instead of pointing at a row that may not
   *  exist. */
  const showFight = (index: number) => {
    selectFight(Math.max(0, Math.min(fights.length - 1, index)));
    setReviewRow(null);
  };

  const orderedTeams = snap ? teamsOursFirst(snap.teams) : [];

  const allUnitsFlat = snap ? snap.teams.flatMap((tm) => tm.units) : [];
  // Who still stands on each side: spent summons and fallen Hydra heads leave.
  const standing = useStandingFilter(snap);
  const engineActor = activeUnit(snap);
  const inTurn = rawSnap && !engineActor ? turnOrder(rawSnap.teams)[0] : undefined;
  const nextActor =
    engineActor ?? (inTurn && providers.fightView.unit(inTurn.unit, inTurn.isPlayer, fightAt));
  const unitKeyOf = (teamIdx: number, u: BattleUnit) => `${teamIdx}:${u.slot}`;
  const allUnits = entriesOf(orderedTeams);
  const selectedEntry =
    allUnits.find((x) => unitKeyOf(x.team, x.unit) === selected) ??
    allUnits.find((x) => x.unit === nextActor) ??
    allUnits[0];

  // The ACTING champion's per-skill damage onto each living opponent, on
  // the enemy portraits' hover — on our side only, and whatever is selected:
  // the game's own answer can only be asked for
  // her, so no other champion's numbers stand beside it as a guess.
  // Keyed by the attacker + the exact living opponents it was computed for, so
  // a new turn or a changed board reads "no numbers" in the same render
  // rather than briefly showing the previous attacker's damage.
  const ourSide = orderedTeams.find((tm) => tm.is_player)?.index;
  const actorEntry = allUnits.find((x) => x.unit === nextActor && x.team === ourSide);
  const [computedDmg, setComputedDmg] = useState<{
    key: string;
    map: Map<string, IncomingDmg[]>;
  } | null>(null);
  const dmgKey = (() => {
    const attacker = actorEntry?.unit;
    const targets = targetsOf(orderedTeams, actorEntry?.team);
    if (!attacker || targets.length === 0) return null;
    return `${cardKey(attacker)}:${targets.map(cardKey).join(",")}`;
  })();
  const boardDmg = computedDmg?.key === dmgKey ? computedDmg.map : null;
  // ONE VIEW OF THE FUTURE PER FIGHT: the team on
  // screen is played ahead as the Battle plan tab plays it (`teamQuestion`),
  // so both show one answer. With no team on screen, the page shows what was
  // already played ahead for this fight, by whatever plan played it, and
  // plays THAT on — it asks the game alone only where nothing was asked.
  const fightAsked = subjectTeam == null ? (aheadOfFight ?? null) : null;
  // Memoized on its source: the poll re-renders this page often, and the key
  // serializes the whole plan.
  const {
    plan: aheadPlan,
    planKey,
    aim: aheadAim,
  } = useMemo(
    () =>
      subjectTeam
        ? teamQuestion(subjectTeam)
        : (fightAsked ?? { plan: null, planKey: "", aim: undefined }),
    [subjectTeam, fightAsked],
  );
  // THE MOVES THAT FOLLOW: a shadow of the fight plays the next turns as the
  // game itself would — its AI for the enemy, its Auto for ours — again each
  // time the record grows. "Try" plays a move of the acting unit's first
  // instead, when that unit is ours; the pick lives for that unit's move.
  //
  // THE PLAY-AHEAD FOLLOWS THE LIVE BATTLE, whatever turn the board shows:
  // a landed move clicked is a look back, and it
  // once took the whole play-ahead off the list and left the press dead
  // until Live was found in the page's head. Only ANOTHER battle on screen
  // detaches it, and then Go brings the live one back (`askNow`).
  const previewKey =
    fightSel == null && live?.in_battle
      ? `${shownStartedMs}:${recordMoves}:${live.current_turn}:${live.active_hero_owner_id}-${live.active_hero_id}`
      : null;
  // THE TEAMS PAGE FOLLOWS THIS PAGE: the saved team
  // the live battle is played as here is the one it opens on, once per
  // battle — no button to jump between the two screens.
  const fightTeamId =
    previewKey && subjectTeam && account?.teams.teams[subjectTeam.id] ? subjectTeam.id : null;
  // A note for the Teams page, never read here: no state, no re-render.
  useEffect(() => {
    if (fightTeamId) {
      putSessionState<BattleFightTeam>(BATTLE_FIGHT_TEAM_KEY, {
        teamId: fightTeamId,
        fight: shownStartedMs,
      });
    }
  }, [fightTeamId, shownStartedMs]);
  // Whether the moves that follow play on their own after each turn, or
  // only when asked (the play button); and how far ahead — the battle's end,
  // the fight's own cap once an answer has named it.
  const {
    reach: turnsAhead,
    each: previewEach,
    setEach: setPreviewEach,
    controls: aheadControls,
  } = useAheadSettings();
  // A PLAY-AHEAD BATTLE SWITCHES "PLAY AHEAD AFTER EACH TURN" OFF as it
  // starts. The run plays its battle ahead ONCE a try
  // and then follows the plan; this switch is a second asker on the same
  // second engine, playing ahead again after every turn that differed — load
  // on the game the run has no use for. Once per run, so it stays the user's
  // to switch back on; the play button still asks as it always did.
  const runAhead = runPlaysAhead(battleRun);
  const aheadRunStarted = runAhead ? (battleRun?.startedMs ?? null) : null;
  const eachOffForRunRef = useRef<number | null>(null);
  useEffect(() => {
    if (aheadRunStarted == null || eachOffForRunRef.current === aheadRunStarted) return;
    eachOffForRunRef.current = aheadRunStarted;
    setPreviewEach(false);
  }, [aheadRunStarted, setPreviewEach]);
  // A PRESS AT ONE BOARD (`askedNow`): Go continuing a stopped play-ahead,
  // or "again from the start" (`fresh`). A fresh play-ahead is otherwise the
  // every-turn switch's to ask, which Go switches on.
  const [asked, setAsked] = useSessionState<{ key: string; n: number; fresh: boolean } | null>(
    "battle:asked",
    () => null,
  );
  const askedNow = asked?.key === previewKey ? asked.n : 0;
  const freshNow = askedNow > 0 && asked?.fresh === true;
  const askNow = (fresh = false) => {
    // Another battle on screen: Go brings the live one back, and the
    // switch it turns on plays ahead there.
    if (!previewKey) {
      setFightPick(null);
      setReviewRow(null);
      return;
    }
    if (fresh || pausedStands) setAsked({ key: previewKey, n: askedNow + 1, fresh });
  };
  // Nothing is played ahead where the app does not offer it (`MoveAdvisor`):
  // the roll-out feeds the move list and nothing else. The switch stays on
  // underneath.
  // What THIS PAGE asks for itself: the every-turn switch, the play button. A play-ahead battle's moves played ahead are the run's — shown here all
  // the same (`runAhead`), but never asked for by this page on its account.
  const ownAsk = previewEach || askedNow > 0;
  // DURING A RUN, ONLY THIS TRY'S PLAY-AHEAD. For a moment after a restart
  // the recorder still shows the PREVIOUS try's fight, and a play-ahead is
  // found by the recorder's fight — so the last try's moves played ahead came up
  // over the new fight and were gone again a second later
  // ("a few play-ahead moves land, no idea where they come
  // from"). Until the recorder has opened the fight that began with this try,
  // the card shows no moves played ahead at all. The slack is the two clocks': the
  // recorder stamps on the backend's, the try on the webview's.
  const tryBegan = runPlaying ? (battleRun?.tryStartedMs ?? null) : null;
  const fightIsThisTrys = fightIsSince(shownStartedMs, tryBegan);
  // WHAT IS HELD OR PLAYING FOR THIS BATTLE AND PLAN IS SHOWN, whoever asked
  // for it: the Battle plan tab, a press here before
  // the page was left. It once took a press made on THIS page since it
  // mounted, so a round trip to the tab emptied the list.
  const inFlight = ahead.asking;
  const plansAsk = asksPlan(inFlight, planKey) && inFlight?.q.fight === shownStartedMs;
  const planHeld = answerFor(ahead, planKey)?.fight === shownStartedMs;
  const rolloutKey =
    previewKey && advised && fightIsThisTrys && (ownAsk || runAhead || planHeld || plansAsk)
      ? `${previewKey}|${turnsAhead}|${askedNow}|${planKey}`
      : null;
  const rollout = answerFor(ahead, planKey);
  // One exact row per engine record: until the list has caught up with the
  // record, nothing is asked — the answer would be judged against rows the
  // list cannot yet show. A recording without the hook has neither.
  const exactRows = useMemo(() => history.filter((e) => e.exact), [history]);
  const askKey = rolloutKey && ownAsk && exactRows.length >= recordMoves ? rolloutKey : null;
  // An answer as it stands against the record NOW (`carry`): asked the same
  // way of the answer that is carried and of the pause Play would continue.
  const standsNow = useCallback(
    (answer: Answer) =>
      carry(answer, {
        fight: shownStartedMs,
        recordMoves,
        history,
      }),
    [shownStartedMs, recordMoves, history],
  );
  // THE ANSWER FOR THE CURRENT KEY, derived from the last one (`carry`):
  // the moves that LANDED AS PLAYED AHEAD are dropped off its front instead of
  // asking again. A fight on Auto is this on every turn; one in manual is
  // this whenever the pick was what the list said. A key that moved without
  // the record (the board's turn, whose turn it is) keeps the answer whole.
  // Asked afresh ONLY when a move differed from what was said, when the
  // play button asks, or once every row said has landed with the
  // fight still going. Not "once half are left": that re-asked a play-ahead that
  // held, for nothing, and the list blinked on every other turn.
  const carried = useMemo((): ShadowRollout | null => {
    if (!rolloutKey || !rollout?.data) return null;
    if (rollout.key === rolloutKey) return rollout.data;
    const asks = { fight: shownStartedMs, planKey, reach: turnsAhead };
    if (askedNow > 0 || !covers(rollout, asks)) return null;
    return standsNow(rollout);
  }, [rolloutKey, rollout, shownStartedMs, planKey, turnsAhead, askedNow, standsNow]);
  // Whether a held answer that could be CONTINUED still stands for this
  // battle and plan: the moves that landed since are the ones it said.
  const rolloutStands = useMemo(() => {
    if (!rollout) return false;
    if (!isPaused(rollout) && !reachGrows(rollout, turnsAhead)) return false;
    if (rollout.fight !== shownStartedMs || rollout.planKey !== planKey) return false;
    return standsNow(rollout) != null;
  }, [rollout, turnsAhead, shownStartedMs, planKey, standsNow]);
  // A STOPPED play-ahead is a pause: while it stands, Play continues it
  // from where it stood instead of playing it again.
  const pausedStands = rolloutStands && isPaused(rollout);
  // A REACH GROWN FURTHER — the fight's own cap read past the usual one —
  // CONTINUES the play-ahead that stopped at the old one,
  // while it still stands; never plays it again from the start.
  const reachStands = rolloutStands && reachGrows(rollout, turnsAhead);
  // A LIST THAT RAN OUT AS SAID plays on from its own shadow, one move per
  // move that landed, rather than again from the record.
  const topsUp =
    rollout?.planKey === planKey &&
    runsOutAsSaid(rollout, { fight: shownStartedMs, recordMoves, history });
  const busy = askKey != null && carried == null && rollout?.key !== rolloutKey;
  const partial = ahead.partial;
  // THE ASK IN FLIGHT, whoever made it: this page's own, or the run's (its
  // play-ahead guard asks under a key of its own). The same battle, the same
  // plan is the same play-ahead, so what it has played so far
  // fills the list and the stats as it comes rather than all at once at the
  // end — the wait of a try is then something to
  // watch. A run's play-ahead streams too, as on the Battle plan tab (rows publish at most every `PARTIAL_EVERY_MS` and `MoveRow` is
  // memoized, so a long one costs only its new rows).
  const sameAsk = plansAsk && partial?.key === inFlight?.key;
  const partialOwn = partial?.key === rolloutKey ? partial : null;
  const partialLive = partialOwn ?? (sameAsk ? partial : null);
  // The game's OWN answer is available for the unit whose turn it is, in a
  // live fight the app is following: a shadow of the fight casts each skill
  // (autopilot::battle_shadow). Every other case keeps the formula estimate.
  // Asked ONLY for a turn the user picks — never while a run plays (it
  // picks its own moves; each estimate took its play-ahead's shadow, and a
  // long fight's turn held for most of a minute).
  // THE NEXT TURN BEFORE THE TURNS AHEAD: the user
  // picks this turn's move from these numbers, so they ask first. A
  // play-ahead asked before the last move landed plays a turn already past
  // and gives the shadow up (`yieldShadow`); one asked since is waited for
  // (a page switch mid play-ahead cuts nothing). The page's own waits for
  // these numbers (`pricingRef`), and once they are in for a turn
  // (`pricedRef`) a play-ahead starting after them leaves them standing.
  const pricingRef = useRef(false);
  const pricedRef = useRef<string | null>(null);
  const [priced, setPriced] = useState(0);
  const going = ahead.asking;
  const goingBehind =
    going != null &&
    !asksRun(going) &&
    (going.q.fight !== shownStartedMs || going.q.moves < recordMoves);
  const canAsk =
    !runPlaying &&
    (going == null || goingBehind) &&
    followingLive &&
    inBattle &&
    engineActor != null &&
    actorEntry?.unit === engineActor &&
    actorEntry.unit.owner_id === snap?.active_hero_owner_id;
  /** Who asks whom, on which turn: the turn's ask and every peek in it. */
  const turnKey = dmgKey == null ? null : `${dmgKey}@${snap?.current_turn}`;
  /** The turn's first answers, under its `turnKey`: what a peek at an enemy
   *  starts from. A turn of the same champion against the same side is
   *  another key — her last turn's casts are not this one's. */
  const answersRef = useRef<{ key: string; targets: BattleUnit[]; d: SkillDamage[] } | null>(null);
  useEffect(() => {
    const attacker = actorEntry?.unit;
    const own = orderedTeams.find((tm) => tm.index === actorEntry?.team);
    const targets = targetsOf(orderedTeams, actorEntry?.team);
    if (!attacker || targets.length === 0 || dmgKey == null || turnKey == null) return;
    if (!estimated) return;
    const priceKey = turnKey;
    if (pricedRef.current === priceKey && computedDmg?.key === dmgKey) return;
    const behind = goingBehind ? going.key : null;
    const allies = own?.units ?? [];
    let keep = true;
    let aims: (skillTypeId: number, target: BattleUnit) => boolean = () => false;
    // Every partial answer redraws the chips: the formula's numbers first,
    // then each skill's exact answer as the shadow delivers it.
    const show = (d: SkillDamage[]) => {
      if (!keep) return;
      answersRef.current = { key: priceKey, targets, d };
      setComputedDmg({
        key: dmgKey,
        map: dmgChips(t, attacker, targets, d, allUnitsFlat, aims),
      });
    };
    // Read once per ask (`hudLetsAsk`).
    const exact = canAsk ? hudLetsAsk() : Promise.resolve(false);
    pricingRef.current = canAsk;
    const donePricing = () => {
      if (!pricingRef.current) return;
      pricingRef.current = false;
      setPriced((n) => n + 1);
    };
    Promise.all([exact, aimsOf(attacker, allies)])
      .then(([ask, aimed]) => {
        aims = aimed;
        if (ask && keep && behind) playAheadStore.yieldShadow(behind);
        // Only a skill that may be aimed at an enemy is cast for them.
        const atEnemy = (s: BattleSkill) => targets.some((tg) => aims(s.type_id, tg));
        return damageFor(attacker, targets, allies, ask, show, () => keep, atEnemy).then((d) => {
          if (ask && keep) pricedRef.current = priceKey;
          return d;
        });
      })
      .then(show)
      .catch(() => {})
      .finally(() => keep && donePricing());
    return () => {
      keep = false;
      donePricing();
    };
    // Keyed on WHO asks WHOM and the turn, never on the derived arrays:
    // `orderedTeams` is rebuilt every render, and with it in the list each
    // resolved estimate re-ran the effect — a request per render, forever
    // (it hid behind the mock rejecting estimates; the shadow would have
    // cast on every loop). The turn is what moves the numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the arrays are derived from `snap`, which changes `dmgKey` or the turn
  }, [dmgKey, canAsk, snap?.current_turn, estimated]);
  // WHAT A SKILL DOES AIMED AT HER, asked of the
  // game once a card is pointed at, after PEEK_DELAY_MS, for the skills
  // that may be aimed at her and are not answered yet: on one of ours every
  // one (a heal, a shield, a revive, a buff); on an enemy the ones the turn's
  // first ask reached her with but aimed at another (a skill that hits the
  // whole side is cast once there — aimed here, a skill with a bonus on its
  // own target answers more). One answer per champion per turn; leaving her
  // card stops the ask between two skills, and pointing back asks again.
  // It waits for the turn's own ask (`pricingRef`): two loops would cast
  // over each other, and an enemy's peek starts from that ask's answers.
  const [peek, setPeek] = useState<string | null>(null);
  // The board cards' handlers, made once (`BoardCard`): each card names
  // itself by key, so no card is handed a closure that changes per render.
  const pinCard = useCallback(
    (key: string) => setSelected((cur) => (cur === key ? null : key)),
    [setSelected],
  );
  const peekCard = useCallback(
    (key: string, on: boolean) => setPeek((p) => (on ? key : p === key ? null : p)),
    [],
  );
  const [peekDmg, setPeekDmg] = useState<{
    key: string;
    map: Map<string, IncomingDmg[]>;
    done: Set<string>;
  } | null>(null);
  const peekMap = peekDmg?.key === turnKey ? peekDmg.map : null;
  const peekDone = peek != null && peekDmg?.key === turnKey && peekDmg.done.has(peek);
  useEffect(() => {
    const attacker = actorEntry?.unit;
    const allies = orderedTeams.find((tm) => tm.index === actorEntry?.team)?.units ?? [];
    const enemies = targetsOf(orderedTeams, actorEntry?.team);
    const target = [...allies, ...enemies].find((u) => cardKey(u) === peek);
    if (!canAsk || !attacker || !target || peek == null || turnKey == null || peekDone) return;
    // What a skill does to an opponent rests on her stats.
    if (!estimated && !allies.includes(target)) return;
    if (pricingRef.current) return;
    const behind = goingBehind ? going.key : null;
    // The turn's first answers for an enemy, narrowed to her column.
    const first = answersRef.current;
    const ti =
      first?.key === turnKey
        ? first.targets.findIndex((u) => u.owner_id === target.owner_id && u.slot === target.slot)
        : -1;
    const base: SkillDamage[] =
      first && ti >= 0
        ? first.d.map((sd) => ({
            ...sd,
            perTarget: [sd.perTarget[ti]],
            rows: sd.rows ? [sd.rows[ti]] : sd.rows,
          }))
        : [];
    const aimedHere = (id: number) =>
      base.find((b) => b.skillTypeId === id)?.perTarget[0]?.answer?.aimed === true;
    let keep = true;
    const put = (chips: IncomingDmg[] | null, done: boolean) =>
      setPeekDmg((prev) => {
        const kept = prev?.key === turnKey ? prev : null;
        const map = new Map(kept?.map ?? []);
        if (chips) map.set(peek, chips);
        const doneSet = new Set(kept?.done ?? []);
        if (done) doneSet.add(peek);
        return { key: turnKey, map, done: doneSet };
      });
    const timer = window.setTimeout(() => {
      Promise.all([hudLetsAsk(), aimsOf(attacker, allies)])
        .then(([ask, aims]) => {
          if (!ask || !keep) return;
          // A play-ahead behind the board gives the shadow up, as for the
          // turn's first ask.
          if (behind) playAheadStore.yieldShadow(behind);
          const aimed = (s: BattleSkill) => aims(s.type_id, target) && !aimedHere(s.type_id);
          // Nothing left to ask: her chips stand as the turn's ask drew them.
          if (!kitSkills(attacker).some(aimed)) return put(base.length ? null : [], true);
          // Each skill's answer aimed here, else the turn's first one.
          const chipsOf = (d: SkillDamage[]) => {
            const ownExact = (x: SkillDamage) => x.perTarget[0]?.exact === true;
            const has = (list: SkillDamage[], id: number) => list.some((x) => x.skillTypeId === id);
            const merged = [
              ...base.filter((b) => !d.some((x) => ownExact(x) && x.skillTypeId === b.skillTypeId)),
              ...d.filter((x) => ownExact(x) || !has(base, x.skillTypeId)),
            ];
            return dmgChips(t, attacker, [target], merged, allUnitsFlat, aims).get(peek) ?? [];
          };
          return damageFor(
            attacker,
            [target],
            allies,
            true,
            (d) => keep && put(chipsOf(d), false),
            () => keep,
            aimed,
          ).then((d) => keep && put(chipsOf(d), true));
        })
        .catch(() => {});
    }, PEEK_DELAY_MS);
    return () => {
      keep = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- who is pointed at, the turn and whether the game may be asked are the key; `priced` is when the turn's own ask ended; the arrays are derived from `snap`
  }, [peek, turnKey, canAsk, peekDone, priced]);
  // The last key this page asked under, to tell its own ask in flight from
  // another asker's.
  const ownAskRef = useRef<string | null>(null);
  useEffect(() => {
    if (!askKey || pricingRef.current) return;
    const rolloutKey = askKey;
    // Answered, carried, or failed already.
    if (carried || rollout?.key === rolloutKey) return;
    // THE SCREEN ON VIEW DECIDES. An ask in flight
    // of THIS plan that serves this one is waited for, never overtaken
    // (`playAheadStore.ask` does that); one of another plan — the tab's,
    // played on after it was left — gives way to the page on screen. Only
    // a team that is PLAYING is never overtaken: its ask ending runs this
    // again (`inFlight` below).
    const going = playAheadStore.get().asking;
    if (asksRun(going) && going?.key !== ownAskRef.current) return;
    ownAskRef.current = rolloutKey;
    void playAheadStore.ask(
      {
        key: rolloutKey,
        fight: shownStartedMs,
        moves: recordMoves,
        plan: aheadPlan,
        planKey,
        aim: aheadAim,
        reach: turnsAhead,
      },
      // Only a press continues a pause: an ask the page makes on its own
      // (a list that ran out, a move that differed) is a new play-ahead —
      // except a reach grown further, which plays on from where it stood.
      // "Again from the start" continues nothing.
      { resume: !freshNow && ((askedNow > 0 && pausedStands) || reachStands || topsUp) },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the pick, the record and the reach are spelled into the key; `carried` says whether the last answer still covers it; `inFlight` ending is when a wait on another asker is over; `priced` when the next turn's numbers are in
  }, [askKey, carried, rollout?.key, inFlight?.key, priced]);
  // AN ASK THIS PAGE NO LONGER WANTS stops at its next step — but LEAVING
  // the page is not that: switching to Teams ›
  // Battle plan mid-fight cut a play-ahead by the plan off, since the page's
  // cleanup dropped it on the way out, and the tab it went to shows the very
  // same play-ahead. So the drop is on the page wanting NOTHING while it
  // stays; unmounting runs no effect, and the ask plays on for whoever reads
  // the store. A key that moved to ANOTHER ask is no drop either: the ask
  // above has then either overtaken the old one, or is WAITING on it.
  // Read off what the page WANTS, never off `askKey`: that one also reads
  // null for the poll or two the move list trails a landed move, and
  // dropping then restarted the play-ahead on every move that landed.
  const wantKey = rolloutKey && ownAsk ? rolloutKey : null;
  useEffect(() => {
    if (!wantKey && ownAskRef.current) playAheadStore.drop(ownAskRef.current);
  }, [wantKey]);
  // A play-ahead that BROKE OFF gives way to the rows in flight (`givesWay`).
  const rolloutLive = carried && givesWay(carried, !!partialLive?.rows.length) ? null : carried;
  // THE ROWS THAT NO LONGER HOLD stay on show, in italic, until something
  // fresher is there: with "after each turn" off, Play
  // ahead plays again; with it on, the next play-ahead replaces them as it
  // comes. Never for an answer that only stops short of the reach grown
  // since — that one still holds. Nor for one a press only
  // asks again (`askedNow`): `carried` is null then, yet it still stands.
  const outdated = useMemo(() => {
    if (!rolloutKey || carried || !rollout) return null;
    const asks = { fight: shownStartedMs, planKey, reach: turnsAhead };
    if (!covers(rollout, asks) || standsNow(rollout)) return null;
    return outdatedRows(rollout, { fight: shownStartedMs, recordMoves });
  }, [rolloutKey, carried, rollout, shownStartedMs, planKey, turnsAhead, recordMoves, standsNow]);
  /** Throws the moves played ahead away, on both screens: nothing plays
   *  ahead on its own until Go. */
  const clearAhead = () => {
    setPreviewEach(false);
    playAheadStore.clear();
    setAsked(null);
  };
  // A team PLAYING ahead plays ahead itself: the press may not overtake
  // its play-ahead. BEST playing the
  // turns asks the same copy of the battle every turn. A team picked here
  // that is not the one fighting has nothing to play ahead.
  const runLocked = runAhead
    ? t("battle.aheadByRun")
    : bestDrive.on
      ? t("battle.aheadByBest", { stop: t("battle.bestStop") })
      : pickedMisfits
        ? t("battle.aheadNotFighting", { card: t("battleRun.console") })
        : undefined;
  // The plan's BEST row names the aims; only "the place" is this press's own.
  const aimWords = (a: BestDriveAim) =>
    a
      ? {
          label: t(`plan.best.aim.${a}`),
          detail: t(`plan.best.aim.${a}Detail`, { ahead: t("prePlay.label") }),
        }
      : {
          label: t("battle.bestAimPlace"),
          detail: t("battle.bestAimPlaceDetail", {
            damage: t("plan.best.aim.damage"),
            win: t("plan.best.aim.win"),
          }),
        };
  // The config is read before any battle shows (`useApp`); null only
  // while it loads, when no preset is listed.
  const setupsOf = config?.battle_model;
  const inUseSetup = setupsOf ? setupInUse(setupsOf) : null;
  // A pick in the aims menu also starts Best move,
  // unless a run or another drive holds the turns. A run played by hand
  // (`off`) only waits for the battle's end: its turns are the user's, so
  // Best move may take them as in a battle started in the game.
  const runHoldsTurns =
    runPlaying && (battleRun.options.pauseOnStart || battleRun.options.how.way !== "off");
  const bestLocked = bestDrive.on
    ? undefined
    : runHoldsTurns
      ? t("battle.bestByRun")
      : bestDrive.other
        ? t("battle.bestByDrive", { stop: t("plan.apply.stop") })
        : undefined;
  const startBest = (aim: BestDriveAim) => {
    if (bestLocked) return;
    // Playing ahead after each turn would ask the copy BEST plays on.
    if (!bestDrive.on) setPreviewEach(false);
    driveBest(t, aim);
  };
  // The hover names what Best move goes by, "the place" resolved to the
  // place on screen (`aimOf`, the rule `bestMove.ts` applies).
  const bestAimNow =
    bestAim || shownFightStage == null
      ? aimWords(bestAim).label
      : t("battle.bestAimByPlace", { aim: aimWords(aimOf(shownFightStage)).label });
  const bestPress = inBattle
    ? {
        on: bestDrive.on,
        detail: t(bestDrive.on ? "battle.bestOnDetail" : "battle.bestStartDetail", {
          aim: bestAimNow,
          preset: inUseSetup ? markName(setupName(t, inUseSetup)) : "",
        }),
        ...(bestLocked ? { locked: bestLocked } : {}),
        onClick: () => {
          if (bestDrive.on) stopDrive();
          else startBest(bestAim);
        },
        aims: {
          title: t("plan.best.aimAria"),
          rows: [
            ...[null, ...AIMS].map((a) => ({
              ...aimWords(a),
              icon: <PickMark on={bestAim === a} />,
              selected: bestAim === a,
              run: () => {
                setBestAim(a);
                // Picked while BEST plays: from its next turn on. Picked
                // while it does not: it starts.
                startBest(a);
              },
            })),
            // The presets (`src/bestSetups.ts`), app-wide: Best move reads
            // the one in use each turn, so a pick counts from its next one.
            ...(setupsOf ? allSetups(setupsOf) : [])
              .filter((s) => !setupsOf?.hidden_setups.includes(s.id))
              .map((s, i) => ({
                label: setupName(t, s),
                detail: t("battle.bestPresetDetail", {
                  seconds: s.budget_ms / 1000,
                  depth: s.damage.min_depth,
                }),
                icon: <PickMark on={s.id === inUseSetup?.id} />,
                selected: s.id === inUseSetup?.id,
                group: i === 0,
                run: () => {
                  if (config && setupsOf)
                    // Saved first: Best move reads the preset in use each turn.
                    void saveConfig({ ...config, battle_model: { ...setupsOf, setup: s.id } }).then(
                      () => {
                        if (!bestDrive.on) startBest(bestAim);
                      },
                    );
                },
              })),
            {
              label: t("battle.bestPresetsEdit"),
              icon: <MenuIcon of="openSettings" />,
              group: true,
              run: () => onNavigate("settings"),
            },
          ],
        },
      }
    : undefined;
  // Only held, not asked here: once it no longer stands there is nothing
  // to show, not an empty heading.
  const keptOnly = !ownAsk && !runAhead;
  // The rows that no longer hold stand in until the next play-ahead's FIRST
  // row comes — an ask with none yet is no reason to blank the list.
  const aheadEntries =
    rolloutLive?.rows ?? (partialLive?.rows.length ? partialLive.rows : null) ?? outdated;
  const showsOutdated = outdated != null && aheadEntries === outdated;
  // WHILE BEST PLAYS, the line it plays by is the list ahead, whoever handed
  // it the turns. The brain's drive makes pre-play wait; in a run a
  // pre-play that stands says more (its goal, its boards) and goes first.
  const bestAhead = useBestAhead(
    inBattle && (runPlaying || bestDrive.on || bestDrive.other),
    shownStartedMs,
    history,
  );
  const bestLeads = bestAhead != null && !rolloutLive && !partialLive?.rows.length;
  const showsBest = bestDrive.on || bestLeads;
  const playedAhead = showsBest
    ? bestAhead
    : rolloutKey && !(keptOnly && !rolloutLive && !partialLive && !outdated)
      ? {
          label: aheadPlan ? t("battle.planHeading") : t("battle.autoHeading"),
          entries: aheadEntries ?? [],
          ...(showsOutdated ? { outdated: t("battle.aheadOutdated") } : {}),
          goal:
            rolloutLive?.battleGoal && aheadAim
              ? battleGoalWord(
                  subjectTeam ? teamT(t, subjectTeam) : t,
                  aheadAim,
                  rolloutLive.battleGoal,
                )
              : null,
          outcome: rolloutLive
            ? rolloutOutcomeText(t, rolloutLive)
            : rollout?.key === rolloutKey && !rollout.data
              ? rolloutFailedText(t)
              : null,
          ...(runLocked
            ? {}
            : {
                again: {
                  label: t("battle.previewAgain"),
                  onClick: () => askNow(true),
                  disabled: busy,
                },
                clear: { label: t("battle.previewClear"), onClick: () => clearAhead() },
              }),
        }
      : null;
  // What the stats fold adds to the totals: the finished play-ahead, else
  // whatever of one is in flight.
  const statsRows = rolloutLive?.rows ?? partialLive?.rows ?? null;
  const statsAhead = statsRows?.length ? statsRows : null;
  const aheadRows = rolloutKey ? statsRows : null;
  const movesAll = useMemo(
    () => (aheadRows?.length ? [...history, ...aheadRows] : history),
    [history, aheadRows],
  );
  // The card's filter: over every row it can show, landed and ahead, the line
  // BEST plays by and rows that no longer hold included.
  const aheadListed = playedAhead?.entries;
  const listedAll = useMemo(
    () => (aheadListed?.length ? [...history, ...aheadListed] : history),
    [history, aheadListed],
  );
  const movesFilter = useMoveFilter("battle:movesFilter", listedAll, snap);
  const shownMoves = movesFilter.apply(history);
  const shownPlayedAhead = playedAhead && {
    ...playedAhead,
    entries: movesFilter.apply(playedAhead.entries),
  };
  // The end of the fight ON SCREEN, under its last move: the board it ended
  // on, worded by the recorder's own verdict, as the bar's mark reads it —
  // never for the running fight, whose `won` falls back to a board the enemy
  // still stands on.
  const lastTurn = history[history.length - 1]?.turn ?? null;
  const ending = fightOver ? fightEnding(t, fightMeta?.won, lastTurn) : null;
  // THE TURN IN PROGRESS, a row from the moment its actor is known: the game's
  // turn counter says which turn is being played, so a row that already
  // landed (the record can come first) is never shown twice. It has the index
  // the landed row will have, so it fills in place.
  const liveActor = fightOver || !showingLiveFight ? undefined : activeUnit(live);
  const inProgress: HistoryEntry | null =
    live && liveActor && liveActor.hp > 0 && (lastTurn ?? 0) < live.current_turn
      ? {
          index: history.length,
          turn: live.current_turn,
          round: live.current_round,
          actorTypeId: liveActor.type_id,
          actorName: liveActor.short_name ?? liveActor.name,
          actorIsPlayer: live.teams.some((tm) => tm.is_player && tm.units.includes(liveActor)),
          actorId: liveActor.id,
          actorOwnerId: liveActor.owner_id,
          skillTypeId: 0,
          actorKit: [],
          targetName: null,
          targetTypeId: 0,
          skipped: false,
          deltas: [],
          credits: [],
          applied: [],
          expired: [],
          deaths: [],
        }
      : null;
  const movesEnd: EndRow | null =
    fightOver && history.length > 0
      ? {
          text: ending?.text ?? t("battle.end"),
          color: endingColor(ending),
          turn: null,
          picked: reviewRow == null,
          line: reviewRow == null ? undefined : t("battle.endShows"),
          onPick: () => showTurn(history.length),
        }
      : null;

  // The trials as the moves played ahead would leave them — while the
  // play-ahead still plays, as its rows so far say (`trialsAfter`), so the
  // stats fold counts them as live as the damage — and how a move row names
  // a trial it landed (`trialNamer`).
  const trialsAhead =
    trialStateOf(rolloutLive?.trials) ??
    (partialLive && trials
      ? trialsAfter(trials, partialLive.rows, live?.in_battle ? enemyTurns(live) : null)
      : null);
  const trialName = trialNamer(t, trials, trialsAhead);

  const ctx: StateContext = {
    snapshot: snap ?? {
      in_battle: false,
      current_round: 0,
      current_turn: 0,
      active_hero_id: -1,
      active_hero_owner_id: 0,
      teams: [],
    },
    plan: activePlan,
    t,
  };

  // THE BOARD A MOVE PLAYED AHEAD WAS DECIDED ON: a
  // click on a move played ahead puts that board on the page's own board —
  // the cards, the turn rail, the order — the way a click on a landed move
  // puts that turn's. Play ahead keeps one for every move of ours, to the
  // end of the fight; an enemy's move shows the next one. A pick belongs to ITS answer (`chosenBy`, the same object while the
  // answer plays and is carried): a new play-ahead drops it, and so does the picked
  // move landing. Every fact about the fight — the next ask, the
  // estimates — still reads the live `snap`; only the drawing reads this.
  // The moves shown played ahead: the answer, or the ask's rows while it
  // still plays — whose kept boards open as soon as they come.
  // Its `chosenBy` is the object the answer ends up with, so a
  // board opened meanwhile stays open when the ask ends. None while BEST's
  // line is the list: a pre-play that still stands keeps boards of other moves.
  const aheadShown = showsBest ? null : (rolloutLive ?? partialLive);
  const keptBy = aheadShown?.chosenBy;
  const keptRows = useMemo(
    () => (keptBy && aheadShown ? aheadShown.rows.filter((e) => keptBy[e.index]?.board) : []),
    [keptBy, aheadShown],
  );
  // Kept across switching screens, by the answer's KEY: an object here would
  // keep that answer's every board alive in the session after the store let
  // it go.
  // `end`: the board the play-ahead ended on, which no row keeps (the end
  // row's pick), rather than the row at `index`.
  const [aheadPick, setAheadPick] = useSessionState<{
    by: string;
    index: number;
    end?: boolean;
  } | null>("battle:aheadPick", () => null);
  // The answer on screen by its key: the ask's, while it plays, is the key
  // its answer is stored under, so a board opened meanwhile stays open.
  const aheadKey = rolloutLive ? (rollout?.key ?? null) : (partialLive?.key ?? null);
  // A pick of ANOTHER answer than the one shown goes: a new play-ahead
  // drops it. None shown (the page coming back, its rows still loading) is
  // no reason to. Adjusted during render, React's pattern for state that
  // follows a prop.
  if (aheadPick && aheadKey && aheadPick.by !== aheadKey) setAheadPick(null);
  /** The board a move played ahead shows: its own, else the next one kept. */
  const keptFor = (e: HistoryEntry) => keptRows.find((k) => k.index >= e.index);
  // ANY ROW PLAYED AHEAD CAN BE PICKED, the enemy's too:
  // So far adds up to it. Only a move of ours keeps a board, so
  // a row without one shows the next board kept — else the last one before
  // it, at the end of the fight.
  // THE BOARD IT ENDED ON, as the Battle plan tab shows it:
  // only a finished answer has one, and only while it holds.
  const aheadEnd = !showsOutdated && !showsBest ? rolloutLive?.end : undefined;
  const endPicked = aheadPick?.end === true && aheadPick.by === aheadKey && aheadEnd != null;
  const rowPicked =
    aheadPick && !aheadPick.end && aheadPick.by === aheadKey
      ? aheadShown?.rows.find((e) => e.index === aheadPick.index)
      : undefined;
  const pickedKept = rowPicked
    ? (keptFor(rowPicked) ?? keptRows.filter((k) => k.index < rowPicked.index).slice(-1)[0])
    : undefined;
  const aheadBoard =
    (endPicked ? aheadEnd.board : pickedKept && keptBy?.[pickedKept.index]?.board) || null;
  const showAhead = (e: HistoryEntry | undefined) =>
    setAheadPick(e && aheadKey ? { by: aheadKey, index: e.index } : null);
  const aheadEndRow = aheadKey
    ? aheadEndRowOf(t, aheadEnd ? rolloutLive : null, endPicked, () =>
        setAheadPick(endPicked ? null : { by: aheadKey, index: -1, end: true }),
      )
    : null;
  const [aheadMenu, setAheadMenu] = useState<{ e: HistoryEntry; at: MenuAt } | null>(null);
  const aheadLink: PlayedAheadLink | undefined = aheadShown?.rows.length
    ? {
        linked: () => true,
        onHover: () => {},
        onPick: (e) => showAhead(e.index !== rowPicked?.index ? e : undefined),
        picked: rowPicked?.index ?? null,
        why: (e) => bestLine(t, keptBy?.[e.index]?.best),
        line: (e) => {
          if (e.index === rowPicked?.index) return t("teams.aheadRowBack");
          const k = keptFor(e);
          if (!k) return t("battle.aheadRowAddsUp");
          return k.index === e.index
            ? t("battle.aheadRowShows")
            : t("battle.aheadRowNext", { turn: k.turn ?? "" });
        },
        menu: (e, at) => setAheadMenu({ e, at }),
      }
    : undefined;
  // The cards on a board played ahead: its own order and acting unit, the
  // totals up to the move it shows, and what differs from the live board.
  const boardTeams = aheadBoard ? teamsOursFirst(aheadBoard.teams) : orderedTeams;
  const boardActor = aheadBoard ? activeUnit(aheadBoard) : engineActor;
  /** A board card's face: the slot as the fight began — or, on a board
   *  played ahead, as the play-ahead has her. What an opponent's opens in
   *  PvP is the resolver's to say (`useFaceCard`). */
  const boardSourceOf = (u: BattleUnit, ally: boolean, ahead: boolean): FaceSource =>
    fightFace(shownDigest, u, ally, shownArena, ahead ? u.stats : null, ahead);
  /** A turn rail face: her LIVE state, both sides. */
  const railSourceOf = (u: BattleUnit, ally: boolean): FaceSource =>
    fightFace(shownDigest, u, ally, shownArena, u.stats, aheadBoard != null);
  const boardNext = aheadBoard ? (boardActor ?? turnOrder(aheadBoard.teams)[0]?.unit) : nextActor;
  const boardCtx: StateContext = aheadBoard ? { ...ctx, snapshot: aheadBoard } : ctx;
  // A BOARD PLAYED AHEAD carries the formula's numbers:
  // the game's own would need the shadow built at that turn.
  // The one of ours whose turn it is there, as on the live board.
  const boardEntries = entriesOf(boardTeams);
  // The pace graph's champions and boss: ours in
  // board order; the boss is the enemy with the most HP, as `bossClock` has it.
  const paceChamps = useMemo(
    () =>
      (boardTeams.find((tm) => tm.is_player)?.units ?? []).map((u) => ({
        key: unitKey(u.owner_id, u.id),
        name: shortName(u),
      })),
    [boardTeams],
  );
  const paceBoss = useMemo(() => {
    const boss = bossOf(boardTeams);
    return boss ? unitKey(boss.owner_id, boss.id) : null;
  }, [boardTeams]);
  // The champion a Hydra head has marked to eat next, off the board the
  // recording is at (a board played ahead or an earlier turn is not "now").
  const paceHunger = useMemo<HungerMark | null>(() => {
    const kind = gameSurface.battle.heroState.devourKinds[0];
    for (const u of snap?.teams.find((tm) => tm.is_player)?.units ?? [])
      for (const e of u.effects)
        if (e.kind === kind && e.counter != null)
          return {
            key: unitKey(u.owner_id, u.id),
            counter: e.counter,
            initial: e.initial_counter ?? e.counter,
            atTurn: snap!.current_turn,
          };
    return null;
  }, [snap]);
  const paceSeries = usePaceSeries(history, paceChamps, paceBoss, timeline, paceHunger, fightOver);
  // The same fight run on through its pre-played turns, drawn fainter. With
  // nothing pre-played it is not worked out a second time.
  const hasPlayed = !!aheadRows?.length;
  const pacePlayedAll = usePaceSeries(
    hasPlayed ? movesAll : EMPTY_HISTORY,
    paceChamps,
    paceBoss,
    timeline,
    paceHunger,
    aheadEnd != null,
  );
  const pacePlayed = hasPlayed ? pacePlayedAll : null;
  // Which place's end the guess runs to: the place of the fight ON SCREEN, from
  // its own recording — never the game's current battle or the last picked
  // squad, which put a past Hydra fight on the Chimera's clock.
  // A capture without a setup falls back to those.
  const paceStage = fights[effFight]?.stage_id || (live?.setup?.stage_id ?? shownStage ?? null);
  const paceKind = useMemo(
    () => paceKindOf(paceStage == null ? null : placeOfStageId(paceStage), paceStage),
    [paceStage],
  );
  // The fight's own turn cap, as the pre-play read it for the live fight;
  // the place's usual one otherwise (SSOT `maxTurnsByArea`).
  const paceCap =
    (showingLiveFight ? ahead.answers[0]?.data?.maxTurns : 0) ||
    usualMaxTurns(paceKind == null ? null : clanBossArea(paceKind));
  // The graph's own window draws what the card draws: the numbers go to it
  // on every change, and again when it says it has loaded (the window is the same graph, made large).
  const paceData = useMemo<PaceData>(
    () => ({
      from: getCurrentWindow().label,
      series: paceSeries,
      played: pacePlayed,
      champs: paceChamps,
      stageId: paceStage,
      kind: paceKind,
      allCap: paceCap,
      title:
        paceStage != null && placeOfStageId(paceStage)
          ? placeLabel(t, placeOfStageId(paceStage))
          : t("pace.graphLabel"),
    }),
    [paceSeries, pacePlayed, paceChamps, paceStage, paceKind, paceCap, t],
  );
  const paceDataRef = useRef(paceData);
  useEffect(() => {
    paceDataRef.current = paceData;
    void emitTo(PACE_WINDOW, PACE_DATA_EVENT, paceData).catch(() => {});
  }, [paceData]);
  useEffect(() => {
    const un = listen(PACE_READY_EVENT, () => {
      void emitTo(PACE_WINDOW, PACE_DATA_EVENT, paceDataRef.current).catch(() => {});
    });
    return () => void un.then((f) => f());
  }, []);
  const boardOurSide = boardTeams.find((tm) => tm.is_player)?.index;
  const aheadEntry = aheadBoard
    ? boardEntries.find((x) => x.unit === boardNext && x.team === boardOurSide)
    : undefined;
  const aheadDmgKey = aheadEntry
    ? `${aheadKey}#${endPicked ? "end" : pickedKept?.index}:${unitKeyOf(aheadEntry.team, aheadEntry.unit)}`
    : null;
  const [aheadDmg, setAheadDmg] = useState<{ key: string; map: Map<string, IncomingDmg[]> } | null>(
    null,
  );
  useEffect(() => {
    if (!aheadEntry || !aheadDmgKey) return;
    const targets = targetsOf(boardTeams, aheadEntry.team);
    if (targets.length === 0) return;
    const allies = boardTeams.find((tm) => tm.index === aheadEntry.team)?.units ?? [];
    let keep = true;
    Promise.all([
      damageFor(aheadEntry.unit, targets, allies, false),
      aimsOf(aheadEntry.unit, allies),
    ])
      .then(([d, aims]) => {
        if (keep)
          setAheadDmg({
            key: aheadDmgKey,
            map: dmgChips(t, aheadEntry.unit, targets, d, allies, aims),
          });
      })
      .catch(() => {});
    return () => {
      keep = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the answer, the board picked and the attacker are spelled into the key
  }, [aheadDmgKey]);
  const liveDmg = peekMap ? new Map([...(boardDmg ?? []), ...peekMap]) : boardDmg;
  const shownDmg = aheadBoard ? (aheadDmg?.key === aheadDmgKey ? aheadDmg.map : null) : liveDmg;
  // THE TURNS CARD STANDS ON THE ROW PICKED too:
  // So far is the battle up to the board it shows — the moves that landed and
  // the ones played ahead before that board's turn — while
  // Played ahead stays where the play-ahead ends; the trials are the ones
  // the board shown was kept with. The cards' totals are So far's.
  const boardStats = useMemo(() => {
    if (endPicked && aheadShown)
      return { soFar: aheadShown.rows, trials: trialStateOf(aheadEnd?.trials) };
    if (!rowPicked || !aheadShown) return null;
    return {
      soFar: rowsUpTo(aheadShown.rows, pickedKept?.index ?? rowPicked.index),
      trials: pickedKept ? trialStateOf(keptBy?.[pickedKept.index]?.trials) : null,
    };
  }, [rowPicked, pickedKept, aheadShown, keptBy, endPicked, aheadEnd]);
  const aheadTotals = useMemo(
    () => (boardStats ? moveTotals([...history, ...boardStats.soFar]) : null),
    [boardStats, history],
  );
  const liveUnitOf = (u: BattleUnit) =>
    allUnitsFlat.find((x) => x.owner_id === u.owner_id && x.id === u.id);
  const keptAt = pickedKept ? keptRows.indexOf(pickedKept) : -1;
  const aheadBanner = endPicked ? (
    <Stack
      direction="row"
      data-testid="ahead-board-banner"
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap", minWidth: 0 }}
    >
      <StatusBadge label={t("battle.aheadBoardBadge")} color="primary" />
      <TruncatedText
        variant="body"
        component="p"
        text={t("teams.aheadEndBoard", { turn: aheadEnd.board.current_turn })}
      />
      <Box sx={{ flex: 1 }} />
      <IconLabel label={t("battle.aheadBoardPrev")}>
        <Button
          aria-label={t("battle.aheadBoardPrev")}
          disabled={keptRows.length === 0}
          onClick={() => showAhead(keptRows[keptRows.length - 1])}
        >
          <ChevronLeftRounded fontSize="small" />
        </Button>
      </IconLabel>
      <Button onClick={() => showAhead(undefined)}>{t("battle.aheadBoardBack")}</Button>
    </Stack>
  ) : (
    pickedKept &&
    aheadBoard && (
      <Stack
        direction="row"
        data-testid="ahead-board-banner"
        sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap", minWidth: 0 }}
      >
        <StatusBadge label={t("battle.aheadBoardBadge")} color="primary" />
        <TruncatedText
          variant="body"
          component="p"
          text={t("battle.aheadBoardTitle", {
            turn: pickedKept.turn ?? aheadBoard.current_turn,
            round: pickedKept.round,
          })}
        />
        <TruncatedText
          variant="hint"
          text={t("battle.aheadBoardWhere", {
            n: aheadShown?.rows.indexOf(pickedKept) ?? 0,
            name: markName(actorLabel(t, pickedKept)),
          })}
        />
        <Box sx={{ flex: 1 }} />
        <IconLabel label={t("battle.aheadBoardPrev")}>
          <Button
            aria-label={t("battle.aheadBoardPrev")}
            disabled={keptAt <= 0}
            onClick={() => showAhead(keptRows[keptAt - 1])}
          >
            <ChevronLeftRounded fontSize="small" />
          </Button>
        </IconLabel>
        <IconLabel label={t("battle.aheadBoardNext")}>
          <Button
            aria-label={t("battle.aheadBoardNext")}
            disabled={keptAt >= keptRows.length - 1}
            onClick={() => showAhead(keptRows[keptAt + 1])}
          >
            <ChevronRightRounded fontSize="small" />
          </Button>
        </IconLabel>
        <Button onClick={() => showAhead(undefined)}>{t("battle.aheadBoardBack")}</Button>
      </Stack>
    )
  );
  /** The menu of a row played ahead: show its board (or the next kept), or say why
   *  there is none; and the way back while one is up. */
  const aheadMenuRows = (e: HistoryEntry) => {
    const k = keptFor(e);
    const own = k?.index === e.index;
    const glyph = <MenuIcon of="showBoard" />;
    return [
      k ? (
        <MenuRow
          key="show"
          icon={glyph}
          label={own ? t("battle.aheadMenuShow") : t("battle.aheadMenuNext")}
          detail={
            own
              ? nameMarks(t("battle.aheadMenuShowDetail", { name: markName(actorLabel(t, e)) }))
              : t("battle.aheadMenuNextDetail", { turn: k.turn ?? "" })
          }
          onClick={() => {
            setAheadMenu(null);
            showAhead(k);
          }}
        />
      ) : (
        <MenuRow
          key="show"
          icon={glyph}
          label={t("battle.aheadMenuShow")}
          disabled
          detail={keptBy ? t("battle.aheadMenuNoneAfter") : t("battle.aheadMenuNoPlan")}
        />
      ),
      ...(aheadBoard
        ? [
            <MenuRow
              key="back"
              icon={<MenuIcon of="backToNow" />}
              label={t("battle.aheadBoardBack")}
              detail={t("battle.aheadMenuBackDetail")}
              onClick={() => {
                setAheadMenu(null);
                showAhead(undefined);
              }}
            />,
          ]
        : []),
    ];
  };

  /** Whether either card block is on screen — the SAME two conditions that
   *  render them, which is also what decides WHICH subject the picture is
   *  of. The picture is drawn on its own stage rather than shot off the
   *  screen, so it is never cropped to the window. */
  const boardShown = showingFight && snap != null && snap.teams.length > 0;
  const cardsShown = followingLive && account != null && shownChamps.length > 0;
  const canShoot = boardShown || cardsShown;
  const shotLabel = boardShown ? "battle.shotTeams" : "battle.shotCards";
  /** The picture's subject, built from the SAME facts the screen draws from
   *  — never from the DOM, so it cannot inherit the window's width. */
  const shotSubject = (): ShotSubject | null => {
    if (boardShown && snap)
      return {
        kind: "teams",
        snapshot: snap,
        teams: orderedTeams.map((team) => ({
          isPlayer: team.is_player,
          index: team.index,
          units: team.units.filter((u) => standing(u, team.is_player)),
        })),
        skillText,
        leads,
      };
    if (cardsShown && account)
      return {
        kind: "cards",
        champs: shownChamps,
        data: account,
        heroOf,
        rosterDamage,
        // The same second column the cards on screen draw — the SAME
        // function, so the picture cannot read one way and the card another.
        hereOf,
        // A PICTURE TRAVELS, so it is titled by WHERE the fight is
        // — "Fire Knight's Castle · Stage 10 · Hard", not the
        // screen's "picked in the game right now", which only answers a
        // question someone already looking at the app has. `placeLabel` is
        // the one voice for a place: a picture must not spell one differently
        // from every list that names the same fight. No place to name (an
        // arena, a squad held with no stage) keeps the screen's wording.
        //
        // The place is the WHOLE title: the screen adds "with {area} bonuses"
        // because its own heading does not say where the fight is, but here
        // that clause would name the same place a second time.
        heading: shotPlace ? placeLabel(t, shotPlace) : t(shownHeading),
      };
    return null;
  };

  // Still reading the account or the first fight list: never "nothing
  // recorded" for fights that have not arrived. Offline there is nothing to
  // wait for.
  if (accountPending || (online && !polled)) return <PageLoading />;

  const recordCard = battleRun && (
    <RecordCard run={battleRun} running={running} paused={battleRunPaused} />
  );
  /** The Run card, as the rail's card or (`bar`) the toolbar's row. */
  const runCardOf = (bar?: { more?: ReactNode; compact?: boolean }) =>
    account && (
      <RunCard
        bar={bar}
        team={subjectTeam}
        teamSavedOf={savedOfTeam(subjectTeam && account.teams.teams[subjectTeam.id])}
        pickerOpen={squadIds != null}
        // THE ONE "WHO PLAYS": the subject left
        // the top bar for the card whose press plays it.
        onPickTeam={
          account ? (at) => (handFight ? setHandMenuAt(at) : setPickingSubject(true)) : undefined
        }
        pickerDiffers={pickerDiffers}
        onFieldHere={() => subjectTeam && fieldInGame(subjectTeam.slots)}
        equip={
          savedSubject
            ? {
                count: equipIds.length,
                // Equipping drives the game, so it waits for a battle
                // to end — a run's own (hidden then) or one by hand.
                blocker: !online
                  ? t("teams.applyOffline")
                  : inBattle
                    ? t("battleRun.equipInBattle")
                    : null,
                onEquip: () => setEquipping(equipIds),
              }
            : undefined
        }
        pickerPlace={pickerPlace}
        inGame={subjectTeam != null && subjectTeam === gameTeam}
        busy={running}
        disabled={!online}
        onGiveUp={inBattle && online && !running ? () => void giveUp() : undefined}
        liveFight={
          handFight
            ? {
                place: live?.setup ? placeOfStageId(live.setup.stage_id) : null,
                onStop: (how) => void stopFight(how),
                board: handBoard,
                // A refused Auto-off says why rather than doing nothing on screen.
                onAutoOff: () =>
                  void api
                    .battleAutoOff()
                    .catch((e: unknown) =>
                      setExportNote({ ok: false, text: uiMsgFromError(t, e) }),
                    ),
              }
            : undefined
        }
        onPlay={(team, options) => {
          setPickedTeamId(team.id);
          void startBattleRun(team, options);
        }}
        onFinish={finishBattleRun}
        onPlayBest={running && battleRun?.step?.k === "searching" ? playBestSoFar : undefined}
        onStop={stopBattleRun}
        pause={
          running && battleRun
            ? {
                on: battleRunPaused,
                onToggle: () => pauseBattleRun(!battleRunPaused),
              }
            : undefined
        }
        // The team in the game plays as its picker's boxes stand.
        startHow={subjectTeam?.id === GAME_TEAM_ID ? howOfSwitches(gameSwitches) : undefined}
      />
    );

  // Side by side, each team keeps one column and each champion one row, so row
  // faces row whatever the line-up: 4 v 4, 5 v 1, 6 v 4, 5 v 6.
  const sideBySide = !phone;
  const { wideBoardW } = CONTROLS.battle;
  const wideCards =
    !sideBySide || boardW < wideBoardW[2] ? undefined : boardW < wideBoardW[3] ? 2 : 3;
  // The board and the turns one at a time, under two tabs: on a phone, and
  // on a page too narrow for the board's floor beside the turns (it scrolled
  // sideways there).
  const movesW = movesRail ? CONTROLS.moves.wRail : CONTROLS.moves.w;
  const oneView =
    phone || (pageW > 0 && pageW < CONTROLS.battle.boardMinW + CONTROLS.layout.boardGap + movesW);
  const heading = (player: boolean) => (
    <Typography
      variant="tint"
      sx={{
        color: player ? "primary.main" : "error.main",
        fontWeight: 600,
        display: "block",
        pb: CONTROLS.gap.wrap,
        // It stays while the team's cards scroll under it.
        ...(sideBySide && {
          position: "sticky",
          top: 0,
          zIndex: 1,
          bgcolor: "background.default",
        }),
      }}
    >
      {player ? t("battle.yourTeam") : t("battle.opponent")}
    </Typography>
  );
  const movesCard = (
    // THE PANE holds focus, not the rows: a row scrolls out of the
    // list and cannot keep it (the shared idiom — see
    // `PANE_SX_CURSOR`). FOCUS ARRIVES FROM THE ROW'S OWN CLICK
    // (`showTurn`), not from a handler on the pane. Measured,
    // after several plausible fixes that did nothing: a mousedown
    // on a row never reaches the pane, because every row sits
    // inside an `IconLabel` whose MUI Tooltip stops it. The row's
    // click is the one event guaranteed to fire, so the focus
    // call rides with it. The pane is NAMED, because it is
    // reachable by keyboard and the arrows are its own.
    <MovesCard
      paneRef={movesPaneRef}
      paneLabel={t("battle.movesKeys")}
      onKeyDown={(e) => {
        // Esc leaves a board played ahead for the live one.
        if (e.key === "Escape" && aheadBoard) {
          e.preventDefault();
          showAhead(undefined);
          return;
        }
        // The arrows walk the rows AS SHOWN.
        const next = moveListKey(e.key, displayedRow, shownMoves, movesNewestFirst, history.length);
        if (next == null) return;
        // The pane scrolls on arrows by default, and the row is
        // brought into view by the list itself — so the browser's
        // scroll would fight ours.
        e.preventDefault();
        showTurn(next);
      }}
      // With a turn on screen the ring marks ITS row; with none
      // (Tab onto a list nobody has touched) the pane shows it.
      sx={reviewRow != null ? PANE_SX_CURSOR : PANE_SX_NO_CURSOR}
      rail={{ on: movesRail, onToggle: () => setMovesRail((v) => !v) }}
      filter={movesFilter.chip}
      order={{
        newestFirst: movesNewestFirst,
        onToggle: () => setMovesNewestFirst((v) => !v),
      }}
      graph={{
        open: movesGraph,
        onToggle: () => setMovesGraph((v) => !v),
        body: (
          <PaceGraph
            series={paceSeries}
            played={pacePlayed}
            champs={paceChamps}
            stageId={paceStage}
            stateKey="battle"
            height={CONTROLS.moves.graphH}
            kind={paceKind}
            allCap={paceCap}
            onPopOut={() => void api.paceOpen()}
          />
        ),
      }}
      stats={{
        open: movesStats,
        onToggle: () => setMovesStats((v) => !v),
        body: (
          <Profiler id="stats" onRender={renderTimed}>
            <BattleStats
              stateKey="battle"
              playing={previewEach}
              units={boardTeams.find((tm) => tm.is_player)?.units ?? []}
              history={history}
              upTo={reviewRow != null && !boardStats ? landedUpTo : null}
              ahead={statsAhead}
              soFar={boardStats?.soFar}
              trials={boardStats ? boardStats.trials : followingLive ? trials : null}
              trialsAhead={trialsAhead}
              timeline={timeline}
            />
          </Profiler>
        ),
      }}
      ahead={
        inBattle && advised
          ? {
              // The every-turn switch and how long the ask at
              // work still takes — the same on both screens.
              ...aheadControls(busy),
              onPlay: () => askNow(),
              continues: pausedStands,
              goDetail: previewKey ? undefined : t("battle.previewBackToLive"),
              locked: runLocked,
            }
          : undefined
      }
      best={advised ? bestPress : undefined}
    >
      {history.length === 0 && !playedAhead ? (
        <Typography variant="hint">{t("battle.noMovesYet")}</Typography>
      ) : movesFilter.on && shownMoves.length === 0 && !shownPlayedAhead?.entries.length ? (
        <Typography variant="hint">{t("battle.movesFilterNone")}</Typography>
      ) : (
        <Profiler id="move list" onRender={renderTimed}>
          <MoveList
            entries={shownMoves}
            focusKey={movesFilter.key}
            current={reviewRow ?? (fightOver ? -1 : history.length - (inProgress ? 0 : 1))}
            now={reviewRow == null}
            inProgress={inProgress}
            onPick={(row) => showTurn(row, true)}
            rail={movesRail}
            newestFirst={movesNewestFirst}
            trialName={trialName}
            // Folded or not: the rail drops the numbers, never
            // the moves played ahead.
            playedAhead={shownPlayedAhead && { ...shownPlayedAhead, end: aheadEndRow }}
            link={aheadLink}
            end={movesFilter.on ? null : movesEnd}
            decisions={decisions}
            highlight={
              selectedEntry
                ? {
                    ownerId: selectedEntry.unit.owner_id,
                    id: selectedEntry.unit.id,
                  }
                : null
            }
          />
        </Profiler>
      )}
    </MovesCard>
  );

  return (
    // A phone's page scrolls as one — only its tab strip stays.
    <Stack ref={pageRef} spacing={1} sx={foldTools ? { minHeight: "100%" } : { height: "100%" }}>
      {/* The top bar: which fight, where in it, and the team that plays. */}
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: "center",
          // A phone's bar is ONE line; its secondary verbs fold
          // into ⋯ (`foldTools`).
          flexWrap: foldTools ? "nowrap" : "wrap",
          rowGap: CONTROLS.gap.toolbar,
        }}
      >
        <FightNav
          live={followingLive}
          onLive={() => {
            setFightPick(null);
            setReviewRow(null);
          }}
          onOlder={
            archOlder
              ? () => viewArchived(archOlder.key)
              : effFight > 0
                ? () => showFight(effFight - 1)
                : undefined
          }
          onNewer={
            archNewer
              ? () => viewArchived(archNewer.key)
              : effFight < fights.length - 1
                ? () => showFight(effFight + 1)
                : undefined
          }
        />
        {/* Only a PAST battle has a verdict: a live one is still being
            fought, and the staging view shows none. */}
        <Box sx={foldTools ? { flex: 1, minWidth: 0, display: "flex" } : { display: "contents" }}>
          <FightPick
            name={showingFight ? shownFightLabel : undefined}
            won={showingFight && !(inBattle && showingLiveFight) ? fightMeta?.won : null}
            disabled={!account}
            onOpen={setPastAt}
            grow={foldTools}
          />
        </Box>
        {account && pastAt && (
          <FightSeedMenu
            anchor={pastAt}
            accountId={account.accountId}
            roster={fightRoster}
            champOf={(id) => fightRosterById.get(id) ?? null}
            onClose={() => setPastAt(null)}
            onPick={(pick) => pick.key != null && viewArchived(pick.key)}
            // A battle to WATCH: one whose champions are gone still counts.
            keepUnfieldable
            fightsOnly
          />
        )}
        {!foldTools && <Box sx={{ flex: 1 }} />}
        {/* ONE DOOR to the whole bar's worth of questions — stored teams, the
            squad in the game, champions ticked into an unnamed team, and the
            past battles the fight picker used to list beside this. Pick
            makes something the subject (and fields it in the game); View
            shows a battle without touching what will be played. */}
        {account && pickingSubject && (
          <BattleSubjectDialog
            data={account}
            heroOf={heroOf}
            team={subjectTeam}
            fielded={fieldedTeams}
            pickerPlace={pickerPlace}
            adHocMembers={adHocMembers}
            champOf={(id) => fightRosterById.get(id) ?? null}
            // The team's last fight, from the archive this page lists: newest
            // is last, so the search runs from the end.
            lastRunMs={(id) =>
              [...fights].reverse().find((f) => f.team_id === id)?.started_ms ?? null
            }
            onPickTeam={(id, fieldNow) => {
              // A named team REPLACES the unnamed one: two subjects on screen
              // is the contradiction this dialog exists to end.
              setAdHocMembers([]);
              setPickedTeamId(id);
              // …and it goes onto the game's picker, where one is open.
              const picked = teamById(id);
              if (fieldNow && picked) fieldInGame(picked.slots);
            }}
            onApplyMembers={takeAdHoc}
            onSeedFromFight={(pick, fieldNow) =>
              takeAdHoc(
                pick.members.map((m) => m.heroId),
                fieldNow,
              )
            }
            onViewFight={viewArchived}
            // A past battle keeps its OWN squad: the champions, the build
            // they wore that day and the stage it ran on.
            onSaveFight={(pick) => setNamingTeam({ kind: "fight", pick })}
            // GO THERE: the game moves. `open_place` navigates AND taps the
            // stage, which raises the champion picker — so the squad goes in
            // right behind it and the screen arrives ready to fight. Nothing
            // is started: that decision stays the user's.
            onGoToPlace={(place, heroIds) => {
              void api
                .openPlace(place)
                // The place we JUST navigated to, not `pickerPlace`: that is
                // a 2s poll and still holds the old screen this tick, so
                // reading it here fields nobody.
                .then(() => fieldInGame(fieldAdHoc(heroIds, place, "")?.slots ?? []))
                // A refused open says why (a result waiting in game, a place
                // with no driver) rather than doing nothing on screen.
                .catch((e: unknown) => setExportNote({ ok: false, text: uiMsgFromError(t, e) }));
            }}
            onSaveAsTeam={() => setNamingTeam({ kind: "screen" })}
            saveAsTeamReason={saveAsTeamReason}
            onClose={() => setPickingSubject(false)}
            // The SHARED tags path, the one `agentHost` writes through too:
            // tags belong to the account, not to the page that edits them.
            onSaveTags={(tags) => void saveTagsToStore(account.accountId, tags)}
          />
        )}
        {/* EQUIP TEAM from the Run card: the shared preview → confirm walk
            the Teams page runs, over the members Play fields. */}
        {account && savedSubject && equipping && (
          <EquipPlanDialog
            data={account}
            heroOf={heroOf}
            title={t("teams.equipPlanTitle", { name: markName(savedSubject.name) })}
            targets={teamEquipTargets(t, savedSubject, equipping, pieceById)}
            savedOf={savedOfTeam(savedSubject)}
            onSaveTags={(tags) => void saveTagsToStore(account.accountId, tags)}
            onClose={() => setEquipping(null)}
          />
        )}
        {/* The Team list during a battle by hand: the squad on the board,
            and only the teams whose champions are the ones fighting. */}
        {account && (
          <PickMenu
            anchorEl={handMenuAt}
            open={handMenuAt != null && handFight}
            onClose={() => setHandMenuAt(null)}
            rowCount={handTeamIds.length + 1}
          >
            <MenuRow
              icon={<MenuIcon of="teamInGame" />}
              label={t("battleRun.gameTeam")}
              detail={t("battleRun.playedByHand")}
              onClick={() => {
                setPickedTeamId(GAME_TEAM_ID);
                setHandMenuAt(null);
              }}
            />
            <TeamPickRows
              teams={account.teams}
              ids={handTeamIds}
              teamId={subjectTeam?.id ?? null}
              champOf={(id) => fightRosterById.get(id) ?? null}
              lastRunMs={(id) =>
                [...fights].reverse().find((f) => f.team_id === id)?.started_ms ?? null
              }
              nowMs={nowMs}
              onPick={(id) => {
                setPickedTeamId(id);
                setHandMenuAt(null);
              }}
            />
          </PickMenu>
        )}
        {namingTeam != null && (
          <TeamNameDialog
            label={t("optimizer.teamNameLabel")}
            initial=""
            taken={Object.values(account?.teams.teams ?? {}).map((x) => x.name)}
            groups={account?.teams.groups ?? []}
            action={t("optimizer.saveTeam")}
            onSubmit={(name, group) => {
              void keepAsTeam(name, namingTeam, group);
              setNamingTeam(null);
            }}
            onClose={() => setNamingTeam(null)}
          />
        )}
        {/* A picture of the cards, onto the clipboard.
            One button whose subject follows the screen — both teams during a
            fight, the cards on screen otherwise — so there is nothing to pick
            at the moment you want the picture. */}
        <ShotButton
          label={t(shotLabel)}
          dead={canShoot ? undefined : t("battle.shotNothing")}
          pictures={async () => {
            const subject = shotSubject();
            return subject ? [await shotBytes(subject)] : [];
          }}
          stem={() => {
            const subject = shotSubject();
            return subject?.kind === "cards" ? subject.heading : t(shotLabel);
          }}
        />
        {foldTools ? (
          <>
            <MoreButton onOpen={setToolsAt} />
            <RowMenu
              at={toolsAt}
              onClose={() => setToolsAt(null)}
              act={[
                <MenuRow
                  key="video"
                  icon={<MenuIcon of="battleVideo" />}
                  label={t("battle.video")}
                  disabled={!history.length}
                  onClick={() => {
                    setToolsAt(null);
                    setVideoOpen(true);
                  }}
                />,
                <MenuRow
                  key="trees"
                  icon={<MenuIcon of="searchTrees" />}
                  label={t("battle.searchTrees")}
                  onClick={() => {
                    setToolsAt(null);
                    void api
                      .searchTreeOpen(shownKey || undefined)
                      .catch((e: unknown) =>
                        setExportNote({ ok: false, text: uiMsgFromError(t, e) }),
                      );
                  }}
                />,
                <MenuRow
                  key="export"
                  icon={<MenuIcon of="exportFile" />}
                  label={t("battle.exportJson")}
                  disabled={!fights.length}
                  onClick={() => {
                    setToolsAt(null);
                    void exportJson();
                  }}
                />,
                <MenuRow
                  key="import"
                  icon={<MenuIcon of="importFile" />}
                  label={t("battle.import")}
                  onClick={() => {
                    setToolsAt(null);
                    fileRef.current?.click();
                  }}
                />,
              ]}
            />
          </>
        ) : (
          <>
            {/* The page's verbs, one glyph each with its words in the hover:
                no ⋯ menu repeating them. */}
            <IconLabel label={t("battle.video")}>
              <Button
                aria-label={t("battle.video")}
                disabled={!history.length}
                onClick={() => setVideoOpen(true)}
              >
                <MovieRounded fontSize="small" />
              </Button>
            </IconLabel>
            {/* The search-tree window, as Settings opens it — on the battle on
            screen where it has trees; the window falls back to the newest
            one that has, and says how to record them where none has. */}
            <IconLabel label={t("battle.searchTrees")}>
              <Button
                aria-label={t("battle.searchTrees")}
                onClick={() =>
                  void api
                    .searchTreeOpen(shownKey || undefined)
                    // A window that would not open says why, as Settings' does.
                    .catch((e: unknown) => setExportNote({ ok: false, text: uiMsgFromError(t, e) }))
                }
              >
                <AccountTreeRounded fontSize="small" />
              </Button>
            </IconLabel>
            <IconLabel label={t("battle.exportJson")}>
              <Button
                aria-label={t("battle.exportJson")}
                disabled={!fights.length}
                onClick={() => void exportJson()}
              >
                <DownloadRounded fontSize="small" />
              </Button>
            </IconLabel>
            <IconLabel label={t("battle.import")}>
              <Button aria-label={t("battle.import")} onClick={() => fileRef.current?.click()}>
                <FileUploadRounded fontSize="small" />
              </Button>
            </IconLabel>
          </>
        )}
        {/* A move played ahead: its menu (`aheadMenuRows`). */}
        <RowMenu
          at={aheadMenu?.at ?? null}
          onClose={() => setAheadMenu(null)}
          heading={aheadMenu ? t("move.rowTitle", { turn: aheadMenu.e.turn ?? "" }) : null}
          name={
            aheadMenu
              ? t("battle.aheadMenuName", {
                  name: markName(actorLabel(t, aheadMenu.e)),
                  slot: historySkillLabel(aheadMenu.e) ?? "",
                })
              : undefined
          }
          act={aheadMenu ? aheadMenuRows(aheadMenu.e) : undefined}
        />
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json,.zst"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFight(f);
            e.target.value = "";
          }}
        />
      </Stack>

      {exportNote && (
        <Typography
          variant="tint"
          sx={{
            color: exportNote.ok ? "success.main" : "error.main",
            wordBreak: "break-all",
          }}
        >
          {exportNote.text}
        </Typography>
      )}
      {/* NO GOAL HEADER HERE: the team's rules as a
          band above the board came and went with every fight of a run, and
          each coming and going moved the whole screen. The goal is the
          team's, on its Battle plan tab; this screen shows the battle. */}

      {/* THE GATE IS `showingFight`, the one fact, and the HELD frame for
          geometry. Whether there is a fight to draw at all is a fact, so it
          never reads the held frame: gating on `snap` alone is what made
          pressing Live do nothing after looking at a fight
          — the previous frame was still held, its own
          `in_battle` captured true, so the board kept winning and the
          staging cards never appeared. But gating on `liveSnap` itself is
          the opposite bug: a reviewed turn is a FETCH, `liveSnap` reads null
          until it lands, and the whole board — the moves pane with it —
          unmounted on every arrow key. The pane lost focus with its DOM
          node, so the second key press went to `<body>`
          ("the cursor keys don't work in the moves card").
          `showingFight` says whether a fight is on screen without waiting
          for the frame; `snap` keeps the geometry standing while it loads. */}
      {/* THE BODY IS THE OPTIMIZER'S SHAPE (option A): the board
          or the staging view on the left, and a rail of pinned cards on the
          right — ◆ RUN (what the next press does, and the press) and ◆ RECORD
          (the run's report) — the same column the Optimizer keeps its Run
          and Run queue cards in. */}
      {/* On a phone too the Run bar stands in sight — who plays,
          where, and Play or Stop are the page's main verbs; only the
          settings wait behind its glyph. */}
      {runBar && runCardOf({ more: recordCard })}
      <Stack direction="row" spacing={CONTROLS.gap.section} sx={{ flex: 1, minHeight: 0 }}>
        <Profiler id="battle board column" onRender={renderTimed}>
          <Stack spacing={CONTROLS.gap.section} sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {holdBoard && snap && snap.teams.length > 0 ? (
              <>
                {aheadBanner}
                {oneView && (
                  // The strip is all that stays while the page
                  // scrolls (`HeadBand`'s pin, not its pull into the padding,
                  // which laid the band over the Join row's foot). Pinned at
                  // the scroll box's padding edge, it covers that padding too
                  // (`::before`): rows scrolled under it never show above it.
                  // A page that is no phone does not scroll: no pin there.
                  <HeadBand
                    off={!phone}
                    sx={{
                      top: 0,
                      "&&&": { mt: 0, pt: 0 },
                      "&::before": {
                        content: '""',
                        position: "absolute",
                        insetInline: 0,
                        bottom: "100%",
                        height: (t: Theme) => `var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)})`,
                        bgcolor: "background.default",
                      },
                    }}
                  >
                    <ViewTabs
                      value={phoneView}
                      onChange={setPhoneView}
                      ariaLabel={t("battle.boardTurnsAria")}
                      tabs={[
                        { value: "board", label: t("battle.board") },
                        { value: "turns", label: t("battle.turns") },
                      ]}
                    />
                  </HeadBand>
                )}
                {/* A phone keeps the turn order with the board it reads. */}
                {!(foldTools && phoneView === "turns") && (
                  <Profiler id="turn rail" onRender={renderTimed}>
                    <TurnRail
                      snapshot={aheadBoard ?? rawSnap ?? snap}
                      acting={aheadBoard ? boardActor : activeUnit(rawSnap)}
                      sourceOf={railSourceOf}
                    />
                  </Profiler>
                )}
                {/* The board and the sheet scroll together on the left; the move
              list scrolls on its own beside them. The page never scrolls
              down; a page too narrow for the board's floor and the move
              list shows them one at a time (`oneView`) instead of squeezing
              the cards. */}
                <Box
                  sx={{
                    flex: 1,
                    minHeight: 0,
                    minWidth: 0,
                    overflowX: oneView ? "hidden" : "auto",
                    // THE PAGE'S GAPS: the teams' columns are the page's
                    // scroll boxes (`SCROLL_END`), so this box reaches
                    // into the gap under the page for them, and the moves
                    // card beside them (`MovesCard`, a group) keeps the gap
                    // as its margin.
                    "&&": { mb: "calc(-1 * var(--rm-end, 0px))" },
                    "--rm-gap": "var(--rm-end, 0px)",
                    "& > [role=group]": { mb: "var(--rm-gap)" },
                    ...(foldTools && { flex: "0 0 auto", overflowX: "visible" }),
                    display: "grid",
                    gridTemplateColumns: oneView
                      ? "minmax(0, 1fr)"
                      : `minmax(${CONTROLS.battle.boardMinW}px, 1fr) ${movesW}px`,
                    transition: (th) => th.transitions.create("grid-template-columns"),
                    gap: CONTROLS.gap.section,
                  }}
                >
                  {!(oneView && phoneView === "turns") && (
                    <Box
                      ref={boardRef}
                      data-ahead-board={aheadBoard ? "true" : undefined}
                      // A board played ahead wears no frame:
                      // the banner above it already says which board it is.
                      sx={{
                        minWidth: 0,
                        // Each team scrolls on its own; a phone's page scrolls.
                        overflowY: sideBySide ? "hidden" : "visible",
                      }}
                    >
                      <Profiler id="board cards" onRender={renderTimed}>
                        <Stack
                          direction={phone ? "column" : "row"}
                          spacing={sideBySide ? 0 : 1.5}
                          sx={{
                            alignItems: phone ? "stretch" : "flex-start",
                            ...(sideBySide && {
                              display: "grid",
                              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                              gridTemplateRows: "minmax(0, 1fr)",
                              height: "100%",
                              columnGap: CONTROLS.gap.wrap,
                              alignItems: "stretch",
                            }),
                          }}
                        >
                          {boardTeams.map((team) => (
                            <Box
                              key={team.index}
                              data-side={team.is_player ? "ours" : "theirs"}
                              sx={
                                sideBySide
                                  ? {
                                      ...SCROLL_COLUMN,
                                      minWidth: 0,
                                      gridRow: 1,
                                      gridColumn: team.is_player ? 1 : 2,
                                      scrollbarGutter: "stable",
                                      // The box round the board reaches into
                                      // the page's gap already.
                                      "&&": { mb: 0 },
                                      // The gap under the last card is the
                                      // page's, not the cards' spacing too.
                                      "& > :last-child": { mb: 0 },
                                    }
                                  : { flex: 1, minWidth: 0 }
                              }
                            >
                              {heading(team.is_player)}
                              {team.units
                                .filter((u) => standing(u, team.is_player))
                                .map((u) => (
                                  <BoardCard
                                    wide={wideCards}
                                    // The board played ahead is the same battle: its
                                    // builds are the live setup's.
                                    gear={gearOfUnit(snap?.setup?.builds, u, team.is_player)}
                                    leads={leads(u, team.is_player)}
                                    source={boardSourceOf(u, team.is_player, aheadBoard != null)}
                                    key={u.slot}
                                    unit={u}
                                    selected={selectedEntry?.unit === u}
                                    pinned={selected === unitKeyOf(team.index, u)}
                                    next={boardNext === u}
                                    ctx={boardCtx}
                                    diff={aheadBoard ? diffUnit(liveUnitOf(u), u) : undefined}
                                    animate
                                    // Click pins the champion; clicking the pinned card
                                    // again releases it back to follow-the-turn.
                                    selKey={unitKeyOf(team.index, u)}
                                    onSelectKey={pinCard}
                                    // What the acting ally's skills would do to her,
                                    // asked once her card is pointed at.
                                    peekKey={aheadBoard ? null : cardKey(u)}
                                    onPeekKey={peekCard}
                                    incoming={shownDmg?.get(cardKey(u)) ?? null}
                                    totals={
                                      (aheadTotals &&
                                        (aheadTotals.get(unitTotalsKey(u)) ?? ZERO_TOTALS)) ??
                                      gameTotals?.get(unitTotalsKey(u)) ??
                                      (history.length
                                        ? (totals.get(unitTotalsKey(u)) ?? ZERO_TOTALS)
                                        : null)
                                    }
                                    skillText={skillText}
                                  />
                                ))}
                            </Box>
                          ))}
                        </Stack>
                      </Profiler>
                    </Box>
                  )}
                  {!(oneView && phoneView === "board") && movesCard}
                </Box>
              </>
            ) : (
              <Stack
                spacing={CONTROLS.gap.section}
                sx={{ minHeight: 0, overflowY: "auto", ...SCROLL_END }}
              >
                {/* The line says the screen is empty — so only when it is: the
                  cards below say it better when there are any. */}
                {!(followingLive && account && shownChamps.length > 0) && (
                  <Typography variant="body">
                    {!online
                      ? hoverMarks(t("battle.offline", { page: t("nav.home") }))
                      : // "Nothing recorded" only once the archive has been read
                        // to the end and holds nothing either: fights kept on
                        // disk are recorded too.
                        timeline.length || archived.length || !sources?.done
                        ? t("battle.noLiveBattle")
                        : t("battle.nothingRecorded")}
                  </Typography>
                )}
                {/* No fight yet, but the game's own picker may already hold a squad
              — so Live shows WHO is standing there and what they bring, which
              is the one thing this page could say and did not. Live only: a
              reviewed turn is a record, and the picker is now. */}
                {followingLive && account && shownChamps.length > 0 && (
                  <Stack spacing={CONTROLS.gap.wrap}>
                    {/* The heading says WHAT the cards are, and — where this place
                  buffs them — what the second stat column is. It lives here
                  rather than on each card because the card's box is fixed and
                  clipped: a line inside it would push a stat row out. */}
                    <GroupLabel>
                      {squadPlus == null
                        ? t(shownHeading)
                        : t("battle.cardsWithBonus", {
                            what: t(shownHeading),
                            area: areaName(squadPlus.area) ?? "",
                          })}
                    </GroupLabel>
                    {/* A GAP, not `spacing`: spacing is a left margin on every card
                      but the first, so a wrapped row started indented. */}
                    <Stack direction="row" sx={{ flexWrap: "wrap", gap: CONTROLS.gap.wrap }}>
                      {shownChamps.map((c) => (
                        <ChampCard
                          key={c.id}
                          champ={c}
                          data={account}
                          heroOf={heroOf}
                          rosterDamage={rosterDamage}
                          here={hereOf(c)}
                        />
                      ))}
                    </Stack>
                  </Stack>
                )}
              </Stack>
            )}
          </Stack>
        </Profiler>
        <Profiler id="battle rail (Run, Record)" onRender={renderTimed}>
          {account && !runBar && (
            <Stack
              spacing={1.5}
              sx={{
                width: CONTROLS.battleRail,
                flexShrink: 0,
                ...SCROLL_COLUMN,
                ...FILL_COLUMN_END,
              }}
            >
              {runCardOf()}
              {recordCard}
            </Stack>
          )}
        </Profiler>
      </Stack>

      <VideoDialog
        open={videoOpen}
        onClose={() => setVideoOpen(false)}
        fight={effFight}
        fights={fights}
        moves={history.length}
      />
    </Stack>
  );
}

function VideoDialog({
  open,
  onClose,
  fight,
  fights,
  moves,
}: {
  open: boolean;
  onClose: () => void;
  fight: number;
  fights: FightMeta[];
  /** How many move rows the fight has — the video's frames. */
  moves: number;
}) {
  const [turnsPerSec, setTurnsPerSec] = useState(1);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<ExportPhase | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  const render = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress(0);
    setPhase(null);
    try {
      const path = await exportFightVideo({
        t,
        fight,
        startedMs: fights[fight]?.started_ms ?? null,
        label: fights[fight]?.opponent || t("battle.unnamedFight", { n: fight + 1 }),
        turnsPerSec,
        onProgress: (done, total) => setProgress(Math.round((done / total) * 100)),
        onPhase: setPhase,
      });
      setResult(path);
    } catch (err) {
      setError(uiMsgFromError(t, err));
    }
    setPhase(null);
    setBusy(false);
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={t("battle.exportVideo")}
      // A render in flight must not be dismissed out from under itself.
      keepOpen={busy}
      cancel={{ label: t("common.close") }}
      action={{
        label: busy ? t("battle.rendering", { percent: progress }) : t("battle.render"),
        onClick: () => void render(),
        disabled: busy || !moves,
      }}
    >
      <Stack spacing={1.5} sx={{ mt: CONTROLS.gap.wrap }}>
        <Typography variant="note">{t("battle.videoTurns", { n: moves })}</Typography>
        <TextField
          select
          label={t("battle.pace")}
          value={turnsPerSec}
          onChange={(e) => setTurnsPerSec(Number(e.target.value))}
          disabled={busy}
        >
          <MenuItem value={0.5}>{t("battle.paceStudy")}</MenuItem>
          <MenuItem value={0.75}>{t("battle.pace075")}</MenuItem>
          <MenuItem value={1}>{t("battle.pace1")}</MenuItem>
          <MenuItem value={2}>{t("battle.paceSkim")}</MenuItem>
        </TextField>
        {busy && (
          <>
            <LinearProgress variant="determinate" value={progress} />
            {/* Which phase, not just how far: reading turns and loading art
                  both show 0% while they work, and silence there reads as a
                  hang. */}
            {phase && (
              <Typography variant="hint">
                {t("battle.phase", { phase: t(EXPORT_PHASE_KEY[phase]) })}
              </Typography>
            )}
          </>
        )}
        {result && (
          <Typography variant="good" sx={{ wordBreak: "break-all" }}>
            {t("battle.videoSaved", { path: result })}
          </Typography>
        )}
        {error && <Typography variant="bad">{error}</Typography>}
      </Stack>
    </AppDialog>
  );
}
