/**
 * The mastery scrolls a masteries farm still has to win, as battles
 * (`docs/farm-spec.md`, "Mastery scrolls"): what each champion lacks, over
 * what one win at the stage gives on average (`stage-potions.json`).
 */
import { useEffect } from "react";
import stageDrops from "../../docs/reference/data/stage-potions.json";
import { api, type HeroScrolls, type LevelingNow } from "../api";
import { placeStageId } from "../fightPlace";
import gameSurface from "../gameSurface";
import type { AccountData } from "../optimizer/model";
import { subjectOfLeadKey, useKeyedResult } from "../uiSession";
import type { Farm, HeroId } from "./model";
import { allLacking, scrollIds } from "./roster";

const PER_WIN = stageDrops.scrolls as Record<string, Record<string, number> | undefined>;
const ALL: Record<string, number> = gameSurface.leveling.masteryScrolls.all;

/** The sprite of one kind's picture (`GameIcon` kind "item"). */
const scrollIcon = (kind: keyof typeof gameSurface.leveling.masteryScrolls.icons): string =>
  gameSurface.leveling.masteryScrolls.icons[kind].split("/").pop()!;

/** The normal wins that bring one champion every scroll. A win gives one
 *  champion scrolls of one kind, so kinds and champions add up. Infinity:
 *  the stage never gives a kind they lack. */
export interface ScrollNeed {
  heroId: HeroId;
  wins: number;
  /** The scrolls still missing, by kind. */
  left: Record<string, number>;
}

/** The mastery scrolls, lowest first: the game's kind, its name, its picture. */
export const SCROLLS = (
  [
    ["Bronze", "farm.scroll.basic"],
    ["Silver", "farm.scroll.advanced"],
    ["Gold", "farm.scroll.divine"],
  ] as const
).map(([kind, name]) => ({ kind, name, icon: scrollIcon(kind) }));

/** The scrolls a champion who holds `got` still misses, by kind. */
const scrollsLeft = (got: Readonly<Record<string, number>>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(ALL).map(([kind, all]) => [kind, Math.max(0, all - (got[kind] ?? 0))]),
  );

/** The normal wins at the farm's stage until a champion who holds `got` has
 *  every scroll. */
export function winsLeft(farm: Farm, got: Readonly<Record<string, number>>): number {
  const perWin = PER_WIN[String(placeStageId(farm.place))] ?? {};
  return Object.entries(scrollsLeft(got)).reduce(
    (n, [kind, left]) => (left > 0 ? n + Math.ceil(left / (perWin[kind] ?? 0)) : n),
    0,
  );
}

/** Who a masteries farm still wins scrolls for. Null for another farm, and
 *  while the scrolls of any of them are not read: the sum would be too low. */
export function scrollNeeds(
  farm: Farm,
  data: AccountData,
  now: LevelingNow | null,
  read: readonly HeroScrolls[] | null,
): ScrollNeed[] | null {
  if (farm.team.fill !== "masteries" || !read) return null;
  const byId = new Map(read.map((s) => [s.id, s.got]));
  const out: ScrollNeed[] = [];
  for (const heroId of scrollIds(farm, data, now)) {
    const got = byId.get(heroId);
    if (!got) return null;
    const wins = winsLeft(farm, got);
    if (wins > 0) out.push({ heroId, wins, left: scrollsLeft(got) });
  }
  return out;
}

/** Who has won every scroll already, of those read. */
export const scrollsDone = (read: readonly HeroScrolls[] | null): ReadonlySet<HeroId> =>
  new Set(read?.flatMap((s) => (s.full ? [s.id] : [])));

/** The wins of all of them; null while not counted. */
export const winsOf = (needs: readonly ScrollNeed[] | null): number | null =>
  needs && needs.reduce((n, s) => n + s.wins, 0);

/** How soon a read of the scrolls that failed is tried again. */
const SCROLLS_RETRY_MS = 3000;

/** These champions' scrolls, read again when `again` changes, and until every
 *  one of them answered; null while not read. `ids`: joined by commas, empty asks nothing. */
export function useScrollsOf(
  accountId: string | undefined,
  ids: string,
  again: unknown,
): HeroScrolls[] | null {
  const key = ids && `${accountId}|${ids}`;
  const [read, setRead] = useKeyedResult<HeroScrolls[]>({ subjectOf: subjectOfLeadKey });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    let timer: number | undefined;
    const asked = ids.split(",").map(Number);
    const ask = async () => {
      const all = await api.masteryScrolls(asked).catch(() => null);
      if (!alive) return;
      if (all) setRead(key, all);
      // One whose scrolls did not read is not in the answer.
      if (!all || all.length < asked.length) timer = window.setTimeout(ask, SCROLLS_RETRY_MS);
    };
    void ask();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [key, ids, again, setRead]);
  return key ? read(key) : null;
}

/** The scrolls of everyone a masteries farm could win them for, those it may
 *  still pick included (else it would offer who has them all), read again
 *  with the game's tables; null while the game is not read. The last read
 *  stands while a changed team's is asked: whoever it lacks reads as not
 *  counted (`scrollNeeds`), and everyone else keeps their place. */
export function useScrolls(
  farm: Farm | null,
  data: AccountData,
  leveling: LevelingNow | null,
): HeroScrolls[] | null {
  const ids =
    farm?.team.fill === "masteries" && leveling
      ? [
          ...new Set([...scrollIds(farm, data, leveling), ...allLacking(data).map((c) => c.id)]),
        ].join()
      : "";
  return useScrollsOf(data.accountId, ids, leveling);
}
