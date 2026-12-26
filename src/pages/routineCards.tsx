// THE ROUTINE PAGE'S CARDS (src/pages/RoutinePage.tsx lays them out): the
// live card of what plays now, a leg drawn as a card with every team it may
// field, and the teams a playing arena leg has used. What the page showed
// before was one line per leg and the battle itself only on the Battle page
// ("very minimal until I clicked something").

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useWindowShape } from "../responsive";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import ToggleOffRounded from "@mui/icons-material/ToggleOffRounded";
import ToggleOnRounded from "@mui/icons-material/ToggleOnRounded";
import type { ArenaKind } from "../api";
import { DAY_MS, dayStartMs } from "../timeUnits";
import {
  CountBadge,
  Explainer,
  fmtResourceValue,
  IconLabel,
  MaybeIconLabel,
  MoreButton,
  rowMenuProps,
  TRUNCATES,
  useTickingNowMs,
  type MenuAt,
  TruncatedText,
  spanLabel,
  clockOfLabel,
} from "../components";
import { useT } from "../i18n";
import type { I18nKey } from "../i18n";
import { runStepWords } from "../runConsole";
import type { Routine, RoutineStep } from "../routine";
import { ARENA_PHASES, runClockMs, type ArenaPhase, type RoutineRunState } from "../routineRun";
import { useApp, useBattleRun } from "../state";
import { CONTROLS, NO_VALUE } from "../theme";
import { railFigures, type RailResource } from "../navResources";
import type { ResourceRef } from "../resourceRefs";
import gameSurface from "../gameSurface";

const PHASE_KEY: Record<ArenaPhase, I18nKey> = {
  list: "routine.phaseList",
  opening: "routine.phaseOpening",
  loading: "routine.phaseLoading",
  playing: "routine.phasePlaying",
  result: "routine.phaseResult",
};

/** Today's `dayStartMs`, moving on at midnight UTC — a page left open
 *  overnight must not keep counting yesterday. Redraws once a day, not per
 *  tick; a timer that fires before midnight (the wall clock moved) re-arms. */
export function useDayStartMs(): number {
  const [start, setStart] = useState(() => dayStartMs(Date.now()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      timer = setTimeout(
        () => {
          const now = dayStartMs(Date.now());
          if (now === start) arm();
          else setStart(now);
        },
        Math.max(1000, start + DAY_MS - Date.now()),
      );
    };
    arm();
    return () => clearTimeout(timer);
  }, [start]);
  return start;
}

/** The window is too narrow for the enemy table and the worded toolbar. */
export function useNarrow(): boolean {
  return useMediaQuery(`(max-width:${CONTROLS.arena.narrowPx}px)`);
}

/** What a step spends, named as the rail names it (SSOT `stepResources`). */
const STEP_RESOURCES = gameSurface.stepResources as Record<string, ResourceRef>;
function stepResource(step: RoutineStep): RailResource | null {
  const ref = STEP_RESOURCES[step.k === "arena" ? step.kind : step.k];
  return ref ? (railFigures(ref)[0] ?? null) : null;
}

/** THE RUN, IN ONE LINE in the head of
 *  Today's card, left of its day buttons — what the run does now (the
 *  battle and its try, or what it waits for) and the battle's clock against
 *  the step's limit. Which step it is stands beside the Pause button; what
 *  the step spends, where the game is and its chances stand on the step's
 *  own card (`StepNowLine`). Nothing while no run plays: the Steps card's
 *  head has the run's span and totals. */
export function RunNowLine(props: {
  /** The run of the routine on screen; null: none yet. */
  run: RoutineRunState | null;
  routine: Routine;
  /** Why the list's enemies are passed over, one line each (the wait's hover). */
  skipLines: (arena: NonNullable<RoutineRunState["arena"]>) => string[];
}) {
  const t = useT();
  const { battleRun } = useBattleRun();
  const run = props.run;
  const playing = run != null && !run.done;
  const nowMs = useTickingNowMs(playing);
  if (!playing) return null;
  const step = props.routine.steps.find((s) => s.id === run.currentStepId);
  const sr = step ? run.steps[step.id] : undefined;
  const arena = step?.k === "arena" && run.arena?.stepId === step.id ? run.arena : null;
  const live = battleRun && !battleRun.done ? battleRun : null;
  let line: string;
  let startedMs: number | null = null;
  let clockNow = nowMs;
  let limitMs: number | null = null;
  if (!step) line = t("routine.startingStep");
  else if (step.k === "arena") {
    const pl = arena?.playing ?? null;
    line =
      arena?.waitingFor != null
        ? t("routine.waitingFreeList", { when: arena.waitingFor })
        : pl
          ? t("routine.liveBattle", { n: (arena?.battles.length ?? 0) + 1, tryN: pl.tryN })
          : t("routine.readingList");
    startedMs = pl?.startedMs ?? null;
    clockNow = runClockMs(run.clock, nowMs);
    limitMs = pl?.limitMs ?? null;
  } else {
    line = live
      ? step.k === "team" && step.times > 0
        ? t("routine.liveTeamBattle", { n: live.battle, count: step.times })
        : t("routine.liveTeamBattleOpen", { n: live.battle })
      : (sr?.note ?? "");
    // 0 is a fight the run JOINED: it owns no clock of ours.
    startedMs = live?.tryStartedMs || null;
  }
  // A battle being set up has a limit but no start yet: its clock stands at 0.
  const shownMs = startedMs != null ? clockNow - startedMs : limitMs != null ? 0 : null;
  const waiting = arena?.waitingFor != null;
  return (
    <Stack
      data-testid="run-now"
      direction="row"
      sx={{
        alignItems: "baseline",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        columnGap: CONTROLS.gap.toolbar,
        minWidth: 0,
        flex: `1 1 ${CONTROLS.routineLog.runLineMin}px`,
      }}
    >
      {/* The wait says what wakes it, and why nobody on the list plays. */}
      <Box sx={{ minWidth: 0 }}>
        <Explainer
          wrap
          tip={
            waiting && arena
              ? [...props.skipLines(arena), t("routine.waitingWakes")].join("\n")
              : undefined
          }
        >
          <TruncatedText variant={waiting ? "info" : "hint"} sx={TRUNCATES} text={line || " "} />
        </Explainer>
      </Box>
      {shownMs != null && (
        <MaybeIconLabel
          label={
            limitMs != null ? t("routine.givenUpAt", { limit: spanLabel(t, limitMs) }) : undefined
          }
        >
          <Stack direction="row" sx={{ gap: CONTROLS.gap.wrap, alignItems: "baseline" }}>
            <Typography variant="label" noWrap>
              {t("routine.clockLabel")}
            </Typography>
            <Typography variant="mono" noWrap>
              {clockOfLabel(t, shownMs, limitMs)}
            </Typography>
          </Stack>
        </MaybeIconLabel>
      )}
    </Stack>
  );
}

/** A step card's line of the run — where
 *  the game is while its arena step plays (else the battle's own words, or
 *  the step's last word), what the step spends and, on an arena step, the
 *  way to its chances on Arena stats. Laid out on every card with a
 *  resource or an arena, playing or not, so a Play moves no card. Null on
 *  a card with neither, and nothing to say. */
export function StepNowLine(props: {
  step: RoutineStep;
  /** The run of the routine on screen; null: none yet. */
  run: RoutineRunState | null;
  /** The step's last word, while it plays or after it failed. */
  note?: string;
  /** Arena stats' Chances for this arena, opened. */
  onChance: (kind: ArenaKind) => void;
}) {
  const t = useT();
  const { battleRun } = useBattleRun();
  const { resourceIds } = useApp();
  const { step, run } = props;
  const playing = run != null && !run.done && run.currentStepId === step.id;
  const arena =
    playing && step.k === "arena" && run.arena?.stepId === step.id ? (run.arena ?? null) : null;
  const live = playing && battleRun && !battleRun.done ? battleRun : null;
  const words = live?.step ? runStepWords(t, live.step).line : null;
  const res = stepResource(step);
  if (!res && step.k !== "arena" && !props.note && !playing) return null;
  const held =
    res && resourceIds
      ? res.ids(resourceIds).reduce((n, id) => n + (resourceIds[id] ?? 0), 0)
      : null;
  const resValue =
    arena?.board?.tokens != null
      ? String(Math.floor(arena.board.tokens))
      : held != null
        ? fmtResourceValue(held, undefined, true)
        : NO_VALUE;
  const phaseAt = arena ? ARENA_PHASES.indexOf(arena.phase) : -1;
  const pick = arena?.playing?.pick ?? null;
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto auto",
        columnGap: CONTROLS.gap.toolbar,
        alignItems: "center",
        minWidth: 0,
      }}
    >
      {arena ? (
        // Where the game is, one line: the whole path on a wide card; on a
        // narrower one only the place it is at, cut with its hover.
        <Box
          sx={{
            minWidth: 0,
            "& [data-phase-at]": { display: "none" },
            [`@container (max-width: ${CONTROLS.routineCols.phasePathAt}px)`]: {
              "& [data-phase-path]": { display: "none" },
              "& [data-phase-at]": { display: "block" },
            },
          }}
        >
          <Stack
            data-phase-path=""
            direction="row"
            sx={{ gap: CONTROLS.gap.wrap, alignItems: "center", minWidth: 0 }}
          >
            <Typography variant="label" sx={{ mr: CONTROLS.gap.wrap }}>
              {t("routine.phaseLabel")}
            </Typography>
            {ARENA_PHASES.map((p, k) => (
              <Fragment key={p}>
                {k > 0 && (
                  <ChevronRightRounded
                    fontSize="small"
                    sx={{
                      color: "text.secondary",
                      opacity: k > phaseAt ? CONTROLS.dimmedOpacity : undefined,
                    }}
                  />
                )}
                {k === phaseAt ? (
                  <Typography variant="info">{t(PHASE_KEY[p])}</Typography>
                ) : (
                  <Typography
                    variant="hint"
                    sx={k > phaseAt ? { opacity: CONTROLS.dimmedOpacity } : undefined}
                  >
                    {t(PHASE_KEY[p])}
                  </Typography>
                )}
              </Fragment>
            ))}
          </Stack>
          <Box data-phase-at="" sx={{ minWidth: 0 }}>
            <TruncatedText
              variant="info"
              sx={TRUNCATES}
              text={phaseAt >= 0 ? t(PHASE_KEY[ARENA_PHASES[phaseAt]!]) : " "}
            />
          </Box>
        </Box>
      ) : (
        <TruncatedText variant="hint" sx={TRUNCATES} text={words ?? props.note ?? " "} />
      )}
      {res ? (
        <Stack
          direction="row"
          sx={{ gap: CONTROLS.gap.toolbar, alignItems: "baseline", minWidth: 0 }}
        >
          <TruncatedText variant="label" sx={TRUNCATES} text={res.name} />
          <Typography variant="mono">{resValue}</Typography>
        </Stack>
      ) : (
        <Box />
      )}
      {step.k === "arena" ? (
        <Button
          endIcon={<ChevronRightRounded />}
          onClick={(e) => {
            e.stopPropagation();
            props.onChance(step.kind);
          }}
        >
          {pick ? t("arena.predicted", { pct: Math.round(pick.p * 100) }) : t("arena.tabChances")}
        </Button>
      ) : (
        <Box />
      )}
    </Box>
  );
}

/** One team a leg may field: its faces, its name, one line under it. */
export function TeamTile(props: {
  faces: ReactNode;
  name: string;
  detail: string;
  /** Tag Team's fixed order: the battle this team plays. */
  slot?: number;
}) {
  // The name OVER the faces: beside them, five faces
  // left it two letters. The detail shares the name's line, and is the
  // part that gives way first.
  return (
    <Stack
      sx={{
        gap: CONTROLS.gap.wrap,
        minWidth: 0,
        px: CONTROLS.gap.wrap,
        py: CONTROLS.pickRow.padY,
        borderRadius: CONTROLS.microRadius,
        bgcolor: "action.hover",
      }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: "baseline", gap: CONTROLS.gap.toolbar, minWidth: 0 }}
      >
        {props.slot != null && <Typography variant="caps">{props.slot}</Typography>}
        <TruncatedText
          variant="body"
          sx={{ ...TRUNCATES, flexShrink: 0, maxWidth: "100%" }}
          text={props.name}
        />
        <TruncatedText variant="hint" sx={{ ...TRUNCATES, flexShrink: 1 }} text={props.detail} />
      </Stack>
      {props.faces}
    </Stack>
  );
}

/** Today's battles of a leg as dots, newest last: won, lost. */
export function DayDots({ won }: { won: readonly boolean[] }) {
  const t = useT();
  if (!won.length) return null;
  const shown = won.slice(-CONTROLS.arena.dayDots);
  return (
    <IconLabel
      label={t("routine.todayDots", {
        won: won.filter(Boolean).length,
        lost: won.filter((w) => !w).length,
      })}
    >
      <Stack
        data-day-dots=""
        direction="row"
        sx={{ gap: CONTROLS.arena.dotGap, alignItems: "center" }}
      >
        {shown.map((w, i) => (
          <Box
            key={i}
            sx={{
              width: CONTROLS.dotSize,
              height: CONTROLS.dotSize,
              borderRadius: CONTROLS.circle,
              bgcolor: w ? "success.main" : "error.main",
            }}
          />
        ))}
      </Stack>
    </IconLabel>
  );
}

/** A leg card's chip: its words, or a glyph with its value (`key` is its
 *  words, for React and for a reader). */
export type LegChip = string | { key: string; node: ReactNode };

/** A LEG, drawn whole: its name and state, what it is set to do, and every
 *  team it may field — the row it replaced showed the first team's faces and
 *  left the rest of the line empty. It is still one
 *  thing with one menu: right-click, the ⋯ and the Menu key open it. */
export function LegCard(props: {
  name: string;
  dots?: ReactNode;
  status: ReactNode;
  count?: ReactNode;
  /** The leg's last word while it plays. */
  note?: string;
  /** The step's line of the run (`StepNowLine`), in place of
   *  the note line. */
  now?: ReactNode;
  /** What the leg is set to do, a few words or a glyph each. */
  chips: LegChip[];
  /** Settings that are on and worth seeing at a glance, lit after the
   *  rest: its pre-play, each value once. */
  litChips?: string[];
  tiles: ReactNode;
  live: boolean;
  off: boolean;
  toggle: { label: string; disabled: boolean; run: () => void };
  menu: { title: string; open: (at: MenuAt) => void };
  onDoubleClick?: () => void;
  /** Picked: the page's middle column shows this leg (nothing playing). */
  selected?: boolean;
  onClick?: () => void;
}) {
  // A narrow card gives the win dots a line of their own, so
  // the step's presses stay together on the title's line.
  const narrow = useWindowShape().narrow;
  // And the count, which took the name's room ("9 won · 2 lost ·
  // 78 points"), stands at that line's end.
  const countOwnLine = narrow;
  // The title's line never wraps (its ⋯ would leave the end):
  // where the card is too narrow for the dots beside the name, they take
  // the line under it — by the card's own width.
  const dotsAt = `@container (min-width: ${CONTROLS.routineCols.dotsInlineAt}px)`;
  const count = (
    <Typography
      variant="hint"
      // The count opens the row's end group, by design.
      data-end-aligned=""
      sx={{ visibility: props.count ? undefined : "hidden" }}
      aria-hidden={props.count ? undefined : true}
    >
      {props.count || NO_VALUE}
    </Typography>
  );
  return (
    <Box
      {...rowMenuProps(props.menu.title, props.menu.open)}
      onClick={props.onClick}
      onDoubleClick={props.onDoubleClick}
      sx={{
        display: "grid",
        gap: CONTROLS.gap.wrap,
        p: CONTROLS.pad.box,
        border: CONTROLS.hairline,
        borderColor: props.live || props.selected ? "primary.main" : "divider",
        borderRadius: CONTROLS.microRadius,
        bgcolor: props.live ? "action.selected" : props.selected ? "action.hover" : undefined,
        containerType: "inline-size",
      }}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.toolbar,
          flexWrap: "nowrap",
        }}
      >
        <TruncatedText
          variant="label"
          sx={{ ...TRUNCATES, opacity: props.off ? CONTROLS.dimmedOpacity : 1 }}
          text={props.name}
        />
        {!countOwnLine && props.dots != null && (
          <Box sx={{ display: "none", [dotsAt]: { display: "flex" } }}>{props.dots}</Box>
        )}
        <Box sx={{ flex: 1 }} />
        {!countOwnLine && count}
        {props.status}
        <IconLabel label={props.toggle.label}>
          <span>
            <IconButton
              aria-label={props.toggle.label}
              disabled={props.toggle.disabled}
              onClick={props.toggle.run}
            >
              {props.off ? <ToggleOffRounded /> : <ToggleOnRounded />}
            </IconButton>
          </span>
        </IconLabel>
        <MoreButton onOpen={props.menu.open} />
      </Stack>
      {countOwnLine
        ? (props.dots != null || props.count) && (
            <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
              {props.dots}
              <Box sx={{ flex: 1 }} />
              {count}
            </Stack>
          )
        : props.dots != null && (
            <Box sx={{ display: "flex", [dotsAt]: { display: "none" } }}>{props.dots}</Box>
          )}
      {/* The note line is laid out on every card, said or not: a step
          starting or failing writes into it and moves no card below.
          Only where a step is playing or has said something — an
          idle card shows no blank line between its title and its chips. */}
      {props.now !== undefined
        ? props.now
        : (props.note || props.live) && (
            <TruncatedText
              variant="hint"
              sx={TRUNCATES}
              // A hard space: a plain one collapses, and the empty line with it.
              text={props.note || " "}
            />
          )}
      {props.chips.length + (props.litChips?.length ?? 0) > 0 && (
        <Stack direction="row" sx={{ gap: CONTROLS.gap.wrap, flexWrap: "wrap" }}>
          {props.chips.map((c) =>
            typeof c === "string" ? (
              <CountBadge key={c} label={c} />
            ) : (
              <CountBadge key={c.key} label={c.node} />
            ),
          )}
          {[...new Set(props.litChips)].map((c) => (
            <CountBadge key={`lit|${c}`} label={c} color="primary" />
          ))}
        </Stack>
      )}
      <Box
        sx={{
          display: "grid",
          // The tiles share the card's width (no empty tracks
          // after them), so a team's name shows whole.
          gridTemplateColumns: `repeat(auto-fit, minmax(${CONTROLS.arena.teamTileMin}px, 1fr))`,
          gap: CONTROLS.gap.wrap,
          opacity: props.off ? CONTROLS.dimmedOpacity : 1,
        }}
      >
        {props.tiles}
      </Box>
    </Box>
  );
}
