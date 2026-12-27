/**
 * THE MANUAL'S EXAMPLES: each one a real plan or real
 * battle goal rules, built from the team's own champions, and a few situations to
 * read it in. A situation is a made-up board that goes through the SAME path
 * a live battle does (`evalTeams`, `evaluatePlan`, `evaluateRules`), so what
 * the manual lights up is what the app would do — never a picture of it.
 *
 * Each situation also says what it MUST come to (`expect`), and
 * `planManual.test.ts` holds every example to it: a change to how a plan
 * decides that would make the manual lie fails the build.
 */
import type { BattleSkill, BattleSnapshot, BattleUnit } from "./api";
import gameSurface from "./gameSurface";
import type { I18nKey } from "./i18n";
import type { PlanSkill } from "./kits";
import type { ManualLine } from "./pageManual";
import {
  evaluatePlan,
  evaluateRules,
  firedSkillPriorityNo,
  groupOf,
  teamPlanOf,
  type AtEndVerdict,
  type Cond,
  type EvalInput,
  type FightRule,
  type NamedCond,
  type RulesTrace,
  type PlanNode,
  type RuleLane,
  type SkillPriorityLine,
  type TargetPolicy,
} from "./plans";
import { evalTeams } from "./states";

/** A champion of the team, as an example casts them. */
export type ManualMember = { type_id: number; name: string; kit: PlanSkill[] };

/** The board a situation stands for. `actor` 0 is the team's first
 *  champion, 1 its second. */
type Board = {
  actor: 0 | 1;
  /** The acting champion's HP, in percent. */
  hpPct?: number;
  /** The first champion's big skill is on cooldown. */
  bigOnCooldown?: boolean;
  battleTurn?: number;
  /** The second champion is dead. */
  palDead?: boolean;
  outcome?: "won" | "lost";
  /** The enemy's HP, in percent. */
  foeHpPct?: number;
  /** The enemy is the champion the example names (its second, else its
   *  first), not some other one. */
  foeNamed?: boolean;
  /** The damage the team has dealt. */
  damage?: number;
};

export type Situation = {
  /** Its name on the switch; `{name}` is the champion it names. */
  label: I18nKey;
  who?: 0 | 1;
  board: Board;
  /** What it must come to: the NUMBER of the skill priority that fires (reading order,
   *  as the Skill priorities card numbers them), or the rule that acts (1-based in its
   *  lane) — 0 = none. */
  expect: number;
};

export type ManualExample =
  | { kind: "plan"; id: string; title: ManualLine; nodes: PlanNode[]; situations: Situation[] }
  | {
      kind: "battleGoal";
      id: string;
      title: ManualLine;
      lane: RuleLane;
      rules: FightRule[];
      /** The at-end lane's Otherwise; absent = accept. */
      otherwise?: AtEndVerdict;
      situations: Situation[];
    };

/** One example and the text that explains it, side by side. Without an
 *  example it explains a piece of the board itself (`card`). */
export type ManualSection = {
  lines: ManualLine[];
  /** Controls the text names that its card does not show: another page's, or
   *  a menu's. */
  elsewhere?: I18nKey[];
} & ({ example: ManualExample } | { card: "rail" | "retries"; title: ManualLine });

export type ManualTab = {
  id: "skillPriorities" | "build" | "others" | "if" | "lines" | "target" | "battleGoal";
  label: I18nKey;
  sections: ManualSection[];
};

/** The examples of a tab, in the order it shows them. */
export const examplesOf = (tab: ManualTab): ManualExample[] =>
  tab.sections.flatMap((x) => ("example" in x ? [x.example] : []));

// The controls the skill priority manual names, by their own catalog keys.
const LANES = { then: "plan.lane.then", else: "plan.lane.otherwise" } as const;
const IN = { in: "plan.line.in" } as const;
const AHEAD = { ahead: "prePlay.label" } as const;

const GAME_DEFAULT = { t: "gameDefault" } as const;
const MAX_HP = 1000;

const cast = (
  id: string,
  m: ManualMember,
  skill: PlanSkill,
  lines?: SkillPriorityLine[],
  target: TargetPolicy = GAME_DEFAULT,
): PlanNode => ({
  kind: "cast",
  id,
  champ: { type_id: m.type_id, name: m.name },
  skill: skill.type_id,
  target,
  ...(lines && { lines }),
});
/** "The target's HP is under half" — a line of a target's own IF. */
const targetLowHp = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "it" },
  metric: { m: "hpPct" },
  cmp: "lt",
  value: { v: "lit", n: 50 },
});
const lowHp = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "self" },
  metric: { m: "hpPct" },
  cmp: "lt",
  value: { v: "lit", n: 50 },
});
const lateTurn = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "battle" },
  metric: { m: "battleTurn" },
  cmp: "gte",
  value: { v: "lit", n: 10 },
});
const oneDown = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "team" },
  metric: { m: "dead", when: "now" },
  cmp: "gte",
  value: { v: "lit", n: 1 },
});
const lost = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "battle" },
  metric: { m: "outcome" },
  cmp: "eq",
  value: { v: "lit", n: 0 },
});
const bigDamage = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "team" },
  metric: { m: "damageDealt" },
  cmp: "gte",
  value: { v: "lit", n: 500 },
});
/** The named condition the manual's rail shows. */
export const namedExample = (name: string): NamedCond => ({
  id: "manual",
  name,
  cond: group("ng", lowHp("nh")),
});
const group = (id: string, c: Cond) => ({ ...groupOf([c]), id });

/** The first champion's A1, and its "big" skill: the first one after A1
 *  with a cooldown (else simply its next one). */
function skillsOf(m: ManualMember): { a1: PlanSkill; big: PlanSkill } | null {
  const [a1, ...rest] = m.kit;
  if (!a1) return null;
  return { a1, big: rest.find((s) => s.cooldown > 0) ?? rest[0] ?? a1 };
}

/** Every tab: its words and its examples. `pal` = the team's second
 *  champion; an example that needs two waits for one. Null = the first
 *  champion's kit is not known yet. */
export function manualTabs(me: ManualMember, pal: ManualMember | null): ManualTab[] | null {
  const k = skillsOf(me);
  if (!k) return null;
  const palA1 = pal?.kit[0];
  const foe = pal ?? me;
  const ready: Board = { actor: 0, hpPct: 80 };
  const cooling: Board = { ...ready, bigOnCooldown: true };
  const early: Board = { ...ready, battleTurn: 3 };
  const late: Board = { ...ready, battleTurn: 12 };
  const bothTurns = (mine: number, theirs: number): Situation[] => [
    { label: "plan.manual.sit.turnOf", who: 0, board: ready, expect: mine },
    { label: "plan.manual.sit.turnOf", who: 1, board: { ...ready, actor: 1 }, expect: theirs },
  ];
  const ofSkill = (onReady: number, onCooldown: number): Situation[] => [
    { label: "plan.manual.sit.bigReady", board: ready, expect: onReady },
    { label: "plan.manual.sit.bigCooldown", board: cooling, expect: onCooldown },
  ];
  const ofTurn = (onEarly: number, onLate: number): Situation[] => [
    { label: "plan.manual.sit.turn", board: early, expect: onEarly },
    { label: "plan.manual.sit.turn", board: late, expect: onLate },
  ];
  const turnAndHp = (battleTurn: number, hpPct: number, expect: number): Situation => ({
    label: "plan.manual.sit.turnHp",
    board: { ...ready, battleTurn, hpPct },
    expect,
  });
  const goalLines: ManualLine[] = [
    "manual.plan.battleGoal.what",
    ["manual.plan.battleGoal.during", { during: "rules.lane.duringTitle", ...AHEAD }],
  ];
  const goalElsewhere: I18nKey[] = ["prePlay.label"];
  return [
    {
      id: "skillPriorities",
      label: "plan.manual.tab.skillPriorities",
      sections: [
        {
          lines: [
            "manual.plan.skillPriorities.order",
            "manual.plan.skillPriorities.cast",
            "manual.plan.skillPriorities.none",
            ["manual.plan.skillPriorities.why", {}, { preview: "plan.preview.label" }],
          ],
          example: {
            kind: "plan",
            id: "cooldown",
            title: "plan.manual.ex.cooldown",
            nodes: [cast("c1", me, k.big), cast("c2", me, k.a1)],
            situations: ofSkill(1, 2),
          },
        },
        ...(pal && palA1
          ? [
              {
                lines: [
                  "manual.plan.skillPriorities.whose",
                  "manual.plan.skillPriorities.copies",
                ] satisfies ManualLine[],
                example: {
                  kind: "plan" as const,
                  id: "whose",
                  title: "plan.manual.ex.whose" as const,
                  nodes: [cast("p1", pal, palA1), cast("p2", me, k.a1)],
                  situations: bothTurns(2, 1),
                },
              },
            ]
          : []),
      ],
    },
    {
      id: "build",
      label: "plan.manual.tab.build",
      sections: [
        {
          card: "rail",
          title: "plan.manual.railTitle",
          lines: [
            ["manual.plan.build.kits", { kits: "plan.palette.teamKits" }],
            ["manual.plan.build.other", { other: "plan.palette.other", if: "plan.if" }],
            ["manual.plan.build.in", { in: "plan.palette.in" }],
            [
              "manual.plan.build.target",
              { enemyIf: "plan.palette.enemyIfMid", allyIf: "plan.palette.allyIfMid" },
            ],
            ["manual.plan.build.named", { named: "named.title", add: "named.new" }],
            ["manual.plan.build.namedWho", {}, { acting: "named.whoActing" }],
            "manual.plan.build.namedDelete",
            "manual.plan.build.hide",
            ["manual.plan.build.off", { off: "plan.row.switchOff" }],
            "manual.plan.build.ctrl",
            [
              "manual.plan.build.copy",
              {},
              { copy: "plan.copy.chip", only: "named.copy.only", copyGoal: "rules.copy.chip" },
            ],
          ],
          elsewhere: ["plan.row.switchOff"],
        },
      ],
    },
    {
      id: "others",
      label: "plan.manual.tab.others",
      sections: [
        {
          lines: ["manual.plan.others.a1"],
          example: {
            kind: "plan",
            id: "a1",
            title: "plan.manual.ex.a1",
            nodes: [cast("c1", me, k.big), { kind: "a1", id: "f1", target: GAME_DEFAULT }],
            situations: pal ? bothTurns(1, 2) : ofSkill(1, 2),
          },
        },
        {
          lines: [
            "manual.plan.others.best",
            ["manual.plan.others.bestAim", { goal: "plan.best.aim.place" }],
            [
              "manual.plan.others.bestPick",
              {},
              {
                win: "plan.best.aim.win",
                damage: "plan.best.aim.damage",
                trials: "plan.best.aim.trials",
              },
            ],
            "manual.plan.others.bestPlace",
            "manual.plan.others.bestLive",
            "manual.plan.others.bestTime",
          ],
          example: {
            kind: "plan",
            id: "best",
            title: "plan.manual.ex.best",
            nodes: [cast("c1", me, k.big), { kind: "best", id: "b1" }],
            situations: ofSkill(1, 2),
          },
        },
        {
          lines: [
            ["manual.plan.others.turn", { rest: "plan.auto.span.rest" }],
            ["manual.plan.others.turnOne", { turn: "plan.auto.span.turn" }],
          ],
          elsewhere: ["plan.auto.span.turn"],
          example: {
            kind: "plan",
            id: "turn",
            title: "plan.manual.ex.turn",
            nodes: [
              {
                kind: "auto",
                id: "u1",
                rest: true,
                lines: [{ t: "when", id: "w1", cond: group("g1", lateTurn("b1")) }],
              },
              cast("c2", me, k.a1),
            ],
            situations: ofTurn(2, 1),
          },
        },
        {
          lines: ["manual.plan.others.end", "manual.plan.others.endIf"],
          example: {
            kind: "plan",
            id: "end",
            title: "plan.manual.ex.end",
            nodes: [
              {
                kind: "if",
                id: "i1",
                cond: group("g1", lateTurn("b1")),
                then: [{ kind: "giveup", id: "x1" }],
                else: [],
              },
              cast("c2", me, k.a1),
            ],
            situations: ofTurn(3, 2),
          },
        },
      ],
    },
    {
      id: "if",
      label: "plan.manual.tab.if",
      sections: [
        {
          lines: [
            ["manual.plan.if.what", LANES],
            ["manual.plan.if.below", LANES],
            "manual.plan.if.empty",
            ["manual.plan.if.unread", LANES],
            "manual.plan.if.pvp",
          ],
          example: {
            kind: "plan",
            id: "branch",
            title: ["plan.manual.ex.branch", LANES],
            nodes: [
              {
                kind: "if",
                id: "i1",
                cond: group("g1", lowHp("h1")),
                then: [cast("t1", me, k.big)],
                else: [cast("e1", me, k.a1)],
              },
              { kind: "auto", id: "u1" },
            ],
            situations: [
              { label: "plan.manual.sit.hpHigh", board: ready, expect: 3 },
              { label: "plan.manual.sit.hpLow", board: { ...ready, hpPct: 30 }, expect: 2 },
              {
                label: "plan.manual.sit.hpLowCooldown",
                board: { ...cooling, hpPct: 30 },
                expect: 4,
              },
            ],
          },
        },
        {
          lines: [["manual.plan.if.elseIf", { elseIf: "plan.lane.elseIf" }]],
          example: {
            kind: "plan",
            id: "elseIf",
            title: ["plan.manual.ex.elseIf", { elseIf: "plan.lane.elseIf" }],
            nodes: [
              {
                kind: "if",
                id: "i1",
                cond: group("g1", lowHp("h1")),
                then: [cast("t1", me, k.big)],
                else: [
                  {
                    kind: "if",
                    id: "i2",
                    cond: group("g2", lateTurn("b1")),
                    then: [{ kind: "best", id: "b2" }],
                    else: [cast("e2", me, k.a1)],
                  },
                ],
              },
            ],
            situations: [turnAndHp(3, 30, 2), turnAndHp(12, 80, 4), turnAndHp(3, 80, 5)],
          },
        },
        {
          lines: [
            ["manual.plan.if.palette", { add: "cond.add.label", addBtn: "cond.palette.add" }],
            "manual.plan.if.find",
            ["manual.plan.if.change", { apply: "cond.palette.apply" }],
            "manual.plan.if.value",
            "manual.plan.if.readOut",
            [
              "manual.plan.if.templates",
              {
                save: "cond.template.saveAs",
                family: "cond.family.templates",
                add: "cond.add.label",
                rename: "cond.template.rename",
                delete: "cond.template.delete",
              },
            ],
            ["manual.plan.if.or", { or: "cond.op.or" }],
            ["manual.plan.if.not", { negate: "cond.not.negate" }],
            ["manual.plan.if.groups", {}, { outside: "cond.add.outside" }],
            ["manual.plan.if.count", { count: "cond.count.start" }],
            "manual.plan.if.compare",
            ["manual.plan.if.chimera", {}, { form: "cond.metric.chimeraFormPick" }],
            ["manual.plan.if.addElse", { add: "plan.lane.addElseIf" }],
          ],
          elsewhere: [
            "cond.count.start",
            "cond.not.negate",
            "cond.palette.add",
            "cond.palette.apply",
            "cond.template.saveAs",
            "cond.family.templates",
            "cond.template.rename",
            "cond.template.delete",
          ],
          example: {
            kind: "plan",
            id: "or",
            title: "plan.manual.ex.or",
            nodes: [
              {
                kind: "if",
                id: "i1",
                cond: { ...groupOf([lowHp("h1"), lateTurn("b1")]), id: "g1", op: "or" },
                then: [cast("t1", me, k.big)],
                else: [],
              },
              cast("c2", me, k.a1),
            ],
            situations: [turnAndHp(3, 80, 3), turnAndHp(12, 80, 2), turnAndHp(3, 30, 2)],
          },
        },
      ],
    },
    {
      id: "lines",
      label: "plan.manual.tab.lines",
      sections: [
        {
          lines: ["manual.plan.lines.own", "manual.plan.lines.who"],
          example: {
            kind: "plan",
            id: "ownIf",
            title: "plan.manual.ex.ownIf",
            nodes: [
              cast("c1", me, k.big, [{ t: "when", id: "w1", cond: group("g1", lowHp("h1")) }]),
              cast("c2", me, k.a1),
            ],
            situations: [
              { label: "plan.manual.sit.hpHigh", board: ready, expect: 2 },
              { label: "plan.manual.sit.hpLow", board: { ...ready, hpPct: 30 }, expect: 1 },
            ],
          },
        },
        {
          lines: [["manual.plan.lines.in", IN], "manual.plan.lines.both"],
          example: {
            kind: "plan",
            id: "inIf",
            title: "plan.manual.ex.inIf",
            nodes: [
              cast("c1", me, k.big, [
                {
                  t: "in",
                  id: "n1",
                  phase: group("g1", lateTurn("b1")),
                  only: group("g2", lowHp("h1")),
                },
              ]),
              cast("c2", me, k.a1),
            ],
            situations: [turnAndHp(3, 80, 1), turnAndHp(12, 80, 2), turnAndHp(12, 30, 1)],
          },
        },
        {
          lines: ["manual.plan.lines.emptyIf", ["manual.plan.lines.empty", IN]],
          example: {
            kind: "plan",
            id: "emptyIn",
            title: "plan.manual.ex.emptyIn",
            nodes: [
              cast("c1", me, k.big, [
                {
                  t: "in",
                  id: "n1",
                  phase: group("g1", lateTurn("b1")),
                  only: { ...groupOf(), id: "g2" },
                },
              ]),
              cast("c2", me, k.a1),
            ],
            situations: ofTurn(1, 2),
          },
        },
      ],
    },
    {
      id: "target",
      label: "plan.manual.tab.target",
      sections: [
        {
          lines: [
            ["manual.plan.target.what", { target: "plan.target.aria" }],
            "manual.plan.target.if",
            ["manual.plan.target.by", { by: "plan.target.byAria", order: "plan.target.byOrder" }],
          ],
          elsewhere: ["plan.target.byOrder"],
          example: {
            kind: "plan",
            id: "aimIf",
            title: "plan.manual.ex.aimIf",
            nodes: [
              cast("c1", me, k.a1, undefined, {
                t: "where",
                side: "enemy",
                cond: group("g1", targetLowHp("h1")),
              }),
              { kind: "auto", id: "u1" },
            ],
            situations: [
              { label: "plan.manual.sit.foeHp", board: { ...ready, foeHpPct: 30 }, expect: 1 },
              { label: "plan.manual.sit.foeHp", board: { ...ready, foeHpPct: 80 }, expect: 2 },
            ],
          },
        },
        {
          lines: [
            [
              "manual.plan.target.named",
              { champ: "plan.target.namedChampion", ally: "plan.target.namedAlly" },
            ],
            ["manual.plan.target.killable", { killable: "plan.target.killable" }],
          ],
          elsewhere: ["plan.target.namedChampion", "plan.target.namedAlly", "plan.target.killable"],
          example: {
            kind: "plan",
            id: "named",
            title: "plan.manual.ex.named",
            nodes: [
              cast("c1", me, k.a1, undefined, {
                t: "champ",
                order: [{ type_id: foe.type_id, name: foe.name }],
              }),
              { kind: "auto", id: "u1" },
            ],
            situations: [
              {
                label: "plan.manual.sit.foeIs",
                who: pal ? 1 : 0,
                board: { ...ready, foeNamed: true },
                expect: 1,
              },
              { label: "plan.manual.sit.foeOther", board: ready, expect: 2 },
            ],
          },
        },
      ],
    },
    {
      id: "battleGoal",
      label: "plan.manual.tab.battleGoal",
      sections: [
        ...(pal
          ? [
              {
                lines: goalLines,
                elsewhere: goalElsewhere,
                example: {
                  kind: "battleGoal" as const,
                  id: "during",
                  title: "plan.manual.ex.during" as const,
                  lane: "during" as const,
                  rules: [
                    {
                      id: "r1",
                      cond: group("g1", oneDown("d1")),
                      action: { a: "giveUp" as const },
                    },
                  ],
                  situations: [
                    { label: "plan.manual.sit.allUp" as const, board: ready, expect: 0 },
                    {
                      label: "plan.manual.sit.down" as const,
                      who: 1 as const,
                      board: { ...ready, palDead: true },
                      expect: 1,
                    },
                  ],
                },
              },
            ]
          : []),
        {
          // With one champion nobody can fall first: the goal's own lines
          // stand beside the example that is left.
          lines: [
            ...(pal ? [] : goalLines),
            ["manual.plan.battleGoal.atEnd", { atEnd: "rules.lane.atEndTitle" }],
            [
              "manual.plan.battleGoal.answers",
              {
                retry: "rules.action.retryMid",
                accept: "rules.action.acceptMid",
                stop: "rules.action.stopQueueMid",
              },
            ],
            ["manual.plan.battleGoal.cost", { accept: "rules.action.acceptMid" }],
          ],
          elsewhere: ["rules.action.stopQueueMid", "rules.lane.duringTitle", ...goalElsewhere],
          example: {
            kind: "battleGoal",
            id: "atEnd",
            title: "plan.manual.ex.atEnd",
            lane: "atEnd",
            rules: [{ id: "r1", cond: group("g1", lost("o1")), action: { a: "retry" } }],
            situations: [
              { label: "plan.manual.sit.won", board: { ...ready, outcome: "won" }, expect: 0 },
              { label: "plan.manual.sit.lost", board: { ...ready, outcome: "lost" }, expect: 1 },
            ],
          },
        },
        {
          lines: [
            [
              "manual.plan.battleGoal.otherwise",
              { otherwise: "rules.lane.otherwise" },
              { stop: "rules.action.stopQueueMid", retry: "rules.action.retryMid" },
            ],
            "manual.plan.battleGoal.wonOnly",
          ],
          example: {
            kind: "battleGoal",
            id: "keepBig",
            title: "plan.manual.ex.keepBig",
            lane: "atEnd",
            rules: [{ id: "r1", cond: group("g1", bigDamage("m1")), action: { a: "stopQueue" } }],
            otherwise: "retry",
            situations: [
              { label: "plan.manual.sit.damage", board: { ...ready, damage: 300 }, expect: 0 },
              { label: "plan.manual.sit.damage", board: { ...ready, damage: 800 }, expect: 1 },
            ],
          },
        },
        {
          card: "retries",
          title: "plan.manual.retriesTitle",
          lines: [
            [
              "manual.plan.battleGoal.budget",
              { retries: "rules.retry.aria", then: "rules.retry.thenAria" },
            ],
            [
              "manual.plan.battleGoal.ahead",
              { ...AHEAD, noSearch: "rules.row.noSearch" },
              { search: "aheadSearch.label" },
            ],
          ],
          elsewhere: ["prePlay.label", "rules.row.noSearch"],
        },
      ],
    },
  ];
}

const STAT_MAX_HP = gameSurface.battle.statRoles.maxHp;
const DEAD_FLAG = gameSurface.battle.heroState.deadFlag;

function unitOf(
  slot: number,
  m: ManualMember,
  hp: number,
  dead: boolean,
  cooling: ReadonlySet<number>,
): BattleUnit {
  const skills: BattleSkill[] = m.kit.map((s) => ({
    name: s.name,
    type_id: s.type_id,
    cooldown: cooling.has(s.type_id) ? 2 : 0,
    max_cooldown: s.cooldown,
    level: 1,
    rank: 1,
    priority: 0,
    is_starter: false,
    disabled: false,
  }));
  return {
    slot,
    id: slot,
    name: m.name,
    short_name: null,
    type_id: m.type_id,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: 1,
    hp: dead ? 0 : hp,
    damage_taken: 0,
    turn_meter: 0,
    turn_count: 0,
    stats: { [STAT_MAX_HP]: MAX_HP },
    base_stats: {},
    skills,
    status: dead ? [DEAD_FLAG] : [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
    kit_skill_ids: m.kit.map((s) => s.type_id),
  };
}

/** A situation's board as the plan and the battle goal read it. The enemy is a
 *  stand-in with no kit: the game's own target always has one to land on,
 *  and only a named target asks who it is (`foeNamed`). */
export function exampleInput(me: ManualMember, pal: ManualMember | null, b: Board): EvalInput {
  const big = skillsOf(me)?.big;
  const cooling = new Set(b.bigOnCooldown && big ? [big.type_id] : []);
  const hp = ((b.hpPct ?? 100) * MAX_HP) / 100;
  const first = unitOf(1, me, b.actor === 0 ? hp : MAX_HP, false, cooling);
  const second = pal
    ? unitOf(2, pal, b.actor === 1 ? hp : MAX_HP, b.palDead ?? false, cooling)
    : null;
  const allies = second ? [first, second] : [first];
  const foe: BattleUnit = {
    ...unitOf(
      9,
      b.foeNamed ? { ...(pal ?? me), kit: [] } : { type_id: 0, name: "", kit: [] },
      ((b.foeHpPct ?? 100) * MAX_HP) / 100,
      false,
      cooling,
    ),
    owner_id: 2,
    damage_taken: b.damage ?? 0,
  };
  const acting = b.actor === 1 && second ? second : first;
  const snapshot: BattleSnapshot = {
    in_battle: true,
    current_round: 1,
    current_turn: b.battleTurn ?? 1,
    active_hero_id: acting.id,
    active_hero_owner_id: acting.owner_id,
    teams: [
      { index: 0, is_player: true, units: allies },
      { index: 1, is_player: false, units: [foe] },
    ],
  };
  const teams = evalTeams(snapshot);
  return {
    unit: acting,
    allies: teams.allies,
    enemies: teams.enemies,
    snapshot,
    estimates: null,
    fight: { timeline: [snapshot], elapsedS: null, outcome: b.outcome ?? null, trials: null },
  };
}

/** What an example comes to on a board: the number of the skill priority that fires
 *  (0 = none), or the rule that acts (1-based, 0 = none). */
export function exampleOutcome(ex: ManualExample, input: EvalInput): number {
  if (ex.kind === "battleGoal") return firedRuleNo(ex.rules, evaluateRules(ex.rules, input, []));
  return firedSkillPriorityNo(
    ex.nodes,
    evaluatePlan(teamPlanOf({ plan: ex.nodes, named: [] }), input),
  );
}

/** The rule that acted in `trace`, 1-based in its lane; 0 = none. */
export function firedRuleNo(rules: FightRule[], trace: RulesTrace): number {
  return trace.fired ? rules.indexOf(trace.fired) + 1 : 0;
}
