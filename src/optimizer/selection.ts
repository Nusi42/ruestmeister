// The selection arithmetic the champion table and the gear grid share: what a
// Ctrl+click, a Shift+click, "invert" and a ticked preset or tag do to a set
// of ids, and where the keyboard's context menu opens.

import type { MenuAt } from "../components";

/** Membership flipped for every id given — ONE body behind the single-row
 *  gesture (Space, Ctrl+click) and "invert", so what toggling means can never
 *  drift between them. */
export function flipIds(prev: ReadonlySet<number>, ids: Iterable<number>): Set<number> {
  const next = new Set(prev);
  for (const id of ids) if (!next.delete(id)) next.add(id);
  return next;
}

/** A named set's members added to the selection, or taken out of it. */
export function withIds(
  prev: ReadonlySet<number>,
  ids: Iterable<number>,
  add: boolean,
): Set<number> {
  const next = new Set(prev);
  for (const id of ids) {
    if (add) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Shift-range: anchor…id in the shown order, replacing what was there — a
 *  shift-click's meaning on every desktop. Null when either end is not shown,
 *  so the caller falls back to a plain gesture. */
export function rangeIds(
  shown: readonly number[],
  indexById: ReadonlyMap<number, number>,
  anchor: number | null,
  id: number,
): Set<number> | null {
  const a = anchor == null ? undefined : indexById.get(anchor);
  const b = indexById.get(id);
  if (a == null || b == null) return null;
  return new Set(shown.slice(Math.min(a, b), Math.max(a, b) + 1));
}

/** Where the menu key opens the cursor row's menu: its middle. Null while the
 *  row is not drawn. */
export function cursorMenuAt(pane: Element | null): MenuAt | null {
  const from = pane?.querySelector('[data-cursor="true"]');
  if (!from) return null;
  const r = from.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, from };
}
