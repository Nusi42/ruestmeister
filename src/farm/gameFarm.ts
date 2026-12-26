/**
 * A farm that plays what the game has open: the stage and the champions on
 * the game's team selection, laid over the stored farm. The stored place and
 * team stay as they were set up.
 */
import { api, type FightPlace, type HeroScrolls } from "../api";
import { pickOfPlace, placeOfStageId } from "../fightPlace";
import type { I18nKey } from "../i18n";
import type { UiChampion } from "../optimizer/model";
import {
  atMinotaur,
  hasStop,
  maxLevelFor,
  TOP_RANK,
  withoutStop,
  type Farm,
  type HeroId,
} from "./model";
import { fillAt, fitToPlace, potionCounts, potionsAt, withPotions } from "./potions";
import { opensByEvent, REACH_LADDERS, reachFrom, unreadReach, type Reach } from "./reach";
import { lacksMasteries } from "./roster";
import { scrollsDone } from "./scrolls";

/** What the app needs to know of a champion on the game's team. */
type SquadChampion = Pick<UiChampion, "id" | "level" | "grade" | "masteryIds">;

export interface GameTeam {
  /** The champions on the game's team selection. */
  squad: HeroId[];
  stays: ReadonlySet<HeroId>;
  /** Why it cannot play: no team selection is open, no farm plays there,
   *  nobody is on it, at the Minotaur it is not read who still lacks scrolls,
   *  or nobody on it stays while others are swapped in. */
  why: "closed" | "notHere" | "empty" | "scrollsUnread" | "nobodyStays" | null;
}

/** Why a farm that plays what the game has open cannot start. */
export const GAME_WHY = {
  closed: "farm.gameClosed",
  notHere: "farm.gameNotHere",
  empty: "farm.gameEmpty",
  scrollsUnread: "farm.gameScrollsUnread",
  nobodyStays: "farm.gameNobodyStays",
} satisfies Record<NonNullable<GameTeam["why"]>, I18nKey>;

/** Whether the game has no stage open that the farm could play: its `place` is
 *  then not one to count anything at. */
export const noStageOpen = (game: GameTeam | null | undefined): boolean =>
  game?.why === "closed" || game?.why === "notHere";

/** The game's tables and stock as the farm counts with them: none without a
 *  stage open in the game — unless a run plays: it counts at its own farm's
 *  stage, and opens it itself (a run started with no picker open showed no
 *  brew plan). */
export const levelingHere = <L>(
  leveling: L | null,
  game: GameTeam | null | undefined,
  runPlays: boolean,
): L | null => (!runPlays && noStageOpen(game) ? null : leveling);

/** The game's team selection: its stage (null: none open) and its champions. */
export type GameOpen = { stage: number | null; squad: readonly HeroId[] };

/** The place of the stage open in the game; null with none open. */
export const placeOpen = (open: GameOpen): FightPlace | null =>
  open.stage == null ? null : placeOfStageId(open.stage);

/** Whether a farm can play there: a stage the account can reach. */
export function canFarmAt(place: FightPlace, reach: Reach): boolean {
  const at = pickOfPlace(place);
  return (
    at?.region != null &&
    at.difficulty != null &&
    at.stage != null &&
    at.stage <= reach(at.region, at.difficulty)
  );
}

/** Whether the place is open only during an event and not open now. */
export const eventClosed = (place: FightPlace, reach: Reach): boolean =>
  opensByEvent(pickOfPlace(place)?.region ?? "") && !canFarmAt(place, reach);

/** `eventClosed` on one read of the game, of that region's ladders alone;
 *  another place needs none. */
export async function readEventClosed(place: FightPlace): Promise<boolean> {
  if (!eventClosed(place, unreadReach)) return false;
  const region = pickOfPlace(place)?.region;
  const ladders = REACH_LADDERS.filter((l) => l.region === region);
  const won = await api.stagesWon(ladders).catch(() => null);
  return !won || eventClosed(place, reachFrom(won));
}

/** Who of the game's team may still need scrolls: whose scrolls to read before
 *  `gameFarm`. Nobody away from the Minotaur. */
export function squadScrollIds(open: GameOpen, champions: readonly SquadChampion[]): HeroId[] {
  const place = placeOpen(open);
  if (!place || !atMinotaur(place)) return [];
  const squad = new Set(open.squad);
  return champions.filter((c) => squad.has(c.id) && lacksMasteries(c)).map((c) => c.id);
}

/** The farm as it would start now, and the game's team it plays. `read`: the
 *  scrolls of its `squadScrollIds`. Who stays goes by them, so it cannot start
 *  while one is missing, unless that champion's pin was set or taken off. */
export function gameFarm(
  farm: Farm,
  open: GameOpen,
  champions: readonly SquadChampion[],
  reach: Reach,
  read: readonly HeroScrolls[] | null,
): { farm: Farm; game: GameTeam } {
  const place = placeOpen(open);
  const byId = new Map(champions.map((c) => [c.id, c]));
  const squad = place ? open.squad.filter((id) => byId.has(id)) : [];
  const top = maxLevelFor(TOP_RANK);
  // Only a stage the farm can play there changes it (`noStageOpen`).
  const playable = place != null && canFarmAt(place, reach);
  const fill = playable ? fillAt(place, farm.team.fill) : farm.team.fill;
  const forScrolls = playable && fill === "masteries";
  const scrolled = scrollsDone(read);
  // At the Minotaur who still lacks scrolls came for them: they give up their
  // slot once they have them all.
  const lacks = (id: HeroId) => forScrolls && lacksMasteries(byId.get(id)!, scrolled);
  const stays = new Set(
    squad.filter((id) => farm.stays?.[id] ?? (byId.get(id)!.level >= top && !lacks(id))),
  );
  const unread = squad.some(
    (id) => farm.stays?.[id] == null && lacks(id) && !read?.some((s) => s.id === id),
  );
  // Somebody has to fight: without a pin the strongest stays, scrolls or not.
  if (forScrolls && !unread && !stays.size) {
    const [strongest] = squad
      .filter((id) => farm.stays?.[id] !== false)
      .map((id) => byId.get(id)!)
      .sort((a, b) => b.level - a.level || b.masteryIds.length - a.masteryIds.length);
    if (strongest) stays.add(strongest.id);
  }
  const guests = squad.filter((id) => !stays.has(id) && lacks(id));
  const why = !place
    ? "closed"
    : !playable
      ? "notHere"
      : !squad.length
        ? "empty"
        : unread
          ? "scrollsUnread"
          : fill !== "none" && !stays.size
            ? "nobodyStays"
            : null;
  const shown: Farm = {
    ...farm,
    place: place ?? farm.place,
    team: { members: fill === "none" ? squad : squad.filter((id) => stays.has(id)), fill },
    ...(guests.length ? { guests } : {}),
  };
  return {
    farm: playable ? fitToPlace(shown) : shown,
    game: { squad, stays, why },
  };
}

/** What an edit of the farm shown (`gameFarm`) stores: what the game has open
 *  is never stored, and potions asked for at another stage stay asked for. What
 *  only the open stage forces (`fitToPlace`: who is swapped in, the Minotaur's
 *  stop rule) is not stored either. */
export function storedOf(stored: Farm | null, next: Farm): Farm {
  const here = new Set(potionsAt(next.place).map((p) => p.id));
  const elsewhere = Object.entries(potionCounts(stored?.stop ?? [])).filter(
    ([id]) => !here.has(id),
  );
  const kept = stored?.team.fill;
  const forced = kept && next.team.fill === fillAt(next.place, kept);
  // A farm shown with Masteries cannot switch the rule itself: it was forced.
  const stop =
    stored && next.team.fill === "masteries" && !hasStop(stored.stop, "allMaxLevel")
      ? withoutStop(next.stop, "allMaxLevel")
      : next.stop;
  const farm: Farm = {
    ...next,
    place: stored?.place ?? next.place,
    team: { ...(stored?.team ?? { members: [] }), fill: forced ? kept : next.team.fill },
    stop: elsewhere.length
      ? withPotions(stop, { ...Object.fromEntries(elsewhere), ...potionCounts(next.stop) })
      : stop,
  };
  delete farm.guests;
  return farm.fromGame ? farm : fitToPlace(farm);
}

/** `gameFarm` on one read of the game, for a caller that is no page. */
export async function readGameFarm(
  farm: Farm,
  champions: readonly SquadChampion[],
): Promise<{ farm: Farm; game: GameTeam }> {
  const [stage, squad, won] = await Promise.all([
    api.pickerStage().catch(() => null),
    api.pickerSquad().catch(() => null),
    api.stagesWon(REACH_LADDERS).catch(() => null),
  ]);
  const open = { stage: stage ?? null, squad: squad ?? [] };
  const ids = squadScrollIds(open, champions);
  const read = ids.length ? await api.masteryScrolls(ids).catch(() => null) : null;
  return gameFarm(farm, open, champions, won ? reachFrom(won) : unreadReach, read);
}
