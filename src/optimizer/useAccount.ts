/**
 * Store-backed account data for the left-nav Champions/Gear screens — the
 * same api.storeGet → decodeAccount (+ embedded hero corpus) path the
 * Optimizer page walks. Fetches fresh on every mount (exactly like the
 * Optimizer does), keeping a module cache only for instant paint on
 * revisits; tag and team edits save through their ONE write path each
 * (`tagsSync`, `teamsSync`), which every account cache listens to, so the
 * surfaces converge live rather than drifting until the next mount.
 *
 * These screens read the STORE, never the live game — so they only change
 * when a sync writes the store. They reload on `syncEpoch` for exactly that
 * reason (gear/levels stayed stale after changing
 * them in game). The module cache is dropped only on an ACCOUNT SWITCH;
 * across a sync the held raw dump is deliberately KEPT — it is the `known`
 * baseline, and a changed family always comes back in full because its
 * `familyMs` tag moves on every content write, so the reload repaints
 * fresh either way.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  api,
  type AppConfig,
  HEAVY_FAMILIES,
  mergeKnownFamilies,
  type HeroRow,
  type KnownFamilies,
  type StoreDump,
} from "../api";
import { useCopyMarks, type MarkOf } from "../copyMarks";
import { publishCopies } from "../copyNumberStore";
import { preloadTypeSheets } from "../champIdentity";
import { rowOfKind } from "../heroKind";
import { useApp } from "../state";
import { gearStatsStale, type GearStats } from "../gearStats";
import {
  type AccountData,
  type Teams,
  type Tags,
  decodeAccount,
  defaultSettingsFor,
} from "./model";
import { publishSettings } from "./cue";
import { adoptQueue } from "./queue";
import { onTagsSaved, pendingTagsFor, saveTagsToStore } from "./tagsSync";
import { onTeamsSaved, pendingTeamsFor, saveTeamsToStore } from "./teamsSync";
import { onGameNames } from "../gameNames";

const cache: {
  data: AccountData | null;
  heroes: Map<number, HeroRow> | null;
  /** The last RAW dump, kept so the next fetch can ask for only what changed
   *  (`storeGet`'s `known`) and splice these families back in. Dropped
   *  together with `data`, so a stale vault can never outlive its decode. */
  dump: StoreDump | null;
} = {
  data: null,
  heroes: null,
  dump: null,
};

/** Every mounted `useAccount`, told when the cache moves — so an instance
 *  that never fetches (`fetch: false`) still paints what another fetched. */
const listeners = new Set<() => void>();
function emit(): void {
  publishCopies(cache.data);
  for (const l of listeners) l();
}

const follow = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** A champion type's row, for a leaf drawn by the hundred (a portrait): reads
 *  what a page fetched, never fetches, and holds none of the account. */
export const useHeroRow = (typeId: number): HeroRow | undefined =>
  useSyncExternalStore(follow, () => rowOfKind(cache.heroes, typeId));

const heroLookup =
  (heroes: Map<number, HeroRow> | null, _marks: MarkOf) =>
  (typeId: number): HeroRow | undefined =>
    rowOfKind(heroes, typeId);

/** A page's `heroOf`. Champions are named with it (`champDisplayName`, the
 *  roster rows), and a name carries the copy's number: it is another function
 *  whenever a number changes, so every name made with it is made again. */
export function useHeroLookup(
  heroes: Map<number, HeroRow> | null,
): (typeId: number) => HeroRow | undefined {
  const marks = useCopyMarks();
  return useMemo(() => heroLookup(heroes, marks), [heroes, marks]);
}

/** What a page that loads the account its OWN way read — the Optimizer keeps
 *  a session cache of its own — shared with the readers (`fetch: false`):
 *  without it every face's card and menu, and the Stats tab's Arena column,
 *  stayed blind on an Optimizer opened first, until some other page fetched.
 *  `data` must be the decode of `dump`, so the next fetch's `known` holds. */
export function shareAccount(dump: StoreDump, data: AccountData): void {
  cache.dump = dump;
  cache.data = data;
  emit();
}

/** The champion types such a page looked up, for the same readers. */
export function shareHeroes(heroes: Map<number, HeroRow>): void {
  cache.heroes = heroes;
  emit();
  for (const f of heroFollowers) f();
}

/** The FETCHING instances, told when the corpus is read again (new names). */
const heroFollowers = new Set<() => void>();

/** The store's dump for `accountId`: ask for only what changed since `held`,
 *  then splice back what we already held. A merge that cannot be satisfied
 *  means the baseline went away while this was in flight — re-ask for the
 *  whole dump rather than decode one with families missing, which would
 *  read as an empty vault. */
export async function readStore(
  accountId: string | undefined,
  held: StoreDump | null,
): Promise<StoreDump | null> {
  const partial = await api.storeGet(accountId, knownOf(held));
  return partial && (mergeKnownFamilies(partial, held) ?? (await api.storeGet(accountId)));
}

/** A decode with the tag and team writes still in flight laid over it. A
 *  write (an auto-tag, a plan edit, the queue's snapshot refresh) outranks
 *  the dump read before it landed — otherwise a reload that overlaps the
 *  write paints the pre-edit state back. */
export function withPendingWrites(decoded: AccountData): AccountData {
  const tags = pendingTagsFor(decoded.accountId);
  const teams = pendingTeamsFor(decoded.accountId);
  return { ...decoded, ...(tags ? { tags } : {}), ...(teams ? { teams } : {}) };
}

/** The account read in flight, shared by every instance that mounts while it
 *  runs. A plan with many rows mounts a fetching `useAccount` per row (a
 *  champion pick, a face's lookup): reading once each is a few hundred
 *  `store_get`s at once, each a full dump read under the store's one
 *  connection lock and a full decode here, and a synchronous store write
 *  queued behind them on the backend's main thread freezes the window.
 *  Keyed by what the read answers to: a new sync or another account is a
 *  new read, never the old one's answer. */
let loading: { key: string; done: Promise<void> } | null = null;

function loadAccount(
  syncEpoch: number,
  viewAccount: string | null,
  config: AppConfig | null,
): Promise<void> {
  const key = `${syncEpoch}|${viewAccount ?? ""}`;
  if (loading?.key === key) return loading.done;
  const held = cache.dump;
  const entry = { key, done: Promise.resolve() };
  entry.done = (async () => {
    const dump = await readStore(viewAccount ?? undefined, held);
    // A newer read (a sync, an account switch) owns the cache now. Told by
    // identity, not key: after a switch away and back, a read of the same
    // key started later is the newer one.
    if (!dump || loading !== entry) return;
    const decoded = decodeAccount(dump);
    // An older gear-statistics shape, migrated by the decode: stored live.
    if (gearStatsStale(dump.gearStats))
      void api.storeSaveGearStats(decoded.accountId, decoded.gearStats).catch(console.warn);
    cache.dump = dump;
    cache.data = withPendingWrites(decoded);
    emit();
    preloadTypeSheets(decoded.champions.map((c) => c.typeId));
    // Each champion's saved setup, published where a cue can reach it
    // from ANY screen. Without this the roster's "add to the queue" had
    // nothing to freeze onto the entry, and the run fell through to
    // factory defaults — see `cue.ts`.
    publishSettings(decoded.accountId, dump.settings, defaultSettingsFor(config));
    // The run queue, too, for the same reason: the roster's "add to
    // the queue" must cue onto the stored queue, not an empty one.
    adoptQueue(decoded.accountId, dump.optimizerQueue, decoded.teams);
  })().finally(() => {
    // Settled: the next mount reads fresh, as every mount always did.
    if (loading === entry) loading = null;
  });
  loading = entry;
  return entry.done;
}

/** The account and the champion corpus read NOW, for a press that needs
 *  them before any page has read them (the top bar's Routine chip, pressed
 *  right after the app starts): the one shared read every page goes
 *  through, so a page reading at the same time costs nothing extra. Null
 *  when nothing is stored for the account. */
export async function accountNow(
  syncEpoch: number,
  viewAccount: string | null,
  config: AppConfig | null,
): Promise<{ data: AccountData; heroOf: (typeId: number) => HeroRow | undefined } | null> {
  await loadAccount(syncEpoch, viewAccount, config);
  const heroes = cache.heroes ?? (await heroCorpus());
  if (cache.heroes !== heroes) shareHeroes(heroes);
  // The cache may still hold the account viewed before (a read that found
  // nothing stored, or one a newer read overtook): never hand that one out.
  const data = cache.data;
  return data && (viewAccount == null || data.accountId === viewAccount)
    ? { data, heroOf: (typeId) => rowOfKind(heroes, typeId) }
    : null;
}

/** The embedded champion-type corpus, read once for the window's life and
 *  shared by every caller: it never changes, and a long plan asking for it
 *  once per row is the same storm as the account read. A failed read is
 *  forgotten, so the next caller asks again. */
let corpus: Promise<Map<number, HeroRow>> | null = null;
export function heroCorpus(): Promise<Map<number, HeroRow>> {
  corpus ??= api.heroSearch("", 20000).then(
    (rows) => new Map(rows.map((r) => [r.id, r])),
    (e: unknown) => {
      corpus = null;
      throw e;
    },
  );
  return corpus;
}

// Champion names follow the game's language: a corpus already read is read
// again (the backend lays the names over it), and every account view gets it.
onGameNames(() => {
  if (!corpus) return;
  corpus = null;
  heroCorpus()
    .then(shareHeroes)
    .catch(() => {});
});

/** The tags to ask with — nothing unless we hold BOTH the raw families and
 *  the decode they belong to. */
export function knownOf(dump: StoreDump | null): KnownFamilies | undefined {
  const ms = dump?.familyMs;
  if (!dump || !ms) return undefined;
  const known: KnownFamilies = { accountId: dump.accountId };
  for (const f of HEAVY_FAMILIES) known[f] = ms[f];
  return known;
}

/** The decoded account as it stands, for code that is not a component (a
 *  dropped file's handler): a peek at the cache, never a fetch. Mounting a
 *  second `useAccount` at the root would read the store once more at boot,
 *  which the specs' call-counted fixtures are built to notice. */
export function peekAccount(): AccountData | null {
  return cache.data;
}

/** The `known` tags of the dump the cache holds — for a non-component caller
 *  that reads only the LIGHT families (builds, settings) and must not be
 *  shipped the whole vault to get them. */
export function peekKnown(): KnownFamilies | undefined {
  return knownOf(cache.dump);
}

// EVERY team write lands in the cache here, from any surface and whether or
// not a hook is mounted — and as WRITTEN, with the saved pieces' snapshots the
// write path adds (`saveTeamsToStore`), so the next edit starts from them.
onTeamsSaved((accountId, teams) => {
  if (!cache.data || cache.data.accountId !== accountId || cache.data.teams === teams) return;
  cache.data = { ...cache.data, teams };
  emit();
});

/** Writes the account's teams from outside a component — the same write as
 *  `useAccount().saveTeams`; the cache and mounted hooks follow through
 *  `onTeamsSaved`. */
export function saveTeamsFromOutside(teams: Teams): void {
  if (!cache.data) return;
  void saveTeamsToStore(
    cache.data.accountId,
    teams,
    cache.data.pieces,
    cache.data.teams,
    cache.data.champions,
  );
}

/**
 * The account, decoded. `fetch: false` is a READER that never asks the store
 * — the app-wide champion faces (`champMenu.tsx`), which paint whatever the
 * page on screen fetched instead of firing a read of their own on every
 * sync (one per page is what a sync is meant to cost).
 */
export function useAccount({ fetch = true }: { fetch?: boolean } = {}) {
  const { syncEpoch, viewAccount, config } = useApp();
  const [data, setData] = useState<AccountData | null>(cache.data);
  const [heroes, setHeroes] = useState<Map<number, HeroRow> | null>(cache.heroes);
  // Loading ≠ no store: the first storeGet + decode of a big account takes
  // real seconds, and showing the "sync once" prompt during it reads as a
  // bug (seen on a visual pass). Pending stays true until the
  // fetch settles; a cached paint never counts as pending.
  const [pending, setPending] = useState(cache.data == null);

  useEffect(() => {
    if (!fetch) return;
    let live = true;
    // Only an ACCOUNT SWITCH makes the cached decode wrong — drop it so
    // nothing paints the previous account's vault, raw families included. A
    // sync merely makes it old; the refetch below handles that, with the
    // kept dump as its `known` baseline.
    if (cache.data && viewAccount != null && cache.data.accountId !== viewAccount) {
      cache.data = null;
      cache.dump = null;
      // The readers too: a face must not open the previous account's champion.
      emit();
    }
    loadAccount(syncEpoch, viewAccount, config)
      // Whatever the cache holds once the read settles — null too, so an
      // account with nothing stored never keeps the previous one on screen.
      .then(() => {
        if (live) setData(cache.data);
      })
      .catch(console.warn)
      .finally(() => {
        if (live) setPending(false);
      });
    if (!cache.heroes) {
      heroCorpus()
        .then((map) => {
          if (cache.heroes !== map) shareHeroes(map);
          if (live) setHeroes(map);
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
    // `config` only supplies the enemy DEFAULTS a champion with no saved
    // setup falls back to; refetching the whole account when it changes would
    // be work for nothing, so it is deliberately not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncEpoch, viewAccount, fetch]);

  // A reader paints whatever a fetching instance put in the cache. Only a
  // reader: a fetching instance owns its state, and repainting it from the
  // cache mid-write lost a just-created team (Playwright).
  // Every instance follows a corpus read again for new names.
  useEffect(() => {
    if (!fetch) return;
    const follow = () => setHeroes(cache.heroes);
    heroFollowers.add(follow);
    return () => {
      heroFollowers.delete(follow);
    };
  }, [fetch]);

  useEffect(() => {
    if (fetch) return;
    const follow = () => {
      setData(cache.data);
      setHeroes(cache.heroes);
    };
    listeners.add(follow);
    return () => {
      listeners.delete(follow);
    };
  }, [fetch]);

  // A tag write from ANOTHER cache (the Optimizer pressing its auto-tag,
  // say) lands here too — same account, same tick.
  useEffect(
    () =>
      onTagsSaved((accountId, tags) => {
        if (!cache.data || cache.data.accountId !== accountId) return;
        // EVERY instance repaints, not only the first to hear it: the one that
        // wrote, or an earlier listener, has already put the tags in the cache,
        // and an instance that returned on that would keep the old tags (a
        // champion menu's tag toggle under the page's own table).
        if (cache.data.tags !== tags) cache.data = { ...cache.data, tags };
        setData(cache.data);
      }),
    [],
  );

  // …and every team write repaints here — this hook's own, or the
  // Optimizer's (a plan edit, the queue refreshing a snapshot mid-run) — in
  // the same tick; the module listener above already put it in the cache.
  useEffect(
    () =>
      onTeamsSaved((accountId) => {
        if (cache.data?.accountId === accountId) setData(cache.data);
      }),
    [],
  );

  const heroOf = useHeroLookup(heroes);

  // Tag edits are optimistic: state first, store after. The live sync poll
  // refetches on a timer, so a refetch that started before the write landed
  // would paint the pre-edit tags back over the user's change —
  // `saveTagsToStore` holds the pending edit until the write settles and
  // the fetch above re-applies it, whichever surface wrote it.
  const saveTags = useCallback((tags: Tags) => {
    if (!cache.data) return;
    cache.data = { ...cache.data, tags };
    setData(cache.data);
    // Every other instance, readers included, repaints from `onTagsSaved`.
    void saveTagsToStore(cache.data.accountId, tags);
  }, []);

  // Team edits: same optimistic state-first-store-after dance as the tags
  // above, through the ONE teams write path for the same reason — the
  // Optimizer's plan and snapshot writes must not lose to this cache's.
  const saveTeams = useCallback((teams: Teams) => {
    if (cache.data)
      void saveTeamsToStore(
        cache.data.accountId,
        teams,
        cache.data.pieces,
        cache.data.teams,
        cache.data.champions,
      );
  }, []);

  /** The gear-statistics record, as the upgrade run leaves it. Through the
   *  cache like the tags: the next run starts from what this one wrote,
   *  not from the record as it stood when the account was last decoded —
   *  which overwrote a run's spend with the next run's alone. Best-effort
   *  write: a statistics row that failed to save must not look like the
   *  upgrades failed. */
  const saveGearStats = useCallback((gearStats: GearStats) => {
    if (!cache.data) return;
    cache.data = { ...cache.data, gearStats };
    setData(cache.data);
    emit();
    api.storeSaveGearStats(cache.data.accountId, gearStats).catch(console.warn);
  }, []);

  return { data, pending, heroOf, heroes, saveTags, saveTeams, saveGearStats };
}
