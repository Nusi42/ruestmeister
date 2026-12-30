import { markName, nameMarks } from "./components";
// WHAT A CHAMPION FACE KNOWS, AND THE ONE CARD IT OPENS (the face-card review). Every portrait the app draws names its
// SOURCE — whose champion it is and where her numbers come from — and this
// module alone turns a source into a card. A host never builds a card, never
// picks a fallback and never writes words into a card: it states the source,
// and the resolver below applies the decided rules (`docs/face-cards.md`).
//
// The levels a card can have, by what the source holds:
//   full     — gear map, stats, masteries / blessing / relic (a copy, a
//              battle that logged its pieces);
//   stats    — stats only, or an average with ranges (a battle without
//              pieces, met over battles, a place's champion);
//   identity — the header alone: portrait, affinity, role, name, faction.
// Missing data is never written: a card shows what exists and closes up.
import { useMemo, type ReactNode } from "react";
import type { FightDigest, FightPlace } from "./api";
import type { ArenaBattle, UnitBuild } from "./arenaLog";
import { buildKey, buildsByChamp, metSpread, teamKeys, type TeamKeyOf } from "./arenaStats";
import { useArenaLearn, useAuraEstimate, useBuildHover, useSetupHover } from "./buildCard";
import { teamSavedOf, useChampFaces, type SavedGearOf, type SavedTeam } from "./champFacesContext";
import { baseTypeId } from "./heroKind";
import { isArenaPlace } from "./plans";
import { useT } from "./i18n";
import { useModuleSettings } from "./modules";
import { providers } from "./providers";
import { stageIsPvp } from "./pvpBoard";
import type { StageEnemy } from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { useArenaLog } from "./routineRun";
import { SpreadCard } from "./spreadCard";
import { IdentityCard } from "./typeHeader";
import { StageEnemyHover } from "./stagePicker";
import { ChampSummary } from "./optimizer/gearDetail";
import type { RosterDamageMap } from "./optimizer/rosterDamage";

export type Side = "ours" | "theirs";

/** Which battles an average reads. The narrowest group the face sits in
 *  (scope rule), over the page's Period where the page has a picker, else
 *  Settings › Arena › Learn from. */
export type MetScope = {
  /** "live" = Live Arena battles only; "arena" = every other arena;
   *  "all" = every arena (a page's All tab). */
  arena: "live" | "arena" | "all";
  /** One opponent's battles. */
  enemyId?: number;
  /** Battles whose `side` held all of these type ids (a team, a comp). */
  comp?: readonly number[];
  /** One of OUR teams, by its key (`teamKeys`: its champions), before
   *  `comp`, which matches a team by who fought where no key was kept. */
  teamId?: number;
  /** An enemy average over the battles against one team of ours. */
  vsOurs?: { teamId?: number; comp?: readonly number[] };
  /** A page Period picker's window; absent = Learn from. */
  sinceMs?: number | null;
  /** Only the units that wore this build (`buildKey`): a row that IS one
   *  build of hers (Matchups, by build). */
  build?: string;
};

/** WHY a face opens no champion card — always named, never left out. */
export type NoCardWhy =
  /** Nobody there yet. */
  | "seat"
  /** The row or card around her already IS her card. */
  | "inCard"
  /** Only the host's own plate (a stats row's damage table). */
  | "hostPlate"
  /** No hover at all (the Devoured list). */
  | "silent"
  /** Already inside a hover plate; set by the plate itself. */
  | "inPlate";

/** THE ONE QUESTION EVERY PORTRAIT ANSWERS. No default: a new face does not
 *  compile until it says which of these it is. */
export type FaceSource =
  /** Our champion as she is now; `saved` = a team's gear is in play
   *  (Saved | Now). `plate` = words the hovered spot does not already say
   *  (the current state inside a saved card; a Defence face). */
  | {
      k: "copy";
      heroId: number;
      saved?: SavedGearOf | null;
      plate?: ReactNode;
      /** The roster-wide damage sweep, where the host already holds one (the
       *  champion table): the card shows her best-skill damage beside her
       *  other stats. A hover never fetches it itself. */
      rosterDamage?: RosterDamageMap | null;
    }
  /** One recorded battle's build, either side. Battle first: the log wins
   *  over everything; `else` only where the log kept nothing. */
  | { k: "fought"; build: UnitBuild | null | undefined; else: FaceSource }
  /** A running or viewed fight: the slot as the fight began, or `live`
   *  stats laid over it (the turn rail). */
  | {
      k: "fight";
      at: FightDigest | null | undefined;
      ally: boolean;
      slot: number;
      heroId?: number;
      live?: Record<string, number> | null;
      else: FaceSource;
    }
  /** An average over battles. `group` = the face stands in a group of
   *  champions (`scope.comp`): the plate names the others, and each stat
   *  says where the group's value differs from her usual one (the same
   *  scope without the group). */
  | {
      k: "met";
      side: Side;
      typeId: number;
      scope: MetScope;
      group?: { names: string };
      else?: FaceSource;
    }
  /** A place's champion as the place tunes her. */
  | { k: "place"; stageId: number; region: string; enemy: StageEnemy }
  /** A champion type and nothing else: the identity card. */
  | { k: "kind"; typeId: number; name?: string | null }
  | { k: "noCard"; why: NoCardWhy };

export type FaceLevel = "full" | "stats" | "identity" | "none";

/** The fallback of a battle that kept no numbers on her:
 *  in arena her average, at a known place the place's card,
 *  else identity. Never her account copy. */
export function noNumbers(
  typeId: number,
  side: Side,
  where: {
    arena?: MetScope["arena"] | null;
    /** A page Period picker's window (Arena stats); absent = Learn from. */
    sinceMs?: number | null;
    place?: Extract<FaceSource, { k: "place" }> | null;
  },
  /** Her name where the hero list may not know her type (a boss, a summon). */
  name?: string | null,
): FaceSource {
  const kind: FaceSource = { k: "kind", typeId, name };
  if (where.arena)
    return {
      k: "met",
      side,
      typeId,
      scope: { arena: where.arena, sinceMs: where.sinceMs ?? null },
      else: kind,
    };
  if (where.place) return where.place;
  return kind;
}

/** The champion card of a source, the words that ride above it, and how
 *  much it shows. `card: null` = no hover (only `noCard`). */
export function useFaceCard(
  source: FaceSource,
  typeId: number,
  /** The face's own name: the identity card's title where the hero list
   *  does not know the type (a made-up member, a boss, a summon). */
  name?: string | null,
): { card: ReactNode | null; plate: ReactNode | null; level: FaceLevel; kind: FaceSource["k"] } {
  const t = useT();
  const faces = useChampFaces();
  const buildHover = useBuildHover();
  const setupHover = useSetupHover();
  const { data, heroOf } = useAccount({ fetch: false });
  const met = useMetBuilds(source);
  const moduleSet = useModuleSettings();
  return useMemo(() => {
    const resolve = (
      s: FaceSource,
    ): {
      card: ReactNode | null;
      plate: ReactNode | null;
      level: FaceLevel;
      kind: FaceSource["k"];
    } => {
      switch (s.k) {
        case "copy": {
          const champ = data?.champions.find((c) => c.id === s.heroId) ?? null;
          if (!champ || !faces) return resolve({ k: "kind", typeId, name });
          // Saved | Now only while the two differ: once she wears the saved
          // gear, the card is her current state.
          const inPlay =
            s.saved && !wearsSaved(champ.equipped, s.saved.entry.gear) ? s.saved : null;
          const saved = inPlay ? { entry: inPlay.entry } : null;
          const team = inPlay?.team;
          const plate =
            s.plate ??
            (team ? nameMarks(t("champCard.savedGearOf", { team: markName(team) })) : null);
          const card = s.rosterDamage ? (
            <ChampSummary
              champ={champ}
              data={data!}
              heroOf={heroOf}
              saved={saved}
              rosterDamage={s.rosterDamage}
            />
          ) : (
            faces.card(champ, saved)
          );
          return { card, plate, level: "full", kind: "copy" };
        }
        case "fought": {
          const card = buildHover(s.build);
          if (card == null) return resolve(s.else);
          const level = s.build && s.build.pieces.length > 0 ? "full" : "stats";
          return { card, plate: null, level, kind: "fought" };
        }
        case "fight": {
          if (!s.at) return resolve(s.else);
          // An opponent's card waits as her board does (`FightView`).
          const at = { pvp: stageIsPvp(s.at.stageId), startedMs: s.at.startedMs };
          if (!s.ally && !providers.fightView.numbers(at)) return resolve(s.else);
          // Hers only as the same champion: a co-op mate's copy id counts on
          // the mate's account, not on ours.
          const fought = s.at.allyTypeIds[s.slot];
          const own =
            (s.heroId &&
              data?.champions.find(
                (c) =>
                  c.id === s.heroId &&
                  fought != null &&
                  baseTypeId(c.typeId) === baseTypeId(fought),
              )) ||
            null;
          const card = setupHover(s.at, s.ally, s.slot, own, s.live ?? null);
          if (card == null) return resolve(s.else);
          return { card, plate: null, level: "full", kind: "fight" };
        }
        case "met": {
          const spread = met ? metSpread(met.builds) : null;
          if (!spread) return resolve(s.else ?? { k: "kind", typeId, name });
          const group = s.group ?? null;
          return {
            card: (
              <SpreadCard
                s={spread}
                typeId={s.typeId}
                with={group ? { names: group.names, all: metSpread(met?.usual ?? []) } : undefined}
              />
            ),
            plate: group
              ? // name-mark-allow: the names arrive marked from where the group is built
                t("arena.spreadWith", { names: group.names, count: spread.n })
              : t(spread.ours ? "arena.spreadUsed" : "arena.spreadFrom", { count: spread.n }),
            level: "stats",
            kind: "met",
          };
        }
        case "place":
          return {
            card: (
              <StageEnemyHover
                stageId={s.stageId}
                region={s.region}
                enemy={s.enemy}
                heroOf={heroOf}
              />
            ),
            plate: null,
            level: "stats",
            kind: "place",
          };
        case "kind":
          return {
            card: <IdentityCard typeId={s.typeId} name={s.name ?? name} />,
            plate: null,
            level: "identity",
            kind: "kind",
          };
        case "noCard":
          return { card: null, plate: null, level: "none", kind: "noCard" };
      }
    };
    return resolve(source);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `providers` may answer anew when an add-on's setting changes
  }, [source, typeId, name, data, heroOf, faces, buildHover, setupHover, met, t, moduleSet]);
}

/** The builds a `met` source averages (only for that kind of source). */
function useMetBuilds(source: FaceSource) {
  const { data } = useAccount({ fetch: false });
  const [log] = useArenaLog(data?.accountId ?? null);
  const learn = useArenaLearn();
  const m = metOf(source);
  // Only an average reads the leader-aura estimate: any other card skips the
  // sweep over every battle (and the base sheets it would load).
  const est = useAuraEstimate(m ? log.battles : NO_BATTLES);
  return useMemo(() => {
    if (!m) return null;
    const keyOf = teamKeys(log.battles);
    const read = (asked: MetScope) => {
      const scope = providers.arenaScout.scope(asked);
      const keep = (b: ArenaBattle) =>
        (scope.arena === "all" ||
          (scope.arena === "live" ? b.kind === "live" : b.kind !== "live")) &&
        (scope.teamId == null || isTeam(b, scope.teamId, keyOf)) &&
        (scope.vsOurs == null || ourSideIs(b, scope.vsOurs, keyOf)) &&
        (scope.enemyId == null || b.enemyId === scope.enemyId) &&
        (scope.sinceMs == null || b.atMs >= scope.sinceMs) &&
        (scope.comp == null || holdsComp(b, m.side, scope.comp));
      // A page Period counts every battle in it alike; Learn from fades.
      const by = buildsByChamp(
        log.battles.filter(keep),
        m.side === "ours",
        est,
        scope.sinceMs == null ? learn : undefined,
      );
      const all = by.get(baseTypeId(m.typeId)) ?? [];
      return scope.build == null ? all : all.filter((u) => buildKey(u)?.key === scope.build);
    };
    return {
      builds: read(m.scope),
      // Her usual, to set a group's numbers against: the scope without it.
      usual: m.group ? read({ ...m.scope, comp: undefined }) : null,
    };
  }, [m, log, learn, est]);
}

const NO_BATTLES: readonly ArenaBattle[] = [];

/** The average a source falls to, down its whole `else` chain. */
const metOf = (s: FaceSource): Extract<FaceSource, { k: "met" }> | null =>
  s.k === "met" ? s : s.k === "fought" || s.k === "fight" ? metOf(s.else) : null;

/** She wears exactly the saved gear: every slot holds the saved piece. */
function wearsSaved(worn: Record<string, number>, saved: Record<string, number>): boolean {
  const slots = new Set([...Object.keys(worn), ...Object.keys(saved)]);
  return [...slots].every((k) => (worn[k] ?? 0) === (saved[k] ?? 0));
}

/** One of our teams in this battle has this key (`teamKeys`). */
const isTeam = (b: ArenaBattle, key: number, keyOf: TeamKeyOf) =>
  b.teams.some((_, i) => keyOf(b, i) === key);

/** Our side of a battle was this team (by key, else by who fought). */
function ourSideIs(
  b: ArenaBattle,
  team: { teamId?: number; comp?: readonly number[] },
  keyOf: TeamKeyOf,
): boolean {
  if (team.teamId != null) return isTeam(b, team.teamId, keyOf);
  return team.comp == null || holdsComp(b, "ours", team.comp);
}

/** A battle counts for a team when its side held ALL of that team's
 *  champions (a team is matched by who fought where no team id was kept). */
function holdsComp(b: ArenaBattle, side: Side, comp: readonly number[]): boolean {
  const sides =
    side === "theirs"
      ? b.enemyTeams
      : b.teams.length > 0
        ? b.teams.map((x) => x.champs)
        : [b.fights.flatMap((f) => f.builds.filter((u) => u.ally).map((u) => u.typeId))];
  const want = comp.map(baseTypeId);
  return sides.some((l) => {
    const have = new Set(l.map(baseTypeId));
    return want.every((c) => have.has(c));
  });
}

/** Our champion where a copy stands behind the face, with a team's saved
 *  gear where one is in play (Known team rule); her type where none does. */
export function ownSource(
  face: { id?: number | null; typeId: number },
  saved?: SavedGearOf | null,
): FaceSource {
  return face.id != null && face.id > 0
    ? { k: "copy", heroId: face.id, saved: saved ?? null }
    : { k: "kind", typeId: face.typeId };
}

/** A member of a known team (Known team): her copy with `team`'s saved gear
 *  for her, else her kind. `face.id` null = she is not on this account. */
export function memberSource(
  team: SavedTeam | null | undefined,
  face: { id?: number | null; typeId: number },
): FaceSource {
  return ownSource(face, face.id ? teamSavedOf(team, face.id) : null);
}

/** A strip's `sourceOf` for faces of ours, with `savedOf`'s team gear where
 *  the host knows a team (`savedOfTeam`). */
export function ownSourceOf<F extends { id?: number | null; typeId: number }>(
  savedOf?: ((face: F) => SavedGearOf | null) | null,
): (face: F) => FaceSource {
  return (face) => ownSource(face, savedOf?.(face) ?? null);
}

/** A strip's `sourceOf` for faces of ours where the host knows no team. */
export const OWN_FACE = ownSourceOf();

/** Which averages a battle's kind reads: Live Arena reads Live Arena only
 * every other arena reads the other arenas. */
export const arenaOf = (kind: string): MetScope["arena"] => (kind === "live" ? "live" : "arena");

/** Which averages a face at `place` reads: an arena's (by place KIND, so
 *  not Siege — `isArenaPlace`), Live Arena its own; null anywhere else. The
 *  one answer for a plan, a saved fight and the Battle page alike. */
export const arenaOfPlace = (place: FightPlace | null | undefined): MetScope["arena"] | null =>
  !isArenaPlace(place) ? null : place?.t === "liveArena" ? "live" : "arena";

/** A strip's `sourceOf` for an average: every face in it reads `scope`. */
export const metSourceOf =
  (side: Side, scope: MetScope) =>
  (c: { typeId: number }): FaceSource => ({ k: "met", side, typeId: c.typeId, scope });
