/**
 * The forecast's run, played ahead battle by battle (`docs/farm-spec.md`,
 * "The forecast"): what `farmTake` shows before the start comes from here,
 * capped or not. Each battle decides as the run's look does (`run.tsx`):
 * every ready rank-up, the stop rules on the counters so far, the energy
 * limit, the team in `levelOrder`, Super Raid or a normal battle, and with
 * the Run card's step down the cheaper stage `stepDown` picks. The stage
 * played then adds its energy, XP, silver, drops and event points (its
 * battle points, and the plan's for the levels and rank-ups it brings).
 * Every stop line and milestone count reads the same battles (`reachedAt`,
 * `eventReach`). Pure.
 */
import { raidTimes } from "../placeCost";
import type { FarmChamp } from "./food";
import { hasStop, noChickens, type ChickenRank, type HeroId, type StopRule } from "./model";
import { levelOrder, type Bill, type RankJob } from "./plan";
import type { Reach } from "./points";
import { stepDown, type StageGives } from "./stepDown";
import { firstMet, oneBattleEnds, ZERO_COUNTERS, type EventNow, type StopCounters } from "./stop";

export interface PlayInput {
  /** What battles level: the plan after the feeds and brews before them.
   *  Null: nobody levels in battle, the farm's own play. */
  bill: Bill | null;
  roster: readonly FarmChamp[];
  /** Places leveling at once. */
  places: number;
  /** The farm's own champions: they play every battle without a place. */
  farmers: readonly HeroId[];
  /** They play on once nobody is left to level (`playsOn`). */
  playsOn: boolean;
  /** What a Super Raid counts as (`raidFactor`); 1 without. */
  raid: number;
  /** One normal battle at the farm's own stage. */
  here: StageGives;
  /** The stages a battle may step down to; empty with the setting off. */
  lower: readonly StageGives[];
  /** The run's stop rules (`farmStops`). */
  rules: readonly StopRule[];
  events: readonly EventNow[];
  goalsTotal: number;
  /** The event points these level-ups and rank-ups score, by event id
   *  (`farmScore`'s plan); null: not known. Absent: they score none. */
  planPoints?: (b: Pick<Bill, "levelJobs" | "rankJobs">) => Record<number, number | null>;
  /** The run's energy limit; null: none. */
  limit: number | null;
}

/** What the battles brought since the start: silver, drops by the game's id,
 *  event points by event id (null: not known from that battle on). */
export interface Gains {
  silver: number;
  potions: Record<string, number>;
  points: Record<number, number | null>;
}

/** One battle the forecast plays: the stage, the normal battles it counts,
 *  and what all battles brought through this one. */
export interface PlayedBattle {
  stage: StageGives;
  times: number;
  got: Gains;
}

export interface Played {
  /** Every battle played, in order: through the run's end and the plan's,
   *  and on as far as a stop rule or an event milestone not reached yet
   *  needs, while the farm's stage still brings what it counts. */
  battles: PlayedBattle[];
  /** How many of them the run plays before its first stop; null: nothing
   *  counts its end. */
  run: number | null;
  /** How many of them the plan's leveling takes, or as far as the cap gets. */
  plan: number;
  /** What ends the plan before it is done: the energy limit or a Battles rule. */
  cap: "energy" | "battles" | null;
  /** The bill as far as the cap gets (what it levels, ranks up, uses up);
   *  null without a cap. */
  capped: Bill | null;
}

/** No run plays this many: past it the forecast gives up (a guard only). */
const MOST = 100_000;

const isEventRule = (r: StopRule): r is Extract<StopRule, { eventId: number }> =>
  r.kind === "eventPoints" || r.kind === "eventTarget";

/** A record's value for `id`: 0 where it has none, null where not known. */
const valueOf = (rec: Readonly<Record<number, number | null>>, id: number): number | null =>
  id in rec ? rec[id]! : 0;

export function playRun(p: PlayInput): Played {
  const { bill, here } = p;
  const grade = new Map(p.roster.map((c) => [c.id, c.grade]));
  // `fed`: the normal battles (a Super Raid counts its times) that gave the
  // job XP, each at the stage it played.
  const jobs = (bill?.levelJobs ?? []).map((job) => ({ job, got: 0, fed: 0 }));
  const gone = new Set<HeroId>();
  const ranked = new Set<RankJob>();
  const left = (j: (typeof jobs)[number]) => j.job.xp - j.got;
  const byHero = new Map<HeroId, typeof jobs>();
  for (const j of jobs) byHero.set(j.job.heroId, [...(byHero.get(j.job.heroId) ?? []), j]);
  const nowOf = (id: HeroId) =>
    (byHero.get(id) ?? []).filter((j) => j.job.grade === grade.get(id) && left(j) > 0);
  const ready = (r: RankJob) =>
    r.heroId !== -1 &&
    r.missing === 0 &&
    !ranked.has(r) &&
    !gone.has(r.heroId) &&
    grade.get(r.heroId) === r.toGrade - 1 &&
    !nowOf(r.heroId).length &&
    r.materials.every((m) => !gone.has(m) && grade.get(m) === r.toGrade - 1 && !nowOf(m).length);
  const farmers = new Set(p.farmers);
  // Without a plan the farm plays on whoever fields (`run.tsx`, step 4; an
  // empty team is `idleWhy`'s); after a plan its own play on only by `playsOn`.
  const playOn = !bill || (p.farmers.length > 0 && p.playsOn);
  const events = p.events.map((e) => ({ ...e }));
  const start = new Map(events.map((e) => [e.id, e.points]));
  // What the battles brought, summed whole and read to a millionth: a
  // per-battle average that is a fraction must still add up to a target on
  // the battle that reaches it (47 drops at 0.1175 a win in 400 wins).
  const raw = new Map<string, number>();
  const grow = (key: string, by: number) => {
    const sum = (raw.get(key) ?? 0) + by;
    raw.set(key, sum);
    return Math.round(sum * 1e6) / 1e6;
  };
  const got: Gains = {
    silver: 0,
    potions: {},
    points: Object.fromEntries(events.map((e) => [e.id, 0])),
  };
  const addPoints = (id: number, by: number | null) => {
    if (by === 0) return;
    got.points[id] = got.points[id] == null || by == null ? null : grow(`event ${id}`, by);
  };
  // The points a level job scores per XP, its levels spread over its XP, and
  // a rank-up's when it is made (`farmScore`'s plan, job by job).
  const score = (levelJobs: Bill["levelJobs"], rankJobs: RankJob[]) =>
    p.planPoints?.({ levelJobs, rankJobs }) ?? {};
  const perXp = new Map(jobs.map((j) => [j, score([j.job], [])]));
  const rankPoints = new Map((bill?.rankJobs ?? []).map((r) => [r, score([], [r])]));
  // An event that is over or gone ends the run at once there; the forecast
  // counts what it can, as `energyNeeded` does.
  let rules = p.rules.filter(
    (r) => !isEventRule(r) || events.some((e) => e.id === r.eventId && !e.ended),
  );
  // The fewest battles a Battles rule allows: they end the plan too.
  const most = Math.min(...rules.flatMap((r) => (r.kind === "battles" ? [r.count] : [])));
  const oneLevels = hasStop(rules, "goalsMet") || hasStop(rules, "allMaxLevel");
  const c: StopCounters = { ...ZERO_COUNTERS, goalsTotal: p.goalsTotal, potionsGained: {} };
  const one = {
    points: Object.fromEntries(
      Object.entries(here.points).flatMap(([id, v]) => (v == null ? [] : [[id, v]])),
    ),
    silver: here.silver,
    potions: here.potions,
  };
  const battles: PlayedBattle[] = [];
  let [spent, run, plan] = [0, null as number | null, null as number | null];
  let cap: Played["cap"] = null;
  let capped: Bill | null = null;
  let [fed, stillLeveling] = [[] as HeroId[], 0];
  /** The events' points as the battles so far leave them, where known. */
  const syncEvents = () => {
    for (const e of events) {
      const g = got.points[e.id];
      if (g != null) e.points = (start.get(e.id) ?? 0) + g;
    }
  };
  /** Every ready rank-up, then who levels: it changes only once a job is
   *  done or a rank-up made. */
  const settle = () => {
    for (let r = bill?.rankJobs.find(ready); r; r = bill?.rankJobs.find(ready)) {
      ranked.add(r);
      grade.set(r.heroId, r.toGrade);
      r.materials.forEach((m) => gone.add(m));
      for (const e of events) addPoints(e.id, valueOf(rankPoints.get(r)!, e.id));
    }
    const open = jobs.filter(
      (j) => !gone.has(j.job.heroId) && left(j) > 0 && j.job.grade === grade.get(j.job.heroId),
    );
    const ids = levelOrder(open.map((j) => j.job)).map((j) => j.heroId);
    fed = [...new Set(ids.filter((id) => !farmers.has(id)))].slice(0, p.places);
    stillLeveling = new Set(ids).size;
    syncEvents();
  };
  /** The farm's stage still brings what an unmet rule or a milestone not
   *  reached counts: past the plan, the forecast plays on for it. */
  const grows = (id: number) => (here.points[id] ?? 0) > 0 && got.points[id] != null;
  const more = () =>
    rules.some(
      (r) =>
        r.kind === "battles" ||
        (isEventRule(r) && grows(r.eventId)) ||
        (r.kind === "silverGained" && (here.silver ?? 0) > 0) ||
        (r.kind === "potionsGained" &&
          Object.entries(r.counts).every(
            ([id, n]) => (got.potions[id] ?? 0) >= n || (here.potions[id] ?? 0) > 0,
          )),
    ) ||
    events.some((e) => !e.ended && grows(e.id) && e.milestones.some((m) => m.points > e.points));
  let done = false;
  settle();
  while (battles.length < MOST) {
    const leveling = [...fed, ...p.farmers.filter((id) => nowOf(id).length)];
    const n = battles.length;
    if (!leveling.length) plan ??= n;
    c.battles = n;
    c.energySpent = spent;
    c.stillLeveling = stillLeveling;
    c.goalsDone = plan != null && !bill?.shortages.length ? p.goalsTotal : 0;
    c.silverGained = got.silver;
    c.potionsGained = got.potions;
    if (!done) {
      const limited = p.limit != null && spent + here.energy > p.limit;
      if (limited || n >= most) {
        if (plan == null) {
          cap = limited ? "energy" : "battles";
          capped = bill && cappedBill(bill, jobs, ranked, n, battles);
          plan = n;
        }
        run ??= n;
        done = true;
      } else if (firstMet(rules, c, events)) run ??= n;
      // The run ends here; the plan plays on to its end, the Battles rule
      // and the energy limit still in force.
      if (!done && plan != null && (run != null || !playOn)) {
        run ??= n;
        done = true;
      }
    }
    // The rules a battle still plays for: those not met yet. Past the run's
    // end the forecast plays on for the stop lines and the milestones.
    rules = rules.filter((r) => !firstMet([r], c, events));
    if ((done || plan != null) && !leveling.length && !more()) break;
    // What each champion of the team still needs, job by job, as the run asks.
    const needs = leveling.flatMap((id) => nowOf(id).map(left));
    const noRoom =
      !done && p.limit != null && raidTimes(p.limit - spent, here.energy, p.raid) < p.raid;
    const times =
      (oneLevels && needs.some((x) => x <= here.xp)) ||
      noRoom ||
      oneBattleEnds([...rules], c, events, one)
        ? 1
        : p.raid;
    const stage =
      (p.lower.length &&
        stepDown({ rules, counters: c, events, here, lower: p.lower, needs, times })) ||
      here;
    spent += stage.energy * times;
    got.silver = grow("silver", (stage.silver ?? 0) * times);
    for (const [id, per] of Object.entries(stage.potions))
      got.potions = { ...got.potions, [id]: grow(`potion ${id}`, per * times) };
    for (const e of events) {
      const per = valueOf(stage.points, e.id);
      addPoints(e.id, per == null ? null : per * times);
    }
    let changed = false;
    for (const id of leveling) {
      let xp = stage.xp * times;
      for (const j of nowOf(id)) {
        const add = Math.min(xp, left(j));
        j.got += add;
        if (add > 0) j.fed += times;
        xp -= add;
        for (const e of events) {
          const per = valueOf(perXp.get(j)!, e.id);
          addPoints(e.id, per == null ? null : (per * add) / j.job.xp);
        }
        if (left(j) <= 0) changed = true;
      }
    }
    if (changed) settle();
    else syncEvents();
    battles.push({ stage, times, got: { ...got, points: { ...got.points } } });
  }
  return { battles, run, plan: plan ?? battles.length, cap, capped };
}

/** The forecast a stop line reads: every battle played, where the run ends,
 *  and the farm's own stage. */
export interface Ahead {
  battles: readonly PlayedBattle[];
  run: number | null;
  here: StageGives;
}

/** After how many battles of the forecast `test` holds of what they brought,
 *  and their energy; 0 when it holds before the first. Null: not within the
 *  battles played. */
export function reachedAt(
  battles: readonly PlayedBattle[],
  test: (got: Gains) => boolean,
): { battles: number; energy: number } | null {
  if (test({ silver: 0, potions: {}, points: {} })) return { battles: 0, energy: 0 };
  let energy = 0;
  for (let i = 0; i < battles.length; i++) {
    const b = battles[i]!;
    energy += b.stage.energy * b.times;
    if (test(b.got)) return { battles: i + 1, energy };
  }
  return null;
}

/** Whether a line reached after `n` battles comes after the run's end. */
export const afterEnd = (ahead: Ahead, n: number): boolean => ahead.run != null && n > ahead.run;

/** How the forecast reaches `target` points of an event that scores here:
 *  after its battle, short where its points stop growing below it, unknown
 *  where they are not known or the forecast played no further. */
export function eventReach(
  ahead: Ahead | null,
  ev: { id: number; points: number },
  target: number,
): Reach {
  if (target <= ev.points) return { kind: "battles", battles: 0, energy: 0, afterEnd: false };
  if (!ahead) return { kind: "unknown" };
  const at = reachedAt(ahead.battles, (g) => {
    const v = g.points[ev.id];
    return v != null && ev.points + v >= target;
  });
  if (at) return { kind: "battles", ...at, afterEnd: afterEnd(ahead, at.battles) };
  const last = ahead.battles.length
    ? ahead.battles[ahead.battles.length - 1]!.got.points[ev.id]
    : 0;
  const per = valueOf(ahead.here.points, ev.id);
  return last == null || per == null || per > 0 || !last
    ? { kind: "unknown" }
    : { kind: "short", points: last };
}

/** The bill as far as a capped run gets: the XP its battles gave, the
 *  rank-ups they reached, the food those used up. */
function cappedBill(
  bill: Bill,
  jobs: readonly { job: Bill["levelJobs"][number]; got: number; fed: number }[],
  ranked: ReadonlySet<RankJob>,
  n: number,
  battles: readonly PlayedBattle[],
): Bill {
  const done = bill.rankJobs.filter((r) => ranked.has(r));
  const eaten = new Set(done.flatMap((r) => r.materials));
  const chickens = noChickens();
  for (const r of done) if (r.chickens) chickens[(r.toGrade - 1) as ChickenRank] += r.chickens;
  return {
    ...bill,
    levelJobs: jobs.flatMap(({ job, got, fed }) =>
      got > 0 ? [{ ...job, xp: got, battles: fed }] : [],
    ),
    rankJobs: done,
    usedUp: bill.usedUp.filter((id) => eaten.has(id)),
    chickens,
    totals: {
      battles: n,
      energy: playedEnergy(battles.slice(0, n)),
      silver: done.reduce((s, r) => s + r.silver, 0),
    },
    done: false,
  };
}

/** The energy of these battles, each at the stage it plays. */
export const playedEnergy = (battles: readonly PlayedBattle[]): number =>
  battles.reduce((s, b) => s + b.stage.energy * b.times, 0);
