/**
 * The key legs' planners (`src/keyLegs.ts`): where each Clan Boss key goes,
 * which crypts a Faction Wars leg plays today, the next Doom Tower floor, the
 * next Cursed City stage, and the one loader keeping a stored leg in its live
 * shape.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import gameSurface from "./gameSurface";
import {
  copyBossRow,
  copyForestWho,
  otherForestDifficulty,
  type ForestBoss,
  cityBossId,
  cityMap,
  nextCityStage,
  wholeHours,
  picksForTry,
  forestTriesOf,
  traitOrderOf,
  clanBossDayOf,
  clanBossSpentOn,
  decodeKeyStep,
  dtBossWay,
  farmFloor,
  freshCryptRow,
  keysToTop,
  liveBanOrder,
  liveAuraBeats,
  liveAuraClauses,
  liveLeaderOrder,
  nextTowerFloor,
  nextUtcHour,
  planClanBossKeys,
  planFactionWars,
  planIronTwins,
  twinsDayOf,
  twinsSuperRaid,
  twinsRegions,
  twinsLadder,
  twinsStages,
  twinsFight,
  twinsKeysOf,
  type TwinsRow,
  FW_HARD,
  FW_NORMAL,
  cbWayOf,
  type FactionRow,
  towerBossFloors,
  towerBosses,
  type BossFloor,
  type ClanBossDay,
  rowTeam,
  cityGearTeam,
  cityStage,
  forestGearOf,
  forestGearTeam,
  keyStepEquips,
  legGearTeams,
} from "./keyLegs";
import { appTeamNumber } from "./arenaPlan";
import type { Team } from "./optimizer/model";
import {
  ATK_AXIS,
  HP_AXIS,
  loadStageChampions,
  SPD_AXIS,
  type AuraClause,
} from "./optimizer/model";
import { decodeRoutines } from "./routine";
import { HOUR_MS as H } from "./timeUnits";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}

const day = (p: Partial<ClanBossDay>): ClanBossDay => ({
  nowMs: 0,
  keys: 2,
  nextKeyMs: 2 * H,
  keyEveryMs: 6 * H,
  resetMs: 24 * H,
  keyCap: 2,
  damage: {},
  topChest: { UltraNightmare: 70, Nightmare: 40, Brutal: 22, Hard: 12 },
  perKey: { UltraNightmare: 30, Nightmare: 41, Brutal: 25, Hard: 15 },
  ...p,
});
const step = { finish: ["UltraNightmare", "Nightmare"], spare: ["Brutal", "Hard"] };

// Keys: 2 now + 2h, 8h, 14h, 20h = 6. UNM needs 3, NM 1; the last two are
// held for the next day's "every day" (it needs 4, the cap carries 2).
{
  const p = planClanBossKeys(step, day({}));
  ok(p.uses.length === 6, "two held, four coming before the reset");
  ok(
    p.uses.slice(0, 3).every((u) => u.difficulty === "UltraNightmare"),
    "UNM first, 3 keys",
  );
  ok(p.uses[3]?.difficulty === "Nightmare" && p.uses[3].why === "finish", "then NM");
  ok(
    p.uses.slice(4).every((u) => u.why === "reserve" && u.difficulty === null),
    "the last two are held past the reset, none spare",
  );
  ok(p.uses[4]?.reserveFor === "UltraNightmare", "held for UNM, first on the list");
  ok(p.next === "UltraNightmare", "the next key goes to UNM");
}
// More keys than the cap can carry: the rest are spare.
// Keys: 2 now + every 3 h from 2 h = 10. Finish 4, held 2, spare 4.
{
  const p = planClanBossKeys(step, day({ keyEveryMs: 3 * H }));
  ok(p.uses.length === 10, "two held, eight coming");
  ok(p.uses[4]?.difficulty === "Brutal" && p.uses[4].why === "spare", "a spare key to Brutal");
  ok(p.uses[5]?.difficulty === "Hard", "Brutal's chest needs one key, the next goes to Hard");
  ok(p.uses[6]?.why === "kept" && p.uses[7]?.why === "kept", "nothing else to win: kept");
  ok(
    p.uses.slice(8).every((u) => u.why === "reserve"),
    "the day's last two held",
  );
}
// The morning before the reset: every "every day" chest won, two keys held
// at the cap, no key coming before the reset — both wait for the next day,
// Hard on the spare list gets none.
{
  const won = { UltraNightmare: 70, Nightmare: 40, Brutal: 22 };
  const p = planClanBossKeys(step, day({ damage: won, nextKeyMs: 6 * H, resetMs: 1 * H }));
  ok(p.next === null, "nothing plays now");
  ok(p.uses.length === 2 && p.uses.every((u) => u.why === "reserve"), "both held");
  ok(!p.uses.some((u) => u.difficulty === "Hard"), "no left-over key to Hard");
  // Seven hours left: a key comes before the reset, and the cap only
  // carries two — one is spare now, the coming one refills it.
  const q = planClanBossKeys(step, day({ damage: won, nextKeyMs: 6 * H, resetMs: 7 * H }));
  ok(q.next === "Hard" && q.uses[0]?.why === "spare", "one spare key to Hard now");
  ok(
    q.uses.slice(1).every((u) => u.why === "reserve"),
    "two held for the next day",
  );
}
// A won difficulty is passed over.
{
  const p = planClanBossKeys(step, day({ damage: { Nightmare: 41 } }));
  ok(p.won.includes("Nightmare"), "NM is won");
  ok(!p.uses.some((u) => u.difficulty === "Nightmare"), "no key to a chest already won");
}
// Q-6: UNM cannot be finished with the keys left → it gets none.
{
  const p = planClanBossKeys(step, day({ keys: 1, nextKeyMs: 20 * H }));
  ok(p.cannot.includes("UltraNightmare"), "two keys cannot finish UNM");
  ok(p.uses[0]?.difficulty === "Nightmare", "the keys move down to NM");
  ok(p.uses[1]?.why === "reserve", "and the other is held for the next day");
}
// Nothing left to win: the key is kept.
{
  const p = planClanBossKeys(
    { finish: [], spare: ["Nightmare"] },
    day({ keys: 1, nextKeyMs: null, damage: { Nightmare: 50 } }),
  );
  ok(p.uses.length === 1 && p.uses[0]?.why === "kept", "a key nobody needs is kept");
  ok(p.next === null, "and nothing plays");
}
// No key held: nothing plays now, the plan still shows the day.
ok(planClanBossKeys(step, day({ keys: 0 })).next === null, "no key now, no battle now");
// Never played: one key to learn what a key deals, and no left-over key
// until every "every day" difficulty is known.
ok(keysToTop(day({ perKey: {} }), "Brutal") === 1, "an unknown difficulty takes one key");
{
  const p = planClanBossKeys(step, day({ perKey: { Nightmare: 41 } }));
  ok(p.unsure.includes("UltraNightmare"), "UNM was not played today");
  ok(!p.uses.some((u) => u.why === "spare"), "so no left-over key yet");
}
// The cap: two held, both spent now → full again when the next key (2 h)
// and one more period have come.
{
  const p = planClanBossKeys(step, day({}));
  ok(p.playWithinMs === 8 * H, "nothing held after: the next key, then a period");
  const idle = planClanBossKeys({ finish: [], spare: [] }, day({ keys: 2 }));
  ok(idle.playWithinMs === 0, "two held and nothing to win: keys are lost now");
}
ok(nextUtcHour(Date.UTC(2026, 9, 8, 9), 10) === Date.UTC(2026, 9, 8, 10), "today's reset");
ok(nextUtcHour(Date.UTC(2026, 9, 8, 11), 10) === Date.UTC(2026, 9, 9, 10), "tomorrow's reset");

// Faction Wars: closed, the game's team, no keys, Hard locked, and the push.
{
  const rows = [
    {
      region: "A",
      on: true,
      difficulty: FW_NORMAL,
      stage: null,
      teamId: 1,
      how: "auto",
      prePlay: "off",
    },
    {
      region: "B",
      on: true,
      difficulty: FW_NORMAL,
      stage: 12,
      teamId: 2,
      how: "background",
      prePlay: "off",
    },
    {
      region: "C",
      on: true,
      difficulty: FW_NORMAL,
      stage: null,
      teamId: 3,
      how: "auto",
      prePlay: "off",
    },
    {
      region: "D",
      on: true,
      difficulty: FW_NORMAL,
      stage: null,
      teamId: null,
      how: "auto",
      prePlay: "off",
    },
    {
      region: "E",
      on: true,
      difficulty: FW_HARD,
      stage: null,
      teamId: 5,
      how: "auto",
      prePlay: "off",
    },
    {
      region: "F",
      on: false,
      difficulty: FW_NORMAL,
      stage: null,
      teamId: 6,
      how: "auto",
      prePlay: "off",
    },
  ] satisfies FactionRow[];
  const { play, skip } = planFactionWars(
    { rows, push: true },
    {
      open: new Set(["A", "B", "D", "E", "F"]),
      keys: { A: 12, B: 3, D: 12, E: 12, F: 12 },
      best: { A: { [FW_NORMAL]: 18 }, B: { [FW_NORMAL]: 21 }, D: { [FW_NORMAL]: 9 } },
      hardOpen: false,
    },
    () => 21,
  );
  ok(play.length === 3, "A, B and D play");
  ok(play[0]?.stage === 18 && play[0].push === 19, "A: the highest won, the next tried once");
  ok(play[1]?.stage === 12 && play[1].push === null, "B: a set stage is not pushed");
  ok(play[1]?.how === "background", "B: each crypt keeps its own way");
  const why = new Map(skip.map((s) => [s.region, s.why]));
  ok(why.get("C") === "closed", "C is closed today");
  ok(play[2]?.region === "D" && play[2].teamId === null, "D: no team, the game's team plays");
  ok(why.get("E") === "hardLocked", "Hard waits for every Normal crypt");
  ok(!why.has("F"), "an unticked crypt is not reported");
}

// Doom Tower: the first ticked difficulty with floors left.
{
  const at = nextTowerFloor(
    { difficulties: ["Hard", "Normal"] },
    { gold: 10, silver: 10, floor: { Hard: 120, Normal: 37 }, open: new Set(["Hard", "Normal"]) },
    120,
  );
  ok(at?.difficulty === "Normal" && at.floor === 38, "Hard is done, Normal climbs on");
}

// The loader: a key leg survives a round trip, a foreign value falls away.
{
  const cb = decodeKeyStep({
    k: "clanBoss",
    id: "x",
    finish: ["UltraNightmare", "nope"],
    spare: ["UltraNightmare", "Brutal"],
    ways: { "3": "plan", "-7": "bogus" },
    teamIds: [3, -7, "z"],
  });
  ok(cb?.k === "clanBoss", "a Clan Boss leg decodes");
  if (cb?.k === "clanBoss") {
    ok(cb.finish.join() === "UltraNightmare", "an unknown difficulty falls away");
    ok(cb.spare.join() === "Brutal", "a difficulty sits in one list only");
    ok(cb.ways["3"] === "plan" && !("-7" in cb.ways), "a foreign way falls away");
    ok(cbWayOf(cb, null, { id: -7, heroIds: [] }) === "quick", "a team not named: quick");
    ok(cb.teamId === 3, "a leg saved with a list of teams keeps the first");
    ok(!cb.inboxKeys && cb.inboxWithinHours === 48, "a leg saved before inbox keys: off, 48 h");
    ok(!cb.collectRewards, "a leg saved before collecting chests: off");
  }
  const one = decodeKeyStep({ k: "clanBoss", teamId: -7 });
  ok(one?.k === "clanBoss" && one.teamId === -7, "one team survives a round trip");
  const noTeam = decodeKeyStep({ k: "clanBoss" });
  ok(noTeam?.k === "clanBoss" && noTeam.teamId === null, "no team: none");
  const any = decodeKeyStep({ k: "clanBoss", inboxKeys: true, inboxWithinHours: null });
  ok(any?.k === "clanBoss" && any.inboxKeys && any.inboxWithinHours === null, "empty: any");
  const col = decodeKeyStep({ k: "clanBoss", collectRewards: true });
  ok(col?.k === "clanBoss" && col.collectRewards, "collecting chests survives a round trip");
  ok(wholeHours(1.5) === 2 && wholeHours(0) === 1, "hours window: whole, at least one");
  ok(wholeHours("") === null && wholeHours("x") === null, "hours window: no number = any");
  const frac = decodeKeyStep({ k: "clanBoss", inboxWithinHours: 2.4 });
  ok(frac?.k === "clanBoss" && frac.inboxWithinHours === 2, "a stored fraction decodes whole");
  const r = decodeRoutines({
    list: [{ id: "r", steps: [{ k: "doomTower", id: "d", silver: "x" }, { k: "nope" }] }],
  });
  const s = r.list[0]?.steps;
  ok(s?.length === 1 && s[0]?.k === "doomTower", "a routine keeps its key leg");
  ok(
    s?.[0]?.k === "doomTower" && Object.values(s[0].silver).every((v) => v === "use"),
    "and its defaults",
  );
  const was = decodeKeyStep({ k: "doomTower", silver: "secretFirst" });
  ok(
    was?.k === "doomTower" && Object.values(was.silver).every((v) => v === "use"),
    "an old 'secret rooms first' leg: use",
  );
  const never = decodeKeyStep({ k: "doomTower", silver: "never" });
  ok(
    never?.k === "doomTower" && Object.values(never.silver).every((v) => v === "never"),
    "never stays never",
  );
  const rt = decodeKeyStep({ k: "doomTower", retries: 3.4 });
  ok(rt?.k === "doomTower" && rt.retries === 3, "retries decode whole");
  const none = decodeKeyStep({ k: "doomTower" });
  ok(none?.k === "doomTower" && none.retries === 0, "no retries by default");
  // Bosses and secret rooms: a leg saved before
  // played them on Auto; they take bossHow only under a background climb.
  ok(none?.k === "doomTower" && none.bossHow === "auto", "an old leg's bosses stay on Auto");
  const bg = decodeKeyStep({ k: "doomTower", how: "background", bossHow: "best" });
  ok(
    bg?.k === "doomTower" && dtBossWay(bg) === "best",
    "a background climb's bosses play Best move",
  );
  const bp = decodeKeyStep({ k: "doomTower", how: "plan", bossHow: "best" });
  ok(bp?.k === "doomTower" && dtBossWay(bp) === "plan", "any other way plays its bosses too");
  const per = decodeKeyStep({ k: "doomTower", silver: { DoomTower1: "boss", DoomTower2: "x" } });
  ok(
    per?.k === "doomTower" && per.silver.DoomTower1 === "boss" && !("DoomTower2" in per.silver),
    "per rotation: boss kept, junk dropped",
  );
}

// Doom Tower silver keys: which boss floor is farmed.
{
  const dt = decodeKeyStep({ k: "doomTower", farm: { DoomTower1: 22370, DoomTower2: "x" } });
  ok(dt?.k === "doomTower" && dt.farm.DoomTower1 === 22370, "a farmed boss survives a round trip");
  ok(dt?.k === "doomTower" && !("DoomTower2" in dt.farm), "a foreign pick falls away");
  const old = decodeKeyStep({ k: "doomTower" });
  ok(old?.k === "doomTower" && Object.keys(old.farm).length === 0, "a leg saved before: highest");

  const floors: BossFloor[] = [
    { difficulty: "Hard", floor: 10, typeId: 1 },
    { difficulty: "Hard", floor: 20, typeId: 2 },
    { difficulty: "Hard", floor: 50, typeId: 1 },
    { difficulty: "Normal", floor: 10, typeId: 1 },
    { difficulty: "Normal", floor: 60, typeId: 2 },
  ];
  ok(towerBosses(floors).join() === "1,2", "each boss once, in the tower's order");
  const all = () => true;
  const won = { Hard: 29, Normal: 120 };
  ok(farmFloor(floors, won, "highest", all)?.floor === 20, "highest: Hard first, top won floor");
  const one = farmFloor(floors, won, 1, all);
  ok(one?.difficulty === "Hard" && one.floor === 10, "one boss: its highest Hard floor won");
  ok(farmFloor(floors, { Normal: 120 }, 2, all)?.floor === 60, "no Hard won: Normal");
  const teamAt20 = (f: BossFloor) => f.floor !== 20;
  ok(farmFloor(floors, won, "highest", teamAt20)?.floor === 10, "a floor with no team is passed");
  ok(farmFloor(floors, {}, "highest", all) === null, "nothing won: nothing to farm");
  ok(farmFloor(floors, { Hard: 19 }, 2, all)?.floor === 10, "picked boss not won: highest won");
}

// The boss on a real boss floor: the Frost Spider, not her spiderlings, who
// stand beside her at her own level on floor 120.
{
  const real = towerBossFloors("DoomTower1", await loadStageChampions());
  const at = (floor: number) => real.find((f) => f.difficulty === "Hard" && f.floor === floor);
  ok(at(40)?.typeId === 22380 && at(120)?.typeId === 22380, "the spider floor's boss");
  ok(real.filter((f) => f.difficulty === "Hard").length === 12, "twelve Hard boss floors");
  ok(towerBosses(real).length >= 4, "a rotation's bosses");
}

// A new crypt row follows what the account has.
{
  const fw = {
    open: new Set<string>(),
    keys: {},
    best: { A: { [FW_NORMAL]: 21, [FW_HARD]: 4 }, B: { [FW_NORMAL]: 9 } },
    hardOpen: true,
  };
  const team = { id: 5, name: "x", position: 0, heroIds: [1] };
  const a = freshCryptRow("A", fw, [team]);
  ok(a.difficulty === FW_HARD && a.stage === null, "Hard once a Hard stage is won, highest stage");
  ok(a.teamId === 5, "the faction's first team");
  const b = freshCryptRow("B", fw, []);
  ok(b.difficulty === FW_NORMAL && b.teamId === null, "Normal and no team otherwise");
  ok(freshCryptRow("A", null, []).difficulty === FW_NORMAL, "unread: Normal");
}

// The Grim Forest loader: a leg stored before the deck team
// had one `teamId`; it falls away, and every new field takes its default.
{
  const old = decodeKeyStep({ k: "grimForest", id: "g", teamId: "t1", retries: 2, keep: 40 });
  ok(old?.k === "grimForest", "an old Grim Forest leg still loads");
  if (old?.k === "grimForest") {
    ok(!("teamId" in old), "its team falls away");
    ok(old.retries === 2, "retries kept");
    // MIGRATION (Keep energy is gone): `keep` drops.
    ok(!("keep" in old), "kept energy falls away");
    ok(old.redrawAfter === null && old.redraws === 0, "defaults");
  }
  // MIGRATION (the way becomes a plan team): "plan" named
  // each difficulty's deck team; a leg names one team now, so none.
  const way = decodeKeyStep({ k: "grimForest", how: "plan", planTeamId: "t9" });
  ok(
    way?.k === "grimForest" &&
      way.plans.Hard === "t9" &&
      way.plans.Normal === "t9" &&
      !("how" in way) &&
      !("planTeamId" in way),
    "the one plan team becomes every difficulty's",
  );
  const per = decodeKeyStep({ k: "grimForest", plans: { Hard: "t1", Normal: null } });
  ok(
    per?.k === "grimForest" && per.plans.Hard === "t1" && per.plans.Normal === null,
    "per difficulty",
  );
  const none = decodeKeyStep({ k: "grimForest", planTeamId: null });
  ok(none?.k === "grimForest" && Object.keys(none.plans).length === 0, "no plan: auto everywhere");
  // MIGRATION (a pick order per try): an order stored as one
  // list of lines is the first try's; MIGRATION (a boss row
  // holds several bosses): a stored typeId becomes the row's one typeIds.
  const lined = decodeKeyStep({
    k: "grimForest",
    picks: {
      Hard: [
        { roleId: "dd", count: 9 },
        { roleId: "", count: 1 },
        { roleId: "x", count: 0 },
        { roleId: "dd", count: 1 },
      ],
      Normal: [[{ roleId: "dd", count: 2 }], null, [{ roleId: "reviver", count: 1 }]],
    },
    bosses: {
      Hard: [
        { typeId: 7, picks: [{ roleId: "reviver", count: 1 }] },
        { typeIds: [8, 9, 8], picks: null },
      ],
    },
  });
  if (lined?.k === "grimForest") {
    ok(
      JSON.stringify(lined.picks.Hard) ===
        '[{"lines":[{"roleId":"dd","count":5},{"roleId":"x","count":0}],"fill":"top"}]',
      "one old order is the first try's; a line needs a role, once, its count held to 0..5",
    );
    const normal = lined.picks.Normal!;
    ok(normal.length === 3 && normal[1] === null, "a retry without its own order");
    // MIGRATION (a try's order has a fill): a try stored as
    // its lines plays "top".
    ok(normal[0]!.fill === "top", "a try stored as its lines fills top first");
    ok(picksForTry(normal, 1).lines[0]!.roleId === "dd", "plays the try before it");
    ok(picksForTry(normal, 2).lines[0]!.roleId === "reviver", "a retry with its own plays that");
    ok(
      picksForTry(normal, 9).lines[0]!.roleId === "reviver",
      "a retry past the list plays the last",
    );
    ok(picksForTry([], 0).lines.length === 0, "no order = the deck team's order");
    const kept = forestTriesOf([{ lines: [{ roleId: "dd", count: 2 }], fill: "each" }, null]);
    ok(kept[0]!.fill === "each" && kept[1] === null, "the live shape reads back as it was");
    const odd = forestTriesOf([{ lines: [], fill: "bogus" }]);
    ok(odd[0]!.fill === "top", "an unknown fill reads back as the top role first");
    const [one, two] = lined.bosses.Hard!;
    ok(one!.typeIds.join() === "7" && one!.picks!.length === 1, "a stored typeId is the row's one");
    ok(two!.typeIds.join() === "8,9", "a row holds several bosses, each once");
  }
  // MIGRATION (Bring first is gone): categories fall away.
  const cats = decodeKeyStep({
    k: "grimForest",
    categories: [{ tagId: 3, count: 2 }],
    redrawForCategory: true,
    bosses: { Hard: [{ typeId: 7, categories: [{ tagId: 3, count: 1 }], planTeamId: 5 }, {}] },
  });
  if (cats?.k === "grimForest") {
    ok(!("categories" in cats) && !("redrawForCategory" in cats), "the leg's groups fall away");
    ok(cats.bosses.Hard!.length === 1 && cats.bosses.Hard![0]!.planTeamId === null, "a boss row");
    ok(!("categories" in cats.bosses.Hard![0]!), "and a boss row's");
  }
}

console.log("keyLegs: ok");

// A battle shows in the game's count by its tier's enum name; the leg waits
// for this to rise before it plans again (a read that lags the battle saw
// Hard unplayed and spent a second key there).
{
  const cb = {
    keys: 1,
    maxKeys: 2,
    keyHours: 6,
    refreshHourUtc: 10,
    startMs: 0,
    damage: {},
    spent: { UltraNightmare: 1, Hard: 2 },
    quickMax: null,
    topPercent: 6,
  };
  ok(clanBossSpentOn(cb, "Hard") === 2, "spent on Hard, by enum name");
  ok(clanBossSpentOn(cb, "UltraNightmare") === 1, "spent on UNM");
  ok(clanBossSpentOn(cb, "Nightmare") === 0, "never played = 0");
}

// The key count is fractional: the part after the point is the next key
// filling up, and it fills only below the cap.
{
  const cb = {
    keys: 0.25,
    maxKeys: 2,
    keyHours: 6,
    refreshHourUtc: 10,
    startMs: 0,
    damage: {},
    spent: {},
    quickMax: null,
    topPercent: 6,
  };
  const { day: d } = clanBossDayOf(cb, 0, []);
  ok(d.keys === 0, "a quarter of a key is no key yet");
  ok(d.nextKeyMs === 4.5 * H, "three quarters of a period to go");
  const full = clanBossDayOf({ ...cb, keys: 2 }, 0, []).day;
  ok(full.keys === 2 && full.nextKeyMs === 6 * H, "at the cap: a period after one is played");
}

// THE CURSED CITY PLAN, on the corpus's own Hard map: the keys, Amius, then
// the highest district first.
{
  const map = cityMap("Hard");
  const id = (region: string, stage: number) =>
    map.find((n) => n.region === region && n.stage === stage)!.id;
  const C = "CursedCityDistrict1";
  const S = "CursedCityDistrict4";
  const keys = [id(C, 18), id("CursedCityDistrict2", 10), id("CursedCityDistrict3", 12)];
  const boss = cityBossId("Hard")!;
  const plan = (passed: number[], skip: number[] = []) =>
    nextCityStage(
      "Hard",
      { passed: new Set(passed), keyStages: keys, keysRequired: 3 },
      new Set(skip),
    );
  ok(map.length === 100 && boss != null, "the Hard map: 100 stages and Amius");

  const fresh = plan([]);
  ok(
    fresh?.stageId === id(C, 1) && fresh.why === "key",
    "a new rotation starts at stage 1, for a key",
  );
  const second = plan([id(C, 1)]);
  ok(second?.stageId === id(C, 2), "stage 1 opens only stage 2");

  // Every stage of Cobblemarket won but its key stage: that one is open.
  const cobble = map.filter((n) => n.region === C && n.stage !== 18).map((n) => n.id);
  ok(plan(cobble)?.stageId === id(C, 18), "the open key stage is played");

  // A key stage given up: another key, never through the one given up.
  const pick = plan(cobble, [id(C, 18)]);
  ok(pick != null && pick.stageId !== id(C, 18) && pick.why === "key", "on to another key stage");

  const all = map.map((n) => n.id);
  ok(plan(all)?.stageId === boss && plan(all)?.why === "boss", "three keys won: Amius");
  ok(plan(all, [boss]) === null, "Amius given up, nothing left: null");
  ok(plan([...all, boss]) === null, "everything won: null");

  // Amius won, two stages left: Soulcross's comes first.
  const left = all.filter((x) => x !== id(S, 25) && x !== id(C, 2));
  const fill = plan([...left, boss]);
  ok(fill?.stageId === id(S, 25) && fill.why === "fill", "the highest district first");
  const next = plan([...left, boss], [id(S, 25)]);
  ok(next?.stageId === id(C, 2), "then the next stage left");

  // Every pick is open: not won, and linked to a won stage (or stage 1).
  const some = [id(C, 1), id(C, 2), id(C, 3)];
  const p = plan(some)!;
  const node = map.find((n) => n.id === p.stageId)!;
  ok(!some.includes(p.stageId) && node.links.some((l) => some.includes(l)), "a pick is open");
}

// The other ways round: easiest first, and Amius last.
{
  const map = cityMap("Hard");
  const id = (region: string, stage: number) =>
    map.find((n) => n.region === region && n.stage === stage)!.id;
  const C = "CursedCityDistrict1";
  const S = "CursedCityDistrict4";
  const keys = [id(C, 18), id("CursedCityDistrict2", 10), id("CursedCityDistrict3", 12)];
  const boss = cityBossId("Hard")!;
  const all = map.map((n) => n.id);
  const plan = (passed: number[], how: { order: "hardest" | "easiest"; amius: "first" | "last" }) =>
    nextCityStage(
      "Hard",
      { passed: new Set(passed), keyStages: keys, keysRequired: 3 },
      new Set(),
      how,
    );
  const left = all.filter((x) => x !== id(S, 25) && x !== id(C, 2));
  ok(
    plan([...left, boss], { order: "easiest", amius: "first" })?.stageId === id(C, 2),
    "easiest: Cobblemarket first",
  );
  // Amius last: with his keys held and stages left, the stages come first.
  ok(
    plan(left, { order: "hardest", amius: "last" })?.stageId === id(S, 25),
    "Amius last: the stages first",
  );
  ok(
    plan(all, { order: "hardest", amius: "last" })?.stageId === boss,
    "Amius last: once nothing else is left",
  );
  // Amius first, no keys yet: the way to a key, whatever the order.
  ok(
    plan([], { order: "easiest", amius: "first" })?.why === "key",
    "Amius first: keys before the rest",
  );
}

// The loader keeps a Cursed City leg in its live shape.
{
  const cc = decodeKeyStep({ k: "cursedCity", difficulties: ["Normal", 3], how: "x", retries: 99 });
  ok(cc?.k === "cursedCity", "a city leg loads");
  if (cc?.k === "cursedCity") {
    ok(cc.difficulties.join() === "Normal", "difficulties: strings only");
    // MIGRATION (the way becomes a plan team): `how` drops.
    ok(cc.planTeamId === null && !("how" in cc), "the way falls away: no plan team");
    ok(cc.retries === 20, "retries are capped");
    ok(cc.order === "hardest" && cc.amius === "first", "a leg saved before reads the defaults");
    ok(cc.gearTeamId === null && !keyStepEquips(cc), "no gear team: no gear change");
  }
}

// THE GEAR TEAM: one source per city step, per
// forest difficulty; a forest difficulty not named plays its deck team.
{
  // Only what the gear team reads: a deck team names its difficulty.
  const deck = { order: [1, 2], followsDeck: "Hard" } as unknown as Team;
  const own = { order: [3] } as unknown as Team;
  const teams = { order: ["deck", "own"], teams: { deck, own } };
  const cc = decodeKeyStep({ k: "cursedCity", gearTeamId: "own" });
  ok(cc?.k === "cursedCity" && cityGearTeam(cc, teams)?.team === own, "the city's gear team");
  ok(cc != null && keyStepEquips(cc), "a named gear team equips");
  const gf = decodeKeyStep({
    k: "grimForest",
    difficulties: ["Hard", "Normal"],
    gearTeams: { Normal: { k: "none" }, Junk: { k: "x" } },
  });
  ok(gf?.k === "grimForest", "a forest leg loads");
  if (gf?.k === "grimForest") {
    ok(forestGearTeam(gf, teams, "Hard")?.id === "deck", "not named: the deck team");
    ok(forestGearTeam(gf, teams, "Normal") === null, "none: no gear change");
    ok(forestGearOf(gf, "Junk").k === "deck", "junk reads as the deck team");
    ok(legGearTeams(gf, teams)?.length === 1, "each gear team once");
    ok(keyStepEquips(gf), "a difficulty with a gear team equips");
    const off = { ...gf, gearTeams: { Hard: { k: "none" }, Normal: { k: "none" } } } as const;
    ok(!keyStepEquips(off), "none anywhere: no gear change");
    const pick = { ...gf, gearTeams: { Hard: { k: "team", teamId: "own" } } } as const;
    ok(forestGearTeam(pick, teams, "Hard")?.team === own, "a picked team");
  }
}

// A CURSED CITY STAGE: a placed team comes first —
// its own plan where it has one, its own gear where the leg equips at all.
{
  const gearTeam = { order: [3], battle: { plan: [] } } as unknown as Team;
  const teams = { order: ["g"], teams: { g: gearTeam } };
  const planned = { order: [1], battle: { plan: [{ kind: "best", id: "b" }] } } as unknown as Team;
  const planless = { order: [2], battle: { plan: [] } } as unknown as Team;
  const leg = { best: true, gearTeamId: "g" };
  ok(cityStage(leg, teams, planned).how === "plan", "a placed team plays its own plan");
  ok(cityStage(leg, teams, planless).how === "best", "a planless one plays the leg's way");
  ok(cityStage(leg, teams, null).how === "best", "the game's team plays the leg's way");
  ok(cityStage(leg, teams, planless).gear === planless, "a placed team wears its own gear");
  ok(cityStage(leg, teams, null).gear === gearTeam, "the game's team wears the gear team's");
  const off = { best: false, gearTeamId: null };
  ok(cityStage(off, teams, planned).gear === undefined, "No gear change: nobody is equipped");
  ok(cityStage(off, teams, null).how === "plan", "by plan: the leg's plan team, else auto");
}

// MIGRATION (trait weights become an order): a Grim Forest leg
// stored with a weight per stat reads as the order those weights made —
// highest first, a tie in the default order, a stat weighed 0 left out.
{
  const old = decodeKeyStep({
    k: "grimForest",
    id: "g",
    traits: { Hard: { Speed: 9, CriticalDamage: 9, Health: 2, Defence: 0, Bogus: 5 } },
  });
  ok(old?.k === "grimForest", "the old leg still loads");
  if (old?.k === "grimForest") {
    ok(
      old.traits.Hard!.slice(0, 3).join() === "Speed,CriticalDamage,Health",
      "weights become an order; an unknown stat falls away",
    );
    ok(old.traits.Hard![8] === "CriticalChance", "a stat weighed 0 joins the end");
  }
  const kept = traitOrderOf(["Speed", "Speed", "Bogus", "Health"], "Normal");
  ok(kept.slice(0, 2).join() === "Speed,Health", "an order is kept, each stat once");
  ok(
    kept.slice(2).join() ===
      "IgnoreDefence,CriticalDamage,Attack,Accuracy,Resistance,Defence,CriticalChance",
    "a stat left out joins the end in the difficulty's default order",
  );
}

// ─── Live Arena ───────────────────────────────────────────────────────────
{
  const lost = (types: number[]) => ({ atMs: 0, enemyTeams: [types], won: false });
  const won = (types: number[]) => ({ atMs: 0, enemyTeams: [types], won: true });
  // 10 beat us 3 of 3, 20 beat us 1 of 4, 30 met twice only.
  const battles = [lost([10, 20]), lost([10]), lost([10, 30]), won([20]), won([20]), won([20, 30])];
  const order = liveBanOrder([99], battles);
  ok(order.join() === "99,10,20", "the leg's list first, then the most beating; few meetings wait");
  ok(liveBanOrder([10], battles).join() === "10,20", "a champion is ranked once");
  ok(liveBanOrder([], battles, [10]).join() === "20", "a champion left out is not ranked");
  ok(
    liveBanOrder([], [{ atMs: 0, enemyTeams: [[10]], won: null }]).length === 0,
    "an unread battle counts nothing",
  );
  // Weighed as the arena chances are: 10's losses were before the meta
  // changed, 20's after it.
  const at = (atMs: number, b: { enemyTeams: number[][]; won: boolean }) => ({ ...b, atMs });
  const meta = [
    ...[1, 2, 3].map(() => at(0, lost([10]))),
    ...[1, 2, 3].map(() => at(0, won([10]))),
    ...[1, 2, 3, 4].map(() => at(100, lost([20]))),
    at(100, won([20])),
  ];
  const h = { nowMs: 100, fadeDays: 0, fromDays: 0, metaMs: 50 };
  ok(liveBanOrder([7], meta).join() === "7,20,10", "every battle alike: 20 beat us most");
  ok(
    liveBanOrder([7], meta, [], { ...h, metaShare: 0.25 }).join() === "7,20",
    "before the meta at 25%: 10's six battles weigh 1.5, too few to rank",
  );
  ok(
    liveBanOrder([7], meta, [], { ...h, metaShare: 0 }).join() === "7,20",
    "at 0% they stop counting",
  );

  const typeOf = (h: number) => h * 10;
  const clause = (axis: number, amount: number, area: string | null = null): AuraClause => ({
    axis,
    amount,
    absolute: axis === SPD_AXIS,
    area,
    element: null,
    faction: null,
  });
  const auras: Record<number, AuraClause[]> = {
    20: [clause(SPD_AXIS, 19)],
    30: [clause(ATK_AXIS, 0.3)],
    40: [clause(SPD_AXIS, 30, "Dungeon")],
    50: [clause(SPD_AXIS, 24)],
  };
  const aura = (h: number) => auras[typeOf(h)] ?? [];
  ok(
    liveLeaderOrder([1, 2, 3, 4, 5], [1, 9], aura).join() === "1,5,2,3",
    "the named member first (one not in the pool falls away), the larger speed aura first, other auras, none that works there never",
  );
  ok(liveAuraClauses(auras[40]).length === 0, "a Dungeon aura does nothing in Live Arena");
  ok(liveAuraClauses(aura(2)).length === 1, "an all-battles aura works in Live Arena");
  ok(
    liveAuraClauses([clause(SPD_AXIS, 30, gameSurface.arena.auraArea)]).length === 1,
    "an Arena aura works in Live Arena",
  );
  ok(liveAuraBeats(auras[50], auras[20]), "a larger speed aura is stronger");
  ok(!liveAuraBeats(auras[20], auras[30]), "a speed aura after an attack aura is not marked");
  ok(!liveAuraBeats(auras[20], auras[50]), "a smaller speed aura is not stronger");
  ok(
    !liveAuraBeats([clause(HP_AXIS, 0.4)], auras[30]),
    "two different stats are not weighed against each other",
  );
  ok(liveAuraBeats([clause(ATK_AXIS, 0.33)], auras[30]), "the same stat, larger, is stronger");
  ok(
    liveLeaderOrder([3, 2], [], aura).join() === "3,2",
    "none named: the first champion leads when their aura works there",
  );
  ok(liveLeaderOrder([1, 2], [], aura).join() === "2", "a first without an aura does not");

  const step = decodeKeyStep({
    k: "liveArena",
    id: "l",
    bans: [{ type_id: 7, name: "Seven" }],
    gear: true,
    refill: "bogus",
    times: -3,
    refillGems: 40,
  });
  ok(step?.k === "liveArena", "a Live Arena leg loads");
  if (step?.k === "liveArena") {
    ok(!("bans" in step), "a leg's own ban list is dropped: the team holds it now");
    ok(step.gear, "the gear switch is kept");
    ok(
      step.refill === "held" && step.times === 0 && step.teamId === null,
      "defaults fill the rest",
    );
    ok(step.gemsPerDay === 40 && !("refillGems" in step), "one refill's gems become the day's");
    ok(step.refillWithinHours === null && !step.perDay, "an old leg uses any refill, per run");
    ok(step.winStreakSignUp, "a leg saved before the sign-up setting signs up for Win Streak");
    ok(step.minSessionMinutes === 20, "a leg saved before the minimum buys with 20 minutes left");
  }
  const off = decodeKeyStep({ k: "liveArena", id: "m", winStreakSignUp: false });
  ok(off?.k === "liveArena" && !off.winStreakSignUp, "the sign-up switch, off, stays off");
}

// "Use pre-play" on a leg: a leg saved before is off. The old
// shapes (search numbers, ways with pre-play) are the store's to move
// (`migrations.rs`, step 35); here only the live words are read.
{
  const old = decodeKeyStep({ k: "doomTower", how: "plan" });
  ok(old?.k === "doomTower" && old.prePlay === "off", "a leg saved before plays without pre-play");
  const on = decodeKeyStep({ k: "cursedCity", prePlay: "search" });
  ok(on?.k === "cursedCity" && on.prePlay === "search", "a stored word reads as itself");
  const odd = decodeKeyStep({ k: "cursedCity", prePlay: { turns: 6 } });
  ok(odd?.k === "cursedCity" && odd.prePlay === "off", "a foreign value reads off");
  const gf = decodeKeyStep({ k: "grimForest", best: ["Hard"], prePlay: { Hard: "search" } });
  ok(
    gf?.k === "grimForest" && gf.prePlay.Hard === "search" && !gf.prePlay.Normal,
    "a forest leg's pre-play is per difficulty",
  );
  const cb = decodeKeyStep({
    k: "clanBoss",
    ways: { 1: "plan", 2: "best", 3: "ahead" },
    prePlay: { 1: "search" },
  });
  ok(
    cb?.k === "clanBoss" &&
      cb.ways["1"] === "plan" &&
      cb.prePlay["1"] === "search" &&
      cb.ways["2"] === "best" &&
      !("3" in cb.ways),
    "a Clan Boss leg's ways and pre-plays per team; a foreign way falls away",
  );
}

// BEST in the city and the forest: a leg saved before plays
// none; a stored one keeps it, per difficulty and per boss row.
{
  const cc = decodeKeyStep({ k: "cursedCity" });
  ok(cc?.k === "cursedCity" && cc.best === false, "an old city leg plays no BEST");
  const on = decodeKeyStep({ k: "cursedCity", best: true });
  ok(on?.k === "cursedCity" && on.best, "a stored city BEST");
  const gf = decodeKeyStep({
    k: "grimForest",
    best: ["Hard"],
    bosses: { Hard: [{ typeIds: [7], best: true, prePlay: "search" }, { typeIds: [8] }] },
  });
  ok(
    gf?.k === "grimForest" &&
      gf.best.join() === "Hard" &&
      gf.bosses.Hard![0]!.best &&
      gf.bosses.Hard![0]!.prePlay === "search" &&
      !gf.bosses.Hard![1]!.best &&
      gf.bosses.Hard![1]!.prePlay === "off",
    "a forest leg's BEST per difficulty and per boss row",
  );
}

// Iron Twins: the keep open today plays, one stage above the
// highest won first; a closed or teamless keep is skipped; a stored leg loads.
{
  const [voidKeep, spirit] = twinsRegions();
  ok(voidKeep != null && spirit != null, "the four keeps come from the SSOT");
  const row = (region: string, over: Partial<TwinsRow> = {}): TwinsRow => ({
    region,
    on: true,
    stage: null,
    teamId: 7,
    how: "auto",
    prePlay: "off",
    refill: false,
    ...over,
  });
  const top = () => 15;
  // A Wednesday at noon UTC: only the keep open on day 3.
  const wed = Date.UTC(2026, 10, 11, 12);
  const day = twinsDayOf(
    {
      keys: 6,
      maxKeys: 6,
      openDays: { [voidKeep!]: [0], [spirit!]: [3, 6] },
      best: { [spirit!]: 9 },
    },
    wed,
  );
  ok(day.open.has(spirit!) && !day.open.has(voidKeep!), "today is a UTC day");
  const { play, skip } = planIronTwins(
    { rows: [row(voidKeep!), row(spirit!, { refill: true })], push: true },
    day,
    top,
  );
  ok(skip.length === 1 && skip[0]!.why === "closed", "a closed keep is skipped");
  ok(
    play.length === 1 && play[0]!.stage === 9 && play[0]!.push === 10 && play[0]!.refill,
    "the open keep farms its highest stage after one try above",
  );
  const fresh = planIronTwins({ rows: [row(spirit!)], push: false }, { ...day, best: {} }, top);
  ok(fresh.skip[0]?.why === "noStage", "nothing won and no push: nothing to farm");
  const first = planIronTwins({ rows: [row(spirit!)], push: true }, { ...day, best: {} }, top);
  ok(first.play[0]?.stage === 1 && first.play[0].push === null, "nothing won: stage 1 is farmed");
  // Super Raid takes two keys: a last odd key plays at x1, so the keys
  // reach 0 and the day's refill can be bought.
  ok(twinsSuperRaid(3) && twinsSuperRaid(2), "two keys or more: Super Raid");
  ok(!twinsSuperRaid(1), "one key left: x1");
  // A keep the corpus does not know has no ladder: never Faction Wars' one.
  ok(
    twinsLadder("NoSuchKeep") === null &&
      twinsStages("NoSuchKeep") === 0 &&
      twinsFight("NoSuchKeep") === null,
    "an unknown keep: no ladder, no stages, no fight",
  );
  ok(
    planIronTwins(
      { rows: [row("NoSuchKeep")], push: true },
      { ...day, open: new Set(["NoSuchKeep"]) },
      twinsStages,
    ).skip[0]?.why === "noStage",
    "an unknown keep is skipped, not played",
  );
  const fortress = gameSurface.keyLegs.ironTwins.keys;
  ok(twinsKeysOf({ [fortress]: 4 }) === 4 && twinsKeysOf({}) === 0, "keys from the resources");
  const gameTeam = planIronTwins({ rows: [row(spirit!, { teamId: null })], push: true }, day, top);
  ok(gameTeam.play[0]?.teamId === null, "no team: the game's team on the picker plays");

  const loaded = decodeKeyStep({
    k: "ironTwins",
    rows: [
      { region: spirit, stage: 12.4, teamId: 3, how: "best", prePlay: "search", refill: true },
      { x: 1 },
    ],
  });
  ok(
    loaded?.k === "ironTwins" &&
      loaded.rows.length === 1 &&
      loaded.rows[0]!.stage === 12 &&
      loaded.rows[0]!.how === "best" &&
      loaded.rows[0]!.prePlay === "search" &&
      loaded.rows[0]!.refill &&
      loaded.push,
    "an Iron Twins leg loads in its live shape",
  );
}

// A ROW'S TEAM: our row is itself even when an earlier team of ours fields
// the same champions; a game row is the first of ours that does.
{
  const stub = (name: string) =>
    ({ name, unnamed: false, order: [1, 2, 3], battle: { place: null } }) as unknown as Team;
  const teams = { order: ["a", "b"], teams: { a: stub("A"), b: stub("B") } };
  ok(rowTeam(teams, { id: appTeamNumber("b"), heroIds: [1, 2, 3] })?.id === "b", "our row, itself");
  ok(rowTeam(teams, { id: 5, heroIds: [3, 2, 1] })?.id === "a", "a game row, the first match");
  ok(
    rowTeam(teams, { id: appTeamNumber("gone"), heroIds: [1, 2, 3] })?.id === "a",
    "ours gone: a match",
  );
}

// A boss row's stored `minimums` become must lines once.
{
  type Row = { picks: { lines: { roleId: string; count: number; must?: boolean }[] }[] | null };
  const row = (b: unknown, picks: unknown = undefined) =>
    (
      decodeKeyStep({ k: "grimForest", picks, bosses: { Hard: [b] } }) as unknown as {
        bosses: { Hard: Row[] };
      }
    ).bosses.Hard[0]!;
  const line = (lines: unknown[]) => ({ lines, fill: "top" });
  ok(row({ typeIds: [1] }).picks === null, "a boss row saved before loads as it was");
  const one = row({
    typeIds: [1],
    minimums: { dd: 2, x: 0, y: "a", heal: 1 },
    picks: [line([{ roleId: "dd", count: 1 }]), null, line([{ roleId: "heal", count: 3 }])],
  });
  ok(
    JSON.stringify(one.picks![0]!.lines) ===
      '[{"roleId":"dd","count":2,"must":true},{"roleId":"heal","count":1,"must":true}]',
    "the matching line is a must at the larger count; a missing role gets a line at the end",
  );
  ok(one.picks![1] === null, "a try that plays the one before stays so");
  ok(
    JSON.stringify(one.picks![2]!.lines) ===
      '[{"roleId":"heal","count":3,"must":true},{"roleId":"dd","count":2,"must":true}]',
    "every try gets them",
  );
  ok(!("minimums" in one), "the field is dropped");
  const shared = row({ typeIds: [1], minimums: { dd: 2 } }, [line([{ roleId: "dd", count: 1 }])]);
  ok(shared.picks?.[0]?.lines[0]?.must === true, "a row on its difficulty's orders takes a copy");
  ok(
    row({ typeIds: [1], picks: [line([{ roleId: "dd", count: 1, must: true }])] }).picks![0]!
      .lines[0]!.must === true,
    "a must is kept",
  );
}
// A BOSS ROW COPIED to the other difficulty: the same
// bosses there, less those the other map has not; a row there holding any of
// them goes whole, the copy in its place; nothing to copy, nothing changes.
{
  const row = (typeIds: number[], planTeamId: string | null = null): ForestBoss => ({
    typeIds,
    planTeamId,
    best: false,
    prePlay: "off",
    picks: [{ lines: [{ roleId: "dd", count: 2 }], fill: "top" }],
    leaders: null,
  });
  ok(
    otherForestDifficulty("Hard") === "Normal" && otherForestDifficulty("Normal") === "Hard",
    "other",
  );
  const mine = row([1, 2, 9], "p");
  const bosses = { Hard: [mine], Normal: [row([7]), row([2, 3]), row([8]), row([1])] };
  const next = copyBossRow(bosses, mine, "Normal", (id) => id !== 9)!;
  ok(
    next.Normal!.map((b) => b.typeIds.join()).join("|") === "7|1,2|8",
    "clashing rows go whole, the copy takes the first one's place",
  );
  ok(next.Normal![1]!.planTeamId === "p" && next.Hard === bosses.Hard, "its plan comes along");
  next.Normal![1]!.picks![0]!.lines[0]!.count = 5;
  ok(mine.picks![0]!.lines[0]!.count === 2, "the copy shares nothing with the row");
  ok(copyBossRow(bosses, row([9]), "Normal", (id) => id !== 9) == null, "none there: nothing");
  ok(
    copyBossRow({ Hard: [mine] }, mine, "Normal", () => true)!.Normal!.length === 1,
    "a difficulty with no rows gets one",
  );
}

// A DIFFICULTY'S "WHO IS ON THE TEAM" copied: its
// pick order, leader aura and gear team replace the other's; one never set
// clears the other's.
{
  const step = {
    picks: { Hard: [{ lines: [{ roleId: "dd", count: 2 }], fill: "top" as const }], Normal: [] },
    leaders: { Normal: ["Speed"] },
    gearTeams: { Hard: { k: "none" as const } },
  };
  const next = copyForestWho(step, "Hard", "Normal");
  ok(next.picks.Normal![0]!.lines[0]!.count === 2, "the pick order comes along");
  next.picks.Normal![0]!.lines[0]!.count = 5;
  ok(step.picks.Hard[0]!.lines[0]!.count === 2, "and shares nothing");
  ok(!("Normal" in next.leaders), "one never set clears the other's");
  ok(next.gearTeams.Normal?.k === "none" && next.gearTeams.Hard?.k === "none", "the gear team too");
}
