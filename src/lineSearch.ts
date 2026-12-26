// SEARCHING A LINE before a play-ahead battle is played.
// The battle's dice are fixed when it starts, so a
// copy of it foresees the live fight move for move. The plan plays our side;
// at the moves of ours just before the place the battle goal asks for a
// retry — where Give up early gives the line up, else the result screen at
// its end — every other move the champion can make is tried, and the best
// is kept. A kept line moves that place on, and the search follows it: each
// early give-up is a waypoint (a trial, a devour counter, a damage mark). A
// move is judged by the whole fight played on: BY THE BATTLE GOAL
// first — met; then not given up, or given up later;
// then nearer to flipping the rules that miss it (`better`, `ruleDistance`:
// a trial short of its tier, trials done short of the count) — and only then
// by damage. A Titus team learns to keep Titus off the counter only because
// that is where its damage comes from. The battle goal's during lane plays
// as the run plays it: a line it gives up on deals what it dealt by then.
//
// SPEED (Nightmare Hydra): every try starts at its point, put
// back exactly (`api.shadowRestore`), and goes on to the end. About 100 s a
// point; 5.4 bn → 24.6 bn in two points. One walk from the start marks a batch of points, and each is
// put back from its mark — the walk there was most of a point's ~20 s at
// move 300.

import {
  api,
  type BattleGoalVerdict,
  type BattleSnapshot,
  type BattleUnit,
  type HistoryEntry,
  type MoveChoice,
  type ShadowPick,
  type ShadowRollout,
  type ShadowStand,
} from "./api";
import { activeAlly, decideTurn, exactOn } from "./battleRunner";
import { movesFor } from "./bestMove";
import { loadKit, planSkillIndex, sameChamp, type PlanSkill } from "./kits";
import { sideDealt } from "./moveList";
import { goalVerdict, judge, linedPick } from "./playAhead";
import {
  actedSkillPriorityId,
  champCopies,
  evaluatePlan,
  evaluateRules,
  planReadsEstimates,
  ruleDistance,
  ruleMeetsGoal,
  trialStateOf,
  type BattleGoal,
  type CastRecord,
  type FightRule,
  type SkipSkills,
  type TeamPlan,
} from "./plans";
import { boardOutcome, evalTeams } from "./states";
import { pickOf } from "./tryMove";

/** A move of ours, by its place among our moves (from 0). */
export type LineMove = { n: number; turn: number; actor: string; pick: ShadowPick };

/** One fight played in the copy: what it dealt, and our moves. */
export type Played = {
  dealt: number;
  moves: number;
  /** Our moves; `lined` = the line's move was played there (not the
   *  plan's). */
  ours: {
    n: number;
    turn: number;
    actor: string;
    pick: ShadowPick | null;
    /** The skill priority that chose the plan's cast here — where the
     *  line's move was played (`lined`), the one it overruled. */
    by?: string | null;
    lined?: true;
  }[];
  /** The battle goal's during lane gave the fight up. */
  gaveUp: boolean;
  /** The battle goal's word on the fight; null without a goal, or for a
   *  fight that did not reach an end (cut at a counter). */
  goal: Goal | null;
  /** The fight as a play-ahead answer (`ShadowRollout`), where it reached an
   *  end: what the Battle screen shows of a line kept
   *  — the copy already played it, so showing costs nothing. */
  rollout: ShadowRollout | null;
};

/** How a fight played in the copy stands to the battle goal: met; where it
 *  was given up (null = not); and how far the rules that miss it are from
 *  flipping (`ruleDistance`, 0 = nothing left to flip). */
export type Goal = { met: boolean; gaveUpTurn: number | null; dist: number };

type Walk = {
  rows: HistoryEntry[];
  ours: Played["ours"];
  gaveUp: boolean;
  /** Every board our moves were decided on, the fight's history: a rule
   *  over the whole fight ("the 5th ultimate form") reads it, as the
   *  play-ahead's does. Read off one board, that rule never gave up here
   *  where the play-ahead did. */
  timeline: BattleSnapshot[];
  /** Every cast of ours that landed, as the play-ahead logs them: a plan
   *  line "cast N times" reads it. Without it the copy's plan line played
   *  another fight than the play-ahead's (given up on turn 534
   *  in the copy, on 749 ahead). */
  casts: CastRecord[];
  /** What chose each move of ours, by its row's index — as the play-ahead
   *  keeps it (`ShadowRollout.chosenBy`). */
  chosen: Record<number, MoveChoice>;
  /** Where the fight ended (played out, or given up): what the goal is
   *  judged on, and what the stand said there. */
  end?: {
    board: BattleSnapshot;
    trials: ShadowStand["trials"];
    won: boolean | null;
    turn: number;
    finished: boolean;
    stop: NonNullable<ShadowRollout["stop"]>;
  };
  /** The during rule that gave it up. */
  gaveUpRule?: FightRule;
  /** An Auto step for the rest of the battle fired: the game's Auto plays on. */
  autoRest?: true;
  /** The plan's GIVE UP skill priority that gave it up (null: none named). */
  gaveUpPriority?: string | null;
  /** What the copy's open said: the record it replayed and the turn cap. */
  opened?: { replayed: number; maxTurns: number };
};

const empty = (opened?: ShadowStand): Walk => ({
  rows: [],
  ours: [],
  gaveUp: false,
  timeline: [],
  casts: [],
  chosen: {},
  ...(opened && { opened: { replayed: opened.replayed, maxTurns: opened.maxTurns } }),
});
const copy = (w: Walk): Walk => ({
  ...w,
  rows: [...w.rows],
  ours: [...w.ours],
  timeline: [...w.timeline],
  casts: [...w.casts],
  chosen: { ...w.chosen },
});

/** How a search plays: the plan, the battle goal whose during lane gives up,
 *  and how a copy is opened (the live fight's, or a kept battle's). */
export type Player = {
  plan: TeamPlan;
  aim?: BattleGoal;
  open: () => Promise<ShadowStand>;
  /** Each of our turns a copy reaches, with its battle turn: the sign of
   *  life of a copy that plays for minutes. */
  onTurn?: (turn: number) => void;
};

/**
 * Plays `session` on from `stand`, `line` overruling the plan at its moves,
 * until the fight ends or the battle goal gives it up — or, with `until`,
 * until our move `until` is up (not played; the stand there is answered).
 */
async function walk(
  p: Player,
  session: number,
  stand: ShadowStand,
  line: ReadonlyMap<number, ShadowPick>,
  w: Walk,
  stop: { until?: number; marks?: PathMarks } = {},
): Promise<{ stand: ShadowStand; w: Walk }> {
  const readsEstimates = planReadsEstimates(p.plan);
  const during = p.aim?.battleGoal.during ?? [];
  for (;;) {
    if (stand.stop !== "ours" && stand.stop !== "open") {
      // Played out: the board the goal is judged on, as the play-ahead takes it.
      if (stand.stop === "end" || stand.stop === "cap") {
        const board = stand.snapshot?.in_battle
          ? stand.snapshot
          : w.timeline[w.timeline.length - 1];
        if (board)
          w.end = {
            board,
            trials: stand.trials,
            won: stand.won,
            turn: stand.turn,
            finished: stand.finished,
            stop: stand.stop,
          };
      }
      return { stand, w };
    }
    let pick: ShadowPick | null = null;
    let choice: MoveChoice | null = null;
    const snap = stand.snapshot;
    const actor = stand.stop === "ours" && snap ? activeAlly(snap) : null;
    if (snap && actor) {
      p.onTurn?.(snap.current_turn);
      const n = w.ours.length;
      if (n === stop.until) return { stand, w };
      const m = stop.marks;
      if (m && n >= m.from && n % MARK_EVERY === 0 && !m.into.has(n))
        m.into.set(n, { mark: await api.shadowMark(session), w: copy(w), snap, actor });
      w.timeline.push(snap);
      // THE FIGHT AS THE PLAY-AHEAD READS IT: its boards so far and the trial
      // panel — for the during lane AND the plan's own conditions. Without
      // it a plan reading trials chose here what it never chose live.
      const fight = {
        timeline: w.timeline,
        elapsedS: null,
        outcome: null,
        trials: trialStateOf(stand.trials),
        casts: w.casts,
      };
      const { allies, enemies } = evalTeams(snap);
      if (during.length && p.aim) {
        const input = { unit: actor, allies, enemies, snapshot: snap, estimates: null, fight };
        const fired = evaluateRules(during, input, p.aim.named).fired;
        if (fired) {
          w.gaveUp = true;
          w.gaveUpRule = fired;
          w.end = givenUp(snap, stand);
          return { stand, w };
        }
      }
      // THE LINE'S MOVE ONLY WHERE ITS CHAMPION IS UP (`linedPick`): cast
      // by another champion it was refused, and every try at an earlier
      // point failed ("unit 1 has no skill 88702").
      const lined = line.get(n);
      pick = linedPick(actor, lined);
      const isLined = pick !== null;
      /** What the plan's skill priorities fired here: what chose its cast,
       *  or — at the line's move — what the line overruled. */
      let fired: string[];
      const estimates = readsEstimates ? await exactOn(actor, enemies, allies, session) : null;
      if (isLined) {
        // WHAT THE LINE OVERRULED, asked of the plan on THIS board: the
        // plan line's own move `n` may be another champion's, once an
        // earlier change moved the turn order. Only its priorities are
        // read — a BEST it names is not played.
        fired = [
          ...evaluatePlan(p.plan, {
            unit: actor,
            allies,
            enemies,
            snapshot: snap,
            estimates,
            fight,
          }).fired,
        ];
      } else {
        const word = await decideTurn(actor, snap, p.plan, { estimates, fight, session });
        // The plan's own GIVE UP gives the fight up, as in the play-ahead — the
        // game's Auto played on here once, into a fight no one plays.
        if (word.kind === "giveup") {
          w.gaveUp = true;
          w.gaveUpPriority = actedSkillPriorityId(p.plan.nodes, word.firedIds);
          w.end = givenUp(snap, stand);
          return { stand, w };
        }
        if (word.kind === "cast") pick = pickOf(word.skill, word.target);
        if (word.kind === "auto" && word.rest) w.autoRest = true;
        fired = word.firedIds;
      }
      w.ours.push({
        n,
        turn: snap.current_turn,
        actor: actor.name ?? "",
        pick,
        by: actedSkillPriorityId(p.plan.nodes, fired),
        ...(isLined && { lined: true as const }),
      });
      choice = {
        // At the line's move the plan chose nothing.
        skillPriorities: isLined ? [] : fired,
        pick,
        turn: snap.current_turn,
        board: snap,
        trials: stand.trials,
      };
    }
    // After an Auto step for the rest: the game's Auto plays to the end.
    stand = await api.shadowAdvance(session, pick, 0, false, w.autoRest === true);
    // The move just decided is the first row the advance played — checked
    // against the actor, as the play-ahead checks it: its cast logged, and
    // what chose it kept by the row's index.
    const first = stand.rows[0];
    if (snap && actor && first?.actorId === actor.id && first.actorOwnerId === actor.owner_id) {
      if (pick) w.casts.push({ unitId: actor.id, skillTypeId: pick.skillTypeId, snap });
      if (choice) w.chosen[first.index] = choice;
    }
    w.rows.push(...stand.rows);
  }
}

/** A fight given up on `snap` — lost, as the play-ahead judges one. */
const givenUp = (snap: BattleSnapshot, stand: ShadowStand): NonNullable<Walk["end"]> => ({
  board: snap,
  trials: stand.trials,
  won: false,
  turn: stand.turn,
  finished: false,
  stop: "giveUp",
});

const played = (p: Player, w: Walk): Played => {
  const judged = goalOf(p, w);
  return {
    dealt: Math.round(sideDealt(w.rows, true)),
    moves: w.rows.length,
    ours: w.ours,
    gaveUp: w.gaveUp,
    goal: judged?.goal ?? null,
    rollout: rolloutOf(w, judged?.verdict),
  };
};

/** The fight as the play-ahead answers one (`playAhead.ts`), where it
 *  reached an end and the copy's open was seen. */
function rolloutOf(w: Walk, battleGoal: BattleGoalVerdict | undefined): ShadowRollout | null {
  const e = w.end;
  if (!e || !w.opened) return null;
  const board = w.timeline[0];
  return {
    rows: w.rows,
    finished: e.finished,
    won: e.won,
    turn: e.turn,
    replayed: w.opened.replayed,
    maxTurns: w.opened.maxTurns,
    stop: e.stop,
    trials: e.trials,
    ...(battleGoal && { battleGoal }),
    ...(board && { board }),
    ...(Object.keys(w.chosen).length && { chosenBy: w.chosen }),
    end: { board: e.board, trials: e.trials },
  };
}

/**
 * THE BATTLE GOAL'S WORD on a fight played in the copy, judged as the
 * play-ahead judges it (`playAhead.ts` `judge`): the at-end lane on where it
 * ended, a given-up fight as lost. Where it misses, `dist` says how far the
 * rules that miss it are from flipping — the during rule that gave it up
 * must stop holding, an at-end rule that retries must stop, and where none
 * fired and OTHERWISE retries, the nearest rule that would accept must start.
 */
function goalOf(p: Player, w: Walk): { goal: Goal; verdict: BattleGoalVerdict } | null {
  if (!p.aim || !w.end) return null;
  const { board, trials, won, turn } = w.end;
  const said = judge(p.aim, board, w.timeline, won ?? boardOutcome(board), trials);
  const { fired, input } = said;
  if (!input) return null;
  const { battleGoal: rules, named } = p.aim;
  const met = said.met === true;
  // The verdict as the play-ahead words it, for the answer the Battle
  // screen shows.
  const verdict = goalVerdict(
    said,
    turn,
    w.gaveUpRule
      ? { rule: w.gaveUpRule }
      : w.gaveUp
        ? { skillPriorityId: w.gaveUpPriority ?? null }
        : undefined,
  );
  let dist = 0;
  if (w.gaveUpRule) dist += ruleDistance(w.gaveUpRule, input, named, false);
  if (!met) {
    if (fired) dist += ruleDistance(fired, input, named, false);
    else {
      const accepting = rules.atEnd.filter((r) => !r.off && ruleMeetsGoal(r));
      if (accepting.length)
        dist += Math.min(...accepting.map((r) => ruleDistance(r, input, named, true)));
    }
  }
  return { goal: { met, gaveUpTurn: w.gaveUp ? board.current_turn : null, dist }, verdict };
}

/**
 * WHETHER `a` IS A BETTER FIGHT THAN `b`: by the goal first — met; then not
 * given up, or given up later; then nearer to flipping the rules that miss
 * it — and only then by damage (the reason a battle is
 * given up is often a trial, and damage alone chased the wrong thing).
 */
function better(a: Played, b: Played): boolean {
  const ga = a.goal;
  const gb = b.goal;
  if (ga && gb) {
    if (ga.met !== gb.met) return ga.met;
    const ta = ga.gaveUpTurn ?? Infinity;
    const tb = gb.gaveUpTurn ?? Infinity;
    if (ta !== tb) return ta > tb;
    if (Math.abs(ga.dist - gb.dist) > 1e-9) return ga.dist < gb.dist;
  }
  return a.dealt > b.dealt;
}

/** A goal as the log says it. */
const goalWords = (g: Goal | null): string | undefined =>
  g
    ? `${g.met ? "met" : "missed"}${g.gaveUpTurn != null ? `, gives up t${g.gaveUpTurn}` : ""}, dist ${g.dist.toFixed(3)}`
    : undefined;

/** A point's mark in an open copy: where tries are put back from. */
type Marked = { mark: number; w: Walk; snap: BattleSnapshot; actor: BattleUnit };

/** An open copy and the marks it holds, by our move. */
type Held = { session: number; marks: Map<number, Marked> };

/**
 * HOW OFTEN A LONG WALK MARKS THE FIGHT, in our moves (on multiples of it,
 * from `from` on, into `into`): a try that is kept leaves its marks behind,
 * and the next point is walked to from the nearest of them rather than from
 * the kept point — 56 s of a Hydra search, 421 moves of ours from its
 * point. Measured on Hydra searches: a mark late in the fight takes
 * 0.25-0.6 s, a move of ours walked 0.13-0.25 s; a try of L moves then costs
 * L/N marks and saves all but ~N/2 moves of the walk, least at N ~ 50 for
 * L ~ 570 (sqrt(2·L·mark/move)), flat between ~35 and ~100.
 * Docs: docs/battle-runs.md "How the look spends its time".
 */
const MARK_EVERY = 50;
type PathMarks = { from: number; into: Map<number, Marked> };

/** Releases `marks` on the game's heap (each a deep copy of the fight). */
async function release(session: number, marks: Iterable<Marked>): Promise<void> {
  const ids = [...marks].map((m) => m.mark);
  if (ids.length) await api.shadowUnmark(session, ids);
}

/** Forgets and releases `held`'s marks at our moves `ks`. */
async function forget(held: Held, ks: readonly number[]): Promise<void> {
  const gone = ks.flatMap((k) => {
    const m = held.marks.get(k);
    held.marks.delete(k);
    return m ? [m] : [];
  });
  await release(held.session, gone);
}

/**
 * THE MARKS WORTH HOLDING, by our move (ascending `ks`): of those before
 * the line's first point `first` only the last (where a walk to the points
 * starts), and from it on one every `MARK_EVERY` moves at most, the point at
 * work (`current`) always. A walk to any point is then at most about two
 * intervals, and a copy holds a handful of marks rather than one a point.
 */
export function marksToDrop(ks: readonly number[], first: number, current: number): number[] {
  const before = ks.filter((k) => k < first).pop();
  let last = before ?? -Infinity;
  const drop: number[] = [];
  for (const k of ks) {
    if (k < first) {
      if (k !== before) drop.push(k);
    } else if (k === current || k - last >= MARK_EVERY) last = k;
    else drop.push(k);
  }
  return drop;
}

/**
 * ONE WALK FROM THE START that marks `ns` (ascending) on the way — every
 * point it reaches, until one it does not (given up, or over before it) —
 * and, with `toEnd`, plays on to the end for the fight itself. The copy
 * stays open with its marks: the caller closes it.
 */
async function markWalk(
  p: Player,
  line: ReadonlyMap<number, ShadowPick>,
  ns: readonly number[],
  toEnd: boolean,
  /** Marks the walk to the end every `MARK_EVERY` moves: where the points
   *  lie is not known before it ends. */
  along = false,
): Promise<{ held: Held; w: Walk }> {
  const open = await p.open();
  const held: Held = { session: open.session, marks: new Map() };
  try {
    let { stand, w } = await markOn(p, held, open, empty(open), line, ns);
    const marks = along ? { from: 0, into: held.marks } : undefined;
    if (toEnd) ({ stand, w } = await walk(p, open.session, stand, line, w, { marks }));
    return { held, w };
  } catch (e) {
    await api.shadowClose(open.session).catch(() => {});
    throw e;
  }
}

/** Plays `held`'s copy on from `stand` and marks `ns` (ascending, all past
 *  where it stands) — every point it reaches, until one it does not. */
async function markOn(
  p: Player,
  held: Held,
  stand: ShadowStand,
  w: Walk,
  line: ReadonlyMap<number, ShadowPick>,
  ns: readonly number[],
): Promise<{ stand: ShadowStand; w: Walk }> {
  for (const n of ns) {
    ({ stand, w } = await walk(p, held.session, stand, line, w, { until: n }));
    const snap = stand.snapshot;
    const actor = snap && activeAlly(snap);
    if (!snap || !actor || w.gaveUp || w.ours.length !== n) break;
    held.marks.set(n, { mark: await api.shadowMark(held.session), w: copy(w), snap, actor });
  }
  return { stand, w };
}

/**
 * MARKS `missing` (ascending) in the copy held, from the nearest mark before
 * the first of them — a kept move at a point changes only what follows it,
 * so its own mark and every one before it still stand (each kept move walked the fight from the start again, ~25 s
 * at move 550, and kept moves come often once the goal ranks them).
 * False when no mark lies before them: then only a walk from the start will.
 */
async function markFrom(
  p: Player,
  held: Held,
  line: ReadonlyMap<number, ShadowPick>,
  missing: readonly number[],
): Promise<boolean> {
  const first = missing[0];
  if (first == null) return true;
  let from: [number, Marked] | null = null;
  for (const e of held.marks) if (e[0] < first && (!from || e[0] > from[0])) from = e;
  if (!from) return false;
  const back = await api.shadowRestore(held.session, from[1].mark, true, true);
  await markOn(p, held, back, copy(from[1].w), line, missing);
  return true;
}

/**
 * THE PLAN'S PLAY-AHEAD AS A FIGHT PLAYED IN THE COPY: the same moves, our
 * moves numbered as `walk` numbers them (what chose each, `chosenBy`), the
 * same ending, judged by the same `goalOf`. Null where it did not reach an
 * end (broke off, ran out of reach, still paused): only a copy can say then.
 * Re-walking the plan line was 3-15 s of every search.
 */
export function playedOf(p: Player, d: ShadowRollout): Played | null {
  const e = d.end;
  const stop = d.stop;
  if (!e || d.paused || (stop !== "end" && stop !== "cap" && stop !== "giveUp")) return null;
  // Only the rows it holds: an answer carried past moves that landed keeps
  // their choices, and the copy opens after them.
  const rowAt = new Map(d.rows.map((r) => [r.index, r]));
  const chosen = Object.entries(d.chosenBy ?? {})
    .map(([k, c]) => [Number(k), c] as const)
    .filter(([k]) => rowAt.has(k))
    .sort((a, b) => a[0] - b[0]);
  const boards = chosen.flatMap(([, c]) => (c.board ? [c.board] : []));
  // A move kept without its board: the rules over the fight lack it.
  if (boards.length !== chosen.length) return null;
  const gaveUp = stop === "giveUp";
  const v = d.battleGoal;
  const gaveUpRule = v?.gaveUpRuleId
    ? p.aim?.battleGoal.during.find((r) => r.id === v.gaveUpRuleId)
    : undefined;
  const w: Walk = {
    rows: d.rows,
    ours: chosen.map(([, c], n) => ({
      n,
      turn: c.turn,
      actor: activeAlly(boards[n]!)?.name ?? "",
      pick: c.pick,
      by: actedSkillPriorityId(p.plan.nodes, c.skillPriorities),
    })),
    gaveUp,
    timeline: boards,
    casts: [],
    chosen: Object.fromEntries(chosen),
    end: {
      board: e.board,
      trials: e.trials ?? d.trials ?? [],
      won: gaveUp ? false : d.won,
      turn: d.turn,
      finished: d.finished,
      stop,
    },
    ...(gaveUpRule && { gaveUpRule }),
    ...(gaveUp && !gaveUpRule && { gaveUpPriority: v?.skillPriorityId ?? null }),
  };
  return { ...played(p, w), rollout: d };
}

/** One whole fight in a copy, `line` overruling the plan. */
export async function playLine(p: Player, line: ReadonlyMap<number, ShadowPick>): Promise<Played> {
  const open = await p.open();
  try {
    return played(p, (await walk(p, open.session, open, line, empty(open))).w);
  } finally {
    await api.shadowClose(open.session).catch(() => {});
  }
}

/** One point searched: our move `n` on `turn`, `tried` moves there (`failed`
 *  of the copies played from it threw — `error` the first; `drift` the first
 *  put-back copy that stood elsewhere than the point), the line's damage
 *  after it, whether it changed; how many points are done of the `total`
 *  known now (the line that stands may add more), how far back from each
 *  anchor they reach, and how long this point took (ms). */
export type SearchStep = {
  n: number;
  turn: number;
  tried: number;
  failed: number;
  error?: string;
  drift?: string;
  /** The walk that marked this point, where one was needed (ms). */
  walkMs?: number;
  /** Each move tried, in order: what it came to and how long it took. */
  tries: TryLog[];
  /** Marks the tries took on their way (`MARK_EVERY`). */
  marked: number;
  dealt: number;
  kept: boolean;
  /** The best line's goal as words (`goalWords`), where there is a goal. */
  goal?: string;
  points: number;
  total: number;
  reach: number;
  /** How far back this point stands from its place, in our turns (1 = the
   *  last turn before it). */
  back: number;
  ms: number;
};

/** One move tried at a point: the pick, how long its copy took (ms), what
 *  the fight dealt (null: the copy threw), its goal as words, and whether
 *  it was the best so far at that point when it ended. */
export type TryLog = {
  pick: ShadowPick;
  ms: number;
  dealt: number | null;
  goal?: string;
  best: boolean;
};

/** The point at work, before one copy is played from it: whose turn it is,
 *  its battle turn and how far back from its place, the skill cast at work
 *  of those tried there, the copies played so far in all, and the points
 *  done of those known. */
export type SearchTry = {
  actor: string;
  turn: number;
  back: number;
  cast: number;
  casts: number;
  plays: number;
  points: number;
  total: number;
};

/** Why a search stopped: `alive` said stop (the run ended, or "Play the
 *  best so far"); every point within the reach was searched; or `enough`
 *  took a line. */
export type SearchEnd = "stopped" | "searched" | "enough";

/** How a search went, for the log: why it ended, the points searched (and
 *  those skipped, their walk there failing to reach the move), how far back
 *  it reached, our moves on the line it ended on, and the copies played and
 *  failed in all. */
export type SearchSummary = {
  end: SearchEnd;
  points: number;
  skipped: number;
  reach: number;
  ours: number;
  /** The furthest back a kept change stood (0 = none kept). */
  furthest: number;
  plays: number;
  failed: number;
  error?: string;
  /** The plan's own line and the best one, measured against the goal. */
  baseGoal?: string;
  goal?: string;
};

/** The points of a line: our moves `reach` back to `near` back before
 *  its end (1 = the last), earliest first — the end is where the battle goal
 *  asks for a retry: given up, or played out to the result screen. */
export function pointsOf(p: Played, reach: number, near = 1): number[] {
  // `slice(-0)` is the whole list: a reach of 0 searches nowhere.
  const end = near > 1 ? -(near - 1) : undefined;
  return reach > 0 ? p.ours.slice(-reach, end).map((o) => o.n) : [];
}

/** How far back our move `n` stands from the line's end, in our moves (1 =
 *  the last). */
export function backOf(p: Played, n: number): number {
  return p.ours.filter((o) => o.n >= n).length;
}

/** The team slot a unit of ours stands for: the nth copy of her champion on
 *  the board (by slot) is the nth of that champion among the team's slots,
 *  as a plan's `nth` counts them. -1 = none. */
export function teamSlotOf(
  unit: BattleUnit,
  allies: readonly BattleUnit[],
  slots: readonly { type_id: number }[],
): number {
  const nth = champCopies([...allies], unit.type_id).findIndex((u) => u.id === unit.id);
  let seen = -1;
  return slots.findIndex((s) => sameChamp(s.type_id, unit.type_id) && ++seen === nth);
}

/** The moves the search may try for `actor`: those of a skill her slot's
 *  toggles leave on (`AheadSearch.skipSkills`; an ascension's twin of a
 *  skill switched off is off too). None where every skill she has is off:
 *  she plays by the battle plan alone. */
export function allowedMoves<M extends { skill: { type_id: number } }>(
  moves: readonly M[],
  actor: BattleUnit,
  allies: readonly BattleUnit[],
  slots: readonly { type_id: number }[],
  skip: SkipSkills | undefined,
): M[] {
  const off = skip?.[String(teamSlotOf(actor, allies, slots))];
  if (!off?.length) return [...moves];
  return moves.filter((m) => !off.some((id) => planSkillIndex([m.skill], id) === 0));
}

/** The picks to try at our move `n`, less the one the line itself played
 *  there: on the same dice it plays the line again, move for move, and can
 *  never be `better` than it (a Hydra point spent ~10 s on it). */
export function newPicks(picks: readonly ShadowPick[], line: Played, n: number): ShadowPick[] {
  // `ours` is numbered by place: move `n` is `ours[n]`.
  const own = line.ours[n]?.pick;
  return own
    ? picks.filter(
        (p) =>
          p.skillTypeId !== own.skillTypeId ||
          p.targetId !== own.targetId ||
          p.targetOwnerId !== own.targetOwnerId,
      )
    : [...picks];
}

/**
 * Improves the plan's line: at the `reach` moves of ours ahead of the place
 * the battle goal asks for a retry (`anchorsOf`), every move the champion
 * can make is tried and played on to the end; the best is kept when it is
 * `better`. The points are then read again from the line that now stands.
 * No clock: how long
 * it takes follows from the reach and the battle, the same on every machine.
 * Stops when no point is left, when `alive` says so, or once `enough` says a
 * kept line will do.
 */
export async function searchLine(
  p: Player,
  opts: {
    reach: number;
    /** The nearest turn back it tries (`AheadSearch.from`); absent = 1. */
    near?: number;
    /** The skills it may not try, and the team's slots they are keyed
     *  by (`AheadSearch.skipSkills`); absent = every skill. */
    skips?: { skipSkills: SkipSkills; slots: readonly { type_id: number }[] };
    alive?: () => boolean;
    /** A point stops at its first move whose battle meets the goal
     *  (`AheadSearch.firstMet`): the rest are not tried for more damage. */
    firstMet?: boolean;
    enough?: (line: ReadonlyMap<number, ShadowPick>, best: Played) => Promise<boolean>;
    onStep?: (s: SearchStep, base: Played, best: Played, line: LineMove[]) => void;
    /** LIVE, before every copy played: a point takes
     *  minutes, and a screen that moved only once per point looked idle. */
    onTry?: (s: SearchTry) => void;
    /** A copy is being walked to the next points: nothing tried meanwhile. */
    onWalk?: () => void;
    /** The plan's own play-ahead of this fight, played to its end: the
     *  base, so the plan's line is not played a second time in the copy
     *  (`playedOf`). Absent, or not to an end: the copy plays it. */
    planned?: ShadowRollout;
  },
): Promise<{
  base: Played;
  best: Played;
  line: LineMove[];
  picks: ReadonlyMap<number, ShadowPick>;
  summary: SearchSummary;
}> {
  const going = () => opts.alive?.() ?? true;
  const line = new Map<number, ShadowPick>();
  // THE PLAN LINE FROM ITS PLAY-AHEAD: the copy plays only to the first
  // point (the loop's first walk). Without one the copy plays it to its end
  // for the base, and the copy it leaves holds no mark.
  const ready = opts.planned ? playedOf(p, opts.planned) : null;
  const first = ready ? null : await markWalk(p, line, [], true, true);
  let held: Held | null = first?.held ?? null;
  const drop = async () => {
    if (held) await api.shadowClose(held.session).catch(() => {});
    held = null;
  };
  const base = ready ?? played(p, first!.w);
  let best = base;
  const done = new Set<number>();
  const kits = new Map<number, PlanSkill[]>();
  const reach = opts.reach;
  const near = Math.max(1, opts.near ?? 1);
  let furthest = 0;
  let end: SearchEnd | null = null;
  let skipped = 0;
  let plays = 0;
  let failedAll = 0;
  let firstError: string | undefined;
  try {
    while (going()) {
      // The points, on the line as it now stands, earliest first, each
      // searched once.
      const points = pointsOf(best, reach, near).filter((n) => !done.has(n));
      if (!points.length) {
        end = "searched";
        break;
      }
      // ONE POINT AT A TIME, ITS MARK TAKEN WHEN IT IS REACHED: every try
      // of the point is put back from its mark, and the next point is marked
      // on from this one (`markFrom`: a put-back and a move or two). Marked
      // ahead in one walk, a batch of 12 threw away the marks after every
      // kept point — each a deep copy, ~0.4 s late in a Hydra fight.
      const batch = points.slice(0, 1);
      const walked = Date.now();
      let improved = false;
      // The copy held already marks the whole batch (the plan line's walk, or
      // the last batch's): no walk. Else the missing points are marked from
      // the nearest mark that still stands before them — and only with no
      // such mark does one walk from the start mark the batch.
      let walkMs: number | undefined;
      const cur: Held | null = held;
      const missing = batch.filter((n) => !cur?.marks.has(n));
      if (missing.length) {
        opts.onWalk?.();
        if (!cur || !(await markFrom(p, cur, line, missing))) {
          await drop();
          held = (await markWalk(p, line, batch, false)).held;
        }
        walkMs = Date.now() - walked;
      }
      const open = held!;
      const keys = [...open.marks.keys()].sort((a, b) => a - b);
      await forget(open, marksToDrop(keys, pointsOf(best, reach, near)[0] ?? 0, batch[0]!));
      const marks = batch.flatMap((n) => {
        const m = open.marks.get(n);
        return m ? [{ n, ...m }] : [];
      });
      // Not reached (given up, or over before it).
      for (const n of batch.filter((n) => !open.marks.has(n))) {
        done.add(n);
        skipped += 1;
      }
      for (const { n, mark, w: there, snap, actor } of marks) {
        if (!going()) break;
        done.add(n);
        const began = Date.now();
        if (!kits.has(actor.type_id))
          kits.set(actor.type_id, await loadKit(actor.type_id).catch((): PlanSkill[] => []));
        const moves = movesFor(actor, snap, kits.get(actor.type_id)!);
        const allies = snap.teams.find((t) => t.is_player)?.units ?? [];
        const tries = newPicks(
          (opts.skips
            ? allowedMoves(moves, actor, allies, opts.skips.slots, opts.skips.skipSkills)
            : moves
          ).map((m) => pickOf(m.skill, m.target)),
          best,
          n,
        );
        // Every skill of hers switched off, or nothing but the line's own
        // move: she plays by the line alone, and her point is passed over.
        if (!tries.length) continue;
        // Where a put-back copy does NOT stand where the point stood
        // (another unit up, another turn, not ours): the first such, for
        // the log — a try cast there lands on the wrong champion.
        let drift: string | undefined;
        const at = (stop: string, s: BattleSnapshot | null | undefined) => {
          const u = s ? activeAlly(s) : null;
          return `${stop} turn ${s?.current_turn ?? "?"} unit ${u?.id ?? "?"} type ${u?.type_id ?? "?"}`;
        };
        // Every try starts from this point, put back exactly (the same fight
        // straight and put back dealt the same to the unit).
        // A long try marks its way from the line's first point on: kept, it
        // is what the next point is walked to from.
        const markFloor = Math.max(n + 1, pointsOf(best, reach, near)[0] ?? 0);
        const from = async (pick: ShadowPick, into: Map<number, Marked>) => {
          const back = await api.shadowRestore(open.session, mark, true, true);
          const now = back.snapshot && activeAlly(back.snapshot);
          if (
            !drift &&
            (back.stop !== "ours" ||
              now?.id !== actor.id ||
              back.snapshot?.current_turn !== snap.current_turn)
          )
            drift = `point ${at("ours", snap)}, put back ${at(back.stop, back.snapshot)}`;
          const trial = new Map(line).set(n, pick);
          const marks = { from: markFloor, into };
          return played(p, (await walk(p, open.session, back, trial, copy(there), { marks })).w);
        };
        const backTurns = backOf(best, n);
        const known = new Set([...done, ...pointsOf(best, reach, near)]).size;
        const tell = (cast: number, casts: number) =>
          opts.onTry?.({
            actor: actor.name ?? "",
            turn: snap.current_turn,
            back: backTurns,
            cast,
            casts,
            plays,
            points: done.size - 1,
            total: known,
          });
        // A copy that throws is counted, never the search's end: a move the
        // game will not take here is skipped — but when EVERY copy throws
        // (the copy itself broke), the log has to say so.
        let failed = 0;
        let error: string | undefined;
        const tried: TryLog[] = [];
        let marked = 0;
        const play = async (pick: ShadowPick, into: Map<number, Marked>) => {
          plays += 1;
          try {
            return await from(pick, into);
          } catch (e) {
            failed += 1;
            // Log only (the search's log line): the raw rejection is the evidence.
            // eslint-disable-next-line no-restricted-syntax -- see the line above
            error ??= String(e);
            return null;
          }
        };
        let won: { pick: ShadowPick; q: Played; marks: Map<number, Marked> } | null = null;
        for (const [i, pick] of tries.entries()) {
          if (!going()) break;
          tell(i + 1, tries.length);
          const t0 = Date.now();
          const into = new Map<number, Marked>();
          const q = await play(pick, into);
          marked += into.size;
          const top = q != null && better(q, won?.q ?? best);
          // Only the best try's marks are held: the others stand for no line.
          await release(open.session, top ? (won?.marks.values() ?? []) : into.values());
          if (top) won = { pick, q, marks: into };
          tried.push({
            pick,
            ms: Date.now() - t0,
            dealt: q?.dealt ?? null,
            ...(q?.goal && { goal: goalWords(q.goal) }),
            best: top,
          });
          // The goal met, and the plan asks for no more: the point's other
          // moves would only look for more damage.
          if (opts.firstMet && won?.q.goal?.met === true) break;
        }
        if (won) {
          // THE LINE IS WHAT THE KEPT FIGHT PLAYED: a move of the old line
          // after `n` whose champion is no longer up there fell to the plan
          // (`walk`), so it leaves the line rather than lying in wait.
          line.clear();
          for (const o of won.q.ours) if (o.lined && o.pick) line.set(o.n, o.pick);
          best = won.q;
          improved = true;
          furthest = Math.max(furthest, backTurns);
          // The marks after `n` stand for the old line: released. `n`'s
          // own and the earlier ones still stand, and the kept try's own
          // marks stand for the line now.
          await forget(
            open,
            [...open.marks.keys()].filter((k) => k > n),
          );
          for (const [k, m] of won.marks) open.marks.set(k, m);
        }
        failedAll += failed;
        firstError ??= error;
        opts.onStep?.(
          {
            n,
            turn: snap.current_turn,
            tried: tries.length,
            failed,
            ...(error && { error }),
            ...(drift && { drift }),
            ...(walkMs != null && { walkMs }),
            tries: tried,
            marked,
            dealt: best.dealt,
            kept: won != null,
            ...(best.goal && { goal: goalWords(best.goal) }),
            points: done.size,
            total: new Set([...done, ...pointsOf(best, reach, near)]).size,
            reach,
            back: backTurns,
            ms: Date.now() - began,
          },
          base,
          best,
          lineMoves(line, best),
        );
        walkMs = undefined;
        // The marks after this point stand for the old line: walk again.
        if (improved) break;
      }
      // Asked only once the copy says the goal is met (or there is no goal to
      // say it): a line that still misses it is no answer. `enough` may
      // confirm it by a real play-ahead, or trust the copy where it says
      // met: the dice are fixed, and the live safety net (the answer
      // followed by `playedAheadTurn`, a play-ahead when the live fight
      // leaves it) covers a wrong copy.
      if (improved && best.goal?.met !== false && opts.enough && (await opts.enough(line, best))) {
        end = "enough";
        break;
      }
    }
  } finally {
    await drop();
  }
  const summary: SearchSummary = {
    end: end ?? "stopped",
    points: done.size,
    skipped,
    reach,
    ours: best.ours.length,
    furthest,
    plays,
    failed: failedAll,
    ...(firstError && { error: firstError }),
    ...(base.goal && { baseGoal: goalWords(base.goal) }),
    ...(best.goal && { goal: goalWords(best.goal) }),
  };
  return { base, best, line: lineMoves(line, best), picks: line, summary };
}

const lineMoves = (line: ReadonlyMap<number, ShadowPick>, p: Played): LineMove[] =>
  [...line].map(([n, pick]) => {
    const o = p.ours[n];
    return { n, turn: o?.turn ?? 0, actor: o?.actor ?? "", pick };
  });
