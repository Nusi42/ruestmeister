// Real in-game art (champion avatars / skill / effect icons). Three doors, in
// order: the pictures at hand (`shippedArt`: a local pack's, or the installed
// game's own files), then the running client via the `icon` command (memoized
// for the session — the fallback for anything newer than the last sync), then
// initials/glyph while neither answers.

import { inBattleNow } from "./inBattle";
import { useCallback, useEffect, useReducer, useState } from "react";
import Box from "@mui/material/Box";
import { CONTROLS, TIER_MARK } from "./theme";
import { BASALT_RANK } from "./relics";
import { gameNameOf, ITEMS, SHARDS, resourceArt as artOf } from "./resourceIcons";
import { IconLabel, IconPlaceholder } from "./components";
import { api, ICON_KIND_ARTIFACT } from "./api";
import type * as AppConsts from "./appConsts";
import gameSurface, { foldResourceName } from "./gameSurface";
import { baseTypeId } from "./heroKind";
import { shippedArt } from "./shippedArt";
import { useT } from "./i18n";
import { SKILL_SLOTS } from "./kits";
import { splitMetamorphId } from "./metamorph";
import skillIcons from "../docs/reference/data/skill-icons.json";
import { NO_FACTION, NO_SET } from "./optimizer/model";

/** An icon's kind, as the backend and the bridge spell it: every
 *  `ICON_KIND_*` of shared/app-consts.json, so a kind added there is a kind
 *  here, and a literal kind at a call site is checked against that one
 *  spelling. */
export type IconKind = {
  [K in keyof typeof AppConsts]: K extends `ICON_KIND_${string}` ? (typeof AppConsts)[K] : never;
}[keyof typeof AppConsts];

// ---- SHIPPED icon families -------------------------------------------------
// Every family below lives in a bundle the client mounts LAZILY — a champion's
// skill atlas only while the game is drawing her, in that form — so the live
// route resolved whoever the player had just looked at and a metamorph's
// second form practically never. The files here come straight off the
// launcher's bundle cache (asset-icons.md "Offline extraction"), so a fresh
// install renders every kit, both forms, with the game closed. Keyed by the
// SPRITE NAME the game uses, which the lookups below derive from the id a call
// site already has.
const skillArt = shippedArt("skills");
const effectArt = shippedArt("effects");
const markerArt = shippedArt("markers");
const resourceArt = shippedArt("resources");
const shardArt = shippedArt("shards");
const itemArt = shippedArt("items");
const masteryArt = shippedArt("masteries");

/** Folded name → the single sprite that owns it. A sprite answers to its own
 *  folded name AND, where it wears one of the SSOT's verified feature
 *  prefixes, to the name without it — the Forge's materials are all
 *  `Forge_<enum key>`. A fold that lands on two sprites is dropped rather
 *  than guessed: pairing `Silver` with `Medal_Silver` would draw a
 *  confidently wrong picture, and the glyph fallback is the honest answer. */
function foldedResources(): Map<string, string | null> {
  const prefixes = gameSurface.icons.resourceNameFold.foldPrefixes;
  const seen = new Map<string, string | null>();
  const claim = (key: string, name: string) => {
    if (seen.get(key) === name) return;
    seen.set(key, seen.has(key) ? null : name);
  };
  for (const name of resourceArt.keys()) {
    claim(foldResourceName(name), name);
    for (const p of prefixes) {
      if (name.startsWith(p)) claim(foldResourceName(name.slice(p.length)), name);
    }
  }
  return seen;
}
/** Made again when the installed game's pictures joined. */
let byFold: { size: number; map: Map<string, string | null> } | null = null;
function resourceByFold(name: string): string | null {
  if (byFold?.size !== resourceArt.size)
    byFold = { size: resourceArt.size, map: foldedResources() };
  return byFold.map.get(foldResourceName(name)) ?? null;
}
// Champion portraits, keyed by the VARIANT-0 base id: variants share their
// champion's art.
const champArt = shippedArt("champs");

/** Every shipped portrait as base hero id → absolute URL: what the embedded
 *  Sellfile creator asks its frame's page for (SellfileCreatorPage). Absolute,
 *  because the creator resolves a relative path against its own origin. */
export function champIconUrls(): Record<string, string> {
  const base = window.location.href;
  return Object.fromEntries([...champArt].map(([id, url]) => [id, new URL(url, base).href]));
}

/** The shipped portrait for a champion type id, or null. Variants fold onto
 *  their base form the same way the backend's icon fallback does. */
export function champIcon(typeId: number): string | null {
  return champArt.get(String(typeId)) ?? champArt.get(String(baseTypeId(typeId))) ?? null;
}

/** The FORM (body) a kit skill belongs to — a Mythical's second body, a
 *  Chimera head — per the slot map, else the id arithmetic. */
export function skillForm(skillId: number): number {
  const known = SKILL_SLOTS[String(skillId)];
  if (known) return known[1];
  return gameSurface.icons.skillSprite.defaultForm + metamorphSplit(skillId)[0] - 1;
}

/** A skill id's body and base id (`splitMetamorphId` with the SSOT's
 *  digit) — the rule for a champion the slot map does not know. */
export function metamorphSplit(skillId: number): [number, number] {
  return splitMetamorphId(gameSurface.battle.skillKit.metamorphFormDigit, skillId);
}

/** The skill's twin in another form — same hero, same slot — among `ids`. */
export function skillFormTwin(skillId: number, ids: number[]): number | undefined {
  const known = SKILL_SLOTS[String(skillId)];
  if (known) {
    return ids.find((id) => {
      const k = SKILL_SLOTS[String(id)];
      return id !== skillId && k != null && k[0] === known[0] && k[2] === known[2];
    });
  }
  const [, base] = metamorphSplit(skillId);
  return ids.find((id) => id !== skillId && metamorphSplit(id)[1] === base);
}

/** skill id → the sprite the GAME draws it with ("" = none), read off its
 *  own skill records by scripts/sync-bundle-icons.mjs — the same file the
 *  backend's `icon` command reads. */
const SKILL_ICONS = skillIcons.icons as Record<string, string>;

/**
 * The sprite names a skill's art may carry. A skill the game's records name
 * has exactly one — the one the game draws, or none at all. Only a skill
 * newer than the last sync falls back to a GUESS from the SSOT's formats
 * (the same one the backend's `icon` command makes): hero = the variant-0
 * base id, slot = the skill's place among the visible skills of its
 * variant's kit (skill-slots.json), form 2 for a metamorph skill, else the
 * id arithmetic. Plain champions answer to the first shape, metamorphs to
 * the second; a call site tries them in order.
 */
export function skillSpriteNames(skillId: number): string[] {
  const sp = gameSurface.icons.skillSprite;
  const kit = gameSurface.battle.skillKit;
  if (!Number.isFinite(skillId)) return [];
  const named = SKILL_ICONS[String(skillId)];
  if (named != null) return named ? [named] : [];
  const known = SKILL_SLOTS[String(skillId)];
  // A skill the slot map does not know is either a SHARED NPC passive (its
  // art is named for the skill's own id — it sits in hundreds of kits and
  // belongs to no hero's atlas) or a champion newer than the last dump, which
  // the id arithmetic below still answers. Both shapes are cheap, so try the
  // shared names first and let the kit ones follow.
  const shared = known
    ? []
    : sp.sharedNameFormats.map((f) => f.replace("{skill}", String(skillId)));
  const [body, split] = metamorphSplit(skillId);
  const base = known ? skillId : split;
  const form = known ? known[1] : sp.defaultForm + body - 1;
  const slot = known ? known[2] : base % sp.skillSlotModulo;
  const hero = known ? known[0] : Math.floor(base / kit.skillIdDivisor) * kit.heroIdDivisor;
  if (slot <= 0 || hero <= 0) return shared;
  // A LATER form must never fall back to the formless shape: every body of
  // the Chimera shares one hero id, so `26690_s1` would answer for all four
  // and each form drew the Ultimate's art. Only form 1 owns that name.
  const formats =
    form === sp.defaultForm ? sp.nameFormats : sp.nameFormats.filter((f) => f.includes("{form}"));
  return [
    ...shared,
    ...formats.map((f) =>
      f
        .replace("{hero}", String(hero))
        .replace("{form}", String(form))
        .replace("{slot}", String(slot)),
    ),
  ];
}

/** The art the app ships for this icon, or null when it must come from the
 *  game — asked FIRST by every route below, so a shipped sprite never costs
 *  a bridge call, a memo slot, or a retry. */
export function shippedIcon(kind: IconKind, id: string): string | null {
  switch (kind) {
    case "hero": {
      const n = Number(id);
      return Number.isFinite(n) ? champIcon(n) : null;
    }
    case "skill":
      for (const name of skillSpriteNames(Number(id))) {
        const url = skillArt.get(name);
        if (url) return url;
      }
      // A mastery is a skill whose picture lies with the masteries'.
      return masteryArt.get(id) ?? null;
    case "shard":
      return shardArt.get(id) ?? null;
    case "item":
      return itemArt.get(id) ?? null;
    case "effect":
      return effectArt.get(id) ?? null;
    case "marker":
      return markerArt.get(id) ?? null;
    case "resource": {
      const exact = resourceArt.get(id);
      if (exact) return exact;
      const folded = resourceByFold(id);
      return folded ? (resourceArt.get(folded) ?? null) : null;
    }
    default:
      return null;
  }
}

// Successes only, so a miss (bundle not loaded yet) retries on a later mount.
// `inflight` dedupes the concurrent fetches many rows fire for the same id.
const iconMemo = new Map<string, string>();
const iconInflight = new Map<string, Promise<string | null>>();

/**
 * Ceiling on the memo, which holds base64 data URIs — tens of KB EACH.
 * Unbounded it grew for the life of the window: a long session that browsed a
 * big roster, ran the optimizer and sat on the battle board could accumulate
 * every sprite the account can show, and the renderer paid for all of it
 * (a user hit `Out of Memory` on the battle screen).
 *
 * A Map iterates in insertion order, so the oldest key is simply the first —
 * evicting it makes this an insertion-ordered LRU without a second structure.
 * The cap is generous: a battle board shows well under a hundred distinct
 * icons, so nothing in a normal view is ever evicted, and the memo keeps
 * doing its job of never asking the game twice for what it just answered.
 */
const ICON_MEMO_MAX = 600;

function memoIcon(key: string, uri: string): void {
  // Re-inserting refreshes recency: delete first so the key moves to the end.
  iconMemo.delete(key);
  iconMemo.set(key, uri);
  while (iconMemo.size > ICON_MEMO_MAX) {
    const oldest = iconMemo.keys().next().value;
    if (oldest === undefined) break;
    iconMemo.delete(oldest);
  }
}

/**
 * Every icon miss costs the GAME an asset-bundle lookup, and a wide list can
 * ask for hundreds at once — a flood killed the client once (1,600 rows
 * mounting together). Two guards, app-wide:
 *   - at most MAX_CONCURRENT requests in flight, the rest queue;
 *   - a miss is remembered for MISS_BACKOFF_MS so re-mounts (scrolling) don't
 *     re-ask for art the client hasn't loaded.
 */
const MAX_CONCURRENT = 6;
const MISS_BACKOFF_MS = 60_000;
/**
 * A single icon lookup's ceiling. The game answers in milliseconds when the
 * bundle is loaded, but a request made while it is busy (mid-battle, mid-scene
 * load) can hang indefinitely — and a hung request holds one of the six slots
 * forever. Six of those and every later fetch waits for a turn that never
 * comes, which is what stalled a video export with no progress and no error.
 */
const ICON_TIMEOUT_MS = 15_000;
/**
 * The backend splits a batch into chunks of this size and pays its pacing gate
 * once per chunk, so a batch legitimately takes longer than one sprite — its
 * ceiling scales with the chunk count rather than sharing the single-icon one.
 * Kept in step with `ICON_BATCH_MAX` in `src-tauri/src/lib.rs`.
 */
const ICON_BATCH_MAX = 48;
/**
 * How long an unresolved icon waits before re-asking, plus the jitter spread
 * over it. Named rather than inline because the pause-during-a-fight comment
 * below reasons about "a 15 s retry" — a number stated in prose and again in
 * code drifts the moment one of them is tuned.
 */
const ICON_RETRY_MS = 15_000;
const ICON_RETRY_JITTER_MS = 5_000;
const iconMiss = new Map<string, number>();
let active = 0;
const queue: (() => void)[] = [];

/**
 * Whether a fight is running, refreshed on a slow timer and shared by every
 * mounted icon.
 *
 * ONE poll for the whole module, not one per icon: a battle board carries
 * dozens of them, and asking per icon would trade the traffic this flag
 * exists to prevent for traffic of its own. The command behind it reads a
 * local flag the recorder already maintains, so it never reaches the game.
 *
 * Read STALE on purpose. The value only gates a 15 s retry, so being a few
 * seconds late either way costs at most one extra retry at a fight's edges —
 * and never blocks a first attempt, which does not consult it.
 */
let fightOn = false;
const FIGHT_POLL_MS = 4000;

/**
 * The poll runs while SOMEONE IS WATCHING, and stops when the last one goes.
 *
 * It used to start on first use and never stop — no handle was kept, so it
 * could not be. One timer, not a growing leak, but it went on asking every
 * four seconds for the rest of the session: long after the last icon had
 * unmounted, for a value nobody was left to read. The pairing below is the
 * one `optimizer/queue.ts` uses for its own module-level timer: hold the
 * handle, clear it, null it.
 *
 * Refcounted rather than a single flag because the readers are components:
 * dozens mount and unmount in any order, and "has anyone started it" cannot
 * answer "is anyone still here".
 */
let fightWatchers = 0;
let fightTimer: number | null = null;

const fightTick = () => {
  if (document.hidden) return;
  void inBattleNow().then((v) => {
    // Bridge down / no game reads as no battle: nothing to defer.
    fightOn = v;
  });
};

/** Starts the poll for one watcher; balance every call with a release. */
function watchFight(): void {
  fightWatchers++;
  if (fightTimer != null) return;
  fightTick();
  fightTimer = window.setInterval(fightTick, FIGHT_POLL_MS);
}

/** Drops one watcher, stopping the poll when it was the last. */
function releaseFight(): void {
  fightWatchers = Math.max(0, fightWatchers - 1);
  if (fightWatchers > 0 || fightTimer == null) return;
  window.clearInterval(fightTimer);
  fightTimer = null;
  // Nobody is asking any more, and the next watcher's first tick is what
  // makes it true again — a stale `true` would defer that watcher's first
  // retry for no reason.
  fightOn = false;
}

function fightIsOn(): boolean {
  return fightOn;
}

function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    queue.push(resolve);
  });
}

/**
 * A backend icon call that can never outlive `ms` — a slot MUST come back.
 * The game answers in milliseconds when the bundle is loaded, but a request
 * made while it is busy (mid-battle, mid-scene load) can hang indefinitely,
 * and a hung call holds one of the six slots forever. Six of those and every
 * later fetch waits for a turn that never comes, which is what stalled a video
 * export with no progress and no error.
 */
function withTimeout<T>(what: string, ms: number, call: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`icon ${what} timed out`)), ms);
    call.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(timer);
        // The rejection passes through as the backend gave it: `uiMsgFromError`
        // reads a translatable message out of exactly that value.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
        reject(e);
      },
    );
  });
}

/** The newest request goes first: it is on screen now, while the oldest may
 *  be for a row scrolled away long ago. */
function release(): void {
  const next = queue.pop();
  if (next) next();
  else active--;
}

/**
 * Many ids of one kind in ONE backend call — the batched sibling of
 * [`fetchIcon`], and the right call whenever a view knows its whole set of
 * icons up front (a gear grid, a build's nine pieces).
 *
 * Per-id fetching made the backend walk the game's asset catalogue once per
 * icon AND pay its pacing gate once per icon; batching collapses both. The
 * caches are shared with `fetchIcon`, so the two mix freely: whatever a batch
 * resolves is a memo hit for the components that render it, and ids already
 * known (memo or a fresh miss) never reach the backend at all.
 */
export async function fetchIcons(kind: IconKind, ids: string[]): Promise<void> {
  const now = Date.now();
  const wanted = [
    ...new Set(
      ids.filter((id) => {
        if (!id || iconMemo.has(`${kind}:${id}`) || shippedIcon(kind, id)) return false;
        const missedAt = iconMiss.get(`${kind}:${id}`);
        return missedAt == null || now - missedAt >= MISS_BACKOFF_MS;
      }),
    ),
  ];
  if (wanted.length === 0) return;
  // One slot for the whole batch: it is a single backend call, and holding
  // more would only starve the per-icon fetches sharing this gate.
  await acquire();
  try {
    const map = await withTimeout(
      `${kind} x${wanted.length}`,
      ICON_TIMEOUT_MS * Math.ceil(wanted.length / ICON_BATCH_MAX),
      api.icons(kind, wanted),
    );
    for (const id of wanted) {
      const uri = map[id];
      if (uri) memoIcon(`${kind}:${id}`, uri);
      // A miss is remembered exactly as `fetchIcon` does, so a grid full of
      // art the game hasn't loaded doesn't re-ask on every scroll.
      else iconMiss.set(`${kind}:${id}`, Date.now());
    }
  } catch {
    // Bridge down / game closed: leave the ids unknown so a later mount can
    // resolve them, rather than caching a miss the game never answered.
  } finally {
    release();
  }
}

export function fetchIcon(
  kind: IconKind,
  id: string,
  /** The picture at hand that did not load, if it did not. */
  broken: string | null = null,
): Promise<string | null> {
  const shipped = shippedIcon(kind, id);
  if (shipped && shipped !== broken) return Promise.resolve(shipped);
  const key = `${kind}:${id}`;
  const hit = iconMemo.get(key);
  if (hit) {
    // A hit is a USE: refresh its recency so the art on screen is the last
    // thing the LRU lets go of, not the first.
    memoIcon(key, hit);
    return Promise.resolve(hit);
  }
  const missedAt = iconMiss.get(key);
  if (missedAt != null && Date.now() - missedAt < MISS_BACKOFF_MS) {
    return Promise.resolve(null);
  }
  let p = iconInflight.get(key);
  if (!p) {
    p = acquire()
      .then(() => withTimeout(key, ICON_TIMEOUT_MS, api.icon(kind, id)))
      .then((uri) => {
        if (uri) memoIcon(key, uri);
        else iconMiss.set(key, Date.now());
        iconInflight.delete(key);
        release();
        return uri ?? null;
      })
      .catch(() => {
        iconMiss.set(key, Date.now());
        iconInflight.delete(key);
        release();
        return null;
      });
    iconInflight.set(key, p);
  }
  return p;
}

/**
 * One of the game's own AREA pictures (SSOT `icons.areaArt`), or null until
 * it is there. Never shipped: the backend asks the
 * running game once per game version and keeps it on disk (`resolve_art`).
 * The game holds the pictures only once it has shown its battle-mode screen,
 * so a miss is asked again, slowly, like any unresolved icon.
 */
export function useGameArt(name: string | null): string | null {
  return useIconSrc("art", name);
}

/** Synchronous cache peek (the video renderer draws only what's resolved). */
export function cachedIcon(kind: IconKind, id: string): string | null {
  return shippedIcon(kind, id) ?? iconMemo.get(`${kind}:${id}`) ?? null;
}

// ---- artifact art ----------------------------------------------------------
// Gear art is keyed by SPRITE NAME, not by artifact id: the game names one
// sprite per set+slot (e.g. "Speed_Helmet"), so thousands of pieces share a
// few hundred images. The name comes from the game's own artifact-avatar
// view-model (`artifact_icon_names`), asked for the handful of pieces a view
// shows; the sprite then goes through the same throttled `fetchIcon` path.

/** artifact id -> sprite name (null = the game has no art for it). */
const artifactName = new Map<number, string | null>();
const artifactNameInflight = new Map<number, Promise<void>>();

/**
 * Resolves these pieces' art: the id→sprite-name map, then the sprites — two
 * batched calls for a whole view, however many pieces it shows.
 *
 * The sprite pass is what makes gear art fast. Names dedupe hard (the game
 * draws one sprite per set+slot, so hundreds of pieces share a few dozen
 * images), and fetching them together means the backend asks the game once
 * rather than once per piece. Callers already invoke this per view, so they
 * get the sprites for free — `artifactIcon` is a cache read right after it.
 */
export async function fetchArtifactIconNames(ids: number[]): Promise<void> {
  // Ids another caller is already resolving are NOT ours to ask for, but we
  // must still wait for them: the sprite pass below reads `artifactName`, and
  // a name still in flight would be read as "no art" and silently dropped from
  // the batch — the piece then shows its fallback until something re-mounts it.
  const pending = ids
    .map((id) => artifactNameInflight.get(id))
    .filter((p): p is Promise<void> => p != null);
  const missing = ids.filter((id) => !artifactName.has(id) && !artifactNameInflight.has(id));
  if (missing.length > 0) {
    const p = api
      .artifactIconNames(missing)
      .then((map) => {
        // Only ids the backend actually ANSWERED are settled. It answers from
        // its persisted map when the bridge is down, so an id simply absent
        // from the reply is unresolved, not art-less — writing null for those
        // would retire the piece permanently and it would stay blank even once
        // the game came up. (`null` IS a real answer: "the game has no art".)
        for (const id of missing) {
          const key = String(id);
          if (key in map) artifactName.set(id, map[key] ?? null);
        }
      })
      .catch(() => {
        // Bridge down / game closed: leave the ids unknown so a later mount
        // (with the game up) can resolve them instead of caching a miss.
      })
      .finally(() => {
        for (const id of missing) artifactNameInflight.delete(id);
      });
    for (const id of missing) artifactNameInflight.set(id, p);
    pending.push(p);
  }
  await Promise.all(pending);
  // Now the sprites those names point at, in one more call. Deduped by
  // `fetchIcons`, so a grid of 200 pieces asks for the few dozen distinct
  // images it actually draws.
  const names = ids
    .map((id) => artifactName.get(id))
    .filter((n): n is string => typeof n === "string" && n.length > 0);
  if (names.length > 0) await fetchIcons(ICON_KIND_ARTIFACT, names);
}

// ---- SHIPPED gear art ------------------------------------------------------
// The picture the game draws for a real piece (a Stoneskin gauntlet, a
// Supersonic amulet). The combinations are BOUNDED — one image per set+slot,
// plus per-faction accessories — so they are pulled once and committed by
// scripts/sync-bundle-icons.mjs as `<setKindId>_<slotId>_<factionId>.webp`,
// which is exactly the three ids a `UiPiece` already carries.
//
// This is the same answer champion portraits give, and for the same reason:
// the art lives in a bundle the client mounts lazily, so a fresh client with
// no game running resolved NOTHING through the bridge path below and every
// piece fell back to a set emblem plus a slot glyph. A committed file renders
// instantly, offline, on every machine — and the bridge stays as the fallback
// for a combination we did not ship (a set added by a game update).
const gearArtByKey = shippedArt("gear");

/**
 * The shipped art for a piece, or null when we did not ship that combination.
 *
 * The SET's own art wins where it exists — that is the rule for all main gear
 * and for the ~18 sets that own accessory art. A faction-locked accessory
 * whose set has none falls through to the per-faction picture.
 *
 * The set probe is skipped for a piece with NO set, because `0_<slot>_0` does
 * not mean "this set's art": set 0 and faction 0 are the same absent value in
 * one key, so such a file would answer the set question for every set-0 piece
 * and hide its real faction art. The sync scripts do not write one; this
 * guards the lookup even if one reappears.
 */
export function shippedGearArt(piece: {
  set: number;
  slot: number;
  requiredFaction?: number;
}): string | null {
  const faction = piece.requiredFaction ?? NO_FACTION;
  if (piece.set !== NO_SET) {
    const bySet = gearArtByKey.get(`${piece.set}_${piece.slot}_${NO_FACTION}`);
    if (bySet) return bySet;
  }
  if (faction !== NO_FACTION) {
    return gearArtByKey.get(`${NO_SET}_${piece.slot}_${faction}`) ?? null;
  }
  return null;
}

/** The resolved art of one piece, or null while unknown/unavailable. */
export function artifactIcon(id: number): string | null {
  const name = artifactName.get(id);
  return name ? cachedIcon(ICON_KIND_ARTIFACT, name) : null;
}

/** Resolves a piece's art: sprite name first (batched), then the sprite. */
export async function fetchArtifactIcon(id: number): Promise<string | null> {
  if (!artifactName.has(id)) await fetchArtifactIconNames([id]);
  const name = artifactName.get(id);
  return name ? fetchIcon(ICON_KIND_ARTIFACT, name) : null;
}

// ---- champion tag (marker) names -------------------------------------------
// The roster carries a marker as a bare id; the game's enum member names are
// internal ("First" is displayed "Build I"), so the only honest source of
// label text is the client's own helper, via the bridge. One call per session
// — the map is static per game version.

let markerNames: Record<string, string> | null = null;
let markerNamesInflight: Promise<void> | null = null;
let markerNamesMissAt = 0;
const markerNameSubs = new Set<() => void>();

/** Tag names, fetched once per session. Ids the game doesn't name keep showing
 *  their number rather than a label it never used. While the bridge is down
 *  the fetch retries on the same slow cadence as a missed icon, so the labels
 *  appear by themselves once the game is up. */
export function useMarkerNames(): Record<string, string> {
  // A force-rerender handle, not state: the names live in the module-level
  // `markerNames` cache (one fetch per session, shared by every caller), and
  // this hook only needs a way to re-read it when that cache fills.
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (markerNames) return;
    const rerender = () => bump();
    markerNameSubs.add(rerender);

    const attempt = () => {
      if (markerNames || markerNamesInflight) return;
      if (Date.now() - markerNamesMissAt < MISS_BACKOFF_MS) return;
      markerNamesInflight = api
        .markerNames()
        .then((map) => {
          markerNames = map;
        })
        .catch(() => {
          // Game closed / bridge down: remember the miss (so every mounted
          // row doesn't re-ask at once) but never cache an empty map — the
          // names must still resolve once the game comes up.
          markerNamesMissAt = Date.now();
        })
        .finally(() => {
          markerNamesInflight = null;
          for (const fn of markerNameSubs) fn();
        });
    };
    attempt();

    const timer = setInterval(() => {
      if (markerNames) {
        clearInterval(timer);
        return;
      }
      if (!document.hidden) attempt();
    }, MISS_BACKOFF_MS);

    return () => {
      markerNameSubs.delete(rerender);
      clearInterval(timer);
    };
  }, []);
  return markerNames ?? {};
}

/** An in-game tag's label for every champion filter: the game's own name
 *  once the bridge answers; "no tag" and an unnamed tag's number are ours. */
export function useMarkerLabel(): (marker: number) => string {
  const t = useT();
  const names = useMarkerNames();
  return useCallback(
    (m: number) =>
      m === 0
        ? t("filter.champ.noInGameTag")
        : (names[String(m)] ?? t("teams.inGameTagNumber", { n: m })),
    [names, t],
  );
}

/**
 * The art for one `kind:id`, or null until it resolves: shipped art at once,
 * else the memo, else a fetch that retries quietly while the game has not
 * loaded the bundle. `id` null asks for nothing. The ONE fetch-and-retry
 * every game picture goes through (`GameIcon`, `useGameArt`).
 */
function useIconSrc(
  kind: IconKind,
  id: string | null,
  /** A picture at hand that did not load: the next door is asked. */
  broken: string | null = null,
): string | null {
  const key = id == null ? null : `${kind}:${id}`;
  // Shipped art needs no state, no fetch and no retry: it is a file URL that
  // is there on every machine, so it short-circuits everything below.
  const atHand = id == null ? null : shippedIcon(kind, id);
  const shipped = atHand === broken ? null : atHand;
  // The resolved art is stored WITH the key it belongs to, and read through
  // that key below. A new id therefore falls back to what's cached for *that*
  // id at once, during the same render — without it the component would keep
  // rendering the previous subject's art whenever the new one doesn't resolve
  // (game closed, bundle not loaded, miss backoff).
  //
  // The memo is only a BOOTSTRAP for the first paint (no placeholder flash on
  // remount); the effect below copies the hit into state at once. Rendering
  // from the memo alone was a real bug (the same icon
  // drawn twice on one screen, one of them a placeholder): the memo is an LRU,
  // a roster warm can push hundreds of avatars through it, and an instance
  // that had only ever read the memo lost its art on the next re-render —
  // while the sibling that had fetched it itself kept its own state.
  const [resolved, setResolved] = useState<{ key: string; src: string } | null>(null);
  useEffect(() => {
    if (shipped || id == null || key == null) return;
    let alive = true;
    let done = false;
    const attempt = () =>
      fetchIcon(kind, id, broken).then((uri) => {
        if (alive && uri) {
          done = true;
          setResolved({ key, src: uri });
        }
      });
    void attempt();
    // This instance is a reader of the fight flag for as long as it retries,
    // so it starts the shared poll and drops it again in the cleanup below.
    watchFight();
    // Art bundles load lazily in-game (skill-icon bundles e.g. load with the
    // champion screen / battle UI) — keep retrying quietly while the
    // placeholder shows, so icons pop in once the game loads their bundle.
    // Slow, jittered, and paused while hidden: a board full of unresolved
    // icons must not stampede the bridge (the inflight map dedupes per id).
    //
    // …and paused DURING A FIGHT. Each retry is an `/icon` that lands on the
    // game's render thread, measured live at up to 56 ms — three dropped
    // frames, repeated every ~15 s per unresolved icon, on the very screen a
    // fight fills with them. The FIRST attempt above still runs, so anything
    // resolvable still appears at once; only the re-ask waits. Nothing is
    // lost by waiting: an icon still missing now will not appear on the next
    // tick either, and the bundle this retry is watching for stays loaded
    // after the fight, which is when the retry resumes.
    const timer = setInterval(
      () => {
        // Settled on THIS instance's own answer, never on the memo: a memo
        // entry can be evicted under us, and a sibling's hit is copied in by
        // `attempt` anyway (a resolved promise, no bridge call).
        if (done) {
          clearInterval(timer);
          return;
        }
        if (document.hidden || fightIsOn()) return;
        void attempt();
      },
      ICON_RETRY_MS + Math.random() * ICON_RETRY_JITTER_MS,
    );
    return () => {
      alive = false;
      clearInterval(timer);
      releaseFight();
    };
  }, [key, kind, id, shipped, broken]);
  if (key == null) return null;
  return shipped ?? (resolved?.key === key ? resolved.src : (iconMemo.get(key) ?? null));
}

/** Bare art. NO `title` prop by design: a native browser tooltip is reserved
 *  for unrolling ellipsed text, so anything that needs a hover LABEL wraps
 *  this in `IconLabel` (the one hover idiom for icon-only surfaces). */
export function GameIcon({
  kind,
  id,
  size,
  fallback,
  round = false,
  hideMissing = false,
  alt,
  framed = false,
}: {
  /** "marker" = the in-game champion tag (UI/Icons/Markers/Default/{id});
   *  "resource" = account resources by ResourceTypeId enum name. */
  kind: Exclude<IconKind, typeof AppConsts.ICON_KIND_ARTIFACT | typeof AppConsts.ICON_KIND_ART>;
  id: string | number;
  size: number;
  fallback: string;
  round?: boolean;
  /** Draw nothing rather than the placeholder glyph — for art beside its
   *  own name, where a letter in a box says nothing the name does not. */
  hideMissing?: boolean;
  /** What the picture is called; `fallback` unless said. */
  alt?: string;
  /** The caller's own frame cuts the corners, and is the portrait. */
  framed?: boolean;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const src = useIconSrc(kind, String(id), broken);
  if (src)
    return (
      <Box
        component="img"
        src={src}
        alt={alt ?? fallback}
        draggable={framed ? false : undefined}
        onError={() => setBroken(src)}
        // A champion portrait: the face-card sweep checks it sits in a
        // `ChampFace` (docs/face-cards.md).
        data-portrait={kind === "hero" && !framed ? "" : undefined}
        sx={{
          width: size,
          height: size,
          // Square-ish by default: at effect-chip sizes the theme radius
          // (8px) IS a circle, which read as a different kind of thing from
          // the square skill art beside it.
          borderRadius: framed ? 0 : round ? "50%" : CONTROLS.microRadius,
          ...(framed && { display: "block" }),
          // Avatars and skill art are square-ish and want the crop. Tag
          // markers are NOT: the game draws crossed swords wide and the
          // speed boot tall, so `cover` lopped their ends off and every
          // chip read as a different, wrong scale. `contain` shows the
          // sprite the game drew, letterboxed into the same box.
          objectFit: kind === "marker" ? "contain" : "cover",
          flexShrink: 0,
        }}
      />
    );
  return hideMissing ? null : <IconPlaceholder glyph={fallback} size={size} />;
}

/** The rank of an item whose ranks the game draws with one picture: the
 *  chickens and Basalt. */
const ITEM_RANK = new Map<string, number>([
  ...Object.entries(gameSurface.leveling.chickenItems).map(([rank, item]): [string, number] => [
    item,
    Number(rank),
  ]),
  ...BASALT_RANK,
]);
/** A rank as the game writes it on an icon: a Roman numeral, a mark and not
 *  words, so never translated. Past VI, the number itself. */
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI"];
const romanRank = (rank: number): string => ROMAN[rank] ?? String(rank);

/** A resource's, shard kind's or black-market item's picture. A chicken and
 *  Basalt also wear their rank as a gold numeral on the corner ("Rank 2
 *  Chicken" wears II): the game draws every rank with one picture. Names
 *  stay in the host's hover. */
export function ItemIcon({
  item,
  size,
  named = false,
}: {
  item: string;
  size: number;
  /** The game's name for it on hover. */
  named?: boolean;
}) {
  if (named) {
    const name = gameNameOf(item);
    // The picture is the name: a screen reader reads the name, not the art.
    return (
      <IconLabel label={name}>
        <Box component="span" aria-label={name} role="img" sx={{ display: "inline-flex" }}>
          <ItemIcon item={item} size={size} />
        </Box>
      </IconLabel>
    );
  }
  const art = (
    <GameIcon
      kind={ITEMS[item] ? "item" : SHARDS[item] ? "shard" : "resource"}
      id={ITEMS[item]?.icon ?? SHARDS[item]?.icon ?? artOf(item)}
      size={size}
      fallback="◆"
    />
  );
  const rank = ITEM_RANK.get(item);
  if (rank == null) return art;
  return (
    <Box component="span" sx={{ position: "relative", display: "inline-flex", flex: "0 0 auto" }}>
      {art}
      <Box component="span" aria-hidden sx={TIER_MARK}>
        {romanRank(rank)}
      </Box>
    </Box>
  );
}
