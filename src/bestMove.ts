// THE BEST STEP: every move the acting champion can make — each castable
// skill on each target it may be aimed at, the moves Try offers
// (`src/tryMove.ts`) — played on the shadow to the end of the battle, and
// the one that wins, or else leaves the most winnable board, is played (the
// board model, `src/boardModel.ts`). The game plays everyone else after
// it: its AI the enemy, its Auto our champions, the same for every move, so
// the moves differ only by themselves.
//
// Most battles end within a hundred moves, so the
// next turn alone is too near. A long one (a clan boss)
// is cut where each move's share of the time per turn (Settings › BEST step)
// runs out, and judged by the board model there.

import {
  api,
  type AdvanceParts,
  type AppConfig,
  type BestSetup,
  type BattleSkill,
  type BattleSnapshot,
  type BattleUnit,
  type FightMeta,
  type HistoryEntry,
  type MoveChoice,
  type ShadowPick,
  type ShadowStand,
} from "./api";
import type { StageBook } from "./optimizer/model";
import {
  effectiveMaxHp,
  fullName,
  isDead,
  kitBadges,
  kitSkills,
  shortName,
  skillName,
} from "./stats";
import type { TranslateFn } from "./i18n";
import {
  aimOf,
  boardValue,
  kindOf,
  placeTurnClockS,
  stageWaves,
  type Aim,
  type Board,
  type KindModel,
} from "./boardModel";
import { boardModelFor, stageBook } from "./boardModelStore";
import { loadKit, planSkillIndex, type PlanSkill } from "./kits";
import { pickOf, tryModel, tryTargetsFor } from "./tryMove";
import { activeAlly, decideTurn, exactOn } from "./battleRunner";
import { planReadsEstimates, trialStateOf, type FightContext, type TeamPlan } from "./plans";
import { evalTeams } from "./states";
import { autoRestTo, sameMove } from "./playAhead";
import { rowsOf } from "./playAheadStore";
import gameSurface, { bossTurnCap } from "./gameSurface";
import { devLog } from "./devLog";
import { setupInUse } from "./bestSetups";
import { providers } from "./providers";
import {
  SEARCH_TREE_EXTRA,
  SEARCH_TREE_FORMAT,
  type SearchTreeDoc,
  type TreeLevel,
  betterNode,
  type TreeNode,
  type TreeUnit,
} from "./searchTree/model";

/** What one move tried on the shadow did (`shadow_moves`). */
export type MoveOutcome = {
  pick: ShadowPick;
  rows: HistoryEntry[];
  /** The board once a unit of ours was up again (or the battle ended). */
  short: Board | null;
  /** The board where the window ended. */
  long: Board | null;
  /** Our units that deal no more damage there: fallen, eaten or being
   *  eaten (`autopilot::board_value::gone`); absent on a refused move. */
  gone?: number[];
  /** `beaten`: an earlier move won in as many moves, so this one was
   *  played no further — it can win no sooner. */
  stop: "end" | "moves" | "turns" | "budget" | "beaten" | "refused";
  /** Who won, when the window played the battle to its end. */
  won: boolean | null;
  /** The same move against the enemy's other answers (`shadowMoves`'
   *  `replies`), each `pick` the enemy's; this outcome is the AI's own. */
  replies?: MoveOutcome[];
};

/** One move the champion can make. */
export type Move = { skill: BattleSkill; liveIndex: number; target: BattleUnit };

/** A move with what it did and what the board after it is worth (null: the
 *  game refused it, or its board could not be read). */
export type Judged = Move & { outcome: MoveOutcome; value: number | null };

/** A move the shadow did not play: refused, or not judged. */
const unplayed = (pick: ShadowPick): MoveOutcome => ({
  pick,
  rows: [],
  short: null,
  long: null,
  stop: "refused",
  won: null,
});

export type BestAnswer = {
  /** Every move, the best first; the ones not judged last. */
  moves: Judged[];
  best: Judged | null;
  /** How many levels the plan played our side after the move (absent: none,
   *  the game's Auto played it). */
  depth?: number;
  /** Each level searched: how long it took, how many of its moves it saw
   *  to the battle's end, and whether its answer was kept. */
  levels?: BestLevel[];
  /** What it aimed for; absent where one move left no choice. */
  aim?: Aim;
  /** The line the move chosen leads into, from that move on, and who won it
   *  (null: the time cut it short) — what the Turns card shows while BEST
   *  plays (`ShownLine`); absent where nothing was searched. */
  line?: BestLineRows;
  /** The search's tree, where Settings record them and it was searched on
   *  a copy ahead (`BestOpts.record`): kept with the fight when the live
   *  turn plays this answer (`keepTree`), never before. */
  tree?: SearchTreeDoc;
  /** The time cut a line of its search short: a turn that
   *  meets it searched ahead searches again with its own clock. */
  cut?: true;
};

/** A line's rows and who won it (null: the time cut it short), on battle
 *  turn `end` where its last row is not that turn. `ours`: the
 *  rows are only the casts of that owner's side — the line search plays the
 *  enemy `quick`, which returns no rows for its moves. `open`: a search to
 *  win found none and did not try everything it could, so a loss the line
 *  ends in is not the battle's. */
type BestLineRows = {
  rows: HistoryEntry[];
  won: boolean | null;
  ours?: number;
  end?: number;
  open?: true;
};

export type BestLevel = { depth: number; ms: number; decided: number; kept: boolean };

/** A window ends after this many moves at most: a battle that runs longer
 *  is judged by the board model where it stands. */
export const MAX_MOVES = 300;
/** Boards closer than this are worth the same: the cheaper move wins. */
const SAME = 1e-3;

/** Every move `unit` can make on `snap`: the skills Try offers, each on each
 *  target it may be aimed at — a skill that does the same whatever it is
 *  aimed at (an area hit, a team buff) on its first target only. */
export function movesFor(unit: BattleUnit, snap: BattleSnapshot, corpusKit: PlanSkill[]): Move[] {
  const m = tryModel(snap, unit, corpusKit, null);
  return m.kit.flatMap((skill) => {
    const targets = tryTargetsFor(snap, unit, corpusKit, skill.type_id);
    const aimed = corpusKit[planSkillIndex(corpusKit, skill.type_id)]?.aimed !== false;
    return (aimed ? targets : targets.slice(0, 1)).map((target) => ({
      skill,
      liveIndex: m.full.indexOf(skill),
      target,
    }));
  });
}

/** The moves ranked by the battle each leads to: a win first — the sooner
 *  one first, as a battle is meant to be short — a
 *  loss last, else the board where the window ended, valued by the fight's
 *  kind of model on a stage of `waves` waves. Equal boards go to the move that ended
 *  the battle sooner, then to the skill with the shorter
 *  cooldown — the big one is kept — then the earlier one. */
export function rankMoves(
  moves: readonly Move[],
  outcomes: readonly MoveOutcome[],
  model: Pick<KindModel, "w">,
  waves = 1,
): BestAnswer {
  const judged: Judged[] = moves.map((mv, i) => {
    // A move the answer holds no outcome for was not judged: as refused.
    const outcome: MoveOutcome = outcomes[i] ?? unplayed(pickOf(mv.skill, mv.target));
    const board = outcome.stop === "refused" ? null : (outcome.long ?? outcome.short);
    return { ...mv, outcome, value: board ? boardValue(model, board, waves) : null };
  });
  // A battle played to its end is judged by its result even with no board
  // to read: one that ends at a stroke leaves no enemy side, and the
  // fastest wins went last as "not judged".
  const judgedAt = (j: Judged) => j.value != null || j.outcome.won != null;
  judged.sort((a, b) => {
    if (!judgedAt(a) || !judgedAt(b)) return judgedAt(a) ? -1 : judgedAt(b) ? 1 : 0;
    const verdict = (j: Judged) => (j.outcome.won === true ? 1 : j.outcome.won === false ? -1 : 0);
    if (verdict(a) !== verdict(b)) return verdict(b) - verdict(a);
    if (verdict(a) === 1 && a.outcome.rows.length !== b.outcome.rows.length)
      return a.outcome.rows.length - b.outcome.rows.length;
    const va = a.value ?? -Infinity;
    const vb = b.value ?? -Infinity;
    if (va !== vb && !(Math.abs(va - vb) <= SAME)) return vb > va ? 1 : -1;
    // Two moves that both end the battle: the sooner one.
    const ends = (j: Judged) => (j.outcome.stop === "end" ? j.outcome.rows.length : Infinity);
    const sooner = ends(a) - ends(b);
    if (sooner) return sooner;
    return a.skill.max_cooldown - b.skill.max_cooldown || a.liveIndex - b.liveIndex;
  });
  return { moves: judged, best: judged[0] && judgedAt(judged[0]) ? judged[0] : null };
}

/** The damage a side dealt over `rows`: every unit of `ownerId`'s, helpers
 *  and counterattacks included. */
export function damageOf(rows: readonly HistoryEntry[], ownerId: number): number {
  let sum = 0;
  for (const r of rows) for (const c of r.credits) if (c.ownerId === ownerId) sum += c.dealt;
  return sum;
}

/** What damage is worth for each turn of the actor's own it lands later
 *  (live Hydra): with the game's Auto playing the window on, a
 *  big skill held back is still cast inside it, so without this a hold cost
 *  nothing and was chosen turn after turn — a Hydra battle in which the
 *  champion's best skill was never cast. */
const LATER = 0.9;

/** Aiming for damage, the turns past the champion's longest cooldown each
 *  move is played on: room to have held her best skill back
 *  (a setting once; the look-ahead's settings
 *  went — the line search plays whole fights). */
const DAMAGE_EXTRA_TURNS = 2;

/** How many of her own turns `unit`'s moves are played on, aiming for
 *  damage: long enough to see her longest cooldown
 *  come round, plus `extra` turns of room to have held that skill back —
 *  or, with `extra` 0, twice that cooldown. */
export function damageWindow(unit: BattleUnit, extra: number): number {
  const longest = Math.max(1, ...kitSkills(unit).map((s) => s.max_cooldown));
  return extra > 0 ? longest + extra : 2 * longest;
}

/** Best first: a scored move before an unscored one, a battle won first,
 *  then the most worth; equal worth goes to the shorter cooldown, so the big
 *  skill is kept. */
function byWorth(a: Judged, b: Judged): number {
  if (a.value == null || b.value == null) return a.value == null ? (b.value == null ? 0 : 1) : -1;
  if (a.outcome.won === true && b.outcome.won !== true) return -1;
  if (b.outcome.won === true && a.outcome.won !== true) return 1;
  if (a.value !== b.value) return b.value - a.value;
  return a.skill.max_cooldown - b.skill.max_cooldown || a.liveIndex - b.liveIndex;
}

/**
 * The moves ranked by the damage each leads to (a
 * Hydra, a Chimera, the Demon Lord), each played on for the same turns of
 * `actor`'s own: the damage our side dealt in that window, and the damage
 * still to come — the window's damage per turn of hers, for `window` turns
 * again, times the share of our HP left where it ended — counted `follows`
 * times. A champion fallen, eaten or being eaten where the window ended
 * deals none of what is still to come (a Titus team
 * scores by how late Titus is eaten).
 * Damage counts `LATER` less for each of her turns it lands later. A battle
 * won is first, one lost counts only what was dealt before; equal scores go
 * to the shorter cooldown, so the big skill is kept. With `trials` (the
 * Chimera) the trials a window landed come before any
 * damage. `outcomes` holds one try per move, move by move. When the
 * time cut any try short of its window, no move is best and the game's Auto
 * plays: tries cut at different points are no fair match, and one cut to a
 * move or two is a guess (a Hydra past turn 200: rebuilding the
 * battle copy from a long record ate the time, one try saw its whole window
 * while the rest saw 1 to 35 moves, and the result lost to Auto 8 to 1).
 */
export function rankDamage(
  moves: readonly Move[],
  outcomes: readonly MoveOutcome[],
  actor: Pick<BattleUnit, "id" | "owner_id">,
  window: number,
  follows: number,
  trials = false,
): BestAnswer {
  const worthOf = (outcome: MoveOutcome) => {
    const gone = new Set(outcome.gone ?? []);
    let [kept, worth, own] = [0, 0, 0];
    for (const r of outcome.rows) {
      const hit = damageOf([r], actor.owner_id);
      for (const c of r.credits)
        if (c.ownerId === actor.owner_id && !gone.has(c.id)) kept += c.dealt;
      worth += hit * LATER ** own;
      if (r.actorId === actor.id && r.actorOwnerId === actor.owner_id) own += 1;
    }
    const turns = Math.max(1, own);
    const hpLeft = (outcome.long ?? outcome.short)?.ours.hp ?? 0;
    const toCome =
      outcome.won == null ? (kept / turns) * hpLeft * window * follows * LATER ** turns : 0;
    const landed = trials ? outcome.rows.reduce((n, r) => n + (r.trialsDone?.length ?? 0), 0) : 0;
    return landed * TRIAL_WORTH + worth + toCome;
  };
  const judged: Judged[] = moves.map((mv, i) => {
    const outcome = outcomes[i];
    if (!outcome || outcome.stop === "refused")
      return {
        ...mv,
        outcome: outcome ?? unplayed(pickOf(mv.skill, mv.target)),
        value: null,
      };
    return { ...mv, outcome, value: worthOf(outcome) };
  });
  judged.sort(byWorth);
  if (outcomes.some((o) => o.stop === "budget")) return { moves: judged, best: null };
  return { moves: judged, best: judged[0]?.value != null ? judged[0] : null };
}

// ─── The damage search ──────────────────────────────────────────────────────

/** What a line of the damage search is worth past its last cast of ours
 *  (each to be measured on copies of one battle):
 *  `none` — only what it dealt; `ai` — plus what our side deals while the
 *  game's AI plays everyone `leafN` more moves; `greedy` — plus `leafN` more
 *  turns of ours, each the move that dealt the most to the next (`lineTurn`).
 *  Spelled once, in the config the backend stores (`AppConfig`); listed in
 *  the order the Settings offer them. */
export type DamageLeaf = BestSetup["damage"]["leaf"];
export const DAMAGE_LEAVES = ["none", "greedy", "ai"] as const satisfies readonly DamageLeaf[];

/** What a line of the damage search is scored by:
 *  `dealt` — what our side dealt on it, leaf included; `expected` — what
 *  it is expected to deal by the battle's end (`expectedWorth`), so a
 *  line that wastes battle turns on the enemy or loses the team scores less.
 *  Listed in the order the Settings offer them. */
export type DamageScore = BestSetup["damage"]["score"];
export const DAMAGE_SCORES = [
  "pace",
  "expected",
  "dealt",
] as const satisfies readonly DamageScore[];

/** What a line is expected to deal by the battle's end, where the battle
 *  ends at its turn cap (1500, the Hydra 1000 — every unit's turn counts):
 *  what it dealt over the `used` battle turns it took, and — with the team
 *  still standing — the same per battle turn for the `left` turns the cap
 *  had when it began, less those used. A line on which our team fell is
 *  worth what it dealt: the battle ends there. Among lines that keep the
 *  team, this ranks by damage per battle turn. */
export function expectedWorth(dealt: number, used: number, left: number, lost: boolean): number {
  return projectedWorth(dealt, [{ used: Math.max(1, used), left }], lost);
}

/** What a line is expected to deal by the battle's end where the battle
 *  ends on whichever of several clocks runs out first (the Tainted Demon Lord ends at 75 boss turns or 1500 turns
 *  of all units): each clock, the time the line `used` on it and the time
 *  `left` on it when the line began. At the line's pace the battle lasts
 *  `left / used` lines on each clock — the fewest is when it ends. A clock
 *  the line did not move is no limit at its pace. A line on which our team
 *  fell is worth what it dealt. */
export function projectedWorth(
  dealt: number,
  clocks: readonly { used: number; left: number }[],
  lost: boolean,
): number {
  if (lost) return dealt;
  let lines = Infinity;
  for (const c of clocks) if (c.used > 0) lines = Math.min(lines, c.left / c.used);
  return Number.isFinite(lines) ? dealt * Math.max(1, lines) : dealt;
}

/** A line's worth AGAINST THE TEAM'S PACE: what it
 *  dealt, less what the rest of the battle is worth at the team's own pace
 *  (`rest`) times the share of that rest the line used up — the most it
 *  used of any clock the battle ends on, all of it where our team fell.
 *  Every line of a search is measured against the same pace, so a line is
 *  worth the damage it gained over playing as the team plays: the same
 *  damage in less battle time is worth that time at the pace, and a setup
 *  cast costs the time it took, not its slow start stretched over the whole
 *  battle as a line's own pace would. */
export function paceWorth(
  dealt: number,
  clocks: readonly { used: number; left: number }[],
  lost: boolean,
  rest: number,
): number {
  let share = lost ? 1 : 0;
  if (!lost) for (const c of clocks) if (c.left > 0) share = Math.max(share, c.used / c.left);
  return dealt - rest * Math.min(1, Math.max(0, share));
}

/** The battle time before the team's pace in this battle is trusted: a
 *  pace off fewer turns than this is taken from the search's first level
 *  instead (`damageSearch`). */
const PACE_MIN_TURNS = 10;

/** THE BATTLE'S CLOCK, in the unit its turn cap counts:
 *  the engine ends a battle at `MaxTurnsInBattle` turns of ALL
 *  units (`CurrentTurn`; 1500, the Hydra 1000 — battle-engine.md), and
 *  between two turns every living unit's turn meter fills toward its next
 *  one. So the time a board stands at is its turn count plus each living
 *  unit's bar as a fraction of a full one: a turn taken moves one whole
 *  bar into the count (+1 turn, the actor's bar back to 0), time passing
 *  fills bars, and a turn meter boost or drain moves the clock by exactly
 *  what it gave or took. Two lines that dealt the same in the same turns
 *  differ by the turn meter they left the enemy: the line that drained the
 *  boss's bar more used less of the battle — with no weight to choose. */
export function battleClock(s: BattleSnapshot): number {
  let bars = 0;
  for (const t of s.teams)
    for (const u of t.units)
      if (!isDead(u))
        bars += Math.min(1, Math.max(0, u.turn_meter / gameSurface.battle.combat.turnMeterMax));
  return s.current_turn + bars;
}

/** The boss of a board: the enemy with the most HP. Null with no enemy. */
export function bossOf(teams: BattleSnapshot["teams"]): BattleUnit | null {
  let boss: BattleUnit | null = null;
  for (const t of teams)
    if (!t.is_player)
      for (const u of t.units) if (!boss || effectiveMaxHp(u) > effectiveMaxHp(boss)) boss = u;
  return boss;
}

/** The boss's own clock, where a battle also ends at the boss's turn count
 *  (SSOT `areas.bossTurnCaps`): its turns taken plus its bar. The boss is
 *  `bossOf`'s. Null with no enemy on the board. */
export function bossClock(s: BattleSnapshot): number | null {
  const boss = bossOf(s.teams);
  if (!boss) return null;
  return (
    boss.turn_count +
    Math.min(1, Math.max(0, boss.turn_meter / gameSurface.battle.combat.turnMeterMax))
  );
}

/** How BEST searches aiming for damage: every line at least `minDepth`
 *  casts of ours deep — even past the time per turn — and at most
 *  `maxDepth`, judged past its end by `leaf`; `follow` casts of the line
 *  chosen are played before the next search (1 = a search every turn).
 *  `slack` scales the bound a line is cut by (`damageBound`); null = no
 *  line is cut, and none is with `score` `expected`, whose units the bound
 *  does not speak. The Settings' values (`battle_model.damage`,
 *  `damageSearchOf`) unless `battle.damageSearch` set another. */
export type DamageSearch = {
  leaf: DamageLeaf;
  leafN: number;
  minDepth: number;
  maxDepth: number;
  follow: number;
  /** `follow` counts back from the line's end (`followOf`). */
  followFromEnd: boolean;
  slack: number | null;
  score: DamageScore;
};

/** How many casts of a line `length` casts long are played before the
 *  next search: `follow` from its start, or all but `follow` from its end
 * — at least 1, at most the line. */
export function followOf(
  length: number,
  s: Pick<DamageSearch, "follow" | "followFromEnd">,
): number {
  const n = s.followFromEnd ? length - s.follow : s.follow;
  return Math.max(1, Math.min(length, n));
}

/** The search the Settings say (`battle_model.damage`; the defaults and why
 *  they are what they are live in `appconfig::BestDamage`). */
export function damageSearchOf(d: BestSetup["damage"]): DamageSearch {
  return damageSearchWithin({
    leaf: d.leaf,
    leafN: d.leaf_n,
    minDepth: d.min_depth,
    maxDepth: d.max_depth,
    follow: d.follow,
    followFromEnd: d.follow_from_end,
    slack: d.cut ? Math.max(1, d.slack) : null,
    score: d.score,
  });
}

/** `s` within what a search can play — the ONE place its limits are said,
 *  for the Settings' values and a tool's alike: no negative look further, at
 *  least one cast deep and one followed (none short of the end: all of
 *  it), `maxDepth` 0 (or less) as deep as
 *  the time allows, a `slack` of 0 (or less) no cut. */
export function damageSearchWithin(s: DamageSearch): DamageSearch {
  return {
    ...s,
    leafN: Math.max(0, s.leafN),
    minDepth: Math.max(1, s.minDepth),
    maxDepth: s.maxDepth > 0 ? s.maxDepth : Infinity,
    follow: Math.max(s.followFromEnd ? 0 : 1, s.follow),
    slack: s.slack != null && s.slack > 0 ? s.slack : null,
  };
}

/** The most a line can still be worth: what it dealt,
 *  plus `left` more casts of ours each dealing `maxStep` — the most one cast
 *  of ours has dealt to the next turn of ours anywhere in this search — and
 *  `maxLeaf`, the most a leaf has added, all past what it dealt scaled by
 *  `slack`. A cast that deals more than any seen yet (a big skill behind a
 *  Decrease DEF first met deep down) can beat it: `slack` above 1 is the
 *  margin for that. */
export const damageBound = (
  dealt: number,
  left: number,
  maxStep: number,
  maxLeaf: number,
  slack: number,
): number => dealt + (left * maxStep + maxLeaf) * slack;

/** A damage search standing in for the Settings' until the app restarts:
 *  set by `battle.damageSearch` and, for one copy, by `battle.copyFight`;
 *  null = the Settings'.
 *  ponytail: one module-wide value, so a live BEST searching during a copy
 *  reads the copy's. */
let damageSearchOverride: DamageSearch | null = null;
export function setDamageSearch(search: DamageSearch | null): void {
  damageSearchOverride = search;
}
/** The stand-in set now, if any (`battle.damageSearch`). */
export const damageSearchOverridden = (): DamageSearch | null => damageSearchOverride;

/** One cast of ours on a line; `rows`, where kept, what it played up to the
 *  next turn of ours. */
export type TreeStep = {
  turn: number;
  unitId: number;
  ownerId: number;
  pick: ShadowPick;
  rows?: HistoryEntry[];
  /** Who cast what on whom, as a recorded tree draws it (`castNames`). */
  cast: Pick<TreeNode, "actor" | "skill" | "target" | "turn">;
};

/** The best line found under a move: what it is worth, how the battle ended
 *  on it (null: it did not), and its casts of ours. */
type Found = { worth: number; end: LineEnd | null; steps: TreeStep[] };

/** Above 0 when `a` is the better line: a win first, the sooner; then the
 *  most worth. A loss is worth what it dealt before it. */
export function foundOrder(
  a: { worth: number; end: LineEnd | null },
  b: { worth: number; end: LineEnd | null },
): number {
  const wa = a.end?.won === true;
  const wb = b.end?.won === true;
  if (wa !== wb) return wa ? 1 : -1;
  if (wa && wb) return b.end!.turn - a.end!.turn;
  return a.worth - b.worth;
}

/** The time ran out inside a level: that level is dropped. */
const TIME_UP = Symbol("time up");

const ms = (x: number) => `${Math.round(x)} ms`;

/** How long one lift of the game's frame cap lasts:
 *  every bridge request waits for the game's next frame, ~17 ms at its 60
 *  fps, so while a search runs the cap is lifted (`FrameCap` in the bridge)
 *  and each cast waits for a shorter frame. A lease the bridge ends by
 *  itself, renewed by every search level, given back when the search ends;
 *  a bridge without the route costs nothing. */
const UNCAP_LEASE_MS = 90_000;
const uncap = (ms: number): void => void api.gameUncap(ms).catch(() => {});
/** The searches holding the lease now: a BEST run inside another's search
 *  (`decideTurn`'s `best`) or beside it (`src/bestAhead.ts`) must not give
 *  the cap back while the other still searches — the last one out does. */
let uncapHolders = 0;

/** Live turns searching on a shadow of the live battle now (`bestMove` with
 *  no session): a search ahead does not start while one does. */
let liveHolders = 0;
export const liveTurnHoldsShadow = (): boolean => liveHolders > 0;

/** Where a damage search's time went, in ms of wall clock: playing the
 *  casts, each with its put-back (`engine` of it the backend's own, game
 *  included), keeping points, and the leaves. Said in its log line, so the
 *  cost of a cast can be taken apart; `engine` taken
 *  apart by the backend's own `AdvanceParts`, and the moves played. */
type DamageSpent = Omit<AdvanceParts, "cast"> & {
  /** The bridge's own time for the casts themselves (`AdvanceParts.cast`). */
  castPart: number;
  cast: number;
  engine: number;
  mark: number;
  leaf: number;
};

/**
 * THE DAMAGE SEARCH: every move of the champion up —
 * each skill on each target — is played; from each board a unit of ours is
 * up on, every move of THAT champion, and so on: the same number of casts of
 * ours deep under every move, the game's AI answering in between.
 *
 * Deepened one level at a time while the time lasts: depth 1, then 2, …,
 * each played whole from the turn in hand. A level the time cut is dropped
 * — lines of unlike depth are no fair match — and the deepest one played
 * whole answers. Depth 1 is played whatever the time: it is the move played
 * now. A level on which every line ended before the depth is the last: a
 * deeper one would play the same lines.
 *
 * BRANCH AND BOUND: a line whose bound
 * (`damageBound`) is no more than the best whole line of the level found so
 * far is played no deeper — it cannot beat it. At every board each move is
 * played once first, and the search goes under the one that dealt the most
 * first, so a good line is found early and cuts the most; the moves of the
 * turn in hand go in the order the level before ranked them. The search
 * goes under a move by playing it again from the board before it (the same
 * dice play it the same), so the game holds one copy of the battle per
 * level, never one per move.
 *
 * Each move of the turn in hand is worth the best line under it; one whose
 * every line was cut is worth what its first cast dealt. The session is put
 * back where it stood.
 *
 * RECORDED (`record`, the search-tree window, `src/searchTree/model.ts`):
 * each level's whole tree is kept. With `record` 0 the search runs as ever
 * and keeps the levels it finished. Above 0 (Settings › Best move › deeper
 * trees) no level is cut by the time: the answer is still the timed one —
 * the deepest level that ended before `deadline`, as the timed search would
 * have kept it — and the search goes `record` levels past it.
 */
async function damageSearch(
  session: number,
  unit: BattleUnit,
  snap: BattleSnapshot,
  moves: readonly Move[],
  guide: Guide,
  search: DamageSearch,
  deadline: number,
  record: number | null = null,
): Promise<{
  found: (Found | null)[];
  depth: number;
  casts: number;
  cuts: number;
  spent: DamageSpent;
  tree: TreeLevel[] | null;
}> {
  const owner = unit.owner_id;
  const trials = guide.aim === "trials";
  const spent: DamageSpent = {
    cast: 0,
    engine: 0,
    mark: 0,
    leaf: 0,
    ours: 0,
    enemy: 0,
    arrivals: 0,
    restore: 0,
    castPart: 0,
    results: 0,
    payload: 0,
    parse: 0,
    wait: 0,
    bytes: 0,
    copyState: 0,
    copyStats: 0,
    copyRecord: 0,
    bytesResults: 0,
    bytesPayload: 0,
    bytesEnemy: 0,
    bytesBoard: 0,
    board: 0,
    rows: 0,
    moves: 0,
  };
  /** `p`'s wall-clock time, added to `spent[k]`. */
  const timed = async <T>(k: keyof DamageSpent, p: () => Promise<T>): Promise<T> => {
    const t = performance.now();
    try {
      return await p();
    } finally {
      spent[k] += performance.now() - t;
    }
  };
  const markHere = () => timed("mark", () => api.shadowMark(session));
  const start = await markHere();
  let casts = 0;
  let cuts = 0;
  /** A line reached the depth (or was cut) with the battle still going. */
  let deeper: boolean;
  /** The best whole line of the level searched now. */
  let top: Found | null;
  let maxStep = 0;
  let maxLeaf = 0;
  let due = Infinity;
  const check = () => {
    // A sentinel, never an error: `catch` tells the clock running out by it.
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- see above
    if (Date.now() >= due) throw TIME_UP;
  };
  /** A stand's backend time into `spent`, by part. */
  const account = (stand: ShadowStand | null) => {
    if (!stand) return;
    spent.engine += stand.ms;
    for (const [k, v] of Object.entries(stand.parts ?? {})) {
      const key = k === "cast" ? "castPart" : k;
      if (key in spent) spent[key as keyof DamageSpent] += v;
    }
  };
  /** A stand of `pick`, or null where the engine took another move. */
  const tookPick = (stand: ShadowStand, pick: ShadowPick) =>
    stand.rows[0]?.skillTypeId === pick.skillTypeId ? stand : null;
  /** `pick` played from `mark` — the copy put back there and the cast in
   *  one request (`shadowTry`); null where the engine took another move in
   *  its place. */
  const play = async (mark: number, pick: ShadowPick): Promise<ShadowStand | null> => {
    check();
    casts += 1;
    const stand = await timed("cast", () => api.shadowTry(session, mark, pick));
    account(stand);
    return tookPick(stand, pick);
  };
  /** Every one of `picks` played from `mark`, in one request where they can
   *  be (`shadowTryMany`): `play`'s answer for each, and the pick the copy
   *  stands on after. */
  const playMany = async (
    mark: number,
    picks: readonly ShadowPick[],
    clock: boolean,
  ): Promise<{ stands: (ShadowStand | null)[]; at: number }> => {
    check();
    casts += picks.length;
    const r = await timed("cast", () =>
      api.shadowTryMany(session, mark, [...picks], undefined, clock),
    );
    r.stands.forEach(account);
    return { stands: r.stands.map((stand, k) => tookPick(stand, picks[k]!)), at: r.at };
  };
  /** `first` played from `mark`, the point it leads to kept as a new mark,
   *  and every one of `picks` tried from there — one request
   *  (`shadowTryMany` with `first`). `first` must be a move an earlier call
   *  tried from `mark`: its board is what the picks are cast on. */
  const playThenMany = async (
    mark: number,
    first: ShadowPick,
    picks: readonly ShadowPick[],
    k: "cast" | "leaf",
    clock = false,
  ): Promise<{
    first: ShadowStand | null;
    mark: number;
    stands: (ShadowStand | null)[];
    at: number;
  }> => {
    check();
    casts += picks.length + 1;
    // The look past the depth is timed as a whole by `past`: timed here
    // too, its requests would count twice.
    const ask = () => api.shadowTryMany(session, mark, [...picks], first, clock);
    const r = k === "cast" ? await timed("cast", ask) : await ask();
    account(r.first);
    r.stands.forEach(account);
    return {
      first: r.first && tookPick(r.first, first),
      mark: r.mark ?? mark,
      stands: r.stands.map((stand, i) => tookPick(stand, picks[i]!)),
      at: r.at,
    };
  };
  /** What our side deals past a line's last cast — `pick`, tried from
   *  `mark`, which left `stand` (`DamageSearch.leaf`). The `ai` look plays
   *  on from the copy, so the caller has it stand on `stand`; the `greedy`
   *  one starts from `mark` itself. */
  const past = (mark: number, pick: ShadowPick, stand: ShadowStand) =>
    timed("leaf", () => leafOf(mark, pick, stand));
  const leafOf = async (
    mark: number,
    pick: ShadowPick,
    stand: ShadowStand,
  ): Promise<{ dealt: number; at: ShadowStand }> => {
    if (search.leaf === "ai" && search.leafN > 0) {
      check();
      const on = await api.shadowAdvance(session, null, search.leafN, false, true);
      return { dealt: dealtIn(on.rows, owner, trials), at: on };
    }
    if (search.leaf !== "greedy") return { dealt: 0, at: stand };
    // Each greedy turn ONE request: the move chosen
    // last played from its mark, a point kept after it, and every move of
    // the turn after tried from there (`playThenMany`). The chosen move's
    // own board came with the turn before's tries, so its moves are known
    // before it is played.
    let sum = 0;
    let here = stand;
    let at = mark;
    let chosen = pick;
    for (let n = 0; n < search.leafN; n++) {
      const up = here.stop === "ours" && here.snapshot ? activeAlly(here.snapshot) : null;
      if (here.finished || !up) break;
      const kit = await loadKit(up.type_id).catch((): PlanSkill[] => []);
      const moves = movesFor(up, here.snapshot!, kit);
      if (!moves.length) break;
      const picks = moves.map((mv) => pickOf(mv.skill, mv.target));
      const r = await playThenMany(at, chosen, picks, "leaf");
      const tries = r.stands.map((s) => (s ? { stand: s, board: null } : null));
      if (tries.some((t) => !t)) break;
      const { ranked } = await rankTurn(
        session,
        up,
        moves,
        tries as { stand: ShadowStand; board: Board | null }[],
        guide,
        r.mark,
        r.at,
        true,
      );
      const best = ranked[0]!;
      sum += dealtIn(best.stand.rows, owner, trials);
      here = best.stand;
      at = r.mark;
      chosen = best.j.outcome.pick;
    }
    return { dealt: sum, at: here };
  };
  /** A line's worth by `DamageSearch.score`: it dealt `dealt` and stopped
   *  on `at`. */
  const rootClock = battleClock(snap);
  const rootBoss = guide.bossCap != null ? bossClock(snap) : null;
  // THE TEAM'S PACE (`paceWorth`): damage per battle time, and battle time
  // per boss turn, in this battle so far — what the enemy has taken over
  // the clock's time since the start — once enough of it has passed; else
  // off the search's first level (`paceSamples`).
  const taken = snap.teams
    .filter((tm) => !tm.is_player)
    .flatMap((tm) => tm.units)
    .reduce((sum, u) => sum + (u.damage_taken ?? 0), 0);
  let pace: { perTime: number; perBoss: number | null } | null =
    rootClock >= PACE_MIN_TURNS && taken > 0
      ? { perTime: taken / rootClock, perBoss: rootBoss ? rootClock / rootBoss : null }
      : null;
  /** The first level's whole lines, for a pace where the battle has none. */
  const paceSamples: { dealt: number; time: number; boss: number | null }[] = [];
  let level = 0;
  const worthOf = (dealt: number, at: ShadowStand): number => {
    if (search.score === "dealt") return dealt;
    // Battle time the line took on each clock the battle ends on, turn
    // meter included (`battleClock`, `bossClock`); a stand with no board
    // counts its whole turns against the root's whole turns (its bars
    // unknown, the root's would be taken off them) and no boss clock.
    const time = at.snapshot ? battleClock(at.snapshot) - rootClock : at.turn - snap.current_turn;
    const atBoss = at.snapshot && rootBoss != null ? bossClock(at.snapshot) : null;
    const boss =
      guide.bossCap != null && rootBoss != null && atBoss != null
        ? { used: atBoss - rootBoss, left: guide.bossCap - rootBoss }
        : null;
    const lost = at.finished && at.won === false;
    if (search.score === "expected") {
      const clocks = [{ used: Math.max(1, time), left: at.maxTurns - rootClock }];
      if (boss) clocks.push(boss);
      return projectedWorth(dealt, clocks, lost);
    }
    if (level === 1 && !lost && time > 0)
      paceSamples.push({ dealt, time, boss: boss?.used ?? null });
    if (!pace) return dealt;
    // The rest of the battle at the team's pace: to whichever clock runs
    // out first at it.
    const leftTime = at.maxTurns - rootClock;
    const bossTime = boss && pace.perBoss != null ? boss.left * pace.perBoss : Infinity;
    const rest = pace.perTime * Math.max(0, Math.min(leftTime, bossTime));
    const clocks = [{ used: Math.max(0, time), left: leftTime }];
    if (boss) clocks.push(boss);
    return paceWorth(dealt, clocks, lost, rest);
  };
  /** A whole line: the level's best where it beats it. */
  const whole = (f: Found): Found => {
    if (!top || foundOrder(f, top) > 0) top = f;
    return f;
  };
  /** A line that dealt `dealt` with `left` casts of ours to go cannot beat
   *  the level's best (a win is not cut by damage). */
  const beaten = (dealt: number, left: number) =>
    search.slack != null &&
    search.score === "dealt" &&
    top != null &&
    top.end?.won !== true &&
    damageBound(dealt, left, maxStep, maxLeaf, search.slack) <= top.worth;
  /** Whether the tries `left` casts of ours deep are a line's LAST cast with
   *  nothing looked at past it: their boards are read for the clocks only
   *  (the clock board, `battle::BoardRead::Clock`) — who is up next and
   *  their skills are never asked of them. A look past the depth plays on
   *  from them, so it needs their whole board. */
  const lastCast = (left: number) => left <= 1 && search.leaf === "none";
  /** Each of `picks` played from `mark`, `up` to move there, `left` casts
   *  of ours deep with it: its best line; null where the engine refused it.
   *  `nodes`, where the search is recorded, gets each pick's tree node at
   *  its index. */
  const expand = async (
    from: BattleSnapshot,
    up: BattleUnit,
    picks: readonly ShadowPick[],
    left: number,
    steps: TreeStep[],
    dealt: number,
    mark: number,
    nodes: TreeNode[] | null,
    pre?: { stands: (ShadowStand | null)[]; at: number },
  ): Promise<(Found | null)[]> => {
    const out: (Found | null)[] = picks.map(() => null);
    const on: { k: number; sum: number; here: TreeStep[]; at: ShadowStand }[] = [];
    const note = (k: number, n: Omit<TreeNode, "actor" | "skill" | "target" | "turn">) => {
      if (nodes) nodes[k] = { ...castNames(from, up, picks[k]!), ...n };
    };
    // Every move at this board in one request; the copy then stands on
    // `standsOn`, and a move looked past is played again where it is not.
    const tried = pre ?? (await playMany(mark, picks, lastCast(left)));
    let standsOn = tried.at;
    for (const [k, pick] of picks.entries()) {
      const stand = tried.stands[k] ?? null;
      if (!stand) {
        note(k, { dealt: 0, sum: dealt, worth: null, state: "refused" });
        continue;
      }
      const step = dealtIn(stand.rows, owner, trials);
      maxStep = Math.max(maxStep, step);
      const here = [...steps, stepOf(from, up, pick, stand.rows)];
      const sum = dealt + step;
      const next =
        !stand.finished && stand.stop === "ours" && stand.snapshot
          ? activeAlly(stand.snapshot)
          : null;
      if (!next) {
        const end =
          stand.finished && stand.won != null ? { won: stand.won, turn: stand.turn } : null;
        out[k] = whole({ worth: worthOf(sum, stand), end, steps: here });
        note(k, {
          dealt: step,
          sum,
          worth: out[k]!.worth,
          ...(end
            ? { state: "end" as const, won: end.won, endTurn: end.turn }
            : { state: "stopped" as const, stop: stand.stop }),
        });
      } else if (left <= 1) {
        deeper = true;
        // The `ai` look plays on from the copy: where it is not on this
        // move's board, the move is played again (same dice, same board).
        // The `greedy` look starts from the mark itself.
        let on = stand;
        if (search.leaf === "ai" && standsOn !== k) {
          on = (await play(mark, pick)) ?? stand;
        }
        // Played past, the copy is on no move's board any more.
        standsOn = search.leaf === "none" ? standsOn : -1;
        const extra = await past(mark, pick, on);
        maxLeaf = Math.max(maxLeaf, extra.dealt);
        const lost = extra.at.finished && extra.at.won === false;
        out[k] = whole({
          worth: worthOf(sum + extra.dealt, extra.at),
          end: lost ? { won: false, turn: extra.at.turn } : null,
          steps: here,
        });
        note(k, {
          dealt: step,
          sum,
          leaf: extra.dealt,
          worth: out[k]!.worth,
          state: "leaf",
          ...(lost && { won: false, endTurn: extra.at.turn }),
        });
      } else on.push({ k, sum, here, at: stand });
    }
    on.sort((a, b) => b.sum - a.sum);
    for (const { k, sum, here, at } of on) {
      // What the cast alone is worth: the move's worth only where no line
      // under it is played (it was cut, or no move there was taken) — never
      // a rival to them, as a pace that a loss deeper down ends would be.
      out[k] = { worth: worthOf(sum, at), end: null, steps: here };
      const step = sum - dealt;
      if (beaten(sum, left - 1)) {
        cuts += 1;
        deeper = true;
        note(k, { dealt: step, sum, worth: out[k]!.worth, state: "cut" });
        continue;
      }
      // The move's board came with its try: the moves under it are known
      // before it is played, so playing it, keeping its point and trying
      // them is one request (`playThenMany`).
      const board = at.stop === "ours" ? at.snapshot : null;
      const next = board ? activeAlly(board) : null;
      if (!board || !next) {
        note(k, { dealt: step, sum, worth: out[k]!.worth, state: "stopped", stop: at.stop });
        continue;
      }
      const kit = await loadKit(next.type_id).catch((): PlanSkill[] => []);
      const childPicks = movesFor(next, board, kit).map((mv) => pickOf(mv.skill, mv.target));
      const r = await playThenMany(mark, picks[k]!, childPicks, "cast", lastCast(left - 1));
      const kids: TreeNode[] | null = nodes ? [] : null;
      const under = await expand(board, next, childPicks, left - 1, here, sum, r.mark, kids, {
        stands: r.stands,
        at: r.at,
      });
      let best: Found | null = null;
      for (const f of under) if (f && (!best || foundOrder(f, best) > 0)) best = f;
      if (best) out[k] = best;
      note(k, { dealt: step, sum, worth: out[k]!.worth, state: "inner", kids: kids ?? [] });
    }
    return out;
  };
  let found: (Found | null)[] = [];
  let depth = 0;
  const tree: TreeLevel[] | null = record != null ? [] : null;
  /** Recorded past the time: no level is cut by it. */
  const untimed = tree != null && record! > 0;
  /** Recorded past the time: the timed search would still be playing levels. */
  let timedOn = true;
  try {
    for (let d = 1; d <= (untimed ? Infinity : search.maxDepth); d++) {
      // Up to the least depth every level is played whole, whatever the
      // time: depth 1 is the move played now, the rest the Settings ask for.
      due = untimed || d <= Math.max(1, search.minDepth) ? Infinity : deadline;
      deeper = false;
      top = null;
      level = d;
      // No pace from the battle yet: the first level's lines give it, for
      // every level after (the first is judged by what it dealt).
      if (!pace && d === 2 && paceSamples.length) {
        const dealt = paceSamples.reduce((a, x) => a + x.dealt, 0);
        const time = paceSamples.reduce((a, x) => a + x.time, 0);
        // Battle time per boss turn off the lines that read the boss's clock
        // alone: a line without it would add time and no boss turns.
        const withBoss = paceSamples.filter((x) => x.boss != null);
        const bossTime = withBoss.reduce((a, x) => a + x.time, 0);
        const boss = withBoss.reduce((a, x) => a + x.boss!, 0);
        if (time > 0) pace = { perTime: dealt / time, perBoss: boss > 0 ? bossTime / boss : null };
      }
      const began = Date.now();
      const casted = casts;
      uncap(UNCAP_LEASE_MS);
      // The level before's best first: its line cuts the most.
      const order = moves
        .map((_, i) => i)
        .sort((a, b) => {
          const [x, y] = [found[a], found[b]];
          return x && y ? foundOrder(y, x) : (y ? 1 : 0) - (x ? 1 : 0);
        });
      const roots: TreeNode[] | null = tree ? [] : null;
      try {
        const got = await expand(
          snap,
          unit,
          order.map((i) => pickOf(moves[i]!.skill, moves[i]!.target)),
          d,
          [],
          0,
          start,
          roots,
        );
        const level: (Found | null)[] = moves.map(() => null);
        for (const [j, i] of order.entries()) level[i] = got[j]!;
        const ended = Date.now();
        if (tree) {
          const inMoves: TreeNode[] = [];
          for (const [j, i] of order.entries()) inMoves[i] = roots![j]!;
          tree.push({ depth: d, ms: ended - began, casts: casts - casted, roots: inMoves });
        }
        if (untimed) {
          // The timedOn search keeps a level that ended before the deadline
          // (or one up to the least depth), and stops after one that ended
          // past it; the recorded one plays on `record` levels more.
          const timed = timedLevel(d, ended, deadline, search);
          if (timedOn && timed.kept) {
            found = level;
            depth = d;
          }
          if (!timed.more) timedOn = false;
          if (!deeper || (!timedOn && d >= depth + record!)) break;
          continue;
        }
        found = level;
        depth = d;
      } catch (e) {
        if (e === TIME_UP) break;
        throw e;
      }
      if (!deeper || (d >= search.minDepth && Date.now() >= deadline)) break;
    }
  } finally {
    // The marks go with the restore: kept, every search would leave deep
    // copies of the battle held in the game.
    await api.shadowRestoreBare(session, start, false).catch(() => {});
  }
  return { found, depth, casts, cuts, spent, tree };
}

/** A recorded search (no time cut): whether the timed one would have kept
 *  level `d`, which ended at `ended` — a level up to the least depth always,
 *  a deeper one only if it ended before `deadline` — and whether it would
 *  have gone on to the next level. */
export function timedLevel(
  d: number,
  ended: number,
  deadline: number,
  s: Pick<DamageSearch, "minDepth" | "maxDepth">,
): { kept: boolean; more: boolean } {
  const kept = d <= s.maxDepth && (d <= Math.max(1, s.minDepth) || ended < deadline);
  return { kept, more: kept && !(d >= s.minDepth && ended >= deadline) && d < s.maxDepth };
}

/** A unit as a tree node draws her. */
const treeUnit = (u: BattleUnit, ours: number): TreeUnit => ({
  typeId: u.type_id,
  name: shortName(u),
  enemy: u.owner_id !== ours,
  id: u.id,
  ownerId: u.owner_id,
});

/** Who casts what on whom, for a tree node: faces and art by type id, the
 *  short names, the skill's A1..Ax slot. */
function castNames(
  from: BattleSnapshot,
  up: BattleUnit,
  pick: ShadowPick,
  /** Our side (an enemy's answer is cast by theirs). */
  ours = up.owner_id,
): Pick<TreeNode, "actor" | "skill" | "target" | "turn"> {
  const target = from.teams
    .flatMap((tm) => tm.units)
    .find((u) => u.id === pick.targetId && u.owner_id === pick.targetOwnerId);
  const badge = kitBadges(up).find((b) => b.skill.type_id === pick.skillTypeId);
  const skill = up.skills.find((sk) => sk.type_id === pick.skillTypeId);
  return {
    actor: treeUnit(up, ours),
    skill: {
      id: pick.skillTypeId,
      slot: badge?.label ?? null,
      name: skillName(skill?.name, pick.skillTypeId),
    },
    target: target ? treeUnit(target, ours) : null,
    turn: from.current_turn,
  };
}

/** The search's answer as BEST's: each move of the turn in hand judged by
 *  the best line under it, a battle won first; equal lines go to the
 *  shorter cooldown, so the big skill is kept. */
export function rankFound(
  moves: readonly Move[],
  found: readonly (Found | null)[],
): { moves: Judged[]; best: Judged | null; steps: TreeStep[]; end: LineEnd | null } {
  const judged = moves.map((mv, i) => {
    const pick = pickOf(mv.skill, mv.target);
    const f = found[i];
    const j: Judged = f
      ? {
          ...mv,
          outcome: {
            pick,
            rows: f.steps.flatMap((s) => s.rows ?? []),
            short: null,
            long: null,
            stop: f.end ? "end" : "turns",
            won: f.end?.won ?? null,
          },
          value: f.worth,
        }
      : { ...mv, outcome: unplayed(pick), value: null };
    return { j, f };
  });
  judged.sort((a, b) => (a.f && b.f ? foundOrder(b.f, a.f) : 0) || byWorth(a.j, b.j));
  const top = judged[0];
  return {
    moves: judged.map((x) => x.j),
    best: top?.f ? top.j : null,
    steps: top?.f?.steps ?? [],
    end: top?.f?.end ?? null,
  };
}

/** The line BEST shows for its answer (`MoveChoice.line`): the casts of
 *  `ours`'s side on `steps` — the searches play the enemy quick, with no rows
 *  for its moves — and how and on which battle turn the battle ended there. */
function answerLine(steps: readonly TreeStep[], ours: number, end: LineEnd | null): BestLineRows {
  return {
    rows: steps.flatMap((st) => st.rows ?? []).filter((r) => r.actorOwnerId === ours && !r.skipped),
    won: end?.won ?? null,
    ours,
    ...(end && { end: end.turn }),
  };
}

/** The line the last search chose, per battle played: the live one (by
 *  when it began) and each play-ahead session, which both start with none
 *  and so follow alike — a copy played from the first turn makes the casts
 *  the live battle will.
 *  ponytail: a play-ahead opened mid-battle starts with none while the live
 *  battle may be mid-line, so its first casts can differ from the live
 *  ones; hand it the live line when that shows. */
type Following = { steps: TreeStep[]; at: number; reach: number };
const following = new Map<string, Following>();
/** How the live battle's keys start; the rest is when it began. */
const LIVE_LINE = "live:";
const FOLLOWING_KEPT = 8;

/** The followed line's cast for `unit` on `snap`, where the battle came to
 *  the turn that line said she would be up on; null where it did not, the
 *  line's reach is played, or the cast is none she can make here. Steps the
 *  battle has passed — a turn with one move to make asks nobody — drop off. */
function followTree(
  key: string,
  unit: BattleUnit,
  snap: BattleSnapshot,
  moves: readonly Move[],
): Move | null {
  const f = following.get(key);
  if (!f) return null;
  while (f.at < f.reach && f.steps[f.at]!.turn < snap.current_turn) f.at += 1;
  const step = f.at < f.reach ? f.steps[f.at] : undefined;
  const mv =
    step?.turn === snap.current_turn && step.unitId === unit.id && step.ownerId === unit.owner_id
      ? moves.find((m) => samePick(pickOf(m.skill, m.target), step.pick))
      : undefined;
  if (!mv) {
    // Said in the log: a line that breaks is a line BEST foresaw wrong.
    if (step)
      devLog(
        `[best line] turn ${snap.current_turn}: the line broke — it had ${step.unitId}:${step.pick.skillTypeId} on turn ${step.turn}, ${unit.id} is up`,
      );
    following.delete(key);
    return null;
  }
  f.at += 1;
  return mv;
}

/** Follows `steps` under `key` from the second on, up to `reach`; the
 *  oldest line kept goes past `FOLLOWING_KEPT`. */
function setFollowing(key: string, steps: TreeStep[], reach: number): void {
  following.delete(key);
  if (following.size >= FOLLOWING_KEPT) following.delete(following.keys().next().value!);
  following.set(key, { steps, at: 1, reach });
}

/** One trial landed, in damage: more than any window deals. */
const TRIAL_WORTH = 1e12;

/** How deep BEST may nest at most: a BEST inside a move it tries searches
 *  again, one level less deep. */
const MAX_DEPTH = 3;

/** How long before a turn's clock runs out BEST plays (a 10 s clock leaves it 6.5 s). Reading the board and
 *  sending the move take the rest, and the app sees a turn after the game's
 *  clock began. */
export const CLOCK_MARGIN_MS = 3500;

/** How long a turn's search takes, in ms: a look for damage its setup's time,
 *  any other aim the Settings' own, unless the place has another
 *  (`MoveAdvisor.budgetMs`). A place's own turn clock (`placeTurnClockS`, the
 *  Abyss Devourer) cuts it `CLOCK_MARGIN_MS` short. */
export function turnBudgetMs(stageId: number, aim: Aim, m: AppConfig["battle_model"]): number {
  const set =
    aim !== "win"
      ? setupInUse(m).budget_ms
      : (providers.moveAdvisor.budgetMs(stageId) ?? m.pve_budget_ms);
  const clockS = placeTurnClockS(stageId);
  return clockS == null ? set : Math.min(set, clockS * 1000 - CLOCK_MARGIN_MS);
}

/** When a turn's answer is due (`Date.now()` time), `budget` ms on. A turn
 *  clock runs from when the turn was seen (`turnAt`): reading the board and the
 *  plan is on it too. Anywhere else from `now`. */
export function turnDue(
  clocked: boolean,
  budget: number,
  turnAt: number | undefined,
  now: number,
): number {
  return (clocked ? (turnAt ?? now) : now) + budget;
}

/** The damage search a turn runs: under a place's turn clock only the first
 *  level is played past the time — a least depth of 4 played on whatever the
 *  clock said, and the game's Auto took the turn. */
export function clockedSearch(stageId: number, s: DamageSearch): DamageSearch {
  return placeTurnClockS(stageId) != null ? { ...s, minDepth: 1 } : s;
}

/** A turn as a search of its own is handed it (`TurnSearch`). */
export type SearchTurn = {
  /** The copy it stands on. */
  session: number;
  unit: BattleUnit;
  kit: readonly PlanSkill[];
  moves: readonly Move[];
  picks: readonly ShadowPick[];
  aim: Aim;
  model: KindModel;
  /** The waves of the stage. */
  waves: number;
  /** The time left, in ms. */
  left: () => number;
  /** Whether each move's lines are kept for its tree. */
  recording: boolean;
};

/** A search that takes a turn over (`MoveAdvisor.turnSearch`). */
export type TurnSearch = {
  /** Its time, in ms from when the turn was seen. */
  budgetMs: number;
  /** An answer already under way for this very turn, due at `due`. */
  underWay: (unit: BattleUnit, live: LiveRows, aim: Aim, due: number) => Promise<BestAnswer | null>;
  search: (turn: SearchTurn) => Promise<{
    answer: BestAnswer;
    levels: BestLevel[];
    /** The lines played under each move, by `moveKey`. */
    lines?: ReadonlyMap<string, Replied>;
  }>;
};

export type BestOpts = {
  /** The plan our side plays by after the move tried; absent = the game's
   *  Auto plays it. */
  plan?: TeamPlan | null;
  /** How deep a BEST inside the plan may search again (0 = it does not:
   *  our side plays Auto after the move). Absent = as deep as time allows. */
  depth?: number;
  /** When the answer is due (`Date.now()` time); absent = the time per turn
   *  from now. */
  deadline?: number;
  /** The game's clock on this turn, in seconds, where it runs one. */
  turnClockS?: number;
  /** When the turn on that clock was seen (`Date.now()` time): the clock,
   *  and so the answer's time, counts from there; absent = from now. */
  turnAt?: number;
  /** The answer's due time as a holder the caller may move while the
   *  search runs, read at every level; in place of
   *  `deadline`. */
  due?: { at: number };
  /** What to aim for; absent = what the plan's battle goal reads
   *  (`TeamPlan.aim`), else what the stage is scored by (`aimOf`). */
  aim?: Aim;
  /** Searched ahead for the live battle on a copy (`src/bestAhead.ts`):
   *  its tree is recorded as a live turn's would be, and rides on the
   *  answer (`BestAnswer.tree`) until the live turn plays it. */
  record?: boolean;
  /** Moves the game refused this turn: not tried again. The line that held
   *  one is dropped with it (`followTree`). */
  refused?: readonly ShadowPick[];
};

/**
 * The best move for `unit` on `snap`, tried on the shadow: on `session`
 * where a play-ahead stands (a turn the live battle has not reached), else
 * on a shadow of the live battle opened for it and closed after. Null when
 * the champion can make no move, or the shadow could not be asked.
 *
 * DEEPER WHILE TIME ALLOWS: first every move with the
 * game's Auto playing our side after it, with all the time there is. With a
 * plan and time left over, again with the plan playing our side, a BEST inside
 * it searching one level less deep; one level deeper again while the time
 * left is twice what the last level took. The deepest answer is played.
 */
export async function bestMove(
  unit: BattleUnit,
  snap: BattleSnapshot,
  session: number | null,
  opts: BestOpts = {},
): Promise<BestAnswer | null> {
  const corpusKit = await loadKit(unit.type_id).catch((): PlanSkill[] => []);
  const refused = opts.refused ?? [];
  const moves = movesFor(unit, snap, corpusKit).filter(
    (m) => !refused.some((r) => samePick(r, pickOf(m.skill, m.target))),
  );
  // Whatever is played now, the line went on from a cast that never came.
  if (refused.length && session == null)
    for (const key of [...following.keys()]) if (key.startsWith(LIVE_LINE)) following.delete(key);
  if (!moves.length) return null;
  // One move is no choice: it is played without a shadow (one skill ready on
  // one enemy still took the whole time).
  if (moves.length === 1) {
    const only: Judged = {
      ...moves[0]!,
      outcome: { ...unplayed(pickOf(moves[0]!.skill, moves[0]!.target)), stop: "budget" },
      value: null,
    };
    return { moves: [only], best: only };
  }
  // A shadow's board carries no setup: the stage is the live fight's.
  const fights = snap.setup ? [] : await api.recorderFights().catch((): FightMeta[] => []);
  const stageId = snap.setup?.stage_id ?? fights[fights.length - 1]?.stage_id ?? 0;
  const aim = opts.aim ?? opts.plan?.aim ?? aimOf(stageId);
  const live = session == null ? await liveRows(fights) : null;
  // The line the last search chose is played on without a search — and
  // before an answer searched ahead, which a copy of this battle never has.
  const treeKey = session == null ? `${LIVE_LINE}${live?.started ?? 0}` : `session:${session}`;
  // A module may take the turn over; the app's own lines are none of its.
  const own = providers.moveAdvisor.turnSearch(stageId, opts);
  if (!own) {
    const mv = followTree(treeKey, unit, snap, moves);
    if (mv) {
      devLog(`[best line] turn ${snap.current_turn}: played the line the search chose`);
      const judged: Judged = {
        ...mv,
        outcome: { ...unplayed(pickOf(mv.skill, mv.target)), stop: "turns" },
        value: null,
      };
      return { moves: [judged], best: judged, aim };
    }
  }
  // Searched ahead while the enemy was up (`src/bestAhead.ts`): where the
  // battle came to the board that search played to, its answer stands.
  // Its move must still be one the champion can make here: a row names its
  // target by kind, so twins (or a roll the shadow made otherwise) can meet
  // a board where that skill or target is gone.
  const underWay =
    live && own
      ? await own.underWay(unit, live, aim, (opts.turnAt ?? Date.now()) + own.budgetMs)
      : null;
  const ahead = underWay ?? (live && takeAhead(unit, live, aim, snap.current_turn));
  const aheadBest = ahead?.best;
  const aheadPick = aheadBest && pickOf(aheadBest.skill, aheadBest.target);
  const legal =
    aheadPick != null && moves.some((m) => samePick(pickOf(m.skill, m.target), aheadPick));
  if (live && ahead && aheadBest && legal) {
    // Said in the log (console → ruestmeister.log): how often the search ahead
    // is met is what says whether it earns its shadow time.
    console.info(`[best ahead] turn ${snap.current_turn}: played the answer searched ahead`);
    if (aim === "win") foresee(live, aheadBest.outcome);
    // Its search is how this turn was decided: its tree is kept now.
    if (ahead.tree) keepTree(ahead.tree);
    // Its line starts with the move played now, as a live search's would.
    if (ahead.line) showLine(live, ahead.line);
    return ahead;
  }
  // On the live battle, the line the last answer foresaw: while every move
  // since went as it said, its next move is played without a search. Not
  // for damage: its window ends a few turns on, and each turn looks again.
  // A search of its own looks again too: it judged one cast, not a line.
  const followed = !own && live && aim === "win" && follow(unit, moves, live);
  if (followed) {
    console.info(`[best] turn ${snap.current_turn}: played the line foreseen last turn`);
    return followed;
  }
  // A live turn's own search, in the log: with the lines above, every live
  // turn of BEST says which way it went. Release builds too — one line per
  // live turn, and the only evidence of where a slow turn's time went (one account's
  // turns took 60 s+ at 20 s per turn).
  // The time counts from here, so opening the copy is in it.
  const began = Date.now();
  const searched = (found: BestAnswer): BestAnswer => {
    // A search that tried each move alone is recorded as its one level: the
    // trees are every place's, not the lines' only.
    const a =
      recording && !found.tree && found.moves.length
        ? {
            ...found,
            tree: treeDoc(began, snap, unit, aim, budget, config, {
              search: null,
              extra: 0,
              timedDepth: 1,
              chosen: found.best ? found.moves.indexOf(found.best) : null,
              levels: [
                flatLevel(snap, unit, found.moves, Date.now() - began, (j) =>
                  replied.get(moveKey(j)),
                ),
              ],
              passes: found.levels,
              cut: found.cut,
            }),
          }
        : found;
    // The live turn's own search is the turn: its tree is kept now.
    if (session == null && a.tree) keepTree(a.tree);
    if (live && a.line) showLine(live, a.line);
    if (live)
      console.info(
        `[best] turn ${snap.current_turn}: searched ${a.moves.length} skill casts in ${Date.now() - began} ms` +
          (a.levels ? `, ${a.levels.length} levels` : ""),
      );
    return a;
  };
  const config = await api.getConfig();
  // Best move's search trees (Settings › Best move): the live battle's own
  // turns only — its turn's own search, or one made ahead for it
  // (`opts.record`); any other copy's search (a play-ahead,
  // `battle.copyFight`) is no turn of the fight it would be kept with.
  const trees = config.battle_model.trees;
  const recording = trees.record && (session == null || opts.record === true);
  // The lines a search of its own played under each move, by `moveKey`.
  let replied: ReadonlyMap<string, Replied> = new Map();
  // The time per turn covers it all: opening a shadow of the live battle
  // replays what was recorded since the last open (the live base, the whole
  // battle on the first), and that comes off what the moves may take.
  const set = own?.budgetMs ?? turnBudgetMs(stageId, aim, config.battle_model);
  const clockMs = opts.turnClockS == null ? Infinity : opts.turnClockS * 1000 - CLOCK_MARGIN_MS;
  const budget = Math.min(set, clockMs);
  // A turn clock runs from when the turn was seen (`turnAt`), not from
  // here: reading the board and the plan before the search is on it too.
  const clocked = opts.turnClockS != null || placeTurnClockS(stageId) != null;
  const due = opts.due ?? {
    at: opts.deadline ?? turnDue(clocked, budget, opts.turnAt, Date.now()),
  };
  const deadline = due.at;
  const left = () => Math.max(0, due.at - Date.now());
  const picks: ShadowPick[] = moves.map((m) => pickOf(m.skill, m.target));
  const plan = opts.plan?.nodes.length ? opts.plan : null;
  const maxDepth = plan ? Math.min(opts.depth ?? MAX_DEPTH, MAX_DEPTH) : 0;
  let open: number | null = null;
  let leased = false;
  try {
    if (session == null) {
      liveHolders += 1;
      const stand = await api.shadowOpen();
      open = stand.session;
      const up = stand.snapshot;
      if (
        stand.stop !== "ours" ||
        up?.active_hero_id !== unit.id ||
        up.active_hero_owner_id !== unit.owner_id
      )
        return null;
    }
    const at = session ?? open!;
    leased = true;
    uncapHolders += 1;
    uncap(UNCAP_LEASE_MS);
    const [model, book] = await Promise.all([boardModelFor(config), stageBook()]);
    const kindModel = model[kindOf(stageId)];
    const waves = stageWaves(book, stageId);
    if (own && aim === "win") {
      const found = await own.search({
        session: at,
        unit,
        kit: corpusKit,
        moves,
        picks,
        aim,
        model: kindModel,
        waves,
        left,
        recording,
      });
      replied = found.lines ?? replied;
      const chosen = found.answer.best;
      if (live && chosen && aim === "win") foresee(live, chosen.outcome);
      const { line } = lineOf(chosen);
      return searched({
        ...found.answer,
        levels: found.levels,
        aim,
        // Each move was played on by one way of playing only: no loss is proven.
        ...(line && { line: line.won ? line : { ...line, open: true as const } }),
      });
    }
    const guide = guideFor(kindModel, book, stageId, aim);
    // No turn of ours in the copy is the game's Auto's, whatever the aim.
    // Every try on the fight's own dice: the copy foresees the live fight,
    // and a try with other luck shows one that never comes.
    if (!own && aim !== "win") {
      const search = clockedSearch(
        stageId,
        damageSearchOverride ?? damageSearchOf(setupInUse(config.battle_model).damage),
      );
      const s = await damageSearch(
        at,
        unit,
        snap,
        moves,
        guide,
        search,
        deadline,
        recording ? (trees.deeper ? SEARCH_TREE_EXTRA : 0) : null,
      );
      // A part's bytes a cast, in KB.
      const kb = (x: number) => Math.round(x / Math.max(1, s.spent.moves) / 1024);
      devLog(
        `[best damage] turn ${snap.current_turn}: ${s.depth} deep, ${s.casts} skill casts tried, ${s.cuts} lines cut, leaf ${search.leaf} ${search.leafN}, ${Date.now() - began} ms` +
          ` (casts ${ms(s.spent.cast)} of it ${ms(s.spent.engine)} in the backend: our cast with the put-back ${ms(s.spent.ours)} (copies ${ms(s.spent.restore)}: state ${ms(s.spent.copyState)}, statistics ${ms(s.spent.copyStats)}, record ${ms(s.spent.copyRecord)}; casts ${ms(s.spent.castPart)}, results ${ms(s.spent.results)}, payloads ${ms(s.spent.payload)}, parsing ${ms(s.spent.parse)}, waiting ${ms(s.spent.wait)}, ${kb(s.spent.bytes)} KB a cast: results ${kb(s.spent.bytesResults)}, payloads ${kb(s.spent.bytesPayload)}, enemy ${kb(s.spent.bytesEnemy)}, board ${kb(s.spent.bytesBoard)}), enemy ${ms(s.spent.enemy)}, arrivals ${ms(s.spent.arrivals)}, board ${ms(s.spent.board)}, rows ${ms(s.spent.rows)}, ${s.spent.moves} moves; marks ${ms(s.spent.mark)}, leaves ${ms(s.spent.leaf)})`,
      );
      const answer = rankFound(moves, s.found);
      if (answer.best) {
        const best = answer.best;
        const bestPick = pickOf(best.skill, best.target);
        const chosen = moves.findIndex((m) => samePick(pickOf(m.skill, m.target), bestPick));
        const tree =
          s.tree &&
          treeDoc(began, snap, unit, aim, budget, config, {
            search,
            extra: trees.deeper ? SEARCH_TREE_EXTRA : 0,
            timedDepth: s.depth,
            chosen: chosen >= 0 ? chosen : null,
            levels: s.tree,
          });
        setFollowing(treeKey, answer.steps, followOf(answer.steps.length, search));
        return searched({
          moves: answer.moves,
          best: answer.best,
          aim,
          line: answerLine(answer.steps, unit.owner_id, answer.end),
          ...(tree && { tree }),
        });
      }
    }
    if (aim === "win") {
      const line = await searchChain(at, unit, snap, guide, deadline, recording);
      if (line.answer.best) {
        const tree =
          line.tree &&
          treeDoc(began, snap, unit, aim, budget, config, {
            search: null,
            extra: 0,
            timedDepth: line.tree.level.depth,
            chosen: line.tree.chosen,
            levels: [line.tree.level],
          });
        keepLine(treeKey, line.steps, line.settled);
        return searched({
          ...line.answer,
          aim,
          line: {
            ...answerLine(line.steps, unit.owner_id, line.end),
            ...(!line.settled && { open: true as const }),
          },
          ...(tree && { tree }),
        });
      }
    }
    if (aim !== "win") {
      // Nothing found to play, or the turn is another search's (it looks for a
      // win only): each move played on by the game's
      // Auto for the champion's own window.
      const window = damageWindow(unit, DAMAGE_EXTRA_TURNS);
      const outcomes = await api.shadowMoves(at, picks, MAX_MOVES, Math.floor(left()), window);
      const ranked = rankDamage(moves, outcomes, unit, window, 1, aim === "trials");
      return searched({ ...ranked, aim, ...lineOf(ranked.best) });
    }
    const rank = (outcomes: MoveOutcome[]) => rankMoves(moves, outcomes, kindModel, waves);
    let from = Date.now();
    // The whole time, not a share of it: a try cut short is judged by its
    // board, not by how soon it wins, and the plan's level is no better
    // than a first answer that never saw the end
    // (a third of 3 s cut every try, and BEST won slower than the Auto it
    // tried). A battle short enough leaves time over for the plan's level.
    const first = Math.floor(left());
    // A level deeper is kept only where it saw as many battles to their end:
    // one cut short by the time is a guess about fewer turns. A try stopped
    // because another won sooner is decided too: it cannot be the best.
    const decided = (a: BestAnswer) =>
      a.moves.filter((m) => m.outcome.won != null || m.outcome.stop === "beaten").length;
    let answer = rank(await api.shadowMoves(at, picks, MAX_MOVES, first));
    let took = Date.now() - from;
    const levels: BestLevel[] = [{ depth: 0, ms: took, decided: decided(answer), kept: true }];
    for (let depth = 1; plan && depth <= maxDepth && left() > 2 * took; depth++) {
      from = Date.now();
      const deeper = { ...rank(await planTries(at, picks, plan, depth - 1, deadline)), depth };
      took = Date.now() - from;
      const kept = decided(deeper) >= decided(answer);
      levels.push({ depth, ms: took, decided: decided(deeper), kept });
      if (!kept) break;
      answer = deeper;
    }
    const chosen = answer.best;
    if (live && chosen) foresee(live, chosen.outcome);
    // Each move was played on by one way of playing only: no loss is proven.
    const { line } = lineOf(chosen);
    return searched({
      ...answer,
      levels,
      aim,
      ...(line && { line: line.won ? line : { ...line, open: true as const } }),
    });
  } finally {
    if (leased && --uncapHolders === 0) uncap(0);
    if (open != null) await api.shadowClose(open).catch(() => {});
    if (session == null) liveHolders -= 1;
  }
}

/** A recorded search as the search-tree window reads it. */
function treeDoc(
  at: number,
  snap: BattleSnapshot,
  unit: BattleUnit,
  aim: Aim,
  budgetMs: number,
  config: AppConfig,
  /** The damage search's Settings (null: a search to win), and its tree. */
  t: {
    search: DamageSearch | null;
    extra: number;
    timedDepth: number;
    chosen: number | null;
    levels: TreeLevel[];
    passes?: BestLevel[];
    cut?: true;
  },
): SearchTreeDoc {
  const { search } = t;
  return {
    format: SEARCH_TREE_FORMAT,
    at,
    turn: snap.current_turn,
    actor: treeUnit(unit, unit.owner_id),
    aim,
    budgetMs,
    search: search && {
      leaf: search.leaf,
      leafN: search.leafN,
      minDepth: search.minDepth,
      maxDepth: Number.isFinite(search.maxDepth) ? search.maxDepth : null,
      follow: search.follow,
      followFromEnd: search.followFromEnd,
      score: search.score,
      slack: search.slack,
    },
    overridden: search != null && damageSearchOverride != null,
    settings: config.battle_model,
    extra: t.extra,
    timedDepth: t.timedDepth,
    chosen: t.chosen,
    levels: t.levels,
    ...(t.passes && { passes: t.passes }),
    ...(t.cut && { cut: t.cut }),
  };
}

/** Keeps a tree with the fight being fought; a failed write is only said
 *  in the log — the battle goes on. */
function keepTree(doc: SearchTreeDoc): void {
  api.searchTreeSave(doc).catch((e: unknown) => console.warn("[search tree]", e));
}

// ─── The line shown while BEST plays ───────────────────────────────────────

/** The line the last live search chose: what BEST
 *  plays the rest by, shown on the Turns card while it does — its rows from
 *  the live row `from` on, in the battle that began at `started`, and who
 *  won it (null: the time cut it short). A turn that follows a line already
 *  found keeps the one shown; the card drops what landed as said. */
export type ShownLine = BestLineRows & { started: number; from: number };
let shownLine: ShownLine | null = null;
const lineWatchers = new Set<() => void>();

/** The line a move judged alone leads into: its own rows. */
const lineOf = (j: Judged | null): Pick<BestAnswer, "line"> =>
  j ? { line: { rows: j.outcome.rows, won: j.outcome.won } } : {};

function showLine(live: LiveRows, line: BestLineRows): void {
  shownLine = { ...line, started: live.started, from: nextRow(live) };
  for (const w of lineWatchers) w();
}

/** `useSyncExternalStore`'s pair for the line shown. */
export function watchShownLine(w: () => void): () => void {
  lineWatchers.add(w);
  return () => {
    lineWatchers.delete(w);
  };
}
export const shownLineNow = (): ShownLine | null => shownLine;

/** Why a shown line stopped holding: `key` names the line (once per line —
 *  a line that ran out stays out on every move after), `text` says what
 *  landed against what the line said. */
export type LineBreak = { key: string; text: string };

/** How `line` meets the live battle `history` of the battle that began at
 *  `started`: the rows still ahead, or, when what landed since it was found
 *  is not the line's own first rows, why it broke (no line: neither). */
export function matchLine(
  line: ShownLine | null,
  started: number,
  history: readonly HistoryEntry[],
): { ahead: HistoryEntry[] | null; broke: LineBreak | null } {
  if (!line || line.started !== started) return { ahead: null, broke: null };
  // Only the engine's own rows: the line is the copy's engine rows, and a
  // row read off a snapshot diff has no row there to match (as `carry`).
  // A line of only our casts (`ours`) is met by our casts alone.
  const landed = history.filter(
    (e) =>
      e.exact &&
      e.index >= line.from &&
      (line.ours == null || (e.actorOwnerId === line.ours && !e.skipped)),
  );
  if (landed.length > line.rows.length) {
    return { ahead: null, broke: lineBreak(line, landed.length, "ran out", null, null) };
  }
  const at = landed.findIndex((e, i) => !sameMove(e, line.rows[i]!));
  if (at >= 0) {
    const broke = lineBreak(line, at, "went another way", landed[at]!, line.rows[at]!);
    return { ahead: null, broke };
  }
  return { ahead: line.rows.slice(landed.length), broke: null };
}

/** The rows of `line` still ahead (`matchLine`), null once it no longer holds. */
export const lineAhead = (
  line: ShownLine | null,
  started: number,
  history: readonly HistoryEntry[],
): HistoryEntry[] | null => matchLine(line, started, history).ahead;

function lineBreak(
  line: ShownLine,
  at: number,
  why: string,
  landed: HistoryEntry | null,
  said: HistoryEntry | null,
): LineBreak {
  const row = (e: HistoryEntry | null) =>
    e
      ? `turn ${e.turn} ${e.actorOwnerId}:${e.actorId} skill ${e.skillTypeId} on ${e.targetTypeId}${e.skipped ? " skipped" : ""}`
      : "-";
  return {
    key: `${line.started}:${line.from}:${line.rows.length}`,
    text: `[best line] shown line ${why} at its row ${at} of ${line.rows.length}: landed ${row(landed)}; said ${row(said)}`,
  };
}

/** Puts why the line shown stopped holding in the log, once per line
 *  (the line went after the enemy's first turn).
 *  Called from an effect, never while rendering. */
let saidBreak = "";
export function sayLineBreak(broke: LineBreak): void {
  if (broke.key === saidBreak) return;
  saidBreak = broke.key;
  console.info(broke.text);
}

/** The try the last live answer chose: the moves it foresaw from the live
 *  row `from` on, in the battle that began at `started`. */
let foreseen: { started: number; from: number; outcome: MoveOutcome } | null = null;

/** Keeps `outcome` as the line the live battle is foreseen to play from
 *  where `live` stands (`follow`). */
function foresee(live: LiveRows, outcome: MoveOutcome): void {
  foreseen = { started: live.started, from: nextRow(live), outcome };
}

/** The index the live battle's next move will be recorded at. */
export function nextRow(live: LiveRows): number {
  const last = live.rows[live.rows.length - 1];
  return last ? last.index + 1 : 0;
}

/** The live battle's moves, and when it began. */
export type LiveRows = { started: number; rows: HistoryEntry[] };

/** An answer BEST found ahead (`src/bestAhead.ts`): for `unit`, aiming
 *  for `aim`, once the live battle of `started` has played `rows` from its
 *  row `from` on. */
export type Ahead = {
  started: number;
  from: number;
  rows: HistoryEntry[];
  unitId: number;
  ownerId: number;
  aim: Aim;
  answer: BestAnswer;
};

let aheads: Ahead[] = [];

/** Whether a search ahead found for (`a`) is the turn `unit` is up on:
 *  the same battle and aim, and every live move since its point one its
 *  search played, and nothing more. */
export function meetsAhead(
  a: Omit<Ahead, "answer" | "aim"> & { aim?: Aim },
  unit: BattleUnit,
  live: LiveRows,
  aim: Aim,
): boolean {
  if (a.started !== live.started || (a.aim != null && a.aim !== aim)) return false;
  if (a.unitId !== unit.id || a.ownerId !== unit.owner_id) return false;
  const since = live.rows.filter((r) => r.index >= a.from);
  return since.length === a.rows.length && since.every((r, i) => sameMove(r, a.rows[i]!));
}

/** Keeps an answer found ahead for the turn it was found for. */
export function keepAhead(a: Ahead): void {
  aheads.push(a);
}

/** The answer found ahead for `unit` where every live move since its point
 *  is one its search played, and nothing more; the rest go — a turn of ours
 *  came, so none of them can be met again. */
export function takeAhead(
  unit: BattleUnit,
  live: LiveRows,
  aim: Aim,
  turn: number,
): BestAnswer | null {
  // One the time cut short is searched again with this turn's own clock.
  const hit = aheads.find((a) => !a.answer.cut && meetsAhead(a, unit, live, aim));
  if (!hit)
    devLog(
      aheads.length
        ? `[best ahead] turn ${turn}: ${aheads.length} turns searched ahead, the battle went another way`
        : `[best ahead] turn ${turn}: nothing searched ahead`,
    );
  aheads = [];
  return hit?.answer ?? null;
}

/** The live battle's moves, and when it began; null when none is recorded.
 *  `known`: the recorder's battles where they were already read. */
export async function liveRows(known: FightMeta[] = []): Promise<LiveRows | null> {
  const fights = known.length ? known : await api.recorderFights().catch((): FightMeta[] => []);
  const fight = fights[fights.length - 1];
  if (!fight) return null;
  // Read ON from the rows read before, never the whole fight: a search
  // asks every turn of ours, and a whole 2000-turn Hydra was megabytes
  // across the bridge each time.
  const rows = await rowsOf(fight.index, fight.started_ms);
  return rows ? { started: fight.started_ms, rows } : null;
}

/** How many moves of a foreseen line are played without a new search: all
 *  of one that saw the battle's end, the first half of one the time cut
 *  short. A cut line saw no end, so followed to its
 *  last move the next search starts with nothing foreseen — from its middle
 *  that search sees as far again, and may find the win the line missed. */
export function followReach(outcome: Pick<MoveOutcome, "rows" | "won">): number {
  return outcome.won != null ? outcome.rows.length : Math.ceil(outcome.rows.length / 2);
}

/**
 * The foreseen line's next move for `unit`, where every live move since it
 * was chosen is the one it foresaw (what went as
 * foreseen needs no second search). A search then could only find a win as
 * soon or sooner; the line keeps the one it found. Null where the battle
 * went another way, the line ran out (`followReach`), or its target is not
 * one unit.
 */
function follow(
  unit: BattleUnit,
  moves: readonly Move[],
  live: { started: number; rows: HistoryEntry[] },
): BestAnswer | null {
  const f = foreseen;
  if (!f || f.started !== live.started) return null;
  const said = f.outcome.rows;
  const since = live.rows.filter((r) => r.index >= f.from);
  if (since.length >= followReach(f.outcome) || !since.every((r, i) => sameMove(r, said[i]!)))
    return null;
  const next = said[since.length]!;
  if (next.actorId !== unit.id || next.actorOwnerId !== unit.owner_id) return null;
  const ofSkill = moves.filter((m) => m.skill.type_id === next.skillTypeId);
  // A skill tried on one target does the same on any; else the row names
  // the target by its kind, and two of one kind leave it open.
  const aimed =
    ofSkill.length === 1 ? ofSkill : ofSkill.filter((m) => m.target.type_id === next.targetTypeId);
  if (aimed.length !== 1) return null;
  const left = said.slice(since.length);
  const mv = aimed[0]!;
  const judged: Judged = {
    ...mv,
    outcome: { ...f.outcome, rows: left },
    value: null,
  };
  return { moves: [judged], best: judged };
}

/**
 * Each of `picks` played on `session` to the battle's end, our side by
 * `plan` after it — a BEST in it searching `depth` levels deep — while the
 * move's share of the time to `deadline` lasts, or as many moves as an
 * earlier pick won in. The shadow is built again where it stood before each
 * move, and after the last.
 */
async function planTries(
  session: number,
  picks: readonly ShadowPick[],
  plan: TeamPlan,
  depth: number,
  deadline: number,
): Promise<MoveOutcome[]> {
  const mark = await api.shadowMark(session);
  const readsEstimates = planReadsEstimates(plan);
  const out: MoveOutcome[] = [];
  // The fewest moves a try has won in: a later try stops there, as it can
  // win no sooner (`shadow_moves` does the same).
  let beat = MAX_MOVES;
  const keep = (o: MoveOutcome) => {
    out.push(o);
    if (o.won === true) beat = Math.min(beat, Math.max(1, o.rows.length));
  };
  try {
    for (const [i, pick] of picks.entries()) {
      const until = Date.now() + Math.max(0, deadline - Date.now()) / (picks.length - i);
      if (i > 0) await api.shadowRestore(session, mark, true);
      let stand: ShadowStand;
      try {
        stand = await api.shadowAdvance(session, pick, 0);
      } catch {
        out.push(unplayed(pick));
        continue;
      }
      const rows: HistoryEntry[] = [...stand.rows];
      // The boards of our turns in this try: what an "ever" condition reads.
      // ponytail: no casts or elapsed time, so a plan reading those decides
      // as if none were made; carry them like playAhead does if one needs it.
      const timeline: BattleSnapshot[] = [];
      let short: Board | null = null;
      let gaveUp = false;
      let nested: MoveOutcome | null = null;
      while (stand.stop === "ours" && stand.snapshot) {
        const board = stand.snapshot;
        timeline.push(board);
        short ??= await api.shadowBoard(session);
        const actor = activeAlly(board);
        if (!actor || Date.now() >= until || rows.length >= beat) break;
        const { allies, enemies } = evalTeams(board);
        const estimates = readsEstimates ? await exactOn(actor, enemies, allies, session) : null;
        const fight: FightContext = {
          timeline,
          elapsedS: null,
          outcome: null,
          trials: trialStateOf(stand.trials),
        };
        const word = await decideTurn(actor, board, plan, {
          estimates,
          fight,
          session,
          // All this try has left: a BEST here plays each of its moves on
          // itself, and the one it chooses is how this try ends (below).
          best: { depth, deadline: until },
        });
        if (word.kind === "giveup") {
          gaveUp = true;
          break;
        }
        // A BEST here played each of its moves on already, the plan after
        // them: the one it chose is how this try goes on from here.
        if (word.best?.best) {
          nested = word.best.best.outcome;
          rows.push(...nested.rows);
          break;
        }
        const next = word.kind === "cast" ? pickOf(word.skill, word.target) : null;
        // An Auto step for the rest: the game's Auto plays this try out, in
        // chunks, so the try's deadline still holds.
        if (word.kind === "auto" && word.rest === true) {
          const auto = await autoRestTo(session, next, until);
          stand = auto.stand;
          rows.push(...auto.rows);
          break;
        }
        stand = await api.shadowAdvance(session, next, 0);
        rows.push(...stand.rows);
      }
      if (nested) {
        keep({ ...nested, pick, rows, short: short ?? nested.short });
        continue;
      }
      // Anything else (overtaken, stopped, an error) ends the ask. `budget`:
      // an Auto rest ran out of this try's time, the fight still open.
      const open = stand.stop === "ours" || stand.stop === "budget";
      if (!open && stand.stop !== "end" && stand.stop !== "cap")
        throw new Error(`BEST could not play on: ${stand.stop}`);
      const ended = gaveUp || !open;
      const long = await api.shadowBoard(session).catch(() => null);
      keep({
        pick,
        rows,
        short: short ?? long,
        long,
        stop: ended
          ? "end"
          : rows.length >= MAX_MOVES
            ? "moves"
            : rows.length >= beat
              ? "beaten"
              : "budget",
        // The plan's GIVE UP gives the battle up, and the turn cap loses it.
        won: gaveUp || stand.stop === "cap" ? false : ended ? stand.won : null,
      });
    }
  } finally {
    await api.shadowRestore(session, mark, false);
  }
  return out;
}

/** What a move played ahead keeps of BEST's answer: how many moves it tried,
 *  and the one that came next. */
export function bestSummary(best: BestAnswer): NonNullable<MoveChoice["best"]> {
  const next = best.moves.find(
    (m) => m !== best.best && (m.value != null || m.outcome.won != null),
  );
  return {
    tried: best.moves.length,
    next: next
      ? { skill: next.skill.name ?? `A${next.liveIndex + 1}`, target: fullName(next.target) }
      : null,
  };
}

/** A move played ahead that BEST chose, in words for the row's hover. */
export function bestLine(t: TranslateFn, best: MoveChoice["best"]): string | undefined {
  if (!best) return undefined;
  return best.next
    ? t("teams.aheadRowBest", { count: best.tried, ...best.next })
    : t("teams.aheadRowBestOnly", { count: best.tried });
}

// ─── The BEST line ──────────────────────────────────────────────────────────

/** What the line search ranks a move's board by:
 *  how near the battle's end it is — the waves cleared and the share of the
 *  HP gone off the enemies a win needs dead — the board model only telling
 *  apart moves that bring the end equally near. Judged by the board model
 *  alone, a nuke on the boss ranked last and a hit on a summoned add first:
 *  each enemy was an equal share, and a skill kept ready was worth more.
 *
 *  Which enemies a win needs dead: the stage's own line-up (`enemyTeam`,
 *  type ids; the game's main-boss flag is set on two stages of thousands,
 *  so the line-up is what tells a stage's enemies from what they summon),
 *  less what a won line left standing (`spared`) — the engine's own
 *  verdict, which no line-up can get wrong. With no line-up, or none of
 *  its enemies left to count, every enemy not spared counts.
 *
 *  Aiming for damage or trials, a move's board is
 *  ranked by what our side dealt from it to the next turn of ours instead
 *  (`dealtIn`), the trials it landed first. */
export type Guide = {
  aim: Aim;
  /** The boss's turns the battle also ends at (SSOT `areas.bossTurnCaps`);
   *  null where only the all-unit cap ends it. */
  bossCap: number | null;
  model: Pick<KindModel, "w">;
  waves: number;
  enemyTeam: ReadonlySet<number> | null;
  spared: Set<number>;
};

/** The guide for a stage: its line-up from the stage book, nothing spared yet. */
function guideFor(
  model: Pick<KindModel, "w">,
  book: StageBook | null,
  stageId: number,
  aim: Aim,
): Guide {
  const champions = book?.[String(stageId)]?.champions ?? [];
  return {
    aim,
    model,
    waves: stageWaves(book, stageId),
    enemyTeam: champions.length ? new Set(champions.map((c) => c[0]!)) : null,
    spared: new Set(),
    bossCap: bossTurnCap(stageId),
  };
}

/** What `rows` are worth aiming for damage: the damage `ownerId`'s side
 *  dealt in them, each trial landed (`trials`) worth more than any damage. */
export function dealtIn(rows: readonly HistoryEntry[], ownerId: number, trials: boolean): number {
  let sum = 0;
  for (const r of rows)
    sum += damageOf([r], ownerId) + (trials ? (r.trialsDone?.length ?? 0) * TRIAL_WORTH : 0);
  return sum;
}

/** How near `snap` is to the battle's end: the waves cleared, plus the
 *  share of the HP gone off the enemies the win needs dead in this one. */
export function battleProgressOf(
  snap: BattleSnapshot,
  enemyTeam: ReadonlySet<number> | null,
  spared: ReadonlySet<number>,
): number {
  const foes = snap.teams.filter((t) => !t.is_player).flatMap((t) => t.units);
  const open = foes.filter((u) => !spared.has(u.type_id));
  const listed = open.filter((u) => enemyTeam?.has(u.type_id) ?? true);
  const needed = listed.length ? listed : open;
  let left = 0;
  let max = 0;
  for (const u of needed) {
    const m = effectiveMaxHp(u);
    max += m;
    if (!isDead(u)) left += Math.min(u.hp, m);
  }
  return Math.max(0, snap.current_round - 1) + (max > 0 ? 1 - left / max : 0);
}

/** Shares of the end closer than this are the same: the board decides. */
const NEAR_SAME = 1e-6;

/** How a line ended: who won, on which battle turn. */
type LineEnd = { won: boolean; turn: number };

/** One turn of ours the line searched: its move, what each move it tried
 *  led to, and where the chosen one left the copy. */
type LineTurn = { step: TreeStep; answer: BestAnswer; stand: ShadowStand };

/** How much of a line the time cut short is played before the next search,
 *  the move played now included; at least one turn
 *  of ours after it. */
const UNDECIDED_FOLLOW = 0.75;

/** A line's ending as a rank, higher better: a win, the earliest first; a
 *  line that saw no end; a loss, the latest first. */
const endRank = (end: LineEnd | null): [number, number] =>
  end?.won === true ? [2, -end.turn] : end?.won === false ? [0, end.turn] : [1, 0];
/** Above 0 when line `a` ends better than `b` (`endRank`); two lines that
 *  end alike (both lost at the turn cap) by what our side dealt on them,
 *  `da` and `db` — not by the shorter cooldown an A1 always has. */
export const sooner = (a: LineEnd | null, b: LineEnd | null, da = 0, db = 0) => {
  const [x, y] = [endRank(a), endRank(b)];
  return x[0] - y[0] || x[1] - y[1] || (a && b ? da - db : 0);
};

/** What our side dealt over a line's steps (`dealtIn`). */
const lineDealt = (steps: readonly TreeStep[], ownerId: number, trials: boolean) =>
  steps.reduce((sum, s) => sum + (s.rows ? dealtIn(s.rows, ownerId, trials) : 0), 0);

/**
 * THE BEST LINE: a chain of moves for
 * every turn of ours to the battle's end, played on the copy — never the
 * game's Auto. Searched ONCE with the time per turn, then followed live
 * without a search while the battle meets it (`followTree`).
 *
 * First the greedy line: on each turn of ours every move tried to the next
 * turn of ours (`lineTurn`), the best board kept. Then, while time is left,
 * the chain is walked from its first turn on: at each turn of ours every
 * other move is played to the end, the greedy step after it, and where one
 * wins sooner it becomes the chain from there. A chain that loses is walked
 * the same way: a win, else the latest loss, takes its place. A line that
 * reaches the battle turn the chain wins on is played no further: it can win
 * no sooner. Judged one turn deep, a move that wins on turn 5 lost to one whose next board
 * merely looked better and that won on turn 15 (Cursed City).
 *
 * Answers the first turn's answer (its moves ranked by how their lines end
 * where they were played on), the chain's steps — the first is the move to
 * play now — and how it ends. The session is put back where it stood.
 */
export async function searchChain(
  session: number,
  unit: BattleUnit,
  snap: BattleSnapshot,
  guide: Guide,
  deadline: number,
  record = false,
): Promise<{
  answer: BestAnswer;
  steps: TreeStep[];
  settled: boolean;
  end: LineEnd | null;
  /** Recorded (`record`): every line it played, as a tree. */
  tree?: { level: TreeLevel; chosen: number | null };
}> {
  const start = await api.shadowMark(session);
  const began = Date.now();
  const tree = record ? lineTree(unit.owner_id) : null;
  let walked = 0;
  let tried = 0;
  // Every turn of the chain walked with time left: nothing else to try.
  let whole = false;
  try {
    // The first turn is tried whole, whatever the time: it is the move
    // played now.
    const root = await tryTurn(session, unit, snap, guide, Infinity);
    if (!root) return { answer: { moves: [], best: null }, steps: [], settled: false, end: null };
    // How each first move's line ended, where one was played on.
    const rootEnds = new Map<number, LineEnd | null>();
    // What our side dealt on each first move's line, where one was played on.
    const rootDealt = new Map<number, number>();
    const trials = guide.aim === "trials";
    const dealt = (steps: readonly TreeStep[]) => lineDealt(steps, unit.owner_id, trials);
    const first = root.tried[0]!;
    let chain = await playOn(
      session,
      root.mark,
      first.j.outcome.pick,
      snap,
      unit,
      guide,
      deadline,
      Infinity,
    );
    rootEnds.set(0, chain.end);
    rootDealt.set(0, dealt(chain.steps));
    tree?.add(chain.steps, chain.end, chain.why);

    // The walk: at turn i of the chain, every other move with the greedy
    // step after it; the copy stands at `mark` (turn i), `here` its stand.
    let mark = root.mark;
    let here = { snap, unit };
    let alts = root.tried;
    for (let i = 0; i < chain.steps.length && Date.now() < deadline; i++) {
      walked = i + 1;
      const beat = () => (chain.end?.won ? chain.end.turn : Infinity);
      for (const [n, t] of alts.entries()) {
        const pick = t.j.outcome.pick;
        if (samePick(pick, chain.steps[i]!.pick)) continue;
        if (Date.now() >= deadline) {
          // Tried to the next turn of ours, never played on.
          tree?.add(
            [...chain.steps.slice(0, i), stepOf(here.snap, here.unit, pick, t.stand.rows)],
            null,
            { k: "time" },
          );
          continue;
        }
        tried += 1;
        const line = await playOn(
          session,
          mark,
          pick,
          here.snap,
          here.unit,
          guide,
          deadline,
          beat(),
        );
        const steps = [...chain.steps.slice(0, i), ...line.steps];
        if (i === 0) {
          rootEnds.set(n, line.end);
          rootDealt.set(n, dealt(steps));
        }
        tree?.add(steps, line.end, line.why);
        if (sooner(line.end, chain.end, dealt(steps), dealt(chain.steps)) > 0)
          chain = {
            steps,
            end: line.end,
            why: line.why,
          };
      }
      // Every first move lost is no lost battle: each was played on by the
      // greedy step alone, and another move on a later turn may still win
      // (an arena battle called lost was won by hand).
      if (i + 1 >= chain.steps.length) {
        whole = Date.now() < deadline;
        break;
      }
      // On to the chain's next turn of ours.
      await api.shadowRestore(session, mark, true);
      const stand = await api.shadowAdvance(
        session,
        chain.steps[i]!.pick,
        0,
        false,
        false,
        null,
        true,
      );
      const up =
        stand.snapshot && !stand.finished && stand.stop === "ours"
          ? activeAlly(stand.snapshot)
          : null;
      if (!up || Date.now() >= deadline) break;
      const next = await tryTurn(session, up, stand.snapshot!, guide, deadline);
      if (!next) break;
      mark = next.mark;
      here = { snap: stand.snapshot!, unit: up };
      alts = next.tried;
    }

    // The first turn's moves: the chain's first, then by how their lines
    // ended, else their first boards.
    const ranked = root.tried
      .map((t, n) => ({ t, n }))
      .sort((a, b) => {
        const chosen = (x: { t: (typeof root.tried)[number] }) =>
          samePick(x.t.j.outcome.pick, chain.steps[0]!.pick) ? 1 : 0;
        return (
          chosen(b) - chosen(a) ||
          sooner(
            rootEnds.get(b.n) ?? null,
            rootEnds.get(a.n) ?? null,
            rootDealt.get(b.n) ?? 0,
            rootDealt.get(a.n) ?? 0,
          ) ||
          a.n - b.n
        );
      });
    const judged: Judged[] = ranked.map(({ t, n }) => {
      const end = rootEnds.get(n);
      return {
        ...t.j,
        outcome: {
          ...t.j.outcome,
          won: end ? end.won : t.j.outcome.won,
          stop: end ? "end" : t.j.outcome.stop,
        },
      };
    });
    devLog(
      `[best line] turn ${snap.current_turn}: ${chain.steps.length} turns of ours, ` +
        (chain.end
          ? `the battle ${chain.end.won ? "won" : "lost"} on turn ${chain.end.turn}`
          : "cut by the time") +
        `; ${walked} walked, ${tried} other moves played on`,
    );
    const grown = tree?.done(chain.steps[0]);
    return {
      answer: { moves: judged, best: judged[0]! },
      steps: chain.steps,
      settled: chain.end?.won === true || (chain.end != null && whole),
      end: chain.end,
      ...(grown && {
        tree: {
          level: {
            depth: chain.steps.length,
            ms: Date.now() - began,
            casts: grown.casts,
            roots: grown.roots,
          },
          chosen: grown.chosen,
        },
      }),
    };
  } finally {
    // The mark goes with the restore: kept, every search would leave one
    // more deep copy of the battle held in the game.
    await api.shadowRestore(session, start, false).catch(() => {});
  }
}

/** From `mark`, `pick` played for `unit` on `snap`, then the greedy step on
 *  every turn of ours to the battle's end — stopped where `deadline` passes
 *  or the battle reaches turn `beat`. Its steps (`pick` first) and how it
 *  ended (null: stopped). */
async function playOn(
  session: number,
  mark: number,
  pick: ShadowPick,
  snap: BattleSnapshot,
  unit: BattleUnit,
  guide: Guide,
  deadline: number,
  beat: number,
): Promise<{ steps: TreeStep[]; end: LineEnd | null; why: LineStop }> {
  await api.shadowRestore(session, mark, true);
  let stand = await api.shadowAdvance(session, pick, 0, false, false, null, true);
  const steps: TreeStep[] = [stepOf(snap, unit, pick, stand.rows)];
  while (!stand.finished && stand.stop === "ours" && stand.snapshot && stand.turn < beat) {
    const up = activeAlly(stand.snapshot);
    if (!up) break;
    const turn = await lineTurn(session, up, stand.snapshot, guide, deadline);
    if (!turn) break;
    steps.push(turn.step);
    stand = turn.stand;
  }
  const end = stand.finished && stand.won != null ? { won: stand.won, turn: stand.turn } : null;
  const why: LineStop = end
    ? { k: "end" }
    : stand.finished || stand.stop !== "ours"
      ? { k: "stopped", stop: stand.stop }
      : stand.turn >= beat
        ? { k: "cut" }
        : { k: "time" };
  // What a won battle left standing never needed to die.
  if (end?.won && stand.snapshot)
    for (const u of stand.snapshot.teams.filter((t) => !t.is_player).flatMap((t) => t.units))
      if (!isDead(u)) guide.spared.add(u.type_id);
  return { steps, end, why };
}

/** Why a line of `playOn` stopped where it did: the battle ended, the copy
 *  stopped short of a turn of ours, a sooner win cut it, or the time. */
export type LineStop = { k: "end" } | { k: "stopped"; stop: string } | { k: "cut" } | { k: "time" };

/** A recorded search to win (`src/searchTree/model.ts`): its lines merged
 *  where they share their first casts. */
export function lineTree(ours: number) {
  type Grow = { node: TreeNode; kids: Map<string, Grow> };
  const roots = new Map<string, Grow>();
  const keyOf = (s: TreeStep) =>
    `${s.unitId}:${s.ownerId}:${s.pick.skillTypeId}:${s.pick.targetId}:${s.pick.targetOwnerId}`;
  let casts = 0;
  /** One line: `steps` from the first turn of the search on. */
  const add = (steps: readonly TreeStep[], end: LineEnd | null, why: LineStop) => {
    let level = roots;
    let sum = 0;
    let g: Grow | undefined;
    for (const s of steps) {
      const dealt = damageOf(s.rows ?? [], ours);
      sum += dealt;
      const k = keyOf(s);
      g = level.get(k);
      if (!g) {
        casts += 1;
        g = { node: { ...s.cast, dealt, sum, worth: sum, state: "time" }, kids: new Map() };
        level.set(k, g);
      }
      level = g.kids;
    }
    // Where another line already went on from here, it stays inner.
    if (!g || g.kids.size) return;
    const n = g.node;
    if (why.k === "end" && end) Object.assign(n, { state: "end", won: end.won, endTurn: end.turn });
    else if (why.k === "stopped") Object.assign(n, { state: "stopped", stop: why.stop });
    else n.state = why.k === "end" ? "stopped" : why.k;
  };
  /** The tree's roots, the first move `first` marked; an inner node is
   *  worth its best line, and ends as it does. */
  const done = (first: TreeStep | undefined) => {
    const close = (g: Grow): TreeNode => {
      if (!g.kids.size) return g.node;
      const kids = [...g.kids.values()].map(close);
      const best = kids.reduce((a, b) => (betterNode(b, a, true) > 0 ? b : a));
      const { won, endTurn, worth } = best;
      return {
        ...g.node,
        state: "inner",
        worth,
        ...(won != null && { won, endTurn }),
        kids,
      };
    };
    const list = [...roots.entries()];
    const chosen = first ? list.findIndex(([k]) => k === keyOf(first)) : -1;
    return { roots: list.map(([, g]) => close(g)), chosen: chosen >= 0 ? chosen : null, casts };
  };
  return { add, done };
}

/** How a move tried alone stopped (`MoveOutcome.stop`), as a tree node
 *  says it: its window played whole reads as the depth reached. */
const FLAT_STATE: Record<MoveOutcome["stop"], TreeNode["state"]> = {
  end: "end",
  moves: "leaf",
  turns: "leaf",
  budget: "time",
  beaten: "cut",
  refused: "refused",
};

/** A move's lines against the enemy's answers: the outcome
 *  `shadowMoves` gave (the AI's own answer) and every line judged. */
export type Replied = { own: MoveOutcome; lines: Judged[] };

/** A move as the search keys it: its skill on its target, by slot. */
export const moveKey = (m: Move) => `${m.skill.type_id}:${m.target.id}:${m.target.owner_id}`;

/** A line's node: what it dealt, its worth, how it ended. */
function flatNode(
  cast: Pick<TreeNode, "actor" | "skill" | "target" | "turn">,
  j: Judged,
  ours: number,
): TreeNode {
  const o = j.outcome;
  const dealt = damageOf(o.rows, ours);
  const endTurn = o.rows.reduce<number | undefined>((t, r) => r.turn ?? t, undefined);
  return {
    ...cast,
    dealt,
    sum: dealt,
    worth: o.stop === "refused" ? null : j.value,
    state: FLAT_STATE[o.stop],
    ...(o.won != null && { won: o.won, ...(endTurn != null && { endTurn }) }),
  };
}

/** The enemy's answer on a line: the first cast of theirs after ours —
 *  who cast what on whom. A reply's own `pick` names its target; the AI's
 *  answer names it by the unit its cast hit. Null: no cast of theirs. */
function answerCast(
  snap: BattleSnapshot,
  ours: number,
  line: MoveOutcome,
  reply: boolean,
): Pick<TreeNode, "actor" | "skill" | "target" | "turn"> | null {
  const r = line.rows.find((x) => x.actorOwnerId !== ours && !x.skipped);
  const units = snap.teams.flatMap((tm) => tm.units);
  const actor = r && units.find((u) => u.id === r.actorId && u.owner_id === r.actorOwnerId);
  if (!r || !actor) return null;
  const hit = r.deltas.find((d) => d.typeId === r.targetTypeId);
  const pick: ShadowPick = reply
    ? line.pick
    : {
        skillTypeId: r.skillTypeId,
        targetId: hit?.id ?? -1,
        targetOwnerId: hit?.ownerId ?? -1,
      };
  return { ...castNames(snap, actor, pick, ours), turn: r.turn ?? snap.current_turn };
}

/** A search that tried each move alone (a plan's levels, a `TurnSearch`): ONE level, one cast
 *  deep, each move a root with the line it was judged by. Every
 *  answer of the enemy's the search played (`repliedTo`) is a child of its
 *  move (`reply`), the worst for our side the line the move was judged
 *  by. */
export function flatLevel(
  snap: BattleSnapshot,
  unit: BattleUnit,
  moves: readonly Judged[],
  ms: number,
  repliedTo: (j: Judged) => Replied | undefined = () => undefined,
): TreeLevel {
  const ours = unit.owner_id;
  let casts = moves.length;
  const roots = moves.map((j): TreeNode => {
    const root = flatNode(castNames(snap, unit, j.outcome.pick), j, ours);
    const r = repliedTo(j);
    const kids = (r?.lines ?? []).flatMap((l): TreeNode[] => {
      const own = l.outcome === r!.own;
      const cast = answerCast(snap, ours, l.outcome, !own);
      return cast ? [{ ...flatNode(cast, l, ours), reply: true, ...(own && { ai: true }) }] : [];
    });
    casts += kids.length;
    return kids.length ? { ...root, state: "inner", kids } : root;
  });
  return { depth: 1, ms, casts, roots };
}

const samePick = (a: ShadowPick, b: ShadowPick) =>
  a.skillTypeId === b.skillTypeId &&
  a.targetId === b.targetId &&
  a.targetOwnerId === b.targetOwnerId;

const stepOf = (
  snap: BattleSnapshot,
  unit: BattleUnit,
  pick: ShadowPick,
  rows?: HistoryEntry[],
): TreeStep => ({
  turn: snap.current_turn,
  unitId: unit.id,
  ownerId: unit.owner_id,
  pick,
  ...(rows && { rows }),
  cast: castNames(snap, unit, pick),
});

/** Every move of `unit` tried from where the copy stands, each to the next
 *  turn of ours or the end, ranked by that: a win first (the earliest), a
 *  loss last, else the board's worth. The copy is left where try `at`
 *  stopped, `mark` where the turn began. Null when she has no move, or
 *  `deadline` passed before every move was tried — the copy is then put back
 *  where the turn began.
 *
 *  `slim`, for a caller that keeps only the best move (the damage search's
 *  look past its depth): each try is ONE request (`shadowTry`) with a board
 *  without stats, and the board model's board — which only breaks a tie on
 *  what the move dealt or how near the end it came — is read only for the
 *  moves tied at the top. The best move is the same as without `slim`; the
 *  order of the rest may differ, and their `short`/`long` boards are null. */
async function tryTurn(
  session: number,
  unit: BattleUnit,
  snap: BattleSnapshot,
  guide: Guide,
  deadline: number,
  slim = false,
): Promise<{
  mark: number;
  at: number;
  tried: { j: Judged; k: number; stand: ShadowStand }[];
} | null> {
  const kit = await loadKit(unit.type_id).catch((): PlanSkill[] => []);
  const moves = movesFor(unit, snap, kit);
  if (!moves.length) return null;
  const mark = await api.shadowMark(session);
  const tries: { stand: ShadowStand; board: Board | null }[] = [];
  let at = moves.length - 1;
  if (slim) {
    // Every move in one request (`shadowTryMany`): the game's frame is
    // waited for once, not twice a move.
    if (Date.now() >= deadline) {
      await api.shadowRestoreBare(session, mark, false).catch(() => {});
      return null;
    }
    const r = await api.shadowTryMany(
      session,
      mark,
      moves.map((mv) => pickOf(mv.skill, mv.target)),
    );
    for (const stand of r.stands) tries.push({ stand, board: null });
    at = r.at;
  } else {
    for (const [i, mv] of moves.entries()) {
      if (Date.now() >= deadline) {
        await api.shadowRestoreBare(session, mark, false).catch(() => {});
        return null;
      }
      const pick = pickOf(mv.skill, mv.target);
      if (i > 0) await api.shadowRestoreBare(session, mark, true);
      const stand = await api.shadowAdvance(session, pick, 0, false, false, null, true);
      // The board where the try stopped came with it: no second read.
      const board = stand.finished ? null : (stand.board ?? (await api.shadowBoard(session)));
      tries.push({ stand, board });
    }
  }
  const { ranked, at: stood } = await rankTurn(session, unit, moves, tries, guide, mark, at, slim);
  return { mark, at: stood, tried: ranked.map(({ j, k, stand }) => ({ j, k, stand })) };
}

/** `tryTurn`'s ranking of the tries of `moves` (made from `mark`, the copy
 *  standing on try `at`): a win first (the earliest), a loss last, else how
 *  near the end it came — aiming for damage, what our side dealt — then the
 *  board's worth. With `slim` (tries without the board model's board) the
 *  moves tied at the top on everything before it are played again for their
 *  boards. Answers the ranking and the try the copy stands on after. */
async function rankTurn(
  session: number,
  unit: BattleUnit,
  moves: readonly Move[],
  tries: { stand: ShadowStand; board: Board | null }[],
  guide: Guide,
  mark: number,
  at: number,
  slim: boolean,
): Promise<{
  ranked: {
    j: Judged;
    k: number;
    order: [number, number, number];
    dealt: number;
    stand: ShadowStand;
  }[];
  at: number;
}> {
  const rank = () => {
    const ranked = moves.map((mv, k) => {
      const { stand, board } = tries[k]!;
      const outcome: MoveOutcome = {
        ...unplayed(pickOf(mv.skill, mv.target)),
        stop: stand.finished ? "end" : "turns",
        won: stand.finished ? stand.won : null,
        short: board,
        long: board,
      };
      const value = board ? boardValue(guide.model, board, guide.waves) : null;
      // A win first, the earliest; a loss last; else how near the end it
      // came — aiming for damage, what our side dealt to here — then the
      // board's worth.
      const dealt = dealtIn(stand.rows, unit.owner_id, guide.aim === "trials");
      const near =
        guide.aim !== "win"
          ? dealt
          : stand.snapshot
            ? battleProgressOf(stand.snapshot, guide.enemyTeam, guide.spared)
            : 0;
      const order: [number, number, number] =
        outcome.won != null
          ? [...endRank({ won: outcome.won, turn: stand.turn }), 0]
          : [1, near, value ?? -Infinity];
      const j: Judged = { ...mv, outcome, value };
      return { j, k, order, dealt, stand };
    });
    ranked.sort(turnTryOrder);
    return ranked;
  };
  let ranked = rank();
  if (slim) {
    // The moves tied with the best on everything before the board's worth:
    // their boards decide, as they would have without `slim`.
    const top = ranked[0]!;
    const tied =
      top.order[0] === 1
        ? ranked.filter((r) => r.order[0] === 1 && Math.abs(r.order[1] - top.order[1]) <= NEAR_SAME)
        : [];
    if (tied.length > 1) {
      // The copy stands on the last try: its board is one read away. Each
      // other tied move is played again, whole.
      const order = [...tied].sort((x, y) => Number(y.k === at) - Number(x.k === at));
      for (const { k, j, stand: was } of order) {
        if (k === at) {
          tries[k] = { stand: was, board: await api.shadowBoard(session) };
          continue;
        }
        await api.shadowRestoreBare(session, mark, true);
        const stand = await api.shadowAdvance(session, j.outcome.pick, 0, false, false, null, true);
        tries[k] = { stand, board: stand.board ?? (await api.shadowBoard(session)) };
        at = k;
      }
      ranked = rank();
    }
  }
  return { ranked, at };
}

/** `rankTurn`'s order, the better try first: by `order` (an end, else how
 *  near the end — shares of it closer than `NEAR_SAME` the same — then the
 *  board's worth); where that ties (every move lost at the turn cap, or the
 *  boss's HP share barely moved), what our side dealt (`dealt`); only then
 *  the shorter cooldown, else the skill's place in the kit. */
export function turnTryOrder(a: TurnTry, b: TurnTry): number {
  return (
    b.order[0] - a.order[0] ||
    (Math.abs(b.order[1] - a.order[1]) > NEAR_SAME ? b.order[1] - a.order[1] : 0) ||
    b.order[2] - a.order[2] ||
    b.dealt - a.dealt ||
    a.j.skill.max_cooldown - b.j.skill.max_cooldown ||
    a.j.liveIndex - b.j.liveIndex
  );
}
type TurnTry = {
  order: [number, number, number];
  dealt: number;
  j: { skill: { max_cooldown: number }; liveIndex: number };
};

/** One greedy turn of a line: every move of `unit` tried (`tryTurn`), the
 *  best one played. Null when she has no move, or `deadline` passed before
 *  every move was tried — the copy is then where the turn began. `slim` as
 *  `tryTurn`'s. */
async function lineTurn(
  session: number,
  unit: BattleUnit,
  snap: BattleSnapshot,
  guide: Guide,
  deadline: number,
  slim = false,
): Promise<LineTurn | null> {
  const turn = await tryTurn(session, unit, snap, guide, deadline, slim);
  if (!turn) return null;
  const best = turn.tried[0]!;
  // The copy goes on from the best move: played again where it stands on
  // another.
  let stand = turn.tried.find((t) => t.k === turn.at)!.stand;
  if (best.k !== turn.at) {
    const pick = best.j.outcome.pick;
    if (slim) stand = await api.shadowTry(session, turn.mark, pick);
    else {
      await api.shadowRestoreBare(session, turn.mark, false);
      stand = await api.shadowAdvance(session, pick, 0, false, false, null, true);
    }
  }
  return {
    step: stepOf(snap, unit, best.j.outcome.pick, stand.rows),
    answer: { moves: turn.tried.map((t) => t.j), best: best.j },
    stand,
  };
}

/** Keeps the chain to be followed from its second step on (the first is the
 *  move being played now): all of it where it is `settled` — a win, or a
 *  loss no other move on any of its turns turned — else the first
 *  `UNDECIDED_FOLLOW` of it, and the next search starts from there. */
function keepLine(key: string, steps: TreeStep[], settled: boolean): void {
  // The move played now counts in the share: 8 turns of ours play 6.
  const reach = settled ? steps.length : Math.max(2, Math.ceil(steps.length * UNDECIDED_FOLLOW));
  setFollowing(key, steps, Math.min(steps.length, reach));
}
