// `npx tsx src/farm/energy.test.ts` — which energy a run takes, and how much
// it still needs. Every id and number is made up.
import type { EnergyItem } from "../api";
import { allowedItems, energyNeeded, energyUse, nextItem } from "./energy";
import type { StopRule } from "./model";
import { ZERO_COUNTERS, type StopCounters } from "./stop";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/energy: ${what}`);
};

const NOW = 1_000_000;
const DAY = 86_400_000;
const flask = (id: number, days: number): EnergyItem => ({
  id,
  energy: 100,
  flask: true,
  tillMs: NOW + days * DAY,
});
const pack = (id: number, energy: number, days: number): EnergyItem => ({
  id,
  energy,
  flask: false,
  tillMs: NOW + days * DAY,
});
const ALL: Parameters<typeof allowedItems>[1] = { flasks: 99, packs: true, gems: 0 };
const items = [pack(1, 9000, 60), pack(2, 2000, 70), flask(3, 50), flask(4, 40), pack(5, 1500, 80)];
const pick = (list: EnergyItem[], short: number) => nextItem(list, short, NOW)?.id ?? null;

ok(pick([...items, pack(6, 20_000, 14), flask(7, 13)], 0) === 7, "what runs out first, in 14 days");
ok(pick([...items, pack(6, 20_000, 14)], 0) === 6, "a pack that runs out too, however big");
ok(pick(items, 10_000) === 1, "the biggest pack the run uses up whole");
ok(pick(items, 8999) === 2, "never one it would not");
ok(pick(items, 1499) === 4, "then the flask that runs out first");
ok(pick(items, 0) === 4, "a need not known opens no pack");
ok(pick([pack(1, 9000, 60), pack(5, 1500, 80)], 100) === 5, "no flask: the smallest pack");
ok(pick([], 100) === null, "nothing left");
ok(pick([{ ...flask(1, 0), tillMs: null }], 0) === 1, "an unread date lasts");

const ids = (use: typeof ALL, used = 0) =>
  allowedItems(items, use, used, NOW)
    .map((x) => x.id)
    .join();
ok(ids({ ...ALL, flasks: 0, packs: false }) === "", "both off: nothing");
ok(ids({ ...ALL, flasks: 1, packs: false }) === "4", "so many flasks");
ok(ids({ ...ALL, flasks: 1, packs: false }, 1) === "", "used ones count");
ok(ids({ ...ALL, flasks: null, packs: false }, 50) === "4,3", "no limit on flasks");
ok(ids(ALL) === "4,3,1,2,5", "all of it");
ok(allowedItems([flask(1, -1)], ALL, 0, NOW).length === 0, "one that ran out is none");

const counters: StopCounters = {
  ...ZERO_COUNTERS,
  battles: 4,
  goalsTotal: 1,
  stillLeveling: 1,
  silverGained: 100,
  potionsGained: { A: 1 },
};
const need = (
  rules: StopRule[],
  limitLeft: number | null = null,
  scrollWins: number | null = null,
) =>
  energyNeeded({
    rules,
    counters,
    events: [{ id: 7, ended: false, points: 50, milestones: [{ id: 1, points: 150 }] }],
    one: { points: { 7: 10 }, silver: 50, potions: { A: 0.5 } },
    bill: null,
    scrollWins,
    energyPer: 8,
    times: 2,
    limitLeft,
  });
ok(need([{ kind: "battles", count: 10 }]) === 6 * 16, "battles left, Super Raids");
ok(need([{ kind: "eventPoints", eventId: 7, milestone: 1 }]) === 80, "points left");
ok(need([{ kind: "silverGained", count: 200 }]) === 16, "silver left");
ok(need([{ kind: "potionsGained", counts: { A: 3 } }]) === 32, "potions left");
ok(need([{ kind: "potionsGained", counts: { B: 3 } }]) === null, "a potion nothing drops");
ok(need([{ kind: "lossesInRow", count: 2 }]) === null, "nothing to count by");
ok(need([{ kind: "lossesInRow", count: 2 }], 30) === 24, "the run's limit, whole battles");
ok(need([{ kind: "lossesInRow", count: 2 }], 7) === 0, "a limit too small for one battle");
ok(
  need([
    { kind: "battles", count: 10 },
    { kind: "silverGained", count: 200 },
  ]) === 16,
  "the first rule met ends it",
);
ok(need([{ kind: "goalsMet" }]) === null, "no bill");
ok(need([{ kind: "allMaxLevel" }], null, 155) === 155 * 8, "the scrolls left");
ok(need([{ kind: "allMaxLevel" }], 500, 155) === 496, "the limit comes before the scrolls");
ok(need([{ kind: "allMaxLevel" }], null, Infinity) === null, "scrolls the stage never gives");
ok(need([{ kind: "lossesInRow", count: 2 }], null, 155) === null, "scrolls end no other rule");

// --- What the run takes for a need, source by source -------------------------
const FLASKS = Array.from({ length: 5 }, (_, i) => flask(10 + i, 40));
const take = (need: number | null, more: Partial<Parameters<typeof energyUse>[0]> = {}) => {
  const u = energyUse({
    need,
    energyPer: 20,
    times: 2,
    held: 46,
    items: [...FLASKS, pack(1, 9000, 60)],
    use: { flasks: null, packs: true, gems: null },
    gemsHeld: 400,
    now: NOW,
    ...more,
  });
  return [u.held, u.flasks.length, u.packs.length, u.refills, u.short].join();
};
ok(take(40) === "40,0,0,0,0", "the energy held pays: nothing else is taken");
ok(take(400) === "46,4,0,0,0", "as many flasks as it needs, not all, no pack, no gems");
ok(take(9400) === "46,4,1,0,0", "a pack it uses up whole, then flasks");
ok(
  take(400, { use: { flasks: 0, packs: false, gems: null } }) === "46,0,0,4,0",
  "flasks and packs off: gems, whatever the Inbox holds",
);
ok(
  take(400, { use: { flasks: 1, packs: false, gems: 0 } }) === "46,1,0,0,260",
  "only what is allowed, and how much is missing",
);
ok(take(400, { use: { flasks: 1, packs: false, gems: 80 } }) === "46,1,0,2,60", "then the gems");
ok(take(60, { items: [], gemsHeld: 0 }) === "46,0,0,0,20", "a normal battle with the rest");
ok(take(null) === "46,5,1,10,0", "nothing counts it: everything allowed");
console.log("farm/energy: ok");
