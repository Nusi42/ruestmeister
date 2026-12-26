// TRY A MOVE — what the ACTING unit may cast, and at whom: its castable
// skills and the legal targets of each. Best move tries each of them
// (`src/bestMove.ts`); the runner checks a command's target against it. No
// React, no catalog.

import type { BattleSkill, BattleSnapshot, BattleUnit, ShadowPick, TargetSide } from "./api";
import { planSkillIndex, type PlanSkill } from "./kits";
import { aimable, isDead, isRevivable, kitSkills } from "./stats";

/** May `unit` cast a skill aiming at `side` on `target`? A command aimed at
 *  the wrong side is one the engine throws on, which ends the fight (Edge
 *  of Death @ a living ally) — so every aim, the plan's, a
 *  what-if's and Best move's, is asked here. `allies` is `unit`'s whole side,
 *  fallen included; an unknown side is an enemy skill's. Taunt and Veil are
 *  not asked: an area skill reaches those it may not be aimed at (`aimable`
 *  is whom it may). */
export function legalTarget(
  side: TargetSide | undefined,
  excludesSelf: boolean,
  unit: BattleUnit,
  target: BattleUnit,
  allies: readonly BattleUnit[],
): boolean {
  const self = target.owner_id === unit.owner_id && target.id === unit.id;
  if (excludesSelf && self) return false;
  const ours = allies.includes(target);
  const dead = isDead(target);
  switch (side) {
    // A fallen champion under Block Revive is no target for a revive.
    case "deadAlly":
      return ours && isRevivable(target);
    case "anyAlly":
      return ours && (!dead || isRevivable(target));
    case "ally":
      return ours && !dead;
    case "selfcast":
      return self;
    default:
      return !ours && !dead;
  }
}

/** Whom `skillTypeId` of `actor` may be aimed at on `snap`, by the corpus
 *  kit's side (an unknown skill is read as an enemy skill). */
export function tryTargetsFor(
  snap: BattleSnapshot | null,
  actor: BattleUnit | null,
  corpusKit: PlanSkill[],
  skillTypeId: number,
): BattleUnit[] {
  if (!actor) return [];
  const k = corpusKit[planSkillIndex(corpusKit, skillTypeId)];
  const side = k?.side ?? "enemy";
  if (side === "selfcast") return [actor];
  const own = snap?.teams.find((tm) => tm.is_player)?.units ?? [];
  const foes = snap?.teams.find((tm) => !tm.is_player)?.units ?? [];
  const legal = [...own, ...foes].filter((u) =>
    legalTarget(side, k?.excludesSelf === true, actor, u, own),
  );
  return side === "enemy" ? aimable(legal, k?.seesVeil) : legal;
}

/** One board's move model: what the acting unit may cast, what is picked,
 *  and whom the picked skill (or the first, before one is) reaches. */
export type TryModel = {
  snap: BattleSnapshot | null;
  /** The acting unit of OURS; null while the enemy is up (or no board). */
  actor: BattleUnit | null;
  corpusKit: PlanSkill[];
  /** The kit as the game numbers it (A1…). */
  full: BattleSkill[];
  /** What can be cast now: off cooldown, not blocked, and no passive — what
   *  the plan's own "skill is ready" reads (`plans.ts`), so Try never offers
   *  a cast the engine refuses. */
  kit: BattleSkill[];
  skill: BattleSkill | undefined;
  /** The skill the target box answers for: the picked one, else the first. */
  chipSkill: BattleSkill | undefined;
  targets: BattleUnit[];
  target: BattleUnit | undefined;
};

export function tryModel(
  snap: BattleSnapshot | null,
  actor: BattleUnit | null,
  corpusKit: PlanSkill[],
  pick: ShadowPick | null,
): TryModel {
  const full = actor ? kitSkills(actor) : [];
  const kit = full.filter(
    (s) =>
      s.cooldown === 0 &&
      !s.disabled &&
      (corpusKit.length === 0 || planSkillIndex(corpusKit, s.type_id) >= 0),
  );
  const skill = kit.find((s) => s.type_id === pick?.skillTypeId);
  const chipSkill = skill ?? kit[0];
  const targets = chipSkill ? tryTargetsFor(snap, actor, corpusKit, chipSkill.type_id) : [];
  const target = targets.find((u) => u.id === pick?.targetId && u.owner_id === pick?.targetOwnerId);
  return { snap, actor, corpusKit, full, kit, skill, chipSkill, targets, target };
}

/** The shadow's word for `skill` cast on `target`. */
export function pickOf(skill: BattleSkill, target: BattleUnit): ShadowPick {
  return { skillTypeId: skill.type_id, targetId: target.id, targetOwnerId: target.owner_id };
}
