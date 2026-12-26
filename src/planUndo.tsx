// The Battle plan tab's undo / redo: the two buttons, and Ctrl+Z / Ctrl+Y /
// Ctrl+Shift+Z anywhere on the page. The history itself is `planHistory.ts`.

import { useEffect, useMemo, useReducer, useRef } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import UndoRounded from "@mui/icons-material/UndoRounded";
import RedoRounded from "@mui/icons-material/RedoRounded";
import { IconLabel, inTextField, nameMarks, topOverlay } from "./components";
import { useT } from "./i18n";
import {
  nextPlanEdit,
  recordPlanEdit,
  stepPlanHistory,
  type PlanEdit,
  type PlanState,
} from "./planHistory";

export type PlanUndo = ReturnType<typeof usePlanUndo>;

/**
 * One team's plan history. `plan` is the team's saved plan (null = no team);
 * `write` saves a plan. `active` = the keys answer (the tab is on screen and
 * the team may change); off, both buttons are dead too.
 */
export function usePlanUndo(
  teamId: string | null,
  plan: PlanState | null,
  active: boolean,
  write: (state: PlanState, edit: PlanEdit) => void,
) {
  // The stacks live outside React: a step bumps this to redraw the buttons.
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const on = active && teamId != null && plan != null;
  const [undoEdit, redoEdit] = useMemo(
    () =>
      on ? [nextPlanEdit(teamId, plan, false), nextPlanEdit(teamId, plan, true)] : [null, null],
    // `version` stands for the stacks, which React cannot see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on, teamId, plan?.plan, plan?.battleGoal, plan?.named, version],
  );
  const step = (redo: boolean) => {
    if (!on) return;
    const done = stepPlanHistory(teamId, plan, redo);
    if (!done) return;
    write(done.state, done.edit);
    bump();
  };
  const record = (next: PlanState) => {
    if (!on) return;
    recordPlanEdit(teamId, plan, next);
    bump();
  };

  // The newest `step`, for a listener added once.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      const redo = k === "y" || (k === "z" && e.shiftKey);
      if (k !== "z" && !redo) return;
      // A text field keeps its own undo, and an open dialog or menu keeps
      // the keys to itself.
      if (inTextField(e.target) || topOverlay()) return;
      e.preventDefault();
      stepRef.current(redo);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  return {
    undoEdit,
    redoEdit,
    undo: () => step(false),
    redo: () => step(true),
    record,
  };
}

/** The two buttons. Each hover names the edit it would take back, and its
 *  keys. */
export function PlanUndoButtons({ undo }: { undo: PlanUndo }) {
  const t = useT();
  const button = (redo: boolean) => {
    const edit = redo ? undo.redoEdit : undo.undoEdit;
    const name = t(redo ? "planHistory.redo" : "planHistory.undo");
    return (
      <IconLabel
        label={name}
        detail={
          <>
            <Box>
              {edit
                ? nameMarks(t(edit.key, edit.params))
                : t(redo ? "planHistory.nothingToRedo" : "planHistory.nothingToUndo")}
            </Box>
            <Box sx={{ color: "text.secondary" }}>
              {t(redo ? "planHistory.redoKeys" : "planHistory.undoKeys")}
            </Box>
          </>
        }
      >
        <IconButton aria-label={name} disabled={!edit} onClick={redo ? undo.redo : undo.undo}>
          {redo ? <RedoRounded fontSize="small" /> : <UndoRounded fontSize="small" />}
        </IconButton>
      </IconLabel>
    );
  };
  return (
    <Stack direction="row" sx={{ alignItems: "center" }}>
      {button(false)}
      {button(true)}
    </Stack>
  );
}
