/**
 * What one farm takes, worked out once for the page's cards and the start
 * dialog: the plan, who it uses up, the brews before the first battle, the
 * event milestones and the energy.
 */
import {
  api,
  type EnergyItem,
  type GameEvent,
  type HeroRow,
  type HeroScrolls,
  type LevelingNow,
} from "../api";
import type { AccountData } from "../optimizer/model";
import { energyNeeded, energyOf, energyUse, mayRefill, type EnergyUse } from "./energy";
import { resourceNow } from "./gear";
import {
  brewsOnly,
  hasStop,
  type Farm,
  type FarmRun,
  type FoodSettings,
  type HeroId,
  type RefBattles,
  type StopRule,
  noChickens,
} from "./model";
import { afterFeeding, type Bill, type BrewRow } from "./plan";
import { playRun, playedEnergy, type Ahead, type PlayedBattle } from "./forecast";
import {
  battlePoints,
  farmScore,
  farmStops,
  predictStop,
  predictTarget,
  type FarmPointsInput,
  type StopPrediction,
} from "./points";
import { GEM_KEY, GEMS_PER_REFILL, gearSaleAt, givesAt, potionsAt, silverAt } from "./potions";
import { placeStageId } from "../fightPlace";
import {
  asPlayed,
  farmBrews,
  farmFeeds,
  farmPointsInput,
  farmRoster,
  farmMembers,
  idleWhy,
  levelPlaces,
  masterySeekers,
  normalEnergy,
  planFarm,
  playsOn,
  raidFactor,
  usedUpList,
  type UsedUpList,
} from "./roster";
import { energyNow, toEvents } from "./run";
import { levelPoints } from "./pointsCap";
import { stageGives, stagesGive, stepDownStages } from "./stepDown";
import { scrollNeeds, scrollsDone, winsOf, type ScrollNeed } from "./scrolls";
import { FAIL_RULES, ZERO_COUNTERS } from "./stop";

export interface FarmTake {
  /** Null while the farm cannot be counted. */
  bill: Bill | null;
  list: UsedUpList | null;
  stops: StopPrediction[];
  brews: BrewRow[];
  /** What the run brews over the whole plan, every rank of it (`brewAdviceAll`):
   *  the battles of `bill` are what is left after them. */
  brewsAll: BrewRow[];
  /** The brews and XP food alone reach every goal: no battle levels them. */
  brewsReach: boolean;
  /** The energy it needs; null when nothing counts it. */
  needs: number | null;
  /** A masteries farm: who still lacks scrolls; null while not counted. */
  scrolls: ScrollNeed[] | null;
  /** The limit that ends the run before the plan is done; `bill` and `list`
   *  are then what the run gets through. Null: the whole plan fits. */
  cap: { by: "energy" | "battles"; battles: number } | null;
  /** The farm plays no battle: the run only uses `brews` (`brewsOnly`). */
  brewsOnly: boolean;
  /** The battles the run plays to its end, each at the stage it plays
   *  (`playRun`); null while they are not counted battle by battle. */
  played: PlayedBattle[] | null;
  /** The whole forecast the stop lines read, past the run's end too; null
   *  while it is not played. */
  ahead: Ahead | null;
}

export interface TakeInput {
  farm: Farm;
  run: FarmRun;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  food: FoodSettings;
  /** The game's tables and stock now; null while they are not read. */
  leveling: LevelingNow | null;
  /** The mastery scrolls read (`useScrolls`). */
  scrolls: HeroScrolls[] | null;
  /** The events running now. */
  events: GameEvent[];
  /** The reference battles of the kept runs (`pastRefs`). */
  refs: readonly RefBattles[];
}

/** The energy a farm the forecast does not play needs (a masteries farm, or
 *  the game's tables not read); null when nothing counts it. */
function farmNeeds(
  farm: Farm,
  rules: readonly StopRule[],
  input: FarmPointsInput,
  bill: Bill | null,
  leveling: LevelingNow | null,
  events: GameEvent[],
  limit: number | null,
  scrollWins: number | null,
): number | null {
  const times = raidFactor(farm);
  const energyPer = normalEnergy(farm, leveling);
  if (energyPer <= 0) return null;
  return energyNeeded({
    rules,
    counters: { ...ZERO_COUNTERS, goalsTotal: farm.goals.length },
    events: toEvents(events),
    one: {
      points: battlePoints(events, input, times),
      silver: silverAt(farm.place, leveling),
      potions: Object.fromEntries(potionsAt(farm.place).map((p) => [p.id, p.perWin])),
    },
    bill,
    scrollWins,
    energyPer,
    times,
    limitLeft: limit,
  });
}

/** Everyone the run may use up, each once: the rank-ups' food and the XP food. */
export const usedUpIds = (list: UsedUpList | null): HeroId[] =>
  list ? [...new Set([...list.usedUp, ...list.feeds.flatMap((r) => r.food)])] : [];

/** How many chickens the plan uses up, every rank together. */
export const chickensUsed = (list: UsedUpList | null): number =>
  list ? Object.values(list.chickens).reduce((a, b) => a + b, 0) : 0;

export function farmTake(x: TakeInput, now: number): FarmTake {
  const { run, data, food, leveling, events } = x;
  const farm = asPlayed(x.farm, data, leveling);
  const roster = farmRoster(data, x.heroOf);
  // Shown only: the run stops on the game's own tally.
  const input = farmPointsInput(farm, roster, data, food, leveling, run.gear, x.refs);
  const rules = farmStops(farm, run.eventGoals, events, input, now);
  /** Each event stop's line, as the forecast plays the run. */
  const stopsBy = (ahead: Ahead | null) =>
    rules.flatMap((s) =>
      s.kind === "eventPoints"
        ? [predictStop(events, s.eventId, s.milestone, input, ahead)]
        : s.kind === "eventTarget"
          ? [predictTarget(events, s.eventId, s.points, input, ahead)]
          : [],
    );
  const full = planFarm(farm, roster, data, food, leveling);
  // The run feeds first: brews go to what is still needed then.
  const onlyBrews = brewsOnly(farm);
  const fedNow = onlyBrews ? [] : (farmFeeds(farm, full, data, leveling, food) ?? []);
  const fed = full && afterFeeding(full, fedNow);
  // What the run brews first; a rank-up later may open more.
  const use = run.brews.use;
  const firstBrews =
    use === "off"
      ? []
      : (farmBrews(farm, fed, data, leveling, food, use, levelPoints(events, roster)) ?? []).filter(
          (r) => r.brews > 0,
        );
  if (onlyBrews) {
    const none = full && {
      ...full,
      levelJobs: [],
      rankJobs: [],
      usedUp: [],
      chickens: noChickens(),
      shortages: [],
      byRank: [],
      xpFood: [],
      totals: { battles: 0, energy: 0, silver: 0 },
    };
    return {
      bill: none,
      list: none && usedUpList(farm.id, none),
      stops: stopsBy(null),
      brews: firstBrews,
      brewsAll: firstBrews,
      brewsReach: false,
      needs: 0,
      scrolls: null,
      cap: null,
      brewsOnly: true,
      played: null,
      ahead: null,
    };
  }
  const places = levelPlaces(farm, data, leveling);
  // The whole plan: the run brews again after each rank-up, so the brews of
  // every rank come off its battles.
  const everyBrew = () =>
    use === "off"
      ? []
      : (
          farmBrews(
            farm,
            fed,
            data,
            leveling,
            food,
            use,
            levelPoints(events, roster),
            undefined,
            true,
          ) ?? []
        ).filter((r) => r.brews > 0);
  // One row at a time: a champion may have two brew rows.
  const brewed = (rows: readonly BrewRow[]) =>
    fed && rows.reduce((b, r) => afterFeeding(b, [r]), fed);
  const scrolls = scrollNeeds(farm, data, leveling, x.scrolls);
  const needsBy = (b: Bill | null, stop: readonly StopRule[]) =>
    farmNeeds(farm, stop, input, b, leveling, events, run.energy, winsOf(scrolls));
  // The run played ahead battle by battle (`playRun`), at the farm's stage
  // and, with the Run card's step down, the cheaper ones below it.
  const here =
    leveling && farm.team.fill !== "masteries"
      ? stageGives(farm, farm.place, leveling, events, input)
      : null;
  const lower = here
    ? stagesGive(farm, stepDownStages(farm, run.stepDown), leveling!, events, input)
    : [];
  const times = raidFactor(farm);
  const play = (b: Bill | null) =>
    here && here.energy > 0
      ? playRun({
          bill: places ? b && { ...b, levelJobs: b.levelJobs.filter((j) => j.xp >= 1) } : null,
          roster,
          places,
          farmers: farmMembers(farm, data, leveling),
          playsOn: playsOn(farm),
          raid: times,
          here,
          lower,
          rules,
          events: toEvents(events),
          goalsTotal: farm.goals.length,
          planPoints: (b) =>
            Object.fromEntries(
              events.map((e) => [e.id, farmScore(e.rules, { ...input, bill: b }).plan]),
            ),
          limit: run.energy,
        })
      : null;
  // A run that ends before the plan is done gets only its first brews: a
  // rank-up later may open more, past where it ends.
  const limited = run.energy != null || hasStop(rules, "battles");
  const first = limited ? play(brewed(firstBrews)) : null;
  const capped = first?.capped ?? null;
  const allBrews = capped ? [] : everyBrew();
  const whole = capped ? null : brewed(allBrews);
  const played = capped ? first : play(whole);
  const left = whole?.levelJobs.filter((j) => j.xp >= 1) ?? null;
  const brewsReach =
    !!left &&
    !!full &&
    farm.goals.length > 0 &&
    !full.shortages.length &&
    !left.some((j) => j.forGoal);
  const planned = played && played.battles.slice(0, played.plan);
  const bill =
    capped ??
    (full && planned && places
      ? {
          ...full,
          totals: { ...full.totals, battles: planned.length, energy: playedEnergy(planned) },
        }
      : full);
  const cap = capped && first && { by: first.cap!, battles: capped.totals.battles };
  // The feeds and brews come before the first battle: none without one.
  const playedAny = !cap || cap.battles > 0;
  const brews = playedAny ? firstBrews : [];
  const feeds = cap
    ? playedAny
      ? fedNow
      : []
    : (farmFeeds(farm, bill, data, leveling, food, true) ?? []);
  const runBattles = played?.run == null ? null : played.battles.slice(0, played.run);
  const ahead = played && here && { battles: played.battles, run: played.run, here };
  const needs = played
    ? runBattles && playedEnergy(runBattles)
    : needsBy(
        // Nobody levels in battle: no plan counts its battles.
        places ? bill : null,
        // Nobody left to field ends the run "short" unless the farm's own
        // play on (`playsOn`): the plan's end is a stop of its own.
        places && bill && !(farmMembers(farm, data, leveling).length && playsOn(farm))
          ? [...rules, { kind: "allMaxLevel" }]
          : rules,
      );
  return {
    bill,
    list: bill && usedUpList(farm.id, bill, feeds),
    stops: stopsBy(ahead),
    brews,
    brewsAll: capped ? brews : allBrews,
    played: runBattles,
    ahead,
    brewsReach,
    needs,
    scrolls,
    cap,
    brewsOnly: false,
  };
}

/** What the account holds to pay a run with. */
export interface Stock {
  /** Null while not read, as `gems`. */
  energy: number | null;
  gems: number | null;
  /** The Inbox's energy, read at `atMs`. */
  items: readonly EnergyItem[];
  atMs: number;
}

/** Reads the stock, as far as the settings let the run take of it. */
export async function readStock(refill: FarmRun["refill"]): Promise<Stock> {
  const [energy, items, gems] = await Promise.all([
    energyNow(),
    mayRefill(refill) ? api.energyStock().catch(() => []) : [],
    refill.gems !== 0 ? resourceNow(GEM_KEY) : null,
  ]);
  return { energy, items, gems, atMs: Date.now() };
}

/** What starting the farm comes to: its battles, the energy they take, where
 *  that comes from and what they bring. */
export interface FarmOutlook {
  /** A normal battle's energy; 0 while not read. */
  perWin: number;
  /** "Energy for the run" does not pay for one battle. */
  noBattle: boolean;
  /** It would end before its first battle (`idleWhy`). */
  idle: ReturnType<typeof idleWhy>;
  /** Nobody is leveled, so no plan counts the battles. */
  unplanned: boolean;
  /** Nothing counts the battles: `energy` is then all the run may take. */
  byHeld: boolean;
  /** Null: not known. */
  energy: number | null;
  /** The same in normal wins, and in battles as the farm plays them. */
  wins: number;
  battles: number | null;
  /** Where the energy comes from; null while that is not known. */
  use: EnergyUse | null;
  /** The battles what it may take pays for, where that ends the run before
   *  anything else does; null when it pays for all of them. */
  paysFor: number | null;
  /** The event stop nothing counts, while `byHeld`. */
  uncounted: StopPrediction | undefined;
  /** What the wins bring, and what their gear sells for; by the game's id. */
  gives: { id: string; count: number }[];
  sale: number;
  /** No limit and no stop rule ends it while it may take more energy. */
  unbounded: boolean;
  /** Something counts it, but nothing caps what it takes if the count is
   *  wrong (drops and losses are luck). */
  uncapped: boolean;
}

/** The Farm's card and its start dialog both show this, so they cannot
 *  differ. */
export function farmOutlook(x: TakeInput, take: FarmTake, stock: Stock): FarmOutlook {
  const { farm, run, data, leveling } = x;
  const { refill } = run;
  const { bill } = take;
  const times = raidFactor(farm);
  const perWin = normalEnergy(farm, leveling);
  const members = farmMembers(farm, data, leveling);
  const scrolled = scrollsDone(x.scrolls);
  const seekers = masterySeekers(farm, data, leveling, scrolled);
  const idle = idleWhy(farm, data, leveling, scrolled);
  const fields = members.length + seekers.length > 0;
  // Who plays without a plan to level anyone: what counts it is a stop rule,
  // else the energy it may take.
  const unplanned =
    levelPlaces(farm, data, leveling) === 0 ||
    (!bill?.totals.battles && members.length > 0 && playsOn(farm));
  const scrollWins = winsOf(take.scrolls ?? []);
  const needs =
    perWin <= 0
      ? null
      : idle
        ? 0
        : (take.needs ??
          (scrollWins && Number.isFinite(scrollWins)
            ? scrollWins * perWin
            : unplanned
              ? null
              : (bill?.totals.energy ?? null)));
  const takesFor = (need: number | null) =>
    energyUse({
      need,
      energyPer: perWin,
      times,
      held: stock.energy ?? 0,
      items: stock.items,
      use: refill,
      gemsHeld: stock.gems,
      now: stock.atMs,
    });
  const readable = perWin > 0 && stock.energy != null;
  const all = readable && needs == null && unplanned && fields ? takesFor(null) : null;
  const pool = all ? energyOf(all) : 0;
  const byHeld = all != null && pool >= perWin;
  const use = byHeld ? all : readable && needs != null ? takesFor(needs) : null;
  const energy = byHeld
    ? Number.isFinite(pool)
      ? Math.floor(pool / perWin) * perWin
      : null
    : needs;
  // The run played ahead: each battle at the stage it plays.
  const played = !byHeld && energy != null && energy === take.needs ? take.played : null;
  const wins = played
    ? played.reduce((n, b) => n + b.times, 0)
    : energy && perWin > 0
      ? energy / perWin
      : 0;
  const paidWins = use && use.short > 0 ? Math.max(0, wins - use.short / perWin) : null;
  /** The battles the energy the run gets pays for, one after the other. */
  const paidBattles = (list: readonly PlayedBattle[], paid: number) => {
    let spent = 0;
    const i = list.findIndex((b) => (spent += b.stage.energy * b.times) > paid);
    return i < 0 ? list.length : i;
  };
  /** The wins, each at the stage it plays. */
  const winsAt = played?.map((b) => ({ place: b.stage.place, times: b.times })) ?? [
    { place: farm.place, times: wins },
  ];
  /** What the wins bring, by the game's id. */
  const gives = new Map<string, number>();
  for (const b of winsAt)
    for (const g of givesAt(b.place, leveling))
      gives.set(g.id, (gives.get(g.id) ?? 0) + g.perWin * b.times);
  // A rule that ends the run whatever it wins or levels.
  const ends = farm.stop.some(
    (r) => !(r.kind in FAIL_RULES) && r.kind !== "allMaxLevel" && r.kind !== "eventPoints",
  );
  // An event the farm never reaches does not end it, but the battles in it
  // that bring no point do, where that rule is set.
  const eventEnds = take.stops.some(
    (p) =>
      (p.reach.kind !== "none" && p.reach.kind !== "short") || hasStop(farm.stop, "noPointsInRow"),
  );
  // A plan ends it once nobody is left to level, met or short of food, unless
  // the farm's own champions play on.
  const planEnds = !unplanned && bill != null && !(members.length > 0 && playsOn(farm));
  const opens = refill.flasks == null || refill.packs || refill.gems == null;
  const unbounded =
    !idle && run.energy == null && take.needs == null && !ends && !eventEnds && !planEnds && opens;
  return {
    perWin,
    noBattle: run.energy != null && perWin > 0 && run.energy < perWin,
    idle,
    unplanned,
    byHeld,
    energy,
    wins,
    // The whole plan's battles are the plan's own count: it rounds per champion.
    battles: played
      ? played.length
      : energy == null
        ? null
        : !unplanned && energy === bill?.totals.energy
          ? bill.totals.battles
          : Math.ceil(wins / times),
    use,
    paysFor:
      use == null || use.short <= 0
        ? null
        : played
          ? paidBattles(played, energy! - use.short)
          : Math.ceil(paidWins! / times),
    uncounted: byHeld
      ? take.stops.find(
          (p) => p.event && p.milestone && (p.reach.kind === "unknown" || p.reach.kind === "none"),
        )
      : undefined,
    gives: [...gives].map(([id, count]) => ({ id, count })),
    sale: winsAt.reduce((n, b) => n + gearSaleAt(b.place, leveling) * b.times, 0),
    unbounded,
    uncapped:
      !idle &&
      run.energy == null &&
      needs != null &&
      !unbounded &&
      opens &&
      !hasStop(farm.stop, "battles"),
  };
}

/** What `farm.plan` answers of a farm's take: the card's bill, feeds and
 *  brews, its stop lines and its outlook, so the tool says what the card
 *  says. */
export function forecastView(take: FarmTake, o: FarmOutlook) {
  return {
    bill: take.bill,
    feeds: take.list?.feeds ?? [],
    brews: take.brews,
    points: take.stops.map((p) => ({
      eventId: p.eventId,
      milestone: p.milestone?.n ?? null,
      milestonePoints: p.milestone?.points ?? null,
      pointsNow: p.event?.points ?? null,
      perBattle: p.score?.perBattle ?? null,
      planPoints: p.score?.plan ?? null,
      afterFirstBattle: p.score?.afterFirst ?? false,
      reach: p.reach,
    })),
    outlook: {
      battles: o.battles,
      energy: o.energy,
      counted: !o.byHeld,
      from: o.use && {
        held: o.use.held,
        flasks: o.use.flasks.length,
        packs: o.use.packs.length,
        gems: o.use.refills * GEMS_PER_REFILL,
        energy: energyOf(o.use),
      },
      paysFor: o.paysFor,
      noLimit: o.uncapped || o.unbounded,
      endless: o.unbounded,
      gives: o.gives,
      sale: o.sale,
      stages:
        take.played &&
        [
          ...take.played.reduce((m, b) => {
            const id = placeStageId(b.stage.place) ?? 0;
            return m.set(id, (m.get(id) ?? 0) + 1);
          }, new Map<number, number>()),
        ].map(([stageId, battles]) => ({ stageId, battles })),
    },
  };
}
