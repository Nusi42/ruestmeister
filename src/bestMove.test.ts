/**
 * The BEST step's ranking (`src/bestMove.ts`): which board every move is
 * judged on, what wins a tie, and where a refused move goes.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { api, type AppConfig, type BattleSkill, type BattleSnapshot, type BattleUnit } from "./api";
import type { Board, Side } from "./boardModel";
import {
  bestMove,
  damageBound,
  damageWindow,
  dealtIn,
  expectedWorth,
  followOf,
  followReach,
  foundOrder,
  lineAhead,
  lineTree,
  type TreeStep,
  liveRows,
  keepAhead,
  takeAhead,
  type BestAnswer,
  turnBudgetMs,
  CLOCK_MARGIN_MS,
  rankDamage,
  rankFound,
  sooner,
  turnTryOrder,
  turnDue,
  clockedSearch,
  type DamageSearch,
  rankMoves,
  battleClock,
  bossClock,
  projectedWorth,
  paceWorth,
  timedLevel,
  searchChain,
  type Guide,
  battleProgressOf,
  type Move,
  type MoveOutcome,
} from "./bestMove";
import { FEATURES } from "./boardModel";
import { bestLineEnding } from "./playAheadText";
import gameSurface from "./gameSurface";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`bestMove: ${what}`);
}

// The turns list: a loss an unfinished search ran into is never "lost".
{
  const t = ((k: string) => k) as never;
  const word = (won: boolean | null, open?: true) =>
    bestLineEnding(t, { won, ...(open && { open }) }, 9)?.word;
  ok(word(false, true) === "battle.endWordUndecided", "an unfinished search is undecided");
  ok(word(null, true) === "battle.endWordUndecided", "also where its line saw no end");
  ok(word(false) === "battle.endWordLost", "a finished one says lost");
  ok(word(true) === "battle.endWordWon", "a win is a win");
}

const side = (hp: number): Side => ({ alive: 1, hp, tm: 0, buffs: 0, debuffs: 0, cc: 0, ready: 0 });
const board = (theirHp: number): Board => ({ ours: side(1), theirs: side(theirHp), round: 1 });
// Only enemy HP counts: less is better.
const model = {
  w: Object.fromEntries(FEATURES.map((f) => [f, f === "theirs.hp" ? -1 : 0])) as never,
};
const skill = (type_id: number, max_cooldown: number) => ({ type_id, max_cooldown }) as BattleSkill;
const target = { id: 5, owner_id: 2 } as BattleUnit;
const move = (s: BattleSkill, liveIndex: number): Move => ({ skill: s, liveIndex, target });
const outcome = (
  short: Board | null,
  long: Board | null,
  stop: MoveOutcome["stop"] = "budget",
  won: boolean | null = null,
): MoveOutcome => ({
  pick: { skillTypeId: 0, targetId: 5, targetOwnerId: 2 },
  rows: [],
  short,
  long,
  stop,
  won,
});

const a1 = skill(11, 0);
const a2 = skill(12, 3);
const a3 = skill(13, 5);

// Judged where each window ended.
{
  const r = rankMoves(
    [move(a1, 0), move(a3, 2)],
    [outcome(board(0.5), board(0.6)), outcome(board(0.9), board(0.2))],
    model,
  );
  ok(r.best?.skill === a3, "the move that leaves the enemy lowest wins");
}

// A win beats any open board; a loss loses to one.
{
  const r = rankMoves(
    [move(a1, 0), move(a2, 1), move(a3, 2)],
    [
      outcome(board(0.1), board(0.1), "budget"),
      outcome(board(0.9), board(0.9), "end", false),
      outcome(board(0.9), board(0.9), "end", true),
    ],
    model,
  );
  ok(r.best?.skill === a3, "the win first");
  ok(r.moves[2]!.skill === a2, "the loss last");
}

// Equal boards: the shorter cooldown is played, the big skill kept.
{
  const r = rankMoves(
    [move(a3, 2), move(a2, 1)],
    [outcome(board(0.4), board(0.4)), outcome(board(0.4), board(0.4))],
    model,
  );
  ok(r.best?.skill === a2, "the cheaper of two equal moves");
}

// A move the game refused is never picked, and comes last.
{
  const r = rankMoves(
    [move(a3, 2), move(a1, 0)],
    [outcome(null, null, "refused"), outcome(board(0.8), board(0.8))],
    model,
  );
  ok(r.best?.skill === a1 && r.moves[1]!.value == null, "refused last, never best");
}

// Two moves that both end the battle: the sooner one, whatever its cooldown.
{
  const quick = { ...outcome(board(0), board(0), "end", true), rows: [{}, {}] as never };
  const slow = { ...outcome(board(0), board(0), "end", true), rows: [{}, {}, {}, {}] as never };
  const r = rankMoves([move(a1, 0), move(a3, 2)], [slow, quick], model);
  ok(r.best?.skill === a3, "the battle won sooner wins the tie");
}

// Two wins: the sooner one, whatever the board it ends on.
{
  const quick = { ...outcome(board(0.9), board(0.9), "end", true), rows: [{}, {}] as never };
  const slow = { ...outcome(board(0.1), board(0.1), "end", true), rows: [{}, {}, {}] as never };
  const r = rankMoves([move(a1, 0), move(a3, 2)], [slow, quick], model);
  ok(r.best?.skill === a3, "the sooner win first");
}

// A win that ends the battle at a stroke leaves no board to read: still the
// fastest win, never "not judged".
{
  const stroke = { ...outcome(null, null, "end", true), rows: [{}] as never };
  const slow = { ...outcome(board(0.9), board(0.9), "end", true), rows: [{}, {}, {}] as never };
  const r = rankMoves([move(a1, 0), move(a3, 2)], [slow, stroke], model);
  ok(r.best?.skill === a3, "a win with no board left is still judged, and first");
}

// AIMING FOR DAMAGE: the window's damage, plus what is still to come.
{
  const OURS = 1;
  const ACTOR = { id: 1, owner_id: OURS };
  // One row of ours dealing `dealt`; `hp` our HP share where the window ended.
  const hit = (dealt: number, hp: number, won: boolean | null = null): MoveOutcome => ({
    ...outcome(
      null,
      { ours: side(hp), theirs: side(1), round: 1 },
      won == null ? "turns" : "end",
      won,
    ),
    rows: [
      { actorId: 1, actorOwnerId: OURS, credits: [{ ownerId: OURS, id: 1, dealt, healed: 0 }] },
    ] as never,
  });
  const more = rankDamage([move(a1, 0), move(a3, 2)], [hit(100, 1), hit(200, 1)], ACTOR, 3, 1);
  ok(more.best?.skill === a3, "the move that deals more is first");
  ok(
    more.best?.value === 200 + 200 * 3 * 0.9,
    "worth: the window's damage and three turns more of it, one turn later",
  );
  // The same damage, but one window leaves our side at half its HP.
  const alive = rankDamage([move(a1, 0), move(a3, 2)], [hit(100, 0.5), hit(100, 1)], ACTOR, 3, 1);
  ok(alive.best?.skill === a3, "the move that leaves us healthier deals more to come");
  // With what follows not counted, only the window's damage is.
  const now = rankDamage([move(a1, 0), move(a3, 2)], [hit(100, 0.5), hit(100, 1)], ACTOR, 3, 0);
  ok(now.best?.skill === a1, "equal damage, nothing to come: the shorter cooldown");
  // The same window, but its dealer is being eaten where it ended.
  const eaten = { ...hit(200, 1), gone: [1] };
  const kept = rankDamage([move(a1, 0), move(a3, 2)], [eaten, hit(100, 1)], ACTOR, 3, 1);
  ok(kept.best?.skill === a3, "a champion being eaten deals nothing still to come");
  // A battle lost counts only what it dealt.
  const lost = rankDamage(
    [move(a1, 0), move(a3, 2)],
    [hit(300, 1, false), hit(150, 1)],
    ACTOR,
    3,
    1,
  );
  ok(lost.best?.skill === a3, "a window that loses the battle gets nothing to come");
  // The same damage a turn of hers later is worth less: holding a skill
  // back costs something (live Hydra).
  const own = { actorId: 1, actorOwnerId: OURS, credits: [] };
  const later = {
    ...hit(0, 1),
    rows: [own, { ...own, credits: [{ ownerId: OURS, id: 1, dealt: 500, healed: 0 }] }] as never,
  };
  const first = {
    ...hit(0, 1),
    rows: [{ ...own, credits: [{ ownerId: OURS, id: 1, dealt: 500, healed: 0 }] }, own] as never,
  };
  const soon = rankDamage([move(a1, 0), move(a3, 2)], [later, first], ACTOR, 3, 0);
  ok(soon.best?.skill === a3, "the damage landing sooner is worth more");
  // Aiming for trials: a window that landed one beats any damage.
  const trial = { ...hit(10, 1), rows: [{ ...hit(10, 1).rows[0], trialsDone: [7] }] as never };
  const tr = rankDamage([move(a1, 0), move(a3, 2)], [hit(5000, 1), trial], ACTOR, 3, 1, true);
  ok(tr.best?.skill === a3, "a trial landed comes before any damage");
  const dm = rankDamage([move(a1, 0), move(a3, 2)], [hit(5000, 1), trial], ACTOR, 3, 1);
  ok(dm.best?.skill === a1, "aiming for damage, a trial counts nothing");
}

// A try the time cut short of its window makes no fair match: no move is
// best and the game's Auto plays.
{
  const OURS = 1;
  const ACTOR = { id: 1, owner_id: OURS };
  const row = {
    actorId: 1,
    actorOwnerId: OURS,
    credits: [{ ownerId: OURS, id: 1, dealt: 9, healed: 0 }],
  };
  const cut = { ...outcome(null, board(1), "budget"), rows: [row] as never };
  const whole = { ...outcome(null, board(1), "turns"), rows: [row, row] as never };
  const r = rankDamage([move(a1, 0), move(a3, 2)], [whole, cut], ACTOR, 3, 1);
  ok(r.best === null, "one try cut short: the game's Auto plays");
  ok(r.moves.length === 2, "the moves tried still show");
  const s = rankDamage([move(a1, 0), move(a3, 2)], [whole, whole], ACTOR, 3, 1);
  ok(s.best !== null, "every try saw its window: BEST answers");
}

// The damage window: the longest cooldown and the extra turns, or twice it.
{
  const kit = { skills: [skill(1, 0), skill(2, 3), skill(3, 4)] } as BattleUnit;
  ok(damageWindow(kit, 2) === 6, "a 4-turn cooldown and two turns of room");
  ok(damageWindow(kit, 0) === 8, "0: twice the longest cooldown");
  ok(
    damageWindow({ skills: [skill(1, 0)] } as BattleUnit, 1) === 2,
    "an A1 alone: one turn and one",
  );
}

// The Abyss Devourer's 10 s turn clock cuts the time per turn; a
// dungeon takes the Settings' time whole.
{
  const m = { pve_budget_ms: 30_000 } as AppConfig["battle_model"];
  const abyss = 16019003; // LiveBoss, Hard
  const dragon = 2069001; // Dragon's Lair, stage 1
  ok(turnBudgetMs(abyss, "win", m) === 10_000 - CLOCK_MARGIN_MS, "the Abyss Devourer is cut");
  ok(turnBudgetMs(dragon, "win", m) === 30_000, "a dungeon takes the Settings' time");
  ok(
    turnBudgetMs(abyss, "win", { ...m, pve_budget_ms: 3_000 }) === 3_000,
    "a shorter time per turn stands at the Abyss Devourer",
  );
}

// A place's fixed turn clock (the Abyss Devourer) counts from when the turn
// was seen and plays only the first level past the time. A place
// without a clock stays exactly as it was.
{
  const abyss = 16019001; // LiveBoss, its first stage
  const dragon = 2069001;
  const s = { minDepth: 4, maxDepth: 8 } as DamageSearch;
  const seen = 1_000;
  const now = 5_000;
  ok(turnDue(true, 8_500, seen, now) === seen + 8_500, "the Abyss clock runs from the turn seen");
  ok(clockedSearch(abyss, s).minDepth === 1, "the Abyss plays one level past the time");
  ok(s.minDepth === 4, "the Settings' search is not changed");
  ok(turnDue(false, 30_000, seen, now) === now + 30_000, "no clock: the time runs from now");
  ok(clockedSearch(dragon, s) === s, "no clock: the Settings' least depth");
}

// Every move lost at the turn cap, or the HP share barely moved: what our
// side dealt decides before the shorter cooldown (an A1 won every tie).
{
  const tie = (sk: BattleSkill, i: number, dealt: number, order: [number, number, number]) => ({
    order,
    dealt,
    j: move(sk, i),
  });
  const lost: [number, number, number] = [0, 1500, 0];
  const tries = [tie(a1, 0, 100, lost), tie(a3, 2, 300, lost)].sort(turnTryOrder);
  ok(tries[0]!.j.skill === a3, "lost alike: the move that dealt more");
  const near: [number, number, number] = [1, 0.5, 2];
  const moved = [tie(a1, 0, 100, near), tie(a3, 2, 300, [1, 0.5 + 1e-9, 2])].sort(turnTryOrder);
  ok(moved[0]!.j.skill === a3, "the HP share barely moved: the move that dealt more");
  const even = [tie(a3, 2, 100, lost), tie(a1, 0, 100, lost)].sort(turnTryOrder);
  ok(even[0]!.j.skill === a1, "dealt alike: the shorter cooldown still");
  const better = [tie(a1, 0, 1e9, [0, 1400, 0]), tie(a3, 2, 1, lost)].sort(turnTryOrder);
  ok(better[0]!.j.skill === a3, "a later loss beats any damage");

  const capped = { won: false, turn: 1500 };
  ok(sooner(capped, capped, 300, 100) > 0, "lines lost alike: the one that dealt more");
  ok(
    sooner({ won: true, turn: 5 }, { won: true, turn: 9 }, 0, 1e9) > 0,
    "the sooner win, whatever dealt",
  );
  ok(sooner(null, null, 300, 100) === 0, "lines the time cut: no damage compared");
}

// Aiming for damage (the Abyss Devourer now does), the line that deals more
// is played, not the A1 with its shorter cooldown.
{
  const r = rankFound(
    [move(a1, 0), move(a3, 2)],
    [
      { worth: 100, end: null, steps: [] },
      { worth: 300, end: null, steps: [] },
    ],
  );
  ok(r.best?.skill === a3, "the damage line beats A1");
}

// A foreseen line is followed whole only where it saw the battle's end: one
// the time cut short is searched again from its middle.
{
  const rows = Array.from({ length: 10 }, () => ({})) as MoveOutcome["rows"];
  ok(followReach({ rows, won: true }) === 10, "a line that won is followed to its last move");
  ok(followReach({ rows, won: false }) === 10, "so is one that saw the loss");
  ok(followReach({ rows, won: null }) === 5, "a line cut short is followed for its first half");
  ok(followReach({ rows: rows.slice(0, 1), won: null }) === 1, "a cut line's one move is played");
}

// How near the end a board is: the HP gone off the enemies the win needs —
// the stage's line-up, never its summoned adds, less what a won line spared —
// plus the waves cleared. A nuke on the boss beats a kill of an add.
{
  const maxHp = gameSurface.battle.statRoles.maxHp;
  const dead = gameSurface.battle.heroState.deadFlag;
  const foe = (type_id: number, hp: number, max: number, status: string[] = []) =>
    ({ type_id, hp, stats: { [maxHp]: max }, status }) as unknown as BattleUnit;
  const snapOf = (units: BattleUnit[], round = 1) =>
    ({
      current_round: round,
      teams: [
        { index: 0, is_player: true, units: [] },
        { index: 1, is_player: false, units },
      ],
    }) as never;
  const BOSS = 1;
  const ADD = 2;
  const enemyTeam = new Set([BOSS]);
  const nuked = snapOf([foe(BOSS, 400, 1000), foe(ADD, 100, 100)]);
  const addKilled = snapOf([foe(BOSS, 1000, 1000), foe(ADD, 0, 100, [dead])]);
  ok(
    Math.abs(battleProgressOf(nuked, enemyTeam, new Set()) - 0.6) < 1e-9,
    "the boss's HP gone, the add ignored",
  );
  ok(battleProgressOf(addKilled, enemyTeam, new Set()) === 0, "an add killed is no step nearer");
  ok(
    Math.abs(battleProgressOf(nuked, null, new Set()) - 0.6 / 1.1) < 1e-9,
    "no line-up: every enemy by its HP",
  );
  ok(
    battleProgressOf(nuked, enemyTeam, new Set([BOSS])) === 0,
    "a spared boss leaves the rest to count",
  );
  ok(
    battleProgressOf(snapOf([foe(BOSS, 1000, 1000)], 2), enemyTeam, new Set()) === 1,
    "a wave cleared counts one",
  );
}

// The line shown while BEST plays: what landed as said drops off its front;
// a move it did not say, or another battle, shows none.
{
  const mv = (index: number, actorId: number) =>
    ({
      index,
      turn: index,
      actorOwnerId: 0,
      actorId,
      skillTypeId: 1,
      targetTypeId: 9,
      exact: true,
    }) as MoveOutcome["rows"][number];
  const line = { started: 7, from: 5, rows: [mv(5, 1), mv(6, 2), mv(7, 3)], won: true };
  const before = [mv(3, 3), mv(4, 3)];
  ok(lineAhead(line, 7, before)?.length === 3, "nothing landed yet: the whole line");
  ok(lineAhead(line, 7, [...before, mv(5, 1)])?.[0]?.actorId === 2, "a move as said drops off");
  ok(lineAhead(line, 7, [...before, mv(5, 2)]) === null, "a move it did not say: no line");
  ok(lineAhead(line, 8, before) === null, "another battle: no line");
  const diffRow = { ...mv(6, 4), exact: false };
  ok(
    lineAhead(line, 7, [...before, mv(5, 1), diffRow])?.[0]?.actorId === 2,
    "a row read off a snapshot diff is no move of the line",
  );
  // A line of our casts only (the line search plays the enemy quick): the
  // enemy's moves in between are not compared.
  const enemy = { ...mv(6, 9), actorOwnerId: 1 };
  const ours = { ...line, rows: [mv(5, 1), mv(7, 2)], ours: 0 };
  ok(
    lineAhead(ours, 7, [...before, mv(5, 1), enemy])?.[0]?.actorId === 2,
    "the enemy's move passes",
  );
}

// Aiming for damage, only our side's damage counts and a trial outweighs it;
// of two lines, a win comes first (the sooner), then the most worth.
{
  const OURS = 1;
  const row = (turn: number | null, dealt: number, ownerId = OURS, trialsDone?: number[]) =>
    ({
      turn,
      actorId: 1,
      actorOwnerId: ownerId,
      credits: [{ ownerId, id: 1, dealt, healed: 0 }],
      ...(trialsDone && { trialsDone }),
    }) as never;
  const rows = [row(null, 1), row(3, 10), row(4, 100, 2), row(5, 1000)];
  ok(dealtIn(rows, OURS, false) === 1011, "our side's damage, the enemy's left out");
  ok(
    dealtIn([row(3, 1e9), row(4, 0, OURS, [7])], OURS, true) >
      dealtIn([row(3, 1e10), row(4, 0)], OURS, true),
    "a trial landed outweighs any damage",
  );
  ok(dealtIn([row(4, 0, OURS, [7])], OURS, false) === 0, "trials count only aiming for them");
  const found = (worth: number, won: boolean | null = null, turn = 0) => ({
    worth,
    end: won == null ? null : { won, turn },
  });
  ok(foundOrder(found(1, true, 9), found(1e9)) > 0, "a win beats any damage");
  ok(foundOrder(found(1, true, 5), found(1, true, 9)) > 0, "the sooner win first");
  ok(foundOrder(found(200), found(100, false, 3)) > 0, "else the most worth");
  ok(foundOrder(found(300, false, 3), found(100)) > 0, "a loss is worth what it dealt");
}

// A line is cut where even its best case cannot beat the best line found:
// every cast left dealing the most one cast has dealt, plus the most a leaf
// added, scaled by the slack.
{
  ok(damageBound(100, 2, 50, 0, 1) === 200, "two casts of the most seen");
  ok(damageBound(100, 2, 50, 30, 1) === 230, "plus the most a leaf added");
  ok(damageBound(100, 2, 50, 30, 2) === 360, "the slack scales what is still to come");
  ok(damageBound(100, 0, 50, 0, 1) === 100, "no cast left: what it dealt");
}

// A line is worth what it is expected to deal by the battle's end: its
// damage per battle turn for every turn the cap has left while the team
// stands, only what it dealt where the team fell.
{
  ok(expectedWorth(100, 10, 1000, false) === 10000, "100 in 10 turns, 1000 left: 10 a turn");
  ok(
    expectedWorth(100, 10, 1000, false) > expectedWorth(110, 12, 1000, false),
    "fewer battle turns for nearly as much wins",
  );
  ok(expectedWorth(500, 10, 1000, true) === 500, "a team that fell deals no more");
  ok(
    expectedWorth(500, 10, 1000, true) < expectedWorth(100, 10, 1000, false),
    "a line that keeps the team beats a bigger one that loses it",
  );
  ok(expectedWorth(50, 0, 1000, false) === 50000, "no battle turn used counts as one");
}

// A recorded search answers from the level the timed one would have kept.
{
  const s = { minDepth: 2, maxDepth: Infinity };
  const at = timedLevel(1, 50, 10, s);
  ok(at.kept && at.more, "a level up to the least depth is kept past the deadline and goes on");
  ok(!timedLevel(2, 50, 10, s).more, "past the deadline at the least depth, no level after it");
  ok(timedLevel(2, 50, 10, s).kept, "the least depth itself is kept past the deadline");
  ok(
    timedLevel(3, 9, 10, s).kept && timedLevel(3, 9, 10, s).more,
    "a deeper level in time is kept",
  );
  ok(!timedLevel(3, 10, 10, s).kept, "a deeper level ending at the deadline is dropped");
  ok(!timedLevel(3, 1, 10, { minDepth: 1, maxDepth: 3 }).more, "the most depth ends it");
  ok(
    !timedLevel(4, 1, 10, { minDepth: 1, maxDepth: 3 }).kept,
    "past the most depth nothing is kept",
  );
}

// The battle's clock counts turn meter: two lines that
// dealt 10k in the same turns differ by the bar they left the boss.
{
  const unit = (owner: number, tm: number, hp: number, turns = 0) =>
    ({
      id: owner * 10,
      owner_id: owner,
      hp,
      turn_meter: tm,
      turn_count: turns,
      status: [],
      effects: [],
      max_hp: hp,
    }) as unknown as BattleUnit;
  const board = (turn: number, ours: number, boss: number, bossTurns = 0) =>
    ({
      current_turn: turn,
      teams: [
        { index: 0, is_player: true, units: [unit(1, ours, 100)] },
        { index: 1, is_player: false, units: [unit(2, boss, 1e6, bossTurns)] },
      ],
    }) as unknown as Parameters<typeof battleClock>[0];
  const start = board(100, 0, 0);
  const drained = board(110, 0, 30);
  const not = board(110, 0, 50);
  ok(battleClock(not) - battleClock(drained) > 0.19, "the boss's bar is battle time");
  const worth = (end: typeof start) =>
    projectedWorth(
      10_000,
      [{ used: battleClock(end) - battleClock(start), left: 1500 - battleClock(start) }],
      false,
    );
  ok(worth(drained) > worth(not), "the same damage in less battle time is worth more");
  ok(bossClock(board(0, 0, 50, 3)) === 3.5, "the boss's clock: its turns and its bar");
  // Whichever clock ends the battle first.
  const both = projectedWorth(
    1000,
    [
      { used: 10, left: 1400 },
      { used: 1, left: 20 },
    ],
    false,
  );
  ok(both === 20_000, "the boss's 20 turns left end it before the 1400 of all units");
  ok(
    projectedWorth(
      1000,
      [
        { used: 10, left: 1400 },
        { used: 0, left: 20 },
      ],
      false,
    ) === 140_000,
    "a clock the line did not move is no limit",
  );
  ok(
    projectedWorth(1000, [{ used: 10, left: 1400 }], true) === 1000,
    "a lost line is what it dealt",
  );
}

// Against the team's pace: the same damage in less
// battle time is worth that time at the pace; a fall loses the whole rest.
{
  const rest = 150_000 * 1400; // 150k a battle turn, 1400 turns left
  const slow = paceWorth(10_000, [{ used: 10.5, left: 1400 }], false, rest);
  const fast = paceWorth(10_000, [{ used: 10.3, left: 1400 }], false, rest);
  ok(Math.round(fast - slow) === 30_000, "0.2 battle turns saved is worth 30k at 150k a turn");
  ok(
    paceWorth(10_000, [{ used: 10, left: 1400 }], true, rest) === 10_000 - rest,
    "a fall loses the rest",
  );
  // A setup cast: no damage now, the same time — loses only that time.
  const setup = paceWorth(0, [{ used: 1, left: 1400 }], false, rest);
  ok(setup === -150_000, "a cast that dealt nothing costs its time at the pace");
  // The boss's clock ends it first where the line burns it faster.
  const boss = paceWorth(
    0,
    [
      { used: 1, left: 1400 },
      { used: 1, left: 20 },
    ],
    false,
    rest,
  );
  ok(boss === -rest / 20, "the clock used up the most decides the share");
}

// A recorded search to win (`lineTree`): lines merge where they share their
// first casts; an inner cast ends as its best line does, a loss below a line
// that saw no end.
{
  const step = (unitId: number, skill: number, dealt: number): TreeStep => ({
    turn: 1,
    unitId,
    ownerId: 1,
    pick: { skillTypeId: skill, targetId: 9, targetOwnerId: 2 },
    rows: [{ credits: [{ ownerId: 1, id: unitId, dealt, healed: 0 }] } as never],
    cast: {
      actor: { typeId: unitId, name: "", enemy: false, id: unitId, ownerId: 1 },
      skill: { id: skill, slot: null, name: null },
      target: null,
      turn: 1,
    },
  });
  const tree = lineTree(1);
  tree.add([step(1, 10, 5), step(2, 20, 5)], { won: false, turn: 9 }, { k: "end" });
  tree.add([step(1, 10, 5), step(2, 21, 1)], null, { k: "time" });
  tree.add([step(1, 11, 7)], { won: true, turn: 6 }, { k: "end" });
  const { roots, chosen, casts } = tree.done(step(1, 11, 0));
  ok(casts === 4 && roots.length === 2, "shared first casts merge");
  ok(chosen === 1, "the move played is marked");
  const a = roots[0]!;
  ok(a.state === "inner" && a.kids!.length === 2, "a cast played on is inner");
  ok(a.worth === 6 && a.won == null, "a loss ranks below a line cut by the time");
  ok(roots[1]!.won === true && roots[1]!.endTurn === 6, "a win keeps its turn");
}

// Casts per search from the line's end: a line 10
// deep, 3 from the end, plays 7; never fewer than 1 nor more than the line.
{
  ok(followOf(10, { follow: 3, followFromEnd: true }) === 7, "3 from the end of 10 plays 7");
  ok(followOf(2, { follow: 3, followFromEnd: true }) === 1, "at least 1");
  ok(followOf(10, { follow: 0, followFromEnd: true }) === 10, "0 from the end plays all");
  ok(followOf(2, { follow: 3, followFromEnd: false }) === 2, "no more than the line");
}

// SEARCHED AHEAD: an answer is played at once unless the time cut it.
{
  const unit = { id: 7, owner_id: 1 } as BattleUnit;
  const live = { started: 99, rows: [] };
  const answer = (cut: boolean): BestAnswer => ({
    moves: [],
    best: null,
    aim: "win",
    ...(cut && { cut: true as const }),
  });
  const kept = (cut: boolean) =>
    keepAhead({
      started: 99,
      from: 0,
      rows: [],
      unitId: 7,
      ownerId: 1,
      aim: "win",
      answer: answer(cut),
    });
  kept(true);
  ok(takeAhead(unit, live, "win", 1) === null, "an answer the time cut is searched again");
  const whole = answer(false);
  keepAhead({ started: 99, from: 0, rows: [], unitId: 7, ownerId: 1, aim: "win", answer: whole });
  ok(takeAhead(unit, live, "win", 1) === whole, "a whole answer is played at once");
}
// A battle of three turns of ours with two moves each, won only by the second
// move on the SECOND turn. The greedy step always takes the first one, so every
// first move's line loses: the search goes on and finds the win.
{
  const unit = {
    id: 1,
    owner_id: 1,
    type_id: 1010,
    hp: 10,
    max_hp: 10,
    status: [],
    stats: { Health: 10 },
    base_stats: { Health: 10 },
    effects: [],
    skills: [
      { type_id: 11, max_cooldown: 0, cooldown: 0 },
      { type_id: 12, max_cooldown: 0, cooldown: 0 },
    ],
  } as unknown as BattleUnit;
  const foe = { ...unit, id: 5, owner_id: 2, type_id: 9990, skills: [] } as BattleUnit;
  const boardAt = (turn: number) =>
    ({
      current_turn: turn,
      current_round: 1,
      active_hero_id: 1,
      active_hero_owner_id: 1,
      teams: [
        { is_player: true, owner_id: 1, units: [unit] },
        { is_player: false, owner_id: 2, units: [foe] },
      ],
    }) as unknown as BattleSnapshot;
  let played: number[] = [];
  const marks: number[][] = [];
  const real = { ...api };
  const back = async (_s: number, mark: number) => {
    played = [...marks[mark]!];
    return null;
  };
  const run = async (wins: (path: number[]) => boolean, ms = 10_000) => {
    played = [];
    Object.assign(api, {
      shadowMark: async () => marks.push([...played]) - 1,
      shadowRestore: back,
      shadowRestoreBare: back,
      shadowBoard: async () => board(1),
      shadowAdvance: async (_s: number, pick: { skillTypeId: number }) => {
        played.push(pick.skillTypeId);
        const finished = played.length === 3;
        return {
          rows: [],
          stop: finished ? "end" : "ours",
          finished,
          won: finished ? wins(played) : null,
          turn: played.length + 1,
          snapshot: boardAt(played.length + 1),
        };
      },
    });
    const guide: Guide = {
      aim: "win",
      bossCap: null,
      model,
      waves: 1,
      enemyTeam: null,
      spared: new Set(),
    };
    return searchChain(1, unit, boardAt(1), guide, Date.now() + ms);
  };
  try {
    const found = await run((p) => p[1] === 12);
    ok(found.end?.won === true, "a win behind a later turn is found though every first move lost");
    ok(found.steps[1]?.pick.skillTypeId === 12, "by the other move on that turn");
    const none = await run(() => false);
    ok(none.end?.won === false && none.settled, "no move on any turn wins: the loss stands");
    ok(!(await run(() => false, -1)).settled, "a search out of time settles nothing");
  } finally {
    Object.assign(api, real);
  }
}

// A move the game refused is not tried again that turn: of two, the other is
// left, and one move is played without a search.
{
  const strike = { type_id: 1, name: "Strike", cooldown: 0 } as BattleSkill;
  const on = (id: number, owner_id: number) =>
    ({
      id,
      owner_id,
      type_id: 990010 + id * 10,
      skills: [strike],
      effects: [],
      status: [],
    }) as unknown as BattleUnit;
  const [me, a, b] = [on(1, 0), on(2, 1), on(3, 1)];
  const snap = {
    current_turn: 4,
    teams: [
      { is_player: true, units: [me] },
      { is_player: false, units: [a, b] },
    ],
  } as unknown as BattleSnapshot;
  const real = api.heroKit;
  api.heroKit = async () => [];
  try {
    const kept = await bestMove(me!, snap, null, {
      refused: [{ skillTypeId: 1, targetId: 2, targetOwnerId: 1 }],
    });
    ok(kept?.best?.target.id === 3, "the refused aim is left out, the other is played");
  } finally {
    api.heroKit = real;
  }
}

// THE LIVE BATTLE'S MOVES ARE READ ON, not whole: a search asks every turn of
// ours, and re-reading a 2000-turn Hydra from its first move each time was
// megabytes across the bridge per turn.
{
  const real = { fights: api.recorderFights, history: api.recorderHistory };
  let moves = 3;
  const asked: number[] = [];
  api.recorderFights = async () => [{ index: 0, started_ms: 4242, moves }] as never;
  api.recorderHistory = async (_f, from = 0) => {
    asked.push(from);
    return Array.from({ length: moves }, (_, index) => ({ index }) as never).slice(from);
  };
  try {
    ok((await liveRows())?.rows.length === 3, "the first read has every move");
    moves = 5;
    ok((await liveRows())?.rows.length === 5, "the next read has the new ones too");
    ok(asked[1] === 2, `the next read starts at the last move held, asked ${asked.join(",")}`);
  } finally {
    api.recorderFights = real.fights;
    api.recorderHistory = real.history;
  }
}
