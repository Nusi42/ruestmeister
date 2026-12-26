/**
 * The shared machinery behind `tagsSync` and `teamsSync`: one write path per
 * kind of account data, and the signal every account cache listens to.
 *
 * Two module caches hold an `AccountData` — the Optimizer page's session (it
 * outlives the page so a sidebar switch keeps a running search) and
 * `useAccount`'s (the Champions/Gear/Presets/Plans/Settings screens). Each used
 * to write its own edits to the store and see the other's on its next fetch. So
 * a write goes through here instead, and every cache patches itself from the
 * same event in the same tick — the surfaces converge live, not on the next
 * mount.
 *
 * Why a factory rather than two hand-written modules: the two are the same
 * ~40 lines with the noun swapped, and a fix to the settle rule or the pending
 * marker had to be made twice or silently apply to only one of them.
 */

type Listener<T> = (accountId: string, value: T) => void;

export type WritePath<T> = {
  /** The value a refetch of `accountId` should keep, or null when the last
   *  write has settled — the ONE guard against a refetch/write overlap. */
  pendingFor: (accountId: string) => T | null;
  /** Persists the value and tells every cache. Fire-and-forget: callers have
   *  already painted the edit; a failed write is the store's problem, not a
   *  reason to snap the UI back. */
  save: (accountId: string, value: T) => Promise<void>;
  /** Subscribes a cache to writes; returns the unsubscribe. */
  onSaved: (fn: Listener<T>) => () => void;
};

/**
 * `store` persists the value (its resolved value is ignored — only settling
 * matters). `before` runs after the pending marker is set but
 * BEFORE listeners fire — the hook for a side effect that must land in the same
 * tick as the write (the queue re-asking its admission rule on a team edit).
 */
export function writePath<T>(
  store: (accountId: string, value: T) => Promise<unknown>,
  before?: (accountId: string, value: T) => void,
): WritePath<T> {
  const listeners = new Set<Listener<T>>();
  /** The edit still in flight to the store, PER ACCOUNT. A cache rebuilding
   *  itself from a `store_get` that STARTED before the write landed would paint
   *  the pre-edit value back over it, so it re-applies this instead. It lives
   *  here rather than in one cache: a write from ANY surface must survive any
   *  cache's refetch. */
  const pending = new Map<string, T>();

  return {
    pendingFor: (accountId) => pending.get(accountId) ?? null,
    save: (accountId, value) => {
      pending.set(accountId, value);
      before?.(accountId, value);
      for (const fn of listeners) fn(accountId, value);
      const settle = () => {
        // Only the LAST write clears the marker — an older one settling late
        // must not unguard the edit that overtook it.
        if (pending.get(accountId) === value) pending.delete(accountId);
      };
      return store(accountId, value).then(settle, settle);
    },
    onSaved: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
