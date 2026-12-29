/**
 * The Farm page's Farm tab: the events now, then the account's one farm
 * (`FarmEditor`) with the Run settings card (its stop rules inside) and the "Gear
 * while farming" card. Before a place is picked, only the Place card asks
 * for one. "Start farm…" opens the confirm dialog.
 */
import { startTransition, useEffect, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ExpandLessRounded from "@mui/icons-material/ExpandLessRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import HistoryRounded from "@mui/icons-material/HistoryRounded";
import type { GameEvent, HeroRow, LevelingNow } from "../api";
import {
  Card,
  CardGrid,
  Explainer,
  FieldRow,
  FlagTile,
  FLEX_FILL,
  IconLabel,
  InfoTip,
  intOrNull,
  NumberField,
  PanelReset,
  SettingSwitch,
  spanLabel,
  TileToggle,
  Toolbar,
  useNowMs,
  ValueRow,
  WhenText,
  whenStamp,
  useElementWidth,
} from "../components";
import { useStagePicker } from "../enemyRow";
import type { Reach } from "./reach";
import { placeLabel } from "../fightPlace";
import { useSfcVerdicts } from "../filters/sfcVerdicts";
import { useApp } from "../state";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { uid } from "../model";
import type { AccountData, Tags } from "../optimizer/model";
import { grouped } from "../arenaStats";
import { SHUTDOWN_ASK_MS } from "../routine";
import { WindowsLockedName } from "../windowsLocked";
import gameSurface from "../gameSurface";
import { ItemIcon } from "../icons";
import { CONTROLS, TABULAR } from "../theme";
import { MINUTE_MS } from "../timeUnits";
import { useSessionState } from "../uiSession";
import { ConfirmDialog } from "./ConfirmDialog";
import { tileSlots } from "./eventTrack";
import { eventClosed, GAME_WHY, levelingHere, storedOf, type GameTeam } from "./gameFarm";
import {
  FARM_SHUTDOWN_SWITCH,
  FARM_SHUTDOWN_TICK,
  isBrewsOnly,
  NEW_FARM_LOSSES,
  NEW_FARM_NO_POINTS,
  UPGRADE_LEVELS,
  type BrewUse,
  type Farm,
  type FarmRun,
  type FoodSettings,
  type StopRule,
  type UpgradeLevel,
} from "./model";
import { SOON_DAYS } from "./energy";
import { SELLFILE_CHECK_ARGS } from "./gear";
import { FarmEditor } from "./FarmEditor";
import { MilestoneRewards } from "./milestoneRewards";
import { farmPointsInput, farmRoster, IDLE_WHY, idleWhy } from "./roster";
import { farmScore, isRunning, predictStop, waitingEvent, type FarmPointsInput } from "./points";
import { ENERGY_KEY, fillAt, GEM_ICON, GEM_KEY, potionsAt } from "./potions";
import { useFarmRun, type StartAnswer } from "./run";
import { scrollsDone, useScrolls } from "./scrolls";
import { defaultFarmRun, pastRefs, useFarmRuns, type Farms } from "./store";
import type { Ahead } from "./forecast";
import { farmTake } from "./take";

/** What a refused start says. */
const START_REFUSED: Record<Extract<StartAnswer, { ok: false }>["why"], I18nKey> = {
  busy: "farm.startBusy",
  battleBusy: "farm.startBattleBusy",
  noFarms: "farm.startNoFarms",
  eventClosed: "farm.eventClosed",
  eventWaiting: "farm.startEventWaiting",
};

/** One event or tournament as `api.eventsNow()` hands it over. Milestone N
 *  is its 1-based place in `milestones` (the game numbers them the same); a
 *  stop rule stores that N. */
export type EventView = GameEvent;

/** A row of the events grid that spans every column. */
const FULL = "farm-events-full";

/** The one line a farm row says about when it ends: its first stop rule. */
export function stopSummary(t: TranslateFn, rule: StopRule | undefined): string {
  if (!rule) return t("farm.stopSum.none");
  switch (rule.kind) {
    case "eventPoints":
      return t("farm.stopSum.eventPoints", { milestone: rule.milestone });
    case "eventTarget":
      return t("farm.stopSum.eventTarget", { points: grouped(rule.points) });
    case "goalsMet":
      return t("farm.stopSum.goalsMet");
    case "battles":
      return isBrewsOnly(rule)
        ? t("farm.stopSum.brewsOnly")
        : t("farm.stopSum.battles", { count: rule.count });
    case "minutes":
      return t("farm.stopSum.minutes", { span: spanLabel(t, rule.count * MINUTE_MS) });
    case "lossesInRow":
      return t("farm.stopSum.lossesInRow", { count: rule.count });
    case "noPointsInRow":
      return t("farm.stopSum.noPointsInRow", { count: rule.count });
    case "silverGained":
      return t("farm.stopSum.silverGained", { silver: grouped(rule.count) });
    case "potionsGained":
      return t("farm.stopSum.potionsGained");
    case "allMaxLevel":
      return t("farm.stopSum.allMaxLevel");
  }
}

/** The farm at `place`, as first picked: empty slots filled with food (at
 *  the Minotaur, with the champions picked for its scrolls: they are what
 *  it drops; at a Potion Keep, the Sand Devil and the Phantom Shogun with nobody:
 *  they are played for their drops, and
 *  running out of food must not end it), ending when nobody is left to level or after two losses in a
 *  row. */
export function newFarm(place: Farm["place"]): Farm {
  return {
    id: uid(),
    place,
    team: {
      members: [],
      fill: fillAt(place, potionsAt(place).length ? "none" : "food"),
    },
    superRaid: true,
    goals: [],
    scrollsFor: [],
    stop: defaultStops([]),
  };
}

/** A farm's stop rules as first made: ends when nobody is left to level or
 *  after `NEW_FARM_LOSSES` in a row or `NEW_FARM_NO_POINTS` battles without an
 *  event point, and once every goal is met while it has goals. */
export const defaultStops = (goals: readonly unknown[]): StopRule[] => [
  ...(goals.length > 0 ? [{ kind: "goalsMet" } as const] : []),
  { kind: "allMaxLevel" },
  { kind: "lossesInRow", count: NEW_FARM_LOSSES },
  { kind: "noPointsInRow", count: NEW_FARM_NO_POINTS },
];

export function FarmsTab(props: {
  farms: Farms;
  /** The farm as it would start now (`useShownFarm`). */
  shown: { farm: Farm | null; game: GameTeam | null };
  save: (next: Farms) => void;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  food: FoodSettings;
  /** The events running now; empty while the game is not read. */
  events: EventView[];
  /** Those and the ones to come: a farm whose stop names one waits for it. */
  allEvents?: EventView[];
  /** The game's tables and stock now; null while they are not read. */
  leveling: LevelingNow | null;
  saveTags: (tags: Tags) => void;
  /** Which stages the place picker offers; undefined = all. */
  reach?: Reach;
  /** Reads the game's tables and stock again (after a brew). */
  onReread?: () => void;
}) {
  const t = useT();
  const { farms, save } = props;
  const stored = farms.farm;
  const { farm, game } = props.shown;
  const run = useFarmRun();
  const plays = !!run.run && !run.run.done;
  const leveling = levelingHere(props.leveling, game, plays);
  const scrolls = useScrolls(farm, props.data, leveling);
  const runs = useFarmRuns(props.data.accountId);
  const refs = useMemo(() => pastRefs(runs), [runs]);
  const nowMs = useNowMs();
  // An event the farm stops in that has not begun: it waits for its start.
  const waiting = farm && waitingEvent(farm, farms.run.eventGoals, props.allEvents ?? [], nowMs);
  const idle = farm && idleWhy(farm, props.data, leveling, scrollsDone(scrolls));
  // Why the farm cannot start. The tab stays open while a run plays.
  const dead = !farm
    ? null
    : plays
      ? t("farm.startBusy")
      : game?.why
        ? t(GAME_WHY[game.why], { place: placeLabel(t, farm.place) })
        : props.reach && eventClosed(farm.place, props.reach)
          ? t("farm.eventClosed")
          : waiting
            ? t("farm.eventWaiting", { event: waiting.title })
            : idle
              ? t(IDLE_WHY[idle])
              : null;
  // The first place picked makes the farm.
  const picker = useStagePicker({
    place: null,
    setPlace: (place) => place && save({ ...farms, farm: newFarm(place) }),
    heroOf: props.heroOf,
    reach: props.reach,
  });
  // The farm as it was at the press: the game's team may change or close
  // while the dialog is open, and the run plays what the dialog counted.
  const [confirming, setConfirming] = useState<Farm | null>(null);
  const { resources } = useApp();
  // What the last "Start farm…" answered; the line holds its place either way.
  const [startNote, setStartNote] = useState<string | null>(null);
  const setRun = (run: FarmRun) => save({ ...farms, run });
  const gear = (
    <GearCard key="gear" accountId={props.data.accountId} run={farms.run} setRun={setRun} />
  );

  return (
    <Stack spacing={CONTROLS.gap.section} sx={FLEX_FILL}>
      {farm ? (
        <FarmEditor
          farm={farm}
          data={props.data}
          heroOf={props.heroOf}
          food={props.food}
          leveling={leveling}
          scrolls={scrolls}
          held={ENERGY_KEY ? (resources?.[ENERGY_KEY] ?? null) : null}
          gems={GEM_KEY ? (resources?.[GEM_KEY] ?? null) : null}
          events={props.events}
          refs={refs}
          saveTags={props.saveTags}
          reach={props.reach}
          game={game}
          fresh={newFarm}
          onChange={(next) => save({ ...farms, farm: game ? storedOf(stored, next) : next })}
          run={(stops, lead, brews) =>
            // "Stop when" is a card of its own.
            (["run", "stop"] as const).map((part) => (
              <FarmRunCard
                key={part ?? "run"}
                part={part}
                lead={lead}
                brews={brews}
                events={props.events}
                run={farms.run}
                setRun={setRun}
                // The run's settings and the farm's stop rules; the gear card keeps its own.
                onReset={() =>
                  save({
                    ...farms,
                    farm: stored && {
                      ...stored,
                      stop: defaultStops(stored.goals),
                      superRaid: true,
                    },
                    run: { ...defaultFarmRun(), gear: farms.run.gear },
                  })
                }
              >
                {stops}
              </FarmRunCard>
            ))
          }
          after={gear}
          start={
            <StartPress
              note={startNote}
              dead={dead}
              waiting={waiting}
              onStart={() => setConfirming(farm)}
            />
          }
          onBrewed={() => props.onReread?.()}
          settings={farms.run}
        />
      ) : (
        <CardGrid>
          <Card title={t("farm.placeTitle")}>
            <Stack spacing={CONTROLS.gap.wrap}>
              <Typography variant="hint">{t("farm.none")}</Typography>
              <Toolbar>
                <Button onClick={(e) => picker.open(e.currentTarget)}>
                  {t("stats.pickAStage")}
                </Button>
              </Toolbar>
            </Stack>
            {picker.elements}
          </Card>
          {gear}
        </CardGrid>
      )}
      {confirming && (
        <ConfirmDialog
          farm={confirming}
          run={farms.run}
          data={props.data}
          heroOf={props.heroOf}
          food={props.food}
          leveling={props.leveling}
          scrolls={scrolls}
          events={props.events}
          refs={refs}
          onClose={() => setConfirming(null)}
          onConfirm={(confirmed) => {
            setConfirming(null);
            // A farm the game's open stage made is kept once it plays.
            if (!stored) save({ ...farms, farm: storedOf(null, confirming) });
            void run
              .start(confirmed, { data: props.data, heroOf: props.heroOf, farm: confirming })
              .then((a) => setStartNote(a.ok ? null : t(START_REFUSED[a.why])));
          }}
        />
      )}
    </Stack>
  );
}

/** The start: the one GO of the page, and what the last start answered. */
export function StartPress(props: {
  note: string | null;
  /** Why it cannot start now. */
  dead?: string | null;
  /** The event the farm waits for, named with its start. */
  waiting?: EventView | null;
  onStart: () => void;
}) {
  const t = useT();
  const starts = props.waiting?.startsAt;
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ mb: CONTROLS.gap.section }}>
      {props.waiting && starts != null && (
        <Stack
          direction="row"
          data-testid="farm-event-waiting"
          sx={{ alignItems: "baseline", gap: CONTROLS.gap.wrap, flexWrap: "wrap" }}
        >
          <Typography variant="body">
            {t("farm.eventWaitingLine", { event: props.waiting.title })}
          </Typography>
          <Typography variant="hint">{t("farm.eventStarts")}</Typography>
          {/* The date and the time: a short label names only the clock for
              any day ahead. */}
          <Typography variant="body" sx={TABULAR}>
            {whenStamp(t, starts)}
          </Typography>
        </Stack>
      )}
      <Toolbar>
        <Explainer wrap tip={props.dead ?? t("farm.startTip")}>
          <Button
            variant="primary"
            startIcon={<PlayArrowRounded />}
            disabled={props.dead != null}
            onClick={props.onStart}
          >
            {t("farm.start")}
          </Button>
        </Explainer>
      </Toolbar>
      {props.note && (
        <Typography variant="hint" data-testid="farm-start-note">
          {props.note}
        </Typography>
      )}
    </Stack>
  );
}

/** The run's settings and the farm's stop rules (`children`). */
export function FarmRunCard(props: {
  /** The events running now: what the picked milestones are named by. */
  events: EventView[];
  run: FarmRun;
  setRun: (run: FarmRun) => void;
  onReset: () => void;
  /** First in the card: the farm's Super Raid switch. */
  lead?: ReactNode;
  /** The brew items the run pours, drawn before Brews (`brewsUsed`). */
  brews: readonly string[];
  children: ReactNode;
  /** The run's settings, or its stop rules
   *  ("Stop when"), as a card of its own. */
  part?: "run" | "stop";
}) {
  const t = useT();
  const { run, setRun } = props;
  const runPart = props.part !== "stop";
  const stopPart = props.part !== "run";
  // Emptied: no limit. Saved as the field is left, so a number being
  // retyped is never no limit on the way.
  const setRefill = (x: Partial<FarmRun["refill"]>) =>
    setRun({ ...run, refill: { ...run.refill, ...x } });
  // The picks of events running now; a pick of an event that is over does nothing.
  const picks = run.eventGoals.flatMap((g) => {
    const ev = props.events.find((e) => e.id === g.eventId);
    return ev ? [{ ev, points: g.points }] : [];
  });
  return (
    <Card
      title={props.part === "stop" ? t("farm.stopTitle") : t("farm.runTitle")}
      tip={props.part === "stop" ? t("farm.stopTip") : t("farm.runTip")}
      badge={
        runPart ? <PanelReset onReset={props.onReset} panel={t("farm.runTitle")} /> : undefined
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {runPart && (
          <>
            {props.lead}
            <FieldRow
              label={t("farm.energy")}
              tip={t("farm.energyTip")}
              icon={<ItemIcon item={gameSurface.leveling.energyMember} size={CONTROLS.itemIcon} />}
            >
              <NumberField
                value={run.energy}
                min={0}
                wide
                placeholder={t("farm.energyNone")}
                onChange={(raw) => setRun({ ...run, energy: intOrNull(raw) || null })}
                unit={t("farm.energyUnit")}
              />
            </FieldRow>
            <FieldRow
              label={t("farm.flasks")}
              tip={t("farm.flasksTip", { days: SOON_DAYS })}
              icon={<ItemIcon item={gameSurface.energy.flaskItem} size={CONTROLS.itemIcon} />}
            >
              <NumberField
                value={run.refill.flasks}
                min={0}
                wide
                placeholder={t("farm.energyNone")}
                onChange={(raw) => setRefill({ flasks: intOrNull(raw) })}
                commitOnBlur
              />
            </FieldRow>
            <SettingSwitch
              label={t("farm.packs")}
              hover={t("farm.packsTip")}
              // The game shows a pack as its energy icon.
              icon={<ItemIcon item={gameSurface.leveling.energyMember} size={CONTROLS.itemIcon} />}
              on={run.refill.packs}
              onChange={(packs) => setRefill({ packs })}
            />
            <FieldRow
              label={t("farm.gems")}
              tip={t("farm.gemsTip")}
              icon={<ItemIcon item={GEM_ICON} size={CONTROLS.itemIcon} />}
            >
              <NumberField
                value={run.refill.gems}
                min={0}
                wide
                placeholder={t("farm.energyNone")}
                onChange={(raw) => setRefill({ gems: intOrNull(raw) })}
                commitOnBlur
              />
            </FieldRow>
            <FieldRow
              label={t("farm.brewUse")}
              tip={t("farm.brewUseTip", { off: t("farm.brewUse.off"), tab: t("farm.tab.food") })}
              icon={
                // Each brew a third of an icon past the last: side by side they
                // left the name no room, a tighter pile hid them.
                <Box
                  component="span"
                  sx={{
                    display: "inline-flex",
                    "& > * + *": { ml: `${(-CONTROLS.itemIcon * 2) / 3}px` },
                  }}
                >
                  {props.brews.map((item) => (
                    <ItemIcon key={item} item={item} size={CONTROLS.itemIcon} />
                  ))}
                </Box>
              }
            >
              <ValueRow<BrewUse>
                bare
                label={t("farm.brewUse")}
                value={run.brews.use}
                onChange={(use) => setRun({ ...run, brews: { use } })}
                options={[
                  { value: "off", label: t("farm.brewUse.off") },
                  { value: "own", label: t("farm.brewUse.own"), hover: t("farm.brewUse.ownTip") },
                  { value: "any", label: t("farm.brewUse.any"), hover: t("farm.brewUse.anyTip") },
                ]}
              />
            </FieldRow>
            <SettingSwitch
              label={t("farm.newFood")}
              hover={t("farm.newFoodTip")}
              on={run.newFood}
              onChange={(newFood) => setRun({ ...run, newFood })}
            />
            <SettingSwitch
              label={t("farm.stepDown")}
              hover={t("farm.stepDownTip")}
              on={run.stepDown}
              onChange={(stepDown) => setRun({ ...run, stepDown })}
            />
            {/* As the Routine page's: the switch, and the two exceptions that would
            otherwise keep the PC on — always laid out, dimmed while off. */}
            <SettingSwitch
              label={t("farm.shutdownOn")}
              hover={t("farm.shutdownOnTip", {
                stop: t("battleRun.stop"),
                finish: t("battleRun.finish"),
                end: SHUTDOWN_ASK_MS.end / 1000,
              })}
              on={run.shutdownOn.length > 0}
              // Off clears the exceptions too, so on is the farm ending as set.
              onChange={(on) =>
                setRun({
                  ...run,
                  shutdownOn: on ? [...FARM_SHUTDOWN_SWITCH] : [],
                  shutdownLocked: on && run.shutdownLocked,
                })
              }
            />
            <SettingSwitch
              label={t("farm.shutdownFailed")}
              hover={t("farm.shutdownFailedTip")}
              disabled={run.shutdownOn.length === 0}
              on={run.shutdownOn.includes(FARM_SHUTDOWN_TICK)}
              onChange={(on) =>
                setRun({
                  ...run,
                  shutdownOn: on
                    ? [...run.shutdownOn, FARM_SHUTDOWN_TICK]
                    : run.shutdownOn.filter((e) => e !== FARM_SHUTDOWN_TICK),
                })
              }
            />
            <SettingSwitch
              label={t("routine.shutdownEven.locked")}
              drawn={<WindowsLockedName />}
              hover={t("routine.shutdownEven.lockedTip")}
              disabled={run.shutdownOn.length === 0}
              on={run.shutdownLocked}
              onChange={(shutdownLocked) => setRun({ ...run, shutdownLocked })}
            />
          </>
        )}
        {stopPart && props.part == null && (
          <Stack direction="row" sx={{ alignItems: "center" }}>
            <Typography variant="caps">{t("farm.stopTitle")}</Typography>
            <InfoTip tip={t("farm.stopTip")} />
          </Stack>
        )}
        {stopPart && props.children}
        {/* Last in the card's settings: a pick made or dropped moves no control above it. */}
        {stopPart && (
          <FieldRow
            label={t("farm.runStopsAt")}
            tip={t("farm.runStopsAtTip", { events: t("farm.eventsTitle") })}
          >
            <Stack data-testid="farm-run-picks">
              {picks.map(({ ev, points }) => (
                <Stack
                  key={ev.id}
                  direction="row"
                  sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}
                >
                  <Typography variant="body">
                    {t("farm.runStopsAtLine", { event: ev.title, points: grouped(points) })}
                  </Typography>
                  <IconLabel label={t("farm.runDropPick")}>
                    <IconButton
                      aria-label={t("farm.runDropPick")}
                      onClick={() =>
                        setRun({
                          ...run,
                          eventGoals: run.eventGoals.filter((g) => g.eventId !== ev.id),
                        })
                      }
                    >
                      <CloseRounded fontSize="small" />
                    </IconButton>
                  </IconLabel>
                </Stack>
              ))}
              {picks.length === 0 && (
                <Typography variant="hint">{t("farm.runStopsAtNone")}</Typography>
              )}
            </Stack>
          </FieldRow>
        )}
      </Stack>
    </Card>
  );
}

function GearCard(props: { accountId: string; run: FarmRun; setRun: (run: FarmRun) => void }) {
  // Only the sellfile says what to keep: without one the settings do nothing.
  const none = useNoSellfile(props.accountId);
  return <GearSettings none={none} run={props.run} setRun={props.setRun} />;
}

/** A setting with its ⓘ behind it. */
const Explained = (props: { tip: ReactNode; children: ReactNode }) => (
  <Stack direction="row" sx={{ alignItems: "center" }}>
    {props.children}
    <InfoTip tip={props.tip} />
  </Stack>
);

/** The card itself. `none`: the account has no sellfile. */
export function GearSettings(props: {
  none: boolean;
  run: FarmRun;
  setRun: (run: FarmRun) => void;
}) {
  const t = useT();
  const { none, run, setRun } = props;
  return (
    <Card
      title={t("farm.gearTitle")}
      tip={t("farm.gearTip", { guard: t("settings.gearGuardTeams") })}
      readOnly={none}
      badge={
        <PanelReset
          onReset={() => setRun({ ...run, gear: defaultFarmRun().gear })}
          panel={t("farm.gearTitle")}
        />
      }
    >
      <GearFields none={none} gear={run.gear} onChange={(gear) => setRun({ ...run, gear })} />
    </Card>
  );
}

/** New gear's settings: upgrade, by sellfile, sell, their order. The farm's
 *  Gear card and a routine step's dialog (`NewGearBlock`). */
export function GearFields(props: {
  none: boolean;
  gear: FarmRun["gear"];
  onChange: (gear: FarmRun["gear"]) => void;
}) {
  const t = useT();
  const { none, gear } = props;
  const ordered = gear.upgrade.on && gear.sell.on;
  const setGear = (g: Partial<FarmRun["gear"]>) => props.onChange({ ...gear, ...g });
  return (
    <Stack spacing={CONTROLS.gap.toolbar} data-testid="farm-gear">
      <Explained
        tip={t("farm.upgradeNewTip", {
          check: t("farm.bySellfile"),
          tag: t("settings.upgradeLocked"),
        })}
      >
        <ValueRow<string>
          label={t("farm.upgradeNew")}
          value={gear.upgrade.on ? String(gear.upgrade.to) : "off"}
          onChange={(v) =>
            setGear({
              upgrade:
                v === "off"
                  ? { ...gear.upgrade, on: false }
                  : { ...gear.upgrade, on: true, to: Number(v) as UpgradeLevel },
            })
          }
          options={[
            { value: "off", label: t("farm.upgradeNew.off") },
            ...UPGRADE_LEVELS.map((n) => ({
              value: String(n),
              label: t("farm.upgradeTo.level", { level: n }),
            })),
          ]}
        />
      </Explained>
      <Explained tip={t("farm.bySellfileTip", SELLFILE_CHECK_ARGS)}>
        <SettingSwitch
          label={t("farm.bySellfile")}
          // Without upgrades there is nothing to ask for; the choice is kept.
          on={gear.upgrade.on && gear.upgrade.bySellfile}
          onChange={(bySellfile) => setGear({ upgrade: { ...gear.upgrade, bySellfile } })}
          disabled={none || !gear.upgrade.on}
        />
      </Explained>
      <Explained tip={t("farm.sellNewTip", { check: t("farm.bySellfile") })}>
        <SettingSwitch
          label={t("farm.sellNew")}
          on={gear.sell.on}
          onChange={(on) => setGear({ sell: { ...gear.sell, on } })}
          disabled={none}
        />
      </Explained>
      <Explained
        tip={t("farm.sellOrderTip", {
          sellFirst: t("farm.sellOrder.sellFirst"),
          upgrade: t("farm.upgradeNew"),
          sell: t("farm.sellNew"),
        })}
      >
        <ValueRow<FarmRun["gear"]["sell"]["order"]>
          label={t("farm.sellOrder")}
          // One of the two alone has no order; the choice is kept.
          value={ordered ? gear.sell.order : null}
          onChange={(order) => setGear({ sell: { ...gear.sell, order } })}
          options={[
            {
              value: "upgradeThenSell",
              label: t("farm.sellOrder.upgradeFirst"),
              disabled: !ordered,
            },
            {
              value: "sellThenUpgrade",
              label: t("farm.sellOrder.sellFirst"),
              disabled: !ordered,
            },
          ]}
        />
      </Explained>
      {/* Last, so the answer moves no setting. */}
      {none && <Typography variant="hint">{t("farm.gearNoSellfile")}</Typography>}
    </Stack>
  );
}

/** Whether the account has no sellfile, once that is known. */
export function useNoSellfile(accountId: string | null | undefined): boolean {
  const { syncEpoch, sellfileEpoch } = useApp();
  const { verdicts, settled } = useSfcVerdicts(accountId ?? null, syncEpoch, sellfileEpoch);
  return settled && !verdicts;
}

/** The Events tab: the events card, its battle counts planned once for
 *  the farm; a line while no event runs or the game is not read. */
export function EventsTab(props: {
  farms: Farms;
  /** The farm as it would start now, or the one playing. */
  farm: Farm | null;
  save: (next: Farms) => void;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  food: FoodSettings;
  events: EventView[];
  leveling: LevelingNow | null;
  /** With no event read: the next step, read the game again. */
  onReread?: () => void;
}) {
  const t = useT();
  const { farms, farm, save } = props;
  const runs = useFarmRuns(props.data.accountId);
  const input = useMemo(
    () =>
      farm &&
      farmPointsInput(
        farm,
        farmRoster(props.data, props.heroOf),
        props.data,
        props.food,
        props.leveling,
        farms.run.gear,
        pastRefs(runs),
      ),
    [farm, props.data, props.heroOf, props.food, props.leveling, farms.run.gear, runs],
  );
  const nowMs = useNowMs();
  // The milestones' battles, as the forecast plays the farm's run. Played
  // after the paint and at low priority, as the farm editor plays its own:
  // a far milestone is tens of thousands of battles, and a sync must not
  // hold the page while they are played. Null until the first one lands.
  const [ahead, setAhead] = useState<Ahead | null>(null);
  useEffect(() => {
    const timer = setTimeout(() =>
      startTransition(() =>
        setAhead(
          farm &&
            farmTake(
              {
                farm,
                run: farms.run,
                data: props.data,
                heroOf: props.heroOf,
                food: props.food,
                leveling: props.leveling,
                scrolls: null,
                events: props.events,
                refs: pastRefs(runs),
              },
              nowMs,
            ).ahead,
        ),
      ),
    );
    return () => clearTimeout(timer);
  }, [
    farm,
    farms.run,
    props.data,
    props.heroOf,
    props.food,
    props.leveling,
    props.events,
    runs,
    nowMs,
  ]);
  if (props.events.length === 0)
    return (
      <Stack
        direction="row"
        useFlexGap
        sx={{ flexWrap: "wrap", alignItems: "center", gap: CONTROLS.gap.wrap }}
      >
        <Typography variant="hint">{t("farm.eventsNone")}</Typography>
        {props.onReread && <Button onClick={props.onReread}>{t("farm.eventsReread")}</Button>}
      </Stack>
    );
  // The card shows the running ones, the rest behind its Past and coming tile.
  return (
    <EventsCard
      events={props.events}
      farm={farm}
      input={input}
      ahead={ahead}
      heroOf={props.heroOf}
      goals={farms.run.eventGoals}
      onGoals={(eventGoals) => save({ ...farms, run: { ...farms.run, eventGoals } })}
    />
  );
}

/**
 * The events and tournaments running now: per event its points, a tile per
 * milestone hung under the event's line to scale. Renders
 * nothing without events. A picked tile is stored on the run
 * (`FarmRun.eventGoals`): every farm that scores in the event stops there
 * (`farmStops`); a click on it again drops the pick. A tile shows the game's
 * pictures of its rewards and counts the battles to it for the farm, while
 * a stop rule names the event or the farm scores in it.
 */
export function EventsCard(props: {
  events: EventView[];
  farm: Farm | null;
  /** The farm's plan and place (`farmPointsInput`). */
  input: FarmPointsInput | null;
  /** The farm's forecast (`FarmTake.ahead`): the battles to each milestone. */
  ahead: Ahead | null;
  /** Names a champion a milestone gives; without it she shows nameless. */
  heroOf?: (typeId: number) => HeroRow | undefined;
  goals: FarmRun["eventGoals"];
  onGoals: (goals: FarmRun["eventGoals"]) => void;
  /** A manual's picture: drawn folded or to scale, whatever the page shows. */
  example?: { open: boolean };
}) {
  const t = useT();
  // The moment the card mounted: "ends in" counts from there.
  const [now] = useState(() => Date.now());
  // Folded: one short tile per milestone. Open: the milestones to scale.
  const [unfolded, setOpen] = useSessionState("farm:eventsOpen", () => false);
  const open = props.example?.open ?? unfolded;
  // Past and coming events: a view only, off by default.
  const [withOthers, setOthers] = useSessionState("farm:eventsOthers", () => false);
  const others = !props.example && withOthers;
  if (props.events.length === 0) return null;
  const foldName = t(open ? "farm.eventsFold" : "farm.eventsUnfold");
  const running = props.events.filter(isRunning);
  const rest = props.events
    .filter((ev) => !isRunning(ev))
    .sort((a, b) => (b.startsAt ?? 0) - (a.startsAt ?? 0));
  /** One date cell: "Starts 10:30", the time with its hover. */
  const date = (ms: number | null, future: I18nKey, past: I18nKey) => (
    <Stack direction="row" sx={{ alignItems: "baseline", gap: CONTROLS.gap.wrap }}>
      {ms != null && (
        <>
          <Typography variant="hint">{t(ms > now ? future : past)}</Typography>
          <WhenText ms={ms} nowMs={now} />
        </>
      )}
    </Stack>
  );
  /** An event's header: title | start | end | points, in the card's columns. */
  const header = (ev: EventView, dim: boolean, points: ReactNode) => (
    <>
      <Typography variant="heading" color={dim ? "text.secondary" : undefined}>
        {ev.title}
      </Typography>
      {date(ev.startsAt, "farm.eventStarts", "farm.eventStarted")}
      {date(ev.endsAt, "farm.eventEnds", "farm.eventEnded")}
      <Typography variant="hint" sx={TABULAR}>
        {points}
      </Typography>
    </>
  );
  /** One short tile per milestone. `pick` null: read only, a reached one
   *  lit (its rewards are to claim, or claimed). */
  const shortTiles = (
    ev: EventView,
    target: number | null,
    pick: ((points: number | null) => void) | null,
  ) => (
    <Stack direction="row" className={FULL} sx={{ flexWrap: "wrap", gap: CONTROLS.gap.wrap }}>
      {ev.milestones.map((m, i) => (
        <TileToggle
          key={i}
          words
          value={i + 1}
          selected={pick ? target === m.points : ev.points >= m.points}
          // A milestone already reached is no stop: the run would end at once.
          disabled={!pick || ev.points >= m.points}
          onChange={() => pick?.(target === m.points ? null : m.points)}
        >
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
            <Typography
              variant="label"
              sx={TABULAR}
              color={pick && ev.points >= m.points ? "text.secondary" : undefined}
            >
              {grouped(m.points)}
            </Typography>
            <MilestoneRewards rewards={m.rewards} heroOf={props.heroOf} small />
          </Stack>
        </TileToggle>
      ))}
    </Stack>
  );
  return (
    <Card
      title={t("farm.eventsTitle")}
      tip={t("farm.eventsTip")}
      badge={
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <PanelReset
            onReset={() => props.onGoals(defaultFarmRun().eventGoals)}
            panel={t("farm.eventsTitle")}
          />
          <FlagTile
            label={t("farm.eventsOthers")}
            detail={t("farm.eventsOthersTip")}
            on={others}
            onClick={() => setOthers(!others)}
          >
            <HistoryRounded />
          </FlagTile>
          <IconLabel label={foldName}>
            <IconButton aria-label={foldName} aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? <ExpandLessRounded /> : <ExpandMoreRounded />}
            </IconButton>
          </IconLabel>
        </Stack>
      }
    >
      {/* One grid: every event's title, start, end and points line up;
          what an event holds below spans the row. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "max-content max-content max-content minmax(0, 1fr)",
          alignItems: "baseline",
          columnGap: CONTROLS.gap.section,
          rowGap: CONTROLS.gap.wrap,
          [`& .${FULL}`]: { gridColumn: "1 / -1" },
        }}
      >
        {running.length === 0 && (
          <Typography variant="hint" className={FULL}>
            {t("farm.eventsNoneRunning")}
          </Typography>
        )}
        {(others ? rest : []).map((ev, i) => (
          <Box key={ev.id} sx={{ display: "contents" }} data-testid="farm-event-other">
            {i > 0 && <Divider className={FULL} data-testid="farm-event-divider" />}
            {header(
              ev,
              true,
              ev.milestones.length || ev.points
                ? t("farm.eventPoints", { points: grouped(ev.points) })
                : null,
            )}
            {ev.milestones.length > 0 && shortTiles(ev, null, null)}
            <Box className={FULL} sx={{ height: (th) => th.spacing(CONTROLS.gap.wrap) }} />
          </Box>
        ))}
        {running.map((ev, at) => {
          // The points picked: a milestone's, or a number of the user's.
          const target = props.goals.find((g) => g.eventId === ev.id)?.points ?? null;
          // The gaps between milestones grow unevenly: each tile says its own.
          const gapOf = (i: number) =>
            ev.milestones[i]!.points - (i > 0 ? ev.milestones[i - 1]!.points : 0);
          const top = Math.max(1, ev.milestones[ev.milestones.length - 1]?.points ?? 1);
          // One pick per event; picks of events no longer listed fall away.
          const pick = (points: number | null) =>
            props.onGoals([
              ...props.goals.filter(
                (g) => g.eventId !== ev.id && props.events.some((e) => e.id === g.eventId),
              ),
              ...(points == null || points <= 0 ? [] : [{ eventId: ev.id, points }]),
            ]);
          // Counted for the farm when a stop rule names the event or it scores there.
          const input =
            props.farm &&
            props.input &&
            (props.farm.stop.some((s) => s.kind === "eventPoints" && s.eventId === ev.id) ||
              farmScore(ev.rules, props.input).scores)
              ? props.input
              : null;
          const battlesTo = (i: number) => {
            const r = input ? predictStop([ev], ev.id, i + 1, input, props.ahead).reach : null;
            return r?.kind === "battles" ? r.battles : null;
          };
          const tiles: ReactNode[] = ev.milestones.map((m, i) => (
            <TileToggle
              key={i}
              words
              value={i + 1}
              selected={target === m.points}
              // A milestone already reached is no stop: the run would end at once.
              disabled={ev.points >= m.points}
              onChange={() => pick(target === m.points ? null : m.points)}
            >
              <Stack sx={{ alignItems: "flex-start" }}>
                <Typography variant="label">{t("farm.milestone", { n: i + 1 })}</Typography>
                <Stack direction="row" sx={{ alignItems: "baseline", gap: CONTROLS.gap.wrap }}>
                  <Typography variant="body" sx={TABULAR}>
                    {grouped(m.points)}
                  </Typography>
                  <Typography variant="hint" sx={TABULAR}>
                    {t("farm.milestoneGap", { points: grouped(gapOf(i)) })}
                  </Typography>
                </Stack>
                <MilestoneRewards rewards={m.rewards} heroOf={props.heroOf} />
                {/* Laid out always: a tile keeps its size whether it counts or not. */}
                <Typography
                  variant="hint"
                  sx={{
                    ...TABULAR,
                    visibility:
                      ev.points >= m.points || battlesTo(i) != null ? "visible" : "hidden",
                  }}
                >
                  {ev.points >= m.points
                    ? t("farm.milestoneReached")
                    : t("farm.milestoneBattles", { count: grouped(battlesTo(i) ?? 0) })}
                </Typography>
              </Stack>
            </TileToggle>
          ));
          return (
            <Box key={ev.id} sx={{ display: "contents" }} data-testid="farm-event">
              {(at > 0 || (others && rest.length > 0)) && (
                <Divider className={FULL} data-testid="farm-event-divider" />
              )}
              {header(
                ev,
                false,
                ev.endsAt == null
                  ? t("farm.eventPoints", { points: grouped(ev.points) })
                  : t("farm.eventPointsEnds", {
                      points: grouped(ev.points),
                      span: spanLabel(t, Math.max(0, ev.endsAt - now)),
                    }),
              )}
              <Box className={FULL}>
                <FieldRow
                  label={t("farm.eventTarget")}
                  tip={t(
                    ev.milestones.length > 0
                      ? "farm.eventTargetTipMilestones"
                      : "farm.eventTargetTip",
                  )}
                >
                  <NumberField
                    value={target}
                    min={0}
                    wide
                    commitOnBlur
                    placeholder={t("farm.eventTargetNone")}
                    unit={t("farm.eventTargetUnit")}
                    onChange={(raw) => pick(intOrNull(raw))}
                  />
                </FieldRow>
              </Box>
              {open ? (
                <Box className={FULL}>
                  <MilestoneTrack
                    filled={ev.points / top}
                    marks={ev.milestones.map((m) => m.points / top)}
                  >
                    {tiles}
                  </MilestoneTrack>
                </Box>
              ) : (
                shortTiles(ev, target, pick)
              )}
              <Typography
                variant="hint"
                className={FULL}
                sx={{
                  display: open ? undefined : "none",
                  visibility: ev.milestones.some(
                    (m, i) => ev.points < m.points && battlesTo(i) != null,
                  )
                    ? "visible"
                    : "hidden",
                }}
              >
                {/* name-mark-allow: a farm place, not a name the user gave */}
                {t("farm.eventsCountedFor", {
                  name: props.farm ? placeLabel(t, props.farm.place) : "",
                })}
              </Typography>
            </Box>
          );
        })}
      </Box>
    </Card>
  );
}

/** The event to true scale: one line from 0 to its last milestone, a mark
 *  at each milestone, filled up to the points so far. Under it the tiles,
 *  each as near under its mark as room allows (`tileSlots`), joined to it
 *  by a line. Too many to fit and the whole track scrolls sideways. */
function MilestoneTrack(props: { filled: number; marks: number[]; children: ReactNode[] }) {
  const T = CONTROLS.eventTrack;
  const [boxRef, room] = useElementWidth();
  const { left, span } = tileSlots(props.marks, room, T.tileW, T.tileGap);
  // Data, not styles: the track's length and each tile's place are measured.
  const width = span;
  return (
    <Box ref={boxRef} sx={{ overflowX: "auto" }} data-testid="farm-event-track">
      <Box sx={{ width }}>
        <Box
          aria-hidden
          sx={{ position: "relative", height: T.markH, display: "flex", alignItems: "center" }}
        >
          <LinearProgress
            variant="determinate"
            value={100 * Math.min(1, Math.max(0, props.filled))}
            sx={{ flex: 1, height: T.h, borderRadius: T.h }}
          />
          {props.marks.map((at, i) => {
            // Pixels, spelled out: a bare number here is theme spacing units.
            const left = `${at * span}px`;
            return (
              <Box
                key={i}
                sx={{
                  position: "absolute",
                  left,
                  width: T.markW,
                  height: T.markH,
                  transform: "translateX(-100%)",
                  bgcolor: "text.secondary",
                }}
              />
            );
          })}
        </Box>
        <Box
          component="svg"
          aria-hidden
          width={span}
          height={T.linkH}
          sx={{ display: "block", color: "text.secondary" }}
        >
          {props.marks.map((at, i) => {
            // An S from the mark down to the tile's middle: leaves the line
            // straight down and meets the tile straight down.
            const x1 = Math.max(T.markW / 2, at * span - T.markW / 2);
            const x2 = left[i]! + T.tileW / 2;
            const h = T.linkH;
            return (
              <path
                key={i}
                d={`M ${x1} 1 C ${x1} ${h / 2}, ${x2} ${h / 2}, ${x2} ${h - 1}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={T.linkW}
                strokeLinecap="round"
              />
            );
          })}
        </Box>
        <Stack direction="row">
          {props.children.map((tile, i) => {
            const marginLeft = `${left[i]! - (i > 0 ? left[i - 1]! + T.tileW : 0)}px`;
            return (
              <Box
                key={i}
                sx={{ width: T.tileW, flexShrink: 0, marginLeft, "& > *": { width: "100%" } }}
              >
                {tile}
              </Box>
            );
          })}
        </Stack>
      </Box>
    </Box>
  );
}
