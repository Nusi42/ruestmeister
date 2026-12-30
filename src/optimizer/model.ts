// Optimizer domain model: SSOT-derived constants, store-payload decoding,
// pool building, and the mapping onto the Rust solver's wire types. All
// game constants come from shared/game-surface.json or the distilled corpora
// — never literals here.

import { localNumbers, fixed, upTo, grouped } from "../i18n/locale";
import { DEFAULT_GEAR_GUARD_TEAM_GEAR, DEFAULT_RESULTS_SHOWN } from "../appConsts";
import { decodeUsage, type Usage } from "../usage";
import { num, nums, strs } from "../decode";
import { clamp } from "../motion";
import gameSurface from "../gameSurface";
import {
  gameMasteryText,
  gameName,
  gameSkillName,
  gameText,
  layGameNames,
  onGameNames,
} from "../gameNames";
import { nameWithCopy, numberedNames } from "../copyMarks";
import { ascensionOf, baseTypeId, champHit } from "../heroKind";
import { decodeGearStats, type GearStats } from "../gearStats";
import artifactSets from "../../docs/reference/data/artifact-sets.json";
import { CAPSTONE_IDS } from "../capstones";
import masteryTree from "../../docs/reference/data/mastery-tree.json";
import blessingsCorpus from "../../docs/reference/data/blessings.json";
import relicsCorpus from "../../docs/reference/data/relics.json";
import skillBooksCorpus from "../../docs/reference/data/skill-books.json";
import statRanges from "../../docs/reference/data/artifact-stat-ranges.json";
import stageCorpus from "../../docs/reference/data/stages.json";
import heroScaleCorpus from "../../docs/reference/data/hero-stat-scale.json";
import areaBonusCorpus from "../../docs/reference/data/area-bonuses.json";
import foggyForestNodes from "../../docs/reference/data/foggy-forest-nodes.json";
import setDescriptions from "../assets/setDescriptions.json";
import { translateNow, type I18nKey, type TranslateFn } from "../i18n";
import {
  effectIconId,
  isSetEffect,
  newTeamBattle,
  normalizeFightPlace,
  normalizeTeamBattle,
  sameChamp,
  STATUS_FAMILIES,
  teamPlaceOf,
  type FightPlace,
  type TeamBattle,
} from "../plans";
import { uid } from "../model";
import {
  api,
  SQUISHY_ACC,
  SQUISHY_ATK,
  SQUISHY_DEF,
  SQUISHY_HP,
  SQUISHY_IGNORE_DEF,
  SQUISHY_LEVEL,
  SQUISHY_RES,
  SQUISHY_SPD,
  TIE_TOLERANCE_MAX_PCT,
  type AppConfig,
  type NamedEnemy,
  type Potentials,
  type HeroBaseStats,
  type HeroRow,
  type RosterChamp,
  type SlotModifiers,
  type SolverBuild,
  type SolverPiece,
  type SolverStatLine,
  type StoreDump,
  type StoredPreset,
  type RotationConfig,
  type UnitSetup,
} from "../api";
import {
  cleanGameText,
  ehp,
  fmtCritRate,
  fullName,
  roundStat,
  shortName,
  STAT_SHORT,
} from "../stats";

const ART = gameSurface.artifacts;
const FIXED_SCALE = gameSurface.battle.fixedScale;
const COMBAT = gameSurface.battle.combat;
const DEBUFF = gameSurface.battle.debuffLand;
const SKILL_TYPE = gameSurface.staticData.skillType;

/** How often the quoted ACCURACY should LAND a debuff, absent a setting. */
export const DEBUFF_LAND_TARGET = 0.95;

/** How often the quoted RESISTANCE should RESIST one, absent a setting.
 *
 *  Lower than the landing figure on purpose: the curve
 *  is not symmetric, so 95% landing costs ~14 accuracy over their resistance
 *  while 95% resisting costs ~148 resistance over their accuracy. 90% is where
 *  resistance is still a stat a build can actually reach. */
export const DEBUFF_RESIST_TARGET = 0.9;

/** The step a quoted chance moves in — the Settings fields take whole
 *  percents — and the "hair" the reachable band stops short of the curve's
 *  asymptotes by: at exactly the cap the required accuracy is infinite, which
 *  is not a number to show. */
const DEBUFF_CHANCE_STEP = 0.01;

/** The chances the curve can actually reach, one step inside its asymptotes.
 *  Every quoted chance — a setting typed in, one read from a hand-edited
 *  config — is held to this band before it meets the curve. */
export const DEBUFF_CHANCE_BAND = {
  min: DEBUFF.chanceFloor + DEBUFF_CHANCE_STEP,
  max: DEBUFF.chanceCap - DEBUFF_CHANCE_STEP,
};

/** A quoted chance held inside `DEBUFF_CHANCE_BAND`. */
export function clampDebuffChance(chance: number): number {
  return Math.min(DEBUFF_CHANCE_BAND.max, Math.max(DEBUFF_CHANCE_BAND.min, chance));
}

/**
 * The chance a debuff lands, given the caster's ACC against the target's RES.
 *
 * One continuous curve in `res − acc`, in two branches that meet exactly at the
 * split (both give 0.70). It SATURATES rather than clamping — 0.97 as accuracy
 * runs away, 0.03 as resistance does — which is the game's 3% absolute
 * fail/succeed rate seen from either end.
 *
 * Accuracy is heavily favoured, and the asymmetry is the whole point of showing
 * these numbers: `acc = res + 13` already lands 95%, while holding a debuff to
 * a 5% chance needs `res = acc + 147`.
 */
export function debuffLandChance(acc: number, res: number): number {
  const d = (res - acc) / DEBUFF.deltaScale;
  const mid = DEBUFF.midpoint;
  return res - acc >= DEBUFF.splitDelta
    ? DEBUFF.chanceFloor + DEBUFF.lowSpan * Math.exp(DEBUFF.lowRate * (mid - d))
    : DEBUFF.chanceCap - DEBUFF.highDrop * Math.exp(DEBUFF.highRate * (d - mid));
}

/**
 * The `res − acc` gap (in curve units) at which a debuff lands with probability
 * `chance`, or null when the curve never gets there — nothing beats the 0.97
 * cap, nothing sinks under the 0.03 floor, and a chance AT either would put a
 * logarithm at zero.
 *
 * The inverse of `debuffLandChance`, solved on whichever branch actually holds
 * at that probability — the two meet at 0.70, so the target picks the branch.
 */
function debuffDeltaForChance(chance: number): number | null {
  if (chance >= DEBUFF.chanceCap || chance <= DEBUFF.chanceFloor) return null;
  const mid = DEBUFF.midpoint;
  return chance >= DEBUFF.chanceFloor + DEBUFF.lowSpan
    ? // On the high branch: cap − drop·e^(rate·(d − mid)) = chance.
      Math.log((DEBUFF.chanceCap - chance) / DEBUFF.highDrop) / DEBUFF.highRate + mid
    : // On the low branch: floor + span·e^(rate·(mid − d)) = chance.
      mid - Math.log((chance - DEBUFF.chanceFloor) / DEBUFF.lowSpan) / DEBUFF.lowRate;
}

/** The ACCURACY needed to land a debuff on `res` with probability `chance`, or
 *  null when the curve never reaches it. */
export function accuracyForLandChance(res: number, chance: number): number | null {
  const d = debuffDeltaForChance(chance);
  return d == null ? null : res - d * DEBUFF.deltaScale;
}

/** The RESISTANCE needed to hold a debuff from `acc` to at most `chance`, or
 *  null when the curve never gets that low. */
export function resistanceForLandChance(acc: number, chance: number): number | null {
  const d = debuffDeltaForChance(chance);
  return d == null ? null : acc + d * DEBUFF.deltaScale;
}

// ---------------------------------------------------------------------------
// stat axes (order = SSOT artifacts.statKinds ids 1..8)
// ---------------------------------------------------------------------------

export const STAT_COUNT = 8;

/** Engine stat name per axis index (axis = statKind id − 1). */
export const STAT_AXES: string[] = Array.from({ length: STAT_COUNT }, (_, axis) => {
  const kinds = ART.statKinds as Record<string, string>;
  return kinds[String(axis + 1)] ?? `stat${axis + 1}`;
});

/** Short display label per axis (`STAT_SHORT`, by the axis's engine field). */
export const STAT_LABELS = STAT_AXES.map((field) => STAT_SHORT[field] ?? field);

/** Axes whose values are fractions rendered as percent. */
export const PERCENT_AXES = new Set<number>([6, 7]);

export const HP_AXIS = 0;
export const ATK_AXIS = 1;
export const DEF_AXIS = 2;
export const SPD_AXIS = 3;
export const RES_AXIS = 4;
export const ACC_AXIS = 5;
export const CRIT_RATE_AXIS = 6;
export const CRIT_DMG_AXIS = 7;

/** THE order stats are shown in, everywhere: the game's own champion sheet's.
 *  Only what is drawn follows it; an axis index (the solver's, the stored
 *  settings') stays the stat kind's id. */
export const STAT_ORDER: readonly number[] = [
  HP_AXIS,
  ATK_AXIS,
  DEF_AXIS,
  SPD_AXIS,
  CRIT_RATE_AXIS,
  CRIT_DMG_AXIS,
  RES_AXIS,
  ACC_AXIS,
];

const statRank = (axis: number) => {
  const at = STAT_ORDER.indexOf(axis);
  return at < 0 ? axis : at;
};

/** Sorts axes as they are shown; one that is no sheet stat keeps its index
 *  (the anomalous ones after the eight, a "none" of -1 before them). */
export const byStatOrder = (a: number, b: number) => statRank(a) - statRank(b);

/** A per-axis row as it is shown: each stat's axis with its value. */
export const inStatOrder = <T>(values: readonly T[]): [axis: number, value: T][] =>
  STAT_ORDER.map((axis) => [axis, values[axis]!]);

/** Health is counted in FIFTEENS: every champion's HP is fifteen times a
 *  smaller number, which is the one the corpus and the scaling work in. The
 *  game's number, so the SSOT owns it. */
export const HP_UNIT: number = gameSurface.staticData.heroType.hpUnit;

/** `level:grade` → the multiplier that turns a champion type's base sheet into
 *  her real one. Measured from the game (see the corpus comment). */
const HERO_SCALE: Record<string, number> =
  (heroScaleCorpus as { scale?: Record<string, number> }).scale ?? {};

// ---------------------------------------------------------------------------
// anomalous accessory substats (SSOT artifacts.anomalousStatKinds): solver
// axes 8..15, stat ids 11..18 (axis = id − 3). Accessory-only, substat-only,
// percent-shaped fractions that add directly. ALL EIGHT ARE BONUSES — the
// "minus" family means damage TAKEN reduced in that content, never a penalty.
// ---------------------------------------------------------------------------

export const ANOM_BASE = 8;
export const ANOM_COUNT = 8;
/** The solver's two INTERNAL axes past the anomalous ones (Rust `SET_CUT`,
 *  `SET_SHIELD`): the worn sets' damage-taken cut and their shield share.
 *  No piece carries them; a build's totals do. */
export const SET_CUT_AXIS = ANOM_BASE + ANOM_COUNT;
export const SET_SHIELD_AXIS = SET_CUT_AXIS + 1;
/** The solver's full axis space (mirrors Rust `optimizer::STATS`) — every
 *  wire array Rust reads as `[f64; STATS]` is this wide. */
export const SOLVER_STAT_COUNT = SET_SHIELD_AXIS + 1;

type AnomalousKindEntry = {
  key: string;
  gameKind: string;
  gameKindId: number;
  /** Where the stat applies ("pve" | "pvp" | "boss" | "dungeon"). */
  content: string;
  /** "dealt" increases damage dealt there; "taken" DECREASES damage taken. */
  direction: string;
};
const ANOM_KINDS = (ART as { anomalousStatKinds?: Record<string, AnomalousKindEntry> })
  .anomalousStatKinds;

/** Short display label per anomalous axis 0..7 — the player-facing
 *  vocabulary SFC established: content mode + ⚔ (damage dealt up) or
 *  🛡 (damage taken down). UI vocabulary, not game data. */
export const ANOM_LABELS: I18nKey[] = [
  "anom.pveDealt",
  "anom.pvpDealt",
  "anom.bossDealt",
  "anom.dngDealt",
  "anom.pveTaken",
  "anom.pvpTaken",
  "anom.bossTaken",
  "anom.dngTaken",
];

/** One hover explanation per anomalous axis (same order as ANOM_LABELS). */
export const ANOM_TOOLTIPS: I18nKey[] = [
  "anom.pveDealtTip",
  "anom.pvpDealtTip",
  "anom.bossDealtTip",
  "anom.dngDealtTip",
  "anom.pveTakenTip",
  "anom.pvpTakenTip",
  "anom.bossTakenTip",
  "anom.dngTakenTip",
];

/** Shared closing line of every anomalous hover (mirrors SFC's note). */
export const ANOM_TOOLTIP_NOTE: I18nKey = "anom.note";

/** An anomalous axis's short label ("PvE ⚔"), or a bare fallback for an axis
 *  the table does not name. */
export function anomAxisLabel(axis: number, t: TranslateFn): string {
  const key = ANOM_LABELS[axis];
  return key ? t(key) : `stat${axis}`;
}

/** Its hover: what the axis does, then the shared anomalous note. One key
 *  joins them, so a language decides the join rather than inheriting a
 *  hardcoded space. */
export function anomAxisHover(axis: number, t: TranslateFn): string {
  const key = ANOM_TOOLTIPS[axis];
  return t("anom.hover", { tip: key ? t(key) : "", note: t(ANOM_TOOLTIP_NOTE) });
}

/** Stat-block id → solver axis (classic 1..8, anomalous 11..18; null otherwise). */
export function statIdToAxis(id: number): number | null {
  if (id >= 1 && id <= 8) return id - 1;
  if (id >= 11 && id <= 18) return id - 3;
  return null;
}

/** Solver axis → stat-block id (inverse of statIdToAxis). */
export function axisToStatId(axis: number): number {
  return axis < ANOM_BASE ? axis + 1 : axis + 3;
}

/** Whether a value on this axis adds DIRECTLY to the stat rather than as a
 *  share of the champion's base. Points always do; on the crit axes a
 *  "percent" value is an absolute addition to the crit fraction (+30% C.DMG
 *  is +0.30, never 30% of the base), and the anomalous axes are the same
 *  shape — a champion has no base value on those at all.
 *
 *  ONE door, because everything that folds a percent value asks it: gear
 *  lines, set bonuses, mastery nodes and the scenario's aura/area bonuses.
 *  Mirror of Rust `StatLine::adds_directly` (verified against the game's own
 *  `CalcArtifactsBonus`); the two must answer alike or the frontend's Current
 *  column and the solver's score describe different champions. */
export function addsDirectly(axis: number, flat = false): boolean {
  return flat || PERCENT_AXES.has(axis) || axis >= ANOM_BASE;
}

/** Widens a classic 8-axis sheet to the solver's full axis space (anomalous
 *  axes zero) — oracle captures are 8-wide by nature; the Rust side's wire
 *  types are full-width (mirror of Rust `core_sheet`). */
export function solverSheet(core: number[]): number[] {
  return Array.from({ length: SOLVER_STAT_COUNT }, (_, axis) => core[axis] ?? 0);
}

/** Narrows a solver-width array to the classic 8 axes — THE one documented
 *  door in that direction (pairs with `solverSheet`): oracle sheets and
 *  every 8-axis consumer may only compare/render what survives this. */
export function coreSlice(sheet: number[]): number[] {
  return sheet.slice(0, STAT_COUNT);
}

/** The ANOMALOUS half of a solver-width array, re-based to ANOM space 0..7 —
 *  the other documented door, and the shape every anomalous consumer takes
 *  (`wornAnomTotals`, `takenReduction`, the Results columns). */
export function anomSlice(sheet: number[]): number[] {
  return Array.from({ length: ANOM_COUNT }, (_, i) => sheet[ANOM_BASE + i] ?? 0);
}

/** Display label across the FULL solver axis space. Anomalous axes are named
 *  by CATALOG KEY (unlike the game-owned stat labels), so this needs `t` to
 *  resolve them — returning the key itself printed `anom.pveDealt` at the
 *  user. */
export function solverAxisLabel(axis: number, t: TranslateFn): string {
  if (axis < ANOM_BASE) return STAT_LABELS[axis] ?? `stat${axis}`;
  const key = ANOM_LABELS[axis - ANOM_BASE];
  return key ? t(key) : `stat${axis}`;
}

/** "1.25%" — an anomalous fraction in its display unit (the 1.25 grid needs
 *  two decimals; trailing zeros stay so columns align). */
export function fmtAnomValue(fraction: number): string {
  return `${fixed(fraction * 100, 2)}%`;
}

/** Real stat cap per axis (fraction), where the game has one. */
export function statCap(axis: number): number | null {
  return axis === CRIT_RATE_AXIS ? COMBAT.critChanceCap : null;
}

// ---------------------------------------------------------------------------
// ignore-DEF (stat kind 10 — outside the 8 gear axes, but sets grant it)
// ---------------------------------------------------------------------------

/** setKindId → ignore-DEF fraction per REPORTED set count (classic sets by
 *  completions, variable sets by worn pieces — the same numbers builds
 *  report; Merciless-style ladders included since an audit) —
 *  resolved Rust-side from the corpora, fetched once at app start (state
 *  bootstrap). Unknown sets read 0 until the fetch lands. */
let IGNORE_DEF_BY_SET: Record<string, number[]> = {};

/** setKindIds whose set skill the damage model resolved — filled by the same
 *  bootstrap fetch. Empty until it lands, which reads as "nothing scored":
 *  the tooltip then warns on every proc set, the honest side to err on. */
let SCORED_PROC_SETS: Set<number> = new Set();

export async function loadIgnoreDefSets(): Promise<void> {
  try {
    IGNORE_DEF_BY_SET = await api.optimizerSetIgnoreDef();
  } catch {
    /* command unavailable — ignore-DEF columns read the champ's own share */
  }
  try {
    SCORED_PROC_SETS = new Set(await api.optimizerScoredProcSets());
  } catch {
    /* command unavailable — every proc set keeps its "not scored" note */
  }
}

/** Effective ignore-DEF fraction of a build: the champ's own non-gear stat
 *  plus what the given sets grant at their reported counts. */
export function ignoreDefWith(champOther: number, sets: [number, number][]): number {
  return (
    champOther +
    sets.reduce((sum, [set, n]) => {
      const arr = IGNORE_DEF_BY_SET[String(set)];
      if (!arr || arr.length === 0) return sum;
      return sum + (arr[Math.min(n, arr.length - 1)] ?? 0);
    }, 0)
  );
}

/** A champion's two DERIVED combat numbers for any plain stat surface — the
 *  roster table, a champion card, a gear panel.
 *
 *  eHP is only defined against an attacker, and none of these surfaces has a
 *  Scenario to read one from: `assumedIgnoreDef` is the app-wide Settings
 *  answer (`config.stats.assumed_ignore_def`), stated once instead of each
 *  table quietly assuming a defender's best case. The optimizer does NOT come
 *  through here — it scores its Scenario's own Enemy card (`scenarioEhp`).
 *
 *  Her OWN ignore-DEF is what she brings as an attacker (non-gear share plus
 *  what her worn sets grant), which is a different number in the other
 *  direction — both are shown because a stat table answers both questions. */
export function displayCombat(
  champ: UiChampion,
  wornSets: [number, number][],
  assumedIgnoreDef: number,
): { ehp: number | null; ignoreDef: number } {
  const totals = currentTotals(champ);
  return {
    ehp: totals == null ? null : sheetEhp(totals, assumedIgnoreDef),
    ignoreDef: ignoreDefWith(champ.ignoreDefOther, wornSets),
  };
}

/** eHP of a stat sheet (the 8 totals) against the attacker Settings names —
 *  ONE reading, so the champion card, the team card's now and saved columns
 *  and the Champions table state one number for one sheet. */
export function sheetEhp(totals: readonly number[], assumedIgnoreDef: number): number {
  return ehp(totals[HP_AXIS] ?? 0, totals[DEF_AXIS] ?? 0, clampFraction(assumedIgnoreDef));
}

function clampFraction(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

export function fmtIgnoreDef(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10}%`;
}

/** Why the current gear's Score cell is a dash before any run. A score is a
 *  fraction of what the pool can REACH, and that divisor comes from the ghost
 *  pass a real search opens with — so there is no honest number to show yet,
 *  and the dash explains itself rather than being read as a zero. */
export const NO_SCORE_YET: I18nKey = "results.noScoreYet";

/** One stat amount as text: a fraction reads as a percent on the 0.1 grid,
 *  points as a whole number with thousands grouped. EVERY surface that
 *  prints a line's value comes through here — the gear panel, a relic's
 *  stats, an awakening rank, an aura — so "8,500 HP" is spelled one way.
 *  `percent` is the LINE's nature: a percent axis, or a share rather than
 *  points on any other. */
export function fmtShare(percent: boolean, value: number): string {
  return percent ? `${upTo(value * 100, 1)}%` : grouped(Math.round(value));
}

/** A champion's stat TOTAL, rounded the way the game's champion page rounds
 *  it: C.RATE down, every other stat to the nearest whole, an exact half
 *  down. A difference or a piece's own line is `fmtStatAmount`. */
export function fmtStatValue(axis: number, value: number): string {
  if (axis >= ANOM_BASE) return fmtAnomValue(value);
  if (axis === CRIT_RATE_AXIS) return fmtCritRate(value);
  const percent = PERCENT_AXES.has(axis);
  return fmtShare(percent, percent ? roundStat(value * 100) / 100 : roundStat(value));
}

/** An amount of a stat that is no total — what a build adds, a piece's
 *  line, a threshold: percents keep their 0.1 grid. */
export function fmtStatAmount(axis: number, value: number): string {
  return axis >= ANOM_BASE ? fmtAnomValue(value) : fmtShare(PERCENT_AXES.has(axis), value);
}

/** Exactly two decimals, grouped the reader's way — what `preciseStat` adds. */
export const TWO_DECIMALS = localNumbers({
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** The highest C.RATE, in percent, two decimals can show without reading as
 *  100% — a rate under 100% never rounds up to it. */
const CRIT_UNDER_FULL = 99.99;

/** A stat to the decimals that matter, for a Results cell's hover:
 *  SPD always to two decimals, since turn order is
 *  decided by fractions, and C.RATE from 99.0% to under 100%, where the
 *  cell reads 99% and the decimals tell how little is missing to crit every
 *  time — so a rate under 100% reads at most 99.99%. Null for
 *  any other stat or value: its cell already says it the way the game
 *  rounds it. */
export function preciseStat(axis: number, value: number): string | null {
  const two = (v: number) => TWO_DECIMALS.format(v);
  if (axis === SPD_AXIS) return two(value);
  if (axis === CRIT_RATE_AXIS && value >= 0.99 && value < 1)
    return `${two(Math.min(value * 100, CRIT_UNDER_FULL))}%`;
  return null;
}

/** Which way `value` stands against `other` AT DISPLAY PRECISION — judged on
 *  the formatted text, so a difference the format rounds away is "same". The
 *  team card's Saved | Now and the agent's `teams.savedStats` read it. */
export function shownMove(
  value: number,
  other: number,
  fmt: (v: number) => string,
): "up" | "down" | "same" {
  return fmt(value) === fmt(other) ? "same" : value > other ? "up" : "down";
}

// ---------------------------------------------------------------------------
// masteries (distilled corpus: id → name/tree position/stat bonus)
// ---------------------------------------------------------------------------

export type MasteryBonus = {
  /** Engine stat name; null = the Lore-of-Steel set-bonus amplifier. */
  stat: string | null;
  value: number;
  absolute: boolean;
};

export type MasteryInfo = {
  id: number;
  name: string | null;
  /** The game's own description text — what the node actually DOES. The
   *  bonus below only covers the stat nodes; two thirds of the tree is
   *  battle procs whose whole content is this line. */
  description: string | null;
  tree: string | null;
  row: number;
  column: number;
  parents: number[];
  children: number[];
  /** Out-of-battle stat share; absent on battle-proc masteries. */
  bonus: MasteryBonus | null;
};

type RawMastery = {
  id: number;
  name?: string | null;
  description?: string | null;
  tree?: string | null;
  row?: number | null;
  column?: number | null;
  parents?: number[];
  children?: number[];
  bonus?: MasteryBonus | null;
};

export const MASTERIES: MasteryInfo[] = (
  (masteryTree as { masteries: RawMastery[] }).masteries ?? []
).map((m) => ({
  id: m.id,
  name: m.name ?? null,
  description: m.description ?? null,
  tree: m.tree ?? null,
  row: m.row ?? 0,
  column: m.column ?? 0,
  parents: m.parents ?? [],
  children: m.children ?? [],
  bonus: m.bonus ?? null,
}));

export const MASTERY_BY_ID = new Map(MASTERIES.map((m) => [m.id, m]));

/** What a mastery is called; its id where the corpus has no name for it. */
export const masteryName = (id: number): string =>
  MASTERY_BY_ID.get(id)?.name ?? translateNow("mastery.unnamed", { id });

/** The mastery trees in game order (row/column sort within each). */
export const MASTERY_TREES: string[] = [...new Set(MASTERIES.map((m) => m.tree ?? ""))];

/** Whether a mastery is a tree's bottom-row capstone. */
export const isCapstoneMastery = (m: MasteryInfo): boolean => CAPSTONE_IDS.has(m.id);

/** Every capstone mastery, tree order — the identity-cluster vocabulary. */
export const CAPSTONE_MASTERIES: MasteryInfo[] = MASTERIES.filter(isCapstoneMastery);

/** How far a champion's mastery tree is learned: none, some, or all the
 *  game allows (`staticData.masteriesPerChampion`). */
export type MasteryFill = "none" | "partial" | "full";
export function masteryFillOf(masteryIds: readonly number[]): MasteryFill {
  const n = masteryIds.length;
  return n === 0 ? "none" : n >= gameSurface.staticData.masteriesPerChampion ? "full" : "partial";
}

/** The capstone(s) a champion has learned, tree order. The game lets her pick
 *  ONE capstone in all, among the three trees, and only on a full build: so
 *  this holds one mastery or none. */
export function capstoneMasteriesOf(masteryIds: readonly number[]): MasteryInfo[] {
  const have = new Set(masteryIds);
  return CAPSTONE_MASTERIES.filter((m) => have.has(m.id));
}

// ---------------------------------------------------------------------------
// blessings (docs/reference/data/blessings.json — BlessingTypeId → identity)
// ---------------------------------------------------------------------------

export type BlessingInfo = {
  id: number;
  key: string;
  name: string;
  rarity: string | null;
  divinity: string | null;
  /** The game's own text for what the blessing does (its grant skill's
   *  corpus description is a placeholder for every blessing). */
  description: string | null;
  /** What each awakening rank ADDS, in the game's own words — the champion
   *  screen's per-star list. Only the ranks that change the skill carry a
   *  line (a stat-only rank has none). */
  levels: GrantLevelText[];
};

/** One level's line of a grant's level list, in the game's words. */
export type GrantLevelText = { level: number; description: string };

type RawBlessing = {
  id: number;
  key?: string | null;
  name?: string | null;
  description?: string | null;
  rarity?: string | null;
  divinity?: string | null;
  levels?: { rank?: number; description?: string | null }[];
};

/** A corpus level list, tidied: numbered entries with a text, in order. */
function levelTexts(
  raw: { level?: number; rank?: number; description?: string | null }[] | undefined,
): GrantLevelText[] {
  return (raw ?? [])
    .flatMap((l) => {
      const level = l.level ?? l.rank;
      const description = l.description ? cleanGameText(l.description) : "";
      return typeof level === "number" && description ? [{ level, description }] : [];
    })
    .sort((a, b) => a.level - b.level);
}

export const BLESSINGS: BlessingInfo[] = (
  (blessingsCorpus as { blessings: RawBlessing[] }).blessings ?? []
).map((b) => ({
  id: b.id,
  key: b.key ?? String(b.id),
  name: b.name ?? b.key ?? translateNow("blessing.unnamed", { id: b.id }),
  rarity: b.rarity ?? null,
  divinity: b.divinity ?? null,
  description: b.description ? cleanGameText(b.description) || null : null,
  levels: levelTexts(b.levels),
}));

export const BLESSING_BY_ID = new Map(BLESSINGS.map((b) => [b.id, b]));

/** The blessing divinities in corpus order (the game's grouping). */
export const BLESSING_DIVINITIES: string[] = [
  ...new Set(BLESSINGS.map((b) => b.divinity ?? "")),
].filter((d) => d !== "");

export function blessingInfo(id: number): BlessingInfo | undefined {
  return id > 0 ? BLESSING_BY_ID.get(id) : undefined;
}

// ---------------------------------------------------------------------------
// skill books (docs/reference/data/skill-books.json — the game's own label
// per book type, "Damage +{0}%"). A skill's level list reads "Level 2:
// Damage +5%" the way the skill screen prints it.
// ---------------------------------------------------------------------------

const SKILL_BOOK_LABELS: Record<string, string> =
  (skillBooksCorpus as { labels?: Record<string, string> }).labels ?? {};

/** A book as the game labels it — null when the corpus names a type the
 *  label table does not know (a game update ahead of the dump). The value
 *  is a fraction for every type but the cooldown book, which counts turns. */
export function skillBookLabel(book: { type?: string | null; value: number }): string | null {
  const template = book.type ? SKILL_BOOK_LABELS[book.type] : undefined;
  if (!template) return null;
  const whole = book.type === SKILL_TYPE.cooldownBonusType ? book.value : book.value * 100;
  return template.replace("{0}", String(Math.round(whole)));
}

// ---------------------------------------------------------------------------
// relics (docs/reference/data/relics.json — relic Id → identity). A champion
// wears exactly ONE (the game's own HeroActivatedRelicsLimit is 1), so a relic
// is a single pick beside the blessing, never a per-gear-piece choice.
// ---------------------------------------------------------------------------

export type RelicInfo = {
  id: number;
  name: string;
  /** What the relic does, in the game's own words. */
  description: string | null;
  rarity: string | null;
  /** The game's own grouping — General, Chimera, FactionWars, … (the picker
   *  groups by it, the way blessings group by divinity). */
  group: string | null;
  superGroup: string | null;
  /** Which stats the relic carries, in the order they OPEN. Their values
   *  are a function of the relic's level through `RELIC_RULES` — see
   *  `relicStatLines`. */
  statsBonus: string[];
  /** What each SKILL LEVEL of its effect adds, in the game's own words
   *  (levels 2 up; `description` is the level-1 wording). */
  skillLevels: GrantLevelText[];
  /** Its gem slots' shapes in the game's order (RelicType.Sockets), null
   *  when the corpus was dumped before it read them — `relicSlots`. */
  sockets: string[] | null;
};

type RawRelic = {
  id: number;
  name?: string | null;
  description?: string | null;
  rarity?: string | null;
  group?: string | null;
  superGroup?: string | null;
  statsBonus?: unknown;
  skillLevels?: { level?: number; description?: string | null }[];
  skillIds?: number[];
  sockets?: unknown;
};

export const RELICS: RelicInfo[] = ((relicsCorpus as { relics: RawRelic[] }).relics ?? []).map(
  (r) => ({
    id: r.id,
    name: r.name ?? translateNow("relic.unnamed", { id: r.id }),
    description: r.description ? cleanGameText(r.description) || null : null,
    skillLevels: levelTexts(r.skillLevels),
    rarity: r.rarity ?? null,
    group: r.group ?? null,
    superGroup: r.superGroup ?? null,
    statsBonus: strs(r.statsBonus),
    sockets: Array.isArray(r.sockets) ? strs(r.sockets) : null,
  }),
);

export const RELIC_BY_ID = new Map(RELICS.map((r) => [r.id, r]));

/** A relic's battle skill id → the relic: the game leaves most of these
 *  skills unnamed, so the relic says what they are. */
export const RELIC_BY_SKILL: ReadonlyMap<number, RelicInfo> = new Map(
  (relicsCorpus as { relics: RawRelic[] }).relics.flatMap((r) =>
    (r.skillIds ?? []).map((id) => [id, RELIC_BY_ID.get(r.id)!] as const),
  ),
);

/** The awakening RULES (blessings.json `rules.statsByRarity`) — what an
 *  awakening rank grants a champion of a rarity, one line list per rank,
 *  each rank's on top of the ranks below it (the game's own calculator for a
 *  Legendary at rank 6 returns the sum of ranks 1–6, verified).
 *  The blessing itself changes none of it. Mirrors `pool::awakening_defs`. */
type RawAwakeningRules = {
  statsByRarity?: Record<
    string,
    {
      rarity?: number | null;
      grades?: {
        bonuses?: { stat?: string | null; value?: number | null; absolute?: boolean | null }[];
      }[];
    }
  >;
};
const RAW_AWAKENING_RULES: RawAwakeningRules =
  (blessingsCorpus as { rules?: RawAwakeningRules }).rules ?? {};
/** HeroRarity int → rank (index + 1) → that rank's own lines. */
export const AWAKENING_RANKS = new Map<
  number,
  { axis: number; value: number; absolute: boolean }[][]
>(
  Object.values(RAW_AWAKENING_RULES.statsByRarity ?? {})
    .filter(
      (r): r is { rarity: number; grades: NonNullable<typeof r.grades> } =>
        typeof r.rarity === "number",
    )
    .map((r) => [
      r.rarity,
      (r.grades ?? []).map((g) =>
        (g.bonuses ?? []).flatMap((b) => {
          const axis = STAT_AXES.indexOf(b.stat ?? "");
          return axis >= 0 && typeof b.value === "number" && b.value !== 0
            ? [{ axis, value: b.value, absolute: b.absolute ?? true }]
            : [];
        }),
      ),
    ]),
);
/** The highest awakening rank the corpus knows (6) — the rank field's ceiling. */
export const AWAKENING_MAX_GRADE = Math.max(
  0,
  ...[...AWAKENING_RANKS.values()].map((r) => r.length),
);

/** Everything an awakening rank grants a champion of a rarity: the lines
 *  of every rank up to and including `grade` (0 = not awakened, nothing),
 *  summed per axis. */
export function awakeningLines(rarity: number, grade: number): RelicStatLine[] {
  const ranks = AWAKENING_RANKS.get(rarity) ?? [];
  const byAxis = new Map<number, RelicStatLine>();
  for (const rank of ranks.slice(0, Math.max(0, grade))) {
    for (const l of rank) {
      const had = byAxis.get(l.axis);
      byAxis.set(l.axis, had ? { ...had, value: had.value + l.value } : { ...l });
    }
  }
  return [...byAxis.values()];
}

/** The groups inside a relic group (`RELIC_SUBGROUPS`), by title, in corpus order. */
export const RELIC_SUBGROUP_TITLES: string[] = [
  ...new Set(RELICS.map((r) => r.group ?? "")),
].filter((g) => g !== "");

export function relicInfo(id: number): RelicInfo | undefined {
  return id > 0 ? RELIC_BY_ID.get(id) : undefined;
}

/** The relic RULES (relics.json `rules`) — what turns a relic's named stats
 *  into values. A relic's i-th stat opens at `openingLevels[i]` and is then
 *  read that many rungs DOWN its axis ladder (verified live
 *  against a captured sheet; the Rust fold applies the same rule,
 *  `pool::relic_stat_lines`). Ladders index by relic level 0..18; every
 *  value is flat points except C.DMG, a fraction. */
type RawRelicRules = {
  statOpeningLevels?: unknown;
  skillLevelByRelicLevel?: unknown;
  statValueByLevel?: Record<string, { value?: number | null; absolute?: boolean | null }[]>;
  maxLevelByRank?: Record<string, number>;
  basicRankByRarity?: Record<string, string>;
};
const RAW_RELIC_RULES: RawRelicRules = (relicsCorpus as { rules?: RawRelicRules }).rules ?? {};
export const RELIC_RULES = {
  openingLevels: nums(RAW_RELIC_RULES.statOpeningLevels),
  /** Axis → (value, absolute) per relic level. */
  ladders: new Map<number, { value: number; absolute: boolean }[]>(
    Object.entries(RAW_RELIC_RULES.statValueByLevel ?? {})
      .map(([name, rungs]): [number, { value: number; absolute: boolean }[]] => [
        STAT_AXES.indexOf(name),
        rungs.map((r) => ({ value: r.value ?? 0, absolute: r.absolute ?? true })),
      ])
      .filter(([axis]) => axis >= 0),
  ),
  maxLevelByRank: RAW_RELIC_RULES.maxLevelByRank ?? {},
  basicRankByRarity: RAW_RELIC_RULES.basicRankByRarity ?? {},
  /** Relic level (index) → the level its granted skill is read at — the
   *  formulas' `relicSkillLevel`, asked of the game's own method at dump time. */
  skillLevelByRelicLevel: nums(RAW_RELIC_RULES.skillLevelByRelicLevel),
};

/** The highest level any relic reaches (Rank 6) — the level field's ceiling. */
export const RELIC_MAX_LEVEL = Math.max(0, ...Object.values(RELIC_RULES.maxLevelByRank));

/** The level a relic's GRANT is read at, at a relic level (0–5 → 1, 6–8 → 2,
 *  …, 18 → 6). Past the ladder its top rung holds; without one, 1 — what every
 *  other grant reads. Mirrors `pool::relic_skill_level`. */
export function relicSkillLevel(level: number): number {
  const ladder = RELIC_RULES.skillLevelByRelicLevel;
  if (ladder.length === 0) return 1;
  return ladder[Math.min(Math.max(0, Math.floor(level)), ladder.length - 1)];
}

/** The relic levels that read at each skill level, in order — (skill
 *  level, first relic level, last): 1 = 0–5, 2 = 6–8, … 6 = 18. Empty
 *  without the ladder. */
export function relicLevelBands(): { skill: number; from: number; to: number }[] {
  const out: { skill: number; from: number; to: number }[] = [];
  RELIC_RULES.skillLevelByRelicLevel.forEach((skill, level) => {
    const last = out[out.length - 1];
    if (last && last.skill === skill) last.to = level;
    else out.push({ skill, from: level, to: level });
  });
  return out;
}

/** The bands, computed once — the ladder is a module constant, and the
 *  relic catalogue asks for them per row. */
export const RELIC_LEVEL_BANDS = relicLevelBands();

export type RelicStatLine = { axis: number; value: number; absolute: boolean };

/** A relic's stat lines at a level — one per stat already OPEN there. */
export function relicStatLines(r: RelicInfo, level: number): RelicStatLine[] {
  const out: RelicStatLine[] = [];
  // A level is a whole number; a fraction would index between two rungs.
  const at = Math.floor(level);
  r.statsBonus.forEach((name, i) => {
    const opens = RELIC_RULES.openingLevels[i];
    const axis = STAT_AXES.indexOf(name);
    const ladder = RELIC_RULES.ladders.get(axis);
    if (opens == null || axis < 0 || !ladder || ladder.length === 0 || at < opens) return;
    const rung = ladder[Math.min(at - opens, ladder.length - 1)];
    if (rung.value !== 0) out.push({ axis, value: rung.value, absolute: rung.absolute });
  });
  return out;
}

/** The level a theorycraft pick is read at when none is set: the ceiling of
 *  the rank the relic DROPS at (a Mythical drops at Rank 4, so 12) — where a
 *  relic sits without rank-up materials. Mirrors `pool::relic_default_level`. */
export function relicDefaultLevel(r: RelicInfo): number {
  const rank = r.rarity == null ? undefined : RELIC_RULES.basicRankByRarity[r.rarity];
  return rank == null ? 0 : (RELIC_RULES.maxLevelByRank[rank] ?? 0);
}

/** A bridge relic block as the roster's worn relic — null when the row has
 *  none, or names a type id no corpus knows (a game update ahead of our
 *  dump: better no chip than one reading "#118"). */
export function wornRelic(raw: BridgeChampion["relic"]): WornRelic | null {
  if (raw == null || typeof raw.typeId !== "number" || !RELIC_BY_ID.has(raw.typeId)) return null;
  return {
    ...(typeof raw.id === "number" && raw.id > 0 ? { id: raw.id } : null),
    typeId: raw.typeId,
    level: typeof raw.level === "number" ? raw.level : 0,
    rank: typeof raw.rank === "string" && raw.rank.length > 0 ? raw.rank : null,
    ...(Array.isArray(raw.stones) && {
      stones: raw.stones.map((s) => ({
        shape: typeof s?.shape === "string" ? s.shape : "",
        typeId: typeof s?.typeId === "number" && s.typeId > 0 ? s.typeId : null,
      })),
    }),
  };
}

/** Whether this mastery is the set-bonus amplifier (Lore of Steel). */
export function isSetAmplifierMastery(m: MasteryInfo): boolean {
  return m.bonus != null && m.bonus.stat == null && !m.bonus.absolute && m.bonus.value > 0;
}

/** Short human bonus label ("+75 ATK", "+15% set bonuses"), null on proc masteries. */
export function masteryBonusLabel(m: MasteryInfo, t: TranslateFn): string | null {
  if (!m.bonus) return null;
  const pct = `${Math.round(m.bonus.value * 1000) / 10}%`;
  if (isSetAmplifierMastery(m)) return t("card.masterySetBonuses", { pct });
  const axis = STAT_AXES.indexOf(m.bonus.stat ?? "");
  const label = axis >= 0 ? STAT_LABELS[axis] : (m.bonus.stat ?? "?");
  return m.bonus.absolute ? `+${m.bonus.value} ${label}` : `+${pct} ${label}`;
}

// ---------------------------------------------------------------------------
// slots
// ---------------------------------------------------------------------------

export const SLOT_IDS: number[] = Object.keys(ART.slots as Record<string, string>)
  .map(Number)
  .sort((a, b) => a - b);

export function slotName(slot: number): string {
  return (ART.slots as Record<string, string>)[String(slot)] ?? `Slot ${slot}`;
}

/** Display order for slot grids and rows — the game's gear-screen order
 *  (same as SFC's PREFERRED_ARTIFACT_TYPE_ORDER): Weapon Helmet Shield /
 *  Gauntlets Chestplate Boots / Ring Amulet Banner. The raw enum order
 *  (Helmet first) reads scrambled to players. UI vocabulary, not game data —
 *  the ids still come from the SSOT slots table. */
const SLOT_NAME_DISPLAY_ORDER = [
  "Weapon",
  "Helmet",
  "Shield",
  "Gauntlets",
  "Chestplate",
  "Boots",
  "Ring",
  "Amulet",
  "Banner",
];

export const SLOT_IDS_DISPLAY: number[] = [...SLOT_IDS].sort(
  (a, b) =>
    SLOT_NAME_DISPLAY_ORDER.indexOf(slotName(a)) - SLOT_NAME_DISPLAY_ORDER.indexOf(slotName(b)),
);

/** Sort key for anything listing slots (build pieces, pool readouts). */
export function slotOrderIndex(slot: number): number {
  const at = SLOT_IDS_DISPLAY.indexOf(slot);
  return at >= 0 ? at : SLOT_IDS_DISPLAY.length;
}

export const ACCESSORY_SLOTS = new Set<number>(ART.accessorySlots);

/** HeroFraction enum value → enum name (SSOT). Joins a piece's accessory lock
 *  to the hero corpus's faction strings, and `factionLabel` turns one into the
 *  game's own localized display text. */
export const FACTION_NAME = ART.factions as Record<string, string>;

/** HeroFraction 0 — "Unknown" in the enum, which for a piece means it locks to
 *  NOBODY: wearable by any champion. It is also the faction written into the
 *  name of art that does not vary by faction (all main gear), so the shipped
 *  gear-art scripts spell it the same way. */
export const NO_FACTION = 0;

/** Champion ASCENSION rank required before a slot is usable (Amulet 5,
 *  Banner 6) — not the star rank. */
export function slotUnlockAscension(slot: number): number {
  return (ART.slotUnlockAscension as Record<string, number>)[String(slot)] ?? 0;
}

/** Champion STAR rank required before a slot is usable (Ring 4) — a second
 *  gate, independent of ascension. */
export function slotUnlockRank(slot: number): number {
  return (ART.slotUnlockRank as Record<string, number> | undefined)?.[String(slot)] ?? 0;
}

/** A slot needs BOTH gates: potion ascension and star rank. */
export function slotAvailableFor(
  slot: number,
  championAscension: number,
  championRank: number,
): boolean {
  return championAscension >= slotUnlockAscension(slot) && championRank >= slotUnlockRank(slot);
}

const HERO_TOP = gameSurface.staticData.heroType;

/** The top rank (the Rank field's top). */
export const HERO_MAX_GRADE: number = HERO_TOP.maxGrade;

/** The level a rank allows: 10 a rank (`maxLevel` × rank / `maxGrade`). */
export function levelCapOfRank(grade: number): number {
  return Math.max(1, Math.floor((HERO_TOP.maxLevel * grade) / HERO_TOP.maxGrade));
}

/** The lowest rank a champion can stand at: her rarity's starting rank
 *  (Common 1 … Mythical 6, the HeroRarity value). */
export function rankFloor(c: Pick<UiChampion, "rarityId">): number {
  return Math.min(Math.max(c.rarityId, 1), HERO_TOP.maxGrade);
}

/** The highest ascension a rank allows: as far as the rank, and none
 *  below `ascendFromGrade` (a champion ascends only from there). */
export function ascensionCapOfRank(grade: number): number {
  return grade >= HERO_TOP.ascendFromGrade ? grade : 0;
}

/** The level, rank and ascension a run SCORES her at: with Level and
 *  ascension on, the picked ones (null = the top) inside the game's caps —
 *  rank from her starting rank to the top, level up to that rank's cap,
 *  ascension up to her type's top and no higher than the rank; her own
 *  otherwise. The mirror of Rust `Raise::level_rank` and `ascension_at`. */
export function scoredRaise(
  c: Pick<UiChampion, "level" | "grade" | "ascension" | "rarityId">,
  s: Pick<
    OptimizerSettings,
    "maxAscended" | "ascendedLevel" | "ascendedRank" | "ascendedAscension"
  >,
  topAscension: number | undefined,
): { level: number; grade: number; ascension: number } {
  if (!s.maxAscended) return { level: c.level, grade: c.grade, ascension: c.ascension };
  const grade = clamp(s.ascendedRank ?? HERO_TOP.maxGrade, rankFloor(c), HERO_TOP.maxGrade);
  const cap = levelCapOfRank(grade);
  const ascCap = Math.min(topAscension ?? c.ascension, ascensionCapOfRank(grade));
  return {
    level: clamp(s.ascendedLevel ?? cap, 1, cap),
    grade,
    ascension: clamp(s.ascendedAscension ?? ascCap, 0, ascCap),
  };
}

/** Whether Level and ascension scores her at anything but her own — what
 *  lights its theorycraft mark. On for a champion already at the top
 *  changes nothing, so it marks nothing. */
export function raiseChanges(
  c: Pick<UiChampion, "level" | "grade" | "ascension" | "rarityId">,
  s: Pick<
    OptimizerSettings,
    "maxAscended" | "ascendedLevel" | "ascendedRank" | "ascendedAscension"
  >,
  topAscension: number | undefined,
): boolean {
  return !sameRaise(scoredRaise(c, s, topAscension), c);
}

/** Whether two progress triples are the same level, rank and ascension. */
export function sameRaise(
  a: Pick<UiChampion, "level" | "grade" | "ascension">,
  b: Pick<UiChampion, "level" | "grade" | "ascension">,
): boolean {
  return a.level === b.level && a.grade === b.grade && a.ascension === b.ascension;
}

/** The rank and ascension a run SCORES her at (`scoredRaise`) — what the
 *  slot board's gates read, so they open what the run will fill. */
export function scoredProgress(
  c: Pick<UiChampion, "level" | "grade" | "ascension" | "rarityId">,
  s: Pick<
    OptimizerSettings,
    "maxAscended" | "ascendedLevel" | "ascendedRank" | "ascendedAscension"
  >,
  topAscension: number | undefined,
): { grade: number; ascension: number } {
  const { grade, ascension } = scoredRaise(c, s, topAscension);
  return { grade, ascension };
}

/** How dressed a champion is, honest to the game's own slot gates: "full"
 *  means every slot she can USE is filled — a slot still locked by star rank
 *  or ascension (Ring 4★, Amulet 5, Banner 6) does not count against her. */
export type EquipState = "full" | "partial" | "none";

export function equipState(c: UiChampion): EquipState {
  const worn = Object.values(c.equipped).filter((id) => id > 0).length;
  if (worn === 0) return "none";
  const wearable = SLOT_IDS.filter((s) => slotAvailableFor(s, c.ascension, c.grade)).length;
  return worn >= wearable ? "full" : "partial";
}

/** Legal primary stats of a slot as "statId:flat|pct" keys. */
export function slotMainOptions(slot: number): string[] {
  return (ART.mainStats as Record<string, string[]>)[String(slot)] ?? [];
}

export function mainKeyLabel(key: string): string {
  const [id, kind] = key.split(":");
  const axis = Number(id) - 1;
  const pct = kind === "pct";
  const label = STAT_LABELS[axis] ?? key;
  return pct && !PERCENT_AXES.has(axis) ? `${label}%` : label;
}

/** Stat axis of a main-stat key ("4:flat" → SPD axis) — for stat coloring.
 *  Goes through the one id↔axis door (mains are classic today, but the key
 *  vocabulary is solver-wide — `variantKeyOf` already emits ids 11..18). */
export function mainKeyAxis(key: string): number {
  return statIdToAxis(Number(key.split(":")[0])) ?? -1;
}

/** A fresh (unrolled, unglyphed) stat line for a variant key — the inverse
 *  of `variantKeyOf`. */
export function statLineOf(key: string, value: number, kind: UiStatLine["kind"]): UiStatLine {
  return {
    stat: mainKeyAxis(key),
    flat: key.endsWith(":flat"),
    value,
    glyph: 0,
    myth: 0,
    rolls: 0,
    kind,
  };
}

// ---------------------------------------------------------------------------
// set corpus
// ---------------------------------------------------------------------------

type CorpusBonus = { stat: string; value: number; absolute: boolean };

export type SetInfo = {
  setKindId: number;
  key: string;
  /** null = UNRELEASED placeholder set (the game ships no localization for
   *  it, only the raw l10n template) — hidden from every set listing. */
  name: string | null;
  shortDescription: string | null;
  /** The game's full set text (absent on the no-set stand-in). */
  description?: string | null;
  pieces: number;
  statBonuses: CorpusBonus[] | null;
  /** Variable sets: per-piece-count TOTALS (highest reached tier applies),
   *  a tier's battle skill included (Mercurial's from 4 pieces on), and the
   *  tier's line as the game's tooltip writes it ("Set Bonus (9 pcs.): …"). */
  subSets?: {
    count: number;
    description?: string;
    statBonuses: CorpusBonus[];
    skillBonus?: { SkillTypeId: number };
  }[];
  /** A proc set's battle skill, as the corpus states it. */
  skillBonus: { SkillTypeId: number } | null;
};

/**
 * The id a piece carries when it belongs to NO set. Not a game set — the
 * corpus starts at 1 — but a first-class value everywhere gear is handled:
 * the solver skips it when counting set bonuses (`gear_bonus`/`worn_sets`
 * both test `set != 0`) and collapses it, with any unknown set, into its
 * dense bucket 0.
 */
export const NO_SET = 0;

/**
 * The listable stand-in for "no set". The corpus is a GAME CAPTURE and this
 * is not a game set, so it is not written there — it lives here, once, and
 * every set surface renders it through the same helpers as a real set.
 *
 * `pieces: 1` makes it a ONE-PIECE ACCESSORY SET, which is exactly how it
 * behaves: like Refresh and the other proc accessories it grants no stats
 * (`statBonuses` empty — those sets score zero too), and like them it is
 * requirable at 1-3 and bannable. Setless is an accessory's state, so the
 * group is also where it belongs — SFC calls the same thing
 * `noSetAccessories`.
 *
 * Requiring it is a real instruction: "leave these slots setless", which
 * frees the search from spending accessories on a set bonus it doesn't
 * want. The solver counts it like any other set (`p.set == set`), with an
 * all-zero delta row.
 */
export const NO_SET_INFO: SetInfo = {
  setKindId: NO_SET,
  key: "NoSet",
  // Its name and description are CATALOG KEYS, unlike every real set's,
  // whose text is the game's own. `setName`/`setDescriptionText` resolve
  // this one entry; see `NO_SET`.
  name: "sets.noSetName",
  shortDescription: "sets.noSetDescription",
  pieces: 1,
  statBonuses: [],
  skillBonus: null,
};

/** The corpus PLUS the no-set stand-in — what every set listing walks. */
export const SET_INFOS: SetInfo[] = [...(artifactSets as { sets: SetInfo[] }).sets, NO_SET_INFO];

/** Indexed once: the worn-set completion rule (`wornSetsIndexed`) asks for a
 *  set per champion, so a linear scan of the corpus ran ~70 comparisons ×
 *  every worn set × 1600 champions on each roster rebuild. */
const SET_INFO_BY_ID = new Map(SET_INFOS.map((s) => [s.setKindId, s]));

/** A proc set's skill id → the sets that grant it. Several share one (the
 *  four Divine sets, Lifesteal and Bloodthirst, Savage and Lethal), so a
 *  skill seen on a champion in battle names a few sets, not one. */
export const SETS_BY_SKILL: ReadonlyMap<number, readonly number[]> = SET_INFOS.reduce((m, s) => {
  // A variable set's skills sit in its tiers (Mercurial: one at 4, 6 and 9).
  const skills = [s.skillBonus, ...(s.subSets ?? []).map((t) => t.skillBonus)].flatMap((b) =>
    b ? [b.SkillTypeId] : [],
  );
  for (const id of new Set(skills)) {
    const had = m.get(id) ?? [];
    if (!had.includes(s.setKindId)) m.set(id, [...had, s.setKindId]);
  }
  return m;
}, new Map<number, number[]>());

/** Whether `pieces` of a set grant a battle skill — an effect the stats
 *  cannot show (a proc, a buff, Ignore DEF: the engine's own stat block
 *  reads 0 for it). A variable set by the highest tier reached. */
export function setGrantsSkill(setKindId: number, pieces: number): boolean {
  const s = SET_INFO_BY_ID.get(setKindId);
  if (!s) return false;
  if (s.subSets && s.subSets.length > 0)
    return s.subSets.filter((t) => t.count <= pieces).pop()?.skillBonus != null;
  return s.skillBonus != null && pieces >= Math.max(s.pieces, 1);
}

export function setInfo(setKindId: number): SetInfo | undefined {
  return SET_INFO_BY_ID.get(setKindId);
}

/** THE COMPLETION RULE, spelled once: how many pieces make one whole set.
 *  A variable or accessory set (and an unknown one) pays per piece: 1. */
export function piecesPerSet(setKindId: number): number {
  return Math.max(setInfo(setKindId)?.pieces ?? 1, 1);
}

/** Pieces per set → completed sets, as the game grants them: each set with
 *  its count of whole sets, in the order given. A stray piece is no set. */
export function completedSets(counts: Iterable<readonly [number, number]>): [number, number][] {
  return [...counts].flatMap(([set, n]): [number, number][] => {
    const done = Math.floor(n / piecesPerSet(set));
    return done > 0 ? [[set, done]] : [];
  });
}

/** `completedSets` as the pieces they take — the shape a required-sets rule
 *  asks for. */
export function completedSetPieces(
  counts: Iterable<readonly [number, number]>,
): { set: number; pieces: number }[] {
  return completedSets(counts).map(([set, done]) => ({ set, pieces: done * piecesPerSet(set) }));
}

/** A set's one-line description as the user reads it. Every real set's is
 *  the game's own text; the "no set" pseudo-entry alone carries a catalog
 *  key, so this is the one door that resolves either. */
export function setShortDescription(info: SetInfo, t: TranslateFn): string | null {
  if (!info.shortDescription) return null;
  return info.setKindId === NO_SET ? t("sets.noSetDescription") : info.shortDescription;
}

export function setName(setKindId: number, t: TranslateFn): string {
  // The one set whose name is OURS rather than the game's.
  if (setKindId === NO_SET) return t("sets.noSetName");
  const named = setInfo(setKindId)?.name;
  if (named) return named;
  // Only the FALLBACK is ours; a named set is the game's own word. `t` is
  // REQUIRED: an optional one let four call sites fall silently back to
  // English while the control beside them read the catalog.
  return t("sets.unnamed", { id: setKindId });
}

/** A gear piece in words, where a sentence names one: set, slot, rank and
 *  level (docs/ui-rules.md, "a name is words; an id is evidence"). */
export function pieceName(
  p: Pick<UiPiece, "set" | "slot" | "rank" | "level">,
  t: TranslateFn,
): string {
  // name-mark-allow: a gear piece's words, not in the rule
  return t("gear.pieceNamed", {
    name: `${setName(p.set, t)} ${slotName(p.slot)}`,
    rank: p.rank,
    level: p.level,
  });
}

/** How much of a set is worn, in the unit the set is counted in: fixed sets
 *  complete (2 or 4 pieces at a time), everything else counts pieces. Beside
 *  `setName` because every surface showing worn sets needs both. */
export function setAmount(setKindId: number, n: number, t: TranslateFn): string {
  const info = setInfo(setKindId);
  if (info && setGroupOf(info) === "fixed") {
    return t("sets.completeSets", { count: n });
  }
  return t("sets.piecesCount", { count: n });
}

/** Proc sets grant a battle skill on top of their stat bonus. */
export function isProcSet(s: SetInfo): boolean {
  return s.skillBonus != null;
}

/** A proc set whose skill the damage model READS — Lethal's "ignore 25% DEF"
 *  and friends reach the score through the set-grant channel, so they must
 *  not carry the "effect doesn't count" note. It only lands when a damage
 *  goal is weighted, which is the condition the tooltip states. */
export function isScoredProcSet(s: SetInfo): boolean {
  return isProcSet(s) && SCORED_PROC_SETS.has(s.setKindId);
}

/** A proc set the score genuinely cannot read: its skill resolved to no
 *  ignore-DEF and no damage multiplier, so only its stat pieces count. */
export function isUnscoredProcSet(s: SetInfo): boolean {
  return isProcSet(s) && !SCORED_PROC_SETS.has(s.setKindId);
}

/**
 * Display grouping mirrored from SFC's set menu (piece-type tiers): regular
 * fixed-size sets, variable sets (per-count tiers), accessory sets (their
 * bonus is per piece).
 */
export type SetGroup = "fixed" | "variable" | "accessory";

export function setGroupOf(s: SetInfo): SetGroup {
  if (s.subSets && s.subSets.length > 0) return "variable";
  return s.pieces === 1 ? "accessory" : "fixed";
}

/** SFC's set-menu tiers, in its in-game (id) order within each tier — the
 *  ONE grouping every set surface renders in (Sets tab, set filters). */
export const SET_GROUP_ORDER: { group: SetGroup; title: I18nKey }[] = [
  { group: "fixed", title: "setGroup.fixed" },
  { group: "variable", title: "setGroup.variable" },
  { group: "accessory", title: "setGroup.accessory" },
];

/** The WHOLE set wall — every released set, by tier, in id order — that both
 *  set filters draw in full: a set out of reach on this screen is greyed by
 *  its count, never dropped, so the tiles keep their places from the gear
 *  filter to the champion filter and from one filter state to the next (two walls drawn from what each screen happened to hold
 *  wrapped differently and read as two different things). `name == null` is
 *  an unreleased placeholder set no gear can carry; the no-set marker (0) is
 *  each filter's own to place. */
export const SET_WALL: { group: SetGroup; title: I18nKey; ids: number[] }[] = SET_GROUP_ORDER.map(
  ({ group, title }) => ({
    group,
    title,
    ids: SET_INFOS.filter(
      (i) => i.name != null && i.setKindId !== NO_SET_INFO.setKindId && setGroupOf(i) === group,
    )
      .map((i) => i.setKindId)
      .sort((a, b) => a - b),
  }),
);

/**
 * The requirable piece counts for a set — every count that fits its slot
 * family (6 armor slots / 3 accessory slots); variable sets list their real
 * bonus tiers. More than one entry ⇒ the UI offers a picker.
 *
 */
export function requireSteps(s: SetInfo): number[] {
  const group = setGroupOf(s);
  if (group === "variable") return (s.subSets ?? []).map((t) => t.count);
  const capacity = group === "accessory" ? 3 : 6;
  const steps: number[] = [];
  for (let n = s.pieces; n <= capacity; n += s.pieces) steps.push(n);
  return steps.length > 0 ? steps : [s.pieces];
}

/** The set's stat bonuses at a given required piece count (fixed sets stack
 *  per completed set; variable sets carry per-tier totals). Empty for pure
 *  proc sets. */
export function bonusesAt(s: SetInfo, pieces: number): CorpusBonus[] {
  if (s.subSets && s.subSets.length > 0) {
    return s.subSets.find((t) => t.count === pieces)?.statBonuses ?? [];
  }
  const units = s.pieces > 0 ? Math.floor(pieces / s.pieces) : 1;
  return (s.statBonuses ?? []).map((b) => ({ ...b, value: b.value * units }));
}

/**
 * A set's full description. The game's own texts from the corpus come first
 * (`game: true`): the set's Description, and for a variable set each tier's
 * line exactly as the game writes it, count included ("Set Bonus (9 pcs.):
 * …") — they follow game patches. SFC's curated copy (synced by
 * scripts/sync-set-descriptions.mjs, `{buff:X}` tokens, per-piece texts
 * keyed by count) only fills a set the corpus has no text for. The corpus
 * stays the source for exact stat NUMBERS either way.
 */
export type SetDescription = { text: string; byPieces?: Record<string, string>; game: boolean };

export function setDescription(setKindId: number): SetDescription | undefined {
  const info = setInfo(setKindId);
  const tiers = (info?.subSets ?? []).flatMap((t) =>
    t.description ? [[String(t.count), cleanGameText(t.description)] as const] : [],
  );
  if (tiers.length > 0)
    return {
      text: info?.description ? cleanGameText(info.description) : "",
      byPieces: Object.fromEntries(tiers),
      game: true,
    };
  if (info?.description) return { text: cleanGameText(info.description), game: true };
  const curated = (setDescriptions as Record<string, Omit<SetDescription, "game">>)[
    String(setKindId)
  ];
  return curated ? { ...curated, game: false } : undefined;
}

/** "+12% SPD" / "+300 HP" — one corpus bonus as display text. */
export function fmtCorpusBonus(b: CorpusBonus): { axis: number; text: string } {
  const axis = STAT_AXES.indexOf(b.stat);
  const label = STAT_LABELS[axis] ?? b.stat;
  const text = b.absolute
    ? `+${Math.round(b.value)} ${label}`
    : `+${Math.round(b.value * 1000) / 10}% ${label}`;
  return { axis, text };
}

// ---------------------------------------------------------------------------
// store payload decoding
// ---------------------------------------------------------------------------

type BridgeStatBlock = {
  id: number;
  isAbsolute: number;
  level?: number;
  statValue: number;
  glyphValue: number;
  /** The game's `MythicalValue` — measured DEAD: zero on every piece
   *  read (`cargo run -p optimizer --example stat_fields`).
   *  Kept because the block carries it; nothing may read it as a bonus. */
  mValue: number;
  /** The game's `RarityBasedPowerUpValue` — the MYTHICAL substat bonus
   *  (measured: present on exactly one block of every rarity-6
   *  piece, absent below). Optional: an older bridge sends none. */
  rValue?: number;
};

/** One artifact as the bridge sends it — `/artifacts` and `/artifact-rows`
 *  share this shape, so a refresh decodes exactly as the sync does. */
export type BridgeArtifact = {
  id: number;
  kindId: number;
  rankId: number;
  rarityId: number;
  setKindId: number;
  level: number;
  ascendLevel: number | null;
  readOnly: boolean;
  /** Accessory faction lock — HeroFraction enum VALUE (0 = unrestricted);
   *  a missing key reads as unrestricted. */
  requiredFraction?: number;
  primary: BridgeStatBlock | null;
  secondary: BridgeStatBlock[];
  ascend?: BridgeStatBlock | null;
  /** UNCLAIMED gear sitting in the inbox (absent on owned pieces). It is not
   *  hers yet: it cannot be equipped or glyphed, though it can be levelled. */
  inbox?: boolean;
  /** Chaos-ore rework counter. The game sends null for a piece it never
   *  touched, which reads the same as 0. */
  rerollsCount?: number | null;
};

type BridgeChampion = {
  id: number;
  typeId: number;
  level: number;
  /** XP inside the level; absent from a bridge older than the Farm page. */
  xp?: number;
  grade: number;
  empower?: number;
  /** HeroRarity enum value (Common 1 … Mythical 6). */
  rarity?: number;
  /** Awakening: the rank, and WHICH blessing (BlessingTypeId; null/0 = none). */
  doubleAscend?: { grade?: number; blessingId?: number | null };
  marker?: number;
  locked: boolean;
  inStorage: boolean;
  inReserve?: boolean;
  artifacts?: Record<string, number>;
  /** Learned mastery ids, straight off the roster read — the freshest source
   *  there is (an oracle capture can be older than the last respec); a
   *  missing key reads as none learned. */
  masteries?: number[];
  /** The relic she WEARS (the activated one — a hero may hold several but
   *  wears one). `typeId` joins `relics.json`; `level`/`rank` are the owned
   *  instance's. ABSENT means she owns none. `stones` are its gem slots in
   *  the game's order (a slot's `typeId` absent when it is empty). */
  relic?: {
    id?: number;
    typeId: number;
    level?: number;
    rank?: string;
    activated?: boolean;
    stones?: { shape?: string; typeId?: number }[];
  };
  /** Her skills' BOOKED levels (both metamorph kits); a missing list reads
   *  as every skill at its top. */
  skills?: { typeId?: number; level?: number }[];
};

/** One stat line of a piece: the merged solver value plus the display-only
 *  breakdown the bridge delivers per block (upgrade rolls, glyph share) and
 *  which block it came from — so the UI can tell an ascension bonus from a
 *  rolled substat. Solver calls strip the extras (`toSolverPiece`). */
export type UiStatLine = SolverStatLine & {
  /** Substat upgrade rolls (secondary blocks; 0 for primary/ascend). */
  rolls: number;
  /** Glyph share of `value` (same unit; 0 = no glyph socketed). */
  glyph: number;
  /** Mythical-rarity bonus share of `value` (same unit; 0 = none) — the
   *  block's `rValue`, granted to one substat of a Mythical piece. */
  myth: number;
  kind: "primary" | "sub" | "ascend";
};

/** One ANOMALOUS substat line (accessories only). `axis` is the anomalous
 *  axis 0..7 (ANOM_LABELS order); `value` is the folded-positive fraction —
 *  the damage-taken family arrives negative from the game, and direction
 *  lives in the stat identity (a defensive bonus, not a penalty). */
export type UiAnomLine = {
  axis: number;
  value: number;
  /** Substat upgrade rolls. */
  rolls: number;
  /** Position within the piece's substat sequence — cards interleave
   *  anomalous and classic rows back into the game's own order with it. */
  at: number;
};

export type UiPiece = {
  id: number;
  slot: number;
  set: number;
  rank: number;
  rarity: number;
  level: number;
  ascendLevel: number;
  locked: boolean;
  /** Accessory faction lock — HeroFraction enum VALUE (0 = unrestricted;
   *  `ART.factions` joins value and enum name). Only slots 7–9 carry one. */
  requiredFaction: number;
  /** Main-stat key "statId:flat|pct" (null when the row had no primary). */
  mainKey: string | null;
  lines: UiStatLine[];
  /** Anomalous substat lines (empty on classic gear) — kept out of `lines`
   *  so every classic consumer (STAT_LABELS indexing, glyph/roll columns)
   *  keeps its 8-axis vocabulary; the solver interop re-joins them. */
  anomalous: UiAnomLine[];
  /** Champion instance wearing it (null = unequipped). */
  owner: number | null;
  /** UNCLAIMED gear still in the inbox. Not owned: it cannot be equipped or
   *  glyphed (it CAN be levelled), so it is excluded from optimizer runs and
   *  hidden on the Gear screen by default — both overridable, since planning
   *  around a reward you are about to claim is a fair thing to want. */
  inbox: boolean;
  /** Whether chaos ore has reworked this piece's substats.
   *
   *  A FLAG, though the game's own field (`rerollsCount`) is a counter: a
   *  piece can only ever be reworked once, so a count would offer a
   *  distinction the game cannot produce — and any surface showing it would
   *  be promising the user something ("reworked 3×") they will never see. */
  reworked: boolean;
};

/** Whether chaos ore ever reworked a piece — THE reworked predicate, so no
 *  surface has to know that the game words it as a counter. */
export function isReworkedPiece(p: Pick<UiPiece, "reworked">): boolean {
  return p.reworked;
}

/** Whether a piece carries at least one anomalous substat — THE anomalous
 *  predicate (same rule as SFC: the lines make it anomalous, nothing else). */
export function isAnomalousPiece(p: Pick<UiPiece, "anomalous">): boolean {
  return p.anomalous.length > 0;
}

/** id → piece. Anything that resolves a champion's worn gear takes this, not
 *  the raw list: a scan per equipped piece is what made the roster rebuild
 *  quadratic (measured 40 ms at 1500 champions / 10k pieces, versus 2 ms
 *  indexed). Memoize it on `data.pieces` at the call site. */
export function pieceIndex(pieces: UiPiece[]): Map<number, UiPiece> {
  return new Map(pieces.map((p) => [p.id, p]));
}

/** id → champion, `pieceIndex`'s twin: the one spelling of the roster
 *  lookup every team, leg and tool resolves its members through. */
export function champIndex<C extends { id: number }>(champions: readonly C[]): Map<number, C> {
  return new Map(champions.map((c) => [c.id, c]));
}

/** A champion's worn relic: WHICH one (joins `relics.json` by `typeId`) and
 *  the owned instance's own level/rank. The level is not cosmetic — it is
 *  what turns the corpus's named stats into values and its grant into a
 *  skill level, so it travels with the identity rather than beside it. */
export type WornRelic = {
  /** The relic's own instance id — what the Relics page finds its wearer
   *  by. Absent for a theorycraft pick, an enemy's relic, and a roster
   *  synced before the reader sent it. */
  id?: number;
  typeId: number;
  /** null: not known — an enemy's relic, which a battle names but does not
   *  level. The hover then shows the relic at no particular level. */
  level: number | null;
  /** The game's own rank name ("Rank4"), or null when it did not read. */
  rank: string | null;
  /** Its gem slots in the game's order: the shape, and the gemstone kind in
   *  it (null = empty). Absent when the roster did not read them. */
  stones?: RelicSlot[];
};

/** One gem slot of a worn relic. */
export type RelicSlot = { shape: string; typeId: number | null };

/** The gem slots of a relic KIND, empty: the corpus's (RelicType.Sockets),
 *  else those of one the roster wears (every relic of a kind has its kind's
 *  slots). null when neither knows them. */
export function relicSlots(
  typeId: number,
  roster: readonly { relic?: WornRelic | null }[],
): RelicSlot[] | null {
  const shapes =
    RELIC_BY_ID.get(typeId)?.sockets ??
    roster
      .find((c) => c.relic?.typeId === typeId && c.relic.stones != null)
      ?.relic?.stones?.map((s) => s.shape);
  return shapes == null ? null : shapes.map((shape) => ({ shape, typeId: null }));
}

/** A relic rank's name in the game: 4 → "Rank4" (`rankNumber` reads it back). */
export const relicRankName = (rank: number): string =>
  `${gameSurface.battle.setup.build.relicRankPrefix}${rank}`;

/** A relic as a battle's setup holds it, in the shape a worn one has —
 *  its rank by the game's member name, as the roster reads it. */
export function wornOfBattle(r: {
  type_id: number;
  rank: number;
  level: number | null;
}): WornRelic {
  return {
    typeId: r.type_id,
    level: r.level,
    rank: r.rank > 0 ? relicRankName(r.rank) : null,
  };
}

export type UiChampion = {
  id: number;
  typeId: number;
  level: number;
  /** XP gathered inside the current level (0 at a level's start). */
  xp: number;
  grade: number;
  /** Potion-ascension rank 0..6 (typeId variant offset) — gates accessory slots. */
  ascension: number;
  empower: number;
  blessingGrade: number;
  /** HeroRarity enum value (Common 1 … Mythical 6) — keys the awakening rank
   *  table (`awakeningLines`). Not the corpus's rarity NAME. */
  rarityId: number;
  /** The equipped blessing (BlessingTypeId, `blessings.json`); 0 = none. */
  blessingId: number;
  marker: number;
  locked: boolean;
  inStorage: boolean;
  inReserve: boolean;
  equipped: Record<string, number>;
  /** Oracle sheets as axis arrays (null until a sync captured them). */
  base: number[] | null;
  totalBonus: number[] | null;
  artifactsBonus: number[] | null;
  /** CalcMasteriesBonus sheet: stat nodes + Lore-of-Steel term for the
   *  current gear (null until captured). */
  masteriesBonus: number[] | null;
  /** Learned mastery ids (500xxx) — empty until captured / none learned. */
  masteryIds: number[];
  /** The relic she wears; null when she owns none. */
  relic: WornRelic | null;
  /** Non-gear ignore-DEF fraction (total − artifacts oracle sheets on the
   *  IgnoreDefence axis, stat kind 10 — outside the 8 gear axes). Gear's
   *  own share is re-added per build from its sets. */
  ignoreDefOther: number;
  /** The level she has BOOKED each skill to (`typeId` = the corpus skill
   *  id); a skill not listed is at its top. */
  skills: { typeId: number; level: number }[];
  /** Metamorph form-2 sheets (Mythicals; null until a form-aware sync
   *  captured them) — the alt form has its OWN base stats. */
  alt: {
    base: number[] | null;
    totalBonus: number[] | null;
    artifactsBonus: number[] | null;
  } | null;
  /** HER SETS AS A FILE SAID THEM (`[set, completions-or-pieces]`, the shape
   *  `wornSetsIndexed` answers in) — only on a champion that travelled in a
   *  team file (`PortableChamp`): she wears no piece of this account, so the
   *  pieces cannot be asked. Absent on every champion of the account. */
  wornSets?: [number, number][];
};

/** App-own TAGS — the one tagging vocabulary for champions AND gear (the
 *  game's champ lock and artifact lock are deliberately NOT used). A tag is
 *  a label with a colour; it is pressed onto any number of champions and any
 *  number of pieces, non-exclusively. Champion tags are also the optimizer's
 *  gear-lock: the pool filter excludes gear worn by members of chosen tags.
 *  Gear tags are the user's own marks — and the optimizer's, when
 *  auto-tagging presses `autoTag` onto a finished run's top build.
 *  Default labels are the user's game vocabulary — renameable,
 *  recolourable, hideable and deletable per account, and new ones can be
 *  added; ids are STABLE (never positional), so a deletion never renumbers
 *  anything. */
export const DEFAULT_TAG_LABELS = [
  "Arena",
  "LA",
  "TTA",
  "Faction Wars",
  "Dungeon",
  "Speed Tuned",
  "Doom Tower",
  "Cursed City",
  "Grim Forest",
  "Hard",
  "Normal",
  "Ultra",
  "Hydra",
  "Chimera",
  "Daemonlord",
  "Siege",
  "Boss",
  "Wave",
  "PvE",
  // The optimizer's own tag: a finished run presses it onto its top build's
  // pieces when auto-tagging is on (Settings). A default so it exists on
  // every account, and the auto-tag has something to point at from the
  // first run.
  "Optimized for",
] as const;

/** The default tag the optimizer's auto-tag starts on. */
export const OPTIMIZED_FOR_TAG_LABEL = "Optimized for";

/** The tags a fresh account shows. The rest exist —
 *  same ids, same colours, same members — but stay out of the flyout and the
 *  filter surfaces until unhidden, so the common vocabulary isn't buried
 *  under the raid-specific ones. */
const DEFAULT_VISIBLE_TAGS = [
  "Arena",
  "Faction Wars",
  "Speed Tuned",
  "PvE",
  OPTIMIZED_FOR_TAG_LABEL,
];

/** Seed accents, POSITION-keyed to the default labels so renaming never
 *  shuffles a colour. The one palette a new account (and a new tag, and a
 *  new team) starts from; from then on the colours live in the
 *  account's own tags model and the picker may take them anywhere. */
export const DEFAULT_TAG_COLORS = [
  "#4e9af1",
  "#f1a33c",
  "#57b57f",
  "#c77dff",
  "#e36c6c",
  "#4dd0c0",
  "#e8c550",
  "#f187c0",
  "#9aa5b1",
  "#a97c50",
  "#5c6bc0",
  "#9ccc65",
  "#ff7043",
  "#26a69a",
  "#7e57c2",
  "#ec407a",
  "#00acc1",
  "#6d4c41",
  "#68d391",
  "#ffd54f",
];

/** One tag: a stable id, a name, an accent, and whether the surfaces
 *  offer it. Membership survives hiding: unhide and the tagged champions
 *  and pieces are still tagged. */
export type Tag = {
  id: number;
  label: string;
  /** Accent hex — editable per account. */
  color: string;
  /** Kept out of the flyouts, filters and pool toggles. */
  hidden: boolean;
};

/** The app-wide auto-tag: how many of a finished run's TOP builds get their
 *  pieces marked, and with which tag. `topN` 0 is off — one number carries
 *  both the switch and the depth, so "on" can never
 *  disagree with "how many". Capped at [`AUTO_TAG_MAX`]. Deleting the tag
 *  switches this off in the same write (`deleteTag`), so the switch never
 *  points at nothing. */
export type AutoTag = { topN: number; tag: number | null };

/** The most builds the app-wide auto-tag will mark. */
export const AUTO_TAG_MAX = 10;

/** The tags that VETO an action the app would otherwise take on a piece.
 *
 *  Two lists, not one, because "never sell this" and "never spend silver on
 *  this" are opposite intents: a fodder piece is safe to sell and pointless
 *  to upgrade, a keeper is the reverse. One combined list would force the
 *  user to give up whichever meaning they needed less.
 *
 *  They live HERE, on the account's tags, rather than in `AppConfig`:
 *  a veto names tag ids, and tags are per account — an app-wide setting
 *  would point one account's veto at another account's tag. Same reasoning
 *  (and same home) as [`AutoTag`]. */
export type TagVetoes = {
  /** Gear carrying any of these is never SOLD by the app. */
  sell: number[];
  /** Gear carrying any of these is never UPGRADED by the app. */
  upgrade: number[];
};

/** Which veto a caller is asking about — the two lists of [`TagVetoes`],
 *  named so one helper serves both (`vetoedByTag`). */
export type VetoKind = keyof TagVetoes;

/** The option that finds the UNTAGGED — a real thing to look for (the gear
 *  nobody has marked, the champions no team claims). Never a tag id (those
 *  are ≥ 0). */
export const NO_TAG = -1;

/** The tag filter's dimension id, the same on every catalog (`champTags`,
 *  `gearTags`) — what a saved filter's state names it by. */
export const TAGS_DIM = "tags";

export type Tags = {
  /** Every tag this account has, in display order. */
  list: Tag[];
  /** heroId -> tag ids the champion carries. */
  champions: Record<string, number[]>;
  /** artifactId -> tag ids the piece carries. */
  gear: Record<string, number[]>;
  autoTag: AutoTag;
  /** Tags that forbid selling / upgrading a piece (Settings, per account). */
  vetoes: TagVetoes;
  /** The champion menu's Food marks (`farm/foodMarks.tsx`): the app's own
   *  Keep and Food tags, made on the first mark. They can be hidden like any
   *  tag but never deleted (`deleteTag`), so a mark always means one thing. */
  marks: MarkTags;
};

/** The app's own Keep / Food tags; null until the first mark makes it. */
export type MarkTags = { keep: number | null; food: number | null };

/** Whether a tag is one of the app's own marks, which cannot be deleted. */
export const isMarkTag = (tags: Tags, id: number): boolean =>
  tags.marks.keep === id || tags.marks.food === id;

/** The two `Tags` fields that hold memberships — what a tag can be
 *  pressed onto — named so one helper serves both. */
export type TagSubject = "champions" | "gear";

/** A colour as the app keeps it: `#rrggbb`. */
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** The actions a tag can veto — THE list: the veto table, its decoding,
 *  a tag's deletion and the Settings rows all walk it, so a new action on a
 *  piece is one entry here and one label set. */
export const VETO_KINDS = ["sell", "upgrade"] as const satisfies readonly VetoKind[];

/** Every veto list, built by `of` — one body for empty, decoded, and
 *  filtered tables. */
export function vetoTable(of: (kind: VetoKind) => number[]): TagVetoes {
  return Object.fromEntries(VETO_KINDS.map((kind) => [kind, of(kind)])) as TagVetoes;
}

/** No tags at all — what a surface hands its filter catalog before the
 *  store has answered (there is no account yet, so nothing carries anything).
 *  Not `defaultTags()`: that is a fresh ACCOUNT's vocabulary, this is the
 *  absence of one. */
export const EMPTY_TAGS: Tags = Object.freeze({
  list: [],
  champions: {},
  gear: {},
  autoTag: { topN: 0, tag: null },
  vetoes: vetoTable(() => []),
  marks: { keep: null, food: null },
});

export function defaultTags(): Tags {
  const list = DEFAULT_TAG_LABELS.map((label, id) => ({
    id,
    label,
    color: DEFAULT_TAG_COLORS[id],
    hidden: !DEFAULT_VISIBLE_TAGS.includes(label),
  }));
  return {
    list,
    champions: {},
    gear: {},
    autoTag: {
      topN: 0,
      tag: list.find((s) => s.label === OPTIMIZED_FOR_TAG_LABEL)?.id ?? null,
    },
    // No veto out of the box: a fresh account has marked nothing, so a
    // default here would protect gear the user never chose to protect.
    vetoes: vetoTable(() => []),
    marks: { keep: null, food: null },
  };
}

/** Sanitizes one membership map: only id-list entries survive, and only ids
 *  that name a tag; empty lists are dropped. Every value here is iterated
 *  by every surface that reads a subject's tags, so a stored non-array
 *  becomes an empty list rather than throwing on the next `for…of`. */
function decodeMembership(raw: unknown, ids: Set<number>): Record<string, number[]> {
  return Object.fromEntries(
    Object.entries(raw != null && typeof raw === "object" ? (raw as Record<string, unknown>) : {})
      .map(([id, list]) => [id, nums(list).filter((s) => ids.has(s))] as const)
      .filter(([, list]) => list.length > 0),
  );
}

/** Tolerant decode of the stored tags family. */
export function decodeTags(raw: unknown): Tags {
  const base = defaultTags();
  if (raw == null || typeof raw !== "object") return base;
  const g = raw as Partial<Tags>;
  // The list is the account's own — a stored list wins outright (deleted
  // defaults stay deleted, added tags stay added). Only a MISSING list
  // (an account that never saved tags) starts from the defaults.
  const list: Tag[] = [];
  if (Array.isArray(g.list)) {
    const seen = new Set<number>();
    for (const cand of g.list) {
      if (cand == null || typeof cand !== "object") continue;
      const s = cand as Partial<Tag>;
      if (typeof s.id !== "number" || !Number.isInteger(s.id) || s.id < 0 || seen.has(s.id))
        continue;
      seen.add(s.id);
      list.push({
        id: s.id,
        label:
          typeof s.label === "string" && s.label !== ""
            ? s.label
            : translateNow("tag.unnamed", { n: s.id + 1 }),
        color:
          typeof s.color === "string" && HEX_COLOR.test(s.color)
            ? s.color
            : DEFAULT_TAG_COLORS[s.id % DEFAULT_TAG_COLORS.length],
        hidden: s.hidden === true,
      });
    }
  }
  const tags = Array.isArray(g.list) ? list : base.list;
  const ids = new Set(tags.map((s) => s.id));
  const auto =
    g.autoTag != null && typeof g.autoTag === "object" ? (g.autoTag as Partial<AutoTag>) : {};
  // A pointer at a tag that is gone (or was never written) falls back to
  // the suggestion a fresh account starts on, and reads as OFF — the switch
  // never claims to press a tag that does not exist.
  const stored = typeof auto.tag === "number" && ids.has(auto.tag) ? auto.tag : null;
  const autoId = stored ?? tags.find((s) => s.label === OPTIMIZED_FOR_TAG_LABEL)?.id ?? null;
  // The vetoes name tags, so an id whose tag is gone is dropped here —
  // the same rule the membership maps follow. A veto pointing at a deleted
  // tag would silently protect nothing, which is the worst way for a guard
  // to fail. An account saved before vetoes existed simply has none.
  const veto =
    g.vetoes != null && typeof g.vetoes === "object" ? (g.vetoes as Partial<TagVetoes>) : {};
  const vetoList = (raw: unknown) => [...new Set(nums(raw).filter((id) => ids.has(id)))];
  return {
    list: tags,
    champions: decodeMembership(g.champions, ids),
    gear: decodeMembership(g.gear, ids),
    autoTag: {
      topN: stored != null ? clampAutoTagTopN(auto.topN) : 0,
      tag: autoId,
    },
    vetoes: vetoTable((kind) => vetoList(veto[kind])),
    // A mark pointing at a tag that is gone points at none; the next mark
    // makes it again.
    marks: {
      keep: markOf(g.marks, "keep", ids),
      food: markOf(g.marks, "food", ids),
    },
  };
}

const markOf = (raw: unknown, k: keyof MarkTags, ids: ReadonlySet<number>): number | null => {
  const v = raw != null && typeof raw === "object" ? (raw as Record<string, unknown>)[k] : null;
  return typeof v === "number" && ids.has(v) ? v : null;
};

/** The tags a surface should offer, in display order — everything but the
 *  hidden ones. The ONE definition of "visible tag"; filters and menus read
 *  it instead of each re-deriving the set. */
export function visibleTags(tags: Tags): Tag[] {
  return tags.list.filter((s) => !s.hidden);
}

/** A tag by id (`undefined` once deleted). Surfaces that draw a subject's
 *  marks look them up here, so a stale id draws nothing. */
export function tagOf(tags: Tags, id: number): Tag | undefined {
  return tags.list.find((s) => s.id === id);
}

/** The visible tags a subject carries, in display order — what every
 *  surface that draws a subject's marks shows (a hidden tag is off every
 *  surface; the mark itself is kept). */
export function visibleTagsOf(tags: Tags, subject: TagSubject, id: number | string): Tag[] {
  const carried = tags[subject][String(id)];
  if (!carried || carried.length === 0) return [];
  const has = new Set(carried);
  return tags.list.filter((s) => !s.hidden && has.has(s.id));
}

/** The visible tags that mark at least one of `ids` (or, with no ids,
 *  anyone at all) on a subject — the only ones worth filtering by. */
export function usedTags(tags: Tags, subject: TagSubject, ids?: Iterable<number | string>): Tag[] {
  const used = new Set<number>();
  if (ids) {
    for (const id of ids) for (const s of tags[subject][String(id)] ?? []) used.add(s);
  } else {
    for (const list of Object.values(tags[subject])) for (const s of list) used.add(s);
  }
  return visibleTags(tags).filter((s) => used.has(s.id));
}

/** One tag as a PICK-ROW option: the id, the name, the accent, and how
 *  many subjects it marks.
 *
 *  THE definition, because three surfaces offer the same list and a second
 *  construction would let them disagree about the count a tag shows: the
 *  optimizer's two "gear by tag" pool rows, and Settings' two vetoes
 *  (`gear.sellLocked` / `gear.upgradeLocked`). A tag that marks nothing
 *  narrows nothing, so a filter offers only USED tags. A veto is the other
 *  way round (`unused`): it is a rule about whatever the tag will mark, so
 *  it can be set before the first piece carries the tag.
 *  Either way only SHOWN tags are offered.
 *
 *  `subject` is which side is being picked over — gear for the vetoes and
 *  the pool rows, champions for a roster-side row. */
export function tagPickOptions(
  tags: Tags,
  subject: TagSubject,
  opts: { unused?: boolean } = {},
): { key: number; label: string; color: string; count: number }[] {
  return (opts.unused ? visibleTags(tags) : usedTags(tags, subject)).map((st) => ({
    key: st.id,
    label: st.label,
    color: st.color,
    count: tagCount(tags, subject, st.id),
  }));
}

/** How many subjects carry a tag. */
export function tagCount(tags: Tags, subject: TagSubject, id: number): number {
  let n = 0;
  for (const list of Object.values(tags[subject])) if (list.includes(id)) n++;
  return n;
}

/** Whether EVERY subject in `ids` carries a tag — when a bulk tag menu shows
 *  it as on (`withTag`'s read half). An empty selection carries nothing. */
export function allTagged(
  tags: Tags,
  subject: TagSubject,
  ids: readonly (number | string)[],
  tag: number,
): boolean {
  return ids.length > 0 && ids.every((id) => (tags[subject][String(id)] ?? []).includes(tag));
}

/** Presses (or lifts) one tag on every subject in `ids` — the bulk toggle
 *  the roster's context menu and the gear grid's share. */
export function withTag(
  tags: Tags,
  subject: TagSubject,
  ids: Iterable<number | string>,
  tag: number,
  add: boolean,
): Tags {
  const map: Record<string, number[]> = { ...tags[subject] };
  for (const id of ids) {
    const key = String(id);
    const current = new Set(map[key] ?? []);
    if (add) current.add(tag);
    else current.delete(tag);
    if (current.size > 0) map[key] = [...current].sort((a, b) => a - b);
    else delete map[key];
  }
  return { ...tags, [subject]: map };
}

/** Lifts every tag off every subject in `ids`. */
export function withoutTags(tags: Tags, subject: TagSubject, ids: Iterable<number | string>): Tags {
  const map: Record<string, number[]> = { ...tags[subject] };
  for (const id of ids) delete map[String(id)];
  return { ...tags, [subject]: map };
}

/** A new tag on the end of the list — the next free id, the next palette
 *  colour, visible. */
export function addTag(tags: Tags, label: string): Tags {
  const id = tags.list.reduce((m, s) => Math.max(m, s.id), -1) + 1;
  return {
    ...tags,
    list: [
      ...tags.list,
      {
        id,
        label,
        color: DEFAULT_TAG_COLORS[tags.list.length % DEFAULT_TAG_COLORS.length],
        hidden: false,
      },
    ],
  };
}

/** Removes a tag for good: off the list, off every champion and piece
 *  that carried it — and if it was the optimizer's auto-tag, auto-tagging
 *  switches off in the same write, so the switch never
 *  points at nothing.
 *
 *  The sell / upgrade VETOES are cleared in that same write and for the same
 *  reason, but the stakes differ: a dangling auto-tag merely does nothing,
 *  while a veto pointing at a deleted tag silently protects NOTHING — a
 *  guard that has quietly stopped guarding is worse than one that was never
 *  set. */
export function deleteTag(tags: Tags, id: number): Tags {
  // The app's own marks stay (`Tags.marks`): no delete reaches them.
  if (isMarkTag(tags, id)) return tags;
  const strip = (map: Record<string, number[]>): Record<string, number[]> =>
    Object.fromEntries(
      Object.entries(map)
        .map(([k, list]) => [k, list.filter((s) => s !== id)] as const)
        .filter(([, list]) => list.length > 0),
    );
  return {
    list: tags.list.filter((s) => s.id !== id),
    champions: strip(tags.champions),
    gear: strip(tags.gear),
    autoTag: tags.autoTag.tag === id ? { topN: 0, tag: null } : tags.autoTag,
    vetoes: vetoTable((kind) => tags.vetoes[kind].filter((s) => s !== id)),
    marks: tags.marks,
  };
}

/** Whether a piece is vetoed for `kind` — THE definition, so the sell guard
 *  and the upgrade run cannot come to disagree about what a veto means.
 *
 *  A veto asks only what the piece CARRIES: it is deliberately blind to
 *  level, lock, inbox and sellfile verdict, which are separate holds with
 *  separate wording. Empty veto list ⇒ nothing is vetoed. */
export function vetoedByTag(tags: Tags, kind: VetoKind, pieceId: number): boolean {
  const veto = tags.vetoes[kind];
  if (veto.length === 0) return false;
  const carried = tags.gear[String(pieceId)];
  return carried != null && carried.some((s) => veto.includes(s));
}

/** One veto list REPLACED wholesale — what a Settings pick row hands back.
 *  Deduped here, so the row's All button may offer a tag already listed. */
export function withTagVetoList(tags: Tags, kind: VetoKind, next: readonly number[]): Tags {
  return { ...tags, vetoes: { ...tags.vetoes, [kind]: [...new Set(next)] } };
}

/** Edits one tag's own fields (label, colour, hidden). */
export function updateTag(tags: Tags, id: number, patch: Partial<Omit<Tag, "id">>): Tags {
  return { ...tags, list: tags.list.map((s) => (s.id === id ? { ...s, ...patch } : s)) };
}

/** A stored auto-tag depth as a whole 0..AUTO_TAG_MAX count. Anything
 *  unreadable reads as OFF rather than as a surprise depth. */
export function clampAutoTagTopN(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.min(AUTO_TAG_MAX, Math.max(0, Math.round(v)));
}

/** How many top builds the auto-tag marks — 0 while it is off, or while it
 *  points at a tag that no longer exists. Pair with [`activeAutoTag`]. */
export function autoTagTopN(tags: Tags): number {
  return activeAutoTag(tags) == null ? 0 : clampAutoTagTopN(tags.autoTag.topN);
}

/** The tag a TEAM plan presses, or null when it presses nothing — the
 *  switch is off, no tag was ever chosen, or the one chosen has since been
 *  DELETED.
 *
 *  That last case is why this is a function. `deleteTag` clears the
 *  app-wide `autoTag` pointer in the same write, but it only ever sees
 *  `Tags` — team plans live in `Teams`, so a plan keeps naming an id that
 *  no longer resolves. While the team borrowed the app-wide pick that was
 *  harmless; now that the team's tag is its own, a dangling id would be
 *  written straight into `tags.gear` as membership of a tag nothing can
 *  ever list or lift. Resolving through `tagOf` makes a deleted tag read
 *  as "nothing chosen", which is the state the setup screen already explains.
 */
export function activeTeamTag(tags: Tags, plan: TeamPlan): Tag | null {
  if (!plan.autoTagOn || plan.tagId == null) return null;
  return tagOf(tags, plan.tagId) ?? null;
}

/** Whether a ranked build IS this gear — what the champion wears now, or what
 *  their team saved: the same pieces, each scored exactly as it is. The
 *  Results table then marks the build instead of giving the gear a row of its
 *  own.
 *
 *  Real gear only. A piece the run imagined better — an ascension stat, a
 *  level or an artifact ascension it lacks, a glyph a floor raised — is not
 *  that gear: the gap is what the work would add. Decided per piece, never by
 *  whether theorycraft is switched on: a piece already at +16 is real either
 *  way.
 *
 *  Several builds can be the same gear: each set alternative may find it, and
 *  so may each blessing or relic a stored run compared. Neither is gear, and
 *  putting any of those builds on moves nothing, so every one counts. */
export function isSameGear(
  build: Pick<SolverBuild, "piece_ids" | "ascends" | "shapes">,
  gearIds: readonly number[],
  pieceById: ReadonlyMap<number, UiPiece>,
  scoredWith: OptimizerSettings,
): boolean {
  // An empty build is no loadout at all, not "the same" as wearing nothing.
  if (build.piece_ids.length === 0 || build.piece_ids.length !== gearIds.length) return false;
  const gear = new Set(gearIds);
  return build.piece_ids.every((id, i) => {
    if (!gear.has(id) || build.ascends?.[i] != null) return false;
    const p = pieceById.get(id);
    const shape = build.shapes?.[i];
    if (shape != null && (p == null || shape.level !== p.level || shape.ascend !== p.ascendLevel))
      return false;
    return p == null || glyphFlooredPiece(p, scoredWith) === p;
  });
}

/** Whether two piece lists are the SAME loadout. Spelled ONCE: the Results
 *  rows, the reserve mark's lit state (`holdsBuild`) and its toggle's target
 *  (`setHeldBuild`) must never be able to disagree — a mark that reads "held"
 *  while pressing it appends a second copy is the shape that bug takes.
 *
 *  Compared as a SET, since the ledger keeps piece ids and a build is the
 *  same build whatever order its slots were walked in — but on the set's own
 *  terms at BOTH ends, so a row carrying a repeated id cannot read as equal
 *  to a shorter one that merely covers it. */
export function samePieces(a: readonly number[], b: readonly number[]): boolean {
  const have = new Set(a);
  const want = new Set(b);
  return have.size === want.size && [...want].every((id) => have.has(id));
}

/** A champion's gear as their team saved it, for the Results table. */
export type SavedGear = {
  team: string;
  ids: number[];
  /** The slots saved empty. */
  empty: number[];
  /** The pieces of it the account no longer has, as last seen. */
  gone: UiPiece[];
};

/** A plain piece list in a build's shape, to be totalled by the search's own
 *  functions (`api.optimizerRetotalBuilds`): real pieces, no numbers yet. */
export function gearAsBuild(ids: number[]): SolverBuild {
  return {
    score: 0,
    piece_ids: ids,
    ascends: [],
    shapes: [],
    totals: [],
    gear: [],
    sets: [],
    damage: null,
  };
}

/** The gear a team saved for a champion, or null where there is none to
 *  compare: nothing saved, or a piece that is gone and was never kept
 *  (`TeamGearEntry.pieces`), whose stats nobody knows. */
export function savedGearOfMember(
  team: Team | null | undefined,
  heroId: number,
  pieceById: Map<number, UiPiece>,
): SavedGear | null {
  const entry = team?.entries[String(heroId)];
  if (!team || !entry) return null;
  const ids = Object.values(entry.gear).filter((id) => id > 0);
  const known = savedPieceIndex(entry, pieceById);
  if (ids.length === 0 || ids.some((id) => !known.has(id))) return null;
  return {
    team: team.name,
    ids,
    empty: SLOT_IDS_DISPLAY.filter((slot) => !((entry.gear[String(slot)] ?? 0) > 0)),
    gone: ids.flatMap((id) => (pieceById.has(id) ? [] : [known.get(id)!])),
  };
}

/** The gear `team` had saved for her before it was first saved over while
 *  she was queued (`OptimizerQueue.savedBefore`), while it differs from
 *  `now`, the gear saved today — what the "Saved before" row and mark
 *  compare with. */
export function savedGearBefore(
  team: Team | null | undefined,
  heroId: number,
  was: SavedGearCopy | null | undefined,
  pieceById: Map<number, UiPiece>,
  now: SavedGear | null,
): SavedGear | null {
  if (!team || !was) return null;
  const entries = { [String(heroId)]: { savedAt: 0, ...was } };
  const before = savedGearOfMember({ ...team, entries }, heroId, pieceById);
  return before && !(now && samePieces(before.ids, now.ids)) ? before : null;
}

/** The pieces the best `depth` builds wear, pooled into ONE set of ids.
 *
 *  The runners-up share most of their pieces with the winner, so every caller
 *  wants the union rather than a write per build. It is also the exact
 *  question the gear RESERVATION asks (`reserveTop`) and the one the
 *  auto-tag asks (`topN`), which is why both read it from here — the two
 *  must not drift on what "the best N builds' pieces" means. */
export function topBuildPieces(
  builds: readonly { piece_ids: number[] }[],
  depth: number,
): number[] {
  const pieces = new Set<number>();
  for (const build of builds.slice(0, Math.max(0, depth)))
    for (const id of build.piece_ids) pieces.add(id);
  return [...pieces];
}

/** Presses the app-wide auto-tag onto a finished run's best builds, and
 *  answers with the tags to save — or null when nothing is to be marked.
 *
 *  ONE reading of Settings → Tags, because there are two callers: the queue
 *  (`afterRun`) and the page's reattach path for a run whose webview reloaded
 *  mid-search (`autoTagRun`). They drifted — the reattach path tagged the
 *  winner alone and silently ignored the depth the slider promises — so the
 *  depth, the tag lookup and the "nothing to mark" cases live here. */
export function withAutoTag(tags: Tags, builds: readonly { piece_ids: number[] }[]): Tags | null {
  const tag = activeAutoTag(tags);
  const depth = autoTagTopN(tags);
  if (!tag || depth <= 0) return null;
  const pieces = topBuildPieces(builds, depth);
  if (pieces.length === 0) return null;
  return withTag(tags, "gear", pieces, tag.id, true);
}

/** The tag the auto-tag actually presses, or null while it is off or
 *  points at a tag that no longer exists. */
export function activeAutoTag(tags: Tags): Tag | null {
  if (tags.autoTag.topN <= 0 || tags.autoTag.tag == null) return null;
  return tagOf(tags, tags.autoTag.tag) ?? null;
}

// ---------------------------------------------------------------------------
// teams — named champion pools with their gear snapshots (the Teams page).
// "Preset" now means only a genuine settings preset (optimizer configs, panel
// slices, enemy targets); a pool of champions is a TEAM.
// The stored family and its inner keys keep the old names so
// every existing store and every exported backup restores — legacy on the
// wire, one noun in the code and the UI.
// ---------------------------------------------------------------------------

/** One champion's snapshot inside a team: what she wore at save time.
 *  A team is NOT a tag (a label) and not an optimizer preset (a config) —
 *  it is "these champions, and what they were wearing when it worked",
 *  restorable. */
export type TeamGearEntry = {
  /** When the snapshot was taken (ms epoch). */
  savedAt: number;
  /** slot id → worn artifact id. Slots empty at save time are simply absent:
   *  restoring never unequips (taking gear off costs silver in the game). */
  gear: Record<string, number>;
  /** THE BUILD TO REACH, while nothing of this account is saved:
   *  a member of a team imported from another account arrives
   *  with no saved gear and with her as the gear saved THERE made her — her
   *  stats and sets, what the Teams page's saved column then shows. Saving
   *  gear to her replaces the entry, and this with it. Absent on every entry
   *  saved on this account; no migration step — nothing was renamed. */
  target?: PortableChamp;
  /** Piece id → that saved piece AS LAST SEEN in the vault, refreshed on
   *  every teams write (`withPieceSnapshots`). What a sold piece WAS, so the
   *  Teams page still shows the build as saved.
   *  Absent on entries written before this, which know their pieces only
   *  while they exist; no migration step — nothing was renamed. */
  pieces?: Record<string, SavedPiece>;
};

/** A saved piece's content without what belongs to the vault's moment (who
 *  wears it, its lock, the inbox) — or its id, which keys it. */
export type SavedPiece = Omit<UiPiece, "id" | "owner" | "locked" | "inbox">;

/** One member of a team's OPTIMIZATION plan (order = the member's rank:
 *  first in the list optimizes first and picks gear first). */
export type TeamMemberPlan = {
  heroId: number;
  /** Named optimizer config to run for this member; null = the member's OWN
   *  settings as the team holds them (`settings` below), which is the
   *  default. A named config is the way to make several teams share one
   *  setup deliberately — editing it changes every team that names it. */
  presetId: string | null;
  /** THIS TEAM'S copy of the member's optimizer settings — her stats, sets,
   *  slots, glyphs, pool, masteries, blessing, relic and form.
   *
   *  A team is a document, not a view onto the roster.
   *  It used to hold only the two shared cards and read
   *  everything else live from the champion at run time, so tuning her from
   *  another team — or from single-champion mode — silently re-tuned this
   *  one, and reloading a team showed a setup nobody had saved into it. The
   *  same champion can now sit in two teams with two setups, which is the
   *  whole point of saving a team.
   *
   *  Seeded from her own document when she JOINS, so a team built out of
   *  champions you have already tuned starts where they were. Null only for
   *  a plan stored before this existed: the decode leaves it null and the
   *  first read seeds it from her document, so an old team keeps behaving
   *  exactly as it did until it is edited.
   *
   *  The two shared cards still live on the PLAN, not here: `linkedAura` and
   *  `linkedEnemy` lay `plan.context`/`plan.enemy` over this copy at read
   *  time (`mergeTeamSettings`). One fight per team, one setup per member. */
  settings: OptimizerSettings | null;
  /** This member takes the team's shared AURA & AREA. On by default: a team
   *  fights in one place under one leader, which is the whole reason the
   *  team holds them.
   *
   *  Separate from `linkedEnemy`: the two are one
   *  card each and one honest question each — "same place and leader?" and
   *  "same target?" — and a team often shares one without the other (a
   *  Dungeon team's members meet different waves in the same room). */
  linkedAura: boolean;
  /** This member takes the team's shared ENEMY (and the stage that names
   *  it). On by default, for the same reason. */
  linkedEnemy: boolean;
  /** This member takes the team's shared GEAR POOL
   *  which pieces a run
   *  may take is a question about the whole team's gear, so it is asked once
   *  on Team setup and taken by every linked member. The Upgrades flags stay
   *  hers — a scoring assumption, not a pool. */
  linkedPool: boolean;
};

/** The cards a team SHARES through its plan, each with its own link on the
 *  member: the Aura & area card (`TeamPlan.context`), the Enemy card
 *  (`TeamPlan.enemy` + the team's place) and the Gear pool (`TeamPlan.pool`).
 *  ONE list, so a fourth card is one entry here plus its slice — not a
 *  fourth boolean branched on by name in six places. */
export const SHARED_CARDS = ["aura", "enemy", "pool"] as const;
export type SharedCard = (typeof SHARED_CARDS)[number];
/** Which shared cards a member takes from the team. */
export type SharedLinks = Record<SharedCard, boolean>;
export const NO_LINKS: SharedLinks = { aura: false, enemy: false, pool: false };

/** A member's links, as the plan stores them; a champion in no plan takes
 *  nothing — there is no team document to take from. */
export function memberLinks(m: TeamMemberPlan | null | undefined): SharedLinks {
  if (m == null) return NO_LINKS;
  return {
    aura: m.linkedAura !== false,
    enemy: m.linkedEnemy !== false,
    pool: m.linkedPool !== false,
  };
}

export function setMemberLink(m: TeamMemberPlan, card: SharedCard, on: boolean) {
  if (card === "aura") m.linkedAura = on;
  else if (card === "enemy") m.linkedEnemy = on;
  else m.linkedPool = on;
}

/** Links with exactly ONE card on — the shape a fork-on-unlink keeps. */
export function linksOnly(card: SharedCard): SharedLinks {
  return { ...NO_LINKS, [card]: true };
}

/** The Gear pool a TEAM shares: the pool card's own fields, WITHOUT the two
 *  Upgrades flags that share the stored struct (`level16`, `maxAscension`)
 *  — those are the member's own theorycraft, the same split the Gear pool
 *  card's old Reset drew. */
export type SharedPool = Omit<PoolConfig, "level16" | "maxAscension">;

export function sharedPoolOf(p: PoolConfig): SharedPool {
  const { level16: _l, maxAscension: _m, ...shared } = p;
  return shared;
}

/** A plan whose shared pool is still unset takes the FIRST member's — the
 *  same seed rule the member copies follow (her own document, on first
 *  read), so a team built out of tuned champions starts where its first
 *  member was rather than at the factory pool. Called by the decoder and by
 *  the page's first-read seed; a no-op once the plan holds one. */
export function seedSharedPool(plan: TeamPlan) {
  if (plan.pool == null) plan.pool = seededPool(plan);
}

/** The pool a plan WOULD seed: its first member's, or null with nobody to
 *  take it from. Read by `sharedScenarioOf` too, so a plan not yet written
 *  back still shares the same pool its members already run on. */
export function seededPool(plan: TeamPlan): SharedPool | null {
  const first = plan.members.find((m) => m.settings != null);
  return first?.settings ? sharedPoolOf(structuredClone(first.settings.pool)) : null;
}

/** The enemy a TEAM shares through its plan: the whole Enemy card but the
 *  PLACE, which is the team's own (`Team.battle.place`, the one store for
 *  where it fights) and is laid back in by `sharedScenarioOf` on the way to
 *  a member. A plan never holds a second copy of where the team fights. */
export type SharedEnemy = Omit<EnemyConfig, "place">;

/** An enemy as a plan stores it — the place left off. */
export function sharedEnemyOf(e: EnemyConfig): SharedEnemy {
  const { place: _place, ...shared } = e;
  return shared;
}

/** The battle counts the ENEMY card asks for; the rest of `CastCounts` is the
 *  "On this champion" card's. One stored struct, two cards. */
const ENEMY_COUNTS = [
  "enemyBuffs",
  "enemyDebuffs",
  "aliveEnemies",
  "hitsOnTarget",
  "hitsTaken",
] as const satisfies readonly (keyof CastCounts)[];
export type EnemyCounts = Pick<CastCounts, (typeof ENEMY_COUNTS)[number]>;

/** The Enemy card's half of the counts. */
export function enemyCountsOf(c: CastCounts): EnemyCounts {
  return Object.fromEntries(ENEMY_COUNTS.map((k) => [k, c[k]])) as EnemyCounts;
}

/** The champion card's half: everything the Enemy card does not ask for. */
function ownCountsOf(c: CastCounts): Omit<CastCounts, keyof EnemyCounts> {
  const own: Partial<CastCounts> = { ...c };
  for (const k of ENEMY_COUNTS) delete own[k];
  return own as Omit<CastCounts, keyof EnemyCounts>;
}

/** Everything the Enemy card edits, off a scenario and as a plan stores it:
 *  the enemy without its place, the effects on it and the counts. The ONE
 *  list of that card's fields for every writer of a team's enemy. */
export function sharedEnemyCardOf(
  d: DamageConfig,
): Pick<TeamPlan, "enemy" | "enemyEffects" | "enemyCounts"> {
  return structuredClone({
    enemy: sharedEnemyOf(d.enemy),
    enemyEffects: d.enemyEffects,
    enemyCounts: enemyCountsOf(d.counts),
  });
}

/** A damage config with the team's whole Enemy card laid in; unchanged for a
 *  team that shares no enemy. */
export function withSharedEnemy(d: DamageConfig, shared: SharedScenario): DamageConfig {
  if (shared.enemy == null) return d;
  return {
    ...d,
    enemy: structuredClone(shared.enemy),
    enemyEffects: structuredClone(shared.enemyEffects),
    counts: { ...d.counts, ...shared.enemyCounts },
  };
}

/** What a team lays over a linked member: the two shared cards, assembled
 *  from the plan and the team's own place — the one pair `mergeTeamSettings`,
 *  the queue and Team mode take. */
export type SharedScenario = {
  enemy: EnemyConfig | null;
  /** The rest of the Enemy card, shared exactly when `enemy` is. */
  enemyEffects: EffectPick[];
  enemyCounts: EnemyCounts;
  context: ChampionContextConfig | null;
  pool: SharedPool | null;
  /** The Observatory area the team's PLACE implies (`placeArea`; null for a
   *  place with no bonus row, and under Nowhere). Derived, never stored: it
   *  wins over the context's own `area` whenever the team has a place, which
   *  is left to name a hand-set area under Nowhere alone. */
  area: string | null;
};

/** The three shared cards, off a scenario document and onto a plan — the ONE
 *  split every writer of a team's scenario makes (the Team setup tab, the
 *  archive seed). The PLACE is not here: it is the team's own
 *  (`Team.battle.place`), and the caller writes it beside this. */
export function layScenarioOnPlan(plan: TeamPlan, s: OptimizerSettings) {
  Object.assign(plan, sharedEnemyCardOf(s.damage));
  plan.context = structuredClone(s.context);
  // The pool is written only where the plan ALREADY shares one, or where the
  // document says something a bare default does not. A writer aimed at the
  // ENEMY (the stage pick on Team setup, the archive seed) hands over a whole
  // settings document whose pool half it never touched — factory, when the
  // plan had none to seed it from — and writing that would turn "not seeded
  // yet: every member keeps her own" into "the team shares the factory pool",
  // silently resetting the pool of every linked member who runs her own
  // document. Only the Gear pool card's own edit can differ from the default
  // here, and that is exactly the edit that should seed the plan.
  const pool = sharedPoolOf(structuredClone(s.pool));
  if (plan.pool != null || slicesDiffer(pool, sharedPoolOf(defaultSettings().pool)))
    plan.pool = pool;
}

/** A context in the Observatory area the team's PLACE implies
 *  (`SharedScenario.area`), whatever area it stored — the ONE statement of
 *  "the area follows the place", shared by the run's overlay
 *  (`mergeTeamSettings`) and Team setup's seed (`teamScenarioSettings`).
 *  Only Nowhere, with no place to follow, leaves the stored area standing. */
export function withPlaceArea(
  context: ChampionContextConfig,
  scenario: SharedScenario,
): ChampionContextConfig {
  return scenario.enemy?.place != null ? { ...context, area: scenario.area } : context;
}

/** Lay a team's shared Aura & area card onto a member's context — `aura`,
 *  `area` and `areaBonuses`, the whole document. The Enemy card is not in the
 *  context at all: the enemy carries its own place (`EnemyConfig.place`), so
 *  the two links each cover one slice.
 *
 *  `area` is the ONE field the split does not cut cleanly: it is DERIVED from
 *  the place (`setPlace` writes it, so "the area follows the place — they can
 *  never disagree"), but it is stored in the context. It therefore travels
 *  with whoever brought the place — see `mergeTeamSettings`, which keeps the
 *  member's own area when only the aura is linked, and lays the area the
 *  team's place implies (`SharedScenario.area`) over the stored one. */
export function mergeTeamContext(
  own: ChampionContextConfig,
  shared: ChampionContextConfig,
  opts: { area: boolean } = { area: true },
): ChampionContextConfig {
  return {
    ...own,
    aura: structuredClone(shared.aura),
    area: opts.area ? shared.area : own.area,
    areaBonuses: structuredClone(shared.areaBonuses),
  };
}

/**
 * A member's settings AS THEY WILL RUN — her own, with whatever the team
 * shares laid on top. The ONE answer to "what fight is this champion in",
 * used by the run and by every surface that shows it.
 *
 * The queue built this inline and the panels did not build it at all, so a
 * linked member's Enemy card showed her PRIVATE fight while the run used the
 * team's and threw the card away — the link's own tip said so out loud
 * ("whatever this card says"). One function now, called by both, because a
 * card that does not state the fight that will be run is worse than no card.
 *
 * Returns `own` untouched when nothing is shared, so a lone champion and an
 * unlinked member cost nothing and are the same path.
 */
export function mergeTeamSettings(
  own: OptimizerSettings,
  plan: SharedScenario | null,
  links: SharedLinks,
): OptimizerSettings {
  if (plan == null || !SHARED_CARDS.some((c) => links[c])) return own;
  const next = { ...own };
  // The Enemy card is ONE document — where, what filled it, the numbers, the
  // effects on it and its counts — so it lands whole or not at all, or the
  // card would name a boss whose stats it does not show.
  if (links.enemy) next.damage = withSharedEnemy(own.damage, plan);
  // The Observatory area is derived from the PLACE, which rides on the enemy
  // link — so a member linked for the aura but NOT the enemy keeps her own
  // area, or she would fight her own place while the team's area bonuses were
  // folded in. Both linked: the team's place and the team's area, together.
  if (links.aura && plan.context)
    next.context = mergeTeamContext(own.context, plan.context, { area: links.enemy });
  // …and the team's place decides it outright, shared card or none: the
  // Teams page aims a team without seeding one, and a stored area may name
  // a previous place. Only Nowhere leaves the hand-set area above standing.
  if (links.enemy) next.context = withPlaceArea(next.context, plan);
  // The pool lands over hers, so the two Upgrades flags the struct also
  // holds stay her own.
  if (links.pool && plan.pool) next.pool = { ...own.pool, ...structuredClone(plan.pool) };
  return next;
}

/**
 * The settings a team member is SET UP with, before the shared cards are laid
 * on: this team's own copy, or — for a member who has none yet — the
 * champion's own document, which is what the copy is seeded from.
 *
 * The ONE door for "what is this member's setup", so the panels, the run and
 * the queue cannot answer it three ways. A team is a document, not a view onto
 * the roster: tuning a champion from another team, or
 * from single-champion mode, must not reach into this one.
 *
 * `own` is the champion's live document, and is used ONLY as the seed for a
 * member whose copy is null — a plan stored before the team held settings, or
 * a member who has just joined. That null is never left in place by a reader:
 * the page writes the seed back on first read, so a team converts itself the
 * first time it is looked at and every later read is its own.
 *
 * A member on a NAMED config takes that instead, and takes it live: sharing
 * one setup across teams is exactly what naming a config is for.
 */
export function teamMemberSettings(
  member: TeamMemberPlan | null,
  own: OptimizerSettings,
  presets: readonly { id: string; settings: OptimizerSettings }[] = [],
): OptimizerSettings {
  if (member == null) return own;
  if (member.presetId != null) {
    const preset = presets.find((p) => p.id === member.presetId);
    if (preset) return structuredClone(preset.settings);
  }
  return member.settings ?? own;
}

/**
 * Which team-shared CARD a settings edit falls under, so a linked member's
 * edit can be routed to the team document instead of to her own.
 *
 * The shared cards are asked separately (`SHARED_CARDS`, one link each), so an
 * edit has to be attributed to one of them before it can be routed. Anything
 * that is no card's — her stats, sets, slots, glyphs, masteries, and the two
 * Upgrades flags the pool struct also carries (`sharedPoolOf` strips them) —
 * is always her own, whatever she is linked to.
 *
 * The Enemy card is not asked: a linked member's is read-only, so a settings
 * write never carries the team's enemy or place — only the team's own Where
 * row moves them.
 *
 * Compares against the merged view the surfaces were showing, so this answers
 * "which card did the user just touch", not "which fields differ from the
 * team" — a member whose own settings happen to equal the team's still routes
 * her edit to the team while linked.
 */
export function teamEditScope(
  before: OptimizerSettings,
  after: OptimizerSettings,
): Pick<SharedLinks, "aura" | "pool"> {
  // Through [`slicesDiffer`], never a bare `JSON.stringify` pair: a plan's
  // shared `context` comes back from the store key-SORTED while the live one
  // carries insertion order, and a raw compare then reports an edit nobody
  // made — which here does not just light a dot, it writes the member's
  // untouched scenario onto the shared team document and re-aims every other
  // linked member. Same trap `canonicalSettings` documents.
  const aura =
    slicesDiffer(before.context.aura, after.context.aura) ||
    before.context.area !== after.context.area ||
    slicesDiffer(before.context.areaBonuses, after.context.areaBonuses);
  const pool = slicesDiffer(sharedPoolOf(before.pool), sharedPoolOf(after.pool));
  return { aura, pool };
}

/** How a team optimizes as a whole — the Optimizer's Team mode edits this,
 *  and cueing the team into the run queue executes it member by member. */
export type TeamPlan = {
  members: TeamMemberPlan[];
  /** The shared enemy — what filled it and its numbers; the PLACE is the
   *  team's own (`Team.battle.place`), never a second copy here. Overwrites
   *  the Enemy card of every member linked to it (`linkedEnemy`). null =
   *  every member keeps its own. */
  enemy: SharedEnemy | null;
  /** The Enemy card's status effects and battle counts, shared with the enemy
   *  above. A plan stored before the team held them reads as none picked,
   *  which is what its Team setup tab showed; no migration step — nothing was
   *  renamed. */
  enemyEffects: EffectPick[];
  enemyCounts: EnemyCounts;
  /** The rest of the shared scenario — the Aura & area card's fields, shared
   *  across the team the same way the enemy is. */
  context: ChampionContextConfig | null;
  /** The shared Gear pool — the third shared card (`SHARED_CARDS`). null =
   *  not seeded yet (`seedSharedPool`); every member keeps her own until then. */
  pool: SharedPool | null;
  /** How many of each member's TOP BUILDS reserve their pieces away from the
   *  members after it (the queue's reservation ledger). Default 1: the
   *  winner. It counts builds, not pieces. */
  reserveTop: number;
  /** Equip each member's best build when its run finishes. Only while the
   *  game is on — never queued for later; the reservation holds either way.
   *  OFF by default: a team run writes to the account,
   *  and touching a whole team's gear is not something a run should do
   *  unless it was asked for. */
  autoEquip: boolean;
  /** Tag the finished member's winning pieces (null = the app-wide
   *  auto-tag choice from Settings). */
  tagId: number | null;
  autoTagOn: boolean;
  /** Record each member's WINNING build into the team's gear snapshot when
   *  its run finishes — the point of the switch, and
   *  independent of `autoEquip`: the team's gear follows the optimizer
   *  whether or not the pieces were also put on.
   *
   *  OFF by default on a SAVED team, for
   *  `autoEquip`'s reason: a run rewriting a team's recorded gear is a thing
   *  to be asked for, not a thing that happens because a run happened to be
   *  queued. ON by default on an AD-HOC one
   *  (`defaultAdHocPlan`): a draft has no recorded gear worth protecting —
   *  its snapshot is whatever the members wore at the press — and the run's
   *  winner is the one thing the user cued it to find. */
  refreshSnapshot: boolean;
};

/** Whether a team has been SET UP in the optimizer: some member holds a
 *  setup of the team's own, or points at a named config. Not `plan != null`
 *  — a team born at a place gets a plan the moment it is aimed
 *  (`teamAimedAtBirth`), long before anybody tuned anything, so that would
 *  mark nearly every team. The same question a team file asks per member. */
export function teamHasOptimizerSetup(team: Team): boolean {
  return team.plan?.members.some((m) => m.settings != null || m.presetId != null) ?? false;
}

/** A fresh plan's members: everyone the team already names, in FIELD order
 *  (`teamMemberIds`) — the natural seed when a team meets Team mode or the
 *  queue for the first time. Never `Object.keys(team.entries)`: those keys
 *  are roster ids, and an object lists integer keys in ascending order, not
 *  insertion order — a team kept from a battle came out ranked by roster id
 *  instead of as the game fielded it. */
export function seedTeamMembers(team: Team): TeamMemberPlan[] {
  return teamMemberIds(team).map(newTeamMember);
}

/** A member joining a plan: linked to both shared cards, on her own settings,
 *  and NOT yet carrying a copy of them.
 *
 *  The copy is deliberately left null here rather than seeded: this runs in
 *  the model, which has no way to read a champion's document, and seeding it
 *  with `defaultSettings()` would hand a champion the FACTORY setup instead
 *  of the one she was just tuned with. The page seeds it on first read
 *  (`teamMemberSettings`), which is also the door an old stored plan comes
 *  through — so "never stored" and "just joined" are one path, not two. */
export function newTeamMember(heroId: number): TeamMemberPlan {
  return {
    heroId,
    presetId: null,
    settings: null,
    linkedAura: true,
    linkedEnemy: true,
    linkedPool: true,
  };
}

/** A plan's members become exactly `ids` — the ONE spelling of that merge,
 *  for the stored team (`withTeamMembers`) and the draft alike. Whoever stays
 *  keeps her row, setup and links; a newcomer joins as `newTeamMember`.
 *  Ranked, the plan lists them exactly as `ids` does (a squad seeded from a
 *  battle, as the game fielded it); otherwise those who stay keep their rank
 *  and newcomers land at the back. */
export function planMembersFor(
  members: readonly TeamMemberPlan[],
  ids: readonly number[],
  ranked = false,
): TeamMemberPlan[] {
  const had = new Map(members.map((m) => [m.heroId, m]));
  const joined = [...new Set(ids)].map((id) => had.get(id) ?? newTeamMember(id));
  if (ranked) return joined;
  const keep = new Set(ids);
  return [
    ...members.filter((m) => keep.has(m.heroId)),
    ...joined.filter((m) => !had.has(m.heroId)),
  ];
}

/** The champions of an archived fight that are STILL on the roster, in board
 *  order — the members a "plan this fight again" seed can actually use.
 *
 *  Joined by hero TYPE id, because that is the only champion identity a
 *  battle snapshot carries: `battle.hero` has `typeId` and `ownerId` (the
 *  account, the same for everyone on the player's side) and nothing that
 *  reaches `HeroById`. The archive briefly stored `UnitView.id` as if it were
 *  a roster id; that is the battle-INSTANCE id, a board slot, so it matched
 *  nobody and every fight offered an empty team.
 *
 *  Which COPY a type id means follows `resolveSlotHeroes` exactly — the exact
 *  variant when the account holds it, otherwise any ascension variant of the
 *  same champion. A champion held more than once resolves to her LOWEST
 *  roster id: the fight cannot say which copy fought it, and picking the same
 *  copy every time at least makes the seed reproducible. Board order is kept,
 *  and one roster champion is never seeded twice even if two board slots
 *  resolve to her.
 *
 *  Filtered against the roster on purpose: a champion sold or fused away has
 *  no gear, no settings and nothing to optimize, so seeding it would put a
 *  dead row in the plan. The caller compares the length against
 *  `digest.allyTypeIds` to say how many were dropped. */
export function fightPlanMembers(
  allyTypeIds: number[],
  roster: readonly { id: number; typeId: number }[],
  allyHeroIds: readonly number[] = [],
): TeamMemberPlan[] {
  return fightBoardSlots(allyTypeIds, roster, allyHeroIds)
    .filter((id): id is number => id != null)
    .map(newTeamMember);
}

/** THE GEAR A FIGHT WORE, as saved team entries: `heroId → TeamGearEntry`,
 *  ready to be laid straight into `Team.entries`.
 *
 *  The digest keeps its gear per BOARD SLOT; a team keys its entries by
 *  ROSTER id. This is that join, and it takes the SAME board pass the members
 *  do (`fightBoardSlots`), so the copy that gets the gear is exactly the copy
 *  that got the plan row — resolved once, by one rule, rather than twice by
 *  two that could disagree.
 *
 *  `savedAt` is when the FIGHT ran, not when the team was made: the snapshot's
 *  whole claim is "this is what she wore then", and stamping it now would make
 *  a build from last week read as taken this minute — the drift the Gear tab
 *  reports would be measured from the wrong moment.
 *
 *  A slot the capture has nothing for is simply absent, exactly as
 *  `snapshotGear` leaves an empty slot absent: restoring never unequips. An
 *  empty result (an old digest, a fight recorded without a synced roster) means
 *  the caller should fall back to current gear. */
export function fightGearEntries(
  allyTypeIds: number[],
  allyGear: readonly Record<string, number>[],
  startedMs: number,
  roster: readonly { id: number; typeId: number }[],
  allyHeroIds: readonly number[] = [],
): Record<string, TeamGearEntry> {
  const entries: Record<string, TeamGearEntry> = {};
  fightBoardSlots(allyTypeIds, roster, allyHeroIds).forEach((heroId, i) => {
    if (heroId == null) return;
    // By the board SLOT: two of one champion wore two builds.
    const worn = allyGear[i];
    if (!worn) return;
    const gear: Record<string, number> = {};
    for (const [slot, id] of Object.entries(worn)) if (id > 0) gear[slot] = id;
    if (Object.keys(gear).length) entries[String(heroId)] = { savedAt: startedMs, gear };
  });
  return entries;
}

/** The fight's board, SLOT BY SLOT: the roster id that fought each position,
 *  or null where the account no longer has that champion. THE pass — the
 *  matching rules above live here, and `fightPlanMembers` is this with the
 *  holes taken out.
 *
 *  `allyHeroIds` is the fight's OWN answer and wins wherever it has one: the
 *  capture records which copy was fielded, so that is read, not deduced. The
 *  type-id passes below run only for the slots it cannot fill — a capture
 *  made before the field existed, a copy since sold, or an archive opened on
 *  a different account (its roster ids name other champions, so they are
 *  rejected and the slot falls through to matching).
 *
 *  A surface that DRAWS the board needs those holes. A strip built from the
 *  members alone closes up over a sold champion and shows four portraits for
 *  a fight of five, which is why the row needed a "{count} dropped" badge to
 *  say what the picture had left out; with the slots kept, the ghost sits
 *  where she fought and the badge is unnecessary. */
export function fightBoardSlots(
  allyTypeIds: number[],
  roster: readonly { id: number; typeId: number }[],
  allyHeroIds: readonly number[] = [],
): (number | null)[] {
  const byLowestId = [...roster].sort((a, b) => a.id - b.id);
  const taken = new Set<number>();
  const claimed = new Array<number | null>(allyTypeIds.length).fill(null);

  // WHAT THE FIGHT SAYS, before anything is deduced. Which champion the user
  // fielded is a fact the capture records; matching by type id is only the
  // fallback for a capture that cannot answer.
  //
  // A recorded id is taken only when the roster row it names is the SAME
  // champion the slot fought. That one check is also the cross-account guard:
  // roster ids are per account, so an archive opened on another account hits
  // rows that are genuinely different champions, and those fall through to
  // the matcher — which is the right answer there, since the copy that fought
  // is not on this account at all.
  const byId = new Map(roster.map((c) => [c.id, c]));
  allyTypeIds.forEach((typeId, i) => {
    const heroId = allyHeroIds[i] ?? 0;
    const row = heroId > 0 ? byId.get(heroId) : undefined;
    if (!row || taken.has(row.id)) return;
    // Her own type id, or an ascension variant of her: a champion ascended
    // since the fight is still the copy that fought it.
    if (row.typeId !== typeId && !sameChamp(row.typeId, typeId)) return;
    taken.add(row.id);
    claimed[i] = row.id;
  });

  // One pass over the board under a given notion of "the same champion",
  // filling only the slots still open and claiming each roster champion once.
  const claim = (matches: (rosterTypeId: number, foughtTypeId: number) => boolean) => {
    allyTypeIds.forEach((typeId, i) => {
      if (claimed[i] != null) return;
      const hit = byLowestId.find((c) => matches(c.typeId, typeId) && !taken.has(c.id));
      if (!hit) return;
      taken.add(hit.id);
      claimed[i] = hit.id;
    });
  };

  // EXACT variants first, across the whole board, before any slot is allowed
  // an ascension-variant match. One pass that fell back per slot let an early
  // slot take a champion on the loose `sameChamp` rule while a later slot
  // needed that very champion exactly — and since `sameChamp` divides the
  // type id (variants of one champion collapse together), two genuinely
  // different board slots can both "match" the same roster champion loosely.
  // Ordering the passes is what keeps the exact reading of the fight.
  claim((a, b) => a === b);
  claim(sameChamp);

  // Board order is preserved: the passes fill slots in place, and the result
  // reads them back in the order the fight had them — holes included.
  return claimed;
}

/** The plan a team RUNS with: its own, or a fresh one seeded from the
 *  snapshot's members. `cueTeam` writes this back to an editable plan-less
 *  team; the queue reads it through `queuePlanOf`, which keeps one seed per
 *  stored team (a locked one is never written). */
export function materializedTeamPlan(team: Team): TeamPlan {
  return team.plan ?? { ...defaultTeamPlan(), members: seedTeamMembers(team) };
}

export function defaultTeamPlan(): TeamPlan {
  return {
    members: [],
    enemy: null,
    enemyEffects: [],
    enemyCounts: enemyCountsOf(defaultCounts()),
    context: null,
    pool: null,
    reserveTop: 1,
    autoEquip: false,
    tagId: null,
    autoTagOn: false,
    refreshSnapshot: false,
  };
}

/** The Optimizer's scratch plan — the ad-hoc team built by ticking
 *  champions, before (or instead of) being named. The saved-team defaults
 *  with ONE switch flipped: its runs record their winners
 *  (`refreshSnapshot`). A named team's recorded gear
 *  is something the user chose to keep, so a run must be asked before
 *  rewriting it; a draft's snapshot is only what the members happened to
 *  wear at the press, and finding better is why it was cued at all. */
export function defaultAdHocPlan(): TeamPlan {
  return { ...defaultTeamPlan(), refreshSnapshot: true };
}

export type Team = {
  name: string;
  /** Accent hex — seeded from the tag palette at creation, per team. */
  color: string;
  /** Stored by the Optimizer to RUN a draft, never named by the user.
   *  A real team in every other way — listed, runnable,
   *  its results kept — drawn as unnamed everywhere it shows, and CHEAP: the
   *  app keeps only the last few that nothing is using
   *  (`sweepUnnamedTeams`). Naming it, anywhere, clears this for good. */
  unnamed: boolean;
  /** heroId → snapshot. A champion may sit in any number of teams. */
  entries: Record<string, TeamGearEntry>;
  /** The team's optimization plan; null = never set up in Team mode (the
   *  Teams page's Optimize then opens Team mode preselected instead of
   *  cueing). */
  plan: TeamPlan | null;
  /** Which GROUP the team is filed under, or null for none (it then shows
   *  under the built-in "Ungrouped" heading). An id into `Teams.groups`;
   *  an id no group answers for reads as null, so deleting a group never
   *  strands the teams that were in it.
   *
   *  Only NAMED teams are filed. An unnamed draft keeps its own tail group —
   *  it is scratch the app sweeps on its own, so asking a user to file one
   *  would be work that expires. */
  group: string | null;
  /** The members in FIELD order (hero ids): the first `fieldSize(battle.fight)`
   *  fight, the rest wait in the pool. Every `entries` key is in here — the
   *  decode appends a stray — and nothing else is. A team of 300 for mass
   *  equipping is as legitimate as a team of five. */
  order: number[];
  /** The fight half: place, plan, goal, run mode (`TeamBattle`). Teams
   *  merged into teams — a team IS the fight. */
  battle: TeamBattle;
  /** LOCKED: the team is settled, and nothing may change what it IS — its
   *  members, its gear snapshot, its battle plan, its name, its optimizer
   *  setup, or its existence. What it can still DO is untouched: equip it,
   *  play its battle, queue it, duplicate it, export it, file it under a
   *  group.
   *
   *  The word is ours and it means THIS, plus the history's pinned run —
   *  both a saved thing held safe. What used to be called the queue's "gear
   *  lock" is the gear RESERVE (`reservesGear` in optimizer/queue), renamed
   *  so one word would not mean two things; the game's own
   *  padlock is always said as the IN-GAME LOCK (`filter.inGameLock`).
   *
   *  A COPY is never born locked — duplicate and import both hand back
   *  something to work on, and the lock is a statement about the user's own
   *  copy rather than about the design. It is deliberately NOT in
   *  `PortableTeam`, so an exported team arrives editable. */
  locked: boolean;
  /** MEMBERS NOT ON THIS ACCOUNT: a team imported
   *  from another account keeps a member this one does not own — her place
   *  in the order, her optimizer setup, and WHO she is, so her face can be
   *  drawn and a champion of this account put in her place
   *  (`replaceTeamMember`). Keyed like `entries`, by a PLACEHOLDER hero id:
   *  negative (`isAbsentId`), so it can never be a roster id of any account.
   *  Her entry holds no gear. Absent on every team stored before this, which
   *  reads as nobody — no migration step: nothing was renamed or retired. */
  absent: Record<string, AbsentMember>;
  /** The Grim Forest difficulty (corpus key) whose committed deck this team
   *  keeps in step with: its members follow the game's deck on every read
   *  (`syncDeckTeams`, src/grimForest.ts). Absent = follows no deck, which
   *  is every team stored before it existed — no migration step. */
  followsDeck?: string;
  /** THE USER'S OWN WORDS on the team: free text,
   *  edited from the team's menu, read in its row's hover. A label, like the
   *  name — a locked team may still change it. It travels in the team file
   *  (`PortableTeam.note`). Absent = no note, which is every team stored
   *  before it existed — no migration step: nothing was renamed or retired.
   *  Never stored empty: a cleared note is removed. */
  note?: string;
};

/** A team's note as it is kept: trimmed at both ends, and `undefined` when
 *  nothing is left — so "no note" has one spelling in the store and in a
 *  file. Anything that is not a string is no note. */
function teamNoteOf(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const note = raw.trim();
  return note === "" ? undefined : note;
}

/** A note as a team's (or a team file's) field: `{ note }` when there is
 *  one, `{}` when there is none — spread into the object being built. */
export function teamNoteField(raw: unknown): Pick<Team, "note"> {
  const note = teamNoteOf(raw);
  return note == null ? {} : { note };
}

/** `team` with its note set to `note` — removed when it is blank. */
export function withTeamNote(team: Team, note: string): Team {
  const { note: _old, ...rest } = team;
  const kept = teamNoteOf(note);
  return kept == null ? rest : { ...rest, note: kept };
}

/** Whether team `id` answers a team filter's query, already folded (`q`):
 *  its name, its note or its group's name holds it
 *  ("which team was the one for Fire Knight?"), or a champion in it does —
 *  by her long or short name (`champHit`, the one champion match). `champOf`
 *  names the members this account owns; one not on it is read from the
 *  team's own record of her. An empty query takes every team. ONE matcher for
 *  the Teams rail and every team picker. */
export function teamMatches(
  teams: Teams,
  id: string,
  q: string,
  fold: (text: string) => string,
  champOf?: (
    heroId: number,
  ) => { id?: number; typeId?: number; name: string | null; shortName: string | null } | null,
): boolean {
  const team = teams.teams[id];
  if (!team) return false;
  if (q === "") return true;
  const group = team.group ? teams.groups.find((g) => g.id === team.group)?.name : undefined;
  if ([team.name, team.note, group].some((text) => text != null && fold(text).includes(q)))
    return true;
  return Object.keys(team.entries).some((key) => {
    const c = champOf?.(Number(key));
    const away = team.absent[key];
    return champHit(q, fold, { names: [...(c ? numberedNames(c) : []), away?.name] });
  });
}

/** Who a member not on this account is: her kind, her name as the file said
 *  it (the corpus may not know the kind either), and — from a file that
 *  carries it — the champion AS THE OTHER ACCOUNT HAD HER (`PortableChamp`),
 *  so her card, her hover and her optimizer tabs have numbers to show. */
export type AbsentMember = { typeId: number; name: string; champ: PortableChamp | null };

/** A champion as she travels in a team file: what she IS — level, rank, her
 *  stat sheets, masteries, blessing, relic — and nothing that names a thing
 *  of the account she came from (her roster id, the pieces she wears, where
 *  she is kept). */
export type PortableChamp = Omit<
  UiChampion,
  "id" | "typeId" | "xp" | "marker" | "locked" | "inStorage" | "inReserve" | "equipped"
>;

/** `saved` is the gear SAVED on the team, re-totalled by the solver (full
 *  `totals` and the pure `gear` bonus, solver axes): where given, her stat
 *  sheets are what THAT gear reaches rather than what she wore at the last
 *  sync — so her card, her sets (`wornSets`) and the mins made from the same
 *  gear all tell the importer one build to aim for. */
export function portableChamp(
  c: UiChampion,
  wornSets: [number, number][] = [],
  saved: { totals: readonly number[]; gear: readonly number[] } | null = null,
): PortableChamp {
  const {
    id: _i,
    typeId: _t,
    xp: _x,
    marker: _m,
    locked: _l,
    inStorage: _s,
    inReserve: _r,
    equipped: _e,
    ...rest
  } = c;
  const base = c.base;
  const sheets =
    saved && base
      ? {
          totalBonus: base.map((b, axis) => (saved.totals[axis] ?? b) - b),
          artifactsBonus: base.map((_, axis) => saved.gear[axis] ?? 0),
        }
      : {};
  return structuredClone({ ...rest, ...sheets, wornSets });
}

/** A file's champion, held to the shape — a file is somebody else's bytes. */
export function decodePortableChamp(raw: unknown): PortableChamp | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const sheet = (v: unknown) =>
    Array.isArray(v) && v.every((x) => typeof x === "number") ? (v as number[]) : null;
  const relic = o.relic as Partial<WornRelic> | null | undefined;
  const alt = o.alt as Record<string, unknown> | null | undefined;
  return {
    level: num(o.level),
    grade: num(o.grade),
    ascension: num(o.ascension),
    empower: num(o.empower),
    blessingGrade: num(o.blessingGrade),
    rarityId: num(o.rarityId),
    blessingId: num(o.blessingId),
    base: sheet(o.base),
    totalBonus: sheet(o.totalBonus),
    artifactsBonus: sheet(o.artifactsBonus),
    masteriesBonus: sheet(o.masteriesBonus),
    masteryIds: sheet(o.masteryIds) ?? [],
    relic:
      relic && typeof relic.typeId === "number"
        ? {
            typeId: relic.typeId,
            level: num(relic.level),
            rank: typeof relic.rank === "string" ? relic.rank : null,
          }
        : null,
    ignoreDefOther: num(o.ignoreDefOther),
    wornSets: Array.isArray(o.wornSets)
      ? o.wornSets.flatMap((p: unknown) =>
          Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number"
            ? [[p[0], p[1]] as [number, number]]
            : [],
        )
      : [],
    skills: Array.isArray(o.skills)
      ? o.skills.flatMap((s: { typeId?: unknown; level?: unknown } | null) =>
          typeof s?.typeId === "number" ? [{ typeId: s.typeId, level: num(s.level) }] : [],
        )
      : [],
    alt:
      alt && typeof alt === "object"
        ? {
            base: sheet(alt.base),
            totalBonus: sheet(alt.totalBonus),
            artifactsBonus: sheet(alt.artifactsBonus),
          }
        : null,
  };
}

/** A member not on this account AS A CHAMPION, where her file said enough:
 *  the one shape every card, hover and optimizer tab already draws. She wears
 *  nothing here and has the placeholder id — nothing may be asked of the game
 *  or the store about her (`isAbsentId`). */
export function absentChampion(
  heroId: number,
  team: Pick<Team, "absent"> | null,
): UiChampion | null {
  const gone = team?.absent[String(heroId)];
  if (!gone?.champ) return null;
  return {
    ...gone.champ,
    id: heroId,
    typeId: gone.typeId,
    xp: 0,
    marker: 0,
    locked: false,
    inStorage: false,
    inReserve: false,
    equipped: {},
  };
}

/** A placeholder id of a member not on this account (`Team.absent`). */
export function isAbsentId(heroId: number): boolean {
  return heroId < 0;
}

/** A user-made grouping of teams — a heading in the rail and in every team
 *  dropdown. Nothing but a name and an identity: which teams are in it is
 *  the TEAMS' answer (`Team.group`), so a team can never be in two, and a
 *  group that goes away cannot take its teams with it. */
export type TeamGroup = {
  id: string;
  name: string;
};

export type Teams = {
  /** Team ids in display order. Creation order until a team is DRAGGED —
   *  the rail writes this list, so it is the user's arrangement from then
   *  on, and stable across renames either way. */
  order: string[];
  teams: Record<string, Team>;
  /** The user's groups, in the order their headings show. Empty is the
   *  ordinary state: with no groups the rail draws no headings at all,
   *  which is what an account that never made one should look like. */
  groups: TeamGroup[];
  /** The headings folded shut in the rail: group
   *  ids, the built-ins' included. Kept with the groups' order, so a rail
   *  opens the way it was left. */
  folded: string[];
  /** The Grim Forest's champion ROLES: the account's
   *  own, shared by every Grim Forest leg of every routine, and offered by
   *  the champion filters. Kept beside the deck teams they describe. */
  forest: ForestRoles;
};

/** One Grim Forest role: its champions, owned
 *  roster ids, most wanted first — a champion may be in any number of
 *  roles. `name` null = a starting role, named by the catalog
 *  (`DEFAULT_FOREST_ROLES`), so it reads in the user's language until
 *  renamed. */
export type ForestRole = { id: string; name: string | null; champs: number[] };

/** The account's roles, in the order they are listed. */
export type ForestRoles = { roles: ForestRole[] };

/** The roles a fresh account starts with: damage
 *  dealer, debuffer, reviver — each removable, more addable. */
export const DEFAULT_FOREST_ROLES: readonly string[] = ["dd", "debuffer", "reviver"];

/** What a starting role is called. */
const FOREST_ROLE_NAME: Record<string, I18nKey> = {
  dd: "forestRole.dd",
  debuffer: "forestRole.debuffer",
  reviver: "forestRole.reviver",
};

/** A role's name: the user's, else the catalog's for a starting role. */
export function forestRoleName(t: TranslateFn, r: ForestRole): string {
  const key = FOREST_ROLE_NAME[r.id];
  return r.name ?? (key ? t(key) : "");
}

/** Who the Grim Forest filters see: each difficulty's deck (the deck teams,
 *  `followsDeck`) by owned roster id, and the roles. */
export type ForestFilter = { decks: Record<string, ReadonlySet<number>>; roles: ForestRoles };

export function forestFilterOf(teams: Teams | null | undefined): ForestFilter {
  const decks: Record<string, Set<number>> = {};
  for (const id of teams?.order ?? []) {
    const team = teams!.teams[id];
    if (team?.followsDeck) decks[team.followsDeck] = new Set(team.order);
  }
  return { decks, roles: teams?.forest ?? { roles: [] } };
}

export function defaultForestRoles(): ForestRoles {
  return { roles: DEFAULT_FOREST_ROLES.map((id) => ({ id, name: null, champs: [] })) };
}

/** The stored roles in their live shape: a role needs an id, once; its
 *  champions are whole numbers, each once. Absent = the starting roles. */
export function decodeForestRoles(raw: unknown): ForestRoles {
  if (raw == null || typeof raw !== "object") return defaultForestRoles();
  const r = raw as { roles?: unknown };
  const roles: ForestRole[] = [];
  for (const x of Array.isArray(r.roles) ? r.roles : []) {
    const o = (x ?? {}) as { id?: unknown; name?: unknown; champs?: unknown };
    if (typeof o.id !== "string" || o.id === "" || roles.some((y) => y.id === o.id)) continue;
    const champs = Array.isArray(o.champs)
      ? [...new Set(o.champs.filter((c): c is number => Number.isInteger(c)))]
      : [];
    roles.push({
      id: o.id,
      name: typeof o.name === "string" && o.name !== "" ? o.name : null,
      champs,
    });
  }
  return { roles };
}

export function defaultTeams(): Teams {
  return { order: [], teams: {}, groups: [], folded: [], forest: defaultForestRoles() };
}

/** HOW MANY CHAMPIONS MAKE A TEAM. One is single-champion mode: her run is
 *  a `single` queue entry, the Team setup tab is about things several
 *  champions share, and a one-chip member bar only repeats the name in the
 *  header above it. The threshold was spelled as a bare `> 1` at half a
 *  dozen call sites and drifted to `> 0` at one of them, which is how a
 *  one-member "team" reached the Teams page. It is
 *  ONE number now, so the question is asked once. */
export const TEAM_MIN_MEMBERS = 2;

/** A plan narrowed below a team ENDS as one: no
 *  member rows, so a lone champion runs on her OWN document, and none of
 *  the shared halves — she has nobody to share an enemy, a context or a
 *  pool with. A one-member draft left standing made her a "member" of it:
 *  the Gear pool, Enemy and Aura cards wore the team link and ran on the
 *  draft's copies instead of hers. Mutates `p`. */
export function endTeamIfSolo(p: TeamPlan): void {
  if (p.members.length >= TEAM_MIN_MEMBERS) return;
  p.members = [];
  p.enemy = null;
  p.enemyEffects = [];
  p.enemyCounts = enemyCountsOf(defaultCounts());
  p.context = null;
  p.pool = null;
}

/** A fresh team, the way every surface makes one — the Teams page's
 *  "+ New team", a team's linked team, the champion table's save, the
 *  Optimizer's stored draft. The accent is seeded from the tag palette by
 *  the team's position, so neighbours differ; `unnamed` is the Optimizer's
 *  draft flag and nothing else sets it. */
export function newTeam(
  name: string,
  teams: Teams,
  opts: {
    unnamed?: boolean;
    plan?: TeamPlan | null;
    group?: string | null;
    /** Where it fights, when the maker already knows — a team seeded from a
     *  past battle is born aimed at that battle's place.
     *  Everything else starts at Nowhere and picks one. */
    place?: FightPlace | null;
  } = {},
): Team {
  return {
    name,
    color: DEFAULT_TAG_COLORS[teams.order.length % DEFAULT_TAG_COLORS.length],
    unnamed: opts.unnamed ?? false,
    entries: {},
    plan: opts.plan ?? null,
    // A team made from inside a group lands in it; everything else starts
    // ungrouped, which is where a user who has never made a group is.
    group: opts.group ?? null,
    order: [],
    battle: { ...newTeamBattle(), place: teamPlaceOf(opts.place ?? null) },
    // Never born locked — locking is something a user does to a team they
    // have settled on, so every maker (New team, a draft, a clone, an
    // import) hands back something editable.
    locked: false,
    absent: {},
  };
}

/** THE lock question, asked once. Every surface that would change what a
 *  team IS asks this rather than reading `locked` itself, so the answer
 *  cannot drift between the Teams page, the Optimizer and the queue.
 *
 *  A team that does not exist (a stale id) is not editable either — the
 *  callers that ask about "the shown team" get one answer for both cases. */
export function teamEditable(team: Team | null | undefined): boolean {
  return team != null && !team.locked;
}

/** THE naming write: a name given anywhere — the Optimizer's pencil, the
 *  Teams page's rename — is a promise, so it clears `unnamed` for good. */
export function withTeamName(team: Team, name: string, color: string = team.color): Team {
  return { ...team, name, color, unnamed: false };
}

/** The teams' ids in two halves, NAMED first and the unnamed after — the
 *  one order every list of teams keeps. `ids` narrows it (a rail search);
 *  the order within a half is `teams.order`, creation order. */
export function splitTeamIds(
  teams: Teams,
  ids: readonly string[] = teams.order,
): { named: string[]; unnamed: string[] } {
  const named: string[] = [];
  const unnamed: string[] = [];
  for (const id of ids) (teams.teams[id]?.unnamed === true ? unnamed : named).push(id);
  return { named, unnamed };
}

/** Every team in the order the Teams page's rail draws them — each group,
 *  then Ungrouped, then the unnamed drafts (`groupTeamIds`). EVERY list of
 *  teams reads this order, never `teams.order`,
 *  which is only storage order. `ids` narrows it (a filter box's). */
export function orderedTeamIds(teams: Teams, ids?: readonly string[]): string[] {
  return groupTeamIds(teams, ids ? { ids } : {}).flatMap((g) => g.ids);
}

/** The id the built-in groups answer to where a group id is expected. Not
 *  `TeamGroup`s: they cannot be renamed, deleted or reordered, and nothing
 *  is ever FILED into them — a team lands in one by what it IS (named or
 *  not, sectioned or not). They exist so one grouping call can describe the
 *  whole rail. */
export const UNGROUPED_GROUP = "__ungrouped";
export const UNNAMED_GROUP = "__unnamed";

/** One heading and the teams under it. `id` is a group id, or one of the
 *  two built-ins above; `builtin` is what tells a renderer whether the
 *  heading carries edit verbs. */
export type TeamGroupView = {
  id: string;
  /** Null for the built-ins — their words are the CATALOG's, chosen by the
   *  renderer, because a model must not carry user-visible text (SSOT #3). */
  name: string | null;
  builtin: boolean;
  ids: string[];
};

/**
 * THE grouping every list of teams draws — the rail and every dropdown, so
 * a group a user made is the same shape wherever teams are listed.
 *
 * The order is: each group in `teams.groups`, then Ungrouped, then the
 * unnamed drafts. `ids` narrows it (a rail search), and within a group the
 * order is `teams.order` — the user's arrangement.
 *
 * EMPTY GROUPS ARE DROPPED, with one exception the caller asks for: the rail
 * keeps an empty group visible (it is a drop target, and a group you just
 * made must not vanish before you can put anything in it), while a dropdown
 * has nothing to show for one and leaves it out.
 */
export function groupTeamIds(
  teams: Teams,
  opts: { ids?: readonly string[]; keepEmpty?: boolean } = {},
): TeamGroupView[] {
  const ids = opts.ids ?? teams.order;
  const { named, unnamed } = splitTeamIds(teams, ids);
  const known = new Set(teams.groups.map((sec) => sec.id));
  const groups: TeamGroupView[] = teams.groups.map((sec) => ({
    id: sec.id,
    name: sec.name,
    builtin: false,
    // A team's `group` is only honoured while a group answers for it, so
    // a deleted group reads as "ungrouped" without a migration pass.
    ids: named.filter((id) => {
      const sid = teams.teams[id]?.group;
      return sid != null && known.has(sid) && sid === sec.id;
    }),
  }));
  const ungrouped = named.filter((id) => {
    const sid = teams.teams[id]?.group;
    return sid == null || !known.has(sid);
  });
  groups.push({ id: UNGROUPED_GROUP, name: null, builtin: true, ids: ungrouped });
  groups.push({ id: UNNAMED_GROUP, name: null, builtin: true, ids: unnamed });
  return opts.keepEmpty
    ? groups.filter((g) => g.builtin === false || g.ids.length > 0)
    : groups.filter((g) => g.ids.length > 0);
}

/**
 * The team a list of teams shows FIRST — the one at the top of the rail.
 *
 * Not `teams.order[0]`: that is storage order, and the rail draws the
 * GROUPED order (each group, then Ungrouped, then the unnamed drafts). With
 * any group made, or a first stored team that is an unnamed draft, the two
 * disagree — and the Teams page opened on a team that was not the one at the
 * top. Anything defaulting to "the first team"
 * asks this, so the answer cannot drift from what is drawn.
 */
export function firstTeamId(teams: Teams): string | null {
  for (const g of groupTeamIds(teams)) if (g.ids.length > 0) return g.ids[0];
  return null;
}

/** One row of a team DROPDOWN: a heading, or a team. Menus render rows
 *  rather than nesting, because MUI's `Menu` wants a flat child list — and
 *  because every team dropdown then reads from ONE description of what the
 *  list looks like, instead of each re-deciding. */
export type TeamMenuRow =
  { kind: "head"; key: string; groupId: string } | { kind: "team"; id: string };

/**
 * The rows every team dropdown draws — the Optimizer's subject picker, the
 * champion table's "save to team", the pool-protect chips.
 *
 * Headings appear only when the user has made a group: with none, this is
 * the flat named-then-unnamed list it has always been. Empty groups are
 * left out — a dropdown has nothing to show for one (the rail keeps them, as
 * drop targets).
 *
 * The heading's WORDS are not here: a group's name is the user's, but the
 * two built-ins are catalog text, and a model that returned those would be
 * carrying user-visible strings (SSOT #3). `groupId` is what the caller
 * translates — `UNGROUPED_GROUP`, `UNNAMED_GROUP`, or a real group
 * whose name it reads off `teams.groups`.
 */
export function teamMenuRows(teams: Teams, ids?: readonly string[]): TeamMenuRow[] {
  // NARROWED through `groupTeamIds`, never by dropping rows afterwards: a
  // group whose every team was filtered out must lose its heading too, and
  // that is exactly what passing the surviving ids down does.
  const groups = groupTeamIds(teams, ids ? { ids } : {});
  const headed = hasTeamSections(teams);
  const rows: TeamMenuRow[] = [];
  for (const g of groups) {
    // The unnamed tail has always had its heading; the rest only get one once
    // there is a group to tell them apart from.
    if (g.id === UNNAMED_GROUP || headed)
      rows.push({ kind: "head", key: `head:${g.id}`, groupId: g.id });
    for (const id of g.ids) rows.push({ kind: "team", id });
  }
  return rows;
}

/** True while nothing is filed anywhere — the state an account that never
 *  made a group is in, and the one where a list draws NO headings at all
 *  (a single unheaded run of teams is what it has always looked like). The
 *  unnamed tail keeps its own heading regardless: it has always had one. */
export function hasTeamSections(teams: Teams): boolean {
  return teams.groups.length > 0;
}

/** A fresh group. The id is generated here so every surface that makes one
 *  makes it the same way. */
export function newTeamGroup(name: string): TeamGroup {
  return { id: crypto.randomUUID(), name };
}

/** Files a team under a group (null = ungrouped) and PLACES it: `before`
 *  is the id it lands ahead of, or null for the end of that group. One call,
 *  because a drag answers both questions at once and doing them separately
 *  let the two disagree. */
export function moveTeamTo(
  teams: Teams,
  id: string,
  group: string | null,
  before: string | null,
): Teams {
  const team = teams.teams[id];
  if (!team) return teams;
  // A LOCKED team still moves: the lock is about
  // what the team IS — members, gear, plan — and where it sits in the rail
  // is the user's filing, not the team. Its name is the same kind of label.
  // Filing an UNNAMED draft is a promise too: it
  // keeps the label it was born with as its name and stops expiring.
  const named = team.unnamed ? withTeamName(team, team.name) : team;
  const order = teams.order.filter((x) => x !== id);
  const at = before == null ? -1 : order.indexOf(before);
  if (at < 0) order.push(id);
  else order.splice(at, 0, id);
  return {
    ...teams,
    order,
    teams: { ...teams.teams, [id]: { ...named, group } },
  };
}

/** Adds a group. It goes at the END, where a new heading is looked for. */
export function addTeamGroup(teams: Teams, name: string): Teams {
  return { ...teams, groups: [...teams.groups, newTeamGroup(name)] };
}

/** Renames one. A group IS its name — nothing else about it can change. */
export function renameTeamGroup(teams: Teams, id: string, name: string): Teams {
  return {
    ...teams,
    groups: teams.groups.map((sec) => (sec.id === id ? { ...sec, name } : sec)),
  };
}

/** Removes a group. The teams in it are KEPT and fall back to ungrouped —
 *  their `group` is cleared here rather than left dangling, so a backup
 *  written now says plainly where they are. */
export function deleteTeamGroup(teams: Teams, id: string): Teams {
  const next: Record<string, Team> = {};
  for (const [tid, team] of Object.entries(teams.teams))
    next[tid] = team.group === id ? { ...team, group: null } : team;
  return {
    ...teams,
    teams: next,
    groups: teams.groups.filter((sec) => sec.id !== id),
    folded: teams.folded.filter((f) => f !== id),
  };
}

/** Folds these headings shut, or opens them — the rail's chevron, one
 *  heading or (Ctrl/⌘) every one. */
export function foldTeamGroups(teams: Teams, ids: readonly string[], folded: boolean): Teams {
  const next = new Set(teams.folded);
  for (const id of ids) {
    if (folded) next.add(id);
    else next.delete(id);
  }
  return { ...teams, folded: [...next] };
}

/** Moves a group's HEADING to a new index — the rail's drag of a heading. */
export function moveTeamGroup(teams: Teams, id: string, to: number): Teams {
  const at = teams.groups.findIndex((sec) => sec.id === id);
  if (at < 0) return teams;
  const groups = [...teams.groups];
  const [moved] = groups.splice(at, 1);
  groups.splice(Math.max(0, Math.min(groups.length, to)), 0, moved);
  return { ...teams, groups };
}

/** Drops unnamed teams nothing is using beyond the newest `keep` of them —
 *  run when the Optimizer stores a new one, so the Teams page never fills
 *  with drafts (keep 10 by default, 0 allowed).
 *  `used` answers for the ones that must stay whatever their age: the
 *  Optimizer's subject, a team with a queue entry, one a team wears.
 *  Named teams are never touched, and neither is a LOCKED one — a draft the
 *  user locked is a statement that it must still be here later, the same
 *  statement the Teams page's delete honours. `order` is creation order, so
 *  "newest" is the tail. Returns the same object when nothing goes. */
export function sweepUnnamedTeams(
  teams: Teams,
  keep: number,
  used: (id: string) => boolean,
): Teams {
  const idle = teams.order.filter(
    (id) => teams.teams[id]?.unnamed === true && teamEditable(teams.teams[id]) && !used(id),
  );
  const excess = idle.length - Math.max(0, keep);
  if (excess <= 0) return teams;
  const gone = new Set(idle.slice(0, excess));
  const next: Record<string, Team> = {};
  for (const [id, team] of Object.entries(teams.teams)) if (!gone.has(id)) next[id] = team;
  return { ...teams, order: teams.order.filter((id) => !gone.has(id)), teams: next };
}

/** The label of an UNNAMED team — Team mode's scratch, stored as a real team
 *  the moment it is cued (the queue only reads stored teams). The fight it
 *  aims at if the plan names one — the picked stage and its champion, else
 *  the built-in target whose numbers the shared enemy states — then when it
 *  was cued; the fight first because it is what tells two of them apart in a
 *  picker. No "Unnamed" prefix: the `unnamed` flag,
 *  not the words, tells them from real teams. A #N is appended only when
 *  that label is already taken. */
export function customTeamName(
  plan: TeamPlan,
  /** The place, already as words (`placeLabel`) — the namer lives beside the
   *  place bridge, which this module cannot import. Null for Nowhere. */
  placeName: string | null,
  config: AppConfig | null | undefined,
  heroOf: (typeId: number) => HeroRow | undefined,
  teams: Teams,
  /** When it was cued, as words (`whenDate` + `whenClock`): the date voice
   *  lives in components.tsx, which this module cannot import. */
  tag: string,
): string {
  const source = plan.enemy?.source ?? null;
  const who =
    source?.t === "stage" && source.who != null
      ? (heroOf(source.who.heroTypeId)?.name ?? null)
      : null;
  const fight =
    [placeName, who].filter(Boolean).join(" · ") ||
    (source?.t === "named" ? namedEnemyById(config, source.id)?.label : null) ||
    null;
  // No "Unnamed" prefix: the fight and the time ARE
  // the name; the flag, not the words, says it was never named.
  const base = [fight, tag].filter(Boolean).join(" · ");
  const taken = new Set(Object.values(teams.teams).map((t) => t.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base} #${n}`;
    if (!taken.has(name)) return name;
  }
}

/** Shape guard for the stored teams family (frontend-owned JSON, the store's
 *  `teams` family). A GUARD against junk, not a migration: an older shape is
 *  rewritten by the store on open (`src-tauri/src/migrations.rs`). */
export function decodeTeams(raw: unknown, settingsBase?: OptimizerSettings): Teams {
  const base = defaultTeams();
  if (raw == null || typeof raw !== "object") return base;
  const g = raw as Partial<Teams>;
  const teams: Record<string, Team> = {};
  const rawTeams = g.teams != null && typeof g.teams === "object" ? g.teams : {};
  for (const [id, p] of Object.entries(rawTeams)) {
    if (p == null || typeof p !== "object") continue;
    const cand = p as Partial<Team>;
    if (typeof cand.name !== "string" || cand.name === "") continue;
    const entries: Record<string, TeamGearEntry> = {};
    const rawEntries = cand.entries != null && typeof cand.entries === "object" ? cand.entries : {};
    for (const [heroId, e] of Object.entries(rawEntries)) {
      if (e == null || typeof e !== "object") continue;
      const entry = e as Partial<TeamGearEntry>;
      const gear: Record<string, number> = {};
      const rawGear = entry.gear != null && typeof entry.gear === "object" ? entry.gear : {};
      for (const [slot, pieceId] of Object.entries(rawGear)) {
        if (typeof pieceId === "number" && pieceId > 0) gear[slot] = pieceId;
      }
      const target = decodePortableChamp(entry.target);
      const pieces = decodeSavedPieces(entry.pieces, gear);
      entries[heroId] = {
        savedAt: typeof entry.savedAt === "number" ? entry.savedAt : 0,
        gear,
        ...(target ? { target } : {}),
        ...(pieces ? { pieces } : {}),
      };
    }
    teams[id] = {
      name: cand.name,
      color:
        typeof cand.color === "string" && /^#[0-9a-fA-F]{6}$/.test(cand.color)
          ? cand.color
          : DEFAULT_TAG_COLORS[Object.keys(teams).length % DEFAULT_TAG_COLORS.length],
      unnamed: cand.unnamed === true,
      entries,
      plan: decodeTeamPlan(cand.plan, settingsBase),
      group: typeof cand.group === "string" && cand.group !== "" ? cand.group : null,
      order: decodeOrder(cand.order, entries),
      battle: normalizeTeamBattle(cand.battle),
      // Absent on every team stored before the lock existed, and absent
      // reads as unlocked — which is what those teams are. No migration
      // step: nothing was renamed or retired.
      locked: cand.locked === true,
      absent: decodeAbsent(cand.absent, entries),
      ...(typeof cand.followsDeck === "string" ? { followsDeck: cand.followsDeck } : {}),
      ...teamNoteField(cand.note),
    };
  }
  // Order carries only ids that exist; ids the order forgot go on the end.
  const order = Array.isArray(g.order)
    ? g.order.filter((id): id is string => typeof id === "string" && id in teams)
    : [];
  for (const id of Object.keys(teams)) if (!order.includes(id)) order.push(id);
  // The user's groups. A malformed one is dropped rather than repaired: a
  // group is a name and an id, so there is nothing left to keep without
  // them — and the teams that pointed at it read as ungrouped, which
  // `groupTeamIds` answers without needing a migration.
  const groups: TeamGroup[] = [];
  const seen = new Set<string>();
  if (Array.isArray(g.groups)) {
    for (const raw of g.groups) {
      if (raw == null || typeof raw !== "object") continue;
      const sec = raw as Partial<TeamGroup>;
      if (typeof sec.id !== "string" || sec.id === "") continue;
      if (typeof sec.name !== "string" || sec.name === "") continue;
      if (seen.has(sec.id)) continue;
      seen.add(sec.id);
      groups.push({ id: sec.id, name: sec.name });
    }
  }
  // Only headings that still exist stay folded.
  const heads = new Set([...seen, UNGROUPED_GROUP, UNNAMED_GROUP]);
  const folded = Array.isArray(g.folded)
    ? [...new Set(g.folded.filter((id): id is string => typeof id === "string" && heads.has(id)))]
    : [];
  return { order, teams, groups, folded, forest: decodeForestRoles(g.forest) };
}

/** The stored piece snapshots, held to the shape — only for pieces the entry
 *  still saves; one that will not read is dropped (it then counts only
 *  while it exists, as before snapshots). */
function decodeSavedPieces(
  raw: unknown,
  gear: Record<string, number>,
): Record<string, SavedPiece> | undefined {
  if (raw == null || typeof raw !== "object") return undefined;
  const out: Record<string, SavedPiece> = {};
  const saved = new Set(Object.values(gear).map(String));
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!saved.has(id) || v == null || typeof v !== "object") continue;
    const p = v as Record<string, unknown>;
    if (!Array.isArray(p.lines) || !Array.isArray(p.anomalous)) continue;
    const lines = (p.lines as Partial<UiStatLine>[]).filter(
      (l): l is UiStatLine =>
        l != null &&
        typeof l.stat === "number" &&
        typeof l.flat === "boolean" &&
        typeof l.value === "number",
    );
    const anomalous = (p.anomalous as Partial<UiAnomLine>[]).filter(
      (l): l is UiAnomLine =>
        l != null && typeof l.axis === "number" && typeof l.value === "number",
    );
    out[id] = {
      slot: num(p.slot),
      set: num(p.set),
      rank: num(p.rank),
      rarity: num(p.rarity),
      level: num(p.level),
      ascendLevel: num(p.ascendLevel),
      requiredFaction: num(p.requiredFaction),
      mainKey: typeof p.mainKey === "string" ? p.mainKey : null,
      lines,
      anomalous,
      reworked: p.reworked === true,
    };
  }
  return Object.keys(out).length ? out : undefined;
}

/** Only a placeholder id the team still holds an entry for names anybody. */
function decodeAbsent(
  raw: unknown,
  entries: Record<string, TeamGearEntry>,
): Record<string, AbsentMember> {
  const out: Record<string, AbsentMember> = {};
  if (raw == null || typeof raw !== "object") return out;
  for (const [key, v] of Object.entries(raw as Record<string, Partial<AbsentMember> | null>)) {
    if (!(key in entries) || !isAbsentId(Number(key)) || typeof v?.typeId !== "number") continue;
    out[key] = {
      typeId: v.typeId,
      name: typeof v.name === "string" ? v.name : "",
      champ: decodePortableChamp(v.champ),
    };
  }
  return out;
}

/** The stored field order, kept to members that exist, with every member
 *  the list forgot appended (a team saved before `order` existed reads in
 *  roster-id order: an object lists its integer keys ascending, not in the
 *  order they were written). */
function decodeOrder(raw: unknown, entries: Record<string, TeamGearEntry>): number[] {
  const order = Array.isArray(raw)
    ? raw.filter((id): id is number => typeof id === "number" && String(id) in entries)
    : [];
  const seen = new Set(order);
  for (const key of Object.keys(entries)) {
    const id = Number(key);
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  return order;
}

/** Tolerant decode of one team's stored plan (absent on every team saved
 *  before Team mode existed — that reads as "no plan yet").
 *
 *  `settingsBase` is the SEEDED base every settings decode must be given
 *  (`defaultSettingsFor(config)`) — a member's stored copy goes
 *  through `mergeSettings` exactly like a champion's own document, or the two
 *  would disagree about every field neither of them states. See
 *  `mergeSettings`. */
export function decodeTeamPlan(raw: unknown, settingsBase?: OptimizerSettings): TeamPlan | null {
  if (raw == null || typeof raw !== "object") return null;
  const p = raw as Partial<TeamPlan>;
  const fresh = defaultTeamPlan();
  const members: TeamMemberPlan[] = Array.isArray(p.members)
    ? p.members.flatMap((m) => {
        const cand = (m ?? {}) as Partial<TeamMemberPlan>;
        if (typeof cand.heroId !== "number") return [];
        return [
          {
            heroId: cand.heroId,
            presetId: typeof cand.presetId === "string" ? cand.presetId : null,
            // Through the SAME decoder a champion's own document uses, so a
            // team's copy cannot drift from hers in what it accepts. Null
            // stays null: a plan stored before the team held settings has
            // nothing to decode, and seeding it here would write the FACTORY
            // setup over the champion's own — the page seeds it from her
            // document on first read instead.
            settings:
              cand.settings == null
                ? null
                : mergeSettings(cand.settings, settingsBase ?? defaultSettings()),
            // Linked unless the stored member says otherwise — the shared
            // scenario is the reason a team holds one.
            linkedAura: cand.linkedAura !== false,
            linkedEnemy: cand.linkedEnemy !== false,
            linkedPool: cand.linkedPool !== false,
          },
        ];
      })
    : [];
  const base = settingsBase ?? defaultSettings();
  const plan: TeamPlan = {
    members,
    // Gaps in a stored plan's enemy are filled from the UNAIMED shape, never
    // from a shipped target: completing a half-written fight must not invent
    // numbers (an `ignoreDef` the plan never stated would go straight into the
    // scored settings via `teamMode`/`queue`).
    enemy:
      p.enemy != null && typeof p.enemy === "object"
        ? sharedEnemyOf({
            ...UNAIMED_ENEMY,
            ...p.enemy,
            source: normalizeEnemySource((p.enemy as Partial<SharedEnemy>).source),
          })
        : null,
    enemyEffects: normalizeEffectPicks(p.enemyEffects),
    enemyCounts: enemyCountsOf(normalizeCounts(p.enemyCounts)),
    context:
      p.context != null && typeof p.context === "object" ? normalizeContext(p.context) : null,
    // Through the one settings decoder, like a member's copy, then the
    // Upgrades flags taken back off.
    pool:
      p.pool != null && typeof p.pool === "object"
        ? sharedPoolOf(mergeSettings({ pool: p.pool }, base).pool)
        : null,
    reserveTop:
      typeof p.reserveTop === "number" && Number.isFinite(p.reserveTop)
        ? Math.max(1, Math.round(p.reserveTop))
        : fresh.reserveTop,
    autoEquip: p.autoEquip === true,
    tagId: typeof p.tagId === "number" ? p.tagId : null,
    autoTagOn: p.autoTagOn === true,
    refreshSnapshot: p.refreshSnapshot === true,
  };
  // A plan stored before the team shared a pool takes its first
  // member's, so its linked members keep running on the pool they had.
  seedSharedPool(plan);
  return plan;
}

/** A fresh snapshot of what the champion wears right now. */
export function snapshotGear(champ: UiChampion): TeamGearEntry {
  const gear: Record<string, number> = {};
  for (const [slot, id] of Object.entries(champ.equipped)) if (id > 0) gear[slot] = id;
  return { savedAt: Date.now(), gear };
}

/** RECORD what a set of champions is wearing as the team's saved gear — the
 *  one door for "these pieces are the team's gear now".
 *
 *  `landed` is heroId → the piece ids she ends up wearing; each becomes her
 *  snapshot, keyed by the piece's own slot. A member the caller does not name
 *  keeps the snapshot she has. A LOCKED team is refused (returns `null`):
 *  its saved gear is exactly what the lock protects, so this is the same
 *  guard the Teams page's Update wears, from the other side.
 *
 *  Every caller reads the account FRESH at press time and hands the result to
 *  `saveTeams` — the equip dialog can sit open across a whole walk. */
export function withRecordedGear(
  teams: Teams,
  teamId: string,
  landed: ReadonlyMap<number, readonly number[]>,
  pieceById: Map<number, UiPiece>,
): Teams | null {
  const current = teams.teams[teamId];
  if (!teamEditable(current)) return null;
  const entries = { ...current.entries };
  for (const [heroId, pieceIds] of landed) {
    const gear: Record<string, number> = {};
    for (const id of pieceIds) {
      const piece = pieceById.get(id);
      if (piece) gear[String(piece.slot)] = id;
    }
    entries[String(heroId)] = { savedAt: Date.now(), gear };
  }
  return { ...teams, teams: { ...teams.teams, [teamId]: { ...current, entries } } };
}

/** Whether `team` already records exactly `gear` (roster id → piece ids) for
 *  every member it names — "Save to team" would write nothing new, so the
 *  press is dimmed and reads "Saved". Order and slots
 *  do not matter: a piece has one slot. An empty `gear` holds nothing. */
export function teamHoldsGear(
  team: Team | null | undefined,
  gear: ReadonlyMap<number, readonly number[]>,
): boolean {
  if (!team || gear.size === 0) return false;
  for (const [heroId, ids] of gear) {
    const saved = new Set(
      Object.values(team.entries[String(heroId)]?.gear ?? {}).filter((id) => id > 0),
    );
    const want = new Set(ids.filter((id) => id > 0));
    if (saved.size !== want.size || [...want].some((id) => !saved.has(id))) return false;
  }
  return true;
}

/** A NEW TEAM OUT OF A SQUAD — the one builder behind every "Save as team"
 *  and "New team" (the Teams page, the Battle screen's rows, the Optimizer's
 *  rows), so what such a team is born with cannot differ by which screen
 *  made it.
 *
 *  `gear` is laid OVER the fresh snapshots `withTeamMembers` takes, and only
 *  for members the team actually took — never instead of them. `order` is
 *  decoded against `entries` (`decodeOrder`), so a member without an entry is
 *  a member the next load drops: replacing the snapshots with a capture's
 *  gear map — empty for the live squad, partial whenever one ally wore
 *  nothing — saved a team that came back with champions missing. */
export function teamFromSquad(
  name: string,
  teams: Teams,
  champById: Map<number, UiChampion>,
  squad: {
    members: readonly number[];
    place?: FightPlace | null;
    group?: string | null;
    /** Gear the team is born WEARING, by roster id — a past battle's build. */
    gear?: Record<string, TeamGearEntry>;
  },
): Team {
  let team = newTeam(name, teams, { group: squad.group, place: squad.place });
  if (squad.members.length) team = withTeamMembers(team, squad.members, champById);
  const worn = Object.entries(squad.gear ?? {}).filter(([heroId]) => heroId in team.entries);
  if (worn.length) team = { ...team, entries: { ...team.entries, ...Object.fromEntries(worn) } };
  return team;
}

/** `teams` with one more team, at the end of the list. */
export function teamsWithNew(teams: Teams, id: string, team: Team): Teams {
  return { ...teams, order: [...teams.order, id], teams: { ...teams.teams, [id]: team } };
}

/** A copy of team `src` under `id`, right after it — what the Teams page's
 *  Clone and `teams.clone` both make. `name` is the caller's (`copyName`).
 *  A copy is something to work on: duplicating a reserving team is usually
 *  HOW you get an editable one, so the copy is unlocked. */
export function teamsWithClone(teams: Teams, src: string, id: string, name: string): Teams {
  const at = teams.order.indexOf(src);
  return {
    ...teams,
    order: [...teams.order.slice(0, at + 1), id, ...teams.order.slice(at + 1)],
    teams: {
      ...teams.teams,
      // A copy follows no deck: one deck, one team that keeps in step with it.
      [id]: {
        ...structuredClone(teams.teams[src]),
        name,
        unnamed: false,
        locked: false,
        followsDeck: undefined,
      },
    },
  };
}

/** THE membership write: the team's members become exactly `ids`, in BOTH
 *  halves of the team at once — the gear snapshot the Teams page shows and
 *  the plan the optimizer runs (a team edited or born
 *  on the Optimizer must show up on the Teams page as that team, the moment
 *  it is cued — not as an empty shell that fills in one member per finished
 *  run, and not as two lists that disagree about who is in it).
 *
 *  A member the snapshot never met is frozen as she stands now — the same
 *  seed the Teams page's own Add takes — and her run's winner replaces that
 *  when the plan says so (`refreshSnapshot`). A snapshot already there is
 *  KEPT: membership is not a reason to rewrite recorded gear; `refresh`
 *  names the members whose snapshot is deliberately retaken. A champion the
 *  plan drops loses her snapshot, and a plan-less team stays plan-less — it
 *  materializes from the snapshot the first time Team mode meets it. A
 *  member who has left the account keeps her (unrestorable) snapshot; only
 *  a new one needs a champion to freeze.
 *
 *  `ranked` makes `ids` the order too — the field order and the plan's
 *  (`planMembersFor`); otherwise both keep their arrangement for everyone
 *  who stays. */
export function withTeamMembers(
  team: Team,
  ids: readonly number[],
  champById: Map<number, UiChampion>,
  { refresh = [], ranked = false }: { refresh?: readonly number[]; ranked?: boolean } = {},
): Team {
  const retake = new Set(refresh);
  const entries: Record<string, TeamGearEntry> = {};
  for (const id of ids) {
    const key = String(id);
    const had = team.entries[key];
    if (had && !retake.has(id)) {
      entries[key] = had;
      continue;
    }
    const champ = champById.get(id);
    if (champ) entries[key] = snapshotGear(champ);
    else if (had) entries[key] = had;
  }
  const plan = team.plan && {
    ...team.plan,
    members: planMembersFor(team.plan.members, ids, ranked),
  };
  // The field order keeps its arrangement (unless ranked); newcomers join at
  // the end, and a member whose entry did not survive (never on the account)
  // leaves it.
  // `entries` holds only ids asked for, so it alone says who stays.
  const fielded = [...new Set(ids)].filter((id) => String(id) in entries);
  const had = new Set(team.order);
  const order = ranked
    ? fielded
    : [
        ...team.order.filter((id) => String(id) in entries),
        ...fielded.filter((id) => !had.has(id)),
      ];
  const absent = Object.fromEntries(Object.entries(team.absent).filter(([key]) => key in entries));
  return { ...team, entries, plan, order, absent };
}

/** A member NOT ON THIS ACCOUNT as a FACE, for a strip of the team's members
 *  (`FaceStrip`): the champion her file carried draws as any roster row; an
 *  older file names only her kind, and the shipped art alone stands for her.
 *  Null for anyone else — an owned member is the host's to resolve, and one
 *  who left the account is the strip's ghost. */
export function absentFaceOf(
  team: Pick<Team, "absent"> | null | undefined,
  heroId: number,
  heroOf: (typeId: number) => HeroRow | undefined,
): RosterChamp | { typeId: number; name: string | null } | null {
  const gone = team?.absent[String(heroId)];
  if (!gone) return null;
  const named = absentNameOf(gone, heroOf);
  const fake = absentChampion(heroId, team ?? null);
  if (!fake) return { typeId: gone.typeId, name: named };
  const row = rosterRowOf(fake, heroOf);
  return { ...row, name: named ?? row.name };
}

/** A member not on this account, by name: the file's own first — it is what
 *  she was called where she came from — else the corpus's reading of her
 *  KIND. Never her placeholder id; null when neither knows her. */
function absentNameOf(
  gone: Team["absent"][string],
  heroOf: (typeId: number) => HeroRow | undefined,
): string | null {
  return gone.name || heroOf(gone.typeId)?.name || heroOf(baseTypeId(gone.typeId))?.name || null;
}

/** WHAT A TEAM MEMBER IS CALLED, spelled ONCE for every surface that names
 *  one — a card heading, a face's hover, the Replace dialog's title. A member
 *  not on this account is named as HER FILE said it (`absentNameOf`); an
 *  owned member is `champDisplayName` as always. */
export function teamMemberName(
  team: Pick<Team, "absent"> | null | undefined,
  heroId: number,
  champ: UiChampion | undefined,
  heroOf: (typeId: number) => HeroRow | undefined,
  t: TranslateFn,
): string {
  const away = team?.absent[String(heroId)];
  if (away) return absentNameOf(away, heroOf) ?? t("champion.unknownKind");
  return champDisplayName(champ, heroOf, t);
}

/** The PLAN half of `replaceTeamMember` — all there is to replace in the
 *  Optimizer's draft, which is a plan with no team behind it. */
export function withPlanMemberReplaced(plan: TeamPlan, from: number, to: number): TeamPlan {
  if (plan.members.some((m) => m.heroId === to)) return plan;
  return {
    ...plan,
    members: plan.members.map((m) => {
      // A relation names the PLACE (F16): whoever takes it takes every
      // relation that named the champion leaving it, on the other members'
      // side too.
      const renamed = withRelationMate(m.settings, from, to);
      if (m.heroId !== from) return renamed === m.settings ? m : { ...m, settings: renamed };
      const settings = renamed && structuredClone(renamed);
      if (settings) {
        settings.damage.skillTypeId = null;
        settings.damage.effects = {};
        settings.form = 1;
      }
      return { ...m, heroId: to, settings };
    }),
  };
}

/** `settings` with every listed team-mate passed through `map`; a null
 *  answer leaves that one out, and a list left empty takes the relation off.
 *  `"all"` stays `"all"`. A team file names a team-mate by her index among
 *  the file's members, never by a roster id (`portableOptimizer` writes
 *  that, `importedTeam` reads it back). */
export function withRelationMates(
  settings: OptimizerSettings,
  map: (mate: number) => number | null,
): OptimizerSettings {
  const swap = (r: StatRelation | null): StatRelation | null => {
    if (!r || r.mates === "all") return r;
    // A Set: two names mapped onto one (a listed team-mate who left, back
    // in the place of another) are one team-mate.
    const mates = [...new Set(r.mates.map(map).filter((m): m is number => m != null))];
    return mates.length === 0 ? null : { ...r, mates };
  };
  return {
    ...settings,
    stats: settings.stats.map((c) => ({ ...c, minRel: swap(c.minRel), maxRel: swap(c.maxRel) })),
  };
}

/** `settings` with every relation naming `from` naming `to` instead — the
 *  same object when none does. */
export function withRelationMate(
  settings: OptimizerSettings | null,
  from: number,
  to: number,
): OptimizerSettings | null {
  if (!settings?.stats.some((c) => relationNames(c.minRel, from) || relationNames(c.maxRel, from)))
    return settings;
  return withRelationMates(settings, (mate) => (mate === from ? to : mate));
}

/**
 * `to` — a champion of this account — takes `from`'s place in the team: her
 * slot in the field order, her rank in the optimizer's plan and HER OPTIMIZER
 * SETUP, so a team built on another account can be
 * rebuilt around whoever this one has. What named the old champion's own kit
 * does not carry over — the scored skill, its effect rows, the metamorph
 * form: the new champion's defaults apply. The gear snapshot is `to`'s own,
 * taken now. Unchanged when `from` is no member, or `to` already is one.
 */
export function replaceTeamMember(
  team: Team,
  from: number,
  to: number,
  champById: Map<number, UiChampion>,
): Team {
  const champ = champById.get(to);
  const ids = teamMemberIds(team);
  if (!champ || !ids.includes(from) || ids.includes(to)) return team;
  const { [String(from)]: _gone, ...entries } = team.entries;
  const { [String(from)]: _was, ...absent } = team.absent;
  const plan = team.plan && withPlanMemberReplaced(team.plan, from, to);
  return {
    ...team,
    entries: { ...entries, [String(to)]: snapshotGear(champ) },
    order: team.order.map((id) => (id === from ? to : id)),
    plan,
    absent,
  };
}

/** Every piece a team has SAVED for its members — what "the team's gear" is
 *  when it is not what they wear right now. */
export function teamSavedPieces(team: Team): Set<number> {
  return new Set(Object.values(team.entries).flatMap((e) => Object.values(e.gear)));
}

/** The pieces the sell guard holds for a team: every team's saved gear, or
 *  none with the setting off (Settings ▸ Gear lists). */
export function guardedTeamGear(
  teams: Teams,
  on: boolean = DEFAULT_GEAR_GUARD_TEAM_GEAR,
): ReadonlySet<number> {
  return new Set(on ? Object.values(teams.teams).flatMap((x) => [...teamSavedPieces(x)]) : []);
}

/** WHO IS IN A TEAM, in FIELD order: the stored field order first, then
 *  anyone only the plan or only the snapshot names. The one answer to that
 *  question — never `Object.keys(team.entries)`, whose integer keys list in
 *  ascending roster-id order. */
export function teamMemberIds(team: Team): number[] {
  return [
    ...new Set([
      ...team.order,
      ...(team.plan?.members.map((m) => m.heroId) ?? []),
      ...Object.keys(team.entries).map(Number),
    ]),
  ];
}

/** Adds `ids` to the team — and RE-FREEZES them: picking someone who is
 *  already in is "take her gear again", on every surface that adds (the
 *  Teams page's Add, the champion table's save, a team's field). */
export function addTeamMembers(
  team: Team,
  ids: readonly number[],
  champById: Map<number, UiChampion>,
): Team {
  return withTeamMembers(team, [...new Set([...teamMemberIds(team), ...ids])], champById, {
    refresh: ids,
  });
}

/** How far one snapshot has drifted from what the champion wears now. */
export type TeamEntryDrift = {
  /** Slots whose saved piece exists but is not worn by this champion. */
  drifted: number[];
  /** Slots whose saved piece has left the account (sold) — unrestorable. */
  gone: number[];
  /** Slots she can use (`slotAvailableFor`, at her ascension and rank now)
   *  that the snapshot saved NOTHING in. Equip cannot fill them; Update can.
   *  Empty while nothing at all is saved — that is another state. */
  empty: number[];
  /** Every saved slot wears its saved piece and no usable slot is left bare. */
  inSync: boolean;
};

export function teamEntryDrift(
  entry: TeamGearEntry,
  champ: UiChampion,
  pieceById: Map<number, UiPiece>,
): TeamEntryDrift {
  const drifted: number[] = [];
  const gone: number[] = [];
  for (const [slot, saved] of Object.entries(entry.gear)) {
    if (champ.equipped[slot] === saved) continue;
    if (pieceById.has(saved)) drifted.push(Number(slot));
    else gone.push(Number(slot));
  }
  const empty =
    Object.keys(entry.gear).length === 0
      ? []
      : SLOT_IDS_DISPLAY.filter(
          (s) => slotAvailableFor(s, champ.ascension, champ.grade) && !(String(s) in entry.gear),
        );
  // A build to reach is not gear she wears: nothing is saved to be in step with.
  return {
    drifted,
    gone,
    empty,
    inSync: drifted.length + gone.length + empty.length === 0 && !entry.target,
  };
}

/** Pieces two entries of the SAME preset both claim (snapshots taken at
 *  different moments) — both cannot wear it; applying makes the later-run
 *  champion win. Returns pieceId → the heroIds that saved it. */
export function teamContestedPieces(preset: Team): Map<number, number[]> {
  const claims = new Map<number, number[]>();
  for (const [heroId, entry] of Object.entries(preset.entries)) {
    for (const id of Object.values(entry.gear)) {
      claims.set(id, [...(claims.get(id) ?? []), Number(heroId)]);
    }
  }
  return new Map([...claims].filter(([, heroes]) => heroes.length > 1));
}

/** One-glance state of a whole preset: worst news first — gone pieces beat
 *  empty slots beat drifted members beat "in sync". `missing` members left the account. */
export type TeamVerdict = {
  members: number;
  /** Members whose champion is no longer on the account. They have NO drift
   *  verdict — the walk below skips them — so `members - missing` is the
   *  denominator any "how much of this team has drifted" reading must use.
   *  Counting them in the total hides the all-drifted case and lets a team of
   *  sold champions read as wearing its saved gear. */
  missing: number;
  /** Members wearing something other than their snapshot (gone-only
   *  included). Out of `members - missing`, never out of `members`. */
  drifted: number;
  /** Saved pieces that left the account, across all members. */
  gone: number;
  /** Usable slots the saved gear leaves empty, across all members: less than
   *  a piece gone (nothing was lost), more than drift (Equip cannot fix it). */
  empty: number;
};

/** A team the rail has no verdict for yet — one literal, so a reader of the
 *  zero case cannot disagree with the type. */
export const NO_TEAM_VERDICT: TeamVerdict = {
  members: 0,
  missing: 0,
  drifted: 0,
  gone: 0,
  empty: 0,
};

/** The members whose drift the account can answer for: `members - missing`,
 *  the one denominator of every drift reading (`TeamVerdict.missing`). */
export const judgedOf = (v: TeamVerdict): number => v.members - v.missing;

/** A team with drifted members (`drifted > 0`), in the Teams rail's words:
 *  all of the members here, or some of them. The rail and the team pick
 *  lists read it from here, so they say it alike. */
export function driftedLabel(t: TranslateFn, v: TeamVerdict): string {
  const judged = judgedOf(v);
  const state = t("teams.stateDriftedMid");
  return v.drifted === judged
    ? t("teams.railAllDrifted", { count: judged, state })
    : t("teams.railSomeDrifted", { count: v.drifted, total: judged, state });
}

export function teamVerdictOf(
  preset: Team,
  champById: Map<number, UiChampion>,
  pieceById: Map<number, UiPiece>,
): TeamVerdict {
  let missing = 0;
  let drifted = 0;
  let gone = 0;
  let empty = 0;
  const entries = Object.entries(preset.entries);
  for (const [key, entry] of entries) {
    const champ = champById.get(Number(key));
    if (!champ) {
      missing += 1;
      continue;
    }
    const d = teamEntryDrift(entry, champ, pieceById);
    if (d.drifted.length + d.gone.length > 0 || entry.target) drifted += 1;
    gone += d.gone.length;
    empty += d.empty.length;
  }
  return { members: entries.length, missing, drifted, gone, empty };
}

/** Every team's verdict by id — ONE walk for every list that marks a team
 *  whose gear drifted (the Teams rail, the team pick lists), so the two
 *  cannot disagree about a team. Build it once per data change, never per
 *  row: the rail reads it for a hundred teams. */
export function teamVerdictsOf(
  teams: Teams,
  champById: Map<number, UiChampion>,
  pieceById: Map<number, UiPiece>,
): Map<string, TeamVerdict> {
  const out = new Map<string, TeamVerdict>();
  for (const id of teams.order) {
    const team = teams.teams[id];
    if (team) out.set(id, teamVerdictOf(team, champById, pieceById));
  }
  return out;
}

/** Who wears an entry's drifted gear right now — current holders of the
 *  restorable saved pieces, deduped (`owner: null` = the vault), each with
 *  the saved SLOTS it covers so a surface can highlight them on hover. */
export type DriftHolder = { owner: number | null; slots: number[] };

export function driftHolders(
  entry: TeamGearEntry,
  drift: TeamEntryDrift,
  pieceById: Map<number, UiPiece>,
): DriftHolder[] {
  const byOwner = new Map<number | "vault", DriftHolder>();
  for (const slot of drift.drifted) {
    const p = pieceById.get(entry.gear[String(slot)] ?? 0);
    if (!p) continue;
    const key = p.owner ?? "vault";
    const holder = byOwner.get(key) ?? { owner: p.owner, slots: [] };
    holder.slots.push(slot);
    byOwner.set(key, holder);
  }
  // Champions first, the vault last — a name reads before a place.
  return [...byOwner.values()].sort((a, b) => Number(a.owner == null) - Number(b.owner == null));
}

/** The set-bonus amplifier a champion has learned (Lore of Steel's fraction;
 *  0 without it). */
function setAmplifierOf(masteryIds: number[]): number {
  for (const id of masteryIds) {
    const m = MASTERY_BY_ID.get(id);
    if (m?.bonus && isSetAmplifierMastery(m)) return m.bonus.value;
  }
  return 0;
}

/** A set's stat bonuses at a WORN piece count — fixed sets stack per
 *  completed set (`bonusesAt`), variable sets grant their highest reached
 *  tier. */
function setBonusesWorn(s: SetInfo, worn: number): CorpusBonus[] {
  if (s.subSets && s.subSets.length > 0) {
    let best: { count: number; statBonuses: CorpusBonus[] } | null = null;
    for (const tier of s.subSets) {
      if (tier.count <= worn && (best == null || tier.count > best.count)) best = tier;
    }
    return best?.statBonuses ?? [];
  }
  return bonusesAt(s, worn);
}

/**
 * Classic-axis bonus of one gear ASSIGNMENT (slot → piece id) — the solver's
 * `gear_bonus` rule in TS: flat lines add, percent lines scale the base
 * sheet, complete sets add their corpus bonuses (amplified by Lore of Steel
 * when learned). Approximate where the oracle is exact — so consumers use it
 * for DELTAS between two assignments, where every shared slot cancels.
 */
export function gearClassicBonus(
  gear: Record<string, number>,
  base: number[],
  pieceById: Map<number, UiPiece>,
  masteryIds: number[],
): number[] {
  const out = Array.from({ length: STAT_COUNT }, () => 0);
  const setCounts = new Map<number, number>();
  for (const id of Object.values(gear)) {
    const p = pieceById.get(id);
    if (!p) continue;
    if (p.set !== NO_SET) setCounts.set(p.set, (setCounts.get(p.set) ?? 0) + 1);
    for (const l of p.lines) out[l.stat] += l.flat ? l.value : l.value * (base[l.stat] ?? 0);
  }
  const amp = 1 + setAmplifierOf(masteryIds);
  for (const [set, n] of setCounts) {
    const info = setInfo(set);
    if (!info) continue;
    for (const b of setBonusesWorn(info, n)) {
      const axis = STAT_AXES.indexOf(b.stat);
      if (axis < 0) continue;
      out[axis] += (b.absolute ? b.value : b.value * (base[axis] ?? 0)) * amp;
    }
  }
  return out;
}

/** `teams` with every saved piece's snapshot (`TeamGearEntry.pieces`) taken
 *  from the vault where the piece still is, and KEPT where it is not — an
 *  empty vault never forgets one. Snapshots of pieces no longer saved go.
 *  The same object back when nothing moved. Applied by the one teams write
 *  path (`saveTeamsToStore`), so no surface can save a team without it. */
export function withPieceSnapshots(teams: Teams, pieceById: Map<number, UiPiece>): Teams {
  let changed = false;
  const out: Record<string, Team> = {};
  for (const [teamId, team] of Object.entries(teams.teams)) {
    let entries = team.entries;
    for (const [heroId, entry] of Object.entries(team.entries)) {
      const pieces: Record<string, SavedPiece> = {};
      for (const id of Object.values(entry.gear)) {
        const live = pieceById.get(id);
        let kept: SavedPiece | undefined = entry.pieces?.[String(id)];
        if (live) {
          const { id: _i, owner: _o, locked: _l, inbox: _b, ...content } = live;
          kept = content;
        }
        if (kept) pieces[String(id)] = kept;
      }
      const next = Object.keys(pieces).length ? pieces : undefined;
      if (JSON.stringify(next) === JSON.stringify(entry.pieces)) continue;
      if (entries === team.entries) entries = { ...team.entries };
      const { pieces: _was, ...rest } = entry;
      entries[heroId] = next ? { ...rest, pieces: next } : rest;
    }
    if (entries !== team.entries) changed = true;
    out[teamId] = entries === team.entries ? team : { ...team, entries };
  }
  return changed ? { ...teams, teams: out } : teams;
}

/** The vault as the entry SAVED it: `pieceById`, plus each saved piece that
 *  is gone as its snapshot last saw it (unworn, unlocked). What the saved
 *  column, the saved sets and the saved gear map read; what Equip can do
 *  still reads the vault alone. `pieceById` itself when nothing is gone. */
export function savedPieceIndex(
  entry: TeamGearEntry,
  pieceById: Map<number, UiPiece>,
): Map<number, UiPiece> {
  const gone = Object.values(entry.gear).filter(
    (id) => !pieceById.has(id) && entry.pieces?.[String(id)],
  );
  if (!gone.length) return pieceById;
  const out = new Map(pieceById);
  for (const id of gone) {
    const was = entry.pieces![String(id)];
    out.set(id, { ...was, id, owner: null, locked: false, inbox: false });
  }
  return out;
}

/** The champion in her saved gear: the saved pieces laid over what she
 *  wears (a gone one as `savedPieceIndex` last saw it), and the piece index
 *  that reads them. `differs`: some saved piece is not already in its slot. */
export function savedEquipped(
  champ: UiChampion,
  entry: TeamGearEntry,
  pieceById: Map<number, UiPiece>,
) {
  const pieces = savedPieceIndex(entry, pieceById);
  const equipped: Record<string, number> = {};
  for (const [slot, id] of Object.entries(champ.equipped)) if (id > 0) equipped[slot] = id;
  let differs = false;
  for (const [slot, id] of Object.entries(entry.gear)) {
    if (pieces.has(id) && equipped[slot] !== id) {
      // A piece sits in exactly ONE slot. If she already wears this one
      // somewhere else, that slot empties as it moves — leaving it behind
      // would count the piece (and its set membership) twice.
      for (const [other, worn] of Object.entries(equipped)) {
        if (other !== slot && worn === id) delete equipped[other];
      }
      equipped[slot] = id;
      differs = true;
    }
  }
  return { equipped, pieces, differs };
}

/** The preset card's two stat columns. `saved` is the build as saved;
 *  `now` is oracle-exact. */
export type TeamStatPreview = { now: number[]; saved: number[] };

/**
 * Current totals beside the totals of the build AS SAVED:
 * the saved pieces swapped in — a gone one as its snapshot last
 * saw it (`savedPieceIndex`), so a sold piece still counts; a gone slot with
 * no snapshot (saved before there were any) keeps her current gear.
 * Computed as now − gear(worn) + gear(after) with `gearClassicBonus` on both
 * sides, so unchanged slots — and any systematic difference from the
 * oracle's own artifact math — cancel. Null until a sync captured the stat
 * sheets.
 */
export function teamStatPreview(
  champ: UiChampion,
  entry: TeamGearEntry,
  pieceById: Map<number, UiPiece>,
): TeamStatPreview | null {
  const now = currentTotals(champ);
  if (!now || !champ.base) return null;
  // Nothing saved yet but the build an imported team came with: that is the
  // saved column — the stats to reach.
  const aim = entry.target && currentTotals(entry.target);
  if (aim) return { now, saved: aim };
  const { equipped: after, pieces, differs } = savedEquipped(champ, entry, pieceById);
  if (!differs) return { now, saved: now };
  const worn = gearClassicBonus(champ.equipped, champ.base, pieceById, champ.masteryIds);
  const saved = gearClassicBonus(after, champ.base, pieces, champ.masteryIds);
  return { now, saved: now.map((v, axis) => v - worn[axis] + saved[axis]) };
}

/** Champion id → metamorph form ("1"/"2") → the Damage skill picked there
 *  (null = that form's A1). See `AccountData.formSkills`. */
export type FormSkills = Record<string, Record<string, number | null>>;

/** Tolerant decode of the stored form-skill memory: only numeric or null
 *  picks under numeric-looking keys survive; anything else reads as empty. */
export function normalizeFormSkills(raw: unknown): FormSkills {
  const out: FormSkills = {};
  if (raw == null || typeof raw !== "object") return out;
  for (const [champ, forms] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(champ) || forms == null || typeof forms !== "object") continue;
    const picks: Record<string, number | null> = {};
    for (const [form, skill] of Object.entries(forms as Record<string, unknown>)) {
      if (!/^\d+$/.test(form)) continue;
      if (typeof skill === "number" || skill === null) picks[form] = skill;
    }
    if (Object.keys(picks).length > 0) out[champ] = picks;
  }
  return out;
}

export type AccountData = {
  accountId: string;
  label: string | null;
  lastSyncMs: number;
  /** When the VAULT's content last actually changed — not when a sync last
   *  ran. `lastSyncMs` moves on every sync, including one that reads back
   *  byte-identical gear and one where only champions or the league moved, so
   *  it cannot answer "has my gear moved since this run". The store leaves an
   *  unchanged family's `updated_ms` alone (see `write_snapshots`), which
   *  makes the `artifacts` tag exactly that answer. 0 = unknown. */
  gearChangedMs: number;
  league: string;
  pieces: UiPiece[];
  champions: UiChampion[];
  tags: Tags;
  /** What this app's own upgrade runs did — silver spent and where the
   *  milestone rolls landed. A few kB of pre-aggregated counters however long
   *  the account has been played (see `gearStats.ts`), which is what lets it
   *  ride along in the dump without costing the load anything. */
  gearStats: GearStats;
  /** Teams — champion pools + gear snapshots (the Teams page). */
  teams: Teams;
  /** Last champion picked in the optimizer (restored across app restarts). */
  lastChampionId: number | null;
  /** The optimizer's other UI memory, restored across app restarts beside
   *  `lastChampionId` (the champion came back but
   *  her team did not, so the page reopened on half of what was left).
   *
   *  All three are UI memory, NOT settings — like `formSkills`, they must
   *  never make a loaded config read as edited.
   *
   *  `lastTeamId` — the team subject; null is the CUSTOM scratch. Validated
   *  on load, so a team deleted between sessions falls back to the scratch
   *  rather than restoring a subject that is not there any more.
   *  `lastTab` — the tab to reopen on. It already survives sidebar switches
   *  for this exact reason; a restart was the one trip that still lost it,
   *  and landing on Stats is what makes a restored team look unrestored.
   *  `scratchPlan` — the CUSTOM one-shot plan. */
  lastTeamId: string | null;
  lastTab: string | null;
  scratchPlan: TeamPlan | null;
  /** …and WHERE the scratch fights — its place, which a stored team keeps on
   *  `battle.place` and the scratch has nowhere else to keep. */
  scratchPlace: FightPlace | null;
  /** The page was left EMPTY: no champion and no team (its last queue row
   *  removed while on screen). A restart reopens it empty, not on
   *  `lastChampionId`. Absent in the stored document reads as false. */
  subjectEmpty: boolean;
  /** Per champion, the Damage skill picked on each metamorph FORM the user
   *  left — champion id → form → skill type id (null = the form's A1). A
   *  skill id belongs to one form's kit, so switching forms has to swap the
   *  pick; this is what brings the previous form's pick back when the user
   *  switches back (alt → base → alt lost the alt
   *  skill). UI memory, deliberately NOT part of the settings: it must not
   *  make a loaded config read as edited, nor a run's setup as different. */
  formSkills: FormSkills;
  /** The account's own Observatory levels: bonus row -> stat kind ->
   *  level. Read by the sync; the per-level values are a corpus. */
  areaBonusLevels: Record<string, Record<string, number>>;
  /** Named optimizer configs, newest first. */
  presets: OptimizerPreset[];
  /** Saved PANEL presets (one panel's slice each), newest first. */
  panelPresets: PanelPreset[];
  /** Each champion's last finished run, so Results survives an app restart. */
  runs: Map<number, SavedRun>;
  /** When each piece and champion was last used in a recorded fight. */
  usage: Usage;
};

function decodeBlock(block: BridgeStatBlock, kind: UiStatLine["kind"]): UiStatLine | null {
  const axis = block.id - 1;
  if (axis < 0 || axis >= STAT_COUNT) return null;
  const value =
    (block.statValue + block.glyphValue + block.mValue + (block.rValue ?? 0)) / FIXED_SCALE;
  if (value === 0) return null;
  return {
    stat: axis,
    flat: block.isAbsolute === 1,
    value,
    // A secondary block's `level` is its upgrade-roll count; on primary
    // blocks the field tracks something else, so it only means rolls here.
    rolls: kind === "sub" ? (block.level ?? 0) : 0,
    glyph: block.glyphValue / FIXED_SCALE,
    myth: (block.rValue ?? 0) / FIXED_SCALE,
    kind,
  };
}

/** An anomalous stat block (ids 11..18) → UiAnomLine; null on classic ids.
 *  The damage-taken family (15..18) is stored negative — folded to
 *  magnitude, matching the Rust decoder and SFC's importer. */
function decodeAnomBlock(
  block: BridgeStatBlock,
  kind: UiStatLine["kind"],
  at: number,
): UiAnomLine | null {
  const solverAxis = statIdToAxis(block.id);
  if (solverAxis == null || solverAxis < ANOM_BASE) return null;
  const value = Math.abs(
    (block.statValue + block.glyphValue + block.mValue + (block.rValue ?? 0)) / FIXED_SCALE,
  );
  if (value === 0) return null;
  return {
    axis: solverAxis - ANOM_BASE,
    value,
    rolls: kind === "sub" ? (block.level ?? 0) : 0,
    at,
  };
}

function mainKeyOf(primary: BridgeStatBlock | null): string | null {
  if (!primary) return null;
  return `${primary.id}:${primary.isAbsolute === 1 ? "flat" : "pct"}`;
}

/** Oracle BattleStats sheet (engine field names) → axis array. */
function sheetToAxes(sheet: unknown): number[] | null {
  if (sheet == null || typeof sheet !== "object") return null;
  const map = sheet as Record<string, unknown>;
  return STAT_AXES.map((name) => {
    const v = map[name];
    return typeof v === "number" ? v : 0;
  });
}

/** One engine field straight off a raw oracle sheet (0 when absent) — for
 *  axes outside the 8 gear stats (IgnoreDefence). */
function sheetField(sheet: unknown, field: string): number {
  if (sheet == null || typeof sheet !== "object") return 0;
  const v = (sheet as Record<string, unknown>)[field];
  return typeof v === "number" ? v : 0;
}

/** The engine's own name for the Ignore DEF stat — SSOT, never the literal. */
export const IGNORE_DEF_FIELD: string = gameSurface.battle.statRoles.ignoreDefence;

/** The `bonuses` family as stored: league name + per-hero captured sheets. */
type BonusesDump = {
  league?: string;
  /** Observatory bonus row -> stat kind -> level (see store.rs). */
  areaBonusLevels?: Record<string, Record<string, number>>;
  heroes?: Record<
    string,
    {
      base?: unknown;
      total?: unknown;
      artifacts?: unknown;
      masteries?: unknown;
      masteryIds?: unknown;
      alt?: { base?: unknown; total?: unknown; artifacts?: unknown } | null;
    }
  >;
} | null;

/** Vault pieces, with each piece's owner resolved from the roster. */
function decodePieces(artifactRows: BridgeArtifact[], championRows: BridgeChampion[]): UiPiece[] {
  const ownerOf = new Map<number, number>();
  for (const c of championRows) {
    for (const artifactId of Object.values(c.artifacts ?? {})) {
      if (artifactId > 0) ownerOf.set(artifactId, c.id);
    }
  }
  return artifactRows.map((row) => decodePiece(row, ownerOf.get(row.id) ?? null));
}

/**
 * ONE bridge row as the app holds it. Split out of {@link decodePieces} so a
 * REFRESH of a few pieces (an upgrade run re-reading what it just changed via
 * `api.artifactRows`) decodes them exactly as the bulk sync would — a second
 * decoder here is a second place for the stat vocabulary to drift.
 *
 * `owner` is passed in: it lives on the CHAMPION rows, not the artifact's, and
 * nothing a refresh does can move a piece between champions.
 */
export function decodePiece(row: BridgeArtifact, owner: number | null): UiPiece {
  const lines: UiStatLine[] = [];
  const anomalous: UiAnomLine[] = [];
  // `at` counts the SUBSTAT sequence across both kinds, so cards can
  // interleave the two arrays back into the game's own order.
  let subAt = 0;
  const push = (block: BridgeStatBlock | null, kind: UiStatLine["kind"]) => {
    if (!block) return;
    const at = kind === "sub" ? subAt++ : 0;
    const anom = decodeAnomBlock(block, kind, at);
    if (anom) {
      anomalous.push(anom);
      return;
    }
    const line = decodeBlock(block, kind);
    if (line) lines.push(line);
  };
  push(row.primary, "primary");
  for (const block of row.secondary ?? []) push(block, "sub");
  push(row.ascend ?? null, "ascend");
  return {
    id: row.id,
    slot: row.kindId,
    set: row.setKindId,
    rank: row.rankId,
    rarity: row.rarityId,
    level: row.level,
    ascendLevel: row.ascendLevel ?? 0,
    locked: row.readOnly,
    requiredFaction: row.requiredFraction ?? 0,
    mainKey: mainKeyOf(row.primary),
    lines,
    anomalous,
    owner,
    inbox: row.inbox === true,
    // The ONE place the game's counter becomes our flag: null and 0 both
    // mean untouched, and anything above 0 means reworked.
    reworked: (row.rerollsCount ?? 0) > 0,
  };
}

/** Roster rows joined with their captured oracle stat sheets. */
function decodeChampions(championRows: BridgeChampion[], bonuses: BonusesDump): UiChampion[] {
  return championRows.map((c) => {
    const cap = bonuses?.heroes?.[String(c.id)];
    return {
      id: c.id,
      typeId: c.typeId,
      level: c.level,
      xp: c.xp ?? 0,
      grade: c.grade,
      ascension: ascensionOf(c.typeId),
      empower: c.empower ?? 0,
      blessingGrade: c.doubleAscend?.grade ?? 0,
      rarityId: c.rarity ?? 0,
      blessingId: c.doubleAscend?.blessingId ?? 0,
      relic: wornRelic(c.relic),
      marker: c.marker ?? 0,
      locked: c.locked,
      inStorage: c.inStorage,
      inReserve: c.inReserve ?? false,
      equipped: c.artifacts ?? {},
      base: sheetToAxes(cap?.base),
      totalBonus: sheetToAxes(cap?.total),
      artifactsBonus: sheetToAxes(cap?.artifacts),
      masteriesBonus: sheetToAxes(cap?.masteries),
      // The ROSTER row wins: it is re-read every sync, while a capture is
      // reused until something on the row moves. (Before the row carried
      // masteries at all, a champion who learned some kept her old, empty
      // capture forever, Rhaia the Mourned.)
      masteryIds: nums(Array.isArray(c.masteries) ? c.masteries : cap?.masteryIds),
      ignoreDefOther:
        sheetField(cap?.total, IGNORE_DEF_FIELD) - sheetField(cap?.artifacts, IGNORE_DEF_FIELD),
      skills: Array.isArray(c.skills)
        ? c.skills.flatMap((s) =>
            typeof s?.typeId === "number"
              ? [{ typeId: s.typeId, level: typeof s.level === "number" ? s.level : 1 }]
              : [],
          )
        : [],
      alt: cap?.alt
        ? {
            base: sheetToAxes(cap.alt.base),
            totalBonus: sheetToAxes(cap.alt.total),
            artifactsBonus: sheetToAxes(cap.alt.artifacts),
          }
        : null,
    };
  });
}

// ---------------------------------------------------------------------------
// decode diffing — identity survives a sync when the content did
// ---------------------------------------------------------------------------
// A write tag says a family was WRITTEN, not that anything in it changed —
// and even a real sync usually moves a handful of entities out of thousands.
// After a tag miss the fresh decode is compared entity-by-entity against
// the previous one and every unchanged champion/piece keeps its OLD object
// (the whole array when nothing moved). Reference stability is what lets
// everything downstream — row memos, drift caches, memoized cards — skip the
// untouched majority instead of rebuilding the world on every poll.

const sameNums = (a: number[] | null, b: number[] | null): boolean =>
  a === b || (a != null && b != null && a.length === b.length && a.every((v, i) => v === b[i]));

export function sameRecord(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
}

function sameLine(a: UiStatLine, b: UiStatLine): boolean {
  return (
    a.stat === b.stat &&
    a.flat === b.flat &&
    a.value === b.value &&
    a.rolls === b.rolls &&
    a.glyph === b.glyph &&
    a.myth === b.myth &&
    a.kind === b.kind
  );
}

function sameAnom(a: UiAnomLine, b: UiAnomLine): boolean {
  return a.axis === b.axis && a.value === b.value && a.rolls === b.rolls && a.at === b.at;
}

function samePiece(a: UiPiece, b: UiPiece): boolean {
  return (
    a.id === b.id &&
    a.slot === b.slot &&
    a.set === b.set &&
    a.rank === b.rank &&
    a.rarity === b.rarity &&
    a.level === b.level &&
    a.ascendLevel === b.ascendLevel &&
    a.locked === b.locked &&
    a.mainKey === b.mainKey &&
    a.owner === b.owner &&
    a.lines.length === b.lines.length &&
    a.lines.every((l, i) => sameLine(l, b.lines[i])) &&
    a.anomalous.length === b.anomalous.length &&
    a.anomalous.every((l, i) => sameAnom(l, b.anomalous[i]))
  );
}

function sameSkillLevels(a: UiChampion["skills"], b: UiChampion["skills"]): boolean {
  return (
    a.length === b.length && a.every((s, i) => s.typeId === b[i].typeId && s.level === b[i].level)
  );
}

function sameChampion(a: UiChampion, b: UiChampion): boolean {
  return (
    a.id === b.id &&
    a.typeId === b.typeId &&
    a.level === b.level &&
    a.xp === b.xp &&
    a.grade === b.grade &&
    a.ascension === b.ascension &&
    a.empower === b.empower &&
    a.blessingGrade === b.blessingGrade &&
    a.blessingId === b.blessingId &&
    // Booking a skill changes what she scores at with Max booked off.
    sameSkillLevels(a.skills, b.skills) &&
    // Swapping or levelling a relic changes what she is — a row that ignored
    // it would keep showing the old chip until something else moved.
    a.relic?.typeId === b.relic?.typeId &&
    a.relic?.level === b.relic?.level &&
    // A gemstone set into or taken out of it too: the Relic card follows the
    // game's gemstones until one is changed there.
    JSON.stringify(a.relic?.stones) === JSON.stringify(b.relic?.stones) &&
    a.marker === b.marker &&
    a.locked === b.locked &&
    a.inStorage === b.inStorage &&
    a.inReserve === b.inReserve &&
    a.ignoreDefOther === b.ignoreDefOther &&
    sameRecord(a.equipped, b.equipped) &&
    sameNums(a.base, b.base) &&
    sameNums(a.totalBonus, b.totalBonus) &&
    sameNums(a.artifactsBonus, b.artifactsBonus) &&
    sameNums(a.masteriesBonus, b.masteriesBonus) &&
    sameNums(a.masteryIds, b.masteryIds) &&
    (a.alt == null
      ? b.alt == null
      : b.alt != null &&
        sameNums(a.alt.base, b.alt.base) &&
        sameNums(a.alt.totalBonus, b.alt.totalBonus) &&
        sameNums(a.alt.artifactsBonus, b.alt.artifactsBonus))
  );
}

/** The fresh decode with every unchanged entity replaced by its previous
 *  OBJECT — and the previous ARRAY itself when the whole family matched.
 *  Cross-account collisions are harmless: reuse rides on full content
 *  equality, never on the id alone. */
function reuseUnchanged<T extends { id: number }>(
  next: T[],
  prev: T[] | undefined,
  same: (a: T, b: T) => boolean,
): T[] {
  if (!prev || prev.length === 0) return next;
  const prevById = new Map(prev.map((p) => [p.id, p]));
  let reused = 0;
  const out = next.map((n) => {
    const old = prevById.get(n.id);
    if (old && same(old, n)) {
      reused += 1;
      return old;
    }
    return n;
  });
  return reused === next.length && prev.length === next.length ? prev : out;
}

/**
 * The two expensive halves of a decode, kept across calls so a sync that
 * touched only one of them (or neither) does not rebuild both.
 *
 * Keyed on account id + the store's per-family write tags: an 8k-piece
 * vault and a 1.6k-champion roster cost real milliseconds each to rebuild,
 * and the poll re-decodes on every change signal. `pieces` also depends on
 * the roster (the owner map), so its key carries both tags; `champions`
 * depends on the roster and the captured sheets.
 *
 * Deliberately a single slot per half rather than a map: the app views one
 * account at a time, and holding two full vaults alive to make switching
 * accounts fast is the wrong trade.
 */
const decodeMemo: {
  pieces: { key: string; value: UiPiece[] } | null;
  champions: { key: string; value: UiChampion[] } | null;
} = { pieces: null, champions: null };

/** Only exported so tests can assert the memo is actually reused/invalidated. */
export function __resetDecodeMemo() {
  decodeMemo.pieces = null;
  decodeMemo.champions = null;
}

/** Decodes a raw store dump into typed pieces + champions with owners.
 *
 *  The heavy halves are memoized on the store's family write tags — see
 *  `decodeMemo`. A dump without tags (older payload) always decodes fully,
 *  so correctness never depends on them being present. */
export function decodeAccount(dump: StoreDump, base?: OptimizerSettings): AccountData {
  const artifactRows = (
    (dump.artifacts as { artifacts?: BridgeArtifact[] } | null)?.artifacts ?? []
  ).filter(Boolean);
  const championRows = (
    (dump.champions as { champions?: BridgeChampion[] } | null)?.champions ?? []
  ).filter(Boolean);
  // No tags → no key → every decode is a miss (and stores nothing stale).
  const tags = dump.familyMs;
  const pieceKey = tags ? `${dump.accountId}:${tags.artifacts}:${tags.champions}` : null;
  const champKey = tags ? `${dump.accountId}:${tags.champions}:${tags.bonuses}` : null;
  const bonuses = dump.bonuses as BonusesDump;

  const pieces: UiPiece[] =
    pieceKey && decodeMemo.pieces?.key === pieceKey
      ? decodeMemo.pieces.value
      : reuseUnchanged(
          decodePieces(artifactRows, championRows),
          decodeMemo.pieces?.value,
          samePiece,
        );
  // Stored even without tags: a null key never HITS (the check above needs
  // the key), but the value still serves as the diff baseline next time.
  decodeMemo.pieces = { key: pieceKey ?? "", value: pieces };

  const champions: UiChampion[] =
    champKey && decodeMemo.champions?.key === champKey
      ? decodeMemo.champions.value
      : reuseUnchanged(
          decodeChampions(championRows, bonuses),
          decodeMemo.champions?.value,
          sameChampion,
        );
  decodeMemo.champions = { key: champKey ?? "", value: champions };

  // Champion-id lookups below are O(1) against this instead of a linear scan
  // per run — with a large roster the old `.some()` per saved run was the
  // second-largest cost in the decode after the two build loops.
  const championIds = new Set(champions.map((c) => c.id));

  const ui = dump.ui as {
    lastChampionId?: unknown;
    formSkills?: unknown;
    lastTeamId?: unknown;
    lastTab?: unknown;
    scratchPlan?: unknown;
    scratchPlace?: unknown;
    subjectEmpty?: unknown;
  } | null;
  const lastChampionId =
    typeof ui?.lastChampionId === "number" && championIds.has(ui.lastChampionId)
      ? (ui.lastChampionId as number)
      : null;
  const formSkills = normalizeFormSkills(ui?.formSkills);
  // The team is validated against the teams that ACTUALLY decoded, not just
  // type-checked: one deleted between sessions would otherwise restore as a
  // subject with no team behind it, and every reader of `shownTeamId` would
  // have to re-answer that. Falling back to null is the Custom scratch,
  // which is the same place a first run starts.
  const teams = decodeTeams(dump.teams, base);
  const lastTeamId =
    typeof ui?.lastTeamId === "string" && teams.teams[ui.lastTeamId] ? ui.lastTeamId : null;
  // The tab is kept as a plain string here — the id union lives on the page,
  // and a value this decode does not recognize is the page's to reject.
  const lastTab = typeof ui?.lastTab === "string" ? ui.lastTab : null;
  const scratchPlan = decodeTeamPlan(ui?.scratchPlan, base);
  // A ONE-member draft ends: Apply with one tick used to store
  // the draft with her as its only member. The next write of the draft
  // stores the live shape.
  if (scratchPlan) endTeamIfSolo(scratchPlan);
  const scratchPlace = normalizeFightPlace(ui?.scratchPlace);

  // A saved run for a champion that no longer exists (deleted/traded) is
  // dead weight — drop it rather than render results nothing can wear.
  const runs = new Map<number, SavedRun>();
  for (const [id, raw] of Object.entries(dump.runs ?? {})) {
    const run = normalizeSavedRun(raw, base);
    if (run && championIds.has(run.championId)) runs.set(Number(id), run);
  }

  const split = splitPresets(dump.presets ?? []);

  return {
    accountId: dump.accountId,
    label: dump.label,
    lastSyncMs: dump.lastSyncMs,
    gearChangedMs: tags?.artifacts ?? 0,
    league: bonuses?.league ?? "",
    areaBonusLevels: bonuses?.areaBonusLevels ?? {},
    pieces,
    champions,
    tags: decodeTags(dump.tags),
    gearStats: decodeGearStats(dump.gearStats),
    teams,
    lastChampionId,
    lastTeamId,
    lastTab,
    scratchPlan,
    scratchPlace,
    subjectEmpty: ui?.subjectEmpty === true,
    formSkills,
    // One stored table, two audiences: rows carrying a panel `scope` are that
    // panel's presets, everything else is a whole-config one (which is what
    // every row written before panel presets existed is).
    presets: split.configs,
    panelPresets: split.panels,
    runs,
    usage: decodeUsage(dump.usage),
  };
}

/** One store champion as a roster-picker row (RosterChamp shape). */
export function rosterRowOf(
  c: UiChampion,
  heroOf: (typeId: number) => HeroRow | undefined,
): RosterChamp {
  const baseId = baseTypeId(c.typeId);
  const hero = heroOf(c.typeId) ?? heroOf(baseId);
  return {
    id: c.id,
    typeId: c.typeId,
    baseId,
    // Same resolution as `champDisplayName`, but a row that fell through
    // names itself by TYPE (a corpus gap), not by account id.
    name: hero?.name ?? translateNow("champion.unnamed", { id: c.typeId }),
    shortName: hero?.shortName ?? null,
    affinity: hero?.affinity ?? null,
    faction: hero?.faction ?? null,
    rarity: hero?.rarity ?? null,
    role: hero?.role ?? null,
    ascension: c.ascension,
    grade: c.grade,
    level: c.level,
    empower: c.empower,
    blessingGrade: c.blessingGrade,
    blessingId: c.blessingId,
    marker: c.marker,
    inStorage: c.inStorage,
    inReserve: c.inReserve,
    locked: c.locked,
    xp: c.xp,
    masteries: c.masteryIds.length > 0,
    bookedSkills: c.skills.some((s) => s.level > 1),
  };
}

/** One owned champion by id as a `FaceStrip` row; null when no longer here. */
export function champRowOf(
  id: number,
  champById: ReadonlyMap<number, UiChampion>,
  heroOf: (typeId: number) => HeroRow | undefined,
): RosterChamp | null {
  const c = champById.get(id);
  return c ? rosterRowOf(c, heroOf) : null;
}

/** Owned champions by id as `FaceStrip` rows; null for one no longer here. */
export function champFaces(
  ids: readonly number[],
  champById: ReadonlyMap<number, UiChampion>,
  heroOf: (typeId: number) => HeroRow | undefined,
): (RosterChamp | null)[] {
  return ids.map((id) => champRowOf(id, champById, heroOf));
}

/**
 * What to CALL a champion — the one definition, so every surface says the
 * same word.
 *
 * The alt-form fallback is the whole point and is easy to miss: an alt form
 * (Nightmare, awakened, …) carries its own `typeId`, and the hero corpus
 * usually has no row for it — only for the variant-0 base id. Resolving the
 * `typeId` alone leaves those champions nameless, so this falls back to the
 * base id exactly like `rosterRowOf` does.
 *
 * Nameless is still words, never an id (`champNameless`).
 */
export function champDisplayName(
  champ: UiChampion | undefined,
  heroOf: (typeId: number) => HeroRow | undefined,
  t: TranslateFn,
): string {
  const hero = displayHeroOf(champ, heroOf);
  if (!champ || !hero) return champNameless(champ, t);
  return nameWithCopy(
    fullName({ name: hero.name, short_name: hero.shortName, type_id: hero.id }),
    champ,
  );
}

/**
 * The SHORT reading of the same name, for a fixed-width lane where an avatar
 * already carries the identity (the queue rail, a team's member rows). Same
 * resolution and same nameless phrase as `champDisplayName`; falls back to
 * the full name when the game states no short one, exactly like
 * `rosterShortName` does for a roster row.
 */
export function champDisplayShortName(
  champ: UiChampion | undefined,
  heroOf: (typeId: number) => HeroRow | undefined,
  t: TranslateFn,
): string {
  const hero = displayHeroOf(champ, heroOf);
  if (!champ || !hero) return champNameless(champ, t);
  return nameWithCopy(
    shortName({ name: hero.name, short_name: hero.shortName, type_id: hero.id }),
    champ,
  );
}

/** The corpus row a champion NAMES herself by — her own, else her base
 *  form's (the alt-form fallback both readings share). */
function displayHeroOf(
  champ: UiChampion | undefined,
  heroOf: (typeId: number) => HeroRow | undefined,
): HeroRow | undefined {
  if (!champ) return undefined;
  return heroOf(champ.typeId) ?? heroOf(baseTypeId(champ.typeId));
}

/** A champion the corpus cannot name, in words: one the account no longer
 *  has, or one whose kind the corpus does not know (yet). */
function champNameless(champ: UiChampion | undefined, t: TranslateFn): string {
  return champ ? t("champion.unknownKind") : t("champion.gone");
}

/** The store's champions as roster-picker rows (RosterChamp shape) — the
 *  same list/sort/filter UI as everywhere else, but fed offline from the
 *  account store + the embedded hero corpus. */
export function rosterRows(
  champions: UiChampion[],
  heroOf: (typeId: number) => HeroRow | undefined,
): RosterChamp[] {
  return champions.map((c) => rosterRowOf(c, heroOf));
}

/** Where a champion lives — one of three, never a pair of booleans. The game
 *  keeps two flags (`inStorage`, `inReserve`) but they are mutually exclusive:
 *  the collection is the absence of both. UI copy says collection / vault /
 *  reserve; "reserve" is the reserve vault (the engine calls it Bathhouse). */
export type ChampLocation = "collection" | "vault" | "reserve";

export function champLocation(c: { inStorage: boolean; inReserve?: boolean }): ChampLocation {
  if (c.inReserve) return "reserve";
  return c.inStorage ? "vault" : "collection";
}

/** Player-facing name of a location. */
export const CHAMP_LOCATION_LABEL: Record<ChampLocation, I18nKey> = {
  collection: "place.collection",
  vault: "place.vault",
  reserve: "place.reserve",
};

/** The same three MID-SENTENCE (a roster row's " · vault"). A second table
 *  rather than `.toLowerCase()` on the first: which words a language lowers
 *  mid-sentence is its own rule, and German lowers none of its nouns. */
export const CHAMP_LOCATION_LABEL_MID: Record<ChampLocation, I18nKey> = {
  collection: "place.collectionMid",
  vault: "place.vaultMid",
  reserve: "place.reserveMid",
};

/** SFC's source vocabulary for a piece: unequipped = "inventory"; worn = the
 *  wearer's own location, so a piece on a benched champion reads as vault or
 *  reserve rather than being lumped in with the active collection. */
export type PieceSource =
  { kind: "inventory"; champion: null } | { kind: ChampLocation; champion: UiChampion };

export function pieceSource(p: UiPiece, data: AccountData): PieceSource {
  const champion = p.owner != null ? (data.champions.find((c) => c.id === p.owner) ?? null) : null;
  if (!champion) return { kind: "inventory", champion: null };
  return { kind: champLocation(champion), champion };
}

/** SSOT rarity name of a piece ("Epic", …; null for None/unknown) — keys the
 *  shared RARITY_COLORS exactly like champion rarities do. */
export function artifactRarityName(rarityId: number): string | null {
  const name = (ART.rarities as Record<string, string>)[String(rarityId)];
  return name && name !== "None" ? name : null;
}

/** Decodes one hero's oracle capture (store_capture_hero result) into the
 *  champion sheet fields. Every field is NULL where that read did not land,
 *  never a zero or an empty list — the caller keeps what it already had
 *  rather than overwriting a good sheet with a failed one. */
export function decodeCapture(cap: unknown): {
  base: number[] | null;
  totalBonus: number[] | null;
  artifactsBonus: number[] | null;
  masteriesBonus: number[] | null;
  masteryIds: number[] | null;
  alt: UiChampion["alt"];
} {
  const c = (cap ?? {}) as {
    base?: unknown;
    total?: unknown;
    artifacts?: unknown;
    masteries?: unknown;
    masteryIds?: unknown;
    alt?: { base?: unknown; total?: unknown; artifacts?: unknown } | null;
  };
  return {
    base: sheetToAxes(c.base),
    totalBonus: sheetToAxes(c.total),
    artifactsBonus: sheetToAxes(c.artifacts),
    masteriesBonus: sheetToAxes(c.masteries),
    masteryIds: Array.isArray(c.masteryIds) ? nums(c.masteryIds) : null,
    alt: c.alt
      ? {
          base: sheetToAxes(c.alt.base),
          totalBonus: sheetToAxes(c.alt.total),
          artifactsBonus: sheetToAxes(c.alt.artifacts),
        }
      : null,
  };
}

/**
 * A champion with a fresh capture folded in — field by field, keeping the
 * stored value wherever the read did not land.
 *
 * This exists because a stored capture can be stale in a way the vault read
 * cannot see. The roster row (`/champions`) carries level, rank, gear and
 * location; it says NOTHING about masteries, so a sync finds the row
 * unchanged, reuses the previous sheets, and a champion who learned masteries
 * since keeps whatever her last capture found — for Rhaia the Mourned, an
 * empty list against 15 in the game.
 */
export function withCapture(champ: UiChampion, cap: ReturnType<typeof decodeCapture>): UiChampion {
  return {
    ...champ,
    base: cap.base ?? champ.base,
    totalBonus: cap.totalBonus ?? champ.totalBonus,
    artifactsBonus: cap.artifactsBonus ?? champ.artifactsBonus,
    masteriesBonus: cap.masteriesBonus ?? champ.masteriesBonus,
    masteryIds: cap.masteryIds ?? champ.masteryIds,
    alt: cap.alt ?? champ.alt,
  };
}

/** Exact current totals per axis: base + total oracle bonus. Takes any
 *  sheet pair — the champion herself or her metamorph `alt` form. */
export function currentTotals(sheets: {
  base: number[] | null;
  totalBonus: number[] | null;
}): number[] | null {
  if (!sheets.base || !sheets.totalBonus) return null;
  return sheets.base.map((b, axis) => b + (sheets.totalBonus?.[axis] ?? 0));
}

/** Worn-gear anomalous totals per ANOMALOUS axis 0..7 — the oracle sheets
 *  never carry these stats, so the worn pieces are the source of truth (an
 *  unequipped champion honestly totals 0 everywhere). */
export function wornAnomTotals(
  data: AccountData,
  champ: UiChampion,
  /** The vault by id, from a host that already holds one. */
  pieceById?: Map<number, UiPiece>,
): number[] {
  const byId = pieceById ?? pieceIndex(data.pieces);
  const totals = Array.from({ length: ANOM_COUNT }, () => 0);
  for (const id of Object.values(champ.equipped)) {
    for (const a of byId.get(id)?.anomalous ?? []) totals[a.axis] += a.value;
  }
  return totals;
}

/** Non-artifact bonus (the "Other" column): total − artifacts. */
export function otherBonus(champ: UiChampion): number[] | null {
  if (!champ.totalBonus || !champ.artifactsBonus) return null;
  return champ.totalBonus.map((t, axis) => t - (champ.artifactsBonus?.[axis] ?? 0));
}

// ---------------------------------------------------------------------------
// optimizer settings (per champion, persisted in the store)
// ---------------------------------------------------------------------------

/** Priority is a SHARE of a total pool, 0..100 per stat — the effective
 *  weight is value ÷ sum of all values, so several stats at 100 split the
 *  pool evenly. (Replaced the off/low/med/high/max ladder.) */
export const PRIORITY_MAX = 100;

/** Clamped share decode (non-numbers read as 0 — no legacy tolerance). */
export function normalizePriority(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) {
    return Math.max(0, Math.min(PRIORITY_MAX, Math.round(v)));
  }
  return 0;
}

/** Tie tolerance decode: a percent in 0..TIE_TOLERANCE_MAX_PCT, at most
 *  three decimals — junk reads as the fallback, out-of-range clamps, and the
 *  rounding keeps stored documents byte-stable across the slider's float
 *  steps. */
export function normalizeTieTolerance(v: unknown, fallback = 0): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.round(Math.min(TIE_TOLERANCE_MAX_PCT, Math.max(0, v)) * 1000) / 1000;
}

/** Each stat's share of the pool (0..1; all zero when nothing is weighted). */
export function priorityShares(stats: StatConfig[]): number[] {
  const total = stats.reduce((sum, c) => sum + c.priority, 0);
  return stats.map((c) => (total > 0 ? c.priority / total : 0));
}

export type StatConfig = {
  /** Pool share 0..100 (0 = stat not scored). */
  priority: number;
  min: number | null;
  max: number | null;
  cap: number | null;
  /** Min/Max/Cap read this stat WITH the champion's own picked buffs.
   *  Off: the plain sheet. Damage and eHP count the picks
   *  either way — this decides only what the limits (and the stat's numbers
   *  beside them) speak. Rust `UiStatConfig::with_buffs`. */
  withBuffs: boolean;
  /** The Min as a RELATION to a team-mate (F16): while set, the Min is "more than that team-mate" and the
   *  typed `min` stands unused. Only a team member's setup holds one; a run
   *  resolves it to a number (`relations.ts`). Absent on every document
   *  stored before it, which reads as none — no migration step: nothing was
   *  renamed or retired. Rust never reads it. */
  minRel: StatRelation | null;
  /** The Max the same way: "less than that team-mate". */
  maxRel: StatRelation | null;
};

/** How a relation's margin is counted: a flat amount of the stat, or a
 *  percent of the team-mate's value as the app shows it. */
export type RelationUnit = "flat" | "pct";

/** A stored margin unit: `pct`, or `flat` for anything else. */
const decodeRelationUnit = (raw: unknown): RelationUnit => (raw === "pct" ? "pct" : "flat");

/** Which side of a stat row a relation or a bound stands on. */
export type RelKind = "min" | "max";

/** Who a relation names: a LIST of team-mates' roster ids, or `"all"` —
 *  every other member of the team, whoever joins later included. */
export type RelationMates = number[] | "all";

/** A Min or Max that names TEAM-MATES (F16). A Min stays above each of
 *  `mates` (so above the highest of them), a Max below each (so below the
 *  lowest). A listed id is the team-mate's PLACE in the team, because a
 *  replacement rewrites it (`withPlanMemberReplaced`): whoever takes the
 *  place takes the relation. One no longer in the team is passed over,
 *  never deleted. `by`: the margin — flat in the stat's own units (a
 *  fraction on a percent stat, like `min`), or a fraction of the team-mate's
 *  value under `pct`. `at`: when it was set, epoch ms — the order a cycle is
 *  broken in. */
export type StatRelation = { mates: RelationMates; by: number; unit: RelationUnit; at: number };

/** A stored relation, or null for anything that is not one. The loader of
 *  a relation's shape: the only code that sees an older one. */
export function decodeStatRelation(raw: unknown): StatRelation | null {
  if (raw == null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const by = num(r.by, null);
  if (by == null) return null;
  // MIGRATION (a relation names a list): a relation stored before
  // it named ONE team-mate as `mate`; it reads as a list of that one.
  const listed = r.mates === "all" ? "all" : Array.isArray(r.mates) ? r.mates : [r.mate];
  const mates =
    listed === "all"
      ? "all"
      : [...new Set(listed.filter((m): m is number => num(m, null) != null))];
  if (mates !== "all" && mates.length === 0) return null;
  return { mates, by: Math.max(0, by), unit: decodeRelationUnit(r.unit), at: num(r.at) };
}

/** Whether a relation names `heroId` by hand (`"all"` names nobody by id). */
export function relationNames(rel: StatRelation | null, heroId: number): boolean {
  return rel != null && rel.mates !== "all" && rel.mates.includes(heroId);
}

/** What a slot contributes to a run: searched, kept at its current piece
 *  (fixed into every build), or empty (treated as unequipped). */
export type SlotMode = "search" | "current" | "empty";

export type SlotConfig = {
  mode: SlotMode;
  /** Allowed main-stat keys; empty = every legal main. */
  mains: string[];
  /** Ascension theorycraft: CANDIDATE bonus stats ("statId:flat|pct") the
   *  optimizer may apply to this slot's pieces — the search picks the best
   *  per piece, valued at the piece's real ascension level from the
   *  account's own ascended gear. Empty = current bonuses apply. */
  ascend: string[];
  /** Score the slot's pieces WITHOUT their current ascension;
   *  `ascend` picks are then tried as fresh ascensions. Rust
   *  `UiSlotConfig::ascend_none`. */
  ascendNone: boolean;
};

/** Shape guard for a stored slot config — junk reads as the default; an
 *  older shape is the store's to rewrite (`src-tauri/src/migrations.rs`). */
export function normalizeSlotConfig(raw: unknown): SlotConfig {
  const r = (raw ?? {}) as {
    mode?: unknown;
    enabled?: unknown;
    mains?: unknown;
    ascend?: unknown;
    ascendNone?: unknown;
  };
  const mode: SlotMode =
    r.mode === "current" || r.mode === "empty" || r.mode === "search" ? r.mode : "search";
  const ascend = strs(r.ascend);
  return {
    mode,
    // Filtered, not cast: a non-string element reaches `mainKeyLabel`, which
    // splits it — same rule the `ascend` branch above already applies.
    mains: strs(r.mains),
    ascend,
    // Opt-in: absent (every store before it) reads as off.
    ascendNone: r.ascendNone === true,
  };
}

// ---------------------------------------------------------------------------
// theorycraft (glyph floors + ascension picks — mirrors Rust pool.rs, where
// the scoring truth lives; these twins exist for display only)
// ---------------------------------------------------------------------------

/** One glyphable substat kind's theorycraft floor. `value` null = the kind
 *  stays untouched; a value scores every matching substat's glyph as at
 *  least it; `exact` scores exactly it (0 + exact strips the kind's
 *  glyphs). */
export type GlyphFloor = { value: number | null; exact: boolean };

/** The game's glyphable substat kinds in display order — HP/ATK/DEF in both
 *  roll variants, SPD/RES/ACC flat. Crit substats take no glyphs. */
export const GLYPH_KEYS: string[] = [
  "1:pct",
  "1:flat",
  "2:pct",
  "2:flat",
  "3:pct",
  "3:flat",
  "4:flat",
  "5:flat",
  "6:flat",
];

// ---------------------------------------------------------------------------
// artifact stat value RANGES (distilled reference — slider bounds + bands)
// ---------------------------------------------------------------------------

type GlyphBand = { normalMax: number; realMax: number };
type StatRanges = {
  glyph: Record<string, Record<string, GlyphBand>>;
  main: Record<string, Record<string, Record<string, number>>>;
  /** rank → slotId → variant → milestone level (0/4/8/12/16) → value. */
  mainByLevel: Record<string, Record<string, Record<string, Record<string, number>>>>;
  sub: Record<string, Record<string, { min: number; max: number }>>;
  /** slotId → rank → variant → max ascension-bonus value. */
  ascend: Record<string, Record<string, Record<string, number>>>;
  /** slotId → rank → variant → ascend level (1..6) → value. */
  ascendByLevel: Record<string, Record<string, Record<string, Record<string, number>>>>;
  levelRules: { maxLevel: number; ascendMinLevel: number };
};
const STAT_RANGES = statRanges as unknown as StatRanges;

/** The gear card's stat-key display order: by stat, percent before flat. */
function byStatKey(a: string, b: string): number {
  const [ia, ka] = a.split(":");
  const [ib, kb] = b.split(":");
  return byStatOrder(Number(ia), Number(ib)) || (ka === "pct" ? 0 : 1) - (kb === "pct" ? 0 : 1);
}

/** Every substat kind the game rolls, in the gear card's display order
 *  (`STAT_ORDER`, percent before flat) — read off the range table
 *  so a new kind after an update shows up without a code change. */
export const SUB_KEYS: string[] = Object.keys(
  STAT_RANGES.sub[String(Math.max(...Object.keys(STAT_RANGES.sub).map(Number)))] ?? {},
).sort(byStatKey);

/** Every legal main-stat kind across all slots, same order as `SUB_KEYS`. */
export const MAIN_KEYS: string[] = [
  ...new Set(Object.values(ART.mainStats as Record<string, string[]>).flat()),
].sort(byStatKey);

/** Every ascension-bonus kind across all slots, same order as `SUB_KEYS` —
 *  the whole vocabulary a collection can be filtered by (`ascendOptions` is
 *  the per-slot cut of the same table). */
export const ASCEND_KEYS: string[] = [
  ...new Set(
    Object.values(STAT_RANGES.ascend).flatMap((byRank) =>
      Object.values(byRank).flatMap((byVar) => Object.keys(byVar)),
    ),
  ),
].sort(byStatKey);

/** The game's upgrade gates (distilled reference `levelRules`). */
export const MAX_LEVEL = STAT_RANGES.levelRules?.maxLevel ?? 16;
export const ASCEND_MIN_LEVEL = STAT_RANGES.levelRules?.ascendMinLevel ?? 12;

/** The highest gear rank the range tables cover (glyphs/mains grow with it) —
 *  the theorycraft sliders bound to it, since a floor is a "what if every
 *  piece were glyphed this well" and rank 6 is the ceiling. */
export const MAX_RANK = Math.max(...Object.keys(STAT_RANGES.glyph).map(Number));

/** A glyphable kind's value band AT A GEAR RANK: the common-glyph ceiling
 *  (`normalMax`) and the real ceiling including rarer glyphs (`realMax`). A
 *  glyph also carries a rank that caps which gear it fits — a rank-N glyph
 *  goes only on gear of rank ≤ N — so a piece's own rank IS the glyph
 *  ceiling for it. Absent (crit kinds) → null. */
export function glyphBand(key: string, rank: number = MAX_RANK): GlyphBand | null {
  const clamped = Math.min(Math.max(rank, 1), MAX_RANK);
  return (
    STAT_RANGES.glyph[String(clamped)]?.[key] ?? STAT_RANGES.glyph[String(MAX_RANK)]?.[key] ?? null
  );
}

/** Whether a substat's glyph is ENHANCED on a piece of `rank` — above the
 *  common ceiling, so a rare/epic/legendary glyph (false when there's no glyph
 *  or no band data). The boundary comes from the reference table at the piece's
 *  own rank — a glyph's rank caps which gear it fits, so the piece's rank IS
 *  the ceiling. */
export function glyphEnhanced(l: UiStatLine, rank: number): boolean {
  if (l.glyph <= 0) return false;
  const band = glyphBand(variantKeyOf(l.stat, l.flat), rank);
  if (!band) return false;
  return l.glyph > band.normalMax + 1e-9;
}

/** The slider ceiling for a glyph floor — the real max (rarer glyphs
 *  included), so the user can theorycraft the best achievable glyph. */
export function glyphSliderMax(key: string): number {
  return glyphBand(key)?.realMax ?? 0;
}

/** A sensible slider step per glyph kind: percent kinds step by 1%, flat HP
 *  by 25 (its values are coarse), everything else flat by 1. */
export function glyphStep(key: string): number {
  if (key.endsWith(":pct")) return 0.01;
  return key === "1:flat" ? 25 : 1;
}

/** Max primary-stat value for a slot's main-stat kind at the top rank — the
 *  reference the level-16 theorycraft's ceiling cues read. */
export function mainStatMax(slot: number, key: string, rank: number = MAX_RANK): number | null {
  return STAT_RANGES.main[String(rank)]?.[String(slot)]?.[key] ?? null;
}

/** Primary-stat value at a MILESTONE level (0/4/8/12/16) for rank + slot +
 *  main kind — deterministic game values, mined; null where the sample never
 *  held such a piece (the transform then skips that step, honest gap).
 *  Display twin of the Rust `GameRules::main_by_level` lookups. */
export function mainStatAtLevel(
  rank: number,
  slot: number,
  key: string,
  level: number,
): number | null {
  return STAT_RANGES.mainByLevel[String(rank)]?.[String(slot)]?.[key]?.[String(level)] ?? null;
}

/** Ascension-bonus value AT an ascend level (1..6) for slot + rank + stat —
 *  the by-level reference, with the per-slot+rank ceiling table as the
 *  cap-level fallback (mirrors Rust `value_at`). */
export function ascendValueAtLevel(
  slot: number,
  rank: number,
  key: string,
  ascLevel: number,
): number | null {
  const byLevel =
    STAT_RANGES.ascendByLevel[String(slot)]?.[String(rank)]?.[key]?.[String(ascLevel)];
  if (byLevel != null) return byLevel;
  return ascLevel === Math.min(rank, 6) ? ascendValue(slot, rank, key) : null;
}

/** The app-wide stat-variant key of a line — the vocabulary slot mains,
 *  glyph floors and ascension picks all speak. The id is the stat-block id
 *  (anomalous axes map back to ids 11..18). */
export function variantKeyOf(stat: number, flat: boolean): string {
  return `${axisToStatId(stat)}:${flat ? "flat" : "pct"}`;
}

/** "5.5%" / "750" — a variant-keyed value in its display unit. */
export function fmtVariantValue(key: string, value: number): string {
  return fmtShare(key.endsWith(":pct") || PERCENT_AXES.has(mainKeyAxis(key)), value);
}

/** Tolerant decode of the stored glyph floors (unknown kinds drop). */
export function normalizeGlyphs(raw: unknown): Record<string, GlyphFloor> {
  if (raw == null || typeof raw !== "object") return {};
  const out: Record<string, GlyphFloor> = {};
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!GLYPH_KEYS.includes(key) || v == null || typeof v !== "object") continue;
    const f = v as Partial<GlyphFloor>;
    out[key] = {
      value: typeof f.value === "number" && f.value >= 0 ? f.value : null,
      exact: f.exact === true,
    };
  }
  return out;
}

/** The value a glyph floor actually scores to, or null when it changes
 *  nothing. Exact ticked with an empty field means exactly 0 — strip the
 *  glyphs; a plain value means `max(real, value)`. */
export function effectiveGlyphFloor(f: GlyphFloor): number | null {
  if (f.value != null) return f.value;
  return f.exact ? 0 : null;
}

/** What makes the settings a theorycraft, one entry per setting that is on:
 *  glyph floors, the slots trying ascension stats (or none), and the two
 *  upgrade assumptions. */
export type TheorycraftSources = {
  glyphs: boolean;
  /** Slots with ascension stats to try, in the order they are stored. */
  ascendSlots: number[];
  /** Slots scored as never ascended. */
  ascendNoneSlots: number[];
  level16: boolean;
  maxAscension: boolean;
};

export function theorycraftSources(s: OptimizerSettings): TheorycraftSources {
  const slots = Object.entries(s.slots);
  return {
    glyphs: Object.values(s.glyphs).some((f) => effectiveGlyphFloor(f) != null),
    ascendSlots: slots.filter(([, c]) => c.ascend.length > 0).map(([k]) => Number(k)),
    ascendNoneSlots: slots.filter(([, c]) => c.ascendNone).map(([k]) => Number(k)),
    level16: s.pool.level16,
    maxAscension: s.pool.maxAscension,
  };
}

/** Whether the settings carry any piece-changing theorycraft — the cue to
 *  mark rendered pieces as theorycrafted variants. */
export function theorycraftActive(s: OptimizerSettings): boolean {
  const src = theorycraftSources(s);
  return (
    src.glyphs ||
    src.ascendSlots.length > 0 ||
    src.ascendNoneSlots.length > 0 ||
    src.level16 ||
    src.maxAscension
  );
}

/** The same settings with every theorycraft back at the champion as she
 *  is: the piece sources at their factory values, her masteries, blessing,
 *  relic and progress her own. `dropMaxBooked`: Max booked is a theorycraft
 *  only while it lifts a skill, which the caller knows. Everything else is
 *  left as it is. */
export function withoutTheorycraft(
  s: OptimizerSettings,
  dropMaxBooked: boolean,
): OptimizerSettings {
  return {
    ...s,
    glyphs: {},
    slots: Object.fromEntries(
      Object.entries(s.slots).map(([k, c]) => [k, { ...c, ascend: [], ascendNone: false }]),
    ),
    pool: { ...s.pool, level16: false, maxAscension: false },
    masteries: null,
    blessingId: null,
    blessingGrade: null,
    relicId: null,
    relicLevel: null,
    stonePicks: null,
    maxAscended: false,
    ascendedLevel: null,
    ascendedRank: null,
    ascendedAscension: null,
    damage: dropMaxBooked ? { ...s.damage, maxBooked: false } : s.damage,
  };
}

/** The legal ascension bonus stats for a slot (any rank) — the variants the
 *  reference table has ever observed there. Display order = GLYPH_KEYS then
 *  crit variants. */
export function ascendOptions(slot: number): string[] {
  const byRank = STAT_RANGES.ascend[String(slot)];
  if (!byRank) return [];
  const keys = new Set<string>();
  for (const byVar of Object.values(byRank)) for (const k of Object.keys(byVar)) keys.add(k);
  const order = [...GLYPH_KEYS, "7:pct", "8:pct"];
  return [...keys].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
}

/** The ascension-bonus VALUE for a slot + rank + stat, from the reference
 *  table (percent = fraction). Null when that combination was never observed
 *  (the stat isn't a legal ascension there, or the rank is too low). */
export function ascendValue(slot: number, rank: number, key: string): number | null {
  return STAT_RANGES.ascend[String(slot)]?.[String(rank)]?.[key] ?? null;
}

/** The upgrade state a theorycrafted piece is shown at: its (level, ascend
 *  level). Solver twin of Rust `PieceShape`. */
export type PieceShape = { level: number; ascend: number };

/** Display twin of Rust `harming_axes`: axes where MORE can hurt this run —
 *  a stat max ceiling, plus HP under a flat-shield Damage run (the solver's
 *  one sanctioned decreasing dependence). On these axes the upgrade
 *  transforms offer the intermediate steps as competing variants instead of
 *  jumping to the max. */
export function harmingAxes(s: OptimizerSettings): boolean[] {
  // Full solver width, like the Rust twin — today's consumers only index
  // classic axes (mains/ascensions), but the mirror must not drift.
  const harm = s.stats.map((c) => c.max != null);
  if (s.damage.ownShieldFlat > 0) harm[HP_AXIS] = true;
  return harm;
}

/** Which halves of a piece's implied upgrade shape are a CEILING — the
 *  harming-axis grid is in play, so the lower steps compete in the search
 *  and the shown max is "up to", not a commitment. Twin of Rust
 *  `theorycraft_variants`' grid trigger. Null = nothing shown competes (the
 *  shape, if any, is exactly what the run scores). */
export type ShapeCeiling = { level: boolean; ascend: boolean };
export function shapeCeiling(piece: UiPiece, s: OptimizerSettings): ShapeCeiling | null {
  const shape = impliedShape(piece, s);
  if (shape == null) return null;
  const harm = harmingAxes(s);
  const level =
    shape.level > piece.level && piece.mainKey != null && harm[mainKeyAxis(piece.mainKey)];
  const own = piece.lines.find((l) => l.kind === "ascend");
  const ascend = shape.ascend > piece.ascendLevel && own != null && harm[own.stat];
  return level || ascend ? { level, ascend } : null;
}

/** The upgrade state the pool transforms aim a piece at — the pre-run
 *  display state (the solver's CHOSEN shape wins once a build exists).
 *  Level 16 under `level16` (or just the ascension gate under
 *  `maxAscension` alone); the rank-cap ascend level for a piece that has an
 *  ascension stat to raise. A step the reference tables don't know keeps
 *  the real state — same honesty as the Rust side. Null = untouched. */
export function impliedShape(piece: UiPiece, s: OptimizerSettings): PieceShape | null {
  let level = piece.level;
  // "No ascension" scores the piece as never ascended.
  const none = s.slots[String(piece.slot)]?.ascendNone === true;
  let ascend = none ? 0 : piece.ascendLevel;
  const target = s.pool.level16
    ? MAX_LEVEL
    : s.pool.maxAscension && piece.level < ASCEND_MIN_LEVEL
      ? ASCEND_MIN_LEVEL
      : null;
  if (
    target != null &&
    target > piece.level &&
    piece.mainKey != null &&
    mainStatAtLevel(piece.rank, piece.slot, piece.mainKey, target) != null
  ) {
    level = target;
  }
  if (s.pool.maxAscension && level >= ASCEND_MIN_LEVEL) {
    const cap = Math.min(piece.rank, 6);
    const own = piece.lines.find((l) => l.kind === "ascend");
    // Slot picks NARROW (mirrors Rust): an own stat outside the picks
    // rests at its real level instead of showing raised.
    const picks = s.slots[String(piece.slot)]?.ascend ?? [];
    const ownPickable =
      own != null && (picks.length === 0 || picks.includes(variantKeyOf(own.stat, own.flat)));
    if (
      !none &&
      own != null &&
      ownPickable &&
      cap > piece.ascendLevel &&
      ascendValueAtLevel(piece.slot, piece.rank, variantKeyOf(own.stat, own.flat), cap) != null
    ) {
      ascend = cap;
    }
  }
  return level !== piece.level || ascend !== piece.ascendLevel ? { level, ascend } : null;
}

/** `piece` moved to `shape`: the primary swapped to its milestone value
 *  (mythical extras riding along) and the piece's OWN ascension bonus
 *  revalued at the shape's ascend level. The returned piece carries the
 *  shape as its level/ascendLevel, so cards show the theorycrafted state. */
function pieceWithShape(piece: UiPiece, shape: PieceShape): UiPiece {
  let lines = piece.lines;
  if (shape.level !== piece.level && piece.mainKey != null) {
    const target = mainStatAtLevel(piece.rank, piece.slot, piece.mainKey, shape.level);
    if (target != null) {
      lines = lines.map((l) => {
        if (l.kind !== "primary") return l;
        // The pure stat share moves; glyph/myth extras stay.
        const pure = l.value - l.glyph - l.myth;
        return { ...l, value: target + l.value - pure };
      });
    }
  }
  if (shape.ascend < 1 && piece.ascendLevel > 0) {
    // Scored as never ascended ("No ascension"): the line is gone.
    lines = lines.filter((l) => l.kind !== "ascend");
  } else if (shape.ascend !== piece.ascendLevel) {
    lines = lines.map((l) => {
      if (l.kind !== "ascend") return l;
      const value = ascendValueAtLevel(
        piece.slot,
        piece.rank,
        variantKeyOf(l.stat, l.flat),
        shape.ascend,
      );
      return value == null ? l : { ...l, value, glyph: 0, myth: 0 };
    });
  }
  return { ...piece, lines, level: shape.level, ascendLevel: shape.ascend };
}

/** One candidate ascension stat swapped onto an (already shaped) piece, or
 *  null when the stat has no known value at `ascLevel` for the slot+rank —
 *  mirrors the Rust reroll: valued at the piece's SHOWN ascend level. */
function pieceWithAscension(piece: UiPiece, key: string, ascLevel: number): UiPiece | null {
  const value = ascendValueAtLevel(piece.slot, piece.rank, key, ascLevel);
  if (value == null || ascLevel < 1) return null;
  const at = piece.lines.findIndex((l) => l.kind === "ascend");
  const line = statLineOf(key, value, "ascend");
  const lines = [...piece.lines];
  if (at >= 0) lines[at] = line;
  else lines.push(line);
  return { ...piece, lines };
}

/** A piece with the glyph floors applied to its substats (no ascension
 *  change). A floor is capped by what a SAME-RANK glyph can reach on this
 *  piece — a rank-N piece can't carry a glyph above the rank-N ceiling — so
 *  the applied value never exceeds `glyphBand(key, piece.rank).realMax`.
 *  Returns the SAME object when nothing changes. */
export function glyphFlooredPiece(piece: UiPiece, s: OptimizerSettings): UiPiece {
  let changed = false;
  const lines = piece.lines.map((l) => {
    if (l.kind !== "sub") return l;
    const key = variantKeyOf(l.stat, l.flat);
    const floor = s.glyphs[key];
    if (floor == null) return l;
    const v = effectiveGlyphFloor(floor);
    if (v == null) return l;
    // The rank cap: a glyph on this piece can't exceed its rank's real max.
    const cap = glyphBand(key, piece.rank)?.realMax ?? v;
    const target = Math.min(v, cap);
    const scored = floor.exact ? target : Math.max(l.glyph, target);
    if (Math.abs(scored - l.glyph) < 1e-12) return l;
    changed = true;
    return { ...l, value: l.value - l.glyph + scored, glyph: scored };
  });
  return changed ? { ...piece, lines } : piece;
}

/** The piece as displayed for a run: glyph floors on substats, the upgrade
 *  shape (level + ascend level), and the ascension stat the solver CHOSE
 *  (`chosenAscend`, from the build) when the slot offered candidates.
 *
 *  `chosenShape` undefined = no build yet — the settings' IMPLIED shape
 *  applies (the state the transforms aim at); null = the solver explicitly
 *  kept the real state. Returns the SAME object when nothing changes.
 *  Display twin of Rust `pool::theorycraft_variants`. */
export function theorycraftPiece(
  piece: UiPiece,
  s: OptimizerSettings,
  chosenAscend?: string | null,
  chosenShape?: PieceShape | null,
): UiPiece {
  const shape = chosenShape !== undefined ? chosenShape : impliedShape(piece, s);
  let out = glyphFlooredPiece(piece, s);
  if (shape != null) out = pieceWithShape(out, shape);
  if (chosenAscend != null) {
    const withAsc = pieceWithAscension(out, chosenAscend, shape?.ascend ?? piece.ascendLevel);
    if (withAsc) out = withAsc;
  }
  return out;
}

/** Ordered tie-breaker key: "ehp", "damage" or a stat axis index. */
export type TieBreakKey = "ehp" | "damage" | number;

/** Every choosable tie breaker, in display order: the pseudo-stats first,
 *  then the axes. */
export const TIE_BREAK_OPTIONS: TieBreakKey[] = ["ehp", "damage", ...STAT_ORDER];

export function tieBreakLabel(key: TieBreakKey, t: TranslateFn): string {
  if (key === "ehp") return t("optimizer.ehp");
  if (key === "damage") return t("optimizer.damage");
  // Total over the solver axis space: the picker only offers classic axes,
  // but imported configs may carry any axis the solver accepts — including
  // an anomalous one, whose label is a catalog key.
  return solverAxisLabel(key, t);
}

/** Score-less run (no priority anywhere, pseudo-stats included): the FIRST
 *  tie breaker is the run's objective — eHP first scores pure eHP, Damage
 *  first pure expected damage, a stat first scores like that stat at 100% —
 *  and the later keys keep breaking its ties. Mirrors the Rust
 *  `solver_settings` promotion exactly; null = no promotion (something is
 *  scored, or nothing to promote). */
export function promotedTieBreak(s: OptimizerSettings): TieBreakKey | null {
  if (s.ehpPriority > 0) return null;
  if (s.damage.priority > 0) return null;
  if (s.stats.some((c) => c.priority > 0)) return null;
  return s.tieBreakers[0] ?? null;
}

/** Whether a run uses the Damage pseudo-stat at all: it has a priority, or it
 *  breaks ties (alone, it is then the goal: `promotedTieBreak`). Nothing else
 *  reads the picked skill and its crit reading. Rust still computes the
 *  damage of any run whose skill compiles, so a table asks this before it
 *  shows one. */
export function usesDamage(s: Pick<OptimizerSettings, "damage" | "tieBreakers">): boolean {
  return s.damage.priority > 0 || s.tieBreakers.includes("damage");
}

// Gear locking is by champion TAGS only — the
// game's per-artifact lock flag deliberately plays no role here, and the
// old rank/rarity floors added noise for no real pool control.
export type PoolConfig = {
  othersGear: boolean;
  excludedChampions: number[];
  /** App-own tags whose champions' gear stays untouched. */
  excludedTags: number[];
  /** TEAMS whose saved snapshots stay untouched — protects the snapshot's
   *  pieces WORN OR NOT (a protected build survives even while a piece rests
   *  in the vault), which is why this is not just more excluded champions.
   *  Team ids (`Teams.order`); a deleted team protects nothing. */
  excludedTeams: string[];
  /** Use ONLY gear carrying at least one of these tags (empty = the whole
   *  pool). ANDs with the Sets tab: sets say which bonus to build, this
   *  narrows which pieces may satisfy it. */
  onlyGearTags: number[];
  /** Never use gear carrying any of these tags. */
  neverGearTags: number[];
  /** Upgrade theorycraft: score every piece at level 16 — the main stat at
   *  its max, and the piece ascension-eligible. ONE control:
   *  leveling IS what maxes the main stat. */
  level16: boolean;
  /** Upgrade theorycraft: score pieces at their rank's max artifact
   *  ascension (rank caps the ascend level; ascension needs level 12). */
  maxAscension: boolean;
  /** Search UNCLAIMED inbox gear too. OFF by default:
   *  a build you cannot equip is not an answer to "what should
   *  I wear". On, it plans around a reward you are about to claim — which is
   *  a real thing to want, hence a switch rather than a hard exclusion. */
  inboxGear: boolean;
};

/** What the configured enemy IS — three-way
 *  (replacing the boss/champion boolean): a boss (PvE, boss-gated branches
 *  on), a wave/minion enemy (PvE trash, minion-gated branches on), or a
 *  PvP champion. Besides the formula gates, the kind selects which
 *  anomalous dealt-damage substats the Damage objective folds in:
 *  boss → PvE ⚔ + Boss ⚔, wave → PvE ⚔, pvp → PvP ⚔. */
export type EnemyKind = "boss" | "wave" | "pvp";

/** The three kinds in the order the Enemy card offers them, and what each is
 *  CALLED — UI vocabulary, shared so Settings and the card cannot drift. */
export const ENEMY_KINDS: EnemyKind[] = ["boss", "wave", "pvp"];
export function enemyKindLabel(kind: EnemyKind, t: TranslateFn): string {
  return t(`enemy.kind.${kind}`);
}

/**
 * THE ENEMY a scenario is scored against — one document (where a fight is and who is fought there are the same thing):
 *
 *  - WHERE it is (`place`), which sets the Observatory area, the dungeon
 *    flag and, for a team, where the team RUNS (`Team.battle.place` is the
 *    same value, laid in for a linked member);
 *  - what FILLED the numbers (`source`) — the place's own line-up, a named
 *    numbers enemy, an archived battle — or nothing, for numbers typed by
 *    hand;
 *  - the numbers themselves, always editable whatever filled them.
 *
 * The stage picker lists places, and the champions on a place are read from
 * the corpus; a NAMED numbers enemy is the one kind of enemy no picker can
 * list — a kind of opponent stated outright ("Sturdy") — so it stands beside
 * the place's chips on the same row, and the numbers say what they say
 * wherever the fight is.
 *
 * DEF drives the mitigation curve (and what ignore-DEF is worth), HP is what
 * enemy-max-HP formulas read, level feeds level-reading formulas. `kind` is
 * the three-way enemy identity; null = not chosen yet, which leaves gated
 * branches out as "situational" (the honest floor) and folds no anomalous
 * axis. The Rust solver reads the numbers and ignores `place` and `source`.
 */
export type EnemyConfig = {
  /** WHERE the enemy is — the same `FightPlace` a team's battle holds. null
   *  = Nowhere: numbers only, no area, no driver. */
  place: FightPlace | null;
  /** What filled the numbers; null = typed by hand. `enemyEdited` says
   *  whether they still match it. */
  source: EnemySource | null;
  hp: number;
  def: number;
  level: number;
  /** Enemy ATK — feeds ATK-comparison damage gates (Taras A2's
   *  double-vs-attackers) and target-ATK-scaled formulas; one value serves
   *  the total and base reads (a custom enemy has no gear split).
   *  0 = not set → such gates take their floor branch. */
  atk: number;
  /** Never "none": a scenario always fights SOME kind
   *  of enemy, and Wave enemy is the default when nothing names one. */
  kind: EnemyKind;
  /** Whether the fight is DUNGEON content — orthogonal to `kind` (a dungeon
   *  boss is both), so it adds the Dungeon anomalous axes on top of the
   *  kind's. */
  dungeon: boolean;
  /** Its hits land on the WHOLE team: what the
   *  champion's damage-taken cuts against such hits read — Blastproof, the
   *  Stalwart and Defiant sets. Off = one target. Rust `UiEnemy::hits_aoe`. */
  hitsAoe: boolean;
  /** DEF DESTROYED on the enemy at cast, a FRACTION of its base DEF (Harima
   *  & co. take 15% of base per landed cast, up to the skill's ceiling —
   *  `combat-rules.md`). Permanent for the fight; sums with the Decrease DEF
   *  debuff and the Cruelty shred on the base sheet (Rust
   *  `UiEnemy::live_def`). */
  defDestroyed: number;
  /** The CRUELTY blessing's shred on the enemy at cast, a FRACTION of its
   *  base DEF (≈4% per hit; the blessing stops at 40% on a wave enemy, 20%
   *  on a boss — `crueltyCap`). Stat-only in the game, never an effect
   *  row, so it is its own knob. */
  cruelty: number;
  /** The ENEMY's Ignore DEF as an attacker (a fraction — Savage & co.):
   *  what eHP against THIS attacker discounts our DEF by. Attacker-side
   *  only; it never touches our sheet, as ours never touches theirs. */
  ignoreDef: number;
  /** The enemy's HP at cast as a FRACTION of its max HP (1 = full) — what
   *  target-HP% skills and masteries (Single Out) read; `hp` stays max. */
  hpFrac: number;
  /** The enemy's own SPEED, RESISTANCE and ACCURACY.
   *  Descriptive, like `atk`: they state what the target IS, and nothing here
   *  ever writes our champion's minima — the Stats column derives those from
   *  these numbers when the user clicks it (their RES → the ACC we need,
   *  their SPD → the speed that beats them). 0 = not stated. */
  spd: number;
  res: number;
  acc: number;
  /** The target's clamp on damage that SCALES ON ITS MAX HP, as a FRACTION
   *  of its max HP — the boss "Almighty …" passives. null = no clamp (wave
   *  enemies and PvP champions carry no such passive, and an unchosen kind
   *  must not invent one). Defaults follow the kind via
   *  [`maxHpCapDefault`]; the user overrides it because the value is
   *  per-boss (10% legacy, 5% modern) and only they know which they fight. */
  maxHpCap: number | null;
  /** The same clamp stated in HP instead of as a share of the target's max HP
   *  — the SECOND cap shape (SSOT `_maxHpDamageCapFlatComment`): the Demon
   *  Lord's flat 75,000, the Chimera's 100,000–200,000 by difficulty. null =
   *  the target states no absolute cap. Exactly one of the two is set for a
   *  real boss; when both are, the STRICTER binds, so the estimate stays a
   *  ceiling either way. A fraction cannot express these — 10% of a
   *  Nightmare Chimera's 1.195 billion HP is ~660× its real 180,000 cap. */
  maxHpCapFlat: number | null;
  /** Whether `maxHpCapFlat` clamps the INITIAL formula value rather than the
   *  finished hit — true only for the Chimera, the one cap family whose
   *  description says "Initial incoming damage". The multiplier chain then
   *  scales the capped base, so a real hit exceeds the stated cap.
   *
   *  REQUIRED, not optional: it is only meaningful beside `maxHpCapFlat`, and
   *  every site that writes one must answer for the other — an optional field
   *  is exactly how a stage pick came to set the cap and leave this stale. */
  maxHpCapFlatIsInitial: boolean;
};

/** The Cruelty blessing's own ceiling on the shred it accumulates, by target
 *  kind (Rust has no twin: the cap is enforced at input, the solver reads
 *  the fraction it is given). Measured live — a boss head clamps
 *  at exactly 20.00%; the wave/PvP figure is the blessing's text. */
export function crueltyCap(kind: EnemyKind | null): number {
  return kind === "boss" ? 0.2 : 0.4;
}

/** What a kind's max-HP damage clamp starts at (SSOT
 *  `battle.combat.maxHpDamageCap`) — the boss "Almighty …" passives, which
 *  only bosses carry. null = no clamp: wave enemies and PvP champions have
 *  no such passive, and an unchosen kind must not invent one.
 *
 *  A DEFAULT, not a rule: the game runs two cap values (10% on the legacy
 *  dungeon/Doom-Tower/Hydra roster, 5% on the Guardian-era one), and which
 *  one applies is a property of the boss the user is actually fighting. The
 *  card offers the field so they can say. See
 *  docs/reference/data/max-hp-damage-caps.md. */
export function maxHpCapDefault(kind: EnemyKind | null): number | null {
  if (kind == null) return null;
  const caps = gameSurface.battle.combat.maxHpDamageCap as Record<string, number | null>;
  return caps[kind] ?? null;
}

/** The ABSOLUTE max-HP damage cap in HP for a target at `level`, read off the
 *  `[maxLevel, cap]` bands the corpus answers with (`HeroBaseStats.maxHpCapFlat`).
 *
 *  The rule is the passive's own: the first band whose `maxLevel` is at least
 *  this level wins (`ownersLevel>150&&ownersLevel<=200` → the 200 band), and a
 *  level past the ladder takes the top band rather than falling off. With no
 *  level known it takes the STRICTEST band, so an unidentified tier reads as a
 *  floor rather than promising damage the fight may not pay. Mirrors Rust
 *  `max_hp_cap_flat_for_type`. */
export function maxHpCapFlatAt(
  bands: readonly (readonly [number, number])[] | null | undefined,
  level: number | null | undefined,
): number | null {
  if (bands == null || bands.length === 0) return null;
  if (level == null) return Math.min(...bands.map(([, cap]) => cap));
  const band = bands.find(([maxLevel]) => level <= maxLevel) ?? bands[bands.length - 1];
  return band[1];
}

/** The content modes an enemy kind sits in — a boss is PvE content WITH the
 *  boss tag. Dungeon is orthogonal (a dungeon boss is both), so it rides
 *  the scenario's own flag rather than the kind. */
const KIND_CONTENTS: Record<EnemyKind, string[]> = {
  boss: ["pve", "boss"],
  wave: ["pve"],
  pvp: ["pvp"],
};

/** Anomalous axes (ANOM space 0..7) a scenario folds for one direction —
 *  "dealt" into the Damage objective (× 1 + Σ), "taken" into eHP
 *  (÷ 1 − Σ). DERIVED from the SSOT's content/direction fields, so a new
 *  stat or a mapping change is a data edit; the Rust side transcribes the
 *  same rule as id arithmetic (`UiEnemy::anom_axes`, pinned against this
 *  table by a src-tauri test). No kind chosen folds nothing — the honest
 *  unknown — dungeon flag or not. */
export function foldedAnomAxes(
  kind: EnemyKind | null,
  direction: "dealt" | "taken",
  dungeon = false,
): number[] {
  if (kind == null || ANOM_KINDS == null) return [];
  const contents = [...KIND_CONTENTS[kind], ...(dungeon ? ["dungeon"] : [])];
  return Object.entries(ANOM_KINDS)
    .filter(([, e]) => e.direction === direction && contents.includes(e.content))
    .map(([id]) => (statIdToAxis(Number(id)) ?? NaN) - ANOM_BASE)
    .filter((a) => a >= 0 && a < ANOM_COUNT)
    .sort((a, b) => a - b);
}

/** The smallest damage-taken denominator any reading divides by. Mirror of
 *  Rust `TAKEN_FLOOR`: the factor `1 − Σ taken` has a pole at Σ = 1, and
 *  nothing may divide by the raw denominator. */
const TAKEN_FLOOR = 0.05;

/** The scenario's damage-TAKEN reduction, as the fraction `ehp()` wants —
 *  the anomalous "decreases damage taken" axes this fight folds, summed off
 *  their pole, times the champion's OWN Weaken/Strengthen.
 *
 *  eHP is the whole reason this exists: a damage-taken modifier is its own
 *  factor in the hit's product, beside DEF mitigation, so surviving power is
 *  `ehp(HP, DEF) / ((1 − Σ) × own taken)`. The solver scores exactly that
 *  (Rust `ehp_at` / `Settings::taken_factor`), so every eHP NUMBER the UI
 *  prints — Current, a build's column, the reference row — has to fold the
 *  same, or a build that wins on 🛡 substats ranks above one the table shows
 *  with more eHP.
 *
 *  `anom` is ANOM-space (0..7): worn-gear totals for Current, a build's
 *  anomalous slice for a build. */
export function takenReduction(
  scenario: {
    enemy: { kind: EnemyKind | null; dungeon: boolean };
    ownEffects?: EffectPick[];
    enemyEffects?: EffectPick[];
    ownShield?: number;
    ownShieldFlat?: number;
  },
  anom: number[],
  sets?: { cut: number; shield: number },
): number {
  const { enemy } = scenario;
  const sum = foldedAnomAxes(enemy.kind, "taken", enemy.dungeon).reduce(
    (total, i) => total + Math.max(0, anom[i] ?? 0),
    0,
  );
  const own = ownEhpFold(scenario.ownEffects ?? []);
  // A % shield soaks that share more; the enemy's ATK buff/debuff scales
  // what it lands — Rust `solver_settings`, the same two constants. A flat
  // shield is a size, not a share, and stays Damage's.
  const shield = (scenario.ownShieldFlat ?? 0) > 0 ? 0 : Math.max(0, scenario.ownShield ?? 0);
  const enemyAtk = enemyAtkMult(scenario.enemyEffects ?? []);
  // `ehp()` takes the reduction, Rust keeps the factor; they are the same
  // clamp read from opposite ends.
  // A build's set cut joins the sum, its set shield divides after the clamp
  // — Rust `Settings::taken_at`, in that order.
  const cut = Math.max(0, sets?.cut ?? 0);
  const setShield = Math.max(0, sets?.shield ?? 0);
  return (
    1 -
    Math.max(TAKEN_FLOOR, ((1 - sum - cut) * own.takenMult * enemyAtk) / (1 + shield)) /
      (1 + setShield)
  );
}

/** eHP as the SOLVER reads it in this scenario — the one display twin of
 *  Rust `ehp_at`: the DEF curve on the champion's DEF as the attacker sees
 *  it (the enemy's Ignore DEF, our own DEF buff/debuff — Rust
 *  `Settings::ehp_def_scale`), divided by the damage-taken fold. Every eHP
 *  number printed beside a solver number goes through here. */
export function scenarioEhp(
  scenario: { enemy: EnemyConfig; ownEffects?: EffectPick[] },
  hp: number,
  def: number,
  anom: number[],
  /** A build's set cut and shield share (its internal axes); absent = none. */
  sets?: { cut: number; shield: number },
): number {
  const own = ownEhpFold(scenario.ownEffects ?? []);
  const defScale = (1 - Math.min(1, Math.max(0, scenario.enemy.ignoreDef))) * own.defMult;
  return ehp(hp, def, 1 - defScale, takenReduction(scenario, anom, sets));
}

/** The ENEMY's ATK as its picked effects leave it, a multiplier on what it
 *  lands (fractions of its sheet that SUM, floored at 0) — Rust
 *  `fold_status_effects(...).enemy_mults[ATK]`. */
export function enemyAtkMult(picks: EffectPick[]): number {
  let delta = 0;
  for (const p of picks) {
    const info = STATUS_EFFECT_BY_KEY.get(p.key);
    if (info == null || p.tier == null) continue;
    if (info.enemyChannel === "enemyStatMult" && info.statAxis === ATK_AXIS)
      delta += info.invert ? -p.tier : p.tier;
  }
  return Math.max(0, 1 + delta);
}

/** The champion's OWN Scenario effects as eHP reads them: her DEF
 *  buff/debuff (fractions of the sheet that SUM — `combat-rules.md`) and
 *  her Weaken/Strengthen (a multiplier on what she takes). Display twin of
 *  the own-side half of Rust `fold_status_effects` that `solver_settings`
 *  hands eHP. */
export function ownEhpFold(picks: EffectPick[]): { defMult: number; takenMult: number } {
  let defDelta = 0;
  let takenMult = 1;
  for (const p of picks) {
    const info = STATUS_EFFECT_BY_KEY.get(p.key);
    if (info == null || p.tier == null) continue;
    const delta = info.invert ? -p.tier : p.tier;
    if (info.ownChannel === "ownStatMult" && info.statAxis === DEF_AXIS) defDelta += delta;
    else if (info.ownChannel === "ehpTakenMult") takenMult *= 1 + delta;
  }
  return { defMult: Math.max(0, 1 + defDelta), takenMult };
}

/** The champion's OWN stat buffs and debuffs from the Scenario, as the
 *  stats on screen count them (a picked Increase SPD
 *  30% is in the SPD the Min reads). Per core axis: a multiplier on the
 *  sheet — stat effects are fractions of the pre-buff sheet that SUM
 *  (`combat-rules.md`) — and the crit effects' flat points. Display twin of
 *  the own-side `fold_status_effects` that Rust `solver_settings` turns the
 *  Min/Max/cap rules with. */
export function ownStatFold(picks: EffectPick[]): { mults: number[]; add: number[] } {
  const mults = Array<number>(STAT_COUNT).fill(1);
  const add = Array<number>(STAT_COUNT).fill(0);
  for (const p of picks) {
    const info = STATUS_EFFECT_BY_KEY.get(p.key);
    if (info == null || p.tier == null || info.statAxis == null || info.statAxis >= STAT_COUNT)
      continue;
    const delta = info.invert ? -p.tier : p.tier;
    if (info.ownChannel === "ownStatMult") mults[info.statAxis] += delta;
    else if (info.ownChannel === "critDelta") add[info.statAxis] += delta;
  }
  return { mults: mults.map((m) => Math.max(0, m)), add };
}

/** The fold as the stat ROWS read it: a stat ticked "with buffs" takes the
 *  picks, every other stat stays plain — exactly what the search does with
 *  its Min/Max/Cap (Rust `solver_settings`). */
export function statReadingFold(s: {
  stats: StatConfig[];
  damage: { ownEffects?: EffectPick[] };
}): { mults: number[]; add: number[] } {
  const f = ownStatFold(s.damage.ownEffects ?? []);
  const on = (axis: number) => s.stats[axis]?.withBuffs === true;
  return {
    mults: f.mults.map((mult, axis) => (on(axis) ? mult : 1)),
    add: f.add.map((v, axis) => (on(axis) ? v : 0)),
  };
}

/** Whether the picks move this stat at all — where "with buffs" is offered. */
export function buffsTouch(fold: { mults: number[]; add: number[] }, axis: number): boolean {
  return (fold.mults[axis] ?? 1) !== 1 || (fold.add[axis] ?? 0) !== 0;
}

/** One stat with the champion's own Scenario buffs counted in. */
export function buffedStat(fold: { mults: number[]; add: number[] }, axis: number, v: number) {
  return v * (fold.mults[axis] ?? 1) + (fold.add[axis] ?? 0);
}

/** A core stat sheet with the champion's own Scenario buffs counted in. */
export function buffedCore(core: number[], fold: { mults: number[]; add: number[] }): number[] {
  return core.map((v, axis) => buffedStat(fold, axis, v));
}

/**
 * The parts of an enemy that NO target and no stage ever states — the fight's
 * circumstances rather than the enemy's sheet.
 *
 * There is deliberately no second set of shipped STATS here. A `DEFAULT_ENEMY` once
 * carried a full sheet (HP 140,000, DEF 4600) that sat under
 * every card as a base layer, which meant the app had two answers to "what does
 * a fresh card start at": this one and the configured Enemy defaults, whose
 * shipped Squishy says DEF 4500. They disagreed, and only the layering order
 * kept the wrong one off the screen. Now the numbers have ONE origin — the
 * Enemy defaults, resolved through `enemyDefaults`, which fall back to the
 * shipped Squishy in `shared/app-consts.json` — and this holds only what that
 * origin has no opinion about.
 *
 * `hpFrac: 1` is "at full HP", not a stat; the other three are conditions the
 * user sets per fight and no target carries.
 */
export const ENEMY_CIRCUMSTANCES = {
  dungeon: false,
  hitsAoe: false,
  defDestroyed: 0,
  cruelty: 0,
  hpFrac: 1,
} as const;

/**
 * An UNAIMED fight: every stated number at "not stated", the caps at none.
 *
 * This is what a partial stored enemy is completed FROM — a hand-edited config,
 * or one written before a field existed. It is deliberately NOT the shipped
 * Squishy: filling a gap is not the same act as choosing a starting target, and
 * a decode that reaches for real numbers invents a fight the user never
 * configured (a plan missing `ignoreDef` would silently acquire 25%, and
 * `teamMode`/`queue` copy a plan's enemy straight into the scored settings).
 *
 * LEVEL is the one exception and takes the shipped value: the damage formulas
 * divide by it, so 0 is not a softer fight but a broken one — the same reason
 * `enemyDefaultsFor(null)` keeps a level while zeroing everything else.
 */
export const UNAIMED_ENEMY: EnemyConfig = {
  ...ENEMY_CIRCUMSTANCES,
  place: null,
  source: null,
  hp: 0,
  def: 0,
  atk: 0,
  spd: 0,
  res: 0,
  acc: 0,
  level: SQUISHY_LEVEL,
  // Nothing named: a Wave enemy (the kind is never "none").
  kind: "wave",
  ignoreDef: 0,
  // A wave enemy carries no clamp — `maxHpCapDefault("wave")`. Nor an
  // absolute one: that is a named boss's own property, never a kind's.
  maxHpCap: null,
  maxHpCapFlat: null,
  maxHpCapFlatIsInitial: false,
};

/**
 * The enemies most builds are actually aimed at, as one-click fills for the
 * Enemy card — the three shipped NAMED enemies.
 *
 * They differ in the two numbers that decide what gear is worth — DEF (the
 * mitigation curve) and the enemy's Ignore DEF (what makes your DEF worth
 * less) — so picking between them re-aims a run without touching anything
 * else on the card. Everything the enemy does not name is left exactly as
 * the user had it.
 *
 * SPD / RES / ACC describe the enemy the same way:
 * they are the ENEMY's numbers, never floors for our own champion. Picking an
 * enemy must not move a minimum the user typed — turning an enemy's RES into
 * the accuracy WE need is the Stats column's job, run by clicking it.
 *
 * ROUNDED on purpose (DEF to a hundred, HP to a thousand) rather than carrying
 * the exact sheet they were read off. A named numbers enemy is "the kind of
 * enemy I am building against", not one champion at one moment — a real
 * opponent's numbers move with its gear anyway, so the extra digits would be
 * false precision.
 *
 * `label` is the catalog key of the name: `namedEnemies` puts the name in,
 * in the app's language.
 */
export const BUILT_IN_ENEMIES: (Omit<NamedEnemy, "label"> & { label: I18nKey })[] = [
  // The shipped Squishy's numbers come from `shared/app-consts.json`, the ONE
  // place they live: Rust's `EnemyDefaults::default()` reads the same symbols,
  // so re-aiming this enemy moves both languages at once. The other two are
  // TS-only — nothing on the Rust side starts from them.
  {
    id: "squishy",
    label: "enemy.builtInSquishy",
    hidden: false,
    place: null,
    round: null,
    who: null,
    numbers: {
      def: SQUISHY_DEF,
      hp: SQUISHY_HP,
      atk: SQUISHY_ATK,
      level: SQUISHY_LEVEL,
      kind: "pvp",
      ignore_def: SQUISHY_IGNORE_DEF,
      max_hp_cap: null,
      spd: SQUISHY_SPD,
      res: SQUISHY_RES,
      acc: SQUISHY_ACC,
    },
  },
  {
    id: "sturdy",
    label: "enemy.builtInSturdy",
    hidden: false,
    place: null,
    round: null,
    who: null,
    numbers: {
      def: 6000,
      hp: 175_000,
      atk: 7000,
      level: 60,
      kind: "pvp",
      ignore_def: 0.5,
      max_hp_cap: null,
      spd: 300,
      res: 700,
      acc: 500,
    },
  },
  {
    id: "tanky",
    label: "enemy.builtInTanky",
    hidden: false,
    place: null,
    round: null,
    who: null,
    numbers: {
      def: 7500,
      hp: 155_000,
      atk: 9000,
      level: 60,
      kind: "pvp",
      ignore_def: 0.5,
      max_hp_cap: null,
      spd: 400,
      res: 900,
      acc: 700,
    },
  },
];

const BUILT_IN_ENEMY_IDS = new Set(BUILT_IN_ENEMIES.map((e) => e.id));

/** A built-in enemy can be renamed and hidden, but never removed or re-aimed
 *  — its stable `id` is what says so, since the label is editable. */
export const isBuiltInEnemy = (e: Pick<NamedEnemy, "id">) => BUILT_IN_ENEMY_IDS.has(e.id);

/** A fresh id for an enemy the user makes — stable for its life, unlike its
 *  label, so a scenario can point at it by id. */
export const newEnemyId = () => `enemy-${Date.now().toString(36)}-${uid()}`;

/**
 * EVERY named enemy, built-ins included.
 *
 * The three built-in ones are always here whatever the file says, and always at
 * THE SHIPPED NUMBERS: they are fixed, so a stored copy
 * of one is not an override to honour but a leftover from when they were
 * editable — and honouring it is exactly how an old config kept showing ATK 0
 * and Ignore DEF 0 after the shipped values changed. Only `hidden` is read back
 * off a stored built-in, because hiding is the one thing about one the user
 * still decides.
 *
 * Includes HIDDEN enemies — hiding is a UI concern and Settings has to list
 * them to offer them back. Menus filter with `visibleNamedEnemies`.
 *
 * THE ONLY place the shipped three's numbers live. Rust stores the list as
 * written and does not resolve it (`appconfig::Config::enemies`): a second
 * copy of these numbers on that side would drift from this one with nothing
 * holding the two in step, and nothing over there reads them.
 */
export function namedEnemies(config: AppConfig | null | undefined): NamedEnemy[] {
  const stored = config?.enemies ?? [];
  return [
    ...BUILT_IN_ENEMIES.map((base) => ({
      ...base,
      // A built-in's name is the app's words, in the app's language.
      label: translateNow(base.label),
      hidden: stored.find((e) => e.id === base.id)?.hidden ?? base.hidden,
    })),
    ...stored.filter((e) => !isBuiltInEnemy(e)),
  ];
}

/** The enemies a MENU should offer — everything the user has not hidden. */
export function visibleNamedEnemies(config: AppConfig | null | undefined): NamedEnemy[] {
  return namedEnemies(config).filter((e) => !e.hidden);
}

/** One named enemy by id; null for an id the list no longer carries. */
export function namedEnemyById(
  config: AppConfig | null | undefined,
  id: string | null,
): NamedEnemy | null {
  return id == null ? null : (namedEnemies(config).find((e) => e.id === id) ?? null);
}

/**
 * WHICH named enemy the Enemy card currently states, if any — the ONE
 * read-back, shared by every surface that offers these enemies.
 *
 * By the id the fill recorded (`enemy.source`), never by matching numbers:
 * the card stays that enemy's after a hand edit — the chip reads "edited"
 * (`enemyEdited`) rather than dropping to "Custom" — and two enemies with the
 * same numbers are still two enemies.
 *
 * Searches EVERY enemy, hidden ones included — hiding decides what a menu
 * offers, not what the card is allowed to be honest about.
 */
export function activeNamedEnemy(
  config: AppConfig | null | undefined,
  settings: OptimizerSettings,
): NamedEnemy | null {
  const src = settings.damage.enemy.source;
  return src?.t === "named" ? namedEnemyById(config, src.id) : null;
}

/**
 * Whether the Enemy card's numbers still say what their source said: a
 * numbers enemy's own numbers, or the sheet a stage or a capture resolved to.
 * True once the user has typed over any of them — the chip stays pressed and
 * reads as edited, and re-pressing it refills.
 */
export function enemyEdited(
  config: AppConfig | null | undefined,
  settings: OptimizerSettings,
): boolean {
  const e = settings.damage.enemy;
  const src = e.source;
  if (src != null && src.t !== "named" && src.sheet != null) {
    // The six sheet axes, plus the two OTHER numbers a fill writes that the
    // user can type over: the level (the damage folds divide by it) and
    // Ignore DEF (a stage pick always writes 0 — no corpus carries it). Both
    // change the score, so leaving them out let the chip read as a clean fill
    // while the card no longer said what its source said. `kind` and the caps
    // are not here: the source does not record what it wrote for them, so
    // there is nothing to compare against.
    if (src.t === "stage") {
      if (src.who?.level != null && src.who.level !== e.level) return true;
      if (e.ignoreDef !== 0) return true;
    }
    return ENEMY_SHEET_AXES.some(([axis, key]) => {
      const v = src.sheet?.[axis];
      return v != null && sheetValue(axis, v) !== e[key];
    });
  }
  const named = activeNamedEnemy(config, settings);
  const n = named?.numbers;
  if (n == null) return false;
  return (
    n.def !== e.def ||
    n.hp !== e.hp ||
    n.ignore_def !== e.ignoreDef ||
    n.spd !== e.spd ||
    n.res !== e.res ||
    n.acc !== e.acc ||
    n.atk !== e.atk ||
    n.level !== e.level
  );
}

/** Which Enemy-card number each sheet axis states — the ONE list, read by
 *  the edit check here and written by the fill door (`enemy.ts`), so a fill
 *  and its edit check cannot disagree about which axes a fight states. */
export const ENEMY_SHEET_AXES: [number, "hp" | "def" | "atk" | "spd" | "res" | "acc"][] = [
  [HP_AXIS, "hp"],
  [DEF_AXIS, "def"],
  [ATK_AXIS, "atk"],
  [SPD_AXIS, "spd"],
  [RES_AXIS, "res"],
  [ACC_AXIS, "acc"],
];

/** A sheet value as the card stores it: whole, and HP floored at 1 rather
 *  than 0 because it divides in the HP-share formulas. */
export function sheetValue(axis: number, v: number): number {
  return Math.max(axis === HP_AXIS ? 1 : 0, Math.round(v));
}

/**
 * The enemy the Enemy defaults are aimed at, as the enemy itself — or null
 * for None / an enemy that no longer exists / a PLACED enemy, which cannot be
 * a default because its numbers need the corpus to resolve.
 *
 * This is what the defaults actually RESOLVE THROUGH: a named default follows
 * its enemy, so re-aiming one (or shipping new numbers for a built-in) re-aims
 * every card that starts from it, and a stale copy in an old config cannot pin
 * the card to numbers the enemy no longer states. The stored numbers are a
 * cache of this answer, kept so a Rust side that never resolves the id still
 * writes a complete fight.
 */
export function defaultEnemy(config: AppConfig | null | undefined): NamedEnemy | null {
  const want = config?.enemy?.default_enemy ?? "";
  if (want === "") return null;
  const named = namedEnemyById(config, want);
  return named?.numbers == null ? null : named;
}

/** The id the Enemy defaults are aimed at, or null for None and for an id
 *  that no longer belongs to a numbers enemy. */
export function defaultEnemyId(config: AppConfig | null | undefined): string | null {
  return defaultEnemy(config)?.id ?? null;
}

/**
 * The Enemy-defaults group with every field ANSWERED — the config's own
 * shape, minus the optionality an on-disk file is allowed.
 *
 * A stored `enemy` may omit `atk` or `max_hp_cap` (an older file, a hand-edited
 * one); a RESOLVED one never does, because resolving is exactly the act of
 * deciding what those absent keys mean. Naming it keeps a caller from having to
 * re-answer `?? 0` at every field it reads.
 */
export type ResolvedEnemyDefaults = Required<NonNullable<AppConfig["enemy"]>>;

/**
 * The Enemy-defaults numbers a named enemy seeds — everything it states, so
 * picking one re-aims the whole card in one act.
 *
 * `null` is "None": every stated number goes to ZERO —
 * an unaimed card, which scores no mitigation and no ATK gate. LEVEL is the
 * exception and stays as it was: the level formulas divide by it, so a level-0
 * enemy is not a softer fight but a broken one. `keepLevel` is that carried-over
 * level, and it is read ONLY for None — an enemy states its own.
 */
export function enemyDefaultsFor(
  named: NamedEnemy | null,
  keepLevel = SQUISHY_LEVEL,
): ResolvedEnemyDefaults {
  const n = named?.numbers;
  if (named == null || n == null)
    return {
      default_enemy: "",
      hp: 0,
      def: 0,
      atk: 0,
      spd: 0,
      res: 0,
      acc: 0,
      level: keepLevel,
      // "None" names no enemy — a Wave enemy (the kind is never empty).
      kind: "wave",
      ignore_def: 0,
      max_hp_cap: null,
      // A numbers enemy is a KIND of enemy, never a named boss, so none of
      // them states an absolute cap — that only arrives with a stage.
      max_hp_cap_flat: null,
    };
  return {
    default_enemy: named.id,
    hp: n.hp,
    def: n.def,
    atk: n.atk,
    spd: n.spd,
    res: n.res,
    acc: n.acc,
    level: n.level,
    kind: n.kind,
    ignore_def: n.ignore_def,
    // An enemy that states no clamp says so with `null` ("does not cap"), never
    // by leaving the key absent — absent is what `enemyDefaults` reads as
    // "follow the kind", and an enemy has already chosen its kind.
    max_hp_cap: n.max_hp_cap ?? null,
    max_hp_cap_flat: n.max_hp_cap_flat ?? null,
  };
}

/** A NEW numbers enemy's starting numbers: the user's own Enemy defaults, so
 *  "Add an enemy" begins at the fight they already told us they build against
 *  rather than at zeros they would have to fill in twice.
 *
 *  Takes the whole config and goes through `enemyDefaults`, so an aimed default
 *  seeds the RESOLVED numbers — the ones the card is showing — and never the
 *  stale copy an old config happens to cache beside the id. */
export function newNumbersEnemy(config: AppConfig | null | undefined, label: string): NamedEnemy {
  const e = enemyDefaults(config);
  return {
    id: newEnemyId(),
    label,
    hidden: false,
    place: null,
    round: null,
    who: null,
    numbers: {
      hp: e.hp,
      def: e.def,
      atk: e.atk,
      spd: e.spd,
      res: e.res,
      acc: e.acc,
      level: e.level,
      kind: e.kind,
      ignore_def: e.ignoreDef,
      max_hp_cap: e.maxHpCap,
      max_hp_cap_flat: e.maxHpCapFlat,
      max_hp_cap_flat_is_initial: e.maxHpCapFlatIsInitial ?? false,
    },
  };
}

/** A numbers enemy as the Enemy-card patch it fills. Everything it does not
 *  name is left exactly as the user had it; a placed enemy names nothing
 *  here — its numbers arrive through the stage resolve. */
export function namedEnemyPatch(named: NamedEnemy): Partial<EnemyConfig> {
  const n = named.numbers;
  if (n == null) return {};
  return {
    def: n.def,
    hp: n.hp,
    atk: n.atk,
    level: n.level,
    // Never empty: the config loader reads an old "not chosen" as "wave"
    // (`appconfig::migrate::enemy_kind_never_none`).
    kind: n.kind as EnemyKind,
    ignoreDef: n.ignore_def,
    spd: n.spd,
    res: n.res,
    acc: n.acc,
    maxHpCap: n.max_hp_cap ?? null,
    // A named enemy replaces the fight, so a boss's absolute cap must not
    // SURVIVE it: "Sturdy" is not the Chimera, and keeping 180,000 HP would
    // clamp an arena estimate with a number from another fight. It is the
    // enemy's OWN cap that lands — null for every one that states none.
    maxHpCapFlat: n.max_hp_cap_flat ?? null,
    maxHpCapFlatIsInitial: n.max_hp_cap_flat_is_initial ?? false,
  };
}

/** The crit reading of the Damage pseudo-stat. "crit" (default) scores the
 *  crit hit — the UI prefills a min C.RATE floor of 100% alongside; "avg"
 *  scores the expected hit from C.RATE × C.DMG; "never" scores the
 *  uncritted hit and reads neither crit stat (a champion that can't crit). */
export type CritMode = "crit" | "avg" | "never";
export const CRIT_MODES: CritMode[] = ["crit", "avg", "never"];

/** The Damage pseudo-stat's config. `skillTypeId` null = the champion's
 *  first damaging active skill ("A1"). */
export type DamageConfig = {
  priority: number;
  skillTypeId: number | null;
  critMode: CritMode;
  /** Shields on the champion at cast, as a FRACTION of Max HP (0 = none).
   *  Feeds shield-scaled skills (Titus A2) — %-of-HP for shields that grow
   *  with Max HP (Shield set & co.), which keeps HP neutral. */
  ownShield: number;
  /** FLAT shield value at cast (ally-cast shields that do NOT grow with
   *  the champion's HP). > 0 replaces the % value — gear HP then genuinely
   *  dilutes shield-scaled damage and the optimizer treats HP as harmful
   *  for it. The UI keeps exactly one of the two active. */
  ownShieldFlat: number;
  /** Count a worn set's shield (the Divine sets) in eHP, as if it were up.
   * Off by default: it lasts a few turns and is
   *  renewed. Rust `UiDamageConfig::set_shields`. */
  setShields: boolean;
  /** The champion's HP at cast as a FRACTION of Max HP (1 = full) — what
   *  HP_PERC skills and HP-gated masteries (Grim Resolve) read. */
  ownHp: number;
  /** Score every skill with all its books read (the default — a build is
   *  judged on the champion at her best; a theorycraft where she isn't
   *  there yet). Off = each skill at the level she has booked it to. */
  maxBooked: boolean;
  /** The skill rotation: every skill weighted by how
   *  often it is cast. null = only `skillTypeId` is scored — what a config
   *  saved before the rotation holds, and keeps. */
  rotation: RotationConfig | null;
  /** The enemy — where, what filled it, the numbers (`EnemyConfig`). */
  enemy: EnemyConfig;
  /** Per-effect Never/%/Always choices (Scenario tab), keyed by the grant
   *  skill id. Absent = the row's prefill applies (SSOT override, else
   *  decoded chance, else always) — edits win, the C.RATE idiom. */
  effects: Record<string, EffectSetting>;
  /** Status effects ON THE CHAMPION at cast (Increase ATK & co.) —
   *  key joins the SSOT catalogue, tier is the picked strength FRACTION. */
  ownEffects: EffectPick[];
  /** Status effects on the configured enemy. */
  enemyEffects: EffectPick[];
  /** Battle counts at cast for skills that ramp per buff/debuff carried,
   *  per dead ally, or per living enemy. */
  counts: CastCounts;
};

/** The Scenario count knobs. null = auto: buff/debuff counts follow the
 *  picked effects of that kind on that side (the picks ARE the scenario);
 *  the board is a full 5v5 with nobody dead. A number overrides — for
 *  buffs the catalogue doesn't carry (Shield, marks) or emptier boards.
 *  Mirrors Rust `UiCastCounts` (the resolution lives there). */
export type CastCounts = {
  ownBuffs: number | null;
  ownDebuffs: number | null;
  enemyBuffs: number | null;
  enemyDebuffs: number | null;
  aliveAllies: number | null;
  deadAllies: number | null;
  aliveEnemies: number | null;
  /** Battle so far (null = the start of the fight, 0): kills by the
   *  champion, uses of the scored skill, hits taken from the target, hits
   *  already landed on it — Kill Streak, Methodical, Delay Death, Ruthless
   *  Ambush. */
  kills: number | null;
  skillUses: number | null;
  hitsTaken: number | null;
  hitsOnTarget: number | null;
};

/** The board numbers the compile assumes when a count field is empty. */
export const DEFAULT_BOARD = { aliveAllies: 5, deadAllies: 0, aliveEnemies: 5 };

/** What an empty buff/debuff count field resolves to: the picked effects
 *  of that kind on that side (display twin of the Rust resolution). */
export function pickedKindCount(picks: EffectPick[], kind: "buff" | "debuff"): number {
  return picks.filter((p) => STATUS_EFFECT_BY_KEY.get(p.key)?.kind === kind).length;
}

/** One conditional effect's choice. `chance` is a FRACTION (0..1),
 *  meaningful in "chance" mode. */
export type EffectSetting = {
  mode: "never" | "chance" | "always";
  chance?: number;
};

/** One picked status effect (Scenario pickers). `tier` is null for
 *  effects without strength tiers (on/off entries like Stun). */
export type EffectPick = { key: string; tier: number | null };

/** One catalogue entry of the Scenario effect pickers (SSOT
 *  `battle.statusEffects` — strengths are user-provided battle numbers).
 *  Entries are SIDE-FREE — both pickers offer the whole catalogue; `scored`
 *  says per carrying side whether Damage scoring folds the effect. `icon`
 *  is the in-game sprite key (the battle board's icon key); `tiers` as
 *  FRACTIONS, empty = on/off. */
export type StatusEffectInfo = {
  key: string;
  name: string;
  kind: "buff" | "debuff" | "neutral";
  icon: string;
  tiers: number[];
  scored: { own: boolean; enemy: boolean };
  /** The game applies this effect to the numbers, but its magnitude has no
   *  clean capture yet (SSOT `pending`) — pickable, counted as an effect,
   *  and marked. */
  pending: boolean;
  /** The SSOT fold channels, verbatim — what `ownEhpFold` reads (the
   *  damage folds live in Rust). */
  ownChannel: string | null;
  enemyChannel: string | null;
  /** The gear axis a stat channel multiplies (null = not a stat effect). */
  statAxis: number | null;
  /** The tier subtracts (debuffs, Strengthen). */
  invert: boolean;
  /** A gear set's effect, named like a skill's one (the Shield set). */
  setBonus: boolean;
};

type RawStatusEffect = {
  key: string;
  name: string;
  kind: string;
  icon: string;
  tiers: number[];
  statKind?: number;
  invert?: boolean;
  pending?: boolean;
  ownChannel?: string;
  enemyChannel?: string;
  /** The status family's KindId, where it differs from the icon. */
  kindId?: string;
};

const RAW_STATUS_EFFECTS: RawStatusEffect[] =
  (gameSurface.battle as { statusEffects?: RawStatusEffect[] }).statusEffects ?? [];

export const STATUS_EFFECTS: StatusEffectInfo[] = RAW_STATUS_EFFECTS.map((e) => ({
  key: e.key,
  name: e.name,
  kind: e.kind === "debuff" ? "debuff" : "buff",
  icon: e.icon,
  tiers: e.tiers.map((t) => t / 100),
  scored: { own: e.ownChannel != null, enemy: e.enemyChannel != null },
  pending: e.pending === true,
  ownChannel: e.ownChannel ?? null,
  enemyChannel: e.enemyChannel ?? null,
  statAxis: e.statKind != null ? statIdToAxis(e.statKind) : null,
  invert: e.invert === true,
  setBonus: false,
}));

/** EVERY effect the game knows, for the Scenario pickers:
 *  the curated entries above — the ones with a fold — plus each
 *  status family none of them covers, keyed by its family name. Those fold
 *  nothing; picked, they are carried — counted as a buff or debuff and seen
 *  by the "if the target has …" conditions (Rust `status_folds` registers
 *  the same families). A family is covered when an entry names its KindId. */
const COVERED_KINDS = new Set(RAW_STATUS_EFFECTS.map((e) => e.kindId ?? e.icon));
export const SCENARIO_EFFECTS: StatusEffectInfo[] = [
  ...STATUS_EFFECTS,
  ...STATUS_FAMILIES.filter((f) => !COVERED_KINDS.has(f.kind)).map((f): StatusEffectInfo => ({
    key: f.family,
    name: f.label,
    kind: f.category,
    icon: effectIconId(f.family),
    tiers: [],
    scored: { own: false, enemy: false },
    pending: false,
    ownChannel: null,
    enemyChannel: null,
    statAxis: null,
    invert: false,
    setBonus: isSetEffect(f.family),
  })),
];

export const STATUS_EFFECT_BY_KEY = new Map(SCENARIO_EFFECTS.map((e) => [e.key, e]));

/** Prefill for the FLAT shield input (both the unit toggle and the
 *  shield-scaled-skill preselect). Deliberately huge:
 *  it reads as "the shield is always massive", which makes a
 *  shield-scaled skill rank gear by DEF-per-HP — the wall build — instead
 *  of pretending the shield term doesn't exist. Immediately editable. */
export const DEFAULT_FLAT_SHIELD = 3_000_000;

/** Prefill for the FLAT max-HP damage cap, when the user switches that field
 *  to HP. The Clan Boss's 75,000 — the flat cap most runs are aimed at, and
 *  the lowest of the ones the game states, so the prefill errs toward a floor
 *  rather than inventing damage. A stage pick overwrites it with the real
 *  boss's number; the field is editable either way. See
 *  docs/reference/data/max-hp-damage-caps.md. */
export const DEFAULT_FLAT_MAX_HP_CAP = 75_000;

/** The formula token for shields on the caster (the SSOT `vars` entry
 *  mapped to our `shieldsSum` slot) — how the picker recognizes a
 *  shield-scaled skill without hardcoding a game string. */
export const SHIELD_TOKEN: string =
  Object.entries(gameSurface.battle.formula.vars).find(([, slot]) => slot === "shieldsSum")?.[0] ??
  "";

/** Whether a skill's damage formulas read the caster's shield. */
export function readsShield(formulas: string[]): boolean {
  return SHIELD_TOKEN !== "" && formulas.some((f) => f.includes(SHIELD_TOKEN));
}

export function defaultCounts(): CastCounts {
  return {
    ownBuffs: null,
    ownDebuffs: null,
    enemyBuffs: null,
    enemyDebuffs: null,
    aliveAllies: null,
    deadAllies: null,
    aliveEnemies: null,
    kills: null,
    skillUses: null,
    hitsTaken: null,
    hitsOnTarget: null,
  };
}

export function defaultDamage(enemy?: EnemyConfig): DamageConfig {
  return {
    priority: 0,
    skillTypeId: null,
    critMode: "crit",
    ownShield: 0,
    ownShieldFlat: 0,
    setShields: false,
    ownHp: 1,
    maxBooked: true,
    rotation: { casts: {}, bothForms: false },
    // No enemy handed in means no fight was CHOSEN — every UI path passes the
    // configured defaults (`defaultSettingsFor(config)`), so the
    // bare call is the DECODE door (`mergeSettings`, `normalizeSlice`) filling
    // gaps in stored settings. That completes a fight, it does not choose one,
    // so it takes the unaimed shape rather than a shipped target's numbers:
    // an `ignoreDef` or a `kind` nobody stated must not arrive from a decode.
    //
    // HP is the exception, and the same one `normalizeDamage` makes: it
    // DIVIDES in the HP-share folds, so "not stated" cannot be 0 there.
    // (`UNAIMED_ENEMY` already keeps a real LEVEL, for that same reason.)
    enemy: { ...(enemy ?? { ...UNAIMED_ENEMY, hp: SQUISHY_HP }) },
    effects: {},
    ownEffects: [],
    enemyEffects: [],
    counts: defaultCounts(),
  };
}

/** Tolerant decode of one stored effect-pick list: keys must exist in the
 *  catalogue, tiers snap to a legal tier of that effect (null for on/off
 *  entries without tiers). */
function normalizeEffectPicks(raw: unknown): EffectPick[] {
  if (!Array.isArray(raw)) return [];
  const out: EffectPick[] = [];
  for (const p of raw) {
    if (p == null || typeof p !== "object") continue;
    const { key, tier } = p as Partial<EffectPick>;
    const info = typeof key === "string" ? STATUS_EFFECT_BY_KEY.get(key) : undefined;
    if (!info || out.some((x) => x.key === info.key)) continue;
    const t =
      typeof tier === "number" && info.tiers.includes(tier) ? tier : (info.tiers[0] ?? null);
    out.push({ key: info.key, tier: t });
  }
  return out;
}

/** Tolerant decode of stored counts: anything but a number reads as auto. */
function normalizeCounts(raw: unknown): CastCounts {
  return Object.fromEntries(
    Object.keys(defaultCounts()).map((k) => {
      const v = (raw as Record<string, unknown> | null | undefined)?.[k];
      return [k, typeof v === "number" && v >= 0 ? v : null];
    }),
  ) as CastCounts;
}

/** Tolerant decode of a stored rotation; anything not an object is "none". */
function normalizeRotation(raw: unknown): RotationConfig | null {
  if (raw == null || typeof raw !== "object") return null;
  const r = raw as Partial<RotationConfig>;
  const casts = Object.fromEntries(
    Object.entries(r.casts ?? {}).filter(([, v]) => typeof v === "number" && v >= 0),
  ) as Record<string, number>;
  return { casts, bothForms: r.bothForms === true };
}

/** Tolerant decode of a stored damage config. */
export function normalizeDamage(raw: unknown): DamageConfig {
  const base = defaultDamage();
  if (raw == null || typeof raw !== "object") return base;
  const d = raw as Partial<DamageConfig> & { enemy?: Partial<EnemyConfig> };
  return {
    priority: normalizePriority(d.priority),
    skillTypeId: typeof d.skillTypeId === "number" ? d.skillTypeId : null,
    critMode: CRIT_MODES.includes(d.critMode as CritMode) ? (d.critMode as CritMode) : "crit",
    ownShield: typeof d.ownShield === "number" && d.ownShield > 0 ? d.ownShield : 0,
    ownShieldFlat: typeof d.ownShieldFlat === "number" && d.ownShieldFlat > 0 ? d.ownShieldFlat : 0,
    // Opt-in: absent (every store before it) reads as off.
    setShields: d.setShields === true,
    ownHp: hpFraction(d.ownHp),
    // Only an explicit false turns it off — a stored config from before the
    // switch scored at max, and keeps doing so.
    maxBooked: d.maxBooked !== false,
    // A stored damage config without one scored a single skill, and still
    // does: absent is the live "no rotation", not a gap to fill.
    rotation: normalizeRotation(d.rotation),
    effects: Object.fromEntries(
      Object.entries(d.effects ?? {}).filter(
        ([, v]) =>
          v != null &&
          typeof v === "object" &&
          ["never", "chance", "always"].includes((v as EffectSetting).mode),
      ),
    ) as Record<string, EffectSetting>,
    ownEffects: normalizeEffectPicks((d as Partial<DamageConfig>).ownEffects),
    enemyEffects: normalizeEffectPicks((d as Partial<DamageConfig>).enemyEffects),
    counts: normalizeCounts(d.counts),
    enemy: {
      // A stored place is shape-guarded, never migrated here: the store
      // rewrites an older document on open (`src-tauri/src/migrations.rs`).
      place: normalizeFightPlace(d.enemy?.place),
      source: normalizeEnemySource(d.enemy?.source),
      // HP and LEVEL both DIVIDE in the folds, so neither may decode to 0 —
      // an unstated one falls back to the shipped target's number rather than
      // to the unaimed shape's "not stated". DEF has no such floor: 0 DEF is a
      // real fight, and inventing one would score mitigation nobody configured.
      hp: typeof d.enemy?.hp === "number" ? Math.max(1, d.enemy.hp) : SQUISHY_HP,
      def: typeof d.enemy?.def === "number" ? Math.max(0, d.enemy.def) : 0,
      level:
        typeof d.enemy?.level === "number" ? Math.max(1, Math.round(d.enemy.level)) : SQUISHY_LEVEL,
      atk: typeof d.enemy?.atk === "number" && d.enemy.atk > 0 ? d.enemy.atk : 0,
      // Same "0 = not stated" as ATK: a scenario stored before these existed
      // simply has none, and no default may be invented for it.
      spd: typeof d.enemy?.spd === "number" && d.enemy.spd > 0 ? d.enemy.spd : 0,
      res: typeof d.enemy?.res === "number" && d.enemy.res > 0 ? d.enemy.res : 0,
      acc: typeof d.enemy?.acc === "number" && d.enemy.acc > 0 ? d.enemy.acc : 0,
      kind: normalizeEnemyKind(d.enemy),
      dungeon: d.enemy?.dungeon === true,
      // Opt-in: absent (every store before it) reads as one target.
      hitsAoe: d.enemy?.hitsAoe === true,
      defDestroyed: fraction(d.enemy?.defDestroyed),
      cruelty: fraction(d.enemy?.cruelty),
      ignoreDef: fraction(d.enemy?.ignoreDef),
      hpFrac: hpFraction(d.enemy?.hpFrac),
      maxHpCap: maxHpCapValue(d.enemy, normalizeEnemyKind(d.enemy)),
      maxHpCapFlat: maxHpCapFlatValue(d.enemy),
      // Meaningless without a flat cap, so it is only ever true alongside one
      // — a stored `true` with no cap cannot make the solver fold nothing.
      maxHpCapFlatIsInitial:
        maxHpCapFlatValue(d.enemy) != null &&
        (d.enemy as { maxHpCapFlatIsInitial?: unknown } | null | undefined)
          ?.maxHpCapFlatIsInitial === true,
    },
  };
}

/** A stored HP-at-cast fraction. Floors at [`MIN_HP_FRAC`] like the inputs
 *  do: a unit at 0% HP is a DEAD unit, which is not a fight anyone scores —
 *  and it would divide HP_PERC reads by a sheet nobody has. Anything
 *  unstored reads as full. */
function hpFraction(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(MIN_HP_FRAC, v)) : 1;
}

/** The lowest HP at cast either side can be set to — a live unit, never a
 *  corpse. Shared by the Scenario inputs and the stored-settings normalizer
 *  so a preset can't carry what the field refuses to accept. */
export const MIN_HP_FRAC = 0.01;

/** A stored 0..1 fraction; anything else reads as none. */
function fraction(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** A stored max-HP damage clamp. An explicit number (including 0) is the
 *  user's call and survives; `null` stored is "no clamp" and also survives —
 *  only an ABSENT field falls back to the kind's default, so settings written
 *  before the field existed pick the cap up. */
function maxHpCapValue(e: unknown, kind: EnemyKind | null): number | null {
  const raw = (e as { maxHpCap?: unknown } | null | undefined)?.maxHpCap;
  if (raw === null) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.min(1, Math.max(0, raw));
  return maxHpCapDefault(kind);
}

/** A stored ABSOLUTE max-HP damage clamp, in HP. No kind default exists to
 *  fall back on — unlike the fractional cap, this one is a named boss's own
 *  number (the Demon Lord's 75,000, the Chimera's tier), so an absent field
 *  means "none stated" rather than "look one up". Negative reads as none;
 *  0 is a legitimate answer ("the cap takes everything") and survives. */
function maxHpCapFlatValue(e: unknown): number | null {
  const raw = (e as { maxHpCapFlat?: unknown } | null | undefined)?.maxHpCapFlat;
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : null;
}

/** Gemstone picks: null = the slots as the game holds them, followed live;
 *  a list = one pick per slot (null keeps that slot as worn, 0 empties it). */
// MIGRATION (Score "Worn | Theorycraft" retired): the old Worn
// mode was null and stays the live default. The old Theorycraft mode was a
// list; one with a pick keeps it, and one where every slot kept its gemstone
// changed nothing, so it reads as null and follows the game. The next save
// writes it back.
function normalizeStonePicks(raw: unknown): (number | null)[] | null {
  if (!Array.isArray(raw)) return null;
  const picks = raw.map((p: unknown) => (typeof p === "number" ? p : null));
  return picks.every((p) => p == null) ? null : picks;
}

/** Whether the settings score the relic she wears: no other one picked. */
export function scoresWornRelic<R extends { typeId: number }>(
  settings: Pick<OptimizerSettings, "relicId">,
  relic: R | null | undefined,
): relic is R {
  return relic != null && (settings.relicId == null || settings.relicId === relic.typeId);
}

/** Whether the gemstone picks score anything but what the scored relic holds
 *  in the game. A pick equal to the slot's worn gemstone is none: picks that
 *  match the real gear are no theorycraft, and an in-game change can make
 *  them one again. A relic she does not wear holds nothing. */
export function stonesCrafted(settings: OptimizerSettings, champ: UiChampion | null): boolean {
  const picks = settings.stonePicks;
  if (picks == null) return false;
  const relic = champ?.relic;
  const held = scoresWornRelic(settings, relic) ? relic.stones : [];
  return picks.some((p, i) => p != null && (held == null || p !== (held[i]?.typeId ?? 0)));
}

/** Enemy-kind decode: one of the three kinds, never none. */
// MIGRATION (the enemy kind is never "none"): a stored enemy
// with no kind — omitted, null, or junk — reads as a Wave enemy, the default
// a scenario with nothing named fights. The next save writes it back.
function normalizeEnemyKind(e: unknown): EnemyKind {
  const raw = e != null && typeof e === "object" ? (e as { kind?: unknown }) : {};
  if (raw.kind === "boss" || raw.kind === "wave" || raw.kind === "pvp") return raw.kind;
  return "wave";
}

// ---------------------------------------------------------------------------
// where the fight happens — the game's own taxonomy, captured.
//
// Three sources, each holding what it is actually authoritative for:
//   `stages.json`       areas -> regions -> per-difficulty stage ids (corpus)
//   `area-bonuses.json` the Observatory's per-level bonus table (corpus)
//   SSOT `areas`        which regions each bonus row covers — the one thing
//                       the game states nowhere, because Potion Keeps is ONE
//                       row over five keeps and Faction Wars one over fifteen.
//
// Both corpora are game data, refreshed by `npm run game:refresh` — never per
// account, never at app start.
// ---------------------------------------------------------------------------

/** One difficulty's stages. `boss` and `secret` are POSITIONS (1-based), not
 *  ids — that is what a picker shows and what the game calls them. */
export type StageLadder = {
  ids: number[];
  boss: number[];
  secret: number[];
  /** A Cursed City ladder's map: per stage (parallel to `ids`), the stage
   *  ids it opens onto. */
  links?: number[][];
  /** A Cursed City Awakened stage: position → the team's total awakening. */
  awaken?: Record<string, number>;
};

/** One champion a stage fields: who, at what level and rank, and whether the
 *  slot is a boss (`main` = THE boss, not just a boss-flagged wave unit). */
export type StageEnemy = {
  heroTypeId: number;
  level: number;
  grade: number;
  boss: boolean;
  main: boolean;
  /** Which of the stage's waves this slot fights in (1..3). */
  round: number;
  /** WHICH BODY, for a champion who swaps between several mid-fight: 0 is the
   *  one the corpus row states, 1.. index her further forms. Absent for every
   *  ordinary champion, who has one body and one sheet. */
  form?: number;
};

/** One stage's contents, as the corpus stores it. `pool` is the Hydra's alone
 *  — the heads it can GROW (see `decodePool`). */
export type StageEntry = { champions: number[][]; modifiers: number[][]; pool?: number[][] };
export type StageBook = Record<string, StageEntry>;

let stageChampionsCache: StageBook | null = null;
/** Stage line-ups load ON DEMAND: they are ~1.6 MB against ~86 kB for the
 *  tree, so the app must not carry them until a picker actually opens. The
 *  import is cached by the module system, so this costs once per session. */
export async function loadStageChampions(): Promise<StageBook> {
  stageChampionsCache ??= (await import("../../docs/reference/data/stage-lineups.json"))
    .lineups as unknown as StageBook; // wording-allow: the corpus file names its own field
  return stageChampionsCache;
}

/** What a `StageEntry` modifier's flags say. */
const STAGE_MOD_FLAT = 1;
const STAGE_MOD_BOSS_ONLY = 2;

/** One half of a stage's modifier table, the flat rows or the relative ones,
 *  as axis and value: the reading `stageEnemyStats` and `stageScaledStats`
 *  share. */
function* stageModifiers(
  entry: StageEntry | undefined,
  flat: boolean,
  round: number | undefined,
  forBoss: boolean,
): Generator<[axis: number, value: number]> {
  for (const [modRound, statKind, value, flags] of entry?.modifiers ?? []) {
    if (((flags & STAGE_MOD_FLAT) !== 0) !== flat) continue;
    if ((flags & STAGE_MOD_BOSS_ONLY) !== 0 && !forBoss) continue;
    if (round != null && modRound !== round) continue;
    // Through the ONE id↔axis door — a stage tunes sheet stats only, so an id
    // outside the classic eight (or none at all) is not ours to place.
    const axis = statIdToAxis(statKind);
    if (axis != null && axis < STAT_COUNT) yield [axis, value];
  }
}

/** What a stage ADDS to its enemies' stats in FLAT points, per axis.
 *
 *  The game's `IsAbsolute` half — flat points rather than a fraction of the
 *  stat, exactly as a gear line distinguishes +50 SPD from +10% SPD. It is
 *  where a dungeon's tuning lives: Dragon's Lair Hard 10 adds ACC 330 and
 *  RES 290, the Ultra-Nightmare Demon Lord ACC 225 / RES 195 / SPD 20 — the
 *  last one on top of her own 170, which is the 190 the clan-boss meta
 *  speed-tunes against. NOT a value the stat is SET to (see
 *  `stageEnemySheet`).
 *
 *  The highest across rounds wins: that is the one a build has to beat. */
export function stageEnemyStats(
  entry: StageEntry | undefined,
  /** Scope to one wave; omitted takes the highest across all of them. */
  round?: number,
  /** Whether the champion these are FOR is the stage's boss — a row marked
   *  boss-only is hers alone, and giving it to the minions beside her invents
   *  numbers (Dragon's Lair Hard 10 sets SPD 150 and ATK +90% on the dragon,
   *  nothing on the wave). Omitted keeps every row: that is the "what does
   *  this stage set" reading, not one champion's sheet. */
  forBoss = true,
): Map<number, number> {
  const out = new Map<number, number>();
  for (const [axis, value] of stageModifiers(entry, true, round, forBoss))
    out.set(axis, Math.max(out.get(axis) ?? 0, value));
  return out;
}

/** What a stage SHIFTS its enemies' stats by, per axis — the RELATIVE half of
 *  the same modifier table, as signed fractions (−1 = "no crits here", 2.4 =
 *  "+240% Health").
 *
 *  These are NOT values and must never be shown as though they were: they
 *  ride the champion's own base sheet, and that sheet needs the game's own
 *  stat calculator for a level far past any player champion (BACKLOG F1g).
 *  Shown as the percentage they are, they still answer "is this fight tuned
 *  up or down", which the absolute rows alone never say.
 *
 *  The strongest reading across duplicate rows wins, matching
 *  `stageEnemyStats`. */
export function stageScaledStats(
  entry: StageEntry | undefined,
  /** Scope to one wave; omitted takes the strongest across all of them. */
  round?: number,
  /** See `stageEnemyStats` — a boss-only row belongs to the boss. */
  forBoss = true,
): Map<number, number> {
  const out = new Map<number, number>();
  for (const [axis, value] of stageModifiers(entry, false, round, forBoss)) {
    const seen = out.get(axis);
    if (seen == null || Math.abs(value) > Math.abs(seen)) out.set(axis, value);
  }
  return out;
}

/**
 * What a champion of this TYPE has at this level and rank — the game's own
 * arithmetic, offline.
 *
 * Every scaling stat is the type's base times ONE multiplier that depends only
 * on (level, grade); HP counts in fifteens, so its base is scaled and rounded
 * FIRST and multiplied by 15 last (which is why every champion's health is a
 * multiple of 15). SPD, RES, ACC and the crit pair do not scale at all — they
 * are the type's own, with crit converted from the corpus's percent to the
 * fraction the rest of the app speaks.
 *
 * The multipliers were measured against the game's own calculator
 * (`scripts/dump-hero-scale.mjs`, verified on 1,500 real stage champions);
 * levels the table has never seen return null rather than a guess.
 */
export function heroSheetAt(base: HeroBaseStats, level: number, grade: number): number[] | null {
  const m = HERO_SCALE[`${level}:${grade}`];
  if (m == null) return null;
  const sheet = Array.from({ length: STAT_COUNT }, () => 0);
  sheet[HP_AXIS] = Math.round(base.hp * m) * HP_UNIT;
  sheet[ATK_AXIS] = Math.round(base.atk * m);
  sheet[DEF_AXIS] = Math.round(base.def * m);
  sheet[SPD_AXIS] = base.spd;
  sheet[RES_AXIS] = base.res;
  sheet[ACC_AXIS] = base.acc;
  sheet[CRIT_RATE_AXIS] = base.critRate / 100;
  sheet[CRIT_DMG_AXIS] = base.critDmg / 100;
  return sheet;
}

/**
 * One stage champion's REAL sheet: what she is, plus what the stage ADDS.
 *
 * Both kinds of tuning row are additions to her own stat, and `IsAbsolute`
 * says in which unit — flat points, or a fraction of the stat. It is the same
 * distinction a gear bonus draws (`isAbsolute` on every artifact line), and
 * reading it as "the stat IS this" is what put the Ultra-Nightmare Demon Lord
 * at SPD 20. Her own speed is 170, the stage adds 20,
 * and the answer is the 190 the whole clan-boss meta speed-tunes against.
 *
 * VERIFIED LIVE against a real fight's units, so the shape below is
 * the engine's and not an inference: `own × (1 + percent) + flat` reproduced
 * all six enemies of Champion Proving Grounds stage 1 to the decimal (HP
 * 349,080 × 7.2 = 2,513,376; DEF 9,697 × 0.42 = 4,072.7 against 4,072.74
 * live). That also settles the ORDER — the fraction applies first and the
 * points add after — which no stage in the corpus can show, none carrying both
 * kinds on one stat.
 *
 * Without the champion's own base — a type the corpus has no stats for — no
 * stat can be stated at all, and every axis comes back null; the caller can
 * still show the stage's rows as the shifts they are.
 *
 * The maps must already be scoped to this champion (see `stageEnemyStats`'
 * `forBoss`): a stage's boss-only rows are the boss's, not the wave's.
 */
export function stageEnemySheet(
  base: HeroBaseStats | null | undefined,
  enemy: { level: number; grade: number },
  absolute: Map<number, number>,
  relative: Map<number, number>,
  /** Nothing states this stage's tuning — neither its own rows nor a capture
   *  (`stageTuningUnknown`). Then the champion's own sheet is NOT her sheet in
   *  this fight and must not be shown as though it were: on Champion Proving
   *  Grounds the two differ ~6x. Every axis comes back null so the surfaces
   *  print a dash, which is the honest reading of "we do not know this". */
  tuningUnknown = false,
): (number | null)[] {
  const own = base ? heroSheetAt(base, enemy.level, enemy.grade) : null;
  return Array.from({ length: STAT_COUNT }, (_, axis) => {
    if (own == null || tuningUnknown) return null;
    const flat = absolute.get(axis);
    const shift = relative.get(axis);
    // Percent axes are fractions in this app; a flat row on one of them is
    // percentage POINTS.
    const pct = PERCENT_AXES.has(axis);
    const value = own[axis] * (1 + (shift ?? 0)) + (flat == null ? 0 : pct ? flat / 100 : flat);
    return pct ? value : Math.round(value);
  });
}

/** Our own names for the stats the game keeps (`battle.statRoles`) — the
 *  stored key, so a game rename of a field touches the SSOT, not the log. */
export type StatRole = keyof typeof gameSurface.battle.statRoles;

/** Where each stat role sits on the sheet (`STAT_LABELS`): the ONE map
 *  between the two. A role with no axis (Ignore DEF, crit heal) is absent. */
export const ROLE_AXIS: Partial<Record<StatRole, number>> = {
  maxHp: HP_AXIS,
  attack: ATK_AXIS,
  defence: DEF_AXIS,
  speed: SPD_AXIS,
  resistance: RES_AXIS,
  accuracy: ACC_AXIS,
  critChance: CRIT_RATE_AXIS,
  critDamage: CRIT_DMG_AXIS,
};

/** Solver axis → the engine's own `BattleStats` field name, which is how a
 *  live capture keys its blocks. `STAT_AXES` is the ARTIFACT vocabulary and
 *  does not match the engine's ("Defence" vs "DEF"), so a capture has to come
 *  through this door rather than that one. */
export const ENGINE_STAT_FIELDS: (string | null)[] = (() => {
  const byAxis: (string | null)[] = Array.from({ length: STAT_COUNT }, () => null);
  for (const [role, axis] of Object.entries(ROLE_AXIS))
    byAxis[axis] = gameSurface.battle.statRoles[role as StatRole];
  return byAxis;
})();

/** One tuned enemy slot, as the backend stores it (`api.stageTuning`) — the
 *  same wire shape a recorder capture has, so a seed and a capture are one
 *  type here. */
export type StageSlotTuning = SlotModifiers;

/**
 * A captured slot's tuning as the same two shift maps the corpus rows produce,
 * so `stageEnemySheet` composes it without knowing where it came from.
 *
 * The engine applies both halves exactly as a stage's own rows apply — verified
 * live against a real fight's units, to the decimal on every axis —
 * which is the whole reason a capture can stand in for missing corpus rows.
 *
 * The maps are in the CORPUS ROW's units, because `stageEnemySheet` composes
 * them as rows: a flat row on a percent axis is percentage POINTS there, while
 * the engine's crit blocks are fractions — so a flat crit tuning is scaled up
 * on the way in, or it would land a hundred times too small.
 */
function stageTuningShifts(tuning: StageSlotTuning): {
  stats: Map<number, number>;
  scaled: Map<number, number>;
} {
  const stats = new Map<number, number>();
  const scaled = new Map<number, number>();
  ENGINE_STAT_FIELDS.forEach((field, axis) => {
    if (field == null) return;
    const pct = tuning.percent[field];
    const flat = tuning.flat[field];
    // Zero is not a tuning — leaving it out keeps "this axis is untouched"
    // distinct from "this axis was set to nothing".
    if (typeof pct === "number" && pct !== 0) scaled.set(axis, pct);
    if (typeof flat === "number" && flat !== 0)
      stats.set(axis, PERCENT_AXES.has(axis) ? flat * 100 : flat);
  });
  return { stats, scaled };
}

/**
 * Whether a stage's enemy numbers are the SERVER's, and so unknowable offline.
 *
 * A stage tunes its enemies one of two mutually exclusive ways: it carries its
 * own `Modifiers` (which the corpus dumps, and `stageEnemySheet` composes into
 * a real sheet), or it carries NONE and the server pre-bakes a per-slot bonus
 * into the battle setup instead — which static data cannot see at all. Champion
 * Proving Grounds is the known case of the second kind: measured live,
 * stage 2199013 fields a champion whose corpus sheet is 592,905 HP
 * and whose live sheet is 3,504,068 (+491%). Printing the corpus sheet there
 * understates the fight ~6x and does it silently.
 *
 * KEYED ON THE REGION, deliberately, and on a list of regions a live fight has
 * PROVEN (SSOT `areas.serverTunedRegions`). The tempting test — "the stage has
 * no modifier rows" — is wrong and was tried: 446 stages carry no rows and 419
 * of them are simply UNTUNED, fielding champions at real levels and ranks
 * (campaign Hard/Brutal/Insane, the first three stages of every dungeon and
 * crypt). There the corpus computes the sheet exactly right, and blanking it
 * loses numbers we have. Missing rows mean "this stage adds nothing", not "we
 * cannot know".
 *
 * True makes `stageEnemySheet` return null on EVERY axis, so the surfaces print
 * a dash — her corpus sheet is not hers in a fight the server tunes, and
 * showing it invents a number. A capture (`enemyModifiers` off an observed
 * fight) turns one of these into a known stage, and the dashes become values.
 */
function stageTuningUnknown(
  /** The region the stage sits in — the only witness that generalises, since
   *  the stage's own record looks identical either way. */
  regionKey: string | null | undefined,
  /** A capture for this stage, if one has been observed. Present = the real
   *  numbers are known after all, whatever the corpus lacks. */
  captured?: unknown,
): boolean {
  if (captured != null) return false;
  if (regionKey == null) return false;
  return AREA_SURFACE.serverTunedRegions.includes(regionKey);
}

/**
 * What a stage SETS one of its champions to, from whichever source states it,
 * as the two shift maps `stageEnemySheet` composes.
 *
 * A per-slot tuning (`stage-tuning.json` or a recorder capture) REPLACES the
 * corpus's rows rather than adding to them: the two are the game's mutually
 * exclusive ways of tuning a stage, so a stage with per-slot tuning had no
 * rows of its own to begin with. Without one, the rows are the stage's own,
 * scoped to boss or wave. `tuningUnknown` is the third case — a server-tuned
 * region nothing states — where the maps are honest but the sheet must not
 * be shown (`stageTuningUnknown`).
 *
 * ONE function for every surface that reads a stage champion — the picker's
 * cards, the Stats tab's enemy column, the pick handed to the Enemy card — so
 * they cannot disagree about a number.
 */
export function stageSlotShifts(
  entry: StageEntry | undefined,
  round: number | undefined,
  forBoss: boolean,
  regionKey: string | null | undefined,
  slot: StageSlotTuning | undefined,
): { stats: Map<number, number>; scaled: Map<number, number>; tuningUnknown: boolean } {
  if (slot != null) return { ...stageTuningShifts(slot), tuningUnknown: false };
  return {
    stats: stageEnemyStats(entry, round, forBoss),
    scaled: stageScaledStats(entry, round, forBoss),
    tuningUnknown: stageTuningUnknown(regionKey, undefined),
  };
}

/**
 * What a stage LEADER's aura adds to one of her team, per axis.
 *
 * The enemy team has a leader too, and hers is a real term in their sheet: a
 * Dragon's Lair wave read x1.88 HP where the stage's own rows say 1.55, the
 * difference being the leader's +33% (`Bonuses/LeaderPercent`, live).
 * Ignoring it under-states every enemy whose leader carries one.
 *
 * It composes exactly like a stage row — the engine sums percent sources on
 * the same base — so this returns the same two maps `stageEnemyStats` and
 * `stageScaledStats` do, for the caller to merge.
 *
 * SCOPE IS HONOURED, and it has to be: 2098 of the corpus's 4602 aura entries
 * carry one. `area` is the AreaTypeId the fight happens in (see
 * [`regionAreaType`] — NOT the Observatory key a scenario stores), `element`
 * and `faction` are the RECIPIENT's — an aura for Magic allies does nothing
 * for the Force champion beside her.
 */
export function stageAuraShifts(
  leader: HeroBaseStats | null | undefined,
  ctx: {
    /** The stage's own area (`AreaTypeId`), or null when it is not known.
     *  [`regionAreaType`] is the one door to it. */
    area: string | null;
    /** The champion RECEIVING the aura. */
    affinity: string | null;
    faction: string | null;
  },
): { flat: Map<number, number>; pct: Map<number, number> } {
  const flat = new Map<number, number>();
  const pct = new Map<number, number>();
  for (const a of leader?.aura ?? []) {
    // An unscoped dimension applies to everyone; a scoped one must match.
    if (!auraAreaWorks(a.area, ctx.area)) continue;
    if (a.element != null && a.element !== ctx.affinity) continue;
    if (a.faction != null && a.faction !== ctx.faction) continue;
    const axis = statIdToAxis(STAT_KIND_BY_NAME.get(a.stat) ?? -1);
    if (axis == null || axis >= STAT_COUNT) continue;
    // THE SAME ONE DOOR every percent value in this app goes through
    // (`addsDirectly`, mirror of Rust `StatLine::adds_directly`): on the crit
    // axes an aura's percent is an ABSOLUTE addition to the crit fraction, not
    // a share of the base — encoded exactly like a gear crit line, so it adds
    // exactly like one. Scaling a +30% C.RATE aura by a 15% base would leave
    // 19.5% where the fight has 45%, which is the halving Rust's
    // `apply_context_bonus` documents on the player's side of the same skill.
    // The flat map speaks percentage POINTS on those axes (see
    // `stageEnemySheet`), which is the ×100.
    if (a.absolute) flat.set(axis, (flat.get(axis) ?? 0) + a.amount);
    else if (addsDirectly(axis)) flat.set(axis, (flat.get(axis) ?? 0) + a.amount * 100);
    else pct.set(axis, (pct.get(axis) ?? 0) + a.amount);
  }
  return { flat, pct };
}

/** One clause of a champion's OWN aura, ready to read: the axis it lifts, how
 *  much, and the scope keys that narrow who receives it (null = everyone).
 *  `absolute` keeps the game's own distinction — a flat amount, not a share of
 *  the recipient's base. */
export type AuraClause = {
  axis: number;
  amount: number;
  absolute: boolean;
  area: string | null;
  element: string | null;
  faction: string | null;
};

/**
 * What a champion's aura GIVES, as clauses — the mirror of `stageAuraShifts`,
 * which answers what one RECEIVES.
 *
 * The two must never diverge, so both walk the same corpus entries through the
 * same axis door (`STAT_KIND_BY_NAME` → [`statIdToAxis`]) and drop the same
 * unresolvable ones. The difference is only that this one keeps the scope
 * instead of testing it: nobody is receiving yet, and a scope is exactly what
 * the reader needs to see ("+33% ATK, but only in the Arena").
 *
 * Percent amounts stay FRACTIONS here — unscaled, un-`addsDirectly`-folded.
 * That fold belongs to the sheet arithmetic; a display that pre-multiplied the
 * crit axes by 100 would print a share of a base as if it were points.
 */
export function auraClausesOf(base: HeroBaseStats | null | undefined): AuraClause[] {
  const out: AuraClause[] = [];
  for (const a of base?.aura ?? []) {
    const axis = statIdToAxis(STAT_KIND_BY_NAME.get(a.stat) ?? -1);
    if (axis == null || axis >= STAT_COUNT) continue;
    out.push({
      axis,
      amount: a.amount,
      absolute: a.absolute,
      area: a.area,
      element: a.element,
      faction: a.faction,
    });
  }
  // Stat order, so two champions' auras line up when read side by side.
  return out.sort((x, y) => byStatOrder(x.axis, y.axis));
}

/**
 * The slot whose aura the whole wave wears.
 *
 * Which slot leads is NOT in the stage corpus. The battle setup's
 * `LeaderSlotIndex` read 0 on the one fight that was checked (Dragon's Lair
 * Hard 10, live), so the wave's first BOARD slot is taken as its
 * leader; a stage that leads with another will be wrong (BACKLOG C16). Pooled
 * Hydra heads are excluded on purpose — a head that is not on the board at
 * turn one is not leading it.
 *
 * ONE namer, because two surfaces need the same answer: the picker's cards and
 * the Stats tab's Enemy column, which must not describe different fights.
 * An omitted round takes the LAST, matching the picker's own default.
 */
export function stageLeaderSlot(
  entry: StageEntry | undefined,
  round: number | null | undefined,
): StageEnemy | null {
  const slots = decodeStageChampions(entry);
  if (slots.length === 0) return null;
  const at = round ?? Math.max(...slots.map((e) => e.round));
  return slots.find((e) => e.round === at) ?? null;
}

/** The aura scope a fight's area also answers to: an "Arena" aura lifts Tag
 *  Team and Live Arena fights too, not Siege (SSOT `areas.auraAreaOf`). */
const AURA_AREA_OF = gameSurface.areas.auraAreaOf as Record<string, string | undefined>;

/** Whether an aura scoped to `auraArea` works in a fight in `fightArea`:
 *  unscoped, everywhere; scoped, in its own area and in those that answer to
 *  it. An area we cannot name is not a match — silence beats an invented
 *  buff. The ONE aura-area test: the sheet arithmetic (`stageAuraShifts`)
 *  and the Live Arena leader order (`liveAuraClauses`) both ask it. */
export function auraAreaWorks(auraArea: string | null, fightArea: string | null): boolean {
  return (
    auraArea == null ||
    (fightArea != null && (auraArea === fightArea || auraArea === AURA_AREA_OF[fightArea]))
  );
}

/** Engine stat NAME → its `statKinds` id (the inverse of `STAT_AXES`), so an
 *  aura's `StatKindId` reaches an axis through the one existing door. */
const STAT_KIND_BY_NAME = new Map<string, number>(
  Object.entries(ART.statKinds as Record<string, string>).map(([id, name]) => [name, Number(id)]),
);

/** Merge a second source of per-axis shifts into a stage's own. Percent
 *  sources ADD (the engine sums them), which is why this is not a `max` the
 *  way `stageEnemyStats` folds rows of the SAME source. */
export function mergeShifts(base: Map<number, number>, extra: Map<number, number>) {
  if (extra.size === 0) return base;
  const out = new Map(base);
  for (const [axis, v] of extra) out.set(axis, (out.get(axis) ?? 0) + v);
  return out;
}

/** A stage champion as a roster row, so the app's ONE champion avatar renders
 *  it: the stage owns level and rank, the hero corpus identity. Not an owned
 *  champion — it has no vault id, so `id` is its type. */
export function stageEnemyRow(
  enemy: { heroTypeId: number; level: number; grade: number },
  hero: HeroRow | undefined,
): RosterChamp {
  return {
    id: enemy.heroTypeId,
    typeId: enemy.heroTypeId,
    baseId: baseTypeId(enemy.heroTypeId),
    name: hero?.name ?? translateNow("champion.unnamed", { id: enemy.heroTypeId }),
    shortName: hero?.shortName ?? null,
    affinity: hero?.affinity ?? null,
    faction: hero?.faction ?? null,
    rarity: hero?.rarity ?? null,
    role: hero?.role ?? null,
    // A stage champion is never ascended in the data, and stars are its rank.
    ascension: 0,
    grade: enemy.grade,
    level: enemy.level,
    empower: 0,
    blessingGrade: 0,
    blessingId: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    xp: 0,
    masteries: false,
    bookedSkills: false,
  };
}

/** One clan-boss tier as the GAME states it: the difficulty it is, and the
 *  stages that are it — one per affinity for the Demon Lord, one per season or
 *  rotation for the Hydra and Chimera. */
export type ClanBossTier = {
  /** The `DifficultyId` name, and the key the SSOT's tier table shares. */
  id: string;
  health: number | null;
  heroTypeId: number | null;
  level: number | null;
  stages: { element: string | null; stageId: number }[];
};

const CLAN_BOSS_CORPUS = (stageCorpus as { clanBosses?: Record<string, { tiers: ClanBossTier[] }> })
  .clanBosses;

/**
 * A clan boss's difficulty tiers, from the game's OWN table.
 *
 * A clan boss's stage list is not a ladder: the Demon Lord's 24 stages are six
 * tiers across four affinities, and the Hydra's six "season" regions repeat
 * the same four tiers. This used to be inferred by grouping stages on champion
 * LEVEL, which happened to agree with the game but could say neither what a
 * tier is CALLED nor which enum member starts a fight there. Both are stated
 * outright in `stages.json`'s `clanBosses` block (see `dumpClanBosses`).
 *
 * Keyed by AREA, because that is what a region in the tree carries. Returns []
 * for anything that is not a clan boss, and for a corpus dumped before the
 * block existed — callers fall back to the ladder they already have.
 */
export function clanBossTiers(areaKey: string): ClanBossTier[] {
  return CLAN_BOSS_CORPUS?.[areaKey]?.tiers ?? [];
}

/** One pickable fight inside a clan-boss tier. */
export type ClanBossVariant = {
  stageId: number;
  /** The game's own affinity for this stage, where its table states one. */
  element: string | null;
  /** The affinity to COLOUR this variant by, or null when it fields several. */
  affinity: string | null;
  /** 1-based, the way the game numbers seasons and rotations. */
  position: number;
};

/**
 * The distinct fights a clan-boss tier holds — the axis beside difficulty.
 *
 * ONE TIER IS SEVERAL FIGHTS, and the picker used to show only the first of
 * them: Nightmare Demon Lord is four elemental lords, and picking the tier
 * always yielded the Void one; the Hydra's six seasons and the Chimera's four
 * rotations were hidden the same way (their regions all carry one name, and
 * the tree drops duplicates). Every one of them is a different fight to build
 * against, so every one has to be reachable.
 *
 * The variants come from the game's own tier table, so their ORDER is the
 * game's. `affinity` is what tells them apart where they differ by one: the
 * table's own element if it states one (the Demon Lord), else the affinity
 * shared by everything the stage fields (the Chimera's rotations) — and null
 * where a stage fields several at once, which is the Hydra, whose seasons are
 * told apart by their heads rather than by an element.
 */
export function clanBossVariants(
  areaKey: string,
  tierId: string,
  stageChampions: StageBook | null,
  /** Champion type → affinity. Injected because the hero corpus is a runtime
   *  lookup the page owns, not something this module may pull into the
   *  bundle (see `stageEnemyRow`, which takes its identity the same way). */
  affinityOf: (typeId: number) => string | null | undefined,
): ClanBossVariant[] {
  const tier = clanBossTiers(areaKey).find((t) => t.id === tierId);
  return (tier?.stages ?? []).map((s, i) => ({
    stageId: s.stageId,
    element: s.element,
    affinity: s.element ?? stageChampionAffinity(stageChampions?.[String(s.stageId)], affinityOf),
    position: i + 1,
  }));
}

/** The ONE affinity a stage fields, or null when its champions disagree — or
 *  when any of them cannot be resolved, since "they all match" is not a claim
 *  a partial read is entitled to make. */
function stageChampionAffinity(
  entry: StageEntry | undefined,
  affinityOf: (typeId: number) => string | null | undefined,
): string | null {
  const seen = new Set<string>();
  for (const e of decodeStageField(entry)) {
    const affinity = affinityOf(e.heroTypeId);
    if (affinity == null) return null;
    seen.add(affinity);
    if (seen.size > 1) return null;
  }
  return seen.size === 1 ? [...seen][0] : null;
}

/** Decode one stage's line-up tuples (see the corpus comment for the shape). */
export function decodeStageChampions(entry: StageEntry | undefined): StageEnemy[] {
  return decodeSlots(entry?.champions);
}

/**
 * The heads a Hydra stage can GROW, decoded like a line-up.
 *
 * Four of the six heads fight at a time; kill one and a pooled head rises in
 * its place, so these belong to the fight without being on the board at turn
 * one. Their corpus tuples carry round -1 (they are in no wave), which is why
 * they are stored apart from `champions` — a round filter would drop them and
 * a wave read would count them as present from the start. `round` is
 * normalised to the stage's own single wave here, since a pooled head fights
 * in it once it arrives.
 */
export function decodePool(entry: StageEntry | undefined): StageEnemy[] {
  return decodeSlots(entry?.pool).map((e) => ({ ...e, round: 1 }));
}

/** Everyone a stage FIELDS — its line-up, then the heads it can grow
 *  (`decodePool`). The ONE list for "who is in this fight", so a reader
 *  that should count the Hydra's pooled heads cannot forget them. */
export function decodeStageField(entry: StageEntry | undefined): StageEnemy[] {
  return [...decodeStageChampions(entry), ...decodePool(entry)];
}

function decodeSlots(rows: number[][] | undefined): StageEnemy[] {
  return (rows ?? []).map(([heroTypeId, level, grade, flags, round]) => ({
    heroTypeId,
    level,
    grade,
    boss: (flags & 1) !== 0,
    main: (flags & 2) !== 0,
    round: round ?? 1,
  }));
}

export type StageRegion = {
  id: number | null;
  key: string;
  name: string | null;
  area: string;
  difficulties: Record<string, StageLadder>;
};

/** What a place actually IS — see the SSOT's `_stageShapeComment`. Pretending
 *  every area is a ladder of numbered stages is what made the first stage
 *  picker wrong: it offered Demon Lord "stages 1..24" (really six difficulties
 *  across four affinities) and the Doom Tower "stages 1..132" (120 floors plus
 *  12 secret rooms bolted on the end). */
export type StageShape = "stages" | "clanBoss" | "tower" | "roguelike" | "none";

const AREA_SURFACE = gameSurface.areas as {
  areaLabels: Record<string, string>;
  regionLabels: Record<string, string>;
  appLabels: Record<string, I18nKey>;
  stageShapes: Record<string, string>;
  areaDoors: Record<string, string>;
  dungeonAreas: string[];
  serverTunedRegions: string[];
  bonusLocationScope: Record<string, { areas?: string[]; regions?: string[]; label?: string }>;
  regionGroups?: Record<string, { label: string; regions: string[] }>;
  foggyForestNodes: Record<string, string>;
  stageNames: Record<string, string[]>;
};

/** The game's NAME for a rung of a region whose stages are named, not
 *  numbered (the Abyss Devourer's Easy … Ultra Nightmare); null elsewhere. */
export function stageName(regionKey: string | null | undefined, step: number | null | undefined) {
  if (regionKey == null || step == null) return null;
  return AREA_SURFACE.stageNames[regionKey]?.[step - 1] ?? null;
}

const STAGE_AREAS = stageCorpus.areas as {
  id: number | null;
  key: string;
  name: string | null;
  regions: string[];
}[];
// `as unknown` first: TS infers each region's `difficulties` as a literal
// object of the exact difficulty names THAT region happens to carry, which no
// two regions share (a campaign region has Normal/Hard/Brutal/Insane, a
// dungeon None/Hard) — so the inferred union never widens to the record the
// corpus actually is.
const STAGE_REGIONS = stageCorpus.regions as unknown as StageRegion[];

const AREA_SCOPE = AREA_SURFACE.bonusLocationScope;

// --------------------------- region groups ----------------------------------
// One PLACE the game splits into several regions that differ only by affinity
// (the Iron Twins Fortress; SSOT `areas.regionGroups`). Declared, never
// inferred — see the SSOT's `_regionGroupsComment` for why "siblings sharing a
// name" is the wrong test.

const REGION_GROUPS = AREA_SURFACE.regionGroups ?? {};

/** Group key → its members, in the game's own region order. */
const GROUP_OF_REGION = new Map<string, string>(
  Object.entries(REGION_GROUPS).flatMap(([key, g]) =>
    g.regions.map((r) => [r, key] as [string, string]),
  ),
);

/** The group a region belongs to, or null when it stands alone. */
export function regionGroupOf(regionKey: string): string | null {
  return GROUP_OF_REGION.get(regionKey) ?? null;
}

/** The regions of a group, in the game's order. Empty for an unknown key. */
export function regionGroupMembers(groupKey: string): string[] {
  return REGION_GROUPS[groupKey]?.regions ?? [];
}

/**
 * A grouped region's sibling fights — the same shape the clan bosses use, so
 * one Affinity row serves both.
 *
 * The affinity is READ FROM THE CHAMPIONS each member fields rather than
 * spelled in the SSOT: the game already answers it, and a hand-written list
 * would be a second place for it to be wrong. Null per member until the hero
 * corpus resolves, which is also when the row stops claiming an affinity it
 * cannot name.
 */
export function regionGroupVariants(
  groupKey: string,
  stageChampions: StageBook | null,
  affinityOf: (typeId: number) => string | null | undefined,
): { regionKey: string; affinity: string | null; position: number }[] {
  return regionGroupMembers(groupKey).map((regionKey, i) => {
    const ladders = Object.values(REGION_BY_KEY.get(regionKey)?.difficulties ?? {});
    const firstId = ladders.flatMap((l) => l.ids)[0];
    return {
      regionKey,
      affinity:
        firstId == null
          ? null
          : stageChampionAffinity(stageChampions?.[String(firstId)], affinityOf),
      position: i + 1,
    };
  });
}

/** A region's own display name. A grouped region answers with its GROUP's name
 *  — the four Iron Twins keeps are one dungeon with an element to pick, not
 *  four places. The SSOT also overrides where the game gives a region no name
 *  of its own: the four Grim Forest zones are all called "Grim Forest" and are
 *  told apart by nothing but their id, so listing them raw shows one word four
 *  times. */
export function regionLabel(region: { key: string; name: string | null }): string {
  const group = GROUP_OF_REGION.get(region.key);
  if (group != null) return REGION_GROUPS[group].label;
  return regionOwnLabel(region);
}

/** `regionLabel` of a region key: a key the corpus does not know is named by
 *  the same rules, its own key last. */
export const regionKeyLabel = (key: string): string =>
  regionLabel(REGION_BY_KEY.get(key) ?? { key, name: null });

function regionOwnLabel(region: { key: string; name: string | null }): string {
  return AREA_SURFACE.regionLabels[region.key] ?? appLabel(region.key) ?? region.name ?? region.key;
}

/** The app's own word for an area or region the client has no name for (SSOT
 *  `areas.appLabels`), in the APP's language. Null elsewhere. */
function appLabel(key: string): string | null {
  const k = AREA_SURFACE.appLabels[key];
  return k ? translateNow(k) : null;
}

/** An area's display name: the SSOT's label (the game's text where it has
 *  one), the app's word where the client has none, else the corpus name. */
function areaLabel(key: string): string {
  return AREA_SURFACE.areaLabels[key] ?? appLabel(key) ?? STAGE_AREA_BY_KEY.get(key)?.name ?? key;
}

/** What shape a place's fights come in. Keyed by AREA: it is a property of the
 *  place, not of any one region inside it. */
export function stageShape(areaKey: string): StageShape {
  const shape = AREA_SURFACE.stageShapes[areaKey];
  return shape === "clanBoss" || shape === "tower" || shape === "roguelike" || shape === "none"
    ? shape
    : "stages";
}

/** The key in `navigation.transitions.targets` of the PER-REGION door that
 *  opens a `stages`-shaped area (SSOT `areas.areaDoors`), or null for an area
 *  with no door yet — Siege and the coop World Boss, whose classes are
 *  unprobed. Keyed by AREA, like `stageShape`: the door belongs to the place,
 *  not to any one region inside it.
 *
 *  The dungeons are absent on purpose: their regions carry a `RegionTypeId`
 *  and go through `navigation.dungeonRegions`, which is a different door. */
export function areaDoorOf(areaKey: string): string | null {
  return AREA_SURFACE.areaDoors[areaKey] ?? null;
}

/** Stage id -> the kind of Grim Forest map node it is, as the game's own
 *  `FoggyForestMapElementType` name. */
const FOGGY_FOREST_NODE_OF_STAGE = foggyForestNodes.nodes as Record<string, string>;

/**
 * What KIND of node a Grim Forest stage is — "Ambush", "Side boss", "Mimic" —
 * or null anywhere else, because no other place has node kinds.
 *
 * THIS IS WHAT A GRIM FOREST STAGE NUMBER SHOULD HAVE BEEN. The mode is
 * `roguelike`: its 403 map slots are laid out identically every rotation but
 * their CONTENTS and the open path are re-rolled, and consecutive stage ids
 * are not neighbours on the map (1 of 22 `E` pairs are linked, 8 of 98 `M`
 * pairs). So "stage 7" names nothing a player can find, while "a side boss in
 * the Medium zone" names something they can plan for.
 *
 * Labels are ours and live in the SSOT: the game has no localized name for
 * these (`NameLocalizationKey()` is the generic "Stage [STAGE_ID]" on all nine
 * fight kinds). See `docs/reference/data/foggy-forest.md`.
 */
export function foggyForestNode(stageId: number | null | undefined): string | null {
  if (stageId == null) return null;
  const kind = FOGGY_FOREST_NODE_OF_STAGE[String(stageId)];
  return kind == null ? null : (AREA_SURFACE.foggyForestNodes[kind] ?? kind);
}

/** One kind of node, and which of a ladder's stages are it. */
export type StageNodeGroup = {
  /** The game's `FoggyForestMapElementType` name — a key, never displayed. */
  key: string;
  label: string;
  /** 1-based POSITIONS in the ladder, which is how every caller addresses a
   *  stage — not stage ids. */
  positions: number[];
};

/** The SSOT spells the kinds fights-first, so a picker that follows it leads
 *  with what a build can actually be scored against. */
const FOGGY_FOREST_NODE_ORDER = Object.keys(
  (gameSurface.areas as { foggyForestNodes: Record<string, string> }).foggyForestNodes,
);

/**
 * A Grim Forest ladder regrouped by node kind, in the SSOT's order.
 *
 * Empty for every other place — the caller uses it to decide whether to offer
 * a node row at all, so "not a roguelike" and "a roguelike we have no kinds
 * for" both have to come back empty rather than as one unnamed bucket.
 */
export function foggyForestGroups(ladder: StageLadder): StageNodeGroup[] {
  const byKind = new Map<string, number[]>();
  ladder.ids.forEach((id, i) => {
    const kind = FOGGY_FOREST_NODE_OF_STAGE[String(id)];
    if (kind == null) return;
    const at = byKind.get(kind);
    if (at == null) byKind.set(kind, [i + 1]);
    else at.push(i + 1);
  });
  return FOGGY_FOREST_NODE_ORDER.filter((k) => byKind.has(k)).map((key) => ({
    key,
    label: AREA_SURFACE.foggyForestNodes[key] ?? key,
    positions: byKind.get(key) ?? [],
  }));
}

export const REGION_BY_KEY = new Map(STAGE_REGIONS.map((r) => [r.key, r]));
const STAGE_AREA_BY_KEY = new Map(STAGE_AREAS.map((a) => [a.key, a]));

/**
 * The `AreaTypeId` a region sits in — "Dungeon", "Arena", "Fractions",
 * "DoomTower", "Story".
 *
 * TWO KEY SPACES NAME AREAS AND THEY NEVER OVERLAP. This is the game's own
 * `AreaTypeId`, which is what a leader aura's `area` scope is written in
 * (`stageAuraShifts`) and what `stageShape` reads. The OTHER one is the
 * Observatory bonus-row key — "DragonsLair", "SpiderCave" — which is what
 * `ChampionContextConfig.area` stores and `AREA_OF_REGION` produces. Feeding
 * an aura scope the Observatory key matches nothing and silently drops all
 * 2098 scoped entries, so the two are reached through named doors, never by
 * whichever `area` happens to be in hand.
 */
export function regionAreaType(regionKey: string | null | undefined): string | null {
  return regionKey == null ? null : (REGION_BY_KEY.get(regionKey)?.area ?? null);
}

const PVP_AREAS = new Set(gameSurface.areas.pvpAreas as string[]);
/** Whether an `AreaTypeId` (the space [`regionAreaType`] answers in) is PvP,
 *  per the SSOT's `areas.pvpAreas` — Siege included. The one answer the
 *  battle screen (`placeIsPvp`) and everything else reads. */
export const isPvpArea = (area: string | null | undefined): boolean =>
  area != null && PVP_AREAS.has(area);

/** The game's own display name for an `AreaTypeId` — the key space
 *  [`regionAreaType`] answers in, and the one an aura's `area` scope is
 *  written in. Falls back to the key so a corpus the game has moved on from
 *  still reads as something rather than as a blank. */
export function areaTypeLabel(areaKey: string): string {
  return areaLabel(areaKey);
}

/** Where an `AreaTypeId` sits in the GAME's own area order — the corpus'
 *  order, which is the one the stage picker already lists. Beside the namer
 *  because a list of areas needs both, and a sort invented at a call site is
 *  how two screens end up disagreeing about where Doom Tower goes. A key the
 *  corpus does not carry sorts last rather than first. */
export function areaTypeOrder(areaKey: string): number {
  const at = STAGE_AREAS.findIndex((a) => a.key === areaKey);
  return at < 0 ? STAGE_AREAS.length : at;
}

/** Which DIFFICULTY of a region a stage id sits in. The game's stage ids are
 *  unique, so a stored id already names its ladder: the tier round-trips out
 *  of it instead of being stored a second time beside it, where the two could
 *  disagree. Null when the id is not in this region at all.
 *
 *  Clan bosses are deliberately not special-cased here — their "difficulties"
 *  are one list whose entries are tiers, so a caller on that shape reads the
 *  tier off the tier table, not off this. */
export function stageDifficultyOf(regionKey: string, stageId: number): string | null {
  const region = REGION_BY_KEY.get(regionKey);
  for (const [key, ladder] of Object.entries(region?.difficulties ?? {})) {
    if (ladder.ids.includes(stageId)) return key;
  }
  return null;
}

/** Where a stage id SITS: its region, which difficulty ladder holds it, and
 *  its 1-based position on that ladder. */
export type StagePlace = {
  regionKey: string;
  /** The ladder key inside the region ("Normal", "Brutal", "None"…). */
  difficulty: string;
  /** 1-based rung — what `stageSummary` calls `stage`. */
  stage: number;
};

/** id → where it sits, built ONCE on first use and kept.
 *
 *  Lazy on purpose: the corpus is every ladder of every region, and walking it
 *  costs real time on a page that may never ask a single stage question. The
 *  reverse direction has no index in the corpus — a ladder knows its ids, an
 *  id knows nothing — so the only way to answer "where is 14021005?" is to
 *  turn the whole thing inside out and remember the result. */
let STAGE_PLACES: Map<number, StagePlace> | null = null;

function stagePlaces(): Map<number, StagePlace> {
  if (STAGE_PLACES != null) return STAGE_PLACES;
  const out = new Map<number, StagePlace>();
  // A clan boss keeps its stages in the game's own tier table rather than
  // on a ladder (`clanBossTiers`), so they are indexed too — and FIRST: the
  // boss's region also lists the same ids on a bare "None" ladder, and a
  // place that names a Brutal Demon Lord must resolve to the tier the picker
  // reopens on, with the variant's position as its rung.
  for (const area of STAGE_TREE) {
    for (const tier of clanBossTiers(area.key)) {
      const regionKey = area.regions[0]?.key;
      if (regionKey == null) continue;
      tier.stages.forEach((s, i) => {
        if (!out.has(s.stageId))
          out.set(s.stageId, { regionKey, difficulty: tier.id, stage: i + 1 });
      });
    }
  }
  for (const region of STAGE_REGIONS) {
    for (const [difficulty, ladder] of Object.entries(region.difficulties)) {
      ladder.ids.forEach((id, i) => {
        // FIRST writer wins. Ids are unique game-wide, so a collision means the
        // corpus lists one stage twice; keeping the first keeps the answer
        // stable across reloads rather than depending on key order.
        if (!out.has(id)) out.set(id, { regionKey: region.key, difficulty, stage: i + 1 });
      });
    }
  }
  STAGE_PLACES = out;
  return out;
}

/** WHERE a bare stage id is — the reverse of the ladders the picker walks
 *  forward. The archive records a fight's stage as an id and nothing else, so
 *  without this a past battle can only be named "stage 14021005".
 *
 *  Null when the id is in no ladder: an id from newer game content than this
 *  build's corpus, or from a mode the corpus does not carry. Callers show the
 *  raw id there rather than dropping the fact that a stage is known. */
export function stagePlaceOf(stageId: number): StagePlace | null {
  return stageId > 0 ? (stagePlaces().get(stageId) ?? null) : null;
}

/** Whether a region is DUNGEON content — what the anomalous "in Dungeons"
 *  accessory substats read. Keyed by area, the game's own classification
 *  (SSOT `areas.dungeonAreas`), so a picked stage can ANSWER the Dungeon
 *  toggle rather than leave it on whatever the previous fight set. */
export function isDungeonRegion(regionKey: string | null): boolean {
  if (regionKey == null) return false;
  const area = REGION_BY_KEY.get(regionKey)?.area;
  return area != null && AREA_SURFACE.dungeonAreas.includes(area);
}

/** One row of the account's Area Bonuses screen: what it is called, and every
 *  region that counts as "here". */
export type AreaInfo = {
  /** The game's `ObservatoryLocationId` name — what a scenario stores. */
  key: string;
  name: string;
  /** Every `RegionTypeId` this row covers, expanded from the SSOT scope. */
  regions: string[];
};

/** A bonus row's regions: its own list plus every region of the whole areas
 *  it claims. */
function scopeRegions(scope: { areas?: string[]; regions?: string[] }): string[] {
  const out = [...(scope.regions ?? [])];
  for (const areaKey of scope.areas ?? [])
    out.push(...(STAGE_AREA_BY_KEY.get(areaKey)?.regions ?? []));
  return out.filter((r) => REGION_BY_KEY.has(r));
}

/** The row's display name. The SSOT only labels rows no single region or area
 *  names well; everything else takes the game's own localized name — one
 *  region's, or the shared name of several (all four Iron Twins variants read
 *  "Iron Twins Fortress"), or failing that the area's. */
function scopeLabel(
  key: string,
  scope: { areas?: string[]; regions?: string[]; label?: string },
  regions: string[],
): string {
  if (scope.label != null) return scope.label;
  const names = new Set(regions.map((r) => REGION_BY_KEY.get(r)?.name).filter(Boolean));
  if (names.size === 1) return [...names][0] as string;
  const area = (scope.areas ?? []).map((a) => STAGE_AREA_BY_KEY.get(a)?.name).find(Boolean);
  return area ?? key;
}

/** Locations the Observatory actually carries a tier for. Siege is in the
 *  game's location enum but sits in no tier, so it has no bonuses to fold —
 *  offering it would be a choice with no effect. */
const TIERED_LOCATIONS = new Set(
  (areaBonusCorpus.tiers as { locations: string[] }[]).flatMap((t) => t.locations),
);

/** The account's bonus rows, in the order and under the names the game's own
 *  area picker uses (SSOT `bonusLocationScope`). Grim Forest is deliberately
 *  absent even though the game's picker lists it: it has no Observatory tier,
 *  so nothing would fold. */
export const AREAS: AreaInfo[] = Object.entries(AREA_SCOPE)
  .filter(([key]) => TIERED_LOCATIONS.has(key))
  .map(([key, scope]) => {
    const regions = scopeRegions(scope);
    return { key, name: scopeLabel(key, scope, regions), regions };
  });

export const AREA_BY_KEY = new Map(AREAS.map((a) => [a.key, a]));

export function areaName(key: string | null): string | null {
  return key == null ? null : (AREA_BY_KEY.get(key)?.name ?? key);
}

// Two key spaces name the same regions: the corpus uses the game's
// `RegionTypeId` NAMES ("DragonsLair") while `navigation.dungeonRegions` — what
// `open_dungeon` takes — uses its own spellings ("dragon"). The IDS are
// identical, so the ids are the join and neither list has to be renamed.
const DUNGEON_REGIONS = gameSurface.navigation.dungeonRegions as Record<string, number>;

/** The `navigation.dungeonRegions` key for a corpus region, or null when that
 *  region is not one of the dungeons the app can open. */
export function dungeonRegionKey(regionKey: string): string | null {
  const id = REGION_BY_KEY.get(regionKey)?.id;
  if (id == null) return null;
  return Object.entries(DUNGEON_REGIONS).find(([, v]) => v === id)?.[0] ?? null;
}

/** The corpus region for a `navigation.dungeonRegions` key. */
export function regionOfDungeonKey(navKey: string): string | null {
  const id = DUNGEON_REGIONS[navKey];
  if (id == null) return null;
  return STAGE_REGIONS.find((r) => r.id === id)?.key ?? null;
}

/** The bonus row a region sits in — how picking a stage sets the area. */
export const AREA_OF_REGION = new Map<string, string>(
  AREAS.flatMap((a) => a.regions.map((r) => [r, a.key] as [string, string])),
);

/** The picker's tree: the game's own areas, each with its regions.
 *
 *  Regions that share a NAME collapse to one entry. Iron Twins Fortress is
 *  four regions — one per element — all called the same thing, so listing
 *  them all offers four identical-looking choices for what a player thinks of
 *  as one dungeon. Places whose variants have their own names (the five
 *  Potion Keeps) are unaffected, because they are genuinely different rooms.
 *  Areas left with no regions would be dead branches, so they drop out. */
export const STAGE_TREE: {
  key: string;
  name: string;
  regions: StageRegion[];
}[] = STAGE_AREAS.map((a) => {
  const seen = new Set<string>();
  // COLLAPSING BY LABEL IS A DISPLAY RULE, NOT A DATA ONE. Several regions can
  // share a name — the Hydra's six seasons, the Chimera's four rotations, the
  // Demon Lord's affinities, the four Iron Twins keeps — and listing one word
  // four times in the rail says nothing. But the regions behind those repeats
  // are DIFFERENT FIGHTS, and dropping them outright is why they could not be
  // picked at all: whatever is folded here must stay reachable on an axis
  // inside the pane (clan bosses get `clanBossVariants`; a laddered area keeps
  // every region it can actually tell apart).
  //
  // So only fold where the fold is recoverable — inside a clan boss, whose
  // variants ARE that axis. Everywhere else a repeated label is a corpus gap
  // to close in the SSOT's `regionLabels`, not a region to hide.
  const foldable = stageShape(a.key) === "clanBoss";
  return {
    key: a.key,
    // Read at each use: the name follows the game's names AND the app's
    // language (an app word, `appLabel`), and neither change rebuilds the tree.
    get name() {
      return areaLabel(a.key);
    },
    regions: a.regions.flatMap((r) => {
      const region = REGION_BY_KEY.get(r);
      if (!region) return [];
      // A declared GROUP is one place with an element to pick, so it appears
      // once and its members become the pane's affinity row
      // (`regionGroupVariants`) — the fold is recoverable, which is the whole
      // test above.
      const group = regionGroupOf(region.key);
      if (group != null) {
        if (seen.has(group)) return [];
        seen.add(group);
        return [region];
      }
      if (!foldable) return [region];
      const label = regionLabel(region);
      if (seen.has(label)) return [];
      seen.add(label);
      return [region];
    }),
  };
})
  // The arenas have no stages — you are matched against an opponent, not
  // sent to a numbered fight — so they are not places you can pick one in.
  .filter((a) => a.regions.length > 0 && stageShape(a.key) !== "none");

/** One column of the account's Area Bonuses screen. */
export type AreaTrack = {
  /** The game's `StatKindId` name — how a stored row keys its values. */
  key: string;
  label: string;
  /** Stat axis it adds to, or null when it is not a sheet stat at all —
   *  Ignore DEF folds into the damage objective instead. */
  axis: number | null;
  /** True = a fraction of the champion's base stat; false = flat points. */
  percent: boolean;
  /** The TOTAL at each level 1..N (a lookup table, not increments). */
  perLevel: number[];
};

/** A track's SEMANTICS come from the SSOT (the solver reads the same table);
 *  its per-level VALUES come from the corpus. Neither states the other, so
 *  there is nothing to keep in step by hand. Every tier carries the same
 *  ladder — verified live, tiers differ only in which locations
 *  they cover and what upgrades cost — so tier 1 describes them all. */
const TRACK_LEVELS = (areaBonusCorpus.tiers[0]?.tracks ?? {}) as Record<
  string,
  { perLevel: number[] }
>;

export const AREA_TRACKS: AreaTrack[] = Object.entries(
  (gameSurface.areas as { bonusTracks: Record<string, { stat: number | null; percent: boolean }> })
    .bonusTracks,
)
  .map(([key, t]) => {
    // Through the ONE id↔axis door, and NEVER collapsing to `null` on the way:
    // null here means "Ignore DEF", the column with no sheet stat, so an id the
    // axis space does not cover has to stay a (useless) axis rather than
    // impersonate the one track that folds into damage.
    const axis = t.stat == null ? null : (statIdToAxis(t.stat) ?? SOLVER_STAT_COUNT);
    return {
      key,
      axis,
      // "Ignore DEF" is the one column with no stat axis to name it.
      label: axis == null ? "Ignore DEF" : (STAT_LABELS[axis] ?? key),
      percent: t.percent,
      perLevel: TRACK_LEVELS[key]?.perLevel ?? [],
    };
  })
  // `STAT_ORDER`, the way every other stat list in the app reads, rather than
  // whatever order the SSOT happens to spell its keys in.
  // Ignore DEF has no axis and is not a sheet stat at all, so it
  // sorts last rather than into the middle.
  .sort((a, b) =>
    byStatOrder(a.axis ?? Number.MAX_SAFE_INTEGER, b.axis ?? Number.MAX_SAFE_INTEGER),
  );

/** A track's value at a level (1-based; 0 = not upgraded). */
export function areaTrackValue(track: AreaTrack, level: number): number {
  if (level <= 0) return 0;
  return track.perLevel[Math.min(level, track.perLevel.length) - 1] ?? 0;
}

/** One aura clause: a stat axis and how much the leader adds to it. What
 *  `amount` counts is the AXIS's, as in the game: flat points on ACC and RES
 *  ([`auraInPoints`]); a fraction everywhere else — a share of the base, or
 *  on the crit axes an addition to the crit fraction ([`addsDirectly`]). */
export type AuraLine = { axis: number; amount: number };

/** True on the axes whose aura adds flat POINTS: ACC and RES (every ACC and RES aura in the leader corpus is absolute).
 *  Mirror of Rust `pool::aura_in_points`. */
export function auraInPoints(axis: number): boolean {
  return axis === ACC_AXIS || axis === RES_AXIS;
}

/** The stats the game's aura picker offers — every classic axis but C.DMG. */
export const AURA_AXES = STAT_ORDER.filter((axis) => axis !== CRIT_DMG_AXIS);

/** Team & account context: gear-INDEPENDENT bonuses that shift the champion's
 *  own sheet before a single piece is scored. Neither is in the captured
 *  oracle sheet and neither can be — that sheet is computed for the champion
 *  ALONE (no leader) and is area-independent (one sheet, not one per area). */
export type ChampionContextConfig = {
  /** The leader-aura clauses that apply to this champion in this fight.
   *  HAND-TYPED: the leader skill itself is readable now (the hero corpus
   *  carries `HeroBaseStats.aura`, and `stageAuraShifts` already resolves its
   *  area/element/faction scope for the enemy's leader), but nothing picks the
   *  PLAYER's leader yet, so whose aura applies — and therefore whether its
   *  scope covers this champion — stays the user's call (BACKLOG F1f). */
  aura: AuraLine[];
  /** The Observatory bonus row (`ObservatoryLocationId` key) whose values fold
   *  in; null = none picked, or a place that has no bonus row at all. NOT the
   *  `AreaTypeId` an aura's scope speaks — see [`regionAreaType`]. */
  area: string | null;
  /** Hand-typed area-bonus rows per area key (track key → value), until the
   *  account read lands. Percent tracks store FRACTIONS. Rows for areas the
   *  scenario isn't set to stay stored but contribute nothing, so switching
   *  areas back and forth never loses what was typed. */
  areaBonuses: Record<string, Record<string, number>>;
};

/** One picked stage champion, stored with the scenario. Who, at what level
 *  and rank, and whether the slot is THE boss. */
export type StageEnemyPick = {
  heroTypeId: number;
  level: number;
  grade: number;
  /** The stage's BOSS — decides which of its tuning rows are hers, and which
   *  target the Enemy card is set to. True when EITHER witness says so: the
   *  champion TYPE (a boss type carries the game's `BossData`), which is the
   *  only one that speaks for the dungeon bosses, or the stage slot's own
   *  `IsHeroBoss` bit, which is the only one that speaks for a plain champion
   *  fielded as a stage's boss. Neither alone covers the corpus; the "main"
   *  bit is set on exactly two slots, so nothing may rest on it. */
  boss: boolean;
};

/**
 * What FILLED the Enemy card's numbers — kept beside them (`EnemyConfig.source`)
 * so the card can say what it states, re-fill from it, and tell an edit from
 * a fill. null = typed by hand.
 *
 * `stage`: the place's own line-up (`EnemyConfig.place`) — ONE champion on it
 * (`who`, at `round`) or THE WHOLE STAGE (`who` null:
 * each axis at the highest value any champion the stage fields reaches). The
 * resolved SHEET travels with it because the Stats column shows it and cannot
 * redo the fold (line-up corpus plus a base sheet per type) while rendering.
 *
 * `named`: a numbers enemy from the named list, by id — the pressed chip.
 * Kept through hand edits (the chip then reads as edited).
 *
 * `battle`: an archived fight's own opponents, folded per axis across every
 * unit and every turn (`foldArchivedEnemy`) — the arena's answer, where no
 * stage line-up exists. `key` is the archive entry, so the fill can be named.
 */
export type EnemySource =
  | {
      t: "stage";
      who: StageEnemyPick | null;
      round: number | null;
      sheet: (number | null)[] | null;
    }
  | { t: "named"; id: string }
  | { t: "battle"; key: string; sheet: (number | null)[] };

export function defaultContext(): ChampionContextConfig {
  return {
    aura: [],
    area: null,
    areaBonuses: {},
  };
}

/** Tolerant decode — same door rules as the rest of `mergeSettings`. */
function normalizeContext(v: unknown): ChampionContextConfig {
  const base = defaultContext();
  if (v == null || typeof v !== "object") return base;
  const c = v as Partial<ChampionContextConfig>;
  const rows: Record<string, Record<string, number>> = {};
  if (c.areaBonuses != null && typeof c.areaBonuses === "object") {
    for (const [area, row] of Object.entries(c.areaBonuses)) {
      if (row == null || typeof row !== "object") continue;
      const clean: Record<string, number> = {};
      for (const t of AREA_TRACKS) {
        const raw = (row as Record<string, unknown>)[t.key];
        if (typeof raw === "number" && Number.isFinite(raw)) clean[t.key] = raw;
      }
      if (Object.keys(clean).length > 0) rows[area] = clean;
    }
  }
  return {
    aura: Array.isArray(c.aura)
      ? c.aura.filter(
          (l): l is AuraLine =>
            l != null &&
            typeof l === "object" &&
            typeof l.axis === "number" &&
            l.axis >= 0 &&
            l.axis < STAT_COUNT &&
            typeof l.amount === "number" &&
            Number.isFinite(l.amount),
        )
      : [],
    // An area key the SSOT no longer knows reads as unset rather than
    // silently folding a row that has no home.
    area: typeof c.area === "string" && AREA_BY_KEY.has(c.area) ? c.area : null,
    areaBonuses: rows,
  };
}

/** A stored per-axis sheet: exactly the eight axes, each a number or null.
 *  Anything else reads as no sheet rather than as a partial one the column
 *  would render holes from. */
function normalizeSheet(v: unknown): (number | null)[] | null {
  if (!Array.isArray(v) || v.length !== STAT_COUNT) return null;
  const out = v.map((x) => (typeof x === "number" && Number.isFinite(x) ? x : null));
  // All-null is the same as no sheet at all, and storing it would leave the
  // column naming a stage it can say nothing about.
  return out.some((x) => x != null) ? out : null;
}

/** A stored enemy source — shape guard only; anything half-formed reads as
 *  no source, which the card shows as hand-typed numbers. */
export function normalizeEnemySource(v: unknown): EnemySource | null {
  if (v == null || typeof v !== "object") return null;
  const s = v as Partial<EnemySource> & { t?: unknown };
  if (s.t === "stage") {
    const q = s as Partial<Extract<EnemySource, { t: "stage" }>>;
    return {
      t: "stage",
      who: normalizeStageEnemy(q.who),
      round: typeof q.round === "number" && q.round > 0 ? Math.round(q.round) : null,
      sheet: normalizeSheet(q.sheet),
    };
  }
  if (s.t === "named") {
    const q = s as Partial<Extract<EnemySource, { t: "named" }>>;
    return typeof q.id === "string" && q.id !== "" ? { t: "named", id: q.id } : null;
  }
  if (s.t === "battle") {
    const q = s as Partial<Extract<EnemySource, { t: "battle" }>>;
    const sheet = normalizeSheet(q.sheet);
    return typeof q.key === "string" && sheet != null ? { t: "battle", key: q.key, sheet } : null;
  }
  return null;
}

/** A stored stage champion is only kept when it names one — a half-decoded
 *  pick would fill the Enemy card with zeros. */
function normalizeStageEnemy(v: unknown): StageEnemyPick | null {
  if (v == null || typeof v !== "object") return null;
  const e = v as Partial<StageEnemyPick>;
  if (typeof e.heroTypeId !== "number" || !Number.isFinite(e.heroTypeId)) return null;
  return {
    heroTypeId: e.heroTypeId,
    level: typeof e.level === "number" && e.level > 0 ? Math.round(e.level) : 1,
    grade: typeof e.grade === "number" && e.grade > 0 ? Math.round(e.grade) : 1,
    boss: e.boss === true,
  };
}

/** One set setup: which sets a run may/must use. Setup 1 lives on the
 *  settings' own `requiredSets`/`excludedSets`; the alternatives carry the
 *  same two fields, so one shape serves the whole stack. */
export type SetSetup = {
  requiredSets: { set: number; pieces: number }[];
  excludedSets: number[];
};

/** A setup with nothing chosen — the state a fresh alternative starts in,
 *  and the test for "may we add another one" (a setup that says nothing
 *  would search exactly what its predecessor already searched). */
export function isDefaultSetup(s: SetSetup): boolean {
  return s.requiredSets.length === 0 && s.excludedSets.length === 0;
}

/** Every setup as AUTHORED, setup 1 first — what the Sets tab renders, empty
 *  and duplicate blocks included. A RUN takes `runnableSetups` instead. */
export function setSetups(s: OptimizerSettings): SetSetup[] {
  return [{ requiredSets: s.requiredSets, excludedSets: s.excludedSets }, ...s.setAlternatives];
}

/** A setup's identity as a string — order-independent, so two setups that
 *  name the same sets in a different order are correctly ONE setup. */
function setupKey(s: SetSetup): string {
  const req = s.requiredSets
    .filter((r) => r.pieces > 0)
    .map((r) => `${r.set}x${r.pieces}`)
    .sort()
    .join(",");
  const ban = [...new Set(s.excludedSets)].sort((a, b) => a - b).join(",");
  return `${req}|${ban}`;
}

/** The setups a run actually searches: authored order, DUPLICATES REMOVED.
 * Two identical setups would search the same gear
 *  twice for the same answer, so the second is dropped — which is what lets
 *  "Add alternative" stay enabled always: an empty or repeated block costs
 *  nothing until it says something new.
 *
 *  An EMPTY setup is NOT special-cased away: "no set rules" is a legitimate
 *  thing to compare against ("best build overall vs. best 4-Savage build"),
 *  and two empty ones collapse through the same key like any other pair. The
 *  result is never empty — one setup always survives.
 *
 *  Indices are the AUTHORED ones, so a build tagged "Setup 3" points at the
 *  block the user can see, not at a position in this filtered list. */
export function runnableSetups(s: OptimizerSettings): { index: number; setup: SetSetup }[] {
  const seen = new Set<string>();
  const out: { index: number; setup: SetSetup }[] = [];
  for (const [index, setup] of setSetups(s).entries()) {
    const key = setupKey(setup);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ index, setup });
  }
  return out;
}

/** The Sets tab's one-line status: how many setups will actually run, and
 *  whether any authored block is redundant. */
export function setupsSummary(s: OptimizerSettings, t: TranslateFn): string {
  const authored = setSetups(s).length;
  const runs = runnableSetups(s).length;
  if (authored === 1) return t("setups.explain");
  const dropped = authored - runs;
  const base = t("setups.runs", { count: runs });
  return dropped > 0 ? t("setups.skipped", { summary: base, count: dropped }) : base;
}

/** A setup's name in the UI and on a build's tag. Setups are numbered rather
 *  than named after their sets: a setup can require several sets, ban a
 *  dozen, or (as setup 1 often does) say nothing at all — and "Setup 2" is
 *  stable while its contents are still being edited. */
export function setupLabel(index: number, t: TranslateFn): string {
  return t("setups.label", { n: index + 1 });
}

/** What a run scores BESIDES its gear: the blessing, the relic and the
 *  mastery page. `null` in any field = the one the champion actually has,
 *  exactly what each single pick has always meant.
 *
 *  ONE of each. These used to stack into a cartesian of
 *  alternatives; the pick changes a stat/effect fold rather than the search
 *  space, so comparing two is cheap to do by hand and cueing whole runs is the
 *  general answer (BACKLOG F1h). The type survives because a stored build
 *  carries its variant index and the Results column reads it back. */
export type GrantVariant = {
  blessingId: number | null;
  /** The awakening rank the blessing was scored at (null = her own). */
  blessingGrade: number | null;
  relicId: number | null;
  /** The level the relic's stat lines were read at (null = the default). */
  relicLevel: number | null;
  masteries: number[] | null;
};

/** The single variant a run scores, as a LIST of one — so the run loop and
 *  the Results origin column keep the shape they already had, and a future
 *  run queue (BACKLOG F1h) can hand back several without moving them. */
export function grantVariants(s: OptimizerSettings): GrantVariant[] {
  return [
    {
      blessingId: s.blessingId,
      blessingGrade: s.blessingGrade,
      relicId: s.relicId,
      relicLevel: s.relicLevel,
      masteries: s.masteries,
    },
  ];
}

/** A variant's name on a stored build's tag. Champions have no gender in this
 *  app, so an unchanged pick reads "equipped" rather
 *  than "hers" — and that is the plainer word for it anyway. */
export function grantVariantLabel(v: GrantVariant, t: TranslateFn): string {
  const blessing =
    v.blessingId == null
      ? t("grant.equippedBlessing")
      : (blessingInfo(v.blessingId)?.name ?? t("grant.noBlessing"));
  const relic =
    v.relicId == null
      ? t("grant.equippedRelic")
      : (relicInfo(v.relicId)?.name ?? t("grant.noRelic"));
  return t("grant.variantPair", { blessing, relic });
}

export type OptimizerSettings = {
  stats: StatConfig[];
  /** eHP's own priority (pseudo-stat, 0..PRIORITY_MAX) — ONE mode (the balanced/survival split is gone): a scored eHP
   *  joins the pool like a stat and owns HP/DEF (their sliders park). */
  ehpPriority: number;
  /** The Damage pseudo-stat: a scored Damage owns the selected skill's
   *  formula axes plus C.RATE/C.DMG (their sliders park). */
  damage: DamageConfig;
  requiredSets: { set: number; pieces: number }[];
  excludedSets: number[];
  /** ALTERNATIVE set setups (F5b). The pair above is
   *  setup 1; each entry here is one more, and the run searches ONCE PER
   *  SETUP, ranking every setup's builds together with the setup named on
   *  each build. Empty (the default) = one setup, i.e. exactly the run this
   *  page did before — no migration, and a stored config without the key
   *  deserializes to it. */
  setAlternatives: SetSetup[];
  /** Equal-score builds rank by these keys, in order. (In an eHP-only run
   *  an "ehp" key is redundant with the score and the solver drops it.) */
  tieBreakers: TieBreakKey[];
  /** How close to the best score still counts as a tie, in PERCENT of it
   *  (0..20, three decimals). Builds inside the band
   *  rank by the tie breakers instead of by raw score; 0 = exact ties only,
   *  the classic rule. Meaningless without a breaker, and the solver
   *  ignores it then. */
  tieTolerance: number;
  slots: Record<string, SlotConfig>;
  /** Glyph theorycraft floors per glyphable substat kind (the Slots tab's Glyph floors card). */
  glyphs: Record<string, GlyphFloor>;
  pool: PoolConfig;
  /** Mastery theorycraft: null = the champion's real (synced) picks apply;
   *  a list = score with exactly these picks. */
  masteries: number[] | null;
  /** Blessing theorycraft: null = the blessing the
   *  champion actually wears; an id = score its combat effect instead. Same
   *  shape and same "reset to the champion's own" gesture as `masteries` —
   *  0 is a real value here (score as if she wore none). */
  blessingId: number | null;
  /** The awakening RANK to score at — null = her own. A rank is stat lines
   *  (by her rarity, `awakeningLines`) AND the `ownersDoubleAscendLevel`
   *  every blessing ladder reads, so both follow ("what if I awakened her
   *  to 6"). */
  blessingGrade: number | null;
  /** Score her raised to max level, rank and ascension (her top ascension
   *  VARIANT's own sheet, its gear slots and its kit) — false = her real
   *  progress. Rust `apply_max_ascended`. */
  maxAscended: boolean;
  /** With `maxAscended`: score at this level / rank / ascension instead of
   *  the top (null = the top), inside the game's caps (`scoredRaise`). Rust
   *  `ascended_level` / `ascended_rank` / `ascended_ascension`. */
  ascendedLevel: number | null;
  ascendedRank: number | null;
  ascendedAscension: number | null;
  /** Relic theorycraft, exactly like `blessingId` — null = the worn relic.
   *  A champion wears ONE relic (`RelicDataByHeroId` keys by hero), so this
   *  is one pick, not a per-piece choice. A pick scores the relic's combat
   *  effect AND its stat lines. */
  relicId: number | null;
  /** The level the relic theorycraft is read at — a relic's stat lines are
   *  a function of its level. null = the pick's drop-rank ceiling
   *  (`relicDefaultLevel`), or the worn relic's own level when nothing is
   *  picked. Set with no pick, it re-reads the WORN relic at that level
   *  ("what if I levelled it"). */
  relicLevel: number | null;
  /** Gemstone theorycraft, one entry per gem slot of the scored relic: null
   *  = the slot keeps what it holds, 0 = empty, a kind = that gemstone.
   *  null for the whole list = every slot as worn (Rust `scored_stones`). */
  stonePicks: (number | null)[] | null;
  // Blessing/relic/mastery ALTERNATIVES are gone:
  // stacking them made a run a cartesian across four stacks for picks that
  // change a stat fold rather than the search space. Cueing whole runs is the
  // general answer — BACKLOG F1h. `setAlternatives` above stays: a set
  // requirement genuinely reshapes which gear is admissible.
  /** Metamorph form to score (1 = base, 2 = alt) — meaningful for
   *  Mythicals only; kits AND base stats differ per form. Old stored
   *  settings deserialize to 1 (the Rust side defaults the same way). */
  form: number;
  /** What the team brings to the fight — the leader's aura and the
   *  account's area-bonus row (Scenario tab). WHERE the fight is rides the
   *  enemy (`damage.enemy.place`), and the area follows it. */
  context: ChampionContextConfig;
};

/** A score-less setup: nothing weighted (pseudo-stats included) AND no tie
 *  breaker to promote to the objective — every build would score 0.0 and
 *  rank arbitrarily, so a search keeps one and calls it the answer. The
 *  factory defaults are exactly this. The Optimizer's Run refuses it and the
 *  queue fails a row on it; both ask here. */
export function scoresNothing(s: OptimizerSettings): boolean {
  return (
    s.ehpPriority <= 0 &&
    s.damage.priority <= 0 &&
    s.stats.every((c) => c.priority <= 0) &&
    s.tieBreakers.length === 0
  );
}

/** A fresh scenario aimed at the configured enemy — the one call every page
 *  seeds a champion, a scratch team or a decode base from. */
export function defaultSettingsFor(config?: AppConfig | null): OptimizerSettings {
  return defaultSettings(enemyDefaults(config));
}

/**
 * What a fresh scenario's Enemy card starts as, from Settings: the configured
 * enemy, at Nowhere, and — when the defaults are aimed at a named enemy — that
 * enemy as its source, so the card's chip row can press it. The app's own
 * default stands in when nothing is configured yet.
 *
 * Applied only where a scenario is BUILT, never to one already stored: changing
 * the setting re-aims new work and leaves finished work alone.
 *
 * Takes the WHOLE config, never the `enemy` group alone: a default aimed at a
 * named enemy resolves through that id (`defaultEnemy`), so the card starts at
 * what the enemy says TODAY rather than at the copy stored when it was picked.
 * The stored numbers answer only for an unaimed ("Custom" / None) default,
 * which is the one case there is no name to resolve.
 */
export function enemyDefaults(config?: AppConfig | null): EnemyConfig {
  // A named enemy states its own level too, so it re-aims the whole fight;
  // unaimed, the stored numbers ARE the answer.
  const named = defaultEnemy(config);
  const cfg = named ? enemyDefaultsFor(named) : config?.enemy;
  const kind = cfg?.kind;
  // Nothing configured at all: the shipped Squishy, whole. A config that
  // exists states its own fight, down to "not chosen".
  const base: Omit<
    EnemyConfig,
    | keyof typeof ENEMY_CIRCUMSTANCES
    | "maxHpCap"
    | "maxHpCapFlat"
    | "maxHpCapFlatIsInitial"
    | "place"
    | "source"
  > =
    cfg == null
      ? {
          hp: SQUISHY_HP,
          def: SQUISHY_DEF,
          atk: SQUISHY_ATK,
          spd: SQUISHY_SPD,
          res: SQUISHY_RES,
          acc: SQUISHY_ACC,
          level: SQUISHY_LEVEL,
          kind: "pvp",
          ignoreDef: SQUISHY_IGNORE_DEF,
        }
      : // A config that EXISTS answers for every field it states, and "not
        // stated" is a real answer — which is exactly `UNAIMED_ENEMY`, the
        // same shape a partial stored fight is completed from.
        UNAIMED_ENEMY;
  return {
    ...ENEMY_CIRCUMSTANCES,
    // The SHIPPED fight, and the only stats stated here. `base` is what an
    // ABSENT config resolves to — a first run, or the null config the
    // roster-damage column passes — so the app opens on the target it ships
    // aimed at rather than on a second set of numbers agreeing with nothing.
    //
    // It is a FALLBACK, never a base layer: an `enemy` group that exists
    // answers for every field it states, and "not stated" is a real answer
    // there (kind `""` means unaimed, and must not read as the shipped
    // "pvp"). That is what `base` being chosen by `cfg == null` — rather than
    // spread underneath `cfg` — buys.
    ...base,
    // A fresh scenario fights NOWHERE; a place is picked, never assumed.
    place: null,
    // The named enemy the defaults are aimed at is the card's pressed chip
    // from the start; unaimed defaults are hand-typed numbers.
    source: named == null ? null : { t: "named", id: named.id },
    ...(cfg?.hp != null ? { hp: cfg.hp } : {}),
    ...(cfg?.def != null ? { def: cfg.def } : {}),
    ...(cfg?.atk != null ? { atk: cfg.atk } : {}),
    // The target's own three, carried exactly like ATK — without them a
    // scenario seeded from a named target would hold 0s the target does not
    // state, and the column's preset match (which compares numbers) would
    // read "Custom target" on a fresh account.
    ...(cfg?.spd != null ? { spd: cfg.spd } : {}),
    ...(cfg?.res != null ? { res: cfg.res } : {}),
    ...(cfg?.acc != null ? { acc: cfg.acc } : {}),
    ...(cfg?.level != null ? { level: cfg.level } : {}),
    // An empty string is the config's "not chosen", which is null here — as
    // is anything that is not one of the three kinds, so a hand-edited config
    // cannot leave the card looking chosen while folding nothing.
    ...(kind && (ENEMY_KINDS as string[]).includes(kind) ? { kind: kind as EnemyKind } : {}),
    ...(cfg?.ignore_def != null ? { ignoreDef: cfg.ignore_def } : {}),
    // The clamp follows whatever kind this ended up being — unless the user
    // set one, and `null` IS a setting ("this boss does not cap"), which is
    // why the key's PRESENCE decides rather than its value. Clamped: a
    // hand-edited config cannot seed a share above the enemy's whole HP.
    maxHpCap:
      cfg && "max_hp_cap" in cfg
        ? cfg.max_hp_cap == null
          ? null
          : Math.min(1, Math.max(0, cfg.max_hp_cap))
        : maxHpCapDefault(
            kind && (ENEMY_KINDS as string[]).includes(kind) ? (kind as EnemyKind) : null,
          ),
    // The ABSOLUTE clamp has no kind to follow — it is a named boss's own
    // number — so it is simply carried when stored and absent otherwise.
    maxHpCapFlat: cfg?.max_hp_cap_flat != null ? Math.max(0, cfg.max_hp_cap_flat) : null,
    // The enemy DEFAULTS are hand-typed numbers (Settings) or a named
    // enemy's own — never a stage pick — so the cap they state is nobody's
    // "Initial incoming damage" passive. Only a picked boss can say that,
    // and `applyStagePick` is where it gets said.
    maxHpCapFlatIsInitial: false,
  };
}

export function defaultSettings(enemy?: EnemyConfig): OptimizerSettings {
  const slots: Record<string, SlotConfig> = {};
  for (const slot of SLOT_IDS)
    slots[String(slot)] = { mode: "search", mains: [], ascend: [], ascendNone: false };
  return {
    // Every priority starts at 0 — stats (and eHP) are opted in per
    // champion, so a fresh run scores nothing until
    // configured. The CLASSIC 8 axes only: anomalous substats are scenario
    // modifiers, not targetable stats — they reach
    // the score through the Damage/eHP folds, never a slider of their own,
    // exactly as DEF% and flat DEF reach it as one DEF row. Stored settings
    // from the brief window when they had rows are truncated by the merge.
    stats: Array.from({ length: STAT_COUNT }, (_, axis) => ({
      priority: 0,
      min: null,
      max: null,
      cap: statCap(axis),
      withBuffs: false,
      minRel: null,
      maxRel: null,
    })),
    ehpPriority: 0,
    damage: defaultDamage(enemy),
    requiredSets: [],
    excludedSets: [],
    setAlternatives: [],
    // NO factory tie breaker: tie mode keeps every
    // score-tied branch alive and costs real search time — breakers are
    // strictly opt-in.
    tieBreakers: [],
    tieTolerance: 0,
    slots,
    glyphs: {},
    pool: {
      othersGear: true,
      // Unclaimed gear stays OUT of a run unless asked for
      // — you cannot equip what you have not claimed.
      inboxGear: false,
      excludedChampions: [],
      // NOTHING protected by default — the same rule
      // "Protect teams" already followed. A fresh champion's settings are
      // authored without the account in hand, so protecting every default
      // tag up front guessed at a policy the user had not stated and quietly
      // shrank the pool of a first run. Protection is opt-in, one tag at a
      // time, on a screen where the tags are visible.
      excludedTags: [],
      excludedTeams: [],
      onlyGearTags: [],
      neverGearTags: [],
      level16: false,
      maxAscension: false,
    },
    masteries: null,
    blessingId: null,
    blessingGrade: null,
    maxAscended: false,
    ascendedLevel: null,
    ascendedRank: null,
    ascendedAscension: null,
    relicId: null,
    relicLevel: null,
    stonePicks: null,
    form: 1,
    context: defaultContext(),
  };
}

/** A stored required-set list — the same tolerance as `nums`, for the
 *  one shape a setup adds. Shared by setup 1 and every alternative. */
function requiredSetList(v: unknown): { set: number; pieces: number }[] {
  return Array.isArray(v)
    ? v.filter(
        (r): r is { set: number; pieces: number } =>
          r != null && typeof r === "object" && typeof (r as { set?: unknown }).set === "number",
      )
    : [];
}

/**
 * Serializes a settings-shaped value with its object keys in a FIXED order,
 * so two structurally equal settings always produce the same string.
 *
 * `JSON.stringify` follows insertion order, and the two things the optimizer
 * compares are never built the same way: the LIVE settings come from
 * `defaultSettings()` plus reducer edits, while a STORED one comes back
 * through SQLite as a `serde_json::Value` — a `BTreeMap`, so its keys arrive
 * alphabetically sorted — and is then rebuilt by [`mergeSettings`], whose
 * `{...base, ...s, ...overrides}` shape orders keys by whatever the stored
 * copy happened to carry. `slots` and `glyphs` are `Record<string, …>` and
 * inherit that sorted order wholesale.
 *
 * The result was a comparison that reported a difference between a run and
 * the settings that produced it, on identical values: the Results tab's "The
 * settings changed since this run — re-run to match." showed on essentially
 * every restored run, and the config / panel dirty dots lit the moment a
 * preset was loaded.
 *
 * Sorting the keys makes the comparison structural, which is what all four
 * call sites always meant. Arrays keep their order — there it is meaning, not
 * representation ([`OptimizerSettings.tieBreakers`] ranks by position).
 */
export function canonicalSettings(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return v;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      out[k] = (v as Record<string, unknown>)[k];
    }
    return out;
  });
}

/**
 * Whether two settings-shaped values differ in VALUE — the one door for "has
 * this moved since?", so no caller re-invents it and rediscovers either half
 * of what made this necessary.
 *
 * Both sides are decoded through `mergeSettings` against the SAME base before
 * they are compared. That is the load-bearing part: the two things the
 * optimizer compares are decoded at different times against different bases —
 * a saved run's settings come back through a bare `defaultSettings()`, while
 * the live ones were built from `defaultSettingsFor(config)` — so
 * every field the stored copy never stated resolved to the shipped fallback on
 * one side and the configured default on the other. Seven of them, none ever
 * edited by anyone, which is why the Results tab claimed a change on
 * essentially every restored run.
 *
 * Pass the `base` the live side was built from wherever it is in reach; the
 * comparison then answers what it always meant to — did the USER change
 * anything — rather than which decoder ran.
 */
export function settingsDiffer(a: unknown, b: unknown, base?: OptimizerSettings): boolean {
  const seed = base ?? defaultSettings();
  return canonicalSettings(mergeSettings(a, seed)) !== canonicalSettings(mergeSettings(b, seed));
}

/**
 * The same question for a PANEL SLICE — a partial settings object holding one
 * tab's fields (`sliceOf`).
 *
 * A slice must NOT go through `mergeSettings`: that expands a partial into
 * whole settings, so two slices touching different fields would be compared
 * on everything they both left out and read as equal. The key-ordering half of
 * [`settingsDiffer`] still applies, so this is the canonical compare alone.
 */
export function slicesDiffer(a: unknown, b: unknown): boolean {
  return canonicalSettings(a) !== canonicalSettings(b);
}

/**
 * Deep-merges stored settings over the defaults (tolerates old shapes) — the
 * ONE door stored/imported settings come through, whether from a champion's
 * row, a saved run or an exported file.
 *
 * `base` is what a field the stored copy does NOT state falls back to, and it
 * must be the same base the LIVE settings were built from or the two disagree
 * on values the user never touched. The page passes
 * `defaultSettingsFor(config)`; omitting it means the bare shipped
 * defaults, which is right only where no config is in reach (a pure decode).
 *
 * Getting this wrong is what made the Results tab say "the settings changed
 * since this run — re-run to match." on essentially every restored run.
 * A run stored as `{ehpPriority: 100}` decoded its unstated
 * enemy to the shipped Squishy while the live settings held the CONFIGURED
 * one — seven fields apart (`damage.enemy.def/atk/spd/res/acc/kind/ignoreDef`),
 * none of them edited by anyone. Only the enemy: it is the sole slice a
 * config seeds, which is exactly why the base has to travel with the decode.
 */
export function mergeSettings(stored: unknown, base = defaultSettings()): OptimizerSettings {
  if (stored == null || typeof stored !== "object") return base;
  const s = stored as Partial<OptimizerSettings>;
  const slots = { ...base.slots };
  for (const [id, raw] of Object.entries(s.slots ?? {})) {
    slots[id] = normalizeSlotConfig(raw);
  }
  return {
    ...base,
    ...s,
    // Priorities are numeric shares now; normalizePriority absorbs the
    // retired ladder strings older stores carry.
    stats: base.stats.map((d, i) => {
      const merged = { ...d, ...(s.stats?.[i] ?? {}) };
      return {
        ...merged,
        priority: normalizePriority(merged.priority),
        // Opt-in: absent (every store before it) or junk reads as off.
        withBuffs: merged.withBuffs === true,
        minRel: decodeStatRelation(merged.minRel),
        maxRel: decodeStatRelation(merged.maxRel),
      };
    }),
    ehpPriority: normalizePriority(s.ehpPriority ?? base.ehpPriority),
    // An ABSENT damage group falls back to the base's — which carries the
    // configured enemy when the caller passed a seeded base. Decoding it
    // through `normalizeDamage` instead would invent the shipped Squishy.
    damage: s.damage == null ? base.damage : normalizeDamage(s.damage),
    slots,
    glyphs: normalizeGlyphs(s.glyphs),
    pool: {
      ...base.pool,
      ...(s.pool ?? {}),
      // The upgrade transforms are opt-in booleans — anything but true
      // (older stores, junk) reads as off.
      level16: s.pool?.level16 === true,
      maxAscension: s.pool?.maxAscension === true,
      // Opt-in, so a stored config from before it existed reads as "off" —
      // which is the default anyway.
      inboxGear: s.pool?.inboxGear === true,
      // Both are iterated and `.includes`d all over the tabs — a stored
      // non-array would throw there, so it never leaves this door as one.
      excludedChampions: nums(s.pool?.excludedChampions),
      // Reads like its siblings, and must: NOTHING is protected by default
      // (see `defaultSettings`), so an unstated list and
      // a cleared one mean the same thing and there is no base to inherit. A
      // fallback to `base.pool.excludedTags` would be a no-op today and,
      // the day a non-empty default is shipped, would make a deliberate clear
      // un-storable for any payload that omits the key.
      excludedTags: nums(s.pool?.excludedTags),
      excludedTeams: strs(s.pool?.excludedTeams),
      onlyGearTags: nums(s.pool?.onlyGearTags),
      neverGearTags: nums(s.pool?.neverGearTags),
    },
    // Array-shaped fields are `.reduce`/`.filter`/`.includes`d by the tabs;
    // anything that isn't an array of the right shape reads as empty rather
    // than throwing on render.
    requiredSets: requiredSetList(s.requiredSets),
    excludedSets: nums(s.excludedSets),
    // Alternative setups (F5b). Each is decoded through the same door as
    // setup 1 above, and a stored config from before they existed simply
    // has none — which IS the old single-setup run.
    setAlternatives: Array.isArray(s.setAlternatives)
      ? s.setAlternatives.map((a) => ({
          requiredSets: requiredSetList((a as Partial<SetSetup> | null)?.requiredSets),
          excludedSets: nums((a as Partial<SetSetup> | null)?.excludedSets),
        }))
      : [],
    // No factory tie breaker (tie mode costs real search time):
    // a stored list is deliberate and stays. Keys must be ones
    // the UI can name and colour: "ehp"/"damage" or a CLASSIC stat axis.
    tieBreakers: Array.isArray(s.tieBreakers)
      ? s.tieBreakers.filter(
          (k): k is TieBreakKey =>
            k === "ehp" ||
            k === "damage" ||
            (typeof k === "number" && Number.isInteger(k) && k >= 0 && k < STAT_COUNT),
        )
      : base.tieBreakers,
    tieTolerance: normalizeTieTolerance(s.tieTolerance, base.tieTolerance),
    // Mastery theorycraft: null = the champion's real picks (the default).
    masteries: Array.isArray(s.masteries) ? nums(s.masteries) : null,
    // Blessing/relic theorycraft: null = what she actually wears. 0 IS a
    // stored choice ("score as if she wore none"), so the guard is the type,
    // never truthiness.
    blessingId: typeof s.blessingId === "number" ? s.blessingId : null,
    blessingGrade: typeof s.blessingGrade === "number" ? s.blessingGrade : null,
    maxAscended: s.maxAscended === true,
    ascendedLevel: typeof s.ascendedLevel === "number" ? s.ascendedLevel : null,
    ascendedRank: typeof s.ascendedRank === "number" ? s.ascendedRank : null,
    ascendedAscension: typeof s.ascendedAscension === "number" ? s.ascendedAscension : null,
    relicId: typeof s.relicId === "number" ? s.relicId : null,
    relicLevel: typeof s.relicLevel === "number" ? s.relicLevel : null,
    stonePicks: normalizeStonePicks(s.stonePicks),
    // Metamorph form: only 2 (alt) is a deliberate stored choice.
    form: s.form === 2 ? 2 : 1,
    context: normalizeContext(s.context),
  };
}

// ---------------------------------------------------------------------------
// saved runs + named configs (persisted per account; see store.rs `runs` and
// `presets`). A result is only meaningful together with the settings it was
// scored under and the moment it was produced — so the three travel as ONE
// record, and both the auto-saved last run and a user-saved config carry it.
// ---------------------------------------------------------------------------

/** A finished run, everything Results needs to render it without the search:
 *  the builds, the score-display mode of THAT run, the settings they were
 *  scored under, the current-gear reference numbers, and when it finished. */
export type SavedRun = {
  championId: number;
  builds: SolverBuild[];
  /** Score-display mode snapshotted at run start — later settings edits must
   *  never reformat finished results. */
  survival: boolean;
  damageRun: boolean;
  /** Whether the search exhausted its space (vs stopped early). */
  complete: boolean;
  /** Share (0..1) of the space the exhaustive pass settled — what an
   *  incomplete run's builds are actually worth. Absent on rows stored
   *  before it was recorded, which is why the note treats it as unknown
   *  rather than as a measured zero. */
  covered?: number;
  /** Stopped from the converged state (green Finish) — reads as finished. */
  stoppedConverged: boolean;
  currentDamage: number | null;
  currentScore: number | null;
  /** The worn sets' cut and shield share [cut, shield] for the reference
   *  row's eHP. Absent on runs stored before it — read as none. */
  currentSetAxes?: [number, number];
  /** The run's ghost-pass divisors — what `currentScore` is a fraction OF.
   *  Kept so the reference row can be re-scored when her gear moves
   *  (`api.optimizerScoreWorn`): the score describes the loadout she wore
   *  when the run finished, and equipping one of its own builds changes
   *  exactly that. Null on a run stored before it was kept, which simply
   *  cannot be re-scored — its row keeps behaving as it always did. */
  potentials: Potentials | null;
  /** The settings the builds were scored under (theorycraft included). */
  settings: OptimizerSettings;
  /** Epoch ms the run finished. */
  finishedMs: number;
  /** Wall-clock seconds the search took (null = unknown, e.g. reattached). */
  elapsedSeconds: number | null;
  /** The vault's CONTENT tag at run time (`AccountData.gearChangedMs`) — a
   *  later one means the gear itself moved and the results describe pieces the
   *  account may no longer have. Deliberately not the sync clock: syncing
   *  changes nothing about the pool, so a tag that moved on every sync cried
   *  wolf on every quiet re-read. */
  gearChangedMs: number | null;
  /** What the search was computed FROM, as a digest (Rust `input_digest`):
   *  the candidate pieces, her sheet and the compiled scoring settings. The
   *  Results tab asks for today's digest of the same settings — a different
   *  one means the run no longer describes the account. Null on a run stored
   *  before the digest was kept; such a run falls back on `gearChangedMs`. */
  inputDigest: string | null;
  /** Pieces in the searched pool, for the run's one-line provenance. */
  poolPieces: number | null;
  /** The Min and Max her team-mates' relations came to for THIS run (F16):
   *  the run held her to them on top of `settings`, which keep the
   *  relations themselves. Kept so the Results band says what the run used,
   *  and so the run's digest is asked again with them (`inputDigestSettings`).
   *  Absent on a run that had none, and on every run stored before them —
   *  no migration step: nothing was renamed or retired. */
  teamBounds?: TeamBound[];
};

/** A team entry's saved gear, frozen: the slots and the pieces as then seen. */
export type SavedGearCopy = Pick<TeamGearEntry, "gear" | "pieces">;

/** A stored `SavedGearCopy`, or null: a malformed one is dropped. */
export function decodeSavedGearCopy(raw: unknown): SavedGearCopy | null {
  if (raw == null || typeof raw !== "object") return null;
  const r = raw as Partial<SavedGearCopy>;
  if (r.gear == null || typeof r.gear !== "object") return null;
  const gear = Object.fromEntries(
    Object.entries(r.gear).filter((e): e is [string, number] => typeof e[1] === "number"),
  );
  const pieces = r.pieces != null && typeof r.pieces === "object" ? r.pieces : undefined;
  return pieces ? { gear, pieces } : { gear };
}

/** A run's provenance as the Results band reads it — when it finished, how
 *  long it took, what the vault looked like then, and what its team bounds
 *  came to. The ONE shape the page's session and the Results tab share. */
export type RunProvenance = Pick<
  SavedRun,
  "finishedMs" | "elapsedSeconds" | "gearChangedMs" | "poolPieces" | "teamBounds"
>;

/** Where a relation read its team-mate's value (F16): their build from this
 *  team run, the build kept for them (built above, or set aside after a
 *  run), or their current gear. */
export type MateFrom = "run" | "kept" | "worn";

/** One bound a team run resolved from a relation (F16), in the member's own
 *  reading of the stat (with buffs where her row says so). `theirs`: the
 *  relation is the other member's and names this one — her bound is its
 *  other side. */
export type TeamBound = {
  axis: number;
  kind: RelKind;
  value: number;
  mate: number;
  mateValue: number;
  from: MateFrom;
  theirs: boolean;
  by: number;
  unit: RelationUnit;
  /** How many team-mates the relation compared, when more than one: `mate`
   *  is the one that set the bound (the highest for a Min, the lowest for a
   *  Max). Absent for one, and on every run stored before lists. */
  among?: number;
};

/** A run's stored bounds, or none: a malformed row is dropped, never read. */
export function decodeTeamBounds(raw: unknown): TeamBound[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.flatMap((row: unknown): TeamBound[] => {
    if (row == null || typeof row !== "object") return [];
    const b = row as Record<string, unknown>;
    const axis = num(b.axis, null);
    const value = num(b.value, null);
    const mate = num(b.mate, null);
    const mateValue = num(b.mateValue, null);
    const by = num(b.by, null);
    const kind = b.kind === "min" || b.kind === "max" ? b.kind : null;
    const from = b.from === "run" || b.from === "kept" || b.from === "worn" ? b.from : null;
    if (axis == null || value == null || mate == null || mateValue == null || by == null) return [];
    if (kind == null || from == null) return [];
    const unit = decodeRelationUnit(b.unit);
    const among = num(b.among, null);
    return [
      {
        axis,
        kind,
        value,
        mate,
        mateValue,
        from,
        theirs: b.theirs === true,
        by,
        unit,
        ...(among != null && among > 1 ? { among } : {}),
      },
    ];
  });
  return out.length > 0 ? out : undefined;
}

/** `{ teamBounds }` when a stored row carries any, else nothing. */
function teamBoundsField(raw: unknown): Pick<SavedRun, "teamBounds"> {
  const teamBounds = decodeTeamBounds(raw);
  return teamBounds ? { teamBounds } : {};
}

/** `settings` held to `bounds` as well: each Min only rises and each Max
 *  only falls (the tighter of the typed value and the bound wins). The one
 *  way a team run's bounds reach a run, and its digest asked again. */
export function withTeamBounds(
  settings: OptimizerSettings,
  bounds: readonly TeamBound[] | undefined,
): OptimizerSettings {
  if (!bounds?.length) return settings;
  const next = structuredClone(settings);
  for (const b of bounds) {
    const cfg = next.stats[b.axis];
    if (!cfg) continue;
    if (b.kind === "min") cfg.min = cfg.min == null ? b.value : Math.max(cfg.min, b.value);
    else cfg.max = cfg.max == null ? b.value : Math.min(cfg.max, b.value);
  }
  return next;
}

/** A GAIN, formatted — signed, one decimal, a percent (`+53.0%`).
 *
 *  THE one spelling, because a gain is read off three different things and
 *  must look identical every time: a saved run (`runGainLabel`), a queue
 *  entry's own outcome (`outcomeGainLabel`), and the mean across a team's
 *  members. Those sat as three copies of the same template literal in three
 *  files, so a change to the precision or the sign would have landed on some
 *  of them and left a team's mean rendering differently from the member gains
 *  on the very same card.
 *
 *  Null for a ratio that is not finite — the callers' "nothing honest to
 *  say". */
export function gainLabel(gain: number): string | null {
  if (!Number.isFinite(gain)) return null;
  return `${gain >= 0 ? "+" : ""}${fixed(gain * 100, 1)}%`;
}

/** Slack on "is this score BETTER than that one", as a share of the baseline.
 *
 *  A score is a sum of decoded stat lines run through the objective, so two
 *  sheets a player reads as identical can differ by a float ULP — and the
 *  same run then claims a find while `gainLabel` renders it `+0.0%`. The
 *  threshold sits just under the one decimal a gain is ever SHOWN at
 *  (`gainLabel`), so the band and the number can never disagree: anything
 *  this helper calls a win rounds to at least +0.1%.
 *
 *  The Rust twin is `optimizer::FLOOR_EPS` — same reasoning, on the floors. */
const GAIN_EPS = 0.0005;

/** Did the best build actually improve on the baseline the run measured
 *  against (the gear the champion was WEARING)?
 *
 *  THE one comparison, because it is read off two different surfaces and must
 *  agree on both: the Results band's headline ("nothing beat the current
 *  gear") and the gain `runGainLabel` prints beside it. A raw `>` in one of
 *  them let a run claim "every combination searched" next to a `+0.0%`.
 *
 *  Null when there is nothing to compare — no builds, or no reference score
 *  (a run whose ghost pass never established the divisor) — and callers then
 *  say nothing rather than guessing. */
export function beatsBaseline(
  builds: Pick<SolverBuild, "score">[],
  baseline: number | null | undefined,
): boolean | null {
  const gain = baselineGain(builds, baseline);
  return gain == null ? null : gain > GAIN_EPS;
}

/** The best build's gain over the baseline as a fraction, or null when there
 *  is nothing to compare — the raw number [`beatsBaseline`] thresholds and
 *  [`runGainLabel`] formats, so the two read one arithmetic. */
function baselineGain(
  builds: Pick<SolverBuild, "score">[],
  baseline: number | null | undefined,
): number | null {
  if (baseline == null || baseline <= 0) return null;
  const top = builds[0];
  return top ? top.score / baseline - 1 : null;
}

/** A finished run's gain over the gear the champion was WEARING, formatted —
 *  the one answer to "was it worth it?", so the queue rail and the Team
 *  results card cannot state it two different ways. Null when there is
 *  nothing honest to say: no run, no build, or no reference score. */
export function runGainLabel(run: SavedRun | undefined | null): string | null {
  if (!run) return null;
  const gain = baselineGain(run.builds, run.currentScore);
  return gain == null ? null : gainLabel(gain);
}

/** A run's score-display mode read off the DATA — never off the settings
 *  stored beside it, and never by reproducing the score.
 *
 *  WHAT SEPARATES THE TWO KINDS. A run ranked by ONE raw quantity carries that
 *  quantity verbatim in `score`: a damage-only run's score IS its expected
 *  damage, an eHP-only run's score IS its eHP in the fight it was scored in.
 *  Every other run scores a FRACTION OF POTENTIAL, which the solver bounds at
 *  1. The gap between the two is four orders of magnitude — measured over this
 *  account's own stored runs, every fraction run tops out at exactly 1.000 and
 *  the smallest raw run is 33,711 — so the SCALE alone tells them apart, with
 *  no tolerance to tune and nothing to recompute.
 *
 *  WHY IT IS NOT DONE BY MATCHING VALUES. The obvious test — "is the score
 *  equal to the damage / to `ehp(HP, DEF)`?" — is what this used to do, and it
 *  is why the defect kept coming back. It needs two things that are not
 *  reliably available:
 *
 *    • a TOLERANCE. Real solver output does not round-trip exactly: measured
 *      over stored runs, a damage run's score and its own `damage` differ by
 *      up to 6.5e-6, and an eHP run's implied fold wobbles by up to 3e-5
 *      across its builds. The old 1e-6 rejected genuine runs outright.
 *    • the FIGHT, to fold eHP by the scenario's damage-taken reduction. But
 *      the settings stored with a run are not always the ones that scored it
 *      (an account row here carries a run whose scores are eHP folded by
 *      1.3298 while its saved settings record no enemy at all). A fold that
 *      cannot be recomputed cannot be matched against.
 *
 *  So scale decides RAW-vs-FRACTION, and value-matching is used only for the
 *  cheap, tolerant question that remains once a run is known to be raw: is
 *  this raw quantity the damage (which the build states) or the eHP (which it
 *  does not)? That comparison has generous slack precisely because it no
 *  longer has to be exact to be right — being wrong between the two only
 *  mislabels the column's tooltip, never the number.
 *
 *  NOT exported, deliberately: outside this file the mode is only ever wanted
 *  in order to draw or store a score, and `scoreScale` is the one way to do
 *  either. A second caller deriving the mode on its own is exactly how the
 *  display and the record drifted apart four times. */
function inferRunMode(builds: SolverBuild[]): {
  survival: boolean;
  damageRun: boolean;
} {
  if (builds.length === 0) return { survival: false, damageRun: false };
  // A fraction of potential is bounded at ~1 — a deadline-capped ghost can
  // undershoot a divisor and push it a few percent past 1, which the
  // threshold's ~100x headroom absorbs. It sits far above that bound and
  // far below any real raw score, so it needs no per-quantity tuning.
  // `every` (not the top build alone) keeps a merged multi-setup list
  // honest: one fraction-scored setup among raw ones means the list is not
  // a single raw ranking.
  const RAW_FLOOR = 100;
  if (!builds.every((b) => b.score > RAW_FLOOR)) {
    return { survival: false, damageRun: false };
  }
  // Raw it is. WHICH raw quantity only words the tooltip, so the test is
  // deliberately loose (1e-3): the alternative to a confident answer here is
  // not a better one, it is a wrong column heading over a correct number.
  const damageRun = builds.every(
    (b) => b.damage != null && Math.abs(b.score - b.damage) <= Math.abs(b.damage) * 1e-3,
  );
  return { survival: !damageRun, damageRun };
}

/** THE score display of a build list — the one place that turns a solver
 *  `score` into the text a cell shows.
 *
 *  Why this exists as a function and not as a pair of booleans passed around:
 *  a score is only readable ALONGSIDE the list it came from. A run ranked by
 *  one raw quantity (damage-only, eHP-only) carries that quantity verbatim in
 *  `score` — thousands to billions — and reads as a share of the best build;
 *  every other run scores a fraction of potential (0..1, save a whisker over
 *  when a ghost hit its deadline) and reads as itself.
 *  Formatting one without the other is how a raw damage got printed as
 *  "1142727276.4%" (the same defect four times, because the MODE travelled
 *  separately from the BUILDS and the two could always be paired wrong).
 *
 *  So the mode is not a stored flag here, and not a predicate over settings
 *  that may not be the ones that scored these builds: it is READ OFF the
 *  builds' own SCALE (see `inferRunMode`). Pass the builds you are about to
 *  render — nothing else — and the returned `text` is correct for every one.
 *
 *  A stored `SavedRun.survival`/`damageRun` is NEVER consulted to draw a
 *  number: those are the flags that were wrong in all four reports. They stay
 *  on the record, and `normalizeSavedRun` keeps filling them, because a run
 *  the user SAVED still states its own mode — but the table reads the builds. */
export function scoreScale(builds: SolverBuild[]): {
  /** Which raw quantity ranked the list, for callers that WORD the column
   *  (the score tooltip names it). Both false = fractions of potential. */
  survival: boolean;
  damageRun: boolean;
  /** One score as its cell reads it — the only way to draw one. */
  text: (score: number) => string;
} {
  const { survival, damageRun } = inferRunMode(builds);
  const relative = survival || damageRun;
  // The divisor is the list's own best. `|| 1` guards an empty or all-zero
  // list, and is NOT a fallback that makes a raw score printable: with no
  // builds there is nothing relative to say, which is why `inferRunMode`
  // returns false on an empty list and the raw branch never sees a raw score.
  const best = builds.reduce((m, b) => Math.max(m, b.score), 0);
  return {
    survival,
    damageRun,
    text: (score) => `${fixed((relative ? score / (best || 1) : score) * 100, 1)}%`,
  };
}

/** The stored divisors, or null. Opaque to us — it goes back to Rust exactly
 *  as it arrived — so this checks the SHAPE and nothing about the values: a
 *  row missing any of the three, or carrying the wrong types, cannot be
 *  applied and so is no divisor set at all. */
function decodePotentials(raw: unknown): Potentials | null {
  if (raw == null || typeof raw !== "object") return null;
  const p = raw as Partial<Potentials>;
  if (!Array.isArray(p.stats) || !p.stats.every((n) => typeof n === "number")) return null;
  if (typeof p.ehp !== "number" || typeof p.damage !== "number") return null;
  // MIGRATION (the solver grew its two set axes, 16 → 18): a run
  // stored before carries 16 divisors, which Rust's fixed-width
  // `Potentials.stats` refuses. The new axes are never weighted, and an
  // unweighted axis's divisor is 1 (Rust `stat_potentials`), so the pad is exact.
  const stats = [...p.stats];
  while (stats.length < SOLVER_STAT_COUNT) stats.push(1);
  return { stats, ehp: p.ehp, damage: p.damage };
}

/** A saved run as it comes back from the store: unknown shape until checked.
 *  Everything optional degrades — a stale row renders as much as it can
 *  rather than breaking the page. */
export function normalizeSavedRun(raw: unknown, base?: OptimizerSettings): SavedRun | null {
  if (raw == null || typeof raw !== "object") return null;
  const r = raw as Partial<SavedRun>;
  if (typeof r.championId !== "number" || !Array.isArray(r.builds)) return null;
  // A build the rest of the app can actually read: `inferRunMode` and every
  // Results renderer index `totals` and compare `score`, so a row missing
  // either is dropped here rather than thrown on three frames later (this
  // runs inside the store decode — a throw takes the whole page down).
  const builds = r.builds.filter(
    (b): b is SolverBuild =>
      b != null &&
      typeof b === "object" &&
      typeof (b as SolverBuild).score === "number" &&
      Array.isArray((b as SolverBuild).totals) &&
      Array.isArray((b as SolverBuild).piece_ids),
  );
  // Stored flags may be missing or wrongly `false` (reattach bake-in, see
  // `inferRunMode`) — the builds themselves settle it, read in the fight the
  // row was scored in (an eHP score folds that fight's damage-taken axes).
  // The SAME base the live settings were built from — a field this run never
  // stated must resolve identically on both sides, or the Results tab reports
  // a change nobody made (see `settingsDiffer`).
  const settings = mergeSettings(r.settings, base);
  const inferred = inferRunMode(builds);
  return {
    championId: r.championId,
    builds,
    survival: r.survival === true || inferred.survival,
    damageRun: r.damageRun === true || inferred.damageRun,
    complete: r.complete === true,
    // Undefined (not 0) on a row stored before coverage was recorded — the
    // note says nothing rather than claiming nothing was proved.
    covered: typeof r.covered === "number" ? r.covered : undefined,
    stoppedConverged: r.stoppedConverged === true,
    currentDamage: typeof r.currentDamage === "number" ? r.currentDamage : null,
    currentScore: typeof r.currentScore === "number" ? r.currentScore : null,
    currentSetAxes:
      Array.isArray(r.currentSetAxes) &&
      r.currentSetAxes.length === 2 &&
      r.currentSetAxes.every((v: unknown) => typeof v === "number")
        ? (r.currentSetAxes as [number, number])
        : undefined,
    // MIGRATION (the reference row re-scores): a run stored before
    // the divisors were kept has none, and none can be inferred — only a
    // ghost pass produces them. It reads null, and the row then behaves
    // exactly as it did before: the stored score, frozen.
    potentials: decodePotentials(r.potentials),
    settings,
    finishedMs: typeof r.finishedMs === "number" ? r.finishedMs : 0,
    elapsedSeconds: typeof r.elapsedSeconds === "number" ? r.elapsedSeconds : null,
    gearChangedMs: typeof r.gearChangedMs === "number" ? r.gearChangedMs : null,
    // MIGRATION (stale = the run's inputs moved): a run stored
    // before the digest existed has none, and none can be rebuilt — the
    // account it was computed from is gone. It reads null, and its band
    // keeps the old vault-tag reading.
    inputDigest: typeof r.inputDigest === "string" ? r.inputDigest : null,
    poolPieces: typeof r.poolPieces === "number" ? r.poolPieces : null,
    ...teamBoundsField(r.teamBounds),
    // MIGRATION (the gear saved before moved to the queue): a run
    // stored with `savedAtStart` kept the team's saved gear as it stood when
    // THAT run started. The copy now belongs to her queue entry and is taken
    // when the saved gear is first saved over (`OptimizerQueue.savedBefore`)
    // — another moment, so the run's copy is not carried over: it is dropped
    // here (the field is not read), and the run's next save leaves it out.
  };
}

// ---------------------------------------------------------------------------
// A saved preset's PLACE in its list
//
// A preset is not only a name and a payload: it sits somewhere in the user's
// list, and it can be put away without being thrown away. Both configs and
// panel presets carry the same two fields, so both get the same gestures.
//
// Where they live: in the row's own payload, travelling with the preset rather
// than in a second list keyed by id that deletions would leave stale.
//
// `order` is a sort key, not a promise of density — the decoded list sorts by
// it (newest first among equals, which is exactly where a fresh save lands),
// a fresh save goes strictly above everything (`topOrder`), and a MOVE
// renumbers densely and writes back only the rows whose number actually
// changed. Once a list has been moved once it IS dense, so a move after that
// writes two rows.
// ---------------------------------------------------------------------------

/** What every saved preset carries besides its payload. */
export type PresetPlace = {
  id: string;
  /** Kept out of the pick list without being deleted — the list stays short
   *  without losing the config that took an hour to tune. */
  hidden: boolean;
  /** The user's own place for it, ascending. */
  order: number;
  /** When its CONTENT last changed. Not the row's write tag: putting a
   *  preset away or moving it does not age what it holds. */
  updatedMs: number;
};

/** The place fields of a stored payload, with the row's own tag and store
 *  position standing in for whatever it does not carry yet. */
function normalizePlace(
  payload: unknown,
  rowUpdatedMs: number,
  fallbackOrder: number,
): { hidden: boolean; order: number; updatedMs: number } {
  const p = (payload ?? {}) as { hidden?: unknown; order?: unknown; updatedMs?: unknown };
  return {
    hidden: p.hidden === true,
    order: typeof p.order === "number" && Number.isFinite(p.order) ? p.order : fallbackOrder,
    updatedMs: typeof p.updatedMs === "number" && p.updatedMs > 0 ? p.updatedMs : rowUpdatedMs,
  };
}

/** The place fields as they go back into a stored payload. */
function placePayload(p: PresetPlace): Record<string, unknown> {
  return { hidden: p.hidden, order: p.order, updatedMs: p.updatedMs };
}

/** The user's order: their own places first, newest first among equals. */
export function sortPresets<T extends PresetPlace>(list: T[]): T[] {
  return [...list].sort((a, b) => a.order - b.order || b.updatedMs - a.updatedMs);
}

/** The order value that puts a new preset ABOVE every existing one — where a
 *  fresh save has always landed. */
export function topOrder(list: PresetPlace[]): number {
  return list.reduce((min, p) => Math.min(min, p.order), 0) - 1;
}

/**
 * One entry moved one place up (`-1`) or down (`1`), hidden entries included:
 * the manage dialog shows the whole list, so a move never hops something the
 * user cannot see.
 *
 * Returns the list in its new order AND the entries whose number changed —
 * the ones the caller has to write back. A move at either end changes
 * nothing.
 */
export function reorderPresets<T extends PresetPlace>(
  list: T[],
  id: string,
  by: -1 | 1,
): { list: T[]; changed: T[] } {
  const sorted = sortPresets(list);
  const at = sorted.findIndex((p) => p.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= sorted.length) return { list: sorted, changed: [] };
  [sorted[at], sorted[to]] = [sorted[to], sorted[at]];
  // Renumbered densely, so the two neighbours can never end up sharing a
  // number — and so the next move writes two rows instead of all of them.
  const next = sorted.map((p, i) => (p.order === i ? p : { ...p, order: i }));
  return { list: next, changed: next.filter((p, i) => p !== sorted[i]) };
}

/** A named optimizer config: the settings, plus the run whose results were
 *  saved with it (null = settings only). The saved run is what makes a config
 *  pickable later for equipping its build — the whole point of keeping it. */
export type OptimizerPreset = PresetPlace & {
  name: string;
  /** The champion it was built FOR — a label, not a pin: a config loads onto
   *  whichever champion is selected. */
  championId: number | null;
  /** Champion name at save time, so the label survives without the roster. */
  championName: string | null;
  settings: OptimizerSettings;
  run: SavedRun | null;
};

/** Store row → `OptimizerPreset`, tolerating older/foreign payloads.
 *  `fallbackOrder` is the row's position in the store's own newest-first
 *  listing — where a preset that has never been moved belongs. */
export function normalizePreset(row: StoredPreset, fallbackOrder: number): OptimizerPreset {
  const payload = (row.preset ?? {}) as {
    settings?: unknown;
    run?: unknown;
    championName?: unknown;
  };
  return {
    id: row.id,
    name: row.name,
    championId: row.championId,
    championName: typeof payload.championName === "string" ? payload.championName : null,
    settings: mergeSettings(payload.settings),
    run: normalizeSavedRun(payload.run),
    ...normalizePlace(payload, row.updatedMs, fallbackOrder),
  };
}

/** The store payload for a saved config — the ONE place a config row's shape
 *  is spelled, so save, rename, import, hide and move all write the same
 *  fields. Name and champion are the row's own columns, not payload. */
export function presetPayload(p: OptimizerPreset): Record<string, unknown> {
  return {
    championName: p.championName,
    settings: p.settings,
    run: p.run,
    ...placePayload(p),
  };
}

// ---------------------------------------------------------------------------
// panel presets (proposal §2)
//
// The page header already manages the WHOLE config; a panel preset is that
// same control scoped to one panel, so there is nothing new to learn. The rule
// that keeps it honest: a panel preset carries EXACTLY what that panel's Reset
// clears — the slices below are read off those resets, not invented beside
// them.
//
// And a panel preset never carries account-specific ids. That is why the
// Gear pool card is in every tab slice BUT the preset's: it holds excluded
// champion and tag ids, which mean nothing on another account or in an
// exported file. A slot template is portable; a pool selection is not. A
// Copy is same-account, so it moves the pool like any other card.
// ---------------------------------------------------------------------------

/** The panel scopes, in tab order — the header's "config" is not one. */
export const PANEL_SCOPES = ["stats", "scenario", "sets", "slots"] as const;

export type PanelScope = (typeof PANEL_SCOPES)[number];

/** The CARDS the settings tabs hold — the unit a Copy moves.
 *  A tab is the union of its cards: a preset and a Reset take
 *  the whole tab, a Copy takes the cards ticked, and a card the team shares
 *  is skipped while linked. */
export const CARD_SCOPES = [
  "stats",
  "ownChampion",
  "masteries",
  "blessing",
  "relic",
  "aura",
  "enemy",
  "sets",
  "slots",
  "pool",
  "upgrades",
  "glyphs",
] as const;

export type CardScope = (typeof CARD_SCOPES)[number];

export const TAB_CARDS: Record<PanelScope, readonly CardScope[]> = {
  stats: ["stats"],
  scenario: ["ownChampion", "masteries", "blessing", "relic", "aura", "enemy"],
  sets: ["sets"],
  // Everything that says what the search MAY USE and what a piece is scored
  // AS: which slots, which pieces, and the two theorycraft cards.
  // The Candidates tab is what the run DID with them.
  slots: ["slots", "pool", "upgrades", "glyphs"],
};

/** A tab's PRESET cards: its cards minus the Gear pool (see above). Empty
 *  for the Gear pool tab, whose bar therefore carries no preset control. */
export function presetCardsOf(scope: PanelScope): readonly CardScope[] {
  return TAB_CARDS[scope].filter((c) => c !== "pool");
}

/** Each card's title — the SAME key the card's header renders, so the copy
 *  checklist names a card exactly as its tab does. */
export const CARD_LABEL: Record<CardScope, I18nKey> = {
  stats: "panel.stats",
  ownChampion: "scenario.ownChampion",
  masteries: "scenario.masteries",
  blessing: "scenario.blessingHeading",
  relic: "scenario.relicHeading",
  aura: "aura.cardTitle",
  enemy: "enemy.title",
  sets: "panel.sets",
  slots: "slots.title",
  pool: "pool.title",
  upgrades: "upgrades.title",
  glyphs: "glyphs.title",
};

/** The card each shared link governs. */
export const SHARED_CARD_SCOPE: Record<SharedCard, CardScope> = {
  aura: "aura",
  enemy: "enemy",
  pool: "pool",
};

/** Part of a damage config. The counts are a part of their own: the Enemy
 *  card and the champion's card each own some of them. */
type DamageSlice = Partial<Omit<DamageConfig, "counts">> & { counts?: Partial<CastCounts> };

/** A scope's fields, as an overlay onto a live settings document. `damage`
 *  and `pool` are PARTIALS: the Stats card owns its priority knobs and the
 *  Scenario cards own the fight; the Gear pool card and Upgrades share one
 *  stored struct — and none may overwrite another's half. */
export type PresetSlice = {
  stats?: StatConfig[];
  ehpPriority?: number;
  tieBreakers?: TieBreakKey[];
  tieTolerance?: number;
  requiredSets?: { set: number; pieces: number }[];
  excludedSets?: number[];
  setAlternatives?: SetSetup[];
  slots?: Record<string, SlotConfig>;
  glyphs?: Record<string, GlyphFloor>;
  context?: ChampionContextConfig;
  damage?: DamageSlice;
  pool?: Partial<PoolConfig>;
  /** The mastery theorycraft; null = her real page. */
  masteries?: number[] | null;
  /** Blessing/relic theorycraft. Portable like a set id and unlike a pool
   *  selection: these are STATIC game ids, the same on every account — and
   *  null (the champion's own) is a meaningful value to carry, so both keys
   *  are always written when the card is sliced. */
  blessingId?: number | null;
  blessingGrade?: number | null;
  relicId?: number | null;
  relicLevel?: number | null;
  stonePicks?: (number | null)[] | null;
  maxAscended?: boolean;
  ascendedLevel?: number | null;
  ascendedRank?: number | null;
  ascendedAscension?: number | null;
};

export const PANEL_SCOPE_LABEL: Record<PanelScope, I18nKey> = {
  stats: "panel.stats",
  scenario: "panel.scenario",
  sets: "panel.sets",
  slots: "panel.slots",
};

/** One card's own fields, out of a settings document. */
export function cardSliceOf(card: CardScope, s: OptimizerSettings): PresetSlice {
  switch (card) {
    case "stats":
      return {
        stats: s.stats,
        ehpPriority: s.ehpPriority,
        tieBreakers: s.tieBreakers,
        tieTolerance: s.tieTolerance,
        damage: {
          priority: s.damage.priority,
          // NOT `skillTypeId`: a preset is saved for the ACCOUNT and promises
          // to load onto any champion, and a skill id belongs to exactly one.
          // Carried across, it names a skill the new champion does not have —
          // the Damage slider then disables itself and silently leaves the
          // run's objective without the weight the preset was saved for.
          critMode: s.damage.critMode,
        },
      };
    case "ownChampion":
      return {
        damage: {
          ownShield: s.damage.ownShield,
          ownShieldFlat: s.damage.ownShieldFlat,
          setShields: s.damage.setShields,
          ownHp: s.damage.ownHp,
          maxBooked: s.damage.maxBooked,
          ownEffects: s.damage.ownEffects,
          counts: ownCountsOf(s.damage.counts),
        },
        maxAscended: s.maxAscended,
        ascendedLevel: s.ascendedLevel,
        ascendedRank: s.ascendedRank,
        ascendedAscension: s.ascendedAscension,
      };
    case "masteries":
      return { masteries: s.masteries, damage: { effects: s.damage.effects } };
    case "blessing":
      // Always written, null included — restoring "the champion's own
      // blessing" is exactly as much a saved choice as naming another one.
      return { blessingId: s.blessingId, blessingGrade: s.blessingGrade };
    case "relic":
      return { relicId: s.relicId, relicLevel: s.relicLevel, stonePicks: s.stonePicks };
    case "aura":
      return { context: s.context };
    case "enemy":
      return {
        damage: {
          enemy: s.damage.enemy,
          enemyEffects: s.damage.enemyEffects,
          counts: enemyCountsOf(s.damage.counts),
        },
      };
    case "sets":
      return {
        requiredSets: s.requiredSets,
        excludedSets: s.excludedSets,
        setAlternatives: s.setAlternatives,
      };
    case "slots":
      return { slots: s.slots };
    case "pool":
      return { pool: sharedPoolOf(s.pool) };
    case "upgrades":
      return { pool: { level16: s.pool.level16, maxAscension: s.pool.maxAscension } };
    case "glyphs":
      return { glyphs: s.glyphs };
  }
}

/** Several cards as ONE overlay — the partial `damage` and `pool` halves
 *  merge across cards rather than the last card winning. */
export function slicesOf(cards: readonly CardScope[], s: OptimizerSettings): PresetSlice {
  const out: PresetSlice = {};
  for (const card of cards) {
    const { damage, pool, ...rest } = cardSliceOf(card, s);
    Object.assign(out, rest);
    if (damage)
      out.damage = {
        ...out.damage,
        ...damage,
        ...(damage.counts && { counts: { ...out.damage?.counts, ...damage.counts } }),
      };
    if (pool) out.pool = { ...out.pool, ...pool };
  }
  return out;
}

/** A tab's PRESET slice — `presetCardsOf`. */
export function sliceOf(scope: PanelScope, s: OptimizerSettings): PresetSlice {
  return slicesOf(presetCardsOf(scope), s);
}

/** A tab's RESET slice: every card on it, the Gear pool included. */
export function tabSliceOf(scope: PanelScope, s: OptimizerSettings): PresetSlice {
  return slicesOf(TAB_CARDS[scope], s);
}

/** Lay a slice over a live settings document. */
export function applySlice(s: OptimizerSettings, slice: PresetSlice): OptimizerSettings {
  const { damage, pool, ...rest } = slice;
  return {
    ...s,
    ...rest,
    // A partial damage merges INTO the live one — the Scenario cards' slice
    // must not reset the Stats card's skill pick, or vice versa; the pool
    // likewise, so the Gear pool and Upgrades cards keep each other's half.
    damage: { ...s.damage, ...damage, counts: { ...s.damage.counts, ...damage?.counts } },
    pool: { ...s.pool, ...(pool ?? {}) },
  };
}

/** Tolerant decode of a stored slice — the same door rule as `mergeSettings`:
 *  round-trip through a full settings document so every field is normalized
 *  by the one decoder, then take the scope's fields back out. */
export function normalizeSlice(scope: PanelScope, raw: unknown): PresetSlice {
  const full = mergeSettings(applyRawSlice(defaultSettings(), raw));
  return sliceOf(scope, full);
}

/** Overlay an untrusted slice onto defaults so `mergeSettings` can vet it. */
function applyRawSlice(base: OptimizerSettings, raw: unknown): unknown {
  if (raw == null || typeof raw !== "object") return base;
  const s = raw as PresetSlice;
  return {
    ...base,
    ...s,
    damage: { ...base.damage, ...(s.damage ?? {}) },
    pool: { ...base.pool, ...(s.pool ?? {}) },
  };
}

/** A saved panel preset. Account-wide, never per champion: a slot template or
 *  a glyph floor set is worth exactly as much on the next champion. */
export type PanelPreset = PresetPlace & {
  name: string;
  scope: PanelScope;
  slice: PresetSlice;
};

/** The store payload for a panel preset — its twin of `presetPayload`. */
export function panelPresetPayload(p: PanelPreset): Record<string, unknown> {
  return { scope: p.scope, slice: p.slice, ...placePayload(p) };
}

/** The Glyphs tab folded into Slots, and so did the short-lived
 *  Gear pool one. Either preset is a Slots preset now; loading it lays the
 *  tab's other cards down at their defaults, as any Slots preset does. */
function migratePanelScope(scope: unknown): unknown {
  return scope === "glyphs" || scope === "pool" ? "slots" : scope;
}

function isPanelScope(v: unknown): v is PanelScope {
  return typeof v === "string" && (PANEL_SCOPES as readonly string[]).includes(v);
}

/** Split the account's stored preset rows into the header's whole-config ones
 *  and the panels'. A row with no scope is a config — that is what every row
 *  written before panel presets existed is. */
export function splitPresets(rows: StoredPreset[]): {
  configs: OptimizerPreset[];
  panels: PanelPreset[];
} {
  const configs: OptimizerPreset[] = [];
  const panels: PanelPreset[] = [];
  for (const row of rows) {
    const scope = migratePanelScope((row.preset as { scope?: unknown } | null)?.scope);
    if (isPanelScope(scope)) {
      panels.push({
        id: row.id,
        name: row.name,
        scope,
        slice: normalizeSlice(scope, (row.preset as { slice?: unknown }).slice),
        // Panel rows count apart from the configs — the store hands both
        // kinds over in ONE newest-first listing, and a panel preset's
        // position among the configs would be no position at all. Within a
        // scope the count still runs newest-first, which is all a fallback
        // has to be.
        ...normalizePlace(row.preset, row.updatedMs, panels.length),
      });
    } else {
      configs.push(normalizePreset(row, configs.length));
    }
  }
  // The one decode door hands both lists over in the user's own order, so no
  // surface has to remember to sort.
  return { configs: sortPresets(configs), panels: sortPresets(panels) };
}

/** What a panel preset holds, in one line — the menu's secondary text. */
export function panelPresetDetail(p: PanelPreset): string {
  const s = p.slice;
  switch (p.scope) {
    case "stats": {
      const weighted =
        (s.stats ?? []).filter((c) => c.priority > 0).length +
        ((s.ehpPriority ?? 0) > 0 ? 1 : 0) +
        ((s.damage?.priority ?? 0) > 0 ? 1 : 0);
      return weighted === 0 ? "nothing weighted" : `${weighted} weighted`;
    }
    case "scenario": {
      const fx = (s.damage?.ownEffects?.length ?? 0) + (s.damage?.enemyEffects?.length ?? 0);
      const area = areaName(s.context?.area ?? null);
      // A swapped blessing/relic changes what the run scores, so it earns a
      // word here — "the champion's own" (null) says nothing and stays quiet.
      const swaps = [
        s.blessingId != null || s.blessingGrade != null ? "blessing" : null,
        s.relicId != null || s.relicLevel != null || s.stonePicks != null ? "relic" : null,
      ].filter(Boolean);
      return (
        [
          area,
          fx > 0 ? `${fx} effects` : null,
          swaps.length > 0 ? `${swaps.join(" + ")} swapped` : null,
        ]
          .filter(Boolean)
          .join(" · ") || "enemy only"
      );
    }
    case "sets": {
      const req = s.requiredSets?.length ?? 0;
      const ban = s.excludedSets?.length ?? 0;
      const alts = s.setAlternatives?.length ?? 0;
      // With alternatives the counts above describe setup 1 alone, so the
      // line says how many setups there are rather than pretending one.
      const first =
        [req > 0 ? `${req} required` : null, ban > 0 ? `${ban} banned` : null]
          .filter(Boolean)
          .join(" · ") || "no set rules";
      return alts > 0 ? `${alts + 1} setups · ${first}` : first;
    }
    case "slots": {
      const off = Object.values(s.slots ?? {}).filter((c) => c.mode !== "search").length;
      const floors = Object.keys(s.glyphs ?? {}).length;
      // The Upgrades card rides this slice too (`TAB_CARDS.slots`), and it
      // changes every score — a preset holding only "assume level 16" used to
      // read exactly like a preset holding nothing.
      const upgrades = [
        s.pool?.level16 ? "level 16" : null,
        s.pool?.maxAscension ? "max asc" : null,
      ]
        .filter(Boolean)
        .join(" + ");
      return [
        off === 0 ? "all slots searched" : `${off} not searched`,
        floors > 0 ? `${floors} glyph floors` : null,
        upgrades || null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }
}

/** The exported-file shape (`.ruestmeister-optimizer.json`): self-describing and
 *  human-readable, so a config can be shared or diffed outside the app.
 *
 *  A config's PLACE (its order, and whether it is hidden) deliberately does
 *  not travel: it is one user's arrangement of one list, and an import that
 *  landed hidden would read as an import that failed. */
export type PresetExport = {
  kind: "ruestmeister-optimizer-config";
  version: 1;
  exportedMs: number;
  configs: {
    name: string;
    championId: number | null;
    championName: string | null;
    settings: OptimizerSettings;
    run: SavedRun | null;
  }[];
};

export const PRESET_EXPORT_KIND = "ruestmeister-optimizer-config";

export function presetExport(presets: OptimizerPreset[], nowMs: number): PresetExport {
  return {
    kind: PRESET_EXPORT_KIND,
    version: 1,
    exportedMs: nowMs,
    configs: presets.map((p) => ({
      name: p.name,
      championId: p.championId,
      championName: p.championName,
      settings: p.settings,
      run: p.run,
    })),
  };
}

/** MIGRATION (an aura line says `amount`; ACC and RES count
 *  points): a config FILE never passes the store, so this is the file's own
 *  copy of the store's step 34 (`src-tauri/src/migrations.rs`, which says
 *  why). Every `aura` list of `{ axis, percent }` anywhere in the config — its
 *  settings and its run's — becomes `{ axis, amount }`; on RES (axis 4) and
 *  ACC (axis 5) the fraction becomes the points it was typed as. The axes are
 *  the literals they were then, as a migration step's spellings are. */
function auraLinesSayAmount<T>(v: T): T {
  if (Array.isArray(v)) return v.map(auraLinesSayAmount) as T;
  if (v == null || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, child] of Object.entries(v)) out[k] = auraLinesSayAmount(child);
  if (Array.isArray(out.aura)) {
    out.aura = out.aura.map((l: unknown) => {
      if (l == null || typeof l !== "object" || "amount" in l) return l;
      const { percent, ...rest } = l as { axis?: unknown; percent?: unknown };
      if (typeof rest.axis !== "number" || typeof percent !== "number") return l;
      const points = rest.axis === 4 || rest.axis === 5;
      return { ...rest, amount: points ? Math.round(percent * 100 * 1e9) / 1e9 : percent };
    });
  }
  return out as T;
}

/** Parses an exported file back into loadable configs. Returns [] for
 *  anything that isn't one of ours — the caller reports it as such rather
 *  than half-importing a foreign file. */
export function parsePresetExport(raw: unknown, t: TranslateFn): PresetExport["configs"] {
  if (raw == null || typeof raw !== "object") return [];
  const doc = raw as Partial<Omit<PresetExport, "kind">> & { kind?: string };
  if (doc.kind !== PRESET_EXPORT_KIND || !Array.isArray(doc.configs)) return [];
  return doc.configs
    .filter((c): c is PresetExport["configs"][number] => c != null && typeof c === "object")
    .map((c) => auraLinesSayAmount(c))
    .map((c) => ({
      name:
        typeof c.name === "string" && c.name.trim() !== "" ? c.name : t("optimizer.importedConfig"),
      championId: typeof c.championId === "number" ? c.championId : null,
      championName: typeof c.championName === "string" ? c.championName : null,
      settings: mergeSettings(c.settings),
      run: normalizeSavedRun(c.run),
    }));
}

/** One area's bonus row as it actually applies: the account's own Observatory
 *  levels resolved through the per-level table, with any hand-typed value
 *  winning over what was read.
 *
 *  A typed value is an OVERRIDE, not an addition — someone correcting a stale
 *  read means "it is this", not "it is this much more". */
export function effectiveAreaBonus(
  ctx: ChampionContextConfig,
  levels: Record<string, Record<string, number>> | undefined,
  area: string | null,
): Record<string, number> {
  if (area == null) return {};
  const out: Record<string, number> = {};
  const row = levels?.[area] ?? {};
  for (const track of AREA_TRACKS) {
    const value = areaTrackValue(track, row[track.key] ?? 0);
    if (value !== 0) out[track.key] = value;
  }
  return { ...out, ...(ctx.areaBonuses[area] ?? {}) };
}

/** Which tracks of an area row the account supplied rather than the user —
 *  so the UI can say where a number came from. */
export function areaBonusIsRead(
  ctx: ChampionContextConfig,
  area: string | null,
  track: string,
): boolean {
  return area != null && ctx.areaBonuses[area]?.[track] == null;
}

/** The stored context with the picked area's bonus row RESOLVED — the account's
 *  own Observatory levels read through the per-level ladder, hand-typed values
 *  winning.
 *
 *  Resolving here rather than in the solver is what keeps the two halves in
 *  their proper homes: the per-level ladder is a corpus the frontend owns,
 *  while the stored settings keep only what the user actually decided. ONE
 *  producer, so every backend call that takes a context — a run, a preview, a
 *  skill profile, an effect row — describes the same fight. */
export function resolvedContext(
  s: OptimizerSettings,
  account?: { areaBonusLevels: Record<string, Record<string, number>> } | null,
): ChampionContextConfig {
  const area = s.context.area;
  if (area == null) return s.context;
  return {
    ...s.context,
    areaBonuses: {
      ...s.context.areaBonuses,
      [area]: effectiveAreaBonus(s.context, account?.areaBonusLevels, area),
    },
  };
}

/** What the scenario ADDS to the champion's own sheet, per axis, before a
 *  single piece is scored — the leader aura plus the picked area's bonus row.
 *
 *  This is the frontend half of a contract the solver already keeps: every
 *  backend call folds these into the champion context AND into the "right
 *  now" column the reference Min/Max are read against (Rust `context_bonus` /
 *  `apply_context_bonus`). Without the same fold here, the Stats tab's
 *  Reachable moves when an aura is added and Current does not — so a Min
 *  typed by reading Current is satisfied by builds that look worse than
 *  Current, and every Results delta against the reference row is off by the
 *  aura.
 *
 *  Takes the RESOLVED context ([`resolvedContext`]) — the same value the
 *  backend is sent, or the account's own Observatory levels would count for
 *  the score and not for the column. Ignore DEF is deliberately absent: it is
 *  not a sheet stat, and rides the damage objective instead. */
export function contextSheetBonus(
  ctx: ChampionContextConfig,
  /** The champion's BASE sheet — what percent lines are shares OF. */
  base: number[] | null,
): number[] {
  const percent = Array.from({ length: STAT_COUNT }, () => 0);
  const flat = Array.from({ length: STAT_COUNT }, () => 0);
  for (const line of ctx.aura) {
    if (line.axis < 0 || line.axis >= STAT_COUNT) continue;
    (auraInPoints(line.axis) ? flat : percent)[line.axis] += line.amount;
  }
  // Exactly ONE area's row applies — the one the scenario picked. Rows typed
  // for other areas stay stored and contribute nothing.
  const row = ctx.area == null ? undefined : ctx.areaBonuses[ctx.area];
  if (row != null) {
    for (const track of AREA_TRACKS) {
      const value = row[track.key];
      // `axis == null` is Ignore DEF, the one column with no sheet stat.
      if (value == null || track.axis == null || track.axis >= STAT_COUNT) continue;
      (track.percent ? percent : flat)[track.axis] += value;
    }
  }
  return Array.from(
    { length: STAT_COUNT },
    (_, axis) =>
      (addsDirectly(axis) ? percent[axis] : (base?.[axis] ?? 0) * percent[axis]) + flat[axis],
  );
}

/** What the scenario ADDS to the champion's own Ignore DEF — the picked
 *  area's one track with no sheet axis. It is a plain addend on the attacker's
 *  fraction, exactly as the solver folds it (Rust `ignore_def_own = own +
 *  sets + area`), so a display that shows her Ignore DEF "here" adds this and
 *  nothing else. Takes the RESOLVED context, like [`contextSheetBonus`]. */
export function contextIgnoreDef(ctx: ChampionContextConfig): number {
  const row = ctx.area == null ? undefined : ctx.areaBonuses[ctx.area];
  if (row == null) return 0;
  let out = 0;
  for (const track of AREA_TRACKS) if (track.axis == null) out += row[track.key] ?? 0;
  return out;
}

/**
 * The pool's PIECE-ID wire fields, resolved from what only the frontend
 * knows. Rust's pool builder deliberately stays generic — it takes "not
 * these ids" / "only these ids" and never learns what a team or a gear
 * tag is. Two sources fold in:
 *
 * - `excludedTeams` — every piece a protected team's snapshot names, worn
 *   or resting in the vault.
 * - `neverGearTags` / `onlyGearTags` — the account's gear-tag marks.
 *
 * The run queue's reservation is NOT one of them: it is queue state, and
 * travels on its own wire field (`reservedPieces`, see `solverSettings`).
 */
export function resolvePoolPieces(
  pool: PoolConfig,
  account?: { tags?: Tags; teams?: Teams } | null,
): { excludedPieces: number[]; includedPieces: number[] | null } {
  const excluded = new Set<number>();
  for (const id of pool.excludedTeams) {
    const team = account?.teams?.teams[id];
    if (!team) continue;
    for (const pieceId of teamSavedPieces(team)) excluded.add(pieceId);
  }
  const gearTags = account?.tags?.gear ?? {};
  const withAny = (want: number[]): number[] => {
    const out: number[] = [];
    for (const [pieceId, tags] of Object.entries(gearTags))
      if (tags.some((s) => want.includes(s))) out.push(Number(pieceId));
    return out;
  };
  if (pool.neverGearTags.length > 0) for (const id of withAny(pool.neverGearTags)) excluded.add(id);
  return {
    excludedPieces: [...excluded],
    includedPieces: pool.onlyGearTags.length > 0 ? withAny(pool.onlyGearTags) : null,
  };
}

/** The settings payload the solver commands take: the per-champion settings,
 *  the APP-WIDE search knob the Rust side reads (`search.topN` — how many
 *  builds a run keeps), and the resolved context. One producer, so no call
 *  site can forget either. */
export function solverSettings(
  s: OptimizerSettings,
  optimizer: { results_shown: number } | undefined,
  account?: {
    areaBonusLevels: Record<string, Record<string, number>>;
    tags?: Tags;
    teams?: Teams;
  } | null,
  /** The queue's reservation ledger — piece ids earlier finishers hold. */
  reservedPieces?: Iterable<number>,
): OptimizerSettings & {
  /** Wire-only: the queue's reserve, kept apart from `excludedPieces`. */
  pool: { reservedPieces: number[] };
  search: { topN: number };
} {
  return {
    ...s,
    // The queue's reserve rides apart from the account's own exclusions: a
    // run's input digest leaves it out (Rust `input_digest`).
    pool: {
      ...s.pool,
      ...resolvePoolPieces(s.pool, account),
      reservedPieces: [...(reservedPieces ?? [])],
    },
    context: resolvedContext(s, account),
    search: { topN: Math.max(1, optimizer?.results_shown ?? DEFAULT_RESULTS_SHOWN) },
  };
}

/** What a stored run's `inputDigest` is asked again with
 *  (`api.optimizerInputDigest`): the run's OWN settings, resolved against the
 *  account as it stands now. No reserve and no result count — the digest
 *  leaves both out (Rust `input_digest`). The Results tab and the agent's
 *  `optimizer.results` both ask through here, so they cannot disagree about
 *  whether a run is stale. */
export function inputDigestSettings(
  run: OptimizerSettings,
  account: Parameters<typeof solverSettings>[2],
  /** The run's own team bounds (`SavedRun.teamBounds`): it was computed
   *  with them, so its digest is asked again with them. */
  teamBounds?: readonly TeamBound[],
): ReturnType<typeof solverSettings> {
  return solverSettings(withTeamBounds(run, teamBounds), undefined, account);
}

/** Whether what a run was computed from has moved: its digest beside
 *  today's. Null = cannot tell (a run stored before the digest, or no answer). */
export function inputsMovedSince(ran: string | null, now: string | null): boolean | null {
  return ran != null && now != null ? ran !== now : null;
}

// ---------------------------------------------------------------------------
// solver display glue (pool building + settings mapping live in Rust:
// crates/optimizer/src/pool.rs — the frontend sends the raw settings JSON)
// ---------------------------------------------------------------------------

export function toSolverPiece(p: UiPiece): SolverPiece {
  // The wire shape carries only what the solver scores — the display-only
  // line fields (rolls/glyph/kind) stay UI-side. Anomalous lines re-join
  // the full axis space here (axes 8..15, percent-shaped, add directly).
  return {
    id: p.id,
    slot: p.slot,
    set: p.set,
    lines: [
      ...p.lines.map(({ stat, flat, value }) => ({ stat, flat, value })),
      ...p.anomalous.map(({ axis, value }) => ({
        stat: axis + ANOM_BASE,
        flat: false,
        value,
      })),
    ],
  };
}

/**
 * A champion AS ONE BATTLE SAW HER — the app's own `UiChampion`, rebuilt from
 * a capture's `allySetup` and `allyGear` so the champion card can be drawn for
 * a past fight instead of for today.
 *
 * The card reads sheets captured at SYNC time, which always describe the
 * champion as she is now. Beside a build from last week that is the wrong
 * moment: the gear list would be the fight's and every number beside it
 * today's, which is worse than either alone.
 *
 * The numbers here are the ENGINE'S OWN, read at turn one — gear, aura, relic,
 * masteries and arena bonuses already folded in by the game itself. So this
 * reconstructs nothing:
 *
 *  - `base` is her OWN sheet before gear (`pureBaseStats`),
 *  - `totalBonus` is everything on top of it — gear, aura, relic, masteries,
 *    the stage's own tuning — which is exactly what `currentTotals` adds back,
 *  - `artifactsBonus` is the GEAR's share alone (`baseStats` − `pureBaseStats`).
 *
 * WHICH BLOCK IS WHICH was established live, not assumed (Doom Tower 98):
 * Siegfrund read ATK 1663 in `pureBaseStats` against 8767 in
 * `baseStats` — so the engine folds GEAR INTO `BaseStats`, and `stats` differs
 * from it only by what the fight itself added. Reading `stats − baseStats` as
 * "the gear" therefore reported zero for a fully geared champion.
 *
 * `live` is the account's copy where she is still owned, for the facts a
 * battle does not carry: her masteries, her tags, whether she is locked. Her
 * LEVEL, RANK, gear and stats always come from the fight.
 */
export function champAtFight(
  typeId: number,
  setup: Omit<UnitSetup, "granted" | "pieces" | "masteries" | "aura">,
  gear: Record<string, number>,
  live: UiChampion | null,
): UiChampion | null {
  const axes = (block: Record<string, number>): number[] | null => {
    const out = Array.from({ length: STAT_COUNT }, () => 0);
    let any = false;
    ENGINE_STAT_FIELDS.forEach((field, axis) => {
      if (field == null) return;
      const v = block[field];
      if (typeof v !== "number") return;
      out[axis] = v;
      any = true;
    });
    return any ? out : null;
  };
  // The PURE sheet is the base; a capture too old to carry one falls back to
  // `baseStats`, which at least keeps the totals honest even though the gear
  // column then reads as nothing.
  const pure = axes(setup.pureBaseStats) ?? axes(setup.baseStats);
  const geared = axes(setup.baseStats);
  const total = axes(setup.stats);
  // No sheet, no card: a champion the capture could not read is one this has
  // nothing truer to say about than the account already does.
  if (!pure || !geared || !total) return null;
  const bonus = total.map((v, axis) => v - (pure[axis] ?? 0));
  const fromGear = geared.map((v, axis) => v - (pure[axis] ?? 0));
  return {
    ...(live ?? EMPTY_CHAMP),
    // Her identity stays the account's where we have it — the card's portrait,
    // tags and masteries hang off it — but everything the FIGHT witnessed is
    // the fight's.
    typeId,
    level: setup.level,
    grade: setup.grade,
    // THE STARS COME FROM THE TWO PLACES THAT ACTUALLY KNOW THEM, and
    // neither is the battle. The POTION rank (purple) is a fact about the
    // type id — `typeId - baseId`, exactly as the account decode derives it.
    // The BLESSING grade (red) is the account's, carried in the capture from
    // the roster row: `DoubleAscendGrade` on a `BattleHero` reads 1 for every
    // ally and 0 for every enemy, so it is a side flag and states no grade at
    // all (measured over 8,812 units; SSOT `battle.hero._ascensionComment`).
    //
    // Reading that flag as a grade drew every 6-star champion with five gold
    // stars and one purple.
    ascension: ascensionOf(typeId),
    blessingGrade: setup.blessingGrade,
    empower: setup.empower,
    blessingId: setup.blessing,
    equipped: { ...gear },
    base: pure,
    totalBonus: bonus,
    artifactsBonus: fromGear,
    // The FIGHT's relic: an enemy's comes from nowhere else, and ours may
    // have changed since. Our copy still knows its level where it is the same
    // relic; the battle states none.
    relic: setup.relic
      ? setup.relicLevel
        ? wornOfBattle({
            type_id: setup.relic,
            rank: setup.relicRank ?? 0,
            level: setup.relicLevel,
          })
        : live?.relic?.typeId === setup.relic
          ? live.relic
          : { typeId: setup.relic, level: null, rank: null }
      : (live?.relic ?? null),
  };
}

/** The shape `champAtFight` fills when the account has no copy of her at all
 *  — sold since, or never owned on this account (and a champion of the game's
 *  corpus, `catalogueChamp`). Everything the fight states is overwritten;
 *  the rest reads as "nothing known", which is true. */
export const EMPTY_CHAMP: UiChampion = {
  id: 0,
  typeId: 0,
  level: 0,
  xp: 0,
  grade: 0,
  ascension: 0,
  empower: 0,
  blessingGrade: 0,
  rarityId: 0,
  blessingId: 0,
  marker: 0,
  locked: false,
  inStorage: false,
  inReserve: false,
  equipped: {},
  base: null,
  totalBonus: null,
  artifactsBonus: null,
  masteriesBonus: null,
  masteryIds: [],
  relic: null,
  ignoreDefOther: 0,
  skills: [],
  // The alt form is a SYNC fact about her sheets, not something a fight
  // states, so a fight-built champion never has one.
  alt: null,
};

// ---------------------------------------------------------------------------
// the game's own names, laid over the English corpora
// ---------------------------------------------------------------------------

const cleanOrNull = (text: string | null) => (text ? cleanGameText(text) || null : null);

onGameNames(() => {
  for (const s of SET_INFOS) {
    // name == null marks an unreleased placeholder set (hidden everywhere);
    // the client has only its raw l10n template ("… artifact set name"),
    // which laid over would un-hide it as a nameless, artless tile.
    if (s.setKindId === NO_SET || s.name == null) continue;
    layGameNames(s, {
      name: gameName("artifactSet", s.setKindId),
      shortDescription: gameName("artifactSetShort", s.setKindId),
      description: gameName("artifactSetText", s.setKindId),
    });
  }
  for (const b of BLESSINGS)
    layGameNames(b, {
      name: gameName("blessing", b.id),
      description: cleanOrNull(gameName("blessingText", b.id)),
    });
  for (const r of RELICS)
    layGameNames(r, {
      name: gameName("relic", r.id),
      description: cleanOrNull(gameName("relicText", r.id)),
    });
  for (const m of MASTERIES)
    layGameNames(m, {
      name: gameSkillName(m.id),
      description: cleanOrNull(gameMasteryText(m.id)),
    });
  for (const a of STAGE_AREAS)
    layGameNames(a, { name: gameText((a as { nameKey?: string }).nameKey) });
  for (const r of STAGE_REGIONS)
    layGameNames(r, { name: gameText((r as { nameKey?: string }).nameKey) });
  for (const a of AREAS) {
    const scope = AREA_SCOPE[a.key];
    if (scope) a.name = scopeLabel(a.key, scope, a.regions);
  }
  STAT_AXES.forEach((field, i) => (STAT_LABELS[i] = STAT_SHORT[field] ?? field));
});
