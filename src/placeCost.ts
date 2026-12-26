// WHAT A BATTLE COSTS, AND WHAT STOPPING DOES TO IT (docs/battle-runs.md).
//
// Two readings of one price: the static one (`api.placeCost`, known before
// anything opens, but blind to whether the stage was won before) and the
// open picker's own (`api.pickerPrice`, the game's figure for THIS battle).
// The picker wins whenever it is open. The rest of the app asks here, so a
// price reads one way on the Play press, in the stop hovers and in the run's
// check before a try.

import type { PickerPriceRow, PlaceCost } from "./api";
import gameSurface, { foldResourceName } from "./gameSurface";
import { resourcesOfSprite } from "./resourceIcons";

export type CostItem = PlaceCost["first"][number];

/** The price that applies now. */
export type PriceNow = {
  charged: PlaceCost["charged"];
  /** What this battle takes; empty = free, or (with `unread`) not read. */
  items: CostItem[];
  /** What a LATER win takes instead, where the static read cannot tell a
   *  first win from a later one; null when both are the same (or the
   *  picker said which). Empty = a later win is free. */
  later: CostItem[] | null;
  /** Part of the price could not be read (Faction Wars' per-faction key). */
  unread: boolean;
  /** Of a `win` price, the items every start takes all the same (the Iron
   *  Twins' energy); empty otherwise. */
  spent: CostItem[];
};

/** What only a victory takes: the items minus those spent at every start. */
export const winOnly = (price: PriceNow): CostItem[] =>
  price.items.filter((i) => !price.spent.some((s) => s.resource === i.resource));

/** The resource key a picker's SPRITE name stands for, among `keys` — the
 *  fold the resource art uses, a feature prefix included: the Iron Twins
 *  picker draws `DoubleAscend_FortressKey` for the account's `FortressKeys`.
 *  A sprite several resources share (`FractionWarKey` for all sixteen crypt
 *  keys) stands for the ONE key among `keys` it begins — so the caller
 *  names the place's own key, never all of them. Null when none matches, or
 *  more than one could. */
export function resourceOfSprite(sprite: string, keys: readonly string[]): string | null {
  // The game's own pairing first (`resourcesOfSprite`), the name fold after.
  const drawn = new Set(resourcesOfSprite(sprite));
  const own = [...new Set(keys)].filter((k) => drawn.has(k));
  if (own.length === 1) return own[0]!;
  const match = (name: string) => {
    const want = foldResourceName(name);
    return keys.find((k) => foldResourceName(k) === want) ?? null;
  };
  const prefix = gameSurface.icons.resourceNameFold.foldPrefixes.find((p) => sprite.startsWith(p));
  const exact = match(sprite) ?? (prefix ? match(sprite.slice(prefix.length)) : null);
  if (exact) return exact;
  const head = foldResourceName(sprite);
  const shared = [...new Set(keys)].filter((k) => foldResourceName(k).startsWith(head));
  return shared.length === 1 ? shared[0]! : null;
}

const sameItems = (a: readonly CostItem[], b: readonly CostItem[]) =>
  a.length === b.length &&
  a.every((x, i) => x.resource === b[i]!.resource && x.amount === b[i]!.amount);

/**
 * The price of the battle about to be fought: the open picker's when there
 * is one (its sprites mapped onto the account's resource keys), else the
 * static one. Null when neither says anything.
 *
 * WHEN it is charged only the static read knows; a picker price with no
 * static one (an arena) is taken as paid at the start — the reading that
 * never promises a Stop saves something it cannot.
 */
export function priceNow(
  cost: PlaceCost | null,
  live: readonly PickerPriceRow[] | null,
  resourceKeys: readonly string[],
): PriceNow | null {
  if (live?.length) {
    const keys = [
      ...(cost?.first ?? []).map((i) => i.resource),
      ...(cost?.later ?? []).map((i) => i.resource),
      ...resourceKeys,
    ];
    const items = live.map((r) => ({
      resource: resourceOfSprite(r.sprite, keys) ?? r.sprite,
      amount: r.amount,
    }));
    // The picker's own amounts (Super Raid included) for what the static
    // read says every start takes.
    const anyway = new Set((cost?.spent ?? []).map((i) => i.resource));
    return {
      charged: cost?.charged ?? "start",
      items,
      later: null,
      unread: false,
      spent: items.filter((i) => anyway.has(i.resource)),
    };
  }
  // A picker showing NO price: free — believed only where the static read
  // allows a free later win (a Doom Tower secret room won before), so a
  // picker that simply draws no price can never make a key look free.
  if (live && cost && !cost.later.length && !cost.unread) {
    return { charged: cost.charged, items: [], later: null, unread: false, spent: [] };
  }
  if (!cost) return null;
  return {
    charged: cost.charged,
    items: cost.first,
    later: sameItems(cost.first, cost.later) ? null : cost.later,
    unread: cost.unread,
    spent: cost.spent,
  };
}

/** What STOP does to the price: `kept` (a give-up is no win, and nothing
 *  is accepted), `spent` (paid when the battle started), or `closeGame` —
 *  the Demon Lord, where only closing the game before the battle ends keeps
 *  it. */
export function stopKeeps(charged: PlaceCost["charged"]): "kept" | "spent" | "closeGame" {
  switch (charged) {
    case "win":
    case "accept":
      return "kept";
    case "start":
      return "spent";
    case "finish":
      return "closeGame";
  }
}

/** Whether STOP at a place of this price closes the game (the Demon Lord) —
 *  `stopKeeps`, the same rule the run console's Stop reads. */
export const stopClosesGame = (cost: Pick<PlaceCost, "charged"> | null | undefined) =>
  cost != null && stopKeeps(cost.charged) === "closeGame";

/**
 * HOW MANY BATTLES' WORTH the next battle is fought at, out of `room` (what
 * may still be spent) at `per` a normal battle: `raid` (the Super Raid
 * factor) while the room pays for that, one normal battle where only that
 * fits — the last battle drops Super Raid, so the energy ends closer to 0
 * (the least energy wins) — and 0 where not even one
 * fits. The Farm's run and a battle run "until it runs out" both ask here.
 */
export const raidTimes = (room: number, per: number, raid: number): number =>
  room >= per * raid ? raid : room >= per ? 1 : 0;

/** `raidTimes` for a whole price: the fewest any of its items allows. */
export const raidTimesOf = (
  items: readonly CostItem[],
  have: Readonly<Record<string, number>>,
  raid: number,
): number => Math.min(raid, ...items.map((i) => raidTimes(have[i.resource] ?? 0, i.amount, raid)));

/**
 * The open picker's price where it is the next battle's: not at a picker with
 * the Super Raids box (`box`), which the start sets afterwards — it may still
 * be ticked from the last battle and show x2 — unless
 * the static price does not read.
 */
export const pickerPriceFor = (
  live: readonly PickerPriceRow[] | null,
  cost: PlaceCost | null,
  box: boolean,
): readonly PickerPriceRow[] | null => (box && cost && !cost.unread ? null : live);

/**
 * CAN THE NEXT BATTLE BE PAID FOR, and at which Super Raid setting — asked
 * before EVERY start a run makes, the first one and each one after it
 * (fought again from the result screen or re-entered), with the account's
 * resources read just then. `short` is what the account lacks: the run ends
 * there, before the game is asked — a start it cannot pay for opens the
 * game's energy refill window instead of a battle.
 *
 * `cost` is the static price at the run's switches; `costOne` a normal
 * battle's, read only where Super Raid is asked. Where it is, the open
 * picker's price is not used: it follows the box as it stands, and the start
 * sets the box afterwards. The same holds without Super Raid at a picker that
 * has the box (`pickerPriceFor`). A run with no count (`untilOut`: until the energy
 * runs out) drops Super Raid for a battle only a normal one fits
 * (`raidTimes`).
 */
export function payNext(p: {
  cost: PlaceCost | null;
  costOne: PlaceCost | null;
  live: readonly PickerPriceRow[] | null;
  have: Readonly<Record<string, number>> | null;
  superRaid: boolean;
  /** The picker has the Super Raids box, which the start sets. */
  box?: boolean;
  untilOut: boolean;
  raid: number;
}): { superRaid: boolean; short: CostItem | null } {
  const keys = Object.keys(p.have ?? {});
  const shortAt = (price: PriceNow | null) =>
    p.have && price ? shortOf(price.items, p.have) : null;
  if (!p.superRaid) {
    const live = pickerPriceFor(p.live, p.cost, p.box === true);
    return { superRaid: false, short: shortAt(priceNow(p.cost, live, keys)) };
  }
  const one = p.untilOut ? priceNow(p.costOne, null, keys) : null;
  if (one && p.have && raidTimesOf(one.items, p.have, p.raid) < p.raid)
    return { superRaid: false, short: shortAt(one) };
  return { superRaid: true, short: shortAt(priceNow(p.cost, null, keys)) };
}

/** The first resource the account holds too little of for `items`. */
export function shortOf(
  items: readonly CostItem[],
  have: Readonly<Record<string, number>>,
): CostItem | null {
  return items.find((i) => (have[i.resource] ?? 0) < i.amount) ?? null;
}
