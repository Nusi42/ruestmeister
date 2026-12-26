// "Selected only": a view toggle beside Select all
// and Invert selection, wherever those are, that shows only what is
// selected. A row unticked while it is on does not vanish: it dims, a ring
// runs down for the grace time (`selection.grace_seconds`, 0 = at once),
// pointing at it pauses the ring, and ticking it again keeps it. When
// nothing is selected any more, the toggle switches itself off.
//
// One hook and two small pieces for every list, so the timer, the fold and
// the switch-off behave the same everywhere.

import { keyframes } from "@emotion/react";
import Box from "@mui/material/Box";
import FilterCenterFocusRounded from "@mui/icons-material/FilterCenterFocusRounded";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEFAULT_SELECTION_GRACE_SECONDS, MAX_SELECTION_GRACE_SECONDS } from "./api";
import { FlagTile } from "./components";
import { useT } from "./i18n";
import { useAppOptional } from "./state";
import { CONTROLS, PALETTE_VAR } from "./theme";

/** One unticked row on its way out. */
export type Leaving = {
  /** Milliseconds left on its ring. */
  leftMs: number;
  /** The whole grace time — the ring's full turn. */
  totalMs: number;
  /** The pointer rests on it: the ring stands still. */
  paused: boolean;
};

export type SelectedOnly = {
  on: boolean;
  /** Turning it on needs a selection. */
  canTurnOn: boolean;
  toggle: () => void;
  /** Whether a row is on screen while the toggle is on. */
  visible: (id: number) => boolean;
  leaving: ReadonlyMap<number, Leaving>;
  /** The pointer entered (true) or left (false) a leaving row. */
  hold: (id: number, paused: boolean) => void;
};

/** The grace time from the config, in ms, clamped to the 0–max s it allows. */
export function useGraceMs(): number {
  const s = useAppOptional()?.config?.selection?.grace_seconds ?? DEFAULT_SELECTION_GRACE_SECONDS;
  return Math.max(0, Math.min(MAX_SELECTION_GRACE_SECONDS, s)) * 1000;
}

export function useSelectedOnly(selected: ReadonlySet<number>, graceMs: number): SelectedOnly {
  const [on, setOn] = useState(false);
  const [leaving, setLeaving] = useState<ReadonlyMap<number, Leaving>>(() => new Map());
  // The selection this hook last saw — compared during render (React's
  // "adjust state when a prop changes"), so an untick starts its ring in the
  // same render that draws the untick.
  const [seen, setSeen] = useState(selected);
  if (seen !== selected) {
    setSeen(selected);
    if (on) {
      const next = new Map(leaving);
      for (const id of selected) next.delete(id);
      if (graceMs > 0)
        for (const id of seen)
          if (!selected.has(id) && !next.has(id))
            next.set(id, { leftMs: graceMs, totalMs: graceMs, paused: false });
      setLeaving(next);
      if (selected.size === 0 && next.size === 0) setOn(false);
    }
  }

  // When each running ring runs out (performance clock). Kept across
  // renders so one ring's end does not restart the others; a paused ring
  // has none.
  const deadlineRef = useRef(new Map<number, number>());
  useEffect(() => {
    const deadlines = deadlineRef.current;
    const now = performance.now();
    for (const id of [...deadlines.keys()]) {
      const l = leaving.get(id);
      if (!l || l.paused) deadlines.delete(id);
    }
    for (const [id, l] of leaving)
      if (!l.paused && !deadlines.has(id)) deadlines.set(id, now + l.leftMs);
    if (deadlines.size === 0) return;
    // ONE timer, for the soonest end; the next render schedules the rest.
    const soonest = Math.min(...deadlines.values());
    const timer = setTimeout(
      () => {
        const at = performance.now();
        const done = [...deadlines].filter(([, d]) => d <= at).map(([id]) => id);
        for (const id of done) deadlines.delete(id);
        setLeaving((cur) => {
          const next = new Map(cur);
          for (const id of done) next.delete(id);
          return next;
        });
      },
      Math.max(0, soonest - now),
    );
    return () => clearTimeout(timer);
  }, [leaving]);

  // The last ring ran out with nothing selected: the view has nothing left
  // to show, so it switches itself off.
  if (on && selected.size === 0 && leaving.size === 0) setOn(false);

  const hold = useCallback((id: number, paused: boolean) => {
    setLeaving((cur) => {
      const l = cur.get(id);
      if (!l || l.paused === paused) return cur;
      const next = new Map(cur);
      if (paused) {
        const end = deadlineRef.current.get(id);
        const left = end == null ? l.leftMs : end - performance.now();
        next.set(id, { ...l, leftMs: Math.max(0, left), paused: true });
      } else next.set(id, { ...l, paused: false });
      return next;
    });
  }, []);

  const toggle = useCallback(() => {
    setLeaving(new Map());
    setOn((v) => !v);
  }, []);

  // ONE object per state, so a host that hands it on (the gear grid's view)
  // does not see a fresh one every render.
  return useMemo(
    () => ({
      on,
      canTurnOn: selected.size > 0,
      toggle,
      visible: (id: number) => !on || selected.has(id) || leaving.has(id),
      leaving,
      hold,
    }),
    [on, selected, leaving, toggle, hold],
  );
}

/** The toggle, drawn beside Select all and Invert selection. */
export function SelectedOnlyTile({ ctl }: { ctl: SelectedOnly }) {
  const t = useT();
  const dead = !ctl.on && !ctl.canTurnOn;
  return (
    <FlagTile
      label={t("select.onlySelected")}
      detail={dead ? t("select.onlySelectedDead") : t("select.onlySelectedDetail")}
      on={ctl.on}
      onClick={() => {
        if (!dead) ctl.toggle();
      }}
    >
      <FilterCenterFocusRounded fontSize="small" />
    </FlagTile>
  );
}

/** The ring's radius in its 20-unit box, and its length — one full turn. */
const RING_R = 8;
const RING_LEN = 2 * Math.PI * RING_R;
const SPIN = keyframes`from { stroke-dashoffset: 0; } to { stroke-dashoffset: ${RING_LEN}; }`;

/** The ring that runs down on a leaving row: a full turn is the grace time,
 *  started where the row's time left puts it, standing still on a pause. */
export function LeavingRing({ leaving }: { leaving: Leaving }) {
  const t = useT();
  const ran = leaving.totalMs - leaving.leftMs;
  return (
    <Box
      component="svg"
      viewBox="0 0 20 20"
      role="img"
      aria-label={t("select.leaving")}
      sx={{ width: CONTROLS.leavingRing, height: CONTROLS.leavingRing, flexShrink: 0 }}
    >
      <Box
        component="circle"
        cx={10}
        cy={10}
        r={RING_R}
        sx={{ fill: "none", stroke: PALETTE_VAR.divider, strokeWidth: 3 }}
      />
      <Box
        component="circle"
        cx={10}
        cy={10}
        r={RING_R}
        sx={{
          fill: "none",
          stroke: PALETTE_VAR.warning,
          strokeWidth: 3,
          strokeLinecap: "round",
          strokeDasharray: RING_LEN,
          transform: "rotate(-90deg)",
          transformOrigin: "50% 50%",
          animation: `${SPIN} ${leaving.totalMs}ms linear forwards`,
          animationDelay: `-${ran}ms`,
          animationPlayState: leaving.paused ? "paused" : "running",
        }}
      />
    </Box>
  );
}

/** A leaving card or cell: dimmed, the ring in its corner, the pointer
 *  holding it. Rows that are not leaving pass through untouched. */
export function LeavingFrame({
  leaving,
  onHold,
  children,
}: {
  leaving: Leaving | undefined;
  onHold: (paused: boolean) => void;
  children: ReactNode;
}) {
  if (!leaving) return <>{children}</>;
  return (
    <Box
      onMouseEnter={() => onHold(true)}
      onMouseLeave={() => onHold(false)}
      sx={{ position: "relative", opacity: CONTROLS.leavingOpacity }}
    >
      {children}
      <Box sx={{ position: "absolute", top: 0, right: 0, pointerEvents: "none" }}>
        <LeavingRing leaving={leaving} />
      </Box>
    </Box>
  );
}
