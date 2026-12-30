// THE HOVER ON A FACE FROM A RECORDED BATTLE — either side's. It is the
// champion card every one of our faces already opens (`ChampSummary`), built
// from what the battle recorded instead of from the account: the stats it
// began with, the pieces it wore, its masteries ("no
// new look"). Our own copy lends the portrait, tags and relic where we have
// it; an enemy's card is the battle's alone.

import { useCallback, useMemo, type ReactNode } from "react";
import type { FightDigest, UnitSetup } from "./api";
import { minusShare, type ArenaBattle, type AuraEstimate, type UnitBuild } from "./arenaLog";
import { auraEstimate } from "./arenaStats";
import { heroAura, useHeroAuras } from "./champIdentity";
import { battleGear, champOfLogged, champOfSetup, foughtByMate } from "./battleBuild";
import { ChampSummary } from "./optimizer/gearDetail";
import { champAtFight, type UiChampion } from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { learnFromConfig, type LearnFrom } from "./arenaPlan";
import { useNowMs } from "./components";
import { dayStartMs } from "./timeUnits";
import { useApp } from "./state";

/** Her setup with her LEADER's aura taken out of the totals:
 *  the card is the champion, and the aura is the team's bonus.
 *  A setup that did not record the aura keeps its totals as read. */
function withoutAura(s: UnitSetup): UnitSetup {
  return s.aura ? { ...s, stats: minusShare(s.stats, s.aura) } : s;
}

/** One slot of a fight → her card as the fight BEGAN, either side: the
 *  turn-one setup the digest kept, minus her leader's aura. Ours wears the
 *  pieces of the copy that fought (`allyGear`) on top of `live`; theirs — a
 *  co-op mate's on our side too — is the battle's alone. Null where the digest kept no setup for the slot. */
export function useSetupHover(): (
  at: FightDigest,
  ally: boolean,
  i: number,
  live: UiChampion | null,
  /** The unit's stats as the running battle has them NOW (the turn rail):
   *  laid over the setup; the gear is the fight's. */
  now?: Record<string, number> | null,
) => ReactNode {
  const { data, heroOf } = useAccount();
  return useCallback(
    (at, ally, i, live, now) => {
      const raw = (ally ? at.allySetup : at.enemySetup)?.[i];
      const typeId = (ally ? at.allyTypeIds : at.enemyTypeIds)[i];
      if (!raw || typeId == null || !data) return null;
      const setup = now ? { ...raw, stats: now, aura: undefined } : withoutAura(raw);
      if (ally && !foughtByMate(at, i, live)) {
        const champ = champAtFight(typeId, setup, at.allyGear?.[i] ?? {}, live);
        return champ ? <ChampSummary champ={champ} data={data} heroOf={heroOf} /> : null;
      }
      const gear = battleGear(setup.pieces ?? []);
      const champ = champOfSetup(typeId, setup, gear, null);
      return champ ? (
        <ChampSummary champ={champ} data={data} heroOf={heroOf} pieceById={gear.pieceById} />
      ) : null;
    },
    [data, heroOf],
  );
}

/** A recorded build → its card, or null where the battle kept nothing to
 *  show (the face then keeps its name plate). */
export function useBuildHover(): (b: UnitBuild | null | undefined) => ReactNode {
  const { data, heroOf } = useAccount();
  return useCallback(
    (b) => {
      if (!b || !data) return null;
      const live = b.ally ? (data.champions.find((c) => c.id === b.heroId) ?? null) : null;
      const champ = champOfLogged(b, live);
      if (!champ) return null;
      const gear = battleGear(b.pieces);
      // A battle recorded before its pieces were read still knows OUR sets
      // (counted off the account when it was logged): the card states those.
      const shown =
        b.pieces.length === 0 && Object.keys(b.sets).length > 0
          ? {
              ...champ,
              wornSets: Object.entries(b.sets).map(([set, n]): [number, number] => [
                Number(set),
                n,
              ]),
            }
          : champ;
      return <ChampSummary champ={shown} data={data} heroOf={heroOf} pieceById={gear.pieceById} />;
    },
    [data, heroOf],
  );
}

/** How much a met battle still counts where no Period picks the window:
 *  the arena's Learn from and Old battles count less (Settings), the same
 *  reading the chances learn from. As of today, so the minute's tick does
 *  not rebuild every spread — and keyed on those settings and the meta
 *  day and its share alone, so any other setting does not either. */
export function useArenaLearn(): LearnFrom {
  const { config } = useApp();
  const today = dayStartMs(useNowMs());
  const { nowMs, fadeDays, fromDays, metaMs, metaShare } = learnFromConfig(config, today);
  return useMemo(
    () => ({ nowMs, fadeDays, fromDays, metaMs, metaShare }),
    [nowMs, fadeDays, fromDays, metaMs, metaShare],
  );
}

/** The leader-aura estimate for `battles` (`auraEstimate`): loads the base
 *  sheets of every champion whose battle did not record her leader's share,
 *  and answers from the session cache — a new estimate only when more sheets
 *  have arrived. */
export function useAuraEstimate(battles: readonly ArenaBattle[]): AuraEstimate {
  // Reads the account a host already fetches: a second fetch here re-read
  // the store under every page that shows faces (the app-wide card provider).
  const { heroOf } = useAccount({ fetch: false });
  const types = useMemo(
    () => [
      ...new Set(
        battles.flatMap((b) =>
          b.fights.flatMap((f) => f.builds.filter((u) => u.aura == null).map((u) => u.typeId)),
        ),
      ),
    ],
    [battles],
  );
  const loaded = useHeroAuras(types).size;
  return useMemo(
    () => auraEstimate(heroAura, (typeId) => heroOf(typeId)),
    // `loaded`: the cache `heroAura` reads has grown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [heroOf, loaded],
  );
}
