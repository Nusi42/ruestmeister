/**
 * A deleted tag leaves the saved filters (`withoutMissingTags`): its id is
 * taken out of each filter's tag set, "no tag" stays, a filter left naming no
 * tag keeps its other parts, and nothing naming a gone tag hands the same
 * document back. Made-up ids.
 */
import { withoutMissingTags, type SavedFilters } from "./filters/savedFilters";
import { NO_TAG } from "./optimizer/model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`savedFilters: ${what}`);
};

const preset = (id: string, state: object) => ({
  id,
  name: id,
  catalog: "gear",
  pinned: false,
  glyph: "",
  state: JSON.stringify(state),
  updated_ms: 1,
});

const doc: SavedFilters = {
  presets: [
    preset("a", { tags: { __set: [1, 2, NO_TAG] } }),
    preset("b", { tags: { __set: [2] }, rank: { __set: [6] } }),
    preset("c", { rank: { __set: [5] } }),
  ],
};

const out = withoutMissingTags(doc, new Set([1]));
const state = (i: number) =>
  JSON.parse(out.presets[i].state) as Record<string, { __set: number[] }>;
ok(
  state(0).tags.__set.join() === `1,${NO_TAG}`,
  "the gone tag leaves, the kept one and no-tag stay",
);
ok(
  !("tags" in state(1)) && state(1).rank.__set[0] === 6,
  "an emptied tag set goes, the rest stays",
);
ok(out.presets[2] === doc.presets[2], "a filter naming no tag is untouched");
ok(withoutMissingTags(doc, new Set([1, 2])) === doc, "nothing gone: the same document");
