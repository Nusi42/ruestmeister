// PLAY AHEAD BY THE PLAN: a shadow of the running fight, stepped from here.
//
// The shadow is the game's own engine (autopilot::battle_shadow); the plan's
// evaluator is this side's. So the two split the work: on a unit of OURS the
// shadow hands its board over and takes the plan's word back — the same
// `decideTurn` the live runner plays by — and on the enemy's the game's own
// AI plays inside the shadow, without a hop per move. A team without a plan
// is played by the game's Auto inside the shadow, with no board handed over.
// This is the ONE play-ahead: a Try (a first move of ours, then on), the
// Auto list and the plan's alike go through here.
//
// The answer wears one shape (`ShadowRollout`), so every reader of "the
// moves that follow" reads them the same way.

import {
  api,
  type BattleSnapshot,
  type BattleUnit,
  type BattleGoalVerdict,
  type HistoryEntry,
  type MoveChoice,
  type ShadowPick,
  type ShadowRollout,
  type ShadowStand,
} from "./api";
import { activeAlly, decideTurn, exactOn } from "./battleRunner";
import { providers } from "./providers";
import { boardIsPvp } from "./pvpBoard";
import { bestSummary, type BestAnswer } from "./bestMove";
import { boardOutcome, evalTeams } from "./states";
import { kitSkills } from "./stats";
import { pickOf } from "./tryMove";
import { devLog } from "./devLog";
import {
  actedSkillPriorityId,
  atEndVerdict,
  evaluateRules,
  planReadsEstimates,
  trialStateOf,
  verdictMeets,
  type CastRecord,
  type FightContext,
  type FightRule,
  type BattleGoal,
  type TeamPlan,
  type TrialState,
} from "./plans";

/** Whether a move that landed is the one played ahead: the same
 *  unit, on the same engine turn, casting the same skill at the same kind
 *  of target (or skipping). The numbers are not compared — a live row and a
 *  played-ahead one split a turn's opening ticks differently. */
export function sameMove(live: HistoryEntry, said: HistoryEntry): boolean {
  return (
    live.turn === said.turn &&
    live.actorOwnerId === said.actorOwnerId &&
    live.actorId === said.actorId &&
    live.skillTypeId === said.skillTypeId &&
    live.targetTypeId === said.targetTypeId &&
    live.skipped === said.skipped
  );
}

export type PlayAheadOpts = {
  /** The plan that decides our moves; null = the game's Auto for ours. */
  plan: TeamPlan | null;
  /** A move of the acting unit to play FIRST instead of the plan's (Try). */
  firstPick?: ShadowPick | null;
  /** How many moves at most; 0 = to the end of the fight. */
  reach: number;
  /** Play a copy of the battle `api.shadowKeepSetup` kept, from its first
   *  turn, instead of the running one, on the battle's own dice. */
  kept?: true;
  /** Moves of ours that overrule the plan, by their place among our moves
   *  from where the play-ahead begins (from 0) — a line the search found
   *  (`src/lineSearch.ts`). */
  line?: ReadonlyMap<number, ShadowPick>;
  /** The team's battle goal, judged on the play-ahead the way the run judges it
   *  live: the during lane on every turn of ours (a satisfied rule is where
   *  the run would give up), the at-end lane on the result. Absent = no
   *  verdict. Its named conditions are its own: an Auto play-ahead (no
   *  plan) still reads the lines that stand for them. */
  aim?: BattleGoal;
  /** False once the caller no longer wants the answer: the loop stops at
   *  its next step and says so. */
  alive?: () => boolean;
  /** A stopped play-ahead to CONTINUE (`ShadowRollout.paused`) instead of
   *  opening a new one: its shadow is lifted out of its stop and played on
   *  from the state it reached, the rows it had played in front. Rejects when
   *  that shadow is no longer there (another ask took it) — the caller then
   *  asks afresh. */
  resume?: unknown;
  /** The rows so far, after every step — for a list that fills in. It is
   *  the array still being filled: a listener that keeps it copies it.
   *  `chosenBy` is what chose each of them so far, with the boards kept —
   *  the very object the answer will carry, so a row clicked while the ask
   *  plays is still the one picked once it ends. */
  onRows?: (rows: HistoryEntry[], chosenBy: Record<number, MoveChoice>) => void;
};

/** Moves per advance when the game's Auto plays our side: the shadow then
 *  never hands a board over, and an advance this long lets the list fill in
 *  as it plays rather than all at once. */
const AUTO_CHUNK = 10;

/** The game's Auto plays the shadow `session` on for the rest of the fight
 *  (`pick` first), AUTO_CHUNK moves an ask, until it ends or `until` (epoch
 *  ms) passes — then it answers `budget`. One ask for the whole fight would
 *  overrun a search's time and could not be cut short. */
export async function autoRestTo(
  session: number,
  pick: ShadowPick | null,
  until: number,
): Promise<{ stand: ShadowStand; rows: HistoryEntry[] }> {
  const rows: HistoryEntry[] = [];
  let stand = await api.shadowAdvance(session, pick, AUTO_CHUNK, false, true);
  rows.push(...stand.rows);
  while (stand.stop === "budget" && Date.now() < until) {
    stand = await api.shadowAdvance(session, null, AUTO_CHUNK, false, true);
    rows.push(...stand.rows);
  }
  return { stand, rows };
}

/** The stops that keep the shadow open, to be continued: the user's Stop,
 *  and the reach (a reach picked further plays on). */
const pauses = (stop: ShadowRollout["stop"]) => stop === "stopped" || stop === "budget";

/** What a stopped play-ahead holds on to, to be continued. */
type Paused = {
  session: number;
  rows: HistoryEntry[];
  timeline: BattleSnapshot[];
  casts: CastRecord[];
  chosenBy: Record<number, MoveChoice>;
  board: BattleSnapshot | undefined;
};

/**
 * Plays the fight ahead from where it stands, our side by the plan.
 * Closes the shadow it opened, whatever way it ends — EXCEPT when it was
 * stopped: a stop is a pause, the shadow stays open
 * in the state it reached, and the answer carries the way on (`paused`).
 */
export async function playAhead(opts: PlayAheadOpts): Promise<ShadowRollout> {
  const alive = opts.alive ?? (() => true);
  const from = (opts.resume as Paused | undefined) ?? null;
  // Never where the app plays no battle ahead (`MoveAdvisor`), whoever asks.
  if (!opts.kept && !from && !providers.moveAdvisor.offered(true))
    if (boardIsPvp(await api.battleState())) throw new Error("no play-ahead in PvP");
  const began = performance.now();
  let stand = from
    ? await api.shadowAdvance(from.session, null, 0, true)
    : await api.shadowOpen({ kept: opts.kept === true });
  const opened = performance.now() - began;
  const session = stand.session;
  // Copies: the answer that was stopped still holds the originals.
  const rows: HistoryEntry[] = from ? [...from.rows] : [];
  const timeline: BattleSnapshot[] = from ? [...from.timeline] : [];
  const casts: CastRecord[] = from ? [...from.casts] : [];
  let first = from ? null : (opts.firstPick ?? null);
  let ours = 0;
  let stop: ShadowRollout["stop"];
  let battleGoal: BattleGoalVerdict | undefined;
  let board: BattleSnapshot | undefined = from?.board;
  let end: ShadowRollout["end"];
  // What chose each move of ours, by the row's index (`ShadowRollout.chosenBy`).
  const chosenBy: Record<number, MoveChoice> = { ...from?.chosenBy };
  const fightAt = (trials: typeof stand.trials): FightContext => ({
    timeline,
    elapsedS: null,
    outcome: null,
    trials: trialStateOf(trials),
    casts,
  });
  // Asked ONCE: the plan does not change over a rollout, and the answer walks
  // the whole node tree.
  const readsEstimates = opts.plan != null && planReadsEstimates(opts.plan);
  // No plan to decide our moves: the game's Auto plays them inside the
  // shadow, which then never stops to hand a board over.
  // An Auto step for the rest of the battle hands the rest over the same way.
  let autoOurs = !opts.plan?.nodes.length;
  // WHERE THE TIME GOES, said once a play-ahead in the log: the waits on the
  // shadow (the game's side and the board's way over), the plan's decisions,
  // and the rest — this thread's other work, the screens' renders included.
  const spent = { advance: 0, game: 0, decide: 0, decided: 0 };
  try {
    for (;;) {
      if (!alive()) {
        stop = "overtaken";
        break;
      }
      if (stand.snapshot?.in_battle && !board) board = stand.snapshot;
      // An Auto advance ends after its chunk: still short of the reach, it
      // plays on — unless it played nothing, which no further ask changes.
      const chunkDone =
        autoOurs &&
        stand.stop === "budget" &&
        stand.rows.length > 0 &&
        (opts.reach === 0 || rows.length < opts.reach);
      if (stand.stop !== "ours" && stand.stop !== "open" && !chunkDone) {
        stop = stand.stop;
        // THE RESULT, judged as the run's at-end lane judges it: the rule
        // that fires says retry / accept / stop; with none, the lane's own
        // OTHERWISE is the answer (`atEndVerdict`).
        if (stop === "end" || stop === "cap") {
          const snap = stand.snapshot?.in_battle
            ? stand.snapshot
            : (timeline[timeline.length - 1] ?? null);
          if (snap) end = { board: snap, trials: stand.trials };
          if (opts.aim) {
            const won = stand.won ?? (snap ? boardOutcome(snap) : null);
            battleGoal = goalVerdict(
              judge(opts.aim, snap, timeline, won, stand.trials),
              stand.turn,
            );
          }
        }
        break;
      }
      const left = opts.reach > 0 ? opts.reach - rows.length : 0;
      if (opts.reach > 0 && left <= 0) {
        stop = "budget";
        break;
      }
      let pick: ShadowPick | null = null;
      // The plan's word on the move about to be played, where it had one.
      let choice: { by: MoveChoice; actor: { id: number; owner_id: number } } | null = null;
      // The cast about to go in, counted once the advance shows it played.
      let cast: (CastRecord & { ownerId: number }) | null = null;
      if (stand.stop === "ours" && stand.snapshot) {
        const snap = stand.snapshot;
        timeline.push(snap);
        pick = first;
        first = null;
        const actor = activeAlly(snap);
        // This move's place among ours, as the search numbers them.
        const nth = actor ? ours++ : -1;
        // The aim first, as the runner has it: a satisfied during rule is
        // where the run would give the fight up — the play-ahead ends
        // there, and the at-end lane judges the battle as it stands, a
        // battle lost (a Hydra fight given up when
        // its first champion falls has dealt its damage all the same).
        if (actor && opts.aim?.battleGoal.during.length) {
          const { allies, enemies } = evalTeams(snap);
          const trace = evaluateRules(
            opts.aim.battleGoal.during,
            {
              unit: actor,
              allies,
              enemies,
              snapshot: snap,
              estimates: null,
              fight: fightAt(stand.trials),
            },
            opts.aim.named,
          );
          if (trace.fired) {
            stop = "giveUp";
            end = { board: snap, trials: stand.trials };
            battleGoal = goalVerdict(
              judge(opts.aim, snap, timeline, false, stand.trials),
              stand.turn,
              { rule: trace.fired },
            );
            break;
          }
        }
        // EVERY move of ours keeps the board it was decided on,
        // to the end of the fight: it is the very snapshot the
        // timeline above already holds, so keeping it costs a reference,
        // not a copy. A move the plan did not decide (a Try's first move, a
        // plan with no skill priorities, a turn nothing in it fired on) keeps its
        // board too, with no skill priorities.
        let skillPriorities: string[] = [];
        let best: BestAnswer | undefined;
        // A found line's move only where its champion is up — as the
        // search's own copy plays it (`lineSearch.ts` `walk`): keyed by our
        // move's place, it must never be cast by another champion.
        if (!pick && actor) pick = linedPick(actor, opts.line?.get(nth));
        if (!pick && actor && opts.plan?.nodes.length) {
          // The EXACT numbers, as the live runner reads them: each cast on
          // this session's own point (a turn the live fight has not reached),
          // the session left where it stood. On the formula, a plan played
          // ahead chose differently from the live one, and every turn after
          // that drifted.
          const { allies, enemies } = evalTeams(snap);
          const decideFrom = performance.now();
          const estimates = readsEstimates
            ? await exactOn(actor, enemies, allies, session, alive)
            : null;
          const word = await decideTurn(actor, snap, opts.plan, {
            estimates,
            fight: fightAt(stand.trials),
            session,
          });
          spent.decide += performance.now() - decideFrom;
          spent.decided += 1;
          if (word.kind === "giveup") {
            stop = "giveUp";
            end = { board: snap, trials: stand.trials };
            // The plan's own GIVE UP skill priority: the fight is given up, and the
            // at-end lane judges it as it stands, a battle lost.
            battleGoal = goalVerdict(
              opts.aim ? judge(opts.aim, snap, timeline, false, stand.trials) : null,
              stand.turn,
              { skillPriorityId: actedSkillPriorityId(opts.plan?.nodes ?? [], word.firedIds) },
            );
            break;
          }
          if (word.kind === "cast") pick = pickOf(word.skill, word.target);
          if (word.kind === "auto" && word.rest) autoOurs = true;
          skillPriorities = word.firedIds;
          best = word.best;
        }
        if (actor) {
          choice = {
            by: {
              skillPriorities,
              pick,
              turn: snap.current_turn,
              board: snap,
              trials: stand.trials,
              ...(best && { best: bestSummary(best) }),
            },
            actor,
          };
        }
        if (pick && actor)
          cast = { unitId: actor.id, ownerId: actor.owner_id, skillTypeId: pick.skillTypeId, snap };
      }
      try {
        const advanceFrom = performance.now();
        const limit = autoOurs ? (left > 0 ? Math.min(left, AUTO_CHUNK) : AUTO_CHUNK) : left;
        stand = await api.shadowAdvance(session, pick, limit, false, autoOurs);
        spent.advance += performance.now() - advanceFrom;
        spent.game += stand.ms;
      } catch (e) {
        // A play-ahead that breaks off part way keeps the moves it played:
        // they are still what follows, and only an ask with nothing to show
        // for itself fails.
        if (!rows.length) throw e;
        stop = "error";
        break;
      }
      // The move just decided is the FIRST row the advance played (the pick
      // goes in, then the game's AI plays on) — checked against the actor,
      // so a row that is somebody else's is never credited to the plan.
      const played = stand.rows[0];
      if (
        choice &&
        played &&
        played.actorId === choice.actor.id &&
        played.actorOwnerId === choice.actor.owner_id
      )
        chosenBy[played.index] = choice.by;
      if (cast && played && played.actorId === cast.unitId && played.actorOwnerId === cast.ownerId)
        casts.push({ unitId: cast.unitId, skillTypeId: cast.skillTypeId, snap: cast.snap });
      rows.push(...stand.rows);
      opts.onRows?.(rows, chosenBy);
    }
  } finally {
    // Its OWN session only: one that overtook this ask stays open. Waited
    // for, so the caller's next ask never races this one's teardown. A
    // STOPPED one is kept: it is what a continue plays on — and so is one
    // that reached its reach, which a reach picked further continues.
    if (!pauses(stop)) await api.shadowClose(session).catch(() => {});
  }
  const total = performance.now() - began;
  const ms = (n: number) => Math.round(n);
  devLog(
    `play ahead: ${rows.length - (from?.rows.length ?? 0)} moves in ${ms(total)} ms, ${spent.decided} decided by the plan — ` +
      `open ${ms(opened)} ms, shadow ${ms(spent.advance)} ms (the backend ${ms(spent.game)}), ` +
      `plan ${ms(spent.decide)} ms, ` +
      `rest ${ms(total - opened - spent.advance - spent.decide)} ms`,
  );
  const paused: Paused | null = pauses(stop)
    ? { session, rows, timeline, casts, chosenBy, board }
    : null;
  if (opts.aim && !battleGoal) {
    battleGoal = { met: null, by: "open", ruleId: null, action: null, turn: stand.turn };
  }
  return {
    rows,
    finished: stand.finished,
    won: stand.won,
    turn: stand.turn,
    replayed: stand.replayed,
    maxTurns: stand.maxTurns,
    stop,
    trials: stand.trials,
    ...(battleGoal ? { battleGoal } : {}),
    ...(board ? { board } : {}),
    ...(Object.keys(chosenBy).length ? { chosenBy } : {}),
    ...(end ? { end } : {}),
    ...(paused ? { paused } : {}),
  };
}

/** A found line's move for `actor` — only where she can cast it. The line
 *  is keyed by our move's place, and a move changed before it can put
 *  another champion up there; then the plan decides, as with no line. ONE
 *  test for the play-ahead and the search's copy (`lineSearch.ts` `walk`). */
export function linedPick(actor: BattleUnit, lined: ShadowPick | undefined): ShadowPick | null {
  return lined && kitSkills(actor).some((s) => s.type_id === lined.skillTypeId) ? lined : null;
}

/** THE BATTLE GOAL'S WORD on a battle that ended here — played out or given up
 *  (`won` false): the at-end rule that fires, else the lane's OTHERWISE,
 *  judged on the input `atEndInput` builds (handed back: null when the board
 *  has no ally to read). The run judges a live result the same way
 *  (`startBattleRun`); the line search's copy goes through here too. */
export function judge(
  { battleGoal: rules, named }: BattleGoal,
  snap: BattleSnapshot | null,
  timeline: BattleSnapshot[],
  won: boolean | null,
  trials: Parameters<typeof trialStateOf>[0],
) {
  const input = snap
    ? (atEndInput(snap, timeline, won, null, trialStateOf(trials))?.input ?? null)
    : null;
  const fired = input && rules.atEnd.length ? evaluateRules(rules.atEnd, input, named).fired : null;
  // MET = anything but a retry: a predicted STOP is played out, so the real
  // result screen can stop there with nothing accepted. It used to count as
  // a miss, and the guard gave up exactly the battles a "90 bn or more →
  // stop" rule was waiting for.
  const verdict = atEndVerdict(rules, fired, won);
  return { fired, verdict, met: verdictMeets(verdict), input };
}

/** THE VERDICT AS A PLAY-AHEAD WORDS IT, off `judge`'s word on where the
 *  fight ended (null: no battle goal to ask) — ONE build for the
 *  play-ahead's endings and the line search's copy (`lineSearch.ts`
 *  `goalOf`), so the two never word one ending differently. `gaveUp`: what
 *  gave the fight up, where something did — a during rule, or the plan's
 *  GIVE UP skill priority. `ruleId` is the at-end rule that JUDGED it, where one
 *  did; else the during rule that gave it up. */
export function goalVerdict(
  said: ReturnType<typeof judge> | null,
  turn: number,
  gaveUp?: { rule?: FightRule; skillPriorityId?: string | null },
): BattleGoalVerdict {
  const fired = said?.fired;
  return {
    met: said ? said.met : false,
    verdict: said?.verdict ?? null,
    by: gaveUp ? "during" : fired ? "atEnd" : "otherwise",
    ruleId: fired?.id ?? gaveUp?.rule?.id ?? null,
    ...(gaveUp?.rule && { gaveUpRuleId: gaveUp.rule.id }),
    ...(gaveUp?.skillPriorityId !== undefined && { skillPriorityId: gaveUp.skillPriorityId }),
    action: gaveUp ? (gaveUp.rule?.action.a ?? "giveUp") : (fired?.action.a ?? null),
    turn,
  };
}

/** WHAT THE AT-END LANE READS of a battle that ended on `snap` — ONE build
 *  for the play-ahead's judge and the run's live result (`lastOutcome`,
 *  src/state.tsx), so a rule on trials or on what "ever" happened reads the
 *  same ahead and live. `timeline` is the fight's boards before `snap`;
 *  `won` the result screen's verdict, the board's own reading where it gave
 *  none. Null when the board has no ally to read. */
export function atEndInput(
  snap: BattleSnapshot,
  timeline: BattleSnapshot[],
  won: boolean | null,
  elapsedS: number | null,
  trials: TrialState | null,
): { won: boolean | null; input: Parameters<typeof evaluateRules>[1] } | null {
  const { allies, enemies } = evalTeams(snap);
  const unit = allies[0];
  if (!unit) return null;
  const outcome = won ?? boardOutcome(snap);
  return {
    won: outcome,
    input: {
      unit,
      allies,
      enemies,
      snapshot: snap,
      estimates: null,
      fight: {
        timeline: timeline[timeline.length - 1] === snap ? timeline : [...timeline, snap],
        elapsedS,
        outcome: outcome == null ? null : outcome ? "won" : "lost",
        trials,
      },
    },
  };
}
