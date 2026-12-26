/**
 * A farm run's pace (`src/farm/pace.ts`): estimates only from the run so far.
 * Made-up ids.
 *
 * Run: `npm run test:unit`.
 */
import { farmPace, type Look, type PaceInput } from "./pace";
import { ZERO_COUNTERS, type StopCounters } from "./stop";
import { MINUTE_MS } from "../timeUnits";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/pace: ${what}`);
};

const counters = (c: Partial<StopCounters> = {}): StopCounters => ({
  ...ZERO_COUNTERS,
  stillLeveling: 1,
  silverGained: null,
  potionsGained: null,
  ...c,
});
const look = (points: number): Look => ({
  counters: counters(),
  events: [{ id: 7, ended: false, points, milestones: [{ id: 1, points: 1_000 }] }],
});
const at = (p: Partial<PaceInput>): PaceInput => ({
  stop: [],
  battles: 10,
  energy: 160,
  budget: null,
  startedMs: 0,
  battleEndedMs: 20 * MINUTE_MS,
  first: look(100),
  last: look(300),
  ...p,
});
const EVENT = { kind: "eventPoints", eventId: 7, milestone: 1 } as const;

// Before the first battle nothing is estimated.
{
  const p = farmPace(at({ battles: 0, battleEndedMs: null, budget: 320 }), 0);
  ok(p.total === null && p.leftMs === null, "no battle yet: no estimate");
}

// Each rule at the run's own pace; the fewest battles left win.
{
  // 200 points in 10 battles: 700 to go is 35 more.
  const ev = farmPace(at({ stop: [EVENT] }), 20 * MINUTE_MS);
  ok(ev.total === 45, "event points: 35 more battles at 20 a battle");
  ok(ev.leftMs === 35 * 2 * MINUTE_MS, "two minutes a battle");
  ok(farmPace(at({ budget: 320 }), 0).total === 20, "160 energy left is 10 more battles");
  ok(farmPace(at({ budget: 320, stop: [EVENT] }), 0).total === 20, "the energy runs out first");
  ok(farmPace(at({ stop: [{ kind: "battles", count: 12 }] }), 0).total === 12, "a battle count");
  const time = farmPace(at({ stop: [{ kind: "minutes", count: 30 }] }), 24 * MINUTE_MS);
  ok(time.total === 13, "6 minutes left at 2 a battle: 3 more");
  ok(farmPace(at({ stop: [EVENT], last: look(100) }), 0).total === null, "nothing gained");
  ok(farmPace(at({ stop: [{ kind: "lossesInRow", count: 2 }] }), 0).total === null, "no losses");
  const past = farmPace(at({ stop: [{ kind: "battles", count: 8 }] }), 0);
  ok(past.total === 10 && past.leftMs === 0, "never below what was played");
}
