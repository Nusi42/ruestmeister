/**
 * "May this champion be food?" — the one answer every farm module asks.
 * Precedence (`docs/farm-spec.md`, "The model"): a relic → never; in an
 * app team, a farmer or a goal champion → never; Keep mark → never; Food
 * mark → yes; otherwise the rules, the in-game lock among them. The game
 * refuses a locked champion as material, so the run unlocks one the rules
 * let through right before it uses her up. `why` is a stable key, never text.
 */
import type { FusionRecipe } from "../api";
import { baseTypeId } from "../heroKind";
import { TOP_RANK, type FoodRank, type FoodSettings, type HeroId } from "./model";

/** The planner's view of one champion. The reads ("Reads, points and places" in `docs/farm-spec.md`) map `RosterChamp` onto it. */
export interface FarmChamp {
  id: HeroId;
  typeId: number;
  /** Same champion across ascensions — "last copy" counts by it. */
  baseId: number;
  /** The rank, 1..6. */
  grade: number;
  level: number;
  /** XP gathered inside the current level. */
  xp: number;
  rarity: string;
  affinity: string;
  /** The in-game lock. */
  locked: boolean;
  /** Ascended with potions. */
  ascended: boolean;
  /** Where she is kept. */
  place: "collection" | "vault" | "reserve";
  hasGear: boolean;
  hasRelic: boolean;
  /** In one of the app's saved teams. */
  inTeam: boolean;
  masteries: boolean;
  bookedSkills: boolean;
  empowered: boolean;
  /** Her Food mark (`Tags.marks`); Keep wins when she wears both tags. */
  mark: "keep" | "food" | null;
}

export interface FoodContext {
  farmers: ReadonlySet<HeroId>;
  goalHeroes: ReadonlySet<HeroId>;
  /** Per `baseId`, the copy "last copy" keeps (`bestCopies`). */
  bestCopy: ReadonlyMap<number, HeroId>;
  /** The copies the fusion recipes need (`fusionKeep`). */
  fusionKeep: ReadonlySet<HeroId>;
  /** The champions placed as faction guardians (`LevelingNow.guardians`). */
  guardians: ReadonlySet<HeroId>;
}

/** THE food context: who farms, who is a goal, and the copies the
 *  last-copy, fusion and guardian rules keep. */
export function foodContext(
  roster: readonly FarmChamp[],
  settings: FoodSettings,
  farmers: Iterable<HeroId>,
  goalHeroes: Iterable<HeroId>,
  game: { fusions: readonly FusionRecipe[]; guardians: readonly HeroId[] },
): FoodContext {
  return {
    farmers: new Set(farmers),
    goalHeroes: new Set(goalHeroes),
    bestCopy: bestCopies(roster),
    fusionKeep: fusionKeep(roster, game.fusions, settings.ignoredFusions),
    guardians: new Set(game.guardians),
  };
}

/** Which of two copies is the better one to keep: the higher rank, then the
 *  higher level, then booked skills, then masteries, then the lower id.
 *  Negative when `a` is better. */
const betterCopy = (a: FarmChamp, b: FarmChamp): number => {
  const key = (c: FarmChamp) => [c.grade, c.level, +c.bookedSkills, +c.masteries, -c.id];
  const [x, y] = [key(a), key(b)];
  const i = x.findIndex((v, k) => v !== y[k]);
  return i < 0 ? 0 : y[i]! - x[i]!;
};

/** The copies the fusions not ignored need: per champion, as many as the
 *  recipes name her (a repeatable recipe once), the best copies first.
 *  Matched by base form, so an ascended copy counts. */
export function fusionKeep(
  roster: readonly FarmChamp[],
  fusions: readonly FusionRecipe[],
  ignored: readonly number[],
): Set<HeroId> {
  const need = new Map<number, number>();
  for (const f of fusions) {
    if (ignored.includes(f.outputTypeId)) continue;
    for (const m of f.materials) {
      const base = baseTypeId(m.typeId);
      need.set(base, (need.get(base) ?? 0) + 1);
    }
  }
  const keep = new Set<HeroId>();
  for (const [base, n] of need)
    for (const c of roster
      .filter((c) => c.baseId === base)
      .sort(betterCopy)
      .slice(0, n))
      keep.add(c.id);
  return keep;
}

/** The copy of each champion the "last copy" rule keeps (`betterCopy`).
 *  Every other copy may be food — so with two copies, one always stays. */
export function bestCopies(roster: readonly FarmChamp[]): Map<number, HeroId> {
  const best = new Map<number, FarmChamp>();
  for (const c of roster) {
    const b = best.get(c.baseId);
    if (!b || betterCopy(c, b) < 0) best.set(c.baseId, c);
  }
  return new Map([...best].map(([base, c]) => [base, c.id]));
}

export type NotFood =
  | "locked"
  | "relic"
  | "inTeam"
  | "guardian"
  | "farmer"
  | "goal"
  | "keep"
  | "maxRank"
  | "rankNone"
  | "rarity"
  | "gear"
  | "masteries"
  | "ascended"
  | "collection"
  | "vault"
  | "reserve"
  | "bookedSkills"
  | "empowered"
  | "lastCopy"
  | "fusion";

/** Food, and which kind: `rankUp` is eaten in a rank-up, `xp` is fed whole
 *  for XP. Both are food; only the planner tells
 *  them apart. */
export type FoodVerdict = { ok: true; use: "rankUp" | "xp" } | { ok: false; why: NotFood };

const no = (why: NotFood): FoodVerdict => ({ ok: false, why });

/** The champions that joined the account after the run began (not in
 *  `atStart`), are not allowed yet, and pass the food filters as anyone does. */
export function newFood(
  roster: readonly FarmChamp[],
  atStart: ReadonlySet<HeroId>,
  allowed: ReadonlySet<HeroId>,
  settings: FoodSettings,
  ctx: FoodContext,
): HeroId[] {
  return roster
    .filter((c) => !atStart.has(c.id) && !allowed.has(c.id) && isFood(c, settings, ctx).ok)
    .map((c) => c.id);
}

export function isFood(champ: FarmChamp, settings: FoodSettings, ctx: FoodContext): FoodVerdict {
  const never = settings.never;
  // A relic would go with her.
  if (champ.hasRelic) return no("relic");
  if (never.inTeam && champ.inTeam) return no("inTeam");
  if (never.guardian && ctx.guardians.has(champ.id)) return no("guardian");
  if (ctx.farmers.has(champ.id)) return no("farmer");
  if (ctx.goalHeroes.has(champ.id)) return no("goal");
  if (champ.mark === "keep") return no("keep");
  // ★6 is never rank-up material, Food mark or not: only XP food.
  if (champ.grade < 1 || champ.grade > TOP_RANK) return no("maxRank");
  const use = settings.byRank[champ.grade as FoodRank].use;
  if (champ.grade === TOP_RANK && use !== "xp") return no("maxRank");
  // With the rule off, the rank-up takes her gear off first (the rank-up command).
  if (never.gear && champ.hasGear) return no("gear");
  // The Food mark beats every rule below, the other "never" switches included:
  // the user named this one. On a rank that is not food she is rank-up food.
  if (champ.mark === "food") return { ok: true, use: use === "xp" ? "xp" : "rankUp" };
  if (use === "none") return no("rankNone");
  if (!settings.rarities.includes(champ.rarity)) return no("rarity");
  if (never.locked && champ.locked) return no("locked");
  if (never.masteries && champ.masteries) return no("masteries");
  if (never.ascended && champ.ascended) return no("ascended");
  if (never[champ.place]) return no(champ.place);
  if (never.bookedSkills && champ.bookedSkills) return no("bookedSkills");
  if (never.empowered && champ.empowered) return no("empowered");
  if (settings.lastCopy.includes(champ.rarity) && ctx.bestCopy.get(champ.baseId) === champ.id)
    return no("lastCopy");
  if (never.fusion && ctx.fusionKeep.has(champ.id)) return no("fusion");
  return { ok: true, use };
}
