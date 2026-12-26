// THE PLAY-AHEAD GUARD of a play-ahead battle (the way `ahead`): before the plan acts, the battle is played ahead by the plan
// TO ITS END and judged — and when it would not meet the battle goal, the battle is
// given up NOW and retried, rather than played out to a loss. The way has no
// settings: the end is the only reach the battle goal can be
// judged on, and the battle goal is the only judge.
//
// IT ASKS ONCE A TRY: the play-ahead is the go or
// no-go at the start, and after it the plan is simply followed. It used to
// ask again on every turn whose play-ahead no longer stood — and against a
// boss that picks its targets at random none stands for long, so a Chimera
// battle on course for its battle goal waited some eight seconds for a whole new
// play-ahead before each turn. A battle that drifts from what was said is
// still held to the battle goal where it counts: the during lane is checked live
// on every turn, and the at-end lane on the result.
//
// The play-ahead is the ONE the app holds (src/playAheadStore.ts): an
// answer the Battle page was given serves the guard and the other way
// round, and while the fight follows it, it stands minus the rows that
// landed. So a later turn still READS a play-ahead that holds — the first
// one while the fight follows it, or a newer one the Moves card asked for
// (its own every-turn switch, a Try, its play button) — and a verdict in it
// gives the battle up then; the guard just never asks for one again. Only one that
// reached an END may give a battle up — one that broke off, or ran out of
// reach, decides nothing. And a play-ahead that could not be made decides
// nothing either: the guard never throws, because the turn it guards must
// still be played.

import { devLog } from "./devLog";
import { api } from "./api";
import type {
  BattleSnapshot,
  BattleGoalVerdict,
  HistoryEntry,
  ShadowPick,
  ShadowRollout,
} from "./api";
import { searchLine, type Played, type LineMove, type TryLog } from "./lineSearch";
import { atEndInput } from "./playAhead";
import { damageDealt } from "./states";
import { ended, playAheadStore, standingFor, trustedLines } from "./playAheadStore";
import type { TryCause } from "./state";
import {
  evaluateRules,
  ruleRetries,
  trialStateOf,
  type AheadSearch,
  type BattleGoal,
  type FightRule,
  type TeamPlan,
  type TrialState,
} from "./plans";

export type AheadVerdict = {
  giveUp: boolean;
  battleGoal: BattleGoalVerdict | null;
  /** What the conditions of the rules that decided it read where the
   *  play-ahead ended (`goalReads`); absent where it does not give up. */
  reads?: CondReads;
  /** The Chimera trials the battle would have DONE by where the play-ahead
   *  ended; null outside the Chimera. A try given up on its first turns has
   *  done none of its own, so this is the number a run's tries are compared
   *  by. */
  trials: number | null;
  /** The Chimera's trial panel where the play-ahead ended; null elsewhere. */
  trialState: TrialState | null;
  /** The battle plays moves found by looking for better moves, not the
   *  plan's own (`FightHow.search`). */
  line?: boolean;
  /** How the look for better moves went, where it looked. */
  search?: SearchNote;
  /** The battle turn the play-ahead ENDED on — how long the battle would
   *  run; null where it did not reach an end. */
  endTurn: number | null;
  /** The damage our side would have DEALT by the battle's end — the enemy
   *  side's damage taken; null where the play-ahead did not decide. */
  damage: number | null;
  /** Why the search for better skill casts was not run on a miss:
   *  it came before "Not before turn" (`early`), or the
   *  goal rule that decided it says "no search" (`rule`). */
  skipped?: { k: "early"; turn: number; notBefore: number } | { k: "rule"; ruleId: string };
  /** Nothing was asked yet: the recorder has not opened this fight. The turn
   *  is held and this comes round again — it is not an ask that failed. */
  notReady?: boolean;
};

const NO_VERDICT: AheadVerdict = {
  giveUp: false,
  battleGoal: null,
  trials: null,
  trialState: null,
  endTurn: null,
  damage: null,
};

/** How long the guard waits for the recorder to open a try's fight before it
 *  asks anyway. The recorder polls the engine sub-second; this is for a
 *  recorder that is not running at all. */
const RECORDER_WAIT_MS = 15_000;
/** The recorder stamps a fight on the backend's clock, the try on the
 *  webview's: the same machine, but not the same instant. */
const CLOCK_SLACK_MS = 5_000;

/**
 * IS THE RECORDER'S FIGHT THIS TRY'S? The one answer, asked by the guard
 * before it trusts anything held and by the Battle page before it shows a
 * play-ahead — two screens that must never disagree about which fight a
 * play-ahead belongs to, so the rule and its slack are written once.
 *
 * `since` is when the try began (`BattleRun.tryStartedMs`): null when no try
 * is playing, and 0 for a fight the run JOINED — either way every recorded
 * fight passes, which is what both of those mean.
 */
export function fightIsSince(fightMs: number, since: number | null | undefined): boolean {
  return since == null || fightMs >= since - CLOCK_SLACK_MS;
}

/** To the end of the fight (`Question.reach`). */
const TO_THE_END = 0;

/**
 * Whether a play-ahead DECIDED the battle: it reached the fight's end, or it
 * reached the turn the run itself would give the battle up on — a during rule
 * of the battle goal, or the plan's own GIVE UP skill priority (`stop: "giveUp"`).
 *
 * The second half was missing, so a play-ahead saying "the battle goal gives this
 * battle up on turn 146" decided nothing: the guard played all 146 turns to
 * give up there, asking again on the way each time a move differed (a
 * Chimera fight). A battle the run is going to give up is a
 * battle that does not meet the battle goal, and the point of the way is to know
 * that on turn one. One that merely broke off or ran out of reach still
 * decides nothing.
 */
export function decided(data: ShadowRollout): boolean {
  return ended(data) || data.stop === "giveUp";
}

/**
 * THE COPY'S WORD, TRUSTED: a kept line whose copy ended decided and says the
 * battle goal is met is played at once. A verifying play-ahead cost minutes
 * (a Hydra run: 907 moves, 138 s) for the same dice; where the copy is wrong
 * the live fight leaves the line and `playedAheadTurn` logs it. Else null:
 * no copy, or no verdict on the goal.
 */
export function trustedCopy(best: {
  rollout: ShadowRollout | null;
  goal?: { met?: boolean } | null;
}): ShadowRollout | null {
  const c = best.rollout;
  return c && best.goal?.met === true && decided(c) ? c : null;
}

/** One try of a point as its log line says it (dev log, ids only): the
 *  `i`th of `of`, the skill and target, its time, what it dealt and its goal,
 *  and whether it was the best so far at its point. */
export function tryWords(t: TryLog, i: number, of: number): string {
  const p = t.pick;
  return (
    `try ${i + 1}/${of} (skill ${p.skillTypeId} on ${p.targetOwnerId}:${p.targetId}): ` +
    `${(t.ms / 1000).toFixed(1)}s, ` +
    (t.dealt == null ? "failed" : `dealt ${t.dealt}${t.goal ? ` (${t.goal})` : ""}`) +
    (t.best ? ", best so far" : "")
  );
}

/** The guard's verdict on one play-ahead. */
export function aheadVerdict(data: ShadowRollout): AheadVerdict {
  const battleGoal = data.battleGoal ?? null;
  const trialState = trialStateOf(data.trials);
  const trials = trialState?.done ?? null;
  const endTurn = decided(data) ? data.turn : null;
  const damage = decided(data) && data.board ? damageAhead(data.board, data.rows) : null;
  return {
    giveUp: decided(data) && battleGoal?.met === false,
    battleGoal,
    trials,
    trialState,
    endTurn,
    damage,
  };
}

/**
 * THE BATTLE GOAL'S TWO STEPS in a play-ahead's verdict, as the Record's
 * last tries show them: what would give the battle up EARLY (a during rule,
 * else the plan's GIVE UP skill priority; null = it played to its end), and the
 * at-end rule that answered the result (null = the lane's Otherwise or the
 * result itself). `ruleId` holds the at-end rule where one judged, else the
 * during rule that gave up (`goalVerdict`), so a `ruleId` equal to the
 * give-up's is no at-end rule.
 */
export function goalSteps(g: BattleGoalVerdict): {
  early: TryCause | null;
  atEnd: string | null;
} {
  return {
    early: g.gaveUpRuleId
      ? { k: "rule", id: g.gaveUpRuleId }
      : g.skillPriorityId
        ? { k: "skillPriority", id: g.skillPriorityId }
        : null,
    atEnd: g.ruleId && g.ruleId !== g.gaveUpRuleId ? g.ruleId : null,
  };
}

/** The rule that decided a missed goal — the during rule that gave the
 *  battle up, else the result-screen rule that retries it — when it says
 *  "no search" (`FightRule.noSearch`); null otherwise. */
export function quietRule(g: BattleGoalVerdict, aim: BattleGoal): string | null {
  const { early, atEnd } = goalSteps(g);
  const id = early?.k === "rule" ? early.id : atEnd;
  if (!id) return null;
  const { during, atEnd: end } = aim.battleGoal;
  const rule = [...during, ...end].find((r) => r.id === id);
  return rule?.noSearch && !rule.off && ruleRetries(rule) ? rule.id : null;
}

/** What one condition read where a rule was judged: its two sides, and
 *  whether it held. Keyed by the condition's id (`CondReads`). */
export type CondRead = { lhs: number | null; rhs: number | null; held: boolean | null };
export type CondReads = Record<string, CondRead>;

/**
 * THE RULES THAT DECIDED A PLAY-AHEAD, judged again on the board it ENDED
 * on, as the at-end lane reads a result (`atEndInput`) — `data.board` is the
 * one it BEGAN on: the during rule that gave it up and the at-end rule that
 * answered, each with its trace. ONE reading for the log's `why:` line and
 * the Record's hovers.
 * ponytail: read on the END board alone (timeline of one), so a condition
 * over the whole fight ("ever") reads only that board.
 */
function decidingTraces(
  data: ShadowRollout,
  aim: BattleGoal,
): { rule: FightRule; trace: ReturnType<typeof evaluateRules> }[] {
  const g = data.battleGoal;
  const ids = new Set([g?.gaveUpRuleId, g?.ruleId].filter((x): x is string => !!x));
  const rules = [...aim.battleGoal.during, ...aim.battleGoal.atEnd].filter((r) => ids.has(r.id));
  const end = data.end;
  const read =
    end && rules.length
      ? atEndInput(end.board, [], data.won, null, trialStateOf(end.trials ?? data.trials))
      : null;
  if (!read) return [];
  return rules.map((rule) => ({
    rule,
    trace: evaluateRules([{ ...rule, off: undefined }], read.input, aim.named),
  }));
}

/** What every condition of `trace` read — the Record's hovers. */
export function condReads(trace: ReturnType<typeof evaluateRules>): CondReads {
  const out: CondReads = {};
  for (const [id, d] of trace.values)
    out[id] = { lhs: d.lhs, rhs: d.rhs, held: trace.truth.get(id) ?? null };
  return out;
}

/** What the conditions of the rules that decided a play-ahead read. */
export function goalReads(data: ShadowRollout, aim: BattleGoal): CondReads {
  return Object.assign({}, ...decidingTraces(data, aim).map(({ trace }) => condReads(trace)));
}

/**
 * WHY THE PLAN ALONE MISSES THE GOAL, as one log line: the verdict (which
 * lane, which rule gave up and which judged, a plan GIVE UP, the turn), the
 * damage and the trial panel where the play-ahead ended, and the deciding
 * rules evaluated again on that board — each condition's truth and the
 * values behind it. What the search will one day aim at instead of damage;
 * for now it shows which reasons occur.
 * ponytail: the rules are read on the END board alone (timeline of one), so
 * a condition over the whole fight ("ever") reads only that board.
 */
function whyLine(v: AheadVerdict, data: ShadowRollout, aim: BattleGoal): string {
  const g = v.battleGoal;
  const parts = [
    g
      ? `by ${g.by}, met ${g.met}, verdict ${g.verdict ?? "-"}, turn ${g.turn}` +
        `, gave up by rule ${g.gaveUpRuleId ?? "-"}, judged by rule ${g.ruleId ?? "-"}` +
        `, plan GIVE UP ${g.skillPriorityId ?? "-"}`
      : "no verdict",
    `damage ${v.damage ?? "-"}`,
  ];
  const ts = v.trialState;
  if (ts)
    parts.push(
      `trials done ${ts.done}: ` +
        ts.chains
          .map(
            (c) =>
              `${c.chain.form}${c.chain.index} t${c.tier} p${c.progress}${c.done ? " done" : ""}`,
          )
          .join(", "),
    );
  for (const { rule: r, trace: tr } of decidingTraces(data, aim)) {
    const conds = [...tr.values].map(
      ([id, d]) => `${id}: ${tr.truth.get(id) ?? "?"} (${d.lhs ?? "-"} vs ${d.rhs ?? "-"})`,
    );
    parts.push(
      `rule ${r.id} [${tr.truth.get(r.id) ?? "?"}] ${JSON.stringify(r.cond)}` +
        (conds.length ? ` values ${conds.join("; ")}` : ""),
    );
  }
  return parts.join(" | ");
}

/** The enemy side's damage taken where the play-ahead ends: what the board it
 *  began on had already taken, plus every hit its rows land on that side.
 *  ponytail: a held play-ahead whose landed rows were trimmed off its front
 *  keeps its first board, so those rows' hits go uncounted — the guard
 *  normally judges its own fresh ask, which is whole. */
function damageAhead(board: BattleSnapshot, rows: HistoryEntry[]): number {
  return damageDealt(board) + rowsDamage(rows);
}

/** Every hit play-ahead rows land on the enemy side. */
export function rowsDamage(rows: readonly HistoryEntry[]): number {
  let n = 0;
  for (const r of rows) for (const d of r.deltas) if (!d.isPlayer) n += d.damage;
  return n;
}

export function makeAheadGuard(opts: {
  plan: TeamPlan;
  /** The plan's identity, as every asker of the store spells it. */
  planKey: string;
  aim: BattleGoal;
  armed: () => boolean;
  /** A play-ahead is about to be asked for — the wait worth saying. */
  onAsk?: () => void;
  /** How it looks for better moves where the plan alone misses the goal
   *  (the way's own settings, `FightHow.search`). */
  search: AheadSearch;
  /** The team's fielded slots, what `search.skipSkills` is keyed by;
   *  absent = every skill may be tried. */
  slots?: readonly { type_id: number }[];
  /** The plan alone misses the battle goal and better moves are being
   *  looked for: how far it has got. */
  onSearch?: (s: SearchProgress) => void;
  /** "Play the best so far" was pressed: stop looking, and play the best
   *  line found as it stands, met goal or not. */
  cut?: () => boolean;
  /** When this try began (ms). A play-ahead is LABELLED with the recorder's
   *  fight — its start time and how many moves it holds — and everything that
   *  shows it (the Moves card's list and stats, the plan tab's card) finds it
   *  by that label. On the first turn of a fight the recorder has often not
   *  opened it yet: the label was then fight 0, or the PREVIOUS try's fight,
   *  the screen matched nothing, and a run's play-ahead filled no stats and
   *  showed no list (most visibly on a run's very
   *  first try). So the ask waits for a fight that began with this try. */
  since?: number;
}) {
  const born = Date.now();
  // Whether this try's one play-ahead has been had. An ask that came back
  // with nothing to judge (no shadow yet, a play-ahead that broke off) does
  // not count: the next turn of ours asks again.
  let asked = false;
  // How often it has asked. Part of the ask's key: the store answers a key it
  // has already seen with what it got then — a failure included — so a second
  // ask under the first one's key is no ask at all, just the same "nothing"
  // handed back at once.
  let asks = 0;
  // The reads are only wanted where the try is given up (the Record's hovers).
  const judge = (d: ShadowRollout): AheadVerdict => {
    const v = aheadVerdict(d);
    return v.giveUp ? { ...v, reads: goalReads(d, opts.aim) } : v;
  };
  // A line played though it misses the goal ("Play the best so far", or
  // the Clan Boss leg's most damage) stays played: every later turn's
  // verdict on it is bent the same way, or the next turn gives it up.
  let bend: ((v: AheadVerdict) => AheadVerdict) | null = null;
  const verdictOn = (d: ShadowRollout) => (bend ? bend(judge(d)) : judge(d));

  /** Asked on each of our turns: the verdict on the battle from here. */
  return async function check(): Promise<AheadVerdict> {
    // The answer held stands while every move that landed since was the one
    // it said — then only the rows that landed drop off its front.
    const want = { planKey: opts.planKey, reach: TO_THE_END };
    const now = await standingFor(want);
    // IS THE RECORDER'S FIGHT THIS TRY'S? Asked FIRST, before anything held is
    // trusted. Right after a restart the recorder still shows the PREVIOUS
    // try's fight; the play-ahead held is that fight's, it "stands" against
    // its own record, and its verdict — give up — was then passed on the new
    // fight: a try given up the moment it began, with no play-ahead at all.
    // A verdict is only ever this fight's.
    if (!fightIsSince(now.fight, opts.since)) {
      if (Date.now() - born < RECORDER_WAIT_MS) return { ...NO_VERDICT, notReady: true };
      // The recorder never shows this fight: whatever is held is another
      // fight's and says nothing here. An unlabelled play-ahead still beats
      // none, so ask — under no fight's name, that it may pass for none.
      now.data = null;
      now.fight = 0;
      now.moves = 0;
    }
    // A held one that did not DECIDE (stopped, overtaken, broke off) is no
    // verdict: until this try has had its one, it is asked again — read as
    // the answer, it held the turn until the run ended unjudged.
    if (now.data && (asked || decided(now.data))) return verdictOn(now.data);
    if (asked || !opts.armed()) return NO_VERDICT;
    opts.onAsk?.();
    asks += 1;
    // This try's question, as every ask and show below spells it: `tail`
    // tells a line's or a shown search step's key from the plan's own.
    const question = (tail = "") => ({
      ...want,
      key: `guard|${now.fight}|${now.moves}|${want.reach}|${want.planKey}|${asks}${tail}`,
      fight: now.fight,
      moves: now.moves,
      plan: opts.plan,
      aim: opts.aim,
      by: "run" as const,
    });
    const data = await playAheadStore.ask(question());
    // No shadow (the game gave no answer), or a play-ahead that BROKE OFF or
    // ran out of reach: its rows are not the moves that follow, only the ones
    // it got to. No verdict — and the ask does not count as this try's one,
    // so it is made again (the caller holds the turn meanwhile).
    if (!data || !decided(data)) return NO_VERDICT;
    asked = true;
    const verdict = judge(data);
    const { turns, most, notBefore } = opts.search;
    // `most` (the Clan Boss leg): no goal to meet, so it always looks, at
    // every point in reach, and plays the best moves found.
    if ((!verdict.giveUp && !most) || turns <= 0 || !opts.armed()) return verdict;
    // NOT BEFORE TURN: a miss that early is retried
    // at once — no skill cast saves it, and a search would only cost time.
    const missTurn = verdict.endTurn ?? data.turn;
    if (!most && notBefore > 0 && missTurn < notBefore) {
      console.info(`[line search] skipped: the miss is on turn ${missTurn}, before ${notBefore}`);
      return { ...verdict, skipped: { k: "early", turn: missTurn, notBefore } };
    }
    // NO SEARCH FOR THIS RULE: the rule that gave
    // the battle up, or the result-screen rule that retries it, says no
    // skill cast saves it.
    const quiet = !most && verdict.battleGoal ? quietRule(verdict.battleGoal, opts.aim) : null;
    if (quiet) {
      console.info(`[line search] skipped: goal rule ${quiet} says no search`);
      return { ...verdict, skipped: { k: "rule", ruleId: quiet } };
    }
    // THE PLAN ALONE MISSES THE GOAL: copies of this very fight are searched
    // for a line that meets it (src/lineSearch.ts) — the fight's dice are
    // fixed, so a line found plays out live as it did in the copy. Each line
    // that deals more is played ahead as the store's answer and judged; the
    // first that meets the goal is the one the run plays. None within the
    // reach: the plan's own verdict stands, and the battle is given up
    // — unless "Play the best so far" cut it short, which plays the best.
    let found: ShadowRollout | null = null;
    // The live play-ahead of the line that stands, where one was asked and
    // did not meet the goal: what that line really came to — the copy's
    // word on it may differ (`enough` asks only where the copy says met).
    let bestLive: ShadowRollout | null = null;
    let lines = 0;
    const lineAsk = (line: ReadonlyMap<number, ShadowPick>) => {
      lines += 1;
      return playAheadStore.ask({ ...question(`|line${lines}`), line });
    };
    const since = Date.now();
    const cut = () => opts.cut?.() === true;
    // THE SEARCH'S OWN LOG (console → ruestmeister.log, `main.tsx`): one line per
    // point and one when it ends, saying why — a search that stopped early
    // was otherwise indistinguishable from one that searched every point.
    const secs = () => Math.round((Date.now() - since) / 1000);
    console.info(`[line search] start: ${turns} turns back${most ? ", most damage" : ""}`);
    console.info(`[line search] why: ${whyLine(verdict, data, opts.aim)}`);
    // HOW FAR IT HAS GOT, one spelling for the first report and every
    // point's. The plan's damage is always its play-ahead's, so the number
    // never jumps when the copy's first point reports; the best is the
    // plan's until a line is kept.
    const planDealt = verdict.damage ?? 0;
    // ONE STATE, patched by every report: a live try moves where it looks,
    // a finished point the best and the count.
    let progress: SearchProgress = {
      ...IDLE_SEARCH,
      plan: planDealt,
      best: planDealt,
      bestTurn: verdict.endTurn,
      since,
      reach: turns,
      near: opts.search.from,
      beat: since,
    };
    const report = (patch: Partial<SearchProgress>) => {
      progress = { ...progress, ...patch, beat: Date.now() };
      opts.onSearch?.(progress);
    };
    // Said at once: the plan line's walk and the first point take seconds,
    // and a search not yet shown reads as a hang. No point placed yet
    // (`total` 0): the screens show a dash for where it looks.
    report({});
    const r = await searchLine(
      {
        plan: opts.plan,
        aim: opts.aim,
        open: () => api.shadowOpen(),
        // At most once a second: a copy reaches our turns faster than a
        // screen needs to hear of them.
        onTurn: (at) => {
          if (Date.now() - progress.beat >= BEAT_MS) report({ at });
        },
      },
      {
        reach: turns,
        near: opts.search.from,
        ...(opts.search.skipSkills &&
          opts.slots && { skips: { skipSkills: opts.search.skipSkills, slots: opts.slots } }),
        alive: () => opts.armed() && !cut(),
        firstMet: !most && opts.search.firstMet === true,
        // The plan's line as the play-ahead played it: the search's base,
        // not played again in the copy.
        planned: data,
        onStep: (s, base, best) => {
          // ONE LINE A TRY: what each move came to and its time — what a
          // point's seconds went on, and what the tries after a met one
          // still gained.
          for (const [i, t] of s.tries.entries())
            devLog(`[line search] point ${s.points} move ${s.n} ${tryWords(t, i, s.tries.length)}`);
          devLog(
            `[line search] ${secs()}s point ${s.points} (move ${s.n}, turn ${s.turn}, reach ${s.reach}): ` +
              `${s.tried} tried, ${s.failed} failed, ${Math.round(s.ms / 1000)}s, ` +
              (s.walkMs != null ? `batch walk ${Math.round(s.walkMs / 1000)}s, ` : "") +
              (s.marked ? `${s.marked} marks, ` : "") +
              `${s.kept ? "kept" : "no gain"}; plan ${base.dealt}, best ${best.dealt}` +
              (s.goal ? ` (${s.goal})` : "") +
              (s.error ? `; first error: ${s.error}` : "") +
              (s.drift ? `; drift: ${s.drift}` : ""),
          );
          // A kept line is shown as the plan's answer while the search goes
          // on: the copy played it to its end already.
          if (s.kept && best.rollout)
            playAheadStore.show(question(`|search${s.points}`), best.rollout);
          if (s.kept) bestLive = null;
          report({
            ...(best !== base && { best: best.dealt, bestTurn: best.rollout?.turn ?? null }),
            points: s.points,
            total: s.total,
            ...(s.kept && { found: progress.found + 1, foundAt: Date.now() }),
          });
        },
        onTry: (s) => report({ phase: "trying", ...s, at: s.turn }),
        onWalk: () => report({ phase: "ready" }),
        enough: async (line, best) => {
          if (most) return false;
          const copy = trustedCopy(best);
          if (copy) {
            // Stored as the plan's answer (by plan key, as `lineAsk`'s would
            // be): the live turns follow it through `playedAheadTurn`.
            lines += 1;
            playAheadStore.show(question(`|line${lines}`), copy);
            trustedLines.set(opts.planKey, now.fight);
            found = copy;
            console.info("[line search] trusting the copy: it says the goal is met, no play-ahead");
            return true;
          }
          report({ phase: "checking" });
          const d = await lineAsk(line);
          // Declined: the search goes on, so the screens stop saying it
          // pre-plays the best (and the stall glyph judges again).
          if (!d || !decided(d)) {
            report({ phase: "ready" });
            return false;
          }
          if (aheadVerdict(d).giveUp) {
            bestLive = d;
            report({ phase: "ready" });
            return false;
          }
          found = d;
          return true;
        },
      },
    ).catch((e: unknown) => {
      // Log only: the raw rejection is the evidence a developer wants.
      // eslint-disable-next-line no-restricted-syntax -- see the line above
      console.warn(`[line search] ${secs()}s broke off: ${String(e)}`);
      return null;
    });
    if (r) {
      const s = r.summary;
      console.info(
        `[line search] ${secs()}s end: ${s.end}${cut() ? " (play the best so far)" : ""}; ` +
          `${s.points} points (${s.skipped} skipped), reach ${s.reach}, ${s.ours} moves of ours on the line; ` +
          `${s.plays} copies played, ${s.failed} failed; ` +
          `plan ${r.base.dealt}, best ${r.best.dealt}, goal ${found ? "met" : "missed"}` +
          (s.baseGoal ? `; in the copy: plan ${s.baseGoal}, best ${s.goal ?? "-"}` : "") +
          (s.error ? `; first error: ${s.error}` : ""),
      );
    }
    const search = r
      ? searchNote(r.base, r.best, r.line, r.summary.furthest, opts.search, verdict)
      : undefined;
    if (found) return { ...judge(found), line: true, ...(search && { search }) };
    // Cut short, or looking for the most: the best line found is played.
    if (r && (cut() || most) && r.picks.size > 0 && opts.armed()) {
      const d = await lineAsk(r.picks);
      if (d && decided(d)) {
        bend = (v) => ({ ...v, giveUp: most ? v.giveUp : false, line: true, search });
        return verdictOn(d);
      }
    }
    const shown = r
      ? shownAfterSearch(
          verdict,
          { changed: r.line.length, live: bestLive, copy: r.best.rollout },
          judge,
        )
      : verdict;
    return { ...shown, ...(search && { search }) };
  };
}

/**
 * A KEPT LINE THAT STILL MISSES THE GOAL: the try is
 * given up all the same, but its row shows what that line came to. Kept is
 * the search's own "better" (closer to the goal, or more damage) — the fact
 * the row's hover reads (`search.changed`). Its `live` play-ahead where one
 * was asked, else the `copy`'s where that reached an end. Judged whole,
 * never patched: a line whose verdict would not give the try up as the
 * plan's did is not what this try did, and the `plan`'s verdict stands.
 * The plan's own numbers ride on `search.plan`.
 */
export function shownAfterSearch(
  plan: AheadVerdict,
  kept: { changed: number; live: ShadowRollout | null; copy: ShadowRollout | null },
  judge: (d: ShadowRollout) => AheadVerdict,
): AheadVerdict {
  const d =
    kept.changed > 0 ? (kept.live ?? (kept.copy && decided(kept.copy) ? kept.copy : null)) : null;
  const v = d && judge(d);
  return v && v.giveUp === plan.giveUp ? v : plan;
}

/**
 * HOW A LOOK FOR BETTER MOVES WENT, for the try's row in Last tries:
 * where the plan's own line was retried (`at`: the during
 * rule or GIVE UP skill priority that gave it up, else the at-end rule that
 * retried it), the skill casts changed and the turns they span, the skill
 * priorities they overruled, and the furthest back a change stood of the
 * `reach` set — at the reach, a larger one may find more.
 */
export type SearchNote = {
  reach: number;
  changed: number;
  from: number | null;
  to: number | null;
  at: TryCause | null;
  overruled: string[];
  furthest: number;
  /** What the plan's own line came to in its play-ahead — what a better
   *  line's gain is measured against (null: not known). */
  plan: { damage: number | null; turn: number | null };
};

function searchNote(
  base: Played,
  best: Played,
  line: LineMove[],
  furthest: number,
  search: AheadSearch,
  plan: AheadVerdict,
): SearchNote {
  const v = base.rollout?.battleGoal;
  const steps = v && goalSteps(v);
  const at: TryCause | null = !steps
    ? null
    : (steps.early ?? (steps.atEnd ? { k: "rule", id: steps.atEnd } : { k: "none" }));
  const turns = line.map((m) => m.turn);
  const overruled = [...new Set(best.ours.flatMap((o) => (o.lined && o.by ? [o.by] : [])))];
  return {
    reach: search.turns,
    changed: line.length,
    from: turns.length ? Math.min(...turns) : null,
    to: turns.length ? Math.max(...turns) : null,
    at,
    overruled,
    furthest,
    plan: { damage: plan.damage, turn: plan.endTurn },
  };
}

/** How far a search for better moves has got: what the plan deals, the
 *  best found, when it began (ms), the points searched of those known now,
 *  how far back from each place they reach, and the point at work now — its
 *  battle turn and how far back from its place it stands. */
export type SearchProgress = {
  plan: number;
  best: number;
  /** The battle turn the best line ends on (null: not known) — its damage
   *  per turn. */
  bestTurn: number | null;
  since: number;
  points: number;
  total: number;
  reach: number;
  /** The nearest turn back it tries (`AheadSearch.from`). */
  near: number;
  turn: number;
  back: number;
  /** What it does now: walks a copy to the next
   *  turns (`ready`), plays skill casts from one (`trying`), or pre-plays
   *  a better line found (`checking`). */
  phase: "ready" | "trying" | "checking";
  /** While `trying`: whose turn, and the skill cast at work of `casts`. */
  actor: string;
  cast: number;
  casts: number;
  /** Copies of the battle played so far. */
  plays: number;
  /** How often a better line was kept, and when last (ms). */
  found: number;
  foundAt: number | null;
  /** The battle turn the copy at work has reached (0: none yet). */
  at: number;
  /** When the search last gave a sign of life (ms): a copy reaching one of
   *  our turns, a skill cast begun, a turn done. */
  beat: number;
};

/** A search with nothing to say yet: every count zero, no phase but ready.
 *  The one literal of the shape — a search starts from it, and a screen
 *  that lays out a search's place before one runs draws it (hidden). */
export const IDLE_SEARCH: SearchProgress = {
  plan: 0,
  best: 0,
  bestTurn: null,
  since: 0,
  points: 0,
  total: 0,
  reach: 0,
  near: 1,
  turn: 0,
  back: 0,
  phase: "ready",
  actor: "",
  cast: 0,
  casts: 0,
  plays: 0,
  found: 0,
  foundAt: null,
  at: 0,
  beat: 0,
};

/** How often a copy's battle turn is passed on at most (ms). */
const BEAT_MS = 1000;
