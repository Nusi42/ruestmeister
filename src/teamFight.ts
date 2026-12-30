// A TEAM as the fight sees it. Teams (src/optimizer/model.ts) hold members by
// owned copy plus a battle half; the plan board, the rules board, the runner
// and the Battle page were written against a `FieldedTeam` — the battle half with
// the members resolved to champions by kind. This module is the one bridge:
// a stored team becomes a FieldedTeam here, and a FieldedTeam patch becomes a
// team patch here.
// It also carries a team's PORTABLE form — what travels to another account or
// another person (Save to a file… / Import a team…).

import { api, PIECE_GONE, equipStepFailed, type EquipOutcome, type HeroRow } from "./api";
import { translateNow, type TranslateFn } from "./i18n";
import { corpusRegionOfPlace, placeIsPvp, samePlace } from "./fightPlace";
import { skillSlotTwin } from "./kits";
import {
  fieldSize,
  newTeamBattle,
  normalizeTeamBattle,
  sameChamp,
  champKey,
  mapOurChamps,
  type ChampRef,
  type FieldedTeam,
  type FightPlace,
  type PoolChamp,
  type FieldSlot,
  type PlansDoc,
  type TeamBattle,
} from "./plans";
import {
  NO_SET,
  applySlice,
  decodeTeamPlan,
  withRelationMates,
  defaultSettings,
  defaultTeamPlan,
  newTeam,
  newTeamMember,
  tabSliceOf,
  orderedTeamIds,
  decodePortableChamp,
  portableChamp,
  rosterRowOf,
  type PortableChamp,
  completedSetPieces,
  teamMemberName,
  teamNoteField,
  withTeamMembers,
  isAbsentId,
  scoresWornRelic,
  stonesCrafted,
  type ChampionContextConfig,
  type OptimizerSettings,
  type SharedEnemy,
  type SharedPool,
  type Team,
  type TeamMemberPlan,
  type TeamPlan,
  type Teams,
  type UiChampion,
} from "./optimizer/model";

export type HeroOf = (typeId: number) => HeroRow | undefined;

function slotOf(c: UiChampion, heroOf: HeroOf): FieldSlot {
  return {
    type_id: c.typeId,
    name: rosterRowOf(c, heroOf).name ?? translateNow("champion.unnamed", { id: c.typeId }),
    hero_id: c.id,
  };
}

/** The id the Battle screen's "team in the game" runs under — the squad the
 *  game's own picker holds, which is nobody's stored team. A fight tagged
 *  with it names no team afterwards, which is the truth: whoever stood on
 *  the picker then is not a thing the app keeps. */
export const GAME_TEAM_ID = "game";

/** The game's own picked squad as a FieldedTeam, so the Battle screen can play
 *  it as-is (a farm team that lives only in the game).
 *  `name` is the caller's catalog phrase; the way it plays is the run's. */
export function fieldGameSquad(
  champs: readonly UiChampion[],
  place: FightPlace,
  name: string,
  heroOf: HeroOf,
): FieldedTeam {
  const { place: _nowhere, ...battle } = newTeamBattle();
  return {
    ...battle,
    place,
    id: GAME_TEAM_ID,
    name,
    slots: champs.map((c) => slotOf(c, heroOf)),
    bench: [],
    absent: [],
  };
}

/** WHO LEADS a team: the first of its order still on the account — the id a
 *  run hands the game first, and the engine's leader is that slot (live,
 *  battle-engine.md). Null for a team with nobody left. The Team
 *  tab's "leads" mark and the Optimizer's leader-aura fill read this one. */
export function teamLeader<C extends { id: number }>(
  team: Pick<Team, "order">,
  champById: Map<number, C>,
): C | null {
  const at = leaderAt(team.order, Infinity, (heroId) => champById.has(heroId));
  return at < 0 ? null : (champById.get(team.order[at]) ?? null);
}

/** The leader's PLACE among `members` (in field order): the first of the
 *  first `fieldN` still on the account (`present`), -1 when none is. The one
 *  spelling of the rule — the Teams page's tile and the Optimizer's team bar
 *  mark this place, `teamLeader` reads it over the whole order. */
export function leaderAt<M>(
  members: readonly M[],
  fieldN: number,
  present: (m: M) => boolean,
): number {
  return members.findIndex((m, i) => i < fieldN && present(m));
}

/** The team's fight view — every team has one; a team that fights nowhere
 *  plays on the game's open picker with all of it as its Pool. Members no
 *  longer on the account are left out — the fight cannot field them; the
 *  Gear tab still lists them. */
export function fieldTeam(
  id: string,
  team: Team,
  champById: Map<number, UiChampion>,
  heroOf: HeroOf,
  t: TranslateFn,
): FieldedTeam | null {
  const place = team.battle.place;
  // Every team has a plan and a battle goal; a team that
  // plays nowhere plans for a field of five, and Play has nothing to open.
  const members = team.order.flatMap((heroId) => {
    const c = champById.get(heroId);
    return c ? [slotOf(c, heroOf)] : [];
  });
  const n = fieldSize(place);
  return {
    ...team.battle,
    place,
    id,
    name: team.name,
    slots: members.slice(0, n),
    bench: members.slice(n),
    absent: team.order.flatMap((heroId) => {
      const gone = champById.has(heroId) ? undefined : team.absent[String(heroId)];
      return gone
        ? [{ type_id: gone.typeId, name: teamMemberName(team, heroId, undefined, heroOf, t) }]
        : [];
    }),
  };
}

/** Where a moved member lands: ON a slot, in the GAP before a slot
 *  (`index` = the member it lands in front of; `order.length` = the end), or
 *  on the pool. */
export type MemberDrop =
  { zone: "slot"; index: number } | { zone: "gap"; index: number } | { zone: "pool" };

/**
 * A member moved in the team — the ONE function that re-orders `team.order`,
 * whatever asks (the Team tab's drag, its menu and keys, an agent tool).
 * `order` is the team's whole membership in field order; the first `fieldN`
 * fight, and the first of those leads. Onto an occupied slot = swap; onto an
 * empty slot = to the end of the field; into a gap = INSERT there, the others
 * shifting to make room (the gaps either side of the member itself change
 * nothing); onto the pool = off the field, and the pool's first member steps
 * up (so it needs a pool to swap with — a team of exactly a field's worth has
 * nobody to bench behind). A pool member dropped on the pool's open space
 * goes to its end: that space lies past the last tile.
 */
export function moveMember(
  order: readonly number[],
  fieldN: number,
  from: number,
  drop: MemberDrop,
): number[] {
  const next = [...order];
  if (from < 0 || from >= next.length) return next;
  if (drop.zone === "slot") {
    if (drop.index === from) return next;
    if (drop.index < next.length) {
      [next[from], next[drop.index]] = [next[drop.index], next[from]];
      return next;
    }
    const [moved] = next.splice(from, 1);
    next.push(moved);
    return next;
  }
  if (drop.zone === "gap") {
    const at = Math.max(0, Math.min(drop.index, next.length));
    const [moved] = next.splice(from, 1);
    next.splice(at > from ? at - 1 : at, 0, moved);
    return next;
  }
  if (next.length <= fieldN) return next;
  const [moved] = next.splice(from, 1);
  if (from >= fieldN) next.push(moved);
  else next.splice(fieldN, 0, moved);
  return next;
}

const BATTLE_KEYS = [
  "place",
  "swap_rules",
  "live",
  "plan",
  "battleGoal",
  "named",
  "search",
] as const;

/**
 * THE SKILL TOGGLES FOLLOW THEIR CHAMPIONS (`AheadSearch.skipSkills`, keyed by
 * the slot in the fielded team): where a write moved or removed members, each
 * slot's toggles go to the slot its champion now stands in, and a champion
 * who left takes hers along. Run on every team write (`saveTeamsToStore`), so
 * no surface that reorders a team has to know about them.
 */
export function skipsFollowMembers(was: Teams | null, now: Teams): Teams {
  let out: Teams | null = null;
  for (const [id, team] of Object.entries(now.teams)) {
    const before = was?.teams[id];
    const skip = team.battle.search.skipSkills;
    if (!before || !skip || before.order === team.order) continue;
    const fielded = (t: Team) => t.order.filter((h) => !isAbsentId(h));
    const from = fielded(before);
    const to = fielded(team);
    const moved: Record<string, number[]> = {};
    for (const [slot, ids] of Object.entries(skip)) {
      const at = to.indexOf(from[Number(slot)] ?? NaN);
      if (at >= 0) moved[String(at)] = ids;
    }
    if (JSON.stringify(moved) === JSON.stringify(skip)) continue;
    const { skipSkills: _old, ...search } = team.battle.search;
    const next = Object.keys(moved).length ? { ...search, skipSkills: moved } : search;
    out ??= { ...now, teams: { ...now.teams } };
    out.teams[id] = { ...team, battle: { ...team.battle, search: next } };
  }
  return out ?? now;
}

/**
 * THE PLAN FOLLOWS ITS CHAMPIONS: it names a copy by her place among the
 * team's copies of that champion (`ChampRef.nth`), so where a write moved,
 * replaced or removed members, each place is counted again for the copy it
 * meant. A copy put in another's seat takes her over; one who left leaves
 * "any copy", as a plan carried to another team does (`rebindNodes`). Run on
 * every team write, beside `skipsFollowMembers`.
 *
 * A write that changes the battle too (an undo, an import, an edit on both)
 * already means its own order and stays as it is.
 */
export function plansFollowMembers(
  was: Teams | null,
  now: Teams,
  /** A member's champion, any form (`champKey`); undefined = not known. */
  kindOf: (heroId: number) => string | number | undefined,
): Teams {
  let out: Teams | null = null;
  for (const [id, team] of Object.entries(now.teams)) {
    const before = was?.teams[id];
    if (!before || before.order === team.order) continue;
    const holds = (t: Team) => {
      const { plan, battleGoal, named } = t.battle;
      return JSON.stringify([plan, battleGoal, named]);
    };
    const copiesOf = (order: number[], kind: string | number) =>
      order.filter((h) => !isAbsentId(h) && kindOf(h) === kind);
    const moved = <C extends ChampRef>(c: C): C => {
      if (!c.nth) return c;
      const kind = champKey(c.type_id);
      const she = copiesOf(before.order, kind)[c.nth - 1];
      if (she == null) return c;
      const seat = team.order[before.order.indexOf(she)];
      const heir =
        seat != null && !before.order.includes(seat) && kindOf(seat) === kind ? seat : undefined;
      const copies = copiesOf(team.order, kind);
      const at = copies.indexOf(team.order.includes(she) ? she : (heir ?? NaN));
      if (at === c.nth - 1 && copies.length > 1) return c;
      const { nth: _was, ...any } = c;
      return (at >= 0 && copies.length > 1 ? { ...any, nth: at + 1 } : any) as C;
    };
    const next = mapOurChamps(team.battle, moved);
    if (JSON.stringify([next.plan, next.battleGoal, next.named]) === holds(team)) continue;
    if (holds(before) !== holds(team)) continue;
    out ??= { ...now, teams: { ...now.teams } };
    out.teams[id] = { ...team, battle: { ...team.battle, ...next } };
  }
  return out ?? now;
}

/** The battle half of a team patch — what a plan or rules face changed.
 *  Members are never patched this way (the Team tab writes `order`). */
export function battlePatchOf(patch: Partial<FieldedTeam>): Partial<TeamBattle> {
  const out: Partial<TeamBattle> = {};
  for (const k of BATTLE_KEYS) {
    if (k in patch) (out as Record<string, unknown>)[k] = patch[k];
  }
  return out;
}

/** Every team in its FIELDED form, in rail order — the copy chips' sources. */
export function teamsAsPlansDoc(
  teams: Teams,
  champById: Map<number, UiChampion>,
  heroOf: HeroOf,
  t: TranslateFn,
): PlansDoc {
  return {
    fieldedTeams: orderedTeamIds(teams).flatMap((id) => {
      const team = teams.teams[id];
      const l = team ? fieldTeam(id, team, champById, heroOf, t) : null;
      return l ? [l] : [];
    }),
  };
}

// ------------------------------ whose battle? --------------------------------

/** A team, as a list of past battles asks about it: its id, and the
 *  champions it FIELDS — copy and kind per slot. */
export type FightTeamFilter = {
  id: string;
  squad: readonly { heroId: number | null; typeId: number }[];
};

/**
 * Is this past battle one of THIS team's — fit to preview its plan against?
 *
 * Yes when the app played it AS this team (`teamId`, the runner's own tag),
 * and yes when the SAME CHAMPIONS fought it, in whatever order:
 * a battle played by hand, by another team of the same five, or
 * before the team existed is every bit as good a board for the plan — its
 * casts name champions, and they are all there.
 *
 * "The same" is decided the way every other join of a fight to the roster
 * decides it, exact answer first: the COPY the fight names
 * (`allyHeroIds`), then the exact kind, then any ascension variant of it —
 * so a capture made before copies were recorded, or a champion ascended
 * since, still counts. Three passes rather than one, so a loose match never
 * takes a slot an exact one was about to claim. Everybody must pair off: one
 * champion more or fewer is a different squad.
 */
export function fightIsTeams(
  fight: {
    teamId?: string | null;
    allyTypeIds: readonly number[];
    allyHeroIds?: readonly number[];
  },
  team: FightTeamFilter,
): boolean {
  if (fight.teamId != null && fight.teamId === team.id) return true;
  const allies = fight.allyTypeIds.map((typeId, i) => ({
    typeId,
    heroId: fight.allyHeroIds?.[i] ?? 0,
  }));
  if (allies.length === 0 || allies.length !== team.squad.length) return false;
  let open = [...team.squad];
  let left = allies;
  const rules: ((a: (typeof allies)[number], s: (typeof open)[number]) => boolean)[] = [
    (a, s) => a.heroId > 0 && s.heroId === a.heroId,
    (a, s) => s.typeId === a.typeId,
    (a, s) => sameChamp(s.typeId, a.typeId),
  ];
  for (const rule of rules) {
    const unmatched: typeof allies = [];
    for (const ally of left) {
      const at = open.findIndex((slot) => rule(ally, slot));
      if (at < 0) unmatched.push(ally);
      else open = open.filter((_, i) => i !== at);
    }
    left = unmatched;
  }
  return left.length === 0;
}

/**
 * The SAVED team the game's picker is holding, or null — so a squad picked by
 * hand in the game plays its team's battle plan without anybody having to
 * name the team first ("I have it saved yet forgot to
 * select it").
 *
 * The champions are REQUIRED, the same way [`fightIsTeams`] decides it: one
 * more or fewer is another squad, and a plan names its champions. Among the
 * teams of those champions the one saved for THIS stage wins, then one saved
 * elsewhere in the same region (a Dragon 20 team carried to Dragon 25); a
 * team that fights somewhere else entirely is not offered — its plan was
 * written against another enemy. A clan boss's ROTATIONS are one fight:
 * the Chimera's four Ultra Nightmare stages are four
 * regions in the corpus, yet a team saved on one is the team for all four.
 *
 * THE SAVED GEAR BREAKS A TIE, and only a tie: a team
 * saved for THIS stage beats any team saved elsewhere in the region, whatever
 * either wears. Between two teams of one place, the one whose saved pieces
 * the champions are WEARING right now is the one on the field — it is the
 * team's own saved gear that is asked about, never how good a build is.
 * `gearFit` answers it per team (how many of its saved pieces are worn) and
 * the caller owns it, because a fielded team carries no gear. What is still
 * tied falls to the user's own team order.
 */
export function teamForSquad(
  teams: readonly FieldedTeam[],
  squad: readonly { heroId: number; typeId: number }[],
  place: FightPlace | null,
  gearFit: (teamId: string) => number = () => 0,
): FieldedTeam | null {
  if (place == null || squad.length === 0) return null;
  const fight = {
    allyTypeIds: squad.map((s) => s.typeId),
    allyHeroIds: squad.map((s) => s.heroId),
  };
  const region = corpusRegionOfPlace(place)?.key ?? null;
  let best: FieldedTeam | null = null;
  let bestRank = 0;
  let bestFit = 0;
  for (const team of teams) {
    // The same place — for a clan boss, the same boss and difficulty in any
    // rotation (`samePlace`).
    const rank =
      team.place && samePlace(team.place, place)
        ? 2
        : region != null && corpusRegionOfPlace(team.place)?.key === region
          ? 1
          : 0;
    if (rank === 0) continue;
    const fit = gearFit(team.id);
    if (best != null && (rank < bestRank || (rank === bestRank && fit <= bestFit))) continue;
    const filter = {
      id: team.id,
      squad: team.slots.map((s) => ({ heroId: s.hero_id ?? null, typeId: s.type_id })),
    };
    if (!fightIsTeams(fight, filter)) continue;
    best = team;
    bestRank = rank;
    bestFit = fit;
  }
  return best;
}

// ------------------------------- travelling ---------------------------------

/**
 * A team as it travels — to another account, or to another person.
 *
 * The battle half is portable already, and deliberately so: the plan, the
 * rules and the swap rules name champions by KIND ("Kael"), never by the
 * owned copy, so they mean the same thing on any account. Members travel by
 * kind too; the gear snapshots do not travel at all — a piece id from
 * somebody else's account is meaningless or, worse, silently valid.
 */
export type PortableTeam = {
  name: string;
  color: string;
  battle: TeamBattle;
  /** In field order, by kind — each with the champion as this account has
   *  her (`PortableChamp`; absent on an older file), so the other side can
   *  draw a member it does not own and see what a replacement has to reach. */
  members: (PoolChamp & { champ?: PortableChamp | null })[];
  /** HOW THE TEAM IS GEARED, so the other side can build one like it
   *  — always present on a file this build writes; absent
   *  on an older one, whose team then arrives with no optimizer setup, as
   *  it always did. */
  optimizer?: PortableOptimizer | null;
  /** The Live Arena leader order as member INDEXES in `members` — the file
   *  names nobody's copy, so `battle.live.leaderIds` travels empty and the
   *  importer names its own copies from these. */
  leaderMembers?: number[];
  /** The team's note (`Team.note`), as the user wrote it — absent where the
   *  team has none, and on every file written before notes existed. */
  note?: string;
};

/** One member's optimizer setup as it travels. `member` is her INDEX in
 *  `PortableTeam.members`, never an id: the file names nobody's copy. */
export type PortableMemberSetup = {
  member: number;
  settings: OptimizerSettings;
  linkedAura: boolean;
  linkedEnemy: boolean;
  linkedPool: boolean;
};

/**
 * The TEAM's optimizer setup (`Team.plan`), as it travels. A champion's own
 * settings document is a different thing and never does.
 *
 * `members` keeps the plan's own order — the rank a team run gears in.
 * A member the team never set up carries a setup MADE from the gear saved
 * on the team (`settingsFromSavedGear`), so every member arrives with one.
 */
export type PortableOptimizer = {
  members: PortableMemberSetup[];
  enemy: SharedEnemy | null;
  enemyEffects: TeamPlan["enemyEffects"];
  enemyCounts: TeamPlan["enemyCounts"];
  context: ChampionContextConfig | null;
  pool: SharedPool | null;
  reserveTop: number;
};

/** What the exporting account's own lists MEAN is not something a file can
 *  carry: which champions, tags and teams a pool filter names, an enemy
 *  filled from a name or a battle kept on that PC, the area-bonus row of
 *  that account. The numbers all of those produced stay; the pointers go. */
function portablePool<P extends SharedPool>(pool: P): P {
  return {
    ...pool,
    excludedChampions: [],
    excludedTags: [],
    excludedTeams: [],
    onlyGearTags: [],
    neverGearTags: [],
  };
}

function portableEnemy<E extends SharedEnemy>(enemy: E): E {
  return enemy.source?.t === "stage" ? enemy : { ...enemy, source: null };
}

function portableContext(context: ChampionContextConfig): ChampionContextConfig {
  return { ...context, areaBonuses: {} };
}

/** One settings document with everything account-bound taken off. */
export function portableSettings(settings: OptimizerSettings): OptimizerSettings {
  const s = structuredClone(settings);
  s.pool = portablePool(s.pool);
  s.damage.enemy = portableEnemy(s.damage.enemy);
  s.context = portableContext(s.context);
  // "Keep the current piece" names a piece of THAT account's vault.
  for (const slot of Object.values(s.slots)) if (slot.mode === "current") slot.mode = "search";
  return s;
}

/**
 * A setup MADE from gear: what a member with no team setup travels with.
 *
 * It says what came out of the gear saved on the team, as the three things
 * an optimizer can be asked for: every stat at least what she reached
 * (`totals`, by axis — null where it could not be worked out), the set mix
 * she wore, and her masteries. Her blessing and relic are spelled out where
 * the file is written (`portableTeamWithSetup`). What to MAXIMIZE is not in gear
 * at all, so every priority stays at the default for the importer to set.
 */
export function settingsFromSavedGear(
  base: OptimizerSettings,
  champ: UiChampion,
  totals: readonly number[] | null,
  savedSets: readonly number[],
): OptimizerSettings {
  const s = structuredClone(base);
  if (totals) {
    s.stats = s.stats.map((rule, axis) => {
      const reached = totals[axis];
      // Floored to three places, so a min never lands a rounding error ABOVE
      // what the gear really reached — crit stats are fractions.
      return typeof reached === "number" && Number.isFinite(reached) && reached > 0
        ? { ...rule, min: Math.floor(reached * 1000) / 1000 }
        : rule;
    });
  }
  const worn = new Map<number, number>();
  for (const set of savedSets) if (set !== NO_SET) worn.set(set, (worn.get(set) ?? 0) + 1);
  // A variable set pays per piece, so every piece counts; a classic one
  // only in whole completions — a stray third Speed piece asked for
  // nothing, and requiring it would ask for a bonus nobody had.
  s.requiredSets = completedSetPieces(worn);
  if (champ.masteryIds.length) s.masteries = [...champ.masteryIds];
  return s;
}

/**
 * The travelling form of a team's optimizer setup.
 *
 * `setupOf` answers a member's TEAM setup — a named config resolved, the
 * team's own copy, or null where the team holds none; `generated` is what a
 * member without one travels with instead. `heroIds` are the members that
 * travel, in `PortableTeam.members` order.
 */
export function portableOptimizer(
  plan: TeamPlan | null,
  heroIds: readonly number[],
  setupOf: (member: TeamMemberPlan) => OptimizerSettings | null,
  generated: (heroId: number) => OptimizerSettings,
): PortableOptimizer {
  const { enemyEffects, enemyCounts, reserveTop } = plan ?? defaultTeamPlan();
  // The plan's own order first (its rank), then whoever it never listed.
  const ranked = [
    ...(plan?.members ?? []).filter((m) => heroIds.includes(m.heroId)),
    ...heroIds
      .filter((id) => !plan?.members.some((m) => m.heroId === id))
      .map((id) => newTeamMember(id)),
  ];
  return {
    members: ranked.map((m) => ({
      member: heroIds.indexOf(m.heroId),
      // A relation names its team-mate by her index in the file (F16); one
      // naming a champion who does not travel stays home.
      settings: withRelationMates(portableSettings(setupOf(m) ?? generated(m.heroId)), (mate) => {
        const i = heroIds.indexOf(mate);
        return i < 0 ? null : i;
      }),
      linkedAura: m.linkedAura,
      linkedEnemy: m.linkedEnemy,
      linkedPool: m.linkedPool,
    })),
    enemy: plan?.enemy ? portableEnemy(plan.enemy) : null,
    enemyEffects,
    enemyCounts,
    context: plan?.context ? portableContext(plan.context) : null,
    pool: plan?.pool ? portablePool(plan.pool) : null,
    reserveTop,
  };
}

/** The members that travel, in field order: whoever is still on the account,
 *  and whoever never was (`Team.absent`) — she travels on as she arrived. */
export function portableMemberIds(team: Team, champById: Map<number, UiChampion>): number[] {
  return team.order.filter((heroId) => champById.has(heroId) || String(heroId) in team.absent);
}

export function portableTeam(
  team: Team,
  champById: Map<number, UiChampion>,
  heroOf: HeroOf,
  optimizer: PortableOptimizer | null = null,
  /** A member as she travels — by default as she is at the last sync. */
  champOf: (c: UiChampion) => PortableChamp = (c) => portableChamp(c),
) {
  const ids = portableMemberIds(team, champById);
  const members = ids.map((heroId) => {
    const c = champById.get(heroId);
    if (!c) {
      const gone = team.absent[String(heroId)];
      return { type_id: gone.typeId, name: gone.name, champ: gone.champ };
    }
    return {
      type_id: c.typeId,
      name: rosterRowOf(c, heroOf).name ?? translateNow("champion.unnamed", { id: c.typeId }),
      champ: champOf(c),
    };
  });
  return {
    name: team.name,
    color: team.color,
    battle: { ...team.battle, live: { ...team.battle.live, leaderIds: [] } },
    members,
    optimizer,
    leaderMembers: team.battle.live.leaderIds.flatMap((h) => {
      const i = ids.indexOf(h);
      return i < 0 ? [] : [i];
    }),
    ...teamNoteField(team.note),
  } satisfies PortableTeam;
}

/** The leader order a file names by member index, as THIS account's copies
 *  (`resolved[i]` = member i's id here). An index past the file's members
 *  falls away. */
function withLeaders(
  battle: TeamBattle,
  leaderMembers: unknown,
  resolved: readonly (number | null)[],
): TeamBattle {
  const ids = (Array.isArray(leaderMembers) ? leaderMembers : []).flatMap((i) => {
    const id = typeof i === "number" ? resolved[i] : null;
    return id == null ? [] : [id];
  });
  return { ...battle, live: { ...battle.live, leaderIds: ids } };
}

/** The owned copy a travelling member means on THIS account: the exact
 *  variant first, then any ascension variant; several copies resolve to the
 *  highest-level one NOT ALREADY TAKEN — a team fielding two of one champion
 *  used to resolve both to the same copy and arrive one member short. */
function resolveCopy(
  typeId: number,
  champions: UiChampion[],
  taken: readonly number[],
): UiChampion | null {
  const free = champions.filter((c) => !taken.includes(c.id));
  const exact = free.filter((c) => c.typeId === typeId);
  const pool = exact.length ? exact : free.filter((c) => sameChamp(c.typeId, typeId));
  return pool.sort((a, b) => b.level - a.level)[0] ?? null;
}

/** The imported team's optimizer setup, its members named by the copies
 *  they resolved to (`resolved[i]` = member i's roster id, null = unowned).
 *  Through `decodeTeamPlan`, the door a stored plan comes through, so a
 *  file's setup is held to exactly what a stored one is. */
function importedPlan(
  raw: unknown,
  resolved: readonly (number | null)[],
  settingsBase?: OptimizerSettings,
): TeamPlan | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Partial<PortableOptimizer>;
  const members = (Array.isArray(o.members) ? o.members : []).flatMap((m) => {
    const heroId = typeof m?.member === "number" ? resolved[m.member] : null;
    return heroId == null ? [] : [{ ...m, heroId, presetId: null }];
  });
  const plan = decodeTeamPlan({ ...o, members }, settingsBase);
  if (!plan) return plan;
  // A relation names its team-mate by her index in the file (F16): here,
  // the copy she resolved to, or her placeholder until somebody takes it.
  for (const m of plan.members)
    if (m.settings) m.settings = withRelationMates(m.settings, (i) => resolved[i] ?? null);
  // WHAT A TEAM SHARES IS HOW IT FIGHTS, never what it may take:
  // stats, sets, the scenario, the enemy and aura travel; the
  // Slots & Glyphs tab (mains, ascension, Upgrades, glyph floors), the Gear
  // pool and "When a member finishes" are questions about THIS account's
  // vault and runs, so they are its own defaults. Done here, on import, so a
  // file written before this reads the same way.
  // The tab's fields are `TAB_CARDS.slots`, read through its reset slice.
  const own = tabSliceOf("slots", settingsBase ?? defaultSettings());
  for (const m of plan.members) {
    m.linkedPool = true;
    if (m.settings) m.settings = applySlice(m.settings, structuredClone(own));
  }
  plan.pool = null;
  plan.reserveTop = defaultTeamPlan().reserveTop;
  return plan;
}

/** SCORED AS SHE IS THERE: where a setup leaves her
 *  masteries, blessing, relic and its gemstones at "her own", they are spelled out from `c`
 *  — which means nothing on another account otherwise. None is a real answer
 *  and is spelled `0`, never null: null is "her own", and a champion wearing
 *  no relic travelled as null, so the importer's own relic was scored. The
 *  one rule both sides of a team file follow. */
export function picksSpelledOut(
  s: OptimizerSettings,
  c: Pick<UiChampion, "masteryIds" | "blessingId" | "blessingGrade" | "relic">,
): OptimizerSettings {
  // Her worn relic's gemstones, slot by slot: a slot left at the worn one
  // travels as the gemstone in it (0 = empty), as the relic itself does.
  const worn = scoresWornRelic(s, c.relic) ? c.relic.stones : null;
  return {
    ...s,
    ...(worn && { stonePicks: worn.map((sl, i) => s.stonePicks?.[i] ?? sl.typeId ?? 0) }),
    masteries: s.masteries ?? [...c.masteryIds],
    blessingId: s.blessingId ?? c.blessingId,
    blessingGrade: s.blessingGrade ?? c.blessingGrade,
    relicId: s.relicId ?? c.relic?.typeId ?? 0,
    relicLevel: s.relicLevel ?? c.relic?.level ?? null,
  };
}

/** A file spells out the masteries, blessing and relic each member was scored
 *  with. Where this account's copy has exactly those, the setup goes back to
 *  "her own" — so what still stands spelled out is what DIFFERS, and that is
 *  what the Scenario tab then marks.
 *
 *  The scored skill is named by id, and an ascension can swap a skill for a
 *  twin in the same slot: a pick her copy's kit (`kitOf`, the variant's own)
 *  does not hold becomes the skill in its slot — never a pick the run
 *  refuses. */
function ownPicksCleared(
  plan: TeamPlan | null,
  champById: Map<number, UiChampion>,
  kitOf?: (typeId: number) => readonly number[],
): TeamPlan | null {
  if (!plan) return plan;
  for (const m of plan.members) {
    const c = champById.get(m.heroId);
    const s = m.settings;
    if (!c || !s) continue;
    const pick = s.damage.skillTypeId;
    const kit = kitOf?.(c.typeId) ?? [];
    if (pick != null && kit.length > 0 && !kit.includes(pick))
      s.damage.skillTypeId = skillSlotTwin(pick, kit) ?? null;
    const mine = (list: number[]) =>
      list.length === c.masteryIds.length && list.every((id) => c.masteryIds.includes(id));
    if (s.masteries && mine(s.masteries)) s.masteries = null;
    // Before the relic goes back to hers: the gemstones are read on it.
    if (s.stonePicks && !stonesCrafted(s, c)) s.stonePicks = null;
    if (s.blessingId === c.blessingId && (s.blessingGrade ?? c.blessingGrade) === c.blessingGrade) {
      s.blessingId = null;
      s.blessingGrade = null;
    }
    if (
      s.relicId === (c.relic?.typeId ?? 0) &&
      (s.relicLevel ?? null) === (c.relic?.level ?? null)
    ) {
      s.relicId = null;
      s.relicLevel = null;
    }
  }
  return plan;
}

/** An imported team, ready to land in this account's teams: its members
 *  resolved to owned copies, each with the file's build to reach and no
 *  saved gear yet, its battle half shape-guarded. A member this account does not
 *  own STAYS, under a placeholder id (`Team.absent`), with her setup: she is
 *  drawn, and somebody can be put in her place (`replaceTeamMember`). */
export function importedTeam(
  raw: unknown,
  name: string,
  teams: Teams,
  champions: UiChampion[],
  champById: Map<number, UiChampion>,
  /** What a setup's missing fields read as — the importing side's defaults. */
  settingsBase?: OptimizerSettings,
  /** A type VARIANT's own kit (skill ids); empty where not known. */
  kitOf?: (typeId: number) => readonly number[],
): Team {
  const p = (raw ?? {}) as Partial<PortableTeam>;
  const ids: number[] = [];
  const absent: Team["absent"] = {};
  // Each member as the file had her, by the id she resolved to.
  const fileChamps = new Map<number, PortableChamp>();
  // An owned member's entry: no gear of this account, the file's build to
  // reach (`TeamGearEntry.target`). An older file carries no build, and she
  // is frozen in what she wears, as before.
  const targets: Team["entries"] = {};
  // Parallel to the file's members, holes kept: the optimizer setup names a
  // member by her index there.
  const resolved = (Array.isArray(p.members) ? p.members : []).map((m, i) => {
    if (!m || typeof m.type_id !== "number") return null;
    const c = resolveCopy(m.type_id, champions, ids);
    // Not owned: a placeholder id of her own, below every roster id.
    const id = c?.id ?? -(i + 1);
    const champ = decodePortableChamp(m.champ);
    if (champ) fileChamps.set(id, champ);
    if (!c)
      absent[String(id)] = {
        typeId: m.type_id,
        name: typeof m.name === "string" ? m.name : "",
        champ,
      };
    else if (champ) targets[String(id)] = { savedAt: 0, gear: {}, target: champ };
    ids.push(id);
    return id;
  });
  // A file written before "none" was spelled 0 left a member with no relic
  // at null: her picks are spelled out again from the champion the file
  // carries (`picksSpelledOut`), so every file reads by the one rule.
  const plan = importedPlan(p.optimizer, resolved, settingsBase);
  for (const m of plan?.members ?? []) {
    const champ = fileChamps.get(m.heroId);
    if (champ && m.settings) m.settings = picksSpelledOut(m.settings, champ);
  }
  // The plan goes on FIRST: `withTeamMembers` then keeps it in step with the
  // members that actually resolved.
  const team: Team = {
    ...newTeam(typeof p.name === "string" && p.name ? p.name : name, teams),
    plan: ownPicksCleared(plan, champById, kitOf),
    // An absent member has no gear to freeze: her entry is what keeps her.
    entries: {
      ...Object.fromEntries(Object.keys(absent).map((key) => [key, { savedAt: 0, gear: {} }])),
      ...targets,
    },
    absent,
  };
  return {
    ...withTeamMembers(team, ids, champById),
    color: typeof p.color === "string" && /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : team.color,
    battle: withLeaders(normalizeTeamBattle(p.battle), p.leaderMembers, resolved),
    ...teamNoteField(p.note),
  };
}

/** Who wears which piece (champion id → slot → piece id), kept in step by
 *  the routine as it equips: the account's snapshot goes stale the moment a
 *  leg moves a piece, and a later leg (or putting gear back) must see the
 *  move. Empty slots are left out. */
export type Worn = Map<number, Record<string, number>>;

export function wornOf(champs: readonly UiChampion[]): Worn {
  return new Map(
    champs.map((c) => [
      c.id,
      Object.fromEntries(Object.entries(c.equipped).filter(([, id]) => id > 0)),
    ]),
  );
}

/** Who wears what as the GAME says it now — the bridge's champion read
 *  (`api.championsList`: `{ champions: [{ id, artifacts: {slot: id} }] }`).
 *  A routine reads it before every equip it decides: its own record went
 *  wrong whenever anything else moved a piece, and a champion it thought
 *  geared fought half-geared. Null when the read
 *  has no champions — the caller keeps what it had. */
export function wornOfRoster(raw: unknown): Worn | null {
  const rows = (raw as { champions?: unknown } | null)?.champions;
  if (!Array.isArray(rows) || !rows.length) return null;
  const out: Worn = new Map();
  for (const row of rows as { id?: unknown; artifacts?: unknown }[]) {
    if (typeof row?.id !== "number") continue;
    const gear = row.artifacts && typeof row.artifacts === "object" ? row.artifacts : {};
    out.set(
      row.id,
      Object.fromEntries(
        Object.entries(gear as Record<string, unknown>).flatMap(([slot, id]) =>
          typeof id === "number" && id > 0 ? [[slot, id]] : [],
        ),
      ),
    );
  }
  return out;
}

/** `worn` after an equip of `gear` on `heroId`: each piece leaves whoever wore it. */
export function wearIn(worn: Worn, heroId: number, gear: Record<string, number>) {
  const moving = new Set(Object.values(gear));
  for (const [h, g] of worn)
    if (Object.values(g).some((id) => moving.has(id)))
      worn.set(h, Object.fromEntries(Object.entries(g).filter(([, id]) => !moving.has(id))));
  worn.set(heroId, { ...worn.get(heroId), ...gear });
}

/** One champion and the pieces to equip on her (slot → piece id). */
export type GearEquip = { heroId: number; gear: Record<string, number> };

/** `now` already holds every piece of `gear` in its slot. */
const wears = (now: Record<string, number>, gear: Record<string, number>) =>
  Object.entries(gear).every(([slot, id]) => now[slot] === id);

/** Equips every one of `equips` in ONE bridge call (`executeEquipBatch`:
 *  waves the vault can hold, each champion losing pieces cleared once, far
 *  fewer game commands than champion by champion), adds each outcome to
 *  `outcomes` and keeps `worn` in step with the slots that landed — for
 *  EVERY champion before anything is reported, so a caller that gives up on
 *  the first failure still knows what moved. Answers the champions that
 *  failed, each with its error: a slot the game refused, or no equip at all.
 *  Taking a piece from another champion costs nothing in the game.
 *
 *  The store is NOT brought forward here: the caller does it ONCE for the
 *  whole batch (`storeAfterEquip` with every outcome). Per champion it cost
 *  ~4 s each — a roster read, a rewrite of the whole vault JSON and every
 *  screen reloading — against a ~0.6 s equip (a
 *  routine putting dozens of champions' gear back took minutes). */
export async function equipManyTracked(
  accountId: string,
  worn: Worn,
  equips: readonly GearEquip[],
  outcomes: EquipOutcome[],
  /** Hears each champion one of whose pieces is gone from the account. */
  gone?: number[],
): Promise<{ heroId: number; error: unknown }[]> {
  if (!equips.length) return [];
  const rows = await api.executeEquipBatch(
    accountId,
    equips.map(({ heroId, gear }) => ({ heroId, ids: Object.values(gear) })),
  );
  const failures: { heroId: number; error: unknown }[] = [];
  for (const { heroId, gear } of equips) {
    const row = rows.find((r) => r.heroId === heroId);
    if (!row?.outcome) {
      failures.push({ heroId, error: row?.error ?? "" });
      continue;
    }
    outcomes.push(row.outcome);
    // A saved piece the account no longer has (sold, eaten) is no failure:
    // she wears the rest and fights.
    // Its slot did not land either: `worn` must not claim the piece.
    if (row.outcome.steps.some((s) => s.error === PIECE_GONE)) gone?.push(heroId);
    const missed = row.outcome.steps.filter((s) => equipStepFailed(s) || s.error === PIECE_GONE);
    const failed = missed.filter((s) => s.error !== PIECE_GONE);
    const slotsFailed = new Set(missed.map((s) => String(s.slot)));
    wearIn(
      worn,
      heroId,
      Object.fromEntries(Object.entries(gear).filter(([slot]) => !slotsFailed.has(slot))),
    );
    if (failed.length) failures.push({ heroId, error: new Error(failed[0]!.error ?? "") });
  }
  return failures;
}

/** The members whose saved gear names one piece twice — the first piece so
 *  saved, with every member it is saved on; null = none. Such a team can
 *  never wear its saved gear: equipping one of them strips the other, and a
 *  routine re-equipping before every battle swapped the piece back and forth
 *  without end (a member left out of a team run kept
 *  his gear, two others were given pieces of it). `among`: only the members
 *  that take part — a clash between two others is no clash here. */
export function sharedSavedPiece(
  team: Team,
  among: (heroId: number) => boolean = () => true,
): { pieceId: number; heroIds: number[] } | null {
  const owners = new Map<number, number[]>();
  for (const [hero, { gear }] of Object.entries(team.entries))
    if (among(Number(hero)))
      for (const id of new Set(Object.values(gear))) {
        const list = owners.get(id) ?? [];
        list.push(Number(hero));
        owners.set(id, list);
      }
  for (const [pieceId, heroIds] of owners) if (heroIds.length > 1) return { pieceId, heroIds };
  return null;
}

/** The equips that put a team's saved gear on where the champion wears
 *  something else. */
export function gearToPut(team: Team, worn: Worn): GearEquip[] {
  return Object.entries(team.entries).flatMap(([hero, { gear }]) => {
    const heroId = Number(hero);
    const now = worn.get(heroId);
    return now && !wears(now, gear) ? [{ heroId, gear }] : [];
  });
}

/** The members of a team leg's team who can fight, as its start fields
 *  them (`fieldTeam`, `startRun`): the field. A pool — more members than the
 *  field, anywhere but an arena — whole: a member the picker refuses lets
 *  the next one in (`select_pool`), so a reserve may fight too. `present`:
 *  the members on the account (`fieldTeam` passes the others over). */
export function teamLegFighters(team: Team, present: (heroId: number) => boolean): number[] {
  const place = team.battle.place;
  const members = team.order.filter(present);
  return isPool(place, members.length) ? members : members.slice(0, fieldSize(place));
}

/** A team bigger than its field is a POOL, anywhere
 *  but an arena, whose pool is picked by its own rules. */
export const isPool = (place: FightPlace | null, memberCount: number) =>
  memberCount > fieldSize(place) && !placeIsPvp(place);

/** `team` with only `heroIds`' saved gear — the champions a leg fields, so
 *  a reserve neither gets gear nor claims a piece someone who fights needs
 *  (`gearToFree`). */
export function onlyMembers(team: Team, heroIds: readonly number[]): Team {
  const keep = new Set(heroIds);
  return {
    ...team,
    entries: Object.fromEntries(Object.entries(team.entries).filter(([h]) => keep.has(Number(h)))),
  };
}

/**
 * The equips that put, BEFORE a background run starts, `later`'s teams in
 * their saved gear — the game changes no gear while a run is going,
 * so a leg that plays beside the run must find its gear
 * already on. Run after the run's own team got its saved gear: a piece that
 * team saved stays (the two teams share it; a leg wanting it waits — the
 * last resort), as does every equip ON a run champion (she fights in the
 * run). Each champion equipped wears her team's whole saved gear.
 */
export function gearToFree(
  later: readonly Team[],
  runIds: readonly number[],
  runSaved: ReadonlySet<number>,
  worn: Worn,
): GearEquip[] {
  const run = new Set(runIds);
  /** What the run's champions wear that the run's team saved. */
  const kept = new Set<number>();
  for (const h of run)
    for (const id of Object.values(worn.get(h) ?? {})) if (runSaved.has(id)) kept.add(id);
  const out: GearEquip[] = [];
  // A piece a later team already wears as saved stays where it is.
  const taken = new Set<number>(
    later.flatMap((team) =>
      Object.entries(team.entries).flatMap(([h, { gear }]) => {
        const now = worn.get(Number(h));
        return now && wears(now, gear) ? Object.values(gear) : [];
      }),
    ),
  );
  for (const team of later)
    for (const e of gearToPut(team, worn)) {
      const ids = Object.values(e.gear);
      // An equip that would also take a piece the run's team saved off its
      // champion waits for its leg: the run fights in that piece.
      if (run.has(e.heroId) || ids.some((id) => kept.has(id))) continue;
      // Two later teams wanting the same piece: the first one gets it now,
      // the other waits for the run's end.
      if (ids.some((id) => taken.has(id))) continue;
      ids.forEach((id) => taken.add(id));
      out.push(e);
    }
  return out;
}

/** The equips that put every champion back in `before`'s gear, given what
 *  they wear `now`. A piece that came out of the vault onto an empty slot
 *  stays on: an equip only puts pieces on, so a champion wearing all her
 *  old pieces plus such a one gets no equip.
 *  ponytail: no unequip call exists here; add one if a vault piece left on matters. */
export function gearBack(before: Worn, now: Worn): GearEquip[] {
  return [...now].flatMap(([heroId, g]) => {
    const was = before.get(heroId) ?? {};
    return wears(g, was) ? [] : [{ heroId, gear: was }];
  });
}
