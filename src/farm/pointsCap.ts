/**
 * Spending no more XP than an event target needs (`docs/farm-spec.md`, "The
 * cycle"): what a champion's level-ups score, how much XP the missing points
 * are, and the food that covers it. Pure. An event pays for a level REACHED,
 * and one command can take a champion to the top of the rank, so the amount is
 * limited before it is sent.
 */
import type { GameEvent } from "../api";
import gameSurface from "../gameSurface";
import type { FarmChamp } from "./food";
import { maxLevelFor, type HeroId } from "./model";
import type { LevelPoints } from "./plan";
import { heroMatch, isRunning, type PointRule } from "./points";

const E = gameSurface.leveling.events;

type Paid = Pick<FarmChamp, "id" | "rarity" | "affinity">;
type Leveled = Pick<FarmChamp, "id" | "grade" | "level" | "xp" | "rarity" | "affinity">;

/** The points one `action` of the champion scores at `grade`; null when a rule
 *  cannot be judged. */
function pointsFor(
  rules: readonly PointRule[],
  action: string,
  grade: number,
  champ: Paid,
): number | null {
  let sum = 0;
  for (const rule of rules) {
    if (rule.action !== action || rule.points === 0) continue;
    const m = heroMatch(rule, grade, champ);
    if (m === null) return null;
    if (m) sum += rule.points;
  }
  return sum;
}

/** What the running events pay together for a champion's level-up and rank-up
 *  (a rule that cannot be judged counts as nothing); undefined when none of
 *  them pays for a level or a rank. */
export function levelPoints(
  events: readonly Pick<GameEvent, "rules" | "state">[],
  champs: readonly Paid[],
): LevelPoints | undefined {
  const rules = events
    .filter(isRunning)
    .flatMap((ev) => ev.rules)
    .filter((r) => r.action === E.levelUpAction || r.action === E.rankUpAction);
  if (!rules.length) return undefined;
  const byId = new Map(champs.map((c) => [c.id, c]));
  const sum = (action: string, grade: number, champ: Paid) =>
    rules.reduce((n, r) => n + (pointsFor([r], action, grade, champ) ?? 0), 0);
  return (id, grade) => {
    const champ = byId.get(id);
    if (!champ) return { level: 0, rankUp: 0 };
    return {
      level: sum(E.levelUpAction, grade, champ),
      rankUp: sum(E.rankUpAction, grade + 1, champ),
    };
  };
}

/** The most XP to give the champion now: what the nearest of `goals` still
 *  needs at their rank. Null: no limit, the whole rank is needed or scores
 *  nothing. 0: the points cannot be counted, so one item at a time. */
export function xpCap(
  goals: readonly { rules: readonly PointRule[]; missing: number }[],
  champ: Leveled,
  xpPerLevel: Record<number, number[]>,
): number | null {
  const left = maxLevelFor(champ.grade) - champ.level;
  let levels = left;
  for (const g of goals) {
    const each = pointsFor(g.rules, E.levelUpAction, champ.grade, champ);
    if (each === null) return 0;
    if (each > 0) levels = Math.min(levels, Math.ceil(Math.max(0, g.missing) / each));
  }
  if (levels >= left) return null;
  const row = xpPerLevel[champ.grade] ?? [];
  const xp = row.slice(champ.level - 1, champ.level - 1 + levels).reduce((n, x) => n + x, 0);
  return Math.max(0, xp - (champ.xp ?? 0));
}

/** The brews that cover `cap`, at least one. */
export const brewsWithin = (cap: number | null, brews: number, xpEach: number): number =>
  cap === null ? brews : Math.min(brews, Math.max(1, Math.ceil(cap / xpEach)));

/** The food that covers `cap`, at least one: the biggest that fit, then the
 *  smallest that covers the rest. */
export function foodWithin(
  cap: number | null,
  food: readonly { id: HeroId; xp: number }[],
): HeroId[] {
  if (cap === null) return food.map((f) => f.id);
  const take: HeroId[] = [];
  const over: HeroId[] = [];
  let rest = cap;
  for (const f of [...food].sort((a, b) => b.xp - a.xp)) {
    if (f.xp <= rest) {
      take.push(f.id);
      rest -= f.xp;
    } else over.push(f.id);
  }
  const last = over[over.length - 1];
  if (last !== undefined && (rest > 0 || !take.length)) take.push(last);
  return take;
}

/** The points the event owes for the levels and ranks gained between two
 *  reads of the roster. `sure` false: a rule could not be judged. */
export function pointsOwed(
  ev: Pick<GameEvent, "rules">,
  before: readonly Leveled[],
  now: readonly Leveled[],
): { points: number; sure: boolean } {
  const was = new Map(before.map((c) => [c.id, c]));
  let points = 0;
  let sure = true;
  const add = (action: string, champ: Leveled, times: number) => {
    if (times <= 0) return;
    const each = pointsFor(ev.rules, action, champ.grade, champ);
    if (each === null) sure = false;
    else points += each * times;
  };
  for (const c of now) {
    const old = was.get(c.id);
    if (!old) continue;
    const ranked = c.grade > old.grade;
    if (ranked) add(E.rankUpAction, c, 1);
    add(E.levelUpAction, c, c.level - (ranked ? 1 : old.level));
  }
  return { points, sure };
}
