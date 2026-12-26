/**
 * Which stages the account can play, for the Farm's place picker: on a
 * campaign or dungeon ladder, the stages won and the next one
 * (SSOT `areas.lifetimeResults`). Every other place is no farm place:
 * the app cannot tell whether the account can play it.
 * The Event Dungeon is a farm place while its event runs
 * (`lifetimeResults.eventWindows`): the read leaves it out while it is closed.
 */
import { useEffect } from "react";
import { api, type LadderAsk, type LadderBest } from "../api";
import gameSurface from "../gameSurface";
import { REGION_BY_KEY } from "../optimizer/model";
import { useKeyedResult } from "../uiSession";

const LIFETIME = gameSurface.areas.lifetimeResults;
const ORDER = gameSurface.areas.difficultyOrder;

/** Whether a region is open only during an event. */
export const opensByEvent = (region: string): boolean => region in LIFETIME.eventWindows;

/** The ladders in the order they are won, one list per chain: a ladder
 *  with nothing won opens only once the one before it is won to its end. */
const CHAINS: LadderAsk[][] = (() => {
  const regions = [...REGION_BY_KEY.values()].filter(
    (r) =>
      LIFETIME.areas.includes(r.area) &&
      (!LIFETIME.exceptRegions.includes(r.key) || opensByEvent(r.key)),
  );
  const ladder = (key: string, d: string): LadderAsk => ({
    region: key,
    difficulty: d,
    ids: REGION_BY_KEY.get(key)!.difficulties[d]!.ids,
  });
  const spans = (area: string) => LIFETIME.tiersSpanRegions.includes(area);
  return [
    ...LIFETIME.tiersSpanRegions.map((area) =>
      ORDER.flatMap((d) =>
        regions.filter((r) => r.area === area && r.difficulties[d]).map((r) => ladder(r.key, d)),
      ),
    ),
    ...regions
      .filter((r) => !spans(r.area))
      .map((r) => ORDER.filter((d) => r.difficulties[d]).map((d) => ladder(r.key, d))),
  ];
})();

/** Every ladder the read asks about. */
export const REACH_LADDERS: LadderAsk[] = CHAINS.flat();

/** How many stages of a ladder a farm can play; 0 = none. */
export type Reach = (region: string, difficulty: string) => number;

const keyOf = (region: string, difficulty: string) => `${region}|${difficulty}`;

/** Nothing read yet: every stage of every ladder that is always open. */
const WHOLE = new Map(
  REACH_LADDERS.filter((l) => !opensByEvent(l.region)).map((l) => [
    keyOf(l.region, l.difficulty),
    l.ids.length,
  ]),
);
export const unreadReach: Reach = (region, difficulty) => WHOLE.get(keyOf(region, difficulty)) ?? 0;

/** The reach from the highest stage won per ladder. */
export function reachFrom(won: LadderBest[]): Reach {
  const best = new Map(won.map((w) => [keyOf(w.region, w.difficulty), w.best]));
  const out = new Map<string, number>();
  for (const chain of CHAINS) {
    // An event's region is in the answer only while it is open.
    let open = !opensByEvent(chain[0]!.region) || won.some((w) => w.region === chain[0]!.region);
    for (const l of chain) {
      const b = best.get(keyOf(l.region, l.difficulty)) ?? 0;
      out.set(keyOf(l.region, l.difficulty), b > 0 ? Math.min(l.ids.length, b + 1) : open ? 1 : 0);
      open = b >= l.ids.length;
    }
  }
  return (region, difficulty) => out.get(keyOf(region, difficulty)) ?? 0;
}

/** The account's reach, read once per account; `unreadReach` until then and
 *  when the game does not answer. */
export function useReach(accountId: string | null): Reach {
  const [reach, setReach] = useKeyedResult<Reach>();
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void api.stagesWon(REACH_LADDERS).then(
      (won) => alive && won && setReach(accountId, reachFrom(won)),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [accountId, setReach]);
  return (accountId && reach(accountId)) || unreadReach;
}
