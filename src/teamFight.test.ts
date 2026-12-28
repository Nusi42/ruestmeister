/**
 * `moveMember` — the one function that re-orders a team. The Team tab's drag,
 * its menu and keys and the agent tool all go through it, and the first
 * fielded member LEADS, so an off-by-one here fields the wrong leader.
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import {
  fightIsTeams,
  importedTeam,
  moveMember,
  picksSpelledOut,
  portableOptimizer,
  portableSettings,
  portableTeam,
  settingsFromSavedGear,
  sharedSavedPiece,
  plansFollowMembers,
  skipsFollowMembers,
  teamForSquad,
  type MemberDrop,
} from "./teamFight";
import { champKey } from "./kits";
import { placeOfStageId } from "./fightPlace";
import { newTeamBattle, type FieldedTeam, type FightPlace } from "./plans";
import {
  SET_INFOS,
  defaultSettings,
  defaultTeamPlan,
  defaultTeams,
  newTeam,
  newTeamMember,
  portableChamp,
  replaceTeamMember,
  snapshotGear,
  teamEntryDrift,
  teamStatPreview,
  type UiChampion,
} from "./optimizer/model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamFight: ${what}`);
};
const ORDER = [1, 2, 3, 4, 5, 6, 7] as const;
/** A field of five, two in the pool. */
const FIELD = 5;
const moved = (from: number, drop: MemberDrop) => moveMember(ORDER, FIELD, from, drop).join(",");
const gap = (index: number): MemberDrop => ({ zone: "gap", index });

// ON a tile still swaps — the gap zone did not change what a slot drop means.
ok(moved(3, { zone: "slot", index: 0 }) === "4,2,3,1,5,6,7", "a slot drop swaps the two");
ok(moved(2, { zone: "slot", index: 2 }) === ORDER.join(","), "a drop on itself changes nothing");
ok(
  moveMember([1, 2], FIELD, 0, { zone: "slot", index: 4 }).join(",") === "2,1",
  "empty slot = end",
);

// BETWEEN tiles inserts: the gap names the member it lands in front of.
ok(moved(3, gap(0)) === "4,1,2,3,5,6,7", "to the front: everybody else one back");
ok(moved(3, gap(1)) === "1,4,2,3,5,6,7", "leftwards, between the first two");
ok(moved(0, gap(3)) === "2,3,1,4,5,6,7", "rightwards lands in front of the named member");
ok(moved(0, gap(7)) === "2,3,4,5,6,7,1", "the gap past the last member is the end");
ok(moved(0, gap(99)) === "2,3,4,5,6,7,1", "a gap beyond the team is clamped to the end");

// The gaps either side of the member itself are where they already stand.
ok(moved(3, gap(3)) === ORDER.join(","), "the gap in front of itself changes nothing");
ok(moved(3, gap(4)) === ORDER.join(","), "the gap behind itself changes nothing");

// Across the field's edge: an insert from the pool pushes the last fielded
// member out, and nobody is lost or doubled.
ok(moved(6, gap(0)) === "7,1,2,3,4,5,6", "a pool member inserted first leads, the fifth benches");
ok(moved(0, gap(FIELD)) === "2,3,4,5,1,6,7", "the field's end gap is its last slot");

// The pool drop is what it was.
ok(
  moved(1, { zone: "pool" }) === "1,3,4,5,6,2,7",
  "onto the pool: off the field, the next steps up",
);
ok(moved(5, { zone: "pool" }) === "1,2,3,4,5,7,6", "a pool member dropped on the pool goes last");
ok(moved(6, { zone: "pool" }) === ORDER.join(","), "the last one dropped on the pool stays");

// Never mutates, never loses a member, and a bad index is refused whole.
const before = [...ORDER];
moveMember(ORDER, FIELD, 2, gap(0));
ok(ORDER.join(",") === before.join(","), "the input order is untouched");
ok(moved(-1, gap(0)) === ORDER.join(","), "a member that is not there moves nothing");
ok(moved(7, gap(0)) === ORDER.join(","), "an index past the team moves nothing");

// ------------------------- the travelling optimizer setup --------------------
//
// A team file lets the other side build a team LIKE this one:
// a member the team set up travels with that setup, one it never
// did travels with a setup made from the gear saved on the team.

const champ = (id: number, typeId: number, level = 60, masteryIds: number[] = []) =>
  ({ id, typeId, level, masteryIds, skills: [], equipped: {} }) as unknown as UiChampion;
/** A set that pays per piece, and a classic one that pays per completion. */
const VARIABLE = SET_INFOS.find((s) => s.subSets?.length)!;
const CLASSIC = SET_INFOS.find((s) => !s.subSets?.length && s.pieces === 4)!;

// A setup made from saved gear: what she reached, what she wore, her tree.
{
  const made = settingsFromSavedGear(
    defaultSettings(),
    champ(10, 1001, 60, [501, 502]),
    [60_000.4567, 0, 3_900, 251.9999, 0, 0, 0.7512349, 1.5],
    // Nine of the variable set would be nine; here five, plus five of a
    // four-piece set — one completion and a stray.
    [...Array(5).fill(VARIABLE.setKindId), ...Array(5).fill(CLASSIC.setKindId), 0],
  );
  ok(made.stats[0]?.min === 60_000.456, "a min is what she reached, never rounded UP past it");
  ok(made.stats[1]?.min === null, "a stat the gear gave nothing of asks for nothing");
  ok(made.stats[6]?.min === 0.751, "a crit fraction keeps its scale");
  const need = new Map(made.requiredSets.map((r) => [r.set, r.pieces]));
  ok(need.get(VARIABLE.setKindId) === 5, "a per-piece set is required piece for piece");
  ok(need.get(CLASSIC.setKindId) === 4, "a classic set only in whole completions");
  ok(!need.has(0), "setless pieces require nothing");
  ok(made.masteries?.join(",") === "501,502", "her masteries ride along");
  ok(made.blessingId === null && made.relicId === null, "blessing and relic stay the importer's");
  ok(
    made.stats.every((r) => r.priority === 0),
    "what to maximize is not in gear",
  );
}

// No totals (no stat capture, nothing saved): the sets and the tree still go.
{
  const made = settingsFromSavedGear(defaultSettings(), champ(10, 1001), null, []);
  ok(
    made.stats.every((r) => r.min === null),
    "no totals, no mins — and no error",
  );
  ok(made.masteries === null, "no masteries learned reads as her own, not as none");
}

// What only means something on the exporting account is taken off.
{
  const s = defaultSettings();
  s.pool.excludedChampions = [10];
  s.pool.excludedTeams = ["t1"];
  s.pool.onlyGearTags = [3];
  s.context.areaBonuses = { arena: { hp: 0.1 } };
  s.damage.enemy.source = { t: "named", id: "my-boss" };
  s.damage.enemy.def = 4321;
  s.slots["1"]!.mode = "current";
  const out = portableSettings(s);
  ok(out.pool.excludedChampions.length === 0, "a pool filter naming my champions stays home");
  ok(
    out.pool.excludedTeams.length === 0 && out.pool.onlyGearTags.length === 0,
    "and my teams, tags",
  );
  ok(Object.keys(out.context.areaBonuses).length === 0, "my area-bonus row stays home");
  ok(out.damage.enemy.source === null, "an enemy named on my PC travels as its numbers");
  ok(out.damage.enemy.def === 4321, "…and the numbers do travel");
  ok(out.slots["1"]!.mode === "search", '"keep the current piece" names a piece of MY vault');
  ok(s.slots["1"]!.mode === "current", "the stored settings are untouched");
}

// The round trip: plan order kept, members named by index, copies told apart.
{
  const mine = [champ(10, 1001), champ(11, 1002), champ(12, 1001)];
  const byId = new Map(mine.map((c) => [c.id, c]));
  const tuned = defaultSettings();
  tuned.stats[3]!.priority = 80;
  // Slots & Glyphs and the Gear pool: this account's vault, never shared.
  tuned.slots["2"]!.mains = ["1:pct"];
  tuned.pool.level16 = true;
  const made = defaultSettings();
  made.stats[3]!.min = 250;
  const plan = defaultTeamPlan();
  // Ranked 11 first; 12 was never set up, 10 is not in the plan at all.
  plan.members = [{ ...newTeamMember(11), settings: tuned, linkedEnemy: false }, newTeamMember(12)];
  plan.reserveTop = 3;
  const heroIds = [10, 11, 12];
  const optimizer = portableOptimizer(
    plan,
    heroIds,
    (m) => m.settings,
    () => made,
  );
  ok(optimizer.members.map((m) => m.member).join(",") === "1,2,0", "the plan's rank, by index");
  ok(optimizer.members[0]!.settings.stats[3]!.priority === 80, "a set-up member keeps her setup");
  ok(optimizer.members[0]!.linkedEnemy === false, "…and her links");
  ok(optimizer.members[1]!.settings.stats[3]!.min === 250, "one never set up gets the made one");
  ok(optimizer.members[2]!.settings.stats[3]!.min === 250, "so does one the plan never listed");

  const team = {
    name: "Crew",
    color: "#112233",
    order: heroIds,
    // The leader order names copies: the second 1001, then the 1002.
    battle: { ...newTeamBattle(), live: { ...newTeamBattle().live, leaderIds: [12, 11] } },
    plan,
    entries: {},
    absent: {},
  } as unknown as Parameters<typeof portableTeam>[0];
  const file = JSON.parse(JSON.stringify(portableTeam(team, byId, () => undefined, optimizer)));

  // The other account: two copies of 1001 (levels differ), one 1002.
  const theirs = [champ(70, 1001, 50), champ(71, 1001, 60), champ(72, 1002, 60)];
  const back = importedTeam(
    file,
    "x",
    defaultTeams(),
    theirs,
    new Map(theirs.map((c) => [c.id, c])),
  );
  ok(back.order.join(",") === "71,72,70", "two of one champion resolve to two copies, best first");
  ok(
    back.battle.live.leaderIds.join(",") === "70,72",
    "the leader order travels by member and lands on the copies they resolved to",
  );
  ok(file.battle.live.leaderIds.length === 0, "the file names nobody's copy");
  ok(
    back.plan?.members.map((m) => m.heroId).join(",") === "72,70,71",
    "the plan names their copies",
  );
  ok(back.plan?.members[0]?.settings?.stats[3]?.priority === 80, "the setup arrives on the team");
  ok(back.plan?.members[0]?.linkedEnemy === false, "with its links");
  ok(back.plan?.reserveTop === 1, "When a member finishes stays with its account");
  const arrived = back.plan?.members[0];
  ok(
    arrived?.settings?.slots["2"]?.mains.length === 0 && arrived.settings.pool.level16 === false,
    "Slots & Glyphs and the Gear pool are the importer's own",
  );
  ok(arrived?.linkedPool === true && back.plan?.pool === null, "the team's Gear pool too");
  const aimed = back.entries["71"];
  ok(
    aimed?.target?.level === 60 && Object.keys(aimed.gear).length === 0,
    "an owned member arrives with the build to reach and no saved gear",
  );
  ok(!teamEntryDrift(aimed!, theirs[1]!, new Map()).inSync, "which is not her gear as saved");

  // The saved column is that build; saving gear to her ends it.
  const own = { ...theirs[1]!, base: [100, 10], totalBonus: [50, 5] } as UiChampion;
  const aim = { ...aimed!, target: { ...aimed!.target!, base: [100, 10], totalBonus: [400, 30] } };
  const preview = teamStatPreview(own, aim, new Map());
  ok(preview?.now.join(",") === "150,15", "now is what she has");
  ok(preview?.saved.join(",") === "500,40", "saved is the build to reach");
  ok(!("target" in snapshotGear(own)), "a snapshot of her own gear carries no build");

  // A member they do not own takes her setup with her; nobody else shifts.
  const fewer = [champ(80, 1001, 60)];
  const partial = importedTeam(
    file,
    "x",
    defaultTeams(),
    fewer,
    new Map(fewer.map((c) => [c.id, c])),
  );
  ok(partial.order.join(",") === "80,-2,-3", "a member they do not own keeps her place");
  ok(partial.absent["-2"]?.typeId === 1002, "and who she is");
  ok(partial.plan?.members.map((m) => m.heroId).join(",") === "-2,-3,80", "and her rank");
  ok(partial.plan?.members[0]?.settings?.stats[3]?.priority === 80, "and her setup");
  ok(partial.plan?.members[2]?.settings?.stats[3]?.min === 250, "the owned one keeps HERS");

  // One of theirs takes her place: the setup stays, the placeholder goes.
  const sub = champ(81, 2002, 60);
  const swapped = replaceTeamMember(
    partial,
    -2,
    81,
    new Map([...fewer, sub].map((c) => [c.id, c])),
  );
  ok(swapped.order.join(",") === "80,81,-3", "a replacement stands where she stood");
  ok(
    !("-2" in swapped.absent) && !("-2" in swapped.entries) && "81" in swapped.entries,
    "as herself",
  );
  ok(swapped.plan?.members[0]?.heroId === 81, "at her rank");
  ok(swapped.plan?.members[0]?.settings?.stats[3]?.priority === 80, "with her setup");
  ok(
    replaceTeamMember(partial, -2, 80, new Map(fewer.map((c) => [c.id, c]))) === partial,
    "a member cannot replace another",
  );

  // She travels on as she arrived.
  const again = portableTeam(partial, new Map(fewer.map((c) => [c.id, c])), () => undefined);
  ok(
    again.members.map((m) => m.type_id).join(",") === "1001,1002,1001",
    "an absent member exports",
  );

  // A file written before setups travelled lands as it always did.
  const { optimizer: _none, ...old } = file;
  const plain = importedTeam(
    old,
    "x",
    defaultTeams(),
    theirs,
    new Map(theirs.map((c) => [c.id, c])),
  );
  ok(plain.plan === null && plain.order.length === 3, "a format-1 file imports with no setup");

  // She travels as her SAVED gear makes her, not as the last sync saw her.
  const synced = {
    ...champ(90, 1003),
    base: [100, 10],
    totalBonus: [900, 90],
    artifactsBonus: [800, 80],
  } as UiChampion;
  const sheets = portableChamp(synced, [[1, 2]], { totals: [500, 40, 7], gear: [350, 25, 7] });
  ok(sheets.totalBonus?.join(",") === "400,30", "total bonus = saved totals over base");
  ok(sheets.artifactsBonus?.join(",") === "350,25", "gear bonus = the saved gear's");
  ok(portableChamp(synced).totalBonus?.join(",") === "900,90", "nothing saved: as synced");

  // Scored with NO relic and Kael 1513+'s A2 (15104), landing on a Kael 1511
  // who wears a relic and whose kit has 15102 in that slot. The settings say
  // relic null, as a file written before "none" was spelled 0 does.
  const kael = { ...champ(95, 1511), relic: { typeId: 3, level: 12, rank: null } } as UiChampion;
  const scored = defaultSettings();
  scored.damage.skillTypeId = 15104;
  const older = {
    members: [{ type_id: 1516, name: "Kael", champ: { level: 60, masteryIds: [], relic: null } }],
    optimizer: {
      members: [
        { member: 0, settings: scored, linkedAura: true, linkedEnemy: true, linkedPool: true },
      ],
      enemy: null,
      context: null,
      pool: null,
      reserveTop: 1,
    },
  };
  const landed = importedTeam(
    older,
    "x",
    defaultTeams(),
    [kael],
    new Map([[95, kael]]),
    undefined,
    (typeId) => (typeId === 1511 ? [15101, 15102, 15103] : []),
  ).plan?.members[0]?.settings;
  ok(landed?.relicId === 0, "no relic there is scored with none here, not with hers");
  ok(landed?.damage.skillTypeId === 15102, "a skill her variant lacks becomes its slot's");
  ok(
    picksSpelledOut(defaultSettings(), { ...kael, relic: null }).relicId === 0,
    "an export spells no relic as none",
  );

  // Gemstones travel as the relic does: a slot left at the worn one is spelled
  // out, and on import what matches her own copy goes back to "worn".
  const stones = [
    { shape: "Circle", typeId: 80 },
    { shape: "Square", typeId: null },
  ];
  const gemmed = { ...kael, relic: { typeId: 3, level: 12, rank: null, stones } } as UiChampion;
  const out = picksSpelledOut(defaultSettings(), gemmed).stonePicks;
  ok(out?.join(",") === "80,0", "an export spells each worn gemstone out, an empty slot as 0");
  const changed = { ...defaultSettings(), stonePicks: [null, 81] };
  ok(
    picksSpelledOut(changed, gemmed).stonePicks?.join(",") === "80,81",
    "a changed slot travels as picked, the rest as worn",
  );
  const fileOf = (picks: (number | null)[]) => ({
    ...older,
    optimizer: {
      ...older.optimizer,
      members: [
        {
          ...older.optimizer.members[0],
          settings: { ...defaultSettings(), relicId: 3, relicLevel: 12, stonePicks: picks },
        },
      ],
    },
  });
  const land = (picks: (number | null)[]) =>
    importedTeam(fileOf(picks), "x", defaultTeams(), [gemmed], new Map([[95, gemmed]])).plan
      ?.members[0]?.settings;
  ok(land([80, 0])?.stonePicks == null, "her own gemstones go back to following the game");
  ok(land([80, 81])?.stonePicks?.join(",") === "80,81", "gemstones she lacks stay picked");
}

// ------------------------------ whose battle? --------------------------------
//
// A team's Battle plan is previewed against ITS battles: the ones the app
// played as that team, and the ones the same champions fought in any order.
{
  // 1001 and 1006 are one champion at two ascensions (`sameChamp`).
  const team = {
    id: "t1",
    squad: [
      { heroId: 10, typeId: 1001 },
      { heroId: 11, typeId: 2001 },
      { heroId: 12, typeId: 1001 },
    ],
  };
  const fight = (
    allyTypeIds: number[],
    allyHeroIds: number[] = [],
    teamId: string | null = null,
  ) => ({
    teamId,
    allyTypeIds,
    allyHeroIds,
  });
  ok(fightIsTeams(fight([9, 9], [], "t1"), team), "played AS this team: its own, whoever fought");
  ok(!fightIsTeams(fight([9, 9, 9], [], "t2"), team), "another team's, other champions: not");
  ok(fightIsTeams(fight([2001, 1001, 1001], [11, 12, 10]), team), "the same copies, another order");
  ok(fightIsTeams(fight([1001, 1001, 2001]), team), "no copies recorded: matched by kind");
  ok(fightIsTeams(fight([1006, 2001, 1001], [0, 11, 10]), team), "ascended since: still her");
  ok(!fightIsTeams(fight([1001, 2001]), team), "one champion fewer is a different squad");
  ok(!fightIsTeams(fight([1001, 2001, 1001, 3001]), team), "and so is one more");
  ok(!fightIsTeams(fight([1001, 2001, 3001]), team), "a stranger in the third slot: not");
  // The exact copy claims its slot BEFORE a loose match can take it: ally 0
  // (no copy recorded, kind 1001) must not sit on hero 12's slot and leave
  // the ally who IS hero 12 with nowhere to go.
  ok(fightIsTeams(fight([1001, 1001, 2001], [0, 12, 11]), team), "exact answers pair off first");
  ok(!fightIsTeams(fight([], []), { id: "t1", squad: [] }), "nobody fought nobody's battle");
}

// ---- the saved team the game's picker is holding ----
//
// The champions are required; this stage beats another stage of the region;
// a team that fights somewhere else is not offered.
{
  // The Dragon's Lair's first three stages, and a stage of another region.
  const at = (stageId: number): FightPlace => {
    const place = placeOfStageId(stageId);
    if (place == null) throw new Error(`teamFight: the corpus places stage ${stageId}`);
    return place;
  };
  const dragon = (stage: number) => at(2069000 + stage);
  const spider = at(2099001);
  const slots = [
    { type_id: 1001, name: "a", hero_id: 10 },
    { type_id: 2001, name: "b", hero_id: 11 },
  ];
  const team = (id: string, place: FightPlace | null, at = slots) =>
    ({ ...newTeamBattle(), place, id, name: id, slots: at, bench: [], absent: [] }) as FieldedTeam;
  const squad = [
    { heroId: 11, typeId: 2001 },
    { heroId: 10, typeId: 1001 },
  ];
  const teams = [team("elsewhere", spider), team("region", dragon(1)), team("here", dragon(2))];
  ok(teamForSquad(teams, squad, dragon(2))?.id === "here", "this stage's team wins");
  ok(teamForSquad(teams, squad, dragon(3))?.id === "region", "else one of this region");
  ok(teamForSquad([teams[0]], squad, dragon(2)) == null, "a team of another place: none");
  ok(teamForSquad(teams, [squad[0]], dragon(2)) == null, "other champions: none");
  ok(teamForSquad(teams, squad, null) == null, "no picker, no match");
  // This stage first; the saved gear being worn only between teams of one
  // place; and the user's own order what both leave tied.
  const twins = [team("first", dragon(2)), team("worn", dragon(2)), team("region", dragon(1))];
  ok(teamForSquad(twins, squad, dragon(2))?.id === "first", "tied: the user's own order");
  const fit = (id: string) => ({ first: 1, worn: 9, region: 12 })[id] ?? 0;
  ok(
    teamForSquad(twins, squad, dragon(2), fit)?.id === "worn",
    "this stage beats more worn gear elsewhere; among its teams the worn gear wins",
  );
  ok(
    teamForSquad(twins, squad, dragon(3), fit)?.id === "region",
    "none saved for this stage: the worn gear decides",
  );
  ok(teamForSquad([teams[0]], squad, dragon(2), () => 9) == null, "but never another region");
  // The Chimera's Ultra Nightmare in rotations 1 and 4: one fight, so the
  // worn gear decides between them, not the rotation each was saved on.
  const chimera = [team("rot4", at(13049006)), team("rot1", at(13019006))];
  const worn = (id: string) => (id === "rot1" ? 9 : 1);
  ok(
    teamForSquad(chimera, squad, at(13049006), worn)?.id === "rot1",
    "a clan boss's rotations are one fight",
  );
  ok(teamForSquad([chimera[1]], squad, at(13049006))?.id === "rot1", "offered across rotations");
}

// One piece saved on two members (made-up ids): the clash is named, with both
// members, so a routine skips the team instead of swapping the piece forever.
{
  const teamOf = (entries: Record<number, Record<string, number>>) =>
    ({
      entries: Object.fromEntries(
        Object.entries(entries).map(([h, gear]) => [h, { savedAt: 0, gear }]),
      ),
    }) as unknown as Parameters<typeof sharedSavedPiece>[0];
  const clash = sharedSavedPiece(teamOf({ 1: { 1: 500, 2: 501 }, 2: { 1: 600 }, 3: { 2: 501 } }));
  ok(clash?.pieceId === 501, "the piece saved twice is named");
  ok(clash?.heroIds.join(",") === "1,3", "with both members it is saved on");
  ok(sharedSavedPiece(teamOf({ 1: { 1: 500 }, 2: { 1: 600 } })) === null, "distinct pieces: none");
  // Only who takes part: a bench clash listed first must not hide one between
  // two members who fight.
  const benched = teamOf({ 1: { 1: 500 }, 2: { 1: 500 }, 3: { 2: 700 }, 4: { 2: 700 } });
  ok(sharedSavedPiece(benched, (h) => h > 2)?.pieceId === 700, "the fielded clash is found");
  ok(sharedSavedPiece(benched, (h) => h !== 2 && h !== 4) === null, "a clash with the bench: none");
}

// THE SKILL TOGGLES FOLLOW THEIR CHAMPIONS: a reorder moves each slot's
// toggles with the champion; a champion who left takes hers along; a write
// that moved nobody is the same object. Made-up hero ids.
{
  const base = defaultTeams();
  const team = { ...newTeam("t", base), order: [11, 22, 33] };
  team.battle = {
    ...team.battle,
    search: { ...team.battle.search, skipSkills: { "0": [1], "2": [3] } },
  };
  const was = { ...base, teams: { t: team } };
  const swap = { ...was, teams: { t: { ...team, order: [33, 22, 11] } } };
  const moved = skipsFollowMembers(was, swap).teams.t!.battle.search.skipSkills;
  ok(JSON.stringify(moved) === JSON.stringify({ "2": [1], "0": [3] }), "a swap moves the toggles");
  const gone = { ...was, teams: { t: { ...team, order: [22, 33] } } };
  const left = skipsFollowMembers(was, gone).teams.t!.battle.search.skipSkills;
  ok(JSON.stringify(left) === JSON.stringify({ "1": [3] }), "a member who left takes hers along");
  ok(skipsFollowMembers(was, was) === was, "nothing moved: the same teams");
}

// THE PLAN FOLLOWS ITS CHAMPIONS: a copy is named by her place among the
// team's copies, counted again whenever the members move. Made-up hero ids:
// 11 and 12 are two copies of one champion, 22 another.
{
  const KAEL = 1510;
  const base = defaultTeams();
  const kinds = new Map([
    [11, champKey(KAEL)],
    [12, champKey(KAEL)],
    [13, champKey(KAEL)],
    [22, champKey(4750)],
  ]);
  const kindOf = (id: number) => kinds.get(id);
  const kael = (nth: number) => ({ type_id: KAEL, name: "Kael", nth });
  const team = { ...newTeam("t", base), order: [11, 22, 12] };
  team.battle = {
    ...team.battle,
    plan: [
      {
        kind: "if",
        id: "i",
        cond: {
          t: "group",
          id: "g",
          op: "and",
          terms: [
            {
              t: "cond",
              id: "k",
              subject: { s: "ally", pick: { p: "champ", ...kael(2) } },
              metric: { m: "acting", ...kael(1) },
              cmp: "eq",
              value: { v: "lit", n: 1 },
            },
          ],
        },
        then: [
          {
            kind: "cast",
            id: "c",
            champ: kael(1),
            skill: 1,
            target: { t: "allyChamp", order: [kael(2)] },
          },
        ],
        else: [],
      },
    ] as typeof team.battle.plan,
  };
  const was = { ...base, teams: { t: team } };
  const after = (order: number[], battle = team.battle) =>
    plansFollowMembers(was, { ...was, teams: { t: { ...team, order, battle } } }, kindOf);
  /** The copy the cast, its target, the subject and "acting" name; "-" = any. */
  const named = (teams: Pick<typeof was, "teams">) => {
    type Ref = { nth?: number };
    const [block] = teams.teams.t.battle.plan as unknown as [
      {
        cond: { terms: [{ subject: { pick: Ref }; metric: Ref }] };
        then: [{ champ: Ref; target: { order: [Ref] } }];
      },
    ];
    const [cast] = block.then;
    const [line] = block.cond.terms;
    return [cast.champ, cast.target.order[0], line.subject.pick, line.metric]
      .map((c) => c.nth ?? "-")
      .join("");
  };
  ok(named(was) === "1221", `the plan as written: ${named(was)}`);
  ok(
    named(after([12, 22, 11]) as typeof was) === "2112",
    "the copies swap: each row stays with hers",
  );
  ok(after([11, 12, 22]).teams.t!.battle === team.battle, "same order among the copies: untouched");
  ok(named(after([13, 22, 12]) as typeof was) === "1221", "a copy in her seat takes her rows over");
  ok(named(after([13, 12, 22]) as typeof was) === "1221", "and the other keeps her own");
  ok(named(after([11, 22]) as typeof was) === "----", "one copy left: any copy");
  const undone = { ...team.battle, plan: [] };
  ok(
    after([12, 22, 11], undone).teams.t!.battle === undone,
    "a write that brings its own plan stays as written",
  );
}
