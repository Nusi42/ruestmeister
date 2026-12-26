/**
 * The one play-ahead's two rules (`src/playAheadStore.ts`): which asks an
 * answer already serves (`covers`), and what of it still stands once moves
 * have landed (`carry`). Both were written twice before — once in the Battle
 * page, once in the play-ahead guard — and differed.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type {
  BattleGoalVerdict,
  BattleSnapshot,
  BattleUnit,
  HistoryEntry,
  ShadowRollout,
  ShadowStand,
} from "./api";
import { aheadVerdict, goalSteps, makeAheadGuard } from "./aheadGuard";
import { LOST_MS, liveTrials, playedChoice, silence } from "./battleRunner";
import { api } from "./api";
import {
  carry,
  covers,
  givesWay,
  planKeyOf,
  playAheadStore,
  runsOutAsSaid,
  standingFor,
  type Answer,
} from "./playAheadStore";
import { teamPlanOf, type BattleGoal, type TeamPlan } from "./plans";
import { playedAheadTurn } from "./planDrive";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`playAheadStore: ${what}`);
}

const stand = (s: Partial<ShadowStand>): ShadowStand =>
  ({
    session: 1,
    rows: [],
    stop: "end",
    turn: 1,
    finished: s.stop === "end",
    won: null,
    replayed: 0,
    maxTurns: 1500,
    snapshot: null,
    trials: [],
    ms: 0,
    ...s,
  }) as ShadowStand;

/** The stepped shadow as an ask meets it: it opens on the enemy's move and
 *  answers each advance with `next()`; a continue answers where it stands.
 *  Hands back the way to put the real one back. */
function fakeShadow(next: () => Promise<Partial<ShadowStand>>, onStop = () => {}) {
  const real = {
    shadowOpen: api.shadowOpen,
    shadowAdvance: api.shadowAdvance,
    shadowClose: api.shadowClose,
    shadowStop: api.shadowStop,
  };
  api.shadowOpen = async () => stand({ stop: "open" });
  api.shadowAdvance = async (_s, _p, _l, resume) =>
    resume ? stand({ stop: "open" }) : stand(await next());
  api.shadowClose = async () => {};
  api.shadowStop = async () => onStop();
  return () => Object.assign(api, real);
}

const row = (index: number, skillTypeId = 11): HistoryEntry =>
  ({
    index,
    exact: true,
    turn: index + 1,
    actorOwnerId: 0,
    actorId: 1,
    skillTypeId,
    targetTypeId: 5,
    skipped: false,
  }) as HistoryEntry;

const data = (n: number, stop: ShadowRollout["stop"]): ShadowRollout =>
  ({
    rows: Array.from({ length: n }, (_, i) => row(10 + i)),
    finished: stop === "end",
    won: stop === "end" ? true : null,
    turn: 1,
    stop,
  }) as ShadowRollout;

const answer = (over: Partial<Answer> = {}): Answer => ({
  key: "a",
  data: data(5, "budget"),
  fight: 1000,
  moves: 10,
  reach: 5,
  planKey: "t1|[]",
  plan: null,
  ...over,
});

const asks = { fight: 1000, planKey: "t1|[]", reach: 5 };

// covers ------------------------------------------------------------------
ok(covers(answer(), asks), "the same ask is served");
ok(covers(answer({ reach: 20 }), asks), "a longer answer serves a shorter ask");
ok(!covers(answer(), { ...asks, reach: 20 }), "a shorter answer does not serve a longer ask");
ok(!covers(answer(), { ...asks, reach: 0 }), "nor one to the end");
ok(covers(answer({ reach: 0 }), asks), "an answer to the end serves every reach");
ok(
  covers(answer({ data: data(3, "end") }), { ...asks, reach: 0 }),
  "one that REACHED the end serves 'to the end', whatever reach it was asked at",
);
ok(!covers(answer(), { ...asks, fight: 2000 }), "another battle is another answer");
ok(!covers(answer(), { ...asks, planKey: "t1|[1]" }), "an edited plan is another plan");

// givesWay ----------------------------------------------------------------
{
  const cut = data(5, "overtaken");
  ok(givesWay(cut, true), "a play-ahead that broke off gives way to rows in flight");
  ok(!givesWay(cut, false), "an ask with no row yet blanks nothing");
  const open = data(5, "budget");
  ok(!givesWay(open, true), "one that did not break off stays");
}

// The battle goal's named conditions are part of the question even with no plan
// playing (Auto): a battle goal line stands for them.
{
  const aim = (name: string) =>
    ({
      battleGoal: {
        during: [],
        atEnd: [],
        otherwise: "accept",
        retry: { max: null, then: "accept" },
      },
      named: [{ id: "n", name, cond: { t: "group", id: "g", op: "and", terms: [] } }],
    }) as BattleGoal;
  ok(planKeyOf("t", null, undefined) === "", "neither a plan nor a goal is no key");
  ok(
    planKeyOf("t", null, aim("a")) !== planKeyOf("t", null, aim("b")),
    "a named condition edited is another question without a plan",
  );
}
ok(!covers(answer({ data: null }), asks), "a failed ask serves nobody");

// carry -------------------------------------------------------------------
// The move list as the recorder numbers it: the OPENING row first (the board
// before anyone acted — no command, not exact), then one exact row per
// command. Command j is therefore row j + 1: counting rows by index compared
// each landed move with the one before it (the Battle plan tab's card, fixed).
// `landed` are the commands after the answer's 10; null = the
// list has not caught up with the record yet.
const opening = { ...row(0), index: 0, exact: false, turn: null } as HistoryEntry;
const at = (recordMoves: number, landed: HistoryEntry[] | null) => {
  const before = Array.from({ length: Math.min(10, recordMoves) }, (_, i) => row(i, 7));
  const cmds = landed ? [...before, ...landed] : before.slice(0, -1);
  return {
    fight: 1000,
    recordMoves,
    history: [opening, ...cmds.map((e, i) => ({ ...e, index: i + 1 }))],
  };
};
ok(carry(answer(), at(10, []))?.rows.length === 5, "nothing landed: the answer whole");
ok(
  carry(answer(), at(12, [row(10), row(11)]))?.rows.length === 3,
  "two landed as said: they drop off the front",
);
ok(carry(answer(), at(12, [row(10), row(11, 99)])) === null, "a move that differed ends it");
ok(
  carry(answer(), at(12, null))?.rows.length === 3,
  "rows not there yet: held trimmed, never judged",
);
ok(carry(answer(), at(9, [])) === null, "a record that ran back ends it");
ok(carry(answer(), at(16, [])) === null, "more landed than was said ends it");
ok(
  carry(answer(), at(15, [row(10), row(11), row(12), row(13), row(14)])) === null,
  "out of rows with the fight still going: ask again",
);
const toEnd = answer({ data: data(2, "end") });
ok(
  carry(toEnd, at(12, [row(10), row(11)]))?.rows.length === 0,
  "out of rows at the fight's END: it stands — it already ends",
);
ok(carry(answer(), { ...at(10, []), fight: 2000 }) === null, "another battle: nothing carries");

// runsOutAsSaid -----------------------------------------------------------
{
  const said = [row(10), row(11), row(12), row(13), row(14)];
  const kept = answer({ data: { ...data(5, "budget"), paused: {} } });
  ok(runsOutAsSaid(kept, at(15, said)), "every row landed as said, its shadow kept: topped up");
  ok(!runsOutAsSaid(answer(), at(15, said)), "no shadow kept: asked again");
  ok(!runsOutAsSaid(kept, at(14, said.slice(0, 4))), "rows still in front: it is carried");
  ok(!runsOutAsSaid(kept, at(15, [...said.slice(0, 4), row(14, 99)])), "a move that differed");
}

// chosenBy ----------------------------------------------------------------
// What chose each move is keyed by the row's own `index`, never by its place
// in the list: rows drop off the FRONT as they land, and the table must still
// name the rows that are left.
const linked = answer({
  data: {
    ...data(5, "budget"),
    chosenBy: { 12: { skillPriorities: ["if1", "c1"], pick: null, turn: 12 } },
  },
});
const left = carry(linked, at(12, [row(10), row(11)]));
ok(left?.rows[0].index === 12, "the third row is first once two have landed");
ok(
  left?.chosenBy?.[left.rows[0].index]?.skillPriorities.join() === "if1,c1",
  "and what chose it is still found by its index",
);

// ---- the battle goal's two steps in a verdict (`goalSteps`) ----
// A during rule gave it up and an at-end rule answered: both are said. With
// no at-end rule, `ruleId` repeats the during rule — no result-screen rule.
{
  const g = (v: Partial<BattleGoalVerdict>): BattleGoalVerdict =>
    ({
      met: false,
      by: "during",
      ruleId: null,
      action: "giveUp",
      turn: 9,
      ...v,
    }) as BattleGoalVerdict;
  const both = goalSteps(g({ gaveUpRuleId: "d4", ruleId: "e7" }));
  ok(both.early?.k === "rule" && both.early.id === "d4", "the during rule gave it up early");
  ok(both.atEnd === "e7", "the at-end rule answered its result");
  ok(
    goalSteps(g({ gaveUpRuleId: "d4", ruleId: "d4" })).atEnd === null,
    "only the during rule: Otherwise answered",
  );
  const plan = goalSteps(g({ skillPriorityId: "s3", ruleId: "e7" }));
  ok(plan.early?.k === "skillPriority" && plan.early.id === "s3", "the plan's GIVE UP gave it up");
  const played = goalSteps(g({ by: "atEnd", ruleId: "e7" }));
  ok(played.early === null && played.atEnd === "e7", "played to its end: no early step");
}

// ---- the play-ahead guard's verdict (`aheadVerdict`, src/aheadGuard.ts) ----
// A play-ahead gives the battle up when it DECIDED it and the battle goal is missed:
// at the fight's end, or on the turn the run itself would give up. One that
// only ran out of reach, or broke off, decides nothing.
{
  const battleGoal = (met: boolean | null) =>
    ({
      met,
      by: "during",
      ruleId: "r",
      action: "giveUp",
      turn: 146,
    }) as ShadowRollout["battleGoal"];
  const said = (stop: ShadowRollout["stop"], met: boolean | null) =>
    aheadVerdict({ ...data(3, stop), battleGoal: battleGoal(met) }).giveUp;
  ok(said("giveUp", false), "the goal gives up on turn 146: given up now, not played to there");
  ok(said("end", false), "the fight ends with the goal missed: given up");
  ok(!said("end", true), "the goal met: played on");
  ok(!said("budget", false), "ran out of reach: decides nothing");
  ok(!said("error", false), "broke off: decides nothing");
  ok(!said("end", null), "no verdict: played on");
  // What a try is WORTH rides with the verdict: where the battle would end,
  // and nothing about trials outside the Chimera.
  const v = aheadVerdict({ ...data(3, "giveUp"), turn: 154, battleGoal: battleGoal(false) });
  ok(v.endTurn === 154, "a decided play-ahead says the turn the battle would end on");
  ok(v.trials === null, "no trials read: none said");
  ok(aheadVerdict({ ...data(3, "budget"), turn: 9 }).endTurn === null, "cut short: no end to say");
  // The damage it would deal: the enemy side's taken on the first board (the
  // fallen too), plus what the rows land on that side — never on ours.
  const board = {
    teams: [
      { is_player: true, units: [{ damage_taken: 50 }] },
      { is_player: false, units: [{ damage_taken: 100 }, { damage_taken: 20, hp: 0 }] },
    ],
  } as unknown as BattleSnapshot;
  const hit = (isPlayer: boolean, damage: number) =>
    ({ ...row(1), deltas: [{ isPlayer, damage }] }) as unknown as HistoryEntry;
  const dmg = aheadVerdict({ ...data(3, "end"), board, rows: [hit(false, 30), hit(true, 999)] });
  ok(dmg.damage === 150, "damage dealt: 120 already taken + 30 landed on their side");
  ok(aheadVerdict({ ...data(3, "budget"), board }).damage === null, "cut short: no damage to say");
}

// ---- the turn as played ahead (`playedChoice`, src/battleRunner.ts) ----
// Driving the plan plays the move the play-ahead played, on the live board:
// the same skill (by its type, at the live kit's index) at the same unit.
{
  const unit = {
    id: 1,
    owner_id: 0,
    type_id: 100,
    name: "Kael",
    kit_skill_ids: [201, 202],
    skills: [{ type_id: 201 }, { type_id: 202, name: "Disintegrate" }],
  } as unknown as BattleUnit;
  const foe = { id: 7, owner_id: 9, type_id: 300, name: "Frostking" } as unknown as BattleUnit;
  const snap = {
    teams: [
      { is_player: true, units: [unit] },
      { is_player: false, units: [foe] },
    ],
  } as unknown as BattleSnapshot;
  const cast = playedChoice(unit, snap, {
    skillPriorities: ["c1"],
    pick: { skillTypeId: 202, targetId: 7, targetOwnerId: 9 },
    turn: 4,
  });
  ok(
    cast?.kind === "cast" && cast.liveIndex === 1 && cast.target === foe,
    "the cast played ahead is the live kit's second skill at the live foe",
  );
  ok(
    playedChoice(unit, snap, {
      skillPriorities: [],
      pick: { skillTypeId: 202, targetId: 8, targetOwnerId: 9 },
      turn: 4,
    }) === null,
    "a target the live board does not hold: decided afresh",
  );
  ok(
    playedChoice(unit, snap, {
      skillPriorities: [],
      pick: { skillTypeId: 999, targetId: 7, targetOwnerId: 9 },
      turn: 4,
    }) === null,
    "a skill the live kit does not hold: decided afresh",
  );
  ok(
    playedChoice(unit, snap, { skillPriorities: [], pick: null, turn: 4 })?.kind === "auto",
    "the game's Auto played it ahead: Auto plays it live",
  );
}

// ONE live trials reader (`liveTrials`): on a fight whose place HAS trials an
// empty read is the game busy, not "none here" — what was read stands and the
// next call asks again. It used to latch "none" for the whole fight.
{
  const trial = (id: number) => ({
    id,
    started: true,
    progress: 0,
    target: 1,
    based_on_damage: false,
    completed_on_turn: null,
  });
  const chimera = { setup: { stage_id: 13049006 } } as BattleSnapshot;
  const answers = [[], Array.from({ length: 27 }, (_, i) => trial(i)), []];
  let asked = 0;
  const trialsFor = liveTrials(async () => answers[asked++] ?? []);
  ok((await trialsFor("1", chimera)) === null, "the busy read gives nothing yet");
  const first = await trialsFor("1", chimera);
  ok(first?.chains.length === 9, "the same turn is asked again, and answers");
  ok(
    (await trialsFor("1", chimera)) === first && asked === 2,
    "an answered turn is not read again",
  );
  ok((await trialsFor("2", chimera)) === first, "a busy read keeps what was read");
  ok(
    (await trialsFor("3", null)) === null && asked === 4,
    "a board that cannot tell is read, and there an empty answer is none",
  );
  const spider = { setup: { stage_id: 2099001 } } as BattleSnapshot;
  ok((await trialsFor("4", spider)) === null && asked === 4, "a place without trials is not read");
}

// A battle read that fails is a freeze, not an ending (`silence`): only a
// game silent for `LOST_MS` in a row is given up on, and one answer resets it.
{
  let now = 0;
  const quiet = silence(() => now);
  ok(!quiet.failed(), "the first failed read is not the end");
  now = LOST_MS - 1;
  ok(!quiet.failed(), "a freeze shorter than LOST_MS is waited out");
  quiet.answered();
  now += LOST_MS - 1;
  ok(!quiet.failed(), "an answer starts the silence over");
  now += LOST_MS;
  ok(quiet.failed(), "silent for LOST_MS: the game is gone");
}

// A CLEAR OUTLIVES THE ASK IT STOPPED: a stopped ask still hands back its
// stub, and storing it brought the cleared list straight back.
{
  let answer!: (r: Partial<ShadowStand>) => void;
  const restore = fakeShadow(
    () =>
      new Promise((res) => {
        answer = res;
      }),
  );
  playAheadStore.reset();
  const q = { key: "k", fight: 1, moves: 0, plan: null, planKey: "", reach: 20 };
  const asked = playAheadStore.ask(q);
  ok(playAheadStore.get().asking?.key === "k", "the ask is in flight");
  // The fake opens at once; the advance then waits on `answer`.
  while (!answer)
    await new Promise((r) => {
      setTimeout(r, 0);
    });
  playAheadStore.clear();
  ok(playAheadStore.get().asking == null, "a clear forgets the ask in flight");
  answer({ rows: [row(0)], stop: "stopped" });
  await asked;
  ok(playAheadStore.get().answers.length === 0, "the stopped ask's answer is not stored");
  restore();
  playAheadStore.reset();
}

// AN ANSWER FOR ANOTHER BATTLE IS LET GO OF: every move of ours keeps its
// board to the end of the fight, so an answer is every board of its battle.
// None is ever carried into a battle it was not asked in, and held until
// four newer plans pushed it out it kept a finished battle's boards alive.
{
  const restore = fakeShadow(async () => ({ rows: [row(0)], stop: "end" }));
  playAheadStore.reset();
  const q = (key: string, fight: number, planKey: string) => ({
    key,
    fight,
    moves: 0,
    plan: null,
    planKey,
    reach: 20,
  });
  await playAheadStore.ask(q("a", 1, "p1"));
  await playAheadStore.ask(q("b", 1, "p2"));
  ok(playAheadStore.get().answers.length === 2, "two plans of one battle are both kept");
  await playAheadStore.ask(q("c", 2, "p1"));
  const kept = playAheadStore.get().answers;
  ok(kept.length === 1 && kept[0].key === "c", "the last battle's answers go with the next one's");
  restore();
  playAheadStore.reset();
}

// A HELD PLAY-AHEAD THAT DID NOT DECIDE IS ASKED AGAIN: one a Stop cut short
// was read as the try's answer, so the guard never asked again and the run
// ended unjudged where it should have given the battle up.
{
  const realFights = api.recorderFights;
  // Lost, with no at-end rule: the play-ahead judges it a retry, a battle
  // goal not met.
  const said: Partial<ShadowStand>[] = [
    { rows: [row(10)], stop: "stopped" },
    { rows: [row(11)], stop: "end", won: false },
  ];
  api.recorderFights = async () => [{ index: 0, started_ms: 1000, moves: 0 }] as never;
  const restore = fakeShadow(async () => said.shift()!);
  playAheadStore.reset();
  const check = makeAheadGuard({
    plan: null as unknown as TeamPlan,
    planKey: "t1|[]",
    aim: {
      battleGoal: {
        during: [],
        atEnd: [],
        otherwise: "accept",
        retry: { max: null, then: "accept" },
      },
      named: [],
    } as BattleGoal,
    armed: () => true,
    search: { turns: 0, from: 1, notBefore: 0 },
  });
  ok(!(await check()).giveUp, "a stopped play-ahead decides nothing");
  ok((await check()).giveUp, "and the next turn asks again, and that one gives the battle up");
  restore();
  api.recorderFights = realFights;
  playAheadStore.reset();
}

// NOT BEFORE TURN: a miss before it gives the battle
// up at once and never starts a search; one at or past it is searched as
// before (the search's first report says it started).
for (const [notBefore, skip] of [
  [5, true],
  [3, false],
] as const) {
  const realFights = api.recorderFights;
  let searched = 0;
  api.recorderFights = async () => [{ index: 0, started_ms: 1000, moves: 0 }] as never;
  const restore = fakeShadow(async () => ({ rows: [row(11)], stop: "end", won: false, turn: 3 }));
  playAheadStore.reset();
  const check = makeAheadGuard({
    plan: { nodes: [], named: [] } as unknown as TeamPlan,
    planKey: "t1|[]",
    aim: {
      battleGoal: {
        during: [],
        atEnd: [],
        otherwise: "accept",
        retry: { max: null, then: "accept" },
      },
      named: [],
    } as BattleGoal,
    armed: () => true,
    search: { turns: 12, from: 1, notBefore },
    onSearch: () => (searched += 1),
  });
  const v = await check();
  ok(v.giveUp, `missed on turn 3, not before ${notBefore}: given up`);
  ok((v.skipped != null) === skip, `not before ${notBefore}: skipped is ${skip}`);
  ok((searched === 0) === skip, `not before ${notBefore}: searched is ${!skip}`);
  restore();
  api.recorderFights = realFights;
  playAheadStore.reset();
}

// A RUN'S STOP ENDS ITS PLAY-AHEAD NOW: the run used to wait a whole
// play-ahead out before Stop could act. A screen's own ask is not the run's
// to stop.
{
  let halts = 0;
  const restore = fakeShadow(
    () => new Promise(() => {}),
    () => {
      halts += 1;
    },
  );
  playAheadStore.reset();
  const q = { key: "s", fight: 1, moves: 0, plan: null, planKey: "", reach: 0 };
  void playAheadStore.ask(q);
  playAheadStore.stopRun();
  ok(playAheadStore.get().asking?.key === "s" && halts === 0, "a screen's ask is left alone");
  void playAheadStore.ask({ ...q, key: "r", planKey: "p", by: "run" });
  playAheadStore.stopRun();
  ok(playAheadStore.get().asking == null && halts === 1, "the run's ask is ended and halted");
  restore();
  playAheadStore.reset();
}

// ONE READ OF THE MOVE LIST PER MOVE THAT LANDED: a run asks where its held
// play-ahead stands twice a turn (the guard, then the move played ahead), and
// each read walks the whole fight on the backend — a long fight's turns
// slowed with every move it had. A list that already holds every command of
// the record is not read again; a move that landed is.
{
  const real = { fights: api.recorderFights, history: api.recorderHistory };
  // The test above leaves an ask behind that lands later: let it land first.
  await new Promise((r) => {
    setTimeout(r, 0);
  });
  let moves = 2;
  let reads = 0;
  api.recorderFights = async () => [{ index: 0, started_ms: 1000, moves }] as never;
  api.recorderHistory = async (_f, from = 0) => {
    reads += 1;
    return Array.from({ length: moves }, (_, i) => row(i)).filter((e) => e.index >= from);
  };
  playAheadStore.reset();
  playAheadStore.show(
    { key: "k", fight: 1000, moves: 1, plan: null, planKey: "reads", reach: 0 },
    { ...data(5, "end"), rows: [row(1), row(2), row(3)] },
  );
  const want = { planKey: "reads", reach: 0 };
  ok((await standingFor(want)).data != null, "the held answer stands after the move it said");
  ok((await standingFor(want)).data != null, "and still stands on the second ask of the turn");
  ok(reads === 1, `the move list is read once for one record, read ${reads} times`);
  moves = 3;
  await standingFor(want);
  ok(reads === 2, "a move that landed is read");
  await standingFor(want, { landed: true });
  ok(reads === 3, "a reader of the landed moves always reads the open window");
  api.recorderFights = real.fights;
  api.recorderHistory = real.history;
  playAheadStore.reset();
}

// A TRUSTED COPY IS FOLLOWED LIVE: the rollout shown as the plan's answer is
// what `playedAheadTurn` plays on turn 1 (src/planDrive.ts), found by plan
// key — the line asked or only shown makes no difference.
{
  const realFights = api.recorderFights;
  api.recorderFights = async () => [{ index: 0, started_ms: 1000, moves: 0 }] as never;
  playAheadStore.reset();
  const team = {
    id: "t1",
    plan: [],
    named: [],
    battleGoal: {
      during: [],
      atEnd: [],
      otherwise: "accept",
      retry: { max: null, then: "accept" },
    },
  } as never;
  const planKey = planKeyOf("t1", teamPlanOf(team), team);
  const pick = { skillTypeId: 12 } as never;
  const copy = {
    ...data(1, "end"),
    rows: [row(0, 12)],
    chosenBy: { 0: { skillPriorities: [], pick, turn: 1 } },
  } as unknown as ShadowRollout;
  playAheadStore.show(
    {
      key: "x|line1",
      fight: 1000,
      moves: 0,
      reach: 0,
      planKey,
      plan: null,
      aim: null,
      by: "run",
    } as never,
    copy,
  );
  const m = await playedAheadTurn(
    "t1",
    team,
    { id: 1, owner_id: 0 } as never,
    { current_turn: 1 } as never,
  );
  ok(m?.pick === pick, "the shown copy's move is the live turn's");
  api.recorderFights = realFights;
  playAheadStore.reset();
}
