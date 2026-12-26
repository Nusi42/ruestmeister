/**
 * What the arena log keeps of each champion at a fight's start (`fightBuilds`
 * in `src/arenaLog.ts`): both sides' stats by our own role names, our sets
 * off the pieces, the proc-set skills of either side — and that the loader
 * keeps it, and a past battle is filled once.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { BuildPiece, DefenceRow, FightDigest, HeroBaseStats, UnitSetup } from "./api";
import answersFixture from "../tests/fixtures/arena-log-draft-answers.json";
import blankUnitsFixture from "../tests/fixtures/arena-log-blank-units.json";
import listedTeamsFixture from "../tests/fixtures/arena-log-listed-teams.json";
import whyFixture from "../tests/fixtures/arena-log-why.json";
import {
  battlesToday,
  decodeArenaLog,
  emptyArenaLog,
  buildsInOrder,
  buildsWithPicked,
  fightBuilds,
  pickedBuild,
  restedLog,
  withRested,
  soloBuilds,
  type UnitBuild,
  fightsToFill,
  fillClans,
  fillResults,
  withIdle,
  findInBattle,
  handFightKind,
  mergeHandFights,
  markOldSiegeTests,
  TEST_FLAG_SINCE_MS,
  countTestFights,
  isListBattle,
  liveBattle,
  mergeAttacks,
  mergeDefences,
  metChampions,
  metTeams,
  NOT_SAVED,
  recordBattle,
  slotsByRound,
  withBuilds,
  type ArenaBattle,
  type ArenaFight,
  type ArenaLog,
} from "./arenaLog";
import {
  auraEstimate,
  buildKey,
  buildMatchups,
  buildsByChamp,
  byTime,
  setCombos,
  wornShares,
  WORN_IDS,
  metSpread,
  theirStrongest,
  type Bout,
  inSeason,
  triesOf,
} from "./arenaStats";
import { ENGINE_STAT_FIELDS, heroSheetAt, stageAuraShifts } from "./optimizer/model";
import gameSurface from "./gameSurface";
import type { UiChampion, UiPiece } from "./optimizer/model";
import { DAY_MS, HOUR_MS } from "./timeUnits";
import { baseTypeId } from "./heroKind";
import type { LearnFrom } from "./logistic";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`arenaLog: ${what}`);
}

const ROLES = gameSurface.battle.statRoles;
const setup = (speed: number, granted: number[], pieces: BuildPiece[] = []): UnitSetup => ({
  stats: { [ROLES.speed]: speed, [ROLES.accuracy]: 250 },
  baseStats: {},
  pureBaseStats: {},
  relic: 0,
  blessing: 7,
  level: 60,
  grade: 6,
  blessingGrade: 0,
  empower: 1,
  granted,
  pieces,
  masteries: pieces.length ? [500162] : [],
});
// Lifesteal's skill (100000) is a proc set's; 500313 is a mastery.
const digest = {
  key: "k1",
  allyTypeIds: [10426],
  allyHeroIds: [7001],
  enemyTypeIds: [9756],
  allyGear: [{ "1": 11, "2": 12, "3": 13 }],
  allySetup: [setup(343, [500313])],
  enemySetup: [setup(331, [100000, 500313])],
} as unknown as FightDigest;
// Two Speed pieces (set 4) and one already sold.
const pieces = new Map<number, UiPiece>([
  [11, { id: 11, set: 4 } as UiPiece],
  [12, { id: 12, set: 4 } as UiPiece],
]);

const [ours, theirs] = fightBuilds(digest, pieces);
ok(ours?.ally && ours.heroId === 7001, "ours first, with the copy that fought");
ok(ours?.stats.speed === 343 && ours.stats.accuracy === 250, "stats by our own role names");
ok(ours?.sets["4"] === 2, "our sets off the pieces; a sold one is not counted");
ok(ours?.setSkills.length === 0, "a mastery is not a set");
ok(theirs && !theirs.ally && theirs.heroId === 0, "then theirs");
ok(theirs?.setSkills.join() === "100000", "their proc set shows through its skill");
ok(Object.keys(theirs?.sets ?? {}).length === 0, "an enemy's pieces are never claimed");

// Logged without builds (before they were kept), filled once from the archive.
const battle: ArenaBattle = {
  ...decodeArenaLog({
    battles: [{ kind: "classic", enemyId: 5, fights: [{ key: "k1", units: [] }] }],
  }).battles[0]!,
};
const old = recordBattle(emptyArenaLog(), battle);
ok(fightsToFill(old).join() === "k1", "a fight without builds is asked for");
const filled = withBuilds(old, new Map([["k1", [ours!, theirs!]]]));
ok(fightsToFill(filled).length === 0, "and filled, it is not asked for again");

// A battle that handed its pieces over: sets come off THEM, both sides —
// the enemy's included, and ours whatever the account holds now.
const piece = (slot: number, set: number): BuildPiece => ({
  slot,
  set,
  rank: 6,
  rarity: 5,
  ascend: 0,
});
const handed = {
  ...digest,
  allySetup: [setup(343, [], [piece(1, 1), piece(2, 1)])],
  enemySetup: [
    {
      ...setup(331, [100038], [piece(1, 50), piece(3, 48), piece(9, 61)]),
      // Off the setup's slot: an enemy's red stars and relic level.
      blessingGrade: 6,
      relic: 59,
      relicRank: 5,
      relicLevel: 15,
    },
  ],
} as unknown as FightDigest;
const [ours2, theirs2] = fightBuilds(handed, new Map());
ok(ours2?.sets["1"] === 2 && !ours2.sets["4"], "ours off the battle's pieces, not the account's");
ok(theirs2?.sets["50"] === 1 && theirs2.sets["61"] === 1, "an enemy's sets off their pieces");
ok(
  theirs2?.pieces.length === 3 && theirs2.masteries.join() === "500162",
  "pieces and masteries kept",
);
ok(
  theirs2?.blessingGrade === 6 && theirs2.relic === 59 && theirs2.relicLevel === 15,
  "an enemy's red stars and relic level kept",
);

// TWO OF ONE CHAMPION, either side: each slot keeps
// her own build, and the one join hands each face the build of HER slot —
// grade-free, as the board names enemies.
{
  const twins = {
    key: "k2",
    allyTypeIds: [10426, 10426],
    allyHeroIds: [7001, 7002],
    enemyTypeIds: [9756, 9756],
    allyGear: [{}, {}],
    allySetup: [setup(201, []), setup(202, [])],
    enemySetup: [setup(301, []), setup(302, [])],
  } as unknown as FightDigest;
  const builds = fightBuilds(twins, new Map());
  ok(builds.length === 4, "four slots, four builds");
  const ourFaces = buildsInOrder([{ typeId: 10426 }, { typeId: 10426 }], builds, true);
  ok(
    ourFaces.map((b) => `${b?.heroId}:${b?.stats.speed}`).join() === "7001:201,7002:202",
    "each twin of ours her own build",
  );
  const theirFaces = buildsInOrder([{ typeId: 9750 }, { typeId: 9750 }], builds, false);
  ok(theirFaces.map((b) => b?.stats.speed).join() === "301,302", "each twin of theirs hers");
}

// The opponents' builds of a battle join the log's readers a day after it;
// what is saved keeps them all.
{
  const T = Date.UTC(2026, 5, 1);
  const at = (atMs: number): ArenaBattle =>
    ({
      ...decodeArenaLog({ battles: [{ kind: "classic", enemyId: 9, atMs, fights: [] }] })
        .battles[0]!,
      id: `b${atMs}`,
      fights: [
        {
          key: `f${atMs}`,
          turns: 1,
          quick: false,
          units: [],
          builds: [theirs2!, { ...theirs2!, ally: true }],
        },
      ],
    }) as ArenaBattle;
  const stored = { ...emptyArenaLog(), battles: [at(T - 2 * DAY_MS), at(T - DAY_MS / 2)] };
  const sides = (l: ArenaLog) =>
    l.battles.map((b) => b.fights[0]!.builds.map((u) => (u.ally ? "o" : "t")).join("")).join();
  const shown = restedLog(stored, T);
  ok(sides(shown) === "to,o", "the battle of the last day shows our builds alone");
  ok(restedLog(stored, T + DAY_MS) === stored, "a day later all of them, the log as it is");
  const now = Date.now();
  const fresh = { ...emptyArenaLog(), battles: [at(now - 2 * DAY_MS), at(now)] };
  const changed = { ...restedLog(fresh), leftOut: [5] };
  const saved = withRested(changed, fresh);
  ok(sides(saved) === "to,to" && saved.leftOut[0] === 5, "a save keeps every build and the change");
  const cut = withRested({ ...changed, battles: changed.battles.slice(1) }, fresh);
  ok(sides(cut) === "to", "a battle deleted stays deleted");
}

// THE SETS MET (Sets tab; Life is a 2-piece set, Lifesteal a 4-piece one):
// whole sets only, grouped, weighted, the most worn
// first; a build that kept no sets is not counted at all.
{
  const worn = (sets: Record<string, number>, wt = 1) => ({ ...theirs2!, sets, wt });
  const combos = setCombos(
    [
      worn({ "1": 2, "9": 4 }),
      worn({ "9": 4, "1": 3 }),
      worn({ "1": 1 }, 2),
      worn({ "9": 4 }),
      { ...theirs2!, sets: {} },
    ],
    4,
  );
  ok(combos[0]!.key === "9x4,1x2" && combos[0]!.builds.length === 2, "a stray piece is no set");
  ok(Math.abs(combos[0]!.share - 2 / 5) < 1e-9, "the share of every build that kept its sets");
  ok(combos.length === 2 && combos[1]!.key === "9x4", "no complete set: counted, not listed");
  ok(setCombos([], 4).length === 0, "nothing met, nothing listed");
}

// WHAT WAS WORN, WEIGHTED (Scenario tab): each blessing's share of every
// build met, one that wore none counting toward the whole.
{
  const with_ = (blessing: number, wt: number) => ({
    ...theirs2!,
    stats: { speed: 1 },
    blessing,
    wt,
  });
  const shares = wornShares([with_(7, 3), with_(8, 1), with_(0, 1)], WORN_IDS.blessing, 4);
  ok(shares.map((s) => s.id).join() === "7,8", "the most worn first, none not listed");
  ok(Math.abs(shares[0]!.share - 3 / 5) < 1e-9, "the weighted share of all five");
}

// A CHAMPION AS MET UNDER THE ARENA'S LEARN SETTINGS: a battle past Learn
// from is left out, and an old one counts less in the typical value.
{
  const b = (atMs: number, speed: number): ArenaBattle =>
    ({
      ...decodeArenaLog({ battles: [{ kind: "tagTeam", enemyId: 9, atMs, fights: [] }] })
        .battles[0]!,
      fights: [
        { key: "", turns: 1, quick: false, units: [], builds: [{ ...theirs2!, stats: { speed } }] },
      ],
    }) as ArenaBattle;
  const now = 100 * DAY_MS;
  const old = now - 10 * DAY_MS;
  const battles = [b(now, 300), b(old, 200), b(old, 210), b(now - 50 * DAY_MS, 100)];
  const typeId = baseTypeId(theirs2!.typeId);
  const spd = (learn?: LearnFrom) =>
    metSpread(buildsByChamp(battles, false, undefined, learn).get(typeId) ?? [])!.stats.find(
      (x) => x.role === "speed",
    )!;
  const plain = spd();
  ok(plain.typical === 205 && plain.lo === 100, "without settings: every battle alike");
  const cut = spd({ nowMs: now, fadeDays: 0, fromDays: 30 });
  ok(cut.typical === 210 && cut.lo === 200, "past Learn from: left out");
  // Fading every 5 days: today's weighs 1, each 10-day-old one ¼.
  const faded = spd({ nowMs: now, fadeDays: 5, fromDays: 30 });
  ok(faded.typical === 300 && faded.lo === 200, "an old battle counts less, still in the range");
  // The days it reads: the first battle behind it to the last, inside the window.
  const span = (learn?: LearnFrom) =>
    metSpread(buildsByChamp(battles, false, undefined, learn).get(typeId) ?? [])!.span;
  ok(span()?.fromMs === now - 50 * DAY_MS && span()?.toMs === now, "the span: first to last");
  ok(
    span({ nowMs: now, fadeDays: 0, fromDays: 30 })?.fromMs === old,
    "a battle past Learn from is not in the span",
  );
  const heavy = metSpread([
    { ...theirs2!, stats: { speed: 100 }, wt: 3 },
    { ...theirs2!, stats: { speed: 200 }, wt: 1 },
  ])!;
  ok(heavy.stats[0]!.typical === 100, "the weighted median sits with the weight");
}

// A CHAMPION AS HERSELF: her leader's aura is the
// team's, so a single champion's numbers leave it out — the recorded share
// where the battle kept it, else an estimate with board slot 0 as leader.
{
  const u = (ally: boolean, speed: number, aura: UnitBuild["aura"]) => ({
    ...theirs2!,
    ally,
    stats: { speed, accuracy: 200 },
    aura,
  });
  const solo = soloBuilds([u(true, 300, { speed: 30 }), u(false, 250, null)]);
  ok(solo[0]!.stats.speed === 270 && solo[0]!.stats.accuracy === 200, "a recorded share comes out");
  ok(solo[1]!.stats.speed === 250, "no record and no estimate: as it was");
  let asked: [number, number] | null = null;
  const est = soloBuilds([u(false, 250, null), u(false, 240, null)], (leader, x) => {
    asked = [leader.stats.speed!, x.stats.speed!];
    return { speed: 10 };
  });
  ok(est[1]!.stats.speed === 230 && asked?.[0] === 250, "an estimate, slot 0 as leader");
}

// THE ESTIMATE: the leader's aura scoped to the arena and to her, a percent
// of her own sheet at her level and rank; an aura for another area is none.
{
  const sheet = (aura: HeroBaseStats["aura"]): HeroBaseStats => ({
    hp: 1000,
    atk: 100,
    def: 100,
    spd: 100,
    res: 30,
    acc: 0,
    critRate: 0.15,
    critDmg: 0.5,
    boss: false,
    topAscension: 0,
    aura,
  });
  const spdAura = (area: string) => [
    { stat: "Speed", absolute: false, amount: 0.33, area, element: null, faction: null },
  ];
  const leader = { ...theirs2!, typeId: 1 };
  const her = { ...theirs2!, typeId: 2, level: 60, grade: 6 };
  const base = heroSheetAt(sheet(undefined), 60, 6)!;
  const inArena = auraEstimate(
    (t) => (t === 1 ? sheet(spdAura(gameSurface.arena.auraArea)) : sheet(undefined)),
    () => ({ affinity: null, faction: null }),
  )(leader, her);
  ok(Math.abs((inArena.speed ?? 0) - 0.33 * base[3]!) < 1e-9, "33% of her own SPD");
  const elsewhere = auraEstimate(
    (t) => (t === 1 ? sheet(spdAura("Dungeon")) : sheet(undefined)),
    () => ({ affinity: null, faction: null }),
  )(leader, her);
  ok(Object.keys(elsewhere).length === 0, "a dungeon aura gives nothing in the arena");
}

// AN ARENA AURA in every arena: Tag Team and Live Arena
// answer to it; Siege does not.
{
  const lead: HeroBaseStats = {
    hp: 1,
    atk: 1,
    def: 1,
    spd: 1,
    res: 1,
    acc: 1,
    critRate: 0,
    critDmg: 0,
    boss: false,
    topAscension: 0,
    aura: [
      { stat: "Speed", absolute: false, amount: 0.3, area: "Arena", element: null, faction: null },
    ],
  };
  const at = (area: string) =>
    stageAuraShifts(lead, { area, affinity: null, faction: null }).pct.size > 0;
  ok(at("Arena") && at("Arena3X3") && at("LiveArena"), "Classic, Tag Team and Live Arena");
  ok(!at("Siege"), "not Siege");
}

// The loader keeps every field of a build.
const back = decodeArenaLog(JSON.parse(JSON.stringify(filled))).battles[0]!.fights[0]!.builds;
ok(JSON.stringify(back) === JSON.stringify([ours, theirs]), "a build survives a save and a load");
const back2 = decodeArenaLog(
  JSON.parse(JSON.stringify(withBuilds(old, new Map([["k1", [ours2!, theirs2!]]])))),
).battles[0]!.fights[0]!.builds;
ok(JSON.stringify(back2) === JSON.stringify([ours2, theirs2]), "pieces survive a save and a load");

// MATCHUPS BY BUILD: one champion met in two builds is two rows, each with
// its own record and its own builds; a battle that kept no build of them
// counts in neither. A build is its EFFECT sets.
const bout = (won: boolean, foe: typeof theirs2 | null, teamId = 101): Bout => ({
  teamId,
  teamName: "T",
  met: [9756],
  won,
  atMs: 1,
  power: null,
  foes: foe ? [foe] : [],
});
// Lifesteal (9) at four pieces grants a skill: an effect set.
const other = { ...theirs2!, sets: { "9": 4 }, stats: { speed: 302 } };
const rows = buildMatchups(
  [bout(true, theirs2!), bout(false, theirs2!), bout(false, other), bout(true, null)],
  9756,
);
ok(rows.length === 2, `two builds, two rows (got ${rows.length})`);
ok(rows[0]!.all.n === 2 && rows[0]!.all.w === 1, "the build met most leads, with its record");
ok(
  rows[1]!.units[0]?.stats.speed === 302 && rows[1]!.cells.get(101)?.n === 1,
  "its builds and team cell",
);
// Stat sets and stray pieces fold into the numbers: Speed (4) at two pieces
// is the same row as no set at all. Mercurial (66) is an effect set from
// four pieces on — a skill in its tier — and not below.
{
  const key = (sets: Record<string, number>) => buildKey({ ...theirs2!, sets })!.key;
  ok(key({ "4": 2 }) === key({}), "a stat set does not split a row");
  ok(key({ "66": 4 }) !== key({ "66": 3 }), "Mercurial's skill tier does");
  ok(key({ "46": 4 }) !== key({}), "Lethal's Ignore DEF does (the stats read 0 for it)");
}
const seenOnly = { ...theirs2!, pieces: [], sets: {}, setSkills: [100038] };
const seen = buildMatchups([bout(true, seenOnly)], 9756);
ok(seen[0]?.seen === true && seen[0].key.startsWith("~"), "a skill-only build is its own row");

// TWO OF HER ON ONE TEAM: each copy's build counts
// in its own row; one battle counts once in each row it met.
{
  const twins: Bout = { ...bout(true, theirs2!), foes: [theirs2!, other] };
  const rows2 = buildMatchups([twins], 9756);
  ok(rows2.length === 2 && rows2.every((r) => r.all.n === 1), "each twin's build its own row");
  const same: Bout = { ...bout(true, theirs2!), foes: [theirs2!, theirs2!] };
  const one = buildMatchups([same], 9756)[0]!;
  ok(one.all.n === 1 && one.units.length === 2, "the same build twice is one battle, two builds");
}

// A CHAMPION AS MET: each stat's median and range over every build, and what
// was worn how often — a stray piece of a set does not count it.
{
  const at = (speed: number, accuracy: number, extra: Partial<typeof theirs2> = {}) => ({
    ...theirs2!,
    stats: { speed, accuracy },
    ...extra,
  });
  const s = metSpread([
    at(300, 200, { blessing: 4201, blessingGrade: 6 }),
    at(320, 260, { blessing: 4201, blessingGrade: 4 }),
    at(340, 250, { sets: { "1": 1 } }),
  ])!;
  const spd = s.stats.find((x) => x.role === "speed")!;
  ok(s.n === 3 && spd.typical === 320 && spd.lo === 300 && spd.hi === 340, "SPD median and range");
  ok(s.stats.find((x) => x.role === "accuracy")?.typical === 250, "ACC is in it too");
  const b = s.blessings[0]!;
  ok(b.id === 4201 && b.n === 2 && b.stars?.join() === "4,6", "a blessing, how often, its stars");
  ok(!s.sets.some((w) => w.id === 1), "one piece of a two-piece set is no set");
  ok(metSpread([]) === null, "nothing met, nothing to say");
  ok(s.span === null, "builds without a battle date: no span");
}

// THE DEFENCE LOG: the game's rows merge in once, by arena + attacker +
// moment; graded ids come out grade-free like the board's; a second read
// of the same rows changes nothing.
const row = (userId: number, atMs: number, won: boolean) => ({
  userId,
  name: `E${userId}`,
  atMs,
  mine: false,
  won,
  points: won ? 10 : -10,
  attackers: [[7986, 3906]],
  rounds: [],
});
const d1 = mergeDefences(
  emptyArenaLog(),
  "classic",
  [row(1, 200, true), row(2, 100, false)],
  [[10426, 7506]],
);
ok(d1.defences.length === 2 && d1.defences[0]!.atMs === 100, "both rows, oldest first");
ok(d1.defences[1]!.attackers[0]!.join() === "7980,3900", "attackers grade-free");
ok(d1.defences[0]!.defence[0]!.join() === "10420,7500", "our defence grade-free");
ok(mergeDefences(d1, "classic", [row(1, 200, true)], []) === d1, "a row already kept: no change");
ok(mergeDefences(d1, "tagTeam", [row(1, 200, true)], []).defences.length === 3, "per arena");
const d2 = decodeArenaLog(JSON.parse(JSON.stringify(d1)));
ok(
  JSON.stringify(d2.defences) === JSON.stringify(d1.defences),
  "defences survive a save and a load",
);
ok(decodeArenaLog({ battles: [] }).defences.length === 0, "an older log reads with none");

// OUR ATTACKS IN THE GAME'S LOG: a row a leg already
// recorded stays one battle; a battle played by hand comes in with the
// fight recorded for it, its team named when it is a saved team; a Tag Team
// row brings its rounds and a fight per round, in order. Made-up ids.
{
  const MIN = 60_000;
  const T0 = 1_800_000_000_000;
  const attack = (
    userId: number,
    atMs: number,
    attackers: number[][],
    rounds: (boolean | null)[] = [],
  ): DefenceRow => ({
    userId,
    name: `E${userId}`,
    atMs,
    mine: true,
    won: true,
    points: 8,
    attackers,
    rounds,
  });
  const fight = (key: string, startedMs: number, enemyTypeIds: number[], allyHeroIds: number[]) =>
    ({
      key,
      startedMs,
      turns: 20,
      hasBoss: false,
      allyTypeIds: allyHeroIds.map((h) => h * 10),
      allyHeroIds,
      enemyTypeIds,
    }) as unknown as FightDigest;
  const fightOf = (d: FightDigest) => ({
    key: d.key,
    turns: d.turns,
    quick: false,
    units: [],
    builds: [],
  });
  const saved = [{ id: 31, name: "Saved A", position: 0, heroIds: [4, 3, 2, 1] }];
  // A leg recorded its battle against enemy 900 at T0; the game's row for it
  // is stamped 3 minutes earlier.
  const routine = decodeArenaLog({
    battles: [{ kind: "classic", enemyId: 900, atMs: T0, how: "auto", fights: [{ key: "leg" }] }],
  });
  const legRow = attack(900, T0 - 3 * MIN, [[7986, 3906]]);
  ok(
    mergeAttacks(
      routine,
      "classic",
      [legRow],
      [fight("leg", T0 - 5 * MIN, [7986, 3906], [1, 2, 3, 4])],
      saved,
      fightOf,
    ) === routine,
    "a leg's own battle is not doubled",
  );
  ok(
    mergeAttacks(routine, "classic", [{ ...legRow, mine: false }], [], saved, fightOf) === routine,
    "an attack on our defence is no battle of ours",
  );

  // By hand: Classic against enemy 901, our saved team; and against enemy 902
  // with a team that is not saved. The fight began before the row.
  const handRows = [
    attack(901, T0 + 20 * MIN, [[7986, 3906]]),
    attack(902, T0 + 40 * MIN, [[5000, 5010]]),
  ];
  const fights = [
    fight("h1", T0 + 17 * MIN, [3906, 7986], [1, 2, 3, 4]),
    fight("h2", T0 + 37 * MIN, [5006, 5016], [1, 2, 3, 9]),
    // A boss fight in the window is no arena battle.
    { ...fight("boss", T0 + 36 * MIN, [5000, 5010], []), hasBoss: true } as FightDigest,
  ];
  const m = mergeAttacks(routine, "classic", [legRow, ...handRows], fights, saved, fightOf);
  ok(m.battles.length === 3, "two battles by hand join the leg's one");
  const h1 = m.battles.find((b) => b.enemyId === 901)!;
  ok(
    h1.how === "hand" && h1.chance === null && h1.enemyPower === 0,
    "played by hand: no chance, no power",
  );
  ok(h1.fights.map((f) => f.key).join() === "h1", "its fight joined by time and their team");
  ok(h1.teams[0]?.id === 31 && h1.teams[0]?.name === "Saved A", "the saved team with those copies");
  ok(h1.enemyTeams[0]!.join() === "7980,3900", "their team grade-free");
  const h2 = m.battles.find((b) => b.enemyId === 902)!;
  ok(h2.teams[0]?.id === NOT_SAVED && h2.teams[0]?.name === "", "a team that is not saved");
  ok(h2.fights.map((f) => f.key).join() === "h2", "a boss fight is never joined");
  ok(
    m.battles.map((b) => b.atMs).join() === [T0, T0 + 20 * MIN, T0 + 40 * MIN].join(),
    "kept in time order",
  );
  ok(
    mergeAttacks(m, "classic", [legRow, ...handRows], fights, saved, fightOf) === m,
    "a second read changes nothing",
  );
  const back = decodeArenaLog(JSON.parse(JSON.stringify(m)));
  ok(back.battles[1]!.how === "hand", "the loader keeps a battle played by hand");

  // A retry by hand after a loss counts as the next try.
  const lost = mergeAttacks(
    emptyArenaLog(),
    "classic",
    [{ ...attack(903, T0, [[1, 2]]), won: false }],
    [],
    saved,
    fightOf,
  );
  const again = mergeAttacks(
    lost,
    "classic",
    [attack(903, T0 + 4 * MIN, [[1, 2]])],
    [],
    saved,
    fightOf,
  );
  ok(lost.battles[0]!.fights.length === 0, "no fight recorded: the battle still counts");
  ok(again.battles.length === 2, "a retry after a loss is a battle of its own");

  // Tag Team: three teams of theirs, a fight per round in order; the series
  // was decided in two, so the third team has none.
  const tag = attack(
    904,
    T0,
    [
      [11, 12, 13],
      [21, 22, 23],
      [31, 32, 33],
    ],
    [true, true, null],
  );
  const series = [
    fight("r2", T0 - 6 * MIN, [21, 22, 23], [5, 6, 7]),
    fight("r1", T0 - 12 * MIN, [11, 12, 13], [1, 2, 3]),
  ];
  const tt = mergeAttacks(emptyArenaLog(), "tagTeam", [tag], series, saved, fightOf).battles[0]!;
  ok(tt.fights.map((f) => f.key).join() === "r1,r2", "a fight per round, in order");
  ok(tt.rounds.join() === "true,true,", "the rounds as the log keeps them");
  ok(tt.teams.length === 2 && tt.teams.every((x) => x.id === NOT_SAVED), "a team per fight");

  // A read that merged a leg's battle as by hand before the leg recorded it:
  // the leg's battle takes its place.
  const early = mergeAttacks(
    emptyArenaLog(),
    "classic",
    [attack(905, T0, [[1, 2]])],
    [],
    saved,
    fightOf,
  );
  const leg = { ...early.battles[0]!, id: "leg", how: "auto" as const, atMs: T0 + MIN };
  const recorded = recordBattle(early, leg);
  ok(
    recorded.battles.length === 1 && recorded.battles[0]!.id === "leg",
    "the leg's battle replaces it",
  );
}

// Seven days read day by day, one calendar day each, today last.
{
  const now = new Date(2026, 9, 9, 15, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 9, day, hour).getTime();
  const bout = (atMs: number, won: boolean): Bout => ({
    teamId: 1,
    teamName: "",
    met: [],
    won,
    atMs,
    power: null,
    foes: [],
  });
  const r = byTime(
    [bout(at(9, 1), true), bout(at(8, 23), false), bout(at(3, 12), true), bout(at(2, 12), true)],
    [1],
    now,
    "days7",
  );
  const pct = r.series[0]!.pct;
  ok(r.startMs.length === 7 && r.startMs[6] === at(9, 0), "seven days, today last");
  ok(pct[6] === 100 && pct[5] === 0, "just after midnight is today, just before is yesterday");
  ok(pct[0] === 100, "six days back is the first day");
  ok(pct.filter((x) => x != null).length === 3, "eight days back is outside");
  const month = byTime([], [1], now, "days30").startMs;
  ok(month.length === 30 && month[29] === at(9, 0), "thirty days read by day too");
  // A window over a clock change (late March: Europe's and North America's
  // spring change both fall in it) still starts every day at local midnight.
  const spring = byTime([], [1], new Date(2026, 3, 5, 15, 0).getTime(), "days30").startMs;
  ok(
    spring.every((ms, i) => ms === new Date(2026, 3, 5 - (29 - i)).getTime()),
    "every day starts at its own midnight across a clock change",
  );
}

// The game day's battles of one arena, won or lost: the day starts 00:00 UTC.
{
  const at = Date.UTC(2026, 9, 17, 9);
  const of = (kind: "classic" | "tagTeam", atMs: number, won: boolean | null) =>
    decodeArenaLog({ battles: [{ kind, atMs, won, enemyId: atMs }] }).battles[0]!;
  const log = [
    of("classic", at - 2 * HOUR_MS, true),
    of("classic", at - HOUR_MS, false),
    of("classic", Date.UTC(2026, 9, 16, 23, 30), true),
    of("tagTeam", at, true),
  ].reduce(recordBattle, emptyArenaLog());
  ok(battlesToday(log, "classic", at) === 2, "today's two, a loss too; yesterday's left out");
  ok(battlesToday(log, "tagTeam", at) === 1, "per arena");
}

// A Live Arena battle reaches the log with its draft, and the loader keeps
// it; Live Arena never feeds the avoid list (ids made up).
{
  const side = {
    userId: null,
    name: null,
    level: null,
    points: 7500,
    seasonPoints: 110,
    clan: null,
    firstPlaces: null,
    firstPlacesSeason: null,
    accountPower: null,
    wins: null,
    losses: null,
    seasonWins: null,
    seasonLosses: null,
  };
  const d = {
    ours: [11, 12, 13, 14, 15],
    theirs: [900, 901, 902, 903, 904],
    banned: 900,
    leader: 11,
    theirBan: 15,
    theirLeader: 902,
    picksByGame: 1,
    fired: [0],
    weFirst: false,
    steps: [
      { kind: "pick", ours: false, heroId: 0, typeId: 900, atMs: 4_000, by: null },
      { kind: "pick", ours: true, heroId: 12, typeId: 512, atMs: 9_000, by: { k: "call", i: 0 } },
      { kind: "pick", ours: true, heroId: 11, typeId: 511, atMs: 9_500, by: { k: "order", i: 0 } },
      { kind: "pick", ours: true, heroId: 13, typeId: 513, atMs: 40_000, by: { k: "game" } },
      { kind: "ban", ours: false, heroId: 15, typeId: 515, atMs: 60_000, by: null },
      { kind: "lead", ours: true, heroId: 11, typeId: 511, atMs: 70_000, by: { k: "order", i: 0 } },
    ],
    us: side,
    them: {
      ...side,
      userId: 4242,
      name: "Rival",
      level: 90,
      points: 9100,
      clan: { name: "Clan", tag: "CL", level: 21, power: "838.17M", rank: "441" },
      firstPlaces: 2,
      accountPower: 5_200_000,
      wins: 300,
      losses: 120,
    },
    league: 24,
  } satisfies Parameters<typeof liveBattle>[0];
  const plan = {
    pool: [11, 12, 13, 14, 15],
    bans: [900],
    leaders: [11],
    roles: [],
    rolesEach: false,
    calls: [
      {
        or: false,
        lines: [{ k: "weFirst" as const, not: true }],
        then: "pick" as const,
        ids: [12],
      },
    ],
  };
  const b = liveBattle(
    d,
    { won: false, points: -3 },
    {
      teamId: "team-a",
      teamName: "LA",
      plan,
      byPlan: false,
      typeOf: (h) => 500 + h,
      draftMs: 80_000,
      battleMs: 200_000,
      fights: [],
      picked: [],
      nowMs: 1_000,
    },
  );
  ok(b.kind === "live" && b.enemyId === 4242 && b.enemyName === "Rival", "who: their user id");
  ok(b.teams[0]!.champs.join() === "512,511,513,514,515", "ours in pick order, the rest after");
  ok(b.won === false && b.points === -3, "out of time: a plain loss");
  ok(!isListBattle(b), "Live Arena is no list battle");
  const log = recordBattle(emptyArenaLog(), b);
  ok(log.avoided.length === 0, "a loss there avoids nobody");
  const back = decodeArenaLog(JSON.parse(JSON.stringify(log))).battles[0]!;
  ok(JSON.stringify(back) === JSON.stringify(b), "the loader keeps a Live Arena battle whole");
  const old = decodeArenaLog({ battles: [{ kind: "classic", enemyId: 1, atMs: 1 }] }).battles[0]!;
  ok(old.draft === null, "a list battle has no draft");
  // A battle kept as a draw reads as the loss it was kept as.
  const drawn = decodeArenaLog({
    battles: [{ kind: "live", enemyId: 1, atMs: 1, won: false, draw: true }],
  }).battles[0]!;
  ok(drawn.won === false && !("draw" in drawn), "a kept draw reads as a plain loss");
}

// A draft kept before answers were draft calls reads as calls.
{
  const draft = decodeArenaLog(answersFixture).battles[0]!.draft!;
  const [c, empty] = draft.calls;
  ok(c!.then === "pick" && c!.ids.join() === "12", "an answer picked: a pick call of its member");
  const l = c!.lines[0]!;
  ok(l.k === "theyPicked" && l.champs[0]!.type_id === 900, "a line's champion is a list of one");
  ok(
    c!.lines[1]!.k === "wePicked" && "champs" in c!.lines[1]! && !c!.lines[1]!.champs.length,
    "a line never named is an empty list",
  );
  ok(empty!.ids.length === 0, "an answer without a pick names nobody");
  ok(draft.steps[0]!.by?.k === "call", "a step an answer made is a call's");
}

// A quick match's blank result rows (type 0) are no champions.
{
  const units = decodeArenaLog(blankUnitsFixture).battles[0]!.fights[0]!.units;
  ok(units.length === 1 && units[0]!.typeId === 512, "blank result rows fall away");
}

// ── our champions as picked: what a battle without a recorded fight shows ───
{
  const spd = ENGINE_STAT_FIELDS.indexOf(ROLES.speed);
  const base = ENGINE_STAT_FIELDS.map(() => 0);
  const bonus = base.map((_, axis) => (axis === spd ? 40 : 0));
  base[spd] = 100;
  const champ = {
    id: 7001,
    typeId: 10426,
    level: 60,
    grade: 6,
    empower: 1,
    blessingId: 7,
    blessingGrade: 3,
    equipped: { "1": 11, "2": 12 },
    base,
    totalBonus: bonus,
    masteryIds: [500162],
    relic: { typeId: 9, level: 5, rank: `${gameSurface.battle.setup.build.relicRankPrefix}4` },
  } as unknown as UiChampion;
  const worn = new Map<number, UiPiece>(
    [11, 12].map((id, i) => [
      id,
      { id, slot: i + 1, set: 4, rank: 6, rarity: 5, ascendLevel: 0 } as UiPiece,
    ]),
  );
  const p = pickedBuild(champ, worn);
  ok(p.ally && p.heroId === 7001 && p.stats.speed === 140, "her totals, by role");
  ok(p.pieces.length === 2 && p.sets["4"] === 2, "her worn pieces and their set");
  ok(
    p.blessing === 7 && p.blessingGrade === 3 && p.relicRank === 4 && p.relicLevel === 5,
    "blessing and relic",
  );
  ok(p.aura != null && !Object.keys(p.aura).length, "no leader's aura in an account's totals");
  const battle = { picked: [p] };
  ok(buildsWithPicked(battle, [theirs!])[0] === p, "a fight without ours: ours as picked");
  ok(buildsWithPicked(battle, [ours!, theirs!])[0] === ours, "a fight with ours keeps its own");
  // Twins, the fight naming the second copy only: the blank slot takes the
  // OTHER picked copy, never the one already named; its stats stay the fight's.
  const twin = { ...p, heroId: 7002 };
  const blank = { ...ours!, heroId: 0 };
  const filled = buildsWithPicked({ picked: [p, twin] }, [blank, { ...ours!, heroId: 7002 }]);
  ok(
    filled[0]!.heroId === 7001 && filled[0]!.stats === blank.stats,
    "a blank slot: the spare copy",
  );
  ok(filled[1]!.heroId === 7002, "a named slot keeps its copy");
  ok(buildsWithPicked({ picked: [] }, [blank])[0]!.heroId === 0, "nothing picked: still unknown");
  const kept = decodeArenaLog({ battles: [{ kind: "tagTeam", enemyId: 9, atMs: 1, picked: [p] }] });
  ok(JSON.stringify(kept.battles[0]!.picked) === JSON.stringify([p]), "the loader keeps the picks");
}

// ── their strongest: their side only, a rate over the usual one ─────────────
{
  const bout = (met: number[], won: boolean) => ({ met, won }) as unknown as Bout;
  // 1 and 2 together beat us 4 of 4; 3 lost every time; we won half overall.
  const all = [
    ...Array.from({ length: 4 }, () => bout([1000, 2000, 3000], false)),
    ...Array.from({ length: 4 }, () => bout([3000, 4000], true)),
  ];
  const one = theirStrongest(all, 1, 2, 9);
  ok(
    one[0]?.members.join() === "1000" || one[0]?.members.join() === "2000",
    "a winner of theirs leads",
  );
  ok(
    one.find((x) => x.members.join() === "4000")!.points < 0,
    "one that always lost sits below the usual",
  );
  const pair = theirStrongest(all, 2, 2, 9)[0]!;
  ok(pair.members.join() === "1000,2000" && pair.n === 4, "a pair is counted where both stood");
  ok(
    Math.abs(pair.points - ((4 + 0.5 * 2) / 6 - 0.5) * 100) < 1e-9,
    "pulled toward the usual rate",
  );
  ok(theirStrongest(all, 3, 5, 9).length === 0, "met too rarely: left out");
}

// The champions met in PvP: every arena and our defence, newest first, once.
{
  const log = decodeArenaLog({
    battles: [
      { kind: "classic", atMs: 100, enemyId: 1, enemyTeams: [[300, 400]] },
      { kind: "live", atMs: 300, enemyId: 2, enemyTeams: [[500, 300]] },
    ],
    defences: [{ kind: "classic", atMs: 200, enemyId: 3, attackers: [[600]], defence: [[1]] }],
  });
  ok(metChampions(log).join() === "500,300,600,400", "met champions: newest first, once each");
}

{
  // A blank result row (type 0) is no champion: dropped where the log is read.
  const l = decodeArenaLog({
    battles: [
      {
        kind: "tagTeam",
        enemyId: 9,
        atMs: 1,
        fights: [
          {
            key: "",
            quick: true,
            turns: 0,
            builds: [],
            units: [{ typeId: 0 }, { typeId: 7500, ally: true }],
          },
        ],
      },
    ],
  });
  ok(l.battles[0]!.fights[0]!.units.map((u) => u.typeId).join() === "7500", "type 0 names nobody");
}

// A battle's kept reasons (`why`) read back; a part missing what its kind
// carries is left out, and a battle that kept none reads as null.
{
  const l = decodeArenaLog(whyFixture);
  const why = l.battles.find((b) => b.id === "w1")!.why;
  ok(
    why?.length === 1 && why[0]!.parts.length === 3,
    "kept reasons read back, a broken part left out",
  );
  ok(l.battles.find((b) => b.id === "w2")!.why === null, "a battle without reasons reads as null");
}

// metTeams: the teams a battle MET win over a list drawn before it.
{
  const u = (typeId: number, ally: boolean) => ({ typeId, ally }) as ArenaFight["units"][number];
  const fight = (units: ArenaFight["units"]): ArenaFight => ({
    key: "",
    turns: 0,
    quick: true,
    units,
    builds: [],
  });
  const listed = [
    [10, 20, 30, 40],
    [50, 60, 70, 80],
    [90, 100, 110, 120],
  ];
  const met = metTeams(listed, [
    fight([u(1, true), u(2, true), u(16, false)]),
    fight([u(1, true), u(56, false), u(66, false)]),
  ]);
  ok(
    JSON.stringify(met) === JSON.stringify([[10], [50, 60], listed[2]]),
    "a round met fewer than listed records whom it met, by grade-free type id; a round not read keeps the list",
  );
  const noOurs = metTeams(listed, [fight([u(16, false)])]);
  ok(noOurs[0] === listed[0], "a round read without our side keeps the list");
}

// A battle kept with the list's teams reads as the teams it met.
{
  const b = decodeArenaLog(listedTeamsFixture).battles[0]!;
  ok(
    JSON.stringify(b.enemyTeams) === JSON.stringify([[100], [500, 600], [900, 1000, 1100, 1200]]),
    "the met teams replace the listed ones; a round with no ally read keeps the list",
  );
}

// findInBattle: only the side asked for, the found round first; a Classic or
// Live Arena battle is one round.
{
  const tag: ArenaBattle = {
    ...battle,
    kind: "tagTeam",
    enemyName: "Ironclad",
    enemyTeams: [[10, 20], [30], [40, 10]],
    teams: [
      { id: 1, name: "Speed", champs: [50] },
      { id: 2, name: "Control", champs: [40] },
      { id: 3, name: "Tanky", champs: [60] },
    ],
  };
  const find = (b: ArenaBattle, side: "both" | "ours" | "theirs", text: string, id = 0) =>
    findInBattle(
      b,
      side,
      (v) => v === text,
      (c) => c === id,
    )?.join() ?? null;
  ok(find(tag, "theirs", "-", 40) === "2,0,1", "their champion: their round first");
  ok(find(tag, "ours", "-", 40) === "1,0,2", "our champion: our round first");
  ok(find(tag, "both", "-", 40) === "1,2,0", "both sides: every round with a hit first");
  ok(find(tag, "theirs", "-", 50) === null, "our champion is not theirs");
  ok(find(tag, "theirs", "Ironclad") === "0,1,2", "the enemy's name keeps the order");
  ok(find(tag, "ours", "Ironclad") === null, "the enemy's name is not ours");
  ok(find(tag, "ours", "Tanky") === "2,0,1", "our team's name: that team first");
  for (const kind of ["classic", "live"] as const) {
    const one = { ...tag, kind, enemyTeams: [[10, 20]], teams: [tag.teams[0]!] };
    ok(find(one, "theirs", "-", 20) === "0", `${kind}: their champion found`);
    ok(find(one, "theirs", "-", 50) === null, `${kind}: ours not searched`);
  }
  ok(slotsByRound(tag.enemyTeams, [2, 0, 1]).join() === "3,4,0,1,2", "slots follow the rounds");
}

// THE BATTLES PLAYED BY HAND THAT NO GAME LOG LISTS:
// Live Arena and Siege fights from the archive, each once.
{
  const LIVE_STAGE = 9019001;
  const SIEGE_STAGE = 11019001;
  const CLASSIC_STAGE = 3019001;
  ok(handFightKind(LIVE_STAGE) === "live", "a Live Arena stage is a live battle");
  ok(handFightKind(SIEGE_STAGE) === "siege", "a Siege stage is a siege battle");
  ok(handFightKind(CLASSIC_STAGE) === null, "Classic's hand battles come from the game's log");
  const at = 1_800_000_000_000;
  const ME = "acc-a";
  const fought = (key: string, stageId: number, startedMs: number, victory: boolean | null) =>
    ({
      key,
      stageId,
      startedMs,
      turns: 30,
      victory,
      allyTypeIds: [4420, 3560, 6200, 8730],
      enemyTypeIds: [7501, 9001],
      account: ME,
    }) as unknown as FightDigest;
  const fightOf = (d: FightDigest): ArenaFight => ({
    key: d.key,
    turns: d.turns,
    quick: false,
    units: [],
    builds: [],
  });
  const digests = [
    fought("la", LIVE_STAGE, at, true),
    fought("sg", SIEGE_STAGE, at + 60_000, false),
    fought("ca", CLASSIC_STAGE, at + 120_000, true),
    fought("unread", LIVE_STAGE, at + 180_000, null),
  ];
  const never = () => false;
  const m = mergeHandFights(emptyArenaLog(), ME, digests, fightOf, never);
  ok(m.battles.length === 2, "Live Arena and Siege join; Classic and an unread result do not");
  const [la, sg] = m.battles;
  ok(la?.kind === "live" && la.how === "hand" && la.won === true, "the Live Arena fight, won");
  ok(
    sg?.kind === "siege" && sg.won === false && !isListBattle(sg),
    "the Siege fight, lost, no list",
  );
  ok(
    la?.teams[0]?.champs.join() === "4420,3560,6200,8730" && la.enemyId === 0,
    "our side as it fought; no opponent named",
  );
  ok(mergeHandFights(m, ME, digests, fightOf, never) === m, "a second read adds nothing");

  // The archive is shared by every account on the machine: another
  // account's fight, and one archived before fights named their account,
  // join none.
  const { account: _, ...unnamed } = digests[0]!;
  ok(
    mergeHandFights(
      emptyArenaLog(),
      ME,
      [{ ...digests[0]!, account: "acc-b" }, unnamed],
      fightOf,
      never,
    ).battles.length === 0,
    "another account's fight and an unnamed one do not join",
  );

  // A leg's Live Arena battle that kept no fight: its fight is the leg's.
  const leg = recordBattle(emptyArenaLog(), {
    ...la!,
    id: "leg",
    how: "auto",
    atMs: at + 10 * 60_000,
    fights: [],
  });
  ok(
    mergeHandFights(leg, ME, [digests[0]!], fightOf, never) === leg,
    "a fight inside a leg's battle is not doubled",
  );
  // The leg records its battle after a read merged its fight: the leg's
  // battle takes its place.
  const after = recordBattle(m, { ...la!, id: "leg2", how: "auto", atMs: at + 9 * 60_000 });
  ok(
    after.battles
      .filter((b) => b.kind === "live")
      .map((b) => b.id)
      .join() === "leg2",
    "the leg's own battle replaces the merged one",
  );

  // A Siege test fight: marked, named, and left out until the log counts them.
  const test = {
    ...fought("t", SIEGE_STAGE, at + 240_000, true),
    friendly: true,
    enemyUserId: 4242,
    enemyName: "E4242",
  } as FightDigest;
  const byFlag = (d: FightDigest) => d.friendly === true;
  const t = mergeHandFights(emptyArenaLog(), ME, [test, digests[1]!], fightOf, byFlag);
  const tb = t.battles.find((b) => b.id === "hand-t");
  ok(tb?.test === true && tb.enemyId === 4242 && tb.enemyName === "E4242", "a test fight, named");
  ok(t.leftOutBattles.join() === "hand-t", "a test fight is left out; a real one counts");
  const on = countTestFights(t, true);
  ok(on.countTestFights && on.leftOutBattles.length === 0, "counting them counts them all");
  ok(countTestFights(on, false).leftOutBattles.join() === "hand-t", "and leaving them out again");
  const counted = mergeHandFights(
    { ...emptyArenaLog(), countTestFights: true },
    ME,
    [test],
    fightOf,
    byFlag,
  );
  ok(counted.leftOutBattles.length === 0, "a log that counts them keeps a new one in");

  // Siege battles learned before fights said "test": the calendar marks them.
  const back = (d: FightDigest) => ({ ...d, startedMs: d.startedMs - at + Date.UTC(2026, 0, 5) });
  const old = mergeHandFights(
    emptyArenaLog(),
    ME,
    [back(test), back(digests[1]!)],
    fightOf,
    () => false,
  );
  const outside = (ms: number) => ms === back(test).startedMs;
  const marked = markOldSiegeTests(old, outside);
  ok(
    marked.battles.find((b) => b.id === "hand-t")?.test === true &&
      marked.leftOutBattles.join() === "hand-t",
    "an old Siege battle outside a Siege is a test, left out",
  );
  ok(markOldSiegeTests(marked, outside) === marked, "a marked one is not looked at again");
  ok(
    markOldSiegeTests({ ...old, countTestFights: true }, outside).leftOutBattles.length === 0,
    "a log that counts tests keeps it in",
  );
  const late = { ...old, battles: old.battles.map((b) => ({ ...b, atMs: TEST_FLAG_SINCE_MS })) };
  ok(markOldSiegeTests(late, () => true) === late, "a battle since the flag keeps its own word");

  // The Siege calendar: a 48 h battle every 14 days; outside it, test fights.
  const battle = Date.parse("2026-12-22T09:00:00Z");
  ok(inSeason("siege", battle + 60_000), "inside the battle");
  ok(!inSeason("siege", battle - 60_000), "the setup before it");
  ok(inSeason("siege", battle - 14 * 86_400_000 + 47 * 3_600_000), "the battle two weeks before");
  ok(!inSeason("siege", battle - 14 * 86_400_000 + 49 * 3_600_000), "after that battle ended");
}

// WHICH TRY AT ONE DEFENCE: the same enemy, team and
// exact power in one season; a win starts again; Live Arena has none.
{
  const MON = Date.parse("2026-12-14T12:00:00Z"); // inside one Classic week
  const b = (id: string, h: number, won: boolean, x: Record<string, unknown> = {}) => ({
    id,
    kind: "classic",
    atMs: MON + h * 3_600_000,
    enemyId: 900,
    enemyPower: 500_000,
    enemyTeams: [[4420, 3560]],
    won,
    ...x,
  });
  const log = decodeArenaLog({
    battles: [
      b("a", 1, false),
      b("b", 2, false),
      b("c", 3, true),
      b("d", 4, false),
      b("geared", 5, false, { enemyPower: 500_001 }),
      b("other", 6, false, { enemyTeams: [[4420, 6200]] }),
      b("nextWeek", 24 * 7 + 1, false),
      b("noPower", 7, false, { enemyPower: 0 }),
      b("live", 8, false, { kind: "live" }),
    ],
  });
  const tries = triesOf(log);
  ok(["a", "b", "c", "d"].map((id) => tries.get(id)).join() === "1,2,3,1", "a win starts again");
  ok(tries.get("geared") === 1 && tries.get("other") === 1, "another power or team is try 1");
  ok(tries.get("nextWeek") === 1, "a new season starts again");
  ok(!tries.has("noPower") && !tries.has("live"), "no power, or Live Arena: no try");
}

// A LEG'S BATTLE WHOSE RESULT WAS NOT READ (a Stop while it ran) takes the
// game's own from its log.
{
  const at = 1_800_000_000_000;
  const stopped = recordBattle(emptyArenaLog(), {
    ...decodeArenaLog({ battles: [{ kind: "classic", enemyId: 900, atMs: at }] }).battles[0]!,
    how: "auto",
    won: null,
  });
  const row: DefenceRow = {
    userId: 900,
    name: "E900",
    atMs: at - 60_000,
    mine: true,
    won: false,
    points: -9,
    attackers: [[7986]],
    rounds: [],
  };
  const f = fillResults(stopped, "classic", [row]);
  ok(f.battles[0]?.won === false && f.battles[0].points === -9, "the game's result is taken");
  ok(fillResults(f, "classic", [row]) === f, "a battle with a result is left alone");
  ok(
    fillResults(stopped, "classic", [{ ...row, userId: 901 }]) === stopped,
    "another enemy's row gives nothing",
  );
  // The avoid list follows a late result as it does a battle's end.
  const lost = recordBattle(emptyArenaLog(), { ...stopped.battles[0]!, won: false });
  ok(
    JSON.stringify(f.avoided) === JSON.stringify(lost.avoided) && f.avoided.length === 1,
    "a late loss puts the enemy on the avoid list",
  );
  const again = recordBattle(f, { ...stopped.battles[0]!, id: "x", atMs: at + 1, won: null });
  const won = fillResults(again, "classic", [{ ...row, atMs: at, won: true, points: 9 }]);
  ok(won.avoided.length === 0, "a late win takes them off");
}

// A FIGHT KEPT WITHOUT ITS IDLE CHAMPION (withIdle): the board (its builds)
// names four, the lines three — the fourth gets a line with nothing to her
// name, in her slot. A line the board does not name leaves the side as read.
{
  const line = (typeId: number, ally: boolean) =>
    ({ typeId, ally, dealt: 9, skills: [] }) as unknown as ArenaFight["units"][number];
  const built = (typeId: number, ally: boolean) => ({ typeId, ally }) as UnitBuild;
  const f: ArenaFight = {
    key: "k",
    turns: 5,
    quick: false,
    units: [line(7500, true), line(9000, true), line(4100, true), line(2310, false)],
    builds: [7500, 3560, 9000, 4100].map((x) => built(x, true)).concat([built(2310, false)]),
  };
  const full = withIdle(f, []);
  ok(
    full.units.map((u) => u.typeId).join() === "7500,3560,9000,4100,2310",
    "the idle one in her slot",
  );
  ok(full.units[1]!.dealt === 0, "with nothing to her name");
  ok(withIdle(full, []) === full, "a whole fight comes back as it was");
  const other = { ...f, builds: [1110, 1120, 1130, 1140].map((x) => built(x, true)) };
  ok(withIdle(other, []).units === other.units, "a board that is not the fight's: as read");
  ok(
    withIdle({ ...f, builds: [] }, [7500, 3560, 9000, 4100]).units.length === 5,
    "no builds: the team",
  );
}

// THE CLAN OF A BATTLE PLAYED BY HAND (fillClans): by the enemy's user id,
// from a list read this session, else their latest battle that kept one.
{
  const b = (id: string, enemyId: number, atMs: number, enemyClan?: string) =>
    ({ id, enemyId, atMs, draft: null, ...(enemyClan ? { enemyClan } : {}) }) as ArenaBattle;
  const log = { ...emptyArenaLog(), battles: [b("a", 7, 1, "OLD"), b("h", 7, 3), b("x", 8, 4)] };
  const filled = fillClans(log, []);
  ok(filled.battles[1]!.enemyClan === "OLD", "from their earlier battle");
  ok(filled.battles[2]!.enemyClan === undefined, "nobody known: none");
  ok(fillClans(log, [{ userId: 8, clan: "NEW" }]).battles[2]!.enemyClan === "NEW", "from a list");
  ok(fillClans(filled, []) === filled, "nothing to fill: the same log");
  const named = fillClans(log, [{ userId: 7, clan: "OLD", clanName: "Old Guard" }]).battles;
  ok(
    named.every((x) => x.enemyId !== 7 || x.enemyClanName === "Old Guard"),
    "the name comes with the tag, and to a battle that kept the tag alone",
  );
  ok(
    fillClans(log, [{ userId: 7, clan: "NEW", clanName: "New Guard" }]).battles[0]!
      .enemyClanName === undefined,
    "a kept tag of another clan takes no name",
  );
}
