// THE MOVES CARD — one card, drawn in two places: the
// Battle page's move list and the Battle plan tab's "how would this plan
// play from here?" are the same object. The frame, the heading with its
// stats fold, the play / stop button and the column the list scrolls in live
// HERE; a host passes what only it knows — its stats, its list — and owns
// none of the look. The play-ahead
// itself is not a host's either: both read the one store
// (src/playAheadStore.ts).
//
// THE CARD IS AS WIDE AS A ROW OF ITS LIST (`CONTROLS.moves.w`), so the head
// is laid out to fit that: the play-ahead controls ride the heading row.

import { type KeyboardEventHandler, type ReactNode, type Ref } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import InsightsRounded from "@mui/icons-material/InsightsRounded";
import TableChartRounded from "@mui/icons-material/TableChartRounded";
import PsychologyRounded from "@mui/icons-material/PsychologyRounded";
import SwapVertRounded from "@mui/icons-material/SwapVertRounded";
import { useAheadEta } from "./aheadReach";
import { api } from "./api";
import { ChoiceChip } from "./choiceChip";
import {
  AheadMark,
  ArmedTile,
  cardScrollEnd,
  FlagTile,
  FRAMED,
  IconLabel,
  PressSpinner,
  useControlMenus,
  TruncatedText,
  type ControlMenuRow,
  spanLabel,
} from "./components";
import { useT } from "./i18n";
import type { MoveFilter } from "./moveFilter";
import { manualMark } from "./pageManual";
import { CONTROLS, UNCAPPED_H } from "./theme";
import { MenuIcon } from "./menuIcons";

const glyph = { fontSize: CONTROLS.actionGlyph };

export type MovesCardProps = {
  /** Folded to the narrow rail (the Battle page's): the heading row keeps
   *  the fold, play / stop and the order — the list under it still shows the
   *  moves played ahead. */
  rail?: { on: boolean; onToggle: () => void };
  stats: { open: boolean; onToggle: () => void; body: ReactNode };
  /** The pace graph's fold, right of the stats tile;
   *  absent where the host draws none. */
  graph?: { open: boolean; onToggle: () => void; body: ReactNode };
  /** The list's filter (`useMoveFilter`), left of play-ahead. */
  filter?: MoveFilter["chip"];
  /** The list's order, where the host lists landed moves. */
  order?: { newestFirst: boolean; onToggle: () => void };
  /** The play-ahead row; absent = the card only lists (no battle to play). */
  ahead?: {
    /** Whether the moves that follow play on their own after each turn. */
    each?: { on: boolean; set: (on: boolean) => void };
    /** An ask is at work, to this reach: the spinner's hover counts it
     *  down (`StopPress`). */
    busy: { reach: number } | null;
    /** A press on Go, before `each` is switched on: the host continues a
     *  stopped play-ahead that still stands, or brings the live battle
     *  back on screen. A fresh play-ahead is `each`'s to ask. */
    onPlay: () => void;
    /** Play CONTINUES a stopped play-ahead that still stands, and says so. */
    continues?: boolean;
    /** What Go does, where it is more than playing ahead (it brings the
     *  live battle back first); absent = the usual words. */
    goDetail?: string;
    /** Why play is dead, said in its hover. ONLY for what no press can
     *  change: no battle in progress, a team playing that plays ahead
     *  itself. A view the host can leave is `goDetail`, never this. */
    locked?: string;
  };
  /** BEST plays the rest of the battle (`src/bestDrive.ts`): the brain
   *  beside play-ahead. Its right-click picks what BEST aims for. */
  best?: {
    on: boolean;
    /** What a click does now, or why it cannot. */
    detail: string;
    /** Why it is dead; absent = a click works. */
    locked?: string;
    onClick: () => void;
    aims: { title: string; rows: ControlMenuRow[] };
  };
  /** A line under the head (the plan was edited since, …). */
  note?: ReactNode;
  children: ReactNode;
  paneRef?: Ref<HTMLDivElement>;
  paneLabel?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  /** The focus ring's flavour and the host's own sizing. */
  sx?: object;
};

/** The play-ahead press is a SQUARE (with words it
 *  ellipsed the card's own title and the reach). Its words are its name and
 *  its hover. */
const PRESS_SQUARE = {
  minWidth: CONTROLS.buttonHeight,
  width: CONTROLS.buttonHeight,
  px: 0,
  flex: "none",
} as const;

/** The red STOP while an ask is at work. The count-down in its hover ticks
 *  (`useAheadEta`), so it is THIS press's clock: held by the host, it redrew
 *  the whole Battle page on every tick and a play-ahead took 40% longer
 *  there than on Home (measured). */
function StopPress({ reach, onStop }: { reach: number; onStop: () => void }) {
  const t = useT();
  const eta = useAheadEta(reach);
  return (
    <IconLabel
      label={t("battle.previewStopPress")}
      detail={t("battle.previewBusy", {
        n: eta?.moves ?? 0,
        span: spanLabel(t, (eta?.seconds ?? 0) * 1000),
      })}
    >
      <Button
        variant="destructive"
        aria-label={t("battle.previewStopPress")}
        onClick={() => {
          onStop();
          void api.shadowStop().catch(() => {});
        }}
        sx={PRESS_SQUARE}
      >
        <PressSpinner />
      </Button>
    </IconLabel>
  );
}

/**
 * The play-ahead press, ONE meaning per look. Off:
 * GO, ▷: plays ahead now and after every turn (`each`); "Continue" where a
 * stopped play-ahead still stands. While one plays: the red STOP, which
 * stops it AND the playing after each turn — one click, and nothing plays
 * ahead on its own until Go. Between turns, with every-turn on: ARMED, the
 * lit ▷ breathing, which stops the playing after each turn. No click COUNT
 * changes what a press does: clearing is the list's own button
 * (`MoveList`'s `playedAhead.clear`).
 */
function AheadPress({ ahead }: { ahead: NonNullable<MovesCardProps["ahead"]> }) {
  const t = useT();
  const on = ahead.each?.on ?? false;
  const stopFollowing = () => ahead.each?.set(false);
  // A locked press stops nothing either: the ask at work may be a run's,
  // and stopping it left the run with no verdict.
  if (ahead.busy != null && !ahead.locked)
    return <StopPress reach={ahead.busy.reach} onStop={stopFollowing} />;
  // Armed only where Go would play ahead here: a dead press, or one that
  // first brings the live battle back, shows Go.
  if (on && !ahead.locked && !ahead.goDetail) {
    return (
      <ArmedTile
        label={t("battle.previewStopPress")}
        detail={t("battle.previewEachOn")}
        onClick={stopFollowing}
      >
        <AheadMark />
      </ArmedTile>
    );
  }
  const name = ahead.continues ? t("battle.previewContinue") : t("battle.previewStart");
  return (
    <IconLabel label={name} detail={ahead.locked ?? ahead.goDetail ?? t("battle.previewStartTip")}>
      <Button
        variant="primary"
        // The Run card's switch is called Pre-play too: marked apart.
        {...(ahead.continues ? {} : manualMark("battle.previewStart"))}
        aria-label={name}
        disabled={!!ahead.locked}
        onClick={() => {
          ahead.onPlay();
          ahead.each?.set(true);
        }}
        sx={PRESS_SQUARE}
      >
        <AheadMark />
      </Button>
    </IconLabel>
  );
}

/**
 * BEST PLAYS THE REST: off, an outlined brain — the card's one filled press
 * is play-ahead's. On, the ARMED tile: lit and breathing while BEST waits for
 * a turn of ours, as play-ahead between turns. Its right-click is the aim.
 */
function BestPress({
  best,
  bind,
}: {
  best: NonNullable<MovesCardProps["best"]>;
  bind: ReturnType<typeof useControlMenus>["bind"];
}) {
  const t = useT();
  const glyph = <PsychologyRounded fontSize="small" />;
  return (
    <Box
      component="span"
      {...bind(best.aims.title, best.aims.rows)}
      sx={{ display: "inline-flex" }}
    >
      {best.on ? (
        <ArmedTile label={t("battle.bestStop")} detail={best.detail} onClick={best.onClick}>
          {glyph}
        </ArmedTile>
      ) : (
        <IconLabel label={t("battle.bestStart")} detail={best.locked ?? best.detail}>
          <Button
            aria-label={t("battle.bestStart")}
            disabled={!!best.locked}
            onClick={best.onClick}
            sx={PRESS_SQUARE}
          >
            {glyph}
          </Button>
        </IconLabel>
      )}
    </Box>
  );
}

export function MovesCard({
  rail,
  stats,
  graph,
  filter,
  order,
  ahead,
  best,
  note,
  children,
  paneRef,
  paneLabel,
  onKeyDown,
  sx,
}: MovesCardProps) {
  const t = useT();
  const ctl = useControlMenus();
  const folded = rail?.on ?? false;
  return (
    <Box
      ref={paneRef}
      tabIndex={onKeyDown ? 0 : undefined}
      role="group"
      aria-label={paneLabel ?? t("battle.moves")}
      onKeyDown={onKeyDown}
      sx={{
        ...FRAMED,
        p: CONTROLS.pad.tight,
        ...cardScrollEnd(CONTROLS.pad.tight),
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.paper",
        ...sx,
      }}
    >
      {/* The head stays put: the card is a column and only the list below it
          scrolls. (A sticky header let rows show through its unpainted
          margins.) */}
      <Box sx={{ flex: "0 0 auto", mb: CONTROLS.gap.wrap }}>
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
          {rail && (
            <IconLabel label={folded ? t("battle.movesWide") : t("battle.movesNarrow")}>
              <Box
                role="button"
                aria-label={folded ? t("battle.movesWide") : t("battle.movesNarrow")}
                onClick={rail.onToggle}
                sx={{ display: "flex", alignItems: "center", cursor: "pointer" }}
              >
                {folded ? <ChevronRightRounded sx={glyph} /> : <ChevronLeftRounded sx={glyph} />}
              </Box>
            </IconLabel>
          )}
          {!folded && <TruncatedText variant="caps" text={t("battle.moves")} />}
          {!folded && (
            <FlagTile
              label={stats.open ? t("battle.statsHide") : t("battle.statsShow")}
              on={stats.open}
              onClick={stats.onToggle}
              bind={manualMark("battle.statsShow")}
            >
              {/* What it opens, not which way: a table, as the stats are one.
Lit while open, like every tile. */}
              <TableChartRounded sx={glyph} />
            </FlagTile>
          )}
          {!folded && graph && (
            <FlagTile
              label={graph.open ? t("battle.graphHide") : t("battle.graphShow")}
              on={graph.open}
              onClick={graph.onToggle}
              bind={manualMark("battle.graphShow")}
            >
              <InsightsRounded sx={glyph} />
            </FlagTile>
          )}
          <Box sx={{ flex: 1 }} />
          {/* The glyph alone, always — LIT while the
              list is narrowed, so a short list never reads as "that is all
              that happened"; what narrows it waits in the hover. While it
              narrows, the glyph beside it shows every turn again. */}
          {ctl.menu}
          {!folded && filter && (
            <Box sx={{ display: "inline-flex", alignItems: "center", minWidth: 0 }}>
              <ChoiceChip
                ariaLabel={t("battle.movesFilter")}
                icon={filter.icon}
                label={null}
                compact
                tone={filter.label == null ? "plain" : "hot"}
                tip={
                  <Stack>
                    <Typography variant="heading">{t("battle.movesFilter")}</Typography>
                    {filter.label != null && (
                      <Typography variant="hint" sx={{ color: "primary.main" }}>
                        {filter.label}
                      </Typography>
                    )}
                  </Stack>
                }
                editor={filter.panel}
              />
              {filter.label != null && (
                <IconLabel label={t("battle.movesShowAll")}>
                  <IconButton aria-label={t("battle.movesShowAll")} onClick={filter.onClear}>
                    <MenuIcon of="showEveryTurn" sx={glyph} />
                  </IconButton>
                </IconLabel>
              )}
            </Box>
          )}
          {/* PLAY AHEAD IS ONE PRESS: a Go that,
              once pressed, keeps playing ahead after every turn — a play-ahead
              that holds is never asked again, so "each turn" costs nothing
              while the battle goes as shown. Red only while an ask is at
              work; between asks it is armed and breathes. It plays to the
              battle's end: no count of turns. */}
          {ahead && <AheadPress ahead={ahead} />}
          {best && <BestPress best={best} bind={ctl.bind} />}
          {order && (
            <FlagTile
              label={
                order.newestFirst ? t("battle.movesOldestFirst") : t("battle.movesNewestFirst")
              }
              on={order.newestFirst}
              onClick={order.onToggle}
            >
              <SwapVertRounded sx={glyph} />
            </FlagTile>
          )}
        </Stack>
        {!folded && note}
      </Box>
      {/* The stats are part of the fixed head, never of the list that
          scrolls under it. */}
      {stats.open && !folded && stats.body && (
        <Box
          sx={{
            minHeight: 0,
            // The summary shows whole — never a box of its own
            // that cuts a row under its total; the list below gives way.
            flex: "0 0 auto",
            ...UNCAPPED_H,
            display: "flex",
            flexDirection: "column",
            mb: CONTROLS.gap.wrap,
          }}
        >
          {stats.body}
        </Box>
      )}
      {graph?.open && !folded && graph.body && (
        <Box sx={{ flex: "0 0 auto", mb: CONTROLS.gap.wrap, minWidth: 0 }}>{graph.body}</Box>
      )}
      {/* The list SCROLLS ITSELF — it is the only thing that can hold a
          scroll position across an update, so it owns the overflow
          (`MoveList`). This is its column slot. */}
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{children}</Box>
    </Box>
  );
}
