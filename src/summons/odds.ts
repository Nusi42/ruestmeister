// What a Mercy count means for the next summons — the game's own rule
// (SSOT `_summonsComment`): one counter per shard kind and rarity; the chance
// of summon n+1 after n summons without the rarity is
//   chance + step × max(0, n − from + 1), capped at 1.
// Pure functions over the stored document (`summons.rs`), so the page, its
// agent tool and the tests read one rule.

import type { DropRule, GameEvent, ShardEvent, SummonsDoc } from "../api";
import { eventOpen } from "../farm/points";
import gameSurface from "../gameSurface";
import { RARITY_ORDER } from "../heroKind";

const COUNT_FROM = RARITY_ORDER.indexOf(gameSurface.summons.countFrom);

/** "Next 10": the chance in the next this many summons — the page's column
 *  and its agent tool read the same number. */
export const NEXT_MANY = 10;

/** How many of a kind's last summons its card shows: a whole x10. */
export const RECENT_SUMMONS = 10;

/** The rarities a kind counts toward: every one with Mercy, and every one
 *  from `countFrom` up that is not the kind's commonest (SSOT
 *  `_countFromComment`) — else its top. The same rule as `summons.rs`
 *  `counted`, tie included: of two equally common rarities the LAST is the
 *  commonest, as Rust's `max_by` picks it. */
export function counted(rules: readonly DropRule[]): DropRule[] {
  const commonest = rules.reduce<DropRule | null>(
    (best, r) => (best == null || r.chance >= best.chance ? r : best),
    null,
  );
  const out = rules.filter(
    (r) =>
      r.step != null ||
      (r !== commonest && COUNT_FROM >= 0 && RARITY_ORDER.indexOf(r.rarity) >= COUNT_FROM),
  );
  if (out.length > 0) return out;
  const top = rules[rules.length - 1];
  return top ? [top] : [];
}

/** Does this rule have Mercy? */
export const hasMercy = (rule: DropRule): boolean => rule.step != null && rule.from != null;

/** The chance that the NEXT summon is this rarity, after `count` summons
 *  without it. */
export function chanceAt(rule: DropRule, count: number): number {
  if (!hasMercy(rule)) return rule.chance;
  const steps = Math.max(0, count - rule.from! + 1);
  const chance = rule.chance + rule.step! * steps;
  // 0.06 + 0.02 × 47 lands a hair under 1 in floating point.
  return chance >= 1 - 1e-9 ? 1 : chance;
}

/** The chance that at least one of the next `summons` is this rarity: each
 *  miss moves the count up by one before the next summon. */
export function chanceInNext(rule: DropRule, count: number, summons: number): number {
  let miss = 1;
  for (let k = 0; k < summons; k++) miss *= 1 - chanceAt(rule, count + k);
  return 1 - miss;
}

/** What `summons` more summons give of one rarity — the usual way to state
 *  a count's spread: `atLeastOne`, the chance of any; `low`–`high`, the
 *  range it lands in `SPREAD` of the time (cut evenly at both ends);
 *  `mean`, the average; `sure`, how many Mercy makes certain. */
export type Haul = {
  atLeastOne: number;
  low: number;
  high: number;
  mean: number;
  sure: number;
};

/** The share of outcomes `Haul`'s range holds: 8 in 10. */
export const SPREAD = 0.8;
/** `SPREAD` as the "in 8 of 10 cases" every sentence about it says. */
export const SPREAD_OF_10 = Math.round(SPREAD * 10);

/** A chance this close to 1 is certain: floating point never lands on it. */
const CERTAIN = 1 - 1e-9;

/**
 * The haul of `summons` more summons, after `count` without the rarity. Exact,
 * not simulated: each summon either gives the rarity — the count starts over
 * at 0, as the game resets it — or moves the count up one. The states are
 * (count, champions so far); without Mercy the count changes nothing, so all
 * counts are one state.
 */
export function haulOf(rule: DropRule, count: number, summons: number): Haul {
  const mercy = hasMercy(rule);
  // By count: the chance of each number of champions so far.
  let states = new Map<number, number[]>([[mercy ? count : 0, [1]]]);
  for (let s = 0; s < summons; s++) {
    const next = new Map<number, number[]>();
    const add = (c: number, k: number, p: number) => {
      // A path this unlikely moves no figure shown: it is dropped, which
      // keeps thousands of summons quick.
      if (p < 1e-15) return;
      const row = next.get(c) ?? [];
      row[k] = (row[k] ?? 0) + p;
      next.set(c, row);
    };
    for (const [c, row] of states) {
      const hit = chanceAt(rule, c);
      row.forEach((p, k) => {
        add(0, k + 1, p * hit);
        add(mercy ? c + 1 : 0, k, p * (1 - hit));
      });
    }
    states = next;
  }
  const exactly: number[] = [];
  for (const row of states.values())
    row.forEach((p, k) => (exactly[k] = (exactly[k] ?? 0) + (p ?? 0)));
  let mean = 0;
  exactly.forEach((p, k) => (mean += k * (p ?? 0)));
  // P(at least k), from the top down.
  const atLeast: number[] = [];
  let sum = 0;
  for (let k = exactly.length - 1; k >= 0; k--) atLeast[k] = sum += exactly[k] ?? 0;
  // The largest k reached in all but the low tail, and the smallest k that
  // only the high tail passes.
  const tail = (1 - SPREAD) / 2;
  const reach = (share: number) => {
    let k = 0;
    while (k + 1 < atLeast.length && atLeast[k + 1]! >= share) k++;
    return k;
  };
  let high = 0;
  while ((atLeast[high + 1] ?? 0) > tail) high++;
  return {
    atLeastOne: atLeast[1] ?? 0,
    low: reach(1 - tail),
    high,
    mean,
    sure: reach(CERTAIN),
  };
}

/** How many more summons until one is certain (Mercy reaches 100%), the
 *  next one counted. Null for a rarity without Mercy. */
export function summonsToCertain(rule: DropRule, count: number): number | null {
  if (!hasMercy(rule) || rule.step! <= 0) return null;
  // Smallest n with chance + step × (n − from + 1) ≥ 1, as a count.
  const certainAt = rule.from! - 1 + Math.ceil((1 - rule.chance) / rule.step! - 1e-9);
  return Math.max(0, certainAt - count) + 1;
}

/** How many more summons until Mercy starts adding to the chance, the next
 *  one counted; 0 when it already adds. Null for a rarity without Mercy. */
export function summonsToMercy(rule: DropRule, count: number): number | null {
  if (!hasMercy(rule)) return null;
  return Math.max(0, rule.from! - count);
}

/** Where a count stands on the way to certain: 0 at a fresh count, 1 when
 *  the next summon is certain. A rarity without Mercy measures against
 *  `typical` summons (the count at which one usually came). */
export function progressOf(rule: DropRule, count: number): number {
  const left = summonsToCertain(rule, count);
  if (left == null) {
    const typical = rule.chance > 0 ? 1 / rule.chance : 1;
    return Math.min(1, count / typical);
  }
  const whole = count + left;
  return whole > 0 ? Math.min(1, (count + 1) / whole) : 1;
}

/** The share of the way at which Mercy starts, on the same scale as
 *  `progressOf`. Null for a rarity without Mercy. */
export function mercyMarkOf(rule: DropRule): number | null {
  const whole = summonsToCertain(rule, 0);
  if (whole == null || whole <= 0) return null;
  return Math.min(1, rule.from! / whole);
}

/** The event that gives `kind` its own rules at `nowMs`, if one runs. */
export function eventNow(doc: SummonsDoc, kind: string, nowMs: number): ShardEvent | null {
  return (
    doc.events.find(
      (e) => e.kind === kind && e.fromMs <= nowMs && nowMs < e.toMs && e.rules.length > 0,
    ) ?? null
  );
}

/** The rules a kind summons by at `nowMs`: a running event's rule for a
 *  rarity stands in for the game's own one; a field the event leaves out
 *  keeps the game's value. */
export function rulesNow(doc: SummonsDoc, kind: string, nowMs: number): DropRule[] {
  const base = doc.rules.find((r) => r.kind === kind)?.rules ?? [];
  const ev = eventNow(doc, kind, nowMs);
  if (!ev) return base;
  return base.map((rule) => {
    const over = ev.rules.find((r) => r.rarity === rule.rarity);
    return over
      ? {
          rarity: rule.rarity,
          chance: over.chance,
          step: over.step ?? rule.step,
          from: over.from ?? rule.from,
        }
      : rule;
  });
}

/** The rarities a kind's card shows at `nowMs`, each by the rule it summons
 *  by now. WHICH rarities is decided on the game's own rules, as the backend
 *  counts them (`summons.rs` `add`), so an event's chances never add or drop
 *  a row the counters do not keep. */
export function countedNow(doc: SummonsDoc, kind: string, nowMs: number): DropRule[] {
  const base = doc.rules.find((r) => r.kind === kind)?.rules ?? [];
  const kept = new Set(counted(base).map((r) => r.rarity));
  return rulesNow(doc, kind, nowMs).filter((r) => kept.has(r.rarity));
}

/** A kind's count for a rarity (0 when the app never counted it). */
export const countOf = (doc: SummonsDoc, kind: string, rarity: string): number =>
  doc.counts[kind]?.[rarity] ?? 0;

const EV = gameSurface.leveling.events;
/** The rule actions that pay for summons: shards opened, champions
 *  summoned, champions received. */
const SUMMON_ACTIONS: readonly string[] = [
  EV.shardsOpenAction,
  EV.heroSummonAction,
  EV.heroReceiveAction,
];

/** A running event or tournament that pays points for summons — a
 *  summoning event (shards opened) or a Champion Chase (champions summoned
 *  or received) — with its next milestone (null: every one reached, or none). */
export type SummonEventPoints = { event: GameEvent; next: GameEvent["milestones"][number] | null };

/** The events open at `nowMs` that pay for summons, in the game's order. */
export function summonEvents(events: readonly GameEvent[], nowMs: number): SummonEventPoints[] {
  return events
    .filter(
      (ev) =>
        eventOpen(ev, nowMs) &&
        ev.rules.some((r) => r.points > 0 && SUMMON_ACTIONS.includes(r.action)),
    )
    .map((event) => ({
      event,
      next: event.milestones.find((m) => m.points > event.points) ?? null,
    }));
}
