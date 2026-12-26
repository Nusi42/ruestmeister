/**
 * "Run again from here" on a team MEMBER: she, the members after her in her
 * team's plan, and every entry below run again; what is above keeps its
 * result and its holds. `rerunScope` names who runs and who keeps a build,
 * from the same selections the reset uses. Ids are made up.
 *
 * Run: `npm run test:unit`.
 */
import { decodeQueue, queueSession, requeueMemberFrom, rerunScope, type QueueEntry } from "./queue";
import type { Teams } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`queue rerun member: ${what}`);
};

/** "front" fields 1, 2, 3; "back" fields 4, 5. */
const teams = {
  order: ["front", "back"],
  teams: {
    front: {
      name: "Front",
      plan: { members: [{ heroId: 1 }, { heroId: 2 }, { heroId: 3 }], reserveTop: 1 },
    },
    back: { name: "Back", plan: { members: [{ heroId: 4 }, { heroId: 5 }], reserveTop: 1 } },
  },
} as unknown as Teams;

const outcome = (pieces: number[]) => ({
  score: 2,
  base: 1,
  builds: 1,
  finishedMs: 1760000000000,
  pieces,
});
const teamRow = (id: string, teamId: string, members: number[], skipped: number[] = []) => ({
  id,
  kind: "team",
  state: "done",
  teamId,
  reserves: true,
  members: Object.fromEntries(members.map((h) => [String(h), "done"])),
  outcomes: Object.fromEntries(members.map((h) => [String(h), outcome([h * 10])])),
  skippedMembers: skipped,
  skipped: false,
});
const single = {
  id: "s",
  kind: "single",
  state: "done",
  heroId: 6,
  presetId: null,
  settings: null,
  reserves: false,
  reserveTop: 0,
  outcome: outcome([60]),
  skipped: false,
};

const fresh = (skipped: number[] = []) => {
  queueSession.queue = decodeQueue(
    {
      entries: [teamRow("f", "front", [1, 2, 3], skipped), teamRow("b", "back", [4, 5]), single],
      reserved: { "f:1": [10], "f:2": [20], "f:3": [30], "b:4": [40], "b:5": [50], s: [60] },
      held: {},
    },
    teams,
  );
  return queueSession.queue;
};
const key = (s: { entryId: string; heroId: number }) => `${s.entryId}:${s.heroId}`;

// The scope: the middle member, her later team-mate and every entry below run;
// the member above her keeps her build.
fresh();
const from = rerunScope("f", 2, "from", teams);
ok(
  from.runs.map(key).join() === "f:2,f:3,b:4,b:5",
  "from here: her, later members, entries below in her group",
);
ok(from.keeps.map(key).join() === "f:1", "from here: only the member above keeps a build");
ok(from.heldPieces === 1, "the kept build's pieces are counted");

const alone = rerunScope("f", 2, "alone", teams);
ok(alone.runs.map(key).join() === "f:2", "only this one: just her");
// The Solo single holds nothing and is another group, so four rows keep a build.
ok(alone.keeps.length === 4 && alone.heldPieces === 4, "only this one: everyone holding keeps");

// A set-aside member after her is frozen, not collateral.
fresh([3]);
const aside = rerunScope("f", 1, "from", teams);
ok(!aside.runs.some((s) => key(s) === "f:3"), "a set-aside member does not run");
ok(
  aside.keeps.some((s) => key(s) === "f:3"),
  "she keeps what she holds",
);

// The reset: earlier members and entries keep result and holds, the rest go.
const q = fresh();
const reset = requeueMemberFrom("f", 2, teams);
const f = q.entries.find((e) => e.id === "f") as Extract<QueueEntry, { kind: "team" }>;
const b = q.entries.find((e) => e.id === "b") as Extract<QueueEntry, { kind: "team" }>;
const s = q.entries.find((e) => e.id === "s") as Extract<QueueEntry, { kind: "single" }>;
ok(reset.length === 4, "four subjects reset");
ok(f.state === "waiting" && f.members["1"] === "done", "her team waits; the member above is done");
ok(f.outcomes["1"] != null && f.outcomes["2"] == null && f.outcomes["3"] == null, "results");
ok(q.reserved["f:1"] != null && q.reserved["f:2"] == null && q.reserved["f:3"] == null, "holds");
ok(b.state === "waiting" && Object.keys(b.members).length === 0, "the team below is reset whole");
ok(q.reserved["b:4"] == null && q.reserved["b:5"] == null, "its holds are released");
// The Solo single is in another group: nothing there was chosen around her.
ok(s.state === "done" && s.outcome !== null, "the Solo single stays");
