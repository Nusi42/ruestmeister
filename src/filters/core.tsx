// The ONE filter registry every collection surface speaks ("Deep Filters"): a filter DIMENSION is described once — its
// default, its predicate, its chip, its control — and a surface merely lists
// which dimensions it mounts. `useFilterSet` then owns the retained state,
// composes the AND-of-dimensions predicate, builds the FilterBar chips and
// renders the sectioned option panel. Adding a filter = one descriptor in one
// catalog (`champDims.tsx` / `gearDims.tsx`); no surface changes.
//
// Semantics every dimension shares:
//   · empty / default = no narrowing; the resting bar shows a chip only for
//     an ACTIVE dimension;
//   · multi-selects narrow to the UNION of what is on; selecting EVERY option
//     of a finite vocabulary collapses back to the default (a "match all" is
//     no filter, so it must not wear a chip);
//   · "clear all" returns each dimension to its default — a surface may hand
//     in per-dimension defaults (the champ list opens where Settings says).

import { useCallback, useMemo, type FC, type ReactNode } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import CloseRounded from "@mui/icons-material/CloseRounded";
import {
  type FilterBarChip,
  IconLabel,
  InfoTip,
  TipContent,
  TruncatedText,
  MeasuredHover,
  bracketSx,
} from "../components";
import { useT, type I18nKey } from "../i18n";
import { CONTROLS } from "../theme";
import { useSessionState } from "../uiSession";

/** One group of the option panel — dimensions declare which they belong to. */
export type FilterSection<Ctx = unknown> = {
  id: string;
  /** A catalog KEY — a descriptor is a module constant and cannot call a
   *  hook, so it NAMES its text and the panel translates it. */
  label: I18nKey;
  /** Optional live text beside the title, in the hint voice — for what the
   *  section is working FROM rather than what it filters. The Sellfile
   *  section names the file and its rule count this way, so the user can
   *  tell WHICH export is judging without opening anything.
   *
   *  Takes the context (not a plain string) for the same reason `hidden`
   *  does: a section descriptor is a module constant and cannot call a hook,
   *  so it reads what it needs off the context the panel already holds.
   *  Returning null shows no note at all. */
  note?: (ctx: Ctx) => string | null;
};

/** Option value → how many rows carry it UNDER THE OTHER filters — what a
 *  control shows on hover and what it DISABLES at zero. */
export type OptionCounts = Map<string | number, number>;

export type FilterControlProps<V, Ctx> = {
  value: V;
  onChange: (next: V) => void;
  ctx: Ctx;
  /** Present when the dimension declares `optionKey`. */
  counts?: OptionCounts;
};

/**
 * One filter dimension. `Row` is what the predicate sees, `V` the retained
 * value, `Ctx` whatever the surface knows that the dimension needs (option
 * lists with counts, the account, a wearer index). Descriptors are static
 * module constants — a surface never builds one per render.
 */
export type FilterDim<Row, V, Ctx> = {
  id: string;
  section: string;
  /** The row's label in the panel's label column, as a catalog KEY. A
   *  dimension WITHOUT one renders bare and lays out its own rows (grouped
   *  tile walls) — see `FilterRow`. */
  label?: I18nKey;
  /** What the row's figure IS, behind an ⓘ beside its label (catalog KEYS,
   *  read as `TipContent`): for a dimension its options cannot explain. */
  info?: { lead: I18nKey; points?: readonly I18nKey[]; note?: I18nKey };
  defaultValue: V;
  /** The rows this value lets through; null = the dimension is not narrowing
   *  (skipped entirely — no per-row cost). */
  predicate: (value: V, ctx: Ctx) => ((row: Row) => boolean) | null;
  /** The resting bar's chip label for an active value; null = no chip (the
   *  search field is its own visible statement). */
  chip?: (value: V, ctx: Ctx) => ReactNode | null;
  /** The panel control; a dimension without one is driven elsewhere. */
  Control?: FC<FilterControlProps<V, Ctx>>;
  /** Survives "clear all" (the search query — its field stays in view). */
  sticky?: boolean;
  /** Not offered on this surface right now (a vocabulary with one entry). */
  hidden?: (ctx: Ctx) => boolean;
  /** Overrides the structural default-equality test for "is this active". */
  isActive?: (value: V, defaultValue: V) => boolean;
  /** Which option value(s) a row belongs to — lets the registry count rows
   *  per option under the OTHER dimensions, so every option's hover states
   *  its live match count and an option no row can reach is DISABLED (never
   *  hidden — the panel must not reflow as filters change). */
  optionKey?: (row: Row, ctx: Ctx) => Iterable<string | number> | string | number | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a catalog holds dims of every value type
export type AnyDim<Row, Ctx> = FilterDim<Row, any, Ctx>;

/** Structural equality over the value shapes dimensions use: primitives,
 *  Sets, arrays, plain objects thereof. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  if (a != null && b != null && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    return (
      ka.length === kb.length &&
      ka.every((k) =>
        sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
      )
    );
  }
  return false;
}

/** A stable JSON key over any dimension value (Sets spread) — the scroll
 *  reset key of a virtualized list needs a value that CHANGES when a Set
 *  does; `JSON.stringify(new Set())` is `{}` for every set alike. */
export function serializeValue(v: unknown): unknown {
  if (v instanceof Set) return [...v];
  if (Array.isArray(v)) return v.map(serializeValue);
  if (v != null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>))
      out[k] = serializeValue(val);
    return out;
  }
  return v;
}

/** The set-toggle helper every multi-select shares (was copied five times). */
export function toggleIn<T>(set: Set<T>, v: T): Set<T> {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
}

/** A multi-select over a FINITE vocabulary collapses to "no filter" once
 *  every option is on — same rows, no chip, no per-row work. */
export function collapseFull<T>(set: Set<T>, all: readonly T[]): Set<T> {
  return all.length > 0 && all.every((o) => set.has(o)) ? new Set() : set;
}

// --------------------------- saved-filter algebra ---------------------------
// A saved filter (`src/filters/presets.tsx`) has to do three things to a
// dimension's value without knowing what that value IS: write it to disk, add
// it to whatever the bar already narrows by, and take it away again. All three
// are structural, over exactly the value shapes dimensions use — a Set, a
// Range tuple, a search string, or a plain object of those (`StatDemand`,
// `RollDemand`). A dimension declares nothing extra.
// ----------------------------------------------------------------------------

/** A Set on its way to disk. Tagged rather than written as a bare array
 *  because `RollDemand.perStat` holds Sets under keys no default names, so
 *  the value must say what it is instead of being matched to a template. */
type EncodedSet = { __set: unknown[] };

const isEncodedSet = (v: unknown): v is EncodedSet =>
  v != null && typeof v === "object" && Array.isArray((v as EncodedSet).__set);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Set);

/** A dimension value as JSON — the form a saved filter stores. */
export function encodeValue(v: unknown): unknown {
  if (v instanceof Set) return { __set: [...v].map(encodeValue) };
  if (Array.isArray(v)) return v.map(encodeValue);
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = encodeValue(val);
    return out;
  }
  return v;
}

/** The inverse — what `encodeValue` wrote, back as a live value. */
export function decodeValue(v: unknown): unknown {
  if (isEncodedSet(v)) return new Set(v.__set.map(decodeValue));
  if (Array.isArray(v)) return v.map(decodeValue);
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = decodeValue(val);
    return out;
  }
  return v;
}

/** What a key of a plain-object value defaults to when the default object
 *  does not name it (`RollDemand.perStat`, whose keys are stats). */
function defaultFor(def: unknown, add: unknown): unknown {
  return def === undefined && add instanceof Set ? new Set() : def;
}

/**
 * The saved value ADDED to what the surface already narrows by.
 *
 * Sets union — that is what "merge" means for a multi-select. With one
 * exception that matters: a dimension RESTING at a non-empty default (the
 * champion places, the gear family) is taken over outright, because unioning
 * into "all three places" says nothing at all. Anything else — a range, the
 * search text — is a statement, so the saved one wins.
 */
export function mergeValue(cur: unknown, add: unknown, def: unknown): unknown {
  if (sameValue(add, def)) return cur;
  if (add instanceof Set) {
    const at = cur instanceof Set ? cur : new Set<unknown>();
    if (def instanceof Set && def.size > 0 && sameValue(at, def)) return new Set(add);
    return new Set([...at, ...add]);
  }
  if (isPlainObject(add)) {
    const at = isPlainObject(cur) ? cur : {};
    const out: Record<string, unknown> = { ...at };
    for (const [k, v] of Object.entries(add)) {
      const d = defaultFor(isPlainObject(def) ? def[k] : undefined, v);
      out[k] = mergeValue(at[k] ?? d, v, d);
    }
    return out;
  }
  return add;
}

/** The saved value TAKEN BACK OFF — clicking a pinned filter that is already
 *  applied. A set the subtraction empties lands on the default rather than on
 *  nothing, so a place or family filter cannot be toggled into "no rows". */
export function liftValue(cur: unknown, add: unknown, def: unknown): unknown {
  if (sameValue(add, def)) return cur;
  if (add instanceof Set) {
    if (!(cur instanceof Set)) return def;
    const out = new Set([...cur].filter((v) => !add.has(v)));
    return out.size === 0 ? def : out;
  }
  if (isPlainObject(add)) {
    if (!isPlainObject(cur)) return def;
    const out: Record<string, unknown> = { ...cur };
    for (const [k, v] of Object.entries(add)) {
      const d = defaultFor(isPlainObject(def) ? def[k] : undefined, v);
      out[k] = liftValue(cur[k] ?? d, v, d);
    }
    return out;
  }
  return sameValue(cur, add) ? def : cur;
}

/** Whether everything the saved value asks for is already in force — what
 *  makes a pinned button read as ON, and what turns its next click into a
 *  lift rather than another merge. */
export function holdsValue(cur: unknown, add: unknown, def: unknown): boolean {
  if (sameValue(add, def)) return true;
  if (add instanceof Set) {
    if (!(cur instanceof Set)) return false;
    // A dimension still resting at a non-empty default is NOT holding the
    // saved value — merging would take it over, so it cannot already be on.
    if (def instanceof Set && def.size > 0 && sameValue(cur, def)) return false;
    return [...add].every((v) => cur.has(v));
  }
  if (isPlainObject(add)) {
    if (!isPlainObject(cur)) return false;
    return Object.entries(add).every(([k, v]) => {
      const d = defaultFor(isPlainObject(def) ? def[k] : undefined, v);
      return holdsValue(cur[k] ?? d, v, d);
    });
  }
  return sameValue(cur, add);
}

export type FilterSet<Row, Ctx> = {
  /** Current value of a dimension (its default when never touched). */
  get: <V>(dim: FilterDim<Row, V, Ctx>) => V;
  set: <V>(dim: FilterDim<Row, V, Ctx>, next: V) => void;
  /** Write SEVERAL dimensions in one go, keyed by dimension id — a saved
   *  filter applied or lifted (`src/filters/presets.tsx`). One state write, so
   *  the whole change lands in a single render. */
  patch: (values: Record<string, unknown>) => void;
  /** The dimensions this surface actually MOUNTS right now — the catalog
   *  minus whatever `hidden` takes off this surface — and their defaults.
   *  What a saved filter is written from and read back onto: a dimension the
   *  bar does not offer must not be written into a preset (it wears no chip
   *  and narrows nothing here), nor be set by one. */
  dims: readonly AnyDim<Row, Ctx>[];
  /** Whether a dimension is narrowing right now (its own `isActive` when it
   *  has one). What decides which dimensions a "save as" writes down. */
  isActive: (dim: AnyDim<Row, Ctx>) => boolean;
  /** Row filter: the AND of every active dimension. */
  predicate: (row: Row) => boolean;
  /** The same, with one dimension left out — what an option list with
   *  counts asks (the sets offered are those present under the OTHER
   *  filters). */
  predicateWithout: (dimId: string) => (row: Row) => boolean;
  chips: FilterBarChip[];
  clearAll: () => void;
  /** Whether anything narrows (beyond the sticky search). */
  active: boolean;
  /** Per-option row counts under the other dimensions (see `optionKey`). */
  counts: (dimId: string) => OptionCounts | undefined;
  /** Changes whenever any value does — for view/scroll keys. */
  key: string;
  /** The sectioned option panel, ready to drop into a FilterBar. A surface
   *  whose option lists depend on the filter itself (set counts under the
   *  OTHER filters) hands the completed ctx in here — the predicates above
   *  never read those parts, so the base ctx the hook took carries a
   *  placeholder for them. */
  renderPanel: (ctx?: Ctx) => ReactNode;
};

/**
 * Owns a surface's filter state (retained for the app's lifetime under
 * `surfaceKey`, like every other filter/sort/view state) and derives
 * everything the surface renders from it.
 *
 * A surface that should OPEN with a non-default value (the champ list's
 * places-shown come from Settings) SEEDS the retained state once via `set`
 * (gated on `hasSessionState`) rather than overriding the default: a
 * configured default that also became what "clear" returns to made the place
 * chip uncleareable — the default is just the
 * default, and every clear path lands on it.
 */
export function useFilterSet<Row, Ctx>(
  surfaceKey: string,
  dims: readonly AnyDim<Row, Ctx>[],
  sections: readonly FilterSection<Ctx>[],
  ctx: Ctx,
  /** The whole collection this surface filters — the option counts are
   *  tallied over it (under the other dimensions). */
  rows: readonly Row[],
): FilterSet<Row, Ctx> {
  const [values, setValues] = useSessionState<Record<string, unknown>>(
    `${surfaceKey}:filters`,
    () => ({}),
  );

  const defaultOf = useCallback((dim: AnyDim<Row, Ctx>): unknown => dim.defaultValue, []);
  const get = useCallback(
    <V,>(dim: FilterDim<Row, V, Ctx>): V =>
      (dim.id in values ? values[dim.id] : defaultOf(dim)) as V,
    [values, defaultOf],
  );
  const set = useCallback(
    <V,>(dim: FilterDim<Row, V, Ctx>, next: V) =>
      setValues((prev) => ({ ...prev, [dim.id]: next })),
    [setValues],
  );
  const patch = useCallback(
    (next: Record<string, unknown>) => setValues((prev) => ({ ...prev, ...next })),
    [setValues],
  );

  // What this surface OFFERS. `predicate`, `chips` and `active` all skip a
  // hidden dimension, so anything reading the catalog from outside (saved
  // filters) must skip it too — otherwise a preset saves, and later sets, a
  // value that no chip states, no control clears and no row sees.
  const mountedDims = useMemo(() => dims.filter((d) => !d.hidden?.(ctx)), [dims, ctx]);

  const isActive = useCallback(
    (dim: AnyDim<Row, Ctx>): boolean => {
      const v = get(dim);
      const d = defaultOf(dim);
      return dim.isActive ? dim.isActive(v, d) : !sameValue(v, d);
    },
    [get, defaultOf],
  );

  const compose = useCallback(
    (skip?: string) => {
      const preds: ((row: Row) => boolean)[] = [];
      for (const dim of dims) {
        if (dim.id === skip || dim.hidden?.(ctx)) continue;
        const p = dim.predicate(get(dim), ctx);
        if (p) preds.push(p);
      }
      if (preds.length === 0) return () => true;
      return (row: Row) => preds.every((p) => p(row));
    },
    [dims, ctx, get],
  );
  const predicate = useMemo(() => compose(), [compose]);
  const predicateWithout = compose;

  // Per-option counts, each dimension tallied over the rows the OTHER
  // dimensions let through. One pass per counting dimension per change —
  // linear in rows, and only dimensions that declare an optionKey pay.
  const allCounts = useMemo(() => {
    const out = new Map<string, OptionCounts>();
    for (const dim of dims) {
      if (!dim.optionKey || dim.hidden?.(ctx)) continue;
      const pass = compose(dim.id);
      const m: OptionCounts = new Map();
      for (const row of rows) {
        if (!pass(row)) continue;
        const k = dim.optionKey(row, ctx);
        if (k == null) continue;
        if (typeof k === "string" || typeof k === "number") m.set(k, (m.get(k) ?? 0) + 1);
        else for (const one of k) m.set(one, (m.get(one) ?? 0) + 1);
      }
      out.set(dim.id, m);
    }
    return out;
  }, [dims, ctx, rows, compose]);
  const counts = useCallback((dimId: string) => allCounts.get(dimId), [allCounts]);

  const chips = useMemo(() => {
    const out: FilterBarChip[] = [];
    for (const dim of dims) {
      if (dim.hidden?.(ctx) || !dim.chip || !isActive(dim)) continue;
      const label = dim.chip(get(dim), ctx);
      if (label == null) continue;
      out.push({ key: dim.id, label, onClear: () => set(dim, defaultOf(dim)) });
    }
    return out;
  }, [dims, ctx, get, set, isActive, defaultOf]);

  const clearAll = useCallback(() => {
    setValues((prev) => {
      const next: Record<string, unknown> = {};
      for (const dim of dims) if (dim.sticky && dim.id in prev) next[dim.id] = prev[dim.id];
      return next;
    });
  }, [dims, setValues]);

  const active = dims.some((d) => !d.sticky && !d.hidden?.(ctx) && isActive(d));
  const key = useMemo(() => JSON.stringify(dims.map((d) => serializeValue(get(d)))), [dims, get]);

  const renderPanel = (panelCtx?: Ctx) => (
    <FilterPanel
      dims={dims}
      sections={sections}
      ctx={panelCtx ?? ctx}
      get={get}
      set={set}
      isActive={isActive}
      defaultOf={defaultOf}
      counts={counts}
    />
  );

  return {
    get,
    set,
    patch,
    dims: mountedDims,
    isActive,
    predicate,
    predicateWithout,
    chips,
    clearAll,
    active,
    key,
    counts,
    renderPanel,
  };
}

/**
 * One row of the panel SHEET: a fixed label column and the control beside it,
 * so every control in the panel starts at the same x whatever its label says
 * (the optimizer's sheet idiom). Grouped controls (tile walls per alliance,
 * divinity, tree, set tier) render one of these per group.
 */
export function FilterRow({
  label,
  info,
  children,
}: {
  label?: ReactNode;
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: `${CONTROLS.slots.filterLabel}px 1fr`,
        alignItems: "start",
        columnGap: CONTROLS.gap.toolbar,
        minHeight: CONTROLS.buttonHeight,
      }}
    >
      {/* A span, not a div: the row's innermost div stays the row itself,
          label and control together (the specs find a row by its label). */}
      <Box
        component="span"
        sx={{
          display: "flex",
          alignItems: "center",
          minHeight: CONTROLS.buttonHeight,
          minWidth: 0,
        }}
      >
        <MeasuredHover label={typeof label === "string" ? label : ""}>
          {(ref) => (
            <Typography ref={ref} variant="hint" noWrap>
              {label}
            </Typography>
          )}
        </MeasuredHover>
        {info != null && <InfoTip tip={info} wide />}
      </Box>
      {/* The label sits on the FIRST row of its options; a thin line runs down
          their left edge when they take more than one (`bracketSx`). The
          options keep their own vertical centring inside a one-row column. */}
      <Box
        sx={{
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          ...bracketSx(CONTROLS.buttonHeight),
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

/**
 * The option panel: one titled section per group with dimensions in it, each
 * section wearing its own clear ✕ while anything in it narrows (so a
 * collapsed-looking wall of options still tells where the filters hide).
 * Rows are the sheet above; a section title is the caps voice, a row label
 * the hint voice, so the two levels never read alike.
 */
function FilterPanel<Row, Ctx>({
  dims,
  sections,
  ctx,
  get,
  set,
  isActive,
  defaultOf,
  counts,
}: {
  dims: readonly AnyDim<Row, Ctx>[];
  sections: readonly FilterSection<Ctx>[];
  ctx: Ctx;
  get: <V>(dim: FilterDim<Row, V, Ctx>) => V;
  set: <V>(dim: FilterDim<Row, V, Ctx>, next: V) => void;
  isActive: (dim: AnyDim<Row, Ctx>) => boolean;
  defaultOf: (dim: AnyDim<Row, Ctx>) => unknown;
  counts: (dimId: string) => OptionCounts | undefined;
}) {
  const t = useT();
  return (
    <Stack
      spacing={CONTROLS.gap.section}
      sx={{ width: CONTROLS.slots.filterPanel, maxWidth: "100%" }}
    >
      {sections.map((section) => {
        const shown = dims.filter((d) => d.section === section.id && d.Control && !d.hidden?.(ctx));
        if (shown.length === 0) return null;
        const dirty = shown.some((d) => isActive(d));
        const note = section.note?.(ctx) ?? null;
        return (
          <Box key={section.id}>
            <Stack
              direction="row"
              spacing={CONTROLS.gap.wrap}
              sx={{ alignItems: "center", minHeight: CONTROLS.buttonHeight }}
            >
              <Typography variant="caps" sx={dirty ? { color: "primary.main" } : undefined}>
                {t(section.label)}
              </Typography>
              {note != null && (
                // The hint voice, so it reads as what the section works FROM
                // rather than as another title. It shares the header row and
                // ellipses there; the hover unrolls the same note.
                //
                // The gap is the NOTE'S OWN margin, not the Stack's spacing:
                // `TruncatedText` measures its text through a `display:
                // contents` wrapper (components.tsx), which generates no box,
                // so the row gap MUI puts on each direct child lands on
                // nothing and the note sits flush against the title
                // ("SELLFILE8452 rules"). Same token
                // the Stack would have used, applied where it can take hold.
                <TruncatedText variant="hint" text={note} sx={{ ml: CONTROLS.gap.wrap }} />
              )}
              {dirty && (
                // One key for both voices: which words a language lowers
                // mid-sentence is its own rule, never `.toLowerCase()` here.
                <IconLabel label={t("filter.clearSection", { section: t(section.label) })}>
                  <IconButton
                    aria-label={t("filter.clearSection", { section: t(section.label) })}
                    onClick={() => {
                      for (const d of shown) set(d, defaultOf(d));
                    }}
                  >
                    <CloseRounded fontSize="small" />
                  </IconButton>
                </IconLabel>
              )}
            </Stack>
            <Stack spacing={CONTROLS.gap.wrap}>
              {shown.map((d) => {
                const Control = d.Control!;
                const control = (
                  <Control
                    value={get(d)}
                    onChange={(v) => set(d, v)}
                    ctx={ctx}
                    counts={counts(d.id)}
                  />
                );
                return d.label != null ? (
                  <FilterRow
                    key={d.id}
                    label={t(d.label)}
                    info={
                      d.info && (
                        <TipContent
                          lead={t(d.info.lead)}
                          points={d.info.points?.map((k) => t(k))}
                          note={d.info.note && t(d.info.note)}
                        />
                      )
                    }
                  >
                    {control}
                  </FilterRow>
                ) : (
                  <Box key={d.id}>{control}</Box>
                );
              })}
            </Stack>
          </Box>
        );
      })}
    </Stack>
  );
}
