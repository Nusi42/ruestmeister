/**
 * `modelReads` with a step's Gear on: the arena model reads a champion in
 * the saved gear `wear` will put on her (`savedGearOf`), not in what she
 * wears now. Run: `npm run test:unit`.
 */
import {
  defaultTeams,
  newTeam,
  SPD_AXIS,
  teamsWithNew,
  type AccountData,
  type UiChampion,
  type UiPiece,
} from "./optimizer/model";
import { gearClash, gearTeamsFor } from "./keyLegs";
import { modelReads, savedGearOf } from "./routineRun";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`modelReadsGear: ${what}`);
};

const SPEED_SET = 4;
const piece = (id: number, slot: number, set: number, spd: number): UiPiece =>
  ({
    id,
    slot,
    set,
    lines: [{ stat: SPD_AXIS, flat: true, value: spd, rolls: 0, glyph: 0, myth: 0, kind: "sub" }],
    owner: 7,
  }) as unknown as UiPiece;
// She wears two pieces of no set; her team saved two Speed pieces.
const WORN = [piece(11, 1, 0, 5), piece(12, 2, 0, 5)];
const SAVED = [piece(21, 1, SPEED_SET, 20), piece(22, 2, SPEED_SET, 20)];
const base = Array.from({ length: 8 }, () => 0);
base[SPD_AXIS] = 100;
const totalBonus = Array.from({ length: 8 }, () => 0);
totalBonus[SPD_AXIS] = 10;
const champ = {
  id: 7,
  typeId: 1000,
  base,
  totalBonus,
  masteryIds: [],
  blessingId: 0,
  blessingGrade: 0,
  relic: null,
  equipped: { "1": 11, "2": 12 },
} as unknown as UiChampion;
const data = { pieces: [...WORN, ...SAVED], champions: [champ] } as unknown as AccountData;

let team = newTeam("t", defaultTeams(), {});
team = {
  ...team,
  order: [7],
  entries: { "7": { savedAt: 1, gear: { "1": 21, "2": 22 } } },
};
const teams = teamsWithNew(defaultTeams(), "a", team);
const gearOf = savedGearOf(teams, [{ id: 3, name: "g", position: 0, heroIds: [7] }]);
ok(gearOf(7)?.gear["1"] === 21, "a game team with her champions has its app team's saved gear");

const now = modelReads(data);
ok(now.statsOf(7)?.speed === 110, "Gear off: her speed as she stands");
ok(now.kitOf(7)?.sets.length === 0, "Gear off: no set worn");

const fights = modelReads(data, gearOf);
// 110 - 10 worn + 40 saved, and the Speed set's own share on top.
ok((fights.statsOf(7)?.speed ?? 0) > 140, "Gear on: her speed in the saved pieces and set");
ok(fights.kitOf(7)?.sets.some(([s]) => s === SPEED_SET) === true, "Gear on: the saved set");

const aim = modelReads(data, () => ({ savedAt: 1, gear: {}, target: {} as never }));
ok(aim.statsOf(7)?.speed === 110, "a build to reach is not worn: read as she stands");

// Tag Team: the same champions saved twice — once sharing a piece with
// another team, once not. The match wears the copy that shares nothing.
{
  const mk = (order: number[], gear: Record<string, Record<string, number>>) => ({
    ...newTeam("t", defaultTeams(), {}),
    order,
    entries: Object.fromEntries(Object.entries(gear).map(([h, g]) => [h, { savedAt: 1, gear: g }])),
  });
  let ts = teamsWithNew(defaultTeams(), "shares", mk([1], { "1": { "1": 50 } }));
  ts = teamsWithNew(ts, "own", mk([1], { "1": { "1": 51 } }));
  ts = teamsWithNew(ts, "other", mk([2], { "2": { "1": 50 } }));
  const rows = [
    { id: 10, name: "a", position: 0, heroIds: [1] },
    { id: 11, name: "b", position: 0, heroIds: [2] },
  ];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pick = gearTeamsFor(ts, byId, [10, 11]);
  ok(pick?.[0]?.id === "own" && pick[1]?.id === "other", "the copy that shares no piece");
  ok(gearTeamsFor(ts, byId, [10])?.[0]?.id === "shares", "alone: the first copy");
  const tsd = { ...ts, order: ts.order.filter((k) => k !== "own") };
  ok(gearTeamsFor(tsd, byId, [10, 11]) == null, "no copy free: no choice");
  const clash = gearClash(tsd, rows);
  ok(clash([10, 11]) && !clash([10]), "the clash sees the set");
  ok(!gearClash(ts, rows)([10, 11]), "a free copy: no clash");
  // The chance reads the copy the set wears, not the first one.
  const worn = gearClash(ts, rows).worn!([10, 11]);
  ok(worn?.[0] === "own" && worn[1] === "other", "worn names the copy per team");
  const of = savedGearOf(ts, rows);
  ok(of(1)?.gear["1"] === 50, "without a copy: the first team's gear");
  ok(of(1, worn![0])?.gear["1"] === 51, "with the copy: its gear");
}
