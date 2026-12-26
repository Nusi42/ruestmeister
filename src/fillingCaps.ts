// THE CAP A RESOURCE FILLS UP TO (SSOT `fillingResources`): below it a
// figure keeps one decimal, at it the figure is whole. Energy's and Classic
// tokens' caps are SSOT numbers; the Demon Lord's is never typed — the
// key-leg read reports it live (`KeyState.clanBoss.maxKeys`), read once per
// app run the first time a figure asks while the game is connected.

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import gameSurface from "./gameSurface";
import { refId, type ResourceRef } from "./resourceRefs";
import { useApp } from "./state";

type FillingDef = ResourceRef & { cap: number | "clanBoss" };

/** Resource id → its cap, or the live source that states it. */
const CAPS = new Map(
  (gameSurface.fillingResources as FillingDef[]).map((f) => [refId(f), f.cap] as const),
);

let clanBossCap: number | null = null;
let asked = false;
const subs = new Set<() => void>();
const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => void subs.delete(fn);
};

/** The cap of a resource by id: a number, or undefined for one that does
 *  not refill — and for the Demon Lord's keys until the live read lands. */
export function useFillingCap(): (id: string) => number | undefined {
  const { online } = useApp();
  const live = useSyncExternalStore(subscribe, () => clanBossCap);
  useEffect(() => {
    if (!online || asked) return;
    asked = true;
    // One read for the run: the cap is static data, it does not move while
    // the game runs. A failed read asks again the next time online starts.
    api
      .keyLegState([], [])
      .then((s) => {
        clanBossCap = s.clanBoss?.maxKeys ?? null;
        subs.forEach((fn) => fn());
      })
      .catch(() => {
        asked = false;
      });
  }, [online]);
  return useCallback(
    (id: string) => {
      const cap = CAPS.get(id);
      return cap === "clanBoss" ? (live ?? undefined) : cap;
    },
    [live],
  );
}
