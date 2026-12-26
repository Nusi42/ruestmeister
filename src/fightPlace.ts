// A PLACE is where a fight is, and this module is the one bridge between the
// three ways one is spelled: a `FightPlace` (the stored form — a team's Where,
// a champion's scenario, a named enemy), a `StagePick` (what the stage picker
// hands out, in the corpus's own region keys) and a bare stage id (what the
// fight archive records). The arenas are the one kind the picker does not
// list (they have no stages), so they are chosen beside it.
//
// Every conversion here is LOSSLESS: a place carries the
// game's own stage id beside its readable handles, so a Hard 10 stays Hard 10
// through a round trip and the optimizer can read the stage's champions off
// the same place the runner opens.

import gameSurface, {
  clanBossArea,
  clanBossDifficultyLabel,
  clanBossForArea,
  clanBossHasTrials,
  clanBossLabel,
  clanBossRetriesFree,
  difficultyLabel,
} from "./gameSurface";
import {
  AREA_OF_REGION,
  DEFAULT_TAG_COLORS,
  ENGINE_STAT_FIELDS,
  IGNORE_DEF_FIELD,
  REGION_BY_KEY,
  STAGE_TREE,
  STAT_COUNT,
  areaDoorOf,
  dungeonRegionKey,
  foggyForestNode,
  isDungeonRegion,
  isPvpArea,
  regionLabel,
  stageName,
  regionAreaType,
  regionOfDungeonKey,
  stagePlaceOf,
  stageShape,
  type OptimizerSettings,
  type StageRegion,
} from "./optimizer/model";
import type { BattleSnapshot, FightDigest, FightSwitches } from "./api";
import { api } from "./api";
import type { StagePick } from "./stagePicker";
import {
  dungeonRegionLabel,
  fieldSize,
  isArenaPlace,
  type ArenaTag,
  newPlace,
  type FightPlace,
  type FightWay,
  type FightHow,
  prePlayDeadKey,
  searchDeadKey,
  type AheadSearch,
} from "./plans";
import type { TranslateFn } from "./i18n";
import { markName } from "./nameMark";
import { providers } from "./providers";

/** The AreaTypeId keys the SSOT shapes (`areas.stageShapes`), by what a
 *  team calls the place. Everything else in the tree is a dungeon, a
 *  campaign or a keep — a `dungeon` place where the app can open it, and a
 *  bare `stage` where it cannot yet (BACKLOG A16).
 *
 *  ⚠ A resolvable place is not necessarily an OPEN one. The five Potion Keeps
 *  and the four Iron Twins affinities rotate by day of week, and Faction Wars
 *  opens only 2-3 factions a day (3 on Fridays) — so a `FightPlace` this file
 *  happily produces can still be un-enterable right now. Nothing here models that,
 *  deliberately: the game says so on its own screen, and guessing a schedule
 *  offline would be worse than not knowing. See `navigation.dungeonRegions`
 *  in the SSOT for where the availability handles live if this ever has to
 *  become real. */
const SHAPES = gameSurface.areas.stageShapes as Record<string, string>;
/** An arena place's tag -> its `AreaTypeId`, from the SSOT. The corpus lists
 *  the arenas as areas with one stage each (that is the id an archived arena
 *  fight records), so a stage id can name an arena even though the picker
 *  never offers one. */
const ARENA_AREAS = gameSurface.areas.arenaAreas as Record<ArenaTag, string>;

/** The arena place an area is; null for any other area. */
function arenaPlace(area: string): FightPlace | null {
  const t = (Object.keys(ARENA_AREAS) as ArenaTag[]).find((k) => ARENA_AREAS[k] === area);
  return t == null ? null : t === "arena3x3" ? { t } : newPlace(t);
}

/** A place with a stage behind it — everything but the arenas. */
export type PlacedFight = Exclude<FightPlace, { t: ArenaTag }>;

function areaOf(regionKey: string): string | null {
  return REGION_BY_KEY.get(regionKey)?.area ?? null;
}

function firstRegionOfArea(areaKey: string): StageRegion | null {
  for (const area of STAGE_TREE) {
    const r = area.regions.find((x) => x.area === areaKey);
    if (r) return REGION_BY_KEY.get(r.key) ?? null;
  }
  return null;
}

function areaOfShape(shape: string): string | null {
  return Object.keys(SHAPES).find((k) => SHAPES[k] === shape) ?? null;
}

/** Whether the picker has a place for this kind of fight. */
export function hasPlace(place: FightPlace | null): place is PlacedFight {
  return place != null && !(place.t in ARENA_AREAS);
}

/** The game's own stage id a place carries; null for the arenas and for a
 *  place the corpus could not complete. */
export function placeStageId(place: FightPlace | null): number | null {
  return place != null && hasPlace(place) ? place.stageId : null;
}

/**
 * Whether two places are the SAME fight — structurally, never by their names.
 *
 * Comparing `placeLabel` output instead is what this exists to stop: the label
 * collapses distinct places to one string (a `stage` and a `stageArea` in one
 * region both read as the bare region when neither numbers a rung), so a
 * "you are here" mark went on a team that fights somewhere else. A label is
 * also translated, which makes the answer depend on the language.
 *
 * The arenas carry no stage, so their kind IS their identity; everything else
 * is the kind plus the game's own stage id, and a place whose id the corpus
 * could not fill matches nothing but itself.
 */
export function samePlace(a: FightPlace | null, b: FightPlace | null): boolean {
  if (a == null || b == null || a.t !== b.t) return false;
  if (!hasPlace(a) || !hasPlace(b)) return true;
  // A clan boss IS its boss and difficulty: a team saves it with no stage
  // id or another one (Hydra Nightmare read as
  // elsewhere on the Hydra Nightmare picker).
  if (a.t === "clanBoss" && b.t === "clanBoss")
    return a.boss === b.boss && a.difficulty === b.difficulty;
  return a.stageId != null && a.stageId === b.stageId;
}

/** The scope a fight sits in: the game's `AreaTypeId`, the corpus region,
 *  the ladder key. An arena is its area alone. */
export type FightScope = { area: string | null; region: string | null; difficulty: string | null };

export function scopeOfPlace(place: FightPlace): FightScope {
  if (!hasPlace(place)) return { area: ARENA_AREAS[place.t], region: null, difficulty: null };
  const region = corpusRegionOfPlace(place)?.key ?? null;
  const at = place.stageId == null ? null : stagePlaceOf(place.stageId);
  return {
    area: regionAreaType(region),
    region,
    difficulty: at?.difficulty ?? (place.difficulty || null),
  };
}

/** A team's place names this very fight. */
export const PLAYS_EXACT = 2;

/**
 * How narrowly a team whose place is `place` names `fight` — THE rule of
 * where a team plays (where it is built for):
 * `PLAYS_EXACT` for that very fight, 1 for a Grim Forest place with no stage
 * (a deck team: every fight of its difficulty), null when it does not name
 * the fight at all.
 */
export function playsRank(place: FightPlace | null, fight: FightPlace): number | null {
  if (place == null) return null;
  if (samePlace(place, fight)) return PLAYS_EXACT;
  if (
    place.t === "grimForest" &&
    fight.t === "grimForest" &&
    place.stageId == null &&
    place.difficulty === fight.difficulty
  )
    return 1;
  return null;
}

/** Whether a place sits inside an area — and inside `region` of it when one
 *  is given. What a key leg's team list offers. */
export function placeWithin(
  place: FightPlace | null,
  area: string,
  region: string | null = null,
): boolean {
  if (place == null) return false;
  const s = scopeOfPlace(place);
  return s.area === area && (region == null || s.region == null || s.region === region);
}

/** The 1-based rung a place names on its ladder, by whatever the shape calls
 *  it (a floor, a stage, a forest node); null where there is no ladder. */
function placeStep(place: PlacedFight): number | null {
  switch (place.t) {
    case "dungeon":
      return place.stage;
    case "doomTower":
      return place.floor;
    case "grimForest":
    case "stageArea":
    case "stage":
      return place.stage;
    case "clanBoss":
      return null;
  }
}

/**
 * The CORPUS region a place sits in — the key the stage picker walks, the
 * line-up corpus is stored under, and the area bonuses are keyed by. By stage
 * id when the place carries one (exact: the Iron Twins keeps are four regions
 * under one name), else by the place's own handles.
 */
export function corpusRegionOfPlace(place: FightPlace | null): StageRegion | null {
  if (place == null || !hasPlace(place)) return null;
  const at = place.stageId == null ? null : stagePlaceOf(place.stageId);
  if (at) return REGION_BY_KEY.get(at.regionKey) ?? null;
  switch (place.t) {
    case "dungeon": {
      const key = regionOfDungeonKey(place.region);
      return key == null ? null : (REGION_BY_KEY.get(key) ?? null);
    }
    case "stageArea":
    case "stage":
      return REGION_BY_KEY.get(place.region) ?? null;
    case "clanBoss": {
      const areaKey = clanBossArea(place.boss);
      return areaKey == null ? null : firstRegionOfArea(areaKey);
    }
    case "doomTower": {
      const areaKey = areaOfShape("tower");
      return areaKey == null ? null : firstRegionOfArea(areaKey);
    }
    case "grimForest": {
      const areaKey = areaOfShape("roguelike");
      return areaKey == null ? null : firstRegionOfArea(areaKey);
    }
  }
}

/** Whether a corpus `area` can be played while a background run is going
 *  (SSOT `keyLegs.background._freeAreasComment`). */
export function areaPlaysBesideRun(area: string | null | undefined): boolean {
  return area != null && gameSurface.keyLegs.background.freeAreas.includes(area);
}

/** Whether `place` can be played while a background run is going. By the
 *  region's CORPUS area — `placeArea` answers in the Observatory's rows,
 *  which have none for the Grim Forest, so every forest fight asked to stop
 *  the run.
 *
 *  Every arena (`isArenaPlace`), none of which has a corpus area (SSOT
 *  `keyLegs.background._freeAreasComment`): Live Arena always played beside
 *  a run; Classic and Tag Team do since game version 11.90 (its patch notes:
 *  "play any Arena mode while Background Multi-Battles are running"), not
 *  yet seen live.
 *
 *  WHY THAT IS SAFE: a champion in a background battle may fight in an
 *  arena too, but the game changes no gear at
 *  all until the run ends. An arena leg beside a run
 *  with gear on leaves out of each pick every team not wearing its saved
 *  gear (`runArena`'s `free`); those teams were put in it before the run
 *  started (`gearToFree`). Only a piece both teams have saved makes a leg
 *  wait. */
export function playableBesideRun(place: FightPlace | null): boolean {
  return isArenaPlace(place) || areaPlaysBesideRun(corpusRegionOfPlace(place)?.area);
}

/** Which fight switches a place's picker OFFERS — the team card draws only
 *  these, so an arena team never sees a climb switch it cannot use. Read
 *  off the pickers probed live (SSOT `heroesSelection._unattendedComment`,
 *  `_switchesComment`): quick battle is a boss-and-3x3 thing, auto is on
 *  every picker and in a Live Arena battle (its HUD's own Auto, SSOT
 *  `_liveArenaComment`), auto-climb is a stage-ladder thing. `background` is listed where the game shows the box
 *  (the tower, the dungeons) and is drawn as "coming later" until its box
 *  is found. */
export function placeSwitches(place: FightPlace | null): Record<keyof FightSwitches, boolean> {
  const t = place?.t;
  return {
    quick: t === "clanBoss" || t === "arena3x3",
    auto: t != null,
    climb: t === "dungeon" || t === "doomTower" || t === "stageArea" || t === "stage",
    background: t === "dungeon" || t === "doomTower",
    // The Super Raids box: dungeon pickers, and the stage areas (faction wars
    // offers it, at x2 and x3); a picker without
    // the box is skipped by the run (SSOT `heroesSelection._superRaidComment`).
    superRaid: t === "dungeon" || t === "stageArea",
  };
}

/** The ways a team can fight at a place: by hand always; quick battle and
 *  the game's auto where the picker has the box; the plan-driven ways
 *  wherever the game's auto is — a fight with a HUD to drive. A team at
 *  Nowhere plays where the game's picker is open, and every picker has the
 *  auto box, so it gets auto and the plan-driven
 *  ways; quick battle depends on which picker, so it is not offered. */
export function placeWays(place: FightPlace | null): Record<FightWay, boolean> {
  const offered = placeSwitches(place);
  const auto = place == null || offered.auto;
  return {
    off: true,
    quick: offered.quick,
    auto,
    plan: auto,
    // BEST cuts its own look short on a place's turn clock (the Abyss
    // Devourer), so it goes wherever the plan does and the app looks for a best move.
    best: auto && providers.moveAdvisor.offered(placeIsPvp(place)),
  };
}

/** How a team's Play press fights when nobody picked another:
 *  by its battle plan where it has one, else the game's auto —
 *  and with pre-play at a boss whose retries are free (the Hydra, the
 *  Chimera: a battle that would miss is retried for nothing), looking for
 *  better skill casts too where the plan's "Better skill casts" are set. */
export function defaultPick(team: {
  place: FightPlace | null;
  plan: readonly unknown[];
  search: AheadSearch;
}): Pick<FightHow, "way" | "prePlay"> {
  const ways = placeWays(team.place);
  if (team.plan.length === 0 || !ways.plan) return { way: "auto", prePlay: "off" };
  const free = team.place?.t === "clanBoss" && clanBossRetriesFree(team.place.boss);
  if (!free || prePlayDeadKey("plan", team.place) != null) return { way: "plan", prePlay: "off" };
  return { way: "plan", prePlay: searchDeadKey("plan", team.search) == null ? "search" : "on" };
}

/** The Observatory bonus row a place sits in (`context.area`), or null for a
 *  place with none — the arenas, Nowhere, the Grim Forest. The area FOLLOWS
 *  the place, so the two can never disagree. NOT a corpus area key: the
 *  region's own `area` (`corpusRegionOfPlace`) is that. */
export function placeArea(place: FightPlace | null): string | null {
  if (place == null) return null;
  // An arena has no stage, but it does have a bonus row: the corpus lists
  // each arena as an area with one region, and the Observatory scope names
  // that area, so the row is found through the arena's region.
  const region = hasPlace(place)
    ? corpusRegionOfPlace(place)
    : firstRegionOfArea(ARENA_AREAS[place.t]);
  return region == null ? null : (AREA_OF_REGION.get(region.key) ?? null);
}

/** Whether a place is DUNGEON content — the game's own classification of
 *  its region (SSOT `areas.dungeonAreas`), which decides whether the "in
 *  Dungeons" accessory bonuses count. */
export function placeIsDungeon(place: FightPlace | null): boolean {
  return isDungeonRegion(corpusRegionOfPlace(place)?.key ?? null);
}

/** Whether a place is PvP — a fight against another account's defence
 *  (SSOT `areas.pvpAreas`: classic Arena, Tag Team, Live Arena, Siege).
 *
 *  By AREA, because Siege has no place kind of its own while the three arenas
 *  do — the area key is the one handle all four share. Through
 *  `regionAreaType`, the game's own `AreaTypeId` space, NOT `placeArea`: that
 *  one answers in the Observatory's key space, which carries no row for any
 *  PvP area and so returns null for all four (the two spaces never overlap —
 *  see `regionAreaType`'s note). */
export function placeIsPvp(place: FightPlace | null): boolean {
  if (place == null) return false;
  // An arena IS its area — `ARENA_AREAS` names the very `AreaTypeId` the
  // SSOT lists, so it answers without a region. (`firstRegionOfArea` cannot:
  // it walks `STAGE_TREE`, which leaves the arenas out because the picker
  // never offers one.) Everything else is placed, so its region names it.
  const area = hasPlace(place)
    ? regionAreaType(corpusRegionOfPlace(place)?.key ?? null)
    : ARENA_AREAS[place.t];
  return isPvpArea(area);
}

/** The place a pick means; null only for a region this build's corpus does
 *  not place in any area. Carries the pick's difficulty and stage id, so
 *  nothing the picker knew is lost. A region the runner has no door for yet
 *  (Story, Faction Wars, Cursed City, Siege — BACKLOG A16) is a bare `stage`:
 *  the optimizer can read it, Play says it has no driver. */
export function placeOfPick(
  pick: Pick<StagePick, "region" | "difficulty" | "stage" | "stageId">,
): FightPlace | null {
  const area = areaOf(pick.region);
  if (area == null) return null;
  const stageId = pick.stageId ?? null;
  // The SSOT's own boss-to-area join (`clanBoss.bosses[].area`), so a boss the
  // game adds is placed by adding it THERE — a local copy of the map would
  // silently drop it into the bare-`stage` branch instead.
  const boss = clanBossForArea(area);
  if (boss) return { t: "clanBoss", boss, difficulty: pick.difficulty, stageId };
  switch (stageShape(area)) {
    case "tower":
      return { t: "doomTower", difficulty: pick.difficulty, floor: pick.stage ?? 1, stageId };
    case "roguelike":
      return { t: "grimForest", difficulty: pick.difficulty, stage: pick.stage ?? null, stageId };
    case "none":
      return arenaPlace(area);
    default: {
      // A dungeon first (its own door), then an area whose per-region door the
      // SSOT names, and only then the bare stage — the last is "no door yet",
      // not a kind of place. The Rust twin (`place_of_pick`) routes the same.
      const region = dungeonRegionKey(pick.region);
      if (region != null) {
        return {
          t: "dungeon",
          region,
          difficulty: pick.difficulty,
          stage: pick.stage ?? 1,
          stageId,
        };
      }
      const base = {
        region: pick.region,
        difficulty: pick.difficulty,
        stage: pick.stage ?? null,
        stageId,
      };
      return areaDoorOf(area) == null ? { t: "stage", ...base } : { t: "stageArea", area, ...base };
    }
  }
}

/** The place an ARCHIVED battle was, from the bare stage id its capture
 *  recorded — the seed path's "do that again, here".
 *
 *  `stagePlaceOf` is the reverse of the ladders the picker walks forward, and
 *  it answers in exactly the shape `placeOfPick` takes, so the two compose
 *  and this adds no second opinion about what a place means.
 *
 *  Null for a capture that carried no setup at all (`stageId` 0) or an id
 *  from newer content than this build's corpus. Every caller treats that as
 *  "seed the members, leave the place unset". */
export function placeOfStageId(stageId: number): FightPlace | null {
  const at = stagePlaceOf(stageId);
  return at == null
    ? null
    : placeOfPick({ region: at.regionKey, difficulty: at.difficulty, stage: at.stage, stageId });
}

/** WILL THE STAGE TAKE THIS MANY? Null when the OPEN picker's stage holds
 *  `n` champions, else what to say instead of sending them — asked of the
 *  place the fight is actually going to, not of the team's own: a Hydra team
 *  is six wide, and six sent to a five-champion stage is refused with a modal
 *  that takes no input under it while every bridge call still answers `ok`.
 *  An unreadable stage falls back to `place`: a
 *  guess that blocks a fight the game would have taken is worse than the
 *  refusal this avoids. */
export async function pickerTooMany(
  t: TranslateFn,
  place: FightPlace | null,
  n: number,
): Promise<string | null> {
  const atStage = await api.pickerStage().catch(() => null);
  const room = fieldSize((atStage == null ? null : placeOfStageId(atStage)) ?? place);
  return n > room ? t("battleRun.tooMany", { n, room }) : null;
}

/** Whether a fight here carries TRIALS — asked of the SSOT
 *  (`clanBossHasTrials`), never by spelling a boss key. */
export function placeHasTrials(place: FightPlace | null): boolean {
  return place?.t === "clanBoss" && clanBossHasTrials(place.boss);
}

/** The same of the fight a BOARD is, by the stage it says it is on; null
 *  when it cannot tell (no setup captured, a stage newer than the corpus). */
export function boardHasTrials(snap: BattleSnapshot | null): boolean | null {
  const stage = snap?.setup?.stage_id;
  const place = stage ? placeOfStageId(stage) : null;
  return place ? placeHasTrials(place) : null;
}

/** A stage id as words, through the one namer; null when the id resolves to
 *  nothing (callers show the bare id then). */
export function stageIdLabel(t: TranslateFn, stageId: number): string | null {
  const place = placeOfStageId(stageId);
  return place == null ? null : placeLabel(t, place);
}

/** A fight's place in words, for a row — the corpus where it knows the stage,
 *  the bare id where it does not, null where the capture recorded none. */
export function fightPlaceLabel(t: TranslateFn, stageId: number): string | null {
  if (stageId <= 0) return null;
  return stageIdLabel(t, stageId) ?? t("fightSeed.bareStage", { id: stageId });
}

/** Where the picker should open for a place; null for the arenas. */
export function pickOfPlace(place: FightPlace): Partial<StagePick> | null {
  if (!hasPlace(place)) return null;
  const at = place.stageId == null ? null : stagePlaceOf(place.stageId);
  if (at)
    return {
      region: at.regionKey,
      difficulty: at.difficulty,
      stage: at.stage,
      stageId: place.stageId,
    };
  const region = corpusRegionOfPlace(place);
  if (region == null) return null;
  return {
    region: region.key,
    difficulty: place.difficulty || undefined,
    stage: placeStep(place) ?? undefined,
  };
}

/** The handles a stage RESOLVE reads off a place — `resolveWholeStage` and
 *  `useStageFight` take exactly these, so a place and a fresh pick land on
 *  the same fight. Null for the arenas and for a place with no stage id. */
export function stageHandlesOfPlace(
  place: FightPlace | null,
): { region: string; difficulty: string; stage: number | null; stageId: number } | null {
  if (place == null || !hasPlace(place) || place.stageId == null) return null;
  const pick = pickOfPlace(place);
  if (pick?.region == null) return null;
  return {
    region: pick.region,
    difficulty: pick.difficulty ?? place.difficulty,
    stage: pick.stage ?? null,
    stageId: place.stageId,
  };
}

/** What the Stats column's live stage read takes, off a scenario: the place's
 *  handles plus which champion (and wave) the Enemy card was filled from.
 *  Nothing to read when the card was not filled from a stage champion. */
export function enemyFightCtx(s: OptimizerSettings): {
  stageId: number | null;
  round: number | null;
  region: string | null;
  enemy: { heroTypeId: number; level: number; grade: number; boss: boolean } | null;
} {
  const src = s.damage.enemy.source;
  const handles = stageHandlesOfPlace(s.damage.enemy.place);
  const who = src?.t === "stage" ? src.who : null;
  return {
    stageId: handles?.stageId ?? null,
    round: src?.t === "stage" ? src.round : null,
    region: handles?.region ?? null,
    enemy: who,
  };
}

/**
 * What a place is CALLED — the one namer, so a team's Where, the Enemy card,
 * the Stats column and the picker's own summary all say the same place the
 * same way. The region and the boss are the GAME's own names (SSOT #1); only
 * the frame around them is catalog text.
 *
 * Named from the corpus by stage id when it resolves, else from the place's
 * handles. A region with ONE stage is named by the place alone (the same rule that drops the picker's slider there) — "Amius
 * the Lunar Archon · Stage 1" numbers a ladder that does not exist. The tier
 * goes LAST, and only where the region ladders into several: a row ellipsing
 * on width loses the qualifier, not the name.
 */
export function placeLabel(t: TranslateFn, place: FightPlace | null): string {
  if (place == null) return t("enemy.nowhere");
  if (!hasPlace(place)) {
    switch (place.t) {
      case "arena":
        return t("fightPlace.arena");
      case "arena3x3":
        return t("fightPlace.arena3x3");
      case "liveArena":
        return t("fightPlace.liveArena");
    }
  }
  const at = place.stageId == null ? null : stagePlaceOf(place.stageId);
  const region = corpusRegionOfPlace(place);
  const difficulty = at?.difficulty ?? place.difficulty;
  if (region == null) {
    // A place newer than this build's corpus: its own handles, at least.
    switch (place.t) {
      case "dungeon":
        return t("fightPlace.stage", {
          place: dungeonRegionLabel(place.region),
          stage: place.stage,
        });
      case "stageArea":
      case "stage":
        return place.stage == null
          ? place.region
          : t("fightPlace.stage", { place: place.region, stage: place.stage });
      case "clanBoss":
        return t("fightPlace.clanBoss", {
          boss: markName(clanBossLabel(place.boss)),
          difficulty: clanBossDifficultyLabel(place.boss, place.difficulty),
        });
      case "doomTower":
        return t("fightPlace.floor", { place: t("fightPlace.kind.doomTower"), floor: place.floor });
      case "grimForest":
        return t("fightPlace.tiered", {
          place: t("fightPlace.kind.grimForest"),
          difficulty: difficultyLabel(place.difficulty),
        });
    }
  }
  const shape = stageShape(region.area);
  if (shape === "clanBoss") {
    const boss = clanBossForArea(region.area) ?? (place.t === "clanBoss" ? place.boss : null);
    return boss == null
      ? regionLabel(region)
      : t("fightPlace.clanBoss", {
          boss: markName(clanBossLabel(boss)),
          difficulty: clanBossDifficultyLabel(boss, difficulty),
        });
  }
  let name = regionLabel(region);
  const step = at?.stage ?? placeStep(place);
  const laddered = Object.values(region.difficulties).some((l) => l.ids.length > 1);
  const stage = stageName(region.key, step);
  if (shape === "roguelike") {
    // A roguelike stage NUMBER is meaningless, but the stage still is
    // something — name it by its node kind, or the pick reads as the whole
    // zone. Every difficulty lays the kinds out in the same order, so
    // whichever ladder holds the position agrees.
    const id = Object.values(region.difficulties)
      .map((l) => (step == null ? undefined : l.ids[step - 1]))
      .find((n) => n != null);
    const node = foggyForestNode(id);
    if (node != null) name = t("fightPlace.node", { place: name, node });
  } else if (stage != null) {
    name = t("fightPlace.node", { place: name, node: stage });
  } else if (step != null && laddered) {
    name =
      shape === "tower"
        ? t("fightPlace.floor", { place: name, floor: step })
        : t("fightPlace.stage", { place: name, stage: step });
  }
  // The difficulty only earns its words where the region HAS more than one —
  // a dungeon's lone "None" ladder would otherwise label every stage with a
  // tier that means nothing.
  const tiered = Object.keys(region.difficulties).length > 1;
  return tiered && difficulty
    ? t("fightPlace.tiered", { place: name, difficulty: difficultyLabel(difficulty) })
    : name;
}

/**
 * The enemy an ARCHIVED fight actually fielded, folded into the same
 * whole-stage shape a picked stage produces.
 *
 * This is the arena's answer. A stage-based fight resolves through
 * `resolveWholeStage`, which reads the line-up corpus — but the arenas
 * (and every other `stageShape: "none"` mode) HAVE no stage line-up, so the
 * only witness to who stood there is the capture itself. That is exactly the
 * flow this serves: fight an arena battle, lose it, optimize for that team.
 *
 * The numbers are the engine's OWN assembled block (`BattleUnit.stats`) — gear,
 * masteries, aura, relic and the arena bonus already folded in. No corpus could
 * state them: an opponent's build is not static data.
 *
 * Folded PER AXIS, matching `foldWholeStage`: the hardest value each axis
 * reached, across every enemy unit and every turn. Not one unit's sheet,
 * because the fast one is rarely the tanky one, and a build that beats the
 * per-axis maximum beats anything that team can field.
 *
 * Read across ALL turns rather than one, because `stats` is the CURRENT block:
 * a single turn's read would bake in whatever buffs and debuffs happened to be
 * standing at that instant. The per-axis max over the fight is the honest
 * ceiling — it is what the enemy actually reached.
 */
export async function foldArchivedEnemy(
  fightIndex: number,
): Promise<{ sheet: (number | null)[]; level: number | null; ignoreDef: number } | null> {
  const timeline = await api.recorderTimeline(fightIndex).catch(() => []);
  if (timeline.length === 0) return null;
  const sheet: (number | null)[] = Array.from({ length: STAT_COUNT }, () => null);
  let level: number | null = null;
  let ignoreDef = 0;
  let sawEnemy = false;
  // In FLIGHT together, not one after the other: a long fight has hundreds of
  // recorded turns, and awaiting each snapshot in turn made this N sequential
  // IPC round trips with the Enemy card frozen for all of them. The fold is a
  // per-axis max, so order does not matter.
  //
  // In BATCHES, though, not all at once: every snapshot is a full deep clone
  // of both teams serialized across the IPC boundary, so a several-hundred-turn
  // fight requested in one breath holds the whole recording in memory twice
  // over. A batch is folded and dropped before the next one is asked for, so
  // the peak is one batch rather than the fight.
  const BATCH = 32;
  for (let from = 0; from < timeline.length; from += BATCH) {
    const snaps = await Promise.all(
      timeline
        .slice(from, from + BATCH)
        .map((turn) => api.recorderSnapshot(fightIndex, turn.index).catch(() => null)),
    );
    for (const snap of snaps) {
      if (snap == null) continue;
      for (const team of snap.teams) {
        if (team.is_player) continue;
        for (const unit of team.units) {
          sawEnemy = true;
          ENGINE_STAT_FIELDS.forEach((field, axis) => {
            if (field == null) return;
            const v = unit.stats[field];
            if (typeof v !== "number" || v === 0) return;
            const at = sheet[axis];
            if (at == null || v > at) sheet[axis] = v;
          });
          // Ignore DEF rides the same block — the engine states it as a stat, so
          // the fight itself answers what no corpus can: how much of our DEF this
          // opponent's build actually skips. A fraction, like the crit axes.
          const ig = unit.stats[IGNORE_DEF_FIELD];
          if (typeof ig === "number" && ig > ignoreDef) ignoreDef = ig;
          if (unit.level > 0 && (level == null || unit.level > level)) level = unit.level;
        }
      }
    }
  }
  return sawEnemy ? { sheet, level, ignoreDef } : null;
}

/**
 * A starred fight's saved label, split into the two things a row shows: what
 * was starred, and where it is.
 *
 * The label is built by the stage picker as `[...placeText(), name].join(" · ")`
 * — "Dungeons · Dragon's Lair · Brutal · Stage 25 · Wave 2 · Kael" — and the
 * star menus used to render that whole string as a bare menu row, with no
 * icon, no truncation and no width cap, so a long one simply ran past the
 * paper.
 *
 * For a CHAMPION star the last segment is who was starred and everything
 * before it is the place, which is exactly the row's name/detail split. The
 * label is the user's to RENAME, so a label with no separator in it is taken
 * whole as the name with no place line — they chose those words.
 *
 * A WHOLE-STAGE star is not split at all. Its label ends at the stage, so it
 * is place from end to end, and taking the last segment titled the row
 * "Stage 25" with "Dungeons · Dragon's Lair · Brutal" demoted to detail — the
 * place cut in half and a stage number standing in as the row's identity.
 * `who` is what tells the two apart, and it is stored on every star, so the
 * question is answered from structure instead of from where the separators
 * happen to fall. That matters twice over: `placeText()` is `t()` output, so
 * a locale whose "Stage {n}" or tier name contains a middle dot would
 * re-partition the label arbitrarily — the "never do word surgery on a
 * finished sentence" rule, applied to a sentence we generated ourselves.
 */
export function starredLabelParts(
  label: string,
  /** The champion this star names, from `NamedEnemy.who` — null for a star
   *  that is about the whole stage. */
  who: { heroTypeId: number; slot: number } | null,
): { name: string; place: string | null } {
  const whole = label.trim() || label;
  // The stage itself: the label IS the place, so it is the row's name and
  // there is nothing left to put underneath it.
  if (who == null) return { name: whole, place: null };
  const parts = label
    .split("·")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) return { name: whole, place: null };
  return { name: parts[parts.length - 1]!, place: parts.slice(0, -1).join(" · ") };
}

/** The fold key for a surface that SEEDS a team: what it would build, and
 *  where. Two fights answering the same here are one choice. A capture with
 *  no team is never folded — it seeds nothing, and the seed menus drop it
 *  before this anyway.
 *
 *  GEAR IS NOT IN IT. A pick now carries the build the
 *  fight wore, so a re-gear mid-farm does make two runs different seeds — but
 *  splitting the row is the wrong answer to that: the ten runs are still one
 *  thing that happened, and one place, and a reader scanning the menu wants
 *  one row for them. The row folds as it always did, its click seeds the
 *  NEWEST build, and the builds underneath are reached through the row's own
 *  chevron (`gearVariants`). One row, every choice still reachable.
 *
 *  THE OPPONENTS COUNT IN AN ARENA, and only there
 *  ("u can not group arena though"). Every arena battle carries the SAME
 *  `stageId` — the three arenas are one area with one stage each — so a key
 *  of place + team folds an entire evening's arena fights into one row,
 *  however different the teams across from them were. A stage fight is the
 *  opposite: the enemies ARE the stage, so including them would fold nothing
 *  while making the key longer.
 *
 *  It is also exactly what the ROW shows. An arena row is told apart by its
 *  opponents' portraits, so two rows that fold must be two rows a reader
 *  could not have told apart either. */
export function seedKey(f: FightDigest): string | null {
  if (f.allyTypeIds.length === 0) return null;
  const place = f.stageId > 0 ? placeOfStageId(f.stageId) : null;
  const arena = place != null && !hasPlace(place);
  const team = f.allyTypeIds.join(",");
  // NO PLACE RECORDED counts the opponents too, for the arena's reason: the
  // argument for leaving them out is "the enemies ARE the stage", and a
  // capture with no stage has no such thing to stand for them. Without this,
  // every placeless fight one team ever had folds into a single row that
  // says only "Place not recorded" — two battles a reader CAN tell apart,
  // by the portraits the row draws.
  return arena || place == null
    ? `${f.stageId}:${team}:vs${f.enemyTypeIds.join(",")}`
    : `${f.stageId}:${team}`;
}

/** The fold key of EVERY past-battle list (`FightSeedMenu`): a farm run is
 *  ONE row, whoever played each of its battles. A farm swaps champions between
 *  battles as they level, so `seedKey` split the run into a row per swap;
 *  a farm run is several repeats of one battle.
 *  The farm's tag goes first; every other fight folds by
 *  `seedKey` as before. A farm row stands for several teams, so a pick off its
 *  chevron seeds that battle's own (`gearVariants` splits by team too). */
export function historyKey(f: FightDigest): string | null {
  return f.farmRunId ? `farm:${f.farmRunId}` : seedKey(f);
}

/** WHAT THIS FIGHT'S TEAM WORE, as one comparable string — the handle that
 *  tells two runs of one stage apart when the gear changed between them.
 *
 *  NOT part of `seedKey`: a build change does not split the row (that would
 *  scatter a farm run across the menu). It divides the row's fights into the
 *  choices its chevron offers (`gearVariants`), so the run stays one row and
 *  every build under it is still reachable.
 *
 *  Slot by slot in board order (`allyGear` is parallel to `allyTypeIds`, which
 *  `seedKey` already pins), each slot's pieces sorted numerically — a plain
 *  `JSON.stringify` compares insertion order and would call one build two.
 *
 *  Empty for a capture with no gear (one archived before it was recorded), so
 *  those all answer alike and offer no choice to make. */
export function gearMark(f: FightDigest): string {
  const gear = f.allyGear ?? [];
  if (gear.length === 0) return "";
  return `:g${gear.map((worn) => `[${wornMark(worn)}]`).join(";")}`;
}

/** THE DISTINCT BUILDS inside one folded run — what the row's chevron offers.
 *
 * A group is consecutive fights of one team at one place (`seedKey`), or one
 * farm run (`historyKey`), whose teams differ per swap and split here. Across
 * those the GEAR can still have changed, and each build is a different thing
 * to restore, so the row folds them all and this says which choices are really
 * under it: one entry per distinct build, each with the fights that wore it.
 *
 * NEWEST FIRST, and the first entry is what a plain click seeds — a row means
 * the most recent thing that happened, and the menu's rows are newest-first
 * already, so `fights` arriving in that order is what makes this true.
 *
 * ONE variant (or none) means there is nothing to choose: the caller draws no
 * chevron at all rather than a submenu with a single row in it.
 */
export function gearVariants(fights: readonly FightDigest[]): {
  /** The newest fight wearing this build — what picking the variant seeds. */
  head: FightDigest;
  /** Every fight in the run that wore it, newest first. */
  all: FightDigest[];
}[] {
  const out: { head: FightDigest; all: FightDigest[]; mark: string }[] = [];
  for (const f of fights) {
    // The TEAM too: a farm run's row (`historyKey`) can span champion swaps,
    // and another team is another thing to seed. One team everywhere else.
    const mark = `${f.allyTypeIds.join(",")}${gearMark(f)}`;
    // Grouped by BUILD, not by run: a team geared A, then B, then back to A is
    // two choices, not three. The user is picking a build to restore, and the
    // same build twice is the same pick — its newest fight already heads it.
    const had = out.find((v) => v.mark === mark);
    if (had) had.all.push(f);
    else out.push({ head: f, all: [f], mark });
  }
  return out.map(({ head, all }) => ({ head, all }));
}

/**
 * A COLOUR PER SETUP, PER BOARD SLOT, across one folded run — by slot, so two
 * of one champion are told apart.
 *
 * Two builds of one team differ in WHICH champions were re-geared, and with
 * three or more builds "differs from the newest" stops being enough: a reader
 * wants to see that rows 2 and 4 have her in the same gear while row 3 does
 * not. So each champion's distinct setups are numbered
 * in the order they appear — newest first — and every setup past her newest
 * takes a colour of its own from the app's seed palette.
 *
 * The NEWEST build is the reference: whatever she wears there is setup 0 and
 * is never dotted, on any row. A champion who never changed therefore carries
 * no dot anywhere, and a dot always means "not what the row above them all
 * would give you".
 *
 * Returns one map per build, parallel to `builds`, keyed by board slot.
 */
export function buildChangeColors(
  builds: readonly { allyGear: readonly Record<string, number>[] }[],
): Map<number, string>[] {
  // Every slot any build gears — one only ONE build gears has still changed,
  // which is what a sold or newly-equipped piece looks like.
  const slots = Math.max(0, ...builds.map((b) => b.allyGear?.length ?? 0));

  /** slot → its setups in order of first appearance, as comparable marks.
   *  Index 0 is the newest build's, because `builds` is newest first. */
  const setups = Array.from({ length: slots }, (_, i) => {
    const seen: string[] = [];
    for (const b of builds) {
      const mark = wornMark(b.allyGear?.[i]);
      if (!seen.includes(mark)) seen.push(mark);
    }
    return seen;
  });

  return builds.map((b) =>
    setups.reduce((out, seen, i) => {
      const at = seen.indexOf(wornMark(b.allyGear?.[i]));
      // Setup 0 is the newest build's — the reference, never dotted. A
      // slot with only one setup can never reach here.
      if (at > 0) out.set(i, DEFAULT_TAG_COLORS[(at - 1) % DEFAULT_TAG_COLORS.length]!);
      return out;
    }, new Map<number, string>()),
  );
}

/** ONE CHAMPION's worn gear as a comparable string. Sorted by slot, so two
 *  captures of one setup answer alike however their keys were serialized —
 *  the same rule `gearMark` follows for a whole team. */
function wornMark(worn: Record<string, number> | undefined): string {
  return Object.entries(worn ?? {})
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([slot, id]) => `${slot}=${id}`)
    .join(".");
}
