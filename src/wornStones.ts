// The account's relic inventory as last read, for the relic hovers outside
// the Relics page: a worn relic's gemstones are nowhere else. The Relics page
// hands in every read; the Champions page reads it once when it opens.
import { useSyncExternalStore } from "react";
import type { RelicInventory } from "./api";
import { STONE_BY_ID, type StoneInfo } from "./relics";
import { useApp } from "./state";

/** The gemstones in relic `relicId`, in slot order; none when the
 *  inventory does not hold it. */
export function stonesIn(inv: RelicInventory | null, relicId: number | undefined): StoneInfo[] {
  const relic = relicId == null ? undefined : inv?.relics.find((r) => r.id === relicId);
  return (relic?.sockets ?? []).flatMap((s) => {
    const stone = s.stoneId == null ? undefined : inv?.stones.find((x) => x.id === s.stoneId);
    const kind = stone && STONE_BY_ID.get(stone.typeId);
    return kind ? [kind] : [];
  });
}

// The read remembers whose it is: after an account switch, the old account's
// gemstones never show on the new one's relics.
let last: { account: string; inv: RelicInventory } | null = null;
const listeners = new Set<() => void>();

/** Hands a fresh inventory read of `account` to every relic hover. */
export function publishInventory(account: string, inv: RelicInventory): void {
  last = { account, inv };
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The gemstones in the worn relic `relicId`, as the last read found them. */
export function useWornStones(relicId: number | undefined): StoneInfo[] {
  const { viewAccount } = useApp();
  const read = useSyncExternalStore(subscribe, () => last);
  return stonesIn(read?.account === viewAccount ? read.inv : null, relicId);
}
