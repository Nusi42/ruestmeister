// THE SEARCH TREE (for users): with
// Settings › Best move › Record Best move trees on (`appconfig::BestTrees`),
// every search BEST makes on a live turn is kept with its fight
// (`search_tree_save`); the search-tree window draws it. A damage search is
// kept as it ran, each level it finished. With "deeper" on too, it runs with
// no time limit instead: every level is played whole from the same board on
// the same dice, so the untimed run passes through exactly the levels the
// timed one plays — the tree marks the level the time per turn would have
// answered from, and goes `SEARCH_TREE_EXTRA` levels past it to show what
// the time cut off.
//
// A search to win (`searchLine`) is recorded as
// it ran, time per turn and all: ONE level, its lines merged where they
// share their first casts — the line played, and at each turn of it every
// other move with the greedy line after it. Its `search` is null, and its
// lines rank by how they ended (`betterNode`'s `byEnd`). A search that
// tried each move alone (`flatLevel`) is ONE level one cast deep, its `search`
// null too; where it was played against what-if answers of the enemy's, those
// are its children (`reply`).

import type { AppConfig } from "../api";

/** How a node's line ended in the search:
 *  `leaf` — the depth reached, the look past it added `leaf`;
 *  `end` — the battle ended on this cast (`won`, on battle turn `endTurn`);
 *  `stopped` — the copy stopped short of a turn of ours (`stop` says why);
 *  `cut` — the bound said it could not beat the best line, not played under;
 *  `refused` — the engine took another move in its place;
 *  `time` — a search to win ran out of time before it played this on;
 *  `inner` — played on: its worth is the best line in `kids`. */
export type TreeNodeState = "leaf" | "end" | "stopped" | "cut" | "refused" | "time" | "inner";

/** A champion on the board, as a row draws her: her face by type id, her
 *  short name; and which unit she is — her battle id and owner, the key a
 *  recorded battle names her by (a team can field two of one champion). */
export type TreeUnit = {
  typeId: number;
  name: string;
  enemy: boolean;
  id: number;
  ownerId: number;
};

/** A skill cast: its art by type id, the slot a player counts it by
 *  ("A2", from `kitBadges`; null where the kit does not list it), its name
 *  (null: the game has none for it). */
export type TreeSkill = { id: number; slot: string | null; name: string | null };

export type TreeNode = {
  actor: TreeUnit;
  skill: TreeSkill;
  target: TreeUnit | null;
  /** The battle turn the cast was made on. */
  turn: number;
  /** What our side dealt from this cast to the next turn of ours. */
  dealt: number;
  /** What our side dealt on the line up to and with this cast. */
  sum: number;
  /** What the look past the depth added (`leaf` nodes). */
  leaf?: number;
  /** What the line is worth as the search scored it; on an inner node the
   *  best line under it. Null: refused. */
  worth: number | null;
  state: TreeNodeState;
  stop?: string;
  won?: boolean;
  endTurn?: number;
  /** The enemy's answer to the cast above: among answers the
   *  enemy picks, so the worst for our side ranks first (`betterNode`). */
  reply?: boolean;
  /** Of those answers, the game AI's own; the rest are the other answers
   *  the search played (`replies_for`). */
  ai?: true;
  kids?: TreeNode[];
};

/** One level of the search: every move of the turn in hand, `depth` casts
 *  of ours deep, in the order the moves are listed (`roots[i]` is move i). */
export type TreeLevel = { depth: number; ms: number; casts: number; roots: TreeNode[] };

/** The shape a tree is written in. Raised whenever `TreeNode` or
 *  `SearchTreeDoc` change: a tree written in another shape is not drawn (the
 *  files are a developer's scratch, the newest 40, so none is migrated). */
export const SEARCH_TREE_FORMAT = 3;

export type SearchTreeDoc = {
  format: number;
  /** When the search began (`Date.now()`); also the file's name. */
  at: number;
  turn: number;
  actor: TreeUnit;
  aim: string;
  /** The time per turn this search had, the turn clock taken off. */
  budgetMs: number;
  /** The search as it ran: the Settings' (`damageSearchOf`), or
   *  `battle.damageSearch`'s stand-in where `overridden`; null: a search to
   *  win (`searchLine`), which the Settings shape in no way but the time. */
  search: {
    leaf: string;
    leafN: number;
    minDepth: number;
    /** null: as deep as the time allows. */
    maxDepth: number | null;
    follow: number;
    /** `follow` counts back from the line's end. */
    followFromEnd?: boolean;
    score: string;
    slack: number | null;
  } | null;
  overridden: boolean;
  /** Settings › Best move as saved when the search ran, whole. */
  settings: AppConfig["battle_model"];
  /** Levels recorded past `timedDepth` (`SEARCH_TREE_EXTRA` where deeper,
   *  else 0). */
  extra: number;
  /** The level the timed search would have answered from (0: none). */
  timedDepth: number;
  /** The move played: an index into every level's `roots`; null: none. */
  chosen: number | null;
  levels: TreeLevel[];
  /** A search that tried each move alone: each pass it made
   *  — how many turns of the champion's own deep (`depth`), how long it
   *  took, how many moves it saw to the battle's end, whether its answer
   *  was kept. Absent where the search kept no such list. */
  passes?: { depth: number; ms: number; decided: number; kept: boolean }[];
  /** The time cut a line of the answer's search short. */
  cut?: true;
};

/** Above 0 when `a`'s line is the better, as the search ranks lines: a win
 *  first, the sooner; then the most worth; refused last. `byEnd` (a search
 *  to win, `endRank`): a loss below every line that saw no end, the later
 *  loss the better. Two of the enemy's answers (`reply`) rank the other way:
 *  the enemy plays the one worst for our side. */
export function betterNode(a: TreeNode, b: TreeNode, byEnd: boolean): number {
  if (!a.reply || !b.reply) return oursFirst(a, b, byEnd);
  // An answer not judged stays last, as the search passes it over.
  const judged = (n: TreeNode) => n.worth != null || n.won != null;
  if (judged(a) !== judged(b)) return judged(a) ? 1 : -1;
  return -oursFirst(a, b, byEnd);
}

function oursFirst(a: TreeNode, b: TreeNode, byEnd: boolean): number {
  const wa = a.won === true;
  const wb = b.won === true;
  if (wa !== wb) return wa ? 1 : -1;
  if (wa && wb) return (b.endTurn ?? 0) - (a.endTurn ?? 0);
  if (byEnd) {
    const la = a.won === false;
    const lb = b.won === false;
    if (la !== lb) return la ? -1 : 1;
    if (la && lb) return (a.endTurn ?? 0) - (b.endTurn ?? 0);
  }
  return (a.worth ?? -Infinity) - (b.worth ?? -Infinity);
}

/** Levels searched past the one the time per turn answers from. Each costs
 *  about the moves per turn times the one before.
 *  ponytail: fixed; a Settings field when one level is not enough. */
export const SEARCH_TREE_EXTRA = 1;
