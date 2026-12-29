// EVERY VALUE THE UI KEEPS GOES THROUGH HERE, named by its OWNER (the app will run two accounts at once). `loadStored` and
// `saveStored` are the one public door; where a value lands is decided
// below, once, by who owns it:
//
//   { account: id }  that account's store (`store.rs` families) — in the
//                    bundle, and unreachable without the account's id
//   "machine"        this PC: the webview's localStorage (a GPU's memory,
//                    a model on disk, the language chosen here)
//   "window"         what this window showed last: localStorage too
//
// `check:storage` fails the build on any other use of localStorage,
// sessionStorage, IndexedDB or the store's family calls. Settings that
// travel with the user are the config (`AppConfig`), saved whole.

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { familyPatch, type FamilyPatch } from "./familyPatch";
import { api, type OwnFamily } from "./api";
import { subjectOfLeadKey, useKeyedResult } from "./uiSession";
import { strs } from "./decode";

export type AccountOwner = { account: string };
/** Who a value kept on this PC belongs to. There is no account here: one
 *  webview serves every account, so an account's value kept on the PC would
 *  be read by all of them. */
export type LocalOwner = "machine" | "window";
export type Owner = AccountOwner | LocalOwner;

/** Every local key is ours: the SellfileCreator page writes its own on
 *  another origin, and a prefix keeps the two apart in a profile dump. */
export type LocalKey = `ruestmeister.${string}`;

/** What each owner's key, stored value and save answer are. */
type KeyOf<O extends Owner> = O extends AccountOwner ? OwnFamily : LocalKey;
type LoadOf<O extends Owner> = O extends AccountOwner ? Promise<unknown> : string | null;
type ValueOf<O extends Owner> = O extends AccountOwner ? unknown : string | null;
type SaveOf<O extends Owner> = O extends AccountOwner ? Promise<void> : void;

/** A value as stored: a local one as its string (null: none), an account's
 *  family as its raw document (null: never written), for its decoder. */
export function loadStored<O extends Owner>(owner: O, key: KeyOf<O>): LoadOf<O> {
  if (typeof owner === "object")
    return api.storeLoadFamily(owner.account, key as OwnFamily) as LoadOf<O>;
  try {
    return localStorage.getItem(key) as LoadOf<O>;
  } catch {
    return null as LoadOf<O>;
  }
}

/** Keeps a value: a local one as a string (null removes it; a blocked
 *  storage keeps it for this session only), an account's family whole — or,
 *  with `patch` (`familyPatch`), only what changed, `value` being the whole
 *  document after it for this window's copy. */
export function saveStored<O extends Owner>(
  owner: O,
  key: KeyOf<O>,
  value: ValueOf<O>,
  patch: O extends AccountOwner ? FamilyPatch | null : never = null as never,
): SaveOf<O> {
  if (typeof owner === "object") {
    const family = key as OwnFamily;
    return (
      patch
        ? api.storePatchFamily(owner.account, family, patch, value)
        : api.storeSaveFamily(owner.account, family, value)
    ) as SaveOf<O>;
  }
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value as string);
  } catch {
    // Blocked storage keeps the choice for this session only.
  }
  return undefined as SaveOf<O>;
}

// ── Local values ───────────────────────────────────────────────────────────

/** One local string, bound to its owner and key. */
export type LocalValue = {
  get: () => string | null;
  /** null removes it. */
  set: (next: string | null) => void;
};

export function localValue(owner: LocalOwner, key: LocalKey): LocalValue {
  return { get: () => loadStored(owner, key), set: (next) => saveStored(owner, key, next) };
}

/** Hears a local value another window wrote (never this one's own). */
export function onOtherWindow(key: LocalKey, onChange: () => void): () => void {
  const hear = (e: StorageEvent) => {
    if (e.key === key) onChange();
  };
  window.addEventListener("storage", hear);
  return () => window.removeEventListener("storage", hear);
}

export type LocalList = {
  /** The list now (stable until the next `set`). */
  get: () => readonly string[];
  set: (next: readonly string[]) => void;
  subscribe: (onChange: () => void) => () => void;
};

/** A local list of strings, read once and cached — React's
 *  `useSyncExternalStore` wants the SAME snapshot until a write, and parsing
 *  on every call would hand it a fresh array each time and loop. `keep`
 *  drops an entry a reader must not trust (an older or hand-edited value). */
export function localList(
  owner: LocalOwner,
  key: LocalKey,
  keep: (s: string) => boolean = () => true,
): LocalList {
  let cache: readonly string[] | null = null;
  const subs = new Set<() => void>();
  const read = (): readonly string[] => {
    try {
      return strs(JSON.parse(loadStored(owner, key) ?? "[]")).filter(keep);
    } catch {
      return [];
    }
  };
  return {
    get: () => (cache ??= read()),
    set: (next) => {
      cache = next;
      saveStored(owner, key, JSON.stringify(next));
      subs.forEach((fn) => fn());
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
  };
}

/** The list, re-rendering when it changes. */
export function useLocalList(list: LocalList): readonly string[] {
  return useSyncExternalStore(list.subscribe, list.get);
}

// ── An account's families ──────────────────────────────────────────────────
// The per-account documents in `store.rs` (the arena log, the leg log, the
// routines): one read hook for a page, one serialized writer for code that
// changes a document while others may change it too. Each family's decoder
// is its ONE loader.

/** How long after a failed read a stored document is asked for again. */
const READ_AGAIN_MS = 5_000;

/** A family as a page shows it, re-read whenever `version` moves, and its
 *  save. Null until the account's first read lands. `decode` must be module-level, so
 *  the read does not rerun every render. */
export function useStoredFamily<T>(
  accountId: string | null,
  family: OwnFamily,
  decode: (raw: unknown) => T,
  version: string | number = "",
  /** How the family is read, where its old shape needs more than itself. */
  load: (owner: { account: string }, family: OwnFamily) => Promise<unknown> = loadStored,
): [T | null, (next: T) => void] {
  // A re-read for a new version keeps the account's last document on
  // screen: only a new account reads as "not loaded yet". The FIRST bar:
  // a version may hold bars of its own (the arena log's three counts).
  const [read, write] = useKeyedResult<T>({
    subjectOf: subjectOfLeadKey,
    // One kept answer per family: a screen opened again shows the last
    // document at once, the read below replaces it.
    keep: `family:${family}`,
  });
  const key = `${accountId}|${version}`;
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    // A read that fails is no empty document: an edit of one would be saved
    // over what is stored. It stays "not loaded" and is asked again.
    const read = () =>
      void load({ account: accountId }, family).then(
        (v) => live && write(key, decode(v)),
        (e: unknown) => {
          console.warn(`stored ${family} was not read:`, e);
          if (live) again = setTimeout(read, READ_AGAIN_MS);
        },
      );
    read();
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [accountId, family, decode, load, key, write]);
  // Stable per document, so a provider that hands it on (`ArenaLogProvider`)
  // does not wake every reader on each of its renders.
  const save = useCallback(
    (next: T) => {
      if (!accountId) return;
      write(key, next);
      void saveStored({ account: accountId }, family, next);
    },
    [accountId, family, key, write],
  );
  return [read(key), save];
}

/** The writer of one family: each change applies to the document AS STORED
 *  NOW — pages and agent tools edit it while a routine plays, and a copy held
 *  from the start would write their edits away — one at a time, since two
 *  interleaved load-then-save pairs lose one write. A change that hands the
 *  same document back saves nothing. A read that fails falls back to the
 *  last document this writer saw (`seed` at first); with none, the change is
 *  refused rather than written over a document it never read. A save that
 *  fails keeps the change in memory. One failed change never rejects the
 *  ones queued after it.
 *
 *  FAST ON A BIG DOCUMENT (the arena log, 39 MB, took
 *  9-17 s a battle to log). Where the store still holds this writer's own
 *  last write — nobody wrote since — that document is changed as it is,
 *  never decoded again; and the change answers before its save lands: the
 *  saves of a family run in order on their own (`api.storeSaveFamily`), and
 *  each sends only what changed (`familyPatch`).
 *
 *  `awaitSave`: the change answers only once its save landed, and rejects
 *  when it failed — for a small document whose caller tells the user a
 *  change was not kept (`sharedFamily`). */
export function familyWriter<T>(
  accountId: string,
  family: OwnFamily,
  decode: (raw: unknown) => T,
  seed: T | null = null,
  { awaitSave = false }: { awaitSave?: boolean } = {},
): (change: (stored: T) => T) => Promise<T> {
  const owner = { account: accountId };
  let last = seed;
  /** The raw document `last` was, as the store's cache hands it back. */
  let lastRaw: unknown = undefined;
  let queue: Promise<unknown> = Promise.resolve();
  return (change) => {
    const job = queue.then(async () => {
      const raw: unknown = await loadStored(owner, family).catch(() => undefined);
      // The store holds this writer's own last write, as it wrote it.
      const own = raw !== undefined && raw === lastRaw && last != null;
      const stored = raw === undefined || own ? last : decode(raw);
      if (stored == null) throw new Error(`${family}: the stored document could not be read`);
      const next = change(stored);
      last = next;
      if (next !== stored) {
        // Only what changed, where the store's copy is exactly the one this
        // change was made on — a decoded read may have tidied it, so the
        // first write after a read goes whole.
        const patch = own ? familyPatch(stored, next) : null;
        const saved = saveStored(owner, family, next, patch);
        lastRaw = next;
        // A failed save leaves the store's cache, so the next read asks the
        // store and never mistakes it for this writer's own copy.
        if (awaitSave) await saved;
        else void saved.catch(() => {});
      }
      // No change: `lastRaw` stays. A decoded read is never marked as the
      // store's copy — the decoder may have tidied it, and a patch made on
      // it would drop the wrong entries of the store's.
      return next;
    });
    queue = job.catch(() => {});
    return job;
  };
}

/** A family many hands change at once (a menu, a dialog, an agent tool):
 *  ONE serialized `familyWriter` per account — two interleaved load-then-save
 *  pairs would lose one change — and an epoch that moves on every change that
 *  saved something, so each reader (`useSharedFamily`) reads again. */
export function sharedFamily<T>(family: OwnFamily, decode: (raw: unknown) => T) {
  let epoch = 0;
  const subs = new Set<() => void>();
  const writers = new Map<string, ReturnType<typeof familyWriter<T>>>();
  return {
    family,
    decode,
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    epoch: () => epoch,
    /** Changes an account's document as stored now, and tells every reader.
     *  A change that hands the same document back saves nothing. Answers
     *  once the save landed; rejects when it, or the read before it, failed. */
    async change(accountId: string, f: (stored: T) => T): Promise<T> {
      let write = writers.get(accountId);
      if (!write) {
        write = familyWriter(accountId, family, decode, null, { awaitSave: true });
        writers.set(accountId, write);
      }
      let changed = false;
      const doc = await write((stored) => {
        const next = f(stored);
        changed = next !== stored;
        return next;
      });
      if (changed) {
        epoch++;
        subs.forEach((fn) => fn());
      }
      return doc;
    },
  };
}

export type SharedFamily<T> = ReturnType<typeof sharedFamily<T>>;

/** A shared family's document for `accountId`, read again on every change
 *  any hand makes through `store.change`. Null until the first read lands. */
export function useSharedFamily<T>(store: SharedFamily<T>, accountId: string | null): T | null {
  const epoch = useSyncExternalStore(store.subscribe, store.epoch);
  return useStoredFamily(accountId, store.family, store.decode, epoch)[0];
}
