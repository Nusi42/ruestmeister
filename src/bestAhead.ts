// BEST SEARCHING AHEAD: while an enemy is up, the next turn of ours is
// searched on the shadow already. The enemy is played by the game's AI to
// where a unit of ours is up, and BEST searches that board as it would live;
// the same again for each what-if answer of the enemy's asked for
// (`MoveAdvisor.aheadOf`). Each answer is kept (`keepAhead`) for the board it
// was found on, and the live turn plays it at once where the battle came to
// that board (`takeAhead` in `bestMove`); anywhere else it searches as ever.
//
// It never takes the shadow from anything: it opens only where nothing else
// holds it (`shadowOpen`'s `ifIdle`), and any other ask — the live turn's
// own BEST above all — overtakes it at its next move.

import { api, type BattleSnapshot, type BattleUnit, type ShadowPick } from "./api";
import { activeAlly, decideTurn } from "./battleRunner";
import {
  keepAhead,
  liveRows,
  liveTurnHoldsShadow,
  nextRow,
  type Ahead,
  type BestAnswer,
} from "./bestMove";
import type { FightContext, PlanNode, TeamPlan } from "./plans";
import { sameMove } from "./playAhead";
import { providers } from "./providers";
import { devLog } from "./devLog";

export type AheadOpts = {
  /** The plan the unit of ours that comes up plays by. */
  planFor: (unit: BattleUnit, snap: BattleSnapshot) => TeamPlan | null | Promise<TeamPlan | null>;
  /** The battle so far, as the live turn would read it. */
  fight: () => FightContext;
};

/** A search ahead under way: its due time is a holder that may be moved while
 *  it runs, and `joined` says the live turn took it over. */
export type Flying = Omit<Ahead, "answer" | "aim"> & {
  due: { at: number };
  answer: Promise<BestAnswer | null>;
  joined?: boolean;
};

/** What-if answers of the enemy's for a search ahead (`MoveAdvisor.aheadOf`). */
export type AheadOf = {
  /** Other answers of the enemy up on `session`. */
  answers: (session: number) => Promise<ShadowPick[]>;
  /** When the search for one answer is due, `left` of them still to go. */
  due: (left: number) => number;
  /** Which search runs now (null: none). */
  flying: (f: Flying | null) => void;
};

/** The search in flight, if any: one at a time. */
let running = false;
/** The live point last searched from (`started:moves`): searched once. */
let searchedAt: string | null = null;
/** The battles (by when they began) whose plan has no BEST step to serve:
 *  never searched again. */
const noBest = new Set<number>();
/** The live point a search was last refused the shadow at: said once. */
let refusedAt: string | null = null;
/** The live point the enemy was first seen up at, and when. */
let enemyFrom: { at: string; ms: number } | null = null;
/** How far the search in flight got, for the log when it is cut short. */
const progress = { lines: 0, done: 0 };

/** Whether a plan has a BEST step switched on that searches on the live
 *  battle — the one kind of skill priority a search ahead can serve. A step
 *  inside a switched-off IF is off with it. */
function searches(plan: TeamPlan | null): plan is TeamPlan {
  const on = (nodes: PlanNode[]): boolean =>
    nodes.some(
      (n) => !n.off && (n.kind === "best" || (n.kind === "if" && (on(n.then) || on(n.else)))),
    );
  return !!plan && on(plan.nodes);
}

/**
 * Starts a search ahead from where the live battle stands, unless one runs
 * or this point was searched already. Answers at once; what it finds is
 * kept for the turn it is for. Nothing comes of it where a unit of ours is
 * up on the shadow, or the shadow is in use.
 */
export function searchAhead(o: AheadOpts): void {
  // The live turn's own search holds the shadow: asking for it now is only
  // refused ("the shadow is in use").
  if (running || liveTurnHoldsShadow()) return;
  running = true;
  void search(o)
    .catch((e: unknown) => {
      // Overtaken (the live turn came), or the shadow failed: the live
      // turn searches as it always did. Log only: the raw rejection is the
      // evidence a developer wants.
      // eslint-disable-next-line no-restricted-syntax -- see the line above
      const why = String(e).slice(0, 160);
      console.info(
        `[best ahead] cut short after ${progress.done} of ${progress.lines} answers of the enemy: ${why}`,
      );
    })
    .finally(() => {
      running = false;
    });
}

async function search(o: AheadOpts): Promise<void> {
  const fights = await api.recorderFights();
  const fight = fights[fights.length - 1];
  if (!fight) return;
  const at = `${fight.started_ms}:${fight.moves ?? fight.turns}`;
  if (enemyFrom?.at !== at) enemyFrom = { at, ms: Date.now() };
  const enemyAt = enemyFrom.ms;
  if (at === searchedAt || noBest.has(fight.started_ms)) return;
  // The plan is the team's: where a turn of ours was read already, it says
  // before any shadow is cast (a cast replays the whole battle) whether
  // there is a BEST step to search for.
  const ctx = o.fight();
  const seenSnap = ctx.timeline[ctx.timeline.length - 1];
  const seenAlly = seenSnap && activeAlly(seenSnap);
  // A plan that could not be read says nothing: the search below asks again.
  const seenPlan = seenAlly
    ? await Promise.resolve(o.planFor(seenAlly, seenSnap)).catch(() => undefined)
    : undefined;
  if (seenPlan !== undefined && !searches(seenPlan)) {
    noBest.add(fight.started_ms);
    return;
  }
  progress.lines = 0;
  progress.done = 0;
  let stand: Awaited<ReturnType<typeof api.shadowOpen>>;
  try {
    stand = await api.shadowOpen({ ifIdle: true });
  } catch {
    // Something else holds the shadow (a Pre-play, a line search): tried
    // again on the next poll, said once a point.
    if (refusedAt !== at) console.info("[best ahead] the shadow is in use: not searched yet");
    refusedAt = at;
    return;
  }
  searchedAt = at;
  const session = stand.session;
  try {
    // The enemy up, nothing played: anything else has no turn of ours to
    // search for yet (ours is up, or the battle is over).
    if (stand.stop !== "open") return;
    const live = await liveRows(fights);
    if (!live) return;
    const from = nextRow(live);
    const mark = await api.shadowMark(session);
    const more = providers.moveAdvisor.aheadOf(ctx, enemyAt);
    const replies = more ? await more.answers(session) : [];
    const lines: (ShadowPick | null)[] = [null, ...replies];
    progress.lines = lines.length;
    const seen: { rows: typeof live.rows }[] = [];
    let kept = 0;
    for (const [i, enemy] of lines.entries()) {
      progress.done = i;
      if (i > 0) await api.shadowRestore(session, mark, true);
      const adv = await api.shadowAdvance(session, null, 0, false, false, enemy);
      const board = adv.snapshot;
      if (adv.stop !== "ours" || !board) continue;
      // An answer the AI gave itself is searched once.
      if (
        seen.some(
          (s) =>
            s.rows.length === adv.rows.length && s.rows.every((r, j) => sameMove(r, adv.rows[j]!)),
        )
      )
        continue;
      seen.push({ rows: adv.rows });
      const unit = activeAlly(board);
      if (!unit) continue;
      const plan = await o.planFor(unit, board);
      if (!searches(plan)) {
        console.info("[best ahead] the plan has no BEST step: not searched in this battle");
        noBest.add(fight.started_ms);
        return;
      }
      const due = more && { at: more.due(lines.length - i) };
      const deciding = decideTurn(unit, board, plan, {
        estimates: null,
        fight: { ...ctx, timeline: [...ctx.timeline, board] },
        session,
        // For the live battle's next turn: its tree is recorded with it.
        best: { record: true, ...(due && { due }) },
      });
      const fly: Flying | null = due && {
        started: live.started,
        from,
        rows: adv.rows,
        unitId: unit.id,
        ownerId: unit.owner_id,
        due,
        answer: deciding.then((w) => w.best ?? null).catch(() => null),
      };
      more?.flying(fly);
      const word = await deciding.finally(() => more?.flying(null));
      // The live turn took this one over: its answer is that turn's, and
      // no other answer of the enemy's can come now.
      if (fly?.joined) break;
      // A shadow-searched answer names its aim; one with no choice has none,
      // and needs no search ahead.
      const answer = word.best;
      if (!answer?.best || !answer.aim) continue;
      keepAhead({
        started: live.started,
        from,
        rows: adv.rows,
        unitId: unit.id,
        ownerId: unit.owner_id,
        aim: answer.aim,
        answer,
      });
      kept++;
    }
    devLog(
      `[best ahead] ${lines.length} answers of the enemy played (${replies.length} besides the AI's), ${kept} turns of ours searched`,
    );
  } finally {
    await api.shadowClose(session).catch(() => {});
  }
}
