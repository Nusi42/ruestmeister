// WHAT AN ARENA STEP PLAYS NEXT: which enemy, with which of the game's saved
// teams, and how likely that is to win — learned from the arena log.
//
// The chance comes from the arena model (`arenaModel.ts`): champions, their
// pairs and whole teams on both sides, learned from attacks and defences
// alike. Its parts, added in log-odds, are the "why" the Routine page lists.
//
// Pure: no React, no api.

import type { AppConfig, ArenaBoard, ArenaEnemy, FightPlace, SavedTeam } from "./api";
import {
  DEFAULT_ARENA_FADE_DAYS,
  DEFAULT_ARENA_LEARN_FROM_DAYS,
  DEFAULT_ARENA_META_CHANGED_ON,
  DEFAULT_ARENA_META_SHARE_PCT,
  DEFAULT_ARENA_REGEAR_PCT,
} from "./appConsts";
import {
  avoids,
  gemsToday,
  idsKey,
  leftOutBy,
  noFight,
  powerMoved,
  type ArenaKind,
  type ArenaLog,
  type AvoidRules,
  type UnitBuild,
  restedLog,
} from "./arenaLog";
import { DAY_MS, MINUTE_MS } from "./timeUnits";
import { bouts, champsIn, copiesKey, fnv1a, teamKeys, type Bout } from "./arenaStats";
import gameSurface from "./gameSurface";
import { providers } from "./providers";
import { baseTypeId } from "./heroKind";
import type { Team } from "./optimizer/model";
import { weightedMedian } from "./logistic";
import { fieldSize, newPlace, type PrePlay, type TeamPlan } from "./plans";
import {
  chanceOf,
  type GearEdge,
  gearFacing,
  gearOfBuild,
  kitsFacing,
  LEARN_ALL,
  modelOf,
  regearedIn,
  type OursNow,
  teamMember,
  weightOf,
  type Chance,
  type ChancePart,
  type GearStats,
  type Kit,
  type Kits,
  type LearnFrom,
  type MetBuilds,
  type Model,
  type Side,
} from "./arenaModel";

/** The account's teams doc, as much of it as a leg reads (`appArenaTeams`,
 *  `matchingTeam`, `rowTeam`, `deckTeam`, …). */
export type AppTeams = { order: readonly string[]; teams: Record<string, Team | undefined> };

/** The champions a team fields, in order: as many as its place lets in;
 *  a team with no place, everybody. */
function fieldedIds(team: Team): number[] {
  const place = team.battle.place;
  return place ? team.order.slice(0, fieldSize(place)) : team.order;
}

/** The app team that fields exactly this saved team's champions (order
 *  aside) — no more. A team that only STARTS with them is a different team:
 *  a Live Arena pool of 17 whose first four were one Tag Team team lent
 *  that team its whole pool's saved gear, and no Tag Team battle could be
 *  formed beside it. */
export function matchingTeam(
  teams: AppTeams | null | undefined,
  heroIds: readonly number[],
): { id: string; team: Team } | null {
  return matchingTeams(teams, heroIds)[0] ?? null;
}

/** Every app team that fields exactly these champions, in the Teams list's
 *  order (`matchingTeam` is the first). */
export function matchingTeams(
  teams: AppTeams | null | undefined,
  heroIds: readonly number[],
): { id: string; team: Team }[] {
  if (!heroIds.length) return [];
  const want = idsKey(heroIds);
  return (teams?.order ?? []).flatMap((id) => {
    const team = teams!.teams[id];
    if (!team || team.unnamed) return [];
    const fielded = fieldedIds(team);
    return fielded.length === heroIds.length && idsKey(fielded) === want ? [{ id, team }] : [];
  });
}

/** A stable id for one of OUR teams (or one battle of it) among the game's
 *  saved teams: below zero, where the game's own ids (positive) never are.
 *  The log records it, so it must come out the same in every session. */
export function appTeamNumber(key: string): number {
  return -((fnv1a(key) >>> 1) + 1);
}

export const isAppTeam = (id: number) => id < 0;

/** The teams of ours an arena step takes saved gear and plans from:
 *  those its list shows — placed at the arena
 *  (`appArenaTeams`), not hidden from the step. A team with the same
 *  champions kept for another purpose is none of them. */
export function arenaLegTeams<T extends AppTeams>(
  teams: T | null | undefined,
  step: Pick<ArenaStepSettings, "hiddenTeamIds">,
): T | null | undefined {
  if (!teams) return teams;
  const hidden = new Set(step.hiddenTeamIds);
  const order = teams.order.filter(
    (id) => teams.teams[id]?.battle.place?.t === "arena" && !hidden.has(appTeamNumber(id)),
  );
  return { ...teams, order };
}

/** The place an arena leg fights at. */
export function arenaPlaceOf(kind: ArenaKind): FightPlace {
  return kind === "classic" ? newPlace("arena") : { t: "arena3x3" };
}

/**
 * OUR TEAMS an arena leg may field, in the shape of a
 * game saved team so the plan weighs both alike — what an account below
 * level 30 has instead of saved teams. A team placed at the arena is one
 * team of four, in either arena (Tag Team is no team's place now).
 * Fielded champion by champion, so the game's skill
 * instructions do not come along.
 */
export function appArenaTeams(teams: AppTeams | null | undefined): SavedTeam[] {
  const out: SavedTeam[] = [];
  for (const id of teams?.order ?? []) {
    const team = teams!.teams[id];
    const place = team?.battle.place;
    if (!team || team.unnamed || !place) continue;
    if (place.t !== "arena") continue;
    const heroIds = fieldedIds(team);
    if (heroIds.length) out.push({ id: appTeamNumber(id), name: team.name, position: 0, heroIds });
  }
  return out;
}

/** How a leg plays one battle at a time (a crypt, a keep, a tower): the
 *  game's auto, the team's battle plan, or BEST (the app's lone BEST step, no
 *  plan needed; not in an arena, `pvpWays`). */
export type LegWay = "auto" | "plan" | "best";
/** The leg ways, in the order every dialog offers them (`wayOptions`). */
export const LEG_WAYS: readonly LegWay[] = ["auto", "best", "plan"];
/** An arena team's way: a leg's, or (Tag Team only) the game's quick battle. */
export type ArenaTeamWay = LegWay | "quick";
/** Tag Team's ways, in the dialog's order. */
export const TAG_WAYS: readonly ArenaTeamWay[] = ["quick", ...LEG_WAYS];

/** The ways an arena offers: no Best move (`MoveAdvisor`). */
export const pvpWays = <W extends string>(ways: readonly W[]): W[] =>
  ways.filter((w) => pvpWay(w) === w);
/** `way` as an arena battle plays it: Best move is the game's Auto where the
 *  app looks for none. */
export const pvpWay = <W extends string>(way: W): W | "auto" =>
  way === "best" && !providers.moveAdvisor.offered(true) ? "auto" : way;

/** The settings of one arena step (the step dialog writes them). */
export type ArenaStepSettings = {
  kind: ArenaKind;
  /** Battles (Classic) or series (Tag Team) to play; 0 = until tokens run out. */
  times: number;
  /** `times` counts the game day's battles of this arena, won or lost — every
   *  run's and those played by hand (the arena log) — so a routine run three
   *  times a day plays only what the day still misses
   *  (the daily quest's 5). Off = `times` per run. */
  perDay: boolean;
  /** Their defence power at most; null = any. */
  maxTeamPower: number | null;
  /** Their whole account's power at most; null = any. */
  maxAccountPower: number | null;
  /** Start only at this chance (0..100) or better; 0 = any. A team with too
   *  few battles to say anything is not held to it. */
  minChance: number;
  /** The game's saved teams that may play, in the user's order. */
  teamIds: number[];
  /** Saved teams the step's dialog leaves out of its list
   *  — a view only: a ticked team is never among them. */
  hiddenTeamIds: number[];
  /** "best" = the ticked team with the best chance; "order" = the first ticked. */
  pick: "best" | "order";
  /** Retries against the same enemy after a loss. */
  retries: number;
  /** Retry with the next best team (Tag Team: another order or other teams),
   *  or the same. */
  retryWith: "next" | "same";
  /** How each team fights, by its id. Classic: auto
   *  or its battle plan; a team not named plays its default
   *  (`classicWayOf`). Tag Team: those or quick; a
   *  team not named plays quick (`tagWayOf`), and a match is a quick battle
   *  only when all three of its teams are (`matchIsQuick`). */
  ways: Record<string, ArenaTeamWay>;
  /** Classic: pre-play PER TEAM, by its id (per
   *  team; a setting of its own beside the way). A
   *  team not named plays without it. Tag Team: none — it fights three
   *  battles on one screen. */
  prePlay: Record<string, PrePlay>;
  /** Put on the app team's saved gear first (a team whose champions match). */
  gear: boolean;
  avoid: { on: boolean } & AvoidRules;
  newList: { free: boolean; early: boolean; buy: boolean };
  /** Gems this step may spend on new lists per day (UTC). */
  gemsPerDay: number;
  /** Tag Team: order the three per enemy, or always the first three ticked. */
  order: "matched" | "fixed";
  /** Out of tokens: end the leg, use held refills, or held then bought ones
   *  (bought within the gems a day). */
  refill: "none" | "held" | "buy";
  /** A refill you hold is used only when it runs out within this many hours
   *  — one that lasts longer is kept for later. null = use any. */
  refillWithinHours: number | null;
  /** Tag Team: gems buy a refill only while this many minutes are left
   *  before the 00:00 UTC token refill (`refillTerms`). Classic: unread. */
  minSessionMinutes: number;
  /** A battle (Tag Team: a series) not over after this many minutes is given
   *  up — a stall never runs for 40. null = no limit. Quick battles have none. */
  maxMinutes: number | null;
  /** The one enemy (account id) this step may play; the others are not
   *  picked. Set only on the one battle Play starts from Chances
   *  (`oneArenaBattle`), never stored. */
  only?: number;
};

export function newArenaStep(kind: ArenaKind): ArenaStepSettings {
  return {
    kind,
    times: kind === "classic" ? 0 : 5,
    perDay: false,
    maxTeamPower: null,
    maxAccountPower: null,
    minChance: 55,
    teamIds: [],
    hiddenTeamIds: [],
    pick: "best",
    retries: kind === "classic" ? 1 : 0,
    retryWith: "next",
    ways: {},
    prePlay: {},
    gear: false,
    avoid: { on: true, forgetDays: 14 },
    newList: { free: true, early: true, buy: false },
    gemsPerDay: 30,
    order: "matched",
    refill: "none",
    refillWithinHours: 7 * 24,
    // Tag Team battles are short.
    minSessionMinutes: 5,
    maxMinutes: kind === "classic" ? 8 : 20,
  };
}

/** How a Tag Team team fights: quick when not picked. */
export const tagWayOf = (s: Pick<ArenaStepSettings, "ways">, id: number): ArenaTeamWay =>
  pvpWay(s.ways[String(id)] ?? "quick");

/** A Tag Team match is the game's quick battle — all three battles at once —
 *  only when every team of it is on Quick battle. */
export const matchIsQuick = (s: Pick<ArenaStepSettings, "ways">, teamIds: readonly number[]) =>
  teamIds.length > 0 && teamIds.every((id) => tagWayOf(s, id) === "quick");

/** How one battle of a Tag Team match that is not quick plays: its team's
 *  way, a team on Quick battle playing the game's Auto instead. */
export const tagBattleWay = (s: Pick<ArenaStepSettings, "ways">, id: number): LegWay => {
  const w = tagWayOf(s, id);
  return w === "quick" ? pvpWay("best") : w;
};

/** The leg's limit on one battle (Tag Team: a match), in minutes. A quick
 *  match has none; null = none. */
export const battleLimitMinutes = (s: ArenaStepSettings, quick = false): number | null =>
  quick ? null : s.maxMinutes;

/** The gems the leg may still spend today: its own gems a day and the
 *  routine's, whichever is shorter. */
export function legGemsLeft(
  s: ArenaStepSettings,
  log: ArenaLog,
  routineGemsLeft: number,
  nowMs: number,
): number {
  return Math.max(0, Math.min(s.gemsPerDay - gemsToday(log, nowMs, s.kind), routineGemsLeft));
}

/** An arena's sessions of a day, as [open, close) minutes of the UTC day. */
export type DayPeriods = readonly (readonly [number, number])[];

/** Tag Team Arena's day (SSOT `arena.tagTeamSessionsUtc`): one session,
 *  ending at the 00:00 UTC refill of its tokens. */
export const TAG_TEAM_SESSIONS = gameSurface.arena.tagTeamSessionsUtc as unknown as DayPeriods;

/** Where `nowMs` stands in a day of sessions: the minutes the open one has
 *  left (null = none open) and the minutes until the next one opens (null =
 *  no schedule). A session that runs to 24:00 is followed by the next day's
 *  00:00 opening. */
export function sessionClock(
  periods: DayPeriods,
  nowMs: number,
): { leftMin: number | null; nextOpenMin: number | null } {
  const day = DAY_MS / MINUTE_MS;
  const now = (nowMs / MINUTE_MS) % day;
  let leftMin: number | null = null;
  let nextOpenMin: number | null = null;
  for (const [open, close] of periods) {
    // A session past midnight (22:00–02:00) closes on the next day; read
    // from either side of 00:00.
    const end = close > open ? close : close + day;
    for (const at of [now, now + day]) if (open <= at && at < end) leftMin = end - at;
    const until = open > now ? open - now : open + day - now;
    if (nextOpenMin == null || until < nextOpenMin) nextOpenMin = until;
  }
  return { leftMin, nextOpenMin };
}

/** The gems a refill may cost: none once `left` is under the last price paid,
 *  since a refill's price only rises within a day. With none, the app looks
 *  for a held refill and leaves the game's refill window shut. */
export const gemsForRefill = (left: number, lastPrice: number): number =>
  left < Math.max(1, lastPrice) ? 0 : left;

/** What one refill attempt may do, out of tokens:
 *  - gems only while the session still has `minSessionMinutes` left — with
 *    less, bought tokens could not be played before it ends;
 *  - a held refill that would run out before the next session opens is
 *    always used, whatever the hours window says: kept, it is lost;
 *  - with too little time left, a held refill that would last is kept.
 *  `heldWithinMinutes` is the backend's window (null = use any). */
export function refillTerms(o: {
  gems: number;
  withinHours: number | null;
  minSessionMinutes: number;
  leftMin: number | null;
  nextOpenMin: number | null;
}): { gems: number; heldWithinMinutes: number | null; late: boolean } {
  const late = o.leftMin != null && o.leftMin < o.minSessionMinutes;
  const doomed = o.nextOpenMin == null ? 0 : Math.floor(o.nextOpenMin);
  const heldWithinMinutes = late
    ? doomed
    : o.withinHours == null
      ? null
      : Math.max(o.withinHours * 60, doomed);
  return { gems: late ? 0 : o.gems, heldWithinMinutes, late };
}

// ── the record and the model ────────────────────────────────────────────────

/** Below this many battles a team's chance is a guess, and the chance line
 *  does not hold it back. */
export const SURE_AFTER = 5;

export { LEARN_ALL, weightOf, type Chance, type ChancePart, type LearnFrom };

/** The start (UTC midnight) of a `YYYY-MM-DD` day; null for anything else
 *  — an empty "meta changed on" sets no day. */
export function dayOfDate(date: string | null | undefined): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

/** The share (0..1) a battle before the meta change counts: a percent
 *  held to 0..100. */
export const metaShareOf = (pct: number) => Math.min(100, Math.max(0, pct)) / 100;

/** The power move that tells an enemy's regear: the one fallback, the
 *  shipped share, for a `LearnFrom` that sets none (tests, the replay). */
export const regearOf = (h: LearnFrom) => h.regearPct ?? DEFAULT_ARENA_REGEAR_PCT;

/** The Settings' numbers, as of `nowMs`; the shipped defaults until the
 *  config has loaded, so the first paint reads as the settings will. An
 *  emptied meta day sets none. */
export const learnFromConfig = (config: AppConfig | null, nowMs: number): LearnFrom => {
  const metaMs = dayOfDate(config ? config.arena.meta_changed_on : DEFAULT_ARENA_META_CHANGED_ON);
  return {
    nowMs,
    fadeDays: config?.arena.fade_days ?? DEFAULT_ARENA_FADE_DAYS,
    fromDays: config?.arena.learn_from_days ?? DEFAULT_ARENA_LEARN_FROM_DAYS,
    regearPct: config?.arena.regear_pct ?? DEFAULT_ARENA_REGEAR_PCT,
    ...(metaMs != null && {
      metaMs,
      metaShare: metaShareOf(config?.arena.meta_share_pct ?? DEFAULT_ARENA_META_SHARE_PCT),
    }),
  };
};

/** One saved team's record in one arena (the leg cards' tiles). */
type TeamStats = {
  n: number;
  w: number;
  champ: Map<number, { n: number; w: number }>;
  power: number | null;
};

/** One kind's battles, weighed, the ones weighing nothing gone — left out
 *  by hand too, the battle or its enemy — and the champions left out no
 *  longer met. */
function weighed(log: ArenaLog, kind: ArenaKind, h: LearnFrom): (Bout & { wt: number })[] {
  const out = new Set(log.leftOut);
  const kept = log.battles.filter((x) => x.kind === kind && !leftOutBy(log, x));
  return bouts(kept).flatMap((b) => {
    const wt = weightOf(b.atMs, h);
    return wt > 0 ? [{ ...b, wt, met: b.met.filter((c) => !out.has(c)) }] : [];
  });
}

/** Each saved team's record: battles, wins, per enemy champion, and its
 *  last power. What the pages show of a team — the CHANCE comes from the
 *  model (`arenaModel.ts`), which learns from champions, not team numbers. */
export function learn(
  log: ArenaLog,
  kind: ArenaKind,
  h: LearnFrom = LEARN_ALL,
): Map<number, TeamStats> {
  const by = new Map<number, TeamStats>();
  // Tag Team is counted per BATTLE (points are earned per battle, and a
  // series is won on two of three) — `bouts` splits it.
  for (const b of weighed(log, kind, h)) {
    const s = by.get(b.teamId) ?? { n: 0, w: 0, champ: new Map(), power: null };
    s.n += b.wt;
    if (b.won) s.w += b.wt;
    for (const c of new Set(b.met)) {
      const cs = s.champ.get(c) ?? { n: 0, w: 0 };
      cs.n += b.wt;
      if (b.won) cs.w += b.wt;
      s.champ.set(c, cs);
    }
    if (b.power != null) s.power = b.power;
    by.set(b.teamId, s);
  }
  return by;
}

/** A team's record counting only the battles its champions fought in the
 *  gear `now` reads (`regearedIn`, the model's own rule): four copies of
 *  one team in different gear each get their own.
 *  `key` is the team's champions (`savedSides`'s `teamId`). */
export function gearRecord(
  log: ArenaLog,
  kind: ArenaKind,
  h: LearnFrom,
  key: number,
  now: OursNow,
): { n: number; w: number } {
  const kept = log.battles.filter((b) => b.kind === kind && !leftOutBy(log, b) && !noFight(b));
  const keyOf = teamKeys(kept);
  let n = 0;
  let w = 0;
  for (const b of kept) {
    const wt = weightOf(b.atMs, h);
    if (wt <= 0) continue;
    b.teams.forEach((_, i) => {
      const won = b.rounds[i] ?? b.won;
      if (won == null || keyOf(b, i) !== key || regearedIn(b, i, now).length) return;
      n += wt;
      if (won) w += wt;
    });
  }
  return { n, w };
}

/** Teams in one Tag Team battle — the game's rule (SSOT). */
const TAG_TEAMS = gameSurface.arena.boards.tagTeam.teamsPerBattle;

/** More wins than losses out of independent battles (two of three). */
export function seriesChance(p: readonly number[]): number {
  // wins[k]: the chance of k wins after the battles so far.
  let wins = [1];
  for (const x of p) wins = [...wins, 0].map((w, k) => w * (1 - x) + (k ? wins[k - 1]! * x : 0));
  return wins.slice(Math.floor(p.length / 2) + 1).reduce((a, b) => a + b, 0);
}

/**
 * GIVING EVERY TEAM ITS TURN (three Tag Team teams
 * played 120 battles each, four played 2 to 18 — a meta change would take a
 * hundred battles to reach the benched ones). When teams are COMPARED for
 * one enemy (never in the chance shown), a team is favoured by
 *
 *   · how unsure the model is about it — 1/√(n+1): +8 points untried,
 *     +4 after 3 battles, +2 after 15;
 *   · how long it has sat out — up to +6 points after a week unplayed, so
 *     a team that lost a few early battles is tried again, and a change in
 *     what wins reaches it in days, not in a hundred battles.
 *
 * Both are spent only where trying costs little: scaled by how EASY the
 * enemy is (the best team's chance, from 55% up to full at 80%), so a hard
 * enemy always gets the best team and an easy one is where the others play.
 *
 * Small: at most +3 untried and +2 idle. At +8 and
 * +6, with chances that ran high, nearly every enemy looked easy and the
 * lift outweighed real differences between teams — the picks looked random.
 * Never spent against a defence a team of ours has beaten (`rememberedWins`).
 */
const TRY_WEIGHT = 0.03;
const IDLE_WEIGHT = 0.02;
const IDLE_FULL_DAYS = 7;
const EASE_FROM = 0.55;
const EASE_FULL = 0.8;
export const exploreLift = (n: number, idleDays: number) =>
  TRY_WEIGHT / Math.sqrt(n + 1) + IDLE_WEIGHT * Math.min(1, idleDays / IDLE_FULL_DAYS);
export const easeOf = (bestP: number) =>
  Math.max(0, Math.min(1, (bestP - EASE_FROM) / (EASE_FULL - EASE_FROM)));

// ── the choice ──────────────────────────────────────────────────────────────

export type ArenaPick = {
  enemy: ArenaEnemy;
  /** Saved team ids in battle order (Classic one, Tag Team three). */
  teamIds: number[];
  /** The whole battle's (Tag Team: the series') chance. */
  p: number;
  /** Per battle. */
  each: Chance[];
  /** The turn-giving lift (0..1) it was ranked with beside `p`. */
  lift: number;
  /** Battles of it played by the team that won that very battle the last
   *  time (`rememberedWins`), each by the weight that win still has
   *  (`weightOf`): a fresh win 1, one from before the meta change its share. */
  remembered: number;
};

/** Which pick plays: the one with more battles a
 *  remembered win stands behind, whatever the chances say — the chance is
 *  a guess, a win against this very team in this gear is not. Only among
 *  equals do the chance and the lift decide. */
const better = (a: ArenaPick, b: ArenaPick) =>
  b.remembered !== a.remembered ? b.remembered > a.remembered : b.p + b.lift > a.p + a.lift;

/**
 * WHAT BEAT THIS DEFENCE: per battle (Classic one,
 * Tag Team three), the key (`teamKeys`) of our team that won it the last time we met
 * this very team of theirs — the same enemy, the same champions in that
 * place. A loss there since forgets it; so does a battle left out of the
 * chances or past "Learn from", their power moved since (`powerMoved`), and,
 * with `now`, a winning team that fought in other gear than it wears now.
 * null where nothing is remembered.
 */
export function rememberedWins(
  log: ArenaLog,
  kind: ArenaKind,
  e: ArenaEnemy,
  h: LearnFrom = LEARN_ALL,
  now?: OursNow,
): (number | null)[] {
  return rememberedWeighed(log, kind, e, h, now).map((r) => r?.key ?? null);
}

/** `rememberedWins`, each win with the weight its battle still has
 *  (`weightOf`): it fades like every battle and is never dropped while it
 *  weighs anything. */
export function rememberedWeighed(
  log: ArenaLog,
  kind: ArenaKind,
  e: ArenaEnemy,
  h: LearnFrom = LEARN_ALL,
  now?: OursNow,
): ({ key: number; wt: number } | null)[] {
  const met = log.battles
    .filter(
      (b) =>
        b.kind === kind && b.enemyId === e.userId && !leftOutBy(log, b) && weightOf(b.atMs, h) > 0,
    )
    .sort((a, b) => b.atMs - a.atMs);
  const keyOf = teamKeys(log.battles.filter((b) => b.kind === kind));
  return e.teams.map((team, i) => {
    if (!team.length) return null;
    for (const b of met) {
      if (idsKey(b.enemyTeams[i] ?? []) !== idsKey(team)) continue;
      const won = b.rounds[i] ?? b.won;
      if (won == null) continue;
      // Their power moved since: a regear, and the old answer may not hold.
      if (powerMoved(b.enemyPower, e.teamPower, regearOf(h))) return null;
      const ours = b.teams[i];
      if (won && now && regearedIn(b, i, now).length) return null;
      const winner = won && ours ? keyOf(b, i) : null;
      return winner == null ? null : { key: winner, wt: weightOf(b.atMs, h) };
    }
    return null;
  });
}

/** Why an enemy on the board is not played — the Routine page's verdicts. */
export type Skip =
  "won" | "teamPower" | "accountPower" | "avoided" | "lowChance" | "noTeam" | "notPicked";

/** The routine step a pick was weighed for; null, no step (every team,
 *  on a new step's settings). */
export type StepAt = { routineId: string; stepId: string };

export type BoardPlan = {
  /** What plays next (`nextOf`), or null. */
  next: ArenaPick | null;
  /** Every enemy with its verdict, in board order. `all`: every routine's
   *  teams (`routinesPlan`; a playing step's own plan has none until
   *  `withEveryTeam`): each team's pick, best first, with the routine it
   *  comes from when that is not the routine picked on the Routine page
   *  (null). */
  rows: {
    enemy: ArenaEnemy;
    skip: Skip | null;
    pick: ArenaPick | null;
    all?: { pick: ArenaPick; from: string | null; at: StepAt | null }[];
  }[];
};

/** What plays next out of a board's rows: the best chance of those not
 *  skipped, the weaker enemy on a tie; null when none is left. */
export function nextOf(rows: BoardPlan["rows"]): ArenaPick | null {
  const open = rows.filter((r) => r.skip == null && r.pick);
  open.sort((a, b) => b.pick!.p - a.pick!.p || a.enemy.teamPower - b.enemy.teamPower);
  return open[0]?.pick ?? null;
}

/** Whether `plan` has every routine's teams on it already; a playing step's
 *  own has only its own. */
export const hasEveryTeam = (plan: BoardPlan) => plan.rows.some((r) => r.all);

/** Whether two reads show the same enemy list: by when it last changed, and
 *  by its enemies where neither read says when. */
export const sameList = (a: ArenaBoard, b: ArenaBoard) =>
  a.kind === b.kind &&
  a.refreshedMs === b.refreshedMs &&
  (a.refreshedMs != null ||
    (a.enemies.length === b.enemies.length &&
      a.enemies.every((e, i) => e.userId === b.enemies[i]!.userId)));

/** A step's own plan with every routine's teams beside it (`every`, of the
 *  same list): what plays next and why an enemy is skipped stay the step's,
 *  the chances are those of all teams. An enemy beaten since shows none. */
export function withEveryTeam(own: BoardPlan, every: BoardPlan): BoardPlan {
  const byId = new Map(every.rows.map((r) => [r.enemy.userId, r]));
  return {
    next: own.next,
    rows: own.rows.map((r) => {
      const e = byId.get(r.enemy.userId);
      return !e || r.skip === "won" ? r : { ...r, pick: e.pick ?? r.pick, all: e.all };
    }),
  };
}

/** A pick whose remembered wins alone won the match last time (Classic its
 *  one battle, Tag Team two of three): the chance is
 *  a guess, that win is not. It plays whatever the chance line says; a
 *  loss forgets it, so a retry after one picks as any retry does. */
export const wonBefore = (pick: ArenaPick) => pick.remembered * 2 > pick.teamIds.length;

/** Whether a pick falls under the leg's chance line — a first battle and a
 *  retry alike. Only a chance resting on enough battles (`SURE_AFTER`) is
 *  held to it: a team too new to say anything plays. Nor is a pick that
 *  `wonBefore`. */
const belowLine = (s: ArenaStepSettings, pick: ArenaPick) =>
  !wonBefore(pick) && pick.each.every((c) => c.n >= SURE_AFTER) && pick.p * 100 < s.minChance;

const champsOf = (t: SavedTeam | undefined) => new Set(t?.heroIds ?? []);
const disjoint = (a: Set<number>, b: Set<number>) => [...a].every((x) => !b.has(x));

/** Teams that cannot play in one series together because (when gear is put
 *  on) no choice of their saved gear leaves every piece to one of them —
 *  `gearClash` answers that. Called on a set as it grows: a set that clashes
 *  makes every larger set with it clash too. */
export type Clash = ((ids: readonly number[]) => boolean) & {
  /** For a set that does not clash, the team of ours whose saved gear each
   *  of its teams wears, by key (null: none) — the gear its chance is read
   *  in. Missing: each champion's first team (`savedGearOf`). */
  worn?: (ids: readonly number[]) => readonly (string | null)[] | null;
};

/** A champion's grade-free type id for one of our hero ids, where the
 *  account knows it. */
export type TypeOf = (heroId: number) => number | undefined;

/** A hero's stats NOW (the account's, or her saved gear's where the step puts
 *  it on: `modelReads`), for the gear terms of a pick. They
 *  miss what a battle adds (an aura, an arena bonus) — the battles the model
 *  learned from include it, so this reads slightly low, alike for all teams. */
export type StatsOf = (heroId: number, gearTeam?: string | null) => GearStats | undefined;
/** One of our champions' build as she stands (`kitOfChamp`). */
export type KitOf = (heroId: number, gearTeam?: string | null) => Kit | null;

/** The log, learned once per board for every pick on it: the model, each
 *  saved team as the model sees it, and each team's last power. */
type Learned = {
  model: Model;
  side: (teamId: number) => Side;
  /** A saved team's key (`teamKeys`): its champions as they stand. */
  key: (teamId: number) => number;
  /** The team's last power, from its key's battles; null where none. */
  power: (teamId: number) => number | null;
  /** Days since each saved team last played this arena (a team never
   *  played counts as idle in full); 0 for all without a clock. */
  idle: (teamId: number) => number;
  /** Our team's gear against an enemy team's, as far as the scout knows it (`ArenaScout`); null where
   *  either side is unknown. */
  gear: (
    teamId: number,
    e: EnemyNow,
    enemyTeam: readonly number[],
    gearTeam?: string | null,
  ) => GearEdge | null;
  /** Both sides' builds: ours as they stand, theirs as the scout knows them. */
  kits: (
    teamId: number,
    e: EnemyNow,
    enemyTeam: readonly number[],
    gearTeam?: string | null,
  ) => Kits;
  /** Per battle, the team that beat this defence last time and the weight
   *  that win still has (`rememberedWeighed`). */
  beaten: (e: ArenaEnemy) => ({ key: number; wt: number } | null)[];
};

/** An enemy as the board shows them now: who, and their power. */
type EnemyNow = Pick<ArenaEnemy, "userId" | "teamPower">;

/**
 * THE GEAR OF AN ENEMY NEVER MET: each champion's
 * SPD, ACC and RES as she is usually built — the median of every enemy
 * build of her the log kept, any player, any arena. A first meeting with a
 * player is most meetings; their champions were met on someone else far
 * more often. Fills the holes
 * `ArenaScout.enemyBuilds` leaves, so the gear terms speak where the player is
 * new — and a regear of ours moves the chance against them. A hole stays
 * where she was never met. Gear only: their blessings, relics and sets
 * guessed so scored worse (`kitsFacing`).
 */
export function enemyGearTypical(
  log: ArenaLog,
  h: LearnFrom = LEARN_ALL,
): (team: readonly number[]) => MetBuilds {
  const met = new Map<number, { u: UnitBuild; wt: number }[]>();
  for (const b of log.battles) {
    // Weighed like every battle (`weightOf`): old builds fill in until
    // newer ones outweigh them.
    const wt = weightOf(b.atMs, h);
    if (wt <= 0) continue;
    for (const f of b.fights)
      for (const u of f.builds) {
        if (u.ally || !gearOfBuild(u)) continue;
        const c = baseTypeId(u.typeId);
        const us = met.get(c);
        if (us) us.push({ u, wt });
        else met.set(c, [{ u, wt }]);
      }
  }
  const typical = new Map<number, UnitBuild>();
  for (const [c, us] of met) {
    typical.set(c, {
      ...us[us.length - 1]!.u,
      stats: gearStatsBy((k) => weightedMedian(us.map(({ u, wt }) => ({ x: u.stats[k]!, wt })))!),
    });
  }
  return (team) => team.map((c) => typical.get(baseTypeId(c)));
}

/** The gear terms' stats, each as `f` reads it. */
const gearStatsBy = <T>(f: (k: keyof GearStats) => T) => ({
  speed: f("speed"),
  accuracy: f("accuracy"),
  resistance: f("resistance"),
});

/** Their gear as the scout knows it, each hole filled with how she is usually built.
 *  A build met long ago leans toward the usual one by the weight its battle
 *  lost (`wtOf`): it fades like every battle, never dropped. */
const withTypical = (
  met: MetBuilds,
  typical: MetBuilds,
  wtOf: (u: UnitBuild) => number,
): MetBuilds =>
  met.map((u, i) => {
    const t = typical[i];
    if (!u) return t;
    const w = wtOf(u);
    if (!t || w >= 1) return u;
    const mix = (k: keyof GearStats) => {
      const a = u.stats[k];
      const b = t.stats[k];
      return a == null || b == null ? a : w * a + (1 - w) * b;
    };
    return { ...u, stats: { ...u.stats, ...gearStatsBy(mix) } };
  });

/** THE enemy gear the gear terms read, for the pick and the replay alike:
 *  as the scout knows it, and in Classic alone each hole filled as she is usually
 *  built (`enemyGearTypical`). A Tag Team battle keeps no builds, so its
 *  chances never learned from gear, and the replay measured them worse
 *  with the fill. */
export function enemyGearFacing(
  log: ArenaLog,
  kind: ArenaKind,
  h: LearnFrom = LEARN_ALL,
): (e: EnemyNow, team: readonly number[]) => MetBuilds {
  const met = providers.arenaScout.enemyBuilds(log, kind, (u) => gearOfBuild(u) != null, h);
  if (kind !== "classic") return met.builds;
  const typical = enemyGearTypical(log, h);
  return (e, team) => withTypical(met.builds(e, team), typical(team), met.wtOf);
}

/** Each saved team as the model sees it now: the account's champions for
 *  its heroes; else as it was last recorded; else the team stands as
 *  itself. Its key (`Side.teamId`) is those champions:
 *  another team in the same slot starts its own record. */
export function savedSides(
  log: ArenaLog,
  kind: ArenaKind,
  saved: ReadonlyMap<number, SavedTeam>,
  typeOf?: TypeOf,
): (teamId: number) => Side {
  const mine = log.battles.filter((b) => b.kind === kind);
  const keyOf = teamKeys(mine);
  // What each slot last fielded, for a saved team the roster no longer reads.
  const recorded = new Map<number, { champs: number[]; key: number | null }>();
  for (const b of mine)
    b.teams.forEach((t, i) => {
      const champs = champsIn(b, i);
      if (champs.length) recorded.set(t.id, { champs, key: keyOf(b, i) });
    });
  return (teamId) => {
    const heroes = saved.get(teamId)?.heroIds ?? [];
    const now = typeOf ? heroes.map(typeOf) : [];
    if (heroes.length && now.length && now.every((x) => x != null))
      return {
        members: [...new Set((now as number[]).map(baseTypeId))],
        teamId: copiesKey(heroes),
      };
    const last = recorded.get(teamId);
    if (last) return { members: [...new Set(last.champs.map(baseTypeId))], teamId: last.key };
    return { members: [teamMember(teamId)], teamId: keyOf.slot(teamId) ?? teamId };
  };
}

function learned(
  all: ArenaLog,
  kind: ArenaKind,
  h: LearnFrom,
  saved: ReadonlyMap<number, SavedTeam>,
  typeOf?: TypeOf,
  statsOf?: StatsOf,
  kitOf?: KitOf,
): Learned {
  const log = h.nowMs ? restedLog(all, h.nowMs) : all;
  const mine = log.battles.filter((b) => b.kind === kind);
  const keyOf = teamKeys(mine);
  const side = savedSides(log, kind, saved, typeOf);
  const key = (teamId: number) => side(teamId).teamId!;
  const powers = new Map<number, number>();
  for (const [k, st] of learn(log, kind, h)) if (st.power != null) powers.set(k, st.power);
  const power = (teamId: number) => powers.get(key(teamId)) ?? null;
  const last = new Map<number, number>();
  for (const b of mine)
    b.teams.forEach((_, i) => {
      const k = keyOf(b, i);
      if (k != null) last.set(k, Math.max(last.get(k) ?? 0, b.atMs));
    });
  const idle = (teamId: number) => {
    if (!h.nowMs) return 0;
    const at = last.get(key(teamId));
    return at == null ? IDLE_FULL_DAYS : Math.max(0, (h.nowMs - at) / DAY_MS);
  };
  const metGear = enemyGearFacing(log, kind, h);
  const metBuilds = providers.arenaScout.enemyBuilds(log, kind, () => true, h).builds;
  const ourIds = (teamId: number) => saved.get(teamId)?.heroIds;
  const gear = (
    teamId: number,
    e: EnemyNow,
    enemyTeam: readonly number[],
    gearTeam?: string | null,
  ) =>
    gearFacing(
      statsOf ? (ourIds(teamId) ?? []).flatMap((id) => statsOf(id, gearTeam) ?? []) : [],
      ourIds(teamId)?.length ?? -1,
      metGear(e, enemyTeam),
    );
  const kits = (
    teamId: number,
    e: EnemyNow,
    enemyTeam: readonly number[],
    gearTeam?: string | null,
  ): Kits =>
    kitsFacing(
      kitOf ? (ourIds(teamId) ?? []).flatMap((id) => kitOf(id, gearTeam) ?? []) : [],
      metBuilds(e, enemyTeam),
    );
  // Our copies as they stand: a battle fought in other gear teaches less.
  const now: OursNow | undefined =
    statsOf || kitOf
      ? (id) => {
          const speed = statsOf?.(id)?.speed ?? null;
          const kit = kitOf?.(id) ?? null;
          return speed != null || kit ? { speed, kit } : null;
        }
      : undefined;
  const beaten = (e: ArenaEnemy) => rememberedWeighed(log, kind, e, h, now);
  return { model: modelOf(log, kind, h, now), side, key, power, idle, gear, kits, beaten };
}

function bestClassic(
  s: ArenaStepSettings,
  l: Learned,
  e: ArenaEnemy,
  ticked: number[],
): ArenaPick | null {
  const beat = l.beaten(e)[0] ?? null;
  const each = ticked.map((id): ArenaPick => {
    const t0 = e.teams[0] ?? [];
    const c = chanceOf(
      l.model,
      l.side(id),
      t0,
      l.power(id),
      e.teamPower,
      l.gear(id, e, t0),
      l.kits(id, e, t0),
    );
    return {
      enemy: e,
      teamIds: [id],
      p: c.p,
      each: [c],
      lift: beat == null ? exploreLift(c.n, l.idle(id)) : 0,
      remembered: beat && l.key(id) === beat.key ? beat.wt : 0,
    };
  });
  if (!each.length) return null;
  if (s.pick === "order") return { ...each[0]!, lift: 0 };
  const ease = easeOf(Math.max(...each.map((x) => x.p)));
  return each.map((x) => ({ ...x, lift: x.lift * ease })).reduce((a, b) => (better(a, b) ? b : a));
}

/** Whether these teams may play in one Tag Team battle: no champion in two
 *  of them, and no saved piece two of them need (`clash`). */
const together = (ids: readonly number[], saved: ReadonlyMap<number, SavedTeam>, clash: Clash) =>
  ids.length < 2 ||
  (ids.every((a, i) =>
    ids.slice(i + 1).every((b) => disjoint(champsOf(saved.get(a)), champsOf(saved.get(b)))),
  ) &&
    !clash(ids));

/** Every order of `n` different teams of `from` that `ok` lets play
 *  together, checked as it grows (a clashing pair ends its branch). */
function* orders(
  from: readonly number[],
  n: number,
  ok: (ids: number[]) => boolean,
  head: number[] = [],
): Generator<number[]> {
  if (head.length === n) return yield head;
  for (const id of from) {
    const next = [...head, id];
    if (!head.includes(id) && ok(next)) yield* orders(from, n, ok, next);
  }
}

/** Why the leg's ticked teams can never field a battle, whatever the enemy
 *  list — null when they can. `none`: nothing ticked; `gone`: Classic, no
 *  ticked team is still there; `few`: Tag Team, fewer than a battle's
 *  teams are (fixed order plays the first ones); `share`: no such set plays
 *  together. Any
 *  reason: the leg cannot start, and no new list would change that. */
export function unfieldable(
  s: ArenaStepSettings,
  saved: readonly SavedTeam[],
  clash: Clash = () => false,
): "none" | "gone" | "few" | "share" | null {
  if (!s.teamIds.length) return "none";
  const byId = new Map(saved.map((t) => [t.id, t]));
  const ticked = s.teamIds.filter((id) => byId.has(id));
  if (s.kind === "classic") return ticked.length ? null : "gone";
  const from = s.order === "fixed" ? ticked.slice(0, TAG_TEAMS) : ticked;
  if (from.length < TAG_TEAMS) return "few";
  return orders(from, TAG_TEAMS, (ids) => together(ids, byId, clash)).next().done ? "share" : null;
}

function bestTagTeam(
  s: ArenaStepSettings,
  l: Learned,
  e: ArenaEnemy,
  ticked: number[],
  saved: Map<number, SavedTeam>,
  clash: Clash,
  /** Orders already played against this enemy (a retry), "a,b,c". */
  played: ReadonlySet<string> = new Set(),
): ArenaPick | null {
  const free = (ids: number[]) => together(ids, saved, clash);
  const fixed = s.order === "fixed";
  const beat = l.beaten(e);
  const known = beat.some((id) => id != null);
  const score = (ids: number[]): ArenaPick => {
    // Tag Team states no power per battle: the champions decide, in the
    // gear this set of teams wears (`Clash.worn`).
    const worn = clash.worn?.(ids);
    const each = ids.map((id, i) =>
      chanceOf(
        l.model,
        l.side(id),
        e.teams[i] ?? [],
        null,
        null,
        l.gear(id, e, e.teams[i] ?? [], worn?.[i]),
        l.kits(id, e, e.teams[i] ?? [], worn?.[i]),
      ),
    );
    const lift =
      fixed || known
        ? 0
        : ids.reduce((sum, id, i) => sum + exploreLift(each[i]!.n, l.idle(id)), 0) / ids.length;
    return {
      enemy: e,
      teamIds: ids,
      each,
      p: seriesChance(each.map((c) => c.p)),
      lift,
      remembered: ids.reduce(
        (sum, id, i) => sum + (beat[i]?.key === l.key(id) ? beat[i]!.wt : 0),
        0,
      ),
    };
  };
  // Fixed: the first ticked, in that order — on a retry, another order of
  // the same teams.
  const from = fixed ? ticked.slice(0, TAG_TEAMS) : ticked;
  if (fixed && !played.size) return from.length === TAG_TEAMS && free(from) ? score(from) : null;
  // 9 ticked teams → 504 orders, cheap. Scored first, ranked after: the
  // lift is spent by how easy the best order makes the series.
  const all = [...orders(from, TAG_TEAMS, free)]
    .filter((ids) => !played.has(ids.join(",")))
    .map(score);
  if (!all.length) return null;
  const ease = easeOf(Math.max(...all.map((x) => x.p)));
  return all.map((x) => ({ ...x, lift: x.lift * ease })).reduce((a, b) => (better(a, b) ? b : a));
}

/** The board as the step sees it: a verdict for every enemy, and the next
 *  battle. Best chance first; with nothing learned, the weakest defence. */
export function planBoard(
  s: ArenaStepSettings,
  board: ArenaBoard,
  log: ArenaLog,
  saved: readonly SavedTeam[],
  nowMs: number,
  clash: Clash = () => false,
  h: LearnFrom = LEARN_ALL,
  typeOf?: TypeOf,
  statsOf?: StatsOf,
  kitOf?: KitOf,
): BoardPlan {
  const byId = new Map(saved.map((t) => [t.id, t]));
  const l = learned(log, s.kind, h, byId, typeOf, statsOf, kitOf);
  const ticked = s.teamIds.filter((id) => byId.has(id));
  const rows = board.enemies.map((enemy) => {
    const skip = (k: Skip) => ({ enemy, skip: k, pick: null });
    if (s.only != null && enemy.userId !== s.only) return skip("notPicked");
    if (!enemy.playable || enemy.status === "won") return skip("won");
    if (s.maxTeamPower != null && enemy.teamPower > s.maxTeamPower) return skip("teamPower");
    if (s.maxAccountPower != null && enemy.accountPower > s.maxAccountPower)
      return skip("accountPower");
    if (s.avoid.on && avoids(log, s.kind, enemy, s.avoid, nowMs, regearOf(h)))
      return skip("avoided");
    const pick =
      s.kind === "classic"
        ? bestClassic(s, l, enemy, ticked)
        : bestTagTeam(s, l, enemy, ticked, byId, clash);
    if (!pick) return skip("noTeam");
    if (belowLine(s, pick)) return { enemy, skip: "lowChance" as const, pick };
    return { enemy, skip: null, pick };
  });
  return { next: nextOf(rows), rows };
}

/**
 * The pick for a RETRY after a loss to `enemy`, learned with that loss in the
 * log. The enemy is not judged again — the loss just put them on the avoided
 * list, and the leg asked for the retry. "next": Classic plays the best team
 * not yet tried against them (all tried: the best again); Tag Team the best
 * order not yet played (fixed: another order of the same three). "same": what
 * lost plays again, its chance read again with the loss learned. Held to the
 * leg's chance line like a first battle: a retry the
 * line would not start is not played. Null: nothing left worth trying.
 * A win remembered before this loss counts for nothing here: the loss
 * just learned is the newer answer against that very defence.
 */
export function retryPick(
  s: ArenaStepSettings,
  last: ArenaPick,
  played: readonly (readonly number[])[],
  log: ArenaLog,
  saved: readonly SavedTeam[],
  clash: Clash = () => false,
  h: LearnFrom = LEARN_ALL,
  typeOf?: TypeOf,
  statsOf?: StatsOf,
  kitOf?: KitOf,
): ArenaPick | null {
  const byId = new Map(saved.map((t) => [t.id, t]));
  const l = learned(log, s.kind, h, byId, typeOf, statsOf, kitOf);
  const ticked = s.teamIds.filter((id) => byId.has(id));
  const same = () =>
    s.kind === "classic"
      ? bestClassic({ ...s, pick: "order" }, l, last.enemy, last.teamIds)
      : bestTagTeam({ ...s, order: "fixed" }, l, last.enemy, last.teamIds, byId, clash);
  const pick = (() => {
    if (s.retryWith === "same") return same();
    if (s.kind === "classic") {
      const tried = new Set(played.flat());
      const rest = ticked.filter((id) => !tried.has(id));
      return bestClassic({ ...s, pick: "best" }, l, last.enemy, rest.length ? rest : ticked);
    }
    const orders = new Set(played.map((ids) => ids.join(",")));
    return bestTagTeam(s, l, last.enemy, ticked, byId, clash, orders);
  })();
  return pick && !belowLine(s, pick) ? pick : null;
}

/** THESE teams against THIS enemy, as the model judges them now — a past
 *  battle scored again for the Routine page's Why this battle.
 *  The teams in their order; null when one of them is gone. */
export function arenaPickOf(
  s: ArenaStepSettings,
  enemy: ArenaEnemy,
  teamIds: readonly number[],
  log: ArenaLog,
  saved: readonly SavedTeam[],
  h: LearnFrom = LEARN_ALL,
  typeOf?: TypeOf,
  statsOf?: StatsOf,
  kitOf?: KitOf,
): ArenaPick | null {
  const byId = new Map(saved.map((t) => [t.id, t]));
  if (!teamIds.length || teamIds.some((id) => !byId.has(id))) return null;
  const l = learned(log, s.kind, h, byId, typeOf, statsOf, kitOf);
  return s.kind === "classic"
    ? bestClassic({ ...s, pick: "order" }, l, enemy, [...teamIds])
    : bestTagTeam({ ...s, order: "fixed" }, l, enemy, [...teamIds], byId, () => false);
}

/** What to do when nothing on the board is worth a battle. */
export type ListMove = { k: "free" } | { k: "buy"; gems: number } | { k: "wait" } | { k: "end" };

export function listMove(
  s: ArenaStepSettings,
  board: ArenaBoard,
  plan: BoardPlan,
  log: ArenaLog,
  routineGemsLeft: number,
  nowMs: number,
): ListMove {
  // "Even if enemies are left": a board with playable enemies that all fall
  // short of the chance is worth swapping only when early is ticked.
  const left = plan.rows.some((r) => r.skip === "lowChance");
  if (left && !s.newList.early) return { k: "end" };
  if (board.freeRefresh && s.newList.free) return { k: "free" };
  const price = board.refreshGems ?? null;
  const budget = legGemsLeft(s, log, routineGemsLeft, nowMs);
  if (s.newList.buy && price != null && price <= budget) return { k: "buy", gems: price };
  if (s.newList.free) return { k: "wait" };
  return { k: "end" };
}

/** The plan of the series team now fighting: the one with the most of its
 *  champions on our side of the board (a Tag Team battle shows one team). */
// ponytail: two teams of the same champions read as the first; the round's
// number would tell them apart if that ever matters.
export function seriesPlanOf(
  series: readonly { types: readonly number[]; plan: TeamPlan | null }[],
  snap: { teams: readonly { is_player: boolean; units: readonly { type_id: number }[] }[] },
): TeamPlan | null {
  const ours = new Set(snap.teams.find((x) => x.is_player)?.units.map((u) => u.type_id) ?? []);
  let best: (typeof series)[number] | null = null;
  let most = 0;
  for (const s of series) {
    const n = s.types.filter((x) => ours.has(x)).length;
    if (n > most) [best, most] = [s, n];
  }
  return best?.plan ?? null;
}
