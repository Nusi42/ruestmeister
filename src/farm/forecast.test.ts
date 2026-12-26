/**
 * The forecast's run played battle by battle (`src/farm/forecast.ts`): the
 * battles, energy and gains of the stage each battle plays, the step down
 * as the run takes it. Made-up ids and event; the stage ids are the game's
 * (Spider's Den).
 *
 * Run: `npm run test:unit`.
 */
import type { FightPlace } from "../api";
import { placeStageId } from "../fightPlace";
import type { FarmChamp } from "./food";
import {
  afterEnd,
  eventReach,
  playRun,
  playedEnergy,
  reachedAt,
  type Ahead,
  type PlayInput,
} from "./forecast";
import type { StopRule } from "./model";
import { levelTotals, type Bill, type LevelJob } from "./plan";
import type { StageGives } from "./stepDown";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/forecast: ${what}`);
};

const spider = (stageId: number): FightPlace => ({
  t: "dungeon",
  region: "spider",
  difficulty: stageId < 2099000 ? "Hard" : "Normal",
  stage: stageId % 100,
  stageId,
});
const stage = (stageId: number, energy: number, xp: number, more: Partial<StageGives> = {}) => ({
  place: spider(stageId),
  energy,
  places: 5,
  xp,
  silver: 3000,
  potions: {},
  points: {},
  ...more,
});
// Hard 3 gives 4,000 XP a place for 16 energy; Normal 20 2,000 for 12,
// Normal 10 1,000 for 8.
const HERE = stage(2092003, 16, 4000);
const N20 = stage(2099020, 12, 2000, { silver: 2000 });
const N10 = stage(2099010, 8, 1000, { silver: 1000 });
const maxLevel: StopRule = { kind: "allMaxLevel" };

const job = (heroId: number, xp: number, more: Partial<LevelJob> = {}): LevelJob => ({
  heroId,
  affinity: "Magic",
  grade: 2,
  fromLevel: 1,
  toLevel: 20,
  xp,
  battles: 0,
  why: "food",
  ...more,
});
const billOf = (levelJobs: LevelJob[]): Bill => ({
  levelJobs,
  rankJobs: [],
  usedUp: [],
  chickens: { 2: 0, 3: 0, 4: 0, 5: 0 },
  shortages: [],
  byRank: [],
  xpFood: [],
  totals: { battles: 0, energy: 0, silver: 0 },
  done: false,
});
const play = (more: Partial<PlayInput>) =>
  playRun({
    bill: null,
    // Everyone at ★2, where the jobs level them.
    roster: [1, 2, 3, 4, 5, 6].map((id) => ({ id, grade: 2 }) as FarmChamp),
    places: 3,
    farmers: [],
    playsOn: false,
    raid: 1,
    here: HERE,
    lower: [N10, N20],
    rules: [maxLevel],
    events: [],
    goalsTotal: 0,
    limit: null,
    ...more,
  });
/** The run's battles: their count, energy and the stages they play. */
const runOf = (p: ReturnType<typeof playRun>) => {
  const run = p.battles.slice(0, p.run ?? 0);
  return {
    battles: run.length,
    energy: playedEnergy(run),
    stages: run.map((b) => (placeStageId(b.stage.place) ?? 0) % 100).join(),
    silver: run.reduce((n, b) => n + (b.stage.silver ?? 0) * b.times, 0),
  };
};

// Food in waves: three places, six ★2 food of 9,000 XP each. Each wave's
// third battle needs 1,000 a place: Normal 10 does it for half the energy.
{
  const food = [1, 2, 3, 4, 5, 6].map((id) => job(id, 9000));
  const on = play({ bill: billOf(food) });
  const off = play({ bill: billOf(food), lower: [] });
  ok(
    runOf(on).stages === "3,3,10,3,3,10",
    `each wave ends on Normal 10 together: ${runOf(on).stages}`,
  );
  ok(runOf(on).battles === 6 && runOf(on).energy === 80, "as many battles, 16 energy less");
  ok(on.plan === 6 && on.run === 6 && on.cap === null, "the plan ends the run");
  // The setting off: the numbers of before, every place busy every battle.
  const floor = levelTotals(food, { xpPerBattle: 4000, energyPerBattle: 16 }, 3);
  ok(
    runOf(off).battles === floor.battles && runOf(off).energy === floor.energy,
    `off: ${runOf(off).battles} battles, ${runOf(off).energy} energy`,
  );
  ok(runOf(off).stages === "3,3,3,3,3,3", "off: the farm's stage only");
  // A wave that does not end together: the one still needing 5,000 keeps
  // the battle at Hard 3; the cheaper stage would leave her short.
  const mixed = play({ bill: billOf([job(1, 9000), job(2, 9000), job(3, 13000)]) });
  ok(runOf(mixed).stages === "3,3,3,10", `the last alone steps down: ${runOf(mixed).stages}`);
  ok(runOf(mixed).battles === 4, "no battle more for it");
}

// A rule a cheaper stage meets near the end: nobody levels, the farm's own
// champion plays until 10,000 silver. Hard 3 brings 3,000: the fourth
// battle needs 1,000 more, Normal 10's.
{
  const silver: StopRule = { kind: "silverGained", count: 10_000 };
  const on = runOf(play({ farmers: [1], rules: [silver] }));
  const off = runOf(play({ farmers: [1], rules: [silver], lower: [] }));
  ok(on.stages === "3,3,3,10" && on.energy === 56, `silver: the last on Normal 10: ${on.stages}`);
  ok(on.silver === 10_000 && off.silver === 12_000, "the silver of each stage played");
  ok(off.battles === 4 && off.energy === 64, "off: four at Hard 3");
  // Drops: Hard 3 two a win, Normal 10 one; five wanted.
  const drops: StopRule = { kind: "potionsGained", counts: { Orb_VoidLow: 5 } };
  const potions = runOf(
    play({
      farmers: [1],
      rules: [drops],
      here: { ...HERE, potions: { Orb_VoidLow: 2 } },
      lower: [{ ...N10, potions: { Orb_VoidLow: 1 } }],
    }),
  );
  ok(potions.stages === "3,3,10" && potions.energy === 40, `drops: ${potions.stages}`);
  // Event points: 300 a battle, Normal 10's 100 meet the last 100.
  const target: StopRule = { kind: "eventTarget", eventId: 7, points: 1000 };
  const points = runOf(
    play({
      farmers: [1],
      rules: [target],
      events: [{ id: 7, ended: false, points: 0, milestones: [] }],
      here: { ...HERE, points: { 7: 300 } },
      lower: [{ ...N10, points: { 7: 100 } }],
    }),
  );
  ok(points.stages === "3,3,3,10", `points: ${points.stages}`);
  // Points a battle that are a fraction (1,000 over three battles) still
  // meet the target on the third.
  const thirds = play({
    farmers: [1],
    rules: [target],
    events: [{ id: 7, ended: false, points: 0, milestones: [] }],
    here: { ...HERE, points: { 7: 1000 / 3 } },
    lower: [],
  });
  ok(thirds.run === 3, `a third each: ${thirds.run}`);
  // Nothing counts the run's end: no number.
  ok(play({ farmers: [1], rules: [] }).run === null, "unbounded: not known");
}

// The run ends on a rule before the plan is done: the plan plays on to its
// end, the rule no longer holding the step.
{
  const silver: StopRule = { kind: "silverGained", count: 5000 };
  const p = play({ bill: billOf([job(1, 9000)]), places: 1, rules: [maxLevel, silver] });
  ok(p.run === 2 && p.plan === 3, `run ${p.run}, plan ${p.plan}`);
  ok(runOf(p).energy === 32, "the run: two at Hard 3");
}

// A capped run plays through the same: 60 energy. Off, three battles at 16;
// on, the first job's third battle costs 8, so a fourth fits.
{
  const bill = billOf([job(1, 9000), job(2, 9000)]);
  const capped = (lower: StageGives[]) =>
    play({ bill, places: 1, lower, limit: 60, rules: [maxLevel] });
  const on = capped([N10, N20]);
  const off = capped([]);
  ok(off.cap === "energy" && off.capped?.totals.battles === 3, "off: three battles");
  ok(off.capped?.totals.energy === 48, "off: 48 energy");
  ok(on.cap === "energy" && on.capped?.totals.battles === 4, "on: four battles");
  ok(on.capped?.totals.energy === 56, "on: 56 energy");
  ok(
    on.capped?.levelJobs.map((j) => `${j.heroId}:${j.xp}`).join() === "1:9000,2:4000",
    "on: the first done, the second part way",
  );
  ok(capped([N10, N20]).run === 4, "the cap ends the run");
  // A Battles rule caps it the same.
  const battles = play({ bill, places: 1, rules: [maxLevel, { kind: "battles", count: 2 }] });
  ok(battles.cap === "battles" && battles.capped?.totals.battles === 2, "a Battles rule caps it");
  // Room for the whole plan: no cap.
  ok(play({ bill, places: 1, limit: 1000 }).capped === null, "room for all: no cap");
}

// Super Raid: two normal battles each; the last of a job plays one where a
// normal one does it (a goal rule), and steps down as one.
{
  const p = play({ bill: billOf([job(1, 9000)]), places: 1, raid: 2 });
  const run = p.battles.slice(0, p.run!);
  ok(
    run.map((b) => `${(placeStageId(b.stage.place) ?? 0) % 100}x${b.times}`).join() === "3x2,10x1",
    `a Super Raid, then Normal 10 once: ${run.map((b) => b.times).join()}`,
  );
  ok(playedEnergy(run) === 40, "32 and 8");
}

// A rank-up waits for its food to reach its "level it to", as the run does:
// 70 at her top, 71 still 2,000 XP short of 10. One battle, then the rank-up.
{
  const bill = {
    ...billOf([job(71, 2000)]),
    rankJobs: [{ heroId: 70, toGrade: 3, materials: [71, 72], chickens: 0, missing: 0, silver: 0 }],
  };
  const roster = [70, 71, 72].map((id) => ({ id, grade: 2 }) as FarmChamp);
  const p = play({ bill, roster, places: 1, lower: [] });
  ok(p.run === 1 && p.battles.length === 1, `one battle first: ${p.run}`);
}

// The stop lines read the forecast: every line is where the battles played
// reach it, each at its stage, past the run's end too.
const aheadOf = (p: ReturnType<typeof playRun>, here: StageGives = HERE): Ahead => ({
  battles: p.battles,
  run: p.run,
  here,
});

// Event points: Hard 3 scores 300 a battle, Normal 10 100. Food in waves
// steps each wave's third battle down: 3,3,10,3,3,10 bring 1,400, not 1,800.
{
  const food = [1, 2, 3, 4, 5, 6].map((id) => job(id, 9000));
  const here = { ...HERE, points: { 7: 300 } };
  const lower = [{ ...N10, points: { 7: 100 } }];
  const ev = { id: 7, ended: false, points: 0, milestones: [{ id: 1, points: 1500 }] };
  // The milestone no rule names: 1,400 after the plan, the seventh at Hard 3
  // reaches 1,500 (300 every battle would say five).
  const p = play({ bill: billOf(food), here, lower, events: [ev] });
  const r = eventReach(aheadOf(p, here), ev, 1500);
  ok(r.kind === "battles" && r.battles === 7, `the milestone after 7: ${JSON.stringify(r)}`);
  ok(r.kind === "battles" && r.energy === 96 && r.afterEnd, "its energy; the plan ended the run");
  // A rule on it keeps every battle at Hard 3 but the one that meets it:
  // 1,000 points after 3 at 300 and one at Normal 10, 56 energy, not 64.
  const target: StopRule = { kind: "eventTarget", eventId: 7, points: 1000 };
  const q = play({ farmers: [1], rules: [target], here, lower, events: [ev] });
  const line = eventReach(aheadOf(q, here), ev, 1000);
  ok(
    line.kind === "battles" && line.battles === 4 && line.energy === 56 && !line.afterEnd,
    `the rule's line is the run's end: ${JSON.stringify(line)}`,
  );
  ok(q.run === 4, "the rule ends the run there");
  // The plan's level-ups score as its XP comes in: 10 a level, 19 levels a
  // job of 9,000 XP; the place scores nothing.
  const levels = play({
    bill: billOf([job(1, 9000)]),
    places: 1,
    lower: [],
    events: [{ ...ev, milestones: [{ id: 1, points: 190 }] }],
    planPoints: (b) => ({ 7: b.levelJobs.reduce((n, j) => n + 10 * (j.toLevel - j.fromLevel), 0) }),
  });
  const plan = eventReach(aheadOf(levels), ev, 190);
  ok(plan.kind === "battles" && plan.battles === 3, `the plan's points: ${JSON.stringify(plan)}`);
  const short = eventReach(aheadOf(levels), ev, 500);
  ok(short.kind === "short" && short.points === 190, "past the plan's points: short");
  // Points not known at the farm's stage: no count.
  const unknown = play({
    farmers: [1],
    rules: [target],
    here: { ...HERE, points: { 7: null } },
    events: [ev],
  });
  ok(
    eventReach(aheadOf(unknown, { ...HERE, points: { 7: null } }), ev, 1000).kind === "unknown",
    "unknown points: unknown",
  );
}

// Silver and drops, partly at a cheaper stage that brings as much: Normal 20
// gives Hard 3's silver and drops for 12 energy, so each wave's third battle
// plays there. The plan ends the run after six; the lines play on.
{
  const food = () => billOf([1, 2, 3, 4, 5, 6].map((id) => job(id, 9000)));
  const n20 = { ...N20, silver: 3000, potions: { Orb_VoidLow: 2 } };
  const n10 = { ...N10, potions: { Orb_VoidLow: 1 } };
  const here = { ...HERE, potions: { Orb_VoidLow: 2 } };
  const silver: StopRule = { kind: "silverGained", count: 20_000 };
  const s = play({ bill: food(), rules: [maxLevel, silver], here, lower: [n10, n20] });
  ok(runOf(s).stages === "3,3,20,3,3,20" && s.run === 6, `silver: ${runOf(s).stages}`);
  const sl = reachedAt(s.battles, (g) => g.silver >= 20_000);
  // 18,000 after six; the seventh at Hard 3 (Normal 10's 1,000 would not do).
  ok(sl?.battles === 7 && sl.energy === 104, `the silver line: ${JSON.stringify(sl)}`);
  ok(afterEnd(aheadOf(s, here), sl!.battles), "met after the plan ended the run");
  const drops: StopRule = { kind: "potionsGained", counts: { Orb_VoidLow: 13 } };
  const d = play({ bill: food(), rules: [maxLevel, drops], here, lower: [n10, n20] });
  const dl = reachedAt(d.battles, (g) => (g.potions.Orb_VoidLow ?? 0) >= 13);
  // 12 after six; the last one Normal 10 drops.
  ok(dl?.battles === 7 && dl.energy === 96, `the drop line: ${JSON.stringify(dl)}`);
}

// A rule met after another rule ended the run: silver ends it after two,
// the event's 1,000 points come after four.
{
  const ev = { id: 7, ended: false, points: 0, milestones: [] };
  const here = { ...HERE, points: { 7: 300 } };
  const p = play({
    farmers: [1],
    rules: [
      { kind: "silverGained", count: 5000 },
      { kind: "eventTarget", eventId: 7, points: 1000 },
    ],
    here,
    lower: [],
    events: [ev],
  });
  ok(p.run === 2, `silver ends the run: ${p.run}`);
  const r = eventReach(aheadOf(p, here), ev, 1000);
  ok(r.kind === "battles" && r.battles === 4 && r.afterEnd, `after the end: ${JSON.stringify(r)}`);
}
