// Combat math for the battle UI: eHP, stat display, turn-order projection,
// shields, kit-skill partition. Principle: displayed VALUES always come from
// the engine's own numbers (Stats / BaseStats / ShieldValue) — never from
// assumed multipliers. Game vocabulary comes from the SSOT.

import { fixed } from "./i18n/locale";
import { translateNow } from "./i18n";
import gameSurface from "./gameSurface";
import { fillId, gameStatShort, onGameNames } from "./gameNames";
import type { BattleSkill, BattleSnapshot, BattleUnit } from "./api";
import { escapeRegExp } from "./nameGen";

const COMBAT = gameSurface.battle.combat;

type StatEffectKind = { stat: string; direction: 1 | -1 };
const STAT_EFFECT_KINDS = gameSurface.battle.statEffectKinds as Record<string, StatEffectKind>;
const DEAD_FLAG = gameSurface.battle.heroState.deadFlag;
const DEVOURED_FLAG = gameSurface.battle.heroState.devouredFlag;

/** Dead is the engine's own flag. HP alone says nothing: a clan boss (Demon
 *  Lord, Hydra, Chimera) reads 0 HP the whole fight — it cannot die, the
 *  fight is a damage count — and it hits as hard on turn 100 as on turn 1.
 *  Here rather than in states.ts because the turn
 *  order and the plan evaluator need it too, and states.ts imports both. */
export function isDead(unit: BattleUnit): boolean {
  return unit.status.includes(DEAD_FLAG);
}

/** Eaten by a Hydra head (combat-rules.md "Devoured"): alive, but out of
 *  reach — nothing can be cast on her, and she takes no turn again. */
export function isDevoured(unit: BattleUnit): boolean {
  return unit.status.includes(DEVOURED_FLAG);
}

const REVIVE_BLOCKED_FLAG = gameSurface.battle.heroState.reviveBlockedFlag;
const BLOCK_REVIVE_FAMILY = gameSurface.battle.heroState.reviveBlockedFamily;

/** Fallen, and a revive can bring them back: not eaten by a Hydra, and not
 *  under Block Revive (a debuff that stays on the dead). */
export function isRevivable(unit: BattleUnit): boolean {
  return (
    isDead(unit) &&
    !isDevoured(unit) &&
    !unit.status.includes(REVIVE_BLOCKED_FLAG) &&
    !unit.effects.some((e) => e.kind === BLOCK_REVIVE_FAMILY)
  );
}

const { tauntFamily, veilFamily } = gameSurface.battle.heroState;

/** The units of the other side an enemy skill may be aimed at, `foes` being
 *  those standing: the ones under Taunt while there are any, else no one
 *  under Veil while another stands without it — unless the skill `seesVeil`.
 *  An area skill is aimed by it too (SSOT `heroState._targetGuardComment`).
 *  The game refuses any other aim; a COPY of the battle plays it, so every
 *  move tried on one is asked here first. */
export function aimable(foes: readonly BattleUnit[], seesVeil = false): BattleUnit[] {
  const under = (family: string) => (u: BattleUnit) => u.effects.some((e) => e.kind === family);
  const taunting = foes.filter(under(tauntFamily));
  if (taunting.length) return taunting;
  const open = seesVeil ? [] : foes.filter((u) => !under(veilFamily)(u));
  return open.length ? open : [...foes];
}

/**
 * Effective HP (user-verified formula, constants in the SSOT):
 *   EHP = HP / ((1 − 0.85·(1 − e^(−2·DEF·(1−ID)/3000))) · (1 − DR))
 * `ignoreDefense` (ID) is the attacker's Ignore Defense and `damageReduction`
 * (DR) the defender's damage reduction (Strengthen etc.) — both 0 in the
 * attacker-less per-unit display. Validation: HP 155,927 / DEF 5,162 → ≈880k.
 */
export function ehp(hp: number, def: number, ignoreDefense = 0, damageReduction = 0): number {
  const mitigation =
    COMBAT.ehpMaxMitigation *
    (1 - Math.exp((-COMBAT.ehpDefExpFactor * def * (1 - ignoreDefense)) / COMBAT.ehpDefExpDivisor));
  return hp / ((1 - mitigation) * (1 - damageReduction));
}

/** Sum of the remaining shield strengths on a unit (from ShieldValue). */
export function shieldTotal(unit: BattleUnit): number {
  return unit.effects.reduce((sum, e) => sum + (e.shield_value ?? 0), 0);
}

// ------------------------------- max HP model -------------------------------
// Three distinct mechanics move a unit's HP ceiling and fill: healing raises
// current hp; Increase-Max-HP buffs raise the LIVE Health stat (the bar's
// track); Destroy-Max-HP shrinks the usable ceiling below the stat, tracked by
// the engine's DestroyedHealth (Restore-Destroyed-HP shrinks it back). All
// three re-read per snapshot, so the bar/text follow every one of them.

const STAT_ROLES = gameSurface.battle.statRoles;

/** A stat's short name in English, keyed by the engine field from the SSOT —
 *  the fallback for `STAT_SHORT`, and the words a game text in English uses. */
export const STAT_SHORT_EN: Readonly<Record<string, string>> = {
  [STAT_ROLES.maxHp]: "HP",
  [STAT_ROLES.attack]: "ATK",
  [STAT_ROLES.defence]: "DEF",
  [STAT_ROLES.speed]: "SPD",
  [STAT_ROLES.resistance]: "RES",
  [STAT_ROLES.accuracy]: "ACC",
  [STAT_ROLES.critChance]: "C.RATE",
  [STAT_ROLES.critDamage]: "C.DMG",
};

/** A stat's short name on screen — the app's ONE spelling of it: the game
 *  client's own abbreviation in its language (SSOT `gameNames.stats`), the
 *  English one where the game has none. */
export const STAT_SHORT: Record<string, string> = { ...STAT_SHORT_EN };
onGameNames(() => {
  for (const [field, en] of Object.entries(STAT_SHORT_EN))
    STAT_SHORT[field] = gameStatShort(field) ?? en;
});

/** The unit's full HP track: the engine's LIVE Health stat (includes
 *  Increase-Max-HP buffs). The destroyed portion still occupies this track —
 *  as a dead segment. */
export function baseMaxHp(unit: BattleUnit): number {
  return unit.stats[STAT_ROLES.maxHp] || unit.hp || 1;
}

/** Max HP destroyed off the unit (0 on old recordings), never more than the
 *  headroom above current hp — a destroyed amount can't cut into living HP. */
export function destroyedHp(unit: BattleUnit): number {
  const d = unit.destroyed_hp ?? 0;
  return Math.max(0, Math.min(d, baseMaxHp(unit) - unit.hp));
}

/** The usable HP ceiling: Health stat − destroyed, never below current hp.
 *  This is the max the game itself displays. */
export function effectiveMaxHp(unit: BattleUnit): number {
  return Math.max(1, unit.hp, baseMaxHp(unit) - destroyedHp(unit));
}

/** One shield currently on a unit — a champion can carry several at once
 *  (a team shield, a relic shield, Bone Shield…), each with its own source
 *  and remaining strength, so the bar shows them as separate segments. */
export type ShieldPart = { value: number; label: string; turns: number };

/** Every active shield, strongest first (empty when the unit has none). */
export function shieldParts(unit: BattleUnit): ShieldPart[] {
  return unit.effects
    .filter((e) => (e.shield_value ?? 0) > 0)
    .map((e) => ({
      value: e.shield_value as number,
      label: e.name ?? e.kind ?? String(e.type_id),
      turns: e.counter ?? e.turn_left,
    }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Turn meter for display, in percent of a full bar (engine 300 = 100%),
 * matching what the game shows. Overfill reads >100%.
 */
export function tmPercent(turnMeter: number): number {
  return (turnMeter / COMBAT.turnMeterMax) * 100;
}

export type LiveStats = {
  stats: Record<string, number>;
  /**
   * Direction per stat the engine itself reports as moved (current vs
   * BaseStats): 1 = above base, -1 = below. Exact, no assumptions.
   */
  changed: Record<string, 1 | -1>;
  /**
   * Stats a currently active buff/debuff targets (from the effect kind) where
   * the engine blocks show no delta — the exact overlay value lives in
   * HeroState.StatImpactByEffects (pending walker Dictionary support), so the
   * UI marks these with a hollow arrow instead of inventing a number.
   */
  hinted: Record<string, 1 | -1>;
};

/**
 * The stat block to display. The engine's `Stats` block is the champion's
 * PRE-FIGHT SHEET — gear, masteries, aura, Great Hall all folded in — and is
 * shown in BOTH modes (masteries belong on the sheet, not behind a toggle).
 * "Live stats" adds only IN-FIGHT signals: direction arrows for the stats
 * that active buffs/debuffs target (exact overlay values pending the
 * StatImpactByEffects bridge read). The naked `BaseStats` block stays in the
 * snapshot for future use but is not part of this toggle.
 *
 * Crit Rate is shown RAW, overcap and all. It used to be clamped to 100% here
 * on the rule that the cap bites before debuffs do — but that rule has never
 * been measured, the game's own `BattleStats` sheet has no clamp anywhere in
 * it, and no crit-cap constant exists in the game at all. Clamping the display
 * hid a real number the engine is holding; showing what the engine says cannot
 * be wrong in that direction. (The clamp that IS justified is a different one:
 * a crit PROBABILITY cannot exceed certainty, which is why the damage estimate
 * still caps it — `src-tauri/src/damage.rs`.)
 */
export function displayStats(unit: BattleUnit, live: boolean): LiveStats {
  const stats = unit.stats;
  const changed: Record<string, 1 | -1> = {};
  const hinted: Record<string, 1 | -1> = {};
  if (live) {
    for (const effect of unit.effects) {
      const kind = effect.kind ? STAT_EFFECT_KINDS[effect.kind] : undefined;
      if (kind) hinted[kind.stat] = kind.direction;
    }
  }
  return { stats, changed, hinted };
}

// ------------------------------ kit partition -------------------------------
// The engine's skill list mixes the champion's kit with granted entries
// (masteries, relic/arena passives). Verified live (VoidTower
// probe): kit skill ids relate to the hero type id arithmetically — hero 2006
// → 20001/20002/20004 — and masteries occupy their own id range. Both rules
// live in the SSOT (battle.skillKit).

const KIT = gameSurface.battle.skillKit;

export function isKitSkill(unit: BattleUnit, skill: BattleSkill): boolean {
  return (
    Math.floor(skill.type_id / KIT.skillIdDivisor) === Math.floor(unit.type_id / KIT.heroIdDivisor)
  );
}

export function isMasterySkill(skill: BattleSkill): boolean {
  const [lo, hi] = KIT.masteryIdRange;
  return skill.type_id >= lo && skill.type_id <= hi;
}

/** Whether a skill id is a RELIC's granted sub-skill (`relicIdRange`, which is
 *  half-open). Takes the bare id rather than a `BattleSkill`: the caller that
 *  needs it splits a champion's flat effect-row list into the relic's rows and
 *  the blessing's, and those rows carry an id, not a battle skill. */
export function isRelicGrantSkill(skillId: number): boolean {
  const [lo, hi] = KIT.relicIdRange;
  return skillId >= lo && skillId < hi;
}

/** Whether a skill id is the skill a BLESSING gives (`blessingIdRange`,
 *  half-open like the relic's). */
export function isBlessingGrantSkill(skillId: number): boolean {
  const [lo, hi] = KIT.blessingIdRange;
  return skillId >= lo && skillId < hi;
}

/** Fallback kit size when the id scheme doesn't match (special bosses). */
const KIT_FALLBACK = 6;

// Block Active Skills is already folded into each skill's `disabled` by the
// backend's unit read (`fold_active_skills_blocked`), so the kit is the order.
export function kitSkills(unit: BattleUnit): BattleSkill[] {
  // The engine's own kit-only list is EXACT (and in kit order) when present;
  // the id-arithmetic rule covers recordings that predate it.
  const exact = unit.kit_skill_ids;
  if (exact && exact.length > 0) {
    return exact
      .map((id) => unit.skills.find((s) => s.type_id === id))
      .filter((s): s is BattleSkill => s !== undefined);
  }
  const kit = unit.skills.filter((s) => isKitSkill(unit, s));
  // Unknown id scheme: take the leading block, never the whole 25+ list.
  return kit.length > 0 ? kit : unit.skills.slice(0, KIT_FALLBACK);
}

export function grantedSkills(unit: BattleUnit): BattleSkill[] {
  const exact = unit.kit_skill_ids;
  if (exact && exact.length > 0) {
    const kitIds = new Set(exact);
    return unit.skills.filter((s) => !kitIds.has(s.type_id));
  }
  const kit = unit.skills.filter((s) => isKitSkill(unit, s));
  return kit.length > 0
    ? unit.skills.filter((s) => !isKitSkill(unit, s))
    : unit.skills.slice(KIT_FALLBACK);
}

/** One badge in the card's kit row: the skill, its CAST index (its position in
 *  `kitSkills()` order — what `battle_cast` and the cast-flash diff expect),
 *  and its display label. */
export type KitBadge = { skill: BattleSkill; castIndex: number; label: string };

/** True when a skill is a passive — the game's own naming marks passives with
 *  a "[P]" suffix (locale-independent; corpus-wide convention). Unnamed skills
 *  can't be classified and count as active. */
export function isPassiveSkill(skill: BattleSkill): boolean {
  return (skill.name ?? "").trimEnd().endsWith(gameSurface.staticData.localization.passiveMarker);
}

/**
 * The kit row's badges. The champion's own id bucket holds more than the
 * castable A1..Ax: real passives ("[P]" names) and unnamed internal sub-skills
 * (baked l10n placeholders). Labelling by raw position painted those as
 * phantom "A5"/"A6" tiles — instead actives count up A1..Ax in kit order,
 * passives show "P", and placeholder internals are hidden (they join the "+N"
 * overflow). Cast indices are preserved, so display filtering never shifts
 * what a plan cast targets.
 */
export function kitBadges(unit: BattleUnit): KitBadge[] {
  const out: KitBadge[] = [];
  let actives = 0;
  kitSkills(unit).forEach((skill, castIndex) => {
    if (isPlaceholderSkillName(skill)) return;
    if (isPassiveSkill(skill)) {
      out.push({ skill, castIndex, label: "P" });
    } else {
      actives += 1;
      out.push({ skill, castIndex, label: `A${actives}` });
    }
  });
  return out;
}

// ----------------------------- turn projection ------------------------------

export type TurnOrderEntry = {
  unit: BattleUnit;
  isPlayer: boolean;
  /** Projected cumulative fill time until this turn (0 = ready right now). */
  timeToAct: number;
};

/** Whether `u` is the unit whose turn the engine says it is (ActiveHero).
 *  Id 0 is VALID (the first unit); −1 marks unresolved. Owner disambiguates
 *  if a mode ever repeats instance ids; owner 0 is "not said". The ONE
 *  spelling of the rule — the Battle page, the runner, the video. */
export function isActiveHero(s: BattleSnapshot, u: BattleUnit): boolean {
  return (
    s.active_hero_id >= 0 &&
    u.id === s.active_hero_id &&
    (s.active_hero_owner_id === 0 || u.owner_id === s.active_hero_owner_id)
  );
}

/** "Whose turn is it", by the engine's ActiveHero; undefined when unresolved
 *  (the caller falls back to `turnOrder`'s projection). */
export function activeUnit(s: BattleSnapshot | null): BattleUnit | undefined {
  if (!s) return undefined;
  return s.teams.flatMap((tm) => tm.units).find((u) => isActiveHero(s, u));
}

/** A board's teams, ours first. */
export function teamsOursFirst<T extends { is_player: boolean }>(teams: readonly T[]): T[] {
  return [...teams].sort((a, b) => (a.is_player === b.is_player ? 0 : a.is_player ? -1 : 1));
}

/**
 * Projects the next `count` turns by simulating the TM race as measured live
 * (docs/reference/data/turn-meter.md): all living units gain TM ∝ SPD —
 * including past the act threshold (300 = full bar) during turn resolution —
 * the unit with the highest TM at/above the threshold takes the turn (ties by
 * team order), and resets to 0 at the END of its turn while everyone else
 * keeps filling. A fast champion can therefore correctly appear twice before
 * a slow one. TM-manipulation effects and the small in-turn tick window are
 * not simulated — the projection refreshes with every snapshot.
 */
export function turnOrder(
  teams: { index: number; is_player: boolean; units: BattleUnit[] }[],
  count = 8,
): TurnOrderEntry[] {
  const threshold = COMBAT.turnMeterMax;
  const sim = teams.flatMap((team) =>
    team.units
      .filter((u) => !isDead(u))
      .map((unit) => ({
        unit,
        isPlayer: team.is_player,
        // Engine team order (FirstTeam before SecondTeam), then slot — the
        // tie-break among equal turn meters.
        order: team.index * 1000 + unit.slot,
        tm: unit.turn_meter,
        spd: unit.stats["Speed"] || 1,
      })),
  );
  const out: TurnOrderEntry[] = [];
  let elapsed = 0;
  for (let k = 0; k < count && sim.length > 0; k++) {
    if (!sim.some((s) => s.tm >= threshold)) {
      // Nobody ready: tick everyone forward until the first crosses.
      const t = Math.min(...sim.map((s) => (threshold - s.tm) / s.spd));
      elapsed += t;
      for (const s of sim) s.tm += s.spd * t;
    }
    const actor = sim
      .filter((s) => s.tm >= threshold - 1e-9)
      .sort((a, b) => b.tm - a.tm || a.order - b.order)[0];
    if (!actor) break;
    out.push({ unit: actor.unit, isPlayer: actor.isPlayer, timeToAct: elapsed });
    actor.tm = 0;
  }
  return out;
}

const L10N = gameSurface.staticData.localization;

/** True when `name` is the game's baked l10n placeholder for this id. */
function isPlaceholder(name: string | null | undefined, format: string, id: number): boolean {
  return name != null && name === fillId(format, id);
}

/**
 * Strips the game's embedded wrap marker (`HasBreakSymbol` strings — hero
 * short names like "Archmage●Hellmut") to a plain space, as Rust's
 * `clean_name` does live reads; this covers recordings that predate that.
 */
function cleanName(name: string): string {
  // The marker is where the game's renderer may wrap: a plain space keeps
  // that meaning (a non-breaking one glued "Miscreated Monster" into one word
  // that a two-line tile then broke inside).
  // Names read before Rust's `clean_name` did the same carry a non-breaking
  // space there instead: read back as the plain one.
  return name
    .split(L10N.breakSymbol)
    .join(" ")
    .replace(/\u00A0/g, " ");
}

/**
 * True when a skill's name is the game's own baked "unnamed internal skill"
 * placeholder (relic/blessing internals) — the UI hides those from chip lists
 * and falls back to "A{n}" labels in kit rows.
 */
export function isPlaceholderSkillName(skill: BattleSkill): boolean {
  return isPlaceholder(skill.name, L10N.placeholderSkillName, skill.type_id);
}

/**
 * A skill NAME worth showing, or null. The name half of `skillDescription`,
 * and it exists for the same reason: a relic's or blessing's grant skill is an
 * unnamed internal, so the corpus carries the game's own baked placeholder
 * ("Skill 3000039 name") — which reached the optimizer's effect rows verbatim.
 * Both the OWN-id form and the any-id form are
 * rejected: blessing internals carry a FOREIGN id in their placeholder, the
 * same trap `skillDescription` already guards.
 */
export function skillName(name: string | null | undefined, skillId: number): string | null {
  if (
    name == null ||
    isPlaceholder(name, L10N.placeholderSkillName, skillId) ||
    isAnyPlaceholder(name, L10N.placeholderSkillName)
  ) {
    return null;
  }
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * A skill description worth showing, or null: the corpus carries the game's
 * baked "Skill {id} description" placeholder for skills the dump's language
 * pack hadn't localized — those never reach the UI. The game's rich-text
 * markup stays IN the returned string — display code renders the color
 * tokens (effect names) styled and drops the rest (`formatSkillDescription`
 * in the optimizer tabs).
 */
export function skillDescription(
  description: string | null | undefined,
  skillId: number,
): string | null {
  if (
    description == null ||
    isPlaceholder(description, L10N.placeholderSkillDescription, skillId) ||
    isAnyPlaceholder(description, L10N.placeholderSkillDescription)
  ) {
    return null;
  }
  return cleanGameText(description) || null;
}

/** The game's own text, tidied for display: CRLF → LF, runs of spaces
 *  collapsed, at most one blank line between paragraphs — its LINE BREAKS
 *  kept. The game lays a blessing out in paragraphs
 *  with "High Awakening Bonus" on a line of its own; squashed to one line it
 *  read as a run-on sentence. `formatGameRichText` turns the breaks into
 *  blocks. */
export function cleanGameText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The placeholder format with ANY id — the blessing grant skills carry
 *  "Skill 6666618 description" (a foreign id, the same for all 30 of them),
 *  which the own-id check cannot see. */
function isAnyPlaceholder(text: string, format: string): boolean {
  const [head, tail] = format.split("{id}");
  if (tail == null) return false;
  const re = new RegExp(`^${escapeRegExp(head)}\\d+${escapeRegExp(tail)}$`);
  return re.test(text.trim());
}

type NamedUnit = {
  short_name?: string | null;
  name: string | null;
  type_id: number;
};

/**
 * Display-short champion name for cards and video — the game's own explicit
 * `HeroType.ShortName` (no heuristics); falls back to the full name for old
 * recordings that predate the field. The detail panel keeps the full name.
 * Baked l10n placeholders ("Hero {id} short name" for champions the client
 * hasn't localized) are treated as missing, never shown.
 */
export function shortName(unit: NamedUnit): string {
  const short = isPlaceholder(unit.short_name, L10N.placeholderHeroShortName, unit.type_id)
    ? null
    : unit.short_name;
  return short ? cleanName(short) : fullName(unit);
}

/** Display full name (panel header); placeholder-aware like `shortName`. */
export function fullName(unit: NamedUnit): string {
  const name = isPlaceholder(unit.name, L10N.placeholderHeroName, unit.type_id) ? null : unit.name;
  const short = isPlaceholder(unit.short_name, L10N.placeholderHeroShortName, unit.type_id)
    ? null
    : unit.short_name;
  const best = name || short;
  return best ? cleanName(best) : translateNow("champion.unnamed", { id: unit.type_id });
}

// ------------------------------- formatting ---------------------------------

/** A figure in at most six characters ("999.9M", "16.8B"). The unit is
 *  picked AFTER rounding: 999,960 is "1.0M", never "1000.0k". */
export function fmtNum(n: number): string {
  if (Math.abs(n) >= 999_950_000) return `${fixed(n / 1_000_000_000, 1)}B`;
  if (Math.abs(n) >= 999_950) return `${fixed(n / 1_000_000, 1)}M`;
  if (Math.abs(n) >= 10_000) return `${fixed(n / 1000, 1)}k`;
  return String(Math.round(n));
}

/** What a fixed-point read may miss a whole number by (85% reads 84.9999997). */
const FIXED_POINT_SLACK = 1e-4;

/** C.RATE as the game shows it: whole percents, rounded DOWN (its 12.00
 *  build on). 99.75% reads 99%, because that hit can still fail to crit. */
export function fmtCritRate(fraction: number): string {
  return `${Math.floor(fraction * 100 + FIXED_POINT_SLACK)}%`;
}

/** A stat total to the whole, as the game's champion page rounds it: to the
 *  nearest, an exact half DOWN (C.RATE is `fmtCritRate`). `+ 0` turns the -0
 *  a ceil can leave into 0. */
export function roundStat(v: number): number {
  return Math.ceil(v - 0.5 - FIXED_POINT_SLACK) + 0;
}

/** A stat total for display, by its engine field name; the crit stats are
 *  fractions → percent. */
export function fmtStat(key: string, value: number): string {
  if (key === STAT_ROLES.critChance) return fmtCritRate(value);
  return key === STAT_ROLES.critDamage || key === STAT_ROLES.critHeal
    ? `${roundStat(value * 100)}%`
    : fmtNum(roundStat(value));
}
