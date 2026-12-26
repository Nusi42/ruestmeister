/**
 * CUEING A CHAMPION — one door, whichever screen the gesture came from.
 *
 * The Optimizer and the Champions screen both offer "optimize her" and "add
 * her to the queue, reserving". They used to build those entries separately, and
 * the two drifted in three ways that only showed up at run time:
 *
 *  - the Champions screen passed `presetId: null`, so a champion with a saved
 *    config could never run under it;
 *  - it passed `settings: null`, so `resolveSettings` fell through to
 *    `QueueCtx.settingsOf` — which reads the OPTIMIZER PAGE's module cache.
 *    That cache is filled only by that page's own loader, so a champion cued
 *    from the roster before the Optimizer had ever been opened ran on factory
 *    defaults, silently;
 *  - it never checked for her own reserving entry, so cueing an already-reserving
 *    champion added a SECOND reserving entry for her — one champion with two
 *    builds, breaking the promise `queue.ts` opens by declaring.
 *
 * So the resolution lives here instead, and both screens call it. The rule is
 * one sentence: a champion cues with the config she is loaded on when that
 * config is clean, with HER OWN SAVED SETUP when that is what the screen
 * shows, and with a frozen copy only of something that is neither — a team's
 * copy of her on the Optimizer. A config and her own setup are both cued BY
 * REFERENCE (`settings: null`) and read when the row runs, so a setup saved
 * after the cue is the setup the run uses (rows cued
 * before their champions were set up froze the factory defaults, and every
 * later run of them searched nothing and kept one build at score 0).
 *
 * The settings cache below is what the run falls back to for a champion the
 * Optimizer page's own map does not hold (`settingsFor`). It is NOT a second
 * source of truth: it is filled from the same `dump.settings` both loaders
 * already decode, by whichever of them fetched last.
 */
import {
  canCue,
  cueSingle,
  entryOfKindFor,
  reserveClashLabel,
  queueSession,
  requeueFrom,
  SOLO,
  stopQueueNow,
  type GroupId,
  type QueueEntry,
  type QueueRefresh,
} from "./queue";
import {
  champDisplayShortName,
  defaultSettingsFor,
  mergeSettings,
  type AccountData,
  type OptimizerSettings,
} from "./model";
import type { AppConfig, HeroRow } from "../api";
import type { TranslateFn } from "../i18n";

/** Every champion's OWN saved settings, by hero id — the document single
 *  champion mode edits. A team's copy of a member is NOT here (it lives on
 *  the team's plan); this is the seed that copy is taken from, and the whole
 *  answer for a champion in no team.
 *
 *  Module-level and shared, because a cue can start from any screen while
 *  only one of them has a decoded account in hand. Filled by both account
 *  loaders (`useAccount`, and the Optimizer's own `loadStore`) from the same
 *  `dump.settings`, so whichever ran last, the answer is the stored one. */
const settingsCache: {
  accountId: string | null;
  byHero: Map<number, OptimizerSettings>;
} = { accountId: null, byHero: new Map() };

/**
 * Publish an account's stored per-champion settings. `raw` is `dump.settings`
 * exactly as the store hands it over — the decode happens here, once, so the
 * two callers cannot merge it against different bases.
 *
 * An account SWITCH replaces the map rather than merging into it: settings are
 * per account, and a champion id means a different champion under a different
 * one.
 */
export function publishSettings(
  accountId: string,
  raw: Record<string, unknown>,
  base: OptimizerSettings,
): void {
  publishSettingsMap(
    accountId,
    new Map(Object.entries(raw).map(([id, s]) => [Number(id), mergeSettings(s, base)])),
  );
}

/** The same, from a map a caller has ALREADY decoded against the fresh base
 *  — the Optimizer's own session map, so its load does not merge every
 *  document twice. The cache takes a copy: the page keeps editing its own. */
export function publishSettingsMap(
  accountId: string,
  byHero: Map<number, OptimizerSettings>,
): void {
  settingsCache.accountId = accountId;
  settingsCache.byHero = new Map(byHero);
}

/** One champion's settings, freshly written by whichever screen owns her
 *  panels — so a cue that follows an edit carries the edit, not the copy the
 *  last store load happened to leave behind. */
export function publishHeroSettings(heroId: number, settings: OptimizerSettings): void {
  settingsCache.byHero.set(heroId, settings);
}

/** What a champion runs with when nobody hands over anything better: her own
 *  stored document, else the factory defaults aimed at this account's
 *  configured enemy. Always answers — an unknown champion is a fresh setup,
 *  never a missing one.
 *
 *  A miss cannot mean "not loaded yet": every screen that offers a cue is
 *  gated on the SAME decoded account the publish rides in on (`useAccount`
 *  and the Optimizer's `loadStore` both publish inside the block that sets
 *  their data), so by the time a cue is reachable this map speaks for the
 *  account on screen. That is why there is no "do we know yet" guard here —
 *  it would have no caller and no case. */
export function settingsFor(heroId: number, config?: AppConfig | null): OptimizerSettings {
  return settingsCache.byHero.get(heroId) ?? defaultSettingsFor(config);
}

/** Everything a cue needs that only the CALLING SCREEN knows.
 *
 *  The Optimizer fills all of it from its live panels; the roster fills none
 *  of it and takes the stored answers. That difference is the only one there
 *  should be between the two paths, and stating it as a parameter object is
 *  what keeps it from growing back into two implementations. */
export type CueContext = {
  data: AccountData;
  config?: AppConfig | null;
  heroOf: (typeId: number) => HeroRow | undefined;
  t: TranslateFn;
  /** The config the champion is loaded on, when the screen HAS panels and
   *  they are clean — cueing by name means later edits to that config still
   *  reach the run. Undefined from a screen with no panels open, which is not
   *  the same as "no config": she may well have one, it is just not loaded. */
  presetId?: string | null;
  /** The live panels, when the screen has them AND they are not her own
   *  saved setup (a team's copy of her) — the one case a cue freezes. Null =
   *  the panels ARE her own setup, so the row reads it when it runs; a
   *  re-run in place is re-aimed at it too. Undefined = the screen has no
   *  panels (the roster): a fresh cue reads her setup when it runs, and an
   *  entry already in place keeps whatever it was aimed at. */
  settings?: OptimizerSettings | null;
};

/** Why this champion cannot be cued into `group`, if she cannot — the sentence
 *  a disabled press hovers with, and the roster menu's refusal. Solo takes
 *  everyone, so it never refuses.
 *
 *  Her OWN entry in the group is never a refusal: holding a place in the
 *  queue is what makes "run her again, in place" the natural ask (see
 *  `cueChampion`). Somebody else's is, and it names who. */
export function groupRefusalFor(
  heroId: number,
  ctx: CueContext,
  group: GroupId = SOLO,
): string | undefined {
  const subject = { kind: "single", heroId } as const;
  if (entryOfKindFor(subject, queueSession.queue, group)) return undefined;
  const clash = canCue(subject, queueSession.queue, ctx.data.teams, group);
  if (!clash) return undefined;
  return reserveClashLabel(
    clash,
    ctx.data.teams,
    (id) =>
      champDisplayShortName(
        ctx.data.champions.find((c) => c.id === id),
        ctx.heroOf,
        ctx.t,
      ),
    ctx.t,
  );
}

/** Her own single entry in a group, if the queue already holds her there —
 *  what turns a repeat press into a re-run. A group is asked about
 *  separately, because holding her in one says nothing about another. */
export function champEntryIn(heroId: number, group: GroupId): QueueEntry | null {
  return entryOfKindFor({ kind: "single", heroId }, queueSession.queue, group);
}

/**
 * THE cue. Both screens' "optimize her" and "add her to the queue" end here.
 *
 * A gear group's entry keeps its winning gear from the rest of its group, so
 * it is refused (false) while another entry of that group already builds her.
 * A Solo cue takes nothing off the table, so nobody else's entry can refuse
 * it — only her own Solo row can, and that is a re-run rather than a refusal
 * (see below).
 *
 * A champion the queue ALREADY holds IN THE ASKED-FOR PLACE is never cued a
 * second time — `requeue` hands her entry back instead, and re-running in
 * place is the CALLER's move. It has to be: a live run must be stopped before
 * its own entry can be reset, and only the caller knows whether it owns the
 * runner. A caller that just wants her in the queue can ignore it and be
 * correct — she is already there, which is what `ok` says; her entry is
 * never touched here. The duplicate reserving entry the roster used to add is
 * what this replaced.
 *
 * A screen WITH panels also gets `refresh`: what a fresh cue would have
 * stored, handed back as values so the re-run's reset can apply payload and
 * requeue as ONE edit (`rerunFrom` threads it) — the cue rule is "the config
 * she is loaded on as it stands NOW", and the frozen copy from the ORIGINAL
 * cue is not that: a stopped run whose sets were edited re-ran the old
 * requirement. A screen WITHOUT panels (the roster)
 * supplies neither field and gets no `refresh` — it knows nothing fresher
 * than the entry does, and pointing a payload the Optimizer aimed (a by-name
 * config link, a team-merged copy) at her own setup would silently re-aim
 * the run.
 *
 * EVERY group works that way: a second press never piles a copy of her own
 * entry on. Her entry in one group is no obstacle to a cue into another —
 * duplicates across groups are the point of having groups.
 */
export function cueChampion(
  heroId: number,
  opts: { group: GroupId },
  ctx: CueContext,
): { ok: boolean; requeue: QueueEntry | null; refresh?: QueueRefresh } {
  // Already held IN THIS PLACE: that entry IS the answer — hand it back and
  // let the caller decide whether to re-run from it. A field the screen
  // SUPPLIED rides along as `refresh` (what a fresh cue would freeze); a
  // field it did not stays the entry's own — `undefined` means "no opinion",
  // never "clear it". Only the payload can move; the entry keeps its id,
  // position and gear promise.
  const held = champEntryIn(heroId, opts.group);
  if (held) {
    // A "single" subject always answers with a single entry — the guard
    // narrows the type, it is not a case.
    if (held.kind !== "single" || (ctx.presetId === undefined && ctx.settings === undefined))
      return { ok: true, requeue: held };
    const refresh: QueueRefresh = {};
    if (ctx.presetId !== undefined) refresh.presetId = ctx.presetId;
    if (ctx.settings !== undefined)
      refresh.teamCopy = ctx.settings && structuredClone(ctx.settings);
    return { ok: true, requeue: held, refresh };
  }
  // A team's copy of her is frozen — it is not hers to follow. Anything else
  // is her own setup, read when the row runs.
  const teamCopy = ctx.settings ? structuredClone(ctx.settings) : null;
  const ok = cueSingle(heroId, ctx.presetId ?? null, teamCopy, {
    group: opts.group,
    teams: ctx.data.teams,
    t: ctx.t,
  });
  return { ok, requeue: null };
}

/**
 * THE ROSTER'S "Add to the queue" — one champion, from a screen with no panels
 * open (the Champions screen, any champion's menu). It commits without leaving
 * the screen; the queue runs from the queue's own ▶. A lone champion goes into
 * Solo, the default of a lone champion everywhere.
 *
 * Through the SHARED cue, so the entry is the one the Optimizer's own Keep
 * makes. Already in the queue, the ask is "run her again", and her POSITION
 * is what her promise is made of — so the entry is reset in place. A live run
 * stops first: the runner is mid-search on that row and `requeueEntry`
 * refuses a live one. Starting it again is not this screen's move.
 */
export function cueIntoQueue(heroId: number, ctx: CueContext, group: GroupId = SOLO): void {
  const { requeue } = cueChampion(heroId, { group }, ctx);
  if (requeue) {
    if (queueSession.running) stopQueueNow();
    requeueFrom(requeue.id);
  }
}
