/**
 * A card of the Farm page, the page's two columns, and the three of the
 * Runs tab. A manual's picture (`src/manualShots/farm.tsx`)
 * lists the cards it draws (`OnlyCardsContext`); the others stay out.
 */
import type { ComponentProps, ReactNode } from "react";
import type { Theme } from "@mui/material/styles";
import { useDraws } from "../arenaLegDialog";
import {
  Card,
  COLUMNS_HOST,
  FILL_COLUMN_END,
  FLEX_FILL,
  RailOrBar,
  SCROLL_COLUMN,
} from "../components";
import { CONTROLS } from "../theme";

/** The container the Runs tab's columns measure (`RUN_COLUMNS`). */
export const RUN_DETAIL_CONTAINER = {
  containerType: "inline-size",
  containerName: "run-detail",
} as const;

/** The columns wrapped onto rows: one box scrolls them all, so no column
 *  scrolls inside it and every card keeps its whole height (`docs/ui-rules.md`,
 *  "One vertical scrollbar in a stack"). */
const WRAPPED = {
  gridAutoRows: "auto",
  alignItems: "start",
  // Doubled and tripled: over the columns' and the cards' own rules.
  "&& > *": { overflowY: "visible", minHeight: "auto" },
  "&&& > * > *": { minHeight: "auto", flex: "none" },
} as const;

/** Narrower than `n` columns side by side, at a card's `cardGrid.minW`. */
const below = (n: number) =>
  `@container run-detail (max-width: ${
    n * CONTROLS.cardGrid.minW + (n - 1) * CONTROLS.layout.boardGap - 0.02
  }px)`;

/** The three columns of the Runs tab, the same for every run
 *  so no card moves: as many side by side as fit at a card's `cardGrid.minW`,
 *  wrapping in reading order. Side by side, each row is the box's whole
 *  height, so the columns fill the space they are given and each scrolls on
 *  its own; wrapped, the box scrolls them as one (`WRAPPED`). `data-cols`:
 *  how many columns the run draws. */
export const RUN_COLUMNS = {
  display: "grid",
  gridTemplateColumns: `repeat(auto-fit, minmax(${CONTROLS.cardGrid.minW}px, 1fr))`,
  // A row is the box's height less the page's gap under it: the box
  // reaches into the gap for its scrollbar (`SCROLL_END`), its
  // columns and their cards stop above it.
  gridAutoRows: "calc(100% - var(--rm-end, 0px))",
  gap: (th: Theme) => th.spacing(CONTROLS.gap.section),
  [below(3)]: { '&[data-cols="3"]': WRAPPED },
  [below(2)]: WRAPPED,
} as const;

/** One column: its cards keep their content height, and the column scrolls
 *  only where they do not fit. */
export const RUN_COLUMN = {
  ...SCROLL_COLUMN,
  display: "flex",
  flexDirection: "column",
  gap: (th: Theme) => th.spacing(CONTROLS.gap.section),
} as const;

/** The last card of a column takes what the others leave (a `fill` card in
 *  it, as the Food tab's Food now), down to its floor. */
export const LAST_CARD = {
  ...FLEX_FILL,
  minHeight: CONTROLS.slots.farmHistoryLastMinH,
  display: "flex",
  flexDirection: "column",
} as const;

/** A last card at its whole height under other cards: the column scrolls,
 *  never the card too (one scrollbar is enough). Alone in its column it
 *  fills the column and scrolls its body under its head (`docs/ui-rules.md`,
 *  "A card alone in its column"). */
export const WHOLE_CARD = {
  ...LAST_CARD,
  minHeight: "auto",
  "&:only-child": { minHeight: 0 },
} as const;

/** The body of a last card: it scrolls inside the card. */
export const CARD_SCROLL = { ...FLEX_FILL, ...SCROLL_COLUMN, alignContent: "start" } as const;

export function FarmCard({
  heading,
  ...props
}: Omit<ComponentProps<typeof Card>, "title"> & { heading: string }) {
  const draws = useDraws();
  return draws(heading) ? <Card {...props} title={heading} /> : null;
}

/** The cards on the left and a rail on the right, as the Battle page keeps
 *  its Run card: the Farm tab's The run card, the Food tab's Food now. It
 *  fills the tab's height, so neither the tab nor the page scrolls; each
 *  column on the left (a `CardGrid` with `columns`, or a row of
 *  `ScrollColumn`s: `COLUMNS_HOST`) scrolls on its own only
 *  where its cards do not fit, one lane scrolls as one, and the rail never
 *  moves with them (`docs/ui-rules.md`, "One vertical scrollbar in a stack").
 *  `hideMain` / `hideRail`: a manual's picture draws no card on that side. */
export function FarmRail(props: {
  main: ReactNode;
  rail: ReactNode;
  hideMain?: boolean;
  hideRail?: boolean;
  /** What the rail shows as a bar when narrow. */
  bar?: ReactNode;
}) {
  return (
    <RailOrBar
      main={props.main}
      rail={props.rail}
      bar={props.bar}
      railWidth={CONTROLS.battleRail}
      mainSx={{ ...SCROLL_COLUMN, ...COLUMNS_HOST }}
      railSx={{ ...SCROLL_COLUMN, ...FILL_COLUMN_END }}
      hideMain={props.hideMain}
      hideRail={props.hideRail}
    />
  );
}
