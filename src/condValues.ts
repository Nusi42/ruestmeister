// What a condition's number can be, per reading: its unit, the least and the
// most it can reach, the arrows' step, and the quick picks the value editor
// offers (the least, the usual ones, the most). The ranges come from the
// reading and the place — the game's caps from the SSOT — never from the
// editor, so a reading cannot offer a number its fight can never show.

import { localNumbers } from "./i18n/locale";
import type { FightPlace } from "./api";
import gameSurface, {
  bossTurnCap,
  clanBossArea,
  clanBossHasTrials,
  usualMaxTurns,
} from "./gameSurface";
import type { TranslateFn } from "./i18n";
import { wholeSide, type MetricRef, type SubjectRef, type UnitCount } from "./plans";

export type ValueSpec = {
  /** Shown after the number, on the chip and in the field; null = none. */
  unit: "%" | null;
  min: number;
  /** null = open: the reading has no top a plan can rely on. */
  max: number | null;
  step: number;
  /** The editor's buttons, least first. Empty = the field alone. */
  picks: number[];
};

/** How many buffs, or debuffs, one champion carries at most. The game's own
 *  cap is believed to be 10, not yet read off the engine (nor whether Smite
 *  counts toward it), so the editor allows one more:
 *  a plan must never be kept from a number the game can show. */
export const EFFECT_CAP = 11;

/** The most units a side fields in any mode: five champions, a boss's
 *  heads six. The largest "at least n" a line offers, too. */
export const SIDE_MAX = 6;

/** Turns of one effect: the game keeps no cap, the usual ones are short. */
const EFFECT_TURNS = [0, 1, 2, 3, 4, 5];

function sorted(xs: number[]): number[] {
  return [...new Set(xs)].sort((a, b) => a - b);
}

/** The boss's own turns its fight ends at: the Chimera after its form order
 *  (SSOT `chimeraFormSequence` × `chimeraTurnsPerForm`), a boss with a stage
 *  cap at that (SSOT `areas.bossTurnCaps`); null = none but the all-unit cap. */
export function bossTurnEnd(place: FightPlace | null): number | null {
  if (place == null || !("stageId" in place)) return null;
  if (place.t === "clanBoss" && clanBossHasTrials(place.boss)) {
    const kit = gameSurface.battle.skillKit;
    return kit.chimeraFormSequence.length * kit.chimeraTurnsPerForm;
  }
  return bossTurnCap(place.stageId);
}

/** The all-unit turn cap a fight at `place` usually carries (SSOT). */
export function placeTurnCap(place: FightPlace | null): number {
  return usualMaxTurns(place?.t === "clanBoss" ? clanBossArea(place.boss) : null);
}

/** Whether `subject` is one unit — a side adds up over its units. */
function oneUnit(subject: SubjectRef): boolean {
  if (wholeSide(subject) || subject.s === "battle") return false;
  return !("pick" in subject) || subject.pick.p !== "all";
}

function enemySide(subject: SubjectRef, counts?: UnitCount): boolean {
  if (subject.s === "counted") return counts?.side === "enemy";
  return subject.s === "enemy" || subject.s === "enemies";
}

const OPEN: ValueSpec = { unit: null, min: 0, max: null, step: 1, picks: [] };

/** Turns counted over a whole fight (the battle's, or a side's added up):
 *  up to the all-unit cap `cap`, in tens. */
function wholeFightTurns(cap: number): ValueSpec {
  return {
    unit: null,
    min: 0,
    max: cap,
    step: 10,
    picks: sorted([0, 1, Math.min(1000, cap), cap]),
  };
}

/** What a number compared with `metric`, read on `subject` at `place`, can be.
 *  `counts` = whom the group around the line counts (its "counted" subject). */
export function valueSpec(
  metric: MetricRef,
  subject: SubjectRef,
  place: FightPlace | null,
  counts?: UnitCount,
): ValueSpec {
  const one = oneUnit(subject);
  switch (metric.m) {
    case "hpPct":
    case "maxHpPct":
    case "tmPct":
      return { unit: "%", min: 0, max: 100, step: 5, picks: [0, 25, 50, 75, 100] };
    // Several shields can add up past a full bar.
    case "shieldPct":
      return { unit: "%", min: 0, max: null, step: 5, picks: [0, 10, 25, 50, 100] };
    case "effectTurns":
    case "effectTurnsSum":
      return { unit: null, min: 0, max: null, step: 1, picks: EFFECT_TURNS };
    case "effectCount":
    case "buffCount":
    case "debuffCount":
      return one
        ? { unit: null, min: 0, max: EFFECT_CAP, step: 1, picks: [0, 1, 3, 5, EFFECT_CAP] }
        : { unit: null, min: 0, max: EFFECT_CAP * SIDE_MAX, step: 1, picks: [0, 1, 3, 5, 10] };
    case "skillCooldown":
      return { unit: null, min: 0, max: null, step: 1, picks: [0, 1, 2, 3, 4] };
    case "casts":
      return { unit: null, min: 0, max: null, step: 1, picks: [0, 1, 2, 3] };
    case "alliesAlive":
    case "enemiesAlive":
    case "dead":
    case "revivable":
      return { unit: null, min: 0, max: SIDE_MAX, step: 1, picks: [0, 1, 2, 3, SIDE_MAX] };
    case "affinity":
      return { unit: null, min: -1, max: 1, step: 1, picks: [-1, 0, 1] };
    case "round":
      return { unit: null, min: 0, max: null, step: 1, picks: [1, 2, 3, 5, 10] };
    case "battleTurn":
      return wholeFightTurns(placeTurnCap(place));
    case "turn": {
      const cap = placeTurnCap(place);
      const boss = enemySide(subject, counts) ? bossTurnEnd(place) : null;
      if (boss != null)
        return {
          unit: null,
          min: 0,
          max: boss,
          step: 1,
          picks: sorted([1, 5, Math.round(boss / 2), boss]),
        };
      // A boss whose fight ends only at the all-unit cap: its own turns
      // rarely pass 150 before that.
      if (enemySide(subject, counts) && place?.t === "clanBoss")
        return { unit: null, min: 0, max: cap, step: 1, picks: [1, 5, 50, 150] };
      return one
        ? { unit: null, min: 0, max: cap, step: 1, picks: sorted([0, 1, 5, 10, 50]) }
        : wholeFightTurns(cap);
    }
    default:
      return OPEN;
  }
}

/** `n` within the spec's bounds. */
export function clampValue(spec: ValueSpec, n: number): number {
  const lo = Math.max(spec.min, n);
  return spec.max == null ? lo : Math.min(spec.max, lo);
}

/** A value's figure in full, grouped as the app's language groups it. */
const NUMBER = localNumbers({ maximumFractionDigits: 2 });

/** A number with its unit, as the chip and the quick picks show it. The
 *  unit's place is the catalog's: a language may write "40 %" or "%40". */
export function valueText(t: TranslateFn, spec: ValueSpec, n: number): string {
  const s = NUMBER.format(n);
  return spec.unit ? t("cond.value.pct", { n: s }) : s;
}
