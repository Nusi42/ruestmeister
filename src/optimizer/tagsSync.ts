/**
 * The ONE write path for an account's tags, and the signal every account
 * cache listens to.
 *
 * The overlap this closes: a tag used to be a filter you re-read on arrival,
 * which was fine — until Settings could switch auto-tagging on and the
 * Optimizer, cached since app start, had to press it on the run that finishes a
 * minute later. See `writePath` for the shared machinery.
 */
import { api } from "../api";
import { dropMissingTags } from "../filters/savedFilters";
import type { Tags } from "./model";
import { writePath } from "./writePath";

const path = writePath<Tags>(api.storeSaveTags);

export const pendingTagsFor = path.pendingFor;
/** Saves the account's tags; a tag that is gone is then taken out of its
 *  saved filters too, so no saved filter names a tag that is not there. */
export const saveTagsToStore: typeof path.save = (accountId, tags) => {
  const saved = path.save(accountId, tags);
  void dropMissingTags(accountId, new Set(tags.list.map((t) => t.id))).catch(() => {});
  return saved;
};
export const onTagsSaved = path.onSaved;
