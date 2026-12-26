// `npx tsx src/farm/gameFarm.test.ts` — a farm that plays what the game has
// open: who stays, why it cannot start, and what an edit stores. Made-up ids.
import type { HeroScrolls } from "../api";
import { placeOfStageId, placeStageId } from "../fightPlace";
import gameSurface from "../gameSurface";
import { gameFarm, squadScrollIds, storedOf } from "./gameFarm";
import type { Farm } from "./model";
import { unreadReach } from "./reach";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/gameFarm: ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const HOME = 1011001;
const OPEN = 1011002;
const MINOTAUR = 2109015;
const CHAMPS = [
  { id: 1, level: 60, grade: 6, masteryIds: [] as number[] },
  { id: 2, level: 10, grade: 2, masteryIds: [] as number[] },
  { id: 3, level: 1, grade: 1, masteryIds: [] as number[] },
];
const FARM: Farm = {
  id: "f",
  place: placeOfStageId(HOME)!,
  team: { teamId: "t", members: [], fill: "food" },
  goals: [],
  scrollsFor: [],
  stop: [{ kind: "potionsGained", counts: { Orb_VoidLow: 5 } }],
  superRaid: true,
  fromGame: true,
};
/** Everyone's scrolls read; `full`: who has them all. */
const scrollsOf = (champs: readonly { id: number }[], full: number[] = []) =>
  champs.map(({ id }) => ({ id, got: {}, full: full.includes(id) }));
const at = (farm: Farm, stage: number | null, squad: number[], reach = unreadReach) =>
  gameFarm(farm, { stage, squad }, CHAMPS, reach, scrollsOf(CHAMPS));

const now = at(FARM, OPEN, [1, 2, 99]);
ok(placeStageId(now.farm.place) === OPEN, "it plays the stage open in the game");
ok(same(now.game.squad, [1, 2]), "a champion the roster does not know is left out");
ok(same(now.farm.team, { members: [1], fill: "food" }), "level 60 stays, the rest is swapped");
ok(now.farm.stop.length === 0, "potions the stage has not are not waited for");
const marked = at({ ...FARM, stays: { 1: false, 2: true } }, OPEN, [1, 2]);
ok(same(marked.farm.team.members, [2]), "a mark set or taken off wins over the level");
const asIs = at({ ...FARM, team: { members: [], fill: "none" } }, OPEN, [2, 3]);
ok(same(asIs.farm.team.members, [2, 3]) && asIs.game.why === null, "nobody swapped in: all play");

ok(at(FARM, null, [1]).game.why === "closed", "no team selection open");
ok(at(FARM, OPEN, [1], () => 1).game.why === "notHere", "a stage out of reach");
ok(at(FARM, OPEN, []).game.why === "empty", "nobody on the team");
ok(at(FARM, OPEN, [2]).game.why === "nobodyStays", "nobody stays");

const edited = storedOf(FARM, { ...now.farm, superRaid: false });
ok(edited.superRaid === false, "the edit is stored");
ok(same([edited.place, edited.team, edited.stop], [FARM.place, FARM.team, FARM.stop]), "only it");
const off = storedOf(FARM, { ...now.farm, fromGame: false });
ok(placeStageId(off.place) === HOME && off.stop.length === 0, "switched off: its own place again");
const first = storedOf(null, now.farm);
ok(placeStageId(first.place) === OPEN, "a first farm keeps the place it was made at");
ok(same(first.team.members, []), "and never the game's team");

// Masteries only at the Minotaur; elsewhere the stored choice waits.
const scrolls: Farm = { ...FARM, team: { members: [], fill: "masteries" }, stop: [] };
ok(at(scrolls, MINOTAUR, [1, 2]).farm.team.fill === "masteries", "Masteries at the Minotaur");
const away = at(scrolls, OPEN, [1, 2]).farm;
ok(same(away.team, { members: [1, 2], fill: "none" }), "elsewhere nobody is swapped in");
ok(storedOf(scrolls, { ...away, superRaid: false }).team.fill === "masteries", "an edit keeps it");
ok(
  storedOf(scrolls, { ...away, team: { members: [], fill: "food" } }).team.fill === "food",
  "another choice replaces it",
);
ok(storedOf(scrolls, { ...away, fromGame: false }).team.fill === "none", "its own place has none");

// The Minotaur is farmed for masteries alone; the stored choice waits too.
const there = at({ ...FARM, stop: [] }, MINOTAUR, [1, 2]).farm;
ok(there.team.fill === "masteries", "the Minotaur always swaps in for masteries");
ok(same(there.stop, [{ kind: "allMaxLevel" }]), "and ends once nobody lacks any");
const back = storedOf({ ...FARM, stop: [] }, { ...there, superRaid: false });
ok(back.team.fill === "food" && back.stop.length === 0, "neither is stored for other stages");

// No stage open: the stored place is not played, so it forces nothing.
const waiting: Farm = { ...FARM, place: placeOfStageId(MINOTAUR)!, stop: [] };
const shut = at(waiting, null, []).farm;
ok(shut.team.fill === "food" && shut.stop.length === 0, "a closed Minotaur forces nothing");
const ruled = storedOf(waiting, { ...shut, stop: [{ kind: "allMaxLevel" }] });
ok(same(ruled.stop, [{ kind: "allMaxLevel" }]), "a rule switched on there is stored");
const far = at({ ...FARM, stop: [] }, MINOTAUR, [1], () => 1).farm;
ok(far.team.fill === "food" && far.stop.length === 0, "nor does one out of reach");

// At the Minotaur the team splits: who needs no scrolls stays, who lacks some
// plays first and leaves; somebody always stays.
const hero = (id: number, level: number, learned: number, grade = 6) => ({
  id,
  level,
  grade,
  masteryIds: Array.from({ length: learned }, (_, i) => i + 1),
});
const ALL = gameSurface.staticData.masteriesPerChampion;
const TEAM = [hero(1, 60, ALL), hero(2, 60, 3), hero(3, 60, 5), hero(4, 50, 9), hero(5, 40, 0, 4)];
const split = (
  squad: number[],
  stays?: Record<string, boolean>,
  scrolled: number[] = [],
  read: HeroScrolls[] | null = scrollsOf(TEAM, scrolled),
) => {
  const open = { stage: MINOTAUR, squad };
  const { farm, game } = gameFarm(
    { ...scrolls, ...(stays ? { stays } : {}) },
    open,
    TEAM,
    unreadReach,
    read,
  );
  return { stay: farm.team.members, guests: farm.guests ?? [], why: game.why, farm };
};
const says = (x: ReturnType<typeof split>, stay: number[], guests: number[], what: string) =>
  ok(same([x.stay, x.guests, x.why], [stay, guests, null]), what);
says(split([2, 1, 4, 5]), [1], [2, 4], "done stays, lacking play first, a low rank is swapped out");
says(split([2, 4], undefined, [2]), [2], [4], "every scroll won counts as done");
says(split([4, 2, 3]), [3], [4, 2], "all lack some: the highest level, then most masteries");
says(split([4, 2, 3], { 4: true }), [4], [2, 3], "a pin decides instead");
says(split([4, 2, 3], { 3: false }), [2], [4, 3], "a pin taken off moves to the next");
ok(split([2, 3], { 2: false, 3: false }).why === "nobodyStays", "every pin off: nobody stays");
// Who stays goes by the scrolls: not read, it neither starts nor pins anyone.
const blind = split([1, 2, 3], undefined, [], null);
ok(blind.why === "scrollsUnread" && same(blind.stay, [1]), "not read: it cannot start");
ok(split([2, 3], undefined, [], scrollsOf([{ id: 2 }])).why === "scrollsUnread", "one is missing");
ok(split([2, 3], { 2: true, 3: false }, [], null).why === null, "pins by hand need no read");
ok(split([1, 5], undefined, [], null).why === null, "nobody lacks any: nothing to read");
ok(!("guests" in storedOf(scrolls, split([1, 2]).farm)), "the guests are never stored");
ok(same(squadScrollIds({ stage: MINOTAUR, squad: [5, 2, 1] }, TEAM), [2]), "whose scrolls to read");
ok(squadScrollIds({ stage: OPEN, squad: [2] }, TEAM).length === 0, "nobody's elsewhere");

console.log("farm/gameFarm: ok");
