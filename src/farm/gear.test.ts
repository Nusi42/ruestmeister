// Gear check by check (`src/farm/gear.ts`): what is touched, and how far.
import { api, type SfcPieceVerdict, type StoreDump } from "../api";
import { EMPTY_TAGS, type UiPiece } from "../optimizer/model";
import { gearPass, judgeNew, newGear, nextTarget } from "./gear";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/gear: ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const piece = (id: number, over: Partial<UiPiece> = {}): UiPiece => ({
  id,
  slot: 1,
  set: 1,
  rank: 6,
  rarity: 4,
  level: 0,
  ascendLevel: 0,
  locked: false,
  requiredFaction: 0,
  mainKey: null,
  lines: [],
  anomalous: [],
  owner: null,
  inbox: false,
  reworked: false,
  ...over,
});
const verdicts = (keep: number[], sell: number[]) =>
  new Map(
    [...keep.map((id) => ({ id, keep: true })), ...sell.map((id) => ({ id, keep: false }))].map(
      (v) => [v.id, v as SfcPieceVerdict],
    ),
  );

{
  const pieces = [
    piece(1), // older than the run
    piece(2),
    piece(3),
    piece(4, { owner: 50 }),
    piece(5, { locked: true }),
    piece(6),
    piece(7, { inbox: true }),
    piece(8), // the sellfile never judged it
    piece(9), // in a team's saved gear
  ];
  const v = verdicts([2], [1, 3, 4, 5, 6, 7, 9]);
  const guard = { tags: EMPTY_TAGS, teamGear: new Set([9]), neverSell: new Set([6]) };
  const judged = (bySellfile: boolean) =>
    judgeNew(pieces, newGear(new Set([1])), v, guard, bySellfile);
  const ids = (list: UiPiece[]) => list.map((p) => p.id);
  const got = judged(true);
  ok(same(got.sell, [3]), "only a new, loose, unlocked piece no build or team needs is sold");
  ok(same(ids(got.upgrade), [2]), "by the sellfile only what it keeps is upgraded");
  ok(same(got.held, [5, 6, 7, 9]), "what it sells but the guard keeps is held");
  const picked = judgeNew(pieces, (p) => p.id === 4 || p.id === 3, v, guard, true);
  ok(same(picked.sell, [3]) && same(picked.held, [4]), "a picked worn piece is held, never sold");
  const all = judged(false);
  ok(same(ids(all.upgrade), [2, 3, 5, 6, 7, 8, 9]), "else every new piece nobody wears");
  ok(same(all.sell, [3]), "what is sold stays the sellfile's call");
}

const by = (to: 4 | 8 | 12 | 16, bySellfile = true) => ({ to, bySellfile });
ok(nextTarget(0, by(8)) === 4 && nextTarget(4, by(8)) === 8, "by the sellfile: each check");
ok(nextTarget(12, by(16)) === 16 && nextTarget(8, by(8)) === null, "then ends at the level");
ok(nextTarget(9, by(16)) === 12, "a piece between two checks goes to the next");
ok(nextTarget(0, by(16, false)) === 16, "without the sellfile: straight to the level");
ok(nextTarget(16, by(16, false)) === null, "and no further");

// The upgrade dialog's Sell and upgrade: the selected pieces to 8, judged and
// sold at each check on the way and once more at the target. One check per
// round, in the panel's order: the piece already at 4 waits for the 8 round.
{
  type Row = { level: number; readOnly?: boolean };
  const game = new Map<number, Row>([
    [1, { level: 0 }], // kept at 4, sold at 8: the judge at the target
    [2, { level: 0 }], // sold at 4
    [3, { level: 0, readOnly: true }], // the sellfile sells it, the guard keeps it
    [4, { level: 0 }], // not selected
    [5, { level: 0 }], // kept all the way
    [6, { level: 4 }], // kept all the way, from 4
  ]);
  const keeps = (id: number, level: number) =>
    id === 5 || id === 6 || (id === 1 && level < 8) || (id === 2 && level < 4);
  const dump = () =>
    ({
      accountId: "made-up",
      label: null,
      lastSyncMs: 0,
      artifacts: {
        artifacts: [...game].map(([id, r]) => ({
          id,
          kindId: 1,
          setKindId: 1,
          rankId: 6,
          rarityId: 4,
          level: r.level,
          ascendLevel: 0,
          requiredFraction: 0,
          readOnly: r.readOnly === true,
          heroId: 0,
          isActivated: true,
          primary: { id: 1, isAbsolute: 1, level: 0, statValue: 1000, mValue: 0, glyphValue: 0 },
          secondary: [],
        })),
      },
      champions: { champions: [] },
      bonuses: {},
      tags: null,
      gearStats: null,
      teams: null,
      optimizerQueue: null,
      ui: null,
      builds: [],
      settings: {},
      presets: [],
      runs: {},
    }) as unknown as StoreDump;
  const upgrades: [number, number][] = [];
  const sales: number[][] = [];
  const real = { ...api };
  Object.assign(api, {
    storeSync: async () => ({ account_id: "made-up" }),
    storeGet: async () => dump(),
    storeSaveGearStats: async () => null,
    sfcVerdicts: async () => ({
      items: [...game].map(([id, r]) => ({ id, keep: keeps(id, r.level) })),
    }),
    optimizerSellCandidates: async () => ({ configs: 0, candidates: [], neverSell: [] }),
    upgradePiece: async (_account: string, id: number, target: number) => {
      const row = game.get(id)!;
      const levelBefore = row.level;
      upgrades.push([id, target]);
      row.level = target;
      return { artifactId: id, levelBefore, levelAfter: target, silver: 100, chance: null };
    },
    artifactRows: async () => ({ artifacts: [] }),
    executeSell: async (_account: string, ids: number[]) => {
      sales.push(ids);
      for (const id of ids) game.delete(id);
      return { sold: ids, skipped: [] };
    },
  });
  // Each read is a new figure: the pass waits for the silver only while it
  // stands still.
  let silver = 1000;
  let spent = 0;
  const rounds: string[] = [];
  const gone: number[] = [];
  try {
    const out = await gearPass({
      t: ((k: string) => k) as never,
      accountId: "made-up",
      settings: {
        upgrade: { on: true, to: 8, bySellfile: true },
        sell: { on: true, order: "eachCheck" },
      },
      subject: (p) => p.id !== 4,
      order: [6, 5, 2, 1, 3],
      goals: [],
      guardTeamGear: false,
      held: async () => true,
      silver: async () => (silver += 50),
      onDone: (s) => (spent += s.silverSpent ?? 0),
      onRound: (r) => rounds.push(`${r.to}:${r.done}/${r.total}`),
      onSold: (ids) => gone.push(...ids),
    });
    ok(out.end === "done", "the pass ends at the target");
    ok(out.held === 1, "the piece the guard keeps is counted as held");
    ok(
      same(upgrades, [
        [5, 4],
        [2, 4],
        [1, 4],
        [6, 8],
        [5, 8],
        [1, 8],
      ]),
      `one check per round in the panel's order, the held piece never: ${JSON.stringify(upgrades)}`,
    );
    ok(same(sales, [[2], [1]]), `sold at the check, then at the target: ${JSON.stringify(sales)}`);
    ok(game.get(3)?.level === 0 && game.has(4) && game.get(5)?.level === 8, "the rest stays");
    ok(spent === 600, "every level's silver is told");
    ok(
      same(rounds, ["4:0/3", "4:1/3", "4:2/3", "4:3/3", "8:0/3", "8:1/3", "8:2/3", "8:3/3"]),
      `each round counts its own pieces, the sold one no more: ${rounds.join()}`,
    );
    ok(same(gone, [2, 1]), "what was sold is told");
  } finally {
    Object.assign(api, real);
  }
}

console.log("farm/gear: ok");
