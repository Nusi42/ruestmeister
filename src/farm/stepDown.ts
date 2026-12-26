/**
 * A cheaper stage that does the same (`docs/farm-spec.md`, "Stepping down"):
 * with the Run card's **Cheaper stage when it does the same**, a battle may
 * play a lower stage of the farm's place — a lower difficulty of the
 * campaign, a lower stage of a dungeon's list — when it costs less energy and
 * brings everything the stop rules count just the same. Pure: the run passes
 * the numbers of each stage as the game's tables read.
 */
import type { FightPlace, GameEvent, LevelingNow } from "../api";
import { placeOfStageId, placeStageId } from "../fightPlace";
import gameSurface from "../gameSurface";
import { REGION_BY_KEY, stagePlaceOf } from "../optimizer/model";
import type { Farm, StopRule } from "./model";
import { farmScore, placeWhere, type FarmPointsInput } from "./points";
import { potionsAt, silverAt } from "./potions";
import { farmPlaces, levelTables } from "./roster";
import { progress, type EventNow, type StopCounters } from "./stop";

const ORDER: readonly string[] = gameSurface.areas.difficultyOrder;

/** The stages below the place's in its own region: the lower stages of its
 *  list, and every stage of the lower difficulties. All of them are won: a
 *  list is won in order, and a difficulty opens only once the one below it
 *  is won to its end (`reach.ts`). Empty for a place without a ladder. */
export function lowerStages(place: FightPlace): number[] {
  const id = placeStageId(place);
  const at = id == null ? null : stagePlaceOf(id);
  const region = at && REGION_BY_KEY.get(at.regionKey);
  if (!at || !region) return [];
  const mine = ORDER.indexOf(at.difficulty);
  if (mine < 0) return [];
  return ORDER.slice(0, mine + 1).flatMap((d, i) => {
    const ids = region.difficulties[d]?.ids ?? [];
    return i === mine ? ids.slice(0, at.stage - 1) : ids;
  });
}

/** What one normal battle at a stage brings, as the stop rules count it. */
export interface StageGives {
  place: FightPlace;
  energy: number;
  /** The champions it takes. */
  places: number;
  /** XP per champion, the boosts on now in it. */
  xp: number;
  silver: number | undefined;
  /** Potions by the game's id, on average per win. */
  potions: Record<string, number>;
  /** Event points by event id; null: not known (drops, turns, upgrades). */
  points: Record<number, number | null>;
}

/** The numbers of one stage for the farm; null where its tables do not read. */
export function stageGives(
  farm: Farm,
  place: FightPlace,
  now: LevelingNow,
  events: readonly GameEvent[],
  input: FarmPointsInput,
): StageGives | null {
  const at: Farm = { ...farm, place, superRaid: false };
  const tables = levelTables(at, now);
  if (!tables) return null;
  const where = { ...input, where: placeWhere(place), times: 1, bill: null };
  return {
    place,
    energy: tables.energyPerBattle,
    places: farmPlaces(at, now),
    xp: tables.xpPerBattle,
    silver: silverAt(place, now),
    potions: Object.fromEntries(potionsAt(place).map((p) => [p.id, p.perWin])),
    points: Object.fromEntries(events.map((e) => [e.id, farmScore(e.rules, where).perBattle])),
  };
}

/** The places of `ids` with their numbers; those that do not read are left out. */
export function stagesGive(
  farm: Farm,
  ids: readonly number[],
  now: LevelingNow,
  events: readonly GameEvent[],
  input: FarmPointsInput,
): StageGives[] {
  return ids.flatMap((id) => {
    const place = placeOfStageId(id);
    return (place && stageGives(farm, place, now, events, input)) || [];
  });
}

/** How a lower stage keeps one rule: it brings as much per battle, or the
 *  battle meets the rule there all the same. */
type Keeps = "same" | "met" | false;

const keeps = (
  per: number | null | undefined,
  was: number | null | undefined,
  left: number | null,
  times: number,
): Keeps =>
  per != null && was != null && per >= was
    ? "same"
    : per != null && left != null && left <= per * times
      ? "met"
      : false;

/**
 * The cheapest of `lower` that does what one battle at `here` does, or null.
 * "The same" is what the stop rules count: the XP of every champion of the
 * team who still levels (`needs`, what each still needs) — a lower stage's
 * smaller XP does as long as it covers each of them — and, for a rule on
 * event points, silver or drops, as much per battle, or the rule met by this
 * battle all the same. Battles, time and losses count no gain. A battle that
 * levels nobody and meets no rule there does not step down: no stop rule
 * counts what a stage's drops are played for. `times` is the battle's Super
 * Raid factor. Of two that do, the cheaper; of two as cheap, more XP.
 */
export function stepDown(a: {
  rules: readonly StopRule[];
  counters: StopCounters;
  events: readonly EventNow[];
  here: StageGives;
  lower: readonly StageGives[];
  needs: readonly number[];
  times: number;
}): StageGives | null {
  const left = (r: StopRule) => {
    const p = progress(r, a.counters, [...a.events]);
    return p ? p.target - p.now : null;
  };
  const judged = (s: StageGives): Keeps[] =>
    a.rules.flatMap((r): Keeps[] => {
      switch (r.kind) {
        case "eventPoints":
        case "eventTarget":
          return [keeps(s.points[r.eventId], a.here.points[r.eventId], left(r), a.times)];
        case "silverGained":
          return [keeps(s.silver, a.here.silver, left(r), a.times)];
        case "potionsGained": {
          const gained = a.counters.potionsGained;
          const each = Object.entries(r.counts).map(([id, n]) =>
            keeps(
              s.potions[id],
              a.here.potions[id],
              gained == null ? null : n - (gained[id] ?? 0),
              a.times,
            ),
          );
          return [each.every((k) => k) && (each.includes("met") ? "met" : "same")];
        }
        default:
          return [];
      }
    });
  const does = (s: StageGives) => {
    if (s.energy >= a.here.energy || s.places !== a.here.places) return false;
    if (!(s.xp >= a.here.xp || a.needs.every((n) => n <= s.xp * a.times))) return false;
    const rules = judged(s);
    return rules.every((k) => k) && (a.needs.length > 0 || rules.includes("met"));
  };
  return a.lower.filter(does).sort((x, y) => x.energy - y.energy || y.xp - x.xp)[0] ?? null;
}

/** The stages a battle may step down to: with the Run card's step down on,
 *  the ones below the farm's. None on a masteries farm: no stop rule counts
 *  the Minotaur's scrolls. */
export const stepDownStages = (farm: Farm, stepDown: boolean): number[] =>
  stepDown && farm.team.fill !== "masteries" ? lowerStages(farm.place) : [];

/** The stages a forecast reads: the farm's, and the ones it may step down
 *  to, as the run reads them. Empty for a place without a stage. */
export function forecastStages(farm: Farm | null, stepDown: boolean): number[] {
  const id = farm && placeStageId(farm.place);
  if (farm == null || id == null) return [];
  return [id, ...stepDownStages(farm, stepDown)];
}
