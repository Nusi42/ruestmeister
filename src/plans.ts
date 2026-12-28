// Battle plans: teams (team presets with ONE team-wide decision tree,
// inline fight rules, bench and opponent-reactive swap rules) and the
// evaluator that runs the tree against a battle snapshot. Frontend-owned —
// Rust persists the whole document opaquely inside tasks.json (TasksDoc.plans).
//
// Semantics (deterministic — one tree drives the whole team):
//   1. The tree evaluates fresh at the top of EVERY allied turn, top-down;
//      the first satisfied path's leaf acts. `self` = whoever is acting.
//   2. A CAST leaf implicitly requires the acting champion to BE its owner
//      (and its copy, when bound), its skill ready and its target policy
//      resolvable; a blocked cast is skipped and evaluation continues.
//   3. Nothing fired → the turn falls back to a one-turn in-game-auto flick —
//      which is how a champion the tree never names plays.
// Conditions on data we can't read yet evaluate as UNKNOWN (never fire) and
// the editor shows them as such — honest, not silently false.

import { champPickLabel } from "./planCopies";
import { affinityEdge } from "./affinity";
import { providers } from "./providers";
import { boardIsPvp, stageIsPvp } from "./pvpBoard";
import { grouped } from "./i18n/locale";
import type { ClanBossKey } from "./gameSurface";
import gameSurface from "./gameSurface";
import { gameName, onGameNames } from "./gameNames";
import stageCorpus from "../docs/reference/data/stages.json";
import {
  champKey,
  kitOf,
  planSkillIndex,
  sameChamp,
  skillOf,
  slotInForm,
  type PlanSkill,
} from "./kits";
import { arr, num, nums, str } from "./decode";
import { baseTypeId } from "./heroKind";
import { uid } from "./model";
import {
  aimable,
  baseMaxHp,
  effectiveMaxHp,
  ehp,
  kitSkills,
  tmPercent,
  isDead,
  isDevoured,
  isRevivable,
  STAT_SHORT,
  STAT_SHORT_EN,
} from "./stats";
import type {
  BattleSkill,
  BattleSnapshot,
  BattleTrial,
  BattleUnit,
  SkillDamage,
  TargetSide,
  FightPlace,
  FightSwitches,
} from "./api";
import type { I18nKey, TranslateFn } from "./i18n";
import { escapeRegExp, suggestName } from "./nameGen";
import { markName } from "./nameMark";

const ROLES = gameSurface.battle.statRoles;
const CATEGORIES = gameSurface.battle.effectCategories;

// ------------------------------ status effects ------------------------------
//
// What a unit CARRIES in battle is a status effect named by its FAMILY
// (`effects[].kind`: "Stun", "DecreaseDefence30", "BoneShield"). The SSOT
// lists every family the game exposes with its KindId — which is also the
// icon sprite — and its category; the display name is the in-game label
// where the game abbreviates (effectKindNames) and otherwise the family
// split into words without its trailing magnitude.

export type StatusFamily = {
  family: string;
  kind: string;
  category: "buff" | "debuff" | "neutral";
  label: string;
  /** The family's EffectType ids, ascending — two = a weak and a strong tier. */
  ids: number[];
  /** Magnitudes (percent) per id, when known; a tiered family names them. */
  tiers: number[] | null;
  /** In-game NAMES per id, for the pairs whose stronger tier is its own
   *  effect (Fear / True Fear) rather than a bigger number. */
  tierNames: string[] | null;
};

// Two name sources, the richer first: the standard catalogue (43 effects
// named the way the game shows them — "Poison", "HP Burn", "Ally Protection"),
// then the abbreviation map for what it does not cover.
const CATALOGUE_NAMES: Record<string, string> = Object.fromEntries(
  (gameSurface.battle as { statusEffects?: { icon: string; name: string }[] }).statusEffects?.map(
    (e) => [e.icon, e.name],
  ) ?? [],
);
const KIND_NAMES: Record<string, string> = {
  ...gameSurface.battle.effectKindNames,
  ...CATALOGUE_NAMES,
};
const FAMILIES = { ...gameSurface.battle.statusFamilies } as Record<
  string,
  {
    kind: string;
    category: "buff" | "debuff" | "neutral";
    ids: number[];
    tiers?: number[];
    tierNames?: string[];
    /** The game's own name for this family, where it differs from its kind's. */
    name?: string;
    /** The sprite, where it is not the kind's. */
    icon?: string;
  }
>;

/** The family prefix of an effect a GEAR SET grants rather than a skill (SSOT). */
const SET_FAMILY = gameSurface.battle.setEffectFamilyPrefix;

/** Does a gear set grant this family? The game names it exactly like the
 *  skill effect of its kind — the Shield set's shield is "Shield" too — so
 *  a list showing both says which one this is rather than renaming it. */
export function isSetEffect(family: string): boolean {
  return family.startsWith(SET_FAMILY);
}

/** "BoneShield" → "Bone Shield"; "IncreaseDamageTaken25" → "Increase Damage Taken". */
function splitWords(s: string): string {
  const trimmed = s.replace(/\d+p?$/i, "");
  const bare = isSetEffect(trimmed) ? trimmed.slice(SET_FAMILY.length) : trimmed;
  return bare.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/** "Increase ATK" — or "Increase ATK 50%" when `tier` names one of a
 *  tiered family's ids. */
export function effectLabel(family: string, tier?: number | null): string {
  const f = FAMILIES[family];
  // A named tier IS the effect's name ("True Fear"), not a qualifier on the
  // family's — so it replaces the label outright and takes no percentage.
  const named = tier != null ? effectTierName(family, tier) : null;
  if (named) return named;
  // ANY tier of a named-tier family is every name, the game's own words
  // side by side ("Fear / True Fear") — the weaker
  // tier's name alone would read as that tier.
  if (tier == null && f?.tierNames)
    return f.ids.map((id, i) => effectTierName(family, id) ?? f.tierNames![i]).join(" / ");
  const base =
    gameEffectName(family) ??
    (f?.name
      ? f.name
      : f && KIND_NAMES[f.kind]
        ? KIND_NAMES[f.kind]
        : !f && KIND_NAMES[family]
          ? KIND_NAMES[family]
          : splitWords(family));
  const pct = tier != null ? effectTierPct(family, tier) : null;
  return pct == null ? base : `${base} ${pct}%`;
}

/** An effect's name in the game's language — the family's own name where
 *  the game gives one, else its kind's, else its sprite's (SSOT
 *  `gameNames.keys` effectType / effectKind, keyed lowercase: the game names
 *  both Duel marks by their sprite, `duel`) — or null. The same lookup as
 *  Rust `game_effect_name` (crates/autopilot/src/battle.rs). */
function gameEffectName(family: string): string | null {
  const f = FAMILIES[family];
  const kind = (f?.kind ?? family).toLowerCase();
  return (
    gameName("effectType", family.toLowerCase()) ??
    gameName("effectKind", kind) ??
    (f?.icon ? gameName("effectKind", f.icon.toLowerCase()) : null)
  );
}

/** The in-game name a tier id carries, for a family whose tiers are named
 *  rather than numbered — the game's own in its language (the stronger
 *  tier's kind key carries its number: `fear2`), else the SSOT's English. */
export function effectTierName(family: string, tier: number): string | null {
  const f = FAMILIES[family];
  const i = f?.tierNames ? f.ids.indexOf(tier) : -1;
  if (i < 0) return null;
  const kind = f!.kind.toLowerCase();
  return gameName("effectKind", i === 0 ? kind : `${kind}${i + 1}`) ?? f!.tierNames![i] ?? null;
}

/** The magnitude a tier id stands for, when the catalogue knows it. */
export function effectTierPct(family: string, tier: number): number | null {
  const f = FAMILIES[family];
  if (!f?.tiers) return null;
  const i = f.ids.indexOf(tier);
  return i < 0 ? null : (f.tiers[i] ?? null);
}

/** Does a carried effect match a condition's family (+ tier, when named)? */
export function effectMatches(
  e: { kind: string | null; type_id: number },
  family: string,
  tier?: number | null,
): boolean {
  return e.kind === family && (tier == null || e.type_id === tier);
}

/** The icon sprite for a family (its KindId); the family itself when unknown. */
export function effectIconId(family: string): string {
  const f = FAMILIES[family];
  return f?.icon ?? f?.kind ?? family;
}

/** The debuff family that lowers an engine stat ("Defence" ->
 *  "DecreaseDefence30"): the one whose kind names the stat. Null where none. */
export function statDebuffFamily(stat: string): string | null {
  const hit = Object.entries(FAMILIES).find(
    ([family, f]) => f.category === "debuff" && f.kind.endsWith(stat) && !isSetEffect(family),
  );
  return hit?.[0] ?? null;
}

export function effectCategory(family: string): "buff" | "debuff" | "neutral" | null {
  return FAMILIES[family]?.category ?? null;
}

export const STATUS_FAMILIES: StatusFamily[] = Object.entries(FAMILIES)
  .map(([family, f]) => ({
    family,
    kind: f.kind,
    category: f.category,
    label: effectLabel(family),
    ids: f.ids,
    tiers: f.tiers ?? null,
    tierNames: f.tierNames ?? null,
  }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** Each family's ENGLISH label, as the SSOT spells it — a game text in
 *  English still names an effect by it after the labels follow the game. */
const ENGLISH_LABEL = new Map(STATUS_FAMILIES.map((f) => [f.family, f.label]));

/** Every name a game text may call a family by: its label and its tiers'
 *  names in the game's language first, then the English ones a text the
 *  store has not reached is still written in. */
function familyNames(family: string): string[] {
  const f = FAMILIES[family];
  return [
    effectLabel(family),
    ...(f?.ids ?? []).map((id) => effectTierName(family, id) ?? ""),
    ENGLISH_LABEL.get(family) ?? "",
    ...(f?.tierNames ?? []),
  ].filter(Boolean);
}

/** The family a game text names in brackets ("[Decrease DEF]", "[True
 *  Fear]"), by the label this module gives it — or null. Built on first use,
 *  after `addLearnedFamilies` ran. */
let familyByName: Map<string, string> | null = null;
// The game spaces one name two ways ("C. RATE" in a skill, "C.RATE" on a
// chip), and a few of its texts type a Cyrillic "C" (U+0421) for the Latin one.
const nameKey = (n: string) => n.toLowerCase().replace(/\s/g, "").replace(/с/g, "c");
export function effectFamilyByName(name: string): string | null {
  if (!familyByName) {
    familyByName = new Map();
    for (const family of Object.keys(FAMILIES)) {
      for (const n of familyNames(family)) {
        const k = nameKey(n);
        if (!familyByName.has(k)) familyByName.set(k, family);
      }
    }
    // Then the kind's own word, where no label took it: one text says
    // [Polymorph] for what every other calls [Sheep].
    for (const family of Object.keys(FAMILIES)) {
      const k = nameKey(FAMILIES[family].kind);
      if (!familyByName.has(k)) familyByName.set(k, family);
    }
  }
  return familyByName.get(nameKey(name)) ?? null;
}

/** The blessing that places an effect a text names in brackets that is no
 *  status family ("[Smite]"; `battle.effectTextBlessings`), or null. */
const BLESSING_BY_NAME = new Map(
  Object.entries(gameSurface.battle.effectTextBlessings as Record<string, number>).map(
    ([n, id]) => [nameKey(n), id],
  ),
);
export const effectBlessingByName = (name: string): number | null =>
  BLESSING_BY_NAME.get(nameKey(name)) ?? null;

/** One run of a game text with no markup of its own (a gear set's text):
 *  plain, or a word the game's vocabulary knows — a buff or debuff name, or
 *  a stat bonus ("HP +15%", "+20 ACC") by its stat field. */
export type GameTextMark = { text: string; kind?: "buff" | "debuff"; stat?: string };

/** The effect names and stat words a markup-free game text is read for:
 *  the status families' labels and tier names, the SSOT's set-text words,
 *  and the stat labels. Built on first use, after `addLearnedFamilies`. */
let vocabulary: {
  re: RegExp;
  kindOf: Map<string, "buff" | "debuff">;
  statOf: Map<string, string>;
} | null = null;

// The labels follow the game's language; the name lookups rebuild.
onGameNames(() => {
  for (const f of STATUS_FAMILIES) f.label = effectLabel(f.family);
  STATUS_FAMILIES.sort((a, b) => a.label.localeCompare(b.label));
  familyByName = null;
  vocabulary = null;
});

function textVocabulary(): NonNullable<typeof vocabulary> {
  if (vocabulary) return vocabulary;
  const words = gameSurface.battle.setTextWords;
  const kindOf = new Map<string, "buff" | "debuff">();
  const effectNames: string[] = [];
  const addEffect = (n: string, kind: "buff" | "debuff") => {
    if (kindOf.has(nameKey(n))) return;
    kindOf.set(nameKey(n), kind);
    effectNames.push(n);
  };
  for (const f of STATUS_FAMILIES)
    if (f.category !== "neutral") for (const n of familyNames(f.family)) addEffect(n, f.category);
  for (const [n, kind] of Object.entries(words.effects as Record<string, "buff" | "debuff">))
    addEffect(n, kind);
  const statWords: [string, string][] = [
    ...Object.entries(STAT_SHORT).map(([field, label]) => [label, field] as [string, string]),
    ...Object.entries(STAT_SHORT_EN).map(([field, label]) => [label, field] as [string, string]),
    ...Object.entries(words.stats as Record<string, string>),
  ];
  const statOf = new Map(statWords.map(([word, field]) => [nameKey(word), field]));
  // In the game's own case. The game spaces a name either way ("C. RATE" /
  // "C.RATE"), and a plural names the same effect ("Block Debuff" / "Block
  // Debuffs").
  const pattern = (names: string[]) =>
    [...names]
      .sort((a, b) => b.length - a.length)
      .map((n) => [...n.replace(/\s/g, "")].map(escapeRegExp).join("\\s?").replace(/s$/, "s?"))
      .join("|");
  // A stat bonus is the stat word beside a signed number, either side; the
  // stat named alone ("75% of HP") or a bonus naming something more ("+30%
  // HP Ally Shield") is no stat bonus.
  const num = "[+-]\\d+(?:\\.\\d+)?\\s?%?";
  const stats = pattern(statWords.map(([word]) => word));
  const re = new RegExp(
    `(?<![\\w.])(?:(${stats})\\s${num}|${num}\\s(${stats})(?!\\s[A-Z])|(${pattern(effectNames)}))(?!\\w)`,
    "gu",
  );
  vocabulary = { re, kindOf, statOf };
  return vocabulary;
}

/** A game text with no markup of its own (a gear set's), cut into runs:
 *  each buff or debuff name and each stat bonus the game's vocabulary knows,
 *  between the plain text. The text itself is never changed — joined back,
 *  the runs give it whole. */
export function gameTextMarks(text: string): GameTextMark[] {
  const { re, kindOf, statOf } = textVocabulary();
  const out: GameTextMark[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const [whole, statBefore, statAfter, effect] = m;
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const stat = statBefore ?? statAfter;
    const key = nameKey(effect ?? "");
    out.push(
      stat != null
        ? { text: whole, stat: statOf.get(nameKey(stat)) }
        : {
            text: whole,
            kind: kindOf.get(key) ?? kindOf.get(`${key}s`) ?? kindOf.get(key.slice(0, -1)),
          },
    );
    last = m.index + whole.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export type LearnedFamily = { kind: string; category: StatusFamily["category"]; ids: number[] };

/** Adds the status families learned from the game that the SSOT does not
 *  list yet (backend `learned.rs`). Called once before the first render, so
 *  every picker offers them like the SSOT's own; the SSOT wins where both
 *  name one. */
export function addLearnedFamilies(learned: Record<string, LearnedFamily>): void {
  familyByName = null;
  vocabulary = null;
  for (const [family, f] of Object.entries(learned)) {
    if (FAMILIES[family]) continue;
    FAMILIES[family] = f;
    STATUS_FAMILIES.push({
      family,
      kind: f.kind,
      category: f.category,
      label: effectLabel(family),
      ids: f.ids,
      tiers: null,
      tierNames: null,
    });
  }
  STATUS_FAMILIES.sort((a, b) => a.label.localeCompare(b.label));
}

export { champKey, sameChamp, type PlanSkill } from "./kits";

// --------------------------------- document ---------------------------------

export type PoolChamp = {
  type_id: number;
  name: string;
};
export type FieldSlot = PoolChamp & {
  /** Which OWNED copy of this champion the slot means, when the account holds
   *  more than one (gear is worn by an instance, so the team snapshot needs the
   *  exact one). Unset until the question arises; ignored once that hero is
   *  gone. The runner never reads it — it fields a champion by kind. */
  hero_id?: number | null;
};

/** A squad AS THE BACKEND TAKES IT: `(type id, name, hero id)` per slot — what
 *  both `test_battle` and `picker_select` are handed, so one squad cannot be
 *  spelled two ways on its way to the game. */
export type ChampTriple = [typeId: number, name: string, heroId: number | null];
export function slotTriples(slots: readonly FieldSlot[]): ChampTriple[] {
  return slots.map((s) => [s.type_id, s.name, s.hero_id ?? null]);
}
/** Owned champions by roster id as triples, in `ids`' order; an id the
 *  account does not hold is left out. The id is the name: the picker matches
 *  on ids, and the label only ever shows in a "not found" tail. */
export function heroTriples(
  ids: readonly number[],
  byId: ReadonlyMap<number, { typeId: number }>,
): ChampTriple[] {
  return ids.flatMap((id) => {
    const c = byId.get(id);
    return c ? [[c.typeId, String(id), id] as ChampTriple] : [];
  });
}

/** How a team fights — the wire type lives in `src/api.ts`; re-exported so
 *  the battle model reads as one module. */
export type { FightSwitches } from "./api";

/** Every switch off: a real fight, played by hand or by the plan. */
export const NO_SWITCHES: FightSwitches = {
  quick: false,
  auto: false,
  climb: false,
  background: false,
  superRaid: false,
};

/**
 * THE WAY A TEAM FIGHTS — one of five, never two at once:
 * `off` the user plays by hand and the app records; `quick`
 * and `auto` are the game's own picker boxes; `plan` the battle plan drives
 * every turn; `best` is `plan` with the app's own
 * one-row plan — a lone BEST step (`BEST_PLAN`) — in place of the team's:
 * BEST every turn with no battle plan to build. `plan` needs a plan:
 * without one it is played as `auto` (`effectiveWay`). The order is the
 * order a picker lists them in: BEST just above Battle plan.
 *
 * Pre-play is no way: it is a setting of every
 * start beside the way, `FightHow.prePlay`.
 */
export type FightWay = "off" | "quick" | "auto" | "best" | "plan";
export const FIGHT_WAYS: readonly FightWay[] = ["off", "quick", "auto", "best", "plan"];

/** The way plays the app's lone BEST step, not the team's plan. */
export const playsBest = (way: FightWay): boolean => way === "best";

/**
 * PRE-PLAY, A SETTING OF EVERY START: `off`; `on` —
 * the battle is played ahead to its end before our first turn, and a try
 * that would miss the battle goal is given up and retried at once
 * (docs/battle-runs.md); `search` — on, and where it would miss, better
 * skill casts are looked for first, with the numbers on the team's battle
 * plan (`TeamBattle.search`, its "Better skill casts" tab). Where it cannot
 * play it is dead with its reason (`prePlayDeadKey`, `searchDeadKey`),
 * never hidden.
 */
export type PrePlay = "off" | "on" | "search";
export const PRE_PLAYS: readonly PrePlay[] = ["off", "on", "search"];

/** A stored or handed pre-play: the value, or `off` for anything else. */
export const prePlayValueOf = (v: unknown): PrePlay => PRE_PLAYS.find((x) => x === v) ?? "off";

/** A stored map of pre-plays by key (a team id), each read by `prePlayValueOf`. */
export function prePlaysByIdOf(v: unknown): Record<string, PrePlay> {
  return v != null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, prePlayValueOf(x)]))
    : {};
}

/** Why pre-play cannot play a battle with `way` at `place` — a catalog
 *  key of its reason — or null where it can: the game plays a quick battle
 *  and a background run on its own, a battle by hand is the user's, Tag
 *  Team Arena fights three battles on one screen and Live Arena runs a
 *  turn clock. */
export function prePlayDeadKey(
  way: FightWay | "background",
  place: FightPlace | null | undefined,
): I18nKey | null {
  if (place?.t === "arena3x3") return "prePlay.deadTagTeamReason";
  if (place?.t === "liveArena") return "prePlay.deadLiveReason";
  if (way === "quick") return "prePlay.deadQuickReason";
  if (way === "off") return "prePlay.deadByHandReason";
  if (way === "background") return "prePlay.deadBackgroundReason";
  const pvp = isArenaPlace(place) || (!!place && "stageId" in place && stageIsPvp(place.stageId));
  if (pvp && !providers.moveAdvisor.offered(true)) return "prePlay.deadPvpReason";
  return null;
}

/** Why "Find better skill casts" cannot play with `way`, or null where it
 *  can. `search` is the battle plan's settings (`TeamBattle.search`); null
 *  = no battle plan to look in. Best move already looks every turn;
 *  a line it keeps would overrule the game's Auto. */
export function searchDeadKey(
  way: FightWay | "background",
  search: AheadSearch | null | undefined,
): I18nKey | null {
  if (way === "best") return "prePlay.searchBestReason";
  if (way === "auto") return "prePlay.searchAutoReason";
  if (search == null) return "prePlay.searchNoPlanReason";
  if (search.turns <= 0) return "prePlay.searchZeroReason";
  return null;
}

/** What a start's pre-play PLAYS with `way` at `place`: `off` where it is
 *  dead, `on` where only its search is (no plan, the plan's turns at 0,
 *  Best move, Auto). `search` is the plan's settings, null = no plan. */
export function prePlayPlayed(
  prePlay: PrePlay,
  way: FightWay | "background",
  place: FightPlace | null | undefined,
  search: AheadSearch | null | undefined,
): PrePlay {
  if (prePlay === "off" || prePlayDeadKey(way, place) != null) return "off";
  return prePlay === "search" && searchDeadKey(way, search) == null ? "search" : "on";
}

/** The plan `best` plays: one BEST step, made fresh, never stored. */
export const BEST_PLAN: readonly PlanNode[] = [{ kind: "best", id: "best-way" }];

/** The plan pre-play with the game's Auto plays:
 *  the battle starts with the Auto box off, the first turn of ours waits
 *  for the play-ahead's verdict, and this one step then turns the game's
 *  Auto on for the rest of the battle — which the play-ahead plays by the
 *  game's own Auto as well. Made fresh, never stored. */
export const AUTO_PLAN: readonly PlanNode[] = [{ kind: "auto", id: "auto-way", rest: true }];

/** How a team fights: the way, the super raid box, and pre-play. */
export type FightHow = { way: FightWay; superRaid: boolean; prePlay: PrePlay };

/**
 * HOW PRE-PLAY LOOKS FOR BETTER SKILL CASTS where the plan alone misses the
 * battle goal (`src/lineSearch.ts`): the battle plan's own settings, on its
 * "Better skill casts" tab (`TeamBattle.search` — one
 * home, read by every start that picks `search`; they rode the way before).
 * `turns`: how many of our turns before the miss may change,
 * 0 = it does not look. One setting, no clock:
 * a time limit meant more or less depending on how often the
 * goal judges in a battle and how fast the machine is; a reach in turns
 * does the same work every time.
 */
export type AheadSearch = {
  turns: number;
  /** The nearest turn back it tries: 1 = every turn
   *  up to `turns`; 8 with `turns` 12 tries 12 back to 8 back and leaves
   *  the 7 nearest the place as the plan plays them. 1 to `turns`. */
  from: number;
  /** NOT BEFORE TURN: where the pre-played battle
   *  misses the goal before this battle turn, it is retried at once with no
   *  search — a miss that early is one no skill cast saves. 0 = every miss
   *  is searched. Not read by `most` (the Clan Boss), which has no miss. */
  notBefore: number;
  /** STOP AT THE FIRST GOAL MET: at a point, the first move whose battle
   *  meets the goal is played, and the point's other moves are not tried
   *  for more damage. Absent = every move is tried, the most damage wins. */
  firstMet?: true;
  /** Never stored: a leg that judges its battles itself (the Clan Boss)
   *  looks for the most damage at every point in reach and plays the best
   *  moves found, rather than stopping at a goal met. */
  most?: true;
  /** The skills the search may NOT try, per team slot (the index in the
   *  fielded team, `FieldedTeam.slots`): absent = every skill of every
   *  champion may be tried, and a skill not listed (a new one) may too. A
   *  champion with every active skill listed is left alone: she plays by
   *  the battle plan only. Filters the tries, never the plan's own line. */
  skipSkills?: SkipSkills;
};

/** Skill type ids by team slot (`AheadSearch.skipSkills`). */
export type SkipSkills = Record<string, number[]>;

export const DEFAULT_AHEAD_SEARCH: AheadSearch = {
  turns: 12,
  from: 1,
  notBefore: 0,
};

/** A battle plan's search as it starts: 0 turns, it does not look:
 *  looking takes minutes, so it is asked for, never
 *  assumed. */
export const AHEAD_SEARCH_OFF: AheadSearch = { ...DEFAULT_AHEAD_SEARCH, turns: 0 };

/** The search a run with `how` plays `team` with: the battle plan's where
 *  the start picked `search` and it can look, else none (0 turns). The ONE
 *  reading — the run that searches and the card that lays out its rows
 *  must agree on whether it looks at all. */
export const searchOf = (
  how: Pick<FightHow, "way" | "prePlay">,
  team: Pick<FieldedTeam, "place" | "plan" | "search">,
): AheadSearch => (runPrePlay(how, team) === "search" ? team.search : AHEAD_SEARCH_OFF);

/** Auto from birth: a new team has no plan, and a
 *  team with no plan is the game's to play. */
export function newFightHow(): FightHow {
  return { way: "auto", superRaid: false, prePlay: "off" };
}

/** Whether the app drives the fight turn by turn (a plan, or the lone BEST step). */
export function wayDrives(way: FightWay): boolean {
  return way === "plan" || playsBest(way);
}

/** Whether a way needs the TEAM's battle plan — BEST brings its own. */
export function wayNeedsPlan(way: FightWay): boolean {
  return way === "plan";
}

/** The way a team is actually played: a way that needs a plan the team
 *  lacks is the game's to play, so it reads — and runs — as `auto`. */
export function wayPlayed(way: FightWay, hasPlan: boolean): FightWay {
  return wayNeedsPlan(way) && !hasPlan ? "auto" : way;
}

/** The way a run plays this team: the one it was started with, read
 *  through the plan it has (a plan-driven way without one is `auto`). */
export function effectiveWay(
  how: Pick<FightHow, "way">,
  team: Pick<FieldedTeam, "plan">,
): FightWay {
  return wayPlayed(how.way, team.plan.length > 0);
}

/** What a run with `how` pre-plays `team` with (`prePlayPlayed`): read
 *  through the way it is really played and the plan it has. */
export function runPrePlay(
  how: Pick<FightHow, "way" | "prePlay">,
  team: Pick<FieldedTeam, "place" | "plan" | "search">,
): PrePlay {
  const way = wayPlayed(how.way, team.plan.length > 0);
  return prePlayPlayed(how.prePlay, way, team.place, team.plan.length ? team.search : null);
}

/** Whether a run with `how` drives `team` turn by turn: a driving way, or
 *  the game's Auto with pre-play (`AUTO_PLAN`). */
export function runDrives(
  how: Pick<FightHow, "way" | "prePlay">,
  team: Pick<FieldedTeam, "place" | "plan" | "search">,
): boolean {
  return wayDrives(effectiveWay(how, team)) || runPrePlay(how, team) !== "off";
}

/** The team as a run with `how` drives it: the lone BEST step (`BEST_PLAN`)
 *  in place of its plan for Best move, the game's Auto after the verdict
 *  (`AUTO_PLAN`) for Auto battle with pre-play, else the team as it is. */
export function teamDrivenBy<T extends Pick<FieldedTeam, "place" | "plan" | "search">>(
  how: Pick<FightHow, "way" | "prePlay">,
  team: T,
): T {
  const way = effectiveWay(how, team);
  if (playsBest(way)) return { ...team, plan: [...BEST_PLAN] };
  if (way === "auto" && runPrePlay(how, team) !== "off") return { ...team, plan: [...AUTO_PLAN] };
  return team;
}

/** The game's own picker boxes a fight is played with — what the run applies.
 *  Auto-climb and background auto-climb are hidden for now and always OFF
 *  (a picker that offers the box gets it cleared).
 *  Auto with pre-play starts with the box OFF: the game's Auto must not
 *  play before the verdict (`AUTO_PLAN` turns it on). */
export function switchesOf(
  how: FightHow,
  team: Pick<FieldedTeam, "place" | "plan" | "search">,
): FightSwitches {
  const way = effectiveWay(how, team);
  const driven = way === "auto" && runPrePlay(how, team) !== "off";
  return switchesOfWay(driven ? "plan" : way, how.superRaid);
}

/** The picker's boxes for a way already decided. */
export function switchesOfWay(way: FightWay, superRaid: boolean): FightSwitches {
  return {
    quick: way === "quick",
    // Quick keeps auto ticked, as the game itself shows it (SSOT
    // `heroesSelection._quickNeedsAutoComment`).
    auto: way === "auto" || way === "quick",
    climb: false,
    background: false,
    superRaid,
  };
}

/** The picker's boxes read back as a way — the squad in the game has no
 *  plan, so neither box ticked is a battle played by hand. */
export function howOfSwitches(sw: FightSwitches): FightHow {
  return {
    way: sw.quick ? "quick" : sw.auto ? "auto" : "off",
    superRaid: sw.superRaid,
    prePlay: "off",
  };
}

/** The shape guard for a stored `how` — a missing or foreign value reads as
 *  a fresh team's, never as a crash. */
export function normalizeFightHow(v: unknown): FightHow {
  const h = v as Partial<FightHow> | null;
  if (!h || typeof h !== "object") return newFightHow();
  return {
    way: FIGHT_WAYS.includes(h.way as FightWay) ? (h.way as FightWay) : "auto",
    superRaid: h.superRaid === true,
    prePlay: prePlayValueOf(h.prePlay),
  };
}

/** A stored search setting, THE shape guard of `AheadSearch`; the shipped
 *  default for a value that is not one. The `{ minutes, reach }` it once was
 *  becomes this shape in the store (`migrations.rs`, step 27). A setting
 *  saved before `from` tried every turn up to `turns`: it
 *  reads 1, which still does. */
export function aheadSearchOf(raw: unknown): AheadSearch {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!(typeof o.turns === "number" && o.turns >= 0)) return DEFAULT_AHEAD_SEARCH;
  const turns = Math.floor(o.turns);
  return {
    turns,
    from: searchFromOf(o.from, turns),
    // Added later; a setting saved before searched every miss: 0.
    notBefore: notBeforeOf(o.notBefore),
    // Added later; absent = every move of the point is tried.
    ...(o.firstMet === true && { firstMet: true as const }),
    ...skipSkillsOf(o.skipSkills),
  };
}

/** A stored `skipSkills`, held to its shape: a slot key that is a whole
 *  number, skill ids that are numbers; an empty list or map is no key. */
function skipSkillsOf(raw: unknown): { skipSkills?: SkipSkills } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: SkipSkills = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^\d+$/.test(k) || !Array.isArray(v)) continue;
    const ids = [...new Set(v.filter((x): x is number => Number.isInteger(x)))];
    if (ids.length) out[k] = ids;
  }
  return Object.keys(out).length ? { skipSkills: out } : {};
}

/** A stored "not before turn": a whole turn, 0 (off) where it is none. */
export const notBeforeOf = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;

/** A `from` held to 1..`turns`: 1 where it is none. */
export const searchFromOf = (v: unknown, turns: number): number =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.min(Math.max(1, Math.floor(v)), Math.max(1, turns))
    : 1;

/**
 * WHERE a team fights — `FightPlace` is the wire type in `src/api.ts` (one
 * spelling for the runner, the config and every document), re-exported here
 * so the battle model reads as one module. A team is built for ONE place:
 * the place sets the field shape, the pool, the battle goal vocabulary and the
 * driver. Each clan boss is its own place rather than one bucket, because
 * each has its own transition (SSOT `clanBoss.bosses[].transition`).
 */
export type { FightPlace };

/** A stored place, shape-guarded: a value that is not a tagged object the
 *  model knows reads as Nowhere. This is a GUARD against junk, not a
 *  migration — a shape this model once wrote is turned into the current one
 *  by the store on open (docs/stored-data.md, "Legacy is resolved where data is READ"). */
export function normalizeFightPlace(v: unknown): FightPlace | null {
  if (v == null || typeof v !== "object") return null;
  const p = v as Partial<FightPlace> & { t?: unknown };
  switch (p.t) {
    case "arena":
      return {
        t: "arena",
        max_team_power: num((p as { max_team_power?: unknown }).max_team_power, null),
      };
    case "arena3x3":
      return { t: "arena3x3" };
    case "liveArena":
      return { t: "liveArena" };
    case "dungeon": {
      const q = p as Partial<Extract<FightPlace, { t: "dungeon" }>>;
      return {
        t: "dungeon",
        region: str(q.region),
        difficulty: str(q.difficulty),
        stage: num(q.stage, 1),
        stageId: num(q.stageId, null),
      };
    }
    case "clanBoss": {
      const q = p as Partial<Extract<FightPlace, { t: "clanBoss" }>>;
      return {
        t: "clanBoss",
        boss: str(q.boss) as ClanBossKey,
        difficulty: str(q.difficulty),
        stageId: num(q.stageId, null),
      };
    }
    case "doomTower": {
      const q = p as Partial<Extract<FightPlace, { t: "doomTower" }>>;
      return {
        t: "doomTower",
        difficulty: str(q.difficulty),
        floor: num(q.floor, 1),
        stageId: num(q.stageId, null),
      };
    }
    case "grimForest": {
      const q = p as Partial<Extract<FightPlace, { t: "grimForest" }>>;
      return {
        t: "grimForest",
        difficulty: str(q.difficulty),
        stage: num(q.stage, null),
        stageId: num(q.stageId, null),
      };
    }
    case "stageArea": {
      const q = p as Partial<Extract<FightPlace, { t: "stageArea" }>>;
      return {
        t: "stageArea",
        area: str(q.area),
        region: str(q.region),
        difficulty: str(q.difficulty),
        stage: num(q.stage, null),
        stageId: num(q.stageId, null),
      };
    }
    case "stage": {
      const q = p as Partial<Extract<FightPlace, { t: "stage" }>>;
      return {
        t: "stage",
        region: str(q.region),
        difficulty: str(q.difficulty),
        stage: num(q.stage, null),
        stageId: num(q.stageId, null),
      };
    }
    default:
      return null;
  }
}

/** The choices the Enemy row offers. The three arenas have no stages to
 *  pick, so they are named outright; everything the stage picker knows
 *  (dungeon, clan boss, tower, the forest) hides behind `misc`, which just
 *  opens it (the forest lost its own
 *  toggle: the picker reaches it, and one toggle fewer keeps the row on a
 *  line). */
// Tag team is no team's place: its legs field the
// teams placed at the arena, one per battle.
export const PLACE_KINDS = ["arena", "liveArena", "misc"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** Catalog KEYS, translated where the row renders (SSOT #3's module-table
 *  rule) — a target kind is still named once. */
export const PLACE_KIND_LABEL: Record<PlaceKind, I18nKey> = {
  arena: "fightPlace.kind.arena",
  liveArena: "fightPlace.kind.liveArena",
  misc: "fightPlace.kind.misc",
};

/** Which choice a target sits under — anything the picker places is `misc`. */
export function placeKindOf(target: FightPlace): PlaceKind {
  switch (target.t) {
    case "arena":
    case "liveArena":
      return target.t;
    // A Tag Team series' place: no team's, but an arena.
    case "arena3x3":
      return "arena";
    default:
      return "misc";
  }
}

/** The place a TEAM may be used at: a Tag Team series' place (a past
 *  fight saved as a team, a starred fight) becomes the arena — a Tag Team
 *  team is an arena team of four (store step 16). Every write of a team's
 *  place goes through here. */
export function teamPlaceOf(place: FightPlace | null): FightPlace | null {
  return place?.t === "arena3x3" ? newPlace("arena") : place;
}

/** A fresh place of an ARENA kind. `misc` has no fresh place — a stage is
 *  picked, never assumed, so the row opens the picker for it instead. */
export function newPlace(kind: Exclude<PlaceKind, "misc">): FightPlace {
  switch (kind) {
    case "arena":
      return { t: "arena", max_team_power: null };
    case "liveArena":
      return { t: "liveArena" };
  }
}

// A dungeon `FightPlace` carries the `navigation.dungeonRegions` KEY — our
// own spelling ("provingGrounds"), never a word a player has read. The stage
// corpus already holds the game's localized name for the same region, joined
// by RegionTypeId (the same join `dungeonRegionKey`/`regionOfDungeonKey`
// make). Read here rather than through optimizer/model, which imports this
// file — one corpus lookup is cheaper than a cycle.
//
// THE SAME PRECEDENCE `regionLabel` USES, though, and for the same reason: a
// region's corpus name is not always the name to show. A declared GROUP is one
// place with an element to pick, so its four members answer with the group's
// label (the Iron Twins keeps, which are four of these dungeons); and where
// the game gives a region no name of its own the SSOT overrides it. Reading
// `r.name` alone happens to agree today — and would silently disagree the
// moment either table gains a dungeon, which is exactly the split between
// "picking a place" and "seeing what a team fights" this map exists to close.
const REGION_LABEL_SURFACE = gameSurface.areas as {
  regionLabels: Record<string, string>;
  regionGroups?: Record<string, { label: string; regions: string[] }>;
};
const GROUP_LABEL_OF_REGION = new Map<string, string>(
  Object.values(REGION_LABEL_SURFACE.regionGroups ?? {}).flatMap((g) =>
    g.regions.map((r) => [r, g.label] as [string, string]),
  ),
);

const DUNGEON_REGION_NAME = new Map<string, string>(
  Object.entries(gameSurface.navigation.dungeonRegions as Record<string, number>).flatMap(
    ([navKey, id]) => {
      const region = (
        stageCorpus.regions as { id: number | null; key: string; name: string | null }[]
      ).find((r) => r.id === id);
      if (region == null) return [];
      const label =
        GROUP_LABEL_OF_REGION.get(region.key) ??
        REGION_LABEL_SURFACE.regionLabels[region.key] ??
        region.name;
      return label == null ? [] : [[navKey, label] as [string, string]];
    },
  ),
);

/** A dungeon region as the GAME names it. Falls back to our key, which is at
 *  least stable, for a region newer than this build's corpus. */
export function dungeonRegionLabel(navKey: string): string {
  return DUNGEON_REGION_NAME.get(navKey) ?? navKey;
}

/** The field a mode fills: rows × columns of champions. Tag team arena fields
 *  three teams of four; Hydra six; the arenas four; everything else five. */
export function fieldShape(place: FightPlace | null): { rows: number; cols: number } {
  // No place (a team that only plays somewhere): the common field of five.
  if (place == null) return { rows: 1, cols: 5 };
  switch (place.t) {
    case "arena3x3":
      return {
        rows: gameSurface.arena.boards.tagTeam.teamsPerBattle,
        cols: gameSurface.arena.teamSize,
      };
    case "arena":
      return { rows: 1, cols: gameSurface.arena.teamSize };
    case "clanBoss":
      return { rows: 1, cols: place.boss === "hydra" ? 6 : 5 };
    default:
      return { rows: 1, cols: 5 };
  }
}

/** How many champions the field holds in total (rows × columns). */
export function fieldSize(place: FightPlace | null): number {
  const { rows, cols } = fieldShape(place);
  return rows * cols;
}

/** A Grim Forest difficulty's pool (its two decks together), by ladder key. */
const FOREST_POOL: Readonly<Record<string, number>> = gameSurface.keyLegs.grimForest.pool;

/** How many champions a mode's POOL holds (live arena and Grim Forest bring
 *  a pool and pick from it at fight time); 0 = the mode has no pool. */
export function poolSize(place: FightPlace): number {
  switch (place.t) {
    case "liveArena":
      return MAX_BENCH;
    case "grimForest": {
      // By the difficulty's ladder key, the one spelling a stored place has
      // (store step 30 moved the lowercase ones over). Any other key is a
      // place no loader should have let through: say so, never guess a size.
      const size = FOREST_POOL[place.difficulty];
      if (size == null) throw new Error(`no Grim Forest pool for difficulty ${place.difficulty}`);
      return size;
    }
    default:
      return 0;
  }
}

/**
 * A TEAM's fight half, as stored on `Team.battle` (src/optimizer/model.ts):
 * where it fights, how the fight runs, the one battle plan, the battle goal (the
 * fight rules), and the live-arena extras. Who fights is the team's members
 * (`Team.order`), not stored here.
 */
export type TeamBattle = {
  /** Where this team plays (`FightPlace`) — where a routine or a key leg
   *  fields it, and what it is built against: the optimizer's enemy, the
   *  plan's preview, where Play opens (one place, not
   *  a second list). Null = NOWHERE: no routine fields it, and its battle
   *  plan is for a field of five. A fresh team plays nowhere until told
   *  otherwise. */
  place: FightPlace | null;
  swap_rules: SwapRule[];
  /** What the team does in a Live Arena draft: its
   *  draft calls, its ban order and its leader order. The pick order is the
   *  team's own member order. */
  live: LiveDraft;
  /** The ONE team plan: evaluated on every allied turn (module doc, rule 1). */
  plan: PlanNode[];
  /** The battle goal — this team's fight rules, inline and unnamed. */
  battleGoal: BattleRules;
  /** The team's NAMED conditions: a group given a
   *  name once and used anywhere in the plan and the battle goal as one line
   *  (`CondRef`). Per team — copied and exported with it. */
  named: NamedCond[];
  /** How pre-play looks for better skill casts with this plan — its
   *  "Better skill casts" tab: read by every start
   *  that picks "Find better skill casts". */
  search: AheadSearch;
};

/**
 * A team as the FIGHT sees it: the battle half plus the members resolved to
 * champions by kind — the shape the plan board, the rules board, the runner
 * and the Battle page were written against. Not stored anywhere: derived
 * from a `Team` by `fieldTeam` (src/teamFight.ts) and written back
 * through `battlePatchOf`. `id` is the team's id.
 */
export type FieldedTeam = Omit<TeamBattle, "place"> & {
  id: string;
  name: string;
  /** What the team is built against — the preview's and Play's place. Null
   *  for a team that only PLAYS somewhere (`plays`, an everywhere pool): it
   *  has a plan and a battle goal, but nothing for Play to open. A team that does
   *  neither has no fielded team at all (`fieldTeam` → null). */
  place: FightPlace | null;
  /** The fielded members, in field order (the first `fieldSize(place)` of
   *  the team). */
  slots: FieldSlot[];
  /** The members beyond the field — the pool a mode picks from. */
  bench: PoolChamp[];
  /** The members NOT ON THIS ACCOUNT (`Team.absent`), in team order: an
   *  imported team's plan still names them, so the kit rail shows them. They
   *  are never fielded. */
  absent: PoolChamp[];
};

/** Main-roster size: the widest team any mode fields (Hydra). Other modes
 *  take the first five; the editor says so rather than refusing a sixth. */
export const MAX_SLOTS = 6;
/** How many champions a bench holds — live arena's pick phase submits the
 *  bench, and 40 covers a full season roster. */
export const MAX_BENCH = 40;
/** A standard champion's active kit is A1..A4 — the slot spread the condition
 *  chooser offers while a kit is uncaptured. A Mythical's merged two-form kit
 *  can exceed it (the real lengths win over the floor). */
export const STANDARD_KIT_SLOTS = 4;

/** The evaluator's (and the board's) view of a team's plan — carved out so
 *  the runner and the battle board can carry it without the whole team.
 *  `named` is what its `CondRef` lines stand for; absent = none. */
/** `aim`: what a BEST step aims for where it leaves it to the place, as
 *  the team's battle goal reads (`goalAimOf`); absent = the place's. */
export type TeamPlan = {
  nodes: PlanNode[];
  named: readonly NamedCond[];
  aim?: "damage" | "trials";
};

export function teamPlanOf(
  l: Pick<FieldedTeam, "plan" | "named"> & Partial<Pick<FieldedTeam, "battleGoal">>,
): TeamPlan {
  const aim = l.battleGoal ? goalAimOf(l.battleGoal, l.named) : null;
  return { nodes: l.plan, named: l.named, ...(aim ? { aim } : {}) };
}

/** What a battle goal is after: the Chimera's trials
 *  when a rule of it, or a named line it calls, reads a trial; the damage
 *  when one reads the damage dealt; else null, and the place decides. */
export function goalAimOf(
  goal: BattleRules,
  named: readonly NamedCond[],
): "damage" | "trials" | null {
  const reads = liveConds([...goal.during, ...goal.atEnd], named).map((c) => c.metric.m);
  if (reads.some((m) => m === "trialsDone" || m === "trial")) return "trials";
  if (reads.includes("damageDealt")) return "damage";
  return null;
}

/** Every line of `rules` that is switched on, read through the
 *  named conditions they call (each once, at any depth). */
function liveConds(rules: readonly FightRule[], named: readonly NamedCond[]): Cond[] {
  const byId = new Map(named.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const out: Cond[] = [];
  const walk = (term: CondTerm) => {
    if (term.off) return;
    if (term.t === "cond") out.push(term);
    else if (term.t === "group") term.terms.forEach(walk);
    else {
      const n = byId.get(term.ref);
      if (n && !seen.has(n.id)) {
        seen.add(n.id);
        walk(n.cond);
      }
    }
  };
  for (const r of rules) if (!r.off) walk(r.cond);
  return out;
}

/** A team's battle goal as a play-ahead judges it: its rules, and the named
 *  conditions their lines stand for — with or without a plan playing. */
export type BattleGoal = Pick<TeamBattle, "battleGoal" | "named">;

/** Every team of the account as teams — what the "Copy … from team…"
 *  chips choose from. A view, built by `teamsAsPlansDoc` (src/teamFight.ts). */
export type PlansDoc = { fieldedTeams: FieldedTeam[] };

/** This team's fight rules: DURING the fight (checked after every turn of
 *  ours) a satisfied rule gives up; AT THE END the result screen gets one
 *  answer (`atEndVerdict`): the first rule that holds, else `otherwise`,
 *  within the retry budget. The budget is the ONE retry setting (the queue
 *  runner reads it too): `max` null = unlimited, the default; `then` says
 *  what happens once it is spent. */
export type BattleRules = {
  during: FightRule[];
  atEnd: FightRule[];
  /** The answer for a result no at-end rule matched — read only while the
   *  lane has a rule that counts (`atEndSpeaks`). A pick:
   *  a fixed accept turned "90 bn or more → stop" into "accept anything
   *  less". A battle goal saved before it is given "stop, don't accept" by its
   *  loader (`src-tauri/src/migrations.rs`, `otherwise_becomes_stop`); a new
   *  one starts at accept. */
  otherwise: AtEndVerdict;
  retry: RetryBudget;
};

/** The three answers a result screen gets (docs/battle-runs.md): the game
 *  counts it; the same battle again; or left on screen, uncounted, and the
 *  Play ends. */
export const AT_END_VERDICTS = ["retry", "accept", "stopQueue"] as const;
export type AtEndVerdict = (typeof AT_END_VERDICTS)[number];

export type RetryThen = "accept" | "stopQueue";

/** "retry at most `max` times · then `then`" — `max` counts RETRIES, so a
 *  battle gets `max` + 1 tries; null = unlimited. */
export type RetryBudget = { max: number | null; then: RetryThen };

/** No retry at all, and the result kept — a battle whose retries are its
 *  caller's (an arena leg picks again itself). */
export const NO_RETRY: RetryBudget = { max: 0, then: "accept" };

/** `team` with no at-end rule and no retry (`NO_RETRY`): its caller judges
 *  the result and retries itself. Its give-up rules still play. */
export function withoutRetries<T extends Pick<TeamBattle, "battleGoal">>(team: T): T {
  return { ...team, battleGoal: { ...team.battleGoal, atEnd: [], retry: NO_RETRY } };
}

/** `team` with one more give-up: once our team has dealt `damage`, the
 *  battle has nothing left to win (a Golden Goblin's top tier). */
export function givingUpAtDamage<T extends Pick<TeamBattle, "battleGoal">>(
  team: T,
  damage: number,
): T {
  const cond: Cond = {
    t: "cond",
    id: uid(),
    subject: { s: "team" },
    metric: { m: "damageDealt" },
    cmp: "gte",
    value: { v: "lit", n: damage },
  };
  const rule: FightRule = { id: uid(), cond: groupOf([cond]), action: { a: "giveUp" } };
  return { ...team, battleGoal: { ...team.battleGoal, during: [...team.battleGoal.during, rule] } };
}

export function emptyBattleRules(): BattleRules {
  return {
    during: [],
    atEnd: [],
    otherwise: "accept",
    retry: { max: null, then: "accept" },
  };
}

function normalizeBattleRules(r: BattleRules): BattleRules {
  const retry = r.retry && typeof r.retry === "object" ? r.retry : emptyBattleRules().retry;
  return {
    during: Array.isArray(r.during) ? r.during : [],
    atEnd: Array.isArray(r.atEnd) ? r.atEnd : [],
    otherwise: r.otherwise === "retry" || r.otherwise === "stopQueue" ? r.otherwise : "accept",
    retry: {
      max: typeof retry.max === "number" && retry.max >= 0 ? retry.max : null,
      then: retry.then === "stopQueue" ? "stopQueue" : "accept",
    },
  };
}

/** One line of a Live Arena draft call's condition. Champions are named by
 *  their grade-free type id (theirs may be one the account does not own), a
 *  LIST of them: "they picked" holds when they picked any of them, and NOT
 *  when they picked none. */
export type LiveLine =
  | { k: "theyPicked"; champs: ChampRef[]; not: boolean }
  | { k: "wePicked"; champs: ChampRef[]; not: boolean }
  /** Their ban took one of these of ours out; known from the ban on. */
  | { k: "theyBanned"; champs: ChampRef[]; not: boolean }
  /** We pick first; `not` = they do. */
  | { k: "weFirst"; not: boolean }
  /** Their Live Arena points against `value`. */
  | { k: "theirPoints"; cmp: "gt" | "lt"; value: number }
  /** Which of our five picks this is (1–5); holds only while we pick. */
  | { k: "pickNo"; cmp: "gt" | "lt" | "eq"; value: number };
export type LiveLineKind = LiveLine["k"];

/** The draft phase a call acts in, and what it does there. */
export type DraftAct = "pick" | "ban" | "lead";

/** A DRAFT CALL: IF its lines hold (all of them, or any) THEN, in its own
 *  phase, the first of `champs` that can be is picked (ours), banned
 *  (theirs) or made leader (ours), before that phase's order. A call with
 *  no line never fires. */
export type DraftCall = {
  id: string;
  op: "and" | "or";
  lines: LiveLine[];
  then: DraftAct;
  champs: ChampRef[];
};

export type LiveDraft = {
  calls: DraftCall[];
  /** Their champions to ban, the first of these they picked first. */
  bans: { type_id: number; name: string }[];
  /** Our champions to lead — the team's MEMBERS (hero ids), the first one
   *  still in play. A copy, not a kind: two copies
   *  can differ in blessing, relic and masteries. */
  leaderIds: number[];
  /** The team's roles: its members sorted by what they do
   *  (src/liveRoles.ts). */
  roles: LiveRole[];
  /** How many of each role the draft picks, top first. */
  picks: PickLine[];
  /** How the roles share the places: "top" fills the top role's count
   *  first; "each" gives every role one before any role a second. */
  fill: PickFill;
};

export type PickFill = "top" | "each";

/** A stored fill in its live shape: anything but "each" is "top". */
export const pickFillOf = (v: unknown): PickFill => (v === "each" ? "each" : "top");

/** One role of a Live Arena team: some of its members (hero ids, most
 *  wanted first). */
export type LiveRole = { id: string; name: string; champs: number[] };

/** One line of a pick order — a Grim Forest step's (roles of
 *  `Teams.forest`) or a Live Arena team's (its own roles): up to `count`
 *  champions of role `roleId`. */
export type PickLine = {
  roleId: string;
  count: number;
  /** A Grim Forest line only: a draw holding fewer of
   *  the role than `count` leaves the boss for a later draw. Absent = a wish. */
  must?: boolean;
};

/** The most of one role a pick line asks for: a whole field. */
export const PICK_MAX_COUNT = fieldSize(null);

export function newLiveDraft(): LiveDraft {
  return { calls: [], bans: [], leaderIds: [], roles: [], picks: [], fill: "top" };
}

/** A stored pick order in its live shape: lines with a role, each role
 *  once, and a count of 0..`PICK_MAX_COUNT`. */
export function picksOf(v: unknown): PickLine[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  return v.flatMap((x) => {
    const r = (x ?? {}) as { roleId?: unknown; count?: unknown; must?: unknown };
    const n = typeof r.count === "number" && Number.isFinite(r.count) ? Math.round(r.count) : 0;
    // A line at 0 takes nobody but keeps its role's place in the order
    // (every role is listed). A role named twice
    // keeps its first line: the order lists it once.
    if (typeof r.roleId !== "string" || r.roleId === "" || n < 0 || seen.has(r.roleId)) return [];
    seen.add(r.roleId);
    const line: PickLine = { roleId: r.roleId, count: Math.min(PICK_MAX_COUNT, n) };
    return [r.must === true ? { ...line, must: true } : line];
  });
}

/** The pick order as its editor shows it: EVERY role, the stored lines
 *  whose role still stands first, a role not in them yet at the end with 0
 *  (it takes nobody). */
export function pickLines(
  picks: readonly PickLine[],
  roles: readonly { id: string }[],
): PickLine[] {
  const kept = picks.filter((x) => roles.some((r) => r.id === x.roleId));
  return [
    ...kept,
    ...roles
      .filter((r) => !kept.some((x) => x.roleId === r.id))
      .map((r) => ({ roleId: r.id, count: 0 })),
  ];
}

/** A stored role list as the model knows it: ids unique, each champion once
 *  per role (one may stand in several roles). */
function normalizeLiveRoles(v: unknown): LiveRole[] {
  const seen = new Set<string>();
  return arr(v).flatMap((x): LiveRole[] => {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.id !== "string" || seen.has(o.id)) return [];
    seen.add(o.id);
    const champs = [...new Set(nums(o.champs))];
    return [{ id: o.id, name: typeof o.name === "string" ? o.name : "", champs }];
  });
}

export function newLiveLine(k: LiveLineKind): LiveLine {
  switch (k) {
    case "theyPicked":
    case "wePicked":
    case "theyBanned":
      return { k, champs: [], not: false };
    case "weFirst":
      return { k, not: false };
    case "theirPoints":
      return { k, cmp: "gt", value: 9000 };
    case "pickNo":
      return { k, cmp: "eq", value: 1 };
  }
}

/** A new call: one line, nobody named yet. */
export function newDraftCall(id: string, then: DraftAct = "pick"): DraftCall {
  return {
    id,
    op: "and",
    lines: [newLiveLine("theyPicked")],
    then,
    champs: [],
  };
}

/** Which side a line's or a THEN's champions are on. */
export function draftSide(of: LiveLineKind | DraftAct): "ally" | "enemy" {
  return of === "theyPicked" || of === "ban" ? "enemy" : "ally";
}

/** The most units or copies a stored plan may name: far above any side, and
 *  small enough to list, which the menus do up to the stored number. */
const MOST_NAMED = 99;

/** Whether a stored `nth` can be a copy's place in a team. */
const isCopyPlace = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MOST_NAMED;

/** A stored "at least n": below one it would hold with nobody meeting it. */
const atLeastOf = (n: unknown): number =>
  typeof n === "number" && Number.isFinite(n)
    ? Math.min(MOST_NAMED, Math.max(1, Math.floor(n)))
    : 1;

/** A stored champion list: refs with a type id, the rest falls away. */
function champRefs(v: unknown): ChampRef[] {
  return arr(v).flatMap((c) => {
    const o = (c ?? {}) as Record<string, unknown>;
    if (typeof o.type_id !== "number") return [];
    const ref: ChampRef = {
      type_id: o.type_id,
      name: typeof o.name === "string" ? o.name : "",
    };
    return isCopyPlace(o.nth) ? [{ ...ref, nth: o.nth }] : [ref];
  });
}

export function normalizeLiveLine(v: unknown): LiveLine | null {
  const x = (v ?? {}) as Record<string, unknown>;
  const not = x.not === true;
  switch (x.k) {
    case "theyPicked":
    case "wePicked":
    case "theyBanned":
      return { k: x.k, champs: champRefs(x.champs), not };
    case "weFirst":
      return { k: "weFirst", not };
    case "theirPoints":
      return {
        k: "theirPoints",
        cmp: x.cmp === "lt" ? "lt" : "gt",
        value: num(x.value, 0),
      };
    case "pickNo":
      return {
        k: "pickNo",
        cmp: x.cmp === "gt" || x.cmp === "lt" ? x.cmp : "eq",
        value: num(x.value, 1),
      };
    default:
      return null;
  }
}

export const draftAct = (v: unknown): DraftAct => (v === "ban" || v === "lead" ? v : "pick");

/** The shape guard for `TeamBattle.live`: a broken line or call falls away. */
export function normalizeLiveDraft(v: unknown): LiveDraft {
  const x = (v ?? {}) as Record<string, unknown>;
  return {
    calls: arr(x.calls).flatMap((a): DraftCall[] => {
      const o = (a ?? {}) as Record<string, unknown>;
      return typeof o.id === "string"
        ? [
            {
              id: o.id,
              op: o.op === "or" ? "or" : "and",
              lines: arr(o.lines).flatMap((l) => normalizeLiveLine(l) ?? []),
              then: draftAct(o.then),
              champs: champRefs(o.champs),
            },
          ]
        : [];
    }),
    bans: champRefs(x.bans),
    leaderIds: nums(x.leaderIds),
    roles: normalizeLiveRoles(x.roles),
    picks: picksOf(x.picks),
    fill: pickFillOf(x.fill),
  };
}

/** Where a champion lands on a Live Arena draft: a call's line or its THEN,
 *  the ban order, the leader order. */
export type LiveDropAt =
  | { zone: "liveLine"; callId: string; line: number }
  | { zone: "liveThen"; callId: string }
  | { zone: "liveBans" }
  | { zone: "liveLeaders" };

/** `champs` with `c` at the end, unless a grade of her is in it already. */
export const withRef = (champs: ChampRef[], c: ChampRef) =>
  champs.some((x) => sameChamp(x.type_id, c.type_id)) ? champs : [...champs, c];

/** A list after the champion dialog's Apply: who stays keeps their place,
 *  who is new joins the end grade-free, each once. */
export function withPicked(champs: ChampRef[], picked: ChampRef[]): ChampRef[] {
  const kept = champs.filter((c) => picked.some((p) => sameChamp(p.type_id, c.type_id)));
  return picked.reduce(
    (out, p) => withRef(out, { type_id: baseTypeId(p.type_id), name: p.name }),
    kept,
  );
}

/** A champion put onto the draft — dragged from the Field or the Pool, or
 *  banned from a face elsewhere. `heroId` is ours when she is a member
 *  (null for theirs); `type_id` is stored grade-free, whatever grade it
 *  comes in. She joins the end of a line's or a THEN's list; a line that
 *  names no champions becomes "we picked" her. A THEN that picks or leads
 *  takes only a member. Each list takes a champion once, by her grade-free
 *  type. */
export function liveWithChamp(
  live: LiveDraft,
  at: LiveDropAt,
  champ: { heroId: number | null; type_id: number; name: string },
): LiveDraft {
  const { name } = champ;
  const type_id = baseTypeId(champ.type_id);
  const ref: ChampRef = { type_id, name };
  const call = (id: string, f: (a: DraftCall) => DraftCall) => ({
    ...live,
    calls: live.calls.map((a) => (a.id === id ? f(a) : a)),
  });
  switch (at.zone) {
    case "liveLine":
      return call(at.callId, (a) => ({
        ...a,
        lines: a.lines.map((l, i): LiveLine => {
          if (i !== at.line) return l;
          if ("champs" in l) return { ...l, champs: withRef(l.champs, ref) };
          return { k: "wePicked", champs: [ref], not: false };
        }),
      }));
    case "liveThen":
      return call(at.callId, (a) =>
        a.then !== "ban" && champ.heroId == null ? a : { ...a, champs: withRef(a.champs, ref) },
      );
    case "liveBans":
      // Grade-free: a ban dragged from our Field and one from an enemy face
      // name one champion.
      return { ...live, bans: withRef(live.bans, ref) };
    case "liveLeaders":
      return champ.heroId == null || live.leaderIds.includes(champ.heroId)
        ? live
        : { ...live, leaderIds: [...live.leaderIds, champ.heroId] };
  }
}

/** A call moved to stand before the one at `to` (the list's length = the
 *  end) — the Skill priorities board's drop between two rows. */
export function liveMoveCall(live: LiveDraft, id: string, to: number): LiveDraft {
  const from = live.calls.findIndex((a) => a.id === id);
  // The gaps either side of it are where it already stands.
  if (from < 0 || to === from || to === from + 1) return live;
  const next = [...live.calls];
  const [moved] = next.splice(from, 1);
  next.splice(to > from ? to - 1 : to, 0, moved);
  return { ...live, calls: next };
}
/** The doc round-trips through Rust as an opaque JSON value. Every stored
 *  battle half is rebuilt from exactly the fields the model knows, missing
 *  ones default, and anything a foreign doc carried beyond the model falls
 *  away on the next save. A field the model USED to know is migrated by the
 *  document's loader before it gets here (`src-tauri/src/migrations.rs`;
 *  docs/stored-data.md, "Legacy is resolved where data is READ"). The one promise is
 *  that loading never crashes. */
export function newTeamBattle(): TeamBattle {
  return {
    place: null,
    swap_rules: [],
    live: newLiveDraft(),
    plan: [],
    battleGoal: emptyBattleRules(),
    named: [],
    search: AHEAD_SEARCH_OFF,
  };
}

/** The shape guard every stored battle half passes on decode — a field a
 *  document lacks reads as fresh, never as a crash. A GUARD against junk,
 *  not a migration: a shape this model once wrote is turned into the live
 *  one by the document's loader — the store on open, the team file on
 *  import (`src-tauri/src/migrations.rs`) — so this knows ONE shape. */
export function normalizeTeamBattle(v: unknown): TeamBattle {
  const b = v as Partial<TeamBattle> | null;
  if (!b || typeof b !== "object") return newTeamBattle();
  return {
    place: normalizeFightPlace(b.place),
    swap_rules: Array.isArray(b.swap_rules) ? guardSubjects(b.swap_rules) : [],
    live: normalizeLiveDraft(b.live),
    plan: Array.isArray(b.plan) ? guardSubjects(sanitizeNodes(b.plan)) : [],
    battleGoal:
      b.battleGoal && typeof b.battleGoal === "object"
        ? guardSubjects(normalizeBattleRules(b.battleGoal))
        : emptyBattleRules(),
    named: Array.isArray(b.named) ? guardSubjects(b.named.filter(isNamedCond)) : [],
    // Added later; a plan saved before does not look (0 turns).
    search: b.search == null ? AHEAD_SEARCH_OFF : aheadSearchOf(b.search),
  };
}

/** Every condition subject `{ s: "ally" | "enemy", pick }` at any depth,
 *  shape-guarded: a pick this build does not know — a newer build's, an
 *  agent's typo — reads as "at least 1", the pick a fresh line starts from,
 *  and a known one with a junk parameter takes its nearest legal value.
 *  Conditions are read in many nests (lines, targets' IFs, compared values,
 *  named conditions, the goal), so the walk finds subjects by SHAPE: the
 *  evaluator and the chips then never meet a pick they cannot read. */
function guardSubjects<T>(v: T): T {
  if (Array.isArray(v)) return v.map(guardSubjects) as T;
  if (v == null || typeof v !== "object") return v;
  const o: Record<string, unknown> = Object.fromEntries(
    Object.entries(v).map(([k, x]) => [k, guardSubjects(x)]),
  );
  if ((o.s === "ally" || o.s === "enemy") && "pick" in o) o.pick = guardPick(o.pick);
  if (o.t === "group" && "count" in o) o.count = guardCount(o.count);
  // A place no team has: any copy.
  if (typeof o.type_id === "number" && "nth" in o && !isCopyPlace(o.nth)) delete o.nth;
  return o as T;
}

/** A counting group stays one: dropping a junk `count` would leave its lines
 *  asking about nobody. */
function guardCount(raw: unknown): UnitCount {
  const c = (raw ?? {}) as Record<string, unknown>;
  return { side: c.side === "ally" ? "ally" : "enemy", n: atLeastOf(c.n) };
}

function guardPick(raw: unknown): UnitPick {
  const p = (raw ?? {}) as Record<string, unknown>;
  switch (p.p) {
    case "all":
      return { p: "all" };
    case "atLeast":
      return { p: "atLeast", n: atLeastOf(p.n) };
    case "ranked": {
      const by = p.by as Partial<RankReading> | null | undefined;
      const legal =
        by != null &&
        (by.dir === "lowest" || by.dir === "highest") &&
        by.metric != null &&
        typeof by.metric === "object";
      return { p: "ranked", by: legal ? (by as RankReading) : LOWEST_HP };
    }
    case "champ":
      return typeof p.type_id === "number"
        ? (p as Extract<UnitPick, { p: "champ" }>)
        : { p: "champ", type_id: 0, name: "" };
    default:
      return AT_LEAST_ONE;
  }
}

function isGroup(v: unknown): v is CondGroup {
  const g = v as Partial<CondGroup> | null;
  return g != null && typeof g === "object" && g.t === "group" && Array.isArray(g.terms);
}

/** One stored condition term (a line, a group or a named line), shape-
 *  guarded as a team's are: null for anything else. A group reads only
 *  when every term in it does — one dropped term would change what it says. */
export function guardCondTerm(v: unknown): CondTerm | null {
  const x = v as Partial<CondTerm> | null;
  if (x == null || typeof x !== "object" || typeof x.id !== "string") return null;
  if (isGroup(x)) return x.terms.every((y) => guardCondTerm(y) != null) ? guardSubjects(x) : null;
  if (x.t === "cond") {
    const c = x as Partial<Cond>;
    if (c.subject && c.metric && typeof c.cmp === "string" && c.value)
      return guardSubjects(c as Cond);
    return null;
  }
  if (x.t === "ref" && typeof (x as Partial<CondRef>).ref === "string") return x as CondRef;
  return null;
}

function isNamedCond(v: unknown): v is NamedCond {
  const n = v as Partial<NamedCond> | null;
  return n != null && typeof n.id === "string" && typeof n.name === "string" && isGroup(n.cond);
}

/** A skill priority's own lines, shape-guarded: a line without its groups falls away,
 *  and a skill priority left with none carries no `lines` key. */
function sanitizeLines(raw: unknown): { lines?: SkillPriorityLine[] } {
  if (!Array.isArray(raw)) return {};
  const lines = raw
    .filter(
      (l): l is SkillPriorityLine =>
        l != null &&
        typeof l.id === "string" &&
        ((l.t === "when" && isGroup(l.cond)) ||
          (l.t === "in" && isGroup(l.phase) && isGroup(l.only))),
    )
    // A note that is not words is no note.
    .map((l) => withNote(l, typeof l.note === "string" ? l.note : ""));
  return lines.length ? { lines } : {};
}

/** A target, shape-guarded: none is the game's own pick; a `where` keeps
 *  only a `cond` that is a group and a `by` that is an object (a ranking
 *  read with `in`, which throws on anything else). */
function sanitizeTarget(raw: TargetPolicy | undefined): TargetPolicy {
  if (!raw) return { t: "gameDefault" };
  if (
    (raw.t === "champ" || raw.t === "allyChamp" || raw.t === "deadChamp") &&
    !Array.isArray(raw.order)
  )
    return { t: raw.t, order: [] };
  if (raw.t !== "where") return raw;
  const { cond, by, ...rest } = raw;
  return {
    ...rest,
    ...(isGroup(cond) && { cond }),
    ...(by && typeof by === "object" && { by }),
  };
}

function sanitizeNodes(nodes: unknown[]): PlanNode[] {
  return (nodes ?? []).flatMap((raw): PlanNode[] => {
    const n = raw as PlanNode & { target?: TargetPolicy; lines?: unknown };
    if (n.kind === "a1")
      return [
        withOff<PlanNode>(
          {
            kind: "a1",
            id: n.id,
            target: sanitizeTarget(n.target),
            ...sanitizeLines(n.lines),
          },
          n.off === true,
        ),
      ];
    if (n.kind === "if")
      return [{ ...n, then: sanitizeNodes(n.then), else: sanitizeNodes(n.else) }];
    if (n.kind === "cast") {
      if (!n.champ) return [];
      const { lines: _raw, ...rest } = n;
      return [{ ...rest, target: sanitizeTarget(n.target), ...sanitizeLines(n.lines) }];
    }
    if (n.kind === "auto" || n.kind === "best") {
      const { lines: _raw, ...rest } = n;
      return [{ ...rest, ...sanitizeLines(n.lines) }];
    }
    return [n];
  });
}

/** Fresh ids for a whole condition group — THE id-refresh recursion, shared by
 *  every paste/fold path (plan IFs, fight rules, swap rules alike): ids are
 *  unique within one tree, and a source may land in the same tree twice.
 *  Generic over the two isomorphic group shapes (`CondGroup` / `PreGroup`). */
export function freshGroupIds<G extends CondGroup | PreGroup>(g: G): G {
  return {
    ...g,
    id: uid(),
    terms: (g.terms as (CondTerm | PreTerm)[]).map((t) =>
      t.t === "group" ? freshGroupIds(t) : { ...t, id: uid() },
    ),
  } as G;
}

/** `freshGroupIds` for a single term (a pasted condition chip). */
export function freshTermIds(t: CondTerm): CondTerm {
  return t.t === "group" ? freshGroupIds(t) : { ...t, id: uid() };
}

/** Fresh node/condition ids for a pasted or folded-in fragment — ids are
 *  unique within one tree, and a source may land in the same tree twice. */
export function reassignIds(nodes: PlanNode[]): PlanNode[] {
  return nodes.map((n) =>
    n.kind === "if"
      ? {
          ...n,
          id: uid(),
          cond: freshGroupIds(n.cond),
          then: reassignIds(n.then),
          else: reassignIds(n.else),
        }
      : isLineSkillPriority(n)
        ? mapTargetCond(
            { ...n, id: uid(), ...(n.lines && { lines: n.lines.map(freshLineIds) }) },
            freshGroupIds,
          )
        : { ...n, id: uid() },
  );
}

/** `freshGroupIds` for a skill priority's own line. */
export function freshLineIds(l: SkillPriorityLine): SkillPriorityLine {
  return l.t === "when"
    ? { ...l, id: uid(), cond: freshGroupIds(l.cond) }
    : {
        ...l,
        id: uid(),
        phase: freshGroupIds(l.phase),
        only: freshGroupIds(l.only),
      };
}

// ------------------------------- plan language ------------------------------

export type UnitPick =
  | { p: "all" }
  /** The ONE living unit of the side that ranks first by a reading — the
   *  same ranking a target's "lowest · HP %" is (`TargetRank`). */
  | { p: "ranked"; by: RankReading }
  /** At least `n` of the side's units meet the line, each on its own:
   *  "at least 2 enemies · unprotected buffs ≥ 2". n = 1 is "any of them". */
  | { p: "atLeast"; n: number }
  /** `nth` tells two copies of one champion apart (1-based, in slot order);
   *  absent = the first one. */
  | { p: "champ"; type_id: number; name: string; nth?: number };

export type SubjectRef =
  | { s: "self" }
  | { s: "ally"; pick: UnitPick }
  | { s: "enemy"; pick: UnitPick }
  /** A whole side (fight rules): count / sum metrics over every unit of it,
   *  dead ones included. */
  | { s: "team" }
  | { s: "enemies" }
  | { s: "battle" }
  /** Reference values only: the unit the condition's subject bound. */
  | { s: "same" }
  /** The unit a `where` target is weighing (`EvalInput.it`). Anywhere
   *  else nobody is being weighed, and a line about "it" does not hold. */
  | { s: "it" }
  /** The unit a COUNTING group is on (`CondGroup.count`,
   *  `EvalInput.counted`). Its own word beside "it", so a count inside a
   *  target's IF can speak of both. In no such group it does not hold. */
  | { s: "counted" };

/** Whether `s` is a whole side, whose metrics count or sum over its units.
 *  "battle" is neither a side nor a unit; callers that need "one unit"
 *  rule it out themselves. */
export function wholeSide(s: SubjectRef): s is { s: "team" } | { s: "enemies" } {
  return s.s === "team" || s.s === "enemies";
}

/** Which effects an effect metric counts, by the game's PROTECTION (SSOT
 *  `battle.effect._protectionComment`), judged from OUR side: `open` = ours
 *  to take off (not protected, or protected only from the side that did
 *  not place it — and that is us), `protected` = the rest. Absent = all. */
export type Protected = "open" | "protected";

/** `ProtectionMode` value 1: neither side takes the effect off. */
export const PROTECTED_FULLY = gameSurface.battle.effect.protectionModes[1];

/** Whether OUR side can take `e` off the unit holding it. A protection "from
 *  enemies" guards the effect against the side that did not place it; who
 *  placed it is read off its category (a buff by the holder's side, a debuff
 *  by the other), which a converted or transferred effect can belie. Null
 *  where that cannot be told: protected from enemies, but neither a buff nor
 *  a debuff (neutral, or a family the SSOT does not know). */
export function weCanTakeOff(
  e: { category: string | null; protection?: { mode: string } | null },
  holderIsOurs: boolean,
): boolean | null {
  if (!e.protection) return true;
  if (e.protection.mode === PROTECTED_FULLY) return false;
  if (e.category !== CATEGORIES.buff && e.category !== CATEGORIES.debuff) return null;
  return (e.category === CATEGORIES.buff) === holderIsOurs;
}

/** The effects of `u` a metric's `prot` filter keeps; one `weCanTakeOff`
 *  cannot judge is in neither. */
function protKept<E extends { category: string | null; protection?: { mode: string } | null }>(
  effects: E[],
  prot: Protected,
  holderIsOurs: boolean,
): E[] {
  return effects.filter((e) => weCanTakeOff(e, holderIsOurs) === (prot === "open"));
}

export type MetricRef =
  | { m: "stat"; stat: string }
  | { m: "hp" }
  | { m: "hpPct" }
  /** What is left of the max HP from before anything destroyed it, in
   *  percent (100 = nothing destroyed). */
  | { m: "maxHpPct" }
  /** Her shields as a share of her max HP, in percent: the bar's second
   *  part against a full first one. */
  | { m: "shieldPct" }
  | { m: "ehp" }
  | { m: "shield" }
  /** The HP ceiling the game shows: the Health stat (Increase Max HP
   *  included) less what Destroy Max HP took. The stat itself, before
   *  that, is `{ m: "stat", stat: <Health> }` — "full max HP". */
  | { m: "maxHp" }
  | { m: "tmPct" }
  /** Max remaining turns among the unit's effects of this kind (0 = absent).
   *  `tier` = one EffectType id of the family (its weak or strong tier);
   *  absent = any tier. */
  | { m: "effectTurns"; kind: string; tier?: number; prot?: Protected }
  /** The remaining turns of EVERY effect of this kind on the unit, added up
   *  — three poisons with 2, 2 and 1 turns left read 5, where `effectTurns`
   *  reads the longest (2). A permanent effect (no turns to run down) adds
   *  nothing. A side subject adds up across its units. */
  | { m: "effectTurnsSum"; kind: string; tier?: number; prot?: Protected }
  /** HOW MANY effects of this kind are on the unit now. A poison or a bomb is
   *  placed once per cast and they stack, so "three poisons on the boss" is a
   *  count, where `effect` only says one is there. A side subject counts
   *  across its units. `tier` as in `effectTurns`. */
  | { m: "effectCount"; kind: string; tier?: number; prot?: Protected }
  /** How many buffs / debuffs the unit carries. `kinds` counts each KIND
   *  once — two Poisons are one — where absent counts every copy. */
  | { m: "buffCount"; prot?: Protected; kinds?: true }
  | { m: "debuffCount"; prot?: Protected; kinds?: true }
  /** 1 when the ACTING champion is this one (and this copy, when `nth`
   *  binds one) — "self is Kael (2nd)": the per-champion branch guard. */
  | { m: "acting"; type_id: number; name: string; nth?: number }
  /** Skill metrics read the ACTING champion's kit (index = kit order). */
  | { m: "skillReady"; skill: number }
  | { m: "skillCooldown"; skill: number }
  /** 1 while kit skill n is LOCKED (the game's own disabled flag) — the
   *  same flag `skillReady` folds into "not ready", on its own axis so "the
   *  Scorch is unlocked" can be said apart from "off cooldown". */
  | { m: "skillLocked"; skill: number }
  /** How many times the plan cast kit skill n for the subject this fight —
   *  "= 0" is "not yet", which is what makes a skill a one-off, or the opener
   *  of a window when `since` starts the count where the window starts (a
   *  round, or a stretch of the boss's turns where a fight has no rounds).
   *  Absent `since` = the whole fight. Only the plan's own casts count: a
   *  turn handed to the game's Auto casts a skill nobody is told about. */
  | { m: "casts"; skill: number; since?: CastSince }
  /** My damage estimate for kit skill n onto the subject enemy. */
  | { m: "estMin"; skill: number }
  | { m: "estMax"; skill: number }
  /** Turns the SUBJECT has taken. A side subject sums them; the battle-wide
   *  tick count is `battleTurn`, which is a different number. */
  | { m: "turn" }
  /** Every unit's turns on BOTH teams — the engine's own tick counter. */
  | { m: "battleTurn" }
  | { m: "round" }
  | { m: "alliesAlive" }
  | { m: "enemiesAlive" }
  /** Affinity edge of self onto the subject enemy: +1 strong / 0 / −1 weak. */
  | { m: "affinity" }
  // ---- fight-wide metrics (fight rules; `when` = now | ever so far) ----
  /** Unit: 1 when dead (now) / has been dead (ever). Side: how many. */
  | { m: "dead"; when: When }
  /** Unit: 1 when fallen and a revive can bring them back (not eaten, not
   *  under Block Revive). Side: how many. */
  | { m: "revivable" }
  /** Unit: 1 when the effect is on it (now / ever). Side: how many units. */
  | { m: "effect"; kind: string; when: When; tier?: number; prot?: Protected }
  /** Damage the SIDE has dealt (sum of the other side's damage taken);
   *  a single unit's dealt damage is not readable — unknown. */
  | { m: "damageDealt" }
  /** Unit: its own damage taken. Side: the sum. */
  | { m: "damageTaken" }
  /** Seconds since the fight started (null when not known). */
  | { m: "wallclock" }
  /** Chimera: trials completed this fight. */
  | { m: "trialsDone" }
  /** Chimera: one trial CHAIN — current tier, the lowest not done (0 easy ·
   *  1 normal · 2 hard · 3 all done), whether its current tier is done (1/0),
   *  or its progress %. */
  | { m: "trial"; chain: TrialChain; q: "tier" | "done" | "progress" }
  /** Chimera: 1 while the boss is at this point of its form order, read
   *  off its own turns taken (`chimeraFormHolds`). `nth` = which stretch of
   *  that form (1-based), absent = every one. `at` = one turn of it (+1 its
   *  first) or before it (−1 its last turn before the change); absent = the
   *  whole stretch. */
  | { m: "chimeraForm"; form: ChimeraForm; nth?: number; at?: number }
  /** Result screen only: 1 = won, 0 = lost. */
  | { m: "outcome" };

export type When = "now" | "ever";

/** The fight clocks a cast count can start from: the battle round, the
 *  battle turn, or the boss's own turns (the most turns any enemy has taken
 *  — "enemy · at least 1 · turns taken", the clock a fight without rounds is cut
 *  by). */
export const CAST_CLOCKS = ["round", "battleTurn", "enemyTurn"] as const;
export type CastClock = (typeof CAST_CLOCKS)[number];
/** Count only the casts made while `clock` read `from` or more. */
export type CastSince = { clock: CastClock; from: number };

/** One skill the plan cast, and the board it was cast on — the board is what
 *  answers any clock a `casts` window asks about. */
export type CastRecord = { unitId: number; skillTypeId: number; snap: BattleSnapshot };

/** What `clock` read on a board. */
export function castClock(snap: BattleSnapshot, clock: CastClock): number {
  switch (clock) {
    case "round":
      return snap.current_round;
    case "battleTurn":
      return snap.current_turn;
    case "enemyTurn":
      return Math.max(0, ...sideUnits(snap, "enemy").map((u) => u.turn_count));
  }
}

/** The move-list row a decision belongs to: the turn that is up. A row is
 *  numbered by the turn it IS (the window it closes opened on that turn's
 *  board), so what the actor does while battle turn N is up is row N. */
export function decisionTurn(snapshot: BattleSnapshot): number {
  return snapshot.current_turn;
}

/** Where driving the plan stops by itself (the plan toolbar's ▾, the
 *  `game.drive` tool). Only a turn of OURS can be held — the game plays an
 *  enemy's by itself — so a stop at an enemy's turn leaves the player the
 *  allied turn AFTER it. */
export type DriveStop =
  { k: "never" } | { k: "enemy" } | { k: "battleTurn"; n: number } | { k: "enemyTurn"; n: number };

/** Asked on each allied turn before the plan acts; true leaves that turn to
 *  the player. A battle turn is the move list's row number; an enemy turn is
 *  the `enemyTurn` clock (a boss fight's own counter). "An enemy's turn"
 *  counts from the first board it is shown, per unit — a new wave's enemies
 *  arrive at 0 and do not read as having acted. */
export function driveStopCheck(stop: DriveStop): (snap: BattleSnapshot) => boolean {
  let seen: Map<number, number> | null = null;
  return (snap) => {
    switch (stop.k) {
      case "never":
        return false;
      case "battleTurn":
        return decisionTurn(snap) >= stop.n;
      case "enemyTurn":
        return castClock(snap, "enemyTurn") >= stop.n;
      case "enemy": {
        const foes = sideUnits(snap, "enemy");
        if (!seen) {
          seen = new Map(foes.map((u) => [u.id, u.turn_count]));
          return false;
        }
        return foes.some((u) => u.turn_count > (seen!.get(u.id) ?? 0));
      }
    }
  };
}

/** Chimera's 27 trials are 3 forms × 3 chains, each chain upgrading in
 *  place Easy → Normal → Hard. Forms in the game's cycle order. */
export const TRIAL_FORMS = ["ram", "lion", "viper"] as const;
export type TrialForm = (typeof TRIAL_FORMS)[number];
export type TrialChain = { form: TrialForm; index: 0 | 1 | 2 };
/** The game's OWN word for each form (SSOT #1), never ours: the surface lists
 *  the Chimera's four bodies in form order — Ultimate, then the three a trial
 *  chain is named after — so the trial forms are its tail, read rather than
 *  spelled a second time. A form the game renames is renamed in one file. */
export const TRIAL_FORM_LABEL: Record<TrialForm, string> = Object.fromEntries(
  TRIAL_FORMS.map((form, i) => [form, gameSurface.battle.skillKit.chimeraFormNames[i + 1] ?? form]),
) as Record<TrialForm, string>;
/** All four Chimera bodies in the SSOT's form order (form number = index + 1). */
export const CHIMERA_FORMS = ["ultimate", ...TRIAL_FORMS] as const;
export type ChimeraForm = (typeof CHIMERA_FORMS)[number];
export const CHIMERA_FORM_LABEL: Record<ChimeraForm, string> = Object.fromEntries(
  CHIMERA_FORMS.map((form, i) => [form, gameSurface.battle.skillKit.chimeraFormNames[i] ?? form]),
) as Record<ChimeraForm, string>;
const CHIMERA_TURNS_PER_FORM = gameSurface.battle.skillKit.chimeraTurnsPerForm;
/** The form of each stretch of the Chimera's turns, in fight order. */
const CHIMERA_SEQUENCE: ChimeraForm[] = gameSurface.battle.skillKit.chimeraFormSequence.map(
  (n) => CHIMERA_FORMS[n - 1],
);
/** Each stretch of the Chimera's form order, in fight order, with the
 *  boss's own turn it starts on (1, 6, 11, …). */
export const CHIMERA_STRETCHES: { form: ChimeraForm; from: number }[] = CHIMERA_SEQUENCE.map(
  (form, i) => ({ form, from: i * CHIMERA_TURNS_PER_FORM + 1 }),
);
/** How many stretches of `form` one fight holds — what "which time" offers. */
export function chimeraFormCount(form: ChimeraForm): number {
  return CHIMERA_SEQUENCE.filter((f) => f === form).length;
}
/** "which time" as the chip says it. Ultimate sits between every other form,
 *  so its Nth is named by the stretch it follows — "after Ram 2" — where a
 *  bare "4th time" makes the reader count. */
export function chimeraTimeLabel(t: TranslateFn, form: ChimeraForm, nth?: number): string {
  if (!nth) return t("cond.chimera.everyTime");
  if (form !== "ultimate") return t("cond.chimera.nthTime", { ordinal: ordinal(t, nth) });
  const at = CHIMERA_SEQUENCE.flatMap((f, i) => (f === form ? [i] : []))[nth - 1] ?? 0;
  const prev = CHIMERA_SEQUENCE[at - 1];
  if (!prev) return t("cond.chimera.atStart");
  const n = CHIMERA_SEQUENCE.slice(0, at).filter((f) => f === prev).length;
  return t("cond.chimera.afterForm", { form: CHIMERA_FORM_LABEL[prev], n });
}
/** The turn offsets a form metric offers: before it, then inside it. */
export const CHIMERA_AT = [
  ...Array.from({ length: CHIMERA_TURNS_PER_FORM - 1 }, (_, i) => i - (CHIMERA_TURNS_PER_FORM - 1)),
  ...Array.from({ length: CHIMERA_TURNS_PER_FORM }, (_, i) => i + 1),
];

/**
 * Whether the Chimera, having taken `turns` turns, is where `m` points. A
 * stretch holds the boss's turns S…S+4: the boss has turned into the form
 * by its first one. Before its first turn the boss already stands in the
 * opening form. Past the last stretch no form holds, and the fight is over.
 */
export function chimeraFormHolds(
  m: Extract<MetricRef, { m: "chimeraForm" }>,
  turns: number,
): boolean {
  let seen = 0;
  return CHIMERA_SEQUENCE.some((form, i) => {
    if (form !== m.form) return false;
    seen += 1;
    if (m.nth && m.nth !== seen) return false;
    const start = i * CHIMERA_TURNS_PER_FORM + 1;
    if (m.at == null)
      return turns >= (i === 0 ? 0 : start) && turns < start + CHIMERA_TURNS_PER_FORM;
    return turns === (m.at > 0 ? start + m.at - 1 : start + m.at);
  });
}

/** The three tier names are the GAME's own difficulty words (SSOT #1); the
 *  fourth is ours — "the chain is finished". Catalog KEYS throughout so one
 *  lookup answers the row, translated where it renders. */
export const TRIAL_TIER_LABEL = [
  "trial.tier.easy",
  "trial.tier.normal",
  "trial.tier.hard",
  "trial.tier.allDone",
] as const satisfies readonly I18nKey[];

/** What the game's trial panel says about one chain (read live; null = the
 *  panel was not read, so every trial metric is unknown). */
export type TrialChainState = {
  chain: TrialChain;
  /** The game's own wording for the CURRENT tier's goal. The ENGINE does not
   *  carry it — only the panel does — so it is empty on an engine read and the
   *  row renders without it. */
  text?: string;
  tier: 0 | 1 | 2 | 3;
  done: boolean;
  /** 0..100 toward the current tier's goal. */
  progress: number;
  /** Easy, Normal, Hard: done or not, and the engine's own turn it landed
   *  on where it is done (null on a tier the engine did not stamp). */
  tiers: { done: boolean; turn: number | null }[];
};
export type TrialState = {
  done: number;
  chains: TrialChainState[];
  /** The trial ids in the engine's order — what a move row's mark names. */
  ids: number[];
};

/** Which chain and tier a trial id is, by its place in the engine's list. */
export function trialOf(
  state: TrialState,
  id: number,
): { form: TrialForm; n: number; tier: 0 | 1 | 2 } | null {
  const i = state.ids.indexOf(id);
  if (i < 0) return null;
  const form = TRIAL_FORMS[Math.floor(i / (TRIAL_CHAINS_PER_FORM * TRIAL_TIERS))];
  if (!form) return null;
  return {
    form,
    n: (Math.floor(i / TRIAL_TIERS) % TRIAL_CHAINS_PER_FORM) + 1,
    tier: (i % TRIAL_TIERS) as 0 | 1 | 2,
  };
}

/** How many trial ids make one chain — its Easy, Normal and Hard tiers, which
 *  the engine holds as three CONSECUTIVE entries (a chain upgrades in place,
 *  so the panel shows the lowest tier not yet done). */
const TRIAL_TIERS = 3;
/** Chains per form: the panel's "Trial #1..#3" under each form tab. */
const TRIAL_CHAINS_PER_FORM = 3;

/**
 * The engine's flat trial list folded into the panel's own view.
 *
 * The 27 entries are ordered form-major: 9 per form in `TRIAL_FORMS` order,
 * within a form 3 per chain, and within a chain the three TIERS consecutively
 * (Easy, Normal, Hard). Verified live against all three form tabs
 * at once — Ram showed Trial#2 Easy+Normal done and Trial#3 Easy done, Lion
 * Trial#2 Easy done, Viper untouched, and this ordering reproduces every tab's
 * checkmarks, active tier and padlocks exactly. (Ultimate Form has no trials,
 * which is why 4 tabs still means 3 × 9.)
 *
 * A chain's CURRENT tier is its lowest entry not yet complete; all three done
 * is tier 3, the "all done" label.
 *
 * An empty or absent list is NO trials — null, the one spelling every
 * `FightContext.trials` and every trial strip reads.
 */
export function trialStateOf(trials: BattleTrial[] | null | undefined): TrialState | null {
  if (!trials?.length) return null;
  const isDone = (x: BattleTrial) =>
    x.completed_on_turn !== null || (x.target > 0 && x.progress >= x.target);
  const done = trials.filter(isDone).length;
  const chains: TrialChainState[] = [];
  TRIAL_FORMS.forEach((form, f) => {
    for (let index = 0; index < TRIAL_CHAINS_PER_FORM; index++) {
      const at = (f * TRIAL_CHAINS_PER_FORM + index) * TRIAL_TIERS;
      const tiers = trials.slice(at, at + TRIAL_TIERS);
      // A short read means the engine did not hand over this chain at all —
      // better an absent row than one that claims tier 0 untouched.
      if (tiers.length < TRIAL_TIERS) continue;
      const cur = tiers.findIndex((x) => !isDone(x));
      const live = cur < 0 ? null : tiers[cur];
      chains.push({
        chain: { form, index: index as 0 | 1 | 2 },
        tier: (cur < 0 ? TRIAL_TIERS : cur) as 0 | 1 | 2 | 3,
        done: cur < 0,
        tiers: tiers.map((x) => ({ done: isDone(x), turn: x.completed_on_turn })),
        // Percent toward the CURRENT tier's goal; an un-armed tier reads
        // target 0, which is 0% rather than a division by zero.
        progress:
          live && live.target > 0
            ? Math.min(100, Math.round((live.progress / live.target) * 100))
            : 0,
      });
    }
  });
  return { done, chains, ids: trials.map((x) => x.id) };
}

/**
 * `state` as the moves played ahead SO FAR would leave it: every trial a row
 * landed (`trialsDone`) marked done. A play-ahead still playing shows this —
 * as live as the damage its rows add up to — until its answer brings the
 * engine's own list (`trialStateOf`). An id the state cannot place is left
 * out.
 *
 * The turn a tier landed on is the ENEMY's own, as the engine stamps it
 * (`completed_on_turn` counts the boss's turns, not the battle's): the
 * landing row's where the boss played it, else the last the boss had played
 * by then — `enemyTurn` before its first row here, and unknown (the bare
 * tick) without either.
 */
export function trialsAfter(
  state: TrialState,
  rows: {
    actorIsPlayer?: boolean;
    actorTurn?: number;
    trialsDone?: number[];
  }[],
  enemyTurn: number | null = null,
): TrialState {
  let bossTurn = enemyTurn;
  const landed = rows.flatMap((e) => {
    if (e.actorIsPlayer === false && e.actorTurn) bossTurn = e.actorTurn;
    const turn = bossTurn;
    return (e.trialsDone ?? []).map((id) => ({ id, turn }));
  });
  if (!landed.length) return state;
  const chains = state.chains.map((c) => ({ ...c, tiers: c.tiers.map((x) => ({ ...x })) }));
  for (const { id, turn } of landed) {
    const at = trialOf(state, id);
    const chain = at && chains.find((c) => c.chain.form === at.form && c.chain.index === at.n - 1);
    const tier = chain?.tiers[at!.tier];
    if (!chain || !tier || tier.done) continue;
    tier.done = true;
    tier.turn = turn;
    const cur = chain.tiers.findIndex((x) => !x.done);
    // The next tier starts from nothing: its progress is not the last one's.
    chain.tier = (cur < 0 ? TRIAL_TIERS : cur) as 0 | 1 | 2 | 3;
    chain.done = cur < 0;
    chain.progress = 0;
  }
  return {
    ...state,
    chains,
    done: chains.reduce((n, c) => n + c.tiers.filter((x) => x.done).length, 0),
  };
}

/**
 * The fight-wide side of a snapshot — what the rules' metrics read beyond
 * the current units. `timeline` holds every snapshot of this fight so far
 * (the current one last), which is what answers `ever`.
 */
export type FightContext = {
  timeline: BattleSnapshot[];
  /** Seconds since the fight started; null when nobody timed it. */
  elapsedS: number | null;
  /** The game's own clock on this turn, in seconds; absent
   *  where a turn has none. */
  turnClockS?: number;
  /** When this turn of ours was seen (`Date.now()` time): where a turn
   *  clock runs it runs from there, so the time spent reading the board and
   *  the plan comes off BEST's. Absent for a turn not yet up (a
   *  search ahead). */
  turnAt?: number;
  /** Known on the result screen only. */
  outcome: "won" | "lost" | null;
  trials: TrialState | null;
  /** Every skill the plan cast this fight, oldest first. Absent = nobody
   *  kept count (a recording replayed), and `casts` reads unknown. */
  casts?: CastRecord[];
};

/** `neq` is "not equal" — the one comparison whose opposite had no chip:
 *  "the turn is not 25" took an OR of two. */
export type Cmp = "lt" | "lte" | "gt" | "gte" | "eq" | "neq";

export type CondValue =
  { v: "lit"; n: number } | { v: "ref"; subject: SubjectRef; metric: MetricRef };

/** SWITCHED OFF: a condition, a group of them or a
 *  skill priority that is kept but does not count — read as if it were not there, so a
 *  plan can be tried without a line and have it back with a press. Absent =
 *  on, which is every document written before this existed. */
export type Switchable = { off?: true };

/** `x` switched off or back on — the key is dropped, never stored `false`. */
export function withOff<T extends Switchable>(x: T, off: boolean): T {
  const { off: _was, ...rest } = x;
  return (off ? { ...rest, off: true } : rest) as T;
}

export type Cond = Switchable & {
  t: "cond";
  id: string;
  subject: SubjectRef;
  metric: MetricRef;
  cmp: Cmp;
  value: CondValue;
  /** NEGATED: the line holds when it does not — the
   *  group's NOT, on one line. Not the same as its comparison's opposite on
   *  "any" or "every": NOT "any enemy has Fear" is "no enemy has it", where
   *  "any enemy lacks Fear" is "one of them lacks it". Unknown stays unknown.
   *  Absent = not negated, which is every document written before this. */
  not?: true;
};

/** `not` = the group is NEGATED: it holds when its terms, bound by `op`, do
 *  NOT ("none of these", "not all of these") — on a plan skill priority's IF and a
 *  battle goal's IF alike, the root included. Unknown stays unknown, and a group
 *  with nothing in it still never holds — negating "nothing" must not turn a
 *  rule into one that always fires. Absent = not negated. */
export type CondGroup = Switchable & {
  t: "group";
  id: string;
  op: "and" | "or";
  terms: CondTerm[];
  not?: true;
  /** COUNTING: the group holds when at least `n` living units of `side` meet
   *  its terms, each unit asked about ALL of them (subject "counted"). Two
   *  "at least 2 enemies" lines under one AND may each find a different two.
   *  `not` negates the count. Absent = not counting. */
  count?: UnitCount;
};

/** Whom a counting group counts, and how many must meet it. */
export type UnitCount = { side: "ally" | "enemy"; n: number };

/** `x` negated or not — a line or a group; the key is dropped, never stored
 *  `false`. */
export function withNot<T extends CondTerm>(x: T, not: boolean): T {
  const { not: _was, ...rest } = x;
  return (not ? { ...rest, not: true } : rest) as T;
}

/** A condition with a NAME, kept on the team
 *  (`TeamBattle.named`): written once, used anywhere as one line. */
export type NamedCond = { id: string; name: string; cond: CondGroup };

/**
 * A line that stands for a named condition (`ref` = its id). It holds when
 * the named condition does — negated by its own `not`, as any line is.
 *
 * `who` = ABOUT WHOM: the definition's "self" means this champion (the nth
 * copy, or any living copy) instead of whoever is acting — "Protected ·
 * Marius" asked on Lydia's turn. Absent = the acting champion, as "self"
 * always means. A named condition no longer on the team reads unknown.
 */
export type CondRef = Switchable & {
  t: "ref";
  id: string;
  ref: string;
  who?: ChampRef;
  not?: true;
};

export type CondTerm = Cond | CondGroup | CondRef;

/**
 * One of a skill priority's OWN lines — a cast, an A1 or an AUTO fires
 * only when every line it carries passes:
 *
 *  - IF `cond`: passes while `cond` holds — an IF around this one skill priority.
 *  - IN `phase` IF `only`: outside the phase the skill priority is as it would
 *    be; inside it, it also needs `only`. The IF-in-a-branch whose ELSE
 *    held the same skill priority, said once. A phase that reads unknown holds the
 *    skill priority, as an IF that reads unknown takes neither lane. There is no
 *    NEVER: an empty `only` never holds, so it IS
 *    never — and switching its lines off says never without losing them.
 *
 * Switched off, a line is not there. Both say IF on screen (one word for "this must hold"); `when` is only the stored key.
 *
 * `note` = what the line is FOR, in the user's own words,
 * as an IF block's `note` is: it moves with the condition when
 * Wrap in IF / Move onto its skill priority turn one into the other. Absent = none;
 * never stored empty.
 */
export type SkillPriorityLine = Switchable & { note?: string } & (
    | { t: "when"; id: string; cond: CondGroup }
    | {
        t: "in";
        id: string;
        phase: CondGroup;
        only: CondGroup;
      }
  );

/** The skill priorities that carry their own lines: a cast, an A1 and an AUTO — the
 *  skill priorities that act. An IF has its condition, and GIVE UP carries none (the battle goal's give-up rules say when to give up). */
export type LineSkillPriority = Extract<PlanNode, { kind: "cast" | "a1" | "auto" | "best" }>;

export function isLineSkillPriority(n: PlanNode): n is LineSkillPriority {
  return n.kind === "cast" || n.kind === "a1" || n.kind === "auto" || n.kind === "best";
}

/** The condition groups a skill priority line holds, in reading order. */
export function lineGroups(l: SkillPriorityLine): CondGroup[] {
  return l.t === "when" ? [l.cond] : [l.phase, l.only];
}

/** A skill priority line with each of its groups passed through `f`. */
export function mapLineGroups(
  l: SkillPriorityLine,
  f: (g: CondGroup) => CondGroup,
): SkillPriorityLine {
  if (l.t === "when") return { ...l, cond: f(l.cond) };
  return { ...l, phase: f(l.phase), only: f(l.only) };
}

/** A fresh line holds no condition: a seeded one
 *  was only ever replaced. Empty never holds, and the line says how to fill
 *  it, as a fresh IF does. */
export function newWhenLine(cond: CondGroup = groupOf(), note?: string): SkillPriorityLine {
  return { t: "when", id: uid(), cond, ...(note && { note }) };
}

/** The thing — an IF, a skill priority line, a battle goal rule — with `text` as its note:
 *  trimmed; "" takes the note away, so none is ever stored empty. The ONE
 *  door every note is written through. */
export function withNote<T extends { note?: string }>(x: T, text: string): T {
  const next = { ...x };
  const note = text.trim();
  if (note) next.note = note;
  else delete next.note;
  return next;
}

export function newInLine(): SkillPriorityLine {
  // Empty, like an IF line: a phase that never holds keeps the line out of
  // the way until it is filled.
  return { t: "in", id: uid(), phase: groupOf(), only: groupOf() };
}

/** Skill priority `n` with `line` under its other lines — where a line added, dropped
 *  or pasted onto a skill priority lands. */
export function withLine<T extends LineSkillPriority>(n: T, line: SkillPriorityLine): T {
  return { ...n, lines: [...(n.lines ?? []), line] };
}

/** The skill priority "Move onto its skill priority" says IF `n` on: the one skill priority of an IF that
 *  is switched on and has no ELSE. Null = not that shape. A pure read — it
 *  builds nothing, so a render or a drag may ask it freely (`ifOntoSkillPriority`). */
export function onlySkillPriorityOf(n: PlanNode): LineSkillPriority | null {
  if (n.kind !== "if" || n.off || n.else.length > 0 || n.then.length !== 1) return null;
  const skillPriority = n.then[0];
  return isLineSkillPriority(skillPriority) ? skillPriority : null;
}

/** An IF around exactly ONE skill priority said on that skill priority (`onlySkillPriorityOf`): the
 *  skill priority, carrying the IF's condition as its first line ("Move onto its
 *  skill priority", by menu or by dropping the IF block onto it). Mints the line's id,
 *  so it runs when the move does. Null = not that shape. */
export function ifOntoSkillPriority(n: PlanNode): LineSkillPriority | null {
  const skillPriority = onlySkillPriorityOf(n);
  if (!skillPriority || n.kind !== "if") return null;
  // The IF's note goes with its condition: it said what this line is for.
  return { ...skillPriority, lines: [newWhenLine(n.cond, n.note), ...(skillPriority.lines ?? [])] };
}

/** Can "Wrap in IF" say this skill priority's lines as one IF around it: no line, or
 *  ONE IF line that is on (`skillPriorityIntoIf`). */
export function wrapsInIf(n: PlanNode): n is LineSkillPriority {
  if (!isLineSkillPriority(n)) return false;
  const lines = n.lines ?? [];
  return lines.length === 0 || (lines.length === 1 && lines[0].t === "when" && !lines[0].off);
}

/** `ifOntoSkillPriority` undone ("Wrap in IF"): the skill priority as the IF block around it —
 *  its IF line's condition (an empty one for none) and note become the IF's.
 *  Null = the skill priority's lines cannot be said as one IF (`wrapsInIf`). */
export function skillPriorityIntoIf(n: PlanNode): Extract<PlanNode, { kind: "if" }> | null {
  if (!wrapsInIf(n)) return null;
  const line = n.lines?.[0];
  const first = line?.t === "when" ? line : null;
  const skillPriority: LineSkillPriority = { ...n };
  delete skillPriority.lines;
  const wrapped: Extract<PlanNode, { kind: "if" }> = {
    kind: "if",
    id: uid(),
    cond: first ? first.cond : groupOf(),
    then: [skillPriority],
    else: [],
  };
  return withNote(wrapped, first?.note ?? "");
}

export type TargetPolicy =
  | { t: "gameDefault" }
  /** Enemies my estimate kills (est.min ≥ eHP); highest max-HP first. Unresolvable → cast blocked. */
  | { t: "killable" }
  /** NAMED enemies, first to last — "Torment, else the Destroyer head": the
   *  first of `order` alive on the board takes it; nobody unnamed does.
   *  `nth` counts the living copies in slot order. */
  | { t: "champ"; order: ChampRef[] }
  /** NAMED living allies, first to last — "shield Kael, else Arbiter".
   *  The first of `order` the cast can land on takes it; nobody unnamed
   *  does. `nth` counts the copies on the whole team in slot order, the
   *  dead included, so the 2nd Kael stays the 2nd when the 1st falls. */
  | { t: "allyChamp"; order: ChampRef[] }
  /** A DEAD ally — what a revive aims at. `pick` chooses among several
   *  corpses: the one that fell first (the game keeps slot order, so the
   *  lowest slot is the earliest raise a plan can name deterministically),
   *  or the strongest by max HP. Unresolvable (nobody is dead) blocks the
   *  cast, which is what makes "revive if anyone is down" a one-skill-priority plan. */
  | { t: "deadAlly"; pick: "firstFallen" | "highestMaxHp" }
  /** NAMED fallen allies, first to last — "raise Kael, else Arbiter, nobody
   *  else": the first of `order` who is down. `nth` counts like
   *  `allyChamp`'s, over the whole team in slot order: the 2nd Kael is the
   *  same teammate alive or fallen, and the cast waits until SHE is down. */
  | { t: "deadChamp"; order: ChampRef[] }
  /** A living unit on `side`, ONE target for every way of choosing one:
   * `cond` narrows who may be aimed at — the plan's
   *  own condition language, where "it" (`{ s: "it" }`) is the unit being
   *  weighed — and `by` picks among them. No `cond`, or none of its lines
   *  on, = every living unit of the side; lowest HP % when there is no `by`.
   *  Nobody fits = the cast is blocked and the next skill priority plays, as
   *  `killable` does — so "these first, else those" is two skill priorities. */
  | { t: "where"; side: "ally" | "enemy"; cond?: CondGroup; by?: TargetRank }
  | { t: "self" };

/** How a `where` target picks among the units that fit: the lowest or the
 *  highest of any one-unit reading the condition language has (a stat, HP %,
 *  turn meter, an effect's count…), or champions named first to last
 *  (`nth` binds one copy, as a named target's does; a unit the order does
 *  not name comes after every one it does). A unit whose reading is unknown
 *  ranks last. Ties — and everything an order leaves out — go to the
 *  lowest HP %. */
export type TargetRank = RankReading | { order: ChampRef[] };
/** A ranking by a reading: the unit with the lowest or highest of it. */
export type RankReading = { dir: "lowest" | "highest"; metric: MetricRef };
/** The ranking every fresh one starts from, and a `where` target without
 *  `by` means: the lowest HP %. */
export const LOWEST_HP: RankReading = { dir: "lowest", metric: { m: "hpPct" } };
/** "Any of them" — the pick a fresh line starts from. */
export const AT_LEAST_ONE: UnitPick = { p: "atLeast", n: 1 };

/** The condition a `where` target carries; null for every other target. */
export function targetCond(target: TargetPolicy): CondGroup | null {
  return target.t === "where" ? (target.cond ?? null) : null;
}

/** The skill priority's target with its condition passed through `f` — a no-op for
 *  every target that carries none. */
function mapTargetCond<N extends LineSkillPriority>(n: N, f: (g: CondGroup) => CondGroup): N {
  return "target" in n && n.target.t === "where" && n.target.cond
    ? { ...n, target: { ...n.target, cond: f(n.target.cond) } }
    : n;
}

/** The target a fresh skill priority on `side` starts from: every living unit of it,
 *  lowest HP % first. */
export function sideTarget(side: "ally" | "enemy"): TargetPolicy {
  return { t: "where", side };
}

/** The copies of one champion on a side, in slot order. */
export function champCopies(units: BattleUnit[], typeId: number): BattleUnit[] {
  return units.filter((u) => sameChamp(u.type_id, typeId)).sort((a, b) => a.slot - b.slot);
}

/** A target policy that NAMES a champion. */
export type NamedTargetKind = "champ" | "allyChamp" | "deadChamp";

/** The units a named target's `nth` counts in — the ONE answer the resolver,
 *  the copy chip and a face dropped on the target chip share, so every
 *  ordinal offered is one the resolver reaches: the living enemies for
 *  `champ`, the whole team in slot order for a named ally, living or fallen
 *  (a copy keeps her number whoever falls, so the number a plan was written
 *  with names one teammate — the one the pick list showed). */
export function namedTargetPool(t: NamedTargetKind, input: EvalInput): BattleUnit[] {
  switch (t) {
    case "champ":
      return input.enemies.filter(alive);
    case "allyChamp":
    case "deadChamp":
      return input.allies;
  }
}

/** The copy a named target aims at: its `nth` in `pool`, else the first. */
function nthCopy(pool: BattleUnit[], champ: { type_id: number; nth?: number }): BattleUnit | null {
  const copies = champCopies(pool, champ.type_id);
  return (champ.nth ? copies[champ.nth - 1] : copies[0]) ?? null;
}

/** The copies a champion ref names: its `nth` one, numbered among all of
 *  `units` (a dead copy keeps its number), or every copy without one. */
export function namedCopies(
  units: BattleUnit[],
  champ: { type_id: number; nth?: number },
): BattleUnit[] {
  const copies = champCopies(units, champ.type_id);
  return champ.nth ? [copies[champ.nth - 1]].filter((u): u is BattleUnit => u != null) : copies;
}

/** A key per NUMBER: English builds an ordinal by suffix and other languages
 *  do not, so the first three are their own entries and the rest take one
 *  numbered form. */
export function ordinal(t: TranslateFn, n: number): string {
  return n === 1
    ? t("ordinal.first")
    : n === 2
      ? t("ordinal.second")
      : n === 3
        ? t("ordinal.third")
        : t("ordinal.nth", { n });
}

/** Who a cast (or an acting condition) names. `nth` binds one COPY — the
 *  nth by CURRENT slot order at evaluation time;
 *  absent = any copy qualifies. */
export type ChampRef = { type_id: number; name: string; nth?: number };

export type PlanNode = Switchable &
  /** `note` = what the branch is FOR, in the user's own words ("the Ram
   *  form's poison window") — shown on the IF's head row. Absent = none;
   *  never stored empty. */
  /** `elseOpen` = the user opened an ELSE: its lane
   *  stands, empty, until a skill priority lands in it or its bin takes it away — an
   *  ELSE starts with no skill priority rather than a made-up A1. It decides nothing.
   *  Absent = no ELSE until one holds a skill priority. */
  (
    | {
        kind: "if";
        id: string;
        cond: CondGroup;
        then: PlanNode[];
        else: PlanNode[];
        note?: string;
        elseOpen?: true;
      }
    /** `skill` is the skill's TYPE ID (kits are corpus lookups, `src/kits.ts`).
     *  `lines` = the skill priority's own condition (`SkillPriorityLine`); absent = none, never
     *  stored empty. */
    | {
        kind: "cast";
        id: string;
        champ: ChampRef;
        skill: number;
        target: TargetPolicy;
        lines?: SkillPriorityLine[];
      }
    /** The acting champion's first skill — anyone's always-ready default. */
    | { kind: "a1"; id: string; target: TargetPolicy; lines?: SkillPriorityLine[] }
    /** `rest`: the game's Auto plays the rest of the battle, not just this
     *  turn — the run presses nothing more until the battle ends. */
    | { kind: "auto"; id: string; lines?: SkillPriorityLine[]; rest?: true }
    /** The move that leaves the most winnable board: each ready skill on each
     *  legal target played on the shadow, the board after it weighed by the
     *  board model (`src/bestMove.ts`). Decided in the battle itself. */
    | {
        kind: "best";
        id: string;
        lines?: SkillPriorityLine[];
        /** What it aims for; absent = what the battle goal reads
         *  (`goalAimOf`), else what the place is scored by (`aimOf`,
         *  src/boardModel.ts). */
        aim?: Aim;
      }
    | { kind: "giveup"; id: string }
  );

/** What BEST aims for: the fastest win, the most damage where a battle is
 *  scored by its damage (SSOT `areas.damageAim`), or the Chimera's trials
 *  where a battle goal counts them (`goalAimOf`, src/boardModel.ts). */
export type Aim = "win" | "damage" | "trials";
/** Every aim, in the order a pick list shows them. */
export const AIMS: readonly Aim[] = ["win", "damage", "trials"];

/** THE condition a line starts from — the one the rail's "+" adds: "enemy · at
 *  least 1 — turns taken = 25". A fresh IF holds none
 *  (`newIfNode`). It is
 *  the one a boss plan is built around — the clock a clan boss, a Hydra and
 *  the Chimera's forms run on — so it is edited, not thrown away, which
 *  "self · HP % < 50" always was. */
export function newCond(): Cond {
  return {
    t: "cond",
    id: uid(),
    subject: { s: "enemy", pick: AT_LEAST_ONE },
    metric: { m: "turn" },
    cmp: "eq",
    value: { v: "lit", n: 25 },
  };
}

/** An AND group of `terms` with a fresh id — empty by default, which never
 *  holds (`groupHolds`). */
export function groupOf(terms: CondTerm[] = []): CondGroup {
  return { t: "group", id: uid(), op: "and", terms };
}

/** Every condition of a group, nested ones included, passed through `f`. */
export function mapConds(g: CondGroup, f: (c: Cond) => Cond): CondGroup {
  return {
    ...g,
    terms: g.terms.map((t) => (t.t === "cond" ? f(t) : t.t === "group" ? mapConds(t, f) : t)),
  };
}

/** Every named-condition line of a group, nested ones included, passed
 *  through `f` — which may hand back any term in its place. */
export function mapRefs(g: CondGroup, f: (r: CondRef) => CondTerm): CondGroup {
  return {
    ...g,
    terms: g.terms.map((t) => (t.t === "ref" ? f(t) : t.t === "group" ? mapRefs(t, f) : t)),
  };
}

/** The ids of the named conditions a group uses, at any depth. */
export function refsIn(g: CondGroup, into = new Set<string>()): Set<string> {
  for (const t of g.terms) {
    if (t.t === "ref") into.add(t.ref);
    else if (t.t === "group") refsIn(t, into);
  }
  return into;
}

/** Whether a group asks about "self" anywhere — the named conditions whose
 *  "about whom" means something. A named line without its own "about whom"
 *  asks about the same one (`refHolds`), so its definition is read too. */
export function mentionsSelf(
  g: CondGroup,
  named: readonly NamedCond[],
  seen: ReadonlySet<string> = new Set(),
): boolean {
  return g.terms.some((t) => {
    if (t.t === "group") return mentionsSelf(t, named, seen);
    if (t.t === "cond")
      return t.subject.s === "self" || (t.value.v === "ref" && t.value.subject.s === "self");
    const def = t.who || seen.has(t.ref) ? null : named.find((n) => n.id === t.ref);
    return def != null && mentionsSelf(def.cond, named, new Set([...seen, t.ref]));
  });
}

// ---- counting groups ----

/** `term` with its lines about the unit counted said through `f`. A counting
 *  group inside it has units of its own and stays as it is. */
function mapLoose(term: CondTerm, f: (c: Cond) => Cond): CondTerm {
  if (term.t === "cond") return f(term);
  if (term.t === "ref" || term.count) return term;
  return { ...term, terms: term.terms.map((x) => mapLoose(x, f)) };
}

/** Whether `term` speaks of a unit counted by a group AROUND it. */
export function readsCounted(term: CondTerm): boolean {
  if (term.t === "cond")
    return (
      term.subject.s === "counted" || (term.value.v === "ref" && term.value.subject.s === "counted")
    );
  return term.t === "group" && !term.count && term.terms.some(readsCounted);
}

/** `term` outside the group that counted: "each of them" becomes "at least n
 *  of them", the nearest a line can say alone. */
function uncounted(term: CondTerm, count: UnitCount): CondTerm {
  const side: SubjectRef = { s: count.side, pick: { p: "atLeast", n: count.n } };
  return mapLoose(term, (c) => {
    const own = c.subject.s === "counted";
    return {
      ...c,
      subject: own ? side : c.subject,
      value:
        c.value.v === "ref" && c.value.subject.s === "counted"
          ? { ...c.value, subject: own ? { s: "same" } : side }
          : c.value,
    };
  });
}

/** The count a term of `root` stands under: the nearest counting group
 *  around it, its own not asked. */
function countOver(root: CondGroup, id: string): UnitCount | null {
  for (let at = spotOf(root, id)?.parent; at; at = spotOf(root, at.id)?.parent)
    if (at.count) return at.count;
  return null;
}

/** The count a term put INTO group `groupId` would stand under. */
export function countWithin(root: CondGroup, groupId: string): UnitCount | null {
  const g = spotOf(root, groupId)?.term;
  return (g?.t === "group" && g.count) || countOver(root, groupId);
}

/** Term `id` as it reads where nothing counts. Null = not in this condition. */
export function termAlone(root: CondGroup, id: string): CondTerm | null {
  const term = findTerm(root, id);
  const over = term && countOver(root, id);
  return term && over ? uncounted(term, over) : term;
}

/** Group `g` counting by `count`, or (null) no longer counting. Its lines
 *  about "at least n" of that side turn to the unit counted, and back. */
export function withCount(g: CondGroup, count: UnitCount | null): CondGroup {
  const { count: was, ...rest } = g;
  if (!count) return was ? { ...rest, terms: rest.terms.map((x) => uncounted(x, was)) } : g;
  if (was) return { ...rest, count };
  const terms = rest.terms.map((x) =>
    mapLoose(x, (c) =>
      c.subject.s === count.side && c.subject.pick.p === "atLeast"
        ? { ...c, subject: { s: "counted" } }
        : c,
    ),
  );
  return { ...rest, terms, count };
}

/** The count a term starts from: what its first "at least n" line asks, else
 *  any enemy. */
function firstCount(term: CondTerm): UnitCount | null {
  if (term.t === "group") {
    for (const x of term.terms) {
      const c = firstCount(x);
      if (c) return c;
    }
    return null;
  }
  if (term.t === "ref") return null;
  const s = term.subject;
  return (s.s === "ally" || s.s === "enemy") && s.pick.p === "atLeast"
    ? { side: s.s, n: s.pick.n }
    : null;
}

/** COUNT: group `id` starts counting; a line becomes a counting group of its
 *  own, bound by AND, whose "+" adds what the same unit must also meet. A term
 *  about the unit counted around it counts that same side. Null for a named
 *  line, which asks about nobody counted. */
export function startCount(root: CondGroup, id: string): CondGroup | null {
  const spot = spotOf(root, id);
  if (!spot || spot.term.t === "ref") return null;
  const over = readsCounted(spot.term) ? countOver(root, id) : null;
  const count: UnitCount = over
    ? { side: over.side, n: 1 }
    : (firstCount(spot.term) ?? { side: "enemy", n: 1 });
  if (spot.term.t === "group") return editGroup(root, id, (g) => withCount(g, count));
  const one = withCount(groupOf([spot.term]), count);
  return editGroup(root, spot.parent!.id, (g) => ({
    ...g,
    terms: g.terms.map((x) => (x.id === id ? one : x)),
  }));
}

/** Whether counting group `id`, once it stops, leaves its lines asking about
 *  the unit a group AROUND it counts: both count the same side. */
export function stopsIntoCount(root: CondGroup, id: string): boolean {
  const g = spotOf(root, id)?.term;
  return g?.t === "group" && g.count != null && countOver(root, id)?.side === g.count.side;
}

/** STOP COUNTING: takes `startCount` back. Where a group around it counts the
 *  same side, the lines ask about that group's unit again; elsewhere each says
 *  "at least n" itself. A group left with one line melts into it. */
export function stopCount(root: CondGroup, id: string): CondGroup {
  const joins = stopsIntoCount(root, id);
  const next = editGroup(root, id, (g) => {
    if (!joins) return withCount(g, null);
    const { count: _was, ...rest } = g;
    return rest;
  });
  return settleGroup(next, id);
}

/** A term put in at a gap of group `groupId` (before the term now at
 *  `index`); null = no such group in this condition. */
export function insertTerm(
  root: CondGroup,
  groupId: string,
  index: number,
  term: CondTerm,
): CondGroup | null {
  if (!holdsTerm(root, groupId) || findTerm(root, groupId)?.t === "cond") return null;
  return editGroup(root, groupId, (g) => {
    const at = Math.max(0, Math.min(index, g.terms.length));
    return { ...g, terms: [...g.terms.slice(0, at), term, ...g.terms.slice(at)] };
  });
}

/** Does the group hold this term, at any depth (or is it the term)? */
export function holdsTerm(g: CondGroup, id: string): boolean {
  return g.id === id || g.terms.some((t) => t.id === id || (t.t === "group" && holdsTerm(t, id)));
}

/** The term with this id, at any depth of the group; null = not in it. */
export function findTerm(g: CondGroup, id: string): CondTerm | null {
  for (const t of g.terms) {
    if (t.id === id) return t;
    const deep = t.t === "group" ? findTerm(t, id) : null;
    if (deep) return deep;
  }
  return null;
}

/**
 * Moves a term — one condition, or a nested GROUP with everything in it — to
 * a GAP of a rail ("before the term now at `gap`" of group `groupId`). The
 * rail may be in the condition the term came from (`from` and `to` are the
 * same root: within its own rail that re-orders, into another rail it changes
 * what the term binds with) or in ANOTHER one (`to`: another rule's IF,
 * another skill priority's IF). The term itself moves: it keeps its ids, nothing is
 * copied, so ids stay unique across the two.
 *
 * The group the term LEFT settles as every outline move leaves one
 * (`settleGroup`): left holding a single term it melts into it, and left
 * with none it goes — an empty group holds vacuously, which nobody means. A
 * ROOT the move empties stays, empty: the rule or the skill priority it belongs to is
 * not this function's to delete.
 *
 * Null = refused, nothing moves: an unknown term or rail, or a group dropped
 * into itself or into one of its own descendants.
 */
export function moveTerm(
  from: CondGroup,
  to: CondGroup,
  termId: string,
  groupId: string,
  gap: number,
): { from: CondGroup; to: CondGroup } | null {
  const term = findTerm(from, termId);
  if (!term || (term.t === "group" && holdsTerm(term, groupId))) return null;
  if (!holdsTerm(to, groupId) || findTerm(to, groupId)?.t === "cond") return null;
  const same = from.id === to.id;
  const landed = countWithin(to, groupId) ? term : termAlone(from, termId)!;
  const left = spotOf(from, termId)!.parent!.id;
  // Where the term stood in the rail it lands in (-1 = it comes from another
  // rail), so a move DOWN its own rail counts the gap without it.
  let stood = -1;
  const take = (g: CondGroup): CondGroup => {
    const i = g.terms.findIndex((t) => t.id === termId);
    if (i >= 0) {
      if (same && g.id === groupId) stood = i;
      return { ...g, terms: g.terms.filter((_, j) => j !== i) };
    }
    return { ...g, terms: g.terms.map((t) => (t.t === "group" ? take(t) : t)) };
  };
  const put = (g: CondGroup): CondGroup => {
    if (g.id === groupId) {
      const at = Math.max(0, Math.min(gapToIndex(stood, gap), g.terms.length));
      return { ...g, terms: [...g.terms.slice(0, at), landed, ...g.terms.slice(at)] };
    }
    return { ...g, terms: g.terms.map((t) => (t.t === "group" ? put(t) : t)) };
  };
  if (same) {
    const moved = settleGroup(put(take(from)), left);
    return { from: moved, to: moved };
  }
  return { from: settleGroup(take(from), left), to: put(to) };
}

// ------------------------------ the outline ------------------------------
//
// A condition edits like an OUTLINE: a term moves one
// level IN (into a group with the term above it) or OUT (after its group;
// on the top level the rest becomes one group beside it), and a group left
// holding a single term melts into it. So Move in and Move out undo each
// other, and removing a line that was added gives back what was there —
// there is no undo stack, and these moves need none. A group is born from
// two real terms, never from a placeholder, and always takes the OTHER
// operator than the group it sits in (the same one would bind nothing).
//
// Each move returns the new ROOT, or null when it cannot happen here;
// `outlineMoves` says what each would do, so a menu line cannot promise what
// the move does not do.

export type CondOp = CondGroup["op"];

export function otherOp(op: CondOp): CondOp {
  return op === "and" ? "or" : "and";
}

/** Where a term stands: its group and its index there. The root stands in
 *  nothing (`parent` null). Null = not in this condition. */
export function spotOf(
  root: CondGroup,
  id: string,
): { term: CondTerm; parent: CondGroup | null; index: number } | null {
  if (root.id === id) return { term: root, parent: null, index: -1 };
  const walk = (g: CondGroup): ReturnType<typeof spotOf> => {
    for (let i = 0; i < g.terms.length; i++) {
      const t = g.terms[i];
      if (t.id === id) return { term: t, parent: g, index: i };
      const deep = t.t === "group" ? walk(t) : null;
      if (deep) return deep;
    }
    return null;
  };
  return walk(root);
}

/** `root` with group `id` (the root included) passed through `f`. */
function editGroup(root: CondGroup, id: string, f: (g: CondGroup) => CondGroup): CondGroup {
  if (root.id === id) return f(root);
  return { ...root, terms: root.terms.map((t) => (t.t === "group" ? editGroup(t, id, f) : t)) };
}

/**
 * Group `id` after a term left it. A NESTED group left holding one term melts
 * into that term — its NOT flips the term's, its off switch carries — and one
 * left with none goes, which may leave ITS group holding one. The ROOT is the
 * condition itself and stays: left holding a single group it takes that
 * group's operator and terms under its own id (a drag or a trace aimed at it
 * still lands) — an off group's terms stay off, as the root has no switch to
 * carry it — and left holding a single line it simply binds nothing.
 * A COUNTING group never melts: its one line is still asked of each unit.
 */
export function settleGroup(root: CondGroup, id: string): CondGroup {
  const spot = spotOf(root, id);
  if (!spot || spot.term.t !== "group") return root;
  const g = spot.term;
  if (!spot.parent) {
    const only = g.terms.length === 1 ? g.terms[0] : null;
    if (only?.t !== "group" || only.count || g.count) return g;
    const terms = only.off ? only.terms.map((t) => withOff(t, true)) : only.terms;
    return withNot({ ...g, op: only.op, terms }, !!g.not !== !!only.not);
  }
  if (g.terms.length > 1 || (g.count && g.terms.length)) return root;
  const into = g.terms.map((t) => withOff(withNot(t, !!t.not !== !!g.not), !!t.off || !!g.off));
  const next = editGroup(root, spot.parent.id, (p) => ({
    ...p,
    terms: p.terms.flatMap((t) => (t.id === id ? into : [t])),
  }));
  return into.length ? next : settleGroup(next, spot.parent.id);
}

/** MOVE IN: into the group above when the term above is a group (as its last
 *  line), else a new group of the two, bound by the other operator. Null at
 *  the top of a group, and where the two ARE the group (that is a flip of
 *  its operator, which its pill does). */
export function moveIn(root: CondGroup, id: string): CondGroup | null {
  const spot = spotOf(root, id);
  if (!spot?.parent || spot.index === 0) return null;
  const p = spot.parent;
  const i = spot.index;
  const above = p.terms[i - 1];
  if (above.t === "group") {
    const next = editGroup(root, p.id, (g) => ({
      ...g,
      terms: g.terms
        .filter((t) => t.id !== id)
        .map((t) =>
          t.id === above.id && t.t === "group" ? { ...t, terms: [...t.terms, spot.term] } : t,
        ),
    }));
    return settleGroup(next, p.id);
  }
  if (p.terms.length === 2) return null;
  const pair: CondGroup = { t: "group", id: uid(), op: otherOp(p.op), terms: [above, spot.term] };
  return editGroup(root, p.id, (g) => ({
    ...g,
    terms: [...g.terms.slice(0, i - 1), pair, ...g.terms.slice(i + 1)],
  }));
}

/** MOVE OUT: the term stands right after its group. On the top level the
 *  rest becomes one group (keeping the root's NOT) and the two are bound by
 *  the other operator — "or(a, b, c)" becomes "and(or(a, b), c)". Null for
 *  the root itself, and on a top level of two: that is a flip of its
 *  operator, which its pill does. */
export function moveOut(root: CondGroup, id: string): CondGroup | null {
  const spot = spotOf(root, id);
  if (!spot?.parent) return null;
  const g = spot.parent;
  const up = spotOf(root, g.id)!;
  // Out of the group that counts, a line about its units says whom itself.
  const freed =
    g.count && !(up.parent && countWithin(root, up.parent.id))
      ? uncounted(spot.term, g.count)
      : spot.term;
  if (!up.parent) {
    if (g.terms.length < 3) return null;
    const rest: CondGroup = { ...g, id: uid(), terms: g.terms.filter((t) => t.id !== id) };
    const top: CondGroup = { t: "group", id: g.id, op: otherOp(g.op), terms: [rest, freed] };
    return settleGroup(top, rest.id);
  }
  const next = editGroup(root, up.parent.id, (p) => ({
    ...p,
    terms: p.terms.flatMap((t) =>
      t.id === g.id ? [{ ...g, terms: g.terms.filter((x) => x.id !== id) }, freed] : [t],
    ),
  }));
  return settleGroup(next, g.id);
}

/** TAKE APART: a nested group's terms stand in its place, joining the group
 *  around it (an off group's terms stay off). Null for a negated group and
 *  a counting one — its NOT or its count would go without a word. */
export function takeApart(root: CondGroup, id: string): CondGroup | null {
  const spot = spotOf(root, id);
  const g = spot?.term;
  if (!spot?.parent || g?.t !== "group" || g.not || g.count) return null;
  const terms = g.off ? g.terms.map((t) => withOff(t, true)) : g.terms;
  return editGroup(root, spot.parent.id, (p) => ({
    ...p,
    terms: p.terms.flatMap((t) => (t.id === id ? terms : [t])),
  }));
}

/** MAKE A GROUP: a line becomes a group of its own,
 *  bound by the other operator than the group it sits in, so the line its
 *  "+" adds next joins it by that word. The one place a group holds a single
 *  term on purpose: it settles like any other once a move or a removal
 *  touches it. Null for the root and for a group. */
export function groupOne(root: CondGroup, id: string): CondGroup | null {
  const spot = spotOf(root, id);
  if (!spot?.parent || spot.term.t === "group") return null;
  const p = spot.parent;
  const one: CondGroup = { t: "group", id: uid(), op: otherOp(p.op), terms: [spot.term] };
  return editGroup(root, p.id, (g) => ({
    ...g,
    terms: g.terms.map((t) => (t.id === id ? one : t)),
  }));
}

/** A line OUTSIDE the whole condition: what the root holds becomes one group
 *  and `term` joins it by the other operator. The root keeps its id. Null
 *  while the root binds nothing — a line added inside does the same. */
export function addOutside(root: CondGroup, term: CondTerm): CondGroup | null {
  if (root.terms.length < 2) return null;
  return {
    t: "group",
    id: root.id,
    op: otherOp(root.op),
    terms: [{ ...root, id: uid() }, term],
  };
}

/** Takes a term out of the condition; the group it left settles. Null for
 *  the root — the skill priority or the rule it belongs to deletes that. */
export function removeTerm(root: CondGroup, id: string): CondGroup | null {
  const spot = spotOf(root, id);
  if (!spot?.parent) return null;
  const next = editGroup(root, spot.parent.id, (g) => ({
    ...g,
    terms: g.terms.filter((t) => t.id !== id),
  }));
  return settleGroup(next, spot.parent.id);
}

/** One move as a menu says it: the line under the verb, and whether the move
 *  is off here (the line then says why). */
export type MoveSay = { off: boolean; say: I18nKey };

/** What Move in, Move out and Take apart would do to term `id` — the same
 *  reading of the rules the moves themselves make. Take apart is null for a
 *  line; everything is null for the root, which has no menu. */
export function outlineMoves(
  root: CondGroup,
  id: string,
): { in: MoveSay; out: MoveSay; apart: MoveSay | null } | null {
  const spot = spotOf(root, id);
  if (!spot?.parent) return null;
  const p = spot.parent;
  const and = (op: CondOp) => op === "and";
  const above = spot.index > 0 ? p.terms[spot.index - 1] : null;
  const moveInSay: MoveSay = !above
    ? { off: true, say: "cond.move.inTop" }
    : above.t === "group"
      ? {
          off: false,
          say:
            p.terms.length > 2 || p.count
              ? "cond.move.inGroup"
              : and(p.op)
                ? "cond.move.inGroupGoesAnd"
                : "cond.move.inGroupGoesOr",
        }
      : p.terms.length === 2
        ? { off: true, say: and(p.op) ? "cond.move.pairAnd" : "cond.move.pairOr" }
        : { off: false, say: and(otherOp(p.op)) ? "cond.move.inNewAnd" : "cond.move.inNewOr" };
  const top = spotOf(root, p.id)!.parent === null;
  const moveOutSay: MoveSay = top
    ? p.terms.length < 2
      ? { off: true, say: "cond.move.outOnly" }
      : p.terms.length === 2
        ? { off: true, say: and(p.op) ? "cond.move.pairAnd" : "cond.move.pairOr" }
        : { off: false, say: and(otherOp(p.op)) ? "cond.move.outRestAnd" : "cond.move.outRestOr" }
    : {
        off: false,
        say:
          p.terms.length > 2 || p.count
            ? "cond.move.outAfter"
            : and(p.op)
              ? "cond.move.outAfterGoesAnd"
              : "cond.move.outAfterGoesOr",
      };
  const t = spot.term;
  const apart: MoveSay | null =
    t.t !== "group"
      ? null
      : t.not
        ? { off: true, say: "cond.apartNot" }
        : t.count
          ? { off: true, say: "cond.apartCount" }
          : { off: false, say: and(p.op) ? "cond.apartAnd" : "cond.apartOr" };
  return { in: moveInSay, out: moveOutSay, apart };
}

export type IfNode = PlanNode & { kind: "if" };

/** The IF's ELSE stands: it holds skill priorities, or was opened empty (`elseOpen`). */
export const elseStands = (n: IfNode): boolean => n.else.length > 0 || n.elseOpen === true;

/** An ELSE that is ONE IF — it reads as the block's next arm, ELSE IF. */
export const elseIsIf = (n: IfNode): boolean => n.else.length === 1 && n.else[0].kind === "if";

/** A fresh IF is EMPTY: no condition, no skill priority, no
 *  ELSE — every line of it is the user's own. Its rail says an empty
 *  condition never holds and how to add one, and its THEN lane how to fill
 *  it; until then it decides nothing. */
export function newIfNode(): IfNode {
  return {
    kind: "if",
    id: uid(),
    cond: groupOf(),
    then: [],
    else: [],
  };
}

export function newAutoNode(): PlanNode {
  return { kind: "auto", id: uid() };
}

export function newBestNode(): PlanNode {
  return { kind: "best", id: uid() };
}

export function newGiveUpNode(): PlanNode {
  return { kind: "giveup", id: uid() };
}

export function newA1Node(): PlanNode {
  return { kind: "a1", id: uid(), target: { t: "gameDefault" } };
}

/** Which targets a skill aiming at `side` may take; null side (unknown)
 *  allows all. A revive and a heal are BOTH "ally" skills, and swapping their
 *  targets crashes the fight either way — so the living and the fallen gate
 *  apart. An aimed revive that also acts on the living (`anyAlly`) takes both. */
export function sideAllows(side: TargetSide | null) {
  return {
    enemy: side !== "ally" && side !== "deadAlly" && side !== "anyAlly" && side !== "selfcast",
    ally: side !== "enemy" && side !== "deadAlly",
    dead: side !== "enemy" && side !== "selfcast" && side !== "ally",
  };
}

/** Whether `target` may stay on a skill aiming at `side` — what the target
 *  chip marks illegal, and what a skill switch keeps rather than re-seeds. */
export function targetFitsSide(
  target: TargetPolicy,
  side: TargetSide | null,
  excludesSelf = false,
): boolean {
  const ok = sideAllows(side);
  switch (target.t) {
    case "gameDefault":
      return true;
    case "self":
      // The caster is a living ally: an enemy skill refuses her too.
      return ok.ally && !excludesSelf;
    case "allyChamp":
      return ok.ally;
    case "deadAlly":
    case "deadChamp":
      return ok.dead;
    case "where":
      return target.side === "ally" ? ok.ally : ok.enemy;
    default:
      return ok.enemy;
  }
}

/**
 * A CAST's default target follows the skill's SIDE (the bridge's
 * `hero_kit` side): an ally skill aimed at an enemy is refused by the
 * battle engine and a retry ends the fight (BACKLOG B1b) — so a fresh cast
 * never starts on the wrong side. Unknown side = the game's own default.
 */
export function newCastForSide(
  champ: ChampRef,
  skill: number,
  side: TargetSide | null,
  excludesSelf = false,
): PlanNode {
  const target: TargetPolicy =
    side === "ally"
      ? // The weakest ally — a self-excluded skill's own caster is already
        // out: `resolveTarget` drops it from the ally pool.
        sideTarget("ally")
      : side === "deadAlly" || side === "anyAlly"
        ? // A revive wants a CORPSE: the weakest ally would hand the engine a
          // LIVING hero, which builds a command it then throws on. One that
          // also takes the living still starts on its revive.
          { t: "deadAlly", pick: "firstFallen" }
        : side === "selfcast" && !excludesSelf
          ? { t: "self" }
          : { t: "gameDefault" };
  return {
    kind: "cast",
    id: uid(),
    champ: { type_id: champ.type_id, name: champ.name, ...(champ.nth ? { nth: champ.nth } : {}) },
    skill,
    target,
  };
}

/**
 * A plan's STARTING SHAPE for a place: a first draft
 * to edit, never a recommendation.
 *
 * Phases are cut by the mode's own clock, since no place declares a round
 * count (a `stage`'s `round` is the campaign rung): Hydra and the arenas run
 * one round, so no IF at all; Chimera by its forms; everything
 * else by `ROUNDS_DEFAULT` battle rounds — wrong less often than an empty
 * board is useless.
 *
 * A1 is never written: the trailing `auto` skill priority plays it.
 */
const ROUNDS_DEFAULT = 3;

/** The arena places' tags (FightPlace `t`) — the one list of them. */
const ARENA_TAGS = ["arena", "arena3x3", "liveArena"] as const;
export type ArenaTag = (typeof ARENA_TAGS)[number];
/** The arenas — Classic, Tag Team, Live Arena: a battle against a player,
 *  whose battle goal is always to win, so it has no battle goal of its own to set
 *  and no rounds to seed. By place KIND, so not Siege —
 *  `placeIsPvp` (fightPlace.ts) is the SSOT's PvP, Siege included. */
export const isArenaPlace = (place: FightPlace | null | undefined): boolean =>
  ARENA_TAGS.some((t) => t === place?.t);

/** The Hydra's place: heads that regrow, each champion once per rotation,
 *  six columns, no rounds to seed. */
export const isHydraPlace = (place: FightPlace | null | undefined): boolean =>
  place?.t === "clanBoss" && place.boss === "hydra";

/** One entry per seeded IF; EMPTY = a one-round mode, no IF at all. */
function seedPhases(place: FightPlace | null): CondGroup[] {
  const cond = (metric: MetricRef, subject: SubjectRef, cmp: Cmp, n: number): Cond => ({
    t: "cond",
    id: uid(),
    subject,
    metric,
    cmp,
    value: { v: "lit", n },
  });
  if (place?.t === "clanBoss" && place.boss === "chimera") {
    // One branch per FORM: each form's turns are
    // spread over the fight, so a branch reads the form, not a turn band.
    const battle: SubjectRef = { s: "battle" };
    return CHIMERA_FORMS.map((form) =>
      groupOf([cond({ m: "chimeraForm", form }, battle, "gte", 1)]),
    );
  }
  if (isHydraPlace(place) || isArenaPlace(place)) return [];
  const battle: SubjectRef = { s: "battle" };
  return Array.from({ length: ROUNDS_DEFAULT }, (_, i) =>
    groupOf([cond({ m: "round" }, battle, "eq", i + 1)]),
  );
}

/**
 * ONE form's skills as a seeded phase casts them: biggest slot first, never
 * A1. THE METAMORPH GOES LAST: it spends the turn, so
 * casting it first would waste the first body's opener. It is found by its
 * effect (`metamorph`), not its slot — four Mythicals carry it off A4.
 */
function seedOrder(kit: PlanSkill[], form: number): PlanSkill[] {
  const own = kit
    .map((s, at) => ({ s, slot: slotInForm(kit, at) }))
    .filter(({ s, slot }) => (s.form ?? 1) === form && !s.passive && slot > 1);
  // By `slotInForm`, so what the seed calls A3 is the tile labelled A3.
  const big = own.filter(({ s }) => !s.metamorph).sort((x, y) => y.slot - x.slot);
  return [...big, ...own.filter(({ s }) => s.metamorph)].map(({ s }) => s);
}

/** One champion's seeded casts: each body in turn, so the first body's
 *  openers, then the skill that changes her, then the second body's. */
function seedCasts(champ: ChampRef, kit: PlanSkill[]): PlanNode[] {
  const forms = [...new Set(kit.map((s) => s.form ?? 1))].sort((x, y) => x - y);
  return forms.flatMap((form) =>
    seedOrder(kit, form).map((s) => newCastForSide(champ, s.type_id, s.side, s.excludesSelf)),
  );
}

/** The members a seed casts for, in FIELD order and one per slot, `nth` set
 *  only where a champion is fielded twice — the rule a dragged face follows. */
export function seedMembers(team: FieldedTeam): ChampRef[] {
  const nth = new Map<string, number>();
  return team.slots.map((slot) => {
    const k = champKey(slot.type_id);
    const n = (nth.get(k) ?? 0) + 1;
    nth.set(k, n);
    return {
      type_id: slot.type_id,
      name: slot.name,
      ...(fieldedCopies(team, slot.type_id) > 1 ? { nth: n } : {}),
    };
  });
}

/**
 * The seeded plan for a team: its place's phases, each holding every
 * member's big skills, then one `auto` skill priority so an unclaimed turn still plays.
 * A champion whose kit has not landed contributes nothing.
 */
export function seedPlan(
  place: FightPlace | null,
  members: readonly ChampRef[],
  kits: (typeId: number) => PlanSkill[],
): PlanNode[] {
  const casts = members.flatMap((m) => seedCasts(m, kits(m.type_id)));
  if (casts.length === 0) return [];
  const phases = seedPhases(place);
  const skillPriorities: PlanNode[] =
    phases.length === 0
      ? casts
      : phases.map((cond) => ({
          kind: "if",
          id: uid(),
          cond,
          // Fresh ids per phase: one node in two branches is edited in both.
          then: reassignIds(structuredClone(casts)),
          else: [],
        }));
  return [...skillPriorities, newAutoNode()];
}

/**
 * The skill priority kinds a plan can hold, as ONE list — the decision board's palette
 * and its tree rows both read it, so a new skill priority kind is one entry here plus
 * its evaluator case, never a new button. Giving up lives in BOTH languages:
 * a fight rule (`FieldedTeam.battleGoal`) watches the whole
 * fight after every turn, while the GIVE UP skill priority lets the tree end it on the
 * acting champion's turn ("my nuker's opener missed — this run is dead").
 * The game has no "skip", so "let the game play this turn" is the one way
 * to yield a turn without ending the fight.
 */
export type NodeKindInfo = {
  kind: PlanNode["kind"];
  /** The row's keyword ("IF", "CAST", "AUTO", "A1") — the plan language's own
   *  vocabulary, spelled the same in every language. */
  keyword: string;
  /** What the palette calls it — a catalog KEY, translated where it renders. */
  label: I18nKey;
  /** What the row says after the keyword (leaves without fields); a catalog
   *  KEY, or null where the row says nothing extra. */
  detail: I18nKey | null;
  create: (() => PlanNode) | null;
  soon?: string;
};

export const NODE_KINDS: readonly NodeKindInfo[] = [
  { kind: "if", keyword: "IF", label: "plan.kind.ifMid", detail: null, create: newIfNode },
  // Casts come from the kit half of the palette, one per skill — so this
  // entry names the row but is never offered as a bare skill priority.
  { kind: "cast", keyword: "CAST", label: "plan.kind.castMid", detail: null, create: null },
  {
    kind: "a1",
    keyword: "A1",
    label: "plan.kind.a1Mid",
    detail: "plan.kind.a1Detail",
    create: newA1Node,
  },
  {
    kind: "best",
    keyword: "BEST",
    label: "plan.kind.bestMid",
    detail: "plan.kind.bestDetail",
    create: newBestNode,
  },
  {
    kind: "auto",
    keyword: "AUTO",
    label: "plan.kind.autoMid",
    detail: "plan.kind.autoDetail",
    create: newAutoNode,
  },
  {
    kind: "giveup",
    keyword: "GIVE UP",
    label: "plan.kind.giveUpMid",
    detail: "plan.kind.giveUpDetail",
    create: newGiveUpNode,
  },
];

export function nodeKindInfo(kind: PlanNode["kind"]): NodeKindInfo {
  return NODE_KINDS.find((k) => k.kind === kind) ?? NODE_KINDS[0];
}

/** How many copies of a champion this team FIELDS — what the editor's
 *  copy chips count against (the battle counts its own board). */
export function fieldedCopies(l: FieldedTeam, typeId: number): number {
  return l.slots.filter((s) => sameChamp(s.type_id, typeId)).length;
}

/** Whether a cast for this champion cannot fire — what turns its face red.
 *  A live board (`allies`) says who is really there; without one, a pool
 *  champion may yet be picked (Live Arena, a leg borrowing this plan), so
 *  only a champion the team lacks cannot. */
export function castsNowhere(
  l: Pick<FieldedTeam, "slots" | "bench">,
  allies: BattleUnit[] | null,
  typeId: number,
): boolean {
  if (allies) return champCopies(allies, typeId).length === 0;
  return ![...l.slots, ...l.bench].some((c) => sameChamp(c.type_id, typeId));
}

/** Champion re-binding for a fragment landing in ANOTHER team (a face copy
 *  or a cross-team paste): a copy binding this team cannot honour falls
 *  back to "any copy" — visible in the trace, never silently dropped. The
 *  champion itself always survives; `fieldProblems` names the unfielded. */
export function rebindNodes(nodes: PlanNode[], fielded: (typeId: number) => number): PlanNode[] {
  return nodes.map((n) => {
    if (n.kind === "if")
      return { ...n, then: rebindNodes(n.then, fielded), else: rebindNodes(n.else, fielded) };
    if (n.kind === "cast" && n.champ.nth && fielded(n.champ.type_id) < n.champ.nth) {
      return { ...n, champ: { type_id: n.champ.type_id, name: n.champ.name } };
    }
    return n;
  });
}

/** How many of the tree's casts this champion (this COPY, when `nth` is
 *  given) can act in — the team tile's pill. */
export function skillPrioritiesFor(nodes: PlanNode[], typeId: number, nth?: number): number {
  let n = 0;
  for (const node of walkNodes(nodes)) {
    if (node.kind !== "cast") continue;
    if (!sameChamp(node.champ.type_id, typeId)) continue;
    if (nth && node.champ.nth && node.champ.nth !== nth) continue;
    n++;
  }
  return n;
}

/** Every condition of a group, nested groups included. */
export function* walkTerms(g: CondGroup): Generator<Cond> {
  for (const term of g.terms) {
    if (term.t === "group") yield* walkTerms(term);
    else if (term.t === "cond") yield term;
  }
}

/** Walks every node of a tree (depth-first) — id lookups for drag/drop. */
export function* walkNodes(nodes: PlanNode[]): Generator<PlanNode> {
  for (const n of nodes) {
    yield n;
    if (n.kind === "if") {
      yield* walkNodes(n.then);
      yield* walkNodes(n.else);
    }
  }
}

/** A node anywhere in the tree, by id. */
export function findNode(nodes: PlanNode[], id: string): PlanNode | undefined {
  for (const n of walkNodes(nodes)) if (n.id === id) return n;
  return undefined;
}

/** Each skill priority's number: its place in the order the plan reads them, top down
 *  and into each lane (`walkNodes`) — what the Skill priorities card shows in the grip. */
export function skillPriorityNumbers(nodes: PlanNode[]): Map<string, number> {
  return new Map([...walkNodes(nodes)].map((n, i) => [n.id, i + 1]));
}

/** Each battle goal rule's number: Give up early's rules, then At the end's, top
 *  down — what the battle goal card shows in the grip, as `skillPriorityNumbers` for skill priorities. */
export function ruleNumbers(rules: Pick<BattleRules, "during" | "atEnd">): Map<string, number> {
  return new Map([...rules.during, ...rules.atEnd].map((r, i) => [r.id, i + 1]));
}

/** Whether a battle goal holds a rule in either lane, switched on or not. */
export function hasGoalRules(rules: Pick<BattleRules, "during" | "atEnd">): boolean {
  return rules.during.length > 0 || rules.atEnd.length > 0;
}

/** The battle goal rule `id` names, in either lane; undefined for none. */
export function battleGoalRule(
  rules: Pick<BattleRules, "during" | "atEnd">,
  id: string | null | undefined,
): FightRule | undefined {
  return id == null ? undefined : [...rules.during, ...rules.atEnd].find((r) => r.id === id);
}

/** The skill priority that ACTED among the fired ids — the first that is not an IF. */
export function actedSkillPriorityId(nodes: PlanNode[], fired: readonly string[]): string | null {
  for (const n of walkNodes(nodes)) if (n.kind !== "if" && fired.includes(n.id)) return n.id;
  return null;
}

/** The number (`skillPriorityNumbers`) of the skill priority that acted in `trace`; 0 = none. */
export function firedSkillPriorityNo(nodes: PlanNode[], trace: EvalTrace): number {
  const id = actedSkillPriorityId(nodes, [...trace.fired]);
  return id == null ? 0 : (skillPriorityNumbers(nodes).get(id) ?? 0);
}

/** Where a list sits in the tree: each segment names the IF that holds it
 *  and which lane; empty = the root list. */
export type NodePath = { parentId: string; branch: "then" | "else" }[];

export function findNodePath(nodes: PlanNode[], id: string, path: NodePath = []): NodePath | null {
  for (const n of nodes) {
    if (n.id === id) return path;
    if (n.kind === "if") {
      const t = findNodePath(n.then, id, [...path, { parentId: n.id, branch: "then" }]);
      if (t) return t;
      const e = findNodePath(n.else, id, [...path, { parentId: n.id, branch: "else" }]);
      if (e) return e;
    }
  }
  return null;
}

/** The list a path points at (the root, or an IF's then/else). */
export function listAtPath(nodes: PlanNode[], path: NodePath): PlanNode[] {
  let list = nodes;
  for (const seg of path) {
    const parent = list.find((n) => n.id === seg.parentId);
    if (!parent || parent.kind !== "if") return list;
    list = parent[seg.branch];
  }
  return list;
}

/** Rebuilds the tree with the list at `path` replaced — immutable. */
export function replaceListAtPath(nodes: PlanNode[], path: NodePath, next: PlanNode[]): PlanNode[] {
  if (path.length === 0) return next;
  const [seg, ...rest] = path;
  return nodes.map((n) =>
    n.id === seg.parentId && n.kind === "if"
      ? { ...n, [seg.branch]: replaceListAtPath(n[seg.branch], rest, next) }
      : n,
  );
}

export function removeNode(nodes: PlanNode[], id: string): PlanNode[] {
  return nodes
    .filter((n) => n.id !== id)
    .map((n) =>
      n.kind === "if" ? { ...n, then: removeNode(n.then, id), else: removeNode(n.else, id) } : n,
    );
}

/** True when `id` sits under `ancestorId` (or is it) — a node is never
 *  dropped into its own subtree. */
export function isWithin(nodes: PlanNode[], ancestorId: string, id: string): boolean {
  const anc = findNode(nodes, ancestorId);
  if (!anc) return false;
  return [...walkNodes([anc])].some((n) => n.id === id);
}

/**
 * Moves a node (with its subtree) so it lands in the list at `path` at
 * `index`. The index is read against the list AFTER the node has left
 * wherever it was — the one rule that keeps "drop above the next sibling"
 * and "drop into a lane" from disagreeing by one.
 */
export function moveNode(nodes: PlanNode[], id: string, path: NodePath, index: number): PlanNode[] {
  const node = findNode(nodes, id);
  if (!node) return nodes;
  if (path.some((seg) => isWithin([node], node.id, seg.parentId))) return nodes;
  const without = removeNode(nodes, id);
  const list = listAtPath(without, path);
  const at = Math.max(0, Math.min(index, list.length));
  return replaceListAtPath(without, path, [...list.slice(0, at), node, ...list.slice(at)]);
}

/** A GAP index ("before the item now at `gap`") converted to the index
 *  `moveNode` / a post-removal splice expects — within the same list a
 *  downward move overshoots by one otherwise. */
export function gapToIndex(from: number, gap: number): number {
  return from >= 0 && gap > from ? gap - 1 : gap;
}

/** Inserts a fresh node into the list at `path` (at the end when no index). */
export function insertNode(
  nodes: PlanNode[],
  node: PlanNode,
  path: NodePath,
  index?: number,
): PlanNode[] {
  const list = listAtPath(nodes, path);
  const at = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  return replaceListAtPath(nodes, path, [...list.slice(0, at), node, ...list.slice(at)]);
}

// ------------------------ every condition of a team -------------------------

/** Every condition of a plan, in tree order: each IF's, and each group of
 *  each skill priority's own lines. */
export function planConds(nodes: PlanNode[]): CondGroup[] {
  return [...walkNodes(nodes)].flatMap((n) => {
    if (n.kind === "if") return [n.cond];
    if (!isLineSkillPriority(n)) return [];
    const aim = "target" in n ? targetCond(n.target) : null;
    return [...(n.lines ?? []).flatMap(lineGroups), ...(aim ? [aim] : [])];
  });
}

/** Adds the id of `g` and of every term under it, groups included. */
function addGroupIds(ids: Set<string>, g: CondGroup): void {
  ids.add(g.id);
  for (const term of g.terms) {
    if (term.t === "group") addGroupIds(ids, term);
    else ids.add(term.id);
  }
}

/** Every id a plan and its named conditions hold — each skill priority, each skill priority's
 *  own line, each term of each condition (groups included): what the board
 *  diffs to see what an edit ADDED (`useArrivals`). */
export function planIds(nodes: PlanNode[], named: NamedCond[]): Set<string> {
  const ids = new Set<string>();
  const group = (g: CondGroup) => addGroupIds(ids, g);
  for (const n of walkNodes(nodes)) {
    ids.add(n.id);
    if (isLineSkillPriority(n)) for (const l of n.lines ?? []) ids.add(l.id);
  }
  planConds(nodes).forEach(group);
  for (const n of named) {
    ids.add(n.id);
    group(n.cond);
  }
  return ids;
}

/** Every id a team's battle goal holds — each rule of both lanes and each term of
 *  its condition — as `planIds` says it for the plan. */
export function rulesIds(rules: BattleRules): Set<string> {
  const ids = new Set<string>();
  for (const r of [...rules.during, ...rules.atEnd]) {
    ids.add(r.id);
    addGroupIds(ids, r.cond);
  }
  return ids;
}

/** A plan with every condition `planConds` lists passed through `f`. */
export function mapPlanConds(nodes: PlanNode[], f: (g: CondGroup) => CondGroup): PlanNode[] {
  return nodes.map((n) =>
    n.kind === "if"
      ? { ...n, cond: f(n.cond), then: mapPlanConds(n.then, f), else: mapPlanConds(n.else, f) }
      : isLineSkillPriority(n)
        ? mapTargetCond(n.lines ? { ...n, lines: n.lines.map((l) => mapLineGroups(l, f)) } : n, f)
        : n,
  );
}

/** The parts of a team that hold conditions. */
export type CondHolder = Pick<TeamBattle, "plan" | "battleGoal" | "named">;

/** Every condition of a team: the plan's, the battle goal's rules', and each named
 *  condition's own. */
export function teamConds(b: CondHolder): CondGroup[] {
  return [
    ...planConds(b.plan),
    ...b.battleGoal.during.map((r) => r.cond),
    ...b.battleGoal.atEnd.map((r) => r.cond),
    ...b.named.map((n) => n.cond),
  ];
}

/** A team with every condition `teamConds` lists passed through `f` — the
 *  ONE patch a change across the plan, the battle goal and the named conditions
 *  makes (two patches in one gesture would each start from the old team). */
export function mapTeamConds(b: CondHolder, f: (g: CondGroup) => CondGroup): CondHolder {
  const rule = (r: FightRule): FightRule => ({ ...r, cond: f(r.cond) });
  return {
    plan: mapPlanConds(b.plan, f),
    battleGoal: {
      ...b.battleGoal,
      during: b.battleGoal.during.map(rule),
      atEnd: b.battleGoal.atEnd.map(rule),
    },
    named: b.named.map((n) => ({ ...n, cond: f(n.cond) })),
  };
}

export function mapNodes(nodes: PlanNode[], f: (n: PlanNode) => PlanNode): PlanNode[] {
  return nodes.map((n) => {
    const m = f(n);
    return m.kind === "if" ? { ...m, then: mapNodes(m.then, f), else: mapNodes(m.else, f) } : m;
  });
}

/** A team with every champion OF OURS its plan, battle goal and named
 *  conditions name passed through `f` — who casts, whom a cast aims at, whom
 *  a line asks about. Enemies are counted on the board and stay. */
export function mapOurChamps(b: CondHolder, f: <C extends ChampRef>(c: C) => C): CondHolder {
  const subject = (s: SubjectRef): SubjectRef =>
    s.s === "ally" && s.pick.p === "champ" ? { ...s, pick: f(s.pick) } : s;
  const metric = (m: MetricRef): MetricRef => (m.m === "acting" && m.name ? f(m) : m);
  const cond = (g: CondGroup): CondGroup =>
    mapRefs(
      mapConds(g, (c) => ({
        ...c,
        subject: subject(c.subject),
        metric: metric(c.metric),
        value:
          c.value.v === "ref"
            ? { ...c.value, subject: subject(c.value.subject), metric: metric(c.value.metric) }
            : c.value,
      })),
      (r) => (r.who ? { ...r, who: f(r.who) } : r),
    );
  const target = (p: TargetPolicy): TargetPolicy => {
    if (p.t === "allyChamp" || p.t === "deadChamp") return { ...p, order: p.order.map(f) };
    if (p.t === "where" && p.side === "ally" && p.by && "order" in p.by)
      return { ...p, by: { order: p.by.order.map(f) } };
    return p;
  };
  const out = mapTeamConds(b, cond);
  return {
    ...out,
    plan: mapNodes(out.plan, (n) => {
      const aimed = "target" in n ? { ...n, target: target(n.target) } : n;
      return aimed.kind === "cast" ? { ...aimed, champ: f(aimed.champ) } : aimed;
    }),
  };
}

/** How many lines of the team stand for named condition `id`. */
export function namedUses(b: CondHolder, id: string): number {
  const count = (g: CondGroup): number =>
    g.terms.reduce(
      (n, t) => n + (t.t === "ref" ? (t.ref === id ? 1 : 0) : t.t === "group" ? count(t) : 0),
      0,
    );
  return teamConds(b).reduce((n, g) => n + count(g), 0);
}

/** A name no named condition of the team has yet, rolled from the
 *  condition words ("Crimson Signal"), never "Condition 3". */
export function freshNamedName(named: readonly NamedCond[]): string {
  return suggestName(
    named.map((x) => x.name),
    "condition",
  ).name;
}

/** The group `groupId` as `nameGroup` would name it, wherever in the team it
 *  stands; null = no such group, a named condition's own top group (it
 *  would only stand for itself), or one that speaks of the units a group
 *  around it counts (a name is read anywhere, where nobody is counted). */
export function groupToName(b: CondHolder, groupId: string): CondGroup | null {
  if (b.named.some((n) => n.cond.id === groupId)) return null;
  for (const g of teamConds(b)) {
    const t = g.id === groupId ? g : findTerm(g, groupId);
    if (t?.t === "group") return readsCounted(t) ? null : t;
  }
  return null;
}

/**
 * GIVES GROUP `groupId` A NAME, wherever in the team it stands: the group
 * becomes the named condition's definition, and its place is taken by a line
 * that stands for it, carrying the group's switch. A WHOLE condition (an IF's,
 * a line's, a target's) keeps its place and holds that one line; its NOT goes
 * with the definition. Null = no such group.
 */
export function nameGroup(
  b: CondHolder,
  groupId: string,
  name: string,
): { team: CondHolder; id: string } | null {
  const hit: { cond: CondGroup | null } = { cond: null };
  const id = uid();
  const swap = (g: CondGroup): CondGroup => ({
    ...g,
    terms: g.terms.map((t) => {
      if (t.t !== "group") return t;
      if (t.id !== groupId) return swap(t);
      hit.cond = withOff(t, false);
      return withOff<CondRef>({ t: "ref", id: uid(), ref: id }, t.off === true);
    }),
  });
  const whole = (g: CondGroup): CondGroup => {
    if (g.id !== groupId) return swap(g);
    hit.cond = { ...withOff(g, false), id: uid() };
    const { count: _named, ...rest } = withNot(g, false);
    return { ...rest, terms: [{ t: "ref", id: uid(), ref: id }] };
  };
  if (!groupToName(b, groupId)) return null;
  const team = mapTeamConds(b, whole);
  if (!hit.cond) return null;
  return { team: { ...team, named: [...team.named, { id, name, cond: hit.cond }] }, id };
}

/** "self" in a named condition's lines, said of `who` instead — what a line
 *  with "about whom" means when it is written out. */
function aboutWhom(g: CondGroup, who: ChampRef): CondGroup {
  const subject: SubjectRef = { s: "ally", pick: { p: "champ", ...who } };
  const self = (s: SubjectRef) => (s.s === "self" ? subject : s);
  return mapRefs(
    mapConds(g, (c) => ({
      ...c,
      subject: self(c.subject),
      value: c.value.v === "ref" ? { ...c.value, subject: self(c.value.subject) } : c.value,
    })),
    (r) => (r.who ? r : { ...r, who }),
  );
}

/** A named-condition line WRITTEN OUT: the definition's lines, fresh ids,
 *  "about whom" said of that champion, the line's NOT and switch kept. A
 *  named condition no longer on the team gives nothing (null). */
export function inlineRef(r: CondRef, named: readonly NamedCond[]): CondGroup | null {
  const def = named.find((n) => n.id === r.ref);
  if (!def) return null;
  const g = freshGroupIds(structuredClone(def.cond));
  const bound = r.who ? aboutWhom(g, r.who) : g;
  return withOff(withNot(bound, !!bound.not !== !!r.not), r.off === true);
}

/** Named condition `id` taken off the team: every line that stood for it is
 *  written out in its place (`inlineRef`), so nothing the team does changes. */
export function removeNamed(b: CondHolder, id: string): CondHolder {
  const out = mapTeamConds(b, (g) =>
    mapRefs(g, (r) => (r.ref === id ? (inlineRef(r, b.named) ?? r) : r)),
  );
  return { ...out, named: out.named.filter((n) => n.id !== id) };
}

/**
 * Named conditions brought over from another team (`from`), with what they
 * use in turn — the ones `only` names, or all of them. A name this team
 * already has takes the SOURCE's definition and keeps its own id, so its
 * other lines follow (the source wins: what is copied must decide as it did
 * there). `remap` points copied lines at this team's ids.
 */
export function adoptNamed(
  into: readonly NamedCond[],
  from: readonly NamedCond[],
  only?: ReadonlySet<string>,
): { named: NamedCond[]; remap: (g: CondGroup) => CondGroup } {
  const want = new Set(only ?? from.map((n) => n.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const n of from)
      if (want.has(n.id))
        for (const r of refsIn(n.cond))
          if (!want.has(r)) {
            want.add(r);
            grew = true;
          }
  }
  const ids = new Map<string, string>();
  for (const n of from)
    if (want.has(n.id)) ids.set(n.id, into.find((x) => x.name === n.name)?.id ?? uid());
  const remap = (g: CondGroup) =>
    mapRefs(g, (r) => (ids.has(r.ref) ? { ...r, ref: ids.get(r.ref)! } : r));
  const copies = from
    .filter((n) => want.has(n.id))
    .map((n) => ({ id: ids.get(n.id)!, name: n.name, cond: remap(freshGroupIds(n.cond)) }));
  const byId = new Map(copies.map((c) => [c.id, c]));
  return {
    named: [
      ...into.map((n) => byId.get(n.id) ?? n),
      ...copies.filter((c) => !into.some((n) => n.id === c.id)),
    ],
    remap,
  };
}

/** Total node count (library card summary). */
export function countNodes(nodes: PlanNode[]): number {
  return nodes.reduce(
    (sum, n) => sum + 1 + (n.kind === "if" ? countNodes(n.then) + countNodes(n.else) : 0),
    0,
  );
}

// -------------------------------- evaluation --------------------------------

export type EvalInput = {
  /** The ACTING champion in this snapshot — whose turn it is. */
  unit: BattleUnit;
  /** EVERY unit of the own team (self included), dead ones among them — a
   *  revive has to be able to name whom it raises, and "ally X is dead" has
   *  to have an X to be false about. Anything that must not see the dead
   *  filters with `alive` at the point of use: that is the default for both
   *  target policies and condition subjects, and only the explicitly
   *  dead-facing ones opt out.
   *
   *  Note the asymmetry with `enemies` below — it is deliberate. */
  allies: BattleUnit[];
  /** LIVING enemies, and living-only by contract: `estimates[].perTarget` is
   *  positional against exactly this array (see `estimateFor`), so admitting
   *  the dead here would silently shift every damage estimate onto the wrong
   *  champion. Nothing needs it — a cast never targets a dead enemy — and
   *  side-wide metrics count the dead from `snapshot` instead. */
  enemies: BattleUnit[];
  snapshot: BattleSnapshot;
  /** Per-kit-skill damage estimates vs `enemies` (null = est conditions unknown). */
  estimates: SkillDamage[] | null;
  /** Fight-wide context (rules); absent = those metrics read as unknown. */
  fight?: FightContext;
  /** The unit a `where` target is weighing — what subject "it" reads.
   *  Absent outside a target's condition. */
  it?: BattleUnit;
  /** The unit a counting group is asking about — what subject "counted"
   *  reads. Absent outside one. */
  counted?: BattleUnit;
};

/** A condition's candidate: a unit, a whole side, or nothing (battle-wide). */
type Cand = BattleUnit | { side: "ally" | "enemy" } | null;
function isUnit(c: Cand): c is BattleUnit {
  return c != null && "hp" in c;
}

/**
 * The live kit skill a skill type id stands for, and where it sits in the
 * live kit (what the cast command takes). Absent = the champion cannot use
 * that skill right now — not in this form, or not in the kit at all.
 */
export function liveSkill(
  input: EvalInput,
  skillTypeId: number,
): { skill: BattleSkill | undefined; liveIndex: number } {
  const kit = kitSkills(input.unit);
  const i = planSkillIndex(kit, skillTypeId);
  return { skill: i >= 0 ? kit[i] : undefined, liveIndex: i };
}

export type Decision =
  /** `skill` = the skill's TYPE ID (labels); `liveIndex` = the live kit's,
   *  what the cast command takes. */
  | { action: "cast"; skill: number; liveIndex: number; target: BattleUnit | null; nodeId: string }
  /** nodeId null = nothing fired (implicit fallback: one-turn auto flick). */
  | { action: "auto"; nodeId: string | null }
  /** The BEST skill priority: the move is decided in the battle, by trying
   *  each on the shadow (`decideTurn`). */
  | { action: "best"; nodeId: string }
  /** The GIVE UP skill priority: give the fight up on this champion's turn. */
  | { action: "giveup"; nodeId: string };

/** What one condition actually compared — the editor's hover reads this
 *  ("37 < 50 → true") rather than recomputing. `unit` is the candidate the
 *  quantifier settled on (the n-th true one for AT LEAST n, the first false
 *  one for ALL, else the first); null for battle-wide metrics. */
export type CondDetail = {
  lhs: number | null;
  rhs: number | null;
  unit: BattleUnit | null;
  /** How many candidates the subject bound (0 = nobody matched). */
  candidates: number;
};

/**
 * A reason the evaluator states, as a DEFERRED catalog lookup rather than as
 * text: `evaluatePlan` is pure and runs outside the React tree (the runner,
 * the state badges, the backtest), so it cannot hold a `TranslateFn` without
 * dragging one through every one of its callers. It names the key and the
 * values that fill it, and [`reasonText`] turns that into words where a
 * surface renders it. A `policy` reason renders as [`targetLabel`] — the
 * target's own name IS the reason it resolved.
 */
export type PlanReason =
  /** `turn` = the skill priority was passed only because it is not its champion's
   *  (or that copy's) turn — a flag the board branches on, never the key. */
  | { r: "key"; key: I18nKey; params?: Record<string, string | number>; turn?: true }
  /** About the copy a skill priority names, said by [`reasonText`] (the
   *  evaluator has no `t`, and does not know what the team calls her). */
  | { r: "copy"; key: I18nKey; champ: ChampRef; turn?: true }
  | { r: "policy"; policy: TargetPolicy }
  /** One of the skill priority's OWN lines kept it back: which part said so (`group`
   *  = the group that was false or unread), so a hover can show that one
   *  condition with its values rather than a general "a line said no". */
  | { r: "line"; key: I18nKey; line: string; group: string };

/** A reason as words. The one door, so a hover and a blocked-cast note can
 *  never phrase the same reason two ways. */
export function reasonText(t: TranslateFn, reason: PlanReason): string {
  if (reason.r === "policy") return targetLabel(t, reason.policy, true);
  if (reason.r === "copy") return t(reason.key, { name: champPickLabel(t, reason.champ, "ally") });
  if (reason.r === "line") return t(reason.key);
  return t(reason.key, reason.params);
}

/** What a CAST's target policy resolved to — also read on hover, and the
 *  reason is the same one the blocked-cast note shows. */
export type TargetDetail = { unit: BattleUnit | null; ok: boolean; why: PlanReason };

export type EvalTrace = {
  decision: Decision;
  /** Truth per condition/group id — null = unknown (unreadable data). */
  truth: Map<string, boolean | null>;
  /** Node ids on the fired path (if-nodes traversed + the acting leaf). */
  fired: Set<string>;
  /** Skill priorities skipped this turn, with the reason — a CAST, an A1 or an AUTO
   *  held back, or any skill priority turned off. */
  blocked: Map<string, PlanReason>;
  /** Per condition id: the values that produced its truth. */
  values: Map<string, CondDetail>;
  /** Per cast node id: where its target policy landed (reached casts only). */
  targets: Map<string, TargetDetail>;
};

function stat(u: BattleUnit, name: string): number | null {
  const v = u.stats[name];
  return v === undefined ? null : v;
}

function maxHp(u: BattleUnit): number {
  // Effective ceiling — Destroy-Max-HP shrinks it, so "hp% below X" plan
  // conditions match what the game itself displays.
  return effectiveMaxHp(u);
}

export function hpPct(u: BattleUnit): number {
  return (u.hp / maxHp(u)) * 100;
}

const shieldOf = (u: BattleUnit): number =>
  u.effects.reduce((s, e) => s + (e.shield_value ?? 0), 0);

function unitEhp(u: BattleUnit): number {
  return ehp(u.hp, u.stats[ROLES.defence] ?? 0);
}

function alive(u: BattleUnit): boolean {
  return !isDead(u);
}

/** Whether a cast can land on `u`: alive, and not inside a Hydra head. A
 *  devoured champion is no target: aimed at, the
 *  cast went nowhere and the play-ahead broke off, where a dead target's
 *  skill priority is simply skipped. She still counts as alive everywhere else. */
function targetable(u: BattleUnit): boolean {
  return alive(u) && !isDevoured(u);
}

/** Whether anything in the plan reads a damage estimate — the metrics and the
 *  target policy that go through `estimateFor`. A plan that
 *  reads none is decided without them, and the runner skips the asking. */
export function planReadsEstimates(plan: TeamPlan): boolean {
  return /"[mt]":"(estMin|estMax|killable)"/.test(JSON.stringify([plan.nodes, plan.named]));
}

function estimateFor(
  input: EvalInput,
  skillTypeId: number | undefined,
  enemy: BattleUnit,
): { min: number; max: number } | null {
  if (!input.estimates || skillTypeId == null) return null;
  if (!providers.planReader.estimates(boardIsPvp(input.snapshot))) return null;
  const dmg = input.estimates.find((d) => d.skillTypeId === skillTypeId);
  const idx = input.enemies.indexOf(enemy);
  const est = dmg?.perTarget[idx];
  return est ? { min: est.min, max: est.max } : null;
}

/** Every unit of a side in a snapshot, dead ones included. */
function sideUnits(snap: BattleSnapshot, side: "ally" | "enemy"): BattleUnit[] {
  return snap.teams.find((t) => t.is_player === (side === "ally"))?.units ?? [];
}

/** 1 when `test` holds for the unit now, or — for `ever` — in any snapshot
 *  of the fight so far; null when `ever` is asked without a timeline. */
function unitEver(
  u: BattleUnit,
  when: When,
  input: EvalInput,
  test: (x: BattleUnit) => boolean,
): number | null {
  if (when === "now") return test(u) ? 1 : 0;
  const tl = input.fight?.timeline;
  if (!tl) return null;
  return tl.some((snap) => snap.teams.some((t) => t.units.some((x) => x.id === u.id && test(x)))) ||
    test(u)
    ? 1
    : 0;
}

/**
 * A metric's value for one candidate unit (null = unknown). Skill metrics
 * always read the plan champ's kit; battle metrics ignore the candidate.
 */
function metricValue(metric: MetricRef, c: Cand, input: EvalInput): number | null {
  const cand = isUnit(c) ? c : null;
  // An opponent's reading the game does not show in PvP is unknown.
  if (cand && !providers.planReader.reads(metric.m, boardIsPvp(input.snapshot)))
    if (!input.allies.some((a) => a.id === cand.id && a.owner_id === cand.owner_id)) return null;
  const side = c != null && !isUnit(c) ? c.side : null;
  const dead = (x: BattleUnit) => isDead(x);
  const ours = (x: BattleUnit) =>
    sideUnits(input.snapshot, "ally").some((a) => a.id === x.id && a.owner_id === x.owner_id);
  const prot = "prot" in metric ? metric.prot : undefined;
  // `ours` scans the ally side, so only a metric with a filter pays for it.
  const kept = (x: BattleUnit) => (prot ? protKept(x.effects, prot, ours(x)) : x.effects);
  const hasEffect = (kind: string, tier?: number) => (x: BattleUnit) =>
    kept(x).some((e) => effectMatches(e, kind, tier));
  // Side metrics count over EVERY unit of the side, dead ones included —
  // "team · dead" over the living would always be zero.
  const sum = (s: "ally" | "enemy", f: (u: BattleUnit) => number | null): number | null => {
    const vals = sideUnits(input.snapshot, s).map(f);
    return vals.some((v) => v === null) ? null : vals.reduce<number>((a, b) => a + (b ?? 0), 0);
  };
  switch (metric.m) {
    case "dead":
      if (side) return sum(side, (u) => unitEver(u, metric.when, input, dead));
      return cand ? unitEver(cand, metric.when, input, dead) : null;
    case "revivable":
      if (side) return sum(side, (u) => (isRevivable(u) ? 1 : 0));
      return cand ? (isRevivable(cand) ? 1 : 0) : null;
    case "effect":
      if (side)
        return sum(side, (u) =>
          unitEver(u, metric.when, input, hasEffect(metric.kind, metric.tier)),
        );
      return cand ? unitEver(cand, metric.when, input, hasEffect(metric.kind, metric.tier)) : null;
    case "damageDealt":
      return side ? sum(side === "ally" ? "enemy" : "ally", (u) => u.damage_taken) : null;
    case "damageTaken":
      if (side) return sum(side, (u) => u.damage_taken);
      return cand ? cand.damage_taken : null;
    case "wallclock":
      return input.fight?.elapsedS ?? null;
    case "trialsDone":
      return input.fight?.trials?.done ?? null;
    case "trial": {
      const ch = input.fight?.trials?.chains.find(
        (x) => x.chain.form === metric.chain.form && x.chain.index === metric.chain.index,
      );
      if (!ch) return null;
      return metric.q === "tier" ? ch.tier : metric.q === "done" ? (ch.done ? 1 : 0) : ch.progress;
    }
    case "chimeraForm":
      return chimeraFormHolds(metric, castClock(input.snapshot, "enemyTurn")) ? 1 : 0;
    case "outcome":
      return input.fight?.outcome == null ? null : input.fight.outcome === "won" ? 1 : 0;
    case "stat":
      return cand ? stat(cand, metric.stat) : null;
    case "hp":
      return cand ? cand.hp : null;
    case "hpPct":
      return cand ? hpPct(cand) : null;
    case "maxHpPct":
      return cand ? (maxHp(cand) / Math.max(1, baseMaxHp(cand))) * 100 : null;
    case "shieldPct":
      return cand ? (shieldOf(cand) / maxHp(cand)) * 100 : null;
    case "ehp":
      return cand ? unitEhp(cand) : null;
    case "maxHp":
      return cand ? maxHp(cand) : null;
    case "shield":
      return cand ? shieldOf(cand) : null;
    case "tmPct":
      return cand ? tmPercent(cand.turn_meter) : null;
    case "effectTurns": {
      if (!cand) return null;
      const turns = kept(cand)
        .filter((e) => effectMatches(e, metric.kind, metric.tier))
        .map((e) => e.turn_left);
      return turns.length ? Math.max(...turns) : 0;
    }
    case "effectTurnsSum": {
      const total = (u: BattleUnit) =>
        kept(u)
          .filter((e) => effectMatches(e, metric.kind, metric.tier))
          .reduce((n, e) => n + Math.max(0, e.turn_left), 0);
      if (side) return sum(side, total);
      return cand ? total(cand) : null;
    }
    case "effectCount": {
      const count = (u: BattleUnit) =>
        kept(u).filter((e) => effectMatches(e, metric.kind, metric.tier)).length;
      if (side) return sum(side, count);
      return cand ? count(cand) : null;
    }
    case "buffCount":
    case "debuffCount": {
      if (!cand) return null;
      const cat = metric.m === "buffCount" ? CATEGORIES.buff : CATEGORIES.debuff;
      const of = kept(cand).filter((e) => e.category === cat);
      return metric.kinds ? new Set(of.map((e) => e.kind)).size : of.length;
    }
    case "acting": {
      if (!sameChamp(input.unit.type_id, metric.type_id)) return 0;
      if (!metric.nth) return 1;
      const copies = champCopies(input.allies, metric.type_id);
      return copies[metric.nth - 1]?.id === input.unit.id ? 1 : 0;
    }
    // Skill metrics are a kit SLOT ("A2") read on the SUBJECT — the enemy the
    // condition names, or the actor when the subject is the actor. Slots are
    // positions in that unit's own live kit, so "the boss's A3 is ready" and
    // "my A2 is ready" are the same metric asked of different units.
    //
    // They used to read `input.unit` unconditionally, i.e. the actor whatever
    // the subject said: a rule about the Dragon's Scorch silently answered
    // about the champion taking the turn (BACKLOG B0 c). Every unit in a
    // snapshot carries its skills and cooldowns, enemies included, so there is
    // nothing to fetch — the subject was simply being ignored.
    case "skillReady": {
      const s = kitSkills(cand ?? input.unit)[metric.skill];
      return s ? (s.cooldown === 0 && !s.disabled ? 1 : 0) : null;
    }
    case "skillCooldown": {
      const s = kitSkills(cand ?? input.unit)[metric.skill];
      return s ? s.cooldown : null;
    }
    case "skillLocked": {
      const s = kitSkills(cand ?? input.unit)[metric.skill];
      return s ? (s.disabled ? 1 : 0) : null;
    }
    case "casts": {
      // Ours only: nobody records what the enemy casts.
      const u = cand ?? input.unit;
      const log = input.fight?.casts;
      const s = kitSkills(u)[metric.skill];
      if (!log || !s || !input.allies.some((a) => a.id === u.id)) return null;
      const since = metric.since;
      return log.filter(
        (r) =>
          r.unitId === u.id &&
          r.skillTypeId === s.type_id &&
          (!since || castClock(r.snap, since.clock) >= since.from),
      ).length;
    }
    case "estMin":
      return cand
        ? (estimateFor(input, kitSkills(input.unit)[metric.skill]?.type_id, cand)?.min ?? null)
        : null;
    case "estMax":
      return cand
        ? (estimateFor(input, kitSkills(input.unit)[metric.skill]?.type_id, cand)?.max ?? null)
        : null;
    case "turn":
      // The SUBJECT's own turns. `enemy · all` asking "> 2" means that enemy
      // has acted three times — reading the battle-wide tick here made the
      // condition fire off a number nobody chose (it counts both teams, so a
      // live Chimera read 57 while the boss itself had taken 3).
      if (side) return sum(side, (u) => u.turn_count);
      return cand ? cand.turn_count : null;
    case "battleTurn":
      return input.snapshot.current_turn;
    case "round":
      return input.snapshot.current_round;
    case "alliesAlive":
      return input.allies.filter(alive).length;
    case "enemiesAlive":
      return input.enemies.filter(alive).length;
    case "affinity":
      return cand ? affinityEdge(input.unit.type_id, cand.type_id) : null;
  }
}

/**
 * A condition's candidate units.
 *
 * Candidates are LIVING by default — "any ally under 50% HP" means a living
 * one, and a corpse reads 0% and would make it spuriously true. The one
 * exception is a metric that is ABOUT death: `dead` asked of a unit can only
 * ever be answered by a list that still contains the dead, so filtering them
 * out first made "ally X is dead" permanently false — the condition existed
 * and rendered, but could not fire.
 *
 * `quant`: how many candidates must hold — every one, or at least this many.
 */
function candidates(
  subject: SubjectRef,
  input: EvalInput,
  metric?: MetricRef,
): { units: Cand[]; quant: "all" | number } {
  const keepDead = metric?.m === "dead" || metric?.m === "revivable";
  const pickFrom = (units: BattleUnit[], pick: UnitPick): ReturnType<typeof candidates> => {
    const pool = keepDead ? units : units.filter(alive);
    switch (pick.p) {
      case "all":
        return { units: pool, quant: "all" };
      case "atLeast":
        return { units: pool, quant: pick.n };
      case "ranked": {
        // A ranking picks among the living even when the metric is `dead`.
        const living = units.filter(alive);
        const w = rankTarget(living, pick.by, units, input);
        return { units: w ? [w] : [], quant: 1 };
      }
      case "champ":
        return { units: namedCopies(pool, pick), quant: 1 };
    }
  };
  switch (subject.s) {
    case "self":
      return { units: [input.unit], quant: 1 };
    case "ally":
      return pickFrom(input.allies, subject.pick);
    case "enemy":
      return pickFrom(input.enemies, subject.pick);
    case "team":
      return { units: [{ side: "ally" }], quant: 1 };
    case "enemies":
      return { units: [{ side: "enemy" }], quant: 1 };
    case "battle":
      return { units: [null], quant: 1 };
    case "same":
      // Only valid inside reference values; harmless fallback.
      return { units: [input.unit], quant: 1 };
    case "it":
      return { units: input.it ? [input.it] : [], quant: 1 };
    case "counted":
      return { units: input.counted ? [input.counted] : [], quant: 1 };
  }
}

function cmpHolds(cmp: Cmp, a: number, b: number): boolean {
  switch (cmp) {
    case "lt":
      return a < b;
    case "lte":
      return a <= b;
    case "gt":
      return a > b;
    case "gte":
      return a >= b;
    case "eq":
      return Math.abs(a - b) < 1e-9;
    case "neq":
      return Math.abs(a - b) >= 1e-9;
  }
}

function condHolds(cond: Cond, input: EvalInput, values?: Map<string, CondDetail>): boolean | null {
  const { units, quant } = candidates(cond.subject, input, cond.metric);
  const detail: CondDetail = { lhs: null, rhs: null, unit: null, candidates: units.length };
  values?.set(cond.id, detail);
  if (units.length === 0) return false;
  const rhsFor = (cand: Cand): number | null => {
    if (cond.value.v === "lit") return cond.value.n;
    const ref = cond.value;
    if (ref.subject.s === "same") return metricValue(ref.metric, cand, input);
    const rc = candidates(ref.subject, input, ref.metric);
    return metricValue(ref.metric, rc.units[0] ?? null, input);
  };
  let unknowns = 0;
  let trues = 0;
  let anyFalse = false;
  let settled = false;
  // "At least n" is decided by the n-th unit that holds.
  const need = quant === "all" ? 0 : quant;
  let seenOne = false;
  for (const cand of units) {
    const lhs = metricValue(cond.metric, cand, input);
    const rhs = rhsFor(cand);
    // The FIRST candidate is the fallback shown when none decides the
    // quantifier — recorded once, never overwritten by the ones after it.
    if (!settled && !seenOne) {
      Object.assign(detail, { lhs, rhs, unit: isUnit(cand) ? cand : null });
      seenOne = true;
    }
    if (lhs === null || rhs === null) {
      unknowns++;
      continue;
    }
    const holds = cmpHolds(cond.cmp, lhs, rhs);
    if (holds) trues++;
    else anyFalse = true;
    // The candidate that DECIDES the quantifier is the one worth showing.
    if (!settled && (quant === "all" ? !holds : holds && trues === need)) {
      Object.assign(detail, { lhs, rhs, unit: isUnit(cand) ? cand : null });
      settled = true;
    }
  }
  if (quant === "all") return anyFalse ? false : unknowns > 0 ? null : true;
  return trues >= need ? true : trues + unknowns >= need ? null : false;
}

/** What a condition reads beyond the board: the team's named conditions,
 *  and the ones being read right now — a named condition that reaches
 *  itself reads unknown instead of looping. */
type CondEnv = { named: readonly NamedCond[]; open: readonly string[] };

function termHolds(
  term: CondTerm,
  input: EvalInput,
  truth: Map<string, boolean | null>,
  values: Map<string, CondDetail> | undefined,
  env: CondEnv,
): boolean | null {
  // A line's NOT is applied here, a group's inside `groupHolds` (the root is
  // evaluated there directly): true and false swap, unknown stays unknown.
  const said =
    term.t === "cond"
      ? condHolds(term, input, values)
      : term.t === "ref"
        ? refHolds(term, input, env)
        : groupHolds(term, input, truth, values, env);
  const result = term.t !== "group" && term.not && said !== null ? !said : said;
  truth.set(term.id, result);
  return result;
}

/**
 * A named condition, read where its line stands. Its own lines leave no
 * truth behind (one definition is read from many places; its lines' dots
 * would say whichever came last). "About whom" reads it with that champion
 * as "self": the nth living copy, or ANY living copy — the way a condition
 * naming an ally champion asks. Nobody to ask about = it does not hold.
 */
function refHolds(r: CondRef, input: EvalInput, env: CondEnv): boolean | null {
  const def = env.named.find((n) => n.id === r.ref);
  if (!def || env.open.includes(def.id)) return null;
  const inner: CondEnv = { named: env.named, open: [...env.open, def.id] };
  const read = (at: EvalInput) => groupHolds(def.cond, at, new Map(), undefined, inner);
  if (!r.who) return read(input);
  // Numbered among the whole fielded board (`actorMismatch`), and only then
  // asked whether they live.
  const units = namedCopies(input.allies, r.who).filter(alive);
  let sawUnknown = false;
  for (const unit of units) {
    const h = read({ ...input, unit });
    if (h === true) return true;
    if (h === null) sawUnknown = true;
  }
  return sawUnknown ? null : false;
}

/** Whether a skill priority's own line lets it fire (`SkillPriorityLine`): true, false, or
 *  unknown — only true lets it. Each group's truth is kept for its dot. */
function linePasses(
  l: SkillPriorityLine,
  input: EvalInput,
  truth: Map<string, boolean | null>,
  values: Map<string, CondDetail>,
  env: CondEnv,
): boolean | null {
  const read = (g: CondGroup) => {
    const h = groupHolds(g, input, truth, values, env);
    truth.set(g.id, h);
    return h;
  };
  if (l.t === "when") return read(l.cond);
  const inPhase = read(l.phase);
  if (inPhase !== true) return inPhase === false ? true : null;
  return read(l.only);
}

/** Why a skill priority's own line kept it back, read off the truths `linePasses`
 *  left: an IF false or unread, or an IN whose phase cannot be read, or whose
 *  IF is false or unread inside it. */
function lineReason(l: SkillPriorityLine, truth: Map<string, boolean | null>): PlanReason {
  if (l.t === "when") {
    const key = truth.get(l.cond.id) === false ? "plan.why.ifFalse" : "plan.why.ifUnknown";
    return { r: "line", key, line: l.id, group: l.cond.id };
  }
  if (truth.get(l.phase.id) !== true)
    return { r: "line", key: "plan.why.inUnknown", line: l.id, group: l.phase.id };
  const key = truth.get(l.only.id) === false ? "plan.why.inIfFalse" : "plan.why.inIfUnknown";
  return { r: "line", key, line: l.id, group: l.only.id };
}

function groupHolds(
  g: CondGroup,
  input: EvalInput,
  truth: Map<string, boolean | null>,
  values: Map<string, CondDetail> | undefined,
  env: CondEnv,
): boolean | null {
  // A group with NOTHING in it never holds — whatever its operator. Logic
  // would call an empty AND true, and that is the dangerous reading here:
  // a condition dragged out of a "give up" rule leaves its root empty, and
  // a rule that is always true gives every battle up. An empty
  // group decides nothing until it is given a condition; the board says so.
  // A term switched off is not there: it is not evaluated, wears no truth,
  // and a group left with none reads as an empty one.
  const terms = g.terms.filter((t) => !t.off);
  if (terms.length === 0) return false;
  // What the terms say, then the group's NOT on top of it: true and false
  // swap, unknown stays unknown.
  const said = g.count
    ? countHolds(g, g.count, terms, input, truth, values, env)
    : termsHold(g.op, terms, input, truth, values, env);
  return g.not && said !== null ? !said : said;
}

/**
 * A COUNTING group: each living unit of the side is asked about all the
 * terms, and `n` of them must meet the lot. The lines keep the truth of the
 * unit that decided it (the n-th that met them, else the first that did
 * not), as a line's quantifier does (`CondDetail`); the group's own detail
 * says how many met them, `lhs` null where that cannot be told.
 */
function countHolds(
  g: CondGroup,
  count: UnitCount,
  terms: CondTerm[],
  input: EvalInput,
  truth: Map<string, boolean | null>,
  values: Map<string, CondDetail> | undefined,
  env: CondEnv,
): boolean | null {
  const units = (count.side === "ally" ? input.allies : input.enemies).filter(alive);
  const asked = units.map((unit) => {
    const own = { truth: new Map<string, boolean | null>(), values: new Map<string, CondDetail>() };
    const at = { ...input, counted: unit };
    return { unit, ...own, holds: termsHold(g.op, terms, at, own.truth, own.values, env) };
  });
  const met = asked.filter((a) => a.holds === true);
  const unknown = asked.filter((a) => a.holds === null).length;
  const said = met.length >= count.n ? true : met.length + unknown >= count.n ? null : false;
  const shown = met[count.n - 1] ?? asked.find((a) => a.holds !== true) ?? asked[0];
  shown?.truth.forEach((v, id) => truth.set(id, v));
  shown?.values.forEach((v, id) => values?.set(id, v));
  values?.set(g.id, {
    lhs: said === null ? null : met.length,
    rhs: count.n,
    unit: shown?.unit ?? null,
    candidates: units.length,
  });
  return said;
}

function termsHold(
  op: "and" | "or",
  terms: CondTerm[],
  input: EvalInput,
  truth: Map<string, boolean | null>,
  values: Map<string, CondDetail> | undefined,
  env: CondEnv,
): boolean | null {
  let sawUnknown = false;
  if (op === "and") {
    let all = true;
    for (const t of terms) {
      const h = termHolds(t, input, truth, values, env);
      if (h === false) all = false;
      if (h === null) sawUnknown = true;
    }
    return !all ? false : sawUnknown ? null : true;
  }
  let any = false;
  for (const t of terms) {
    const h = termHolds(t, input, truth, values, env);
    if (h === true) any = true;
    if (h === null) sawUnknown = true;
  }
  return any ? true : sawUnknown ? null : false;
}

/** What a `where` target's condition reads beyond the board, and where the
 *  unit it picked leaves its lines' truth for the board's dots. Absent = no
 *  named conditions, and no dots. */
export type TargetRead = {
  env: CondEnv;
  truth: Map<string, boolean | null>;
  values: Map<string, CondDetail>;
};

/** The unit a `where` target lands on among `units` (`TargetRank`). `pool`
 *  is where an `order` entry's `nth` counts copies. */
function rankTarget(
  units: BattleUnit[],
  by: TargetRank | undefined,
  pool: BattleUnit[],
  input: EvalInput,
): BattleUnit | null {
  const order = by && "order" in by ? by.order : [];
  const place = (u: BattleUnit) => {
    const i = order.findIndex(
      (c) =>
        sameChamp(u.type_id, c.type_id) &&
        (!c.nth || champCopies(pool, c.type_id)[c.nth - 1]?.id === u.id),
    );
    return i < 0 ? order.length : i;
  };
  // Lower is better: "highest" scores negated, and a reading that is not
  // known ranks last either way — an unread DEF is not the softest one.
  const reading = by && "metric" in by ? by : null;
  const score = (u: BattleUnit): number => {
    if (!reading) return 0;
    const v = metricValue(reading.metric, u, input);
    return v === null ? Infinity : reading.dir === "highest" ? -v : v;
  };
  return units.reduce<BattleUnit | null>((best, u) => {
    if (best === null) return u;
    // Compared, not subtracted: two unknown readings (Infinity - Infinity)
    // would be NaN and skip the HP % tie-break.
    const su = score(u);
    const sb = score(best);
    const d = place(u) - place(best) || (su < sb ? -1 : su > sb ? 1 : 0);
    return d < 0 || (d === 0 && hpPct(u) < hpPct(best)) ? u : best;
  }, null);
}

/** Resolves a cast's target policy; ok=false blocks the cast (rule 2). An
 *  enemy the skill may not be aimed at (Taunt, Veil: `aimable`) is passed
 *  over. A skill that does the same whatever it is aimed at still reads its
 *  policy on every enemy, and is aimed at one it may. */
export function resolveTarget(
  policy: TargetPolicy,
  skillTypeId: number | undefined,
  input: EvalInput,
  read?: TargetRead,
): TargetDetail {
  const all = input.enemies.filter(targetable);
  const skill = skillTypeId === undefined ? undefined : skillOf(input.unit.type_id, skillTypeId);
  const open = aimable(all, skill?.seesVeil);
  if (open.length === all.length) return pickTarget(policy, skillTypeId, input, all, read);
  if (skill?.aimed === false) {
    const said = pickTarget(policy, skillTypeId, input, all, read);
    const shut = said.unit && all.includes(said.unit) && !open.includes(said.unit);
    return shut ? { ...said, unit: open[0]! } : said;
  }
  const said = pickTarget(policy, skillTypeId, input, open, read);
  return !said.ok && pickTarget(policy, skillTypeId, input, all).ok
    ? { ...said, why: { r: "key", key: "plan.why.guarded" } }
    : said;
}

/** `resolveTarget` among `enemies`, those the cast may be aimed at. */
function pickTarget(
  policy: TargetPolicy,
  skillTypeId: number | undefined,
  input: EvalInput,
  enemies: BattleUnit[],
  read?: TargetRead,
): TargetDetail {
  // A self-excluded skill (Ally Protection, an HP swap) throws the same way a
  // wrong-side cast does, so the CASTER leaves the ally pool entirely — one
  // filter here instead of a guard in each ally policy below.
  const noSelf =
    skillTypeId !== undefined && skillOf(input.unit.type_id, skillTypeId)?.excludesSelf === true;
  const allies = noSelf ? input.allies.filter((u) => u.id !== input.unit.id) : input.allies;
  const best = (
    units: BattleUnit[],
    score: (u: BattleUnit) => number,
    dir: "min" | "max",
  ): BattleUnit | null =>
    units.reduce<BattleUnit | null>(
      (acc, u) =>
        acc === null || (dir === "min" ? score(u) < score(acc) : score(u) > score(acc)) ? u : acc,
      null,
    );
  switch (policy.t) {
    case "gameDefault":
      return { unit: null, ok: true, why: { r: "policy", policy } };
    case "killable": {
      const killable = enemies.filter((e) => {
        const est = estimateFor(input, skillTypeId, e);
        return est !== null && est.min >= unitEhp(e);
      });
      const u = best(killable, maxHp, "max");
      return {
        unit: u,
        ok: u !== null,
        why: u
          ? { r: "policy", policy }
          : {
              r: "key",
              key: !providers.planReader.estimates(boardIsPvp(input.snapshot))
                ? "plan.why.notShownInPvp"
                : input.estimates
                  ? "plan.why.noKillable"
                  : "plan.why.noEstimates",
            },
      };
    }
    case "champ": {
      const pool = namedTargetPool(policy.t, input);
      const named = policy.order.map((c) => nthCopy(pool, c));
      const u = named.find((x) => x !== null && enemies.includes(x)) ?? null;
      return { unit: u, ok: u !== null, why: { r: "policy", policy } };
    }
    case "deadChamp": {
      // The first named teammate who is down — a living one is nobody to raise.
      const pool = namedTargetPool(policy.t, input);
      const named = policy.order.map((c) => nthCopy(pool, c));
      const fallen = named.find((u): u is BattleUnit => u !== null && isDead(u)) ?? null;
      return { unit: fallen, ok: fallen !== null, why: { r: "policy", policy } };
    }
    case "allyChamp": {
      // Named but not castable on: fallen (a revive names a fallen ally), or
      // the caster herself on a skill that excludes her — the next one is.
      const pool = namedTargetPool(policy.t, input);
      const named = policy.order.map((c) => nthCopy(pool, c));
      const self = (u: BattleUnit) => u.id === input.unit.id && noSelf;
      const living = named.find((u): u is BattleUnit => u !== null && targetable(u) && !self(u));
      if (living) return { unit: living, ok: true, why: { r: "policy", policy } };
      return named.some((u) => u !== null && self(u))
        ? { unit: null, ok: false, why: { r: "key", key: "plan.why.skillExcludesSelf" } }
        : { unit: null, ok: false, why: { r: "policy", policy } };
    }
    case "deadAlly": {
      // The one target policy that WANTS the dead — `allies` carries them
      // for exactly this.
      // A fallen champion under Block Revive is no target for a revive.
      const fallen = allies.filter(isRevivable);
      const u =
        policy.pick === "highestMaxHp"
          ? best(fallen, maxHp, "max")
          : // Slot order is the engine's own, and stable across the fight.
            (fallen.slice().sort((a, b) => a.slot - b.slot)[0] ?? null);
      return { unit: u, ok: u !== null, why: { r: "policy", policy } };
    }
    case "where": {
      const env = read?.env ?? { named: [], open: [] };
      const pool = policy.side === "ally" ? allies.filter(targetable) : enemies;
      // No line on = no narrowing: a target's IF says WHO, and an IF that
      // says nothing leaves everyone. (A skill priority's or a rule's empty IF never
      // holds — there, holding is what makes something HAPPEN.)
      const cond = policy.cond?.terms.some((x) => !x.off) ? policy.cond : null;
      // Only a condition that HOLDS lets a unit in: unknown is not a yes.
      const passes = cond
        ? pool.filter(
            (it) => groupHolds(cond, { ...input, it }, new Map(), undefined, env) === true,
          )
        : pool;
      const u = rankTarget(
        passes,
        policy.by,
        namedTargetPool(policy.side === "ally" ? "allyChamp" : "champ", input),
        input,
      );
      // The dots show the reading of the unit it landed on.
      if (u && read && cond)
        read.truth.set(
          cond.id,
          groupHolds(cond, { ...input, it: u }, read.truth, read.values, env),
        );
      return u
        ? { unit: u, ok: true, why: { r: "policy", policy } }
        : { unit: null, ok: false, why: { r: "key", key: "plan.why.nobodyWhere" } };
    }
    case "self":
      // The one policy `noSelf` cannot express by filtering: it NAMES the
      // caster, so a self-excluded skill blocks rather than mis-aims.
      return noSelf
        ? { unit: null, ok: false, why: { r: "key", key: "plan.why.skillExcludesSelf" } }
        : { unit: input.unit, ok: true, why: { r: "policy", policy } };
  }
}

/** Is the acting champion the one this ref names? null = yes; else the
 *  skip reason. Copies count by CURRENT slot order among the fielded board
 *  — dead copies keep their number, a swap renumbers. */
function actorMismatch(champ: ChampRef, input: EvalInput): PlanReason | null {
  // The champion NAME is the game's own (SSOT #1) and rides in as a value.
  if (!sameChamp(input.unit.type_id, champ.type_id))
    return { r: "key", key: "plan.why.notTheirTurn", params: { name: champ.name }, turn: true };
  if (!champ.nth) return null;
  const copies = champCopies(input.allies, champ.type_id);
  if (copies.length < champ.nth) return { r: "copy", key: "plan.why.noNthCopy", champ };
  return copies[champ.nth - 1]?.id === input.unit.id
    ? null
    : { r: "copy", key: "plan.why.notTheirTurn", champ, turn: true };
}

/** Runs the team tree for ONE allied turn (`rawInput.unit` = the actor).
 *  Pure; also drives editor preview + backtest. */
export function evaluatePlan(team: TeamPlan, input: EvalInput): EvalTrace {
  const truth = new Map<string, boolean | null>();
  const fired = new Set<string>();
  const blocked = new Map<string, PlanReason>();
  const values = new Map<string, CondDetail>();
  const targets = new Map<string, TargetDetail>();
  const env: CondEnv = { named: team.named, open: [] };
  /** The skill priority's own lines (`SkillPriorityLine`), each read for its dot; true = one
   *  of them keeps the skill priority from firing, and it is skipped like a cooldown.
   *  The reason names the FIRST line that said no, and which part of it. */
  const heldByLines = (node: PlanNode & { lines?: SkillPriorityLine[] }): boolean => {
    let why: PlanReason | null = null;
    for (const l of node.lines ?? []) {
      if (l.off) continue;
      const pass = linePasses(l, input, truth, values, env);
      truth.set(l.id, pass);
      if (pass !== true && !why) why = lineReason(l, truth);
    }
    if (why) blocked.set(node.id, why);
    return why != null;
  };

  /** The skill priority's skill on its target; null where it may not be cast
   *  now or finds no target, the reason kept. */
  const castNow = (
    node: Extract<PlanNode, { kind: "cast" | "a1" }>,
    s: ReturnType<typeof kitSkills>[number],
    liveIndex: number,
  ): Decision | null => {
    if (s.cooldown > 0) {
      blocked.set(node.id, {
        r: "key",
        key: "plan.why.onCooldown",
        params: { turns: s.cooldown },
      });
      return null;
    }
    if (s.disabled) {
      blocked.set(node.id, { r: "key", key: "plan.why.blockedByGame" });
      return null;
    }
    const target = resolveTarget(node.target, s.type_id, input, { env, truth, values });
    targets.set(node.id, target);
    if (!target.ok) {
      blocked.set(node.id, target.why);
      return null;
    }
    fired.add(node.id);
    return {
      action: "cast",
      skill: s.type_id,
      liveIndex,
      target: target.unit,
      nodeId: node.id,
    };
  };

  const walk = (nodes: PlanNode[]): Decision | null => {
    for (const node of nodes) {
      // A skill priority switched off is skipped like one on cooldown, and says why.
      if (node.off) {
        blocked.set(node.id, { r: "key", key: "plan.why.switchedOff" });
        continue;
      }
      switch (node.kind) {
        case "cast": {
          // Rule 2: the cast's owner must be the one acting — a foreign (or
          // wrong-copy) cast is skipped exactly like a cooldown.
          const mismatch = actorMismatch(node.champ, input);
          if (mismatch) {
            blocked.set(node.id, mismatch);
            continue;
          }
          // Its own lines ask about the one acting — its owner, by now.
          if (heldByLines(node)) continue;
          const { skill: s, liveIndex } = liveSkill(input, node.skill);
          if (!s) {
            // Her own skill, missing from a two-form kit, belongs to the form
            // she is NOT in — the first form's as much as the second's.
            const own = skillOf(node.champ.type_id, node.skill) != null;
            const twoForms = kitOf(node.champ.type_id).some((k) => k.form === 2);
            blocked.set(node.id, {
              r: "key",
              key: own && twoForms ? "plan.why.notInThisForm" : "plan.why.skillNotInKit",
            });
            continue;
          }
          const cast = castNow(node, s, liveIndex);
          if (!cast) continue;
          return cast;
        }
        case "a1": {
          // The actor's first skill in their CURRENT form — every champion
          // has one and it never has a cooldown, so this is the one skill priority
          // that is eligible on anybody's turn.
          if (heldByLines(node)) continue;
          const kit = kitSkills(input.unit);
          const s = kit[0];
          if (!s) {
            blocked.set(node.id, { r: "key", key: "plan.why.noReadableKit" });
            continue;
          }
          const cast = castNow(node, s, 0);
          if (!cast) continue;
          return cast;
        }
        case "auto":
          if (heldByLines(node)) continue;
          fired.add(node.id);
          return { action: "auto", nodeId: node.id };
        case "best":
          if (heldByLines(node)) continue;
          fired.add(node.id);
          return { action: "best", nodeId: node.id };
        case "giveup":
          fired.add(node.id);
          return { action: "giveup", nodeId: node.id };
        case "if": {
          const holds = groupHolds(node.cond, input, truth, values, env);
          truth.set(node.id, holds);
          const branch = holds === true ? node.then : holds === false ? node.else : null;
          if (branch) {
            const result = walk(branch);
            if (result) {
              fired.add(node.id);
              return result;
            }
          }
          continue;
        }
      }
    }
    return null;
  };

  const decision = walk(team.nodes) ?? { action: "auto" as const, nodeId: null };
  return { decision, truth, fired, blocked, values, targets };
}

// -------------------------------- fight rules --------------------------------
//
// The TEAM's own ruleset (`FieldedTeam.battleGoal`, unnamed — folded in from the old
// task-referenced library): DURING the fight (checked
// after every turn of ours) a satisfied rule gives up; AT THE END (the
// result screen) it retries, accepts, or stops the queue. Rules are ordered
// and the first satisfied one acts — the plan's rule 1. The retry budget
// lives here so a retry rule can never loop; what a retry COSTS is the
// task's energy/keys floor, never a rule.

export type FightAction = { a: "giveUp" } | { a: "retry" } | { a: "accept" } | { a: "stopQueue" };
/** `note` = what the rule is FOR, in the user's own words — on its head
 *  row, as an IF's is. Absent = none; never stored empty. Switched off
 * the whole rule stays and does not count. */
export type FightRule = Switchable & {
  id: string;
  cond: CondGroup;
  action: FightAction;
  note?: string;
  /** NO SEARCH FOR THIS RULE: where the pre-played
   *  battle misses the goal through this rule, the try restarts at once and
   *  "Find better skill casts" does not look — the author knows no skill
   *  cast saves it. Absent = it looks, as every rule did before. */
  noSearch?: true;
};

/** Whether a rule's answer is a retry the search could still turn round:
 *  a give-up during the battle, or a retry on the result screen. Only such
 *  a rule can say "no search". */
export const ruleRetries = (r: FightRule): boolean =>
  r.action.a === "giveUp" || r.action.a === "retry";

export type RuleLane = "during" | "atEnd";

/** Catalog KEYS, translated where the row renders (SSOT #3's module-table
 *  rule) — an action is still named once. */
export const FIGHT_ACTION_LABEL: Record<FightAction["a"], I18nKey> = {
  giveUp: "rules.action.giveUpMid",
  retry: "rules.action.retryMid",
  accept: "rules.action.acceptMid",
  stopQueue: "rules.action.stopQueueMid",
};

/** Which actions a lane offers. */
export const LANE_ACTIONS: Record<RuleLane, FightAction["a"][]> = {
  during: ["giveUp"],
  atEnd: [...AT_END_VERDICTS],
};

/** A fresh rule. One that gives up starts EMPTY —
 *  it never fires until it is given a condition, which is the safe way for
 *  a give-up to be wrong. One at the end starts from "lost → retry", the
 *  rule nearly every at-end lane is. */
export function newFightRule(lane: RuleLane): FightRule {
  const lost: Cond = {
    t: "cond",
    id: uid(),
    subject: { s: "battle" },
    metric: { m: "outcome" },
    cmp: "eq",
    value: { v: "lit", n: 0 },
  };
  return {
    id: uid(),
    cond: groupOf(lane === "during" ? [] : [lost]),
    action: lane === "during" ? { a: "giveUp" } : { a: "retry" },
  };
}

export type RulesTrace = {
  /** The rule that acts, or null = nothing satisfied (the lane's default:
   *  keep fighting / accept). */
  fired: FightRule | null;
  truth: Map<string, boolean | null>;
  values: Map<string, CondDetail>;
};

/**
 * Evaluates one lane. Rules read the same input as a champion plan; `unit`
 * is any ally (the rules' subjects never say "self"), and `fight` carries
 * the timeline, clock, trials and outcome the fight-wide metrics need.
 * `named` = the team's named conditions its rules' lines stand for.
 */
export function evaluateRules(
  rules: FightRule[],
  input: EvalInput,
  named: readonly NamedCond[],
): RulesTrace {
  const truth = new Map<string, boolean | null>();
  const values = new Map<string, CondDetail>();
  const env: CondEnv = { named, open: [] };
  let fired: FightRule | null = null;
  for (const r of rules) {
    // A rule switched off is not there: not read, no truth, never acts.
    if (r.off) continue;
    const holds = groupHolds(r.cond, input, truth, values, env);
    truth.set(r.id, holds);
    if (holds === true && !fired) fired = r;
  }
  return { fired, truth, values };
}

/**
 * HOW FAR `rule` IS FROM READING `want` on `input`: 0 when it already does,
 * else the conditions' gaps to flipping, each 0..1 of its own scale — an AND
 * that must stop holding needs ONE line to flip (the nearest), one that must
 * hold needs them all (summed); an OR the other way round; a NOT swaps it.
 * What the line search ranks a try by where the plan misses the goal: the
 * rule that gave it up must stop holding, the one that would accept must
 * start. A trial line steps by its chain's progress,
 * not only its tier, so a try that moved a trial closer counts before it
 * lands. A named condition's line is all or nothing (1): its definition
 * leaves no values behind.
 */
export function ruleDistance(
  rule: FightRule,
  input: EvalInput,
  named: readonly NamedCond[],
  want: boolean,
): number {
  const truth = new Map<string, boolean | null>();
  const values = new Map<string, CondDetail>();
  groupHolds(rule.cond, input, truth, values, { named, open: [] });
  const term = (x: CondTerm, w: boolean): number => {
    if (truth.get(x.id) === w) return 0;
    if (x.t === "group") return group(x, w);
    if (x.t === "ref") return 1;
    return cond(x, x.not ? !w : w);
  };
  const group = (g: CondGroup, w: boolean): number => {
    const terms = g.terms.filter((x) => !x.off);
    if (!terms.length) return w ? 1 : 0;
    const inner = g.not ? !w : w;
    if (g.count) {
      // Whole units short of the count, or over it.
      const d = values.get(g.id);
      if (d?.lhs == null || d.rhs == null) return 1;
      const off = inner ? d.rhs - d.lhs : d.lhs - d.rhs + 1;
      return Math.min(1, Math.max(0, off) / d.rhs);
    }
    const ds = terms.map((x) => term(x, inner));
    return (g.op === "and") === inner ? ds.reduce((a, b) => a + b, 0) : Math.min(...ds);
  };
  // `w` here is what the bare comparison must read (the line's NOT applied).
  const cond = (c: Cond, w: boolean): number => {
    const d = values.get(c.id);
    if (d?.lhs == null || d.rhs == null) return 1;
    const rhs = d.rhs;
    const scale = Math.max(Math.abs(rhs), 1);
    const fine = trialFine(c, input);
    if (fine != null) {
      // A trial only grows: the gap to the first whole value that reads `w`.
      for (let v = Math.ceil(fine - 1e-9); v <= Math.ceil(fine) + 200; v++)
        if (cmpHolds(c.cmp, v, rhs) === w) return Math.min(1, (v - fine) / scale);
      return 1;
    }
    const gap = Math.max(Math.abs(d.lhs - rhs), 1e-6);
    return Math.min(1, gap / Math.max(Math.abs(d.lhs), scale));
  };
  return group(rule.cond, want);
}

/** A trial line's value with its chain's progress as the fraction below the
 *  next whole step; null for any other line or without a trial panel. */
function trialFine(c: Cond, input: EvalInput): number | null {
  const s = input.fight?.trials;
  const m = c.metric;
  if (!s) return null;
  if (m.m === "trialsDone")
    return (
      s.done +
      s.chains.reduce((a, ch) => a + (ch.done ? 0 : ch.progress / 100), 0) /
        Math.max(1, s.chains.length)
    );
  if (m.m !== "trial") return null;
  const ch = s.chains.find((x) => x.chain.form === m.chain.form && x.chain.index === m.chain.index);
  if (!ch) return null;
  const part = ch.done ? 0 : ch.progress / 100;
  return m.q === "tier" ? ch.tier + part : m.q === "done" ? (ch.done ? 1 : part) : ch.progress;
}

/**
 * THE CHIMERA TRIALS A BATTLE GOAL ASKS FOR: every `trial` line of its
 * at-end rules that is switched on, read through the named conditions they
 * use (each once). A goal names SPECIFIC trials — a chain and the tier it
 * must reach — so a try is drawn against these, never against a count.
 */
export function goalTrialTerms(goal: BattleGoal): GoalTrialTerm[] {
  return goal.battleGoal.atEnd.flatMap((r) =>
    liveConds([r], goal.named)
      .filter((c) => c.metric.m === "trial")
      .map((cond) => ({ cond, want: ruleMeetsGoal(r) })),
  );
}

/**
 * One trial line of a goal, and which way the goal wants it: a line in a
 * rule that ACCEPTS (or stops) is wanted to hold; one in a rule that RETRIES
 * is wanted NOT to hold — "retry if ram 1 is not done" asks ram 1 done. Read
 * the other way, a finished chain drew as missed and a missed one as met.
 * ponytail: a NOT on a group around the line is not counted in `want`.
 */
export type GoalTrialTerm = { cond: Cond; want: boolean };

/** Whether a try got a goal's trial line where the goal wants it; null
 *  where the panel cannot tell. */
export function trialTermMet(term: GoalTrialTerm, s: TrialState): boolean | null {
  const holds = trialTermHolds(term.cond, s);
  return holds == null ? null : holds === term.want;
}

/** The bare comparison a goal's trial line must read to be where the goal
 *  wants it: its own, or — a retry rule's line, or one under NOT — turned
 *  round. */
export function wantedCmp({ cond: c, want }: GoalTrialTerm): Cmp {
  return want === !c.not ? c.cmp : OPPOSITE_CMP[c.cmp];
}

/** The comparison that holds exactly where `cmp` does not. */
const OPPOSITE_CMP: Record<Cmp, Cmp> = {
  lt: "gte",
  lte: "gt",
  gt: "lte",
  gte: "lt",
  eq: "neq",
  neq: "eq",
};

/** Whether one `trial` line holds on a trial panel — its own NOT applied;
 *  null where it cannot tell (the chain not on the panel, a value that is
 *  not a number). */
export function trialTermHolds(c: Cond, s: TrialState): boolean | null {
  if (c.metric.m !== "trial" || c.value.v !== "lit") return null;
  const { chain, q } = c.metric;
  const ch = s.chains.find((x) => x.chain.form === chain.form && x.chain.index === chain.index);
  if (!ch) return null;
  const v = q === "tier" ? ch.tier : q === "done" ? (ch.done ? 1 : 0) : ch.progress;
  const holds = cmpHolds(c.cmp, v, c.value.n);
  return c.not ? !holds : holds;
}

/** Whether a group can ever hold: it has a condition that is switched on,
 *  at any depth. One left with none reads as empty (`groupHolds`). */
function groupCounts(g: CondGroup): boolean {
  return g.terms.some((term) => !term.off && (term.t !== "group" || groupCounts(term)));
}

/** Whether a rule can ever ACT — it is not a rule the user is merely keeping. */
export function ruleCounts(r: FightRule): boolean {
  return !r.off && groupCounts(r.cond);
}

/** Whether the AT-END LANE has said anything at all — it holds a rule that
 *  can act. The ONE test behind `atEndVerdict` below, exported because the
 *  same fact is what the rules card draws ("Otherwise → …" against "No
 *  rule → …") and what the play-ahead's hover words: three readings of one
 *  decision, so they read it from here rather than each re-deriving it.
 *  Takes the LANE, because the card has only that. */
export function atEndSpeaks(atEnd: readonly FightRule[]): boolean {
  return atEnd.some(ruleCounts);
}

/**
 * THE ANSWER A RESULT SCREEN GETS — the ONE reading the run, the play-ahead
 * and the card share (docs/battle-runs.md). `fired` is the at-end rule that
 * held, if one did.
 *
 * With no rule matched, a lane with a rule that counts answers with its own
 * OTHERWISE, the user's pick. A lane with nothing that
 * counts has said nothing, so the battle speaks for itself: a win is
 * accepted, a loss retried, and null where neither is known (`won`).
 */
export function atEndVerdict(
  rules: BattleRules,
  fired: FightRule | null,
  won: boolean | null,
): AtEndVerdict | null {
  if (fired) return fired.action.a === "giveUp" ? null : fired.action.a;
  if (atEndSpeaks(rules.atEnd)) return rules.otherwise;
  return won === true ? "accept" : won === false ? "retry" : null;
}

/** Whether an answer meets the battle goal: everything but a retry does. A stop
 *  is a battle goal reached that the user keeps for themselves ("90 bn or more →
 *  stop, don't accept"); null = not known. */
export function verdictMeets(v: AtEndVerdict | null): boolean | null {
  return v == null ? null : v !== "retry";
}

/** Whether an at-end rule, once it holds, meets the battle goal — it accepts
 *  or stops (`verdictMeets`); a retry rule is the goal missed. */
export function ruleMeetsGoal(r: FightRule): boolean {
  return r.action.a !== "giveUp" && verdictMeets(r.action.a) === true;
}

/** A root condition as ONE line of text — an IF block's and a battle goal rule's alike, so the
 *  two never read differently: only the terms that COUNT (one switched off is
 *  not there, as `groupHolds` reads it), and the group's NOT said. A named
 *  condition's line says its name (`named` = the team's). */
export function groupCondText(t: TranslateFn, g: CondGroup, named: readonly NamedCond[]): string {
  const said = g.terms
    .filter((term) => !term.off)
    .map((term) =>
      term.t !== "group"
        ? termLabel(t, term, named)
        : term.count
          ? t("cond.countNested", { cond: groupCondText(t, term, named) })
          : t("cond.groupPlaceholder"),
    )
    .join(g.op === "and" ? t("cond.joinAnd") : t("cond.joinOr"));
  const cond = g.count
    ? t(g.count.side === "ally" ? "condText.countAllies" : "condText.countEnemies", {
        n: g.count.n,
        cond: said,
      })
    : said;
  return g.not ? t("condText.not", { cond }) : cond;
}

/** One condition line or named condition as text — every list of terms
 *  names a line this one way. */
export function termLabel(t: TranslateFn, x: Cond | CondRef, named: readonly NamedCond[]): string {
  return x.t === "cond" ? condLabel(t, x) : refLabel(t, x, named);
}

/** A named condition's line as text: its name, "about whom" and NOT said. */
export function refLabel(t: TranslateFn, r: CondRef, named: readonly NamedCond[]): string {
  const name = named.find((n) => n.id === r.ref)?.name ?? t("named.gone");
  const said = r.who
    ? t("named.about", {
        name: markName(name),
        who: markName(champPickLabel(t, r.who, "ally")),
      })
    : markName(name);
  return r.not ? t("condText.not", { cond: said }) : said;
}

/** A rule's condition as text — the verdict line and the summaries. */
export function ruleCondText(t: TranslateFn, r: FightRule, named: readonly NamedCond[]): string {
  return groupCondText(t, r.cond, named);
}

/** One rule as a sentence — library rows and hovers. */
export function ruleSummary(t: TranslateFn, r: FightRule, named: readonly NamedCond[]): string {
  return t("rules.summaryIf", {
    cond: ruleCondText(t, r, named),
    action: t(FIGHT_ACTION_LABEL[r.action.a]),
  });
}

export function rulesSummary(
  t: TranslateFn,
  rules: BattleRules,
  named: readonly NamedCond[],
  max = 3,
): string {
  // A rule switched off says nothing: it does not count.
  const all = [...rules.during, ...rules.atEnd].filter((r) => !r.off);
  const parts = all.slice(0, max).map((r) => ruleSummary(t, r, named));
  if (all.length > max) parts.push("…");
  return parts.length ? parts.join(" · ") : t("rules.summaryEmpty");
}

// ---------------------- team swap rules (pre-fight) -----------------------

export type PreCond =
  | { t: "pre"; id: string; p: "hasChamp"; type_id: number; name: string }
  | { t: "pre"; id: string; p: "power"; cmp: "gt" | "lt"; value: number }
  /** Any opposing champ carries this blessing (readable in battle; pre-fight pending). */
  | { t: "pre"; id: string; p: "hasBlessing"; blessing_id: number; label: string };

export type PreGroup = { t: "group"; id: string; op: "and" | "or"; terms: PreTerm[] };
export type PreTerm = PreCond | PreGroup;

export type SwapAction =
  { a: "swap"; slot: number; bench_type_id: number } | { a: "useTeam"; team_id: string };

export type SwapRule = { id: string; cond: PreGroup; action: SwapAction };

/** What we know about the opponent when the rule is checked; null = unread. */
export type OpponentInfo = {
  units: BattleUnit[] | null;
  team_power: number | null;
};

export function newPreCond(): PreCond {
  return { t: "pre", id: uid(), p: "power", cmp: "gt", value: 200000 };
}

export function newSwapRule(): SwapRule {
  return {
    id: uid(),
    cond: { t: "group", id: uid(), op: "and", terms: [newPreCond()] },
    action: { a: "swap", slot: 0, bench_type_id: 0 },
  };
}

export function preTermHolds(term: PreTerm, opp: OpponentInfo): boolean | null {
  if (term.t === "group") {
    let sawUnknown = false;
    if (term.op === "and") {
      let all = true;
      for (const t of term.terms) {
        const h = preTermHolds(t, opp);
        if (h === false) all = false;
        if (h === null) sawUnknown = true;
      }
      return !all ? false : sawUnknown ? null : true;
    }
    let any = false;
    for (const t of term.terms) {
      const h = preTermHolds(t, opp);
      if (h === true) any = true;
      if (h === null) sawUnknown = true;
    }
    return any ? true : sawUnknown ? null : false;
  }
  switch (term.p) {
    case "hasChamp":
      if (!opp.units) return null;
      return opp.units.some((u) => sameChamp(u.type_id, term.type_id));
    case "power":
      if (opp.team_power === null) return null;
      return term.cmp === "gt" ? opp.team_power > term.value : opp.team_power < term.value;
    case "hasBlessing":
      if (!opp.units) return null;
      return opp.units.some((u) => u.blessing_id === term.blessing_id);
  }
}

// ---------------------------------- labels ----------------------------------

export function pickLabel(t: TranslateFn, pick: UnitPick, side: "ally" | "enemy"): string {
  switch (pick.p) {
    case "all":
      return t("cond.pick.all");
    case "ranked":
      return t(pick.by.dir === "highest" ? "cond.pick.highest" : "cond.pick.lowest", {
        metric: metricLabel(t, pick.by.metric),
      });
    case "atLeast":
      return t("cond.pick.atLeast", { n: pick.n });
    case "champ":
      return champPickLabel(t, pick, side);
  }
}

/** A pick inside a sentence: a champion's name marked, the rest as it reads. */
const pickInSentence = (t: TranslateFn, pick: UnitPick, side: "ally" | "enemy") =>
  pick.p === "champ" ? markName(pickLabel(t, pick, side)) : pickLabel(t, pick, side);

export function subjectLabel(t: TranslateFn, s: SubjectRef): string {
  switch (s.s) {
    case "self":
      return t("cond.subject.self");
    // One of a side is "any enemy": a whole key, never "enemy · at least 1".
    case "ally":
      return s.pick.p === "atLeast" && s.pick.n === 1
        ? t("cond.subject.anyAlly")
        : t("cond.subject.allyPick", { pick: pickInSentence(t, s.pick, s.s) });
    case "enemy":
      return s.pick.p === "atLeast" && s.pick.n === 1
        ? t("cond.subject.anyEnemy")
        : t("cond.subject.enemyPick", { pick: pickInSentence(t, s.pick, s.s) });
    case "team":
      return t("cond.subject.team");
    case "enemies":
      return t("cond.subject.enemies");
    case "battle":
      return t("cond.subject.fight");
    case "same":
      return t("cond.subject.thisUnit");
    case "it":
      return t("cond.subject.it");
    case "counted":
      return t("cond.subject.counted");
  }
}

/** "A3 casts since round 2" — a whole sentence per clock, never a spliced
 *  tail. */
const CAST_SINCE_TEXT = {
  round: "condText.castsSinceRound",
  battleTurn: "condText.castsSinceBattleTurn",
  enemyTurn: "condText.castsSinceEnemyTurn",
} as const satisfies Record<CastClock, I18nKey>;

/** The stats whose name here is a phrase of its own, not the short name
 *  every list shares (`STAT_SHORT`): full max HP is not the bar's HP. */
const STAT_KEY = {
  maxHp: "cond.stat.maxHp",
  critHeal: "cond.stat.critHeal",
  ignoreDefence: "cond.stat.ignoreDefence",
} as const satisfies Partial<Record<keyof typeof ROLES, I18nKey>>;

/** A stat field (`MetricRef` "stat") by its name on screen — "ATK", "C.RATE" —
 *  rather than the engine field it reads ("Attack", "CriticalChance"). */
export function statLabel(t: TranslateFn, field: string): string {
  const role = (Object.keys(STAT_KEY) as (keyof typeof STAT_KEY)[]).find((r) => ROLES[r] === field);
  return role ? t(STAT_KEY[role]) : (STAT_SHORT[field] ?? field);
}

/** A condition's words per protection filter — whole phrases, so a language
 *  that puts the word after the effect can. */
const PROT_KEYS = {
  effect: { open: "condText.effectOpen", protected: "condText.effectProtected" },
  buffs: {
    any: "cond.metric.buffCount",
    open: "condText.buffsOpen",
    protected: "condText.buffsProtected",
  },
  debuffs: {
    any: "cond.metric.debuffCount",
    open: "condText.debuffsOpen",
    protected: "condText.debuffsProtected",
  },
} as const satisfies Record<string, Partial<Record<Protected | "any", I18nKey>>>;

/** The effect a condition names, with its protection filter when it has one. */
export function effectPhrase(
  t: TranslateFn,
  m: { kind: string; tier?: number; prot?: Protected },
): string {
  const effect = m.kind ? effectLabel(m.kind, m.tier) : t("condText.anEffect");
  return m.prot ? t(PROT_KEYS.effect[m.prot], { effect }) : effect;
}

/** `bare` = the chip form: the parts that sit in their own chips (when,
 *  the effect, trial chain and question) are left out so a sentence never
 *  says them twice — a state word is never joined to the thing that stands
 *  right after it ("Poison turns", then "Poison").
 *  Skill metrics speak in generic slots (`A3`): under a team plan the index is
 *  ACTOR-relative — whoever's turn it is — so no static kit can name it. */
export function metricLabel(t: TranslateFn, m: MetricRef, bare = false): string {
  const skillName = (i: number) => t("plan.skillSlot", { n: i + 1 });
  switch (m.m) {
    // A stat by the app's own short name; one the app has no name for is
    // the game's own (SSOT #1).
    case "stat":
      return statLabel(t, m.stat);
    case "maxHp":
      return t("cond.metric.maxHp");
    case "hp":
      return t("cond.metric.hp");
    case "hpPct":
      return t("cond.metric.hpPct");
    case "maxHpPct":
      return t("cond.metric.maxHpPct");
    case "shieldPct":
      return t("cond.metric.shieldPct");
    case "ehp":
      return t("cond.metric.ehp");
    case "shield":
      return t("cond.metric.shield");
    case "tmPct":
      return t("condText.tmPct");
    case "effectTurns":
      return bare
        ? t("condText.effectTurnsBare")
        : t("condText.effectTurns", { effect: effectPhrase(t, m) });
    // The chip form names the reading once: its own chip says "all added up".
    case "effectTurnsSum":
      return bare
        ? t("condText.effectTurnsBare")
        : t("condText.effectTurnsSum", { effect: effectPhrase(t, m) });
    case "effectCount":
      return bare
        ? t("condText.effectCountBare")
        : t("condText.effectCount", { effect: effectPhrase(t, m) });
    // The chip form leaves the protection to its own chip.
    case "buffCount":
    case "debuffCount": {
      const what = t(
        PROT_KEYS[m.m === "buffCount" ? "buffs" : "debuffs"][bare ? "any" : (m.prot ?? "any")],
      );
      return !bare && m.kinds ? t("condText.kindsOf", { what }) : what;
    }
    case "acting":
      return bare
        ? t("condText.actingBare")
        : m.name
          ? t("condText.actingIs", { who: markName(champPickLabel(t, m, "ally")) })
          : t("cond.metric.acting");
    // The chip form leaves the skill to its tile and the answer to the
    // yes/no chip beside it: the reading names the question only.
    case "skillReady":
      return bare
        ? t("cond.metric.skillReady")
        : t("condText.skillReady", { skill: skillName(m.skill) });
    case "skillCooldown":
      return t("condText.skillCooldown", { skill: skillName(m.skill) });
    case "skillLocked":
      return bare
        ? t("cond.metric.skillLocked")
        : t("condText.skillLocked", { skill: skillName(m.skill) });
    case "casts":
      return m.since
        ? t(CAST_SINCE_TEXT[m.since.clock], { skill: skillName(m.skill), n: m.since.from })
        : t("condText.casts", { skill: skillName(m.skill) });
    // The chip form names the estimate once; its own chip says which end.
    case "estMin":
    case "estMax":
      return bare
        ? t("cond.metric.estMin")
        : t(m.m === "estMin" ? "condText.estMin" : "condText.estMax", {
            skill: skillName(m.skill),
          });
    case "turn":
      return t("condText.turn");
    case "battleTurn":
      return t("condText.battleTurn");
    case "round":
      return t("condText.round");
    case "alliesAlive":
      return t("cond.metric.alliesAlive");
    case "enemiesAlive":
      return t("cond.metric.enemiesAlive");
    case "affinity":
      return t("cond.metric.affinity");
    // A WHOLE key per case, never a head with a spliced " · ever" tail.
    case "dead":
      return m.when === "ever" && !bare ? t("condText.deadEver") : t("cond.metric.dead");
    case "revivable":
      return t("cond.metric.revivable");
    case "effect":
      if (bare) return t("condText.hasEffectBare");
      return m.when === "ever"
        ? t("condText.hasEffectEver", { effect: effectPhrase(t, m) })
        : t("condText.hasEffect", { effect: effectPhrase(t, m) });
    case "damageDealt":
      return t("cond.metric.damageDealt");
    case "damageTaken":
      return t("cond.metric.damageTaken");
    case "wallclock":
      return t("cond.metric.wallclock");
    case "trialsDone":
      return t("cond.metric.trialsDone");
    case "trial":
      return bare
        ? t("condText.trialChainBare")
        : t("condText.trialChainQ", {
            // The Chimera FORM is the game's own name (SSOT #1).
            chain: t("cond.trial.chainLabel", {
              form: TRIAL_FORM_LABEL[m.chain.form],
              n: m.chain.index + 1,
            }),
            question:
              m.q === "tier"
                ? t("cond.trial.currentTier")
                : m.q === "done"
                  ? t("cond.trial.done")
                  : t("cond.trial.progress"),
          });
    case "chimeraForm":
      return bare ? t("cond.metric.chimeraForm") : chimeraFormText(t, m);
    case "outcome":
      return t("cond.metric.outcome");
  }
}

/** "Chimera is Viper", "1 Chimera turns before Viper (2nd time)" — a whole
 *  sentence per offset, the form (and which time) its one placeholder. */
function chimeraFormText(t: TranslateFn, m: Extract<MetricRef, { m: "chimeraForm" }>): string {
  const form = m.nth
    ? t("cond.chimera.formNth", {
        form: CHIMERA_FORM_LABEL[m.form],
        time: chimeraTimeLabel(t, m.form, m.nth),
      })
    : CHIMERA_FORM_LABEL[m.form];
  if (m.at == null) return t("cond.chimeraIs", { form });
  return m.at > 0
    ? t("cond.chimeraTurnOf", { form, n: m.at })
    : t("cond.chimeraBefore", { form, n: -m.at });
}

export const CMP_LABEL: Record<Cmp, string> = {
  lt: "<",
  lte: "≤",
  gt: ">",
  gte: "≥",
  eq: "=",
  neq: "≠",
};

/** A condition as text — its NOT said as the group's is. */
export function condLabel(t: TranslateFn, c: Cond): string {
  const cond = condBody(t, c);
  return c.not ? t("condText.not", { cond }) : cond;
}

function condBody(t: TranslateFn, c: Cond): string {
  const value =
    c.value.v === "lit"
      ? String(c.value.n)
      : t("cond.refValue", {
          subject: subjectLabel(t, c.value.subject),
          metric: metricLabel(t, c.value.metric),
        });
  if (c.metric.m === "skillReady" && c.cmp === "eq" && c.value.v === "lit") {
    // A key per VOICE rather than a `.replace(" ready", "")` on the ready
    // one — English strips a word here and no other language would.
    const skill = t("plan.skillSlot", { n: c.metric.skill + 1 });
    return c.value.n >= 1
      ? t("condText.skillReady", { skill })
      : t("cond.skillNotReady", { skill });
  }
  if (c.metric.m === "skillLocked" && c.cmp === "eq" && c.value.v === "lit") {
    const skill = t("plan.skillSlot", { n: c.metric.skill + 1 });
    return c.value.n >= 1
      ? t("condText.skillLocked", { skill })
      : t("cond.skillUnlocked", { skill });
  }
  if (c.metric.m === "acting" && c.value.v === "lit") {
    const who = c.metric.name ? markName(champPickLabel(t, c.metric, "ally")) : t("cond.someone");
    return c.value.n >= 1 ? t("cond.selfIs", { who }) : t("cond.selfIsNot", { who });
  }
  if (c.metric.m === "chimeraForm" && c.value.v === "lit" && c.value.n >= 1 && c.cmp === "gte")
    return chimeraFormText(t, c.metric);
  if (c.metric.m === "outcome" && c.value.v === "lit")
    return c.value.n >= 1 ? t("cond.outcomeWon") : t("cond.outcomeLost");
  if (
    (c.metric.m === "dead" || c.metric.m === "effect" || c.metric.m === "revivable") &&
    c.subject.s !== "team" &&
    c.subject.s !== "enemies" &&
    c.value.v === "lit"
  ) {
    const yes = c.value.n >= 1 && c.cmp !== "eq";
    if (c.metric.m === "revivable") {
      const subject = subjectLabel(t, c.subject);
      return yes
        ? t("cond.subjectIsRevivable", { subject })
        : t("cond.subjectIsNotRevivable", { subject });
    }
    const ever = c.metric.when === "ever";
    const subject = subjectLabel(t, c.subject);
    // FOUR whole sentences per shape, never a head plus a spliced tail: a
    // language decides for itself where "or was" sits, and whether it exists.
    if (c.metric.m === "dead")
      return yes
        ? ever
          ? t("cond.subjectIsOrWasDead", { subject })
          : t("cond.subjectIsDead", { subject })
        : t("cond.subjectIsAlive", { subject });
    const effect = effectLabel(c.metric.kind, c.metric.tier);
    return yes
      ? ever
        ? t("cond.subjectHasOrHad", { subject, effect })
        : t("cond.subjectHas", { subject, effect })
      : t("cond.subjectLacks", { subject, effect });
  }
  if (c.metric.m === "trial" && c.metric.q === "tier" && c.value.v === "lit") {
    return t("cond.metricCmpValue", {
      metric: metricLabel(t, c.metric),
      cmp: CMP_LABEL[c.cmp],
      value: t(TRIAL_TIER_LABEL[Math.max(0, Math.min(3, c.value.n))]),
    });
  }
  return t("cond.subjectMetricCmpValue", {
    subject: subjectLabel(t, c.subject),
    metric: metricLabel(t, c.metric),
    cmp: CMP_LABEL[c.cmp],
    value,
  });
}

/** The one champion a named list holds; null for none or several — those
 *  are said by their kind, the faces beside the chip naming who. */
const soleChamp = (order: readonly ChampRef[]): ChampRef | null =>
  order.length === 1 ? order[0] : null;

/** `inSentence`: the label goes into a sentence, so a champion in it is marked;
 *  alone, as a chip's label, the name is the chip's own words. */
export function targetLabel(t: TranslateFn, policy: TargetPolicy, inSentence = false): string {
  const said = (name: string) => (inSentence ? markName(name) : name);
  switch (policy.t) {
    case "gameDefault":
      return t("plan.target.gameDefault");
    case "killable":
      return t("plan.target.killable");
    // One name reads as the champion; a list — or none yet — is said by its
    // kind, the faces beside the chip naming who.
    case "champ": {
      const one = soleChamp(policy.order);
      return one ? said(champPickLabel(t, one, "enemy")) : t("plan.target.enemyInOrder");
    }
    case "allyChamp": {
      const one = soleChamp(policy.order);
      return one ? said(champPickLabel(t, one, "ally")) : t("plan.target.allyInOrder");
    }
    case "deadAlly":
      return policy.pick === "highestMaxHp"
        ? t("plan.target.strongestFallen")
        : t("plan.target.firstFallen");
    case "deadChamp": {
      const one = soleChamp(policy.order);
      return one
        ? t("plan.target.champFallen", { who: markName(champPickLabel(t, one, "ally")) })
        : t("plan.target.fallenInOrder");
    }
    // A WHOLE key per SIDE: "ally that fits" and "enemy that fits" are two
    // phrases in a language that inflects them, not one with a swapped noun.
    case "where":
      if (targetCond(policy))
        return policy.side === "ally" ? t("plan.target.allyWhere") : t("plan.target.enemyWhere");
      return policy.side === "ally" ? t("plan.target.ally") : t("plan.target.enemy");
    case "self":
      return t("plan.target.self");
  }
}

/** How a `where` target picks, in words: "lowest SPD", "in this order". */
export function rankLabel(t: TranslateFn, by: TargetRank | undefined): string {
  if (by && "order" in by) return t("plan.target.byOrderLabel");
  const metric = metricLabel(t, by?.metric ?? { m: "hpPct" }, true);
  return by?.dir === "highest"
    ? t("plan.target.highest", { metric })
    : t("plan.target.lowest", { metric });
}

/** `bare` drops the "opponent" the chip's own label already carries — a key
 *  per voice, never a `.replace(/^opponent /, "")` on the full sentence. */
export function preCondLabel(t: TranslateFn, c: PreCond, bare = false): string {
  switch (c.p) {
    // The champion name and the blessing label are the game's own (SSOT #1).
    case "hasChamp":
      return bare
        ? t("fieldedTeam.preCond.hasChampBare", { name: markName(c.name) })
        : t("fieldedTeam.preCond.hasChamp", { name: markName(c.name) });
    case "power": {
      const cmp = c.cmp === "gt" ? CMP_LABEL.gt : CMP_LABEL.lt;
      const value = grouped(c.value);
      return bare
        ? t("fieldedTeam.preCond.powerBare", { cmp, value })
        : t("fieldedTeam.preCond.power", { cmp, value });
    }
    case "hasBlessing":
      return bare
        ? t("fieldedTeam.preCond.hasBlessingBare", { label: c.label })
        : t("fieldedTeam.preCond.hasBlessing", { label: c.label });
  }
}
