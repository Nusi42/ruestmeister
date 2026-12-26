/**
 * THE ROWS A FIXED-PITCH LIST DRAWS — `[start, end)`, the ones the viewport
 * covers plus `overscan` either side, clamped to the list.
 *
 * Said once: the champion table, its card grid and the pick lists each typed
 * this pair out, and a window whose two ends are rounded differently in one
 * copy is a row that goes missing at exactly one scroll offset.
 *
 * Only for rows of ONE height. A list whose rows differ (the Teams page's
 * cards, the gear vault's headed sections) sums its own offsets.
 */
export function windowRange(
  top: number,
  viewH: number,
  pitch: number,
  count: number,
  overscan: number,
): [start: number, end: number] {
  return [
    Math.max(0, Math.floor(top / pitch) - overscan),
    Math.min(count, Math.ceil((top + viewH) / pitch) + overscan),
  ];
}
