// The optimizer's run HISTORY: every run the user
// pressed Optimize for and did not cancel within its first seconds lands here,
// results included, so any of them can be put back on screen later — the
// champion, the settings it scored AND its builds — without searching again.
//
// It is a list of what was RUN, not of how often: the same setup on the same
// champion replaces its earlier row (the store's rule, keyed on the champion
// and the canonical settings), and the list keeps at most the configured
// number of runs (Settings → Optimizer search). Both rules bite only when a
// run is added or the list is read — never as the Settings number is typed.
//
// Two payloads per row, deliberately: the store LISTS the small `meta` (what a
// row shows) and hands over the full entry (settings + builds) only when one
// is picked — a thousand runs with their builds is megabytes the pick list has
// no use for.

import type { StoredHistoryRow } from "../api";
import type { TranslateFn } from "../i18n";
import {
  type OptimizerSettings,
  type SavedRun,
  STAT_LABELS,
  inStatOrder,
  normalizeSavedRun,
  promotedTieBreak,
  setName,
  theorycraftActive,
  tieBreakLabel,
} from "./model";

/** How long after pressing Optimize a Cancel still reads as "never mind": a
 *  run stopped inside this window is dropped rather than joining the history.
 *  Anything longer was a run the user meant, cancelled or not — its results
 *  so far are kept like any other's. */
export const HISTORY_GRACE_MS = 5000;

/** The `championId` a TEAM row is stored under. The store keys a row on
 *  (champion, setup) and dedupes on it; no champion has id 0, so team rows
 *  share a namespace of their own and a team's setup (its id) decides the
 *  rest — one row per team, refreshed when it runs again. */
export const TEAM_HISTORY_CHAMPION = 0;

/** A TEAM run's row. A team is optimized as one act —
 *  its members run in order, each reserving gear from the next — so it is one
 *  thing that happened, and it lists as one row. Five separate champion rows
 *  said nothing about the run they belonged to and pushed everything else
 *  past the cap.
 *
 *  The MEMBERS' runs are still saved per champion (`store_save_run`), so
 *  re-picking one shows her result and her Results tab survives a restart —
 *  it is only the history LIST that stopped repeating them. */
export type TeamRunMeta = {
  /** The stored team's id, so picking the row can select it again. */
  teamId: string;
  /** Its name at run time — the row must read even if the team is gone. */
  teamName: string;
  /** The members in RUN order (first picked gear first), for the detail line
   *  and for rebuilding the subject when the team itself has been deleted. */
  members: { heroId: number; name: string | null }[];
};

/** What a history row SHOWS — the store lists this without the builds. */
export type RunHistoryMeta = {
  /** Champion name at run time, so the row reads without the roster.
   *  Null on a team row — `team.teamName` names it instead. */
  championName: string | null;
  /** The setup in one line — see `historySummary`. */
  summary: string;
  /** How many builds the run kept. On a team row, across every member. */
  builds: number;
  /** Whether the search finished on its own (vs Cancel / Finish). */
  complete: boolean;
  /** The run theorycrafted (glyph floors, ascension picks, upgrades). A flag
   *  rather than a word in `summary`: the row draws it as a badge, and a
   *  badge cannot be read out of a string without parsing prose. On a team
   *  row: ANY member theorycrafted. */
  theorycraft: boolean;
  /** Present on a TEAM row, absent on a champion's. */
  team?: TeamRunMeta;
};

/** One listed row: the store's columns plus the decoded `meta`. */
export type RunHistoryRow = {
  id: string;
  championId: number;
  finishedMs: number;
  meta: RunHistoryMeta;
  /** Pinned by the user. The store is what ENFORCES it (the cap steps over
   *  locked rows, and a delete refuses them however the ids were gathered);
   *  this flag is what the list draws and what the menu offers to toggle. */
  locked: boolean;
};

/** One entry in full — what a pick restores. The run carries the champion,
 *  the settings it scored, and the builds.
 *
 *  A TEAM entry carries one such run PER MEMBER, in run order, plus the team
 *  it belonged to: picking it puts the whole team back on screen, where
 *  picking a champion row puts one champion back. `run` is then the FIRST
 *  member's, so every reader that only knows about champion rows still shows
 *  something true rather than nothing. */
export type RunHistoryEntry = {
  championName: string | null;
  run: SavedRun;
  team?: TeamRunMeta;
  /** The members' runs, in the order they ran. Team entries only. */
  memberRuns?: SavedRun[];
};

/** The store payload of an entry — the ONE spelling, so add and read agree. */
export function historyEntryPayload(e: RunHistoryEntry): Record<string, unknown> {
  return {
    championName: e.championName,
    run: e.run,
    ...(e.team ? { team: e.team, memberRuns: e.memberRuns ?? [] } : {}),
  };
}

/** A stored entry → `RunHistoryEntry`, tolerating older/foreign payloads
 *  (null when the run inside is not one the app can render).
 *
 *  `base` is the settings base the LIVE settings were built from, and it must
 *  be passed wherever one is in reach: a restored run's settings BECOME the
 *  live ones (and are written back to the store), so decoding them against the
 *  bare shipped defaults silently re-aims the scenario at the shipped Squishy
 *  instead of the configured target. Same trap `mergeSettings` documents. */
export function normalizeHistoryEntry(
  raw: unknown,
  base?: OptimizerSettings,
): RunHistoryEntry | null {
  if (raw == null || typeof raw !== "object") return null;
  const p = raw as {
    championName?: unknown;
    run?: unknown;
    team?: unknown;
    memberRuns?: unknown;
  };
  const run = normalizeSavedRun(p.run, base);
  if (!run) return null;
  const team = normalizeTeamRunMeta(p.team);
  return {
    championName: typeof p.championName === "string" ? p.championName : null,
    run,
    ...(team
      ? {
          team,
          memberRuns: (Array.isArray(p.memberRuns) ? p.memberRuns : [])
            // Not point-free: `normalizeSavedRun` takes a settings base as its
            // second argument, and `map` would hand it the array index.
            .map((r) => normalizeSavedRun(r, base))
            .filter((r): r is SavedRun => r != null),
        }
      : {}),
  };
}

/** A stored team meta → `TeamRunMeta`; null when it is not one (a champion
 *  row, or a payload from before team rows existed). */
function normalizeTeamRunMeta(raw: unknown): TeamRunMeta | null {
  if (raw == null || typeof raw !== "object") return null;
  const t = raw as { teamId?: unknown; teamName?: unknown; members?: unknown };
  if (typeof t.teamId !== "string" || typeof t.teamName !== "string") return null;
  const members = (Array.isArray(t.members) ? t.members : [])
    .map((m) => {
      const row = m as { heroId?: unknown; name?: unknown };
      return typeof row.heroId === "number"
        ? { heroId: row.heroId, name: typeof row.name === "string" ? row.name : null }
        : null;
    })
    .filter((m): m is { heroId: number; name: string | null } => m != null);
  return { teamId: t.teamId, teamName: t.teamName, members };
}

/** A listed store row → `RunHistoryRow`, with a meta that always renders. */
export function normalizeHistoryRow(row: StoredHistoryRow): RunHistoryRow {
  const m = (row.meta ?? {}) as Partial<RunHistoryMeta>;
  return {
    id: row.id,
    championId: row.championId,
    finishedMs: row.finishedMs,
    locked: row.locked === true,
    meta: {
      championName: typeof m.championName === "string" ? m.championName : null,
      summary: typeof m.summary === "string" ? m.summary : "",
      builds: typeof m.builds === "number" ? m.builds : 0,
      complete: m.complete === true,
      theorycraft: m.theorycraft === true,
      ...(normalizeTeamRunMeta(m.team) ? { team: normalizeTeamRunMeta(m.team)! } : {}),
    },
  };
}

/** The list's meta for a run about to be added. */
export function historyMetaOf(entry: RunHistoryEntry, t: TranslateFn): RunHistoryMeta {
  if (entry.team) {
    const runs = entry.memberRuns ?? [];
    return {
      championName: null,
      summary: teamHistorySummary(entry.team, t),
      builds: runs.reduce((n, r) => n + r.builds.length, 0),
      // A team ran to its end only if every member did — one member cancelled
      // is a team that did not finish, and the row must not claim otherwise.
      complete: runs.length > 0 && runs.every((r) => r.complete),
      theorycraft: runs.some((r) => theorycraftActive(r.settings)),
      team: entry.team,
    };
  }
  return {
    championName: entry.championName,
    summary: historySummary(entry.run.settings, t),
    builds: entry.run.builds.length,
    complete: entry.run.complete,
    theorycraft: theorycraftActive(entry.run.settings),
  };
}

/** How many of a team row's members show their face — the count the summary
 *  reasons about, and the count `historyMenu` draws. It lives HERE because
 *  both sides must agree: the line only says "N champions" for a team the
 *  portraits cannot show whole, so a menu that drew a different number of
 *  faces would print a redundant count or drop a needed one.
 *
 *  Six is a full team, so most rows show every member. */
export const TEAM_FACES = 6;

/** A TEAM row's one line: nothing the portraits already say.
 *
 *  It used to name the first three members. But the row draws up to
 *  `TEAM_FACES` faces beside it, and for a team that fits, those faces ARE
 *  the roster and the count — repeating three of the names as prose was the
 *  same fact twice and the longest thing on the line. So the names are gone,
 *  and the count survives only where the portraits fall short: a team LARGER
 *  than the faces shown, where "8 champions" says what the six faces cannot.
 *
 *  A team that fits therefore has no line at all — its tag, its builds and
 *  its badges are the whole row, which is the point.
 *
 *  Filtering is unaffected: `historyMenu` matches member names against
 *  `meta.team.members`, never against this string. */
export function teamHistorySummary(team: TeamRunMeta, t: TranslateFn): string {
  const n = team.members.length;
  return n > TEAM_FACES ? t("history.nChampions", { n }) : "";
}

/** How many scored things the summary names before it says "+N". */
const SUMMARY_NAMED = 3;

/**
 * A setup in one line, for the history row: what the run scored and its set
 * rules — "eHP + SPD · 4 Savage". Enough to tell two runs on the same
 * champion apart at a glance; the full settings come back when the row is
 * picked. What the run WAS rather than what it looked for — theorycraft, alt
 * form, a search that stopped early — is a badge on the row, not a word here.
 */
export function historySummary(s: OptimizerSettings, t: TranslateFn): string {
  const scored: string[] = [];
  // The two named objectives read from the catalog, like every other word a
  // user sees — they were English literals here, so a German build printed
  // "eHP + Damage" in the middle of a translated row. The STAT abbreviations
  // below are the game's own vocabulary (the glossary keeps them as-is).
  if (s.ehpPriority > 0) scored.push(t("stats.rowEhp"));
  if (s.damage.priority > 0) scored.push(t("stats.rowDamage"));
  for (const [axis, c] of inStatOrder(s.stats))
    if (c != null && c.priority > 0) scored.push(STAT_LABELS[axis]!);
  let objective: string;
  if (scored.length > 0) {
    objective =
      scored.length > SUMMARY_NAMED
        ? `${scored.slice(0, SUMMARY_NAMED).join(" + ")} +${scored.length - SUMMARY_NAMED}`
        : scored.join(" + ");
  } else {
    // A score-less run ranks by its first tie breaker (see `promotedTieBreak`).
    // With no tie breakers either, nothing ordered the builds at all — the
    // run kept what it found. "nothing scored" said that, but beside a build
    // count it read as a contradiction ("5 builds · nothing scored" — then
    // what are the five?). The builds are real; it is
    // the RANKING that was absent, so the line says that instead.
    const promoted = promotedTieBreak(s);
    objective = promoted != null ? tieBreakLabel(promoted, t) : t("history.noRanking");
  }

  const parts: string[] = [objective];
  const required = s.requiredSets.map((r) => `${r.pieces} ${setName(r.set, t)}`);
  if (required.length > 0) parts.push(required.join(", "));
  if (s.excludedSets.length > 0) {
    parts.push(t("history.banned", { count: s.excludedSets.length }));
  }
  // With alternatives the rules above are setup 1's; the count says the rest.
  // Always plural: the guard means there is at least one alternative, so the
  // count is 2 or more and a singular key would be unreachable.
  if (s.setAlternatives.length > 0) {
    parts.push(t("history.setupsMany", { count: s.setAlternatives.length + 1 }));
  }
  // "alt form" and "theorycraft" used to end this line. Theorycraft is a
  // BADGE on the row now (`meta.theorycraft`) — a state of the run rather
  // than a part of its setup, and a badge says so in less width than another
  // dot-separated word. The FORM is simply not shown: a run reads by its
  // champion and what it searched, not by which sheet it scored.
  return parts.join(" · ");
}
