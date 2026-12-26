/**
 * Upgrading a piece no further than an event's points: the one walk the
 * upgrade dialog and a farm run share. An event pays for a level REACHED
 * (`docs/reference/data/leveling.md`, §1), so with a goal set a piece goes up
 * in steps, each to the next level that pays, and the points are read after
 * each. Without a goal it goes to its target in one command.
 */
import { api, type GameEvent, type UpgradeLevelOutcome } from "./api";
import gameSurface from "./gameSurface";
import { isRollMilestone, UNKNOWN, type Roll } from "./gearStats";
import {
  ANOM_BASE,
  type BridgeArtifact,
  decodePiece,
  type UiPiece,
  variantKeyOf,
} from "./optimizer/model";

const E = gameSurface.leveling.events;

/** Points in one event the upgrading stops at. */
export interface PointsGoal {
  eventId: number;
  points: number;
}

const payingRules = (ev: GameEvent) =>
  ev.rules.filter((r) => r.action === E.gearUpgradeAction && r.points > 0);

/** Whether upgrading gear scores in the event. */
export const upgradesScore = (ev: GameEvent): boolean => payingRules(ev).length > 0;

/** The level a piece goes to next on the way to `target`: the next one an
 *  event of `goals` pays for. A rule that names no level pays for each. */
export function nextLevel(
  from: number,
  target: number,
  goals: readonly PointsGoal[],
  events: readonly GameEvent[],
): number {
  const levels = events
    .filter((ev) => goals.some((g) => g.eventId === ev.id))
    .flatMap(payingRules)
    .map((r) => {
      const level = r.conditions[E.gearRuleField]?.[E.gearLevelField];
      return typeof level === "number" ? level : from + 1;
    });
  return Math.min(target, ...levels.filter((l) => l > from));
}

/** The first goal reached. */
export const goalReached = (
  goals: readonly PointsGoal[],
  events: readonly GameEvent[],
): PointsGoal | null =>
  goals.find((g) => (events.find((e) => e.id === g.eventId)?.points ?? 0) >= g.points) ?? null;

export interface Walked {
  /** One per step that answered. */
  steps: UpgradeLevelOutcome[];
  /** The target reached, the silver run out, a goal's points reached, or a
   *  Stop between two steps. */
  end: "target" | "stalled" | "goal" | "stopped";
  /** The piece as it is now; null when it gained nothing or did not read. */
  after: UiPiece | null;
  /** Where its substat rolls landed. */
  rolls: Roll[];
}

/** How often each substat of a piece was raised, by its stat key. */
const rollCounts = (p: UiPiece) =>
  new Map([
    ...p.lines
      .filter((l) => l.kind === "sub")
      .map((l) => [variantKeyOf(l.stat, l.flat), l.rolls] as const),
    ...p.anomalous.map((l) => [variantKeyOf(ANOM_BASE + l.axis, false), l.rolls] as const),
  ]);

/** The rolls that took `before` to `after`. Each milestone passed raises one
 *  substat or opens one; a count that does not add up (an older copy of the
 *  piece) says nothing for certain, so it gives none. */
export function rollsLanded(before: UiPiece, after: UiPiece): Roll[] {
  const passed: number[] = [];
  for (let l = before.level + 1; l <= after.level; l++) if (isRollMilestone(l)) passed.push(l);
  const milestone = passed.length === 1 ? passed[0]! : UNKNOWN;
  const had = rollCounts(before);
  const rolls = [...rollCounts(after)].flatMap(([statKey, now]) => {
    const was = had.get(statKey);
    const opened = was == null ? [{ milestone, statKey, unlocked: true }] : [];
    const raised = { milestone, statKey, unlocked: false };
    return [...opened, ...Array<Roll>(Math.max(0, now - (was ?? 0))).fill(raised)];
  });
  return rolls.length === passed.length ? rolls : [];
}

/** Takes one piece from `from` up to `target`, no further than a goal. A
 *  points read that fails rejects: without it a goal could be overrun.
 *  `from` is the piece's level now; `piece` may be an older copy. */
export async function upgradeTo(
  accountId: string,
  { piece, from }: { piece: UiPiece; from: number },
  target: number,
  goals: readonly PointsGoal[],
  mayGoOn: () => boolean | Promise<boolean>,
  /** Gets every points read, so a display can follow the run. Without a
   *  goal no step reads them: one read once the walk is over, whose failure
   *  ends nothing. */
  onEvents?: (events: GameEvent[]) => void,
): Promise<Walked> {
  const start = { id: piece.id, from, inbox: piece.inbox };
  const walked = await walkTo(accountId, start, target, goals, mayGoOn, onEvents);
  if (onEvents && !goals.length && walked.steps.length)
    await api.eventsNow().then(onEvents, () => {});
  // Read whole, short of the target too: every stat moved with the level. A
  // read that fails must not take down a run that has spent silver.
  const gained = walked.steps.some((s) => s.levelAfter > s.levelBefore);
  const read = gained ? await api.artifactRows([piece.id]).catch(() => null) : null;
  const row = read?.artifacts[0] as BridgeArtifact | undefined;
  // Nobody takes a piece off or on meanwhile: it keeps its owner.
  const after = row ? decodePiece(row, piece.owner) : null;
  const known = after != null && walked.steps[0]?.levelBefore === piece.level;
  return { ...walked, after, rolls: known ? rollsLanded(piece, after) : [] };
}

async function walkTo(
  accountId: string,
  piece: { id: number; from: number; inbox: boolean },
  target: number,
  goals: readonly PointsGoal[],
  mayGoOn: () => boolean | Promise<boolean>,
  onEvents?: (events: GameEvent[]) => void,
): Promise<Pick<Walked, "steps" | "end">> {
  const steps: UpgradeLevelOutcome[] = [];
  let level = piece.from;
  let events = goals.length ? await api.eventsNow() : [];
  if (goals.length) onEvents?.(events);
  while (level < target) {
    if (goalReached(goals, events)) return { steps, end: "goal" };
    if (steps.length && !(await mayGoOn())) return { steps, end: "stopped" };
    const to = nextLevel(level, target, goals, events);
    const done = await api.upgradePiece(accountId, piece.id, to, piece.inbox);
    steps.push(done);
    level = done.levelAfter;
    if (goals.length) {
      events = await api.eventsNow();
      onEvents?.(events);
    }
    if (level < to) return { steps, end: goalReached(goals, events) ? "goal" : "stalled" };
  }
  return { steps, end: goalReached(goals, events) ? "goal" : "target" };
}
