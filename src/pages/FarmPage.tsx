/**
 * The Farm page (`docs/farm-spec.md`, "The page"): the account's one farm, played
 * until a stop rule is met, the food settings, and the history of runs.
 * Farm · Food · Events · History, and Playing while a run is on.
 */
import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { api, type GameEvent, type LevelingNow } from "../api";
import {
  FLEX_FILL,
  PageLoading,
  SCROLL_COLUMN,
  HeadBand,
  useLaidOut,
  ViewTabs,
} from "../components";
import { useT } from "../i18n";
import { useLiveSquad, usePickerStage } from "../optimizer/fightSeed";
import type { AccountData } from "../optimizer/model";
import { useAccount } from "../optimizer/useAccount";
import { CONTROLS } from "../theme";
import { EventsTab, FarmsTab, newFarm } from "../farm/FarmsTab";
import { isRunning } from "../farm/points";
import { FoodTab } from "../farm/FoodTab";
import { gameFarm, levelingHere, placeOpen, squadScrollIds, type GameTeam } from "../farm/gameFarm";
import type { Farm } from "../farm/model";
import { useReach, type Reach } from "../farm/reach";
import { useFarmRun } from "../farm/run";
import { forecastStages } from "../farm/stepDown";
import { useScrollsOf } from "../farm/scrolls";
import { FarmHistory } from "../farm/HistoryTab";
import { FarmRunStrip } from "../farm/RunView";
import { farmsDropReached, useFarms, useFoodSettings } from "../farm/store";
import { subjectOfLeadKey, useKeyedResult } from "../uiSession";

/** What the page reads from the game: the events running now, and the
 *  leveling tables and stock with the XP of the farm's stage. Once per
 *  account, set of places and `runPhase` (a run that ends or is left has
 *  spent brews, chickens and food); empty while the game does not answer, so
 *  every count that needs them reads as unavailable. */
function useGameReads(
  accountId: string | null,
  farm: Farm | null,
  runPhase: string,
  stepDown: boolean,
): {
  events: GameEvent[];
  allEvents: GameEvent[];
  leveling: LevelingNow | null;
  /** Both reads have answered (or failed) once: what the plan is laid out
   *  from is there. */
  ready: boolean;
  reread: () => void;
} {
  // With step down on, the stages below too: the forecast counts them.
  const stages = forecastStages(farm, stepDown).join(",");
  const [reads, setReads] = useState(0);
  const levelKey = `${accountId}|${stages}|${reads}|${runPhase}`;
  // A new set of places keeps the account's last answer until its own lands.
  const [leveling, setLeveling, levelingSettled] = useKeyedResult<LevelingNow | null>({
    subjectOf: subjectOfLeadKey,
    keep: "farm:leveling",
  });
  const [events, setEvents, eventsSettled] = useKeyedResult<GameEvent[]>({ keep: "farm:events" });
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void api.levelingNow(stages ? stages.split(",").map(Number) : []).then(
      (r) => alive && setLeveling(levelKey, r),
      () => alive && setLeveling(levelKey, null),
    );
    return () => {
      alive = false;
    };
  }, [accountId, stages, levelKey, setLeveling]);
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    // Read at once, then again while the page stays open: points move with
    // every battle. A re-read that fails keeps what was shown.
    const read = (first: boolean) =>
      void api.eventsNow(true).then(
        (r) => alive && setEvents(accountId, r),
        () => alive && first && setEvents(accountId, []),
      );
    read(true);
    const timer = setInterval(() => {
      if (!document.hidden) read(false);
    }, EVENTS_REREAD_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [accountId, setEvents]);
  const all = (accountId && events(accountId)) || [];
  return {
    // Only a running event can be farmed: the rest is for the Events tab.
    events: all.filter(isRunning),
    allEvents: all,
    leveling: leveling(levelKey),
    ready: !accountId || (levelingSettled(levelKey) && eventsSettled(accountId)),
    reread: () => setReads((n) => n + 1),
  };
}

const NO_CHAMPIONS: AccountData["champions"] = [];

/** The farm as it would start now, and the game's team while it plays that.
 *  Before a farm is set up, a stage open in the game that a farm can play
 *  makes one; the first edit or start stores it. `on`: the game is asked. */
function useShownFarm(
  stored: Farm | null,
  on: boolean,
  data: AccountData | null,
  reach: Reach,
): { farm: Farm | null; game: GameTeam | null } {
  const asks = on && (!stored || stored.fromGame === true);
  const stage = usePickerStage(asks);
  const champions = data?.champions ?? NO_CHAMPIONS;
  const squad = useLiveSquad(champions, asks);
  const open = useMemo(() => ({ stage: stage ?? null, squad: squad ?? [] }), [stage, squad]);
  const ids = asks ? squadScrollIds(open, champions).join() : "";
  const scrolls = useScrollsOf(data?.accountId, ids, champions);
  return useMemo(() => {
    if (!asks) return { farm: stored, game: null };
    const place = placeOpen(open);
    const farm =
      stored ??
      (place && {
        ...newFarm(place),
        fromGame: true,
        // The game's team plays as it stands until the user swaps someone in.
        team: { members: [], fill: "none" as const },
      });
    if (!farm) return { farm: null, game: null };
    const live = gameFarm(farm, open, champions, reach, scrolls);
    return !stored && live.game.why === "notHere" ? { farm: null, game: null } : live;
  }, [asks, stored, open, champions, reach, scrolls]);
}

/** How often the open page re-reads the events (one bridge read). */
const EVENTS_REREAD_MS = 30_000;

type Tab = "farms" | "events" | "food" | "history";

export default function FarmPage() {
  const t = useT();
  const { data, pending, heroOf, saveTags } = useAccount();
  const accountId = data?.accountId ?? null;
  const [farms, saveFarms] = useFarms(accountId);
  const [food, saveFood] = useFoodSettings(accountId);
  const reach = useReach(accountId);
  // The run that plays: the top row of the Runs tab. An ended run is a row
  // of the list like any other.
  const ctlRun = useFarmRun().run;
  const run = ctlRun && !ctlRun.done ? ctlRun : null;
  const read = useShownFarm(farms?.farm ?? null, farms != null && !run, data, reach);
  // While a run plays the game is not asked (a battle or its result screen
  // has no picker open): the farm stays shown as it was when the run began,
  // never as an empty team.
  const [held, setHeld] = useState(read);
  if (!run && held !== read) setHeld(read);
  // A page opened while the run plays held no read: the team it fields.
  const shown =
    run && !held.game && run.list[0]?.fromGame
      ? {
          farm: run.list[0],
          game: {
            squad: run.team,
            // Its members are who stayed at the start, by a pin or not.
            stays: new Set(run.list[0].team.members),
            why: null,
          },
        }
      : run
        ? held
        : read;
  // A run plays the farm it started with, whatever the game has open since.
  const farm = run?.list[0] ?? shown.farm;
  const game = useGameReads(
    accountId,
    farm,
    ctlRun ? `${ctlRun.id}:${ctlRun.done}` : "",
    farms?.run.stepDown ?? false,
  );
  // The reads go out once the account is there: the wait starts then, and
  // "ready" before it (no account, nothing asked) lays nothing out.
  const laidOut = useLaidOut(data != null && game.ready, data != null);
  const leveling = levelingHere(game.leveling, shown.game, run != null);
  const [tab, setTab] = useState<Tab>("farms");
  // A run that starts, or is on when the page opens, opens the Runs tab once;
  // the user may leave it for the others and come back while it plays.
  const [shownRun, setShownRun] = useState<string | null>(null);
  if ((run?.id ?? null) !== shownRun) {
    setShownRun(run?.id ?? null);
    if (run) setTab("history");
  }

  // A pick whose points are reached is taken out of the stored farms; a run keeps its own rules.
  const picks = farms?.run.eventGoals;
  useEffect(() => {
    if (accountId && picks?.length && game.allEvents.length) {
      void farmsDropReached(accountId, game.allEvents);
    }
  }, [accountId, picks, game.allEvents]);

  if (!data)
    return pending ? <PageLoading /> : <Alert severity="info">{t("champTable.syncFirst")}</Alert>;
  // The plan is laid out from the leveling tables and the events: wait for
  // them (a bridge read each, `useLaidOut`) rather than paint a plan and then change it.
  if (!farms || !food || !laidOut) return <PageLoading />;

  return (
    // A flex gap: `spacing` by margins would undo the band's own. The page
    // fills the window and never scrolls; a tab's own columns do.
    <Stack spacing={CONTROLS.gap.section} useFlexGap sx={{ height: "100%" }}>
      <HeadBand>
        <ViewTabs<Tab>
          value={tab}
          onChange={setTab}
          ariaLabel={t("farm.tabsAria")}
          // The run's strip on the tabs' own line: the tabs scroll before
          // it wraps.
          trailing={<FarmRunStrip onOpen={() => setTab("history")} />}
          tabs={[
            { value: "farms", label: t("farm.tab.farms") },
            { value: "food", label: t("farm.tab.food") },
            { value: "events", label: t("farm.tab.events") },
            { value: "history", label: t("farm.tab.history") },
          ]}
        />
      </HeadBand>
      <Box sx={{ ...FLEX_FILL, display: "flex", flexDirection: "column" }}>
        {tab === "farms" && (
          <FarmsTab
            farms={farms}
            shown={shown}
            save={saveFarms}
            data={data}
            heroOf={heroOf}
            food={food}
            events={game.events}
            allEvents={game.allEvents}
            leveling={game.leveling}
            saveTags={saveTags}
            reach={reach}
            onReread={game.reread}
          />
        )}
        {tab === "events" && (
          <Box sx={SCROLL_COLUMN}>
            <EventsTab
              farms={farms}
              farm={farm}
              save={saveFarms}
              data={data}
              heroOf={heroOf}
              food={food}
              events={game.allEvents}
              leveling={leveling}
              onReread={game.reread}
            />
          </Box>
        )}
        {tab === "food" && (
          <FoodTab
            food={food}
            save={saveFood}
            data={data}
            heroOf={heroOf}
            fusions={game.leveling?.fusions ?? []}
            guardians={game.leveling?.guardians ?? null}
            farms={farm ? [farm] : []}
            leveling={game.leveling}
          />
        )}
        {tab === "history" && (
          <FarmHistory
            data={data}
            heroOf={heroOf}
            saveTags={saveTags}
            onFarms={() => setTab("farms")}
          />
        )}
      </Box>
    </Stack>
  );
}
