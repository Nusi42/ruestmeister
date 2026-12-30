// A TEAM'S FIGHT as the optimizer reads it — the plan's shared cards with
// the team's own place laid in. Here rather than in `model.ts` because the
// Observatory area is DERIVED from the place (`placeArea`), and the place
// helpers import the model: a team's area is never a stored copy that can
// name a previous place (a stage picked on the Teams
// page left the optimizer without its area bonus).

import type { AppConfig } from "../api";
import { placeArea, placeIsDungeon } from "../fightPlace";
import type { FightPlace } from "../plans";
import {
  UNAIMED_ENEMY,
  defaultSettingsFor,
  seededPool,
  sharedEnemyOf,
  withPlaceArea,
  withSharedEnemy,
  type OptimizerSettings,
  type SharedScenario,
  type TeamPlan,
} from "./model";

/** The shared scenario of a plan, with the team's place laid into the
 *  enemy. A plan with no shared enemy but a place still shares the place: a
 *  fresh team's members fight where the team fights, against an unaimed
 *  enemy until the team picks one. */
export function sharedScenarioOf(plan: TeamPlan, place: FightPlace | null): SharedScenario {
  return {
    enemy:
      plan.enemy == null && place == null
        ? null
        : {
            ...(plan.enemy ?? sharedEnemyOf(UNAIMED_ENEMY)),
            place,
            // Dungeon-ness follows the place exactly as the area does
            // (`setPlace`): derived here, so a team aimed without a shared
            // enemy, or one stored under a previous place, cannot fight a
            // dungeon as open ground. Only Nowhere keeps the hand-set toggle.
            ...(place != null ? { dungeon: placeIsDungeon(place) } : {}),
          },
    enemyEffects: plan.enemyEffects,
    enemyCounts: plan.enemyCounts,
    context: plan.context,
    pool: plan.pool ?? seededPool(plan),
    area: placeArea(place),
  };
}

/**
 * A team's plan and place AS A SCENARIO HOLDER — the settings document the
 * Enemy and Aura & area cards edit, seeded from what the team shares. The
 * cards take a whole `OptimizerSettings`; a team stores only the two slices,
 * so both surfaces that host them (the Teams page's Purpose card and the
 * Optimizer's Team-setup tab) need this same seed.
 *
 * ONE function, beside `sharedScenarioOf`, so the next slice the shared
 * scenario grows is seeded on both surfaces or neither — seeded on one only,
 * the same team would land on two different documents depending on which
 * page the stage was picked from.
 */
export function teamScenarioSettings(
  config: AppConfig | null | undefined,
  plan: TeamPlan,
  place: FightPlace | null,
): OptimizerSettings {
  const s = defaultSettingsFor(config);
  const shared = sharedScenarioOf(plan, place);
  s.damage = withSharedEnemy(s.damage, shared);
  if (shared.context) s.context = structuredClone(shared.context);
  if (shared.pool) s.pool = { ...s.pool, ...structuredClone(shared.pool) };
  s.context = withPlaceArea(s.context, shared);
  return s;
}
