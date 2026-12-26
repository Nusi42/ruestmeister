/**
 * The routine's "equip the old gear again" (`Routine.restoreGear`): the
 * tracker must follow a piece that a team took from another champion, and
 * putting gear back must reach that champion too. Made-up ids.
 */
import { gearBack, gearToPut, wearIn, wornOfRoster, type Worn } from "./teamFight";
import type { Team } from "./optimizer/model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamGearBack: ${what}`);
};

const start = (): Worn =>
  new Map<number, Record<string, number>>([
    [1, { "1": 100, "2": 101 }],
    [2, { "1": 200 }],
    [3, {}],
  ]);

{
  const worn = start();
  // A team equips champion 2 with champion 1's weapon, and 3 with a vault piece.
  wearIn(worn, 2, { "1": 100 });
  wearIn(worn, 3, { "1": 900 });
  ok(worn.get(1)?.["1"] === undefined, "the weapon left champion 1");
  ok(worn.get(2)?.["1"] === 100, "and is on champion 2");

  const back = gearBack(start(), worn);
  const heroes = back.map((b) => b.heroId).sort((a, b) => a - b);
  ok(heroes.join() === "1,2", "both champions the move touched are put back");
  ok(
    Object.values(back.find((b) => b.heroId === 1)?.gear ?? {})
      .sort((a, b) => a - b)
      .join() === "100,101",
    "1 gets all her gear",
  );
  ok(
    Object.values(back.find((b) => b.heroId === 2)?.gear ?? {}).join() === "200",
    "2 gets her own weapon",
  );
  ok(!heroes.includes(3), "a champion who wore nothing gets no equip");
}

ok(gearBack(start(), start()).length === 0, "nothing moved, nothing to put back");

{
  // A vault piece onto champion 2's empty slot: her own pieces never left.
  const worn = start();
  wearIn(worn, 2, { "3": 900 });
  ok(gearBack(start(), worn).length === 0, "an equip cannot take a vault piece off again");
}

{
  // The game's read: empty slots (0) and malformed rows fall away.
  const live = wornOfRoster({
    champions: [{ id: 1, artifacts: { "1": 100, "2": 0 } }, { id: 2 }, { artifacts: {} }],
  });
  ok(live?.get(1)?.["1"] === 100 && live.get(1)?.["2"] === undefined, "slot 0 is empty");
  ok(live?.size === 2 && Object.keys(live.get(2) ?? {}).length === 0, "no gear = wears nothing");
  ok(wornOfRoster(null) === null && wornOfRoster({ champions: [] }) === null, "no read, no map");

  // The record said champion 1 wears her saved weapon; the game says another
  // champion took it. Decided from the game's read, the equip is not skipped.
  const team = { entries: { "1": { gear: { "1": 100 } } } } as unknown as Team;
  const record = start();
  const game = wornOfRoster({
    champions: [
      { id: 1, artifacts: { "2": 101 } },
      { id: 2, artifacts: { "1": 100 } },
    ],
  })!;
  ok(gearToPut(team, record).length === 0, "the stale record sees nothing to do");
  ok(gearToPut(team, game).length === 1, "the game's read equips her again");
}
