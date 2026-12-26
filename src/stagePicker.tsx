// The stage picker — WHICH FIGHT, in the game's own terms.
//
// It lives on the Enemy card: a stage is a source of
// enemy numbers, and "where do my area bonuses come from" is a different
// question with its own control on Aura & area.
//
// The tree is REAL DATA: `docs/reference/data/stages.json`, dumped straight off
// the game's static data by `scripts/dump-areas.mjs` and refreshed with
// `npm run game:refresh` — game data, never per account, never at app start.
// Line-ups live in their own file and load only when this dialog opens (or
// when `useStageFight` resolves a picked stage); they are ~1.6 MB against
// ~86 kB for the tree.
//
// A PICK IS A CHAMPION, not just a place: the fight the optimizer scores
// against is one champion in one wave, so the line-up is the list you choose
// from and its numbers are that champion's — her type's base sheet, scaled to
// her level and rank, plus what the stage ADDS to it (`stageEnemySheet`).
//
// NOT EVERY PLACE IS A LADDER OF NUMBERED STAGES, and pretending otherwise is
// what made the first version of this wrong (SSOT `areas.stageShapes`):
//   · clan bosses pick a DIFFICULTY and a VARIANT, and nothing else;
//   · the Doom Tower is 120 floors with a boss every 10th, and its 12 secret
//     rooms are appended AFTER floor 120, not interleaved;
//   · Grim Forest re-lays its map per run, so a stage is a place rather than
//     a fixed step — but there ARE stages to pick;
//   · the arenas have no stages at all, so they are not offered.
//
// A CLAN-BOSS TIER IS SEVERAL FIGHTS, which is the second axis: Nightmare
// Demon Lord is four elemental lords, the Hydra runs six seasons and the
// Chimera four rotations. Once only the first of each was
// reachable — the tier resolved to its first stage and the repeated region
// names were folded away — so three quarters of the Demon Lord and five
// sixths of the Hydra could not be picked at all. The tiers and their
// variants now come from the game's own table (`clanBossTiers` /
// `clanBossVariants`, corpus `clanBosses`) rather than from grouping stages
// by champion level, so what a tier is CALLED is the game's answer too.

import type * as React from "react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import { useBoxWidth, useWindowShape } from "./responsive";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import Typography from "@mui/material/Typography";
import StarRounded from "@mui/icons-material/StarRounded";
import StarBorderRounded from "@mui/icons-material/StarBorderRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import { api, type NamedEnemy, type HeroBaseStats, type HeroRow, type SummonedUnit } from "./api";
import { uiMsg, uiMsgFromError } from "./appMessages";
import { AffinityMark, RoleMark, useHeroAuras, useHeroSummons } from "./champIdentity";
import {
  AppDialog,
  DisclosureTitle,
  FieldRow,
  FILL_HEIGHT,
  FloatingNote,
  FRAMED_SCROLL_HOST,
  BackButton,
  IconLabel,
  isMenuKey,
  menuUnder,
  MenuRow,
  NavRow,
  RowMenu,
  rowMenuProps,
  BossMark,
  type MenuAt,
  Explainer,
  SCROLL_PANE,
  SearchField,
  Sheet,
  StatGrid,
  StatName,
  WrapRow,
  TruncatedText,
  ViewTabs,
  PANE_SX_CURSOR,
  useListKeys,
  ValueRow,
} from "./components";
import { useApp, useBattleRun } from "./state";
import { placeOfPick, placeStageId, stageHandlesOfPlace, stageIdLabel } from "./fightPlace";
import type { FightPlace } from "./plans";
import {
  accuracyForLandChance,
  ACC_AXIS,
  AREA_OF_REGION,
  clanBossTiers,
  clanBossVariants,
  clampDebuffChance,
  DEBUFF_LAND_TARGET,
  DEBUFF_RESIST_TARGET,
  decodeStageField,
  decodePool,
  fmtStatAmount,
  fmtStatValue,
  HP_AXIS,
  foggyForestGroups,
  PERCENT_AXES,
  loadStageChampions,
  namedEnemies,
  newEnemyId,
  mergeShifts,
  isPvpArea,
  REGION_BY_KEY,
  regionAreaType,
  regionGroupOf,
  regionGroupVariants,
  regionLabel,
  stageName,
  resistanceForLandChance,
  RES_AXIS,
  stageDifficultyOf,
  stageEnemyRow,
  stageAuraShifts,
  maxHpCapFlatAt,
  stageEnemySheet,
  stageLeaderSlot,
  stageShape,
  STAGE_TREE,
  STAT_COUNT,
  STAT_LABELS,
  STAT_ORDER,
  inStatOrder,
  stagePlaceOf,
  stageSlotShifts,
  type StageSlotTuning,
  type ClanBossVariant,
  type StageBook,
  type StageEnemy,
  type StageEntry,
  type StageLadder,
  type StageRegion,
} from "./optimizer/model";
import { ChampAvatar, FaceStrip, factionLabel, hasFactionLabel } from "./rosterPicker";
import { ChampFace } from "./champFaceParts";
import { SkillIcon } from "./champCard";
import { SKILL_SLOTS, useKits, useSkillTexts, type PlanSkill } from "./kits";
import { useGameArt } from "./icons";
import gameSurface, {
  clanBossDifficultyLabel,
  clanBossForArea,
  difficultyLabel,
} from "./gameSurface";
import { champHit } from "./heroKind";
import { tNodes, useFold, useT, type I18nKey, type TranslateFn } from "./i18n";
import {
  CONTROLS,
  GOLD_TITLE,
  STAT_COLORS,
  THEORYCRAFT_COLOR,
  NO_VALUE,
  TOUCH_ATTR,
  SCREEN_READER_ONLY,
  TRACKS_WIDE,
  PIN_TINT,
} from "./theme";
import { EASE_OUT_CSS, FLOATING_NOTE_MS } from "./motion";
import { MenuIcon } from "./menuIcons";
import { manualMark } from "./pageManual";

export type StagePick = {
  region: string;
  /** `DifficultyId` name, or a clan-boss tier key. */
  difficulty: string;
  /** 1-based the way the game labels floors and stages; null where the place
   *  has no stage ladder at all. */
  stage: number | null;
  /** The game's own id for the picked stage — the key its line-up and tuning
   *  are stored under, and the only handle that resolves for every shape. */
  stageId: number | null;
  /** The wave the pick describes (a stage tunes each wave apart). */
  round: number | null;
  /** The Observatory bonus row this region sits in, or null for none. */
  area: string | null;
  /** The champion whose numbers the caller should adopt, if one was picked.
   *  Null for a WHOLE-STAGE pick, which describes no single champion. */
  enemy: StageEnemy | null;
  /** The pick is THE STAGE, not a champion on it: `sheet` then carries the
   *  hardest value per axis across every champion the stage fields, so a build
   *  that clears it clears all of them. */
  wholeStage?: boolean;
  /** Whether that champion is the stage's BOSS — which of the stage's tuning
   *  rows are hers depends on it, so it travels with the pick rather than
   *  being re-derived (and re-fetched) later. */
  boss: boolean;
  /** The picked champion's REAL sheet per axis (her own base, scaled to her
   *  level and rank, with the stage's tuning on top); null per axis where the
   *  corpus has no base for her type — or on EVERY axis where nothing states
   *  the stage's tuning (`stageTuningUnknown`), so a caller adopting these
   *  numbers keeps its own fields rather than taking her untuned sheet as the
   *  fight. */
  sheet: (number | null)[] | null;
  /** The share of her own MAX HP this champion clamps enemy-max-HP damage to
   *  (her "Almighty …" passive), or null when she carries no such passive —
   *  which is every wave champion and the bosses that do not cap. Travels
   *  with the pick so a caller fills the EXACT cap rather than guessing from
   *  boss-or-not. */
  maxHpCap: number | null;
  /** The same clamp stated in HP, for the bosses whose passive names an
   *  absolute number instead of a share — the Demon Lord's 75,000 and the
   *  Chimera's 100,000–200,000, which the picked LEVEL selects (the passive
   *  branches on `ownersLevel`, and the tier's level is exactly that). null
   *  when she states no absolute cap. */
  maxHpCapFlat: number | null;
  /** Whether `maxHpCapFlat` clamps the INITIAL formula value rather than the
   *  finished hit — true only for the Chimera, the one cap family whose
   *  description says "Initial incoming damage". Meaningless without a flat
   *  cap, so it travels beside it and is false whenever that is null. */
  maxHpCapFlatIsInitial: boolean;
  /** The enemy LEVEL this pick states — a champion pick's own level, or the
   *  hardest on the stage for a whole-stage one. null when the pick names no
   *  champion (a bare place), and then the card keeps the level it had: the
   *  damage formulas divide by it, so 0 is not a softer fight but a broken
   *  one. `enemy.level` carries the same number for a champion pick and stays
   *  the handle the Scenario context stores; this is what the ENEMY CARD
   *  reads, and it is the only one a whole-stage pick can state. */
  level: number | null;
};

const EMPTY: StageLadder = { ids: [], boss: [], secret: [] };

/** A stage's RELATIVE tuning as the percentage it is ("+240%", "−100%") — a
 *  shift, never a value, and rendered so it can't be mistaken for one. */
export function fmtStageShift(fraction: number): string {
  const pct = Math.round(Math.abs(fraction) * 1000) / 10;
  return `${fraction < 0 ? "−" : "+"}${pct}%`;
}

/** What a stage adds where the champion's own stat is unknown: the flat row
 *  as the ADDITION it is ("+225 ACC"), never as the stat itself. */
export function fmtStageFlat(axis: number, value: number): string {
  const shown = PERCENT_AXES.has(axis) ? value / 100 : value;
  return `${value < 0 ? "−" : "+"}${fmtStatAmount(axis, Math.abs(shown))}`;
}

/**
 * The two chances the enemy brackets are quoted at (Settings → Champion
 * stats). Separate because the curve is not symmetric — 95% landing is ~14
 * accuracy, 95% resisting ~148 resistance. Shipped defaults until the config
 * lands, and HELD to the reachable band either way: a hand-edited config can
 * name a chance the curve never reaches, and that must not put a NaN beside a
 * stat.
 */
export function useDebuffTargets(): { landChance: number; resistChance: number } {
  const { config } = useApp();
  return {
    landChance: clampDebuffChance(config?.stats.debuff_land_chance ?? DEBUFF_LAND_TARGET),
    resistChance: clampDebuffChance(config?.stats.debuff_resist_chance ?? DEBUFF_RESIST_TARGET),
  };
}

/**
 * What YOU need on `axis` to win the debuff check against an enemy sitting at
 * `value` — the number behind the bracket, and null on the six axes that have
 * no such check (or where the curve never reaches the configured chance).
 *
 * Split out from the rendering because two callers need the same figure: the
 * bracket that SHOWS it, and the Stats tab's click that writes it into a Min.
 * A second derivation would let the number you clicked differ from the number
 * you read.
 */
export function debuffNeed(
  axis: number,
  value: number,
  targets: { landChance: number; resistChance: number },
): { need: number; chance: number } | null {
  const chance = axis === RES_AXIS ? targets.landChance : targets.resistChance;
  const raw =
    axis === RES_AXIS
      ? accuracyForLandChance(value, chance)
      : axis === ACC_AXIS
        ? resistanceForLandChance(value, 1 - chance)
        : null;
  return raw == null ? null : { need: Math.ceil(raw), chance };
}

/** The bracket's hover sentence — one wording, wherever the need is offered.
 *  A helper outside the tree, so the translator arrives as a parameter. */
export function debuffNeedLabel(
  t: TranslateFn,
  axis: number,
  need: number,
  chance: number,
): ReactNode {
  const pct = Math.round(chance * 100);
  // The stat YOU bring: ACC against their RES, RES against their ACC.
  const stat = <StatName axis={axis === RES_AXIS ? ACC_AXIS : RES_AXIS} />;
  return axis === RES_AXIS
    ? tNodes(t, "stagePick.debuffNeedAcc", { need, pct }, { stat })
    : tNodes(t, "stagePick.debuffNeedRes", { need, pct }, { stat });
}

/**
 * What YOU need against this enemy's RES or ACC, shown beside their number.
 *
 * Two different questions, one per axis, and they are not symmetric — accuracy
 * is heavily favoured, so beating their RES by ~13 already lands 95% while
 * resisting THEIR debuffs 95% of the time needs ~147 over their ACC. Seeing
 * both beside the enemy's own figures is the point: the gap is the build
 * target.
 *
 * Renders nothing on the other six axes, and nothing where the curve cannot
 * reach the target at all. Reads its chances from Settings itself, so every
 * surface that shows the bracket — a picker card, the stats table's enemy
 * column — quotes the same figure.
 */
export function DebuffNeed({
  axis,
  value,
  own,
  onClick,
}: {
  axis: number;
  /** The enemy's own RES or ACC. */
  value: number;
  /** YOUR figure on the same axis, when a surface has one to compare: the
   *  bracket turns green once it already clears the need. */
  own?: number | null;
  /** Makes the bracket a button that aims at the need (the Stats tab writes it
   *  into that row's Min). Omitted leaves it plain text — a picker card has no
   *  Min to set. */
  onClick?: (need: number) => void;
}) {
  const t = useT();
  const targets = useDebuffTargets();
  const hit = debuffNeed(axis, value, targets);
  if (hit == null) return null;
  const { need, chance } = hit;
  const met = own != null && own >= need;
  // ALWAYS the THEORYCRAFT accent, on both axes and whether or not you already
  // clear it — the app's one colour for "a number the
  // run assumed rather than one the thing really has", which is exactly what
  // this is: not the champion's stat, but what YOU have to bring against it.
  // One colour is also what makes the bracket read as a KIND of number at a
  // glance; recolouring it green when met made the same figure look like two
  // different things down one column.
  const text = (
    <Typography
      component="span"
      variant="label"
      sx={{ color: THEORYCRAFT_COLOR }}
      {...manualMark(axis === RES_AXIS ? "manual.places.needAccMid" : "manual.places.needResMid")}
    >
      ({fmtStatAmount(axis, need)})
    </Typography>
  );
  // Whether you already clear it is said on the HOVER rather than in the
  // colour — the figure itself stays one kind of number. A WHOLE sentence per
  // case rather than a tail spliced onto the first: a translator decides for
  // itself where the second clause sits.
  const need_ = debuffNeedLabel(t, axis, need, chance);
  const label = met
    ? tNodes(t, "stagePick.debuffNeedMet", { ours: t("book.ours") }, { need: need_ })
    : need_;
  if (onClick == null)
    return (
      <Explainer wrap tip={label}>
        {text}
      </Explainer>
    );
  return (
    <Explainer
      wrap
      tip={tNodes(t, "stagePick.debuffNeedAim", { min: t("stats.colMin") }, { need: label })}
    >
      <StatAimButton onClick={() => onClick(need)}>{text}</StatAimButton>
    </Explainer>
  );
}

/**
 * What identifies a PLACED named enemy — the stage, the wave and the line-up
 * slot, since one stage is several waves and one wave can field two champions
 * of the same type. A numbers enemy is identified by its id. Built from the
 * same handles a `StagePick` carries, so starring and un-starring agree by
 * construction.
 */
export function namedEnemyKey(e: NamedEnemy): string {
  if (e.place == null) return e.id;
  // A null slot is the WHOLE-STAGE entry, and it must not collide with slot 0
  // — hence a distinct token rather than the usual `?? ""`.
  return ["place", placeStageId(e.place) ?? "", e.round ?? "", e.who?.slot ?? "*"].join("|");
}

/**
 * The user's named enemies, and the one call that stars or un-stars a placed
 * one (a starred fight IS a named enemy — the same list
 * the Enemy card's chips and Settings → Enemies show).
 *
 * Persisted in the app config beside the other account-wide preferences, so a
 * star outlives a restart and is not tied to whichever optimizer config
 * happened to be open when it was marked.
 */
export function useNamedEnemies(): {
  enemies: NamedEnemy[];
  isStarred: (key: string) => boolean;
  toggleStar: (entry: NamedEnemy) => void;
} {
  const { config, saveConfig } = useApp();
  const enemies = useMemo(() => namedEnemies(config), [config]);
  const keys = useMemo(() => new Set(enemies.map(namedEnemyKey)), [enemies]);
  return {
    enemies,
    isStarred: (key: string) => keys.has(key),
    toggleStar: (entry: NamedEnemy) => {
      if (config == null) return;
      const key = namedEnemyKey(entry);
      const stored = config.enemies ?? [];
      // Starring APPENDS and un-starring removes — the list's order is the
      // order they were marked in, which is the only order the user authored.
      const next = keys.has(key)
        ? stored.filter((e) => namedEnemyKey(e) !== key)
        : [...stored, entry];
      void saveConfig({ ...config, enemies: next });
    },
  };
}

/** A placed named enemy that names no champion: THE WHOLE STAGE
 *  — the hardest value per axis across everyone in it, which is
 *  what "Use the whole stage" applies. */
export const isWholeStageEnemy = (e: NamedEnemy) => e.place != null && e.who == null;

/** A stage's BOSS — either witness counts (see the dialog's own note on
 *  `isBoss`, which is this predicate). ONE spelling, so a whole-stage pick
 *  and a favorite resolved back cannot disagree about who tunes as a boss. */
export function stageEnemyIsBoss(e: StageEnemy, base: HeroBaseStats | null): boolean {
  return base?.boss === true || e.boss || e.main;
}

/**
 * THE whole-stage fold: each axis at the highest value
 * any champion on the stage reaches, the boss bit true when ANY of them is
 * one, and the STRICTEST max-HP clamp anybody carries.
 *
 * Per-AXIS rather than "the toughest champion's sheet", because no single
 * champion is the hardest on every count — the fast one is rarely the tanky
 * one. Maxing each axis independently describes a target nobody actually
 * fields, which is the point: a build that clears it clears every champion
 * the stage can put in front of you.
 *
 * ONE definition, shared by the picker's "Use the whole stage" and by
 * [`resolveWholeStage`] — a second copy of this drifts, and a starred
 * stage would then re-apply a different fight than the button that starred it.
 * `rowsOf` is the caller's, because the dialog can fold a captured tuning row
 * in and the module-scope resolver (no hooks) cannot.
 */
export function foldWholeStage(
  everyone: readonly StageEnemy[],
  /** The sheet a slot wears. Takes the slot's BODY, where a champion swaps
   *  between several: the Chimera's Lion is the hardest ATK on its stage and
   *  a fold that read the row would miss it. A caller with no form cards
   *  ignores the second argument. */
  baseOf: (typeId: number, form?: number) => HeroBaseStats | null,
  rowsOf: (e: StageEnemy) => {
    stats: Map<number, number>;
    scaled: Map<number, number>;
    tuningUnknown: boolean;
  },
): {
  sheet: (number | null)[];
  boss: boolean;
  maxHpCap: number | null;
  maxHpCapFlat: number | null;
  maxHpCapFlatIsInitial: boolean;
  level: number | null;
} {
  const sheet: (number | null)[] = Array.from({ length: STAT_COUNT }, () => null);
  let boss = false;
  let maxHpCap: number | null = null;
  let maxHpCapFlat: number | null = null;
  let maxHpCapFlatIsInitial = false;
  // The HARDEST level on the stage, folded like the stats beside it rather
  // than like the caps: a level is a measure of the fight, and the whole-stage
  // pick states the hardest of everything. Level is not optional the way a
  // stat is — the damage formulas DIVIDE by it — so a stage that states none
  // leaves the card's own level alone rather than seeding 0.
  let level: number | null = null;
  for (const e of everyone) {
    const base = baseOf(e.heroTypeId, e.form);
    if (stageEnemyIsBoss(e, base)) boss = true;
    const rows = rowsOf(e);
    const row = stageEnemySheet(base, e, rows.stats, rows.scaled, rows.tuningUnknown);
    for (let axis = 0; axis < STAT_COUNT; axis++) {
      const v = row[axis];
      if (v == null) continue;
      const at = sheet[axis];
      if (at == null || v > at) sheet[axis] = v;
    }
    const cap = base?.maxHpCap ?? null;
    if (cap != null && (maxHpCap == null || cap < maxHpCap)) maxHpCap = cap;
    const flat = maxHpCapFlatAt(base?.maxHpCapFlat, e.level ?? null);
    if (flat != null && (maxHpCapFlat == null || flat < maxHpCapFlat)) {
      maxHpCapFlat = flat;
      // WHERE that cap binds travels with it: the Chimera's clamps the initial
      // formula value, every other boss's the finished hit.
      maxHpCapFlatIsInitial = base?.maxHpCapFlatIsInitial ?? false;
    }
    if (e.level != null && (level == null || e.level > level)) level = e.level;
  }
  return { sheet, boss, maxHpCap, maxHpCapFlat, maxHpCapFlatIsInitial, level };
}

/**
 * THE STAGE'S ROSTER AND ITS SHEETS — one read, shared by both module-scope
 * resolvers (`resolveWholeStage` and `resolveNamedEnemy`) and the same list
 * the picker dialog builds.
 *
 * It must be the same in all three or they describe different fights: a stage
 * line-up is what stands on the board at TURN ONE, so a boss's ADDS and a
 * body-swapper's further BODIES are both absent from it — and a star records
 * an index into the list WITH them (a team seeded
 * from a past battle named the right stage and stated a softer fight).
 *
 * `everyone` carries a card per BODY; `withSummons` does not, and is what a
 * star's slot indexes into after a per-wave filter. `baseOf` is the sheet a
 * body wears — one definition, so a starred body and a folded one agree.
 */
async function stageRoster(entry: StageEntry | undefined): Promise<{
  withSummons: StageEnemy[];
  everyone: StageEnemy[];
  sheetOf: (typeId: number) => HeroBaseStats | null;
  baseOf: (typeId: number, form?: number) => HeroBaseStats | null;
}> {
  const empty: Record<string, HeroBaseStats> = {};
  const onBoard = decodeStageField(entry);
  // A stage the corpus does not know is answered without either bridge read.
  if (onBoard.length === 0)
    return { withSummons: [], everyone: [], sheetOf: () => null, baseOf: () => null };
  const summons = await api
    .heroSummons([...new Set(onBoard.map((e) => e.heroTypeId))])
    // A failed read resolves as the empty answer it is: a stage whose adds
    // cannot be read is the stage as it was before.
    .catch(() => ({}) as Record<string, SummonedUnit[]>);
  const withSummons = [...onBoard, ...stageSummonSlots(onBoard, summons)];
  const bases = await api
    .heroStats([...new Set(withSummons.map((e) => e.heroTypeId))])
    .catch(() => empty);
  const sheetOf = (typeId: number) => bases[String(typeId)] ?? null;
  return {
    withSummons,
    everyone: withFormCards(withSummons, sheetOf),
    sheetOf,
    baseOf: (typeId: number, form?: number) => formSheet(sheetOf(typeId), form),
  };
}

export async function resolveWholeStage(
  place: FightPlace,
  heroOf?: (typeId: number) => HeroRow | undefined,
): Promise<StagePick | null> {
  const at = stageHandlesOfPlace(place);
  if (at == null) return null;
  const stageChampions = await loadStageChampions().catch(() => null);
  if (stageChampions == null) return null;
  const entry = stageChampions[String(at.stageId)];
  // THE SAME ROSTER THE DIALOG FOLDS, or the two describe different fights
  // (a team seeded from a past battle named the right
  // stage and stated the wrong numbers). The fold takes the hardest value per
  // axis, which on a Chimera stage is the Lion's ATK and on the Spider's Den
  // is a spiderling's SPD — so folding the bare line-up scored every build
  // seeded this way against a softer fight than the one it faces.
  const { withSummons, everyone, baseOf } = await stageRoster(entry);
  // A stage the corpus does not know describes no fight.
  if (withSummons.length === 0) return null;
  // The CAPTURED tuning too, same as the dialog (a
  // team seeded at Champion Proving Grounds opened on the settings defaults
  // where the picker states the stage's real numbers). That stage carries no
  // corpus rows — the recorder's capture is the only witness — and this used
  // to fold the corpus alone, so every place resolved off-screen (a seed,
  // the Where row, a starred fight) read "tuning unknown" and left the
  // defaults standing. One read, shared with the dialog's own loader.
  const captured = await loadStageTuning();
  const folded = foldWholeStage(everyone, baseOf, (e) => {
    const leaderSlot = stageLeaderSlot(entry, e.round);
    const hero = heroOf?.(e.heroTypeId);
    const aura = stageAuraShifts(
      leaderSlot == null ? null : (baseOf(leaderSlot.heroTypeId) ?? null),
      {
        area: regionAreaType(at.region),
        affinity: hero?.affinity ?? null,
        faction: hero?.faction ?? null,
      },
    );
    const own = stageSlotShifts(
      entry,
      e.round,
      stageEnemyIsBoss(e, baseOf(e.heroTypeId)),
      at.region,
      capturedSlot(captured, at.stageId, e.heroTypeId),
    );
    return {
      stats: mergeShifts(own.stats, aura.flat),
      scaled: mergeShifts(own.scaled, aura.pct),
      tuningUnknown: own.tuningUnknown,
    };
  });
  return {
    region: at.region,
    difficulty: at.difficulty,
    stage: at.stage,
    stageId: at.stageId,
    // The pick is the STAGE, so there is no single wave to name.
    round: null,
    area: AREA_OF_REGION.get(at.region) ?? null,
    enemy: null,
    boss: folded.boss,
    sheet: folded.sheet,
    wholeStage: true,
    maxHpCap: folded.maxHpCap,
    maxHpCapFlat: folded.maxHpCapFlat,
    maxHpCapFlatIsInitial: folded.maxHpCapFlatIsInitial,
    // The stage's hardest level, exactly as a live whole-stage pick states it.
    level: folded.level,
  };
}

/**
 * Turn a PLACED named enemy back into a full `StagePick` — the same payload
 * the dialog's Apply sends, so a named enemy and a fresh pick land on
 * identical settings.
 *
 * Async because the answer needs the line-up corpus and the champion's own
 * sheet, neither of which the enemy stores: it keeps HANDLES, so it re-reads
 * the CURRENT fight rather than replaying numbers that moved when the game
 * updated. Returns null when the stage or the slot no longer resolves — the
 * caller says so rather than applying half a fight. A whole-stage enemy goes
 * through `resolveWholeStage`, which owns the per-axis fold.
 */
export async function resolveNamedEnemy(
  named: NamedEnemy,
  heroOf?: (typeId: number) => HeroRow | undefined,
): Promise<StagePick | null> {
  if (named.place == null) return null;
  if (named.who == null) return resolveWholeStage(named.place, heroOf);
  const at = stageHandlesOfPlace(named.place);
  if (at == null) return null;
  const stageChampions = await loadStageChampions().catch(() => null);
  if (stageChampions == null) return null;
  const entry = stageChampions[String(at.stageId)];
  // THE SAME ROSTER THE DIALOG STARRED FROM, or the slot means nothing. The
  // picker's list is the line-up plus what its bosses SPAWN plus a card per
  // extra BODY, and a star records the index into THAT — resolving against
  // the bare line-up made every starred add and every starred form silently
  // resolve to nothing.
  const wave = named.round ?? 1;
  const { withSummons, sheetOf } = await stageRoster(entry);
  const empty: Record<string, HeroBaseStats> = {};
  const roster = withFormCards(
    withSummons.filter((e) => e.round === wave),
    sheetOf,
  );
  // By SLOT, and only then check it is still the champion that was starred: a
  // line-up can be re-ordered by a game update, and applying whoever now
  // stands in that slot would silently re-aim the build.
  const enemy = roster[named.who.slot];
  if (enemy == null || enemy.heroTypeId !== named.who.heroTypeId) return null;
  // The starred BODY's sheet, not the row's.
  const base = formSheet(sheetOf(enemy.heroTypeId), enemy.form);
  const leaderSlot = stageLeaderSlot(entry, wave);
  const leaderBases =
    leaderSlot == null ? empty : await api.heroStats([leaderSlot.heroTypeId]).catch(() => empty);
  const hero = heroOf?.(enemy.heroTypeId);
  const aura = stageAuraShifts(
    leaderSlot == null ? null : (leaderBases[String(leaderSlot.heroTypeId)] ?? null),
    {
      area: regionAreaType(at.region),
      affinity: hero?.affinity ?? null,
      faction: hero?.faction ?? null,
    },
  );
  const boss = base?.boss === true || enemy.boss || enemy.main;
  // The capture stands in for corpus rows this stage never had — the same
  // door `resolveWholeStage` and the dialog take.
  const own = stageSlotShifts(
    entry,
    named.round ?? undefined,
    boss,
    at.region,
    capturedSlot(await loadStageTuning(), at.stageId, enemy.heroTypeId),
  );
  const stats = mergeShifts(own.stats, aura.flat);
  const scaled = mergeShifts(own.scaled, aura.pct);
  return {
    region: at.region,
    difficulty: at.difficulty,
    stage: at.stage,
    stageId: at.stageId,
    round: named.round,
    area: AREA_OF_REGION.get(at.region) ?? null,
    enemy,
    boss,
    sheet: stageEnemySheet(base, enemy, stats, scaled, own.tuningUnknown),
    maxHpCap: base?.maxHpCap ?? null,
    // The absolute shape reads the enemy's LEVEL — what the passive itself
    // branches on, and the difficulty tier by another name.
    maxHpCapFlat: maxHpCapFlatAt(base?.maxHpCapFlat, enemy?.level ?? null),
    maxHpCapFlatIsInitial: base?.maxHpCapFlatIsInitial ?? false,
    // The starred champion's own level — the same number `enemy.level` holds,
    // stated here because this is the field the Enemy card reads.
    level: enemy?.level ?? null,
  };
}

/**
 * A PLACE AS THE PLACES PAGE SHOWS IT, for its agent tool: every card of
 * every wave (adds and further bodies included) with the sheet a star on
 * that card applies, and the whole-stage fold. Each card goes through
 * `resolveNamedEnemy` and the fold through `resolveWholeStage`, so the tool
 * answers exactly what a star would. Null where the place has no line-up.
 */
export async function lookUpStage(
  place: FightPlace,
  heroOf?: (typeId: number) => HeroRow | undefined,
): Promise<{ whole: StagePick | null; cards: { slot: number; pick: StagePick }[] } | null> {
  const at = stageHandlesOfPlace(place);
  if (at == null) return null;
  const book = await loadStageChampions().catch(() => null);
  if (book == null) return null;
  const { withSummons, sheetOf } = await stageRoster(book[String(at.stageId)]);
  if (withSummons.length === 0) return null;
  const waves = [...new Set(withSummons.map((e) => e.round))].sort((a, b) => a - b);
  // ponytail: each card re-reads the roster inside resolveNamedEnemy (two
  // bridge reads a card); share one roster if a stage ever answers slowly.
  const cards = await Promise.all(
    waves.flatMap((round) =>
      withFormCards(
        withSummons.filter((e) => e.round === round),
        sheetOf,
      ).map(async (e, slot) => {
        const who = { heroTypeId: e.heroTypeId, slot };
        const named = { id: "", label: "", hidden: false, place, round, who, numbers: null };
        const pick = await resolveNamedEnemy(named, heroOf);
        return pick == null ? null : { slot, pick };
      }),
    ),
  );
  return {
    whole: await resolveWholeStage(place, heroOf),
    cards: cards.filter((c) => c != null),
  };
}

/** Every stage the Places page's rail reaches, with every champion type it
 *  fields — the page's search, for its agent tool. */
export async function browseStages(): Promise<{ stageId: number; fielded: number[] }[]> {
  const book = await loadStageChampions();
  return BROWSE_TREE.flatMap((a) =>
    a.regions.flatMap((r) =>
      regionTiers(r).flatMap(({ ids }) =>
        ids.map((stageId) => ({
          stageId,
          fielded: [...new Set(fieldedOf(book[String(stageId)]).map((e) => e.heroTypeId))],
        })),
      ),
    ),
  );
}

/**
 * A number on the enemy column that AIMS: clicking it writes a floor into the
 * Stats tab's Min for that row.
 *
 * Deliberately not a `Button` — it has to sit inside a table cell reading as a
 * number among numbers, so it keeps the typography it wraps and earns its
 * affordance from the hover alone (underline + pointer). The hover sentence is
 * the caller's, via `Explainer`.
 */
export function StatAimButton({
  onClick,
  maxWidth,
  disabled,
  children,
}: {
  /** Given the element, so a caller can anchor a menu to the number itself. */
  onClick: (ev: React.MouseEvent<HTMLElement>) => void;
  /** True = the number still READS, but no longer aims. For a target this
   *  champion does not own — the Enemy card linked to her team.
   *  It keeps its text colour rather than greying: the value is
   *  as true as ever, it is only the writing that is somebody else's, and a
   *  dimmed number in a column of numbers would read as missing data. The
   *  hover sentence, the caller's, is what says why. */
  disabled?: boolean;
  /** Cap the label's width (px) and MIDDLE-ellipse past it. For the enemy
   *  column's header, which carries the game's own stage text and runs long
   *  enough to stretch the whole table. The numbers this also wraps are short
   *  and pass no cap. */
  maxWidth?: number;
  children: ReactNode;
}) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      disabled={disabled}
      sx={{
        p: 0,
        border: 0,
        background: "none",
        font: "inherit",
        color: "inherit",
        cursor: disabled ? "default" : "pointer",
        textDecorationLine: "underline",
        textDecorationStyle: "dotted",
        textUnderlineOffset: "0.2em",
        textDecorationColor: "transparent",
        transition: `text-decoration-color ${EASE_OUT_CSS}`,
        // The underline is the affordance, so it stays away while disabled —
        // there is nothing to click, and offering it on hover would promise
        // one.
        ...(disabled
          ? null
          : { "&:hover, &:focus-visible": { textDecorationColor: "currentColor" } }),
        ...(maxWidth == null
          ? null
          : { maxWidth, display: "inline-flex", verticalAlign: "bottom" }),
      }}
    >
      {maxWidth == null ? children : <MiddleEllipsis>{children}</MiddleEllipsis>}
    </Box>
  );
}

/**
 * Text that ellipses in the MIDDLE rather than at the end.
 *
 * A stage label is "place · stage number" and the number is the half that
 * tells two of them apart — "Champion Proving Grounds · Stage 27" cut at the
 * end would read as the same thing on every stage of the place. So the tail is
 * kept and the middle gives way.
 *
 * Done with two boxes rather than by cutting the string: the split point is
 * whatever the available width happens to be, which only the browser knows.
 * The head flexes and clips with an ellipsis; the tail is held at its natural
 * size. `direction: rtl` puts the head's ellipsis on its right edge, and the
 * bidi isolate stops that from reordering the text inside it.
 */
function MiddleEllipsis({ children }: { children: ReactNode }) {
  const text = typeof children === "string" ? children : "";
  // Keep the last word — a stage number, a difficulty — plus the separator
  // before it. Nothing to split means nothing to protect: it clips normally.
  const at = text.lastIndexOf(" · ");
  if (at < 0) {
    return (
      <Box
        component="span"
        sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {children}
      </Box>
    );
  }
  return (
    <>
      <Box
        component="span"
        sx={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          minWidth: 0,
          direction: "rtl",
          unicodeBidi: "isolate",
        }}
      >
        {text.slice(0, at)}
      </Box>
      <Box component="span" sx={{ whiteSpace: "pre", flexShrink: 0 }}>
        {text.slice(at)}
      </Box>
    </>
  );
}

/**
 * The star that SAVES a fight to the picker's quick list — the first cell of
 * every line-up row, the whole stage's included, so
 * one column of stars means one thing.
 *
 * A SIBLING of the row's button, never a child: the row is a `ToggleButton`
 * (a `<button>`), and a button nested in a button is invalid HTML — the
 * browser hoists the inner one out of its parent and its clicks never arrive.
 * The click is still stopped from bubbling, so starring a row does not also
 * pick it.
 */
function FavoriteStar({
  on,
  onToggle,
  wholeStage = false,
}: {
  on: boolean;
  onToggle: () => void;
  /** This star saves THE STAGE, not a champion on it. Two stars sit in this
   *  dialog and one shared name made them indistinguishable to a screen
   *  reader AND to a test, so each reading is a WHOLE key of its own rather
   *  than one sentence with a noun spliced into it. */
  wholeStage?: boolean;
}) {
  const t = useT();
  return (
    <Box sx={{ display: "flex", justifyContent: "center" }}>
      <IconLabel
        label={t(
          wholeStage
            ? on
              ? "stagePick.removeStageFavoriteAria"
              : "stagePick.saveStageFavoriteAria"
            : on
              ? "stagePick.removeFavoriteAria"
              : "stagePick.saveFavoriteAria",
        )}
        detail={t(
          wholeStage
            ? on
              ? "stagePick.stageStarredTip"
              : "stagePick.stageStarTip"
            : on
              ? "stagePick.starredTip"
              : "stagePick.starTip",
        )}
      >
        <IconButton
          aria-label={t(
            wholeStage
              ? on
                ? "stagePick.removeStageFavoriteAria"
                : "stagePick.saveStageFavoriteAria"
              : on
                ? "stagePick.removeFavoriteAria"
                : "stagePick.saveFavoriteAria",
          )}
          aria-pressed={on}
          onClick={(ev) => {
            ev.stopPropagation();
            onToggle();
          }}
          // The card owns the double-click ("this one, done"); without this, a
          // double-click on the star would apply the pick and close the dialog
          // out from under it.
          onDoubleClick={(ev) => ev.stopPropagation()}
        >
          {on ? (
            <StarRounded fontSize="small" sx={{ color: "warning.main" }} />
          ) : (
            <StarBorderRounded fontSize="small" sx={{ color: "text.secondary" }} />
          )}
        </IconButton>
      </IconLabel>
    </Box>
  );
}

/**
 * A stage champion's NAME, with the stand-in for one the corpus cannot name.
 *
 * 50 of the game's own stage types carry no name at all — a boss's adds are
 * baked with the untranslated key text, which `dump-heroes.mjs` nulls at the
 * source rather than leaving each display site to pattern-match it. The
 * champion's own name is the GAME's (SSOT #1); only the stand-in is ours, so
 * it is a catalog string.
 *
 * ONE namer for both surfaces the picker names a champion on — the card and
 * the favorite list beside it — because one champion reading "#25720" on the
 * card and "Champion 25720" in the list is exactly the split this replaced.
 */
export function stageChampName(
  t: TranslateFn,
  typeId: number,
  name: string | null | undefined,
): string {
  return name ?? t("stagePick.unnamedChampion", { id: typeId });
}

/**
 * A champion who swaps BODIES mid-fight, as one card per body.
 *
 * The Chimera is four bosses in one row — Ultimate, Ram, Lion and Viper — and
 * they are not one statline: Lion carries double ATK at two thirds the DEF
 * and triples the crit rate, so a build that beats one loses to another.
 * The corpus states the first form's sheet on the row and
 * the rest under `forms`, so a card per form is a card per real fight.
 *
 * Ordinary champions have one body and pass through untouched.
 */
function withFormCards(
  roster: StageEnemy[],
  sheetOf: (typeId: number) => HeroBaseStats | null,
): StageEnemy[] {
  return roster.flatMap((e) => {
    const forms = sheetOf(e.heroTypeId)?.forms ?? [];
    if (forms.length === 0) return [e];
    return [e, ...forms.map((_, i) => ({ ...e, form: i + 1 }))];
  });
}

/**
 * The sheet ONE BODY of a champion wears.
 *
 * `form` absent (or 0) is the champion's own row, which is the first body's.
 * A further body states its own numbers over the same row — the boss flag and
 * the cap passives stay the champion's, because a form is a body and not a
 * different champion. ONE definition, so the card, the apply and the favorite
 * resolver cannot disagree about which numbers a starred body has.
 */
function formSheet(sheet: HeroBaseStats | null, form?: number): HeroBaseStats | null {
  if (!sheet || !form) return sheet;
  const body = sheet.forms?.[form - 1];
  return body ? { ...sheet, ...body.stats } : sheet;
}

/**
 * The units this stage's champions SPAWN, as enemies in their own right.
 *
 * A stage's line-up is what stands on the board at turn one, so a boss's adds
 * are simply absent from it: the Spider's Den lists one Skavag and none of
 * the ten spiderlings she fields, and every other summoning boss reads the
 * same way (75 stages across seven dungeons — Iragoth's Eternal Priests,
 * Bommal's Dreadbombs, the three kinds of spiderling). You build against
 * them, so they are cards.
 *
 * ONE of each kind, not the ten the game may field: the card states a TYPE's
 * sheet, and ten identical cards would say nothing the first does not. They
 * inherit the summoner's level and grade, which is exactly what the game
 * does (`LevelFormula: ownersLevel`) — so the numbers are the real ones.
 */
export function stageSummonSlots(
  onBoard: readonly StageEnemy[],
  byOwner: Record<string, SummonedUnit[]>,
): StageEnemy[] {
  const out: StageEnemy[] = [];
  for (const owner of onBoard) {
    for (const add of byOwner[String(owner.heroTypeId)] ?? []) {
      // One card per TYPE per wave: two bosses in one wave that spawn the
      // same add field one kind of add between them, not two.
      if (out.some((e) => e.heroTypeId === add.typeId && e.round === owner.round)) continue;
      out.push({
        heroTypeId: add.typeId,
        // The game's own rule, so the sheet is the fight's.
        level: add.inheritsOwnerLevel ? owner.level : 1,
        grade: add.inheritsOwnerLevel ? owner.grade : 1,
        boss: false,
        main: false,
        round: owner.round,
      });
    }
  }
  return out;
}

/** [`stageSummonSlots`] for the dialog, which reads the corpus as it opens.
 *  The fold itself is shared with the favorite resolver, which has no hooks
 *  and must build the SAME roster — a star records an index into it. */
function useStageSummons(onBoard: StageEnemy[]): StageEnemy[] {
  // Per TYPE, cached for the session (`useHeroSummons`): a boss standing on
  // the stage before and after a slider step keeps her adds on the board
  // instead of dropping them for the refetch. A type still unanswered
  // simply has no adds yet.
  const byOwner = useHeroSummons(onBoard.map((e) => e.heroTypeId));
  return stageSummonSlots(
    onBoard,
    Object.fromEntries([...byOwner].map(([id, adds]) => [String(id), adds ?? []])),
  );
}

/**
 * ONE STAGE CHAMPION AS A FACE'S HOVER — the Pick a place dialog's own card
 * her sheet as that stage fields her: its level and
 * rank, its tuning and its leader's aura (`useStageFight`). No gear, and no
 * room kept for any. Null where the stage's numbers are not known (no
 * tuning read, no sheet yet): the face then keeps its name plate — real
 * data or nothing.
 */
export function StageEnemyHover({
  stageId,
  region,
  enemy,
  heroOf,
}: {
  stageId: number;
  /** The stage's region key — its area scopes the leader's aura. */
  region: string;
  enemy: StageEnemy;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const base = useHeroAuras([enemy.heroTypeId]).get(enemy.heroTypeId) ?? null;
  const boss = stageEnemyIsBoss(enemy, base);
  const fight = useStageFight(
    { stageId, round: enemy.round, region, enemy: { ...enemy, boss } },
    heroOf,
  );
  if (!fight.sheet || fight.sheet.some((v) => v == null)) return null;
  return (
    // As wide as the champion's name needs, no wider.
    <Box sx={{ display: "inline-block" }}>
      <StageChampCard
        enemy={enemy}
        hero={heroOf(enemy.heroTypeId)}
        base={base}
        boss={boss}
        tuningUnknown={fight.tuningUnknown}
        stats={fight.stats}
        scaled={fight.scaled}
      />
    </Box>
  );
}

/**
 * Who a stage champion is: her hero row as the stage fields her, and the
 * detail line under her name. ONE definition for the line-up row and the
 * face's hover card, so the two cannot describe her differently.
 */
function stageChampIdentity(
  t: TranslateFn,
  enemy: StageEnemy,
  hero: HeroRow | undefined,
  {
    bodyName = null,
    formAffinity = null,
    pooled = false,
    spawned = false,
  }: {
    /** WHICH BODY this is, for a champion who swaps between several — the
     *  game's own name for it ("Ram Form"). Null for one-bodied champions. */
    bodyName?: string | null;
    /** THIS body's own affinity, where a form changes it. */
    formAffinity?: string | null;
    /** In the fight but not on the board at turn one: a Hydra head that
     *  grows in, or an add a boss spawns. */
    pooled?: boolean;
    spawned?: boolean;
  } = {},
) {
  // `stageEnemyRow` falls back to a bare `#id`, which is not a name a player
  // has ever read — the row and the card share one stand-in.
  const row = {
    ...stageEnemyRow(enemy, hero),
    name: stageChampName(t, enemy.heroTypeId, hero?.name),
    // A BODY has its own affinity, and it is usually not the champion's: the
    // Force Chimera's Ram, Lion and Viper are all Magic (verified live).
    // `stageEnemyRow` reads the hero ROW, which is form 1's, so
    // every form wore the Ultimate's element until this.
    ...(formAffinity ? { affinity: formAffinity } : {}),
  };
  const detail = [
    t("stagePick.level", { level: row.level }),
    // The faction is the GAME's own name (SSOT #1).
    hasFactionLabel(row.faction) ? factionLabel(row.faction ?? "") : null,
    bodyName,
    spawned ? t("stagePick.spawned") : pooled ? t("stagePick.growsIn") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return { row, detail };
}

/**
 * One stat of a stage champion, as far as the game's own data states it —
 * shared by the line-up row and the face's hover card.
 *
 * Where her own base is missing, the stage's rows are all there is — and
 * both kinds are ADDITIONS to a stat we cannot state, so they read as the
 * shifts they are. A dash is the honest end of that line: her own sheet is
 * NOT her sheet in a fight this place tunes, so showing it would be
 * inventing a number.
 */
function StageStatValue({
  axis,
  value,
  flat,
  shift,
  tuningUnknown,
  tone,
}: {
  axis: number;
  value: number | null | undefined;
  flat: number | undefined;
  shift: number | undefined;
  tuningUnknown: boolean;
  /** The whole stage reads in the title colour: it is every row's maximum. */
  tone?: string;
}) {
  const t = useT();
  return value != null ? (
    <Typography variant="label" component="div" sx={tone ? { color: tone } : undefined}>
      {fmtStatValue(axis, value)}
    </Typography>
  ) : flat != null ? (
    <Typography variant="tint" component="div">
      {fmtStageFlat(axis, flat)}
    </Typography>
  ) : shift != null ? (
    <Typography variant="tint" component="div">
      {fmtStageShift(shift)}
    </Typography>
  ) : (
    <Explainer wrap tip={tuningUnknown ? t("stagePick.tuningUnknownTip") : undefined}>
      <Typography variant="tint" component="div">
        {NO_VALUE}
      </Typography>
    </Explainer>
  );
}

/**
 * One stage champion's HOVER CARD (`StageEnemyHover`): who she is, over her
 * sheet as far as the game's own data states it. Nothing beside a hover
 * plate moves, so the name and the level line take what they need.
 *
 * Her stats are her own, tuned by the stage: a flat row adds points, a
 * relative one adds a fraction of the stat (`stageEnemySheet`). Where the
 * corpus has no base for her type, the rows show as the additions they are
 * rather than as stats she does not have.
 */
function StageChampCard({
  enemy,
  hero,
  base,
  boss,
  tuningUnknown,
  stats,
  scaled,
}: {
  enemy: StageEnemy;
  hero: HeroRow | undefined;
  /** The champion type's own sheet; null until the corpus lookup lands. */
  base: HeroBaseStats | null | undefined;
  /** THE stage's boss — her rows are not the wave's (see `stageEnemyStats`). */
  boss: boolean;
  /** The stage has no tuning rows, so these stats are the champion's own and
   *  not necessarily the fight's (`stageTuningUnknown`). Some places really do
   *  field untuned champions and some are tuned by the server where we cannot
   *  read it, and nothing offline tells the two apart — so the card marks the
   *  sheet as unconfirmed rather than presenting it as the fight. */
  tuningUnknown: boolean;
  stats: Map<number, number>;
  scaled: Map<number, number>;
}) {
  const t = useT();
  const { row, detail } = stageChampIdentity(t, enemy, hero);
  const sheet = stageEnemySheet(base, enemy, stats, scaled, tuningUnknown);
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "flex-start" }}>
        <Box sx={{ lineHeight: 0 }}>
          <ChampFace
            champ={{ typeId: enemy.heroTypeId }}
            name={row.name ?? ""}
            source={{ k: "kind", typeId: enemy.heroTypeId }}
            menu={false}
          >
            <ChampAvatar champ={row} size={CONTROLS.avatar.table} stars />
          </ChampFace>
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          {/* Same identity line as the champ card: affinity dot, name, then
              level and faction underneath. */}
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "flex-start" }}>
            {row.affinity && (
              <Box sx={{ flexShrink: 0, mt: CONTROLS.affinityDotDrop }}>
                <AffinityMark affinity={row.affinity} />
              </Box>
            )}
            {row.role && (
              <Box sx={{ flexShrink: 0, mt: CONTROLS.affinityDotDrop }}>
                <RoleMark role={row.role} label />
              </Box>
            )}
            <Typography variant="body" sx={{ fontWeight: 600 }}>
              {row.name}
            </Typography>
            {/* The app's one boss mark, as on the line-up row and in the
                fight lists. */}
            {boss && <BossMark />}
          </Stack>
          <Typography variant="tint">{detail}</Typography>
        </Box>
      </Stack>
      {/* No skills here: the line-up row under this
          face already shows them, and the hover answers "how tough is she
          on this stage". */}
      <StatGrid
        start
        rows={STAT_ORDER.map((axis) => {
          const value = sheet[axis];
          return {
            key: String(axis),
            label: (
              <Box component="span" sx={{ color: STAT_COLORS[axis] }}>
                {STAT_LABELS[axis]}
              </Box>
            ),
            // RES and ACC carry what YOU need beside the value: the card
            // lays its stats out in two pairs per line (one tall column wasted the plate), which only a
            // single value column allows.
            value: (
              <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "baseline" }}>
                <StageStatValue
                  axis={axis}
                  value={value}
                  flat={stats.get(axis)}
                  shift={scaled.get(axis)}
                  tuningUnknown={tuningUnknown}
                />
                {value != null && <DebuffNeed axis={axis} value={value} />}
              </Stack>
            ),
          };
        })}
      />
    </Stack>
  );
}

// ------------------------------ the line-up table ------------------------------
// One ROW per champion, the whole stage first. Every
// track is fixed (`CONTROLS.stageTable`): the stage slider swaps the whole
// wave at once, and nothing may move when it does — not a column, not a row's
// height, not the footer under the list.

const STAGE_TABLE = CONTROLS.stageTable;
/** The whole stage folds SHEETS; it has no tuning rows of its own. */
const NO_SHIFTS = new Map<number, number>();

/** ONE template for the header, the whole stage and every champion, so no
 *  cell can sit off its column. The skills are not a column: they are a
 *  row's SECOND LINE, under the portrait and the name. */
const STAGE_TABLE_COLUMNS = [
  `${STAGE_TABLE.star}px`,
  `${STAGE_TABLE.slot}px`,
  `${STAGE_TABLE.face}px`,
  // A packed row — the name capped, the stats right beside it,
  // the room left over at the row's end (`packedTableSx`), never mid-row.
  `minmax(${STAGE_TABLE.nameMin}px, ${CONTROLS.layout.nameColMaxW}px)`,
  ...STAT_ORDER.map((axis) => (axis === HP_AXIS ? `${STAGE_TABLE.hp}px` : `${STAGE_TABLE.stat}px`)),
  // Air after the last number, so it does not sit on the row's edge.
  `${STAGE_TABLE.endGutter}px`,
  "1fr",
].join(" ");

const STAGE_TABLE_GRID = {
  display: "grid",
  gridTemplateColumns: STAGE_TABLE_COLUMNS,
  columnGap: CONTROLS.gap.wrap,
  alignItems: "center",
} as const;

/**
 * A table too narrow for every stat scrolls
 * sideways in its own box, its champion (the star, the slot, the face, the
 * name) pinned at the left on the paper (`docs/ui-rules.md`). The name goes
 * — still read out — only where that brings one more whole stat into view.
 * Every track is fixed, so the sums say it. `sx` goes on the box around the
 * head and rows.
 */
function statPagesOf(
  boxW: number,
  /** What the pinned cells are drawn on: the ground the table stands on. */
  ground: string,
): { sx: object; bare: boolean } {
  const gap = CONTROLS.gap.wrap * 8;
  const lead = STAGE_TABLE.star + STAGE_TABLE.slot + STAGE_TABLE.face + 3 * gap;
  const nameW = CONTROLS.layout.nameColMaxW + gap;
  const statWs = STAT_ORDER.map((a) => (a === HP_AXIS ? STAGE_TABLE.hp : STAGE_TABLE.stat) + gap);
  const room = boxW - STAGE_TABLE.fitSlack;
  /** The stats wholly in view right of `left`. */
  const whole = (left: number) => {
    let used = left;
    let n = 0;
    for (const w of statWs) {
      if (used + w > room) break;
      used += w;
      n++;
    }
    return n;
  };
  if (boxW <= 0 || whole(lead + nameW) === STAT_COUNT) return { sx: {}, bare: false };
  const bare = whole(lead) > whole(lead + nameW);
  const lefts = [0, STAGE_TABLE.star + gap, STAGE_TABLE.star + STAGE_TABLE.slot + 2 * gap, lead];
  const pin = (i: number) => ({
    position: "sticky",
    left: lefts[i],
    zIndex: 1,
    bgcolor: ground,
  });
  return {
    bare,
    sx: {
      overflowX: "auto",
      // Each row as wide as its tracks, the name's at its cap.
      "&& > *": {
        ...TRACKS_WIDE,
        ...(bare && {
          gridTemplateColumns: STAGE_TABLE_COLUMNS.replace(/minmax\([^)]*\)/, "0px"),
        }),
      },
      // The head's star, slot, face and name; a row's star, then its
      // button's slot, face and name.
      ...Object.fromEntries(
        [0, 1, 2, 3].flatMap((i) => [
          [`& [data-stage-head] > :nth-child(${i + 1})`, pin(i)],
          [
            i === 0
              ? "& [data-stage-row] > :first-child"
              : `& [data-stage-row] > .MuiToggleButton-root > :nth-child(${i})`,
            pin(i),
          ],
        ]),
      ),
      // The row's hover and picked tint over the pinned cells' ground.
      "& [data-stage-row] > .MuiToggleButton-root:hover > :nth-child(-n+3)": PIN_TINT(
        "rgba(var(--mui-palette-text-primaryChannel) / var(--mui-palette-action-hoverOpacity))",
      ),
      "& [data-stage-row] > .Mui-selected > :nth-child(-n+3)": PIN_TINT(
        `rgba(var(--mui-palette-primary-mainChannel) / ${CONTROLS.selectedFill})`,
      ),
      "& [data-stage-row] > .Mui-selected:hover > :nth-child(-n+3)": PIN_TINT(
        `rgba(var(--mui-palette-primary-mainChannel) / ${CONTROLS.selectedFillHover})`,
      ),
      ...(bare && { "& [data-stage-name]": SCREEN_READER_ONLY }),
    },
  };
}

/** A row's two lines: who, then what she casts. Every row has both, the
 *  whole stage's included, so every row is one height. */
// The kit's line takes its tiles' height — none, none at all
// (a row twice its content's height read as a blank band).
const ROW_LINES = `${STAGE_TABLE.line}px auto`;
/** The pickers' labels are all short words — a track as wide as
 *  them, not a third of the pane, so the controls sit beside their names. */
const PICK_LABEL_W = STAGE_TABLE.labelW;
const ONE_LINE = `minmax(${STAGE_TABLE.line}px, auto)`;

/**
 * A champion's WHOLE kit on her row's second line:
 * her skills (A1…), her own passives (P), then the passives most bosses
 * share — Almighty Immunity, Almighty Strength and the like — each group a
 * little apart from the next. The line runs under the whole row, so even
 * the longest kit fits and nothing hides behind a "+N". Every tile keeps its own hover: name, cooldown
 * and the game's own text (`SkillIcon`).
 *
 * SHARED is a passive no hero's slot table claims (`SKILL_SLOTS`): those sit
 * in hundreds of kits and belong to none, while a boss's own passive — the
 * Chimera's per-body ones, Tainted Immunity — is in her slots.
 */
function StageRowSkills({ typeId, bodyName }: { typeId: number; bodyName: string | null }) {
  // WITH passives: what a boss does on its own decides the build more than
  // what she chooses to cast. THIS body's skills only, where she has several.
  const whole = useKits([typeId], true)(typeId);
  const kit = bodyName ? whole.filter((sk) => sk.body == null || sk.body === bodyName) : whole;
  const texts = useSkillTexts(kit.map((sk) => sk.type_id));
  const isShared = (sk: PlanSkill) => !!sk.passive && SKILL_SLOTS[String(sk.type_id)] == null;
  const tile = (sk: PlanSkill, label: string, size: number) => (
    <SkillIcon
      key={sk.type_id}
      skill={{
        name: sk.name,
        type_id: sk.type_id,
        cooldown: 0,
        max_cooldown: sk.cooldown,
        level: 0,
        rank: 0,
        priority: 0,
        is_starter: false,
        disabled: false,
      }}
      label={label}
      text={texts(sk.type_id)}
      // Corpus, not a fight: nothing is spent or blocked.
      live={false}
      passive={sk.passive ?? false}
      size={size}
    />
  );
  const group = (skills: PlanSkill[], size: number, label: (i: number) => string) =>
    skills.length === 0 ? null : (
      <Box sx={{ display: "flex", alignItems: "center", gap: `${STAGE_TABLE.tileGap}px` }}>
        {skills.map((sk, i) => tile(sk, label(i), size))}
      </Box>
    );
  return (
    // The SECOND LINE: under the portrait, across the row (subgrid column 2,
    // the face, to the end).
    <Box
      sx={{
        gridRow: 2,
        gridColumn: "2 / -1",
        display: "flex",
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
      }}
    >
      {/* The game's own numbering: actives count A1…, passives are P. */}
      {group(
        kit.filter((sk) => !sk.passive),
        STAGE_TABLE.skill,
        (i) => `A${i + 1}`,
      )}
      {group(
        kit.filter((sk) => sk.passive && !isShared(sk)),
        STAGE_TABLE.passive,
        () => "P",
      )}
      {group(kit.filter(isShared), STAGE_TABLE.passive, () => "")}
    </Box>
  );
}

/**
 * The eight stat cells of one row. Each is TWO lines, always: the value, and
 * under RES and ACC what you need against it — laid out in every cell whether
 * or not there is one, so a row is one height on every stage.
 */
function StageRowStats({
  sheet,
  stats,
  scaled,
  tuningUnknown,
  tone,
}: {
  sheet: (number | null)[];
  /** The stage's own rows, shown as the shifts they are where her base is
   *  unknown. Empty for the whole stage, which folds sheets only. */
  stats: Map<number, number>;
  scaled: Map<number, number>;
  tuningUnknown: boolean;
  /** The whole stage reads in the title colour: it is every row's maximum. */
  tone?: string;
}) {
  return (
    <>
      {STAT_ORDER.map((axis) => {
        const value = sheet[axis];
        return (
          <Box key={axis} data-stat={STAT_LABELS[axis]} sx={{ textAlign: "right", minWidth: 0 }}>
            <StageStatValue
              axis={axis}
              value={value}
              flat={stats.get(axis)}
              shift={scaled.get(axis)}
              tuningUnknown={tuningUnknown}
              tone={tone}
            />
            <Typography variant="label" component="div" sx={{ minHeight: STAGE_TABLE.needLine }}>
              {value != null && <DebuffNeed axis={axis} value={value} />}
            </Typography>
          </Box>
        );
      })}
    </>
  );
}

/** The column heads, on the rows' own tracks. */
function StageTableHeader() {
  const t = useT();
  return (
    <Box
      data-stage-head=""
      sx={{ ...STAGE_TABLE_GRID, borderBottom: CONTROLS.hairline, borderColor: "divider" }}
    >
      <span />
      <Typography variant="hint" sx={{ textAlign: "center" }}>
        #
      </Typography>
      <span />
      <Typography variant="hint" data-stage-name="">
        {t("champTable.colChampion")}
      </Typography>
      {inStatOrder(STAT_LABELS).map(([axis, label]) => (
        <Typography
          key={label}
          variant="hint"
          data-stat={label}
          data-stat-head=""
          sx={{ textAlign: "right", color: STAT_COLORS[axis] }}
        >
          {label}
        </Typography>
      ))}
    </Box>
  );
}

/** Who a row is: the name on ONE line (cut, with the whole name on hover),
 *  and a detail line under it. A name never wraps, so a row is one height. */
function StageRowIdentity({
  name,
  detail,
  affinity,
  role,
  tone,
  badge,
  detailLines = 1,
}: {
  name: string;
  detail: string;
  /** The detail's lines before it ellipses (the whole stage's sentence). */
  detailLines?: number;
  affinity?: string | null;
  role?: string | null;
  tone?: string;
  /** Beside the name, never cut: the name is what gives way. */
  badge?: ReactNode;
}) {
  return (
    <Stack data-stage-name="" sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", minWidth: 0 }}>
        <TruncatedText
          variant="body"
          text={name}
          lines={1}
          sx={{ fontWeight: 600, ...(tone ? { color: tone } : null) }}
        />
        {badge}
      </Stack>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", minWidth: 0 }}>
        {affinity && <AffinityMark affinity={affinity} />}
        {role && <RoleMark role={role} />}
        <TruncatedText variant="tint" text={detail} lines={detailLines} />
      </Stack>
    </Stack>
  );
}

/** One champion's cells, slot number to C.DMG. */
function StageRowChampion({
  slot,
  twin,
  enemy,
  hero,
  base,
  boss,
  pooled,
  spawned,
  bodyName,
  formAffinity,
  tuningUnknown,
  stats,
  scaled,
}: {
  slot: number;
  /** Another row of THIS wave is the same champion: the slot number is what
   *  tells them apart, so it stands out. */
  twin: boolean;
  enemy: StageEnemy;
  hero: HeroRow | undefined;
  base: HeroBaseStats | null | undefined;
  boss: boolean;
  pooled: boolean;
  spawned: boolean;
  bodyName: string | null;
  formAffinity: string | null;
  tuningUnknown: boolean;
  stats: Map<number, number>;
  scaled: Map<number, number>;
}) {
  const t = useT();
  const { row, detail } = stageChampIdentity(t, enemy, hero, {
    bodyName,
    formAffinity,
    pooled,
    spawned,
  });
  return (
    <>
      <Typography
        variant="hint"
        sx={{
          textAlign: "center",
          ...(twin ? { color: "primary.main", fontWeight: 700 } : null),
        }}
      >
        {slot}
      </Typography>
      {/* Faded where she is not on the board at turn one — a Hydra head that
          grows in, an add a boss spawns: in the fight, not there yet. */}
      <Box sx={{ lineHeight: 0, opacity: pooled || spawned ? STAGE_TABLE.arrivingFace : 1 }}>
        <ChampFace
          champ={{ typeId: enemy.heroTypeId }}
          name={row.name ?? ""}
          source={{ k: "noCard", why: "inCard" }}
          menu={false}
        >
          <ChampAvatar champ={row} size={CONTROLS.avatar.table} stars />
        </ChampFace>
      </Box>
      <StageRowIdentity
        name={row.name ?? ""}
        detail={detail}
        affinity={row.affinity}
        role={row.role}
        badge={boss ? <BossMark /> : undefined}
      />
      <StageRowSkills typeId={enemy.heroTypeId} bodyName={bodyName} />
      <StageRowStats
        sheet={stageEnemySheet(base, enemy, stats, scaled, tuningUnknown)}
        stats={stats}
        scaled={scaled}
        tuningUnknown={tuningUnknown}
      />
    </>
  );
}

/**
 * An AREA's own picture from the game (SSOT `icons.areaArt`), dimmed, laid
 * behind whatever its parent holds — the parent is `position: relative` and
 * its content sits above. Fetched from the running game once per game version
 * and never shipped (`useGameArt`); nothing is drawn until it is there, so
 * the layout never depends on it.
 */
function AreaArt({ area, opacity }: { area: string | null; opacity: number }) {
  const art = gameSurface.icons.areaArt as Record<string, string>;
  const src = useGameArt(area == null ? null : (art[area] ?? null));
  if (src == null) return null;
  return (
    <Box
      aria-hidden
      sx={{
        position: "absolute",
        inset: 0,
        ...(src == null ? { bgcolor: "action.hover" } : { backgroundImage: `url(${src})` }),
        backgroundSize: "cover",
        backgroundPosition: "center",
        opacity,
        maskImage: CONTROLS.stageArt.fade,
        pointerEvents: "none",
      }}
    />
  );
}

/**
 * ONE rule for both ladder sliders — a place's Stage and a Grim Forest kind's
 * Which one ("should be identical"):
 *  - as long as its steps, never past the row: a kind of four nodes and a
 *    tower of 120 floors do not share one track length;
 *  - a tick on every step while there are few enough to read, and on the
 *    boss stages instead where the ladder has some (every 10th floor of the
 *    Doom Tower, the 7th of a campaign chapter);
 *  - inset by half a thumb: the thumb is centred on its value, so at either
 *    end half of it sits outside the track, and the pane grew a horizontal
 *    scrollbar for 10px of nothing.
 */
function ladderSlider(steps: number, bosses: number[] = []) {
  return {
    marks:
      bosses.length > 0 ? bosses.map((value) => ({ value })) : steps <= STAGE_TABLE.stepMarksMax,
    sx: {
      flex: 1,
      minWidth: CONTROLS.prioritySlider,
      // Its length follows its stops (a 4-stop ladder stays short), capped
      // so a long one never spans a wide card.
      maxWidth: Math.min(steps * STAGE_TABLE.nodeStep, STAGE_TABLE.ladderMaxW),
      mx: CONTROLS.sliderInset,
    },
  };
}

/** The stage line-ups (`loadStageChampions`, ~1.6 MB, loaded on demand) once
 *  `wanted`; null until they land. A failed chunk load (offline reload, a
 *  broken chunk) stays null — the caller reads the honest "no line-up
 *  known" — rather than an unhandled rejection at the console. */
export function useStageBook(wanted = true): StageBook | null {
  const [book, setBook] = useState<StageBook | null>(null);
  useEffect(() => {
    if (!wanted || book) return;
    let alive = true;
    void loadStageChampions()
      .then((b) => {
        if (alive) setBook(b);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wanted, book]);
  return book;
}

/**

 * The picked fight's numbers, for surfaces OUTSIDE this dialog (the Stats
 * tab's Enemy column). Keyed by the stage's own id, so nothing has to
 * re-walk the ladder — and the ~1.6 MB line-up corpus is only fetched once a
 * stage is actually picked.
 *
 * It must answer exactly what the dialog's cards do, down to the leader's
 * AURA: the picker writes its own reading into the scored config
 * (`damage.enemy.hp/def/atk`), so a column computed without the aura would
 * show a softer enemy than the one the solver is aiming at — 434,411 HP beside
 * a target of 526,889 on the fight this was measured against. Both surfaces go
 * through the same three doors (`stageLeaderSlot`, `stageAuraShifts`,
 * `mergeShifts`) so they cannot drift apart again.
 */
export function useStageFight(
  ctx: {
    stageId: number | null;
    round: number | null;
    /** The `RegionTypeId` the pick landed on — the fight's AREA is read off it
     *  (`regionAreaType`), which is what an aura's scope is written in. The
     *  scenario's own `area` is the Observatory key and will not match. */
    region: string | null;
    enemy: { heroTypeId: number; level: number; grade: number; boss: boolean } | null;
  },
  /** The hero corpus, for the RECIPIENT's affinity and faction — an aura
   *  scoped to Magic allies does nothing for the Force champion beside her.
   *  Omitted, every scoped aura is skipped rather than guessed at. */
  heroOf?: (typeId: number) => HeroRow | undefined,
): {
  /** What the stage ADDS in flat points, per axis. */
  stats: Map<number, number>;
  /** What it shifts, per axis, as a signed fraction — not a value. */
  scaled: Map<number, number>;
  /** The picked champion's REAL sheet per axis (null per axis where her own
   *  base is not known yet, and null entirely with no champion picked). */
  sheet: (number | null)[] | null;
  /** The stage carries no tuning rows, so `sheet` is the champion's own sheet
   *  rather than the fight's — see `stageTuningUnknown`. The number may still
   *  be right (a genuinely untuned stage), which is exactly why the surfaces
   *  must say "unknown" rather than pick one reading. */
  tuningUnknown: boolean;
  /** False while the corpus is still loading for a picked stage. */
  ready: boolean;
} {
  const { stageId, round, region, enemy } = ctx;
  const stageChampions = useStageBook(stageId != null);
  const entry =
    stageChampions == null || stageId == null ? undefined : stageChampions[String(stageId)];
  // The champion's own base sheet AND her leader's — the aura rides the
  // leader's sheet, so both are one lookup. Together, deliberately: fetched
  // apart there is a frame where the base has landed and the aura has not, and
  // the column would print the softer number before correcting itself.
  const leaderSlot = stageLeaderSlot(entry, round);
  const sheets = useHeroAuras(
    [enemy?.heroTypeId, leaderSlot?.heroTypeId].filter((id) => id != null),
  );
  // BOTH or neither: the two are one batch when asked together, but the
  // leader may already be cached from another screen while the champion is
  // not — and the column would print the softer, aura-less number for a
  // frame before correcting itself.
  const landed = [enemy?.heroTypeId, leaderSlot?.heroTypeId].every(
    (id) => id == null || sheets.has(id),
  );
  const base = enemy == null || !landed ? null : (sheets.get(enemy.heroTypeId) ?? null);
  const leaderBase =
    leaderSlot == null || !landed ? null : (sheets.get(leaderSlot.heroTypeId) ?? null);
  const hero = enemy == null ? undefined : heroOf?.(enemy.heroTypeId);
  const affinity = hero?.affinity ?? null;
  const faction = hero?.faction ?? null;
  const captured = useStageTuning();
  const slot = capturedSlot(captured, stageId, enemy?.heroTypeId);
  return useMemo(() => {
    // Scoped to the champion the scenario picked: a boss-only row is hers, and
    // a wave champion must not wear it.
    const forBoss = enemy?.boss !== false;
    const aura = stageAuraShifts(leaderBase, {
      area: regionAreaType(region),
      affinity,
      faction,
    });
    // A capture REPLACES the corpus's rows rather than adding to them: the two
    // are the game's mutually exclusive ways of tuning a stage, so a stage with
    // a capture had none of its own to begin with. The aura still folds in —
    // it is the enemy leader's, a separate term either way.
    const own = stageSlotShifts(entry, round ?? undefined, forBoss, region, slot);
    const stats = mergeShifts(own.stats, aura.flat);
    const scaled = mergeShifts(own.scaled, aura.pct);
    // Dashes only where nothing — readout nor arithmetic — reaches a number.
    const tuningUnknown = own.tuningUnknown;
    return {
      stats,
      scaled,
      sheet: enemy == null ? null : stageEnemySheet(base, enemy, stats, scaled, tuningUnknown),
      tuningUnknown,
      ready: stageId == null || entry != null,
    };
  }, [entry, stageId, round, region, enemy, base, leaderBase, affinity, faction, slot]);
}

/**
 * Per-stage enemy tuning learned from real fights, keyed by stage id.
 *
 * Some stages carry no tuning rows of their own and the server bakes a
 * per-slot bonus into the battle setup instead, which static data cannot see
 * (BACKLOG C13). The recorder stores what it sees of those, and this is how
 * the pickers read them back: a stage in here shows the numbers you actually
 * meet instead of the champion's own sheet.
 *
 * Re-read on every mount — a capture lands while a fight is recorded, and the
 * next surface to open must see it — but ONE read at a time: the Stats tab's
 * enemy column and the picker dialog it opens mount together, and the answer
 * is the same map. The last answer seeds the next mount, so a re-opened picker
 * never flashes dashes while it re-reads.
 */
let stageTuningLast: Record<string, StageSlotTuning[]> = {};
let stageTuningInFlight: Promise<Record<string, StageSlotTuning[]>> | null = null;
function loadStageTuning(): Promise<Record<string, StageSlotTuning[]>> {
  stageTuningInFlight ??= api
    .stageTuning()
    .then((t) => (stageTuningLast = t))
    // Never fought anything yet, or the store is unavailable: the last (or
    // empty) map is the honest answer and the surfaces already handle it.
    .catch(() => stageTuningLast)
    .finally(() => {
      stageTuningInFlight = null;
    });
  return stageTuningInFlight;
}
function useStageTuning(): Record<string, StageSlotTuning[]> {
  const [captured, setCaptured] = useState(stageTuningLast);
  useEffect(() => {
    let alive = true;
    void loadStageTuning().then((t) => alive && setCaptured(t));
    return () => {
      alive = false;
    };
  }, []);
  return captured;
}

/** A captured slot for one champion of a stage, if that fight was observed.
 *  Matched by champion TYPE rather than slot index: the corpus lists a stage's
 *  champions in its own order, and only the type is common to both. */
function capturedSlot(
  captured: Record<string, StageSlotTuning[]>,
  stageId: number | null | undefined,
  heroTypeId: number | undefined,
): StageSlotTuning | undefined {
  if (stageId == null || heroTypeId == null) return undefined;
  return captured[String(stageId)]?.find((s) => s.type_id === heroTypeId);
}

const ladderOf = (regionKey: string | null, difficulty: string | null): StageLadder =>
  regionKey == null || difficulty == null
    ? EMPTY
    : (REGION_BY_KEY.get(regionKey)?.difficulties[difficulty] ?? EMPTY);

const difficultiesOf = (regionKey: string | null) =>
  regionKey == null ? [] : Object.keys(REGION_BY_KEY.get(regionKey)?.difficulties ?? {});

/** A place's tiers, weakest first, each with its stage ids in ladder order —
 *  a clan boss's tiers list their fights, every other place its ladder. The
 *  one walk the search takes over a place, so "does she stand here" and
 *  "where does she first stand" cannot read different stages. */
function regionTiers(r: { key: string; area: string }): { tier: string; ids: number[] }[] {
  return stageShape(r.area) === "clanBoss"
    ? clanBossTiers(r.area).map((tier) => ({
        tier: tier.id,
        ids: tier.stages.map((st) => st.stageId),
      }))
    : difficultiesOf(r.key).map((d) => ({ tier: d, ids: ladderOf(r.key, d).ids }));
}

/** The Places page's rail: the tree without its
 *  player-versus-player areas (Siege). Their fights are another account's
 *  defence, so there is no line-up to look up; a team can still be placed
 *  there through the dialog. */
const BROWSE_TREE = STAGE_TREE.filter(
  (a) => !a.regions.every((r) => isPvpArea(regionAreaType(r.key))),
);

/** Everyone a stage fields, pooled heads included. */
function fieldedOf(entry: StageEntry | undefined) {
  return [...decodeStageField(entry), ...decodePool(entry)];
}

/** A clan-boss tier's name, from the SSOT, keyed by the game's own
 *  `DifficultyId` (the corpus's `id`). The area → boss join is the SSOT's
 *  (`clanBoss.bosses[].area`), never spelled here. */
function clanBossTierLabel(areaKey: string, tierId: string): string {
  const boss = clanBossForArea(areaKey);
  return boss ? clanBossDifficultyLabel(boss, tierId) : tierId;
}

/** A sibling fight in the pane's second row. A clan-boss tier names its
 *  siblings by STAGE; a region group names them by REGION — the row renders
 *  either, and `regionKey` is what tells them apart. */
type Variant = ClanBossVariant & { regionKey?: string };

/**
 * What tells this tier's fights apart, and what to call that choice.
 *
 * The two clan bosses whose variants differ by ELEMENT get an affinity row —
 * that is the whole difference between them, and it is what a build is aimed
 * at. The Hydra's seasons field four heads of mixed affinity each, so no one
 * element names them and they read as the rotation they are; the heads
 * themselves are on the cards below.
 */
function variantAxis(variants: Variant[]): { label: I18nKey; byAffinity: boolean } {
  const byAffinity =
    variants.length > 0 &&
    variants.every((v) => v.affinity != null) &&
    new Set(variants.map((v) => v.affinity)).size === variants.length;
  return { label: byAffinity ? "stagePick.axisAffinity" : "stagePick.axisRotation", byAffinity };
}

type GameNote = { text: string; tone: "ok" | "error" };

/** GO THERE: the game opens the place shown, up to its team selection, and
 *  starts nothing. The picker stays: the pick itself is still to be made.
 *  Its own component, because a run re-renders its readers with every poll. */
function GoThere({
  place,
  name,
  say,
}: {
  place: FightPlace | null;
  name: string;
  say: (note: GameNote | null) => void;
}) {
  const t = useT();
  const { online, bridgePaused } = useApp();
  const { battleRun } = useBattleRun();
  const [going, setGoing] = useState(false);
  const dead =
    place == null
      ? t("stagePick.goNothing")
      : place.t === "stage"
        ? t("stagePick.goNoDoor")
        : !online || bridgePaused
          ? t("stagePick.goOffline")
          : battleRun != null && !battleRun.done
            ? t("teams.playBusy")
            : null;
  const go = async (to: FightPlace) => {
    setGoing(true);
    say(null);
    try {
      say({ text: uiMsg(t, await api.openPlace(to)), tone: "ok" });
    } catch (e) {
      say({ text: uiMsgFromError(t, e), tone: "error" });
    } finally {
      setGoing(false);
    }
  };
  return (
    <Explainer wrap tip={dead ?? t("stagePick.goTip", { place: name })}>
      <Button disabled={dead != null || going} onClick={() => place != null && void go(place)}>
        {t("common.goThere")}
      </Button>
    </Explainer>
  );
}

export function StagePickerDialog({
  initial,
  heroOf,
  aim = "place",
  use,
  reach,
  example,
}: {
  initial: Partial<StagePick> | null;
  /** Champion identity, from the page's own hero-corpus cache. */
  heroOf?: (typeId: number) => HeroRow | undefined;
  /** What the caller takes from the dialog:
   *  - `place`: the bare place — a run only needs where. No champion is
   *    asked for and none of the enemy tooling (stars, the whole-stage fold)
   *    shows.
   *  - `champion`: ONE champion, which the optimizer scores against — apply
   *    stays disabled until the line-up is picked from.
   *  - `stage`: the place AND its line-up in one act
   *    (the enemy follows the place) — apply folds THE WHOLE STAGE unless the
   *    user chose a champion on it, and a double-click takes that champion. */
  aim?: "place" | "champion" | "stage";
  /** What the caller does with a pick: its verb, the pick, and the way
   *  out. Absent on the Places page, which only LOOKS — the picker is
   *  drawn as the page, with no footer, no Use and no Cancel. */
  use?: { label: string; apply: (pick: StagePick) => void; close: () => void };
  /** How many stages of a ladder the account can play: those won and the
   *  next one. 0 hides the ladder, and a place with no ladder left; null
   *  (or no `reach`) leaves it as the corpus has it. */
  reach?: (region: string, difficulty: string) => number | null;
  /** A picture for a page's manual (`manualShots/`): what to pick at the
   *  place alone, or with its line-up under it. */
  example?: "pickers" | "fight";
}) {
  const t = useT();
  const reachOf = (region: string, tier: string) => reach?.(region, tier) ?? null;
  const reachable = (r: { key: string; area: string }) =>
    reach == null || regionTiers(r).some(({ tier }) => reachOf(r.key, tier) !== 0);
  /** Everything a champion-scoring caller shows — both enemy aims. */
  const requireEnemy = aim !== "place";
  const [regionKey, setRegionKey] = useState<string | null>(initial?.region ?? null);
  const [difficulty, setDifficulty] = useState<string | null>(initial?.difficulty ?? null);
  // null = "whatever the strongest/highest is", re-derived as the pick moves.
  const [stage, setStage] = useState<number | null>(initial?.stage ?? null);
  const [round, setRound] = useState<number | null>(null);
  const [enemyAt, setEnemyAt] = useState<number | null>(null);
  /** The open row menu: where, and on which row (`null` = the whole stage). */
  const [rowMenu, setRowMenu] = useState<{ at: MenuAt; row: number | null } | null>(null);
  /** Which of a clan-boss tier's fights (index into `variants`); null takes
   *  the stored one, else the first. */
  const [variantAt, setVariantAt] = useState<number | null>(null);
  // The line-up corpus is fetched once, the first time a picker opens.
  const stageChampions = useStageBook();
  // THE SEARCH: a place by its name, or by a champion
  // any of its stages fields — "where do I meet Siphi?".
  const fold = useFold();
  const [query, setQuery] = useState("");
  /** What "Show the game's stage" or Go there had to say; gone again by itself. */
  const [gameNote, setGameNote] = useState<GameNote | null>(null);
  useEffect(() => {
    if (gameNote == null) return;
    const timer = setTimeout(() => setGameNote(null), FLOATING_NOTE_MS);
    return () => clearTimeout(timer);
  }, [gameNote]);
  /** Region key → every champion type any of its stages fields, on every
   *  difficulty, pooled heads included. Built once per line-up corpus. */
  const regionChamps = useMemo(() => {
    const out = new Map<string, Set<number>>();
    if (stageChampions == null) return out;
    for (const area of STAGE_TREE) {
      for (const r of area.regions) {
        const ids = new Set<number>();
        for (const { ids: stageIds } of regionTiers(r)) {
          for (const id of stageIds) {
            for (const e of fieldedOf(stageChampions[String(id)])) ids.add(e.heroTypeId);
          }
        }
        out.set(r.key, ids);
      }
    }
    return out;
  }, [stageChampions]);
  const needle = fold(query.trim());
  /** Whether a champion answers the search. */
  const champMatches = (typeId: number) => {
    const h = heroOf?.(typeId);
    return needle !== "" && champHit(needle, fold, { names: [h?.name, h?.shortName], typeId });
  };
  /** Whether a place answers the search: its name, or a champion's. */
  const placeMatches = (r: { key: string }, label: string) =>
    needle === "" ||
    fold(label).includes(needle) ||
    [...(regionChamps.get(r.key) ?? [])].some(champMatches);
  /**
   * WHERE in a place the searched champion first stands, so picking the
   * place lands on her rather than on its default fight
   * ("theod" found the zone, then showed a stage without her). The strongest
   * tier first — the picker's own default — then the lowest stage, and the
   * round she fights in. A clan boss's tier holds fights (a variant), every
   * other place's a ladder (a stage number).
   */
  const firstChampHit = (r: {
    key: string;
    area: string;
  }): {
    difficulty: string;
    stage: number | null;
    variant: number | null;
    round: number;
  } | null => {
    const clanBoss = stageShape(r.area) === "clanBoss";
    for (const { tier, ids } of regionTiers(r).reverse()) {
      for (const [i, id] of ids.entries()) {
        const at = fieldedOf(stageChampions?.[String(id)]).find((e) =>
          champMatches(e.heroTypeId),
        )?.round;
        if (at != null) {
          return clanBoss
            ? { difficulty: tier, stage: null, variant: i, round: at }
            : { difficulty: tier, stage: i + 1, variant: null, round: at };
        }
      }
    }
    return null;
  };
  // Areas start FOLDED, except the one holding the pick the dialog opened on
  // — so a reopened Dragon's Lair shows Dungeons already open and the other 13
  // areas out of the way. Initialised once: after that the set is the user's,
  // and re-deriving it would slam an area shut under their cursor.
  const [openAreas, setOpenAreas] = useState<Set<string>>(() => {
    const area = initial?.region == null ? null : REGION_BY_KEY.get(initial.region)?.area;
    return new Set(area == null ? [] : [area]);
  });
  /** One area's header. `all` — Ctrl/⌘-click or right-click — gives every
   *  area this one's new state, which is what makes any header the
   *  expand-all / collapse-all for a 14-area, 73-region rail (the same gesture
   *  the gear headers have carried). */
  const toggleArea = (key: string, all: boolean) =>
    setOpenAreas((prev) => {
      const opening = !prev.has(key);
      if (all) return opening ? new Set(STAGE_TREE.map((a) => a.key)) : new Set();
      const next = new Set(prev);
      if (opening) next.add(key);
      else next.delete(key);
      return next;
    });

  const region = regionKey == null ? null : (REGION_BY_KEY.get(regionKey) ?? null);
  // A narrow window shows the list of places
  // OR the place picked, full width, with a way back to the list.
  const narrow = useWindowShape().narrow;
  const [atList, setAtList] = useState(region == null);
  const [pickSheet, setPickSheet] = useState(false);
  const [statBox, statBoxW] = useBoxWidth();
  // (The page draws on the page's own ground; a dialog on its paper.)
  const statPages = statPagesOf(statBoxW, use ? "background.paper" : "background.default");
  const listPane = !narrow || atList;
  const placePane = !narrow || !atList;
  const shape = region == null ? "stages" : stageShape(region.area);
  // A clan boss's tiers are the GAME's (corpus `clanBosses`, keyed by area);
  // everywhere else the difficulties are the region's own keys. Either way
  // the key comes from the corpus — naming the enum member here would be a
  // second place the game's spelling lives.
  const diffKeys = difficultiesOf(regionKey);
  const bossTiers = region == null || shape !== "clanBoss" ? [] : clanBossTiers(region.area);
  const tiers = (shape === "clanBoss" ? bossTiers.map((t) => t.id) : diffKeys).filter(
    (tier) => regionKey == null || reachOf(regionKey, tier) !== 0,
  );
  // Reopening a stored pick REOPENS ITS TIER. The pick stores the game's own
  // stage id, and an id belongs to exactly one ladder, so the tier is read back
  // out of it — nothing extra to store, and nothing that can disagree with the
  // id. Only while still on the region it was picked in: moving to another
  // place must fall back to that place's own default.
  //
  // Without this, a stored *Dragon's Lair Normal 25* reopened on Hard (the
  // strongest tier, and Hard has ten stages) — a different fight under the
  // same label.
  // Both defaults below only speak while the picker is still on the region the
  // caller named: once the user walks somewhere else, that place's own defaults
  // take over and a stage number from the old one means nothing here.
  const onInitialRegion = regionKey != null && regionKey === initial?.region;
  const reopenedId = onInitialRegion ? (initial?.stageId ?? null) : null;
  /** A clan boss's tier for a stored stage id — the game's table lists the
   *  stages of every tier, so the id names its own tier and nothing extra has
   *  to be stored beside it. */
  const bossTierOf = (id: number) =>
    bossTiers.find((t) => t.stages.some((s) => s.stageId === id))?.id ?? null;
  const storedTier =
    reopenedId == null || regionKey == null
      ? null
      : shape === "clanBoss"
        ? bossTierOf(reopenedId)
        : stageDifficultyOf(regionKey, reopenedId);
  // A caller with only a NUMBER and no id (a fight task types its own stage)
  // gets a tier that actually HAS that stage: Dragon's Lair 25 is a Normal
  // stage, and the strongest-tier default would clamp it to Hard's 10. Read
  // strongest-first, so a stage every tier carries still lands on the hardest.
  const wantedStage =
    onInitialRegion && reopenedId == null && shape !== "clanBoss" ? initial?.stage : undefined;
  const tierWithStage =
    wantedStage == null || regionKey == null
      ? null
      : ([...tiers].reverse().find((t) => ladderOf(regionKey, t).ids[wantedStage - 1] != null) ??
        null);
  // Default to the STRONGEST tier: the lists run
  // easiest-first, so that is the last one.
  const chosenTier = difficulty ?? storedTier ?? tierWithStage ?? tiers[tiers.length - 1] ?? null;
  const ladder = shape === "clanBoss" ? EMPTY : ladderOf(regionKey, chosenTier);
  const secretFrom = ladder.secret.length > 0 ? Math.min(...ladder.secret) : ladder.ids.length + 1;
  const floors = Math.min(
    ladder.ids.length,
    secretFrom - 1,
    (regionKey != null && chosenTier != null ? reachOf(regionKey, chosenTier) : null) ?? Infinity,
  );
  // A boss tick only says something where SOME stages are bosses. In a boss
  // dungeon every stage is one, and ticking all 25 marks nothing.
  const marksBosses = ladder.boss.length > 0 && ladder.boss.length < ladder.ids.length;
  // Grim Forest has stages too — its layout is randomized between runs, but
  // there are still several to pick, so only clan bosses (whose ladder IS the
  // difficulty) go without.
  const needsStage = shape !== "clanBoss" && floors > 0;
  const ready = region != null && chosenTier != null;

  // …and to the HIGHEST stage. `stage` is only ever what the user moved it
  // to; the default lives here so switching region or tier re-derives it.
  const topStage = needsStage ? floors : null;
  // …and CLAMPED to this ladder. `stage` can arrive from a caller (a fight
  // task carries its own number) and name a position this region/tier does
  // not have — Dragon's Lair stage 25 exists on Normal and not on Hard, the
  // strongest tier and therefore the default. Unclamped, `ladder.ids[24]` is
  // undefined, so the stage has no id, no line-up and no champions while the
  // footer still says "Stage 25". A secret room's position is legitimately
  // past `floors`, so the test is membership in the ladder, not `<= floors`.
  const wanted = stage ?? topStage;
  const atStage = wanted != null && ladder.ids[wanted - 1] != null ? wanted : topStage;

  // A ROGUELIKE HAS NO LADDER TO SLIDE ALONG. Its stage numbers are ids, not
  // positions — consecutive ones are not neighbours on the map — so the picker
  // offers the one axis that does mean something: what KIND of node the fight
  // is. Every stage stays reachable, which is the same test the region fold
  // has to pass: the kinds partition the ladder, and a kind holding several
  // stages keeps a row of its own.
  const nodeGroups = shape === "roguelike" ? foggyForestGroups(ladder) : [];
  const atNodeGroup =
    nodeGroups.find((g) => g.positions.includes(atStage ?? 0)) ?? nodeGroups[0] ?? null;
  /** Which node of its kind, 1-based — ONE definition for the label and the
   *  slider, which used to floor it differently and disagree. Floors at 1
   *  because `atNodeGroup` falls back to the first kind, whose positions need
   *  not contain `atStage`. */
  const nodeOrdinal = Math.max((atNodeGroup?.positions.indexOf(atStage ?? 0) ?? -1) + 1, 1);

  // ONE PLACE IS OFTEN SEVERAL FIGHTS, and the variant is which one. Two
  // sources, one axis:
  //   · a clan-boss TIER holds the Demon Lord's four elemental lords, the
  //     Hydra's six seasons, the Chimera's four rotations;
  //   · a declared region GROUP holds the Iron Twins' four affinity keeps —
  //     one dungeon the game split into four regions.
  // They differ only in where the sibling lives (a stage id vs a region key),
  // so the row below renders either.
  const affinityOf = (id: number) => heroOf?.(id)?.affinity;
  const group = region == null ? null : regionGroupOf(region.key);
  const groupVariants = group == null ? [] : regionGroupVariants(group, stageChampions, affinityOf);
  const isGroup = groupVariants.length > 1;
  const variants: Variant[] = isGroup
    ? // A group's members are REGIONS, so the sibling is named by its region
      // key and the stage still comes from the ladder — `stageId` is not the
      // handle here.
      groupVariants.map((v) => ({ ...v, stageId: 0, element: null }))
    : region == null || shape !== "clanBoss" || chosenTier == null
      ? []
      : clanBossVariants(region.area, chosenTier, stageChampions, affinityOf);
  const axis = variantAxis(variants);
  // Reopening a stored pick reopens its VARIANT too, for the same reason it
  // reopens its tier: the id names one, so nothing extra is stored and nothing
  // can disagree with it. A GROUP needs none of that — its variant IS the
  // region the picker is already on.
  const storedVariant =
    reopenedId == null ? -1 : variants.findIndex((v) => v.stageId === reopenedId);
  const atVariant = isGroup
    ? Math.max(
        variants.findIndex((v) => v.regionKey === region?.key),
        0,
      )
    : variantAt != null && variants[variantAt] != null
      ? variantAt
      : storedVariant >= 0
        ? storedVariant
        : 0;
  /** Move to a sibling fight. A group switches the REGION (keeping the stage
   *  number, so changing element does not throw away where you were); a
   *  clan-boss tier switches which of its stages is meant. */
  const pickVariant = (i: number) => {
    const to = variants[i];
    if (isGroup && to?.regionKey != null) {
      setRegionKey(to.regionKey);
    } else {
      setVariantAt(i);
    }
    setRound(null);
    setEnemyAt(null);
  };
  const stageId = needsStage
    ? ladder.ids[(atStage ?? 1) - 1]
    : // A clan boss still HAS a stage record — its boss — and hiding it left
      // Chimera's champion list empty.
      variants[atVariant]?.stageId;
  const entry =
    stageChampions == null || stageId == null ? undefined : stageChampions[String(stageId)];
  const captured = useStageTuning();
  // The Hydra's pooled heads are part of THIS fight without standing on the
  // board at turn one, so they belong in the list you pick from — flagged, not
  // hidden, and not silently counted as present either.
  const onBoard = decodeStageField(entry);
  // WHAT THE BOSS SPAWNS. A stage lists what stands on the board at turn one,
  // so a boss's adds are invisible to it — the Spider's Den reads as "one
  // Skavag" when it is a Skavag and ten spiderlings, and the Chimera's four
  // bodies never appear at all. Both are part of the
  // fight you build against, so both become cards, marked as arriving rather
  // than present. The link is structured, from the corpus (`hero_summons`).
  const summoned = useStageSummons(onBoard);
  // Pooled AND summoned alike: in the fight, not on the board at turn one.
  const poolIds = new Set(decodePool(entry).map((e) => e.heroTypeId));
  const spawnedIds = new Set(summoned.map((e) => e.heroTypeId));
  const everyone: StageEnemy[] = [...onBoard, ...summoned];
  // A stage fields up to three WAVES, and they are different fights: Dragon 25
  // is five champions, five champions, then the dragon alone. Default to the
  // LAST, which is the one a build is really built for.
  const rounds = [...new Set(everyone.map((e) => e.round))].sort((a, b) => a - b);
  const atRound = round ?? rounds[rounds.length - 1] ?? 1;
  // The wave, with a card per BODY for anyone who swaps between several: the
  // sheets differ, so one card would state three fights it is not.
  // The champion TYPES on this STAGE — every wave, not just the one on screen.
  // The cards need the shown wave's; the whole-stage pick needs all of them
  // (it maxes each axis across the lot), and asking once for the stage rather
  // than per wave means switching rounds re-reads nothing.
  // Per TYPE and kept for the session (`useHeroAuras`), NOT one fetch keyed
  // on the stage's ids: that read as "no answer" the moment the slider moved,
  // so every card's sheet blanked to shifts and back on every step, and the
  // Apply button greyed out with it. A champion seen
  // once keeps her sheet on every later stage.
  const sheets = useHeroAuras(everyone.map((e) => e.heroTypeId));
  const sheetOf = (typeId: number) => sheets.get(typeId) ?? null;
  const roster = withFormCards(
    everyone.filter((e) => e.round === atRound),
    sheetOf,
  );
  // A WAVE ALWAYS HAS A CHAMPION PICKED: moving the
  // stage slider used to clear the selection, so the cards went blank and the
  // Apply button greyed out until one was clicked again — every step of a
  // drag. The first slot stands in whenever the stored pick does not fit the
  // wave in front of us.
  //
  // DERIVED rather than written back into state: the roster changes as the
  // slider moves, and an effect that corrected the state would fight the
  // click that cleared it. `enemyAt` stays exactly what the user chose; this
  // is only how it READS against the current wave.
  //
  // THE WHOLE STAGE is the line-up's first row, and
  // where it is offered it is the default: the first champion stood in
  // before, so the apply button took her without the user ever choosing
  // her. Offered where the caller scores against the stage's champions, and
  // only when the STAGE has more than one body across ALL its rounds: a
  // stage of one would only repeat her. Counted over
  // the stage, not the round on screen — Dragon's Lair's last round is the
  // dragon alone, yet the stage folds three rounds, and counting the round
  // made a stage caller apply the dragon only. A champion with several
  // BODIES counts each — the Chimera's whole stage is her hardest body on
  // every axis, which no one row states. `null` reads as that row.
  /** Every BODY on the stage, every round — what the whole stage counts and
   *  folds (`wholeStage`). */
  const stageBodies = withFormCards(everyone, sheetOf);
  const wholeOffered = requireEnemy && stageBodies.length > 1;
  const pickedAt: number | null =
    enemyAt != null && enemyAt < roster.length ? enemyAt : wholeOffered ? null : 0;
  const wholePicked = pickedAt == null;
  /** How many FURTHER bodies this champion has (0 = she has one). */
  const formsOf = (typeId: number) => sheetOf(typeId)?.forms?.length ?? 0;
  /** The sheet a CARD wears — [`formSheet`], one definition shared with the
   *  favorite resolver, so a starred body and a picked one read the same. */
  const baseOf = (typeId: number, form?: number) => formSheet(sheetOf(typeId), form);
  // Whether this wave's champion types have been answered for. `isBoss` reads
  // them, so a pick confirmed before they land would store `boss: false` and
  // wear the WAVE's tuning instead of the boss's own (see `isBoss` below).
  const basesReady = everyone.every((e) => sheets.has(e.heroTypeId));

  // What the stage ADDS to its enemies in THIS wave — the RES an ACC build
  // has to beat, on top of the champion's own.
  // A stage tunes its BOSS apart from the wave beside her, so the rows are
  // resolved per champion — not once for the round (the wave was wearing the dragon's SPD).
  //
  // EITHER witness is enough, because neither is complete on its own. The
  // champion TYPE carries the game's `BossData` and answers for the 893 slots
  // where the stage's own flag is silent (every dungeon boss — the dragon
  // included). The stage's `IsHeroBoss` bit answers for the 215 where the type
  // is not a boss type but the game still fields her AS the stage's boss
  // (Rhaia in the Event Dungeon, 180 Grim Forest slots) — those used to read
  // "Wave enemy". No stage among those 215 carries boss-only tuning rows, so
  // honouring the bit changes which TARGET the fight is scored against and
  // never invents a stat.
  const isBoss = (e: StageEnemy) => stageEnemyIsBoss(e, baseOf(e.heroTypeId));
  // The wave's LEADER grants her aura to the whole team, herself included —
  // a real term in every enemy's sheet (see `stageAuraShifts`). Which slot
  // leads is `stageLeaderSlot`'s call, the same one the Stats tab's Enemy
  // column makes, so the two surfaces cannot describe different fights.
  // Takes the ROUND explicitly: the cards ask about the wave on screen, and the
  // whole-stage pick asks about each champion's own wave (a stage tunes them
  // apart, so reading round 3's rows for a round 1 champion would overstate
  // her).
  const rowsIn = (e: StageEnemy, roundOf: number) => {
    const row = heroOf?.(e.heroTypeId);
    const leaderOf = stageLeaderSlot(entry, roundOf);
    const aura = stageAuraShifts(leaderOf == null ? null : baseOf(leaderOf.heroTypeId), {
      area: regionAreaType(region?.key ?? null),
      affinity: row?.affinity ?? null,
      faction: row?.faction ?? null,
    });
    // Same door as `useStageFight`: a capture stands in for the corpus rows
    // this stage never had, so the dialog and the Stats tab cannot disagree.
    const slot = capturedSlot(captured, stageId, e.heroTypeId);
    const own = stageSlotShifts(entry, roundOf, isBoss(e), region?.key ?? null, slot);
    return {
      stats: mergeShifts(own.stats, aura.flat),
      scaled: mergeShifts(own.scaled, aura.pct),
      tuningUnknown: own.tuningUnknown,
    };
  };
  const rowsFor = (e: StageEnemy) => rowsIn(e, atRound);

  /**
   * THE WHOLE STAGE as one target — [`foldWholeStage`] owns the fold itself
   * (one definition, shared with the favorite resolver); this supplies the
   * dialog's own rows, which include a captured tuning row where the corpus
   * has none. Every wave, since a stage is all of them.
   */
  const wholeStage = () =>
    everyone.length === 0
      ? null
      : // EVERY BODY, not just the row's. The fold takes the hardest value
        // per axis, and on a Chimera stage that is the Lion's ATK and crit —
        // folding the line-up alone scored the build against a softer fight
        // than the one it faces.
        foldWholeStage(stageBodies, baseOf, (e) => rowsIn(e, e.round));
  const enemy = pickedAt == null ? null : (roster[pickedAt] ?? null);
  const nameOf = (e: StageEnemy) => stageChampName(t, e.heroTypeId, heroOf?.(e.heroTypeId)?.name);

  const { isStarred, toggleStar } = useNamedEnemies();
  /** A tier's name. A clan boss's tier IS its `DifficultyId`, so the SSOT
   *  names it directly — no counting, and no falling back to a bare level.
   *  Declared before `placeText`, which reads it at render time. */
  const tierLabel = (t: string) =>
    shape === "clanBoss" && region != null ? clanBossTierLabel(region.area, t) : difficultyLabel(t);

  /** Which STEP of the ladder this is, in the words the place uses for one:
   *  a tower counts floors, everywhere else counts stages, and a secret room
   *  is neither. A WHOLE key per shape, never "Floor"/"Stage" spliced onto a
   *  number. */
  const stepLabel = (): string | null => {
    if (!needsStage || floors <= 1) return null;
    const secretAt = ladder.secret.indexOf(atStage ?? 0);
    if (secretAt >= 0) return t("stagePick.secretRoomN", { n: secretAt + 1 });
    const named = stageName(regionKey, atStage);
    if (named != null) return named;
    return shape === "tower"
      ? t("stagePick.floorN", { n: atStage ?? 0 })
      : t("stagePick.stageN", { n: atStage ?? 0 });
  };

  /** WHERE a favorite is, as words — the same wording the footer summarises a
   *  pick with, composed now so the list renders without the line-up corpus
   *  loaded. Both stars start from this; only the champion's adds a name. */
  const placeText = (): string[] =>
    [
      // The region and the tier are the GAME's own names (SSOT #1).
      region == null ? null : regionLabel(region),
      tiers.length > 1 && chosenTier ? tierLabel(chosenTier) : null,
      stepLabel(),
    ].filter((s): s is string => !!s);

  /** The PLACE a star records — the same one Apply hands the caller, so a
   *  named enemy and a fresh pick cannot describe different places. Null for
   *  a region this build's corpus places nowhere. */
  const starPlace = (): FightPlace | null =>
    region == null || chosenTier == null
      ? null
      : placeOfPick({
          region: region.key,
          difficulty: chosenTier,
          stage: needsStage ? atStage : null,
          stageId: stageId ?? null,
        });

  /** This card's starred form — the handles a re-pick travels by, plus the
   *  label the list shows. `i` is the champion's slot in the wave, which is
   *  what tells two same-type champions apart. */
  const starOf = (e: StageEnemy, i: number): NamedEnemy | null => {
    const place = starPlace();
    return place == null
      ? null
      : {
          id: newEnemyId(),
          label: [...placeText(), nameOf(e)].join(" · "),
          hidden: false,
          place,
          round: atRound,
          who: { heroTypeId: e.heroTypeId, slot: i },
          numbers: null,
        };
  };
  /** The WHOLE STAGE as a named enemy — the same
   *  place, naming no champion. Its label ends at the stage, because that is
   *  what it is about. */
  const stageStar = (): NamedEnemy | null => {
    const place = starPlace();
    return place == null
      ? null
      : {
          id: newEnemyId(),
          label: placeText().join(" · ") || t("common.stageHighest"),
          hidden: false,
          place,
          // The stage, not one of its waves.
          round: null,
          who: null,
          numbers: null,
        };
  };
  const stageStarEntry = stageStar();

  /**
   * Hand the caller this pick and let it close the dialog.
   *
   * ONE function for the footer button and the double-click shortcut: the
   * pick's payload is fiddly (a boss's tuning is not the wave's, the sheet
   * needs the champion's own rows) and two copies would drift.
   *
   * Takes the champion explicitly rather than reading `enemy`, because a
   * double-click applies the card it landed on — which is not necessarily the
   * one selected when the gesture started.
   */
  const applyPick = (pick: StageEnemy | null) => {
    // Every door — the button, a double-click, the row menu — waits for the
    // champions' sheets: `isBoss` reads them (see `basesReady`).
    if (region == null || chosenTier == null || (requireEnemy && !basesReady)) return;
    const rows = pick ? rowsFor(pick) : null;
    use?.apply({
      region: region.key,
      difficulty: chosenTier,
      stage: needsStage ? atStage : null,
      stageId: stageId ?? null,
      round: pick ? atRound : null,
      area: AREA_OF_REGION.get(region.key) ?? null,
      enemy: pick,
      boss: pick != null && isBoss(pick),
      // THE PICKED BODY's sheet, not the row's. A form card draws its own
      // numbers (`baseOf(id, form)`), and applying without the form handed
      // the caller the FIRST form's — the Lion card looked like a glass
      // cannon and applied the tank.
      sheet:
        pick == null || rows == null
          ? null
          : stageEnemySheet(
              baseOf(pick.heroTypeId, pick.form),
              pick,
              rows.stats,
              rows.scaled,
              rows.tuningUnknown,
            ),
      maxHpCap: pick == null ? null : (baseOf(pick.heroTypeId)?.maxHpCap ?? null),
      // Her level picks the band: a Nightmare Chimera (level 280) caps at
      // 180,000 where the Easy one (level 100) caps at 100,000.
      maxHpCapFlat:
        pick == null ? null : maxHpCapFlatAt(baseOf(pick.heroTypeId)?.maxHpCapFlat, pick.level),
      // WHERE that cap binds travels with it: the Chimera's clamps the initial
      // formula value, every other boss's the finished hit.
      maxHpCapFlatIsInitial:
        pick == null ? false : (baseOf(pick.heroTypeId)?.maxHpCapFlatIsInitial ?? false),
      // The picked champion's own level. A bare place (no champion) states
      // none, and the card then keeps the level it had.
      level: pick?.level ?? null,
    });
  };

  /**
   * Apply THE WHOLE STAGE — every champion on it, folded to the hardest value
   * per axis.
   *
   * Carries no `enemy`: there is no one champion this describes, and claiming
   * one would put a name on a sheet none of them has. The stage's own toughest
   * numbers ride `sheet`, which is what the caller fills its fields from.
   * `boss` is true when ANY champion on the stage is one — the boss-shaped
   * bonuses should count for a target that includes her.
   */
  const applyWholeStage = () => {
    // The fold reads every champion's sheet: a double-click or the row menu
    // before they land would send a softer stage than the one fought.
    if (region == null || chosenTier == null || !basesReady) return;
    const folded = wholeStage();
    use?.apply({
      region: region.key,
      difficulty: chosenTier,
      stage: needsStage ? atStage : null,
      stageId: stageId ?? null,
      // No single wave: the pick is the stage, so there is no round to name.
      round: null,
      area: AREA_OF_REGION.get(region.key) ?? null,
      enemy: null,
      boss: folded?.boss ?? false,
      sheet: folded?.sheet ?? null,
      // The stage's own hardest level, so a whole-stage pick re-aims the fight
      // as completely as a champion pick does. Without it the card kept
      // whatever level the PREVIOUS target had — a Nightmare Chimera scored at
      // an arena defender's 60.
      level: folded?.level ?? null,
      wholeStage: true,
      maxHpCap: folded?.maxHpCap ?? null,
      maxHpCapFlat: folded?.maxHpCapFlat ?? null,
      maxHpCapFlatIsInitial: folded?.maxHpCapFlatIsInitial ?? false,
    });
  };

  /** The whole stage's own row reads the same fold its apply sends. */
  const folded = wholeOffered ? wholeStage() : null;
  /** Champion types that stand in this wave TWICE (a body of one champion
   *  is not a second one): their slot number is what tells them apart. */
  const twins = new Set(
    roster
      .filter((e) => !e.form)
      .map((e) => e.heroTypeId)
      .filter((id, i, all) => all.indexOf(id) !== i),
  );
  /** Each row's slot number. A body of a champion who has several is the
   *  SAME slot as her first body, so the Chimera's four rows read "1". */
  let slotAt = 0;
  const slots = roster.map((e) => (e.form ? slotAt : ++slotAt));

  /** One line-up row: the star in its own cell, then the row's button over
   *  every other track (a CSS subgrid, so its cells sit on the header's
   *  columns). Double-click is "this one, done" —
   *  only where the caller wants a champion at all. */
  const stageRow = (row: {
    key: string;
    star: ReactNode;
    selected: boolean;
    onPick: () => void;
    onApply: () => void;
    cells: ReactNode;
    /** The whole stage casts nothing, so it has no skill line. */
    oneLine?: boolean;
    /** The row's name in its menu, and the menu itself: right-click and
     *  the Menu key open it. No ⋯ on a picker row. */
    title: string;
    onMenu: (at: MenuAt) => void;
  }) => (
    <Box
      key={row.key}
      data-stage-row=""
      {...rowMenuProps(row.title, row.onMenu)}
      sx={{
        ...STAGE_TABLE_GRID,
        gridTemplateRows: row.oneLine ? ONE_LINE : ROW_LINES,
        // Room for the portrait's stars under the rule above.
        pt: `${2 * STAGE_TABLE.lineTop}px`,
        // One rule between rows, so each champion reads as one block.
        borderTop: CONTROLS.hairline,
        borderColor: "divider",
      }}
    >
      <Box sx={{ gridRow: 1 }}>{row.star}</Box>
      <ToggleButton
        value={row.key}
        selected={row.selected}
        data-cursor={row.selected ? "true" : undefined}
        // Re-clicking the picked row does NOT clear it: something is always
        // picked, so the only move a second click could make is to nothing.
        onChange={row.onPick}
        onKeyDown={(e) => {
          if (!isMenuKey(e)) return;
          e.preventDefault();
          row.onMenu(menuUnder(e.currentTarget));
        }}
        onDoubleClick={
          requireEnemy && use
            ? () => {
                row.onPick();
                row.onApply();
              }
            : undefined
        }
        sx={{
          gridColumn: "2 / -1",
          gridRow: "1 / -1",
          display: "grid",
          gridTemplateColumns: "subgrid",
          gridTemplateRows: "subgrid",
          alignItems: "center",
          justifyContent: "stretch",
          textAlign: "left",
          height: "100%",
          p: 0,
          border: 0,
        }}
      >
        {row.cells}
      </ToggleButton>
    </Box>
  );

  /** A row's menu ("one row, one menu"): pick it, use it, star it — what
   *  its click, double-click and star do, in words. */
  const stageRowMenu = (open: { at: MenuAt; row: number | null }) => {
    const e = open.row == null ? null : (roster[open.row] ?? null);
    // A champion's row the wave no longer holds draws no menu: falling back
    // would offer the WHOLE STAGE's verbs under a menu opened on her.
    if (open.row != null && e == null) return null;
    const star = open.row == null || e == null ? stageStarEntry : starOf(e, open.row);
    const close = (f: () => void) => () => {
      setRowMenu(null);
      f();
    };
    const starred = star != null && isStarred(namedEnemyKey(star));
    return (
      <RowMenu
        at={open.at}
        onClose={() => setRowMenu(null)}
        heading={e == null ? t("common.stageHighest") : nameOf(e)}
        act={[
          // The Places page picks for nobody.
          ...(use
            ? [
                <MenuRow
                  key="pick"
                  icon={<MenuIcon of="pickEnemy" />}
                  label={t("stagePick.menuPick")}
                  onClick={close(() => setEnemyAt(open.row))}
                />,
              ]
            : []),
          ...(requireEnemy && use
            ? [
                <MenuRow
                  key="use"
                  icon={<MenuIcon of="useEnemy" />}
                  label={use.label}
                  // Dimmed with its reason, like the footer button it repeats.
                  disabled={!basesReady}
                  detail={basesReady ? undefined : t("stagePick.readingChampionStats")}
                  onClick={close(() => (e == null ? applyWholeStage() : applyPick(e)))}
                />,
              ]
            : []),
          ...(requireEnemy && star != null
            ? [
                <MenuRow
                  key="star"
                  icon={starred ? <MenuIcon of="unstar" /> : <MenuIcon of="star" />}
                  label={t(starred ? "stagePick.menuUnstar" : "stagePick.menuStar")}
                  onClick={close(() => toggleStar(star))}
                />,
              ]
            : []),
        ]}
      />
    );
  };

  const pickRegion = (key: string) => {
    setRegionKey(key);
    // All fall back to their strongest/highest/first default for the new place.
    setDifficulty(null);
    setStage(null);
    setRound(null);
    setEnemyAt(null);
    setVariantAt(null);
  };

  /** A place picked from the rail. While a search found it by a CHAMPION
   *  (its own name does not match), it opens where she first stands. */
  const pickPlace = (r: StageRegion) => {
    pickRegion(r.key);
    setAtList(false);
    if (needle === "" || fold(regionLabel(r)).includes(needle)) return;
    const hit = firstChampHit(r);
    if (hit == null) return;
    setDifficulty(hit.difficulty);
    setStage(hit.stage);
    setVariantAt(hit.variant);
    setRound(hit.round);
  };

  // The rail: each area's places in sight, as it draws them.
  const rail = (use ? STAGE_TREE : BROWSE_TREE).flatMap((area) => {
    // While searching, an area shows only its places that match —
    // all of them where the AREA's own name does — and stands open;
    // an area with none is left out.
    const areaHit = needle !== "" && fold(area.name).includes(needle);
    const places = (
      areaHit ? area.regions : area.regions.filter((r) => placeMatches(r, regionLabel(r)))
    ).filter(reachable);
    if ((needle !== "" || reach != null) && places.length === 0) return [];
    return [{ area, places, open: needle !== "" || openAreas.has(area.key) }];
  });
  const railPlaces = rail.flatMap((a) => (a.open ? a.places : []));
  const railKeys = useListKeys(
    railPlaces.map((r) => r.key),
    regionKey,
    (key) => pickPlace(railPlaces.find((r) => r.key === key)!),
  );
  // The champion rows: the whole stage (-1) first where it is offered.
  const rowKeys = useListKeys(
    [...(wholeOffered ? [-1] : []), ...roster.map((_, i) => i)],
    pickedAt ?? (wholeOffered ? -1 : null),
    (i) => setEnemyAt(i < 0 ? null : i),
  );

  /** Goes to the stage whose team selection is open in the game, or says why not. */
  const showGameStage = async () => {
    const id = await api.pickerStage().catch(() => null);
    const at = id == null ? null : stagePlaceOf(id);
    const to = at == null ? null : REGION_BY_KEY.get(at.regionKey);
    if (id == null || at == null || to == null) {
      setGameNote({ text: t("stagePick.inGameNone"), tone: "error" });
      return;
    }
    const listed = BROWSE_TREE.some((a) => a.key === to.area);
    if (!listed || at.stage > (reachOf(at.regionKey, at.difficulty) ?? Infinity)) {
      const place = stageIdLabel(t, id) ?? regionLabel(to);
      setGameNote({ text: t("stagePick.inGameNot", { place }), tone: "error" });
      return;
    }
    setGameNote(null);
    setQuery("");
    setOpenAreas((prev) => new Set(prev).add(to.area));
    pickRegion(at.regionKey);
    setAtList(false);
    setDifficulty(at.difficulty);
    // A clan boss's tier holds fights, every other place's a ladder.
    if (stageShape(to.area) === "clanBoss") setVariantAt(at.stage - 1);
    else setStage(at.stage);
  };

  const goButton = <GoThere place={starPlace()} name={placeText().join(" · ")} say={setGameNote} />;

  const goStage = (n: number) => {
    setStage(n);
    setRound(null);
    setEnemyAt(null);
  };

  /** One variant's button text: the affinity where that is what separates
   *  them, else its position the way the game numbers seasons. */
  const variantLabel = (v: Variant) =>
    axis.byAffinity ? (v.affinity ?? String(v.position)) : String(v.position);

  /** The place's name and what to pick there: its tier, fight and stage. */
  const pickers = region != null && (
    <>
      {/* The place's banner: its area's picture behind its name, at
          one height whether the picture has arrived or not. (Narrow, the
          name heads the pane's top row instead.) */}
      <Box
        sx={{
          position: "relative",
          display: narrow ? "none" : "flex",
          alignItems: "center",
          // A title line, its art behind it — never a band of its
          // own over one line of words.
          minHeight: 0,
          py: CONTROLS.gap.wrap,
        }}
      >
        <AreaArt area={region.area} opacity={CONTROLS.stageArt.banner} />
        <Typography variant="heading" sx={{ position: "relative" }}>
          {regionLabel(region)}
        </Typography>
      </Box>

      {tiers.length > 1 && (
        <FieldRow labelWidth={PICK_LABEL_W} label={t("stagePick.difficulty")}>
          <ValueRow
            bare
            label={t("stagePick.difficulty")}
            value={chosenTier}
            onChange={(v) => {
              setDifficulty(v);
              setStage(null);
              setRound(null);
              setEnemyAt(null);
              // A variant is a position inside the TIER, so it means
              // nothing once the tier moves.
              setVariantAt(null);
            }}
            options={tiers.map((tier) => ({ value: tier, label: tierLabel(tier) }))}
          />
        </FieldRow>
      )}

      {/* The second axis. One tier is several fights, and which one
          is as much a part of "what am I building against" as the
          difficulty — a Force lord and a Void lord are not the same
          target. Only asked where there is more than one. */}
      {variants.length > 1 && (
        <FieldRow
          labelWidth={PICK_LABEL_W}
          label={t(axis.label)}
          tip={t(axis.byAffinity ? "stagePick.axisAffinityTip" : "stagePick.axisRotationTip")}
        >
          <ValueRow
            bare
            label={t(axis.label)}
            value={String(atVariant)}
            onChange={(v) => pickVariant(Number(v))}
            options={variants.map((v, i) => ({
              value: String(i),
              label: (
                <>
                  {axis.byAffinity && v.affinity && <AffinityMark affinity={v.affinity} />}
                  {variantLabel(v)}
                </>
              ),
            }))}
          />
        </FieldRow>
      )}

      {/* THE ROGUELIKE AXIS. A Grim Forest zone is a map, not a
          ladder: the same 403 slots sit in the same places every
          rotation but their contents and the open path are re-rolled,
          so a stage NUMBER names nothing a player can find. What they
          can plan for is the kind of node — an ambush, a side boss, a
          mimic — so that is what the row offers, and the numbering
          below it is honest about being one of several of that kind
          rather than a position on a trail. */}
      {shape === "roguelike" && chosenTier != null && nodeGroups.length > 0 && (
        <>
          <FieldRow
            labelWidth={PICK_LABEL_W}
            label={t("stagePick.node")}
            tip={t("stagePick.nodeTip")}
          >
            <WrapRow>
              {nodeGroups.map((g) => (
                <ToggleButton
                  key={g.key}
                  value={g.key}
                  selected={atNodeGroup?.key === g.key}
                  onChange={() => goStage(g.positions[0] ?? 1)}
                >
                  {g.label}
                  {g.positions.length > 1 && ` ×${g.positions.length}`}
                </ToggleButton>
              ))}
            </WrapRow>
          </FieldRow>
          {atNodeGroup != null && atNodeGroup.positions.length > 1 && (
            <FieldRow
              labelWidth={PICK_LABEL_W}
              label={t("stagePick.whichOne")}
              tip={t("stagePick.whichOneTip")}
            >
              {/* Floored exactly like the slider beside it: the kind
                  falls back to the FIRST group when the stage sits in
                  none of them, and an unfloored index reads "0 of 12"
                  next to a slider already resting on 1. */}
              <Typography
                variant="body"
                sx={{
                  // The value takes its words' width; the slider
                  // takes the rest of the row.
                  width: "auto",
                  minWidth: STAGE_TABLE.valueMin,
                }}
              >
                {t("stagePick.nOfMany", {
                  n: nodeOrdinal,
                  total: atNodeGroup.positions.length,
                })}
              </Typography>
              <Slider
                value={nodeOrdinal}
                min={1}
                max={atNodeGroup.positions.length}
                step={1}
                {...manualMark("stagePick.whichOne")}
                {...ladderSlider(atNodeGroup.positions.length)}
                valueLabelDisplay="auto"
                onChange={(_, v) =>
                  goStage(atNodeGroup.positions[Number(v) - 1] ?? atNodeGroup.positions[0] ?? 1)
                }
              />
            </FieldRow>
          )}
        </>
      )}

      {needsStage && shape !== "roguelike" && chosenTier != null && (
        <>
          {/* A place with a SINGLE stage has nothing to slide
              — the region's own name already says
              which fight this is. */}
          {floors > 1 && (
            <FieldRow
              labelWidth={PICK_LABEL_W}
              label={t(shape === "tower" ? "stagePick.floor" : "stagePick.stage")}
            >
              <Typography variant="body" sx={{ width: CONTROLS.slots.optimizerPreset }}>
                {/* A WHOLE reading per case: the boss tick is not a
                    suffix a translator can be handed separately. */}
                {ladder.secret.includes(atStage ?? 0)
                  ? t("stagePick.secretRoomN", {
                      n: ladder.secret.indexOf(atStage ?? 0) + 1,
                    })
                  : marksBosses && ladder.boss.includes(atStage ?? 0)
                    ? t("stagePick.stageNumberBoss", { n: atStage ?? 0 })
                    : (stageName(regionKey, atStage) ?? String(atStage))}
              </Typography>
              <Slider
                value={Math.min(atStage ?? 1, floors)}
                min={1}
                max={floors}
                step={1}
                // Boss stages get a tick, so the ladder shows its own
                // shape — every 10th floor of the Doom Tower, the 7th
                // of a campaign chapter.
                {...manualMark("stagePick.stage")}
                {...ladderSlider(floors, marksBosses ? ladder.boss.filter((n) => n <= floors) : [])}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => stageName(regionKey, v) ?? v}
                onChange={(_, v) => goStage(Number(v))}
              />
            </FieldRow>
          )}
          {ladder.secret.length > 0 && (
            <FieldRow
              labelWidth={PICK_LABEL_W}
              label={t("stagePick.secretRoom")}
              tip={t("stagePick.secretRoomTip")}
            >
              <WrapRow>
                {ladder.secret.map((n, i) => (
                  <ToggleButton
                    key={n}
                    value={n}
                    selected={atStage === n}
                    onChange={() => goStage(atStage === n ? (topStage ?? 1) : n)}
                  >
                    {i + 1}
                  </ToggleButton>
                ))}
              </WrapRow>
            </FieldRow>
          )}
        </>
      )}
    </>
  );

  /* Who you actually meet. Names come from the hero corpus the
     app already carries; levels and ranks are the stage's own.
     OUTSIDE the stage block on purpose: a clan boss has no
     ladder, but it still has a boss, and hiding it left
     Chimera's list empty. */
  const fielded = chosenTier != null && (
    <Stack>
      {/* Waves are separate fights with their own line-ups and
          their own tuning, so which one you are looking at is a
          real choice. Tabs, drawn even for a stage of one wave:
          a strip that came and went with the stage moved the
          table under it. */}
      {rounds.length > 0 ? (
        <ViewTabs
          value={String(atRound)}
          onChange={(v) => {
            setRound(Number(v));
            setEnemyAt(null);
          }}
          ariaLabel={t("stagePick.round")}
          // Each round wears its own faces: which round holds
          // the boss is read off the tab, not found by clicking
          // through them.
          tabs={rounds.map((r) => ({
            value: String(r),
            label: t("stagePick.roundN", { n: r }),
            mark: (() => {
              const wave = everyone.filter((e) => e.round === r);
              return (
                <FaceStrip
                  champs={wave.map((e) => ({
                    typeId: e.heroTypeId,
                    name: nameOf(e),
                  }))}
                  // Small faces — the rows under the strip show
                  // them whole, and every round's tab fits beside the rest.
                  size={CONTROLS.avatar.battleTurn}
                  menu={false}
                  // A face's hover is her card AS THIS STAGE
                  // FIELDS HER — its level, tuning and leader's
                  // aura, not her bare
                  // type.
                  sourceOf={(c, i) =>
                    stageId == null || region == null || wave[i] == null
                      ? { k: "kind", typeId: c.typeId }
                      : { k: "place", stageId, region: region.key, enemy: wave[i] }
                  }
                />
              );
            })(),
          }))}
        />
      ) : (
        // The strip's room, held while the line-up loads — a
        // stand-in tab would answer a click with nothing and
        // then lose to the real default when the rounds land.
        <Box
          sx={{
            height: CONTROLS.tabHeight,
            borderBottom: CONTROLS.hairline,
            borderColor: "divider",
          }}
        />
      )}
      {/* The sheets decide the rows: a champion with several
          bodies gains a row per body, and a stage of one such
          champion gains the whole-stage row (`wholeOffered`).
          Drawn before they land, the table grew under the
          pointer and the default pick moved with it. */}
      {stageChampions == null || !basesReady ? (
        <Typography variant="hint">…</Typography>
      ) : roster.length === 0 ? (
        <Typography variant="hint">{t("stagePick.noChampionsListed")}</Typography>
      ) : (
        <Box {...rowKeys} ref={statBox} sx={{ ...PANE_SX_CURSOR, ...statPages.sx }}>
          <StageTableHeader />
          {wholeOffered &&
            stageRow({
              key: "whole",
              title: t("common.stageHighest"),
              onMenu: (at) => setRowMenu({ at, row: null }),
              oneLine: true,
              star:
                stageStarEntry == null ? null : (
                  <FavoriteStar
                    wholeStage
                    on={isStarred(namedEnemyKey(stageStarEntry))}
                    onToggle={() => toggleStar(stageStarEntry)}
                  />
                ),
              selected: wholePicked,
              onPick: () => setEnemyAt(null),
              onApply: applyWholeStage,
              cells: (
                <>
                  <span />
                  <Box
                    sx={{
                      width: CONTROLS.avatar.table,
                      height: CONTROLS.avatar.table,
                      display: "grid",
                      placeItems: "center",
                      border: CONTROLS.hairline,
                      borderColor: "divider",
                      // Names hidden (`statPagesOf`), its short
                      // name under the glyph — the row's only words then.
                      ...(statPages.bare && { alignContent: "center", rowGap: 0 }),
                    }}
                  >
                    <GroupsRounded fontSize="small" />
                    {statPages.bare && (
                      <Typography
                        variant="tint"
                        aria-hidden
                        sx={{ color: GOLD_TITLE, lineHeight: CONTROLS.stageTable.shortLine }}
                      >
                        {t("common.stageHighestShort")}
                      </Typography>
                    )}
                  </Box>
                  <StageRowIdentity
                    name={t("common.stageHighest")}
                    // The table waits for the sheets, so
                    // the fold is always ready here.
                    detail={t("common.stageHighestLead")}
                    detailLines={2}
                    // The skin's title gold: every row's
                    // maximum, not a champion.
                    tone={GOLD_TITLE}
                  />
                  <StageRowStats
                    sheet={folded?.sheet ?? []}
                    stats={NO_SHIFTS}
                    scaled={NO_SHIFTS}
                    tuningUnknown={false}
                    tone={GOLD_TITLE}
                  />
                </>
              ),
            })}
          {roster.map((e, i) => {
            const star = starOf(e, i);
            return stageRow({
              key: `${e.heroTypeId}-${i}`,
              title: nameOf(e),
              onMenu: (at) => setRowMenu({ at, row: i }),
              // Only where a fight can BE starred: a caller
              // that wants a bare place offers none.
              star:
                requireEnemy && star != null ? (
                  <FavoriteStar
                    on={isStarred(namedEnemyKey(star))}
                    onToggle={() => toggleStar(star)}
                  />
                ) : null,
              selected: pickedAt === i,
              onPick: () => setEnemyAt(i),
              onApply: () => applyPick(e),
              cells: (
                <StageRowChampion
                  slot={slots[i] ?? i + 1}
                  twin={twins.has(e.heroTypeId)}
                  enemy={e}
                  hero={heroOf?.(e.heroTypeId)}
                  base={baseOf(e.heroTypeId, e.form)}
                  boss={isBoss(e)}
                  pooled={poolIds.has(e.heroTypeId)}
                  spawned={spawnedIds.has(e.heroTypeId)}
                  // The game's own name for the body (SSOT).
                  // Every body is named or none is: the FIRST
                  // row is a body too (the Chimera's Ultimate).
                  bodyName={
                    formsOf(e.heroTypeId) === 0
                      ? null
                      : (gameSurface.battle.skillKit.chimeraFormNames[e.form ?? 0] ?? null)
                  }
                  formAffinity={
                    e.form == null
                      ? null
                      : (sheetOf(e.heroTypeId)?.forms?.[e.form - 1]?.affinity ?? null)
                  }
                  {...rowsFor(e)}
                />
              ),
            });
          })}
          {rowMenu != null && stageRowMenu(rowMenu)}
        </Box>
      )}
    </Stack>
  );

  if (example)
    return (
      <Stack spacing={CONTROLS.gap.toolbar}>
        {pickers}
        {example === "fight" && fielded}
      </Stack>
    );

  const actions = (
    <>
      <Explainer tip={t("stagePick.inGameTip")}>
        <Button onClick={() => void showGameStage()}>{t("stagePick.inGame")}</Button>
      </Explainer>
      {/* The page has no footer to hold it. */}
      {!use && goButton}
    </>
  );
  const body = (
    <>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.toolbar,
          // Narrow, the list's search takes its own line.
          ...(narrow && { flexWrap: "wrap" }),
        }}
      >
        {/* A place opened full width goes back to the list from
            here — the row its search held. */}
        {narrow && !listPane && (
          <BackButton label={t("stagePick.allPlaces")} onClick={() => setAtList(true)} />
        )}
        {narrow && !listPane && (
          <TruncatedText
            variant="heading"
            sx={{ flex: 1, minWidth: 0 }}
            text={region ? regionLabel(region) : ""}
          />
        )}
        {narrow && !listPane && region != null && (
          <Button
            onClick={() => setPickSheet(true)}
            endIcon={<ArrowDropDownRounded />}
            sx={{ flexShrink: 0 }}
          >
            {[
              tiers.length > 1 && chosenTier != null ? tierLabel(chosenTier) : null,
              needsStage && floors > 1 && atStage != null ? String(atStage) : null,
            ]
              .filter(Boolean)
              .join(" · ") || t("stagePick.title")}
          </Button>
        )}
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            ...(narrow && { flex: "1 1 100%", ...(!listPane && { display: "none" }) }),
          }}
          {...manualMark("stagePick.searchPlaceholder")}
        >
          <SearchField
            placeholder={t("stagePick.searchPlaceholder")}
            value={query}
            onChange={setQuery}
            fullWidth
          />
        </Box>
        {!(narrow && !listPane) && actions}
      </Stack>
      {/* Narrow, what to pick at the place (its tier, its stage)
          and what to do there stand in a sheet; the row above says what is
          picked. */}
      {narrow && (
        <Sheet
          anchor="bottom"
          open={pickSheet && !listPane}
          onClose={() => setPickSheet(false)}
          heading={region ? regionLabel(region) : t("stagePick.title")}
        >
          <Stack spacing={CONTROLS.gap.toolbar} sx={{ "& > *": { flexShrink: 0 } }}>
            {pickers}
            <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}>
              {actions}
            </Stack>
          </Stack>
        </Sheet>
      )}
      {gameNote && <FloatingNote {...gameNote} />}
      {/* The BODY is sized by the WINDOW, never by what it holds, and each
          pane scrolls inside it: moving from a wave
          of one champion to a wave of five used to resize the dialog under
          the cursor, so the place you were clicking moved. Nothing inside may
          size the dialog — the two panes own their own overflow. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: narrow
            ? "minmax(0, 1fr)"
            : `${CONTROLS.slots.optimizerChampion}px minmax(0, 1fr)`,
          gap: CONTROLS.gap.section,
          pt: CONTROLS.dialog.bodyTop,
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          // Narrow, ONE scroll — the place's pane grows with its
          // line-up instead of scrolling inside the page.
          ...(narrow && !listPane && { overflow: "auto", alignContent: "start" }),
        }}
      >
        {/* The rail is a LIST OF PLACES, and the game has 14 areas of them —
              73 regions end to end, which is a scroll with no shape. So the
              areas collapse, and only the one you are in is open:
              opening the picker on a stored Dragon's Lair pick
              shows Dungeons expanded and everything else folded away. */}
        <Stack
          {...railKeys}
          spacing={CONTROLS.gap.wrap}
          sx={{
            ...FILL_HEIGHT,
            overflow: "auto",
            ...PANE_SX_CURSOR,
            ...(!listPane && { display: "none" }),
          }}
        >
          {rail.map(({ area, places, open }) => {
            return (
              <Box key={area.key}>
                {/* The area's own picture behind its header. */}
                <Box sx={{ position: "relative" }}>
                  <AreaArt area={area.key} opacity={CONTROLS.stageArt.rail} />
                  <Box sx={{ position: "relative" }}>
                    <DisclosureTitle
                      label={area.name}
                      open={open}
                      count={places.length}
                      // While searching, the area stands open anyway, so its
                      // header takes its first match instead.
                      onToggle={(all) =>
                        needle !== "" && places[0] != null
                          ? pickPlace(places[0])
                          : toggleArea(area.key, all)
                      }
                    />
                  </Box>
                </Box>
                {/* A RAIL of places, not a column of framed buttons:
                    73 frames made the list read as a
                    form. The app's own rail row, lit where it is picked. */}
                {open && (
                  <Box sx={{ mt: CONTROLS.gap.wrap }}>
                    {places.map((r) => (
                      // The keys' cursor (`useListKeys`): the app's rail
                      // rows carry none, the page nav would answer too.
                      <Box key={r.key} data-cursor={r.key === regionKey ? "true" : undefined}>
                        <NavRow
                          label={regionLabel(r)}
                          selected={r.key === regionKey}
                          onClick={() => pickPlace(r)}
                        />
                      </Box>
                    ))}
                  </Box>
                )}
              </Box>
            );
          })}
        </Stack>

        <Box
          sx={{
            ...FRAMED_SCROLL_HOST,
            ...FILL_HEIGHT,
            ...(!placePane && { display: "none" }),
            // No place picked yet — the frame holds its one line,
            // never a window-tall empty card.
            ...(region == null && { height: "auto", alignSelf: "flex-start" }),
            ...(narrow && {
              display: placePane ? "flex" : "none",
              flexDirection: "column",
              height: "auto",
              overflow: "visible",
            }),
          }}
        >
          <Stack
            spacing={CONTROLS.gap.toolbar}
            // `scrollbarGutter: stable`: stages field
            // anything from one champion to a dozen, so sliding between them
            // adds and removes the vertical scrollbar — and the pane's width
            // jumped by its thickness each time, moving the SLIDER under the
            // cursor mid-drag. Reserving the gutter keeps one width whether
            // the pane scrolls or not.
            // A row never shrinks below its content: the pane is a column of
            // fixed height, so a long champion list squeezed every row, and a
            // node row wrapped onto two lines lay under "Which one".
            // The pane scrolls instead.
            sx={{
              ...SCROLL_PANE,
              scrollbarGutter: "stable",
              // A phone's scrollbar lies over
              // the pane and takes no width, so there is nothing to reserve.
              // Nor a sideways scroll: a tap target's reach past the last
              // column (`CONTROLS.layout.touch`) draws nothing.
              [`html[${TOUCH_ATTR}] &`]: { scrollbarGutter: "auto", overflowX: "hidden" },
              ...(narrow && { overflow: "visible", flex: "0 0 auto" }),
              p: CONTROLS.pad.box,
              "& > *": { flexShrink: 0 },
            }}
          >
            {region == null ? (
              <Typography variant="hint">{t("stagePick.pickAPlace")}</Typography>
            ) : (
              <>
                {!narrow && pickers}
                {fielded}
              </>
            )}
          </Stack>
        </Box>
      </Box>
    </>
  );

  if (!use)
    return <Box sx={{ ...FILL_HEIGHT, display: "flex", flexDirection: "column" }}>{body}</Box>;

  return (
    <AppDialog
      open
      onClose={use.close}
      // `wide`: the line-up is a TABLE of fixed tracks — three skill tracks
      // and eight stat columns beside a name that still needs room.
      size="wide"
      title={t("stagePick.title")}
      // The footer states what is picked so far — the one fact the two panes
      // above never show together.
      footerHint={
        region == null
          ? t("stagePick.nothingPicked")
          : [...placeText(), wholePicked ? t("common.stageHighest") : enemy ? nameOf(enemy) : null]
              .filter(Boolean)
              .join(" · ")
      }
      /* Starring the STAGE re-applies the whole stage.
         Where the line-up offers that row its star is the row's own; the
         footer keeps it only where there is no such row (a bare place, a
         stage of one champion), so every place can still be starred. */
      footerControl={
        stageStarEntry != null && !wholeOffered ? (
          <FavoriteStar
            wholeStage
            on={isStarred(namedEnemyKey(stageStarEntry))}
            onToggle={() => toggleStar(stageStarEntry)}
          />
        ) : undefined
      }
      /* A caller that scores against a CHAMPION cannot take a bare place:
the reason rides the hover the disabled
         button itself would swallow.

         A `stage` caller takes the whole stage unless a champion was CHOSEN —
         `enemyAt`, the user's own click, never the roster's default first
         card, which is a display convenience and not a choice. And not before
         the line-up has LOADED: a `stage` caller's apply folds whoever is on
         the stage, and with the book still in flight it would take the bare
         place and fill nothing. */
      secondaryActions={goButton}
      // The caller's own verb, whichever row is picked: the footer hint says
      // what that row is.
      action={{
        label: use.label,
        disabled:
          !ready ||
          (requireEnemy && !basesReady) ||
          (aim === "champion" && enemy == null && !wholePicked) ||
          (aim === "stage" && stageChampions == null),
        disabledReason:
          aim === "champion" && enemy == null && !wholePicked
            ? t("stagePick.pickAChampionFirst")
            : aim === "stage" && stageChampions == null
              ? t("stagePick.readingStageChampions")
              : requireEnemy && !basesReady
                ? t("stagePick.readingChampionStats")
                : undefined,
        onClick: () => (wholePicked ? applyWholeStage() : applyPick(enemy)),
      }}
      // As tall as the window: a big screen shows the
      // whole rail and line-up, a small one scrolls each pane inside.
      tall
      bodySx={{ overflow: "hidden", display: "flex", flexDirection: "column" }}
    >
      {body}
    </AppDialog>
  );
}
