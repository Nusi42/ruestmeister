// WHAT THE APP KNOWS OF AN OPPONENT IN PvP: every reading judged, the hidden
// ones unknown to a battle plan, the board without a number the game does not
// show, and a recorded battle's numbers a day later.
import type { BattleSnapshot, BattleUnit } from "./api";
import { pvpWay, tagWayOf } from "./arenaPlan";
import { evaluatePlan, type Cond, type EvalInput, type MetricRef } from "./plans";
import { placeIsPvp, placeOfStageId, placeWays } from "./fightPlace";
import {
  ArenaScout,
  asSeen,
  FightView,
  MoveAdvisor,
  PlanReader,
  provide,
  providers,
  PVP_READING,
  RECORD_REST_MS,
} from "./providers";
import { boardIsPvp, stageIsPvp } from "./pvpBoard";
import stageCorpus from "../docs/reference/data/stages.json";
import gameSurface from "./gameSurface";
import { CAPSTONE_IDS } from "./capstones";

let failed = 0;
const ok = (cond: boolean, what: string) => {
  if (!cond) {
    failed += 1;
    console.error("FAIL", what);
  }
};

const stagesOf = (area: string) =>
  stageCorpus.regions
    .filter((r) => r.area === area)
    .flatMap((r) => Object.values<{ ids: number[] } | undefined>(r.difficulties))
    .flatMap((d) => d?.ids ?? []);
const PVE_STAGE = stagesOf("Story")[0]!;
const areas = gameSurface.areas.pvpAreas as string[];

const unit = (id: number, owner: number): BattleUnit =>
  ({
    slot: id,
    id,
    owner_id: owner,
    name: `Unit ${id}`,
    type_id: 1000 + id,
    hp: 30_000,
    damage_taken: 12_000,
    destroyed_hp: 10_000,
    turn_meter: 150,
    turn_count: 2,
    stats: { Health: 60_000, Defence: 3000, Speed: 245, Attack: 1500 },
    base_stats: { Speed: 100 },
    skills: [
      { type_id: 1, name: "One", cooldown: 0, max_cooldown: 0, disabled: false },
      { type_id: 2, name: "Two", cooldown: 3, max_cooldown: 4, disabled: false },
      { type_id: 900, name: "A set's skill", cooldown: 0, max_cooldown: 0, disabled: false },
    ],
    kit_skill_ids: [1, 2],
    status: [],
    effects: [
      { kind: "Shield", category: "buff", type_id: 280, turn_left: 2, shield_value: 25_000 },
    ],
    // As in a real battle: the setup alone knows the relic.
    relic_type: 0,
    blessing_id: 4201,
    lost_stats: [{ stat: "Defence", points: 300, percent: 10, sources: [] }],
  }) as unknown as BattleUnit;

const board = (stage: number): BattleSnapshot =>
  ({
    in_battle: true,
    current_round: 1,
    current_turn: 9,
    active_hero_id: 1,
    active_hero_owner_id: 1,
    setup: {
      random_seed: 1,
      stage_id: stage,
      multiplier: 1,
      builds: [
        { ally: true },
        {
          ally: false,
          pieces: [{ slot: 1 }],
          masteries: [500112, [...CAPSTONE_IDS][0]!],
          blessing: 4201,
          ascend_grade: 5,
          relic: { type_id: 7, rank: 6, level: 60 },
        },
      ],
    },
    teams: [
      { index: 0, is_player: true, units: [unit(1, 1)] },
      { index: 1, is_player: false, units: [unit(11, 2)] },
    ],
  }) as unknown as BattleSnapshot;

// ── where the rule holds ──
for (const area of areas) {
  const ids = stagesOf(area);
  ok(ids.length > 0, `${area} has stages`);
  ok(ids.every(stageIsPvp), `every stage of ${area} is PvP`);
  ok(
    ids.every((id) => placeIsPvp(placeOfStageId(id))),
    `${area}: the stage and the place say the same`,
  );
}
ok(!stageIsPvp(PVE_STAGE) && !boardIsPvp(board(PVE_STAGE)), "a campaign stage is not");
{
  const newer = board(1);
  newer.setup!.builds = [{ ally: false, pieces: [{}] }] as never;
  ok(boardIsPvp(newer), "a stage newer than the corpus: geared enemies are another account's");
  newer.setup!.builds = [{ ally: false, pieces: [] }] as never;
  ok(!boardIsPvp(newer), "and enemies without gear are the game's");
}

// ── what a battle plan reads, metric by metric, in every PvP area ──
const EXTRA: Partial<Record<MetricRef["m"], object>> = {
  stat: { stat: "Speed" },
  effect: { kind: "Shield", when: "now" },
  effectCount: { kind: "Shield" },
  effectTurns: { kind: "Shield" },
  effectTurnsSum: { kind: "Shield" },
  dead: { when: "now" },
  acting: { type_id: 1001, name: "Unit 1" },
  trial: { chain: { form: "ram", index: 0 }, q: "tier" },
  chimeraForm: { form: "ram" },
};
/** What a condition on `m` read, of the opponent or of ours. */
function read(m: MetricRef["m"], stage: number, side: "enemy" | "ally"): number | null {
  const snapshot = board(stage);
  const cond = {
    t: "cond",
    id: "c",
    subject: { s: side, pick: { p: "atLeast", n: 1 } },
    metric: { m, skill: 1, ...EXTRA[m] },
    cmp: "gte",
    value: { v: "lit", n: 0 },
  } as unknown as Cond;
  const input: EvalInput = {
    unit: snapshot.teams[0]!.units[0]!,
    allies: snapshot.teams[0]!.units,
    enemies: snapshot.teams[1]!.units,
    snapshot,
    estimates: [{ skillTypeId: 2, perTarget: [{ min: 5, max: 9 }] }] as never,
    fight: { timeline: [snapshot], elapsedS: 5, outcome: null, trials: null, casts: [] },
  };
  const plan = {
    nodes: [
      {
        kind: "if",
        id: "i",
        cond: { t: "group", id: "g", op: "and", terms: [cond] },
        then: [],
        else: [],
      },
    ],
    named: [],
  };
  return evaluatePlan(plan as never, input).values.get("c")?.lhs ?? null;
}
for (const area of areas) {
  const stage = stagesOf(area)[0]!;
  for (const m of Object.keys(PVP_READING) as MetricRef["m"][]) {
    const theirs = read(m, stage, "enemy");
    if (PVP_READING[m] === "hidden") ok(theirs === null, `${area}: ${m} of an opponent is unknown`);
    else
      ok(theirs === read(m, PVE_STAGE, "enemy"), `${area}: ${m} of an opponent reads as anywhere`);
    ok(read(m, stage, "ally") === read(m, PVE_STAGE, "ally"), `${area}: ${m} of ours reads`);
  }
}
ok(read("stat", PVE_STAGE, "enemy") === 245, "in PvE an enemy's stat reads");
ok(read("shieldPct", stagesOf(areas[0]!)[0]!, "enemy") === 50, "a shield as a share of her max HP");
ok(Math.round(read("maxHpPct", PVE_STAGE, "ally")!) === 83, "what is left of the max HP");

// ── what the board shows ──
{
  const arena = board(stagesOf(areas[0]!)[0]!);
  const view = new FightView();
  const shown = view.board(arena, { pvp: true });
  const [ours, theirs] = [shown.teams[0]!.units[0]!, shown.teams[1]!.units[0]!];
  ok(ours === arena.teams[0]!.units[0], "our side stands as it is");
  ok(theirs.hp === 60 && theirs.shares === true, `HP is a share (${theirs.hp})`);
  ok(theirs.effects[0]!.shield_value === 50, "so is a shield");
  const text = JSON.stringify(shown.teams[1]);
  for (const n of ["245", "3000", "1500", "30000", "60000", "25000", "A set's skill"])
    ok(!text.includes(n), `${n} is not on the board`);
  ok(
    theirs.skills.every((s) => s.cooldown === 0),
    "no cooldown",
  );
  const build = shown.setup!.builds![1]!;
  ok(build.blessing === 4201 && build.ascend_grade === 5, "her blessing and its stars");
  ok(build.masteries.join() === String([...CAPSTONE_IDS][0]!), "her main mastery alone");
  ok(build.pieces.length === 0, "no gear");
  ok(
    build.relic?.type_id === 7 && build.relic.level === null && build.relic.rank === 0,
    "which relic she wears, not how far it is leveled",
  );
  ok(asSeen(arena.teams[1]!.units[0]!) === theirs, "one view per unit: a card draws nothing anew");
  ok(view.board(arena, { pvp: false }) === arena, "PvE is shown whole");
  const now = 10 * RECORD_REST_MS;
  const at = (startedMs: number) => view.numbers({ pvp: true, startedMs }, now);
  ok(!at(now - RECORD_REST_MS + 1) && at(now - RECORD_REST_MS), "a recorded battle: a day later");
}

// ── the picks, the search, and another answer in their place ──
{
  const scout = new ArenaScout();
  ok(
    scout.scope({ arena: "arena", enemyId: 5 }).enemyId === undefined,
    "no one opponent's average",
  );
  ok(
    scout.lastMet([], "classic", 5, [[1, 2]])[0]!.every((x) => x === undefined),
    "no opponent's own build",
  );
  ok(!new MoveAdvisor().offered(true) && new MoveAdvisor().offered(false), "no search in PvP");
  ok(!new PlanReader().estimates(true), "no estimate against an opponent");
  ok(!placeWays({ t: "arena", max_team_power: null }).best, "Best move is not offered in an arena");
  ok(placeWays(placeOfStageId(PVE_STAGE)).best, "and is in a campaign stage");
  ok(pvpWay("best") === "auto" && pvpWay("plan") === "plan", "a stored Best move plays Auto");
  ok(tagWayOf({ ways: { "1": "best" } }, 1) === "auto", "on an arena's team too");
  const was = providers.moveAdvisor;
  provide({
    moveAdvisor: new (class extends MoveAdvisor {
      override offered() {
        return false;
      }
      override budgetMs(): number {
        throw new Error("no");
      }
    })(),
  });
  ok(!providers.moveAdvisor.offered(false), "`provide` puts another answer in its place");
  ok(!placeWays(placeOfStageId(PVE_STAGE)).best, "and every surface asks it");
  ok(providers.moveAdvisor.budgetMs(PVE_STAGE) === null, "one that throws: the app's own answer");
  provide({ moveAdvisor: was });
}

if (failed) throw new Error(`providers: ${failed} failed`);
console.log("providers: ok");
