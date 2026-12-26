// The gear filter catalog — every dimension a piece collection can narrow by,
// defined ONCE (see `core.tsx`). The Gear screen and the optimizer's piece
// inspector mount these over `UiPiece`; the inspector adds its verdict
// dimension locally. Vocabularies come from the SSOT via `optimizer/model.ts`.

import { rarityName } from "../relics";
import { usageDim } from "./usageDim";
import type { UsageBucket } from "../usage";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { type ReactNode, useState } from "react";
import {
  ColorDot,
  RarityName,
  PickChip,
  PickRow,
  SetIcon,
  SlotIcon,
  ValueRow,
  whenStamp,
} from "../components";
import { SELL_FAMILIES, type SellFamily } from "../api";
import gameSurface from "../gameSurface";
import { uiMsgFromError } from "../appMessages";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { rollMilestones } from "../gearStats";
import {
  ACCESSORY_SLOTS,
  ANOM_COUNT,
  anomAxisHover,
  anomAxisLabel,
  artifactRarityName,
  ASCEND_KEYS,
  champLocation,
  type ChampLocation,
  CHAMP_LOCATION_LABEL,
  CHAMP_LOCATION_LABEL_MID,
  glyphEnhanced,
  isAnomalousPiece,
  isReworkedPiece,
  MAIN_KEYS,
  mainKeyAxis,
  mainKeyLabel,
  MAX_LEVEL,
  MAX_RANK,
  SET_WALL,
  setName,
  SLOT_IDS_DISPLAY,
  slotName,
  slotOrderIndex,
  type Tag,
  type Tags,
  SUB_KEYS,
  type UiPiece,
  variantKeyOf,
  visibleTagsOf,
  NO_TAG,
  TAGS_DIM,
} from "../optimizer/model";
import { ANOM_STAT_COLORS, CONTROLS, RARITY_COLORS, STAT_COLORS } from "../theme";
import { type FilterDim, type FilterSection, type OptionCounts } from "./core";
import { tagChip, tagOptions, tagsHit } from "./tagFilter";
import {
  demandActive,
  demandMet,
  demandLabel,
  EMPTY_DEMAND,
  inRange,
  type Option,
  type Range,
  RangeControl,
  rangeLabel,
  type RollDemand,
  RollDemandControl,
  rollDemandLabel,
  rollsActive,
  rollsSatisfied,
  EMPTY_ROLLS,
  SetToggles,
  type StatDemand,
  StatDemandControl,
  TileGroups,
  TileRow,
  type CountNoun,
  joinLabels,
  TeamGearRow,
  YES_NO,
  type YesNo,
} from "./controls";

const ART = gameSurface.artifacts;

/** Where a piece is: unequipped, or worn by a champion in one of the three
 *  places (SFC's source vocabulary, `pieceSource`). */
export type PieceSourceKind = "inventory" | ChampLocation;

/** What the surface knows and the controls need. `sourceOf` is an INDEXED
 *  lookup the surface builds once (owner id → place) — never a scan of the
 *  roster per piece. */
export type GearFilterCtx = {
  /** The translate function. A dimension is a module constant and cannot call
   *  a hook, so every callback that writes words takes `t` off the context the
   *  surface (a component) built. */
  t: TranslateFn;
  /** Every set id on the collection (0 = no set) — the tile vocabulary; the
   *  live counts under the other filters come from the registry. */
  setsPresent: Map<number, number>;
  sourceOf: (p: UiPiece) => PieceSourceKind;
  /** Optional per-slot hover detail (the inspector's pool counts). */
  slotDetail?: (slot: number) => string | undefined;
  /** Settings: the artifacts / accessories buttons act as a radio pair. */
  familyExclusive: boolean;
  /** The collection holds at least one UNCLAIMED inbox piece — without one,
   *  the ownership control is a question about an empty set. */
  hasInboxGear: boolean;
  /** The account's tags, and the visible ones at least one piece HERE
   *  carries — the tag toggles' vocabulary. */
  tags: Tags;
  usedTags: readonly Tag[];
  /** What the last uploaded sellfile says about a piece.
   *
   *  Three states, deliberately: a FUNCTION answers per piece (and returns
   *  `undefined` for one the sellfile never judged — acquired since the
   *  upload); `null` means "this surface offers sellfile filtering, but
   *  nothing has been uploaded yet" — the toggles show, DISABLED, saying
   *  why; and `undefined` (the field omitted) means the surface does not do
   *  sellfiles at all, which hides them outright. The pool inspector is that
   *  last case: it answers "what did THIS RUN do", not "what would sell". */
  sfcVerdict?: ((p: UiPiece) => SfcVerdictKind | undefined) | null;
  /** WHEN the sellfile currently judging arrived. Shown beside the Sellfile
   *  section so the user can tell whether what they are looking at is
   *  current; the file NAME is deliberately not shown, since it answers
   *  nothing the date does not.
   *
   *  The rule COUNT used to ride along here and no longer does.
   *  It is not a property of the received file at all: a `.sfc`
   *  is a recipe document whose rules are GENERATED, safeguard rules minted
   *  per artifact, so the count is whatever the last evaluation produced and
   *  moves when the GEAR moves. The receipt time deliberately does not
   *  (`sfclink::verdicts`, which carries the original stamp through every
   *  refresh). Two facts with different lifetimes read as one sentence, and
   *  the question the note exists to answer is "is this current?".
   *
   *  Absent until SFC has uploaded, which is when the section has nothing
   *  to say. */
  sfcFile?: { receivedMs: number } | null;
  /** Whether the judging sellfile can express a SAFEGUARDED verdict at all.
   *
   *  Only a `.sfc` recipe document can: a `.hsf` has the marker stripped on
   *  export, so on that route no piece is ever safeguarded and the toggle
   *  would be a dead option. False keeps it out of the row entirely rather
   *  than showing one that can only ever count zero. */
  sfcHasSafeguards?: boolean;
  /** Who can be picked as a WEARER — champions, teams and champion tags —
   *  and which champion ids a pick stands for. Absent on a surface that does
   *  not offer the wearer filter (the pool inspector). */
  wearers?: WearerIndex;
  /** When a piece was last used in a recorded fight, as a filter bucket.
   *  Absent where the surface does not offer it (the pool inspector). */
  usageOf?: (p: UiPiece) => UsageBucket;
  /** The sellfile engine's improvement chance for a piece, in percent
   *  (`undefined` while it is not known). `null` = offered but not read yet
   *  (the page reads it only while a control below is in use), no sellfile,
   *  or a failed read (`improveError` says why); absent = the
   *  surface does not offer it (the pool inspector). */
  improveChance?: ((p: UiPiece) => number | undefined) | null;
  /** Why reading the chances failed (a rejected command); null when it did not. */
  improveError?: unknown;
  /** What an option's count counts, where it is not pieces (the gear
   *  statistics count recorded levels and rolls). */
  noun?: CountNoun;
};

/** What the piece-shaped dims below need of a surface: they also filter the
 *  gear statistics' records, which carry a piece's slot, rank, rarity and set
 *  and nothing else. */
export type PieceDimCtx = Pick<GearFilterCtx, "t" | "setsPresent" | "slotDetail" | "noun">;

/** A wearer pick's key: `champ:<id>` or `team:<id>` — built and read only
 *  here. */
export type WearerKind = "champ" | "team";
export const wearerKey = (kind: WearerKind, id: number | string): string => `${kind}:${id}`;
export function splitWearerKey(key: string): { kind: string; id: string } {
  const at = key.indexOf(":");
  return { kind: key.slice(0, at), id: key.slice(at + 1) };
}
/** Some pick is a team — the only case "saved gear" means anything. */
const picksTeam = (keys: ReadonlySet<string>) =>
  [...keys].some((k) => splitWearerKey(k).kind === "team");

export type WearerIndex = {
  /** A pick's chip: its name, and the team's colour. One that no longer
   *  resolves (a team since deleted, a champion since sold) still reads as
   *  something — it narrows to nobody, and its chip is how it comes off. */
  chipOf: (key: string) => { label: string; color?: string };
  /** Which pieces the picks stand for, resolved NOW — a team that gained a
   *  member counts it. A team's pieces are what its members wear, or with
   *  `saved` the team's saved gear, whoever wears it now. */
  hitOf: (keys: ReadonlySet<string>, saved: boolean) => (p: UiPiece) => boolean;
  /** The pick dialog (`WearerDialog`), opened from the row's Add. A
   *  render function, not a component: one built per render would be a new
   *  TYPE each time, and the open dialog would remount and drop its ticks. */
  picker: (
    keys: ReadonlySet<string>,
    onPick: (keys: Set<string>) => void,
    onClose: () => void,
  ) => ReactNode;
};

/** `saved`: a picked team stands for its saved gear, not what its members
 *  wear now. */
export type WearerValue = { keys: Set<string>; not: boolean; saved: boolean };

export const GEAR_SECTIONS: FilterSection<GearFilterCtx>[] = [
  { id: "piece", label: "filter.piece" },
  { id: "sets", label: "filter.sets" },
  { id: "stats", label: "filter.stats" },
  { id: "source", label: "filter.whereItIs" },
  // The sellfile is not a PLACE — it is what the creator's rules SAY about a
  // piece — so it gets its own section rather than sitting under "Where it
  // is".
  {
    id: "sellfile",
    label: "filter.sellfile",
    // When the sellfile arrived — "is this current?" is the question a
    // sellfile raises. Silent until one has been uploaded: the toggles' own
    // disabled hover already says why then, and a note saying "nothing"
    // would only repeat it.
    //
    // A sellfile retained before the timestamp existed carries 0 and shows
    // NO note. `whenStamp` would say "never", which is false — the file was
    // received, we simply never recorded when — and a fabricated 1970 would
    // be worse. Nothing said is the only honest answer.
    note: (ctx) =>
      ctx.sfcFile == null || ctx.sfcFile.receivedMs <= 0
        ? null
        : ctx.t("filter.gear.sfcReceived", {
            when: whenStamp(ctx.t, ctx.sfcFile.receivedMs),
          }),
  },
  { id: "quality", label: "filter.glyphsAndBonuses" },
  { id: "usage", label: "usage.lastUsed" },
  { id: "tags", label: "filter.tags" },
];

const NOUN: CountNoun = "noun.pieces";
const RANKS = Array.from({ length: MAX_RANK }, (_, i) => i + 1);
/** Rarity ids the SSOT names, "None" excluded (it is not a rarity a piece has). */
const RARITY_IDS = Object.keys(ART.rarities as Record<string, string>)
  .map(Number)
  .filter((id) => artifactRarityName(id) != null)
  .sort((a, b) => a - b);
// The slider's marks: unlevelled, then every roll milestone (the last being
// the cap) — the one ladder the upgrade run and the statistics record use.
const LEVEL_MARKS = [0, ...rollMilestones(MAX_LEVEL)];
const ASCENDS = Array.from({ length: MAX_RANK + 1 }, (_, i) => i);

// ---- the dimensions --------------------------------------------------------

/** The two gear FAMILIES the 3×3 slot grid splits into: the six artifact
 *  slots (top two rows) and the three accessory slots. */
export type GearFamily = SellFamily;
const FAMILY_ALL: readonly GearFamily[] = SELL_FAMILIES;
export const familyOfSlot = (slot: number): GearFamily =>
  ACCESSORY_SLOTS.has(slot) ? "accessories" : "artifacts";

/**
 * The quick family filter — the two buttons BESIDE the Filter button,
 * a coarse cut over the slot grid before the panel's per-slot
 * tiles. Artifacts on by default; both may be on together unless Settings
 * makes the pair exclusive. Never empty: the last family on stays on. It has
 * no chip (the buttons themselves show the state) and no panel row.
 */
export const gearFamily: FilterDim<UiPiece, Set<GearFamily>, GearFilterCtx> = {
  id: "family",
  section: "piece",
  defaultValue: new Set<GearFamily>(["artifacts"]),
  optionKey: (p) => familyOfSlot(p.slot),
  predicate: (v) =>
    v.size === 0 || v.size >= FAMILY_ALL.length ? null : (p) => v.has(familyOfSlot(p.slot)),
};

/** The family buttons for a FilterBar's `quick` slot — the surface renders
 *  them from its filter set (`f.get(gearFamily)` / `f.set`). */
export function GearFamilyToggles({
  value,
  onChange,
  exclusive,
}: {
  value: Set<GearFamily>;
  onChange: (next: Set<GearFamily>) => void;
  exclusive: boolean;
}) {
  const t = useT();
  return (
    <SetToggles
      options={[
        {
          value: "artifacts",
          label: t("filter.gear.artifacts"),
          tip: t("filter.gear.artifactsTip"),
        },
        {
          value: "accessories",
          label: t("filter.gear.accessories"),
          tip: t("filter.gear.accessoriesTip"),
        },
      ]}
      value={value}
      onChange={(next) => {
        if (!exclusive) return onChange(next);
        // Radio behaviour: whatever was just switched ON is the only one on.
        const added = [...next].find((f) => !value.has(f));
        onChange(added ? new Set([added]) : next);
      }}
      disabledLast
    />
  );
}

export const gearSlots: FilterDim<Pick<UiPiece, "slot">, Set<number>, PieceDimCtx> = {
  id: "slots",
  section: "piece",
  label: "filter.slot",
  defaultValue: new Set(),
  optionKey: (p) => p.slot,
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(p.slot)),
  chip: (v) =>
    joinLabels([...v].sort((a, b) => slotOrderIndex(a) - slotOrderIndex(b)).map(slotName)),
  Control: ({ value, onChange, ctx, counts }) => (
    <TileRow
      options={SLOT_IDS_DISPLAY.map((s) => ({
        value: s,
        label: <SlotIcon name={slotName(s)} />,
        tip: slotName(s),
        detail: ctx.slotDetail?.(s),
      }))}
      value={value}
      onChange={onChange}
      all={SLOT_IDS_DISPLAY}
      counts={counts}
      noun={ctx.noun ?? NOUN}
    />
  ),
};

export const gearRank: FilterDim<Pick<UiPiece, "rank">, Set<number>, PieceDimCtx> = {
  id: "rank",
  section: "piece",
  label: "filter.rank",
  defaultValue: new Set(),
  optionKey: (p) => p.rank,
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(p.rank)),
  chip: (v) => joinLabels([...v].sort((a, b) => b - a).map((r) => `${r}★`)),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={[...RANKS].reverse().map((r) => ({ value: r, label: `${r}★` }))}
      value={value}
      onChange={onChange}
      all={RANKS}
      counts={counts}
      noun={ctx.noun ?? NOUN}
    />
  ),
};

export const gearRarity: FilterDim<Pick<UiPiece, "rarity">, Set<number>, PieceDimCtx> = {
  id: "rarity",
  section: "piece",
  label: "filter.rarity",
  defaultValue: new Set(),
  optionKey: (p) => p.rarity,
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(p.rarity)),
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => b - a)
        .map((r) => {
          const name = artifactRarityName(r);
          return name ? rarityName(ctx.t, name) : ctx.t("rarity.unnamed", { id: r });
        }),
    ),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={[...RARITY_IDS].reverse().map((r) => {
        const name = artifactRarityName(r) ?? ctx.t("rarity.unnamed", { id: r });
        return {
          value: r,
          label: (
            <>
              <ColorDot color={RARITY_COLORS[name]} />
              <RarityName rarity={name} />
            </>
          ),
        };
      })}
      value={value}
      onChange={onChange}
      all={RARITY_IDS}
      counts={counts}
      noun={ctx.noun ?? NOUN}
    />
  ),
};

export const gearLevel: FilterDim<UiPiece, Range, GearFilterCtx> = {
  id: "level",
  section: "piece",
  label: "filter.level",
  defaultValue: null,
  predicate: (v) => (v == null ? null : (p) => inRange(v, p.level)),
  chip: (v, ctx) => (v ? rangeLabel(ctx.t, "filter.gear.levelPrefix", v, 0, MAX_LEVEL) : null),
  Control: ({ value, onChange }) => (
    <RangeControl
      value={value}
      onChange={onChange}
      min={0}
      max={MAX_LEVEL}
      marks={LEVEL_MARKS}
      labelKey="filter.gear.levelPrefix"
    />
  ),
};

export const gearAscend: FilterDim<UiPiece, Set<number>, GearFilterCtx> = {
  id: "ascend",
  section: "piece",
  label: "filter.ascension",
  defaultValue: new Set(),
  optionKey: (p) => p.ascendLevel,
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(p.ascendLevel)),
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => b - a)
        .map((a) =>
          a === 0
            ? ctx.t("filter.gear.notAscendedChip")
            : ctx.t("filter.gear.ascendedChip", { n: a }),
        ),
    ),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ASCENDS.map((a) => ({
        value: a,
        // 0 is a rank in the same series as 1, 2, … — a word here would make
        // the row read as a state beside numbers instead of a scale.
        label: String(a),
        tip:
          a === 0
            ? ctx.t("filter.gear.notAscendedTip")
            : ctx.t("filter.gear.ascendedTip", { n: a }),
      }))}
      value={value}
      onChange={onChange}
      all={ASCENDS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** The SFC-style set filter: icon tiles with counts, in SFC's own set-menu
 *  tiers. Only sets with pieces under the OTHER filters are offered. */
export const gearSets: FilterDim<Pick<UiPiece, "set">, Set<number>, PieceDimCtx> = {
  id: "sets",
  section: "sets",
  defaultValue: new Set(),
  optionKey: (p) => p.set,
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(p.set)),
  chip: (v, ctx) => joinLabels([...v].map((id) => setName(id, ctx.t))),
  Control: ({ value, onChange, ctx, counts }) => {
    const present = ctx.setsPresent;
    // The whole wall, whatever this account holds (`SET_WALL`): a set with no
    // piece here is greyed by its count, in its place.
    const groups = SET_WALL.map(({ group, title, ids: wall }) => {
      const ids = [...wall];
      // "No set" is only ever an ACCESSORY's state — rings, banners and
      // amulets are the pieces that can drop setless — so it belongs in
      // that group rather than floating above the menu, and it LEADS it
      // the way no-set sorts first everywhere else.
      if (group === "accessory" && present.has(0)) ids.unshift(0);
      return {
        // The section already says "Sets"; the plain tier needs no second
        // label, the scaling and accessory tiers keep theirs.
        title: group === "fixed" ? "" : ctx.t(title),
        options: ids.map((id) => ({
          value: id,
          label: <SetIcon setKindId={id} />,
          tip: setName(id, ctx.t),
        })),
      };
    });
    // The vocabulary is what the tiers actually OFFER (a set the corpus does
    // not place lands in no group), so turning every tile on collapses back to
    // "no filter" — the rule every other multi-select follows.
    const all = groups.flatMap((g) => g.options.map((o) => o.value));
    return (
      <TileGroups
        groups={groups}
        value={value}
        onChange={onChange}
        all={all}
        counts={counts}
        noun={ctx.noun ?? NOUN}
      />
    );
  },
};

const statOption = (key: string): Option<string> => {
  const axis = mainKeyAxis(key);
  return {
    value: key,
    label: (
      <Box component="span" sx={{ color: STAT_COLORS[axis] }}>
        {mainKeyLabel(key)}
      </Box>
    ),
    tip: mainKeyLabel(key),
  };
};

export const gearMain: FilterDim<UiPiece, Set<string>, GearFilterCtx> = {
  id: "main",
  section: "stats",
  label: "filter.mainStat",
  defaultValue: new Set(),
  optionKey: (p) => p.mainKey,
  predicate: (v) => (v.size === 0 ? null : (p) => p.mainKey != null && v.has(p.mainKey)),
  chip: (v, ctx) =>
    ctx.t("filter.gear.mainChip", {
      stats: joinLabels(MAIN_KEYS.filter((k) => v.has(k)).map(mainKeyLabel)),
    }),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={MAIN_KEYS.map(statOption)}
      value={value}
      onChange={onChange}
      all={MAIN_KEYS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** The ascension bonus a piece carries (the stat it gained by ascending) — a
 *  piece has at most one, so this is a plain multi-select like the main stat,
 *  not a must/must-not demand. An UNASCENDED piece has no line and matches
 *  nothing here; "Ascension" in the Piece section filters by rank instead. */
export const gearAscendStat: FilterDim<UiPiece, Set<string>, GearFilterCtx> = {
  id: "ascendStat",
  section: "stats",
  label: "filter.ascensionStat",
  defaultValue: new Set(),
  optionKey: (p) => {
    const l = p.lines.find((x) => x.kind === "ascend");
    return l ? variantKeyOf(l.stat, l.flat) : null;
  },
  predicate: (v) =>
    v.size === 0
      ? null
      : (p) => {
          const l = p.lines.find((x) => x.kind === "ascend");
          return l != null && v.has(variantKeyOf(l.stat, l.flat));
        },
  chip: (v, ctx) =>
    ctx.t("filter.gear.ascensionChip", {
      stats: joinLabels(ASCEND_KEYS.filter((k) => v.has(k)).map(mainKeyLabel)),
    }),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={ASCEND_KEYS.map(statOption)}
      value={value}
      onChange={onChange}
      all={ASCEND_KEYS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

const subKeysOf = (p: UiPiece) =>
  p.lines.filter((l) => l.kind === "sub").map((l) => variantKeyOf(l.stat, l.flat));
const anomKeysOf = (p: UiPiece) => p.anomalous.map((l) => String(l.axis));

/** Substats: must-have / must-not-have per kind (right-click excludes), and
 *  whether every must-have is required or any one of them. Anomalous lines
 *  are not stat kinds and stay out of this vocabulary. */
export const gearSubs: FilterDim<UiPiece, StatDemand, GearFilterCtx> = {
  id: "subs",
  section: "stats",
  label: "filter.substats",
  defaultValue: EMPTY_DEMAND,
  isActive: (v) => demandActive(v),
  // A piece carries SEVERAL substats, so it counts toward each one it has:
  // every button then reads "pieces carrying this stat", which is the
  // question a must-have / must-not gesture asks.
  optionKey: subKeysOf,
  predicate: (v) => {
    if (!demandActive(v)) return null;
    return (p) => demandMet(v, subKeysOf(p));
  },
  chip: (v, ctx) => ctx.t("filter.gear.subsChip", { demand: demandLabel(ctx.t, v, mainKeyLabel) }),
  Control: ({ value, onChange, counts }) => (
    <StatDemandControl
      options={SUB_KEYS.map(statOption)}
      value={value}
      onChange={onChange}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** The eight anomalous accessory substats (SSOT anomalousStatKinds), keyed
 *  by anomalous axis — their own must / must-not row beside the classic one,
 *  since a piece carries them as separate lines. */
const ANOM_AXES = Array.from({ length: ANOM_COUNT }, (_, i) => i);
const anomOption =
  (t: TranslateFn) =>
  (axis: number): Option<string> => ({
    value: String(axis),
    // The same per-axis colour the gear cards and the optimizer paint these in.
    label: (
      <Box component="span" sx={{ color: ANOM_STAT_COLORS[axis] }}>
        {anomAxisLabel(axis, t)}
      </Box>
    ),
    tip: anomAxisLabel(axis, t),
    detail: anomAxisHover(axis, t),
  });
const anomLabel = (t: TranslateFn) => (k: string) => anomAxisLabel(Number(k), t);
export const gearAnomSubs: FilterDim<UiPiece, StatDemand, GearFilterCtx> = {
  id: "anomSubs",
  section: "stats",
  label: "filter.anomalous",
  defaultValue: EMPTY_DEMAND,
  isActive: (v) => demandActive(v),
  optionKey: anomKeysOf,
  predicate: (v) => {
    if (!demandActive(v)) return null;
    return (p) => demandMet(v, anomKeysOf(p));
  },
  chip: (v, ctx) =>
    ctx.t("filter.gear.anomalousChip", { demand: demandLabel(ctx.t, v, anomLabel(ctx.t)) }),
  Control: ({ value, onChange, ctx, counts }) => (
    <StatDemandControl
      options={ANOM_AXES.map(anomOption(ctx.t))}
      value={value}
      onChange={onChange}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** Roll counts per stat: how often each substat was upgraded (the mythical
 *  extra counts as one more, as SFC counts it); a stat absent from the piece
 *  reads 0. Both vocabularies (classic + anomalous) get a row. */
function rollCountsOf(p: UiPiece): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of p.lines) {
    if (l.kind !== "sub") continue;
    m.set(variantKeyOf(l.stat, l.flat), Math.min(5, l.rolls + (l.myth !== 0 ? 1 : 0)));
  }
  for (const l of p.anomalous) m.set(String(l.axis), Math.min(5, l.rolls));
  return m;
}
const rollStatOptions = (t: TranslateFn): Option<string>[] => [
  ...SUB_KEYS.map(statOption),
  ...ANOM_AXES.map(anomOption(t)),
];
/** The two vocabularies share one roll demand, so a key names itself by its
 *  SHAPE: a classic variant key is "statId:flat|pct", an anomalous one is the
 *  bare axis number. */
const rollStatName = (t: TranslateFn) => (k: string) =>
  k.includes(":") ? mainKeyLabel(k) : anomLabel(t)(k);
export const gearRolls: FilterDim<UiPiece, RollDemand, GearFilterCtx> = {
  id: "rolls",
  section: "stats",
  label: "filter.rolls",
  defaultValue: EMPTY_ROLLS,
  isActive: (v) => rollsActive(v),
  predicate: (v) => (rollsActive(v) ? (p) => rollsSatisfied(v, rollCountsOf(p)) : null),
  chip: (v, ctx) =>
    ctx.t("filter.gear.rollsChip", { demand: rollDemandLabel(ctx.t, v, rollStatName(ctx.t)) }),
  Control: ({ value, onChange, ctx }) => (
    <RollDemandControl options={rollStatOptions(ctx.t)} value={value} onChange={onChange} />
  ),
};

const SOURCE_KINDS: readonly PieceSourceKind[] = [
  "inventory",
  "collection",
  "vault",
  // No "reserve" entry: a champion in the reserve vault wears nothing (the
  // game strips her gear on the way in), so it can never match.
];
const sourceOptions = (t: TranslateFn): readonly Option<PieceSourceKind>[] => [
  {
    value: "inventory",
    label: t("filter.gear.unequipped"),
    tip: t("filter.gear.unequippedTip"),
  },
  {
    value: "collection",
    label: t("filter.gear.wornIn", { place: t(CHAMP_LOCATION_LABEL.collection) }),
    tip: t("filter.gear.wornCollectionTip"),
  },
  {
    value: "vault",
    label: t("filter.gear.wornIn", { place: t(CHAMP_LOCATION_LABEL.vault) }),
    tip: t("filter.gear.wornVaultTip"),
  },
];
/** The same words the toggles wear, in the chip's mid-sentence voice. Which
 *  words a language lowers there is its own rule, so it is a key per voice —
 *  never a `.toLowerCase()` over the button labels. */
const sourceChipLabel = (t: TranslateFn, kind: PieceSourceKind): string =>
  kind === "inventory"
    ? t("filter.gear.unequippedMid")
    : t("filter.gear.wornInMid", { place: t(CHAMP_LOCATION_LABEL_MID[kind]) });
export const gearSource: FilterDim<UiPiece, Set<PieceSourceKind>, GearFilterCtx> = {
  id: "source",
  section: "source",
  label: "filter.wornBy",
  defaultValue: new Set(),
  optionKey: (p, ctx) => ctx.sourceOf(p),
  predicate: (v, ctx) => (v.size === 0 ? null : (p) => v.has(ctx.sourceOf(p))),
  chip: (v, ctx) =>
    joinLabels(SOURCE_KINDS.filter((k) => v.has(k)).map((k) => sourceChipLabel(ctx.t, k))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={sourceOptions(ctx.t)}
      value={value}
      onChange={onChange}
      all={SOURCE_KINDS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** Pieces worn by chosen champions or teams' members, or saved for chosen
 *  teams. "Not worn by" keeps everything else,
 *  unequipped pieces included. */
export const gearWearer: FilterDim<UiPiece, WearerValue, GearFilterCtx> = {
  id: "wearer",
  section: "source",
  defaultValue: { keys: new Set(), not: false, saved: false },
  isActive: (v) => v.keys.size > 0,
  predicate: (v, ctx) => {
    if (v.keys.size === 0 || !ctx.wearers) return null;
    const hit = ctx.wearers.hitOf(v.keys, v.saved && picksTeam(v.keys));
    return (p) => hit(p) !== v.not;
  },
  chip: (v, ctx) => {
    const names = [...v.keys].flatMap((k) => ctx.wearers?.chipOf(k).label ?? []);
    const who = ctx.t(v.not ? "filter.wearer.notChip" : "filter.wearer.chip", {
      names: joinLabels(names),
    });
    return v.saved && picksTeam(v.keys)
      ? [who, ctx.t("filter.teamGear.savedChip")].join(ctx.t("filterCtl.joinParts"))
      : who;
  },
  hidden: (ctx) => !ctx.wearers,
  Control: WearerControl,
};

function WearerControl({
  value,
  onChange,
  ctx,
}: {
  value: WearerValue;
  onChange: (next: WearerValue) => void;
  ctx: GearFilterCtx;
}) {
  const [open, setOpen] = useState(false);
  const wearers = ctx.wearers;
  if (!wearers) return null;
  const drop = (key: string) => {
    const keys = new Set(value.keys);
    keys.delete(key);
    onChange({ ...value, keys });
  };
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <PickRow
        label={ctx.t("filter.wearer")}
        empty={ctx.t("filter.wearer.empty")}
        onAdd={() => setOpen(true)}
        onClear={() => onChange({ ...value, keys: new Set() })}
        chips={[...value.keys].map((key) => {
          const chip = wearers.chipOf(key);
          return (
            <PickChip
              key={key}
              label={chip.label}
              icon={chip.color != null ? <ColorDot color={chip.color} /> : undefined}
              removeLabel={chip.label}
              onRemove={() => drop(key)}
            />
          );
        })}
      >
        {open &&
          wearers.picker(
            value.keys,
            (keys) => onChange({ ...value, keys }),
            () => setOpen(false),
          )}
      </PickRow>
      {value.keys.size > 0 && (
        <ValueRow
          label={ctx.t("filter.wearer.mode")}
          value={value.not ? "not" : "worn"}
          onChange={(v) => onChange({ ...value, not: v === "not" })}
          options={[
            { value: "worn", label: ctx.t("filter.wearer.worn") },
            { value: "not", label: ctx.t("filter.wearer.notWorn") },
          ]}
        />
      )}
      {picksTeam(value.keys) && (
        <TeamGearRow saved={value.saved} onChange={(saved) => onChange({ ...value, saved })} />
      )}
    </Stack>
  );
}

/**
 * Unclaimed inbox gear. Its own dimension rather than a `Worn by` option
 * because it must default to HIDDEN — and every other
 * dimension here reads an empty selection as "no filter", which is the exact
 * opposite. So this one is a tri-state whose DEFAULT is "owned only".
 *
 * Unclaimed gear is not the account's yet: it cannot be equipped or sold, and
 * it never shows in a sellfile. Showing it beside owned gear by default would
 * make the collection lie about what is on the account.
 */
export type OwnershipKind = "owned" | "inbox";
const INBOX_KINDS: readonly OwnershipKind[] = ["owned", "inbox"];
const inboxOptions = (t: TranslateFn): readonly Option<OwnershipKind>[] => [
  { value: "owned", label: t("filter.gear.owned"), tip: t("filter.gear.ownedTip") },
  { value: "inbox", label: t("filter.gear.inbox"), tip: t("filter.gear.inboxTip") },
];
export const gearInbox: FilterDim<UiPiece, Set<OwnershipKind>, GearFilterCtx> = {
  id: "inbox",
  section: "source",
  label: "filter.ownership",
  // NOT the "empty = no filter" convention every other dimension uses: owned
  // is a deliberate default, so the SET starts holding it. Both selected =
  // everything; neither is a state the control cannot reach (a toggle that
  // would empty the set is ignored), so the list is never mysteriously blank.
  defaultValue: new Set<OwnershipKind>(["owned"]),
  optionKey: (p) => (p.inbox ? "inbox" : "owned"),
  predicate: (v) =>
    v.size === 0 || v.size === INBOX_KINDS.length
      ? null
      : (p) => v.has(p.inbox ? "inbox" : "owned"),
  // Silent at the default — a chip for "showing what I own" would be noise on
  // every screen. The framework compares against `defaultValue` for that.
  chip: (v, ctx) =>
    v.has("inbox") && !v.has("owned")
      ? ctx.t("filter.gear.inboxOnlyChip")
      : v.has("inbox")
        ? ctx.t("filter.gear.inboxInclChip")
        : "",
  // An account with nothing unclaimed never sees the control — the same rule
  // the other single-vocabulary dimensions follow.
  hidden: (ctx) => !ctx.hasInboxGear,
  Control: ({ value, onChange, ctx, counts }) => (
    // NO `all`: that collapses a full selection to the empty set, which is
    // this dimension's "no filter" — and here selecting both IS the state
    // the user wants held, not a reset. `disabledLast` keeps it from
    // emptying out instead, since an empty set would silently show
    // everything — the opposite of unticking the last option.
    <SetToggles
      options={inboxOptions(ctx.t)}
      value={value}
      onChange={onChange}
      disabledLast
      counts={counts}
      noun={NOUN}
    />
  ),
};

type GlyphState = "glyphed" | "enhanced" | "none";
const GLYPH_ALL: readonly GlyphState[] = ["glyphed", "enhanced", "none"];
const glyphOptions = (t: TranslateFn): readonly Option<GlyphState>[] => [
  { value: "glyphed", label: t("filter.gear.glyphed"), tip: t("filter.gear.glyphedTip") },
  {
    value: "enhanced",
    label: t("filter.gear.enhancedGlyph"),
    tip: t("filter.gear.enhancedGlyphTip"),
  },
  { value: "none", label: t("filter.gear.noGlyph"), tip: t("filter.gear.noGlyphTip") },
];
/** The chip's mid-sentence voice — a key per voice, never `.toLowerCase()`. */
const GLYPH_CHIP_KEYS = {
  glyphed: "filter.gear.glyphedMid",
  enhanced: "filter.gear.enhancedGlyphMid",
  none: "filter.gear.noGlyphMid",
} as const;
export const gearGlyph: FilterDim<UiPiece, Set<GlyphState>, GearFilterCtx> = {
  id: "glyph",
  section: "quality",
  label: "filter.glyphs",
  defaultValue: new Set(),
  optionKey: (p) => {
    const glyphed = p.lines.some((l) => l.glyph > 0);
    if (!glyphed) return "none";
    return p.lines.some((l) => glyphEnhanced(l, p.rank)) ? ["glyphed", "enhanced"] : "glyphed";
  },
  predicate: (v) =>
    v.size === 0
      ? null
      : (p) => {
          const glyphed = p.lines.some((l) => l.glyph > 0);
          if (!glyphed) return v.has("none");
          return (
            v.has("glyphed") || (v.has("enhanced") && p.lines.some((l) => glyphEnhanced(l, p.rank)))
          );
        },
  chip: (v, ctx) =>
    joinLabels(GLYPH_ALL.filter((g) => v.has(g)).map((g) => ctx.t(GLYPH_CHIP_KEYS[g]))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={glyphOptions(ctx.t)}
      value={value}
      onChange={onChange}
      all={GLYPH_ALL}
      counts={counts}
      noun={NOUN}
    />
  ),
};

const yesNo = (
  yes: string,
  yesTip: string,
  no: string,
  noTip: string,
): readonly Option<YesNo>[] => [
  { value: "yes", label: yes, tip: yesTip },
  { value: "no", label: no, tip: noTip },
];

const anomOptions = (t: TranslateFn) =>
  yesNo(
    t("filter.gear.anomalous"),
    t("filter.gear.anomalousTip"),
    t("filter.gear.notAnomalous"),
    t("filter.gear.notAnomalousTip"),
  );
/** The chip's mid-sentence voice — a key per voice, never `.toLowerCase()`. */
const ANOM_CHIP_KEYS = {
  yes: "filter.gear.anomalousMid",
  no: "filter.gear.notAnomalousMid",
} as const;
export const gearAnomalous: FilterDim<UiPiece, Set<YesNo>, GearFilterCtx> = {
  id: "anomalous",
  section: "quality",
  label: "filter.anomalous",
  defaultValue: new Set(),
  optionKey: (p) => (isAnomalousPiece(p) ? "yes" : "no"),
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(isAnomalousPiece(p) ? "yes" : "no")),
  chip: (v, ctx) => joinLabels(YES_NO.filter((y) => v.has(y)).map((y) => ctx.t(ANOM_CHIP_KEYS[y]))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={anomOptions(ctx.t)}
      value={value}
      onChange={onChange}
      all={YES_NO}
      counts={counts}
      noun={NOUN}
    />
  ),
};

const reworkedOptions = (t: TranslateFn) =>
  yesNo(
    t("filter.gear.reworked"),
    t("filter.gear.reworkedTip"),
    t("filter.gear.notReworked"),
    t("filter.gear.notReworkedTip"),
  );
/** The chip's mid-sentence voice — a key per voice, never `.toLowerCase()`. */
const REWORKED_CHIP_KEYS = {
  yes: "filter.gear.reworkedMid",
  no: "filter.gear.notReworkedMid",
} as const;
/**
 * Whether chaos ore has reworked the piece — the filter beside the badge the
 * gear tiles draw on their top-right corner.
 *
 * Two toggles rather than SFC's one cycling chip: the pair carries live
 * counts, disables itself at zero, and can say "either" by having both on.
 * A three-state cycle can express none of that.
 */
export const gearReworked: FilterDim<UiPiece, Set<YesNo>, GearFilterCtx> = {
  id: "reworked",
  section: "quality",
  label: "filter.reworked",
  defaultValue: new Set(),
  optionKey: (p) => (isReworkedPiece(p) ? "yes" : "no"),
  predicate: (v) => (v.size === 0 ? null : (p) => v.has(isReworkedPiece(p) ? "yes" : "no")),
  chip: (v, ctx) =>
    joinLabels(YES_NO.filter((y) => v.has(y)).map((y) => ctx.t(REWORKED_CHIP_KEYS[y]))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={reworkedOptions(ctx.t)}
      value={value}
      onChange={onChange}
      all={YES_NO}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/**
 * What SellfileCreator's sellfile says about the piece.
 *
 * Keep/sell, and no third option: SFC's own UI also has "safeguarded" (a
 * rule would have sold it, a Safeguard re-kept it), but a `.hsf` is the
 * FLATTENED output of its generator and the marker identifying a
 * safeguard-injected rule does not survive into the file. Offering a
 * toggle we cannot answer would be worse than not offering it.
 *
 * SHOWN even before a sellfile exists, disabled and saying why.
 * Hiding it made the whole feature undiscoverable: with no
 * upload yet there was nothing on the panel to hint that the creator can
 * answer this at all. The toggles disable themselves at a zero count, so
 * the no-sellfile state needs no special casing — only an honest hover.
 *
 * A piece acquired AFTER the upload has no verdict either, and matches
 * neither option rather than being guessed into "keep".
 */
export type SfcVerdictKind = "keep" | "sell" | "safeguarded";
/** What the hover says when no sellfile has been uploaded — the toggles are
 *  dead until one is, and a bare disabled control explains nothing. */
const sfcUnavailable = (t: TranslateFn) =>
  t("filter.gear.sfcUnavailable", { page: t("nav.sellfileCreator") });
/** Each verdict's label and hover, in one table so the toggles and the chip
 *  cannot drift — a ternary per call site is how a third state gets missed. */
const SFC_LABELS: Record<SfcVerdictKind, { label: I18nKey; tip: I18nKey }> = {
  keep: { label: "filter.gear.sfcKeep", tip: "filter.gear.sfcKeepTip" },
  sell: { label: "filter.gear.sfcSell", tip: "filter.gear.sfcSellTip" },
  safeguarded: {
    label: "filter.gear.sfcSafeguarded",
    tip: "filter.gear.sfcSafeguardedTip",
  },
};
/** The order the toggles read in: what the sellfile keeps, what it sells, and
 *  what it sold-but-for-a-safeguard. */
const SFC_KINDS: readonly SfcVerdictKind[] = ["keep", "sell", "safeguarded"];
const sfcOptions = (
  t: TranslateFn,
  ready: boolean,
  kinds: readonly SfcVerdictKind[],
): readonly Option<SfcVerdictKind>[] =>
  kinds.map((value) => ({
    value,
    label: t(SFC_LABELS[value].label),
    tip: ready ? t(SFC_LABELS[value].tip) : sfcUnavailable(t),
  }));
/** No counts at all — every option reads as zero and disables itself. A module
 *  constant so the control does not allocate a fresh Map per render. */
const EMPTY_COUNTS: OptionCounts = new Map();
export const gearSfcVerdict: FilterDim<UiPiece, Set<SfcVerdictKind>, GearFilterCtx> = {
  id: "sfcVerdict",
  section: "sellfile",
  // The section already says "Sellfile"; a row label would repeat it.
  label: "filter.verdict",
  defaultValue: new Set(),
  // Only an ABSENT field hides it; an explicit null shows the disabled
  // toggles with the "export one first" hover.
  hidden: (ctx) => ctx.sfcVerdict === undefined,
  optionKey: (p, ctx) => ctx.sfcVerdict?.(p) ?? null,
  predicate: (v, ctx) => {
    const verdictOf = ctx.sfcVerdict;
    if (v.size === 0 || verdictOf == null) return null;
    // An unjudged piece has no verdict, so it matches NEITHER toggle — which
    // is why both-on is still a narrowing (judged gear only) rather than the
    // no-op it would be for any other dimension.
    return (p) => {
      const verdict = verdictOf(p);
      return verdict != null && v.has(verdict);
    };
  },
  chip: (v, ctx) =>
    joinLabels(SFC_KINDS.filter((k) => v.has(k)).map((k) => ctx.t(SFC_LABELS[k].label))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      // "Safeguarded" is offered only when a verdict can actually BE one.
      // A `.hsf` cannot express a rescue, so on that route the toggle would
      // be a permanently empty option asking a question nothing can answer.
      options={sfcOptions(
        ctx.t,
        ctx.sfcVerdict != null,
        ctx.sfcHasSafeguards ? SFC_KINDS : SFC_KINDS.filter((k) => k !== "safeguarded"),
      )}
      value={value}
      onChange={onChange}
      // NO `all`. Everywhere else "every option on" collapses to "no filter",
      // because it selects the same rows. Here it does NOT: both on means
      // JUDGED gear only, which still excludes everything the sellfile never
      // matched. Collapsing it also silently un-asked the question and blanked
      // the rule names on the cards.
      // No sellfile ⇒ no counts ⇒ every option disables itself, which is
      // exactly the wanted state; the tips above say why.
      counts={ctx.sfcVerdict != null ? counts : EMPTY_COUNTS}
      noun={NOUN}
    />
  ),
};

/**
 * SCOPE — a compare mode, not a filter (SFC calls it this; its own code still
 * says `matched`).
 *
 * It answers the question a sell verdict raises: sold COMPARED TO WHAT? With
 * Scope on, the pieces the sellfile SELLS are shown at full strength, the gear
 * that competes with them — same set and slot, so a like-for-like alternative
 * — is dimmed beside them, and everything unrelated is hidden. Turning on
 * "SFC keep" instead flips the focus: the kept siblings lead and the sold
 * piece dims, which is the same comparison read from the other end.
 *
 * Deliberately NOT a third option inside the verdict toggles: those pick WHICH
 * verdicts to show, this changes what the list is FOR. SFC keeps them separate
 * for the same reason.
 */
const scopeOptions = (t: TranslateFn): readonly Option<"on">[] => [
  { value: "on", label: t("filter.gear.scope"), tip: t("filter.gear.scopeTip") },
];
export const gearSfcScope: FilterDim<UiPiece, Set<"on">, GearFilterCtx> = {
  id: "sfcScope",
  section: "sellfile",
  label: "filter.compare",
  defaultValue: new Set(),
  hidden: (ctx) => ctx.sfcVerdict === undefined,
  // Scope REORDERS and DIMS; the hiding it does is companion-relative and
  // cannot be expressed as a per-row predicate, so the page applies it when
  // building cells. Null here keeps the framework's row filtering out of it.
  predicate: () => null,
  chip: (v, ctx) => (v.size > 0 ? ctx.t("filter.gear.scopeChip") : ""),
  Control: ({ value, onChange, ctx }) => (
    <SetToggles
      options={scopeOptions(ctx.t)}
      value={value}
      onChange={onChange}
      // No `all`: one option, and "every option on" must not collapse it to
      // empty — that would make the button un-turn-on-able.
      counts={ctx.sfcVerdict != null ? undefined : EMPTY_COUNTS}
      noun={NOUN}
    />
  ),
};

/** Improvement chance bands, ascending. */
export const IMPROVE_BANDS = ["low", "mid", "high", "top"] as const;
export type ImproveBand = (typeof IMPROVE_BANDS)[number];
/** Each band's lower bound in percent, its word and its hover. */
const BANDS: Record<ImproveBand, { from: number; label: I18nKey; tip: I18nKey }> = {
  low: { from: 0, label: "filter.gear.improveLow", tip: "filter.gear.improveLowTip" },
  mid: { from: 25, label: "filter.gear.improveMid", tip: "filter.gear.improveMidTip" },
  high: { from: 50, label: "filter.gear.improveHigh", tip: "filter.gear.improveHighTip" },
  top: { from: 75, label: "filter.gear.improveTop", tip: "filter.gear.improveTopTip" },
};
/** The highest band whose lower bound `percent` reaches. */
const bandOf = (percent: number): ImproveBand =>
  IMPROVE_BANDS.filter((b) => percent >= BANDS[b].from).pop() ?? "low";

/** A piece's band, or null where the chance is not known. */
const improveBandOf = (p: UiPiece, ctx: GearFilterCtx): ImproveBand | null => {
  const percent = ctx.improveChance?.(p);
  return percent == null ? null : bandOf(percent);
};
/** FILTER by the sellfile engine's improvement chance. Using it makes the
 *  page read the figure from the engine (see `sfc_improvement_chances`). */
export const gearImproveChance: FilterDim<UiPiece, Set<ImproveBand>, GearFilterCtx> = {
  id: "improveChance",
  section: "sellfile",
  label: "filter.gear.improve",
  info: {
    lead: "filter.gear.improveInfo",
    points: [
      "filter.gear.improveInfoWho",
      "filter.gear.improveInfoRolls",
      "filter.gear.improveInfoSize",
      "filter.gear.improveInfoScore",
      "filter.gear.improveInfoCut",
      "filter.gear.improveInfoShare",
    ],
    note: "filter.gear.improveInfoNote",
  },
  defaultValue: new Set(),
  hidden: (ctx) => ctx.improveChance === undefined,
  optionKey: (p, ctx) => improveBandOf(p, ctx),
  predicate: (v, ctx) => {
    if (v.size === 0 || ctx.improveChance == null) return null;
    // A piece whose chance is unknown matches no band, like an unjudged piece.
    return (p) => {
      const band = improveBandOf(p, ctx);
      return band != null && v.has(band);
    };
  },
  chip: (v, ctx) =>
    joinLabels(IMPROVE_BANDS.filter((b) => v.has(b)).map((b) => ctx.t(BANDS[b].label))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={IMPROVE_BANDS.map((b) => ({
        value: b,
        label: ctx.t(BANDS[b].label),
        tip: ctx.t(BANDS[b].tip),
        // A failed read says why on every band, rather than filtering nothing unexplained.
        detail: ctx.improveError != null ? uiMsgFromError(ctx.t, ctx.improveError) : undefined,
      }))}
      value={value}
      onChange={onChange}
      // Not read yet: enabled, so the first press is what asks for it.
      counts={ctx.improveChance != null ? counts : undefined}
      noun={NOUN}
    />
  ),
};

/** What the page does with the figure besides filtering: write it on each card
 *  ("show"), and order each group by it ("sort"). A view, not a filter — it
 *  hides nothing, so the page applies it when building cells. */
export type ImproveView = "show" | "sort";
const IMPROVE_VIEWS: readonly ImproveView[] = ["show", "sort"];
const IMPROVE_VIEW_LABEL: Record<ImproveView, { label: I18nKey; tip: I18nKey }> = {
  show: { label: "filter.gear.improveShow", tip: "filter.gear.improveShowTip" },
  sort: { label: "filter.gear.improveSort", tip: "filter.gear.improveSortTip" },
};
export const gearImproveView: FilterDim<UiPiece, Set<ImproveView>, GearFilterCtx> = {
  id: "improveView",
  section: "sellfile",
  label: "filter.gear.improveView",
  defaultValue: new Set(),
  hidden: (ctx) => ctx.improveChance === undefined,
  predicate: () => null,
  chip: (v, ctx) =>
    joinLabels(
      IMPROVE_VIEWS.filter((k) => v.has(k)).map((k) => ctx.t(IMPROVE_VIEW_LABEL[k].label)),
    ),
  Control: ({ value, onChange, ctx }) => (
    <SetToggles
      options={IMPROVE_VIEWS.map((k) => ({
        value: k,
        label: ctx.t(IMPROVE_VIEW_LABEL[k].label),
        tip: ctx.t(IMPROVE_VIEW_LABEL[k].tip),
      }))}
      value={value}
      onChange={onChange}
      noun={NOUN}
    />
  ),
};

/** App-own tags the piece carries (color dot + label per USED tag), plus
 *  "no tag" — the gear nobody has marked is a real thing to look for. The
 *  champion catalog's twin (`champTags`); the piece side of the same model. */
export const gearTags: FilterDim<UiPiece, Set<number>, GearFilterCtx> = {
  id: TAGS_DIM,
  section: "tags",
  label: "filter.tags",
  defaultValue: new Set(),
  optionKey: (p, ctx) => {
    const carried = visibleTagsOf(ctx.tags, "gear", p.id);
    return carried.length > 0 ? carried.map((s) => s.id) : NO_TAG;
  },
  predicate: (v, ctx) =>
    v.size === 0 ? null : (p) => tagsHit(visibleTagsOf(ctx.tags, "gear", p.id), v),
  chip: (v, ctx) => tagChip(v, ctx.tags, ctx.t),
  hidden: (ctx) => ctx.usedTags.length === 0,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={tagOptions(ctx.usedTags, ctx.t)}
      value={value}
      onChange={onChange}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** What a SAVED filter written from these dimensions belongs to
 *  (`src/filters/presets.tsx`): every surface mounting this vocabulary offers
 *  the same saved list, and no surface mounting the other one does. */
export const GEAR_CATALOG = "gear";

/** When the piece was last used in a recorded fight. */
export const gearLastUsed = usageDim<UiPiece, GearFilterCtx>({
  section: "usage",
  noun: NOUN,
  of: (p, ctx) => ctx.usageOf?.(p),
  known: (ctx) => ctx.usageOf != null,
});

/** The catalog, in chip/panel order. */
export const GEAR_DIMS = [
  gearFamily,
  gearSlots,
  gearRank,
  gearRarity,
  gearLevel,
  gearAscend,
  gearSets,
  gearMain,
  gearAscendStat,
  gearSubs,
  gearAnomSubs,
  gearRolls,
  gearSource,
  gearWearer,
  gearInbox,
  gearSfcVerdict,
  gearSfcScope,
  gearImproveChance,
  gearImproveView,
  gearGlyph,
  gearAnomalous,
  gearReworked,
  gearLastUsed,
  gearTags,
] as const;

/** Set id → piece count over the WHOLE collection — the set tiles' vocabulary
 *  (stable while filters change; the live counts come from the registry). */
export function setsOn(pieces: readonly UiPiece[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const p of pieces) counts.set(p.set, (counts.get(p.set) ?? 0) + 1);
  return counts;
}

/** Owner id → place, built once per roster; `sourceOf` for the ctx. */
export function pieceSourceIndex(
  champions: readonly { id: number; inStorage: boolean; inReserve: boolean }[],
): (p: UiPiece) => PieceSourceKind {
  const place = new Map<number, ChampLocation>();
  for (const c of champions) place.set(c.id, champLocation(c));
  return (p) => (p.owner != null ? (place.get(p.owner) ?? "inventory") : "inventory");
}
