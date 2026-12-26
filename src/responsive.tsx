/**
 * The responsive layout: the width classes and the small hooks the layout
 * reads (`docs/ui-rules.md`). What it DRAWS — `CardBoard`, `RailOrBar`,
 * `Sheet`, `IconPopover` — is design system and lives in `components.tsx`.
 */
import { useLayoutEffect, useState } from "react";
import useMediaQuery from "@mui/material/useMediaQuery";
import { COL_HELD, COL_HELD_NAMELESS, packedTableSx, PINNED_FIRST_COL } from "./theme";

/** Material 3's "expanded" breakpoint (CSS px). */
const EXPANDED = 1600;

/** The width classes (CSS px), Material 3's breakpoints plus "phone". */
export const WIDTH = {
  /** Below: phone — bottom bar, section lists, bottom sheets. */
  phone: 600,
  /** Below: compact — one lane, one section at a time. */
  compact: 640,
  medium: 1200,
  expanded: EXPANDED,
  /** The WINDOW below which the nav is an icon rail. */
  navRail: 1280,
  /** The PAGE width below which a page's side column (the Battle page's Run
   *  card) moves into its toolbar: "expanded" and below. */
  sideColumn: EXPANDED,
  /** What the frame takes beside the page in a window that narrow: the
   *  icon rail (`CONTROLS.layout.railW`) and its edge. */
  frameBesidePage: 60,
  lane: { min: 430, max: 600 },
} as const;

/** Below this window a page with a side column shows one column at a time
 *  (`useWindowShape().narrow`); as a media query, for a style. */
export const NARROW_QUERY = `(max-width:${WIDTH.compact + WIDTH.frameBesidePage - 0.02}px)`;

/** The window's own class, for the frame (nav, app bar). */
export function useWindowShape() {
  const phone = useMediaQuery(`(max-width:${WIDTH.phone - 0.02}px)`);
  const rail = useMediaQuery(`(max-width:${WIDTH.navRail - 0.02}px)`);
  const narrow = useMediaQuery(NARROW_QUERY);
  // The expanded class and up: a page with columns side by side keeps them
  // from here (the Routine page), so one class always scrolls one way.
  const expanded = useMediaQuery(`(min-width:${WIDTH.medium}px)`);
  return {
    phone: phone,
    rail: rail && !phone,
    narrow: narrow,
    expanded,
  };
}

/** A box's own width, kept current. A callback ref, so a late box counts. */
export function useBoxWidth(): [(el: HTMLElement | null) => void, number] {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!box) return;
    const read = () => setW(box.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  return [setBox, w];
}

/** Which card sits in which lane, by the card's KEY (a stable id, never its
 *  place in the list), per lane count. A card the table does not name is
 *  placed by measure. */
export type LaneTable = Partial<Record<number, string[][]>>;

export type BoardSection = {
  id: string;
  title: string;
  keys: string[];
  lanes?: LaneTable;
};

/** One card for `packLanes`: its key, its height, and how many lanes it takes. */
export type PackCard = { key: string; h: number; span: number };

/**
 * Which lane each card goes in, so the band ends as SHORT as it can: every
 * assignment is tried (cards keep their order inside a lane; a card over two
 * lanes starts below the taller of them), the first shortest wins — so a tie
 * keeps the reading order. Past `limit` tries a beam of the `beam` best
 * partial placements is kept instead of all of them.
 */
export function packLanes(
  cards: PackCard[],
  lanes: number,
  gap: number,
  limit = 50_000,
  beam = 400,
) {
  const place = (tally: number[], c: PackCard, at: number) => {
    const top = Math.max(...tally.slice(at, at + c.span));
    const next = [...tally];
    for (let i = at; i < at + c.span; i++) next[i] = top + c.h + gap;
    return next;
  };
  const choices = (c: PackCard) => Math.max(1, lanes - Math.min(c.span, lanes) + 1);
  const tries = cards.reduce((n, c) => n * choices(c), 1);
  const at = new Map<string, number>();
  if (tries > limit) {
    type State = { tally: number[]; pick: number[] };
    let states: State[] = [{ tally: Array.from({ length: lanes }, () => 0), pick: [] }];
    for (const c of cards) {
      const span = Math.min(c.span, lanes);
      const next: State[] = [];
      for (const st of states)
        for (let l = 0; l <= lanes - span; l++)
          next.push({ tally: place(st.tally, { ...c, span }, l), pick: [...st.pick, l] });
      // Shortest first; then the fewer holes; then the reading order.
      const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
      next.sort(
        (x, y) =>
          Math.max(...x.tally) - Math.max(...y.tally) ||
          sum(x.tally) - sum(y.tally) ||
          x.pick.join().localeCompare(y.pick.join()),
      );
      states = next.slice(0, beam);
    }
    cards.forEach((c, i) => at.set(c.key, states[0]!.pick[i] ?? 0));
    return at;
  }
  let bestH = Infinity;
  let bestPick: number[] = [];
  const pick: number[] = [];
  const walk = (i: number, tally: number[]) => {
    const h = Math.max(...tally);
    if (h >= bestH - 0.5) return;
    if (i === cards.length) {
      bestH = h;
      bestPick = [...pick];
      return;
    }
    const c = cards[i]!;
    const span = Math.min(c.span, lanes);
    for (let l = 0; l <= lanes - span; l++) {
      pick.push(l);
      walk(i + 1, place(tally, { ...c, span }, l));
      pick.pop();
    }
  };
  walk(
    0,
    Array.from({ length: lanes }, () => 0),
  );
  cards.forEach((c, i) => at.set(c.key, bestPick[i] ?? 0));
  return at;
}

const headRow = (table: HTMLTableElement) =>
  table.tHead?.rows[table.tHead.rows.length - 1] ?? table.rows[0];

/** Marks every cell with the column it opens (`useColumnPages`). */
function markColumns(table: HTMLTableElement) {
  const n = [...(headRow(table)?.cells ?? [])].reduce((a, c) => a + c.colSpan, 0);
  for (const row of table.rows) {
    let c = 0;
    for (const cell of row.cells) {
      const v = n > 1 && cell.colSpan >= n ? "all" : String(c);
      if (cell.dataset.col !== v) cell.dataset.col = v;
      c += cell.colSpan;
    }
  }
}

/**
 * The pinned column's ground and edge, for any table that scrolls sideways
 * (a `<table>`, or a grid table: `usePinnedEdge`): `--pin-ground` is the
 * first opaque background up the tree (a card's paper, the page's own), so
 * nothing shows through the pinned cells; `data-scrolled` is set while
 * anything has scrolled under them. Returns the scroller and the cleanup.
 */
function watchPinned(table: HTMLElement) {
  let scroller: HTMLElement | null = table.parentElement;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowX))
    scroller = scroller.parentElement;
  for (let p: HTMLElement | null = table; p; p = p.parentElement) {
    const bg = getComputedStyle(p).backgroundColor;
    if (bg !== "rgba(0, 0, 0, 0)" && !bg.startsWith("rgba")) {
      table.style.setProperty("--pin-ground", bg);
      break;
    }
  }
  const edge = () => table.toggleAttribute("data-scrolled", (scroller?.scrollLeft ?? 0) > 0);
  edge();
  scroller?.addEventListener("scroll", edge, { passive: true });
  return { scroller, stop: () => scroller?.removeEventListener("scroll", edge) };
}

/**
 * The pinned column drops its name (`data-name-off` on the table; the name,
 * `data-col-name`, is kept for a screen reader) only where that lets one
 * more whole column into view. `heads`: the header's cells, one a column.
 */
function fitNameOff(table: HTMLElement, scroller: HTMLElement | null, heads: () => Element[]) {
  const cells = heads();
  if (!scroller || cells.length < 2) return;
  const room = scroller.clientWidth;
  const rest = cells.slice(1).map((c) => c.getBoundingClientRect().width);
  const whole = (first: number) => {
    let used = first;
    let n = 0;
    for (const w of rest) {
      if (used + w > room + 0.5) break;
      used += w;
      n++;
    }
    return n;
  };
  table.removeAttribute("data-name-off");
  const named = cells[0]!.getBoundingClientRect().width;
  table.setAttribute("data-name-off", "");
  const bare = cells[0]!.getBoundingClientRect().width;
  if (whole(bare) <= whole(named)) table.removeAttribute("data-name-off");
}

/** `watchPinned` for a table drawn as a CSS grid (the Arena stats tables,
 *  the Shard Tracker): a callback ref for the grid. Its pinned cells take
 *  `var(--pin-ground)` and draw their edge under `[data-scrolled]`; a grid
 *  whose first row is its header and whose names wear `data-col-name` gets
 *  `data-name-off` as `useColumnPages` sets it (the grid's sx draws it). */
export function usePinnedEdge() {
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!grid) return;
    const { scroller, stop } = watchPinned(grid);
    const fit = () => {
      if (grid.querySelector("[data-col-name]"))
        fitNameOff(grid, scroller, () => [...(grid.firstElementChild?.children ?? [])]);
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (scroller) ro.observe(scroller);
    return () => {
      ro.disconnect();
      stop();
    };
  }, [grid]);
  return setGrid;
}

/** The widest each column was, per table layout, for the session. */
const heldColumns = new Map<string, Map<string, number>>();

/**
 * A virtual table's columns only ever GROW (`steadyColumnsSx`): each head cell
 * keeps the widest it was. Told by the browser before it paints, so a narrower
 * window of rows never shows. `layout` names what the widths hold for.
 */
export function useHeldColumns(layout: string) {
  const [table, setTable] = useState<HTMLTableElement | null>(null);
  useLayoutEffect(() => {
    const heads = [...((table && headRow(table)?.cells) ?? [])];
    if (!table || heads.length === 0) return;
    const held = heldColumns.get(layout) ?? new Map<string, number>();
    heldColumns.set(layout, held);
    const put = (cell: HTMLElement, i: number, name: string) => {
      const w = held.get(`${i}${name}`);
      if (w == null) cell.style.removeProperty(name);
      else cell.style.setProperty(name, `${w}px`);
    };
    heads.forEach((cell, i) => {
      put(cell, i, COL_HELD);
      put(cell, i, COL_HELD_NAMELESS);
    });
    const ro = new ResizeObserver((seen) => {
      const nameless = table.hasAttribute("data-name-off");
      for (const { target } of seen) {
        const i = heads.findIndex((h) => h === target);
        const name = i === 0 && nameless ? COL_HELD_NAMELESS : COL_HELD;
        const w = Math.ceil(target.getBoundingClientRect().width);
        if (i < 0 || w <= (held.get(`${i}${name}`) ?? 0)) continue;
        held.set(`${i}${name}`, w);
        put(heads[i]!, i, name);
      }
    });
    heads.forEach((cell) => ro.observe(cell));
    return () => ro.disconnect();
  }, [table, layout]);
  return setTable;
}

/**
 * A table wider than its box SCROLLS SIDEWAYS in its own scroller (the
 * page never does), its first column pinned on the left, opaque, edged once
 * the rest has scrolled under it — never split into column pages, never a
 * row wrapped onto lines of its own (`docs/ui-rules.md`). The pinned column
 * drops its name (`fitNameOff`; the portrait keeps its hover) only where
 * that lets one more whole column into view — measured, both ways,
 * whenever the box or the columns change. Every cell
 * is marked with the column it opens (`data-col`, "all" for a cell across
 * the whole table, a row's opened detail), kept as rows come and go (a
 * virtual list).
 */
export function useColumnPages(
  /** The columns' own widths changed (a compact set): measure anew. */
  widths?: unknown,
) {
  const [boxRef, boxW] = useBoxWidth();
  const [table, setTable] = useState<HTMLTableElement | null>(null);
  useLayoutEffect(() => {
    if (!table) return;
    const mark = () => markColumns(table);
    mark();
    const mo = new MutationObserver(mark);
    mo.observe(table, { childList: true, subtree: true });
    const { scroller, stop } = watchPinned(table);
    // The name goes only where it buys a whole column more.
    const fit = () => fitNameOff(table, scroller, () => [...(headRow(table)?.cells ?? [])]);
    fit();
    const ro = new ResizeObserver(fit);
    if (scroller) ro.observe(scroller);
    return () => {
      mo.disconnect();
      ro.disconnect();
      stop();
    };
  }, [table, boxW, widths]);
  /** The table's sx: packed to its left edge, its first column pinned. */
  const tableSx = { ...packedTableSx(0), ...PINNED_FIRST_COL };
  /** The pin alone, for a table that keeps its own widths. */
  const pinSx = PINNED_FIRST_COL;
  return { onBox: boxRef, onTable: setTable, tableSx, pinSx, width: boxW };
}
