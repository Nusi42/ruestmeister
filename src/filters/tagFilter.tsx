// The tag filter's shared vocabulary — the champion and gear catalogs both
// narrow by tags carried, and they must read the same: the same colour-dot
// options, the same "no tag" entry, the same chip.

import { useEffect } from "react";
import { ColorDot } from "../components";
import type { TranslateFn } from "../i18n";
import { NO_TAG, type Tag, type Tags, tagOf } from "../optimizer/model";
import type { FilterDim } from "./core";
import type { Option, StatDemand } from "./controls";

/** Whether a subject carrying `carried` answers a chosen set — an
 *  untagged one answers "No tag". The one test every tag dimension runs. */
export function tagsHit(carried: readonly { id: number }[], chosen: ReadonlySet<number>): boolean {
  return carried.length === 0 ? chosen.has(NO_TAG) : carried.some((s) => chosen.has(s.id));
}

/** One toggle per USED tag (color dot + name), then "No tag". */
export function tagOptions(used: readonly Tag[], t: TranslateFn): Option<number>[] {
  return [
    ...used.map((s) => ({
      value: s.id,
      label: (
        <>
          <ColorDot color={s.color} />
          {s.label}
        </>
      ),
    })),
    { value: NO_TAG, label: t("filter.tags.none"), tip: t("filter.tags.noneTip") },
  ];
}

/**
 * Drops from the active tag filter every id the toggles no longer OFFER
 * — a tag that was hidden, deleted, or lifted off the last subject here.
 *
 * A selection is not a tag: with its toggle gone from the bar, a retained
 * id filters against rows whose tags are already stripped, leaving an
 * empty collection the user can neither see the cause of nor switch back off.
 * Every tag-filtered surface needs this, so it
 * lives beside the vocabulary rather than in one host: the roster, the gear
 * grid and the pool inspector all call it.
 */
export function usePruneTagFilter<Row, Ctx, V extends Set<number> | StatDemand<number>>(
  dim: FilterDim<Row, V, Ctx>,
  offered: readonly Tag[],
  get: <W>(d: FilterDim<Row, W, Ctx>) => W,
  set: <W>(d: FilterDim<Row, W, Ctx>, next: W) => void,
  /** The collection the toggles were derived from. While it is empty the
   *  store has not answered yet, and "nothing is offered" is not an answer —
   *  a retained selection must survive the load, not be cleared by it. */
  rows: readonly Row[],
) {
  const value = get(dim);
  const loaded = rows.length > 0;
  useEffect(() => {
    if (!loaded) return;
    const ids = new Set(offered.map((s) => s.id));
    // NO_TAG is always offered, so only real tag ids are checked.
    const stale = (v: Set<number>) => [...v].some((id) => id !== NO_TAG && !ids.has(id));
    const kept = (v: Set<number>) => new Set([...v].filter((id) => id === NO_TAG || ids.has(id)));
    const demand: StatDemand<number> | null = value instanceof Set ? null : value;
    if (demand ? !stale(demand.must) && !stale(demand.not) : !stale(value as Set<number>)) return;
    // Not data flowing up: the filter set OWNS this value (it is retained
    // across mounts), and this writes back into it. Deriving it during render
    // instead would silently re-add the stale id the moment the tag is
    // unhidden — the user's selection has to be genuinely edited, once.
    set(
      dim,
      (demand
        ? { ...demand, must: kept(demand.must), not: kept(demand.not) }
        : kept(value as Set<number>)) as V,
    );
  }, [dim, offered, value, set, loaded]);
}

/** The chip text for a chosen set of tag ids, in list order. */
export function tagChip(v: Set<number>, tags: Tags, t: TranslateFn): string {
  const names = tags.list.filter((s) => v.has(s.id)).map((s) => s.label);
  if (v.has(NO_TAG)) names.push(t("filter.tags.noneChip"));
  // A chosen tag that has since been deleted still reads as something.
  for (const id of v)
    if (id !== NO_TAG && tagOf(tags, id) == null) names.push(t("tag.unnamed", { n: id + 1 }));
  return names.join(" · ");
}
