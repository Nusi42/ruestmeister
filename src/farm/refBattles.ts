/**
 * Reference battles for events and tournaments that pay by turns
 * (`docs/farm-spec.md`, "Points paid by turns"). Fewer turns and a harder
 * stage score more, and the formula over the turns is not worked out, so
 * the points one win brings are measured: per turn rule, per stage, per team
 * and the gear it wears. A past battle counts ONLY when all of those are the
 * very same; without one the run counts from its own
 * first battle. Pure; the run keeps them on its record (`FarmRunFarm.refs`).
 */
import type { UiPiece } from "../optimizer/model";
import type { HeroId, RefBattles } from "./model";
import type { PointRule } from "./points";

/** What a reference battle must share with the battle to count. */
export type RefKey = Omit<RefBattles, "wins" | "points">;

/** A team as a reference compares it: the champions, in id order. */
export const teamOf = (team: readonly HeroId[]): HeroId[] => [...team].sort((a, b) => a - b);

/** The gear a team wears, as one text: per champion in id order every piece
 *  with its level and ascension, so an upgrade or a swap is another gear. */
export function gearOf(
  team: readonly HeroId[],
  pieces: readonly Pick<UiPiece, "id" | "level" | "ascendLevel" | "owner">[],
): string {
  return teamOf(team)
    .map((hero) => {
      const worn = pieces
        .filter((p) => p.owner === hero)
        .map((p) => `${p.id}.${p.level}.${p.ascendLevel}`)
        .sort();
      return `${hero}:${worn.join(",")}`;
    })
    .join("|");
}

/** A turn rule as a reference names it: two events with the same table at
 *  the same stage pay the same. */
export const ruleOf = (rule: PointRule): string => JSON.stringify([rule.action, rule.conditions]);

const same = (a: RefKey, b: RefKey): boolean =>
  a.stage === b.stage && a.rule === b.rule && a.gear === b.gear && a.team.join() === b.team.join();

/** The points one normal win brought in the matching references; null: none
 *  matches, or none was won. */
export function refPerWin(refs: readonly RefBattles[], key: RefKey): number | null {
  let wins = 0;
  let points = 0;
  for (const r of refs)
    if (same(r, key)) {
      wins += r.wins;
      points += r.points;
    }
  return wins > 0 ? points / wins : null;
}

/** The references with `wins` normal wins and their `points` added under `key`. */
export function addRef(
  refs: readonly RefBattles[],
  key: RefKey,
  wins: number,
  points: number,
): RefBattles[] {
  const at = refs.findIndex((r) => same(r, key));
  if (at < 0) return [...refs, { ...key, wins, points }];
  return refs.map((r, i) =>
    i === at ? { ...r, wins: r.wins + wins, points: r.points + points } : r,
  );
}
