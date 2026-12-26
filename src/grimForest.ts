// THE GRIM FOREST LEG'S WALK (src/keyLegs.ts `GrimForestStep`): which slot
// of the map a leg taps next. Pure — the runner (src/keyLegRun.ts) reads the
// map (`api.keyLegState` with `forestMap`) and hands its slots in.
//
// The rule is the SSOT's (`keyLegs.grimForest.walk`):
// zone by zone, easy first; in a zone its stages, then its
// bosses; an empty step is only walked THROUGH, on the cheapest way to the
// next slot worth a step, and never past what the energy pays for.

import forestCards from "../docs/reference/data/foggy-forest-cards.json";
import forestMap from "../docs/reference/data/foggy-forest-map.json";
import forestNodes from "../docs/reference/data/foggy-forest-nodes.json";
import type { FightPlace, ForestSlot, GoblinTiers, ZoneSpawns } from "./api";
import gameSurface, { areaOfGate, difficultyLabel } from "./gameSurface";
import type { AppTeams } from "./arenaPlan";
import type { TranslateFn } from "./i18n";
import type { ForestPicks } from "./keyLegs";
import {
  auraAreaWorks,
  type AuraClause,
  decodeStageChampions,
  ENGINE_STAT_FIELDS,
  newTeam,
  REGION_BY_KEY,
  teamsWithNew,
  withTeamMembers,
  type StageBook,
  type StageEnemy,
  type Team,
  type Teams,
  type UiChampion,
} from "./optimizer/model";
import { STAT_SHORT } from "./stats";
import { strs } from "./decode";

const WALK = gameSurface.keyLegs.grimForest.walk;
const GOALS = gameSurface.keyLegs.grimForest.goals;
const KIND = forestMap.elementTypes as Record<string, string>;
const STATE = forestMap.slotStates as Record<string, string>;
/** The board, by slot value: the map file lists the slots in the game's
 *  enum order, so a slot's value is its index plus one. */
const BOARD = forestMap.slots;
const VALUE_OF = new Map(BOARD.map((b, i) => [b.slot, i + 1]));

const zoneRank = (zone: string) => {
  const i = WALK.zones.indexOf(zone);
  return i < 0 ? WALK.zones.length : i;
};
const STAGES = new Set<string>(WALK.stages);
const BOSSES = new Set<string>(WALK.bosses);
/** The game's FoggyForestSlotState name of a slot's state. */
const stateOf = (s: ForestSlot): string | undefined => STATE[String(s.state)];
/** A slot's state as the game names it (`Opened`), its number when unknown. */
export const forestStateName = (s: ForestSlot): string => stateOf(s) ?? String(s.state);
/** Whether a slot can be tapped now (state `walk.opened`). */
export const isForestOpened = (s: ForestSlot): boolean => stateOf(s) === WALK.opened;
/** The zone (corpus region key) slot value `slot` lies in; "" for none. */
export const forestZoneOf = (slot: number): string => BOARD[slot - 1]?.zone ?? "";
/** The slots `s` leads to, by slot value: the board's fixed links and the
 *  rotation's own as the game lists them (`ForestSlot.links`). */
const linksOf = (s: ForestSlot): number[] => [
  ...(BOARD[s.slot - 1]?.connected ?? []).map((name) => VALUE_OF.get(name) ?? 0),
  ...(s.links ?? []),
];

/** The game's name for a slot value (`E7`, `EMA13`); null for none. */
export const forestSlotName = (slot: number): string | null => BOARD[slot - 1]?.slot ?? null;
/** The game's FoggyForestMapElementType name of a slot's kind. */
export const forestKindName = (kind: number): string => KIND[String(kind)] ?? String(kind);
/** What a slot's kind is called on screen (SSOT `areas.foggyForestNodes`,
 *  the one table the stage picker reads too); the game names none. */
export const forestKindLabel = (kind: string): string =>
  (gameSurface.areas as { foggyForestNodes: Record<string, string> }).foggyForestNodes[kind] ??
  kind;
/** Whether a slot's kind is a fight (it plays a stage). */
export const isForestFight = (s: Pick<ForestSlot, "stageId">) => s.stageId != null;
/** Whether a slot is a Golden Goblin: scored by the damage tiers one fight
 *  passes, never by a win (SSOT `keyLegs.grimForest._goblinsComment`). */
export const isForestGoblin = (s: Pick<ForestSlot, "kind">) =>
  forestKindName(s.kind) === WALK.goblin;

/** A goblin fight's standing: the tiers its slot reached of its zone's, and
 *  the damage the next one and the top one want. */
export type GoblinStanding = { reached: number; of: number; next: number | null; top: number };

/** Where goblin slot `slot` stands in `read` (`api.grimForestGoblins`); null
 *  when its zone's tiers did not read. */
export function goblinStanding(read: GoblinTiers, slot: number): GoblinStanding | null {
  const tiers = read.tiers[forestZoneOf(slot)] ?? [];
  const top = tiers[tiers.length - 1];
  if (top == null) return null;
  const reached = Math.min(read.reached[forestSlotName(slot) ?? ""] ?? 0, tiers.length);
  return { reached, of: tiers.length, next: tiers[reached] ?? null, top };
}

/** The next tap: `slot` (an opened one) on the way to `target`, `steps`
 *  taps away in all. `target` is the slot worth the walk, `kind` its kind. */
export type ForestPick = {
  slot: ForestSlot;
  target: ForestSlot;
  kind: string;
  steps: number;
};

/**
 * The next slot to tap, or null when nothing worth a step is in reach of
 * `budget` taps. `skip` holds slot values not to walk to this run (lost
 * through their retries, or unplayable).
 *
 * The walk follows the board's fixed links and the rotation's own, which the
 * game lists per slot (`ForestSlot.links`). A slot the game holds no record
 * for has none of its own, so only the fixed ones count there.
 */
export function nextForestSlot(
  slots: readonly ForestSlot[],
  budget: number,
  skip: ReadonlySet<number>,
): ForestPick | null {
  if (budget < 1) return null;
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  // Breadth-first from every opened slot (one tap each), on through EMPTY
  // steps only — a fight or a chest on the way is a target itself, never a
  // corridor: the steps a target costs, and the first tap toward it.
  const steps = new Map<number, number>();
  const first = new Map<number, ForestSlot>();
  const queue: ForestSlot[] = [];
  for (const s of slots) {
    if (stateOf(s) !== WALK.opened || skip.has(s.slot)) continue;
    steps.set(s.slot, 1);
    first.set(s.slot, s);
    queue.push(s);
  }
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    const n = steps.get(at.slot)!;
    if (n >= budget || forestKindName(at.kind) !== WALK.empty) continue;
    for (const value of linksOf(at)) {
      const next = bySlot.get(value);
      if (!next || steps.has(next.slot) || skip.has(next.slot)) continue;
      if (stateOf(next) === WALK.passed) continue;
      steps.set(next.slot, n + 1);
      first.set(next.slot, first.get(at.slot)!);
      queue.push(next);
    }
  }
  let best: { pick: ForestPick; rank: number[] } | null = null;
  for (const [slot, n] of steps) {
    const target = bySlot.get(slot)!;
    const kind = forestKindName(target.kind);
    const group = STAGES.has(kind) ? 0 : BOSSES.has(kind) ? 1 : null;
    if (group == null) continue;
    const rank = [zoneRank(forestZoneOf(slot)), group, n, slot];
    if (best && !before(rank, best.rank)) continue;
    best = { pick: { slot: first.get(slot)!, target, kind, steps: n }, rank };
  }
  return best?.pick ?? null;
}

/** The final boss slots (by slot value) a difficulty holding `crowns` Grim
 *  Crowns cannot fight yet (SSOT `keyLegs.grimForest.walk._mainBossComment`):
 *  every one while short of `walk.crownsNeeded`, else none. */
export function lockedBosses(slots: readonly ForestSlot[], crowns: number): number[] {
  if (crowns >= WALK.crownsNeeded) return [];
  return slots.filter((s) => forestKindName(s.kind) === WALK.mainBoss).map((s) => s.slot);
}

/** The slots `s` leads to or sees, by slot value: its links (`linksOf`) and
 *  what the board says it sees. */
const around = (s: ForestSlot): number[] => [
  ...new Set([
    ...linksOf(s),
    ...(BOARD[s.slot - 1]?.visible ?? []).map((name) => VALUE_OF.get(name) ?? 0),
  ]),
];

/** The opened empty step `rankOf` ranks first (lowest), as a one-tap pick;
 *  a step it ranks null is never taken. */
function bestEmptyStep(
  slots: readonly ForestSlot[],
  rankOf: (s: ForestSlot) => number[] | null,
): ForestPick | null {
  let best: { pick: ForestPick; rank: number[] } | null = null;
  for (const s of slots) {
    if (stateOf(s) !== WALK.opened || forestKindName(s.kind) !== WALK.empty) continue;
    const rank = rankOf(s);
    if (!rank || (best && !before(rank, best.rank))) continue;
    best = { pick: { slot: s, target: s, kind: WALK.empty, steps: 1 }, rank };
  }
  return best?.pick ?? null;
}

/**
 * When no fight or chest is in reach (exploring comes
 * before looking for spawns): the opened empty step that uncovers the most
 * of the map, in the easiest zone it uncovers, or null when no step uncovers
 * anything. A step uncovers each slot it leads to or sees that is still
 * Hidden or Visible: an empty step on the edge of the fog with three such
 * slots around it beats one with a single slot.
 */
export function nextExploreStep(
  slots: readonly ForestSlot[],
  budget: number,
  skip: ReadonlySet<number>,
): ForestPick | null {
  if (budget < 1) return null;
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  const fog = new Set([WALK.hidden, WALK.visible]);
  return bestEmptyStep(slots, (s) => {
    if (skip.has(s.slot)) return null;
    const uncovered = around(s).filter((v) => {
      const n = bySlot.get(v);
      return n != null && fog.has(stateOf(n) ?? "");
    });
    if (!uncovered.length) return null;
    return [
      Math.min(...uncovered.map((v) => zoneRank(forestZoneOf(v)))),
      -uncovered.length,
      s.slot,
    ];
  });
}

/** The fights passed on a difficulty's map (spawns among them) against its
 *  stage goal (SSOT `keyLegs.grimForest.goals.stageGoal`); null when the
 *  difficulty has none. */
export function stageGoalOf(
  difficulty: string,
  slots: readonly ForestSlot[],
): { passed: number; goal: number } | null {
  const goal = (GOALS.stageGoal as Record<string, number>)[difficulty];
  if (goal == null) return null;
  const passed = slots.filter((s) => isForestFight(s) && stateOf(s) === WALK.passed).length;
  return { passed, goal };
}

/** What a walk of empty steps is after (SSOT `keyLegs.grimForest._goalsComment`):
 *  the random kinds a difficulty's unfinished goals wait for: ambushes while
 *  its fights passed are short of the stage goal (or it has none), chests
 *  while its chest quest is open, treasure hunts while its charms are short
 *  of the map's goal. */
export function wantedSpawns(
  difficulty: string,
  slots: readonly ForestSlot[],
  per: { charms: number; chests: [number, number] | null } | undefined,
  charmGoal: number | null,
): string[] {
  const want = GOALS.want;
  const stages = stageGoalOf(difficulty, slots);
  const out: string[] = [];
  if (!stages || stages.passed < stages.goal) out.push(want.stages);
  if (per?.chests && per.chests[0] < per.chests[1]) out.push(want.chests);
  if (per && charmGoal != null && per.charms < charmGoal) out.push(want.charms);
  return out;
}

/**
 * When nothing worth a step is left (the goal is to
 * finish the difficulty): the next empty step, most likely first to spawn
 * what an unfinished goal waits for, or null when none is left. None says
 * what it holds, so they are ordered by the zone's counters for the wanted
 * kinds added up, a kind on cooldown there counting for nothing (SSOT
 * `keyLegs.grimForest.account._spawnsComment`); a zone with every wanted
 * kind on cooldown is walked last, never skipped; a zone where nothing
 * random spawns (SSOT `walk.noSpawns`) is never walked. A finished part —
 * a (zone, sub-zone) whose every fight, chest, altar and unknown slot is
 * passed — is walked only for an ambush, while the stage goal is short
 * (the goal outlasts the map), and only after every
 * part that still holds something.
 */
export function nextSpawnStep(
  slots: readonly ForestSlot[],
  budget: number,
  want: readonly string[],
  spawns: readonly ZoneSpawns[],
): ForestPick | null {
  if (budget < 1 || want.length === 0) return null;
  const score = (zone: string, subZone: string | null, kinds: readonly string[]) => {
    const z = spawns.find((s) => s.zone === zone && s.subZone === subZone);
    return kinds.reduce(
      (sum, kind) => sum + ((z?.cooldown[kind] ?? 0) > 0 ? 0 : 1 + (z?.since[kind] ?? 0)),
      0,
    );
  };
  const partOf = (slot: number) => `${BOARD[slot - 1]?.zone}/${BOARD[slot - 1]?.subZone}`;
  const open = new Set(
    slots
      .filter((s) => {
        const kind = forestKindName(s.kind);
        return stateOf(s) !== WALK.passed && (STAGES.has(kind) || BOSSES.has(kind));
      })
      .map((s) => partOf(s.slot)),
  );
  const ambush = want.includes(GOALS.want.stages);
  return bestEmptyStep(slots, (s) => {
    const zone = forestZoneOf(s.slot);
    // Nothing random spawns there: a step would buy nothing.
    if (WALK.noSpawns.includes(zone)) return null;
    // Finished: only an ambush is worth a step there.
    const finished = !open.has(partOf(s.slot));
    if (finished && !ambush) return null;
    // There only the ambush counters rank it: a chest or charm never leads there.
    const kinds = finished ? [GOALS.want.stages] : want;
    return [finished ? 1 : 0, -score(zone, BOARD[s.slot - 1]?.subZone ?? null, kinds), s.slot];
  });
}

const before = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
};

// ─── Picking from a draw ────────────────────────────────────────────────

/**
 * The champions to field from a draw, at most `size`:
 * the pick order's lines in order, each taking up to its count
 * of drawn champions of its role, in the ROLE's own order — and no one else:
 * a try that picks three fields three. Only when the
 * lines field nobody (none set, or none of theirs drawn) does the draw fill
 * the field, in the deck team's `order` (a drawn champion it does not hold
 * after the rest). A champion fills one place, whatever roles she is in.
 * `fill` "each" gives every line one before any line a second.
 */
export function pickFromDraw(
  drawn: readonly number[],
  order: readonly number[],
  size: number,
  picks?: ForestPicks,
  roleChamps: (roleId: string) => readonly number[] = () => [],
): number[] {
  const at = (id: number) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  const ids = picks ? fillLines(drawn, size, picks, roleChamps) : [];
  return ids.length ? ids : [...drawn].sort((a, b) => at(a) - at(b)).slice(0, size);
}

/** Whether a draw holds fewer champions of some MUST line's role than its
 *  count: the leg's one cue to redraw before a try,
 *  and, still so after the redraws, to leave the boss for a later draw. An
 *  unpinned line is a wish: it plays on with fewer and spends no token. A
 *  line cannot owe more than the field holds, nor more than its role has in
 *  the deck (no draw could bring them: every token would go for nothing). */
export function drawBelowMust(
  drawn: readonly number[],
  size: number,
  { lines }: ForestPicks,
  roleChamps: (roleId: string) => readonly number[],
): boolean {
  return lines.some((l) => {
    if (l.must !== true) return false;
    const champs = roleChamps(l.roleId);
    return (
      champs.filter((id) => drawn.includes(id)).length < Math.min(l.count, size, champs.length)
    );
  });
}

/** The pick order's lines filled from a draw. */
function fillLines(
  drawn: readonly number[],
  size: number,
  { lines, fill }: ForestPicks,
  roleChamps: (roleId: string) => readonly number[],
): number[] {
  const ids: number[] = [];
  const got = lines.map(() => 0);
  const champs = lines.map((l) => roleChamps(l.roleId));
  /** Line `i` takes its role's next drawn champion; false = none left. */
  const take = (i: number) => {
    if (ids.length >= size) return false;
    const id = champs[i]!.find((x) => !ids.includes(x) && drawn.includes(x));
    if (id == null) return false;
    ids.push(id);
    got[i]! += 1;
    return true;
  };
  if (fill === "each") {
    const rounds = Math.max(0, ...lines.map((l) => l.count));
    for (let r = 0; r < rounds; r++) {
      lines.forEach((l, i) => {
        if (got[i]! < l.count) take(i);
      });
    }
  } else {
    lines.forEach((l, i) => {
      while (got[i]! < l.count && take(i));
    });
  }
  return ids;
}

// ─── Trait cards ────────────────────────────────────────────────────────

/** One trait card (docs/reference/data/foggy-forest-cards.json). */
export type ForestCard = { id: number; rarity: string; stats: string[] };
export const FOREST_CARDS: readonly ForestCard[] = forestCards.cards;
const CARD = new Map(FOREST_CARDS.map((c) => [c.id, c]));
const RARITIES: readonly string[] = gameSurface.keyLegs.grimForest.rarities;
const TRAIT_DEFAULT: Record<string, readonly string[]> =
  gameSurface.keyLegs.grimForest.traitDefault;
/** Every stat a card can give. */
export const TRAIT_STATS: readonly string[] = TRAIT_DEFAULT.Hard!;

/** A trait stat as the leg names it on screen. */
export function traitStatName(stat: string, t: TranslateFn): string {
  if (stat === gameSurface.battle.statRoles.ignoreDefence) return t("keyLeg.gfIgnoreDef");
  return STAT_SHORT[stat] ?? stat;
}

/** The stats card `id` gives; empty for a card not in the corpus. */
export function cardStats(id: number): readonly string[] {
  return CARD.get(id)?.stats ?? [];
}

/** The stats of a leg's trait cards, most wanted first (the tie breakers' control and rule). Every stat is in it. */
export type TraitOrder = string[];

/** The order a new leg starts from on `difficulty`: the SSOT's. */
export function defaultTraitOrder(difficulty: string): TraitOrder {
  return [...(TRAIT_DEFAULT[difficulty] ?? TRAIT_STATS)];
}

// ─── Leader aura ────────────────────────────────────────────────────────

/** The aura key that stands for ATK, DEF or HP: whichever the fielded
 *  champions' skills scale with more. Our word, stored as is. */
export const SKILL_STAT_AURA = "skillStat";

const STAT_ROLES = gameSurface.battle.statRoles;

/** Every key a leader aura order can hold, in the default order:
 *  SPD, then the skills' own stat, then ACC, RES, C.RATE. */
export const AURA_KEYS: readonly string[] = [
  STAT_ROLES.speed,
  SKILL_STAT_AURA,
  STAT_ROLES.accuracy,
  STAT_ROLES.resistance,
  STAT_ROLES.critChance,
];

/** Who leads a Grim Forest fight, by aura, most wanted first: the fielded
 *  champion whose aura works there and ranks highest leads. Every key is
 *  always in it, so nothing set is the default order. */
export type AuraOrder = string[];

export const defaultAuraOrder = (): AuraOrder => [...AURA_KEYS];

/** A stored aura order in its live shape: known keys, each once, a key
 *  missing joining the end in the default order. Missing altogether (a leg
 *  saved before the order existed) = the default order. */
export function auraOrderOf(v: unknown): AuraOrder {
  const kept = strs(v).filter((k) => AURA_KEYS.includes(k));
  return [...new Set([...kept, ...AURA_KEYS])];
}

/** The area key the Grim Forest fights in (SSOT `areas.areaGates`). */
const FOREST_AREA = areaOfGate("foggyForest");

/** What the leader choice knows of one fielded champion. */
export type LeaderInfo = {
  auras: readonly AuraClause[];
  /** The stat her damage scales with more (`HeroEffects.skillStat`). */
  skillStat: string | null;
  affinity: string | null;
  faction: string | null;
};

/**
 * `ids` (the fielded champions, in pick order) with their leader first: the
 * one whose aura works in the Grim Forest and comes first in `order`; the
 * larger aura of that stat wins, an aura reaching only some allies (one
 * affinity, one faction) counted by the share it reaches. The skill-stat key
 * is whichever of ATK, DEF and HP most of the fielded hit by; a tie goes to
 * ATK, then DEF.
 * No working aura in `order`: the pick order stands. Pure.
 */
export function leadWithAura(
  ids: readonly number[],
  order: AuraOrder,
  info: (id: number) => LeaderInfo | null,
): { ids: number[]; leader: number | null; key: string | null } {
  const of = ids.map((id) => ({ id, i: info(id) }));
  const hitters = (stat: string) => of.filter((x) => x.i?.skillStat === stat).length;
  // First of the most: the order breaks a tie.
  const skillKey = [STAT_ROLES.attack, STAT_ROLES.defence, STAT_ROLES.maxHp].reduce((a, b) =>
    hitters(b) > hitters(a) ? b : a,
  );
  const reach = (c: AuraClause) =>
    of.filter(
      (x) =>
        (c.element == null || c.element === x.i?.affinity) &&
        (c.faction == null || c.faction === x.i?.faction),
    ).length / Math.max(1, of.length);
  // ponytail: a stat's percent and flat auras are weighed by amount alone;
  // in the game one stat's auras are all one kind, so it has not mattered.
  for (const key of order.length ? order : AURA_KEYS) {
    const axis = ENGINE_STAT_FIELDS.indexOf(key === SKILL_STAT_AURA ? skillKey : key);
    let best: { id: number; worth: number } | null = null;
    for (const x of of) {
      for (const c of x.i?.auras ?? []) {
        if (c.axis !== axis || !auraAreaWorks(c.area, FOREST_AREA)) continue;
        const worth = c.amount * reach(c);
        if (worth > 0 && (best == null || worth > best.worth)) best = { id: x.id, worth };
      }
    }
    if (best) {
      const lead = best.id;
      return { ids: [lead, ...ids.filter((id) => id !== lead)], leader: lead, key };
    }
  }
  return { ids: [...ids], leader: null, key: null };
}

/** An aura key as the leg names it on screen. */
export function auraKeyName(key: string, t: TranslateFn): string {
  return key === SKILL_STAT_AURA ? t("keyLeg.gfAuraSkillStat") : (STAT_SHORT[key] ?? key);
}

/** Which of the cards offered to take — the tie breakers' rule: the card
 *  whose most wanted stat ranks highest; a tie goes to the next stat each
 *  carries, then to the higher rarity, then to the first offered. Null for
 *  no card known. */
export function bestCard(offered: readonly number[], order: TraitOrder): number | null {
  const rank = (stat: string) => {
    const i = order.indexOf(stat);
    return i < 0 ? order.length : i;
  };
  const key = (c: ForestCard) => [
    ...c.stats.map(rank).sort((a, b) => a - b),
    order.length,
    order.length,
    order.length,
  ];
  let best: { id: number; key: number[]; rarity: number } | null = null;
  for (const id of offered) {
    const c = CARD.get(id);
    if (!c) continue;
    const k = key(c).slice(0, 3);
    const rarity = RARITIES.indexOf(c.rarity);
    if (best) {
      const d = k.findIndex((v, i) => v !== best!.key[i]);
      if (d >= 0 ? k[d]! > best.key[d]! : rarity <= best.rarity) continue;
    }
    best = { id, key: k, rarity };
  }
  return best?.id ?? null;
}

// ─── The deck team ──────────────────────────────────────────────────────

/** The team that keeps in step with `difficulty`'s deck, and its id. */
export function deckTeam(teams: AppTeams, difficulty: string): { id: string; team: Team } | null {
  for (const id of teams.order) {
    const team = teams.teams[id];
    if (team?.followsDeck === difficulty) return { id, team };
  }
  return null;
}

/**
 * THE DECK TEAMS kept in step with the game: for each
 * difficulty whose decks are committed, the team following it — made when
 * there is none, also when the user deleted it — has the deck's champions:
 * the ones it has keep their order, new ones join at the end, ones taken out
 * of the deck leave. Null when nothing changed.
 */
export function syncDeckTeams(
  teams: Teams,
  decks: Record<string, readonly (readonly number[])[]>,
  champById: Map<number, UiChampion>,
  name: (difficulty: string) => string,
): Teams | null {
  let next = teams;
  for (const [difficulty, lists] of Object.entries(decks)) {
    const deck = lists.flat();
    if (!deck.length) continue;
    const found = deckTeam(next, difficulty);
    const id = found?.id ?? crypto.randomUUID();
    const place: FightPlace = { t: "grimForest", difficulty, stage: null, stageId: null };
    const fresh = newTeam(name(difficulty), next, { place });
    // Its place names no stage: it plays every fight of its difficulty.
    const team = found?.team ?? { ...fresh, followsDeck: difficulty };
    const inDeck = new Set(deck);
    const kept = team.order.filter((h) => inDeck.has(h));
    const joined = deck.filter((h) => !kept.includes(h));
    const order = [...kept, ...joined];
    if (found && order.length === team.order.length && order.every((h, i) => h === team.order[i]))
      continue;
    const synced = withTeamMembers(team, order, champById, { refresh: joined });
    next = found
      ? { ...next, teams: { ...next.teams, [id]: synced } }
      : teamsWithNew(next, id, synced);
  }
  return next === teams ? null : next;
}

/** `syncDeckTeams` off a forest read (`KeyState.grimForest.per`), each new
 *  deck team named by its difficulty — the one call the routine page and
 *  the leg share. */
export function syncDeckTeamsFrom(
  teams: Teams,
  per: Record<string, { decks: number[][] }>,
  champById: Map<number, UiChampion>,
  t: TranslateFn,
): Teams | null {
  const decks = Object.fromEntries(Object.entries(per).map(([d, v]) => [d, v.decks]));
  return syncDeckTeams(teams, decks, champById, (d) =>
    t("keyLeg.gfDeckTeam", { difficulty: difficultyLabel(d) }),
  );
}

// ─── Bosses ─────────────────────────────────────────────────────────────

const NODE = forestNodes.nodes as Record<string, string>;

/** Which of the two kinds a boss is (SSOT `keyLegs.grimForest.bossGroups`):
 *  one of the forest's own monsters, or a champion fielded as a boss. */
export type ForestBossGroup = "forest" | "champion";
const BOSS_GROUPS = gameSurface.keyLegs.grimForest.bossGroups as Record<
  ForestBossGroup,
  readonly string[]
>;
const groupOf = (kind: string): ForestBossGroup | null =>
  BOSS_GROUPS.forest.includes(kind)
    ? "forest"
    : BOSS_GROUPS.champion.includes(kind)
      ? "champion"
      : null;

/** A boss of the map, as a leg's boss rows and their picker show it: which
 *  group, the kinds of node it stands on and the zones (corpus region keys)
 *  it is met in — what tells how hard it is. */
export type ForestBossInfo = {
  typeId: number;
  group: ForestBossGroup;
  kinds: string[];
  zones: string[];
  /** The stage her card shows on this difficulty's map: the hardest she
   *  stands on (highest level, then rank) — what a team has to beat. */
  at: { stageId: number; region: string; enemy: StageEnemy };
};

/** The bosses of `difficulty`'s map a leg can give a row: each boss-kind
 *  stage's boss champion (its line-up flags it; a one-champion stage's is
 *  that one), once per champion — the forest's own first, each group in
 *  zone order, then by the walk's order of kinds. */
export function forestBosses(difficulty: string, book: StageBook): ForestBossInfo[] {
  const area = gameSurface.keyLegs.grimForest.area;
  const byType = new Map<number, ForestBossInfo>();
  for (const r of REGION_BY_KEY.values()) {
    if (r.area !== area) continue;
    for (const id of r.difficulties[difficulty]?.ids ?? []) {
      const kind = NODE[String(id)] ?? "";
      const group = groupOf(kind);
      if (!group) continue;
      const enemies = decodeStageChampions(book[String(id)]);
      const boss = enemies.find((e) => e.boss) ?? enemies[0];
      if (!boss) continue;
      const here = { stageId: id, region: r.key, enemy: boss };
      const info = byType.get(boss.heroTypeId) ?? {
        typeId: boss.heroTypeId,
        group,
        kinds: [],
        zones: [],
        at: here,
      };
      const was = info.at.enemy;
      if (boss.level > was.level || (boss.level === was.level && boss.grade > was.grade))
        info.at = here;
      if (!info.kinds.includes(kind)) info.kinds.push(kind);
      if (!info.zones.includes(r.key)) info.zones.push(r.key);
      byType.set(boss.heroTypeId, info);
    }
  }
  const kindRank = (k: string) => WALK.bosses.indexOf(k);
  const rank = (b: ForestBossInfo) => [
    b.group === "forest" ? 0 : 1,
    Math.min(...b.zones.map(zoneRank)),
    Math.min(...b.kinds.map(kindRank)),
  ];
  return [...byType.values()].sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    const d = x.findIndex((v, i) => v !== y[i]);
    return d < 0 ? a.typeId - b.typeId : x[d]! - y[d]!;
  });
}
