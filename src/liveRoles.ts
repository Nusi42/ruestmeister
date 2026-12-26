// LIVE ARENA ROLES: a team used at Live Arena names
// ROLES — the Grim Forest's roles, on one team — each a list of its members,
// most wanted first. A champion may stand in several roles ("Primary Damage
// Dealer", "Secondary Damage Dealer"). Its PICK ORDER says how many of each
// role the draft takes, top first ("two damage dealers, two supporters"); a
// champion fills one place, whatever roles they are in, and the members fill
// the places left in their own order.

import { fieldSize, pickLines, type LiveDraft, type LiveRole } from "./plans";

/** The draft takes this many champions of ours: a Live Arena field. */
export const LIVE_PICKS = fieldSize({ t: "liveArena" });

/** A role's champions that are still members, in the role's order. */
export function roleChamps(role: LiveRole, order: readonly number[]): number[] {
  const members = new Set(order);
  return role.champs.filter((h) => members.has(h));
}

/** The picks the pick order asks for, all together — more than the draft's
 *  five means the lines lower down get fewer. */
export const rolePicks = (live: LiveDraft) =>
  pickLines(live.picks, live.roles).reduce((a, x) => a + x.count, 0);

/** The lines the draft plan carries to the backend, top first: each a count
 *  and the role's champions, most wanted first. */
export function planRoles(live: LiveDraft, order: readonly number[]) {
  return pickLines(live.picks, live.roles).flatMap((x) => {
    const role = live.roles.find((r) => r.id === x.roleId);
    return role && x.count > 0 ? [{ count: x.count, ids: roleChamps(role, order) }] : [];
  });
}

/** Champions put into a role from the champion picker: kept ones keep their
 *  place, new ones join its end. One not in the team yet joins it last. */
export function withRoleChamps(
  roles: readonly LiveRole[],
  order: readonly number[],
  roleId: string,
  ids: readonly number[],
): { roles: LiveRole[]; order: number[] } {
  const out = roles.map((r) => {
    if (r.id !== roleId) return r;
    const kept = r.champs.filter((h) => ids.includes(h));
    return { ...r, champs: [...kept, ...ids.filter((h) => !kept.includes(h))] };
  });
  return { roles: out, order: [...order, ...ids.filter((h) => !order.includes(h))] };
}

/** A member dropped onto a role: last in it, unless it holds them already. */
export function addToRole(roles: readonly LiveRole[], roleId: string, heroId: number): LiveRole[] {
  return roles.map((r) =>
    r.id === roleId && !r.champs.includes(heroId) ? { ...r, champs: [...r.champs, heroId] } : r,
  );
}
