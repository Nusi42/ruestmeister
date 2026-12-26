/**
 * The run queue's loader step for frozen setups, against a checked-in queue of
 * the old shape: every single that froze a copy of her setup under
 * `settings` reads back as following her own setup, and nothing else moves.
 * A team's copy of her, stored under the live key `teamCopy`, stays.
 *
 * Run: `npm run test:unit`.
 */
import { decodeQueue, equipPiecesOf, queueSession } from "./queue";
import { defaultSettings, scoresNothing } from "./model";
import fixture from "../../tests/fixtures/optimizer-queue-frozen-defaults.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`queue: ${what}`);
};

ok(scoresNothing(defaultSettings()), "the factory defaults score nothing");

const single = (q: ReturnType<typeof decodeQueue>, id: string) => {
  const e = q.entries.find((x) => x.id === id);
  if (!e || e.kind !== "single") throw new Error(`queue: row ${id} missing`);
  return e;
};

const old = decodeQueue(fixture);

// Frozen defaults: her own setup from now on, with its result, reserve and
// hold left exactly as they were.
const a = single(old, "a");
ok(a.teamCopy === null, "a row frozen on the defaults follows her own setup");
ok(a.state === "done" && a.outcome?.builds === 1, "its result stays");
ok(old.reserved["a"]?.length === 3 && old.held["a"]?.length === 1, "its gear stays held");

// A frozen copy that scores is just as likely an outdated copy of her own
// setup — and nothing on the row says otherwise — so it goes too.
ok(single(old, "b").teamCopy === null, "an older scoring copy follows her own setup");

// Already by reference: unchanged.
ok(single(old, "c").teamCopy === null, "a row cued by reference stays so");

// The LIVE shape: a team's copy of her survives a read, so the migration
// runs once and never strips a copy made after it.
const live = decodeQueue({
  entries: [
    {
      ...fixture.entries[1],
      settings: undefined,
      teamCopy: fixture.entries[1].settings,
    },
  ],
});
const kept = single(live, "b");
ok(kept.teamCopy !== null && kept.teamCopy.damage.priority === 100, "a team copy stays frozen");

// A row's Equip puts on the first build it HOLDS, in the run's ranked order —
// a hold chosen by hand outranks the run's top build; with no hold, the top
// build is what goes on. Ids are made up.
// The session is the module's own global: borrowed for the block, and put
// back after it, so no later test file inherits this made-up queue.
const before = queueSession.queue;
try {
  const outcome = { score: 2, base: 1, builds: 3, finishedMs: 1760000000000, pieces: [1, 2] };
  queueSession.queue = decodeQueue({
    entries: [
      {
        id: "h",
        kind: "single",
        state: "done",
        heroId: 7,
        presetId: null,
        teamCopy: null,
        reserves: true,
        reserveTop: 1,
        outcome,
        skipped: false,
      },
    ],
    reserved: {},
    held: {},
  });
  const e = single(queueSession.queue, "h");
  const ranked = [{ piece_ids: [1, 2] }, { piece_ids: [3, 4] }, { piece_ids: [5, 6] }];
  ok(equipPiecesOf(e, 7, ranked).join() === "1,2", "nothing held: the top build");
  queueSession.queue.held["h"] = [
    [6, 5],
    [4, 3],
  ];
  ok(equipPiecesOf(e, 7, ranked).join() === "3,4", "held by hand: the first held, in ranked order");
  ok(equipPiecesOf(e, 7).join() === "6,5", "a held build the run no longer lists still wins");
  e.outcome = null;
  ok(equipPiecesOf(e, 7, ranked).length === 0, "no result yet: nothing to put on");
} finally {
  queueSession.queue = before;
}
