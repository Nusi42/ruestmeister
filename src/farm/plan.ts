/**
 * The leveling planner (`docs/farm-spec.md`, "The leveling planner"): goals in, a `Bill` out —
 * who levels to what, who ranks up eating whom, what is used up, what is
 * missing, and what it all costs. Greedy, deterministic, pure; every game
 * number comes in through `LevelTables`, none is written here.
 */
import type { BrewXp, FusionRecipe, RankUpJob } from "../api";
import { ascensionOf } from "../heroKind";
import { foodContext, isFood, type FarmChamp } from "./food";
import {
  CHICKEN_RANKS,
  FOOD_RANKS,
  goalHeroIds,
  goalMet,
  ascensionCap,
  isChickenRank,
  maxLevelFor,
  noChickens,
  TOP_RANK,
  type ChickenRank,
  type FoodRank,
  type FoodSettings,
  type HeroId,
  type LevelingGoal,
} from "./model";

export interface LevelTables {
  /** rank → XP from level L to L+1, at index L−1. */
  xpPerLevel: Record<number, number[]>;
  /** rank REACHED → materials it eats (all of the rank below). */
  rankMaterials: Record<number, number>;
  /** rank REACHED → silver. */
  rankSilver: Record<number, number>;
  /** XP one champion earns per battle at this place. */
  xpPerBattle: number;
  energyPerBattle: number;
  /** How many normal battles one battle counts as (a Super Raid 2); missing = 1. */
  times?: number;
  /** The game's rarities, lowest first — the cheapest food is eaten first. */
  rarityOrder: string[];
  /** The game's fusion recipes: the champions they eat are not food. */
  fusions: FusionRecipe[];
  /** The champions placed as faction guardians. */
  guardians: HeroId[];
}

export interface PlanOptions {
  /** The farm's own champions: never food. */
  farmers?: HeroId[];
  /** The confirmed set: nothing outside it is used up (absent = no limit yet). */
  allowed?: ReadonlySet<HeroId>;
  /** Chicken ITEMS held per rank. The caller passes what the run may use. */
  chickensHeld: Record<ChickenRank, number>;
  /** Places leveling at once (the farm's empty places). */
  places: number;
  /** Brews held, by affinity: auto rank-up picks its bases to match them. */
  brews?: Record<string, number>;
  /** Level food to its rank's levelTo beside the goals, and auto rank-up
   *  (its bases level in battle too). "goals": only the food the goals'
   *  rank-ups eat or rank up levels, no auto rank-up. False: no food levels
   *  in battle. Absent: food levels only when there are no goals; auto
   *  rank-up always runs. */
  levelFood?: boolean | "goals";
}

export type LevelWhy = "goal" | "rankUp" | "food";

export interface LevelJob {
  heroId: HeroId;
  affinity: string;
  /** The rank the levels are gained at. */
  grade: number;
  fromLevel: number;
  toLevel: number;
  xp: number;
  /** Battles in ONE place. */
  battles: number;
  why: LevelWhy;
  /** A leveling goal needs it: her own levels, or a base ranked up for her
   *  rank-up. Such jobs take the team's places first (`levelOrder`). */
  forGoal?: boolean;
}

export interface RankJob extends RankUpJob {
  /** Materials nobody could supply (counted in `shortages`). */
  missing: number;
  silver: number;
}

export type Shortage =
  /** ★`grade` food the roster cannot supply nor the bill make. */
  { why: "food"; grade: number; count: number } | { why: "heroGone"; heroId: HeroId };

/** Where the food of one rank comes from, for the goals' rank-ups. */
export interface RankFood {
  grade: number;
  /** Food of this rank the goals eat or rank up. */
  needed: number;
  /** Taken from the food held now. */
  held: number;
  /** Chickens standing in for it. */
  chickens: number;
  /** Ranked up from the rank below by the bill. */
  made: number;
  /** Nobody could supply or make it. */
  missing: number;
}

/** One champion to feed for XP. */
export interface XpFood {
  heroId: HeroId;
  grade: number;
  level: number;
  /** The level it is fed at: above `level` while it still levels first. */
  feedAt: number;
}

export interface Bill {
  levelJobs: LevelJob[];
  rankJobs: RankJob[];
  /** Every champion the bill eats — what the confirm dialog lists. */
  usedUp: HeroId[];
  chickens: Record<ChickenRank, number>;
  shortages: Shortage[];
  /** Per rank, highest first: only ranks the goals need food of. */
  byRank: RankFood[];
  /** The champions the run may feed for XP, cheapest first, without those
   *  that always stay. `feedAdvice` says which go to whom. */
  xpFood: XpFood[];
  totals: { battles: number; energy: number; silver: number };
  /** Every goal is already met (no goals: nobody is left to level). */
  done: boolean;
}

interface HeroState {
  grade: number;
  level: number;
  xp: number;
  affinity: string;
}

export function planLeveling(
  roster: FarmChamp[],
  goals: LevelingGoal[],
  settings: FoodSettings,
  tables: LevelTables,
  opts: PlanOptions,
): Bill {
  const byId = new Map(roster.map((c) => [c.id, c]));
  const ctx = foodContext(roster, settings, opts.farmers ?? [], goalHeroIds(goals), tables);
  const rarity = (c: FarmChamp) => {
    const i = tables.rarityOrder.indexOf(c.rarity);
    return i < 0 ? tables.rarityOrder.length : i;
  };
  // The food, cheapest first: lowest rarity, then `readiness`, then lowest
  // id. `pool` is
  // rank-up food, `xpPool` is fed whole. What the run may not use still
  // counts toward what always stays.
  const foodOf = (use: "rankUp" | "xp") =>
    roster
      .filter((c) => {
        const v = isFood(c, settings, ctx);
        return v.ok && v.use === use;
      })
      .sort(
        (a, b) =>
          rarity(a) - rarity(b) || readiness(a) - readiness(b) || a.level - b.level || a.id - b.id,
      );
  /** Within a rarity, the XP eating her costs: what she still lacks up to
   *  her rank's "Level it to" (battles), and where the rank ranks up, what
   *  she gained past it (a base's progress, lost). A base at the rank's max
   *  level goes last. Without "Level it to" nothing is lacking. */
  const readiness = (c: FarmChamp) => {
    const rule = settings.byRank[c.grade as FoodRank];
    if (rule?.rankUp && c.level >= maxLevelFor(c.grade)) return Infinity;
    const row = tables.xpPerLevel[c.grade] ?? [];
    const xp = (lo: number, hi: number) => {
      let n = 0;
      for (let l = lo; l < hi; l++) n += row[l - 1] ?? 0;
      return n;
    };
    const to = rule?.levelTo ?? 1;
    return c.level < to ? xp(c.level, to) : rule?.rankUp ? xp(to, c.level) : 0;
  };
  const may = (c: FarmChamp) => !opts.allowed || opts.allowed.has(c.id);
  const [allRankUp, allXp] = [foodOf("rankUp"), foodOf("xp")];
  const [pool, xpPool] = [allRankUp.filter(may), allXp.filter(may)];
  const taken = new Set<HeroId>();
  const state = new Map<HeroId, HeroState>();
  // A champion the bill ranks up is food at the rank it reaches only while
  // that rank is rank-up food.
  const free = (g: number) =>
    pool.filter((c) => {
      const now = state.get(c.id)?.grade ?? c.grade;
      return (
        now === g &&
        !taken.has(c.id) &&
        (now === c.grade || settings.byRank[now as FoodRank]?.use === "rankUp")
      );
    });
  /** The food of rank g in the pool that always stays (`keep`, less the
   *  food of that rank the run may not use). */
  const floor = (g: number, all = allRankUp) =>
    Math.max(
      0,
      (settings.byRank[g as FoodRank]?.keep ?? 0) -
        all.filter((c) => c.grade === g && !may(c)).length,
    );

  const done =
    goals.length > 0 &&
    goals.every((goal) => {
      if (goal.kind === "stock") return free(goal.grade).length >= goal.count;
      return goalMet(byId.get(goal.heroId), goal);
    });

  const st = (id: HeroId): HeroState => {
    let s = state.get(id);
    if (!s) {
      const c = byId.get(id)!;
      s = { grade: c.grade, level: c.level, xp: c.xp, affinity: c.affinity };
      state.set(id, s);
    }
    return s;
  };
  const chickenLeft = { ...opts.chickensHeld };
  for (const g of CHICKEN_RANKS) {
    chickenLeft[g] = Math.max(0, chickenLeft[g] - (settings.chickens.keep[g] ?? Infinity));
  }
  const chickens = noChickens();
  const short = new Map<number, number>();
  const byRank = new Map<number, RankFood>();
  const tally = (g: number, k: Exclude<keyof RankFood, "grade" | "needed">) => {
    let r = byRank.get(g);
    if (!r) byRank.set(g, (r = { grade: g, needed: 0, held: 0, chickens: 0, made: 0, missing: 0 }));
    r.needed++;
    r[k]++;
  };
  const levelJobs: LevelJob[] = [];
  const rankJobs: RankJob[] = [];
  const usedUp: HeroId[] = [];

  /** XP from where she stands now to level `top` of her rank. */
  const xpTo = (s: HeroState, top: number) => {
    const row = tables.xpPerLevel[s.grade] ?? [];
    let xp = -s.xp;
    for (let l = s.level; l < top; l++) xp += row[l - 1] ?? 0;
    return Math.max(0, xp);
  };

  /** On while the goals are planned: what they level then is theirs. */
  let forGoal = false;
  const level = (id: HeroId, to: number, why: LevelWhy) => {
    const s = st(id);
    const top = Math.min(to, maxLevelFor(s.grade));
    if (s.level >= top) return;
    const xp = xpTo(s, top);
    const battles = Math.ceil(xp / tables.xpPerBattle);
    levelJobs.push({
      heroId: id,
      affinity: s.affinity,
      grade: s.grade,
      fromLevel: s.level,
      toLevel: top,
      xp,
      battles,
      why,
      // Food leveled to its rank's "level it to" before it is eaten: not
      // what the goal waits for.
      ...(forGoal && why !== "food" && { forGoal: true }),
    });
    s.level = top;
    s.xp = 0;
  };

  /** The cheapest free food of rank g, never past the rank's floor. */
  const pick = (g: number, keep = floor(g)): HeroId | null => {
    const all = free(g);
    const c = all.length > keep ? all[0] : undefined;
    if (!c) return null;
    taken.add(c.id);
    return c.id;
  };

  /** A hero who reaches ★g by the bill: an existing one, else one made. */
  const hero = (g: number): HeroId | null => {
    const held = pick(g);
    if (held !== null) {
      tally(g, "held");
      return held;
    }
    const made = make(g);
    tally(g, made === null ? "missing" : "made");
    return made;
  };

  /** Ranks a ★g−1 up to ★g. ★1 cannot be made: that is the shortage. The
   *  materials are requested even when the base is missing, so the
   *  shortage counts every ★1 the whole tree lacks, not just the first. */
  const make = (g: number): HeroId | null => {
    if (g <= 1) {
      short.set(1, (short.get(1) ?? 0) + 1);
      return null;
    }
    const base = hero(g - 1);
    if (base !== null) level(base, maxLevelFor(g - 1), "rankUp");
    const job = rankUp(base, g);
    return job ? base : null;
  };

  /** One ★g material: chicken (first, if the switch says so) → existing
   *  food → chicken (last) → one made from ★g−1. Chickens and existing food
   *  are within budget and pool; a made one is levelled to its rank's
   *  `levelTo` like any eaten food. */
  const material = (g: number): HeroId | "chicken" | null => {
    const chicken = () => {
      if (!isChickenRank(g) || chickenLeft[g] <= 0) return false;
      chickenLeft[g]--;
      chickens[g]++;
      return true;
    };
    if (settings.chickens.first && chicken()) {
      tally(g, "chickens");
      return "chicken";
    }
    const held = pick(g);
    let id: HeroId | "chicken" | null;
    if (held !== null) {
      tally(g, "held");
      id = held;
    } else if (!settings.chickens.first && chicken()) {
      tally(g, "chickens");
      id = "chicken";
    } else {
      id = make(g);
      tally(g, id === null ? "missing" : "made");
    }
    if (id === null || id === "chicken") return id;
    const to = g <= 5 ? settings.byRank[g as FoodRank].levelTo : null;
    // Food levels in battle only where it has a place (`levelFood`, true
    // or "goals").
    if (to !== null && opts.levelFood !== false) level(id, to, "food");
    usedUp.push(id);
    return id;
  };

  /** Ranks `id` (null = the base itself is missing) to ★g. Emitted even with
   *  `missing` materials, so the Missing column says what the goal lacks. */
  const rankUp = (id: HeroId | null, g: number): RankJob | null => {
    const job: RankJob = {
      heroId: id ?? -1,
      toGrade: g,
      materials: [],
      chickens: 0,
      missing: 0,
      silver: tables.rankSilver[g] ?? 0,
    };
    for (let i = 0; i < (tables.rankMaterials[g] ?? 0); i++) {
      const m = material(g - 1);
      if (m === "chicken") job.chickens++;
      else if (m === null) job.missing++;
      else job.materials.push(m);
    }
    if (id === null) return null;
    rankJobs.push(job);
    Object.assign(st(id), { grade: g, level: 1, xp: 0 });
    return job;
  };

  const shortages: Shortage[] = [];
  forGoal = true;
  for (const goal of goals) {
    if (goal.kind === "stock") {
      let have = 0;
      // A stock is kept, not eaten: the floor does not limit it.
      while (have < goal.count && pick(goal.grade, 0) !== null) {
        tally(goal.grade, "held");
        have++;
      }
      for (; have < goal.count; have++)
        tally(goal.grade, make(goal.grade) === null ? "missing" : "made");
      continue;
    }
    if (!byId.has(goal.heroId)) {
      shortages.push({ why: "heroGone", heroId: goal.heroId });
      continue;
    }
    for (let g = st(goal.heroId).grade; g < goal.grade; g++) {
      level(goal.heroId, maxLevelFor(g), "goal");
      rankUp(goal.heroId, g + 1);
    }
    level(goal.heroId, goal.level, "goal");
  }
  forGoal = false;
  // Auto rank-up, the lowest rank first so what it makes can rank up again:
  // while the free food of a ticked rank, past its floor, holds a base and
  // its materials (chickens within their floor count), rank one up.
  const brewsHeld = opts.brews ?? {};
  const basesOf = new Map<string, number>();
  const autoRankUp = opts.levelFood === undefined || opts.levelFood === true;
  for (const g of autoRankUp ? ([1, 2, 3, 4, 5] as const) : []) {
    const rule = settings.byRank[g];
    const eats = tables.rankMaterials[g + 1] ?? 0;
    if (rule.use !== "rankUp" || !rule.rankUp || eats <= 0) continue;
    for (;;) {
      const spare = free(g).length - floor(g);
      const chick = isChickenRank(g) ? chickenLeft[g] : 0;
      if (spare < 1 || spare - 1 + chick < eats) break;
      const base = chooseBase(g);
      taken.add(base.id);
      level(base.id, maxLevelFor(g), "rankUp");
      rankUp(base.id, g + 1);
      basesOf.set(base.affinity, (basesOf.get(base.affinity) ?? 0) + 1);
      // Ranked up, she is food of the next rank again.
      taken.delete(base.id);
    }
  }

  /** The base of the next rank-up: the affinity with the most brews held
   *  per base it already has (spread evenly without brews), then the one
   *  closest to max level. */
  function chooseBase(g: number): FarmChamp {
    const score = (c: FarmChamp) =>
      ((brewsHeld[c.affinity] ?? 0) + 1) / (1 + (basesOf.get(c.affinity) ?? 0));
    const xp = (c: FarmChamp) => xpTo(st(c.id), maxLevelFor(g));
    return free(g).reduce((best, c) =>
      score(c) > score(best) || (score(c) === score(best) && xp(c) < xp(best)) ? c : best,
    );
  }

  // Level up food: after the goals, the farm's empty places level the food
  // to its rank's levelTo (Champion Training points), which is what
  // `allMaxLevel` waits for. XP food with a level set is leveled too, then
  // fed.
  const levelsFood = opts.levelFood === undefined ? goals.length === 0 : opts.levelFood === true;
  if (levelsFood) {
    for (const c of [...pool, ...xpPool]) {
      if (taken.has(c.id)) continue;
      const to = settings.byRank[st(c.id).grade as FoodRank]?.levelTo ?? null;
      if (to !== null) level(c.id, to, "food");
    }
  }
  for (const [grade, count] of short) shortages.push({ why: "food", grade, count });
  const xpFood = FOOD_RANKS.flatMap((g) => {
    const own = xpPool.filter((c) => c.grade === g);
    const to = levelsFood ? settings.byRank[g].levelTo : null;
    return own.slice(0, Math.max(0, own.length - floor(g, allXp))).map((c) => ({
      heroId: c.id,
      grade: g,
      level: c.level,
      feedAt: Math.max(c.level, Math.min(to ?? 0, maxLevelFor(g))),
    }));
  });

  // The run stops at a rank-up it cannot make (food or chickens short): that
  // rank-up's silver and the levels after it are never spent, so the bill
  // neither lists those levels nor counts either. Rank jobs come in the order they can be made (materials first).
  const reach = new Map(roster.map((c) => [c.id, c.grade]));
  for (const r of rankJobs) {
    const at = r.toGrade - 1;
    if (!r.missing && reach.get(r.heroId) === at && r.materials.every((m) => reach.get(m) === at))
      reach.set(r.heroId, r.toGrade);
  }
  const played = levelJobs.filter((j) => (reach.get(j.heroId) ?? 0) >= j.grade);
  const { battles, energy } = levelTotals(played, tables, opts.places);
  return {
    levelJobs: played,
    rankJobs,
    usedUp,
    chickens,
    shortages,
    byRank: [...byRank.values()].sort((a, b) => b.grade - a.grade),
    xpFood,
    totals: {
      battles,
      energy,
      // Silver too stops at the rank-up the run cannot make.
      silver: rankJobs
        .filter((j) => (reach.get(j.heroId) ?? 0) >= j.toGrade)
        .reduce((n, j) => n + j.silver, 0),
    },
    done: goals.length > 0 ? done : levelJobs.length === 0 && rankJobs.length === 0,
  };
}

/** The battles and energy the XP of `jobs` takes, one battle leveling every
 *  place at once.
 *  ponytail: battles assume every place is busy every battle; rank-ups
 *  between jobs can leave places idle, so this is the floor, not a promise. */
export function levelTotals(
  jobs: readonly Pick<LevelJob, "xp">[],
  tables: Pick<LevelTables, "xpPerBattle" | "energyPerBattle" | "times">,
  places: number,
): { battles: number; energy: number } {
  const per = Math.max(1, places);
  const times = tables.times ?? 1;
  const sum = (f: (xp: number) => number) => Math.ceil(jobs.reduce((n, j) => n + f(j.xp), 0) / per);
  // The run ends a job on a normal battle where that is enough, so the
  // energy counts in normal battles.
  return {
    battles: sum((xp) => Math.ceil(xp / tables.xpPerBattle)),
    energy:
      sum((xp) => Math.ceil((xp * times) / tables.xpPerBattle)) * (tables.energyPerBattle / times),
  };
}

/** The XP the bill levels one champion by at one rank. */
interface XpJob {
  heroId: HeroId;
  affinity: string;
  grade: number;
  /** The level the XP ends at. */
  toLevel: number;
  xp: number;
  why: LevelWhy;
  forGoal?: boolean;
}

/** The bill's leveling per champion and rank, and which of it can be gained
 *  now: at the rank she holds (`grades`; without it, her lowest rank in the
 *  bill). */
function xpJobs(bill: Bill, grades?: ReadonlyMap<HeroId, number>): { jobs: XpJob[]; now: XpJob[] } {
  const jobs: XpJob[] = [];
  const lowest = new Map<HeroId, number>();
  for (const j of bill.levelJobs) {
    const same = jobs.find((x) => x.heroId === j.heroId && x.grade === j.grade);
    if (same) {
      same.xp += j.xp;
      same.toLevel = Math.max(same.toLevel, j.toLevel);
      if (j.forGoal) same.forGoal = true;
    } else
      jobs.push({
        heroId: j.heroId,
        affinity: j.affinity,
        grade: j.grade,
        toLevel: j.toLevel,
        xp: j.xp,
        why: j.why,
        ...(j.forGoal && { forGoal: true }),
      });
    lowest.set(j.heroId, Math.min(lowest.get(j.heroId) ?? 99, j.grade));
  }
  const now = jobs.filter(
    (j) => j.grade === lowest.get(j.heroId) && (grades?.get(j.heroId) ?? j.grade) === j.grade,
  );
  return { jobs, now };
}

export interface FeedInput {
  /** Rank → the XP a champion gives as food, at level − 1. */
  foodXp: Record<number, number[]>;
  /** Rank → the silver feeding one takes. */
  foodSilver: Record<number, number>;
  /** The most XP the last champion fed may waste, in percent of the XP
   *  needed (`FoodSettings.xpWasteMax`). */
  wasteMax: number;
  /** XP the farm earns per energy over every place. */
  xpPerEnergy: number;
  grades?: ReadonlyMap<HeroId, number>;
  /** The silver the account holds: the plan spends no more. */
  silver?: number | null;
  /** The whole bill, later ranks and food still leveling too: whom the run
   *  may feed. Without it, what can be fed now. */
  all?: boolean;
}

/** The champions fed to one champion at one rank. */
export interface FeedRow {
  heroId: HeroId;
  grade: number;
  /** XP needed at that rank, and what the food adds of it. */
  xp: number;
  gained: number;
  food: HeroId[];
  energySaved: number;
  silver: number;
}

const FEED_ORDER: readonly LevelWhy[] = ["goal", "rankUp", "food"];

/** Who is fed to whom: the goals first, then the champions to rank up, then
 *  food that levels. Each takes the food that gives most while all of its
 *  XP counts, then one more that wastes least: within `wasteMax`, or a ★1,
 *  which is free. The rest is for brews and battles.
 *  ponytail: greedy; an exact fit could waste less. */
export function feedAdvice(bill: Bill, input: FeedInput): FeedRow[] {
  const { jobs, now } = xpJobs(bill, input.grades);
  const isXpFood = new Set(bill.xpFood.map((f) => f.heroId));
  const left = bill.xpFood
    .filter((f) => input.all || f.level >= f.feedAt)
    .map((f) => ({ ...f, xp: input.foodXp[f.grade]?.[f.feedAt - 1] ?? 0 }))
    .filter((f) => f.xp > 0)
    .sort((a, b) => b.xp - a.xp);
  let purse = input.silver ?? Infinity;
  const rows: FeedRow[] = [];
  const targets = (input.all ? jobs : now)
    .filter((j) => j.xp > 0 && !isXpFood.has(j.heroId))
    .sort((a, b) => FEED_ORDER.indexOf(a.why) - FEED_ORDER.indexOf(b.why));
  for (const j of targets) {
    const row: FeedRow = {
      heroId: j.heroId,
      grade: j.grade,
      xp: j.xp,
      gained: 0,
      food: [],
      energySaved: 0,
      silver: 0,
    };
    const give = (f: (typeof left)[number]) => {
      const silver = input.foodSilver[f.grade] ?? 0;
      if (silver > purse) return;
      purse -= silver;
      left.splice(left.indexOf(f), 1);
      row.food.push(f.heroId);
      row.silver += silver;
      row.gained = Math.min(j.xp, row.gained + f.xp);
    };
    for (const f of [...left]) if (f.xp <= j.xp - row.gained) give(f);
    const need = j.xp - row.gained;
    const last =
      need > 0 ? left.filter((f) => f.xp > need).sort((a, b) => a.xp - b.xp)[0] : undefined;
    if (last && (last.grade === 1 || last.xp - need <= (j.xp * input.wasteMax) / 100)) give(last);
    if (!row.food.length) continue;
    row.energySaved = row.gained / input.xpPerEnergy;
    rows.push(row);
  }
  return rows;
}

/** The bill once `rows` are fed or brewed: what battles still level. */
export const afterFeeding = (
  bill: Bill,
  rows: readonly Pick<FeedRow, "heroId" | "grade" | "gained">[],
): Bill => {
  const fed = new Map(rows.map((r) => [`${r.heroId}:${r.grade}`, r.gained]));
  return {
    ...bill,
    levelJobs: bill.levelJobs.flatMap((j) => {
      const key = `${j.heroId}:${j.grade}`;
      const take = Math.min(j.xp, fed.get(key) ?? 0);
      fed.set(key, (fed.get(key) ?? 0) - take);
      return take === j.xp && take > 0 ? [] : [{ ...j, xp: j.xp - take }];
    }),
  };
};

export interface BrewInput {
  /** XP one place earns per energy here, WITHOUT the boost. */
  xpPerEnergy: number;
  /** XP Boost's factor while it is on (×2 expected), 1 while off. */
  boost: number;
  /** Places leveling at once: one battle levels them all. */
  places: number;
  /** Brews held, by affinity. */
  stock: Record<string, number>;
  /** Of each affinity, the brews never to use; null or none: all. */
  keep: Record<string, number | null>;
  brew: BrewXp;
  /** False: only brews of the champion's own affinity. */
  otherAffinity: boolean;
  /** One last brew may go past the top level while the XP it loses stays
   *  within this percent of the XP needed (`FoodSettings.xpWasteMax`).
   *  Absent: none. */
  wasteMax?: number;
  /** XP Barrels: held, never to use (null: all), silver each, and the
   *  lowest rank top level one may fill. Null: none to use. */
  barrels: { held: number; keep: number | null; silver: number; fromLevel: number } | null;
  /** Who gets no XP Barrel: an event target needs less than the whole rank. */
  noBarrel?: ReadonlySet<HeroId>;
  /** The rank each champion holds now. XP the bill gains at another rank
   *  waits for a rank-up. Without it, her lowest rank in the bill counts. */
  grades?: ReadonlyMap<HeroId, number>;
  /** The silver the account holds: the plan spends no more. Null or absent:
   *  no limit. */
  silver?: number | null;
  /** What the running events pay: the brews go where they score most. Absent:
   *  no event pays for levels, and the biggest need goes first. */
  scoring?: { points: LevelPoints; xpPerLevel: Record<number, number[]> };
}

/** The event points of one level-up of a champion at `grade`, and of the
 *  rank-up from it. */
export type LevelPoints = (heroId: HeroId, grade: number) => { level: number; rankUp: number };

/** How many levels below `toLevel` the last `xp` XP covers, parts of a level
 *  included. */
function levelsOf(row: readonly number[], toLevel: number, xp: number): number {
  let levels = 0;
  for (let l = toLevel - 1; l >= 1 && xp > 0; l--) {
    const cost = row[l - 1] ?? 0;
    if (cost > xp) return levels + xp / cost;
    xp -= cost;
    levels += 1;
  }
  return levels;
}

/** Brews of one affinity, or XP Barrels (`affinity` null), for one
 *  champion. A champion may have two brew rows: her own affinity's, then
 *  another's. */
export interface BrewRow {
  heroId: HeroId;
  affinity: string | null;
  /** The rank the XP is gained at: the one she holds. */
  grade: number;
  /** XP she needs at that rank. */
  xp: number;
  brews: number;
  /** The XP the brews add at that rank: what is not lost past the top. */
  gained: number;
  /** Energy the farm no longer spends: the XP over every place at once. */
  energySaved: number;
  silver: number;
}

/** What one brew is worth in energy for one place. Under XP Boost battles
 *  pay more, so a brew is worth less. */
export const brewWorth = (brewXp: number, xpPerEnergy: number, boost: number): number =>
  brewXp / (xpPerEnergy * boost);

/** The brews and XP Barrels that leave the least energy to spend, for every
 *  champion the bill levels (goal or food) at the rank she holds.
 *  Brews: own affinity first (a brew gives most there), then the other
 *  affinities' to the XP still needed, the affinity with most left first.
 *  Within each, brew by brew to the champion it scores the most event points
 *  on: low levels cost little XP and pay the same, so brews spread. The energy
 *  saved is the same in any order. Without points the biggest need goes first.
 *  Whole brews, then at most one more that passes the rank's top level
 *  while the XP it loses stays within `wasteMax` (the rest is lost).
 *  A barrel fills one rank to its top: it goes where it adds the most XP
 *  the brews leave. That may be a later rank of the bill, so it waits
 *  for that rank-up. Nothing goes below what always stays.
 *  ponytail: greedy. */
export function brewAdvice(bill: Bill, input: BrewInput): BrewRow[] {
  const { jobs, now } = xpJobs(bill, input.grades);
  const perEnergy = input.xpPerEnergy * input.boost * Math.max(1, input.places);
  const spare = () =>
    new Map(
      Object.entries(input.stock).map(([a, n]) => [a, Math.max(0, n - (input.keep[a] ?? n))]),
    );

  const { scoring } = input;
  /** The event points a brew of `xp` scores on a champion with `need` XP left,
   *  given how many brews they may still drink. Enough to reach a rank-up that
   *  is ready but for the level: its points count too, shared by the XP up to
   *  it. */
  const worth = (j: XpJob, need: number, xp: number): ((held: number) => number) => {
    if (!scoring || need <= 0) return () => 0;
    const pays = scoring.points(j.heroId, j.grade);
    const row = scoring.xpPerLevel[j.grade] ?? [];
    const all = levelsOf(row, j.toLevel, need);
    const next = pays.level * (all - levelsOf(row, j.toLevel, need - xp));
    const ready =
      j.toLevel === maxLevelFor(j.grade) &&
      bill.rankJobs.some(
        (r) => r.heroId === j.heroId && r.toGrade === j.grade + 1 && r.missing === 0,
      );
    if (!ready) return () => next;
    const shared = ((pays.level * all + pays.rankUp) * Math.min(xp, need)) / need;
    return (held) => (held >= Math.floor(need / xp) ? Math.max(next, shared) : next);
  };

  const pour = (targets: XpJob[], silver: number) => {
    const left = spare();
    let purse = silver;
    const heroes = [...targets]
      .sort((a, b) => b.xp - a.xp || a.heroId - b.heroId)
      .map((j) => ({ ...j, need: j.xp }));
    const rows: BrewRow[] = [];
    type Hero = (typeof heroes)[number];
    /** One brew; `used` is the XP of it that is not lost. */
    const give = (h: Hero, affinity: string, used: number) => {
      left.set(affinity, (left.get(affinity) ?? 0) - 1);
      purse -= input.brew.silver;
      h.need -= used;
      let row = rows.find((r) => r.heroId === h.heroId && r.affinity === affinity);
      if (!row) {
        row = {
          heroId: h.heroId,
          affinity,
          grade: h.grade,
          xp: h.xp,
          brews: 0,
          gained: 0,
          energySaved: 0,
          silver: 0,
        };
        rows.push(row);
      }
      row.brews += 1;
      row.gained += used;
      row.energySaved += used / perEnergy;
      row.silver += input.brew.silver;
    };
    const heldOf = (affinity: string) => left.get(affinity) ?? 0;
    /** Whole brews of `xp` each, one by one to whom they are worth most:
     *  `held` are those a champion may drink, `pick` the affinity of the next. */
    const spread = (xp: number, held: (h: Hero) => number, pick: (h: Hero) => string) => {
      const worths = new Map(heroes.map((h) => [h, worth(h, h.need, xp)]));
      while (purse >= input.brew.silver) {
        let best: { h: Hero; scores: number } | undefined;
        for (const h of heroes) {
          // Asked anew each time: the others drink from the same brews.
          const may = h.need >= xp ? held(h) : 0;
          const scores = may > 0 ? worths.get(h)!(may) : -1;
          if (may > 0 && (!best || scores > best.scores)) best = { h, scores };
        }
        if (!best) break;
        const { h } = best;
        give(h, pick(h), xp);
        worths.set(h, worth(h, h.need, xp));
      }
    };
    spread(
      input.brew.ownAffinity,
      (h) => heldOf(h.affinity),
      (h) => h.affinity,
    );
    if (input.otherAffinity)
      spread(
        input.brew.xp,
        (h) => [...left].reduce((n, [a, held]) => (a === h.affinity ? n : n + held), 0),
        (h) =>
          // The one she drinks already while it lasts: fewer rows.
          rows.find(
            (r) =>
              r.heroId === h.heroId && r.affinity !== h.affinity && heldOf(r.affinity ?? "") > 0,
          )?.affinity ??
          [...left]
            .filter(([a]) => a !== h.affinity)
            .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0]![0],
      );
    // One last brew past the top: the smallest that fills the rest, if the
    // XP it loses is within the limit. Only the XP used saves energy.
    const lastWorth = new Map(heroes.map((h) => [h, worth(h, h.need, input.brew.ownAffinity)(1)]));
    for (const h of [...heroes].sort((a, b) => lastWorth.get(b)! - lastWorth.get(a)!)) {
      if (h.need <= 0 || purse < input.brew.silver) continue;
      const last = [...left]
        .filter(([a, n]) => n > 0 && (a === h.affinity || input.otherAffinity))
        .map(([a]) => ({ a, xp: a === h.affinity ? input.brew.ownAffinity : input.brew.xp }))
        .filter((b) => b.xp > h.need && b.xp - h.need <= (h.xp * (input.wasteMax ?? 0)) / 100)
        .sort((a, b) => a.xp - b.xp || a.a.localeCompare(b.a))[0];
      if (last) give(h, last.a, h.need);
    }
    return { rows, needs: new Map(heroes.map((h) => [h.heroId, h.need])) };
  };

  // Within the silver held: the most energy per silver first, a row cut
  // short where the silver runs out. Rows keep their order.
  const fit = (rows: BrewRow[]): BrewRow[] => {
    if (input.silver == null) return rows;
    let left = input.silver;
    const cut = new Map<BrewRow, BrewRow>();
    const rate = (r: BrewRow) => (r.silver > 0 ? r.energySaved / r.silver : Infinity);
    for (const r of [...rows].sort((a, b) => rate(b) - rate(a))) {
      const each = r.silver / r.brews;
      const n = each > 0 ? Math.min(r.brews, Math.floor(left / each)) : r.brews;
      if (n <= 0) continue;
      left -= n * each;
      const part = n / r.brews;
      cut.set(r, {
        ...r,
        brews: n,
        gained: r.gained * part,
        energySaved: r.energySaved * part,
        silver: n * each,
      });
    }
    return rows.flatMap((r) => cut.get(r) ?? []);
  };
  const saved = (rows: BrewRow[]) => rows.reduce((n, r) => n + r.energySaved, 0);

  const purse = input.silver ?? Infinity;
  const brewsOnly = pour(now, purse);
  const barrels = input.barrels;
  const spareBarrels = barrels ? Math.max(0, barrels.held - (barrels.keep ?? barrels.held)) : 0;
  if (!barrels || spareBarrels === 0) return fit(brewsOnly.rows);
  // What a barrel adds: at the rank she holds, the XP the brews leave; at a
  // later rank, its whole XP (the brews are not planned that far).
  const gain = (j: XpJob) => (now.includes(j) ? (brewsOnly.needs.get(j.heroId) ?? 0) : j.xp);
  const barreled = jobs
    .filter(
      (j) =>
        gain(j) > 0 &&
        maxLevelFor(j.grade) >= barrels.fromLevel &&
        // A barrel fills the whole rank: not for a goal that stops below it.
        j.toLevel >= maxLevelFor(j.grade) &&
        !input.noBarrel?.has(j.heroId),
    )
    .sort((a, b) => gain(b) - gain(a) || a.heroId - b.heroId)
    .slice(0, spareBarrels)
    .filter((j) => now.includes(j));
  const rows: BrewRow[] = barreled.map((j) => ({
    heroId: j.heroId,
    affinity: null,
    grade: j.grade,
    xp: j.xp,
    brews: 1,
    gained: j.xp,
    energySaved: j.xp / perEnergy,
    silver: barrels.silver,
  }));
  // The brews again, for everyone the barrels leave. Short of silver, the
  // plan without barrels may save more.
  const rest = now.filter((j) => !barreled.includes(j));
  const brewed = pour(rest, purse - barrels.silver * rows.length).rows;
  const withBarrels = fit([...rows, ...brewed]);
  const without = fit(brewsOnly.rows);
  return saved(without) > saved(withBarrels) ? without : withBarrels;
}

/** The brews and XP Barrels the run pours over the whole bill: `brewAdvice`
 *  at each rank of it, the lowest first, from what the ranks below left
 *  (the run brews again after each rank-up). What the outlook counts;
 *  the Brew button and the run itself ask `brewAdvice` for the rank held. */
export function brewAdviceAll(bill: Bill, input: BrewInput): BrewRow[] {
  const rows: BrewRow[] = [];
  let { stock, barrels, silver } = input;
  for (const g of [...new Set(bill.levelJobs.map((j) => j.grade))].sort((a, b) => a - b)) {
    const levelJobs = bill.levelJobs.filter((j) => j.grade >= g);
    const got = brewAdvice(
      { ...bill, levelJobs },
      { ...input, stock, barrels, silver, grades: new Map(levelJobs.map((j) => [j.heroId, g])) },
    );
    for (const r of got) {
      if (r.affinity == null) barrels = barrels && { ...barrels, held: barrels.held - r.brews };
      else stock = { ...stock, [r.affinity]: (stock[r.affinity] ?? 0) - r.brews };
      if (silver != null) silver -= r.silver;
    }
    rows.push(...got);
  }
  return rows;
}

/** Food in the order a run levels it: the lowest rank first, and within a
 *  rank the affinities taking turns. Food leveled part way then spans every
 *  affinity, so brews of each still find a champion they suit later. */
export function mixAffinities<T extends { grade: number; affinity: string }>(jobs: T[]): T[] {
  const out: T[] = [];
  for (const grade of [...new Set(jobs.map((j) => j.grade))].sort((a, b) => a - b)) {
    const lanes = new Map<string, T[]>();
    for (const j of jobs)
      if (j.grade === grade) {
        const lane = lanes.get(j.affinity);
        if (lane) lane.push(j);
        else lanes.set(j.affinity, [j]);
      }
    for (let i = 0; out.length < jobs.length; i++) {
      const turn = [...lanes.values()].flatMap((l) => (l[i] ? [l[i]!] : []));
      if (!turn.length) break;
      out.push(...turn);
    }
  }
  return out;
}

/** Who takes the team's places, in order: first every job a leveling goal
 *  needs, so the goals are reached before the run ends where they can be;
 *  then the food, each part in `mixAffinities` order. Food takes the places
 *  the goals leave free. */
export function levelOrder<T extends { grade: number; affinity: string; forGoal?: boolean }>(
  jobs: T[],
): T[] {
  return [
    ...mixAffinities(jobs.filter((j) => j.forGoal)),
    ...mixAffinities(jobs.filter((j) => !j.forGoal)),
  ];
}

/** What one ascension step of a goal champion waits for, or what it costs. */
export type AscendStep =
  | { to: number; cost: Record<string, number> }
  | { to: number; wait: "rank" | "potions" | "unknown" };

type ChampGoal = Extract<LevelingGoal, { kind: "champion" }>;

/** The ascension a goal takes its champion to: what it asks, never past what
 *  the goal's rank allows nor her type's top (`steps`: her type's costs from
 *  ascension 0; null: not read). */
const ascendWant = (
  c: { grade: number },
  goal: ChampGoal,
  steps: readonly Record<string, number>[] | null,
): number =>
  Math.min(
    goal.ascension ?? 0,
    steps?.length ?? TOP_RANK,
    ascensionCap(Math.max(c.grade, goal.grade)),
  );

/**
 * The next ascension step a goal asks of its champion, or null when none:
 * no ascension asked, or she stands at it (`ascendWant`). A step is one
 * ascension up and never above her rank now. `held`: the account's
 * resources by the game's id.
 */
export function ascendStep(
  c: { grade: number; typeId: number },
  goal: ChampGoal,
  steps: readonly Record<string, number>[] | null,
  held: Readonly<Record<string, number>> | null,
): AscendStep | null {
  const now = ascensionOf(c.typeId);
  if (now >= ascendWant(c, goal, steps)) return null;
  const to = now + 1;
  if (ascensionCap(c.grade) < to) return { to, wait: "rank" };
  const cost = steps?.[now];
  if (!cost || !held) return { to, wait: "unknown" };
  return Object.entries(cost).every(([id, n]) => (held[id] ?? 0) >= n)
    ? { to, cost }
    : { to, wait: "potions" };
}

/** Every potion the goal's ascension still takes, from where she stands to
 *  `ascendWant`, by the game's id. */
export function ascendTotal(
  c: { grade: number; typeId: number },
  goal: ChampGoal,
  steps: readonly Record<string, number>[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (let a = ascensionOf(c.typeId); a < ascendWant(c, goal, steps); a++)
    for (const [id, n] of Object.entries(steps[a]!)) out[id] = (out[id] ?? 0) + n;
  return out;
}
