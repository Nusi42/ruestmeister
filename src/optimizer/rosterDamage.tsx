/**
 * "How hard does she hit?" for every champion at once — the damage column the
 * roster surfaces show beside her stats.
 *
 * WHAT THE NUMBER IS: her STRONGEST damaging skill's expected damage, on the
 * gear she wears now, at her real crit chance, against ONE enemy shared by the
 * whole roster (Settings → Enemy defaults, over `DEFAULT_ENEMY` for the fields
 * that card does not carry). One enemy is the point — it makes the column
 * compare CHAMPIONS. A per-champion scenario would compare scenarios.
 *
 * It therefore disagrees with the optimizer's Damage column on purpose. That
 * one scores the skill the champion's own config picked, on the crit-HIT
 * reading (100% C.RATE presumed), against her own Enemy card; this one ranks
 * every skill and takes the best, on the AVERAGE reading. Two questions, two
 * numbers — see `NO_ROSTER_DAMAGE` and the column's own hover.
 *
 * WHY IT IS CACHED: the answer costs one probe sweep per damaging skill per
 * champion, which on a big roster is seconds of native work. It is fetched
 * once per (account × enemy × sync) and held; nothing recomputes while the
 * user scrolls, sorts, tags or filters. A sync moves `syncEpoch` — gear,
 * levels, ascensions and masteries all ride that signal — and an edit to the
 * Settings enemy moves the enemy key. Those are the only two things that can
 * change the answer, so they are the whole key.
 *
 * The cache is MODULE-LEVEL, not per component (`icons.tsx` sets the pattern).
 * Several surfaces ask the same question — the Champions table and the Teams
 * cards — and a `useState` cache would give each its own copy, so mounting the
 * second screen paid the whole sweep again and a screen re-entered after a
 * navigation paid it a third time. Keyed identically, they now share one
 * answer, and `inflight` collapses the concurrent asks of a shared mount into
 * a single native call.
 *
 * WHY IT RECOMPUTES PER CHAMPION: equipping gear used
 * to cost the WHOLE sweep again. `syncEpoch` moved, the key changed, and every
 * champion on the account was re-measured to learn that one of them now hits
 * differently — seconds of native work, repeated for each champion in a team
 * being re-geared.
 *
 * The fix is not to trust the equip flow to report who it touched. It is to
 * ask, of each champion, whether the INPUTS to her own damage number moved:
 * her sheets, her masteries, her form and the gear she wears (`champFingerprint`).
 * That is the honest question, and it answers the same for a change the app
 * made and one the game made — an in-game level-up or a piece moved outside
 * the app recomputes her too, while everyone else's number is carried over
 * untouched. A sweep after equipping one champion asks the backend for one
 * champion.
 */
import { grouped } from "../i18n/locale";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import Typography from "@mui/material/Typography";
import { api, type ChampionContext, type RosterDamageRow, type ScenarioConfig } from "../api";
import { Explainer } from "../components";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { useApp } from "../state";
import { type AccountData, type UiChampion, defaultDamage, enemyDefaults } from "./model";
import { NO_VALUE } from "../theme";

/** championId → her best skill's damage. Absent = no answer for her (no stat
 *  capture, or no damaging skill the probe could resolve). */
export type RosterDamageMap = ReadonlyMap<number, RosterDamageRow>;

const EMPTY: RosterDamageMap = new Map();

/** Why a champion's damage cell is blank. */
export const NO_ROSTER_DAMAGE: I18nKey = "roster.noDamageReading";

/** What the column means, for its header hover. Says the two things a reader
 *  would otherwise get wrong: which skill, and which enemy. */
export const ROSTER_DAMAGE_TIP: I18nKey = "roster.damageColumnTip";

/**
 * The sweeps already answered, and the ones still in the air — shared by every
 * surface that asks, so the cost is paid once per key for the whole app.
 *
 * Successes only. A failed or preempted sweep is deliberately NOT remembered:
 * it means "ask again later", and holding it would leave the column blank
 * until the next sync.
 */
const answered = new Map<string, RosterDamageMap>();
const inflight = new Map<string, Promise<void>>();
/**
 * Per key, the fingerprint each answered champion was measured AT
 * (`champFingerprint`) — championId → fingerprint.
 *
 * This is what makes a recompute targeted. Holding the answer alone says
 * "she hit for 12,480"; holding it beside the inputs says "she hit for 12,480
 * ON THIS gear, these sheets, these masteries", and a later read can ask
 * which champions that is no longer true of.
 *
 * Kept apart from `answered` rather than folded into the row: the row is the
 * backend's wire type and must stay exactly what it answers with.
 */
const measuredAt = new Map<string, Map<number, string>>();
/**
 * Keys whose last sweep did NOT answer — it failed, or came back preempted.
 *
 * Held apart from `answered` on purpose. A surface reading one of these shows
 * the blank column that says "no reading", but the key is not settled: the
 * next mount asks again, so a bridge hiccup costs one screen rather than
 * blanking the column until the next sync moves the key. Cleared the moment a
 * sweep for that key starts, so "asking again" never reads as "answered".
 */
const failed = new Set<string>();
/** Mounted readers, woken when a key lands. */
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function wake() {
  for (const fn of listeners) fn();
}

function publish(key: string, value: RosterDamageMap, prints: Map<number, string>) {
  answered.set(key, value);
  measuredAt.set(key, prints);
  failed.delete(key);
  wake();
}

/**
 * Everything a champion's damage number is computed FROM, as one string.
 *
 * The backend reads exactly these (`optimizer_roster_damage` → `champion_ctx`
 * → `skill_profiles` → `compile_damage`): her oracle sheets, her mastery
 * sheet and the nodes she has learned, her form-2 sheets, and the pieces she
 * wears. Her kit is decided by `typeId`, which moves with an ascension or a
 * metamorph. Change any of them and her number can move; change nothing here
 * and it cannot, whatever else the sync brought in.
 *
 * Level, grade, blessing and relic are NOT listed on purpose: none of them is
 * read by the damage path directly — they move the number only THROUGH the
 * oracle sheets (`base` / `totalBonus`), which are listed. A level-up with no
 * captured sheet yet is a champion whose number could not be computed anyway.
 *
 * Worn gear is folded in as the piece IDS she wears, in slot order. A piece
 * that is levelled or glyphed while worn keeps its id — but that edit lands
 * in her `totalBonus`/`artifactsBonus` sheets, so the fingerprint moves
 * regardless. Ids alone are what tell a SWAP apart, which is the equip case
 * this is here for.
 */
function champFingerprint(c: UiChampion): string {
  return JSON.stringify([
    c.typeId,
    c.ascension,
    c.base,
    c.totalBonus,
    c.artifactsBonus,
    c.masteriesBonus,
    c.masteryIds,
    c.ignoreDefOther,
    c.alt,
    // Slot order, so a stable loadout is a stable string.
    Object.keys(c.equipped)
      .sort()
      .map((slot) => `${slot}:${c.equipped[slot]}`),
  ]);
}

/**
 * The roster's damage map for `data`, or null until it lands.
 *
 * Returns `EMPTY` rather than null once a sweep has answered with nothing, so
 * a surface can tell "still working" from "asked and there is nothing".
 */
export function useRosterDamage(data: AccountData | null): RosterDamageMap | null {
  const { config, syncEpoch } = useApp();
  // The scenario every champion is measured in. Built through the SAME door
  // the Optimizer builds a fresh one with, so the Settings card means the
  // same thing here as it does there.
  const scenario = useMemo(
    (): ScenarioConfig => defaultDamage(enemyDefaults(config)) as ScenarioConfig,
    // The WHOLE config: a default aimed at a named target resolves through
    // the target list, so re-aiming one has to rebuild this scenario too.
    [config],
  );
  // No context: this column is a reading of the champion HERSELF, so there is
  // no leader beside her and no area chosen for her. A run's aura and area
  // belong to that run's scenario — folding some default one in here would
  // add a bonus nobody configured to every row of the roster.
  const context: ChampionContext | undefined = undefined;
  // The account and the enemy are what make an answer a DIFFERENT answer:
  // change either and every champion's number is measured against something
  // else, so nothing carries over. `syncEpoch` is deliberately NOT in the key
  // any more — a sync means "something in the store
  // moved", not "every damage number is wrong", and folding it in here threw
  // the whole roster's answer away each time gear was equipped. What a sync
  // actually changed is decided per champion below, against the fingerprints
  // the held answer was measured at.
  //
  // `data` itself is still not in the key: its identity changes on every tag
  // (champTable's own memo learned that the hard way).
  const key = `${data?.accountId ?? ""}:${JSON.stringify(scenario.enemy)}`;
  // Only the champions whose own damage inputs have moved since this key was
  // last answered — the whole roster on a first read, one champion after one
  // was re-geared, and nobody at all for a sync that touched something else.
  // Recomputed as the store moves (`syncEpoch`), which is the signal that any
  // of it COULD have changed.
  //
  // Keyed on `data.champions`, NOT on `data`: a tag write rebuilds the
  // account object around the very same champion array (`useAccount`:
  // `{ ...cache.data, tags }`), and fingerprinting 1600 champions — six
  // stat sheets and an alt-form object stringified apiece — every time a
  // piece is marked is the same identity churn the key comment above warns
  // about, one level down.
  const champions = data?.champions;
  const stale = useMemo(() => {
    if (!champions) return [];
    const prints = measuredAt.get(key);
    // Nothing held for this key: everyone is stale, and `null` asks the
    // backend for the whole roster rather than naming 1600 ids on the wire.
    // Taken BEFORE any fingerprint is computed — there is nothing to compare
    // against, so a first read must not pay to stringify the whole roster.
    if (!prints) return null;
    const moved: number[] = [];
    for (const c of champions) {
      // A champion with no held print is new to this key and stale outright;
      // checking that first spares the stringify in the one case where its
      // answer cannot matter.
      const was = prints.get(c.id);
      if (was === undefined || was !== champFingerprint(c)) moved.push(c.id);
    }
    return moved;
    // `syncEpoch` is what makes this re-read the store's champions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [champions, key, syncEpoch]);
  // A list of ids is a new array each render; its CONTENT is what decides
  // whether there is work, so the effect keys on that.
  const staleKey = stale === null ? "*" : stale.join(",");
  useEffect(() => {
    if (!data) return;
    // Answered, and nothing has moved since: the held answer still stands for
    // every champion. This is the case equipping used to miss.
    if (answered.has(key) && staleKey === "") return;
    // Already being asked by another surface. This is the whole point of the
    // shared cache — the Teams cards and the Champions table ask the same key
    // and only the first of them pays for it.
    if (inflight.has(key)) return;
    // Re-asking, so whatever the last attempt failed with is no longer what
    // this key says.
    failed.delete(key);
    // What is being asked for, and what is already known. A targeted sweep
    // answers only for `ids`; everyone else's row is carried over.
    const ids = stale ?? undefined;
    const held = answered.get(key);
    const heldPrints = measuredAt.get(key);
    const run = api
      .optimizerRosterDamage(data.accountId, scenario, context, ids)
      .then((r) => {
        // A preempted sweep answers for part of what was asked. Publishing
        // that would blank the rest of the column as though those champions
        // had no damage; the next request's answer is the one worth holding —
        // so this key stays UNSETTLED and is asked again.
        //
        // UNSETTLING it has to be explicit now that a targeted sweep MERGES.
        // `failed` alone was enough while a key held either an answer or
        // nothing: the getter reads `answered` first, so a held answer masks
        // the flag entirely, and the effect — keyed on `staleKey`, which a
        // preempt does not move — never fired again. The stale row then sat
        // there reading gear the champion no longer wears until the surface
        // remounted. Dropping the held answer restores both promises this
        // module makes: `answered` is successes only, and `failed` means
        // "ask again".
        if (!r.complete) {
          answered.delete(key);
          measuredAt.delete(key);
          failed.add(key);
          return;
        }
        // A FULL sweep replaces the answer; a targeted one is merged into it,
        // so the champions nobody asked about keep the number they had.
        const merged = ids ? new Map(held ?? EMPTY) : new Map();
        // A champion who was asked about and came back with no row has no
        // honest number any more (her capture went away, or her last damaging
        // skill did) — her stale row must go rather than linger as a reading
        // of gear she no longer wears.
        if (ids) for (const id of ids) merged.delete(id);
        for (const row of r.rows) merged.set(row.championId, row);
        // The inputs each champion in the new answer was measured at. Carried
        // over for everyone the sweep did not cover, so the next diff compares
        // against the right thing.
        const asked = ids && new Set(ids);
        const prints = ids ? new Map(heldPrints ?? []) : new Map<number, string>();
        for (const c of data.champions) {
          if (!asked || asked.has(c.id)) prints.set(c.id, champFingerprint(c));
        }
        // A champion who has LEFT the account (sold, or the roster shrank)
        // must not keep a row or a fingerprint: the row would show a number
        // for someone who is gone, and the fingerprint would keep her out of
        // every future diff. A full sweep rebuilt both from scratch, so this
        // is only the merged path's problem.
        if (asked) {
          const roster = new Set(data.champions.map((c) => c.id));
          for (const id of [...prints.keys()]) if (!roster.has(id)) prints.delete(id);
          for (const id of [...merged.keys()]) if (!roster.has(id)) merged.delete(id);
        }
        publish(key, merged, prints);
      })
      .catch(() => {
        // No reading is a blank column, never a broken screen — the same
        // stance every derived-number surface takes. Recorded as a failure
        // rather than as an answer: a transient bridge error must not settle
        // the key, or the column stays blank until the next sync. Unsettled
        // the same way a preempt is, and for the same reason.
        answered.delete(key);
        measuredAt.delete(key);
        failed.add(key);
      })
      .finally(() => {
        inflight.delete(key);
        wake();
      });
    inflight.set(key, run);
    // NOT cancelled on unmount: the answer is shared and keyed, so a sweep the
    // user navigated away from still lands in the cache for whoever asks next
    // — the opposite of the per-component version, where an in-flight result
    // had nowhere to go.
    // `scenario`/`context` are memoized from what the key already names, and
    // `stale`/`data` are what `staleKey` is computed from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, data?.accountId, staleKey]);
  // A settled answer if there is one; `EMPTY` (a blank column, not a spinner)
  // if the last sweep for this key failed or came back preempted; null while
  // one is still in the air. `EMPTY` is a module constant, so this stays
  // referentially stable across reads — `useSyncExternalStore` demands it.
  const held = useSyncExternalStore(
    subscribe,
    () => answered.get(key) ?? (failed.has(key) ? EMPTY : null),
    () => null,
  );
  // A champion who has LEFT the account keeps no number. Her row would only
  // ever be read through her id, and nothing on screen holds the id of a
  // champion the roster no longer lists — so this costs nothing to leave, and
  // the map is handed over as it stands. It is CLEANED on the next merge
  // (see the publish above), which is where a growing map would matter.
  return data ? held : EMPTY;
}

/** One champion's damage as a number, or the dash that says why there isn't
 *  one — the ONE renderer, so the hover plate and the roster table cannot
 *  drift on how a missing reading or a floor reads. */
export function DamageValue({
  row,
  here = false,
}: {
  row?: RosterDamageRow;
  /** The reading is against the PLACE's enemy with its bonuses (a card's
   *  second column), not the Settings enemy: the hover says so, and the
   *  number wears the accent every "here" cell wears. */
  here?: boolean;
}) {
  const t = useT();
  if (!row) {
    const why = t(NO_ROSTER_DAMAGE);
    return (
      <Explainer wrap tip={why}>
        <Typography variant="label" aria-label={why}>
          {NO_VALUE}
        </Typography>
      </Explainer>
    );
  }
  // A partial estimate is a FLOOR, and says so the way the app says it
  // everywhere else — the sign in front of the number, detail on hover.
  const text = `${row.partial ? "≥" : ""}${grouped(Math.round(row.damage))}`;
  const why = damageDetail(t, row, here);
  return (
    <Explainer wrap tip={why}>
      <Typography
        variant="label"
        aria-label={why}
        sx={here ? { color: "primary.main" } : undefined}
      >
        {text}
      </Typography>
    </Explainer>
  );
}

/** Which skill produced the number, and whether it is a floor — the hover
 *  that keeps the column explainable ("why is that number that?"). */
export function damageDetail(t: TranslateFn, row: RosterDamageRow, here = false): string {
  const skill = `A${row.kitIndex + 1}`;
  // name-mark-allow: a skill slot ("A3"), not a skill's name
  return t(
    row.partial ? "roster.damageFromFloor" : here ? "roster.damageFromHere" : "roster.damageFrom",
    { skill },
  );
}
