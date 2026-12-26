/**
 * The Farm place picker's reach (`reach.ts`): stages won and the next one.
 *
 * Run: `npm run test:unit`.
 */
import { REACH_LADDERS, reachFrom, unreadReach } from "./reach";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/reach: ${what}`);
};

const ladder = (region: string, difficulty: string) =>
  REACH_LADDERS.find((l) => l.region === region && l.difficulty === difficulty)!;
const len = (region: string, difficulty: string) => ladder(region, difficulty).ids.length;
const won = (region: string, difficulty: string, best: number) => ({ region, difficulty, best });

// Nothing won: the first stage of each chain, nothing past it.
{
  const r = reachFrom([]);
  ok(r("Region1", "Normal") === 1, "campaign opens at 1-1");
  ok(r("Region2", "Normal") === 0, "region 2 waits on region 1");
  ok(r("Region1", "Hard") === 0, "Hard waits on Normal");
  ok(r("DragonsLair", "None") === 1, "a dungeon opens at stage 1");
  ok(r("DragonsLair", "Hard") === 0, "its Hard waits on its Normal");
  ok(r("Arena", "None") === 0, "an arena is no farm place");
}

// Won part-way: the stages won and the next one.
{
  const r = reachFrom([won("Region1", "Normal", 3), won("DragonsLair", "None", 12)]);
  ok(r("Region1", "Normal") === 4, "three won, the fourth next");
  ok(r("DragonsLair", "None") === 13, "twelve won, the 13th next");
  ok(r("Region2", "Normal") === 0, "region 1 not won to its end");
}

// A ladder won to its end opens the next one, across regions for campaign.
{
  const all = [];
  for (let i = 1; i <= 12; i++) all.push(won(`Region${i}`, "Normal", len(`Region${i}`, "Normal")));
  all.push(won("DragonsLair", "None", len("DragonsLair", "None")));
  const r = reachFrom(all);
  ok(r("Region12", "Normal") === len("Region12", "Normal"), "a whole ladder, no more");
  ok(r("Region1", "Hard") === 1, "Normal 12 done opens Hard 1-1");
  ok(r("Region2", "Hard") === 0, "but not Hard 2");
  ok(r("DragonsLair", "Hard") === 1, "a dungeon's Normal done opens its Hard");
}

// Nothing read: whole ladders, and still no other place.
ok(unreadReach("Region1", "Normal") === len("Region1", "Normal"), "unread: a whole ladder");
ok(unreadReach("Arena", "None") === 0, "unread: an arena is no farm place");

// The Event Dungeon is in the answer only while its event runs.
ok(reachFrom([])("EventDungeon", "None") === 0, "closed: no stage");
ok(reachFrom([won("EventDungeon", "None", 0)])("EventDungeon", "None") === 1, "open, nothing won");
ok(reachFrom([won("EventDungeon", "None", 30)])("EventDungeon", "None") === 31, "open, 30 won");
ok(unreadReach("EventDungeon", "None") === 0, "unread: not known to be open");
ok(!REACH_LADDERS.some((l) => l.region === "ChampionJourney"), "Proving Grounds not asked");
