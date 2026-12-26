// AN ACCOUNT'S SAVED FILTERS as stored (`FILTERS_FAMILY`): the one loader,
// the one writer, and the cleanup a deleted tag needs. The menu and its
// dialogs are `presets.tsx`; this is the part code outside the UI calls too
// (the agent tools, the tag write path).

import { FILTERS_FAMILY, type FilterPreset } from "../api";
import { arr, num, str } from "../decode";
import { sharedFamily, useSharedFamily } from "../storage";
import { NO_TAG, TAGS_DIM } from "../optimizer/model";

/** The account's saved filters, every collection screen's included — one
 *  flat list, each entry naming the catalog it belongs to. */
export type SavedFilters = { presets: FilterPreset[] };

/** THE loader of the saved filters: an entry that does not read whole is
 *  dropped, nothing stored is an empty list. */
export function decodeSavedFilters(raw: unknown): SavedFilters {
  const presets = arr((raw as { presets?: unknown } | null)?.presets).flatMap(
    (v): FilterPreset[] => {
      const x = (v ?? {}) as Record<string, unknown>;
      if (typeof x.id !== "string" || !x.id) return [];
      return [
        {
          id: x.id,
          name: str(x.name),
          catalog: str(x.catalog),
          pinned: x.pinned === true,
          glyph: str(x.glyph),
          state: typeof x.state === "string" ? x.state : "{}",
          updated_ms: num(x.updated_ms),
        },
      ];
    },
  );
  return { presets };
}

/** One serialized writer per account (`sharedFamily`): a menu click, an
 *  agent tool and a tag save's cleanup may change the list at once. Its
 *  epoch moves on every save, so each mounted list (a page and a picker
 *  dialog may both show one) and every agent tool's change re-reads. */
const store = sharedFamily(FILTERS_FAMILY, decodeSavedFilters);

/** An account's saved filters, read again on every change; null until read. */
export function useSavedFiltersDoc(accountId: string | null): SavedFilters | null {
  return useSharedFamily(store, accountId);
}

/** Changes an account's saved filters as stored now, and tells every list.
 *  A change that hands the same document back saves nothing. Rejects when
 *  the list could not be read or the change not saved. */
export async function changeSavedFilters(
  accountId: string,
  change: (stored: SavedFilters) => SavedFilters,
): Promise<void> {
  await store.change(accountId, change);
}

/** The saved filters with every tag id the account no longer has taken out
 *  of their tag filter ("no tag", `NO_TAG`, stays) — the same document when
 *  none named one. A filter left naming no tag keeps its other parts. */
export function withoutMissingTags(doc: SavedFilters, tagIds: ReadonlySet<number>): SavedFilters {
  let changed = false;
  const presets = doc.presets.map((p) => {
    let state: unknown;
    try {
      state = JSON.parse(p.state);
    } catch {
      return p;
    }
    if (!state || typeof state !== "object" || Array.isArray(state)) return p;
    const rec = state as Record<string, unknown>;
    const set = (rec[TAGS_DIM] as { __set?: unknown } | undefined)?.__set;
    if (!Array.isArray(set)) return p;
    const kept = set.filter((id) => typeof id !== "number" || id === NO_TAG || tagIds.has(id));
    if (kept.length === set.length) return p;
    changed = true;
    const next = { ...rec };
    if (kept.length) next[TAGS_DIM] = { __set: kept };
    else delete next[TAGS_DIM];
    return { ...p, state: JSON.stringify(next) };
  });
  return changed ? { ...doc, presets } : doc;
}

/** After a tag save: the account's saved filters stop naming the tags it no
 *  longer has (`saveTagsToStore` calls it with the account's whole list). */
export function dropMissingTags(accountId: string, tagIds: ReadonlySet<number>): Promise<void> {
  return changeSavedFilters(accountId, (d) => withoutMissingTags(d, tagIds));
}
