// THE ROUTINE LOG'S FILTER: the Routine page's day
// list narrowed by step and by what a row is — a battle won, a battle lost,
// a note — without picking a step in Steps first. The same FilterBar and
// toggles every other list uses (`core.tsx`).

import type { TranslateFn } from "../i18n";
import type { AnyDim, FilterDim, FilterSection } from "./core";
import { joinLabels, SetToggles } from "./controls";

/** One row of the day's list as the filter sees it. */
export type LogFilterRow = { stepId: string; outcome: LogOutcome };

export type LogOutcome = "won" | "lost" | "note";
const OUTCOMES: readonly LogOutcome[] = ["won", "lost", "note"];

export type LogFilterCtx = {
  t: TranslateFn;
  /** The routine's steps in its order, each with the name the card shows. */
  steps: readonly { id: string; label: string }[];
};

export const LOG_SECTIONS: FilterSection<LogFilterCtx>[] = [
  { id: "log", label: "filter.log.section" },
];

const OUTCOME_LABEL = {
  won: "filter.log.won",
  lost: "filter.log.lost",
  note: "filter.log.note",
} as const;

const logStep: FilterDim<LogFilterRow, Set<string>, LogFilterCtx> = {
  id: "step",
  section: "log",
  label: "filter.log.step",
  defaultValue: new Set(),
  optionKey: (r) => r.stepId,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.stepId)),
  chip: (v, ctx) => joinLabels(ctx.steps.filter((s) => v.has(s.id)).map((s) => s.label)),
  // One step has nothing to narrow between.
  hidden: (ctx) => ctx.steps.length < 2,
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={ctx.steps.map((s) => ({ value: s.id, label: s.label }))}
      value={value}
      onChange={onChange}
      all={ctx.steps.map((s) => s.id)}
      counts={counts}
    />
  ),
};

const logOutcome: FilterDim<LogFilterRow, Set<LogOutcome>, LogFilterCtx> = {
  id: "outcome",
  section: "log",
  label: "filter.log.outcome",
  defaultValue: new Set(),
  optionKey: (r) => r.outcome,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.outcome)),
  chip: (v, ctx) =>
    joinLabels(OUTCOMES.filter((o) => v.has(o)).map((o) => ctx.t(OUTCOME_LABEL[o]))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={OUTCOMES.map((o) => ({ value: o, label: ctx.t(OUTCOME_LABEL[o]) }))}
      value={value}
      onChange={onChange}
      all={OUTCOMES}
      counts={counts}
    />
  ),
};

export const LOG_DIMS: readonly AnyDim<LogFilterRow, LogFilterCtx>[] = [logStep, logOutcome];
