// A champion's IDENTITY CLUSTER — the things that make this copy of a champion
// hers beyond name and stars: her blessing (which one, not just its rank), her
// bottom-row mastery (Helmsmasher, Eagle-Eye, …) and, once the account sync
// carries it, her relic. Two renderings, one rule:
//   · ICON ONLY wherever the surface itself can be hovered — the champ table
//     rows, the portrait grid, the gear cards' wearer line — the name sits on
//     the `IconLabel` plate;
//   · ICON + TEXT inside a hover panel (`ChampSummary`) or anything else that
//     cannot be hovered again.
// One component per rendering, so no surface spells the cluster itself.

import {
  Fragment,
  useEffect,
  useReducer,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import AutoAwesomeRounded from "@mui/icons-material/AutoAwesomeRounded";
import AutoFixHighRounded from "@mui/icons-material/AutoFixHighRounded";
import FavoriteRounded from "@mui/icons-material/FavoriteRounded";
import LocalFireDepartmentRounded from "@mui/icons-material/LocalFireDepartmentRounded";
import ShieldRounded from "@mui/icons-material/ShieldRounded";
import type { SvgIconComponent } from "@mui/icons-material";
import { type HeroEffects, api, type HeroBaseStats, type SummonedUnit } from "./api";
import gameSurface from "./gameSurface";
import {
  ColorDot,
  formatGameRichText,
  ItemDetail,
  LevelTable,
  PlateColumns,
  IconLabel,
  IconPlaceholder,
  useInPlate,
  WRAP_TO_HOST,
  MeasuredHover,
} from "./components";
import { GameIcon } from "./icons";
import { effectBlessingByName, effectFamilyByName, effectIconId } from "./plans";
import { listName, rankNumber, RELIC_SUBGROUPS, type StoneInfo } from "./relics";
import { shippedArt, shippedArtById } from "./shippedArt";
import { useWornStones } from "./wornStones";
import {
  ATK_AXIS,
  type AuraClause,
  auraClausesOf,
  areaTypeLabel,
  type BlessingInfo,
  DEF_AXIS,
  HP_AXIS,
  blessingInfo,
  capstoneMasteriesOf,
  fmtShare,
  masteryName,
  RELIC_LEVEL_BANDS,
  type MasteryInfo,
  masteryBonusLabel,
  awakeningLines,
  PERCENT_AXES,
  type RelicInfo,
  relicInfo,
  type RelicStatLine,
  relicSkillLevel,
  relicStatLines,
  STAT_AXES,
  STAT_LABELS,
  type WornRelic,
} from "./optimizer/model";
import {
  AFFINITY_COLORS,
  CONTROLS,
  rarityInk,
  STAT_COLORS,
  SUPPORT_ROLE_COLOR,
  TABULAR,
} from "./theme";
import { useT, type I18nKey, type TranslateFn } from "./i18n";

// ---- session maps ----------------------------------------------------------
// A corpus join the backend serves once per session: fetched at most once,
// cached at module level, and every mounted reader re-renders when it lands.
// The blessing and relic maps below are the same store with a different noun,
// so they are one factory rather than two hand-copied triples. (`useHeroAuras`
// and `useMarkerNames` look similar but are NOT this: one batches by id, the
// other retries on a backoff.)

function sessionMap<T extends object>(
  fetch: () => Promise<T>,
): {
  load: () => Promise<void>;
  use: () => T;
} {
  let value: T | null = null;
  let inflight: Promise<void> | null = null;
  const subs = new Set<() => void>();

  const load = (): Promise<void> => {
    if (value) return Promise.resolve();
    if (!inflight) {
      inflight = fetch()
        .then((map) => {
          value = map;
        })
        .catch(() => {
          /* offline corpus miss — icons keep their initials */
        })
        .finally(() => {
          inflight = null;
          for (const fn of subs) fn();
        });
    }
    return inflight;
  };

  const subscribe = (fn: () => void): (() => void) => {
    subs.add(fn);
    void load();
    return () => {
      subs.delete(fn);
    };
  };

  const EMPTY = {} as T;
  return {
    load,
    use: () => useSyncExternalStore(subscribe, () => value ?? EMPTY),
  };
}

// ---- blessing art ----------------------------------------------------------
// A blessing's sprite is id-named by its 600xxx GRANT SKILL, not by the
// blessing id (asset-icons.md) — the map between the two is a corpus join the
// backend serves once per session (`blessing_skills`); until it lands (or
// when a blessing is unmapped) the icon shows its initials.

const blessingMap = sessionMap<Record<string, number>>(() => api.blessingSkills());

/** Fetches the blessing → skill map once — the app bootstrap calls this
 *  beside `loadFactionLabels`; mounted icons also re-read it when it lands. */
export const loadBlessingSkills = blessingMap.load;
const useBlessingSkills = blessingMap.use;

// ---- per-type maps ---------------------------------------------------------
// A fact of a champion's TYPE (her base sheet, what she summons) is fetched
// per type id and kept for the session: the hover plates that show an aura
// are mounted and thrown away constantly, and a fetch per hover is exactly
// what this cache exists to prevent. Keyed by id rather than whole-corpus:
// the backend answers by id, and a screen only ever needs the ids it shows.
//
// PER ID, never per screen. The stage picker used to key one fetch on "the
// ids on this stage", which reads as no answer the moment the set moves — so
// every step of the stage slider blanked every card's sheet and dropped the
// summoned adds until the refetch landed, and a champion standing on both
// stages flickered with the rest. Here an id once
// answered stays answered; only ids nobody asked for yet cost a call.

function typeMap<T>(fetch: (typeIds: number[]) => Promise<Record<string, T>>): {
  load: (typeIds: number[]) => Promise<void>;
  get: (typeId: number) => T | null | undefined;
  use: (typeIds: number[]) => Map<number, T | null>;
} {
  const byType = new Map<number, T | null>();
  let inflight: Promise<void> | null = null;
  let wanted = new Set<number>();
  const subs = new Set<() => void>();

  /** Queues the named types and resolves once they have landed. Ids already
   *  known are dropped, so a re-render costs nothing. */
  const load = (typeIds: number[]): Promise<void> => {
    for (const id of typeIds) if (!byType.has(id)) wanted.add(id);
    if (wanted.size === 0) return inflight ?? Promise.resolve();
    // One flight at a time: a second caller's ids join the NEXT batch rather
    // than racing this one, which keeps the backend to one call per burst of
    // hovers instead of one per hover. The caller still waits for ITS ids —
    // re-entering after this flight lands finds them cached or starts the
    // batch that carries them — so an `await` here never wakes early.
    if (inflight) return inflight.then(() => load(typeIds));
    const batch = [...wanted];
    wanted = new Set();
    inflight = fetch(batch)
      .then((got) => {
        // A type the corpus has no row for is cached as null, not left
        // absent — otherwise every render asks for it again forever.
        for (const id of batch) byType.set(id, got[String(id)] ?? null);
      })
      .catch(() => {
        // The corpus is embedded, so a miss is not transient: the batch is
        // cached as the empty answer it is, and a gate waiting on these ids
        // (the stage picker's Apply) opens instead of staying shut for good.
        for (const id of batch) byType.set(id, null);
      })
      .finally(() => {
        inflight = null;
        for (const fn of subs) fn();
        // Ids that arrived mid-flight are a batch of their own.
        if (wanted.size > 0) void load([]);
      });
    return inflight;
  };

  /** The values for these types, fetching what is missing. Absent for a
   *  type still in flight; null for one the corpus does not answer for. */
  const useTypes = (typeIds: number[]): Map<number, T | null> => {
    // A hook made inside a factory reads the factory's own map: compiled,
    // that closure is lost ("byType is not defined").
    "use no memo";
    const [, bump] = useReducer((n: number) => n + 1, 0);
    // The ids as a stable string, so an effect keyed on it does not re-run
    // for a freshly built array of the same numbers (the hover plates
    // rebuild theirs on every render).
    const key = [...new Set(typeIds)].sort((a, b) => a - b).join(",");
    useEffect(() => {
      const ids = key === "" ? [] : key.split(",").map(Number);
      if (ids.every((id) => byType.has(id))) return;
      const rerender = () => bump();
      subs.add(rerender);
      void load(ids);
      return () => {
        subs.delete(rerender);
      };
    }, [key]);
    const out = new Map<number, T | null>();
    for (const id of typeIds) if (byType.has(id)) out.set(id, byType.get(id) ?? null);
    return out;
  };

  return { load, get: (typeId) => byType.get(typeId), use: useTypes };
}

// ---- leader aura -----------------------------------------------------------
// A champion's aura rides her base sheet, a fact of her TYPE and not of your
// copy of her.

const auras = typeMap<HeroBaseStats>((ids) => api.heroStats(ids));
export const loadHeroAuras = auras.load;
/** One already-cached sheet, without a hook — for a one-shot read after
 *  `loadHeroAuras` has resolved (the leader fill). Undefined = never read. */
export const heroAura = auras.get;
/** The base sheets for these types, fetching what is missing. */
export const useHeroAuras = auras.use;

// ---- what her skills do ----------------------------------------------------
// The statuses her skills place and their other effects — a fact of her TYPE,
// read for the whole roster by the Champions screen's effect filter.
const effects = typeMap<HeroEffects>((ids) => api.heroEffects(ids));
export const useHeroEffects = effects.use;

/** The roster last handed to `preloadTypeSheets`, as a string. */
let preloadedRoster = "";
/**
 * Reads the aura sheets and the effects of a whole roster ONCE per roster
 * change, once the first screen is up (idle time, never in the way of the
 * start), through the same one-flight batches a table's first row would ask
 * with — so the Champions and Index tables open with their aura and effect
 * columns already filled instead of laying out and then re-laying.
 */
export function preloadTypeSheets(typeIds: number[]): void {
  const ids = [...new Set(typeIds)].sort((a, b) => a - b);
  const roster = ids.join(",");
  if (roster === preloadedRoster) return;
  preloadedRoster = roster;
  const run = () => void auras.load(ids).then(() => effects.load(ids));
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

// ---- summons ---------------------------------------------------------------
// What a champion type SPAWNS mid-fight, from the corpus (`hero_summons`):
// the stage picker seeds a boss's adds from it and the battle board lets a
// dead add leave by it.

const summons = typeMap<SummonedUnit[]>((ids) => api.heroSummons(ids));
/** The summoned units per type, for the types that have answered. */
export const useHeroSummons = summons.use;

/** One aura clause as words: "+33% ATK" / "+250 SPD", then its scope. The
 *  strength and the scope are separate strings because they are separately
 *  useful — the table column shows both, the badge only the first. */
export function auraStrength(clause: AuraClause): string {
  const stat = STAT_LABELS[clause.axis] ?? "";
  // A percent amount is a FRACTION in the corpus; an absolute one is already
  // the number the game shows — the same two shapes every stat line has.
  const amount = fmtShare(!clause.absolute || PERCENT_AXES.has(clause.axis), clause.amount);
  return `+${amount} ${stat}`;
}

/** The clause's scope in the reader's language, or null when it applies to
 *  everyone. Affinity and faction are the GAME's own names (SSOT #3 does not
 *  translate those); only the joining words are ours. */
export function auraScope(
  clause: AuraClause,
  t: TranslateFn,
  factionName: (key: string) => string,
): string | null {
  const parts: string[] = [];
  if (clause.area != null) parts.push(areaTypeLabel(clause.area));
  if (clause.element != null) parts.push(clause.element);
  if (clause.faction != null) parts.push(factionName(clause.faction));
  return parts.length === 0 ? null : t("aura.scope", { scope: parts.join(" · ") });
}

/**
 * One aura clause as text: the strength in the stat's colour, then the scope
 * where there is one. The ONE spelling of a clause — the card, the hover
 * plate and the roster's Aura column each wrap it in their own text role, so
 * a leader is picked off the same words her card shows.
 */
export function AuraClauseText({
  clause,
  factionName,
}: {
  clause: AuraClause;
  factionName: (key: string) => string;
}) {
  const t = useT();
  const scope = auraScope(clause, t, factionName);
  return (
    <>
      <AuraStrengthText clause={clause} />
      {scope ? ` ${scope}` : ""}
    </>
  );
}

/** A clause's strength alone, in the stat's colour — where the scope is said
 *  elsewhere (the Live Arena leader order, under a face). */
export function AuraStrengthText({ clause }: { clause: AuraClause }) {
  return (
    <Box component="span" sx={{ color: STAT_COLORS[clause.axis] }}>
      {auraStrength(clause)}
    </Box>
  );
}

/** The mark of an aura. No game sprite: an aura is a property of the leader
 *  skill, and the game tags no icon on it that we can address by id. An MUI
 *  glyph keeps the row aligned with its icon+text siblings. */
export function AuraGlyph({ size }: { size: number }) {
  return <AutoAwesomeRounded sx={{ fontSize: size, color: "text.secondary" }} />;
}

/**
 * A champion's OWN leader aura, spelled out — what she gives the team she
 * leads, not what she receives (that is the battle board's stat sources).
 *
 * Renders nothing at all for the ~46% of champions who carry no aura and for
 * one whose sheet has not landed yet: a "no aura" line would be noise on half
 * the roster, and a spinner on a hover plate reads as breakage.
 */
export function ChampAura({
  base,
  factionName,
}: {
  base: HeroBaseStats | null | undefined;
  /** `factionLabel`, PASSED IN — this module is imported BY `rosterPicker`,
   *  where that namer lives, so importing it back would close a cycle. */
  factionName: (key: string) => string;
}) {
  const clauses = auraClausesOf(base);
  if (clauses.length === 0) return null;
  // The glyph alone says "aura" — no heading word, on the card or the
  // hover plate; the clauses are the whole text.
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
        <AuraGlyph size={CONTROLS.masteryInline} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        {clauses.map((c, i) => (
          <Typography key={i} variant="tint" component="div">
            <AuraClauseText clause={c} factionName={factionName} />
          </Typography>
        ))}
      </Box>
    </Stack>
  );
}

// ---- relic art -------------------------------------------------------------
// Same shape as the blessing map above, one difference: a relic states its
// grant skills outright (`RelicType.SkillIds`), so this map is exact rather
// than a name join — and a relic may carry several, hence the list.

const relicMap = sessionMap<Record<string, number[]>>(() => api.relicSkills());

/** Fetches the relic → skills map once, beside `loadBlessingSkills`. */
export const loadRelicSkills = relicMap.load;
const useRelicSkills = relicMap.use;

// ---- bundled grant art -----------------------------------------------------
// Relic and blessing sprites come out of the local pack (`shippedArt`) — the
// same answer gear-set and champion art already use, and for the same
// reason: both arts live in bundles the client loads LAZILY, so the runtime
// `/icon` route serves nothing until the game has drawn that screen. A file
// here renders instantly on every machine; without one the icon falls back to
// the live lookup, then to initials.
//
// The art is the game's OWN resolution, stored as WebP (scripts/webp.mjs) —
// which is smaller than the 64px PNG downscale it replaced, so nothing was
// traded for it. No shipped art is PNG any more.
// The blessing's PORTRAIT BADGE — a different art from the one above, not a
// smaller copy of it: the game frames the badge for a champion portrait and
// leaves the emblem bare for the blessing screen. Shrinking the emblem with
// CSS is what made our badges read as the wrong icon.
const smallBlessingIconById = shippedArtById("blessings-small");
// Mastery sprites are id-named like the relics (MasteryIcons/500112) and their
// bundle loads with the champion screen, so they ship for the same reason.
const masteryIconById = shippedArtById("masteries");
const relicIconById = shippedArtById("relics");
const gemstoneIconById = shippedArtById("gemstones");
const blessingIconById = shippedArtById("blessings");

// ---- champion portraits ----------------------------------------------------
// Avatars ship as assets, keyed by the VARIANT-0 base id — variants share
// their champion's art, so one file serves all seven rows of a champion.
//
// The registry itself lives in `icons.tsx` beside the other shipped families,
// so `GameIcon kind="hero"` finds it before asking the game; re-exported here
// because the identity cluster is where callers look for it.
export { champIcon } from "./icons";

// ---- affinity (element) art ------------------------------------------------
// The game has real element emblems and always has (`HeroElements`, one sprite
// per element, resident in Village). Affinity was the last champion-identity
// fact we drew ourselves — a coloured dot in a palette of our own invention,
// beside art the game supplies for everything else. These ship as assets like
// the rest; the dot survives as the fallback of a build without them.
/** The bundle names its sprites lowercase ("void"); the corpus spells the
 *  affinity capitalised ("Void"). Keyed lowercase here, so callers can hand
 *  over whatever the corpus gave them. `_big` companions are keyed under their
 *  own name and simply never asked for by the badge. */
const elementIconByName = shippedArt("elements");

/** Whether the shipped emblem for this affinity exists — lets a caller keep
 *  its dot layout (a ring, a drop) rather than reserve space for art that
 *  isn't there. */
export function hasElementIcon(affinity: string | null | undefined): boolean {
  return affinity != null && elementIconByName.has(affinity.toLowerCase());
}

/** A champion's affinity, as the game draws it. Null when the emblem has not
 *  been synced — the call sites fall back to their coloured dot, so this can
 *  never leave a hole where the affinity used to read. */
export function ElementIcon({
  affinity,
  size,
  big = false,
  decorative = false,
}: {
  affinity: string;
  size: number;
  /** The large emblem (`void_big`) rather than the portrait-corner badge. */
  big?: boolean;
  /** Hide from the accessibility tree — for a surface whose own text ALREADY
   *  names the affinity (a toggle labelled "Magic"). Without this the alt text
   *  joins that label and the control answers to "Magic Magic". */
  decorative?: boolean;
}) {
  const key = affinity.toLowerCase();
  const src = (big ? elementIconByName.get(`${key}_big`) : undefined) ?? elementIconByName.get(key);
  if (!src) return null;
  return <BundledIcon src={src} alt={decorative ? "" : affinity} size={size} />;
}

/** A champion's affinity, wherever one is shown: the game's emblem once
 *  synced, our coloured dot until then. ONE component so no surface decides
 *  for itself which of the two it draws — the whole app changes over together
 *  the moment the assets land.
 *
 *  DECORATIVE by default, because the mark is a cue beside something that
 *  already names the champion or the affinity (a row, a labelled toggle) — the
 *  dot it replaces named nothing either. Pass `label` where the mark stands
 *  alone and nothing else says which affinity it is. */
export function AffinityMark({
  affinity,
  size,
  label = false,
}: {
  affinity: string;
  size?: number;
  label?: boolean;
}) {
  if (!hasElementIcon(affinity)) return <ColorDot color={AFFINITY_COLORS[affinity]} />;
  return (
    <ElementIcon affinity={affinity} size={size ?? CONTROLS.affinityEmblem} decorative={!label} />
  );
}

// ---- role -----------------------------------------------------------------
// The game's fourth identity axis beside affinity, faction and rarity: every
// champion is one of Attack, Defense, HP or Support. The game draws them as
// glyphs; ours are the nearest platform icons, coloured by the stat the role
// is about (Support has none, so it wears its own lavender). The SSOT's
// `roleOrder` is the vocabulary AND the index every table below is keyed by —
// a role the corpus grows that the SSOT does not list yet shows its own word.

/** The roles in the game's own order (SSOT `heroType.roleOrder`). */
export const ROLES: readonly string[] = gameSurface.staticData.heroType.roleOrder;
/** Where a role sorts; -1 for none/unknown. */
export const roleRank = (role: string | null | undefined): number =>
  role == null ? -1 : ROLES.indexOf(role);
/** Keyed by `ROLES` index — the one place the catalog and the SSOT meet. */
const ROLE_KEYS: readonly I18nKey[] = [
  "role.attack",
  "role.defense",
  "role.health",
  "role.support",
];
const ROLE_GLYPHS: readonly SvgIconComponent[] = [
  LocalFireDepartmentRounded,
  ShieldRounded,
  FavoriteRounded,
  AutoFixHighRounded,
];
const ROLE_COLORS: readonly string[] = [
  STAT_COLORS[ATK_AXIS],
  STAT_COLORS[DEF_AXIS],
  STAT_COLORS[HP_AXIS],
  SUPPORT_ROLE_COLOR,
];

/** A role as the user reads it ("HP", not the engine's "Health"); an unknown
 *  role is its own name rather than a hole. */
export function roleLabel(role: string | null | undefined, t: TranslateFn): string {
  if (role == null) return "";
  const key = ROLE_KEYS[roleRank(role)];
  return key ? t(key) : role;
}

/** The role's glyph. Decorative by default, like `AffinityMark`, for a spot
 *  whose own text names the role; `label` gives it the name on hover and to
 *  assistive tech where it stands alone. */
export function RoleMark({
  role,
  size = CONTROLS.affinityEmblem,
  label = false,
}: {
  role: string | null | undefined;
  size?: number;
  label?: boolean;
}) {
  const t = useT();
  const rank = roleRank(role);
  const Glyph = ROLE_GLYPHS[rank];
  if (!Glyph) return null;
  const name = roleLabel(role, t);
  const glyph = (
    <Glyph
      role={label ? "img" : undefined}
      aria-label={label ? name : undefined}
      aria-hidden={!label}
      sx={{ fontSize: size, color: ROLE_COLORS[rank], display: "block", flexShrink: 0 }}
    />
  );
  return label ? <IconLabel label={name}>{glyph}</IconLabel> : glyph;
}

/** Glyph and word together — the table column and the filter toggle.
 *  `named`: the caller's own hover already names the role in full (the
 *  filter toggle's plate IS this glyph and word), so a cut word adds no
 *  second plate; elsewhere a cut word unrolls on its own. */
export function RoleName({
  role,
  size,
  named = false,
}: {
  role: string | null | undefined;
  size?: number;
  named?: boolean;
}) {
  const t = useT();
  if (roleRank(role) < 0) return null;
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <RoleMark role={role} size={size} />
      <MeasuredHover label={named ? "" : roleLabel(role, t)}>
        {(ref) => (
          <Typography ref={ref} variant="body" component="span" noWrap>
            {roleLabel(role, t)}
          </Typography>
        )}
      </MeasuredHover>
    </Stack>
  );
}

/** "Ward of the Fallen" → "WF": the capitalised words carry the name, the
 *  articles between them do not. Shared by the blessing and relic icons —
 *  both fall back to initials until their sprite resolves. */
function initialsOf(name: string): string {
  const words = name.split(/\s+/);
  return (
    words.filter((w) => /^\p{Lu}/u.test(w)).length > 1
      ? words.filter((w) => /^\p{Lu}/u.test(w))
      : words
  )
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2);
}

/** A bundled sprite, sized and square — the shipped-asset half of both icons
 *  below (the gear-set icons' `<img>` shape, kept local to this file). */
function BundledIcon({
  src,
  alt,
  size,
  fallback = null,
}: {
  src: string;
  alt: string;
  size: number;
  /** Drawn where the picture does not load. */
  fallback?: ReactNode;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  if (broken === src) return <>{fallback}</>;
  return (
    <Box
      component="img"
      src={src}
      alt={alt}
      onError={() => setBroken(src)}
      sx={{ width: size, height: size, objectFit: "contain", display: "block", flexShrink: 0 }}
    />
  );
}

/** The blessing's art. The shipped asset first (present on every machine),
 *  then the live lookup of its grant skill's sprite, then initials.
 *
 *  The game draws a blessing TWO ways and we must match whichever surface we
 *  are on: `badge` picks the framed portrait tag (what sits on a champion's
 *  avatar), its absence the bare emblem (what the blessing screen and the
 *  pickers show). A badge falls back to the emblem when its file has not been
 *  synced yet, so a fresh checkout degrades to the old look rather than to
 *  initials. */
export function BlessingIcon({
  blessing,
  size,
  badge = false,
}: {
  blessing: BlessingInfo;
  size: number;
  badge?: boolean;
}) {
  const skills = useBlessingSkills();
  const bundled =
    (badge ? smallBlessingIconById.get(blessing.id) : undefined) ??
    blessingIconById.get(blessing.id);
  const skillId = skills[String(blessing.id)];
  const initials = initialsOf(blessing.name);
  const live =
    skillId == null ? (
      <IconPlaceholder glyph={initials} size={size} />
    ) : (
      <GameIcon kind="skill" id={skillId} size={size} fallback={initials} />
    );
  if (!bundled) return live;
  return <BundledIcon src={bundled} alt={blessing.name} size={size} fallback={live} />;
}

/** The relic's art — same three doors as the blessing's, and for the same
 *  reason (asset-icons.md: relic sub-skills are id-named sprites in a bundle
 *  the client loads lazily, so only a shipped asset is always there). */
export function RelicIcon({ relic, size }: { relic: RelicInfo; size: number }) {
  const skills = useRelicSkills();
  const bundled = relicIconById.get(relic.id);
  const skillId = skills[String(relic.id)]?.[0];
  const initials = initialsOf(relic.name);
  const live =
    skillId == null ? (
      <IconPlaceholder glyph={initials} size={size} />
    ) : (
      <GameIcon kind="skill" id={skillId} size={size} fallback={initials} />
    );
  if (!bundled) return live;
  return <BundledIcon src={bundled} alt={relic.name} size={size} fallback={live} />;
}

/** A gemstone kind's art, as the game draws it; `fallback` (its shape
 *  glyph) where the sprite has not been synced. */
export function GemstoneIcon(props: {
  typeId: number;
  name: string;
  size: number;
  fallback: string;
}) {
  const bundled = gemstoneIconById.get(props.typeId);
  if (bundled) return <BundledIcon src={bundled} alt={props.name} size={props.size} />;
  return <IconPlaceholder glyph={props.fallback} size={props.size} />;
}

/** A relic's stat bonuses as the app names stats everywhere else — the short
 *  label in the stat's own colour ("DEF · HP · SPD"), the second line under a
 *  relic wherever one is described. With `lines` (the
 *  relic read at a level, `relicStatLines`) every stat carries its value at
 *  that level — a stat not yet open reads +0, since that IS its value there
 *  ("+18% C.DMG · +0 ATK · +0 DEF"); without `lines`
 *  the names stand alone. Names the corpus spells but the axis table does
 *  not know stay as they are, uncoloured. */
export function RelicStats({ stats, lines }: { stats: string[]; lines?: RelicStatLine[] }) {
  return (
    <>
      {relicStatEntries(stats, lines).map((e, i) => (
        <Box component="span" key={e.key}>
          {i > 0 && " · "}
          {/* A line breaks only at a separator — a value and its stat name
              stay together. */}
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {e.value != null && `${e.value} `}
            <Box component="span" sx={{ color: e.color }}>
              {e.label}
            </Box>
          </Box>
        </Box>
      ))}
    </>
  );
}

/** Each stat of a relic: its label and colour, and its value at a level
 *  when `lines` is given — what `RelicStats` and `RelicStatRows` draw. */
function relicStatEntries(stats: string[], lines?: RelicStatLine[]) {
  return stats.map((name, i) => {
    const axis = STAT_AXES.indexOf(name);
    const line = lines?.find((l) => l.axis === axis);
    const percent =
      line != null
        ? PERCENT_AXES.has(line.axis) || !line.absolute
        : axis >= 0 && PERCENT_AXES.has(axis);
    return {
      key: `${name}-${i}`,
      label: axis >= 0 ? STAT_LABELS[axis] : name,
      color: axis >= 0 ? STAT_COLORS[axis] : undefined,
      value: lines == null ? null : `+${fmtShare(percent, line?.value ?? 0)}`,
    };
  });
}

/** A relic's stats at `level` as a small table, one stat a line: the label
 *  in its colour, the value under the others (a relic card's body). A stat
 *  not yet open reads +0, as everywhere. */
export function RelicStatRows({ relic, level }: { relic: RelicInfo; level: number }) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "max-content max-content",
        columnGap: CONTROLS.gap.toolbar,
        ...TABULAR,
      }}
    >
      {relicStatEntries(relic.statsBonus, relicStatLines(relic, level)).map((e) => (
        <Fragment key={e.key}>
          <Typography variant="hint" component="span" sx={{ color: e.color }}>
            {e.label}
          </Typography>
          <Typography variant="hint" component="span" sx={{ textAlign: "right" }}>
            {e.value}
          </Typography>
        </Fragment>
      ))}
    </Box>
  );
}

const joined = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The title of a relic's or a blessing's hover: its name, and its rarity in
 *  the rarity's colour. */
export const grantTitle = (g: { name: string; rarity: string | null }): ReactNode => (
  <>
    <span>{g.name}</span>{" "}
    {g.rarity && (
      <Box component="span" sx={{ ml: CONTROLS.gap.toolbar, color: rarityInk(g.rarity) }}>
        {g.rarity}
      </Box>
    )}
  </>
);

/** A relic's group — and, for a worn one, its rank and level, since two
 *  champions wearing the same relic at different levels do not have the same
 *  thing. */
function relicFacts(r: RelicInfo, t: TranslateFn, worn?: WornRelic | null): string {
  const lvl = worn?.level ? t("grant.relicAtLevel", { level: worn.level }) : null;
  // "Rank4" is the game's enum spelling; the UI says what a player reads.
  const rankNo = worn?.rank ? rankNumber(worn.rank) : 0;
  const rank = rankNo > 0 ? t("relics.rankOption", { rank: rankNo }) : null;
  return joined([r.group ? listName(RELIC_SUBGROUPS, r.group) : null, rank, lvl]);
}

/** What a relic IS, on one line beside its name in a row: the rarity first, as
 *  a blessing's line has it. */
export const relicIdentity = (r: RelicInfo, t: TranslateFn, worn?: WornRelic | null): string =>
  joined([r.rarity, relicFacts(r, t, worn)]);

/** A relic's stats in their colours — valued when a `level` is known (the
 *  worn relic's own, or the level a pick is scored at), named alone when
 *  none is — and, at a known level, the skill level its effect reads at
 *  (the level steps it: 0–5 → 1 … 18 → 6). The last line needs the catalog,
 *  so it appears only where a `t` is passed; a helper outside the tree
 *  cannot call the hook. Block spans, so it reads the same inside a hover
 *  plate and under a name in a row. */
export function relicBody(r: RelicInfo, level?: number | null, t?: TranslateFn): ReactNode {
  const lines = level == null ? undefined : relicStatLines(r, level);
  return (
    <>
      {r.statsBonus.length > 0 && (
        <Box component="span" sx={{ display: "block" }}>
          <RelicStats stats={r.statsBonus} lines={lines} />
        </Box>
      )}
      {level != null && t && (
        <Box component="span" sx={{ display: "block" }}>
          {t("grant.relicSkillLevel", { level: relicSkillLevel(level) })}
        </Box>
      )}
    </>
  );
}

/** The WHOLE relic on a hover plate: what it is, its stats at the level it
 *  is read at, the game's own words for what it does, and what its levels
 *  add — the one in play marked. The game's text, not the optimizer's
 *  reading, so it stands whatever the fight scores. */
export function relicHover(
  r: RelicInfo,
  level: number | null | undefined,
  t: TranslateFn,
  worn?: WornRelic | null,
): ReactNode {
  return (
    <ItemDetail
      art={<RelicIcon relic={r} size={CONTROLS.masteryIcon} />}
      facts={relicFacts(r, t, worn)}
      stats={relicBody(r, level)}
      text={r.description && gameRichText(r.description)}
    >
      <LevelTable
        head={t("grant.relicLevel")}
        current={level}
        rows={r.skillLevels.flatMap((l) => {
          const band = RELIC_LEVEL_BANDS.find((b) => b.skill === l.level);
          return band ? [{ from: band.from, to: band.to, text: l.description }] : [];
        })}
      />
    </ItemDetail>
  );
}

/** A mastery's own icon (masteries ARE skills — id-named sprites). */
export function MasteryIcon({ mastery, size }: { mastery: MasteryInfo; size: number }) {
  // Shipped asset first (present on every machine), then the live lookup for
  // anything a game update added before the next sync — the same three doors
  // the blessing and relic icons use.
  const bundled = masteryIconById.get(mastery.id);
  if (bundled) return <BundledIcon src={bundled} alt={mastery.name ?? ""} size={size} />;
  return (
    <GameIcon
      kind="skill"
      id={mastery.id}
      size={size}
      fallback={(mastery.name ?? "?").slice(0, 1)}
    />
  );
}

/** A blessing's divinity and, where the caller does not name it in a field of
 *  its own, the awakening rank. */
const blessingFacts = (b: BlessingInfo, grade: number, t: TranslateFn): string =>
  joined([b.divinity, grade > 0 ? t("grant.awakeningRankN", { rank: grade }) : null]);

/** What a blessing IS, on one line beside its name in a row. */
export const blessingDetail = (b: BlessingInfo, grade: number, t: TranslateFn): string =>
  joined([b.rarity, blessingFacts(b, grade, t)]);

/** The awakening rank's stat lines under a blessing (by the champion's
 *  rarity — the blessing changes none of it); null with nothing to value. */
export function blessingBody(grade: number, rarity?: number | null): ReactNode {
  const lines = rarity == null || grade <= 0 ? [] : awakeningLines(rarity, grade);
  return lines.length > 0 ? (
    <Box component="span" sx={{ display: "block" }}>
      <StatLines lines={lines} />
    </Box>
  ) : null;
}

/** The WHOLE blessing on a hover plate: what it is, the rank's stat lines,
 *  the game's own words for what it does, and what every rank that changes
 *  it adds — the rank in play marked. */
export function blessingHover(
  b: BlessingInfo,
  grade: number,
  rarity: number | null | undefined,
  t: TranslateFn,
): ReactNode {
  return (
    <ItemDetail
      art={<BlessingIcon blessing={b} size={CONTROLS.masteryIcon} />}
      facts={blessingFacts(b, grade, t)}
      stats={blessingBody(grade, rarity)}
      text={b.description && gameRichText(b.description)}
    >
      <LevelTable
        head={t("grant.awakeningRank")}
        // 0 is not known (an enemy's setup names none), as `blessingDetail`
        // reads it: a blessing worn has a rank.
        current={grade || null}
        rows={b.levels.map((l) => ({ from: l.level, text: l.description }))}
      />
    </ItemDetail>
  );
}

/** Stat lines valued, in their colours ("+8,500 HP · +750 ATK · +38% C.DMG")
 *  — the awakening rank's worth under a blessing, the way a relic's stats
 *  read under a relic. */
export function StatLines({ lines }: { lines: RelicStatLine[] }) {
  return (
    <>
      {lines.map((l, i) => (
        <Box component="span" key={`${l.axis}-${i}`}>
          {i > 0 && " · "}
          {/* Same rule as RelicStats: the pair never splits across lines. */}
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {`+${fmtShare(PERCENT_AXES.has(l.axis) || !l.absolute, l.value)} `}
            <Box component="span" sx={{ color: STAT_COLORS[l.axis] }}>
              {STAT_LABELS[l.axis]}
            </Box>
          </Box>
        </Box>
      ))}
    </>
  );
}

/** What a mastery does, in the game's markup: its own text, which spells the
 *  stat nodes out too ("ATK +75"); our label stands in for a node without
 *  one. The TREE is not spelled out: the icon's colour already says it. */
export const masteryText = (m: MasteryInfo, t: TranslateFn): string =>
  m.description ?? masteryBonusLabel(m, t) ?? "";

/** A buff or debuff the text names gets its icon in front of the name. */
export const effectMark = (name: string): ReactNode => {
  const family = effectFamilyByName(name);
  if (family == null) {
    // No status family: the blessing that places it, where the SSOT knows one.
    const id = effectBlessingByName(name);
    const blessing = id == null ? undefined : blessingInfo(id);
    return blessing ? (
      <BlessingIcon blessing={blessing} size={CONTROLS.statusIcon.inline} badge />
    ) : null;
  }
  return (
    <GameIcon
      kind="effect"
      id={effectIconId(family)}
      size={CONTROLS.statusIcon.inline}
      // The name is right beside it: no alt, no letter box when art is missing.
      fallback=""
      hideMissing
    />
  );
};

/** The game's own text as every hover shows it: the effects it names with
 *  their icons, its buff, debuff and stat words coloured — one look for a
 *  skill, a mastery, a relic, a gemstone and a blessing alike. */
export const gameRichText = (text: string): ReactNode[] =>
  formatGameRichText(text, effectMark, true);

/** `masteryText` as the hover plate shows it under the mastery's name. */
export const masteryDetail = (m: MasteryInfo, t: TranslateFn): ReactNode =>
  gameRichText(masteryText(m, t));

export type IdentitySubject = {
  blessingId: number;
  blessingGrade: number;
  /** HeroRarity enum value — values the awakening rank; absent = unvalued. */
  rarityId?: number;
  masteryIds?: readonly number[];
  /** The relic she wears — null/absent when she owns none. */
  relic?: WornRelic | null;
  /** The gemstones in that relic, where the surface knows them (a battle's
   *  skills): listed in the relic's hover. */
  stones?: readonly StoneInfo[];
};

/** A relic's gemstones in its hover: picture, name and what each does. The
 *  names wear the plate's own title voice (`label`), so the plate has two
 *  voices in all: a name, and what it says. */
function StoneList({ stones }: { stones: readonly StoneInfo[] }) {
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      {stones.map((s, i) => (
        // Two of one kind may sit in a relic: the key is the place.
        <Stack key={i} direction="row" spacing={CONTROLS.gap.toolbar}>
          <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
            <GemstoneIcon
              typeId={s.id}
              name={s.name}
              size={CONTROLS.masteryInline}
              fallback={s.name.slice(0, 1)}
            />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="label" component="div">
              {s.name}
            </Typography>
            {s.description && (
              <Typography variant="hint" component="div">
                {gameRichText(s.description)}
              </Typography>
            )}
          </Box>
        </Stack>
      ))}
    </Stack>
  );
}

/** A relic's icon with the whole relic on its hover plate (`relicHover`)
 *  and, beside it, the gemstones it holds — under it where the window is
 *  narrow. Every relic hover in the app is this one. */
export function RelicLabel({
  relic,
  level,
  worn,
  stones = [],
  children,
}: {
  relic: RelicInfo;
  level: number | null | undefined;
  worn?: WornRelic | null;
  stones?: readonly StoneInfo[];
  children: ReactNode;
}) {
  const t = useT();
  const hover = relicHover(relic, level, t, worn);
  return (
    <IconLabel
      wide={stones.length > 0 ? "own" : undefined}
      label={grantTitle(relic)}
      detail={
        stones.length > 0 ? (
          <PlateColumns>
            <Box>{hover}</Box>
            <StoneList stones={stones} />
          </PlateColumns>
        ) : (
          hover
        )
      }
    >
      {children}
    </IconLabel>
  );
}

/** A champion's worn relic on its `RelicLabel`: the gemstones the surface
 *  knows (a battle's), else the ones the last inventory read found in it. */
function WornRelicLabel({
  champ,
  relic,
  children,
}: {
  champ: IdentitySubject;
  relic: RelicInfo;
  children: ReactNode;
}) {
  const read = useWornStones(champ.relic?.id);
  return (
    <RelicLabel
      relic={relic}
      level={champ.relic?.level}
      worn={champ.relic}
      stones={champ.stones ?? read}
    >
      {children}
    </RelicLabel>
  );
}

/** ICON-ONLY relic: bare art, named on its hover plate; null when none. */
export function RelicBadge({
  champ,
  size = CONTROLS.masteryInline,
}: {
  champ: IdentitySubject;
  size?: number;
}) {
  const relic = champ.relic ? relicInfo(champ.relic.typeId) : undefined;
  if (!relic) return null;
  return (
    <WornRelicLabel champ={champ} relic={relic}>
      <RelicIcon relic={relic} size={size} />
    </WornRelicLabel>
  );
}

/** ICON-ONLY blessing: bare art, named on its hover plate; null when none. */
export function BlessingBadge({
  champ,
  size = CONTROLS.masteryInline,
}: {
  champ: IdentitySubject;
  size?: number;
}) {
  const t = useT();
  const blessing = blessingInfo(champ.blessingId);
  if (!blessing) return null;
  return (
    <IconLabel
      label={grantTitle(blessing)}
      detail={blessingHover(blessing, champ.blessingGrade, champ.rarityId, t)}
    >
      {/* The BADGE art: this is the tag the game puts on a champion, and
          this component only ever appears beside one (portrait corner, roster
          row). The pickers keep the bare emblem. */}
      <BlessingIcon blessing={blessing} size={size} badge />
    </IconLabel>
  );
}

/**
 * ICON-ONLY: the whole cluster as bare art, each icon named on its hover
 * plate — for surfaces with ONE spot for it (the portrait cell overlays it on
 * the avatar). Renders nothing when the champion has none of it; the table
 * gives blessing and mastery a column each instead (`BlessingBadge`,
 * `MasteriesBadge`).
 */
export function ChampIdentityIcons({
  champ,
  size = CONTROLS.masteryInline,
  mastery,
}: {
  champ: IdentitySubject;
  size?: number;
  /** The mastery mark (`MasteriesBadge`, in `optimizer/masteryTree`, which
   *  imports from here — so the host hands it in). Absent: none, as in a
   *  portrait corner, whose art already carries rarity, stars and affinity.
   *  Every row of identity icons that has room uses this one mark and
   *  hover. */
  mastery?: ReactNode;
}) {
  const blessing = blessingInfo(champ.blessingId);
  const relic = champ.relic ? relicInfo(champ.relic.typeId) : undefined;
  const badge = mastery;
  if (!blessing && !relic && !badge) return null;
  // Relic, blessing, mastery — one order everywhere, so a champion's cluster
  // reads the same on every surface.
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", flexShrink: 0 }}>
      <RelicBadge champ={champ} size={size} />
      <BlessingBadge champ={champ} size={size} />
      {badge}
    </Stack>
  );
}

/** One SLOT of the portrait's bottom row — always the same width, so the three
 *  marks keep fixed positions and a champion with no relic leaves a gap on the
 *  right rather than sliding her blessing into its place.
 *  An empty slot draws NOTHING: the chip's dark ground appears
 *  only under a mark that exists.
 *
 *  The chip is the game's own treatment — without a ground a 16px glyph
 *  competes with whatever artwork is under it, which is what made the relic
 *  hard to see. */
function BadgeSlot({
  size,
  pad,
  corner,
  children,
}: {
  size: number;
  pad: number;
  /** The bottom-right corner: gives way to the copy's number where a table
   *  hides the names (the relic has a column of its own there). */
  corner?: boolean;
  children?: ReactNode;
}) {
  const chip = CONTROLS.champBadgeRow;
  const side = size + 2 * pad;
  return (
    <Box
      data-badge-corner={corner || undefined}
      sx={{
        width: side,
        height: side,
        display: "flex",
        lineHeight: 0,
        flex: "0 0 auto",
        // Only a slot that HOLDS a mark takes the pointer back. An empty one
        // stays click-through, or the invisible reservation would swallow the
        // card's own click where a champion happens to wear nothing.
        pointerEvents: children ? "auto" : "none",
      }}
    >
      {children ? (
        <Box
          sx={{
            display: "flex",
            lineHeight: 0,
            p: `${pad}px`,
            borderRadius: CONTROLS.microRadius,
            bgcolor: chip.bg,
            border: chip.border,
          }}
        >
          {children}
        </Box>
      ) : null}
    </Box>
  );
}

/** A chip's frame tightens with its mark, so the small size carries its own
 *  inset rather than wearing the big one at a fraction of the art. */
const chipPad = (size: number): number => {
  const chip = CONTROLS.champBadgeRow;
  return size <= chip.markSmall ? chip.padSmall : chip.pad;
};

/** How far a badge row of `size` marks hangs below its portrait (px): a
 *  share of a chip's own height, so every portrait size keeps the same
 *  relationship to the artwork above it. What text right under a portrait
 *  has to clear. */
export const badgeDrop = (size: number): number =>
  Math.round((size + 2 * chipPad(size)) * CONTROLS.champBadgeRow.dropFrac);

/**
 * The portrait's BOTTOM ROW: affinity, blessing, relic — left to right, the
 * game's own order. The game shows the champion's LEVEL
 * where the relic sits here; carrying a relic instead is the one deliberate
 * departure, so it wears the same chip as the others and the row still reads
 * as one band.
 *
 * Slots are reserved per KIND the caller opted into, not per mark the champion
 * happens to own: a surface that shows the whole identity keeps three fixed
 * positions, so one champion's blessing never slides where another's affinity
 * sits — while a surface that only asked for the element reserves ONE slot and
 * stays inside a small portrait rather than overhanging into its neighbours.
 */
export function ChampBadgeRow({
  champ,
  affinity,
  identity = true,
  size = CONTROLS.affinityEmblem,
  inside = false,
}: {
  champ: IdentitySubject;
  /** The corpus affinity ("Void"), when the surface wants it shown. */
  affinity?: string | null;
  /** Whether BLESSING and RELIC are part of this row at all. False keeps the
   *  row to the element alone — and to one slot wide, which is what lets it
   *  ride a table-row portrait. */
  identity?: boolean;
  /** Mark size. Defaults to the affinity emblem's — the one size a mark has
   *  wherever it appears; a surface with a bigger portrait names its own
   *  (the champion grid passes `champGrid.identityIcon`). */
  size?: number;
  /** Sit wholly ON the art instead of hanging below it: for a portrait with
   *  text right under it (the champion grid's name), which a hanging mark
   *  would cover. */
  inside?: boolean;
}) {
  const t = useT();
  const blessing = identity ? blessingInfo(champ.blessingId) : undefined;
  const relic = identity && champ.relic ? relicInfo(champ.relic.typeId) : undefined;
  if (!affinity && !blessing && !relic) return null;
  const chip = CONTROLS.champBadgeRow;
  const pad = chipPad(size);
  const drop = inside ? 0 : badgeDrop(size);
  return (
    <Box
      data-badge-row
      sx={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: -drop,
        display: "flex",
        // Pushed OUT to the portrait's edges: the outer
        // marks sit in the corners and the middle one centres between them,
        // which is how the game's own card reads. `space-between` needs all
        // three slots present to do that — they always are, because a slot the
        // surface carries is reserved whether or not this champion fills it.
        justifyContent: "space-between",
        gap: `${chip.gap}px`,
        // The track is click-through; a slot that holds a mark takes the
        // pointer back itself (`BadgeSlot`), so the row never swallows a
        // card's own click where a champion wears nothing.
        pointerEvents: "none",
      }}
    >
      {/* Always in this order. A slot the surface carries but this champion
          lacks holds its place empty rather than letting the others shift. */}
      <BadgeSlot size={size} pad={pad}>
        {affinity ? <AffinityMark affinity={affinity} size={size} label /> : null}
      </BadgeSlot>
      {identity ? (
        <>
          <BadgeSlot size={size} pad={pad}>
            {blessing ? (
              <IconLabel
                label={grantTitle(blessing)}
                detail={blessingHover(blessing, champ.blessingGrade, champ.rarityId, t)}
              >
                <BlessingIcon blessing={blessing} size={size} badge />
              </IconLabel>
            ) : null}
          </BadgeSlot>
          <BadgeSlot size={size} pad={pad} corner>
            {relic ? (
              <WornRelicLabel champ={champ} relic={relic}>
                <RelicIcon relic={relic} size={size} />
              </WornRelicLabel>
            ) : null}
          </BadgeSlot>
        </>
      ) : null}
    </Box>
  );
}

/**
 * ICON + TEXT: the same cluster spelled out, for hover panels and anywhere
 * else the reader cannot hover a second time. One entry per item: the name
 * beside the icon and NOTHING under it — the full
 * read of a relic, a blessing or a mastery (rank, valued stats, the game's
 * wording, every level) belongs on its own hover plate (`relicHover`,
 * `blessingHover`, `masteryDetail`), not stacked under a champion's
 * summary. On a card the block never WIDENS its host — it takes the width
 * the rest of the card already has and wraps inside it (`WRAP_TO_HOST`: no
 * intrinsic width, full stretch). In a hover plate it sizes to its NAMES,
 * up to the plate's cap: there the host is the plate, which sizes to its
 * content, and a block of no width left it a title wide — a letter per line
 * under a short name.
 */
export function ChampIdentityLines({ champ }: { champ: IdentitySubject }) {
  const blessing = blessingInfo(champ.blessingId);
  const capstones = capstoneMasteriesOf(champ.masteryIds ?? []);
  const relic = champ.relic ? relicInfo(champ.relic.typeId) : undefined;
  const inPlate = useInPlate();
  if (!blessing && !relic && capstones.length === 0) return null;
  const line = (icon: React.ReactNode, name: string, key: string) => (
    <Stack key={key} direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <Box sx={{ flexShrink: 0, lineHeight: 0 }}>{icon}</Box>
      <Typography variant="body" component="div" sx={{ minWidth: 0 }}>
        {name}
      </Typography>
    </Stack>
  );
  // Relic, blessing, mastery — the one cluster order,
  // matching the icon-only rendering above. The mastery tree is not named —
  // the icon's colour says it.
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={inPlate ? undefined : WRAP_TO_HOST}>
      {relic &&
        line(<RelicIcon relic={relic} size={CONTROLS.masteryInline} />, relic.name, "relic")}
      {blessing &&
        line(
          // A champion's OWN blessing, so the badge art the game tags on
          // them — the pickers, which name a blessing in the abstract, keep
          // the bare emblem.
          <BlessingIcon blessing={blessing} size={CONTROLS.masteryInline} badge />,
          blessing.name,
          "blessing",
        )}
      {capstones.map((m) =>
        line(
          <MasteryIcon mastery={m} size={CONTROLS.masteryInline} />,
          masteryName(m.id),
          String(m.id),
        ),
      )}
    </Stack>
  );
}
