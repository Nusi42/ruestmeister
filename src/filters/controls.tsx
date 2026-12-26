// The controls the filter dimensions compose from — a small kit, each piece
// the app's own idiom (theme-styled toggles, `IconLabel` hovers, `TileToggle`
// icon walls). A dimension's `Control` is almost always one of these bound
// to a vocabulary; nothing here knows the game.

import { type ReactNode, useState } from "react";
import Box from "@mui/material/Box";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import Button from "@mui/material/Button";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import {
  AnchoredPanel,
  allRows,
  countNoun,
  type CountNoun,
  IconLabel,
  TileToggle,
  useControlMenus,
  WrapRow,
  TruncatedText,
  ValueRow,
} from "../components";
import { CONTROLS } from "../theme";
import { collapseFull, FilterRow, type OptionCounts, toggleIn } from "./core";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { MenuIcon } from "../menuIcons";

/** What a control counts — the plural catalog key. Defined in
 *  `components.tsx` (the lower module — `collectionSummary` counts too) and
 *  re-exported here, so the filter surfaces keep importing it from where
 *  they already do. */
export type { CountNoun } from "../components";

/** A chip's text for several picked options: their labels, one dot apart. */
export const joinLabels = (labels: readonly string[]) => labels.join(" · ");

/** The fallback when a control is given nothing to count. */
const ROWS: CountNoun = "noun.rows";

/** The hover detail for an option under live counts: "12 champions" — and
 *  whether the option is out of reach (no row under the other filters), in
 *  which case it is DISABLED, never hidden: the panel keeps its layout while
 *  filters change. A selected option is never disabled — it must stay
 *  clearable. */
export function optionState(
  counts: OptionCounts | undefined,
  noun: CountNoun,
  value: string | number,
  selected: boolean,
  t: TranslateFn,
): { detail?: string; disabled: boolean } {
  if (!counts) return { disabled: false };
  const n = counts.get(value) ?? 0;
  return {
    detail: t("filter.count", { count: n, noun: countNoun(t, noun, n) }),
    disabled: n === 0 && !selected,
  };
}

/** The two sides of a yes/no filter, as its state holds them. */
export type YesNo = "yes" | "no";
export const YES_NO: readonly YesNo[] = ["yes", "no"];

/** One option of a multi-select row: the stored value, what the button
 *  shows, and (optionally) what the hover explains — the hover carries the
 *  NAME when the button wears an icon, an EXPLANATION when it wears text. */
export type Option<T> = {
  value: T;
  label: ReactNode;
  tip?: ReactNode;
  /** TEXT, not a node: it is joined with the live count and the gesture hint
   *  through catalog keys, and a placeholder can only carry a string. */
  detail?: string;
};

/**
 * The multi-select toggle row — every finite-vocabulary dimension. Not
 * exclusive: any combination narrows to its union. `all` (the finite
 * vocabulary) makes selecting everything collapse to "no filter".
 *
 * `IconLabel`, never a bare `Tooltip`: a string title would BECOME the
 * toggle's accessible name, so the anchor span carries the hover and the
 * button keeps its own label.
 */
export function SetToggles<T extends string | number>({
  options,
  value,
  onChange,
  all,
  disabledLast = false,
  columns,
  counts,
  noun,
}: {
  options: readonly Option<T>[];
  value: Set<T>;
  onChange: (next: Set<T>) => void;
  /** The whole vocabulary — when every option is on, the value collapses to
   *  empty. Omit for vocabularies where "all on" is a real narrowing (a
   *  set that must not be empty, see `disabledLast`). */
  all?: readonly T[];
  /** The last option ON cannot be switched off (places shown). */
  disabledLast?: boolean;
  /** Lay the buttons out as an equal-width grid of this many columns instead
   *  of one hugging row — rows of the same vocabulary then line up column by
   *  column (the faction alliances). */
  columns?: number;
  /** Live per-option counts under the other filters (see `optionState`). */
  counts?: OptionCounts;
  /** What the counts count — "champions", "pieces". */
  noun?: CountNoun;
}) {
  const t = useT();
  // The empty Set THIS control last produced by filling the group — i.e. the
  // user switched the final option ON and `collapseFull` folded it. It is
  // STATE because it is read during render (a ref would not be a tracked
  // input), and it stores the SET RATHER THAN A FLAG on purpose: a boolean
  // survives the value it describes, so a later reset / chip clear / preset
  // load that lands on its own empty set would still be drawn all-on, and the
  // next click would REMOVE an option instead of selecting one. Comparing
  // identity ties the memory to exactly the value it was recorded for — any
  // other route to empty hands down a different Set and reads as untouched.
  const [filledEmpty, setFilledEmpty] = useState<ReadonlySet<T> | null>(null);
  const ctl = useControlMenus();
  if (options.length === 0) return null;
  // "Every option on" is STORED as the empty set — same rows, no chip, no
  // per-row work (`collapseFull`). Empty and full are the same FILTER, but
  // only one of them can be DRAWN, and the two readings pull opposite ways:
  //
  //   · a group the user just filled: showing it empty cleared every button,
  //     so picking everything looked like picking nothing;
  //   · a group nobody has touched: showing it full would make the first
  //     click REMOVE an option, when every user means "show me this one".
  //
  // So the collapse is undone only when it was reached by SELECTING — and
  // only for the very Set that selection produced (see `filledEmpty`). An
  // untouched group, and any group re-emptied from elsewhere, keeps the
  // resting all-off look it always had.
  const shown = all && value.size === 0 && value === filledEmpty ? new Set<T>(all) : value;
  const change = (v: T) => {
    const next = toggleIn(shown, v);
    const collapsed = all ? collapseFull(next, all) : next;
    // Remember WHY this became empty: full-by-selection, or genuinely none.
    // The Set itself is the token — see `filledEmpty`.
    setFilledEmpty(collapsed.size === 0 && next.size > 0 ? collapsed : null);
    onChange(collapsed);
  };
  // The app's ONE gesture for "all of them" (docs/ui-rules.md): Ctrl/⌘-click or right-click gives every sibling this one's
  // NEW state. Siblings are this row's options. On a row where all-on folds
  // to "no filter" that is "clear the row" from either side; on one that
  // must keep an option (`disabledLast`) all-off keeps them all instead.
  // It REPLACED right-click = "only this": one right-click
  // cannot mean two things across the app, and "only this" is one plain
  // click past "all of them". Offered where there are siblings at all.
  const allOf =
    options.length > 1
      ? (v: T) => {
          const mine = new Set(options.map((o) => o.value));
          let next = shown.has(v)
            ? new Set([...shown].filter((x) => !mine.has(x)))
            : new Set([...shown, ...mine]);
          if (disabledLast && next.size === 0) next = new Set(mine);
          const collapsed = all ? collapseFull(next, all) : next;
          setFilledEmpty(collapsed.size === 0 && next.size > 0 ? collapsed : null);
          onChange(collapsed);
        }
      : undefined;
  const buttons = options.map((o) => {
    // `shown`, never `value` — a collapsed (all-on) group must draw its
    // buttons pressed, and its last-one-standing rule must count them.
    const on = shown.has(o.value);
    const last = disabledLast && on && shown.size === 1;
    const live = optionState(counts, noun ?? ROWS, o.value, on, t);
    const disabled = last || live.disabled;
    const detail = o.detail ?? live.detail;
    const button = (
      <ToggleButton
        value={o.value}
        selected={on}
        disabled={disabled}
        onChange={(e) => (allOf && (e.ctrlKey || e.metaKey) ? allOf(o.value) : change(o.value))}
        // Its right-click offers this one or all of them. A DISABLED option
        // is out of reach under the other filters, and offers nothing.
        {...(allOf && !live.disabled
          ? ctl.bind(
              optionTitle(o),
              allRows(t, (every) => (every ? allOf : change)(o.value)),
            )
          : {})}
      >
        {o.label}
      </ToggleButton>
    );
    // The hover names the option (its tip, else its own label) and states
    // how many rows it matches; a button with neither renders bare.
    const tip = last
      ? t("filterCtl.lastOneStays")
      : (o.tip ?? (detail != null ? o.label : undefined));
    // The gesture is invisible, so the hover teaches it — beside whatever
    // the option already says, and only where it does something.
    const gestureHint = allOf != null && !live.disabled ? t("gesture.doAll") : undefined;
    const hover =
      detail != null && gestureHint != null
        ? t("filterCtl.detailAndGesture", { detail, gesture: gestureHint })
        : (detail ?? gestureHint);
    // A disabled ToggleButton drops its hover, so the anchor span carries
    // it (MUI's documented wrapper for this) — IconLabel provides it.
    return tip != null || hover != null ? (
      <IconLabel key={String(o.value)} label={tip ?? o.label} detail={hover}>
        {disabled ? <span>{button}</span> : button}
      </IconLabel>
    ) : (
      <Box key={String(o.value)} component="span" sx={{ display: "inline-flex" }}>
        {button}
      </Box>
    );
  });
  if (columns) {
    return (
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(${columns}, 1fr)`,
          gap: CONTROLS.gap.wrap,
          "& .MuiToggleButton-root": { width: "100%" },
        }}
      >
        {buttons}
        {ctl.menu}
      </Box>
    );
  }
  return (
    <>
      {/* toggle-group-allow: the FilterBar's own tile row — which of these
          to show, several at once — not one value of a setting. */}
      <ToggleButtonGroup>{buttons}</ToggleButtonGroup>
      {ctl.menu}
    </>
  );
}

/** A control menu's title for an option: its name where it is words. */
function optionTitle<T>(o: Option<T>): string {
  return typeof o.tip === "string" ? o.tip : typeof o.label === "string" ? o.label : "";
}

/**
 * The icon-tile wall — sets, slots, blessings, masteries: square tiles with
 * the name on the hover plate, in titled groups (set tiers, the four
 * alliances, the three mastery trees) — ONE SHEET ROW PER GROUP, the title in
 * the label column, so grouped walls line up with every other row of the
 * panel. Same union semantics as `SetToggles`; a group renders only when it
 * has options.
 */
export function TileGroups<T extends string | number>({
  groups,
  value,
  onChange,
  all,
  counts,
  noun,
}: {
  groups: readonly { title?: string; options: readonly Option<T>[] }[];
  value: Set<T>;
  onChange: (next: Set<T>) => void;
  all?: readonly T[];
  counts?: OptionCounts;
  noun?: CountNoun;
}) {
  const shown = groups.filter((g) => g.options.length > 0);
  if (shown.length === 0) return null;
  return (
    <Stack spacing={CONTROLS.gap.group}>
      {shown.map((g, i) => (
        <FilterRow key={g.title ?? i} label={g.title}>
          <TileRow
            options={g.options}
            value={value}
            onChange={onChange}
            all={all}
            counts={counts}
            noun={noun}
          />
        </FilterRow>
      ))}
    </Stack>
  );
}

/** One untitled tile wall — a dimension whose row label already names it
 *  (slots); the titled, grouped form is `TileGroups`. */
export function TileRow<T extends string | number>({
  options,
  value,
  onChange,
  all,
  counts,
  noun,
}: {
  options: readonly Option<T>[];
  value: Set<T>;
  onChange: (next: Set<T>) => void;
  all?: readonly T[];
  counts?: OptionCounts;
  noun?: CountNoun;
}) {
  const t = useT();
  const ctl = useControlMenus();
  const change = (v: T) => {
    const next = toggleIn(value, v);
    onChange(all ? collapseFull(next, all) : next);
  };
  // "All of them" (see `SetToggles`): every tile of THIS wall takes the
  // clicked one's new state — a wall is one tier of `TileGroups`, so on the
  // set filter that is "every accessory set", not every set there is.
  const allOf =
    options.length > 1
      ? (v: T) => {
          const mine = new Set(options.map((o) => o.value));
          const next = value.has(v)
            ? new Set([...value].filter((x) => !mine.has(x)))
            : new Set([...value, ...mine]);
          onChange(all ? collapseFull(next, all) : next);
        }
      : undefined;
  return (
    <WrapRow>
      {options.map((o) => {
        const on = value.has(o.value);
        const live = optionState(counts, noun ?? ROWS, o.value, on, t);
        const detail =
          o.detail != null && live.detail != null
            ? t("filterCtl.detailAndCount", { detail: o.detail, count: live.detail })
            : (o.detail ?? live.detail);
        const gesture = allOf != null && !live.disabled ? t("gesture.doAll") : undefined;
        const hover =
          detail != null && gesture != null
            ? t("filterCtl.detailAndGesture", { detail, gesture })
            : (detail ?? gesture);
        return (
          <IconLabel key={String(o.value)} label={o.tip ?? o.label} detail={hover}>
            {/* A disabled toggle drops its hover — the span is the anchor. */}
            <span>
              <TileToggle
                value={o.value}
                selected={on}
                disabled={live.disabled}
                onChange={(e) =>
                  allOf && (e.ctrlKey || e.metaKey) ? allOf(o.value) : change(o.value)
                }
                {...(allOf && !live.disabled
                  ? ctl.bind(
                      optionTitle(o),
                      allRows(t, (every) => (every ? allOf : change)(o.value)),
                    )
                  : {})}
              >
                {o.label}
              </TileToggle>
            </span>
          </IconLabel>
        );
      })}
    </WrapRow>
  );
}

/** A closed integer range; `null` = any. */
export type Range = [number, number] | null;

/** Whether `n` sits inside the range (any when null). */
export function inRange(r: Range, n: number): boolean {
  return r == null || (n >= r[0] && n <= r[1]);
}

/** The range chip text ("Lv 12–16", "Lv 16", "Lv ≥ 12").
 *
 *  `prefix` is a catalog KEY, not text: a `string` parameter would take a
 *  typo without a word, and each of the four shapes is a WHOLE key so a
 *  translator can put the bound where the language wants it. */
export function rangeLabel(
  t: TranslateFn,
  prefix: I18nKey,
  r: [number, number],
  min: number,
  max: number,
): string {
  const what = t(prefix);
  if (r[0] === r[1]) return t("filterCtl.rangeExact", { what, n: r[0] });
  if (r[0] <= min) return t("filterCtl.rangeAtMost", { what, n: r[1] });
  if (r[1] >= max) return t("filterCtl.rangeAtLeast", { what, n: r[0] });
  return t("filterCtl.rangeBetween", { what, from: r[0], to: r[1] });
}

/**
 * The bounded range slider (levels). Dragging both ends to the bounds reads
 * as "any" and stores null — no chip for a filter that lets everything
 * through. Ticks are bare marks (their numbers would spill under the next
 * row); the chosen range is stated in words beside the slider instead.
 */
export function RangeControl({
  value,
  onChange,
  min,
  max,
  marks,
  labelKey,
}: {
  value: Range;
  onChange: (next: Range) => void;
  min: number;
  max: number;
  /** Tick values worth marking (level milestones). */
  marks?: readonly number[];
  /** The accessible name and the range text's prefix ("Lv"), as a catalog
   *  KEY — named `labelKey` so it reads as one at every call site. */
  labelKey: I18nKey;
}) {
  const t = useT();
  const shown: [number, number] = value ?? [min, max];
  return (
    <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
      <Slider
        value={shown}
        min={min}
        max={max}
        step={1}
        disableSwap
        valueLabelDisplay="auto"
        marks={marks?.map((m) => ({ value: m }))}
        onChange={(_, v) => {
          const [a, b] = v as number[];
          onChange(a <= min && b >= max ? null : [a, b]);
        }}
        aria-label={t(labelKey)}
        sx={{ width: CONTROLS.slots.filterSlider, flexShrink: 0 }}
      />
      <TruncatedText
        variant="hint"
        text={value ? rangeLabel(t, labelKey, value, min, max) : t("filterCtl.anyMid")}
      />
    </Stack>
  );
}

/** A must / must-not selection over a stat vocabulary, plus whether every
 *  must-have has to be present (all) or any one of them (any). */
export type StatDemand<T extends string | number = string> = {
  must: Set<T>;
  not: Set<T>;
  all: boolean;
};

/** "Team gear": what the team wears now, or the gear saved for it — the one
 *  row both the Gear page's wearer filter and the members' Gear tags filter
 *  draw. */
export function TeamGearRow({
  saved,
  onChange,
}: {
  saved: boolean;
  onChange: (saved: boolean) => void;
}) {
  const t = useT();
  return (
    <ValueRow
      label={t("filter.teamGear")}
      value={saved ? "saved" : "worn"}
      onChange={(v) => onChange(v === "saved")}
      options={[
        { value: "worn", label: t("filter.teamGear.worn") },
        { value: "saved", label: t("filter.teamGear.saved") },
      ]}
    />
  );
}

export const EMPTY_DEMAND: StatDemand = { must: new Set(), not: new Set(), all: true };

export function demandActive<T extends string | number>(d: StatDemand<T>): boolean {
  return d.must.size > 0 || d.not.size > 0;
}

/** Whether what a piece carries meets the demand: none of the must-nots, and
 *  every must-have (or any one of them). */
export function demandMet<T extends string | number>(d: StatDemand<T>, carried: T[]): boolean {
  const keys = new Set(carried);
  if ([...d.not].some((k) => keys.has(k))) return false;
  if (d.must.size === 0) return true;
  const must = [...d.must];
  return d.all ? must.every((k) => keys.has(k)) : must.some((k) => keys.has(k));
}

/**
 * The tri-state stat grid (SFC's substat gesture, ours in idiom): left-click
 * cycles off → must-have → off; RIGHT-click cycles off → must-not → off; a
 * must-not stat wears a strike. The any/all switch beside it decides how the
 * must-haves combine. Every button explains the gestures on hover.
 */
export function StatDemandControl<T extends string | number = string>({
  options,
  value,
  onChange,
  counts,
  noun,
  combine = true,
}: {
  options: readonly Option<T>[];
  value: StatDemand<T>;
  onChange: (next: StatDemand<T>) => void;
  /** Live per-stat counts under the other filters (see `optionState`). */
  counts?: OptionCounts;
  /** What the counts count — "pieces". */
  noun?: CountNoun;
  /** Offer the all/any switch over the must-haves. Off where the host
   *  draws its own (the champion's gear tags ask any/every PIECE). */
  combine?: boolean;
}) {
  const t = useT();
  const setMust = (k: T) => {
    const must = toggleIn(value.must, k);
    const not = new Set(value.not);
    not.delete(k);
    onChange({ ...value, must, not });
  };
  const setNot = (k: T) => {
    const not = toggleIn(value.not, k);
    const must = new Set(value.must);
    must.delete(k);
    onChange({ ...value, must, not });
  };
  const ctl = useControlMenus();
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.toolbar}
      sx={{ alignItems: "center", flexWrap: "wrap" }}
    >
      {ctl.menu}
      {/* toggle-group-allow: several stats at once, each required or
          excluded, is a filter tile row, not one value of a setting. */}
      <ToggleButtonGroup>
        {options.map((o) => {
          const must = value.must.has(o.value);
          const not = value.not.has(o.value);
          // How many pieces carry this stat under the other filters. Only a
          // MUST-have is disabled at zero — requiring a stat nothing has
          // empties the list, while EXCLUDING one is still a real gesture
          // (and a selected button must stay clickable to be cleared).
          const live = optionState(counts, noun ?? ROWS, o.value, must || not, t);
          const gesture = not
            ? t("filterCtl.statExcluded")
            : must
              ? t("filterCtl.statRequired")
              : t("filterCtl.statGesture");
          return (
            <IconLabel
              key={String(o.value)}
              label={o.tip ?? o.label}
              // What the stat IS (the anomalous rows explain themselves),
              // then how many pieces have it, then the gesture.
              detail={[o.detail, live.detail, gesture]
                .filter(Boolean)
                .join(t("filterCtl.joinParts"))}
            >
              {/* A disabled toggle drops its hover — the span is the anchor. */}
              <span>
                <ToggleButton
                  value={o.value}
                  selected={must || not}
                  disabled={live.disabled}
                  color={not ? "error" : undefined}
                  onChange={() => setMust(o.value)}
                  // Its right-click offers both: must have, must not have.
                  {...ctl.bind(optionTitle(o), [
                    {
                      label: t("filterCtl.mustHave"),
                      icon: <MenuIcon of="mustHave" />,
                      hint: t("gesture.click"),
                      selected: must,
                      run: () => setMust(o.value),
                    },
                    {
                      label: t("filterCtl.mustNotHave"),
                      icon: <MenuIcon of="mustNotHave" />,
                      selected: not,
                      run: () => setNot(o.value),
                    },
                  ])}
                  sx={not ? { textDecoration: "line-through" } : undefined}
                >
                  {o.label}
                </ToggleButton>
              </span>
            </IconLabel>
          );
        })}
      </ToggleButtonGroup>
      {combine && value.must.size > 1 && (
        <ValueRow
          bare
          label={t("filterCtl.combine")}
          value={value.all ? "all" : "any"}
          onChange={(v) => onChange({ ...value, all: v === "all" })}
          options={[
            { value: "all", label: t("filterCtl.allOfThem"), hover: t("filterCtl.allStatsTip") },
            { value: "any", label: t("filterCtl.anyOfThem"), hover: t("filterCtl.anyStatTip") },
          ]}
        />
      )}
    </Stack>
  );
}

/** The chip text of a stat demand: "SPD, C.RATE, not DEF" (all) or
 *  "SPD or C.RATE" (any). The stat NAMES are the game's own (SSOT #1); the
 *  joins and the "not" clause are ours, so each is a key. */
export function demandLabel(t: TranslateFn, d: StatDemand, nameOf: (k: string) => string): string {
  const must = [...d.must].map(nameOf);
  const parts: string[] = [];
  if (must.length > 0)
    parts.push(must.join(d.all ? t("filterCtl.joinAnd") : t("filterCtl.joinOr")));
  if (d.not.size > 0)
    parts.push(
      t("filterCtl.notTheseMid", { stats: [...d.not].map(nameOf).join(t("filterCtl.joinList")) }),
    );
  return parts.join(t("filterCtl.joinParts"));
}

// ---- roll counts -----------------------------------------------------------

/** The roll counts a substat can carry: Ø (present but never rolled) up to
 *  the game's cap of 5 (the mythical extra counts as one more roll, as SFC
 *  counts it). A stat ABSENT from a piece counts as 0. */
export const ROLL_COUNTS = [0, 1, 2, 3, 4, 5] as const;
export type RollCount = (typeof ROLL_COUNTS)[number];

/** What a piece must have rolled: `any` = SOME substat carries one of these
 *  counts; `perStat` = THIS stat carries one of these (rows AND together,
 *  each row an OR over its counts). SFC's gear-inspector roll filter, in our
 *  idiom. A set with every count on collapses to empty (no narrowing). */
export type RollDemand = {
  any: Set<RollCount>;
  perStat: Record<string, Set<RollCount>>;
};
export const EMPTY_ROLLS: RollDemand = { any: new Set(), perStat: {} };

export function rollsActive(d: RollDemand): boolean {
  return d.any.size > 0 || Object.values(d.perStat).some((c) => c.size > 0);
}

/** "Ø", "4–5", "1, 3" — a count set as text. */
export function rollCountsLabel(counts: Set<RollCount>): string {
  const sorted = [...counts].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const contiguous = sorted.every((c, i) => i === 0 || c === sorted[i - 1] + 1);
  const name = (c: number) => (c === 0 ? "Ø" : String(c));
  if (contiguous && sorted.length > 1)
    return `${name(sorted[0])}–${name(sorted[sorted.length - 1])}`;
  return sorted.map(name).join(", ");
}

/** The chip / button text of a roll demand. */
export function rollDemandLabel(
  t: TranslateFn,
  d: RollDemand,
  nameOf: (k: string) => string,
): string {
  const parts: string[] = [];
  if (d.any.size > 0)
    parts.push(t("filterCtl.anyStatRollsMid", { counts: rollCountsLabel(d.any) }));
  for (const [k, c] of Object.entries(d.perStat))
    // The stat's own name (the game's) then its counts — a frame, not a splice.
    if (c.size > 0)
      parts.push(t("filterCtl.statRolls", { stat: nameOf(k), counts: rollCountsLabel(c) }));
  return parts.join(t("filterCtl.joinParts"));
}

/** Whether a piece's per-stat roll counts satisfy the demand. */
export function rollsSatisfied(d: RollDemand, counts: Map<string, number>): boolean {
  if (d.any.size > 0) {
    let ok = false;
    for (const c of counts.values())
      if (d.any.has(c as RollCount)) {
        ok = true;
        break;
      }
    if (!ok) return false;
  }
  for (const [k, wanted] of Object.entries(d.perStat)) {
    if (wanted.size === 0) continue;
    if (!wanted.has((counts.get(k) ?? 0) as RollCount)) return false;
  }
  return true;
}

function RollCountToggles({
  value,
  onChange,
}: {
  value: Set<RollCount>;
  onChange: (next: Set<RollCount>) => void;
}) {
  const t = useT();
  return (
    <SetToggles
      options={ROLL_COUNTS.map((c) => ({
        value: c,
        label: c === 0 ? "Ø" : String(c),
        tip: c === 0 ? t("filterCtl.neverRolled") : t("filterCtl.rolls", { n: c }),
      }))}
      value={value}
      onChange={onChange}
      all={ROLL_COUNTS}
    />
  );
}

/**
 * The roll-count demand as a POPOUT (SFC's idiom, and the one place the
 * panel opens a second layer): a button that reads the demand back, opening
 * a sheet with the "any stat" row and one row per stat — nineteen rows would
 * swamp the panel inline. Right-click has no role here; every cell is a
 * plain multi-select.
 */
export function RollDemandControl({
  options,
  value,
  onChange,
}: {
  /** The stat vocabulary — one row each, in this order. */
  options: readonly Option<string>[];
  value: RollDemand;
  onChange: (next: RollDemand) => void;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const setStat = (k: string, next: Set<RollCount>) => {
    const perStat = { ...value.perStat };
    if (next.size === 0) delete perStat[k];
    else perStat[k] = next;
    onChange({ ...value, perStat });
  };
  const nameOf = (k: string) => {
    const o = options.find((x) => x.value === k);
    return typeof o?.tip === "string" ? o.tip : k;
  };
  const summary = rollsActive(value) ? rollDemandLabel(t, value, nameOf) : t("filterCtl.anyMid");
  return (
    <>
      <Button endIcon={<ArrowDropDownRounded />} onClick={(e) => setAnchor(e.currentTarget)}>
        {summary}
      </Button>
      <AnchoredPanel
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        label={summary}
        maxHeight={CONTROLS.slots.filterPanelMaxH}
      >
        <Stack spacing={CONTROLS.gap.wrap} sx={{ p: CONTROLS.gap.section }}>
          <FilterRow label={t("filterCtl.anyStat")}>
            <RollCountToggles value={value.any} onChange={(any) => onChange({ ...value, any })} />
          </FilterRow>
          {options.map((o) => (
            <FilterRow key={o.value} label={o.label}>
              <RollCountToggles
                value={value.perStat[o.value] ?? new Set()}
                onChange={(next) => setStat(o.value, next)}
              />
            </FilterRow>
          ))}
        </Stack>
      </AnchoredPanel>
    </>
  );
}
