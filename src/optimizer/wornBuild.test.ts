/**
 * The Results table's reference gear: `isSameGear` — when a ranked build IS
 * the gear the champion wears now, or the gear their team saved, so the table
 * marks the build instead of drawing that gear a row of its own, and when a
 * theorycrafted copy of the same pieces is NOT, because its gap is real —
 * what a team's saved gear is there (`savedGearOfMember`) and was when the
 * run started (`savedGearBefore`), and when a run
 * uses damage at all (`usesDamage`), so its column and the Stats tab's skill
 * never contradict each other.
 *
 * Run: `npm run test:unit`.
 */
import {
  defaultSettings,
  isSameGear,
  normalizeSavedRun,
  samePieces,
  savedGearBefore,
  savedGearOfMember,
  usesDamage,
  variantKeyOf,
  type OptimizerSettings,
  type Team,
  type UiPiece,
} from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`wornBuild: ${what}`);
};

const piece = (id: number, level: number, ascendLevel: number) =>
  ({
    id,
    slot: id,
    rank: 6,
    level,
    ascendLevel,
    // One SPD substat with a glyph of 2.
    lines: [{ stat: 3, flat: true, value: 12, glyph: 2, rolls: 1, myth: 0, kind: "sub" }],
    anomalous: [],
  }) as unknown as UiPiece;
const pieces = new Map([
  [1, piece(1, 16, 6)],
  [2, piece(2, 12, 0)],
]);
const plain = defaultSettings();
const worn = [1, 2];
type Build = Parameters<typeof isSameGear>[0];
const build = (over: Partial<Build> = {}): Build => ({
  piece_ids: [2, 1],
  ascends: [null, null],
  shapes: [null, null],
  ...over,
});
const same = (b: Build, ids: number[] = worn, s: OptimizerSettings = plain) =>
  isSameGear(b, ids, pieces, s);

ok(same(build()), "the same pieces as they are, in any order");
ok(same(build({ ascends: [], shapes: [] })), "no per-piece data means no theorycraft");
ok(!same(build({ piece_ids: [1, 3] })), "another piece is another build");
ok(!same(build({ piece_ids: [1] })), "a piece fewer is another build");
ok(!same(build({ ascends: ["1:pct", null] })), "an imagined ascension is not real gear");
ok(
  !same(build({ shapes: [{ level: 16, ascend: 0 }, null] })),
  "a piece scored upgraded past its level is not real gear",
);
ok(
  same(build({ shapes: [null, { level: 16, ascend: 6 }] })),
  "a shape equal to the piece's real state is still real gear",
);
ok(
  !same(build({ piece_ids: [], ascends: [], shapes: [] }), []),
  "an empty build is not the gear of a champion who wears none",
);

// A glyph floor raises glyphs without marking the build.
const floored = (value: number) =>
  ({ ...plain, glyphs: { [variantKeyOf(3, true)]: { value, exact: false } } }) as OptimizerSettings;
ok(!same(build(), worn, floored(5)), "a glyph a floor raised is not real gear");
ok(same(build(), worn, floored(1)), "a floor the real glyph clears changes nothing");

// One gear, several builds: two set alternatives and another blessing found
// the same pieces.
const ranked = [
  { ...build(), setup: 0 },
  { ...build({ piece_ids: [1, 3] }), setup: 0 },
  { ...build(), setup: 1 },
  { ...build({ piece_ids: [1, 2] }), grant: 1 },
];
ok(
  ranked.flatMap((b, i) => (same(b) ? [i] : [])).join() === "0,2,3",
  "every build of the gear counts, whichever alternative found it",
);

ok(samePieces([1, 2], [2, 1]), "one loadout in any order");
ok(!samePieces([1, 2], [1]) && !samePieces([1], [1, 2]), "a piece more or less is another");

// ---- the team's saved gear -------------------------------------------------
const team = (gear: Record<string, number>, kept?: Record<string, unknown>) =>
  ({ name: "Hydra", entries: { "7": { savedAt: 1, gear, pieces: kept } } }) as unknown as Team;
ok(savedGearOfMember(null, 7, pieces) === null, "no team, no saved gear");
ok(savedGearOfMember(team({ "1": 1 }), 8, pieces) === null, "another member's is not theirs");
ok(savedGearOfMember(team({}), 7, pieces) === null, "nothing saved is nothing to compare");
const whole = savedGearOfMember(team({ "1": 1, "2": 2 }), 7, pieces)!;
ok(whole.ids.join() === "1,2" && whole.gone.length === 0, "the saved pieces");
ok(whole.empty.length === 7 && !whole.empty.includes(1), "the slots saved empty");
ok(savedGearOfMember(team({ "1": 1, "2": 99 }), 7, pieces) === null, "a lost piece nobody kept");
const sold = savedGearOfMember(team({ "1": 1, "2": 99 }, { "99": piece(0, 16, 0) }), 7, pieces)!;
ok(sold.gone.length === 1 && sold.gone[0]!.id === 99, "a sold piece counts as last seen");

// ---- the saved gear from before it was saved over ---------------------------
const now = savedGearOfMember(team({ "1": 1, "2": 2 }), 7, pieces);
const before = (gear: Record<string, number>) =>
  savedGearBefore(team({ "1": 1, "2": 2 }), 7, { gear }, pieces, now);
ok(before({ "1": 1 })?.ids.join() === "1", "saved over since: the gear from before");
ok(before({ "2": 2, "1": 1 }) === null, "unchanged since: no row");
ok(savedGearBefore(team({}), 7, undefined, pieces, null) === null, "not kept: no row");
// MIGRATION: a run stored with the gear at its start drops it — the copy
// belongs to the queue entry now (`OptimizerQueue.savedBefore`).
const kept = normalizeSavedRun({ championId: 7, builds: [], savedAtStart: { gear: { "1": 1 } } });
ok(kept != null && !("savedAtStart" in kept), "a run's own start gear is dropped");

// ---- does the run use damage? ----------------------------------------------
const damage = (priority: number, tieBreakers: OptimizerSettings["tieBreakers"] = []) =>
  usesDamage({ damage: { ...plain.damage, priority }, tieBreakers });
ok(!usesDamage(plain), "a fresh setup uses no damage");
ok(damage(1), "a priority uses it");
ok(damage(0, ["ehp", "damage"]), "a tie breaker uses it");
ok(!damage(0, ["ehp", 3]), "other tie breakers don't");
