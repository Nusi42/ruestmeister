// A BATTLE'S BUILD IN THE APP'S OWN GEAR SURFACES. The battle's setup hands
// over every champion's pieces — the enemy's too —
// and the app already has the look for a build: the Gear cell (`SetsCell`)
// and the champion card (`ChampSummary`). Both take account-shaped pieces
// and a champion; this turns a battle's build into exactly those, so an
// enemy reads the way our own champions always have. No new look.

import type { BattleUnit, BuildPiece, FightDigest, SlotBuild, UnitSetup } from "./api";
import { draftLeader, type ArenaBattle, type UnitBuild } from "./arenaLog";
import { placeOfStageId } from "./fightPlace";
import { baseTypeId } from "./heroKind";
import gameSurface from "./gameSurface";
import { setsOfPieces } from "./optimizer/gearDetail";
import { champAtFight, SLOT_IDS_DISPLAY, type UiChampion, type UiPiece } from "./optimizer/model";

/** A battle states no piece LEVEL; the piece map leaves the badge off. */
export const UNKNOWN_LEVEL = -1;

/** One battle build as the gear surfaces take it. */
export type BattleGear = {
  pieceById: Map<number, UiPiece>;
  pieceIds: number[];
  /** setKindId → count, as `SetsCell` draws them. */
  sets: [number, number][];
  /** The slots nothing was worn in, in the game's display order. */
  empty: number[];
  /** The setup slot it came from — her awakening, blessing and relic as the
   *  battle held them (`gearOfUnit`; absent from a logged build). */
  build?: SlotBuild;
};

/** Battle pieces as account-shaped ones. Ids are the negative slot: unique
 *  within one build, and never an owned piece's. */
export function battleGear(pieces: readonly BuildPiece[]): BattleGear {
  const list: UiPiece[] = pieces.map((p) => ({
    id: -p.slot,
    slot: p.slot,
    set: p.set,
    rank: p.rank,
    rarity: p.rarity,
    level: UNKNOWN_LEVEL,
    ascendLevel: p.ascend,
    locked: false,
    requiredFaction: 0,
    mainKey: null,
    lines: [],
    anomalous: [],
    owner: null,
    inbox: false,
    reworked: false,
  }));
  const pieceById = new Map(list.map((p) => [p.id, p]));
  const pieceIds = list.map((p) => p.id);
  const worn = new Set(pieces.map((p) => p.slot));
  return {
    pieceById,
    pieceIds,
    sets: setsOfPieces(pieceIds, pieceById),
    empty: SLOT_IDS_DISPLAY.filter((s) => !worn.has(s)),
  };
}

/** A board unit's build out of the battle's setup: same side, same champion,
 *  and — where both name one — the same copy. Null where the setup carries
 *  none (a PvE enemy, a summon, a recording made before builds were read). */
export function buildOfUnit(
  builds: readonly SlotBuild[] | undefined,
  u: BattleUnit,
  ally: boolean,
): SlotBuild | null {
  const same = (b: SlotBuild) => b.ally === ally && b.type_id === u.type_id;
  const mine = (builds ?? []).filter(same);
  return (
    mine.find((b) => !b.inventory_hero_id || b.inventory_hero_id === u.inventory_hero_id) ??
    mine[0] ??
    null
  );
}

/** `buildOfUnit` as the Gear cell takes it. A setup that lists OUR champion
 *  wearing nothing is a real answer — nine empty slots — not a missing one;
 *  an enemy wearing nothing gets null. */
export function gearOfUnit(
  builds: readonly SlotBuild[] | undefined,
  u: BattleUnit,
  ally: boolean,
): BattleGear | null {
  const b = buildOfUnit(builds, u, ally);
  // An ENEMY wearing nothing is a PvE stage's champion:
  // its nine empty slots say nothing, so the card draws no
  // Gear cell. Ours wearing nothing still shows — that is worth seeing. So does
  // an opponent whose pieces are not shown (`asSeen`): the rest of her build is.
  if (!b || (!ally && b.pieces.length === 0 && !u.shares)) return null;
  return { ...battleGear(b.pieces), build: b };
}

/** The champion card's subject for a battle build: the fight's stats and
 *  setup (`champAtFight`), wearing the battle's pieces, with its masteries.
 *  `live` is our own copy where we have one — her portrait, tags and relic. */
export function champOfSetup(
  typeId: number,
  setup: UnitSetup,
  gear: BattleGear,
  live: UiChampion | null,
): UiChampion | null {
  const equipped = Object.fromEntries(
    [...gear.pieceById.values()].map((p) => [String(p.slot), p.id]),
  );
  const champ = champAtFight(typeId, setup, equipped, live);
  return champ && (setup.masteries?.length ? { ...champ, masteryIds: setup.masteries } : champ);
}

/** Whether slot `i` of our side is NOT a copy of ours: a co-op mate's champion
 *  (or one of ours since gone). The fight names a copy the account does not
 *  hold, and its setup kept the pieces she wore — the digest's `allyGear` may
 *  be our own copy's there. */
export function foughtByMate(
  at: Pick<FightDigest, "allyHeroIds" | "allySetup">,
  i: number,
  live: UiChampion | null,
): boolean {
  return live == null && !!at.allyHeroIds?.[i] && !!at.allySetup?.[i]?.pieces?.length;
}

const ROLE_FIELDS = gameSurface.battle.statRoles as Record<string, string>;

/** The same subject from an arena log's build, which keeps the stats the
 *  battle began with (by our own role names) rather than the engine sheets:
 *  those ARE the totals, so they stand as base and total alike. */
export function champOfLogged(b: UnitBuild, live: UiChampion | null): UiChampion | null {
  const stats = Object.fromEntries(
    Object.entries(b.stats).flatMap(([role, v]) =>
      ROLE_FIELDS[role] && typeof v === "number" ? [[ROLE_FIELDS[role], v]] : [],
    ),
  );
  return champOfSetup(
    b.typeId,
    {
      stats,
      baseStats: stats,
      pureBaseStats: stats,
      relic: b.relic,
      relicRank: b.relicRank,
      relicLevel: b.relicLevel,
      blessing: b.blessing,
      level: b.level,
      grade: b.grade,
      blessingGrade: b.blessingGrade,
      empower: b.empower,
      granted: [],
      pieces: b.pieces,
      masteries: b.masteries,
    },
    battleGear(b.pieces),
    live,
  );
}

/** Each side's leader, as a test on a board unit (the leader's flag on a
 *  battle card). The game's `LeaderHero` is `Heroes/#0` — board slot 0 —
 *  wherever it was probed; in Live Arena the leader is chosen in the draft
 *  instead, so there the arena log's draft names it, matched by champion
 *  (`logged` = the log's battle that holds this fight). A Live Arena fight
 *  the log holds no draft for marks no one rather than a guess. */
export function leaderTest(
  stageId: number | null,
  logged: ArenaBattle | null,
): (u: BattleUnit, ally: boolean) => boolean {
  if (stageId == null || placeOfStageId(stageId)?.t !== "liveArena") return (u) => u.slot === 0;
  const ours = draftLeader(logged?.draft, true);
  const theirs = draftLeader(logged?.draft, false);
  return (u, ally) => {
    const want = ally ? ours : theirs;
    return want != null && baseTypeId(u.type_id) === baseTypeId(want);
  };
}
