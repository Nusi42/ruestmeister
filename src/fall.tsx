// THE FALL — how a list that is read top down until
// one entry acts is drawn: the plan's skill priorities, the battle goal's rules. A SPINE runs
// down the list's left edge with a mark per entry on it, and no frame stands
// around an entry. On the shown turn the reading falls down the spine until
// one entry acts, and the spine is lit that far; below it the spine stays
// dark. Entries are parted by a solid rule in the gap between them.

import { type ReactNode } from "react";
import Box from "@mui/material/Box";
import { CONTROLS } from "./theme";

/** What the shown turn's fall does at one entry: it reached it (`above`),
 *  and it ran on past it (`below`). */
export type Fall = { above: boolean; below: boolean };

/** The fall down one list: it passes every entry until one acts.
 *  `entered` = the fall reached this list at all; `acts(i)` = entry i is
 *  where it stops. */
export function fallsDown(count: number, entered: boolean, acts: (i: number) => boolean): Fall[] {
  let open = entered;
  return Array.from({ length: count }, (_, i) => {
    const here = acts(i);
    const fall = { above: open, below: open && !here };
    if (here) open = false;
    return fall;
  });
}

/** What the fall did at an entry, as its `data-fall` says it: passed it,
 *  stopped at it, or never came. */
function fallWord(fall: Fall): "passed" | "stopped" | "none" {
  return fall.above ? (fall.below ? "passed" : "stopped") : "none";
}

/**
 * ONE entry of a fallen list: its stretch of the spine in a column of its
 * own, and the entry beside it. `k` = its place among the list's rows (the
 * first draws no rule above it, the last no spine below its mark). `arrive`
 * = the id the entry arrives as (`useArrivals`), the spine growing with it.
 * The entry's mark is drawn from INSIDE the entry (`SpineMark`), so its dot
 * and hover stay the entry's own.
 */
export function FallRow({
  fall,
  markY,
  k,
  count,
  arrive,
  children,
}: {
  fall: Fall;
  /** How far down the entry its mark sits (px). */
  markY: number;
  k: number;
  count: number;
  arrive?: string;
  children: ReactNode;
}) {
  const S = CONTROLS.plans.spine;
  return (
    <Box
      data-fall={fallWord(fall)}
      sx={{ display: "grid", gridTemplateColumns: `${S.w}px minmax(0, 1fr)` }}
    >
      <Spine fall={fall} markY={markY} first={k === 0} last={k === count - 1} />
      <Box
        data-arrive={arrive}
        sx={(theme) => ({
          position: "relative",
          minWidth: 0,
          // Entries are parted by a SOLID rule in the gap between them, from
          // the spine to the edge: a skill priority's own lines
          // are parted by a fainter dashed one, so the entry is the stronger
          // unit. Drawn in the gap, it takes no room.
          ...(k > 0 && {
            "&::before": {
              content: '""',
              position: "absolute",
              left: 0,
              right: 0,
              top: `calc(-0.5 * ${theme.spacing(S.gap)})`,
              borderTop: CONTROLS.hairline,
              borderColor: "divider",
            },
          }),
        })}
      >
        {children}
      </Box>
    </Box>
  );
}

/** An entry's stretch of its list's spine: the line down to its mark and
 *  on from it, each half lit while the fall runs through it. The line
 *  reaches up across the gap to the entry above, so the spine is unbroken;
 *  the last entry's line ends at its mark. */
function Spine({
  fall,
  markY,
  first,
  last,
}: {
  fall: Fall;
  markY: number;
  first: boolean;
  last: boolean;
}) {
  const S = CONTROLS.plans.spine;
  const seg = (lit: boolean) =>
    ({
      position: "absolute",
      left: (S.w - S.line) / 2,
      width: S.line,
      bgcolor: lit ? "primary.main" : "divider",
    }) as const;
  return (
    <Box aria-hidden sx={{ position: "relative" }}>
      <Box
        sx={(theme) => ({
          ...seg(fall.above),
          top: first ? 0 : `calc(-1 * ${theme.spacing(S.gap)})`,
          height: first ? markY : `calc(${markY}px + ${theme.spacing(S.gap)})`,
        })}
      />
      {!last && <Box sx={{ ...seg(fall.below), top: markY, bottom: 0 }} />}
    </Box>
  );
}

/** An entry's mark ON its spine: its truth dot, centred on the line, level
 *  with the entry's head row. Drawn from inside the entry's own cell (the
 *  dot and its hover are the entry's), hung out into the spine's column. */
export function SpineMark({ markY, children }: { markY: number; children: ReactNode }) {
  const S = CONTROLS.plans.spine;
  return (
    <Box
      sx={{
        position: "absolute",
        left: -S.w / 2,
        top: markY,
        transform: "translate(-50%, -50%)",
        display: "flex",
        zIndex: 1,
      }}
    >
      {children}
    </Box>
  );
}

/** An entry's mark while no turn is shown: a plain ring, so the list still
 *  reads as stops on one line. */
export function RestMark() {
  return (
    <Box
      aria-hidden
      sx={{
        width: CONTROLS.plans.dot,
        height: CONTROLS.plans.dot,
        borderRadius: CONTROLS.circle,
        border: CONTROLS.hairline,
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    />
  );
}
