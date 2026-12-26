// Reverse-engineered game-constant SSOT, shared verbatim with the Rust bridge
// client (gamelink::surface) and the C# plugin. TS reads the *same*
// `shared/game-surface.json` — never redeclare a game-derived string here;
// import it from this module.
import gameSurface from "../shared/game-surface.json" with { type: "json" };

export default gameSurface;
export type GameSurface = typeof gameSurface;

const AREAS = gameSurface.areas as {
  difficultyNames: Record<string, string>;
  areaGates: Record<string, string>;
};

/** A difficulty as the game NAMES it — `Insane` is displayed "Nightmare". */
export function difficultyLabel(key: string): string {
  return AREAS.difficultyNames[key] ?? key;
}

/** The area key whose door is navigation target `gate` (SSOT
 *  `areas.areaGates`), or null. */
export function areaOfGate(gate: string): string | null {
  return Object.entries(AREAS.areaGates).find(([, g]) => g === gate)?.[0] ?? null;
}

/** The boss's own turns a battle on `stageId` also ends at (SSOT
 *  `areas.bossTurnCaps`); null where only the all-unit cap ends it. */
export function bossTurnCap(stageId: number | null): number | null {
  if (stageId == null) return null;
  const caps = gameSurface.areas.bossTurnCaps as Record<string, number | undefined>;
  return caps[String(stageId)] ?? null;
}

/** The turn cap a fight at `area` (an `AreaTypeId`) usually carries, before
 *  a roll-out has read the fight's own (SSOT `battle.shadow.maxTurnsByArea`,
 *  else `maxTurnsUsual`). */
export function usualMaxTurns(area: string | null): number {
  const byArea = gameSurface.battle.shadow.maxTurnsByArea as Record<string, number | undefined>;
  return (area == null ? undefined : byArea[area]) ?? gameSurface.battle.shadow.maxTurnsUsual;
}

/** A resource name reduced to what the enum key and the sprite name AGREE on
 *  (SSOT `icons.resourceNameFold`): the board asks `MedalGold` and the art is
 *  `Medal_Gold`, and not one of the 93 live keys matches a sprite exactly.
 *  The resource art and the open picker's price (a sprite name) both go
 *  through it. */
export function foldResourceName(name: string): string {
  const fold = gameSurface.icons.resourceNameFold;
  let out = name.split(fold.drop).join("");
  if (fold.foldCase) out = out.toLowerCase();
  if (fold.dropTrailingS) out = out.replace(/s$/, "");
  return out;
}

// ------------------------------ clan bosses ---------------------------------
// The three clan-boss modes and their difficulty ladders.
//
// EVERY BOSS HAS ITS OWN LADDER, AND THEY DISAGREE ON BOTH ENDS (probed live,
// see the SSOT's `_difficultyComment`): the Hydra has no Easy and
// numbers Normal from 0, the Chimera reserves 0 for Unknown and so numbers
// Easy from 1. Nothing here may assume a shared table — a tier is only ever
// looked up THROUGH its boss, which is why every accessor below takes one.

type BossEntry = {
  label: string;
  transition: string;
  area: string;
  difficultyEnum: string;
  /** Whether this boss's fight carries TRIALS (the Chimera's 27). Absent =
   *  no. Flagged in the SSOT so nothing outside this module has to spell a
   *  boss key to ask the question. */
  trials?: boolean;
  /** When the key is taken: "accept" (only an accepted result — a retry
   *  is free) or "finish" (every battle). */
  charged: string;
  difficulties: Record<string, { name: string; value: number }>;
};

export type ClanBossKey = keyof typeof gameSurface.clanBoss.bosses;

const BOSSES = gameSurface.clanBoss.bosses as unknown as Record<string, BossEntry>;

export const CLAN_BOSSES = Object.keys(BOSSES) as ClanBossKey[];

/** Display name of a boss ("demonLord" → "Demon Lord"). */
export function clanBossLabel(boss: string): string {
  return BOSSES[boss]?.label ?? boss;
}

/** Each boss's tiers by the game's own `DifficultyId` name — the one
 *  spelling the SSOT, the corpus and a picked place share (SSOT
 *  `clanBoss._keyComment`), so the lookup is exact. A Map, not the parsed
 *  object: an object index answers "constructor" or "toString" with
 *  `Object.prototype`'s member, and a tier nobody has would read as one. */
const TIERS_BY_BOSS = new Map(
  Object.entries(BOSSES).map(([boss, b]) => [boss, new Map(Object.entries(b.difficulties))]),
);

const tierOf = (boss: string, difficulty: string) => TIERS_BY_BOSS.get(boss)?.get(difficulty);

/** Display name of one of THIS boss's tiers ("UltraNightmare" → "Ultra
 *  Nightmare"). The boss is required: the same key can name a different tier
 *  on another boss, and an unknown key must read as itself rather than borrow
 *  a neighbour's label. */
export function clanBossDifficultyLabel(boss: string, difficulty: string): string {
  return tierOf(boss, difficulty)?.name ?? difficulty;
}

/** `difficulty` when this boss offers that tier, else null — which is how
 *  a Hydra rejects an "Easy" it does not offer. */
export function clanBossDifficultyKey(boss: string, difficulty: string): string | null {
  return tierOf(boss, difficulty) ? difficulty : null;
}

/** The clan boss that lives in a stage-corpus area (`AreaTypeId` name), or
 *  null when the area is not a clan boss at all. The join lives in the SSOT
 *  (`clanBoss.bosses[].area`) so neither side spells the other's names. */
export function clanBossForArea(areaKey: string): ClanBossKey | null {
  const found = Object.entries(BOSSES).find(([, b]) => b.area === areaKey);
  return (found?.[0] as ClanBossKey | undefined) ?? null;
}

/** The stage-corpus area (`AreaTypeId` name) a clan boss lives in, or null
 *  when the boss is not one the SSOT carries. The other direction of
 *  `clanBossForArea`, off the same `clanBoss.bosses[].area` join. */
export function clanBossArea(boss: string): string | null {
  return BOSSES[boss]?.area ?? null;
}

/** Whether a fight against this boss carries TRIALS — the Chimera's 27, read
 *  off the boss hero. The flag is the SSOT's (`clanBoss.bosses[].trials`), so
 *  a screen that wants a trials row never spells a boss's key itself. */
export function clanBossHasTrials(boss: string): boolean {
  return BOSSES[boss]?.trials === true;
}

/** Whether this boss takes its key only when a result is ACCEPTED, so a
 *  retry costs nothing (the Hydra and the Chimera; SSOT
 *  `clanBoss.bosses[].charged`). */
export function clanBossRetriesFree(boss: string): boolean {
  return BOSSES[boss]?.charged === "accept";
}

/** The tiers this boss actually offers, in ladder order (easiest first). */
export function clanBossDifficulties(boss: string): string[] {
  return Object.keys(BOSSES[boss]?.difficulties ?? {});
}
