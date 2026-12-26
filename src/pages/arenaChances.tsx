// ARENA STATS' CHANCES — the enemy list with each enemy's chance and
// verdict, and why the list's pick (or an enemy clicked) would play.
// The list is the one a playing step reads; else the one the player has open
// in the game (read only, never opened: opening a screen is a write); else
// the last list read in this session, with its time and where it came from.
// A past battle's reasons are its win chance's hover (`BattleWhy`).

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import BarChartRounded from "@mui/icons-material/BarChartRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import { api, type ArenaBoard, type ArenaKind, type SavedTeam } from "../api";
import { isListBattle, type ArenaBattle, type ArenaLog } from "../arenaLog";
import {
  appArenaTeams,
  hasEveryTeam,
  sameList,
  arenaPlaceOf,
  learnFromConfig,
  LEG_WAYS,
  pvpWays,
  matchIsQuick,
  newArenaStep,
  arenaPickOf,
  TAG_WAYS,
  tagBattleWay,
  withEveryTeam,
  type ArenaPick,
  type ArenaTeamWay,
  type BoardPlan,
  type StepAt,
} from "../arenaPlan";
import { uiMsgFromError } from "../appMessages";
import { placeLabel } from "../fightPlace";
import { classicWayOf } from "../keyLegs";
import {
  Card,
  Explainer,
  FitScroll,
  HoverCard,
  IconLabel,
  markName,
  PickMenu,
  PickMenuHeading,
  PressSpinner,
  runCaretSx,
  runGroupSx,
  runPressSx,
  Toolbar,
  TRUNCATES,
  TruncatedText,
  useNowMs,
  ValueMenuRow,
  whenLabel,
} from "../components";
import { useT } from "../i18n";
import { useWindowShape } from "../responsive";
import { arenaStepAt, legFor, oneArenaBattle } from "../routine";
import {
  arenaStepSetup,
  everyTeamOn,
  lastArenaList,
  readShownList,
  routinesNow,
  useLastArenaList,
  useRoutine,
  useRoutines,
  type RoutineRunState,
} from "../routineRun";
import { useAccount } from "../optimizer/useAccount";
import { useApp, useBattleRun } from "../state";
import type { HeroOf } from "../teamFight";
import { CONTROLS } from "../theme";
import { ChanceGlyph } from "../glyphRegistry";
import { subjectOfEpochKey, useKeyedResult } from "../uiSession";
import {
  EnemiesNow,
  enemyOfBattle,
  keptPick,
  pickTeamKey,
  WhyCard,
  type DetailView,
} from "./RoutinePage";
import { teamName } from "./ArenaPage";
import { useDayStartMs } from "./routineCards";

/** How often the tab asks whether the game shows the arena's list. The game
 *  says nothing when its screen changes, so the tab asks while it shows. */
const SCREEN_LOOK_MS = 3000;

/** The game's saved teams, read while the game is connected; null until
 *  read (and while it is not connected). */
function useSavedTeams(): readonly SavedTeam[] | null {
  const { data } = useAccount();
  const { online, syncEpoch } = useApp();
  const [read, write] = useKeyedResult<SavedTeam[]>({ subjectOf: subjectOfEpochKey });
  const key = `${data?.accountId}:${online}|${syncEpoch}`;
  useEffect(() => {
    if (!online) return;
    let on = true;
    void api
      .arenaSavedTeams()
      .catch(() => [])
      .then((v) => on && write(key, v));
    return () => {
      on = false;
    };
  }, [online, key, write]);
  return read(key);
}

/** What a list is weighed with, as it is when it is weighed: a read outlives
 *  the render that asked for it. */
function useWeighWith(log: ArenaLog) {
  const { data } = useAccount();
  const { config } = useApp();
  const ref = useRef({ data, config, log });
  useEffect(() => {
    ref.current = { data, config, log };
  });
  return ref;
}

/** THE LIST THE PLAYER HAS OPEN IN THE GAME: read at once and again when the
 *  screen opens anew or shows a new list, while no routine plays. Every read
 *  is kept as the last list (`readShownList`). Answers whether the screen is
 *  open now, whether its list is being read, and a look to ask for at once. */
function useShownList(kind: ArenaKind, watch: boolean, log: ArenaLog) {
  const { data } = useAccount();
  // Nothing to weigh the list with until the account is read.
  const accountId = watch ? (data?.accountId ?? null) : null;
  // When the list now open was read; null, the screen is not open. The time,
  // not a flag: a new list read while the screen stays open shows too.
  const [readAt, setReadAt] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const lookRef = useRef<() => Promise<void>>(async () => {});
  const withRef = useWeighWith(log);
  useEffect(() => {
    if (accountId == null) return;
    let alive = true;
    let looking: Promise<void> | null = null;
    let wasOpen = false;
    let listAt: number | null = null;
    const lookOnce = async () => {
      try {
        const shown = await api.arenaShown(kind).catch(() => false);
        if (!alive) return;
        // A list already read is read again only when it is a new one.
        let fresh = shown && !wasOpen;
        if (shown && !fresh && listAt != null) {
          const f = await api.arenaFreeRefresh(kind).catch(() => null);
          fresh = f != null && f.refreshedMs !== listAt;
        }
        wasOpen = shown;
        if (!fresh) {
          if (!shown) setReadAt(null);
          return;
        }
        setReading(true);
        const w = withRef.current;
        const list =
          w.data && (await readShownList(kind, w.data, w.config, w.log).catch(() => null));
        if (!alive) return;
        // Not read after all: the next look reads it.
        wasOpen = list != null;
        if (list) listAt = list.board.refreshedMs;
        setReadAt(list?.atMs ?? null);
      } finally {
        looking = null;
        if (alive) setReading(false);
      }
    };
    const look = () => (looking ??= lookOnce());
    const poll = () => {
      if (!looking && document.visibilityState === "visible") void look();
    };
    // A look under way may have asked before the screen opened: one more.
    lookRef.current = async () => {
      await looking;
      if (alive) await look();
    };
    poll();
    const timer = window.setInterval(poll, SCREEN_LOOK_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
      setReadAt(null);
      setReading(false);
    };
  }, [kind, accountId, withRef]);
  return {
    open: accountId != null && readAt != null,
    reading,
    lookNow: () => lookRef.current(),
  };
}

/** EVERY ROUTINE'S TEAMS ON A LIST A STEP READ, which it planned with its own
 *  teams only: weighed here, while the tab shows, after the step's plan is
 *  drawn. The same list read again keeps the chances until the new ones are
 *  in. Null: nothing to add, or not weighed yet. */
function useEveryTeam(
  src: { board: ArenaBoard | null; plan: BoardPlan | null } | null,
  log: ArenaLog,
) {
  const { data } = useAccount();
  const [every, setEvery] = useState<
    (Awaited<ReturnType<typeof everyTeamOn>> & { board: ArenaBoard }) | null
  >(null);
  const withRef = useWeighWith(log);
  const board = src?.plan && !hasEveryTeam(src.plan) ? src.board : null;
  const accountId = data?.accountId;
  useEffect(() => {
    if (!board || accountId == null) return;
    let alive = true;
    // After the paint: weighing holds the page for a moment.
    const timer = window.setTimeout(() => {
      const w = withRef.current;
      if (w.data)
        void everyTeamOn(board, w.data, w.config, w.log)
          .then((x) => alive && setEvery({ ...x, board }))
          // The step's own picks stand.
          .catch(() => {});
    });
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [board, accountId, withRef]);
  return board && every && sameList(every.board, board) ? every : null;
}

export function ChancesTab(props: {
  kind: ArenaKind;
  log: ArenaLog;
  onSave: (log: ArenaLog) => void;
  heroOf: HeroOf;
  run: RoutineRunState | null;
}) {
  const t = useT();
  const { narrow } = useWindowShape();
  const now = useNowMs();
  const { online } = useApp();
  const { data } = useAccount();
  const { kind, run } = props;
  const [pickedEnemy, setPickedEnemy] = useState<number | null>(null);
  // The team picked on that enemy (`pickTeamKey`); null, their best.
  const [pickedTeam, setPickedTeam] = useState<string | null>(null);
  // The list: the one a playing step reads now, else the one open in the
  // game, else the last one read.
  const live = run && !run.done && run.arena?.board?.kind === kind ? run.arena : null;
  const screen = useShownList(kind, online && !(run && !run.done), props.log);
  const lastRead = useLastArenaList(data?.accountId, kind);
  const last = live ? null : lastRead;
  const src = live ?? last;
  const every = useEveryTeam(src, props.log);
  const view: DetailView | null = src
    ? {
        board: src.board,
        plan: src.plan && every ? withEveryTeam(src.plan, every.plan) : src.plan,
        next: src.plan?.next ?? null,
        saved: every?.saved ?? src.saved,
        kind,
        ofStep: every != null,
      }
    : null;
  // The list's own teams (the game's and ours) name its picks.
  const gameSaved = useSavedTeams();
  const saved = view?.saved ?? gameSaved;
  const row = view?.plan?.rows.find((r) => r.enemy.userId === pickedEnemy);
  const rowPick =
    (pickedTeam != null && row?.all?.find((x) => pickTeamKey(x.pick) === pickedTeam)?.pick) ||
    row?.pick ||
    null;
  const why = rowPick ?? view?.next ?? null;
  // The step the shown pick was weighed for: Play plays it on that step.
  const whyAt =
    view?.plan?.rows
      .find((r) => r.enemy.userId === why?.enemy.userId)
      ?.all?.find((x) => why && pickTeamKey(x.pick) === pickTeamKey(why))?.at ?? null;

  const source = live
    ? t("arena.chancesLive")
    : last && screen.open && last.shown
      ? t("arena.chancesScreen")
      : last
        ? t(last.shown ? "arena.chancesLastScreen" : "arena.chancesLast", {
            when: whenLabel(t, last.atMs, now).short,
          })
        : "";
  return (
    <Box
      sx={{
        // The list and its Why side by side from the medium class up, the
        // list scrolling in its card; one above the other in a narrow
        // window, where the page scrolls. By the class alone, never by how
        // the lanes would pack (`docs/ui-rules.md`, "One vertical scrollbar
        // in a stack").
        display: "grid",
        gridTemplateColumns: narrow ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))",
        gap: CONTROLS.gap.section,
        alignItems: "start",
      }}
    >
      <Card
        title={t("routine.enemiesNow")}
        badge={
          <TruncatedText
            data-testid="chances-source"
            variant="hint"
            sx={TRUNCATES}
            text={source || " "}
          />
        }
      >
        {view ? (
          <FitScroll sx={{ p: CONTROLS.gap.wrap }}>
            <EnemiesNow
              view={view}
              log={props.log}
              heroOf={props.heroOf}
              onSave={props.onSave}
              picked={pickedEnemy}
              onPickEnemy={(id) => {
                setPickedEnemy(id);
                setPickedTeam(null);
              }}
              pickedTeam={pickedTeam}
              onPickTeam={(id, team) => {
                setPickedEnemy(id);
                setPickedTeam(team);
              }}
            />
          </FitScroll>
        ) : (
          <FitScroll>
            <Stack spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "flex-start" }}>
              <Typography variant="hint">{t("arena.chancesNone")}</Typography>
              <OpenArena kind={kind} reading={screen.reading} onOpened={screen.lookNow} />
            </Stack>
          </FitScroll>
        )}
      </Card>
      <Card
        title={t("routine.why")}
        badge={
          why &&
          !live && (
            // Another battle starts at its own step's way.
            <PlayThis
              key={`${why.enemy.userId}:${pickTeamKey(why)}`}
              kind={kind}
              pick={why}
              at={whyAt}
              saved={saved ?? []}
              heroOf={props.heroOf}
            />
          )
        }
      >
        {/* Its own column: what does not fit scrolls in the card, never the
            tab (`docs/ui-rules.md`, "Each column scrolls on its own"). */}
        <FitScroll>
          {why ? (
            <WhyCard next={why} saved={saved ?? []} heroOf={props.heroOf} />
          ) : (
            <Typography variant="hint">{t("routine.whyNone")}</Typography>
          )}
        </FitScroll>
      </Card>
    </Box>
  );
}

/** A battle or a routine plays: neither press here may move the game. */
function useGameTaken(): boolean {
  const { battleRun } = useBattleRun();
  const { run } = useRoutine();
  return (battleRun != null && !battleRun.done) || (run != null && !run.done);
}

/** PLAYS THE BATTLE "Why this battle" explains: its team or teams against
 *  its enemy, once, as the step they were weighed for plays them (their
 *  gear, their way). The caret picks another way for this battle. Dead
 *  while the game is not connected or a battle or a routine plays. */
function PlayThis(props: {
  kind: ArenaKind;
  pick: ArenaPick;
  at: StepAt | null;
  saved: readonly SavedTeam[];
  heroOf: HeroOf;
}) {
  const t = useT();
  const { online } = useApp();
  const taken = useGameTaken();
  const ctl = useRoutine();
  const { data } = useAccount();
  const [routines] = useRoutines(data?.accountId ?? null);
  // The way the team's step plays it, as its routine would: Classic the
  // team's way, Tag Team quick when every team is, else one way when all
  // three share it. Null (Tag Team's teams differ): each plays its own.
  const stepNow = arenaStepAt(routines, props.at)?.step ?? newArenaStep(props.kind);
  const ids = props.pick.teamIds;
  const stepWay: ArenaTeamWay | null =
    props.kind === "classic"
      ? classicWayOf(
          stepNow,
          data?.teams,
          props.saved.find((s) => s.id === ids[0]) ?? { id: ids[0] ?? 0, heroIds: [] },
        )
      : matchIsQuick(stepNow, ids)
        ? "quick"
        : new Set(ids.map((id) => tagBattleWay(stepNow, id))).size === 1
          ? tagBattleWay(stepNow, ids[0] ?? 0)
          : null;
  // A way picked in the menu, for this battle; null, the step's.
  const [picked, setPicked] = useState<ArenaTeamWay | null>(null);
  const way = picked ?? stepWay;
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const why = !online ? t("routine.playDead") : taken ? t("arena.playBusy") : null;
  const dead = why != null || !data;
  const play = async () => {
    if (!data) return;
    const one = oneArenaBattle(
      arenaStepAt(await routinesNow(data.accountId), props.at),
      props.kind,
      { teamIds: props.pick.teamIds, enemyId: props.pick.enemy.userId },
      picked,
      t("arena.playOneName", { arena: placeLabel(t, arenaPlaceOf(props.kind)) }),
    );
    await ctl.start(
      one,
      { data, heroOf: props.heroOf },
      { stepId: one.steps[0]!.id, shutDown: false },
    );
  };
  const ways = pvpWays<ArenaTeamWay>(props.kind === "classic" ? LEG_WAYS : TAG_WAYS);
  return (
    <Box sx={runGroupSx()}>
      <Explainer wrap tip={why ?? t("arena.playTip", { enemy: markName(props.pick.enemy.name) })}>
        <span style={{ display: "flex" }}>
          <Button
            variant="primary"
            startIcon={<PlayArrowRounded />}
            disabled={dead}
            onClick={() => void play()}
            sx={runPressSx(false)}
          >
            {way ? t(`teamFight.${way}`) : t("routine.play")}
          </Button>
        </span>
      </Explainer>
      <IconLabel label={t("battleRun.otherWays")}>
        <Button
          variant="primary"
          aria-label={t("battleRun.otherWays")}
          aria-haspopup="menu"
          disabled={dead}
          onClick={(e) => setMenu(e.currentTarget.parentElement)}
          sx={runCaretSx(dead)}
        >
          <ArrowDropDownRounded fontSize="small" />
        </Button>
      </IconLabel>
      <PickMenu
        anchorEl={menu}
        open={menu != null}
        onClose={() => setMenu(null)}
        alignEnd
        rowCount={ways.length}
        neverFilter
      >
        <PickMenuHeading>{t("teamFight.title")}</PickMenuHeading>
        {ways.map((w) => (
          <ValueMenuRow
            key={w}
            selected={w === way}
            label={t(`teamFight.${w}`)}
            detail={t(`teamFight.${w}Cost`)}
            onClick={() => {
              setPicked(w);
              setMenu(null);
            }}
          />
        ))}
      </PickMenu>
    </Box>
  );
}

/** OPENS THE ARENA IN THE GAME — the player's own press, never a poll:
 *  opening a screen moves the game. Dead while the game is not connected
 *  or a battle or a routine plays, and its hover says why. Once the screen
 *  is up, the tab's look at it reads the list (`onOpened`); a spinner beside
 *  the press turns until that list is in. */
function OpenArena(props: { kind: ArenaKind; reading: boolean; onOpened: () => Promise<void> }) {
  const t = useT();
  const { online } = useApp();
  const taken = useGameTaken();
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = busy || props.reading;
  const why = !online ? t("arena.openOffline") : taken ? t("arena.openBusy") : null;
  const open = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await api.arenaOpen(props.kind);
      await props.onOpened();
    } catch (e) {
      setFailed(uiMsgFromError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ alignItems: "flex-start" }}>
      <Toolbar>
        <Explainer wrap tip={why ?? undefined}>
          <Button disabled={why != null || waiting} onClick={() => void open()}>
            {t("arena.openInGame", { arena: placeLabel(t, arenaPlaceOf(props.kind)) })}
          </Button>
        </Explainer>
        <Stack
          role="status"
          direction="row"
          sx={{
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            visibility: waiting ? "visible" : "hidden",
          }}
        >
          <PressSpinner />
          <Typography variant="hint">{t("routine.readingList")}</Typography>
        </Stack>
      </Toolbar>
      {failed && <Typography variant="warn">{failed}</Typography>}
    </Stack>
  );
}

/** A past battle's reasons as it kept them; else worked out again now with
 *  the settings of the step that plays its arena. Null: none can be told. */
function useBattlePick(b: ArenaBattle, log: ArenaLog, gameSaved: readonly SavedTeam[] | null) {
  const { data } = useAccount();
  const { config } = useApp();
  const dayStartMs = useDayStartMs();
  const [routines] = useRoutines(data?.accountId ?? null);
  if (b.why) return { pick: keptPick(b, b.chance ?? 0, b.why), estimated: false };
  const leg = isListBattle(b) ? legFor(routines, b.kind) : null;
  if (!leg || !gameSaved || !data) return null;
  // In the gear its step puts on, as the run weighs it.
  const { saved, reads } = arenaStepSetup(data, leg.step, gameSaved);
  const pick: ArenaPick | null = arenaPickOf(
    leg.step,
    enemyOfBattle(b),
    b.teams.map((x) => x.id),
    log,
    saved,
    learnFromConfig(config, dayStartMs),
    reads.typeOf,
    reads.statsOf,
    reads.kitOf,
  );
  return pick && { pick, estimated: true };
}

/** "Why this battle" for one past battle, as its win chance's hover shows it. */
function BattleWhy(props: { b: ArenaBattle; log: ArenaLog; heroOf: HeroOf }) {
  const t = useT();
  const { b } = props;
  const { data } = useAccount();
  const last = isListBattle(b) ? lastArenaList(data?.accountId, b.kind) : null;
  const gameSaved = useSavedTeams();
  // The game's teams and ours name the battle's teams.
  const saved = gameSaved ? [...gameSaved, ...appArenaTeams(data?.teams)] : (last?.saved ?? null);
  const got = useBattlePick(b, props.log, gameSaved);
  return (
    <Stack spacing={CONTROLS.gap.wrap} data-testid="battle-why">
      <Typography variant="label">{t("routine.why")}</Typography>
      {/* A battle that kept no reasons: worked out again, and said so. */}
      {got?.estimated && (
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
          <InfoOutlined sx={{ fontSize: CONTROLS.actionGlyph, color: "warning.main" }} />
          <Typography variant="hint">{t("routine.whyEstimatedDetail")}</Typography>
        </Stack>
      )}
      {got ? (
        <WhyCard
          next={got.pick}
          saved={saved ?? []}
          heroOf={props.heroOf}
          then={got.estimated ? (b.chance ?? null) : undefined}
          kept={b.teams.map((x) => teamName(t, x))}
        />
      ) : (
        <Typography variant="hint">{t("arena.chanceWhyNone")}</Typography>
      )}
    </Stack>
  );
}

/** A battle's win chance as words and a stats glyph; the glyph's hover is
 *  why the battle was picked (`BattleWhy`). */
export function ChanceWithWhy(props: { b: ArenaBattle; log: ArenaLog; heroOf: HeroOf }) {
  const t = useT();
  const { b } = props;
  if (b.chance == null) return null;
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
      <Typography variant="hint">
        <ChanceGlyph
          pct={Math.round(b.chance * 100)}
          words={t("arena.predicted", { pct: Math.round(b.chance * 100) })}
        />
      </Typography>
      <HoverCard inRow="hold" content={<BattleWhy b={b} log={props.log} heroOf={props.heroOf} />}>
        <Box
          component="span"
          tabIndex={0}
          role="img"
          aria-label={t("routine.why")}
          data-testid="chance-why"
          sx={{ display: "inline-flex", color: "text.secondary", cursor: "help" }}
        >
          <BarChartRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
        </Box>
      </HoverCard>
    </Stack>
  );
}
