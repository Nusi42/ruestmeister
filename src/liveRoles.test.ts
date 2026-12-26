/**
 * A Live Arena team's roles (`src/liveRoles.ts`): the pick order the draft
 * gets, a champion in several roles, and the stored shape. Made-up ids.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { addToRole, planRoles, rolePicks, withRoleChamps } from "./liveRoles";
import { newLiveDraft, normalizeLiveDraft, pickLines, type LiveRole } from "./plans";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const role = (id: string, champs: number[]): LiveRole => ({ id, name: id, champs });
// Members 1..8; 11 is no member (a role may still name them after they left).
const order = [1, 2, 3, 4, 5, 6, 7, 8];
// One champion in two roles: 3 is a primary and a secondary damage dealer.
const roles = [role("dd1", [3, 1, 11]), role("dd2", [2, 3]), role("sup", [5])];

{
  // The pick order: every role, stored lines first, a new role at 0.
  const live = { ...newLiveDraft(), roles, picks: [{ roleId: "sup", count: 2 }] };
  ok(
    same(pickLines(live.picks, live.roles), [
      { roleId: "sup", count: 2 },
      { roleId: "dd1", count: 0 },
      { roleId: "dd2", count: 0 },
    ]),
    "a role not in the order joins its end at 0",
  );
  ok(same(planRoles(live, order), [{ count: 2, ids: [5] }]), "a role at 0 is not sent");
  ok(rolePicks(live) === 2, "picks add up");
  const both = {
    ...live,
    picks: [
      { roleId: "dd1", count: 1 },
      { roleId: "dd2", count: 1 },
    ],
  };
  ok(
    same(planRoles(both, order), [
      { count: 1, ids: [3, 1] },
      { count: 1, ids: [2, 3] },
    ]),
    "a champion in two roles is sent in both; a non-member in none",
  );
}
{
  // Picked into a role: kept ones keep their place; a new one joins the
  // team; other roles keep theirs.
  const r = withRoleChamps(roles, order, "sup", [9, 3, 5]);
  ok(same(r.roles[2].champs, [5, 9, 3]), "kept first, new at the end");
  ok(same(r.roles[0].champs, [3, 1, 11]), "the other roles keep theirs");
  ok(r.order.includes(9), "a new champion joins the team");
  // Dropped onto a role: last in it, once.
  ok(same(addToRole(roles, "sup", 4)[2].champs, [5, 4]), "a drop joins the role last");
  ok(same(addToRole(roles, "sup", 5)[2].champs, [5]), "never twice in one role");
}
{
  // The stored shape: junk is guarded; a champion may stand in two roles.
  const back = normalizeLiveDraft({
    roles: [
      { id: "a", name: "A", champs: [1, 1, "x", 2] },
      { id: "a", name: "dup", champs: [] },
      { id: "b", name: "B", champs: [2, 3] },
      { name: "no id" },
    ],
    picks: [{ roleId: "a", count: 9 }, { roleId: "a", count: 1 }, { count: 1 }],
  });
  ok(back.roles.length === 2, "one role per id");
  ok(same(back.roles[0].champs, [1, 2]) && same(back.roles[1].champs, [2, 3]), "2 in both");
  ok(same(back.picks, [{ roleId: "a", count: 5 }]), "a count 0..5, one line per role");
  ok(same(normalizeLiveDraft({}).roles, []), "no roles stored: none");
  ok(normalizeLiveDraft({}).fill === "top", "no fill stored: the top role first");
  ok(normalizeLiveDraft({ fill: "each" }).fill === "each", "one of each first is kept");
  ok(normalizeLiveDraft({ fill: "bogus" }).fill === "top", "an unknown fill: the top role first");
}
console.log("liveRoles: ok");
