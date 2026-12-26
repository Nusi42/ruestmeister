/**
 * The arena step's memory and choices (`src/arenaLog.ts`, `src/arenaPlan.ts`):
 * the avoid list follows wins and losses, a changed defence is tried again,
 * and the next battle is the best chance — or the weakest defence while
 * nothing is learned.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { ArenaBoard, ArenaEnemy, SavedTeam } from "./api";
import {
  avoidVerdict,
  deleteBefore,
  leaveOut,
  leaveOutBattle,
  leaveOutEnemy,
  clearAvoided,
  decodeArenaLog,
  emptyArenaLog,
  gemsToday,
  recordBattle,
  removeAvoided,
  spendGems,
  type ArenaBattle,
} from "./arenaLog";
import {
  appArenaTeams,
  appTeamNumber,
  arenaLegTeams,
  battleLimitMinutes,
  matchIsQuick,
  gemsForRefill,
  refillTerms,
  sessionClock,
  TAG_TEAM_SESSIONS,
  tagBattleWay,
  tagWayOf,
  learn,
  LEARN_ALL,
  unfieldable,
  weightOf,
  legGemsLeft,
  listMove,
  matchingTeam,
  newArenaStep,
  planBoard,
  sameList,
  retryPick,
  seriesChance,
  exploreLift,
  easeOf,
  rememberedWins,
  savedSides,
  enemyGearFacing,
  enemyGearTypical,
  seriesPlanOf,
  dayOfDate,
  learnFromConfig,
  metaShareOf,
  rememberedWeighed,
  gearRecord,
  type LearnFrom,
} from "./arenaPlan";
import { decodeRoutines, legFor, newArenaRoutineStep, newRoutine } from "./routine";
import {
  chanceOf,
  gearEdge,
  groupRecords,
  kitsFacing,
  learnedOf,
  modelOf,
  NO_KITS,
  kitOfBuild,
  observations,
  recommendTeams,
  regeared,
  regearedIn,
  strongGroups,
  teamMember,
  type Side,
} from "./arenaModel";
import {
  bouts,
  buildProfiles,
  buildsWith,
  builtAlike,
  builtFor,
  gearNeeds,
  champsKey,
  teamKeys,
  teamRows,
  seasonStartMs,
  since,
} from "./arenaStats";
import type { Team } from "./optimizer/model";
import { DAY_MS as DAY } from "./timeUnits";
import { weightedMedian } from "./logistic";

/** A saved team the log knows no champions of, as the model sees it. */
const team = (id: number): Side => ({ members: [teamMember(id)], teamId: id });
/** One arena's model of a log, every battle counting alike. */
const model = (l: ReturnType<typeof emptyArenaLog>, kind: "classic" | "tagTeam" = "classic") =>
  modelOf(l, kind, LEARN_ALL);

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`arenaPlan: ${what}`);
}

const NOW = Date.UTC(2026, 9, 2, 12);
const EVEN = 1 / 2;

const enemy = (
  userId: number,
  teamPower: number,
  champs: number[],
  extra: Partial<ArenaEnemy> = {},
): ArenaEnemy => ({
  row: 0,
  userId,
  name: `E${userId}`,
  teamPower,
  accountPower: teamPower * 20,
  status: "none",
  playable: true,
  teams: [champs],
  ...extra,
});

const battle = (
  enemyId: number,
  won: boolean,
  champs: number[],
  teamId = 101,
  atMs = NOW,
): ArenaBattle => ({
  id: `${enemyId}-${atMs}-${won}`,
  kind: "classic",
  atMs,
  enemyId,
  enemyName: `E${enemyId}`,
  enemyTeams: [champs],
  enemyPower: 100_000,
  enemyAccountPower: 2_000_000,
  teams: [{ id: teamId, name: "T", champs: [] }],
  myPower: 500_000,
  won,
  points: won ? 8 : -8,
  rounds: [],
  chance: null,
  why: null,
  how: "auto",
  fights: [],
  picked: [],
  draft: null,
});

// ── the avoid list follows the battles ──────────────────────────────────────
{
  let log = recordBattle(emptyArenaLog(), battle(7, false, [3560, 1]));
  ok(log.avoided.length === 1 && log.avoided[0]!.losses === 1, "a loss puts the enemy on the list");
  log = recordBattle(log, battle(7, false, [3560, 1]));
  ok(
    log.avoided.length === 1 && log.avoided[0]!.losses === 2,
    "a second loss counts, no second row",
  );
  log = recordBattle(log, battle(7, true, [3560, 1]));
  ok(log.avoided.length === 0, "a win takes them off");
  log = recordBattle(recordBattle(log, battle(8, false, [1])), battle(9, false, [2]));
  ok(removeAvoided(log, "classic", 8).avoided.length === 1, "remove takes one");
  ok(clearAvoided(log, "classic").avoided.length === 0, "clear takes every one of the kind");
  ok(clearAvoided(log, "tagTeam").avoided.length === 2, "clear leaves the other arena alone");
}

// ── a changed defence is tried again ────────────────────────────────────────
{
  const a = recordBattle(emptyArenaLog(), battle(7, false, [3560, 1])).avoided[0]!;
  const rules = { forgetDays: 14 };
  ok(
    avoidVerdict(a, { teams: [[1, 3560]], teamPower: 100_000 }, rules, NOW, 5).k === "avoid",
    "same team, order aside: avoided",
  );
  ok(
    avoidVerdict(a, { teams: [[1, 4000]], teamPower: 100_000 }, rules, NOW, 5).k === "newTeam",
    "a new champion: try again",
  );
  const w = avoidVerdict(a, { teams: [[1, 3560]], teamPower: 90_000 }, rules, NOW, 5);
  ok(w.k === "powerMoved" && w.pct === -10, "10% weaker: try again");
  const up = avoidVerdict(a, { teams: [[1, 3560]], teamPower: 120_000 }, rules, NOW, 5);
  ok(up.k === "powerMoved" && up.pct === 20, "20% stronger: a regear, try again");
  ok(
    avoidVerdict(a, { teams: [[1, 3560]], teamPower: 103_000 }, rules, NOW, 5).k === "avoid",
    "a small drift stays avoided",
  );
  ok(
    avoidVerdict(a, { teams: [[]], teamPower: 100_000 }, rules, NOW, 5).k === "avoid",
    "a hidden defence releases nobody",
  );
  ok(avoidVerdict(a, null, rules, NOW + 15 * DAY, 5).k === "forgotten", "forgotten after the days");
  ok(
    avoidVerdict(a, null, { ...rules, forgetDays: null }, NOW + 400 * DAY, 5).k === "avoid",
    "never forgotten without days",
  );
}

// ── gems are counted per UTC day ────────────────────────────────────────────
{
  let log = spendGems(emptyArenaLog(), "classic", 5, NOW - DAY);
  log = spendGems(log, "classic", 5, NOW);
  log = spendGems(log, "tagTeam", 15, NOW);
  ok(gemsToday(log, NOW) === 20, "today's gems, both arenas");
  ok(gemsToday(log, NOW, "classic") === 5, "today's gems, one arena");
}

// ── the loader keeps what is valid ──────────────────────────────────────────
{
  const d = decodeArenaLog({
    battles: [battle(1, true, [2]), { kind: "nope" }, null],
    avoided: "x",
  });
  ok(d.battles.length === 1 && d.avoided.length === 0, "decode drops bad rows, not the log");
  ok(decodeArenaLog(null).battles.length === 0, "decode of nothing is an empty log");
}

// ── the model ───────────────────────────────────────────────────────────────
{
  const log = emptyArenaLog();
  const fresh = chanceOf(model(log), team(101), [3560], null, null);
  ok(Math.abs(fresh.p - 0.5) < 1e-9 && fresh.n === 0, "nothing learned: an even chance");
  let l = log;
  for (let i = 0; i < 20; i++) l = recordBattle(l, battle(100 + i, i % 5 !== 0, [1, 2]));
  for (let i = 0; i < 10; i++) l = recordBattle(l, battle(200 + i, i < 2, [3560, 1]));
  const st = model(l);
  const easy = chanceOf(st, team(101), [2], null, null);
  const hard = chanceOf(st, team(101), [3560], null, null);
  ok(easy.p > hard.p, "a champion it loses to lowers the chance");
  ok(
    hard.parts.some((p) => p.k === "champ" && p.typeId === 3560 && p.points < 0),
    "the why names the champion",
  );
  const strong = chanceOf(st, team(101), [2], 500_000, 100_000);
  ok(
    strong.parts.some((p) => p.k === "power" && p.points > 0),
    "a weaker enemy raises it",
  );
  ok(Math.abs(seriesChance([0.5, 0.5, 0.5]) - 0.5) < 1e-9, "three coin flips: even series");
  ok(Math.abs(seriesChance([0.71, 0.58, 0.55]) - 0.668) < 0.01, "the dialog's worked example");
  ok(Math.abs(seriesChance([0.9]) - 0.9) < 1e-9, "one battle: its own chance");
}

// ── the board ───────────────────────────────────────────────────────────────
{
  const saved: SavedTeam[] = [
    { id: 101, name: "A", position: 1, heroIds: [1, 2, 3, 4] },
    { id: 102, name: "B", position: 2, heroIds: [5, 6, 7, 8] },
  ];
  const board: ArenaBoard = {
    kind: "classic",
    enemies: [
      enemy(1, 300_000, [10]),
      enemy(2, 120_000, [11]),
      enemy(3, 90_000, [12], { status: "won", playable: false }),
      enemy(4, 900_000, [13]),
    ],
    freeRefresh: false,
    freeRefreshIn: "9m",
    freeRefreshSecs: 540,
    refreshedMs: null,
    refreshGems: 5,
    tokens: 7,
  };
  // One list read twice, and a new one, with and without its time.
  const other = { ...board, enemies: [enemy(5, 100_000, [10]), ...board.enemies.slice(1)] };
  ok(sameList(board, { ...board, enemies: [...board.enemies] }), "no time: the same enemies");
  ok(!sameList(board, other), "no time: another enemy is another list");
  ok(!sameList({ ...board, refreshedMs: 1 }, { ...board, refreshedMs: 2 }), "a new time: new");
  const s = { ...newArenaStep("classic"), teamIds: [101, 102], maxTeamPower: 500_000 };
  const plan = planBoard(s, board, emptyArenaLog(), saved, NOW);
  ok(plan.next?.enemy.userId === 2, "nothing learned: the weakest open defence");
  ok(
    plan.rows[2]!.skip === "won" && plan.rows[3]!.skip === "teamPower",
    "beaten and too strong are skipped",
  );

  // Team A has lost to champion 11 every time: enemy 2 now falls under the line.
  let l = emptyArenaLog();
  for (let i = 0; i < 8; i++) l = recordBattle(l, battle(500 + i, false, [11], 101));
  for (let i = 0; i < 8; i++) l = recordBattle(l, battle(600 + i, false, [11], 102));
  for (let i = 0; i < 8; i++) l = recordBattle(l, battle(700 + i, true, [10], 101));
  const learned = planBoard(s, board, l, saved, NOW);
  ok(learned.rows[1]!.skip === "lowChance", "a sure low chance is held back");
  ok(
    learned.next?.enemy.userId === 1 && learned.next.teamIds[0] === 101,
    "the best chance plays, with its best team",
  );

  // One battle Play starts from Chances: that enemy alone, even a weaker pick.
  const one = planBoard({ ...s, only: 1 }, board, emptyArenaLog(), saved, NOW);
  ok(
    one.next?.enemy.userId === 1 && one.rows[1]!.skip === "notPicked",
    "only the enemy named plays",
  );

  const avoided = recordBattle(emptyArenaLog(), { ...battle(2, false, [11]), enemyPower: 120_000 });
  ok(
    planBoard(s, board, avoided, saved, NOW).rows[1]!.skip === "avoided",
    "a lost-to enemy is avoided",
  );
  ok(
    planBoard({ ...s, avoid: { ...s.avoid, on: false } }, board, avoided, saved, NOW).rows[1]!
      .skip == null,
    "avoiding off plays them",
  );

  // Nothing worth a battle: what to do with the list.
  const none = planBoard({ ...s, maxTeamPower: 1 }, board, emptyArenaLog(), saved, NOW);
  ok(
    listMove(s, board, none, emptyArenaLog(), 100, NOW).k === "wait",
    "not free yet, no buying: wait",
  );
  ok(
    listMove({ ...s, newList: { ...s.newList, buy: true } }, board, none, emptyArenaLog(), 100, NOW)
      .k === "buy",
    "buying ticked: buy",
  );
  ok(
    listMove({ ...s, newList: { ...s.newList, buy: true } }, board, none, emptyArenaLog(), 3, NOW)
      .k === "wait",
    "over the routine's gems: wait",
  );
  ok(
    listMove(s, { ...board, freeRefresh: true }, none, emptyArenaLog(), 0, NOW).k === "free",
    "free: take it",
  );
}

// ── Tag Team: three teams that share no champion ────────────────────────────
{
  const saved: SavedTeam[] = [
    { id: 1, name: "A", position: 1, heroIds: [1, 2, 3, 4] },
    { id: 2, name: "B", position: 2, heroIds: [4, 5, 6, 7] },
    { id: 3, name: "C", position: 3, heroIds: [8, 9, 10, 11] },
    { id: 4, name: "D", position: 4, heroIds: [12, 13, 14, 15] },
  ];
  const board: ArenaBoard = {
    kind: "tagTeam",
    enemies: [{ ...enemy(1, 2_000_000, []), teams: [[20], [21], [22]] }],
    freeRefresh: false,
    freeRefreshIn: "",
    freeRefreshSecs: null,
    refreshedMs: null,
    refreshGems: 15,
    tokens: 5,
  };
  const s = { ...newArenaStep("tagTeam"), teamIds: [1, 2, 3, 4] };
  const p = planBoard(s, board, emptyArenaLog(), saved, NOW).next;
  ok(p != null && p.teamIds.length === 3, "three teams for a series");
  ok(
    !(p!.teamIds.includes(1) && p!.teamIds.includes(2)),
    "A and B share a champion: never together",
  );
  const clashed = planBoard(
    s,
    board,
    emptyArenaLog(),
    saved,
    NOW,
    (ids) => ids.includes(1) && ids.includes(3),
  ).next;
  ok(
    clashed != null && !(clashed.teamIds.includes(1) && clashed.teamIds.includes(3)),
    "a gear clash keeps two apart",
  );
}

// ── Tag Team learns each battle, not the series ─────────────────────────────
{
  // Won-won-lost: a won series, but team 3 LOST its battle.
  const b: ArenaBattle = {
    ...battle(1, true, []),
    kind: "tagTeam",
    enemyTeams: [[20], [21], [22]],
    teams: [
      { id: 1, name: "A", champs: [] },
      { id: 2, name: "B", champs: [] },
      { id: 3, name: "C", champs: [] },
    ],
    rounds: [true, true, false],
  };
  let l = emptyArenaLog();
  for (let i = 0; i < 6; i++) l = recordBattle(l, { ...b, id: String(i), enemyId: 50 + i });
  const st = learn(l, "tagTeam");
  ok(st.get(1)!.w === 6 && st.get(3)!.w === 0, "team 3 lost every battle of a won series");
  ok(chanceOf(model(l, "tagTeam"), team(3), [22], null, null).p < 0.3, "and its chance says so");
  ok(l.avoided.length === 0, "a won series avoids nobody");
}

{
  // The Avoided tab judges by the leg that meets the enemy next: the shown
  // routine's first leg of that arena that is on, before any other routine's.
  const leg = (kind: "classic" | "tagTeam", forgetDays: number, skipped = false) => ({
    ...newArenaRoutineStep(kind),
    skipped,
    avoid: { on: true, forgetDays },
  });
  const a = { ...newRoutine("A"), steps: [leg("classic", 10)] };
  const b = { ...newRoutine("B"), steps: [leg("classic", 30, true), leg("classic", 20)] };
  const rs = { list: [a, b], currentId: b.id };
  ok(
    legFor(rs, "classic")?.step.avoid.forgetDays === 20,
    "the shown routine, its first leg that is on",
  );
  ok(legFor({ ...rs, currentId: a.id }, "classic")?.routine.id === a.id, "the shown one first");
  ok(legFor(rs, "tagTeam") === null, "no routine plays Tag Team");
}

// ── smarter picks: what all teams learned, a turn for the untried, retries ──
{
  const saved: SavedTeam[] = [
    { id: 101, name: "A", position: 1, heroIds: [1, 2, 3, 4] },
    { id: 102, name: "B", position: 2, heroIds: [5, 6, 7, 8] },
    { id: 103, name: "C", position: 3, heroIds: [9, 10, 11, 12] },
  ];
  const e = enemy(99, 500_000, [3560]);
  const board: ArenaBoard = {
    kind: "classic",
    enemies: [e],
    freeRefresh: false,
    freeRefreshIn: "",
    freeRefreshSecs: null,
    refreshedMs: null,
    refreshGems: 5,
    tokens: 5,
  };
  const s = { ...newArenaStep("classic"), teamIds: [101, 102, 103], minChance: 0 };

  // A plays well (7 of 10): before, A won every pick for good, as B and C
  // started at an even chance. Now they start where the account stands, and
  // get their turn.
  let good = emptyArenaLog();
  for (let i = 0; i < 10; i++) good = recordBattle(good, battle(1 + i, i < 7, [2], 101));
  ok(planBoard(s, board, good, saved, NOW).next?.teamIds[0] !== 101, "an untried team gets a turn");
  ok(
    exploreLift(0, 0) > exploreLift(3, 0) && exploreLift(3, 0) > exploreLift(15, 0),
    "the turn fades with battles",
  );
  ok(exploreLift(15, 7) > exploreLift(15, 0), "and grows again while a team sits out");
  ok(easeOf(0.5) === 0 && easeOf(0.9) === 1, "spent on easy enemies, never on hard ones");

  // A and B lost to Arbiter (3560) again and again; C never met them, yet
  // its chance against them drops too.
  let l = emptyArenaLog();
  for (let i = 0; i < 6; i++) l = recordBattle(l, battle(100 + i, false, [3560], 101));
  for (let i = 0; i < 6; i++) l = recordBattle(l, battle(200 + i, false, [3560], 102));
  for (let i = 0; i < 6; i++) l = recordBattle(l, battle(300 + i, true, [7], 103));
  const st = model(l);
  const blind = chanceOf(st, team(103), [9999], null, null);
  const told = chanceOf(st, team(103), [3560], null, null);
  ok(told.p < blind.p, "what the other teams learned counts");
  const part = told.parts.find((x) => x.k === "champ");
  ok(part?.k === "champ" && part.n === 0 && part.nAll === 12, "and the why says whose battles");

  // A retry after a loss plays another team — never the avoided enemy's
  // verdict, never the same team while another is left.
  const lost = recordBattle(emptyArenaLog(), battle(9, false, [3560], 101));
  const first = { enemy: e, teamIds: [101], p: EVEN, each: [], lift: 0, remembered: 0 };
  const r1 = retryPick(s, first, [[101]], lost, saved);
  ok(r1 != null && r1.teamIds[0] !== 101, "the retry takes another team");
  const r2 = retryPick(s, first, [[101], [102], [103]], lost, saved);
  ok(r2 != null, "all tried: the best again");
  ok(
    retryPick({ ...s, retryWith: "same" }, first, [[101]], lost, saved)?.teamIds.join() === "101",
    "same: same",
  );

  // A retry is held to the leg's chance line: every
  // team has lost to Arbiter again and again, so no retry is played.
  let hopeless = emptyArenaLog();
  for (const id of [101, 102, 103])
    for (let i = 0; i < 6; i++)
      hopeless = recordBattle(hopeless, battle(id * 10 + i, false, [3560], id));
  const line = { ...s, minChance: 50 };
  ok(retryPick(line, first, [[101]], hopeless, saved) === null, "under the line: no retry");
  ok(
    retryPick({ ...line, retryWith: "same" }, first, [[101]], hopeless, saved) === null,
    "the same team neither",
  );
  ok(retryPick(s, first, [[101]], hopeless, saved) != null, "no line: the retry plays");

  // Tag Team: the retry plays another order.
  const tt: SavedTeam[] = [
    { id: 1, name: "A", position: 1, heroIds: [1] },
    { id: 2, name: "B", position: 2, heroIds: [2] },
    { id: 3, name: "C", position: 3, heroIds: [3] },
  ];
  const te = { ...enemy(5, 900_000, []), teams: [[20], [21], [22]] };
  const ts = { ...newArenaStep("tagTeam"), teamIds: [1, 2, 3], order: "fixed" as const };
  const tfirst = { enemy: te, teamIds: [1, 2, 3], p: EVEN, each: [], lift: 0, remembered: 0 };
  const again = retryPick(ts, tfirst, [[1, 2, 3]], emptyArenaLog(), tt);
  ok(
    again != null &&
      again.teamIds.join() !== "1,2,3" &&
      [...again.teamIds].sort((a, b) => a - b).join() === "1,2,3",
    "fixed: the same three in another order",
  );
}

{
  // A held refill is used only when it runs out within the leg's hours:
  // 7 days unless the leg says otherwise, and null keeps "use any".
  const leg = (extra: object) =>
    decodeRoutines({
      list: [{ id: "r", steps: [{ k: "arena", kind: "classic", ...extra }] }],
    }).list[0]!.steps[0]!;
  const old = leg({});
  ok(old.k === "arena" && old.refillWithinHours === 168, "a leg saved before it: 7 days");
  const any = leg({ refillWithinHours: null });
  ok(any.k === "arena" && any.refillWithinHours === null, "empty: use any");
  const tag = leg({ kind: "tagTeam", maxMinutes: 0, avoid: { forgetDays: null } });
  ok(tag.k === "arena" && tag.maxMinutes === 1, "a limit is at least a minute");
  ok(tag.k === "arena" && tag.avoid.forgetDays === null, "never forget stays never");
  const tagOld = leg({ kind: "tagTeam" });
  ok(tagOld.k === "arena" && tagOld.maxMinutes === 20, "Tag Team's own default limit");
  ok(tagOld.k === "arena" && tagOld.minSessionMinutes === 5, "a leg saved before: 5 minutes");
  const tagWays = leg({ kind: "tagTeam", ways: { "1": "quick", "2": "best", "3": "x" } });
  ok(
    tagWays.k === "arena" && tagWays.ways["1"] === "quick" && !("3" in tagWays.ways),
    "Tag Team keeps quick, junk falls away",
  );
  const classicQuick = leg({ ways: { "1": "quick" } });
  ok(classicQuick.k === "arena" && !("1" in classicQuick.ways), "Classic never stores quick");
}

{
  // A quick match has no limit; the gems left are the leg's or the
  // routine's, whichever is shorter, never below none.
  const s = newArenaStep("tagTeam");
  ok(battleLimitMinutes(s, true) === null, "quick: no limit");
  ok(battleLimitMinutes(s) === 20, "one at a time: the leg's limit");
  // A way per team: quick only when all three are;
  // a team on Quick battle in a match that is not plays Auto, since the
  // app looks for no best move in PvP (`MoveAdvisor`).
  const w = { ...s, ways: { "1": "auto", "3": "plan" } as const };
  ok(tagWayOf(w, 2) === "quick", "a team not named plays quick");
  ok(matchIsQuick(s, [1, 2, 3]), "three on Quick: a quick battle");
  ok(!matchIsQuick(w, [1, 2, 3]), "one not on Quick: one at a time");
  ok(tagBattleWay(w, 2) === "auto", "Quick in such a match plays Auto");
  ok(tagBattleWay(w, 1) === "auto" && tagBattleWay(w, 3) === "plan", "the others their own");
  const log = spendGems(emptyArenaLog(), "tagTeam", 25, NOW);
  ok(legGemsLeft(s, log, 100, NOW) === 5, "the leg's 30 less 25 spent");
  ok(legGemsLeft(s, log, 3, NOW) === 3, "the routine's is shorter");
  ok(legGemsLeft(s, log, -10, NOW) === 0, "never below none");
}

// ── An old meta fades (Settings › Arena) ─────────────
{
  const h = { nowMs: NOW, fadeDays: 21, fromDays: 0 };
  ok(weightOf(NOW, h) === 1, "a battle today counts whole");
  ok(Math.abs(weightOf(NOW - 21 * DAY, h) - 0.5) < 1e-9, "three weeks old counts half");
  ok(weightOf(NOW - 31 * DAY, { ...h, fromDays: 30 }) === 0, "past the learn-from window: nothing");
  ok(weightOf(NOW - 400 * DAY, LEARN_ALL) === 1, "no fade, no window: all count");

  // Old losses to champion 9000 fade; recent wins against them decide.
  let l = emptyArenaLog();
  for (let i = 0; i < 6; i++)
    l = recordBattle(l, battle(300 + i, false, [9000], 101, NOW - 90 * DAY));
  for (let i = 0; i < 3; i++) l = recordBattle(l, battle(400 + i, true, [9000], 101, NOW));
  const faded = learn(l, "classic", h).get(101)!;
  const flat = learn(l, "classic").get(101)!;
  ok(faded.w / faded.n > 0.8 && flat.w / flat.n < 0.4, "the old meta stops deciding");

  // A champion left out is no longer met; the battles still count.
  const out = leaveOut(l, 9000, true);
  ok(!learn(out, "classic").get(101)!.champ.has(9000), "a left-out champion is not met");
  ok(learn(out, "classic").get(101)!.n === 9, "its battles still count");
  ok(leaveOut(out, 9000, false).leftOut.length === 0, "and can be counted again");

  // An enemy left out (by user id) teaches nothing; one battle likewise.
  const lost = l.battles.find((x) => !x.won)!;
  const noEnemy = leaveOutEnemy(l, lost.enemyId, true);
  ok(learn(noEnemy, "classic").get(101)!.n === 8, "the enemy's battle stops counting");
  ok(
    learnedOf(lost, noEnemy, LEARN_ALL).k === "outEnemy",
    "and the battle says why it does not count",
  );
  ok(
    observations(noEnemy, LEARN_ALL).length === observations(l, LEARN_ALL).length - 1,
    "the model drops it too",
  );
  // Live Arena teaches the same model.
  const live = (won: boolean): ArenaBattle => ({
    ...battle(1700, won, [60, 70, 80, 90]),
    id: `live-${won}`,
    kind: "live",
    teams: [{ id: 0, name: "", champs: [1000, 1010, 1020, 1030] }],
  });
  const liveObs = observations(
    { ...emptyArenaLog(), battles: [live(true), live(false)] },
    LEARN_ALL,
  );
  ok(liveObs.length === 2, "a Live Arena win and loss teach");
  ok(
    liveObs.every((o) => o.kind === "live" && o.ours.members.length === 4),
    "as four of ours against four of theirs, under its own baseline",
  );
  ok(leaveOutEnemy(noEnemy, lost.enemyId, false).leftOutEnemies.length === 0, "counted again");
  const noBattle = leaveOutBattle(l, lost.id, true);
  ok(learn(noBattle, "classic").get(101)!.n === 8, "a battle left out stops counting");
  ok(learnedOf(lost, noBattle, LEARN_ALL).k === "outBattle", "it says so");
  ok(learnedOf(lost, l, h).k === "counts", "an old battle still counts, faded");
  ok(learnedOf(lost, l, { ...h, fromDays: 30 }).k === "old", "past Learn from: too old");
  const kept = decodeArenaLog(JSON.parse(JSON.stringify(noBattle)));
  ok(kept.leftOutBattles[0] === lost.id, "a battle left out survives a save");
  ok(decodeArenaLog({}).leftOutEnemies.length === 0, "a log from before starts with none");

  // Deleting before a day takes that arena's older battles only.
  const cut = deleteBefore(l, "classic", NOW - DAY);
  ok(cut.battles.length === 3, `the 6 old battles are gone (left ${cut.battles.length})`);
  ok(deleteBefore(l, "tagTeam", NOW).battles.length === 9, "another arena's cut leaves Classic be");
}

// ── the model learns champions, pairs and defences ──
{
  const withChamps = (b: ArenaBattle, champs: number[]): ArenaBattle => ({
    ...b,
    teams: [{ id: b.teams[0]!.id, name: "T", champs }],
  });
  // Our champions are what is learned: a team never fielded, made of
  // champions that win, starts ahead of one made of champions that lose.
  let l = emptyArenaLog();
  for (let i = 0; i < 8; i++)
    l = recordBattle(l, withChamps(battle(10 + i, true, [50]), [1000, 1010, 1020, 1030]));
  for (let i = 0; i < 8; i++)
    l = recordBattle(l, withChamps(battle(30 + i, false, [50], 102), [2000, 2010, 2020, 2030]));
  const m = model(l);
  const fresh = (members: number[]) => chanceOf(m, { members, teamId: 999 }, [50], null, null).p;
  ok(
    fresh([1000, 1010, 2000, 2010]) > fresh([2000, 2010, 2020, 2030]),
    "champions carry the learning",
  );

  // Losses teach too: attackers who keep beating our defence lower our
  // chance when they defend.
  let d = emptyArenaLog();
  for (let i = 0; i < 10; i++)
    d = {
      ...d,
      defences: [
        ...d.defences,
        {
          kind: "classic",
          atMs: NOW - i,
          enemyId: 70 + i,
          enemyName: "A",
          attackers: [[7700]],
          defence: [[1000, 1010]],
          won: false,
          points: -8,
          rounds: [],
        },
      ],
    };
  const md = model(d);
  const vsBeater = chanceOf(md, team(101), [7700], null, null).p;
  const vsNobody = chanceOf(md, team(101), [7800], null, null).p;
  ok(vsBeater < vsNobody, "who beats our defence is hard to beat");

  // A pair: each of 30 and 31 alone is easy, the two together are not.
  let pr = emptyArenaLog();
  for (let i = 0; i < 12; i++) pr = recordBattle(pr, battle(100 + i, true, [30, 40]));
  for (let i = 0; i < 12; i++) pr = recordBattle(pr, battle(200 + i, true, [31, 41]));
  for (let i = 0; i < 12; i++) pr = recordBattle(pr, battle(300 + i, false, [30, 31]));
  const mp = model(pr);
  const both = chanceOf(mp, team(101), [30, 31], null, null);
  ok(both.p < 0.5, `the two together beat us (p ${both.p.toFixed(2)})`);
  ok(
    both.parts.some((p) => p.k === "pair" && p.points < 0),
    "the why names the pair",
  );
  const pairs = strongGroups(mp, 2, 5, 3);
  ok(pairs[0]?.members.join() === "30,31", "the strongest pair learned is theirs");
  ok(strongGroups(mp, 3, 1, 3).length === 0, "no three fought together here");
  const singles = strongGroups(mp, 1, 5, 99);
  ok(
    singles.length > 0 && singles.every((g) => g.members.length === 1),
    "one champion is a group of one",
  );
}

// ── teams to build, and what their champions wore to win ───────────────────
{
  const won = (i: number, champs: number[], ok: boolean, spd: number): ArenaBattle => ({
    ...battle(900 + i, ok, [50]),
    teams: [{ id: 101, name: "T", champs }],
    fights: [
      {
        key: "",
        turns: 1,
        quick: false,
        units: [],
        builds: champs.map((typeId) => ({
          typeId,
          ally: true,
          heroId: 0,
          stats: { speed: spd, accuracy: 250 },
          // Lifesteal (an effect set) and Speed (a stat set, in the numbers).
          sets: { "9": 4, "4": 2 },
          setSkills: [],
          pieces: [],
          masteries: [],
          level: 60,
          grade: 6,
          empower: 0,
          blessing: 0,
          blessingGrade: 0,
          relic: 0,
          relicRank: 0,
          relicLevel: 0,
          aura: null,
        })),
      },
    ],
  });
  let l = emptyArenaLog();
  for (let i = 0; i < 10; i++) l = recordBattle(l, won(i, [1000, 1010, 1020, 1030], true, 300 + i));
  for (let i = 0; i < 10; i++)
    l = recordBattle(l, won(20 + i, [2000, 2010, 2020, 2030], false, 200 + i));
  const owned = new Set([1000, 1010, 1020, 1030, 2000, 2010, 2020, 2030]);
  const records = (log: typeof l) => groupRecords(observations(log, LEARN_ALL), "classic");
  const noneAlike = () => 0;
  const recs = recommendTeams(records(l), [...owned], noneAlike, 2);
  ok(recs.length === 2, "two teams from eight champions");
  ok(
    recs[0]!.members.every((c) => c < 2000),
    "the winners' four first",
  );
  ok(recs[0]!.battles === 10 && recs[0]!.won === 10, "the winners' record together");
  ok(
    recs[0]!.groups.length === 14 && recs[0]!.groups[0]!.members.length === 3,
    "its threes, pairs and champions, the larger first",
  );
  // Only the fours that fought, and each with ONE champion swapped for one
  // built alike: never four champions who never shared a side.
  ok(
    recommendTeams(records(l), [...owned], noneAlike, 10).every((r) => r.swap == null),
    "nobody built alike: only the fielded fours",
  );
  const alike = (a: number, b: number) => (a === 2010 && b === 1010 ? 0.9 : 0);
  const withSwap = recommendTeams(records(l), [...owned], alike, 10);
  const swapped = withSwap.filter((r) => r.swap);
  ok(
    swapped.length === 1 &&
      swapped[0]!.swap!.out === 2010 &&
      swapped[0]!.swap!.in === 1010 &&
      swapped[0]!.members.join() === "1010,2000,2020,2030",
    "the losers' four with a winner built like the one out",
  );
  ok(swapped[0]!.battles === 0, "a swap has no record of its own as a four");
  // A champion we do not own never comes in, however alike.
  ok(
    recommendTeams(records(l), [2000, 2010, 2020, 2030, 1000, 1020, 1030], alike, 10).every(
      (r) => !r.swap,
    ),
    "a champion we do not own is never swapped in",
  );
  const needs = gearNeeds(l.battles, 1000, 5);
  ok(
    needs?.wins === 10 && needs.stats.some((x) => x.role === "speed" && x.need >= 300),
    "SPD need",
  );
  ok(needs?.sets[0]?.[0] === 9, "the effect set the wins wore");
  ok(!needs?.sets.some(([set]) => set === 4), "a stat set is in the stats, not the sets");
  ok(gearNeeds(l.battles, 2000, 5) === null, "no wins, no needs");
  ok(
    needs?.relics.length === 0 && needs.blessings.length === 0,
    "nothing worn, no blessing or relic named",
  );
  // A group's builds come only from the fights its champions shared.
  ok(buildsWith(l.battles, [1000, 1010], true).get(1000)?.length === 10, "together ten times");
  ok(!buildsWith(l.battles, [1000, 2000], true).has(1000), "never on one side, no builds");
  ok(buildsWith(l.battles, [2000], true).get(2000)?.length === 10, "one champion: every build");
  ok(!buildsWith(l.battles, [2000], false).has(2000), "ours are not theirs");
}

// ── OUR COPY is learned apart from the champion ────
{
  // Hard to beat as an enemy, yet our copy loses: the champion's own term
  // rises from the meetings, our copy's falls from our battles.
  let l = emptyArenaLog();
  for (let i = 0; i < 10; i++) l = recordBattle(l, battle(700 + i, false, [7000], 101, NOW - i));
  for (let i = 0; i < 10; i++)
    l = recordBattle(l, {
      ...battle(720 + i, false, [50], 101, NOW - 100 - i),
      teams: [{ id: 101, name: "T", champs: [7000, 1000, 1010, 1020] }],
    });
  const m = model(l);
  ok((m.w.get("s:7000") ?? 0) > 0, "met and lost to: the champion rates high");
  ok((m.w.get("o:7000") ?? 0) < 0, "fielded and lost with: our copy rates low");
}

// ── a group's chance is its own record, never a sum ──
{
  const fought = (i: number, champs: number[], won: boolean): ArenaBattle => ({
    ...battle(800 + i, won, [50], 101, NOW - i),
    teams: [{ id: 101, name: "T", champs }],
  });
  let l = emptyArenaLog();
  // A wins with its team, B with theirs; A and B together lose.
  for (let i = 0; i < 10; i++) l = recordBattle(l, fought(i, [1000, 1100, 1200, 1300], true));
  for (let i = 0; i < 10; i++) l = recordBattle(l, fought(20 + i, [2000, 2100, 2200, 2300], true));
  for (let i = 0; i < 6; i++) l = recordBattle(l, fought(40 + i, [1000, 2000, 3100, 3200], false));
  const book = groupRecords(observations(l, LEARN_ALL), "classic");
  const recordOf = book.of;
  ok(recordOf([1000]).p > 0.5 && recordOf([2000]).p > 0.5, "each wins more than half alone");
  ok(recordOf([1000, 2000]).p < 0.5, "together they lose: their pair's record says so");
  ok(recordOf([1000, 2000, 3100, 3200]).p < 0.5, "and so does the four they lost in");
  const pair = recordOf([1000, 2000]);
  ok(pair.won === 0 && pair.battles === 6, "the pair's plain record");
  ok(book.fours.length === 3, "the fours that fought, each once");
  // A swap shows only where it beats the four it changes.
  const owned = [1000, 2000, 1100, 1200, 1300, 2100, 2200, 2300, 3100, 3200];
  const everyoneAlike = () => 1;
  const recs = recommendTeams(book, owned, everyoneAlike, 30);
  const winners = recordOf([1000, 1100, 1200, 1300]).p;
  ok(
    recs
      .filter(
        (r) => r.swap && r.members.filter((c) => [1000, 1100, 1200, 1300].includes(c)).length === 3,
      )
      .every((r) => r.p > winners),
    "a swap of a listed four shows only where it beats it",
  );
  ok(
    recs.some((r) => r.members.join() === "1000,2000,3100,3200"),
    "a four with its own record is listed, however it did",
  );
  ok(
    recs.every((r, i) => i === 0 || r.p <= recs[i - 1]!.p),
    "listed by chance",
  );
  // Both arenas teach one record: a Tag Team round counts for Classic too.
  const tag = recordBattle(l, { ...fought(60, [1000, 2000, 3100, 3200], true), kind: "tagTeam" });
  ok(
    groupRecords(observations(tag, LEARN_ALL), "classic").of([1000, 2000]).battles === 7,
    "a Tag Team battle joins the Classic record",
  );
}

// ── what a champion is built for, from the builds the log kept
// ────────────────────────────────────────────────────────────────
{
  type Stats = {
    speed: number;
    accuracy: number;
    resistance: number;
    critDamage: number;
    critChance?: number;
  };
  const unit = (typeId: number, s: Stats) => ({
    typeId,
    ally: true,
    heroId: 0,
    stats: { maxHp: 40_000, defence: 3_000, critChance: 1, ...s },
    sets: {},
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: {},
  });
  const fast = { speed: 300, accuracy: 300, resistance: 100, critDamage: 1 };
  const tough = { speed: 180, accuracy: 100, resistance: 600, critDamage: 1 };
  const nuke = { speed: 200, accuracy: 100, resistance: 100, critDamage: 3 };
  // Crits without C.RATE (a skill that always crits): still a nuker.
  const sureCrit = { ...nuke, critChance: 0.3 };
  const fight = (i: number, units: ReturnType<typeof unit>[]): ArenaBattle => ({
    ...battle(950 + i, true, [50]),
    fights: [{ key: "", turns: 1, quick: false, units: [], builds: units }],
  });
  const battles = [0, 1, 2].map((i) =>
    fight(i, [
      unit(1000, fast),
      unit(1010, fast),
      unit(2000, tough),
      unit(3000, nuke),
      unit(4000, sureCrit),
    ]),
  );
  const prof = buildProfiles(battles);
  ok(builtFor(prof.get(1000)!).includes("speed"), "a fast build reads as SPD");
  ok(builtFor(prof.get(2000)!)[0] === "resistance", "a RES build reads as RES first");
  ok(builtFor(prof.get(3000)!)[0] === "crit", "a C.DMG build reads as C.DMG first");
  ok(builtFor(prof.get(4000)!)[0] === "crit", "C.DMG without C.RATE still reads as C.DMG");
  ok(builtAlike(prof.get(1000)!, prof.get(1010)!) > 0.99, "two built the same are alike");
  ok(builtAlike(prof.get(1000)!, prof.get(3000)!) < 0.8, "a speed lead is no nuker");
}

// ── a rematch remembers, and both arenas teach one model
// ────────────────────────────────────────────────────────────────
{
  const ours = [1000, 1010, 1020, 1030];
  const theirs = [60, 70, 80, 90];
  const vs = (i: number, team: number[], won: boolean, kind: "classic" | "tagTeam") => ({
    ...battle(500 + i, won, theirs, 101, NOW - i),
    kind,
    teams: [{ id: 101, name: "T", champs: team }],
    myPower: null,
    rounds: kind === "tagTeam" ? [won] : [],
  });
  // The same two fours, met three times in TAG TEAM: our four won each
  // time. Their four is no pushover — another four of ours lost to it three
  // times, in Tag Team too, so the arena's own baseline cannot explain it —
  // and ours is even against others: what is learned is THIS matchup.
  const other = [2000, 2010, 2020, 2030];
  let l = emptyArenaLog();
  for (let i = 0; i < 3; i++) l = recordBattle(l, vs(i, ours, true, "tagTeam"));
  for (let i = 0; i < 3; i++) l = recordBattle(l, vs(5 + i, other, false, "tagTeam"));
  for (let i = 0; i < 6; i++)
    l = recordBattle(l, {
      ...vs(10 + i, ours, i % 2 === 0, "classic"),
      enemyTeams: [[61, 71, 81, 91]],
    });
  const side = { members: ours, teamId: 101 };
  const classic = chanceOf(model(l, "classic"), side, theirs, null, null);
  const fresh = chanceOf(model(l, "classic"), side, [62, 72, 82, 92], null, null);
  ok(
    classic.p > fresh.p,
    `Tag Team's rematch teaches Classic (${classic.p.toFixed(2)} / ${fresh.p.toFixed(2)})`,
  );
  ok(
    classic.parts.some((p) => p.k === "matchup" && p.points > 0 && p.n === 3),
    "the why names the matchup",
  );
  ok(model(l, "tagTeam").w.size === model(l, "classic").w.size, "one fit, both arenas");
}

// ── gear in the chance (BACKLOG E-arena-1): the same matchup won when faster
// and lost when slower teaches the SPD lead ─────────────────────────────────
{
  const unit = (typeId: number, ally: boolean, speed: number) => ({
    typeId,
    ally,
    heroId: 0,
    stats: { speed, accuracy: 250, resistance: 250 },
    sets: {},
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: null,
  });
  const fought = (i: number, won: boolean, ours: number, theirs: number): ArenaBattle => ({
    ...battle(1200 + i, won, [60, 70]),
    teams: [{ id: 101, name: "T", champs: [1000, 1010] }],
    fights: [
      {
        key: "",
        turns: 1,
        quick: false,
        units: [],
        builds: [
          unit(1000, true, ours),
          unit(1010, true, ours - 20),
          unit(60, false, theirs),
          unit(70, false, theirs - 20),
        ],
      },
    ],
  });
  let l = emptyArenaLog();
  for (let i = 0; i < 10; i++) l = recordBattle(l, fought(i, true, 330, 290));
  for (let i = 0; i < 10; i++) l = recordBattle(l, fought(20 + i, false, 280, 320));
  const m = model(l);
  const side = { members: [1000, 1010], teamId: 101 };
  const g = (ours: number, theirs: number) =>
    gearEdge(
      [{ speed: ours, accuracy: 250, resistance: 250 }],
      [{ speed: theirs, accuracy: 250, resistance: 250 }],
    );
  const faster = chanceOf(m, side, [60, 70], null, null, g(330, 290));
  const slower = chanceOf(m, side, [60, 70], null, null, g(280, 320));
  ok(
    faster.p > slower.p + 0.2,
    `moving first is learned (${faster.p.toFixed(2)} / ${slower.p.toFixed(2)})`,
  );
  ok(
    faster.parts.some((p) => p.k === "gear" && p.term === "spd" && p.points > 0),
    "the why says SPD",
  );
  ok(
    chanceOf(m, side, [60, 70], null, null).parts.every((p) => p.k !== "gear"),
    "unknown gear adds nothing",
  );
}

// ── builds in the chance: the same matchup won while
// our champion wore a blessing at six stars and lost without it teaches the
// blessing — one value for it, the champion's own correction beside it. Held
// a hundred times harder than a champion, so it takes
// many battles to say so ────────────────────────────────────────────────────
{
  const unit = (typeId: number, ally: boolean, blessing: number, blessingGrade: number) => ({
    typeId,
    ally,
    heroId: 0,
    stats: {},
    sets: {},
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing,
    blessingGrade,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: null,
  });
  const fought = (i: number, won: boolean, blessed: boolean): ArenaBattle => ({
    ...battle(1300 + i, won, [60, 70]),
    teams: [{ id: 101, name: "T", champs: [1000, 1010] }],
    fights: [
      {
        key: "",
        turns: 1,
        quick: false,
        units: [],
        builds: [
          unit(1000, true, blessed ? 4201 : 0, blessed ? 6 : 0),
          unit(1010, true, 0, 0),
          unit(60, false, 0, 0),
        ],
      },
    ],
  });
  const few = (n: number) => {
    let x = emptyArenaLog();
    for (let i = 0; i < n; i++) x = recordBattle(x, fought(i, true, true));
    for (let i = 0; i < n; i++) x = recordBattle(x, fought(1000 + i, false, false));
    return model(x);
  };
  const m = few(300);
  const side = { members: [1000, 1010], teamId: 101 };
  const kit = (blessingGrade: number) => ({
    champ: 1000,
    blessing: 4201,
    blessingGrade,
    relic: 0,
    capstones: [],
    sets: [],
  });
  const blessed = chanceOf(m, side, [60, 70], null, null, null, { ours: [kit(6)], theirs: [] });
  const plain = chanceOf(m, side, [60, 70], null, null, null, NO_KITS);
  ok(
    blessed.p > plain.p + 0.1,
    `a blessing that won is learned (${blessed.p.toFixed(2)} / ${plain.p.toFixed(2)})`,
  );
  ok(
    blessed.parts.some((p) => p.k === "builds" && p.ours && p.points > 0),
    "the why says builds",
  );
  ok(m.w.has("k:b4201") && m.w.has("K:1000|b4201"), "a shared value and the champion's own");
  const half = chanceOf(m, side, [60, 70], null, null, null, { ours: [kit(3)], theirs: [] });
  ok(half.p > plain.p && half.p < blessed.p, "fewer red stars, less of it");
  const m10 = few(10);
  const lift10 =
    chanceOf(m10, side, [60, 70], null, null, null, { ours: [kit(6)], theirs: [] }).p -
    chanceOf(m10, side, [60, 70], null, null, null, NO_KITS).p;
  ok(lift10 < 0.05, `ten battles of a blessing say little (${lift10.toFixed(3)})`);
  // Both sides or none: their builds must cover their
  // team — counted in builds, so a champion wearing nothing notable is known.
  const plain60 = unit(60, false, 0, 0);
  ok(kitsFacing([kit(6)], [undefined, undefined]) === NO_KITS, "theirs unknown: no builds");
  ok(kitsFacing([kit(6)], [plain60, undefined]) === NO_KITS, "theirs in part: no builds");
  ok(
    kitsFacing([kit(6)], [plain60, unit(70, false, 0, 0)]).ours.length === 1,
    "theirs whole, nothing notable on: both count",
  );
  // An enemy never met: each champion's gear as she is usually built — the
  // median of her builds on anyone.
  const fast = (speed: number) => ({
    ...unit(60, false, 0, 0),
    stats: { speed, accuracy: 100, resistance: 200 },
  });
  const met = (id: number, speeds: number[]): ArenaBattle => ({
    ...fought(id, true, false),
    enemyId: id,
    fights: [{ key: "", turns: 1, quick: false, units: [], builds: speeds.map(fast) }],
  });
  let seen = emptyArenaLog();
  seen = recordBattle(seen, met(1, [250]));
  seen = recordBattle(seen, met(2, [300]));
  seen = recordBattle(seen, met(3, [280]));
  const typical = enemyGearTypical(seen)([60, 70]);
  ok(typical[0]?.stats.speed === 280, `the median speed met (${typical[0]?.stats.speed})`);
  ok(typical[1] === undefined, "a champion never met stays a hole");
  const classicGear = enemyGearFacing(seen, "classic");
  const as = (userId: number, teamPower = 0) => ({ userId, teamPower });
  ok(classicGear(as(2), [60, 70])[0]?.stats.speed === 280, "every player's champion is filled in");
  ok(enemyGearFacing(seen, "tagTeam")(as(9), [60, 70])[0] === undefined, "Tag Team fills no hole");
}

// ── calibration: a chance says what it held ─────────
{
  // A team that wins three in four, against defences of champions met only
  // a few times each: the fit learns noise about each of them, and the
  // battles it never saw put that right.
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let l = emptyArenaLog();
  for (let i = 0; i < 240; i++) {
    const champs = [100 + Math.floor(rnd() * 60), 200 + Math.floor(rnd() * 60)];
    const won = rnd() < 0.75;
    l = recordBattle(l, {
      ...battle(5000 + i, won, champs, 101, NOW - (240 - i) * 60_000),
      myPower: null,
    });
  }
  const m = model(l);
  ok(m.cal.classic.a < 1, `noise is shrunk (a ${m.cal.classic.a.toFixed(2)})`);
  ok(m.cal.tagTeam.a === 1 && m.cal.tagTeam.b === 0, "an arena with no battles keeps the fit");
  let sum = 0;
  for (const b of l.battles) sum += chanceOf(m, team(101), b.enemyTeams[0]!, null, null).p;
  const mean = sum / l.battles.length;
  const rate = l.battles.filter((b) => b.won).length / l.battles.length;
  ok(
    Math.abs(mean - rate) < 0.05,
    `the chance reads as won (${mean.toFixed(2)} / ${rate.toFixed(2)})`,
  );
  const short = model(recordBattle(emptyArenaLog(), battle(1, true, [1])));
  ok(short.cal.classic.a === 1 && short.cal.classic.b === 0, "a short log keeps the fit");
}

// ── a remembered win: the team that beat this very
// defence plays it again ────────────────────────────────────────────────────
{
  const saved: SavedTeam[] = [
    { id: 101, name: "A", position: 1, heroIds: [1, 2, 3, 4] },
    { id: 102, name: "B", position: 2, heroIds: [5, 6, 7, 8] },
  ];
  const e = enemy(77, 100_000, [40, 41, 42, 43]);
  const board: ArenaBoard = {
    kind: "classic",
    enemies: [e],
    freeRefresh: false,
    freeRefreshIn: "",
    freeRefreshSecs: null,
    refreshedMs: null,
    refreshGems: 5,
    tokens: 5,
  };
  const s = { ...newArenaStep("classic"), teamIds: [101, 102], minChance: 0 };
  // A wins most battles; B beat THIS defence last time.
  let l = emptyArenaLog();
  for (let i = 0; i < 12; i++) l = recordBattle(l, battle(1 + i, i < 9, [50 + i], 101, NOW - DAY));
  for (let i = 0; i < 12; i++)
    l = recordBattle(l, battle(100 + i, i < 7, [80 + i], 102, NOW - DAY));
  const without = planBoard(s, board, l, saved, NOW).next;
  ok(without?.teamIds[0] === 101 && without.remembered === 0, "nothing remembered: A plays");
  const won = recordBattle(l, battle(77, true, [43, 42, 41, 40], 102, NOW - 1000));
  ok(rememberedWins(won, "classic", e).join() === "102", "B is remembered, order aside");
  const again = planBoard(s, board, won, saved, NOW).next;
  ok(again?.teamIds[0] === 102 && again.remembered === 1, "the team that beat them plays again");
  ok(again?.lift === 0, "and no turn is given against a known answer");
  // However poor its chance: B lost nearly everything else, it still plays.
  let poor = emptyArenaLog();
  for (let i = 0; i < 12; i++)
    poor = recordBattle(poor, battle(1 + i, i < 11, [50 + i], 101, NOW - DAY));
  for (let i = 0; i < 12; i++)
    poor = recordBattle(poor, battle(100 + i, i < 1, [80 + i], 102, NOW - DAY));
  poor = recordBattle(poor, battle(77, true, [40, 41, 42, 43], 102, NOW - 1000));
  const still = planBoard(s, board, poor, saved, NOW).next;
  ok(still?.teamIds[0] === 102, "a remembered win outranks any chance");
  const strict = planBoard({ ...s, minChance: 95 }, board, poor, saved, NOW);
  ok(strict.next?.teamIds[0] === 102, "and plays under the chance line");
  const lost = recordBattle(poor, battle(77, false, [40, 41, 42, 43], 102, NOW - 500));
  ok(
    planBoard({ ...s, minChance: 95 }, board, lost, saved, NOW).rows[0]?.skip != null,
    "a loss since: the line holds again",
  );
  // A retry after that loss forgets the win: "next" plays another team,
  // and the chance line holds it like any retry.
  const retry = retryPick({ ...s, retryWith: "next" }, strict.next!, [[102]], lost, saved);
  ok(retry?.teamIds[0] === 101, "the retry after a loss plays the next team");
  ok(retry?.remembered === 0, "and carries no remembered win");
  ok(
    retryPick({ ...s, minChance: 95, retryWith: "next" }, strict.next!, [[102]], lost, saved) ===
      null,
    "under the line: the retry is not played",
  );
  const changed = { ...e, teams: [[40, 41, 42, 99]] };
  ok(rememberedWins(won, "classic", changed)[0] === null, "a changed defence is new");
  ok(
    rememberedWins(
      won,
      "classic",
      { ...e, teamPower: e.teamPower * 1.2 },
      { ...LEARN_ALL, regearPct: 5 },
    )[0] === null,
    "their power moved since: the win is not remembered",
  );
  ok(
    rememberedWins(
      won,
      "classic",
      { ...e, teamPower: 0 },
      { ...LEARN_ALL, regearPct: 5 },
    ).join() === "102",
    "an unknown power says nothing",
  );
  const lostSince = recordBattle(won, battle(77, false, [40, 41, 42, 43], 102, NOW - 500));
  ok(rememberedWins(lostSince, "classic", e)[0] === null, "a loss there since forgets it");

  // Tag Team: each battle remembers its own winner.
  const te = { ...enemy(78, 100_000, []), teams: [[20], [21], [22]] };
  const series: ArenaBattle = {
    ...battle(78, false, []),
    kind: "tagTeam",
    enemyTeams: [[20], [21], [22]],
    teams: [
      { id: 1, name: "A", champs: [] },
      { id: 2, name: "B", champs: [] },
      { id: 3, name: "C", champs: [] },
    ],
    rounds: [true, false, true],
  };
  const tl = recordBattle(emptyArenaLog(), series);
  ok(rememberedWins(tl, "tagTeam", te).join() === "1,,3", "the battles won, each its team");
}

// OUR GEAR SINCE: a copy that fought in other gear
// than she wears now is a new champion to the model, and her win is no
// longer remembered ───────────────────────────────────────────────────────
{
  const u = (heroId: number, speed: number, relic = 0) => ({
    typeId: 1000 * heroId + 6,
    ally: true,
    heroId,
    stats: { speed },
    sets: { 1: 4 },
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic,
    relicRank: 0,
    relicLevel: 0,
    aura: null,
  });
  const worn = kitOfBuild(u(1, 200))!.sets;
  ok(worn.length > 0, "the fixture wears a whole set");
  const kit = (relic = 0, sets: [number, number][] = worn.map(([s, n]) => [s, n])) => ({
    champ: 0,
    blessing: 0,
    blessingGrade: 0,
    relic,
    capstones: [],
    sets,
  });
  ok(!regeared(u(1, 200), { speed: 203, kit: kit() }), "a few SPD is the same gear");
  ok(regeared(u(1, 200), { speed: 206, kit: kit() }), "five SPD is new gear");
  ok(regeared(u(1, 200), { speed: 200, kit: kit(9) }), "another relic is new gear");
  ok(
    regeared(u(1, 200), { speed: 200, kit: kit(0, [[worn[0]![0] + 1, 1]]) }),
    "other sets are new gear",
  );
  ok(!regeared(u(1, 200), { speed: null, kit: null }), "nothing known says nothing");

  const e = enemy(90, 100_000, [40, 41, 42, 43]);
  const won: ArenaBattle = {
    ...battle(90, true, [40, 41, 42, 43], 101, NOW - 1000),
    fights: [{ key: "", turns: 1, quick: false, units: [], builds: [u(1, 200), u(2, 180)] }],
  };
  const log = recordBattle(emptyArenaLog(), won);
  const same = (id: number) => ({ speed: id === 1 ? 200 : 180, kit: kit() });
  const faster = (id: number) => ({ speed: id === 1 ? 220 : 180, kit: kit() });
  ok(regearedIn(won, 0, same).length === 0, "nobody regeared");
  ok(regearedIn(won, 0, faster).join() === "1000", "the one who did");
  ok(rememberedWins(log, "classic", e, LEARN_ALL, same).join() === "101", "same gear: remembered");
  ok(rememberedWins(log, "classic", e, LEARN_ALL, faster)[0] === null, "new gear: forgotten");

  // A team's record in one copy's gear: the battle counts for the copy
  // that wears what it fought in, not for one in other gear.
  const key = teamKeys(log.battles)(won, 0)!;
  ok(gearRecord(log, "classic", LEARN_ALL, key, same).n > 0, "same gear: its battle counts");
  ok(gearRecord(log, "classic", LEARN_ALL, key, same).w > 0, "same gear: and it was won");
  ok(gearRecord(log, "classic", LEARN_ALL, key, faster).n === 0, "other gear: not played");
}

// OUR TEAMS for an arena leg: a team placed at the arena is one team of
// four, in either arena; ids sit below zero and come out the same every
// time; a saved team finds ours by its champions, order aside.
{
  const stub = (name: string, place: string | null, order: number[]) =>
    ({ name, unnamed: false, order, battle: { place: place && { t: place } } }) as unknown as Team;
  const teams = {
    order: ["c", "x"],
    teams: {
      c: stub("Classic four", "arena", [1, 2, 3, 4, 5]),
      x: stub("Dungeon", "dungeon", [7, 8]),
    },
  };
  const ours = appArenaTeams(teams);
  ok(ours.length === 1 && ours[0]!.heroIds.join() === "1,2,3,4", "an arena team, four");
  ok(ours[0]!.id < 0, "below the game's ids");
  // Two calls on purpose: the number must not change between them.
  // eslint-disable-next-line no-self-compare -- see above
  ok(appTeamNumber("c") === ours[0]!.id && appTeamNumber("c") === appTeamNumber("c"), "stable");
  ok(matchingTeam(teams, [4, 3, 2, 1])?.id === "c", "order aside");
  ok(matchingTeam(teams, [1, 2, 3, 5]) == null, "only the champions it fields");
  // A pool that only STARTS with a saved team's champions is not that team
  // (a Live Arena pool lent a Tag Team team its whole saved gear).
  const pool = {
    order: ["p"],
    teams: { p: stub("Pool", null, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) },
  };
  ok(matchingTeam(pool, [4, 3, 2, 1]) == null, "a team that only starts with them");
}

// A LEG THAT CAN NEVER PLAY: Tag Team needs three ticked teams with no
// champion and (gear on) no saved piece in common; Classic one that is there.
{
  const saved = (id: number, heroIds: number[]) => ({ id, name: "", position: id, heroIds });
  const teams = [
    saved(1, [1, 2, 3, 4]),
    saved(2, [1, 5, 6, 7]), // shares 1 with team 1
    saved(3, [8, 9, 10, 11]),
    saved(4, [8, 12, 13, 14]), // shares 8 with team 3
    saved(5, [15, 16, 17, 18]),
  ];
  const tag = { ...newArenaStep("tagTeam"), teamIds: [1, 2, 3, 4, 5] };
  ok(unfieldable(tag, teams) == null, "1, 3 and 5 play together");
  ok(
    unfieldable(tag, teams, (ids) => ids.length > 1 && ids.includes(5)) === "share",
    "5's gear clashes",
  );
  ok(unfieldable({ ...tag, teamIds: [1, 2, 3, 4] }, teams) === "share", "pairs only");
  ok(unfieldable({ ...tag, order: "fixed" }, teams) === "share", "fixed: the first three share");
  ok(unfieldable({ ...tag, teamIds: [1, 3, 9] }, teams) === "few", "two are still there");
  ok(unfieldable({ ...tag, teamIds: [] }, teams) === "none", "nothing ticked");
  const classic = { ...newArenaStep("classic"), teamIds: [9] };
  ok(unfieldable(classic, teams) === "gone", "the ticked team is gone");
  ok(unfieldable({ ...classic, teamIds: [9, 2] }, teams) == null, "one is there");
}

// Tag Team by plan: each battle plays the plan of the team on the board.
{
  const plan = (n: string) => ({ nodes: [{ kind: "giveup" as const, id: n }], named: [] });
  const series = [
    { types: [1, 2, 3, 4], plan: plan("a") },
    { types: [5, 6, 7, 8], plan: null },
    { types: [9, 10, 11, 12], plan: plan("c") },
  ];
  const board = (types: number[]) => ({
    teams: [
      { is_player: false, units: [{ type_id: 1 }] },
      { is_player: true, units: types.map((type_id) => ({ type_id })) },
    ],
  });
  ok(seriesPlanOf(series, board([9, 10, 11, 12]))?.nodes[0]!.id === "c", "battle 3, its plan");
  ok(seriesPlanOf(series, board([5, 6, 7, 8])) === null, "a team without a plan: Auto");
  ok(seriesPlanOf(series, board([1, 2, 99]))?.nodes[0]!.id === "a", "most of a team on the board");
}

{
  // Where now stands in a day of sessions, and what one refill may do there.
  const at = (h: number, m = 0) => Date.UTC(2026, 10, 30, h, m);
  const live = [
    [0, 240],
    [360, 600],
    [720, 960],
    [1080, 1320],
  ] as const;
  const c = sessionClock(live, at(3, 30));
  ok(c.leftMin === 30 && c.nextOpenMin === 150, "Live Arena at 03:30: 30 left, opens at 06:00");
  const closed = sessionClock(live, at(23));
  ok(closed.leftMin === null && closed.nextOpenMin === 60, "closed at 23:00: opens at 00:00");
  const tag = sessionClock(TAG_TEAM_SESSIONS, at(23, 50));
  ok(tag.leftMin === 10 && tag.nextOpenMin === 10, "Tag Team's day ends and starts at 00:00");
  ok(sessionClock([], at(1)).nextOpenMin === null, "no schedule: no next opening");
  const late22 = [[1320, 120]] as const;
  ok(sessionClock(late22, at(23)).leftMin === 180, "a session past midnight, before 00:00");
  ok(sessionClock(late22, at(1)).leftMin === 60, "a session past midnight, after 00:00");
  ok(sessionClock(late22, at(3)).leftMin === null, "a session past midnight, closed");

  const terms = (leftMin: number | null, nextOpenMin: number | null, withinHours: number | null) =>
    refillTerms({ gems: 50, withinHours, minSessionMinutes: 20, leftMin, nextOpenMin });
  const early = terms(60, 180, 1);
  ok(early.gems === 50 && !early.late, "time left: gems may buy");
  ok(early.heldWithinMinutes === 180, "a refill that dies before the next opening is used");
  ok(terms(60, 30, 2).heldWithinMinutes === 120, "a longer hours window stands");
  ok(terms(60, 30, null).heldWithinMinutes === null, "use any stays any");
  const late = terms(10, 130, null);
  ok(late.gems === 0 && late.late, "too little time: no gems");
  ok(late.heldWithinMinutes === 130, "too little time: only a refill that dies before reopening");
  const classic = terms(null, null, 3);
  ok(classic.gems === 50 && classic.heldWithinMinutes === 180, "no session: as before");

  ok(gemsForRefill(40, 0) === 40, "nothing bought yet: the whole budget");
  ok(gemsForRefill(20, 20) === 20, "the last price still fits");
  ok(gemsForRefill(15, 20) === 0, "under the last price: the refill window stays shut");
  ok(gemsForRefill(0, 0) === 0 && gemsForRefill(-5, 0) === 0, "nothing left: none");
}

// ── a team's record follows its champions, not its preset slot ──────────────
{
  const A = [1000, 1010, 1020, 1030];
  const B = [2000, 2010, 2020, 2030];
  const lined = (enemyId: number, won: boolean, champs: number[], slot: number): ArenaBattle => {
    const b = battle(enemyId, won, [50 + enemyId], slot, NOW - DAY + enemyId);
    return { ...b, teams: [{ id: slot, name: "T", champs }] };
  };
  // Two lineups fielded from ONE slot: two rows, never one mixed record.
  let l = emptyArenaLog();
  for (let i = 0; i < 3; i++) l = recordBattle(l, lined(1 + i, true, A, 101));
  for (let i = 0; i < 3; i++) l = recordBattle(l, lined(10 + i, false, B, 101));
  const rows = teamRows(bouts(l.battles));
  ok(rows.length === 2, "two lineups under one slot: two rows");
  ok(
    rows.some((r) => r.id === champsKey(A) && r.w === 3) &&
      rows.some((r) => r.id === champsKey(B) && r.w === 0),
    "each lineup keeps its own wins",
  );
  // A won against this defence; the slot now holds B, which never did.
  const e = enemy(77, 100_000, [40, 41, 42, 43]);
  const won = recordBattle(l, { ...lined(77, true, A, 101), enemyTeams: [[40, 41, 42, 43]] });
  const winner = rememberedWins(won, "classic", e)[0];
  ok(winner === champsKey(A), "the win is remembered for the lineup that won");
  const saved = new Map([[101, { id: 101, name: "T", position: 1, heroIds: [9, 8, 7, 6] }]]);
  const typeOf = (h: number) => B[9 - h] ?? null;
  ok(
    savedSides(won, "classic", saved, typeOf)(101).teamId !== winner,
    "the slot's new lineup does not inherit that win",
  );

  // One lineup under two slots, in any order: one row, one history.
  let m = emptyArenaLog();
  m = recordBattle(m, lined(1, true, A, 101));
  m = recordBattle(m, lined(2, false, [...A].reverse(), 102));
  const one = teamRows(bouts(m.battles));
  ok(one.length === 1 && one[0]!.n === 2, "one lineup under two slots: one row");
  const keyOf = teamKeys(m.battles);
  ok(
    keyOf.slot(101) === null,
    "a slot with a known lineup lends no record to a battle that kept none",
  );
}

// ── two copies of one champion are two teams ────────────────────────────────
{
  const A = [1000, 1010];
  const copy = (typeId: number, heroId: number) => ({
    typeId,
    ally: true,
    heroId,
    stats: {},
    sets: {},
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: null,
  });
  // The same two champions; the second battle fields the other copy of 1010.
  const with_ = (enemyId: number, won: boolean, heroIds: [number, number]): ArenaBattle => ({
    ...battle(enemyId, won, [60], 101, NOW - DAY + enemyId),
    teams: [{ id: 101, name: "T", champs: A }],
    picked: [copy(1000, heroIds[0]), copy(1010, heroIds[1])],
  });
  let l = emptyArenaLog();
  l = recordBattle(l, with_(1, true, [11, 21]));
  l = recordBattle(l, with_(2, false, [11, 22]));
  ok(teamRows(bouts(l.battles)).length === 2, "another copy: another team");
  const saved = new Map([[101, { id: 101, name: "T", position: 1, heroIds: [21, 11] }]]);
  const side = savedSides(l, "classic", saved, (h) => (h === 11 ? 1000 : 1010))(101);
  ok(
    side.teamId ===
      teamKeys(l.battles)(
        l.battles.find((b) => b.enemyId === 1)!,
        0,
      ),
    "the saved team is the copies it holds, order aside",
  );
}

// ── the meta changed on a day (Settings › Arena):
// older battles count a share, nothing resets ─────────────────────────────
{
  const META = NOW - 10 * DAY;
  const h = { nowMs: NOW, fadeDays: 0, fromDays: 0, metaMs: META, metaShare: 0.25 };
  ok(weightOf(META, h) === 1, "a battle on the day counts whole");
  ok(weightOf(META - 1, h) === 0.25, "one before it counts its share");
  ok(Math.abs(weightOf(META - 1, { ...h, fadeDays: 10 }) - 0.125) < 1e-6, "and fades on top of it");
  ok(weightOf(META - 1, { ...h, metaShare: 0 }) === 0, "at 0% it stops counting");
  ok(weightOf(META - 1, { ...h, metaMs: undefined }) === 1, "no day: nothing changes");
  ok(dayOfDate("2026-12-09") === Date.UTC(2026, 11, 9), "a day starts at UTC midnight");
  ok(dayOfDate("") === null && dayOfDate("9.12.2026") === null, "anything else sets no day");
  ok(metaShareOf(25) === 0.25 && metaShareOf(150) === 1 && metaShareOf(-5) === 0, "0..100%");
  // Nothing set (the config not loaded yet, or the backend's default): the
  // fixed 2026-12-09, battles before it at 25%; never today's date.
  const unset = learnFromConfig(null, NOW);
  ok(unset.metaMs === Date.UTC(2026, 11, 9), "the meta day nobody set is 2026-12-09");
  ok(unset.metaShare === 0.25, "and battles before it count 25%");
  ok(weightOf(Date.UTC(2026, 11, 8, 23), unset) === 0.25, "a battle of 2026-12-08 counts 25%");
  ok(weightOf(Date.UTC(2026, 11, 9), unset) === 1, "one from 2026-12-09 on counts whole");

  // The weighted median: equal weights read as before, a heavy one pulls.
  const xs = (pairs: [number, number][]) => pairs.map(([x, wt]) => ({ x, wt }));
  ok(
    weightedMedian(
      xs([
        [1, 1],
        [2, 1],
        [3, 1],
      ]),
    ) === 2,
    "the middle of three",
  );
  ok(
    weightedMedian(
      xs([
        [1, 1],
        [2, 1],
      ]),
    ) === 2,
    "the upper middle of two",
  );
  ok(
    weightedMedian(
      xs([
        [1, 1],
        [2, 1],
      ]),
      "lower",
    ) === 1,
    "or the lower one",
  );
  ok(
    weightedMedian(
      xs([
        [1, 1],
        [2, 1],
      ]),
      "mid",
    ) === 1.5,
    "or the two averaged",
  );
  ok(
    weightedMedian(
      xs([
        [1, 1],
        [2, 0],
        [4, 1],
      ]),
      "mid",
    ) === 2.5,
    "a weightless value is no middle",
  );
  ok(
    weightedMedian(
      xs([
        [1, 0.25],
        [2, 0.25],
        [3, 1],
      ]),
    ) === 3,
    "the newer build outweighs",
  );
  ok(weightedMedian(xs([[1, 0]])) === null, "nothing weighs: none");

  // Typical gear: three builds from before the meta, one after.
  const foe = (typeId: number, speed: number) => ({
    typeId,
    ally: false,
    heroId: 0,
    stats: { speed, accuracy: 100, resistance: 200, maxHp: 1, defence: 1 },
    sets: {},
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: null,
  });
  const build = (speed: number) => foe(60, speed);
  const met = (id: number, speed: number, atMs: number): ArenaBattle => ({
    ...battle(id, true, [60], 101, atMs),
    fights: [{ key: "", turns: 1, quick: false, units: [], builds: [build(speed)] }],
  });
  let l = emptyArenaLog();
  l = recordBattle(l, met(1, 250, META - DAY));
  l = recordBattle(l, met(2, 260, META - DAY));
  l = recordBattle(l, met(3, 270, META - DAY));
  l = recordBattle(l, met(4, 320, NOW));
  ok(enemyGearTypical(l)([60])[0]?.stats.speed === 270, "every build alike: the median");
  ok(enemyGearTypical(l, h)([60])[0]?.stats.speed === 320, "after the meta, the new build leads");
  ok(
    enemyGearTypical(l, { ...h, metaMs: NOW + DAY })([60])[0]?.stats.speed === 270,
    "old builds still fill in until new ones exist",
  );
  // A remembered win weighs its share: never dropped, it still ranks.
  const e = enemy(77, 100_000, [40, 41, 42, 43]);
  const won = recordBattle(emptyArenaLog(), battle(77, true, [40, 41, 42, 43], 102, META - DAY));
  ok(rememberedWeighed(won, "classic", e, h)[0]?.wt === 0.25, "a win from before weighs 25%");
  ok(rememberedWins(won, "classic", e, h).join() === "102", "and is still remembered");
  ok(rememberedWins(won, "classic", e, { ...h, metaShare: 0 })[0] === null, "0%: forgotten");

  // Build profiles: a champion's middle build is weighed the same way.
  const prof = (k: LearnFrom) =>
    buildProfiles(
      [met(1, 100, META - DAY), met(2, 110, META - DAY), met(3, 300, NOW)].map((b) => ({
        ...b,
        fights: [{ ...b.fights[0]!, builds: [...b.fights[0]!.builds, foe(70, 200)] }],
      })),
      k,
    ).get(60)!;
  ok(prof(LEARN_ALL).z.speed < prof(h).z.speed, "after the meta, the new build sets the profile");
}

// ── each arena's season (SSOT arena.seasons) ───────────────────────────────
{
  // Classic: Monday 08:00 UTC each week; `thu` is a Thursday.
  const thu = Date.UTC(2026, 11, 10, 12);
  ok(seasonStartMs("classic", thu) === Date.UTC(2026, 11, 7, 8), "Classic: Monday 08:00 UTC");
  ok(
    seasonStartMs("classic", Date.UTC(2026, 11, 7, 7)) === Date.UTC(2026, 10, 30, 8),
    "Monday before 08:00 is still last week",
  );
  ok(seasonStartMs("tagTeam", thu) === Date.UTC(2026, 11, 7, 6), "Tag Team: Monday 06:00 UTC");
  // Live Arena: four weeks of season, two without, from 2025-03-11 14:00.
  ok(
    seasonStartMs("live", Date.UTC(2025, 3, 1)) === Date.UTC(2025, 2, 11, 14),
    "Live Arena's first season",
  );
  ok(
    seasonStartMs("live", Date.UTC(2025, 3, 23)) === Date.UTC(2025, 3, 22, 14),
    "the second starts six weeks on",
  );
  ok(
    seasonStartMs("live", Date.UTC(2025, 3, 15)) === Date.UTC(2025, 2, 11, 14),
    "between two seasons: the one that just ended",
  );
  ok(seasonStartMs("live", Date.UTC(2020, 0, 1)) === null, "before the first: none");
  ok(seasonStartMs("all", thu) === null, "all three arenas have no one season");
  ok(since("season", thu, "classic") === Date.UTC(2026, 11, 7, 8), "the Period starts there");
  ok(since("season", thu) === 0, "and reads every battle where no season is known");
}

{
  // An arena step takes gear and plans only from the teams its list shows:
  // placed at the arena, not hidden from the step.
  const at = (t: string) => ({ battle: { place: { t } } }) as unknown as Team;
  const teams = {
    order: ["shown", "hidden", "elsewhere"],
    teams: { shown: at("arena"), hidden: at("arena"), elsewhere: at("clanBoss") },
  };
  const view = arenaLegTeams(teams, { hiddenTeamIds: [appTeamNumber("hidden")] });
  ok(view?.order.join() === "shown", "only a shown team of the arena");
}
