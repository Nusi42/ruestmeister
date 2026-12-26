// Champions — THE roster screen (proposal §4):
// the same champ table the optimizer's picker dialog hosts, inline — shared
// code, not a copy — with the in-game tag filter (sprite-only chips).
// Double-click or the context menu's "Optimize" jumps to the Optimizer
// with that champion selected.
import Alert from "@mui/material/Alert";
import { useT } from "../i18n";
import Stack from "@mui/material/Stack";
import { FILL_HEIGHT, PageLoading } from "../components";
import { ChampTable } from "../optimizer/champTable";
import { useAccount } from "../optimizer/useAccount";
import { CONTROLS } from "../theme";
import { presetOptimizerChampion } from "./OptimizerPage";
import { useQueueEpoch } from "../optimizer/queue";
import { cueIntoQueue, groupRefusalFor, type CueContext } from "../optimizer/cue";
import { defaultSettingsFor } from "../optimizer/model";
import { clearOwnOptimizerSettings } from "./OptimizerPage";
import { useApp } from "../state";
import { takeChampionsFocus } from "./championsFocus";
import { useFoodIds } from "../farm/store";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { publishInventory } from "../wornStones";
import { useHeroAuras, useHeroEffects } from "../champIdentity";

export default function ChampionsPage({
  onNavigate,
}: {
  onNavigate: (page: "optimizer" | "teams") => void;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  const { data, pending, heroOf, saveTags, saveTeams } = useAccount();
  // The configured Enemy defaults — a cleared card starts at the fight this
  // account says it should, not at zeros.
  const { config, online, bridgePaused, viewAccount } = useApp();
  // The worn relics' gemstones, for the relic hovers: read once on opening.
  useEffect(() => {
    if (online && !bridgePaused && viewAccount)
      void api.relicInventory().then(
        (inv) => publishInventory(viewAccount, inv),
        () => {},
      );
  }, [online, bridgePaused, viewAccount]);
  // A jump from a champion's menu names who to open on — taken once.
  const [focusId] = useState(takeChampionsFocus);
  // Queue membership is module state shared with the Optimizer — the epoch
  // re-renders this page when a champion joins or leaves.
  useQueueEpoch();
  // The Food and Faction guardian filters: who the Farm page's food
  // settings let a run use up, and who sits in a guardian slot.
  const { food, guardians } = useFoodIds(data, heroOf);
  // The aura and effect columns decide how the table lays out, so the table
  // opens once the whole roster's sheets are in (one cached corpus call, the
  // very ones the table asks for; already there after the first visit) rather
  // than painting without them and re-laying.
  const typeIds = useMemo(() => [...new Set(data?.champions.map((c) => c.typeId) ?? [])], [data]);
  const auras = useHeroAuras(typeIds);
  const effects = useHeroEffects(typeIds);
  if (!data || auras.size < typeIds.length || effects.size < typeIds.length) {
    return pending || data ? (
      <PageLoading label={t("champTable.loadingRoster")} />
    ) : (
      <Alert severity="info">{t("champTable.syncFirst")}</Alert>
    );
  }
  // What a cue from THIS screen knows: the account and who is who, and
  // nothing else. No `presetId` and no `settings` — the roster has no panels
  // open, so there is nothing live to freeze, and `cueChampion` reads her
  // saved document instead. That absence is the whole difference between
  // this path and the Optimizer's; everything after it is shared.
  const cueCtx: CueContext = { data, config, heroOf, t };
  return (
    // Full-height host: the roster panel grows with the window
    // — the table's own viewport does the scrolling.
    <Stack spacing={CONTROLS.gap.section} sx={FILL_HEIGHT}>
      <ChampTable
        variant="page"
        surface="champions"
        data={data}
        heroOf={heroOf}
        selectedId={null}
        focusId={focusId}
        onSaveTags={saveTags}
        onSaveTeams={saveTeams}
        // No team is on screen here, so a clear lands on each champion's OWN
        // document — never on a team's copy of her, which is a separate
        // document by design. The Optimizer's own picker routes through
        // `changeSettingsOf` instead, because it HAS a team to consider.
        onClearSettings={(ids) =>
          clearOwnOptimizerSettings(data.accountId, ids, () => defaultSettingsFor(config))
        }
        onShowTeams={() => onNavigate("teams")}
        equipSpares
        foodIds={food}
        guardianIds={guardians}
        mode="pick"
        // WHAT IS TICKED COMES ALONG: a double click
        // on one champion opens the Optimizer on her, and Optimize with
        // several ticked opens it on those champions as an unnamed team —
        // the same draft the subject dialog's Champions tab builds.
        //
        // …and a pick on a row OUTSIDE the ticks is about that row: the
        // ticks here BECOME a team, so a right-click on an unticked champion
        // while others are ticked must not build one out of them.
        onlyPickedRow
        onPick={(c, checked) => {
          presetOptimizerChampion(c.id, checked);
          onNavigate("optimizer");
        }}
        onCueReserving={{
          // Commits here, without leaving the roster (`cueIntoQueue`).
          add: (c) => cueIntoQueue(c.id, cueCtx),
          refusalFor: (c) => groupRefusalFor(c.id, cueCtx),
        }}
      />
    </Stack>
  );
}
