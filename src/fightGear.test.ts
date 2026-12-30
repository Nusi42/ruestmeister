/**
 * The one check `fightGearEntries` earns: it is the join that decides WHICH
 * champion wears the gear a past battle captured, and it has to land on the
 * same copy the plan row did. Put the gear on the wrong copy and "from a
 * battle" restores a build onto a champion who never fought it.
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import {
  ATK_AXIS,
  champAtFight,
  defaultTeams,
  ENGINE_STAT_FIELDS,
  fightBoardSlots,
  fightGearEntries,
  fightPlanMembers,
  HP_AXIS,
  materializedTeamPlan,
  newTeamMember,
  planMembersFor,
  teamFromSquad,
  withTeamMembers,
  type UiChampion,
} from "./optimizer/model";
import { foughtByMate } from "./battleBuild";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`fightGear: ${what}`);
};

const WEAPON = "1";
const HELMET = "2";
const STARTED = 1_700_000_000_000;

// Two champions fought; the roster still has both.
{
  const roster = [
    { id: 10, typeId: 1001 },
    { id: 11, typeId: 1002 },
  ];
  const entries = fightGearEntries(
    [1001, 1002],
    [{ [WEAPON]: 500 }, { [WEAPON]: 600, [HELMET]: 601 }],
    STARTED,
    roster,
  );
  ok(entries["10"]?.gear[WEAPON] === 500, "the first fighter keeps her own weapon");
  ok(entries["11"]?.gear[HELMET] === 601, "the second keeps every slot the capture had");
  // The snapshot is dated by the FIGHT, never by now: it claims to be what
  // she wore THEN, and the Gear tab measures drift from that moment.
  ok(entries["10"]?.savedAt === STARTED, "the entry is dated by the fight");
}

// The gear lands on exactly the copies the plan row did — one join, one
// answer. This is the whole point of sharing `fightBoardSlots`.
{
  const roster = [
    { id: 10, typeId: 1001 },
    { id: 11, typeId: 1002 },
  ];
  const members = fightPlanMembers([1001, 1002], roster).map((m) => String(m.heroId));
  const entries = fightGearEntries(
    [1001, 1002],
    [{ [WEAPON]: 500 }, { [WEAPON]: 600 }],
    STARTED,
    roster,
  );
  ok(
    Object.keys(entries).every((id) => members.includes(id)),
    "gear only ever lands on a champion the seed also plans for",
  );
}

// A champion the account no longer has takes no entry: the board leaves a
// hole there, and gear nobody can wear is gear nothing should restore.
{
  const entries = fightGearEntries([1001, 1002], [{ [WEAPON]: 500 }, { [WEAPON]: 600 }], STARTED, [
    { id: 11, typeId: 1002 },
  ]);
  ok(Object.keys(entries).length === 1, "a sold champion contributes no entry");
  ok(entries["11"]?.gear[WEAPON] === 600, "and the one still owned is unaffected");
}

// An EMPTY capture is the old-digest case, and it must read as "nothing to
// restore" rather than as "restore nothing": the caller falls back to the
// champion's current gear, exactly as it did before gear was recorded.
{
  const entries = fightGearEntries([1001], [], STARTED, [{ id: 10, typeId: 1001 }]);
  ok(Object.keys(entries).length === 0, "a capture with no gear yields no entries");
}

// An empty slot map is not an entry either — restoring never unequips, so a
// champion the capture saw wearing nothing has nothing to say.
{
  const entries = fightGearEntries([1001], [{}], STARTED, [{ id: 10, typeId: 1001 }]);
  ok(Object.keys(entries).length === 0, "a champion wearing nothing yields no entry");
}

// A slot the capture recorded as 0 is an EMPTY slot, not piece zero.
{
  const entries = fightGearEntries([1001], [{ [WEAPON]: 0, [HELMET]: 7 }], STARTED, [
    { id: 10, typeId: 1001 },
  ]);
  ok(entries["10"]?.gear[WEAPON] === undefined, "an empty slot is absent, never piece 0");
  ok(entries["10"]?.gear[HELMET] === 7, "and the real piece beside it survives");
}

// The gear is filed under the SLOT that fought: an ascension variant
// resolves to a copy whose own type id differs, and still gets her slot's gear.
{
  // `sameChamp` divides the type id, so these are variants of one champion.
  const roster = [{ id: 10, typeId: 1001 }];
  const fought = 1002;
  const entries = fightGearEntries([fought], [{ [WEAPON]: 500 }], STARTED, roster);
  // Only meaningful if the board actually matched her across the variant.
  if (fightPlanMembers([fought], roster).length > 0)
    ok(entries["10"]?.gear[WEAPON] === 500, "the slot that FOUGHT is the key");
}

// WHICH COPY FOUGHT IS READ, NEVER DEDUCED (a team
// seeded "from a battle" came out holding one champion twice).
//
// THREE copies of one champion and a board that fielded two of them. The
// matcher claims copies in LOWEST-ID order, so it hands the slots 10 and 20
// however the fight actually went; the ids say it was 20 and 30.
{
  const roster = [
    { id: 10, typeId: 1001 },
    { id: 20, typeId: 1001 },
    { id: 30, typeId: 1001 },
  ];
  const slots = fightBoardSlots([1001, 1001], roster, [20, 30]);
  ok(slots[0] === 20 && slots[1] === 30, "each slot gets the copy the fight named");
  ok(new Set(slots).size === slots.length, "and no champion is seeded twice");

  // The gear follows the SAME resolution, so each copy that fought gets the
  // build SHE wore (twins drew one build) — and the
  // copy that stayed home gets nothing.
  const entries = fightGearEntries(
    [1001, 1001],
    [{ [WEAPON]: 500 }, { [WEAPON]: 700 }],
    STARTED,
    roster,
    [20, 30],
  );
  ok(entries["20"]?.gear[WEAPON] === 500, "the first twin keeps her own build");
  ok(entries["30"]?.gear[WEAPON] === 700, "and the second hers");
  ok(entries["10"] === undefined, "the copy that stayed home is untouched");
}

// ONE SLOT NAMED, ONE NOT — a capture that half-remembers. The named slot is
// taken first, and the matcher fills the rest around it WITHOUT reusing her.
{
  const roster = [
    { id: 10, typeId: 1001 },
    { id: 20, typeId: 1001 },
  ];
  const slots = fightBoardSlots([1001, 1001], roster, [0, 10]);
  ok(slots[1] === 10, "the named slot keeps its copy wherever it sits");
  ok(slots[0] === 20, "and the unnamed one takes a copy still free");
}

// A RECORDED ID THAT NAMES A DIFFERENT CHAMPION is not this account's — the
// archive is being read somewhere else, so the fight's own answer is wrong
// here and the matcher takes over.
{
  const roster = [{ id: 10, typeId: 1001 }];
  // Id 10 exists, but on THIS account it is a different champion than the
  // one that fought slot 0.
  ok(fightBoardSlots([9001], roster, [10])[0] === null, "a foreign roster id is refused");
  // …while the same id naming the RIGHT champion is taken.
  ok(fightBoardSlots([1001], roster, [10])[0] === 10, "and a matching one is taken");
}

// NO RECORDED IDS AT ALL — every capture made before the field existed. The
// type-id matcher still runs, exactly as it always did.
{
  const roster = [{ id: 10, typeId: 1001 }];
  ok(fightBoardSlots([1001], roster, [])[0] === 10, "an old capture still resolves");
  ok(fightBoardSlots([1001], roster, [0])[0] === 10, "and so does a 0 id");
}

console.log("fightGear: ok");

// ---------------------------------------------------------------------------
// `champAtFight` — the champion as ONE battle saw her.
// ---------------------------------------------------------------------------
//
// The card is otherwise drawn from sheets captured at SYNC time, so it always
// describes today. Beside a build from last week that is the wrong moment: the
// gear would be the fight's and every number beside it today's.

const FIELD = ENGINE_STAT_FIELDS;
const HP = FIELD[HP_AXIS]!;
const ATK = FIELD[ATK_AXIS]!;

// pure → geared → assembled, the three blocks the engine really keeps.
// WHICH IS WHICH was established live, not assumed (Doom Tower 98):
// gear is folded into `baseStats`, NOT into `stats`.
const setupAt = (pure: number, geared: number, total: number) => ({
  stats: { [HP]: total, [ATK]: total },
  baseStats: { [HP]: geared, [ATK]: geared },
  pureBaseStats: { [HP]: pure, [ATK]: pure },
  relic: 0,
  blessing: 0,
  level: 50,
  grade: 5,
  blessingGrade: 1,
  empower: 2,
});

// The card reads `base + totalBonus` and must land on the engine's assembled
// total, with the GEAR column stating gear's own share.
{
  const c = champAtFight(1001, setupAt(1000, 2400, 2500), { "1": 77 }, null);
  ok(c != null, "a capture with a sheet builds a champion");
  ok(c!.base?.[HP_AXIS] === 1000, "her PURE sheet is the base");
  ok(c!.totalBonus?.[HP_AXIS] === 1500, "everything on top is the bonus");
  ok(c!.artifactsBonus?.[HP_AXIS] === 1400, "and gear's own share is geared - pure");
  ok(
    (c!.base?.[HP_AXIS] ?? 0) + (c!.totalBonus?.[HP_AXIS] ?? 0) === 2500,
    "so the card's own sum is the engine's assembled total",
  );
}

// THE REGRESSION THIS EXISTS FOR. A fully geared champion whose fight added
// nothing on top (no aura, no stage tuning) still has gear — the first cut
// read `stats - baseStats` and reported zero for exactly this case, which is
// what Marius looked like on the live run.
{
  const c = champAtFight(1001, setupAt(716, 3240, 3240), { "1": 77 }, null)!;
  ok(c.totalBonus?.[ATK_AXIS] === 2524, "a fight that added nothing still shows the gear");
  ok(c.artifactsBonus?.[ATK_AXIS] === 2524, "and the gear column is not zero");
}

// WHAT SHE WAS, not what she is: a champion levelled since the fight must not
// read at today's level beside that day's gear.
{
  const live = champAtFight(1001, setupAt(1, 2, 2), {}, null)!;
  const c = champAtFight(
    1001,
    setupAt(1000, 2400, 2500),
    { "1": 77 },
    { ...live, level: 60, grade: 6 },
  )!;
  ok(c.level === 50 && c.grade === 5, "the FIGHT states her level and rank");
  ok(c.empower === 2, "and her empower");
  ok(c.equipped["1"] === 77, "and the gear is the fight's");
}

// A capture too old to carry a pure sheet still builds a champion — the
// totals stay honest, the gear column simply reads as nothing.
{
  const old = { ...setupAt(0, 2400, 2500), pureBaseStats: {} };
  const c = champAtFight(1001, old, {}, null);
  ok(c != null, "a pre-pureBaseStats capture still builds");
  ok(c!.base?.[HP_AXIS] === 2400, "falling back to the geared sheet as the base");
}

// A capture with no sheet at all has nothing truer to say than the account
// already does, so it declines rather than inventing a champion of zeros.
{
  const empty = { ...setupAt(0, 0, 0), stats: {}, baseStats: {}, pureBaseStats: {} };
  ok(champAtFight(1001, empty, {}, null) === null, "no sheet, no fight-built champion");
}

// TWO THINGS ARE CALLED "ASCENSION" AND THE CAPTURE CARRIES THE OTHER ONE.
// The engine's `DoubleAscendGrade` is the AWAKENING (the app's
// `blessingGrade`, the red stars); the POTION rank is `typeId - baseId`.
// Writing the engine's value into `ascension` drew every 6-star champion with
// five gold stars and one purple, and dropped her awakening.
// These are Siegfrund's real numbers from Doom Tower 98.
{
  const c = champAtFight(8216, { ...setupAt(1663, 8767, 8767), blessingGrade: 1 }, {}, null)!;
  ok(c.ascension === 6, "the POTION rank comes off the type id (8216 - 8210)");
  ok(c.blessingGrade === 1, "and the engine's DoubleAscendGrade is the blessing grade");
}

// A champion at no potion ascension reads 0 rather than borrowing the live
// copy's — the fight's own type id is the whole answer.
{
  const c = champAtFight(8210, { ...setupAt(1663, 8767, 8767), blessingGrade: 0 }, {}, null)!;
  ok(c.ascension === 0, "a base-variant type id is ascension 0");
  ok(c.blessingGrade === 0, "and no awakening");
}

// KEEPING A SQUAD AS A TEAM lays a fight's gear OVER the fresh snapshots,
// never instead of them. `Team.order` is decoded against `entries`, so a
// member without an entry is a member the next load drops — and a capture's
// gear map is partial whenever an ally wore nothing, and empty for the live
// squad. Replacing the entries saved teams that came back short of champions.
{
  const worn = (id: number) => ({ id, equipped: { [HELMET]: 900 + id } }) as unknown as UiChampion;
  const champById = new Map([20, 30].map((id) => [id, worn(id)]));
  const born = teamFromSquad("kept", defaultTeams(), champById, {
    members: [20, 30],
    // The capture knows only hero 20's build, and names a stranger besides.
    gear: {
      "20": { savedAt: STARTED, gear: { [WEAPON]: 500 } },
      "99": { savedAt: STARTED, gear: { [WEAPON]: 501 } },
    },
  });
  ok(born.order.join() === "20,30", "every member keeps her place in the team");
  ok(born.entries["20"]?.gear[WEAPON] === 500, "the fight's build lands on the copy that wore it");
  ok(
    born.entries["30"]?.gear[HELMET] === 930,
    "a member the capture says nothing of keeps her snapshot",
  );
  ok(!("99" in born.entries), "and gear for nobody in the team is gear nothing wears");
  ok(
    teamFromSquad("live", defaultTeams(), champById, { members: [20, 30], gear: {} }).order
      .length === 2,
    "the live squad's EMPTY gear map costs the team nobody",
  );
}

/** A champion wearing nothing: all a membership edit needs of her. */
const bare = (id: number) => ({ id, equipped: {} }) as unknown as UiChampion;

// A team kept from a battle RANKS its members as the game fielded them. The
// fight's order is not the roster's: here the leader has the highest id, and
// an object lists integer keys ascending, so seeding the plan from
// `entries` ranked the team by roster id instead.
{
  const fielded = [300, 20, 1000, 5];
  const champById = new Map(fielded.map((id) => [id, bare(id)]));
  const born = teamFromSquad("ranked", defaultTeams(), champById, { members: fielded });
  ok(born.order.join() === fielded.join(), "the field order is the fight's");
  ok(
    materializedTeamPlan(born)
      .members.map((m) => m.heroId)
      .join() === fielded.join(),
    "and the plan ranks them the same way",
  );
}

// Seeding a squad over one that already holds some of them: ranked, the
// plan AND the field order follow the squad; unranked, whoever stays keeps
// her rank and the newcomer lands at the back.
{
  const champById = new Map([1, 2, 3].map((id) => [id, bare(id)]));
  const had = teamFromSquad("had", defaultTeams(), champById, { members: [1, 2] });
  const planned = { ...had, plan: materializedTeamPlan(had) };
  const ranked = withTeamMembers(planned, [3, 2, 1], champById, { ranked: true });
  ok(ranked.order.join() === "3,2,1", "ranked: the field order is the squad's");
  ok(ranked.plan?.members.map((m) => m.heroId).join() === "3,2,1", "ranked: so is the plan's");
  const kept = withTeamMembers(planned, [3, 2, 1], champById);
  ok(kept.order.join() === "1,2,3", "unranked: the field order keeps its arrangement");
  ok(
    planMembersFor([newTeamMember(2), newTeamMember(1)], [1, 3, 2])
      .map((m) => m.heroId)
      .join() === "2,1,3",
    "unranked: the plan keeps its rank, the newcomer at the back",
  );
}

// A co-op mate's champion stands on our side: the fight names a copy the
// account does not hold, so her card is the battle's own build of her.
{
  const setup = {
    ...setupAt(1, 2, 2),
    granted: [],
    pieces: [{ slot: 1, set: 4, rank: 6, rarity: 5, ascend: 0 }],
    masteries: [],
  };
  const at = (heroId: number, pieces = setup.pieces) => ({
    allyHeroIds: [heroId],
    allySetup: [{ ...setup, pieces }],
  });
  const ours = champAtFight(1001, setup, {}, null);
  ok(foughtByMate(at(9001), 0, null), "a named copy we do not hold is a mate's");
  ok(!foughtByMate(at(9001), 0, ours), "one we hold is ours");
  ok(!foughtByMate(at(0), 0, null), "an old recording names no copy: ours, as before");
  ok(!foughtByMate(at(9001, []), 0, null), "no pieces kept: nothing to show instead");
}
