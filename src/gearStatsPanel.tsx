// The gear statistics screen — what this app's upgrade runs have spent, and
// where the milestone rolls landed (charts).
//
// Reached from the Upgrade button's own context menu rather than the nav: it
// is a record OF upgrading, so it belongs to that verb, and the nav is already
// the app's longest list. The record's shape and every aggregation live in
// `gearStats.ts` — this file only draws them.

import { grouped } from "./i18n/locale";
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import Typography from "@mui/material/Typography";
import {
  AppDialog,
  hoverMarks,
  collectionSummary,
  FilterBar,
  IconLabel,
  SectionTitle,
  StatName,
  TruncatedText,
  WrapRow,
} from "./components";
import { useFilterSet, type AnyDim, type FilterSection } from "./filters/core";
import {
  GEAR_SECTIONS,
  gearRank,
  gearRarity,
  gearSets,
  gearSlots,
  type PieceDimCtx,
} from "./filters/gearDims";
import {
  costBuckets,
  costToReach,
  levelAverages,
  rollBuckets,
  rollGrid,
  rollMilestones,
  type GearStats,
  type PieceDims,
  type RollBucket,
} from "./gearStats";
import { tNodes, useT } from "./i18n";
import { fmtNum } from "./stats";
import {
  ANOM_BASE,
  byStatOrder,
  mainKeyAxis,
  mainKeyLabel,
  MAX_LEVEL,
  slotName,
  slotOrderIndex,
  solverAxisLabel,
} from "./optimizer/model";
import {
  ANOM_STAT_COLORS,
  CONTROLS,
  NO_VALUE,
  STAT_COLORS,
  TABULAR,
  PALETTE_VAR,
  withAlpha,
} from "./theme";

/** A whole figure in full: silver, levels, failures. A bar's own label is
 *  the app's short form (`fmtNum`, "917.0k"), short enough for its column. */
const whole = (n: number) => grouped(n);

/** The two rows of figures (value over label): a wider gap than a wrap row's,
 *  so neighbouring figures do not read as one. */
const FIGURE_ROW_SX = { columnGap: CONTROLS.gap.section, rowGap: CONTROLS.gap.toolbar };

/** The Gear page's own piece filters, reduced to what a record knows of the
 *  piece it came from: slot, rank, rarity, set. */
const DIMS: readonly AnyDim<PieceDims, PieceDimCtx>[] = [gearSlots, gearRank, gearRarity, gearSets];
const SECTIONS: FilterSection<PieceDimCtx>[] = GEAR_SECTIONS.filter((s) =>
  DIMS.some((d) => d.section === s.id),
).map(({ id, label }) => ({ id, label }));

/**
 * The statistics panel.
 *
 * Two questions, in the order they are asked: what does upgrading cost, and
 * which stat do the milestone rolls favour. The cost is a bar per level plus
 * the running total to each milestone; the rolls are a slot × stat grid, so
 * "does the +12 on boots favour SPD" reads without a click. The filter above
 * narrows both to the pieces it names; a record made before the piece was
 * recorded counts only while no filter is on.
 */
export function GearStatsPanel({ stats, onClose }: { stats: GearStats; onClose: () => void }) {
  const t = useT();
  const costs = useMemo(() => costBuckets(stats), [stats]);
  const rolls = useMemo(() => rollBuckets(stats), [stats]);
  // One row per observation, so an option's count says how many levels and
  // rolls it keeps — not how many buckets.
  const records = useMemo(
    () => [...costs, ...rolls].flatMap((b) => Array<PieceDims>(b.count).fill(b)),
    [costs, rolls],
  );
  const ctx = useMemo<PieceDimCtx>(() => {
    const setsPresent = new Map<number, number>();
    for (const r of records) setsPresent.set(r.set, (setsPresent.get(r.set) ?? 0) + 1);
    return { t, setsPresent, noun: "noun.records" };
  }, [t, records]);
  const filter = useFilterSet<PieceDims, PieceDimCtx>("gearStats", DIMS, SECTIONS, ctx, records);
  const { predicate, active } = filter;
  const shownCosts = useMemo(() => costs.filter(predicate), [costs, predicate]);
  const shownRolls = useMemo(() => rolls.filter(predicate), [rolls, predicate]);
  const levels = useMemo(() => levelAverages(shownCosts, MAX_LEVEL), [shownCosts]);
  // Unfiltered, the record's own totals: they also hold what upgrades that
  // gained nothing cost. Filtered, what the shown levels cost — a failure
  // carries no piece, so it has no part in a filtered view.
  const spent = active ? shownCosts.reduce((n, c) => n + c.silver, 0) : stats.silverSpent;
  const gained = active ? shownCosts.reduce((n, c) => n + c.count, 0) : stats.upgrades;
  const perLevel = gained > 0 ? Math.round(spent / gained) : null;
  const shown = records.filter(predicate).length;

  return (
    <AppDialog
      open
      onClose={onClose}
      title={t("gearStats.title")}
      size="browse"
      cancel={{ label: t("common.close") }}
    >
      <Stack spacing={CONTROLS.gap.section}>
        {/* Nothing recorded is a STATE, not an empty chart: the record only
            fills as the app's own upgrade runs land, so a fresh account must
            be told that rather than shown bars of nothing. */}
        {stats.updatedMs === 0 ? (
          <Typography variant="hint">{t("gearStats.empty")}</Typography>
        ) : (
          <>
            <FilterBar
              chips={filter.chips}
              summary={collectionSummary({
                shown,
                total: records.length,
                noun: "noun.records",
                t,
              })}
              onClearAll={filter.clearAll}
            >
              {filter.renderPanel()}
            </FilterBar>
            <WrapRow sx={FIGURE_ROW_SX}>
              <Figure label={t("gearStats.silver")} value={whole(spent)} />
              <Figure label={t("gearStats.upgrades")} value={whole(gained)} />
              <Figure
                label={t("gearStats.perLevel")}
                value={perLevel == null ? NO_VALUE : whole(perLevel)}
              />
              {!active && <Figure label={t("gearStats.failures")} value={whole(stats.failures)} />}
            </WrapRow>

            <SectionTitle>{t("gearStats.whatLevelsCost")}</SectionTitle>
            <CostBars levels={levels} />
            {/* The question the record exists for: what taking a piece to a
                milestone costs, as one number each. */}
            <WrapRow sx={FIGURE_ROW_SX}>
              {rollMilestones(MAX_LEVEL).map((m) => {
                const sum = costToReach(levels, m);
                const figure = (
                  <Figure
                    label={t("gearStats.reach", { level: m })}
                    value={sum == null ? NO_VALUE : whole(sum)}
                  />
                );
                return sum == null ? (
                  <IconLabel
                    key={m}
                    label={t("gearStats.reach", { level: m })}
                    detail={t("gearStats.reachGap")}
                  >
                    {figure}
                  </IconLabel>
                ) : (
                  <Box key={m}>{figure}</Box>
                );
              })}
            </WrapRow>

            <SectionTitle>{t("gearStats.whereRollsLand")}</SectionTitle>
            {/* Said once, rather than offering level buttons with nothing
                behind them. */}
            {rolls.length === 0 ? (
              <Typography variant="hint">{t("gearStats.noRolls")}</Typography>
            ) : (
              <RollGrid rolls={shownRolls} allRolls={rolls} />
            )}
          </>
        )}
      </Stack>
    </AppDialog>
  );
}
/** One bar per level, +1 to the ceiling. A level never reached keeps its
 *  column as an empty outline, so the row of levels never shifts. */
function CostBars({ levels }: { levels: ({ avg: number; count: number } | null)[] }) {
  const t = useT();
  const max = Math.max(1, ...levels.map((l) => l?.avg ?? 0));
  const { plotH } = CONTROLS.gearStats;
  return (
    <Box
      role="img"
      aria-label={t("gearStats.whatLevelsCost")}
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))`,
        columnGap: CONTROLS.gap.wrap,
        alignItems: "end",
      }}
    >
      {levels.map((l, i) => {
        const level = i + 1;
        // Milestones in the stronger ink: they are where the rolls land, and
        // where the running totals below are taken.
        const name = (
          <Typography
            variant="hint"
            sx={{ textAlign: "center", color: level % 4 === 0 ? "text.primary" : undefined }}
          >
            {t("gearStats.levelRow", { level })}
          </Typography>
        );
        return (
          <IconLabel
            key={level}
            bare
            label={t("gearStats.levelRow", { level })}
            detail={
              l
                ? t("gearStats.barTip", { silver: whole(l.avg), count: l.count })
                : t("gearStats.notReached")
            }
          >
            <Stack sx={{ minWidth: 0 }}>
              <Typography variant="hint" sx={{ textAlign: "center", ...TABULAR }}>
                {l ? fmtNum(l.avg) : " "}
              </Typography>
              <Box
                sx={
                  l
                    ? {
                        height: Math.max(CONTROLS.hairline, (plotH * l.avg) / max),
                        bgcolor: "primary.main",
                        borderTopLeftRadius: CONTROLS.microRadius,
                        borderTopRightRadius: CONTROLS.microRadius,
                      }
                    : {
                        height: plotH,
                        border: CONTROLS.hairline,
                        borderStyle: "dashed",
                        borderColor: "divider",
                      }
                }
              />
              {name}
            </Stack>
          </IconLabel>
        );
      })}
    </Box>
  );
}

/** Slots down, stats across; each cell is that stat's share of the slot's
 *  rolls. One hue, deeper for a larger share — the deepest is the grid's
 *  largest share, so a lean shows however small the numbers are. */
function RollGrid({
  rolls,
  allRolls,
}: {
  rolls: readonly (RollBucket & { count: number })[];
  allRolls: readonly (RollBucket & { count: number })[];
}) {
  const t = useT();
  // `null` = every milestone together, the headline answer it opens on.
  const [milestone, setMilestone] = useState<number | null>(null);
  const grid = useMemo(() => rollGrid(rolls, milestone), [rolls, milestone]);
  // The axes come from every roll on record, so the table keeps one shape
  // whatever level or filter is on; only its cells follow the shown rolls.
  const axes = useMemo(() => rollGrid(allRolls, null), [allRolls]);
  const slots = [...axes.slots].sort((a, b) => slotOrderIndex(a) - slotOrderIndex(b));
  const keys = [...axes.statKeys].sort(
    (a, b) => byStatOrder(mainKeyAxis(a), mainKeyAxis(b)) || a.localeCompare(b),
  );
  const { heatCellH, heatCellMin, heatMaxAlpha, heatMinAlpha } = CONTROLS.gearStats;
  const statName = (key: string) => {
    const axis = mainKeyAxis(key);
    return axis < ANOM_BASE ? mainKeyLabel(key) : solverAxisLabel(axis, t);
  };
  const percent = (share: number) => t("optimizer.percent", { n: Math.round(share * 100) });

  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <WrapRow>
        <ToggleButton value="all" selected={milestone == null} onChange={() => setMilestone(null)}>
          {t("gearStats.allMilestones")}
        </ToggleButton>
        {rollMilestones(MAX_LEVEL).map((m) => (
          <ToggleButton
            key={m}
            value={m}
            selected={milestone === m}
            onChange={() => setMilestone(m)}
          >
            {t("gearStats.levelRow", { level: m })}
          </ToggleButton>
        ))}
      </WrapRow>
      <Box sx={{ overflowX: "auto" }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: `max-content repeat(${keys.length}, minmax(${heatCellMin}px, 1fr)) max-content`,
            gap: CONTROLS.gap.wrap,
            alignItems: "center",
          }}
        >
          <Box />
          {keys.map((k) => (
            <Stack
              key={k}
              direction="row"
              sx={{ alignItems: "center", justifyContent: "center", gap: CONTROLS.gap.wrap }}
            >
              {/* The stat's own colour as a dot — the same one the gear
                    cards paint it with; the name stays in the text ink. */}
              <Box
                sx={{
                  width: CONTROLS.dotSize,
                  height: CONTROLS.dotSize,
                  borderRadius: CONTROLS.circle,
                  flexShrink: 0,
                  bgcolor: [...STAT_COLORS, ...ANOM_STAT_COLORS][mainKeyAxis(k)],
                }}
              />
              <TruncatedText variant="hint" text={statName(k)} sx={{ color: "text.primary" }} />
            </Stack>
          ))}
          <Typography variant="hint" sx={{ textAlign: "right" }}>
            {t("gearStats.count")}
          </Typography>
          {slots.map((s) => {
            const total = grid.rowTotals.get(s) ?? 0;
            return [
              <TruncatedText key={`${s}|name`} variant="body" text={slotName(s)} />,
              ...keys.map((k) => {
                const n = grid.cells.get(`${s}|${k}`) ?? 0;
                const share = total > 0 ? n / total : 0;
                const depth = grid.peak > 0 ? share / grid.peak : 0;
                return (
                  <IconLabel
                    key={`${s}|${k}`}
                    bare
                    label={tNodes(
                      t,
                      "gearStats.cell",
                      { slot: slotName(s) },
                      { stat: <StatName axis={mainKeyAxis(k)} name={statName(k)} /> },
                    )}
                    detail={t("gearStats.cellTip", { count: n, total, share: percent(share) })}
                  >
                    <Box
                      sx={{
                        height: heatCellH,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: CONTROLS.microRadius,
                        bgcolor:
                          n > 0
                            ? withAlpha(
                                PALETTE_VAR.primary,
                                heatMinAlpha + (heatMaxAlpha - heatMinAlpha) * depth,
                              )
                            : "transparent",
                      }}
                    >
                      {n > 0 ? (
                        <Typography variant="hint" sx={{ color: "text.primary", ...TABULAR }}>
                          {percent(share)}
                        </Typography>
                      ) : (
                        <Typography variant="hint" sx={TABULAR}>
                          {NO_VALUE}
                        </Typography>
                      )}
                    </Box>
                  </IconLabel>
                );
              }),
              <Typography key={`${s}|n`} variant="hint" sx={{ textAlign: "right", ...TABULAR }}>
                {total > 0 ? total : NO_VALUE}
              </Typography>,
            ];
          })}
        </Box>
      </Box>
      <Typography variant="hint">
        {hoverMarks(t("gearStats.rowsNote", { all: t("gearStats.allMilestones") }))}
      </Typography>
    </Stack>
  );
}

/** One headline number with its label under it. */
function Figure({ label, value }: { label: string; value: string }) {
  return (
    <Stack>
      <Typography variant="label" sx={TABULAR}>
        {value}
      </Typography>
      <Typography variant="hint">{label}</Typography>
    </Stack>
  );
}
