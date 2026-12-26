/**
 * A module's own search of a turn (`MoveAdvisor.turnSearch`): what it answers
 * is played, and its tree is recorded like any other, searched live (kept with
 * the fight now) or ahead (riding on the answer). The answers of the enemy it
 * played under each move are that move's children. The game is a fake invoke.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { api, type BattleSkill, type BattleSnapshot, type BattleUnit } from "./api";
import { bestMove, moveKey, rankMoves, type Replied, type TurnSearch } from "./bestMove";
import { MoveAdvisor, provide } from "./providers";
import { betterNode, type SearchTreeDoc } from "./searchTree/model";

const ok = (cond: unknown, what: string) => {
  if (!cond) throw new Error(`bestMoveTree: ${what}`);
};

const [SLASH, CRUSH] = [10011, 10012];
const [BITE, CLAW] = [20011, 20012];
const skill = (type_id: number): BattleSkill =>
  ({ type_id, name: `s${type_id}`, cooldown: 0 }) as BattleSkill;
const unit = (id: number, ownerId: number, kit: number[]): BattleUnit =>
  ({
    id,
    owner_id: ownerId,
    type_id: 1000 + id,
    name: `u${id}`,
    skills: kit.map(skill),
    kit_skill_ids: kit,
    status: [],
    effects: [],
  }) as unknown as BattleUnit;

const ours = unit(1, 0, [SLASH, CRUSH]);
const board = (foes: number) =>
  ({
    current_turn: 4,
    active_hero_id: ours.id,
    active_hero_owner_id: ours.owner_id,
    setup: { stage_id: 0 },
    teams: [
      { is_player: true, units: [ours] },
      {
        is_player: false,
        units: Array.from({ length: foes }, (_, i) => unit(9 + i, 1, [BITE, CLAW])),
      },
    ],
  }) as unknown as BattleSnapshot;
const snap = board(1);

const config = {
  battle_model: {
    fade_days: 0,
    learn_from_days: 0,
    weights: {},
    pve_budget_ms: 3000,
    setups: [],
    setup: "",
    hidden_setups: [],
    trees: { record: true, deeper: false },
  },
};

type Pick = { skillTypeId: number; targetId: number; targetOwnerId: number };

/** Our cast, then the first enemy's answer `bite` on us, the battle won or
 *  lost on `end`. */
const line = (pick: Pick, bite: number, won: boolean, end: number) => ({
  pick,
  rows: [
    {
      turn: 4,
      actorId: ours.id,
      actorOwnerId: 0,
      skillTypeId: pick.skillTypeId,
      skipped: false,
      deltas: [],
      credits: [{ ownerId: 0, dealt: 100 }],
    },
    {
      turn: 5,
      actorId: 9,
      actorOwnerId: 1,
      skillTypeId: bite,
      targetTypeId: ours.type_id,
      skipped: false,
      deltas: [{ id: ours.id, ownerId: 0, typeId: ours.type_id }],
      credits: [],
    },
    { turn: end, actorId: 9, actorOwnerId: 1, skipped: false, deltas: [], credits: [] },
  ],
  short: null,
  long: null,
  stop: "end",
  won,
});

/** The AI answers BITE and loses on turn 7; the other answer, CLAW, wins
 *  later on SLASH (turn 9) and beats us on CRUSH. Worst for us: SLASH wins
 *  on 9, CRUSH loses — SLASH is played. */
const outcomes = (picks: Pick[]) =>
  picks.map((pick) => ({
    ...line(pick, BITE, true, 7),
    replies: [
      line(
        { skillTypeId: CLAW, targetId: ours.id, targetOwnerId: 0 },
        CLAW,
        pick.skillTypeId === SLASH,
        pick.skillTypeId === SLASH ? 9 : 8,
      ),
    ],
  }));

const saved: SearchTreeDoc[] = [];
const calls: { cmd: string; args: Record<string, unknown> }[] = [];
(globalThis as unknown as { window: unknown }).window = {
  __TAURI_INTERNALS__: {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      if (cmd === "get_config") return Promise.resolve(config);
      if (cmd === "hero_kit") return Promise.resolve([]);
      if (cmd === "shadow_moves") return Promise.resolve(outcomes(args.picks as Pick[]));
      if (cmd === "shadow_open")
        return Promise.resolve({ session: 3, stop: "ours", snapshot: snap });
      if (cmd === "search_tree_save") saved.push(JSON.parse(args.doc as string) as SearchTreeDoc);
      // Every list the search reads (observations, fights, rows): none.
      return Promise.resolve([]);
    },
    transformCallback: () => 0,
  },
};

/** Judges each move by the worst of its lines. */
const worst: TurnSearch = {
  budgetMs: 3000,
  underWay: () => Promise.resolve(null),
  search: async ({ session, moves, picks, model, waves, left }) => {
    const out = await api.shadowMoves(session, [...picks], 300, left(), 1, 1);
    const lines = new Map<string, Replied>();
    const judged = out.map((own, i) => {
      const all = [own, ...(own.replies ?? [])];
      const ranked = rankMoves(
        all.map(() => moves[i]!),
        all,
        model,
        waves,
      ).moves;
      lines.set(moveKey(moves[i]!), { own, lines: ranked });
      return { ...ranked[ranked.length - 1]!.outcome, pick: own.pick };
    });
    return {
      answer: rankMoves([...moves], judged, model, waves),
      levels: [{ depth: 0, ms: 1, decided: 0, kept: true }],
      lines,
    };
  },
};
provide({
  moveAdvisor: new (class extends MoveAdvisor {
    override turnSearch() {
      return worst;
    }
  })(),
});

// Searched ahead on a copy (`bestAhead`): the tree rides on the answer.
{
  const a = await bestMove(ours, snap, 5, { aim: "win", record: true });
  ok(a?.best?.skill.type_id === SLASH, "the move whose worst answer still wins is best");
  const tree = a?.tree;
  ok(tree, "a search ahead carries its tree");
  const roots = tree!.levels[0]!.roots;
  ok(tree!.levels.length === 1 && roots.length === 2, "one level, a root for each move");
  ok(tree!.chosen != null && roots[tree!.chosen]!.skill.id === SLASH, "the move played marked");
  ok(saved.length === 0, "not kept before the live turn plays it");
  for (const root of roots) {
    const kids = root.kids ?? [];
    ok(kids.length === 1 + 1, `${root.skill.id}: the AI's answer and the other one under it`);
    ok(
      kids.every((k) => k.reply && k.actor.enemy && k.target && !k.target.enemy),
      `${root.skill.id}: each child is an enemy's cast on us`,
    );
    ok(
      kids.map((k) => k.skill.id).join() === [BITE, CLAW].join(),
      `${root.skill.id}: the AI's answer by its row, the other by its pick`,
    );
    ok(
      kids.map((k) => k.ai === true).join() === "true,false",
      `${root.skill.id}: the AI's own answer is marked, the other is not`,
    );
    ok(
      kids.every((k) => k.actor.ownerId !== ours.owner_id && k.target?.ownerId === ours.owner_id),
      `${root.skill.id}: each unit named by its battle id and owner`,
    );
    ok(
      kids.every((k) => k.turn === 5 && k.dealt === 100),
      `${root.skill.id}: each answer's turn and what our side dealt on its line`,
    );
    const worst = [...kids].sort((x, y) => betterNode(y, x, true))[0]!;
    ok(
      root.state === "inner" && worst.won === root.won && worst.endTurn === root.endTurn,
      `${root.skill.id}: the answer worst for us ranks first and is the move's line`,
    );
  }
  ok(tree!.levels[0]!.casts === 2 + 4, "every cast counted: the moves and their answers");
  ok(tree!.passes?.[0]?.depth === 0, "the search's passes are kept with the tree");
}

// The live turn's own search: kept with the fight now.
{
  const a = await bestMove(ours, snap, null, { aim: "win" });
  ok(a?.best?.skill.type_id === SLASH, "live: the move whose worst answer still wins is best");
  ok(saved.length === 1 && saved[0]!.levels[0]!.roots.length === 2, "live: the tree is kept");
}
