// The "Last used" filter dimension — one builder for the Gear and Champions
// catalogs, so both offer the same five buckets.

import type { TranslateFn } from "../i18n";
import { USAGE_BUCKETS, USAGE_DAYS, type UsageBucket } from "../usage";
import { SetToggles, type CountNoun } from "./controls";
import type { FilterDim } from "./core";

const LABEL = {
  never: "usage.never",
  week: "usage.week",
  month: "usage.month",
  quarter: "usage.quarter",
  older: "usage.older",
} as const;
const TIP = {
  never: "usage.neverTip",
  week: "usage.weekTip",
  month: "usage.monthTip",
  quarter: "usage.quarterTip",
  older: "usage.olderTip",
} as const;
/** The days each bucket's words name: its first and its last one. */
const DAYS: Record<UsageBucket, { from?: number; to?: number }> = {
  never: {},
  week: { to: USAGE_DAYS.week },
  month: { from: USAGE_DAYS.week + 1, to: USAGE_DAYS.month },
  quarter: { from: USAGE_DAYS.month + 1, to: USAGE_DAYS.quarter },
  older: { from: USAGE_DAYS.quarter },
};

const options = (t: TranslateFn) =>
  USAGE_BUCKETS.map((b) => ({ value: b, label: t(LABEL[b], DAYS[b]), tip: t(TIP[b], DAYS[b]) }));

/** A "Last used" dimension. `of` answers a row's bucket, or undefined where
 *  the surface does not know usage (the dimension then hides itself). */
export function usageDim<Row, Ctx extends { t: TranslateFn }>(spec: {
  section: string;
  noun: CountNoun;
  of: (row: Row, ctx: Ctx) => UsageBucket | undefined;
  known: (ctx: Ctx) => boolean;
}): FilterDim<Row, Set<UsageBucket>, Ctx> {
  return {
    id: "lastUsed",
    section: spec.section,
    label: "usage.lastUsed",
    defaultValue: new Set(),
    hidden: (ctx) => !spec.known(ctx),
    optionKey: (row, ctx) => spec.of(row, ctx) ?? null,
    predicate: (v, ctx) => {
      if (v.size === 0) return null;
      return (row) => {
        const b = spec.of(row, ctx);
        return b != null && v.has(b);
      };
    },
    chip: (v, ctx) =>
      ctx.t("usage.chip", {
        buckets: USAGE_BUCKETS.filter((b) => v.has(b))
          .map((b) => ctx.t(LABEL[b], DAYS[b]))
          .join(" · "),
      }),
    Control: ({ value, onChange, ctx, counts }) => (
      <SetToggles
        options={options(ctx.t)}
        value={value}
        onChange={onChange}
        all={USAGE_BUCKETS}
        counts={counts}
        noun={spec.noun}
      />
    ),
  };
}
