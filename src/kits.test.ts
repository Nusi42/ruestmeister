/**
 * `teamOnBoard` / `heldByTeam` — the one test for "is this team the side
 * fighting?" and "does the picker hold only this team?". The Battle page's
 * Team list, the Run card's Join, the Teams page's Play, the run's join and
 * Drive's replace question all ask through them, so they must agree.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { heldByTeam, kitKey, teamOnBoard } from "./kits";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`kits: ${what}`);
};
const team = [{ type_id: 1510 }, { type_id: 4440 }];

ok(teamOnBoard(team, [4440, 1510]), "every champion on the board");
ok(teamOnBoard(team, [1513, 4440, 9990]), "an ascended copy and a summon still count");
ok(!teamOnBoard(team, [1510]), "one missing is not the team");
ok(!teamOnBoard([], [1510]), "a team of nobody fights nothing");

ok(heldByTeam([], team), "an empty picker replaces nothing");
ok(heldByTeam([1513], team), "an ascended copy is the team's own");
ok(!heldByTeam([1510, 7770], team), "a champion not of the team is someone else's");

// A kit read with passives is the exact variant's: a top ascension can carry
// a passive its base form lacks, so the two must not share a cache entry.
ok(kitKey(8270, true) !== kitKey(8276, true), "passive kits are cached per variant");
ok(kitKey(8270, false) === kitKey(8276, false), "plan kits stay one per champion");
