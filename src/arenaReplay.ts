// THE REPLAY — how well the arena chances hold, measured on the log itself.
// Battle by battle in time order, the model learns
// from the battles BEFORE one and gives that one its chance, the way a leg
// would have at the time; then every chance is held against what happened.
// A change to the model is measured with it before it ships:
// `npm run arena:replay` (scripts/arena-replay.mjs) prints it.
//
// Pure: no React, no api.

import type { ArenaEnemy } from "./api";
import {
  buildsWithPicked,
  isListBattle,
  soloBuilds,
  type ArenaBattle,
  type ArenaKind,
  type ArenaLog,
  type UnitBuild,
  restedLog,
} from "./arenaLog";
import {
  chanceOf,
  gearFacing,
  gearOfBuild,
  kitOfBuild,
  kitsFacing,
  modelOf,
  ourSide,
  type LearnFrom,
  type OursNow,
} from "./arenaModel";
import { enemyGearFacing, rememberedWins, seriesChance } from "./arenaPlan";
import { providers } from "./providers";
import { champsIn, fightOf, foughtBy, teamKeys, triesOf } from "./arenaStats";
import gameSurface from "./gameSurface";

/** What is scored: a Classic battle, one battle of a Tag Team series, or
 *  the series as a whole. */
export type ReplayKind = ArenaKind | "series";

/** One chance held against its result. `shown` is what the app showed when
 *  it picked (the log keeps it per battle and per series). */
export type ReplayRow = { kind: ReplayKind; p: number; won: boolean; shown: number | null };

/** How a set of chances held. The flat numbers are what saying the win
 *  rate every time would have scored — a model worse than that adds noise. */
export type ReplayScore = {
  n: number;
  wonRate: number;
  meanP: number;
  logLoss: number;
  logLossFlat: number;
  brier: number;
  brierFlat: number;
  /** How often a won battle got a higher chance than a lost one (0.5 = a
   *  coin flip). NaN with no wins or no losses. */
  auc: number;
  /** Per tenth of the chance: battles, and the share won. */
  bins: { from: number; n: number; wonRate: number }[];
};

/** First tries against a defence one of our teams had beaten before. */
export type ReplayRematches = {
  replayed: { n: number; won: number };
  other: { n: number; won: number };
};

export type Replay = {
  rows: ReplayRow[];
  /** The model as it stands now. */
  model: Partial<Record<ReplayKind, ReplayScore>>;
  /** The chances the app showed at the time — older models among them. */
  shown: Partial<Record<ReplayKind, ReplayScore>>;
  rematches: Record<ArenaKind, ReplayRematches>;
};

export function scoreOf(rows: readonly { p: number; won: boolean }[]): ReplayScore | null {
  if (!rows.length) return null;
  const n = rows.length;
  const y = (r: { won: boolean }) => (r.won ? 1 : 0);
  const wonRate = rows.reduce((s, r) => s + y(r), 0) / n;
  const clip = (p: number) => Math.min(1 - 1e-4, Math.max(1e-4, p));
  const ll = (p: number, won: boolean) => -Math.log(won ? clip(p) : 1 - clip(p));
  const pos = rows.filter((r) => r.won);
  const neg = rows.filter((r) => !r.won);
  let pairs = 0;
  for (const a of pos) for (const b of neg) pairs += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0;
  const bins = Array.from({ length: 10 }, (_, i) => {
    const xs = rows.filter((r) => Math.min(9, Math.floor(r.p * 10)) === i);
    return {
      from: i / 10,
      n: xs.length,
      wonRate: xs.length ? xs.filter((r) => r.won).length / xs.length : 0,
    };
  }).filter((b) => b.n > 0);
  return {
    n,
    wonRate,
    meanP: rows.reduce((s, r) => s + r.p, 0) / n,
    logLoss: rows.reduce((s, r) => s + ll(r.p, r.won), 0) / n,
    logLossFlat: rows.reduce((s, r) => s + ll(wonRate, r.won), 0) / n,
    brier: rows.reduce((s, r) => s + (r.p - y(r)) ** 2, 0) / n,
    brierFlat: wonRate * (1 - wonRate),
    auc: pos.length && neg.length ? pairs / pos.length / neg.length : NaN,
    bins,
  };
}

/** Our copies as a battle fought them, aura out: the "now" its pick saw. */
function gearOf(b: ArenaBattle): OursNow {
  const by = new Map<number, UnitBuild>();
  for (const f of b.fights)
    for (const u of buildsWithPicked(b, soloBuilds(f.builds)))
      if (u.ally && u.heroId) by.set(u.heroId, u);
  for (const u of b.picked) if (u.heroId && !by.has(u.heroId)) by.set(u.heroId, u);
  return (id) => {
    const u = by.get(id);
    return u ? { speed: u.stats.speed ?? null, kit: kitOfBuild(u) } : null;
  };
}

/** The board's view of a recorded enemy — what `rememberedWins` reads. */
const asEnemy = (b: ArenaBattle): ArenaEnemy => ({
  row: 0,
  userId: b.enemyId,
  name: b.enemyName,
  teamPower: b.enemyPower,
  accountPower: b.enemyAccountPower,
  status: "none",
  playable: true,
  teams: b.enemyTeams,
});

/**
 * Replays the log. The first `warmup` battles only teach. Each battle's
 * gear and builds are read as a pick would have them: ours from the battle
 * (our champions as they fought), theirs as the pick reads them
 * (`enemyGearFacing`, `ArenaScout`) from the EARLIER battles, an opponent's
 * builds a day after their battle (`restedLog`); Classic's gear terms read how
 * a champion is usually built.
 *
 * `refit` above 1 fits the model once per that many battles, from the
 * battles before the first of them — never one it then scores. Quicker for
 * trying an idea; the figures to judge a change by are the default's.
 *
 * `h.regearPct` tells an enemy's regear (`powerMoved`), as Settings › Arena
 * holds it; so are the meta day and its share (`h.metaMs`, `h.metaShare`).
 */
export function replay(log: ArenaLog, h: Omit<LearnFrom, "nowMs">, warmup = 20, refit = 1): Replay {
  const battles = log.battles.filter(isListBattle).sort((a, b) => a.atMs - b.atMs);
  // Live Arena battles are not replayed (no list picks them), but the model
  // learns from them like the others.
  const live = log.battles.filter((b) => !isListBattle(b));
  // A whole number of battles per fit; anything else fits every battle.
  const every = Math.max(1, Math.floor(refit) || 1);
  const rows: ReplayRow[] = [];
  const blank = () => ({ replayed: { n: 0, won: 0 }, other: { n: 0, won: 0 } });
  const rematches: Record<ArenaKind, ReplayRematches> = { classic: blank(), tagTeam: blank() };
  const pastAt = (i: number): ArenaLog =>
    restedLog(
      {
        ...log,
        battles: [...battles.slice(0, i), ...live.filter((x) => x.atMs < battles[i]!.atMs)],
        defences: log.defences.filter((d) => d.atMs < battles[i]!.atMs),
      },
      battles[i]!.atMs,
    );
  let fitted: { at: number; past: ArenaLog } | null = null;
  const tries = triesOf(log);
  battles.forEach((b, i) => {
    if (b.won == null || i < warmup) return;
    const past = pastAt(i);
    const learnFrom = { ...h, nowMs: b.atMs };
    const fitAt = warmup + Math.floor((i - warmup) / every) * every;
    if (fitted?.at !== fitAt) fitted = { at: fitAt, past: fitAt === i ? past : pastAt(fitAt) };
    // "Now" is the gear this battle was fought in: the model learns the
    // earlier battles as a pick would have before it.
    const now = gearOf(b);
    const m = modelOf(fitted.past, b.kind, { ...h, nowMs: battles[fitAt]!.atMs }, now);
    const classic = b.kind === "classic";
    const metGear = enemyGearFacing(past, b.kind, learnFrom);
    const metBuilds = providers.arenaScout.enemyBuilds(past, b.kind, () => true, learnFrom).builds;
    const keyOf = teamKeys([...past.battles, b]);
    const ps = b.teams.map((team, r) => {
      const fight = fightOf(b, r);
      const ours: UnitBuild[] = (fight?.builds ?? []).filter((u) => u.ally);
      const theirTeam = b.enemyTeams[classic ? 0 : r] ?? [];
      const c = chanceOf(
        m,
        ourSide(team, foughtBy(b, r), keyOf(b, r)),
        theirTeam,
        classic ? b.myPower : null,
        classic ? b.enemyPower : null,
        gearFacing(
          ours.flatMap((u) => gearOfBuild(u) ?? []),
          // The champions fielded, not the builds kept: a fight that lost
          // one ally's build is not a whole side.
          champsIn(b, r).length,
          metGear(asEnemy(b), theirTeam),
        ),
        kitsFacing(
          ours.flatMap((u) => kitOfBuild(u) ?? []),
          metBuilds(asEnemy(b), theirTeam),
        ),
      );
      const won = b.rounds[r] ?? b.won;
      if (won != null) rows.push({ kind: b.kind, p: c.p, won, shown: classic ? b.chance : null });
      return c.p;
    });
    if (!classic && ps.length === gameSurface.arena.boards.tagTeam.teamsPerBattle)
      rows.push({
        kind: "series",
        p: seriesChance(ps),
        won: b.won,
        shown: b.chance,
      });
    if (tries.get(b.id) === 1) {
      const beat = rememberedWins(past, b.kind, asEnemy(b), learnFrom, now);
      if (beat.some((id) => id != null)) {
        const same = beat.every((id, r) => id == null || (b.teams[r] && keyOf(b, r)) === id);
        const at = rematches[b.kind][same ? "replayed" : "other"];
        at.n++;
        if (b.won) at.won++;
      }
    }
  });
  const by = (pick: (r: ReplayRow) => number | null) => {
    const out: Partial<Record<ReplayKind, ReplayScore>> = {};
    for (const k of ["classic", "tagTeam", "series"] as const) {
      const xs = rows.flatMap((r) => {
        const p = pick(r);
        return r.kind === k && p != null ? [{ p, won: r.won }] : [];
      });
      const s = scoreOf(xs);
      if (s) out[k] = s;
    }
    return out;
  };
  return { rows, model: by((r) => r.p), shown: by((r) => r.shown), rematches };
}
