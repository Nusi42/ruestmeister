/**
 * Gear beside a background run: the game changes no gear while a run is
 * going, so the routine puts what later legs need on BEFORE it starts
 * (`gearToFree`). Made-up ids.
 */
import type { Team } from "./optimizer/model";
import { gearToFree, onlyMembers, teamLegFighters, type Worn } from "./teamFight";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamGearHeld: ${what}`);
};

/** A team as far as these rules read it: each champion's saved gear. */
const team = (entries: Record<number, Record<string, number>>) =>
  ({
    entries: Object.fromEntries(
      Object.entries(entries).map(([h, gear]) => [h, { savedAt: 0, gear }]),
    ),
  }) as unknown as Team;

// Champion 1 runs in the background, wearing 100 (her team's) and 101 (not).
const worn = (): Worn =>
  new Map<number, Record<string, number>>([
    [1, { "1": 100, "2": 101 }],
    [2, { "1": 200 }],
    [3, {}],
  ]);
{
  const runSaved = new Set([100]);
  // Champion 2's team wants 101 (only worn by the run) and 100 (the run's own).
  const free = gearToFree([team({ 2: { "2": 101 } })], [1], runSaved, worn());
  ok(free.length === 1 && free[0]!.heroId === 2, "101 goes onto champion 2 before the run");
  const shared = gearToFree([team({ 2: { "1": 100 } })], [1], runSaved, worn());
  ok(shared.length === 0, "a piece the run's team saved stays on the run");
  const mixed = gearToFree([team({ 2: { "1": 100, "2": 101 } })], [1], runSaved, worn());
  ok(mixed.length === 0, "an equip taking the run's saved piece along waits too");
  const onRun = gearToFree([team({ 1: { "2": 999 } })], [1], runSaved, worn());
  ok(onRun.length === 0, "no equip on a run champion");
  const untouched = gearToFree([team({ 3: { "1": 300 } })], [1], runSaved, worn());
  ok(
    untouched.length === 1 && untouched[0]!.heroId === 3,
    "a team needing nothing from the run gets its gear before it too",
  );
  const wornAlready = gearToFree(
    [team({ 2: { "1": 200 } }), team({ 3: { "1": 200 } })],
    [1],
    runSaved,
    worn(),
  );
  ok(wornAlready.length === 0, "a piece a later team already wears stays on it");
  const twice = gearToFree(
    [team({ 2: { "2": 101 } }), team({ 3: { "2": 101 } })],
    [1],
    runSaved,
    worn(),
  );
  ok(twice.length === 1 && twice[0]!.heroId === 2, "two teams wanting one piece: the first");
}

{
  // A team leg fields only who can fight: a dungeon field of 5 out of 7 is
  // a pool (a refused member lets the next one in), so all 7 can; at the
  // arena the field of 4 alone. A member gone from the account is passed over.
  const of = (order: number[], place: unknown) =>
    ({ order, battle: { place }, entries: {} }) as unknown as Team;
  const dungeon = { t: "dungeon", region: "x", difficulty: "Normal", stage: 1, stageId: 1 };
  const arena = { t: "arena", max_team_power: null };
  const all = () => true;
  const seven = [1, 2, 3, 4, 5, 6, 7];
  ok(teamLegFighters(of(seven, dungeon), all).length === 7, "a pool fights whole");
  ok(teamLegFighters(of(seven, arena), all).join() === "1,2,3,4", "an arena team fields its four");
  ok(teamLegFighters(of([1, 2, 3], dungeon), all).length === 3, "a field-sized team, all of it");
  ok(
    teamLegFighters(of([9, 1, 2, 3, 4, 5], arena), (h) => h !== 9).join() === "1,2,3,4",
    "a member gone from the account is passed over",
  );
}
{
  // Piece 101 is saved on champion 2 (fielded by team A) and on champion 4
  // (a reserve of team B, listed first). Only fielded champions are handed
  // over, so 2 gets it and the reserve claims nothing.
  const b = onlyMembers(team({ 3: { "1": 300 }, 4: { "2": 101 } }), [3]);
  const a = onlyMembers(team({ 2: { "2": 101 } }), [2]);
  const worn2 = new Map<number, Record<string, number>>([
    [1, { "2": 101 }],
    [2, {}],
    [3, {}],
    [4, {}],
  ]);
  const free = gearToFree([b, a], [1], new Set(), worn2);
  ok(
    free.map((e) => e.heroId).join() === "3,2",
    "the fielded champion gets the piece, not the reserve",
  );
  const whole = gearToFree([team({ 3: { "1": 300 }, 4: { "2": 101 } }), a], [1], new Set(), worn2);
  ok(
    whole.some((e) => e.heroId === 4),
    "(control) a whole team lets the reserve claim it",
  );
}
