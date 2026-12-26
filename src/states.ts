// Computed-state registry: markers Rüstmeister derives that the game does not
// show as effects. One entry = id + label + color + derive fn; adding a state
// is a single entry here, and it lights up the battle board + tooltips.
// Game vocabulary (flag names) comes from the SSOT, never inline.

import gameSurface from "./gameSurface";
import type { BattleSnapshot, BattleTeam, BattleUnit } from "./api";
import type { TranslateFn } from "./i18n";
import { evaluatePlan, type TeamPlan } from "./plans";
import { isDead, kitSkills } from "./stats";

const CC_FLAGS = new Set<string>(gameSurface.battle.heroState.ccFlags);

export { isDead };

/** The evaluator's team view of a snapshot — THE `EvalInput` invariant,
 *  stated once for every consumer (runner, preview, badge): allies are the
 *  player team's EVERY unit, dead ones included (a revive needs a target,
 *  and copy numbering counts the fallen), enemies the LIVING only (damage
 *  estimates are positional against that array). See `EvalInput` in plans.ts. */
export function evalTeams(snapshot: BattleSnapshot): {
  my: BattleTeam | undefined;
  other: BattleTeam | undefined;
  allies: BattleUnit[];
  enemies: BattleUnit[];
  aliveAllies: BattleUnit[];
} {
  const my = snapshot.teams.find((t) => t.is_player);
  const other = snapshot.teams.find((t) => !t.is_player);
  const allies = my?.units ?? [];
  return {
    my,
    other,
    allies,
    enemies: (other?.units ?? []).filter((u) => !isDead(u)),
    aliveAllies: allies.filter((u) => !isDead(u)),
  };
}

/** The damage our side has dealt on a board: the enemy side's damage taken,
 *  the fallen included (the battle goal's `damageDealt` metric reads the same). The
 *  engine stores no per-unit dealt figure, so this is the only way to it. */
export function damageDealt(snap: BattleSnapshot): number {
  const other = snap.teams.find((t) => !t.is_player);
  return (other?.units ?? []).reduce((n, u) => n + u.damage_taken, 0);
}

/** A fight's result as the BOARD says it, where no result screen was read:
 *  LOST only when our side is wiped, WON when every enemy unit is down,
 *  else unknown — a Spider's Den win ends with the boss down and spiderlings
 *  standing, which "not every enemy dead" read as a loss. One
 *  reading for the run's at-end lane and for a play-ahead's. */
export function boardOutcome(snap: BattleSnapshot): boolean | null {
  const side = (player: boolean) =>
    snap.teams.filter((tm) => tm.is_player === player).flatMap((tm) => tm.units);
  const ours = side(true);
  const theirs = side(false);
  if (ours.length > 0 && ours.every(isDead)) return false;
  if (theirs.length > 0 && theirs.every(isDead)) return true;
  return null;
}

export type ComputedState = {
  id: string;
  /** 1–2 char glyph for the effects row. */
  glyph: string;
  label: string;
  /** MUI palette color key for the marker ring. */
  color: "info" | "warning" | "secondary";
};

export type StateContext = {
  snapshot: BattleSnapshot;
  /** The active team's battle plan, if one is running (src/plans.ts). */
  plan: TeamPlan | null;
  /** Badge labels are read by a user, and this is not a component — so the
   *  translator arrives with the rest of the context rather than as a hook. */
  t: TranslateFn;
};

/** Every state a unit is in this snapshot, in badge order. */
export function computedStates(unit: BattleUnit, ctx: StateContext): ComputedState[] {
  if (isDead(unit)) return [];
  const out: ComputedState[] = [];

  // Crowd-controlled: the unit cannot act this turn.
  const flag = unit.status.find((s) => CC_FLAGS.has(s));
  if (flag) {
    out.push({
      id: "cc",
      glyph: "CC",
      label: ctx.t("card.stateCrowdControlled", { flag: flag.replace(/^Is/, "") }),
      color: "warning",
    });
  }

  // Plan preview: what the team tree would do on this champion's turn.
  // OUR champions only: the tree is ours, and evaluatePlan would happily
  // decide for an enemy actor too (an a1 skill priority is eligible on anybody's turn).
  if (ctx.plan && ctx.plan.nodes.length > 0) {
    const { my, allies, enemies } = evalTeams(ctx.snapshot);
    if (my?.units.some((u) => u === unit)) {
      const trace = evaluatePlan(ctx.plan, {
        unit,
        allies,
        enemies,
        snapshot: ctx.snapshot,
        estimates: null,
      });
      if (trace.decision.action === "cast") {
        // The LIVE kit index is the actor's own numbering — what the badge says.
        const skill = kitSkills(unit)[trace.decision.liveIndex];
        out.push({
          id: "plan",
          glyph: `A${trace.decision.liveIndex + 1}`,
          label: ctx.t("card.statePlanNext", {
            skill:
              skill?.name ?? ctx.t("card.statePlanSkillNMid", { n: trace.decision.liveIndex + 1 }),
          }),
          color: "secondary",
        });
      }
    }
  }

  return out;
}
