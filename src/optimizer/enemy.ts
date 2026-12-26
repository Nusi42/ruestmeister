// THE ENEMY'S ONE DOOR. Every way a fight reaches the
// Enemy card — a stage pick, a numbers enemy, a starred fight, an archived
// battle, a bare place — lands through the functions here, so the card's
// chips, the Stats tab's enemy column, the Teams page's Purpose card and the
// archive seed cannot disagree about a fight they all claim to describe.
// Nothing outside this file writes `damage.enemy.place`, `.source`, `.kind`,
// `.dungeon` or the caps.

import { api, type AppConfig, type HeroRow, type NamedEnemy } from "../api";
import { type FightPlace } from "../plans";
import { foldArchivedEnemy, placeArea, placeIsDungeon, placeOfPick } from "../fightPlace";
import { resolveNamedEnemy, resolveWholeStage, type StagePick } from "../stagePicker";
import {
  champIndex,
  ENEMY_SHEET_AXES,
  enemyDefaults,
  layScenarioOnPlan,
  materializedTeamPlan,
  namedEnemyPatch,
  sheetValue,
  teamFromSquad,
  teamsWithNew,
  type EnemyConfig,
  type OptimizerSettings,
  type Team,
  type TeamGearEntry,
  type Teams,
  type UiChampion,
} from "./model";
import { teamScenarioSettings } from "./teamScenario";

/**
 * Write a PLACE into the enemy — the ONE door a place comes through into a
 * scenario (the Enemy row on the Teams page and the one
 * on the Enemy card are the same control writing the same field). Sets the
 * enemy's place, the Observatory area it implies and whether the fight is
 * DUNGEON content; the enemy's NUMBERS are not touched — a fill does that.
 */
export function setPlace(s: OptimizerSettings, place: FightPlace | null) {
  s.damage.enemy.place = place == null ? null : structuredClone(place);
  // The area follows the place — they can never disagree: a place with no
  // bonus row of its own clears it. Only Nowhere leaves the area as the user
  // had it: there is nothing to follow.
  if (place != null) s.context.area = placeArea(place);
  // So does whether the fight is DUNGEON content — the game's own
  // classification of the region (SSOT `areas.dungeonAreas`). SET, never left
  // alone: a stale true from a previous Dragon's Lair pick would fold the
  // Dungeon axes into a Doom Tower fight.
  s.damage.enemy.dungeon = placeIsDungeon(place);
}

/**
 * Fill the Enemy card from a stage pick — the ONE place that translates a
 * `StagePick` into scenario state: the place it names (through `setPlace`),
 * the champion or whole stage it was read from (`enemy.source`) and the
 * numbers the fold resolved. A starred fight resolves to the same pick
 * (`resolveNamedEnemy`) and lands here too.
 *
 * Every surface that opens the picker (the Enemy row, the Stats tab's enemy
 * column, the archive seed) lands here, so they cannot disagree about a
 * fight they all claim to describe.
 */
export function applyStagePick(s: OptimizerSettings, pick: StagePick): boolean {
  // FAILS CLOSED, and SAYS SO. A pick whose region this build's corpus places
  // in no area resolves to no place, and filling the card from it anyway
  // would leave the numbers describing one fight while `place`, `dungeon` and
  // `context.area` still described the previous one — three surfaces, three
  // answers. Reached from the archive seed and a stored named enemy, not just
  // the picker, so the region CAN be one a later corpus dropped. The caller
  // reads the answer here rather than re-reading the place off the document.
  const place = placeOfPick(pick);
  if (place == null) return false;
  setPlace(s, place);
  // The picked champion's own Ignore DEF, and 0 when we cannot know it —
  // which, from a stage pick, is always: no corpus carries the value (the hero
  // sheet has eight axes and this is not one of them), and a kit that ignores
  // DEF does it per skill, often on a chance, so there is no one number to
  // read. SET, never left alone, for the same reason `dungeon` is: a stale 50%
  // from a "Sturdy" PvP enemy would silently halve the DEF term of every eHP
  // scored against a dungeon boss.
  s.damage.enemy.ignoreDef = 0;
  // A stage-wide pick and a champion pick are RIVAL answers, so the source
  // carries exactly one of them — the column reads it back. The resolved
  // sheet rides along either way: it is what `enemyEdited` compares the
  // card against once the user types over a number.
  s.damage.enemy.source = {
    t: "stage",
    who:
      pick.enemy == null
        ? null
        : {
            heroTypeId: pick.enemy.heroTypeId,
            level: pick.enemy.level,
            grade: pick.enemy.grade,
            boss: pick.boss,
          },
    round: pick.round,
    sheet: pick.sheet ?? null,
  };
  // Both shapes of pick fill the Enemy card THE SAME WAY, so this is written
  // once. A champion pick states her own sheet — the type's base stats scaled
  // to her level and rank with the stage's tuning on top (`stageEnemySheet`);
  // a whole-stage pick states the hardest value per axis across everyone on
  // it. Either way it is a sheet, a kind, a level and the caps.
  if (pick.wholeStage || pick.enemy != null) {
    // The picker's OWN reading of boss-or-not (the flag behind its "boss"
    // chip) — the champion type and the stage slot together, since neither
    // witness covers the corpus alone and the slot bit reads false even for
    // the dungeon dragon. For a whole stage: boss-shaped whenever ANY
    // champion on it is one.
    s.damage.enemy.kind = pick.boss ? "boss" : "wave";
    // The EXACT max-HP damage cap, straight off the "Almighty …" passive —
    // a picked champion is a named boss, so there is no need to guess between
    // the 10% and 5% rosters, and a boss without the passive (Wyrm, Warchief
    // & co.) correctly clears the field rather than inheriting the kind
    // default. The Demon Lord and the Chimera state theirs in HP rather than
    // as a share, resolved at the owner's level, so the card fills the tier's
    // real number (Nightmare Chimera = 180,000). Across a whole stage the
    // STRICTEST cap binds.
    s.damage.enemy.maxHpCap = pick.maxHpCap;
    s.damage.enemy.maxHpCapFlat = pick.maxHpCapFlat;
    // WHERE that cap binds travels with it — the Chimera's clamps the initial
    // formula value, every other boss's the finished hit. Without this the
    // solver folds no Chimera cap at all.
    s.damage.enemy.maxHpCapFlatIsInitial = pick.maxHpCapFlatIsInitial;
    // The level the pick states — hers, or the hardest on the stage. Absent
    // only for a bare place, and then the card keeps what it had: the damage
    // formulas divide by it, so 0 is not a softer fight but a broken one.
    if (pick.level != null) s.damage.enemy.level = pick.level;
    writeSheet(s.damage.enemy, pick.sheet);
  }
  return true;
}

/**
 * Fill the Enemy card from an ARCHIVED fight's own opponents — the arena's
 * answer, where no stage line-up exists to read.
 *
 * A sibling of `applyStagePick`, deliberately beside it and sharing
 * `writeSheet`, so the two ways a fight reaches this card cannot drift apart
 * about which axes it states. The place is left as the caller set it (the
 * arena the capture ran in): these numbers describe no stage champion.
 *
 * Unlike a stage pick, `ignoreDef` is SET rather than zeroed: the engine states
 * Ignore DEF as a stat on the unit, so a capture answers what static data
 * cannot — how much DEF this opponent's build actually skipped.
 */
export function applyArchivedEnemy(
  s: OptimizerSettings,
  fold: { sheet: (number | null)[]; level: number | null; ignoreDef: number },
  key: string,
) {
  s.damage.enemy.source = { t: "battle", key, sheet: fold.sheet };
  // A PvP opponent is neither a boss nor a wave, and no dungeon bonus applies.
  s.damage.enemy.kind = "pvp";
  s.damage.enemy.dungeon = false;
  s.damage.enemy.maxHpCap = null;
  s.damage.enemy.maxHpCapFlat = null;
  s.damage.enemy.maxHpCapFlatIsInitial = false;
  s.damage.enemy.ignoreDef = fold.ignoreDef;
  if (fold.level != null) s.damage.enemy.level = fold.level;
  writeSheet(s.damage.enemy, fold.sheet);
}

/** EVERY axis the card holds, from a resolved sheet — the model's
 *  `ENEMY_SHEET_AXES`, the same six the edit check reads. A stat the sheet
 *  cannot state keeps whatever the user put there. */
function writeSheet(e: EnemyConfig, sheet: (number | null)[] | null | undefined) {
  for (const [axis, key] of ENEMY_SHEET_AXES) {
    const v = sheet?.[axis];
    if (v != null) e[key] = sheetValue(axis, v);
  }
}

/**
 * Fill the Enemy card from a NUMBERS enemy — the ONE place that does it, for
 * the same reason `applyStagePick` is one place: the Enemy card's chips and
 * the Stats tab's menu must land on byte-identical settings.
 *
 * `start` is the configured Enemy defaults (`enemyDefaults`) — a clean fight,
 * so no DEF-destroyed percentage or status effect survives from the last
 * enemy. The PLACE is kept: a numbers enemy says
 * nothing about where, so "Sturdy" at the arena stays at the arena. `null`
 * is "Clear": back to the defaults, aimed at whatever they name.
 */
export function applyNamedEnemy(
  s: OptimizerSettings,
  start: EnemyConfig,
  named: NamedEnemy | null,
) {
  const place = s.damage.enemy.place;
  s.damage.enemy = {
    ...start,
    ...(named ? namedEnemyPatch(named) : {}),
    place,
    source: named ? { t: "named", id: named.id } : start.source,
    // Dungeon-ness follows the place, never the enemy.
    dungeon: placeIsDungeon(place),
  };
  s.damage.enemyEffects = [];
}

/**
 * The place changed under the enemy — what the card aims at now. A PLACE
 * with a stage re-aims at the whole stage (the enemy
 * follows the place); an arena or Nowhere keeps a numbers enemy as it was
 * and drops a stage enemy, which no longer describes anything, back to the
 * defaults. Async because the whole-stage fold reads the line-up corpus.
 */
export async function reaimForPlace(
  s: OptimizerSettings,
  place: FightPlace | null,
  start: EnemyConfig,
  heroOf?: (typeId: number) => HeroRow | undefined,
): Promise<void> {
  setPlace(s, place);
  const pick = place == null ? null : await resolveWholeStage(place, heroOf).catch(() => null);
  // The pick's own answer, never `pick != null`: `applyStagePick` FAILS
  // CLOSED on a region this build's corpus places in no area and writes
  // NOTHING, so treating "there was a pick" as "the card was filled" left the
  // new place beside the previous fight's numbers — the three-way
  // disagreement the fail-closed exists to prevent.
  if (pick != null && applyStagePick(s, pick)) return;
  if (s.damage.enemy.source?.t === "stage") applyNamedEnemy(s, start, null);
}

/**
 * Aim the card at a NAMED enemy — a numbers one, or a starred fight — the one
 * door the Enemy card's chips and the Stats column's menu share. A numbers
 * enemy fills the card and leaves the place; a PLACED one resolves through
 * the corpus first (async) and moves the place with it.
 * One whose stage or slot the game no longer carries applies
 * NOTHING rather than half a fight — the entry stays in the list, so the
 * user can see which one went stale. `null` is "Clear": back to `start`.
 */
export function aimNamedEnemy(
  set: (mut: (s: OptimizerSettings) => void) => void,
  start: EnemyConfig,
  named: NamedEnemy | null,
  heroOf: (typeId: number) => HeroRow | undefined,
): void {
  if (named?.place == null) {
    set((s) => applyNamedEnemy(s, start, named));
    return;
  }
  void resolveNamedEnemy(named, heroOf).then((pick) => {
    if (pick != null) set((s) => applyStagePick(s, pick));
  });
}

/**
 * A team born AT a place is born AIMED at it ("from a
 * battle" then Optimize named the stage over all-zero numbers). The
 * Optimizer's Team setup card reads the shared enemy, and a plan with a place
 * but no enemy under it is the unaimed zeros (`sharedScenarioOf`) — so the
 * stage is resolved through the same door the Where row takes
 * (`reaimForPlace`) and laid on the plan before the first save.
 *
 * ONE function because every "Save as team" is this question: the Teams page
 * had it, the Battle screen's and the Optimizer's row actions were written
 * without it, and a team kept from the same battle came out aimed or unaimed
 * depending on which screen kept it.
 *
 * `fightKey` is the archived capture it was seeded from, for the fights that
 * have NO STAGE TO READ — an arena (or any `stageShape: "none"` mode) fields
 * no line-up a corpus could know. The capture is then the only witness to who
 * stood there, so the enemy comes from what was actually fought: the hardest
 * value per axis across every opponent and every turn (`foldArchivedEnemy`).
 * The SAME order the Optimizer's own seed takes (`seedFromFight`): the stage
 * first where there is one, the capture where there is not.
 */
export async function teamAimedAtBirth(
  team: Team,
  place: FightPlace | null,
  fightKey: string | null,
  config: AppConfig | null | undefined,
  heroOf?: (typeId: number) => HeroRow | undefined,
): Promise<Team> {
  if (place == null && fightKey == null) return team;
  const plan = materializedTeamPlan(team);
  const s = teamScenarioSettings(config, plan, place);
  // The floor is the configured defaults, not the unaimed zeros a fresh plan
  // seeds — an axis the stage cannot state reads as the usual enemy rather
  // than as 0.
  s.damage.enemy = { ...enemyDefaults(config), place };
  if (place != null) await reaimForPlace(s, place, enemyDefaults(config), heroOf);
  if (s.damage.enemy.source?.t !== "stage" && fightKey != null) {
    // BOTH awaits inside the catch: opening the capture is the step that
    // rejects (a fight pruned from the archive since the menu listed it), and
    // a `.catch` on the fold alone never sees it — the throw escaped and the
    // team was never saved at all. Best-effort means the half we have lands.
    const fold = await api
      .fightArchiveOpen(fightKey)
      .then(foldArchivedEnemy)
      .catch(() => null);
    if (fold != null) applyArchivedEnemy(s, fold, fightKey);
  }
  layScenarioOnPlan(plan, s);
  return { ...team, plan };
}

/**
 * KEEP A SQUAD AS A TEAM — the one "Save as team" behind every row that
 * offers it: the squad standing in the game, the champions on screen, and a
 * past battle with the build it wore and the stage it ran on. Built
 * (`teamFromSquad`), then aimed (`teamAimedAtBirth`), then appended.
 *
 * Returns the new team's id beside the teams to save, or null for a squad
 * with nobody in it. How MANY make a team is the caller's rule, not this
 * one's: the Battle screen keeps a solo farmer, the Optimizer's Team mode
 * starts at `TEAM_MIN_MEMBERS` — and offers the action only from there.
 */
export async function teamsWithKeptSquad(
  account: { teams: Teams; champions: readonly UiChampion[] },
  name: string,
  squad: {
    members: readonly number[];
    place: FightPlace | null;
    gear?: Record<string, TeamGearEntry>;
    /** The archived capture it came from — see `teamAimedAtBirth`. */
    fightKey?: string | null;
    /** The group it is born in (the name dialog's picker); null = none. */
    group?: string | null;
  },
  config: AppConfig | null | undefined,
  heroOf?: (typeId: number) => HeroRow | undefined,
): Promise<{ id: string; teams: Teams } | null> {
  if (squad.members.length === 0) return null;
  const born = teamFromSquad(name, account.teams, champIndex(account.champions), squad);
  const team = await teamAimedAtBirth(born, squad.place, squad.fightKey ?? null, config, heroOf);
  const id = crypto.randomUUID();
  return { id, teams: teamsWithNew(account.teams, id, team) };
}
