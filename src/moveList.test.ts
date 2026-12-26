// A unit's rows are found by its id; its NAME stands in only where the
// recording carried no id. In a mirror fight both Androcs share the name,
// and a debuff on theirs is no row of ours.

import type { EffectChange, HistoryEntry } from "./api";
import {
  fallenBySide,
  fightSummary,
  movedTypeOf,
  moveListKey,
  moveProcs,
  movesOf,
  OTHER_LINE,
  rowsUpTo,
  sideDealt,
  skillBreakdown,
  unitKey,
} from "./moveList";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`moveList: ${what}`);
};

const row = (index: number, applied: Partial<EffectChange>[]) =>
  ({
    index,
    turn: index,
    actorOwnerId: 9,
    actorId: 9,
    deltas: [],
    applied: applied as EffectChange[],
    expired: [],
  }) as unknown as HistoryEntry;

const rows = [
  row(0, [{ unitName: "Androc", unitOwnerId: 2, unitId: 7 }]), // theirs
  row(1, [{ unitName: "Androc", unitOwnerId: 1, unitId: 3 }]), // ours
  row(2, [{ unitName: "Androc" }]), // no id: the name is all there is
];
const ours = movesOf(rows, 1, 3, "Androc").map((e) => e.index);
ok(ours.join() === "1,2", `a mirror copy's effect is not ours (got ${ours.join()})`);

// Two copies of one champion falling in one move are two falls; one unit
// reported twice is one.
const fall = (id: number) => ({ ownerId: 2, id, isPlayer: false, name: "Androc" });
const fell = fallenBySide({ ...row(3, []), deaths: [fall(7), fall(8), fall(7)] });
ok(fell.theirs.map((d) => d.id).join() === "7,8", "a fall is a slot's, never a name's");
ok(fell.ours.length === 0, "their falls are not ours");

// THE STATS FOLD'S SPLIT (skillBreakdown): a credit to the actor is its
// cast's, any other is the producer's "other" line; "each" divides by THIS
// skill's casts; landed counts only what was aimed at the other side; a
// resist is counted on the unit that shrugged it off.
const cast = (
  index: number,
  actorId: number,
  isPlayer: boolean,
  skill: number,
  credits: { id: number; dealt: number; healed?: number }[],
  applied: Partial<EffectChange>[] = [],
) =>
  ({
    index,
    actorOwnerId: isPlayer ? 0 : 1,
    actorId,
    actorIsPlayer: isPlayer,
    actorTypeId: 100 + actorId,
    actorKit: [
      [11, "Strike"],
      [12, "Curse"],
    ],
    skillTypeId: skill,
    deltas: [],
    credits: credits.map((c) => ({
      ownerId: c.id === 9 ? 1 : 0,
      id: c.id,
      dealt: c.dealt,
      healed: c.healed ?? 0,
    })),
    applied: applied as EffectChange[],
    expired: [],
  }) as unknown as HistoryEntry;
// Ours: unit 3. The boss: unit 9 (owner 1).
const onBoss = {
  unitOwnerId: 1,
  unitId: 9,
  unitIsPlayer: false,
  byOwnerId: 0,
  byId: 3,
  byTypeId: 103,
};
const fight = [
  cast(0, 3, true, 11, [{ id: 3, dealt: 100 }]),
  cast(1, 3, true, 11, [{ id: 3, dealt: 300 }]),
  cast(2, 3, true, 12, [{ id: 3, dealt: 50 }], [onBoss, { ...onBoss, resisted: true }]),
  // The boss's turn: our poison ticks (credited to us, on no cast of ours),
  // and its debuff on us that we shrug off.
  cast(
    3,
    9,
    false,
    91,
    [{ id: 3, dealt: 40 }],
    [
      {
        unitOwnerId: 0,
        unitId: 3,
        unitIsPlayer: true,
        byOwnerId: 1,
        byId: 9,
        byTypeId: 109,
        resisted: true,
      },
    ],
  ),
  // A buff we put on ourselves: never a "landed".
  cast(4, 3, true, 12, [], [{ ...onBoss, unitOwnerId: 0, unitId: 3, unitIsPlayer: true }]),
];
const split = skillBreakdown(fight).get(unitKey(0, 3));
ok(split != null, "our unit has a breakdown");
const a1 = split!.lines.get(11)!;
ok(a1.casts === 2 && a1.dealt === 400, `A1: two casts, 400 (got ${a1.casts}, ${a1.dealt})`);
const a2 = split!.lines.get(12)!;
ok(a2.casts === 2 && a2.dealt === 50, `A2: two casts, 50 (got ${a2.casts}, ${a2.dealt})`);
ok(
  a2.tried === 2 && a2.landed === 1,
  `A2 landed 1 of 2 on the boss (got ${a2.landed}/${a2.tried})`,
);
const other = split!.lines.get(OTHER_LINE)!;
ok(other.dealt === 40 && other.casts === 0, "the tick on the boss's turn is the other line");
ok(split!.resisted === 1, `we resisted the boss's one debuff (got ${split!.resisted})`);
ok(skillBreakdown(fight).get(unitKey(1, 9))!.resisted === 1, "the boss resisted one of ours");

// A SIDE'S DAMAGE (sideDealt, what the search for better skill casts
// compares lines by): every credit of that side, the poison tick on the
// boss's turn included — counting only each actor's cast said 450.
ok(sideDealt(fight, true) === 490, `our side dealt 490 (got ${sideDealt(fight, true)})`);
ok(sideDealt(fight, false) === 0, `the boss dealt nothing (got ${sideDealt(fight, false)})`);

// THE ARENA LOG'S LINE (fightSummary): the same numbers, summed over skills,
// allies first in the order given.
const sum = fightSummary(fight, { allyTypeIds: [103], enemyTypeIds: [109] });
ok(
  sum.map((u) => u.typeId).join() === "103,109",
  `allies first (got ${sum.map((u) => u.typeId).join()})`,
);
const me = sum[0]!;
ok(me.ally && me.dealt === 490, `we dealt 490 (got ${me.dealt})`);
ok(me.tried === 2 && me.landed === 1 && me.resisted === 1, "landed 1 of 2, resisted 1");

// THE BOX SCORE'S COUNTS (fightSummary): its own turns, the enemies that fell
// in its moves, whether it fell, the effects it put on its own side.
{
  const turn = (index: number, t: number, actorId: number, isPlayer: boolean, extra: object) =>
    ({ ...cast(index, actorId, isPlayer, 11, []), turn: t, deaths: [], ...extra }) as HistoryEntry;
  const box = fightSummary(
    [
      turn(0, 1, 3, true, {
        applied: [{ unitOwnerId: 0, unitId: 4, unitIsPlayer: true, byOwnerId: 0, byId: 3 }],
      }),
      turn(1, 2, 9, false, { deaths: [{ ownerId: 0, id: 4, isPlayer: true, name: "B" }] }),
      turn(2, 3, 3, true, { deaths: [{ ownerId: 1, id: 9, isPlayer: false, name: "Boss" }] }),
      // A second row of the same turn, listing the same fall again.
      turn(3, 3, 3, true, { deaths: [{ ownerId: 1, id: 9, isPlayer: false, name: "Boss" }] }),
    ],
    { allyTypeIds: [103], enemyTypeIds: [109] },
  );
  const me = box.find((u) => u.typeId === 103)!;
  ok(me.turns === 2 && me.kills === 1 && !me.died && me.buffs === 1, "ours: 2 turns, 1 KO, 1 buff");
  ok(box.find((u) => u.typeId === 109)!.died, "the boss fell");
}

// A CHAMPION WHO NEVER MOVED AND WAS NEVER HIT still fought: four on the
// board, four lines, the idle one in her own slot with nothing to her name.
// By battle-instance id, so the idle one of two copies is the right copy.
{
  const units = fightSummary(fight, {
    allyTypeIds: [103, 104, 103],
    allyUnitIds: [5, 6, 3],
    enemyTypeIds: [109, 110],
    enemyUnitIds: [9, 2],
  });
  ok(
    units.map((u) => u.typeId).join() === "103,104,103,109,110",
    `every board slot (got ${units.map((u) => u.typeId).join()})`,
  );
  ok(units[0]!.dealt === 0 && units[0]!.turns === 0, "slot 5 never moved");
  ok(units[2]!.dealt === 490, "the copy that fought is unit 3, third on the board");
  // Without instance ids, the n-th of a type.
  const byType = fightSummary(fight, { allyTypeIds: [103, 103], enemyTypeIds: [109] });
  ok(byType.filter((u) => u.typeId === 103).length === 2, "two copies, two lines");
  ok(fightSummary([], { allyTypeIds: [103], enemyTypeIds: [] }).length === 0, "unread: empty");
}

// THE ROW'S MASTERIES (moveProcs): the actor's own, summed over its targets as the
// hover lists them — two on one head and one on another are three — never a
// helper's.
const by = (id: number) => ({ byOwnerId: 0, byId: id });
const fired = moveProcs({
  actorOwnerId: 0,
  actorId: 3,
  deltas: [
    { ...by(3), procs: [[500163, 2]] },
    { ...by(3), procs: [[500163, 1]] },
    { ...by(4), procs: [[500162, 1]] },
    { ...by(3) },
  ],
} as unknown as HistoryEntry);
ok(
  JSON.stringify(fired) === "[[500163,3]]",
  `Giant Slayer three times (got ${JSON.stringify(fired)})`,
);

// THE ROWS BEHIND A BOARD (rowsUpTo): those before the row, and of the row
// only its opening; past the last row, all of them.
{
  const tick = { ...row(1, []), skillTypeId: 0 };
  const three = [row(0, []), { ...row(1, []), opening: tick }, row(2, [])];
  const at = (i: number) => rowsUpTo(three, i);
  ok(at(0).length === 0, "the first turn has nothing behind it");
  ok(at(1).length === 2 && at(1)[1]!.skillTypeId === 0, "a row's opening, never its cast");
  ok(at(2)[1] === three[1], "the row before counts whole");
  ok(at(3).length === 3, "the end counts every row");
  // The arrows reach the end where there is one, and leave it again.
  ok(moveListKey("ArrowDown", 2, three, false, 3) === 3, "down from the last row is the end");
  ok(moveListKey("ArrowUp", 3, three, false, 3) === 2, "and back up");
  ok(moveListKey("ArrowDown", 3, three, true, 3) === 2, "newest first, the end is on top");
  // The recorder's opening row (no turn) is no row of the list: the first
  // turn's own board is the one before anyone acted.
  const opened = [{ ...row(0, []), turn: null }, row(1, []), row(2, [])];
  ok(moveListKey("Home", 2, opened, false, 3) === 1, "Home is the first turn");
  ok(moveListKey("ArrowUp", 1, opened, false, 3) === 1, "nothing above the first turn");
  ok(moveListKey("End", 1, opened, true, 3) === 1, "newest first, the first turn is at the bottom");
}

// A UNIT A MOVE NAMES SHOWS HER FACE: the type the recorder carried on her
// first; a capture without it falls back to the actor and the damage rows,
// and a unit nothing knows has none (the hover writes her marked name).
{
  const e = {
    actorOwnerId: 0,
    actorId: 3,
    actorTypeId: 103,
    deltas: [{ ownerId: 1, id: 9, typeId: 109 }],
  } as unknown as HistoryEntry;
  const unit = (ownerId: number, id: number, typeId?: number) => ({
    ownerId,
    id,
    isPlayer: true,
    name: "N",
    ...(typeId && { typeId }),
  });
  ok(movedTypeOf(e, unit(0, 5, 150)) === 150, "the carried type wins");
  ok(movedTypeOf(e, unit(0, 3)) === 103, "the actor's type, in an old capture");
  ok(movedTypeOf(e, unit(1, 9)) === 109, "a damage row's type, in an old capture");
  ok(movedTypeOf(e, unit(0, 7)) === undefined, "nothing knows her: no face");
}
