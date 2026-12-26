/**
 * Where a team plays: where it is built for,
 * `TeamBattle.place` — `playsRank` and the one lookup the key legs use,
 * `appTeamsAt`. A tie goes to the team higher in the list.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { placeOfPick, PLAYS_EXACT, playsRank, scopeOfPlace } from "./fightPlace";
import { appTeamsAt, appTeamsIn, CC_AREA, cityMap, keyLegTeams, TOWER_FIGHT } from "./keyLegs";
import { newTeam, type Team, type Teams } from "./optimizer/model";
import type { FightPlace } from "./plans";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}

// Two stages of one Hard district, and a stage of another.
const nodes = cityMap("Hard");
const a = nodes[30]!;
const b = nodes[31]!;
const other = nodes.find((n) => n.region !== a.region)!;
const placeOf = (n: (typeof nodes)[number]): FightPlace =>
  placeOfPick({ region: n.region, difficulty: "Hard", stage: n.stage, stageId: n.id })!;
const atA = placeOf(a);
const atB = placeOf(b);
const atOther = placeOf(other);

ok(atA != null && scopeOfPlace(atA).area === CC_AREA, "a city stage sits in the city's area");

ok(playsRank(atA, atA) === PLAYS_EXACT, "a team plays the stage it is built for");
ok(playsRank(atA, atB) === null, "and no other stage");
ok(playsRank(null, atA) === null, "a team of nowhere plays nowhere");
const deck: FightPlace = { t: "grimForest", difficulty: "Hard", stage: null, stageId: null };
const forestFight: FightPlace = {
  t: "grimForest",
  difficulty: "Hard",
  stage: null,
  stageId: 14022601,
};
ok(playsRank(deck, forestFight) === 1, "a deck team plays every forest fight of its difficulty");
ok(playsRank(deck, { ...forestFight, difficulty: "Normal" }) === null, "and no other difficulty");

// The account's teams, in list order: two at stage A, one at stage B.
let teams: Teams = { order: [], teams: {}, groups: [] } as unknown as Teams;
const add = (id: string, place: FightPlace | null, order: number[]) => {
  const team: Team = { ...newTeam(id, teams), order };
  team.battle = { ...team.battle, place };
  teams = { ...teams, order: [...teams.order, id], teams: { ...teams.teams, [id]: team } };
};
add("stageA", atA, [1, 2, 3, 4, 5, 6, 7, 8]);
add("stageA2", atA, [11, 12, 13, 14, 15]);
add("stageB", atB, [21, 22, 23, 24, 25]);
add("nowhere", null, [31, 32, 33, 34, 35]);

const at = (p: FightPlace) => appTeamsAt(teams, p).map((r) => r.name);
ok(at(atA).join() === "stageA,stageA2", "a tie goes to the team higher in the list");
ok(at(atB).join() === "stageB", "each stage plays its own team");
ok(at(atOther).length === 0, "a stage nobody names plays nobody of ours");
ok(appTeamsAt(teams, atA)[0]!.heroIds.length === 8, "a row carries the whole team, a pool too");

ok(
  appTeamsIn(teams, CC_AREA)
    .map((r) => r.name)
    .join() === "stageA,stageA2,stageB",
  "the city's teams: everyone placed in it, in list order",
);
const tower = keyLegTeams(null, teams, TOWER_FIGHT);
ok(tower.length === 0, "a tower leg lists no city team");
// A Tag Team fight saved as a team is an arena team (store step 16).
ok(
  newTeam("t", teams, { place: { t: "arena3x3" } }).battle.place?.t === "arena",
  "no team is born used at Tag Team",
);
console.log("playsAt: ok");
