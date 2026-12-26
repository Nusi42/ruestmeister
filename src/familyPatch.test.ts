/**
 * A stored family's change as a patch (`src/familyPatch.ts`): drops and
 * appends by identity, a field replaced, and what falls back to a whole write.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { applyFamilyPatch, familyPatch } from "./familyPatch";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`familyPatch: ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const [b1, b2, b3] = [{ id: 1 }, { id: 2 }, { id: 3 }];
const prev = { battles: [b1, b2, b3], avoided: [], gems: 1 };

// A battle logged: one dropped in the middle, one appended, a field set.
const b4 = { id: 4 };
const next = { ...prev, battles: [b1, b3, b4], gems: 2 };
ok(
  same(familyPatch(prev, next), {
    set: { gems: 2 },
    lists: { battles: { drop: [1], push: [b4] } },
  }),
  "a drop, an append and a field",
);

// Nothing changed: an empty patch.
ok(same(familyPatch(prev, { ...prev }), { set: {}, lists: {} }), "no change");

// A reorder is no drop-and-append: the list is set whole.
const swapped = familyPatch(prev, { ...prev, battles: [b2, b1, b3] });
ok(same(swapped?.set.battles, [b2, b1, b3]) && !swapped?.lists.battles, "a reorder");

// An entry replaced in place: dropped and appended, never the same index.
const b2x = { id: 2, won: true };
ok(
  same(familyPatch(prev, { ...prev, battles: [b1, b2x, b3] })?.set.battles, [b1, b2x, b3]),
  "a replacement is set whole",
);

// A field gone, or no object: only a whole write says it.
ok(familyPatch(prev, { battles: prev.battles, gems: 1 }) === null, "a field gone");
ok(familyPatch(null, next) === null, "nothing before");

// Replaying a patch gives the document back.
const p = familyPatch(prev, next)!;
ok(same(applyFamilyPatch(prev, p), next), "replayed");

console.log("familyPatch: ok");
