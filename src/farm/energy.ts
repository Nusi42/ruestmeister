/**
 * Energy for a run (`docs/farm-spec.md`, "Energy"): how much the farm still
 * needs, and which item of the inbox is taken next. Pure: the run reads the
 * game and takes one item at a time, only when a battle cannot be paid.
 */
import type { EnergyItem } from "../api";
import gameSurface from "../gameSurface";
import { refId } from "../resourceRefs";
import { DAY_MS } from "../timeUnits";
import type { FarmRun, StopRule } from "./model";
import type { Bill } from "./plan";
import { GEMS_PER_REFILL } from "./potions";
import { progress, type EventNow, type OneBattle, type StopCounters } from "./stop";

/** The cap energy refills to by itself at the top account level: what one
 *  flask or bought refill gives there (SSOT `fillingResources`). */
const ENERGY_CAP = Number(
  gameSurface.fillingResources.find((f) => refId(f) === gameSurface.leveling.energyMember)?.cap,
);

/** An item that runs out within this many days goes first. */
export const SOON_DAYS = 14;

/** Whether the settings let the run take any energy beyond what is held. */
export const mayRefill = (use: FarmRun["refill"]): boolean =>
  use.flasks !== 0 || use.packs || use.gems !== 0;

/** The inbox items the settings let the run take, `flasks` used so far. */
export function allowedItems(
  items: readonly EnergyItem[],
  use: FarmRun["refill"],
  flasks: number,
  now: number,
): EnergyItem[] {
  const left = use.flasks == null ? Infinity : Math.max(0, use.flasks - flasks);
  const byEnd = items
    .filter((x) => x.tillMs == null || x.tillMs > now)
    .sort((a, b) => (a.tillMs ?? Infinity) - (b.tillMs ?? Infinity));
  return [
    ...byEnd.filter((x) => x.flask).slice(0, left),
    ...(use.packs ? byEnd.filter((x) => !x.flask) : []),
  ];
}

/**
 * The item to take next from the allowed ones; null when there is none.
 * What runs out soon goes first. Then the biggest pack the run uses up whole
 * (`short`: what it still needs past the energy held; 0 when unknown), then a
 * flask, then the smallest pack. Energy above the account's cap stops the
 * game's own refill, so a pack is not opened for a few battles.
 */
export function nextItem(
  allowed: readonly EnergyItem[],
  short: number,
  now: number,
): EnergyItem | null {
  const first = (list: EnergyItem[], key: (x: EnergyItem) => number) =>
    list.reduce<EnergyItem | null>((m, x) => (m && key(m) <= key(x) ? m : x), null);
  const end = (x: EnergyItem) => x.tillMs ?? Infinity;
  const packs = allowed.filter((x) => !x.flask);
  return (
    first(
      allowed.filter((x) => end(x) - now <= SOON_DAYS * DAY_MS),
      end,
    ) ??
    first(
      packs.filter((x) => x.energy <= short),
      (x) => -x.energy,
    ) ??
    first(
      allowed.filter((x) => x.flask),
      end,
    ) ??
    first(packs, (x) => x.energy)
  );
}

/**
 * The energy a farm still needs until its first stop rule that can be counted;
 * null when none can. `energyPer` is a normal battle's, `times` what a battle
 * of the farm costs of it, `one` what a normal battle brings, `scrollWins` the
 * normal wins a masteries farm still needs (null: not counted), `limitLeft`
 * what the run may still spend.
 */
export function energyNeeded(p: {
  rules: readonly StopRule[];
  counters: StopCounters;
  events: EventNow[];
  one: OneBattle;
  bill: Bill | null;
  scrollWins: number | null;
  energyPer: number;
  times: number;
  limitLeft: number | null;
}): number | null {
  const of = (rule: StopRule): number | null => {
    switch (rule.kind) {
      case "battles":
        return Math.max(0, rule.count - p.counters.battles) * p.energyPer * p.times;
      case "goalsMet":
      case "allMaxLevel":
        if (rule.kind === "allMaxLevel" && p.scrollWins != null)
          return Number.isFinite(p.scrollWins) ? p.scrollWins * p.energyPer : null;
        // The bill counts only up to a rank-up it cannot make: nobody is left
        // to level there, but a goal short of food is never met.
        return p.bill && (rule.kind === "allMaxLevel" || !p.bill.shortages.length)
          ? p.bill.totals.energy
          : null;
      case "potionsGained": {
        const gained = p.counters.potionsGained;
        const wins = Object.entries(rule.counts).map(([id, n]) => {
          const left = Math.max(0, n - (gained?.[id] ?? 0));
          return left ? left / (p.one.potions[id] ?? 0) : 0;
        });
        const most = Math.max(0, ...wins);
        return gained && Number.isFinite(most) ? Math.ceil(most) * p.energyPer : null;
      }
      case "silverGained":
      case "eventPoints":
      case "eventTarget": {
        const per = rule.kind === "silverGained" ? p.one.silver : p.one.points[rule.eventId];
        const at = progress(rule, p.counters, p.events);
        return per && per > 0 && at
          ? Math.ceil(Math.max(0, at.target - at.now) / per) * p.energyPer
          : null;
      }
      default:
        return null;
    }
  };
  // The limit pays for whole battles only: a rest too small for one is not spent.
  const limit =
    p.limitLeft == null ? null : Math.floor(Math.max(0, p.limitLeft) / p.energyPer) * p.energyPer;
  const known = [limit, ...p.rules.map(of)].filter((n) => n != null);
  return known.length ? Math.min(...known) : null;
}

/** What a run takes, source by source. */
export interface EnergyUse {
  /** Of the energy held. */
  held: number;
  flasks: EnergyItem[];
  packs: EnergyItem[];
  /** Gem refills bought, and the energy they give. Infinity: no limit, and
   *  the gems held were not read. */
  refills: number;
  fromGems: number;
  /** The energy of the battles none of it pays for; 0 when all are paid. */
  short: number;
}

/**
 * What a run that needs `need` energy takes, and from where: the run's own
 * loop (`paid` in `run.tsx`) played ahead, one item at a time by `nextItem`,
 * gems once no allowed item is left. `need` null: nothing counts the run, so it
 * takes everything the settings allow. `energyPer` is a normal battle's,
 * `times` what a battle of the farm costs of it; `gemsHeld` null: not read.
 * The energy that refills by itself meanwhile is left out.
 */
export function energyUse(p: {
  need: number | null;
  energyPer: number;
  times: number;
  held: number;
  items: readonly EnergyItem[];
  use: FarmRun["refill"];
  gemsHeld: number | null;
  now: number;
}): EnergyUse {
  let rest = allowedItems(p.items, p.use, 0, p.now);
  const gems = Math.min(p.use.gems ?? Infinity, p.gemsHeld ?? Infinity);
  const canBuy = Math.floor(gems / GEMS_PER_REFILL);
  // ponytail: without a flask in the Inbox to read it from, a refill counts as
  // the top account level's energy cap; read the account's cap if that matters.
  const perRefill = p.items.find((x) => x.flask)?.energy ?? ENERGY_CAP;
  const split = (list: EnergyItem[]) => ({
    flasks: list.filter((x) => x.flask),
    packs: list.filter((x) => !x.flask),
  });
  const own = Math.max(0, Math.floor(p.held));
  if (p.need == null || p.energyPer <= 0)
    return {
      held: own,
      ...split(rest),
      refills: canBuy,
      fromGems: canBuy * perRefill,
      short: 0,
    };
  const taken: EnergyItem[] = [];
  let refills = 0;
  let have = own;
  let left = Math.ceil(Math.max(0, p.need) / p.energyPer);
  while (left > 0) {
    const units = Math.min(p.times, left);
    const battles = Math.floor(have / (units * p.energyPer));
    if (battles > 0) {
      const paid = Math.min(Math.floor(left / units), battles) * units;
      have -= paid * p.energyPer;
      left -= paid;
      continue;
    }
    const item = nextItem(rest, left * p.energyPer - have, p.now);
    if (item) {
      rest = rest.filter((x) => x !== item);
      taken.push(item);
      have += item.energy;
    } else if (refills < canBuy) {
      refills += 1;
      have += perRefill;
    } else {
      // Nothing more to take: normal battles with what is left.
      const singles = Math.floor(have / p.energyPer);
      left -= singles;
      break;
    }
  }
  return {
    held: Math.min(own, Math.ceil(p.need)),
    ...split(taken),
    refills,
    fromGems: refills * perRefill,
    short: left * p.energyPer,
  };
}

/** All the energy a run takes of its sources. */
export const energyOf = (use: EnergyUse): number =>
  use.held + use.fromGems + [...use.flasks, ...use.packs].reduce((n, x) => n + x.energy, 0);
