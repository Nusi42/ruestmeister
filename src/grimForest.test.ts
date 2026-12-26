/**
 * The Grim Forest leg's walk (`src/grimForest.ts`): which slot a leg taps
 * next, on the real board (foggy-forest-map.json).
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import forestMap from "../docs/reference/data/foggy-forest-map.json";
import fillCases from "../tests/fixtures/pick-fill-cases.json";
import type { ForestSlot, ZoneSpawns } from "./api";
import {
  auraOrderOf,
  AURA_KEYS,
  bestCard,
  defaultAuraOrder,
  defaultTraitOrder,
  leadWithAura,
  SKILL_STAT_AURA,
  type LeaderInfo,
  drawBelowMust,
  forestBosses,
  forestSlotName,
  goblinStanding,
  isForestGoblin,
  lockedBosses,
  nextExploreStep,
  nextForestSlot,
  nextSpawnStep,
  pickFromDraw,
  stageGoalOf,
  syncDeckTeams,
  wantedSpawns,
} from "./grimForest";
import gameSurface from "./gameSurface";
import { ENGINE_STAT_FIELDS, type AuraClause } from "./optimizer/model";
import stageCorpus from "../docs/reference/data/stage-lineups.json";
import {
  decodeForestRoles,
  defaultTeams,
  type StageBook,
  type UiChampion,
} from "./optimizer/model";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}

const enumOf = (table: Record<string, string>) =>
  Object.fromEntries(Object.entries(table).map(([v, name]) => [name, Number(v)]));
const KIND = enumOf(forestMap.elementTypes);
const STATE = enumOf(forestMap.slotStates);
const value = (name: string) => forestMap.slots.findIndex((s) => s.slot === name) + 1;

/** A map where every slot is `rest` (hidden fog) except `set` (name → kind, state). */
function board(
  set: Record<string, [string, string, number?]>,
  rest: [string, string] = ["Hidden", "Hidden"],
): ForestSlot[] {
  return forestMap.slots.map((s, i) => {
    const [kind, state, stageId] = set[s.slot] ?? rest;
    return { slot: i + 1, kind: KIND[kind]!, state: STATE[state]!, stageId: stageId ?? null };
  });
}
const none = new Set<number>();
/** A walked-out map but for `set`: every other slot passed. */
const walked = (set: Record<string, [string, string]>) => board(set, ["EmptyStage", "Passed"]);

// ST1 is passed; its two links (EE18, EE29) are open. EE19 lies past EE18.
{
  const slots = board({
    ST1: ["EmptyStage", "Passed"],
    EE18: ["SimpleEnemy", "Opened", 14011001],
    EE29: ["SideBoss", "Opened", 14011101],
  });
  const p = nextForestSlot(slots, 30, none);
  ok(p && forestSlotName(p.slot.slot) === "EE18", "a zone's stage before its boss");
  const q = nextForestSlot(slots, 30, new Set([value("EE18")]));
  ok(q && forestSlotName(q.slot.slot) === "EE29", "a skipped stage hands on to the boss");
}

// The final boss wants every Grim Crown (seen live: short of them a tap brings
// the crowns pop-up, no picker). Short of them it is left off the map, and the walk
// goes on to the Hard zone's boss instead of tapping it.
{
  const slots = board({
    M1: ["MainBoss", "Opened", 14021701],
    H6: ["SideBoss", "Opened", 14031105],
  });
  ok(nextForestSlot(slots, 9, none)?.kind === "MainBoss", "the bare walk picks the final boss");
  ok(lockedBosses(slots, 3).length === 0, "all crowns: nothing locked");
  const locked = new Set(lockedBosses(slots, 2));
  ok(locked.size === 1 && locked.has(value("M1")), "2 of 3 crowns: the final boss is locked");
  const p = nextForestSlot(
    slots.filter((s) => !locked.has(s.slot)),
    9,
    none,
  );
  ok(p && forestSlotName(p.slot.slot) === "H6", "a locked final boss hands on to the next");
}

// An empty step is walked through, never to: the open one leads to a chest.
{
  const slots = board({
    ST1: ["EmptyStage", "Passed"],
    EE18: ["EmptyStage", "Opened"],
    EE29: ["EmptyStage", "Passed"],
    EE28: ["EmptyStage", "Passed"],
    EE30: ["EmptyStage", "Passed"],
    EE19: ["MediumChest", "Visible"],
    EE13: ["EmptyStage", "Passed"],
    EE17: ["EmptyStage", "Passed"],
  });
  const p = nextForestSlot(slots, 30, none);
  ok(p && forestSlotName(p.slot.slot) === "EE18", "the step toward the chest is tapped");
  ok(p && forestSlotName(p.target.slot) === "EE19" && p.steps === 2, "the chest is the target");
  ok(nextForestSlot(slots, 1, none) == null, "a target past the energy is not walked to");
}

// Zones in order: an easy ambush before a hard one, even a step further.
{
  const hard = forestMap.slots.find((s) => s.zone === "FoggyForestHardZone")!.slot;
  const slots = board({
    ST1: ["EmptyStage", "Passed"],
    EE18: ["EmptyStage", "Opened"],
    EE29: ["EmptyStage", "Passed"],
    EE28: ["EmptyStage", "Passed"],
    EE30: ["EmptyStage", "Passed"],
    EE13: ["EmptyStage", "Passed"],
    EE17: ["EmptyStage", "Passed"],
    EE19: ["SimpleEnemy", "Visible", 14011002],
    [hard]: ["SimpleEnemy", "Opened", 14031001],
  });
  const p = nextForestSlot(slots, 30, none);
  ok(p && forestSlotName(p.target.slot) === "EE19", "the easy zone first");
}

// A rotation's own link is walked: M98 has no fixed link, only a listed one.
{
  const link = value("EMD36");
  const passed = Object.fromEntries(
    forestMap.slots[link - 1]!.connected.map((n) => [n, ["EmptyStage", "Passed"]]),
  );
  const slots = board({
    ...passed,
    EMD36: ["EmptyStage", "Opened"],
    M98: ["CurioAltar", "Visible"],
  }).map((s) => (s.slot === link ? { ...s, links: [value("M98")] } : s));
  const p = nextForestSlot(slots, 30, none);
  ok(p && forestSlotName(p.target.slot) === "M98", "a listed link leads to the altar");
  ok(p && forestSlotName(p.slot.slot) === "EMD36" && p.steps === 2, "through its neighbour");
  ok(
    nextForestSlot(
      board({ EMD36: ["EmptyStage", "Opened"], M98: ["CurioAltar", "Visible"] }),
      30,
      none,
    )?.target.slot !== value("M98"),
    "without the list, the altar is out of reach",
  );
}

// Nothing worth a step in reach: no tap at all.
{
  const slots = forestMap.slots.map((_, i) => ({
    slot: i + 1,
    kind: KIND.EmptyStage!,
    state: STATE.Passed!,
    stageId: null,
  }));
  ok(nextForestSlot(slots, 30, none) == null, "a walked-out map plays nothing");
}

// Picking from a draw: the deck team's order, cut to the field.
{
  const order = [1, 2, 3, 4, 5, 6];
  ok(pickFromDraw([6, 9, 4, 2], order, 5).join() === "2,4,6,9", "the deck's order, strangers last");
  ok(pickFromDraw([1, 2, 3], order, 2).join() === "1,2", "cut to the field");
  // A pick order: its lines in order, each up to its
  // count of that role's drawn champions in the ROLE's order, and no one
  // else; lines that field nobody fill from the deck.
  const roleChamps: Record<string, number[]> = { rev: [5, 6], dd: [6, 3] };
  const of = (roleId: string) => roleChamps[roleId] ?? [];
  const picks = {
    lines: [
      { roleId: "rev", count: 1 },
      { roleId: "dd", count: 2 },
    ],
    fill: "top" as const,
  };
  ok(
    pickFromDraw([1, 2, 3, 4, 5, 6], order, 5, picks, of).join() === "5,6,3",
    "a reviver, two damage dealers in the role's order, and no one else",
  );
  ok(
    pickFromDraw([1, 2, 4], order, 3, picks, of).join() === "1,2,4",
    "lines that field nobody: the deck's order fills the field",
  );
  ok(
    pickFromDraw([1, 2, 3, 6], order, 3, picks, of).join() === "6,3",
    "one champion fills one line, even in two roles",
  );
  // The redraw cue is a must line only: an unpinned line short of its count
  // plays on with fewer and spends no token.
  ok(!drawBelowMust([1, 2, 3, 5], 5, picks, of), "an unpinned line short of its count: no redraw");
  // A must line: counted over what was drawn, capped by the field.
  const must = (...l: { roleId: string; count: number; must?: boolean }[]) => ({
    lines: l,
    fill: "top" as const,
  });
  ok(
    drawBelowMust([1, 3], 5, must({ roleId: "dd", count: 2, must: true }), of),
    "two wanted, one drawn: below",
  );
  ok(
    !drawBelowMust([1, 6, 3], 5, must({ roleId: "dd", count: 2, must: true }), of),
    "two wanted, two drawn: met",
  );
  ok(!drawBelowMust([1], 5, must({ roleId: "dd", count: 2 }), of), "a wish is never below");
  ok(
    !drawBelowMust([6], 1, must({ roleId: "dd", count: 3, must: true }), of),
    "a count above the field is the field",
  );
  ok(
    !drawBelowMust([1, 3], 5, must({ roleId: "dd", count: 3, must: true }), () => [1, 3]),
    "a count above the role's deck champions is the role: no token spent for nothing",
  );
  // Fill "each": every line one before any line a second.
  const lines = [
    { roleId: "dd", count: 2 },
    { roleId: "heal", count: 2 },
    { roleId: "lock", count: 1 },
  ];
  const top = { lines, fill: "top" as const };
  const each = { lines, fill: "each" as const };
  const deep: Record<string, number[]> = { dd: [1, 2], heal: [3, 4], lock: [5] };
  const by = (roleId: string) => deep[roleId] ?? [];
  ok(pickFromDraw([1, 2, 3, 4, 5], order, 3, top, by).join() === "1,2,3", "top role first");
  ok(pickFromDraw([1, 2, 3, 4, 5], order, 3, each, by).join() === "1,3,5", "one of each");
  ok(
    pickFromDraw([1, 2, 3, 4, 5], order, 5, each, by).join() === "1,3,5,2,4",
    "then a second to each role that wants two",
  );
  // The Fill rule's shared cases: Live Arena's `role_pick` (Rust) runs the
  // same file, so the two copies of the rule cannot drift.
  for (const c of fillCases.cases) {
    const picks = {
      lines: c.roles.map((r, i) => ({ roleId: String(i), count: r.count })),
      fill: c.fill as "top" | "each",
    };
    const got = pickFromDraw(c.free, [], c.places, picks, (id) => c.roles[Number(id)]!.ids);
    ok(got.join() === c.picks.join(), `shared fill case: ${c.name}`);
  }
}

// Trait cards: the tie breakers' rule — the most wanted stat decides, a tie
// to the next stat, then to the higher rarity.
{
  const order = defaultTraitOrder("Hard");
  ok(bestCard([101, 406, 212], order) === 406, "the Ignore DEF Legendary wins on the default");
  ok(bestCard([104, 204], order) === 204, "a tie goes to the higher rarity");
  ok(bestCard([999], order) == null, "an unknown card is none");
  // HP + SPD against HP + RES: only RES is wanted, so it decides.
  ok(bestCard([101, 103], ["Resistance"]) === 103, "a wanted stat beats one not wanted");
  // Both carry SPD first; the second stat breaks the tie.
  ok(bestCard([101, 104], ["Speed", "Attack"]) === 104, "the next stat breaks a tie");
}

// The deck team: made once, then kept in step with the deck.
{
  const champ = (id: number) => ({ id, equipped: {} }) as unknown as UiChampion;
  const byId = new Map([1, 2, 3, 4].map((id) => [id, champ(id)]));
  const name = (d: string) => `Grim Forest ${d}`;
  const made = syncDeckTeams(defaultTeams(), { Hard: [[1, 2], [3]] }, byId, name);
  const id = made?.order[0] ?? "";
  ok(made?.teams[id]?.followsDeck === "Hard" && made.teams[id]!.order.join() === "1,2,3", "made");
  ok(syncDeckTeams(made!, { Hard: [[1, 2], [3]] }, byId, name) == null, "in step: nothing to do");
  const moved = { ...made!, teams: { [id]: { ...made!.teams[id]!, order: [3, 1, 2] } } };
  const next = syncDeckTeams(moved, { Hard: [[1, 4], [3]] }, byId, name);
  ok(next?.teams[id]?.order.join() === "3,1,4", "order kept, one out, one in at the end");
}

console.log("grimForest: ok");

// Bosses come in two groups, the forest's own first, and each says where it
// is met. 28000 is the Main boss; 8236 is flagged as a Mythical boss.
{
  const book = (stageCorpus as unknown as { lineups: StageBook }).lineups; // wording-allow: the corpus file names its own field
  const hard = forestBosses("Hard", book);
  const main = hard.find((b) => b.typeId === 28000);
  const mythical = hard.find((b) => b.typeId === 8236);
  ok(
    main?.group === "forest" && main.kinds.join() === "MainBoss",
    "the Main boss is the forest's own",
  );
  ok(
    mythical?.group === "champion" && mythical.kinds.includes("MythicalBoss"),
    "a Mythical boss is a champion",
  );
  ok(mythical?.zones.join() === "FoggyForestMiddleZone", "and says the zone it is met in");
  const firstChampion = hard.findIndex((b) => b.group === "champion");
  ok(
    firstChampion > 0 && hard.slice(firstChampion).every((b) => b.group === "champion"),
    "the forest's own come first",
  );
}

// The Grim Forest roles: an account starts with three,
// and a stored role keeps its champions, each once, in their order.
{
  ok(
    defaultTeams()
      .forest.roles.map((r) => r.id)
      .join() === "dd,debuffer,reviver",
    "three to start",
  );
  const read = decodeForestRoles({
    roles: [
      { id: "dd", name: null, champs: [7, 3, 7, "x"] },
      { id: "aoe", name: "AoE" },
      { id: "aoe" },
      { name: "x" },
    ],
  });
  ok(read.roles.length === 2 && read.roles[1]!.name === "AoE", "a role needs an id, once");
  ok(read.roles[0]!.champs.join() === "7,3", "its champions in order, each once");
}

// Empty steps to finish a difficulty: every one is
// walked, most due first; a kind on cooldown counts nothing.
{
  const chests = "RandomChest";
  const charms = "TreasureHunt";
  const stages = "RandomEnemy";
  // A Hard map with one fight passed: short of the stage goal.
  const fought = board({ EE18: ["SimpleEnemy", "Passed", 1] });
  ok(
    wantedSpawns("Hard", fought, { charms: 14, chests: [29, 30] }, 15).join() ===
      `${stages},${chests},${charms}`,
    "every goal open",
  );
  ok(wantedSpawns("Hard", fought, { charms: 15, chests: null }, 15).join() === stages, "stages");
  const done = fought.map((s) => ({ ...s, stageId: 1, state: STATE.Passed! }));
  ok(
    wantedSpawns("Hard", done, { charms: 15, chests: null }, 15).length === 0,
    "135 stages, the quest and the charms done: finished, nothing wanted",
  );
  ok(wantedSpawns("Brutal", done, undefined, null).join() === stages, "no stage goal known");
  ok(
    wantedSpawns("Normal", done, { charms: 15, chests: null }, 15).length === 0,
    "Normal's goal is 135 too",
  );
  ok(
    stageGoalOf("Hard", fought)?.passed === 1 && stageGoalOf("Hard", fought)?.goal === 135,
    "fights passed against the goal",
  );
  ok(stageGoalOf("Brutal", fought) == null, "no goal, no count");
  const slots = board({
    EH9: ["EmptyStage", "Opened"],
    EMD2: ["EmptyStage", "Opened"],
    EE10: ["EmptyStage", "Opened"],
    EMB3: ["EmptyStage", "Visible"],
  });
  const spawns: ZoneSpawns[] = [
    {
      zone: "FoggyForestHardZone",
      subZone: null,
      since: { RandomChest: 12 },
      cooldown: { TreasureHunt: 3 },
    },
    {
      zone: "FoggyForestMiddleZone",
      subZone: "Middle4",
      since: { TreasureHunt: 6 },
      cooldown: { RandomChest: 1 },
    },
    {
      zone: "FoggyForestEasyZone",
      subZone: null,
      since: { RandomChest: 2, TreasureHunt: 3 },
      cooldown: {},
    },
  ];
  const at = (want: string[]) => {
    const p = nextSpawnStep(slots, 10, want, spawns);
    return p ? forestSlotName(p.slot.slot) : null;
  };
  ok(at([chests]) === "EH9", "a chest is looked for where it is most due");
  ok(at([charms]) === "EMD2", "a charm where it is most due, not where it cools down");
  ok(
    nextSpawnStep(board({ EH9: ["EmptyStage", "Opened"] }), 10, [charms], spawns) != null,
    "a zone where the kind cools down is walked last, never skipped",
  );
  ok(at([chests, charms]) === "EH9", "the zone that adds up highest serves both");
  ok(at([]) == null, "nothing wanted, no step");
  ok(nextSpawnStep(slots, 0, [chests], spawns) == null, "no energy, no step");
  ok(
    nextSpawnStep(board({ EX1: ["EmptyStage", "Opened"] }), 10, [chests, charms], spawns) == null,
    "the Nightmare zone spawns nothing random: never walked for it",
  );
  ok(
    nextSpawnStep(walked({ EH9: ["EmptyStage", "Opened"] }), 10, [chests], spawns) == null,
    "a finished zone is never walked for a chest or a charm",
  );
  ok(
    nextSpawnStep(walked({ EH9: ["EmptyStage", "Opened"] }), 10, [stages], spawns) != null,
    "short of the stage goal, a finished zone is walked for an ambush",
  );
  {
    // EH9 lies in a finished part, EMD2's part still holds a fight.
    const mixed = walked({
      EH9: ["EmptyStage", "Opened"],
      EMD2: ["EmptyStage", "Opened"],
      EMD3: ["SimpleEnemy", "Visible"],
    });
    // An ambush is far more due in the finished Hard zone: it still waits.
    const due: ZoneSpawns[] = [
      { zone: "FoggyForestHardZone", subZone: null, since: { RandomEnemy: 20 }, cooldown: {} },
    ];
    const p = nextSpawnStep(mixed, 10, [stages], due);
    ok(p && forestSlotName(p.slot.slot) === "EMD2", "a part still holding something comes first");
  }
  {
    // Both parts finished: a chest never leads there, so its counter ranks nothing.
    const out = walked({ EH9: ["EmptyStage", "Opened"], EE10: ["EmptyStage", "Opened"] });
    const due: ZoneSpawns[] = [
      { zone: "FoggyForestHardZone", subZone: null, since: { RandomChest: 50 }, cooldown: {} },
      { zone: "FoggyForestEasyZone", subZone: null, since: { RandomEnemy: 5 }, cooldown: {} },
    ];
    const p = nextSpawnStep(out, 10, [stages, chests], due);
    ok(p && forestSlotName(p.slot.slot) === "EE10", "a finished part ranks by its ambush count");
  }
  ok(
    nextSpawnStep(
      walked({ EH9: ["EmptyStage", "Opened"], H4: ["SimpleEnemy", "Visible"] }),
      10,
      [chests],
      spawns,
    ) != null,
    "a zone still holding an ambush is walked for a spawn",
  );
}

// Exploring: the opened empty step that uncovers most, easiest zone first.
{
  const slots = board({
    ST1: ["EmptyStage", "Passed"],
    EE18: ["EmptyStage", "Opened"],
    EE29: ["EmptyStage", "Opened"],
    EH9: ["EmptyStage", "Opened"],
  });
  const p = nextExploreStep(slots, 10, none);
  // EE18 leads to or sees 7 fogged slots, EE29 4; both in the Easy zone.
  ok(p && forestSlotName(p.slot.slot) === "EE18", "the step that uncovers most");
  const q = nextExploreStep(slots, 10, new Set([value("EE18")]));
  ok(q && forestSlotName(q.slot.slot) === "EE29", "the Easy zone before the Hard one");
  ok(nextExploreStep(slots, 0, none) == null, "no energy, no step");
  ok(
    nextExploreStep(walked({ EH9: ["EmptyStage", "Opened"] }), 10, none) == null,
    "nothing in the fog around: nothing to explore",
  );
}

// A Golden Goblin stands by the damage rewards its slot won of its zone's
// (made-up reads: the thresholds are the game's Normal Middle zone).
{
  const m48 = value("M48");
  const read = {
    tiers: { FoggyForestMiddleZone: [450000, 600000, 1200000, 1800000] },
    reached: { M48: 1 },
  };
  const one = goblinStanding(read, m48);
  ok(
    one?.reached === 1 && one.of === 4 && one.next === 600000 && one.top === 1800000,
    "one of four won: the next wants 600k, the top 1.8M",
  );
  const all = goblinStanding({ ...read, reached: { M48: 4 } }, m48);
  ok(all?.reached === 4 && all.next === null, "four of four: nothing left to win");
  ok(
    goblinStanding({ tiers: {}, reached: { M48: 1 } }, m48) === null,
    "no thresholds read: no standing",
  );
  const goblin = KIND.GoldenGoblin!;
  ok(isForestGoblin({ kind: goblin }), "the goblin kind is a goblin");
  ok(!isForestGoblin({ kind: goblin - 1 }), "another kind is not");
}

// ── The leader aura ──────────────────────────────
{
  const R = gameSurface.battle.statRoles;
  const axis = (stat: string) => ENGINE_STAT_FIELDS.indexOf(stat);
  const aura = (stat: string, amount: number, more: Partial<AuraClause> = {}): AuraClause => ({
    axis: axis(stat),
    amount,
    absolute: false,
    area: null,
    element: null,
    faction: null,
    ...more,
  });
  const champ = (auras: AuraClause[], skillStat: string | null = R.attack): LeaderInfo => ({
    auras,
    skillStat,
    affinity: "Magic",
    faction: "HighElves",
  });
  const lead = (by: Record<number, LeaderInfo>, order = defaultAuraOrder()) =>
    leadWithAura(Object.keys(by).map(Number), order, (id) => by[id] ?? null);

  // An Arena aura gives nothing here: the SPD one behind it leads.
  const arena = lead({
    1: champ([aura(R.attack, 0.4, { area: "Arena" })]),
    2: champ([aura(R.speed, 0.19)]),
  });
  ok(
    arena.ids.join() === "2,1" && arena.key === R.speed,
    "a working SPD aura leads over an Arena one",
  );
  // The larger of one stat wins.
  const two = lead({ 1: champ([aura(R.speed, 0.15)]), 2: champ([aura(R.speed, 0.24)]) });
  ok(two.leader === 2, "the larger SPD aura leads");
  // ATK/DEF follows what the fielded hit by: two DEF hitters, one ATK.
  const team = {
    1: champ([aura(R.attack, 0.3)], R.attack),
    2: champ([aura(R.defence, 0.3)], R.defence),
    3: champ([], R.defence),
  };
  const dmg = lead(team, [SKILL_STAT_AURA, ...AURA_KEYS.filter((k) => k !== SKILL_STAT_AURA)]);
  ok(dmg.leader === 2 && dmg.key === SKILL_STAT_AURA, "more DEF hitters: the DEF aura leads");
  // HP stands on its own: two HP hitters beat one DEF and one ATK.
  const hp = lead(
    {
      1: champ([aura(R.defence, 0.3)], R.defence),
      2: champ([aura(R.maxHp, 0.3)], R.maxHp),
      3: champ([], R.maxHp),
      4: champ([], R.attack),
    },
    [SKILL_STAT_AURA, ...AURA_KEYS.filter((k) => k !== SKILL_STAT_AURA)],
  );
  ok(hp.leader === 2, "more HP hitters: the HP aura leads");
  // An affinity aura counts by the share it reaches.
  const narrow = lead({
    1: champ([aura(R.accuracy, 100, { element: "Void" })]),
    2: champ([aura(R.accuracy, 60)]),
  });
  ok(narrow.leader === 2, "an aura reaching everyone beats a bigger one reaching nobody");
  // No working aura: the pick order stands.
  const none = lead({ 5: champ([]), 6: champ([aura(R.resistance, 50, { area: "Arena" })]) });
  ok(none.ids.join() === "5,6" && none.leader === null, "no working aura: the order stands");
  // A stored order keeps every key; nothing stored is the default.
  ok(auraOrderOf(undefined).join() === AURA_KEYS.join(), "nothing stored: the default order");
  ok(
    auraOrderOf([R.resistance, "bogus"]).join() ===
      [R.resistance, ...AURA_KEYS.filter((k) => k !== R.resistance)].join(),
    "a stored order keeps its keys first and gains the rest",
  );
}

// The Nightmare zone after the final boss fell, with three bosses of easier
// zones the account cannot beat: each is tried, passed for the run, and the
// walk then heads into the Nightmare zone from its own start.
{
  const fog: Record<string, [string, string]> = {};
  for (const s of forestMap.slots)
    if (s.zone === "FoggyForestExtraHardZone") fog[s.slot] = ["Hidden", "Hidden"];
  const slots = walked({
    ...fog,
    ST2: ["EmptyStage", "Passed"],
    EX7: ["EmptyStage", "Opened"],
    M5: ["SideBoss", "Opened"],
    H3: ["SkullBoss", "Opened"],
    H7: ["MythicalBoss", "Opened"],
  });
  const skip = new Set<number>();
  const tried: string[] = [];
  for (let n = 0; n < 3; n++) {
    const p = nextForestSlot(slots, 30, skip);
    tried.push(forestSlotName(p!.target.slot)!);
    skip.add(p!.slot.slot);
  }
  ok(tried.join() === "M5,H3,H7", `the easier zones' bosses come first: ${tried.join()}`);
  const p = nextForestSlot(slots, 30, skip);
  ok(p && forestSlotName(p.slot.slot) === "EX7", "then the walk enters the Nightmare zone");
}
