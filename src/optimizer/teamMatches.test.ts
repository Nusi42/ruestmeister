/**
 * The team filter: the Teams rail and every team
 * picker match a query against a team's name, its note and its group's name.
 *
 * Run: `npm run test:unit`.
 */
import { defaultTeams, newTeam, newTeamGroup, teamMatches, withTeamNote } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamMatches: ${what}`);
};
const fold = (s: string) => s.toLowerCase();

const group = newTeamGroup("Dungeons");
const teams = { ...defaultTeams(), groups: [group] };
teams.teams.a = withTeamNote(newTeam("Arena core", teams), "Swap in Fire Knight\nfor Hard");
teams.teams.b = newTeam("Spider farm", teams, { group: group.id });
teams.order = ["a", "b"];

ok(teamMatches(teams, "a", "", fold), "an empty query takes every team");
ok(teamMatches(teams, "a", "arena", fold), "the name matches");
ok(teamMatches(teams, "a", "fire knight", fold), "the note matches");
ok(!teamMatches(teams, "b", "fire knight", fold), "a team without that note does not");
ok(teamMatches(teams, "b", "dungeon", fold), "the group's name matches");
ok(!teamMatches(teams, "a", "dungeon", fold), "an ungrouped team has no group name");
ok(!teamMatches(teams, "gone", "", fold), "a team that is not there matches nothing");

// A team is also found by a champion in it: long or short name, owned or not.
const withMembers = { ...teams, teams: { ...teams.teams } };
withMembers.teams.b = {
  ...teams.teams.b!,
  entries: { "7": { savedAt: 0, gear: {} }, "8": { savedAt: 0, gear: {} } },
  absent: { "8": { typeId: 1, name: "Far Away", champ: null } },
};
const owned = (id: number) =>
  id === 7 ? { name: "Fire Knight\u00A0Prime", shortName: "Kael" } : null;
ok(teamMatches(withMembers, "b", "fire knight", fold, owned), "a champion's long name");
ok(teamMatches(withMembers, "b", "kael", fold, owned), "a champion's short name");
ok(teamMatches(withMembers, "b", "far away", fold, owned), "a member not on the account");
ok(!teamMatches(withMembers, "a", "kael", fold, owned), "a team without her");
ok(!teamMatches(withMembers, "b", "kael", fold), "no champion lookup, no champion match");
