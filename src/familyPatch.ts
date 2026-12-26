// WHAT CHANGED in a stored family, as the store applies it
// (`store_patch_family`: the arena log is 39 MB and
// was written whole after every battle). Pure: no api.

/** Top-level fields replaced, and per top-level list the indexes dropped
 *  and the entries appended after. */
export type FamilyPatch = {
  set: Record<string, unknown>;
  lists: Record<string, { drop: number[]; push: unknown[] }>;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** `next` from `prev` as drops and appends, by identity: the entries kept
 *  stay the same objects in the same order, the new ones go at the end.
 *  Null where the change is not that shape (a reorder, an entry replaced
 *  in place). */
function listChange(prev: readonly unknown[], next: readonly unknown[]) {
  const before = new Set(prev);
  const after = new Set(next);
  const drop: number[] = [];
  let j = 0;
  for (let i = 0; i < prev.length; i++) {
    if (j < next.length && prev[i] === next[j]) j++;
    else if (after.has(prev[i])) return null;
    else drop.push(i);
  }
  const push = next.slice(j);
  if (push.some((x) => before.has(x))) return null;
  return { drop, push };
}

/** What changed from `prev` to `next`, two versions of one document where
 *  everything unchanged is the same object; null where only a whole write
 *  says it (no object, or a field gone). */
export function familyPatch(prev: unknown, next: unknown): FamilyPatch | null {
  if (!isObject(prev) || !isObject(next)) return null;
  if (Object.keys(prev).some((k) => !(k in next))) return null;
  const patch: FamilyPatch = { set: {}, lists: {} };
  for (const [k, v] of Object.entries(next)) {
    const old = prev[k];
    if (old === v) continue;
    const change = Array.isArray(old) && Array.isArray(v) ? listChange(old, v) : null;
    if (change) {
      if (change.drop.length || change.push.length) patch.lists[k] = change;
    } else patch.set[k] = v;
  }
  return patch;
}

/** `doc` with `patch` applied — what the store does with it
 *  (`store_patch_family` in Rust); for a reader replaying a family's writes. */
export function applyFamilyPatch<T>(doc: T, patch: FamilyPatch): T {
  const next: Record<string, unknown> = { ...(doc as Record<string, unknown>), ...patch.set };
  for (const [k, { drop, push }] of Object.entries(patch.lists)) {
    const gone = new Set(drop);
    const list = (next[k] as unknown[] | undefined) ?? [];
    next[k] = [...list.filter((_, i) => !gone.has(i)), ...push];
  }
  return next as T;
}
