/**
 * A team's Observatory area follows its PLACE, whatever the stored card says
 * — and only Nowhere keeps an area set by hand. A stage picked on the Teams
 * page saved the place without seeding a shared card, so the optimizer ran
 * the team with no area bonus at all until the stage was picked again there.
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import { placeArea, placeIsDungeon, placeOfStageId } from "./fightPlace";
import {
  applySlice,
  cardSliceOf,
  decodeTeamPlan,
  defaultSettings,
  defaultTeamPlan,
  layScenarioOnPlan,
  mergeTeamSettings,
} from "./optimizer/model";
import { sharedScenarioOf, teamScenarioSettings } from "./optimizer/teamScenario";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamScenario: ${what}`);
};

/** A Hydra stage, from the corpus's own ladder (`stages.json`). */
const HYDRA_STAGE_ID = 8039004;
const place = placeOfStageId(HYDRA_STAGE_ID);
const area = placeArea(place);
ok(place != null && area != null, "the Hydra stage has a place and an area");

const linked = { enemy: true, aura: true, pool: false };
const run = (plan: ReturnType<typeof defaultTeamPlan>, at: typeof place) =>
  mergeTeamSettings(defaultSettings(), sharedScenarioOf(plan, at), linked).context.area;

// Aimed on the Teams page: a place, no shared card.
const bare = defaultTeamPlan();
ok(run(bare, place) === area, "a team with a place and no shared card runs in its area");
ok(teamScenarioSettings(null, bare, place).context.area === area, "and Team setup shows that area");

// A shared card left naming a previous place.
const stale = defaultTeamPlan();
stale.context = { ...defaultSettings().context, area: "stale" };
ok(run(stale, place) === area, "the place wins over a stored area");

// Nowhere: nothing to follow, so the area set by hand stands.
const byHand = defaultTeamPlan();
byHand.context = { ...defaultSettings().context, area: "byHand" };
ok(run(byHand, null) === "byHand", "Nowhere keeps the hand-set area");
ok(teamScenarioSettings(null, byHand, null).context.area === "byHand", "and Team setup shows it");

// Dungeon-ness follows the place too: a bare team aimed at a stage fights it
// as the region is, not as the unaimed enemy's default.
ok(
  sharedScenarioOf(bare, place).enemy?.dungeon === placeIsDungeon(place),
  "a team's place decides whether it fights a dungeon",
);

// The WHOLE Enemy card is the team's: the effects on the enemy and the card's
// counts used to stay off the plan, so they were gone on the next open and no
// member ever ran them.
const picked = defaultSettings();
picked.damage.enemyEffects = [{ key: "atkDown", tier: 0.5 }];
picked.damage.counts = { ...picked.damage.counts, aliveEnemies: 1, hitsTaken: 3 };
const saved = defaultTeamPlan();
layScenarioOnPlan(saved, picked);
const stored = decodeTeamPlan(JSON.parse(JSON.stringify(saved)))!;
const reopened = teamScenarioSettings(null, stored, null).damage;
ok(reopened.enemyEffects[0]?.key === "atkDown", "Team setup reopens with the effects picked");
ok(reopened.counts.aliveEnemies === 1, "and with its counts");
const hers = defaultSettings();
hers.damage.counts.kills = 4;
const ran = mergeTeamSettings(hers, sharedScenarioOf(stored, null), linked).damage;
ok(ran.enemyEffects[0]?.tier === 0.5, "a linked member runs the team's effects");
ok(ran.counts.hitsTaken === 3, "and the team's counts");
ok(ran.counts.kills === 4, "her own card's counts stay hers");
const alone = mergeTeamSettings(hers, sharedScenarioOf(stored, null), { ...linked, enemy: false });
ok(alone.damage.enemyEffects.length === 0, "an unlinked member keeps her own enemy");

// A plan stored before the team held them reads as none picked.
const { enemyEffects: _fx, enemyCounts: _counts, ...before } = saved;
const older = decodeTeamPlan(before)!;
ok(older.enemyEffects.length === 0, "an older plan has no effects");
ok(older.enemyCounts.aliveEnemies === null, "and its counts are auto");

// Copying one card moves that card's counts alone.
const copied = applySlice(hers, cardSliceOf("enemy", picked)).damage.counts;
ok(copied.aliveEnemies === 1 && copied.kills === 4, "the Enemy card carries its own counts");
const own = applySlice(picked, cardSliceOf("ownChampion", hers)).damage.counts;
ok(own.aliveEnemies === 1 && own.kills === 4, "and the champion's card leaves them alone");
