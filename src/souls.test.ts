/**
 * The souls joined to their champions (`soulKinds`, `src/souls.ts`): one
 * kind per champion, one grade per soul held (never folded), highest grade
 * first, with the account's copies of that kind. Made-up ids throughout.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { SoulRow } from "./api";
import {
  awakenedCount,
  copiesByKind,
  orderAfterClick,
  soulKinds,
  spareSouls,
  tickedFaces,
} from "./souls";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`souls: ${what}`);
}

const soul = (baseTypeId: number, grade: number, count: number): SoulRow => ({
  id: 10_000_000 + grade * 100_000 + 40_000 + baseTypeId,
  grade,
  rarity: 4,
  baseTypeId,
  count,
});

// Two copies of kind 1230 (one ascended form 1234), none of kind 4560.
const copies = copiesByKind([
  { id: 1, typeId: 1230, blessingGrade: 0 },
  { id: 2, typeId: 1234, blessingGrade: 3 },
  { id: 3, typeId: 7890, blessingGrade: 0 },
]);
ok(copies.get(1230)?.length === 2, "an ascended form counts as a copy of its kind");

const kinds = soulKinds(
  [soul(1230, 5, 1), soul(1230, 6, 2), soul(4560, 3, 1), soul(7890, 4, 0)],
  copies,
);
ok(kinds.size === 2, "a soul held zero times is no soul");
ok(
  JSON.stringify(kinds.get(1230)?.grades) === "[6,6,5]",
  "every soul its own entry, highest first",
);
ok(kinds.get(1230)?.copies.length === 2, "the kind carries the account's copies");
ok(
  JSON.stringify(kinds.get(1230)?.ids.map((s) => s.grade)) === "[6,5]",
  "one soul id per grade held, highest first",
);
ok(kinds.get(4560)?.copies.length === 0, "a soul of a champion not owned has no copies");
ok(awakenedCount(kinds.get(1230)?.copies ?? []) === 1, "one of the two copies is awakened");

// ── spareSouls: an equal-or-higher soul worn, no copy below it fought lately ─
{
  const DAY = 86_400_000;
  const now = 1_000 * DAY;
  const two = [
    { id: 1, blessingGrade: 5 },
    { id: 2, blessingGrade: 0 },
  ];
  const at = (m: Record<number, number>) => (id: number) => m[id] ?? 0;
  let v = spareSouls([6, 5, 3], two, at({}), now, 90);
  ok(!v[0] && v[1] && v[2], "a soul above the worn one is kept; equal and lower are spare");
  v = spareSouls([5], two, at({ 2: now - 10 * DAY }), now, 90);
  ok(!v[0], "another copy fought lately keeps the soul");
  v = spareSouls([5], two, at({ 1: now - DAY, 2: now - 100 * DAY }), now, 90);
  ok(v[0], "the wearer's own battles do not count, an old other one neither");
  const husks = [
    { id: 1, blessingGrade: 6 },
    { id: 2, blessingGrade: 6 },
    { id: 3, blessingGrade: 0 },
  ];
  v = spareSouls([5], husks, at({ 1: now - DAY, 2: now - DAY }), now, 90);
  ok(v[0], "copies that fought but wear as much cannot use it: spare");
  v = spareSouls([5], husks, at({ 1: now - DAY, 3: now - DAY }), now, 90);
  ok(!v[0], "an unawakened copy that fought lately keeps it");
  // Two souls: the copies in use take the best; a lower one left is spare.
  const fresh = [{ id: 1, blessingGrade: 0 }];
  v = spareSouls([6, 5], fresh, at({ 1: now - DAY }), now, 90);
  ok(!v[0] && v[1], "one copy in use takes the 6, the 5 is spare");
  v = spareSouls([6, 5], [...fresh, { id: 2, blessingGrade: 0 }], at({ 1: now, 2: now }), now, 90);
  ok(!v[0] && !v[1], "two copies in use take both");
  v = spareSouls([6, 5], fresh, at({}), now, 90);
  ok(!v[0] && v[1], "nobody in use: the best is kept for later, the lower goes");
  v = spareSouls([5, 6], fresh, at({ 1: now - DAY }), now, 90);
  ok(!v[1] && v[0], "the order given does not matter");
  v = spareSouls([1], [{ id: 1, blessingGrade: 0 }], at({}), now, 90);
  ok(!v[0], "no copy wears a soul: kept");
  v = spareSouls([1], [], at({}), now, 90);
  ok(!v[0], "no copy at all: kept");
}

// WHICH FACE WEARS THE TICK: the one clicked, among equal souls too.
{
  const grades = [6, 5, 5, 5];
  const faces = (fives: number, order?: number[]) =>
    tickedFaces(grades, (g) => (g === 5 ? fives : 0), order)
      .map(Number)
      .join("");
  ok(faces(1) === "0100", "ticked in the game: from the left");
  const third = orderAfterClick([false, false, false, false], 3);
  ok(faces(0, third) === "0000", "clicked, the game has not answered: none yet");
  ok(faces(1, third) === "0001", "the one clicked");
  const two = orderAfterClick([false, false, false, true], 2);
  ok(faces(1, two) === "0001", "a second click changes nothing before the game answers");
  ok(faces(2, two) === "0011", "then both");
  const off = orderAfterClick([false, false, true, true], 3);
  ok(faces(2, off) === "0011", "unticked, not answered yet: as before");
  ok(faces(1, off) === "0010", "the one clicked loses it, the other keeps it");
  ok(faces(3, third) === "0111", "more ticked in the game fill up from the left");
  ok(faces(1, [9]) === "0100", "a place that is gone is passed over");
}
