// A condition line said as one whole sentence: the read-out its hover shows.
// The line itself keeps fixed slots (whom, reading, compare, value) with no
// words between its chips, so every language keeps the same layout; the
// read-out is where a translator words the reading in their own order, one
// catalog message per reading. A shape with a sentence of its own already
// (a yes/no reading, a value compared against another reading) is said by
// `condLabel`, the summaries' text.

import type { FightPlace } from "./api";
import { valueSpec, valueText } from "./condValues";
import type { I18nKey, TranslateFn } from "./i18n";
import {
  condLabel,
  effectPhrase,
  metricLabel,
  statLabel,
  subjectLabel,
  type Cmp,
  type Cond,
  type MetricRef,
  type SubjectRef,
  wholeSide,
} from "./plans";

/** A comparison's word, said after its symbol: the
 *  symbol is found at a glance, the word reads the same to everyone. */
export const CMP_WORD: Record<Cmp, I18nKey> = {
  lt: "cond.cmp.lt",
  lte: "cond.cmp.lte",
  gt: "cond.cmp.gt",
  gte: "cond.cmp.gte",
  eq: "cond.cmp.eq",
  neq: "cond.cmp.neq",
};

/** The sentence of one reading, its slots filled; null = no sentence of its
 *  own (the summaries' text says it). */
function readingSentence(
  t: TranslateFn,
  m: MetricRef,
  subject: SubjectRef,
  slots: { who: string; cmp: string; value: string },
): string | null {
  const skill = (i: number) => t("plan.skillSlot", { n: i + 1 });
  switch (m.m) {
    case "hpPct":
      return t("cond.read.hpPct", slots);
    case "maxHpPct":
      return t("cond.read.maxHpPct", slots);
    case "shieldPct":
      return t("cond.read.shieldPct", slots);
    case "hp":
      return t("cond.read.hp", slots);
    case "maxHp":
      return t("cond.read.maxHp", slots);
    case "ehp":
      return t("cond.read.ehp", slots);
    case "shield":
      return t("cond.read.shield", slots);
    case "tmPct":
      return t("cond.read.tmPct", slots);
    case "stat":
      return t("cond.read.stat", { ...slots, stat: statLabel(t, m.stat) });
    case "effectCount":
      return t("cond.read.countOn", { ...slots, what: effectPhrase(t, m) });
    case "buffCount":
    case "debuffCount":
      return t("cond.read.countOn", { ...slots, what: metricLabel(t, m) });
    case "effect":
      // On one champion "has Poison" is a yes/no: its own sentence.
      return wholeSide(subject)
        ? t("cond.read.effectSide", { ...slots, effect: effectPhrase(t, m) })
        : null;
    case "effectTurns":
      return t("cond.read.effectTurns", { ...slots, effect: effectPhrase(t, m) });
    case "effectTurnsSum":
      return t("cond.read.effectTurnsSum", { ...slots, effect: effectPhrase(t, m) });
    case "skillCooldown":
      return t("cond.read.skillCooldown", { ...slots, skill: skill(m.skill) });
    case "casts":
      return m.since ? null : t("cond.read.casts", { ...slots, skill: skill(m.skill) });
    case "estMin":
      return t("cond.read.estMin", { ...slots, skill: skill(m.skill) });
    case "estMax":
      return t("cond.read.estMax", { ...slots, skill: skill(m.skill) });
    case "turn":
      return t("cond.read.turn", slots);
    case "battleTurn":
      return t("cond.read.battleTurn", slots);
    case "round":
      return t("cond.read.round", slots);
    case "wallclock":
      return t("cond.read.wallclock", slots);
    case "alliesAlive":
      return t("cond.read.alliesAlive", slots);
    case "enemiesAlive":
      return t("cond.read.enemiesAlive", slots);
    case "dead":
      return wholeSide(subject) ? t("cond.read.deadSide", slots) : null;
    case "revivable":
      return wholeSide(subject) ? t("cond.read.revivableSide", slots) : null;
    case "damageDealt":
      return t("cond.read.damageDealt", slots);
    case "damageTaken":
      return t("cond.read.damageTaken", slots);
    case "trialsDone":
      return t("cond.read.trialsDone", slots);
    default:
      return null;
  }
}

/** A literal line's slots: whom, the comparison's word, the value. */
function readOutSlots(t: TranslateFn, c: Cond, place: FightPlace | null, n: number) {
  return {
    who: subjectLabel(t, c.subject),
    cmp: t(CMP_WORD[c.cmp]),
    value: valueText(t, valueSpec(c.metric, c.subject, place), n),
  };
}

/** A condition line as one sentence, for its hover. */
export function condReadOut(t: TranslateFn, c: Cond, place: FightPlace | null): string {
  if (c.value.v !== "lit") return condLabel(t, c);
  const said = readingSentence(t, c.metric, c.subject, readOutSlots(t, c, place, c.value.n));
  if (said == null) return condLabel(t, c);
  return c.not ? t("condText.not", { cond: said }) : said;
}

/** A literal line that reads a stat: the stat's engine field and the
 *  sentence's other slots, for a read-out that names the stat in its colour
 *  (`condReadOutNode`). Null for any other line. */
export function statReadOut(
  t: TranslateFn,
  c: Cond,
  place: FightPlace | null,
): { stat: string; slots: ReturnType<typeof readOutSlots> } | null {
  if (c.value.v !== "lit" || c.metric.m !== "stat") return null;
  return { stat: c.metric.stat, slots: readOutSlots(t, c, place, c.value.n) };
}
