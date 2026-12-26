/**
 * A skill priority's own lines (IF, IN … IF) and named conditions, as the plan
 * runner reads them. The one promise that matters most: a skill priority's lines decide
 * EXACTLY as the IF they stand for — `IF P { IF G {X} } ELSE {X}` and
 * `X · IN P IF G` pick the same move for every truth of P and G, unknown
 * included — so a plan written flat plays as the nested one did.
 *
 * Run: `npm run test:unit`.
 */
import gameSurface from "./gameSurface";
import {
  adoptNamed,
  evaluatePlan,
  evaluateRules,
  inlineRef,
  nameGroup,
  normalizeTeamBattle,
  removeNamed,
  type Cond,
  type CondGroup,
  type CondRef,
  type NamedCond,
  type PlanNode,
  type SkillPriorityLine,
} from "./plans";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`step lines: ${what}`);
};

// Two allies: "me" acts (HP 400), "pal" (HP 900) is who "about whom" names.
const unit = (id: number, type_id: number, hp: number) => ({
  id,
  type_id,
  owner_id: 0,
  slot: id,
  hp,
  effects: [],
  status: [],
  stats: {},
  skills: [{ type_id: 11, cooldown: 0, disabled: false }],
  kit_skill_ids: [11],
});
const me = unit(1, 4710, 400);
const pal = unit(2, 8730, 900);
const input = {
  unit: me,
  allies: [me, pal],
  enemies: [],
  snapshot: { in_battle: true, teams: [{ index: 0, is_player: true, units: [me, pal] }] },
  estimates: null,
} as unknown as Parameters<typeof evaluatePlan>[1];

let n = 0;
const id = () => `x${++n}`;
/** A line that is true, false or unknown on this board: self's HP below a
 *  number, or self's dealt damage (a single unit's is not readable). */
const line = (v: boolean | null): Cond =>
  v === null
    ? {
        t: "cond",
        id: id(),
        subject: { s: "self" },
        metric: { m: "damageDealt" },
        cmp: "gt",
        value: { v: "lit", n: 0 },
      }
    : {
        t: "cond",
        id: id(),
        subject: { s: "self" },
        metric: { m: "hp" },
        cmp: "lt",
        value: { v: "lit", n: v ? 500 : 100 },
      };
const group = (...terms: CondGroup["terms"]): CondGroup => ({
  t: "group",
  id: id(),
  op: "and",
  terms,
});
const cast = (lines?: SkillPriorityLine[]): PlanNode => ({
  kind: "cast",
  id: "X",
  champ: { type_id: 4710, name: "Me" },
  skill: 11,
  target: { t: "gameDefault" },
  ...(lines && { lines }),
});
const fires = (nodes: PlanNode[], named: NamedCond[] = []) =>
  evaluatePlan({ nodes: [...nodes, { kind: "auto", id: "T" }], named }, input).decision.nodeId ===
  "X";

// ---- the flat line decides as the nested IF did ----
const TRUTHS = [true, false, null] as const;
for (const p of TRUTHS)
  for (const g of TRUTHS) {
    const nested: PlanNode = {
      kind: "if",
      id: "if1",
      cond: group(line(p)),
      then: [{ kind: "if", id: "if2", cond: group(line(g)), then: [cast()], else: [] }],
      else: [cast()],
    };
    const flat = cast([{ t: "in", id: "l", phase: group(line(p)), only: group(line(g)) }]);
    ok(fires([nested]) === fires([flat]), `IN ${p} IF ${g} decides as the nested IF`);
    // An IN's empty IF is never in the phase: the IF whose THEN lane is empty.
    const hold: PlanNode = {
      kind: "if",
      id: "if3",
      cond: group(line(p)),
      then: [],
      else: [cast()],
    };
    const never = cast([{ t: "in", id: "l", phase: group(line(p)), only: group() }]);
    ok(fires([hold]) === fires([never]), `IN ${p} IF (empty) decides as an empty THEN`);
    // ... and so is one whose every line is switched off: never, kept.
    const rested = cast([
      { t: "in", id: "l", phase: group(line(p)), only: group({ ...line(true), off: true }) },
    ]);
    ok(fires([hold]) === fires([rested]), `IN ${p} IF (all off) decides as an empty THEN`);
    // A skill priority's IF line is the IF block around the one skill priority.
    const around: PlanNode = {
      kind: "if",
      id: "if4",
      cond: group(line(p)),
      then: [cast()],
      else: [],
    };
    const when = cast([{ t: "when", id: "l", cond: group(line(p)) }]);
    ok(fires([around]) === fires([when]), `IF ${p} decides as the IF around it`);
  }

// A line from the NEVER days (`only: null`) falls away on load — no crash.
{
  const stored = normalizeTeamBattle({
    plan: [
      cast([
        { t: "in", id: "k", phase: group(line(true)), only: null } as unknown as SkillPriorityLine,
      ]),
    ],
  }).plan[0];
  ok(stored.kind === "cast" && stored.lines === undefined, "a NEVER line falls away");
}

// A held skill priority says why, and the next skill priority acts.
{
  const trace = evaluatePlan(
    {
      nodes: [cast([{ t: "when", id: "w", cond: group(line(false)) }]), { kind: "auto", id: "T" }],
      named: [],
    },
    input,
  );
  const why = trace.blocked.get("X");
  ok(
    why?.r === "line" && why.key === "plan.why.ifFalse" && why.line === "w",
    "a held step names the line that keeps it back",
  );
  ok(
    trace.decision.nodeId === "T" && trace.truth.get("w") === false,
    "the next step acts; the line wears its truth",
  );
  const off = cast([{ t: "when", id: "w", cond: group(line(false)), off: true }]);
  ok(fires([off]), "a line turned off is not there");
  // TURN carries lines too: held, the plan goes on to the next skill priority.
  const turn = (v: boolean): PlanNode => ({
    kind: "auto",
    id: "U",
    lines: [{ t: "when", id: "tw", cond: group(line(v)) }],
  });
  const next: PlanNode = { kind: "giveup", id: "G" };
  ok(
    evaluatePlan({ nodes: [turn(true), next], named: [] }, input).decision.nodeId === "U",
    "an AUTO whose IF holds plays",
  );
  ok(
    evaluatePlan({ nodes: [turn(false), next], named: [] }, input).decision.nodeId === "G",
    "held, the next step acts",
  );
}

// ---- named conditions ----
{
  const low: NamedCond = { id: "low", name: "Low", cond: group(line(true)) };
  const ref = (more: Partial<CondRef> = {}): CondRef => ({
    t: "ref",
    id: id(),
    ref: "low",
    ...more,
  });
  const when = (r: CondRef) => cast([{ t: "when", id: "w", cond: group(r) }]);
  ok(fires([when(ref())], [low]), "a named line holds when its lines do");
  ok(!fires([when(ref({ not: true }))], [low]), "and its NOT turns it round");
  ok(!fires([when(ref())], []), "a named condition no longer here never lets a step fire");

  // ABOUT WHOM: "self" in its lines means that champion. Pal has HP 900.
  const hpBelow = (n: number): NamedCond => ({
    id: "low",
    name: "Low",
    cond: group({
      t: "cond",
      id: id(),
      subject: { s: "self" },
      metric: { m: "hp" },
      cmp: "lt",
      value: { v: "lit", n },
    }),
  });
  const aboutPal = ref({ who: { type_id: 8730, name: "Pal" } });
  ok(fires([when(ref())], [hpBelow(500)]), "self is the one acting (400 < 500)");
  ok(!fires([when(aboutPal)], [hpBelow(500)]), "about Pal, self is Pal (900 is not < 500)");
  ok(
    !fires([when(ref({ who: { type_id: 99990, name: "Gone" } }))], [hpBelow(5000)]),
    "about nobody fielded: it does not hold",
  );

  // A copy keeps its number when the one before it has fallen: Pal (2nd)
  // is still the second Pal, never the first living one.
  {
    const fallen = {
      ...unit(3, 8730, 0),
      slot: 0,
      status: [gameSurface.battle.heroState.deadFlag],
    };
    const board = { ...input, allies: [me, fallen, pal] } as unknown as typeof input;
    const about = (nth: number) =>
      evaluatePlan(
        {
          nodes: [
            cast([
              {
                t: "when",
                id: "w",
                cond: group(ref({ who: { type_id: 8730, name: "Pal", nth } })),
              },
            ]),
            { kind: "auto", id: "T" },
          ],
          named: [hpBelow(1000)],
        },
        board,
      ).decision.nodeId === "X";
    ok(!about(1), "about the fallen 1st Pal: nobody to ask, it does not hold");
    ok(about(2), "about the 2nd Pal: the living one (900 < 1000)");
  }

  // Written out, it decides the same — "about whom" said of that champion.
  const written = inlineRef(aboutPal, [hpBelow(1000)])!;
  ok(
    written.terms[0].t === "cond" && written.terms[0].subject.s === "ally",
    "written out, self becomes that ally",
  );
  ok(
    fires([cast([{ t: "when", id: "w", cond: group(written) }])]) ===
      fires([when(aboutPal)], [hpBelow(1000)]),
    "and decides the same",
  );

  // A named condition that reaches itself reads unknown instead of looping.
  const loop: NamedCond = { id: "low", name: "Low", cond: group(ref()) };
  ok(!fires([when(ref())], [loop]), "a named condition that uses itself does not loop");

  // The battle goal reads them too.
  const rule = [{ id: "r", cond: group(ref()), action: { a: "giveUp" as const } }];
  ok(evaluateRules(rule, input, [low]).fired?.id === "r", "a goal rule reads a named line");
}

// ---- naming a group, and taking the name away, change nothing ----
{
  const inner: CondGroup = { t: "group", id: "inner", op: "or", terms: [line(false), line(true)] };
  const team = {
    plan: [cast([{ t: "when", id: "w", cond: group(inner, line(true)) }])],
    battleGoal: {
      during: [],
      atEnd: [],
      otherwise: "accept" as const,
      retry: { max: null, then: "accept" as const },
    },
    named: [] as NamedCond[],
  };
  const named = nameGroup(team, "inner", "Either")!;
  const put = named.team.plan[0];
  const lines = put.kind === "cast" ? put.lines! : [];
  const first = lines[0].t === "when" ? lines[0].cond.terms[0] : null;
  ok(first?.t === "ref" && first.ref === named.id, "the group's place takes a named line");
  ok(named.team.named[0].cond.id === "inner", "and the group is its definition");
  ok(fires(named.team.plan, named.team.named) === fires(team.plan), "naming changes no decision");
  const back = removeNamed(named.team, named.id);
  ok(back.named.length === 0, "removed, it is gone from the team");
  ok(
    fires(back.plan, back.named) === fires(team.plan),
    "and its lines are written out where it stood",
  );
}

// ---- copying from another team: the source wins on a name ----
{
  const mine: NamedCond[] = [{ id: "m1", name: "Low", cond: group(line(false)) }];
  const theirs: NamedCond[] = [
    { id: "t1", name: "Low", cond: group(line(true)) },
    { id: "t2", name: "Other", cond: group({ t: "ref", id: id(), ref: "t1" }) },
  ];
  const { named, remap } = adoptNamed(mine, theirs, new Set(["t2"]));
  const low = named.find((x) => x.name === "Low")!;
  const other = named.find((x) => x.name === "Other")!;
  ok(low.id === "m1", "a name this team has keeps its id");
  ok(
    low.cond.terms[0].t === "cond" &&
      low.cond.terms[0].metric.m === "hp" &&
      (low.cond.terms[0].value as { n: number }).n === 500,
    "and takes the source's lines",
  );
  ok(
    other && other.cond.terms[0].t === "ref" && other.cond.terms[0].ref === "m1",
    "what it uses points at this team's id",
  );
  const moved = remap(group({ t: "ref", id: "r", ref: "t2" }));
  ok(moved.terms[0].t === "ref" && moved.terms[0].ref === other.id, "copied lines point here");
}

// ---- the stored shape keeps what this build writes ----
{
  const stored = normalizeTeamBattle({
    plan: [
      cast([{ t: "when", id: "w", cond: group(line(true)) }]),
      {
        kind: "a1",
        id: "a",
        target: { t: "gameDefault" },
        lines: [{ t: "in", id: "i", phase: group(line(true)), only: group() }],
      },
      cast([{ t: "when", id: "bad" } as unknown as SkillPriorityLine]),
    ],
    named: [{ id: "n", name: "N", cond: group(line(true)) }, { id: "junk" }],
  });
  const [c, a, bad] = stored.plan;
  ok(c.kind === "cast" && c.lines?.length === 1, "a cast keeps its lines");
  ok(a.kind === "a1" && a.lines?.[0].t === "in", "an A1 keeps its lines");
  ok(bad.kind === "cast" && bad.lines === undefined, "a line without its condition falls away");
  ok(
    stored.named.length === 1 && stored.named[0].id === "n",
    "a named condition keeps; junk falls away",
  );
}

// ---- a plan skill priority reads a whole side, as a fight rule does ----
{
  const fam = "someDebuff";
  const ally = (uid: number, has: boolean, taken = 0) => ({
    ...unit(uid, uid === 1 ? 4710 : 5000 + uid, 500),
    damage_taken: taken,
    effects: has ? [{ kind: fam, type_id: 1 }] : [],
  });
  const foe = { ...ally(9, false, 200), owner_id: 1 };
  const sideInput = (allies: ReturnType<typeof ally>[]) =>
    ({
      ...input,
      unit: allies[0],
      allies,
      enemies: [foe],
      snapshot: {
        in_battle: true,
        teams: [
          { index: 0, is_player: true, units: allies },
          { index: 1, is_player: false, units: [foe] },
        ],
      },
    }) as unknown as Parameters<typeof evaluatePlan>[1];
  const sideIf = (cond: Cond): PlanNode[] => [
    { kind: "if", id: "s", cond: group(cond), then: [cast()], else: [] },
    { kind: "auto", id: "T" },
  ];
  const picks = (cond: Cond, allies: ReturnType<typeof ally>[]) =>
    evaluatePlan({ nodes: sideIf(cond), named: [] }, sideInput(allies)).decision.nodeId === "X";
  const withEffect: Cond = {
    t: "cond",
    id: "e",
    subject: { s: "team" },
    metric: { m: "effect", kind: fam, when: "now" },
    cmp: "gte",
    value: { v: "lit", n: 3 },
  };
  const three = [ally(1, true), ally(2, true), ally(3, true), ally(4, false)];
  const two = [ally(1, true), ally(2, true), ally(3, false), ally(4, false)];
  ok(picks(withEffect, three), "team · has effect ≥ 3 holds with three allies holding it");
  ok(!picks(withEffect, two), "team · has effect ≥ 3 does not hold with two");
  const dealt = (n: number): Cond => ({
    t: "cond",
    id: "d",
    subject: { s: "team" },
    metric: { m: "damageDealt" },
    cmp: "gte",
    value: { v: "lit", n },
  });
  ok(picks(dealt(200), two), "team · damage dealt reads the enemies' damage taken");
  ok(!picks(dealt(201), two), "team · damage dealt below the bar does not hold");
}
