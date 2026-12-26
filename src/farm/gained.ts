/**
 * What a farm run brought in besides gear and silver, for History
 * (`docs/farm-spec.md`, "Runs"): the account's stock before and after, with
 * what the run itself used added back.
 */
import { api, type AccountBoard, type HeroScrolls } from "../api";
import gameSurface from "../gameSurface";
import { ITEMS, RESOURCE_ICONS, SHARDS } from "../resourceIcons";
import { resourceGroupOf } from "../resourceRefs";
import type { ItemCount, SpentEntry } from "./model";
import { brewItem } from "./roster";

export type Stock = Pick<AccountBoard, "resources" | "shards">;

/** The account's stock now; null when it does not read, or the game plays
 *  another account. */
export async function stockNow(accountId: string): Promise<Stock | null> {
  try {
    const [board, always] = await Promise.all([
      api.accountBoard(),
      api.heldItems(gameSurface.stageDrops.chaosItems),
    ]);
    const live = board.account.social_id;
    if (live != null && live !== accountId) return null;
    // Chaos Dust and Powder: items the Home board does not show.
    return { resources: board.resources, shards: { ...board.shards, ...always } };
  } catch {
    return null;
  }
}

/** The scrolls each champion won since their first read, by kind. */
export class ScrollLog {
  private readonly first = new Map<number, HeroScrolls["got"]>();
  private readonly last = new Map<number, HeroScrolls["got"]>();

  has(id: number): boolean {
    return this.first.has(id);
  }

  note(read: readonly HeroScrolls[]): void {
    for (const { id, got } of read) {
      if (!this.first.has(id)) this.first.set(id, got);
      this.last.set(id, got);
    }
  }

  /** Who won any, the first one read first. */
  won(): { id: number; got: Record<string, number> }[] {
    return [...this.last].flatMap(([id, now]) => {
      const got = Object.entries(now)
        .map(([kind, n]) => [kind, n - (this.first.get(id)?.[kind] ?? 0)] as const)
        .filter(([, n]) => n > 0);
      return got.length ? [{ id, got: Object.fromEntries(got) }] : [];
    });
  }
}

/** The resource groups battles fill. The others refill by the clock, are
 *  bought or have a line of their own (energy, silver). */
const FARMED = new Set(["potions", "souls", "forge", "gearAscension", "relics"]);
const isFarmed = (id: string): boolean => FARMED.has(resourceGroupOf(id)?.id ?? "");

/** The chicken of a rank. */
export const chickenItem = (grade: number): string =>
  (gameSurface.leveling.chickenItems as Record<string, string>)[grade]!;

/** The chickens, brews and XP Barrels these entries used. */
export function usedItems(spent: readonly SpentEntry[]): ItemCount[] {
  const out = new Map<string, number>();
  const add = (item: string, n: number) => n && out.set(item, (out.get(item) ?? 0) + n);
  for (const s of spent) {
    if (s.k === "rankUp" && s.chickens) add(chickenItem(s.hero.grade), s.chickens);
    if (s.k === "brewed") add(brewItem(s.affinity), s.count);
  }
  return [...out].map(([item, count]) => ({ item, count }));
}

/** What the game's table does not number comes last. */
const rank = (x: { order: number } | undefined) => x?.order ?? Number.MAX_SAFE_INTEGER;

/** What there is more of than before, the run's own use added back, in the
 *  game's order. */
export function itemsGained(
  before: Stock,
  after: Stock,
  spent: readonly SpentEntry[],
): ItemCount[] {
  const used = new Map(usedItems(spent).map((x) => [x.item, x.count]));
  const more = (
    from: Record<string, number>,
    to: Record<string, number>,
    order: Record<string, { order: number } | undefined>,
  ): ItemCount[] =>
    [...new Set([...Object.keys(to), ...Object.keys(from)])]
      .map((item) => ({
        item,
        count: Math.round((to[item] ?? 0) - (from[item] ?? 0) + (used.get(item) ?? 0)),
      }))
      .filter((x) => x.count > 0)
      .sort((a, b) => rank(order[a.item]) - rank(order[b.item]));
  return [
    ...more(before.resources, after.resources, RESOURCE_ICONS).filter((x) => isFarmed(x.item)),
    ...more(before.shards, after.shards, { ...ITEMS, ...SHARDS }),
  ];
}
