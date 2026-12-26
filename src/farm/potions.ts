/**
 * The drops a farm can play for (`docs/farm-spec.md`): ascension potions, and
 * at the Sand Devil and the Phantom Shogun oils, extracts and chaos items.
 * "Potions" in the names here stands for all of them. Which ones
 * a place drops, by the game's own drop tables (`stage-potions.json`, SSOT
 * `stageDrops`), and the stop rule that counts them.
 */
import stagePotions from "../../docs/reference/data/stage-potions.json";
import type { FightPlace, LevelingNow } from "../api";
import { placeStageId } from "../fightPlace";
import gameSurface from "../gameSurface";
import { ITEMS, RESOURCE_ICONS } from "../resourceIcons";
import { atMinotaur, hasStop, withoutStop, type Farm, type FarmFill, type StopRule } from "./model";

/** The SSOT's names for silver and energy in the resource snapshot. */
export const SILVER_KEY = gameSurface.resources.find((r) => r.spendSignal === "silver")?.name;
export const ENERGY_KEY = gameSurface.resources.find((r) => r.spendSignal === "energy")?.name;
/** Gems a bought energy refill costs (SSOT `energy.gemsPerRefill`). */
export const GEMS_PER_REFILL = gameSurface.energy.gemsPerRefill;
const GEM_ENTRY = gameSurface.resources.find((r) => "currency" in r && r.currency === "gems");
/** The gems' snapshot key, and their game resource id (its icon). */
export const GEM_KEY = GEM_ENTRY && "name" in GEM_ENTRY ? GEM_ENTRY.name : undefined;
export const GEM_ICON = GEM_ENTRY && "resourceId" in GEM_ENTRY ? (GEM_ENTRY.resourceId ?? "") : "";

const STAGES = stagePotions.stages as Record<string, Record<string, number> | undefined>;

const ALSO = stagePotions.also as Record<string, Record<string, number> | undefined>;

/** A place's live drops: those of an event's stage, read from the game. */
const liveAt = (place: FightPlace, now: LevelingNow | null) =>
  now?.stages.find((s) => s.stageId === placeStageId(place))?.drops;

/** The silver and shards of one normal win, by the game's id. */
function alsoAt(place: FightPlace, now: LevelingNow | null): Record<string, number> | undefined {
  const live = liveAt(place, now);
  if (!live) return ALSO[String(placeStageId(place))];
  return Object.fromEntries(
    Object.entries(live.items).flatMap(([id, n]) => {
      const also = id === SILVER_KEY ? id : ITEMS[id]?.shard;
      return also ? [[also, n]] : [];
    }),
  );
}

/** The game's number for a drop: the potions' sizes run upward by it. */
const orderOf = (id: string) => (RESOURCE_ICONS[id] ?? ITEMS[id])?.order ?? 0;

/** The potions a place can drop, the smallest first, and how many one win
 *  gives on average. Empty for a place that drops none. */
export function potionsAt(place: FightPlace): { id: string; perWin: number }[] {
  return Object.entries(STAGES[String(placeStageId(place))] ?? {})
    .map(([id, perWin]) => ({ id, perWin }))
    .sort((a, b) => orderOf(a.id) - orderOf(b.id));
}

/** What one normal win there gives on average besides gear, champions and
 *  scrolls: silver and shards first, then the potions, by the game's id. */
export const givesAt = (
  place: FightPlace,
  now: LevelingNow | null,
): { id: string; perWin: number }[] => [
  ...Object.entries(alsoAt(place, now) ?? {}).map(([id, perWin]) => ({ id, perWin })),
  ...potionsAt(place),
];

/** The silver one normal win's gear sells for on average; 0 without gear. */
export const gearSaleAt = (place: FightPlace, now: LevelingNow | null): number =>
  liveAt(place, now)?.gear ??
  (stagePotions.gear as Record<string, number | undefined>)[String(placeStageId(place))] ??
  0;

/** The gear one normal win drops on average: how many pieces, and the share
 *  of them at each rank and rarity, by the game's number. */
export interface GearDrops {
  pieces: number;
  rank: Record<string, number>;
  rarity: Record<string, number>;
}

/** The gear one normal win at a place drops; null where the dump has none
 *  (no gear, or the Event Dungeon, whose gear differs per event). */
export const gearDropsAt = (place: FightPlace): GearDrops | null =>
  (stagePotions.gearDrops as Record<string, GearDrops | undefined>)[String(placeStageId(place))] ??
  null;

/** The silver of one normal win; undefined where it is not known. */
export const silverAt = (place: FightPlace, now: LevelingNow | null): number | undefined =>
  SILVER_KEY ? alsoAt(place, now)?.[SILVER_KEY] : undefined;

/** How many of each potion the farm must gain; empty without the rule. */
export const potionCounts = (stop: readonly StopRule[]): Record<string, number> =>
  stop.find((s) => s.kind === "potionsGained")?.counts ?? {};

/** The stop rules with these potion counts; no count above 0, no rule. */
export function withPotions(stop: readonly StopRule[], counts: Record<string, number>): StopRule[] {
  const asked = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
  const rest = withoutStop(stop, "potionsGained");
  return Object.keys(asked).length ? [...rest, { kind: "potionsGained", counts: asked }] : rest;
}

/** Who can take the empty places there: at the Minotaur only champions short
 *  of masteries, whose scrolls they play for, and nowhere else (it is farmed for masteries alone). */
export const fillAt = (place: FightPlace, fill: FarmFill): FarmFill =>
  atMinotaur(place) ? "masteries" : fill === "masteries" ? "none" : fill;

/** The farm as its place allows: at the Minotaur it swaps in for masteries and
 *  ends once nobody lacks any; Masteries nowhere else, and no potions the
 *  place cannot drop, which would keep it from ever ending. */
export function fitToPlace(farm: Farm): Farm {
  const fill = fillAt(farm.place, farm.team.fill);
  let fit = fill === farm.team.fill ? farm : { ...farm, team: { ...farm.team, fill } };
  if (atMinotaur(farm.place) && !hasStop(farm.stop, "allMaxLevel"))
    fit = { ...fit, stop: [...fit.stop, { kind: "allMaxLevel" }] };
  const here = new Set(potionsAt(farm.place).map((p) => p.id));
  const counts = potionCounts(farm.stop);
  if (Object.keys(counts).every((id) => here.has(id))) return fit;
  const kept = Object.fromEntries(Object.entries(counts).filter(([id]) => here.has(id)));
  return { ...fit, stop: withPotions(fit.stop, kept) };
}
