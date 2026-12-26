// The boards' shared drag-and-drop feel (plan tree, fight rules, team
// editor — three DndContexts inside one editor since the three-face merge).
// One definition, so tuning the threshold or the drop policy never fixes one
// face and misses the other two.

import { createElement, memo, useCallback, useEffect, type FunctionComponent } from "react";
import {
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type AutoScrollOptions,
  type CollisionDetection,
  type Modifier,
  type SensorDescriptor,
  type UseDroppableArguments,
} from "@dnd-kit/core";
import { useSortable, type UseSortableArguments } from "@dnd-kit/sortable";
import { CONTROLS } from "./theme";

/** What a drop zone's body is handed: where to attach the zone, and whether
 *  the thing in flight is over it now. */
export type DropProps = { dropRef: (el: HTMLElement | null) => void; dropOver: boolean };

/**
 * A DROP ZONE WHOSE BODY IS NOT REDRAWN ON EVERY MOVE (a drag in the
 * Battle plan tab crawled). dnd-kit re-renders
 * every component that calls `useDroppable` each time the zone under the
 * pointer changes, and a skill priority row, a condition's chips or a target chip
 * draws its whole subtree — so every seam the pointer crossed redrew the
 * plan. The hook lives in a thin shell here; the body gets only the ref
 * (stable) and `dropOver`, memoized. Nothing above it renders during a
 * drag, so every body but the one or two whose `dropOver` flipped is
 * skipped.
 */
export function droppable<P extends object>(
  zone: (p: P) => UseDroppableArguments,
  body: FunctionComponent<P & DropProps>,
): FunctionComponent<P> {
  const Body = memo(body);
  return (p: P) => {
    const { setNodeRef, isOver } = useDroppable(zone(p));
    return createElement(Body, { ...p, dropRef: setNodeRef, dropOver: isOver } as P & DropProps);
  };
}

/** The drop data of THE bin — the "drop here to delete" bar (`DropBin`). */
export const BIN_DROP = { zone: "bin" } as const;

/** Is this drop target THE bin? A drag's `over` (null off every target), or
 *  a droppable container — the one test every board's drop handler asks. */
export const isBin = (c: { data: { current?: Record<string, unknown> } } | null | undefined) =>
  c?.data.current?.zone === BIN_DROP.zone;

/**
 * THE BIN WINS, AND ONLY UNDER THE POINTER (a
 * champion let go on the remove bar was MOVED — the slot under the bar won).
 * The bar floats over the page, so whatever lies beneath it is a target too;
 * here the bar answers first, and nothing else is asked while the pointer is
 * on it. Off it, the bar is not a candidate at all: a near miss by a ghost's
 * rectangle never deletes. Every board with a bin wraps its own detection.
 */
export function binFirst(detect: CollisionDetection): CollisionDetection {
  return (args) => {
    // The bar is FIXED to the window, so it is hit-tested against its live
    // box and the live pointer. dnd-kit's own rects and pointer are shifted
    // by how far the page scrolled since the drag began, and a fixed bar does
    // not move with it: once auto-scroll had run, the pointer on the bar read
    // as somewhere else and the drop fell through.
    const at = livePointer ?? args.pointerCoordinates;
    for (const c of args.droppableContainers.filter(isBin)) {
      const box = c.node.current?.getBoundingClientRect();
      const on =
        at && box && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
      if (on) return [{ id: c.id, data: { droppableContainer: c, value: 0 } }];
    }
    return detect({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => !isBin(c)),
    });
  };
}

/** THE drop rule of a sortable list with a ghost (`DragGhost`): the bin
 *  first, then the row under the POINTER, then the nearest row. The ghost
 *  is a small badge, not the row — measured by it, `closestCenter` alone
 *  named a row the user was not pointing at. */
export const SORTABLE_COLLISION = binFirst((args) => {
  const under = pointerWithin(args);
  return under.length ? under : closestCenter(args);
});

/** The pointer in window coordinates, while a `DropBin` is up. */
let livePointer: { x: number; y: number } | null = null;

/** Keeps `livePointer` current — mounted by `DropBin` for as long as it shows. */
export function useLivePointer(): void {
  useEffect(() => {
    const move = (e: PointerEvent) => {
      livePointer = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("pointermove", move, true);
    return () => {
      window.removeEventListener("pointermove", move, true);
      livePointer = null;
    };
  }, []);
}

/** The bar's own element while it shows (`DropBin` binds it). */
let binNode: HTMLElement | null = null;
export function bindBinNode(el: HTMLElement | null): void {
  binNode = el;
}

/** The pointer is ON the bar or heading for it: within its width and no
 *  more than one bar's height above it. */
function nearBin(): boolean {
  const box = binNode?.getBoundingClientRect();
  const at = livePointer;
  if (!box || !at) return false;
  return at.x >= box.left && at.x <= box.right && at.y >= box.top - box.height;
}

/** Auto-scroll that holds still around the bin: the bar sits at the window's
 *  foot, inside the band where a drag scrolls the page, and a list sliding
 *  under a held champion took the drop away from the bar.
 *  Near the bar the page stays put; along the rest of the foot
 *  it scrolls as before. A static option: dnd-kit asks `canScroll` on every
 *  scroll tick, so no React state changes while a drag moves — a state on a
 *  page this size re-rendered all of it on every move. */
export function binAutoScroll(base: AutoScrollOptions = {}): AutoScrollOptions {
  return { ...base, canScroll: () => !nearBin() };
}

/**
 * Where a condition TERM in flight would land: the gap of a rail NEAREST the
 * pointer, by height. The gaps are thin bands on the seams between one-line
 * rows, and a nested rail's first and last seams sit a pill's height from its
 * parent's — "whatever is under the pointer" left dead strips between them
 * and two answers where they met. Nearest has neither; a tie (the pointer
 * dead centre between two seams) goes to the INNER rail, the narrower band.
 * Only while the pointer is over the band's own span and within a row of it:
 * a term let go anywhere else goes back where it was.
 */
const termCollision: CollisionDetection = ({
  droppableContainers,
  droppableRects,
  pointerCoordinates,
}) => {
  if (!pointerCoordinates) return [];
  const { x, y } = pointerCoordinates;
  const reach = CONTROLS.plans.condRail.term;
  const hits = droppableContainers.flatMap((c) => {
    const rect = droppableRects.get(c.id);
    if (c.data.current?.zone !== "termGap" || !rect) return [];
    const off = Math.abs(rect.top + rect.height / 2 - y);
    if (x < rect.left || x > rect.right || off > reach) return [];
    return [{ id: c.id, data: { droppableContainer: c, value: off, width: rect.width } }];
  });
  return hits.sort((a, b) =>
    Math.abs(a.data.value - b.data.value) < 1
      ? a.data.width - b.data.width
      : a.data.value - b.data.value,
  );
};

/** A droppable under the pointer wins; otherwise the nearest overlapping zone
 *  (a drop just past the last slot still lands on the strip). A condition
 *  term answers to its own rule (`termCollision`); away from every gap, a
 *  cast's target chip under the pointer takes it as the target's IF, and
 *  else the skill priority row under it as its own IF line. The bin (`DropBin`) comes
 *  first (`binFirst`). */
export const boardCollision: CollisionDetection = binFirst((args) => {
  if (args.active.data.current?.kind === "term") {
    const gaps = termCollision(args);
    if (gaps.length) return gaps;
    const under = (keep: (d: Record<string, unknown> | undefined) => boolean) =>
      pointerWithin({
        ...args,
        droppableContainers: args.droppableContainers.filter((c) => keep(c.data.current)),
      });
    // The chip sits inside its skill priority's row: it answers first.
    const chips = under((d) => d?.zone === "chip" && d.accept === "target");
    return chips.length ? chips : under((d) => d?.zone === "step");
  }
  const within = pointerWithin(args);
  return within.length ? within : rectIntersection(args);
});

/** Board drag feel: the pointer travels before a drag starts, so clicks stay
 *  clicks. */
export function useBoardDnd() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: CONTROLS.plans.insert * 2 } }),
    useSensor(KeyboardSensor),
  );
}

/**
 * A SORTABLE BOX PICKED UP BY THE POINTER, anywhere on it, whose own buttons
 * keep their keys. The hosts' sensors include the keyboard's, and with no
 * activator node dnd-kit starts a keyboard drag on Enter or Space pressed
 * ANYWHERE inside the listening box — and cancels the key, so a focused
 * switch or chip inside never got its press. The box is its own activator
 * here: it is never focused, so the keyboard drag never starts, and a key
 * stays with the control that has focus. The pointer sensor does not ask
 * for the activator, so a drag still starts anywhere on the box.
 */
export function usePointerSortable(args: UseSortableArguments) {
  const sortable = useSortable(args);
  const { setNodeRef, setActivatorNodeRef } = sortable;
  const ref = useCallback(
    (el: HTMLElement | null) => {
      setNodeRef(el);
      setActivatorNodeRef(el);
    },
    [setNodeRef, setActivatorNodeRef],
  );
  return { ...sortable, setNodeRef: ref };
}

/** NO WAY TO START A DRAG — a board that never takes one (the manual's
 *  examples). A frozen empty list: dnd-kit only reads it. A board that is
 *  LOCKED only sometimes takes `lockedSensors` instead. */
export const NO_SENSORS: never[] = [];

/** A sensor that never starts a drag: no activator listens. */
const DEAD_SENSOR = {
  sensor: class {
    static activators = [];
  },
  options: {},
} as unknown as SensorDescriptor<object>;

/** A LOCKED board's sensors: nothing on it can be picked up, where the drop
 *  was otherwise refused only after the drag. As many as it has unlocked, each
 *  dead — dnd-kit hands the list to an effect's dependencies, and a list that
 *  changed length as the team was locked or unlocked made React warn ("The
 *  final argument passed to useEffect changed size between renders"). */
export function lockedSensors(
  sensors: SensorDescriptor<object>[],
  locked: boolean,
): SensorDescriptor<object>[] {
  return locked ? sensors.map(() => DEAD_SENSOR) : sensors;
}

/** A RAIL row moves up and down only, and never past the pane it scrolls
 *  in. A row that followed the pointer sideways or
 *  below the pane's end grew the pane's content, a scrollbar appeared,
 *  every row narrowed to make room, and dnd-kit re-measured the rows
 *  mid-drag with their sort shifts baked in — so the drop read the wrong
 *  row, and pulling a team onto its neighbour above "never worked". The
 *  nearest scrollable ancestor is the pane; a rail without one is unclamped. */
export const railModifiers: Modifier[] = [
  ({ transform, draggingNodeRect: row, scrollableAncestorRects: [pane] }) => {
    let y = transform.y;
    if (row && pane) {
      if (row.top + y < pane.top) y = pane.top - row.top;
      else if (row.bottom + y > pane.bottom) y = pane.bottom - row.bottom;
    }
    return { ...transform, x: 0, y };
  },
];

/** A one-line STRIP (the Optimizer's team bar) scrolls sideways only (a chip
 *  pulled below the strip stretched its scroller and auto-scroll slid every
 *  chip out of sight). The chip itself only
 *  slides along the strip; its ghost (`DragGhost`) is what travels. */
export const STRIP_AUTOSCROLL: AutoScrollOptions = { threshold: { x: 0.2, y: 0 } };

/** The boards' auto-scroll: the default, held still near the bin. */
export const BOARD_AUTOSCROLL = binAutoScroll();
