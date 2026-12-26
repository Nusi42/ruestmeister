// THE champion card — one renderer for the battle board AND the video frames
// (the video rasterizes this exact component, so the two can never drift).
// Fixed row structure (identity / HP+eHP+TM / effects / the kit / the granted
// skills / the number grid): identical whatever the unit's state, so nothing shifts when
// values change. Everything the game holds about the unit is on the card,
// always; every icon hovers to the same plate it
// has elsewhere.

import { fixed, grouped } from "./i18n/locale";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import HealthAndSafetyRounded from "@mui/icons-material/HealthAndSafetyRounded";
import HourglassBottomRounded from "@mui/icons-material/HourglassBottomRounded";
import PushPinRounded from "@mui/icons-material/PushPinRounded";
import SpeedRounded from "@mui/icons-material/SpeedRounded";
import gameSurface from "./gameSurface";
import { Fragment, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { kitSlotLabel } from "./fightHistory";
import type {
  BattleEffect,
  BattleSkill,
  BattleUnit,
  HistoryEntry,
  GrownStat,
  LostStat,
  SkillCounter,
  SkillText,
} from "./api";
import { GameIcon } from "./icons";
import {
  CONTROLS,
  EFFECT_CATEGORY_COLOR,
  FONTS,
  ON_ART,
  PROTECTED_EFFECT_COLOR,
  STAT_COLOR_BY_NAME,
  NO_VALUE,
  TABULAR,
} from "./theme";
import { useBoxWidth } from "./responsive";
import {
  cssTransition,
  POP_ANIMATION,
  POP_KEYFRAMES,
  REDUCED_MOTION,
  TRACKS,
  type CardMotion,
} from "./motion";
import {
  baseMaxHp,
  destroyedHp,
  displayStats,
  effectiveMaxHp,
  ehp,
  fmtNum,
  fmtStat,
  grantedSkills,
  isBlessingGrantSkill,
  isMasterySkill,
  isPlaceholderSkillName,
  isRelicGrantSkill,
  kitBadges,
  shieldParts,
  skillDescription,
  skillName,
  shieldTotal,
  shortName,
  tmPercent,
  STAT_SHORT,
} from "./stats";
import { computedStates, isDead, type StateContext } from "./states";
import {
  Explainer,
  ItemDetail,
  GrowOnly,
  IconLabel,
  IconLabelPlate,
  markName,
  MeasuredHover,
  nameMarks,
  StatName,
  useCutText,
  SetIcon,
} from "./components";
import { EFFECT_DESCRIPTIONS } from "./effectDescriptions";
import { tNodes, useT, type TranslateFn } from "./i18n";
import { isHiddenHelper, skillTextOf } from "./kits";
import {
  effectCategory,
  effectIconId,
  effectLabel,
  PROTECTED_FULLY,
  statDebuffFamily,
} from "./plans";
import {
  BlessingIcon,
  ChampIdentityIcons,
  gameRichText,
  GemstoneIcon,
  RelicIcon,
} from "./champIdentity";
import { MoveDetail, unitKey, type Totals } from "./moveList";
import type { BattleGear } from "./battleBuild";
import { STONE_BY_SKILL, type StoneInfo } from "./relics";
import { SetsCell } from "./optimizer/gearDetail";
import { MasteriesBadge } from "./optimizer/masteryTree";
import {
  blessingInfo,
  ENGINE_STAT_FIELDS,
  MASTERY_BY_ID,
  RELIC_BY_SKILL,
  relicInfo,
  setName,
  SETS_BY_SKILL,
  STAT_ORDER,
  wornOfBattle,
} from "./optimizer/model";
import { ChampFace, LeadFlag } from "./champFaceParts";
import { ChampName, type ArtFace } from "./rosterPicker";
import type { FaceSource } from "./faceCard";

const CATEGORIES = gameSurface.battle.effectCategories;
const ROLES = gameSurface.battle.statRoles;

/**
 * Quantizes a bar percentage before it reaches an `sx` template.
 *
 * MUI turns every distinct `sx` object into an emotion CSS CLASS and inserts
 * it into the document's stylesheet — where it stays for the life of the
 * page. A raw HP fraction is a float (`73.42857142857143%`), so an unrounded
 * width made every damage tick mint a class that could never be reused or
 * collected. On the battle board that is four bars × ten champions, refreshed
 * by a 1 Hz poll for as long as a fight runs: the renderer was measured
 * growing ~2.2 GB/MINUTE and reached 10 GB before it was stopped, which is
 * the `Out of Memory` a user hit on that screen.
 *
 * One decimal is finer than a pixel on any bar this app draws — a 200 px
 * track moves 0.2 px per step — so nothing looks different; it just bounds
 * the class count at ~1000 per bar instead of unbounded. Round at the SOURCE
 * rather than per call site so a new bar cannot reintroduce the leak.
 */
function barPct(value: number): number {
  return Math.round(value * 10) / 10;
}

/** [`barPct`]'s sibling for 0–1 quantities (scale, opacity), where a tenth
 *  would be visible: two decimals is 100 steps across the range, finer than
 *  the eye follows on a 24 px chip and still a bounded set of classes. */
function unitPct(value: number): number {
  return Math.round(value * 100) / 100;
}

/** A unit's stats as the card shows them (`STAT_ORDER`), by engine field. */
const STAT_FIELDS = STAT_ORDER.map((axis) => ENGINE_STAT_FIELDS[axis]!);

function effectBorder(e: BattleEffect): string {
  if (e.protection) return PROTECTED_EFFECT_COLOR;
  return e.category === CATEGORIES.buff
    ? "success.main"
    : e.category === CATEGORIES.debuff
      ? "error.main"
      : "info.main";
}

export function EffectIcon({
  effect,
  size = 16,
  showTurns = false,
  glow = 0,
  animate = false,
  enterT,
  producer,
}: {
  effect: BattleEffect;
  size?: number;
  showTurns?: boolean;
  /** Who placed it and with what, when the board can say. */
  producer?: { name: string; typeId: number; skill: string | null } | null;
  /** Highlight strength 0..1: effect appeared this turn (video). */
  glow?: number;
  /** Live board: pop on mount, tick the turn badge on change. */
  animate?: boolean;
  /** Video sub-frame: eased enter progress for NEW chips (overrides pop). */
  enterT?: number;
}) {
  // Quantized for the same reason the bars are (see `barPct`): this one is
  // driven by the video renderer's per-FRAME clock, so an unrounded scale
  // would mint an emotion class on every frame of every export.
  const t = useT();
  const enter =
    enterT !== undefined
      ? {
          transform: `scale(${unitPct(0.5 + 0.5 * enterT)})`,
          opacity: unitPct(0.25 + 0.75 * enterT),
        }
      : undefined;
  // Counter-based buffs (On Guard, Bone Shield, hit shields) show a STACK
  // count in game — their turn_left is −1 (permanent) and the number that
  // matters is the counter, decremented by the effect's own trigger.
  const badge = effect.counter ?? effect.turn_left;
  // One WHOLE key per shape: "left" tacked onto a slash-pair is not a
  // sentence a translator can move, and the turn badge is its own unit.
  const badgeTitle =
    effect.counter !== null
      ? effect.initial_counter
        ? t("card.stacksOfLeft", { n: effect.counter, of: effect.initial_counter })
        : t("card.stacksLeft", { n: effect.counter })
      : turnsLeft(effect.turn_left);
  // The icon-label hover voice — `bare` so the anchor stays the positioned
  // Box with no wrapper span, which the board/video layout contract needs.
  return (
    <IconLabel
      bare
      label={
        /* The tiered name ("Decrease DEF 60%") when the catalogue knows
               the type id; the game's own label otherwise. */
        effect.kind ? effectLabel(effect.kind, effect.type_id) : (effect.name ?? effect.type_id)
      }
      detail={
        <>
          <Box component="span" sx={{ display: "block" }}>
            {badgeTitle}
            {effect.shield_value
              ? ` · ${t("card.shieldAmount", {
                  shield: grouped(Math.round(effect.shield_value)),
                })}`
              : null}
          </Box>
          {producer && (
            <Box component="span" sx={{ display: "block" }}>
              {/* Who placed it: her face and name, the skill in the name look. */}
              {producer.skill
                ? tNodes(
                    t,
                    "card.effectPlacedBySkill",
                    {},
                    {
                      who: <ChampName face={producer} />,
                      skill: nameMarks(markName(producer.skill)),
                    },
                  )
                : tNodes(t, "card.effectPlacedBy", {}, { who: <ChampName face={producer} /> })}
            </Box>
          )}
          {effect.protection && (
            <Box component="span" sx={{ display: "block" }}>
              {t(
                effect.protection.mode === PROTECTED_FULLY
                  ? "card.effectProtectedFully"
                  : "card.effectProtectedFromEnemies",
              )}
            </Box>
          )}
          {effect.protection && effect.protection.chance !== null && (
            <Box component="span" sx={{ display: "block" }}>
              {t("card.effectProtectedChance", {
                pct: Math.round(effect.protection.chance * 100),
              })}
            </Box>
          )}
          {effect.kind && EFFECT_DESCRIPTIONS[effect.kind] && (
            <Box component="span" sx={{ display: "block" }}>
              {t(EFFECT_DESCRIPTIONS[effect.kind])}
            </Box>
          )}
        </>
      }
    >
      <Box
        sx={{
          position: "relative",
          lineHeight: 0,
          flexShrink: 0,
          ...(animate
            ? {
                ...POP_KEYFRAMES,
                animation: POP_ANIMATION,
                [REDUCED_MOTION]: { animation: "none" },
              }
            : {}),
          ...(enter ?? {}),
        }}
      >
        <Box
          data-effect-frame=""
          sx={{
            border: 1.5,
            borderColor: effectBorder(effect),
            // Square with a small radius, like the skill tiles — the circle
            // made buffs read as a different species of icon.
            borderRadius: 4,
            p: "1px",
            lineHeight: 0,
            boxShadow:
              glow > 0
                ? `0 0 0 2.5px color-mix(in srgb, var(--mui-palette-primary-main) ${Math.round(glow * 100)}%, transparent), 0 0 10px 3px color-mix(in srgb, var(--mui-palette-primary-main) ${Math.round(glow * 100)}%, transparent)`
                : undefined,
          }}
        >
          <GameIcon
            kind="effect"
            // The SPRITE name, not the family: `IncreaseAttack25` names no art,
            // `StatusIncreaseAttack` is the art. Older recordings carry no
            // `icon`, so they keep asking the way they always did.
            id={effect.icon ?? effect.kind ?? effect.type_id}
            size={size}
            fallback={(effect.name ?? "?").slice(0, 1)}
          />
        </Box>
        {showTurns && badge > 0 && (
          <Typography
            key={animate ? badge : undefined}
            sx={{
              position: "absolute",
              top: -6,
              right: -5,
              fontSize: 9.5,
              fontWeight: 800,
              color: "warning.contrastText",
              bgcolor: "warning.main",
              borderRadius: 0.75,
              px: 0.3,
              minWidth: 11,
              textAlign: "center",
              lineHeight: "12px",
              ...TABULAR,
              ...(animate
                ? {
                    ...POP_KEYFRAMES,
                    animation: POP_ANIMATION,
                    [REDUCED_MOTION]: { animation: "none" },
                  }
                : {}),
              // Stack counters read as a count, not a timer — distinguish them.
              ...(effect.counter !== null
                ? { bgcolor: "info.main", color: "info.contrastText" }
                : {}),
            }}
          >
            {badge}
          </Typography>
        )}
      </Box>
    </IconLabel>
  );
}

/** HP on `unit`'s card: points, or a share of her max HP where the game shows
 *  no more (`BattleUnit.shares`). */
const hpText = (t: TranslateFn, unit: BattleUnit, n: number): string =>
  unit.shares ? t("optimizer.percent", { n: Math.round(n) }) : fmtNum(Math.round(n));

/** HP bar with appended shield segment(s) and a destroyed-max-HP segment
 *  pinned to the right end; hover shows current / effective max (+destroyed).
 *  The track is the LIVE Health stat, so Increase-Max-HP buffs lengthen it;
 *  the destroyed segment is the ceiling Destroy-Max-HP has eaten (shrinks
 *  again on Restore-Destroyed-HP). Live board: the fill width TRANSITIONS
 *  (cards stay mounted, the browser slides it). Video: `visual` carries the
 *  interpolated fractions instead. */
export function HpBar({
  unit,
  visual,
}: {
  unit: BattleUnit;
  visual?: { hpFrac?: number; shieldFrac?: number; destroyedFrac?: number };
}) {
  const t = useT();
  const base = baseMaxHp(unit);
  const effMax = effectiveMaxHp(unit);
  const destroyed = destroyedHp(unit);
  const shields = shieldTotal(unit);
  const parts = shieldParts(unit);
  const said = (n: number) => hpText(t, unit, n);
  const hpPct = barPct(
    visual?.hpFrac !== undefined
      ? Math.max(0, Math.min(100, visual.hpFrac * 100))
      : Math.max(0, Math.min(100, (unit.hp / base) * 100)),
  );
  const destroyedPct = barPct(
    Math.min(
      100 - hpPct,
      visual?.destroyedFrac !== undefined
        ? Math.max(0, visual.destroyedFrac * 100)
        : (destroyed / base) * 100,
    ),
  );
  // Total shield width, then split across the individual shields in
  // proportion — a champ can hold several at once and each keeps its own
  // segment, so you see both the total buffer and how it's made up.
  const shieldPct = barPct(
    visual?.shieldFrac !== undefined
      ? Math.min(100 - hpPct - destroyedPct, Math.max(0, visual.shieldFrac * 100))
      : Math.min(100 - hpPct - destroyedPct, (shields / base) * 100),
  );
  // Danger color follows the USABLE ceiling — full-at-destroyed-max is green.
  const usablePct = (hpPct / Math.max(1, 100 - destroyedPct)) * 100;
  const hpColor = usablePct > 50 ? "success.main" : usablePct > 20 ? "warning.main" : "error.main";
  const slide = {
    transition: cssTransition("width", TRACKS.hp),
    [REDUCED_MOTION]: { transition: "none" },
  };
  // Alternating tints keep adjacent shields distinguishable at 4px tall.
  const shieldTint = ["info.main", "info.light", "secondary.light"];
  return (
    <Explainer
      bare
      tip={
        <>
          {unit.shares
            ? t("card.hpShare", { hp: said(unit.hp) })
            : t("card.hpOf", { hp: said(unit.hp), max: said(effMax) })}
          {destroyed > 0 && (
            <Box component="span" sx={{ display: "block" }}>
              {t("card.maxHpDestroyed", { n: said(destroyed) })}
            </Box>
          )}
          {parts.map((p, i) => (
            // Two shields may share a name: the key is the place, not it.
            <Box key={i} component="span" sx={{ display: "block" }}>
              {p.turns > 0
                ? t("card.shieldPartTurns", {
                    n: said(p.value),
                    what: p.label,
                    turns: p.turns,
                  })
                : t("card.shieldPart", { n: said(p.value), what: p.label })}
            </Box>
          ))}
        </>
      }
    >
      <Box
        sx={{
          flex: 1,
          height: 4,
          borderRadius: 1,
          bgcolor: "action.hover",
          display: "flex",
          overflow: "hidden",
        }}
      >
        <Box sx={{ width: `${hpPct}%`, bgcolor: hpColor, ...slide }} />
        {shieldPct > 0 &&
          (parts.length > 1 && shields > 0 ? (
            parts.map((p, i) => (
              <Box
                key={i}
                sx={{
                  width: `${barPct(shieldPct * (p.value / shields))}%`,
                  bgcolor: shieldTint[i % shieldTint.length],
                  ml: "1px",
                  ...slide,
                }}
              />
            ))
          ) : (
            <Box sx={{ width: `${shieldPct}%`, bgcolor: "info.main", ml: "1px", ...slide }} />
          ))}
        {destroyedPct > 0 && (
          <Box
            sx={{
              width: `${destroyedPct}%`,
              // Pinned to the track's right end — destruction eats the ceiling
              // from the top down, not the fill from the left.
              ml: "auto",
              bgcolor: "error.dark",
              opacity: 0.55,
              ...slide,
            }}
          />
        )}
      </Box>
    </Explainer>
  );
}

/** The ONE skill plate: name, cooldown state, the corpus description. The
 *  board's kit row, the passive row and the plan palette all say a skill the
 *  same way. */
export function SkillPlate({
  skill,
  text,
  source,
  live = true,
  passive = false,
  counters,
  countedBy,
  slot,
}: {
  skill: BattleSkill;
  /** Its place in the kit ("A1"), read before the name as the kit lists do. */
  slot?: string;
  text?: Pick<SkillText, "name" | "description"> | null;
  /** Where a granted skill comes from (mastery, relic, …). */
  source?: string;
  /** Its counters on the card's unit, said under the skill's facts. */
  counters?: SkillCounter[];
  /** Whose skill keeps them, when it is not the card's unit's own. */
  countedBy?: ArtFace;
  /** The skill belongs to a FIGHT — its cooldown and blocked flag are the
   *  live ones, so the plate reports them. False for a kit read out of the
   *  corpus (the stage picker's hover): no battle is running, so "ready"
   *  would state a fact about a fight that does not exist, and only the
   *  skill's OWN cooldown is worth a line. */
  live?: boolean;
  /** A passive: never cast, so it has no cooldown to report at all. */
  passive?: boolean;
}) {
  const t = useT();
  // Through `skillName`, the same guard `skillDescription` is already read
  // through below: the corpus carries the game's own baked "Skill {id} name"
  // for entries its language pack never localized, and printed raw that IS
  // the plate's title. Both the own-id and the foreign-id form are rejected,
  // so a placeholder falls through to whichever half still speaks.
  const name =
    skillName(skill.name, skill.type_id) ??
    skillName(text?.name, skill.type_id) ??
    t("skill.unnamed", { id: skill.type_id });
  const description = text ? skillDescription(text.description, skill.type_id) : null;
  // A passive says so in its own NAME — the game suffixes "[P]" — so a line
  // repeating it is noise on every plate. It has no
  // cooldown and no battle state either, so it states nothing at all.
  const state = passive
    ? null
    : !live
      ? skill.max_cooldown > 0
        ? t("card.cooldownOf", { of: skill.max_cooldown })
        : null
      : skill.disabled
        ? t("card.skillBlocked")
        : skill.cooldown > 0
          ? t("card.cooldownLeft", { n: skill.cooldown, of: skill.max_cooldown })
          : skill.max_cooldown > 0
            ? t("card.readyCooldown", { of: skill.max_cooldown })
            : t("card.ready");
  return (
    <IconLabelPlate
      label={slot ? `${slot} · ${name}` : name}
      detail={
        // The game's own <color=…> tokens are DATA, not our styling — they mark
        // the effect names a skill turns on, which is what a plate is read for.
        // Each wears its icon, as the champion's skill list draws it.
        <ItemDetail
          facts={[source, state].filter(Boolean).join(" · ")}
          text={description && gameRichText(description)}
        >
          {counters?.map((c, i) => (
            <Box key={i} sx={{ mt: CONTROLS.gap.wrap }}>
              {t(c.fires ? "card.counterFires" : "card.counterStops", {
                n: fmtNum(c.value),
                of: fmtNum(c.limit),
              })}
            </Box>
          ))}
          {countedBy && (
            <div>{tNodes(t, "card.counterOn", {}, { who: <ChampName face={countedBy} /> })}</div>
          )}
        </ItemDetail>
      }
    />
  );
}

/** A counter plate's height, and how much of the first one lies on the art:
 *  a second hangs under the tile, so two never cover the skill. */
const PLATE_H = 13;
const PLATE_ON_ART = 6;

/** A skill's remaining cooldown over its darkened tile, the way the game
 *  draws it: big, in the middle, outlined so it reads on any art. Mono
 *  figures: its 1 has a foot, never an arrow. Scales with the tile. */
function CooldownNumber({
  n,
  size,
  animate = false,
}: {
  n: number;
  size: number;
  animate?: boolean;
}) {
  return (
    <Typography
      component="span"
      sx={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeItems: "center",
        fontFamily: FONTS.mono,
        fontSize: Math.round(size * 0.6),
        fontWeight: 700,
        lineHeight: 1,
        color: ON_ART.cooldown,
        WebkitTextStroke: `${Math.max(2, Math.round(size / 10))}px ${ON_ART.ground}`,
        paintOrder: "stroke fill",
        textShadow: `0 0 4px ${ON_ART.ground}`,
        pointerEvents: "none",
        ...TABULAR,
        ...(animate
          ? { ...POP_KEYFRAMES, animation: POP_ANIMATION, [REDUCED_MOTION]: { animation: "none" } }
          : {}),
      }}
    >
      {n}
    </Typography>
  );
}

/** How a card's row lays `n` skill tiles in `width` px: at the theme's tile
 *  size (`skillTile`, an effect's frame) while six fit side by side; more
 *  overlap, each covering at most a third of the one before, and only past
 *  that does the row take another line (`oneLine`: the tiles shrink instead).
 *  All at the floor before the row is measured. */
export function tileRow(
  n: number,
  width: number,
  /** Never a second line: past what one line holds, the tiles get smaller. */
  oneLine = false,
): { size: number; perLine: number; step: number } {
  const { skillTile, skillTileGap: gap, skillTileOverlap } = CONTROLS.battle;
  const fit = width > 0 ? Math.floor((width - 5 * gap) / 6) : 0;
  const full = Math.round(Math.max(skillTile.min, Math.min(skillTile.max, fit)));
  const size =
    oneLine && width > 0 && n > 1
      ? Math.min(full, Math.floor(width / (1 + (n - 1) * (1 - skillTileOverlap))))
      : full;
  if (width <= 0 || n <= 1) return { size, perLine: Math.max(n, 1), step: size + gap };
  const minStep = size * (1 - skillTileOverlap);
  const most = Math.max(1, Math.floor((width - size) / minStep) + 1);
  const lines = Math.ceil(n / most);
  const perLine = Math.ceil(n / lines);
  const step = Math.min(size + gap, (width - size) / Math.max(perLine - 1, 1));
  return { size, perLine, step };
}

/** The grid a `tileRow` lays: fixed steps, a tile wider than its step lying
 *  over the next one's left edge. */
const tileGridSx = ({ perLine, step }: { perLine: number; step: number }) =>
  ({
    display: "grid",
    gridTemplateColumns: `repeat(${perLine}, ${step}px)`,
    alignItems: "center",
  }) as const;

export function SkillIcon({
  skill,
  label,
  flash = 0,
  animate = false,
  text,
  live = true,
  passive = false,
  size = 28,
  counters,
}: {
  /** The tile's edge (px). The stage picker draws a boss's shared passives
   *  smaller than her own skills. */
  size?: number;
  /** Its counters on the card's unit: a plate each on the tile's lower edge. */
  counters?: SkillCounter[];
  skill: BattleSkill;
  /** Display label ("A1".."Ax" / "P" — from kitBadges), NOT a raw position. */
  label: string;
  /** Highlight strength 0..1: skill was just cast (video). */
  flash?: number;
  /** Live board: tick the cooldown badge when its value changes. */
  animate?: boolean;
  /** The corpus text for the plate, when loaded. */
  text?: SkillText | null;
  /** The skill belongs to a FIGHT, so its cooldown and blocked flag are live
   *  (see `SkillPlate`). False for a kit read out of the corpus. */
  live?: boolean;
  /** A passive: never cast, so it states no cooldown. */
  passive?: boolean;
}) {
  // Real skill art as the tile (some ids resolve — e.g. blessing skills),
  // the label small top-left, remaining cooldown top-right.
  return (
    <Explainer
      // No placement of its own: a skill plate carries prose — a boss passive
      // states its damage cap per difficulty — and it used to ask for `right`
      // because a `top` plate taller than the headroom had nowhere to go and
      // ran off the window. The theme's flip now
      // offers all four sides, so the shared default finds the room this once
      // named by hand — and every hover on the card opens the same way.
      bare
      tip={
        <SkillPlate
          skill={skill}
          // A passive's name already ends in the game's "[P]".
          slot={passive ? undefined : label}
          text={text}
          live={live}
          passive={passive}
          counters={counters}
        />
      }
    >
      <Box
        sx={{
          position: "relative",
          lineHeight: 0,
          // Room under the tile for the plates that hang below it.
          mb: `${counters?.length ? counters.length * PLATE_H - PLATE_ON_ART : 0}px`,
          boxShadow:
            flash > 0
              ? `0 0 0 3px color-mix(in srgb, var(--mui-palette-warning-main) ${Math.round(flash * 100)}%, transparent), 0 0 14px 5px color-mix(in srgb, var(--mui-palette-warning-main) ${Math.round(flash * 100)}%, transparent)`
              : undefined,
          borderRadius: 1,
        }}
      >
        {/* Darkened in the art's own shape, never faded: on a light card a
            faded tile washed out and the number over it with it. */}
        <Box
          sx={{
            lineHeight: 0,
            filter: skill.cooldown > 0 || skill.disabled ? ON_ART.dim : undefined,
          }}
        >
          {/* The badge below already says A1/P, so the tile's own fallback
              must not repeat it: a skill with no art drew the label twice,
              once as the tile and once in the corner. An add's skill or a
              shared boss passive often owns no art anywhere in the game, so
              that was most tiles on a boss card. */}
          <GameIcon kind="skill" id={skill.type_id} size={size} fallback="" />
        </Box>
        {/* An empty label draws no badge: a shared boss passive is told
            apart by its track, not by a letter. */}
        {label !== "" && (
          <Typography
            sx={{
              position: "absolute",
              top: -4,
              left: -3,
              fontSize: 9,
              fontWeight: 700,
              color: "text.secondary",
              bgcolor: "background.paper",
              borderRadius: 0.5,
              px: 0.25,
              lineHeight: 1.3,
            }}
          >
            {label}
          </Typography>
        )}
        {skill.cooldown > 0 && (
          <CooldownNumber
            key={animate ? skill.cooldown : undefined}
            n={skill.cooldown}
            size={size}
            animate={animate}
          />
        )}
        {counters && counters.length > 0 && <CounterTags counters={counters} />}
      </Box>
    </Explainer>
  );
}

/** A counter at its end — or, where something happens there, one step
 *  before it: the next count does it. */
function counterDue(c: SkillCounter): boolean {
  return c.value >= c.limit - (c.fires ? 1 : 0);
}

/** A skill's counters ("6/9"), one plate each, hanging from its icon's
 *  lower edge. As wide as the fullest value, so a turn moves nothing; a
 *  counter that is due is filled. */
function CounterTags({ counters }: { counters: SkillCounter[] }) {
  return (
    <Stack
      data-card-counter=""
      sx={{
        gap: "1px",
        alignItems: "center",
        pointerEvents: "none",
        position: "absolute",
        left: "50%",
        // The first plate straddles the icon's lower edge, a second hangs
        // under it, off the art.
        top: `calc(100% - ${PLATE_ON_ART}px)`,
        transform: "translateX(-50%)",
        zIndex: 1,
      }}
    >
      {counters.map((c, i) => {
        const due = counterDue(c);
        return (
          <Box
            key={i}
            component="span"
            sx={{
              fontSize: 9.5,
              fontWeight: 700,
              lineHeight: `${PLATE_H - 2}px`,
              px: "3px",
              borderRadius: "3px",
              border: 1,
              borderColor: due ? ON_ART.full : ON_ART.rim,
              whiteSpace: "nowrap",
              textAlign: "center",
              minWidth: `${String(fmtNum(c.limit)).length * 2 + 1}ch`,
              bgcolor: due ? ON_ART.full : ON_ART.ground,
              color: due ? ON_ART.fullText : ON_ART.text,
              ...TABULAR,
            }}
          >
            {fmtNum(c.value)}/{fmtNum(c.limit)}
          </Box>
        );
      })}
    </Stack>
  );
}

/** Colored stat value: solid = engine delta vs base, grey arrow = active
 *  stat-effect whose exact delta the bridge can't read yet. */
export function statColorArrow(
  changed: Record<string, 1 | -1>,
  hinted: Record<string, 1 | -1>,
  k: string,
): { color?: string; arrow: string; hintArrow: string } {
  const c = changed[k];
  const h = hinted[k];
  return {
    color: c === 1 ? "success.main" : c === -1 ? "error.main" : undefined,
    arrow: c === 1 ? "↑" : c === -1 ? "↓" : "",
    hintArrow: c === undefined && h !== undefined ? (h === 1 ? "↑" : "↓") : "",
  };
}

/** One skill's projected damage onto the card's unit (from the selection). */
export type IncomingDmg = {
  /** The skill's own name, for the portrait hover's what-if list. */
  skillName?: string | null;
  /** The cast as a move-list row (the game's own answer), rendered with the
   *  move list's own hover; null on a formula estimate. */
  row?: HistoryEntry | null;
  /** The game's own number (a shadow cast it): one value, not a range. */
  exact?: boolean;
  /** The target dies to it. */
  lethal?: boolean;
  label: string;
  min: number;
  max: number;
  partial: boolean;
  title: string;
};

/** What changed for this unit since the previous snapshot — video highlights. */
export type CardDiff = {
  hpDelta: number;
  usedSkillIdx: number[];
  newEffects: Set<string>;
  changedStats: Record<string, 1 | -1>;
};

/** A granted skill's icon — relic, blessing, mastery, arena passive — with
 *  the same plate the kit row has, plus where it comes from. The sheet's
 *  passive row; nothing here changes during a fight. The skill of a
 *  relic or a gemstone has no name, text or art of its own in the game: it
 *  wears its relic's or gemstone's. */
export function GrantIcon({
  skill,
  text,
  counters,
  countedBy,
  owner,
  blessingId = 0,
  size = 18,
}: {
  skill: BattleSkill;
  /** The icon's edge (px): the card's granted row sizes it (`tileRow`). */
  size?: number;
  text?: SkillText | null;
  /** Its counters on the card's unit, beside the icon. */
  counters?: SkillCounter[];
  /** Whose skill it is, when not the card's unit's own. */
  countedBy?: ArtFace;
  /** Whose skill it is: her face stands for one the game never shows. */
  owner?: ArtFace;
  /** The blessing of the skill's owner: a blessing's skill wears its art. */
  blessingId?: number;
}) {
  const t = useT();
  const stone = STONE_BY_SKILL.get(skill.type_id);
  const blessing = isBlessingGrantSkill(skill.type_id) ? blessingInfo(blessingId) : undefined;
  // A set's skill has no picture either: it wears its set's. Where several
  // sets share the skill, the first one's, and the names of all.
  const sets = SETS_BY_SKILL.get(skill.type_id);
  const source = isMasterySkill(skill)
    ? t("card.grantMastery")
    : stone
      ? t("card.grantGemstone")
      : isRelicGrantSkill(skill.type_id)
        ? t("card.grantRelic")
        : blessing
          ? t("card.grantBlessing")
          : sets
            ? t("card.grantSet")
            : t("card.grantOther");
  const relic = RELIC_BY_SKILL.get(skill.type_id);
  const item = relic ?? stone;
  // A helper the game hides has neither name nor picture: only its count is
  // worth a tile.
  const hidden =
    owner != null &&
    !item &&
    !blessing &&
    !isMasterySkill(skill) &&
    isPlaceholderSkillName(skill) &&
    isHiddenHelper(skill.type_id, text ?? skillTextOf(skill.type_id));
  const said = { source, counters, countedBy };
  const plate = item ? (
    <SkillPlate skill={{ ...skill, name: item.name }} text={item} {...said} />
  ) : blessing ? (
    <SkillPlate skill={{ ...skill, name: blessing.name }} {...said} />
  ) : sets ? (
    <SkillPlate
      skill={{ ...skill, name: sets.map((id) => setName(id, t)).join(" / ") }}
      text={text}
      {...said}
    />
  ) : hidden ? (
    <SkillPlate skill={{ ...skill, name: t("card.hiddenCounter") }} {...said} passive />
  ) : (
    <SkillPlate skill={skill} text={text} {...said} />
  );
  const icon = (
    <Box
      sx={{
        position: "relative",
        lineHeight: 0,
        flexShrink: 0,
        width: "fit-content",
        // Room under the icon for the plates that hang below it.
        mb: `${counters?.length ? counters.length * PLATE_H - PLATE_ON_ART : 0}px`,
      }}
    >
      <Box
        sx={{
          lineHeight: 0,
          filter: skill.cooldown > 0 || skill.disabled ? ON_ART.dim : undefined,
        }}
      >
        {relic ? (
          <RelicIcon relic={relic} size={size} />
        ) : stone ? (
          <GemstoneIcon
            typeId={stone.id}
            name={stone.name}
            size={size}
            fallback={stone.name.slice(0, 1)}
          />
        ) : blessing ? (
          <BlessingIcon blessing={blessing} size={size} />
        ) : sets ? (
          <SetIcon setKindId={sets[0]!} size={size} />
        ) : hidden ? (
          // Stands for her hidden skill: the tile's own plate is the hover.
          <ChampFace
            champ={{ typeId: owner.typeId }}
            name={owner.name ?? ""}
            source={{ k: "noCard", why: "hostPlate" }}
          >
            <GameIcon
              kind="hero"
              id={owner.typeId}
              size={size}
              round
              fallback={(owner.name ?? "").slice(0, 2)}
            />
          </ChampFace>
        ) : (
          <GameIcon kind="skill" id={skill.type_id} size={size} round fallback="•" />
        )}
      </Box>
      {skill.cooldown > 0 && <CooldownNumber n={skill.cooldown} size={size} />}
      {counters && counters.length > 0 && <CounterTags counters={counters} />}
    </Box>
  );
  return (
    <Explainer bare tip={plate}>
      {icon}
    </Explainer>
  );
}

/** One cell of the number grid. `stacked` (the numbers box): the label above,
 *  the value below with its diff (`loss`: a stat's arrow, loss or raise) to
 *  its right, the line's height always reserved so nothing shifts when a diff
 *  appears. Not stacked (the turns under the name): all on one line. */
function NumCell({
  label,
  value,
  color,
  labelColor,
  tip,
  valueText,
  loss,
  stacked,
  span,
}: {
  label: string;
  value: ReactNode;
  /** A stat's change beside its value: its arrow, or a destroyed stat's
   *  "−25%" / a raised one's "+10%". */
  loss?: ReactNode;
  color?: string;
  labelColor?: string;
  tip?: ReactNode;
  /** The value as plain words, where `value` is markup (a stat's arrow). */
  valueText?: string;
  stacked?: boolean;
  /** Grid columns of 12 the cell takes (the numbers box). */
  span?: number;
}) {
  // ONE plate: the cell's tip while the value fits;
  // once it is cut, the value in full over the tip. The label never gives
  // way (`flexShrink: 0`) — only the value can be cut.
  const { measure: measureValue, cut: valueCut } = useCutText();
  const full = valueText ?? (typeof value === "string" ? value : "");
  return (
    <Explainer
      bare
      tip={valueCut && full !== "" ? <IconLabelPlate label={full} detail={tip} /> : tip}
    >
      <Box
        sx={
          stacked
            ? { minWidth: 0, height: CARD_CELL_H, gridColumn: `span ${span ?? 3}` }
            : { display: "flex", alignItems: "baseline", minWidth: 0, columnGap: 0.5 }
        }
      >
        <Typography
          variant="label"
          noWrap
          sx={{
            display: stacked ? "block" : undefined,
            fontSize: stacked ? 9.5 : 10,
            lineHeight: stacked ? "11px" : undefined,
            color: labelColor ?? "text.secondary",
            flexShrink: 0,
          }}
        >
          {label}
        </Typography>
        <Box
          sx={{
            display: stacked ? "flex" : "contents",
            alignItems: "baseline",
            minWidth: 0,
            columnGap: 0.4,
            height: CARD_VALUE_H,
          }}
        >
          <Typography
            ref={measureValue}
            variant="tint"
            noWrap
            sx={{
              color,
              fontSize: 12,
              lineHeight: stacked ? `${CARD_VALUE_H}px` : undefined,
              ...TABULAR,
              minWidth: 0,
            }}
          >
            {value}
          </Typography>
          {stacked ? (
            <Box
              sx={{
                display: "flex",
                flexShrink: 0,
                columnGap: 0.3,
                fontSize: 10,
                lineHeight: `${CARD_VALUE_H}px`,
              }}
            >
              {loss}
            </Box>
          ) : (
            loss
          )}
        </Box>
      </Box>
    </Explainer>
  );
}

/** The numbers box's lines (px): a stacked cell is a label line and a value
 *  line; the rows between cells. */
const CARD_VALUE_H = 14;
const CARD_CELL_H = 11 + CARD_VALUE_H;
const CARD_NUMBERS_GAP = 4;
/** Below this box width (px) the eight stats go two across instead of four. */
const CARD_NUMBERS_NARROW = 230;

/** The what-if list: every skill of the acting champion with what it does to
 *  one enemy. Drawn in the portrait's hover, and by the page manual. */
export function IncomingList({
  incoming,
  names,
}: {
  incoming: IncomingDmg[];
  /** The board's short names by type id, as its cards say them. */
  names?: ReadonlyMap<number, string>;
}) {
  const t = useT();
  return (
    <Box data-incoming="">
      {/* The formula's numbers say so once, above them: no line under
          each skill on how it was guessed: what
          the formula leaves out is said once, in the Battle page's "?". */}
      {!incoming.some((c) => c.exact) && (
        <Typography variant="hint" sx={{ display: "block", color: "text.secondary" }}>
          {t("battle.dmgEstimate")}
        </Typography>
      )}
      {incoming.map((c, i) => (
        <Box
          key={c.label}
          sx={{
            mt: i === 0 ? 0 : 0.5,
            pt: i === 0 ? 0 : 0.5,
            borderTop: i === 0 ? 0 : 1,
            borderColor: "divider",
          }}
        >
          <Typography
            variant="hint"
            sx={{
              display: "block",
              ...TABULAR,
              color: c.lethal ? "error.light" : c.exact ? "text.primary" : undefined,
            }}
          >
            {c.label}
            {c.row ? "" : c.skillName ? ` ${c.skillName}` : ""}
            {" · "}
            {c.exact
              ? c.min > 0
                ? fmtNum(c.min)
                : NO_VALUE
              : c.min > 0 || c.max > 0
                ? `${fmtNum(c.min)}–${fmtNum(c.max)}`
                : NO_VALUE}
            {c.partial ? "≈" : ""}
          </Typography>
          {c.row ? (
            <Box sx={{ pl: 1 }}>
              <MoveDetail e={c.row} names={names} />
            </Box>
          ) : (
            c.title.includes("\n") && (
              <Typography
                variant="hint"
                sx={{
                  display: "block",
                  whiteSpace: "pre-line",
                  color: "text.secondary",
                  pl: 1,
                }}
              >
                {nameMarks(c.title.split("\n").slice(1).join("\n"))}
              </Typography>
            )
          )}
        </Box>
      ))}
    </Box>
  );
}

/** The plate of a fight's face that opens no card (`noCard: hostPlate`: a
 *  video frame, an opponent whose stats are hidden): her name, over `detail`.
 *  `on` false = her card names her, so it adds nothing. Bare, so the board's
 *  pixel-fixed layout gains no wrapper. */
export function NamePlate(props: {
  on: boolean;
  label: string;
  detail?: ReactNode;
  wide?: boolean;
  placement?: ComponentProps<typeof IconLabel>["placement"];
  children: ReactElement;
}) {
  const { on, children, ...plate } = props;
  return on ? (
    <IconLabel bare {...plate}>
      {children}
    </IconLabel>
  ) : (
    children
  );
}

/** A share in percent as a card says it: whole, but a sliver keeps a decimal. */
const pctText = (pct: number) => `${fixed(pct, pct < 1 ? 1 : 0)}%`;

/** A destroyed stat's mark beside its value: "−25%", the points where the
 *  base is 0. The minus says it, not the red alone. */
function lostText(lost: LostStat): string {
  return `−${lost.percent != null ? pctText(lost.percent) : fmtNum(Math.round(lost.points))}`;
}

/** A raised stat's mark beside its value: "+10%", the points where the
 *  base is 0. The plus says it, not the green alone. */
function grownText(grown: GrownStat): string {
  return `+${grown.percent != null ? pctText(grown.percent) : fmtNum(Math.round(grown.points))}`;
}

/** A skill a stat's hover names, off the board: a blessing or relic skill by
 *  its blessing or relic, a champion's own by its name and its kit slot
 *  ("A3", "P"); a granted one has no slot. */
function sourceSkill(
  t: ReturnType<typeof useT>,
  id: number,
  by: BattleUnit | undefined,
  skillText?: (typeId: number) => SkillText | null | undefined,
): { skill: string; slot: string | null } {
  const skill =
    (isBlessingGrantSkill(id) ? blessingInfo(by?.blessing_id ?? 0)?.name : undefined) ??
    (RELIC_BY_SKILL.get(id) ?? STONE_BY_SKILL.get(id))?.name ??
    skillName(by?.skills.find((k) => k.type_id === id)?.name, id) ??
    skillName(skillText?.(id)?.name, id) ??
    t("card.grantOther");
  const granted = isBlessingGrantSkill(id) || RELIC_BY_SKILL.has(id) || STONE_BY_SKILL.has(id);
  const slot =
    by && !granted
      ? kitSlotLabel(
          by.skills.map((k) => [k.type_id, k.name]),
          id,
        )
      : null;
  return { skill, slot };
}

/** A stat's hover rows: slot, skill, who or how far, the limit — columns, so
 *  the skill name never runs into the next cell. */
function SourceRows({
  rows,
}: {
  rows: { key: string; slot: string | null; skill: string; who: ReactNode; at: ReactNode }[];
}) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "auto auto auto auto",
        columnGap: CONTROLS.gap.wrap,
        justifyContent: "start",
      }}
    >
      {rows.map((n) => (
        <Fragment key={n.key}>
          <Box component="span" sx={{ color: "text.secondary" }}>
            {n.slot ?? ""}
          </Box>
          <Box component="span" sx={{ fontWeight: 600 }}>
            {n.skill}
          </Box>
          <Box component="span" sx={{ color: "text.secondary" }}>
            {n.who}
          </Box>
          <Box component="span" sx={{ textAlign: "right" }}>
            {n.at ?? ""}
          </Box>
        </Fragment>
      ))}
    </Box>
  );
}

/** A limit as a stat's hover says it: a share in percent of the base, flat
 *  points with the stat's name. */
const limitNode = (limit: number, flat: boolean, statNode: ReactNode): ReactNode =>
  flat ? (
    <>
      {fmtNum(Math.round(limit))} {statNode}
    </>
  ) : (
    pctText(limit * 100)
  );

/** An effect named in running text: its game icon and its name, in the buff
 *  or debuff colour — one icon per family, as the effect chooser draws it;
 *  its strengths are told apart by the name. */
function EffectName({ family }: { family: string }) {
  const cat = effectCategory(family);
  const label = effectLabel(family);
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.25,
        verticalAlign: "middle",
        fontWeight: 600,
        color: (cat && EFFECT_CATEGORY_COLOR[cat]) ?? undefined,
      }}
    >
      <GameIcon kind="effect" id={effectIconId(family)} size={14} fallback={label.slice(0, 1)} />
      {label}
    </Box>
  );
}

/** What stands behind a destroyed stat: its one total, then every skill in
 *  this fight that can destroy it, with the limit it stops at for this
 *  unit. Names come off the board: the champion, then the skill — a hidden
 *  blessing or relic skill by its blessing or relic. */
function DestroyedPlate({
  lost,
  unit,
  all,
  skillText,
}: {
  lost: LostStat;
  unit: BattleUnit;
  all: BattleUnit[];
  skillText?: (typeId: number) => SkillText | null | undefined;
}) {
  const t = useT();
  // The stat's name in its own colour, as every stat list in the app names it.
  const statNode = <StatName stat={lost.stat} />;
  const debuffFamily = statDebuffFamily(lost.stat);
  const base = unit.base_stats[lost.stat] ?? 0;
  const line = (key: string, text: ReactNode) => (
    <Box key={key} sx={{ mt: CONTROLS.gap.wrap }}>
      {text}
    </Box>
  );
  const named = lost.sources.map((s) => {
    const by = all.find((u) => u.owner_id === s.owner_id && u.id === s.id);
    const id = s.skill_type_id;
    return {
      key: `${s.owner_id}:${s.id}:${id}:${s.flat}`,
      ...sourceSkill(t, id, by, skillText),
      who: by ? shortName(by) : NO_VALUE,
      at:
        s.limit == null
          ? null
          : tNodes(t, "card.destroyedUpTo", {}, { at: limitNode(s.limit, s.flat, statNode) }),
    };
  });
  return (
    <IconLabelPlate
      label={tNodes(t, "card.destroyedTitle", {}, { stat: statNode })}
      detail={
        <>
          <div>
            {lost.percent != null && base > 0
              ? tNodes(
                  t,
                  "card.destroyedShare",
                  { pct: pctText(lost.percent), base: fmtNum(Math.round(base)) },
                  { stat: statNode },
                )
              : tNodes(
                  t,
                  "card.destroyedPoints",
                  { n: fmtNum(Math.round(lost.points)) },
                  { stat: statNode },
                )}
          </div>
          {named.length > 0 && line("by", tNodes(t, "card.destroyedBy", {}, { stat: statNode }))}
          {/* One row per source: slot, skill, its champion, the limit. */}
          {named.length > 0 && <SourceRows rows={named} />}
          {line(
            "debuff",
            tNodes(
              t,
              "card.destroyedNotDebuff",
              {},
              {
                effect: debuffFamily ? (
                  <EffectName family={debuffFamily} />
                ) : (
                  tNodes(t, "card.statDebuff", {}, { stat: statNode })
                ),
              },
            ),
          )}
        </>
      }
    />
  );
}

/** What stands behind a raised stat: its one total, then every skill of this
 *  unit that raises it by a counter — slot, skill, the count now of its
 *  limit, and the most it adds — the destroyed stat's hover, the other way. */
function GrownPlate({
  grown,
  unit,
  skillText,
}: {
  grown: GrownStat;
  unit: BattleUnit;
  skillText?: (typeId: number) => SkillText | null | undefined;
}) {
  const t = useT();
  const statNode = <StatName stat={grown.stat} />;
  const base = unit.base_stats[grown.stat] ?? 0;
  const rows = grown.sources.map((s) => {
    // Without a ceiling of its own, the most is one count's worth at the limit.
    const most = s.ceiling ?? (s.limit != null ? s.per * s.limit : null);
    return {
      key: `${s.skill_type_id}:${s.flat}`,
      ...sourceSkill(t, s.skill_type_id, unit, skillText),
      who:
        s.limit != null
          ? t("card.grownCount", { n: fmtNum(s.value), of: fmtNum(s.limit) })
          : fmtNum(s.value),
      at:
        most == null
          ? null
          : tNodes(t, "card.destroyedUpTo", {}, { at: limitNode(most, s.flat, statNode) }),
    };
  });
  return (
    <IconLabelPlate
      label={tNodes(t, "card.grownTitle", {}, { stat: statNode })}
      detail={
        <>
          <div>
            {grown.percent != null && base > 0
              ? tNodes(
                  t,
                  "card.grownShare",
                  { pct: pctText(grown.percent), base: fmtNum(Math.round(base)) },
                  { stat: statNode },
                )
              : tNodes(
                  t,
                  "card.grownPoints",
                  { n: fmtNum(Math.round(grown.points)) },
                  { stat: statNode },
                )}
          </div>
          {rows.length > 0 && (
            <Box sx={{ mt: CONTROLS.gap.wrap }}>
              {tNodes(t, "card.grownBy", {}, { stat: statNode })}
            </Box>
          )}
          {rows.length > 0 && <SourceRows rows={rows} />}
        </>
      }
    />
  );
}

/** The effects a full row leaves out, in the "+N" chip's hover: icon, name
 *  and turns, no hover of their own. */
function MoreEffects({ effects }: { effects: BattleEffect[] }) {
  const t = useT();
  return (
    <Explainer
      bare
      tip={
        <IconLabelPlate
          label={t("card.moreEffects", { count: effects.length })}
          detail={effects.map((e, i) => (
            <Stack key={i} direction="row" spacing={0.75} sx={{ alignItems: "center", mt: "2px" }}>
              <GameIcon
                kind="effect"
                id={e.icon ?? e.kind ?? e.type_id}
                size={14}
                fallback={(e.name ?? "?").slice(0, 1)}
              />
              <span>
                {e.kind ? effectLabel(e.kind, e.type_id) : (e.name ?? e.type_id)}
                {" · "}
                {e.counter !== null
                  ? t("card.stacksLeft", { n: e.counter })
                  : turnsLeft(e.turn_left)}
              </span>
            </Stack>
          ))}
        />
      }
    >
      <Box
        data-card-more=""
        sx={{
          flex: `0 0 ${CONTROLS.battle.effectMoreW}px`,
          ml: "auto",
          textAlign: "center",
          fontSize: 10,
          fontWeight: 800,
          // The icons' height less their ring: the chip sits in their band.
          lineHeight: `${CONTROLS.battle.effectIcon + 2}px`,
          borderRadius: 1,
          bgcolor: ON_ART.ground,
          color: ON_ART.text,
          ...TABULAR,
        }}
      >
        +{effects.length}
      </Box>
    </Explainer>
  );
}

/** How many of `n` effects a row of `width` px shows: every one while they
 *  fit at the closest step, else as many as leave room for the chip. All of
 *  them before the row is measured. */
export function effectsShown(n: number, width: number): number {
  const { effectMinPitch: step, effectMoreW: more, effectIcon } = CONTROLS.battle;
  // An icon is its art, ring and pad (+5), and the turns badge hangs 5px past it.
  const icon = effectIcon + 10;
  if (width <= 0 || n === 0 || (n - 1) * step + icon <= width) return n;
  return Math.max(0, Math.floor((width - more - icon) / step) + 1);
}

/** The wide card (`ChampRow`'s `wide`): the name with its gear, the HP bar
 *  and the effects across the card, then the skills over the granted ones on
 *  the left and the numbers beside both. */
const wideCardSx = (cols: 2 | 3) =>
  ({
    display: "grid",
    gridTemplateColumns: `minmax(0, 1fr) ${CONTROLS.battle.cardNumbersW[cols]}px`,
    gridTemplateRows: "auto auto auto auto 1fr",
    columnGap: 1,
    // `&&`: over the rows' own spacing, whichever style is inserted first.
    "&& > *": { gridColumn: "1 / -1", minWidth: 0, mt: 0.25, pt: 0.25 },
    "&& > :nth-of-type(4), && > [data-card-granted]": { gridColumn: 1 },
    "&& > [data-card-granted]": { alignContent: "flex-start" },
    "&& > [data-card-numbers]": {
      gridColumn: 2,
      gridRow: "4 / span 2",
      alignContent: "start",
      pl: 1,
      borderLeft: 1,
      borderColor: "divider",
    },
  }) as const;

/** One effect of a card, whose effects never wrap: a fixed step apart,
 *  closer where the row is full, so a champion under every effect at once
 *  keeps her card's height. `z` keeps an icon's corner badge over its
 *  neighbour; the row's `last` icon keeps its whole width. */
function Squeezed({ z, last, children }: { z: number; last: boolean; children: ReactNode }) {
  return (
    <Box
      sx={{
        flex: `0 ${last ? 0 : 1} ${CONTROLS.battle.effectPitch}px`,
        minWidth: CONTROLS.battle.effectMinPitch,
        display: "flex",
        position: "relative",
        zIndex: z,
      }}
    >
      {children}
    </Box>
  );
}

export function ChampRow({
  unit,
  selected,
  pinned,
  next,
  ctx,
  onSelect,
  incoming = null,
  showIncoming = true,
  onPeek,
  diff,
  animate = false,
  motion,
  totals = null,
  skillText,
  gear = null,
  source = null,
  leads = false,
  wide,
}: {
  unit: BattleUnit;
  selected: boolean;
  pinned: boolean;
  next: boolean;
  ctx: StateContext;
  onSelect?: () => void;
  /** What the acting champion's skills would do to this unit, each skill
   *  that may be aimed at her (null = nothing asked). */
  incoming?: IncomingDmg[] | null;
  /** The incoming list in the portrait's hover: the board shows it, the
   *  video and a card shot omit it. */
  showIncoming?: boolean;
  /** The pointer came onto the portrait (true) or left it — the board asks
   *  the game then what the acting champion's skills aimed here would do. */
  onPeek?: (on: boolean) => void;
  /** Video highlights (used-skill flash, new-effect glow, HP delta, stat arrows). */
  diff?: CardDiff;
  /** Live board: CSS transitions + mount pops. MUST be false in the video
   *  stage — rasterization captures keyframe animations at their from-state. */
  animate?: boolean;
  /** Video sub-frame visuals (src/motion.ts) — interpolated by the encoder. */
  motion?: CardMotion;
  /** The fight's running totals for this unit (src/moveList.ts); null while
   *  no move list exists for the fight. */
  totals?: Totals | null;
  /** Corpus text per skill id, for the plates. */
  skillText?: (typeId: number) => SkillText | null | undefined;
  /** What the champion wears in this battle, from its setup (either side):
   *  drawn as the Gear cell beside the name, hidden with the stats. */
  gear?: BattleGear | null;
  /** What the portrait is (`docs/face-cards.md`): the board's slot as the
   *  fight began, or as the board played ahead has her. Absent (the video, a
   *  card shot, an opponent whose stats are hidden) the hover only names her
   *  — and carries the what-if list. */
  source?: FaceSource | null;
  /** Her team's leader (`leaderTest`): the leader's flag on her portrait. */
  leads?: boolean;
  /** The flat form a wide board draws, one champion a row: its numbers beside
   *  the skills, in this many columns. Absent = everything stacked. */
  wide?: 2 | 3;
}) {
  const t = useT();
  const [numRef, numW] = useBoxWidth();
  // Four stats across; two on a narrow box. The box keeps the height of its
  // fullest layout, so a hidden or later-filled stat moves nothing.
  const statSpan = numW > 0 && numW < CARD_NUMBERS_NARROW ? 6 : 3;
  const numRows = 1 + 8 / (12 / statSpan);
  const [effectsRef, effectsW] = useBoxWidth();
  const [kitRef, kitW] = useBoxWidth();
  const dead = isDead(unit);
  // An opponent as the game shows her: no stat, no cooldown.
  const hideStats = unit.shares === true;
  const strength = motion?.highlight ?? 1;
  const { stats, changed, hinted } = displayStats(unit, true);
  const lostOf = (k: string) => unit.lost_stats?.find((l) => l.stat === k);
  const grownOf = (k: string) => unit.grown_stats?.find((l) => l.stat === k);
  const effChanged = diff ? diff.changedStats : changed;
  // Labelled first, then filtered: the moves list numbers the same kit.
  const badges = kitBadges(unit).filter(
    (b) => !isHiddenHelper(b.skill.type_id, (skillText ?? skillTextOf)(b.skill.type_id)),
  );
  // What she wears, as the name row's icons show it. The battle's setup slot
  // is the witness, either side; the unit's own blessing is a side flag, and a
  // unit with no setup slot (a PvE enemy, a summon) keeps its relic type at no
  // level.
  const blessingId = gear?.build?.blessing || unit.blessing_id;
  const relic = gear?.build?.relic
    ? wornOfBattle(gear.build.relic)
    : unit.relic_type > 0
      ? { typeId: unit.relic_type, level: null, rank: null }
      : null;
  // Everything granted — arena passives, and the relic, blessing and mastery
  // skills with a cooldown — except the game's unnamed internals.
  const showGear = gear != null && !hideStats;
  // A set's skill leaves the masteries row once the Gear cell shows its set:
  // the set already says it. A relic, blessing or mastery skill without a
  // cooldown has nothing to watch in a fight: its icon in the name row holds it.
  // Without that icon the skill stays: nothing leaves the card unsaid.
  const relicShown = !!relic && !!relicInfo(relic.typeId);
  const inNameRow = (id: number) =>
    MASTERY_BY_ID.has(id) ||
    (isBlessingGrantSkill(id) && !!blessingInfo(blessingId)) ||
    ((isRelicGrantSkill(id) || STONE_BY_SKILL.has(id)) && relicShown);
  // A counter goes with the skill that keeps it, wherever that is drawn. One a
  // hidden helper keeps goes with the kit's skill it counts for.
  const textOf = skillText ?? skillTextOf;
  const inKit = new Set(badges.map((b) => b.skill.type_id));
  const homeOf = (id: number) => {
    const shown = textOf(id)?.countsFor;
    return shown != null && inKit.has(shown) ? shown : id;
  };
  const countersOf = (id: number) => {
    const c = unit.skill_counters?.filter((k) => homeOf(k.skill_type_id) === id);
    return c && c.length > 0 ? c : undefined;
  };
  const allGranted = grantedSkills(unit);
  const granted = allGranted.filter(
    (g) =>
      countersOf(g.type_id) ||
      ((!isPlaceholderSkillName(g) ||
        RELIC_BY_SKILL.has(g.type_id) ||
        STONE_BY_SKILL.has(g.type_id)) &&
        !(showGear && SETS_BY_SKILL.has(g.type_id)) &&
        !(g.max_cooldown <= 0 && inNameRow(g.type_id))),
  );
  const stones = allGranted
    .map((g) => STONE_BY_SKILL.get(g.type_id))
    .filter((s): s is StoneInfo => s != null);
  // The battle's setup lists them all; without one, the skills she carries.
  const masteryIds = gear?.build?.masteries.length
    ? gear.build.masteries
    : allGranted.filter(isMasterySkill).map((g) => g.type_id);
  const states = computedStates(unit, ctx);
  const shields = shieldTotal(unit);
  // Who placed an effect: the producer is a battle-instance id on either team.
  const allUnits = ctx.snapshot.teams.flatMap((team) => team.units);
  // A counter whose skill has no icon of its own on this card — a hidden
  // helper, or another champion's skill that counts on this one — joins the
  // granted skills, where a wide card has room beside its numbers.
  const drawn = new Set(
    [...badges, ...granted.map((skill) => ({ skill }))].map((b) => b.skill.type_id),
  );
  const strays = [...new Set((unit.skill_counters ?? []).map((c) => homeOf(c.skill_type_id)))]
    .filter((id) => !drawn.has(id))
    .map((id) => {
      const own = unit.skills.find((s) => s.type_id === id);
      const by = own ? unit : allUnits.find((u) => u.skills.some((s) => s.type_id === id));
      const skill = by?.skills.find((s) => s.type_id === id) ?? {
        name: null,
        type_id: id,
        cooldown: 0,
        max_cooldown: 0,
        level: 0,
        rank: 0,
        priority: 0,
        is_starter: false,
        disabled: false,
      };
      return { skill, by: own ? undefined : by };
    });
  const shownEffects = dead ? 0 : effectsShown(unit.effects.length, effectsW);
  // The kit and the granted row share one width: the kit's.
  const kitRow = tileRow(badges.length, kitW);
  // The granted skills at the kit's size, on one line: they never change in
  // a fight, but a card under many of them keeps its team's height.
  const grantRow = tileRow(granted.length + strays.length, kitW, true);
  const producerOf = (e: BattleEffect) => {
    const who = allUnits.find((u) => u.id === e.producer_id);
    if (!who) return null;
    const skill = who.skills.find((s) => s.type_id === e.skill_type_id);
    return {
      name: shortName(who),
      typeId: who.type_id,
      skill: skill?.name ?? skillText?.(e.skill_type_id)?.name ?? null,
    };
  };
  // WHAT IF: on an opposing card, every skill of the acting champion with
  // what it does to this unit (the game's own answer where it has one, the
  // estimate elsewhere). The portrait's hover is its one home:
  // a footer line under the card said the same.
  // A fallen champion keeps the list: a revive is aimed at her.
  const incomingRows = showIncoming && incoming && incoming.length > 0 && (
    <IncomingList
      incoming={incoming}
      names={new Map(allUnits.map((u) => [u.type_id, shortName(u)]))}
    />
  );
  const portrait = (
    <Box
      onMouseEnter={onPeek && (() => onPeek(true))}
      onMouseLeave={onPeek && (() => onPeek(false))}
      sx={{ display: "flex", flexShrink: 0, lineHeight: 0, position: "relative" }}
    >
      {/* Her team's leader (`leaderTest`). Hung on the portrait's corner,
          overlaid, so no card moves; the portrait's own hover stays the
          one plate. */}
      {leads && <LeadFlag corner="bottom" side="left" hang hover={false} />}
      <ChampFace
        // Only our own copy has a champion menu: an opponent's roster id is
        // another account's and could name one of ours.
        champ={{
          id:
            source?.k === "fight" && source.ally ? unit.inventory_hero_id || undefined : undefined,
          typeId: unit.type_id,
        }}
        name={unit.name ?? shortName(unit)}
        source={source ?? { k: "noCard", why: "hostPlate" }}
        info={incomingRows || undefined}
        inRow="hold"
        placement="right-start"
      >
        <GameIcon
          kind="hero"
          id={unit.type_id}
          size={CONTROLS.avatar.card}
          round
          fallback={(unit.name ?? String(unit.type_id)).slice(0, 2)}
        />
      </ChampFace>
    </Box>
  );
  return (
    <Box
      onClick={onSelect}
      sx={{
        p: 0.75,
        borderRadius: 1,
        border: 1,
        borderColor: selected ? "primary.main" : next ? "success.main" : "divider",
        bgcolor: "background.paper",
        opacity: dead ? 0.45 : 1,
        cursor: onSelect ? "pointer" : "default",
        mb: 0.75,
        ...(wide && wideCardSx(wide)),
      }}
    >
      {/* Row 1 — identity. Closer on a wide card: a long name stays whole beside
          six sets, relic, blessing and mastery. */}
      <Stack
        direction="row"
        spacing={wide ? 0.4 : 0.75}
        sx={{ alignItems: "center", minHeight: 30 }}
      >
        {/* The portrait's hover is her champion card as its source says:
on the board the sheet she
            started with, her leader's aura left out. Without one — the
            video, a card shot, an opponent whose stats are hidden — it names
            her. The what-if list rides ABOVE the card (beside it in a short
            window), or under her name.
            The anchor stays the bare portrait box — no layout change on the
            board or in the video. */}
        <NamePlate
          on={!source}
          // The what-if list renders move-list rows, which need the move
          // list's own plate width or every name ellipses.
          wide={!!incomingRows}
          // Grows up from the portrait, and only grows (`GrowOnly`).
          placement="top-start"
          label={unit.name ?? shortName(unit)}
          detail={
            incomingRows ? (
              <GrowOnly>
                {/* A line under her name; over her card the list needs none. */}
                <Box sx={{ mt: 0.5, pt: 0.5, borderTop: 1, borderColor: "divider" }}>
                  {incomingRows}
                </Box>
              </GrowOnly>
            ) : undefined
          }
        >
          {portrait}
        </NamePlate>
        {/* Her name over the turns she has TAKEN, both beside the portrait in
            its own height. A word, never the hourglass — that glyph is
            "turns left". Recordings older than the counter carry none. */}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {/* Cut, the line unrolls as it reads: name, empowerment, level. */}
          <MeasuredHover
            label={`${shortName(unit)}${unit.empower_level > 0 ? t("card.empower", { n: unit.empower_level }) : ""} ${t("card.level", { n: unit.level })}`}
          >
            {(ref) => (
              <Typography
                ref={ref}
                variant="body"
                noWrap
                // Two lines in the portrait's height: a fixed line, or the level's
                // smaller text on its baseline opens it up.
                sx={{ fontWeight: 600, minWidth: 0, height: 16, "&, & *": { lineHeight: "16px" } }}
              >
                {shortName(unit)}
                {unit.empower_level > 0 ? t("card.empower", { n: unit.empower_level }) : ""}{" "}
                <Typography component="span" variant="hint">
                  {t("card.level", { n: unit.level })}
                </Typography>
                {pinned && (
                  <PushPinRounded
                    sx={{ fontSize: 11, ml: 0.5, color: "primary.main", verticalAlign: "middle" }}
                  />
                )}
              </Typography>
            )}
          </MeasuredHover>
          <Box
            sx={{
              width: "fit-content",
              height: 14,
              "& .MuiTypography-root": { lineHeight: "14px" },
            }}
          >
            <NumCell
              label={t("card.turns")}
              value={fmtNum(unit.turn_count ?? 0)}
              tip={t("card.turnsTip")}
            />
          </Box>
        </Box>
        {/* Relic, blessing and mastery just left of her sets, each with its own hover
            at the rank and level she wears it. */}
        <ChampIdentityIcons
          champ={{
            blessingId,
            blessingGrade: gear?.build?.ascend_grade ?? 0,
            relic,
            stones,
          }}
          mastery={<MasteriesBadge masteryIds={masteryIds} topOnly={hideStats} />}
        />
        {/* The Gear cell from the Champions table, as is: the sets, the empty
            slots, the piece map on hover. In the name row, so the card keeps
            its height; the name ellipses before it does. */}
        {showGear && (
          <Box sx={{ flexShrink: 0, display: "flex", alignItems: "center" }}>
            <SetsCell
              sets={gear.sets}
              pieceIds={gear.pieceIds}
              pieceById={gear.pieceById}
              empty={gear.empty}
            />
          </Box>
        )}
        {/* Status flags the game states outright (stunned, provoked, …). */}
        {states.map((s) => (
          <IconLabel key={s.id} bare label={s.label}>
            <Box
              sx={{
                border: 1.5,
                borderColor: `${s.color}.main`,
                color: `${s.color}.main`,
                borderRadius: 0.75,
                px: 0.4,
                fontSize: 8.5,
                fontWeight: 700,
                lineHeight: "13px",
              }}
            >
              {s.glyph}
            </Box>
          </IconLabel>
        ))}
      </Stack>
      {/* Row 2 — HP (+shields) · eHP · TM */}
      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mt: 0.5, minHeight: 16 }}>
        {/* The delta chip OVERLAYS the bar's end instead of flowing next to
            it — highlight frames must never reflow the layout (the video
            crossfades them over the un-highlighted frame). */}
        <Box sx={{ position: "relative", flex: 1, display: "flex" }}>
          <HpBar
            unit={unit}
            visual={
              motion
                ? {
                    hpFrac: motion.hpFrac,
                    shieldFrac: motion.shieldFrac,
                    destroyedFrac: motion.destroyedFrac,
                  }
                : undefined
            }
          />
          {diff && Math.abs(diff.hpDelta) > (stats[ROLES.maxHp] || 1) * 0.005 && (
            <Typography
              variant="label"
              sx={{
                position: "absolute",
                right: 0,
                top: "50%",
                transform: "translateY(-50%)",
                color: diff.hpDelta > 0 ? "success.contrastText" : "error.contrastText",
                bgcolor: diff.hpDelta > 0 ? "success.main" : "error.main",
                borderRadius: 0.75,
                px: 0.5,
                fontSize: 11,
                fontWeight: 800,
                lineHeight: "15px",
                ...TABULAR,
                // Quantized like every other motion-driven value here (see
                // `unitPct`): `strength` is the video renderer's per-FRAME
                // clock, so an unrounded opacity mints a fresh emotion class
                // on every frame of every export — the same unbounded class
                // growth the bars were leaking.
                opacity: motion ? unitPct(Math.min(1, strength * 1.4)) : 1,
              }}
            >
              {diff.hpDelta > 0 ? "+" : "−"}
              {hpText(t, unit, Math.abs(diff.hpDelta))}
            </Typography>
          )}
        </Box>
        <Explainer bare tip={shields > 0 ? t("card.effectiveHpShields") : t("card.effectiveHp")}>
          <Stack
            direction="row"
            spacing={0.25}
            sx={{
              alignItems: "center",
              width: 66,
              justifyContent: "flex-end",
              flexShrink: 0,
              ...(hideStats && { visibility: "hidden" }),
            }}
          >
            <HealthAndSafetyRounded sx={{ fontSize: 12, color: "info.main" }} />
            <Typography variant="info" sx={TABULAR}>
              {dead ? NO_VALUE : fmtNum(ehp(unit.hp + shields, stats["Defence"] ?? 0))}
            </Typography>
          </Stack>
        </Explainer>
        <Explainer bare tip={t("card.turnMeter")}>
          <Stack
            direction="row"
            spacing={0.25}
            sx={{ alignItems: "center", width: 66, justifyContent: "flex-end", flexShrink: 0 }}
          >
            <SpeedRounded sx={{ fontSize: 12, color: next ? "primary.main" : "text.secondary" }} />
            <Typography
              variant="tint"
              sx={{
                color: next ? "primary.main" : "text.secondary",
                fontWeight: next ? 700 : 400,
                ...TABULAR,
              }}
            >
              {dead ? NO_VALUE : `${fixed(tmPercent(unit.turn_meter), 1)}%`}
            </Typography>
          </Stack>
        </Explainer>
      </Stack>
      {/* Row 3 — effects, with turns left. Always rendered, and every child
          is exactly `effectIcon` + 5 tall (ring 1.5×2 + pad 1×2), with the
          badge's 6px over it inside the reserved height — so buffs
          appearing never shifts the card. */}
      <Stack
        ref={effectsRef}
        direction="row"
        sx={{
          mt: 0.5,
          pt: 0.5,
          borderTop: 1,
          borderColor: "divider",
          alignItems: "center",
          minHeight: CONTROLS.battle.effectIcon + 9,
          // The row's own stacking: a badge never rises over the card's other rows.
          isolation: "isolate",
        }}
      >
        {!dead &&
          (() => {
            // Stable identity keys: existing chips keep their DOM node across
            // snapshots (no re-pop), NEW chips mount fresh and pop in.
            const seen = new Map<string, number>();
            return unit.effects.slice(0, shownEffects).map((e, i) => {
              const base = `${e.kind ?? e.type_id}:${e.producer_id}:${e.skill_type_id}`;
              const n = seen.get(base) ?? 0;
              seen.set(base, n + 1);
              const isNew = diff?.newEffects.has(e.kind ?? String(e.type_id)) ?? false;
              const key = `${base}:${n}`;
              const icon = (
                <EffectIcon
                  key={key}
                  effect={e}
                  size={CONTROLS.battle.effectIcon}
                  showTurns
                  glow={isNew ? strength : 0}
                  animate={animate}
                  enterT={isNew && motion ? motion.chipT : undefined}
                  producer={producerOf(e)}
                />
              );
              return (
                <Squeezed key={key} z={unit.effects.length - i} last={i === shownEffects - 1}>
                  {icon}
                </Squeezed>
              );
            });
          })()}
        {!dead && shownEffects < unit.effects.length && (
          <MoreEffects effects={unit.effects.slice(shownEffects)} />
        )}
      </Stack>
      {/* Row 4 — the kit with cooldowns. Every skill of it is drawn: a Mythical
          has eight active ones and more, a boss as many passives. A long kit
          takes a second line; that is the unit's own height, not the turn's. */}
      <Box
        ref={kitRef}
        data-card-kit=""
        sx={{
          mt: 0.5,
          pt: 0.5,
          borderTop: 1,
          borderColor: "divider",
          ...tileGridSx(kitRow),
          // A line's labels stand clear of the counters under the line above.
          rowGap: 0.75,
          minHeight: 32,
        }}
      >
        {badges.map((b) => (
          <SkillIcon
            size={kitRow.size}
            key={b.castIndex}
            skill={b.skill}
            label={b.label}
            flash={diff?.usedSkillIdx.includes(b.castIndex) ? strength : 0}
            animate={animate}
            text={skillText?.(b.skill.type_id)}
            live={!hideStats}
            counters={countersOf(b.skill.type_id)}
          />
        ))}
      </Box>
      {/* Row 5 — the granted skills. They never change during
          a fight, so the row may wrap: its height is a constant of the unit,
          not of the turn. A unit with none
          has no row — an empty band between the kit and the numbers. */}
      {granted.length + strays.length > 0 && (
        <Box
          data-card-granted=""
          sx={{
            mt: 0.5,
            pt: 0.5,
            borderTop: 1,
            borderColor: "divider",
            ...tileGridSx(grantRow),
            rowGap: 0.5,
            minHeight: 26,
          }}
        >
          {granted.map((g) => (
            <GrantIcon
              key={g.type_id}
              skill={g}
              text={skillText?.(g.type_id)}
              counters={countersOf(g.type_id)}
              owner={{ typeId: unit.type_id, name: shortName(unit) }}
              blessingId={blessingId}
              size={grantRow.size}
            />
          ))}
          {strays.map(({ skill, by }) => (
            <GrantIcon
              key={skill.type_id}
              skill={skill}
              text={skillText?.(skill.type_id)}
              counters={countersOf(skill.type_id)}
              countedBy={by && { typeId: by.type_id, name: shortName(by) }}
              owner={{ typeId: (by ?? unit).type_id, name: shortName(by ?? unit) }}
              blessingId={by ? by.blessing_id : blessingId}
              size={grantRow.size}
            />
          ))}
        </Box>
      )}
      {/* Row 6 — the numbers: what the fight has done (dealt · healed ·
          taken · turns), then the live stats. One grid, so a stat lines up
          card to card.

          A 12-column grid: the three totals take four each, a stat three
          (four across) or six (two across, a box under
          `CARD_NUMBERS_NARROW`). */}
      <Box
        data-card-numbers=""
        ref={numRef}
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
          gridAutoRows: CARD_CELL_H,
          gap: `${CARD_NUMBERS_GAP}px 6px`,
          gridTemplateRows: `repeat(${numRows}, ${CARD_CELL_H}px)`,
          mt: 0.5,
          pt: 0.5,
          borderTop: 1,
          borderColor: "divider",
        }}
      >
        <NumCell
          stacked
          span={4}
          label={t("card.dealt")}
          value={totals ? fmtNum(Math.round(totals.dealt)) : NO_VALUE}
          tip={t("card.dealtTip")}
        />
        <NumCell
          stacked
          span={4}
          label={t("card.healed")}
          value={totals ? fmtNum(Math.round(totals.healed)) : NO_VALUE}
          tip={t("card.healedTip")}
        />
        <NumCell
          stacked
          span={4}
          label={t("card.taken")}
          value={fmtNum(Math.round(unit.damage_taken))}
          tip={t("card.takenTip")}
        />
        {STAT_FIELDS.filter((k) => !hideStats && stats[k] !== undefined).map((k) => {
          const lost = lostOf(k);
          const grown = grownOf(k);
          const { color, arrow, hintArrow } = statColorArrow(effChanged, diff ? {} : hinted, k);
          // HP as the current number only — the bar's hover carries the max.
          const shown = k === ROLES.maxHp ? fmtNum(unit.hp) : fmtStat(k, stats[k]);
          // A destroyed or raised stat says how much instead of its arrow:
          // the loss or the raise is the reason the value moved.
          const marks = [lost && lostText(lost), grown && grownText(grown)].filter(Boolean);
          const mark = marks.length ? marks.join(" ") : `${arrow}${hintArrow}`;
          const moved = lost ?? grown;
          return (
            <NumCell
              stacked
              span={statSpan}
              key={k}
              // Stat NAMES carry the app-wide stat colors (SFC palette); the
              // VALUE keeps the change-arrow color semantics.
              label={STAT_SHORT[k]}
              labelColor={STAT_COLOR_BY_NAME[k]}
              color={moved ? undefined : color}
              tip={
                moved && (
                  <>
                    {lost && (
                      <DestroyedPlate
                        lost={lost}
                        unit={unit}
                        all={allUnits}
                        skillText={skillText}
                      />
                    )}
                    {grown && <GrownPlate grown={grown} unit={unit} skillText={skillText} />}
                  </>
                )
              }
              valueText={`${shown}${mark}`}
              value={shown}
              loss={
                moved ? (
                  <>
                    {lost && <StatMark lost>{lostText(lost)}</StatMark>}
                    {grown && <StatMark>{grownText(grown)}</StatMark>}
                  </>
                ) : (
                  arrow + hintArrow !== "" && (
                    <Typography
                      component="span"
                      variant="hint"
                      sx={{ color, fontSize: 10, lineHeight: "inherit" }}
                    >
                      {arrow}
                      {hintArrow}
                    </Typography>
                  )
                )
              }
            />
          );
        })}
      </Box>
    </Box>
  );
}

/** A stat's loss (debuff red) or raise (buff green) beside its value. */
function StatMark({ lost, children }: { lost?: boolean; children: ReactNode }) {
  return (
    <Box
      component="span"
      {...(lost ? { "data-card-lost": "" } : { "data-card-grown": "" })}
      sx={{
        color: EFFECT_CATEGORY_COLOR[lost ? "debuff" : "buff"],
        fontSize: 10,
        fontWeight: 700,
        lineHeight: "12px",
        whiteSpace: "nowrap",
        ...TABULAR,
      }}
    >
      {children}
    </Box>
  );
}

/** The key a unit's totals are filed under — the same one the move list uses. */
export function unitTotalsKey(unit: BattleUnit): string {
  return unitKey(unit.owner_id, unit.id);
}

/** Turns an effect has left: the app's one turns glyph (the hourglass the
 *  battle plan's "turns left on an effect" chip wears) and the number. */
function turnsLeft(n: number) {
  return (
    <Box
      component="span"
      sx={{ display: "inline-flex", alignItems: "center", verticalAlign: "middle" }}
    >
      <HourglassBottomRounded sx={{ fontSize: "1em" }} />
      {n}
    </Box>
  );
}
