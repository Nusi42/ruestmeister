// UI state that lives as long as the APP, not the screen: filters, sort
// orders and view toggles keep their setting when a screen unmounts or a
// dialog closes, and come back exactly as left.
// Deliberately NOT persisted to disk — a fresh launch starts from the
// configured defaults. Every surface passes its own key, so a dialog's
// filter never bleeds into the screen's (e.g. `champTable:dialog` vs
// `champTable:page`).

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";

import { api } from "./api";

const store = new Map<string, unknown>();
/** The mounted readers of a key, for `sendSessionState`. */
const readers = new Map<string, Set<(v: unknown) => void>>();
/** Adds a mounted reader of `key`; answers how to take it away again. */
function addReader(key: string, read: (v: unknown) => void): () => void {
  const set = readers.get(key) ?? new Set();
  readers.set(key, set);
  set.add(read);
  return () => void set.delete(read);
}

/** `useState` whose value survives unmount, keyed by surface. The initial
 *  value applies only the first time a key is ever used; after that the
 *  retained value wins. Two simultaneously mounted users of one key do NOT
 *  sync live — keys are meant to be one-surface-at-a-time. */
export function useSessionState<T>(
  key: string,
  initial: () => T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (store.has(key) ? (store.get(key) as T) : initial()));
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (v) => {
      setValue((prev) => {
        const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
        store.set(key, next);
        return next;
      });
    },
    [key],
  );
  // An outside jump (`sendSessionState`) moves a surface already mounted.
  useEffect(() => addReader(key, (v) => setValue(v as T)), [key]);
  return [value, set];
}

/**
 * `useSessionState` when `key` is given, plain `useState` when it is null.
 *
 * For state a surface retains on ONE variant and not another: the Champions
 * screen keeps its selection and scroll across a remount, while the champion
 * PICKER built from the same component must not — it opens to ask one
 * question, and last time's ticks would be answers the user never gave.
 *
 * A conditional `useSessionState` call is not an option (hooks cannot be
 * called conditionally), so both live here and the key chooses which answers.
 */
export function useRetainedState<T>(
  key: string | null,
  initial: () => T,
): [T, Dispatch<SetStateAction<T>>] {
  const [retainedValue, setRetained] = useSessionState<T>(key ?? "", initial);
  const [local, setLocal] = useState<T>(initial);
  // A surface never switches between retained and per-mount mid-life (the
  // key comes from its variant), so picking the pair outright is safe — and
  // both setters are referentially stable, so the chosen one is too: call
  // sites keep it out of dependency arrays exactly as they would
  // `useState`'s.
  return key == null ? [local, setLocal] : [retainedValue, setRetained];
}

/** Whether a key already carries a retained value — lets a one-time
 *  config-adoption effect run only on a surface's first-ever mount, never
 *  clobbering what the user set there since. */
export function hasSessionState(key: string): boolean {
  return store.has(key);
}

/** Another surface's retained value, read while that surface is NOT
 *  mounted (one page is mounted at a time). `undefined` = never set. */
export function peekSessionState<T>(key: string): T | undefined {
  return store.get(key) as T | undefined;
}

/** Writes a retained value no mounted surface reads — a note one page
 *  leaves for another (`peekSessionState`), without a re-render. */
export function putSessionState<T>(key: string, value: T): void {
  store.set(key, value);
}

/** `putSessionState` that also moves a mounted surface reading the key —
 *  an agent tool opening a view on a page that may already show. */
export function sendSessionState<T>(key: string, value: T): void {
  store.set(key, value);
  readers.get(key)?.forEach((read) => read(value));
}

/** A value kept by others (`sendSessionState`), read by a mounted surface: it
 *  draws again when one lands. A plain `peekSessionState` in a render is a
 *  read React does not see, and the compiler keeps its first answer.
 *  `undefined` = never set. */
export function useSentState<T>(key: string): T | undefined {
  const subscribe = useCallback((changed: () => void) => addReader(key, changed), [key]);
  return useSyncExternalStore(subscribe, () => store.get(key) as T | undefined);
}

/** The saved team the Battle page played a LIVE battle as, with that
 *  battle's start (the recorder's `started_ms`): the Teams page opens on it
 *  once per battle. */
export type BattleFightTeam = { teamId: string; fight: number };
export const BATTLE_FIGHT_TEAM_KEY = "battle:fightTeam";

/** Arena stats' arena and view, kept for the session: another page opens
 *  it on one (the Routine page's chances link). */
export const ARENA_KIND_KEY = "arena:kind";
export const ARENA_TAB_KEY = "arena:tab";

/** The last answer of each `keep` name of `useKeyedResult`. */
const kept = new Map<string, unknown>();

/**
 * A value fetched FOR something — a champion, a piece, an account, a filter —
 * that must read as "not loaded yet" the instant that something changes.
 *
 * The naive shape is a `useState` the fetching effect resets first
 * (`setX(null)` then fetch). That paints one frame of the PREVIOUS subject's
 * data, and the reset is a synchronous setState inside an effect, so React
 * re-renders twice per change.
 *
 * Here the value is stored WITH the key it was fetched for and read back
 * through the current key: a changed key reads `null` in the very same render,
 * with no extra pass. Pair it with an effect that fetches and calls `set(key,
 * value)` — the async resolution is what makes it safe.
 *
 *     const [rows, setRows] = useKeyedResult<Row[]>();
 *     const key = `${accountId}:${championId}`;
 *     useEffect(() => {
 *       let alive = true;
 *       void api.rows(championId).then((r) => alive && setRows(key, r));
 *       return () => { alive = false; };
 *     }, [key, championId]);
 *     const current = rows(key);   // null until THIS key's fetch lands
 */
export function useKeyedResult<T>(
  opts: {
    /** The SUBJECT a key is about — for an `${account}|${epoch}` key, the
     *  account (`subjectOfEpochKey`). With it, `read` keeps answering with
     *  the subject's LAST value while a newer key for the same subject is
     *  in flight, and only a new subject reads as "no answer yet". The sync
     *  poll bumps the epoch whenever the store moves; a screen that read
     *  null for every bump went blind for the refetch window — the Gear
     *  screen dropped to its loading line, and the build-protection set
     *  emptied under the sell guard. Pass a
     *  module-level function, so the callbacks stay stable. */
    subjectOf?: (key: string) => string;
    /** An answer from an earlier mount to start from — a cache the caller
     *  keeps — so a remount paints at once instead of waiting on a fetch it
     *  already made. */
    initial?: () => { key: string; value: T } | null;
    /** Keeps the LAST answer under this name for the whole session, so a
     *  remount paints it at once and the refetch replaces it behind the
     *  scenes: a screen opened a second time never starts blank and then
     *  moves what is shown. ONE entry per name (a module-level literal, never
     *  built from an id), holding the key it was read for: the key names the
     *  account, so an answer is read back only for its own key, or — with
     *  `subjectOf` — for the same subject, exactly as within one mount. */
    keep?: string;
  } = {},
): [
  read: (key: string) => T | null,
  write: (key: string, value: T) => void,
  /** Whether `read(key)` would answer at all — for a value that is
   *  legitimately null. */
  settled: (key: string) => boolean,
] {
  const { subjectOf, initial, keep } = opts;
  const [held, setHeld] = useState<{ key: string; value: T } | null>(
    () =>
      initial?.() ??
      (keep != null ? ((kept.get(keep) as { key: string; value: T }) ?? null) : null),
  );
  const settled = useCallback(
    (key: string) =>
      held != null &&
      (held.key === key || (subjectOf != null && subjectOf(held.key) === subjectOf(key))),
    [held, subjectOf],
  );
  const read = useCallback(
    (key: string) => (held != null && settled(key) ? held.value : null),
    [held, settled],
  );
  const write = useCallback(
    (key: string, value: T) => {
      if (keep != null) kept.set(keep, { key, value });
      setHeld({ key, value });
    },
    [keep],
  );
  return [read, write, settled];
}

/** The subject of an `${subject}|${epoch}` key — the shape every
 *  sync-epoch-keyed fetch on this app uses. */
export const subjectOfEpochKey = (key: string): string => key.slice(0, key.lastIndexOf("|"));

/** The subject of an `${account}|${rest}` key whose REST may hold bars of
 *  its own (a version made of several counts): everything before the FIRST
 *  bar. `subjectOfEpochKey` would take a count into the subject, and every
 *  move of it would read as a new account — "not loaded yet" again. */
export const subjectOfLeadKey = (key: string): string => {
  const bar = key.indexOf("|");
  return bar < 0 ? key : key.slice(0, bar);
};

/** For a read whose every key is about the same thing, so the last answer
 *  always stands until the next one lands. */
export const oneSubject = (): string => "";

/**
 * How long a background fetch waits before it actually asks.
 *
 * These fetches are debounced because a slider drag would otherwise fire one
 * request per pixel. But a CHAMPION SWITCH is not a drag — it is one discrete
 * event that can never repeat faster than the user can click, and making it
 * serve the drag's debounce added a flat delay to every pick for no benefit
 * ("the update of the tabs takes a bit").
 *
 * So the delay follows the SUBJECT, not the key: same subject and a changed
 * key means the settings moved (debounce), a changed subject means the user
 * picked someone else (go now). Returns a delay rather than firing anything,
 * so each effect keeps owning its own request and cancellation.
 *
 *     const delay = useSubjectDebounce(String(championId), 250);
 *     useEffect(() => {
 *       const t = window.setTimeout(() => { ... }, delay());
 *       return () => window.clearTimeout(t);
 *     }, [key, delay]);
 *
 * `delay()` is read INSIDE the effect body, never in its dependency list: it
 * is stable across renders, so an effect re-running for a settings change
 * still sees the current subject rather than a captured one.
 */
export function useSubjectDebounce(subject: string, ms: number): () => number {
  const seenRef = useRef(subject);
  return useCallback(() => {
    const switched = seenRef.current !== subject;
    seenRef.current = subject;
    return switched ? 0 : ms;
  }, [subject, ms]);
}

/**
 * ONE retry policy for background UI fetches that can come back *preempted* —
 * answered with "a newer request or a run superseded me", which is not data
 * and not an error either. The backend cancels such work by generation tag
 * (the optimizer's ceiling scans, the roster damage sweep), so the caller
 * gets a well-formed reply carrying `complete: false`.
 *
 * Those need a retry, because the effect that asked will NOT re-run on its
 * own: every input is unchanged, so a swallowed preempt leaves the surface
 * pending forever (the Stats tab's Reachable column
 * stuck on "…" after leaving and re-entering the page).
 *
 * It is BOUNDED on purpose. A preempt that keeps repeating is a race we are
 * losing to something that legitimately outranks us — a starting run, a fast
 * champion switch — and spinning on it would put a background sweep in
 * permanent competition with the work the user is actually waiting on. After
 * the last attempt the honest outcome is the empty surface, not another scan.
 */
export const RETRY_ATTEMPTS = 3;

/** Long enough for the preempting request to finish claiming its generation,
 *  short enough that the wait still reads as loading rather than a stall. */
export const RETRY_DELAY_MS = 400;

/** Waits for the next painted frame. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/** Waits `ms` — the app's one timer wait (`await sleep(RETRY_DELAY_MS)`
 *  between attempts, a run's poll). Resolves on a timer, so a caller that has
 *  gone stale must re-check its own flag after awaiting. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * The value a `useKeyedResult` read last ANSWERED with, kept across a key
 * change so a pending fetch can be drawn as "this, being refreshed" rather
 * than as nothing.
 *
 * `useKeyedResult` deliberately reads `null` the instant its key changes —
 * that is what stops the previous subject's data being shown as the new
 * subject's. But a surface that UNMOUNTS on `null` collapses to nothing and
 * re-lays out the page twice per edit, once on the way down and once on the
 * way back (the Scenario tab's effect tables). Held
 * beside the live read, the stale value is what keeps the geometry:
 *
 *     const rows = readRows(key);            // null while fetching
 *     const shown = useLastGood(rows);       // the previous answer meanwhile
 *     <PendingShell pending={rows == null}>{shown && <Rows rows={shown} />}</PendingShell>
 *
 * It is explicitly NOT a cache: it holds ONE value, has no key of its own, and
 * must never be read as though it described the current subject. Anything that
 * states a fact about the current key (a count, a verdict, a total) reads the
 * live value; only geometry reads this one.
 */
export function useLastGood<T>(value: T | null): T | null {
  const [held, setHeld] = useState<T | null>(value);
  if (value != null && value !== held) setHeld(value);
  return value ?? held;
}

/**
 * [`useLastGood`] that lets go when `subject` changes — for a list whose
 * MEMBERS belong to the subject while only their numbers follow the rest of
 * the key. A champion's skill list is the case: an enemy or skill edit
 * re-profiles the same skills, so the picker keeps working on the held rows
 * for the moment the refetch takes, instead of greying out to "…" on every
 * edit. Another champion is another list, so a switch reads `null` at once,
 * as `useKeyedResult` does.
 */
export function useLastGoodFor<T>(value: T | null, subject: string): T | null {
  const [held, setHeld] = useState<{ subject: string; value: T } | null>(null);
  if (value != null && (held?.value !== value || held.subject !== subject)) {
    setHeld({ subject, value });
  }
  return value ?? (held?.subject === subject ? held.value : null);
}

/** The value held, while the one read again says the same: a poll that hands
 *  out a fresh copy every tick redraws every screen that reads it — the
 *  Battle page among them, slowing a play-ahead that shares its thread
 *  (measured). Use as `setX((prev) => keepIfSame(prev, next))`. */
export function keepIfSame<T>(prev: T, next: T): T {
  return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
}

/** A `memo` comparator: every prop by identity, except the ones a parent
 *  rebuilds on every render, which `byValue` compares by what they hold. */
export function propsEqual<P extends object>(byValue: {
  [K in keyof P]?: (a: P[K], b: P[K]) => boolean;
}): (a: P, b: P) => boolean {
  return (a, b) => {
    const keys = Object.keys(a) as (keyof P)[];
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => a[k] === b[k] || (byValue[k]?.(a[k], b[k]) ?? false))
    );
  };
}

/**
 * The running build's version, fetched once per app run and shared by every
 * caller (the masthead and the About dialog both name it).
 *
 * It is a BUILD CONSTANT, not live game state, so it belongs neither in the
 * app store nor in a per-screen effect: the first hook to mount pays the one
 * round trip and everything mounted after it reads the answer synchronously.
 * Null means "not known yet" and also "the call failed" — a version is a
 * caption, and a surface that cannot get one simply stays quiet about it.
 */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(appVersion);
  useEffect(() => {
    if (appVersion != null) return;
    let live = true;
    // One flight for the whole app: a second hook mounting mid-request joins
    // the promise already in the air rather than asking again. A FAILED
    // flight is dropped rather than cached — the backend is routinely not up
    // yet at first mount, and holding the rejection would leave the masthead
    // and the About caption blank for the rest of the session over one early
    // miss. The next surface to mount simply asks again.
    appVersionFlight ??= api.appVersion().then((v) => (appVersion = v));
    void appVersionFlight
      .then((v) => {
        if (live) setVersion(v);
      })
      .catch(() => {
        appVersionFlight = null;
      });
    return () => {
      live = false;
    };
  }, []);
  return version;
}

let appVersion: string | null = null;
let appVersionFlight: Promise<string> | null = null;

/**
 * A callback with ONE identity for the component's whole life that always
 * runs the LATEST `fn` — for handing a host's fresh-per-render closure to a
 * memoized child without breaking its memo.
 *
 * The memoized cells of the virtualized grids are the case: the roster's
 * `selectRow` closes over the selection, the mode and the anchor, and it is
 * rebuilt on every render of a host that re-renders on every scroll event —
 * passed straight through, every cell's props change every frame and the
 * memo skips nothing. Threading `useCallback` up through the whole chain of
 * helpers would work too, and would be a dependency list on every one of
 * them for a callback whose identity nobody but the memo cares about.
 *
 * The latest closure is stored in a layout effect, not during render (a
 * render that gets discarded must not leave its closure behind), so the
 * stable wrapper is only ever called from EVENTS — a click, a right-click,
 * a drag start — never during render, which is what the pattern requires
 * and every caller here satisfies.
 */
export function useStableCallback<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  const latestRef = useRef(fn);
  useLayoutEffect(() => {
    latestRef.current = fn;
  });
  return useCallback((...args: A) => latestRef.current(...args), []);
}
