/**
 * What may be tried (`src/tryMove.ts`): the acting unit's castable skills,
 * whom each may be aimed at and how a pick resolves. The Battle page draws
 * its Try row from it.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { BattleSkill, BattleSnapshot, BattleUnit } from "./api";
import gameSurface from "./gameSurface";
import type { PlanSkill } from "./kits";
import { tryModel, tryTargetsFor } from "./tryMove";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`tryMove: ${what}`);
}

const DEAD = gameSurface.battle.heroState.deadFlag;
const KAEL = 1001;
const SEER = 2001;
const [SLASH, MEND, RISE, COVER] = [10011, 10012, 10013, 10014];

const skill = (type_id: number, cooldown = 0): BattleSkill =>
  ({ type_id, name: `s${type_id}`, cooldown }) as BattleSkill;

const unit = (id: number, typeId: number, ownerId: number, dead = false): BattleUnit =>
  ({
    id,
    owner_id: ownerId,
    type_id: typeId,
    name: `u${id}`,
    skills: [skill(SLASH), skill(MEND, 2), skill(RISE), skill(COVER)],
    kit_skill_ids: [SLASH, MEND, RISE, COVER],
    status: dead ? [DEAD] : [],
    effects: [],
  }) as unknown as BattleUnit;

const kael = unit(1, KAEL, 0);
const seer = unit(2, SEER, 0);
const fallen = unit(3, SEER, 0, true);
const boss = unit(9, 5000, 1);
const snap = {
  teams: [
    { is_player: true, units: [kael, seer, fallen] },
    { is_player: false, units: [boss] },
  ],
} as unknown as BattleSnapshot;

const kit: PlanSkill[] = [
  { type_id: SLASH, name: "Slash", cooldown: 0, side: "enemy" },
  { type_id: MEND, name: "Mend", cooldown: 4, side: "ally" },
  { type_id: RISE, name: "Rise", cooldown: 0, side: "deadAlly" },
  { type_id: COVER, name: "Cover", cooldown: 3, side: "ally", excludesSelf: true },
];

// targets -----------------------------------------------------------------
const ids = (us: BattleUnit[]) => us.map((u) => u.id).join();
ok(ids(tryTargetsFor(snap, kael, kit, SLASH)) === "9", "an enemy skill reaches the living enemies");
ok(ids(tryTargetsFor(snap, kael, kit, MEND)) === "1,2", "an ally skill the living allies");
ok(ids(tryTargetsFor(snap, kael, kit, RISE)) === "3", "a revive only the fallen");
{
  // Block Revive stays on the dead: such a champion is no target for a revive.
  const blocked = {
    ...fallen,
    status: [...fallen.status, gameSurface.battle.heroState.reviveBlockedFlag],
  };
  const held = {
    ...snap,
    teams: [{ is_player: true, units: [kael, seer, blocked] }, snap.teams[1]!],
  } as BattleSnapshot;
  ok(tryTargetsFor(held, kael, kit, RISE).length === 0, "a blocked fallen is no revive target");
}
ok(
  ids(tryTargetsFor(snap, kael, kit, COVER)) === "2",
  "and never the caster where it refuses them",
);
ok(tryTargetsFor(snap, null, kit, SLASH).length === 0, "nobody acting: nobody to aim at");
{
  // Taunt, then Veil, decide whom an enemy skill may be aimed at.
  const { tauntFamily: TAUNT, veilFamily: VEIL } = gameSurface.battle.heroState;
  const foe = (id: number, ...on: string[]) =>
    ({ ...unit(id, 5000 + id, 1), effects: on.map((kind) => ({ kind })) }) as BattleUnit;
  const aims = (seesVeil: boolean, ...units: BattleUnit[]) =>
    ids(
      tryTargetsFor(
        { teams: [snap.teams[0], { is_player: false, units }] } as unknown as BattleSnapshot,
        kael,
        [{ ...kit[0]!, seesVeil }],
        SLASH,
      ),
    );
  ok(aims(false, foe(7), foe(8, VEIL)) === "7", "a veiled enemy is no target beside an open one");
  ok(aims(true, foe(7), foe(8, VEIL)) === "7,8", "unless the skill sees through Veil");
  ok(aims(false, foe(7, VEIL), foe(8, VEIL)) === "7,8", "all under Veil: any of them");
  ok(aims(false, foe(7), foe(8, VEIL, TAUNT)) === "8", "Taunt draws the aim, veiled or not");
  ok(aims(true, foe(7, VEIL), foe(8, TAUNT)) === "8", "and from a skill that sees Veil too");
}

// the model ---------------------------------------------------------------
const m = tryModel(snap, kael, kit, null);
ok(
  m.kit.map((s) => s.type_id).join() === `${SLASH},${RISE},${COVER}`,
  "a skill on cooldown is out",
);
ok(m.skill === undefined && m.chipSkill?.type_id === SLASH, "unpicked: the first skill's targets");
ok(tryModel(snap, null, kit, null).kit.length === 0, "the enemy up: nothing to cast");
const blocked = {
  ...kael,
  skills: kael.skills.map((s) => (s.type_id === RISE ? { ...s, disabled: true } : s)),
} as BattleUnit;
ok(
  tryModel(snap, blocked, kit, null)
    .kit.map((s) => s.type_id)
    .join() === `${SLASH},${COVER}`,
  "a blocked skill is out, as the plan's own readiness reads it",
);

// An ascension swaps Kael's A2 (15102 at 1510, 15104 from 1513 on): the corpus
// kit of one variant still answers for the live skill of the other.
{
  const corpus: PlanSkill[] = [
    { type_id: 15101, name: "A1", cooldown: 0, side: "enemy" },
    { type_id: 15102, name: "A2", cooldown: 3, side: "ally" },
  ];
  const ascended = {
    ...kael,
    skills: [skill(15101), skill(15104)],
    kit_skill_ids: [15101, 15104],
  } as BattleUnit;
  ok(
    tryModel(snap, ascended, corpus, null).kit.length === 2,
    "a slot twin is castable, not filtered out",
  );
  ok(ids(tryTargetsFor(snap, ascended, corpus, 15104)) === "1,2", "and aimed on its twin's side");
}
