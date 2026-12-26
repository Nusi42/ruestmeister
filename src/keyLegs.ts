// THE KEY LEGS of a routine — Clan Boss (the Demon Lord), Faction Wars, Doom
// Tower and Cursed City.
// Unlike a team leg ("this team, ×N") a key leg reads the account, decides
// what its keys are for, and ends when they are spent or nothing is left
// worth one. This module holds their settings, their ONE loader each, and
// the pure planners the runner (src/routineRun.tsx) and the dialogs
// (src/keyLegDialogs.tsx) share.

import { LEARN_ALL, weightOf, type LearnFrom } from "./logistic";
import { DAY_MS, HOUR_MS, dayStartMs } from "./timeUnits";
import {
  appTeamNumber,
  isAppTeam,
  matchingTeams,
  type AppTeams,
  type Clash,
  type ArenaStepSettings,
  type LegWay,
  LEG_WAYS,
  pvpWay,
} from "./arenaPlan";
import type { FightPlace, KeyState, SavedTeam } from "./api";
import gameSurface, {
  areaOfGate,
  clanBossDifficulties,
  clanBossDifficultyKey,
  type ClanBossKey,
} from "./gameSurface";
import { num, nums, oneOf, strs, whole } from "./decode";
import { uid } from "./model";
import type { FarmRun } from "./farm/model";
import { savedOfTeam } from "./champFacesContext";
import {
  auraAreaWorks,
  decodeStageChampions,
  REGION_BY_KEY,
  SPD_AXIS,
  stageShape,
  type AuraClause,
  type StageBook,
  type Team,
  teamSavedPieces,
} from "./optimizer/model";
import {
  fieldSize,
  picksOf,
  prePlaysByIdOf,
  prePlayValueOf,
  type AheadSearch,
  type PrePlay,
  pickFillOf,
  type PickFill,
  type PickLine,
} from "./plans";
import {
  corpusRegionOfPlace,
  placeOfPick,
  placeWithin,
  playsRank,
  scopeOfPlace,
} from "./fightPlace";
import {
  auraOrderOf,
  type AuraOrder,
  deckTeam as deckTeamOf,
  defaultTraitOrder,
  TRAIT_STATS,
  type TraitOrder,
} from "./grimForest";
import type { I18nKey, TranslateFn } from "./i18n";

/** The clan boss a Clan Boss leg plays — SSOT `clanBoss.bosses` key. */
export const LEG_BOSS: ClanBossKey = "demonLord";

/** How a key leg's battles play. */
export type KeyHow = "quick" | "auto" | "plan" | "best";
export const KEY_HOWS: readonly KeyHow[] = ["quick", "auto", "plan", "best"];

/** How a Faction Wars or Doom Tower leg plays: one battle at a time — the
 *  game's auto, the team's battle plan, or BEST (the
 *  app's lone BEST step, no plan needed) — or the game's own background run
 *  (a crypt's stage repeated, a tower climb). */
export type LegHow = LegWay | "background";
export const LEG_HOWS: readonly LegHow[] = [...LEG_WAYS, "background"];

/** Whether a row's way is played by the app turn by turn — the only ways
 *  pre-play has anything to play. */
export const legHowDrives = (how: LegHow): how is "plan" | "best" =>
  how === "plan" || how === "best";

/** What every key step carries. `gear`: before each battle, equip the saved
 *  gear of the app team with the same champions (`wear` in routineRun);
 *  Live Arena, once before the first search. */
type KeyStepCommon = {
  id: string;
  skipped: boolean;
  /** What happens to the gear the step brings in (`NEW_GEAR_STEPS`); none =
   *  nothing, the way every step began. */
  newGear?: FarmRun["gear"];
  /** A battle still on after this many minutes is given up (every leg, as the arena legs); null = no limit. */
  maxMinutes: number | null;
};

/** "Equip the saved gear of the team": a leg whose team is the one that
 *  fights puts that team's saved gear on first. Cursed City and Grim Forest
 *  name a gear team instead (`gearTeamId`, `gearTeams`). */
type GearSwitch = { gear: boolean };

/** A stored battle limit: whole minutes, at least 1; anything else none. */
export const maxMinutesOf = (v: unknown): number | null => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;
  return n == null ? null : Math.max(1, n);
};

export type ClanBossStep = KeyStepCommon &
  GearSwitch & {
    k: "clanBoss";
    /** Difficulties (SSOT keys) whose top chest is won every day, in order. */
    finish: string[];
    /** Difficulties that get a key only when it is spare, in order. */
    spare: string[];
    /** The team that plays (one is enough): a saved
     *  team of the game (positive id) or ours (negative, `appTeamNumber`);
     *  null = none. */
    teamId: number | null;
    /** How each team fights, by its id (per row, no
     *  leg default): quick battle where the game offers it, else auto; or the
     *  battle plan. A team not named plays its default (`cbWayOf`). */
    ways: Record<string, KeyHow>;
    /** Each team's pre-play, by its id: off, or
     *  "Find better skill casts" — the Demon Lord has no goal to miss, so
     *  it looks for the most damage with its plan's settings. A team not
     *  named: off. */
    prePlay: Record<string, PrePlay>;
    /** No key left: claim clan boss keys from the inbox, as an arena leg uses
     *  a refill you hold. */
    inboxKeys: boolean;
    /** Only inbox keys that run out within this many hours; null = any. */
    inboxWithinHours: number | null;
    /** Before the first battle: collect every chest still waiting. */
    collectRewards: boolean;
  };

/** One crypt of a Faction Wars leg. */
export type FactionRow = {
  /** The corpus region key of the crypt. */
  region: string;
  on: boolean;
  /** The corpus difficulty key: the Normal ladder or "Hard". */
  difficulty: string;
  /** The stage to play; null = the highest stage won there. */
  stage: number | null;
  /** The team that plays this crypt: a saved team or ours; null = the team
   *  the game keeps on the crypt's picker. */
  teamId: number | null;
  /** How it fights there (per row): one battle at a
   *  time (auto, its battle plan or BEST), or the game's background run —
   *  always the game's auto, so they are picks of one chip. */
  how: LegHow;
  /** "Use pre-play" for this crypt (per crypt, not
   *  per leg): how it looks for better moves; null = off. Read only while
   *  `how` drives (`legHowDrives`). */
  prePlay: PrePlay;
};

export type FactionWarsStep = KeyStepCommon &
  GearSwitch & {
    k: "factionWars";
    rows: FactionRow[];
    /** Try the stage above the highest won once a day, then go back. */
    push: boolean;
    /** Claim the crypt key a day's 5 Tag Team Arena battles give (won or
     *  lost), before the first battle; while it is still to be earned and a
     *  Tag Team Arena step of the run has battles to come, the leg waits. */
    claimTagKey: boolean;
    /** Losses in a row on the stage to farm after which the leg tries again
     *  (a lost battle keeps its key). 0 = a loss ends the crypt for the day. */
    retries: number;
  };

/** Whether a Doom Tower leg spends silver keys in a rotation: around every
 *  boss (secret rooms, the boss, its farm, secret rooms) and once the climb is
 *  stuck; "end" = the farm once the climb stops (keys held past the daily
 *  refill are lost, so they are spent), and at the top of every ticked
 *  difficulty the secret rooms first (each nets a key, so they feed the
 *  farm); "boss" = the boss and its farm only, no secret rooms. */
export type SilverUse = "use" | "end" | "boss" | "never";
export const MAX_RETRIES = 20;
export const SILVER_USES: readonly SilverUse[] = ["use", "end", "boss", "never"];
/** Each silver-key mode's words: its label, what it does, and its routine chip. */
export const SILVER_WORDS = {
  use: {
    label: "keyLeg.dtSilverUse",
    detail: "keyLeg.dtSilverUseDetail",
    chip: "keyLeg.dtSilverUse",
  },
  end: {
    label: "keyLeg.dtSilverEnd",
    detail: "keyLeg.dtSilverEndDetail",
    chip: "keyLeg.dtSilverEnd",
  },
  boss: {
    label: "keyLeg.dtSilverBoss",
    detail: "keyLeg.dtSilverBossDetail",
    chip: "keyLeg.dtSilverBoss",
  },
  never: {
    label: "keyLeg.dtSilverNever",
    detail: "keyLeg.dtSilverNeverDetail",
    chip: "keyLeg.chipSilverNever",
  },
} as const satisfies Record<SilverUse, Record<"label" | "detail" | "chip", I18nKey>>;

/** The boss a rotation's silver keys farm: the highest boss floor won, or
 *  one boss (its type id in that rotation's line-ups). */
export type FarmPick = "highest" | number;

export type DoomTowerStep = KeyStepCommon &
  GearSwitch & {
    k: "doomTower";
    /** Difficulties (corpus keys) to climb, in order; the first with floors
     *  left gets the gold keys. */
    difficulties: string[];
    how: LegHow;
    /** "Use pre-play" for the battles played by plan:
     *  how it looks for better moves; null = off. */
    prePlay: PrePlay;
    /** The team that climbs: a saved team or ours; null = none. */
    teamId: number | null;
    /** Play a boss floor with our team that plays there when the climb reaches it. */
    bosses: boolean;
    /** How a boss floor's first win, a secret room and a boss farmed battle by
     *  battle play while the climb is "background": the
     *  game's Auto or Best move. Under any other `how` they play that `how`. */
    bossHow: DtBossHow;
    /** Per rotation (the corpus region key): what the silver keys do. A
     *  rotation not named is "use". */
    silver: Record<string, SilverUse>;
    /** Per rotation (the corpus region key, DoomTower1..3): the boss the
     *  silver keys farm. A rotation not named farms "highest". */
    farm: Record<string, FarmPick>;
    /** Extra tries after a lost battle, whatever it was on (floor, boss, secret
     *  room, farm). 0 = a loss ends that part, as before. */
    retries: number;
  };

export type DtBossHow = "auto" | "best";
export const DT_BOSS_HOWS: readonly DtBossHow[] = ["auto", "best"];

/** The way a boss floor, a secret room or a farmed boss plays: the leg's own
 *  `how`, but under a background climb (which only the regular floors can
 *  take) `bossHow`. */
export const dtBossWay = (step: Pick<DoomTowerStep, "how" | "bossHow">): LegHow =>
  step.how === "background" ? step.bossHow : step.how;

/** What a rotation's silver keys do; a rotation not named is "use". */
export const silverOf = (step: Pick<DoomTowerStep, "silver">, region: string): SilverUse =>
  step.silver[region] ?? "use";
/** The boss a rotation's silver keys farm; a rotation not named is "highest". */
export const farmOf = (step: Pick<DoomTowerStep, "farm">, region: string): FarmPick =>
  step.farm[region] ?? "highest";
/** A retry count as a leg keeps it: whole, 0..MAX_RETRIES, junk = 0. */
export const clampRetries = (n: number): number =>
  Number.isFinite(n) ? Math.min(MAX_RETRIES, Math.max(0, Math.round(n))) : 0;

/** A Cursed City leg: by default the stages on the
 *  way to Amius's keys, Amius, then every stage left — the highest district
 *  first, each top stage first. A stage plays our team that plays there (`appTeamsAt`), else the squad
 *  the game keeps on its picker. A stage lost through its retries, or one
 *  that cannot be played, is passed for the rest of the run; a difficulty
 *  with nothing left to win hands on to the next. */
export type CursedCityStep = KeyStepCommon & {
  /** The ONE team whose saved gear goes on every champion of it who fights
   *  (gear and battle mode are two settings, and the
   *  gear comes from one source); null = no gear change. */
  gearTeamId: string | null;
  k: "cursedCity";
  /** Difficulties (corpus keys) in order. */
  difficulties: string[];
  /** The team whose battle plan plays every stage no team of ours is
   *  placed at; null = the game's auto there. A
   *  placed team plays its own plan. */
  planTeamId: string | null;
  /** BEST plays every stage no team of ours is placed at,
   *  in place of the plan team; a placed team still plays its
   *  own plan. */
  best: boolean;
  /** "Use pre-play" for the battles played by plan or BEST:
   *  how it looks for better moves; null = off. */
  prePlay: PrePlay;
  /** Extra tries on a stage after a lost battle; a loss keeps its key. */
  retries: number;
  /** Which stage left goes next: "hardest" = the highest district, its top
   *  stage first; "easiest" = Cobblemarket stage 1 first. */
  order: CityOrder;
  /** "first" = the key stages and Amius before the rest; "last" = every
   *  other stage first, Amius at the end. */
  amius: AmiusWhen;
};
export type CityOrder = "hardest" | "easiest";
export type AmiusWhen = "first" | "last";

/** A Grim Forest leg: the map walked zone by zone,
 *  easy first, each zone's stages before its bosses (src/grimForest.ts). A
 *  fight plays the champions drawn for it, ranked by the DECK TEAM — the
 *  team keeping in step with that difficulty's committed deck; a boss with
 *  a row plays its own team's battle plan. A slot
 *  lost through its retries is passed for the run; a difficulty with
 *  nothing left in reach hands on. */
export type GrimForestStep = KeyStepCommon & {
  k: "grimForest";
  /** Difficulties (corpus keys) in order; both spend the one energy. */
  difficulties: string[];
  /** Difficulty → the ONE team whose saved gear goes on every champion of
   *  it who fights there, a boss row's battle plan
   *  notwithstanding. A difficulty not named: its deck team. */
  gearTeams: Record<string, ForestGear>;
  /** Difficulty → the team whose battle plan plays every fight there a
   *  boss row does not override (per difficulty);
   *  null or missing = the game's auto. */
  plans: Record<string, string | null>;
  /** The difficulties whose fights play BEST in place of `plans`;
   *  a boss row may still name its own. */
  best: string[];
  /** Difficulty → "Use pre-play" for its battles by plan or BEST:
   *  how it looks for better moves; a difficulty not named
   *  plays without it. A boss row with its own way has its own. */
  prePlay: Record<string, PrePlay>;
  /** Difficulty → who is fielded from a draw, per try (`ForestTries`). */
  picks: Record<string, ForestTries>;
  /** Difficulty → the bosses given their own battle plan or pick order. */
  bosses: Record<string, ForestBoss[]>;
  /** Difficulty → the stats its trait cards are picked for, most wanted
   *  first; a difficulty not named uses the default order. */
  traits: Record<string, TraitOrder>;
  /** Difficulty → who leads its fights, by aura (`AuraOrder`); a
   *  difficulty not named uses the default order. */
  leaders: Record<string, AuraOrder>;
  /** Extra tries on a fight after a loss; a loss keeps its energy. */
  retries: number;
  /** A redraw before the next try once a fight is lost this many times in a
   *  row; null = never. */
  redrawAfter: number | null;
  /** The most redraw tokens the leg spends in one run. */
  redraws: number;
};

/** A Grim Forest difficulty's gear team: the deck team as the game keeps it
 *  (it is made again when gone, so it is named by role, not by id), a team
 *  of ours, or none (no gear change). */
export type ForestGear = { k: "deck" } | { k: "team"; teamId: string } | { k: "none" };

/** A difficulty's gear team as stored; one not named is the deck team. */
export const forestGearOf = (step: Pick<GrimForestStep, "gearTeams">, d: string): ForestGear =>
  step.gearTeams[d] ?? { k: "deck" };

/** The team a difficulty's gear comes from, as the account has it now. */
export function forestGearTeam(
  step: Pick<GrimForestStep, "gearTeams">,
  teams: AppTeams | null | undefined,
  d: string,
): { id: string; team: Team } | null {
  const g = forestGearOf(step, d);
  if (g.k === "none" || !teams) return null;
  if (g.k === "deck") return deckTeamOf(teams, d);
  return teamById(teams, g.teamId);
}

/** A leg that names its gear team (Cursed City, Grim Forest) rather than
 *  equipping the team that fights (`gear`). */
export const namesGearTeam = (step: KeyStep): step is CursedCityStep | GrimForestStep =>
  step.k === "cursedCity" || step.k === "grimForest";

/** HOW ONE CURSED CITY STAGE PLAYS. A team placed at it comes first:
 *  it plays its own plan where it has one, else the leg's
 *  battle mode — BEST, else by plan (the leg's plan team's,
 *  none = the game's auto). Gear only where the leg equips at
 *  all — No gear change changes nothing — and then the placed team's own,
 *  else the leg's gear team's. */
export function cityStage(
  step: Pick<CursedCityStep, "best" | "gearTeamId">,
  teams: AppTeams | null | undefined,
  placed: Team | null,
): { how: "best" | "plan"; gear: Team | undefined } {
  const ownPlan = (placed?.battle.plan.length ?? 0) > 0;
  return {
    how: step.best && !ownPlan ? "best" : "plan",
    gear: step.gearTeamId == null ? undefined : (placed ?? cityGearTeam(step, teams)?.team),
  };
}

/** The gear teams of a leg that names them (`namesGearTeam`), as
 *  the account has them now, each once; null for a leg whose gear is the
 *  fighting team's own (`gear`). */
export function legGearTeams(
  step: KeyStep,
  teams: AppTeams | null | undefined,
): { id: string; team: Team }[] | null {
  if (!namesGearTeam(step)) return null;
  if (step.k === "cursedCity") return [cityGearTeam(step, teams)].flatMap((x) => x ?? []);
  const seen = new Set<string>();
  return step.difficulties.flatMap((d) => {
    const g = forestGearTeam(step, teams, d);
    if (!g || seen.has(g.id)) return [];
    seen.add(g.id);
    return [g];
  });
}

/** Whether a key leg puts saved gear on: its switch, or (Cursed City,
 *  Grim Forest) a gear team named. */
export function keyStepEquips(step: KeyStep): boolean {
  if (step.k === "cursedCity") return step.gearTeamId != null;
  if (step.k === "grimForest")
    return step.difficulties.some((d) => forestGearOf(step, d).k !== "none");
  return step.gear;
}

/** The team Cursed City's gear comes from, as the account has it now. */
export function cityGearTeam(
  step: Pick<CursedCityStep, "gearTeamId">,
  teams: AppTeams | null | undefined,
): { id: string; team: Team } | null {
  return teamById(teams, step.gearTeamId);
}

/** One of our teams by its id; null for none or a team since deleted. */
export function teamById(
  teams: AppTeams | null | undefined,
  id: string | null,
): { id: string; team: Team } | null {
  const team = id ? teams?.teams[id] : undefined;
  return id && team ? { id, team } : null;
}

/** The search settings of team `id`'s battle plan (its "Better skill casts"
 *  tab); null = no such team, or one without a plan. */
export function teamSearchOf(
  teams: AppTeams | null | undefined,
  id: string | null,
): AheadSearch | null {
  const m = teamById(teams, id);
  return m && m.team.battle.plan.length ? m.team.battle.search : null;
}

/** A boss given its own care: whose battle plan plays against it, and who
 *  is fielded. */
export type ForestBoss = {
  /** The bosses' champion type ids (the stage's enemies say which) — one
   *  row may hold several, sharing its plan and pick order. */
  typeIds: number[];
  /** A team whose battle plan plays here; null = the leg's. */
  planTeamId: string | null;
  /** BEST plays here, whatever `planTeamId` says. */
  best: boolean;
  /** "Use pre-play" while the row has a way of its own (BEST or a team);
   *  null = off. A row with the difficulty's way plays its pre-play. */
  prePlay: PrePlay;
  /** Who is fielded here, per try; null = the difficulty's. */
  picks: ForestTries | null;
  /** Who leads here, by aura; null = the difficulty's. */
  leaders: AuraOrder | null;
};

/** The other Grim Forest difficulty (Hard for Normal, Normal for Hard). */
export const otherForestDifficulty = (d: string): string => HARD_FIRST.find((x) => x !== d) ?? d;

/**
 * A boss row copied to difficulty `to` (set a boss up
 * once, copy it to the other map). A boss is the same champion type on both
 * maps — only the stages she stands on differ — so the row keeps its type
 * ids, less any boss `onMap` says the other map does not have; its plan, way,
 * pre-play and pick orders come along as they are (roles are the account's,
 * for both difficulties). A row of `to` holding any of those bosses goes
 * whole; the copy takes the first one's place, else joins the end. Null when
 * none of the bosses is on the other map.
 */
export function copyBossRow(
  bosses: Record<string, ForestBoss[]>,
  row: ForestBoss,
  to: string,
  onMap: (typeId: number) => boolean,
): Record<string, ForestBoss[]> | null {
  const typeIds = row.typeIds.filter(onMap);
  if (!typeIds.length) return null;
  const copy: ForestBoss = structuredClone({ ...row, typeIds });
  const there = bosses[to] ?? [];
  const clash = (b: ForestBoss) => b.typeIds.some((id) => typeIds.includes(id));
  // Every row before the first clash is kept, so its index is the copy's.
  const at = there.findIndex(clash);
  const kept = there.filter((b) => !clash(b));
  const before = at < 0 ? kept.length : at;
  return { ...bosses, [to]: [...kept.slice(0, before), copy, ...kept.slice(before)] };
}

/**
 * A difficulty's "who is on the team" copied to difficulty `to`:
 * its pick order per try, its leader aura and its gear team
 * replace the other's. One `from` never set clears the other's too, so both
 * read the same default.
 */
export function copyForestWho(
  step: Pick<GrimForestStep, "picks" | "leaders" | "gearTeams">,
  from: string,
  to: string,
): Pick<GrimForestStep, "picks" | "leaders" | "gearTeams"> {
  const put = <V>(m: Record<string, V>): Record<string, V> => {
    const { [to]: _was, ...rest } = m;
    return from in m ? { ...rest, [to]: structuredClone(m[from]!) } : rest;
  };
  return { picks: put(step.picks), leaders: put(step.leaders), gearTeams: put(step.gearTeams) };
}

/** One try's pick order: the lines in the order they are filled, and how
 *  they share the field (`fill`, as a Live Arena team's). Their counts may
 *  add up to more than the field: it is an order, not a quota. */
export type ForestPicks = { lines: PickLine[]; fill: PickFill };

/** A pick order PER TRY: [0] the first try, [n] the
 *  n-th retry; null = the try before it. */
export type ForestTries = (ForestPicks | null)[];

/** The pick order try `n` plays (0 = the first): its own, else the
 *  nearest try before it that has one; none = the deck team's order. */
export function picksForTry(tries: ForestTries, n: number): ForestPicks {
  for (let i = Math.min(n, tries.length - 1); i >= 0; i--) {
    const p = tries[i];
    if (p) return p;
  }
  // No pick order: the deck team's order fills the field. A fresh one, as
  // an editor spreads it into the try it gives its own.
  return { lines: [], fill: "top" };
}

/** A Live Arena leg (src/liveArenaRun.ts): searches for an enemy and
 *  plays the draft of a team placed at Live Arena — its members in order
 *  are the pick order, its `battle.live` the answers, bans and leaders, the
 *  leg's own way (Auto or the team's battle plan) the battle — and collects the quest
 *  rewards (the day's battles, the daily wins, the wins chest) as they come
 *  ready. */
export type LiveArenaStep = KeyStepCommon &
  GearSwitch & {
    k: "liveArena";
    /** The team placed at Live Arena it drafts from; null = the first one. */
    teamId: string | null;
    /** How a battle plays: the game's auto, the team's battle plan, or BEST
     *  (no plan needed). */
    how: LegWay;
    /** Battles this run; 0 = until the tokens run out. */
    times: number;
    /** `times` counts the game day's battles, by hand too (the daily quest's
     *  count or the log's, the higher), not this run's. */
    perDay: boolean;
    /** Also collect the season's milestone rewards and its chest. */
    seasonRewards: boolean;
    /** Where the game asks for the Win Streak sign-up before it searches
     *  (between seasons), press its Sign Up — one Win Streak ticket — and
     *  search; off, the leg ends there. */
    winStreakSignUp: boolean;
    /** No token left: end, use a refill you hold, or also buy one. */
    refill: "none" | "held" | "buy";
    /** A held refill is used only when it runs out within this many hours;
     *  null = use any. */
    refillWithinHours: number | null;
    /** Gems buy a refill only while the open session has this many minutes
     *  left (`refillTerms`): five battles take about 20. */
    minSessionMinutes: number;
    /** Gems this leg may spend on refills per day (UTC), inside the routine's. */
    gemsPerDay: number;
  };

/** One affinity of an Iron Twins leg: the game opens
 *  one affinity a day, so each has its own stage, team, way and gems. */
export type TwinsRow = {
  /** The corpus region key of the affinity's keep. */
  region: string;
  on: boolean;
  /** The stage to play; null = the highest stage won there. */
  stage: number | null;
  /** The team that plays here: a saved team or ours; null = the team the
   *  game keeps on the keep's picker. */
  teamId: number | null;
  /** One battle at a time, or the game's background run of the stage. */
  how: LegHow;
  /** "Use pre-play" for this keep (per row); null =
   *  off. Read only while `how` drives. */
  prePlay: PrePlay;
  /** Buy the game's one key refill of the day on this affinity's day, once
   *  the keys run out (inside the routine's gems a day). Its price is the
   *  game's, the same every day, so this is a yes or no, never an amount. */
  refill: boolean;
};

/** An Iron Twins Fortress leg: today's affinity, its
 *  stage until the keys run out — a lost battle keeps its key — then, where
 *  that affinity allows gems, the day's one key refill and on. */
export type IronTwinsStep = KeyStepCommon &
  GearSwitch & {
    k: "ironTwins";
    rows: TwinsRow[];
    /** Try the stage above the highest won once a day, then go back. */
    push: boolean;
    /** Losses in a row on the stage to farm after which the leg tries again
     *  (a lost battle keeps its key). 0 = a loss ends the keep for the day. */
    retries: number;
  };

export type KeyStep =
  | ClanBossStep
  | FactionWarsStep
  | DoomTowerStep
  | CursedCityStep
  | GrimForestStep
  | LiveArenaStep
  | IronTwinsStep;
export type KeyLegKind = KeyStep["k"];
/** The key legs whose places list a group of the game's saved teams. */
export type SavedTeamLeg = Exclude<KeyLegKind, "cursedCity" | "grimForest" | "liveArena">;
export const SAVED_TEAM_LEGS: readonly SavedTeamLeg[] = [
  "clanBoss",
  "factionWars",
  "doomTower",
  "ironTwins",
];
export const isSavedTeamLeg = (k: unknown): k is SavedTeamLeg =>
  SAVED_TEAM_LEGS.includes(k as SavedTeamLeg);

/** The corpus keys a key leg reads its places through. */
export const FW_AREA = gameSurface.keyLegs.factionWars.map.area;
/** Faction Wars' Normal ladder is keyed "None" in the corpus. */
export const FW_NORMAL = "None";
export const FW_HARD = "Hard";
export const DT_HARD = "Hard";
export const DT_NORMAL = "Normal";
/** The two difficulties of the tower, the city and the forest, Hard first:
 *  the stronger fight, the better loot — and a new leg's order. */
export const HARD_FIRST: readonly string[] = [DT_HARD, DT_NORMAL];
export const CC_AREA = gameSurface.keyLegs.cursedCity.area;
export const CC_BOSS_REGION = gameSurface.keyLegs.cursedCity.mainBossRegion;

/** Live Arena's default for `minSessionMinutes`: a
 *  bought refill is five battles of about four minutes each. */
export const LA_MIN_SESSION_MINUTES = 20;

/** An hours window (inbox keys, a held refill) as the backend takes it: whole hours, at least one;
 *  null for anything that is not a number. */
export function wholeHours(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(1, Math.round(n)) : null;
}

export function newClanBossStep(): ClanBossStep {
  const all = clanBossDifficulties(LEG_BOSS);
  // The two hardest are finished every day, the next two take spare keys —
  // the design's example; the dialog shows what the account reaches.
  const hardFirst = [...all].reverse();
  return {
    id: uid(),
    k: "clanBoss",
    skipped: false,
    gear: false,
    maxMinutes: null,
    finish: hardFirst.slice(0, 2),
    spare: hardFirst.slice(2, 4),
    teamId: null,
    ways: {},
    prePlay: {},
    inboxKeys: false,
    inboxWithinHours: 48,
    collectRewards: false,
  };
}

export function newFactionWarsStep(): FactionWarsStep {
  return {
    id: uid(),
    k: "factionWars",
    skipped: false,
    gear: false,
    maxMinutes: null,
    // Filled by the dialog from what the account has (`freshCryptRow`).
    rows: [],
    push: true,
    claimTagKey: true,
    retries: 0,
  };
}

export function newIronTwinsStep(): IronTwinsStep {
  return {
    id: uid(),
    k: "ironTwins",
    skipped: false,
    gear: false,
    maxMinutes: null,
    // Filled by the dialog from what the account has (`freshTwinsRow`).
    rows: [],
    push: true,
    retries: 0,
  };
}

export function newDoomTowerStep(): DoomTowerStep {
  // Hard first, then Normal: most players finish Hard first.
  return {
    id: uid(),
    k: "doomTower",
    skipped: false,
    gear: false,
    maxMinutes: null,
    difficulties: [...HARD_FIRST],
    how: "auto",
    prePlay: "off",
    teamId: null,
    bosses: true,
    bossHow: "auto",
    silver: {},
    farm: {},
    retries: 0,
  };
}

export function newCursedCityStep(): CursedCityStep {
  // Hard first, then Normal, as the Doom Tower.
  return {
    id: uid(),
    k: "cursedCity",
    skipped: false,
    gearTeamId: null,
    maxMinutes: null,
    difficulties: [...HARD_FIRST],
    planTeamId: null,
    best: false,
    prePlay: "off",
    retries: 0,
    order: "hardest",
    amius: "first",
  };
}

/** The teams placed at Live Arena, in the user's order — what a Live Arena
 *  leg drafts from and the ban menu bans for. */
export function liveArenaTeams(teams: AppTeams | null | undefined): (Team & { id: string })[] {
  return (teams?.order ?? []).flatMap((id) => {
    const team = teams!.teams[id];
    return team?.battle.place?.t === "liveArena" ? [{ ...team, id }] : [];
  });
}

/** The team a Live Arena leg drafts from: its own, else the first placed
 *  there. */
export function liveLegTeam(
  step: LiveArenaStep,
  teams: AppTeams | null | undefined,
): (Team & { id: string }) | undefined {
  if (step.teamId == null) return liveArenaTeams(teams)[0];
  const team = teams?.teams[step.teamId];
  return team && { ...team, id: step.teamId };
}

export function newLiveArenaStep(): LiveArenaStep {
  // Five tokens a day and five more for the day's five battles: ten is a
  // full day without gems.
  return {
    id: uid(),
    k: "liveArena",
    skipped: false,
    gear: false,
    maxMinutes: null,
    teamId: null,
    how: "auto",
    times: 0,
    perDay: false,
    seasonRewards: true,
    winStreakSignUp: true,
    refill: "held",
    refillWithinHours: 7 * 24,
    minSessionMinutes: LA_MIN_SESSION_MINUTES,
    gemsPerDay: 30,
  };
}

export function newGrimForestStep(): GrimForestStep {
  // Hard first, then Normal, as the tower and the city.
  return {
    id: uid(),
    k: "grimForest",
    skipped: false,
    maxMinutes: null,
    difficulties: [...HARD_FIRST],
    // Each difficulty's deck team.
    gearTeams: {},
    plans: {},
    best: [],
    prePlay: {},
    picks: {},
    bosses: {},
    traits: {},
    leaders: {},
    retries: 0,
    redrawAfter: null,
    redraws: 0,
  };
}

/** A non-empty string (an id), else null. */
const idOf = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The most redraw tokens a Grim Forest leg may spend in one run. */
export const GF_MAX_REDRAWS = 10;

/**
 * A stored pick order per try in its live shape (`ForestTries`).
 *
 * MIGRATION (a pick order per try): an order stored as ONE
 * list of lines (`[{roleId,count}]`) is the first try's; the retries play it
 * too.
 *
 * MIGRATION (a try's order has a fill): a try stored as its
 * list of lines plays "top", the one way there was.
 */
export function forestTriesOf(v: unknown): ForestTries {
  if (!Array.isArray(v)) return [];
  const isLine = (x: unknown) =>
    x != null && !Array.isArray(x) && !(typeof x === "object" && "lines" in x);
  if (v.length > 0 && v.every(isLine)) return [{ lines: picksOf(v), fill: "top" }];
  return v.map((x): ForestPicks | null => {
    if (x == null) return null;
    if (Array.isArray(x)) return { lines: picksOf(x), fill: "top" };
    const r = x as { lines?: unknown; fill?: unknown };
    return { lines: picksOf(r.lines), fill: pickFillOf(r.fill) };
  });
}

/** THE loader of the key legs (called by `decodeRoutines`); null for a
 *  value that is none of them. */
export function decodeKeyStep(x: Record<string, unknown>): KeyStep | null {
  const id = typeof x.id === "string" ? x.id : uid();
  const skipped = x.skipped === true;
  const gear = x.gear === true;
  // Added later; a leg saved before has no limit.
  const maxMinutes = maxMinutesOf(x.maxMinutes);
  if (x.k === "clanBoss") {
    const known = new Set(clanBossDifficulties(LEG_BOSS));
    const finish = strs(x.finish).filter((d) => known.has(d));
    return {
      id,
      k: "clanBoss",
      skipped,
      gear,
      maxMinutes,
      finish,
      // A difficulty sits in one list only; "finish" wins.
      spare: strs(x.spare).filter((d) => known.has(d) && !finish.includes(d)),
      // MIGRATION (one team): a leg saved with a list of teams
      // keeps the first of it.
      teamId: num(x.teamId, null) ?? nums(x.teamIds)[0] ?? null,
      // Written from the leg's one way by store step 15; the
      // ways with pre-play went to `prePlay` in store step 35.
      ways: waysOf(x.ways, KEY_HOWS),
      prePlay: prePlaysByIdOf(x.prePlay),
      // Both added later; a leg saved before reads off, 48 h.
      inboxKeys: x.inboxKeys === true,
      inboxWithinHours: x.inboxWithinHours === null ? null : (wholeHours(x.inboxWithinHours) ?? 48),
      // Added later; a leg saved before reads off.
      collectRewards: x.collectRewards === true,
    };
  }
  if (x.k === "factionWars") {
    const rows = (Array.isArray(x.rows) ? x.rows : []).flatMap((r): FactionRow[] => {
      const o = (r ?? {}) as Record<string, unknown>;
      if (typeof o.region !== "string") return [];
      const stage = num(o.stage, null);
      return [
        {
          region: o.region,
          on: o.on !== false,
          difficulty: o.difficulty === FW_HARD ? FW_HARD : FW_NORMAL,
          stage: stage == null ? null : Math.max(1, Math.round(stage)),
          teamId: num(o.teamId, null),
          // Written from the leg's one way by store step 15.
          how: oneOf(o.how, LEG_HOWS, "auto"),
          // Written from the leg's one switch by store step 28.
          prePlay: prePlayValueOf(o.prePlay),
        },
      ];
    });
    return {
      id,
      k: "factionWars",
      skipped,
      gear,
      maxMinutes,
      rows,
      push: x.push !== false,
      claimTagKey: x.claimTagKey !== false,
      // Added later; a leg saved before ends a crypt on its first loss.
      retries: typeof x.retries === "number" ? clampRetries(x.retries) : 0,
    };
  }
  if (x.k === "ironTwins") {
    const rows = (Array.isArray(x.rows) ? x.rows : []).flatMap((r): TwinsRow[] => {
      const o = (r ?? {}) as Record<string, unknown>;
      if (typeof o.region !== "string") return [];
      const stage = num(o.stage, null);
      return [
        {
          region: o.region,
          on: o.on !== false,
          stage: stage == null ? null : Math.max(1, Math.round(stage)),
          teamId: num(o.teamId, null),
          how: oneOf(o.how, LEG_HOWS, "auto"),
          // Written from the leg's one switch by store step 28.
          prePlay: prePlayValueOf(o.prePlay),
          refill: o.refill === true,
        },
      ];
    });
    return {
      id,
      k: "ironTwins",
      skipped,
      gear,
      maxMinutes,
      rows,
      push: x.push !== false,
      retries: typeof x.retries === "number" ? clampRetries(x.retries) : 0,
    };
  }
  if (x.k === "doomTower") {
    return {
      id,
      k: "doomTower",
      skipped,
      gear,
      maxMinutes,
      difficulties: strs(x.difficulties),
      how: oneOf(x.how, LEG_HOWS, "auto"),
      // Added with "Use pre-play"; a leg saved before is off.
      prePlay: prePlayValueOf(x.prePlay),
      teamId: num(x.teamId, null),
      bosses: x.bosses !== false,
      // Added later; a leg saved before played them on Auto, as it did.
      bossHow: oneOf(x.bossHow, DT_BOSS_HOWS, "auto"),
      // "stuck" and "secretFirst" became "use": the leg now spends
      // silver keys around every boss, in one order (account owner). A leg
      // saved with one value for all became one per rotation.
      silver: Object.fromEntries(
        typeof x.silver === "string"
          ? towerRotations().map((r): [string, SilverUse] => [
              r,
              x.silver === "never" ? "never" : "use",
            ])
          : Object.entries((x.silver ?? {}) as Record<string, unknown>).flatMap(
              ([r, v]): [string, SilverUse][] =>
                SILVER_USES.includes(v as SilverUse) ? [[r, v as SilverUse]] : [],
            ),
      ),
      // Added later; a leg saved before never retried.
      retries: typeof x.retries === "number" ? clampRetries(x.retries) : 0,
      // Added later; a leg saved before farms the highest boss won in
      // every rotation, as it did.
      farm: Object.fromEntries(
        Object.entries((x.farm ?? {}) as Record<string, unknown>).flatMap(([k, v]) =>
          v === "highest" || (typeof v === "number" && Number.isFinite(v)) ? [[k, v]] : [],
        ),
      ),
    };
  }
  if (x.k === "liveArena") {
    return {
      id,
      k: "liveArena",
      skipped,
      gear,
      maxMinutes,
      teamId: idOf(x.teamId),
      // Written from the team's own way by store step 14 (the team stored
      // it once).
      how: oneOf(x.how, LEG_WAYS, "auto"),
      times: whole(x.times, 0),
      // the ban list moved to the team (`battle.live.bans`):
      // a leg's own `bans` is dropped on read. Only legs made that day had
      // one, and the team's list is the one the draft reads now.
      // Added later; a leg saved before collects them, as a new one does.
      seasonRewards: x.seasonRewards !== false,
      // Added later; a leg saved before signs up, as a new one does
      // (on by default).
      winStreakSignUp: x.winStreakSignUp !== false,
      refill: oneOf(x.refill, ["none", "held", "buy"] as const, "held"),
      // Both added later; a leg saved before counts per run and uses
      // any held refill, as it did.
      perDay: x.perDay === true,
      refillWithinHours: wholeHours(x.refillWithinHours),
      // `refillGems` (the most ONE bought refill could cost)
      // became `gemsPerDay` (the leg's whole day): a leg saved before keeps
      // its number as the day's.
      gemsPerDay: whole(x.gemsPerDay, whole(x.refillGems, 0)),
      // Added later; a leg saved before takes the default.
      minSessionMinutes: whole(x.minSessionMinutes, LA_MIN_SESSION_MINUTES),
    };
  }
  if (x.k === "cursedCity") {
    return {
      id,
      k: "cursedCity",
      skipped,
      // Since store step 33, which turned the gear switch into
      // a gear team.
      gearTeamId: idOf(x.gearTeamId),
      maxMinutes,
      difficulties: strs(x.difficulties),
      // the way becomes a plan team: `how` ("auto" | "plan")
      // is dropped. A team placed at a stage plays its own plan either way;
      // the rest had no plan to name, so they keep the game's auto.
      planTeamId: idOf(x.planTeamId),
      // Added with BEST; a leg saved before plays by plan or auto.
      best: x.best === true,
      // Added with "Use pre-play"; a leg saved before is off.
      prePlay: prePlayValueOf(x.prePlay),
      retries: typeof x.retries === "number" ? clampRetries(x.retries) : 0,
      order: oneOf(x.order, ["hardest", "easiest"] as const, "hardest"),
      amius: oneOf(x.amius, ["first", "last"] as const, "first"),
    };
  }
  if (x.k === "grimForest") {
    // `teamId` (one app team for both difficulties) is gone —
    // the deck team, kept in step with the game's deck, replaced it. A leg
    // stored with it simply drops it: its order lives on the deck team now.
    // Bring first is gone: `categories` (the leg's
    // and each boss row's) and `redrawForCategory` are dropped on read — the
    // deck team's order alone ranks a draw.
    // Keep energy is gone: `keep` is dropped on
    // read — the leg spends every energy it has.
    // the way becomes a plan team: `how` is dropped. "plan"
    // meant each difficulty's deck team; a leg names ONE team now, so a
    // stored "plan" reads as none (the game's auto) until one is picked.
    return {
      id,
      k: "grimForest",
      skipped,
      maxMinutes,
      difficulties: strs(x.difficulties),
      // Since store step 33, which turned the gear switch into
      // a gear team per difficulty.
      gearTeams: perDifficulty(x.gearTeams, forestGearDecoded),
      plans: plansOf(x),
      // Added with BEST; a leg saved before plays none.
      best: strs(x.best),
      // Added with "Use pre-play"; a leg saved before is off.
      prePlay: perDifficulty(x.prePlay, prePlayValueOf),
      picks: perDifficulty(x.picks, forestTriesOf),
      // a boss row holds several bosses: a stored `typeId`
      // becomes the row's one `typeIds` entry.
      bosses: perDifficulty(x.bosses, (v, d) =>
        Array.isArray(v)
          ? v.flatMap((b) => {
              const r = (b ?? {}) as Record<string, unknown>;
              const typeIds = [
                ...new Set(
                  Array.isArray(r.typeIds)
                    ? r.typeIds.filter((id): id is number => Number.isInteger(id))
                    : typeof r.typeId === "number"
                      ? [r.typeId]
                      : [],
                ),
              ];
              if (!typeIds.length) return [];
              return [
                {
                  typeIds,
                  planTeamId: idOf(r.planTeamId),
                  // Added with BEST, and pre-play per row: store
                  // step 29 gave a row with a team its difficulty's.
                  best: r.best === true,
                  prePlay: prePlayValueOf(r.prePlay),
                  picks: bossPicksOf(r, d, x.picks),
                  // Added with the leader aura; a row saved
                  // before leads by its difficulty's.
                  leaders: r.leaders == null ? null : auraOrderOf(r.leaders),
                },
              ];
            })
          : [],
      ),
      traits: perDifficulty(x.traits, traitOrderOf),
      // Added later; a leg saved before leads by the default order.
      leaders: perDifficulty(x.leaders, auraOrderOf),
      retries: typeof x.retries === "number" ? clampRetries(x.retries) : 0,
      redrawAfter: x.redrawAfter == null ? null : whole(x.redrawAfter, 0, MAX_RETRIES) || null,
      redraws: whole(x.redraws, 0, GF_MAX_REDRAWS),
    };
  }
  return null;
}

/**
 * A boss row's stored pick orders.
 *
 * MIGRATION (a minimum per role became a must on a pick line):
 * a row stored with `minimums` ({role: n}) makes, in every try of its pick
 * order, the role's line a must with count = max(count, n); a try with no
 * line for the role gets one at the end. A row that played its difficulty's
 * orders takes a copy of them, to hold the musts. The field is dropped.
 */
function bossPicksOf(
  r: Record<string, unknown>,
  difficulty: string,
  stored: unknown,
): ForestTries | null {
  const own = r.picks == null ? null : forestTriesOf(r.picks);
  const mins =
    r.minimums && typeof r.minimums === "object" && !Array.isArray(r.minimums)
      ? Object.entries(r.minimums).filter(
          (e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) > 0,
        )
      : [];
  if (!mins.length) return own;
  const base = own ?? perDifficulty(stored, forestTriesOf)[difficulty] ?? [];
  const tries: ForestTries = base.length ? base : [{ lines: [], fill: "top" }];
  return tries.map((t, i) => {
    // The first try always has an order; a later null plays the one before.
    const p = t ?? (i === 0 ? { lines: [], fill: "top" as const } : null);
    if (!p) return p;
    const lines = p.lines.map((l) => ({ ...l }));
    for (const [roleId, n] of mins) {
      const l = lines.find((x) => x.roleId === roleId);
      if (l) Object.assign(l, { must: true, count: Math.max(l.count, n) });
      else lines.push({ roleId, count: n, must: true });
    }
    return { ...p, lines };
  });
}

/** A stored difficulty's gear team: anything unreadable is the deck team. */
function forestGearDecoded(v: unknown): ForestGear {
  const o = (v ?? {}) as Record<string, unknown>;
  if (o.k === "none") return { k: "none" };
  if (o.k === "team" && typeof o.teamId === "string") return { k: "team", teamId: o.teamId };
  return { k: "deck" };
}

/** A stored difficulty → value record, each value read by `one`; anything
 *  but a plain object reads as none. */
function perDifficulty<T>(v: unknown, one: (x: unknown, d: string) => T): Record<string, T> {
  return v != null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([d, x]) => [d, one(x, d)]))
    : {};
}

/**
 * A Grim Forest leg's plan team per difficulty, in its live shape.
 *
 * MIGRATION (the plan is per difficulty): a leg stored before
 * named ONE `planTeamId` for both. It becomes every difficulty's plan, so
 * each plays what it played; the old key is not kept.
 */
function plansOf(x: Record<string, unknown>): Record<string, string | null> {
  if (x.plans != null) return perDifficulty(x.plans, idOf);
  const one = idOf(x.planTeamId);
  return one == null ? {} : Object.fromEntries(HARD_FIRST.map((d) => [d, one]));
}

/**
 * `difficulty`'s stored trait card order, in its live shape: every known
 * stat, each once.
 *
 * MIGRATION (trait weights become an order): a leg stored
 * before then kept a weight 0..10 per stat, a card scoring the sum of its
 * stats' weights. The weights become the order the tie breakers' control
 * edits — highest weight first, a tie in the default order, a stat weighed
 * 0 left out (it was never wanted).
 *
 * MIGRATION (every stat is in the order): a stat left out of
 * an order joins its end, in the difficulty's default order.
 */
export function traitOrderOf(v: unknown, difficulty: string): TraitOrder {
  const known = (stat: unknown): stat is string =>
    typeof stat === "string" && TRAIT_STATS.includes(stat);
  const weight = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
  const kept: string[] = Array.isArray(v)
    ? v.filter(known)
    : v != null && typeof v === "object"
      ? Object.entries(v as Record<string, unknown>)
          .filter(([stat, n]) => known(stat) && weight(n) > 0)
          .sort(
            ([a, x], [b, y]) =>
              weight(y) - weight(x) || TRAIT_STATS.indexOf(a) - TRAIT_STATS.indexOf(b),
          )
          .map(([stat]) => stat)
      : [];
  return [...new Set([...kept, ...defaultTraitOrder(difficulty)])];
}

/** A leg's rows for every crypt or keep in `regions`, in that order: its own
 *  row where it has one, `fresh` where it has none yet (a new leg, or a
 *  region the game added). */
export function regionRows<R extends { region: string }>(
  step: { rows: readonly R[] },
  regions: readonly string[],
  fresh: (region: string) => R,
): R[] {
  const byRegion = new Map(step.rows.map((r) => [r.region, r]));
  return regions.map((region) => byRegion.get(region) ?? fresh(region));
}

/** A crypt the leg has no row for yet, set up from what the account has:
 *  Hard where a Hard stage is already won, the highest stage won, and the
 *  first of `teams` — the crypt's own faction's, the game's saved teams
 *  first. */
export function freshCryptRow(
  region: string,
  day: FactionDay | null,
  teams: readonly SavedTeam[],
): FactionRow {
  return {
    region,
    on: true,
    difficulty: (day?.best[region]?.[FW_HARD] ?? 0) > 0 ? FW_HARD : FW_NORMAL,
    stage: null,
    teamId: teams[0]?.id ?? null,
    how: "auto",
    prePlay: "off",
  };
}

/** One of OUR teams in the shape of a game saved team, so a leg ticks both
 *  alike (as `appArenaTeams` does for an arena leg). Fielded champion by
 *  champion; a quick battle plays them on the game's auto. */
export type AppTeamRow = SavedTeam & { teamKey: string };

export const appTeamRow = (id: string, team: Team, heroIds: number[]): AppTeamRow => ({
  id: appTeamNumber(id),
  name: team.name,
  position: 0,
  heroIds,
  teamKey: id,
});

/**
 * WHO PLAYS AT `fight`: our teams whose place names
 * it (`playsRank`), the narrowest first, a tie to the team higher in the
 * Teams list — the first is the one that plays. `heroIds` is the WHOLE team
 * in its order: a team bigger than the field is a pool, and the leg fields
 * the first of it the fight takes.
 */
export function appTeamsAt(
  teams: AppTeams | null | undefined,
  fight: FightPlace,
): (AppTeamRow & { rank: number })[] {
  const out: (AppTeamRow & { rank: number })[] = [];
  for (const id of teams?.order ?? []) {
    const team = teams!.teams[id];
    if (!team || team.unnamed || !team.order.length) continue;
    const rank = playsRank(team.battle.place, fight);
    if (rank != null) out.push({ ...appTeamRow(id, team, team.order), rank });
  }
  // Stable: a tie keeps the Teams list's order.
  return out.sort((a, b) => b.rank - a.rank);
}

/** Our teams whose place is in `area` (and `region` of it, when given), in
 *  the Teams list's order, each with its place. */
export function appTeamsIn(
  teams: AppTeams | null | undefined,
  area: string,
  region: string | null = null,
): (AppTeamRow & { place: FightPlace })[] {
  return (teams?.order ?? []).flatMap((id) => {
    const team = teams!.teams[id];
    const place = team?.battle.place ?? null;
    if (!team || team.unnamed || !team.order.length || !place) return [];
    return placeWithin(place, area, region) ? [{ ...appTeamRow(id, team, team.order), place }] : [];
  });
}

/** A squad that is no saved team of the game's or ours — the one the game
 *  keeps on a picker, or champions picked for one fight — as a leg's row. */
export const gameSquad = (heroIds: number[], name = ""): SavedTeam => ({
  id: 0,
  name,
  position: 0,
  heroIds,
});

/** The team of ours a leg's row stands for — its plan and its saved gear:
 *  our own row is itself; a team saved in the game is the first of ours
 *  that fields the same champions (`matchingTeam`), as is a row of ours
 *  whose team is gone. */
export function rowTeam(
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
): { id: string; team: Team } | null {
  return rowTeams(teams, row)[0] ?? null;
}

/** Every team of ours a row may stand for, `rowTeam` first: our own row is
 *  itself alone; a game's saved team is each of ours with its champions. A
 *  Tag Team battle picks among them so no saved piece is needed twice
 *  (`gearTeamsFor`): the same champions saved twice, once sharing gear
 *  with other teams and once not, play in the copy that does not. */
export function rowTeams(
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
): { id: string; team: Team }[] {
  const ours = isAppTeam(row.id) ? appTeamOf(teams, row.id) : null;
  const team = ours && teams?.teams[ours.teamKey];
  return team ? [{ id: ours.teamKey, team }] : matchingTeams(teams, row.heroIds);
}

/** A row's saved gear on its faces, as its run equips it: the gear of
 *  `rowTeam`'s team, named on the card unless the row IS that app team. */
export const rowSavedOf = (
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
) => savedOfTeam(rowTeam(teams, row)?.team, !isAppTeam(row.id));

/**
 * WHERE A ROW'S BATTLE PLAN COMES FROM: `rowTeam`'s.
 * Null when that team has no plan — the row then offers only what the game
 * runs.
 */
export function planSourceOf(
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
): { key: string; name: string } | null {
  const m = rowTeam(teams, row);
  return m && m.team.battle.plan.length ? { key: m.id, name: m.team.name } : null;
}

/** The battle plan's search settings a row's pre-play reads (`planSourceOf`'s
 *  team, its "Better skill casts" tab); null = no plan to look in. */
export function rowSearchOf(
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
): AheadSearch | null {
  const m = rowTeam(teams, row);
  return m && m.team.battle.plan.length ? m.team.battle.search : null;
}

/** How a leg's row fights: as picked, else by its plan where it has one,
 *  else `none` — the one default rule every per-row way reads. */
export function rowWayOf<W extends string>(
  ways: Readonly<Record<string, W>>,
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
  none: NoInfer<W>,
): W | "plan" {
  return ways[String(row.id)] ?? (planSourceOf(teams, row) ? "plan" : none);
}

/** How a Clan Boss row fights: quick battle when not picked and planless
 *  (the leg's way before ways went per row). */
export function cbWayOf(
  step: Pick<ClanBossStep, "ways">,
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
): KeyHow {
  return rowWayOf(step.ways, teams, row, "quick");
}

/** How a Classic Arena row fights: auto when not picked and planless. */
export function classicWayOf(
  step: Pick<ArenaStepSettings, "ways">,
  teams: AppTeams | null | undefined,
  row: Pick<SavedTeam, "id" | "heroIds">,
): LegWay {
  const w = rowWayOf(step.ways, teams, row, "auto");
  // Quick is Tag Team's alone; a Classic leg never stores it.
  return w === "quick" ? "auto" : pvpWay(w);
}

/** A stored per-team ways map: each value one of `allowed`, the rest fall away. */
export function waysOf<W extends string>(raw: unknown, allowed: readonly W[]): Record<string, W> {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    Object.entries(o).filter((e): e is [string, W] => allowed.includes(e[1] as W)),
  );
}

/** Our team that a leg's row names, by its app number; null when gone. */
export function appTeamOf(teams: AppTeams | null | undefined, id: number): AppTeamRow | null {
  for (const key of teams?.order ?? []) {
    const team = teams!.teams[key];
    if (team && appTeamNumber(key) === id) return appTeamRow(key, team, team.order);
  }
  return null;
}

/** Every Faction Wars crypt, in the corpus's order. */
export function fwRegions(): string[] {
  return [...REGION_BY_KEY.values()].filter((r) => r.area === FW_AREA).map((r) => r.key);
}

/** How many numbered stages a ladder has (a Doom Tower's secret rooms are
 *  not among them); 0 for a ladder the corpus does not know. */
export function ladderStages(region: string, difficulty: string): number {
  const l = REGION_BY_KEY.get(region)?.difficulties[difficulty];
  return l ? l.ids.length - l.secret.length : 0;
}

/** A ladder's numbered stage ids, in order: every id whose 1-based position
 *  is not one of `secret` — wherever the secret rooms sit. The twin of the
 *  Rust `place::ladder_stage_ids`; the two filter the same way. */
export function ladderIds(region: string, difficulty: string): number[] {
  const l = REGION_BY_KEY.get(region)?.difficulties[difficulty];
  return l ? l.ids.filter((_, i) => !l.secret.includes(i + 1)) : [];
}

/** The faction a crypt region is named after (Fraction_BannerLords) — the
 *  same name a champion's faction carries. */
export const cryptFaction = (region: string) => region.slice(region.indexOf("_") + 1);

/** A crypt's key resource: the key prefix and the faction the crypt's own
 *  region key names after its first "_" (Fraction_BannerLords). Checked live:
 *  every crypt of the corpus names a `ResourceTypeId` this way. */
export function cryptKey(region: string): string {
  return `${gameSurface.resourceIds.factionKeyPrefix}${cryptFaction(region)}`;
}

/** The crypt key a place's battle takes — its crypt's own faction key —
 *  or null for a place that is no crypt. The crypt picker draws ONE sprite
 *  for all sixteen keys (`FractionWarKey`), so only the place says which. */
export function placeCryptKey(place: FightPlace | null): string | null {
  const region = corpusRegionOfPlace(place);
  return region?.area === FW_AREA ? cryptKey(region.key) : null;
}

/** The Faction Wars plan's inputs from what the game says. Where the open
 *  crypts were not read, every crypt counts as open, and one that does not
 *  open is closed today. */
export function factionDayOf(fw: KeyState["factionWars"], regions: readonly string[]): FactionDay {
  const best: Record<string, Record<string, number>> = {};
  for (const b of fw.best) (best[b.region] ??= {})[b.difficulty] = b.best;
  const open = fw.open ? new Set(fw.open) : null;
  return {
    open: new Set(open ? regions.filter((r) => open.has(cryptFaction(r))) : regions),
    keys: Object.fromEntries(regions.map((r) => [r, fw.keys[cryptKey(r)] ?? 0])),
    best,
    hardOpen: fw.hardOpen,
  };
}

/** The highest floor won per difficulty, from the stage ids the game says. */
export function towerFloors(tower: NonNullable<KeyState["doomTower"]>): Record<string, number> {
  const floor: Record<string, number> = {};
  for (const [d, id] of Object.entries(tower.reached)) {
    const at = REGION_BY_KEY.get(tower.region)?.difficulties[d]?.ids.indexOf(id) ?? -1;
    if (at >= 0) floor[d] = at + 1;
  }
  return floor;
}

/** A key leg's kind of fight, standing for every one of them: the area (and
 *  for a crypt the region) its team list is drawn from, and the field. */
export const CB_FIGHT: FightPlace = {
  t: "clanBoss",
  boss: LEG_BOSS,
  difficulty: "",
  stageId: null,
};
export const cryptFight = (region: string): FightPlace => ({
  t: "stageArea",
  area: FW_AREA,
  region,
  difficulty: "",
  stage: null,
  stageId: null,
});
export const TOWER_FIGHT: FightPlace = { t: "doomTower", difficulty: "", floor: 1, stageId: null };

/** The teams a key leg may field: the game's saved teams, then ours that
 *  play in its area (`appTeamsIn`) — a crypt's own region only —
 *  each cut to the field. */
export function keyLegTeams(
  saved: readonly SavedTeam[] | null,
  teams: AppTeams | null | undefined,
  fight: FightPlace,
): SavedTeam[] {
  const s = scopeOfPlace(fight);
  const ours =
    s.area == null
      ? []
      : appTeamsIn(
          teams,
          s.area,
          fight.t === "stageArea" || fight.t === "dungeon" ? s.region : null,
        ).map(({ place: _place, ...row }) => ({
          ...row,
          heroIds: row.heroIds.slice(0, fieldSize(fight)),
        }));
  return [...(saved ?? []), ...ours];
}

// ─── Clan Boss: the key plan ────────────────────────────────────────────

/** What the Clan Boss key plan reads from the account and the game. */
export type ClanBossDay = {
  nowMs: number;
  /** Keys held now. */
  keys: number;
  /** When the next key comes (at the cap: a whole period after the first
   *  key is played); null = not read (only the keys held count). */
  nextKeyMs: number | null;
  /** How often a key comes. */
  keyEveryMs: number;
  /** The most keys the game holds: a key coming while they are held is
   *  lost. Null = not read. */
  keyCap: number | null;
  /** When the clan boss day ends (its chests start over). */
  resetMs: number;
  /** Damage dealt today, by difficulty key. */
  damage: Record<string, number>;
  /** The damage the top chest needs, by difficulty key; a difficulty
   *  without one is never planned. */
  topChest: Record<string, number>;
  /** What one key deals there, low estimate; null/absent = never played. */
  perKey: Record<string, number | null | undefined>;
};

/** One key of the day and what it is for. */
export type KeyUse = {
  /** When the key is there to spend: now, or when it comes. */
  atMs: number;
  /** The difficulty it goes to now; null = none (kept, or held for after
   *  the reset). */
  difficulty: string | null;
  why: "finish" | "spare" | "kept" | "reserve";
  /** A key held for after the reset: the "every day" difficulty it is for. */
  reserveFor?: string;
};

export type ClanBossPlan = {
  uses: KeyUse[];
  /** Difficulties of the "finish" list whose top chest is already won. */
  won: string[];
  /** Difficulties of the "finish" list that cannot be finished today with
   *  the keys left: they get none, the keys go on. */
  cannot: string[];
  /** Where the next key goes; null = none today. */
  next: string | null;
  /** "Every day" difficulties never played today: what a key deals there
   *  is not known yet, so no left-over key is spent until it is. */
  unsure: string[];
  /** Play again within this long and no key time is lost: the keys held
   *  after this Play fill up to the cap by then (they fill only below it).
   *  0 = held at the cap, no key is filling; null = the cap is not read. */
  playWithinMs: number | null;
};

/** Keys a difficulty still needs for its top chest: 0 when it is won, 1 to
 *  learn what a key deals when it was never played. */
export function keysToTop(day: ClanBossDay, difficulty: string): number {
  const top = day.topChest[difficulty];
  if (top == null) return 0;
  const left = top - (day.damage[difficulty] ?? 0);
  if (left <= 0) return 0;
  const per = day.perKey[difficulty];
  return per != null && per > 0 ? Math.ceil(left / per) : 1;
}

/**
 * THE CLAN BOSS KEY PLAN (CB-1, CB-2): every key of the day — held now, or
 * coming before the reset — in time order, with the difficulty it goes to.
 * The "finish" list takes keys first, in its order, each difficulty as many
 * as its top chest still needs; one that cannot be finished with the keys
 * left gets none. Keys do not end with the day, so the "every day" list
 * also has the next day's first claim: the keys held
 * at the reset — at most the cap, a key coming while it is full is lost —
 * are kept for it, to be played the moment the boss is back. Only a key
 * beyond that is spare and goes down the spare list, each difficulty until
 * its top chest. A key nobody needs is kept.
 */
export function planClanBossKeys(
  step: Pick<ClanBossStep, "finish" | "spare">,
  day: ClanBossDay,
): ClanBossPlan {
  const times: number[] = Array.from({ length: Math.max(0, day.keys) }, () => day.nowMs);
  if (day.nextKeyMs != null && day.keyEveryMs > 0)
    for (let at = Math.max(day.nextKeyMs, day.nowMs); at < day.resetMs; at += day.keyEveryMs)
      times.push(at);
  const targets: { difficulty: string; why: "finish" | "spare" }[] = [];
  const won: string[] = [];
  const cannot: string[] = [];
  const unsure: string[] = [];
  let left = times.length;
  for (const d of step.finish) {
    if (day.topChest[d] == null) continue;
    const need = keysToTop(day, d);
    if (need > 0 && !(day.perKey[d] != null && day.perKey[d] > 0)) unsure.push(d);
    if (need === 0) won.push(d);
    else if (need > left) cannot.push(d);
    else {
      for (let i = 0; i < need; i++) targets.push({ difficulty: d, why: "finish" });
      left -= need;
    }
  }
  // The next day's "every day" keys, each difficulty from nothing dealt:
  // what a key dealt there today says how many, one when never played.
  const fresh: ClanBossDay = { ...day, damage: {} };
  const tomorrow = step.finish.flatMap((d) => Array<string>(keysToTop(fresh, d)).fill(d));
  const reserve = Math.min(left, tomorrow.length, day.keyCap ?? tomorrow.length);
  left -= reserve;
  for (const d of step.spare) {
    // A left-over key is only one once every "every day" need is known.
    if (left <= 0 || unsure.length) break;
    const need = Math.min(left, keysToTop(day, d));
    for (let i = 0; i < need; i++) targets.push({ difficulty: d, why: "spare" });
    left -= need;
  }
  // The held keys are the day's last ones: the earlier ones are played,
  // and a key coming later refills what they left.
  const firstHeld = times.length - reserve;
  const uses = times.map((atMs, i): KeyUse => {
    const to = targets[i];
    if (to) return { atMs, ...to };
    if (i >= firstHeld)
      return { atMs, difficulty: null, why: "reserve", reserveFor: tomorrow[i - firstHeld] };
    return { atMs, difficulty: null, why: "kept" };
  });
  const spentNow = uses.filter((u) => u.atMs <= day.nowMs && u.difficulty != null).length;
  const heldAfter = Math.max(0, day.keys - spentNow);
  return {
    uses,
    won,
    cannot,
    unsure,
    next: day.keys > 0 ? (uses[0]?.difficulty ?? null) : null,
    playWithinMs: fullInMs(day, heldAfter),
  };
}

/** How long until `held` keys fill up to the cap again — keys fill only
 *  below it, so at the cap it is 0 and the time goes unused. Null = the cap
 *  is not read. */
function fullInMs(day: ClanBossDay, held: number): number | null {
  if (day.keyCap == null) return null;
  if (held >= day.keyCap) return 0;
  const first = Math.max(0, (day.nextKeyMs ?? day.nowMs + day.keyEveryMs) - day.nowMs);
  return first + (day.keyCap - held - 1) * day.keyEveryMs;
}

/** The next time the clock reads `hourUtc`:00 UTC after `nowMs`. */
export function nextUtcHour(nowMs: number, hourUtc: number): number {
  const at = dayStartMs(nowMs) + hourUtc * HOUR_MS;
  return at > nowMs ? at : at + DAY_MS;
}

/** The Clan Boss key plan's inputs from what the game says (`api.keyLegState`).
 *  The key count is fractional: the part after the point is the next key
 *  filling up, one period per key, and it fills only below the cap (SSOT
 *  `keyLegs.clanBoss`). So the next key comes when that part reaches one;
 *  at the cap, a whole period after the first key is played.
 *  `health` is each tier's health by the boss's tier id (the stage corpus);
 *  `quick` answers the difficulties quick battle is open for. */
export function clanBossDayOf(
  cb: NonNullable<KeyState["clanBoss"]>,
  nowMs: number,
  health: readonly { id: string; health: number | null }[],
): { day: ClanBossDay; quick: Set<string> } {
  const keyOf = (id: string) => clanBossDifficultyKey(LEG_BOSS, id);
  const damage = byDifficulty(cb.damage);
  const spent = byDifficulty(cb.spent);
  const topChest: Record<string, number> = {};
  for (const tier of health) {
    const k = keyOf(tier.id);
    if (k && tier.health) topChest[k] = (tier.health * cb.topPercent) / 100;
  }
  const perKey: Record<string, number> = {};
  for (const [k, n] of Object.entries(spent)) if (n > 0) perKey[k] = (damage[k] ?? 0) / n;
  const order = health.map((x) => keyOf(x.id));
  const quickTo = cb.quickMax ? order.indexOf(keyOf(cb.quickMax)) : -1;
  const keyEveryMs = cb.keyHours * HOUR_MS;
  const keys = Math.floor(cb.keys);
  const filling = keys < cb.maxKeys ? cb.keys - keys : 0;
  return {
    day: {
      nowMs,
      keys,
      nextKeyMs: nowMs + Math.round((1 - filling) * keyEveryMs),
      keyEveryMs,
      keyCap: cb.maxKeys,
      resetMs: nextUtcHour(nowMs, cb.refreshHourUtc),
      damage,
      topChest,
      perKey,
    },
    quick: new Set(order.slice(0, quickTo + 1).flatMap((k) => k ?? [])),
  };
}

/** Keys spent today on one difficulty (a key), as the game counts them.
 *  The leg waits for this to rise after a battle before it plans again: the
 *  game records a battle's damage a moment after the battle ends, and a plan
 *  made from the read before that sees the difficulty unplayed and spends
 *  another key on it. */
export function clanBossSpentOn(cb: NonNullable<KeyState["clanBoss"]>, difficulty: string): number {
  return byDifficulty(cb.spent)[difficulty] ?? 0;
}

/** A per-tier-id count summed by difficulty key; an id with no key falls away. */
function byDifficulty(rec: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(rec)) {
    const k = clanBossDifficultyKey(LEG_BOSS, id);
    if (k) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

// ─── Faction Wars: today's crypts ───────────────────────────────────────

/** What the Faction Wars plan reads: the crypts open today, the keys of
 *  each, and the highest stage won per crypt and ladder. */
export type FactionDay = {
  open: ReadonlySet<string>;
  keys: Record<string, number>;
  /** region → difficulty → highest stage won (0 = none). */
  best: Record<string, Record<string, number>>;
  /** Hard is played only once every Normal crypt is done. */
  hardOpen: boolean;
};

/** One crypt to play today. */
export type CryptPlay = {
  region: string;
  difficulty: string;
  /** The stage most keys go to. */
  stage: number;
  /** The stage tried once first (the one above the highest won); null = none. */
  push: number | null;
  keys: number;
  /** Null = the team the game keeps on the crypt's picker. */
  teamId: number | null;
  how: LegHow;
  /** The crypt's own "Use pre-play"; null = off. */
  prePlay: PrePlay;
};

/** Why a ticked crypt is not played today. */
export type CryptSkip = {
  region: string;
  why: "closed" | "noKeys" | "noStage" | "hardLocked";
};

/** The crypts a Faction Wars leg plays today, in its rows' order (FW-1,
 *  FW-2). `stages` = how many stages a ladder has. */
export function planFactionWars(
  step: Pick<FactionWarsStep, "rows" | "push">,
  day: FactionDay,
  stages: (region: string, difficulty: string) => number,
): { play: CryptPlay[]; skip: CryptSkip[] } {
  const play: CryptPlay[] = [];
  const skip: CryptSkip[] = [];
  for (const row of step.rows) {
    if (!row.on) continue;
    const no = (why: CryptSkip["why"]) => skip.push({ region: row.region, why });
    if (!day.open.has(row.region)) no("closed");
    else if (row.difficulty === FW_HARD && !day.hardOpen) no("hardLocked");
    else if ((day.keys[row.region] ?? 0) <= 0) no("noKeys");
    else {
      const best = day.best[row.region]?.[row.difficulty] ?? 0;
      const top = stages(row.region, row.difficulty);
      const stage = row.stage ?? best;
      if (stage < 1 || stage > top) {
        no("noStage");
        continue;
      }
      const next = best + 1;
      play.push({
        region: row.region,
        difficulty: row.difficulty,
        stage,
        push: step.push && row.stage == null && next <= top ? next : null,
        keys: day.keys[row.region] ?? 0,
        teamId: row.teamId,
        how: row.how,
        prePlay: row.prePlay,
      });
    }
  }
  return { play, skip };
}

// ─── Iron Twins: today's affinity ───────────────────────────────────────

/** The Iron Twins keeps (corpus region keys), in the game's order. */
const TWINS_REGIONS: readonly string[] = Object.keys(gameSurface.keyLegs.ironTwins.doors);
export const twinsRegions = (): readonly string[] => TWINS_REGIONS;

/** The game's price of the day's key refill, in gems. */
export const TWINS_REFILL_GEMS: number = gameSurface.keyLegs.ironTwins.refillGems;

/** The Fortress Keys held, from the account's resources (`api.resourceSnapshot`):
 *  the one number a keep's battle loop needs, without the whole key state. */
export const twinsKeysOf = (res: Record<string, number>): number =>
  res[gameSurface.keyLegs.ironTwins.keys] ?? 0;

/** A keep's one ladder key (the corpus keys its 15 stages by); null for a
 *  region the corpus does not know (never another place's ladder). */
export const twinsLadder = (region: string): string | null =>
  Object.keys(REGION_BY_KEY.get(region)?.difficulties ?? {})[0] ?? null;

/** The number of stages of a keep's ladder; 0 for an unknown keep, which
 *  the plan then skips as having no stage. */
export const twinsStages = (region: string): number => {
  const ladder = twinsLadder(region);
  return ladder ? ladderStages(region, ladder) : 0;
};

/** A keep as a fight: the place its teams are drawn from; null for a region
 *  the corpus cannot place (never another place's teams). */
export const twinsFight = (region: string): FightPlace | null => {
  const ladder = twinsLadder(region);
  return ladder ? placeOfPick({ region, difficulty: ladder, stage: 1, stageId: null }) : null;
};

/** Whether a keep's next battle is a Super Raid with `keys` held: only
 *  when they pay its price (SSOT `price.superRaidFactor` keys). A key left
 *  over plays at x1, so the keys reach 0 and the day's refill can be bought
 *  — at x2 a last key could never be spent (a Play refused it). */
export const twinsSuperRaid = (keys: number): boolean => keys >= gameSurface.price.superRaidFactor;

/** The game day `ms` falls on, Sunday 0 .. Saturday 6 as the game numbers
 *  it (the game day is UTC: the keys come back at 00:00 UTC). */
export const utcWeekday = (ms: number): number => new Date(ms).getUTCDay();

/** What the Iron Twins plan reads. */
export type TwinsDay = {
  keys: number;
  /** The keeps open today. */
  open: ReadonlySet<string>;
  /** region → highest stage won (0 = none). */
  best: Record<string, number>;
};

/** The plan's inputs from what the game says, on the UTC day of `nowMs`. */
export function twinsDayOf(it: NonNullable<KeyState["ironTwins"]>, nowMs: number): TwinsDay {
  const today = utcWeekday(nowMs);
  return {
    keys: it.keys,
    open: new Set(
      Object.entries(it.openDays)
        .filter(([, days]) => days.includes(today))
        .map(([r]) => r),
    ),
    best: it.best,
  };
}

/** An affinity the leg has no row for yet: on, the highest stage won, the
 *  game's own team on the picker, no gems. */
export const freshTwinsRow = (region: string): TwinsRow => ({
  region,
  on: true,
  stage: null,
  teamId: null,
  how: "auto",
  prePlay: "off",
  refill: false,
});

/** One keep to play today. */
export type TwinsPlay = {
  region: string;
  /** The stage the keys go to. */
  stage: number;
  /** The stage tried once first (the one above the highest won); null = none. */
  push: number | null;
  /** Null = the team the game keeps on the picker. */
  teamId: number | null;
  how: LegHow;
  /** The keep's own "Use pre-play"; null = off. */
  prePlay: PrePlay;
  refill: boolean;
};

/** Why a ticked keep is not played today. */
export type TwinsSkip = { region: string; why: "closed" | "noStage" };

/** The keeps an Iron Twins leg plays today, in its rows' order. Keys are
 *  not asked here: the runner reads them before each battle, and a keep
 *  with none left may still buy the day's refill. */
export function planIronTwins(
  step: Pick<IronTwinsStep, "rows" | "push">,
  day: Pick<TwinsDay, "open" | "best">,
  stages: (region: string) => number,
): { play: TwinsPlay[]; skip: TwinsSkip[] } {
  const play: TwinsPlay[] = [];
  const skip: TwinsSkip[] = [];
  for (const row of step.rows) {
    if (!row.on) continue;
    const no = (why: TwinsSkip["why"]) => skip.push({ region: row.region, why });
    if (!day.open.has(row.region)) no("closed");
    else {
      const best = day.best[row.region] ?? 0;
      const top = stages(row.region);
      const next = best + 1;
      const push = step.push && row.stage == null && next <= top ? next : null;
      const stage = row.stage ?? best;
      // Nothing won and nothing to push: there is no stage to farm.
      if ((stage < 1 && push == null) || stage > top) {
        no("noStage");
        continue;
      }
      play.push({
        region: row.region,
        // Nothing won yet: the pushed stage is the one to farm.
        stage: stage < 1 ? next : stage,
        push: stage < 1 ? null : push,
        teamId: row.teamId,
        how: row.how,
        prePlay: row.prePlay,
        refill: row.refill,
      });
    }
  }
  return { play, skip };
}

// ─── Doom Tower: where the keys go ──────────────────────────────────────

/** What the Doom Tower plan reads: the highest floor won per difficulty. */
export type TowerDay = {
  gold: number;
  silver: number;
  /** difficulty → highest floor won (0 = none). */
  floor: Record<string, number>;
  /** Difficulties the account can climb. */
  open: ReadonlySet<string>;
};

/** The Doom Tower's rotations (corpus region keys), in the corpus's order. */
export function towerRotations(): string[] {
  return [...REGION_BY_KEY.values()]
    .filter((r) => stageShape(r.area) === "tower")
    .map((r) => r.key);
}

/** One boss floor of a tower rotation and the boss on it. */
export type BossFloor = { difficulty: string; floor: number; typeId: number };

/** Every boss floor of a rotation with its boss — the FIRST champion of the
 *  stage's last wave (a Frost Spider floor puts her spiderlings after her,
 *  at her level on floor 120, so level does not tell them apart). Hard
 *  first, each difficulty bottom to top. */
export function towerBossFloors(region: string, book: StageBook): BossFloor[] {
  const r = REGION_BY_KEY.get(region);
  if (!r) return [];
  return HARD_FIRST.flatMap((difficulty) => {
    const l = r.difficulties[difficulty];
    return (l?.boss ?? []).flatMap((floor) => {
      const id = l!.ids[floor - 1];
      const wave = decodeStageChampions(id == null ? undefined : book[String(id)]);
      const last = Math.max(0, ...wave.map((e) => e.round));
      const boss = wave.find((e) => e.round === last);
      return boss ? [{ difficulty, floor, typeId: boss.heroTypeId }] : [];
    });
  });
}

/** A rotation's bosses, each once, in the order the tower meets them. */
export function towerBosses(floors: readonly BossFloor[]): number[] {
  return [...new Set(floors.map((f) => f.typeId))];
}

/** The floor the silver keys farm: `pick`'s boss (or any, for "highest") on
 *  its highest floor already won, Hard first, among the floors `hasTeam`
 *  has a team for; null when there is none. A picked boss not won yet in
 *  this rotation farms as "highest": the day's keys
 *  are spent, not held. `won` = the highest floor won per difficulty. */
export function farmFloor(
  floors: readonly BossFloor[],
  won: Record<string, number>,
  pick: FarmPick,
  hasTeam: (f: BossFloor) => boolean,
): BossFloor | null {
  const rank = (d: string) => {
    const i = HARD_FIRST.indexOf(d);
    return i < 0 ? HARD_FIRST.length : i;
  };
  const open = floors
    .filter((f) => f.floor <= (won[f.difficulty] ?? 0))
    .filter(hasTeam)
    .sort((a, b) => rank(a.difficulty) - rank(b.difficulty) || b.floor - a.floor);
  return open.find((f) => f.typeId === pick) ?? open[0] ?? null;
}

/** The next floor a Doom Tower leg climbs, with which difficulty; null when
 *  every ticked difficulty is climbed to the top or none is open. */
export function nextTowerFloor(
  step: Pick<DoomTowerStep, "difficulties">,
  day: TowerDay,
  floors: number,
): { difficulty: string; floor: number } | null {
  for (const d of step.difficulties) {
    if (!day.open.has(d)) continue;
    const next = (day.floor[d] ?? 0) + 1;
    if (next <= floors) return { difficulty: d, floor: next };
  }
  return null;
}

// ─── Cursed City: the next stage ────────────────────────────────────────

/** One stage of a city map: its district (corpus region), number and the
 *  stages it opens onto. */
export type CityNode = { id: number; region: string; stage: number; links: number[] };

/** The city's districts, in the corpus's order (Cobblemarket first). */
export function cityDistricts(): string[] {
  return [...REGION_BY_KEY.values()]
    .filter((r) => r.area === CC_AREA && r.key !== CC_BOSS_REGION)
    .map((r) => r.key);
}

/** Every stage of one difficulty's map, districts in order; the first is
 *  where a rotation starts. */
export function cityMap(difficulty: string): CityNode[] {
  return cityDistricts().flatMap((region) => {
    const l = REGION_BY_KEY.get(region)?.difficulties[difficulty];
    return (l?.ids ?? []).map((id, i) => ({
      id,
      region,
      stage: i + 1,
      links: l?.links?.[i] ?? [],
    }));
  });
}

/** Amius's stage id on a difficulty; null when the corpus has none. */
export function cityBossId(difficulty: string): number | null {
  return REGION_BY_KEY.get(CC_BOSS_REGION)?.difficulties[difficulty]?.ids[0] ?? null;
}

/** The team's total awakening a stage asks (an Awakened stage); 0 = none. */
export function cityAwaken(region: string, difficulty: string, stage: number): number {
  return REGION_BY_KEY.get(region)?.difficulties[difficulty]?.awaken?.[String(stage)] ?? 0;
}

/** What the city plan reads. */
export type CityDay = {
  /** Stages won this rotation (either difficulty). */
  passed: ReadonlySet<number>;
  /** The stages holding Amius's keys on this difficulty. */
  keyStages: readonly number[];
  keysRequired: number;
};

/** The stage to play next, and what it is for. */
export type CityPick = {
  stageId: number;
  region: string;
  stage: number;
  why: "key" | "boss" | "fill";
};

/**
 * THE CITY PLAN. Amius "first": while he lacks keys,
 * the first stage on the path with the fewest stages to the nearest key
 * stage not won; with the keys, Amius; then every stage left in `order` —
 * "hardest" the highest district and its top stage first, "easiest" the
 * other way round — a stage not open yet reached by its own shortest path.
 * Amius "last": every stage left in `order` first, Amius once none is.
 * A stage is open when it is not won and links to a won one (the
 * rotation's first stage always is). `skip` = stages given up this run:
 * never played, never passed through. Null = nothing left.
 */
export function nextCityStage(
  difficulty: string,
  day: CityDay,
  skip: ReadonlySet<number>,
  how: Pick<CursedCityStep, "order" | "amius"> = { order: "hardest", amius: "first" },
): CityPick | null {
  const nodes = cityMap(difficulty);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const playable = (n: CityNode) => !day.passed.has(n.id) && !skip.has(n.id);
  // Breadth first from the open stages: `via` = the open stage a stage is
  // reached through, so its first battle; `dist` = the battles to it.
  const via = new Map<number, number>();
  const dist = new Map<number, number>();
  const queue = nodes.filter(
    (n, i) => playable(n) && (i === 0 || n.links.some((l) => day.passed.has(l))),
  );
  for (const n of queue) {
    via.set(n.id, n.id);
    dist.set(n.id, 1);
  }
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    for (const l of at.links) {
      const next = byId.get(l);
      if (!next || via.has(l) || !playable(next)) continue;
      via.set(l, via.get(at.id)!);
      dist.set(l, dist.get(at.id)! + 1);
      queue.push(next);
    }
  }
  const pick = (target: number, why: CityPick["why"]): CityPick => {
    const n = byId.get(via.get(target)!)!;
    return { stageId: n.id, region: n.region, stage: n.stage, why };
  };
  const boss = cityBossId(difficulty);
  const bossLeft = boss != null && !day.passed.has(boss);
  const held = day.keyStages.filter((id) => day.passed.has(id)).length;
  const toKey = (): CityPick | null => {
    if (!bossLeft || held >= day.keysRequired) return null;
    const key = day.keyStages
      .filter((id) => via.has(id))
      .sort((a, b) => dist.get(a)! - dist.get(b)!)[0];
    return key == null ? null : pick(key, "key");
  };
  const toBoss = (): CityPick | null =>
    bossLeft && held >= day.keysRequired && !skip.has(boss)
      ? { stageId: boss, region: CC_BOSS_REGION, stage: 1, why: "boss" }
      : null;
  const toFill = (): CityPick | null => {
    const districts = cityDistricts();
    const sign = how.order === "easiest" ? -1 : 1;
    const fill = nodes
      .filter((n) => via.has(n.id))
      .sort(
        (a, b) =>
          sign * (districts.indexOf(b.region) - districts.indexOf(a.region) || b.stage - a.stage),
      )[0];
    return fill ? pick(fill.id, "fill") : null;
  };
  return how.amius === "last"
    ? (toFill() ?? toKey() ?? toBoss())
    : (toKey() ?? toBoss() ?? toFill());
}

/** A routine leg's name for the kind of a key leg (its title). */
const KEY_LEG_TITLE: Record<KeyLegKind, I18nKey> = {
  clanBoss: "keyLeg.clanBoss",
  factionWars: "keyLeg.factionWars",
  doomTower: "keyLeg.doomTower",
  cursedCity: "keyLeg.cursedCity",
  grimForest: "keyLeg.grimForest",
  liveArena: "keyLeg.liveArena",
  ironTwins: "keyLeg.ironTwins",
};
export function keyLegTitle(t: TranslateFn, k: KeyLegKind): string {
  return t(KEY_LEG_TITLE[k]);
}
/** The same place in up to three letters, for a chip whose hover names it. */
const KEY_LEG_SHORT: Record<KeyLegKind, I18nKey> = {
  clanBoss: "keyLeg.clanBossShort",
  factionWars: "keyLeg.factionWarsShort",
  doomTower: "keyLeg.doomTowerShort",
  cursedCity: "keyLeg.cursedCityShort",
  grimForest: "keyLeg.grimForestShort",
  liveArena: "keyLeg.liveArenaShort",
  ironTwins: "keyLeg.ironTwinsShort",
};
export function keyLegShort(t: TranslateFn, k: KeyLegKind): string {
  return t(KEY_LEG_SHORT[k]);
}
/** The fewest battles against a champion, weighed (`weightOf`), before the
 *  arena log's verdict on her counts toward a Live Arena ban. */
export const BAN_AFTER = 3;

/** A Live Arena leg's ban order (type ids): its own list, then every enemy
 *  champion the arena log has met often enough, the one that beat us most
 *  first (losses + 1 over battles + 2, so a few battles weigh little).
 *  Each battle counts by its weight (`weightOf`, Settings › Arena): an old
 *  loss fades, one from before the meta change counts its share.
 *  Champions left out of the chances (`leftOut`) are not ranked. */
export function liveBanOrder(
  bans: readonly number[],
  battles: readonly { atMs: number; enemyTeams: number[][]; won: boolean | null }[],
  leftOut: readonly number[] = [],
  h: LearnFrom = LEARN_ALL,
): number[] {
  const met = new Map<number, { n: number; lost: number }>();
  for (const b of battles) {
    const wt = weightOf(b.atMs, h);
    if (b.won == null || wt <= 0) continue;
    for (const ty of new Set(b.enemyTeams.flat())) {
      const m = met.get(ty) ?? { n: 0, lost: 0 };
      m.n += wt;
      if (!b.won) m.lost += wt;
      met.set(ty, m);
    }
  }
  const threat = (m: { n: number; lost: number }) => (m.lost + 1) / (m.n + 2);
  const ranked = [...met]
    .filter(([ty, m]) => m.n >= BAN_AFTER && !leftOut.includes(ty) && !bans.includes(ty))
    .sort((a, b) => threat(b[1]) - threat(a[1]))
    .map(([ty]) => ty);
  return [...bans, ...ranked];
}

/** The area key Live Arena fights in (SSOT `areas.areaGates`). */
const LIVE_AREA = areaOfGate("liveArena");

/** The clauses of a leader aura that work in Live Arena: unscoped, or scoped
 *  to an area Live Arena answers to. A Dungeon or Faction Wars aura does
 *  nothing there, however large. */
export function liveAuraClauses(clauses: readonly AuraClause[]): AuraClause[] {
  return clauses.filter((c) => auraAreaWorks(c.area, LIVE_AREA));
}

/** How a Live Arena aura ranks: a speed aura above any other, the larger
 *  speed first; then any other aura; then none. */
function liveAuraRank(clauses: readonly AuraClause[]): [number, number] {
  const spd = clauses.filter((c) => c.axis === SPD_AXIS).map((c) => c.amount);
  return spd.length ? [2, Math.max(...spd)] : [clauses.length ? 1 : 0, 0];
}

/** Whether aura `a` is plainly stronger in Live Arena than aura `b` (both
 *  already `liveAuraClauses`): a larger amount of the same stat for the same
 *  allies. Two different stats are never weighed against each other — a
 *  speed aura after a RES aura is a choice, not a mistake. */
export function liveAuraBeats(a: readonly AuraClause[], b: readonly AuraClause[]): boolean {
  const alike = (x: AuraClause, y: AuraClause) =>
    x.axis === y.axis &&
    x.absolute === y.absolute &&
    x.element === y.element &&
    x.faction === y.faction;
  return (
    a.some((x) => b.some((y) => alike(x, y) && x.amount > y.amount)) &&
    !b.some((y) => a.some((x) => alike(x, y) && y.amount > x.amount))
  );
}

/** A Live Arena leg's leader order (hero ids): the team's leader order (its
 *  members) first, in its order; then, when the team names none, its first
 *  champion if their aura works there; then the pool's champions whose aura
 *  works there, a speed aura before the rest and the larger speed first, else
 *  in pool order. A champion with no aura that works there leads only when
 *  named. `aura` is a champion's aura clauses, read from their OWN type id:
 *  an aura can come with an ascension, so the base form may have none. What
 *  does not work in Live Arena is set aside here. */
export function liveLeaderOrder(
  pool: readonly number[],
  leaders: readonly number[],
  aura: (heroId: number) => readonly AuraClause[],
): number[] {
  const rank = (h: number) => liveAuraRank(liveAuraClauses(aura(h)));
  const named = leaders.filter((h) => pool.includes(h));
  const first = pool[0];
  const firstLeads = !leaders.length && first != null && rank(first)[0] > 0 ? [first] : [];
  const ranked = pool
    .map((h, i) => ({ h, i, r: rank(h) }))
    .filter((x) => x.r[0] > 0)
    .sort((a, b) => b.r[0] - a.r[0] || b.r[1] - a.r[1] || a.i - b.i)
    .map((x) => x.h);
  return [...new Set([...named, ...firstLeads, ...ranked])];
}

export type GearTeam = { id: string; team: Team };

/** The team of ours whose saved gear each of these saved teams wears in one
 *  Tag Team battle: one of each row's `rowTeams`, chosen so no saved piece
 *  is needed twice — the first such choice in the Teams list's order. A row
 *  no team of ours fields wears what it has on (null in its place). null:
 *  no choice leaves every piece to one team. */
export function gearTeamsFor(
  teams: AppTeams | null | undefined,
  saved: ReadonlyMap<number, SavedTeam>,
  ids: readonly number[],
): (GearTeam | null)[] | null {
  const choices = ids.map((id) => {
    const s = saved.get(id);
    const all = s ? rowTeams(teams, s) : [];
    return all.length
      ? all.map((m) => ({ m: m as GearTeam | null, pieces: teamSavedPieces(m.team) }))
      : [{ m: null, pieces: new Set<number>() }];
  });
  const from = (i: number, used: ReadonlySet<number>): (GearTeam | null)[] | null => {
    if (i === ids.length) return [];
    for (const c of choices[i]!) {
      if ([...c.pieces].some((p) => used.has(p))) continue;
      const rest = from(i + 1, new Set([...used, ...c.pieces]));
      if (rest) return [c.m, ...rest];
    }
    return null;
  };
  return from(0, new Set());
}

export function gearClash(teams: AppTeams | null | undefined, saved: readonly SavedTeam[]): Clash {
  const byId = new Map(saved.map((s) => [s.id, s]));
  // By the set in its order: the copy found depends on who comes first.
  const seen = new Map<string, (GearTeam | null)[] | null>();
  const fit = (ids: readonly number[]) => {
    const key = ids.join(",");
    if (!seen.has(key)) seen.set(key, gearTeamsFor(teams, byId, ids));
    return seen.get(key)!;
  };
  return Object.assign((ids: readonly number[]) => fit(ids) == null, {
    worn: (ids: readonly number[]) => fit(ids)?.map((m) => m?.id ?? null) ?? null,
  });
}
