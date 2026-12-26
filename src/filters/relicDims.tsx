// The relic and gemstone filter catalogs: what the
// Relics page's Filter bars narrow by, and — the same descriptors — what a
// relic or gemstone RULE's "of these" says. A rule stores the encoded value
// set a saved filter stores, so a saved filter can start one, and
// `matcherOf` turns either back into a row test.
import { RARITY_ORDER } from "../heroKind";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { RelicIcon } from "../champIdentity";
import { ColorDot, RarityName } from "../components";
import type { OwnedRelic, OwnedStone } from "../api";
import type { I18nKey, TranslateFn } from "../i18n";
import { relicInfo, RELIC_MAX_LEVEL, type ChampLocation } from "../optimizer/model";
import { ALL_LOCATIONS } from "../rosterPicker";
import type { GemVerdict, RuleVerdict, Verdict } from "../relicPlan";
import { holdsGemstones } from "../relicPlan";
import {
  byRelicGroup,
  listName,
  gameOrder,
  RELIC_GROUPS,
  RELIC_RARITIES,
  relicGroupOf,
  STONE_BY_ID,
  STONE_GROUPS,
  STONE_RARITIES,
  STONE_SHAPES,
  topLevel,
  RELIC_TOP_RANK,
  rarityName,
} from "../relics";
import { CONTROLS, RARITY_COLORS } from "../theme";
import { type AnyDim, decodeValue, type FilterDim, type FilterSection } from "./core";
import {
  inRange,
  joinLabels,
  type Option,
  type Range,
  RangeControl,
  rangeLabel,
  SetToggles,
  type CountNoun,
  YES_NO,
  type YesNo,
} from "./controls";

const yn = (b: boolean): YesNo => (b ? "yes" : "no");

/** Each place's word — the filter's and the wearer hover's. */
export const PLACE_KEYS = {
  collection: "filter.relic.collection",
  vault: "filter.relic.vault",
  reserve: "filter.relic.reserve",
} as const;

export type RelicFilterCtx = {
  t: TranslateFn;
  /** Relic id → where the champion wearing it stands. */
  wornIn: ReadonlyMap<number, ChampLocation>;
  /** The relic kinds the account holds, by name — the Relic dimension's
   *  vocabulary. */
  kinds: readonly { id: number; name: string }[];
  planned: ReadonlySet<number>;
  /** The relics marked by hand. */
  marked: ReadonlySet<number>;
  verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>;
  /** Editing a rule: the verdict dimension is not offered (a rule cannot
   *  depend on what the rules say). */
  forRule: boolean;
  /** Case-folds for the active language, as the name search needs. */
  fold: (text: string) => string;
};

export const RELIC_CATALOG = "relics";
const NOUN = "noun.relics";

export const RELIC_SECTIONS: FilterSection<RelicFilterCtx>[] = [
  { id: "relic", label: "filter.relic.relic" },
  { id: "where", label: "filter.relic.where" },
  { id: "rules", label: "filter.relic.rules" },
];

const rarityOf = (r: OwnedRelic) => relicInfo(r.typeId)?.rarity ?? "";
const groupOf = (r: OwnedRelic) => relicGroupOf(r.typeId);
const rarityOptions = (names: readonly string[]): Option<string>[] =>
  names.map((name) => ({
    value: name,
    label: (
      <>
        <ColorDot color={RARITY_COLORS[name]} />
        <RarityName rarity={name} />
      </>
    ),
  }));

/** The search field's text: relics whose name holds it. Not offered to a
 *  rule, which names kinds instead. */
export const relicQuery: FilterDim<OwnedRelic, string, RelicFilterCtx> = {
  id: "query",
  section: "relic",
  defaultValue: "",
  sticky: true,
  hidden: (ctx) => ctx.forRule,
  predicate: (q, { fold }) => {
    const needle = fold(q.trim());
    return needle === "" ? null : (r) => fold(relicInfo(r.typeId)?.name ?? "").includes(needle);
  },
};

/** The string-keyed "any of these" parts every set dimension shares: the key
 *  a row is counted and tested by. */
const keyedSet = <T,>(key: (row: T) => string) => ({
  defaultValue: new Set<string>(),
  optionKey: key,
  predicate: (v: Set<string>) => (v.size === 0 ? null : (row: T) => v.has(key(row))),
});

/** A rarity dimension: relics and gemstones differ only in the key, the
 *  rarities offered, the section and the noun. */
const rarityDim = <T, C extends { t: TranslateFn }>(
  section: string,
  key: (row: T) => string,
  names: readonly string[],
  noun: CountNoun,
): FilterDim<T, Set<string>, C> => ({
  id: "rarity",
  section,
  label: "filter.rarity",
  ...keyedSet(key),
  chip: (v, ctx) =>
    joinLabels(RARITY_ORDER.filter((n) => v.has(n)).map((n) => rarityName(ctx.t, n))),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={rarityOptions(names)}
      value={value}
      onChange={onChange}
      counts={counts}
      noun={noun}
    />
  ),
});

export const relicRarity = rarityDim<OwnedRelic, RelicFilterCtx>(
  "relic",
  rarityOf,
  RELIC_RARITIES,
  NOUN,
);

export const relicGroup: FilterDim<OwnedRelic, Set<string>, RelicFilterCtx> = {
  id: "group",
  section: "relic",
  label: "filter.relic.group",
  ...keyedSet(groupOf),
  chip: (v) => joinLabels([...v].map((g) => listName(RELIC_GROUPS, g))),
  Control: ({ value, onChange, counts, ctx }) => {
    // The game's groups, in the game's order.
    const groups = [...new Set(ctx.kinds.map((k) => relicGroupOf(k.id)))]
      .filter(Boolean)
      .sort(byRelicGroup);
    return (
      <SetToggles
        options={groups.map((g) => ({ value: g, label: listName(RELIC_GROUPS, g) }))}
        value={value}
        onChange={onChange}
        counts={counts}
        noun={NOUN}
      />
    );
  },
};

export const relicKind: FilterDim<OwnedRelic, Set<number>, RelicFilterCtx> = {
  id: "kind",
  section: "relic",
  label: "filter.relic.kind",
  defaultValue: new Set(),
  optionKey: (r) => r.typeId,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.typeId)),
  chip: (v, ctx) => joinLabels(ctx.kinds.filter((k) => v.has(k.id)).map((k) => k.name)),
  // The relics by the game's group, each with its art, the way the
  // Optimizer's relic picker lists them; one toggle row per group, so the
  // all-of-them gesture reaches that group's relics.
  Control: ({ value, onChange, counts, ctx }) => {
    const groups = [...new Set(ctx.kinds.map((k) => relicGroupOf(k.id)))].sort(byRelicGroup);
    return (
      <Stack spacing={CONTROLS.gap.wrap}>
        {groups.map((g) => (
          <Stack key={g} spacing={CONTROLS.gap.wrap}>
            {groups.length > 1 && (
              <Typography variant="caps">{g ? listName(RELIC_GROUPS, g) : ""}</Typography>
            )}
            <SetToggles
              options={ctx.kinds
                .filter((k) => relicGroupOf(k.id) === g)
                .map((k) => {
                  const info = relicInfo(k.id);
                  return {
                    value: k.id,
                    label: (
                      <>
                        {info && <RelicIcon relic={info} size={CONTROLS.gearIcon.set} />}
                        {k.name}
                      </>
                    ),
                  };
                })}
              value={value}
              onChange={onChange}
              counts={counts}
              noun={NOUN}
            />
          </Stack>
        ))}
      </Stack>
    );
  },
};

const RANKS = Array.from({ length: RELIC_TOP_RANK }, (_, i) => i + 1);
export const relicRank: FilterDim<OwnedRelic, Set<number>, RelicFilterCtx> = {
  id: "rank",
  section: "relic",
  label: "filter.rank",
  defaultValue: new Set(),
  optionKey: (r) => r.rank,
  predicate: (v) => (v.size === 0 ? null : (r) => v.has(r.rank)),
  chip: (v) => joinLabels([...v].sort((a, b) => b - a).map((r) => `${r}★`)),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={RANKS.map((r) => ({ value: r, label: `${r}★` }))}
      value={value}
      onChange={onChange}
      all={RANKS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const relicLevel: FilterDim<OwnedRelic, Range, RelicFilterCtx> = {
  id: "level",
  section: "relic",
  label: "filter.level",
  defaultValue: null,
  predicate: (v) => (v == null ? null : (r) => inRange(v, r.level)),
  chip: (v, ctx) =>
    v ? rangeLabel(ctx.t, "filter.gear.levelPrefix", v, 0, RELIC_MAX_LEVEL) : null,
  Control: ({ value, onChange }) => (
    <RangeControl
      value={value}
      onChange={onChange}
      min={0}
      max={RELIC_MAX_LEVEL}
      marks={RANKS.map((r) => topLevel(r))}
      labelKey="filter.gear.levelPrefix"
    />
  ),
};

/** A yes/no dimension: one test, the row's label and the two options'
 *  words. Relics by default; the gem tab passes its own row and noun. */
const yesNoDim = <Row = OwnedRelic, Ctx extends { t: TranslateFn } = RelicFilterCtx>(
  id: string,
  section: string,
  label: I18nKey,
  yes: I18nKey,
  no: I18nKey,
  test: (r: Row, ctx: Ctx) => boolean,
  noun: CountNoun = NOUN,
): FilterDim<Row, Set<YesNo>, Ctx> => ({
  id,
  section,
  label,
  defaultValue: new Set(),
  optionKey: (r, ctx) => yn(test(r, ctx)),
  predicate: (v, ctx) => (v.size === 0 ? null : (r) => v.has(yn(test(r, ctx)))),
  chip: (v, ctx) =>
    joinLabels(YES_NO.filter((y) => v.has(y)).map((y) => ctx.t(y === "yes" ? yes : no))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={[
        { value: "yes", label: ctx.t(yes) },
        { value: "no", label: ctx.t(no) },
      ]}
      value={value}
      onChange={onChange}
      all={YES_NO}
      counts={counts}
      noun={noun}
    />
  ),
});

export const relicEquipped = yesNoDim(
  "equipped",
  "where",
  "filter.relic.equipped",
  "filter.relic.equippedYes",
  "filter.relic.equippedNo",
  (r) => r.equipped,
);

export const relicWornIn: FilterDim<OwnedRelic, Set<ChampLocation>, RelicFilterCtx> = {
  id: "wornIn",
  section: "where",
  label: "filter.relic.wornIn",
  defaultValue: new Set(),
  optionKey: (r, ctx) => ctx.wornIn.get(r.id) ?? null,
  predicate: (v, ctx) => {
    if (v.size === 0) return null;
    return (r) => {
      const at = ctx.wornIn.get(r.id);
      return at != null && v.has(at);
    };
  },
  chip: (v, ctx) =>
    joinLabels(ALL_LOCATIONS.filter((p) => v.has(p)).map((p) => ctx.t(PLACE_KEYS[p]))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={ALL_LOCATIONS.map((p) => ({ value: p, label: ctx.t(PLACE_KEYS[p]) }))}
      value={value}
      onChange={onChange}
      all={ALL_LOCATIONS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const relicGemstones = yesNoDim(
  "gemstones",
  "where",
  "filter.relic.gemstones",
  "filter.relic.gemstonesYes",
  "filter.relic.gemstonesNo",
  (r) => holdsGemstones(r),
);

export const relicReady = yesNoDim(
  "ready",
  "relic",
  "filter.relic.ready",
  "filter.relic.readyYes",
  "filter.relic.readyNo",
  (r) => r.rank < RELIC_TOP_RANK && r.level >= topLevel(r.rank),
);

export const relicPlanned = yesNoDim(
  "planned",
  "rules",
  "filter.relic.planned",
  "filter.relic.plannedYes",
  "filter.relic.plannedNo",
  (r, ctx) => ctx.planned.has(r.id),
);

export const relicMarked = {
  ...yesNoDim(
    "marked",
    "rules",
    "filter.relic.marked",
    "filter.relic.markedYes",
    "filter.relic.markedNo",
    (r, ctx) => ctx.marked.has(r.id),
  ),
  // A rule cannot depend on the marks: the hand rule is what reads them.
  hidden: (ctx: RelicFilterCtx) => ctx.forRule,
};

type VerdictOrNone = Verdict | "none";
const VERDICTS: readonly VerdictOrNone[] = ["keep", "food", "sell", "none"];
/** Each verdict's word — the filter's, the rules' and every verdict badge's. */
export const VERDICT_KEYS = {
  keep: "relics.verdictKeep",
  food: "relics.verdictFood",
  sell: "relics.verdictSell",
  none: "relics.verdictNone",
} as const;

export const relicVerdict: FilterDim<OwnedRelic, Set<VerdictOrNone>, RelicFilterCtx> = {
  id: "verdict",
  section: "rules",
  label: "filter.relic.verdict",
  defaultValue: new Set(),
  hidden: (ctx) => ctx.forRule,
  optionKey: (r, ctx) => ctx.verdicts.get(r.id)?.verdict ?? "none",
  predicate: (v, ctx) =>
    v.size === 0 ? null : (r) => v.has(ctx.verdicts.get(r.id)?.verdict ?? "none"),
  chip: (v, ctx) => joinLabels(VERDICTS.filter((x) => v.has(x)).map((x) => ctx.t(VERDICT_KEYS[x]))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={VERDICTS.map((x) => ({ value: x, label: ctx.t(VERDICT_KEYS[x]) }))}
      value={value}
      onChange={onChange}
      all={VERDICTS}
      counts={counts}
      noun={NOUN}
    />
  ),
};

export const RELIC_DIMS = [
  relicQuery,
  relicRarity,
  relicGroup,
  relicKind,
  relicRank,
  relicLevel,
  relicReady,
  relicEquipped,
  relicWornIn,
  relicGemstones,
  relicPlanned,
  relicVerdict,
  relicMarked,
] as const;

// ---- gemstones -----------------------------------------------------------

export type GemFilterCtx = {
  t: TranslateFn;
  verdicts: ReadonlyMap<number, RuleVerdict<GemVerdict>>;
  /** Gemstone ids whose relic a champion wears. */
  worn: ReadonlySet<number>;
  forRule: boolean;
};

export const GEM_CATALOG = "gemstones";
const GEM_NOUN = "noun.gemstones";

export const GEM_SECTIONS: FilterSection<GemFilterCtx>[] = [
  { id: "gem", label: "filter.relic.gem" },
  { id: "rules", label: "filter.relic.rules" },
];

const kindOf = (s: OwnedStone) => STONE_BY_ID.get(s.typeId);
/** Shapes and groups the corpus holds, in the game's order. */
const inGameOrder = (keys: (string | null)[], list: typeof STONE_GROUPS) =>
  [...new Set(keys)]
    .filter((k): k is string => !!k)
    .sort((a, b) => gameOrder(list, a) - gameOrder(list, b));
const SHAPES = inGameOrder(
  [...STONE_BY_ID.values()].map((s) => s.shape),
  STONE_SHAPES,
);
const GEM_GROUPS = inGameOrder(
  [...STONE_BY_ID.values()].map((s) => s.superGroup),
  STONE_GROUPS,
);

export const gemRarity = rarityDim<OwnedStone, GemFilterCtx>(
  "gem",
  (s) => kindOf(s)?.rarity ?? "",
  STONE_RARITIES,
  GEM_NOUN,
);

export const gemShape: FilterDim<OwnedStone, Set<string>, GemFilterCtx> = {
  id: "shape",
  section: "gem",
  label: "filter.relic.shape",
  ...keyedSet((s: OwnedStone) => kindOf(s)?.shape ?? ""),
  chip: (v) => joinLabels([...v].map((s) => listName(STONE_SHAPES, s))),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={SHAPES.map((s) => ({ value: s, label: listName(STONE_SHAPES, s) }))}
      value={value}
      onChange={onChange}
      all={SHAPES}
      counts={counts}
      noun={GEM_NOUN}
    />
  ),
};

export const gemGroup: FilterDim<OwnedStone, Set<string>, GemFilterCtx> = {
  id: "group",
  section: "gem",
  label: "filter.relic.group",
  ...keyedSet((s: OwnedStone) => kindOf(s)?.superGroup ?? ""),
  chip: (v) => joinLabels([...v].map((g) => listName(STONE_GROUPS, g))),
  Control: ({ value, onChange, counts }) => (
    <SetToggles
      options={GEM_GROUPS.map((g) => ({ value: g, label: listName(STONE_GROUPS, g) }))}
      value={value}
      onChange={onChange}
      all={GEM_GROUPS}
      counts={counts}
      noun={GEM_NOUN}
    />
  ),
};

export const gemInRelic = yesNoDim<OwnedStone, GemFilterCtx>(
  "inRelic",
  "gem",
  "filter.relic.inRelic",
  "filter.relic.inRelicYes",
  "filter.relic.inRelicNo",
  (s) => s.equipped,
  GEM_NOUN,
);

export const gemWorn = yesNoDim<OwnedStone, GemFilterCtx>(
  "worn",
  "gem",
  "filter.relic.gemWorn",
  "filter.relic.gemWornYes",
  "filter.relic.gemWornNo",
  (s, ctx) => ctx.worn.has(s.id),
  GEM_NOUN,
);

type GemVerdictOrNone = GemVerdict | "none";
const GEM_VERDICTS: readonly GemVerdictOrNone[] = ["keep", "sell", "none"];

export const gemVerdict: FilterDim<OwnedStone, Set<GemVerdictOrNone>, GemFilterCtx> = {
  id: "verdict",
  section: "rules",
  label: "filter.relic.verdict",
  defaultValue: new Set(),
  hidden: (ctx) => ctx.forRule,
  optionKey: (s, ctx) => ctx.verdicts.get(s.id)?.verdict ?? "none",
  predicate: (v, ctx) =>
    v.size === 0 ? null : (s) => v.has(ctx.verdicts.get(s.id)?.verdict ?? "none"),
  chip: (v, ctx) =>
    joinLabels(GEM_VERDICTS.filter((x) => v.has(x)).map((x) => ctx.t(VERDICT_KEYS[x]))),
  Control: ({ value, onChange, counts, ctx }) => (
    <SetToggles
      options={GEM_VERDICTS.map((x) => ({ value: x, label: ctx.t(VERDICT_KEYS[x]) }))}
      value={value}
      onChange={onChange}
      all={GEM_VERDICTS}
      counts={counts}
      noun={GEM_NOUN}
    />
  ),
};

export const GEM_DIMS = [gemRarity, gemShape, gemGroup, gemInRelic, gemWorn, gemVerdict] as const;

/** A stored value set (a rule's "of these", a saved filter's state) as a row
 *  test over a catalog: the AND of every dimension it names. A dimension it
 *  does not name narrows nothing. */
export function matcherOf<Row, Ctx>(
  dims: readonly AnyDim<Row, Ctx>[],
  values: Record<string, unknown>,
  ctx: Ctx,
): (row: Row) => boolean {
  const tests = dims.flatMap((dim) => {
    if (!(dim.id in values)) return [];
    const test = dim.predicate(decodeValue(values[dim.id]), ctx);
    return test ? [test] : [];
  });
  return (row) => tests.every((test) => test(row));
}
