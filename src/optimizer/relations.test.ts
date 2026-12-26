/**
 * A Min or Max relative to a team-mate (F16): the bound a run holds a member
 * to, the percent margin, a cycle broken the same way every time, where the
 * team-mate's number comes from, a replacement taking a relation over, and
 * the loader reading documents stored before relations existed.
 *
 * Run: `npm run test:unit`.
 */
import {
  SPD_AXIS,
  STATUS_EFFECTS,
  decodeTeamPlan,
  defaultSettings,
  normalizeSavedRun,
  relationNames,
  withPlanMemberReplaced,
  withTeamBounds,
  type OptimizerSettings,
  type StatRelation,
  type TeamPlan,
} from "./model";
import {
  fieldReading,
  relationFieldText,
  relationKey,
  relationStatuses,
  teamBoundsFor,
  teamRelations,
  type MateState,
  type RelationWorld,
} from "./relations";
import {
  decodeQueue,
  mateState,
  queueSession,
  takeLiveBounds,
  type QueueEntry,
  type QueueTeam,
} from "./queue";
import { portableOptimizer } from "../teamFight";
import type { SolverBuild } from "../api";
import fixture from "../../tests/fixtures/optimizer-team-before-relations.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`relations: ${what}`);
};
const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 1e-9;

// Made-up roster ids: Arbiter 1, Lilitu 2, Tormin 3.
const A = 1;
const L = 2;
const T = 3;

const rel = (
  mate: number | number[] | "all",
  by: number,
  at: number,
  unit: "flat" | "pct" = "flat",
): StatRelation => ({
  mates: typeof mate === "number" ? [mate] : mate,
  by,
  unit,
  at,
});

function setup(edit: (s: OptimizerSettings) => void = () => {}): OptimizerSettings {
  const s = defaultSettings();
  edit(s);
  return s;
}

function world(
  settings: Record<number, OptimizerSettings>,
  states: Record<number, MateState>,
  worn: Record<number, number> = {},
): RelationWorld {
  return {
    settingsOf: (id) => settings[id] ?? defaultSettings(),
    stateOf: (id) => states[id] ?? { k: "worn" },
    wornOf: (id) => {
      const v = worn[id];
      if (v == null) return null;
      const t = Array<number>(8).fill(0);
      t[SPD_AXIS] = v;
      return t;
    },
  };
}
const spd = (v: number) => {
  const t = Array<number>(8).fill(0);
  t[SPD_AXIS] = v;
  return t;
};
const all = () => true;

// ---- a Min: Arbiter above Lilitu by +10, Lilitu's build kept at 352 ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 10, 1)));
  const members = [
    { heroId: A, settings: sA },
    { heroId: L, settings: setup() },
  ];
  const edges = teamRelations(members);
  const st = relationStatuses(edges, all);
  const w = world(
    { [A]: sA },
    { [L]: { k: "kept", totals: spd(352) }, [A]: { k: "runs", totals: null } },
  );
  const bounds = teamBoundsFor(A, edges, st, w);
  ok(bounds.length === 1 && bounds[0].kind === "min", "a Min relation is a Min");
  ok(near(bounds[0].value, 362), "a Min reads the kept build plus the margin");
  ok(bounds[0].from === "kept" && !bounds[0].theirs, "it names where the number came from");
  const held = withTeamBounds(sA, bounds);
  ok(near(held.stats[SPD_AXIS].min, 362), "the run is held to it");
  ok(
    relationFieldText("min", sA.stats[SPD_AXIS].minRel!, SPD_AXIS) === "+10",
    "the field reads +10",
  );
  // A typed Min above the relation's stays: the tighter wins.
  const typed = setup((s) => (s.stats[SPD_AXIS].min = 400));
  ok(withTeamBounds(typed, bounds).stats[SPD_AXIS].min === 400, "the tighter Min wins");
}

// ---- percent, unrounded: 241 + 1% = 243.41 ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 0.01, 1, "pct")));
  const edges = teamRelations([{ heroId: A, settings: sA }]);
  const st = relationStatuses(edges, all);
  const bounds = teamBoundsFor(
    A,
    edges,
    st,
    world({ [A]: sA }, { [L]: { k: "worn" } }, { [L]: 241 }),
  );
  ok(near(bounds[0].value, 243.41), "a percent margin is a percent of the team-mate's value");
  ok(bounds[0].from === "worn", "nothing kept: the current gear");
  ok(
    relationFieldText("min", sA.stats[SPD_AXIS].minRel!, SPD_AXIS) === "+1%",
    "the field reads +1%",
  );
}

// ---- a Max: Arbiter below Lilitu by 5 ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].maxRel = rel(L, 5, 1)));
  const edges = teamRelations([{ heroId: A, settings: sA }]);
  const bounds = teamBoundsFor(
    A,
    edges,
    relationStatuses(edges, all),
    world({ [A]: sA }, {}, { [L]: 200 }),
  );
  ok(
    bounds[0].kind === "max" && near(bounds[0].value, 195),
    "a Max reads the team-mate minus the margin",
  );
  ok(relationFieldText("max", sA.stats[SPD_AXIS].maxRel!, SPD_AXIS) === "−5", "the field reads −5");
}

// ---- one team run: whoever runs second is bound ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 10, 1)));
  const edges = teamRelations([{ heroId: A, settings: sA }]);
  const st = relationStatuses(edges, all);
  // Both still to run: Arbiter (first) is not bound, Lilitu will be.
  const before = world(
    { [A]: sA },
    { [A]: { k: "runs", totals: null }, [L]: { k: "runs", totals: null } },
  );
  ok(teamBoundsFor(A, edges, st, before).length === 0, "the first to run is free");
  // Arbiter done at 362: Lilitu at most 352.
  const after = world(
    { [A]: sA },
    { [A]: { k: "runs", totals: spd(362) }, [L]: { k: "runs", totals: null } },
  );
  const b = teamBoundsFor(L, edges, st, after);
  ok(b.length === 1 && b[0].kind === "max" && b[0].theirs, "the second takes the other side");
  ok(near(b[0].value, 352) && b[0].from === "run", "against the first one's build from this run");
  // A percent Min the other way round: Lilitu at most 362 / 1.1.
  const pA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 0.1, 1, "pct")));
  const pe = teamRelations([{ heroId: A, settings: pA }]);
  const pb = teamBoundsFor(
    L,
    pe,
    relationStatuses(pe, all),
    world({ [A]: pA }, { [A]: { k: "runs", totals: spd(363) } }),
  );
  ok(near(pb[0].value, 330), "a percent Min divides on the other side");
}

// ---- with buffs: both sides after their own buffs ----
{
  const fx = STATUS_EFFECTS.find((e) => e.ownChannel === "ownStatMult" && e.statAxis === SPD_AXIS);
  ok(fx != null, "the SSOT has a SPD buff to test with");
  const tier = fx!.tiers[fx!.tiers.length - 1];
  const sA = setup((s) => {
    s.stats[SPD_AXIS].minRel = rel(L, 10, 1);
    s.stats[SPD_AXIS].withBuffs = true;
    s.damage.ownEffects = [{ key: fx!.key, tier }];
  });
  const edges = teamRelations([{ heroId: A, settings: sA }]);
  const st = relationStatuses(edges, all);
  // Lilitu has no buffs: 200 → Arbiter's buffed Min 210 (her row reads buffed).
  const own = teamBoundsFor(A, edges, st, world({ [A]: sA }, {}, { [L]: 200 }));
  ok(near(own[0].value, 210), "the owner's bound is on their buffed reading");
  // Arbiter done at plain 300 → buffed 300 × (1 + tier); Lilitu (plain row)
  // at most that minus 10.
  const other = teamBoundsFor(
    L,
    edges,
    st,
    world({ [A]: sA }, { [A]: { k: "runs", totals: spd(300) } }),
  );
  ok(near(other[0].value, 300 * (1 + tier) - 10), "the team-mate's bound is on their own reading");
}

// ---- a cycle: the relation set last is ignored, whatever the order ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 1, 100)));
  const sL = setup((s) => (s.stats[SPD_AXIS].minRel = rel(T, 1, 200)));
  const sT = setup((s) => (s.stats[SPD_AXIS].minRel = rel(A, 1, 300)));
  const one = teamRelations([
    { heroId: A, settings: sA },
    { heroId: L, settings: sL },
    { heroId: T, settings: sT },
  ]);
  const two = [...one].reverse();
  for (const edges of [one, two]) {
    const st = relationStatuses(edges, all);
    ok(st.get(relationKey(A, SPD_AXIS, "min"))?.k === "live", "the first relation stands");
    ok(st.get(relationKey(L, SPD_AXIS, "min"))?.k === "live", "the chain stands");
    const last = st.get(relationKey(T, SPD_AXIS, "min"));
    ok(last?.k === "cycle", "the relation set last closes the loop and is ignored");
    if (last?.k === "cycle")
      ok(last.loop.join(">") === [T, A, L, T].join(">"), "the loop is named in order");
    const w = world({ [A]: sA, [L]: sL, [T]: sT }, {}, { [A]: 300, [L]: 250, [T]: 200 });
    // Tormin is still bound by Lilitu's relation (at most Lilitu − 1), and
    // only by that: their own relation to Arbiter counts for nobody.
    const tb = teamBoundsFor(T, edges, st, w);
    ok(tb.length === 1 && tb[0].mate === L && tb[0].kind === "max", "the ignored one binds nobody");
    ok(
      teamBoundsFor(A, edges, st, w).every((b) => b.mate !== T),
      "on either side",
    );
  }
  // A Min and a Max on the same pair make a window, not a loop.
  const win = setup((s) => {
    s.stats[SPD_AXIS].minRel = rel(L, 1, 1);
    s.stats[SPD_AXIS].maxRel = rel(T, 1, 2);
  });
  const we = teamRelations([{ heroId: A, settings: win }]);
  const ws = relationStatuses(we, all);
  ok(
    [...ws.values()].every((v) => v.k === "live"),
    "above one, below another is no loop",
  );
}

// ---- an emptied place reads unset, nothing deleted ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 10, 1)));
  const edges = teamRelations([{ heroId: A, settings: sA }]);
  const st = relationStatuses(edges, (id) => id !== L);
  ok(st.get(relationKey(A, SPD_AXIS, "min"))?.k === "gone", "a team-mate no longer here: gone");
  const w = world({ [A]: sA }, {}, { [L]: 200 });
  ok(teamBoundsFor(A, edges, st, w).length === 0, "a gone relation binds nobody");
  const r = fieldReading(
    A,
    SPD_AXIS,
    "min",
    sA.stats[SPD_AXIS].minRel!,
    st.get(relationKey(A, SPD_AXIS, "min"))!,
    w,
  );
  ok(r.bound == null, "and reads no number");
  ok(sA.stats[SPD_AXIS].minRel != null, "the relation itself stays");
}

// ---- a replacement takes the relation over, on both sides ----
{
  const plan: TeamPlan = decodeTeamPlan({
    members: [
      { heroId: A, settings: setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 10, 1))) },
      { heroId: L, settings: setup((s) => (s.stats[SPD_AXIS].maxRel = rel(A, 3, 2))) },
    ],
  })!;
  const swapped = withPlanMemberReplaced(plan, L, 9);
  const a = swapped.members.find((m) => m.heroId === A)!;
  const n = swapped.members.find((m) => m.heroId === 9)!;
  ok(relationNames(a.settings!.stats[SPD_AXIS].minRel, 9), "the newcomer is the team-mate now");
  ok(relationNames(n.settings!.stats[SPD_AXIS].maxRel, A), "and holds the relation the place held");
}

// ---- where a team-mate's number comes from: the one rule ----
{
  const q = decodeQueue({
    entries: [
      {
        id: "above",
        kind: "single",
        state: "done",
        heroId: L,
        presetId: null,
        teamCopy: null,
        reserves: true,
        reserveTop: 1,
        outcome: { score: 1, base: 0, builds: 1, finishedMs: 1, pieces: [7], totals: spd(352) },
        skipped: false,
      },
      {
        id: "team",
        kind: "team",
        state: "waiting",
        teamId: "t",
        members: {},
        skippedMembers: [T],
        skipped: false,
        reserves: true,
        outcomes: {},
      },
    ],
  });
  const team = q.entries[1] as QueueTeam;
  const builders = new Map<string, QueueEntry>([
    [`gear:${L}`, q.entries[0]],
    [`gear:${A}`, team],
    [`gear:${T}`, team],
  ]);
  const lil = mateState(team, L, builders);
  ok(lil.k === "kept" && near(lil.totals[SPD_AXIS], 352), "built above: the kept build");
  ok(mateState(team, T, builders).k === "worn", "set aside with nothing kept: current gear");
  const arb = mateState(team, A, builders);
  ok(arb.k === "runs" && arb.totals == null, "searched here and not run yet: still to come");
  ok(mateState(null, A, new Map()).k === "runs", "a team not in the queue runs together");

  // Set aside and never run here, a build kept for her on her Results
  // screen is what she puts on: its totals, from her stored run, are hers.
  const was = queueSession.queue;
  queueSession.queue = { ...q, held: { [`team:${T}`]: [[9]] } };
  try {
    const stored = [{ piece_ids: [9], totals: spd(300) }] as unknown as SolverBuild[];
    const kept = mateState(team, T, builders, { ranked: (h) => (h === T ? stored : undefined) });
    ok(
      kept.k === "kept" && near(kept.totals[SPD_AXIS], 300),
      "set aside, never run: the kept build",
    );
  } finally {
    queueSession.queue = was;
  }
}

// ---- documents stored before relations read as none ----
{
  const plan = decodeTeamPlan(fixture.plan)!;
  const stats = plan.members[0].settings!.stats;
  ok(
    stats.every((c) => c.minRel === null && c.maxRel === null),
    "an old plan holds no relation",
  );
  const junk = decodeTeamPlan({
    members: [{ heroId: A, settings: { stats: [{ minRel: { mate: "x" } }, { maxRel: 4 }] } }],
  })!;
  ok(
    junk.members[0].settings!.stats.every((c) => c.minRel === null && c.maxRel === null),
    "junk is no relation",
  );
  const run = normalizeSavedRun(fixture.run);
  ok(run != null && run.teamBounds === undefined, "an old run held to no team bound");
  const q = decodeQueue(fixture.queue);
  const e = q.entries[0];
  ok(
    e.kind === "single" && e.outcome != null && e.outcome.totals === undefined,
    "an old outcome has no totals",
  );
}

// ---- a team file names a team-mate by index, never by roster id ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel(L, 10, 1)));
  const sL = setup((s) => (s.stats[SPD_AXIS].maxRel = rel(T, 1, 2)));
  const plan = decodeTeamPlan({
    members: [
      { heroId: A, settings: sA },
      { heroId: L, settings: sL },
    ],
  })!;
  // Tormin does not travel: the relation naming them stays home.
  const file = portableOptimizer(
    plan,
    [A, L],
    (m) => m.settings,
    () => defaultSettings(),
  );
  ok(
    relationNames(file.members[0].settings.stats[SPD_AXIS].minRel, 1),
    "Lilitu is member 1 in the file",
  );
  ok(file.members[1].settings.stats[SPD_AXIS].maxRel === null, "a team-mate left behind drops out");
}

// ---- a search's bounds survive a webview reload with the queue ----
{
  const bound = {
    axis: SPD_AXIS,
    kind: "max",
    value: 352,
    mate: A,
    mateValue: 362,
    from: "run",
    theirs: true,
    by: 10,
    unit: "flat",
  };
  const q = decodeQueue({ entries: [], liveBounds: { heroId: L, bounds: [bound, { axis: "x" }] } });
  ok(
    q.liveBounds?.heroId === L && q.liveBounds.bounds.length === 1,
    "saved bounds decode, junk dropped",
  );
  ok(decodeQueue({ entries: [] }).liveBounds === undefined, "a queue stored before them has none");
  const was = queueSession.queue;
  queueSession.queue = q;
  try {
    ok(takeLiveBounds(A).length === 0, "another champion's result takes nothing");
    ok(takeLiveBounds(L)[0]?.value === 352, "the adopted result takes them");
    ok(queueSession.queue.liveBounds === undefined, "once");
  } finally {
    queueSession.queue = was;
  }
}

// ---- several team-mates: the extreme one sets the bound ----
const K = 4;
{
  // Arbiter above Lilitu and Tormin, +1: the highest of them counts.
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel([L, T], 1, 1)));
  const members = [
    { heroId: A, settings: sA },
    { heroId: L, settings: setup() },
    { heroId: T, settings: setup() },
  ];
  const edges = teamRelations(members);
  const st = relationStatuses(edges, all);
  const w = world({ [A]: sA }, { [A]: { k: "runs", totals: null } }, { [L]: 241, [T]: 262 });
  const b = teamBoundsFor(A, edges, st, w);
  ok(b.length === 1 && near(b[0].value, 263), "a Min stays above the highest of them");
  ok(b[0].mate === T && b[0].among === 2, "and names the one that set it, out of two");
  // A Max below both: the lowest minus the margin.
  const sM = setup((s) => (s.stats[SPD_AXIS].maxRel = rel([L, T], 1, 1)));
  const me = teamRelations([{ heroId: A, settings: sM }, ...members.slice(1)]);
  const mb = teamBoundsFor(
    A,
    me,
    relationStatuses(me, all),
    world({ [A]: sM }, {}, { [L]: 241, [T]: 262 }),
  );
  ok(near(mb[0].value, 240) && mb[0].mate === L, "a Max stays below the lowest of them");
  // A percent counts from the extreme one: 262 + 1%.
  const sP = setup((s) => (s.stats[SPD_AXIS].minRel = rel([L, T], 0.01, 1, "pct")));
  const pe = teamRelations([{ heroId: A, settings: sP }, ...members.slice(1)]);
  const pb = teamBoundsFor(
    A,
    pe,
    relationStatuses(pe, all),
    world({ [A]: sP }, {}, { [L]: 241, [T]: 262 }),
  );
  ok(near(pb[0].value, 264.62), "a percent counts from the team-mate that sets the bound");
  // One already built, one still to run: the built one gives Arbiter's
  // bound now, the other gets the other side when it runs.
  const mixed = world(
    { [A]: sA },
    {
      [A]: { k: "runs", totals: null },
      [L]: { k: "runs", totals: spd(250) },
      [T]: { k: "runs", totals: null },
    },
  );
  const own = teamBoundsFor(A, edges, st, mixed);
  ok(
    own.length === 1 && near(own[0].value, 251) && own[0].mate === L,
    "only the built one counts yet",
  );
  const later = world(
    { [A]: sA },
    { [A]: { k: "runs", totals: spd(270) }, [T]: { k: "runs", totals: null } },
  );
  const tb = teamBoundsFor(T, edges, st, later);
  ok(tb.length === 1 && tb[0].kind === "max" && near(tb[0].value, 269), "the mirror is per member");
}

// ---- every team-mate: whoever is in the team, a newcomer included ----
{
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel("all", 1, 1)));
  const two = [
    { heroId: A, settings: sA },
    { heroId: L, settings: setup() },
  ];
  const e2 = teamRelations(two);
  ok(e2[0].mates.join() === String(L), "every team-mate is everyone else");
  const three = [...two, { heroId: K, settings: setup() }];
  const e3 = teamRelations(three);
  ok(e3[0].mates.join() === [L, K].join(), "a member who joins later counts too");
  const w = world({ [A]: sA }, {}, { [L]: 241, [K]: 300 });
  const b = teamBoundsFor(A, e3, relationStatuses(e3, all), w);
  ok(near(b[0].value, 301) && b[0].mate === K, "fastest in the team: above the fastest, +1");
  ok(sA.stats[SPD_AXIS].minRel?.mates === "all", "the relation itself still says every");
}

// ---- a cycle through every team-mate ----
{
  // Lilitu above Arbiter, set first; Arbiter above every team-mate, set
  // later: its link to Lilitu closes the loop, so the whole relation goes.
  const sL = setup((s) => (s.stats[SPD_AXIS].minRel = rel(A, 1, 1)));
  const sA = setup((s) => (s.stats[SPD_AXIS].minRel = rel("all", 1, 2)));
  const members = [
    { heroId: A, settings: sA },
    { heroId: L, settings: sL },
    { heroId: T, settings: setup() },
  ];
  for (const order of [members, [...members].reverse()]) {
    const st = relationStatuses(teamRelations(order), all);
    ok(st.get(relationKey(L, SPD_AXIS, "min"))?.k === "live", "the one set first stands");
    const a = st.get(relationKey(A, SPD_AXIS, "min"));
    ok(a?.k === "cycle", "every team-mate set last is ignored whole");
    if (a?.k === "cycle") ok(a.loop.join(">") === [A, L, A].join(">"), "the loop is named");
  }
}

// ---- a single team-mate stored before lists reads as a list of one ----
{
  const plan = decodeTeamPlan(fixture.singleMate)!;
  const r = plan.members[0].settings!.stats[SPD_AXIS].minRel;
  ok(r != null && r.mates !== "all" && r.mates.join() === "2", "an old mate is a list of one");
  ok(r != null && r.by === 10 && r.at === 5, "its margin and time stay");
  ok(
    decodeTeamPlan({
      members: [{ heroId: A, settings: { stats: [{ minRel: { mates: [], by: 1 } }] } }],
    })!.members[0].settings!.stats[0].minRel === null,
    "an empty list is no relation",
  );
}
