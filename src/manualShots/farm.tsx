/**
 * The Farm page's cards as its manual shows them (`pageManual.tsx`): the
 * real components around one made-up account, with nothing wired. The
 * champions, places and items are the game's; who the account has, the XP
 * tables and the points are invented. Plans, counts and lists are worked out
 * by the page's own code, so a picture always agrees with the rules it shows.
 */
import { useMemo, type ComponentProps, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import type { GameEvent, LevelingNow } from "../api";
import { OnlyCardsContext } from "../arenaLegDialog";
import { Card, Toolbar, useNowMs, ViewTabs, type AppDialog } from "../components";
import { ConfirmDialog } from "../farm/ConfirmDialog";
import { FarmEditor } from "../farm/FarmEditor";
import {
  defaultStops,
  EventsCard,
  GearSettings,
  newFarm,
  FarmRunCard,
  StartPress,
} from "../farm/FarmsTab";
import { FoodTab } from "../farm/FoodTab";
import type { GameTeam } from "../farm/gameFarm";
import type { GearRunLog } from "../farm/gearLog";
import { FarmHistory } from "../farm/HistoryTab";
import type {
  ChampThen,
  Farm,
  FarmRun,
  FarmRunFarm,
  FarmLine,
  FarmRunRecord,
  LevelingGoal,
  RefBattles,
} from "../farm/model";
import { pieceThen } from "../farm/model";
import { potionsAt } from "../farm/potions";
import { farmPointsInput, farmRoster } from "../farm/roster";
import { FarmRunContext, type FarmRunState } from "../farm/run";
import { FarmRunStrip } from "../farm/RunView";
import { ZERO_COUNTERS } from "../farm/stop";
import { defaultFarmRun, defaultFoodSettings } from "../farm/store";
import { farmTake } from "../farm/take";
import { placeLabel } from "../fightPlace";
import gameSurface from "../gameSurface";
import { useT, type I18nKey } from "../i18n";
import {
  defaultTags,
  defaultTeams,
  EMPTY_CHAMP,
  mainStatAtLevel,
  slotMainOptions,
  statLineOf,
  type UiChampion,
  type UiPiece,
} from "../optimizer/model";
import type { ManualShot } from "../pageManual";
import { ITEMS } from "../resourceIcons";
import { CONTROLS } from "../theme";
import { DAY_MS as DAY, MINUTE_MS } from "../timeUnits";
import { useHeroRows } from "./champions";
import { exampleAccount, noop } from "./example";

const L = gameSurface.leveling;
const E = L.events;
const NOW = Date.now();

// ---------------------------------------------------------------------------
// The account
// ---------------------------------------------------------------------------

const champ = (
  id: number,
  typeId: number,
  grade: number,
  level: number,
  more: Partial<UiChampion> = {},
): UiChampion => ({ ...EMPTY_CHAMP, id, typeId, grade, level, ...more });

/** Champions of the game by base type id: the farmer, the leveling goal, and
 *  Common and Uncommon ones as food. */
const FARMER = 1;
const GOAL = 2;
const GOAL_KIND = 6510;
const FOOD_KINDS = [80, 290, 470, 480, 500, 530, 540, 700, 730, 770, 50, 200, 680, 710, 720];
/** The food's ranks and levels: how many at each. */
const FOOD: [grade: number, level: number, count: number][] = [
  [1, 1, 12],
  [2, 1, 6],
  [3, 1, 5],
  [3, 10, 4],
  [4, 1, 3],
  [4, 21, 1],
];
const food = FOOD.flatMap(([grade, level, count]) =>
  Array.from({ length: count }, () => ({ grade, level })),
).map(({ grade, level }, i) =>
  champ(100 + i, FOOD_KINDS[i % FOOD_KINDS.length]!, grade, level, { inReserve: true }),
);
const ACCOUNT = exampleAccount({
  accountId: "manual",
  pieces: [],
  champions: [champ(FARMER, 1516, 6, 60), champ(GOAL, GOAL_KIND, 4, 22), ...food],
  tags: defaultTags(),
  teams: defaultTeams(),
});

/** Campaign 12-3 on Nightmare, and a Potion Keep stage. */
const CAMPAIGN: Farm["place"] = {
  t: "stageArea",
  area: "Story",
  region: "Region12",
  difficulty: "Nightmare",
  stage: 3,
  stageId: 1124003,
};
const KEEP: Farm["place"] = {
  t: "dungeon",
  region: "voidKeep",
  difficulty: "Normal",
  stage: 4,
  stageId: 2019004,
};

const RANKS = [1, 2, 3, 4, 5, 6];
const perRank = <T,>(ranks: number[], of: (rank: number) => T): Record<number, T> =>
  Object.fromEntries(ranks.map((r) => [r, of(r)]));
/** Made-up tables and stock in the game's shape. */
const LEVELING: LevelingNow = {
  xpPerLevel: perRank(RANKS, (r) => Array.from({ length: r * 10 - 1 }, (_, i) => 60 * r * (i + 1))),
  rankMaterials: perRank(RANKS.slice(1), (r) => r - 1),
  rankSilver: perRank(RANKS.slice(1), (r) => 10_000 * r),
  foodXp: perRank(RANKS, (r) => Array<number>(r * 10).fill(1_000 * r)),
  foodSilver: perRank(RANKS, (r) => 500 * r),
  stages: [CAMPAIGN, KEEP].map((p) => ({
    stageId: "stageId" in p ? p.stageId! : 0,
    heroXp: 12_000,
    teamSize: 4,
    energy: 8,
  })),
  chickens: { 2: 4, 3: 2, 4: 21, 5: 25 },
  brews: { Magic: 12, Force: 8, Spirit: 5, Void: 9 },
  brewXp: { xp: 5_000, ownAffinity: 7_500, silver: 7_000 },
  xpBarrels: 2,
  barrelSilver: 500_000,
  silver: 50_000_000,
  xpBoost: null,
  passXpBoost: null,
  fusions: [4420, 4630, 3670].map((outputTypeId) => ({
    outputTypeId,
    outputGrade: 5,
    usageLimit: null,
    materials: [GOAL_KIND, 40].map((typeId) => ({ typeId, grade: 5, level: 50 })),
  })),
  guardians: [],
};

const FOOD_SETTINGS = (() => {
  const d = defaultFoodSettings();
  return { ...d, brews: { ...d.brews, keep: { Magic: 0, Force: 0, Spirit: 0, Void: 5 } } };
})();

// ---------------------------------------------------------------------------
// The events
// ---------------------------------------------------------------------------

const item = (id: string, count: number) => ({
  kind: "item" as const,
  id: ITEMS[id]!.order,
  count,
});
const TRAINING = 9;
/** A made-up event that pays for levels and rank-ups. */
const eventsNow = (t: ReturnType<typeof useT>, now: number): GameEvent[] => [
  {
    id: TRAINING,
    title: t("manual.farm.example.event"),
    state: E.runningState,
    startsAt: now - DAY,
    endsAt: now + 2 * DAY,
    points: 320,
    milestones: [
      { id: 1, points: 250, rewards: [item(L.brewItems.Magic, 5)] },
      { id: 2, points: 600, rewards: [item(L.chickenItems["2"], 3)] },
      { id: 3, points: 1_100, rewards: [item(L.chickenItems["3"], 2)] },
      { id: 4, points: 1_900, rewards: [item(L.chickenItems["4"], 1), item(L.xpBarrelItem, 1)] },
    ],
    rules: RANKS.flatMap((g) => {
      const at = { [E.heroRuleField]: { [E.heroGradeField]: `${L.gradePrefix}${g}` } };
      return [
        { action: E.levelUpAction, points: g, conditions: at },
        ...(g > 1 ? [{ action: E.rankUpAction, points: 20 * g, conditions: at }] : []),
      ];
    }),
    farmable: true,
  },
];

// ---------------------------------------------------------------------------
// The farm
// ---------------------------------------------------------------------------

/** No run before: no reference battles. */
const NO_REFS: RefBattles[] = [];

const GOALS: LevelingGoal[] = [
  { kind: "champion", heroId: GOAL, grade: 5, level: 50, ascension: null },
  { kind: "stock", grade: 4, count: 3 },
];
const FARM: Farm = {
  ...newFarm(CAMPAIGN),
  id: "manual",
  team: { members: [FARMER], fill: "food" },
  goals: GOALS,
  stop: defaultStops(GOALS),
};
/** 60 of the first potion it drops, 15 of the second. */
const KEEP_POTIONS = Object.fromEntries(potionsAt(KEEP).map((p, i) => [p.id, 60 - 45 * i]));
/** Every kind of stop rule at once: a Potion Keep adds the potions. */
const KEEP_FARM: Farm = {
  ...FARM,
  place: KEEP,
  stop: [...FARM.stop, { kind: "potionsGained", counts: KEEP_POTIONS }],
};
const RUN: FarmRun = {
  ...defaultFarmRun(),
  energy: 2_000,
  refill: { flasks: 2, packs: true, gems: 40 },
  gear: {
    upgrade: { on: true, to: 12, bySellfile: true },
    sell: { on: true, order: "upgradeThenSell" },
  },
  eventGoals: [{ eventId: TRAINING, points: 600 }],
  brews: { use: "own" },
};

/** The cards the components inside draw, by their headings. */
function Only(props: { cards: I18nKey[]; children: ReactNode }) {
  const t = useT();
  const { cards } = props;
  const value = useMemo(() => cards.map((c) => t(c)), [cards, t]);
  return <OnlyCardsContext value={value}>{props.children}</OnlyCardsContext>;
}

function useExample() {
  const t = useT();
  const heroOf = useHeroRows();
  const events = useMemo(() => eventsNow(t, NOW), [t]);
  return {
    t,
    heroOf,
    events,
    data: ACCOUNT,
    food: FOOD_SETTINGS,
    leveling: LEVELING,
    scrolls: null,
  };
}

function Editor(props: { farm: Farm; cards: I18nKey[]; run?: boolean; game?: GameTeam }) {
  const { t: _, ...example } = useExample();
  return (
    <Only cards={props.cards}>
      <FarmEditor
        // Planned afresh once the champions are known, not a moment later.
        key={String(example.heroOf(GOAL_KIND) != null)}
        {...example}
        farm={props.farm}
        held={null}
        refs={NO_REFS}
        saveTags={noop}
        fresh={newFarm}
        onChange={noop}
        run={(stops, lead, brews) =>
          props.run && (
            <FarmRunCard
              events={example.events}
              run={RUN}
              setRun={noop}
              onReset={noop}
              lead={lead}
              brews={brews}
            >
              {stops}
            </FarmRunCard>
          )
        }
        start={<StartPress note={null} onStart={noop} />}
        settings={RUN}
        game={props.game}
      />
    </Only>
  );
}

/** One card of the page's grid. */
const CARD_W = CONTROLS.cardGrid.minW;
const WIDE_W = CONTROLS.cardGrid.sheetMaxW;

const PLACE_CARDS: I18nKey[] = ["farm.placeTitle"];
export const PLACE_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Editor farm={FARM} cards={PLACE_CARDS} />,
};

/** The game's team selection: the farmer stays, the food may be swapped. */
const GAME_TEAM: GameTeam = {
  squad: [FARMER, ...food.slice(0, 3).map((c) => c.id)],
  stays: new Set([FARMER]),
  why: null,
};
const GAME_FARM: Farm = { ...FARM, fromGame: true };
export const GAME_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Editor farm={GAME_FARM} cards={PLACE_CARDS} game={GAME_TEAM} />,
};

const GOAL_CARDS: I18nKey[] = ["farm.goalsTitle"];
export const GOALS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Editor farm={FARM} cards={GOAL_CARDS} />,
};

const BILL_CARDS: I18nKey[] = ["farm.billTitle"];
export const BILL_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => <Editor farm={FARM} cards={BILL_CARDS} />,
};

const RUN_CARDS: I18nKey[] = ["farm.runTitle"];
export const RUN_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Editor farm={KEEP_FARM} cards={RUN_CARDS} run />,
};

export const GEAR_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <GearSettings none={false} run={RUN} setRun={noop} />,
};

// ---------------------------------------------------------------------------
// The start and the run
// ---------------------------------------------------------------------------

/** The dialog drawn in place: its line, its body and its two buttons. */
function DialogFrame(props: ComponentProps<typeof AppDialog>) {
  const t = useT();
  return (
    <Card plain title={props.title}>
      <Typography variant="hint">{props.lead}</Typography>
      {props.children}
      <Toolbar>
        <Box sx={{ flex: 1 }} />
        <Button>{t("common.cancel")}</Button>
        <Button variant="destructive">{props.action?.label}</Button>
      </Toolbar>
    </Card>
  );
}

const STOCK = {
  energy: 240,
  gems: 1_200,
  atMs: 0,
  items: [
    { id: 1, energy: 130, flask: true, tillMs: null },
    { id: 2, energy: 130, flask: true, tillMs: null },
    { id: 3, energy: 130, flask: true, tillMs: null },
    { id: 4, energy: 500, flask: false, tillMs: null },
  ],
};
const DIALOG = { Frame: DialogFrame, stock: STOCK };
const FARMS = [FARM];

export const START_SHOT: ManualShot = {
  width: CONTROLS.shardTracker.cardMinW,
  Shot: () => {
    const { t: _, ...example } = useExample();
    return (
      <ConfirmDialog
        {...example}
        farm={FARM}
        run={RUN}
        refs={NO_REFS}
        onClose={noop}
        onConfirm={noop}
        example={DIALOG}
      />
    );
  },
};

const then = (id: number): ChampThen => {
  const { typeId, grade, level } = ACCOUNT.champions.find((c) => c.id === id)!;
  return { id, typeId, grade, level };
};
const idsAt = (grade: number, level: number) =>
  food.filter((c) => c.grade === grade && c.level === level).map((c) => c.id);
const [BASE, ...EATEN] = idsAt(3, 10);

/** What the example farm did so far: the run view's and History's numbers. */
const tally = (name: string): FarmRunFarm => ({
  farmId: FARM.id,
  name,
  battles: 46,
  won: 45,
  energy: 736,
  end: "run",
  rule: null,
  short: null,
  missing: [],
  spent: [
    {
      k: "fed",
      hero: { ...then(BASE!), level: 1 },
      food: idsAt(1, 1).slice(0, 4).map(then),
      silver: 2_000,
    },
    { k: "brewed", hero: then(GOAL), affinity: "Void", count: 4, silver: 28_000 },
    {
      k: "rankUp",
      hero: { ...then(BASE!), level: 30 },
      toGrade: 4,
      food: EATEN.slice(0, 2).map(then),
      chickens: 1,
      silver: 40_000,
    },
  ],
  rankUpsWaiting: 0,
  gear: { upgraded: 2, sold: 5, silverSpent: 410_000, silverEarned: 268_000 },
  refill: { flasks: 1, packs: 1, gems: 0, energy: 630 },
  scrolls: [],
  refs: [],
});

const PIECE: UiPiece = {
  id: 0,
  slot: 1,
  set: 0,
  rank: 6,
  rarity: 4,
  level: 0,
  ascendLevel: 0,
  locked: false,
  requiredFaction: 0,
  mainKey: null,
  lines: [],
  anomalous: [],
  owner: null,
  inbox: false,
  reworked: false,
};
/** A made-up piece the run handled, whole, as its gear log keeps it: the
 *  game's own main stat for its slot and level. */
const dropped = (id: number, slot: number, level: number): UiPiece => {
  const key = slotMainOptions(slot)[0];
  const value = key ? mainStatAtLevel(6, slot, key, level) : null;
  return {
    ...PIECE,
    id,
    slot,
    set: 1,
    level,
    mainKey: key ?? null,
    lines: key && value != null ? [statLineOf(key, value, "primary")] : [],
  };
};
/** The run's new gear: what each piece became, and the battle it dropped in. */
const DROPS = [
  { piece: dropped(1, 1, 0), did: ["dropped"], battle: 0 },
  { piece: dropped(2, 3, 0), did: ["dropped", "sold"], battle: 0 },
  { piece: dropped(3, 4, 0), did: ["dropped", "sold"], battle: 0 },
  { piece: dropped(4, 2, 8), did: ["dropped", "upgraded"], battle: 1 },
  { piece: dropped(5, 5, 0), did: ["dropped", "sold"], battle: 1 },
  { piece: dropped(6, 6, 8), did: ["dropped", "upgraded"], battle: 2 },
  { piece: dropped(7, 1, 0), did: ["dropped", "sold"], battle: 2 },
  { piece: dropped(8, 3, 0), did: ["dropped", "sold"], battle: 2 },
  { piece: dropped(9, 4, 0), did: ["dropped"], battle: 2 },
] as const;
/** One battle's gear line of What happened. */
const gearLine = (atMs: number, battle: number): FarmLine => ({
  atMs,
  k: "gearBattle",
  pieces: DROPS.filter((d) => d.battle === battle).map(({ piece: p, did }) =>
    pieceThen(p, [...did]),
  ),
});

const runNow = (name: string, startedMs: number): FarmRunState => ({
  id: "manual",
  startedMs,
  endedMs: null,
  ending: null,
  why: null,
  list: [
    {
      ...FARM,
      stop: [...FARM.stop, { kind: "eventTarget", eventId: TRAINING, points: 600 }],
    },
  ],
  farms: [tally(name)],
  at: 0,
  team: [FARMER, GOAL, ...idsAt(4, 1).slice(0, 2)],
  counters: {
    ...ZERO_COUNTERS,
    battles: 46,
    energySpent: 736,
    minutes: 92,
    goalsDone: 1,
    goalsTotal: 2,
    stillLeveling: 5,
    potionsGained: null,
  },
  events: [{ id: TRAINING, ended: false, points: 480, milestones: [{ id: 1, points: 600 }] }],
  // Two minutes a battle; 300 points in 46 battles, 120 to go.
  farmStartedMs: startedMs,
  battleEndedMs: startedMs + 92 * MINUTE_MS,
  first: {
    counters: { ...ZERO_COUNTERS, goalsTotal: 2, stillLeveling: 6, potionsGained: null },
    events: [{ id: TRAINING, ended: false, points: 180, milestones: [{ id: 1, points: 600 }] }],
  },
  energy: 736,
  budget: 2_000,
  confirmed: 14,
  lines: [
    { atMs: startedMs, k: "started", count: 1 },
    { atMs: startedMs + MINUTE_MS, k: "fed", hero: BASE!, count: 4 },
    { atMs: startedMs + 120_000, k: "brewed", hero: GOAL, affinity: "Void", count: 4 },
    gearLine(startedMs + 20 * MINUTE_MS, 0),
    gearLine(startedMs + 40 * MINUTE_MS, 1),
    { atMs: startedMs + 50 * MINUTE_MS, k: "flask", count: 130 },
    { atMs: startedMs + 70 * MINUTE_MS, k: "rankedUp", hero: BASE!, grade: 4 },
    gearLine(startedMs + 90 * MINUTE_MS, 2),
  ],
  gear: DROPS.map(({ piece, did }) => ({
    piece,
    sold: did.some((d) => d === "sold"),
    rule: null,
  })),
  items: [{ item: "Mystery", count: 6 }],
  silver: { start: null, end: null },
  paused: false,
  done: false,
});

/** The Runs tab as a window shows it: their three columns
 *  side by side (each a card wide, a grid gap between), at the height the
 *  tab has in a 1000-pixel window. */
const RUN_W = 3 * CARD_W + 2 * (WIDE_W - 2 * CARD_W);
const RUN_H = 880;

/** The example run, playing. */
function useRunNow() {
  const { t } = useExample();
  return useMemo(
    () => ({
      run: runNow(placeLabel(t, CAMPAIGN), NOW - 92 * MINUTE_MS),
      start: () => Promise.resolve({ ok: true as const }),
      pause: noop,
      finish: noop,
      stop: noop,
    }),
    [t],
  );
}

/** The Runs tab with the example run playing: its row on top, picked. */
export const PLAYING_SHOT: ManualShot = {
  width: RUN_W,
  Shot: () => (
    <FarmRunContext value={useRunNow()}>
      <Runs />
    </FarmRunContext>
  ),
};

/** The page's tabs with the run's strip beside them. */
export const STRIP_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => {
    const t = useT();
    return (
      <FarmRunContext value={useRunNow()}>
        <ViewTabs
          value="farms"
          onChange={noop}
          ariaLabel={t("farm.tabsAria")}
          trailing={<FarmRunStrip onOpen={noop} />}
          tabs={[
            { value: "farms", label: t("farm.tab.farms") },
            { value: "food", label: t("farm.tab.food") },
            { value: "events", label: t("farm.tab.events") },
            { value: "history", label: t("farm.tab.history") },
          ]}
        />
      </FarmRunContext>
    );
  },
};

// ---------------------------------------------------------------------------
// Food and brews
// ---------------------------------------------------------------------------

function Food(props: { cards: I18nKey[] }) {
  const { t: _, events: __, ...example } = useExample();
  return (
    <Only cards={props.cards}>
      <FoodTab
        {...example}
        save={noop}
        fusions={LEVELING.fusions}
        guardians={LEVELING.guardians}
        farms={FARMS}
      />
    </Only>
  );
}

const WHO_CARDS: I18nKey[] = ["farm.whoTitle"];
export const WHO_SHOT: ManualShot = { width: CARD_W, Shot: () => <Food cards={WHO_CARDS} /> };

const FOOD_NOW_CARDS: I18nKey[] = ["farm.foodNow"];
export const FOOD_NOW_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => <Food cards={FOOD_NOW_CARDS} />,
};

const RANK_CARDS: I18nKey[] = ["farm.byRankTitle"];
export const RANK_SHOT: ManualShot = {
  width: WIDE_W,
  Shot: () => <Food cards={RANK_CARDS} />,
};

const CHICKEN_CARDS: I18nKey[] = ["farm.chickensTitle"];
export const CHICKENS_SHOT: ManualShot = {
  width: CARD_W,
  Shot: () => <Food cards={CHICKEN_CARDS} />,
};

const BREW_CARDS: I18nKey[] = ["farm.brewsTitle"];
export const BREWS_SHOT: ManualShot = { width: CARD_W, Shot: () => <Food cards={BREW_CARDS} /> };

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function Events(props: { open: boolean }) {
  const { heroOf, data, events, food: settings } = useExample();
  const input = useMemo(
    () =>
      farmPointsInput(FARM, farmRoster(data, heroOf), data, settings, LEVELING, RUN.gear, NO_REFS),
    [data, heroOf, settings],
  );
  const nowMs = useNowMs();
  const ahead = useMemo(
    () =>
      farmTake(
        {
          farm: FARM,
          run: RUN,
          data,
          heroOf,
          food: settings,
          leveling: LEVELING,
          scrolls: null,
          events,
          refs: NO_REFS,
        },
        nowMs,
      ).ahead,
    [data, heroOf, settings, events, nowMs],
  );
  return (
    <EventsCard
      events={events}
      farm={FARM}
      input={input}
      ahead={ahead}
      goals={RUN.eventGoals}
      onGoals={noop}
      example={props}
    />
  );
}

export const EVENTS_SHOT: ManualShot = { width: WIDE_W, Shot: () => <Events open={false} /> };
export const SCALE_SHOT: ManualShot = { width: WIDE_W, Shot: () => <Events open /> };

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

const record = (name: string, n: number, endedMs: number): FarmRunRecord => ({
  id: `manual-${n}`,
  startedMs: endedMs - 92 * MINUTE_MS,
  endedMs,
  ending: n === 1 ? "done" : "limit",
  why: n === 1 ? null : "energy",
  farms: [
    {
      ...tally(name),
      ...(n === 1
        ? { end: "rule" as const, rule: { kind: "goalsMet" as const } }
        : { battles: 120, won: 120, energy: 1_920, missing: [{ grade: 4, count: 2 }] }),
    },
  ],
  silver: { start: 4_200_000, end: 4_615_000 },
  items: [
    { item: "Mystery", count: 14 },
    { item: "Ancient", count: 1 },
  ],
  champions: [],
  team: [then(FARMER), then(GOAL)],
  log:
    n === 1
      ? [
          { atMs: endedMs - 92 * MINUTE_MS, k: "started", count: 1 },
          { atMs: endedMs - 90 * MINUTE_MS, k: "fed", hero: BASE!, count: 4 },
          { atMs: endedMs - 40 * MINUTE_MS, k: "rankedUp", hero: BASE!, grade: 4 },
          { atMs: endedMs, k: "ended", ending: "done", why: null },
        ]
      : null,
});

const GEAR_LOG: GearRunLog = {
  run: "manual-1",
  items: [
    ...Array.from({ length: 24 }, () => ({ level: 0, sold: true })),
    ...Array.from({ length: 7 }, () => ({ level: 4, sold: true })),
    ...Array.from({ length: 2 }, () => ({ level: 8, sold: false })),
    ...Array.from({ length: 3 }, () => ({ level: 16, sold: false })),
  ].map(({ level, sold }, i) => ({
    // The card only counts them by level.
    piece: { ...PIECE, id: 1_000 + i, level },
    sold,
    rule: null,
  })),
};

/** No run plays: the Runs tab lists only the runs kept. */
const NO_RUN = {
  run: null,
  start: () => Promise.resolve({ ok: true as const }),
  pause: noop,
  finish: noop,
  stop: noop,
};

/** The Runs tab on the example's two runs kept, and the run playing when
 *  the context has one. */
function Runs() {
  const { t, heroOf, data } = useExample();
  const example = useMemo(() => {
    const name = placeLabel(t, CAMPAIGN);
    return {
      runs: [record(name, 1, NOW - DAY / 4), record(name, 2, NOW - 2 * DAY)],
      gear: GEAR_LOG,
    };
  }, [t]);
  return (
    <Box sx={{ height: RUN_H, display: "flex", flexDirection: "column" }}>
      <FarmHistory data={data} heroOf={heroOf} saveTags={noop} example={example} />
    </Box>
  );
}

export const HISTORY_SHOT: ManualShot = {
  width: RUN_W,
  Shot: () => (
    <FarmRunContext value={NO_RUN}>
      <Runs />
    </FarmRunContext>
  ),
};
