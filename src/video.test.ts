/**
 * The video's change marks: whose card shows the cast and what moved.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { BattleSnapshot, HistoryEntry } from "./api";
import { snapshotDiffs } from "./video";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`video: ${what}`);
};

/** Two sides whose units share id 1; ours is up. */
const board = (ours: number, theirs: number) => {
  const unit = (owner: number, hp: number) => ({
    id: 1,
    slot: 1,
    owner_id: owner,
    type_id: 10 + owner,
    hp,
    effects: [],
    stats: {},
    kit_skill_ids: [100 + owner],
    skills: [{ type_id: 100 + owner, cooldown: 0, max_cooldown: 0 }],
  });
  return {
    active_hero_id: 1,
    active_hero_owner_id: 7,
    teams: [
      { index: 0, is_player: true, units: [unit(7, ours)] },
      { index: 1, is_player: false, units: [unit(9, theirs)] },
    ],
  } as unknown as BattleSnapshot;
};
const row = (over: Partial<HistoryEntry>) =>
  ({ actorId: 1, actorOwnerId: 7, actorTypeId: 17, skillTypeId: 0, ...over }) as HistoryEntry;
const casts = (over: Partial<HistoryEntry>) =>
  snapshotDiffs(board(100, 100), board(100, 100), row(over)).get("7:1")?.usedSkillIdx.length;

// The enemy's cast hits our unit, which shares its id.
const hit = snapshotDiffs(
  board(100, 100),
  board(60, 100),
  row({ actorOwnerId: 9, actorTypeId: 19, skillTypeId: 109, exact: true }),
);
ok(hit.get("7:1")?.hpDelta === -40, "ours lost the health");
ok(hit.get("9:1")?.hpDelta === 0, "the enemy lost none");
ok(hit.get("9:1")?.usedSkillIdx.length === 1, "the enemy's card shows the cast");
ok(hit.get("7:1")?.usedSkillIdx.length === 0, "ours shows none");

// A skill is guessed only for a move whose record could not be read.
ok(casts({}) === 1, "an unread move is taken for the first skill");
ok(casts({ actorTypeId: 0 }) === 0, "the opening row cast nothing");
ok(casts({ skipped: true }) === 0, "a skipped turn cast nothing");
ok(casts({ exact: true }) === 0, "an exact row that names no skill cast none");
