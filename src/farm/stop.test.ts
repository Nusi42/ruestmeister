/**
 * Stop rules (`docs/farm-spec.md`, "Stop rules"). Made-up event ids.
 *
 * Run: `npm run test:unit`.
 */
import type { StopRule } from "./model";
import {
  firstMet,
  noPointsNext,
  oneBattleEnds,
  progress,
  ZERO_COUNTERS,
  type EventNow,
  type StopCounters,
} from "./stop";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/stop: ${what}`);
};

const zero: StopCounters = {
  ...ZERO_COUNTERS,
  stillLeveling: 1,
  silverGained: null,
  potionsGained: null,
};
const event = (points: number, ended = false): EventNow => ({
  id: 7,
  ended,
  points,
  milestones: [
    { id: 1, points: 250 },
    { id: 2, points: 1000 },
  ],
});
const onEvent: StopRule = { kind: "eventPoints", eventId: 7, milestone: 2 };
const battles: StopRule = { kind: "battles", count: 10 };

ok(firstMet([onEvent, battles], zero, [event(999)]) === null, "nothing met");
ok(firstMet([onEvent, battles], zero, [event(1000)])?.why === "met", "milestone reached");
const both = firstMet([battles, onEvent], { ...zero, battles: 10 }, [event(1000)]);
ok(both?.rule === battles, "the first rule in order wins");
ok(firstMet([onEvent], zero, [event(0, true)])?.why === "ended", "an ended event counts as met");
ok(firstMet([onEvent], zero, [])?.why === "ended", "a gone event counts as met");
ok(
  firstMet([{ ...onEvent, milestone: 9 }], zero, [event(5000)]) === null,
  "an unknown milestone is never met",
);

ok(firstMet([{ kind: "goalsMet" }], zero, []) === null, "no goals: goalsMet stays off");
ok(
  firstMet([{ kind: "goalsMet" }], { ...zero, goalsDone: 2, goalsTotal: 2 }, []) !== null,
  "all goals met",
);
ok(
  firstMet([{ kind: "minutes", count: 30 }], { ...zero, minutes: 29 }, []) === null,
  "minutes not yet",
);
ok(
  firstMet([{ kind: "lossesInRow", count: 3 }], { ...zero, lossesInRow: 3 }, []) !== null,
  "losses",
);
ok(
  firstMet([{ kind: "noPointsInRow", count: 3 }], { ...zero, noPointsInRow: 3 }, []) !== null,
  "no points",
);
ok(noPointsNext(2, { battles: 1, gained: false, expected: true }) === 3, "one more without");
ok(noPointsNext(2, { battles: 1, gained: true, expected: true }) === 0, "a point starts again");
ok(noPointsNext(2, { battles: 1, gained: false, expected: false }) === 2, "leveling: no count");
ok(
  firstMet([{ kind: "allMaxLevel" }], { ...zero, stillLeveling: 0 }, []) !== null,
  "nobody to level",
);

const bar = progress(onEvent, zero, [event(400)]);
ok(bar?.now === 400 && bar.target === 1000, "event bar from the milestone's points");
ok(progress(onEvent, zero, []) === null, "a gone event has no bar");
ok(progress(battles, { ...zero, battles: 4 }, [])?.now === 4, "battles bar");
ok(
  progress({ kind: "goalsMet" }, { ...zero, goalsDone: 1, goalsTotal: 3 }, [])?.target === 3,
  "goals bar",
);
ok(progress({ kind: "allMaxLevel" }, zero, []) === null, "no bar for allMaxLevel");

const silver: StopRule = { kind: "silverGained", count: 100_000 };
ok(firstMet([silver], zero, []) === null, "silver unread: never met");
ok(firstMet([silver], { ...zero, silverGained: 99_999 }, []) === null, "silver not yet");
ok(firstMet([silver], { ...zero, silverGained: 100_000 }, []) !== null, "silver gained");
ok(progress(silver, { ...zero, silverGained: -500 }, [])?.now === 0, "silver spent: bar at 0");
ok(progress(silver, zero, []) === null, "silver unread: no bar");

const potions: StopRule = { kind: "potionsGained", counts: { low: 10, mid: 2 } };
const gained = (low: number, mid: number) => ({ ...zero, potionsGained: { low, mid } });
ok(firstMet([potions], zero, []) === null, "potions unread: never met");
ok(firstMet([potions], gained(99, 1), []) === null, "every potion must have its number");
ok(firstMet([potions], gained(10, 2), []) !== null, "potions gained");
ok(progress(potions, gained(99, 1), [])?.now === 11, "plenty of one potion hides no other");
ok(progress(potions, gained(-5, 0), [])?.now === 0, "potions spent: bar at 0");
ok(progress(potions, zero, []) === null, "potions unread: no bar");

// One normal battle is enough: no Super Raid for the rest.
const one = { points: { 7: 40 }, silver: 9_000, potions: { low: 2, mid: 0.9 } };
ok(oneBattleEnds([onEvent], zero, [event(960)], one), "40 points left, 40 a battle");
ok(!oneBattleEnds([onEvent], zero, [event(959)], one), "41 points left");
ok(!oneBattleEnds([onEvent], zero, [event(999)], { points: {}, potions: {} }), "points unknown");
ok(oneBattleEnds([silver], { ...zero, silverGained: 91_000 }, [], one), "silver");
ok(!oneBattleEnds([silver], { ...zero, silverGained: 90_999 }, [], one), "silver not yet");
ok(oneBattleEnds([potions], gained(8, 1), [], one), "every potion within one battle");
ok(!oneBattleEnds([potions], gained(7, 2), [], one), "one potion is not");
ok(
  !oneBattleEnds([battles], { ...zero, battles: 9 }, [], one),
  "a battle count alone keeps Super Raid",
);
ok(
  oneBattleEnds([battles, onEvent], zero, [event(980)], one),
  "a battle count beside a goal does not",
);
