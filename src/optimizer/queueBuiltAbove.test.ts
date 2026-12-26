/**
 * One champion in several queue entries (docs/optimizer-queue.md): free
 * entries share her freely, reserving ones by order — the first builds her,
 * and in every later one she is built above and holds nothing. Nothing is
 * demoted or dropped, on read or on a move. Ids are made up.
 *
 * Run: `npm run test:unit`.
 */
import {
  builderOf,
  builtAboveChampions,
  canCue,
  decodeQueue,
  emptyQueue,
  equipPiecesOf,
  FIRST_GEAR_GROUP,
  groupEquipTargets,
  holdsAgainst,
  moveEntry,
  newSingleEntry,
  newTeamEntry,
  reservesGear,
  queueSession,
  setAllMembersSkipped,
  SOLO,
  setHeldBuild,
  setSkipped,
} from "./queue";
import type { AccountData, Teams } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`queue built above: ${what}`);
};

/** Two teams sharing champion 2: "front" fields 1 and 2, "back" 2 and 3. */
const teams = {
  order: ["front", "back"],
  teams: {
    front: { name: "Front", plan: { members: [{ heroId: 1 }, { heroId: 2 }], reserveTop: 1 } },
    back: { name: "Back", plan: { members: [{ heroId: 2 }, { heroId: 3 }], reserveTop: 1 } },
  },
} as unknown as Teams;

const outcome = (pieces: number[]) => ({
  score: 2,
  base: 1,
  builds: 1,
  finishedMs: 1760000000000,
  pieces,
});

const teamRow = (id: string, teamId: string, reserves: boolean, members: number[]) => ({
  id,
  kind: "team",
  state: "done",
  teamId,
  reserves,
  members: Object.fromEntries(members.map((h) => [String(h), "done"])),
  outcomes: Object.fromEntries(members.map((h) => [String(h), outcome([h * 10])])),
  skippedMembers: [],
  skipped: false,
});

// A stored queue where BOTH reserving teams ran champion 2 — the shape any
// queue written before this rule can hold.
const stored = {
  entries: [teamRow("f", "front", true, [1, 2]), teamRow("b", "back", true, [2, 3])],
  reserved: { "f:1": [10], "f:2": [20], "b:2": [21], "b:3": [30] },
  held: { "f:1": [[10]], "f:2": [[20]], "b:2": [[21]], "b:3": [[30]] },
};

const q = decodeQueue(stored, teams);
const f = q.entries.find((e) => e.id === "f")!;
const b = q.entries.find((e) => e.id === "b")!;

ok(
  q.entries.length === 2 && reservesGear(f) && reservesGear(b),
  "nothing demoted or dropped on read",
);
ok(builderOf(b, 2, q, teams) === f, "the earlier entry builds the shared champion");
ok(builderOf(f, 2, q, teams) === null, "the builder is not built above itself");
ok(builtAboveChampions(b, q, teams).join() === "2", "only the shared champion is built above");
ok(q.reserved["b:2"] == null && q.held["b:2"] == null, "the later entry holds nothing for her");
ok(b.kind === "team" && b.outcomes["2"] == null && b.members["2"] == null, "nor keeps her result");
ok(q.reserved["b:3"]?.join() === "30", "its other member keeps what it holds");
ok(q.reserved["f:2"]?.join() === "20", "the builder keeps hers");

// A Solo entry honours nothing, so it runs everyone it has.
const free = decodeQueue({ entries: [...stored.entries, teamRow("x", "front", false, [])] }, teams);
const x = free.entries.find((e) => e.id === "x")!;
ok(builtAboveChampions(x, free, teams).length === 0, "a Solo entry is never built above");

// Admission: only a reserving single is refused, by the entry that builds her.
const gear = FIRST_GEAR_GROUP;
ok(canCue({ kind: "single", heroId: 2 }, q, teams, gear)?.by === f, "a single is refused");
ok(canCue({ kind: "single", heroId: 2 }, q, teams, SOLO) === null, "Solo is never refused");
ok(canCue({ kind: "team", teamId: "back" }, q, teams, gear) === null, "a team never is");
ok(canCue({ kind: "single", heroId: 4 }, q, teams, gear) === null, "a new champion is not");

// Order decides: moving "back" above "front" makes it the builder, and what
// "front" held for her goes in the same edit.
const before = queueSession.queue;
try {
  queueSession.queue = decodeQueue(stored, teams);
  moveEntry("b", 0, teams);
  const live = queueSession.queue;
  const nf = live.entries.find((e) => e.id === "f")!;
  const nb = live.entries.find((e) => e.id === "b")!;
  ok(live.entries[0] === nb, "the move lands");
  ok(builderOf(nf, 2, live, teams) === nb, "the moved entry builds her now");
  ok(live.reserved["f:2"] == null && live.held["f:2"] == null, "the old builder lets her go");
  ok(nf.kind === "team" && nf.outcomes["2"] == null, "and drops her result there");
  ok(live.reserved["f:1"]?.join() === "10", "its other member is untouched");

  // Moving the builder to Solo hands her back to the other entry.
  ok(moveEntry("b", 0, teams, SOLO), "a team may go to Solo");
  ok(builderOf(nf, 2, live, teams) === null, "the remaining reserving entry builds her again");
} finally {
  queueSession.queue = before;
}

// A member who does not search in this run still has a build in the team:
// built above, her builder's; set aside with nothing
// held, what she wears.
// Champion 3 wears pieces 31 and 32.
const wearing = {
  pieces: [
    { id: 31, owner: 3 },
    { id: 32, owner: 3 },
    { id: 99, owner: null },
  ],
} as unknown as AccountData;

try {
  queueSession.queue = decodeQueue(stored, teams);
  const live = queueSession.queue;
  const nb = live.entries.find((e) => e.id === "b")!;
  ok(equipPiecesOf(nb, 2, [], teams).join() === "20", "built above equips her builder's build");
  ok(equipPiecesOf(nb, 2, []).length === 0, "without the teams there is no builder to read");

  // She has not run yet: nothing of hers is held, reserved or decided.
  if (nb.kind === "team") delete nb.members["3"];
  delete live.reserved["b:3"];
  delete live.held["b:3"];
  setAllMembersSkipped("b", [3], true, wearing);
  ok(live.reserved["b:3"]?.join() === "31,32", "set aside with nothing held keeps what she wears");
  setAllMembersSkipped("b", [3], false, wearing);
  ok(live.reserved["b:3"] == null, "ticked back in, she claims nothing until she runs");
} finally {
  queueSession.queue = before;
}

// Unticking means one thing, whatever is unticked: a
// whole team sets aside each member, and one who never ran keeps what she
// wears; the member built above claims nothing, her builder holds her build.
try {
  queueSession.queue = decodeQueue(stored, teams);
  const live = queueSession.queue;
  const nb = live.entries.find((e) => e.id === "b")!;
  if (nb.kind === "team") delete nb.members["3"];
  delete live.reserved["b:3"];
  delete live.held["b:3"];
  setSkipped("b", true, wearing);
  ok(live.reserved["b:3"]?.join() === "31,32", "a whole team set aside: she keeps what she wears");
  ok(live.reserved["b:2"] == null, "the member built above claims nothing of her own");
  setSkipped("b", false, wearing);
  ok(live.reserved["b:3"] == null, "ticked back in, the team claims nothing for her");

  // A reserving single, never run, nothing held.
  live.entries.push({
    id: "s",
    kind: "single",
    state: "waiting",
    heroId: 3,
    presetId: null,
    teamCopy: null,
    group: FIRST_GEAR_GROUP,
    reserveTop: 1,
    outcome: null,
    skipped: false,
  });
  setSkipped("s", true, wearing);
  ok(live.reserved["s"]?.join() === "31,32", "a single set aside keeps what she wears");
} finally {
  queueSession.queue = before;
}

// A FINISHED member with nothing held: unticked, she
// claims what she wears; ticked back in, that claim goes — it was never her
// result. A result stored with no hold (a queue from before holds were kept) is
// not a claim, and a tick leaves it alone.
try {
  queueSession.queue = decodeQueue(stored, teams);
  const live = queueSession.queue;
  delete live.reserved["b:3"];
  delete live.held["b:3"];
  setAllMembersSkipped("b", [3], true, wearing);
  ok(live.reserved["b:3"]?.join() === "31,32", "a finished member set aside claims what she wears");
  ok(live.wornClaims.includes("b:3"), "and the row is marked as a claim");
  setAllMembersSkipped("b", [3], false, wearing);
  ok(live.reserved["b:3"] == null, "ticked back in, the claim goes although she has run");
  ok(!live.wornClaims.includes("b:3"), "and so does its mark");

  live.reserved["b:3"] = [30];
  setAllMembersSkipped("b", [3], true, wearing);
  setAllMembersSkipped("b", [3], false, wearing);
  ok(live.reserved["b:3"]?.join() === "30", "a result with no hold is left alone by a tick");

  const reread = decodeQueue({ ...stored, wornClaims: ["b:3", "gone:1", 7] }, teams);
  ok(reread.wornClaims.join() === "b:3", "only marks on a live reserving row survive a read");
  ok(decodeQueue(stored, teams).wornClaims.length === 0, "a queue from before reads with none");
} finally {
  queueSession.queue = before;
}

// A whole SINGLE built above claims nothing when set aside: her builder
// above holds her build, and a claim on what she wears from the row below
// would bar that builder from her own gear. Champion 2 wears 21 and 22.
const wearsTwo = (on: Teams) =>
  ({
    teams: on,
    pieces: [
      { id: 21, owner: 2 },
      { id: 22, owner: 2 },
    ],
  }) as unknown as AccountData;
try {
  queueSession.queue = emptyQueue();
  const live = queueSession.queue;
  live.entries.push(newTeamEntry("f", "front", FIRST_GEAR_GROUP));
  live.entries.push(newSingleEntry("s", 2, FIRST_GEAR_GROUP));
  setSkipped("s", true, wearsTwo(teams));
  ok(live.reserved["s"] == null, "a single built above, set aside, claims nothing");
  ok(!live.wornClaims.includes("s"), "and is not marked as a claim");
} finally {
  queueSession.queue = before;
}

// Teams run once, the queue cleared, then cued again unticked, with a third
// team fielding the same champion below them: A [1, 2] and B [2, 3] set
// aside, C [2, 4] ticked. A builds champion 2; set aside and never run here,
// it keeps what she wears, and C's other members search around it.
const abc = {
  order: ["a", "b", "c"],
  teams: {
    a: { name: "A", plan: { members: [{ heroId: 1 }, { heroId: 2 }], reserveTop: 1 } },
    b: { name: "B", plan: { members: [{ heroId: 2 }, { heroId: 3 }], reserveTop: 1 } },
    c: { name: "C", plan: { members: [{ heroId: 2 }, { heroId: 4 }], reserveTop: 1 } },
  },
} as unknown as Teams;
try {
  queueSession.queue = emptyQueue();
  const live = queueSession.queue;
  for (const id of ["a", "b", "c"]) live.entries.push(newTeamEntry(id, id, FIRST_GEAR_GROUP));
  const [ea, eb, ec] = live.entries;
  setSkipped("a", true, wearsTwo(abc));
  setSkipped("b", true, wearsTwo(abc));
  ok(builderOf(ec, 2, live, abc) === ea, "the unticked top team builds her");
  ok(live.reserved["a:2"]?.join() === "21,22", "it keeps what she wears");
  ok(live.reserved["b:2"] == null, "the team between claims nothing for her");
  ok(holdsAgainst(ea, ec), "and the claim binds the ticked team below");
  ok(equipPiecesOf(ec, 2, [], abc).length === 0, "nothing new to put on: she wears it");

  // A build kept for her on her Results screen goes to her builder; set
  // aside, the builder's hold is her build without a run in this queue.
  setHeldBuild("a", [50, 51], 2);
  ok(live.reserved["a:2"]?.join() === "50,51", "the kept build is the claim");
  ok(equipPiecesOf(ea, 2, [], abc).join() === "50,51", "the builder equips the kept build");
  ok(equipPiecesOf(ec, 2, [], abc).join() === "50,51", "and so does the team below");
  ok(equipPiecesOf(eb, 2, [], abc).join() === "50,51", "and the unticked team between");

  // Ticked back in, the hold waits for her run: nothing to put on yet.
  setSkipped("a", false, wearsTwo(abc));
  ok(equipPiecesOf(ea, 2, [], abc).length === 0, "a waiting builder's hold is no result");
} finally {
  queueSession.queue = before;
}

// EQUIP ALL: the group's entries in run order, a champion once — her first
// entry answers, as it built her. The running entry is left out.
{
  const before = queueSession.queue;
  try {
    queueSession.queue = decodeQueue(stored, teams);
    const live = queueSession.queue;
    const all = groupEquipTargets(live, FIRST_GEAR_GROUP, teams, () => undefined, null);
    ok(
      all.map((x) => `${x.heroId}:${x.pieceIds.join()}`).join(" ") === "1:10 2:20 3:30",
      "Equip all names each champion once, the builder's build",
    );
    const skipped = groupEquipTargets(live, FIRST_GEAR_GROUP, teams, () => undefined, "f");
    ok(
      skipped.map((x) => x.heroId).join() === "2,3",
      "the running entry is left out, and the next one answers",
    );
  } finally {
    queueSession.queue = before;
  }
}
