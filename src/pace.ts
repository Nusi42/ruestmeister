// THE PACE GRAPH's numbers: what a fight has dealt
// and healed so far, turn by turn, per champion of ours, read off the same
// rows the Turns card lists (`HistoryEntry.credits`, the engine's own
// numbers). Pure, so the card and its own window draw one series, and the
// test can hold it.
//
// The time axis counts ALL units' turns (`HistoryEntry.turn`): where a boss
// speeds up, a boss-turn axis would cram most of a fight into its first
// boss turns. The boss's own turn rides along for the hover and the marks.

import type { HistoryEntry } from "./api";
import gameSurface, { bossTurnCap } from "./gameSurface";
import { unitKey } from "./moveList";

/** One step of the fight: as the turn `turn` STARTS (`rowsUpTo`), how far
 *  the boss and we had got, that turn counted as the game counts it, and what
 *  each of our champions had dealt and healed so far (index-aligned with
 *  `PaceSeries.keys`). */
export type PacePoint = {
  turn: number;
  /** The end: the point after the last turn of a fight that is over. */
  end?: true;
  /** The boss's own turns taken by then; 0 with no boss. */
  boss: number;
  /** Our champions' turns taken by then. */
  ours: number;
  /** Turns the other side (every enemy, the boss included) took by then. */
  foes: number;
  dealt: number[];
  healed: number[];
};

/** Something that happened, for the time axis. */
export type PaceMark =
  | { kind: "swallowed"; turn: number; key: string }
  | { kind: "back"; turn: number; key: string }
  | { kind: "round"; turn: number; round: number }
  /** The champion a Hydra head has marked, and the turn the mark's
   *  counter is guessed to run out (`nextSwallow`). */
  | { kind: "next"; turn: number; key: string };

/** A Hydra head's mark on one of ours as the board shows it: the effect's
 *  counter now and where it started, read at board turn `atTurn`. */
export type HungerMark = { key: string; counter: number; initial: number; atTurn: number };

/** When the marked champion is eaten, as a turn. The game's rule: the
 *  mark's counter drops by one on a head's turn, and the champion is eaten
 *  on the turn after it reads 0. So: its counter, times the turns per tick
 *  this mark has shown (from the last swallow, when the next mark lands, or
 *  the fight's start); before three ticks, this fight's turns per enemy
 *  turn so far (`foes`). Null without a mark, before any enemy turn, or on
 *  a board that is not the latest. */
export function nextSwallow(
  hunger: HungerMark | null,
  now: number,
  foes: number,
  devoured: readonly { turn: number }[],
): number | null {
  if (hunger == null || hunger.atTurn < now) return null;
  const since = Math.max(0, ...devoured.filter((d) => d.turn <= now).map((d) => d.turn));
  const ticks = hunger.initial - hunger.counter;
  const rate = ticks >= 3 ? (now - since) / ticks : foes > 0 ? now / foes : Number.NaN;
  if (!(rate > 0)) return null;
  return Math.round(now + hunger.counter * Math.max(1, rate) + 1);
}

export type PaceSeries = {
  /** Our champions, by battle key (`unitKey`), in board order. */
  keys: string[];
  /** One point per turn, then now, or the end of a fight that is over; never empty. */
  points: PacePoint[];
  marks: PaceMark[];
  /** How many units have taken a turn — both sides: the guess's band
   *  reads the last two rounds' worth of turns (twice this). */
  units: number;
};

/** The series of a fight: `history` in order, `ours` our champions' keys in
 *  board order, `boss` the boss's key (null where there is none). Swallows
 *  come from the timeline (`devoured`, with the turn it happened); a
 *  swallowed champion coming back shows as `revived` on a later row.
 *  `over`: the fight, or the play-ahead after it, ran to its end. */
export function paceSeries(
  history: readonly HistoryEntry[],
  ours: readonly string[],
  boss: string | null,
  devoured: readonly { turn: number; key: string }[] = [],
  hunger: HungerMark | null = null,
  over = false,
): PaceSeries {
  const keys = [...ours];
  const at = new Map(keys.map((k, i) => [k, i]));
  const dealt = keys.map(() => 0);
  const healed = keys.map(() => 0);
  let bossTurns = 0;
  let ourTurns = 0;
  let foeTurns = 0;
  // Our side's owner: a turn by anyone else's unit is the other side's.
  const ourOwner = keys[0]?.split(":")[0];
  let round: number | null = null;
  const points: PacePoint[] = [];
  const pointAt = (turn: number): PacePoint => ({
    turn,
    boss: bossTurns,
    ours: ourTurns,
    foes: foeTurns,
    dealt: [...dealt],
    healed: [...healed],
  });
  const add = (credits: HistoryEntry["credits"], times: 1 | -1 = 1) => {
    for (const c of credits) {
      const i = at.get(unitKey(c.ownerId, c.id));
      if (i == null) continue;
      dealt[i]! += times * c.dealt;
      healed[i]! += times * c.healed;
    }
  };
  const marks: PaceMark[] = devoured.map((d) => ({ kind: "swallowed", turn: d.turn, key: d.key }));
  let lastTurn: number | null = null;
  const actors = new Set<string>();
  for (const e of history) {
    const turn = e.turn ?? 0;
    // A new turn: the row that opens it is the actor's own turn (later rows
    // of the same turn are an extra command, an ally attack's casts).
    if (e.turn != null && turn !== lastTurn) {
      const actor = unitKey(e.actorOwnerId, e.actorId);
      actors.add(actor);
      if (boss != null && actor === boss) bossTurns = Math.max(bossTurns + 1, e.actorTurn ?? 0);
      if (at.has(actor)) ourTurns++;
      else if (String(e.actorOwnerId) !== ourOwner) foeTurns++;
      lastTurn = turn;
      // Its start holds what ran before the unit could choose.
      add(e.opening?.credits ?? []);
      points.push(pointAt(turn));
      add(e.opening?.credits ?? [], -1);
    }
    if (round != null && e.round !== round) marks.push({ kind: "round", turn, round: e.round });
    round = e.round;
    add(e.credits);
    for (const r of e.revived ?? []) {
      const k = unitKey(r.ownerId, r.id);
      if (at.has(k)) marks.push({ kind: "back", turn, key: k });
    }
  }
  // The end — or now, once the last turn moved: the next one's start, whose
  // row comes with its own move.
  const moved = history[history.length - 1];
  if (lastTurn != null && (over || moved?.skillTypeId || moved?.skipped || moved?.credits.length))
    points.push({ ...pointAt(lastTurn + 1), ...(over && { end: true }) });
  if (!points.length) points.push(pointAt(0));
  const { turn: now, foes } = points[points.length - 1]!;
  const next =
    !over && hunger && at.has(hunger.key) ? nextSwallow(hunger, now, foes, devoured) : null;
  if (next != null) marks.push({ kind: "next", turn: next, key: hunger!.key });
  return { keys, points, marks, units: actors.size };
}

/** A point's total over `who` (null = the whole team). */
export function sumOf(values: readonly number[], who: number | null): number {
  if (who != null) return values[who] ?? 0;
  let s = 0;
  for (const v of values) s += v;
  return s;
}

/** Our team's turns per boss turn, boss turn by boss turn: what speed and
 *  turn meter support add up to. Empty with no boss. */
export function turnsPerBossTurn(series: PaceSeries): { boss: number; turns: number }[] {
  const out: { boss: number; turns: number }[] = [];
  let prevBoss = 0;
  let prevOurs = 0;
  for (const p of series.points) {
    if (p.boss > prevBoss) {
      out.push({ boss: p.boss, turns: p.ours - prevOurs });
      prevBoss = p.boss;
      prevOurs = p.ours;
    }
  }
  return out;
}

/** The first turn at which the boss had taken `bossTurn` turns; null when
 *  it has not got there yet. */
export function turnOfBossTurn(series: PaceSeries, bossTurn: number): number | null {
  for (const p of series.points) if (p.boss >= bossTurn) return p.turn;
  return null;
}

// ---------------------------------------------------------------------------
// THE GUESS: where the fight's
// damage is heading at a long boss fight. It reads THIS fight and nothing
// else (no other fight is read, for now): the pace
// the team has kept over its last turns, drawn on to where the place's fight ends by the
// game's rules. It is always drawn there once damage has landed; every
// turn moves it.
//
// The band around it is this fight's own unevenness:
// how much the damage of one turn varied over the last two rounds' worth
// of turns (twice the units that have acted). k turns ahead the total is k
// such turns added up, so the band is that spread times √k, at the 10th
// and 90th percentile (±1.28σ). Never below what is already dealt.
//
// ponytail: a straight line at the recent pace. A boss that grows
// stronger, or a team that falls, bends the real line away from it.

/** The places a guess is drawn for. */
export type PaceKind = "demonLord" | "hydra" | "chimera" | "worldBoss";

/** Where a place's fight ends, by the game's rules, on the all-turns clock
 *  or the boss's own (stage `stageId`). Every fight ends at its own turn cap
 *  (`allCap`: 1500, the Hydra's 1000); the Demon Lord and the Hydra have
 *  nothing else. The Chimera also ends with its form order (SSOT
 *  `chimeraFormSequence`), the Tainted Demon Lord on its own turn cap (SSOT
 *  `areas.bossTurnCaps`), whichever comes first: the guess never runs past
 *  `allCap`. */
function placeEnd(
  kind: PaceKind,
  stageId: number | null,
  allCap: number,
): { clock: "all" | "boss"; end: number } {
  switch (kind) {
    case "chimera":
      return {
        clock: "boss",
        end:
          gameSurface.battle.skillKit.chimeraFormSequence.length *
          gameSurface.battle.skillKit.chimeraTurnsPerForm,
      };
    case "worldBoss": {
      const cap = bossTurnCap(stageId);
      return cap ? { clock: "boss", end: cap } : { clock: "all", end: allCap };
    }
    default:
      return { clock: "all", end: allCap };
  }
}

/** The guess from now to the end: points on the all-turns axis (the first
 *  is now) and, at a boss-clocked place, the boss turn each stands for.
 *  `end` is the turn it runs to; `endBoss` the boss turn that is, for a
 *  boss-clocked place. */
export type PaceGuess = {
  line: { turn: number; v: number; lo: number; hi: number; boss?: number }[];
  end: number;
  endBoss: number | null;
};

/** Where `field` of `who` (null = the team) is heading at place `kind`
 *  (stage `stageId`), or null where no guess is drawn: no place, nothing
 *  dealt yet, or the fight already at its end. `allCap` is the fight's own
 *  turn cap; the guess never runs past it. Past `stopAt` (the turn a Hydra
 *  head is guessed to eat the one champion asked about) the line stays
 *  level. */
export function paceGuess(
  series: PaceSeries,
  kind: PaceKind | null,
  stageId: number | null,
  field: "dealt" | "healed",
  who: number | null,
  allCap: number,
  stopAt: number | null = null,
): PaceGuess | null {
  const g =
    kind == null ? null : guessLine(series, placeEnd(kind, stageId, allCap), field, who, allCap);
  if (g == null || stopAt == null) return g;
  const held = [...g.line].reverse().find((p) => p.turn <= stopAt) ?? g.line[0]!;
  g.line = g.line.map((p) => (p.turn > stopAt ? { ...p, v: held.v, lo: held.lo, hi: held.hi } : p));
  return g;
}

function guessLine(
  series: PaceSeries,
  place: { clock: "all" | "boss"; end: number },
  field: "dealt" | "healed",
  who: number | null,
  allCap: number,
): PaceGuess | null {
  const now = series.points[series.points.length - 1]!;
  const v0 = sumOf(now[field], who);
  if (v0 <= 0 || now.turn <= 0) return null;
  const line: PaceGuess["line"] = [];
  const sd = turnSpread(series, field, who);
  // The slope is the RECENT pace: the same last two
  // rounds' worth of turns the band reads, so a team that builds up bends
  // the line at now.
  const from = recent(series)[0]!;
  const vFrom = sumOf(from[field], who);
  const push = (turn: number, v: number, boss?: number) => {
    const w = Z90 * sd * Math.sqrt(Math.max(0, turn - now.turn));
    line.push({
      turn,
      v,
      lo: Math.max(v0, v - w),
      hi: v + w,
      ...(boss != null ? { boss } : {}),
    });
  };
  if (place.clock === "all") {
    const end = Math.min(place.end, allCap);
    if (now.turn >= end) return null;
    const steps = 24;
    const rate = now.turn > from.turn ? (v0 - vFrom) / (now.turn - from.turn) : v0 / now.turn;
    for (let k = 0; k <= steps; k++) {
      const turn = now.turn + ((end - now.turn) * k) / steps;
      push(turn, v0 + rate * (turn - now.turn));
    }
    return { line, end, endBoss: null };
  }
  // Boss-clocked: the pace runs on boss turns; each boss turn ahead is
  // placed on the all-turns axis at the recent rate of all turns per boss
  // turn (the last five boss turns, or as many as there were).
  // No boss turn yet: no pace per boss turn to keep.
  const b0 = now.boss;
  if (b0 < 1 || b0 >= place.end) return null;
  const per = b0 > from.boss ? (v0 - vFrom) / (b0 - from.boss) : v0 / b0;
  const back = Math.max(0, b0 - 5);
  const begun = series.points[0]!.turn;
  const fromTurn = back === 0 ? begun : (turnOfBossTurn(series, back) ?? begun);
  const rate = b0 > back ? Math.max(1, (now.turn - fromTurn) / (b0 - back)) : 1;
  let endBoss = b0;
  for (let b = b0; b <= place.end; b++) {
    const turn = now.turn + (b - b0) * rate;
    if (turn > allCap) break;
    push(turn, v0 + per * (b - b0), b);
    endBoss = b;
  }
  return line.length > 1 ? { line, end: line[line.length - 1]!.turn, endBoss } : null;
}

/** The last two rounds' worth of turns (twice `series.units`), with the
 *  point before them first: what the slope and the band read. */
const recent = (series: PaceSeries) => series.points.slice(-(2 * Math.max(1, series.units) + 1));

/** The 10th to 90th percentile of a normal spread, in standard deviations. */
const Z90 = 1.2816;

/** How much `field` of `who` varied from one turn to the next over the last
 *  two rounds' worth of turns (twice `series.units`): the standard
 *  deviation of the damage per turn. 0 with fewer than two turns to read. */
function turnSpread(series: PaceSeries, field: "dealt" | "healed", who: number | null): number {
  const pts = recent(series);
  const per: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i]!.turn - pts[i - 1]!.turn;
    if (dt > 0) per.push((sumOf(pts[i]![field], who) - sumOf(pts[i - 1]![field], who)) / dt);
  }
  if (per.length < 2) return 0;
  const mean = per.reduce((a, b) => a + b, 0) / per.length;
  return Math.sqrt(per.reduce((a, b) => a + (b - mean) ** 2, 0) / (per.length - 1));
}

/** Where the labels of marks on the time axis go: right of their mark, left
 *  of it (`end`) where `right` would cut them, each in the lowest row it
 *  shares with no label already there. */
export function stackLabels(
  labels: readonly { x: number; w: number }[],
  right: number,
): { x: number; end: boolean; row: number }[] {
  const GAP = 2;
  const rows: [number, number][][] = [];
  return labels.map(({ x, w }) => {
    const end = x + GAP + w > right;
    const from = end ? x - GAP - w : x + GAP;
    const free = rows.findIndex((r) => r.every(([a, b]) => from + w <= a || b <= from));
    const row = free < 0 ? rows.length : free;
    (rows[row] ??= []).push([from, from + w]);
    return { x: end ? x - GAP : x + GAP, end, row };
  });
}
