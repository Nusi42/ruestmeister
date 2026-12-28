// WHICH COPY IS IT? — the one mark that tells copies of a champion apart: a
// fixed number per owned copy, in her name ("Kael II") and, only where no name
// stands beside her portrait, on the portrait (`copyBadge.tsx`).
// The numbers are stored with the account (`copyNumberStore.ts`); this file is
// what every surface reads, and the one spelling of a numbered name.
import { useMemo, useSyncExternalStore } from "react";
import { baseTypeId } from "./heroKind";

/** One copy's mark: her number. */
export type CopyMark = { n: number };
/** Champion id → number, as stored. */
export type CopyNumbers = Readonly<Record<string, number>>;
type Numbered = { id: number; typeId: number; inReserve: boolean };

let marks: ReadonlyMap<number, CopyMark & { base: number }> = new Map();
const listeners = new Set<() => void>();

/** Copies of one kind that are told apart: two or more outside the reserve
 *  vault, whose copies wear no gear and are nobody's pick. By base type. */
export function copiesToTell<C extends Numbered>(champions: readonly C[]): Map<number, C[]> {
  const kinds = new Map<number, C[]>();
  for (const c of champions) {
    if (c.inReserve) continue;
    const base = baseTypeId(c.typeId);
    const kind = kinds.get(base);
    if (kind) kind.push(c);
    else kinds.set(base, [c]);
  }
  for (const [base, copies] of kinds) if (copies.length < 2) kinds.delete(base);
  return kinds;
}

/** What every surface shows from now on: the account's champions with their
 *  stored numbers. No champions = no marks (switched off, no account). */
export function showCopyMarks(champions: readonly Numbered[], numbers: CopyNumbers): void {
  const next = new Map<number, CopyMark & { base: number }>();
  for (const [base, copies] of copiesToTell(champions))
    for (const c of copies) {
      const n = numbers[String(c.id)];
      if (n) next.set(c.id, { n, base });
    }
  // A background sync reads the same account again: nothing to paint.
  if (next.size === marks.size && [...next].every(([id, m]) => sameMark(m, marks.get(id)))) return;
  marks = next;
  for (const l of listeners) l();
}

const sameMark = (a: CopyMark & { base: number }, b?: CopyMark & { base: number }): boolean =>
  a.n === b?.n && a.base === b.base;

type Copy = { id?: number | null; typeId: number };
/** Who wears which mark: `copyMarkOf`, or what `useCopyMarks` gives. */
export type MarkOf = (c: Copy) => CopyMark | null;

/** An owned copy's mark; null for an only copy, a stranger, or switched off. */
export const copyMarkOf: MarkOf = (c) => markIn(marks, c);

function markIn(from: typeof marks, { id, typeId }: Copy): CopyMark | null {
  const m = id == null ? undefined : from.get(id);
  // The kind too: a catalogue row's id is a type id, not a copy's.
  return m && m.base === baseTypeId(typeId) ? m : null;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** `copyMarkOf` for a component: paints again when the marks change, and is
 *  another function then, so what was built with it is built again. READ
 *  THROUGH IT: the React Compiler keeps what a component read from
 *  `copyMarkOf` for as long as its props stay, a changed number or not. */
export function useCopyMarks(): MarkOf {
  const now = useSyncExternalStore(subscribe, () => marks);
  return useMemo(() => (c: Copy) => markIn(now, c), [now]);
}

const ROMAN: readonly [number, string][] = [
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

/** 4 → "IV". */
export function roman(n: number): string {
  let out = "";
  for (const [value, mark] of ROMAN)
    while (n >= value) {
      out += mark;
      n -= value;
    }
  return out;
}

/** "Kael II": the one way a copy is named (no-break space: the number never
 *  wraps away from the name). */
export const copyName = (name: string, n: number | null | undefined): string =>
  n ? `${name}\u00A0${roman(n)}` : name;

/** A champion's name with her copy's number, when she has one. A name that
 *  carries it already stays as it is. A component hands in its `useCopyMarks`. */
export const nameWithCopy = (name: string, c: Copy, markOf: MarkOf = copyMarkOf): string =>
  splitCopy(name)[1] ? name : copyName(name, markOf(c)?.n);

/** What a search finds her by: both her names, as shown with her number. */
export const numberedNames = (c: {
  id?: number;
  typeId?: number;
  name: string | null;
  shortName: string | null;
}): (string | null)[] =>
  [c.name, c.shortName].map((name) =>
    name && c.typeId != null ? nameWithCopy(name, { id: c.id, typeId: c.typeId }) : name,
  );

/** Order by name, copies by NUMBER: as text "Kael IX" comes before "Kael V".
 *  Only `copyName` writes a no-break space before a numeral at the end. */
export function compareNames(a: string, b: string): number {
  const [nameA, copyA] = splitCopy(a);
  const [nameB, copyB] = splitCopy(b);
  return nameA.localeCompare(nameB) || copyA - copyB;
}

function splitCopy(name: string): [string, number] {
  const at = name.lastIndexOf("\u00A0");
  const n = at < 0 ? 0 : fromRoman(name.slice(at + 1));
  return n ? [name.slice(0, at), n] : [name, 0];
}

/** "IV" → 4; 0 for anything `roman` does not write. */
function fromRoman(text: string): number {
  let n = 0;
  let rest = text;
  for (const [value, mark] of ROMAN)
    while (rest.startsWith(mark)) {
      n += value;
      rest = rest.slice(mark.length);
    }
  return rest === "" && roman(n) === text ? n : 0;
}

/** Two copies of one champion by number; 0 where either has none. */
export function compareCopies(a: Copy, b: Copy): number {
  const x = copyMarkOf(a);
  const y = copyMarkOf(b);
  return x && y ? x.n - y.n : 0;
}
