// The optimizer's QUEUE — THE one runner: every search goes through here. Singles and
// whole teams intermix on ONE ordered list, one runner, one gear reserve.
//
// VOCABULARY. What this file calls a GEAR GROUP's entry (`reservesGear`) was
// "locked" and "loose" once, then "reserving" and "free" until the
// queue became GROUPS: `SOLO` and the gear groups. The word
// `lock` belongs to the TEAM lock — a team settled against edits
// (`Team.locked`) — a different thing about a different subject. Nothing here
// is a lock: an entry in a gear group RESERVES gear.
//
// ORDER IS THE POINT. Entries are searched top-down, and each one picks over
// what the ones above it left — so an entry's PLACE decides who wins a
// contested piece. The card draws the list in that order and nothing else,
// which is why it stopped grouping reserving and free rows into sections:
// the grouping sorted rows away from the order that governs them.
//
// ONE EXCEPTION TO ORDER, and it is a decision rather than a result:
// a SET-ASIDE subject — an unticked row, or an unticked
// member — is not going to run, so what it holds is spoken for whoever sits
// above it. Its holds bind the whole queue, its reserve is written the moment
// it is set aside (run or not), and every reset passes over it the way the
// runner does. "This champion is good enough; re-tune the others around her"
// is the gesture: hold her build (or what she wears), untick her, run the
// rest. Tick her back in and, if she has not run, her claim waits for her
// turn again.
//
// GROUPS, and the difference between them is the whole design
// (docs/optimizer-queue.md is the rule set this file implements). The queue
// is SOLO plus at least one GEAR GROUP; `entries` is kept in run order, Solo
// first (`normalizeOrder`).
//
//  - A GEAR GROUP. Inside it no piece is shared and the top entry picks
//    first: an entry's winning gear is held away from every other entry of
//    the SAME group (`holdsAgainst`). That is what buys the promise the card
//    makes: EVERY CHAMPION OF A GROUP CAN WEAR ITS BUILD AT THE SAME TIME — no
//    piece is promised twice. Nothing is kept between groups.
//  - SOLO. Queues like anything else, but reserves no gear and honors none:
//    it answers "what is her ceiling?", not "what can she have?" A team in
//    Solo still keeps its members from each other.
//
// ONE CHAMPION, SEVERAL ENTRIES (scoped to groups).
// Solo shares a champion freely: it takes nothing off the table,
// and "Kael alone" is a different question from "Kael in Siege A". The same
// champion or team may sit in several groups, or twice in one. Only the SAME
// subject pressed again, in the group it already sits in, re-runs its own
// entry instead of adding a copy.
//
// Entries of one gear group share BY ORDER. Of the entries of the group
// containing a champion, the FIRST builds her (`builderOf`); in every later
// one she is BUILT ABOVE — she sits out its run, and her team-mates run
// around the build the builder holds, which `ledgerFor` already keeps from
// them. One champion, one build per group, so the promise holds without
// refusing or removing anything. Built above is a reading of the order, never
// stored; `settleBuiltAbove` clears what a champion held in an entry the
// moment she becomes built above there. A SINGLE in a gear group has nothing
// around her, so built above would leave it nothing to run: that cue is
// refused (`canCue`).
//
// NOTHING LEAVES THE QUEUE UNLESS THE USER REMOVES IT. No press, team edit or
// reload takes an entry out to make room for another.
//
// Lifecycles, in one place:
//  - The QUEUE persists per account (store family `optimizerQueue` — the key
//    predates the UI rename and STAYS, because renaming it would orphan every
//    existing store and break restoring old backups), so a cued evening's
//    work survives an app restart.
//  - A FINISHED ENTRY STAYS, whatever its group. In a
//    gear group the row IS the membership — it reserves the build, so the
//    card keeps it in place, still marked. A Solo row reserves nothing, but
//    it stays too: one rule for every row, its result is read and re-run
//    where it sits, and no row vanishes from under the pointer mid-run.
//    The card's "Clear finished" is the user's sweep (`clearFinishedFree`).
//  - The GEAR RESERVE is the reserving entries' `reserved` rows: winning
//    piece ids per finished subject. Because a reserving row cannot leave
//    while it holds, removing such a row and releasing its gear are ONE act
//    — there is no separate release. Tags are the durable trace, if a team
//    switches them on.
//  - The RUNNER is module state (it outlives the page): the drive loop is a
//    plain async function that keeps running while the user visits other
//    pages. It is NOT auto-resumed on app start — starting the queue is the
//    Optimize press (or Run on the rail).
//  - The WATCHER (`searchWatch`) tracks the live search — stage, rate, last
//    gain, convergence, soft pause — at module level, so a page switch can
//    never freeze its clocks (the remount bugs live here
//    now, structurally immune). It also adopts an ORPHAN search: one that was
//    started before a webview reload and has no loop anymore.
//
// One search at a time, app-wide: the runner refuses to start while an orphan
// search is live (ctx.manualBusy) — the solver owns one native search.

import { useSyncExternalStore } from "react";
import { finiteNums, num, nums } from "../decode";
import type { I18nKey, TParams, TranslateFn } from "../i18n";
import { listen } from "@tauri-apps/api/event";
import {
  api,
  EQUIP_SYNC_HOLD,
  OPTIMIZER_PROGRESS_EVENT,
  storeAfterEquip,
  uiMsgFromError,
  type OptimizerProgress,
  type OptimizerRunResult,
  type SearchPhase,
  type SolverBuild,
} from "../api";
import {
  activeTeamTag,
  DEFAULT_CONVERGE_SECONDS,
  gainLabel,
  grantVariantLabel,
  grantVariants,
  scoreScale,
  mergeSettings,
  runnableSetups,
  scoresNothing,
  setupLabel,
  isAbsentId,
  materializedTeamPlan,
  teamEditable,
  solverSettings,
  withAutoTag,
  withRecordedGear,
  pieceIndex,
  withTag,
  decodeSavedGearCopy,
  samePieces,
  sameRecord,
  type AccountData,
  type SavedGearCopy,
  type OptimizerSettings,
  type SavedRun,
  type Tags,
  type Team,
  type TeamBound,
  type TeamPlan,
  type Teams,
  champIndex,
  decodeTeamBounds,
  withTeamBounds,
  memberLinks,
  mergeTeamSettings,
  teamMemberSettings,
} from "./model";
import { sharedScenarioOf } from "./teamScenario";
import {
  memberPresent,
  relationStatuses,
  teamBoundsFor,
  teamRelations,
  wornReading,
  type MateState,
  type RelEdge,
  type RelStatus,
  type RelationWorld,
} from "./relations";
import type { FightPlace } from "../plans";
import { markName } from "../nameMark";

// ---------------------------------------------------------------------------
// model
// ---------------------------------------------------------------------------

/** What has HAPPENED to an entry. Being set aside is not one of these:
 *  it used to be a fifth state, which meant a
 *  finished row could not be left out of the next run without throwing its
 *  result away. It is the `skipped` flag beside the state now — a done row
 *  stays done, and the flag alone says whether Play runs it again. */
export type QueueState = "waiting" | "live" | "done" | "failed";

/** WHERE an entry sits: `SOLO`, or the id of one of the queue's gear groups
 *  (`OptimizerQueue.groups`). Solo is the one group every queue has and it is
 *  never stored as a list: an entry whose `group` is `SOLO` is in it. */
export type GroupId = string;
export const SOLO: GroupId = "solo";
/** The id of the first gear group — the one a queue stored before groups
 *  (MIGRATION) gets, and the one an empty queue starts with. */
export const FIRST_GEAR_GROUP: GroupId = "gear";

/** What a finished entry SHOWS. Held on the entry rather than read from
 *  `data.runs`: that map is one row per CHAMPION,
 *  overwritten by her next run — so a reserving row, which now outlives its
 *  run by design, would silently display a later free run's number. An
 *  entry reports what IT scored. */
export type QueueOutcome = {
  /** Best build's score, and the equipped baseline it beat. */
  score: number;
  base: number;
  /** How many builds the run kept, and when it landed. */
  builds: number;
  finishedMs: number;
  /** The winning build's pieces — what the row's Equip puts on.
   *  Kept here rather than read from the reserve
   *  ledger, which holds the top N builds' pieces merged, or from
   *  `data.runs`, which a later run of the same champion overwrites. */
  pieces: number[];
  /** The winning build's stat totals — the number a team-mate's relation
   *  reads off this result (F16). Absent on outcomes written before it and
   *  on a member who kept what she wears: such a result reads her current
   *  gear, which is what it is. No migration step: nothing was renamed. */
  totals?: number[];
};

/** An entry's own gain over the gear its champion was wearing, formatted the
 *  one way `runGainLabel` formats a run's — same answer, same words, read off
 *  the entry instead of off `data.runs`. Null when there is nothing honest to
 *  say. */
export function outcomeGainLabel(o: QueueOutcome | null | undefined): string | null {
  if (!o || o.base <= 0) return null;
  return gainLabel(o.score / o.base - 1);
}

export type QueueSingle = {
  id: string;
  kind: "single";
  state: QueueState;
  heroId: number;
  /** Named optimizer config to run; null = `teamCopy`, else her own setup. */
  presetId: string | null;
  /** A team's copy of her — her setup with that team's fight laid over it —
   *  frozen when she was cued from the Optimizer while the team was shown.
   *  Null = HER OWN saved setup, read when the row runs, so a setup saved
   *  after the cue is the one the run uses (`cue.ts`). */
  teamCopy: OptimizerSettings | null;
  /** WHERE it sits: `SOLO`, or a gear group's id (`OptimizerQueue.groups`) —
   *  see the header. In a gear group a single honors the ledger and keeps
   *  its own winner; in Solo it does neither, and is never built above. */
  group: GroupId;
  /** How many of this run's top builds keep their pieces from the rest of
   *  its gear group. Meaningful only in a gear group; 1 = the winner alone. */
  reserveTop: number;
  /** What it scored, once it has. */
  outcome: QueueOutcome | null;
  /** Set aside: Play, Restart and every re-run pass over it, and its result
   *  and held gear stay. What it holds BINDS the rest of the queue, above
   *  and below — it is not going to run, so its gear is spoken for (see the
   *  header, and `subjectBinds`). */
  skipped: boolean;
};

export type QueueTeam = {
  id: string;
  kind: "team";
  state: QueueState;
  /** The team (`Teams` id) — members, order, enemy, reserve count and the
   *  after-each actions all come from its stored plan at RUN time, so
   *  editing the team edits the cued entry too. */
  teamId: string;
  /** Per-member state (absent = waiting). */
  members: Record<string, QueueState>;
  /** Members set aside — passed over when the team runs and by every reset,
   *  their results and holds kept, and their holds binding their team-mates
   *  and the rest of the queue alike. Beside `members` rather than in it, for
   *  the reason `skipped` is beside `state`: a member can be done AND out of
   *  the next run. */
  skippedMembers: number[];
  /** Set aside as a whole: Play, Restart and every re-run pass over it. Its
   *  result, its held gear and its place all stay, and its holds bind. */
  skipped: boolean;
  /** WHERE it sits, exactly as a single's `group` says. Members of a team
   *  keep their pieces from each other in EVERY group, Solo included (the
   *  internal lock `ledgerFor` reads); the group decides only whether the
   *  team keeps pieces from, and honors, the rest of the queue.
   *
   *  So a Solo team answers "what is the best this team could do if nothing
   *  else in the queue existed?". The rule holds with no exceptions: Solo is
   *  never built above, a gear group shares a champion by order. */
  group: GroupId;
  /** Per-member outcome, keyed by heroId — same reason as the single's. */
  outcomes: Record<string, QueueOutcome>;
};

export type QueueEntry = QueueSingle | QueueTeam;

/** A single entry's re-aimed payload, applied by `requeueFrom` inside its
 *  one reset edit — the cue (`cueChampion`) hands it back rather than
 *  touching the entry itself. Per field: `undefined` = the caller has no
 *  opinion, leave the entry's own. */
export type QueueRefresh = {
  presetId?: string | null;
  /** Null = re-aim the row at her own saved setup (see `QueueSingle`). */
  teamCopy?: OptimizerSettings | null;
};

/** One place in a flat group's order: a champion of one entry (a single is
 *  her own entry). */
export type FlatSlot = { entryId: string; heroId: number };

export type OptimizerQueue = {
  /** Every entry, in RUN ORDER — which is the rail's order: Solo first, then
   *  the gear groups in `groups` order, an entry's own place inside its
   *  group. `normalizeOrder` keeps it so after every edit. */
  entries: QueueEntry[];
  /** The gear groups, in order: at least one, always. Solo is not among
   *  them. A name is a position ("Gear group" while there is one, then
   *  "Group 1", "Group 2" …), never stored. */
  groups: GroupId[];
  /** The gear groups shown FLAT (Flatten): one numbered run order
   *  across the group's teams instead of team after team. A subset of
   *  `groups`; Solo is never in it. Absent on every queue stored before it
   *  (MIGRATION, `decodeQueue`): nothing is flat. */
  flat: GroupId[];
  /** Each group's REMEMBERED flat order — kept while the group is back to
   *  team by team, so the next Flatten finds it as it was left. Read through
   *  `flatSlots`, which drops what is gone and appends what is new. */
  flatOrder: Record<GroupId, FlatSlot[]>;
  /** The gear reserve: `entryId` (singles) or `entryId:heroId` (team members) →
   *  the winning builds' piece ids. Rows are dropped with their entry — see
   *  the lifecycle note above. */
  reserved: Record<string, number[]>;
  /** THE HELD BUILDS, under the same keys `reserved` uses: the pieces of each
   *  build this subject holds — chosen by hand, or the top `reserveTop` a
   *  finished run marks for itself.
   *
   *  It is not a second reserve. It is what the reserve is COMPUTED FROM when
   *  the user has said which build they mean: `afterRun` writes these pieces
   *  into `reserved` instead of the depth's, and everything downstream —
   *  `ledgerFor`, the rail's "{n} held", the badges — keeps reading `reserved`
   *  alone. One ledger, two ways of filling it.
   *
   *  SEVERAL BUILDS, kept apart rather than pooled.
   *  "Keep my options open" is the question this answers: every held build
   *  stays buildable, so the reserve is their UNION — which costs the rest of
   *  the queue more gear than one build would, and is exactly what
   *  `reserveTop` has always spent as a number. Pooling them into one id set
   *  would lose which build each piece came from, and the table matches a row
   *  by its exact pieces — so a pooled hold would light no reserve mark at all.
   *
   *  Released wherever `reserved` is (see `releaseHolds`) — a hold cannot
   *  outlive the row that owns it, and a re-run drops it with everything else
   *  the old run decided. */
  held: Record<string, number[][]>;
  /** The `reserved` keys whose row is a WORN-GEAR CLAIM — a set-aside
   *  subject with nothing held keeping what she wears (`wornClaimant`) —
   *  rather than a result. Ticking her back in drops
   *  such a row and only such a row: a finished member's result stays put,
   *  and the two cannot be told apart from the pieces alone, since a queue
   *  stored before the held build holds results with no `held` row either. */
  wornClaims: string[];
  /** The team bounds the search RUNNING NOW is held to (F16), saved before
   *  it starts. The search lives on past a webview reload while the drive
   *  loop does not: the page then adopts its result (`adoptResult`) and
   *  reads them here, so that run keeps its bounds and its digest is asked
   *  with them. Absent while nothing bounded runs, and on every queue stored
   *  before it — no migration step: nothing was renamed. */
  liveBounds?: { heroId: number; bounds: TeamBound[] };
  /** THE GEAR SAVED BEFORE: a team's saved gear for a champion as it stood
   *  before it was first saved over — by the user, or by "Save each best
   *  build as saved gear" — while she is in the queue
   *  (`keepSavedBefore`). Owned by the first entry that holds her then, so
   *  it survives every re-run of that entry and goes when the entry leaves
   *  the queue (`normalizeOrder`). Dismissing the Results row deletes it;
   *  the next overwrite takes a fresh one. Absent on every queue stored
   *  before it — no migration step: nothing was renamed (the runs' own
   *  `savedAtStart` is dropped by their loader, `normalizeSavedRun`). */
  savedBefore: SavedBeforeCopy[];
  /** The Results tab's row of the gear worn now, dismissed: champion id →
   *  her worn pieces (sorted) when it was. It stays hidden while she wears
   *  exactly those; any change brings it back. Absent on every queue stored
   *  before it — no migration step. */
  wornHidden: Record<string, number[]>;
};

/** One `OptimizerQueue.savedBefore` copy: whose saved gear, in which team,
 *  owned by which entry. */
export type SavedBeforeCopy = SavedGearCopy & { entryId: string; teamId: string; heroId: number };

/** Whether an entry is party to a gear group's RESERVE — keeps its winner
 *  from the rest of its group, honors the rest's, and shares a champion only
 *  by order (the first entry of the group containing her builds her). Every
 *  entry outside Solo is.
 *
 *  Named for what it does to GEAR. It is not the team lock (`Team.locked`),
 *  which is about editing a team, nor the game's own padlock on a piece. */
export function reservesGear(e: QueueEntry): boolean {
  return e.group !== SOLO;
}

/** Whether `holder`'s kept pieces bind `subject`'s run. Inside one gear
 *  group they do, whoever sits above; Solo honors nothing and holds against
 *  nothing, and nothing is kept between groups. The one exception is a
 *  team's own members, who never share a piece with each other. */
export function holdsAgainst(holder: QueueEntry, subject: QueueEntry): boolean {
  if (holder.id === subject.id) return subject.kind === "team";
  return reservesGear(subject) && holder.group === subject.group;
}

/** The queue's order: Solo first, then each gear group in turn. Entries of
 *  one group keep the relative order they have. */
function groupRank(q: OptimizerQueue, group: GroupId): number {
  if (group === SOLO) return 0;
  const at = q.groups.indexOf(group);
  return at < 0 ? 1 : at + 1;
}

/** Puts `q.entries` in display order (stable) and repairs what a bad edit
 *  could leave: an entry in a group that is gone sits in the first gear
 *  group, a single's depth follows its group. Run by every edit and the
 *  loader, so the flat list is always the order the runner walks. */
export function normalizeOrder(q: OptimizerQueue): void {
  if (q.groups.length === 0) q.groups.push(FIRST_GEAR_GROUP);
  for (const e of q.entries) {
    if (e.group !== SOLO && !q.groups.includes(e.group)) e.group = q.groups[0];
    if (e.kind === "single") e.reserveTop = e.group === SOLO ? 0 : Math.max(1, e.reserveTop);
  }
  // The gear saved before goes with the entry that owns it.
  const ids = new Set(q.entries.map((e) => e.id));
  if (q.savedBefore.some((c) => !ids.has(c.entryId)))
    q.savedBefore = q.savedBefore.filter((c) => ids.has(c.entryId));
  sortByGroup(q);
}

/** The gear `teamId` had saved for `heroId` before it was saved over while
 *  she was queued, or null (`OptimizerQueue.savedBefore`). The stored
 *  object itself, so `useQueueSelect` can read it. */
export function savedBeforeOf(teamId: string, heroId: number): SavedBeforeCopy | null {
  return (
    queueSession.queue.savedBefore.find((c) => c.teamId === teamId && c.heroId === heroId) ?? null
  );
}

/** Dismisses the "Saved before" row: deletes the copy. The next overwrite
 *  of her saved gear takes a fresh one. */
export function dropSavedBefore(teamId: string, heroId: number): void {
  if (!savedBeforeOf(teamId, heroId)) return;
  editQueue((q) => {
    q.savedBefore = q.savedBefore.filter((c) => !(c.teamId === teamId && c.heroId === heroId));
  });
}

/** A team write is about to replace `was` with `next`: every queued
 *  champion whose saved gear in a team changes, and who has no copy for
 *  that team yet, gets one of the gear as it was — owned by the first entry
 *  that holds her. Called by the ONE teams write path (`saveTeamsToStore`). */
export function keepSavedBefore(was: Teams, next: Teams): void {
  const q = queueSession.queue;
  const owner = new Map<number, string>();
  for (const e of q.entries)
    for (const h of entryChampions(e, next)) if (!owner.has(h)) owner.set(h, e.id);
  const copies: SavedBeforeCopy[] = [];
  for (const [teamId, team] of Object.entries(was.teams)) {
    for (const [hero, entry] of Object.entries(team.entries)) {
      const heroId = Number(hero);
      const entryId = owner.get(heroId);
      // Nothing was saved: there is no gear to compare with.
      if (!entryId || Object.keys(entry.gear).length === 0) continue;
      if (savedBeforeOf(teamId, heroId)) continue;
      const now = next.teams[teamId]?.entries[hero]?.gear ?? {};
      if (sameRecord(entry.gear, now)) continue;
      copies.push({
        entryId,
        teamId,
        heroId,
        gear: entry.gear,
        ...(entry.pieces ? { pieces: entry.pieces } : {}),
      });
    }
  }
  if (copies.length > 0) editQueue((q2) => q2.savedBefore.push(...copies));
}

/** Dismisses the Results row of the gear `heroId` wears now (`worn`): hidden
 *  while she wears exactly these pieces. */
export function hideWornRow(heroId: number, worn: readonly number[]): void {
  editQueue((q) => {
    q.wornHidden[String(heroId)] = [...worn].sort((a, b) => a - b);
  });
}

/** Whether the row of the gear `heroId` wears now (`worn`) is dismissed. */
export function wornRowHidden(heroId: number, worn: readonly number[]): boolean {
  const hidden = queueSession.queue.wornHidden[String(heroId)];
  return hidden != null && samePieces(hidden, worn);
}

/** Sorts `q.entries` into run order (stable): Solo, then each gear group. */
function sortByGroup(q: OptimizerQueue): void {
  const rank = new Map(q.entries.map((e) => [e, groupRank(q, e.group)]));
  q.entries.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
}

/** A group's name: "Solo", "Gear group" while it is the only one, then
 *  "Group 1", "Group 2" by position. A position, never stored — it renumbers
 *  when a group is removed or moved. */
export function groupName(q: OptimizerQueue, group: GroupId, t: TranslateFn): string {
  if (group === SOLO) return t("queue.groupSolo");
  if (q.groups.length <= 1) return t("queue.groupGear");
  return t("queue.groupN", { n: Math.max(0, q.groups.indexOf(group)) + 1 });
}

/** The entries of one group, in order. */
export function entriesOf(q: OptimizerQueue, group: GroupId): QueueEntry[] {
  return q.entries.filter((e) => e.group === group);
}

/** Whether a gear group is shown and run FLAT (see `OptimizerQueue.flat`). */
export function isFlat(q: OptimizerQueue, group: GroupId): boolean {
  return group !== SOLO && q.flat.includes(group);
}

export const flatSlotKey = (s: FlatSlot) => `${s.entryId}:${s.heroId}`;

/** EVERY slot of a gear group in its flat order, the hidden copies of a
 *  champion included: the remembered order with what is gone dropped and what
 *  is new (an entry added, a member who joined) appended in team-by-team
 *  order. A reading, never stored by itself. */
export function flatSlots(q: OptimizerQueue, group: GroupId, teams: Teams | null): FlatSlot[] {
  const valid = new Map<string, FlatSlot>();
  for (const e of entriesOf(q, group))
    for (const heroId of entryChampions(e, teams)) {
      const s = { entryId: e.id, heroId };
      valid.set(flatSlotKey(s), s);
    }
  const out: FlatSlot[] = [];
  const seen = new Set<string>();
  for (const s of q.flatOrder[group] ?? []) {
    const k = flatSlotKey(s);
    const live = valid.get(k);
    if (!live || seen.has(k)) continue;
    seen.add(k);
    out.push(live);
  }
  for (const [k, s] of valid) if (!seen.has(k)) out.push(s);
  return out;
}

/** The flat group's rows: each champion ONCE, at her highest place, with the
 *  slots of her other copies (hidden, in order) beside her. Her visible copy
 *  is her builder (`reservingChampions`). */
export type FlatRow = { slot: FlatSlot; hidden: FlatSlot[] };
export function flatRows(q: OptimizerQueue, group: GroupId, teams: Teams | null): FlatRow[] {
  const rows: FlatRow[] = [];
  const at = new Map<number, FlatRow>();
  for (const slot of flatSlots(q, group, teams)) {
    const row = at.get(slot.heroId);
    if (row) row.hidden.push(slot);
    else {
      const fresh: FlatRow = { slot, hidden: [] };
      at.set(slot.heroId, fresh);
      rows.push(fresh);
    }
  }
  return rows;
}

/** Whether the live search is inside this group — Flatten is inert then. */
export function groupRuns(q: OptimizerQueue, group: GroupId): boolean {
  const cur = queueSession.current;
  return cur != null && q.entries.some((e) => e.id === cur.entryId && e.group === group);
}

/** Flatten, or back to team by team. Refused (false) for Solo and while the
 *  group runs: the order a run walks does not change under it. Who builds a
 *  champion is read off the order, so it re-settles in the same edit. */
export function setFlat(group: GroupId, on: boolean, teams: Teams | null): boolean {
  const q0 = queueSession.queue;
  if (group === SOLO || !q0.groups.includes(group) || groupRuns(q0, group)) return false;
  if (isFlat(q0, group) === on) return true;
  editQueue((q) => {
    // The order the user sees is the one remembered, so it is written now.
    if (on) q.flatOrder[group] = flatSlots(q, group, teams);
    q.flat = on ? [...q.flat, group] : q.flat.filter((g) => g !== group);
    settleBuiltAbove(q, teams);
  });
  return true;
}

/** Drag in a flat group: the row `from` takes the place of the row `to`,
 *  across team boundaries, her hidden copies going with her so she stays the
 *  builder. */
export function moveFlat(
  group: GroupId,
  from: FlatSlot,
  to: FlatSlot,
  teams: Teams | null,
): boolean {
  if (!isFlat(queueSession.queue, group) || groupRuns(queueSession.queue, group)) return false;
  const rows = flatRows(queueSession.queue, group, teams);
  const a = rows.findIndex((r) => flatSlotKey(r.slot) === flatSlotKey(from));
  const b = rows.findIndex((r) => flatSlotKey(r.slot) === flatSlotKey(to));
  if (a < 0 || b < 0 || a === b) return false;
  editQueue((q) => {
    const next = [...rows];
    next.splice(b, 0, ...next.splice(a, 1));
    q.flatOrder[group] = next.flatMap((r) => [r.slot, ...r.hidden]);
    settleBuiltAbove(q, teams);
  });
  return true;
}

// ---------------------------------------------------------------------------
// admission and the builder: who runs a champion, in ONE place
// ---------------------------------------------------------------------------

/** Seeded plans, one per stored team object, so a reader that keys a memo on
 *  the plan sees the same one until the team itself changes. */
const seededPlans = new WeakMap<Team, TeamPlan>();

/** The plan the QUEUE reads for a team: its stored one, else the one seeded
 *  from its members (`materializedTeamPlan`). `cueTeam` writes that seed back,
 *  but a team can still reach the queue without one — its plan reset after it
 *  was queued, or the queue read before the write-back landed — and a team
 *  made on the Teams page has none until then. Read as empty, such a team
 *  showed no champions in the rail and failed when its turn came. Every queue
 *  reader goes through here, so all of them see the same members. */
export function queuePlanOf(team: Team | null | undefined): TeamPlan | null {
  if (!team) return null;
  if (team.plan) return team.plan;
  let seeded = seededPlans.get(team);
  if (!seeded) {
    seeded = materializedTeamPlan(team);
    seededPlans.set(team, seeded);
  }
  return seeded;
}

/** The champions a stored team fields, in run order, as the queue reads them
 *  (`queuePlanOf`). A deleted team fields nobody. */
export function queueMemberIds(team: Team | null | undefined): number[] {
  return queuePlanOf(team)?.members.map((m) => m.heroId) ?? [];
}

/** The champions an entry occupies: one for a single, the plan's members for
 *  a team. A deleted team occupies nobody — it cannot run either, and
 *  `nextSubject` fails it when its turn comes. */
export function entryChampions(e: QueueEntry, teams: Teams | null): number[] {
  return e.kind === "single" ? [e.heroId] : queueMemberIds(teams?.teams[e.teamId]);
}

/** The key `Builders` is read by: a champion in one gear group. */
const builderKey = (group: GroupId, heroId: number) => `${group}:${heroId}`;

/** Every champion the gear groups' entries contain, per group, → her
 *  BUILDER: the first entry of that group containing her, which is the run
 *  order and therefore the entry that actually runs her and holds her build
 *  (see the header). Another group's entry never builds her. */
export function reservingChampions(q: OptimizerQueue, teams: Teams | null): Builders {
  const out: Builders = new Map();
  for (const e of q.entries) {
    // A flat group's builder is her first slot in its flat order, below.
    if (!reservesGear(e) || isFlat(q, e.group)) continue;
    for (const h of entryChampions(e, teams)) {
      const key = builderKey(e.group, h);
      if (!out.has(key)) out.set(key, e);
    }
  }
  for (const group of q.flat) {
    for (const slot of flatSlots(q, group, teams)) {
      const key = builderKey(group, slot.heroId);
      const e = q.entries.find((x) => x.id === slot.entryId);
      if (e && !out.has(key)) out.set(key, e);
    }
  }
  return out;
}

/** Who builds a champion, as `reservingChampions` reads it. A loop that asks
 *  about many champions reads it ONCE and passes it down — every question
 *  below would otherwise walk the whole queue again per champion. */
export type Builders = Map<string, QueueEntry>;

/** `builderOf` against a `Builders` already read — the one spelling of
 *  "built above", which every other question here asks through. */
function builderIn(entry: QueueEntry, heroId: number, builders: Builders): QueueEntry | null {
  if (!reservesGear(entry)) return null;
  const by = builders.get(builderKey(entry.group, heroId));
  return by != null && by !== entry ? by : null;
}

/** The entry that builds this champion when it is NOT this one — i.e. she is
 *  BUILT ABOVE in `entry`, and sits out its run. Null for a Solo entry (it
 *  honours nothing, so it runs everyone it has) and for her builder. */
export function builderOf(
  entry: QueueEntry,
  heroId: number,
  q: OptimizerQueue,
  teams: Teams | null,
): QueueEntry | null {
  return builderIn(entry, heroId, reservingChampions(q, teams));
}

/** Her BUILDER in the first gear group, in queue order, that builds her — or
 *  null. Asked by key, never by scanning builders for an entry that contains
 *  her: in a flat group an entry can build a team-mate and hold her hidden
 *  copy without building her. */
export function firstBuilderOf(
  heroId: number,
  q: OptimizerQueue,
  teams: Teams | null,
): QueueEntry | null {
  const builders = reservingChampions(q, teams);
  for (const group of q.groups) {
    const by = builders.get(builderKey(group, heroId));
    if (by) return by;
  }
  return null;
}

/** The champions of this entry that an EARLIER entry of its group builds —
 *  the ones its run passes over. Empty for a Solo entry. */
export function builtAboveChampions(
  entry: QueueEntry,
  q: OptimizerQueue,
  teams: Teams | null,
  builders: Builders = reservingChampions(q, teams),
): number[] {
  if (!reservesGear(entry)) return [];
  return entryChampions(entry, teams).filter((h) => builderIn(entry, h, builders) != null);
}

/** Why a single cannot go into a gear group — the entry of that group that
 *  already contains her. It names that entry, because
 *  removing it (or putting her in Solo) is the user's next move. */
export type ReserveClash = {
  /** The champions already contained there. */
  heroIds: number[];
  /** The entry containing them. */
  by: QueueEntry;
};

/** The HOLDER of a champion, named for a hover: a team by its name, a single
 *  by hers. */
function holderLabel(
  by: QueueEntry,
  teams: Teams | null,
  heroName: (id: number) => string,
  t: TranslateFn,
): string {
  return by.kind === "team"
    ? markName(teams?.teams[by.teamId]?.name ?? t("reserve.aTeamMid"))
    : markName(heroName(by.heroId));
}

/** The champions in question, named: one by her name, several counted and
 *  listed. */
function whoLabel(heroIds: number[], heroName: (id: number) => string, t: TranslateFn): string {
  return heroIds.length === 1
    ? markName(heroName(heroIds[0]))
    : t("reserve.who", {
        count: heroIds.length,
        names: heroIds.map((id) => markName(heroName(id))).join(", "),
      });
}

/** A clash in words, for the hover on a control that cannot reserve. Names the
 *  holder — the user's next move is to remove THAT one — while the press's
 *  free form stays open beside it. */
export function reserveClashLabel(
  clash: ReserveClash,
  teams: Teams | null,
  heroName: (id: number) => string,
  t: TranslateFn,
): string {
  const holder = holderLabel(clash.by, teams, heroName, t);
  const who = whoLabel(clash.heroIds, heroName, t);
  return clash.heroIds.length === 1 && clash.by.kind === "single"
    ? t("reserve.alreadyReserving", { who })
    : t("reserve.sharesWith", { who, holder });
}

/** The builder of a champion who is built above, in words — the hover on her
 *  mark in the rail. */
export function builtAboveMarkLabel(
  by: QueueEntry,
  teams: Teams | null,
  heroName: (id: number) => string,
  t: TranslateFn,
): string {
  return t("queue.markBuiltAbove", { holder: holderLabel(by, teams, heroName, t) });
}

/** What is being asked about. `members` is for a subject with no stored id
 *  yet — the Optimizer's CUSTOM scratch team, which only becomes a real team
 *  when the press lands, so it is read by its members. */
export type ReserveSubject =
  | { kind: "single"; heroId: number }
  | { kind: "team"; teamId: string }
  | { kind: "members"; heroIds: number[] };

/** The champions a subject contains: the one, the listed, or the stored
 *  team's plan members, exactly as `entryChampions` reads its entry (a
 *  deleted team: nobody — it cannot run either). */
function subjectHeroIds(subject: ReserveSubject, teams: Teams | null): number[] {
  switch (subject.kind) {
    case "single":
      return [subject.heroId];
    case "members":
      return subject.heroIds;
    case "team":
      return queueMemberIds(teams?.teams[subject.teamId]);
  }
}

/** The entries of `group` that would BUILD the subject's champions if it
 *  were cued into that gear group now, → the champions each builds. A new
 *  entry lands at the end of its group, so every other entry of the group
 *  containing one of them is above it. The subject's OWN entry in the group
 *  is never one: pressing it again is a re-run, not a new entry below it.
 *
 *  `moveRefusal` asks this too, of an entry that already has a place: there
 *  an entry BELOW it is counted as well, so a single that would build the
 *  champion from where it stands is still refused — "refused while another
 *  entry of the group contains her", read literally. */
export function buildersFor(
  subject: ReserveSubject,
  q: OptimizerQueue,
  teams: Teams | null,
  group: GroupId,
): Map<QueueEntry, number[]> {
  const out = new Map<QueueEntry, number[]>();
  if (group === SOLO) return out;
  const own = entryOfKindFor(subject, q, group);
  const builders = reservingChampions(q, teams);
  for (const h of subjectHeroIds(subject, teams)) {
    const by = builders.get(builderKey(group, h));
    if (by == null || by === own) continue;
    out.set(by, [...(out.get(by) ?? []), h]);
  }
  return out;
}

/** What putting a TEAM into a gear group will mean for its champions an
 *  entry above already builds, for the hover on its press: they keep that
 *  build and sit out the run. One builder is named with the champions it builds; several
 *  are counted. Undefined when nothing is built above. */
export function builtAboveLabel(
  subject: ReserveSubject,
  q: OptimizerQueue,
  teams: Teams | null,
  group: GroupId,
  heroName: (id: number) => string,
  t: TranslateFn,
): string | undefined {
  const builders = buildersFor(subject, q, teams, group);
  if (builders.size === 0) return undefined;
  if (builders.size > 1) {
    const count = [...builders.values()].reduce((n, ids) => n + ids.length, 0);
    return t("reserve.builtAboveMany", { count });
  }
  const [[by, ids]] = [...builders];
  return t(ids.length === 1 ? "reserve.builtAbove" : "reserve.builtAboveSeveral", {
    who: whoLabel(ids, heroName, t),
    holder: holderLabel(by, teams, heroName, t),
  });
}

/** Why a subject cannot be put into `group`, or null if it can.
 *
 *  Only a single going into a GEAR group is ever refused:
 *  built above would leave it nothing to run. Solo takes
 *  everything, and a team keeps its other members to run — the ones built
 *  above sit its run out instead. The subject's own entry in the group is not
 *  a clash; callers that re-run it ask `entryOfKindFor` first. */
export function canCue(
  subject: ReserveSubject,
  q: OptimizerQueue,
  teams: Teams | null,
  group: GroupId,
): ReserveClash | null {
  if (group === SOLO || subject.kind !== "single") return null;
  const [first] = buildersFor(subject, q, teams, group);
  return first ? { heroIds: first[1], by: first[0] } : null;
}

/** Drops the live search without parking the queue — the one cancel Stop,
 *  Restart and a re-settle share; whether the queue then goes on is the
 *  caller's word (`pauseAfter`). A PARKED search cannot be cancelled — it is
 *  not running to notice — so the park is lifted first, or a cancel would
 *  wait on a search that never sees it. */
function cancelLiveSearch(intent: "stop" | "builtAbove" = "stop"): void {
  if (searchWatch.live && searchWatch.paused) toggleSearchPause();
  if (queueSession.current) {
    queueSession.cancelIntent = intent;
    void api.optimizerCancel().catch(() => {});
  }
}

/** RE-SETTLES WHO BUILDS WHOM, after the order or the members moved.
 *  Built above is a reading of the order, so it can change
 *  under a move, a reserving/free switch or a team edit — and a champion who
 *  becomes built above in an entry must not keep what that entry gave her
 *  while it was her builder: her result there and her holds go, or the
 *  queue would promise her gear twice. A search running for her stops and
 *  the queue goes on. A whole reserving single built above goes back to
 *  waiting, and the runner passes it over until it builds again.
 *
 *  A champion who STOPS being built above needs nothing: she simply has no
 *  result in that entry yet. Mutates `q`; the callers run it inside their
 *  own edit, so the queue on disk never shows the old reading.
 *
 *  `live` is the search a re-settle may have to drop. The loader passes
 *  null: a queue being decoded has no search running for it, and a decoder
 *  that cancelled one would be a read with a side effect. */
export function settleBuiltAbove(
  q: OptimizerQueue,
  teams: Teams | null,
  live: { entryId: string; heroId: number } | null = queueSession.current,
): void {
  // Read once: a settle changes no entry's kind, order or members, so who
  // builds whom is the same reading for every entry it visits.
  const builders = reservingChampions(q, teams);
  for (const e of q.entries) {
    for (const h of builtAboveChampions(e, q, teams, builders)) {
      if (live?.entryId === e.id && live.heroId === h) cancelLiveSearch("builtAbove");
      if (e.kind === "single") {
        e.outcome = null;
        if (e.state !== "live") e.state = "waiting";
        releaseHolds(q, e.id);
      } else {
        delete e.members[String(h)];
        delete e.outcomes[String(h)];
        releaseHolds(q, e.id, h);
      }
    }
  }
}

/** `settleBuiltAbove` for a teams write (`teamsSync`): a cued team's members
 *  are read from its stored plan, so an edit can change who builds whom. Its
 *  own edit, so the settled queue persists like any other. */
export function settleQueueTeams(teams: Teams | null): void {
  editQueue((q) => settleBuiltAbove(q, teams));
}

/** The subject's OWN entry in this group is already in the queue, and the
 *  caller had no re-run to offer. Says so rather than failing silently. */
function alreadyQueuedNote(group: GroupId): QueueNote {
  return {
    key: group === SOLO ? "reserve.alreadyQueuedSolo" : "reserve.alreadyQueued",
    params: {},
  };
}

/** A refused reserving single, for the queue's NOTE channel, where there is
 *  no roster to name champions from. It names the HOLDER (which the queue
 *  does know), which is enough to act on. */
function refusalNote(clash: ReserveClash, teams: Teams | null, t: TranslateFn): QueueNote {
  const holder =
    clash.by.kind === "team"
      ? t("reserve.refusalTeamName", {
          name: markName(teams?.teams[clash.by.teamId]?.name ?? t("reserve.aTeamMid")),
        })
      : t("reserve.anotherEntryMid");
  return { key: "reserve.refusal", params: { holder } };
}

/** The subject's OWN entry in one group, if it is already there. A team is
 *  matched by id; a single by champion — and a `members` subject never is,
 *  since a scratch team has no entry until it is saved.
 *
 *  This is what makes a repeat press a RE-RUN rather than a refusal or a
 *  copy: the press found the very entry it would have added. The same
 *  subject in ANOTHER group is no obstacle: duplicates are allowed. */
export function entryOfKindFor(
  subject: ReserveSubject,
  q: OptimizerQueue,
  group: GroupId,
): QueueEntry | null {
  return entriesOfSubject(subject, q).find((e) => e.group === group) ?? null;
}

/** Every entry of the subject, in any group, in queue order. */
export function entriesOfSubject(subject: ReserveSubject, q: OptimizerQueue): QueueEntry[] {
  if (subject.kind === "members") return [];
  return q.entries.filter((e) =>
    subject.kind === "team"
      ? e.kind === "team" && e.teamId === subject.teamId
      : e.kind === "single" && e.heroId === subject.heroId,
  );
}

/** A new entry of a single, waiting in `group` — the one shape `cueSingle`
 *  adds and the Optimizer's draft shows. */
export function newSingleEntry(
  id: string,
  heroId: number,
  group: GroupId,
  presetId: string | null = null,
  teamCopy: OptimizerSettings | null = null,
): QueueSingle {
  return {
    id,
    kind: "single",
    state: "waiting",
    heroId,
    presetId,
    teamCopy,
    group,
    reserveTop: group === SOLO ? 0 : 1,
    outcome: null,
    skipped: false,
  };
}

/** A new entry of a team, waiting in `group` — `cueTeam`'s and the draft's. */
export function newTeamEntry(id: string, teamId: string, group: GroupId): QueueTeam {
  return {
    id,
    kind: "team",
    state: "waiting",
    teamId,
    members: {},
    skippedMembers: [],
    skipped: false,
    group,
    outcomes: {},
  };
}

export function emptyQueue(): OptimizerQueue {
  return {
    entries: [],
    groups: [FIRST_GEAR_GROUP],
    flat: [],
    flatOrder: {},
    reserved: {},
    held: {},
    wornClaims: [],
    savedBefore: [],
    wornHidden: {},
  };
}

/** Drops everything an entry (or a team member) holds, from BOTH ledgers.
 *
 *  Every release in this file goes through here. The two maps are keyed alike
 *  and must empty together: a `held` row left behind when its `reserved` row
 *  goes would re-fill the reserve on the entry's next run with a build the
 *  user chose for a run that no longer exists, and a `reserved` row left
 *  behind is the vault fenced off against nothing. One loop, one meaning —
 *  "this subject holds nothing now".
 *
 *  `heroId` scopes it to one team member; without it the entry and every
 *  member of it are released. */
function releaseHolds(q: OptimizerQueue, id: string, heroId?: number): void {
  const exact = heroId != null ? `${id}:${heroId}` : null;
  const hit = (key: string) =>
    exact != null ? key === exact : key === id || key.startsWith(`${id}:`);
  for (const key of Object.keys(q.reserved)) if (hit(key)) delete q.reserved[key];
  for (const key of Object.keys(q.held)) if (hit(key)) delete q.held[key];
  q.wornClaims = q.wornClaims.filter((key) => !hit(key));
}

const STATES: QueueState[] = ["waiting", "live", "done", "failed"];

function decodeOutcome(v: unknown): QueueOutcome | null {
  if (v == null || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const score = num(o.score, null);
  if (score == null) return null;
  const totals = finiteNums(o.totals);
  return {
    score,
    base: num(o.base),
    builds: Math.max(0, Math.round(num(o.builds))),
    finishedMs: num(o.finishedMs),
    // Absent on outcomes written before `pieces` existed: such a row has no Equip
    // until it runs again, which is honest — the winner was never kept.
    pieces: intList(o.pieces),
    ...(totals ? { totals } : {}),
  };
}

/** A stored list of ids, or nothing. */
function intList(v: unknown): number[] {
  return Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : [];
}

/** Tolerant decode of the stored queue family (frontend-owned JSON). A
 *  stored `live` state reads back as `waiting`: the runner died with the
 *  app, so the subject simply queues again.
 *
 *  It also SETTLES who builds whom (`settleBuiltAbove`): a champion in two
 *  reserving entries is built by the first, and what the later one still
 *  holds for her goes. No entry is demoted or dropped. `teams` is needed
 *  to know a team entry's champions; without it (an early load) team
 *  entries are trusted as stored. */
export function decodeQueue(raw: unknown, teams?: Teams | null): OptimizerQueue {
  if (raw == null || typeof raw !== "object") return emptyQueue();
  const q = raw as Partial<OptimizerQueue>;
  // MIGRATION (skipped became a flag): a stored state of
  // "skipped" reads back as waiting with the flag set — on an entry, and on
  // a member, where it lands in `skippedMembers` instead of `members`.
  const wasSkipped = (v: unknown): boolean => v === "skipped";
  // MIGRATION (a single follows her own setup): a single's
  // `settings` was a copy frozen at EVERY cue, so a row kept running her
  // setup as it stood when she was queued — the factory defaults, for a
  // champion queued before she was set up, and an outdated copy after any
  // later edit. Only a team's copy of her is
  // frozen now, under its own key `teamCopy`; the old key is dropped on
  // read, so every row stored before reads her own setup when it runs.
  // Which copy wins: her own saved setup. The old copy cannot say whether
  // it was hers or a team's, and hers is what nearly every such row meant.
  /** The entry's group: the stored one, else what its pre-groups `reserves`
   *  flag meant (MIGRATION, see `cand.group`). */
  const groupOf = (stored: unknown, reserves: boolean): GroupId =>
    typeof stored === "string" && stored !== "" ? stored : reserves ? FIRST_GEAR_GROUP : SOLO;
  const state = (v: unknown): QueueState => {
    const s = STATES.includes(v as QueueState) ? (v as QueueState) : "waiting";
    return s === "live" ? "waiting" : s;
  };
  const entries: QueueEntry[] = Array.isArray(q.entries)
    ? q.entries.flatMap((e): QueueEntry[] => {
        const cand = (e ?? {}) as {
          id?: unknown;
          kind?: unknown;
          state?: unknown;
          teamId?: unknown;
          members?: Record<string, unknown>;
          outcomes?: Record<string, unknown>;
          outcome?: unknown;
          heroId?: unknown;
          presetId?: unknown;
          teamCopy?: unknown;
          /** MIGRATION (queue groups): the queue gained Solo and
           *  gear groups, and an entry's `group` replaced its `reserves`
           *  flag. A doc written before has the flag and no `group`: every
           *  reserving entry reads back in the Gear group, in its order;
           *  every free entry in Solo. Read here, written live. */
          group?: unknown;
          reserves?: unknown;
          /** `reserves` was spelled `locked` while the queue's
           *  gear reserve was called a lock. Read here, written live. */
          locked?: unknown;
          honorsReserves?: unknown;
          reserveTop?: unknown;
          skipped?: unknown;
          skippedMembers?: unknown;
        };
        if (typeof cand.id !== "string") return [];
        const skipped = cand.skipped === true || wasSkipped(cand.state);
        if (cand.kind === "team") {
          if (typeof cand.teamId !== "string") return [];
          const members: Record<string, QueueState> = {};
          const skippedMembers = new Set(intList(cand.skippedMembers));
          for (const [hero, s] of Object.entries(cand.members ?? {})) {
            if (wasSkipped(s)) skippedMembers.add(Number(hero));
            else members[hero] = state(s);
          }
          const outcomes: Record<string, QueueOutcome> = {};
          for (const [hero, o] of Object.entries(cand.outcomes ?? {})) {
            const decoded = decodeOutcome(o);
            if (decoded) outcomes[hero] = decoded;
          }
          return [
            {
              id: cand.id,
              kind: "team" as const,
              state: state(cand.state),
              teamId: cand.teamId,
              members,
              skippedMembers: [...skippedMembers],
              skipped,
              // Every team entry written before the queue mark reserved by
              // construction, so a doc with neither flag reads back in the
              // Gear group. `locked` is the old spelling.
              group: groupOf(
                cand.group,
                typeof cand.reserves === "boolean"
                  ? cand.reserves
                  : typeof cand.locked === "boolean"
                    ? cand.locked
                    : true,
              ),
              outcomes,
            },
          ];
        }
        if (typeof cand.heroId !== "number") return [];
        const reserveTop =
          typeof cand.reserveTop === "number" && Number.isFinite(cand.reserveTop)
            ? Math.max(0, Math.round(cand.reserveTop))
            : 0;
        // `locked` is the old spelling of `reserves`; older
        // still, pre-batch docs carry `honorsReserves`/`reserveTop` and no
        // flag at all. An entry that reserved gear OR honored the ledger
        // was playing the reserving game, so it reads back reserving.
        const reserves =
          typeof cand.reserves === "boolean"
            ? cand.reserves
            : typeof cand.locked === "boolean"
              ? cand.locked
              : reserveTop > 0 || cand.honorsReserves === true;
        return [
          {
            id: cand.id,
            kind: "single" as const,
            state: state(cand.state),
            heroId: cand.heroId,
            presetId: typeof cand.presetId === "string" ? cand.presetId : null,
            teamCopy:
              cand.teamCopy != null && typeof cand.teamCopy === "object"
                ? mergeSettings(cand.teamCopy)
                : null,
            group: groupOf(cand.group, reserves),
            reserveTop: reserves ? Math.max(1, reserveTop) : 0,
            outcome: decodeOutcome(cand.outcome),
            skipped,
          },
        ];
      })
    : [];

  const reserving = new Set(entries.filter(reservesGear).map((e) => e.id));
  // A TEAM's rows survive whether or not it reserves: its members reserve
  // from EACH OTHER (the internal lock `ledgerFor` reads), and a free team
  // that lost those on reload would hand a member's winnings to the next
  // member's re-run. A free SINGLE never wrote any.
  const keepsRows = new Set(
    entries.filter((e) => reservesGear(e) || e.kind === "team").map((e) => e.id),
  );
  const reserved: Record<string, number[]> = {};
  for (const [key, pieces] of Object.entries(q.reserved ?? {})) {
    if (!Array.isArray(pieces)) continue;
    // Its entry left the queue, or a single was demoted to free — either
    // way it holds nothing now.
    if (!keepsRows.has(key.split(":")[0])) continue;
    reserved[key] = nums(pieces);
  }
  // MIGRATION (the held build): a doc written before this reads
  // back with no holds at all, which is exactly right — every finished entry
  // in it reserved by depth, and `reserved` already carries what that chose.
  // Nothing is inferred backwards: a hold is a statement the user made, and
  // one nobody made is absent, not guessed.
  //
  // MIGRATION (holding several): a row was ONE build's pieces —
  // a flat `number[]` — and is now a list of them. A stored flat row reads
  // back as the single build it always was; nothing is lost and nothing is
  // invented.
  const held: Record<string, number[][]> = {};
  for (const [key, rows] of Object.entries(q.held ?? {})) {
    if (!Array.isArray(rows)) continue;
    if (!reserving.has(key.split(":")[0])) continue;
    const asBuilds: unknown[][] = rows.every((r) => typeof r === "number")
      ? [rows as unknown[]]
      : (rows.filter(Array.isArray) as unknown[][]);
    const builds = asBuilds.map(nums).filter((row) => row.length > 0);
    if (builds.length > 0) held[key] = builds;
  }
  // WHO BUILDS WHOM is read from the order (see the header), so a queue
  // stored with a champion in two reserving entries needs no repair: the
  // first builds her. What the later one still holds for her was chosen
  // while it built her, and goes — the same settle every live move runs.
  // Nothing is demoted or dropped.
  // MIGRATION (worn-gear claims are marked): a doc written before
  // this has no `wornClaims`, and reads back with none — every row in it is
  // then treated as a result, which is what every row was until today. A
  // key whose row is gone, or whose entry no longer reserves, is dropped.
  const wornClaims = (Array.isArray(q.wornClaims) ? q.wornClaims : []).filter(
    (key): key is string =>
      typeof key === "string" && reserving.has(key.split(":")[0]) && reserved[key] != null,
  );
  // The gear groups: the stored list, plus any group an entry names that it
  // lacks, and always at least one (the migration's Gear group).
  const groups = [
    ...new Set(
      (Array.isArray(q.groups) ? q.groups : []).filter(
        (g): g is string => typeof g === "string" && g !== "" && g !== SOLO,
      ),
    ),
  ];
  for (const e of entries) if (e.group !== SOLO && !groups.includes(e.group)) groups.push(e.group);
  if (groups.length === 0) groups.push(FIRST_GEAR_GROUP);
  const savedBefore = (Array.isArray(q.savedBefore) ? q.savedBefore : []).flatMap(
    (raw): SavedBeforeCopy[] => {
      const c = raw as Partial<SavedBeforeCopy> | null;
      const gear = decodeSavedGearCopy(c);
      return gear &&
        typeof c?.entryId === "string" &&
        typeof c.teamId === "string" &&
        typeof c.heroId === "number"
        ? [{ ...gear, entryId: c.entryId, teamId: c.teamId, heroId: c.heroId }]
        : [];
    },
  );
  const wornHidden: Record<string, number[]> = {};
  for (const [hero, ids] of Object.entries(q.wornHidden ?? {}))
    if (Array.isArray(ids)) wornHidden[hero] = nums(ids);
  // MIGRATION (Flatten): a group gained `flat` and a remembered
  // `flatOrder`. A queue stored before has neither, so every group reads back
  // team by team with no order to remember; the loader's caller writes the
  // live shape back. Nothing to merge: there was one shape before.
  const flat = (Array.isArray(q.flat) ? q.flat : []).filter(
    (g): g is string => typeof g === "string" && groups.includes(g),
  );
  const flatOrder: Record<GroupId, FlatSlot[]> = {};
  const storedOrders: Record<string, unknown> =
    q.flatOrder != null && typeof q.flatOrder === "object" ? q.flatOrder : {};
  for (const [g, list] of Object.entries(storedOrders)) {
    if (!groups.includes(g) || !Array.isArray(list)) continue;
    flatOrder[g] = list.filter(
      (s): s is FlatSlot =>
        s != null &&
        typeof (s as FlatSlot).entryId === "string" &&
        typeof (s as FlatSlot).heroId === "number",
    );
  }
  const out: OptimizerQueue = {
    entries,
    groups,
    flat: [...new Set(flat)],
    flatOrder,
    reserved,
    held,
    wornClaims,
    savedBefore,
    wornHidden,
  };
  normalizeOrder(out);
  const live = q.liveBounds as { heroId?: unknown; bounds?: unknown } | undefined;
  const liveBounds = decodeTeamBounds(live?.bounds);
  if (typeof live?.heroId === "number" && liveBounds)
    out.liveBounds = { heroId: live.heroId, bounds: liveBounds };
  settleBuiltAbove(out, teams ?? null, null);
  return out;
}

// ---------------------------------------------------------------------------
// module state + subscription
// ---------------------------------------------------------------------------

/** What the runner is doing right now — module state, page-independent. */
export const queueSession: {
  accountId: string | null;
  queue: OptimizerQueue;
  /** The drive loop is alive (a subject may be mid-search). */
  running: boolean;
  /** Finish the current subject, then hold (the Pause gesture). */
  pauseAfter: boolean;
  /** The subject being searched right now. */
  current: { entryId: string; heroId: number } | null;
  /** RUN ONLY THIS ONE: the one subject this drive
   *  loop is for. While set, `nextSubject` offers nothing else — not the rows
   *  waiting above or below, and the subject's own tick is overridden — and
   *  the loop ends when that subject has finished. Session only: it lives
   *  for one press, and `drive` clears it on the way out. */
  solo: { entryId: string; heroId: number } | null;
  /** The subject a STOP dropped, and the readout it had at that moment.
   *  Its entry is back to `waiting`, which alone cannot
   *  tell a stopped search from one that never started — and the rail has
   *  to: a stopped queue keeps its live block on screen, saying where it
   *  stopped and that Play resumes it while Restart starts over. Session
   *  only; cleared the moment any subject goes live again or the queue is
   *  reset, re-run, cleared or swapped. */
  stopped: {
    entryId: string;
    heroId: number;
    elapsedMs: number | null;
    progress: OptimizerProgress | null;
    stage: StageTrack | null;
    bestAt: number | null;
  } | null;
  /** What a cancel of the CURRENT search means when it lands. `builtAbove`:
   *  a re-settle made its subject built above (`settleBuiltAbove`) — dropped
   *  like a stop, but no stop the user made, so none is recorded. */
  cancelIntent: "skip" | "stop" | "builtAbove" | null;
  /** Live progress of the CURRENT search (fed by the watcher below). */
  progress: OptimizerProgress | null;
  /** The current SUBJECT's builds from searches already finished (a config
   *  can stack set setups × grant variants) — what an interim top-event must
   *  be shown ON TOP of, and which search the next result belongs to. */
  stackBuilds: SolverBuild[];
  stackNext: { setup: number; grant: number } | null;
  /** One line for the rail: the last finish/error note. Held as a KEY plus
   *  its values, never as finished text — a note written mid-run would
   *  otherwise be frozen in whatever language the run started in. */
  note: QueueNote | null;
  /** Auto-equips that did not happen — named so the rail can say so;
   *  nothing is queued for later, the reservation
   *  held either way. `error` is the raw rejection (worded by the rail
   *  with `uiMsgFromError`), null when the game was not connected. */
  /** `heroId`: the account's copy, so the rail's hover shows her face. */
  skippedEquips: { heroId: number; name: string; error: string | null }[];
  /** A team entry's finished member runs, in run order, keyed by entry id.
   *  Held until the team settles so the history can list the whole act as
   *  ONE row. Session-only: a team interrupted by a
   *  restart lists nothing rather than half a run. */
  teamRuns: Record<string, SavedRun[]>;
} = idleQueueSession();

/** The runner at rest: no account, an empty queue, nothing live. */
export function idleQueueSession(): typeof queueSession {
  return {
    accountId: null,
    queue: emptyQueue(),
    running: false,
    pauseAfter: false,
    current: null,
    solo: null,
    stopped: null,
    cancelIntent: null,
    progress: null,
    stackBuilds: [],
    stackNext: null,
    note: null,
    skippedEquips: [],
    teamRuns: {},
  };
}

const listeners = new Set<() => void>();
let epoch = 0;
function tick() {
  epoch++;
  for (const l of listeners) l();
}
function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders the caller on every queue/runner/watcher change. */
export function useQueueEpoch(): number {
  return useSyncExternalStore(subscribe, () => epoch);
}

/** Re-renders the caller only when `read` answers differently — for a
 *  reader that shows a little of the queue (the top bar's chip) while a run
 *  ticks many times a second. `read` must answer a value compared by
 *  identity: a string or a number, never a fresh object. */
export function useQueueSelect<T>(read: () => T): T {
  return useSyncExternalStore(subscribe, read);
}

/** True while the queue's drive loop owns the solver. */
export function queueBusy(): boolean {
  return queueSession.running;
}

/** The queue of the account in view, once the one that runs has ended. */
let adoptLater: (() => void) | null = null;

/** Loads the stored queue when the (viewed) account changes, and only then:
 *  within one account the session copy is the newer one (every edit saves it,
 *  fire-and-forget), so a store read racing that save would bring an older
 *  queue back. Never adopts mid-run — the runner owns the doc while it drives, WHICHEVER account is
 *  being viewed. Adopting a different account's doc under a live loop swapped
 *  `accountId` out from under `persist()`, so the running account's entry
 *  states and reservation ledger were written into the other account's store
 *  family (and that account's own queue was overwritten). */
export function adoptQueue(accountId: string, raw: unknown, teams?: Teams | null): void {
  adoptLater = null;
  if (queueSession.accountId === accountId) return;
  if (queueSession.running) {
    adoptLater = () => adoptQueue(accountId, raw, teams);
    return;
  }
  queueSession.accountId = accountId;
  queueSession.queue = decodeQueue(raw, teams);
  queueSession.current = null;
  queueSession.stopped = null;
  queueSession.note = null;
  // Held member runs belong to the account they ran on — a switch drops
  // them rather than letting them land in another account's history.
  queueSession.teamRuns = {};
  // The loader's answer is the live shape: written back, so the next read
  // has nothing to migrate (the store skips a write that changes nothing).
  persist();
  tick();
}

function persist(): void {
  const { accountId, queue } = queueSession;
  if (!accountId) return;
  void api.storeSaveOptimizerQueue(accountId, queue).catch(() => {});
}

/** One mutation door: mutate, persist, notify. */
export function editQueue(mut: (q: OptimizerQueue) => void): void {
  mut(queueSession.queue);
  normalizeOrder(queueSession.queue);
  persist();
  tick();
}

// ---------------------------------------------------------------------------
// the live-search WATCHER — one tracker for whatever search is up
// ---------------------------------------------------------------------------

export type StageTrack = {
  phase: SearchPhase;
  /** When the stage began (wall clock) — the convergence window counts from
   *  here or from the last gain, whichever is later. */
  t0: number;
  /** The stage's high-water coverage (keep-alive reports carry 0, and the
   *  bar never moves backwards within a stage). */
  cmax: number;
  /** The coverage RATE, EMA-smoothed over consecutive reports (fraction per
   *  ms), and the time-left it implied at the last report (`etaMs`, taken at
   *  `etaAt` on the performance clock). The rail COUNTS DOWN from that
   *  sample between reports rather than re-deriving the estimate every
   *  heartbeat: the from-stage-start ratio it used to show climbed a notch
   *  every second and dropped back at each report, a saw-tooth the eye read
   *  as the number "jumping around". Null until
   *  the stage has two reports showing movement. */
  lastC: number;
  lastT: number;
  coverRate: number | null;
  etaMs: number | null;
  etaAt: number;
};

/** How much a fresh coverage sample moves the smoothed rate. Slower than the
 *  checked-rate EMA (0.3): the estimate is read as a promise, and a stall
 *  should lengthen it over a few seconds rather than on one quiet report. */
const COVER_RATE_GAIN = 0.2;

/** The live search as the rail renders it: whose it is, its clocks, its
 *  stage track, and whether it has converged. Module state on purpose — the
 *  Optimizer page unmounts on every screen switch, and convergence measured
 *  from component state restarted its window on each remount (a quiet run
 *  emits no events to rebuild it, so it never finished).
 *  `orphan` marks a search adopted from a reattach (a
 *  webview reload dropped its loop) rather than driven by the queue. */
export const searchWatch: {
  live: boolean;
  orphan: boolean;
  championId: number | null;
  /** The subject's own clock: start, banked parked time, the pause span in
   *  progress. "Running for" holds still while paused. */
  startMs: number | null;
  parkedMs: number;
  pausedSince: number | null;
  paused: boolean;
  /** The heartbeat's own reading of "now" — what render-side clocks
   *  subtract from, so rendering stays pure (no Date.now() in render) and
   *  still ticks once a second. */
  nowMs: number;
  /** Convergence inputs: the best score seen and when it last improved. */
  best: number | null;
  bestAt: number | null;
  stage: StageTrack | null;
  /** Checked-per-second, EMA-smoothed (leaves are rare by design — an
   *  evaluated/s figure sawtoothed). */
  rate: number | null;
  progress: OptimizerProgress | null;
  /** Which search of a stack is running (null = single search). */
  setup: { what: string; nth: number; total: number } | null;
  converged: boolean;
  /** The current search was finished FROM the converged state (auto-finish,
   *  or the green Finish) — the calm "finished" reading on Results. */
  stoppedConverged: boolean;
} = idleSearchWatch(Date.now());

/** No search up; `nowMs` is the clock the readout starts from. */
export function idleSearchWatch(nowMs: number): typeof searchWatch {
  return {
    live: false,
    orphan: false,
    championId: null,
    startMs: null,
    parkedMs: 0,
    pausedSince: null,
    paused: false,
    nowMs,
    best: null,
    bestAt: null,
    stage: null,
    rate: null,
    progress: null,
    setup: null,
    converged: false,
    stoppedConverged: false,
  };
}

/** Page-side reactions the module cannot know: an ORPHAN search auto-finishing
 *  must tag the page session's `stoppedConverged` before the done-event
 *  adopts the result. Queue-driven searches carry the flag themselves. */
export const searchWatchHooks: { onOrphanAutoFinish: (() => void) | null } = {
  onOrphanAutoFinish: null,
};

/** App-wide search knobs the watcher needs (Settings → Optimizer search).
 *  Pushed by the page whenever the config changes, and by `startQueue`. */
let watchCfg: { auto_finish: boolean; converge_seconds: number; results_shown: number } | undefined;
export function adoptOptimizerCfg(
  cfg: { auto_finish: boolean; converge_seconds: number; results_shown: number } | undefined,
): void {
  watchCfg = cfg;
}

/** Settled share of the search space at which the convergence wait is as
 *  short as it gets. A FEW percent on purpose: on endgame pools no run
 *  proves a majority at interactive timescales, and 2% is what cores
 *  actually deliver inside one configured minute (measured). */
const CONVERGE_PROVED_ENOUGH = 0.02;

/** Floor on the shortened wait, as a share of the configured timer. */
const CONVERGE_MIN_SHARE = 1 / 3;

/** The quiet spell a run must sit through before it counts as converged:
 *  more proving ⇒ less waiting, never below the floor, exactly the
 *  configured timer when nothing is proved. */
function convergeQuietMs(configuredMs: number, proved: number): number {
  const settled = Math.min(1, Math.max(0, proved) / CONVERGE_PROVED_ENOUGH);
  return Math.max(
    configuredMs * CONVERGE_MIN_SHARE,
    configuredMs * (1 - (1 - CONVERGE_MIN_SHARE) * settled),
  );
}

// Rate EMA internals + the one-press-per-search auto-finish arm.
let rateCk = 0;
let rateT = 0;
let autoFinishFired = false;

/** The 1 s heartbeat while a search is live: recomputes convergence, fires
 *  auto-finish, and ticks the epoch so the rail's clocks stay fresh even
 *  when the search itself is quiet. */
let watchTimer: number | null = null;
function watchTick(): void {
  const w = searchWatch;
  if (!w.live) return;
  w.nowMs = Date.now();
  const configuredMs = Math.max(5, watchCfg?.converge_seconds || DEFAULT_CONVERGE_SECONDS) * 1000;
  /** Only the exhaustive pass's coverage means "settled" — earlier stages
   *  report a stage-local fraction. */
  const proved =
    w.progress?.phase === "exhaustive" && w.stage?.phase === "exhaustive" ? w.stage.cmax : 0;
  const quietNeededMs = convergeQuietMs(configuredMs, proved);
  /** Counts from whichever is LATER: the last gain, or the moment the full
   *  search started — the preliminaries are budget-bounded and must not
   *  spend the window (measured). */
  w.converged =
    !w.paused &&
    w.progress?.phase === "exhaustive" &&
    w.stage?.phase === "exhaustive" &&
    w.bestAt != null &&
    Date.now() - Math.max(w.bestAt, w.stage.t0) > quietNeededMs;
  if (w.converged && (watchCfg?.auto_finish ?? true) && !autoFinishFired) {
    // One press per SEARCH: a stacked run re-arms per search, and settling
    // one search means "take the next", never "abandon the rest".
    autoFinishFired = true;
    w.stoppedConverged = true;
    if (w.orphan) searchWatchHooks.onOrphanAutoFinish?.();
    void api.optimizerCancel().catch(() => {});
  }
  tick();
}
function ensureWatchTimer(): void {
  if (watchTimer == null) watchTimer = window.setInterval(watchTick, 1000);
}
function stopWatchTimer(): void {
  if (watchTimer != null) {
    window.clearInterval(watchTimer);
    watchTimer = null;
  }
}

/** The watcher's OWN progress feed — module-level and started lazily, so the
 *  live search reports from any page without a component's listener owning
 *  it. One listener for the module's life. */
let progressListening = false;
function ensureProgressListener(): void {
  if (progressListening) return;
  progressListening = true;
  void listen<OptimizerProgress>(OPTIMIZER_PROGRESS_EVENT, (e) => {
    const w = searchWatch;
    if (!w.live) return;
    const now = performance.now();
    if (rateT > 0 && e.payload.checked >= rateCk) {
      const inst = ((e.payload.checked - rateCk) * 1000) / Math.max(1, now - rateT);
      w.rate = w.rate == null ? inst : w.rate * 0.7 + inst * 0.3;
    }
    rateCk = e.payload.checked;
    rateT = now;
    // "Last improvement" clock — the honest "is waiting still paying off".
    if (e.payload.best > 0 && (w.best == null || e.payload.best > w.best)) {
      w.best = e.payload.best;
      w.bestAt = Date.now();
    }
    // Stage tracking: reset on stage change, then keep the high-water
    // covered (keep-alive reports carry 0 — the bar never moves backwards
    // within a stage).
    const st = w.stage;
    const covered = e.payload.covered;
    if (!st || st.phase !== e.payload.phase) {
      w.stage = {
        phase: e.payload.phase,
        t0: Date.now(),
        cmax: covered,
        lastC: covered,
        lastT: now,
        coverRate: null,
        etaMs: null,
        etaAt: now,
      };
    } else if (covered >= st.cmax && now - st.lastT >= 500) {
      // A real report (a keep-alive carries 0 and is skipped by the high-water
      // test). One that shows NO movement is a sample too — it is how a
      // stall lengthens the estimate — and reports closer than half a second
      // are folded into the next, so a burst cannot divide by nothing.
      const inst = (covered - st.lastC) / (now - st.lastT);
      const rate =
        st.coverRate == null
          ? inst > 0
            ? inst
            : null
          : st.coverRate * (1 - COVER_RATE_GAIN) + inst * COVER_RATE_GAIN;
      w.stage = {
        ...st,
        cmax: covered,
        lastC: covered,
        lastT: now,
        coverRate: rate,
        etaMs: rate != null && rate > 0 ? (1 - covered) / rate : null,
        etaAt: now,
      };
    } else if (covered > st.cmax) {
      w.stage = { ...st, cmax: covered };
    }
    w.progress = e.payload;
    queueSession.progress = e.payload;
    tick();
  });
}

/** Fresh convergence clocks for ONE search — every search of a stack gets
 *  its own evidence (judged against the previous
 *  search's high-water, a later search never converged — or instantly did). */
function resetSearchTrack(
  championId: number,
  setup: { what: string; nth: number; total: number } | null,
): void {
  const w = searchWatch;
  w.live = true;
  w.orphan = false;
  w.championId = championId;
  w.best = null;
  w.bestAt = null;
  w.stage = null;
  w.rate = null;
  w.progress = null;
  w.setup = setup;
  w.converged = false;
  w.stoppedConverged = false;
  rateCk = 0;
  rateT = 0;
  autoFinishFired = false;
  queueSession.progress = null;
  ensureProgressListener();
  ensureWatchTimer();
}

/** The subject's own clock starts (stacks share it across their searches). */
function beginSubjectClock(): void {
  const w = searchWatch;
  w.startMs = Date.now();
  w.nowMs = w.startMs;
  w.parkedMs = 0;
  w.pausedSince = null;
  if (w.paused) {
    w.paused = false;
    void api.optimizerSetPaused(false).catch(() => {});
  }
}

/** No search is live anymore — clocks stop, the heartbeat parks. */
function watchEnded(): void {
  const w = searchWatch;
  w.live = false;
  w.orphan = false;
  w.converged = false;
  w.setup = null;
  w.progress = null;
  w.startMs = null;
  w.pausedSince = null;
  if (w.paused) {
    w.paused = false;
    void api.optimizerSetPaused(false).catch(() => {});
  }
  queueSession.progress = null;
  stopWatchTimer();
}

/** A search found running at reattach (webview reload dropped its loop):
 *  the watcher adopts it so the rail can show and stop it. Idempotent — a
 *  watcher already tracking keeps its clocks (re-tagging them on every
 *  visit is exactly the never-converges bug). */
export function adoptOrphanSearch(s: {
  championId: number | null;
  startedMs: number | null;
  paused: boolean;
  progress: OptimizerProgress | null;
}): void {
  ensureProgressListener();
  const w = searchWatch;
  if (w.live) {
    if (w.championId == null && s.championId != null) w.championId = s.championId;
    tick();
    return;
  }
  w.live = true;
  w.orphan = true;
  w.championId = s.championId;
  // The search outlives the UI, so its start time is the BACKEND's fact.
  w.startMs = s.startedMs ?? Date.now();
  w.parkedMs = 0;
  w.paused = s.paused;
  w.pausedSince = s.paused ? Date.now() : null;
  w.progress = s.progress;
  w.best = null;
  w.bestAt = null;
  w.stage = null;
  w.rate = null;
  w.setup = null;
  w.converged = false;
  w.stoppedConverged = false;
  rateCk = 0;
  rateT = 0;
  autoFinishFired = false;
  ensureWatchTimer();
  tick();
}

/** The orphan search ended (its done-event landed, or a reattach poll read
 *  idle) — queue-driven searches end through the drive loop instead. */
export function orphanSearchEnded(): void {
  if (!searchWatch.live || !searchWatch.orphan) return;
  watchEnded();
  tick();
}

/** Soft pause/resume of the live search (queue-driven or orphan). On resume
 *  every wall-clock tag shifts forward by the paused span — parked time
 *  never counts as search time, or a long pause read as a converged quiet
 *  spell the moment the search resumed. */
export function toggleSearchPause(): void {
  const w = searchWatch;
  if (!w.live) return;
  const next = !w.paused;
  w.paused = next;
  if (next) {
    w.pausedSince = Date.now();
  } else if (w.pausedSince != null) {
    const parked = Date.now() - w.pausedSince;
    w.pausedSince = null;
    // Every stage clock moves past the parked span: the convergence window,
    // the last coverage sample and the ETA's own sample — so a parked
    // estimate resumes where it was rather than having counted down.
    if (w.stage)
      w.stage = {
        ...w.stage,
        t0: w.stage.t0 + parked,
        lastT: w.stage.lastT + parked,
        etaAt: w.stage.etaAt + parked,
      };
    if (w.bestAt != null) w.bestAt += parked;
    w.parkedMs += parked;
  }
  void api.optimizerSetPaused(next).catch(() => {});
  tick();
}

// ---------------------------------------------------------------------------
// queue edits (the rail's gestures)
// ---------------------------------------------------------------------------

/** Queues a champion into a group: Solo, or one of the gear groups.
 *
 *  A SOLO cue is never refused by another entry: it
 *  takes nothing off the table. Only her own entry in that group stops it —
 *  the same question asked twice — and `cueChampion` finds that first and
 *  re-runs it. The same champion in ANOTHER group is no obstacle.
 *
 *  A GEAR GROUP cue is refused while another entry of that group contains
 *  her: that entry builds her, and a single built above has nothing to run.
 *  The refusal names the entry on the note channel rather than vanishing. */
export function cueSingle(
  heroId: number,
  presetId: string | null,
  teamCopy: OptimizerSettings | null,
  opts: { group: GroupId; teams?: Teams | null; t: TranslateFn },
): boolean {
  const teams = opts.teams ?? null;
  const subject: ReserveSubject = { kind: "single", heroId };
  if (entryOfKindFor(subject, queueSession.queue, opts.group)) {
    queueSession.note = alreadyQueuedNote(opts.group);
    tick();
    return false;
  }
  const clash = canCue(subject, queueSession.queue, teams, opts.group);
  if (clash) {
    queueSession.note = refusalNote(clash, teams, opts.t);
    tick();
    return false;
  }
  editQueue((q) => {
    q.entries.push(newSingleEntry(crypto.randomUUID(), heroId, opts.group, presetId, teamCopy));
  });
  return true;
}

/** Queues a team into a group. Never refused for an overlap:
 *  a Solo team takes nothing off the table, and in a gear group
 *  a member an entry above already builds is BUILT ABOVE — she keeps that
 *  build and sits the run out while the others run around it. Nothing
 *  already in the queue moves or leaves.
 *
 *  Its OWN entry in the group is the one refusal: the callers that offer a
 *  re-run find it first, and one that does not gets an honest note naming
 *  it.
 *
 *  A team that never met Team setup (one made on the Teams page) has no
 *  stored plan: its seeded one is written back through `saveTeams` here, for
 *  every caller, so the run and the rail read the members it was cued with.
 *  A locked team is never written; `queuePlanOf` covers it, and the moment
 *  before that save lands. */
export function cueTeam(
  teamId: string,
  opts: {
    group: GroupId;
    t: TranslateFn;
    teams: Teams | null;
    saveTeams: (next: Teams) => void;
  },
): boolean {
  const subject: ReserveSubject = { kind: "team", teamId };
  if (entryOfKindFor(subject, queueSession.queue, opts.group)) {
    queueSession.note = alreadyQueuedNote(opts.group);
    tick();
    return false;
  }
  // A LOCKED team keeps its optimizer setup as it is (`Team.locked`): it is
  // queued on its seeded plan (`queuePlanOf`) and nothing is written back.
  const team = opts.teams?.teams[teamId];
  if (opts.teams && team && !team.plan && teamEditable(team))
    opts.saveTeams({
      ...opts.teams,
      teams: { ...opts.teams.teams, [teamId]: { ...team, plan: materializedTeamPlan(team) } },
    });
  editQueue((q) => {
    q.entries.push(newTeamEntry(crypto.randomUUID(), teamId, opts.group));
  });
  return true;
}

/** Where a subject goes when nobody picked a group (Optimizer
 *  rework): a lone champion into Solo; a team into the LAST gear group,
 *  where it joins at the end. */
export function defaultGroupFor(subject: ReserveSubject): GroupId {
  const q = queueSession.queue;
  if (subject.kind === "single") return SOLO;
  return q.groups[q.groups.length - 1];
}

/** A group as an agent spells it: "solo", or a gear group's place among the
 *  gear groups, counted from 1. */
export function groupRef(q: OptimizerQueue, group: GroupId): string {
  return group === SOLO ? "solo" : String(q.groups.indexOf(group) + 1);
}

/** The group an agent's `groupRef` names, or null when none does. */
export function groupOfRef(q: OptimizerQueue, ref: string): GroupId | null {
  if (ref === "solo") return SOLO;
  const at = /^\d+$/.test(ref) ? Number(ref) - 1 : -1;
  return q.groups[at] ?? null;
}

/** A new, empty gear group at the end; its id. */
export function addGroup(): GroupId {
  const id = crypto.randomUUID();
  editQueue((q) => {
    q.groups.push(id);
  });
  return id;
}

/** Takes every entry of a group out of the queue — all of Solo's, or a gear
 *  group's. Its holds go with them, exactly as `removeEntry` releases one. */
export function clearGroup(group: GroupId): void {
  if (entriesOf(queueSession.queue, group).length === 0) return;
  editQueue((q) => dropGroupEntries(q, group));
}

/** `clearGroup`'s act, inside the caller's one edit. */
function dropGroupEntries(q: OptimizerQueue, group: GroupId): void {
  const gone = entriesOf(q, group).map((e) => e.id);
  if (queueSession.stopped && gone.includes(queueSession.stopped.entryId))
    queueSession.stopped = null;
  q.entries = q.entries.filter((e) => e.group !== group);
  for (const id of gone) {
    releaseHolds(q, id);
    delete queueSession.teamRuns[id];
  }
}

/** Takes a gear group and its entries out (the last one stays: a queue
 *  always has a gear group). ONE edit: the group and its entries go together. */
export function removeGroup(group: GroupId): void {
  if (group === SOLO || queueSession.queue.groups.length <= 1) return;
  editQueue((q) => {
    dropGroupEntries(q, group);
    q.groups = q.groups.filter((g) => g !== group);
    q.flat = q.flat.filter((g) => g !== group);
    delete q.flatOrder[group];
  });
}

/** Moves an entry into a NEW gear group at the end (the rail's "new group"
 *  drop, the agent's `group: new`). The group is made only when the move can
 *  happen — a live entry stays put and leaves no empty group behind. */
export function moveEntryToNewGroup(id: string, teams: Teams | null, t?: TranslateFn): boolean {
  const e = queueSession.queue.entries.find((x) => x.id === id);
  if (!e || e.state === "live" || queueSession.current?.entryId === id) return false;
  return moveEntry(id, queueSession.queue.entries.length, teams, addGroup(), t);
}

/** A gear group one place up (`-1`) or down (`1`) the gear groups. Its
 *  entries run in the new order; who builds whom is a reading of the order
 *  INSIDE a group, so nothing re-settles. */
export function moveGroup(group: GroupId, delta: -1 | 1): void {
  editQueue((q) => {
    const from = q.groups.indexOf(group);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= q.groups.length) return;
    q.groups.splice(to, 0, ...q.groups.splice(from, 1));
  });
}

export function removeEntry(id: string): void {
  if (queueSession.stopped?.entryId === id) queueSession.stopped = null;
  editQueue((q) => {
    q.entries = q.entries.filter((e) => e.id !== id);
    releaseHolds(q, id);
  });
  // The held member runs go with the entry — a team taken out mid-way never
  // lands in the history, and its runs must not attach to a later entry.
  delete queueSession.teamRuns[id];
}

export function clearQueue(): void {
  editQueue((q) => {
    q.entries = [];
    q.reserved = {};
    q.held = {};
  });
  queueSession.stopped = null;
  queueSession.teamRuns = {};
  queueSession.note = null;
  queueSession.skippedEquips = [];
  tick();
}

/** Drag (or menu) reorder: the entry moves to `to` (index among entries),
 *  and into `group` when it names another one. Order decides who builds a
 *  champion two entries of one gear group share, so the move re-settles that
 *  in the same edit (`settleBuiltAbove`).
 *
 *  A move into ANOTHER group is the one gesture that changes what an entry
 *  promises, so it is checked first (`moveRefusal`): a single another entry
 *  of the target gear group contains is refused, and the live entry stays
 *  where it is. What the entry decided against the old group is replaced: its
 *  result and holds go (see `enterGroup`). False = nothing moved. */
export function moveEntry(
  id: string,
  to: number,
  teams: Teams | null,
  group?: GroupId,
  t?: TranslateFn,
): boolean {
  const e0 = queueSession.queue.entries.find((e) => e.id === id);
  if (!e0) return false;
  if (group != null && group !== e0.group) {
    if (e0.state === "live" || queueSession.current?.entryId === id) return false;
    const clash = moveRefusal(e0, group, queueSession.queue, teams);
    if (clash) {
      if (t) queueSession.note = refusalNote(clash, teams, t);
      tick();
      return false;
    }
  }
  editQueue((q) => {
    const from = q.entries.findIndex((e) => e.id === id);
    if (from < 0) return;
    const [entry] = q.entries.splice(from, 1);
    q.entries.splice(Math.max(0, Math.min(to, q.entries.length)), 0, entry);
    if (group != null && group !== entry.group) enterGroup(q, entry, group);
    settleBuiltAbove(q, teams);
  });
  return true;
}

/** Why `entry` cannot go into `group`, or null if it can: a single another
 *  entry of the target gear group contains. Solo and a team are never
 *  refused; a copy of the same team in the group is allowed (its champions
 *  are then built above). */
export function moveRefusal(
  entry: QueueEntry,
  group: GroupId,
  q: OptimizerQueue,
  teams: Teams | null,
): ReserveClash | null {
  if (group === SOLO || group === entry.group || entry.kind !== "single") return null;
  const by = q.entries.find(
    (e) => e !== entry && e.group === group && entryChampions(e, teams).includes(entry.heroId),
  );
  return by ? { heroIds: [entry.heroId], by } : null;
}

/** The entry takes up `group`: what it decided against its old group is
 *  replaced. Into Solo it keeps its result and releases what it held (Solo
 *  keeps nothing from anyone); into a gear group it goes back to waiting —
 *  its build was searched against other pieces — with the same reset a re-run
 *  makes. Called inside the move's one edit. */
function enterGroup(q: OptimizerQueue, entry: QueueEntry, group: GroupId): void {
  entry.group = group;
  if (group === SOLO) {
    releaseHolds(q, entry.id);
    return;
  }
  resetEntry(q, entry);
  delete queueSession.teamRuns[entry.id];
}

/** An entry back to waiting with its results and holds released: a team's
 *  members as `resetMembers` resets them, a single whole. Inside an edit. */
function resetEntry(q: OptimizerQueue, e: QueueEntry): void {
  e.state = "waiting";
  if (e.kind === "team") resetMembers(q, e);
  else {
    e.outcome = null;
    releaseHolds(q, e.id);
  }
}

/** Before a reset of `ids`: a live search among them is cancelled for good,
 *  and a stop among them is spent. The callers' stop is an async cancel the
 *  solver has not necessarily seen yet — claiming it HERE keeps a search that
 *  resolves in the gap from landing in `afterRun`, which would write a fresh
 *  outcome and fresh reserved rows onto the very entry just reset. */
function claimReset(ids: ReadonlySet<string>): void {
  if (queueSession.current && ids.has(queueSession.current.entryId))
    queueSession.cancelIntent = "stop";
  if (queueSession.stopped && ids.has(queueSession.stopped.entryId)) queueSession.stopped = null;
}

/** After a reset: each re-run starts its history row over — the runs it is
 *  about to produce replace the ones held, never join them. */
function forgetTeamRuns(ids: Iterable<string>): void {
  for (const id of ids) delete queueSession.teamRuns[id];
}

/** The row a "run this again" NAMES: reset whole, and TICKED BACK IN — the
 *  press is an explicit ask to run THIS entry, and leaving it set aside made
 *  it a silent no-op (the Optimizer's Optimize, Teams' Optimize and the
 *  Champions roster's add all land here). The rows reset with it keep their
 *  ticks: their reset is collateral. A single takes the re-aimed payload; a
 *  field the caller did not supply stays the entry's own. Inside an edit. */
function resetNamed(q: OptimizerQueue, e: QueueEntry, refresh?: QueueRefresh): void {
  e.skipped = false;
  resetEntry(q, e);
  if (e.kind === "single" && refresh) {
    if (refresh.presetId !== undefined) e.presetId = refresh.presetId;
    if (refresh.teamCopy !== undefined) e.teamCopy = refresh.teamCopy;
  }
}

/** An entry in or out of the next run — the row's tick.
 *  Live in EVERY state: a done row unticked keeps its result and
 *  is passed over by the next Play or Restart; a live one keeps searching and
 *  is simply not run again. Finishing the live search early is `skipCurrent`. */
export function setSkipped(id: string, skipped: boolean, data: AccountData | null): void {
  editQueue((q) => {
    const e = q.entries.find((x) => x.id === id);
    if (!e) return;
    e.skipped = skipped;
    // Setting aside is what makes a waiting row's holds BIND, and ticking it
    // back in is what stops them (`subjectBinds`). The reserve follows the
    // tick in the same edit, so the two can never disagree on disk.
    syncEntryReserve(q, e, data);
  });
}

/** A team member in or out of the next run — same rule as the entry's. */
export function setMemberSkipped(
  entryId: string,
  heroId: number,
  skipped: boolean,
  data: AccountData | null,
): void {
  editQueue((q) => {
    const e = q.entries.find((x) => x.id === entryId);
    if (!e || e.kind !== "team") return;
    const rest = e.skippedMembers.filter((h) => h !== heroId);
    e.skippedMembers = skipped ? [...rest, heroId] : rest;
    syncReserve(q, e, data, heroId);
  });
}

/** EVERY entry in or out of the next run — the app's "all of them" gesture
 *  (Ctrl/⌘ or right-click) on any row's tick. One
 *  edit, so the reserve of every row follows its tick in the same write. */
export function setAllSkipped(skipped: boolean, data: AccountData | null): void {
  editQueue((q) => {
    // A tick moves no builder: who builds whom is read once for the loop.
    const builders = reservingChampions(q, data?.teams ?? null);
    for (const e of q.entries) {
      e.skipped = skipped;
      syncEntryReserve(q, e, data, builders);
    }
  });
}

/** Every member of one team entry in or out of the next run — the same
 *  gesture on a member's tick. `heroIds` is the plan's members: the rail
 *  knows them, the entry does not.
 *
 *  The TICK moves for the plan's members; the RESERVE is re-derived for every
 *  member the entry has anything recorded for (`memberIdsOf`), which is the
 *  wider set `syncEntryReserve` already uses. A member since removed from the
 *  plan can still hold gear under her key, and leaving her reserve unsynced
 *  is how the ledger and the ticks come to disagree on disk. */
export function setAllMembersSkipped(
  entryId: string,
  heroIds: number[],
  skipped: boolean,
  data: AccountData | null,
): void {
  editQueue((q) => {
    const e = q.entries.find((x) => x.id === entryId);
    if (!e || e.kind !== "team") return;
    e.skippedMembers = skipped
      ? [...new Set([...e.skippedMembers, ...heroIds])]
      : e.skippedMembers.filter((h) => !heroIds.includes(h));
    const builders = reservingChampions(q, data?.teams ?? null);
    for (const heroId of new Set([...heroIds, ...memberIdsOf(q, e)]))
      syncReserve(q, e, data, heroId, builders);
  });
}

/** Whether a team member sits out the entry's run: set aside, or BUILT
 *  ABOVE — an earlier reserving entry builds her, and her team-mates run
 *  around that build. The runner's one reading of "pass her over"; it asks
 *  about every member, so it takes the `Builders` its loop read once. */
export function memberSitsOut(e: QueueTeam, heroId: number, builders: Builders): boolean {
  return memberSkipped(e, heroId) || builderIn(e, heroId, builders) != null;
}

/** Whether a team member is set aside — by the user, or because she is not
 *  on this account (`Team.absent`): nobody to gear, so a run passes her by. */
export function memberSkipped(e: QueueTeam, heroId: number): boolean {
  return isAbsentId(heroId) || e.skippedMembers.includes(heroId);
}

/** How many of a gear group single's top builds hold their pieces. */
export function setReserveTop(id: string, n: number): void {
  editQueue((q) => {
    const e = q.entries.find((x) => x.id === id);
    if (e?.kind === "single" && reservesGear(e)) e.reserveTop = Math.max(1, Math.round(n));
  });
}

/** A finished entry back to waiting — "run again". Releases what it held:
 *  the run about to happen replaces the one that did, so its old winners
 *  must not fence off the gear its re-run wants. */
export function requeueEntry(id: string): void {
  editQueue((q) => {
    const e = q.entries.find((x) => x.id === id);
    if (!e || e.state === "live") return;
    e.state = "waiting";
    // The hold goes with the result it was made against:
    // the run about to happen picks its own winner, and a hold
    // kept across it would reserve a build from a run that no longer exists.
    // A set-aside MEMBER is the exception — she is not in the run about to
    // happen, so nothing of hers is replaced (`resetMembers`).
    if (e.kind === "team") resetMembers(q, e);
    else {
      e.outcome = null;
      releaseHolds(q, id);
    }
  });
  // Re-running an entry starts its history row over: the runs it is about to
  // produce replace the ones held, never join them.
  delete queueSession.teamRuns[id];
}

/** The entries a re-run from `id` resets: the named one and every TICKED
 *  entry below it. Spelled once, because the reset (`requeueFrom`) and the
 *  press's hover (`rerunSpread`) must count the same rows.
 *
 *  A SET-ASIDE row below the named one is frozen, not collateral:
 *  it is not going to run, and what it holds is exactly what
 *  the re-run must search AROUND. So it is left out of the reset entirely —
 *  state, result, holds and reserve all stay. The named row itself is
 *  always reset: "run this again" is an explicit ask, and the reset ticks it
 *  back in. */
function rerunRange(entries: QueueEntry[], id: string): QueueEntry[] {
  const at = entries.findIndex((e) => e.id === id);
  // Below it in ITS OWN group: nothing is kept between groups, so another
  // group's entries never chose their gear around this one.
  return at < 0
    ? []
    : entries.slice(at).filter((e) => e.id === id || (e.group === entries[at].group && !e.skipped));
}

/** Reset an entry AND everything after it, then let the runner start again
 *  from there.
 *
 *  This is what "run this team again" means, and why it cannot be
 *  `requeueEntry` on its own. The queue's promise is that every build in it
 *  can be worn at once, and it buys that by ORDER: each entry searches what
 *  the entries above it left. So a re-run of entry N produces a different
 *  winner, and every entry BELOW N chose its gear around the old one — their
 *  results are stale the moment N is reset, and the gear they hold is held
 *  against a result that no longer exists.
 *
 *  Resetting them is therefore not a convenience, it is the correctness of
 *  the thing: leaving them done would keep the rail claiming a wearable-at-
 *  once set that the vault can no longer supply. Entries ABOVE N are
 *  untouched — nothing about them depended on N.
 *
 *  ONE edit, not one per entry: the reset is a single act, and persisting it
 *  entry by entry would leave a window in which the queue on disk claims a
 *  downstream row still holds gear the row above it has already released.
 *  `refresh` rides in that same edit for the same reason: applying the
 *  re-aimed payload separately would leave a window in which the row's
 *  stored outcome describes settings the row no longer carries.
 *
 *  Returns the entries it reset, so the caller can say what it did. */
export function requeueFrom(
  id: string,
  refresh?: QueueRefresh,
  teams: Teams | null = queueCtx()?.data()?.teams ?? null,
): QueueEntry[] {
  const named = queueSession.queue.entries.find((e) => e.id === id);
  // A FLAT group runs in its flat order, so "from here" is the slots from this
  // entry's first one on — not the entries below it.
  if (named && isFlat(queueSession.queue, named.group))
    return requeueFlatEntry(named, refresh, teams);
  const affected = rerunRange(queueSession.queue.entries, id);
  if (affected.length === 0) return [];
  const ids = new Set(affected.map((e) => e.id));
  // A LIVE row in the reset range is the ordinary case (this IS the "run it
  // again" gesture), and its search is still in flight; a stop inside the
  // range is spent — the re-run replaces it (`claimReset`).
  claimReset(ids);
  editQueue((q) => {
    for (const e of q.entries) {
      if (!ids.has(e.id)) continue;
      // A member's tick is untouched even on the named row: who is in the
      // team's next run is a choice about the team, not a result of the run
      // being replaced. A set-aside member is left whole — result, holds
      // and reserve — for the reason a set-aside row
      // is left out of the reset above (`resetMembers`).
      if (e.id === id) resetNamed(q, e, refresh);
      else resetEntry(q, e);
    }
  });
  forgetTeamRuns(ids);
  return affected;
}

// No "Continue" any more. It existed because ▶ on a
// settled queue RESET everything, so a queue that ended "1 of 3 done" with two
// skipped had no way to pick the two up without losing the one. ▶ no longer
// resets anything (see `startQueue`) — a set-aside row goes back in line from
// its own tick, a failed one re-runs from its own ↻, and ▶ runs whatever is
// waiting. Restart (`restartQueue`) is the one press that starts clean.

/** Every entry back to waiting, every hold released — the whole queue ready
 *  to be searched again in order. What ↻ Restart does (see `restartQueue`),
 *  and the same act `requeueFrom` performs on a suffix. The ticks stay: a
 *  restart runs what is ticked, which is the whole point of the flag. */
export function resetQueueRuns(): void {
  queueSession.stopped = null;
  // A SET-ASIDE row is passed over here exactly as the runner passes over it:
  // Restart runs what is ticked, and what is not
  // ticked keeps its result and its holds — they are what the restarted runs
  // search around. Releasing per subject, rather than wiping both maps, is
  // what lets the frozen rows keep theirs.
  const ids = queueSession.queue.entries.filter((e) => !e.skipped).map((e) => e.id);
  editQueue((q) => {
    for (const e of q.entries) if (!e.skipped) resetEntry(q, e);
  });
  forgetTeamRuns(ids);
}

/** Every member of a team entry back to waiting — result, holds and reserve
 *  gone — EXCEPT the set-aside ones, who keep all three:
 *  a member out of the next run is not replaced by it, and what
 *  she holds is what her team-mates' re-runs must leave alone. The one reset
 *  every team re-run goes through, so the exception cannot be missed by one
 *  of them. */
function resetMembers(q: OptimizerQueue, e: QueueTeam): void {
  for (const heroId of memberIdsOf(q, e)) {
    if (memberSkipped(e, heroId)) continue;
    delete e.members[String(heroId)];
    delete e.outcomes[String(heroId)];
    releaseHolds(q, e.id, heroId);
  }
}

/** Every member a team entry has anything recorded for — a state, an
 *  outcome, a hold or a reserve row. The plan is not consulted: a member
 *  since removed from the team may still have rows here, and a reset must
 *  reach those too. */
function memberIdsOf(q: OptimizerQueue, e: QueueTeam): number[] {
  const ids = new Set<number>();
  for (const k of Object.keys(e.members)) ids.add(Number(k));
  for (const k of Object.keys(e.outcomes)) ids.add(Number(k));
  const own = `${e.id}:`;
  for (const map of [q.held, q.reserved])
    for (const key of Object.keys(map))
      if (key.startsWith(own)) ids.add(Number(key.slice(own.length)));
  return [...ids].filter((n) => Number.isFinite(n));
}

/** Drops every finished Solo entry — the card's "Clear finished", and only
 *  ever the user's press: the runner never removes a row (see the header).
 *  Solo rows reserve nothing FROM THE BATCH and constrain nothing outside
 *  themselves, so sweeping them loses nothing the history does not keep.
 *  Gear group rows are untouched: theirs IS the membership.
 *
 *  Their reservation rows go WITH them. A free team writes rows for its own
 *  members (the internal lock — see `ledgerFor`), and dropping the entry
 *  while leaving those behind would fence the vault off against an entry
 *  that no longer exists, with no row left to release it. */
export function clearFinishedFree(): void {
  editQueue((q) => {
    const gone = q.entries
      .filter((e) => !reservesGear(e) && (e.state === "done" || e.state === "failed"))
      .map((e) => e.id);
    if (gone.length === 0) return;
    q.entries = q.entries.filter((e) => !gone.includes(e.id));
    for (const id of gone) releaseHolds(q, id);
  });
}

// ---------------------------------------------------------------------------
// the runner
// ---------------------------------------------------------------------------

/** The rail's one-line note: a catalog key and the values it needs, never
 *  finished text. A note written mid-run must read in whatever language the
 *  user is in NOW, not the one the run started in. A refusal or a failure is
 *  about the last press and clears at the next start. Any later note
 *  replaces it; Clear removes it. */
export type QueueNote = { key: I18nKey; params?: TParams };

/** A note's values as the rail prints them: an `error` is the raw rejection
 *  a backend command gave (a `UiMsg` or plain evidence), translated now —
 *  in the language the user reads the note in, not the one the run failed in. */
export const noteParams = (t: TranslateFn, params?: TParams): TParams | undefined =>
  params?.error == null ? params : { ...params, error: uiMsgFromError(t, params.error) };

/** What the drive loop needs from the page that starts it. Closures, not
 *  snapshots: the loop outlives renders and page visits. */
export type QueueCtx = {
  accountId: string;
  data: () => AccountData | null;
  /** App-wide search knobs (builds kept per run, converge timer,
   *  auto-finish). */
  optimizerCfg: () =>
    { results_shown: number; auto_finish: boolean; converge_seconds: number } | undefined;
  /** A champion's stored optimizer settings ("current settings"). */
  settingsOf: (heroId: number) => OptimizerSettings;
  saveTags: (tags: Tags) => void;
  saveTeams: (teams: Teams) => void;
  online: () => boolean;
  /** Parks the live poll's background sync while an equip is in flight, keyed
   *  (see `holdLiveSync` in AppState). Equipping moves the vault's change
   *  counter, and the poll answers that with a full ~4 s vault read on the
   *  game's main thread — mid-batch, between a champion's equip and the
   *  refresh that would have made the read unnecessary.
   *  Releasing the hold syncs once, which is when what moved
   *  lands. */
  holdLiveSync: (key: string, held: boolean) => void;
  /** A champion named for the rail and its notes. */
  heroName: (heroId: number) => string;
  /** Translate — the run loop builds notes, and a note names things. */
  t: TranslateFn;
  /** True while an orphan search (reattached, loop-less) is still live. */
  manualBusy: () => boolean;
  /** A subject's run just persisted (`store_save_run`) — the page keeps its
   *  caches in step (account.runs, the run history, the outcome on screen
   *  when this champion is the one picked).
   *
   *  `partOfTeam` is true for a TEAM MEMBER's run: the
   *  run is saved for the champion exactly as a lone one is, but it does NOT
   *  join the history on its own — the team lists as ONE row, written by
   *  `onTeamRecorded` when the last member is done. */
  onRunRecorded: (heroId: number, run: SavedRun, partOfTeam: boolean) => void;
  /** A whole team finished: one history row for the act, with every member's
   *  run in the order they ran. */
  onTeamRecorded: (team: { teamId: string; teamName: string }, runs: SavedRun[]) => void;
  /** Turns the Optimizer's DRAFT into a kept entry — the subject on screen,
   *  which sits in the rail until it is kept or the subject changes. Only the
   *  Optimizer page has a draft, so only its context carries this. The ▶ press
   *  (and the agent tool for it) calls it before `startQueue`, which is how ▶
   *  runs the draft and keeps it; so does a re-run press on it. Answers the id
   *  of the entry the draft became, or null when none was added. */
  keepDraft?: () => string | null;
  /** Takes a row out of the rail — the bin, a drop on it, the agent's
   *  dequeue. The Optimizer's own: when the row is its subject (the lit kept
   *  entry, or the draft, which is not in the queue), the page moves to the
   *  row after it (`subjectAfterRemove`). Without it, `removeEntry`. */
  removeRow?: (entryId: string) => void;
};

/** The row that takes the screen when `id`, the page's subject, leaves the
 *  rail: the one below it, else the one above, else none. `rows` is the rail
 *  in its drawn order, the draft included. */
export function subjectAfterRemove(rows: readonly QueueEntry[], id: string): QueueEntry | null {
  const at = rows.findIndex((e) => e.id === id);
  if (at < 0) return null;
  return rows[at + 1] ?? rows[at - 1] ?? null;
}

/** THE run context, as the Optimizer page builds it — registered while the
 *  page renders, so a press from outside the page (an agent tool) runs
 *  through the same one: its history rows, caches and saves are the page's,
 *  never a second copy that drifts. It outlives the page the way a running
 *  drive loop already does. Null until the page has been opened. */
let pageCtx: QueueCtx | null = null;
export function registerQueueCtx(ctx: QueueCtx): void {
  pageCtx = ctx;
}
export function queueCtx(): QueueCtx | null {
  return pageCtx;
}

/** The next subject to search: the first waiting entry — for a team entry,
 *  its first waiting member by the team plan's order. */
export function nextSubject(
  ctx: QueueCtx,
  data: AccountData | null,
): { entry: QueueEntry; heroId: number; team: Team | null; plan: TeamPlan | null } | null {
  // RUN ONLY THIS ONE: a solo run offers its one
  // subject and nothing else — not the rows waiting above or below, and not
  // the subject's own tick, which the gesture overrides. Once she is no
  // longer waiting there is nothing to offer, and `drive` has already ended
  // the loop.
  const solo = queueSession.solo;
  if (solo) {
    const entry = queueSession.queue.entries.find((e) => e.id === solo.entryId);
    if (!entry) return null;
    if (entry.kind === "single")
      return entry.state === "waiting" || entry.state === "live"
        ? { entry, heroId: entry.heroId, team: null, plan: null }
        : null;
    const team = data?.teams.teams[entry.teamId] ?? null;
    const plan = queuePlanOf(team);
    if (!team || !plan) return null;
    const s = entry.members[String(solo.heroId)];
    return s == null || s === "waiting" || s === "live"
      ? { entry, heroId: solo.heroId, team, plan }
      : null;
  }
  // Read once for the whole walk: nothing below changes an entry's kind,
  // order or members (a plan-less team failed here contained nobody).
  const builders = reservingChampions(queueSession.queue, data?.teams ?? null);
  const flatWalked = new Set<GroupId>();
  for (const entry of queueSession.queue.entries) {
    // A FLAT group is walked once, at its first entry, in its flat order —
    // across its teams — and never entry by entry.
    if (isFlat(queueSession.queue, entry.group)) {
      if (flatWalked.has(entry.group)) continue;
      flatWalked.add(entry.group);
      const hit = nextFlatSubject(ctx, data, builders, entry.group);
      if (hit) return hit;
      continue;
    }
    if (entry.skipped || entry.state === "done" || entry.state === "failed") continue;
    if (entry.kind === "single") {
      // BUILT ABOVE: an earlier reserving entry builds her, so this single
      // has nothing of its own to run. Passed over, still waiting — moved
      // back above that entry, it builds her again (see the header).
      if (builderIn(entry, entry.heroId, builders)) continue;
      if (entry.state === "waiting" || entry.state === "live")
        return { entry, heroId: entry.heroId, team: null, plan: null };
      continue;
    }
    const team = data?.teams.teams[entry.teamId] ?? null;
    const plan = queuePlanOf(team);
    if (!team || !plan || plan.members.length === 0) {
      // A deleted team (or one that fields nobody, its seed included) cannot
      // run — fail the entry rather than wedge the queue.
      entry.state = "failed";
      continue;
    }
    for (const member of plan.members) {
      if (memberSitsOut(entry, member.heroId, builders)) continue;
      const s = entry.members[String(member.heroId)];
      if (s == null || s === "waiting" || s === "live")
        return { entry, heroId: member.heroId, team, plan };
    }
    // Every member accounted for — the entry settles below in `settleTeam`.
    settleTeam(ctx, entry);
  }
  return null;
}

/** `nextSubject` for ONE flat group: the first waiting slot of its flat order
 *  — which may be a member of any of its teams — passing over what sits out
 *  (set aside, or her hidden copy: built above). A team whose members are all
 *  accounted for settles here, as soon as it is, rather than when a walk
 *  reaches it, so its history row lands when its last member does. */
function nextFlatSubject(
  ctx: QueueCtx,
  data: AccountData | null,
  builders: Builders,
  group: GroupId,
): { entry: QueueEntry; heroId: number; team: Team | null; plan: TeamPlan | null } | null {
  const q = queueSession.queue;
  const teams = data?.teams ?? null;
  const open = (e: QueueEntry) => !e.skipped && e.state !== "done" && e.state !== "failed";
  for (const e of entriesOf(q, group)) {
    if (e.kind !== "team" || !open(e)) continue;
    const plan = queuePlanOf(teams?.teams[e.teamId]);
    if (!plan || plan.members.length === 0) {
      e.state = "failed";
      continue;
    }
    const pending = plan.members.some((m) => {
      if (memberSitsOut(e, m.heroId, builders)) return false;
      const s = e.members[String(m.heroId)];
      return s == null || s === "waiting" || s === "live";
    });
    if (!pending) settleTeam(ctx, e);
  }
  for (const slot of flatSlots(q, group, teams)) {
    const entry = q.entries.find((e) => e.id === slot.entryId);
    if (!entry || !open(entry)) continue;
    if (entry.kind === "single") {
      if (builderIn(entry, entry.heroId, builders)) continue;
      if (entry.state === "waiting" || entry.state === "live")
        return { entry, heroId: entry.heroId, team: null, plan: null };
      continue;
    }
    if (memberSitsOut(entry, slot.heroId, builders)) continue;
    const s = entry.members[String(slot.heroId)];
    if (s != null && s !== "waiting" && s !== "live") continue;
    const team = teams?.teams[entry.teamId] ?? null;
    const plan = queuePlanOf(team);
    if (team && plan) return { entry, heroId: slot.heroId, team, plan };
  }
  return null;
}

/** What a finished team entry's own state is: failed if any member failed,
 *  else done. Spelled ONCE, because two places settle a team — the ordinary
 *  `settleTeam` and a solo member's re-run, which finishes the entry without
 *  recording anything — and a team that read "done" down one path and
 *  "failed" down the other would be the same row telling two stories. */
function teamSettledState(entry: QueueTeam): QueueState {
  return Object.values(entry.members).includes("failed") ? "failed" : "done";
}

/** A team entry whose members are all done, failed or set aside settles to
 *  its own state: failed if any member failed, else done — and lands in the
 *  history as ONE row.
 *
 *  Recording HERE rather than per member is what makes the row the team: it
 *  is the one moment the whole act is finished and every member's run is in
 *  hand. Nothing is recorded when no member actually produced one (a team
 *  that failed outright, or one whose runs were lost to a restart) — an
 *  empty row would say a team ran when none did. */
function settleTeam(ctx: QueueCtx, entry: QueueTeam): void {
  entry.state = teamSettledState(entry);
  const runs = queueSession.teamRuns[entry.id] ?? [];
  delete queueSession.teamRuns[entry.id];
  if (runs.length === 0) return;
  const team = ctx.data()?.teams.teams[entry.teamId];
  ctx.onTeamRecorded(
    { teamId: entry.teamId, teamName: team?.name ?? ctx.t("history.aTeam") },
    runs,
  );
}

/** The gear the run about to start must leave alone. Two locks feed this,
 *  and which apply depends on the entry:
 *
 *  EXTERNAL — the held pieces of every OTHER entry of the SAME GEAR GROUP
 *  (`holdsAgainst`). Only an entry in a gear group honors these; one in Solo
 *  searches the whole vault, which is exactly what makes it Solo (and why its
 *  result may want gear the queue promised elsewhere). Another group's
 *  holds never reach it: nothing is kept between groups.
 *  Position plays no part here: a row BELOW this one holds nothing in the
 *  ordinary course (its run has not happened, or was reset with this one),
 *  so what is left in the ledger from below is a SET-ASIDE subject's claim —
 *  which binds by design (see the header).
 *  An entry's OWN rows are excluded, which matters on a re-run: it would
 *  otherwise be forbidden the gear it won last time. In practice
 *  `requeueEntry` has already released them; this makes it true by
 *  construction rather than by sequencing.
 *
 *  INTERNAL — the pieces this entry's EARLIER MEMBERS just won. Every team
 *  honors these, reserving or not: a team whose members are handed the same
 *  gauntlet cannot field the builds it just produced, which would make a
 *  free team run worthless rather than merely unconstrained. `heroId` is
 *  the member about to run, so its own row (a re-run of that member) is
 *  excluded for the same reason the entry's own rows are above. */
function ledgerFor(entry: QueueEntry, heroId?: number): Set<number> {
  const out = new Set<number>();
  const mine = heroId != null ? `${entry.id}:${heroId}` : null;
  for (const [key, pieces] of Object.entries(queueSession.queue.reserved)) {
    const owner = queueSession.queue.entries.find((e) => e.id === key.split(":")[0]);
    // Internal: a sibling member's winnings, never this member's own.
    // External: only the entries of the same gear group — Solo honors
    // nothing outside itself, and nothing is kept between groups.
    if (!owner || !holdsAgainst(owner, entry) || key === mine) continue;
    for (const id of pieces) out.add(id);
  }
  return out;
}

/** The reserving entries holding gear away from this one, named — the subjects
 *  a user would have to remove to free the pool. Teams name themselves; a
 *  reserving single names its champion. */
function reserveHolderNames(ctx: QueueCtx, subject: QueueEntry): string[] {
  const teams = ctx.data()?.teams ?? null;
  const out: string[] = [];
  for (const e of queueSession.queue.entries) {
    if (e.id === subject.id || !holdsAgainst(e, subject)) continue;
    const holds = Object.keys(queueSession.queue.reserved).some(
      (k) => k === e.id || k.startsWith(`${e.id}:`),
    );
    if (!holds) continue;
    out.push(
      e.kind === "team"
        ? (teams?.teams[e.teamId]?.name ?? ctx.t("reserve.aTeamMid"))
        : ctx.heroName(e.heroId),
    );
  }
  return out;
}

/** Who holds a piece right now, for the message that has to name them. */
export function heldBy(pieceId: number): QueueEntry | null {
  for (const [key, pieces] of Object.entries(queueSession.queue.reserved)) {
    if (!pieces.includes(pieceId)) continue;
    const id = key.split(":")[0];
    return queueSession.queue.entries.find((e) => e.id === id) ?? null;
  }
  return null;
}

/** The ledger key a subject's holdings live under — an entry, or one member
 *  of a team entry. Spelled ONCE: `afterRun`, the hold mutators and the
 *  badges must agree on it, and three copies of a string join are three
 *  chances to disagree. */
export function holdKey(entryId: string, heroId?: number, kind?: QueueEntry["kind"]): string {
  return kind === "team" && heroId != null ? `${entryId}:${heroId}` : entryId;
}

/** Whether a subject is SET ASIDE — the entry as a whole, or one member of a
 *  team entry. The one reading of the two ticks, so the ledger, the marks and
 *  the rail cannot disagree about who is out of the next run. */
export function subjectAside(entry: QueueEntry, heroId?: number): boolean {
  if (entry.skipped) return true;
  return entry.kind === "team" && heroId != null && memberSkipped(entry, heroId);
}

/** Whether a subject's holds BIND the rest of the queue right now. Two
 *  reasons, one answer: it has RUN, so its reserve is a result; or it is SET
 *  ASIDE, so its reserve is a decision — it is not going to run, and what it
 *  holds is spoken for. A waiting subject that is
 *  going to run binds nobody: its own search decides its gear. Spelled ONCE,
 *  because three places ask it — the hold press writing the reserve, the
 *  tick re-deriving it, and the contested mark choosing whom to blame — and
 *  they must never be able to disagree. */
function subjectBinds(entry: QueueEntry, heroId?: number): boolean {
  const ran = entry.kind === "team" && heroId != null ? entry.members[String(heroId)] : entry.state;
  return ran === "done" || ran === "failed" || subjectAside(entry, heroId);
}

/** Re-derive one subject's reserve from its holds after whether it binds
 *  changed (a tick moved). Binding: the reserve is the holds' union. Not
 *  binding: there is no reserve — the holds stay as the standing instruction
 *  `afterRun` reads when the subject's turn comes.
 *
 *  A set-aside subject with nothing held keeps what she WEARS
 *  (`wornClaimant`). */
function syncReserve(
  q: OptimizerQueue,
  entry: QueueEntry,
  data: AccountData | null,
  heroId?: number,
  builders?: Builders,
): void {
  const key = holdKey(entry.id, heroId, entry.kind);
  const held = q.held[key];
  const claimed = q.wornClaims.includes(key);
  const unclaim = () => {
    q.wornClaims = q.wornClaims.filter((k) => k !== key);
  };
  if (!subjectBinds(entry, heroId)) {
    delete q.reserved[key];
    unclaim();
  } else if (held?.length) {
    q.reserved[key] = heldUnion(held);
    unclaim();
  } else if (claimed && !subjectAside(entry, heroId)) {
    // Ticked back in after a worn-gear claim: the claim goes, and she holds
    // what she held before it — nothing, since nothing was held.
    delete q.reserved[key];
    unclaim();
  } else if (!q.reserved[key]) {
    // Written at the tick so the marks show it at once; `refreshWornClaims`
    // re-reads it when the queue starts, which is the moment that counts.
    const hero = wornClaimant(
      q,
      entry,
      heroId,
      builders ?? reservingChampions(q, data?.teams ?? null),
    );
    const worn = hero == null ? [] : wornBy(data, hero);
    if (worn.length > 0) {
      q.reserved[key] = worn;
      q.wornClaims = [...q.wornClaims, key];
    }
  }
}

/** UNTICKING MEANS ONE THING, whatever is unticked:
 *  a member, a whole team or a single champion keeps the builds marked
 *  Keep, else the gear she WEARS — "leave her as she is". This answers
 *  whether a subject falls back to her worn gear, and who she is: the
 *  champion, or null when she does not.
 *
 *  Only a RESERVING entry claims: a free one claims nothing from the queue
 *  (its team-mates keep off her gear through `keptByMates`). A champion
 *  BUILT ABOVE claims nothing here either — a team member, or a whole single
 *  moved below an entry containing her: her builder holds her build, and a
 *  claim on her worn gear in this entry would bar her own builder from it.
 *  `builders` is `reservingChampions`, read once by a caller that loops. */
function wornClaimant(
  q: OptimizerQueue,
  entry: QueueEntry,
  heroId: number | undefined,
  builders: Builders,
): number | null {
  if (!reservesGear(entry) || !subjectAside(entry, heroId)) return null;
  if (q.held[holdKey(entry.id, heroId, entry.kind)]?.length) return null;
  const hero = entry.kind === "single" ? entry.heroId : heroId;
  if (hero == null) return null;
  if (builderIn(entry, hero, builders)) return null;
  return hero;
}

/** The subjects of an entry a tick reaches: a single's one, or every member
 *  of a team — its plan's and any it still has something recorded for. */
function tickSubjects(
  q: OptimizerQueue,
  e: QueueEntry,
  teams: Teams | null,
): (number | undefined)[] {
  if (e.kind !== "team") return [undefined];
  return [...new Set([...entryChampions(e, teams), ...memberIdsOf(q, e)])];
}

/** Re-read every worn-gear claim when the queue starts: a set-aside subject
 *  with nothing held claims what she wears NOW, not what she wore when she
 *  was unticked — the game may have moved her gear since. A row filled from
 *  holds is never touched (`wornClaimant` declines it). */
function refreshWornClaims(data: AccountData | null): void {
  const q = queueSession.queue;
  const teams = data?.teams ?? null;
  const builders = reservingChampions(q, teams);
  for (const e of q.entries) {
    for (const heroId of tickSubjects(q, e, teams)) {
      const hero = wornClaimant(q, e, heroId, builders);
      if (hero == null) continue;
      const key = holdKey(e.id, heroId, e.kind);
      // A row that is a RESULT stays: only a claim, or nothing, is re-read.
      const claimed = q.wornClaims.includes(key);
      if (q.reserved[key] && !claimed) continue;
      const worn = wornBy(data, hero);
      if (worn.length > 0) {
        q.reserved[key] = worn;
        if (!claimed) q.wornClaims = [...q.wornClaims, key];
      } else {
        delete q.reserved[key];
        q.wornClaims = q.wornClaims.filter((k) => k !== key);
      }
    }
  }
}

/** Whether any subject in the queue, in every group, runs alternatives (set
 *  setups or grant variants, crossed): its Results table can show the From
 *  column. The Results tab decides one-line rows over every column a queued
 *  champion can show, so switching between them never flips the rows. */
export function queueHasAlternatives(ctx: QueueCtx): boolean {
  const data = ctx.data();
  return queueSession.queue.entries.some((entry) => {
    const team = entry.kind === "team" ? (data?.teams.teams[entry.teamId] ?? null) : null;
    const plan = entry.kind === "team" ? queuePlanOf(team) : null;
    if (entry.kind === "team" && !plan) return false;
    const place = team?.battle.place ?? null;
    return entryChampions(entry, data?.teams ?? null).some((heroId) => {
      const s = resolveSettings(ctx, entry, heroId, plan, place);
      return runnableSetups(s).length * grantVariants(s).length > 1;
    });
  });
}

/** Whether a team member KEEPS WHAT SHE WEARS because she scores nothing —
 *  finished that way (`keepWorn` leaves an outcome with no builds), or about
 *  to (her settings weight nothing). The rail's mark reads it. */
export function memberKeepsWorn(
  ctx: QueueCtx,
  entry: QueueTeam,
  heroId: number,
  plan: TeamPlan,
  place: FightPlace | null,
): boolean {
  const ran = entry.members[String(heroId)];
  if (ran === "done") return entry.outcomes[String(heroId)]?.builds === 0;
  if (ran === "failed") return false;
  return scoresNothing(resolveSettings(ctx, entry, heroId, plan, place));
}

/** A team member who scores nothing finishes on what she wears: that is her
 *  result (the row's Equip puts on nothing new) and her claim, in the
 *  reserve under her member key so a later entry reads it like any finished
 *  member's. No run is saved — nothing was searched. */
function keepWorn(ctx: QueueCtx, entry: QueueTeam, heroId: number): void {
  const worn = wornBy(ctx.data(), heroId);
  entry.outcomes[String(heroId)] = {
    score: 0,
    base: 0,
    builds: 0,
    finishedMs: Date.now(),
    pieces: worn,
  };
  const key = holdKey(entry.id, heroId, entry.kind);
  if (worn.length > 0) queueSession.queue.reserved[key] = worn;
  else delete queueSession.queue.reserved[key];
}

/** The pieces a champion wears right now. */
function wornBy(data: AccountData | null, heroId: number): number[] {
  return (data?.pieces ?? []).filter((p) => p.owner === heroId).map((p) => p.id);
}

/** The pieces a run's TEAM-MATES keep while they do not search in it — the
 *  one rule for every member who sits this run out:
 *
 *  - set aside: her holds, else what she wears;
 *  - built above: her builder's result, else (not run yet, or failed) what
 *    she wears;
 *  - scores nothing (no stat targets, no priorities): what she wears.
 *
 *  A member who already has a row in the reserve is left out — `ledgerFor`
 *  reads her row, and a builder's row reaches a reserving team the same way.
 *  So this only adds the gear nothing has claimed YET: without it a member
 *  who runs earlier in the plan could take a piece off a team-mate the user
 *  asked to leave alone. A member who is going to search is not here: her
 *  own run decides her gear. */
function keptByMates(
  ctx: QueueCtx,
  entry: QueueTeam,
  heroId: number,
  plan: TeamPlan,
  place: FightPlace | null,
  builders: Builders,
): number[] {
  const { reserved } = queueSession.queue;
  const out: number[] = [];
  for (const m of plan.members) {
    if (m.heroId === heroId || reserved[holdKey(entry.id, m.heroId, "team")]) continue;
    const builder = builderIn(entry, m.heroId, builders);
    if (builder && reserved[holdKey(builder.id, m.heroId, builder.kind)]) continue;
    const ran = entry.members[String(m.heroId)];
    const keeps =
      memberSitsOut(entry, m.heroId, builders) ||
      (ran !== "done" &&
        ran !== "failed" &&
        scoresNothing(resolveSettings(ctx, entry, m.heroId, plan, place)));
    if (keeps) out.push(...wornBy(ctx.data(), m.heroId));
  }
  return out;
}

/** `syncReserve` for a whole entry — a single's one key, or every member of
 *  a team entry (`tickSubjects`): a member who never ran has nothing
 *  recorded, yet unticking her team still makes her keep what she wears. */
function syncEntryReserve(
  q: OptimizerQueue,
  entry: QueueEntry,
  data: AccountData | null,
  builders: Builders = reservingChampions(q, data?.teams ?? null),
): void {
  for (const heroId of tickSubjects(q, entry, data?.teams ?? null))
    syncReserve(q, entry, data, heroId, builders);
}

/** WHERE a holder stands relative to the subject asking — the whole of what
 *  the mark says.
 *
 *  `"earlier"` is gear the subject cannot have: an entry above it in the run
 *  order already took it, and the search that produced these builds never saw
 *  those pieces. `"aside"` is gear it cannot have either, for a different
 *  reason: a SET-ASIDE subject below holds it, and a set-aside subject's
 *  holds bind the whole queue — it is not going to run, so what it holds is
 *  spoken for. `"later"` is gear it outranks — an entry below that WILL run
 *  holds it, and taking it costs that entry its result.
 *
 *  A WAITING entry that is going to run holds nothing anyone must respect.
 *  Its search is what decides its gear, so gear "held" by such a row is up
 *  for grabs — the free-for-all the queue already practises, stated here as
 *  the rule it is. A finished holder binds, and so does a set-aside one
 *  (`subjectBinds`). */
export type HoldDirection = "earlier" | "aside" | "later";

/** A build's contested gear: which way the holder sits, and WHO it is when
 *  exactly one entry holds against it. The hover names a single holder and
 *  says "earlier entries" for a crowd — naming three would be a sentence
 *  nobody reads at 11px, and the row's own Results screen is where the full
 *  answer lives.
 *
 *  EARLIER WINS when several are true, then ASIDE, then LATER. A build using
 *  gear an earlier or a set-aside entry took is one this champion cannot have
 *  at all; that it also brushes a later entry is the smaller of the facts,
 *  and one mark can only say one. */
export type BuildHold = {
  direction: HoldDirection;
  /** The one holder, when exactly one entry holds against the build. */
  holder: QueueEntry | null;
  /** The one holder's MEMBER, when it is a team entry's member row. */
  heroId: number | null;
  /** The holder is a TEAM-MATE — a member of the subject's own team entry.
   *  "Earlier" and "later" are then her place in the plan, and the hover
   *  says "in the team" rather than "in the queue". */
  mate: boolean;
};

/** `subjectHeroId` and `memberOrder` make the subject a MEMBER of a team
 *  entry (a member's build wearing what her
 *  team-mate had just won showed no mark — every row of her own entry was
 *  skipped as "hers", when only her own member row is). A team-mate's
 *  holdings count, ordered by the plan: members run in that order, so a
 *  team-mate before her took the gear first. A FREE subject honours nothing
 *  outside its own team, so for one only team-mates can hold against it. */
export function buildHold(
  subjectEntryId: string,
  pieceIds: number[],
  subjectHeroId?: number,
  memberOrder?: number[],
): BuildHold | null {
  const { entries, reserved } = queueSession.queue;
  const mine = entries.findIndex((e) => e.id === subjectEntryId);
  if (mine < 0) return null;
  const subject = entries[mine];
  const ownKey = holdKey(subjectEntryId, subjectHeroId, subject.kind);
  const want = new Set(pieceIds);
  const holders: Record<HoldDirection, Set<string>> = {
    earlier: new Set(),
    aside: new Set(),
    later: new Set(),
  };
  for (const [key, pieces] of Object.entries(reserved)) {
    if (!pieces.some((id) => want.has(id))) continue;
    if (key === ownKey) continue;
    const [holderId, member] = key.split(":");
    const at = entries.findIndex((e) => e.id === holderId);
    if (at < 0) continue;
    const heroId = member != null ? Number(member) : undefined;
    const mate = holderId === subjectEntryId;
    if (!mate && !holdsAgainst(entries[at], subject)) continue;
    // A holder that is going to run has not decided its gear yet, so what it
    // "holds" is up for grabs until then. One that has run, or is set aside,
    // binds.
    if (!subjectBinds(entries[at], heroId)) continue;
    const aside = subjectAside(entries[at], heroId);
    let direction: HoldDirection;
    if (mate) {
      const order = memberOrder ?? [];
      const me = subjectHeroId != null ? order.indexOf(subjectHeroId) : -1;
      const her = heroId != null ? order.indexOf(heroId) : -1;
      // A SET-ASIDE team-mate binds wherever she sits, so her mark needs no
      // order. For the rest the order IS the claim ("before her in the team"),
      // and a team that lost its plan has none — both `indexOf` then answer
      // -1, which read as "after her" and stated a rank nothing knows. No
      // mark is the honest answer there; a wrong one is worse than none.
      if (aside) direction = "aside";
      else if (me < 0 || her < 0) continue;
      else direction = her < me ? "earlier" : "later";
    } else direction = at < mine ? "earlier" : aside ? "aside" : "later";
    holders[direction].add(key);
  }
  for (const direction of ["earlier", "aside", "later"] as const) {
    const keys = holders[direction];
    if (keys.size === 0) continue;
    const only = keys.size === 1 ? [...keys][0] : null;
    const [holderId, member] = only?.split(":") ?? [];
    return {
      direction,
      holder: only ? (entries.find((e) => e.id === holderId) ?? null) : null,
      heroId: member != null ? Number(member) : null,
      mate: only != null && holderId === subjectEntryId,
    };
  }
  return null;
}

/** Every build a subject holds, newest first as it was pressed. Empty when
 *  it holds nothing. */
export function heldBuilds(entryId: string, heroId?: number): number[][] {
  const entry = queueSession.queue.entries.find((e) => e.id === entryId);
  if (!entry) return [];
  return queueSession.queue.held[holdKey(entryId, heroId, entry.kind)] ?? [];
}

/** The same builds, pooled — what the subject reserves from the rest of the
 *  queue. Spelled ONCE: `afterRun` and every hold edit must agree on what
 *  holding several builds costs the queue. */
function heldUnion(builds: number[][]): number[] {
  return [...new Set(builds.flat())];
}

/** What a finished subject's Equip puts on: the FIRST BUILD IT HOLDS, in the
 *  run's own ranked order (`ranked`, the champion's stored run), else its top
 *  build (a row whose build was held by hand still
 *  equipped the top one). A hold is the user answering "which build is
 *  hers?", and it outranks the run's own answer here exactly as it does for
 *  the reserve (`afterRun`). With the depth's automatic holds the first one
 *  IS the top build, so nothing changes until a hold is chosen by hand.
 *
 *  A held build the stored run no longer lists (a later run of the same
 *  champion replaced it) still wins, in the order it was held. Empty until
 *  the subject has a result — unless it is SET ASIDE: its holds are its
 *  claim already (`subjectBinds`), run or not, so a build kept for a member
 *  of an unticked team that never ran in this queue is what she puts on.
 *
 *  A team member BUILT ABOVE has no result of her own: her builder's is
 *  hers in this team too — she wears one build in
 *  both. `teams` finds the builder; without it she has nothing to put on. */
export function equipPiecesOf(
  entry: QueueEntry,
  heroId: number,
  ranked: readonly { piece_ids: number[] }[] = [],
  teams: Teams | null = null,
): number[] {
  const outcome = entry.kind === "team" ? entry.outcomes[String(heroId)] : entry.outcome;
  if (!outcome && entry.kind === "team" && teams) {
    const builder = builderOf(entry, heroId, queueSession.queue, teams);
    if (builder) return equipPiecesOf(builder, heroId, ranked);
  }
  const held = (queueSession.queue.held[holdKey(entry.id, heroId, entry.kind)] ?? []).filter(
    (b) => b.length > 0,
  );
  if (!outcome || outcome.pieces.length === 0) {
    // No result: only a set-aside subject's holds are hers to put on — a
    // waiting one's are an instruction its own run will read (`afterRun`).
    if (held.length === 0 || !subjectAside(entry, entry.kind === "team" ? heroId : undefined))
      return [];
  } else if (held.length === 0) return outcome.pieces;
  const first = ranked.find((b) => held.some((h) => samePieces(h, b.piece_ids)));
  return [...(first?.piece_ids ?? held[0])];
}

/** What a gear group's **Equip all** puts on: each entry's Equip
 *  (`equipPiecesOf`), in run order, a champion once. Her first entry builds
 *  her and a later one keeps that build (docs/optimizer-queue.md), so the
 *  first entry that names her answers for her. `skip` is the entry whose
 *  search is running: its Equip is inert too. */
export function groupEquipTargets(
  q: OptimizerQueue,
  group: GroupId,
  teams: Teams | null,
  buildsOf: (heroId: number) => readonly { piece_ids: number[] }[] | undefined,
  skip: string | null,
): { heroId: number; pieceIds: number[] }[] {
  const seen = new Set<number>();
  return entriesOf(q, group).flatMap((e) =>
    e.id === skip
      ? []
      : entryChampions(e, teams).flatMap((heroId) => {
          if (seen.has(heroId)) return [];
          seen.add(heroId);
          const pieceIds = equipPiecesOf(e, heroId, buildsOf(heroId), teams);
          return pieceIds.length > 0 ? [{ heroId, pieceIds }] : [];
        }),
  );
}

/** Whether THIS build is one the subject holds — the mark's own state. */
export function holdsBuild(entryId: string, pieceIds: number[], heroId?: number): boolean {
  return heldBuilds(entryId, heroId).some((held) => samePieces(held, pieceIds));
}

/** TOGGLE this build in the subject's holds — pressed once it joins them,
 *  pressed again it leaves. `pieceIds` empty releases the lot.
 *
 *  A TOGGLE, not a replacement. Holding used to be one
 *  build per subject, so a second press swapped rather than added; "keep my
 *  options open" is a real question and the reserve can answer it, at the
 *  price the queue already understands — the UNION of the held builds is what
 *  the rest of the queue may not touch.
 *
 *  The reserve moves with the holds in the SAME edit, because a finished
 *  entry whose holds did not move `reserved` would be a promise the queue
 *  keeps on paper and breaks in the pool, and the two must never disagree on
 *  disk. Releasing the LAST build releases the reserve with it: the entry
 *  holds nothing at all until its next run fills the row from `reserveTop`
 *  again (reverting to what the depth would have
 *  chosen is not available honestly, since a finished entry keeps its
 *  winners, not the list the union was taken over).
 *
 *  A subject that has NOT finished still records the holds: they decide what
 *  its run reserves when the run lands (`afterRun` reads them), which is how
 *  holding a build from a past run survives re-running its entry's
 *  neighbours. A subject that is SET ASIDE reserves them at once, run or not:
 * it is not going to run, so its claim is the
 *  answer already. */
export function setHeldBuild(entryId: string, pieceIds: number[], heroId?: number): void {
  editQueue((q) => {
    const entry = q.entries.find((e) => e.id === entryId);
    if (!entry) return;
    const have = q.held[holdKey(entryId, heroId, entry.kind)] ?? [];
    writeHolds(
      q,
      entry,
      pieceIds.length === 0
        ? []
        : have.some((b) => samePieces(b, pieceIds))
          ? have.filter((b) => !samePieces(b, pieceIds))
          : [...have, [...pieceIds]],
      heroId,
    );
  });
}

/** Write a subject's holds and the reserve that follows from them — the ONE
 *  tail every hold edit ends in.
 *
 *  Holding nothing releases both rows: the subject holds nothing at all until
 *  its next run fills them from `reserveTop` again. Otherwise the holds are
 *  written, and the reserve moves with them in the SAME edit — a subject
 *  whose holds did not move `reserved` would be a promise the queue keeps on
 *  paper and breaks in the pool. Only a subject that HAS run, or is SET
 *  ASIDE, is reserving anything yet (`subjectBinds`); for the rest the holds
 *  are a standing instruction `afterRun` will read.
 *
 *  Spelled once because two presses end here — one build toggled, or every
 *  build in the table held at once — and a binding rule that drifted between
 *  them would make the same gesture mean two things. */
function writeHolds(
  q: OptimizerQueue,
  entry: QueueEntry,
  builds: number[][],
  heroId?: number,
): void {
  const key = holdKey(entry.id, heroId, entry.kind);
  if (builds.length === 0) {
    delete q.held[key];
    delete q.reserved[key];
    return;
  }
  q.held[key] = builds;
  if (subjectBinds(entry, heroId)) q.reserved[key] = heldUnion(builds);
}

/** HOLD EVERY ONE of these builds — the app's "all of them" gesture on a
 *  hold press: every row of the Results table, the
 *  worn one included, becomes hers, and the reserve is their union. Handed
 *  nothing it releases the lot, the way `setHeldBuild([])` does. The same
 *  binding rule as a single hold: the reserve moves only where the subject
 *  binds. */
export function holdBuilds(entryId: string, builds: number[][], heroId?: number): void {
  editQueue((q) => {
    const entry = q.entries.find((e) => e.id === entryId);
    if (!entry) return;
    const next: number[][] = [];
    for (const b of builds)
      if (b.length > 0 && !next.some((have) => samePieces(have, b))) next.push([...b]);
    writeHolds(q, entry, next, heroId);
  });
}

/** The subject's settings, resolved: a named config, the frozen snapshot, or
 *  — for a team member — THIS TEAM'S copy of her setup, with the team's shared
 *  scenario (enemy + aura & area) laid over it unless the member keeps its
 *  own.
 *
 *  A member's setup comes from the team, never live from the champion.
 *  It used to read `settingsOf(heroId)`, so tuning her
 *  anywhere else silently re-aimed every team she sat in, and a team run used
 *  a setup nobody had saved into it. `teamMemberSettings` is the same door the
 *  Optimizer's panels read, so what a member's tabs SHOW and what her run USES
 *  cannot come apart. */
function resolveSettings(
  ctx: QueueCtx,
  entry: QueueEntry,
  heroId: number,
  plan: TeamPlan | null,
  place: FightPlace | null,
): OptimizerSettings {
  const data = ctx.data();
  let settings: OptimizerSettings | null = null;
  if (entry.kind === "single") {
    if (entry.presetId != null) {
      const preset = data?.presets.find((p) => p.id === entry.presetId);
      settings = preset ? structuredClone(preset.settings) : null;
    }
    settings ??= entry.teamCopy ? structuredClone(entry.teamCopy) : null;
  } else {
    settings = memberRunSettings(plan, place, heroId, ctx.settingsOf(heroId), data?.presets ?? []);
  }
  // `settingsOf` always answers (factory defaults for an unknown champion),
  // so this is the last fallback there is.
  return settings ?? structuredClone(ctx.settingsOf(heroId));
}

/** A team member's settings as her team's run uses them: THIS TEAM'S copy
 *  of her setup, with the team's shared scenario (enemy + aura & area) laid
 *  over it unless the member keeps its own.
 *
 *  Her own document (`own`) is the SEED only — a member whose team has no
 *  copy yet (a plan stored before the team held one). Every other read is
 *  the team's. The links are answered separately: a
 *  member can take the team's place and leader without its target, or the
 *  other way round. `mergeTeamSettings` owns the whole overlay — the SAME
 *  call the Optimizer's panels render from, so what a linked member's cards
 *  show and what its run uses cannot come apart. */
export function memberRunSettings(
  plan: TeamPlan | null,
  place: FightPlace | null,
  heroId: number,
  own: OptimizerSettings,
  presets: AccountData["presets"],
): OptimizerSettings {
  const member = plan?.members.find((m) => m.heroId === heroId) ?? null;
  const settings = structuredClone(teamMemberSettings(member, own, presets));
  return plan
    ? mergeTeamSettings(settings, sharedScenarioOf(plan, place), memberLinks(member))
    : settings;
}

// ---------------------------------------------------------------------------
// relations to a team-mate (F16) — the rule itself is `relations.ts`
// ---------------------------------------------------------------------------

/**
 * WHERE A TEAM-MATE'S NUMBER COMES FROM for a relation (F16) — the one rule,
 * so "refuse instead" stays a change in one place:
 *
 * - searched in this team run: their build from this run once it is done
 *   (`runs`), until then nothing — the relation binds whoever runs second;
 * - built above: the build kept for them by their builder, else their
 *   current gear;
 * - set aside: their kept build (from an earlier run here, or held without
 *   one), else current gear;
 * - a run that failed, or a member who keeps what they wear (scores
 *   nothing): current gear.
 *
 * `entry` null = the team is not in the queue: everyone would be searched
 * together. `ranked` finds a held build's totals in the champion's stored
 * run, so a build held by hand is the one read.
 */
export function mateState(
  entry: QueueTeam | null,
  heroId: number,
  builders: Builders,
  opts: {
    scoresNothing?: (heroId: number) => boolean;
    ranked?: (heroId: number) => readonly SolverBuild[] | undefined;
  } = {},
): MateState {
  if (entry == null) return { k: "runs", totals: null };
  const kept = (e: QueueEntry): number[] | null => {
    const o = e.kind === "team" ? e.outcomes[String(heroId)] : e.outcome;
    const ranked = opts.ranked?.(heroId) ?? [];
    // What her Equip puts on (`equipPiecesOf`): a set-aside subject that
    // never ran here still puts on the build it holds.
    const pieces = equipPiecesOf(e, heroId, ranked);
    if (!o && pieces.length === 0) return null;
    const held = ranked.find((b) => samePieces(b.piece_ids, pieces));
    return held?.totals ?? o?.totals ?? null;
  };
  const builder = builderIn(entry, heroId, builders);
  if (builder) {
    const totals = kept(builder);
    return totals ? { k: "kept", totals } : { k: "worn" };
  }
  if (memberSkipped(entry, heroId)) {
    const totals = kept(entry);
    return totals ? { k: "kept", totals } : { k: "worn" };
  }
  const ran = entry.members[String(heroId)];
  if (ran === "failed") return { k: "worn" };
  if (ran === "done") {
    const totals = kept(entry);
    return totals ? { k: "runs", totals } : { k: "worn" };
  }
  if (opts.scoresNothing?.(heroId)) return { k: "worn" };
  return { k: "runs", totals: null };
}

/** The relations of a team, which of them stand, and what each member reads
 *  — for the run (`teamBoundsOf`) and for the screen alike. `settingsOf` is
 *  a member's settings as the run uses them (`memberRunSettings`). */
export function teamRelationWorld(args: {
  entry: QueueTeam | null;
  plan: TeamPlan;
  data: AccountData | null;
  settingsOf: (heroId: number) => OptimizerSettings;
}): { edges: RelEdge[]; statuses: Map<string, RelStatus>; world: RelationWorld } {
  const { entry, plan, data } = args;
  const memo = new Map<number, OptimizerSettings>();
  const settingsOf = (id: number) => {
    let s = memo.get(id);
    if (!s) memo.set(id, (s = args.settingsOf(id)));
    return s;
  };
  const champs = champIndex(data?.champions ?? []);
  const edges = teamRelations(
    plan.members.map((m) => ({ heroId: m.heroId, settings: settingsOf(m.heroId) })),
  );
  const statuses = relationStatuses(edges, (id) => memberPresent(id, plan.members, champs));
  const builders = reservingChampions(queueSession.queue, data?.teams ?? null);
  const world: RelationWorld = {
    settingsOf,
    wornOf: (id) => wornReading(champs.get(id), settingsOf(id), data),
    stateOf: (id) =>
      mateState(entry, id, builders, {
        scoresNothing: (h) => scoresNothing(settingsOf(h)),
        ranked: (h) => data?.runs.get(h)?.builds,
      }),
  };
  return { edges, statuses, world };
}

/** The team bounds a search the drive loop LOST (a webview reload) was held
 *  to, for its result as the page adopts it — and gone from the queue once
 *  taken. Empty for any other champion's result. */
export function takeLiveBounds(championId: number): TeamBound[] {
  const live = queueSession.queue.liveBounds;
  if (!live || live.heroId !== championId) return [];
  editQueue((q) => {
    delete q.liveBounds;
  });
  return live.bounds;
}

/** The bounds this member's run is held to by the team's relations. */
function teamBoundsOf(
  ctx: QueueCtx,
  entry: QueueTeam,
  heroId: number,
  plan: TeamPlan,
  place: FightPlace | null,
): TeamBound[] {
  const { edges, statuses, world } = teamRelationWorld({
    entry,
    plan,
    data: ctx.data(),
    settingsOf: (id) => resolveSettings(ctx, entry, id, plan, place),
  });
  return teamBoundsFor(heroId, edges, statuses, world);
}

/** Best-first order for a MERGED list of solver builds — the solver's own
 *  `rank_cmp` (crates/optimizer) re-applied with the tie zone anchored at
 *  the MERGED best: builds within `tieTolerance` (a fraction of best, the
 *  outcome's own `tie_tolerance`) rank by their carried keys, raw score
 *  breaking key ties; below the zone raw score ranks as ever. Each search
 *  ranked only its own builds, so the stack's zone can only be drawn once
 *  the whole stack is in. Without a tolerance or keys (including every run
 *  stored before they existed) this is exactly the raw-score sort it
 *  replaced. */
export function rankBuilds(builds: SolverBuild[], tieTolerance: number): SolverBuild[] {
  const byKeys = (a: SolverBuild, b: SolverBuild): number => {
    const ka = a.keys ?? [];
    const kb = b.keys ?? [];
    for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
      if (ka[i] !== kb[i]) return kb[i] - ka[i];
    }
    return 0;
  };
  const best = builds.reduce((m, b) => Math.max(m, b.score), Number.NEGATIVE_INFINITY);
  const edge =
    tieTolerance > 0 && Number.isFinite(best)
      ? best * (1 - tieTolerance)
      : Number.POSITIVE_INFINITY;
  return [...builds].sort((a, b) =>
    a.score >= edge && b.score >= edge
      ? byKeys(a, b) || b.score - a.score
      : b.score - a.score || byKeys(a, b),
  );
}

/** Fold one search's result into the subject's running result — a config
 *  can stack set setups × grant variants, and every path that sees
 *  per-search results merges through here (the drive loop, and the page's
 *  done-event when a webview reload drops the loop mid-stack).
 *
 *  `sofar == null` starts the stack; otherwise the FIRST result's envelope
 *  is the run's envelope — spreading the newer one instead let whichever
 *  search ran last own every field not combined by hand. */
export function mergeRunResults(
  sofar: OptimizerRunResult | null,
  next: OptimizerRunResult,
  builds: SolverBuild[],
): OptimizerRunResult {
  if (sofar == null) return { ...next, outcome: { ...next.outcome, builds } };
  return {
    // `currentScore`/`currentDamage` describe the gear the champion is
    // WEARING, so every search reports the same number and the first is as
    // good as any. `pool` genuinely differs per setup — it stays the first
    // setup's, which is at least a pool that actually ran.
    ...sofar,
    elapsedMs: sofar.elapsedMs + next.elapsedMs,
    outcome: {
      ...sofar.outcome,
      // Rank every setup's builds together — the scores are comparable
      // because each setup scores the same objective against the same
      // champion and the same fight; only which GEAR is admissible differs.
      // The stack shares one settings document, so the FIRST result's tie
      // tolerance speaks for every search in it.
      builds: rankBuilds([...sofar.outcome.builds, ...builds], sofar.outcome.tie_tolerance ?? 0),
      // "Complete" only if EVERY setup proved its own search; one capped
      // setup makes the merged answer a floor.
      complete: sofar.outcome.complete && next.outcome.complete,
      // The WEAKEST setup's coverage is the stack's: the merged list is only
      // as proven as its least-settled search.
      covered: Math.min(sofar.outcome.covered, next.outcome.covered),
      evaluated: sofar.outcome.evaluated + next.outcome.evaluated,
      checked: sofar.outcome.checked + next.outcome.checked,
      // Dominance is PER SEARCH — there is no honest merged answer.
      reduction: [],
    },
  };
}

/** The finished run as the Results tab stores one — the queue records runs
 *  exactly where every run lands. */
function savedRunOf(
  r: OptimizerRunResult,
  settings: OptimizerSettings,
  data: AccountData | null,
  stoppedConverged: boolean,
  teamBounds: TeamBound[],
): SavedRun {
  // The same derivation the Results table draws with (`scoreScale`), over the
  // same builds and the same fight — so a stored run's stated mode and its
  // rendered score can never disagree.
  const mode = scoreScale(r.outcome.builds);
  return {
    championId: r.championId,
    builds: r.outcome.builds,
    survival: mode.survival,
    damageRun: mode.damageRun,
    complete: r.outcome.complete,
    covered: r.outcome.covered,
    stoppedConverged,
    currentDamage: r.currentDamage,
    currentScore: r.currentScore,
    currentSetAxes: r.currentSetAxes,
    // The divisors travel with the run, so the reference row can be
    // re-scored when her gear moves (see `SavedRun.potentials`).
    potentials: r.potentials,
    settings,
    finishedMs: Date.now(),
    elapsedSeconds: r.elapsedMs / 1000,
    gearChangedMs: data?.gearChangedMs ?? null,
    inputDigest: r.inputDigest ?? null,
    poolPieces: r.pool.owned,
    ...(teamBounds.length > 0 ? { teamBounds } : {}),
  };
}

/** After one subject finished: record the run, write the reservation, and
 *  run the after-each actions — a team member's come from its plan; a
 *  single earns the app-wide auto-tag exactly when a hand-run did (it ran
 *  to its end, or was finished once converged). */
async function afterRun(
  ctx: QueueCtx,
  entry: QueueEntry,
  heroId: number,
  team: Team | null,
  plan: TeamPlan | null,
  res: OptimizerRunResult,
  settings: OptimizerSettings,
  stoppedConverged: boolean,
  teamBounds: TeamBound[],
): Promise<void> {
  const data = ctx.data();
  const run = savedRunOf(res, settings, data, stoppedConverged, teamBounds);
  void api.storeSaveRun(ctx.accountId, heroId, run).catch(() => {});
  ctx.onRunRecorded(heroId, run, entry.kind === "team");
  // A member's run is held until the team settles, so the history can list
  // the whole act as one row rather than one row per champion.
  if (entry.kind === "team") (queueSession.teamRuns[entry.id] ??= []).push(run);

  // What THIS entry scored, kept on the entry: a reserving row outlives its run
  // by design, and `data.runs` is one row per champion — so a free run of
  // the same champion finishing later would otherwise rewrite what the
  // reserving row appears to have found.
  const best = run.builds[0];
  if (best) {
    const scored: QueueOutcome = {
      score: best.score,
      base: run.currentScore ?? 0,
      builds: run.builds.length,
      finishedMs: Date.now(),
      pieces: best.piece_ids,
      totals: best.totals,
    };
    if (entry.kind === "team") entry.outcomes[String(heroId)] = scored;
    else entry.outcome = scored;
  }

  // Who holds gear, and from whom. A RESERVING entry holds from the whole queue.
  // A free SINGLE holds from nobody — it takes nothing off the table, which
  // is the point of running free.
  //
  // A free TEAM still writes, because its members reserve from EACH OTHER.
  // That internal lock is what makes a team a team —
  // without it two members walk off with the same gauntlet and the result is
  // unwearable — and it is a different lock from reserving in the queue, which
  // is the one "free" declines. `ledgerFor` is what scopes these rows to the
  // entry itself; here we only record them.
  const reserveTop = entry.kind === "team" ? (plan?.reserveTop ?? 1) : entry.reserveTop;
  if (
    (reservesGear(entry) || entry.kind === "team") &&
    reserveTop > 0 &&
    res.outcome.builds.length > 0
  ) {
    const key = holdKey(entry.id, heroId, entry.kind);
    // A HELD BUILD WINS OVER THE DEPTH. `reserveTop` is
    // the standing answer to "which builds does she hold?" — the held build is
    // the user answering it for this subject by hand, so it replaces the union
    // rather than joining it. Nothing downstream learns a second word for
    // reservation: this is still `reserved`, just filled from the better
    // source when there is one.
    // THE DEPTH MARKS THE BUILDS IT RESERVES.
    // `reserveTop` is the standing answer to "which builds does she hold?",
    // and a row that held gear while every reserve mark sat empty made that
    // answer invisible: the user could see the reserve in the rail's
    // "{n} held" and find nothing on the Results table saying which builds
    // it was. Depth 3 lights three reserve marks, so the setting SHOWS.
    //
    // Held apart, reserved together: the reserve is their union, which is
    // exactly what the depth reserved when it was only a number. Pooling
    // them into the hold instead would light no reserve mark — the table matches
    // a row by its exact pieces.
    //
    // Only when nothing is held by hand: a hand-set hold is the user's own
    // answer and outranks the depth's, exactly as it does for the reserve.
    //
    // ONLY A RESERVING ENTRY IS MARKED. A free team writes `reserved` rows
    // too — its members reserve from EACH OTHER, which is the internal lock
    // that makes a team a team — but a reserve mark on one would be a promise
    // nothing keeps: `reservingEntryOf` never finds a free entry, so no mark
    // can render it, and `decodeQueue` drops every `held` key whose entry is
    // not reserving, so the row would vanish on the next reload. A ledger
    // nothing can read and nothing can reload is not state, it is litter.
    const byHand = reservesGear(entry) ? queueSession.queue.held[key] : undefined;
    if (byHand?.length) {
      queueSession.queue.reserved[key] = heldUnion(byHand);
    } else {
      // ONE union, from ONE list. The marked builds ARE what the reserve is
      // taken over, so deriving the reserve from them keeps the two exactly
      // agreed — slicing the builds twice let an empty top-N build land in
      // `reserved` while `held` filtered it out.
      const marked = res.outcome.builds
        .slice(0, reserveTop)
        .map((b) => [...b.piece_ids])
        .filter((ids) => ids.length > 0);
      queueSession.queue.reserved[key] = heldUnion(marked);
      if (reservesGear(entry) && marked.length > 0) queueSession.queue.held[key] = marked;
    }
  }

  const top = res.outcome.builds[0];
  // A run EARNED its tag only by finishing — on its own, or stopped once it
  // had converged. One stopped before that stopped on an answer it was not
  // asked for, and tags nothing. The rule is the app-wide auto-tag's
  // promise ("A run you cancel before that tags nothing", Settings →
  // Tags) and it holds for a TEAM member just the same:
  // the team branch used to tag on its switch alone, so
  // cancelling a member still marked its best-so-far pieces.
  const earnedTag = res.outcome.complete || stoppedConverged;
  // The app-wide auto-tag (Settings → Tags): a run the user let finish
  // marks the pieces of its best builds — how many is the screen's count
  // 1 being the winner alone. `withAutoTag` is
  // the ONE reading of that setting, shared with the page's reattach path
  // so a run whose webview reloaded mid-search tags to the same depth. A
  // TEAM member gets it too, on top of the team's
  // own tag below.
  let tags = earnedTag && data ? withAutoTag(data.tags, res.outcome.builds) : null;
  if (entry.kind !== "team" || !plan) {
    if (tags) ctx.saveTags(tags);
    return;
  }

  // The TEAM's tag is its own — a team marks its
  // members' winning gear with the tag the PLAN names, independent of the
  // app-wide pick, which it adds to rather than replaces. A plan with tagging
  // on and no tag chosen marks nothing — and so does one whose tag has since
  // been deleted, which `activeTeamTag` is what tells apart from a live id.
  // Both land in ONE save: the second must build on the first, not on the
  // stale `data.tags`.
  const teamTag = data && earnedTag ? activeTeamTag(data.tags, plan) : null;
  if (teamTag && data && top && top.piece_ids.length > 0) {
    tags = withTag(tags ?? data.tags, "gear", top.piece_ids, teamTag.id, true);
  }
  if (tags) ctx.saveTags(tags);
  if (!top || top.piece_ids.length === 0) return;
  const name = ctx.heroName(heroId);

  if (plan.autoEquip) {
    if (ctx.online()) {
      // The poll is PARKED for the equip and its refresh together. Without it
      // the 3 s tick lands between the two, sees the counter the equip moved
      // and pays a full ~4 s vault read on the game's main thread — a queue
      // equipping member after member paid one per champion.
      // The release syncs once, against counters the refresh has
      // already brought forward, so it finds nothing to read.
      ctx.holdLiveSync(EQUIP_SYNC_HOLD, true);
      try {
        const outcome = await api.executeEquip(ctx.accountId, heroId, top.piece_ids);
        // AWAITED, inside the hold: the release syncs, and a refresh still in
        // flight then would be racing the very read it exists to spare.
        await storeAfterEquip(ctx.accountId, [outcome]);
      } catch (e) {
        // Kept raw on purpose: the rail translates it as it renders (`uiMsgFromError`).
        // eslint-disable-next-line no-restricted-syntax -- see the line above
        queueSession.skippedEquips.push({ heroId, name, error: String(e) });
      } finally {
        ctx.holdLiveSync(EQUIP_SYNC_HOLD, false);
      }
    } else {
      // Never queued for later: the run finishes, the
      // gear stays reserved, and the rail says what did not happen.
      queueSession.skippedEquips.push({ heroId, name, error: null });
    }
  }

  // The snapshot records the build the run WON — written from the build
  // itself, not from the store (which only moves on the next sync), and not
  // from the equip either: recording the winner is the point of the switch
  // so the team's gear follows the optimizer whether
  // or not the pieces were also put on. Auto-equip is a separate question and
  // stays off by default; a snapshot is a note about what the team SHOULD
  // wear, and writing it changes nothing in the account.
  //
  // Gated on `earnedTag` for the reason the tag above is: a run cancelled
  // before it converged stopped on an answer nobody asked for, and overwriting
  // the team's recorded gear with a best-so-far is the kind of silent loss the
  // tag rule already refuses.
  if (plan.refreshSnapshot && earnedTag && data && team) {
    // Through the one "these pieces are the team's gear now" door. A LOCKED
    // team's saved gear is exactly what the lock protects — the Teams page
    // kills Update and Re-save all for it, and that door refuses (null) this
    // same write from the other side. A team locked after it was cued (or
    // after its plan turned this switch on) still runs; it just keeps its gear.
    const next = withRecordedGear(
      data.teams,
      (entry as QueueTeam).teamId,
      new Map([[heroId, top.piece_ids]]),
      pieceIndex(data.pieces),
    );
    if (next) ctx.saveTeams(next);
  }
}

/** LIFT a hold: the queue runs on, and the search it parked resumes with it.
 *
 *  The exact inverse of `pauseQueue`, and the half of `startQueue` that needs
 *  no `QueueCtx` — which is what lets the app bar's optimizer badge press it.
 * The header has no queue context to offer, and it
 *  does not need one: resuming touches only what is already running.
 *
 *  An ORPHAN search (adopted after a webview reload, no drive loop) has no
 *  queue to lift, so its park is lifted directly. */
export function resumeQueue(): void {
  // The queue's own hold comes off FIRST, so the render `toggleSearchPause`
  // fires already sees it lifted — clearing it afterwards would paint one
  // frame reading "parked" over a search that is running again.
  const held = queueSession.running;
  if (held) queueSession.pauseAfter = false;
  // `pauseQueue` parked the live search as well as holding the queue, so
  // resuming has to lift both — otherwise Run reads as pressed while the
  // search it resumed sits parked. Unconditional (an ORPHAN has no queue to
  // lift, only this) and spelled ONCE: two copies of "lift the park" are two
  // things that can come to mean different things, which is the very failure
  // this function exists to prevent.
  if (searchWatch.live && searchWatch.paused) toggleSearchPause();
  else if (held) tick();
}

/** Starts (or resumes) the queue. Refused while an orphan search is live. */
export function startQueue(ctx: QueueCtx): void {
  if (queueSession.running) {
    resumeQueue();
    return;
  }
  if (ctx.manualBusy()) {
    queueSession.note = { key: "queueNote.otherSearch" };
    tick();
    return;
  }
  // ▶ NEVER RESETS. It used to run a settled queue
  // over from the top, which made one glyph mean two things — "start what is
  // waiting" and "throw every result away" — with only the queue's state to
  // tell them apart. That is now Restart's job (`restartQueue`, its own ↻
  // slot, always on screen): every entry back to waiting, every hold
  // released, the queue searched again in order. Play on a settled queue is
  // a no-op the rail draws inert, and its hover points at Restart.
  //
  // "Nothing to run" is the SAME reading `nextSubject` makes, tick included:
  // a queue whose every waiting row is set aside
  // would otherwise spin the runner up and straight back down — and Restart
  // reaches this without the rail's inert Play in front of it.
  // A solo run (`rerunAlone`) has just put its one subject back to waiting,
  // ticked in or not, so this reading is `nextSubject`'s own solo branch.
  if (
    !queueSession.solo &&
    !queueSession.queue.entries.some(
      (e) => !e.skipped && (e.state === "waiting" || e.state === "live"),
    )
  ) {
    tick();
    return;
  }
  // Another account's queue is still held (its run just ended): never run it,
  // nor save it, as this one's.
  if (queueSession.accountId && queueSession.accountId !== ctx.accountId) return;
  queueSession.accountId = ctx.accountId;
  queueSession.running = true;
  queueSession.pauseAfter = false;
  queueSession.note = null;
  adoptOptimizerCfg(ctx.optimizerCfg());
  ensureProgressListener();
  tick();
  void drive(ofItsAccount(ctx));
}

/** `ctx` for a run that outlives the view of its account: the data stays the
 *  run's own (as last seen), and nothing is saved into the one in view. */
function ofItsAccount(ctx: QueueCtx): QueueCtx {
  let own: AccountData | null = null;
  const seen = () => {
    const now = ctx.data();
    if (now?.accountId === ctx.accountId) own = now;
    return now;
  };
  const inView = () => seen()?.accountId === ctx.accountId;
  return {
    ...ctx,
    data: () => {
      seen();
      return own;
    },
    saveTags: (tags) => {
      if (inView()) ctx.saveTags(tags);
    },
    saveTeams: (teams) => {
      if (inView()) ctx.saveTeams(teams);
    },
  };
}

/** HOLD: the running search parks now, and nothing new starts after it.
 *
 *  It used to set `pauseAfter` alone, which meant "let this one finish, then
 *  hold" — so pressing Pause on a queue left the current search running at
 *  full tilt, sometimes for minutes, while the button already read "Pausing…".
 *  A pause that does not pause is the one reading a user cannot act on: the
 *  reason to press it is usually that the machine is needed for something
 *  else right now.
 *
 *  So it does both halves. The SEARCH parks through the same door the Run
 *  card's own Pause uses (`toggleSearchPause` → `optimizer_set_paused`), so
 *  the two presses cannot mean different things, and the watcher's parked
 *  clock keeps "Running for" honest. The QUEUE holds after it, so nothing
 *  new starts. Resuming (▶ Run) lifts both. */
export function pauseQueue(): void {
  queueSession.pauseAfter = true;
  if (queueSession.current && searchWatch.live && !searchWatch.paused) toggleSearchPause();
  tick();
}

/** ↻ RESTART: the whole queue from the top — every entry back to waiting,
 *  every hold released, then run. The one press
 *  that throws results away, which is why it is its own glyph and why the
 *  rail asks first when there are held results to lose.
 *
 *  Mid-run it does not wait for the current search: the cancel is CLAIMED
 *  here (`cancelIntent`), the way `requeueFrom` does, so a search resolving
 *  in the gap cannot land a fresh outcome on an entry just reset; the drive
 *  loop then finds the queue waiting from the top and carries on. */
export function restartQueue(ctx: QueueCtx): void {
  if (queueSession.running) {
    if (queueSession.current) cancelLiveSearch();
    resetQueueRuns();
    queueSession.pauseAfter = false;
    tick();
    return;
  }
  resetQueueRuns();
  startQueue(ctx);
}

/** How many entries BELOW this one a re-run from it resets too — what the
 *  re-run press's hover warns about. Counted from `rerunRange`, the reset's
 *  own selection, so the hover and the reset never disagree. */
export function rerunSpread(id: string): number {
  return Math.max(0, rerunRange(queueSession.queue.entries, id).length - 1);
}

/** A row's ↻: this entry and everything after it run again from here.
 *  `requeueFrom` is the reset; this is the whole
 *  gesture — the running search is stopped first, because the runner may be
 *  mid-search on the very row being reset, and the queue is started (or, if
 *  it was already driving, let go on) so the press always results in a
 *  search. The Run card's reserving press on a queued team makes the same
 *  call. `refresh` re-aims the named row's payload inside the reset's one
 *  edit — the subject press passes what the cue handed back; the rail
 *  passes none and re-runs the setup the entry was cued with. */
export function rerunFrom(id: string, ctx: QueueCtx, refresh?: QueueRefresh): void {
  if (queueSession.running) stopQueueNow();
  requeueFrom(id, refresh);
  startQueue(ctx);
}

/** RUN ONLY THIS ONE: re-run one champion — a single
 *  row, or one member of a team — and nothing else. Every other subject is
 *  treated as if it were set aside: nothing above or below is reset, and
 *  everything the others hold, finished rows BELOW included, is searched
 *  around. `ledgerFor` never cared about position, so a finished row below
 *  holding gear is exactly the set-aside case and needs no new rule.
 *
 *  The gesture is the fine-tune after a full run: everyone has a build, and
 *  one champion gets another look without disturbing the rest — the same
 *  question "set the others aside and run her" answers, without touching a
 *  single tick. Her own tick is overridden (she runs whether or not she is
 *  ticked in), and her result, holds and reserve are replaced by the run's,
 *  the way any re-run replaces them. The loop ends when she has finished;
 *  the queue does not go on to whatever else is waiting.
 *
 *  The rail keeps the press inert while the queue runs
 *  — the fine-tune is for a settled queue. Called on a running
 *  one anyway, it mirrors `rerunFrom`: the live search is stopped, the loop
 *  is let go on, and `nextSubject` — now solo — hands it her. A start that
 *  does not take (another search is live) must not leave the solo armed for
 *  the next Play. */
export function rerunAlone(entryId: string, heroId: number, ctx: QueueCtx): void {
  const entry = queueSession.queue.entries.find((e) => e.id === entryId);
  if (!entry) return;
  // A member BUILT ABOVE is not this entry's to run: her build is her
  // builder's, so running her again means running her THERE.
  const by = builderOf(entry, heroId, queueSession.queue, ctx.data()?.teams ?? null);
  if (by) {
    rerunAlone(by.id, heroId, ctx);
    return;
  }
  if (queueSession.running) stopQueueNow();
  editQueue((q) => {
    const e = q.entries.find((x) => x.id === entryId);
    if (!e) return;
    e.state = "waiting";
    if (e.kind === "team") {
      delete e.members[String(heroId)];
      delete e.outcomes[String(heroId)];
      releaseHolds(q, e.id, heroId);
    } else {
      e.outcome = null;
      releaseHolds(q, e.id);
    }
  });
  // Anything the entry was still holding from an interrupted run is spent:
  // this press replaces it. What her OWN run records is dropped when she
  // settles (`drive`), because a solo member re-run is not the team running.
  delete queueSession.teamRuns[entryId];
  queueSession.solo = { entryId, heroId };
  startQueue(ctx);
  if (!queueSession.running) queueSession.solo = null;
}

/** RUN AGAIN FROM HERE, on a team MEMBER (optimizer rework): the
 *  champion, every member AFTER her in her team's plan, and every entry below
 *  her entry run again, in order. What sits above her — earlier members, earlier
 *  entries — keeps its result and its holds, and the run searches around
 *  them. Her team-mates' and the entries' results below were chosen around the
 *  build being replaced, which is `requeueFrom`'s reason for resetting a
 *  suffix, applied one level down.
 *
 *  A member BUILT ABOVE runs where she is built, so the press is redirected to
 *  her builder, as `rerunAlone` does. A set-aside member after her is left
 *  whole (result, holds, reserve), exactly as `resetMembers` leaves one; a
 *  set-aside entry below is frozen for the same reason `rerunRange` skips it.
 *  Called on a running queue it stops the search first, like `rerunFrom`.
 *
 *  ONE edit, for the reason `requeueFrom` gives. */
export function rerunMemberFrom(entryId: string, heroId: number, ctx: QueueCtx): void {
  const entry = queueSession.queue.entries.find((e) => e.id === entryId);
  if (!entry) return;
  if (isFlat(queueSession.queue, entry.group)) {
    // A flat group runs in its flat order: "from here" is the slots after hers.
    if (queueSession.running) stopQueueNow();
    requeueFlatFrom(entryId, heroId, ctx.data()?.teams ?? null);
    startQueue(ctx);
    return;
  }
  if (entry.kind === "single") {
    rerunFrom(entryId, ctx);
    return;
  }
  if (queueSession.running) stopQueueNow();
  requeueMemberFrom(entryId, heroId, ctx.data()?.teams ?? null);
  startQueue(ctx);
}

/** Who runs again when a champion of a FLAT group presses "from here": her
 *  slot (redirected to her builder, as the presses do) and every slot after
 *  it in the flat order that is not set aside or built above. A set-aside
 *  entry or member after her is frozen, exactly as `rerunRange` leaves one. */
function flatRuns(
  q: OptimizerQueue,
  teams: Teams | null,
  entry: QueueEntry,
  heroId: number,
  builders: Builders,
): RerunSubject[] {
  const at = builderIn(entry, heroId, builders) ?? entry;
  const slots = flatSlots(q, at.group, teams);
  const start = slots.findIndex((s) => s.entryId === at.id && s.heroId === heroId);
  const runs: RerunSubject[] = [{ entryId: at.id, heroId }];
  // Not in the flat order (a member who left the team since the row was
  // drawn): she alone, never the whole group from its top.
  if (start < 0) return runs;
  for (const s of slots.slice(start + 1)) {
    const e = q.entries.find((x) => x.id === s.entryId);
    if (!e || e.skipped || sitsOut(e, s.heroId, builders)) continue;
    runs.push({ entryId: e.id, heroId: s.heroId });
  }
  return runs;
}

/** Whether a champion of `e` sits its run out: a single an earlier entry of
 *  its group builds, or a member set aside or built above. */
function sitsOut(e: QueueEntry, heroId: number, builders: Builders): boolean {
  return e.kind === "single"
    ? builderIn(e, heroId, builders) != null
    : memberSitsOut(e, heroId, builders);
}

/** Who runs again when an ENTRY of a flat group is run again from here (its
 *  header press, a subject press): every one of its own champions that runs,
 *  wherever she sits, and every slot after its first in the flat order that is
 *  not set aside or built above. */
function flatEntryRuns(
  q: OptimizerQueue,
  teams: Teams | null,
  entry: QueueEntry,
  builders: Builders,
): RerunSubject[] {
  const slots = flatSlots(q, entry.group, teams);
  const start = slots.findIndex((s) => s.entryId === entry.id);
  if (start < 0) return [];
  const out: RerunSubject[] = [];
  slots.forEach((s, i) => {
    const e = q.entries.find((x) => x.id === s.entryId);
    if (!e || sitsOut(e, s.heroId, builders)) return;
    if (e.id === entry.id || (i > start && !e.skipped))
      out.push({ entryId: e.id, heroId: s.heroId });
  });
  return out;
}

/** `requeueFrom` for an entry of a flat group (see `flatEntryRuns`). The named
 *  entry is reset as `requeueFrom` resets it (ticked back in, re-aimed); the
 *  others only in the slots that follow. Returns the entries it touched. */
function requeueFlatEntry(
  named: QueueEntry,
  refresh: QueueRefresh | undefined,
  teams: Teams | null,
): QueueEntry[] {
  const q0 = queueSession.queue;
  const runs = flatEntryRuns(q0, teams, named, reservingChampions(q0, teams));
  const ids = new Set([named.id, ...runs.map((s) => s.entryId)]);
  claimReset(ids);
  editQueue((q) => {
    resetSubjects(
      q,
      runs.filter((s) => s.entryId !== named.id),
    );
    const e = q.entries.find((x) => x.id === named.id);
    if (e) resetNamed(q, e, refresh);
  });
  forgetTeamRuns(ids);
  return q0.entries.filter((e) => ids.has(e.id));
}

/** Puts champions of a flat group back to waiting, results and holds released.
 *  Inside the caller's one edit. */
function resetSubjects(q: OptimizerQueue, runs: RerunSubject[]): void {
  for (const s of runs) {
    const e = q.entries.find((x) => x.id === s.entryId);
    if (!e) continue;
    e.state = "waiting";
    if (e.kind === "team") resetMember(q, e, s.heroId);
    else {
      e.outcome = null;
      e.skipped = false;
      releaseHolds(q, e.id);
    }
  }
}

/** One member of a team entry back to waiting: her result and holds go. The
 *  entry's own state is the caller's. Inside an edit. */
function resetMember(q: OptimizerQueue, e: QueueTeam, heroId: number): void {
  delete e.members[String(heroId)];
  delete e.outcomes[String(heroId)];
  releaseHolds(q, e.id, heroId);
}

/** The reset half of `rerunMemberFrom` in a flat group: what runs again goes
 *  back to waiting, results and holds released, in one edit. */
function requeueFlatFrom(entryId: string, heroId: number, teams: Teams | null): RerunSubject[] {
  const q0 = queueSession.queue;
  const entry = q0.entries.find((e) => e.id === entryId);
  if (!entry) return [];
  const runs = flatRuns(q0, teams, entry, heroId, reservingChampions(q0, teams));
  const ids = new Set(runs.map((s) => s.entryId));
  claimReset(ids);
  editQueue((q) => resetSubjects(q, runs));
  forgetTeamRuns(ids);
  return runs;
}

/** The reset half of `rerunMemberFrom`: what runs again goes back to
 *  waiting, with its results and holds released, in one edit. Returns the
 *  subjects it reset. */
export function requeueMemberFrom(
  entryId: string,
  heroId: number,
  teams: Teams | null,
): RerunSubject[] {
  const entry = queueSession.queue.entries.find((e) => e.id === entryId);
  if (!entry || entry.kind !== "team") return [];
  if (isFlat(queueSession.queue, entry.group)) return requeueFlatFrom(entryId, heroId, teams);
  const by = builderOf(entry, heroId, queueSession.queue, teams);
  if (by) return requeueMemberFrom(by.id, heroId, teams);
  const { runs } = rerunScope(entryId, heroId, "from", teams);
  const ids = new Set(runs.map((s) => s.entryId));
  claimReset(ids);
  const below = new Set(rerunRange(queueSession.queue.entries, entryId).map((e) => e.id));
  below.delete(entryId);
  editQueue((q) => {
    for (const e of q.entries) {
      if (e.id !== entryId && !below.has(e.id)) continue;
      if (e.id === entryId && e.kind === "team") {
        e.state = "waiting";
        for (const s of runs.filter((r) => r.entryId === e.id)) resetMember(q, e, s.heroId);
      } else resetEntry(q, e);
    }
  });
  forgetTeamRuns(ids);
  return runs;
}

/** Which champions of the queue a press of "Run only this one" (`alone`) or
 *  "Run again from here" (`from`) on one champion's row sends to run again
 *  (`runs`), and which keep a build the run must search around (`keeps`) —
 *  the rows hold a padlock or a ↻ for exactly these while the pointer is on
 *  the press, and its hover names them. Read from the same selections the
 *  reset itself uses (`rerunRange`, `memberSkipped`, `builderOf`), so what the
 *  rail promises is what the press does.
 *
 *  `heldPieces` is how many of the account's `pool` pieces the kept builds
 *  hold away from the run — what `ledgerFor` forbids her. */
export type RerunSubject = { entryId: string; heroId: number };
export type RerunScope = { runs: RerunSubject[]; keeps: RerunSubject[]; heldPieces: number };
export type RerunMode = "alone" | "from";

/** The queue as it would stand if the page's DRAFT were kept now: appended at
 *  the end of its group, where `keepDraft` puts it. A copy — the real queue is
 *  never touched. */
export function queueWithDraft(q: OptimizerQueue, draft: QueueEntry): OptimizerQueue {
  const next = { ...q, entries: [...q.entries, draft] };
  sortByGroup(next);
  return next;
}

/** `draft`: the entry the press is on is the page's draft, not in the queue
 *  yet. The scope is read as if it were already kept at the end of its group
 *  (a hover says what WILL happen), and `teams` then carries its team. */
export function rerunScope(
  entryId: string,
  heroId: number | null,
  mode: RerunMode,
  teams: Teams | null,
  draft?: QueueEntry | null,
): RerunScope {
  const q = draft ? queueWithDraft(queueSession.queue, draft) : queueSession.queue;
  const builders = reservingChampions(q, teams);
  const entry = q.entries.find((e) => e.id === entryId);
  if (!entry) return { runs: [], keeps: [], heldPieces: 0 };
  /** Who of an entry runs when it is reset whole: a single unless an earlier
   *  entry builds her, a team's members who do not sit the run out. */
  const ownRuns = (e: QueueEntry): RerunSubject[] =>
    entryChampions(e, teams)
      .filter((h) => !sitsOut(e, h, builders))
      .map((h) => ({ entryId: e.id, heroId: h }));
  const runs: RerunSubject[] = [];
  if (heroId == null) {
    // The ENTRY's own press (a header's, a single's ↻⤓): the whole entry.
    if (mode === "from" && isFlat(q, entry.group))
      runs.push(...flatEntryRuns(q, teams, entry, builders));
    else {
      runs.push(...ownRuns(entry));
      if (mode === "from")
        for (const e of rerunRange(q.entries, entryId).slice(1)) runs.push(...ownRuns(e));
    }
  } else {
    // A member's press: redirected to her builder, as the presses do.
    const at = builderIn(entry, heroId, builders) ?? entry;
    runs.push({ entryId: at.id, heroId });
    if (mode === "from" && isFlat(q, at.group)) {
      runs.push(...flatRuns(q, teams, at, heroId, builders).slice(1));
    } else if (mode === "from") {
      if (at.kind === "team") {
        const order = entryChampions(at, teams);
        for (const h of order.slice(order.indexOf(heroId) + 1))
          if (!memberSitsOut(at, h, builders)) runs.push({ entryId: at.id, heroId: h });
      }
      for (const e of rerunRange(q.entries, at.id).slice(1)) runs.push(...ownRuns(e));
    }
  }
  const running = new Set(runs.map(flatSlotKey));
  const keeps: RerunSubject[] = [];
  const pieces = new Set<number>();
  for (const e of q.entries)
    for (const h of entryChampions(e, teams)) {
      const held = q.reserved[holdKey(e.id, h, e.kind)];
      if (!held?.length || running.has(flatSlotKey({ entryId: e.id, heroId: h }))) continue;
      // Only what binds the pressed entry: its own team-mates and its gear
      // group's entries (`holdsAgainst`).
      if (!holdsAgainst(e, entry)) continue;
      keeps.push({ entryId: e.id, heroId: h });
      for (const p of held) pieces.add(p);
    }
  return { runs, keeps, heldPieces: pieces.size };
}

/** Stop the current search NOW; the subject goes back to waiting. */
export function stopQueueNow(): void {
  queueSession.pauseAfter = true;
  // Lifts a park first, so Stop after Pause actually stops.
  cancelLiveSearch();
  tick();
}

/** The live subject finishes with the best found so far and the queue moves
 *  on — the converge timer's gesture, one level up. Pressed from the green
 *  Finish it keeps the calm "finished" reading. */
export function skipCurrent(): void {
  if (!queueSession.current) return;
  queueSession.cancelIntent = "skip";
  searchWatch.stoppedConverged = searchWatch.converged;
  void api.optimizerCancel().catch(() => {});
  tick();
}

async function drive(ctx: QueueCtx): Promise<void> {
  try {
    refreshWornClaims(ctx.data());
    for (;;) {
      if (queueSession.pauseAfter) break;
      const data = ctx.data();
      const next = nextSubject(ctx, data);
      if (!next) {
        // No note: the rail ALREADY reads as finished (every row done, the
        // controls back to Run) and saying it in words was the one message
        // that told the user nothing. The note channel
        // stays for the things the rows cannot say — a dry pool, a failure.
        break;
      }
      const { entry, heroId, team, plan } = next;
      entry.state = "live";
      if (entry.kind === "team") entry.members[String(heroId)] = "live";
      queueSession.current = { entryId: entry.id, heroId };
      // A subject going live is what spends a stop — the rail's live block
      // now describes THIS search, not the one that was dropped.
      queueSession.stopped = null;
      queueSession.cancelIntent = null;
      queueSession.stackBuilds = [];
      queueSession.stackNext = null;
      persist();
      tick();

      const place = team?.battle.place ?? null;
      const settings = resolveSettings(ctx, entry, heroId, plan, place);
      // Her team-mates' relations, as numbers for THIS run (F16): the run
      // is held to them on top of her settings, which keep the relations.
      const teamBounds =
        entry.kind === "team" && plan ? teamBoundsOf(ctx, entry, heroId, plan, place) : [];
      const runWith = withTeamBounds(settings, teamBounds);
      // Saved BEFORE the search starts, so a result adopted after a webview
      // reload still knows what it was held to (`takeLiveBounds`).
      if (teamBounds.length > 0) {
        queueSession.queue.liveBounds = { heroId, bounds: teamBounds };
        persist();
      }
      const reserved = ledgerFor(entry, heroId);
      if (entry.kind === "team" && plan) {
        const builders = reservingChampions(queueSession.queue, data?.teams ?? null);
        for (const id of keptByMates(ctx, entry, heroId, plan, place, builders)) reserved.add(id);
      }
      // ONE search per set setup per grant variant (the two stacks CROSS) —
      // a config with neither alternative makes exactly one call. Each
      // search's builds are tagged with both and the whole lot is ranked
      // together; the solver itself knows nothing of either stack.
      const setups = runnableSetups(settings);
      const variants = grantVariants(settings);
      // A setup that scores nothing is not searched at all: every build
      // would tie at 0.0, and the one the search kept used to land as the
      // row's answer — a finished row with a meaningless build on it. It
      // fails with its reason instead, the same refusal the Optimizer's Run
      // makes (`scoresNothing`). A TEAM MEMBER who scores nothing is not a
      // failure: she was left unconfigured to stay as she is,
      // so she keeps what she wears — that is her result, and
      // her claim on it — and her team-mates run around it (`keptByMates`).
      const scoreless = scoresNothing(settings);
      const searches = scoreless
        ? []
        : setups.flatMap(({ index: i, setup }) =>
            variants.map((variant, g) => ({ i, setup, variant, g })),
          );
      const multi = searches.length > 1;
      let merged: OptimizerRunResult | null = null;
      let stoppedConverged = false;
      // Read off the cancel when it lands — the intent is cleared before the
      // outcome is written, and asking the teams again then could read a
      // copy older than the one the settle used.
      let droppedBuiltAbove = false;
      let outcome: QueueState = "done";
      beginSubjectClock();
      try {
        for (const [nth, { i, setup, variant, g }] of searches.entries()) {
          // Which search the NEXT result belongs to — the page's interim
          // top-events tag their builds with it.
          queueSession.stackNext = { setup: i, grant: g };
          resetSearchTrack(
            heroId,
            multi
              ? {
                  what: [
                    setups.length > 1 ? setupLabel(i, ctx.t) : null,
                    variants.length > 1 ? grantVariantLabel(variant, ctx.t) : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  nth,
                  total: searches.length,
                }
              : null,
          );
          tick();
          const res = await api.optimizerRunAccount(
            ctx.accountId,
            heroId,
            solverSettings(
              {
                ...runWith,
                requiredSets: setup.requiredSets,
                excludedSets: setup.excludedSets,
                blessingId: variant.blessingId,
                relicId: variant.relicId,
                masteries: variant.masteries,
              },
              ctx.optimizerCfg(),
              ctx.data(),
              reserved,
            ),
          );
          if (queueSession.cancelIntent === "stop" || queueSession.cancelIntent === "builtAbove") {
            // Dropped, not finished: the subject queues again on resume.
            droppedBuiltAbove = queueSession.cancelIntent === "builtAbove";
            outcome = "waiting";
            break;
          }
          const builds: SolverBuild[] = res.outcome.builds.map((b) => ({
            ...b,
            setup: i,
            grant: g,
          }));
          merged = mergeRunResults(merged, res, builds);
          queueSession.stackBuilds = merged.outcome.builds;
          // How the subject's run ENDED — the last search's word stands. An
          // AUTO-finish settled this search and the loop takes the next; the
          // user's Finish (skip) stops the whole stack on the best so far.
          stoppedConverged = searchWatch.stoppedConverged;
          if (queueSession.cancelIntent === "skip") break;
        }
        if (outcome !== "waiting") {
          if (scoreless && entry.kind === "team") {
            keepWorn(ctx, entry, heroId);
          } else if (!merged || merged.outcome.builds.length === 0) {
            outcome = "failed";
            // Naming the holders is the whole value of this message: a
            // locked queue withholds gear until the user removes a row, and
            // "the pool ran dry" alone reads as a solver bug rather than as
            // something they can act on.
            const holders = reserved.size > 0 ? reserveHolderNames(ctx, entry) : [];
            queueSession.note = scoreless
              ? { key: "queueNote.nothingToScore", params: { champion: ctx.heroName(heroId) } }
              : holders.length > 0
                ? {
                    key: "queueNote.noBuildHeld",
                    params: { champion: ctx.heroName(heroId), holders: holders.join(", ") },
                  }
                : {
                    key: "queueNote.noBuildDry",
                    params: { champion: ctx.heroName(heroId) },
                  };
          } else {
            await afterRun(
              ctx,
              entry,
              heroId,
              team,
              plan,
              merged,
              settings,
              stoppedConverged,
              teamBounds,
            );
          }
        }
      } catch (e) {
        outcome = "failed";
        // Kept raw on purpose: the rail translates it as it renders (`noteParams`).
        // eslint-disable-next-line no-restricted-syntax -- see the line above
        queueSession.note = { key: "queueNote.runFailed", params: { error: String(e) } };
      }

      // Dropped because she became BUILT ABOVE mid-search (`settleBuiltAbove`
      // cancelled it): not a stop the user made, so nothing is recorded as
      // stopped, and a member keeps no state in an entry that no longer runs
      // her.
      const builtAbove = outcome === "waiting" && droppedBuiltAbove;
      if (outcome === "waiting" && !builtAbove) {
        // Dropped by a STOP: keep what the readout said at that moment, so
        // the rail can show where the queue stopped until it moves again.
        // The watcher is still live here (it ends with the loop), so its
        // clocks are the search's own; parked time is already excluded.
        const w = searchWatch;
        queueSession.stopped = {
          entryId: entry.id,
          heroId,
          elapsedMs:
            w.startMs == null
              ? null
              : Math.max(0, (w.pausedSince ?? Date.now()) - w.startMs - w.parkedMs),
          progress: w.progress,
          stage: w.stage,
          bestAt: w.bestAt,
        };
      }

      if (entry.kind === "team") {
        if (builtAbove) delete entry.members[String(heroId)];
        else entry.members[String(heroId)] = outcome === "waiting" ? "waiting" : outcome;
        if (outcome !== "waiting") {
          const builders = reservingChampions(queueSession.queue, ctx.data()?.teams ?? null);
          const pending = plan?.members.some((m) => {
            if (memberSitsOut(entry, m.heroId, builders)) return false;
            const s = entry.members[String(m.heroId)];
            return s == null || s === "waiting";
          });
          // A SOLO MEMBER RE-RUN IS NOT THE TEAM RUNNING,
          // so it records no history row. Every other member is
          // already done, so nothing is pending and the team would otherwise
          // settle a SECOND time — writing a row that claims the team ran
          // with one champion in it, beside the real row its full run left.
          // Her run is dropped rather than kept: the team's row already
          // describes the act, and `settleTeam` is the only reader of this
          // buffer.
          const soloMember = queueSession.solo?.entryId === entry.id;
          if (soloMember) {
            delete queueSession.teamRuns[entry.id];
            entry.state = teamSettledState(entry);
          } else if (!pending) settleTeam(ctx, entry);
          else entry.state = "waiting";
        } else entry.state = "waiting";
      } else {
        entry.state = outcome === "waiting" ? "waiting" : outcome;
      }
      queueSession.current = null;
      queueSession.cancelIntent = null;
      queueSession.stackBuilds = [];
      queueSession.stackNext = null;
      delete queueSession.queue.liveBounds;
      persist();
      tick();
      // A solo run is ONE subject: once she has finished (or a stop dropped
      // her), the loop is over — nothing else in the queue was asked for.
      // Matched on the subject, not merely on `solo` being set: a running
      // queue re-aimed mid-search lands the DROPPED search here first.
      const solo = queueSession.solo;
      if (solo && solo.entryId === entry.id && solo.heroId === heroId) break;
    }
  } finally {
    // The loop ended on its own: no search of its is left to adopt.
    delete queueSession.queue.liveBounds;
    queueSession.running = false;
    queueSession.pauseAfter = false;
    queueSession.solo = null;
    queueSession.current = null;
    queueSession.cancelIntent = null;
    queueSession.stackBuilds = [];
    queueSession.stackNext = null;
    watchEnded();
    persist();
    tick();
    adoptLater?.();
  }
}
