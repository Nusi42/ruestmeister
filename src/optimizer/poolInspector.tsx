// The piece inspector (integrated into the Pool &
// Search panel): which gear pieces are actually WORTH CHECKING
// for the configured run — per piece, one of three verdicts:
//   · worth searching — survives dominance; the search will consider it;
//   · beaten — another piece is at least as good on every axis THIS run
//     measures (the band names that piece AND the stats it loses on; hover
//     shows the dominator's full card with both sides' totals);
//   · filtered out — never entered the pool (per-piece reason).
// Verdicts are per champion + current settings — a piece beaten here can
// still be the best pick for another champion or another run config.
//
// The browsing surface itself (SFC accordion + windowing, skeleton reveal,
// SFC sort and the set-filter grid) is the shared `gearGrid` — this file
// only buckets the pieces and paints the verdict bands.
//
// The Gear screen's SELLFILE section is mounted here too,
// because the two verdicts meeting on one screen is the useful
// conflict: the solver still wants this piece and the sellfile would sell it.
// The toggles read exactly as they do there — `useSfcMode` owns that reading
// for both surfaces, Compare included.

import { useMemo, useState } from "react";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import Typography from "@mui/material/Typography";
import {
  DEFAULT_GEAR_FAMILY_EXCLUSIVE,
  type HeroRow,
  type PoolPreview,
  type VerdictAxis,
} from "../api";
import {
  CollectionHeader,
  ColorDot,
  collectionSummary,
  CountBadge,
  FILL_HEIGHT,
  FilterBar,
  HoverCard,
  IconLabel,
  StatName,
  TRUNCATES,
  TruncatedText,
} from "../components";
import { type FilterDim, type FilterSection, toggleIn, useFilterSet } from "../filters/core";
import {
  GEAR_CATALOG,
  GEAR_DIMS,
  GEAR_SECTIONS,
  gearFamily,
  GearFamilyToggles,
  type GearFilterCtx,
  gearTags,
  pieceSourceIndex,
  setsOn,
} from "../filters/gearDims";
import { type I18nKey, type TranslateFn, useT } from "../i18n";
import { manualMark } from "../pageManual";
import { useSavedFilters } from "../filters/presets";
import { useSfcMode, useSfcVerdicts } from "../filters/sfcVerdicts";
import { usePruneTagFilter } from "../filters/tagFilter";
import { useApp } from "../state";
import { CONTROLS } from "../theme";
import { PieceCard } from "./gearDetail";
import {
  GearAccordionGrid,
  type GearCell,
  type GearGridView,
  GearSelectionActions,
} from "./gearGrid";
import {
  type AccountData,
  type Tags,
  fmtStatAmount,
  type ShapeCeiling,
  shapeCeiling,
  theorycraftPiece,
  type OptimizerSettings,
  setName,
  slotName,
  solverAxisLabel,
  type UiPiece,
  usedTags as usedTagsOf,
} from "./model";

const G = CONTROLS.gearCard;
const I = CONTROLS.inspector;

/** The verdict a piece earned against this run — the panel's own filter
 *  dimension, alongside slot and set. */
export type Bucket = "search" | "beaten" | "filtered";

/**
 * The verdict options, in the order the flyout lists them: best news first.
 * The COPY here is the one place each verdict is named — the flyout option,
 * the resting chip and the card's own band all read it, so the three can
 * never disagree. A module-level table holds catalog KEYS (it cannot call a
 * hook); every row is translated where it renders. `color` is a STATE channel
 * the theme paints; the call site only says which state this is.
 */
const BUCKETS = [
  {
    id: "search",
    label: "pool.worthSearching",
    color: "success",
    detail: "pool.worthSearchingDetail",
  },
  {
    id: "beaten",
    label: "pool.beaten",
    color: "warning",
    detail: "pool.beatenDetail",
  },
  {
    id: "filtered",
    label: "pool.filteredOut",
    color: undefined,
    detail: "pool.filteredOutDetail",
  },
] as const satisfies readonly {
  id: Bucket;
  label: I18nKey;
  color?: "success" | "warning";
  detail: I18nKey;
}[];

/** What the panel is FOR, and so what it shows until asked otherwise. */
const BUCKET_DEFAULT: Bucket = "search";

/** Per-piece drop reasons (serde camelCase of pool::DropReason) → the catalog
 *  KEY that answers "why is this piece ignored?" in the user's language — no
 *  solver trivia. A module table holds KEYS; the row translates where it
 *  renders (`reasonText` below). */
const REASON_KEY: Record<string, I18nKey> = {
  slotDisabled: "pool.reasonSlotDisabled",
  ascensionLocked: "pool.reasonAscensionLocked",
  factionLocked: "pool.reasonFactionLocked",
  setExcluded: "pool.reasonSetExcluded",
  setNotRequired: "pool.reasonSetNotRequired",
  ownerExcluded: "pool.reasonOwnerExcluded",
  tagProtected: "pool.reasonTagProtected",
  pieceProtected: "pool.reasonPieceProtected",
  tagFiltered: "pool.reasonTagFiltered",
  mainNotAllowed: "pool.reasonMainNotAllowed",
  mainNarrowed: "pool.reasonMainNarrowed",
  inboxExcluded: "pool.reasonInboxExcluded",
};

/** A drop reason as words. An unknown reason (a solver newer than this build)
 *  falls back to the raw serde name — a handle, not prose, so it is
 *  deliberately not translated. */
function reasonText(reason: string, t: TranslateFn): string {
  const key = REASON_KEY[reason];
  return key
    ? t(key, { protectTags: t("pool.protectTags"), filter: t("pool.onlyTaggedGear") })
    : reason;
}

export type VerdictRow = {
  piece: UiPiece;
  /** The piece AS THE RUN SCORES IT — the theorycrafted variant when the
   *  settings changed it (same object as `piece` otherwise). */
  shown: UiPiece;
  /** Which halves of `shown`'s upgrade state are a CEILING (lower steps
   *  compete in the search) — null when the shape is a commitment. */
  ceiling: ShapeCeiling | null;
  bucket: Bucket;
  /** Dominating piece (bucket "beaten"). */
  beatenBy: UiPiece | null;
  /** The dominator as scored (see `shown`). */
  beatenByShown: UiPiece | null;
  /** `ceiling`, for the dominator's hover card. */
  beatenByCeiling: ShapeCeiling | null;
  /** The axes this run counts, with both sides' effective totals — the WHY
   *  behind `beatenBy` (bucket "beaten"). */
  axes: VerdictAxis[] | null;
  /** Drop-reason copy, already translated (bucket "filtered"). */
  reason: string | null;
};

// ---------------------------------------------------------------------------
// verdict bands
// ---------------------------------------------------------------------------

/** The dominator's per-axis advantages, in display units. Formatted-value
 *  comparison doubles as the noise floor: a difference the UI would round
 *  away reads as a tie. */
function whyParts(axes: VerdictAxis[], t: TranslateFn): { wins: string[]; ties: string[] } {
  const wins: string[] = [];
  const ties: string[] = [];
  for (const a of axes) {
    const label = solverAxisLabel(a.stat, t);
    if (
      a.dominator > a.own &&
      fmtStatAmount(a.stat, a.dominator) !== fmtStatAmount(a.stat, a.own)
    ) {
      wins.push(`${label} +${fmtStatAmount(a.stat, a.dominator - a.own)}`);
    } else {
      ties.push(label);
    }
  }
  return { wins, ties };
}

/** Hanging indent for a band's second line: the dot plus the row gap that
 *  follows it, so the why-line starts under the verdict TEXT and the dot
 *  keeps a column of its own. Derived, not a magic 12 — it tracks both
 *  constants. */
const WHY_INDENT = `calc(${CONTROLS.dotSize}px + ${CONTROLS.gap.wrap * 8}px)`;

/** The verdict as a tinted BAND under the card (the
 *  bare text row read as an afterthought): bucket-colored border + wash,
 *  the verdict line bold, the why-line under it. Reserved height — cards
 *  reveal and tooltips come and go, rows never shift. */
export function VerdictBand({
  row,
  data,
  heroOf,
}: {
  row: VerdictRow;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  const palette = row.bucket === "search" ? "success" : row.bucket === "beaten" ? "warning" : null;
  const band = (children: React.ReactNode) => (
    <Stack
      sx={{
        justifyContent: "center",
        ...FILL_HEIGHT,
        // The band is a flex ITEM of the card column too — without this it
        // sizes to its longest line and the why-caption spills past the
        // tinted frame instead of ellipsing.
        ...TRUNCATES,
        px: G.pad,
        borderRadius: G.radius,
        border: CONTROLS.hairline,
        borderColor: palette ? `${palette}.main` : "divider",
        bgcolor: palette
          ? `rgba(var(--mui-palette-${palette}-mainChannel) / ${I.verdictBgAlpha})`
          : "action.hover",
      }}
    >
      {children}
    </Stack>
  );
  if (row.bucket === "beaten" && row.beatenBy) {
    const b = row.beatenBy;
    const why = row.axes ? whyParts(row.axes, t) : { wins: [], ties: [] };
    return (
      <HoverCard
        placement="right"
        fill
        content={
          <Stack spacing={CONTROLS.gap.wrap} sx={{ minWidth: G.minW }}>
            <PieceCard
              piece={row.beatenByShown ?? b}
              real={row.beatenByShown !== b ? b : undefined}
              ceiling={row.beatenByCeiling}
              data={data}
              heroOf={heroOf}
            />
            {row.axes && row.axes.length > 0 && (
              <Typography variant="label" component="div">
                {/* Both sides' totals on every stat this run counts —
                    percent rolls resolved on this champion. */}
                {row.axes.map((a) => (
                  <div key={a.stat}>
                    <StatName axis={a.stat} name={solverAxisLabel(a.stat, t)} />:{" "}
                    {fmtStatAmount(a.stat, a.own)} → {fmtStatAmount(a.stat, a.dominator)}
                  </div>
                ))}
              </Typography>
            )}
          </Stack>
        }
      >
        {band(
          <>
            <Stack
              direction="row"
              spacing={CONTROLS.gap.wrap}
              sx={{ alignItems: "center", ...TRUNCATES }}
            >
              <ColorDot badgeColor="warning" />
              {/* One WHOLE key per case — with a set and without — so the
                  clause can be reordered rather than spliced. The slot, the
                  level and the set are the GAME'S own vocabulary. */}
              <Typography variant="label" noWrap sx={{ fontWeight: 600, ...TRUNCATES }}>
                {t(b.set !== 0 ? "pool.beatenByWithSet" : "pool.beatenBy", {
                  slot: slotName(b.slot),
                  level: b.level,
                  set: b.set !== 0 ? setName(b.set, t) : "",
                })}
              </Typography>
            </Stack>
            {/* A long loses-list is the one that overflows in practice — it
                ellipses here, and the hover card below spells out every
                axis in full, so nothing is lost by cutting it. */}
            <Typography variant="hint" noWrap sx={{ pl: WHY_INDENT, ...TRUNCATES }}>
              {why.wins.length > 0
                ? t("pool.loses", { stats: why.wins.join(" · ") })
                : t("pool.equalOnEveryStat")}
            </Typography>
          </>,
        )}
      </HoverCard>
    );
  }
  if (row.bucket === "search") {
    return band(
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <ColorDot badgeColor="success" />
        <TruncatedText variant="label" sx={{ fontWeight: 600 }} text={t("pool.worthSearching")} />
      </Stack>,
    );
  }
  return band(
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", ...TRUNCATES }}>
      <ColorDot />
      {/* Free-text reason — the longest of the three bands. */}
      <TruncatedText variant="hint" text={row.reason ?? t("pool.filteredOut")} />
    </Stack>,
  );
}

// ---------------------------------------------------------------------------
// the panel
// ---------------------------------------------------------------------------

/** What the verdict dimension needs on top of the shared gear ctx: each
 *  piece's bucket (indexed) and the per-bucket totals for the badges. */
export type PoolFilterCtx = GearFilterCtx & {
  bucketOf: (p: UiPiece) => Bucket;
  counts: Record<Bucket, number>;
};

/**
 * Candidates is a filter like any other: its options
 * live in the flyout beside Slots and Sets, and the resting bar names the
 * selection as a chip. Only a NON-DEFAULT selection is worth a chip — "worth
 * searching" alone is what the panel is for, so it stays silent (the default
 * value IS that, and an unchanged dimension wears no chip). The last bucket
 * on cannot be switched off — an empty verdict set would show nothing.
 */
export const poolVerdict: FilterDim<UiPiece, Set<Bucket>, PoolFilterCtx> = {
  id: "verdict",
  section: "verdict",
  defaultValue: new Set([BUCKET_DEFAULT]),
  optionKey: (p, ctx) => ctx.bucketOf(p),
  predicate: (v, ctx) => (p) => v.has(ctx.bucketOf(p)),
  chip: (v, ctx) =>
    BUCKETS.filter((b) => v.has(b.id))
      .map((b) => ctx.t(b.label))
      .join(" · "),
  Control: ({ value, onChange, ctx }) => (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ flexWrap: "wrap" }}>
      {/* These toggles WEAR their label, so the hover explains rather than
          names — IconLabel is the icon-only idiom. */}
      {BUCKETS.map((b) => {
        const on = value.has(b.id);
        const last = on && value.size === 1;
        return (
          <IconLabel key={b.id} label={ctx.t(last ? "pool.lastGroupStays" : b.detail)}>
            <span>
              <ToggleButton
                {...manualMark(b.label)}
                value={b.id}
                color={b.color}
                selected={on}
                disabled={last}
                onChange={() => onChange(toggleIn(value, b.id))}
              >
                {ctx.t(b.label)}
                <CountBadge label={ctx.counts[b.id]} color={b.color} />
              </ToggleButton>
            </span>
          </IconLabel>
        );
      })}
    </Stack>
  ),
};

/** Candidates leads because it is the coarsest cut of the pool. */
const POOL_SECTIONS: FilterSection<PoolFilterCtx>[] = [
  { id: "verdict", label: "filter.candidates" },
  ...GEAR_SECTIONS,
];
const POOL_DIMS = [poolVerdict, ...GEAR_DIMS] as const;

export function PoolInspectorPanel({
  data,
  heroOf,
  onSaveTags,
  preview,
  settings,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  preview: PoolPreview;
  /** The run config the verdicts follow — its theorycraft shows on the
   *  cards (the verdicts themselves already scored with it Rust-side). */
  settings: OptimizerSettings;
}) {
  const t = useT();
  // Group count + collapse control, reported up by the accordion so this
  // panel's header states them (same contract as the Gear screen).
  const [gridView, setGridView] = useState<GearGridView | null>(null);
  // One pass over the account's pieces: every owned piece lands in exactly
  // one bucket (pool → search/beaten via the solver verdicts, the rest via
  // the pool report's per-piece drop reasons; kept-slot pieces read as
  // their own filter reason — they ride along in every build).
  const rows = useMemo<VerdictRow[]>(() => {
    const byId = new Map(data.pieces.map((p) => [p.id, p] as const));
    const verdictById = new Map((preview.verdicts ?? []).map((v) => [v.id, v] as const));
    const reasonById = new Map(preview.report.droppedPieces);
    const fixed = new Set(preview.report.fixedPieceIds);
    // Cards show pieces as the run AIMS to score them — glyph floors plus
    // the pool transforms' implied upgrade state (dropped pieces never
    // entered the run, so they stay their real selves). Ascension is a slot
    // CANDIDATE set here — which one wins is decided per build at run time,
    // so the pre-run grid shows the piece's own ascension stat, not a pick.
    const shownOf = (p: UiPiece) => theorycraftPiece(p, settings);
    const ceilingOf = (p: UiPiece) => shapeCeiling(p, settings);
    const out: VerdictRow[] = [];
    for (const piece of data.pieces) {
      if (fixed.has(piece.id)) {
        out.push({
          piece,
          shown: shownOf(piece),
          ceiling: ceilingOf(piece),
          bucket: "filtered",
          beatenBy: null,
          beatenByShown: null,
          beatenByCeiling: null,
          axes: null,
          reason: t("pool.keptSlot"),
        });
        continue;
      }
      const reason = reasonById.get(piece.id);
      if (reason !== undefined) {
        out.push({
          piece,
          shown: piece,
          ceiling: null,
          bucket: "filtered",
          beatenBy: null,
          beatenByShown: null,
          beatenByCeiling: null,
          axes: null,
          reason: reasonText(reason, t),
        });
        continue;
      }
      const verdict = verdictById.get(piece.id);
      if (verdict) {
        const beatenBy = verdict.beatenBy != null ? (byId.get(verdict.beatenBy) ?? null) : null;
        out.push({
          piece,
          shown: shownOf(piece),
          ceiling: ceilingOf(piece),
          bucket: verdict.beatenBy == null ? "search" : "beaten",
          beatenBy,
          beatenByShown: beatenBy ? shownOf(beatenBy) : null,
          beatenByCeiling: beatenBy ? ceilingOf(beatenBy) : null,
          axes: verdict.axes,
          reason: null,
        });
      }
      // Pool pieces without verdicts (champion not captured yet) stay out —
      // the host renders a hint instead of this panel in that state.
    }
    return out;
  }, [data, preview, settings, t]);

  const counts = useMemo(() => {
    const c: Record<Bucket, number> = { search: 0, beaten: 0, filtered: 0 };
    for (const r of rows) c[r.bucket] += 1;
    return c;
  }, [rows]);

  /** Per-slot pool reading for the slot options' hover plates — this is
   *  where the Gear pool card's per-slot text wall went:
   *  in the pool = passes the filters, worth = not beaten. */
  const slotCounts = useMemo(() => {
    const m = new Map<number, { pool: number; worth: number }>();
    for (const r of rows) {
      const c = m.get(r.piece.slot) ?? { pool: 0, worth: 0 };
      if (r.bucket !== "filtered") c.pool += 1;
      if (r.bucket === "search") c.worth += 1;
      m.set(r.piece.slot, c);
    }
    return m;
  }, [rows]);

  const bucketOf = useMemo(() => {
    const m = new Map(rows.map((r) => [r.piece.id, r.bucket] as const));
    return (p: UiPiece) => m.get(p.id) ?? "filtered";
  }, [rows]);
  const sourceOf = useMemo(() => pieceSourceIndex(data.champions), [data.champions]);
  const { config, syncEpoch, sellfileEpoch } = useApp();
  // What the last uploaded sellfile says about this account's gear — the same
  // source the Gear screen reads, judged against the account this panel shows.
  // Re-read on the sync epoch, so gear synced after the upload is judged too.
  const {
    lookup: sfcVerdict,
    pieceLookup: sfcPiece,
    hasSafeguards: sfcHasSafeguards,
  } = useSfcVerdicts(data.accountId ?? null, syncEpoch, sellfileEpoch);
  const familyExclusive = config?.gear.family_exclusive ?? DEFAULT_GEAR_FAMILY_EXCLUSIVE;
  const pieces = useMemo(() => rows.map((r) => r.piece), [rows]);
  const setsPresent = useMemo(() => setsOn(pieces), [pieces]);
  const usedTags = useMemo(
    () =>
      usedTagsOf(
        data.tags,
        "gear",
        pieces.map((p) => p.id),
      ),
    [data.tags, pieces],
  );
  const baseCtx = useMemo<PoolFilterCtx>(
    () => ({
      t,
      setsPresent,
      sourceOf,
      familyExclusive,
      tags: data.tags,
      usedTags,
      // The inspector lists the pieces THIS RUN judged, and a run that leaves
      // inbox gear out has none to show — so the ownership control never
      // belongs here, whatever the account holds. A run that opted IN shows
      // them as ordinary candidates, which is what it asked for.
      hasInboxGear: false,
      // The sellfile section is MOUNTED here too. It was
      // once left off as a different question, but the two verdicts meeting on
      // one screen is exactly the conflict worth seeing: the solver still
      // wants this piece and the sellfile would sell it. Same dimensions as
      // the Gear screen, read the same way (`useSfcMode`), so a saved filter
      // carries across and the vocabulary never forks.
      sfcVerdict,
      sfcHasSafeguards,
      bucketOf,
      counts,
      slotDetail: (s) => {
        const c = slotCounts.get(s);
        return c && t("pool.slotDetail", { pool: c.pool, worth: c.worth });
      },
    }),
    [
      t,
      setsPresent,
      sourceOf,
      familyExclusive,
      data.tags,
      usedTags,
      sfcVerdict,
      sfcHasSafeguards,
      bucketOf,
      counts,
      slotCounts,
    ],
  );
  // The inspector's filter RETAINS for the app's lifetime
  // — its own state, never shared with the Gear screen's.
  const filter = useFilterSet<UiPiece, PoolFilterCtx>(
    "poolInspector",
    POOL_DIMS,
    POOL_SECTIONS,
    baseCtx,
    pieces,
  );
  // Same catalog as the Gear screen: a saved gear filter works here too, and
  // the one dimension only this panel mounts rides along in anything saved
  // from it.
  const saved = useSavedFilters(GEAR_CATALOG, filter);
  // A tag that stops being offered drops out of this retained filter too
  // (see `usePruneTagFilter`).
  usePruneTagFilter(gearTags, usedTags, filter.get, filter.set, pieces);
  // How the sellfile toggles read — shared with the Gear screen (`useSfcMode`),
  // so Compare behaves identically on both surfaces.
  const { shown } = useSfcMode(filter, sfcPiece);

  const cells = useMemo<GearCell[]>(() => {
    // The sellfile mode picks the rows (it can widen as well as narrow —
    // Compare shows a sold piece's alternatives), so the run's own rows are
    // looked up by id afterwards rather than filtered here.
    const rowById = new Map(rows.map((r) => [r.piece.id, r] as const));
    return shown(pieces).flatMap(({ piece, sfc }) => {
      const r = rowById.get(piece.id);
      return r == null
        ? []
        : [
            {
              piece: r.shown,
              real: r.shown !== r.piece ? r.piece : undefined,
              ceiling: r.ceiling,
              ...sfc,
              footer: <VerdictBand row={r} data={data} heroOf={heroOf} />,
            },
          ];
    });
  }, [rows, pieces, shown, data, heroOf]);

  return (
    // Full-height host, like the Gear screen: the header keeps its size and
    // the grid's own viewport takes the rest.
    <Stack spacing={CONTROLS.gap.toolbar} sx={FILL_HEIGHT}>
      {/* The Gear screen's header, exactly: one
          filter row — Filter + chips + count on the left, Collapse all at
          the right edge. Verdict is a filter dimension like slot and set, so
          it lives in the flyout with them and states itself as a chip; the
          toolbar row above carries only what is NOT a filter. */}
      <CollectionHeader
        actions={
          gridView != null && (
            <>
              {gridView.selected > 0 && (
                <Typography variant="hint">
                  {t("pool.selected", { count: gridView.selected })}
                </Typography>
              )}
              {/* The Gear screen's selection verbs, exactly — the grid is the
                  same component, so the header that sits over it speaks the
                  same row of buttons. */}
              <GearSelectionActions view={gridView} />
            </>
          )
        }
        filter={
          /* Same count phrasing as the Gear screen and the roster. */
          <FilterBar
            chips={filter.chips}
            summary={collectionSummary({
              shown: cells.length,
              total: rows.length,
              noun: "noun.pieces",
              groups: gridView?.groups,
              t,
            })}
            onClearAll={filter.clearAll}
            saved={saved}
            quick={
              <GearFamilyToggles
                value={filter.get(gearFamily)}
                onChange={(v) => filter.set(gearFamily, v)}
                exclusive={familyExclusive}
              />
            }
          >
            {filter.renderPanel()}
          </FilterBar>
        }
      />
      {/* `fill`: the scroll box takes the leftover height instead of the
          fixed 64vh workspace — the panel is the whole tab here. */}
      <GearAccordionGrid
        cells={cells}
        data={data}
        heroOf={heroOf}
        onSaveTags={onSaveTags}
        hasFooters
        fill
        onView={setGridView}
      />
    </Stack>
  );
}
