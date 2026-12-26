// THE RECORD BOOK — every arena's battles kept the way a sports league keeps
// them: W-L standings, streaks, splits, champion lines, sides, duos,
// head to head and records, for Classic, Tag Team and Live Arena alike. Pure:
// no React, no api — the unit test pins it. The Arena page draws it.
//
// The unit is a GAME: one team's battle — Classic one per battle, Tag Team
// one per battle of a series (our team i against their team i, the way the
// game counts), Live Arena one per battle. A Live Arena battle out of time
// is a plain loss: the game counts it so (`battle.finish._timeoutComment`).

import { baseTypeId } from "./heroKind";
import {
  LOG_KINDS,
  type ArenaBattle,
  type ArenaFight,
  type ArenaLog,
  type LogKind,
  draftLeader,
  noFight,
} from "./arenaLog";
import { dayStartMs, MINUTE_MS } from "./timeUnits";
import { teamKeys } from "./arenaStats";
import type { UnitSummary } from "./moveList";

export type Outcome = "W" | "L";

export type Game = {
  b: ArenaBattle;
  /** Which team of the battle (Tag Team 0–2; else 0). */
  round: number;
  atMs: number;
  /** A team's key across battles: an app team's id (Live Arena), else the
   *  game's saved team number. */
  teamKey: string;
  teamName: string;
  out: Outcome;
  /** Points this game gave: a Tag Team series' split over its battles. */
  points: number;
  /** Our champions that fought, and theirs — grade-free type ids. */
  ours: number[];
  theirs: number[];
  fight: ArenaFight | undefined;
  /** It ended before it began (`noFight`): the season's record keeps it,
   *  no rating of a team, a champion or an enemy does (`played`). */
  noFight: boolean;
};

/** The games that were fought: what every rating reads. */
export const played = (gs: readonly Game[]) => gs.filter((g) => !g.noFight);

const outOf = (won: boolean | null): Outcome | null => (won == null ? null : won ? "W" : "L");

/** The arena choice of the record book: one arena, or all three. */
export type BookKind = LogKind | "all";
export const kindsOf = (k: BookKind): LogKind[] => (k === "all" ? [...LOG_KINDS] : [k]);

/** Every game of `kinds` since `fromMs`, oldest first. A battle whose
 *  result was not read is no game. */
export function games(log: ArenaLog, kinds: readonly LogKind[], fromMs: number): Game[] {
  const out: Game[] = [];
  const sorted = log.battles
    .filter((b) => kinds.includes(b.kind) && b.atMs >= fromMs)
    .sort((a, z) => a.atMs - z.atMs);
  const keyOf = teamKeys(log.battles);
  for (const b of sorted) {
    const tag = b.kind === "tagTeam";
    const n = Math.max(1, b.teams.length);
    b.teams.forEach((team, i) => {
      const o = outOf(tag ? (b.rounds[i] ?? b.won) : b.won);
      if (!o) return;
      const fight = b.fights[tag ? i : 0];
      const fought = (fight?.units ?? []).filter((u) => u.ally).map((u) => baseTypeId(u.typeId));
      const met = (fight?.units ?? []).filter((u) => !u.ally).map((u) => baseTypeId(u.typeId));
      // No fight read: the side as picked, less the champion the other side
      // banned — she sat it out.
      const benched = (ids: readonly number[], ours: boolean) => {
        const ban = b.draft?.steps.find((s) => s.kind === "ban" && s.ours !== ours)?.typeId;
        const side = ids.map(baseTypeId);
        const at = ban == null ? -1 : side.indexOf(baseTypeId(ban));
        return at < 0 ? side : side.filter((_, k) => k !== at);
      };
      out.push({
        b,
        round: i,
        atMs: b.atMs,
        // A team is its champions, not its preset slot;
        // Live Arena keeps its draft team.
        teamKey: b.draft?.teamId || String(keyOf(b, i) ?? team.id),
        teamName: team.name,
        out: o,
        // ponytail: a Tag Team series' points split evenly over its battles —
        // the game gives them per series; per battle needs the result screen's own.
        points: (b.points ?? 0) / (tag ? n : 1),
        ours: fought.length ? fought : benched(team.champs, true),
        theirs: met.length ? met : benched(b.enemyTeams[tag ? i : 0] ?? [], false),
        fight,
        noFight: noFight(b),
      });
    });
  }
  return out;
}

export type Wlt = {
  g: number;
  w: number;
  l: number;
  pct: number | null;
};

/** W-L, and the share won. */
export function wlt(gs: readonly Pick<Game, "out">[]): Wlt {
  const w = gs.filter((g) => g.out === "W").length;
  const n = gs.length;
  return { g: n, w, l: n - w, pct: n ? w / n : null };
}

export type Streak = { out: Outcome; n: number; fromMs: number; toMs: number };

/** The run of one outcome the games end on, and the longest of wins. */
export function streaks(gs: readonly Game[]): {
  now: Streak | null;
  longestW: Streak | null;
} {
  let now: Streak | null = null;
  let longestW: Streak | null = null;
  for (const g of gs) {
    const prev: Streak | null = now;
    const next: Streak =
      prev && prev.out === g.out
        ? { ...prev, n: prev.n + 1, toMs: g.atMs }
        : { out: g.out, n: 1, fromMs: g.atMs, toMs: g.atMs };
    if (next.out === "W" && (!longestW || next.n > longestW.n)) longestW = next;
    now = next;
  }
  return { now, longestW };
}

/** The last `n` games. */
export const lastN = (gs: readonly Game[], n: number) => wlt(gs.slice(-n));

/** Our damage dealt against taken, each game: the record the damage says
 *  a team "should" have (a Pythagorean expectation, exponent 2). */
export function expectedPct(gs: readonly Game[]): number | null {
  let dealt = 0;
  let taken = 0;
  for (const g of gs)
    for (const u of g.fight?.units ?? [])
      if (u.ally) {
        dealt += u.dealt;
        taken += u.taken;
      }
  return dealt + taken > 0 ? dealt ** 2 / (dealt ** 2 + taken ** 2) : null;
}

const sideSum = (f: ArenaFight | undefined, ally: boolean, k: "dealt" | "taken" | "healed") =>
  (f?.units ?? []).filter((u) => u.ally === ally).reduce((s, u) => s + u[k], 0);

/** Damage dealt less taken, per game with a recorded fight; null for none. */
function dmgPerGame(gs: readonly Game[]): number | null {
  const fought = gs.filter((g) => g.fight?.units.length);
  return fought.length
    ? fought.reduce(
        (s, g) => s + sideSum(g.fight, true, "dealt") - sideSum(g.fight, false, "dealt"),
        0,
      ) / fought.length
    : null;
}

export type StandingRow = Wlt & {
  teamKey: string;
  teamName: string;
  /** The champions of its last game, ours (grade-free type ids). */
  champs: number[];
  streak: Streak | null;
  last10: Wlt;
  /** Live Arena: picking first and second. */
  first: Wlt;
  second: Wlt;
  points: number;
  /** Damage dealt less taken, per game with a recorded fight. */
  dmgPerGame: number | null;
  /** The battle's length (Live Arena), mean ms. */
  meanMs: number | null;
};

/** Every team that played, most games first. */
export function standings(gs: readonly Game[]): StandingRow[] {
  const by = new Map<string, Game[]>();
  for (const g of played(gs)) by.set(g.teamKey, [...(by.get(g.teamKey) ?? []), g]);
  return [...by.entries()]
    .map(([teamKey, list]) => {
      const timed = list.flatMap((g) => g.b.draft?.battleMs ?? []);
      return {
        ...wlt(list),
        teamKey,
        teamName: list[list.length - 1]!.teamName,
        champs: list[list.length - 1]!.ours,
        streak: streaks(list).now,
        last10: lastN(list, 10),
        first: wlt(list.filter((g) => g.b.draft?.weFirst === true)),
        second: wlt(list.filter((g) => g.b.draft?.weFirst === false)),
        points: list.reduce((s, g) => s + g.points, 0),
        dmgPerGame: dmgPerGame(list),
        meanMs: timed.length ? timed.reduce((s, x) => s + x, 0) / timed.length : null,
      };
    })
    .sort((a, z) => z.g - a.g);
}

/** One line of the splits: a name (a stable kind and its value), its games. */
export type Split = { group: SplitGroup; key: string; games: Game[] };
export type SplitGroup = "draft" | "hour" | "points" | "leader" | "length" | "after";

/** The same games cut every way the log can tell. A cut with no game is
 *  left out. `leaderOf` names our leader's type id where the draft kept it. */
export function splits(all: readonly Game[], leaderOf: (g: Game) => number | null): Split[] {
  const gs = played(all);
  const cuts: Split[] = [];
  const add = (group: SplitGroup, key: string, pick: (g: Game, i: number) => boolean) => {
    const list = gs.filter(pick);
    if (list.length) cuts.push({ group, key, games: list });
  };
  add("draft", "first", (g) => g.b.draft?.weFirst === true);
  add("draft", "second", (g) => g.b.draft?.weFirst === false);
  for (let h = 0; h < 24; h += 2)
    add("hour", String(h), (g) => Math.floor(new Date(g.atMs).getUTCHours() / 2) * 2 === h);
  const pts = (g: Game) => {
    const d = g.b.draft;
    return d?.us.points != null && d.them.points != null ? d.them.points - d.us.points : null;
  };
  add("points", "more", (g) => (pts(g) ?? 0) > 0);
  add("points", "fewer", (g) => (pts(g) ?? 0) < 0);
  const leaders = [...new Set(gs.flatMap((g) => leaderOf(g) ?? []))];
  for (const l of leaders) add("leader", String(l), (g) => leaderOf(g) === l);
  const ms = (g: Game) => g.b.draft?.battleMs ?? null;
  add("length", "short", (g) => (ms(g) ?? Infinity) < 2 * MINUTE_MS);
  add("length", "mid", (g) => {
    const m = ms(g);
    return m != null && m >= 2 * MINUTE_MS && m <= 10 * MINUTE_MS;
  });
  add("length", "long", (g) => (ms(g) ?? 0) > 10 * MINUTE_MS);
  add("after", "loss", (_, i) => i > 0 && gs[i - 1]!.out === "L");
  add("after", "win", (_, i) => i > 0 && gs[i - 1]!.out === "W");
  return cuts;
}

/** One champion's line, ours or theirs. */
export type ChampLine = Wlt & {
  typeId: number;
  /** Live Arena: drafted (ours) or picked (theirs), banned, led. */
  drafted: number;
  meanPick: number | null;
  banned: number;
  led: Wlt;
  points: number;
  dealt: number;
  healed: number;
  taken: number;
  casts: number;
  turns: number;
  kills: number;
  deaths: number;
  /** Our record in the games where this champion was banned by the other
   *  side's ban — for theirs, the games WE banned them. */
  bannedRec: Wlt;
  /** Games with a fight this champion is in. */
  fought: number;
  /** Games where they dealt the most of their side. */
  top: number;
  /** Theirs: their first pick. */
  firstPick: number;
};

const sumUnit = (u: UnitSummary) => u.skills.reduce((s, k) => s + k.casts, 0);

/** Every champion of one side across the games, most games first. Ours by
 *  our type id; theirs by theirs. `led` reads each game's leader of that
 *  side (type id), `pickNo` the champion's place in that side's picks. */
export function champLines(gs: readonly Game[], ally: boolean): ChampLine[] {
  const by = new Map<number, ChampLine>();
  const line = (typeId: number): ChampLine => {
    let l = by.get(typeId);
    if (!l) {
      l = {
        typeId,
        ...wlt([]),
        drafted: 0,
        meanPick: null,
        banned: 0,
        led: wlt([]),
        points: 0,
        dealt: 0,
        healed: 0,
        taken: 0,
        casts: 0,
        turns: 0,
        kills: 0,
        deaths: 0,
        bannedRec: wlt([]),
        fought: 0,
        top: 0,
        firstPick: 0,
      };
      by.set(typeId, l);
    }
    return l;
  };
  const picks = new Map<number, number[]>();
  const results = new Map<number, Game[]>();
  const ledGames = new Map<number, Game[]>();
  const bannedGames = new Map<number, Game[]>();
  for (const g of gs) {
    // A game never fought keeps its picks, never a result.
    const side = g.noFight ? [] : ally ? g.ours : g.theirs;
    for (const c of side) results.set(c, [...(results.get(c) ?? []), g]);
    const d = g.b.draft;
    if (d) {
      const mine = d.steps.filter((s) => s.kind === "pick" && s.ours === ally && s.typeId != null);
      mine.forEach((s, i) => {
        const c = baseTypeId(s.typeId!);
        line(c).drafted++;
        picks.set(c, [...(picks.get(c) ?? []), i + 1]);
        if (i === 0) line(c).firstPick++;
      });
      // The other side's ban takes one of this side's champions out.
      const ban = d.steps.find((s) => s.kind === "ban" && s.ours !== ally);
      if (ban?.typeId != null) {
        const c = baseTypeId(ban.typeId);
        line(c).banned++;
        bannedGames.set(c, [...(bannedGames.get(c) ?? []), g]);
      }
      const lead = draftLeader(d, ally);
      if (lead != null) {
        const c = baseTypeId(lead);
        ledGames.set(c, [...(ledGames.get(c) ?? []), g]);
      }
    }
    const units = (g.fight?.units ?? []).filter((u) => u.ally === ally);
    const top = units.reduce<UnitSummary | null>((z, u) => (!z || u.dealt > z.dealt ? u : z), null);
    for (const u of units) {
      const l = line(baseTypeId(u.typeId));
      l.dealt += u.dealt;
      l.healed += u.healed;
      l.taken += u.taken;
      l.casts += sumUnit(u);
      l.kills += u.kills;
      l.turns += u.turns;
      if (u.died) l.deaths++;
      l.fought++;
      if (u === top && u.dealt > 0) l.top++;
    }
  }
  for (const [c, list] of results) {
    const l = line(c);
    Object.assign(l, wlt(list));
    l.points = list.reduce((s, g) => s + g.points, 0);
  }
  for (const [c, p] of picks) line(c).meanPick = p.reduce((s, x) => s + x, 0) / p.length;
  for (const [c, list] of ledGames) line(c).led = wlt(list);
  for (const [c, list] of bannedGames) line(c).bannedRec = wlt(list);
  return [...by.values()].sort((a, z) => z.g - a.g || z.drafted - a.drafted);
}

/** Our champions that won the most against one of theirs, at least `min`
 *  games together: the best answer to them. */
export function bestAnswer(
  gs: readonly Game[],
  theirs: number,
  min = 3,
): { typeId: number; rec: Wlt } | null {
  const by = new Map<number, Game[]>();
  for (const g of played(gs))
    if (g.theirs.includes(theirs)) for (const c of g.ours) by.set(c, [...(by.get(c) ?? []), g]);
  let best: { typeId: number; rec: Wlt } | null = null;
  for (const [typeId, list] of by) {
    const rec = wlt(list);
    if (rec.g >= min && (!best || (rec.pct ?? 0) > (best.rec.pct ?? 0))) best = { typeId, rec };
  }
  return best;
}

/** Grade-free champions, order aside: one side. */
const sideKey = (ids: readonly number[]) => [...ids].sort((a, z) => a - z).join(",");

export type SideRow = Wlt & {
  champs: number[];
  points: number;
  lastMs: number;
  dmg: number | null;
};

/** The sides that played together (our champions that fought), at least
 *  `min` games, best first. */
export function sides(gs: readonly Game[], min = 1): SideRow[] {
  const by = new Map<string, Game[]>();
  for (const g of played(gs)) {
    if (!g.ours.length) continue;
    const k = sideKey(g.ours);
    by.set(k, [...(by.get(k) ?? []), g]);
  }
  return [...by.values()]
    .filter((list) => list.length >= min)
    .map((list) => ({
      ...wlt(list),
      champs: [...list[0]!.ours].sort((a, z) => a - z),
      points: list.reduce((s, g) => s + g.points, 0),
      lastMs: list[list.length - 1]!.atMs,
      dmg: dmgPerGame(list),
    }))
    .sort((a, z) => z.g - a.g || (z.pct ?? 0) - (a.pct ?? 0));
}

/** Every pair of our champions that played together, and their record. */
export function duos(gs: readonly Game[]): Map<string, Wlt> {
  const by = new Map<string, Game[]>();
  for (const g of played(gs)) {
    const ids = [...new Set(g.ours)].sort((a, z) => a - z);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const k = `${ids[i]},${ids[j]}`;
        by.set(k, [...(by.get(k) ?? []), g]);
      }
  }
  return new Map([...by].map(([k, list]) => [k, wlt(list)]));
}
export const duoKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

export type HeadToHead = Wlt & {
  enemyId: number;
  name: string;
  last: Game;
  theirs: Map<number, number>;
};

/** Each enemy met in the games (by user id), most met first. */
export function headToHead(gs: readonly Game[]): HeadToHead[] {
  const by = new Map<number, Game[]>();
  for (const g of played(gs))
    if (g.b.enemyId) by.set(g.b.enemyId, [...(by.get(g.b.enemyId) ?? []), g]);
  return [...by.entries()]
    .map(([enemyId, list]) => {
      const theirs = new Map<number, number>();
      for (const g of list) for (const c of g.theirs) theirs.set(c, (theirs.get(c) ?? 0) + 1);
      const last = list[list.length - 1]!;
      return { ...wlt(list), enemyId, name: last.b.enemyName, last, theirs };
    })
    .sort((a, z) => z.g - a.g || z.last.atMs - a.last.atMs);
}

export type RecordKind =
  | "longestWin"
  | "fastestWin"
  | "longestBattle"
  | "mostDealt"
  | "mostHealed"
  | "bestDay"
  | "mostPointsDay";
export type BookRecord = {
  k: RecordKind;
  value: number;
  at: Game;
  typeId?: number;
  dayMs?: number;
  w?: number;
  l?: number;
};

/** The book's records: the longest win streak, the fastest win and the
 *  longest battle (Live Arena keeps a battle's length), the most one
 *  champion dealt and healed in a game, the best day. */
export function records(gs: readonly Game[]): BookRecord[] {
  const out: BookRecord[] = [];
  const s = streaks(gs).longestW;
  const atOf = (ms: number) => gs.find((g) => g.atMs === ms)!;
  if (s) out.push({ k: "longestWin", value: s.n, at: atOf(s.fromMs) });
  // A game never fought timed the wait for its result screen, not a battle.
  const timed = played(gs).filter((g) => g.b.draft?.battleMs != null);
  const wins = timed.filter((g) => g.out === "W");
  const minBy = (list: Game[], f: (g: Game) => number) =>
    list.reduce<Game | null>((z, g) => (!z || f(g) < f(z) ? g : z), null);
  const ms = (g: Game) => g.b.draft!.battleMs!;
  const fast = minBy(wins, ms);
  if (fast) out.push({ k: "fastestWin", value: ms(fast), at: fast });
  const long = minBy(timed, (g) => -ms(g));
  if (long) out.push({ k: "longestBattle", value: ms(long), at: long });
  for (const [k, f] of [
    ["mostDealt", "dealt"],
    ["mostHealed", "healed"],
  ] as const) {
    let best: BookRecord | null = null;
    for (const g of gs)
      for (const u of g.fight?.units ?? [])
        if (u.ally && u[f] > (best?.value ?? 0))
          best = { k, value: u[f], at: g, typeId: baseTypeId(u.typeId) };
    if (best) out.push(best);
  }
  const days = daily(gs);
  const bestDay = days.reduce<DayLine | null>(
    (z, d) => (!z || d.rec.w - d.rec.l > z.rec.w - z.rec.l ? d : z),
    null,
  );
  if (bestDay)
    out.push({
      k: "bestDay",
      value: bestDay.rec.w,
      w: bestDay.rec.w,
      l: bestDay.rec.l,
      at: bestDay.games[0]!,
      dayMs: bestDay.dayMs,
    });
  const ptsDay = days.reduce<DayLine | null>((z, d) => (!z || d.points > z.points ? d : z), null);
  if (ptsDay && ptsDay.points > 0)
    out.push({
      k: "mostPointsDay",
      value: ptsDay.points,
      at: ptsDay.games[0]!,
      dayMs: ptsDay.dayMs,
    });
  return out;
}

export type DayLine = {
  dayMs: number;
  rec: Wlt;
  points: number;
  games: Game[];
};

/** The games by game day (00:00 UTC, the game's daily update), oldest first. */
export function daily(gs: readonly Game[]): DayLine[] {
  const by = new Map<number, Game[]>();
  for (const g of gs) {
    const d = dayStartMs(g.atMs);
    by.set(d, [...(by.get(d) ?? []), g]);
  }
  return [...by.entries()]
    .sort((a, z) => a[0] - z[0])
    .map(([dayMs, list]) => ({
      dayMs,
      rec: wlt(list),
      points: list.reduce((s, g) => s + g.points, 0),
      games: list,
    }));
}

/** The season game by game: points so far, and the share of the last ten
 *  won. */
export function seasonLine(gs: readonly Game[]): { points: number[]; last10: number[] } {
  const points: number[] = [];
  const last10: number[] = [];
  let sum = 0;
  gs.forEach((g, i) => {
    sum += g.points;
    points.push(sum);
    last10.push(wlt(gs.slice(Math.max(0, i - 9), i + 1)).pct ?? 0);
  });
  return { points, last10 };
}
