/**
 * Flatten: the loader step that gave a gear group `flat` and
 * `flatOrder`, against a checked-in queue of the old shape, and the rules the
 * flat order adds: the run crosses teams, a champion in several teams shows
 * once and builds from her highest place, dragging crosses team boundaries,
 * and going back restores team by team with the order remembered. Ids are
 * made up.
 *
 * Run: `npm run test:unit`.
 */
import {
  builderOf,
  decodeQueue,
  firstBuilderOf,
  flatRows,
  flatSlotKey,
  moveFlat,
  nextSubject,
  queueSession,
  requeueFrom,
  setFlat,
  type QueueCtx,
} from "./queue";
import type { AccountData, Teams } from "./model";
import fixture from "../../tests/fixtures/optimizer-queue-before-flatten.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`queue flatten: ${what}`);
};

const teams = {
  order: ["t1", "t2"],
  teams: {
    t1: { name: "One", plan: { members: [{ heroId: 1 }, { heroId: 2 }], reserveTop: 1 } },
    t2: { name: "Two", plan: { members: [{ heroId: 2 }, { heroId: 3 }], reserveTop: 1 } },
  },
} as unknown as Teams;
const data = { teams } as unknown as AccountData;
const ctx = {} as QueueCtx;

// --- the migration ---------------------------------------------------------
const old = decodeQueue(fixture, teams);
ok(old.flat.length === 0, "an old queue is not flat");
ok(Object.keys(old.flatOrder).length === 0, "and has no order to remember");
const again = decodeQueue(JSON.parse(JSON.stringify(old)), teams);
ok(JSON.stringify(again) === JSON.stringify(old), "the live shape reads back unchanged");
const junk = decodeQueue(
  { ...JSON.parse(JSON.stringify(fixture)), flat: ["g1", "gone", 3] },
  teams,
);
ok(junk.flat.join() === "g1", "a stored flat group the queue has is kept, others dropped");

const before = queueSession.queue;
const key = (heroId: number, entryId: string) => flatSlotKey({ entryId, heroId });
try {
  queueSession.queue = decodeQueue(JSON.parse(JSON.stringify(fixture)), teams);
  const q = () => queueSession.queue;
  const a = () => q().entries.find((e) => e.id === "a")!;
  const b = () => q().entries.find((e) => e.id === "b")!;

  // Team by team: a builds 2, b sits her out.
  ok(builderOf(b(), 2, q(), teams) === a(), "team by team the first team builds her");

  // --- flatten ----------------------------------------------------------------
  ok(setFlat("g1", true, teams), "a group flattens");
  const rows = flatRows(q(), "g1", teams);
  ok(rows.map((r) => r.slot.heroId).join() === "1,2,3", "each champion once, her highest place");
  ok(rows[1].hidden.length === 1 && rows[1].hidden[0].entryId === "b", "her copy is hidden");
  ok(builderOf(b(), 2, q(), teams) === a(), "the visible copy builds her");

  // Drag 3 (team b) above 1 (team a): the order crosses teams.
  ok(
    moveFlat("g1", { entryId: "b", heroId: 3 }, { entryId: "a", heroId: 1 }, teams),
    "a row moves across teams",
  );
  ok(
    flatRows(q(), "g1", teams)
      .map((r) => r.slot.heroId)
      .join() === "3,1,2",
    "3 now leads",
  );
  // b builds 3 and holds 2's hidden copy; her builder is still a.
  ok(firstBuilderOf(2, q(), teams) === a(), "her builder is read by key, not by who holds her");
  // The runner follows the flat order across entries.
  const order: string[] = [];
  for (let i = 0; i < 4; i++) {
    const next = nextSubject(ctx, data);
    if (!next) break;
    order.push(`${next.entry.id}:${next.heroId}`);
    if (next.entry.kind === "team") next.entry.members[String(next.heroId)] = "done";
  }
  ok(order.join() === "b:3,a:1,a:2", `the run crosses teams, 2 built once (${order.join()})`);

  // Moving 2 to the front moves her copies with her: she stays the builder.
  ok(
    moveFlat("g1", { entryId: "a", heroId: 2 }, { entryId: "b", heroId: 3 }, teams),
    "the builder moves up",
  );
  ok(builderOf(b(), 2, q(), teams) === a(), "still built by her visible copy");

  // --- back to team by team ---------------------------------------------------
  ok(setFlat("g1", false, teams), "and back");
  ok(q().flat.length === 0, "the group is not flat");
  ok(
    q()
      .flatOrder.g1.map((s) => s.heroId)
      .join()
      .startsWith("2"),
    "the flat order is remembered",
  );
  ok(builderOf(b(), 2, q(), teams) === a(), "team by team again, the first team builds her");
  ok(setFlat("g1", true, teams), "flatten again");
  ok(
    flatRows(q(), "g1", teams)
      .map((r) => key(r.slot.heroId, r.slot.entryId))
      .join() === `${key(2, "a")},${key(3, "b")},${key(1, "a")}`,
    "the remembered order comes back",
  );

  // --- "Run again from here" reached from a subject follows the flat order ----
  ok(setFlat("g1", false, teams), "back to team by team");
  q().entries.forEach((e) => {
    e.state = "done";
    if (e.kind === "team") {
      for (const m of teams.teams[e.teamId].plan!.members) {
        e.members[String(m.heroId)] = "done";
        e.outcomes[String(m.heroId)] = { score: 1, base: 1, builds: 1, finishedMs: 1, pieces: [] };
      }
    }
  });
  q().flatOrder.g1 = [
    { entryId: "b", heroId: 3 },
    { entryId: "a", heroId: 1 },
    { entryId: "a", heroId: 2 },
    { entryId: "b", heroId: 2 },
  ];
  ok(setFlat("g1", true, teams), "flat again, in a set order");
  const ranOf = (id: string) => {
    const e = q().entries.find((x) => x.id === id)!;
    return e.kind === "team" ? Object.keys(e.members).sort().join() : "";
  };
  requeueFrom("a", undefined, teams);
  ok(ranOf("a") === "", "a runs again whole");
  ok(ranOf("b") === "3", "3 ran before a's first slot and keeps her result");
  ok(a().state === "waiting", "a waits");
  // The entry whose champion leads: everything after her runs again too.
  requeueFrom("b", undefined, teams);
  ok(ranOf("b") === "", "b's own slots run again");
  ok(ranOf("a") === "", "and so does what follows her in the flat order");

  // --- a running group stays as it is ----------------------------------------
  queueSession.current = { entryId: "a", heroId: 1 };
  ok(!setFlat("g1", false, teams), "a running group does not unflatten");
  ok(
    !moveFlat("g1", { entryId: "a", heroId: 1 }, { entryId: "a", heroId: 2 }, teams),
    "nor reorder",
  );
  queueSession.current = null;
  ok(!setFlat("solo", true, teams), "Solo has no Flatten");
} finally {
  queueSession.queue = before;
  queueSession.current = null;
}
