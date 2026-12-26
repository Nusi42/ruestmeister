/**
 * What a farm scores in one event or tournament (`docs/farm-spec.md`, "Reads, points and places"):
 * the points one battle at its place scores, the points its plan's
 * level-ups and rank-ups score, and the battles to a milestone as the
 * forecast plays them (`forecast.ts`). Pure; every
 * game name comes from SSOT `leveling.events`, read per event (each ships
 * its own table, `docs/reference/data/leveling.md` §1).
 *
 * A rule the app does not understand — a condition kind or field it cannot
 * judge — makes the answer UNKNOWN (null), never a guess. A rule that pays by
 * drops or gear upgrades is ESTIMATED from the stage's drop table (the pieces
 * one win drops, their ranks and rarities); one that pays by turns from past
 * battles of the very same team, gear and stage (`refBattles.ts`), else
 * unknown until the run's first battle. The run never adds these points: it
 * stops on the game's own tally, read live. This predicts what the page
 * shows; how much XP a run may spend before a target is `pointsCap.ts`, on
 * the same rules.
 */
import type { GameEvent } from "../api";
import { placeStageId } from "../fightPlace";
import gameSurface from "../gameSurface";
import { REGION_BY_KEY, stagePlaceOf } from "../optimizer/model";
import type { Farm, FarmRun, HeroId, StopRule } from "./model";
import { eventReach, type Ahead } from "./forecast";
import type { Bill } from "./plan";
import type { GearDrops } from "./potions";

const E = gameSurface.leveling.events;
/** The game's number of a rank and a rarity, by the name a rule spells. */
const numberOf = (names: Record<string, string>) =>
  new Map(Object.entries(names).map(([n, name]) => [name, n]));
const RANK_NO = numberOf(gameSurface.artifacts.ranks);
const RARITY_NO = numberOf(gameSurface.artifacts.rarities);
const GRADE = gameSurface.leveling.gradePrefix;
const LADDER = E.ladderDifficulty as Record<string, string | undefined>;
const DUNGEON_AREAS: readonly string[] = gameSurface.areas.dungeonAreas;

export type PointRule = GameEvent["rules"][number];

/** A running event: the only kind a farm scores in. */
export const isRunning = (ev: Pick<GameEvent, "state">): boolean => ev.state === E.runningState;

/** Running, and not past its end at `nowMs`. */
export const eventOpen = (ev: GameEvent, nowMs: number): boolean =>
  isRunning(ev) && (ev.endsAt == null || ev.endsAt > nowMs);
type CondValue = PointRule["conditions"][string][string];

/** Where a farm battles, in the game's own names: region, the difficulty as
 *  the event rules spell it, the 1-based stage, and whether its area is a
 *  dungeon. */
export interface PlaceWhere {
  region: string;
  difficulty: string;
  number: number;
  dungeon: boolean;
}

/** A farm's place as the rules name it; null when it has no stage the corpus knows. */
export function placeWhere(place: Farm["place"]): PlaceWhere | null {
  const id = placeStageId(place);
  const at = id == null ? null : stagePlaceOf(id);
  if (!at) return null;
  return {
    region: at.regionKey,
    difficulty: LADDER[at.difficulty] ?? at.difficulty,
    number: at.stage,
    dungeon: DUNGEON_AREAS.includes(REGION_BY_KEY.get(at.regionKey)?.area ?? ""),
  };
}

/** What a rule's hero condition needs to know about a champion. */
export interface HeroFacts {
  rarity: string;
  affinity: string;
}

export interface FarmPointsInput {
  where: PlaceWhere | null;
  /** What a Super Raid multiplies one battle's points by (1 = none):
   *  the game doubles points and rewards everywhere. */
  times: number;
  /** The level the run upgrades the gear that drops to (`FarmRun.gear`);
   *  null: it upgrades none. */
  upgradeTo: number | null;
  /** The gear one normal win at the place drops; null: not known. */
  drops: GearDrops | null;
  /** The points one normal win brought under a turn rule in past battles of
   *  the very same team, gear and stage (`refBattles.ts`); null: none. */
  turnPoints: (rule: PointRule) => number | null;
  /** The farm's plan, or the part of it one count asks about; null while
   *  it cannot be planned (or levels nobody). */
  bill: Pick<Bill, "levelJobs" | "rankJobs"> | null;
  heroOf: (id: HeroId) => HeroFacts | undefined;
}

export interface FarmScore {
  /** The farm scores here at all: at its place, or through its plan. */
  scores: boolean;
  /** Points one battle at the place scores; null = unknown (turns without
   *  past battles, a rule not understood). Drops and upgrades are an
   *  average, by the stage's drop table. */
  perBattle: number | null;
  /** Points the plan's level-ups and rank-ups score; null = unknown, or no plan. */
  plan: number | null;
  /** A turn rule pays here and no past battle matches: the run counts it
   *  from its first battle. */
  afterFirst: boolean;
}

/** true / false, or null when the condition cannot be judged. */
type Match = boolean | null;

const and = (a: Match, b: Match): Match =>
  a === false || b === false ? false : a === null || b === null ? null : true;

/** Every set field of one condition object judged by `field`; a field it
 *  does not know makes the whole condition unknown. */
function judge(
  cond: Record<string, CondValue>,
  field: (name: string, v: CondValue) => Match | undefined,
): Match {
  let m: Match = true;
  for (const [name, v] of Object.entries(cond)) m = and(m, field(name, v) ?? null);
  return m;
}

/** A rule whose only condition is `kind` (or none): that condition's verdict.
 *  Another condition kind beside it is one the app does not judge. */
function onlyCondition(
  rule: PointRule,
  kind: string,
  test: (c: Record<string, CondValue>) => Match,
): Match {
  let m: Match = true;
  for (const [name, cond] of Object.entries(rule.conditions))
    m = and(m, name === kind ? test(cond) : null);
  return m;
}

/** Whether the rule pays for this champion at `grade`. */
export function heroMatch(rule: PointRule, grade: number, hero: HeroFacts | undefined): Match {
  return onlyCondition(rule, E.heroRuleField, (c) =>
    judge(c, (name, v) => {
      if (name === E.heroGradeField) return v === `${GRADE}${grade}`;
      if (name === E.heroRarityField) return hero ? v === hero.rarity : null;
      if (name === E.heroElementsField)
        return hero && Array.isArray(v) ? v.includes(hero.affinity) : null;
      return undefined;
    }),
  );
}

function dungeonMatch(rule: PointRule, where: PlaceWhere): Match {
  return onlyCondition(rule, E.dungeonRuleField, (c) =>
    judge(c, (name, v) => {
      if (name === E.dungeonRegionField) return v === where.region;
      if (name === E.dungeonDifficultyField) return v === where.difficulty;
      if (name === E.dungeonNumberField) return v === where.number;
      if (name === E.dungeonMinField) return typeof v === "number" && where.number >= v;
      if (name === E.dungeonMaxField) return typeof v === "number" && where.number <= v;
      return undefined;
    }),
  );
}

/** Whether a rule that pays by drops or turns pays here: its dungeon or story
 *  condition holds (absent = any dungeon); other conditions (the dropped
 *  piece, the turns) decide how much. */
function placeMatch(rule: PointRule, where: PlaceWhere, story: boolean): Match {
  const d = rule.conditions[story ? E.storyRuleField : E.dungeonRuleField];
  if (!d) return story ? false : where.dungeon;
  if (story)
    return (
      (d[E.storyRegionField] ?? where.region) === where.region &&
      (d[E.storyDifficultyField] ?? where.difficulty) === where.difficulty
    );
  return dungeonMatch({ ...rule, conditions: { [E.dungeonRuleField]: d } }, where);
}

/** The turn rule that pays at `where`, if one does (their stage ranges do
 *  not overlap). */
export const turnRuleAt = (rules: readonly PointRule[], where: PlaceWhere): PointRule | null =>
  rules.find((r) => r.action === E.dungeonTurnAction && placeMatch(r, where, false) === true) ??
  null;

/** The pieces of one normal win an Artifact condition holds for: all of
 *  them, times the share of its rank and of its rarity (taken to be drawn
 *  apart, as the sell price is: SSOT `stageDrops`). Null: a field it does
 *  not judge. */
function piecesFor(cond: Record<string, CondValue>, drops: GearDrops): number | null {
  let n = drops.pieces;
  for (const [name, v] of Object.entries(cond)) {
    const no = (by: Map<string, string>) => by.get(String(v)) ?? "";
    if (name === E.gearRankField) n *= drops.rank[no(RANK_NO)] ?? 0;
    else if (name === E.gearRarityField) n *= drops.rarity[no(RARITY_NO)] ?? 0;
    else return null;
  }
  return n;
}

/** Only these condition kinds are set, and `need` is. */
const onlyKinds = (rule: PointRule, need: string, also: string[] = []): boolean =>
  need in rule.conditions &&
  Object.keys(rule.conditions).every((k) => k === need || also.includes(k));

/** The points one normal win's drops score under a drop rule, on average;
 *  null when the rule pays for something else (an orb) or is not understood. */
function dropPoints(rule: PointRule, drops: GearDrops | null): number | null {
  if (!drops || !onlyKinds(rule, E.gearRuleField, [E.dungeonRuleField])) return null;
  const n = piecesFor(rule.conditions[E.gearRuleField]!, drops);
  return n == null ? null : n * rule.points;
}

/** The points upgrading one normal win's drops to `to` scores under an
 *  upgrade rule, on average: a rule naming a level pays once for each piece
 *  that reaches it, one naming none pays for every level. Every piece is
 *  counted as upgraded: what the sellfile stops on the way is not known. */
function upgradePoints(rule: PointRule, drops: GearDrops | null, to: number): number | null {
  if (!drops || !onlyKinds(rule, E.gearRuleField)) return null;
  const { [E.gearLevelField]: level, ...rest } = rule.conditions[E.gearRuleField]!;
  if (level != null && typeof level !== "number") return null;
  const levels = level == null ? to : level > 0 && level <= to ? 1 : 0;
  const n = piecesFor(rest, drops);
  return n == null ? null : n * levels * rule.points;
}

/** The points a farm scores in one event: per battle at its place, and
 *  through its plan. */
export function farmScore(rules: PointRule[], input: FarmPointsInput): FarmScore {
  const { where, bill } = input;
  let perBattle: number | null = 0;
  let plan: number | null = bill ? 0 : null;
  let scores = false;
  let afterFirst = false;
  const add = (m: Match, points: number, times: number, to: "battle" | "plan") => {
    if (m === false || points === 0 || times === 0) return;
    scores = true;
    if (to === "battle") perBattle = m === null || perBattle === null ? null : perBattle + points;
    else plan = m === null || plan === null ? null : plan + points * times;
  };
  for (const rule of rules) {
    switch (rule.action) {
      case E.levelUpAction:
        for (const j of bill?.levelJobs ?? [])
          add(
            heroMatch(rule, j.grade, input.heroOf(j.heroId)),
            rule.points,
            j.toLevel - j.fromLevel,
            "plan",
          );
        break;
      case E.rankUpAction:
        for (const j of bill?.rankJobs ?? [])
          add(heroMatch(rule, j.toGrade, input.heroOf(j.heroId)), rule.points, 1, "plan");
        break;
      case E.dungeonBattleAction:
        if (where) add(dungeonMatch(rule, where), rule.points * input.times, 1, "battle");
        break;
      case E.gearUpgradeAction: {
        // The run upgrades what drops: what a battle brings is luck, so an
        // average by the drop table.
        if (input.upgradeTo == null) break;
        const v = upgradePoints(rule, input.drops, input.upgradeTo);
        add(v == null ? null : true, (v ?? rule.points) * input.times, 1, "battle");
        break;
      }
      case E.gearCollectAction: {
        // Every piece a battle brings pays, wherever it drops: an average by
        // the drop table, as a dungeon's drop rule.
        const v = dropPoints(rule, input.drops);
        add(v == null ? null : true, (v ?? rule.points) * input.times, 1, "battle");
        break;
      }
      case E.dungeonRewardAction: {
        const m = where ? placeMatch(rule, where, false) : false;
        if (m === false) break;
        const v = dropPoints(rule, input.drops);
        add(v == null ? null : m, (v ?? rule.points) * input.times, 1, "battle");
        break;
      }
      case E.dungeonTurnAction: {
        const m = where ? placeMatch(rule, where, false) : false;
        if (m === false) break;
        // Its points read 0: the turns pay. Past battles of the same team,
        // gear and stage tell how much; without them the first battle does.
        const v = input.turnPoints(rule);
        if (v == null) afterFirst = true;
        add(v == null ? null : m, (v ?? 1) * input.times, 1, "battle");
        break;
      }
      case E.storyBattleAction:
        // A rule never seen running: the place scores, how much one battle
        // brings is not known.
        if (where && placeMatch(rule, where, true) !== false) add(null, 1, 1, "battle");
        break;
    }
  }
  return { scores, perBattle, plan, afterFirst };
}

/** The event points one normal battle at the farm's place brings, by event
 *  id, where known (an unknown one is left out): what the run counts by
 *  before its first battle. */
export const battlePoints = (
  events: readonly GameEvent[],
  input: FarmPointsInput,
  times: number,
): Record<number, number> =>
  Object.fromEntries(
    events.flatMap((e) => {
      const per = farmScore(e.rules, input).perBattle;
      return per == null ? [] : [[e.id, per / times]];
    }),
  );

/** How a farm reaches a milestone, as the forecast plays the run
 *  (`eventReach`): after its battle N, with the energy of the battles to it
 *  (`afterEnd`: the run ends before, on another rule or its limit); never
 *  (it scores nothing there); short (its points stop at `points`, gained
 *  through its plan, with nothing more per battle); or unknown. */
export type Reach =
  | { kind: "battles"; battles: number; energy: number; afterEnd: boolean }
  | { kind: "none" }
  | { kind: "short"; points: number }
  | { kind: "unknown" };

/** One eventPoints stop rule's prediction: the event and milestone it names
 *  (null when the event is not running or has no such milestone), the farm's
 *  score there and how it reaches the milestone. */
export interface StopPrediction {
  eventId: number;
  event: GameEvent | null;
  /** `n` null: a target of the user's, not a milestone. */
  milestone: { n: number | null; points: number } | null;
  score: FarmScore | null;
  reach: Reach;
}

export function predictStop(
  events: GameEvent[],
  eventId: number,
  n: number,
  input: FarmPointsInput,
  ahead: Ahead | null,
): StopPrediction {
  const event = events.find((e) => e.id === eventId) ?? null;
  const m = event?.milestones[n - 1];
  if (!event || !m)
    return { eventId, event, milestone: null, score: null, reach: { kind: "unknown" } };
  return {
    ...predictTarget(events, eventId, m.points, input, ahead),
    milestone: { n, points: m.points },
  };
}

/** The same for a number of points the user picked (`eventTarget`): no
 *  milestone number, the target's points. `ahead`: the forecast's battles;
 *  null while it is not played, so the battles are not known. */
export function predictTarget(
  events: GameEvent[],
  eventId: number,
  points: number,
  input: FarmPointsInput,
  ahead: Ahead | null,
): StopPrediction {
  const event = events.find((e) => e.id === eventId) ?? null;
  if (!event) return { eventId, event, milestone: null, score: null, reach: { kind: "unknown" } };
  const score = farmScore(event.rules, input);
  return {
    eventId,
    event,
    milestone: { n: null, points },
    score,
    reach: score.scores ? eventReach(ahead, event, points) : { kind: "none" },
  };
}

/** The picks left once the events' points are read: a pick whose event has
 *  reached its points is dropped (it would end the next run at once). Picks of
 *  other events, and of events not in the read, stay. The same list when
 *  nothing is reached, so a caller compares lengths. */
export function dropReached(
  goals: FarmRun["eventGoals"],
  events: readonly Pick<GameEvent, "id" | "points">[],
): FarmRun["eventGoals"] {
  const left = goals.filter((g) => {
    const ev = events.find((e) => e.id === g.eventId);
    return !(ev && ev.points >= g.points);
  });
  return left.length === goals.length ? goals : left;
}

/** The stop rules a run plays `farm` by: its own, then the milestone picked
 *  on the Events / Tournaments card for each event running now that the farm scores
 *  in and its own rules do not name. An event that is over adds nothing, so
 *  a pick left from last week never stops a farm. */
export function farmStops(
  farm: Farm,
  goals: FarmRun["eventGoals"],
  events: GameEvent[],
  input: FarmPointsInput,
  nowMs: number,
): StopRule[] {
  const own = new Set(stopEventIds(farm.stop));
  const picked = goals.flatMap((g): StopRule[] => {
    const ev = events.find((e) => e.id === g.eventId);
    return ev && eventOpen(ev, nowMs) && !own.has(g.eventId) && farmScore(ev.rules, input).scores
      ? [{ kind: "eventTarget", eventId: g.eventId, points: g.points }]
      : [];
  });
  // A farm that levels nobody (no goal, the empty slots left empty): "nobody
  // left to level" would end it before its first battle.
  const stop = farm.stop.filter(
    (s) => s.kind !== "allMaxLevel" || farm.team.fill !== "none" || farm.goals.length > 0,
  );
  return [...stop, ...picked];
}

/** The event ids a farm's stop rules name. */
export const stopEventIds = (stop: readonly StopRule[]): number[] =>
  stop.flatMap((s) => (s.kind === "eventPoints" || s.kind === "eventTarget" ? [s.eventId] : []));

/** The champions the hero conditions judge, from the planner's roster. */
export function heroFactsOf(
  roster: { id: HeroId; rarity: string; affinity: string }[],
): (id: HeroId) => HeroFacts | undefined {
  const by = new Map(roster.map((c) => [c.id, { rarity: c.rarity, affinity: c.affinity }]));
  return (id) => by.get(id);
}

/** The event a farm waits for: the first to start of those its stop rules or
 *  the run's picks name that the game lists as not started yet. A farm that
 *  stops in an event which has not begun has nothing to play for until then;
 *  null when none waits. */
export function waitingEvent(
  farm: Pick<Farm, "stop">,
  goals: FarmRun["eventGoals"],
  events: readonly GameEvent[],
  nowMs: number,
): GameEvent | null {
  const named = new Set([...stopEventIds(farm.stop), ...goals.map((g) => g.eventId)]);
  const waiting = events.filter(
    (e) => named.has(e.id) && !isRunning(e) && e.startsAt != null && e.startsAt > nowMs,
  );
  return waiting.sort((a, b) => a.startsAt! - b.startsAt!)[0] ?? null;
}
