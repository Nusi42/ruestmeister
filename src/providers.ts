// WHAT THE APP KNOWS AND ADVISES IN A PvP BATTLE. The rule: it shows no more
// about an opponent than the game's own screen does. Each class below answers
// one question for every surface that asks it (the board, a hover, a battle
// plan, a pick, an agent tool), so no surface decides for itself.
import type { ReactNode } from "react";
import type { ArenaBattle, ArenaKind, ArenaLog, AuraEstimate, UnitBuild } from "./arenaLog";
import type { AppConfig, BattleSnapshot, BattleUnit, SlotBuild } from "./api";
import { CAPSTONE_IDS } from "./capstones";
import type { MetBuilds } from "./arenaModel";
import type { LearnFrom } from "./arenaPlan";
import type { AheadOf } from "./bestAhead";
import type { TurnSearch } from "./bestMove";
import type { BoardKind } from "./boardModel";
import type { MetScope } from "./faceCard";
import type { FightContext, MetricRef } from "./plans";
import gameSurface from "./gameSurface";
import { effectiveMaxHp, kitSkills } from "./stats";
import { DAY_MS } from "./timeUnits";

/** The battle a surface asks about. `startedMs`: when it began; absent for
 *  the battle being fought. */
export type Battle = { pvp: boolean; startedMs?: number | null };

/** An opponent's numbers are shown a day after the battle began. */
export const RECORD_REST_MS = DAY_MS;

const HP = gameSurface.battle.statRoles.maxHp;
const PCT = 100;
const seen = new WeakMap<BattleUnit, BattleUnit>();

/** An opponent as the game's battle screen shows her: HP, shields and
 *  destroyed HP as shares of her max HP, her turn meter, her effects, her kit,
 *  her blessing and which relic she wears; no stat, no cooldown, no gear. One
 *  object per unit, so a
 *  card that is handed the same unit draws nothing anew. */
export function asSeen(u: BattleUnit): BattleUnit {
  if (u.shares) return u;
  const known = seen.get(u);
  if (known) return known;
  const max = effectiveMaxHp(u);
  const share = (n: number) => (n / max) * PCT;
  const kit = kitSkills(u);
  const view: BattleUnit = {
    ...u,
    shares: true,
    hp: share(u.hp),
    ...(u.destroyed_hp != null && { destroyed_hp: share(u.destroyed_hp) }),
    stats: { [HP]: share(u.stats[HP] || max) },
    base_stats: {},
    pure_base_stats: undefined,
    skills: kit.map((s) => ({ ...s, cooldown: 0, disabled: false })),
    kit_skill_ids: kit.map((s) => s.type_id),
    skill_counters: undefined,
    lost_stats: undefined,
    grown_stats: undefined,
    effects: u.effects.map((e) =>
      e.shield_value == null ? e : { ...e, shield_value: share(e.shield_value) },
    ),
  };
  seen.set(u, view);
  return view;
}

/** Her build so shown: the blessing with its stars and the capstone mastery.
 *  Which relic she wears, without its rank and level; the setup alone knows it
 *  in a real battle, the unit's own `relic_type` stays 0. */
const buildAsSeen = (b: SlotBuild): SlotBuild => ({
  ...b,
  pieces: [],
  masteries: (b.masteries ?? []).filter((id) => CAPSTONE_IDS.has(id)),
  relic: b.relic && { type_id: b.relic.type_id, rank: 0, level: null },
});

/** What a battle's screens show of an opponent. */
export class FightView {
  /** Whether an opponent's numbers (stats, HP in points, cooldowns, gear) are
   *  shown: everywhere in PvE, in PvP a day after the battle began. */
  numbers(at: Battle, nowMs = Date.now()): boolean {
    return !at.pvp || (at.startedMs != null && nowMs - at.startedMs >= RECORD_REST_MS);
  }

  /** A unit as the board, the turn rail and the agent tools show her. */
  unit(u: BattleUnit, ally: boolean, at: Battle): BattleUnit {
    return ally || this.numbers(at) ? u : asSeen(u);
  }

  /** A whole board so shown. */
  board(snap: BattleSnapshot, at: Battle): BattleSnapshot {
    if (this.numbers(at)) return snap;
    return {
      ...snap,
      setup: snap.setup && {
        ...snap.setup,
        enemy_modifiers: [],
        builds: snap.setup.builds?.map((b) => (b.ally ? b : buildAsSeen(b))),
      },
      teams: snap.teams.map((t) =>
        t.is_player ? t : { ...t, units: t.units.map((u) => asSeen(u)) },
      ),
    };
  }
}

/** Whether the game shows an opponent's reading in PvP. Every reading is
 *  listed: a new one does not compile until it is judged. */
export const PVP_READING: Record<MetricRef["m"], "seen" | "hidden"> = {
  // Bars: a share, never points.
  hpPct: "seen",
  maxHpPct: "seen",
  shieldPct: "seen",
  tmPct: "seen",
  hp: "hidden",
  maxHp: "hidden",
  shield: "hidden",
  ehp: "hidden",
  stat: "hidden",
  // The icons over her head, with their turns.
  effect: "seen",
  effectCount: "seen",
  effectTurns: "seen",
  effectTurnsSum: "seen",
  buffCount: "seen",
  debuffCount: "seen",
  dead: "seen",
  revivable: "seen",
  // The numbers and names that fly up as a skill lands.
  casts: "seen",
  damageDealt: "seen",
  damageTaken: "seen",
  // An estimate needs her DEF and HP; a cooldown is on no screen.
  estMin: "hidden",
  estMax: "hidden",
  skillReady: "hidden",
  skillCooldown: "hidden",
  skillLocked: "hidden",
  // Who is up, the clock, the head count, a champion's affinity.
  acting: "seen",
  turn: "seen",
  battleTurn: "seen",
  round: "seen",
  wallclock: "seen",
  alliesAlive: "seen",
  enemiesAlive: "seen",
  affinity: "seen",
  outcome: "seen",
  // No PvP battle has them.
  trialsDone: "seen",
  trial: "seen",
  chimeraForm: "seen",
};

/** What a battle plan reads. */
export class PlanReader {
  /** Whether a condition reads `metric` of an opponent; one it does not is
   *  unknown, as a value the game did not tell. */
  reads(metric: MetricRef["m"], pvp: boolean): boolean {
    return !pvp || PVP_READING[metric] === "seen";
  }

  /** Whether the damage between the two sides is estimated. */
  estimates(pvp: boolean): boolean {
    return !pvp;
  }
}

/** What the arena pages and the arena's team pick know of an opponent. */
export class ArenaScout {
  /** One opponent's champions as a battle against them kept them, slot by
   *  slot (`undefined` = not known). */
  enemyBuilds(
    _log: ArenaLog,
    _kind: ArenaKind,
    _keeps: (u: UnitBuild) => boolean,
    _h: LearnFrom,
  ): {
    builds: (e: { userId: number; teamPower: number }, team: readonly number[]) => MetBuilds;
    /** The weight a build's battle still has (`weightOf`). */
    wtOf: (u: UnitBuild) => number;
  } {
    return { builds: (_e, team) => team.map(() => undefined), wtOf: () => 1 };
  }

  /** The same for the faces of an opponent's `teams`: `[t][k]` is team t's
   *  k-th champion. */
  lastMet(
    _battles: readonly ArenaBattle[],
    _kind: ArenaKind,
    _enemyId: number,
    teams: readonly (readonly number[])[],
    _estimate?: AuraEstimate,
  ): (UnitBuild | undefined)[][] {
    return teams.map((team) => team.map(() => undefined));
  }

  /** The battles an average reads: a champion type's, never one opponent's. */
  scope(scope: MetScope): MetScope {
    return scope.enemyId == null ? scope : { ...scope, enemyId: undefined };
  }

  /** Whether the opponents' builds of a battle of this moment are read. */
  counts(atMs: number, nowMs = Date.now()): boolean {
    return nowMs - atMs >= RECORD_REST_MS;
  }
}

/** Where the app plays a battle ahead and looks for the best move. */
export class MoveAdvisor {
  offered(pvp: boolean): boolean {
    return !pvp;
  }

  /** The time a turn on `stageId` may take, in ms; null = the Settings'. */
  budgetMs(_stageId: number): number | null {
    return null;
  }

  /** A search that takes a turn over; null = the app's own searches it. */
  turnSearch(_stageId: number, _turn: { turnClockS?: number; turnAt?: number }): TurnSearch | null {
    return null;
  }

  /** What a search made while the enemy is up looks at besides the answer the
   *  game's AI gives; null = that one alone. `enemyAt`: when the enemy was
   *  first seen up. */
  aheadOf(_fight: FightContext, _enemyAt: number): AheadOf | null {
    return null;
  }

  /** Kinds of battle with weights of their own, besides the app's. */
  boardKinds(): readonly BoardKind[] {
    return [];
  }

  /** Rows under the Settings' time per turn. */
  settings(_draft: AppConfig, _set: (patch: Partial<AppConfig>) => void): ReactNode {
    return null;
  }
}

/** The app's one answer to each question. */
export const providers = {
  fightView: new FightView(),
  planReader: new PlanReader(),
  arenaScout: new ArenaScout(),
  moveAdvisor: new MoveAdvisor(),
};

const own = { ...providers };

/** `other`, with the app's own class answering where a method of it throws:
 *  most are asked while a screen renders, and would take the app down. */
function guarded<T extends object>(other: T, app: T): T {
  return new Proxy(other, {
    get(target, name) {
      const f: unknown = Reflect.get(target, name);
      if (typeof f !== "function") return f;
      return (...args: unknown[]) => {
        try {
          return Reflect.apply(f, target, args) as unknown;
        } catch (e) {
          console.error(`add-on: ${String(name)} failed:`, e);
          return Reflect.apply(Reflect.get(app, name) as typeof f, app, args) as unknown;
        }
      };
    },
  });
}

/** Puts another instance in an answer's place, before the app renders. */
export function provide(next: Partial<typeof providers>): void {
  if (next.fightView) providers.fightView = guarded(next.fightView, own.fightView);
  if (next.planReader) providers.planReader = guarded(next.planReader, own.planReader);
  if (next.arenaScout) providers.arenaScout = guarded(next.arenaScout, own.arenaScout);
  if (next.moveAdvisor) providers.moveAdvisor = guarded(next.moveAdvisor, own.moveAdvisor);
}
