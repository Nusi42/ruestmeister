// The champion filter catalog — every dimension a champion collection can
// narrow by, defined ONCE (see `core.tsx`). The champ table (page and dialog)
// and the preset member grid mount these; each adds its own local dimensions
// after (`extra`). Vocabularies come from the SSOT via `optimizer/model.ts`
// and `rosterPicker.tsx`, never literals here.

import { numberedNames } from "../copyMarks";
import { rarityName } from "../relics";
import { champOtherEffectsDim, champStatusEffectsDim, type ChampEffects } from "./effectDims";
import { usageDim } from "./usageDim";
import { awakenedCount, SOUL_GRADES, type SoulKind } from "../souls";
import type { UsageBucket } from "../usage";
import Stack from "@mui/material/Stack";
import type { HeroBaseStats, RosterChamp } from "../api";
import {
  ColorDot,
  RarityName,
  IconLabel,
  SetIcon,
  StatName,
  stripGameRichText,
  ValueRow,
} from "../components";
import gameSurface, { difficultyLabel } from "../gameSurface";
import { tNodes, type I18nKey, type TranslateFn } from "../i18n";
import { GameIcon } from "../icons";
import {
  areaTypeLabel,
  areaTypeOrder,
  type AuraClause,
  auraClausesOf,
  BLESSING_DIVINITIES,
  BLESSINGS,
  blessingInfo,
  CAPSTONE_MASTERIES,
  masteryName,
  capstoneMasteriesOf,
  champLocation,
  CHAMP_LOCATION_LABEL,
  CHAMP_LOCATION_LABEL_MID,
  type ChampLocation,
  type EquipState,
  MASTERY_TREES,
  type MasteryFill,
  masteryFillOf,
  RELIC_SUBGROUP_TITLES,
  RELICS,
  relicInfo,
  SET_WALL,
  setName,
  STAT_LABELS,
  byStatOrder,
  forestRoleName,
  type ForestFilter,
  type Tag,
  type Tags,
  type UiChampion,
  usedTags as usedTagsOf,
  visibleTagsOf,
  NO_TAG,
  TAGS_DIM,
} from "../optimizer/model";
import { AFFINITY_ROSTER_ORDER, champHit, RARITY_ORDER } from "../heroKind";
import { ALL_LOCATIONS, factionLabel } from "../rosterPicker";
import { CONTROLS, RARITY_COLORS, NO_VALUE } from "../theme";
import {
  AffinityMark,
  BlessingIcon,
  MasteryIcon,
  RelicIcon,
  ROLES,
  RoleName,
  blessingDetail,
  masteryText,
  relicIdentity,
  roleLabel,
} from "../champIdentity";
import { type FilterDim, FilterRow, type FilterSection, type FilterSet } from "./core";
import { tagChip, tagOptions, tagsHit } from "./tagFilter";
import {
  demandActive,
  type Option,
  type Range,
  RangeControl,
  SetToggles,
  type StatDemand,
  StatDemandControl,
  TileGroups,
  inRange,
  rangeLabel,
  type CountNoun,
  joinLabels,
  TeamGearRow,
} from "./controls";

const HERO_TYPE = gameSurface.staticData.heroType;
/** Alliance display name → member faction enum names (SSOT). */
const FACTION_ALLIANCES: Record<string, string[]> = HERO_TYPE.factionAlliances;
/** Every alliance has this many factions, so the rows share one grid and the
 *  factions line up column by column. */
const FACTION_COLUMNS = Math.max(...Object.values(FACTION_ALLIANCES).map((m) => m.length));

/** What every champion dimension sees per row: the roster row (identity,
 *  rank, place), the store champion where captured (gear, masteries), and
 *  the two per-surface joins that are cheap to precompute (the visible
 *  tags carried, slot-gate-aware equip state). */
export type ChampFilterRow = {
  row: RosterChamp;
  champ?: UiChampion;
  tags: readonly Tag[];
  equip: EquipState | null;
  /** The COMPLETED sets she wears, `[setKindId, times]` — what the Gear
   *  column draws. Absent on a host that has not read her gear; the sets
   *  dimension hides itself until some row states them. */
  sets?: readonly (readonly [number, number])[];
  /** Her TYPE's base sheet, which is where her own leader aura rides
   *  (`useHeroAuras`). `null` = the corpus answered and she has none;
   *  `undefined` = not read yet, which is why the aura dimensions hide
   *  themselves until the collection's sheets have landed — a filter that
   *  silently drops half the roster while a fetch is in flight is worse than
   *  one that is not offered yet. */
  aura?: HeroBaseStats | null;
  /** The pieces saved for her in the team this collection IS (the Teams
   *  page's members). Absent everywhere else, and the Gear tags filter then
   *  offers no "saved gear" side. */
  savedGear?: readonly number[];
  /** When she was last used in a recorded fight, as a filter bucket. Absent
   *  on a host that does not offer it. */
  lastUsed?: UsageBucket;
  /** What her skills do. Absent until read (the effect filters hide until
   *  every row has it), and on a host that does not read it. */
  effects?: ChampEffects;
  /** Whether the account has a champion of her kind — the Index page's rows
   *  only, which are the game's champions rather than the account's. */
  owned?: boolean;
  /** How many copies of her kind the account has, counted over the whole
   *  roster. Absent on a host that does not know. */
  copies?: number;
  /** Whether the food settings let a farm run use her up now. Absent on a
   *  host that does not ask (`foodIds` in the farm's roster module). */
  food?: boolean;
  /** Placed in a faction guardian slot the game has not finished. Absent
   *  while the game is not read. */
  guardian?: boolean;
  /** Her souls and copies — only while the Index page's Souls view is on,
   *  which is what offers the Souls filters. */
  soul?: SoulKind<RosterChamp>;
  /** Some soul of hers is probably not worth keeping (`spareSouls`); with
   *  `soul`. */
  soulExtra?: boolean;
};

/** What the surface knows and the controls need: the vocabularies actually
 *  PRESENT on this collection (a filter offers only what can match). */
export type ChampFilterCtx = {
  /** The Grim Forest decks and roles (`forestFilterOf`). */
  forest: ForestFilter;
  /** The translate function. A dimension is a module constant and cannot call
   *  a hook, so every callback that writes words takes `t` off the context the
   *  surface (a component) built. */
  t: TranslateFn;
  /** Case-folded for the ACTIVE language, for the same reason `t` is here: a
   *  dimension is a module constant and cannot call a hook. `toLowerCase()`
   *  maps Turkish I → ı, so a reader typing the word printed on a row would
   *  not match the row. */
  fold: (text: string) => string;
  tags: Tags;
  /** Visible tags carried by at least one champion here. */
  usedTags: Tag[];
  /** Visible GEAR tags on at least one piece someone here wears, or has
   *  saved for her team. */
  usedGearTags: Tag[];
  /** Some row here has team-saved gear (`ChampFilterRow.savedGear`). */
  hasSavedGear: boolean;
  /** Some row here states when she was last used (`ChampFilterRow.lastUsed`). */
  hasUsage: boolean;
  /** Every row here states what her skills do (`ChampFilterRow.effects`). */
  effectsRead: boolean;
  /** Some row here states whether the account has her (`ChampFilterRow.owned`). */
  hasOwned: boolean;
  /** Some row here states how many copies of her the account has. */
  hasCopies: boolean;
  /** Some row here states whether she is food (`ChampFilterRow.food`). */
  hasFood: boolean;
  /** Some row here states whether she is a faction guardian. */
  hasGuardian: boolean;
  /** The Souls view is on: its rows carry their souls (`ChampFilterRow.soul`). */
  soulsOn: boolean;
  /** Distinct in-game tag ids on this collection (0 = untagged). */
  markers: number[];
  markerLabel: (m: number) => string;
  factions: string[];
  levelMax: number;
  empowers: number[];
  blessingGrades: number[];
  /** Blessing ids present (0 = unblessed) with counts. */
  blessings: Map<number, number>;
  /** Some row here carries its store champion, so its masteries are known. */
  hasMasteries: boolean;
  /** Capstone mastery ids present (0 = no capstone) with counts. */
  capstones: Map<number, number>;
  /** Relic ids worn (0 = none) with counts. */
  relics: Map<number, number>;
  /** Completed set ids worn (0 = none complete) with counts, over the rows
   *  that state their sets at all. */
  setsWorn: Map<number, number>;
  /** Aura stat axes present on this collection, ascending; `NO_AURA` for the
   *  champions who carry none. Empty until the sheets have landed. */
  auraAxes: number[];
  /** Aura scopes present — `AreaTypeId` keys and prefixed affinity ones,
   *  plus `UNSCOPED` for the clauses that reach everyone. Empty until the
   *  sheets have landed. */
  auraAreas: string[];
  /** Whether anyone here carries a Unity Aura — the toggle is pointless on a
   *  collection with none, and worth offering the moment one appears. */
  auraUnity: boolean;
  /** Whether every row's sheet has been read — the aura dimensions are only
   *  offered once the answer is complete. */
  aurasRead: boolean;
};

/** What every champion option's live count counts. */
const NOUN: CountNoun = "noun.champions";

/** The tile of a champion with none (0), in a group of its own. */
const noneGroup = (t: TranslateFn, tip: I18nKey): { title: string; options: Option<number>[] } => ({
  title: t("filter.champ.noneGroup"),
  options: [
    {
      value: 0,
      label: <GameIcon kind="marker" id={0} size={CONTROLS.gearIcon.set} fallback={NO_VALUE} />,
      tip: t(tip),
    },
  ],
});

// ---- two bodies ------------------------------------------------------------
// A Mythical has a second form, and the corpus states its OWN role and
// affinity (HeroForm carries both; the sheet's `forms[0]` is that body). So a
// champion answers the role and affinity filters for EITHER body, and the
// table shows her in whichever body the filter asked for.
// The Chimera's further bodies ride the same list, but no roster
// fields a Chimera, so "the other body" is the second form throughout.

/** The identity a body wears — what the role and affinity rows read. */
export type FormIdentity = { role: string | null; affinity: string | null };

/** Her OTHER body, where she has one: its own role and affinity, her first
 *  body's where the corpus states none. `null` for a one-body champion and
 *  until her sheet has landed — the two are told apart by `ctx.aurasRead`. */
export function altFormOf(r: {
  row: RosterChamp;
  aura?: HeroBaseStats | null;
}): FormIdentity | null {
  const f = r.aura?.forms?.[0];
  if (!f) return null;
  return { role: f.role ?? r.row.role, affinity: f.affinity ?? r.row.affinity };
}

/** The body a row is SHOWN in — the alt one when the host says so and the
 *  corpus knows it, else her first. */
export function shownForm(r: {
  row: RosterChamp;
  aura?: HeroBaseStats | null;
  isAlt?: boolean;
}): FormIdentity {
  return (r.isAlt ? altFormOf(r) : null) ?? { role: r.row.role, affinity: r.row.affinity };
}

/** Both bodies' identities, first body first. */
const formsOf = (r: ChampFilterRow): FormIdentity[] => {
  const alt = altFormOf(r);
  const base = { role: r.row.role, affinity: r.row.affinity };
  return alt ? [base, alt] : [base];
};

/** The distinct values one field takes across her bodies — an option key. */
const acrossForms = (r: ChampFilterRow, field: keyof FormIdentity): string | string[] | null => {
  const vs = [...new Set(formsOf(r).map((f) => f[field]))].filter((v): v is string => v != null);
  return vs.length === 0 ? null : vs.length === 1 ? vs[0] : vs;
};

/** Which body the role and affinity filters leave standing: `true` = her
 *  other body, `false` = her first, `null` = the filters do not decide (both
 *  pass, neither passes, nothing is narrowing, or she has one body) and the
 *  host's own choice stands. */
export function formPickedBy(
  roles: ReadonlySet<string>,
  affinities: ReadonlySet<string>,
  row: RosterChamp,
  alt: FormIdentity | null,
): boolean | null {
  if (!alt || (roles.size === 0 && affinities.size === 0)) return null;
  const passes = (f: FormIdentity) =>
    (roles.size === 0 || (f.role != null && roles.has(f.role))) &&
    (affinities.size === 0 || (f.affinity != null && affinities.has(f.affinity)));
  const first = passes({ role: row.role, affinity: row.affinity });
  const other = passes(alt);
  return first === other ? null : other;
}

export const CHAMP_SECTIONS: FilterSection[] = [
  { id: "souls", label: "filter.souls" },
  { id: "champion", label: "filter.champion" },
  { id: "where", label: "filter.whereEquipped" },
  { id: "sets", label: "filter.sets" },
  { id: "faction", label: "filter.faction" },
  { id: "relic", label: "filter.relic" },
  { id: "blessing", label: "filter.blessing" },
  { id: "masteries", label: "filter.masteries" },
  { id: "effects", label: "filter.champ.effectsSection" },
  { id: "aura", label: "filter.aura" },
  { id: "tags", label: "filter.tagsAndInGameTags" },
  { id: "forest", label: "filter.grimForest" },
  { id: "usage", label: "usage.lastUsed" },
];

const GRADE_BUCKETS = [6, 5, 4, 3, 2];
/** 2 is the bottom bucket and collects everything at or below it, so it reads
 *  as its own whole label rather than the bare number the others wear. */
const gradeLabel = (t: TranslateFn, g: number) =>
  g === 2 ? t("filter.champ.starsAtMost", { n: g }) : t("filter.champ.stars", { n: g });

/** Equipment-state vocabulary (UI copy, not game data), in display order.
 *  "Full" respects the game's own slot gates — see `equipState`. */
export const EQUIP_STATES: readonly EquipState[] = ["full", "partial", "none"];
export const equipOptions = (t: TranslateFn): readonly Option<EquipState>[] => [
  {
    value: "full",
    label: t("filter.champ.fullyEquipped"),
    tip: t("filter.champ.fullyEquippedTip"),
  },
  {
    value: "partial",
    label: t("filter.champ.partiallyEquipped"),
    tip: t("filter.champ.partiallyEquippedTip"),
  },
  { value: "none", label: t("filter.champ.noGear"), tip: t("filter.champ.noGearTip") },
];
/** The chip's mid-sentence voice. Which words a language lowers mid-sentence
 *  is its own rule, so it is a key per voice — never `.toLowerCase()`. */
const EQUIP_CHIP_KEYS = {
  full: "filter.champ.fullyEquippedMid",
  partial: "filter.champ.partiallyEquippedMid",
  none: "filter.champ.noGearMid",
} as const;

// ---- the dimensions --------------------------------------------------------

export const champQuery: FilterDim<ChampFilterRow, string, ChampFilterCtx> = {
  id: "query",
  section: "champion",
  defaultValue: "",
  sticky: true,
  predicate: (q, { fold }) => {
    const needle = fold(q.trim());
    return needle === ""
      ? null
      : (r) =>
          champHit(needle, fold, {
            names: numberedNames(r.row),
            typeId: r.row.typeId,
            ids: [r.row.id],
          });
  },
};

export const champAffinity: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "affinity",
  section: "champion",
  label: "filter.affinity",
  defaultValue: new Set(),
  // EITHER body's — a Mythical whose second form changes affinity answers to
  // both, and is counted once under each.
  optionKey: (r) => acrossForms(r, "affinity"),
  predicate: (v) =>
    v.size === 0 ? null : (r) => formsOf(r).some((f) => f.affinity !== null && v.has(f.affinity)),
  chip: (v, ctx) => joinLabels([...v].map((r) => rarityName(ctx.t, r))),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={[...AFFINITY_ROSTER_ORDER].reverse().map((a) => ({
        value: a,
        label: (
          <>
            <AffinityMark affinity={a} />
            {a}
          </>
        ),
      }))}
      value={value}
      onChange={onChange}
      all={AFFINITY_ROSTER_ORDER}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** Her ROLE — Attack, Defense, HP or Support. The
 *  whole vocabulary is always offered (a role nobody here has is simply
 *  disabled by its count), the way affinity is. */
export const champRole: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "role",
  section: "champion",
  label: "filter.role",
  defaultValue: new Set(),
  // EITHER body's — see `altFormOf`.
  optionKey: (r) => acrossForms(r, "role"),
  predicate: (v) =>
    v.size === 0 ? null : (r) => formsOf(r).some((f) => f.role !== null && v.has(f.role)),
  chip: (v, ctx) => joinLabels(ROLES.filter((role) => v.has(role)).map((r) => roleLabel(r, ctx.t))),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={ROLES.map((role) => ({ value: role, label: <RoleName role={role} named /> }))}
      value={value}
      onChange={onChange}
      all={ROLES}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const champRarity: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "rarity",
  section: "champion",
  label: "filter.rarity",
  defaultValue: new Set(),
  optionKey: (r) => r.row.rarity,
  predicate: (v) => (v.size === 0 ? null : (r) => r.row.rarity !== null && v.has(r.row.rarity)),
  chip: (v) => joinLabels([...v]),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={[...RARITY_ORDER].reverse().map((r) => ({
        value: r,
        label: (
          <>
            <ColorDot color={RARITY_COLORS[r]} />
            <RarityName rarity={r} />
          </>
        ),
      }))}
      value={value}
      onChange={onChange}
      all={RARITY_ORDER}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** Star-rank buckets: 6/5/4/3, and 2 = "≤2★" (grades 0–2). */
export const champStars: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "stars",
  section: "champion",
  label: "filter.stars",
  defaultValue: new Set(),
  optionKey: (r) => Math.max(2, r.row.grade),
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(Math.max(2, r.row.grade))),
  chip: (v, ctx) => joinLabels([...v].sort((a, b) => b - a).map((g) => gradeLabel(ctx.t, g))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={GRADE_BUCKETS.map((g) => ({ value: g, label: gradeLabel(ctx.t, g) }))}
      value={value}
      onChange={onChange}
      all={GRADE_BUCKETS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const champLevel: FilterDim<ChampFilterRow, Range, ChampFilterCtx> = {
  id: "level",
  section: "champion",
  label: "filter.level",
  defaultValue: null,
  predicate: (v) => (v == null ? null : (r) => inRange(v, r.row.level)),
  chip: (v, ctx) => (v ? rangeLabel(ctx.t, "filter.champ.levelPrefix", v, 1, ctx.levelMax) : null),
  hidden: (ctx) => ctx.levelMax <= 1,
  Control: ({ value, onChange, ctx }) => (
    <RangeControl
      value={value}
      onChange={onChange}
      min={1}
      max={ctx.levelMax}
      labelKey="filter.champ.levelPrefix"
    />
  ),
};

/** Potion ascension 0..6 (the purple stars). */
const ASCENSIONS = [0, 1, 2, 3, 4, 5, 6];
export const champAscension: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "ascension",
  section: "champion",
  label: "filter.ascension",
  defaultValue: new Set(),
  optionKey: (r) => r.row.ascension,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.row.ascension)),
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => b - a)
        .map((a) =>
          a === 0
            ? ctx.t("filter.champ.notAscendedChip")
            : ctx.t("filter.champ.ascendedChip", { n: a }),
        ),
    ),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ASCENSIONS.map((a) => ({
        value: a,
        // 0 is a rank in the same series as 1, 2, … — a word here would make
        // the row read as a state beside numbers instead of a scale.
        label: String(a),
        tip:
          a === 0
            ? ctx.t("filter.champ.notAscendedTip")
            : ctx.t("filter.champ.ascendedTimesTip", { n: a }),
      }))}
      value={value}
      onChange={onChange}
      all={ASCENSIONS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const champEmpower: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "empower",
  section: "champion",
  label: "filter.empowerment",
  defaultValue: new Set(),
  optionKey: (r) => r.row.empower,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.row.empower)),
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => b - a)
        .map((e) =>
          e === 0
            ? ctx.t("filter.champ.notEmpoweredChip")
            : ctx.t("filter.champ.empoweredChip", { n: e }),
        ),
    ),
  hidden: (ctx) => ctx.empowers.length <= 1,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ctx.empowers.map((e) => ({
        value: e,
        // 0 is a rank in the same series as +1, +2, … — a word here would make
        // the row read as a state beside numbers instead of a scale. Bare "0",
        // not "+0": the game never writes a zero empowerment with a sign.
        label:
          e === 0 ? ctx.t("filter.champ.notEmpowered") : ctx.t("filter.champ.empowered", { n: e }),
        tip:
          e === 0
            ? ctx.t("filter.champ.notEmpoweredTip")
            : ctx.t("filter.champ.empoweredTip", { n: e }),
      }))}
      value={value}
      onChange={onChange}
      all={ctx.empowers}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const champAwakening: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "awakening",
  section: "champion",
  label: "filter.awakening",
  defaultValue: new Set(),
  optionKey: (r) => r.row.blessingGrade,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.row.blessingGrade)),
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => b - a)
        .map((g) =>
          g === 0
            ? ctx.t("filter.champ.notAwakenedChip")
            : ctx.t("filter.champ.awakenedChip", { n: g }),
        ),
    ),
  hidden: (ctx) => ctx.blessingGrades.length <= 1,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ctx.blessingGrades.map((g) => ({
        value: g,
        // 0 is a rank in the same series as 1, 2, … — a word here would make
        // the row read as a state beside numbers instead of a scale.
        label: String(g),
        tip:
          g === 0
            ? ctx.t("filter.champ.notAwakenedTip")
            : ctx.t("filter.champ.awakenedTip", { n: g }),
      }))}
      value={value}
      onChange={onChange}
      all={ctx.blessingGrades}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** Which of the three places a champion can live are shown.
 *
 *  EMPTY MEANS ALL, the same convention every other
 *  dimension follows — so switching the last place off is legitimate and
 *  shows the whole roster rather than being refused. Place used to be the
 *  exception, forbidding it on the reasoning that empty would hide
 *  everything; reading empty as "no filter" removes both the special case and
 *  the dead end it created (nothing left to click back from).
 *
 *  A surface hands in the configured default via `defaults`. */
export const champLocations: FilterDim<ChampFilterRow, Set<ChampLocation>, ChampFilterCtx> = {
  id: "locations",
  section: "where",
  label: "filter.place",
  defaultValue: new Set(ALL_LOCATIONS),
  optionKey: (r) => champLocation(r.row),
  // Both ends are "everything": empty by the convention above, full because
  // naming every place narrows nothing.
  isActive: (v) => v.size > 0 && v.size < ALL_LOCATIONS.length,
  predicate: (v) =>
    v.size === 0 || v.size >= ALL_LOCATIONS.length ? null : (r) => v.has(champLocation(r.row)),
  // The chip names what IS shown, not what is hidden: with three places a
  // "no vault" phrasing stops being unambiguous.
  chip: (v, ctx) =>
    joinLabels(
      ALL_LOCATIONS.filter((l) => v.has(l)).map((l) => ctx.t(CHAMP_LOCATION_LABEL_MID[l])),
    ),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ALL_LOCATIONS.map((loc) => ({
        value: loc,
        label: ctx.t(CHAMP_LOCATION_LABEL[loc]),
        // ONE whole sentence per case, never a "Hide"/"Show" fragment spliced
        // onto the rest — a language may order the two differently.
        tip: value.has(loc)
          ? ctx.t("filter.champ.hidePlace", { place: ctx.t(CHAMP_LOCATION_LABEL_MID[loc]) })
          : ctx.t("filter.champ.showPlace", { place: ctx.t(CHAMP_LOCATION_LABEL_MID[loc]) }),
      }))}
      value={value}
      onChange={onChange}
      // `all` rather than `disabledLast`: selecting every place collapses to
      // "no filter" like anywhere else, and the last one may now be switched
      // off — which lands on the same state from the other side. Both routes
      // to "everything" are one click, so no separate All button is needed.
      all={ALL_LOCATIONS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const champEquip: FilterDim<ChampFilterRow, Set<EquipState>, ChampFilterCtx> = {
  id: "equip",
  section: "where",
  label: "filter.gearWorn",
  defaultValue: new Set(),
  optionKey: (r) => r.equip,
  predicate: (v) => (v.size === 0 ? null : (r) => r.equip != null && v.has(r.equip)),
  // A chip reads as a phrase ("fully equipped · no gear"), not as a row of
  // proper nouns.
  chip: (v, ctx) =>
    joinLabels(EQUIP_STATES.filter((e) => v.has(e)).map((e) => ctx.t(EQUIP_CHIP_KEYS[e]))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={equipOptions(ctx.t)}
      value={value}
      onChange={onChange}
      all={EQUIP_STATES}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** The completed set ids a row states; `[]` for none complete AND for a host
 *  that stated nothing — `ctx.setsWorn` tells the two apart for the whole
 *  collection, never a predicate for one row. */
const setIdsOf = (r: ChampFilterRow): number[] => (r.sets ?? []).map(([s]) => s);

/** Which COMPLETED sets she wears (0 = none complete) — set icons, the same
 *  tiles the gear filter offers, only the sets someone here completes. A
 *  champion in two sets answers to both, like a Lord answers to both her
 *  auras. */
export const champSets: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "sets",
  // Its own section, as in the gear filter: the heading says "Sets" and the
  // tiles say the rest, so the row carries no label of its own.
  section: "sets",
  defaultValue: new Set(),
  optionKey: (r) => {
    const ids = setIdsOf(r);
    return ids.length === 0 ? 0 : ids;
  },
  predicate: (v) =>
    v.size === 0
      ? null
      : (r) => {
          const ids = setIdsOf(r);
          return ids.length === 0 ? v.has(0) : ids.some((s) => v.has(s));
        },
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => a - b)
        .map((id) => (id === 0 ? ctx.t("filter.champ.noSetsChip") : setName(id, ctx.t))),
    ),
  hidden: (ctx) => ctx.setsWorn.size <= 1,
  // The gear filter's wall (`SET_WALL`), tile for tile in the same places,
  // and "no complete set" as a None group of its own above it — the way the
  // relic, blessing and mastery walls carry theirs.
  // Where that group stands, the plain tier wears its title too, so the two
  // rows never read as one wall with a stray label.
  Control: ({ value, onChange, ctx, counts }) => {
    const none = ctx.setsWorn.has(0);
    const groups: { title: string; options: Option<number>[] }[] = SET_WALL.map(
      ({ group, title, ids }) => ({
        title: group === "fixed" && !none ? "" : ctx.t(title),
        options: ids.map((id) => ({
          value: id,
          label: <SetIcon setKindId={id} />,
          tip: setName(id, ctx.t),
        })),
      }),
    );
    if (none) {
      groups.unshift({
        title: ctx.t("filter.champ.noneGroup"),
        options: [
          {
            value: 0,
            label: (
              <GameIcon kind="marker" id={0} size={CONTROLS.gearIcon.set} fallback={NO_VALUE} />
            ),
            tip: ctx.t("filter.champ.noSetsTip"),
          },
        ],
      });
    }
    const all = groups.flatMap((g) => g.options.map((o) => o.value));
    return (
      <TileGroups
        groups={groups}
        value={value}
        onChange={onChange}
        all={all}
        counts={counts}
        noun={NOUN}
      />
    );
  },
};

/** A filter that splits the rows into a few named states, any of them
 *  ticked — one spelling for the yes/no dims below. */
function stateDim<S extends string>(spec: {
  id: string;
  section: string;
  label: I18nKey;
  states: Record<S, I18nKey>;
  /** Null: the row is in none of the states (a champion with no copy has
   *  no copy count), and any narrowing drops it. */
  of: (r: ChampFilterRow) => S | null;
  hidden?: (ctx: ChampFilterCtx) => boolean;
}): FilterDim<ChampFilterRow, Set<S>, ChampFilterCtx> {
  const all = Object.keys(spec.states) as S[];
  return {
    id: spec.id,
    section: spec.section,
    label: spec.label,
    defaultValue: new Set(),
    hidden: spec.hidden,
    optionKey: spec.of,
    predicate: (v) =>
      v.size === 0
        ? null
        : (r) => {
            const s = spec.of(r);
            return s != null && v.has(s);
          },
    chip: (v, ctx) => joinLabels(all.filter((s) => v.has(s)).map((s) => ctx.t(spec.states[s]))),
    Control: ({ value, onChange, ctx, counts }) => (
      <SetToggles
        options={all.map((s) => ({ value: s, label: ctx.t(spec.states[s]) }))}
        value={value}
        onChange={onChange}
        all={all}
        counts={counts}
        noun={NOUN}
      />
    ),
  };
}

export const champLocked = stateDim({
  id: "locked",
  section: "tags",
  label: "filter.inGameLock",
  states: { locked: "filter.champ.locked", unlocked: "filter.champ.unlocked" },
  of: (r) => (r.row.locked ? "locked" : "unlocked"),
});

/** On the account or not — offered only where the rows are the game's
 *  champions (the Index page), so it can answer "what am I missing". */
export const champOwned = stateDim({
  id: "owned",
  section: "champion",
  label: "filter.roster",
  states: { owned: "filter.champ.owned", missing: "filter.champ.missing" },
  of: (r) => (r.owned ? "owned" : "missing"),
  hidden: (ctx) => !ctx.hasOwned,
});

/** One copy of her kind or more: which champions to
 *  feed, move between vaults or level, read off the list as it stands. */
export const champCopiesDim = stateDim({
  id: "copies",
  section: "champion",
  label: "filter.copies",
  states: { one: "filter.champ.oneCopy", many: "filter.champ.twoOrMore" },
  of: (r) => (r.copies == null || r.copies <= 0 ? null : r.copies === 1 ? "one" : "many"),
  hidden: (ctx) => !ctx.hasCopies,
});

/** Food by the Farm page's food settings or not:
 *  who a farm run may use up, read off the roster. */
export const champFood = stateDim({
  id: "food",
  section: "champion",
  label: "filter.food",
  states: { food: "filter.champ.food", notFood: "filter.champ.notFood" },
  of: (r) => (r.food == null ? null : r.food ? "food" : "notFood"),
  hidden: (ctx) => !ctx.hasFood,
});

/** In a faction guardian slot or not. */
export const champGuardian = stateDim({
  id: "guardian",
  section: "champion",
  label: "filter.guardian",
  states: { guardian: "filter.champ.guardian", notGuardian: "filter.champ.notGuardian" },
  of: (r) => (r.guardian == null ? null : r.guardian ? "guardian" : "notGuardian"),
  hidden: (ctx) => !ctx.hasGuardian,
});

/** The grades of the souls held for her (the Souls view): a line matches if
 *  she has a soul of any picked grade, as the game's Soul Collection
 *  filters. */
export const champSoulGrade: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "soulGrade",
  section: "souls",
  label: "filter.soulGrade",
  defaultValue: new Set(),
  hidden: (ctx) => !ctx.soulsOn,
  optionKey: (r) => (r.soul ? new Set(r.soul.grades) : null),
  predicate: (v) => (v.size === 0 ? null : (r) => r.soul?.grades.some((g) => v.has(g)) === true),
  chip: (v, ctx) =>
    joinLabels([...v].sort((a, b) => a - b).map((n) => ctx.t("filter.champ.stars", { n }))),
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={SOUL_GRADES.map((n) => ({ value: n, label: ctx.t("filter.champ.stars", { n }) }))}
      value={value}
      onChange={onChange}
      all={SOUL_GRADES}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** How many of her copies wear a soul already (the Souls view). A soul of a
 *  champion with no copy is in none of these: Roster's "Not on your roster"
 *  finds those. */
export const champSoulAwakened = stateDim({
  id: "soulAwakened",
  section: "souls",
  label: "filter.soulAwakened",
  states: {
    none: "filter.champ.noCopyAwakened",
    some: "filter.champ.someCopies",
    all: "filter.champ.everyCopy",
  },
  of: (r) => {
    const copies = r.soul?.copies;
    if (!copies || copies.length === 0) return null;
    const n = awakenedCount(copies);
    return n === 0 ? "none" : n === copies.length ? "all" : "some";
  },
  hidden: (ctx) => !ctx.soulsOn,
});

/** Souls probably not worth keeping (the Souls view; `spareSouls`): a line
 *  matches if one of her souls is. */
export const champSoulExtra = stateDim({
  id: "soulExtra",
  section: "souls",
  label: "filter.soulExtra",
  states: { extra: "filter.champ.hasExtraSoul", kept: "filter.champ.noExtraSoul" },
  of: (r) => (r.soulExtra == null ? null : r.soulExtra ? "extra" : "kept"),
  hidden: (ctx) => !ctx.soulsOn,
});

/** Faction, multi-select, grouped by the four lore alliances (SFC's faction
 *  menu); only factions present on the collection are offered, and a faction
 *  the SSOT does not place yet renders ungrouped rather than hidden. */
export const champFaction: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "faction",
  section: "faction",
  defaultValue: new Set(),
  optionKey: (r) => r.row.faction,
  predicate: (v) => (v.size === 0 ? null : (r) => r.row.faction !== null && v.has(r.row.faction)),
  chip: (v) => joinLabels([...v].map(factionLabel).sort((a, b) => a.localeCompare(b))),
  hidden: (ctx) => ctx.factions.length <= 1,
  Control: ({ value, onChange, ctx, counts }) => {
    const present = new Set(ctx.factions);
    const placed = new Set<string>();
    const groups = Object.entries(FACTION_ALLIANCES).map(([alliance, members]) => {
      const here = members.filter((f) => present.has(f));
      for (const f of here) placed.add(f);
      return { title: alliance, factions: here };
    });
    const rest = ctx.factions
      .filter((f) => !placed.has(f))
      .sort((a, b) => factionLabel(a).localeCompare(factionLabel(b)));
    if (rest.length > 0)
      groups.push({ title: ctx.t("filter.champ.otherFactions"), factions: rest });
    return (
      <Stack spacing={CONTROLS.gap.wrap}>
        {groups
          .filter((g) => g.factions.length > 0)
          .map((g) => (
            <FilterRow key={g.title} label={g.title}>
              <SetToggles
                options={g.factions.map((f) => ({ value: f, label: factionLabel(f) }))}
                value={value}
                onChange={onChange}
                all={ctx.factions}
                columns={FACTION_COLUMNS}
                counts={counts}
                noun={NOUN}
              />
            </FilterRow>
          ))}
      </Stack>
    );
  },
};

/** WHICH relic (0 = none) — icon tiles grouped the game's own way, only the
 *  relics someone on the collection wears. A relic is one pick per champion
 *  (the game's own limit), so a row answers to exactly one tile. */
export const champRelic: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "relic",
  section: "relic",
  defaultValue: new Set(),
  optionKey: (r) => r.champ?.relic?.typeId ?? 0,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.champ?.relic?.typeId ?? 0)),
  chip: (v, ctx) =>
    joinLabels(
      [...v].flatMap((id) =>
        id === 0 ? [ctx.t("filter.champ.noRelicChip")] : (relicInfo(id)?.name ?? []),
      ),
    ),
  hidden: (ctx) => ctx.relics.size <= 1,
  Control: ({ value, onChange, ctx, counts }) => {
    const all = [...ctx.relics.keys()];
    const groups: { title: string; options: Option<number>[] }[] = RELIC_SUBGROUP_TITLES.map(
      (group) => ({
        title: group,
        options: RELICS.filter((r) => r.group === group && ctx.relics.has(r.id)).map((r) => ({
          value: r.id,
          label: <RelicIcon relic={r} size={CONTROLS.gearIcon.set} />,
          tip: r.name,
          detail: relicIdentity(r, ctx.t),
        })),
      }),
    );
    if (ctx.relics.has(0)) {
      groups.unshift(noneGroup(ctx.t, "filter.champ.noRelicTip"));
    }
    return (
      <TileGroups
        groups={groups}
        value={value}
        onChange={onChange}
        all={all}
        counts={counts}
        noun={NOUN}
      />
    );
  },
};

/** WHICH blessing (0 = unblessed) — icon tiles grouped by divinity, only
 *  the blessings someone on the collection wears. */
export const champBlessing: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "blessing",
  section: "blessing",
  defaultValue: new Set(),
  optionKey: (r) => r.row.blessingId,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.row.blessingId)),
  chip: (v, ctx) =>
    joinLabels(
      [...v].map((id) =>
        id === 0
          ? ctx.t("filter.champ.noBlessingChip")
          : (blessingInfo(id)?.name ?? ctx.t("blessing.unnamed", { id })),
      ),
    ),
  hidden: (ctx) => ctx.blessings.size <= 1,
  Control: ({ value, onChange, ctx, counts }) => {
    const all = [...ctx.blessings.keys()];
    const groups: { title: string; options: Option<number>[] }[] = BLESSING_DIVINITIES.map(
      (div) => ({
        title: div,
        options: BLESSINGS.filter((b) => b.divinity === div && ctx.blessings.has(b.id)).map(
          (b) => ({
            value: b.id,
            label: <BlessingIcon blessing={b} size={CONTROLS.gearIcon.set} />,
            tip: b.name,
            detail: blessingDetail(b, 0, ctx.t),
          }),
        ),
      }),
    );
    if (ctx.blessings.has(0)) {
      groups.unshift(noneGroup(ctx.t, "filter.champ.noBlessingTip"));
    }
    return (
      <TileGroups
        groups={groups}
        value={value}
        onChange={onChange}
        all={all}
        counts={counts}
        noun={NOUN}
      />
    );
  },
};

/** How much of her tree is learned, in display order. */
const MASTERY_FILLS: readonly MasteryFill[] = ["full", "partial", "none"];
const MASTERY_FILL_KEYS = {
  full: {
    label: "filter.champ.fullMasteries",
    mid: "filter.champ.fullMasteriesMid",
    tip: "filter.champ.fullMasteriesTip",
  },
  partial: {
    label: "filter.champ.partialMasteries",
    mid: "filter.champ.partialMasteriesMid",
    tip: "filter.champ.partialMasteriesTip",
  },
  none: {
    label: "filter.champ.noMasteries",
    mid: "filter.champ.noMasteriesMid",
    tip: "filter.champ.noMasteriesTip",
  },
} as const;

/** None, some or all of her masteries — read only where the store champion
 *  is known; a row without one answers none of the three. */
export const champMasteryFill: FilterDim<ChampFilterRow, Set<MasteryFill>, ChampFilterCtx> = {
  id: "masteryFill",
  section: "masteries",
  label: "filter.champ.masteriesLearned",
  defaultValue: new Set(),
  optionKey: (r) => (r.champ ? masteryFillOf(r.champ.masteryIds) : null),
  predicate: (v) =>
    v.size === 0 ? null : (r) => r.champ != null && v.has(masteryFillOf(r.champ.masteryIds)),
  chip: (v, ctx) =>
    joinLabels(MASTERY_FILLS.filter((f) => v.has(f)).map((f) => ctx.t(MASTERY_FILL_KEYS[f].mid))),
  hidden: (ctx) => !ctx.hasMasteries,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={MASTERY_FILLS.map((f) => ({
        value: f,
        label: ctx.t(MASTERY_FILL_KEYS[f].label),
        tip: ctx.t(MASTERY_FILL_KEYS[f].tip),
      }))}
      value={value}
      onChange={onChange}
      all={MASTERY_FILLS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** The bottom-row mastery (0 = none) — icon tiles grouped by tree. */
export const champCapstone: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "capstone",
  section: "masteries",
  defaultValue: new Set(),
  optionKey: (r) => {
    const caps = capstoneMasteriesOf(r.champ?.masteryIds ?? []);
    return caps.length === 0 ? 0 : caps.map((m) => m.id);
  },
  predicate: (v) =>
    v.size === 0
      ? null
      : (r) => {
          const have = capstoneMasteriesOf(r.champ?.masteryIds ?? []);
          return have.length === 0 ? v.has(0) : have.some((m) => v.has(m.id));
        },
  chip: (v, ctx) =>
    joinLabels(
      [...v].map((id) => (id === 0 ? ctx.t("filter.champ.noCapstoneChip") : masteryName(id))),
    ),
  hidden: (ctx) => ctx.capstones.size <= 1,
  Control: ({ value, onChange, ctx, counts }) => {
    const all = [...ctx.capstones.keys()];
    const groups: { title: string; options: Option<number>[] }[] = MASTERY_TREES.map((tree) => ({
      title: tree,
      options: CAPSTONE_MASTERIES.filter((m) => m.tree === tree && ctx.capstones.has(m.id)).map(
        (m) => ({
          value: m.id,
          label: <MasteryIcon mastery={m} size={CONTROLS.gearIcon.set} />,
          tip: masteryName(m.id),
          detail: stripGameRichText(masteryText(m, ctx.t)),
        }),
      ),
    }));
    if (ctx.capstones.has(0)) {
      groups.unshift(noneGroup(ctx.t, "filter.champ.noCapstoneTip"));
    }
    return (
      <TileGroups
        groups={groups}
        value={value}
        onChange={onChange}
        all={all}
        counts={counts}
        noun={NOUN}
      />
    );
  },
};

// ---- leader aura -----------------------------------------------------------
// A champion's aura is a fact of her TYPE, and the corpus states it as a LIST
// of clauses, not one — the ~99 types the game gives two auras (a "lord" and
// the other double-aura champions) carry two independent stat/scope pairs.
// So every predicate here asks whether ANY clause matches, and every
// `optionKey` yields the whole SET a champion belongs to: a Lord with
// "+30% HP" and "+30% ATK in the Arena" answers to the HP filter, to the ATK
// filter, to "unconditional" and to "Arena" alike, and is counted once under
// each. A predicate over "her aura" (singular) would have found only the
// first clause and quietly hidden her from the other half of the searches.

/** The axis sentinel for "carries no aura at all" — about 46% of champion
 *  types, so it is a real thing to look for rather than an empty corner.
 *  Outside `0..STAT_COUNT`, so it can never collide with a stat axis. */
const NO_AURA = -1;
/** The area-scope sentinel for a clause that reaches everyone. Not a key the
 *  game could ever use (`AreaTypeId` names are words), so no collision. */
const UNSCOPED = "";
/** Both answers to the Unity question, as the toggle's own vocabulary. A
 *  finite one, so picking both collapses back to "no filter" like every other
 *  multi-select. Strings rather than booleans because that is what a toggle
 *  value is, and what a saved filter round-trips. */
type UnityState = "unity" | "plain";
const UNITY_STATES: readonly UnityState[] = ["unity", "plain"];

/** The clauses this row's champion gives, or `[]` — for a sheet that has not
 *  landed as much as for one the corpus has no aura for. The two are told
 *  apart by `ctx.aurasRead`, never here: a predicate is per-row and the
 *  question is about the whole collection. */
const clausesOf = (r: ChampFilterRow): AuraClause[] => auraClausesOf(r.aura);

/** WHICH stat an aura lifts — a Lord answers to each of her two. `NO_AURA`
 *  picks out the champions who lead with nothing. */
export const champAuraStat: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "auraStat",
  section: "aura",
  label: "filter.auraStat",
  defaultValue: new Set(),
  optionKey: (r) => {
    const cs = clausesOf(r);
    // The Set, not the raw list: a two-clause aura on ONE axis (the same stat
    // scoped two ways) must count its champion once, not twice.
    return cs.length === 0 ? NO_AURA : [...new Set(cs.map((c) => c.axis))];
  },
  predicate: (v) =>
    v.size === 0
      ? null
      : (r) => {
          const cs = clausesOf(r);
          return cs.length === 0 ? v.has(NO_AURA) : cs.some((c) => v.has(c.axis));
        },
  chip: (v, ctx) =>
    joinLabels(
      [...v]
        .sort((a, b) => a - b)
        .map((axis) =>
          axis === NO_AURA
            ? ctx.t("filter.champ.noAuraChip")
            : (STAT_LABELS[axis] ?? ctx.t("stat.unnamed", { id: axis })),
        ),
    ),
  hidden: (ctx) => !ctx.aurasRead || ctx.auraAxes.length <= 1,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ctx.auraAxes.map((axis) => ({
        value: axis,
        label:
          axis === NO_AURA
            ? ctx.t("filter.champ.noAura")
            : (STAT_LABELS[axis] ?? ctx.t("stat.unnamed", { id: axis })),
        tip:
          axis === NO_AURA
            ? ctx.t("filter.champ.noAuraTip")
            : tNodes(ctx.t, "filter.champ.auraStatTip", {}, { stat: <StatName axis={axis} /> }),
      }))}
      value={value}
      onChange={onChange}
      all={ctx.auraAxes}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** WHERE an aura counts — the scopes that narrow WHO receives it, in one
 *  vocabulary: an `AreaTypeId` (Dungeons, Arena, Faction Wars, Doom Tower,
 *  Campaign), an AFFINITY (Force, Magic, Void, Spirit — 122 types scope their
 *  aura that way), or `UNSCOPED` for the ones that reach every ally in every
 *  battle.
 *
 *  Areas and affinities share ONE row rather than getting two, because the
 *  question a reader is asking is the same either way — "will this aura
 *  actually reach my team here" — and a clause carries at most one of the
 *  two. They are told apart by their VALUE (an affinity is prefixed), so the
 *  row can offer both without either key space having to know about the
 *  other.
 *
 *  The FACTION scope is deliberately not here: it is always the champion's
 *  OWN faction (0 exceptions across the corpus), so it says nothing a reader
 *  cannot get from her faction column — what it really marks is a Unity Aura,
 *  which is its own toggle below. */
const AFFINITY_SCOPE = "affinity:";
/** An affinity scope as a filter value, kept apart from the area keys it
 *  shares a row with. */
const affinityScope = (affinity: string) => `${AFFINITY_SCOPE}${affinity}`;
/** The affinity an aura-scope value names, or null when it names an area. */
const scopeAffinity = (v: string) =>
  v.startsWith(AFFINITY_SCOPE) ? v.slice(AFFINITY_SCOPE.length) : null;

/** Every scope value a clause answers to. A clause scoped BOTH by area and by
 *  affinity (the corpus carries none today, but the shape allows it) answers
 *  to each, which is the same "any clause matches" rule the stat row uses. */
export function scopesOf(c: AuraClause): string[] {
  const out: string[] = [];
  if (c.area != null) out.push(c.area);
  if (c.element != null) out.push(affinityScope(c.element));
  return out.length === 0 ? [UNSCOPED] : out;
}

/** Where a scope value sorts: "anywhere" first, then the areas in the game's
 *  own order, then the affinities in the roster's. Two key spaces share this
 *  row, so neither may be sorted by the raw string — the offset keeps each
 *  block whole and ordered by its own vocabulary. */
export function scopeRank(v: string): number {
  if (v === UNSCOPED) return -1;
  const affinity = scopeAffinity(v);
  return affinity == null
    ? areaTypeOrder(v)
    : 1000 + Math.max(0, AFFINITY_ROSTER_ORDER.indexOf(affinity));
}

/** One scope value as words — the GAME's own names on both sides (an area's
 *  display name, an affinity's own); only "anywhere" is ours, and the resting
 *  CHIP wants it lower-cased like every other chip in this catalog. */
function scopeLabel(v: string, t: TranslateFn, chip = false): string {
  if (v === UNSCOPED)
    return t(chip ? "filter.champ.auraAnywhereChip" : "filter.champ.auraAnywhere");
  return scopeAffinity(v) ?? areaTypeLabel(v);
}

export const champAuraArea: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "auraArea",
  section: "aura",
  label: "filter.auraArea",
  defaultValue: new Set(),
  optionKey: (r) => [...new Set(clausesOf(r).flatMap(scopesOf))],
  predicate: (v) =>
    v.size === 0 ? null : (r) => clausesOf(r).some((c) => scopesOf(c).some((s) => v.has(s))),
  // Sorted by the row's OWN order, not by click order: the same selection
  // must read the same way however it was arrived at.
  chip: (v, ctx) =>
    joinLabels(
      [...v].sort((a, b) => scopeRank(a) - scopeRank(b)).map((a) => scopeLabel(a, ctx.t, true)),
    ),
  hidden: (ctx) => !ctx.aurasRead || ctx.auraAreas.length <= 1,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ctx.auraAreas.map((a) => {
        const affinity = scopeAffinity(a);
        return {
          value: a,
          // An affinity wears its own emblem, the way it does in the
          // champion's own affinity row — the same mark for the same word.
          label:
            affinity != null ? (
              <>
                <AffinityMark affinity={affinity} />
                {affinity}
              </>
            ) : (
              scopeLabel(a, ctx.t)
            ),
          tip:
            a === UNSCOPED
              ? ctx.t("filter.champ.auraAnywhereTip")
              : affinity != null
                ? ctx.t("filter.champ.auraAffinityTip", { affinity })
                : ctx.t("filter.champ.auraAreaTip", { area: areaTypeLabel(a) }),
        };
      })}
      value={value}
      onChange={onChange}
      all={ctx.auraAreas}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/**
 * A UNITY AURA — the game's own name for the shape where a champion gives one
 * aura to everybody and a SECOND, extra one to her own faction. Teox
 * (+30% ATK, and +40 ACC to Lizardmen) and Acelin (+25% DEF, +15% HP to
 * Banner Lords) are the pattern.
 *
 * BOTH halves are the test — two clauses, one of them faction-scoped — and
 * neither half alone will do. Measured across the whole corpus: 99 types (15
 * champions in their ascension variants) match, every one of them exactly
 * two clauses with exactly one faction scope, and no two-clause type anywhere
 * lacks that faction clause.
 *
 * The trap is the champion who carries ONE faction-scoped aura and nothing
 * else — Rhaia, +35% ATK to Sylvan Watchers. That is an ordinary aura that
 * happens to be narrow, NOT a second aura on top of a general one, and a
 * "has a faction clause" test calls her a Unity leader when the game does
 * not. Counting alone is just as wrong in the other direction, which is why
 * this asks for both.
 */
const unityStateOf = (r: ChampFilterRow): UnityState => {
  const cs = clausesOf(r);
  return cs.length > 1 && cs.some((c) => c.faction != null) ? "unity" : "plain";
};

export const champAuraUnity: FilterDim<ChampFilterRow, Set<UnityState>, ChampFilterCtx> = {
  id: "auraUnity",
  section: "aura",
  label: "filter.auraUnity",
  defaultValue: new Set(),
  // A champion with NO aura at all answers to neither: "not a Unity Aura" is
  // a statement about an aura she has, and the no-aura crowd already has its
  // own option on the stat row above.
  optionKey: (r) => (clausesOf(r).length === 0 ? null : unityStateOf(r)),
  predicate: (v) =>
    v.size === 0 ? null : (r) => clausesOf(r).length > 0 && v.has(unityStateOf(r)),
  chip: (v, ctx) =>
    joinLabels(
      [...v].map((st) =>
        st === "unity"
          ? ctx.t("filter.champ.auraUnityChip")
          : ctx.t("filter.champ.auraNoUnityChip"),
      ),
    ),
  hidden: (ctx) => !ctx.aurasRead || !ctx.auraUnity,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={[
        {
          value: "unity" as UnityState,
          label: ctx.t("filter.champ.auraUnity"),
          tip: ctx.t("filter.champ.auraUnityTip"),
        },
        {
          value: "plain" as UnityState,
          label: ctx.t("filter.champ.auraNoUnity"),
          tip: ctx.t("filter.champ.auraNoUnityTip"),
        },
      ]}
      value={value}
      onChange={onChange}
      all={UNITY_STATES}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** App-own tags carried (color dot + label per USED tag), plus "no
 *  tag" — the untagged are a real thing to look for. */
export const champTags: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: TAGS_DIM,
  section: "tags",
  label: "filter.tags",
  defaultValue: new Set(),
  optionKey: (r) => (r.tags.length > 0 ? r.tags.map((s) => s.id) : NO_TAG),
  predicate: (v) => (v.size === 0 ? null : (r) => tagsHit(r.tags, v)),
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

/** The pieces she wears, by id — the empty slots (0) left out. */
const wornPieces = (r: ChampFilterRow): number[] =>
  Object.values(r.champ?.equipped ?? {}).filter((id) => id > 0);

/** Every piece the Gear tags filter can read for her: worn or team-saved. */
const anyPieces = (r: ChampFilterRow): number[] => [
  ...new Set([...wornPieces(r), ...(r.savedGear ?? [])]),
];

/** Her pieces for the Gear tags filter: what she wears, or with `saved` her
 *  team's saved gear for her. */
const gearPieces = (r: ChampFilterRow, saved: boolean): readonly number[] =>
  saved ? (r.savedGear ?? []) : wornPieces(r);

/** Must / must-not GEAR tags, and whether a must-have holds on ANY piece she
 *  wears or on EVERY one (`all`) — "only Arena gear". `saved` reads her
 *  team's saved gear instead (only where rows carry it). */
export type GearTagDemand = StatDemand<number> & { saved: boolean };

/** Tags on the gear she WEARS — the piece side of
 *  `champTags`. Click a tag to require it, right-click to exclude it; with a
 *  tag required, "Any piece / Every piece" says how many of her pieces must
 *  carry one. "Every piece" needs at least one piece, or every bare champion
 *  would match; empty slots are the "Gear worn" filter's question. */
export const champGearTags: FilterDim<ChampFilterRow, GearTagDemand, ChampFilterCtx> = {
  id: "gearTags",
  section: "tags",
  label: "filter.gearTags",
  defaultValue: { must: new Set(), not: new Set(), all: false, saved: false },
  isActive: (v) => demandActive(v),
  // ponytail: counts cover worn AND saved pieces (optionKey cannot see the
  // value's side); split them if a count reads wrong in practice.
  optionKey: (r, ctx) => {
    const out = new Set<number>();
    for (const id of anyPieces(r)) {
      const carried = visibleTagsOf(ctx.tags, "gear", id);
      if (carried.length === 0) out.add(NO_TAG);
      for (const s of carried) out.add(s.id);
    }
    return out;
  },
  predicate: (v, ctx) => {
    if (!demandActive(v)) return null;
    const hits = (id: number, set: Set<number>) =>
      tagsHit(visibleTagsOf(ctx.tags, "gear", id), set);
    return (r) => {
      const worn = gearPieces(r, v.saved);
      if (v.not.size > 0 && worn.some((id) => hits(id, v.not))) return false;
      if (v.must.size === 0) return true;
      return v.all
        ? worn.length > 0 && worn.every((id) => hits(id, v.must))
        : worn.some((id) => hits(id, v.must));
    };
  },
  chip: (v, ctx) => {
    const tags = tagChip(v.must, ctx.tags, ctx.t);
    const must =
      v.must.size === 0
        ? null
        : ctx.t(v.all ? "filter.gearTags.everyChip" : "filter.gearTags.anyChip", { tags });
    const not =
      v.not.size > 0
        ? ctx.t("filter.gearTags.noneChip", { tags: tagChip(v.not, ctx.tags, ctx.t) })
        : null;
    const side = v.saved ? ctx.t("filter.teamGear.savedChip") : null;
    return [must, not, side].filter(Boolean).join(ctx.t("filterCtl.joinParts"));
  },
  hidden: (ctx) => ctx.usedGearTags.length === 0,
  Control: ({ value, onChange, ctx, counts }) => (
    <Stack spacing={CONTROLS.gap.wrap}>
      <StatDemandControl
        options={tagOptions(ctx.usedGearTags, ctx.t)}
        value={value}
        onChange={(d) => onChange({ ...value, ...d })}
        counts={counts}
        noun={NOUN}
        combine={false}
      />
      {value.must.size > 0 && (
        <ValueRow
          label={ctx.t("filter.gearTags.scope")}
          value={value.all ? "every" : "any"}
          onChange={(v) => onChange({ ...value, all: v === "every" })}
          options={[
            {
              value: "any",
              label: ctx.t("filter.gearTags.anyPiece"),
              hover: ctx.t("filter.gearTags.anyPieceTip"),
            },
            {
              value: "every",
              label: ctx.t("filter.gearTags.everyPiece"),
              hover: ctx.t("filter.gearTags.everyPieceTip"),
            },
          ]}
        />
      )}
      {ctx.hasSavedGear && demandActive(value) && (
        <TeamGearRow saved={value.saved} onChange={(saved) => onChange({ ...value, saved })} />
      )}
    </Stack>
  ),
};

/** The game's own champion tags (markers) — sprite-only chips;
 *  0 = "no tag" is a real option: it finds the unsorted. */
export const champMarkers: FilterDim<ChampFilterRow, Set<number>, ChampFilterCtx> = {
  id: "inGameTags",
  section: "tags",
  label: "filter.inGameTags",
  defaultValue: new Set(),
  optionKey: (r) => r.row.marker ?? 0,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.row.marker ?? 0)),
  chip: (v, ctx) => (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      {[...v]
        .sort((a, b) => a - b)
        .map((m) => (
          // id 0 is the game's own hollow star ("untagged"), real art like
          // every other tag — so no text special-case here.
          <IconLabel key={m} label={ctx.markerLabel(m)}>
            <GameIcon
              kind="marker"
              id={m}
              size={CONTROLS.masteryInline}
              fallback={
                m === 0 ? ctx.t("filter.champ.noInGameTag") : ctx.t("inGameTag.unnamed", { id: m })
              }
            />
          </IconLabel>
        ))}
    </Stack>
  ),
  hidden: (ctx) => ctx.markers.length <= 1,
  Control: ({ value, onChange, ctx, counts }) => (
    <SetToggles
      options={ctx.markers.map((m) => ({
        value: m,
        label: (
          <GameIcon
            kind="marker"
            id={m}
            size={CONTROLS.masteryInline}
            fallback={
              m === 0 ? ctx.t("filter.champ.noInGameTag") : ctx.t("inGameTag.unnamed", { id: m })
            }
          />
        ),
        tip: ctx.markerLabel(m),
      }))}
      value={value}
      onChange={onChange}
      all={ctx.markers}
      counts={counts}
      noun={NOUN}
    />
  ),
};

/** IN A GRIM FOREST DECK: the champions a
 *  difficulty's committed deck holds; any picked deck lets one through.
 *  Every deck picked is still a narrowing (deck champions only), so the
 *  toggles take no `all`. */
export const champForestDeck: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "forestDeck",
  section: "forest",
  label: "filter.champ.forestDeck",
  defaultValue: new Set(),
  predicate: (v, ctx) =>
    v.size === 0 ? null : (r) => [...v].some((d) => ctx.forest.decks[d]?.has(r.row.id) === true),
  chip: (v) => joinLabels([...v].map(difficultyLabel)),
  hidden: (ctx) => Object.keys(ctx.forest.decks).length === 0,
  Control: ({ value, onChange, ctx }) => {
    const decks = Object.keys(ctx.forest.decks);
    return (
      <SetToggles
        options={decks.map((d) => ({ value: d, label: difficultyLabel(d) }))}
        value={value}
        onChange={onChange}
      />
    );
  },
};

/** A GRIM FOREST ROLE: the champions given any of the
 *  picked roles, the account's own (`Teams.forest`). */
export const champForestRole: FilterDim<ChampFilterRow, Set<string>, ChampFilterCtx> = {
  id: "forestRole",
  section: "forest",
  label: "filter.champ.forestRole",
  defaultValue: new Set(),
  predicate: (v, ctx) =>
    v.size === 0
      ? null
      : (r) => ctx.forest.roles.roles.some((x) => v.has(x.id) && x.champs.includes(r.row.id)),
  chip: (v, ctx) =>
    joinLabels(
      ctx.forest.roles.roles.filter((x) => v.has(x.id)).map((x) => forestRoleName(ctx.t, x)),
    ),
  hidden: (ctx) => ctx.forest.roles.roles.every((x) => x.champs.length === 0),
  Control: ({ value, onChange, ctx }) => (
    <SetToggles
      options={ctx.forest.roles.roles.map((x) => ({
        value: x.id,
        label: forestRoleName(ctx.t, x),
      }))}
      value={value}
      onChange={onChange}
    />
  ),
};

/** What a SAVED filter written from these dimensions belongs to
 *  (`src/filters/presets.tsx`): every surface mounting this vocabulary offers
 *  the same saved list, and no surface mounting the other one does. */
export const CHAMP_CATALOG = "champions";

/** When she was last used in a recorded fight. */
export const champLastUsed = usageDim<ChampFilterRow, ChampFilterCtx>({
  section: "usage",
  noun: NOUN,
  of: (r) => r.lastUsed,
  known: (ctx) => ctx.hasUsage,
});

/** What her skills do: buffs and debuffs, then the other effects. */
export const champStatusEffects = champStatusEffectsDim<ChampFilterRow, ChampFilterCtx>(
  (r) => r.effects,
);
export const champOtherEffects = champOtherEffectsDim<ChampFilterRow, ChampFilterCtx>(
  (r) => r.effects,
  NOUN,
);

/** The catalog, in chip/panel order. */
export const CHAMP_DIMS = [
  champQuery,
  champOwned,
  champCopiesDim,
  champAffinity,
  champRole,
  champRarity,
  champStars,
  champLevel,
  champAscension,
  champEmpower,
  champAwakening,
  champLocations,
  champEquip,
  champSets,
  champFaction,
  champRelic,
  champBlessing,
  champMasteryFill,
  champCapstone,
  champStatusEffects,
  champOtherEffects,
  champAuraStat,
  champAuraArea,
  champAuraUnity,
  champTags,
  champGearTags,
  champMarkers,
  champLocked,
  champFood,
  champGuardian,
  champForestDeck,
  champForestRole,
  champLastUsed,
] as const;

/** The catalog for rows that are the game's champions, not copies (a
 *  catalogue): who she IS — name, kind, faction, what her skills do, her
 *  aura. What a copy has (place, gear, level, stars, tags, lock, relic,
 *  blessing, masteries, use) is the same for every row there, or none. */
export const CATALOGUE_DIMS = [
  champSoulGrade,
  champSoulAwakened,
  champSoulExtra,
  champQuery,
  champOwned,
  champCopiesDim,
  champAffinity,
  champRole,
  champRarity,
  champFaction,
  champStatusEffects,
  champOtherEffects,
  champAuraStat,
  champAuraArea,
  champAuraUnity,
] as const;

/** Builds the context every champ surface hands the catalog, from the rows
 *  it shows — one pass, so vocabularies always match what can be matched. */
export function champFilterCtx(
  rows: readonly ChampFilterRow[],
  tags: Tags,
  usedTags: Tag[],
  markerLabel: (m: number) => string,
  t: TranslateFn,
  fold: (text: string) => string,
  forest: ForestFilter = { decks: {}, roles: { roles: [] } },
): ChampFilterCtx {
  const auraAxes = new Set<number>();
  const auraAreas = new Set<string>();
  let auraUnity = false;
  // Every row's sheet, or none of the dimensions: an aura filter offered
  // mid-fetch would narrow by a vocabulary that is still growing, and the
  // count under each option would be a lie that settles a second later.
  let aurasRead = true;
  const markers = new Set<number>();
  const factions = new Set<string>();
  const empowers = new Set<number>();
  const blessingGrades = new Set<number>();
  const blessings = new Map<number, number>();
  const capstones = new Map<number, number>();
  const relics = new Map<number, number>();
  const setsWorn = new Map<number, number>();
  const count = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);
  let levelMax = 1;
  for (const r of rows) {
    count(relics, r.champ?.relic?.typeId ?? 0);
    // Only a row that STATES its sets votes — a host without gear knowledge
    // must not make every champion read as "no sets".
    if (r.sets) {
      if (r.sets.length === 0) count(setsWorn, 0);
      for (const [s] of r.sets) count(setsWorn, s);
    }
    markers.add(r.row.marker ?? 0);
    if (r.row.faction) factions.add(r.row.faction);
    empowers.add(r.row.empower);
    blessingGrades.add(r.row.blessingGrade);
    blessings.set(r.row.blessingId, (blessings.get(r.row.blessingId) ?? 0) + 1);
    const caps = capstoneMasteriesOf(r.champ?.masteryIds ?? []);
    if (caps.length === 0) capstones.set(0, (capstones.get(0) ?? 0) + 1);
    for (const m of caps) capstones.set(m.id, (capstones.get(m.id) ?? 0) + 1);
    if (r.row.level > levelMax) levelMax = r.row.level;
    if (r.aura === undefined) aurasRead = false;
    else {
      // A Lord's SECOND clause is as much hers as her first — every clause
      // widens the vocabulary, so both her axes and both her scopes are
      // offered, and she is reachable through either.
      const cs = auraClausesOf(r.aura);
      if (cs.length === 0) auraAxes.add(NO_AURA);
      // The same both-halves test the dimension itself uses — a lone
      // faction-scoped aura (Rhaia) must not make the toggle appear on a
      // collection that holds no actual Unity leader.
      if (cs.length > 1 && cs.some((c) => c.faction != null)) auraUnity = true;
      for (const c of cs) {
        auraAxes.add(c.axis);
        for (const scope of scopesOf(c)) auraAreas.add(scope);
      }
    }
  }
  return {
    forest,
    t,
    fold,
    tags,
    usedTags,
    usedGearTags: usedTagsOf(tags, "gear", rows.flatMap(anyPieces)),
    hasSavedGear: rows.some((r) => r.savedGear != null),
    hasUsage: rows.some((r) => r.lastUsed != null),
    effectsRead: rows.length > 0 && rows.every((r) => r.effects !== undefined),
    hasOwned: rows.some((r) => r.owned != null),
    hasCopies: rows.some((r) => r.copies != null),
    hasFood: rows.some((r) => r.food != null),
    hasGuardian: rows.some((r) => r.guardian != null),
    hasMasteries: rows.some((r) => r.champ != null),
    soulsOn: rows.some((r) => r.soul != null),
    markers: [...markers].sort((a, b) => a - b),
    markerLabel,
    factions: [...factions],
    levelMax,
    empowers: [...empowers].sort((a, b) => a - b),
    blessingGrades: [...blessingGrades].sort((a, b) => a - b),
    blessings,
    capstones,
    relics,
    setsWorn,
    // Stat order, so the toggles read HP · ATK · DEF · … like every other
    // stat row in the app; "no aura" leads, where the other dimensions put
    // their own "none".
    auraAxes: [...auraAxes].sort(byStatOrder),
    // The game's own area order (the stage corpus'), with "anywhere" first —
    // an unconditional aura is the common case and the one most searches
    // start from.
    // "Anywhere" first (the common case, and where most searches start),
    // then the areas in the GAME's own order, then the affinities in the
    // roster's own — each key space sorted by its own vocabulary rather than
    // by the string they happen to share a row as.
    auraAreas: [...auraAreas].sort((a, b) => scopeRank(a) - scopeRank(b)),
    auraUnity,
    aurasRead: aurasRead && rows.length > 0,
  };
}

// ---- what a multi-item cell LIGHTS ----------------------------------------
// Three columns draw several things in one cell — her completed sets, her
// aura's clauses, her tags — and three dimensions narrow by them with an ANY
// rule. Under such a filter a row is in because ONE of its items matched, so
// the cell says which: the items the filter asked for stay lit, the rest
// dim, and the column's sort reads the lit ones alone.
// A dimension that is not narrowing lights everything.

export type RowFocus = {
  sets: ReadonlySet<number> | null;
  tags: ReadonlySet<number> | null;
  auraStats: ReadonlySet<number> | null;
  auraAreas: ReadonlySet<string> | null;
};

/** Everything lit — a host with no filter, or none of the three active. */
export const NO_FOCUS: RowFocus = { sets: null, tags: null, auraStats: null, auraAreas: null };

/** The focus a filter set implies right now. Cheap; memoize it on the
 *  filter's `key` so a memoized row only re-renders when the filter moved. */
export function rowFocusOf<Row extends ChampFilterRow>(
  filter: FilterSet<Row, ChampFilterCtx>,
): RowFocus {
  const on = <V,>(dim: FilterDim<ChampFilterRow, V, ChampFilterCtx>): V | null =>
    filter.isActive(dim) ? filter.get(dim) : null;
  return {
    sets: on(champSets),
    tags: on(champTags),
    auraStats: on(champAuraStat),
    auraAreas: on(champAuraArea),
  };
}

export const focusHasSet = (f: RowFocus, setKindId: number): boolean =>
  f.sets == null || f.sets.has(setKindId);
export const focusHasTag = (f: RowFocus, tagId: number): boolean =>
  f.tags == null || f.tags.has(tagId);
/** Both aura rows must agree, since the row itself is in only when they do. */
export const focusHasClause = (f: RowFocus, c: AuraClause): boolean =>
  (f.auraStats == null || f.auraStats.has(c.axis)) &&
  (f.auraAreas == null || scopesOf(c).some((s) => f.auraAreas!.has(s)));
