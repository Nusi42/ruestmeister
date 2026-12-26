/**
 * The Routine page as its manual shows it (`pageManual.tsx`): the page's own
 * cards and the cards of each step's dialog (`OnlyCardsContext`), fed a made-up
 * account. Nothing here is wired to anything — the manual draws them inert.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuList from "@mui/material/MenuList";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import AddRounded from "@mui/icons-material/AddRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import type { ArenaEnemy, HeroRow, SavedTeam } from "../api";
import { ArenaLegDialog, OnlyCardsContext, TeamLegDialog } from "../arenaLegDialog";
import { emptyArenaLog, type ArenaBattle, type ArenaLog } from "../arenaLog";
import type { ArenaPick, BoardPlan, Chance } from "../arenaPlan";
import { Card, runGroupSx, useNowMs } from "../components";
import { ownSourceOf } from "../faceCard";
import { clanBossDifficulties, clanBossDifficultyLabel } from "../gameSurface";
import { useT, type I18nKey } from "../i18n";
import {
  ClanBossLegDialog,
  CursedCityLegDialog,
  DoomTowerLegDialog,
  FactionWarsLegDialog,
  GrimForestLegDialog,
  IronTwinsLegDialog,
  LiveArenaLegDialog,
} from "../keyLegDialogs";
import {
  DT_HARD,
  DT_NORMAL,
  FW_HARD,
  LEG_BOSS,
  freshTwinsRow,
  fwRegions,
  ladderStages,
  newClanBossStep,
  newCursedCityStep,
  newDoomTowerStep,
  newFactionWarsStep,
  newGrimForestStep,
  newIronTwinsStep,
  newLiveArenaStep,
  twinsRegions,
  twinsStages,
  utcWeekday,
  type ClanBossDay,
  type DoomTowerStep,
} from "../keyLegs";
import {
  champFaces,
  champIndex,
  defaultTags,
  defaultTeams,
  newTeam,
  type Team,
  type UiChampion,
} from "../optimizer/model";
import { heroCorpus } from "../optimizer/useAccount";
import type { ManualShot } from "../pageManual";
import { LegCard, StepNowLine, TeamTile } from "../pages/routineCards";
import {
  addStepRows,
  PlayPress,
  RoutineLog,
  RoutineSettings,
  EnemiesNow,
  stateMark,
  WhyCard,
} from "../pages/RoutinePage";
import { FitFaceStrip } from "../rosterPicker";
import {
  newArenaRoutineStep,
  newRoutine,
  newTeamStep,
  type ArenaStep,
  type RoutineStep,
} from "../routine";
import { RunningPresses } from "../runConsole";
import { CONTROLS } from "../theme";
import { HOUR_MS } from "../timeUnits";
import { exampleAccount, noop } from "./example";

// ---------------------------------------------------------------------------
// The example account: sixteen champions, four teams, three enemies
// ---------------------------------------------------------------------------

/** Kinds the game ships portraits for, on no account: four teams of four. */
const KINDS = [
  3560, 4420, 4630, 960, 3670, 4750, 4760, 6200, 4710, 6740, 3600, 5010, 2160, 5770, 1780, 4260,
];
const TEAM_HEROES = [0, 1, 2, 3].map((n) => [1, 2, 3, 4].map((i) => 4 * n + i));
const TEAM_NAMES: I18nKey[] = [
  "manual.shot.team",
  "manual.routine.shot.teamB",
  "manual.routine.shot.teamC",
  "manual.routine.shot.teamD",
];
const ENEMY_NAMES: I18nKey[] = [
  "manual.routine.shot.enemyA",
  "manual.routine.shot.enemyB",
  "manual.routine.shot.enemyC",
];
const ENEMY_KINDS = [
  [4010, 5300, 5600, 6280],
  [6640, 6550, 3170, 440],
  [930, 1120, 2800, 4810],
];

const champion = (typeId: number, id: number): UiChampion => ({
  id,
  typeId,
  level: 60,
  xp: 0,
  grade: 6,
  ascension: 0,
  empower: 0,
  blessingGrade: 0,
  rarityId: 0,
  blessingId: 0,
  marker: 0,
  locked: false,
  inStorage: false,
  inReserve: false,
  equipped: {},
  base: null,
  totalBonus: null,
  artifactsBonus: null,
  masteriesBonus: null,
  masteryIds: [],
  relic: null,
  ignoreDefOther: 0,
  skills: [],
  alt: null,
});
const CHAMPIONS = KINDS.map((typeId, i) => champion(typeId, i + 1));

/** The app's own teams: one at each arena, and the Grim Forest's deck. */
const OWN_ARENA = "manual-arena";
const OWN_LIVE = "manual-live";
const OWN_DECK = "manual-deck";

/** The game's champion list, for the names; empty until it is read. */
function useHeroOf() {
  const [heroes, setHeroes] = useState<Map<number, HeroRow> | null>(null);
  useEffect(() => {
    let alive = true;
    heroCorpus()
      .then((map) => alive && setHeroes(map))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => (typeId: number) => heroes?.get(typeId), [heroes]);
}

function useExample() {
  const t = useT();
  const heroOf = useHeroOf();
  const { data, saved } = useMemo(() => {
    const teams = defaultTeams();
    const add = (id: string, n: number, more: Partial<Team>, place?: Team["battle"]["place"]) => {
      const team = newTeam(t(TEAM_NAMES[n]), teams, { place });
      teams.teams[id] = {
        ...team,
        ...more,
        order: TEAM_HEROES[n],
        battle: { ...team.battle, plan: [{ kind: "auto", id: "a1" }] },
      };
      teams.order.push(id);
    };
    add(OWN_ARENA, 0, {}, { t: "arena", max_team_power: null });
    add(OWN_LIVE, 1, {}, { t: "liveArena" });
    add(OWN_DECK, 2, { followsDeck: DT_HARD });
    teams.forest = {
      roles: [
        { id: "dd", name: null, champs: TEAM_HEROES[2].slice(0, 2) },
        { id: "reviver", name: null, champs: TEAM_HEROES[2].slice(2) },
      ],
    };
    const gameTeams: SavedTeam[] = TEAM_HEROES.map((heroIds, i) => ({
      id: i + 1,
      name: t(TEAM_NAMES[i]),
      position: i,
      heroIds,
    }));
    return {
      data: exampleAccount({
        accountId: "manual",
        pieces: [],
        champions: CHAMPIONS,
        tags: defaultTags(),
        teams,
      }),
      saved: gameTeams,
    };
  }, [t]);
  return {
    t,
    data,
    saved,
    heroOf,
    common: { open: true, data, heroOf, onSave: noop, onClose: noop },
  };
}

/** The cards of the step dialogs inside, by their headings. */
function Only(props: { cards: I18nKey[]; children: ReactNode }) {
  const t = useT();
  const { cards } = props;
  const value = useMemo(() => cards.map((c) => t(c)), [cards, t]);
  return <OnlyCardsContext value={value}>{props.children}</OnlyCardsContext>;
}

/** One card of a step's dialog, and one that runs across it. */
const CARD_W = CONTROLS.routineCols.legsW;
const WIDE_W = CONTROLS.cardGrid.sheetMaxW;

/**
 * A card whose list ends at the window's foot, in a scroll area of its own:
 * the list is fitted to that, not to the manual. The shot is drawn smaller
 * than it is laid out and the fit reads the drawn size, so the padding keeps
 * the card's lower edge in.
 */
function Fitted(props: { h: number; children: ReactNode }) {
  return (
    <Box sx={{ overflowY: "auto", height: props.h, pb: CONTROLS.gap.section * 2 }}>
      {props.children}
    </Box>
  );
}
const LIST_H = CONTROLS.dialog.browseH;
/** "Why this battle" is a few lines. */
const WHY_H = LIST_H * 0.7;

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function AddStep() {
  const t = useT();
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ alignItems: "flex-start" }}>
      <Button startIcon={<AddRounded />} endIcon={<ArrowDropDownRounded />}>
        {t("routine.addStep")}
      </Button>
      <Paper>
        <MenuList dense>{addStepRows(t, { teams: true, onTeam: noop, onStep: noop })}</MenuList>
      </Paper>
    </Stack>
  );
}
export const ADD_SHOT: ManualShot = { width: CONTROLS.battleRail, Shot: AddStep };

function Steps() {
  const { t, data, heroOf } = useExample();
  const champById = champIndex(data.champions);
  const tile = (n: number, detail: string) => (
    <TeamTile
      name={t(TEAM_NAMES[n])}
      detail={detail}
      faces={
        <FitFaceStrip
          champs={champFaces(TEAM_HEROES[n], champById, heroOf)}
          size={CONTROLS.avatar.pickRowEnemy}
          sourceOf={ownSourceOf()}
        />
      }
    />
  );
  const step = (
    off: boolean,
    name: I18nKey,
    chips: string[],
    tiles: ReactNode,
    of?: RoutineStep,
  ) => (
    <LegCard
      name={t(name)}
      status={stateMark(t, undefined, off)}
      chips={chips}
      tiles={tiles}
      live={false}
      off={off}
      toggle={{
        label: t(off ? "routine.putBack" : "routine.setAside"),
        disabled: false,
        run: noop,
      }}
      menu={{ title: t("routine.menuTitle"), open: noop }}
      now={of && <StepNowLine step={of} run={null} onChance={noop} />}
    />
  );
  return (
    <Card title={t("routine.legs")}>
      <Stack spacing={CONTROLS.gap.wrap}>
        {step(
          false,
          "routine.addClassic",
          [t("routine.battlesCount", { count: 10 }), t("routine.chipAuto")],
          <>
            {tile(0, t("arenaLeg.teamRecord", { count: 24, pct: 75 }))}
            {tile(1, t("arenaLeg.teamRecord", { count: 12, pct: 67 }))}
          </>,
          newArenaRoutineStep("classic"),
        )}
        {step(
          true,
          "keyLeg.clanBoss",
          [t("routine.chipQuick")],
          tile(2, t("arenaLeg.teamNotPlayed")),
        )}
      </Stack>
    </Card>
  );
}
export const STEPS_SHOT: ManualShot = { width: CONTROLS.routineCols.legsW, Shot: Steps };

// ---------------------------------------------------------------------------
// The arena: an enemy list, its reasons, the day's battles
// ---------------------------------------------------------------------------

/** The win chance against the first enemy, and the team's usual one. */
const WIN = 0.78;
const USUAL = 0.7;
const CHANCE: Chance = {
  p: WIN,
  n: 24,
  plusMinus: 9,
  parts: [
    { k: "usual", p: USUAL, n: 24 },
    { k: "champ", typeId: ENEMY_KINDS[0][0], n: 6, nAll: 11, points: -6 },
    { k: "gear", term: "spd", diff: 18, points: 9 },
    { k: "power", ratio: 1.14, points: 5 },
  ],
};

const pickOf = (enemy: ArenaEnemy, teamId: number, p: number): ArenaPick => ({
  enemy,
  teamIds: [teamId],
  p,
  each: [{ ...CHANCE, p }],
  lift: 0,
  remembered: 0,
});

function useEnemies() {
  const t = useT();
  return useMemo(
    () =>
      ENEMY_KINDS.map((team, i): ArenaEnemy => ({
        row: i,
        userId: i + 1,
        name: t(ENEMY_NAMES[i]),
        teamPower: [182_000, 241_000, 396_000][i],
        accountPower: [2_100_000, 2_900_000, 5_400_000][i],
        status: "none",
        playable: true,
        teams: [team],
      })),
    [t],
  );
}

/** Arena stats' Chances: the enemy list a step read, and why its pick plays. */
function Detail({ tab }: { tab: "enemies" | "why" }) {
  const t = useT();
  const { heroOf, saved } = useExample();
  const enemies = useEnemies();
  const { next, plan } = useMemo(() => {
    const first = pickOf(enemies[0], 1, CHANCE.p);
    const rows: BoardPlan["rows"] = [
      { enemy: enemies[0], skip: null, pick: first },
      { enemy: enemies[1], skip: null, pick: pickOf(enemies[1], 2, 0.64) },
      { enemy: enemies[2], skip: "teamPower", pick: null },
    ];
    return { next: first, plan: { next: first, rows } };
  }, [enemies]);
  const view = {
    board: {
      kind: "classic" as const,
      enemies,
      freeRefresh: true,
      freeRefreshIn: "",
      freeRefreshSecs: 0,
      refreshedMs: null,
      refreshGems: null,
      tokens: 7,
    },
    plan,
    next,
    saved,
    kind: "classic" as const,
  };
  return (
    <Fitted h={tab === "why" ? WHY_H : LIST_H}>
      {tab === "enemies" ? (
        <Card title={t("routine.enemiesNow")}>
          <EnemiesNow
            view={view}
            log={emptyArenaLog()}
            heroOf={heroOf}
            onSave={noop}
            onPickEnemy={noop}
            picked={null}
          />
        </Card>
      ) : (
        <Card title={t("routine.why")}>
          <WhyCard next={next} saved={saved} heroOf={heroOf} />
        </Card>
      )}
    </Fitted>
  );
}
export const ENEMIES_NOW_SHOT: ManualShot = {
  width: CONTROLS.routineCols.centerW,
  Shot: () => <Detail tab="enemies" />,
};
export const WHY_SHOT: ManualShot = {
  width: CONTROLS.routineCols.centerW,
  Shot: () => <Detail tab="why" />,
};

/** A routine of two steps and what they did today. */
function Log() {
  const { t, data, heroOf } = useExample();
  const enemies = useEnemies();
  const nowMs = useNowMs();
  const minutesAgo = (n: number) => nowMs - n * 60_000;
  const battle = (i: number, won: boolean): ArenaBattle => ({
    id: `manual-${i}`,
    kind: "classic",
    atMs: minutesAgo(2 + 3 * i),
    enemyId: enemies[i].userId,
    enemyName: enemies[i].name,
    enemyTeams: enemies[i].teams,
    enemyPower: enemies[i].teamPower,
    enemyAccountPower: enemies[i].accountPower,
    teams: [{ id: i + 1, name: t(TEAM_NAMES[i]), champs: KINDS.slice(4 * i, 4 * i + 4) }],
    myPower: 205_000,
    won,
    points: won ? 24 : -12,
    rounds: [],
    chance: CHANCE.p,
    why: [CHANCE],
    battleMs: 95_000,
    how: "auto",
    fights: [],
    picked: [],
    draft: null,
  });
  const log: ArenaLog = {
    ...emptyArenaLog(),
    battles: [battle(0, true), battle(1, false), battle(2, true)],
  };
  const hardest = clanBossDifficulties(LEG_BOSS).slice(-1)[0] ?? "";
  const { routine, legLog } = useMemo(
    () => ({
      routine: {
        ...newRoutine(t("manual.routine.shot.routine")),
        id: "manual",
        steps: [
          { ...newClanBossStep(), id: "boss" },
          { ...newArenaRoutineStep("classic"), id: "classic" },
        ],
      },
      legLog: {
        legs: {
          boss: [
            {
              atMs: nowMs - 16 * 60_000,
              text: clanBossDifficultyLabel(LEG_BOSS, hardest),
              heroIds: TEAM_HEROES[2],
              won: true,
              turns: 212,
              battleMs: 260_000,
            },
            { atMs: nowMs - 15 * 60_000, text: t("keyLeg.noKeyNow"), heroIds: [] },
          ],
        },
        runs: {},
        lost: [],
      },
    }),
    [t, nowMs, hardest],
  );
  return (
    <Fitted h={LIST_H}>
      <RoutineLog
        routine={routine}
        sel={null}
        onShowAll={noop}
        legTitle={(s) => t(s.k === "arena" ? "routine.addClassic" : "keyLeg.clanBoss")}
        legShort={(s) => t(s.k === "arena" ? "routine.classicShort" : "keyLeg.clanBossShort")}
        legLog={legLog}
        champById={champIndex(data.champions)}
        log={log}
        heroOf={heroOf}
        dayStartMs={nowMs - 12 * HOUR_MS}
        onSave={noop}
        back={0}
        onBack={noop}
        savedOfStep={() => undefined}
        savedOfTeam={() => undefined}
      />
    </Fitted>
  );
}
export const LOG_SHOT: ManualShot = { width: CONTROLS.routineCols.sideW, Shot: Log };

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

/** The toolbar's buttons: before a Play, while it plays, and paused. */
function Presses({ idle, paused }: { idle?: boolean; paused?: boolean }) {
  const running = (on: boolean) => (
    <Box sx={{ ...runGroupSx(), width: CONTROLS.routineCols.pressW }}>
      <RunningPresses price={null} pause={{ on, onToggle: noop }} onFinish={noop} onStop={noop} />
    </Box>
  );
  return (
    <Stack spacing={CONTROLS.gap.section} sx={{ alignItems: "flex-start" }}>
      {idle && <PlayPress online disabled={false} onClick={noop} onMenu={noop} />}
      {running(false)}
      {paused && running(true)}
    </Stack>
  );
}
export const PLAY_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => <Presses idle />,
};
export const PAUSED_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => <Presses paused />,
};

function Settings() {
  const t = useT();
  return (
    <RoutineSettings
      routine={{
        ...newRoutine(t("manual.routine.shot.routine")),
        restoreGear: true,
        shutdownOn: ["done"],
      }}
      log={emptyArenaLog()}
      onChange={noop}
    />
  );
}
export const SETTINGS_SHOT: ManualShot = { width: CONTROLS.routineCols.legsW, Shot: Settings };

// ---------------------------------------------------------------------------
// The Doom Tower
// ---------------------------------------------------------------------------

function Tower({ cards, set }: { cards: I18nKey[]; set?: Partial<DoomTowerStep> }) {
  const { common, saved } = useExample();
  return (
    <Only cards={cards}>
      <DoomTowerLegDialog
        {...common}
        step={{ ...newDoomTowerStep(), teamId: 1, retries: 2, ...set }}
        teams={saved}
        floors={{ [DT_HARD]: 64, [DT_NORMAL]: 120 }}
      />
    </Only>
  );
}
export const TOWER_CLIMB_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Tower cards={["keyLeg.dtDifficulties", "keyLeg.whoFielded", "keyLeg.gfLimits"]} />,
};
export const TOWER_BOSS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Tower cards={["arenaLeg.how", "keyLeg.dtBosses"]} set={{ how: "background" }} />,
};
export const TOWER_SILVER_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Tower cards={["keyLeg.dtSilver"]} />,
};

// ---------------------------------------------------------------------------
// The Cursed City
// ---------------------------------------------------------------------------

function City({ cards }: { cards: I18nKey[] }) {
  const { common } = useExample();
  return (
    <Only cards={cards}>
      <CursedCityLegDialog
        {...common}
        step={{ ...newCursedCityStep(), gearTeamId: OWN_LIVE, planTeamId: OWN_ARENA, retries: 2 }}
        won={{ [DT_HARD]: { won: 31, of: 100 }, [DT_NORMAL]: { won: 100, of: 100 } }}
      />
    </Only>
  );
}
export const CITY_ORDER_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <City cards={["keyLeg.dtDifficulties"]} />,
};
export const CITY_TEAMS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <City cards={["keyLeg.whoFielded", "arenaLeg.how"]} />,
};
export const CITY_LIMITS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <City cards={["keyLeg.gfLimits"]} />,
};

// ---------------------------------------------------------------------------
// Faction Wars and the Iron Twins Fortress
// ---------------------------------------------------------------------------

const noTeams = () => [];

/** The first two crypts: one in the background, one by Best move. */
function Crypts({ cards }: { cards: I18nKey[] }) {
  const { common } = useExample();
  const regions = fwRegions().slice(0, 2);
  return (
    <Only cards={cards}>
      <FactionWarsLegDialog
        {...common}
        step={{
          ...newFactionWarsStep(),
          retries: 2,
          rows: regions.map((region, i) => ({
            region,
            on: true,
            difficulty: FW_HARD,
            stage: null,
            teamId: null,
            how: i === 0 ? "background" : "best",
            prePlay: "off",
          })),
        }}
        regions={regions}
        teamsOf={noTeams}
        stages={ladderStages}
        day={{
          open: new Set(regions),
          keys: Object.fromEntries(regions.map((r) => [r, 4])),
          best: Object.fromEntries(regions.map((r, i) => [r, { [FW_HARD]: 17 - 3 * i }])),
          hardOpen: true,
        }}
      />
    </Only>
  );
}
export const CRYPTS_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Crypts cards={["keyLeg.fwCrypts"]} />,
};
export const CRYPT_DAY_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Crypts cards={["keyLeg.fwEachDay", "keyLeg.fwFirst"]} />,
};

/** Two affinities of the four: today's, with its refill on, and tomorrow's. */
function Twins({ cards }: { cards: I18nKey[] }) {
  const { common } = useExample();
  const today = utcWeekday(useNowMs());
  const regions = twinsRegions().slice(0, 2);
  return (
    <Only cards={cards}>
      <IronTwinsLegDialog
        {...common}
        step={{
          ...newIronTwinsStep(),
          retries: 2,
          rows: regions.map((region, i) => ({
            ...freshTwinsRow(region),
            on: true,
            how: i === 0 ? "background" : "best",
            refill: i === 0,
          })),
        }}
        regions={regions}
        teamsOf={noTeams}
        stages={twinsStages}
        state={{
          keys: 6,
          maxKeys: 6,
          openDays: Object.fromEntries(regions.map((r, i) => [r, [(today + i) % 7]])),
          best: Object.fromEntries(regions.map((r) => [r, 12])),
        }}
        routineGems={Infinity}
      />
    </Only>
  );
}
export const TWINS_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Twins cards={["keyLeg.itAffinities"]} />,
};
export const TWINS_DAY_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Twins cards={["keyLeg.fwEachDay"]} />,
};

// ---------------------------------------------------------------------------
// Battle modes, the gear, the background
// ---------------------------------------------------------------------------

export const MODES_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Tower cards={["arenaLeg.how"]} set={{ how: "best", prePlay: "on" }} />,
};
export const LIMITS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Tower cards={["keyLeg.whoFielded", "keyLeg.gfLimits"]} />,
};

/** A team step's dialog has no cards: it shows whole. */
function TeamStepDialog() {
  const { common } = useExample();
  return (
    <Only cards={[]}>
      <TeamLegDialog
        {...common}
        step={{
          ...newTeamStep(OWN_ARENA, { way: "plan", superRaid: false, prePlay: "off" }),
          times: 5,
        }}
      />
    </Only>
  );
}
export const TEAM_STEP_SHOT: ManualShot = { width: CARD_W, Shot: TeamStepDialog };

/** The two ways a step names its gear. */
export const GEAR_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => (
    <Stack spacing={CONTROLS.gap.section}>
      <Tower cards={["keyLeg.whoFielded"]} set={{ gear: true }} />
      <City cards={["keyLeg.whoFielded"]} />
    </Stack>
  ),
};

/** The two ways the game plays on its own. */
export const BACKGROUND_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => (
    <Stack spacing={CONTROLS.gap.section}>
      <Crypts cards={["keyLeg.fwCrypts"]} />
      <Tower cards={["arenaLeg.how"]} set={{ how: "background" }} />
    </Stack>
  ),
};

// ---------------------------------------------------------------------------
// The arena steps
// ---------------------------------------------------------------------------

function Arena(props: { kind: ArenaStep["kind"]; cards: I18nKey[]; set?: Partial<ArenaStep> }) {
  const { common, saved } = useExample();
  return (
    <Only cards={props.cards}>
      <ArenaLegDialog
        {...common}
        step={{
          ...newArenaRoutineStep(props.kind),
          teamIds: [1, 2, 3],
          ways: { "1": "plan", "2": "auto" },
          ...props.set,
        }}
        saved={saved}
        log={emptyArenaLog()}
      />
    </Only>
  );
}
/** A team's row in the arena's list: faces, name, battle mode, record. */
const ROWS_W = CONTROLS.cardGrid.sheetMaxW + CONTROLS.fieldW.name;

export const ENEMY_RULES_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Arena kind="classic" cards={["arenaLeg.enemies"]} />,
};
export const CLASSIC_TEAMS_SHOT: ManualShot = {
  width: ROWS_W,
  Shot: () => <Arena kind="classic" cards={["keyLeg.whoFielded"]} />,
};
export const TAG_TEAMS_SHOT: ManualShot = {
  width: ROWS_W,
  Shot: () => <Arena kind="tagTeam" cards={["keyLeg.whoFielded"]} />,
};
export const COUNT_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => (
    <Arena
      kind="classic"
      cards={["arenaLeg.times", "arenaLeg.afterLoss"]}
      set={{ times: 10, perDay: true }}
    />
  ),
};
export const NEW_LIST_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => (
    <Arena
      kind="classic"
      cards={["arenaLeg.newList"]}
      set={{ newList: { free: true, early: true, buy: true } }}
    />
  ),
};
export const TOKENS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => (
    <Arena
      kind="tagTeam"
      cards={["arenaLeg.tokensOut"]}
      set={{ refill: "buy", refillWithinHours: 24 }}
    />
  ),
};

function Live({ cards }: { cards: I18nKey[] }) {
  const { common } = useExample();
  return (
    <Only cards={cards}>
      <LiveArenaLegDialog {...common} step={{ ...newLiveArenaStep(), teamId: OWN_LIVE }} />
    </Only>
  );
}
export const LIVE_TEAM_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Live cards={["keyLeg.whoFielded"]} />,
};
export const LIVE_REWARDS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Live cards={["keyLeg.laRewards", "arenaLeg.tokensOut"]} />,
};

// ---------------------------------------------------------------------------
// The Demon Lord
// ---------------------------------------------------------------------------

/** A day with two keys now and more on the way, hardest difficulty first:
 *  damage dealt, the top chest's, and what one key deals, in millions. */
const BOSS_DAY = [
  [28, 52, 27],
  [0, 35, 38],
  [0, 18, 25],
  [0, 9, 20],
  [0, 5, 18],
  [0, 3, 15],
];
function bossDay(nowMs: number): ClanBossDay {
  const hardFirst = [...clanBossDifficulties(LEG_BOSS)].reverse();
  const column = (n: number) =>
    Object.fromEntries(hardFirst.map((d, i) => [d, (BOSS_DAY[i]?.[n] ?? 0) * 1e6]));
  return {
    nowMs,
    keys: 2,
    nextKeyMs: nowMs + 3 * HOUR_MS,
    keyEveryMs: 6 * HOUR_MS,
    keyCap: 4,
    resetMs: nowMs + 11 * HOUR_MS,
    damage: column(0),
    topChest: column(1),
    perKey: column(2),
  };
}

function Boss({ cards }: { cards: I18nKey[] }) {
  const { common, saved } = useExample();
  const nowMs = useNowMs();
  const day = useMemo(() => bossDay(nowMs), [nowMs]);
  return (
    <Only cards={cards}>
      <ClanBossLegDialog
        {...common}
        step={{ ...newClanBossStep(), teamId: 3, inboxKeys: true, collectRewards: true }}
        teams={saved}
        day={day}
      />
    </Only>
  );
}
export const BOSS_KEYS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Boss cards={["keyLeg.cbDifficulties"]} />,
};
export const BOSS_PLAN_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Boss cards={["keyLeg.cbPlan"]} />,
};
export const BOSS_MORE_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Boss cards={["keyLeg.fwFirst", "keyLeg.cbKeysOut"]} />,
};

// ---------------------------------------------------------------------------
// The Grim Forest
// ---------------------------------------------------------------------------

const FOREST_STEP = {
  ...newGrimForestStep(),
  picks: {
    [DT_HARD]: [
      {
        lines: [
          { roleId: "dd", count: 1 },
          { roleId: "reviver", count: 1 },
        ],
        fill: "top" as const,
      },
    ],
  },
  bosses: {
    [DT_HARD]: [
      {
        typeIds: [ENEMY_KINDS[1][0]],
        planTeamId: null,
        best: false,
        prePlay: "off" as const,
        picks: null,
        leaders: null,
      },
    ],
  },
  retries: 2,
  redrawAfter: 2,
  redraws: 3,
};

function Forest({ cards }: { cards: I18nKey[] }) {
  const { common } = useExample();
  return (
    <Only cards={cards}>
      <GrimForestLegDialog {...common} step={FOREST_STEP} forest={null} />
    </Only>
  );
}
export const FOREST_MAP_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Forest cards={["keyLeg.dtDifficulties"]} />,
};
export const FOREST_ROLES_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Forest cards={["keyLeg.gfRoles"]} />,
};
export const FOREST_WHO_SHOT: ManualShot = {
  width: CARD_W + CONTROLS.fieldW.name,
  Shot: () => <Forest cards={["keyLeg.whoFielded"]} />,
};
export const FOREST_BOSS_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Forest cards={["keyLeg.gfBosses"]} />,
};
export const FOREST_TRAITS_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Forest cards={["keyLeg.gfTraits"]} />,
};
export const FOREST_LIMITS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Forest cards={["keyLeg.gfLimits"]} />,
};
