/**
 * The run queue's loader step for Solo and gear groups, against a
 * checked-in queue of the old shape: every reserving entry reads back in the
 * Gear group in its order, every free entry in Solo, and the live shape it
 * hands out reads back unchanged. Also the rules the groups add: nothing is
 * kept between groups, Solo keeps and honors nothing, a champion may be in
 * several groups, an entry moves between groups. Ids are made up.
 *
 * Run: `npm run test:unit`.
 */
import {
  builderOf,
  canCue,
  clearGroup,
  cueTeam,
  defaultGroupFor,
  decodeQueue,
  entriesOf,
  entryChampions,
  FIRST_GEAR_GROUP,
  groupName,
  holdsAgainst,
  moveEntry,
  queuePlanOf,
  queueSession,
  removeGroup,
  rerunScope,
  SOLO,
  type QueueEntry,
} from "./queue";
import type { Teams } from "./model";
import fixture from "../../tests/fixtures/optimizer-queue-before-groups.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`queue groups: ${what}`);
};

const teams = {
  order: ["t1", "t2"],
  teams: {
    t1: { name: "One", plan: { members: [{ heroId: 1 }, { heroId: 2 }], reserveTop: 1 } },
    t2: { name: "Two", plan: { members: [{ heroId: 2 }, { heroId: 3 }], reserveTop: 1 } },
  },
} as unknown as Teams;

const t = ((key: string, params?: Record<string, unknown>) =>
  key + (params ? JSON.stringify(params) : "")) as never;

const noSave = () => {
  throw new Error("queue groups: a team with a plan is never written back");
};

// --- the migration ---------------------------------------------------------
const old = decodeQueue(fixture, teams);
ok(old.groups.join() === FIRST_GEAR_GROUP, "one gear group, the Gear group");
ok(old.entries.map((e) => e.id).join() === "b,d,a,c", "Solo first, then the Gear group");
ok(
  old.entries.map((e) => e.group).join() ===
    `${SOLO},${SOLO},${FIRST_GEAR_GROUP},${FIRST_GEAR_GROUP}`,
  "free entries read back in Solo, reserving ones in the Gear group",
);
ok(
  entriesOf(old, FIRST_GEAR_GROUP)
    .map((e) => e.id)
    .join() === "a,c",
  "the Gear group keeps its order",
);
ok(old.reserved["a:1"]?.join() === "10" && old.held["a:2"]?.length === 1, "what they hold stays");
ok(!("reserves" in old.entries[0]), "the old flag is gone from the live shape");

// Written back and read again, nothing moves: the loader has nothing to do.
const again = decodeQueue(JSON.parse(JSON.stringify(old)), teams);
ok(JSON.stringify(again) === JSON.stringify(old), "the live shape reads back unchanged");

// Never a queue without a gear group.
ok(decodeQueue({ entries: [] }).groups.length === 1, "an empty doc still has a gear group");
ok(decodeQueue(null).groups.length === 1, "so has no doc at all");

// --- names -------------------------------------------------------------
ok(groupName(old, SOLO, t) === "queue.groupSolo", "Solo is named Solo");
ok(groupName(old, FIRST_GEAR_GROUP, t) === "queue.groupGear", "one gear group is the Gear group");
const two = decodeQueue({ ...JSON.parse(JSON.stringify(fixture)), groups: ["g1", "g2"] }, teams);
ok(
  groupName(two, "g2", t) === 'queue.groupN{"n":2}',
  "from the second on a gear group is named by its place",
);

// --- groups never hold against each other ----------------------------------
const row = (id: string, teamId: string, group: string): QueueEntry => ({
  id,
  kind: "team",
  state: "done",
  teamId,
  members: { "1": "done", "2": "done", "3": "done" },
  skippedMembers: [],
  skipped: false,
  group,
  outcomes: {},
});
const q2 = decodeQueue({ groups: ["g1", "g2"], entries: [] }, teams);
q2.entries.push(
  row("x", "t1", "g1"),
  row("y", "t2", "g2"),
  row("z", "t2", "g1"),
  row("s", "t2", SOLO),
);
const [x, y, z, s] = ["x", "y", "z", "s"].map((id) => q2.entries.find((e) => e.id === id)!);
ok(builderOf(y, 2, q2, teams) === null, "champion 2 is built in each group: g2 has no earlier one");
ok(builderOf(z, 2, q2, teams) === x, "inside one group the first entry builds her");
ok(builderOf(s, 2, q2, teams) === null, "Solo is never built above");
ok(!holdsAgainst(x, y) && !holdsAgainst(y, x), "two gear groups hold nothing against each other");
ok(holdsAgainst(x, z), "one gear group holds against itself");
ok(!holdsAgainst(x, s) && !holdsAgainst(s, x), "Solo holds nothing and honors nothing");
ok(holdsAgainst(s, s), "a Solo team's members still never share a piece");
ok(
  canCue({ kind: "single", heroId: 2 }, q2, teams, "g2")?.by === y,
  "a single is refused where one holds her",
);
ok(canCue({ kind: "single", heroId: 2 }, q2, teams, SOLO) === null, "Solo never refuses");
ok(
  canCue({ kind: "single", heroId: 1 }, q2, teams, "g2") === null,
  "another group's champion is no clash",
);

// --- moving between groups ---------------------------------------------------
const before = queueSession.queue;
try {
  queueSession.queue = decodeQueue(JSON.parse(JSON.stringify(fixture)), teams);
  // A finished gear group team into Solo: it keeps its result, releases its holds.
  ok(moveEntry("a", 0, teams, SOLO), "a team moves into Solo");
  let live = queueSession.queue;
  const a = live.entries.find((e) => e.id === "a")!;
  ok(a.group === SOLO && a.state === "done", "it keeps its result there");
  ok(live.reserved["a:1"] == null && live.held["a:1"] == null, "and releases what it held");
  ok(
    live.entries.slice(0, 3).every((e) => e.group === SOLO),
    "the list stays in group order",
  );
  // And into another gear group: back to waiting.
  live.groups.push("g2");
  ok(moveEntry("a", live.entries.length, teams, "g2"), "and into another gear group");
  live = queueSession.queue;
  const a2 = live.entries.find((e) => e.id === "a")!;
  ok(
    a2.group === "g2" &&
      a2.state === "waiting" &&
      a2.kind === "team" &&
      Object.keys(a2.members).length === 0,
    "where it waits to run",
  );
  // A single another entry of the group contains is refused and stays put.
  const clash = decodeQueue({ groups: ["g1"], entries: [] }, teams);
  clash.entries.push(row("m", "t1", "g1"), {
    id: "n",
    kind: "single",
    state: "waiting",
    heroId: 1,
    presetId: null,
    teamCopy: null,
    group: SOLO,
    reserveTop: 0,
    outcome: null,
    skipped: false,
  });
  queueSession.queue = clash;
  ok(!moveEntry("n", 0, teams, "g1"), "a single another entry holds is refused");
  ok(clash.entries.find((e) => e.id === "n")!.group === SOLO, "and stays where it was");
} finally {
  queueSession.queue = before;
}

// --- where a subject goes by default ------------------
{
  const before = queueSession.queue;
  try {
    queueSession.queue = decodeQueue({ groups: ["g1", "g2", "g3"], entries: [] }, teams);
    ok(
      defaultGroupFor({ kind: "team", teamId: "t1" }) === "g3",
      "a team goes into the LAST gear group",
    );
    ok(defaultGroupFor({ kind: "single", heroId: 1 }) === SOLO, "a champion alone goes into Solo");
    cueTeam("t1", { group: "g3", t, teams, saveTeams: noSave });
    ok(
      entriesOf(queueSession.queue, "g3").map((e) => e.id).length === 1,
      "the team joins that group",
    );
    cueTeam("t2", { group: "g3", t, teams, saveTeams: noSave });
    const ids = entriesOf(queueSession.queue, "g3").map((e) => (e.kind === "team" ? e.teamId : ""));
    ok(ids.join() === "t1,t2", "and a later one is appended at its end");
    // The only gear group is cleared, never removed.
    const solo = decodeQueue({ groups: ["g1"], entries: [] }, teams);
    queueSession.queue = solo;
    cueTeam("t1", { group: "g1", t, teams, saveTeams: noSave });
    clearGroup("g1");
    removeGroup("g1");
    ok(
      queueSession.queue.groups.join() === "g1" && queueSession.queue.entries.length === 0,
      "clearing the only gear group empties it and the group stays",
    );
  } finally {
    queueSession.queue = before;
  }
}

// --- a team with no stored plan (made on the Teams page) -------------------
{
  const before = queueSession.queue;
  try {
    const bare = {
      order: ["t3"],
      teams: { t3: { name: "Three", plan: null, order: [4, 5], entries: {} } },
    } as unknown as Teams;
    queueSession.queue = decodeQueue({ groups: ["g1"], entries: [] }, bare);
    let written: Teams | null = null;
    ok(
      cueTeam("t3", {
        group: "g1",
        t,
        teams: bare,
        saveTeams: (next) => {
          written = next;
        },
      }),
      "a team with no plan is queued",
    );
    const stored = (written as Teams | null)?.teams.t3.plan;
    ok(
      stored?.members.map((m) => m.heroId).join() === "4,5",
      "its seeded plan is written back, members in field order",
    );
    // Before that save lands (or after the plan was reset) the queue still
    // reads her members, not nobody.
    const entry = queueSession.queue.entries[0];
    ok(entryChampions(entry, bare).join() === "4,5", "the queue reads the seeded members");
    const seeded = queuePlanOf(bare.teams.t3);
    ok(
      seeded != null && queuePlanOf(bare.teams.t3) === seeded,
      "one seeded plan per stored team, so a memo on it holds",
    );
    // A locked team keeps its optimizer setup: queued, never written.
    const locked = {
      order: ["t4"],
      teams: { t4: { name: "Four", plan: null, order: [6, 7], entries: {}, locked: true } },
    } as unknown as Teams;
    ok(
      cueTeam("t4", { group: "g1", t, teams: locked, saveTeams: noSave }),
      "a locked team with no plan is queued without a write",
    );
  } finally {
    queueSession.queue = before;
  }
}

// --- a draft's rerun scope is read as if it were kept (hover says what WILL happen)
{
  const before = queueSession.queue;
  try {
    const q = decodeQueue(
      {
        groups: ["g1"],
        entries: [
          {
            id: "a",
            kind: "team",
            state: "done",
            teamId: "t1",
            group: "g1",
            members: { "1": "done", "2": "done" },
            skippedMembers: [],
            skipped: false,
            outcomes: {},
          },
        ],
        reserved: { "a:1": [10], "a:2": [11] },
        held: {},
      },
      teams,
    );
    queueSession.queue = q;
    const draft = {
      id: "draft:t2",
      kind: "team",
      state: "waiting",
      teamId: "t2",
      members: {},
      skippedMembers: [],
      skipped: false,
      group: "g1",
      outcomes: {},
    } as unknown as QueueEntry;
    const none = rerunScope(draft.id, null, "from", teams);
    ok(none.runs.length === 0 && none.keeps.length === 0, "not in the queue: no scope");
    const s = rerunScope(draft.id, null, "from", teams, draft);
    // Champion 2 is built above by entry a; only 3 runs. Both builds of a stay.
    ok(
      s.runs.map((r) => `${r.entryId}:${r.heroId}`).join() === "draft:t2:3",
      "runs only who it builds",
    );
    ok(
      s.keeps
        .map((r) => r.heroId)
        .sort((a, b) => a - b)
        .join() === "1,2" && s.heldPieces === 2,
      "a's builds stay",
    );
    ok(queueSession.queue.entries.length === 1, "the real queue is untouched");
  } finally {
    queueSession.queue = before;
  }
}
