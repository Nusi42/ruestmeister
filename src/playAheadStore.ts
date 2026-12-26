// THE ONE PLAY-AHEAD (BACKLOG B1a): there is one shadow, and there used to be
// three askers each keeping their own answer — the Battle page, the Battle
// plan tab's card and a play-ahead battle's guard — so each ask overtook the
// others' and every answer was thrown away by the next. The answer lives
// HERE instead, once, and every asker reads it:
//
//   • `covers` — an answer serves any ask it already contains: the same
//     battle and plan, played at least as far (one that reached the fight's
//     end serves every reach). Nobody re-asks what somebody else was told.
//   • `carry` — while the moves that land are the ones the answer said, the
//     answer STANDS, minus the rows that landed. The shadow is the game's own
//     engine in the live game's state, so a play-ahead that holds is never
//     played again; only a move that differed, or a list that ran out with the
//     fight still going, asks afresh.
//
// The store is a module, not React state: the guard runs outside the tree.
// Components read it through `usePlayAheadStore`.

import { useSyncExternalStore } from "react";
import {
  api,
  type HistoryEntry,
  type MoveChoice,
  type ShadowPick,
  type ShadowRollout,
} from "./api";
import { playAhead, sameMove } from "./playAhead";
import { teamPlanOf, type FieldedTeam, type BattleGoal, type TeamPlan } from "./plans";

/** What is asked. `fight` is the battle's START TIME — an answer belongs to
 *  one battle; `moves` the length of the record it is asked at. */
export type Question = {
  /** The ask's identity: two asks with one key are one ask. */
  key: string;
  fight: number;
  moves: number;
  /** The plan that plays our side; null = the game's Auto for ours. */
  plan: TeamPlan | null;
  /** The plan's identity ("" without one): a plan edited is another plan. */
  planKey: string;
  /** The battle goal the play-ahead is judged by; absent = no verdict. */
  aim?: BattleGoal;
  /** How many moves at most; 0 = to the end of the fight. */
  reach: number;
  /** Moves of ours that overrule the plan, by their place among our moves
   *  (`PlayAheadOpts.line`): the line the play-ahead battle's search found. */
  line?: ReadonlyMap<number, ShadowPick>;
  /** Asked for a team that is PLAYING (the play-ahead battle's guard): no
   *  screen overtakes it on its own. */
  by?: "run";
};

/** An answer, with what it was asked at. `data` is null when the ask failed. */
export type Answer = {
  key: string;
  data: ShadowRollout | null;
  fight: number;
  moves: number;
  reach: number;
  planKey: string;
  /** What it was played by — so a screen with no team of its own can show
   *  it and play it on (the Battle page). */
  plan: TeamPlan | null;
  aim?: BattleGoal;
};

export type PlayAheadState = {
  /** The newest answer of each plan asked lately, newest first (`answerFor`);
   *  `answers[0]` is the newest, whichever plan it is for. */
  answers: Answer[];
  /** The ask in flight. */
  asking: { key: string; startedAt: number; q: Question } | null;
  /** The rows played so far (`moves` of them), and when they came. */
  partial: {
    key: string;
    rows: HistoryEntry[];
    moves: number;
    at: number;
    /** What chose each move so far, by the plan (`ShadowRollout.chosenBy`):
     *  a move played ahead opens its board while the ask still plays. */
    chosenBy?: Record<number, MoveChoice>;
  } | null;
  /** How long a move takes the shadow, per KIND of ask: a fight left to Auto
   *  is rolled out in one go, one played by a plan hands the board over on
   *  every turn of ours and is several times slower. Each is the time since
   *  the ask's FIRST move over the moves since, weighed against what the
   *  last ask of its kind learned (`PACE_PRIOR_MOVES`) — never an average
   *  from the ask's start, which smears the start-up over the moves, and
   *  never the pace between two reports, which made the count-down jump
   *  (70 s, 140 s, 80 s). */
  msPerMove: { auto: number; plan: number };
  /** How long an ask takes before its first move (the shadow is cast and the
   *  record replayed): most of a short ask, learned from the last one. */
  setupMs: number;
};

/** How many plans keep their last answer. */
const KEPT_PLANS = 4;

/** THE ANSWER FOR ONE PLAN: the Battle page with
 *  no team on screen lets Auto play ahead while the Battle plan tab plays
 *  the plan — two questions — and with ONE answer held, each screen's
 *  answer threw the other's away, so a switch between them played the
 *  plan's moves ahead again from the start. Every asker reads its own plan's. */
export function answerFor(s: Pick<PlayAheadState, "answers">, planKey: string): Answer | null {
  return s.answers.find((a) => a.planKey === planKey) ?? null;
}

/** Whether the ask in flight is a playing team's: never overtaken, and it
 *  holds the run's turn while it plays. */
export function asksRun(asking: PlayAheadState["asking"]): boolean {
  return asking?.q.by === "run";
}

/** Whether the ask in flight plays `planKey` ahead: the one play-ahead
 *  every screen of that plan shows, waits for and may stop. */
export function asksPlan(asking: PlayAheadState["asking"], planKey: string): boolean {
  return asking != null && asking.q.planKey === planKey;
}

/** `answer` stored as the newest, and as its plan's.
 *  An answer for ANOTHER battle goes: none is ever carried into a battle it
 *  was not asked in, and each holds every board of its battle played ahead
 *  (`MoveChoice.board`). */
function withAnswer(answer: Answer): Pick<PlayAheadState, "answers"> {
  const others = state.answers.filter(
    (a) => a.planKey !== answer.planKey && a.fight === answer.fight,
  );
  return { answers: [answer, ...others].slice(0, KEPT_PLANS) };
}

/** What an answer to `q` is filed under, besides its key, data and moves. */
const answerAt = (q: Question) => ({
  fight: q.fight,
  reach: q.reach,
  planKey: q.planKey,
  plan: q.plan,
  aim: q.aim,
});

/** A plan's identity, as EVERY asker spells it — the key an answer is shared
 *  under. A plan edited is another plan; "" is "neither a plan nor a battle goal". */
export function planKeyOf(
  teamId: string | undefined,
  plan: TeamPlan | null,
  aim: BattleGoal | undefined,
): string {
  // The named conditions decide with the skill priorities, and the battle goal's rules end the
  // play-ahead and judge it: any of them edited is another question. The
  // retry limit plays no part in a play-ahead, so it is left out.
  if (!plan && !aim) return "";
  const named = (aim ?? plan)?.named ?? [];
  return `${teamId}|${JSON.stringify([plan?.nodes ?? null, named, aim?.battleGoal.during ?? [], aim?.battleGoal.atEnd ?? []])}`;
}

/** Whether `planKey` names a plan of the team `teamId`, edited since or not. */
export const isPlanOfTeam = (planKey: string, teamId: string) => planKey.startsWith(`${teamId}|`);

/** A play-ahead that reached the fight's end — it never runs out. */
export function ended(data: ShadowRollout): boolean {
  return data.finished || data.stop === "end" || data.stop === "cap";
}

/** A play-ahead that broke off — a newer ask took the shadow, or the shadow
 *  could not play on: its rows are only the ones it got to. */
export function brokeOff(data: ShadowRollout): boolean {
  return data.stop === "overtaken" || data.stop === "error";
}

/** Whether the answer a screen holds GIVES WAY to the rows of its plan's
 *  ask in flight (`streaming`: at least one is on show): one that BROKE OFF
 *  does — a run's guard asked to the end overtakes
 *  a shorter ask, and "Broke off after 174 turns" stood over the guard's
 *  rows as they played. Until the first row comes it stays: an ask with
 *  none yet blanks nothing. The Battle page and the Battle plan tab both
 *  decide it here. */
export function givesWay(held: ShadowRollout, streaming: boolean): boolean {
  return streaming && brokeOff(held);
}

type Asks = Pick<Question, "fight" | "planKey" | "reach">;

/** The same battle and plan, played at least as far. */
function reaches(has: Asks, ask: Asks): boolean {
  if (has.fight !== ask.fight || has.planKey !== ask.planKey) return false;
  return has.reach === 0 || (ask.reach > 0 && has.reach >= ask.reach);
}

/** HOW A TEAM'S FIGHT IS PLAYED AHEAD: by its plan, and asked under the
 *  key that names it. The Battle page, the Battle plan tab and a run all
 *  ask through this, so one team is ONE question and one answer wherever it
 *  is shown (the page let the game play our side
 *  where the tab played the plan — two views of one future). */
export function teamQuestion(team: FieldedTeam): {
  plan: TeamPlan;
  planKey: string;
  aim: BattleGoal;
} {
  const plan = teamPlanOf(team);
  return { plan, planKey: planKeyOf(team.id, plan, team), aim: team };
}

/** Whether `answer` already holds what `ask` wants: the same battle and plan,
 *  played at least as far — one that reached the
 *  fight's end serves every reach. */
export function covers(answer: Answer, ask: Asks): boolean {
  if (!answer.data) return false;
  return reaches(ended(answer.data) ? { ...answer, reach: 0 } : answer, ask);
}

/**
 * The answer as it stands `now`: its rows minus the ones that landed as
 * said, or null when it no longer answers (a move differed, the record ran
 * back, the rows ran out with the fight still going).
 *
 * `history` is the fight's move list from its FIRST row, as the recorder
 * numbers it — or null when it could not be read. The record counts engine
 * COMMANDS; the list also holds rows that are none (the opening board, a
 * window read off a diff), so a command is found by counting the EXACT rows,
 * never by a row's index. Counted here, once, for every asker: the Battle
 * plan tab's card once took rows by index and compared each move with the
 * one BEFORE it, so any move that landed blanked a play-ahead that held.
 *
 * THE LIST LAGS THE RECORD BY A POLL: for a frame or two the moves that just
 * landed cannot be compared against what was said, and judging then reads
 * "not as said" for a move that WAS — so the answer is held (trimmed,
 * unjudged) until the rows are there.
 */
export function carry(
  answer: Answer,
  now: { fight: number; recordMoves: number; history: HistoryEntry[] | null },
): ShadowRollout | null {
  const data = answer.data;
  if (!data || answer.fight !== now.fight) return null;
  const k = now.recordMoves - answer.moves;
  if (k < 0 || k > data.rows.length) return null;
  if (data.rows.length === 0 && data.stop !== "end") return null;
  const ahead = { ...data, rows: data.rows.slice(k) };
  // Command j is the list's j-th exact row.
  const exact = now.history?.filter((e) => e.exact) ?? [];
  if (k && exact.length < now.recordMoves) return ahead;
  const landed = exact.slice(answer.moves, now.recordMoves);
  const asSaid = landed.length === k && landed.every((e, i) => sameMove(e, data.rows[i]));
  const left = data.rows.length - k;
  if (!asSaid || (left === 0 && !ended(data))) return null;
  return ahead;
}

/**
 * Whether `answer` stopped at its reach with its shadow kept and EVERY row it
 * said landed as said: it ran out with the fight going, and is TOPPED UP —
 * played on from its own shadow, which stands in the live game's state —
 * rather than played again from the record (BACKLOG B1a).
 */
export function runsOutAsSaid(
  answer: Answer,
  now: { fight: number; recordMoves: number; history: HistoryEntry[] | null },
): boolean {
  const data = answer.data;
  if (data?.stop !== "budget" || data.paused == null || answer.fight !== now.fight) return false;
  if (now.recordMoves - answer.moves !== data.rows.length || !data.rows.length) return false;
  const landed = (now.history?.filter((e) => e.exact) ?? []).slice(answer.moves, now.recordMoves);
  return landed.length === data.rows.length && landed.every((e, i) => sameMove(e, data.rows[i]));
}

/** Where the running battle stands, and what of the answer held still
 *  stands there — for an asker with no move list of its own (the guard, the
 *  Battle plan tab's card): the record's length comes off the recorder, and
 *  the rows that landed since the answer are fetched to be compared. */
export type Standing = {
  fight: number;
  moves: number;
  /** The answer held, as it stands now; null = none holds, ask. */
  data: ShadowRollout | null;
  /** The moves that LANDED, from the fight's first row — asked for with
   *  `landed` (the Battle plan tab lists them above the moves played ahead, as the
   *  Battle page does). Null when not asked for or the read failed. */
  landed: HistoryEntry[] | null;
  /** The held answer's rows that NO LONGER HOLD (`outdatedRows`); null
   *  while it holds, or with nothing of it left. */
  outdated: HistoryEntry[] | null;
  /** The held answer ran out as said and is continued, not asked again
   *  (`runsOutAsSaid`). */
  topsUp: boolean;
};

/**
 * THE ROWS OF AN ANSWER THAT NO LONGER HOLDS — a move landed that it did not
 * say — from where the record stands now: kept on show, in italic, until
 * Play ahead plays again, rather than the list going
 * blank. Only for an answer `carry` refuses with rows still in front; one
 * that simply ran out has nothing to show.
 */
export function outdatedRows(
  answer: Answer,
  now: { fight: number; recordMoves: number },
): HistoryEntry[] | null {
  const data = answer.data;
  if (!data || answer.fight !== now.fight) return null;
  const rows = data.rows.slice(Math.max(0, now.recordMoves - answer.moves));
  return rows.length ? rows : null;
}

/** Plans whose line the guard TRUSTED from the copy (`trustedCopy`), by the
 *  fight it stands in: where the live fight leaves that line it is logged
 *  (`playedAheadTurn`), so the copy's misses can be counted. */
export const trustedLines = new Map<string, number>();

export async function standingFor(
  asks: Pick<Question, "planKey" | "reach">,
  opts: { landed?: boolean } = {},
): Promise<Standing> {
  const fights = await api.recorderFights().catch(() => []);
  const last = fights[fights.length - 1];
  // A battle the recorder has not caught yet is battle 0 at move 0: an
  // answer asked there is carried nowhere, which is right — nothing of it
  // can be compared.
  const at = { fight: last?.started_ms ?? 0, moves: last?.moves ?? 0 };
  const answer = answerFor(state, asks.planKey);
  const held = answer && covers(answer, { ...asks, fight: at.fight }) ? answer : null;
  // The list is read when it is wanted, or when moves landed since the
  // answer and must be compared against it — read ON from the rows held.
  const read = last && (opts.landed || (held && at.moves > held.moves));
  // A list that already holds every command of the record is not read again:
  // each read is a walk of the whole fight on the backend, and a run asks
  // twice a turn (the guard, then the move played ahead), so a long fight's
  // turns slowed with every move it had (Chimera: ~2 s a read by turn 900).
  // Only a reader of the landed moves wants the open window as it grows.
  const known = !opts.landed && fightRows?.fight === at.fight ? fightRows.rows : null;
  const history = !read
    ? []
    : known && exactCount(known) >= at.moves
      ? known
      : await rowsOf(last.index, at.fight);
  const landed = opts.landed && last ? history : null;
  if (!held) return { ...at, data: null, landed, outdated: null, topsUp: false };
  const now = { fight: at.fight, recordMoves: at.moves };
  const data = carry(held, { ...now, history });
  const topsUp = runsOutAsSaid(held, { ...now, history });
  return { ...at, data, landed, outdated: data ? null : outdatedRows(held, now), topsUp };
}

/** The running fight's move list, as `standingFor` last read it. */
let fightRows: { fight: number; rows: HistoryEntry[] } | null = null;

/** How many engine commands a move list holds: its exact rows. */
const exactCount = (rows: HistoryEntry[]) => rows.reduce((n, e) => n + (e.exact ? 1 : 0), 0);

/** The fight's move list from its first row, read ON from the rows already
 *  held — never the whole fight on every poll (BACKLOG D11) — the way the
 *  Battle page reads its own. The last row held is read again: it may be the
 *  open window, still growing. Null when the read failed. */
export async function rowsOf(index: number, fight: number): Promise<HistoryEntry[] | null> {
  const base = fightRows?.fight === fight ? fightRows.rows : [];
  const rows = await api.recorderHistory(index, Math.max(0, base.length - 1)).catch(() => null);
  const all = rows && extendHistory(base, rows);
  if (!all) return null;
  fightRows = { fight, rows: all };
  return all;
}

/** A move list read ON: `rows` (read from some index onwards) replace what
 *  `base` held from their first index. Null when they start past its end —
 *  a gap, and a list with one would number its commands wrong; the next read
 *  refills it. The one merge for every incremental reader. */
export function extendHistory<T extends { index: number }>(base: T[], rows: T[]): T[] | null {
  const first = rows[0]?.index ?? base.length;
  return first > base.length ? null : [...base.slice(0, first), ...rows];
}

/** How the rows of an ask in flight are published: every one of the first
 *  few, then no more often than this. */
const PARTIAL_FIRST_ROWS = 10;
/** Every publish redraws whatever shows the store, and on the Battle page
 *  that is the whole page (~70-85 ms in a dev build): at 300 ms a play-ahead
 *  took twice as long there as on Home (the
 *  backend's share the same on both), because each step's answer waited
 *  behind a redraw. 1 s is the user's pick between a list that fills
 *  smoothly and a play-ahead that is not slowed. */
const PARTIAL_EVERY_MS = 1000;
/** How many moves the pace learned by the last ask of a kind weighs: the
 *  count-down starts from it and hands over to this ask's own pace as the
 *  moves come, without a jump at either end. */
const PACE_PRIOR_MOVES = 30;

/** Which pace an ask runs at (`PlayAheadState.msPerMove`). */
export function paceKind(q: Pick<Question, "plan">): "auto" | "plan" {
  return q.plan ? "plan" : "auto";
}

/** The STOPPED answer `q` may continue, if there is one: the same battle
 *  and plan, its shadow kept (`paused`). Whether the
 *  moves that landed since were the ones it said is the CALLER's to know
 *  (`carry`) — it asks to resume only an answer that still stands. */
function resumable(q: Question): Answer | null {
  const a = answerFor(state, q.planKey);
  if (!a?.data?.paused) return null;
  if (a.fight !== q.fight) return null;
  return a;
}

/** Whether `answer` stopped at its reach with its shadow kept, short of
 *  `reach`: a reach picked further CONTINUES it,
 *  when the moves that landed since were the ones it said (`carry`). */
export function reachGrows(answer: Answer | null, reach: number): boolean {
  if (answer?.data?.stop !== "budget" || answer.data.paused == null) return false;
  return reach === 0 || reach > answer.reach;
}

/** Whether the answer held is a stopped one that Play would continue. */
export function isPaused(answer: Answer | null): boolean {
  return answer?.data?.stop === "stopped" && answer.data.paused != null;
}

/** The ask in flight's own promise: an asker it will serve waits on it. */
let inFlight: Promise<ShadowRollout | null> | null = null;

/** Counts `clear`s: an ask that outlives one stores nothing — a stopped
 *  ask still hands back its stub, and the list cleared came back with it. */
let cleared = 0;

/** The store as the app starts with: no answer, and the paces a first ask
 *  counts down by until it has learned its own. */
const fresh = (): PlayAheadState => ({
  answers: [],
  asking: null,
  partial: null,
  msPerMove: { auto: 25, plan: 100 },
  setupMs: 1000,
});

let state: PlayAheadState = fresh();
const listeners = new Set<() => void>();

function set(patch: Partial<PlayAheadState>) {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
}

/** Ends the ask in flight now — the stepped loop at its next step, the
 *  shadow at its next command. */
function stopAsking() {
  set({ asking: null });
  void api.shadowStop().catch(() => {});
}

export const playAheadStore = {
  get: (): PlayAheadState => state,
  subscribe: (f: () => void) => {
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  },

  /**
   * Asks, unless the answer is already held or on its way: an ask in flight
   * that will serve this one too (`covers`) is WAITED for, never overtaken —
   * two askers overtaking each other's asks is how neither got an answer.
   * Any other ask in flight is overtaken: there is one shadow. Resolves with
   * the answer's data, or null when the play-ahead could not be made. Never
   * throws.
   */
  ask(q: Question, opts: { resume?: boolean } = {}): Promise<ShadowRollout | null> {
    const held = answerFor(state, q.planKey);
    if (held?.key === q.key) return Promise.resolve(held.data);
    const going = state.asking;
    if (going && inFlight) {
      const serves = going.key === q.key || reaches(going.q, q);
      if (serves) return inFlight;
    }
    const run = this.run(q, opts.resume ? resumable(q) : null);
    inFlight = run;
    void run.finally(() => {
      if (inFlight === run) inFlight = null;
    });
    return run;
  },

  /** `held` is a stopped answer to continue (`resumable`): its shadow is
   *  played on, the moves it had in front. Where that shadow is gone —
   *  another ask took it — the ask is simply made afresh. */
  async run(q: Question, held: Answer | null = null): Promise<ShadowRollout | null> {
    const startedAt = Date.now();
    const era = cleared;
    set({ asking: { key: q.key, startedAt, q }, partial: null });
    const mine = () => state.asking?.key === q.key;
    // The rows so far are for a list that fills in and a count-down — not
    // for every step: a stepped play-ahead reports after EACH move of ours,
    // and publishing each one re-rendered every screen that reads the store
    // a thousand times over a long fight (the
    // further it played, the slower it got). The first rows at once, then a
    // few times a second.
    let published = 0;
    // A continued play-ahead starts with the moves it had: the pace is
    // learned from the ones THIS run plays.
    const had = held?.data?.rows.length ?? 0;
    // The FIRST report is where the pace is measured from — what came
    // before it is the start-up — against the pace this kind of ask had
    // when this one began.
    const kind = paceKind(q);
    const prior = state.msPerMove[kind];
    let first: { at: number; n: number } | null = null;
    const pace = (at: number, n: number): Partial<PlayAheadState> => {
      if (!first) {
        first = { at, n };
        return { setupMs: Math.max(0, at - (n - had) * prior) };
      }
      if (n <= first.n) return {};
      const learned =
        (prior * PACE_PRIOR_MOVES + (at - first.at)) / (PACE_PRIOR_MOVES + (n - first.n));
      return { msPerMove: { ...state.msPerMove, [kind]: learned } };
    };
    const onRows = (rows: HistoryEntry[], chosenBy?: Record<number, MoveChoice>) => {
      if (!mine() || rows.length <= had) return;
      const at = Date.now() - startedAt;
      if (rows.length > PARTIAL_FIRST_ROWS && at - published < PARTIAL_EVERY_MS) return;
      published = at;
      // A copy: the stepped play-ahead hands over the array it is still
      // filling. ALL of it — the move list keeps the rows it has drawn
      // (`MoveRow` is memoized), so a longer list costs only its new rows.
      set({
        partial: { key: q.key, rows: rows.slice(), moves: rows.length, at, chosenBy },
        ...pace(at, rows.length),
      });
    };
    const at = answerAt(q);
    try {
      // BY THE PLAN where one drives (a play-ahead that
      // ignored the plan played a fight nobody was playing); the game's
      // own Auto for ours otherwise — and always for the enemy.
      // A continued play-ahead counts its rows from where it was opened, the
      // reach from where the record stands now.
      const byPlan = (resume?: unknown) =>
        playAhead({
          plan: q.plan,
          reach: resume && held && q.reach > 0 ? q.reach + q.moves - held.moves : q.reach,
          aim: q.aim,
          ...(q.line && { line: q.line }),
          alive: mine,
          onRows,
          resume,
        });
      const data = await (held
        ? // The paused shadow may be gone (an estimate or another ask took
          // it): then this is an ordinary ask.
          byPlan(held.data?.paused).catch(() => byPlan())
        : byPlan());
      // Kept even when a newer ask has taken over: the answer follows from
      // the record the SHADOW replayed (longer than the record this ask was
      // made at, when it grew in flight), and the newer ask is then carried
      // from it rather than asked again. A newer answer already stored wins.
      if (era !== cleared) return null;
      const moves = data.replayed ?? q.moves;
      const cur = answerFor(state, q.planKey);
      const newer = cur?.data && cur.fight === q.fight && cur.moves > moves;
      set({
        ...(newer ? {} : withAnswer({ key: q.key, data, ...at, moves })),
        ...(mine() ? { asking: null } : {}),
        // The last stretch counts too; an answer that came with no report
        // in between teaches the start-up.
        ...pace(Date.now() - startedAt, data.rows.length),
      });
      return data;
    } catch {
      if (mine() && era === cleared)
        set({ ...withAnswer({ key: q.key, data: null, ...at, moves: q.moves }), asking: null });
      return null;
    }
  },

  /** SHOWS `data` AS `q`'s ANSWER without asking — a fight the line search
   *  already played in its copy and kept as its best so far:
   *  the Battle screen's board and move list follow the search
   *  as it improves, at no cost. Stored as any answer is, so whatever reads
   *  the plan's answer reads it — a found line that is PLAYED is still the
   *  one a real play-ahead confirmed, which replaces this one. */
  show(q: Question, data: ShadowRollout) {
    set(withAnswer({ key: q.key, data, ...answerAt(q), moves: data.replayed ?? q.moves }));
  },

  /** Forgets the ask in flight (its caller no longer wants it): the stepped
   *  loop stops at its next step. The answer held is kept. */
  drop(key: string) {
    if (state.asking?.key === key) set({ asking: null });
  },

  /** A playing team's Stop: its ask in flight ends now — the stepped loop
   *  at its next step, the shadow at its next command — rather than the
   *  run waiting a whole play-ahead out before it can stop. */
  stopRun() {
    if (asksRun(state.asking)) stopAsking();
  },

  /** The next turn's exact numbers are asked: the ask `key`, played from
   *  a turn already past, ends now and stores nothing, rather than holding
   *  the one shadow for its whole play-ahead. A run's is never cut. */
  yieldShadow(key: string) {
    if (state.asking?.key === key && !asksRun(state.asking)) stopAsking();
  },

  /** Throws the moves played ahead away (a double-click on the play-ahead press):
   *  the ask in flight is stopped and stores nothing, the answer and its
   *  rows go. The paces learned stay. */
  clear() {
    cleared++;
    inFlight = null;
    if (state.asking) void api.shadowStop().catch(() => {});
    set({ answers: [], asking: null, partial: null });
  },

  /** For tests: a store as the app starts with. */
  reset() {
    inFlight = null;
    fightRows = null;
    state = fresh();
    listeners.forEach((f) => f());
  },
};

export function usePlayAheadStore(): PlayAheadState {
  return useSyncExternalStore(playAheadStore.subscribe, playAheadStore.get);
}
