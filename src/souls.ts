// The souls the account holds, joined to the champions they belong to — what
// the Index page's Souls view lists (one line per champion) and what the
// `account.souls` tool reports. A soul belongs to a champion KIND (her base
// type id), and every copy of that kind on the account is a candidate for it.
import type { SoulRow } from "./api";
import gameSurface from "./gameSurface";
import { baseTypeId } from "./heroKind";
import { DAY_MS } from "./timeUnits";

/** One champion kind on the Souls view: one grade per soul held, highest
 *  first and never folded (two 6★ souls are two entries), and the account's
 *  copies of her. */
export type SoulKind<C> = {
  grades: number[];
  /** Each grade held, highest first, with the game's soul type id — what
   *  the Soul Collection's slots carry. */
  ids: { grade: number; id: number }[];
  copies: C[];
};

/** The account's copies grouped by kind (base type id). */
export function copiesByKind<C extends { typeId: number }>(
  champions: readonly C[],
): Map<number, C[]> {
  const out = new Map<number, C[]>();
  for (const c of champions) {
    const kind = baseTypeId(c.typeId);
    const list = out.get(kind);
    if (list) list.push(c);
    else out.set(kind, [c]);
  }
  return out;
}

/** Every kind the account holds a soul for, with its souls and copies. */
export function soulKinds<C>(
  souls: readonly SoulRow[],
  copies: ReadonlyMap<number, readonly C[]>,
): Map<number, SoulKind<C>> {
  const out = new Map<number, SoulKind<C>>();
  for (const s of souls) {
    if (s.count <= 0) continue;
    const kind = out.get(s.baseTypeId) ?? {
      grades: [],
      ids: [],
      copies: [...(copies.get(s.baseTypeId) ?? [])],
    };
    for (let i = 0; i < s.count; i++) kind.grades.push(s.grade);
    kind.ids.push({ grade: s.grade, id: s.id });
    out.set(s.baseTypeId, kind);
  }
  for (const kind of out.values()) {
    kind.grades.sort((a, b) => b - a);
    kind.ids.sort((a, b) => b.grade - a.grade);
  }
  return out;
}

/** The most stars a soul has: a champion's top rank (SSOT
 *  `heroType.maxGrade`, the bound the backend's soul-id decode keeps too). */
export const SOUL_MAX_GRADE: number = gameSurface.staticData.heroType.maxGrade;
/** The grades a soul can hold, 1★ up to `SOUL_MAX_GRADE`. */
export const SOUL_GRADES: readonly number[] = Array.from(
  { length: SOUL_MAX_GRADE },
  (_, i) => i + 1,
);

/** Which souls of a kind are probably not worth keeping, one verdict per
 *  entry of `grades`. A soul awakens one copy up to
 *  its grade. The copies in use — in a recorded battle within `days`, the
 *  same record as the champion list's "Last used" — each take the best soul
 *  that lifts them, best souls first. A soul no such copy takes is spare
 *  when something covers its grade already: a copy wears as much, or a
 *  better soul is kept beside it. So the best soul stays for a later build,
 *  and a lower one beside it goes. `lastMs` reads a copy's last battle
 *  (0 = never). */
export function spareSouls(
  grades: readonly number[],
  copies: readonly { id: number; blessingGrade: number }[],
  lastMs: (copyId: number) => number,
  nowMs: number,
  days: number,
): boolean[] {
  const cutoff = nowMs - days * DAY_MS;
  // Highest-ranked first among those a soul lifts: the lower ones are kept
  // for the lower souls.
  const free = copies
    .filter((c) => lastMs(c.id) > cutoff)
    .map((c) => c.blessingGrade)
    .sort((a, b) => b - a);
  const order = grades.map((g, i) => ({ g, i })).sort((a, b) => b.g - a.g);
  const spare = grades.map(() => false);
  order.forEach(({ g, i }, rank) => {
    const taker = free.findIndex((w) => w < g);
    if (taker >= 0) return void free.splice(taker, 1);
    spare[i] = rank > 0 || copies.some((w) => w.blessingGrade >= g);
  });
  return spare;
}

/** How many of her copies wear a soul already. */
export function awakenedCount(copies: readonly { blessingGrade: number }[]): number {
  return copies.filter((c) => c.blessingGrade > 0).length;
}

/** Which of a line's souls wear the tick. The game says how many of a grade
 *  are ticked, never which: souls of one grade are the same to it. So `order`
 *  (places in `grades`, the user's own ticks first) picks the faces, and the
 *  rest fill up from the left. */
export function tickedFaces(
  grades: readonly number[],
  countOf: (grade: number) => number,
  order: readonly number[] = [],
): boolean[] {
  const shown = grades.map(() => false);
  const left = new Map(grades.map((g) => [g, countOf(g)]));
  for (const i of [...order, ...grades.keys()]) {
    const g = grades[i];
    const n = g == null ? 0 : (left.get(g) ?? 0);
    if (n <= 0 || shown[i]) continue;
    shown[i] = true;
    left.set(g!, n - 1);
  }
  return shown;
}

/** The order after a click on face `i`: the others that wear the tick keep it,
 *  and she is the next to get it, or the first to lose it. */
export const orderAfterClick = (shown: readonly boolean[], i: number): number[] => [
  ...shown.flatMap((on, k) => (on && k !== i ? [k] : [])),
  i,
];
