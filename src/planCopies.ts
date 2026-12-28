// WHICH COPY A PLAN NAMES. A plan keeps the copy as `nth`: her place among
// the team's copies of that champion, in team order. Shown, she is always the
// app's own number ("Kael II", `copyMarks.ts`), so the place never surfaces.
import { copyMarkOf, copyName, type MarkOf } from "./copyMarks";
import type { TranslateFn } from "./i18n";
import { sameChamp } from "./kits";

type Named = { type_id: number; nth?: number };
/** The team's members in order, the field first. */
export type PlanMembers = readonly { type_id: number; hero_id?: number | null }[];

export const planMembers = (team: { slots: PlanMembers; bench: PlanMembers }): PlanMembers => [
  ...team.slots,
  ...team.bench,
];

/** The number a champion a plan names is shown with: ours, the copy's own.
 *  Someone nobody owns (an enemy), or numbers switched off: her place.
 *  Undefined = the plan means any copy, or she is an only one. */
export function planCopyNumber(
  members: PlanMembers,
  c: Named,
  side: "ally" | "enemy",
  markOf: MarkOf = copyMarkOf,
): number | undefined {
  if (side === "enemy") return c.nth;
  const copies = members.filter((m) => sameChamp(m.type_id, c.type_id));
  const she = c.nth ? copies[c.nth - 1] : copies.length === 1 ? copies[0] : undefined;
  return (she && markOf({ id: she.hero_id, typeId: she.type_id })?.n) ?? c.nth;
}

const teamOf = new WeakMap<TranslateFn, { members: PlanMembers; markOf: MarkOf }>();

/** `t` for one team's plan texts: `champPickLabel` names a champion of ours
 *  by the copy this team fields. In a component: `usePlanT`. */
export function teamT(
  t: TranslateFn,
  team: { slots: PlanMembers; bench: PlanMembers },
  markOf: MarkOf = copyMarkOf,
): TranslateFn {
  const bound: TranslateFn = (key, params) => t(key, params);
  teamOf.set(bound, { members: planMembers(team), markOf });
  return bound;
}

/** "Kael" — or "Kael II" where the plan names one copy. With a plain `t` (no
 *  team known) a copy of ours is numbered by her place. */
export const champPickLabel = (
  t: TranslateFn,
  c: Named & { name: string },
  side: "ally" | "enemy",
): string => {
  const team = teamOf.get(t);
  return copyName(c.name, planCopyNumber(team?.members ?? [], c, side, team?.markOf));
};
