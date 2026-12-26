// THE ARENA LOG — every battle an arena step played, the enemies it avoids,
// and the gems it spent on new enemy lists. One stored document per account
// (store family `arenaLog`), written by the arena step (src/routineRun.tsx)
// and read by the Arena page. `decodeArenaLog` is its ONE loader: past it the
// app knows exactly this shape.
//
// Pure: no React, no api — so the rules here are the ones the unit test pins.

import type {
  ArenaBoard,
  ArenaEnemy,
  ArenaKind,
  BuildPiece,
  DefenceRow,
  FightDigest,
  LiveDraftCall,
  LiveDraftOutcome,
  LiveDraftPlan,
  LiveDraftSide,
  LiveDraftStep,
  LiveResult,
  LiveStepBy,
  SavedTeam,
} from "./api";
import { arr, num, nums, str, strs } from "./decode";
import { baseTypeId } from "./heroKind";
import { providers } from "./providers";
import gameSurface from "./gameSurface";
import { rankNumber } from "./relics";
import { DAY_MS, dayStartMs, MINUTE_MS } from "./timeUnits";
import { draftAct, normalizeLiveLine } from "./plans";
import type { SkillSummary, UnitSummary } from "./moveList";
import type { Chance, ChancePart } from "./arenaModel";
import {
  currentTotals,
  ENGINE_STAT_FIELDS,
  NO_SET,
  regionAreaType,
  SETS_BY_SKILL,
  stagePlaceOf,
  type StatRole,
  type UiChampion,
  type UiPiece,
} from "./optimizer/model";

export type { ArenaKind };
export const ARENA_KINDS: readonly ArenaKind[] = ["classic", "tagTeam"];
export const isArenaKind = (v: unknown): v is ArenaKind => ARENA_KINDS.includes(v as ArenaKind);
/** Which arena a battle was played in: one with an enemy list, Live Arena,
 *  which matches two players and has no list, or Siege
 *  whose battles reach the log only played by hand. */
export type LogKind = ArenaKind | "live" | "siege";
export const LOG_KINDS: readonly LogKind[] = [...ARENA_KINDS, "live", "siege"];
export const isLogKind = (v: unknown): v is LogKind => LOG_KINDS.includes(v as LogKind);
/** A battle of an arena with an enemy list: what the picks and the avoid
 *  list read. Live Arena's battles teach the chances too (`observations`),
 *  but no list picks them. */
export type ListBattle = ArenaBattle & { kind: ArenaKind };
export const isListBattle = (b: ArenaBattle): b is ListBattle => isArenaKind(b.kind);

/** How a battle was played: the game alone (with the saved team's skill
 *  instructions), the app team's battle plan, or Tag Team's quick battle. */
export type ArenaHow = "auto" | "plan" | "quick";
/** How a recorded battle was played: as a leg plays one, or `hand` — the
 *  user played it in the game, and it reached the log from the game's own
 *  arena log (`mergeAttacks`). */
export type BattleHow = ArenaHow | "hand";

export type ArenaBattle = {
  id: string;
  kind: LogKind;
  atMs: number;
  enemyId: number;
  enemyName: string;
  /** Their clan tag as the enemy list showed it when the battle was picked;
   *  a battle played by hand (the game's log names no clan) takes the one
   *  known for them (`fillClans`). Absent where none is known. Read through
   *  `enemyClanOf`. */
  enemyClan?: string;
  /** Their clan's full name, kept with the tag the same way
   *  (`enemyClanNameOf`). */
  enemyClanName?: string;
  /** Their defence, champions by grade-free type id (Classic one team). */
  enemyTeams: number[][];
  enemyPower: number;
  enemyAccountPower: number;
  /** The game's saved teams fielded, in battle order, named as they were,
   *  each with its champions (type ids) as they were when it played. A
   *  battle played by hand: the team each fight recorded, `NOT_SAVED` and
   *  no name where it was not one of the saved teams. */
  teams: { id: number; name: string; champs: number[] }[];
  /** Our team's power as the result screen showed it. */
  myPower: number | null;
  /** null = the result could not be read. Tag Team: the series. */
  won: boolean | null;
  points: number | null;
  /** Tag Team: each battle — our team i against their team i. */
  rounds: (boolean | null)[];
  /** The chance the app gave it when it picked (0..1); null = none. */
  chance: number | null;
  /** WHY that chance, per battle (Classic one, Tag Team three), as the
   *  model reasoned when it picked — so a past
   *  battle's reasons read as they were. null: not kept (picked by hand, or
   *  played before it was kept). */
  why: Chance[] | null;
  /** How long the battle took, from its start to its result read;
   *  absent where it was not timed. */
  battleMs?: number;
  how: BattleHow;
  /** What each fight came to, champion by champion, both sides — Classic
   *  one, Tag Team one per battle of the series. Kept here because the fight
   *  archive prunes its captures; `key` opens the full one while it lasts.
   *  Empty when the fights could not be read. */
  fights: ArenaFight[];
  /** Our champions as the ACCOUNT had them when the app picked them — gear,
   *  blessing, relic, masteries, stats (`pickedBuild`). What a battle shows
   *  of our builds where no fight recorded them: a quick Tag Team series, a
   *  Live Arena battle over before it began. Empty
   *  for a battle played by hand, and for one recorded before. */
  picked: UnitBuild[];
  /** Live Arena: the draft that made the battle; null elsewhere. */
  draft: DraftLog | null;
  /** Siege: a test fight against a clan mate's defence. */
  test?: true;
};

/** A Live Arena battle's draft, as it went. The battle's `teams[0]` is our
 *  five (type ids, in pick order) under the app team's name, `enemyTeams[0]`
 *  theirs; the fight that followed is four against four. */
export type DraftLog = {
  /** The app team that drafted (the Teams page's id). */
  teamId: string;
  weFirst: boolean | null;
  /** Every pick, ban and leader of both sides, in the order seen. A
   *  `call` step's `i` indexes `calls`; an `order` step's is its place in
   *  the team's pick, ban or leader order. */
  steps: LiveDraftStep[];
  /** The team's draft calls as they stood when it drafted. */
  calls: LiveDraftCall[];
  /** Champions of theirs (type id) and ours (hero id), as in the outcome. */
  banned: number | null;
  leader: number | null;
  theirBan: number | null;
  theirLeader: number | null;
  picksByGame: number;
  /** Both sides' points BEFORE the battle; `them` also who. */
  us: LiveDraftSide;
  them: LiveDraftSide;
  league: number | null;
  /** How long the draft took, and the battle after it (null = unread). */
  draftMs: number;
  battleMs: number | null;
};

/** `quick`: no fight was recorded, so the units are the result screen's
 *  table — damage, taken and healed only, no debuffs and no skills. */
export type ArenaFight = {
  key: string;
  turns: number;
  quick: boolean;
  units: UnitSummary[];
  /** Every champion of both sides as the fight STARTED: what the arena
   *  learns teams and gear needs from. Empty for a
   *  quick battle (nothing recorded) and until a past battle is filled from
   *  the archive (`withBuilds`). */
  builds: UnitBuild[];
};

/** The enemy's clan tag ("" without one): the list's, else a Live Arena
 *  draft's. */
export const enemyClanOf = (b: ArenaBattle): string => b.enemyClan || b.draft?.them.clan?.tag || "";
/** The enemy's clan's full name ("" unknown), from where the tag came. */
export const enemyClanNameOf = (b: ArenaBattle): string =>
  b.enemyClanName || b.draft?.them.clan?.name || "";

/** Every battle without its enemy's clan tag takes the one known for them,
 *  with its full name, by their user id, never by name (one that kept the
 *  tag alone takes that clan's name): `listed`, a list read this session
 *  or the game's arena log with the clans its notes hold, else their latest
 *  battle that kept one. A battle played by hand gets it only this way, and
 *  only the last way while the game is not running. The same log back when
 *  nothing was filled. */
export function fillClans(
  log: ArenaLog,
  listed: readonly { userId: number; clan?: string; clanName?: string }[],
): ArenaLog {
  const clans = new Map<number, { enemyClan: string; enemyClanName?: string }>();
  const known = (tag: string, name: string) => ({
    enemyClan: tag,
    ...(name ? { enemyClanName: name } : null),
  });
  for (const b of [...log.battles].sort((a, z) => a.atMs - z.atMs))
    if (enemyClanOf(b)) clans.set(b.enemyId, known(enemyClanOf(b), enemyClanNameOf(b)));
  for (const e of listed) if (e.clan) clans.set(e.userId, known(e.clan, e.clanName ?? ""));
  let filled = false;
  const battles = log.battles.map((b) => {
    if (b.draft || !b.enemyId) return b;
    const clan = clans.get(b.enemyId);
    // One that kept its tag takes the name of that same clan where it lacks it.
    const lacks =
      !b.enemyClan || (b.enemyClan === clan?.enemyClan && !b.enemyClanName && clan.enemyClanName);
    if (!clan || !lacks) return b;
    filled = true;
    return { ...b, ...clan };
  });
  return filled ? { ...log, battles } : log;
}

/** The teams a battle MET: each round's enemies as its fight read them, else
 *  as the list showed them. The list is the defence when the list was drawn
 *  and can be out of date by the battle — a list showing three teams of four
 *  met three champions alone. A round read without our side is a read gone
 *  wrong, not a smaller team, so the list's stands. */
export function metTeams(listed: number[][], fights: readonly ArenaFight[]): number[][] {
  return listed.map((team, i) => {
    const units = fights[i]?.units ?? [];
    const met = units.filter((u) => !u.ally && u.typeId > 0).map((u) => baseTypeId(u.typeId));
    return met.length && units.some((u) => u.ally) ? met : team;
  });
}

const STAT_ROLES = Object.entries(gameSurface.battle.statRoles) as [StatRole, string][];

/** One champion at a fight's start, either side. */
export type UnitBuild = {
  typeId: number;
  ally: boolean;
  /** Which of our copies fought; 0 for an enemy, or where the capture named none. */
  heroId: number;
  /** The engine's own numbers — gear, aura, relic, masteries and arena
   *  bonuses already in. Crit stats are fractions. */
  stats: Partial<Record<StatRole, number>>;
  /** Sets worn, setKindId → pieces. Off `pieces` where the battle handed
   *  them over (both sides); on a battle recorded before that, ours off the
   *  account's pieces when it was logged and an enemy's empty. */
  sets: Record<string, number>;
  /** The proc-set skills she carried (`SETS_BY_SKILL`), both sides — all an
   *  older battle knows of an enemy's sets. */
  setSkills: number[];
  /** Every piece as the battle's setup handed it over — slot, set, rank,
   *  rarity, ascension. Empty on battles recorded before it was read. */
  pieces: BuildPiece[];
  /** Mastery ids, from the same setup. */
  masteries: number[];
  level: number;
  grade: number;
  empower: number;
  blessing: number;
  /** The awakening grade 0–6, the red stars; 0 on a battle recorded before
   *  the setup's slot was read. */
  blessingGrade: number;
  relic: number;
  /** The relic's rank and level; 0 = not read. */
  relicRank: number;
  relicLevel: number;
  /** What her LEADER's aura added, by role — a team's bonus, which a single
   *  champion's numbers leave out (`soloBuilds`).
   *  null on a battle recorded before it was read. */
  aura: Partial<Record<StatRole, number>> | null;
};

/** An enemy the arena steps skip, because we lost to them. */
export type AvoidEntry = {
  kind: ArenaKind;
  enemyId: number;
  name: string;
  /** Their defence when we lost (or when added by hand). */
  teams: number[][];
  power: number;
  lostAtMs: number;
  losses: number;
  /** Put on the list by the user rather than by a loss. */
  byHand: boolean;
};

/** What gems were spent for: an arena or Live Arena (its refills and new
 *  lists), or the Iron Twins Fortress key refill — kept apart, so one leg's
 *  spending never counts against another leg's own daily gems. */
export type GemKind = LogKind | "ironTwins";
const isGemKind = (v: unknown): v is GemKind => isLogKind(v) || v === "ironTwins";
export type GemSpend = { atMs: number; gems: number; kind: GemKind };

export type ArenaLog = {
  battles: ArenaBattle[];
  avoided: AvoidEntry[];
  gems: GemSpend[];
  /** Enemy champions (type ids) left out of every chance — a champion that
   *  was reworked. Their battles stay; they just stop counting as "met". */
  leftOut: number[];
  /** Enemies (the game's user id — never the name, which they can change)
   *  whose battles teach the chances nothing, in all three arenas and
   *  against our defence alike. Their battles stay listed. */
  leftOutEnemies: number[];
  /** Single recorded battles (`ArenaBattle.id`) left out of the chances. */
  leftOutBattles: string[];
  /** Whether Siege test fights teach the chances. Off: each new one is left
   *  out (`leftOutBattles`) as it is merged; switching it moves them all. */
  countTestFights: boolean;
  /** Battles someone else started against our defence, from the game's own
   *  rolling log — merged in at each read so they outlive it. */
  defences: DefenceBattle[];
};

/** One battle against our defence. No gear: the game's log keeps none. */
export type DefenceBattle = {
  kind: ArenaKind;
  atMs: number;
  enemyId: number;
  enemyName: string;
  /** Their teams (Tag Team three), grade-free type ids like the board's. */
  attackers: number[][];
  /** Our defence as it stood when the battle was first READ — the game
   *  keeps no copy of what defended, so a defence changed since then and
   *  before the read is a guess. Grade-free type ids. */
  defence: number[][];
  /** From our side: true = the defence held. */
  won: boolean | null;
  points: number | null;
  /** Tag Team: each round from our side. */
  rounds: (boolean | null)[];
};

// ponytail: a flat capped list, ~1 KB a battle with its fights' stats (a Tag
// Team series ~2.5 KB) → ~5–12 MB at the cap; move battles into their own
// table if saving the log ever shows up as slow.
export const MAX_BATTLES = 5000;

export const emptyArenaLog = (): ArenaLog => ({
  battles: [],
  avoided: [],
  gems: [],
  leftOut: [],
  leftOutEnemies: [],
  leftOutBattles: [],
  countTestFights: false,
  defences: [],
});

/** How many defence battles the log keeps, oldest dropped first. */
export const MAX_DEFENCES = 3000;

const teamsOf = (v: unknown): number[][] => arr(v).map(nums);

const unitOf = (v: unknown): UnitSummary[] => {
  const x = (v ?? {}) as Record<string, unknown>;
  if (typeof x.typeId !== "number") return [];
  return [
    {
      typeId: x.typeId,
      ally: x.ally === true,
      dealt: num(x.dealt),
      taken: num(x.taken),
      healed: num(x.healed),
      tried: num(x.tried),
      landed: num(x.landed),
      resisted: num(x.resisted),
      turns: num(x.turns),
      kills: num(x.kills),
      died: x.died === true,
      buffs: num(x.buffs),
      skills: arr(x.skills).flatMap(skillOf),
    },
  ];
};
const skillOf = (v: unknown): SkillSummary[] => {
  const x = (v ?? {}) as Record<string, unknown>;
  return [
    {
      slot: str(x.slot),
      name: typeof x.name === "string" ? x.name : null,
      casts: num(x.casts),
      dealt: num(x.dealt),
      healed: num(x.healed),
      tried: num(x.tried),
      landed: num(x.landed),
    },
  ];
};
const pieceOf = (v: unknown): BuildPiece[] => {
  const x = (v ?? {}) as Record<string, unknown>;
  return typeof x.slot === "number" && typeof x.set === "number"
    ? [
        {
          slot: x.slot,
          set: x.set,
          rank: num(x.rank),
          rarity: num(x.rarity),
          ascend: num(x.ascend),
        },
      ]
    : [];
};
const buildOf = (v: unknown): UnitBuild[] => {
  const x = (v ?? {}) as Record<string, unknown>;
  if (typeof x.typeId !== "number") return [];
  const stats = (x.stats ?? {}) as Record<string, unknown>;
  const sets = (x.sets ?? {}) as Record<string, unknown>;
  return [
    {
      typeId: x.typeId,
      ally: x.ally === true,
      heroId: num(x.heroId),
      stats: Object.fromEntries(
        STAT_ROLES.flatMap(([r]) => (typeof stats[r] === "number" ? [[r, stats[r]]] : [])),
      ),
      sets: Object.fromEntries(
        Object.entries(sets).filter((e): e is [string, number] => typeof e[1] === "number"),
      ),
      setSkills: nums(x.setSkills),
      pieces: arr(x.pieces).flatMap(pieceOf),
      masteries: nums(x.masteries),
      level: num(x.level),
      grade: num(x.grade),
      empower: num(x.empower),
      blessing: num(x.blessing),
      blessingGrade: num(x.blessingGrade),
      relic: num(x.relic),
      relicRank: num(x.relicRank),
      relicLevel: num(x.relicLevel),
      aura: rolesOf(x.aura),
    },
  ];
};
// A fight's units are champions only. Tag Team quick matches
// kept the game's blank result rows as units of type 0 ("Unknown
// champion" in the tables); they name nobody and fall away.
function blankRowsLeaveFight(fight: Record<string, unknown>): Record<string, unknown> {
  const blank = (u: unknown) => {
    const t = ((u ?? {}) as Record<string, unknown>).typeId;
    return typeof t === "number" && t <= 0;
  };
  return { ...fight, units: arr(fight.units).filter((u) => !blank(u)) };
}

/** The numbers each kind of reason must carry to be read back. */
const PART_NUMS: Record<ChancePart["k"], readonly string[]> = {
  usual: ["p", "n"],
  team: ["n", "points"],
  pair: ["a", "b", "n", "points"],
  matchup: ["n", "points"],
  champ: ["typeId", "n", "nAll", "points"],
  power: ["ratio", "points"],
  gear: ["diff", "points"],
  builds: ["points"],
};
/** The gear comparisons the arena model makes (a `gear` reason's `term`).
 *  Here, beside the log that keeps them, so the model and the loader share
 *  one list. */
export const GEAR_TERMS = ["spd", "accRes", "resAcc"] as const;

/** A battle's kept reasons (`why`), each part checked for what its kind
 *  carries; one that falls short is left out, not guessed. Absent → null. */
const whyOf = (v: unknown): Chance[] | null => {
  if (!Array.isArray(v)) return null;
  return v.flatMap((c): Chance[] => {
    const x = (c ?? {}) as Record<string, unknown>;
    if (typeof x.p !== "number" || typeof x.n !== "number") return [];
    const parts = arr(x.parts).flatMap((q): ChancePart[] => {
      const y = (q ?? {}) as Record<string, unknown>;
      const k = y.k as ChancePart["k"];
      const need = PART_NUMS[k];
      if (!need || !need.every((f) => typeof y[f] === "number")) return [];
      if (k === "gear" && !(GEAR_TERMS as readonly unknown[]).includes(y.term)) return [];
      if (k === "builds" && typeof y.ours !== "boolean") return [];
      return [y as ChancePart];
    });
    return [{ p: x.p, n: x.n, plusMinus: num(x.plusMinus, 0), parts }];
  });
};

const fightOf = (v: unknown): ArenaFight[] => {
  const x = blankRowsLeaveFight((v ?? {}) as Record<string, unknown>);
  return [
    {
      key: str(x.key),
      turns: num(x.turns),
      quick: x.quick === true,
      units: arr(x.units).flatMap(unitOf),
      builds: arr(x.builds).flatMap(buildOf),
    },
  ];
};

/** A fight kept before every champion who fought had a line (one who never
 *  moved and was never hit had none, `fightSummary`): each side's missing
 *  champions get a line with nothing to their name, in board order. The
 *  board is the fight's own builds, else — ours only — the team that played
 *  it (`ours`); a side with a line the board does not name is kept as read.
 *  A quick fight is the result screen's table, and is left alone too. */
export function withIdle(f: ArenaFight, ours: readonly number[]): ArenaFight {
  if (f.quick || !f.units.length) return f;
  const side = (ally: boolean): UnitSummary[] => {
    const units = f.units.filter((u) => u.ally === ally);
    const built = f.builds.filter((x) => x.ally === ally && x.typeId > 0).map((x) => x.typeId);
    const board = built.length ? built : ally ? ours : [];
    if (board.length <= units.length) return units;
    const left = [...units];
    const out = board.map((typeId) => {
      const i = left.findIndex((u) => baseTypeId(u.typeId) === baseTypeId(typeId));
      return i < 0 ? idleUnit(typeId, ally) : left.splice(i, 1)[0]!;
    });
    return left.length ? units : out;
  };
  const units = [...side(true), ...side(false)];
  return units.length === f.units.length ? f : { ...f, units };
}
const idleUnit = (typeId: number, ally: boolean): UnitSummary => ({
  typeId,
  ally,
  dealt: 0,
  taken: 0,
  healed: 0,
  tried: 0,
  landed: 0,
  resisted: 0,
  turns: 0,
  kills: 0,
  died: false,
  buffs: 0,
  skills: [],
});

const sideOf = (v: unknown): LiveDraftSide => {
  const x = (v ?? {}) as Record<string, unknown>;
  return {
    userId: num(x.userId, null),
    name: typeof x.name === "string" ? x.name : null,
    level: num(x.level, null),
    points: num(x.points, null),
    seasonPoints: num(x.seasonPoints, null),
    clan: clanOf(x.clan),
    firstPlaces: num(x.firstPlaces, null),
    firstPlacesSeason: num(x.firstPlacesSeason, null),
    accountPower: num(x.accountPower, null),
    wins: num(x.wins, null),
    losses: num(x.losses, null),
    seasonWins: num(x.seasonWins, null),
    seasonLosses: num(x.seasonLosses, null),
  };
};
const clanOf = (v: unknown): LiveDraftSide["clan"] => {
  const x = (v ?? {}) as Record<string, unknown>;
  return typeof x.name === "string" && x.name
    ? {
        name: x.name,
        tag: str(x.tag),
        level: num(x.level, null),
        power: str(x.power),
        rank: str(x.rank),
      }
    : null;
};
const byOf = (v: unknown): LiveStepBy | null => {
  const x = answerStepBecomesCall((v ?? {}) as Record<string, unknown>);
  if ((x.k === "call" || x.k === "order") && typeof x.i === "number") return { k: x.k, i: x.i };
  return x.k === "roster" || x.k === "game" ? { k: x.k } : null;
};
const stepOf = (v: unknown): LiveDraftStep[] => {
  const x = (v ?? {}) as Record<string, unknown>;
  const kind = x.kind === "pick" || x.kind === "ban" || x.kind === "lead" ? x.kind : null;
  if (!kind) return [];
  return [
    {
      kind,
      ours: x.ours === true,
      heroId: num(x.heroId),
      typeId: num(x.typeId, null),
      atMs: num(x.atMs),
      by: byOf(x.by),
    },
  ];
};
// A draft's ANSWERS are DRAFT CALLS. A battle's draft kept
// `answers: [{ or, lines, pick }]` — IF the lines THEN pick `pick` (a hero
// id) — and a step one fired was `by: { k: "answer", i }`. They are `calls:
// [{ or, lines, then, ids }]` now, THEN picking, banning or leading the
// first of `ids`, and `by: { k: "call", i }`. An answer only picked: `then`
// is "pick", `ids` its one member. A line's one champion (`type_id`, `name`)
// became a list, `champs`; one never named, an empty list. The team's own
// stored draft takes the same step in its loader (src-tauri migrations,
// step 20).

function answerStepBecomesCall(by: Record<string, unknown>): Record<string, unknown> {
  return by.k === "answer" ? { ...by, k: "call" } : by;
}

function answersBecomeDraftCalls(draft: Record<string, unknown>): Record<string, unknown> {
  if (!("answers" in draft)) return draft;
  const { answers, ...rest } = draft;
  if ("calls" in rest) return rest;
  const lineNamesAList = (l: unknown) => {
    const y = (l ?? {}) as Record<string, unknown>;
    if ((y.k !== "theyPicked" && y.k !== "wePicked") || "champs" in y) return l;
    const { type_id, name, ...line } = y;
    const champs = typeof type_id === "number" && type_id > 0 ? [{ type_id, name }] : [];
    return { ...line, champs };
  };
  const calls = arr(answers).map((a) => {
    const { pick, ...call } = (a ?? {}) as Record<string, unknown>;
    return {
      ...call,
      lines: arr(call.lines).map(lineNamesAList),
      then: "pick",
      ids: typeof pick === "number" ? [pick] : [],
    };
  });
  return { ...rest, calls };
}

/** A Live Arena battle's draft; a battle that kept none has none. */
function draftOf(v: unknown): DraftLog | null {
  if (v == null || typeof v !== "object") return null;
  const x = answersBecomeDraftCalls(v as Record<string, unknown>);
  return {
    teamId: str(x.teamId),
    weFirst: typeof x.weFirst === "boolean" ? x.weFirst : null,
    steps: arr(x.steps).flatMap(stepOf),
    calls: arr(x.calls).flatMap((a): LiveDraftCall[] => {
      const y = (a ?? {}) as Record<string, unknown>;
      return [
        {
          or: y.or === true,
          lines: arr(y.lines).flatMap((l) => normalizeLiveLine(l) ?? []),
          then: draftAct(y.then),
          ids: nums(y.ids),
        },
      ];
    }),
    banned: num(x.banned, null),
    leader: num(x.leader, null),
    theirBan: num(x.theirBan, null),
    theirLeader: num(x.theirLeader, null),
    picksByGame: num(x.picksByGame),
    us: sideOf(x.us),
    them: sideOf(x.them),
    league: num(x.league, null),
    draftMs: num(x.draftMs),
    battleMs: num(x.battleMs, null),
  };
}

/** THE loader. Anything not in today's shape falls away row by row, never
 *  the whole log. One stored document decodes once: the store's copy is
 *  held (`api.storeLoadFamily`), and rebuilding tens of MB on every page
 *  visit held the window for as long. A decoded log is never edited in
 *  place, so handing the same one out again is safe. */
export function decodeArenaLog(raw: unknown): ArenaLog {
  if (raw == null || typeof raw !== "object") return decodeArenaLogNow(raw);
  let log = decodedLogs.get(raw);
  if (!log) decodedLogs.set(raw, (log = decodeArenaLogNow(raw)));
  return log;
}
const decodedLogs = new WeakMap<object, ArenaLog>();

function decodeArenaLogNow(raw: unknown): ArenaLog {
  const r = (raw ?? {}) as Record<string, unknown>;
  const battles = arr(r.battles).flatMap((b): ArenaBattle[] => {
    const x = (b ?? {}) as Record<string, unknown>;
    if (!isLogKind(x.kind) || typeof x.enemyId !== "number") return [];
    const how = x.how === "plan" || x.how === "quick" || x.how === "hand" ? x.how : "auto";
    const teams = arr(x.teams).flatMap((t) => {
      const y = (t ?? {}) as Record<string, unknown>;
      return typeof y.id === "number"
        ? [{ id: y.id, name: str(y.name), champs: nums(y.champs) }]
        : [];
    });
    // Every champion who fought has a line (`withIdle`), before the met
    // teams below are read off them. A Live Arena team is the five drafted,
    // of whom four fought: only the fight's builds say which.
    const fights = arr(x.fights)
      .flatMap(fightOf)
      .map((f, i) => withIdle(f, x.kind === "live" ? [] : (teams[i]?.champs ?? [])));
    // A list battle's enemy teams are the ones its fights MET. A
    // routine kept the list's teams, out of date by the battle (three of four
    // listed, one champion each met); `metTeams` puts the met ones in place,
    // and a log already right comes through unchanged.
    const listed = teamsOf(x.enemyTeams);
    return [
      {
        id: str(x.id) || `${num(x.atMs)}-${x.enemyId}`,
        kind: x.kind,
        atMs: num(x.atMs),
        enemyId: x.enemyId,
        enemyName: str(x.enemyName),
        ...(str(x.enemyClan) ? { enemyClan: str(x.enemyClan) } : null),
        ...(str(x.enemyClanName) ? { enemyClanName: str(x.enemyClanName) } : null),
        enemyTeams: isArenaKind(x.kind) ? metTeams(listed, fights) : listed,
        enemyPower: num(x.enemyPower),
        enemyAccountPower: num(x.enemyAccountPower),
        teams,
        myPower: typeof x.myPower === "number" ? x.myPower : null,
        // `draw` is gone — a Live Arena battle out of time is a
        // plain loss. A battle kept with `draw: true` was already kept with
        // `won: false`, so the key falls away and it reads as that loss.
        won: typeof x.won === "boolean" ? x.won : null,
        points: typeof x.points === "number" ? x.points : null,
        rounds: arr(x.rounds).map((v) => (typeof v === "boolean" ? v : null)),
        chance: typeof x.chance === "number" ? x.chance : null,
        why: whyOf(x.why),
        ...(typeof x.battleMs === "number" ? { battleMs: x.battleMs } : null),
        how,
        fights,
        picked: arr(x.picked).flatMap(buildOf),
        draft: x.kind === "live" ? draftOf(x.draft) : null,
        ...(x.test === true ? { test: true as const } : {}),
      },
    ];
  });
  const avoided = arr(r.avoided).flatMap((a): AvoidEntry[] => {
    const x = (a ?? {}) as Record<string, unknown>;
    if (!isArenaKind(x.kind) || typeof x.enemyId !== "number") return [];
    return [
      {
        kind: x.kind,
        enemyId: x.enemyId,
        name: str(x.name),
        teams: teamsOf(x.teams),
        power: num(x.power),
        lostAtMs: num(x.lostAtMs),
        losses: num(x.losses),
        byHand: x.byHand === true,
      },
    ];
  });
  const gems = arr(r.gems).flatMap((g): GemSpend[] => {
    const x = (g ?? {}) as Record<string, unknown>;
    return isGemKind(x.kind) && typeof x.gems === "number"
      ? [{ atMs: num(x.atMs), gems: x.gems, kind: x.kind }]
      : [];
  });
  const defences = arr(r.defences).flatMap((v): DefenceBattle[] => {
    const x = (v ?? {}) as Record<string, unknown>;
    if (!isArenaKind(x.kind) || typeof x.enemyId !== "number") return [];
    return [
      {
        kind: x.kind,
        atMs: num(x.atMs),
        enemyId: x.enemyId,
        enemyName: str(x.enemyName),
        attackers: teamsOf(x.attackers),
        defence: teamsOf(x.defence),
        won: typeof x.won === "boolean" ? x.won : null,
        points: typeof x.points === "number" ? x.points : null,
        rounds: arr(x.rounds).map((b) => (typeof b === "boolean" ? b : null)),
      },
    ];
  });
  return {
    battles,
    avoided,
    gems,
    leftOut: nums(r.leftOut),
    leftOutEnemies: nums(r.leftOutEnemies),
    leftOutBattles: strs(r.leftOutBattles),
    countTestFights: r.countTestFights === true,
    defences,
  };
}

/** Both sides of a recorded fight as it started, from its digest, SLOT BY
 *  SLOT — allies then enemies, each in board order, so two of one champion
 *  are two builds. Our sets are counted off `pieces` (the account as it is
 *  now) where the battle handed over none. */
export function fightBuilds(d: FightDigest, pieces: ReadonlyMap<number, UiPiece>): UnitBuild[] {
  const build = (typeId: number, ally: boolean, i: number, heroId: number): UnitBuild[] => {
    const s = (ally ? d.allySetup : d.enemySetup)?.[i];
    if (!s) return [];
    const worn = s.pieces ?? [];
    // The battle's own pieces where it handed them over; else (an older
    // capture) ours off the account's pieces as they are now.
    const setIds = worn.length
      ? worn.map((p) => p.set)
      : Object.values((ally && d.allyGear?.[i]) || {}).map((id) => pieces.get(id)?.set);
    const sets: Record<string, number> = {};
    for (const set of setIds) if (set != null && set !== NO_SET) sets[set] = (sets[set] ?? 0) + 1;
    return [
      {
        typeId,
        ally,
        heroId,
        stats: Object.fromEntries(
          STAT_ROLES.flatMap(([r, field]) =>
            typeof s.stats[field] === "number" ? [[r, s.stats[field]]] : [],
          ),
        ),
        sets,
        setSkills: (s.granted ?? []).filter((id) => SETS_BY_SKILL.has(id)),
        pieces: worn,
        masteries: s.masteries ?? [],
        level: s.level,
        grade: s.grade,
        empower: s.empower,
        blessing: s.blessing,
        blessingGrade: s.blessingGrade,
        relic: s.relic,
        relicRank: s.relicRank ?? 0,
        relicLevel: s.relicLevel ?? 0,
        aura: s.aura ? byRole(s.aura) : null,
      },
    ];
  };
  return [
    ...d.allyTypeIds.flatMap((t, i) => build(t, true, i, d.allyHeroIds?.[i] ?? 0)),
    ...d.enemyTypeIds.flatMap((t, i) => build(t, false, i, 0)),
  ];
}

/** One of OUR champions as the account has her now, in a fight build's
 *  shape — what `ArenaBattle.picked` keeps of a pick. Her totals stand as
 *  her stats (no leader's aura in them, so `aura` is an empty share), her
 *  worn pieces as the battle's would be. */
export function pickedBuild(c: UiChampion, pieces: ReadonlyMap<number, UiPiece>): UnitBuild {
  const tot = currentTotals(c);
  const worn = Object.values(c.equipped).flatMap((id) => {
    const p = pieces.get(id);
    return p
      ? [{ slot: p.slot, set: p.set, rank: p.rank, rarity: p.rarity, ascend: p.ascendLevel }]
      : [];
  });
  const sets: Record<string, number> = {};
  for (const p of worn) if (p.set !== NO_SET) sets[p.set] = (sets[p.set] ?? 0) + 1;
  const rank = c.relic?.rank ? rankNumber(c.relic.rank) : 0;
  return {
    typeId: c.typeId,
    ally: true,
    heroId: c.id,
    stats: Object.fromEntries(
      STAT_ROLES.flatMap(([r, field]) => {
        const v = tot?.[ENGINE_STAT_FIELDS.indexOf(field)];
        return typeof v === "number" ? [[r, v]] : [];
      }),
    ),
    sets,
    setSkills: [],
    pieces: worn,
    masteries: c.masteryIds,
    level: c.level,
    grade: c.grade,
    empower: c.empower,
    blessing: c.blessingId,
    blessingGrade: c.blessingGrade,
    relic: c.relic?.typeId ?? 0,
    relicRank: Number.isFinite(rank) ? rank : 0,
    relicLevel: c.relic?.level ?? 0,
    aura: {},
  };
}

/** THE fallback from a fight's builds to the picked ones. A fight that
 *  recorded none of ours (a quick battle, no fight at all): ours as
 *  picked. One that did keeps its own builds, slot by slot; where a slot
 *  names no copy (`heroId` 0 — a capture older than the field, a log entry
 *  saved before builds carried it, a field the game would not hand over),
 *  it takes the copy of the same champion as picked, twins in order, never
 *  one another slot already named. Still 0 where nothing was picked. */
export function buildsWithPicked(
  b: Pick<ArenaBattle, "picked">,
  builds: readonly UnitBuild[],
): UnitBuild[] {
  if (!builds.some((u) => u.ally)) return [...b.picked, ...builds];
  const named = new Set(builds.flatMap((u) => (u.ally && u.heroId ? [u.heroId] : [])));
  const blank = builds.filter((u) => u.ally && !u.heroId);
  const spare = b.picked.filter((p) => !named.has(p.heroId));
  const found = buildsInOrder(blank, spare, true);
  const copy = new Map(blank.map((u, k) => [u, found[k]?.heroId]));
  return builds.map((u) => {
    const heroId = copy.get(u);
    return heroId ? { ...u, heroId } : u;
  });
}

/** Our teams in a battle, one per round: as each was saved when it played,
 *  else as its fights read them. */
export function ourTeams(b: ArenaBattle): number[][] {
  return b.teams.some((x) => x.champs.length)
    ? b.teams.map((x) => x.champs)
    : b.fights.map((f) => f.units.filter((u) => u.ally).map((u) => u.typeId));
}

/** Whose names a search over the battles reads. */
export const FIND_SIDES = ["both", "ours", "theirs"] as const;
export type FindSide = (typeof FIND_SIDES)[number];

/** A search over one battle, in any arena: null where nothing on `side`
 *  matches, else its rounds (indexes) with the matching ones first. Ours is
 *  the team names and our champions, theirs the enemy's name and champions.
 *  A round is our team i against their team i, so both sides take the one
 *  order. */
export function findInBattle(
  b: ArenaBattle,
  side: FindSide,
  hasText: (text: string) => boolean,
  hasChamp: (typeId: number) => boolean,
): number[] | null {
  const ours = ourTeams(b);
  const n = Math.max(ours.length, b.teams.length, b.enemyTeams.length);
  const rounds = Array.from({ length: n }, (_, i) => i);
  const hit = (i: number) =>
    (side !== "theirs" && (hasText(b.teams[i]?.name ?? "") || !!ours[i]?.some(hasChamp))) ||
    (side !== "ours" && !!b.enemyTeams[i]?.some(hasChamp));
  const first = rounds.filter(hit);
  if (!first.length && !(side !== "ours" && hasText(b.enemyName))) return null;
  return [...first, ...rounds.filter((i) => !first.includes(i))];
}

/** The places of `teams.flat()` with the teams in the order `rounds` gives.
 *  Places, not type ids: a champion's build is joined in board order
 *  (`buildsInOrder`), and two rounds can hold one champion each. */
export function slotsByRound(teams: readonly number[][], rounds: readonly number[]): number[] {
  let at = 0;
  const slots = teams.map((team) => team.map(() => at++));
  return rounds.flatMap((i) => slots[i] ?? []);
}

/** THE ONE JOIN from a fight's champions to its builds (a team of two of
 *  one champion drew both in one build). Each
 *  champion in `champs` — one side, in board order — gets the build of HER
 *  slot: the k-th of a champion on a side is the k-th build of that champion
 *  there. Never a lookup by type id, which answers the first twin twice.
 *  Grade-free: a build keeps the fight's GRADED type id, while the board,
 *  the log's enemy teams and the defence log name champions grade-free. */
export function buildsInOrder(
  champs: readonly { typeId: number }[],
  builds: readonly UnitBuild[],
  ally: boolean,
): (UnitBuild | undefined)[] {
  const left = builds.filter((b) => b.ally === ally);
  return champs.map((c) => {
    const at = left.findIndex((b) => baseTypeId(b.typeId) === baseTypeId(c.typeId));
    return at < 0 ? undefined : left.splice(at, 1)[0];
  });
}

/** An engine block (field names) → our roles. */
const byRole = (block: Record<string, number>): Partial<Record<StatRole, number>> =>
  Object.fromEntries(
    STAT_ROLES.flatMap(([r, field]) =>
      typeof block[field] === "number" ? [[r, block[field]]] : [],
    ),
  );

/** A stored role map, or null where none was kept. */
function rolesOf(v: unknown): Partial<Record<StatRole, number>> | null {
  if (v == null || typeof v !== "object") return null;
  const x = v as Record<string, unknown>;
  return Object.fromEntries(
    STAT_ROLES.flatMap(([r]) => (typeof x[r] === "number" ? [[r, x[r]]] : [])),
  );
}

/** What a leader's aura gave one champion, where the battle did not record
 *  it: an estimate from the leader's aura and her own sheet. */
export type AuraEstimate = (leader: UnitBuild, u: UnitBuild) => Partial<Record<StatRole, number>>;

/**
 * ONE SIDE OF ONE FIGHT AS SINGLE CHAMPIONS: each
 * build with her leader's aura taken out of her stats — the aura is the
 * TEAM's, so a face, a row or a card about her alone never carries it. The
 * recorded share where the battle kept it; else `estimate`, with the side's
 * first build (board slot 0) as its leader; else the stats as they were.
 * `builds` in board order, as `fightBuilds` lays them out. Team-level terms
 * (the chance's gear edge, its build terms) keep the fight's own numbers.
 */
export function soloBuilds(builds: readonly UnitBuild[], estimate?: AuraEstimate): UnitBuild[] {
  const lead = new Map<boolean, UnitBuild>();
  for (const u of builds) if (!lead.has(u.ally)) lead.set(u.ally, u);
  return builds.map((u) => {
    const aura = u.aura ?? (estimate ? estimate(lead.get(u.ally)!, u) : {});
    if (!Object.keys(aura).length) return u;
    return { ...u, stats: minusShare(u.stats, aura) };
  });
}

/** `stats` with a leader's aura `share` taken out, key by key — the one
 *  way a champion's own numbers are read off a sheet she fought with
 *  (`soloBuilds`, a fight's turn-one setup). A key the sheet lacks stays
 *  out. */
export function minusShare<S extends Partial<Record<string, number>>>(
  stats: S,
  share: Partial<Record<string, number>>,
): S {
  const out: Partial<Record<string, number>> = { ...stats };
  for (const [k, v] of Object.entries(share)) {
    const x = out[k];
    if (typeof x === "number" && typeof v === "number") out[k] = x - v;
  }
  return out as S;
}

/** Past battles filled with the builds read since (`fightBuilds` by fight
 *  key). A fight that already has builds keeps them. */
export function withBuilds(log: ArenaLog, byKey: ReadonlyMap<string, UnitBuild[]>): ArenaLog {
  return {
    ...log,
    battles: log.battles.map((b) =>
      b.fights.some((f) => !f.builds.length && byKey.has(f.key))
        ? {
            ...b,
            fights: b.fights.map((f) =>
              !f.builds.length && byKey.has(f.key) ? { ...f, builds: byKey.get(f.key)! } : f,
            ),
          }
        : b,
    ),
  };
}

/** The log as the app reads it: the opponents' builds of a battle join a day
 *  after it (`ArenaScout.counts`); ours and everything else at once. What is
 *  STORED keeps them all (`withRested`). */
export function restedLog(log: ArenaLog, nowMs = Date.now()): ArenaLog {
  const rests = (b: ArenaBattle) =>
    !providers.arenaScout.counts(b.atMs, nowMs) && b.fights.some((f) => f.builds.some(theirs));
  if (!log.battles.some(rests)) return log;
  return {
    ...log,
    battles: log.battles.map((b) =>
      rests(b)
        ? {
            ...b,
            fights: b.fights.map((f) => ({ ...f, builds: f.builds.filter((u) => !theirs(u)) })),
          }
        : b,
    ),
  };
}
const theirs = (u: UnitBuild) => !u.ally;

/** `next`, changed from what `restedLog` read off `stored`, with the builds it
 *  left out put back: what is saved never loses one. */
export function withRested(next: ArenaLog, stored: ArenaLog): ArenaLog {
  const shown = restedLog(stored);
  if (shown === stored) return next;
  const left = new Map(
    stored.battles.flatMap((b, i) => (b === shown.battles[i] ? [] : [[b.id, b] as const])),
  );
  return {
    ...next,
    battles: next.battles.map((b) => {
      const was = left.get(b.id);
      if (!was || b.fights.some((f) => f.builds.some(theirs))) return b;
      return {
        ...b,
        fights: b.fights.map((f, i) => {
          const from = was.fights[i];
          return from?.key === f.key ? { ...f, builds: from.builds } : f;
        }),
      };
    }),
  };
}

/** The fights of the log still without builds that a capture may answer. */
export const fightsToFill = (log: ArenaLog): string[] => [
  ...new Set(
    log.battles.flatMap((b) => b.fights.filter((f) => f.key && !f.builds.length).map((f) => f.key)),
  ),
];

/** The game's log rows merged in: a row already kept (same arena, same
 *  attacker, same moment) is left alone, so a read every list costs nothing.
 *  `defenceNow` is our defence as read beside the rows (graded ids). */
export function mergeDefences(
  log: ArenaLog,
  kind: ArenaKind,
  rows: readonly DefenceRow[],
  defenceNow: number[][],
): ArenaLog {
  const key = (k: ArenaKind, id: number, at: number) => `${k}|${id}|${at}`;
  const have = new Set(log.defences.map((d) => key(d.kind, d.enemyId, d.atMs)));
  const base = (teams: number[][]) => teams.map((t) => t.map(baseTypeId));
  const fresh = rows
    .filter((r) => !r.mine && !have.has(key(kind, r.userId, r.atMs)))
    .map((r): DefenceBattle => ({
      kind,
      atMs: r.atMs,
      enemyId: r.userId,
      enemyName: r.name,
      attackers: base(r.attackers),
      defence: base(defenceNow),
      won: r.won,
      points: r.points,
      rounds: r.rounds,
    }));
  if (!fresh.length) return log;
  const defences = [...log.defences, ...fresh].sort((a, b) => a.atMs - b.atMs).slice(-MAX_DEFENCES);
  return { ...log, defences };
}

/** The team id of a battle's team that was not one of the game's saved
 *  teams (a battle played by hand); its name is empty. */
export const NOT_SAVED = 0;

/** How far apart one of our attacks in the game's log and the battle a leg
 *  recorded for it may be: the leg stamps its battle once the result is
 *  read, the game's row keeps its own time, and a Tag Team series runs up
 *  to half an hour (the leg's own wait) — 45 minutes covers it. Rows and
 *  battles pair one to one, nearest first, so two battles against one enemy
 *  inside it stay two. */
export const ATTACK_MATCH_MS = 45 * MINUTE_MS;
/** A recorded fight may begin this long after its row's time: the row may
 *  carry the battle's start. */
const FIGHT_AFTER_ROW_MS = 5 * MINUTE_MS;

/** A set of ids as one key, order aside: the same champions, the same key. */
export const idsKey = (ids: readonly number[]) => [...ids].sort((a, z) => a - z).join(",");

/** Grade-free champions, order aside: a team's identity. */
export const teamKey = (ids: readonly number[]) => idsKey(ids.map(baseTypeId));

/**
 * OUR ATTACKS IN THE GAME'S LOG that the arena log lacks — the battles
 * played by hand — each with the recorded fights that
 * were it. A row pairs, nearest first, with a leg's battle against the same
 * enemy within `ATTACK_MATCH_MS`, or with the battle an earlier read merged
 * from it (the row's own time); the rest are new. A new row's fights: per team of theirs, in order,
 * the earliest fight not yet in the log against exactly that team, begun in
 * the window before the row (or `FIGHT_AFTER_ROW_MS` after it); a team with
 * no such fight ends the list, so fight i stays round i.
 */
export function attackJoins(
  log: ArenaLog,
  kind: ArenaKind,
  rows: readonly DefenceRow[],
  digests: readonly FightDigest[],
): { row: DefenceRow; fights: FightDigest[] }[] {
  const mine = rows.filter((r) => r.mine);
  const pairs = mine
    .flatMap((r) =>
      log.battles
        .filter((b) => b.kind === kind && b.enemyId === r.userId)
        .map((b) => ({ r, b, d: Math.abs(b.atMs - r.atMs) })),
    )
    // A battle merged from a row carries that row's own time.
    .filter((p) => (p.b.how === "hand" ? p.d === 0 : p.d <= ATTACK_MATCH_MS))
    .sort((x, y) => x.d - y.d);
  const paired = new Set<DefenceRow>();
  const used = new Set<ArenaBattle>();
  for (const p of pairs)
    if (!paired.has(p.r) && !used.has(p.b)) {
      paired.add(p.r);
      used.add(p.b);
    }
  const taken = new Set(log.battles.flatMap((b) => b.fights.map((f) => f.key)));
  return mine
    .filter((r) => !paired.has(r))
    .sort((a, z) => a.atMs - z.atMs)
    .map((row) => {
      const fights: FightDigest[] = [];
      let from = row.atMs - ATTACK_MATCH_MS;
      for (const team of row.attackers) {
        const want = teamKey(team);
        const f = digests
          .filter(
            (d) =>
              !taken.has(d.key) &&
              !d.hasBoss &&
              d.startedMs >= from &&
              d.startedMs <= row.atMs + FIGHT_AFTER_ROW_MS &&
              teamKey(d.enemyTypeIds) === want,
          )
          .sort((a, z) => a.startedMs - z.startedMs)[0];
        if (!f) break;
        taken.add(f.key);
        fights.push(f);
        from = f.startedMs + 1;
      }
      return { row, fights };
    });
}

/**
 * A LEG'S BATTLE WHOSE RESULT WAS NOT READ takes the game's own
 * (a battle stopped while it ran). Each of our attacks in the
 * game's log gives its result, points and rounds to the nearest such battle
 * against the same enemy within `ATTACK_MATCH_MS`, one row to one battle.
 * The avoid list follows each result as it would have at the battle's end
 * (`recordBattle`).
 */
export function fillResults(log: ArenaLog, kind: ArenaKind, rows: readonly DefenceRow[]): ArenaLog {
  const open = log.battles.filter((b) => b.kind === kind && b.how !== "hand" && b.won == null);
  if (!open.length) return log;
  const pairs = rows
    .filter((r) => r.mine)
    .flatMap((r) =>
      open
        .filter((b) => b.enemyId === r.userId)
        .map((b) => ({ r, b, d: Math.abs(b.atMs - r.atMs) })),
    )
    .filter((p) => p.d <= ATTACK_MATCH_MS)
    .sort((x, y) => x.d - y.d);
  const got = new Map<ArenaBattle, DefenceRow>();
  const used = new Set<DefenceRow>();
  for (const p of pairs)
    if (!got.has(p.b) && !used.has(p.r)) {
      got.set(p.b, p.r);
      used.add(p.r);
    }
  if (!got.size) return log;
  let avoided = log.avoided;
  const battles = log.battles.map((b) => {
    const r = got.get(b);
    if (!r) return b;
    const filled = { ...b, won: r.won, points: r.points, rounds: r.rounds };
    avoided = avoidAfter(avoided, filled);
    return filled;
  });
  return { ...log, battles, avoided };
}

/**
 * Our attacks from the game's log merged in as battles played by hand
 * (`attackJoins`). Their team is each fight's own: the saved team with
 * exactly those copies, else `NOT_SAVED`. The row has the enemy's power
 * where the game's log gave it (else 0), no account power (0), and the app
 * gave no chance (null); which try it was is `triesOf`'s. `fightOf` turns a joined fight
 * into the log's summary. The avoid list is left alone: it is the legs' own
 * record, and a hand battle merged late would rewrite its order.
 */
export function mergeAttacks(
  log: ArenaLog,
  kind: ArenaKind,
  rows: readonly DefenceRow[],
  digests: readonly FightDigest[],
  saved: readonly SavedTeam[],
  fightOf: (d: FightDigest) => ArenaFight,
): ArenaLog {
  const joins = attackJoins(log, kind, rows, digests);
  if (!joins.length) return log;
  const savedBy = new Map(saved.map((s) => [idsKey(s.heroIds), s]));
  const battles = [...log.battles];
  for (const { row: r, fights } of joins) {
    battles.push({
      id: `${r.atMs}-${r.userId}`,
      kind,
      atMs: r.atMs,
      enemyId: r.userId,
      enemyName: r.name,
      enemyTeams: r.attackers.map((t) => t.map(baseTypeId)),
      enemyPower: r.power ?? 0,
      enemyAccountPower: 0,
      teams: fights.map((d) => {
        const heroIds = d.allyHeroIds ?? [];
        const s = heroIds.length && !heroIds.includes(0) ? savedBy.get(idsKey(heroIds)) : undefined;
        return { id: s?.id ?? NOT_SAVED, name: s?.name ?? "", champs: d.allyTypeIds };
      }),
      myPower: null,
      won: r.won,
      points: r.points,
      rounds: r.rounds,
      chance: null,
      why: null,
      how: "hand",
      fights: fights.map(fightOf),
      picked: [],
      draft: null,
    });
  }
  battles.sort((a, z) => a.atMs - z.atMs);
  return { ...log, battles: battles.slice(-MAX_BATTLES) };
}

const sameEnemy = (kind: ArenaKind, enemyId: number) => (a: AvoidEntry) =>
  a.kind === kind && a.enemyId === enemyId;

/** A played battle goes in, and the avoid list follows it: a loss puts the
 *  enemy on (or counts another loss), a win takes them off. A leg's battle
 *  that a read of the game's log already merged as played by hand (its row
 *  appeared before the leg recorded it) takes that one's place. */
export function recordBattle(log: ArenaLog, b: ArenaBattle): ArenaLog {
  // A fight a read of the archive already merged as played by hand: the
  // leg's own battle holds it now (`mergeHandFights`).
  const keys = new Set(b.fights.map((f) => f.key));
  const dup =
    b.how === "hand"
      ? undefined
      : log.battles
          .filter(
            (x) =>
              x.how === "hand" &&
              x.kind === b.kind &&
              (x.fights.some((f) => keys.has(f.key)) ||
                (x.enemyId === b.enemyId && Math.abs(x.atMs - b.atMs) <= ATTACK_MATCH_MS)),
          )
          .sort((x, y) => Math.abs(x.atMs - b.atMs) - Math.abs(y.atMs - b.atMs))[0];
  const battles = [...log.battles.filter((x) => x !== dup), b].slice(-MAX_BATTLES);
  return { ...log, battles, avoided: avoidAfter(log.avoided, b) };
}

/** The avoid list after a battle's result: a loss puts the enemy on (or
 *  counts another loss), a win takes them off. Live Arena and Siege have no
 *  enemy list: nobody there can be avoided. */
function avoidAfter(avoided: AvoidEntry[], b: ArenaBattle): AvoidEntry[] {
  const kind = b.kind;
  if (!isArenaKind(kind)) return avoided;
  const rest = avoided.filter((a) => !sameEnemy(kind, b.enemyId)(a));
  const prev = avoided.find(sameEnemy(kind, b.enemyId));
  if (b.won === true) return rest;
  if (b.won === false)
    return [
      ...rest,
      {
        kind,
        enemyId: b.enemyId,
        name: b.enemyName,
        teams: b.enemyTeams,
        power: b.enemyPower,
        lostAtMs: b.atMs,
        losses: (prev?.losses ?? 0) + 1,
        byHand: false,
      },
    ];
  return avoided;
}

/** The log kind a recorded fight's stage stands for, where its battles
 *  played by hand reach the log from the archive (SSOT
 *  `areas.handFightAreas`: Live Arena, Siege); null elsewhere. */
export function handFightKind(stageId: number): LogKind | null {
  const area = regionAreaType(stagePlaceOf(stageId)?.regionKey);
  const kind = area == null ? undefined : HAND_FIGHT_AREAS[area];
  return kind != null && isLogKind(kind) ? kind : null;
}
const HAND_FIGHT_AREAS: Readonly<Record<string, string>> = gameSurface.areas.handFightAreas;

/** How long before a leg's battle its fight may have begun: a Live Arena
 *  battle is stamped at its result, after a draft and a battle that each
 *  run minutes. */
// ponytail: one span for every leg's battle; read the battle's own draft
// and battle times if two fights of ours ever fall inside it.
export const HAND_FIGHT_SPAN_MS = 30 * MINUTE_MS;

/**
 * THE BATTLES PLAYED BY HAND THAT NO GAME LOG LISTS:
 * Live Arena and Siege. Each recorded fight of theirs (`handFightKind`)
 * that no battle holds yet becomes a battle of its own, `hand`: our side and
 * theirs as the fight met them, its result, its builds, and the opponent
 * where the fight read one (id 0 and no name on older fights). A Siege test
 * fight (`isTest`) is marked, and left out of the chances unless the log
 * counts them (`countTestFights`). Left alone: a fight
 * whose result was not read (a later read takes it), one with no side of
 * ours, and one inside a leg's battle that kept no fight (the leg played
 * it, `HAND_FIGHT_SPAN_MS`). Only `accountId`'s own fights join: the
 * archive is shared by every account on the machine, and a fight archived
 * before it named its account (`FightDigest.account`) joins none.
 */
export function mergeHandFights(
  log: ArenaLog,
  accountId: string,
  digests: readonly FightDigest[],
  fightOf: (d: FightDigest) => ArenaFight,
  isTest: (d: FightDigest) => boolean,
): ArenaLog {
  const held = new Set(log.battles.flatMap((b) => b.fights.map((f) => f.key)));
  const unfought = log.battles.filter((b) => b.how !== "hand" && b.fights.length === 0);
  const fresh = digests.flatMap((d): ArenaBattle[] => {
    const kind = handFightKind(d.stageId);
    if (
      kind == null ||
      d.account !== accountId ||
      held.has(d.key) ||
      d.victory == null ||
      !d.allyTypeIds.length
    )
      return [];
    if (
      unfought.some(
        (b) =>
          b.kind === kind && d.startedMs <= b.atMs && b.atMs - d.startedMs <= HAND_FIGHT_SPAN_MS,
      )
    )
      return [];
    held.add(d.key);
    return [
      {
        id: `hand-${d.key}`,
        kind,
        atMs: d.startedMs,
        enemyId: d.enemyUserId ?? 0,
        enemyName: d.enemyName ?? "",
        enemyTeams: [d.enemyTypeIds.map(baseTypeId)],
        enemyPower: d.enemyPower ?? 0,
        enemyAccountPower: 0,
        teams: [{ id: NOT_SAVED, name: "", champs: d.allyTypeIds }],
        myPower: null,
        won: d.victory,
        points: null,
        rounds: [],
        chance: null,
        why: null,
        how: "hand",
        fights: [fightOf(d)],
        picked: [],
        draft: null,
        ...(kind === "siege" && isTest(d) ? { test: true as const } : {}),
      },
    ];
  });
  if (!fresh.length) return log;
  const battles = [...log.battles, ...fresh].sort((a, z) => a.atMs - z.atMs);
  const out = log.countTestFights ? [] : fresh.flatMap((b) => (b.test ? [b.id] : []));
  return {
    ...log,
    battles: battles.slice(-MAX_BATTLES),
    leftOutBattles: [...log.leftOutBattles, ...out],
  };
}

/** When fights began to say whether they were a test (`FightDigest.friendly`). */
export const TEST_FLAG_SINCE_MS = Date.UTC(2026, 11, 19);

/** The Siege battles learned before a fight said whether it was
 *  a test carry no mark. The Siege calendar (`outOfSeason`) tells them: one
 *  fought outside a Siege was a test, marked and left out like a new one. A
 *  battle once marked is not looked at again. */
export function markOldSiegeTests(log: ArenaLog, outOfSeason: (ms: number) => boolean): ArenaLog {
  const ids = new Set(
    log.battles.flatMap((b) =>
      b.kind === "siege" &&
      b.how === "hand" &&
      !b.test &&
      b.atMs < TEST_FLAG_SINCE_MS &&
      outOfSeason(b.atMs)
        ? [b.id]
        : [],
    ),
  );
  if (!ids.size) return log;
  return {
    ...log,
    battles: log.battles.map((b) => (ids.has(b.id) ? { ...b, test: true as const } : b)),
    leftOutBattles: log.countTestFights
      ? log.leftOutBattles
      : [...log.leftOutBattles, ...[...ids].filter((id) => !log.leftOutBattles.includes(id))],
  };
}

/** A Live Arena battle for the arena log: the draft as it went, the fight
 *  the recorder kept, the result. Our five are named in pick order (graded
 *  type ids, as every battle names ours), theirs as the draft shows them. */
export function liveBattle(
  d: LiveDraftOutcome,
  r: LiveResult | null,
  x: {
    teamId: string;
    teamName: string;
    plan: LiveDraftPlan;
    byPlan: boolean;
    typeOf: (heroId: number) => number | undefined;
    draftMs: number;
    battleMs: number | null;
    fights: ArenaFight[];
    /** Our five as drafted (`ArenaBattle.picked`). */
    picked: UnitBuild[];
    nowMs?: number;
  },
): ArenaBattle {
  const atMs = x.nowMs ?? Date.now();
  const picked = d.steps.filter((s) => s.ours && s.kind === "pick").map((s) => s.heroId);
  const ours = [...picked, ...d.ours.filter((h) => !picked.includes(h))];
  const enemyId = d.them.userId ?? 0;
  return {
    id: `${atMs}-${enemyId}`,
    kind: "live",
    atMs,
    enemyId,
    enemyName: d.them.name ?? "",
    enemyTeams: [d.theirs],
    enemyPower: 0,
    enemyAccountPower: 0,
    teams: [{ id: NOT_SAVED, name: x.teamName, champs: ours.flatMap((h) => x.typeOf(h) ?? []) }],
    myPower: null,
    won: r?.won ?? null,
    points: r?.points ?? null,
    rounds: [],
    chance: null,
    why: null,
    how: x.byPlan ? "plan" : "auto",
    fights: x.fights,
    picked: x.picked,
    draft: {
      teamId: x.teamId,
      weFirst: d.weFirst,
      steps: d.steps,
      calls: x.plan.calls,
      banned: d.banned,
      leader: d.leader,
      theirBan: d.theirBan,
      theirLeader: d.theirLeader,
      picksByGame: d.picksByGame,
      us: d.us,
      them: d.them,
      league: d.league,
      draftMs: x.draftMs,
      battleMs: x.battleMs,
    },
  };
}

/** `list` with `x` in (`on`) or out, once. */
const toggled = <T>(list: readonly T[], x: T, on: boolean): T[] => {
  const rest = list.filter((y) => y !== x);
  return on ? [...rest, x] : rest;
};

/** Every enemy champion met in PvP — every arena, our attacks and our
 *  defence — once each (base type id), the most recently met first. */
export function metChampions(log: ArenaLog): number[] {
  const seen = [
    ...log.battles.map((b) => ({ atMs: b.atMs, teams: b.enemyTeams })),
    ...log.defences.map((d) => ({ atMs: d.atMs, teams: d.attackers })),
  ].sort((a, b) => b.atMs - a.atMs);
  return [...new Set(seen.flatMap((s) => s.teams.flat().map(baseTypeId)))];
}

/** Leaves an enemy champion out of every chance, or counts them again. */
export function leaveOut(log: ArenaLog, typeId: number, out: boolean): ArenaLog {
  return { ...log, leftOut: toggled(log.leftOut, typeId, out) };
}

/** Leaves an enemy — every battle with them, either arena, our defence too —
 *  out of the chances, or counts them again. */
export function leaveOutEnemy(log: ArenaLog, enemyId: number, out: boolean): ArenaLog {
  return { ...log, leftOutEnemies: toggled(log.leftOutEnemies, enemyId, out) };
}

/** Counts Siege test fights in the chances, or leaves them out: every one
 *  the log holds moves with it; a single one is then switched by hand. */
export function countTestFights(log: ArenaLog, on: boolean): ArenaLog {
  const tests = new Set(log.battles.flatMap((b) => (b.test ? [b.id] : [])));
  const others = log.leftOutBattles.filter((id) => !tests.has(id));
  return { ...log, countTestFights: on, leftOutBattles: on ? others : [...others, ...tests] };
}

/** Leaves one recorded battle out of the chances, or counts it again. */
export function leaveOutBattle(log: ArenaLog, battleId: string, out: boolean): ArenaLog {
  return { ...log, leftOutBattles: toggled(log.leftOutBattles, battleId, out) };
}

/** Why a battle is left out of the chances BY HAND — itself, or every
 *  battle with its enemy — or null. THE one test: the model, the record's
 *  weighing and a battle's own line all ask it. A battle against our
 *  defence has no id, so only its enemy can leave it out. */
export function leftOutBy(
  log: Pick<ArenaLog, "leftOutBattles" | "leftOutEnemies">,
  b: { id?: string; enemyId: number },
): "outBattle" | "outEnemy" | null {
  if (b.id != null && log.leftOutBattles.includes(b.id)) return "outBattle";
  return log.leftOutEnemies.includes(b.enemyId) ? "outEnemy" : null;
}

/** A battle that ended before it began: a Live Arena
 *  draft one side walked out of — the game shows "Opponent left the Battle"
 *  and still pays the points. No fight was recorded and the two leaders were
 *  never both set; a draft that reaches its battle always sets them (a turn
 *  run out is picked by the game). Its result is the ACCOUNT'S — the season
 *  record, its points and streaks keep it — never its champions' or its
 *  team's: no rating counts it. Its length is the wait for the result
 *  screen, not a battle's. */
export function noFight(b: Pick<ArenaBattle, "fights" | "draft">): boolean {
  const d = b.draft;
  if (!d || b.fights.some((f) => f.units.length)) return false;
  return !draftReachedBattle(d.steps);
}

/** One side's leader as its draft named it (grade-free type id); null
 *  where the draft kept none. */
export function draftLeader(
  draft: Pick<DraftLog, "steps"> | null | undefined,
  ours: boolean,
): number | null {
  return draft?.steps.find((s) => s.kind === "lead" && s.ours === ours)?.typeId ?? null;
}

/** Whether a draft's steps went on to its battle: both leaders set. */
export function draftReachedBattle(steps: readonly { kind: string; ours: boolean }[]): boolean {
  const led = (ours: boolean) => steps.some((s) => s.kind === "lead" && s.ours === ours);
  return led(true) && led(false);
}

/** Deletes one arena's battles played before `ms` (an
 *  old meta, cut by hand). The avoided list and the gems spent stay. */
export function deleteBefore(log: ArenaLog, kind: LogKind, ms: number): ArenaLog {
  const keep = (x: { kind: LogKind; atMs: number }) => x.kind !== kind || x.atMs >= ms;
  return { ...log, battles: log.battles.filter(keep), defences: log.defences.filter(keep) };
}

export function removeAvoided(log: ArenaLog, kind: ArenaKind, enemyId: number): ArenaLog {
  return { ...log, avoided: log.avoided.filter((a) => !sameEnemy(kind, enemyId)(a)) };
}

/** Whether an enemy is on the avoided list. */
export function isAvoided(log: ArenaLog, kind: ArenaKind, enemyId: number): boolean {
  return log.avoided.some(sameEnemy(kind, enemyId));
}

export function clearAvoided(log: ArenaLog, kind: ArenaKind): ArenaLog {
  return { ...log, avoided: log.avoided.filter((a) => a.kind !== kind) };
}

/** An enemy as an avoid entry needs them: who, and their teams as met. */
export type MetEnemy = Pick<ArenaEnemy, "userId" | "name" | "teams" | "teamPower">;

/** Puts an enemy on the list by hand, as they stand on the board now (or
 *  as a recorded battle met them). */
export function avoidByHand(log: ArenaLog, kind: ArenaKind, e: MetEnemy, nowMs: number): ArenaLog {
  return {
    ...log,
    avoided: [
      ...log.avoided.filter((a) => !sameEnemy(kind, e.userId)(a)),
      {
        kind,
        enemyId: e.userId,
        name: e.name,
        teams: e.teams,
        power: e.teamPower,
        lostAtMs: nowMs,
        losses: 0,
        byHand: true,
      },
    ],
  };
}

export function spendGems(log: ArenaLog, kind: GemKind, gems: number, atMs: number): ArenaLog {
  // Only today's matter to the limit; a month is kept for the Record page.
  const keep = log.gems.filter((g) => atMs - g.atMs < 31 * DAY_MS);
  return { ...log, gems: gems > 0 ? [...keep, { atMs, gems, kind }] : keep };
}

/** The battles (Tag Team: series) of `kind` the log holds this game day,
 *  oldest first, won, lost or unread. */
export const todaysBattles = (log: ArenaLog, kind: LogKind, nowMs: number): ArenaBattle[] => {
  const start = dayStartMs(nowMs);
  return log.battles.filter((b) => b.kind === kind && b.atMs >= start);
};

/** How many battles of `kind` the log holds this game day (`todaysBattles`). */
export const battlesToday = (log: ArenaLog, kind: LogKind, nowMs: number): number =>
  todaysBattles(log, kind, nowMs).length;

/** Gems spent since 00:00 UTC — the day the game's own prices reset on. */
export function gemsToday(log: ArenaLog, nowMs: number, kind?: GemKind): number {
  const dayStart = dayStartMs(nowMs);
  return log.gems
    .filter((g) => g.atMs >= dayStart && (!kind || g.kind === kind))
    .reduce((s, g) => s + g.gems, 0);
}

/** The same defence: every team the same champions (order ignored). */
export function sameTeams(a: number[][], b: number[][]): boolean {
  if (a.length !== b.length) return false;
  return a.every((t, i) => idsKey(t) === idsKey(b[i] ?? []));
}

export type AvoidRules = { forgetDays: number | null };

/** How far an enemy's power moved from `then` to `now`, in whole percent
 *  (negative: fell). Null where either is unknown (0). */
export const powerMovePct = (then: number, now: number): number | null =>
  then > 0 && now > 0 ? Math.round((now / then - 1) * 100) : null;

/** THE ONE TEST FOR AN ENEMY'S REGEAR: their power
 *  moved by `pct` or more, either way. A gear change shows in power; a
 *  power of 0 on either side says nothing. The avoid list and remembered wins
 *  ask it, with the avoid list's share. */
export function powerMoved(then: number, now: number, pct: number): boolean {
  const moved = powerMovePct(then, now);
  return moved != null && Math.abs(moved) >= pct;
}

export type AvoidVerdict =
  | { k: "avoid" }
  /** Their defence changed since the loss, so they are tried again. */
  | { k: "newTeam" }
  /** Their power moved by the rules' share since the loss, either way:
   *  `pct` is signed, negative where it fell. */
  | { k: "powerMoved"; pct: number }
  /** The loss is older than the rules keep. */
  | { k: "forgotten" };

/** What the list says about an entry, against the enemy as the board shows
 *  them now (null: not on the board — judged on age alone). */
export function avoidVerdict(
  a: AvoidEntry,
  now: Pick<ArenaEnemy, "teams" | "teamPower"> | null,
  rules: AvoidRules,
  nowMs: number,
  regearPct: number,
): AvoidVerdict {
  if (rules.forgetDays != null && nowMs - a.lostAtMs > rules.forgetDays * DAY_MS)
    return { k: "forgotten" };
  if (!now) return { k: "avoid" };
  // A board read that found no champions (a hidden defence) says nothing
  // about a change, so it cannot release them.
  if (now.teams.some((t) => t.length) && a.teams.some((t) => t.length)) {
    if (!sameTeams(a.teams, now.teams)) return { k: "newTeam" };
  }
  if (powerMoved(a.power, now.teamPower, regearPct))
    return { k: "powerMoved", pct: powerMovePct(a.power, now.teamPower)! };
  return { k: "avoid" };
}

/** Whether the arena step skips this enemy. */
export function avoids(
  log: ArenaLog,
  kind: ArenaKind,
  e: ArenaEnemy,
  rules: AvoidRules,
  nowMs: number,
  regearPct: number,
): boolean {
  const a = log.avoided.find(sameEnemy(kind, e.userId));
  return a != null && avoidVerdict(a, e, rules, nowMs, regearPct).k === "avoid";
}

/** Enemies whose rows the board shows, keyed for the Avoided tab's "now". */
export function boardById(board: ArenaBoard | null): Map<number, ArenaEnemy> {
  return new Map((board?.enemies ?? []).map((e) => [e.userId, e]));
}
