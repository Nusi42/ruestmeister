/**
 * The battle half's shape guard (`normalizeTeamBattle`): a row this build
 * wrote keeps what it says, and a foreign value reads as a fresh team's,
 * never as a crash. An OLDER shape is not this guard's to know — the
 * document's loader turns it into the live one first, and its skill priorities are
 * tested where they live (`src-tauri/src/migrations.rs`).
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import {
  ruleDistance,
  atEndVerdict,
  castsNowhere,
  liveMoveCall,
  liveWithChamp,
  type DraftCall,
  type LiveDraft,
  chimeraFormHolds,
  chimeraTimeLabel,
  driveStopCheck,
  effectiveWay,
  evaluatePlan,
  evaluateRules,
  groupCondText,
  moveTerm,
  newIfNode,
  normalizeFightHow,
  normalizeLiveDraft,
  normalizeTeamBattle,
  planReadsEstimates,
  ruleCondText,
  ruleCounts,
  verdictMeets,
  seedPlan,
  switchesOf,
  trialsAfter,
  trialStateOf,
  wayPlayed,
  type PlanNode,
  teamDrivenBy,
  AHEAD_SEARCH_OFF,
  prePlayDeadKey,
  prePlayPlayed,
  prePlaysByIdOf,
  runDrives,
  runPrePlay,
  searchDeadKey,
  searchOf,
  addOutside,
  moveIn,
  groupOne,
  moveOut,
  namedTargetPool,
  outlineMoves,
  removeTerm,
  resolveTarget,
  settleGroup,
  takeApart,
  startCount,
  stopCount,
  stopsIntoCount,
  withCount,
  nameGroup,
  groupToName,
  emptyBattleRules,
  givingUpAtDamage,
  newFightRule,
  goalAimOf,
  goalTrialTerms,
  trialTermHolds,
  trialTermMet,
  aheadSearchOf,
  DEFAULT_AHEAD_SEARCH,
  targetFitsSide,
  withNot,
  withOff,
  type Cond,
  type CondGroup,
  type CondTerm,
  type PlanSkill,
  type MetricRef,
  type TargetPolicy,
} from "./plans";
import { planSkillIndex } from "./kits";
import gameSurface from "./gameSurface";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`plans: ${what}`);
};

const kept = normalizeFightHow({ way: "plan", superRaid: true, prePlay: "search" });
ok(
  kept.way === "plan" && kept.superRaid && kept.prePlay === "search",
  "a live way keeps its way, super raid and pre-play",
);
// Old ways (`ahead`, `bestAhead`) are the store's to move (step 35); here
// only the live shape is read.
{
  ok(normalizeFightHow({ way: "auto" }).prePlay === "off", "no pre-play stored reads off");
  ok(normalizeFightHow({ way: "auto", prePlay: "x" }).prePlay === "off", "a foreign one reads off");
}

// A foreign value reads as a fresh one, never as a crash.
ok(normalizeFightHow("quick").way === "auto", "a foreign how reads as fresh");
ok(normalizeFightHow({ way: "zoom" }).way === "auto", "an unknown way reads as fresh");
// A team stores no way: a stored one falls away.
ok(!("how" in normalizeTeamBattle({ how: { way: "plan" } })), "a team's way is not kept");
// The search lives on the plan: none stored reads 0 turns.
ok(normalizeTeamBattle({}).search.turns === 0, "a team without a search searches nothing");
ok(normalizeTeamBattle({ search: { turns: 8 } }).search.turns === 8, "a stored search is kept");

// A subject's pick, guarded at any depth: one this build does not know reads
// as "at least 1", a junk count or ranking takes its nearest legal value.
{
  const line = (pick: unknown) => ({
    t: "cond",
    id: "c",
    subject: { s: "enemy", pick },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "ref", subject: { s: "ally", pick: { p: "weakest" } }, metric: { m: "hpPct" } },
  });
  const picks = (pick: unknown) => {
    const b = normalizeTeamBattle({
      named: [
        { id: "n", name: "N", cond: { t: "group", id: "g", op: "and", terms: [line(pick)] } },
      ],
    });
    const c = b.named[0]!.cond.terms[0] as unknown as {
      subject: { pick: unknown };
      value: { subject: { pick: unknown } };
    };
    return [c.subject.pick, c.value.subject.pick];
  };
  const [any, ref] = picks({ p: "any" });
  ok(JSON.stringify(any) === '{"p":"atLeast","n":1}', "an unknown pick reads as at least 1");
  ok(JSON.stringify(ref) === '{"p":"atLeast","n":1}', "…in a compared value too");
  ok(JSON.stringify(picks({ p: "atLeast", n: 0 })[0]) === '{"p":"atLeast","n":1}', "n 0 is 1");
  ok(JSON.stringify(picks({ p: "atLeast", n: 2.7 })[0]) === '{"p":"atLeast","n":2}', "n is whole");
  ok(
    JSON.stringify(picks({ p: "ranked", by: "x" })[0]) ===
      '{"p":"ranked","by":{"dir":"lowest","metric":{"m":"hpPct"}}}',
    "a junk ranking is lowest HP %",
  );
}

// A plan-driven way without a plan is the game's to play — read and run.
ok(wayPlayed("plan", false) === "auto", "a planned battle without a plan is auto");
ok(wayPlayed("plan", true) === "plan", "a planned battle with a plan stays");
ok(wayPlayed("off", false) === "off", "a battle by hand needs no plan");
const planless = { plan: [], place: null, search: AHEAD_SEARCH_OFF };
const onPlan = { ...kept, way: "plan" as const, prePlay: "off" as const };
ok(effectiveWay(onPlan, planless) === "auto", "the team reads as it runs");
ok(
  switchesOf(onPlan, planless).auto && switchesOf(onPlan, planless).superRaid,
  "and ticks the game's auto box",
);
// BEST brings its own one-step plan: it never falls back to auto.
ok(wayPlayed("best", false) === "best", "BEST needs no battle plan");
ok(!switchesOf({ ...onPlan, way: "best" as const }, planless).auto, "BEST leaves the auto box off");
{
  const own: PlanNode[] = [{ kind: "giveup", id: "g" }];
  const team = { plan: own, place: null, search: AHEAD_SEARCH_OFF };
  const driven = teamDrivenBy({ way: "best", prePlay: "on" }, team);
  ok(
    driven.plan.length === 1 && driven.plan[0]!.kind === "best",
    "BEST drives with a lone BEST step",
  );
  ok(
    teamDrivenBy({ way: "plan", prePlay: "off" }, team).plan === own,
    "a plan way drives with the team's plan",
  );
  // Pre-play with the game's Auto: the run drives one
  // auto-rest step, the box starts off and the step turns it on.
  const auto = { way: "auto" as const, superRaid: false, prePlay: "on" as const };
  const autoDriven = teamDrivenBy(auto, team);
  ok(
    autoDriven.plan.length === 1 && autoDriven.plan[0]!.kind === "auto",
    "Auto + pre-play drives one auto step",
  );
  ok(runDrives(auto, team), "…so the run drives");
  ok(!switchesOf(auto, team).auto, "…and the auto box starts off");
  ok(switchesOf({ ...auto, prePlay: "off" }, team).auto, "Auto alone ticks the box");
  ok(!runDrives({ ...auto, prePlay: "off" }, team), "…and does not drive");
}

// Where pre-play cannot apply, and why.
{
  const dungeon = { t: "dungeon", stageId: 1 } as never;
  const tag = { t: "arena3x3", max_team_power: null } as never;
  const live = { t: "liveArena" } as never;
  ok(prePlayDeadKey("plan", dungeon) === null, "a plan at a dungeon pre-plays");
  ok(prePlayDeadKey("auto", dungeon) === null, "so does Auto");
  ok(prePlayDeadKey("quick", dungeon) === "prePlay.deadQuickReason", "Quick battle cannot");
  ok(prePlayDeadKey("off", dungeon) === "prePlay.deadByHandReason", "by hand cannot");
  ok(prePlayDeadKey("background", dungeon) === "prePlay.deadBackgroundReason", "nor Background");
  ok(prePlayDeadKey("plan", tag) === "prePlay.deadTagTeamReason", "nor Tag Team");
  ok(prePlayDeadKey("plan", live) === "prePlay.deadLiveReason", "nor Live Arena");
  const far = { ...AHEAD_SEARCH_OFF, turns: 8 };
  ok(searchDeadKey("plan", far) === null, "a plan with numbers searches");
  ok(searchDeadKey("best", far) === "prePlay.searchBestReason", "Best move never searches");
  ok(searchDeadKey("auto", far) === "prePlay.searchAutoReason", "nor Auto");
  ok(searchDeadKey("plan", null) === "prePlay.searchNoPlanReason", "nor a team without a plan");
  ok(searchDeadKey("plan", AHEAD_SEARCH_OFF) === "prePlay.searchZeroReason", "nor 0 turns");
  // As a run plays it: a dead search plays On, a dead pre-play plays Off.
  ok(prePlayPlayed("search", "best", dungeon, far) === "on", "Best + search plays on");
  ok(prePlayPlayed("search", "plan", dungeon, far) === "search", "plan + search searches");
  ok(prePlayPlayed("on", "quick", dungeon, far) === "off", "Quick + on plays off");
  const team = { plan: [{ kind: "giveup", id: "g" }] as PlanNode[], place: dungeon, search: far };
  ok(runPrePlay({ way: "plan", prePlay: "search" }, team) === "search", "the run searches");
  ok(searchOf({ way: "plan", prePlay: "search" }, team) === far, "with the team's numbers");
  ok(searchOf({ way: "plan", prePlay: "on" }, team).turns === 0, "On searches nothing");
}

// A stored map of pre-plays: each value read, a foreign one off.
{
  const byId = prePlaysByIdOf({ 3: "search", 4: null, 5: "on" });
  ok(byId["3"] === "search" && byId["4"] === "off" && byId["5"] === "on", "a map, each read");
}
const quickSw = switchesOf({ ...kept, way: "quick" as const }, planless);
ok(quickSw.quick && quickSw.auto, "quick keeps the auto box ticked");

// ---- a condition term moves between rails (`moveTerm`) ----
const lit = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "self" },
  metric: { m: "hpPct" },
  cmp: "lt",
  value: { v: "lit", n: 50 },
});
const tree: CondGroup = {
  t: "group",
  id: "g",
  op: "and",
  terms: [lit("a"), { t: "group", id: "n", op: "or", terms: [lit("b"), lit("c")] }, lit("d")],
};
const ids = (g: CondGroup): string =>
  g.terms.map((x) => (x.t === "group" ? `${x.id}[${ids(x)}]` : x.id)).join(",");
/** A move inside ONE condition, as its saved shape ("refused" = null). */
const within = (g: CondGroup, termId: string, groupId: string, gap: number) => {
  const moved = moveTerm(g, g, termId, groupId, gap);
  return moved ? ids(moved.to) : "refused";
};
ok(within(tree, "a", "g", 3) === "n[b,c],d,a", "a term moves down its own rail");
ok(within(tree, "d", "n", 1) === "a,n[b,d,c]", "a term moves into a nested rail");
ok(within(tree, "b", "g", 0) === "b,a,c,d", "and out of one, which melts into the term it keeps");
const single: CondGroup = { ...tree, terms: [lit("a"), { ...tree, id: "n", terms: [lit("b")] }] };
ok(within(single, "b", "g", 0) === "b,a", "a nested rail the move empties goes with it");
ok(moveTerm(tree, tree, "n", "n", 0) === null, "a group never lands in itself");
ok(moveTerm(tree, tree, "zz", "g", 0) === null, "an unknown term moves nothing");
ok(moveTerm(tree, tree, "a", "zz", 0) === null, "nor does an unknown rail");
ok(moveTerm(tree, tree, "a", "b", 0) === null, "a condition is no rail to land in");

// ---- only a plan that reads a damage number is asked for one ----
const planOf = (cond: Cond) => ({ nodes: [{ ...newIfNode(), cond: { ...tree, terms: [cond] } }] });
ok(!planReadsEstimates(planOf(lit("a")) as never), "a plan on HP reads no estimate");
ok(
  planReadsEstimates(planOf({ ...lit("a"), metric: { m: "estMin", skill: 0 } }) as never),
  "a plan on a damage estimate does",
);
ok(
  !planReadsEstimates(planOf({ ...lit("a"), metric: { m: "affinity" } }) as never),
  "affinity is a fixed fact, not a damage number",
);

// ---- …and between two conditions (another rule's IF, another skill priority's IF) ----
const deep: CondGroup = {
  t: "group",
  id: "g",
  op: "and",
  terms: [
    lit("a"),
    {
      t: "group",
      id: "n",
      op: "or",
      terms: [lit("b"), { t: "group", id: "m", op: "and", terms: [lit("c")] }],
    },
  ],
};
const other: CondGroup = { t: "group", id: "o", op: "and", terms: [lit("x"), lit("y")] };
const across = moveTerm(deep, other, "a", "o", 1)!;
ok(ids(across.to) === "x,a,y", "a condition crosses roots");
ok(
  across.from.id === "g" && across.from.op === "or" && ids(across.from) === "b,m[c]",
  "and the root it left, holding one group, takes that group over",
);
const group = moveTerm(deep, other, "n", "o", 2)!;
ok(
  ids(group.from) === "a" && ids(group.to) === "x,y,n[b,m[c]]",
  "a group crosses with everything in it, ids and all",
);
ok(moveTerm(deep, deep, "n", "m", 0) === null, "a group never lands in its own descendant");
ok(moveTerm(deep, other, "zz", "o", 0) === null, "an unknown term crosses nothing");
const lone: CondGroup = { t: "group", id: "l", op: "and", terms: [lit("z")] };
const emptied = moveTerm(lone, other, "z", "o", 0)!;
ok(
  emptied.from.id === "l" && emptied.from.terms.length === 0 && ids(emptied.to) === "z,x,y",
  "a ROOT the move empties stays, empty",
);
const lastOfNested = moveTerm(deep, other, "c", "o", 0)!;
ok(ids(lastOfNested.from) === "a,b", "a rail emptied across roots goes, and the one it left melts");
ok(deep.terms.length === 2 && other.terms.length === 2, "and the inputs are left as they were");

// ---- the OUTLINE: Move in and Move out undo each other ----
{
  const shape = (t: CondTerm): string =>
    (t.not ? "not " : "") + (t.t !== "group" ? t.id : `${t.op}(${t.terms.map(shape).join(",")})`);
  const g = (id: string, op: "and" | "or", terms: CondTerm[], not?: true): CondGroup => ({
    t: "group",
    id,
    op,
    terms,
    ...(not && { not }),
  });
  // The case that asked for it: or(and(a,b), and(c,d)) and a line beside it all.
  const windows = g("r", "or", [
    g("w1", "and", [lit("a"), lit("b")]),
    g("w2", "and", [lit("c"), lit("d")]),
  ]);
  const outside = addOutside(windows, lit("e"))!;
  ok(shape(outside) === "and(or(and(a,b),and(c,d)),e)", "a line outside everything");
  ok(outside.id === "r", "the root keeps its id");
  ok(shape(removeTerm(outside, "e")!) === shape(windows), "removing it gives the condition back");
  ok(
    addOutside(g("r", "and", [lit("a")]), lit("e")) === null,
    "a root binding nothing takes it inside",
  );
  // Move out on the top level does the same to a line added inside.
  const inside = g("r", "or", [...windows.terms, lit("e")]);
  const out = moveOut(inside, "e")!;
  ok(shape(out) === "and(or(and(a,b),and(c,d)),e)" && out.id === "r", "Move out wraps the rest");
  ok(shape(moveIn(out, "e")!) === shape(inside), "and Move in undoes it");
  ok(moveOut(out, "e") === null, "a top level of two is a flip, not a move");
  // Move in under a LINE: a new group of the two, by the other operator.
  const flat = g("r", "and", [lit("a"), lit("b"), lit("c")]);
  const joined = moveIn(flat, "c")!;
  ok(shape(joined) === "and(a,or(b,c))", "the line above and this one become a group");
  ok(shape(moveOut(joined, "c")!) === "and(a,b,c)", "Move out undoes it: the pair melts");
  ok(
    moveIn(g("r", "and", [lit("a"), lit("b")]), "b") === null,
    "two that ARE the group do not join",
  );
  ok(moveIn(flat, "a") === null, "nothing is above the first line");
  // Make a group: one line on its own, by the other operator, kept as one.
  const grouped = groupOne(flat, "b")!;
  ok(shape(grouped) === "and(a,or(b),c)", "a line becomes a group of its own");
  ok(groupOne(grouped, grouped.terms[1].id) === null, "a group is not grouped again");
  ok(groupOne(flat, "r") === null, "the root has no group to stand in");
  // Move in under a GROUP: its last line.
  const nested = g("r", "and", [lit("a"), g("n", "or", [lit("b"), lit("c")]), lit("d")]);
  const intoGroup = moveIn(nested, "d")!;
  ok(shape(intoGroup) === "and(a,or(b,c,d))", "a line joins the group above");
  ok(shape(moveOut(intoGroup, "d")!) === shape(nested), "and Move out undoes that too");
  ok(
    shape(
      moveOut(g("r", "and", [lit("a"), g("n", "or", [lit("b"), lit("c"), lit("d")])]), "d")!,
    ) === "and(a,or(b,c),d)",
    "a nested line moves out to right after its group",
  );
  // A group that melts hands on its NOT and its off switch.
  const negated = g("r", "and", [lit("a"), g("n", "or", [lit("b"), lit("c")], true)]);
  ok(
    shape(removeTerm(negated, "c")!) === "and(a,not b)",
    "a negated pair melts into a negated line",
  );
  const offPair = g("r", "and", [lit("a"), withOff(g("n", "or", [lit("b"), lit("c")]), true)]);
  const kept = removeTerm(offPair, "c")!.terms[1];
  ok(kept.id === "b" && kept.off === true, "an off pair melts into an off line");
  ok(
    shape(settleGroup(g("r", "or", [g("n", "and", [lit("a"), lit("b")], true)]), "r")) ===
      "not and(a,b)",
    "a root holding one group takes it over, NOT and all",
  );
  const offTaken = removeTerm(offPair, "a")!;
  ok(
    offTaken.terms.every((t) => t.off === true),
    "a root taking over an off group keeps its lines off",
  );
  // Take apart.
  const pair = g("r", "or", [lit("a"), g("n", "and", [lit("b"), lit("c")])]);
  ok(shape(takeApart(pair, "n")!) === "or(a,b,c)", "a group's lines join the group around it");
  ok(takeApart(negated, "n") === null, "a negated group keeps its lines");
  // The menu says what each move does, from where the term stands.
  const says = outlineMoves(joined, "c")!;
  ok(says.in.off && says.in.say === "cond.move.pairOr", "a pair says to flip its word");
  ok(says.out.say === "cond.move.outAfterGoesOr", "Move out warns that the pair goes");
  ok(says.apart === null, "a line has nothing to take apart");
  ok(outlineMoves(inside, "e")!.out.say === "cond.move.outRestAnd", "the top level names the word");
  ok(outlineMoves(out, "e")!.in.say === "cond.move.inGroupGoesAnd", "joining the only group warns");
  ok(outlineMoves(pair, "n")!.apart?.say === "cond.apartOr", "Take apart names the word around");
  ok(outlineMoves(pair, "r") === null, "the root has no menu");
}

// An EMPTY condition never holds -------------------------------------------
// A condition dragged out of a rule leaves its root empty. Logic's "an empty
// AND is true" would make a give-up rule give EVERY battle up, so an empty
// group — either operator — decides nothing.
for (const op of ["and", "or"] as const) {
  const emptied = {
    id: "r1",
    cond: { t: "group", id: "g", op, terms: [] },
    action: { a: "giveUp" },
  };
  const trace = evaluateRules(
    [emptied] as Parameters<typeof evaluateRules>[0],
    {} as Parameters<typeof evaluateRules>[1],
    [],
  );
  ok(trace.fired === null, `an empty ${op} group fires no rule`);
  ok(trace.truth.get("r1") === false, `an empty ${op} group reads as not holding`);
}

// ---- the trials a play-ahead STILL PLAYING has landed (`trialsAfter`) ----
// 27 trials, ids 100…126; the first chain's Easy tier is done on turn 4 and
// its Normal tier is half way.
const trialList = Array.from({ length: 27 }, (_, i) => ({
  id: 100 + i,
  started: i < 2,
  progress: i === 0 ? 10 : i === 1 ? 5 : 0,
  target: 10,
  based_on_damage: false,
  completed_on_turn: i === 0 ? 4 : null,
}));
const trialsNow = trialStateOf(trialList)!;
ok(trialStateOf([]) === null, "an empty read is no trials");
// The turn a tier lands on is the BOSS's own, never the battle's: a move of
// ours lands on the last turn the boss had played by then.
const trialsThen = trialsAfter(trialsNow, [
  { actorIsPlayer: false, actorTurn: 7, trialsDone: [] },
  { actorIsPlayer: true, actorTurn: 30, trialsDone: [101] },
  { actorIsPlayer: false, actorTurn: 8, trialsDone: [103] },
  // An id the board cannot place, and one already done: neither counts.
  { actorIsPlayer: true, actorTurn: 31, trialsDone: [999, 100] },
]);
ok(trialsNow.done === 1 && trialsThen.done === 3, "the rows' trials are counted as landed");

// ---- how far a rule is from flipping (`ruleDistance`) ----
// trialsNow: 1 done; the first chain at its Normal tier, half way (50).
{
  const fightOn = (trials: typeof trialsNow) =>
    ({
      fight: { timeline: [], elapsedS: null, outcome: null, trials },
    }) as unknown as Parameters<typeof evaluateRules>[1];
  const done = (cmp: Cond["cmp"], n: number): Cond => ({
    t: "cond",
    id: `done${cmp}${n}`,
    subject: { s: "battle" },
    metric: { m: "trialsDone" },
    cmp,
    value: { v: "lit", n },
  });
  const tier = (cmp: Cond["cmp"], n: number): Cond => ({
    t: "cond",
    id: `tier${cmp}${n}`,
    subject: { s: "battle" },
    metric: { m: "trial", chain: trialsNow.chains[0]!.chain, q: "tier" },
    cmp,
    value: { v: "lit", n },
  });
  const rule = (op: "and" | "or", terms: Cond[]) =>
    ({ id: "r", cond: { t: "group", id: "g", op, terms }, action: { a: "giveUp" } }) as Parameters<
      typeof ruleDistance
    >[0];
  const dist = (r: ReturnType<typeof rule>, want: boolean, trials = trialsNow) =>
    ruleDistance(r, fightOn(trials), [], want);
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  // 1 done, plus the half-way chain's 0.5 spread over 9 chains.
  const fine = 1 + 0.5 / 9;
  ok(near(dist(rule("and", [done("lt", 3)]), false), (3 - fine) / 3), "trials done: the gap to 3");
  ok(
    dist(rule("and", [done("lt", 3)]), false, trialsThen) === 0,
    "a rule that reads so already: 0",
  );
  ok(
    near(dist(rule("and", [done("gte", 3)]), true), (3 - fine) / 3),
    "to start holding: the same gap",
  );
  // The chain's tier is 1 and half way: 1.5 of the way to tier 3.
  const twoTrue = [tier("neq", 3), done("gte", 1)];
  ok(near(dist(rule("and", twoTrue), false), 0.5), "an AND stops holding at its nearest line");
  ok(near(dist(rule("or", twoTrue), false), 1.5), "an OR needs every line to flip: summed");
  ok(
    dist(rule("and", [done("lt", 3)]), false) >
      dist(rule("and", [done("lt", 3)]), false, trialsThen),
    "more trials done is nearer",
  );
}
ok(
  trialsThen.chains[0].tiers[1].done && trialsThen.chains[0].tiers[1].turn === 7,
  "a move of ours lands a tier on the last turn the boss had played",
);
ok(trialsThen.chains[1].tiers[0].turn === 8, "the boss's own move lands it on that turn");
ok(
  trialsAfter(trialsNow, [{ actorIsPlayer: true, trialsDone: [101] }]).chains[0].tiers[1].turn ===
    null,
  "before the boss has played a move of the play-ahead the turn is unknown",
);
ok(
  trialsAfter(trialsNow, [{ actorIsPlayer: true, trialsDone: [101] }], 6).chains[0].tiers[1]
    .turn === 6,
  "…unless the caller knows where the boss stood as it began",
);
ok(
  trialsThen.chains[0].tier === 2 && trialsThen.chains[0].progress === 0,
  "the chain moves on to its next tier, which starts from nothing",
);
ok(trialsThen.chains[1].tiers[0].done, "another chain's tier lands too");
ok(trialsThen.chains[0].tiers[0].turn === 4, "a tier already done keeps the turn it landed on");
ok(trialsNow.chains[0].tiers[1].done === false, "the live state is left as it was");
ok(trialsAfter(trialsNow, [{}]) === trialsNow, "rows that landed nothing change nothing");

// ---- HOW MANY of one effect (`effectCount`) ----
// A poison is placed once per cast and they stack: three on the boss is a
// count, where "has effect" only says one is there.
{
  const fx = (kind: string, type_id: number, turn_left = 2) => ({
    kind,
    type_id,
    category: null,
    turn_left,
  });
  // `hp` is what tells the evaluator a unit from a side.
  const foe = (id: number, effects: unknown[]) => ({
    id,
    owner_id: 1,
    hp: 1000,
    effects,
    status: [],
  });
  const boss = foe(9, [fx("Poison", 80), fx("Poison", 80), fx("Poison", 81), fx("Weaken", 350)]);
  const add = foe(10, [fx("Poison", 80)]);
  const me = { id: 1, owner_id: 0, hp: 1000, effects: [], status: [] };
  const snapshot = {
    in_battle: true,
    teams: [
      { index: 0, is_player: true, units: [me] },
      { index: 1, is_player: false, units: [boss, add] },
    ],
  };
  const holds = (subject: unknown, metric: unknown, n: number) => {
    const rule = {
      id: "r",
      cond: {
        t: "group",
        id: "g",
        op: "and",
        terms: [{ t: "cond", id: "c", subject, metric, cmp: "gte", value: { v: "lit", n } }],
      },
      action: { a: "giveUp" },
    };
    const trace = evaluateRules(
      [rule] as Parameters<typeof evaluateRules>[0],
      {
        unit: me,
        allies: [me],
        enemies: [boss, add],
        snapshot,
        estimates: null,
        fight: null,
      } as unknown as Parameters<typeof evaluateRules>[1],
      [],
    );
    return trace.truth.get("c");
  };
  const anyEnemy = { s: "enemy", pick: { p: "atLeast", n: 1 } };
  const poison = { m: "effectCount", kind: "Poison" };
  ok(holds(anyEnemy, poison, 3) === true, "an enemy wears three poisons");
  ok(holds(anyEnemy, poison, 4) === false, "…and not four: the add's is not the boss's");
  // A RANKED subject is the one unit first by its reading.
  const ranked = (dir: string) => ({
    s: "enemy",
    pick: { p: "ranked", by: { dir, metric: poison } },
  });
  ok(holds(ranked("highest"), poison, 3) === true, "the most poisoned enemy is the boss");
  ok(holds(ranked("lowest"), poison, 2) === false, "the least poisoned is the add, with one");
  ok(
    holds(anyEnemy, { ...poison, tier: 80 }, 2) === true &&
      holds(anyEnemy, { ...poison, tier: 80 }, 3) === false,
    "a tier counts only its own",
  );
  ok(holds({ s: "enemies" }, poison, 4) === true, "a side counts across its units");
  ok(
    holds(anyEnemy, { m: "effectCount", kind: "Bomb" }, 1) === false,
    "none placed is a count of 0",
  );

  // The turns left, ADDED UP: the boss's three poisons of 2 turns each read 6,
  // where "turns left" reads the longest (2). A permanent effect adds nothing.
  const turnsSum = { m: "effectTurnsSum", kind: "Poison" };
  ok(
    holds(anyEnemy, turnsSum, 6) === true && holds(anyEnemy, turnsSum, 7) === false,
    "every copy's turns are added up",
  );
  ok(
    holds(anyEnemy, { m: "effectTurns", kind: "Poison" }, 3) === false,
    "…while the longest is still 2",
  );
  ok(holds({ s: "enemies" }, turnsSum, 8) === true, "a side adds up across its units");
  boss.effects.push(fx("Poison", 80, -1));
  ok(holds(anyEnemy, turnsSum, 7) === false, "a permanent effect has no turns to add");
}

// ---- PROTECTED effects: "cast the strip only if the boss's Block Debuffs is
// unprotected" — the filter judges from OUR side ----
{
  const [fromEnemies, fully] = gameSurface.battle.effect.protectionModes;
  const C = gameSurface.battle.effectCategories;
  const fx = (category: string, mode: string | null) => ({
    kind: "BlockDebuff",
    type_id: 100,
    category,
    turn_left: 2,
    protection: mode ? { mode, chance: null } : null,
  });
  const unit = (id: number, owner_id: number, effects: unknown[]) => ({
    id,
    owner_id,
    hp: 1000,
    effects,
    status: [],
  });
  const holds = (boss: unknown, me: unknown, subject: unknown, metric: unknown) => {
    const rule = {
      id: "r",
      cond: {
        t: "group",
        id: "g",
        op: "and",
        terms: [{ t: "cond", id: "c", subject, metric, cmp: "gte", value: { v: "lit", n: 1 } }],
      },
      action: { a: "giveUp" },
    };
    const snapshot = {
      in_battle: true,
      teams: [
        { index: 0, is_player: true, units: [me] },
        { index: 1, is_player: false, units: [boss] },
      ],
    };
    const trace = evaluateRules(
      [rule] as Parameters<typeof evaluateRules>[0],
      {
        unit: me,
        allies: [me],
        enemies: [boss],
        snapshot,
        estimates: null,
        fight: null,
      } as unknown as Parameters<typeof evaluateRules>[1],
      [],
    );
    return trace.truth.get("c");
  };
  const anyEnemy = { s: "enemy", pick: { p: "atLeast", n: 1 } };
  const open = { m: "effect", kind: "BlockDebuff", when: "now", prot: "open" };
  const me = unit(1, 0, []);
  ok(
    holds(unit(9, 1, [fx(C.buff, null)]), me, anyEnemy, open) === true,
    "a plain Block Debuffs is ours to strip",
  );
  ok(
    holds(unit(9, 1, [fx(C.buff, fromEnemies)]), me, anyEnemy, open) === false,
    "a Block Debuffs protected from its enemies is not — we are those enemies",
  );
  ok(
    holds(unit(9, 1, [fx(C.buff, fromEnemies)]), me, anyEnemy, { ...open, prot: "protected" }) ===
      true,
    "…and counts as protected",
  );
  ok(
    holds(unit(9, 1, [fx(C.buff, fromEnemies)]), me, anyEnemy, { ...open, prot: undefined }) ===
      true,
    "no filter counts it either way",
  );
  // On OUR side: our own buff protected from enemies is still ours to take
  // off; a fully protected one is nobody's.
  const self = { s: "self" };
  const buffs = { m: "buffCount", prot: "open" };
  ok(
    holds(unit(9, 1, []), unit(1, 0, [fx(C.buff, fromEnemies)]), self, buffs) === true,
    "our own buff, ours to take off",
  );
  ok(
    holds(unit(9, 1, []), unit(1, 0, [fx(C.buff, fully)]), self, buffs) === false,
    "fully protected is nobody's",
  );
  // AT LEAST n: each unit is asked on its own, n of them must hold — "at
  // least 2 enemies · unprotected buffs ≥ 1".
  const enemies = { s: "enemy", pick: { p: "atLeast", n: 2 } };
  const two = (boss: unknown, n = 1, metric: unknown = buffs) => {
    const rule = {
      id: "r",
      cond: {
        t: "group",
        id: "g",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "c",
            subject: enemies,
            metric,
            cmp: "gte",
            value: { v: "lit", n },
          },
        ],
      },
      action: { a: "giveUp" },
    };
    const snapshot = {
      in_battle: true,
      teams: [
        { index: 0, is_player: true, units: [me] },
        { index: 1, is_player: false, units: boss as unknown[] },
      ],
    };
    const input = {
      unit: me,
      allies: [me],
      enemies: boss,
      snapshot,
      estimates: null,
      fight: null,
    } as unknown as Parameters<typeof evaluateRules>[1];
    return evaluateRules([rule] as Parameters<typeof evaluateRules>[0], input, []).truth.get("c");
  };
  ok(
    two([unit(9, 1, [fx(C.buff, null), fx(C.buff, null)]), unit(8, 1, [])]) === false,
    "one enemy with two open buffs is one unit",
  );
  ok(
    two([unit(9, 1, [fx(C.buff, null)]), unit(8, 1, [fx(C.buff, null)])]) === true,
    "two enemies with one open buff each are two",
  );
  ok(
    two([unit(9, 1, [fx(C.buff, null)]), unit(8, 1, [fx(C.buff, fromEnemies)])]) === false,
    "a protected buff does not count its unit",
  );
  const open2 = [fx(C.buff, null), fx(C.buff, null)];
  ok(
    two([unit(9, 1, open2), unit(8, 1, [fx(C.buff, null)])], 2) === false,
    "≥ 2 buffs each: one enemy with one is not enough",
  );
  ok(two([unit(9, 1, open2), unit(8, 1, open2)], 2) === true, "…two with two each is");
  // DIFFERENT KINDS: two copies of one buff are one kind.
  const kinds = { ...buffs, kinds: true };
  const other = { ...fx(C.buff, null), kind: "Shield" };
  ok(two([unit(9, 1, open2), unit(8, 1, open2)], 2, kinds) === false, "two copies are one kind");
  ok(
    two([unit(9, 1, [...open2, other]), unit(8, 1, [fx(C.buff, null), other])], 2, kinds) === true,
    "…two kinds each are two",
  );
}

// ---- TURNED OFF: a condition, a group or a skill priority that stays and no longer counts ----
{
  const me = { id: 1, owner_id: 0, hp: 400, effects: [], status: [], stats: {}, skills: [] };
  const input = {
    unit: me,
    allies: [me],
    enemies: [],
    snapshot: { in_battle: true, teams: [{ index: 0, is_player: true, units: [me] }] },
    estimates: null,
    fight: null,
  } as unknown as Parameters<typeof evaluateRules>[1];
  // HP is 400: "below 500" holds, "below 100" does not.
  const hp = (id: string, n: number, off?: true): Cond => ({
    t: "cond",
    id,
    subject: { s: "self" },
    metric: { m: "hp" },
    cmp: "lt",
    value: { v: "lit", n },
    ...(off && { off }),
  });
  const rule = (terms: (Cond | CondGroup)[]) =>
    [
      { id: "r", cond: { t: "group", id: "g", op: "and", terms }, action: { a: "giveUp" } },
    ] as Parameters<typeof evaluateRules>[0];
  const verdict = (terms: (Cond | CondGroup)[]) => evaluateRules(rule(terms), input, []);

  ok(verdict([hp("a", 500), hp("b", 100)]).truth.get("r") === false, "one term fails the AND");
  const rested = verdict([hp("a", 500), hp("b", 100, true)]);
  ok(rested.truth.get("r") === true, "turned off, the failing term no longer counts");
  ok(!rested.truth.has("b"), "and wears no truth of its own");
  ok(verdict([hp("a", 500, true)]).truth.get("r") === false, "with every term off nothing holds");
  const nested: CondGroup = { t: "group", id: "n", op: "and", terms: [hp("c", 100)], off: true };
  ok(verdict([hp("a", 500), nested]).truth.get("r") === true, "a group turns off whole");
  // A whole battle goal rule turns off: not read, never acts, does not count.
  const offRule = [{ ...rule([hp("a", 500)])[0], off: true as const }];
  const offTrace = evaluateRules(offRule, input, []);
  ok(offTrace.fired === null && !offTrace.truth.has("r"), "a rule turned off never acts");
  ok(!ruleCounts(offRule[0]), "and does not count");

  // A skill priority turned off is skipped, and says why; the next one acts.
  const plan = (off?: true) => ({
    nodes: [
      { kind: "giveup", id: "end", ...(off && { off }) },
      { kind: "auto", id: "turn" },
    ],
  });
  const on = evaluatePlan(plan() as Parameters<typeof evaluatePlan>[0], input);
  ok(on.decision.action === "giveup", "the first step acts");
  const skipped = evaluatePlan(plan(true) as Parameters<typeof evaluatePlan>[0], input);
  ok(
    skipped.decision.action !== "giveup" && skipped.fired.has("turn"),
    "turned off, it is passed over",
  );
  const why = skipped.blocked.get("end");
  ok(why?.r === "key" && why.key === "plan.why.switchedOff", "and its dot says why");

  // A fresh IF is empty: no condition, no step, no ELSE.
  const fresh = newIfNode();
  ok(
    fresh.kind === "if" &&
      fresh.cond.terms.length === 0 &&
      fresh.then.length === 0 &&
      fresh.else.length === 0,
    "a fresh IF has no condition, no step and no ELSE",
  );
  const idle = evaluatePlan(
    { nodes: [{ ...fresh }, { kind: "auto", id: "turn" }] } as Parameters<typeof evaluatePlan>[0],
    input,
  );
  ok(idle.truth.get(fresh.id) === false && idle.fired.has("turn"), "and it decides nothing");
  ok(withOff(withOff(hp("z", 1), true), false).off === undefined, "back on, the key is gone");
}

// ---- NOT on a group, and "not equal" ----
{
  const me = { id: 1, owner_id: 0, hp: 400, effects: [], status: [], stats: {}, skills: [] };
  const input = {
    unit: me,
    allies: [me],
    enemies: [],
    snapshot: { in_battle: true, teams: [{ index: 0, is_player: true, units: [me] }] },
    estimates: null,
    fight: null,
  } as unknown as Parameters<typeof evaluateRules>[1];
  const hp = (id: string, cmp: Cond["cmp"], n: number): Cond => ({
    t: "cond",
    id,
    subject: { s: "self" },
    metric: { m: "hp" },
    cmp,
    value: { v: "lit", n },
  });
  const holds = (cond: CondGroup) =>
    evaluateRules(
      [{ id: "r", cond, action: { a: "giveUp" } }] as Parameters<typeof evaluateRules>[0],
      input,
      [],
    ).truth.get("r");
  const group = (op: "and" | "or", terms: (Cond | CondGroup)[], not?: true): CondGroup => ({
    t: "group",
    id: `g${terms.length}${op}${not ?? ""}`,
    op,
    terms,
    ...(not && { not }),
  });

  // HP is 400.
  ok(holds(group("and", [hp("a", "neq", 25)])) === true, "400 is not 25");
  ok(holds(group("and", [hp("a", "neq", 400)])) === false, "and it is not not 400");

  const both = [hp("a", "lt", 500), hp("b", "lt", 100)]; // true, false
  ok(holds(group("and", both)) === false && holds(group("and", both, true)) === true, "NOT all");
  ok(holds(group("or", both)) === true && holds(group("or", both, true)) === false, "NOT any");
  // A nested group negates on its own, inside a plain one.
  const inner = group("or", [hp("c", "lt", 100)], true); // NOT(false) = true
  ok(holds(group("and", [hp("a", "lt", 500), inner])) === true, "a nested group negates alone");
  // Nothing to negate is still nothing: a rule must not start firing always.
  ok(holds(group("and", [], true)) === false, "an empty group never holds, negated or not");
  // Unknown stays unknown: an unreadable trial is not "not done".
  const trial = {
    t: "cond",
    id: "t",
    subject: { s: "battle" },
    metric: { m: "trialsDone" },
    cmp: "gte",
    value: { v: "lit", n: 1 },
  } as Cond;
  ok(holds(group("and", [trial], true)) === null, "NOT of unknown is unknown");
  ok(
    withNot(withNot(group("and", both), true), false).not === undefined,
    "un-negated, the key is gone",
  );

  // A battle goal rule's text is the ONE reading of a condition (`groupCondText`):
  // a line switched off is not said, and a NOT is. The stand-in translator
  // spells a key with its values, so the two compare.
  const say = ((key: string, values?: Record<string, unknown>) =>
    `${key}${values ? JSON.stringify(values) : ""}`) as unknown as Parameters<
    typeof groupCondText
  >[0];
  const cond = group("and", [hp("on", "lt", 50), withOff(hp("gone", "gt", 10), true)], true);
  const asRule = ruleCondText(say, { id: "r", cond, action: { a: "giveUp" } }, []);
  ok(asRule === groupCondText(say, cond, []), "a rule's text is the group's");
  ok(asRule.startsWith("condText.not"), "a negated group says so");
  ok(!asRule.includes("cond.joinAnd"), "a line switched off is not joined in");

  // A LINE takes a NOT of its own, read and said the
  // way a group's is.
  ok(holds(group("and", [withNot(hp("a", "lt", 500), true)])) === false, "a negated line swaps");
  ok(holds(group("and", [withNot(trial, true)])) === null, "a negated unknown line stays unknown");
  const lineText = groupCondText(say, group("and", [withNot(hp("x", "lt", 1), true)]), []);
  ok(lineText.startsWith("condText.not"), "a negated line says so");
}

// ---- what the At the end lane answers a battle NO rule matched ----
// A lane that has a rule answers with its own Otherwise; one that has said
// nothing reads whether the battle was won. A rule kept but switched
// off — at any depth — has said nothing.
{
  type Rules = Parameters<typeof atEndVerdict>[0];
  const cond = (off?: true) => ({ t: "cond", id: "c", ...(off ? { off } : {}) });
  const rule = (terms: unknown[]) =>
    ({ id: "r", cond: { t: "group", id: "g", op: "or", terms }, action: { a: "retry" } }) as never;
  const lane = (...atEnd: unknown[]) =>
    ({
      during: [],
      atEnd,
      otherwise: "accept",
      retry: { max: null, then: "accept" },
    }) as Rules;
  ok(ruleCounts(rule([cond()])), "a rule with a condition counts");
  ok(!ruleCounts(rule([])), "an emptied rule does not");
  ok(!ruleCounts(rule([cond(true)])), "nor one whose only condition is switched off");
  const nested = { t: "group", id: "n", op: "and", terms: [cond()] };
  ok(ruleCounts(rule([nested])), "a condition in a nested group counts");
  ok(!ruleCounts(rule([{ ...nested, off: true }])), "a nested group switched off does not");
  ok(
    atEndVerdict(lane(rule([cond()])), null, false) === "accept",
    "a lane with a rule: its Otherwise",
  );
  const target = { ...lane(rule([cond()])), otherwise: "retry" } as Rules;
  ok(
    atEndVerdict(target, null, true) === "retry",
    "Otherwise → retry: a result no rule matched is retried, even a win",
  );
  const stop = {
    id: "s",
    cond: { t: "group", id: "g", op: "or", terms: [] },
    action: { a: "stopQueue" },
  };
  ok(atEndVerdict(target, stop as never, null) === "stopQueue", "the rule that held answers first");
  ok(atEndVerdict(lane(), null, true) === "accept", "no rule: a battle won is accepted");
  ok(atEndVerdict(lane(), null, false) === "retry", "no rule: a battle lost is retried");
  ok(atEndVerdict(lane(), null, null) === null, "no rule, no verdict: unknown");
  ok(
    atEndVerdict(lane(rule([cond(true)])), null, false) === "retry",
    "a rule switched off is no rule",
  );
  ok(verdictMeets("stopQueue") === true, "a stop meets the goal: it is the result the user keeps");
  ok(verdictMeets("retry") === false, "a retry does not");
}

// ---- the seeded plan: phases by place, big skills inside, A1 never written ----
// The one thing that must not rot: what cuts a mode's phases. A place whose
// clock we got wrong seeds a plan that never fires the way it reads.
{
  const skill = (type_id: number, form?: number, extra?: { passive?: true; metamorph?: true }) =>
    ({
      name: null,
      type_id,
      cooldown: 0,
      side: "enemy",
      ...(form ? { form } : {}),
      ...extra,
    }) as never;
  // A four-skill kit: the seed takes A4, A3, A2 — biggest first — and never A1.
  const fourSkills = [skill(1), skill(2), skill(3), skill(4)] as never as PlanSkill[];
  const kits = () => fourSkills;
  const who = [{ type_id: 10, name: "A" }];
  const place = (p: unknown) => p as Parameters<typeof seedPlan>[0];

  const three = seedPlan(place({ t: "stage", stageId: 1 }), who, kits);
  ok(three.length === 4, "three rounds seed three IFs and an AUTO");
  ok(three[3]?.kind === "auto", "the TURN step comes last, so an unclaimed turn still plays");
  const rounds = three.slice(0, 3).map((n) => {
    const c = n.kind === "if" ? n.cond.terms[0] : null;
    return c && c.t === "cond" && c.value.v === "lit" ? c.value.n : -1;
  });
  ok(rounds.join(",") === "1,2,3", "the rounds are 1, 2, 3");
  const then = three[0]?.kind === "if" ? three[0].then : [];
  ok(
    then.every((n) => n.kind === "cast"),
    "a phase holds casts and nothing else",
  );
  const skills = then.map((n) => (n.kind === "cast" ? n.skill : 0));
  // Biggest first, and A1 is never written — the AUTO skill priority plays it.
  ok(skills.join(",") === "4,3,2", "the big skills lead, biggest down, and A1 is absent");
  const ids = three.flatMap((n) => (n.kind === "if" ? n.then.map((c) => c.id) : []));
  ok(new Set(ids).size === ids.length, "every phase gets its own steps, not one shared node");

  const hydra = seedPlan(place({ t: "clanBoss", boss: "hydra", difficulty: "Normal" }), who, kits);
  ok(!hydra.some((n) => n.kind === "if"), "Hydra runs one round, so it seeds no IF");
  ok(hydra.length === 4, "just the casts (A4, A3, A2) and the TURN");

  const arena = seedPlan(place({ t: "arena", max_team_power: null }), who, kits);
  ok(!arena.some((n) => n.kind === "if"), "an arena is one round too");

  const chim = seedPlan(place({ t: "clanBoss", boss: "chimera", difficulty: "Normal" }), who, kits);
  const forms = chim.flatMap((n) =>
    n.kind === "if" && n.cond.terms[0]?.t === "cond" && n.cond.terms[0].metric.m === "chimeraForm"
      ? [n.cond.terms[0].metric.form]
      : [],
  );
  ok(forms.join() === "ultimate,ram,lion,viper", "Chimera is cut by its forms, one branch each");

  // The form order: Ultimate between every other
  // form, Ram at the boss's turns 6-10 and 36-40, Viper at 26-30 and 56-60.
  const at = (m: Omit<Extract<MetricRef, { m: "chimeraForm" }>, "m">) =>
    Array.from({ length: 70 }, (_, turns) => turns).filter((turns) =>
      chimeraFormHolds({ m: "chimeraForm", ...m }, turns),
    );
  ok(at({ form: "ram" }).join() === "6,7,8,9,10,36,37,38,39,40", "Ram is two stretches");
  ok(at({ form: "ram", nth: 2 }).join() === "36,37,38,39,40", "the 2nd Ram alone");
  ok(at({ form: "viper", at: -1 }).join() === "25,55", "−1 is the boss's last turn before");
  ok(at({ form: "viper", at: 1 }).join() === "26,56", "+1 is the form's first turn");
  ok(at({ form: "lion", nth: 1, at: 5 }).join() === "20", "+5 is its last turn");
  ok(
    at({ form: "ultimate", nth: 1 }).join() === "0,1,2,3,4,5",
    "the opening form holds from the start",
  );
  ok(at({ form: "ultimate", nth: 7 }).join() === "61,62,63,64,65", "and the 7th ends the fight");
  ok(at({ form: "ultimate", at: -1 }).join() === "0,10,20,30,40,50,60", "Ultimate −1 each time");
  // Ultimate's Nth is named by the form it follows, not counted.
  const sayTime = ((key: string, v?: Record<string, unknown>) =>
    `${key}${v ? JSON.stringify(v) : ""}`) as unknown as Parameters<typeof chimeraTimeLabel>[0];
  ok(chimeraTimeLabel(sayTime, "ultimate", 1) === "cond.chimera.atStart", "the 1st is the opening");
  ok(
    chimeraTimeLabel(sayTime, "ultimate", 5) === 'cond.chimera.afterForm{"form":"Ram","n":2}',
    "the 5th follows the 2nd Ram",
  );

  // A MYTHICAL. She does not transform on her own: the metamorph skill (A4
  // here) must be CAST, and it goes LAST of its body despite the high number
  // — casting it first would spend the opener's turn on it.
  // Then the second body's skills, in the same order.
  const twoForm = [
    skill(1),
    skill(2),
    skill(3),
    skill(4, 1, { metamorph: true }),
    skill(11, 2),
    skill(12, 2),
    skill(13, 2),
  ] as never as PlanSkill[];
  const castsOf = (plan: ReturnType<typeof seedPlan>) =>
    plan
      .filter((n) => n.kind === "cast")
      .map((n) => (n.kind === "cast" ? n.skill : 0))
      .join(",");
  ok(
    castsOf(seedPlan(place({ t: "arena", max_team_power: null }), who, () => twoForm)) ===
      "3,2,4,13,12",
    "A3, A2, then the metamorph — and only then the second body",
  );

  // THE SLOT IS NOT THE RULE: 4 of the 37 Mythicals carry it somewhere else.
  // Found by what it DOES, so a metamorph at A3 still goes last.
  const oddSlot = [
    skill(1),
    skill(2),
    skill(3, 1, { metamorph: true }),
    skill(4),
  ] as never as PlanSkill[];
  ok(
    castsOf(seedPlan(place({ t: "arena", max_team_power: null }), who, () => oddSlot)) === "4,2,3",
    "a metamorph at A3 still goes last, and the rest stay biggest-first",
  );

  // A kit longer than A4 keeps its extra slots rather than losing them to a
  // fixed ceiling.
  const sixSkills = [skill(1), skill(2), skill(3), skill(4), skill(5), skill(6)];
  ok(
    castsOf(
      seedPlan(place({ t: "arena", max_team_power: null }), who, () => sixSkills as never),
    ) === "6,5,4,3,2",
    "a six-skill kit seeds every slot above A1",
  );

  // A passive is never cast — Siegfrund's metamorph is one, so he transforms
  // unprompted and no plan need name it.
  const withPassive = [
    skill(1),
    skill(2),
    skill(3),
    skill(9, 1, { passive: true, metamorph: true }),
  ] as never as PlanSkill[];
  const pas = seedPlan(place({ t: "arena", max_team_power: null }), who, () => withPassive);
  ok(!pas.some((n) => n.kind === "cast" && n.skill === 9), "a passive metamorph is never seeded");

  ok(
    seedPlan(place({ t: "arena", max_team_power: null }), who, () => []).length === 0,
    "no kit yet means no plan at all, rather than a wrong one",
  );
}

// ---- TIMES CAST: a one-off, and the opener of a round or a span of turns ----
{
  const me = {
    id: 1,
    owner_id: 0,
    hp: 400,
    effects: [],
    status: [],
    stats: {},
    kit_skill_ids: [101, 102, 103],
    skills: [{ type_id: 101 }, { type_id: 102 }, { type_id: 103 }],
  };
  const boss = { id: 9, owner_id: 0, hp: 1, effects: [], status: [], stats: {}, turn_count: 0 };
  const board = (round: number, bossTurns: number) => ({
    in_battle: true,
    current_round: round,
    current_turn: round * 10,
    teams: [
      { index: 0, is_player: true, units: [me] },
      { index: 1, is_player: false, units: [{ ...boss, turn_count: bossTurns }] },
    ],
  });
  const a3Cast = (round: number, bossTurns: number) => ({
    unitId: 1,
    skillTypeId: 103,
    snap: board(round, bossTurns),
  });
  const count = (metric: object, casts?: object[]) => {
    const input = {
      unit: me,
      allies: [me],
      enemies: [],
      snapshot: board(2, 7),
      estimates: null,
      fight: { timeline: [], elapsedS: null, outcome: null, trials: null, casts },
    } as unknown as Parameters<typeof evaluateRules>[1];
    const cond: Cond = {
      t: "cond",
      id: "c",
      subject: { s: "self" },
      metric: metric as Cond["metric"],
      cmp: "eq",
      value: { v: "lit", n: 0 },
    };
    return evaluateRules(
      [
        {
          id: "r",
          cond: { t: "group", id: "g", op: "and", terms: [cond] },
          action: { a: "giveUp" },
        },
      ] as Parameters<typeof evaluateRules>[0],
      input,
      [],
    ).values.get("c")?.lhs;
  };
  const log = [a3Cast(1, 2), a3Cast(2, 6), { unitId: 1, skillTypeId: 102, snap: board(2, 6) }];
  ok(count({ m: "casts", skill: 2 }, []) === 0, "nothing cast yet reads 0");
  ok(count({ m: "casts", skill: 2 }, log) === 2, "the whole battle counts every A3");
  ok(
    count({ m: "casts", skill: 2, since: { clock: "round", from: 2 } }, log) === 1,
    "since round 2 counts only round 2's",
  );
  ok(
    count({ m: "casts", skill: 2, since: { clock: "enemyTurn", from: 7 } }, log) === 0,
    "a span of boss turns that has not seen it yet reads 0 — the opener",
  );
  ok(count({ m: "casts", skill: 2 }) == null, "with nobody keeping count it is unknown");
}

// Where driving the plan stops by itself: the allied turn the stop comes up on.
{
  const board = (turn: number, foes: [number, number][]) =>
    ({
      current_turn: turn,
      teams: [
        { is_player: true, units: [] },
        { is_player: false, units: foes.map(([id, turn_count]) => ({ id, turn_count })) },
      ],
    }) as unknown as Parameters<ReturnType<typeof driveStopCheck>>[0];
  ok(!driveStopCheck({ k: "never" })(board(99, [[9, 50]])), "until stopped never stops");
  const bt = driveStopCheck({ k: "battleTurn", n: 14 });
  ok(!bt(board(13, [])) && bt(board(14, [])), "battle turn 14 is the move list's row 14");
  const et = driveStopCheck({ k: "enemyTurn", n: 3 });
  ok(
    !et(board(5, [[9, 2]])) && et(board(9, [[9, 3]])),
    "enemy turn 3 stops after the boss's third",
  );
  const en = driveStopCheck({ k: "enemy" });
  ok(!en(board(1, [[9, 1]])), "an enemy's turn counts from the board it starts on");
  ok(
    !en(
      board(2, [
        [9, 1],
        [10, 0],
      ]),
    ),
    "a new wave's enemies at 0 have not acted",
  );
  ok(
    en(
      board(4, [
        [9, 1],
        [10, 1],
      ]),
    ),
    "any enemy acting stops it",
  );
}

// A plan names a skill by id; an ascension swaps Kael's A2 (15102 at 1510,
// 15104 from 1513 on), so a skill priority written on one variant still finds its skill
// on the other — an imported team's, or her own after she ascended.
{
  const kit = [15101, 15102, 15103].map((type_id) => ({ type_id }));
  ok(planSkillIndex(kit, 15103) === 2, "a skill in the kit is found as itself");
  ok(planSkillIndex(kit, 15104) === 1, "an ascension's twin is found in its slot");
  ok(planSkillIndex(kit, 15109) === -1, "a skill with no twin is not in the kit");
}

// ---- a cast aims at the lowest DEF, or at a teammate by name ----
{
  const ROLES = gameSurface.battle.statRoles;
  const DEAD = gameSurface.battle.heroState.deadFlag;
  const unit = (id: number, type_id: number, slot: number, def: number, dead = false) => ({
    id,
    type_id,
    slot,
    hp: 1000,
    stats: { [ROLES.maxHp]: 1000, [ROLES.defence]: def },
    effects: [],
    status: dead ? [DEAD] : [],
  });
  const me = unit(1, 5100, 0, 900);
  const kael1 = unit(2, 1510, 1, 700, true);
  const kael2 = unit(3, 1510, 2, 800);
  const tank = unit(11, 9000, 0, 3000);
  const soft = unit(12, 9010, 1, 400);
  const input = {
    unit: me,
    allies: [me, kael1, kael2],
    enemies: [tank, soft],
    snapshot: { in_battle: true, teams: [] },
    estimates: null,
  } as unknown as Parameters<typeof resolveTarget>[2];
  const aim = (policy: TargetPolicy) => resolveTarget(policy, undefined, input);
  const lowestDef = {
    t: "where",
    side: "enemy",
    by: { dir: "lowest", metric: { m: "stat", stat: ROLES.defence } },
  } as const;
  ok(aim(lowestDef).unit?.id === 12, "the lowest DEF is the softest enemy");
  ok(
    aim({ ...lowestDef, by: { dir: "highest", metric: { m: "stat", stat: ROLES.defence } } }).unit
      ?.id === 11,
    "the highest DEF is the hardest one",
  );
  ok(
    aim({ t: "where", side: "ally" }).unit?.id === 1,
    "a side with no ranking: lowest HP %, alive",
  );
  {
    // A guarded enemy is passed over: the soft one is under Veil.
    const veiled = { ...soft, effects: [{ kind: gameSurface.battle.heroState.veilFamily }] };
    const guarded = { ...input, enemies: [tank, veiled] } as unknown as typeof input;
    const aimAt = (policy: TargetPolicy) => resolveTarget(policy, undefined, guarded);
    ok(aimAt(lowestDef).unit?.id === 11, "the softest enemy the skill may be aimed at");
    const only = aimAt({ t: "champ", order: [{ type_id: 9010, name: "" }] });
    ok(!only.ok, "a named enemy under Veil is no target");
    ok(
      only.why?.r === "key" && only.why.key === "plan.why.guarded",
      "and the plan says what is in the way",
    );
  }
  // Named enemies, first to last: the first one on the board, nobody unnamed.
  const foes = (...ids: number[]) =>
    ({ t: "champ", order: ids.map((type_id) => ({ type_id, name: "" })) }) as const;
  ok(aim(foes(4242, 9010, 9000)).unit?.id === 12, "a name not on the board passes to the next");
  ok(!aim(foes(4242)).ok, "nobody named is on the board: no cast");
  const kael = (nth?: number) => ({ type_id: 1510, name: "Kael", ...(nth && { nth }) });
  const mates = (...order: ReturnType<typeof kael>[]) => ({ t: "allyChamp", order }) as const;
  ok(aim(mates(kael(2))).unit?.id === 3, "the 2nd Kael is the 2nd on the team");
  ok(!aim(mates(kael(1))).ok, "a named ally who fell is no target for a living cast");
  ok(!aim(mates(kael())).ok, "a plain name is the first copy, fallen or not");
  ok(aim(mates(kael(1), kael(2))).unit?.id === 3, "the 1st Kael fell: the next on the list");
  ok(!aim(mates()).ok, "an empty list aims at nobody");
  {
    // Devoured by a Hydra head: alive, but nobody can cast on her.
    const eaten = { ...kael2, status: [gameSurface.battle.heroState.devouredFlag] };
    const inHead = { ...input, allies: [me, kael1, eaten] } as unknown as typeof input;
    const aimIn = (policy: TargetPolicy) => resolveTarget(policy, undefined, inHead);
    ok(!aimIn(mates(kael(2))).ok, "a devoured ally is no target: the step is skipped");
    ok(
      aimIn({ t: "where", side: "ally" }).unit?.id === 1,
      "a side's pick passes over a devoured ally",
    );
  }
  {
    // Block Revive stays on the dead: the fallen Kael under it is no revive's.
    const blocked = {
      ...kael1,
      status: [...kael1.status, gameSurface.battle.heroState.reviveBlockedFlag],
    };
    const held = { ...input, allies: [me, blocked, kael2] } as unknown as typeof input;
    const revive = { t: "deadAlly", pick: "firstFallen" } as const;
    ok(aim(revive).unit?.id === 2, "the first fallen is the revive's target");
    ok(!resolveTarget(revive, undefined, held).ok, "one under Block Revive is not");
  }
  ok(aim(mates({ type_id: 5100, name: "Me" })).unit?.id === 1, "the caster is a teammate");
  // A fallen copy keeps her TEAM number, as the pick list numbers her: the
  // 2nd Kael is the slot-2 one, alive or down, never "the 2nd to fall".
  ok(
    namedTargetPool("deadChamp", input) === namedTargetPool("allyChamp", input),
    "a named ally counts in one pool, living or fallen",
  );
  const fallen = (...order: ReturnType<typeof kael>[]) => ({ t: "deadChamp", order }) as const;
  ok(aim(fallen(kael(1))).unit?.id === 2, "the 1st Kael, fallen, is raised");
  ok(!aim(fallen(kael(2))).ok, "the 2nd Kael is alive: nobody to raise yet");
  const bothDown = { ...input, allies: [me, kael1, unit(3, 1510, 2, 800, true)] };
  const aimDown = (policy: TargetPolicy) =>
    resolveTarget(policy, undefined, bothDown as unknown as typeof input);
  ok(aimDown(fallen(kael(2))).unit?.id === 3, "the 2nd Kael is raised once she falls");
  // A list: the first named who is down, nobody unnamed.
  ok(aim(fallen(kael(2), kael(1))).unit?.id === 2, "the 2nd Kael is up: the next is raised");
  ok(aimDown(fallen(kael(2), kael(1))).unit?.id === 3, "both down: the first on the list");
  ok(!aim(fallen()).ok, "an empty list raises nobody");
  const unread = { ...soft, id: 13, slot: 2, stats: { [ROLES.maxHp]: 1000 } };
  const blind = { ...input, enemies: [tank, unread] } as unknown as typeof input;
  ok(
    resolveTarget(lowestDef, undefined, blind).unit?.id === 11,
    "an enemy whose DEF was not read is not the softest",
  );
  const unreadHurt = { ...unread, id: 14, slot: 0, hp: 300 };
  const allBlind = { ...input, enemies: [unread, unreadHurt] } as unknown as typeof input;
  ok(
    resolveTarget(lowestDef, undefined, allBlind).unit?.id === 14,
    "no DEF read on anyone: the lowest HP % breaks the tie",
  );
}

// ---- a target that fits an IF: "the head without Serpent's Will and no Hex,
// Torment first" — "it" is each enemy in turn ----
{
  const ROLES = gameSurface.battle.statRoles;
  const fx = (kind: string) => ({ kind, type_id: 1, category: null, turn_left: 2 });
  const head = (id: number, type_id: number, slot: number, hp: number, kinds: string[]) => ({
    id,
    type_id,
    slot,
    hp,
    stats: { [ROLES.maxHp]: 1000, [ROLES.defence]: 1000 },
    effects: kinds.map(fx),
    status: [],
  });
  const me = head(1, 5100, 0, 1000, []);
  const willed = head(11, 26110, 0, 100, ["NewbieDefence"]);
  const hexed = head(12, 26260, 1, 200, ["Mark"]);
  const freshLow = head(13, 26140, 2, 500, []);
  const freshHigh = head(14, 26050, 3, 900, []);
  const input = {
    unit: me,
    allies: [me],
    enemies: [willed, hexed, freshLow, freshHigh],
    snapshot: { in_battle: true, teams: [] },
    estimates: null,
  } as unknown as Parameters<typeof resolveTarget>[2];
  const lacks = (kind: string) => ({
    t: "cond" as const,
    id: kind,
    subject: { s: "it" as const },
    metric: { m: "effect" as const, kind, when: "now" as const },
    cmp: "eq" as const,
    value: { v: "lit" as const, n: 0 },
  });
  const fits = (kinds: string[], by?: Extract<TargetPolicy, { t: "where" }>["by"]) =>
    resolveTarget(
      {
        t: "where",
        side: "enemy",
        cond: { t: "group", id: "g", op: "and", terms: kinds.map(lacks) },
        ...(by && { by }),
      },
      undefined,
      input,
    );
  ok(fits(["NewbieDefence"]).unit?.id === 12, "without Serpent's Will: the lowest HP % of three");
  ok(fits(["NewbieDefence", "Mark"]).unit?.id === 13, "and without Hex: of the two left");
  ok(
    fits(["NewbieDefence", "Mark"], { dir: "highest", metric: { m: "hp" } }).unit?.id === 14,
    "a ranking picks among the ones that fit",
  );
  ok(
    resolveTarget({ t: "where", side: "enemy" }, undefined, input).unit?.id === 11,
    "no IF: every enemy, lowest HP % first",
  );
  ok(
    resolveTarget(
      { t: "where", side: "enemy", cond: { t: "group", id: "g", op: "and", terms: [] } },
      undefined,
      input,
    ).unit?.id === 11,
    "an IF with no line on rules nobody out",
  );
  ok(
    fits(["NewbieDefence", "Mark"], { order: [{ type_id: 26050, name: "Decay" }] }).unit?.id === 14,
    "a champion named in the order goes first, whatever their HP",
  );
  ok(
    fits(["NewbieDefence"], { order: [{ type_id: 26110, name: "Torment" }] }).unit?.id === 12,
    "a named champion who does not fit is passed over",
  );
  const nobody = resolveTarget(
    {
      t: "where",
      side: "enemy",
      cond: {
        t: "group",
        id: "g",
        op: "and",
        terms: [{ ...lacks("NewbieDefence"), cmp: "gte", value: { v: "lit", n: 5 } }],
      },
    },
    undefined,
    input,
  );
  ok(!nobody.ok && nobody.unit === null, "nobody fits: the step is skipped");
  // Max HP two ways: as the game shows it (Destroy Max HP taken off), and
  // the Health stat before that.
  const big = { ...head(21, 1, 0, 300, []), destroyed_hp: 600 };
  const small = { ...head(22, 2, 1, 300, []), stats: { [ROLES.maxHp]: 800 } };
  const two = { ...input, enemies: [big, small] } as unknown as typeof input;
  const highest = (metric: MetricRef) =>
    resolveTarget({ t: "where", side: "enemy", by: { dir: "highest", metric } }, undefined, two)
      .unit?.id;
  ok(highest({ m: "maxHp" }) === 22, "max HP is the ceiling left after Destroy Max HP");
  ok(highest({ m: "stat", stat: ROLES.maxHp }) === 21, "full max HP is the stat before it");
}

// A champion dropped onto a Live Arena draft, and a draft call moved.
{
  const a = (id: string, then: DraftCall["then"] = "pick"): DraftCall => ({
    id,
    op: "and",
    lines: [{ k: "weFirst", not: false }],
    then,
    champs: [],
  });
  const live: LiveDraft = {
    calls: [a("x"), a("y"), a("z", "ban")],
    bans: [],
    leaderIds: [],
    roles: [],
    picks: [],
    fill: "top",
  };
  const her = { heroId: 7, type_id: 303, name: "Her" };
  const line = liveWithChamp(live, { zone: "liveLine", callId: "y", line: 0 }, her);
  const l = line.calls[1]!.lines[0]!;
  ok(
    l.k === "wePicked" && l.champs.length === 1 && l.champs[0]!.type_id === 300,
    "a line without champions becomes we picked her, grade-free",
  );
  const two = liveWithChamp(
    line,
    { zone: "liveLine", callId: "y", line: 0 },
    {
      ...her,
      type_id: 410,
    },
  );
  const l2 = two.calls[1]!.lines[0]!;
  ok("champs" in l2 && l2.champs.length === 2, "a second champion joins the line's list");
  const again = liveWithChamp(two, { zone: "liveLine", callId: "y", line: 0 }, her);
  const l3 = again.calls[1]!.lines[0]!;
  ok("champs" in l3 && l3.champs.length === 2, "a champion once per list");
  const then = liveWithChamp(live, { zone: "liveThen", callId: "x" }, her);
  ok(then.calls[0]!.champs[0]!.type_id === 300, "THEN picks the member");
  const theirs = { ...her, heroId: null };
  ok(
    liveWithChamp(live, { zone: "liveThen", callId: "x" }, theirs).calls[0]!.champs.length === 0,
    "a pick takes only a member",
  );
  ok(
    liveWithChamp(live, { zone: "liveThen", callId: "z" }, theirs).calls[2]!.champs.length === 1,
    "a ban takes theirs",
  );
  const banned = liveWithChamp(
    liveWithChamp(live, { zone: "liveBans" }, theirs),
    { zone: "liveBans" },
    her,
  );
  ok(banned.bans.length === 1, "a ban once");
  ok(
    liveWithChamp(live, { zone: "liveLeaders" }, theirs).leaderIds.length === 0,
    "leads only ours",
  );
  // A leader is a COPY: her once, and a second copy of her kind a leader of
  // its own (two copies can differ in blessing, relic and masteries).
  const led = liveWithChamp(
    liveWithChamp(liveWithChamp(live, { zone: "liveLeaders" }, her), { zone: "liveLeaders" }, her),
    { zone: "liveLeaders" },
    { ...her, heroId: 8, type_id: 301 },
  );
  ok(led.leaderIds.join() === "7,8", "each copy once, by hero id");
  const ids = (d: LiveDraft) => d.calls.map((x) => x.id).join("");
  ok(ids(liveMoveCall(live, "x", 3)) === "yzx", "to the end");
  ok(ids(liveMoveCall(live, "z", 0)) === "zxy", "to the front");
  ok(ids(liveMoveCall(live, "x", 1)) === "xyz", "the gap beside it changes nothing");
  ok(liveMoveCall(live, "y", 2) === live, "a move that changes nothing writes nothing");
  ok(
    normalizeLiveDraft(JSON.parse(JSON.stringify(two))).calls[1]!.lines[0]!.k === "wePicked",
    "the guard keeps a call whole",
  );
}

// A skill switch keeps a target the new skill can take — an enemy with an IF
// stays on another enemy skill — and refuses one on the wrong side.
{
  const cond: CondGroup = { t: "group", id: "g", op: "and", terms: [] };
  const enemyIf: TargetPolicy = { t: "where", side: "enemy", cond };
  ok(targetFitsSide(enemyIf, "enemy"), "an enemy IF stays on an enemy skill");
  ok(targetFitsSide(enemyIf, null), "an unknown side keeps it");
  ok(!targetFitsSide(enemyIf, "ally"), "never on an ally skill");
  ok(!targetFitsSide({ t: "deadAlly", pick: "firstFallen" }, "ally"), "a corpse is not a heal's");
  ok(!targetFitsSide({ t: "self" }, "ally", true), "a self-excluded skill drops self");
  ok(!targetFitsSide({ t: "self" }, "enemy"), "an attack never aims at its caster");
  ok(targetFitsSide({ t: "gameDefault" }, "deadAlly"), "the game's pick fits all");
}

// A WHOLE condition takes a name: the definition carries its lines and its
// NOT, and its place holds one line that stands for it.
{
  const line: Cond = {
    t: "cond",
    id: "c",
    subject: { s: "it" },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "lit", n: 50 },
  };
  const whole: CondGroup = { t: "group", id: "w", op: "or", not: true, terms: [line] };
  const r = nameGroup(
    {
      plan: [newIfNode()].map((n) => ({ ...n, cond: whole })),
      battleGoal: emptyBattleRules(),
      named: [],
    },
    "w",
    "Low",
  );
  ok(r != null, "a whole IF is named");
  const def = r!.team.named[0].cond;
  ok(def.not === true && def.op === "or" && def.terms[0] === line, "its lines and NOT go along");
  const node = r!.team.plan[0];
  const left = node.kind === "if" ? node.cond : null;
  ok(left?.id === "w" && !left.not, "the IF keeps its place, without the NOT");
  ok(left?.terms.length === 1 && left.terms[0].t === "ref", "and holds one named line");
  ok(nameGroup(r!.team, def.id, "Again") == null, "a named condition is never named whole");
  ok(groupToName(r!.team, def.id) == null, "nor offered for naming");
  ok(
    groupToName(
      {
        plan: [newIfNode()].map((n) => ({ ...n, cond: whole })),
        battleGoal: emptyBattleRules(),
        named: [],
      },
      "w",
    ) === whole,
    "a whole IF is found where it stands",
  );
}

// ---- a cast's face is red only when it cannot fire (`castsNowhere`) ----
{
  const c = (type_id: number) => ({ type_id, name: "x" }) as never;
  const team = { slots: [c(10), c(20)], bench: [c(30)] };
  const board = [{ type_id: 10, slot: 0 }] as never;
  ok(!castsNowhere(team, null, 30), "no battle: a pool champion may yet be picked");
  ok(castsNowhere(team, null, 99), "no battle: a champion the team lacks cannot cast");
  ok(!castsNowhere(team, board, 10), "live: a champion on the board casts");
  ok(castsNowhere(team, board, 20), "live: a fielded champion off the board cannot");
  ok(castsNowhere(team, board, 30), "live: nor can a pool champion off the board");
}

// A battle goal tells BEST what to aim for: a trial read is trials, the
// damage dealt is damage, a rule switched off or nothing at all is the place's.
{
  const line = (m: string): CondGroup => ({
    t: "group",
    id: "g",
    op: "and",
    terms: [
      {
        t: "cond",
        id: "c",
        subject: { s: "battle" },
        metric: { m } as never,
        cmp: "gte",
        value: { v: "lit", n: 1 },
      } as Cond,
    ],
  });
  const rule = (cond: CondGroup, off = false) => ({
    id: "r",
    cond,
    action: { a: "giveUp" } as never,
    ...(off ? { off: true as const } : {}),
  });
  const goal = (atEnd: ReturnType<typeof rule>[]) => ({ ...emptyBattleRules(), atEnd });
  ok(goalAimOf(goal([rule(line("trialsDone"))]), []) === "trials", "a trial read aims for trials");
  ok(goalAimOf(goal([rule(line("damageDealt"))]), []) === "damage", "damage dealt aims for damage");
  ok(goalAimOf(goal([rule(line("damageDealt"), true)]), []) === null, "a rule off says nothing");
  ok(goalAimOf(emptyBattleRules(), []) === null, "no rule: the place decides");
  const named = [{ id: "n1", name: "trials", cond: line("trialsDone") }];
  const ref: CondGroup = {
    t: "group",
    id: "g",
    op: "and",
    terms: [{ t: "ref", ref: "n1" } as never],
  };
  ok(goalAimOf(goal([rule(ref)]), named) === "trials", "a named line the goal calls counts");
  ok(goalAimOf(emptyBattleRules(), named) === null, "a named line nobody calls does not");
  const offInside: CondGroup = {
    t: "group",
    id: "g",
    op: "and",
    terms: [{ ...line("damageDealt").terms[0]!, off: true } as never],
  };
  ok(
    goalAimOf(goal([rule(offInside)]), []) === null,
    "a line switched off inside a rule says nothing",
  );
  const deep = [
    { id: "n2", name: "outer", cond: { ...ref, terms: [{ t: "ref", ref: "n1" } as never] } },
    ...named,
  ];
  const callsOuter: CondGroup = { ...ref, terms: [{ t: "ref", ref: "n2" } as never] };
  ok(goalAimOf(goal([rule(callsOuter)]), deep) === "trials", "a named line two calls deep counts");
}

// A goal names SPECIFIC trials: its trial lines, through named lines, are
// what a try is drawn against — and one holds by its own chain and tier.
{
  const trial = (id: string, index: 0 | 1 | 2, tier: number, off = false) => ({
    t: "cond" as const,
    id,
    subject: { s: "battle" },
    metric: { m: "trial", chain: { form: "ram", index }, q: "tier" },
    cmp: "gte",
    value: { v: "lit", n: tier },
    ...(off ? { off: true as const } : {}),
  });
  const group = (terms: unknown[]): CondGroup =>
    ({ t: "group", id: "g", op: "and", terms }) as never;
  const goal = {
    battleGoal: {
      ...emptyBattleRules(),
      atEnd: [
        {
          id: "r1",
          cond: group([trial("a", 1, 2), { t: "ref", id: "x", ref: "n1" }]),
          action: { a: "accept" },
        },
      ],
    },
    named: [{ id: "n1", name: "ram 3", cond: group([trial("b", 2, 1), trial("c", 0, 1, true)]) }],
  } as never;
  const terms = goalTrialTerms(goal);
  ok(
    terms.map((x) => x.cond.id).join() === "a,b",
    "trial lines, a named one's too, none switched off",
  );
  ok(
    terms.every((x) => x.want),
    "a line of an accepting rule is wanted to hold",
  );
  const state = {
    done: 0,
    ids: [],
    chains: [0, 1, 2].map((index) => ({
      chain: { form: "ram", index },
      tier: index === 1 ? 2 : 0,
      done: false,
      progress: 0,
      tiers: [],
    })),
  } as never;
  ok(trialTermHolds(terms[0]!.cond, state) === true, "chain 2 at tier 2 holds a tier-2 line");
  ok(trialTermHolds(terms[1]!.cond, state) === false, "chain 3 at tier 0 misses a tier-1 line");
  // "Retry if chain 2 is below tier 2": the goal wants that line NOT to
  // hold, so chain 2 at tier 2 is met — read as wanted, it drew as missed.
  const retry = goalTrialTerms({
    battleGoal: {
      ...emptyBattleRules(),
      atEnd: [
        {
          id: "r2",
          cond: group([{ ...trial("d", 1, 2), cmp: "lt" }]),
          action: { a: "retry" },
        },
      ],
    },
    named: [],
  } as never);
  ok(retry[0]?.want === false, "a line of a retrying rule is wanted not to hold");
  ok(trialTermMet(retry[0]!, state) === true, "chain 2 at tier 2 meets a retry-if-below-2 line");
}

// A search setting stored on a leg: what it says, else the shipped default.
{
  ok(aheadSearchOf({ turns: 48 }).turns === 48, "turns kept");
  ok(aheadSearchOf("x").turns === DEFAULT_AHEAD_SEARCH.turns, "garbage reads the default");
  ok(!("places" in aheadSearchOf({ turns: 6, places: "devour" })), "a stored places is dropped");
  // The nearest turn back: saved before it, every turn (1);
  // held to 1..turns.
  ok(aheadSearchOf({ turns: 12 }).from === 1, "no from stored reads 1");
  ok(aheadSearchOf({ turns: 12, firstMet: true }).firstMet === true, "stop at the goal met kept");
  ok(!("firstMet" in aheadSearchOf({ turns: 12, firstMet: 1 })), "only true is stored");
  ok(aheadSearchOf({ turns: 12, from: 8 }).from === 8, "a from is kept");
  ok(aheadSearchOf({ turns: 12, from: 20 }).from === 12, "a from past turns is held to it");
  ok(aheadSearchOf({ turns: 12, from: 0 }).from === 1, "a from below 1 reads 1");
}

// Not before turn; the skill toggles held to their shape.
{
  ok(aheadSearchOf({ turns: 6 }).notBefore === 0, "a setting saved before searches every miss");
  ok(aheadSearchOf({ turns: 6, notBefore: 4.7 }).notBefore === 4, "a whole turn is kept");
  ok(!("skipSkills" in aheadSearchOf({ turns: 6 })), "no toggles stored: no key");
  ok(
    JSON.stringify(
      aheadSearchOf({ turns: 6, skipSkills: { "0": [5, 5, "x"], "1": [], x: [3] } }).skipSkills,
    ) === JSON.stringify({ "0": [5] }),
    "junk and empty lists are dropped",
  );
  ok(!("skipSkills" in aheadSearchOf({ turns: 6, skipSkills: { "2": [] } })), "all empty: no key");
  ok(!("skipSkills" in aheadSearchOf({ turns: 6, skipSkills: [1] })), "a list is no map");
  ok(
    !("search" in normalizeFightHow({ way: "plan", superRaid: false, search: { turns: 6 } })),
    "a start's search is not kept: it lives on the plan",
  );
}

// A Golden Goblin's give-up (`givingUpAtDamage`): ONE rule more, giving up
// once our team has dealt the damage, the rules already there kept; and
// the goal then aims for damage.
{
  const kept = newFightRule("during");
  const team = { battleGoal: { ...emptyBattleRules(), during: [kept] } };
  const out = givingUpAtDamage(team, 1800000);
  const added = out.battleGoal.during[1];
  const line = added?.cond.terms[0];
  ok(
    out.battleGoal.during.length === 2 && out.battleGoal.during[0] === kept,
    "the rule there stays first",
  );
  ok(added?.action.a === "giveUp" && added.cond.terms.length === 1, "one give-up line");
  ok(
    line?.t === "cond" &&
      line.subject.s === "team" &&
      line.metric.m === "damageDealt" &&
      line.cmp === "gte" &&
      line.value.v === "lit" &&
      line.value.n === 1800000,
    "our team's damage dealt at least the top reward's",
  );
  ok(team.battleGoal.during.length === 1, "the team handed in is not changed");
  ok(goalAimOf(out.battleGoal, []) === "damage", "the goal aims for damage");
}

// ---- counting groups: every line asked of the SAME unit ----
{
  const has = (id: string, kind: string, yes = false): Cond => ({
    t: "cond",
    id,
    subject: { s: "counted" },
    metric: { m: "effect", kind, when: "now" },
    cmp: yes ? "gte" : "eq",
    value: { v: "lit", n: yes ? 1 : 0 },
  });
  const [CUT, WILL] = ["MinotaurIncreaseDamageTaken", "NewbieDefence"];
  const neither = (n: number, not = false): CondGroup => ({
    t: "group",
    id: "k",
    op: "and",
    terms: [has("x", CUT), has("y", WILL)],
    count: { side: "enemy", n },
    ...(not && { not: true as const }),
  });
  const head = (id: number, kinds: string[], hp = 100) => ({
    id,
    owner_id: 1,
    type_id: 9000 + id,
    slot: id,
    hp,
    status: hp <= 0 ? [gameSurface.battle.heroState.deadFlag] : [],
    stats: { MaxHealth: 100, Health: 100 },
    effects: kinds.map((kind) => ({ kind, category: null, protection: null, turn_left: 1 })),
  });
  const inputOn = (enemies: ReturnType<typeof head>[]) =>
    ({
      unit: head(1, []),
      allies: [head(1, [])],
      enemies,
      snapshot: {
        in_battle: true,
        teams: [
          { index: 0, is_player: true, units: [head(1, [])] },
          { index: 1, is_player: false, units: enemies },
        ],
      },
      estimates: null,
    }) as unknown as Parameters<typeof evaluateRules>[1];
  const rule = (cond: CondTerm) =>
    ({
      id: "r",
      cond: { t: "group", id: "root", op: "and", terms: [cond] },
      action: { a: "giveUp" },
    }) as Parameters<typeof ruleDistance>[0];
  const read = (cond: CondTerm, enemies: ReturnType<typeof head>[]) =>
    evaluateRules([rule(cond)], inputOn(enemies), []);
  const apart = [head(11, [CUT]), head(12, [CUT]), head(13, [WILL]), head(14, [WILL])];
  const free = [head(11, []), head(12, []), head(13, [WILL]), head(14, [CUT])];
  const holds = (g: CondTerm, on: typeof apart) => read(g, on).truth.get(g.id);

  ok(holds(neither(1), apart) === false, "no head is free of both");
  ok(holds(neither(2), free) === true, "two heads are free of both");
  ok(holds(neither(3), free) === false, "and not three");
  ok(holds(neither(3, true), free) === true, "NOT negates the count");
  ok(
    holds(neither(2), [...free.slice(1), head(15, [], 0)]) === false,
    "a dead unit is not counted",
  );
  // Two lines outside a counting group may each find a different two.
  const loose = withCount(neither(2), null);
  ok(holds(loose, apart) === true, "…which two plain lines get wrong");
  ok(
    loose.count === undefined &&
      JSON.stringify(loose.terms.map((x) => x.t === "cond" && x.subject)) ===
        JSON.stringify(Array(2).fill({ s: "enemy", pick: { p: "atLeast", n: 2 } })),
    "counting ended: each line says at least 2 enemies",
  );
  ok(
    JSON.stringify(withCount(loose, { side: "enemy", n: 2 }).terms) ===
      JSON.stringify(neither(2).terms),
    "and counting again gives the same lines back",
  );
  const d = read(neither(3), free).values.get("k");
  ok(d?.lhs === 2 && d.rhs === 3 && d.candidates === 4, "it says 2 of 4, 3 wanted");
  ok(holds(has("z", CUT), free) === false, "a counted line where nothing counts never holds");
  ok(
    Math.abs(ruleDistance(rule(neither(3)), inputOn(free), [], true) - 1 / 3) < 1e-6,
    "one head short of three",
  );

  // The outline keeps a count, and a line that leaves one says whom itself.
  const root: CondGroup = { t: "group", id: "root", op: "or", terms: [lit("a"), neither(2)] };
  const kept = removeTerm(root, "y")!;
  ok(shapeOf(kept) === "or(a,2(x))", "one line left still counts");
  ok(shapeOf(removeTerm(root, "a")!) === "or(2(x,y))", "a root does not take a count over");
  ok(takeApart(root, "k") === null, "a counting group is not ungrouped");
  ok(outlineMoves(root, "k")!.apart?.say === "cond.apartCount", "and its menu says why");
  const out = moveOut(root, "y")!;
  const left = out.terms[2] as Cond;
  ok(shapeOf(out) === "or(a,2(x),y)", "Move out leaves the count standing");
  ok(
    JSON.stringify(left.subject) === JSON.stringify({ s: "enemy", pick: { p: "atLeast", n: 2 } }),
    "the line that left asks about at least 2 enemies",
  );
  const dragged = moveTerm(root, root, "y", "root", 0)!.to.terms[0] as Cond;
  ok(dragged.subject.s === "enemy", "a drag out does the same");
  // A line starts one of its own.
  const plain: Cond = { ...has("p", WILL), subject: left.subject };
  const begun = startCount({ ...root, terms: [lit("a"), plain] }, "p")!;
  const made = begun.terms[1] as CondGroup;
  ok(
    shapeOf(begun) === "or(a,2(p))" && (made.terms[0] as Cond).subject.s === "counted",
    "a line about at least 2 enemies becomes a group that counts 2",
  );

  // Hydra heads with neither Decapitated nor Serpent's Will, or neither
  // Serpent's Will nor Hex: Count on one line and Stop give the condition back.
  {
    const pair = (id: string, a: Cond, b: Cond): CondGroup => ({
      t: "group",
      id,
      op: "and",
      terms: [a, b],
    });
    const heads: CondGroup = {
      t: "group",
      id: "heads",
      op: "or",
      count: { side: "enemy", n: 2 },
      terms: [
        pair("p1", has("cut", CUT), has("will", WILL)),
        pair("p2", has("will2", WILL), has("hex", "Mark")),
      ],
    };
    const same = (x: CondGroup, y: CondGroup) => JSON.stringify(x) === JSON.stringify(y);
    // Three heads wear Serpent's Will; only the last meets a pair.
    const hydra = [head(11, [WILL]), head(12, [WILL]), head(13, [WILL]), head(14, [])];
    ok(holds(heads, hydra) === false, "one head of the two asked for");
    ok(holds(heads, [...hydra, head(15, [CUT])]) === true, "a second meets the other pair");

    const nested = startCount(heads, "will")!;
    const inner = (nested.terms[0] as CondGroup).terms[1] as CondGroup;
    ok(inner.count?.n === 1 && inner.count.side === "enemy", "a line inside counts for itself");
    ok(holds(nested, hydra) === true, "…and then ANY head without Serpent's Will is enough");
    ok(stopsIntoCount(nested, inner.id), "its menu says whom the line returns to");
    ok(same(stopCount(nested, inner.id), heads), "Stop gives the same head back");
    const three = startCount(heads, "will")!;
    const at3 = ((three.terms[0] as CondGroup).terms[1] as CondGroup)!;
    at3.count = { side: "enemy", n: 3 };
    ok(same(stopCount(three, at3.id), heads), "whatever number was picked meanwhile");

    // "Any head" stays sayable beside the head counted.
    const any: Cond = {
      ...has("any", WILL),
      subject: { s: "enemy", pick: { p: "atLeast", n: 1 } },
    };
    const mixed: CondGroup = { ...heads, op: "and", terms: [has("cut", CUT), any] };
    ok(holds(mixed, hydra) === true, "a line about any head reads every head");

    // Counting allies: the line inside counts allies too, and comes back.
    const ours: CondGroup = { ...heads, count: { side: "ally", n: 2 } };
    const oursNested = startCount(ours, "will")!;
    const ally = (oursNested.terms[0] as CondGroup).terms[1] as CondGroup;
    ok(ally.count?.side === "ally", "it counts the side the group around it counts");
    ok(same(stopCount(oursNested, ally.id), ours), "and stops the same way");
    // Counting the OTHER side is no question about the unit counted.
    ally.count = { side: "enemy", n: 2 };
    const other = (stopCount(oursNested, ally.id).terms[0] as CondGroup).terms[1] as Cond;
    ok(
      JSON.stringify(other.subject) === '{"s":"enemy","pick":{"p":"atLeast","n":2}}',
      "enemies counted inside a count of allies stay at least 2 enemies",
    );
  }

  // Naming: a name is read where nobody is counted.
  const inner: CondGroup = { t: "group", id: "in", op: "or", terms: [has("x", CUT), lit("a")] };
  const holder = (cond: CondGroup) =>
    ({ plan: [{ ...newIfNode(), cond }], named: [], battleGoal: emptyBattleRules() }) as never;
  ok(
    groupToName(holder({ ...neither(2), terms: [inner] }), "in") === null,
    "a group about the counted unit takes no name",
  );
  ok(groupToName(holder(root), "k")?.count?.n === 2, "the counting group itself does");

  // A foreign count reads as a legal one; the group never stops counting.
  const guarded = normalizeTeamBattle({
    plan: [{ ...newIfNode(), cond: { ...neither(2), count: { side: "x", n: 0 } } }],
  } as never).plan[0] as { cond: CondGroup };
  ok(
    JSON.stringify(guarded.cond.count) === '{"side":"enemy","n":1}',
    "a junk count is at least 1 enemy",
  );
  // A shared file's huge numbers would freeze the menus that list up to them.
  const kael = (nth: number) => ({ type_id: 1510, name: "Kael", nth });
  const huge: Cond = { ...plain, subject: { s: "enemy", pick: { p: "atLeast", n: 1e12 } } };
  const named: Cond = { ...plain, subject: { s: "ally", pick: { p: "champ", ...kael(1e12) } } };
  const second: Cond = { ...plain, subject: { s: "ally", pick: { p: "champ", ...kael(2) } } };
  const big = normalizeTeamBattle({
    plan: [
      {
        ...newIfNode(),
        cond: { ...neither(1e12), terms: [huge, named, second] },
      },
    ],
  } as never).plan[0] as { cond: CondGroup };
  const picks = big.cond.terms.map((x) => (x as Cond).subject as { pick: object });
  ok(big.cond.count?.n === 99, "a huge count is cut");
  ok(JSON.stringify(picks[0]!.pick) === '{"p":"atLeast","n":99}', "so is a line's own");
  ok(!("nth" in picks[1]!.pick), "a place no team has means any copy");
  ok((picks[2]!.pick as { nth?: number }).nth === 2, "a real place stays");
}
function shapeOf(x: CondTerm): string {
  if (x.t !== "group") return x.id;
  return `${x.count ? x.count.n : x.op}(${x.terms.map(shapeOf).join(",")})`;
}
