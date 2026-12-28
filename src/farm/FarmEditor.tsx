/**
 * One farm, opened in place (`docs/farm-spec.md`, "The page"): its place, its team
 * and what its empty slots take, its leveling goals, its
 * stop rules, the food it may use, and what it takes. Every edit saves at
 * once. The goal card is laid out whatever the empty slots take: changing
 * it never moves a control.
 */
import {
  startTransition,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import PushPinRounded from "@mui/icons-material/PushPinRounded";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import {
  api,
  uiMsgFromError,
  type GameEvent,
  type HeroRow,
  type HeroScrolls,
  type EnergyItem,
  type LevelingNow,
} from "../api";
import { energyOf, mayRefill } from "./energy";
import { average, EnergyCount, Gives, IconCount, PaysFor, Sources, Totals } from "./iconCount";
import {
  CardGrid,
  Explainer,
  Fact,
  FieldRow,
  FitScroll,
  FLEX_FILL,
  hoverMarks,
  IconLabel,
  InfoTip,
  intOr,
  intOrNull,
  moveRows,
  NumberField,
  PanelReset,
  RemoveAllButton,
  rowMenuProps,
  RowMenu,
  SettingSwitch,
  Toolbar,
  TruncatedText,
  ValueRow,
  type MenuAt,
  markName,
  nameMarks,
} from "../components";
import { useDraws } from "../arenaLegDialog";
import { useStagePicker } from "../enemyRow";
import { unreadReach, type Reach } from "./reach";
import { placeLabel, placeSwitches, playsRank } from "../fightPlace";
import { baseTypeId } from "../heroKind";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { ChampSelectDialog } from "../optimizer/champTable";
import {
  champDisplayName,
  champFaces,
  champIndex,
  pieceIndex,
  rosterRowOf,
  type AccountData,
  type Tags,
} from "../optimizer/model";
import { TeamPickMenu } from "../optimizer/teamMode";
import { FaceStrip } from "../rosterPicker";
import { grouped } from "../arenaStats";
import { OWN_FACE, ownSourceOf } from "../faceCard";
import { savedOfTeam } from "../champFacesContext";
import { EquipPlanDialog } from "../equipPlan";
import { EquipTeamPress, PrePlayRow } from "../runConsole";
import { useApp, useBattleRun } from "../state";
import { driftedMembers, teamEquipTargets } from "../teamEquip";
import { FarmRunContext } from "./run";
import { CONTROLS, NO_VALUE, TABULAR } from "../theme";
import { useWindowShape } from "../responsive";
import { useKeyedResult } from "../uiSession";
import { FarmCard, FarmRail } from "./FarmCard";
import { foodContext, isFood } from "./food";
import {
  ascensionCap,
  atMinotaur,
  CHICKEN_RANKS,
  goalHeroIds,
  hasStop,
  maxLevelFor,
  TOP_RANK,
  withoutStop,
  type Farm,
  type FarmFill,
  type FarmRun,
  type FarmWay,
  type FoodSettings,
  type HeroId,
  type LevelingGoal,
  type RefBattles,
  type StopRule,
} from "./model";
import { canFarmAt, GAME_WHY, noStageOpen, type GameTeam } from "./gameFarm";
import { ascendTotal, type BrewRow } from "./plan";
import { SCROLLS, scrollsDone, winsLeft, winsOf } from "./scrolls";
import { farmOutlook, farmTake, usedUpIds } from "./take";
import { BrewsOnly, LONG_LIST, ROWS, UsedUpRows } from "./UsedUp";
import { GameIcon, ItemIcon } from "../icons";
import { gameNameOf, ITEMS } from "../resourceIcons";
import { chickenItem } from "./gained";
import { ItemTimes } from "./ItemTimes";
import { predictStop, type StopPrediction } from "./points";
import { levelPoints } from "./pointsCap";
import { fitToPlace, potionCounts, potionsAt, withPotions, SILVER_KEY } from "./potions";
import { afterEnd, reachedAt, type Gains } from "./forecast";
import {
  brewItem,
  brewsUsed,
  farmBrews,
  farmMembers,
  IDLE_WHY,
  farmPlaces,
  farmPointsInput,
  farmRoster,
  allLacking,
  lackingMasteries,
  masterySeekers,
  raidFactor,
} from "./roster";

/** How long the settings rest before the plan is worked out again (ms). */
const PLAN_DEBOUNCE_MS = 250;

/** What a right-click menu of each list's rows is called. */
const MENU_TITLE = {
  goals: "farm.goalMenuTitle",
  scrolls: "farm.scrollsMenuTitle",
} satisfies Record<string, I18nKey>;
/** What the champion picker of each list is called. */
const PICK_TITLE = {
  members: "farm.pickMembersTitle",
  goal: "farm.pickGoalTitle",
  scrolls: "farm.pickScrollsTitle",
} satisfies Record<string, I18nKey>;

/** The stop rules with a number, each always on the card: empty is off. */
const NUMBERED = ["battles", "minutes", "lossesInRow", "noPointsInRow", "silverGained"] as const;
type Numbered = (typeof NUMBERED)[number];

const STOP_UNIT: Record<Numbered, I18nKey> = {
  battles: "farm.battlesUnit",
  minutes: "farm.minutesUnit",
  lossesInRow: "farm.lossesUnit",
  noPointsInRow: "farm.battlesUnit",
  silverGained: "farm.silverUnit",
};

const STOP_TIP: Record<Numbered, I18nKey> = {
  battles: "farm.stop.battlesTip",
  minutes: "farm.stop.minutesTip",
  lossesInRow: "farm.stop.lossesInRowTip",
  noPointsInRow: "farm.stop.noPointsInRowTip",
  silverGained: "farm.stop.silverGainedTip",
};

const STOP_LABEL: Record<StopRule["kind"], I18nKey> = {
  eventPoints: "farm.stop.eventPoints",
  eventTarget: "farm.stop.eventTarget",
  goalsMet: "farm.stop.goalsMet",
  battles: "farm.stop.battles",
  minutes: "farm.stop.minutes",
  lossesInRow: "farm.stop.lossesInRow",
  noPointsInRow: "farm.stop.noPointsInRow",
  silverGained: "farm.stop.silverGained",
  potionsGained: "farm.stop.potionsGained",
  allMaxLevel: "farm.stop.allMaxLevel",
};

/** What a stop rule's prediction says, or null when there is nothing to
 *  say (unknown, or the event is not running): reached after ≈N battles, or a
 *  warning that the farm scores nothing there or its plan falls short. */
export function reachLine(
  t: TranslateFn,
  p: StopPrediction,
): { text: string; warn: boolean } | null {
  switch (p.reach.kind) {
    case "battles":
      return { text: t("farm.stopEventReach", { count: grouped(p.reach.battles) }), warn: false };
    case "none":
      return { text: t("farm.stopEventNone"), warn: true };
    case "short":
      return { text: t("farm.stopEventShort", { points: grouped(p.reach.points) }), warn: true };
    case "unknown":
      return p.score?.afterFirst ? { text: t("farm.stopEventAfterFirst"), warn: false } : null;
  }
}

const whole = (raw: string, min = 0) => Math.max(min, intOr(raw, min));

/** The goals' ascension steps by base type id, and the resources held. */
type AscRead = {
  steps: Record<number, Record<string, number>[]>;
  held: Record<string, number>;
};

/** "All leveling goals met" stands while the farm has goals, and only then.
 *  The first goal turns "Nobody left to level" on too: without it a farm
 *  that swaps in nobody else would play on once its goals are leveled. */
function withGoals(farm: Farm, goals: LevelingGoal[]): Farm {
  const has = hasStop(farm.stop, "goalsMet");
  let stop =
    goals.length > 0 && !has
      ? [{ kind: "goalsMet" } as StopRule, ...farm.stop]
      : goals.length === 0
        ? withoutStop(farm.stop, "goalsMet")
        : farm.stop;
  if (goals.length > 0 && !farm.goals.length && !hasStop(stop, "allMaxLevel"))
    stop = [...stop, { kind: "allMaxLevel" }];
  // Food for the goals without a goal swaps nobody in; the first goal on
  // Nobody swaps in the food it needs.
  const team =
    !goals.length && farm.team.fill === "goalFood"
      ? { ...farm.team, fill: "none" as const }
      : goals.length && !farm.goals.length && farm.team.fill === "none"
        ? { ...farm.team, fill: "goalFood" as const }
        : farm.team;
  return { ...farm, goals, stop, team };
}

export function FarmEditor(props: {
  farm: Farm;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The game's tables and stock now; null while they are not read. */
  leveling: LevelingNow | null;
  /** The mastery scrolls read (`useScrolls`). */
  scrolls: HeroScrolls[] | null;
  /** The energy held now; null while not read. */
  held: number | null;
  /** The gems held now; null while not read. */
  gems?: number | null;
  /** The events running now; empty while the game is not read. */
  events: GameEvent[];
  /** The reference battles of the kept runs (`pastRefs`). */
  refs: readonly RefBattles[];
  food: FoodSettings;
  saveTags: (tags: Tags) => void;
  /** Which stages the place picker offers; undefined = all. */
  reach?: Reach;
  onChange: (farm: Farm) => void;
  /** A new farm at a place: what a card's Reset puts back. */
  fresh: (place: Farm["place"]) => Farm;
  /** The Run settings card, holding the farm's stop rules (`stops`);
   *  `brews`: the brew items the plan pours (`brewsUsed`). */
  run: (stops: ReactNode, lead: ReactNode, brews: readonly string[]) => ReactNode;
  /** Cards after the farm's own (the gear card). */
  after?: ReactNode;
  /** The start: first in the right-hand card, above what the farm takes,
   *  so a plan that changes never moves it. */
  start?: ReactNode;
  /** After a brew: read the game and the roster again. */
  onBrewed?: () => void;
  /** The run's settings: its energy, brews, event goals and gear. */
  settings: FarmRun;
  /** The game's team, while the farm plays what the game has open. */
  game?: GameTeam | null;
}) {
  const t = useT();
  const draws = useDraws();
  const { farm, data, heroOf } = props;
  const set = (patch: Partial<Farm>) => props.onChange({ ...farm, ...patch });
  const champById = useMemo(() => champIndex(data.champions), [data.champions]);
  const roster = useMemo(() => farmRoster(data, heroOf), [data, heroOf]);
  // A goal's picker offers only champions with levels still to gain.
  const belowTop = useMemo(
    () => ({ ...data, champions: data.champions.filter((c) => c.level < maxLevelFor(TOP_RANK)) }),
    [data],
  );
  const members = farmMembers(farm, data, props.leveling);
  // With no stage to play open in the game, `farm.place` is only the stored one.
  const noStage = noStageOpen(props.game);
  const scrollsHere = !noStage && atMinotaur(farm.place);
  const fill = farm.team.fill === "masteries" && !scrollsHere ? "none" : farm.team.fill;
  /** The farm's own champions take every slot. */
  const noSlot = members.length >= farmPlaces(farm, props.leveling);
  /** Food is picked, but the farm's own champions leave it no slot. */
  const full = (fill === "food" || fill === "goalFood") && noSlot;
  /** Someone levels here: a goal, food with a free slot, or scrolls. */
  const levels = scrollsHere || (fill === "food" && !full) || farm.goals.length > 0;
  /** Why food for the goals cannot be picked: no goal, or no free slot. */
  const goalFoodWhy = !farm.goals.length
    ? t("farm.fill.goalFoodNoGoal")
    : noSlot && fill !== "goalFood"
      ? t("farm.fillFull")
      : null;
  // A masteries farm shows who fills its empty places now, without those
  // who have every scroll already.
  const scrolled = scrollsDone(props.scrolls);
  const seekers = masterySeekers(farm, data, props.leveling, scrolled);
  const places = farmPlaces(farm, props.leveling);
  const scrollsOn = fill === "masteries";
  /** Why the other fills are greyed out at the Minotaur. */
  const scrollsOnly = scrollsHere && { disabled: true, hover: t("farm.fillScrollsOnly") };
  // What this stage can drop, and how many of each the farm is after.
  const potions = noStage ? [] : potionsAt(farm.place);
  const asked = potionCounts(farm.stop);
  const team = farm.team.teamId ? data.teams.teams[farm.team.teamId] : undefined;

  const picker = useStagePicker({
    place: farm.place,
    setPlace: (place) => place && props.onChange(fitToPlace({ ...farm, place })),
    heroOf,
    reach: props.reach,
  });
  const [teamAt, setTeamAt] = useState<HTMLElement | null>(null);
  /** EQUIP TEAM, as on the Battle page's Run card: the saved team's members
   *  the farm fields who wear other gear than it saved. Food swapped into the
   *  empty places is no member, so it is never counted. */
  const { health } = useApp();
  const { battleRun } = useBattleRun();
  const farmRun = use(FarmRunContext)?.run;
  const pieceById = useMemo(() => pieceIndex(data.pieces), [data.pieces]);
  const [equipping, setEquipping] = useState<number[] | null>(null);
  const [picking, setPicking] = useState<"members" | "goal" | "scrolls" | null>(null);
  /** The menu of a leveling goal or a champion picked for scrolls. Stop rules
   *  have none: they are fixed fields, and the order they are checked in
   *  decides nothing a user sees. */
  const [itemMenu, setItemMenu] = useState<{
    at: MenuAt;
    list: "goals" | "scrolls";
    i: number;
  } | null>(null);

  // What ascending the goals' champions takes, and the potions held: read
  // for the goals that ask for an ascension.
  const ascTypes = useMemo(
    () =>
      [
        ...new Set(
          farm.goals.flatMap((g) => {
            const c = g.kind === "champion" && g.ascension != null && champById.get(g.heroId);
            return c ? [baseTypeId(c.typeId)] : [];
          }),
        ),
      ].sort((a, b) => a - b),
    [farm.goals, champById],
  );
  const ascKey = `${data.accountId}|${ascTypes.join()}`;
  const [ascRead, setAscRead] = useKeyedResult<AscRead | "failed">();
  useEffect(() => {
    if (!ascTypes.length) return;
    let alive = true;
    void Promise.all([api.ascendCosts(ascTypes), api.resourceIds()]).then(
      ([steps, held]) => alive && setAscRead(ascKey, { steps, held }),
      () => alive && setAscRead(ascKey, "failed"),
    );
    return () => {
      alive = false;
    };
  }, [ascKey, ascTypes, setAscRead]);
  const ascNow = ascTypes.length ? ascRead(ascKey) : null;
  /** A goal's ascension as typed: empty or 0 is none; never past what its
   *  rank allows, nor her type's top once that is read. */
  const ascensionTyped = (raw: number | null, g: { heroId: HeroId; grade: number }) => {
    const c = champById.get(g.heroId);
    const steps = c && ascNow && ascNow !== "failed" ? ascNow.steps[baseTypeId(c.typeId)] : null;
    const top = Math.min(ascensionCap(Math.max(g.grade, c?.grade ?? 0)), steps?.length ?? TOP_RANK);
    return raw == null || raw <= 0 ? null : Math.min(raw, top) || null;
  };

  // Who qualifies as food for this farm right now, by the food settings.
  const qualify = useMemo(() => {
    const ctx = foodContext(roster, props.food, members, goalHeroIds(farm.goals), {
      fusions: props.leveling?.fusions ?? [],
      guardians: props.leveling?.guardians ?? [],
    });
    return roster.filter((c) => isFood(c, props.food, ctx).ok).length;
  }, [roster, members, farm.goals, props.food, props.leveling]);
  const game = props.game ?? null;
  /** The team before anyone is swapped in, in its own order. */
  const ownTeam = game ? game.squad : members;
  /** The scroll list's rows: the team's own short of a mastery, then the
   *  picked champions, in the order they are swapped in. One of the team with
   *  every scroll keeps their row and says so: a row that went once the
   *  scrolls are read would move every control below. */
  const scrollRows = scrollsOn
    ? [
        ...new Set([
          ...ownTeam.filter((id) => lackingMasteries([id], data) > 0),
          ...farm.scrollsFor,
        ]),
      ]
    : [];

  // The game's team plays instead of the saved one: no saved gear is in play.
  const savedTeam = game ? undefined : team;
  const equipIds = savedTeam
    ? driftedMembers(
        savedTeam,
        members.flatMap((id) => champById.get(id) ?? []),
        pieceById,
      )
    : [];
  /** The game's team plays, and others are swapped in around who stays. */
  const swaps = game != null && fill !== "none";
  const faces = game ? game.squad : [...members, ...seekers];
  const teamPlace = team?.battle.place ?? null;
  const elsewhere =
    !game && teamPlace && playsRank(teamPlace, farm.place) == null ? teamPlace : null;
  const farmsThere = elsewhere != null && canFarmAt(elsewhere, props.reach ?? unreadReach);
  const gameLine = (g: GameTeam) =>
    g.why === "closed"
      ? ""
      : g.why
        ? t(GAME_WHY[g.why], { place: placeLabel(t, farm.place) })
        : swaps
          ? t("farm.gameStays", { count: g.stays.size })
          : t("farm.gameTeam");
  const teamLine = game
    ? gameLine(game)
    : !team
      ? t("farm.pickedTeam")
      : elsewhere
        ? t("farm.builtFor", { place: placeLabel(t, elsewhere) })
        : teamPlace
          ? t("farm.builtForHere")
          : "";

  // The plan, worked out again a moment after the settings last changed and
  // at low priority: typing in a field never waits on it.
  const takeOf = () => farmTake({ ...props, run: props.settings }, Date.now());
  const [take, setTake] = useState(takeOf);
  const bill = take.bill;
  const takeNow = useEffectEvent(() => startTransition(() => setTake(takeOf())));
  // A farm laid over the game's team is a new object each render.
  const farmKey = JSON.stringify(farm);
  // Only TYPING waits: the farm or the run's settings changed. Data that
  // arrives (the roster, the leveling tables, the events) is worked in at
  // once — a plan that waited a quarter second after the last arrival showed
  // its first, incomplete answer and then jumped.
  const typedRef = useRef({ farmKey, settings: props.settings });
  useEffect(() => {
    const was = typedRef.current;
    typedRef.current = { farmKey, settings: props.settings };
    const typing = was.farmKey !== farmKey || was.settings !== props.settings;
    const timer = setTimeout(() => takeNow(), typing ? PLAN_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [
    farmKey,
    data,
    heroOf,
    props.food,
    props.leveling,
    props.scrolls,
    props.events,
    props.settings,
  ]);
  const asksInbox = mayRefill(props.settings.refill);
  const [inbox, setInbox] = useState<{ items: EnergyItem[]; atMs: number }>({
    items: [],
    atMs: 0,
  });
  useEffect(() => {
    if (!asksInbox) return;
    let alive = true;
    void api
      .energyStock()
      .catch(() => [])
      .then((items) => alive && setInbox({ items, atMs: Date.now() }));
    return () => {
      alive = false;
    };
  }, [asksInbox]);
  // What starting it comes to, as the start dialog says it too.
  const outlook = farmOutlook({ ...props, run: props.settings }, take, {
    energy: props.held,
    gems: props.gems ?? null,
    items: asksInbox ? inbox.items : [],
    atMs: inbox.atMs,
  });
  const { perWin, unplanned, byHeld, uncounted, use: takes } = outlook;
  const idle = noStage ? null : outlook.idle;
  // Who plays is not known yet: numbers now would be wrong and jump.
  const unread = game?.why === "scrollsUnread";
  const noBattle = outlook.noBattle || idle != null || take.brewsOnly || unread;
  const lacking = (fill === "masteries" && perWin > 0 && take.scrolls) || [];
  const scrollWins = winsOf(lacking);
  const silverWanted = farm.stop.find((x) => x.kind === "silverGained")?.count;
  // Where the forecast reaches a drop or the silver: its battles and their
  // energy, each at the stage it plays. Nothing while it is not played.
  const ahead = take.ahead;
  const reached = (test: (got: Gains) => boolean) => ahead && reachedAt(ahead.battles, test);
  const potionAt = (id: string, count: number) => reached((g) => (g.potions[id] ?? 0) >= count);
  const each = (
    perWin <= 0
      ? []
      : [
          ...potions.flatMap((p) => {
            const count = asked[p.id] ?? 0;
            return count > 0
              ? [
                  {
                    key: p.id,
                    what: <ItemTimes item={p.id} count={count} />,
                    at: potionAt(p.id, count),
                  },
                ]
              : [];
          }),
          ...(silverWanted
            ? [
                {
                  key: "silver",
                  what: (
                    <IconCount
                      name={t("farm.stop.silverGained")}
                      icon={<ItemIcon item={SILVER_KEY ?? ""} size={CONTROLS.itemIcon} />}
                      value={grouped(silverWanted)}
                    />
                  ),
                  at: reached((g) => g.silver >= silverWanted),
                },
              ]
            : []),
        ]
  ).flatMap((r) => (r.at ? [{ ...r, at: r.at }] : []));
  // The brew plan: brews and XP Barrels to use now, least energy left first.
  const brews = farmBrews(
    farm,
    bill,
    data,
    props.leveling,
    props.food,
    props.settings.brews.use === "own" ? "own" : "any",
    levelPoints(props.events, roster),
  );
  // The champions the run may feed for XP, over the whole plan.
  const feeds = take.list?.feeds ?? [];
  const [brewing, setBrewing] = useState(false);
  // On a phone a goal's name takes its own line, its fields the next.
  const phone = useWindowShape().phone;
  const [brewNote, setBrewNote] = useState<string | null>(null);
  /** Uses `rows` one champion and item at a time; the first refusal stops. */
  const brew = async (rows: BrewRow[]) => {
    setBrewing(true);
    setBrewNote(null);
    const done: HeroId[] = [];
    try {
      for (const r of rows) {
        await api.championBrew(data.accountId, {
          heroId: r.heroId,
          affinity: r.affinity,
          count: r.brews,
        });
        done.push(r.heroId);
      }
    } catch (e) {
      setBrewNote(uiMsgFromError(t, e));
    } finally {
      if (done.length) await api.championsRefresh(data.accountId, done).catch(() => false);
      props.onBrewed?.();
      setBrewing(false);
    }
  };
  const saves = (rows: BrewRow[]) =>
    t("farm.brewsSave", {
      energy: grouped(Math.round(rows.reduce((n, r) => n + r.energySaved, 0))),
      silver: grouped(rows.reduce((n, r) => n + r.silver, 0)),
    });
  /** What Brew uses once the plan has nothing left for her: brews to the
   *  level the plan needs at her rank, below the brews kept, the last one
   *  losing what it must. No XP Barrel. `use` "any" only once none of her
   *  own affinity are left: those are the last resort. */
  const forcedBrews = (heroId: HeroId, use: "own" | "any"): BrewRow[] =>
    (bill &&
      farmBrews(
        farm,
        { ...bill, levelJobs: bill.levelJobs.filter((j) => j.heroId === heroId) },
        data,
        props.leveling,
        {
          ...props.food,
          xpWasteMax: Infinity,
          brews: {
            ...props.food.brews,
            keep: Object.fromEntries(Object.keys(props.leveling?.brews ?? {}).map((a) => [a, 0])),
          },
        },
        use,
        undefined,
        new Set([heroId]),
      )) ??
    [];
  /** One champion's line under her goal: what she drinks now, a Brew. */
  const brewLine = (heroId: HeroId) => {
    const safe = (brews ?? []).filter((r) => r.heroId === heroId);
    // The plan's brews first; once none are left, her own affinity's that
    // still reach her level; once those are gone, another affinity's. Each
    // forced step behind its own warning.
    const own = safe.length === 0 && brews != null ? forcedBrews(heroId, "own") : [];
    const other =
      safe.length === 0 && brews != null && own.length === 0 ? forcedBrews(heroId, "any") : [];
    const forced = own.length ? "farm.brewForcedTip" : other.length ? "farm.brewOtherTip" : null;
    const mine = safe.length ? safe : own.length ? own : other;
    // Nothing to brew, or no plan while the game shows no team selection:
    // no line at all.
    if (mine.length === 0) return null;
    return (
      <Stack
        key={`brew-${heroId}`}
        className="farm-goals-full"
        direction="row"
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.toolbar,
          flexWrap: "wrap",
          // Under the name: the face column stays clear.
          pl: `${CONTROLS.faceStripW(1) + CONTROLS.faceGapPx}px`,
        }}
        data-testid="farm-goal-brew"
      >
        <Button disabled={brewing} onClick={() => void brew(mine)}>
          {t("farm.brew")}
        </Button>
        {forced && (
          <Explainer tip={t(forced, { brew: t("farm.brew"), tab: t("farm.tab.food") })}>
            <WarningAmberRounded
              data-testid="farm-brew-forced"
              sx={{ fontSize: CONTROLS.actionGlyph, color: "warning.main" }}
            />
          </Explainer>
        )}
        {mine.map((r) => (
          <ItemTimes key={r.affinity ?? ""} item={brewItem(r.affinity)} count={r.brews} />
        ))}
        <Typography variant="hint" sx={TABULAR}>
          {saves(mine)}
        </Typography>
      </Stack>
    );
  };
  /** One champion's line under her goal: the ascension she is to reach, and
   *  the potions it still takes against those held. */
  const ascendLine = (g: Extract<LevelingGoal, { kind: "champion" }>, i: number) => {
    const c = champById.get(g.heroId);
    const read = g.ascension != null && c ? ascNow : null;
    const steps =
      read == null || read === "failed" ? null : (read.steps[baseTypeId(c!.typeId)] ?? []);
    const total = c && steps ? ascendTotal(c, g, steps) : {};
    const held = read == null || read === "failed" ? {} : read.held;
    const short = Object.entries(total).some(([id, n]) => (held[id] ?? 0) < n);
    const need = Object.entries(total);
    // The label and field sit in the Rank columns of the grid above; the
    // potions it takes follow in one row, overlapping where it is narrow.
    // Their counts are the row's hover.
    const costs =
      read === "failed" ? (
        <Typography variant="hint">{t("farm.ascendUnavailable")}</Typography>
      ) : need.length > 0 ? (
        <Explainer
          tip={
            <Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, auto)",
                  alignItems: "center",
                  columnGap: CONTROLS.gap.toolbar,
                }}
              >
                {need.map(([id, n]) => (
                  <Box key={id} sx={{ display: "contents" }}>
                    <ItemIcon item={id} size={CONTROLS.itemIcon} />
                    <Box component="span" sx={{ ...TABULAR, textAlign: "right" }}>
                      {grouped(n)}
                    </Box>
                    <Box component="span" sx={{ ...TABULAR, textAlign: "right" }}>
                      {t("farm.ascendHeld", { held: grouped(Math.floor(held[id] ?? 0)) })}
                    </Box>
                    <span>{gameNameOf(id)}</span>
                  </Box>
                ))}
              </Box>
              {short && <Box sx={{ color: "warning.main" }}>{t("farm.ascendShortNote")}</Box>}
            </Box>
          }
        >
          <Stack
            direction="row"
            sx={{ alignItems: "center", minWidth: 0, gap: CONTROLS.gap.wrap }}
            data-testid="farm-goal-ascend"
          >
            {need.map(([id]) => (
              // Shrinks to nothing before the row wraps: the next one overlaps it.
              <Box key={id} sx={{ display: "flex", flex: "0 1 auto", minWidth: 0 }}>
                <ItemIcon item={id} size={CONTROLS.itemIcon} />
              </Box>
            ))}
            {short && (
              <WarningAmberRounded sx={{ fontSize: CONTROLS.actionGlyph, color: "warning.main" }} />
            )}
          </Stack>
        </Explainer>
      ) : null;
    return (
      <Box key={`asc-${g.heroId}`} sx={{ display: "contents" }} data-testid="farm-goal-ascension">
        <Explainer tip={t("farm.goalAscensionTip")}>
          <Typography variant="label" sx={{ gridColumn: phone ? 1 : 2 }}>
            {t("farm.goalAscension")}
          </Typography>
        </Explainer>
        <NumberField
          value={g.ascension}
          min={0}
          placeholder={t("farm.goalAscensionEmpty")}
          onChange={(raw) => setGoal(i, { ...g, ascension: ascensionTyped(intOrNull(raw), g) })}
        />
        <Box sx={{ gridColumn: phone ? "3 / -1" : "4 / -1", minWidth: 0 }}>{costs}</Box>
      </Box>
    );
  };
  // What an event stop rule's milestone takes here — shown only; the run
  // stops on the game's own tally.
  const pointsInput = useMemo(
    () =>
      farmPointsInput(
        farm,
        roster,
        data,
        props.food,
        props.leveling,
        props.settings.gear,
        props.refs,
      ),
    [farm, roster, data, props.food, props.leveling, props.settings.gear, props.refs],
  );

  const move = <T,>(list: T[], i: number, d: number): T[] => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    return next;
  };
  /** Changes the goals, the champions picked for scrolls or the stop rules. */
  const editList = (list: "goals" | "scrolls" | "stop", change: <T>(all: T[]) => T[]) =>
    list === "goals"
      ? props.onChange(withGoals(farm, change(farm.goals)))
      : set(
          list === "scrolls"
            ? { scrollsFor: change(farm.scrollsFor) }
            : { stop: change(farm.stop) },
        );
  const removeAt = (list: "goals" | "scrolls" | "stop", i: number) =>
    editList(list, (all) => all.filter((_, j) => j !== i));
  const itemRows = (() => {
    if (!itemMenu) return null;
    const { i, list } = itemMenu;
    const last = (list === "goals" ? farm.goals : farm.scrollsFor).length - 1;
    const go = (f: () => void) => () => {
      setItemMenu(null);
      f();
    };
    return {
      heading: t(MENU_TITLE[list]),
      arrange: [
        ...moveRows(t, {
          first: i === 0,
          last: i === last,
          move: (by) => go(() => editList(list, (all) => move(all, i, by)))(),
        }),
      ],
      del: {
        label: t("common.remove"),
        noKey: true,
        run: () => removeAt(list, i),
      },
    };
  })();

  /** One goal, champion picked for scrolls or stop rule with its remove
   *  button; a goal's or champion's menu on a right-click. `cells`: the body is
   *  cells of the list's own grid (a subgrid), so every row's columns line up. */
  const itemRow = (
    list: "goals" | "scrolls" | "stop",
    i: number,
    body: ReactNode,
    removable = true,
    cells = false,
  ) => (
    <Stack
      key={i}
      direction="row"
      sx={
        cells
          ? {
              display: "grid",
              gridColumn: "1 / -1",
              gridTemplateColumns: "subgrid",
              alignItems: "center",
            }
          : { alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0 }
      }
      {...(list !== "stop" && removable
        ? rowMenuProps(t(MENU_TITLE[list]), (at) => setItemMenu({ at, list, i }))
        : null)}
    >
      {cells ? body : <Box sx={{ flex: 1, minWidth: 0 }}>{body}</Box>}
      <IconLabel label={t("common.remove")}>
        <Box component="span" sx={{ visibility: removable ? "visible" : "hidden" }}>
          <IconButton
            aria-label={t("common.remove")}
            disabled={!removable}
            onClick={() => removeAt(list, i)}
          >
            <CloseRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
          </IconButton>
        </Box>
      </IconLabel>
    </Stack>
  );

  /** What a champion's scrolls still take: wins and energy, or why nothing is
   *  counted. */
  const scrollCells = (id: HeroId): ReactNode => {
    const c = champById.get(id);
    const got = props.scrolls?.find((s) => s.id === id)?.got;
    const wins = got && winsLeft(farm, got);
    const says = !c
      ? ""
      : lackingMasteries([id], data, scrolled) === 0
        ? t("farm.scrollsAll")
        : c.inStorage || c.inReserve
          ? t(c.inStorage ? "place.vault" : "place.reserve")
          : wins == null || !Number.isFinite(wins) || perWin <= 0
            ? NO_VALUE
            : null;
    return says != null ? (
      <Typography variant="hint" sx={{ gridColumn: "span 4", textAlign: "right" }}>
        {says}
      </Typography>
    ) : (
      <>
        <Typography variant="body" sx={{ ...TABULAR, gridColumn: "span 2", textAlign: "right" }}>
          {t("farm.scrollsWins", { count: grouped(wins!) })}
        </Typography>
        <Box sx={{ gridColumn: "span 2" }}>
          <EnergyCount energy={wins! * perWin} about />
        </Box>
      </>
    );
  };
  /** Those who could still be picked for scrolls. Nobody while the scrolls are
   *  being read: who has them all is not known yet. */
  const scrollsOpen =
    scrollsOn && (props.scrolls || !props.leveling)
      ? allLacking(data, scrolled).filter((c) => !scrollRows.includes(c.id))
      : [];

  /** The lowest rank a goal may ask: a champion's own rank now. */
  const rankFrom = (g: LevelingGoal) =>
    g.kind === "champion" ? (champById.get(g.heroId)?.grade ?? 1) : 1;
  const setGoal = (i: number, g: LevelingGoal) =>
    props.onChange(
      withGoals(
        farm,
        farm.goals.map((x, j) => (j === i ? g : x)),
      ),
    );

  const stopValue = (s: StopRule): ReactNode => {
    switch (s.kind) {
      case "eventPoints": {
        // The take's own line for this stop (the one the card's confirm reads);
        // worked out here only while the take has not caught up with a stop
        // just added.
        const p =
          take.stops.find(
            (x) => x.eventId === s.eventId && (x.milestone?.n ?? s.milestone) === s.milestone,
          ) ?? predictStop(props.events, s.eventId, s.milestone, pointsInput, take.ahead);
        const line = reachLine(t, p);
        return (
          <Stack sx={{ minWidth: 0 }} data-testid="farm-stop-event">
            {p.event && <TruncatedText variant="body" text={p.event.title} />}
            <Typography variant="label" sx={TABULAR}>
              {p.milestone
                ? t("farm.stopEventMilestone", {
                    n: p.milestone.n ?? s.milestone,
                    points: grouped(p.milestone.points),
                  })
                : t("farm.milestone", { n: s.milestone })}
            </Typography>
            {p.event && p.milestone && (
              <Typography variant="hint" sx={TABULAR}>
                {t("farm.stopEventProgress", {
                  points: grouped(Math.min(p.event.points, p.milestone.points)),
                  target: grouped(p.milestone.points),
                })}
              </Typography>
            )}
            {line && (
              <Typography variant="hint" color={line.warn ? "warning" : undefined}>
                {line.text}
              </Typography>
            )}
            {p.reach.kind === "battles" && p.reach.afterEnd && (
              <Typography variant="hint">{t("farm.stopAfterEnd")}</Typography>
            )}
          </Stack>
        );
      }
      // A picked target is the run's, never a farm's own rule; the rest have
      // their own rows.
      default:
        return null;
    }
  };

  const champOf = (id: number) => {
    const c = champById.get(id);
    return c ? rosterRowOf(c, heroOf) : null;
  };

  return (
    <Stack data-testid="farm-settings" sx={FLEX_FILL}>
      {/* The settings on the left; the start and what the farm takes in a
          rail on the right, as the Battle page keeps its Run card. */}
      <FarmRail
        hideMain={!draws(t("farm.placeTitle"), t("farm.goalsTitle"), t("farm.runTitle"))}
        hideRail={!draws(t("farm.billTitle"))}
        bar={
          <>
            {/* The press sits on the bar's line: its own margin is the rail's. */}
            <Box sx={{ display: "flex", "& > *": { mb: "0 !important" } }}>{props.start}</Box>
            {!noBattle && !unplanned && bill && (
              <Totals
                battles={outlook.battles ?? bill.totals.battles}
                energy={outlook.energy ?? bill.totals.energy}
              />
            )}
          </>
        }
        main={
          <CardGrid
            columns="farm"
            sections={[
              { id: "place", title: t("farm.placeTitle"), keys: ["place"] },
              { id: "goals", title: t("farm.goalsTitle"), keys: ["goals"] },
              { id: "run", title: t("farm.runTitle"), keys: ["run", "gear"] },
              { id: "stop", title: t("farm.stopTitle"), keys: ["stop"] },
            ]}
          >
            <FarmCard
              key="place"
              heading={t("farm.placeTitle")}
              tip={t("farm.teamTip")}
              badge={
                <PanelReset
                  panel={t("farm.placeTitle")}
                  onReset={() => {
                    // The place stays; the team and "use the game's" go back to a new farm's.
                    const { fromGame, stays, team } = props.fresh(farm.place);
                    props.onChange({
                      ...farm,
                      fromGame,
                      stays,
                      team: { ...team, fill: farm.team.fill },
                    });
                  }}
                />
              }
            >
              <SettingSwitch
                label={t("farm.fromGame")}
                hover={t("farm.fromGameTip")}
                on={farm.fromGame === true}
                onChange={(fromGame) => set({ fromGame })}
              />
              <Toolbar>
                <Button
                  data-testid="farm-place"
                  disabled={game != null}
                  onClick={(e) => picker.open(e.currentTarget)}
                >
                  {game?.why === "closed" ? t("farm.gameClosed") : placeLabel(t, farm.place)}
                </Button>
              </Toolbar>
              {picker.elements}
              <Stack spacing={CONTROLS.gap.toolbar}>
                {/* The farmers, then a hollow seat per slot left: food fills
                  them, or they stay empty. The game's whole team, with who
                  stays marked, while the farm plays that. */}
                <FaceStrip
                  affinity
                  seats
                  sourceOf={savedTeam ? ownSourceOf(savedOfTeam(savedTeam)) : OWN_FACE}
                  champs={[
                    ...champFaces(faces, champById, heroOf),
                    ...Array<null>(Math.max(0, places - faces.length)).fill(null),
                  ]}
                  count={Math.max(places, faces.length)}
                  markOf={(_, i) =>
                    swaps && game?.stays.has(faces[i]!) ? (
                      <PushPinRounded color="primary" sx={{ fontSize: CONTROLS.faceMark }} />
                    ) : null
                  }
                  onFaceClick={
                    swaps
                      ? (_, i) => {
                          const id = faces[i]!;
                          set({ stays: { ...farm.stays, [id]: !game?.stays.has(id) } });
                        }
                      : undefined
                  }
                />
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                  <TruncatedText variant="hint" text={teamLine} />
                  {/* Laid out always: picking a team never moves what is below. */}
                  <Box sx={{ visibility: elsewhere ? "visible" : "hidden" }}>
                    <Explainer wrap tip={t(farmsThere ? "farm.farmThereTip" : "farm.farmThereNot")}>
                      <Button
                        disabled={!farmsThere}
                        onClick={() =>
                          elsewhere && props.onChange(fitToPlace({ ...farm, place: elsewhere }))
                        }
                      >
                        {t("farm.farmThere")}
                      </Button>
                    </Explainer>
                  </Box>
                </Stack>
                <Toolbar>
                  <Button disabled={game != null} onClick={(e) => setTeamAt(e.currentTarget)}>
                    {team && !game
                      ? nameMarks(t("farm.savedTeam", { name: markName(team.name) }))
                      : t("farm.useTeam")}
                  </Button>
                  <EquipTeamPress
                    count={equipIds.length}
                    blocker={health?.state === "online" ? null : t("teams.applyOffline")}
                    busy={
                      (farmRun != null && !farmRun.done) || (battleRun != null && !battleRun.done)
                    }
                    onEquip={() => setEquipping(equipIds)}
                  />
                  <Button disabled={game != null} onClick={() => setPicking("members")}>
                    {t("farm.pickMembers")}
                  </Button>
                  <RemoveAllButton
                    count={game != null ? 0 : farm.team.members.length}
                    ask={t("common.removeAllChampsTitle", { count: farm.team.members.length })}
                    detail={t("common.removeAllChampsDetail")}
                    onRemove={() => set({ team: { ...farm.team, members: [] } })}
                  />
                </Toolbar>
              </Stack>
              {teamAt && (
                <TeamPickMenu
                  anchorEl={teamAt}
                  onClose={() => setTeamAt(null)}
                  teams={data.teams}
                  champOf={champOf}
                  teamId={farm.team.teamId ?? null}
                  builtFor={farm.place}
                  onPick={(teamId) => set({ team: { ...farm.team, teamId, members: [] } })}
                />
              )}
              {savedTeam && equipping && (
                <EquipPlanDialog
                  data={data}
                  heroOf={heroOf}
                  title={t("teams.equipPlanTitle", { name: markName(savedTeam.name) })}
                  targets={teamEquipTargets(t, savedTeam, equipping, pieceById)}
                  savedOf={savedOfTeam(savedTeam)}
                  onSaveTags={props.saveTags}
                  onClose={() => setEquipping(null)}
                />
              )}
            </FarmCard>

            <Box
              key="goals"
              data-testid="farm-goals"
              sx={{ display: draws(t("farm.goalsTitle")) ? undefined : "none" }}
            >
              <FarmCard
                heading={t("farm.goalsTitle")}
                tip={
                  scrollsOn
                    ? t("farm.scrollsTip", { stop: t("farm.stop.allMastered") })
                    : t("farm.goalsTip", { fill: t("farm.fill") })
                }
                badge={
                  <PanelReset
                    panel={t("farm.goalsTitle")}
                    onReset={() => {
                      const fresh = props.fresh(farm.place);
                      props.onChange(
                        withGoals(
                          {
                            ...farm,
                            team: { ...farm.team, fill: fresh.team.fill },
                            scrollsFor: fresh.scrollsFor,
                          },
                          fresh.goals,
                        ),
                      );
                    }}
                  />
                }
              >
                <Stack spacing={CONTROLS.gap.section}>
                  <FieldRow
                    label={t("farm.fill")}
                    tip={t("farm.fillRowTip", { none: t("farm.fill.none") })}
                  >
                    <ValueRow<FarmFill>
                      bare
                      label={t("farm.fill")}
                      value={fill}
                      onChange={(f) => set({ team: { ...farm.team, fill: f } })}
                      options={[
                        {
                          value: "none",
                          label: t("farm.fill.none"),
                          ...scrollsOnly,
                        },
                        {
                          value: "food",
                          label: t("farm.fill.food"),
                          hover: t("farm.fillTip"),
                          ...scrollsOnly,
                        },
                        {
                          value: "goalFood",
                          label: t("farm.fill.goalFood"),
                          hover: t("farm.fill.goalFoodTip"),
                          ...(goalFoodWhy != null && { disabled: true, hover: goalFoodWhy }),
                          ...scrollsOnly,
                        },
                        ...(scrollsHere
                          ? [
                              {
                                value: "masteries" as const,
                                label: t("farm.fill.masteries"),
                                hover: t("farm.fill.masteriesTip"),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </FieldRow>
                  {(full ||
                    (farm.scrollsFor.length > 0 && scrollsOn && members.length >= places)) && (
                    <Typography variant="hint">
                      {t(full && farm.goals.length ? "farm.fillFullGoals" : "farm.fillFull")}
                    </Typography>
                  )}
                  {/* One grid: name, Rank, its field, Level or Count, its field,
                  remove — every row's columns line up. */}
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: phone
                        ? "auto minmax(0, 1fr) auto minmax(0, 1fr) auto"
                        : "minmax(0, 1fr) repeat(5, auto)",
                      ...(phone && { "& .farm-goal-name": { gridColumn: "1 / -1" } }),
                      alignItems: "center",
                      columnGap: CONTROLS.gap.toolbar,
                      // A phone's name line: its face's badge hangs below it,
                      // clear of the Rank line under it.
                      rowGap: phone ? CONTROLS.gap.section : CONTROLS.gap.wrap,
                      "& > .farm-goals-full": { gridColumn: "1 / -1" },
                      // Under a phone's Rank line, from the same edge.
                      ...(phone && { "& > .farm-goals-full[data-testid]": { pl: 0 } }),
                      // The last face's badge hangs below it: room, or the scroll cuts it.
                      ...(scrollsOn && { ...LONG_LIST, pb: CONTROLS.gap.toolbar }),
                    }}
                  >
                    {farm.goals.length + scrollRows.length === 0 && (
                      <Typography variant="hint" className="farm-goals-full">
                        {t(scrollsOn ? "farm.scrollsNone" : "farm.goalsNone")}
                      </Typography>
                    )}
                    {scrollRows.map((id) => {
                      const i = farm.scrollsFor.indexOf(id);
                      return (
                        <Box key={`scrolls-${id}`} sx={{ display: "contents" }}>
                          {itemRow(
                            "scrolls",
                            i,
                            <>
                              <Stack
                                className="farm-goal-name"
                                direction="row"
                                sx={{
                                  alignItems: "center",
                                  gap: CONTROLS.gap.toolbar,
                                  minWidth: 0,
                                }}
                              >
                                <FaceStrip
                                  affinity
                                  sourceOf={OWN_FACE}
                                  named
                                  champs={champFaces([id], champById, heroOf)}
                                />
                                <TruncatedText
                                  variant="body"
                                  text={champDisplayName(champById.get(id), heroOf, t)}
                                />
                                {ownTeam.includes(id) && (
                                  <Typography variant="hint" sx={{ flex: "none" }}>
                                    {t("farm.scrollsInTeamMid")}
                                  </Typography>
                                )}
                              </Stack>
                              {scrollCells(id)}
                            </>,
                            i >= 0,
                            true,
                          )}
                        </Box>
                      );
                    })}
                    {farm.goals.map((g, i) => [
                      itemRow(
                        "goals",
                        i,
                        <>
                          {g.kind === "champion" ? (
                            <Stack
                              className="farm-goal-name"
                              direction="row"
                              sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0 }}
                            >
                              <FaceStrip
                                affinity
                                sourceOf={OWN_FACE}
                                named
                                champs={champFaces([g.heroId], champById, heroOf)}
                              />
                              <TruncatedText
                                variant="body"
                                text={champDisplayName(champById.get(g.heroId), heroOf, t)}
                              />
                            </Stack>
                          ) : (
                            <Stack
                              className="farm-goal-name"
                              direction="row"
                              sx={{ alignItems: "center" }}
                            >
                              <Typography variant="body">{t("farm.goalStock")}</Typography>
                              <InfoTip tip={t("farm.goalStockTip")} />
                            </Stack>
                          )}
                          <Typography variant="label">{t("farm.goalRank")}</Typography>
                          <NumberField
                            value={g.grade}
                            min={rankFrom(g)}
                            onChange={(raw) => {
                              // Never below her rank now; the level stays within the rank's top.
                              const grade = Math.min(
                                TOP_RANK,
                                Math.max(rankFrom(g), whole(raw, 1)),
                              );
                              setGoal(
                                i,
                                g.kind === "champion"
                                  ? {
                                      ...g,
                                      grade,
                                      level: Math.min(g.level, maxLevelFor(grade)),
                                      ascension: ascensionTyped(g.ascension, { ...g, grade }),
                                    }
                                  : { ...g, grade },
                              );
                            }}
                          />
                          {g.kind === "champion" ? (
                            <>
                              <Typography variant="label">{t("farm.goalLevel")}</Typography>
                              <NumberField
                                value={g.level}
                                min={1}
                                onChange={(raw) =>
                                  setGoal(i, {
                                    ...g,
                                    level: Math.min(maxLevelFor(g.grade), whole(raw, 1)),
                                  })
                                }
                              />
                            </>
                          ) : (
                            <>
                              <Typography variant="label">{t("farm.goalCount")}</Typography>
                              <NumberField
                                value={g.count}
                                min={1}
                                onChange={(raw) => setGoal(i, { ...g, count: whole(raw, 1) })}
                              />
                            </>
                          )}
                        </>,
                        true,
                        true,
                      ),
                      g.kind === "champion" ? ascendLine(g, i) : null,
                      g.kind === "champion" ? brewLine(g.heroId) : null,
                    ])}
                  </Box>
                  <Toolbar>
                    <Button
                      startIcon={<AddRounded />}
                      disabled={scrollsOn && scrollsOpen.length === 0}
                      onClick={() => setPicking(scrollsOn ? "scrolls" : "goal")}
                    >
                      {t("farm.addChampGoal")}
                    </Button>
                    {scrollsOn ? (
                      <>
                        <Button
                          startIcon={<AddRounded />}
                          disabled={scrollsOpen.length === 0}
                          onClick={() =>
                            set({
                              scrollsFor: [...farm.scrollsFor, ...scrollsOpen.map((c) => c.id)],
                            })
                          }
                        >
                          {t("farm.scrollsAddAll")}
                        </Button>
                        <RemoveAllButton
                          count={farm.scrollsFor.length}
                          ask={t("farm.removeAllScrollsTitle", { count: farm.scrollsFor.length })}
                          detail={t("farm.removeAllScrollsDetail")}
                          onRemove={() => set({ scrollsFor: [] })}
                        />
                      </>
                    ) : (
                      <>
                        <Button
                          startIcon={<AddRounded />}
                          onClick={() =>
                            props.onChange(
                              withGoals(farm, [
                                ...farm.goals,
                                { kind: "stock", grade: 2, count: 1 },
                              ]),
                            )
                          }
                        >
                          {t("farm.addStockGoal")}
                        </Button>
                        <RemoveAllButton
                          count={farm.goals.length}
                          ask={t("farm.removeAllGoalsTitle", { count: farm.goals.length })}
                          detail={t("farm.removeAllGoalsDetail")}
                          onRemove={() => props.onChange(withGoals(farm, []))}
                        />
                      </>
                    )}
                  </Toolbar>
                  {brewNote && (
                    <Typography variant="hint" color="warning" data-testid="farm-brew-note">
                      {brewNote}
                    </Typography>
                  )}
                </Stack>
              </FarmCard>
            </Box>

            {props.run(
              <>
                <Stack spacing={CONTROLS.gap.wrap}>
                  {farm.stop.map((s, i) =>
                    s.kind === "goalsMet" || s.kind === "eventPoints"
                      ? itemRow(
                          "stop",
                          i,
                          <FieldRow
                            label={t(STOP_LABEL[s.kind])}
                            tip={t(
                              s.kind === "goalsMet"
                                ? "farm.stop.goalsMetTip"
                                : "farm.stop.eventPointsTip",
                            )}
                          >
                            {stopValue(s)}
                          </FieldRow>,
                          !(s.kind === "goalsMet" && farm.goals.length > 0),
                        )
                      : null,
                  )}
                  {NUMBERED.map((kind) => {
                    const rule = farm.stop.find((x) => x.kind === kind);
                    return (
                      <FieldRow key={kind} label={t(STOP_LABEL[kind])} tip={t(STOP_TIP[kind])}>
                        <NumberField
                          value={rule && "count" in rule ? rule.count : null}
                          min={0}
                          wide
                          placeholder={t("farm.stopOff")}
                          onChange={(raw) => {
                            const n = intOrNull(raw);
                            const rest = withoutStop(farm.stop, kind);
                            // 0 battles is a farm that only uses brews.
                            const on = n != null && (n > 0 || (n === 0 && kind === "battles"));
                            set({ stop: on ? [...rest, { kind, count: n }] : rest });
                          }}
                          unit={t(STOP_UNIT[kind])}
                        />
                      </FieldRow>
                    );
                  })}
                  <SettingSwitch
                    label={t(
                      fill === "masteries" ? "farm.stop.allMastered" : "farm.stop.allMaxLevel",
                    )}
                    hover={
                      t(
                        fill === "masteries"
                          ? "farm.stop.allMasteredTip"
                          : "farm.stop.allMaxLevelTip",
                      ) +
                      // Off while the farm levels nobody: say why.
                      (levels ? "" : "\n" + t("farm.stop.allMaxLevelNobody"))
                    }
                    // A farm that levels nobody: the run skips it.
                    on={levels && hasStop(farm.stop, "allMaxLevel")}
                    disabled={!levels || scrollsHere}
                    onChange={(on) =>
                      set({
                        stop: on
                          ? [...farm.stop, { kind: "allMaxLevel" }]
                          : withoutStop(farm.stop, "allMaxLevel"),
                      })
                    }
                  />
                  {/* One field per counted drop of this stage, all of them needed. */}
                  {potions.length > 0 && (
                    <Stack direction="row" sx={{ alignItems: "center" }}>
                      <Typography variant="caps">{t(STOP_LABEL.potionsGained)}</Typography>
                      <InfoTip tip={t("farm.stop.potionsGainedTip")} />
                    </Stack>
                  )}
                  {potions.map(({ id }) => {
                    const n = asked[id] ?? 0;
                    return (
                      <FieldRow
                        key={id}
                        name={gameNameOf(id)}
                        label={<ItemIcon item={id} size={CONTROLS.itemIcon} named />}
                      >
                        <NumberField
                          value={n || null}
                          min={0}
                          wide
                          placeholder={t("farm.potionNone")}
                          onChange={(raw) =>
                            set({ stop: withPotions(farm.stop, { ...asked, [id]: whole(raw) }) })
                          }
                          unit={(() => {
                            const at = n > 0 ? potionAt(id, n) : null;
                            return at
                              ? t("farm.potionWins", { count: grouped(at.battles) })
                              : undefined;
                          })()}
                        />
                      </FieldRow>
                    );
                  })}
                </Stack>
              </>,
              <>
                <SettingSwitch
                  label={t("teamFight.superRaid")}
                  hover={t("farm.superRaidTip")}
                  on={raidFactor(farm) > 1}
                  disabled={!placeSwitches(farm.place).superRaid}
                  onChange={(superRaid) => set({ superRaid })}
                />
                <FieldRow
                  label={t("teamFight.title")}
                  tip={t("farm.wayTip", { auto: t("teamFight.auto"), best: t("teamFight.best") })}
                >
                  <ValueRow<FarmWay>
                    bare
                    label={t("teamFight.title")}
                    value={farm.way ?? "auto"}
                    onChange={(way) => set({ way })}
                    options={[
                      { value: "auto", label: t("teamFight.auto") },
                      { value: "best", label: t("teamFight.best") },
                    ]}
                  />
                </FieldRow>
                <FieldRow label={t("prePlay.label")} tip={t("prePlay.farmTip")}>
                  <PrePlayRow
                    bare
                    value={farm.prePlay ?? "off"}
                    onChange={(prePlay) => set({ prePlay })}
                    way={farm.way ?? "auto"}
                    place={farm.place}
                    search={null}
                  />
                </FieldRow>
              </>,
              brewsUsed(brews),
            )}

            {props.after}
          </CardGrid>
        }
        rail={
          <FarmCard
            heading={t("farm.billTitle")}
            tip={t("farm.billTip", { masteries: t("farm.fill.masteries") })}
          >
            {props.start}
            {take.brewsOnly && <BrewsOnly take={take} />}
            {noBattle && !take.brewsOnly && !unread && (
              <Typography variant="hint" color="warning" data-testid="farm-no-battle">
                {idle
                  ? t(IDLE_WHY[idle])
                  : hoverMarks(
                      t("farm.billNoBattle", { energy: t("farm.energy"), cost: grouped(perWin) }),
                    )}
              </Typography>
            )}
            {!noBattle && !unplanned && bill && (
              <Stack spacing={CONTROLS.gap.toolbar}>
                <Typography variant="hint" sx={TABULAR}>
                  {t("farm.qualify", { count: qualify })}
                </Typography>
                <Totals
                  battles={outlook.battles ?? bill.totals.battles}
                  energy={outlook.energy ?? bill.totals.energy}
                >
                  <IconCount
                    name={t("farm.billSilver")}
                    icon={<ItemIcon item={SILVER_KEY ?? ""} size={CONTROLS.itemIcon} />}
                    value={grouped(bill.totals.silver)}
                  />
                </Totals>
                {take.cap && (
                  <Typography variant="hint" data-testid="farm-bill-cap">
                    {hoverMarks(
                      t(take.cap.by === "energy" ? "farm.billCapEnergy" : "farm.billCapBattles", {
                        count: grouped(take.cap.battles),
                        energy: t("farm.energy"),
                        battles: t("farm.stop.battles"),
                      }),
                    )}
                  </Typography>
                )}
                <Stack direction="row" sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap" }}>
                  <Fact
                    label={t("farm.billUsedUp")}
                    value={
                      <Box
                        component="span"
                        data-testid="farm-used-up-count"
                        sx={{ display: "flex", flexWrap: "wrap", columnGap: CONTROLS.gap.toolbar }}
                      >
                        {t("farm.usedUpCount", { champions: usedUpIds(take.list).length })}
                        {CHICKEN_RANKS.filter((g) => take.list?.chickens[g]).map((g) => (
                          <ItemTimes key={g} item={chickenItem(g)} count={take.list!.chickens[g]} />
                        ))}
                      </Box>
                    }
                  />
                  {take.brewsAll.length > 0 && (
                    <Fact
                      label={t("farm.billBrews")}
                      value={grouped(take.brewsAll.reduce((n, r) => n + r.brews, 0))}
                    />
                  )}
                  {feeds.length > 0 && (
                    <Fact
                      label={t("farm.useAs.xp")}
                      value={t("farm.billFed", {
                        count: feeds.reduce((n, r) => n + r.food.length, 0),
                        energy: grouped(Math.round(feeds.reduce((n, r) => n + r.energySaved, 0))),
                      })}
                    />
                  )}
                </Stack>
                {bill.done && farm.goals.length > 0 ? (
                  <Typography variant="hint">{t("farm.billDone")}</Typography>
                ) : (
                  take.brewsReach && (
                    <Typography variant="hint" data-testid="farm-brews-reach">
                      {t("farm.billBrewsReach")}
                    </Typography>
                  )
                )}
                {bill.shortages.some((s) => s.why === "heroGone") && (
                  <Typography variant="hint" color="warning">
                    {t("champion.gone")}
                  </Typography>
                )}
              </Stack>
            )}
            {noBattle ? null : byHeld && uncounted?.event && uncounted.milestone ? (
              <Typography variant="hint" data-testid="farm-uncounted">
                {t(
                  uncounted.reach.kind === "none"
                    ? "farm.billUncountedNone"
                    : uncounted.score?.afterFirst
                      ? "farm.billUncountedFirst"
                      : "farm.billUncounted",
                  {
                    event: uncounted.event.title,
                    points: grouped(uncounted.milestone.points),
                  },
                )}
              </Typography>
            ) : (
              byHeld && (
                <Typography variant="hint" data-testid="farm-bill-held">
                  {t(
                    takes!.refills > 0
                      ? "farm.billHeldGems"
                      : takes!.flasks.length + takes!.packs.length > 0
                        ? "farm.billHeldInbox"
                        : "farm.billHeld",
                  )}
                </Typography>
              )
            )}
            {!noBattle && unplanned && (outlook.energy != null || lacking.length > 0) && (
              <Totals battles={outlook.battles} energy={outlook.energy} about>
                {SCROLLS.map(({ kind, name, icon }) => {
                  // The scrolls still to win, all champions together.
                  const left = lacking.reduce((n, s) => n + (s.left[kind] ?? 0), 0);
                  return (
                    left > 0 && (
                      <IconCount
                        key={kind}
                        name={t("farm.billLacking", { scroll: t(name) })}
                        icon={
                          <GameIcon kind="item" id={icon} size={CONTROLS.itemIcon} fallback="◆" />
                        }
                        value={grouped(left)}
                      />
                    )
                  );
                })}
              </Totals>
            )}
            {/* Where that energy comes from: what you
                hold, the Inbox, and the gems the refills cost. */}
            {!noBattle && takes && energyOf(takes) > 0 && (
              <Stack spacing={CONTROLS.gap.wrap}>
                {!byHeld && <Typography variant="label">{t("farm.takesFrom")}</Typography>}
                <Sources use={takes} testId="farm-bill-sources" />
              </Stack>
            )}
            {!noBattle && <PaysFor battles={outlook.paysFor} testId="farm-bill-short" />}
            {scrollWins === Infinity && (
              <Typography variant="hint" color="warning">
                {t("farm.billNoScrolls")}
              </Typography>
            )}
            {!noBattle && each.length > 0 && (
              // What each potion and the silver take.
              <Box sx={{ ...ROWS, justifyItems: "start" }} data-testid="farm-each">
                {each.map((r) => (
                  <Box key={r.key} sx={{ display: "contents" }}>
                    {r.what}
                    <Stack>
                      <EnergyCount energy={r.at.energy} about />
                      {take.ahead && afterEnd(take.ahead, r.at.battles) && (
                        <Typography variant="hint">{t("farm.stopAfterEnd")}</Typography>
                      )}
                    </Stack>
                  </Box>
                ))}
              </Box>
            )}
            {!unread && outlook.wins > 0 && outlook.gives.length > 0 && (
              <Stack spacing={CONTROLS.gap.wrap} data-testid="farm-brings">
                <Typography variant="label">{t("farm.billBrings")}</Typography>
                <Gives gives={outlook.gives} />
                {outlook.sale > 0 && (
                  <>
                    <Typography variant="label">{t("farm.billSale")}</Typography>
                    <IconCount
                      name={t("farm.billSilver")}
                      icon={<ItemIcon item={SILVER_KEY ?? ""} size={CONTROLS.itemIcon} />}
                      value={t("farm.about", { count: average(outlook.sale) })}
                    />
                  </>
                )}
              </Stack>
            )}
            {/* The card ends at the window's bottom; the page gets no scrollbar for it. */}
            <FitScroll cap pinned>
              <Stack spacing={CONTROLS.gap.section} data-testid="farm-used-up">
                {bill && bill.byRank.length > 0 && (
                  // Where each rank's food comes from; what is missing in warning.
                  <Box
                    data-testid="farm-bill-ranks"
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "repeat(6, auto)",
                      justifyContent: "start",
                      columnGap: CONTROLS.gap.section,
                      rowGap: CONTROLS.gap.wrap,
                    }}
                  >
                    {(
                      [
                        "farm.rankCol",
                        "farm.neededCol",
                        "farm.heldCol",
                        "farm.chickensCol",
                        "farm.madeCol",
                        "farm.missingCol",
                      ] as const
                    ).map((k) => (
                      <Typography key={k} variant="label">
                        {k === "farm.chickensCol" ? (
                          // One picture for every rank: the rows name the rank.
                          <IconLabel label={t(k)}>
                            <Box
                              component="span"
                              role="img"
                              aria-label={t(k)}
                              sx={{ display: "inline-flex" }}
                            >
                              <GameIcon
                                kind="item"
                                id={ITEMS[chickenItem(CHICKEN_RANKS[0]!)]?.icon ?? ""}
                                size={CONTROLS.itemIcon}
                                fallback="◆"
                              />
                            </Box>
                          </IconLabel>
                        ) : (
                          t(k)
                        )}
                      </Typography>
                    ))}
                    {bill.byRank.map((r) =>
                      [
                        t("farm.rankCell", { grade: r.grade }),
                        grouped(r.needed),
                        grouped(r.held),
                        grouped(r.chickens),
                        grouped(r.made),
                        grouped(r.missing),
                      ].map((v, i) => (
                        <Typography
                          key={`${r.grade}:${i}`}
                          variant="body"
                          sx={TABULAR}
                          color={i === 5 && r.missing > 0 ? "warning" : undefined}
                        >
                          {v}
                        </Typography>
                      )),
                    )}
                  </Box>
                )}
                <UsedUpRows take={take} data={data} heroOf={heroOf} />
              </Stack>
            </FitScroll>
          </FarmCard>
        }
      />
      <Stack>
        {itemMenu && itemRows && (
          <RowMenu
            at={itemMenu.at}
            onClose={() => setItemMenu(null)}
            heading={itemRows.heading}
            arrange={itemRows.arrange}
            del={itemRows.del}
          />
        )}
        {picking && (
          <ChampSelectDialog
            data={
              picking === "goal"
                ? belowTop
                : picking === "scrolls"
                  ? { ...data, champions: scrollsOpen }
                  : data
            }
            clearIfEmpty={picking !== "members"}
            heroOf={heroOf}
            onSaveTags={props.saveTags}
            title={t(PICK_TITLE[picking])}
            {...(picking === "scrolls"
              ? {
                  applyLabel: (n: number) => t("farm.pickScrollsApply", { count: n }),
                  needsSelection: true,
                  onApply: (ids: number[]) => {
                    setPicking(null);
                    set({ scrollsFor: [...new Set([...farm.scrollsFor, ...ids])] });
                  },
                }
              : picking === "goal"
                ? {
                    // Several at once: each ticked champion becomes a goal one
                    // rank up, at its top level. One already a goal is skipped.
                    applyLabel: (n: number) => t("farm.pickGoalsApply", { count: n }),
                    needsSelection: true,
                    onApply: (ids: number[]) => {
                      setPicking(null);
                      const has = new Set(goalHeroIds(farm.goals));
                      const added = ids.flatMap((id): LevelingGoal[] => {
                        const c = champById.get(id);
                        if (!c || has.has(id)) return [];
                        const grade = Math.min(TOP_RANK, c.grade + 1);
                        return [
                          {
                            kind: "champion",
                            heroId: id,
                            grade,
                            level: maxLevelFor(grade),
                            ascension: null,
                          },
                        ];
                      });
                      props.onChange(withGoals(farm, [...farm.goals, ...added]));
                    },
                  }
                : {
                    applyLabel: t("farm.pickApply"),
                    initialSelection: members,
                    onApply: (ids: number[]) => {
                      setPicking(null);
                      set({ team: { members: ids.slice(0, places), fill } });
                    },
                  })}
            onClose={() => setPicking(null)}
          />
        )}
      </Stack>
    </Stack>
  );
}
