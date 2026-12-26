/**
 * The gear saved before, owned by a queue entry (`OptimizerQueue.savedBefore`):
 * a team write that saves over a queued champion's saved gear keeps a copy of
 * it — the first time only — that copy survives a re-run, goes when the entry
 * leaves the queue, and the Results row's hide deletes it so the next
 * overwrite keeps a fresh one. Also the hidden current-gear row, and the
 * stored shape reading back. Ids are made up.
 *
 * Run: `npm run test:unit`.
 */
import {
  decodeQueue,
  dropSavedBefore,
  emptyQueue,
  hideWornRow,
  keepSavedBefore,
  queueSession,
  removeEntry,
  requeueEntry,
  savedBeforeOf,
  wornRowHidden,
  type QueueSingle,
} from "./queue";
import type { Teams } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`saved before: ${what}`);
};

const teams = (gear: Record<string, number>): Teams =>
  ({
    order: ["t1"],
    teams: { t1: { name: "One", plan: null, entries: { "7": { savedAt: 1, gear } } } },
  }) as unknown as Teams;
const single = (id: string, heroId: number): QueueSingle => ({
  id,
  kind: "single",
  state: "done",
  heroId,
  presetId: null,
  teamCopy: null,
  group: "gear",
  reserveTop: 1,
  outcome: null,
  skipped: false,
});

queueSession.accountId = null;
queueSession.queue = emptyQueue();

// Not queued: saving over her gear keeps nothing.
keepSavedBefore(teams({ "1": 1 }), teams({ "1": 2 }));
ok(savedBeforeOf("t1", 7) === null, "a champion outside the queue keeps no copy");

queueSession.queue.entries.push(single("a", 7));
// Saved over the same gear: nothing changed, nothing kept.
keepSavedBefore(teams({ "1": 1 }), teams({ "1": 1 }));
ok(savedBeforeOf("t1", 7) === null, "an unchanged save keeps no copy");
// Nothing saved before: nothing to keep.
keepSavedBefore(teams({}), teams({ "1": 1 }));
ok(savedBeforeOf("t1", 7) === null, "no saved gear, no copy");

// The first overwrite keeps the gear as it was, owned by her entry.
keepSavedBefore(teams({ "1": 1 }), teams({ "1": 2 }));
ok(savedBeforeOf("t1", 7)?.gear["1"] === 1, "the first overwrite keeps the gear before");
ok(savedBeforeOf("t1", 7)?.entryId === "a", "owned by her entry");
// A later one keeps the first copy.
keepSavedBefore(teams({ "1": 2 }), teams({ "1": 3 }));
ok(savedBeforeOf("t1", 7)?.gear["1"] === 1, "a later overwrite keeps the first copy");

// A re-run keeps it.
requeueEntry("a");
ok(savedBeforeOf("t1", 7)?.gear["1"] === 1, "a re-run keeps the copy");

// Hidden: deleted, and the next overwrite keeps a fresh one.
dropSavedBefore("t1", 7);
ok(savedBeforeOf("t1", 7) === null, "hiding the row deletes the copy");
keepSavedBefore(teams({ "1": 3 }), teams({ "1": 4 }));
ok(savedBeforeOf("t1", 7)?.gear["1"] === 3, "the next overwrite keeps a fresh copy");

// The stored shape reads back.
const back = decodeQueue(JSON.parse(JSON.stringify(queueSession.queue)));
ok(back.savedBefore.length === 1 && back.savedBefore[0]!.gear["1"] === 3, "it reads back");
ok(decodeQueue({ entries: [] }).savedBefore.length === 0, "a queue stored before has none");
ok(
  decodeQueue({
    entries: [],
    savedBefore: [{ entryId: "gone", teamId: "t1", heroId: 7, gear: {} }],
  }).savedBefore.length === 0,
  "a stored copy whose entry is gone is dropped",
);

// Her entry leaves the queue: the copy goes with it.
removeEntry("a");
ok(savedBeforeOf("t1", 7) === null, "removing the entry drops the copy");

// The current-gear row: hidden while she wears exactly those pieces.
hideWornRow(7, [3, 1, 2]);
ok(wornRowHidden(7, [1, 2, 3]), "hidden while she wears the same pieces");
ok(!wornRowHidden(7, [1, 2, 4]), "back once her gear changes");
ok(!wornRowHidden(7, [1, 2]), "back once a piece comes off");
ok(!wornRowHidden(8, [1, 2, 3]), "another champion's row stays");
ok(
  decodeQueue(JSON.parse(JSON.stringify(queueSession.queue))).wornHidden["7"]?.length === 3,
  "kept",
);
