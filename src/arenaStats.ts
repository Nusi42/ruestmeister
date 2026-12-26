// THE ARENA RECORD — what the Arena page draws from the arena log: the
// totals, each team's win rate by week, the teams-against-champions grid,
// the champions and enemy teams that cost the most. Pure: no React, no api.
//
// One rule runs through all of it: Tag Team is counted per BATTLE (our team
// i against their team i), the way the game counts its points; Classic has
// the one battle.

import { grouped } from "./i18n/locale";
import {
  idsKey,
  soloBuilds,
  type ArenaBattle,
  type ArenaLog,
  type AuraEstimate,
  type LogKind,
  type UnitBuild,
  noFight,
  isLogKind,
  NOT_SAVED,
  buildsWithPicked,
} from "./arenaLog";
import { DAY_MS, MINUTE_MS } from "./timeUnits";
import { LEARN_ALL, weightedMedian, weightOf, type LearnFrom } from "./logistic";
import { baseTypeId } from "./heroKind";
import type { GroupStrength } from "./arenaModel";
import type { HeroBaseStats } from "./api";
import gameSurface from "./gameSurface";
import {
  capstoneMasteriesOf,
  CRIT_DMG_AXIS,
  CRIT_RATE_AXIS,
  heroSheetAt,
  ROLE_AXIS,
  SETS_BY_SKILL,
  setGrantsSkill,
  completedSetPieces,
  byStatOrder,
  stageAuraShifts,
  type StatRole,
} from "./optimizer/model";

/** The roles on the sheet, as every stat list shows them. */
const SHEET_ROLES = (Object.keys(ROLE_AXIS) as StatRole[]).sort((a, z) =>
  byStatOrder(ROLE_AXIS[a]!, ROLE_AXIS[z]!),
);

export const PERIODS = ["days7", "days30", "season", "all"] as const;
export type Period = (typeof PERIODS)[number];

/** One arena's season as the game's static data times it (SSOT
 *  `arena.seasons`): `seasonMinutes` long, again every `seasonMinutes` +
 *  `breakMinutes` from `startUtc`. */
type SeasonClock = { startUtc: string; seasonMinutes: number; breakMinutes: number };
const SEASONS = gameSurface.arena.seasons as Readonly<Record<string, SeasonClock | undefined>>;

/** When the season of arena `kind` that `nowMs` falls in began — between two
 *  seasons, the one that just ended. Null for a kind without one ("all",
 *  where each arena keeps its own) or before the first. */
export function seasonStartMs(kind: string, nowMs: number): number | null {
  const s = SEASONS[kind];
  if (!s) return null;
  const start = Date.parse(s.startUtc);
  const cycle = (s.seasonMinutes + s.breakMinutes) * MINUTE_MS;
  if (!(cycle > 0) || nowMs < start) return null;
  return start + Math.floor((nowMs - start) / cycle) * cycle;
}

/** Whether `ms` falls inside a season of arena `kind`, not in the break
 *  after it. The Siege's season is its 48 h battle: a Siege fight outside
 *  it was a test fight, the only kind the setup before it allows. */
export function inSeason(kind: string, ms: number): boolean {
  const start = seasonStartMs(kind, ms);
  const s = SEASONS[kind];
  return start != null && s != null && ms - start < s.seasonMinutes * MINUTE_MS;
}

const TRIES = new WeakMap<readonly ArenaBattle[], ReadonlyMap<string, number>>();

/** Which try at one defence each battle was: the
 *  same enemy, the same champions at the exact same power, in the same
 *  season (the Siege: the same Siege, its test battles apart). A win starts
 *  the count again. Live Arena has none, and neither has a battle missing
 *  the enemy or the power. Worked out from the log, once per log. */
export function triesOf(log: Pick<ArenaLog, "battles">): ReadonlyMap<string, number> {
  const held = TRIES.get(log.battles);
  if (held) return held;
  const out = new Map<string, number>();
  const since = new Map<string, number>();
  for (const b of [...log.battles].sort((a, z) => a.atMs - z.atMs)) {
    if (b.kind === "live" || !b.enemyId || !b.enemyPower) continue;
    const team = b.enemyTeams.map(idsKey).join("/");
    const season = seasonStartMs(b.kind, b.atMs) ?? 0;
    const key = [b.kind, b.test ? "test" : "", season, b.enemyId, b.enemyPower, team].join("|");
    const n = (since.get(key) ?? 0) + 1;
    out.set(b.id, n);
    since.set(key, b.won === true ? 0 : n);
  }
  TRIES.set(log.battles, out);
  return out;
}

export { grouped };
/** Signed, grouped: +432, −12. */
export const signed = (n: number) =>
  (n > 0 ? "+" : n < 0 ? "−" : "") + grouped(Math.abs(Math.round(n)));
const WEEK_MS = 7 * DAY_MS;

/** Where a Period's window starts. "season" needs the arena (`kind`); one
 *  without a season reads every battle. */
export function since(period: Period, nowMs: number, kind = "all"): number {
  if (period === "season") return seasonStartMs(kind, nowMs) ?? 0;
  return period === "days7" ? nowMs - WEEK_MS : period === "days30" ? nowMs - 30 * DAY_MS : 0;
}

/** A battle team's champions as a record is kept under them: grade-free
 *  type ids, each once. */
const champsOf = (champs: readonly number[]) =>
  [...new Set(champs.map(baseTypeId))].sort((x, y) => x - y);

/** FNV-1a of `text`'s UTF-16 code units, unsigned 32-bit. `appTeamNumber`
 *  stores ids made from it: the loop must not change. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const hashKey = (text: string) => 2 ** 32 + fnv1a(text);

/** The key of a lineup (`champsOf`), never 0. Slot ids are small; a lineup
 *  key starts at 2^32, so the two never meet in one map. */
export const champsKey = (champs: readonly number[]): number => hashKey(champsOf(champs).join(","));

/** The key of a team by WHICH copies fought (roster ids): two copies of one
 *  champion, geared apart, are two teams. */
export const copiesKey = (heroIds: readonly number[]): number => hashKey(`r${idsKey(heroIds)}`);

/** Team `i`'s fight of a battle: Classic Arena has one fight. */
export const fightOf = (b: ArenaBattle, i: number) => b.fights[b.kind === "classic" ? 0 : i];

/** The allies who fought team `i`'s fight of a battle, as type ids. */
export const foughtBy = (b: ArenaBattle, i: number): number[] =>
  (fightOf(b, i)?.units ?? []).filter((u) => u.ally).map((u) => u.typeId);

/** Team `i`'s champions (type ids): as saved, else the allies who fought. */
export const champsIn = (b: ArenaBattle, i: number): number[] => {
  const team = b.teams[i];
  return team?.champs.length ? team.champs : foughtBy(b, i);
};

/** Which of our copies team `i` of a battle fielded, in its champions'
 *  order: off its fight's builds, else as picked. Null where one is not
 *  named — a capture or log entry older than the field. */
export function copiesIn(b: ArenaBattle, i: number): number[] | null {
  const champs = champsIn(b, i);
  if (!champs.length) return null;
  const fight = fightOf(b, i);
  const pool = buildsWithPicked(b, fight?.builds ?? []).filter((u) => u.ally && u.heroId);
  const used = new Set<number>();
  const ids: number[] = [];
  for (const c of champs) {
    const u = pool.find((x) => !used.has(x.heroId) && baseTypeId(x.typeId) === baseTypeId(c));
    if (!u) return null;
    used.add(u.heroId);
    ids.push(u.heroId);
  }
  return ids;
}

/** Where a battle team's record is kept (another
 *  team in the same preset slot made the stats weird): its CHAMPIONS — the
 *  copies that fought where the battle names them, else their type ids (the
 *  team's `champs`, else the allies that fought) — not the slot. A team
 *  with none recorded counts for its slot only while that slot has no
 *  known lineup in these battles; otherwise it is nobody's (null).
 *  `slot(id)` is that fallback alone, for a saved team nothing is known of. */
export type TeamKeyOf = {
  (b: ArenaBattle, i: number): number | null;
  slot: (id: number) => number | null;
};

/** The one `TeamKeyOf` for a set of battles. */
export function teamKeys(battles: readonly ArenaBattle[]): TeamKeyOf {
  const lined = new Set<number>();
  for (const b of battles)
    b.teams.forEach((t, i) => {
      if (champsIn(b, i).length) lined.add(t.id);
    });
  const slot = (id: number) => (id > NOT_SAVED && !lined.has(id) ? id : null);
  const of = (b: ArenaBattle, i: number) => {
    const copies = copiesIn(b, i);
    if (copies) return copiesKey(copies);
    const champs = champsIn(b, i);
    if (champs.length) return champsKey(champs);
    const team = b.teams[i];
    return team ? slot(team.id) : null;
  };
  return Object.assign(of, { slot });
}

/** One team's battle: which saved team, what it met, how it went, and our
 *  team's power (Classic only — Tag Team's screen shows the three summed). */
export type Bout = {
  /** The team's key (`teamKeys`): its champions, not its preset slot. */
  teamId: number;
  teamName: string;
  met: number[];
  won: boolean;
  atMs: number;
  power: number | null;
  /** The builds of the enemy team this battle met, as it began; empty where
   *  the battle kept none. */
  foes: UnitBuild[];
};

/** Every team's own battle, Tag Team's split three ways: team i's own result
 *  against their team i (a series whose battles were not read takes the
 *  whole result). The ONE place a battle is split — the record and the
 *  chance model both learn from it. */
export function bouts(battles: readonly ArenaBattle[], estimate?: AuraEstimate): Bout[] {
  const keyOf = teamKeys(battles);
  return battles.flatMap((b) =>
    // A battle that never began rates no team and no champion.
    noFight(b)
      ? []
      : b.teams.flatMap((team, i): Bout[] => {
          const won = b.rounds[i] ?? b.won;
          const key = keyOf(b, i);
          if (won == null || key == null) return [];
          const classic = b.kind === "classic";
          const met = b.enemyTeams[classic ? 0 : i] ?? [];
          const power = classic ? b.myPower : null;
          // Each enemy as herself: her leader's aura out (`soloBuilds`).
          const foes = soloBuilds(fightOf(b, i)?.builds ?? [], estimate).filter((u) => !u.ally);
          return [{ teamId: key, teamName: team.name, met, won, atMs: b.atMs, power, foes }];
        }),
  );
}

export type ArenaRecord = {
  battles: ArenaBattle[];
  /** Battles (Tag Team: series) played, and the share won. */
  count: number;
  wonPct: number | null;
  points: number;
  gems: number;
  /** The app's average chance for the battles it gave one, and how often
   *  those were won — whether its numbers can be believed. */
  predictedPct: number | null;
  predictedWonPct: number | null;
};

const pct = (w: number, n: number) => (n ? Math.round((100 * w) / n) : null);
/** The share of `all` won, in percent, unrounded (0 for none). */
const share = (all: readonly { won: boolean }[]) =>
  all.length ? (100 * all.filter((b) => b.won).length) / all.length : 0;
/** The share of `all` won, in whole percent — the "usually" every delta is read against. */
export const winPct = (all: readonly { won: boolean }[]) => Math.round(share(all));
/** A cell's own win rate, in whole percent. */
export const cellPct = (c: Cell) => Math.round((100 * c.w) / c.n);

/** `all`: the three arenas together. */
export function record(log: ArenaLog, kind: LogKind | "all", fromMs: number): ArenaRecord {
  const battles = log.battles.filter(
    (b) => (kind === "all" || b.kind === kind) && b.atMs >= fromMs,
  );
  const judged = battles.filter((b) => b.won != null);
  const withChance = judged.filter((b) => b.chance != null);
  return {
    battles,
    count: battles.length,
    wonPct: pct(judged.filter((b) => b.won).length, judged.length),
    points: battles.reduce((s, b) => s + (b.points ?? 0), 0),
    gems: log.gems
      // The arenas' gems only: an Iron Twins key refill is no arena's.
      .filter((g) => (kind === "all" ? isLogKind(g.kind) : g.kind === kind) && g.atMs >= fromMs)
      .reduce((s, g) => s + g.gems, 0),
    predictedPct: withChance.length
      ? Math.round((100 * withChance.reduce((s, b) => s + b.chance!, 0)) / withChance.length)
      : null,
    predictedWonPct: pct(withChance.filter((b) => b.won).length, withChance.length),
  };
}

export type TeamRow = { id: number; name: string; n: number; w: number; pct: number };

/** Each saved team that played, most battles first, named as it last was. */
export function teamRows(all: readonly Bout[]): TeamRow[] {
  const by = new Map<number, TeamRow>();
  for (const b of all) {
    const r = by.get(b.teamId) ?? { id: b.teamId, name: b.teamName, n: 0, w: 0, pct: 0 };
    r.n += 1;
    if (b.won) r.w += 1;
    r.name = b.teamName || r.name;
    by.set(b.teamId, r);
  }
  return [...by.values()].map((r) => ({ ...r, pct: cellPct(r) })).sort((a, b) => b.n - a.n);
}

/** Win rate over the period for the given teams, oldest first: null where a
 *  team did not play. Seven and thirty days read day by day, each a calendar
 *  day ending today (one week was a single point);
 *  every battle reads by week, counted back from now. */
export function byTime(
  all: readonly Bout[],
  teamIds: readonly number[],
  nowMs: number,
  period: Period,
  /** The arena, for "season": its days since the season began. */
  kind = "all",
): { startMs: number[]; series: { teamId: number; pct: (number | null)[] }[] } {
  // A day starts at local midnight, counted on the calendar: a fixed
  // 24 hours back across a clock change would start it an hour off.
  const dayStart = (back: number) => {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - back);
    return d.getTime();
  };
  const seasonFrom = period === "season" ? seasonStartMs(kind, nowMs) : null;
  const daily = period !== "all" && (period !== "season" || seasonFrom != null);
  const steps =
    period === "days7"
      ? 7
      : period === "days30"
        ? 30
        : seasonFrom != null
          ? Math.max(
              1,
              Math.round((dayStart(0) - new Date(seasonFrom).setHours(0, 0, 0, 0)) / DAY_MS) + 1,
            )
          : 12;
  const startMs = Array.from({ length: steps }, (_, i) =>
    daily ? dayStart(steps - 1 - i) : nowMs - (steps - i) * WEEK_MS,
  );
  const start = startMs[0]!;
  // The last step whose start the bout is not before.
  const stepOf = (atMs: number) => {
    let i = steps - 1;
    while (i > 0 && atMs < startMs[i]!) i -= 1;
    return i;
  };
  const series = teamIds.map((teamId) => {
    const n = new Array<number>(steps).fill(0);
    const w = new Array<number>(steps).fill(0);
    for (const b of all) {
      if (b.teamId !== teamId || b.atMs < start) continue;
      const i = stepOf(b.atMs);
      n[i] += 1;
      if (b.won) w[i] += 1;
    }
    return { teamId, pct: n.map((c, i) => (c ? Math.round((100 * w[i]!) / c) : null)) };
  });
  return { startMs, series };
}

export type Cell = { n: number; w: number };

export type Matchup = {
  typeId: number;
  /** Battles they were on the enemy team, and how those went for us. */
  all: Cell;
  pct: number;
  /** Against the overall win rate, in points: negative = they cost us. */
  delta: number;
  /** Each team's own record against them, by saved team id. */
  cells: Map<number, Cell>;
};

/** Counts one battle into a row's own record and its team's. */
function countBout(m: Pick<Matchup, "all" | "cells">, b: Bout): void {
  const cell = m.cells.get(b.teamId) ?? { n: 0, w: 0 };
  m.cells.set(b.teamId, cell);
  for (const c of [m.all, cell]) {
    c.n += 1;
    if (b.won) c.w += 1;
  }
}

/** Every enemy champion met at least `minMet` times, each team's record
 *  against them and all teams' together — hardest first. Champions are the
 *  ROWS (as many as were met), teams the columns (the
 *  old grid of the 12 most met showed every team but one blank). */
export function matchups(all: readonly Bout[], minMet: number): Matchup[] {
  if (!all.length) return [];
  const overall = share(all);
  const by = new Map<number, { all: Cell; cells: Map<number, Cell> }>();
  for (const b of all)
    for (const c of new Set(b.met)) {
      const m = by.get(c) ?? { all: { n: 0, w: 0 }, cells: new Map<number, Cell>() };
      countBout(m, b);
      by.set(c, m);
    }
  return [...by]
    .filter(([, m]) => m.all.n >= minMet)
    .map(([typeId, m]) => {
      const pct = (100 * m.all.w) / m.all.n;
      return { typeId, ...m, pct: Math.round(pct), delta: Math.round(pct - overall) };
    })
    .sort((a, b) => a.delta - b.delta || b.all.n - a.all.n);
}

/** A build as Matchups groups it: its EFFECT sets and their pieces
 *  — sets whose worn pieces grant a skill, which the
 *  numbers cannot show. Stat sets and stray pieces fold into the stats the
 *  row states. `seen` = only what an older battle's skills gave away, so it
 *  never shares a row with a known build of the same sets. */
export type BuildKey = { key: string; sets: [number, number][]; seen: boolean };

/** A build's EFFECT sets with the pieces worn — sets whose worn pieces
 *  grant a skill (a proc, a buff, Ignore DEF), which no stat shows. Stat
 *  sets (Speed, Perception…) and stray pieces are in the numbers already. */
export function effectSets(u: UnitBuild): [number, number][] {
  return Object.entries(u.sets).flatMap(([s, n]): [number, number][] =>
    setGrantsSkill(Number(s), n) ? [[Number(s), n]] : [],
  );
}

export function buildKey(u: UnitBuild | undefined): BuildKey | null {
  if (!u) return null;
  const known = u.pieces.length > 0 || Object.keys(u.sets).length > 0;
  const sets: [number, number][] = known
    ? effectSets(u)
    : [...new Set(u.setSkills.flatMap((id) => SETS_BY_SKILL.get(id)?.slice(0, 1) ?? []))].map(
        (s): [number, number] => [s, 1],
      );
  if (!known && !sets.length) return null;
  sets.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return {
    key: (known ? "" : "~") + sets.map(([s, n]) => `${s}x${n}`).join(","),
    sets,
    seen: !known,
  };
}

/** A build's COMPLETE sets the way the Sets tab requires them: each set's
 *  pieces rounded down to whole sets, the biggest first. A stray piece is no
 *  set. */
export function completeSets(u: UnitBuild): { set: number; pieces: number }[] {
  return completedSetPieces(Object.entries(u.sets).map(([s, n]) => [Number(s), n] as const)).sort(
    (a, z) => z.pieces - a.pieces || a.set - z.set,
  );
}

/** One combination of complete sets met, its weighted share of the builds
 *  that kept their sets, and those builds. */
export type SetCombo = {
  key: string;
  sets: { set: number; pieces: number }[];
  share: number;
  builds: MetBuild[];
};

/** The `top` combinations of complete sets `builds` wore, the most worn
 *  first (the Sets tab's "Met in arena"). Each build
 *  counts its battle's weight (`MetBuild.wt`). A build recorded before its
 *  pieces were read knows only its proc sets, so it is left out; one with no
 *  complete set counts toward the whole but is not listed. */
export function setCombos(builds: readonly MetBuild[], top: number): SetCombo[] {
  const by = new Map<string, SetCombo & { wt: number }>();
  let total = 0;
  for (const u of builds) {
    if (!Object.keys(u.sets).length) continue;
    const wt = wtOf(u);
    total += wt;
    const sets = completeSets(u);
    if (!sets.length) continue;
    const key = sets.map((s) => `${s.set}x${s.pieces}`).join(",");
    const c = by.get(key) ?? { key, sets, share: 0, builds: [], wt: 0 };
    c.wt += wt;
    c.builds.push(u);
    by.set(key, c);
  }
  return [...by.values()]
    .sort((a, z) => z.wt - a.wt || a.key.localeCompare(z.key))
    .slice(0, top)
    .map(({ wt, ...c }) => ({ ...c, share: wt / total }));
}

/** What `ids` names on each build (a blessing, a relic, capstone masteries),
 *  each with its WEIGHTED share of the builds met — the `top` most worn
 *  first. A build that wore none of them still counts toward the whole. */
export function wornShares(
  builds: readonly MetBuild[],
  ids: (u: UnitBuild) => number[],
  top: number,
): { id: number; share: number }[] {
  const known = builds.filter(isRead);
  const total = known.reduce((z, u) => z + wtOf(u), 0);
  if (total <= 0) return [];
  return tally(known, ids)
    .sort((a, z) => z.wt - a.wt || a.id - z.id)
    .slice(0, top)
    .map((w) => ({ id: w.id, share: w.wt / total }));
}

/** The ids worn per kind of thing — what `wornShares` and the spread card
 *  (`extrasWorn`) both read, so the two never disagree. A blessing counts
 *  without its stars: an enemy's are not read (`FightDigest.enemySetup`). */
export const WORN_IDS = {
  blessing: (u: UnitBuild) => (u.blessing > 0 ? [u.blessing] : []),
  relic: (u: UnitBuild) => (u.relic > 0 ? [u.relic] : []),
  mastery: (u: UnitBuild) => capstoneMasteriesOf(u.masteries).map((m) => m.id),
} as const;

/** One build of one enemy champion, as met: how often, each team's record
 *  against it, and the builds themselves. */
export type BuildMatchup = BuildKey & {
  all: Cell;
  pct: number;
  cells: Map<number, Cell>;
  /** Every build met in this row — its numbers and its hover's spread. */
  units: UnitBuild[];
};

/** A champion's matchups split by the build they wore — most met first. A
 *  battle that kept no build of them counts in no row. */
export function buildMatchups(all: readonly Bout[], typeId: number): BuildMatchup[] {
  const by = new Map<string, BuildMatchup>();
  for (const b of all) {
    if (!b.met.includes(typeId)) continue;
    // `met` is grade-free (the board's ids); a build keeps the fight's graded
    // one. EVERY copy of her on their team: two of one champion can wear two
    // builds, and a battle counts once in each row it met.
    const counted = new Set<string>();
    for (const u of b.foes.filter((f) => baseTypeId(f.typeId) === baseTypeId(typeId))) {
      const k = buildKey(u);
      if (!k) continue;
      const m =
        by.get(k.key) ??
        ({
          ...k,
          all: { n: 0, w: 0 },
          pct: 0,
          cells: new Map(),
          units: [],
        } as BuildMatchup);
      m.units.push(u);
      by.set(k.key, m);
      if (counted.has(k.key)) continue;
      counted.add(k.key);
      countBout(m, b);
    }
  }
  return [...by.values()]
    .map((m) => ({ ...m, pct: Math.round((100 * m.all.w) / m.all.n) }))
    .sort((a, b) => b.all.n - a.all.n || a.pct - b.pct);
}

/** One stat across every build met: the typical value (median) and the
 *  lowest and highest. */
export type StatSpread = { role: StatRole; typical: number; lo: number; hi: number };
/** How often something was worn: in `n` of the builds, `wt` their summed
 *  weight. Blessings carry the red stars they were met with, lowest and
 *  highest. */
export type Worn = { id: number; n: number; wt: number; stars?: [number, number] };

/**
 * A CHAMPION AS MET, over many battles: a face that
 * stands for every time she was met says what those builds were, not what
 * the last one was. Each stat's median and range; how often each completed
 * set, blessing, relic and capstone mastery was worn.
 */
export type MetSpread = {
  /** Builds behind it. */
  n: number;
  /** Every build is one of OURS: she was used, not met. */
  ours: boolean;
  /** The first and last battle behind it — the days it reads. Null where
   *  no build carries its battle's date. */
  span: { fromMs: number; toMs: number } | null;
  stats: StatSpread[];
  sets: Worn[];
  blessings: Worn[];
  relics: Worn[];
  masteries: Worn[];
};

/** A build as met, with how much its battle still counts (Settings › Arena
 *  › Old battles count less, `weightOf`) and when that battle was. A plain
 *  build counts 1 and has no date. */
export type MetBuild = UnitBuild & { wt?: number; atMs?: number };

/** How much a build counts: its battle's weight, 1 for a plain one. */
export const wtOf = (u: MetBuild) => u.wt ?? 1;

/** A build whose stats or pieces were read — one a spread can say
 *  anything about. */
const isRead = (u: UnitBuild) => Object.keys(u.stats).length > 0 || u.pieces.length > 0;

/** One number across builds, each with its battle's weight: the weighted
 *  median and the plain range. Null for none. For a figure a build does
 *  not state but yields (eHP), spread the same way as its stats are. */
export function spreadOf(
  xs: readonly { v: number; wt: number }[],
): { typical: number; lo: number; hi: number } | null {
  if (!xs.length) return null;
  const vs = xs.map((x) => x.v);
  // No weight at all (every battle faded out): the plain median.
  const typical =
    weightedMedian(
      xs.map(({ v, wt }) => ({ x: v, wt })),
      "mid",
    ) ??
    weightedMedian(
      vs.map((x) => ({ x, wt: 1 })),
      "mid",
    )!;
  return { typical, lo: Math.min(...vs), hi: Math.max(...vs) };
}

export function metSpread(builds: readonly MetBuild[]): MetSpread | null {
  const known = builds.filter(isRead);
  if (!known.length) return null;
  const stats = SHEET_ROLES.flatMap((role): StatSpread[] => {
    const xs = known.flatMap((u) =>
      u.stats[role] != null ? [{ v: u.stats[role]!, wt: wtOf(u) }] : [],
    );
    const s = spreadOf(xs);
    return s ? [{ role, ...s }] : [];
  });
  const days = known.flatMap((u) => (u.atMs != null ? [u.atMs] : []));
  return {
    n: known.length,
    ours: known.every((u) => u.ally),
    span: days.length ? { fromMs: Math.min(...days), toMs: Math.max(...days) } : null,
    stats,
    // Every set worn, stat sets included: the one
    // battle's card lists them too, so the average must not read thinner.
    // A set counts once it is whole (`completeSets`): a stray piece is no set.
    sets: tally(known, (u) => completeSets(u).flatMap(({ set }) => (set > 0 ? [set] : []))),
    ...extrasWorn(known),
  };
}

/** How many of `builds` wore each thing `ids` names, the most worn first. */
function tally(
  builds: readonly MetBuild[],
  ids: (u: UnitBuild) => number[],
  stars?: (u: UnitBuild) => number,
): Worn[] {
  const by = new Map<number, Worn>();
  for (const u of builds)
    for (const id of new Set(ids(u))) {
      const w = by.get(id) ?? { id, n: 0, wt: 0 };
      w.n += 1;
      w.wt += wtOf(u);
      const s = stars?.(u);
      if (s) w.stars = w.stars ? [Math.min(w.stars[0], s), Math.max(w.stars[1], s)] : [s, s];
      by.set(id, w);
    }
  return [...by.values()].sort((a, b) => b.n - a.n || a.id - b.id);
}

/** The blessings (with their stars), relics and capstone masteries worn. */
function extrasWorn(
  builds: readonly UnitBuild[],
): Pick<MetSpread, "blessings" | "relics" | "masteries"> {
  return {
    blessings: tally(builds, WORN_IDS.blessing, (u) => u.blessingGrade),
    relics: tally(builds, WORN_IDS.relic),
    masteries: tally(builds, WORN_IDS.mastery),
  };
}

/** Every build of each champion (grade-free) on one side across `battles`:
 *  what a face standing for all of them spreads. Each build carries its
 *  battle's date. With `learn` (the arena's Learn from and Old battles count
 *  less), a battle past the window is left out and each build carries its
 *  battle's weight — the same reading the chances learn from. */
export function buildsByChamp(
  battles: readonly ArenaBattle[],
  ally: boolean,
  estimate?: AuraEstimate,
  learn?: LearnFrom,
): Map<number, MetBuild[]> {
  const out = new Map<number, MetBuild[]>();
  for (const b of battles)
    for (const side of weighed(b, fightSides(b, estimate), learn))
      for (const u of side)
        if (u.ally === ally) {
          const c = baseTypeId(u.typeId);
          const at: MetBuild = { ...u, atMs: b.atMs };
          const list = out.get(c);
          if (list) list.push(at);
          else out.set(c, [at]);
        }
  return out;
}

/** `sides` with `b`'s weight on every build; none where it counts nothing. */
function weighed(b: ArenaBattle, sides: UnitBuild[][], learn?: LearnFrom): MetBuild[][] {
  if (!learn) return sides;
  const wt = weightOf(b.atMs, learn);
  return wt > 0 ? sides.map((s) => s.map((u) => ({ ...u, wt }))) : [];
}

/** A battle's fights as build lists, each champion as herself — and ours
 *  as picked (`ArenaBattle.picked`) as one list more where no fight
 *  recorded ours, so a quick series counts each pick once. */
function fightSides(b: ArenaBattle, estimate?: AuraEstimate): UnitBuild[][] {
  const lists = b.fights.map((f) => soloBuilds(f.builds, estimate));
  return lists.some((l) => l.some((u) => u.ally)) || !b.picked.length
    ? lists
    : [...lists, b.picked];
}

/** Each of `members`' builds on one side (`ally`) from the fights where ALL
 *  of them stood there (Marius beside Odin may wear
 *  other sets, and be faster, than Marius over all). One member alone is
 *  `buildsByChamp`'s entry for them — read it there. */
export function buildsWith(
  battles: readonly ArenaBattle[],
  members: readonly number[],
  ally: boolean,
  estimate?: AuraEstimate,
): Map<number, UnitBuild[]> {
  const out = new Map<number, UnitBuild[]>();
  for (const b of battles)
    for (const all of fightSides(b, estimate)) {
      const side = all.filter((u) => u.ally === ally);
      const of = members.map((c) => side.filter((u) => baseTypeId(u.typeId) === c));
      if (of.some((us) => !us.length)) continue;
      members.forEach((c, i) => out.set(c, [...(out.get(c) ?? []), ...of[i]!]));
    }
  return out;
}

/** The axes where a percent is points of the stat itself (crit: fractions). */
const CRIT_AXES = new Set([CRIT_RATE_AXIS, CRIT_DMG_AXIS]);

/**
 * THE LEADER'S SHARE, ESTIMATED, for a battle recorded before the engine's
 * own split was read: the leader's aura as the game data states it, scoped
 * to the arena and to HER affinity and faction (`stageAuraShifts`, the one
 * reading of an aura), a percent of her own sheet at her level and rank.
 * Nothing where either sheet is not loaded — an estimate never invents.
 */
export function auraEstimate(
  sheet: (typeId: number) => HeroBaseStats | null | undefined,
  scope: (typeId: number) => { affinity: string | null; faction: string | null } | undefined,
): AuraEstimate {
  return (leader, u) => {
    const lead = sheet(leader.typeId);
    const own = sheet(u.typeId);
    if (!lead?.aura?.length || !own) return {};
    const s = scope(u.typeId);
    const { flat, pct } = stageAuraShifts(lead, {
      area: gameSurface.arena.auraArea,
      affinity: s?.affinity ?? null,
      faction: s?.faction ?? null,
    });
    const base = heroSheetAt(own, u.level, u.grade);
    const out: Partial<Record<StatRole, number>> = {};
    const add = (axis: number, v: number) => {
      const role = SHEET_ROLES.find((r) => ROLE_AXIS[r] === axis);
      if (role) out[role] = (out[role] ?? 0) + v;
    };
    // The crit axes' flat amounts are percentage POINTS there; a build's
    // crit stats are fractions.
    for (const [axis, v] of flat) add(axis, CRIT_AXES.has(axis) ? v / 100 : v);
    if (base) for (const [axis, v] of pct) add(axis, v * (base[axis] ?? 0));
    return out;
  };
}

/** Each team's champions (type ids) as it last played, by its key
 *  (`teamKeys`). */
export function teamChamps(battles: readonly ArenaBattle[]): Map<number, number[]> {
  const keyOf = teamKeys(battles);
  const out = new Map<number, number[]>();
  for (const b of battles)
    b.teams.forEach((_, i) => {
      const champs = champsIn(b, i);
      const key = keyOf(b, i);
      if (key != null && champs.length) out.set(key, champs);
    });
  return out;
}

export type Comp = {
  champs: number[];
  met: number;
  pct: number;
  best: { teamId: number; name: string; pct: number; n: number; w: number } | null;
};

/** Enemy teams met most (champions, order aside), and our best answer. */
export function comps(all: readonly Bout[], take: number, minForBest: number): Comp[] {
  const by = new Map<string, Bout[]>();
  for (const b of all) {
    if (!b.met.length) continue;
    const key = idsKey(b.met);
    by.set(key, [...(by.get(key) ?? []), b]);
  }
  return [...by.values()]
    .sort((a, b) => b.length - a.length)
    .slice(0, take)
    .map((list) => {
      const best = teamRows(list)
        .filter((t) => t.n >= minForBest && t.w > 0)
        .sort((a, b) => b.pct - a.pct)[0];
      return {
        champs: list[0]!.met,
        met: list.length,
        pct: winPct(list),
        best: best
          ? { teamId: best.id, name: best.name, pct: best.pct, n: best.n, w: best.w }
          : null,
      };
    });
}

/** One stat a champion's wins reached: what three wins in four had at least
 *  (`need`), beside the middle of their losses; `n` wins behind it. */
export type StatNeed = { role: StatRole; need: number; lossMid: number | null; n: number };

/** What a champion wore when their side won — ours or theirs, from the
 *  battles that kept the build (a team to build reads
 *  like a champion met): the stats their wins reached, the sets worn in at
 *  least half of them, and the blessings, relics and capstone masteries the
 *  wins wore. Null below `minWins` wins with a build. */
export type GearNeeds = {
  typeId: number;
  wins: number;
  losses: number;
  stats: StatNeed[];
  /** setKindId, share of wins (0..1), most worn first. */
  sets: [number, number][];
} & Pick<MetSpread, "blessings" | "relics" | "masteries">;

/** The stats a need is stated for — the ones an arena battle turns on. */
const NEED_ROLES: StatRole[] = ["maxHp", "defence", "speed", "resistance", "accuracy"];

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};

export function gearNeeds(
  battles: readonly ArenaBattle[],
  typeId: number,
  minWins: number,
  estimate?: AuraEstimate,
): GearNeeds | null {
  const base = baseTypeId(typeId);
  const won: UnitBuild[] = [];
  const lost: UnitBuild[] = [];
  for (const b of battles)
    b.fights.forEach((f, i) => {
      const result = b.kind === "classic" ? b.won : (b.rounds[i] ?? b.won);
      if (result == null) return;
      // Every copy of her that fought, either side: a team of two of her is
      // two builds, and theirs won where we lost.
      for (const u of soloBuilds(f.builds, estimate)) {
        if (baseTypeId(u.typeId) !== base || !Object.keys(u.stats).length) continue;
        (result === u.ally ? won : lost).push(u);
      }
    });
  if (won.length < minWins) return null;
  const values = (us: UnitBuild[], r: StatRole) =>
    us.flatMap((u) => (u.stats[r] != null ? [u.stats[r]!] : []));
  const stats = NEED_ROLES.flatMap((role): StatNeed[] => {
    const w = values(won, role);
    if (w.length < minWins) return [];
    const l = values(lost, role);
    // Every stat stated, the losses' middle beside it: the reader sees where
    // it tells wins from losses and where it does not.
    return [
      { role, need: quantile(w, 0.25), lossMid: l.length ? quantile(l, 0.5) : null, n: w.length },
    ];
  });
  // Effect sets only: what a stat set gives is in the stats above.
  const worn = new Map<number, number>();
  for (const u of won) for (const [s] of effectSets(u)) worn.set(s, (worn.get(s) ?? 0) + 1);
  const sets = [...worn]
    .map(([s, k]): [number, number] => [s, k / won.length])
    .filter(([, share]) => share >= 0.5)
    .sort((a, b) => b[1] - a[1]);
  return {
    typeId: base,
    wins: won.length,
    losses: lost.length,
    stats,
    sets,
    ...extrasWorn(won),
  };
}

// ── what a champion is built for ────────────────────────────────────────────

/**
 * A CHAMPION'S USUAL BUILD: champions fall into kinds
 * by how they are geared — speed, accuracy, resistance, bulk, critical
 * damage — and the recorded builds show it without knowing a single skill.
 * (C.RATE is no axis: a champion may crit without it.)
 * Each axis is read off every build the log kept (either side, the leader's
 * aura taken out), measured against what arena champions usually have:
 * (champion's middle − the champions' middle) / the champions' middle half.
 * 0 is a usual build; 1 is a middle-half's width above it.
 */
export type ProfileAxis = "speed" | "accuracy" | "resistance" | "bulk" | "crit";
export const PROFILE_AXES: readonly ProfileAxis[] = [
  "speed",
  "accuracy",
  "resistance",
  "bulk",
  "crit",
];
export type BuildProfile = { z: Record<ProfileAxis, number>; builds: number };

/** One build's value on each axis; null where it kept no stats. */
function axesOf(u: UnitBuild): Record<ProfileAxis, number> | null {
  const s = u.stats;
  if (s.speed == null || s.maxHp == null || s.defence == null) return null;
  return {
    speed: s.speed,
    accuracy: s.accuracy ?? 0,
    resistance: s.resistance ?? 0,
    // HP and DEF together, as a hit meets them: one grows the other's worth.
    bulk: Math.log(Math.max(1, s.maxHp)) + Math.log(Math.max(1, s.defence)),
    // C.DMG alone: a player stacks it only on a champion who will crit, and
    // some crit without C.RATE — skills that always crit, a C.RATE buff
    // (a guaranteed-crit nuker read as built evenly).
    crit: s.critDamage ?? 0,
  };
}

export function buildProfiles(
  battles: readonly ArenaBattle[],
  learn: LearnFrom = LEARN_ALL,
): Map<number, BuildProfile> {
  const by = new Map<number, { a: Record<ProfileAxis, number>; wt: number }[]>();
  for (const b of battles) {
    // Weighed like every battle (`weightOf`): a build from before the meta
    // changed counts its share.
    const wt = weightOf(b.atMs, learn);
    if (wt <= 0) continue;
    for (const f of b.fights)
      for (const u of soloBuilds(f.builds)) {
        const a = axesOf(u);
        if (!a) continue;
        const c = baseTypeId(u.typeId);
        const xs = by.get(c) ?? [];
        xs.push({ a, wt });
        by.set(c, xs);
      }
  }
  // Each champion's middle build — and what arena champions usually have is
  // measured over THOSE, one each: a champion recorded two hundred times
  // would otherwise be what "usual" means.
  const mids = new Map(
    [...by].map(([c, xs]) => [
      c,
      Object.fromEntries(
        PROFILE_AXES.map((k) => [
          k,
          weightedMedian(
            xs.map(({ a, wt }) => ({ x: a[k], wt })),
            "lower",
          )!,
        ]),
      ) as Record<ProfileAxis, number>,
    ]),
  );
  const all = [...mids.values()];
  if (!all.length) return new Map();
  const spread = Object.fromEntries(
    PROFILE_AXES.map((k) => {
      const xs = all.map((a) => a[k]);
      return [k, { mid: quantile(xs, 0.5), half: quantile(xs, 0.75) - quantile(xs, 0.25) || 1 }];
    }),
  ) as Record<ProfileAxis, { mid: number; half: number }>;
  return new Map(
    [...mids].map(([c, m]) => [
      c,
      {
        z: Object.fromEntries(
          PROFILE_AXES.map((k) => [k, (m[k] - spread[k].mid) / spread[k].half]),
        ) as Record<ProfileAxis, number>,
        builds: by.get(c)!.length,
      },
    ]),
  );
}

/** How far above a usual build an axis must sit to name what a champion is
 *  built for. */
const STANDS_OUT = 0.5;

/** What a champion is built for: at most two axes, the strongest first. */
export function builtFor(p: BuildProfile): ProfileAxis[] {
  return PROFILE_AXES.filter((k) => p.z[k] >= STANDS_OUT)
    .sort((a, b) => p.z[b] - p.z[a])
    .slice(0, 2);
}

/** How alike two champions are built: the cosine of their profiles, 1 the
 *  same kind of build, 0 unrelated. */
export function builtAlike(a: BuildProfile, b: BuildProfile): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const k of PROFILE_AXES) {
    dot += a.z[k] * b.z[k];
    na += a.z[k] ** 2;
    nb += b.z[k] ** 2;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Every `size`-member choice out of `ids`, each in `ids`' order. */
function choose(ids: readonly number[], size: number): number[][] {
  if (size === 0) return [[]];
  return ids.flatMap((c, i) => choose(ids.slice(i + 1), size - 1).map((g) => [c, ...g]));
}

/**
 * THEIR STRONGEST CHAMPIONS: each enemy champion
 * (`size` 1), or group of 2–4 that stood together on THEIR side, by how much
 * more often than enemies usually do they beat us — our own side never
 * counts. A group met under `minSeen` times is left out, and every rate is
 * pulled toward the usual one by `minSeen` battles of it, so a few lucky wins
 * never top the list. `points`: percentage points over the usual rate.
 */
export function theirStrongest(
  all: readonly Bout[],
  size: 1 | 2 | 3 | 4,
  minSeen: number,
  take: number,
): GroupStrength[] {
  const usual = all.filter((b) => !b.won).length / Math.max(1, all.length);
  const by = new Map<string, { members: number[]; n: number; w: number }>();
  for (const b of all) {
    const side = [...new Set(b.met.map(baseTypeId))].sort((a, z) => a - z);
    for (const members of choose(side, size)) {
      const x = by.get(members.join()) ?? { members, n: 0, w: 0 };
      x.n += 1;
      if (!b.won) x.w += 1;
      by.set(members.join(), x);
    }
  }
  return [...by.values()]
    .filter((x) => x.n >= minSeen)
    .map((x) => ({
      members: x.members,
      n: x.n,
      points: ((x.w + usual * minSeen) / (x.n + minSeen) - usual) * 100,
    }))
    .sort((x, y) => y.points - x.points || y.n - x.n)
    .slice(0, take);
}
