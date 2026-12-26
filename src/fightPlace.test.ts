/**
 * The one check `placeIsPvp` earns: which places count as PvP,
 * where an enemy is shown as the game shows them.
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import {
  corpusRegionOfPlace,
  defaultPick,
  gearVariants,
  placeArea,
  placeIsPvp,
  playableBesideRun,
  samePlace,
  historyKey,
  seedKey,
} from "./fightPlace";
import type { FightDigest } from "./api";
import { AHEAD_SEARCH_OFF, DEFAULT_AHEAD_SEARCH } from "./plans";

/** A classic-arena stage, from the corpus's own ladder (`stages.json`): the
 *  arenas are one area with one stage each, which is exactly why the fold has
 *  to count their opponents. */
const ARENA_STAGE_ID = 3019001;

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`fightPlace: ${what}`);
};

// The three arenas are places of their own, and all three are PvP.
ok(placeIsPvp({ t: "arena", max_team_power: null }), "classic arena is PvP");
ok(placeIsPvp({ t: "arena3x3" }), "tag team is PvP");
ok(placeIsPvp({ t: "liveArena" }), "live arena is PvP");

// Siege has no place kind of its own — it arrives as a bare stage in its own
// region, which is exactly why the predicate reads the AREA and not `t`.
ok(
  placeIsPvp({ t: "stage", region: "SiegeLayer1", difficulty: "None", stage: 1, stageId: null }),
  "a Siege stage is PvP",
);

// PvE must stay untouched: the move list is the point of the battle screen.
ok(
  !placeIsPvp({
    t: "dungeon",
    region: "DragonsLair",
    difficulty: "None",
    stage: 20,
    stageId: null,
  }),
  "a dungeon is not PvP",
);
ok(
  !placeIsPvp({ t: "clanBoss", boss: "demonLord", difficulty: "Ultra", stageId: null }),
  "a clan boss is not PvP",
);
ok(!placeIsPvp(null), "no place is not PvP");

// A place the corpus cannot name must not read as PvP — an unknown fight
// keeps its move list rather than silently losing it.
ok(
  !placeIsPvp({ t: "stage", region: "NotARegion", difficulty: "None", stage: 1, stageId: null }),
  "an unplaceable stage is not PvP",
);

// ---------------------------------------------------------------------------
// `seedKey` — the fold that decides how many rows a run of farming shows.
// ---------------------------------------------------------------------------

/** A digest with only the fields the fold reads. */
const digest = (over: Partial<FightDigest>): FightDigest =>
  ({
    key: "k",
    startedMs: 0,
    turns: 10,
    stageId: 0,
    engineVersion: 0,
    allies: [],
    allyTypeIds: [1001, 1002],
    enemies: [],
    enemyTypeIds: [],
    hasBoss: false,
    skillsCast: [],
    effectsSeen: [],
    victory: true,
    allyGear: [],
    ...over,
  }) as FightDigest;

// A fight that can seed nobody is never folded — it would stand for choices
// it cannot offer.
ok(seedKey(digest({ allyTypeIds: [] })) === null, "a teamless capture has no seed key");

// Same team, same stage: ONE row, gear or no gear.
// The fold is about the run that happened; the builds under it are the
// chevron's business, not the key's.
{
  const a = seedKey(digest({ stageId: 1250, allyGear: [{ "1": 500 }] }));
  const b = seedKey(digest({ stageId: 1250, allyGear: [{ "1": 999 }] }));
  ok(a === b && a != null, "a swapped piece does NOT split the run");
}

// `historyKey` — the battle history folds a farm run as ONE row, even though
// the farm swapped champions between its battles.
{
  const a = historyKey(digest({ stageId: 1250, allyTypeIds: [1001], farmRunId: "r1" }));
  const b = historyKey(digest({ stageId: 1250, allyTypeIds: [1002], farmRunId: "r1" }));
  ok(a === b && a != null, "a champion swap does NOT split a farm run");
  const other = historyKey(digest({ stageId: 1250, allyTypeIds: [1001], farmRunId: "r2" }));
  ok(other !== a, "a second farm run is a row of its own");
  const plain = digest({ stageId: 1250, allyTypeIds: [1001] });
  ok(historyKey(plain) === seedKey(plain), "a battle no farm played folds as before");
}

// ---------------------------------------------------------------------------
// `gearVariants` — the choices the row's chevron offers.
// ---------------------------------------------------------------------------

const withGear = (key: string, gear: Record<string, number>[]) =>
  digest({ key, stageId: 1250, allyGear: gear });

// One build across the whole run: nothing to choose, so no chevron.
{
  const g = [{ "1": 500 }];
  const v = gearVariants([withGear("c", g), withGear("b", g), withGear("a", g)]);
  ok(v.length === 1, "one build is one variant");
  ok(v[0]!.all.length === 3, "and it stands for every fight in the run");
}

// Re-geared mid-run: two choices, NEWEST first — a plain click takes the
// first, which is the most recent build.
{
  const v = gearVariants([withGear("new", [{ "1": 999 }]), withGear("old", [{ "1": 500 }])]);
  ok(v.length === 2, "a re-gear is a second choice");
  ok(v[0]!.head.key === "new", "the newest build leads");
}

// A build worn, dropped, then worn again is ONE choice, not two: the user is
// picking a build, and the same build twice is the same pick.
{
  const A = [{ "1": 500 }];
  const B = [{ "1": 999 }];
  const v = gearVariants([withGear("a2", A), withGear("b1", B), withGear("a1", A)]);
  ok(v.length === 2, "a returning build does not open a third choice");
  ok(v[0]!.head.key === "a2", "and it is headed by its NEWEST fight");
  ok(v[0]!.all.length === 2, "which still stands for both of its fights");
}

// Gearless captures all answer alike, so an old archive offers no choice.
{
  const v = gearVariants([withGear("b", []), withGear("a", [])]);
  ok(v.length === 1, "captures with no gear are one variant");
}

// A farm row spans champion swaps: another team is another choice, gear or not.
{
  const v = gearVariants([
    digest({ key: "b", allyTypeIds: [1002] }),
    digest({ key: "a", allyTypeIds: [1001] }),
  ]);
  ok(v.length === 2, "a champion swap is a second choice");
}

// The arena still counts its OPPONENTS, gear or no gear: every arena fight
// shares one stage id, so without them an evening folds into a single row.
{
  const arena = { stageId: ARENA_STAGE_ID, allyGear: [{ "1": 500 }] };
  const a = seedKey(digest({ ...arena, enemyTypeIds: [2001] }));
  const b = seedKey(digest({ ...arena, enemyTypeIds: [2002] }));
  ok(a !== b, "different arena opponents are different rows");
}

// What a background run leaves free is named by CORPUS area: the Grim
// Forest has no Observatory row, so `placeArea` answers null for it — read
// there, every forest fight asked to stop the run.
{
  const forest = { t: "grimForest", difficulty: "Hard", stage: null, stageId: null } as const;
  ok(corpusRegionOfPlace(forest)?.area != null, "the forest has a corpus area");
  ok(playableBesideRun(forest), "the forest is free");
  ok(playableBesideRun({ t: "liveArena" }), "Live Arena is free");
  ok(playableBesideRun({ t: "arena", max_team_power: null }), "Classic Arena is free");
  ok(playableBesideRun({ t: "arena3x3" }), "Tag Team Arena is free");
  ok(placeArea(forest) == null, "the forest has no Observatory row");
}

console.log("fightPlace: ok");

// A clan boss is its boss and difficulty, whatever stage id each side carries.
ok(
  samePlace(
    { t: "clanBoss", boss: "hydra", difficulty: "Nightmare", stageId: null },
    { t: "clanBoss", boss: "hydra", difficulty: "Nightmare", stageId: 123 },
  ),
  "Hydra Nightmare is Hydra Nightmare",
);
ok(
  !samePlace(
    { t: "clanBoss", boss: "hydra", difficulty: "Nightmare", stageId: 1 },
    { t: "clanBoss", boss: "hydra", difficulty: "Brutal", stageId: 1 },
  ),
  "another difficulty is elsewhere",
);

// A NEW START'S PRE-PLAY: on at a boss whose retries are free, with the search
// where the battle plan's "Better skill casts" are set; off elsewhere; the
// game's Auto with no plan.
{
  const hydra = { t: "clanBoss", boss: "hydra", difficulty: "Nightmare", stageId: null } as const;
  const dungeon = { t: "dungeon", region: "x", stage: 1, stageId: null } as never;
  const plan = [{}];
  const pick = (place: typeof hydra | null, search = AHEAD_SEARCH_OFF, p = plan) =>
    defaultPick({ place, plan: p, search });
  ok(pick(hydra).prePlay === "on", "the Hydra pre-plays");
  ok(
    pick(hydra, DEFAULT_AHEAD_SEARCH).prePlay === "search",
    "and looks where the plan's search is set",
  );
  ok(
    pick(dungeon, DEFAULT_AHEAD_SEARCH).prePlay === "off",
    "elsewhere a start is off, search set or not",
  );
  const auto = pick(hydra, DEFAULT_AHEAD_SEARCH, []);
  ok(auto.way === "auto" && auto.prePlay === "off", "no plan: the game's Auto, no pre-play");
}
