/**
 * Where a search for better skill casts goes back from (`src/lineSearch.ts`):
 * before the line's end — where the battle goal asks for a retry — and which
 * moves it may try there (`allowedMoves`, the team's skill toggles).
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { api } from "./api";
import type { BattleSnapshot, BattleUnit, HistoryEntry, ShadowRollout } from "./api";
import {
  allowedMoves,
  backOf,
  marksToDrop,
  newPicks,
  playedOf,
  pointsOf,
  searchLine,
  teamSlotOf,
  type Played,
  type Player,
} from "./lineSearch";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`lineSearch: ${what}`);
}

// Ten moves of ours, one a turn on turns 1..10; the line ended after turn 10.
const line = {
  ours: Array.from({ length: 10 }, (_, n) => ({ n, turn: n + 1, actor: "a", pick: null })),
} as unknown as Played;

ok(pointsOf(line, 2).join() === "8,9", "the last 2 before the end");
ok(pointsOf(line, 0).length === 0, "a reach of 0 searches nowhere");
// A range: 4 back to 2 back, the nearest move left alone.
ok(pointsOf(line, 4, 2).join() === "6,7,8", "4 back to 2 back");
ok(pointsOf(line, 2, 2).join() === "8", "a range of one turn");

ok(backOf(line, 9) === 1, "the last move is 1 back");
ok(backOf(line, 6) === 4, "4 back from the end");

// THE SKILL TOGGLES: a team of two copies of champion 10 and one of 20 (made-up
// ids). The board's units stand in battle slots of their own.
const unit = (id: number, type_id: number, slot: number) => ({ id, type_id, slot }) as BattleUnit;
const allies = [unit(1, 20, 0), unit(2, 10, 1), unit(3, 10, 2)];
const slots = [{ type_id: 10 }, { type_id: 20 }, { type_id: 10 }];
ok(teamSlotOf(allies[1]!, allies, slots) === 0, "the first copy is the team's first of her");
ok(teamSlotOf(allies[2]!, allies, slots) === 2, "the second copy is the team's second");
ok(teamSlotOf(allies[0]!, allies, slots) === 1, "another champion: her own slot");
ok(teamSlotOf(unit(9, 30, 3), allies, slots) === -1, "a unit the team does not hold: none");

const moves = [101, 102, 103].map((type_id) => ({ skill: { type_id } }));
const ids = (ms: { skill: { type_id: number } }[]) => ms.map((m) => m.skill.type_id).join();
ok(
  ids(allowedMoves(moves, allies[1]!, allies, slots, undefined)) === "101,102,103",
  "no toggles: all",
);
ok(
  ids(allowedMoves(moves, allies[1]!, allies, slots, { "0": [102] })) === "101,103",
  "a skill switched off is not tried",
);
ok(
  ids(allowedMoves(moves, allies[2]!, allies, slots, { "0": [102] })) === "101,102,103",
  "the other copy keeps her own toggles",
);
ok(
  allowedMoves(moves, allies[1]!, allies, slots, { "0": [101, 102, 103] }).length === 0,
  "every skill off: she is left to the plan",
);
ok(
  ids(allowedMoves(moves, allies[1]!, allies, slots, { "0": [999] })) === "101,102,103",
  "a toggle for a skill she lacks changes nothing",
);

// THE LINE'S OWN MOVE is not tried again: on the same dice it replays the line.
{
  const pick = (skillTypeId: number, targetId: number) => ({
    skillTypeId,
    targetId,
    targetOwnerId: 2,
  });
  const own = {
    ours: [
      { n: 0, turn: 1, actor: "a", pick: pick(101, 7) },
      { n: 1, turn: 2, actor: "a", pick: null },
    ],
  } as unknown as Played;
  const all = [pick(101, 7), pick(101, 8), pick(102, 7)];
  const ids = (ps: { skillTypeId: number; targetId: number }[]) =>
    ps.map((p) => `${p.skillTypeId}@${p.targetId}`).join();
  ok(ids(newPicks(all, own, 0)) === "101@8,102@7", "the line's own move is left out");
  ok(newPicks(all, own, 1).length === 3, "where the game's Auto played, every move is tried");
  ok(newPicks(all, own, 5).length === 3, "a move past the line: every move is tried");
}

// THE PLAN'S PLAY-AHEAD IS THE BASE: our moves numbered by what chose them,
// only the rows it still holds, its ending as it was (made-up ids).
{
  const board = (turn: number, up: number) =>
    ({
      current_turn: turn,
      active_hero_id: up,
      active_hero_owner_id: 1,
      teams: [
        {
          is_player: true,
          units: [
            { id: 1, owner_id: 1, name: "a" },
            { id: 2, owner_id: 1, name: "b" },
          ],
        },
      ],
    }) as unknown as BattleSnapshot;
  const row = (index: number, actorId: number, dealt: number) =>
    ({
      index,
      actorId,
      actorOwnerId: 1,
      actorIsPlayer: true,
      deltas: [],
      credits: [{ ownerId: 1, dealt }],
    }) as unknown as HistoryEntry;
  const pick = { skillTypeId: 101, targetId: 7, targetOwnerId: 2 };
  const choice = (turn: number, up: number) => ({
    skillPriorities: [],
    pick,
    turn,
    board: board(turn, up),
  });
  const d = {
    rows: [row(4, 1, 10), row(5, 9, 0), row(6, 2, 30)],
    finished: false,
    won: null,
    turn: 9,
    stop: "giveUp",
    end: { board: board(9, 1) },
    // Row 1 landed live already: its choice is no move of this copy.
    chosenBy: { 1: choice(1, 1), 4: choice(5, 1), 6: choice(8, 2) },
  } as unknown as ShadowRollout;
  const p = { plan: { nodes: [] }, open: async () => ({}) } as unknown as Player;
  const b = playedOf(p, d);
  ok(b !== null, "a given-up play-ahead is a base");
  ok(b!.ours.map((o) => `${o.n}:${o.actor}:${o.turn}`).join() === "0:a:5,1:b:8", "our moves");
  ok(b!.dealt === 40 && b!.moves === 3, "what it dealt, its moves");
  ok(b!.gaveUp && b!.rollout === d, "given up; the play-ahead is its fight");
  ok(playedOf(p, { ...d, stop: "budget" }) === null, "one short of its end is no base");
  ok(playedOf(p, { ...d, end: undefined }) === null, "nor one with no ending board");
  ok(
    playedOf(p, { ...d, chosenBy: { 4: { ...choice(5, 1), board: undefined } } }) === null,
    "nor one that kept a move without its board",
  );
}

// THE MARKS WORTH HOLDING: the last before the first point, then one every
// 50 moves at most, the point at work always.
ok(marksToDrop([3, 10, 40, 41, 50, 100, 120], 40, 41).join() === "3,40,50,120", "thinned");
ok(marksToDrop([40], 40, 40).length === 0, "the point at work stays");
ok(marksToDrop([10, 20], 40, 41).join() === "10", "only the last before the points");

// A WHOLE SEARCH ON A FAKE COPY: our one unit is up on every move, 120 moves;
// skill 12 deals 2, skill 11 and the game's Auto 1. Every point keeps 12,
// so every point moves the line: the marks the tries take on their way
// (every 50 moves) are kept for the kept try only, the old line's are
// released, and no try is ever put back from a released mark.
{
  const unit = {
    id: 1,
    owner_id: 1,
    type_id: 1010,
    hp: 10,
    max_hp: 10,
    status: [],
    stats: { Health: 10 },
    base_stats: { Health: 10 },
    effects: [],
    skills: [
      { type_id: 11, max_cooldown: 0, cooldown: 0 },
      { type_id: 12, max_cooldown: 0, cooldown: 0 },
      { type_id: 13, max_cooldown: 0, cooldown: 0 },
    ],
  } as unknown as BattleUnit;
  const foe = { ...unit, id: 5, owner_id: 2, type_id: 9990, skills: [] } as BattleUnit;
  const END = 120;
  const boardAt = (turn: number) =>
    ({
      current_turn: turn,
      current_round: 1,
      in_battle: true,
      active_hero_id: 1,
      active_hero_owner_id: 1,
      teams: [
        { is_player: true, owner_id: 1, units: [unit] },
        { is_player: false, owner_id: 2, units: [foe] },
      ],
    }) as unknown as BattleSnapshot;
  let played: (number | null)[] = [];
  const marks: ((number | null)[] | null)[] = [];
  let live = 0;
  let most = 0;
  let stale = 0;
  const standAt = (rows: HistoryEntry[] = []) => {
    const over = played.length >= END;
    return {
      session: 1,
      rows,
      stop: over ? "end" : "ours",
      turn: played.length + 1,
      finished: over,
      won: over ? true : null,
      replayed: 0,
      maxTurns: 1500,
      snapshot: boardAt(played.length + 1),
      trials: [],
      ms: 0,
    };
  };
  const real = { ...api };
  Object.assign(api, {
    heroKit: async () => [],
    shadowOpen: async () => {
      played = [];
      return { ...standAt(), stop: "open" };
    },
    shadowClose: async () => {},
    shadowMark: async () => {
      live += 1;
      most = Math.max(most, live);
      return marks.push([...played]) - 1;
    },
    shadowUnmark: async (_s: number, ids: number[]) => {
      for (const i of ids)
        if (marks[i]) {
          marks[i] = null;
          live -= 1;
        }
    },
    shadowRestore: async (_s: number, mark: number) => {
      const m = marks[mark];
      if (!m) {
        stale += 1;
        throw new Error("stale");
      }
      played = [...m];
      return standAt();
    },
    shadowAdvance: async (_s: number, pick: { skillTypeId: number } | null) => {
      const index = played.length;
      played.push(pick?.skillTypeId ?? null);
      const dealt = pick ? pick.skillTypeId - 10 : 1;
      const row = {
        index,
        actorId: 1,
        actorOwnerId: 1,
        actorIsPlayer: true,
        deltas: [],
        credits: [{ ownerId: 1, dealt }],
      } as unknown as HistoryEntry;
      return standAt([row]);
    },
  });
  try {
    const steps: { marked: number }[] = [];
    const r = await searchLine(
      { plan: { nodes: [] } as never, open: () => api.shadowOpen() },
      { reach: 80, onStep: (s) => steps.push(s) },
    );
    ok(r.base.dealt === END, "the plan's line: the game's Auto, 1 a move");
    ok(r.summary.failed === 0 && stale === 0, "no try put back from a released mark");
    ok(r.best.dealt === END + 2 * 80, "every point in reach kept skill 13");
    ok(
      steps.some((s) => s.marked > 0),
      "the tries marked their way",
    );
    ok(most <= 8, `a handful of marks held at once, not one a point (${most})`);
    // STOP AT THE FIRST GOAL MET: a goal every ended battle meets. Skill 12
    // meets it first and is played; 13, which deals more, is not tried.
    const aim = { battleGoal: { during: [], atEnd: [], otherwise: "accept" }, named: [] } as never;
    const once = async (firstMet: boolean) => {
      const tries: number[] = [];
      const q = await searchLine(
        { plan: { nodes: [] } as never, aim, open: () => api.shadowOpen() },
        {
          reach: 1,
          firstMet,
          onStep: (s) => tries.push(...s.tries.map((t) => t.pick.skillTypeId)),
        },
      );
      return { dealt: q.best.dealt, tries: tries.join() };
    };
    const first = await once(true);
    ok(
      first.dealt === END + 1 && first.tries === "11,12",
      `the first move that met the goal plays (${JSON.stringify(first)})`,
    );
    const all = await once(false);
    ok(
      all.dealt === END + 2 && all.tries === "11,12,13",
      "off: every move tried, the most damage plays",
    );
  } finally {
    Object.assign(api, real);
  }
}

console.log("lineSearch: ok");
